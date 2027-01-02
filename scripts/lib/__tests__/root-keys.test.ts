// scripts/lib/__tests__/root-keys.test.ts — 台帳の行の根の鍵（#2235 問1・書く側と数える側が同じ形）
// 実行: npx tsx scripts/lib/__tests__/root-keys.test.ts
// 鍵の形は本番の quality_daily の metric の形（root_layer:<層>:<型>・検出器 B21 等）だけを使う。題は作った文
import assert from "node:assert/strict";
import { rootKeyNorm, rootKeysMerge, detKeyOf, weakKeyOf, aixKeyOf, rootKeysTopOf, rootKeyOfLayerMetric, rootCountsOf, rootKeysFromText, missOfRow, turnKeyOf, ROOT_KEYS_MAX } from "../root-keys";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

t("鍵をそろえる: 3種の頭・NFKC・形が合わない物は書かない・検出器の型は det に寄せる", () => {
  assert.equal(rootKeyNorm("det:B21"), "det:B21");
  assert.equal(rootKeyNorm(" det:Ｂ２１ "), "det:B21", "全角は NFKC でそろえる");
  assert.equal(rootKeyNorm("det:b21"), null, "小文字の検出器は形が違う");
  assert.equal(rootKeyNorm("root:gen:gen:dropped_next"), "root:gen:gen:dropped_next");
  assert.equal(rootKeyNorm("root:override:B21"), "det:B21", "層をまたいで1つ");
  assert.equal(rootKeyNorm("root:read:read:no_brain_direction:stale"), "root:read:read:no_brain_direction:stale");
  assert.equal(rootKeyNorm("root:read"), null, "層の合計は鍵にしない");
  assert.equal(rootKeyNorm("weak:reply.viewing_date_missing"), "weak:reply.viewing_date_missing");
  assert.equal(rootKeyNorm("weak:abc"), null, "短すぎる弱い所の key");
  assert.equal(rootKeyNorm("weak:作った 文の key です"), null, "空白の入った key");
  assert.equal(rootKeyNorm("B21"), null, "頭の無い鍵は書かない");
  assert.equal(rootKeyNorm(null), null);
});

t("足す: 重ねない・決まった並び（det→root→weak・字の順）・上限・悪い鍵は落とす", () => {
  assert.deepEqual(rootKeysMerge(["weak:reply.viewing_date_missing", "det:X02"], ["root:override:B21", "det:X02", "bad", null, "root:gen:gen:dropped_next"]),
    ["det:B21", "det:X02", "root:gen:gen:dropped_next", "weak:reply.viewing_date_missing"]);
  assert.deepEqual(rootKeysMerge(null), []);
  const many = Array.from({ length: 20 }, (_, i) => `det:B${String(i + 10)}`);
  assert.equal(rootKeysMerge(many).length, ROOT_KEYS_MAX);
  assert.deepEqual(rootKeysMerge(rootKeysMerge(many)), rootKeysMerge(many), "2回通しても同じ");
});

t("書く側の入口: 検出器・弱い所・quality_daily の metric（合計・進み・直った型・過去の型は鍵にしない）", () => {
  assert.equal(detKeyOf("F01"), "det:F01");
  assert.equal(weakKeyOf("aix.picker_missing_date"), "weak:aix.picker_missing_date");
  assert.equal(rootKeyOfLayerMetric("root_layer:gen:gen:dropped_next"), "root:gen:gen:dropped_next");
  assert.equal(rootKeyOfLayerMetric("root_layer:final:X02"), "det:X02");
  assert.equal(rootKeyOfLayerMetric("root_layer:read"), null);
  assert.equal(rootKeyOfLayerMetric("root_layer:progress"), null);
  assert.equal(rootKeyOfLayerMetric("root_layer_fixed:gen:gen:extra_fact"), null);
  assert.equal(rootKeyOfLayerMetric("root_layer_past:gen:gen:extra_fact"), null);
});

const LAYER = [
  { metric: "root_layer:read", value: 78, detail: null },
  { metric: "root_layer:progress", value: 245, detail: null },
  { metric: "root_layer:override:B21", value: 7, detail: { ledger: "B21" } },
  { metric: "root_layer:read:B21", value: 3, detail: { ledger: "B21" } },
  { metric: "root_layer:final:X02", value: 5, detail: { ledger: "X02" } },
  { metric: "root_layer:gen:gen:dropped_next", value: 16, detail: { ledger: null } },
  { metric: "root_layer:wording:wording:-", value: 34, detail: null },
  { metric: "root_layer:gen:gen:extra_fact", value: 0, detail: null },
];
const WEAK = [{ key: "reply.viewing_date_missing", occurrences: 4 }, { key: "short", occurrences: 9 }, { key: null, occurrences: 1 }];

t("数える側: 鍵ごとの件数・検出器は層をまたいで足す・合計と進みと 0件は数えない", () => {
  const c = rootCountsOf(LAYER, WEAK);
  assert.equal(c.get("det:B21"), 10, "override 7 ＋ read 3");
  assert.equal(c.get("det:X02"), 5);
  assert.equal(c.get("root:gen:gen:dropped_next"), 16);
  assert.equal(c.get("weak:reply.viewing_date_missing"), 4);
  assert.equal(c.has("root:gen:gen:extra_fact"), false, "0件は入れない");
  assert.equal(c.has("weak:short"), false, "形の合わない弱い所の key");
  assert.equal([...c.keys()].some((k) => k === "root:read" || k.includes("progress")), false);
});

