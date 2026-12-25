// 実行: npx tsx scripts/lib/__tests__/second-takeuchi-thoughts.test.ts
// 2026-12-24 作業員W1（台帳 #1613／#1624）: ②考えの最初の種（軸9・原則10・足した10＝12/25 #1667 で順番3本）と、根拠の記録の id への引き直し（合成の id だけ）
import { seedThoughts, thoughtRows, ST2_THOUGHT_READERS } from "../second-takeuchi-thoughts";
import { AXES, PRINCIPLES } from "../takeuchi-model";
import { ST2_THOUGHT_ID_RE } from "../../../app/lib/second-takeuchi-records";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const seeds = seedThoughts();
console.log("種");
t("軸9・原則10・足した10（書き方4・順番6）", seeds.length === AXES.length + PRINCIPLES.length + 10 && seeds.filter((s) => s.kind === "style").length === 4 && seeds.filter((s) => s.kind === "order").length === 6, String(seeds.length));
// 2026-12-25 作業員W1（#1667 ③・当てはめの輪 (e) の正解の考え）: 足した順番の考え3つは分かれ道の形（両側）・根拠は試験の問題の決め
{
  const pr = seeds.find((s) => s.id === "or:promise_then_aix"), ck = seeds.find((s) => s.id === "or:check_before_estimate"), pl = seeds.find((s) => s.id === "or:place_after_date_fixed");
  t("順番の考え3つがある（約束の返信が先か・見積の前の確認・日にちが決まったら待ち合わせ）", !!pr && !!ck && !!pl && [pr, ck, pl].every((s) => s!.kind === "order"));
  t("約束の返信と見積の前の確認は分かれ道（when_yes と when_no の両方）", !!pr?.when_yes && !!pr?.when_no && !!ck?.when_yes && !!ck?.when_no);
  t("根拠の決め（初期費用は返信が先 a55046e1・7日以上は確認が先 72696e93・待ち合わせが先 5cb26143）", !!pr?.kb8.includes("a55046e1") && !!ck?.kb8.includes("72696e93") && !!ck?.kb8.includes("aa2c50ef") && pl?.kb8.join() === "5cb26143");
  t("持ち込みの見積の決め 7b18f795 は両方の考えの根拠（約束が先・確認が先）", !!pr?.kb8.includes("7b18f795") && !!ck?.kb8.includes("7b18f795"));
}
t("id は表の CHECK の形・重ならない", seeds.every((s) => ST2_THOUGHT_ID_RE.test(s.id)) && new Set(seeds.map((s) => s.id)).size === seeds.length, seeds.filter((s) => !ST2_THOUGHT_ID_RE.test(s.id)).map((s) => s.id).join());
t("軸は ax:・原則は pr:（takeuchi-model の id のまま）", AXES.every((a) => seeds.some((s) => s.id === `ax:${a.id}` && s.kind === "axis")) && PRINCIPLES.every((p) => seeds.some((s) => s.id === `pr:${p.id}` && s.kind === "principle" && s.rank === p.rank)));
t("根拠の id は8字の小文字の16進だけ", seeds.every((s) => [...s.kb8, ...s.q8].every((x) => /^[0-9a-f]{8}$/.test(x))));
t("段の軸に「申込したことある人」の決めを足した", seeds.find((s) => s.id === "ax:stage")!.kb8.includes("337c7690"));
t("軸の値は axis_values に（文の言い換えをしない）", JSON.stringify(seeds.find((s) => s.id === "ax:timing")!.axis_values) === JSON.stringify({ values: AXES.find((a) => a.id === "timing")!.values }));
t("足した考えは根拠の決めを持つ（何卒・見積の次の一手）", seeds.find((s) => s.id === "st:nanitozo_by_end_role")!.kb8.join() === "8ab7558d,8a8f4004" && seeds.find((s) => s.id === "or:estimate_next_by_stage")!.q8.join() === "e9af6c50");
t("何卒の考えは付ける時・付けない時の両方を持つ", !!seeds.find((s) => s.id === "st:nanitozo_by_end_role")!.when_yes && !!seeds.find((s) => s.id === "st:nanitozo_by_end_role")!.when_no);

console.log("表の行");
{
  const kbFull = new Map([["8ab7558d", "8ab7558d-0000-4000-8000-000000000001"], ["8a8f4004", "8a8f4004-0000-4000-8000-000000000002"], ["238d40e8", "238d40e8-0000-4000-8000-000000000003"]]);
  const qFull = new Map([["674d88cc", "674d88cc-0000-4000-8000-000000000004"]]);
  const recId = new Map([["kb:8ab7558d-0000-4000-8000-000000000001", 11], ["kb:8a8f4004-0000-4000-8000-000000000002", 12], ["oq:674d88cc-0000-4000-8000-000000000004", 14]]);
  const { rows, noEvidence, badId } = thoughtRows(seeds, { kbFull, qFull, recId });
  const nan = rows.find((r) => r.id === "st:nanitozo_by_end_role");
  t("根拠の記録の id（決め2つ）", !!nan && nan.evidence_record_ids.join() === "11,12" && nan.kb_ids.length === 2 && nan.status === "hypothesis");
  const blank = rows.find((r) => r.id === "st:blank_after_greeting");
  t("決めの記録が無くても答えの記録があれば入る（kb_ids は引けた決めの uuid）", !!blank && blank.evidence_record_ids.join() === "14" && blank.kb_ids.join() === "238d40e8-0000-4000-8000-000000000003");
  t("根拠の記録が1つも無い考えは入れない（表の CHECK と同じ）", noEvidence.includes("st:greeting_overnight") && !rows.some((r) => r.id === "st:greeting_overnight") && rows.every((r) => r.evidence_record_ids.length >= 1));
  t("読む所は4つ・作った人の印", rows.every((r) => r.readers.join() === ST2_THOUGHT_READERS.join() && r.created_by === "second-takeuchi-import --thoughts"));
  t("id の形の違う種・重なりは入れない", thoughtRows([{ ...seeds[0], id: "ax:Bad-Id" }, seeds[0], seeds[0]], { kbFull, qFull, recId }).badId.join() === "ax:Bad-Id," + seeds[0].id && badId.length === 0);
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
