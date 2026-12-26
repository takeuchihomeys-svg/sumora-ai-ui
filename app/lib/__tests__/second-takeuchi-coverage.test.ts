// 実行: npx tsx app/lib/__tests__/second-takeuchi-coverage.test.ts
// 2026-12-24 作業員W1（台帳 #1635）: 第2の竹内の種類ごとの「元の数＝入った数」・元ごとの読んだ数・毎日の回の数・流れの点検の判定（2回続けば赤）。値はすべて合成
import {
  st2CoverageOf, st2IdentityOf, st2CoverageRunOf, st2CoverageVerdict, st2CoverageLines, st2MarkPrefixOf, st2Ref8, st2UnknownWriterText, st2GapText,
  st2ThoughtCoverageOf, st2ThoughtText, ST2_THOUGHT_MISS_KEYS,
  ST2_KINDS_NO_BUILDER, ST2_KIND_SOURCE_LABEL, type St2CoverageRun,
} from "../second-takeuchi-coverage";
import { ST2_KINDS } from "../second-takeuchi-records";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

console.log("印の頭・8字");
t("印の頭は op・tc・tx・st2 だけ（msg: は印でない）", st2MarkPrefixOf("tc:abc") === "tc" && st2MarkPrefixOf("st2:7") === "st2" && st2MarkPrefixOf("msg:1") === null && st2MarkPrefixOf("tc") === null);
t("8字の id（頭つき）", st2Ref8("msg:3f2a9c1b-0000-4000-8000-000000000001") === "msg:3f2a9c1b" && st2Ref8("turn:501") === "turn:501");
t("11種類すべてに元の欄がある・作る口の無い種類は2つ", ST2_KINDS.every((k) => !!ST2_KIND_SOURCE_LABEL[k]) && ST2_KINDS_NO_BUILDER.join() === "pointer,exemplar");

console.log("種類ごとの元の数＝入った数");
const records = [
  { origin_ref: "kb:k1", kind: "decision" as const, also_in: ["op:11"] },
  { origin_ref: "msg:m2", kind: "sent_line" as const, also_in: ["tc:m2"] },
  { origin_ref: "aix:a1", kind: "pressed_aix" as const, also_in: ["msg:m3", "st2:7"] },
  { origin_ref: "turn:501", kind: "edited_draft" as const, also_in: ["msg:m2"] },
];
const table = new Map([
  ["kb:k1", { origin_ref: "kb:k1", also_in: ["op:11"] }],
  ["msg:m2", { origin_ref: "msg:m2", also_in: [] as string[] }],
  ["aix:a1", { origin_ref: "aix:a1", also_in: ["msg:m3", "st2:7", "tx:t9"] }],
  ["msg:old", { origin_ref: "msg:old", also_in: ["tc:old"] }],
]);
const cov = st2CoverageOf({
  records,
  unresolved: [{ into: "msg:old", also: "tc:old" }, { into: "msg:m3", also: "tx:t9" }, { into: "msg:gone", also: "tc:gone" }, { into: "msg:docs", also: "tc:docs" }],
  table,
  pressedByMsg: new Map([["msg:m3", table.get("aix:a1")!]]),
  skippedRefs: new Map([["msg:docs", "msg:apply_docs"]]),
});
t("表にある行は入った・無い行は抜け（8字）", cov.kinds.decision.inTable === 1 && cov.kinds.sent_line.inTable === 1 && cov.kinds.edited_draft.missing === 1 && cov.kinds.edited_draft.missing8[0] === "turn:501", JSON.stringify(cov.kinds));
t("作らなかった種類は全部0", cov.kinds.answer.built === 0 && cov.kinds.pointer.built === 0 && cov.kinds.exemplar.built === 0);
t("印: 行き先の行にあれば入った・無ければ抜け", cov.marks.op.inTable === 1 && cov.marks.st2.inTable === 1 && cov.marks.tc.missing === 1 && cov.marks.tc.missing8[0] === "tc:m2", JSON.stringify(cov.marks));
t("窓の外の行き先: 表の行にあれば入った（tc:old）・AIX の送信は押した AIX の行（tx:t9）", cov.marks.tc.inTable === 1 && cov.marks.tx.inTable === 1);
t("行き先なしは理由つき（入れなかった送信の理由・無ければ表にも窓にも無い）・抜けに数えない", cov.marks.tc.noTarget === 2 && cov.marks.tc.noTargetWhy["msg:apply_docs"] === 1 && cov.marks.tc.noTargetWhy["表にも窓にも無い"] === 1 && cov.marks.tc.missing === 1, JSON.stringify(cov.marks.tc));
t("表に無い行の印は抜け（行が無ければ印も無い）", (() => { const c = st2CoverageOf({ records: [{ origin_ref: "msg:x", kind: "sent_line", also_in: ["tc:x"] }], unresolved: [], table: new Map() }); return c.kinds.sent_line.missing === 1 && c.marks.tc.missing === 1; })());

