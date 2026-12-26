// 2026-12-26 統括役（台帳 #1886・#1880・KB 268aa254）: 分野の名前の辞書の試験
// 実行: npx tsx app/lib/__tests__/area-dictionary.test.ts
import assert from "node:assert/strict";
import { AREA_DEFS, KIND_LABELS, areaOf, areaOfKb, areaFromTitle, areaName, areaTally, normLabel } from "../area-dictionary";
import { AREAS } from "../design-knowledge-curation";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

// 本番の台帳 work_items.area にある名前の全部（12/26 19:20 の DB・空を除く 68種類）。新しい名前が増えたら、辞書かこの一覧のどちらかが落ちる
const LIVE_LEDGER_LABELS = [
  "土台", "統括", "状況", "試験", "ブレインの健康", "返信", "2通", "AIX", "ブレイン", "物件出し", "brain", "物件検索", "指摘の点検", "画像", "約束", "DB", "その他",
  "作業場所の棚卸し", "つなぎ", "要件", "RAG", "費用", "道", "内覧", "文", "訴求", "信頼", "地図", "改善の流れ", "見張り", "exam", "search", "cost", "quality",
  "申込までの地図", "reply", "見積", "物差し", "ops", "台帳", "deal_outcomes", "第2の竹内", "image", "自己改善", "時系列", "拡張", "返信の一致", "line-reply",
  "final-check", "foundation", "conductor", "LINE", "合流", "指摘の帳面", "見積書", "自動返信", "こだわりの地図", "影", "申込", "設計知見", "2通目", "会社の事実",
  "誘導", "学び", "連携", "行動台帳", "返信の文", "返信かAIX",
];
const LIVE_WEAKNESS_AREAS = ["brain", "conductor", "exam", "writer", "aix", "memory"];

