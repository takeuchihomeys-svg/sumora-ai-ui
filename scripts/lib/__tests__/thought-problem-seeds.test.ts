// 実行: npx tsx scripts/lib/__tests__/thought-problem-seeds.test.ts
// 2026-12-24 作業員W1（台帳 #1624）: 竹内さんの決めから試験の問題の種を作る（境目の読み・考えの選び・正解の出どころ・場面の順）。値はすべて合成
import { splitDecisionTitle, decisionBoundaries, thoughtOfDecision, decisionPhrases, sendForDecision, decisionIdsInExam, sceneOrder, planSeeds, planExamThoughtRows, type SeedDecision, type SeedThought, type SeedSend } from "../thought-problem-seeds";
import { inheritThoughtKbIds, kbLineMapOf } from "../../../app/lib/kb-heir";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const ARROW = "【決定】見積書を送った後のお礼だけの番の次の一手 — 内覧まだ→内覧へ・内覧は済んだが申込はまだ→申込へ・申込の経験あり→申込へ・それ以外→内覧へ（12/24 竹内さん）";
const NEG = "【決定】2回目以降の「何卒よろしくお願い致します」の線 — 誘いで終える通と確認の約束で終える通には付けない・了承だけで続ける通には付ける（12/24 竹内さん）";
const PLAIN = "【決定】以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事は「〇〇さんお久しぶりです！！ お世話になっております！！」で始める（12/24 竹内さん）";

console.log("題の読み");
{
  const s = splitDecisionTitle(ARROW);
  t("頭の札と終わりの（日付 竹内さん）を外し、— で頭と本文に分ける", s.head === "見積書を送った後のお礼だけの番の次の一手" && s.body.startsWith("内覧まだ→内覧へ") && !s.body.includes("12/24"), JSON.stringify(s));
  t("— が無い題は頭だけ", splitDecisionTitle(PLAIN).body === "" && splitDecisionTitle(PLAIN).head.startsWith("以前お部屋を"));
}

console.log("境目");
{
  const b = decisionBoundaries(ARROW);
  t("「A→X」の組は3つまで（それぞれ A の時は X）", b.length === 3 && b[0].value === "内覧まだ" && b[0].move === "内覧へ" && b[1].value === "内覧は済んだが申込はまだ" && b[1].move === "申込へ" && b.every((x) => x.polarity === "must"), JSON.stringify(b));
  const all = decisionBoundaries(ARROW, 5);
  t("「それ以外→」は no の側", all.some((x) => x.side === "no" && x.value === "それ以外" && x.move === "内覧へ"), JSON.stringify(all));
  const n = decisionBoundaries(NEG);
  t("「〜には付けない」は must_not・頭の「」の言い回しを付ける物に", n[0].value === "誘いで終える通と確認の約束で終える通" && n[0].polarity === "must_not" && n[0].move === "「何卒よろしくお願い致します」を付ける", JSON.stringify(n));
  t("「〜には付ける」は must", n.some((x) => x.value === "了承だけで続ける通" && x.polarity === "must" && x.move === "「何卒よろしくお願い致します」を付ける"), JSON.stringify(n));
  const p = decisionBoundaries(PLAIN);
  t("境目の形が無い決めは全体で1つ（value なし・move は頭）", p.length === 1 && p[0].value === null && !!p[0].move && p[0].polarity === null, JSON.stringify(p));
}

