// scripts/lib/__tests__/phrase-hand-edit.test.ts — 句の型を「竹内さんが下書きを手で直した番の数」で並べる（#1833・統括役の頼み）の構造の試験（作り物の文だけ）
//   見る物: 手で直した（light・heavy）と書き直し（rewrite）と直していない（same）の分け・足す／外すの向き・直近の月・食い違いの鍵は側が違う番だけ・
//   同じ番の同じ鍵は1回・並べの順・悪い入力と壊れた束ねを止める・行の名は ASCII
// 実行: npx tsx scripts/lib/__tests__/phrase-hand-edit.test.ts
import assert from "node:assert/strict";
import { phraseSourceOf, editClassOf } from "../phrase-source";
import { aggregateHandEdits, handEditRank, handMetricRows, selfCheckHandEdits, HAND_PHRASE_KEYS, type HandTurnIn } from "../phrase-hand-edit";

let ok = 0;
function t(name: string, fn: () => void): void { fn(); ok++; console.log(`ok ${ok} - ${name}`); }

const NAME = "テストさん";
const NANI = "何卒よろしくお願い致します！！";
const BODY = "ご条件ありがとうございます！！\n梅田周辺で1LDK・家賃9万円以内のお部屋をピックアップしてお送りさせて頂きます！！\n初期費用も最大限抑えられるよう交渉させて頂きます！！";
const K = `${NAME}\n\nかしこまりました😊！！\n\n${BODY}`;
const H = `${NAME}\n\nはい😊！！\n\n${BODY}`;
const OTHER = `${NAME}\n\n内覧の日程は土曜の午後で確定しております、当日は現地で直接お待ちしております、駐車場はございませんので電車でお越しください`;
const rep = (draft: string, sent: string) => phraseSourceOf({ draft, sent });
const turn = (draft: string, sent: string, at = "2026-12-10T01:00:00Z", hits?: HandTurnIn["hits"]): HandTurnIn => ({ report: rep(draft, sent), at, hits });

t("前提: 作り物の文の直しの大きさ（手で足した＝light・書き直し＝rewrite・同じ＝same）", () => {
  assert.equal(editClassOf(K, `${K}\n${NANI}`), "light");
  assert.equal(editClassOf(K, OTHER), "rewrite");
  assert.equal(editClassOf(K, K), "same");
  assert.equal(rep(K, `${K}\n${NANI}`).ok, true);
});

const TURNS: HandTurnIn[] = [
  turn(K, `${K}\n${NANI}`, "2026-12-10T01:00:00Z"), // 何卒を手で足した（直近）
  turn(`${K}\n${NANI}`, K, "2026-09-10T01:00:00Z"), // 何卒を手で外した（古い）
  turn(K, H, "2026-11-10T01:00:00Z", [{ key: "opener.greet_none~example_kashikomari", draft: "b", tk: "none" }, { key: "opener.greet_none~example_kashikomari", draft: "b", tk: "none" }]), // 開口を替えた（直近）・同じ鍵が2回
  turn(K, K, "2026-12-11T01:00:00Z", [{ key: "opener.greet_none~example_kashikomari", draft: "b", tk: "b" }]), // 直していない・鍵は出たが同じ側
  turn(K, OTHER, "2026-10-10T01:00:00Z", [{ key: "opener.greet_none~example_kashikomari", draft: "b", tk: "a" }]), // 書き直し
];

t("句ごと: 手で直した番を足す／外すの向きと直近で数える・同じ番と書き直しは手の直しに入れない", () => {
  const a = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  assert.deepEqual(selfCheckHandEdits(a), []);
  assert.equal(a.turns, 5);
  assert.equal(a.recentTurns, 3);
  assert.equal(a.edited, 3);
  assert.equal(a.rewritten, 1);
  assert.deepEqual(a.phrases.nanisotsu, { hand: 2, added: 1, removed: 1, rewrite: 0, recentHand: 1, recentAdded: 1, recentRemoved: 0, recentRewrite: 0 });
  assert.equal(a.phrases.op_kashikomari.hand, 1);
  assert.equal(a.phrases.op_kashikomari.removed, 1);
  assert.equal(a.phrases.op_hai.added, 1);
  assert.equal(a.phrases.opener.hand, 1); // 替えた＝added
  assert.equal(a.phrases.opener.added, 1);
  assert.ok(a.phrases.op_kashikomari.rewrite >= 1); // 書き直しの番は別に
  for (const k of HAND_PHRASE_KEYS) assert.ok(a.phrases[k], k);
});

