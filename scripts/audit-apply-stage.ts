// scripts/audit-apply-stage.ts — #1733 E 直す前の数え: ブレインの申込へ！の先走りを止める上限の案と、節目の AIX の後に決定論の段が戻る番の下限の案を、
//   見張りの番（line_watch_turns）で数える（LLM 0・DB に書かない・夜だけ）
//
// 2026-12-25 作業員W1（台帳 #1733・統括役 12/25 11:37「correctBrainStage は内覧へ上げるだけで、申込への先走りを下げる決定論が無い」「C の後」・
//   W1 の下調べ 12/25 14時半「直す前に従業員の番を夜に数える（ブレインの段 digest.cp・決定論の段 digest.sg・その後の手）」）:
//   使い方: npx tsx --env-file=.env.local scripts/audit-apply-stage.ts [--examples=3] [--json=<path>] [--force-day]
//   読む物: line_watch_turns（判定あり・na を除く・JSON の欄は道で切り出す・本文なし）・aix_usage_logs（会話・種類・時刻だけ）・
//          brain_decision_logs（digest の cp・sg・ar だけを道で読む。digest の st・lp・mm は物件名や自由文を含むので読まない）・
//          messages（申込へ！の番の会話のお客様の通だけ・番の窓だけ。申込の意思の真偽にして本文は捨てる）
//   出す物: (i) 段・ブレインの段・前に押した印と申込の意思・駅ごとのスタッフの手（合う／早い／押さない）× 書き手と、上限の案ごとの 直る／早い／壊す／食い違い
//          (ii) 節目×段×節目の後の手と、下限の案ごとの 上げる番のその番の手 × ブレインと合う／外れ × 書き手・例（会話の頭8字と番の時刻 JST）
//   --json は番ごとの印（会話の頭8字・時刻・書き手・印。本文なし）を書く（統括役と W2 の突き合わせ用）
//   竹内さんの試しの会話 YUMA（reference_yuma_test_account）は数えない。昼（JST 8〜22時）は読まない（お客様の文を読むので。--force-day で外す）
//   純関数と試験: scripts/lib/apply-stage-audit.ts・scripts/lib/__tests__/apply-stage-audit.test.ts
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { isApplyIntentTurn } from "../app/lib/apply-info-state";
import { STAGE_ORDER } from "../app/lib/aix-miss-layer";
import { applyRowOf, floorRowOf, tallyCaps, tallyFloors, featureKeyOf, turnCustomerText, turnPressesOf, CAPS, FLOORS, WRITERS, PUSH_CLASSES, BETWEENS, ACT_CLASSES, MAP_PUSH, APPLY_AIX,
  type WatchApplyRow, type DecisionMarks, type Press, type ApplyRow, type FloorRow } from "./lib/apply-stage-audit";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const EXAMPLES = Number(arg("examples") || 3);