console.log("考えの選び");
{
  const th: SeedThought[] = [
    { id: "ax:stage", kind: "axis", kb_ids: [] }, { id: "st:nanitozo_by_end_role", kind: "style", kb_ids: [] }, { id: "or:estimate_next_by_stage", kind: "order", kb_ids: ["aaaaaaaa-0000-4000-8000-000000000001"] },
    { id: "pr:move_next_step", kind: "principle", kb_ids: [] },
  ];
  t("決めを根拠に持つ考えが先", thoughtOfDecision({ kbId: "aaaaaaaa-0000-4000-8000-000000000001", quote: "何卒", context: null }, th)?.id === "or:estimate_next_by_stage");
  const w = thoughtOfDecision({ kbId: "bbbbbbbb-0000-4000-8000-000000000002", quote: "x", context: NEG }, th);
  t("語の表で当たる考え（何卒→書き方の考え）", w?.id === "st:nanitozo_by_end_role" && w.how === "words" && w.hits.includes("何卒"), JSON.stringify(w));
  t("表に無い考えは選ばない・当たらなければ null", thoughtOfDecision({ kbId: "c", quote: "久しぶり", context: null }, th) === null);
  t("多く当たる方（段の語2つ＞次の一歩の語1つ）", thoughtOfDecision({ kbId: "d", quote: "内覧済みで申込の経験がある人は申込へ", context: null }, th)?.id === "ax:stage");
}

console.log("正解の出どころ（竹内さんの送信）");
{
  t("「」の切れ端: 〇〇さんを外し・どの通にもある言い回しは使わない", JSON.stringify(decisionPhrases(PLAIN)) === JSON.stringify(["お久しぶりです"]) && decisionPhrases(NEG).length === 0, JSON.stringify([decisionPhrases(PLAIN), decisionPhrases(NEG)]));
  const d: SeedDecision = { recordId: 5, kbId: "eeeeeeee-0000-4000-8000-000000000005", quote: PLAIN, context: null, scene: "ack", saidAt: "2026-12-20T03:00:00Z" };
  const sends: SeedSend[] = [
    { recordId: 50, quote: "YUMAさんお久しぶりです！！ お世話になっております！！", scene: "ack", saidAt: "2026-12-18T03:00:00Z" },
    { recordId: 51, quote: "YUMAさんお久しぶりです！！", scene: "ack", saidAt: "2026-12-10T03:00:00Z" },
    { recordId: 52, quote: "YUMAさんお久しぶりです！！", scene: "cost", saidAt: "2026-12-20T03:00:00Z" },
    { recordId: 53, quote: "YUMAさんお久しぶりです！！", scene: "ack", saidAt: "2026-10-01T03:00:00Z" },
  ];
  t("同じ場面・30日以内・近い順に1つ", sendForDecision(d, sends)?.recordId === 50);
  t("決めの場面が無ければ選ばない", sendForDecision({ ...d, scene: null }, sends) === null);
}

console.log("問題に出る決め・場面の順");
{
  const ids = decisionIdsInExam([JSON.stringify({ q: "q001", decisions: [{ kb: "8ab7558d" }], note: "正解は 2302ca81-1111-2222-3333-444444444444 の決め" }), "abcdef123（9字は数えない）"]);
  t("問題・spec の8字の id を拾う（9字の並びは拾わない）", ids.has("8ab7558d") && ids.has("2302ca81") && !ids.has("abcdef12") && !ids.has("bcdef123"), [...ids].join());
  t("場面の順は竹内さんの送信の多い順", sceneOrder([{ scene: "cost" }, { scene: "viewing" }, { scene: "viewing" }, { scene: null }]).join() === "viewing,cost");
}

