// scripts/audit-viewing-arrange-stage.ts — 内覧調整の駅（viewing_arrange）の番を内覧の流れの段で分けて、地図の今の候補・段の次の AIX・案の腕・一律の済んだら外す・
//   ブレイン・実際の手を数える（台帳 #1730 B・記録だけ・LLM 0・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/25「(i) viewing_arrange の駅を中の段2つに分ける（誘う前／誘った・日はまだ）」「(ii) 済んだ1回きりの AIX を駅の候補から外す」・どちらもまず記録だけ）:
//   使い方: npx tsx --env-file=.env.local scripts/audit-viewing-arrange-stage.ts [--examples=3] [--json=<path>] [--force-day]
//   読む物: brain_decision_logs の digest.ar が viewing_arrange の判断（digest.ar は 11/23 から）・その判断の見張りの番（line_watch_turns・判定あり・na を除く）・
//          会話ごとの customer-state の材料（loadCustomerStateInput）→ 番の最後のお客様の発言の時刻で切って行動台帳（buildActionLedger）を作り直す → 内覧の流れ（facts.viewingFlow）
//   出す物: 段×書き手・段:今回の返事×実際の手・段ごとの当たり（ブレイン／地図の和に実際の手がある／段の次の AIX／案の腕／一律の済んだら外す）と直る・壊す（全部／竹内さんの番だけ）・
//          済んだ（前14日に内覧日調整を送っていた）番・例（会話の頭8字と番の時刻 JST）。本文・物件名・日付の文は出さない（段と返事の形の名だけ）
//   夜（JST 22〜8時）だけ（会話ごとに customer-state の 7本を読むので重い・--force-day で外す）。読みが1つでも落ちたらそこで止める。YUMA は数えない
//   純関数と試験: scripts/lib/viewing-arrange-stage.ts・scripts/lib/__tests__/viewing-arrange-stage.test.ts
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { aixKeyOf } from "../app/lib/aix-miss-layer";
import { watchWriterOf, WATCH_WRITERS, type WatchWriter } from "./lib/aix-miss-watch";
import { loadCustomerStateInput, CUSTOMER_STATE_MESSAGE_LIMIT } from "../app/lib/customer-state-server";
import { buildActionLedger } from "../app/lib/action-ledger";
import { EMPTY_VIEWING_FLOW, viewingFlowNextAix } from "../app/lib/viewing-flow";
import { ROUTE_NODES } from "../app/lib/apply-route-map";
import { stageGroupOf, tallyArrange, topActs, firstStaffActOf, STAGE_GROUPS, REPLY_ACT, type ArrangeRow, type ArrangeTally } from "./lib/viewing-arrange-stage";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const EXAMPLES = Number(arg("examples") || 3);
const JSON_OUT = arg("json");
const FORCE_DAY = process.argv.includes("--force-day");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const jst = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const YUMA_CONV = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const DAY = 86_400_000;
const INVITED_BEFORE_DAYS = 14;
const UNION = ROUTE_NODES.viewing_arrange.next.aix;

type Watch = { id: string; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; staff_aix: unknown; decision_id: string | null; verdict: string | null;
  aix_verdict: string | null; brain_aix: string | null; vd_staff_aix: unknown; writer: string | null };
