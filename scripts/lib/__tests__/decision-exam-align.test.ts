// 2026-12-01 作業員D: 竹内さんの決め × 試験の正解 の照らし（語の当て方・向き・食い違い・届き・穴）
// 実行: npx tsx scripts/lib/__tests__/decision-exam-align.test.ts
import assert from "node:assert/strict";
import { reachClassOf, movesOfDecision, alignConflicts, reachOf, reachByMarks, switchesOfDecision, scenesOfDecision, alignGaps, polarityAt, type KbDecision } from "../decision-exam-align";

const D = (id: string, insight: string): KbDecision => ({ id: `${id}-0000`, title: "竹内さんの決定", insight, priority: 1, tags: ["竹内さんの決定"] });
// 12/01 に見つけた実物の形（q159）: 「内覧調整の AIX も外れにしない」＝許す
const d1 = D("aaaaaaaa", "③q159: 最終の支払い金額は AIX【初期費用について】を先に／AIX【見積書送る】も正解／誘いの一文が基本だが、内覧調整の AIX も外れにしない＝良い答えの幅。");
const m1 = movesOfDecision(d1);
assert.ok(m1.some((m) => m.problem === "q159" && m.move === "AIX:viewing_invite" && m.polarity === "allow"), JSON.stringify(m1));
assert.ok(m1.some((m) => m.problem === "q159" && m.move === "AIX:estimate_sheet" && m.polarity === "allow"));
// 括弧の中の言い添えは向きに取らない（q151 の誤検出の元）
const d2 = D("bbbbbbbb", "⑥q151: ペットの結果は AIX【確認した→管理会社に確認した→ペット飼育について】（物件確認した ではない）");
assert.equal(movesOfDecision(d2).length, 0);
assert.equal(polarityAt("AIX【見積書送る】は×", 0, 10), "forbid");
assert.equal(polarityAt("内覧調整の AIX も外れにしない", 0, 9), "allow");
// 丸数字の項目の中では問題 id を引き継ぐ・別の項目には引き継がない
const d3 = D("cccccccc", "①q010: 返信が基本／確認の約束にしない②AIX【電話】でよい");
const m3 = movesOfDecision(d3);
assert.ok(m3.some((m) => m.problem === "q010" && m.move === "2段:check" && m.polarity === "forbid"));
assert.ok(m3.some((m) => m.problem === null && m.move === "AIX:phone_call"));
// 2026-12-26 統括役: 手の上書き（59137816 の⑧「2段（確認・見積の約束）に決まった番は締めで上書きしない（q133）」）＝語の当て方の「禁止」を許すに直す。
//   上書きの無い同じ文は今の当て方のまま（禁止と読む）＝上書きが効いていることを両方で確かめる
const d59 = { id: "59137816-0000", title: "ブレインが状況を読む根本", insight: "⑧関所で持ち込み・見積の依頼まで締めに倒れた（q133）→ 2段（確認・見積の約束）に決まった番は締めで上書きしない。", priority: 1, tags: [] } as KbDecision;
const m59 = movesOfDecision(d59);
assert.ok(m59.length === 2 && m59.every((m) => m.problem === "q133" && m.polarity === "allow"), JSON.stringify(m59));
assert.deepEqual(m59.map((m) => m.move).sort(), ["2段:check", "2段:estimate"]);
assert.ok(movesOfDecision(d59, {}).some((m) => m.problem === "q133" && m.move === "2段:estimate" && m.polarity === "forbid"));
assert.equal(alignConflicts([d59], [{ id: "q133", type: "複数の依頼", accept: ["2段:check", "2段:estimate"], mustNot: ["返信"] }]).rows.length, 0);
// 食い違い
const probs = [{ id: "q159", type: "AIXの種類", accept: ["AIX:cost_breakdown", "AIX:estimate_sheet"], mustNot: ["AIX:viewing_invite"] }, { id: "q010", type: "返信かAIXか", accept: ["返信", "2段:check"], mustNot: [] }];
const { rows, linked } = alignConflicts([d1, d2, d3], probs);
assert.equal(rows.length, 2);
assert.ok(rows.some((r) => r.problem === "q159" && r.kind === "試験が禁じる" && r.scene === "AIXの種類"));
assert.ok(rows.some((r) => r.problem === "q010" && r.kind === "試験が正解にしている"));
assert.deepEqual([...linked.keys()].sort(), ["aaaaaaaa", "cccccccc"]);
// 届きと穴
const reach = reachOf([["aaaaaaaa", "zzzzzzzz"], null, ["aaaaaaaa-1111"]], [...linked.keys()]);
assert.equal(reach.get("aaaaaaaa"), 2); assert.equal(reach.get("cccccccc"), 0);
const gaps = alignGaps(rows, linked, reach, "2026-12-01");
assert.equal(gaps.filter((g) => g.cause === "counting").length, 2);
assert.deepEqual(gaps.filter((g) => g.cause === "material").map((g) => g.what), ["決めccccccccがブレインに届いていない"]);
assert.equal(alignGaps(rows, linked, null, "2026-12-01").filter((g) => g.cause === "material").length, 0); // 昼は届きの穴を出さない
// 12/01 当て方を広げる: ①言い切り「AIX【X】で送る」は許す ②引用の中は向きに取らない ③場面の札で当てる（弱い＝穴にしない・多すぎる時は出さない）④材料の印の届き
assert.equal(polarityAt("AIX【見積書送る】から送る", 0, 11), "allow");
assert.equal(polarityAt("AIX【待ち合わせ】専用」は正しいが禁止にはしない", 0, 11), null);
const ds = { id: "dddddddd-0", title: "竹内さんの決定: 内覧の日が決まったら", insight: "AIX【待ち合わせ場所】で送る。MEETING_PLACE_LINE を使う", priority: 1, tags: ["場面:内覧"] } as KbDecision;
assert.deepEqual(scenesOfDecision(ds), ["viewing"]);
const pv = [{ id: "q1", scene: "viewing", accept: ["返信"], mustNot: ["AIX:meeting_place"] }, { id: "q2", scene: "cost", accept: ["返信"], mustNot: ["AIX:meeting_place"] }];
const w = alignConflicts([ds], pv);
assert.deepEqual(w.rows.map((r) => [r.problem, r.strength]), [["q1", "場面"]]);
assert.equal(alignGaps(w.rows, w.linked, null, "2026-12-01").length, 0); // 場面の当たりは穴にしない
const many = [...Array(6)].map((_, i) => ({ id: "v" + i, scene: "viewing", accept: ["返信"], mustNot: ["AIX:meeting_place"] }));
assert.equal(alignConflicts([ds], many).rows.length, 0); // 6問以上に当たる＝場面の一般の話＝出さない
assert.deepEqual(switchesOfDecision(ds, new Set(["MEETING_PLACE_LINE"])), ["MEETING_PLACE_LINE"]);
const rm = reachByMarks(["a,meeting_place", "b", null, "meeting_place"], new Map([["dddddddd", ["meeting_place"]], ["eeeeeeee", ["x"]]]));
assert.equal(rm.get("dddddddd"), 2); assert.equal(rm.get("eeeeeeee"), 0);
// 別の道で届く決め（会社の事実・コード）は届きの穴にしない（12/01 夜 05129f81・59137816）
const dd = alignGaps([], new Map([["05129f81", []], ["ffffffff", []]]), new Map([["05129f81", 0], ["ffffffff", 0]]), "2026-12-01");
assert.deepEqual(dd.map((g) => g.what), ["決めffffffffがブレインに届いていない"]);
// 届きの対象（12/01 夜）: 返信の判断の P0・状況の表の行・返信の判断の P1 だけ
const K = (id: string, priority: number, tags: string[]): KbDecision => ({ id: id + "-0", title: "t", insight: "i", priority, tags });
const P0 = (r: { tags: string[] }) => r.tags.includes("AIX"), P1 = (r: { tags: string[] }) => r.tags.includes("竹内さんの決定") && !r.tags.includes("試験");
const o = { sitIds: new Set(["s1111111-0"]), isReplyP0: P0 as never, isReplyP1: P1 as never };
assert.equal(reachClassOf(K("a", 0, ["AIX"]), o), "P0");
assert.equal(reachClassOf(K("b", 0, ["監査"]), o), null);
assert.equal(reachClassOf(K("s1111111", 1, []), o), "状況の表");
assert.equal(reachClassOf(K("c", 1, ["竹内さんの決定"]), o), "返信の P1");
assert.equal(reachClassOf(K("d", 1, ["竹内さんの決定", "試験"]), o), null);
const el = alignGaps([], new Map([["gggggggg", []], ["hhhhhhhh", []]]), new Map([["gggggggg", 0], ["hhhhhhhh", 0]]), "2026-12-01", (k) => k === "gggggggg");
assert.deepEqual(el.map((g) => g.what), ["決めggggggggがブレインに届いていない"]);
console.log("decision-exam-align: ok");