console.log("種の計画");
{
  const th: SeedThought[] = [{ id: "ax:stage", kind: "axis", kb_ids: [] }, { id: "st:nanitozo_by_end_role", kind: "style", kb_ids: [] }, { id: "st:returning_opening", kind: "style", kb_ids: [] }, { id: "or:estimate_next_by_stage", kind: "order", kb_ids: [] }];
  const decisions: SeedDecision[] = [
    { recordId: 1, kbId: "11111111-0000-4000-8000-000000000001", quote: "竹内さんの言葉", context: ARROW, scene: "cost", saidAt: "2026-12-24T03:00:00Z" },
    { recordId: 2, kbId: "22222222-0000-4000-8000-000000000002", quote: NEG, context: null, scene: "viewing", saidAt: "2026-12-23T03:00:00Z" },
    { recordId: 3, kbId: "33333333-0000-4000-8000-000000000003", quote: PLAIN, context: null, scene: "viewing", saidAt: "2026-12-22T03:00:00Z" },
    { recordId: 4, kbId: "44444444-0000-4000-8000-000000000004", quote: "【決定】問題のある決め", context: null, scene: "viewing", saidAt: "2026-12-21T03:00:00Z" },
    { recordId: 6, kbId: "66666666-0000-4000-8000-000000000006", quote: "【決定】どの考えにも当たらない決め", context: null, scene: "apply", saidAt: "2026-12-20T03:00:00Z" },
  ];
  const sends: SeedSend[] = [
    { recordId: 70, quote: "YUMAさんお久しぶりです！！", scene: "viewing", saidAt: "2026-12-22T05:00:00Z" },
    { recordId: 71, quote: "x", scene: "viewing", saidAt: "2026-12-22T05:00:00Z" }, { recordId: 72, quote: "y", scene: "cost", saidAt: "2026-12-22T05:00:00Z" },
  ];
  const plan = planSeeds({ decisions, thoughts: th, sends, examIds: new Set(["44444444"]) });
  t("問題のある決めは外す・数える", plan.withProblems === 1 && !plan.rows.some((r) => r.kb_id.startsWith("44444444")));
  t("場面の順（送信の多い viewing が先）→ 新しい順", plan.rows[0].kb_id.startsWith("22222222") && plan.rows.findIndex((r) => r.kb_id.startsWith("11111111")) > plan.rows.findIndex((r) => r.kb_id.startsWith("33333333")), plan.rows.map((r) => r.problem_id).join());
  t("境目ごとに決めの本文の種（seed:<kb8>:<n>・正解は決めの記録）", plan.rows.filter((r) => r.kb_id.startsWith("11111111")).map((r) => r.problem_id).join() === "seed:11111111:1,seed:11111111:2,seed:11111111:3" && plan.rows.filter((r) => r.kb_id.startsWith("11111111")).every((r) => r.gold_source === "decision_text" && r.gold_record_id === 1 && r.thought_id === "or:estimate_next_by_stage"));
  t("言い回しを含む竹内さんの送信があれば owner_send の種を1つ", plan.rows.some((r) => r.problem_id === "seed:33333333:s1" && r.gold_source === "owner_send" && r.gold_record_id === 70 && r.thought_id === "st:returning_opening"));
  t("どの考えにも当たらない決めは種にせず数える", plan.noThought.length === 1 && plan.noThought[0].kb8 === "66666666");
  t("全部 seed・backfill・正解の出どころは3つのどれか", plan.rows.every((r) => r.status === "seed" && r.origin === "backfill" && ["owner_send", "decision_text", "owner_answer"].includes(r.gold_source)));
  t("同じ (考え, 問題) は1つ（表の主キー）", new Set(plan.rows.map((r) => `${r.thought_id}|${r.problem_id}`)).size === plan.rows.length);
}

