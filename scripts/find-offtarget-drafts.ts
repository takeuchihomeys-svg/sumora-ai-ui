// scripts/find-offtarget-drafts.ts — 的外れな下書きを決定論で拾う（読むだけ・LLM なし・2026-12-08 作業員C・竹内さん「的外れの文を生成している場合がたまにある。原因を見つけて根本を直す」）
//
// 元: 会話 3bc32fb5 12/08 18:40「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」→ ブレインは「送った7件の資料で確かめる」、
//   下書きは「温水洗浄便座付きのご条件で〜周辺全域から新たにピックアップ」＝条件変更の型（作業員L2: reply-context の往復の型 PS_CONDITION_CHANGE が
//   effectiveReplyDirection でブレインの方向より先に立つ）。この1通だけでなく「たまにある」全体を数える。
//
// 材料: ai_reply_examples（line_reply・直近 N日・スナップショットにブレインの方向がある番）。下書きを使わずに送った番・書き直した番も入る
//   （送らずに消えた下書きは残っていない＝数は下限）。
// 拾う型:
//   ① 方向の食い違い: ブレインの方向（brainReplyDirection）が「確かめる・答える」なのに下書きは「新たに探す・ピックアップ」（とその逆）
//   ② 材料に無い語: 下書きの「〇〇駅」「〇〇周辺全域」がお客様の発言・条件・ブレインの方向・直前のスタッフの文のどこにも無い／unanchoredConditionEchoes
//   ③ 分類と方向の食い違い: 往復の型のお客様の種類が condition_change なのに、ブレインの方向は「確かめる・答える」（質問の番）
//   ④ 最終チェックの直しが効かない: revisionOutcome が ok でない・作り直しの前と後で同じ warning/block が残る
//   ⑤ スタッフの書き直し: 下書きを使わず近さ 0.5 未満／全部書き直し（①〜④と重ねて数える）
// 原因の分け方（1通に1つ・上から先に当たった物）:
//   A 書き手が型で上書き（往復の型 override_wait）／B 書き手が型で上書き（その他の場面の型）／C 最終チェックの直しが効かない／
//   D 場面・決まりの読み違え（分類）／E 材料が届かない・材料に無い語／F AIX の番を返信にした（候補）
// あわせて、決め打ち（往復の型・場面の型・出口の書き換え・ブレイン側の固定の方向文）ごとに、当たった回数・書き直した割合・方向の食い違いの割合を出す。
//
// 2026-12-20 W1（台帳 #1418）: 写し c-offtarget-1208 の 2364ff745 から main へ。判定は純関数 scripts/lib/offtarget-draft.ts（試験 scripts/lib/__tests__/offtarget-draft.test.ts）。
//   DB は読むだけ（書かない）。近い台本との分けは offtarget-draft.ts の頭に書いた。
// ※ 昼（9〜22時）は流さない（DB の重い読み）。実行: npx tsx --env-file=.env.local scripts/find-offtarget-drafts.ts [--days=30] [--out=<json>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isTestConversation } from "../app/lib/test-conversations";
import { dirKind, isDirectionMismatch, isOverridden, judgeOfftarget } from "./lib/offtarget-draft";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
const NAME_RE = /[^\s、。！!「」\n]{1,12}(?:さん|様)/g;
const mask = (s: string) => s.replace(NAME_RE, "〇〇さん").replace(/\d{2,4}-\d{2,4}-\d{3,4}/g, "〇〇");


type Snap = Record<string, unknown>;
type Row = { id: string; conversation_id: string; created_at: string; customer_message: string | null; ai_draft: string | null; sent_reply: string | null;
  was_ai_used: boolean | null; is_full_rewrite: boolean | null; ai_similarity: number | null; s: Snap | null };

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));