const JSON_OUT = arg("json");
const FORCE_DAY = process.argv.includes("--force-day");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const jst = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
const YUMA_CONV = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
type Msg = { id: string; sender: string; text: string | null; created_at: string };

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (!FORCE_DAY && h >= 8 && h < 22) { console.log(`昼（JST ${h}時）は読まない（夜 22〜8時・お客様の文を読むので・--force-day で外す）`); return; }

  const { data: turns, error: te } = await fetchAllRowsResult<WatchApplyRow>((from, to) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, staff_aix, decision_id, aix_verdict:verdict_detail->>aix_verdict, brain_aix:verdict_detail->>brain_aix, vd_staff_aix:verdict_detail->staff_aix, writer:verdict_detail->>staff_writer, bcs:materials->brain->blocks->>customerStage")
    .not("verdict", "is", null).neq("verdict", "na").order("id").range(from, to), { max: 20_000, label: "line_watch_turns（判定のある番）" });
  if (te || !turns) return fail(`line_watch_turns: ${te?.message}`);
  const rows = turns.filter((r) => r.conversation_id !== YUMA_CONV && Number.isFinite(Date.parse(r.customer_turn_at)));

  const convs = [...new Set(rows.map((r) => r.conversation_id))];
  const presses = new Map<string, Press[]>();
  for (let i = 0; i < convs.length; i += 50) {
    const chunk = convs.slice(i, i + 50);
    const { data, error } = await fetchAllRowsResult<{ id: string; conversation_id: string; aix_type: string | null; created_at: string }>((from, to) => sb.from("aix_usage_logs")
      .select("id, conversation_id, aix_type, created_at").in("conversation_id", chunk).order("id").range(from, to), { max: 20_000, label: "aix_usage_logs（見張りの会話）" });
    if (error || !data) return fail(`aix_usage_logs: ${error?.message}`);
    for (const p of data) {
      const t = Date.parse(p.created_at);
      if (!p.aix_type || !Number.isFinite(t)) continue;
      const a = presses.get(p.conversation_id) ?? [];
      a.push({ key: p.aix_type, t });
      presses.set(p.conversation_id, a);
    }
  }

  const ids = [...new Set(rows.map((r) => r.decision_id).filter((v): v is string => !!v))];
  const marks = new Map<string, DecisionMarks>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<{ id: string } & DecisionMarks>((from, to) => sb.from("brain_decision_logs")
      .select("id, cp:digest->>cp, sg:digest->>sg, ar:digest->>ar").in("id", chunk).order("id").range(from, to), { max: 1_000, label: "brain_decision_logs（段と駅の印）" });
    if (error || !data) return fail(`brain_decision_logs: ${error?.message}`);
    for (const d of data) marks.set(d.id, { cp: d.cp ?? null, sg: d.sg ?? null, ar: d.ar ?? null });
  }
  const markOf = (r: WatchApplyRow): DecisionMarks | null => (r.decision_id ? marks.get(r.decision_id) ?? null : null);

  // 申込へ！の番の会話のお客様の通（番の窓の端から端まで・本文はこの関数の中だけ）
  const pushTurns = rows.filter((r) => r.brain_aix === APPLY_AIX || turnPressesOf(r).nowKeys.includes(APPLY_AIX));
  const byConv = new Map<string, WatchApplyRow[]>();
  for (const r of pushTurns) { const xs = byConv.get(r.conversation_id) ?? []; xs.push(r); byConv.set(r.conversation_id, xs); }
  const msgsOf = new Map<string, Msg[]>();
  for (const [conv, xs] of byConv) {
    const lo = new Date(Math.min(...xs.map((x) => Date.parse(x.customer_turn_at))) - 2_000).toISOString();
    const hiMs = Math.max(...xs.map((x) => { const l = x.customer_last_at ? Date.parse(x.customer_last_at) : NaN; return Number.isFinite(l) ? l : Date.parse(x.customer_turn_at); }));
    const hi = new Date(hiMs + 2_000).toISOString();
    const { data, error } = await fetchAllRowsResult<Msg>((from, to) => sb.from("messages")
      .select("id, sender, text, created_at").eq("conversation_id", conv).eq("sender", "customer").gte("created_at", lo).lte("created_at", hi).order("created_at").order("id").range(from, to), { max: 5_000, label: "messages（申込へ！の番のお客様の通）" });
    if (error || !data) return fail(`messages: ${error?.message}`);
    msgsOf.set(conv, data);
  }

  const applyRows: ApplyRow[] = [];
  let intentUnread = 0;
  for (const r of pushTurns) {
    const txt = turnCustomerText(msgsOf.get(r.conversation_id) ?? [], r.customer_turn_at, r.customer_last_at);
    const intent = txt == null ? null : isApplyIntentTurn(txt);
    if (intent == null) intentUnread++;
    const a = applyRowOf(r, markOf(r), presses.get(r.conversation_id) ?? [], intent);
    if (a) applyRows.push(a);
  }
  msgsOf.clear();
  const floorRows: FloorRow[] = [];
  for (const r of rows) { const f = floorRowOf(r, markOf(r), presses.get(r.conversation_id) ?? []); if (f) floorRows.push(f); }

  console.log(`見張りの判定のある番 ${rows.length}（YUMA を除く）・会話 ${convs.length}・押した AIX ${[...presses.values()].reduce((s, a) => s + a.length, 0)}・判断の記録の印 ${marks.size}/${ids.length}`);
  reportCaps(applyRows, intentUnread);
  reportFloors(floorRows);
  console.log(`\n記録だけ（本番の判断は変えない・LLM 0・DB に書かない）。上限・下限の案は、この表と竹内さんの全部の記録の数え（W1 12/25 14時半）を並べて統括役が決める`);

  if (JSON_OUT) {
    const lines = [
      ...applyRows.map((r) => JSON.stringify({ part: "cap", conv: r.conv, at: jst(r.at), writer: r.writer, brainPush: r.brainPush, pushClass: r.pushClass, sg: r.sg, cp: r.cp, node: r.node, branch: r.branch,
        est: r.estimateBefore, view: r.viewingBefore, pushBefore: r.pushBefore, intent: r.intent, blocks: Object.fromEntries(CAPS.map((c) => [c.id, c.blocks(r)])) })),
      ...floorRows.map((r) => JSON.stringify({ part: "floor", conv: r.conv, at: jst(r.at), writer: r.writer, agree: r.agree, milestone: r.milestone, need: r.need, sg: r.sg, between: r.between, act: r.act, next72: r.next72,
        lifts: Object.fromEntries(FLOORS.map((f) => [f.id, f.lifts(r)])) })),
    ];
    writeFileSync(JSON_OUT, lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
    console.log(`番ごとの印 ${lines.length} 行 → ${JSON_OUT}`);
  }
}