type Rec = ArrangeRow & { conv: string; at: number; group: string; aixVerdict: string };

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (!FORCE_DAY && h >= 8 && h < 22) { console.log(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day で外す）`); return; }
  const { data: decs, error: de } = await fetchAllRowsResult<{ id: string; conversation_id: string; ar: string | null }>((from, to) => sb.from("brain_decision_logs")
    .select("id, conversation_id, ar:digest->>ar").like("digest->>ar", "viewing_arrange|%").order("id").range(from, to), { max: 20_000, label: "brain_decision_logs（駅 viewing_arrange の判断）" });
  if (de || !decs) return fail(`brain_decision_logs: ${de?.message}`);
  const ids = decs.filter((d) => d.conversation_id !== YUMA_CONV).map((d) => d.id);
  const watch: Watch[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<Watch>((from, to) => sb.from("line_watch_turns")
      .select("id, conversation_id, customer_turn_at, customer_last_at, staff_aix, decision_id, verdict, aix_verdict:verdict_detail->>aix_verdict, brain_aix:verdict_detail->>brain_aix, vd_staff_aix:verdict_detail->staff_aix, writer:verdict_detail->>staff_writer")
      .in("decision_id", chunk).not("verdict", "is", null).neq("verdict", "na").order("id").range(from, to), { max: 5_000, label: "line_watch_turns（駅 viewing_arrange の番）" });
    if (error || !data) return fail(`line_watch_turns: ${error?.message}`);
    watch.push(...data.filter((w) => w.conversation_id !== YUMA_CONV));
  }
  console.log(`駅 viewing_arrange の判断 ${decs.length}・見張りの番 ${watch.length}（判定あり・na を除く）・地図の今の候補 ${UNION.join("・")}`);

  const recs: Rec[] = [];
  let unreadable = 0;
  const byConv = new Map<string, Watch[]>();
  for (const w of watch) { const a = byConv.get(w.conversation_id) ?? []; a.push(w); byConv.set(w.conversation_id, a); }
  for (const [conv, ws] of byConv) {
    let base: Awaited<ReturnType<typeof loadCustomerStateInput>>;
    try { base = await loadCustomerStateInput(conv); } catch (e) { return fail(`customer-state（${conv.slice(0, 8)}）: ${e instanceof Error ? e.message : String(e)}`); }
    if (!base) { unreadable += ws.length; continue; }
    const oldest = base.messages.length ? Date.parse(base.messages[0].createdAt) : NaN;
    for (const w of ws) {
      const cut = Date.parse(w.customer_last_at ?? w.customer_turn_at);
      if (!Number.isFinite(cut)) { unreadable++; continue; }
      if (base.messages.length >= CUSTOMER_STATE_MESSAGE_LIMIT && Number.isFinite(oldest) && oldest > cut) { unreadable++; continue; } // 600通より前の番
      const le = (s: string | null | undefined) => !s || Date.parse(s) <= cut;
      const msgs = base.messages.filter((m) => le(m.createdAt));
      const aixRows = base.aixRows.filter((x) => le(x.sent_at ?? x.created_at));
      const ledger = buildActionLedger({
        recentAixRows: aixRows.filter((x) => !!x.aix_type && (x.sent_at || x.created_at)),
        messages: msgs.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.createdAt, isAix: !!m.isAix, lineMessageId: m.lineMessageId ?? null })),
        lineTasks: (base.lineTasks ?? []).filter((x) => le(x.created_at)),
        lastCustomerAt: [...msgs].reverse().find((m) => m.sender === "customer")?.createdAt ?? null,
        now: cut,
        recordedFacts: base.recordedFacts.filter((f) => le(f.sent_at)),
      });
      const vf = ledger.facts.viewingFlow ?? EMPTY_VIEWING_FLOW;
      const invitedBefore = aixRows.some((x) => { const t = Date.parse(String(x.sent_at ?? x.created_at ?? "")); return x.aix_type === "viewing_invite" && Number.isFinite(t) && t <= cut && cut - t <= INVITED_BEFORE_DAYS * DAY; });
      const bk = aixKeyOf(w.brain_aix);
      const writer: WatchWriter = watchWriterOf(w.writer);
      recs.push({ stage: vf.stage, currentReply: vf.currentReply, currentWish: !!vf.currentWish, vfNext: viewingFlowNextAix(vf), brain: bk ? `aix:${bk}` : REPLY_ACT,
        actual: firstStaffActOf(w.staff_aix, w.vd_staff_aix, aixKeyOf), invitedBefore, writer, conv: conv.slice(0, 8), at: cut, group: stageGroupOf(vf.stage), aixVerdict: w.aix_verdict ?? "-" });
    }
  }
  console.log(`  読めた番 ${recs.length}・読めない ${unreadable}（会話が無い・600通より前）・前14日に内覧日調整を送っていた番 ${recs.filter((r) => r.invitedBefore).length}`);

  console.log(`\n■ 内覧の流れの段 × 書き手（竹内 従業 不明 | 計）`);
  for (const g of STAGE_GROUPS) { const xs = recs.filter((r) => r.group === g); console.log(`  ${g.padEnd(14)}${WATCH_WRITERS.map((w) => String(xs.filter((r) => r.writer === w).length).padStart(5)).join("")} |${String(xs.length).padStart(5)}`); }

  const replyKey = (r: ArrangeRow) => `${stageGroupOf(r.stage)}:${r.currentReply ?? "-"}${r.currentWish ? "+希望" : ""}`;
  console.log(`\n■ 段:今回の返事 × 実際の手・ブレインの手（全部の番・多い順）`);
  const byReply = tallyArrange(recs, UNION, replyKey);
  for (const [k, t] of [...byReply].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${k.padEnd(28)} ${String(t.n).padStart(4)}  実際 ${topActs(t.actual)}  ｜ブレイン ${topActs(t.brain)}`);

  const hitLine = (label: string, t: ArrangeTally | undefined) => !t ? `  ${label.padEnd(14)}    0`
    : `  ${label.padEnd(14)}${String(t.n).padStart(5)}  ブレイン ${String(t.brainHit).padStart(3)}  和に有る ${String(t.unionHas).padStart(3)}  段の次 ${String(t.vfHit).padStart(3)}（直る ${t.vfFix}・壊す ${t.vfBreak}）  案の腕 ${String(t.armHit).padStart(3)}（直る ${t.armFix}・壊す ${t.armBreak}）  済んだら外す ${String(t.dropHit).padStart(3)}（直る ${t.dropFix}・壊す ${t.dropBreak}）`;
  for (const [name, xs] of [["全部", recs], ["竹内さんの番だけ", recs.filter((r) => r.writer === "竹内さん")]] as const) {
    console.log(`\n■ 段ごとの当たり（${name}・実際の手＝その番に押した最初の AIX・無ければ返信／和に有る＝地図の今の候補に実際の AIX がある）`);
    const byG = tallyArrange(xs, UNION, (r) => stageGroupOf(r.stage));
    for (const g of STAGE_GROUPS) console.log(hitLine(g, byG.get(g)));
    console.log(hitLine("計", tallyArrange(xs, UNION, () => "計").get("計")));
  }

  console.log(`\n■ 済んだ（前${INVITED_BEFORE_DAYS}日に内覧日調整を送っていた）× 段（一律に外すと壊す番を見る）`);
  const byDone = tallyArrange(recs, UNION, (r) => `済んだ=${r.invitedBefore}:${stageGroupOf(r.stage)}`);
  for (const [k, t] of [...byDone].sort((a, b) => (a[0] < b[0] ? -1 : 1))) console.log(`  ${k.padEnd(26)} ${String(t.n).padStart(4)}  実際 ${topActs(t.actual)}  ｜ブレイン ${topActs(t.brain)}  ｜済んだら外す 直る ${t.dropFix}・壊す ${t.dropBreak}  ｜案の腕 直る ${t.armFix}・壊す ${t.armBreak}`);

  console.log(`\n■ 例（段ごとに ${EXAMPLES} つ・会話の頭8字 番の時刻 JST・竹内さんの番を先に・ブレインが外れた番を先に）`);
  for (const g of STAGE_GROUPS) {
    const xs = recs.filter((r) => r.group === g).sort((a, b) => (a.writer === "竹内さん" ? 0 : 1) - (b.writer === "竹内さん" ? 0 : 1) || (a.brain === a.actual ? 1 : 0) - (b.brain === b.actual ? 1 : 0) || b.at - a.at).slice(0, EXAMPLES);
    console.log(`  ${g.padEnd(14)} ${xs.map((r) => `${r.conv} ${jst(r.at)}（${r.writer}・${r.currentReply ?? "-"}・実際 ${r.actual.replace(/^aix:/, "")}・ブレイン ${r.brain.replace(/^aix:/, "")}）`).join(" / ")}`);
  }
  if (JSON_OUT) {
    writeFileSync(JSON_OUT, recs.map((r) => JSON.stringify({ ...r, at: new Date(r.at).toISOString() })).join("\n") + "\n", "utf8");
    console.log(`\n番ごとの印 ${recs.length}行 → ${JSON_OUT}（会話の頭8字と段・手の名だけ・本文なし）`);
  }
}
main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
