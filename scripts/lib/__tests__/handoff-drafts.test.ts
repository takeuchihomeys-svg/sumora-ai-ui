// npx tsx scripts/lib/__tests__/handoff-drafts.test.ts — 渡しの記録と下書き（2026-12-01 作業員L・純関数）
import assert from "node:assert/strict";
import { handoffLineOf, ownerOfGap, duplicateOf, handoffDraftsOf } from "../handoff-drafts";
import { handoffTitlesOf } from "../gap-intake";

// ① 1行の形（gap-intake の handoffTitlesOf がそのまま読める）
const now = Date.parse("2026-12-01T10:00:00+09:00");
const line = handoffLineOf({ to: "作業員L", title: " 現状把握の\n物差しを毎晩1行 ", nowMs: now });
assert.equal(line, '{"at":"2026-12-01T10:00:00+09:00","to":"作業員L","title":"現状把握の 物差しを毎晩1行"}');
assert.deepEqual(handoffTitlesOf(line, now + 3_600_000), ["頼み（作業員L）: 現状把握の 物差しを毎晩1行"]);
assert.throws(() => handoffLineOf({ to: "", title: "x" }));

// ② 受け持ち: 土台の表の持ち主が先・無ければ分野の仮の表
const fo = new Map([["n.promise", "作業員L"]]);
const g = (key: string, o: Record<string, unknown>) => ({ key, source: "found_gap", foundation: null, scene: null, station: null, cause: "unknown", what: "x", count: 1, convs: [], examIds: [], firstSeen: "d", lastSeen: "d", ...o }) as never;
assert.equal(ownerOfGap(g("a", { foundation: "n.promise", source: "conductor_miss" }), fo), "作業員L", "土台の持ち主が先");
assert.equal(ownerOfGap(g("b", { source: "conductor_miss" }), fo), "作業員A");
assert.equal(ownerOfGap(g("c", {}), fo), null);
// 二重
assert.equal(duplicateOf(g("d", { what: "完成度の段が7日止まった: 輪の自動" }), { ledgerTitles: [], kbTitles: [], handoffTitles: ["頼み（作業員L）: 完成度の段が7日止まった: 輪の自動 を直す"] })?.startsWith("渡し済み"), true);
assert.equal(duplicateOf(g("e", { what: "短い" }), { ledgerTitles: ["短い"], kbTitles: [], handoffTitles: [] }), null, "6字未満は照らさない");
assert.equal(duplicateOf(g("f", { ledgerId: 12 }), { ledgerTitles: [], kbTitles: [], handoffTitles: [] }), "台帳 #12");
// ③ 作業員ごとに1通・二重と受け持ちの無い穴は外す・上から
const gaps = [
  g("k1", { source: "conductor_miss", what: "統括の外れ: 了承の番", count: 9, convs: ["aaaaaaaa-1111"] }),
  g("k2", { source: "conductor_miss", what: "統括の外れ: 質問の番", count: 5 }),
  g("k3", { what: "分野の分からない穴" }),
  g("k4", { source: "exam_miss", scene: "ack", what: "試験の外れ: お礼の番を返さなかった", count: 3, examIds: ["q101"] }),
  g("k5", { source: "promise_life", what: "約束の段が細い: 期限の前", count: 4, ledgerId: 77 }),
];
const r = handoffDraftsOf(gaps, { foundationOwner: fo, ledgerTitles: [], kbTitles: [], handoffTitles: [], subdivided: new Set(["k1"]), weakOf: (d) => (d === "統括" ? 0.3 : 0.1) });
assert.deepEqual(r.drafts.map((d) => [d.to, d.key]), [["作業員A", "k1"], ["作業員L", "k4"], ["作業員C", "k1"]], "A は1通目だけ・L は k4・関係の地図の k5 は台帳にある（二重）・C は試験の問題の無い一番上の k1");
assert.match(r.drafts[2].text, /試験の問題を作る: 統括の外れ: 了承の番/);
assert.match(r.drafts[0].text, /差 0\.3）・細分化の案 あり/);
assert.match(r.drafts[0].text, /会話 aaaaaaaa（|会話 aaaaaaaa$/m);
assert.match(r.drafts[1].text, /試験の問題 q101/);
assert.match(r.drafts[1].text, /handoff-log\.ts --to=作業員L --title="返信の穴: 試験の外れ: お礼の番を返さなかった"/);
assert.deepEqual(r.skipped.map((s) => s.key), ["k3", "k5"], "k3 は受け持ちが無い・k5 は D の台帳 #77 と二重");
// 2026-12-01: 見つけ口を語より先に（名前に AIX が入った返信の穴は返信）・関係の地図は土台の持ち主より先に D
assert.equal(ownerOfGap(g("x", { source: "exam_miss", what: "試験の外れ: お礼の番を AIX にした" }), fo), "作業員L");
assert.equal(ownerOfGap(g("y", { source: "promise_life", foundation: "n.promise" }), fo), "作業員D");
console.log("handoff-drafts ok 18");
