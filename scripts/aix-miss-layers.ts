// scripts/aix-miss-layers.ts — 本番の AIX の外れ（line_watch_turns）に層の印（原因の軸・どう外れたかの軸）を付けて数える（台帳 #1727・LLM 0・軽い読みだけ・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/25「見張り line_watch_turns の全部で、AIX の外れの全部に層の印を付けて数える」「軸を2つにする」）:
//   使い方: npx tsx --env-file=.env.local scripts/aix-miss-layers.ts [--days=28] [--examples=3] [--json=<path>] [--write [--force-day]]
//   読む物: line_watch_turns の外れ（判定あり・na を除く・aix_verdict が other／not_pressed／unexpected。JSON の欄は道で切り出す）・
//          その番の判断（brain_decision_logs の digest・suggested_next_steps＝AIX【ボタン名】だけ読む）・
//          外れの会話のお客様の番の時刻（line_watch_turns の customer_turn_at だけ・会話が続いたか＝skip_back と skip_quiet の分け・統括役 12/25 (d)）・
//          押した AIX（aix_usage_logs の会話・種類・ピッカー・時刻・pickup_type だけ）
//   出す物: 原因の軸×書き手×（全部・直近 N 日）／どう外れたか×書き手×期間／原因×どう外れたか／H5 の sub／H6 の決まりの名前（家族・戻すスイッチ）／
//          repeat の aixHistory／見ていない層／例（会話の頭8字と番の時刻・JST）。本文・お客様の名前は読まない・出さない
//   --json は番ごとの印（会話の頭8字・時刻・種類・書き手・印）を書く（本文なし・W2 と統括役の突き合わせ用）
//   2026-12-25 作業員W1（#1727）: --json に見張りの行 id も書く（scripts/aix-layer-cross.ts が audit-aix-takeuchi-root.ts --json の根本の層と行 id で突き合わせる）
//   竹内さんの試しの会話 YUMA（reference_yuma_test_account）は数えない
//   --write（2026-12-25 W1・#1729 A・統括役 12/25「flipLine（行き過ぎの見張りの1行）は朝の頁に入れてよい。記録だけ」）: 行き過ぎの見張りを
//          quality_daily の aix_flip:<先の駅の AIX>:<前の駅の AIX>（scope all／takeuchi・月ごとの先へ／遅れ）に書く。夜（JST 22〜8時）だけ（--force-day で外す）。
//          晩の費用0の仕事（scripts/lib/exam-night-jobs.ts qualityChainNightSteps）が毎晩流し、朝は scripts/lib/aix-root-block.ts が読む。
//          読みが1つでも落ちたら書かずに終わりの番号 1（fail）。行の形と組は scripts/lib/aix-flip-watch.ts
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { aixMissLayerOf, checkMissMark, overrideFamilyOf, aixKeyOf, flipLine, MISS_NET_ORDER, MISS_LAYER_NOTE, MISS_DIRECTION_NOTE, type AixMissMark, type MissCause, type MissDirection } from "../app/lib/aix-miss-layer";
import { watchMissInput, WATCH_WRITERS, type WatchMissRow, type DecisionRow, type PressRow, type WatchWriter } from "./lib/aix-miss-watch";
import { BRAIN_CHECK_PATTERN_VALUES } from "../app/lib/brain-check-pattern";
import { overrideDemoted } from "../app/lib/override-demote";
import { flipQualityRows, FLIP_PAIRS } from "./lib/aix-flip-watch";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const DAYS = Number(arg("days") || 28);
const EXAMPLES = Number(arg("examples") || 3);
const JSON_OUT = arg("json");
const WRITE = process.argv.includes("--write");
const FORCE_DAY = process.argv.includes("--force-day");
const SOURCE = "scripts/aix-miss-layers.ts";
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const jst = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const YUMA_CONV = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";

/** brain＝ブレインの AIX の鍵（返信の番は「返信」）・ph＝ブレインの段/決定論の段（H3 の組を見る）・silent＝72時間に後の手が何も無い（会話が静か） */
type Row = { id: number; m: AixMissMark; w: WatchWriter; recent: boolean; kind: string; conv: string; at: number; brain: string; ph: string; silent: boolean };