// 2026-12-25 作業員W1（#1667 ③・当てはめの輪 (e) の正解）: 試験の問題（q###）の決めの欄 → 考え⇔問題の行。値はすべて合成
console.log("試験の問題の行（planExamThoughtRows）");
{
  const th: SeedThought[] = [
    { id: "or:check_before_estimate", kind: "order", kb_ids: ["aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"] },
    { id: "or:promise_then_aix", kind: "order", kb_ids: ["bbbbbbbb-0000-4000-8000-000000000002", "cccccccc-0000-4000-8000-000000000003"] },
    { id: "ax:timing", kind: "axis", kb_ids: ["dddddddd-0000-4000-8000-000000000004"] },
    { id: "BAD id", kind: "axis", kb_ids: ["eeeeeeee-0000-4000-8000-000000000005"] },
  ];
  // dddddddd は8字→uuid は引けるが決めの記録（recId）が無い＝退役か取り込み前
  const kbFull = new Map([["aaaaaaaa", "aaaaaaaa-0000-4000-8000-000000000001"], ["bbbbbbbb", "bbbbbbbb-0000-4000-8000-000000000002"], ["cccccccc", "cccccccc-0000-4000-8000-000000000003"], ["dddddddd", "dddddddd-0000-4000-8000-000000000004"], ["eeeeeeee", "eeeeeeee-0000-4000-8000-000000000005"]]);
  const recId = new Map([["kb:aaaaaaaa-0000-4000-8000-000000000001", 101], ["kb:bbbbbbbb-0000-4000-8000-000000000002", 102], ["kb:cccccccc-0000-4000-8000-000000000003", 103], ["kb:eeeeeeee-0000-4000-8000-000000000005", 105]]);
  const specs = [
    { id: "q001", decisions: [{ kb: "aaaaaaaa", move: "AIX:property_check_result", polarity: "allow" }] },
    { id: "q002", decisions: [{ kb: "bbbbbbbb", move: "2段:estimate", polarity: "allow" }] },
    { id: "q003", decisions: [{ kb: "cccccccc", move: "AIX:estimate_sheet", polarity: "allow" }, { kb: "bbbbbbbb", move: "AIX:estimate_sheet", polarity: "forbid" }] },
    { id: "q004", decisions: [{ kb: "ffffffff", move: "返信:answer", polarity: "allow" }] },
    { id: "q005", decisions: [{ kb: "dddddddd", move: "AIX:phone_call", polarity: "allow" }] },
    { id: "q006", writer: "employee", decisions: [{ kb: "aaaaaaaa", move: "AIX:property_check_result", polarity: "allow" }] },
    { id: "q007" },
    { id: "seed:1", decisions: [{ kb: "aaaaaaaa", move: "AIX:property_check_result", polarity: "allow" }] },
    { id: "q008", decisions: [{ kb: "eeeeeeee", move: "AIX:estimate_sheet", polarity: "allow" }, { kb: "AAAAAAAA-0000", move: "AIX:property_check_result", polarity: "allow" }] },
  ];
  const p = planExamThoughtRows({ specs, thoughts: th, kbFull, recId });
  const of = (q: string) => p.rows.filter((r) => r.problem_id === q);
  t("決めを根拠に持つ考えが行になる（正解は決めの記録・試験に入っている問題）", of("q001").length === 1 && of("q001")[0].thought_id === "or:check_before_estimate" && of("q001")[0].gold_record_id === 101 && of("q001")[0].gold_source === "decision_text" && of("q001")[0].status === "in_exam" && of("q001")[0].origin === "backfill" && of("q001")[0].kb_id === "aaaaaaaa-0000-4000-8000-000000000001");
  t("1つの決めが2つの考えの根拠なら2行（両方の考えの問題）", of("q002").map((r) => r.thought_id).sort().join() === "or:check_before_estimate,or:promise_then_aix");
  t("allow は向きなし（null）・move は決めの欄のまま", of("q002").every((r) => r.polarity === null && r.move === "2段:estimate" && r.side === "yes"));
  const q3 = of("q003");
  t("同じ問題で同じ考えに2つの決め → 1行に寄せて forbid を残す（must_not）・寄せた数を数える", q3.length === 2 && q3.find((r) => r.thought_id === "or:promise_then_aix")?.polarity === "must_not" && q3.find((r) => r.thought_id === "or:promise_then_aix")?.kb_id.startsWith("bbbbbbbb") === true && p.merged === 1, JSON.stringify(q3));
  t("考えに当たらない決めは行にせず穴に数える（推測で埋めない）", of("q004").length === 0 && p.noThought.ffffffff === 1);
  t("決めの記録が無い決めは行にしない（noRecord）", of("q005").length === 0 && p.noRecord.join() === "dddddddd");
  t("従業員の正解の問題は入れない・数える", of("q006").length === 0 && p.employee === 1);
  t("決めの欄の無い問題は数えない・問題の id の形が違えば入れない", p.withDecisions === 8 && p.badProblemId === 1 && !p.rows.some((r) => r.problem_id === "seed:1"));
  t("id の形の違う考えは使わない・決めの 8字は大文字でも先頭8字で読む", of("q008").length === 1 && of("q008")[0].thought_id === "or:check_before_estimate" && of("q008")[0].move === "AIX:property_check_result" && p.noThought.eeeeeeee === 1);
  t("付いた問題の数・考えごとの数・主キーは1つ", p.covered === 4 && p.byThought["or:check_before_estimate"] === 4 && p.byThought["or:promise_then_aix"] === 2 && new Set(p.rows.map((r) => `${r.thought_id}|${r.problem_id}`)).size === p.rows.length, JSON.stringify(p.byThought));
}