const triple = (xs: readonly ApplyRow[]) => PUSH_CLASSES.map((c) => xs.filter((r) => r.pushClass === c).length).join("/");
function byWriterLine(label: string, xs: readonly ApplyRow[]): string {
  return `  ${label.padEnd(34)} ${WRITERS.map((w) => `${w} ${triple(xs.filter((r) => r.writer === w)).padStart(8)}`).join("  ")}`;
}
function groupLines(title: string, xs: readonly ApplyRow[], keyOf: (r: ApplyRow) => string, order?: readonly string[]): void {
  console.log(`\n  ■ ${title}（合う/早い/押さない）`);
  const keys = [...new Set(xs.map(keyOf))];
  const sorted = order ? [...order.filter((k) => keys.includes(k)), ...keys.filter((k) => !order.includes(k)).sort()] : keys.sort((a, b) => xs.filter((r) => keyOf(r) === b).length - xs.filter((r) => keyOf(r) === a).length);
  for (const k of sorted) console.log(byWriterLine(k, xs.filter((r) => keyOf(r) === k)));
}

function reportCaps(rows: readonly ApplyRow[], intentUnread: number): void {
  const brain = rows.filter((r) => r.brainPush), staffOnly = rows.filter((r) => !r.brainPush);
  console.log(`\n━━ (i) 申込へ！の先走りの上限: ブレインの AIX が申込へ！の番 ${brain.length}・スタッフだけ申込へ！を押した番 ${staffOnly.length}・お客様の文が読めない番 ${intentUnread}`);
  console.log(`  書き手ごとのブレインが申込へ！の番: ${WRITERS.map((w) => `${w} ${brain.filter((r) => r.writer === w).length}`).join("・")}`);
  console.log(`  地図が申込へ！を次に持つ所: 駅 ${MAP_PUSH.nodes.join("・")}／申込の意思の時の別の次 ${MAP_PUSH.altNodes.join("・")}／分かれ道 ${MAP_PUSH.branches.join("・")}`);
  groupLines("決定論の段（digest.sg）× ブレインが申込へ！の番のスタッフの手", brain, (r) => r.sg ?? "段の記録なし", [...STAGE_ORDER, "段の記録なし"]);
  groupLines("ブレインの段（digest.cp）× スタッフの手", brain, (r) => r.cp ?? "段の記録なし");
  groupLines("前に押した見積書・内覧の AIX と、その番の申込の意思 × スタッフの手", brain, (r) => featureKeyOf(r));
  groupLines("駅|分かれ道（digest.ar・11/23 から）× スタッフの手", brain, (r) => (r.node || r.branch ? `${r.node ?? "-"}|${r.branch ?? "-"}` : "駅の記録なし"));
  groupLines("前に申込へ！を押した会話か × スタッフの手", brain, (r) => (r.pushBefore ? "前にも申込へ！を押した" : "初めての申込へ！"));

  console.log(`\n  ■ 上限の案ごと（ブレインが申込へ！の番を止めたら: 直る＝その番も72時間でも押さない／早い＝その番は押さず72時間で押した（止めるとその番は合う・行き先は同じ）／壊す＝その番に押した・文で同じ／止めない／分からない）`);
  console.log(`     食い違い＝スタッフだけ申込へ！を押した番のうち、案がそこを禁じる番（段を上げる直しと組む時に壊す）`);
  const tc = tallyCaps(rows);
  for (const c of CAPS) {
    console.log(`  ${c.id} ${c.label}`);
    for (const w of WRITERS) {
      const x = tc.get(c.id)!.get(w)!;
      if (x.直る + x.早い + x.壊す + x.止めない + x.分からない + x.スタッフだけ === 0) continue;
      console.log(`     ${w.padEnd(6)} 直る ${x.直る}・早い ${x.早い}・壊す ${x.壊す}・止めない ${x.止めない}・分からない ${x.分からない}｜スタッフだけ ${x.スタッフだけ} のうち食い違い ${x.食い違い}`);
    }
    const ex = (k: "壊す" | "直る") => brain.filter((r) => c.blocks(r) === true && (k === "壊す" ? r.pushClass === "合う" : r.pushClass === "押さない")).slice(0, EXAMPLES).map((r) => `${r.conv} ${jst(r.at)} ${r.writer} ${r.sg ?? "-"}`);
    const br = ex("壊す"), fx = ex("直る");
    if (br.length) console.log(`     壊す例: ${br.join("／")}`);
    if (fx.length) console.log(`     直る例: ${fx.join("／")}`);
  }
  if (staffOnly.length) {
    groupLines("スタッフだけ申込へ！を押した番の段（ブレインは別の手）", staffOnly, (r) => r.sg ?? "段の記録なし", [...STAGE_ORDER, "段の記録なし"]);
    groupLines("スタッフだけ申込へ！を押した番の 前の見積書・内覧の AIX と申込の意思", staffOnly, (r) => featureKeyOf(r));
  }
}

