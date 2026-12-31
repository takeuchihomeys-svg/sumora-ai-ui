// 実行: npx tsx scripts/lib/__tests__/st2-move-predict.test.ts
// 2026-12-24 夜 作業員W1（台帳 #1639）: 第2の竹内の一手の予想の組み立て（材料に正解・ブレインの答え・種類と札を入れない／手本は前の日付・別の会話／
//   符号の読み・採点は試験と同じ judgePath／場面の線と0円の物差し2つ）。値はすべて合成
import {
  agoLabel, sceneOfSub, inputOfProblem, moveUserPrompt, moveSystemPrompt, pickExamples, baselineOf, normalizeMoveCode, parseMoveAnswer,
  scoreMove, summarizeEval, st2SceneLine, silverRowOf, allowedMoveCodes, checkPatterns, stateOf, prevStaffOf, ST2_OTHER_SCENE_MAX,
  type St2Problem, type St2EvalRow,
} from "../st2-move-predict";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", C = "cccccccc-0000-4000-8000-000000000003", D = "dddddddd-0000-4000-8000-000000000004";
const P = (id: string, conv: string, at: string, sub: string, accept: string[], extra: Partial<St2Problem> & Record<string, unknown> = {}): St2Problem & Record<string, unknown> => ({
  id, conv, at, sub, hourJst: 14, customer: "サンプルハイツ北堀江 101号室はまだ空いていますか", accept, mustNot: [],
  context: [
    { s: "staff", t: "YUMA様 こちらの物件はいかがでしょうか", aix: true, ago: 120 },
    { s: "customer", t: "サンプルハイツ北堀江 101号室はまだ空いていますか", aix: false, ago: 0 },
  ],
  ...extra,
});

console.log("時計と場面の字");
t("何分前の字（分・時間・日・不明）", agoLabel(5) === "5分前" && agoLabel(125) === "2時間前" && agoLabel(3000) === "2日前" && agoLabel(null) === "時刻不明", [agoLabel(5), agoLabel(125), agoLabel(3000)].join());
t("場面は sub の頭（無ければ -）", sceneOfSub("question:その他") === "question" && sceneOfSub("") === "-" && sceneOfSub(null) === "-");

console.log("\n予想の材料に入れない物（正解・ブレインの答え・種類と札・画像の URL）");
const leaky = P("q901", A, "2026-12-10T05:00:00Z", "question:募集状況", ["AIX:property_check_result"], {
  mustNot: ["返信"], why: "答えの印W", staffText: "答えの印S", prodBrain: { action: "答えの印B", mode: "aix", cp: null, src: null, dir: "" },
  type: "答えの印T", tags: ["答えの印G", "書き手:竹内さん"], writerNote: "答えの印N",
  context: [{ s: "staff", t: "モデルコート西長堀 202号室の資料です", aix: true, ago: 300, img: "https://example.invalid/答えの印I.png", lm: "答えの印L" } as never, { s: "customer", t: "ここ空いてますか", aix: false, ago: 0, it: "floor_plan" }],
  pc: { desired_area: "西区", rent_max: 80000, pet: false, ai_summary: null, last_property_sent_at: "2026-12-09T00:00:00Z" },
});
const up = moveUserPrompt(leaky, []);
t("この番の問いに 答えの印 が1つも無い（why・staffText・prodBrain・type・tags・画像・引用の id）", !/答えの印/.test(up), (up.match(/答えの印./g) ?? []).join());
t("この番の正解（AIX:property_check_result・してはいけない 返信）を出さない", !up.includes("AIX:property_check_result") && !up.includes("してはいけない"));
t("画像の種類の名前は残す・条件と記録の行が入る", up.includes("［画像の種類: floor_plan］") && up.includes("希望エリア: 西区") && up.includes("ペット: なし") && up.includes("物件を送った事: あり"), up);
const x = inputOfProblem(leaky);
t("会話はこちら（AIX）とお客様を分けて古い順", x.tail.length === 2 && x.tail[0].startsWith("こちら（AIX）・5時間前") && x.tail[1].startsWith("お客様・0分前"), x.tail.join(" | "));
t("伏せの関数を通す（文・条件・お客様の発言）", (() => { const m = moveUserPrompt(leaky, [], [], (s) => s.replace(/西長堀|西区|ここ/g, "◯")); return !/西長堀|西区/.test(m) && m.includes("この番のお客様の発言: サンプルハイツ北堀江"); })());