console.log("元ごとの読んだ数＝行き先の和");
const id = st2IdentityOf({ kb: 3, op: 2, msg: 5, turn: 1, conversations: 9 }, { kb: { built: 1, merged: 0, skipped: 2 }, op: { built: 1, merged: 1, skipped: 0 }, msg: { built: 3, merged: 0, skipped: 1 } }, ["kb", "op", "msg", "turn", "mem"]);
t("和が合う元は差0・合わない元は差（途中で止まった）・行き先の無い元は全部が差・読まなかった元は出ない", id.kb.gap === 0 && id.op.gap === 0 && id.msg.gap === 1 && id.turn.gap === 1 && !("mem" in id) && !("conversations" in id), JSON.stringify(id));

console.log("毎日の回の数（result_json.coverage）");
const uw = { days: 30, staffSends: 2790, takeuchiSure: 136, employeeSure: 2620, unknown: 34, unknownAix: 3 };
const run = st2CoverageRunOf({ from: "2026-12-16T20:20:00Z", to: "2026-12-23T20:20:00Z", coverage: cov, identity: { kb: id.kb, op: id.op }, timeBudgetHit: false, errors: [], unknownWriter: uw, ms: 1200 });
t("抜けのある所だけ（種類の名・印:<頭>）・8字つき・数え切れた", run.complete && run.missing.edited_draft === 1 && run.missing["印:tc"] === 1 && !("decision" in run.missing) && run.missing8.edited_draft[0] === "turn:501" && run.built === 4 && run.inTable === 3 && run.noTarget === 2, JSON.stringify(run));
const cut = st2CoverageRunOf({ from: "a", to: "b", coverage: cov, identity: { msg: id.msg }, timeBudgetHit: true, errors: ["x: 500"], unknownWriter: null, ms: 1 });
t("時間切れ・誤り・和の差は数え切れない回（理由つき）", !cut.complete && cut.why.length === 3 && cut.identityGaps.msg === 1 && cut.why[2].includes("msg +1"), JSON.stringify(cut.why));
t("表を引けなかった回も数え切れない", !st2CoverageRunOf({ from: "a", to: "b", coverage: null, identity: {}, timeBudgetHit: false, errors: [], unknownWriter: null, ms: 1 }).complete);
t("書き手の分からない送信の文（数と割合・うち AIX）", st2UnknownWriterText(uw) === "書き手の分からない送信 34/2790（30日・1.2%・うち AIX 3）" && st2UnknownWriterText(null) === "", st2UnknownWriterText(uw));

console.log("流れの点検の判定（2回続けば赤）");
const ok: St2CoverageRun = { ...run, missing: {}, missing8: {}, inTable: 4 };
const missA: St2CoverageRun = { ...run, missing: { edited_draft: 1 }, missing8: { edited_draft: ["turn:501"] } };
const missB: St2CoverageRun = { ...run, missing: { sent_line: 2 }, missing8: { sent_line: ["msg:m9"] } };
const at = (d: number) => `2026-12-${d}T20:20:00Z`;
t("数えた回が無い＝？（前の版の回・月曜の回は飛ばす）", st2CoverageVerdict([{ at: at(23), coverage: null }, { at: at(22), coverage: { skipped: "monday" } }]).state === "unknown");
t("全部入った＝緑（入った/元・窓・書き手の分からない送信）", (() => { const v = st2CoverageVerdict([{ at: at(23), coverage: ok }]); return v.state === "ok" && v.why.includes("元の数＝入った数 4/4") && v.why.includes("34/2790"); })());
t("抜け1回目は待つ（緑・次も続けば赤）", (() => { const v = st2CoverageVerdict([{ at: at(23), coverage: missA }, { at: at(22), coverage: ok }]); return v.state === "ok" && v.why.startsWith("抜け 1回目"); })());
t("2回続けて同じ所が抜けた＝赤（例の8字つき）", (() => { const v = st2CoverageVerdict([{ at: at(23), coverage: missA }, { at: at(22), coverage: { skipped: "monday" } }, { at: at(21), coverage: missA }]); return v.state === "bad" && v.why.includes("edited_draft 1") && v.why.includes("turn:501"); })());
t("2回続けて抜けても所が違えば待つ", st2CoverageVerdict([{ at: at(23), coverage: missA }, { at: at(22), coverage: missB }]).state === "ok");
t("2回続けて数え切れない＝赤", st2CoverageVerdict([{ at: at(23), coverage: cut }, { at: at(22), coverage: cut }]).state === "bad");
t("数え切れない回は1回なら待つ・その前の回の抜けと続けない", st2CoverageVerdict([{ at: at(23), coverage: cut }, { at: at(22), coverage: missA }]).state === "ok" && st2CoverageVerdict([{ at: at(23), coverage: missA }, { at: at(22), coverage: cut }]).state === "ok");

