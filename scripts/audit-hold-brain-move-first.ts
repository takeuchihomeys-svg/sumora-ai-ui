// scripts/audit-hold-brain-move-first.ts — HOLD_BRAIN_MOVE_FIRST（検討中の4型でブレインの方向の約束の一手を主にする）が本番の番で
//   どこに当たり、当たった番でスタッフの実送信にその一手があったか（効く）／無かったか（悪化の恐れ）を数える（読むだけ・LLM なし・DB に書かない）
//
// 2026-12-23 W2（外れの型G「言うべき一手が抜ける」13番・KB 246945a7・台帳 #1460）
//   読む物: line_watch_turns（型のラベル tpo_label・スタッフの実送信 staff_texts・AI の下書き draft_last）＋ ai_reply_examples の下書きの時の記録
//     （reply_context_snapshot: turnPair.ruleId・tier・brainReplyDirection・brainStrategy.avoid_topics・effectiveReplyDirection・isThinkingMsg 等）
//   当たり＝型の方向がそのまま書き手に渡った番（effectiveReplyDirection が型の方向で始まる）× 門 holdBrainMoveFirst が applies
//     効く       … 一手が実送信にあり、下書きに無い
//     同じ       … 下書きにもう一手がある（変わらない）
//     悪化の恐れ … 一手が実送信に無い（足すと実送信から離れる）
//   刺さりの読み（新着だけの一手の時）は会話の手前20通を id で読む（W1 の readHoldPierce）
// 使い方（重い読み＝夜だけ・JST 22〜9時。昼は --ids= の名指しだけ）:
//   npx tsx --env-file=.env.local scripts/audit-hold-brain-move-first.ts [--days=30] [--out=.claude/exam-cache/hbm-audit.json] [--show]
//   npx tsx --env-file=.env.local scripts/audit-hold-brain-move-first.ts --ids=20732,25700
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { holdBrainMoveFirst, HOLD_BRAIN_MOVE_FIRST_CELLS } from "../app/lib/hold-brain-move-first";
import { readHoldPierce } from "../app/lib/hold-new-arrival";
import { PAIR_MATRIX } from "../app/lib/reply-context";
import { splitSentencesJa, promiseTopics } from "../app/lib/draft-repeat";
import { promiseKindsOfTopic } from "../app/lib/no-unasked-promise";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;
const flag = (k: string) => process.argv.includes(`--${k}`);
const DAYS = Number(arg("days") ?? 30);
const IDS = (arg("ids") ?? "").split(",").map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x > 0);
const OUT = arg("out");
const SHOW = flag("show");

const jstHour = new Date(Date.now() + 9 * 3600e3).getUTCHours();
if (!IDS.length && jstHour >= 9 && jstHour < 22) {
  console.error(`JST ${jstHour}時: 9〜22時は重い DB の読みをしない（竹内さんの決まり）。夜に流すか --ids= で名指しする`);
  process.exit(2);
}