(async () => {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  if (h >= 9 && h < 22 && !process.argv.includes("--day-ok")) { console.log("昼（9〜22時）は流さない（DB の重い読み）"); return; }
  const days = Number(arg("days", "30"));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  // materials・compose_plan 等の大きな欄は読まない（要る鍵だけ）
  const KEYS = ["brainReplyDirection", "effectiveReplyDirection", "turnPair", "tpo_label", "replyScene", "finalCheckCodes", "preRevisionCodes", "revisionOutcome",
    "unanchoredConditionEchoes", "isConditionChangeRequest", "isConditionPresented", "conditionReason", "brainCustomerQuestions", "rawAction", "effectiveAction",
    "turnContract", "lastStaffMsgHead", "tier", "tierReason", "isGratitudeReplyTPO", "isPostStrongRecommendation", "isViewingCancel", "negativeKind", "isTemporaryLeaveMsg"];
  const sel = ["id", "conversation_id", "created_at", "customer_message", "ai_draft", "sent_reply", "was_ai_used", "is_full_rewrite", "ai_similarity",
    ...KEYS.map((k) => `${k}:reply_context_snapshot->${k}`), "pp_exit:reply_context_snapshot->postprocess->exitEdits", "pp_gate:reply_context_snapshot->postprocess->gateEdits",
    "pp_cond:reply_context_snapshot->postprocess->customerConditions"].join(",");
  const rows: Row[] = [];
  for (let from = 0; from < 100_000; from += 500) {
    const { data, error } = await sb.from("ai_reply_examples").select(sel).eq("entry_source", "line_reply").gte("created_at", since)
      .not("reply_context_snapshot->brainReplyDirection", "is", null).order("created_at").range(from, from + 499);
    if (error) throw error;
    if (!data?.length) break;
    for (const r of data as unknown as Array<Record<string, unknown>>) {
      if (isTestConversation(String(r.conversation_id))) continue;
      const s: Snap = {}; for (const k of [...KEYS, "pp_exit", "pp_gate", "pp_cond"]) s[k] = r[k];
      rows.push({ id: String(r.id), conversation_id: String(r.conversation_id), created_at: String(r.created_at), customer_message: (r.customer_message as string) ?? null,
        ai_draft: (r.ai_draft as string) ?? null, sent_reply: (r.sent_reply as string) ?? null, was_ai_used: (r.was_ai_used as boolean) ?? null,
        is_full_rewrite: (r.is_full_rewrite as boolean) ?? null, ai_similarity: (r.ai_similarity as number) ?? null, s });
    }
    if (data.length < 500) break;
  }

  // 2026-12-21 W1: 会話 → お客様の行の希望エリア（今の値＝番の時点より後に足したエリアも含む＝材料に無い語は少なめに出る側）
  const areaByConv = new Map<string, string>();
  {
    const convIds = [...new Set(rows.map((r) => r.conversation_id))];
    const pcOf = new Map<string, string>();
    for (let i = 0; i < convIds.length; i += 200) {
      const { data, error } = await sb.from("conversations").select("id, property_customer_id").in("id", convIds.slice(i, i + 200));
      if (error) throw error;
      for (const c of (data ?? []) as Array<{ id: string; property_customer_id: string | null }>) if (c.property_customer_id) pcOf.set(String(c.id), String(c.property_customer_id));
    }
    const pcIds = [...new Set(pcOf.values())];
    const areaOfPc = new Map<string, string>();
    for (let i = 0; i < pcIds.length; i += 200) {
      const { data, error } = await sb.from("property_customers").select("id, desired_area, desired_area_note").in("id", pcIds.slice(i, i + 200));
      if (error) throw error;
      for (const p of (data ?? []) as Array<{ id: string; desired_area: string | null; desired_area_note: string | null }>) areaOfPc.set(String(p.id), [p.desired_area, p.desired_area_note].filter(Boolean).join("\n"));
    }
    for (const [cid, pid] of pcOf) areaByConv.set(cid, areaOfPc.get(pid) ?? "");
  }

  type Hit = { id8: string; at: string; flags: string[]; cause: string; rule: string; rewrote: boolean; bk: string; dk: string; cm: string; bd: string; ed: string; dr: string };
  const hits: Hit[] = [];
  const ruleStat = new Map<string, { n: number; rewrote: number; mismatch: number; drafts: number }>();
  const bump = (k: string, rewrote: boolean, mismatch: boolean) => { const v = ruleStat.get(k) ?? { n: 0, rewrote: 0, mismatch: 0, drafts: 0 }; v.n++; if (rewrote) v.rewrote++; if (mismatch) v.mismatch++; ruleStat.set(k, v); };
  // 往復の型がブレインの方向を上書きした番（統括役の頼み）
  const overrideByRule = new Map<string, { n: number; rewrote: number; mismatch: number }>();
  let withDraft = 0, rewroteAll = 0;

  for (const r of rows) {
    const s = r.s ?? {};
    const draft = String(r.ai_draft ?? "");
    if (!draft.trim()) continue;
    withDraft++;
    const bd = str(s.brainReplyDirection), ed = str(s.effectiveReplyDirection);
    const tp = (s.turnPair ?? {}) as { ruleId?: string | null; precedence?: string | null; customer?: string | null; staff?: string | null };
    const rewrote = r.is_full_rewrite === true || (r.was_ai_used === false && (r.ai_similarity ?? 0) < 0.5);
    if (rewrote) rewroteAll++;
    const bk = dirKind(bd), dk = dirKind(draft);
    const mismatch = isDirectionMismatch(bd, draft);
    // 上書き: 実際に書き手に渡った方向の先頭がブレインの方向でない
    const overridden = isOverridden(bd, ed);
    const overrideWait = overridden && tp.precedence === "override_wait";
    if (overrideWait) { const k = tp.ruleId ?? "(ruleId なし)"; const v = overrideByRule.get(k) ?? { n: 0, rewrote: 0, mismatch: 0 }; v.n++; if (rewrote) v.rewrote++; if (mismatch) v.mismatch++; overrideByRule.set(k, v); }

    // 決め打ちごとの当たり
    if (tp.ruleId) bump(`往復の型:${tp.ruleId}${overridden ? "（上書き）" : "（ブレインが上）"}`, rewrote, mismatch);
    if (s.tpo_label) bump(`場面の型:${str(s.tpo_label)}`, rewrote, mismatch);
    for (const e of (Array.isArray(s.pp_exit) ? s.pp_exit : []) as Array<{ exit?: string }>) bump(`出口:${e.exit ?? "?"}`, rewrote, mismatch);
    for (const g of (Array.isArray(s.pp_gate) ? s.pp_gate : []) as Array<{ rule?: string }>) bump(`関所:${g.rule ?? "?"}`, rewrote, mismatch);
    for (const c of (Array.isArray(s.finalCheckCodes) ? s.finalCheckCodes : []) as string[]) bump(`最終チェック残り:${String(c).split(":")[0]}`, rewrote, mismatch);
    // ブレイン側の固定の方向文（二段の約束・出し切り）
    if (/^新しいご条件でお部屋をピックアップしてお送りすると約束/.test(bd)) bump("ブレイン固定:two_stage_promise(pickup)", rewrote, mismatch);
    if (/足した条件を受け止め|新着状況を随時確認し募集に出次第/.test(bd)) bump("ブレイン固定:EXHAUSTED_CONDITION_DIRECTION", rewrote, mismatch);
    if (s.isConditionChangeRequest === true) bump("route:isConditionChangeRequest", rewrote, mismatch);
    if (s.isConditionPresented === true) bump("route:isConditionPresented", rewrote, mismatch);

    // 拾う型（判定は scripts/lib/offtarget-draft.ts の judgeOfftarget）
    // 2026-12-21 W1: 登録の希望エリア（desired_area・desired_area_note）も材料に入れる（無いと上新庄・新大阪等を「材料に無い語」と誤って拾った）
    const anchorText = [r.customer_message, str(s.pp_cond), bd, ed, str(s.lastStaffMsgHead), areaByConv.get(r.conversation_id) ?? ""].join("\n");
    const arr = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
    const v = judgeOfftarget({
      brainDir: bd, effectiveDir: ed, draft, anchorText, turnPair: tp,
      brainQuestionCount: arr(s.brainCustomerQuestions).length, unanchoredEchoCount: arr(s.unanchoredConditionEchoes).length,
      revisionOutcome: str(s.revisionOutcome), preRevisionCodes: arr(s.preRevisionCodes).map(String), finalCheckCodes: arr(s.finalCheckCodes).map(String),
      aixTurn: !!s.rawAction && !s.effectiveAction, rewrote,
    });
    if (!v.cause) continue;
    const { flags, cause, unanchored } = v;
    hits.push({ id8: r.conversation_id.slice(0, 8), at: r.created_at.slice(0, 16), flags, cause, rule: `${tp.ruleId ?? "-"}/${tp.precedence ?? "-"}/${str(s.tpo_label) || "-"}`,
      rewrote, bk, dk, cm: mask(String(r.customer_message ?? "")).slice(0, 80), bd: mask(bd).slice(0, 100), ed: mask(ed).slice(0, 100), dr: mask(draft).slice(0, 120) + (unanchored.length ? ` ［材料に無い: ${unanchored.join("・")}］` : "") });
  }

  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
  console.log(`対象: ${rows.length} 番（下書きあり ${withDraft}・書き直し ${rewroteAll}＝${pct(rewroteAll, withDraft)}）・直近 ${days} 日`);
  console.log(`的外れの候補: ${hits.length}（${pct(hits.length, withDraft)}）／うち書き直し ${hits.filter((x) => x.rewrote).length}`);
  const byCause = new Map<string, Hit[]>(); for (const x of hits) byCause.set(x.cause, [...(byCause.get(x.cause) ?? []), x]);
  console.log("\n■ 原因ごと（多い順）");
  for (const [c, xs] of [...byCause].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${c}: ${xs.length}（書き直し ${pct(xs.filter((x) => x.rewrote).length, xs.length)}）`);
  const byFlag = new Map<string, number>(); for (const x of hits) for (const f of x.flags) byFlag.set(f, (byFlag.get(f) ?? 0) + 1);
  console.log("\n■ 型ごと（重なりあり）"); for (const [f, n] of [...byFlag].sort((a, b) => b[1] - a[1])) console.log(`  ${f}: ${n}`);
  console.log("\n■ 往復の型 override_wait がブレインの方向を上書きした番（型ごと）");
  for (const [k, v] of [...overrideByRule].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${k}: ${v.n}・書き直し ${pct(v.rewrote, v.n)}・方向の食い違い ${pct(v.mismatch, v.n)}`);
  console.log("\n■ 決め打ちごとの当たり（10回以上・書き直しの割合の高い順）");
  for (const [k, v] of [...ruleStat].filter(([, v]) => v.n >= 10).sort((a, b) => b[1].rewrote / b[1].n - a[1].rewrote / a[1].n).slice(0, 60))
    console.log(`  ${k}: ${v.n}・書き直し ${pct(v.rewrote, v.n)}・方向の食い違い ${pct(v.mismatch, v.n)}`);
  console.log(`  （全体の書き直し ${pct(rewroteAll, withDraft)} が基準）`);
  console.log("\n■ 原因ごとの実物（各3通・名前は伏せた）");
  for (const [c, xs] of [...byCause].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ── ${c}`);
    for (const x of xs.filter((x) => x.rewrote).concat(xs.filter((x) => !x.rewrote)).slice(0, 3))
      console.log(`    ${x.id8} ${x.at} [${x.flags.join("・")}] 型=${x.rule}\n      客: ${x.cm}\n      脳(${x.bk}): ${x.bd}\n      渡: ${x.ed}\n      下書き(${x.dk}): ${x.dr}`);
  }
  const out = arg("out", "");
  if (out) { writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, n: rows.length, withDraft, rewroteAll, hits, overrideByRule: Object.fromEntries(overrideByRule), ruleStat: Object.fromEntries(ruleStat) }, null, 1)); console.log(`\n→ ${out}`); }
})().catch((e) => { console.error(e); process.exit(1); });