console.log("竹内さんの決めの段の外と印の行き先なし（12/24 夜 W1 #1635・統括役「見張りの1行」）");
{
  const r2 = st2CoverageRunOf({ from: "2026-12-16T20:20:00Z", to: "2026-12-23T20:20:00Z", coverage: cov, identity: { kb: id.kb, op: id.op }, timeBudgetHit: false, errors: [], unknownWriter: null, ms: 1, skipped: { "kb:not_p01": 3, "msg:apply_docs": 2 } });
  t("回に kb:not_p01 と行き先なしの理由（<頭>:<理由>）を残す", r2.kbNotP01 === 3 && r2.noTargetWhy != null && Object.keys(r2.noTargetWhy).every((k) => /^(op|tc|tx|st2):/.test(k)), JSON.stringify({ k: r2.kbNotP01, w: r2.noTargetWhy }));
  t("1行: 段の外の数・行き先なしの数と理由", st2GapText(r2).startsWith("竹内さんの決めの段の外 3・印の行き先なし ") && st2GapText({ noTarget: 0 }) === "", st2GapText(r2));
  const a3: St2CoverageRun = { ...r2, missing: {}, missing8: {}, inTable: 4 };
  const z: St2CoverageRun = { ...a3, kbNotP01: 0 };
  t("段の外が数え切れた2回続けば赤・1回なら緑で数を出す・前の版の回（数なし）は続けない", (() => { const v2 = st2CoverageVerdict([{ at: at(23), coverage: a3 }, { at: at(22), coverage: a3 }]); const v1 = st2CoverageVerdict([{ at: at(23), coverage: a3 }, { at: at(22), coverage: z }]); const v0 = st2CoverageVerdict([{ at: at(23), coverage: a3 }, { at: at(22), coverage: ok }]); return v2.state === "bad" && v2.why.includes("段の外（P2/P3）") && v1.state === "ok" && v1.why.includes("竹内さんの決めの段の外 3") && v0.state === "ok"; })());
  t("前の版の回は行き先なしを今まで通り1回だけ出す（重ねない）", (() => { const v = st2CoverageVerdict([{ at: at(23), coverage: z }]); return (v.why.match(/印の行き先なし/g) ?? []).length === 1; })());
}