console.log("\n台帳は数と AIX の種類だけ");
const st = stateOf({
  sent_properties: [{ ago: 600, row: { property_name: "サンプルハイツ北堀江", recruitment_checked_at: "x" } }, { ago: 90, row: { property_name: "モデルコート西長堀" } }],
  estimate_records: [{ ago: 30, row: { initial_cost_yen: 123456 } }],
  aix_usage_logs: [{ ago: 30, row: { aix_type: "estimate_sheet", generated_text: "YUMA様 御見積書です" } }, { ago: 600, row: { aix_type: "property_check_result", check_pattern: "available" } }, { ago: 5, row: { aix_type: "" } }],
});
t("送った物件・見積・AIX の数と種類（新しい順）", st.join("／") === "送った物件 2件（最後 2時間前・募集状況を確かめた 1件）／作った御見積書 1件（最後 30分前）／最近送った AIX（新しい順）: estimate_sheet（30分前）、property_check_result/available（10時間前）", st.join("／"));
t("物件名・金額・本文は入れない", !/サンプルハイツ|123456|御見積書です/.test(st.join()));
t("前のこちらの通: こちらが後に送った通（afterOurs）は飛ばし、お客様の通の前の通", prevStaffOf([{ s: "staff", t: "前" }, { s: "customer", t: "問い" }, { s: "staff", t: "後" }])?.t === "前" && prevStaffOf([{ s: "customer", t: "問い" }]) === null);

console.log("\n手本（前の日付・別の会話・同じ sub → 同じ場面 → 他の場面は3つまで）");
const target = P("q900", A, "2026-12-10T05:00:00Z", "question:募集状況", ["AIX:property_check_result"]);
const pool: St2Problem[] = [
  P("q801", A, "2026-12-01T05:00:00Z", "question:募集状況", ["返信"]),                 // 同じ会話 → 外す
  P("q802", B, "2026-12-10T01:00:00Z", "question:募集状況", ["返信"]),                 // 同じ日 → 外す
  P("q803", B, "2026-12-11T01:00:00Z", "question:募集状況", ["返信"]),                 // 先の日 → 外す
  P("q804", C, "2026-12-08T05:00:00Z", "question:募集状況", []),                       // 正解なし → 外す
  P("q805", B, "2026-12-05T05:00:00Z", "question:募集状況", ["2段:check"]),
  P("q806", C, "2026-12-07T05:00:00Z", "question:募集状況", ["AIX:property_check_result"]),
  P("q807", D, "2026-12-06T05:00:00Z", "question:その他", ["返信"]),
  P("q808", D, "2026-12-02T05:00:00Z", "cost:見積", ["AIX:estimate_sheet"]),
  P("q809", B, "2026-12-03T05:00:00Z", "cost:見積", ["2段:estimate"]),
  P("q810", C, "2026-12-04T05:00:00Z", "viewing:内覧", ["AIX:viewing_invite"]),
  P("q811", C, "2026-12-01T05:00:00Z", "ack:お礼", ["返信"]),
];
const ex = pickExamples(target, pool);
t("順: 同じ sub の新しい順 → 同じ場面 → 他の場面（新しい順・3つまで）", ex.map((p) => p.id).join() === "q806,q805,q807,q810,q809,q808", ex.map((p) => p.id).join());
t("他の場面は ST2_OTHER_SCENE_MAX まで", ex.filter((p) => sceneOfSub(p.sub) !== "question").length === ST2_OTHER_SCENE_MAX);
t("k で切る", pickExamples(target, pool, 2).map((p) => p.id).join() === "q806,q805");
const bl = baselineOf(target, ex);
t("0円の物差し: 場面の多い一手（question の3つは1つずつ → 新しい q806）・近い手本は同じ場面の1つ目", bl.majority === "AIX:property_check_result" && bl.nearest === "AIX:property_check_result", JSON.stringify(bl));
t("同じ場面の手本が無ければ null", (() => { const b = baselineOf(P("q902", A, "2026-12-10T05:00:00Z", "apply:申込", ["返信"]), ex); return b.majority === null && b.nearest === null; })());
const exPrompt = moveUserPrompt(target, ex.slice(0, 2));
t("手本には竹内さんの一手と他の正解・してはいけない道を書く", exPrompt.includes("竹内さんの一手: AIX:property_check_result") && exPrompt.includes("竹内さんの一手: 2段:check") && exPrompt.startsWith("【手本】（竹内さん本人の番・2件）"), exPrompt.slice(0, 300));

console.log("\n符号の読み（一覧に無い符号は読めない）");
const pat = checkPatterns()[0] ?? "";
t("全角の：・空白・括弧を揃える", normalizeMoveCode("2段：check") === "2段:check" && normalizeMoveCode(" 【返信】 ") === "返信" && normalizeMoveCode("AIX：estimate_sheet") === "AIX:estimate_sheet");
t("確認の型はカタログの値だけ", !!pat && normalizeMoveCode(`AIX:property_check_result/${pat}`) === `AIX:property_check_result/${pat}` && normalizeMoveCode("AIX:property_check_result/作った型") === null, pat);
t("一覧に無い符号・字でない物は null", normalizeMoveCode("AIX:made_up") === null && normalizeMoveCode(3) === null && normalizeMoveCode("") === null);
t("一覧は返信系6つ＋AIX（acknowledge_check は出さない）", allowedMoveCodes().slice(0, 6).join() === "返信,2段:check,2段:pickup,2段:estimate,2段:photo,なし" && !allowedMoveCodes().includes("AIX:acknowledge_check") && allowedMoveCodes().includes("AIX:property_check_result"));
const a1 = parseMoveAnswer("答え: {\"code\":\"2段：check\",\"second\":\"2段:check\",\"sure\":140,\"kb\":[\"ABCDEF12\",\"zz\",\"abcdef12\"],\"why\":\"まだ確認していない\"} 以上");
t("JSON を読む: 2番目が同じなら null・確からしさは 0〜100・kb は8字の id だけ（重ねない）", !!a1 && a1.code === "2段:check" && a1.second === null && a1.sure === 100 && a1.kb.join() === "abcdef12" && a1.why === "まだ確認していない", JSON.stringify(a1));
t("読めない（JSON でない・符号が一覧に無い）は null", parseMoveAnswer("返信です") === null && parseMoveAnswer("{\"code\":\"AIX:made_up\"}") === null && parseMoveAnswer("{code: 返信}") === null);