function reportFloors(rows: readonly FloorRow[]): void {
  console.log(`\n━━ (ii) 節目の後に段が戻る番の下限: 72時間の中に節目の AIX（見積書・内覧日調整・待ち合わせ・申込へ！）を押したのに決定論の段がそれより手前の番 ${rows.length}`);
  console.log(`  書き手ごと: ${WRITERS.map((w) => `${w} ${rows.filter((r) => r.writer === w).length}`).join("・")}／ブレインと合う ${rows.filter((r) => r.agree === true).length}・外れ ${rows.filter((r) => r.agree === false).length}・AIX の判定なし ${rows.filter((r) => r.agree == null).length}`);
  console.log(`\n  ■ 節目 → 段: 節目の後に押した手（${BETWEENS.join("／")}）`);
  const keys = [...new Set(rows.map((r) => `${r.milestone}→${r.sg}`))].sort((a, b) => rows.filter((r) => `${r.milestone}→${r.sg}` === b).length - rows.filter((r) => `${r.milestone}→${r.sg}` === a).length);
  for (const k of keys) {
    const xs = rows.filter((r) => `${r.milestone}→${r.sg}` === k);
    console.log(`  ${k.padEnd(40)} ${String(xs.length).padStart(4)}｜${BETWEENS.map((b) => xs.filter((r) => r.between === b).length).join("/")}`);
  }
  console.log(`\n  ■ 下限の案ごと: 上げる番のその番の手（${ACT_CLASSES.join("／")}）の ブレインと合う/外れ/判定なし・上げない`);
  console.log(`     先の手＝節目の段から先の AIX（上げると合う見込み）／探し直しの手＝物件の送り直し・条件の聞き直し（段が戻ったのは設計どおり＝上げると壊す見込み）`);
  const tf = tallyFloors(rows);
  for (const f of FLOORS) {
    console.log(`  ${f.id} ${f.label}`);
    for (const w of WRITERS) {
      const x = tf.get(f.id)!.get(w)!;
      const n = ACT_CLASSES.reduce((s, k) => s + x[k].合う + x[k].外れ + x[k].判定なし, 0);
      if (n + x.上げない === 0) continue;
      console.log(`     ${w.padEnd(6)} 上げる ${n}（${ACT_CLASSES.map((k) => `${k} ${x[k].合う}/${x[k].外れ}/${x[k].判定なし}`).join("・")}）・上げない ${x.上げない}`);
    }
  }
  const reply = rows.filter((r) => r.act === "返信だけ");
  console.log(`\n  ■ 返信だけの番 ${reply.length} の行き先: 後72時間の中の最初の AIX の手（${[...ACT_CLASSES.filter((k) => k !== "返信だけ"), "なし"].join("／")}）× 書き手`);
  for (const w of WRITERS) {
    const xs = reply.filter((r) => r.writer === w);
    if (xs.length) console.log(`     ${w.padEnd(6)} ${[...ACT_CLASSES.filter((k) => k !== "返信だけ"), "なし"].map((k) => `${k} ${xs.filter((r) => r.next72 === k).length}`).join("・")}`);
  }
  for (const k of ACT_CLASSES) {
    const ex = rows.filter((r) => r.act === k).slice(0, EXAMPLES).map((r) => `${r.conv} ${jst(r.at)} ${r.writer} ${r.milestone}→${r.sg}`);
    if (ex.length) console.log(`  例 ${k}: ${ex.join("／")}`);
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