t("食い違いの鍵: 側が違う番だけ手の直し・同じ番の同じ鍵は1回・向きは 下書き>竹内さん", () => {
  const a = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  const c = a.conflicts["opener.greet_none~example_kashikomari"];
  assert.deepEqual(c, { n: 3, recentN: 2, hand: 1, recentHand: 1, rewrite: 1, recentRewrite: 0, moves: { "b>none": 1 } });
});

t("並べ: 全部の手の直しの多い順・直近で並べると直近の多い順", () => {
  const a = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  const all = handEditRank(a, "all", { withConflicts: true });
  assert.equal(all[0].key, "nanisotsu");
  assert.equal(all[0].hand, 2);
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].hand >= all[i].hand);
  const rec = handEditRank(a, "recent", { withConflicts: true });
  for (let i = 1; i < rec.length; i++) assert.ok(rec[i - 1].recentHand >= rec[i].recentHand);
  assert.ok(rec.some((r) => r.key === "conflict:opener.greet_none~example_kashikomari" && r.moves?.["b>none"] === 1));
  assert.equal(handEditRank(a, "all", { top: 3 }).length, 3);
});

t("悪い入力: ok でない報告・時刻の無い番・直近の月の形の誤り・悪い鍵は点検に数える", () => {
  const bad = aggregateHandEdits([
    { report: rep("", "x") },
    { report: rep(K, `${K}\n${NANI}`), at: "そのうち" },
    { report: rep(K, H), at: "2026-12-01T00:00:00Z", hits: [{ key: "開口", draft: "a", tk: "b" }] },
  ], { recentFrom: "11月" });
  assert.equal(bad.problems.report_not_ok, 1);
  assert.equal(bad.problems.at_bad, 1);
  assert.equal(bad.problems.recent_from_bad, 1);
  assert.equal(bad.problems.hit_key_bad, 1);
  assert.equal(bad.recentTurns, 0);
  assert.deepEqual(selfCheckHandEdits(bad), []);
});

t("壊れた束ね（足す＋外すが合わない・向きの数が合わない・向きの鍵の形）を自己点検で止める", () => {
  const a = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  a.phrases.nanisotsu.added += 1;
  assert.ok(selfCheckHandEdits(a).includes("split:nanisotsu"));
  const b = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  b.conflicts["opener.greet_none~example_kashikomari"].moves["b>none"] = 5;
  assert.ok(selfCheckHandEdits(b).includes("conflict_moves:opener.greet_none~example_kashikomari"));
  const c = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  c.conflicts["opener.greet_none~example_kashikomari"].moves = { "x>y": 1 };
  assert.ok(selfCheckHandEdits(c).some((x) => x.startsWith("conflict_move_key:")));
  const d = aggregateHandEdits(TURNS, { recentFrom: "2026-11" });
  d.edited = 0;
  assert.ok(selfCheckHandEdits(d).some((x) => x.startsWith("range:")));
});

t("quality_daily の行: 名は phrase_hand: の ASCII・重ならない・数は有限・空でも壊れない", () => {
  const rows = handMetricRows(aggregateHandEdits(TURNS, { recentFrom: "2026-11" }));
  const names = rows.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length);
  for (const r of rows) { assert.ok(/^phrase_hand:[\x21-\x7e]{1,110}$/.test(r.metric), r.metric); assert.ok(Number.isFinite(r.value) && Number.isFinite(r.n)); }
  assert.ok(names.includes("phrase_hand:nanisotsu") && names.includes("phrase_hand:turns") && names.includes("phrase_hand:conflict.opener.greet_none~example_kashikomari"));
  assert.ok(/^[\x20-\x7e]*$/.test(JSON.stringify(rows)));
  assert.ok(handMetricRows(aggregateHandEdits([], { recentFrom: "2026-11" })).every((r) => Number.isFinite(r.value)));
});

console.log(`\n${ok} ok`);