console.log("\n採点（試験と同じ judgePath）");
t("物件の AIX は族で当たる（AIX:物件 の正解に property_recommendation）", (() => { const s = scoreMove("AIX:property_recommendation", ["AIX:物件"]); return s.code && s.route; })());
t("返信系の道は合っても符号が違えば外れ（正解 2段:check に 返信）", (() => { const s = scoreMove("返信", ["2段:check"]); return !s.code && s.route; })());
t("2段 の正解に 2段:pickup は当たる・してはいけない 2段:pickup なら外れ", scoreMove("2段:pickup", ["2段"]).code && !scoreMove("2段:pickup", ["2段"], ["2段:pickup"]).code);
t("道が違う（正解 返信 に AIX）は道も符号も外れ・null は外れ", (() => { const s = scoreMove("AIX:estimate_sheet", ["返信"]); const n = scoreMove(null, ["返信"]); return !s.code && !s.route && !n.code && !n.route; })());
t("確認の型の正解は型まで要る（型なしの AIX:property_check_result は外れ）", !!pat && !scoreMove("AIX:property_check_result", ["AIX:property_check_result/mgmt_parking"]).code);

console.log("\n場面の線（番10以上・下の端 道80%・符号70%）と0円の物差し2つ");
const row = (id: string, scene: string, llm: boolean | null, base: boolean): St2EvalRow => ({ id, scene, examples: 8, llm: llm === null ? null : { code: llm, route: llm }, majority: { code: base, route: true }, nearest: { code: base, route: true }, sure: 80 });
const strong = Array.from({ length: 20 }, (_, i) => row(`s${i}`, "conditions", true, i < 10));
const weak = Array.from({ length: 12 }, (_, i) => row(`w${i}`, "cost", i < 9 ? true : i < 11 ? false : null, i < 6));
const tie = Array.from({ length: 20 }, (_, i) => row(`t${i}`, "ack", true, true));
const sum = summarizeEval([...strong, ...weak, ...tie]);
const sc = (s: string) => sum.perScene.find((e) => e.scene === s)!;
t("全部当たる20問・物差し半分 → 使う", sc("conditions").use && sc("conditions").over.code && sc("conditions").beats, JSON.stringify(sc("conditions")));
t("12問で9つ（75%・下の端 50%）→ 線の下・読めない1つは外れに数える", !sc("cost").use && !sc("cost").over.code && sc("cost").unread === 1 && sc("cost").llm.code === 9 && sc("cost").llm.n === 12, JSON.stringify(sc("cost")));
t("線は超えたが0円の物差しも全部当たる → 使わない（物差しより当たらない）", sc("ack").over.code && !sc("ack").beats && !sc("ack").use && st2SceneLine(sc("ack")).includes("【線は超えたが0円の物差しより当たらない】"));
t("全体の行と1行の字（数と符号だけ）", sum.all.n === 52 && st2SceneLine(sc("conditions")).startsWith("- conditions: 金 20問｜第2の竹内 道 100%") && st2SceneLine(sc("conditions")).endsWith("【使う】"), st2SceneLine(sc("conditions")));

console.log("\n問いの前置き（system は回の中で同じ字・お客様の文は入れない）");
const s1 = moveSystemPrompt(), s2 = moveSystemPrompt();
t("system は毎回同じ字", s1 === s2 && s1.length > 500);
t("system に符号が全部と答えの形がある・お客様の文は無い", allowedMoveCodes().every((c) => s1.includes(`- ${c}:`)) && s1.includes("{\"code\":\"<符号>\"") && !s1.includes("サンプルハイツ"));
t("銀の行: 使う場面だけ use", (() => { const r = silverRowOf(target, "abc123def456", { code: "2段:check", second: null, sure: 70, kb: [], why: "" }, new Set(["question"])); const r2 = silverRowOf(P("q903", B, "2026-12-10T05:00:00Z", "cost:見積", ["返信"]), "h", { code: "返信", second: null, sure: 50, kb: [], why: "" }, new Set(["question"])); return r.use && r.scene === "question" && r.hash === "abc123def456" && !r2.use; })());

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