async function main() {
  if (WRITE && !FORCE_DAY) {
    const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
    if (h >= 8 && h < 22) { console.log(`昼（JST ${h}時）は書かない（夜 22〜8時・--force-day で外す）。数えるだけなら --write を外す`); return; }
  }
  const { data: turns, error: te } = await fetchAllRowsResult<WatchMissRow>((from, to) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, brain_at, brain_analyzed_msg_ts, staff_first_at, staff_aix, decision_id, verdict, aix_verdict:verdict_detail->>aix_verdict, reason:verdict_detail->>reason, brain_aix:verdict_detail->>brain_aix, vd_staff_aix:verdict_detail->staff_aix, writer:verdict_detail->>staff_writer, should_be:verdict_detail->should_be, blocks:materials->brain->blocks")
    .not("verdict", "is", null).neq("verdict", "na").in("verdict_detail->>aix_verdict", ["other", "not_pressed", "unexpected"]).order("id").range(from, to), { max: 20_000, label: "line_watch_turns（AIX の外れ）" });
  if (te || !turns) return fail(`line_watch_turns: ${te?.message}`);
  const ids = [...new Set(turns.map((t) => t.decision_id).filter((v): v is string => !!v))];
  const decisions = new Map<string, DecisionRow>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<DecisionRow>((from, to) => sb.from("brain_decision_logs").select("id, digest, suggested_next_steps").in("id", chunk).order("id").range(from, to), { max: 1_000, label: "brain_decision_logs（外れの判断）" });
    if (error || !data) return fail(`brain_decision_logs: ${error?.message}`);
    for (const d of data) decisions.set(d.id, d);
  }
  const convs = [...new Set(turns.map((t) => t.conversation_id))];
  const minTurn = Math.min(...turns.map((t) => Date.parse(t.customer_turn_at)).filter(Number.isFinite));
  const since = new Date(minTurn - 15 * 86_400_000).toISOString();
  const presses = new Map<string, PressRow[]>();
  for (let i = 0; i < convs.length; i += 50) {
    const chunk = convs.slice(i, i + 50);
    const { data, error } = await fetchAllRowsResult<PressRow>((from, to) => sb.from("aix_usage_logs").select("id, conversation_id, aix_type, check_pattern, created_at, pickup_type:picker_choices->>pickup_type").in("conversation_id", chunk).gte("created_at", since).order("id").range(from, to), { max: 20_000, label: "aix_usage_logs（外れの会話）" });
    if (error || !data) return fail(`aix_usage_logs: ${error?.message}`);
    for (const p of data) { const a = presses.get(p.conversation_id) ?? []; a.push(p); presses.set(p.conversation_id, a); }
  }
  const turnsAt = new Map<string, string[]>();
  for (let i = 0; i < convs.length; i += 50) {
    const chunk = convs.slice(i, i + 50);
    const { data, error } = await fetchAllRowsResult<{ id: string; conversation_id: string; customer_turn_at: string }>((from, to) => sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at").in("conversation_id", chunk).order("id").range(from, to), { max: 20_000, label: "line_watch_turns（外れの会話の番の時刻）" });
    if (error || !data) return fail(`line_watch_turns（番の時刻）: ${error?.message}`);
    for (const r of data) { const a = turnsAt.get(r.conversation_id) ?? []; a.push(r.customer_turn_at); turnsAt.set(r.conversation_id, a); }
  }
  const vocab = new Set<string>([...BRAIN_CHECK_PATTERN_VALUES, "available", "unavailable", "alternative"]);
  const nowMs = Date.now(), cut = nowMs - DAYS * 86_400_000;
  const rows: Row[] = [];
  for (const t of turns) {
    if (t.conversation_id === YUMA_CONV) continue;
    const b = watchMissInput(t, t.decision_id ? decisions.get(t.decision_id) ?? null : null, presses.get(t.conversation_id) ?? [], vocab, { turnsAt: turnsAt.get(t.conversation_id) ?? [] });
    if (!b) continue;
    rows.push({ id: Number(t.id), m: aixMissLayerOf(b.input), w: b.writer, recent: b.turnMs >= cut, kind: b.input.kind, conv: t.conversation_id.slice(0, 8), at: b.turnMs, brain: aixKeyOf(b.input.brainAix) ?? "返信", ph: `${b.input.brainPhase ?? "-"}/${b.input.customerStage ?? "-"}`, silent: !(b.input.after ?? []).some((a) => a.h > 0 && a.h <= 72) });
  }
  const bad = rows.flatMap((r) => checkMissMark(r.m).map((p) => `${r.conv} ${p}`));
  console.log(`AIX の外れ ${rows.length}番（判断 ${decisions.size}・押した AIX の会話 ${presses.size}）・直近 ${DAYS}日 ${rows.filter((r) => r.recent).length}番・印の点検の問題 ${bad.length}${bad.length ? `（${bad.slice(0, 3).join(" / ")}）` : ""}`);
  console.log(`  外れの種類: ${["other", "not_pressed", "unexpected"].map((k) => `${k} ${rows.filter((r) => r.kind === k).length}`).join("・")}`);

  const cell = (xs: Row[]) => `${WATCH_WRITERS.map((w) => String(xs.filter((r) => r.w === w).length).padStart(4)).join(" ")} |${String(xs.length).padStart(4)}`;
  const head = `${"".padEnd(34)}  全部（竹内 従業 不明 | 計）   直近${DAYS}日（竹内 従業 不明 | 計）`;
  const both = (xs: Row[]) => `${cell(xs)}      ${cell(xs.filter((r) => r.recent))}`;
  const causes: MissCause[] = [...MISS_NET_ORDER, "unknown"];
  console.log(`\n■ 原因の軸（網 H7→H8→H6→H2→H1→H3→H5→H4 の最初）\n${head}`);
  for (const c of causes) console.log(`  ${`${c} ${MISS_LAYER_NOTE[c]}`.padEnd(32)}${both(rows.filter((r) => r.m.cause === c))}`);
  console.log(`  ${"計".padEnd(32)}${both(rows)}`);
  const dirs: MissDirection[] = ["same_dest", "other_dest", "unknown"];
  console.log(`\n■ どう外れたかの軸（全部の番）\n${head}`);
  for (const d of dirs) console.log(`  ${MISS_DIRECTION_NOTE[d].padEnd(32)}${both(rows.filter((r) => r.m.direction === d))}`);
  for (const [name, xs] of [["全部", rows], ["竹内さん", rows.filter((r) => r.w === "竹内さん")], ["従業員", rows.filter((r) => r.w === "従業員")]] as const) {
    console.log(`\n■ 原因×どう外れたか（${name}・行き先が合う／違う／分からない）`);
    for (const c of causes) { const ys = xs.filter((r) => r.m.cause === c); if (ys.length) console.log(`  ${`${c} ${MISS_LAYER_NOTE[c]}`.padEnd(32)}${dirs.map((d) => String(ys.filter((r) => r.m.direction === d).length).padStart(5)).join("")}   計 ${ys.length}`); }
  }
  const subTable = (title: string, pick: (r: Row) => string | null, limit = 99) => {
    const keys = [...new Set(rows.map(pick).filter((v): v is string => !!v))].sort((a, b) => rows.filter((r) => pick(r) === b).length - rows.filter((r) => pick(r) === a).length);
    console.log(`\n■ ${title}\n${head}`);
    for (const k of keys.slice(0, limit)) console.log(`  ${k.slice(0, 32).padEnd(32)}${both(rows.filter((r) => pick(r) === k))}`);
    if (keys.length > limit) console.log(`  ほか ${keys.length - limit} 組（${rows.filter((r) => { const v = pick(r); return !!v && !keys.slice(0, limit).includes(v); }).length}番）`);
  };
  subTable("どう外れたかの sub（合う＝repeat/skip/behind/early/label_same・違う＝elsewhere/quiet/skip_back・不明＝no_brain_aix/skip_quiet/no_after）", (r) => `${r.m.direction === "same_dest" ? "合う" : r.m.direction === "other_dest" ? "違う" : "不明"}:${r.m.directionSub}`);
  subTable("skip の行き先が後に出たか（destSeen）と駅の差", (r) => (r.m.directionSub === "skip" ? `skip 出た=${r.m.destSeen}・差${r.m.stationGap}` : null));
  subTable("H4 elsewhere の駅の差（前の駅へ＝負・先の駅へ＝正・本線の外＝null）", (r) => (r.m.directionSub === "elsewhere" ? `elsewhere 差${r.m.stationGap}` : null));
  subTable("repeat の番の aixHistory（seen＝見えていたのに繰り返した・empty＝空＝H2）", (r) => (r.m.repeatSeen ? `repeat ${r.m.repeatSeen}` : null));
  subTable("原因の sub（主の層の中身）", (r) => `${r.m.cause}:${r.m.causeSub}`);
  subTable("外れの種類×原因", (r) => `${r.kind}:${r.m.cause}`);
  subTable("下書きの文がそのまま送られた番（注記 draft_same・層でない）の原因", (r) => (r.m.notes.includes("draft_same") ? `draft_same:${r.m.cause}:${r.m.directionSub}` : null));
  subTable("H6 の当たり（主でない番も・決まりの名前）", (r) => r.m.hits.find((h) => h.layer === "H6")?.sub ?? null);
  // 直し案の材料: sub ごとの「ブレインの AIX → 実際の最初の AIX」（AIX の鍵だけ・本文なし）と、行き先が出るまでの時間
  for (const sub of ["early", "skip", "repeat", "behind", "elsewhere", "quiet", "no_brain_aix"]) {
    subTable(`組 ${sub}（ブレインの AIX→実際の最初の AIX・多い順に10）`, (r) => (r.m.directionSub === sub ? `${r.brain}→${r.m.firstAix ?? "-"}` : null), 10);
  }
  const hb = (h: number | null) => (h == null ? "出ない" : h === 0 ? "その番" : h <= 1 ? "1時間まで" : h <= 6 ? "6時間まで" : h <= 24 ? "24時間まで" : "72時間まで");
  subTable("行き先（ブレインの AIX かその続き）が出るまでの時間", (r) => (["early", "skip", "order_other", "behind"].includes(r.m.directionSub) ? `${r.m.directionSub} ${hb(r.m.destH)}` : null));
  subTable("H3 の段の組（主が H3 の番・ブレインの段/決定論の段）", (r) => (r.m.cause === "H3" ? `${r.m.causeSub} ${r.ph}` : null), 12);
  subTable("skip の形の分け（行き先が出た skip＝H5／会話は続いたが出ない skip_back＝H4／会話が静か skip_quiet＝分からない）", (r) => (r.m.directionSub.startsWith("skip") ? r.m.directionSub : null));
  subTable("参考（決めの外・今は数えを変えない）: H4 quiet のうち72時間に会話が静か（後の手が何も無い）", (r) => (r.m.directionSub === "quiet" ? `quiet 静か=${r.silent}` : null));
  // 行き過ぎの見張り（#1729 A）: 前の直しが反対側へ越えていないか（先へ出すぎ＝skip の形／遅れ＝behind）を月ごとに1行
  const flipRows = rows.map((r) => ({ at: new Date(r.at).toISOString(), brain: r.brain, firstAix: r.m.firstAix, directionSub: r.m.directionSub }));
  console.log(`\n■ 行き過ぎの見張り（月ごと・JST・先へ＝ブレインが先の駅で実際は前の駅が先・遅れ＝ブレインが前の駅で実際は先の駅）`);
  for (const [a, k] of FLIP_PAIRS) console.log(`  ${flipLine(flipRows, a, k)}`);
  const flipTk = flipRows.filter((_, i) => rows[i].w === "竹内さん");
  console.log(`  竹内さんの番だけ: ${flipLine(flipTk, "estimate_sheet", "property_check_result")}`);
  // H6 の決まりの名前（BRAIN_DEMOTE_* の 4-3〜4-5 と同じ形: 決まり → 家族 → 戻すスイッチ・今の既定）
  const h6 = rows.filter((r) => r.m.cause === "H6");
  const rules = [...new Set(h6.map((r) => r.m.causeSub))].sort((a, b) => h6.filter((r) => r.m.causeSub === b).length - h6.filter((r) => r.m.causeSub === a).length);
  console.log(`\n■ H6 決め打ちの上書き（LLM の一手が実際と合っていた番 ${h6.length}・全部の上書きの印 ${rows.filter((r) => r.m.overrideRule).length}）\n  決まりの名前                               竹内 従業 不明 | 計   家族 → 下げるスイッチ（コードの既定 on／off。on でも下げるのはその家族の条件に当たる番だけ＝例 2段は約束しない番だけ）`);
  for (const k of rules) {
    const xs = h6.filter((r) => r.m.causeSub === k);
    const f = overrideFamilyOf(k);
    console.log(`  ${k.slice(0, 42).padEnd(42)}${cell(xs)}   ${f ? `${f.family} → ${f.env}（既定 ${overrideDemoted(f.family, {}) ? "on" : "off"}）` : "下げるスイッチが無い決まり"}`);
  }
  console.log(`\n■ 見ていない層（材料が無くて見られなかった番の数）`);
  for (const l of MISS_NET_ORDER) { const xs = rows.filter((r) => r.m.unseen.includes(l)); console.log(`  ${`${l} ${MISS_LAYER_NOTE[l]}`.padEnd(32)}${both(xs)}`); }
  console.log(`\n■ 例（原因:sub ごとに ${EXAMPLES} つ・会話の頭8字 番の時刻 JST・竹内さんの番を先に）`);
  const groups = [...new Set(rows.map((r) => `${r.m.cause}:${r.m.causeSub}`))].sort();
  for (const g of groups) {
    const xs = rows.filter((r) => `${r.m.cause}:${r.m.causeSub}` === g).sort((a, b) => (a.w === "竹内さん" ? 0 : 1) - (b.w === "竹内さん" ? 0 : 1) || b.at - a.at).slice(0, EXAMPLES);
    console.log(`  ${g.slice(0, 40).padEnd(40)} ${xs.map((r) => `${r.conv} ${jst(r.at)}（${r.w}・${r.m.directionSub}）`).join(" / ")}`);
  }
  if (JSON_OUT) {
    writeFileSync(JSON_OUT, rows.map((r) => JSON.stringify({ id: r.id, conv: r.conv, at: new Date(r.at).toISOString(), kind: r.kind, writer: r.w, cause: r.m.cause, causeSub: r.m.causeSub, direction: r.m.direction, directionSub: r.m.directionSub, hits: r.m.hits, unseen: r.m.unseen, overrideRule: r.m.overrideRule, repeatSeen: r.m.repeatSeen, stationGap: r.m.stationGap, destSeen: r.m.destSeen, firstAix: r.m.firstAix, destH: r.m.destH, brain: r.brain, notes: r.m.notes })).join("\n") + "\n", "utf8");
    console.log(`\n番ごとの印 ${rows.length}行 → ${JSON_OUT}`);
  }
  if (WRITE) {
    const day = new Date(nowMs + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10); // 晩の鍵（audit-aix-text-weak と同じ・22時と翌2時は同じ晩）
    const month = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 7);
    const q = flipQualityRows({ all: flipRows, takeuchi: flipTk }, month);
    const { error } = await sb.from("quality_daily").upsert(q.map((r) => ({ day, source: SOURCE, ...r })), { onConflict: "day,metric,scope" });
    if (error) return fail(`quality_daily: ${error.message}`);
    console.log(`\nquality_daily に ${q.length}行（${day}・aix_flip:*・記録だけ）`);
  }
}
main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