// 2026-12-26 作業員W1（#1763 (d)）: ②考えの種＝表（お客様の番と仕事の進め方を分けて）。抜けは同じ「2回続けば赤」の線
console.log("考えの種＝表（#1763）");
{
  const tc = st2ThoughtCoverageOf({
    customer: ["ax:stage", "or:new_one", "or:new_one"], work: ["em:root_first", "em:new_a", "em:new_b"],
    noEvidence: ["em:new_b"], badId: [],
    table: { ids: ["ax:stage", "em:root_first", "pr:old_extra", "st:gone"], retired: ["st:gone"] },
  });
  t("お客様の番と仕事の進め方を分けて数える（重なった種は1つ）", tc.customer.seeds === 2 && tc.customer.inTable === 1 && tc.customer.missing8.join() === "or:new_one" && tc.work.seeds === 3 && tc.work.inTable === 1 && tc.work.missing === 2, JSON.stringify(tc));
  t("表に無い種のうち根拠の記録が無い物を分ける・表にあって種に無い（退役は除く）", tc.work.noEvidence === 1 && tc.customer.noEvidence === 0 && tc.extra === 1, JSON.stringify(tc));
  t("1行: 種＝表の数と注記（数だけ）", st2ThoughtText(tc) === "考えの種＝表 お客様の番 1/2・仕事の進め方 1/3（根拠の記録が無い 1・表にあって種に無い 1）" && st2ThoughtText(null) === "", st2ThoughtText(tc));
  const all = st2ThoughtCoverageOf({ customer: ["ax:stage"], work: ["em:root_first"], table: { ids: ["ax:stage", "em:root_first"] } });
  t("全部入った＝抜け0・注記なし", all.customer.missing === 0 && all.work.missing === 0 && st2ThoughtText(all) === "考えの種＝表 お客様の番 1/1・仕事の進め方 1/1");
  const runT = st2CoverageRunOf({ from: "2026-12-18T20:20:00Z", to: "2026-12-25T20:20:00Z", coverage: cov, identity: { kb: id.kb, op: id.op }, timeBudgetHit: false, errors: [], unknownWriter: null, ms: 1, thoughts: tc });
  t("回: 抜けの鍵「考え」「考え:work」・記録の元の数には足さない", runT.missing[ST2_THOUGHT_MISS_KEYS.customer] === 1 && runT.missing[ST2_THOUGHT_MISS_KEYS.work] === 2 && runT.missing8["考え:work"].join() === "em:new_a,em:new_b" && runT.built === run.built && runT.inTable === run.inTable && runT.thoughts === tc, JSON.stringify(runT.missing));
  const okT: St2CoverageRun = { ...runT, missing: {}, missing8: {}, inTable: 4, thoughts: all };
  const missT: St2CoverageRun = { ...okT, missing: { "考え:work": 2 }, missing8: { "考え:work": ["em:new_a", "em:new_b"] }, thoughts: tc };
  t("考えの抜けが2回続けば赤（例の id つき）", (() => { const v = st2CoverageVerdict([{ at: at(27), coverage: missT }, { at: at(26), coverage: missT }]); return v.state === "bad" && v.why.includes("考え:work 2") && v.why.includes("em:new_a"); })());
  t("考えの抜け1回目は待つ・緑の1行に種＝表の数", (() => { const v1 = st2CoverageVerdict([{ at: at(27), coverage: missT }, { at: at(26), coverage: okT }]); const v0 = st2CoverageVerdict([{ at: at(27), coverage: okT }]); return v1.state === "ok" && v1.why.startsWith("抜け 1回目") && v0.state === "ok" && v0.why.includes("考えの種＝表 お客様の番 1/1・仕事の進め方 1/1"); })());
  t("前の版の回（考えの数なし）と続けて赤にしない", st2CoverageVerdict([{ at: at(27), coverage: missT }, { at: at(26), coverage: ok }]).state === "ok");
  const errT = st2CoverageRunOf({ from: "a", to: "b", coverage: cov, identity: { kb: id.kb, op: id.op }, timeBudgetHit: false, errors: [], unknownWriter: null, ms: 1, thoughtsError: "takeuchi_thoughts(state): 500" });
  t("悪い入力: 考えの表を読めない回は記録の数え切れたかに入れない・誤りを出す", errT.complete === true && errT.thoughts === undefined && errT.thoughtsError === "takeuchi_thoughts(state): 500" && !Object.keys(errT.missing).some((k) => k.startsWith("考え")) && st2CoverageVerdict([{ at: at(27), coverage: { ...errT, missing: {}, missing8: {} } }]).why.includes("考えの表を読めない"));
}

console.log("手元の台本の報告");
const lines = st2CoverageLines(cov, id, uw);
t("11種類が1行ずつ（元 ＝／≠ 入った）・印4行・元ごとの和・書き手の分からない送信", lines.filter((l) => /^- [a-z_]+（/.test(l)).length === 11 && lines.some((l) => l.startsWith("- edited_draft") && l.includes("≠") && l.includes("turn:501")) && lines.filter((l) => /^- (op|tc|tx|st2): /.test(l) && !l.includes("読んだ")).length === 4 && lines.some((l) => l.startsWith("- msg: 読んだ 5 ≠")) && lines.some((l) => l.includes("34/2790")), lines.join("\n"));
t("報告は数と8字の id だけ（文が無い）", lines.every((l) => !/架空|サンプルハイツ/.test(l)));

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