type Turn = { id: number; conversation_id: string; customer_turn_at: string; tpo_label: string | null; staff_texts: unknown; draft_last: string | null; draft_first: string | null };
const CELL_LABELS = HOLD_BRAIN_MOVE_FIRST_CELLS.map((id) => ({ id, label: PAIR_MATRIX.find((r) => r.id === id)!.tpoLabel, dirHead: PAIR_MATRIX.find((r) => r.id === id)!.direction.split("{")[0].slice(0, 16) }));
const textsOf = (v: unknown): string => (Array.isArray(v) ? v : [v]).map((x) => (x && typeof x === "object" ? String((x as { text?: unknown }).text ?? "") : String(x ?? ""))).join("\n");
/** 文の約束の中身（draft-repeat.promiseTopics は「全力でサポート」の文と「物件新しく出次第お送り」を拾わない＝no-unasked-promise の種類も合わせる・25700 の実送信） */
const movesIn = (t: string): Set<string> => { const s = new Set<string>(); for (const x of splitSentencesJa(t)) { for (const k of promiseTopics(x)) s.add(k); for (const k of promiseKindsOfTopic(x)) s.add(k); } return s; };

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const cols = "id, conversation_id, customer_turn_at, tpo_label, staff_texts, draft_last, draft_first";
  const turns: Turn[] = [];
  if (IDS.length) {
    const { data, error } = await sb.from("line_watch_turns").select(cols).in("id", IDS);
    if (error) throw new Error(error.message);
    turns.push(...((data ?? []) as Turn[]));
  } else {
    const since = new Date(Date.now() - DAYS * 86400e3).toISOString();
    for (const c of CELL_LABELS) {
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from("line_watch_turns").select(cols).gte("customer_turn_at", since).like("tpo_label", `${c.label}%`).order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        turns.push(...((data ?? []) as Turn[]));
        if ((data ?? []).length < 1000) break;
      }
    }
  }
  const rows: Array<Record<string, unknown>> = [];
  const count: Record<string, number> = {};
  for (const t of turns) {
    const from = new Date(Date.parse(t.customer_turn_at) - 60_000).toISOString();
    const to = new Date(Date.parse(t.customer_turn_at) + 3 * 3600_000).toISOString();
    const { data: ex } = await sb.from("ai_reply_examples").select("created_at, reply_context_snapshot").eq("conversation_id", t.conversation_id).gte("created_at", from).lte("created_at", to).order("created_at", { ascending: true }).limit(1);
    const s = ((ex ?? [])[0] as { reply_context_snapshot?: Record<string, any> } | undefined)?.reply_context_snapshot ?? null;
    const key = (k: string) => { count[k] = (count[k] ?? 0) + 1; };
    if (!s) { key("下書きの記録なし"); continue; }
    const ruleId = s.turnPair?.ruleId ?? null;
    const cell = CELL_LABELS.find((c) => c.id === ruleId);
    if (!cell) { key(`型が別（${ruleId ?? "なし"}）`); continue; }
    const erd = String(s.effectiveReplyDirection ?? "");
    const pairUsed = !s.isThinkingMsg && erd.startsWith(cell.dirHead);
    if (!pairUsed) { key("型の方向が使われていない（検討中の決まり等が先）"); continue; }
    const dir = String(s.brainReplyDirection ?? "");
    const fresh = s.tier === "T1" && !s.isCachedMeta;
    let piercedRead: boolean | null = null;
    const g = holdBrainMoveFirst({
      on: true, ruleId, brainFresh: fresh, brainDirection: dir, brainAvoid: fresh ? (s.brainStrategy?.avoid_topics ?? []) : [],
      pierced: () => piercedRead,
    });
    // 新着だけの一手の時は刺さりを読む（W1 と同じ読み・会話の手前20通）
    let gate = g;
    if (g.applies && g.moves.every((m) => m === "pickup")) {
      const until = new Date(Date.parse(t.customer_turn_at) + 1000).toISOString();
      const { data: msgs } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", t.conversation_id).lte("created_at", until).order("created_at", { ascending: false }).limit(20);
      const nf = (msgs ?? []) as Array<{ sender: string; text: string | null; created_at: string }>;
      let img = false;
      for (const m of nf) { if (m.sender !== "customer") break; if (/^\s*\[画像\]/.test(m.text ?? "")) img = true; }
      const r = readHoldPierce({ messages: nf, hasImage: img, postApply: false });
      piercedRead = r.state ? r.state === "pierced" : null;
      gate = holdBrainMoveFirst({ on: true, ruleId, brainFresh: fresh, brainDirection: dir, brainAvoid: fresh ? (s.brainStrategy?.avoid_topics ?? []) : [], pierced: piercedRead });
    }
    if (!gate.applies) { key(`門の外（${gate.reason}）`); rows.push({ id: t.id, rule: ruleId, gate: gate.reason }); continue; }
    const staff = movesIn(textsOf(t.staff_texts));
    const draft = movesIn(String(t.draft_last ?? t.draft_first ?? ""));
    const v = gate.moves.every((m) => draft.has(m)) ? "同じ" : gate.moves.some((m) => staff.has(m)) ? "効く" : "悪化の恐れ";
    key(`当たり:${v}`);
    rows.push({ id: t.id, conv: t.conversation_id.slice(0, 8), at: t.customer_turn_at.slice(0, 16), rule: ruleId, gate: gate.reason, moves: gate.moves, staff: [...staff], draft: [...draft], verdict: v, ...(SHOW ? { dir: dir.slice(0, 120) } : {}) });
  }
  console.log(`番 ${turns.length}（${IDS.length ? `名指し ${IDS.join(",")}` : `${DAYS}日・検討中の4型のラベル`}）`);
  for (const [k, n] of Object.entries(count).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);
  for (const r of rows.filter((x) => x.verdict)) console.log(`  ${r.id} ${r.conv} ${r.at} ${r.rule} 一手=${(r.moves as string[]).join("+")} 実送信=${(r.staff as string[]).join("+") || "-"} 下書き=${(r.draft as string[]).join("+") || "-"} → ${r.verdict}${SHOW && r.dir ? ` | ${r.dir}` : ""}`);
  if (OUT) { writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), days: DAYS, ids: IDS, count, rows }, null, 1)); console.log(`→ ${OUT}`); }
})().catch((e) => { console.error(e); process.exit(1); });