t("列が無い行の当て方（今までの題の語と同じ）: 検出器は語として・弱い所はそのまま・型は <層>:<型> の末尾2つ", () => {
  const c = rootCountsOf(LAYER, WEAK);
  assert.deepEqual(rootKeysFromText("読みの上書き B21 を直す（X02 も）", c), ["det:B21", "det:X02"]);
  assert.deepEqual(rootKeysFromText("AB210 の数え", c), [], "語の途中の B21 は当てない");
  assert.deepEqual(rootKeysFromText("下書きで次の一手が消える gen:dropped_next", c), ["root:gen:gen:dropped_next"]);
  assert.deepEqual(rootKeysFromText("wording:- の型", c), [], "ありふれた型の名は当てない");
  assert.deepEqual(rootKeysFromText("弱い所 reply.viewing_date_missing の直し", c), ["weak:reply.viewing_date_missing"]);
  assert.deepEqual(rootKeysFromText(null, c), []);
});

t("行の外れの件数: 列が先（題の語より）・列が無ければ語・どちらも無ければ 0・出所を返す", () => {
  const c = rootCountsOf(LAYER, WEAK);
  const col = missOfRow({ root_keys: ["root:override:B21", "det:F99"], title: "X02 の直し" }, c);
  assert.deepEqual([col.n, col.source, col.keys], [10, "column", ["det:B21", "det:F99"]], "列があれば題の X02 は見ない・件数の無い鍵は 0");
  assert.deepEqual(col.refs, ["det:B21"]);
  const txt = missOfRow({ root_keys: [], title: "X02 の直し", next_step: "今: B21 を見る" }, c);
  assert.deepEqual([txt.n, txt.source], [15, "text"]);
  const none = missOfRow({ title: "手元の main を最新に合わせる" }, c);
  assert.deepEqual([none.n, none.source, none.refs], [0, "none", []]);
  const bad = missOfRow({ root_keys: ["B21", "weak:abc"], title: "X02" }, c);
  assert.equal(bad.source, "text", "形の合わない列の鍵だけなら語で当てる");
});

t("AIX の根（aix_root）: aix:<層>:<型>・検出器は返信と同じ det に寄せて足す・合計と進みは鍵にしない", () => {
  assert.equal(rootKeyOfLayerMetric("aix_root:read:read:viewing_invite-to-reply"), "aix:read:read:viewing_invite-to-reply");
  assert.equal(rootKeyOfLayerMetric("aix_root:override:B21"), "det:B21");
  assert.equal(rootKeyOfLayerMetric("aix_root:read"), null);
  assert.equal(rootKeyOfLayerMetric("aix_root:progress"), null);
  assert.equal(aixKeyOf("staff_only", "staff_only:reply"), "aix:staff_only:staff_only:reply");
  assert.equal(aixKeyOf("override", "B08"), "det:B08");
  const c = rootCountsOf([...LAYER, { metric: "aix_root:override:B21", value: 10, detail: { ledger: "B21" } }, { metric: "aix_root:read:read:viewing_invite-to-reply", value: 9, detail: null }]);
  assert.equal(c.get("det:B21"), 20, "返信 7＋3・AIX 10");
  assert.equal(c.get("aix:read:read:viewing_invite-to-reply"), 9);
  assert.deepEqual(rootKeysFromText("内覧の誘いが返信に read:viewing_invite-to-reply", c), ["aix:read:read:viewing_invite-to-reply"]);
  assert.deepEqual(rootKeysMerge(["weak:reply.viewing_date_missing", "aix:read:read:viewing_invite-to-reply", "root:gen:gen:dropped_next", "det:B21"]),
    ["det:B21", "root:gen:gen:dropped_next", "aix:read:read:viewing_invite-to-reply", "weak:reply.viewing_date_missing"], "並びは det→root→aix→weak");
});

t("番の鍵 turn:<見張りの番>（竹内さんとの一致の外れ1番に結ぶ）: 数字だけ・1番＝外れ1件・型の数えに無くても数える", () => {
  assert.equal(rootKeyNorm("turn:20613"), "turn:20613");
  assert.equal(turnKeyOf(20613), "turn:20613");
  for (const bad of ["turn:", "turn:12", "turn:020613", "turn:20613a", "turn:dd34f5b0", "turn:123456789"]) assert.equal(rootKeyNorm(bad), null, bad);
  assert.deepEqual(rootKeysMerge(["turn:20613", "det:B21"], ["turn:20613", "turn:20967"]), ["det:B21", "turn:20613", "turn:20967"], "並びは最後・重ねない");
  const counts = new Map([["det:B21", 7]]);
  assert.deepEqual(missOfRow({ root_keys: ["turn:20613", "turn:20967", "det:B21"] }, counts), { n: 9, refs: ["det:B21", "turn:20613", "turn:20967"], keys: ["det:B21", "turn:20613", "turn:20967"], source: "column" });
  assert.deepEqual(rootKeysFromText("番 20613 の外れ turn:20613", counts), [], "題の語からは番の鍵を当てない（番は結ぶ所で付ける）");
});

t("多い順に上限まで（束の行の鍵）: 字の順で切らない・重ねない・悪い鍵は飛ばす", () => {
  const pairs = Array.from({ length: 20 }, (_, i) => ({ key: `weak:zz.key_number_${String(i).padStart(2, "0")}`, n: i }));
  const top = rootKeysTopOf([...pairs, { key: "weak:abc", n: 999 }, { key: "weak:zz.key_number_19", n: 1 }], 3);
  assert.deepEqual(top, ["weak:zz.key_number_17", "weak:zz.key_number_18", "weak:zz.key_number_19"], "多い3つ（並びは字の順）");
  assert.equal(rootKeysTopOf(pairs).length, ROOT_KEYS_MAX);
  assert.deepEqual(rootKeysTopOf([]), []);
});

console.log(`ok ${ok}`);