// 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 考えの根拠の決めが退役していても、読む時に今の後継ぎへ読み替えて問題の決めと結ぶ（元の id は残す）
console.log("退役した決めの後継ぎ（kb-heir）");
{
  const OLD = "aaaaaaaa-0000-4000-8000-000000000001", NEW = "bbbbbbbb-0000-4000-8000-000000000002";
  const by = kbLineMapOf([{ id: OLD, is_current: false, superseded_by: NEW }, { id: NEW, is_current: true, superseded_by: null }]);
  const th: SeedThought[] = [{ id: "or:heir_test", kind: "order", kb_ids: [OLD] }];
  const specs = [{ id: "q901", decisions: [{ kb: "bbbbbbbb", move: "AIX:物件", polarity: "allow" }] }, { id: "q902", decisions: [{ kb: "aaaaaaaa", move: "返信", polarity: "forbid" }] }];
  const kbFull = new Map([["bbbbbbbb", NEW], ["aaaaaaaa", OLD]]), recId = new Map([[`kb:${NEW}`, 91], [`kb:${OLD}`, 92]]);
  const before = planExamThoughtRows({ specs, thoughts: th, kbFull, recId });
  const heir = inheritThoughtKbIds(th, by).rows;
  const after = planExamThoughtRows({ specs, thoughts: heir, kbFull, recId });
  t("前: 新しい決めの問題は考えに当たらない（穴に数える）", before.rows.length === 1 && before.rows[0].problem_id === "q902" && before.noThought["bbbbbbbb"] === 1, JSON.stringify(before.noThought));
  t("後: 新しい決めの問題も古い決めを根拠に持つ考えに当たる・古い決めの問題もそのまま", after.rows.length === 2 && after.rows.some((r) => r.problem_id === "q901" && r.thought_id === "or:heir_test" && r.kb_id === NEW) && after.rows.some((r) => r.problem_id === "q902") && !after.noThought["bbbbbbbb"], JSON.stringify(after.rows.map((r) => [r.problem_id, r.kb_id.slice(0, 8)])));
  const d: Pick<SeedDecision, "kbId" | "quote" | "context"> = { kbId: NEW, quote: "語の当たらない決め", context: null };
  t("決めの考え（thoughtOfDecision）も後継ぎの id で根拠から選ぶ（元の表では当たらない）", thoughtOfDecision(d, th) === null && thoughtOfDecision(d, heir)?.how === "evidence" && thoughtOfDecision(d, heir)?.id === "or:heir_test", JSON.stringify([thoughtOfDecision(d, th), thoughtOfDecision(d, heir)]));
  t("読み替えは写し（元の考えの kb_ids は元のまま）", JSON.stringify(th[0].kb_ids) === JSON.stringify([OLD]) && JSON.stringify(heir[0].kb_ids) === JSON.stringify([OLD, NEW]));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