t("本番の台帳の名前は全部、辞書の分野か種類の名前に当たる（辞書に無い名前 0）", () => {
  assert.equal(LIVE_LEDGER_LABELS.length, 68);
  const miss = LIVE_LEDGER_LABELS.filter((l) => areaOf({ area: l, title: "" }).how === "unknown");
  assert.deepEqual(miss, []);
});
t("弱い所の表の名前は全部、分野に当たる", () => {
  for (const a of LIVE_WEAKNESS_AREAS) assert.equal(areaOf({ area: a }, "weakness").how, "label", a);
  assert.equal(areaOf({ area: "writer" }, "weakness").key, "reply");
  assert.equal(areaOf({ area: "memory" }, "weakness").key, "material");
  assert.equal(areaOf({ area: "conductor" }, "weakness").key, "conductor");
});
t("設計知見の分野（AREAS）は全部、辞書の分野に写る（名前がずれない）", () => {
  for (const a of AREAS) assert.ok(areaOfKb(a.area), `設計知見の分野「${a.area}」が辞書に無い`);
  assert.equal(areaOfKb("費用"), "initial_cost");
  assert.equal(areaOfKb("返信"), "reply");
});
t("同じ名前でも出所で分野が違う: 台帳の「費用」は API の費用・設計知見の「費用」は初期費用", () => {
  assert.equal(areaOf({ area: "費用" }, "ledger").key, "api_cost");
  assert.equal(areaOf({ area: "費用" }, "kb").key, "initial_cost");
});
t("日本語と英語・ゆれは同じ分野に寄る", () => {
  const pairs: Array<[string, string]> = [["ブレイン", "brain"], ["試験", "exam"], ["返信", "reply"], ["物件検索", "search"], ["画像", "image"], ["見積", "見積書"], ["2通", "2通目"], ["統括", "conductor"], ["費用", "cost"]];
  for (const [a, b] of pairs) assert.equal(areaOf({ area: a }).key, areaOf({ area: b }).key, `${a} と ${b}`);
  assert.equal(areaOf({ area: "  ＡＩＸ " }).key, "aix", "全角・空白");
  assert.equal(areaOf({ area: "Brain" }).key, "brain", "英字の大小");
  assert.equal(normLabel("ＡＩＸ"), "aix");
});
t("種類の名前（土台・つなぎ…）と空の名前は、題から推す。推せなければ分野なし", () => {
  for (const k of KIND_LABELS) assert.equal(areaOf({ area: k, title: "AIX の2通目の材料" }).how, "title", k);
  assert.deepEqual(areaOf({ area: "土台", title: "AIX の判断が弱い根本" }), { key: "aix", how: "title", raw: "土台" });
  assert.deepEqual(areaOf({ area: null, title: "見積書の催促" }), { key: "estimate", how: "title", raw: null });
  assert.deepEqual(areaOf({ area: "", title: "なにかの作業" }), { key: null, how: "none", raw: "" });
  assert.deepEqual(areaOf({ area: "つなぎ", title: "" }), { key: null, how: "none", raw: "つなぎ" });
});
t("辞書に無い名前は推して埋めない（unknown・key は null）", () => {
  assert.deepEqual(areaOf({ area: "新しい名前", title: "AIX の作業" }), { key: null, how: "unknown", raw: "新しい名前" });
});
t("題から推す順: 狭い分野が先（見積書の AIX は見積書・内覧の返信は内覧・物件出しの AIX は物件検索）", () => {
  assert.equal(areaFromTitle("見積書の AIX を送る"), "estimate");
  assert.equal(areaFromTitle("内覧の返信の文"), "viewing");
  assert.equal(areaFromTitle("物件出しの AIX の候補"), "search");
  assert.equal(areaFromTitle("リアプロの画面で押せない"), "extension");
  assert.equal(areaFromTitle("キャッシュの当たりを上げる"), "api_cost");
  assert.equal(areaFromTitle("初期費用の説明の文"), "initial_cost");
  assert.equal(areaFromTitle(""), null);
});
t("名前は1つの出所の中で2つの分野に当たらない（辞書の作りの守り）", () => {
  for (const src of ["ledger", "weakness", "kb"] as const) {
    const seen = new Map<string, string>();
    for (const d of AREA_DEFS) {
      const names = src === "ledger" ? d.labels : src === "weakness" ? (d.weakness ?? []) : d.kb ? [d.kb] : [];
      for (const n of names) { const k = normLabel(n); assert.ok(!seen.has(k) || seen.get(k) === d.key, `${src}: ${n}`); seen.set(k, d.key); }
    }
  }
  const kinds = new Set(KIND_LABELS.map(normLabel));
  for (const d of AREA_DEFS) for (const n of d.labels) assert.ok(!kinds.has(normLabel(n)), `種類の名前と分野の名前が重なる: ${n}`);
  assert.equal(new Set(AREA_DEFS.map((d) => d.key)).size, AREA_DEFS.length, "分野の key は1つずつ");
});
t("数え: 名前・題・分野なし・辞書に無い名前を分けて数える", () => {
  const rows = [
    { area: "AIX", title: "x" }, { area: "aix", title: "x" }, { area: "2通", title: "x" },
    { area: "土台", title: "返信の文の組み立て" }, { area: null, title: "内覧の日程" }, { area: "", title: "なにか" },
    { area: "新しい名前", title: "AIX" }, { area: "新しい名前", title: "y" },
  ];
  const s = areaTally(rows);
  assert.equal(s.rows, 8);
  assert.equal(s.empty, 2);
  assert.equal(s.kind, 1);
  assert.equal(s.guessed, 2);
  assert.equal(s.none, 1);
  assert.deepEqual(s.unknown, [{ label: "新しい名前", n: 2 }]);
  const aix = s.byArea.find((a) => a.key === "aix");
  assert.deepEqual(aix && { n: aix.n, label: aix.label, title: aix.title }, { n: 3, label: 3, title: 0 });
  assert.equal(s.byArea.find((a) => a.key === null)?.name, "分野なし");
  assert.equal(areaName("mechanism"), "仕組み");
  assert.equal(areaName(null), "分野なし");
});

console.log(`area-dictionary ok ${ok}`);
