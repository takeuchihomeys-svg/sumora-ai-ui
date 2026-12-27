// app/lib/__tests__/ledger-area-dict.test.ts — 台帳の分野の名前の辞書（app/lib/ledger-area-dict.ts・柱9 #1886・KB 268aa254）
// 実行: npx tsx app/lib/__tests__/ledger-area-dict.test.ts
import assert from "node:assert/strict";
import {
  LEDGER_AREAS, LEDGER_KIND_WORDS, ledgerAreaDictProblems, ledgerAreaForWrite, ledgerAreaFromTitle, ledgerAreaFromTitleHead, ledgerAreaOf, ledgerAreaRemapPlan, ledgerAreaTally, resolveLedgerArea,
} from "../ledger-area-dict";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => {
  try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n    ${e instanceof Error ? e.message : String(e)}`); }
};

/** 12/27 22時の台帳の分野の欄にあった名前の全部（71種類・空を含む）。辞書はこの全部を読めること */
const NAMES_1227 = [
  "", "土台", "試験", "統括", "状況", "ブレインの健康", "返信", "2通", "AIX", "ブレイン", "物件出し", "物件検索", "brain", "指摘の点検", "画像", "約束",
  "その他", "DB", "つなぎ", "作業場所の棚卸し", "要件", "RAG", "費用", "道", "内覧", "文", "改善の流れ", "訴求", "exam", "地図", "信頼", "見張り",
  "cost", "quality", "search", "reply", "申込までの地図", "見積", "ops", "台帳", "第2の竹内", "連携", "image", "物差し", "deal_outcomes", "自己改善",
  "line-reply", "foundation", "仕組み", "拡張", "final-check", "返信の一致", "時系列", "学び", "カルテ", "影", "申込", "会社の事実", "行動台帳",
  "返信の文", "conductor", "LINE", "見積書", "合流", "自動返信", "指摘の帳面", "設計知見", "返信かAIX", "2通目", "誘導", "こだわりの地図",
];

console.log("ledger-area-dict");

t("辞書の自己点検が 0 本（同じ名前が2つの分野に無い・種類の名前が分野の名前に無い）", () => {
  assert.deepEqual(ledgerAreaDictProblems(LEDGER_AREAS, LEDGER_KIND_WORDS), []);
});

t("悪い辞書は自己点検が止める（またがる言い換え・大小だけの言い換え・種類の名前の重なり・空）", () => {
  const bad = [
    { name: "返信", aliases: ["reply"], note: "" },
    { name: "ブレイン", aliases: ["reply", "BRAIN", "brain"], note: "" },
    { name: "AIX", aliases: ["aix", ""], note: "" },
  ];
  const got = ledgerAreaDictProblems(bad, ["土台", "返信", ""]);
  assert.ok(got.some((x) => x.includes("「reply」が 返信 と ブレイン")), got.join("／"));
  assert.ok(got.some((x) => x.includes("「brain」が ブレイン に2回")), got.join("／"));
  assert.ok(got.some((x) => x.includes("「aix」が AIX に2回")), got.join("／"));
  assert.ok(got.some((x) => x.startsWith("空の名前")), got.join("／"));
  assert.ok(got.some((x) => x.includes("種類の名前「返信」")), got.join("／"));
  assert.ok(got.includes("空の種類の名前"), got.join("／"));
});

t("正式の名前は自分に・言い換えは正式の名前に（大小・全角半角・前後の空白は揃える）", () => {
  for (const e of LEDGER_AREAS) {
    assert.deepEqual(ledgerAreaOf(e.name), { area: e.name, how: "name", raw: e.name });
    for (const a of e.aliases) assert.equal(ledgerAreaOf(a).area, e.name, `${a} → ${e.name}`);
  }
  assert.equal(ledgerAreaOf(" brain ").area, "ブレイン");
  assert.equal(ledgerAreaOf("ＡＩＸ").area, "AIX");
  assert.equal(ledgerAreaOf("aix").how, "name");
  assert.equal(ledgerAreaOf("２通目").area, "2通目");
  assert.equal(ledgerAreaOf("BRAIN").how, "alias");
});

t("12/27 の台帳の名前 71種類は全部辞書で読める（辞書に無い名前 0）", () => {
  assert.equal(NAMES_1227.length, 71);
  const unknown = NAMES_1227.filter((n) => ledgerAreaOf(n).how === "unknown");
  assert.deepEqual(unknown, []);
  const tally = ledgerAreaTally(NAMES_1227.map((area) => ({ area })));
  assert.equal(tally.unknown, 0);
  assert.equal(tally.empty, 1);
  assert.deepEqual(tally.kindNames.map((x) => x.name).sort(), ["foundation", "その他", "信頼", "土台"].sort());
  assert.equal(tally.name + tally.alias + tally.kind + tally.empty, 71);
});

t("種類の名前と空は分野でない（題から推す）・辞書に無い名前は推さない", () => {
  assert.deepEqual(ledgerAreaOf("土台"), { area: null, how: "kind", raw: "土台" });
  assert.deepEqual(ledgerAreaOf(null), { area: null, how: "empty", raw: "" });
  assert.deepEqual(ledgerAreaOf("  "), { area: null, how: "empty", raw: "" });
  assert.deepEqual(resolveLedgerArea("土台", "改善の流れの詰まり: 型の点検の1日の上限に当たっていない"), { area: "改善の流れ", how: "kind", fromTitle: true, raw: "土台" });
  assert.deepEqual(resolveLedgerArea("", "地図の弱い節: viewing_arrange"), { area: "地図", how: "empty", fromTitle: true, raw: "" });
  assert.deepEqual(resolveLedgerArea("新しい何か", "AIX の決めが届いていない"), { area: null, how: "unknown", fromTitle: false, raw: "新しい何か" });
  assert.deepEqual(resolveLedgerArea("brain", "返信の文"), { area: "ブレイン", how: "alias", fromTitle: false, raw: "brain" });
});

t("題から推す: 点検の台本の決まった頭が先", () => {
  assert.equal(ledgerAreaFromTitle("改善の流れの詰まり: ブレインの道の時計の時間切れが線以下"), "改善の流れ");
  assert.equal(ledgerAreaFromTitle("決めが本番に入っていない: 作ったまま off（決め 264本）"), "改善の流れ");
  assert.equal(ledgerAreaFromTitle("拾い直し: 拡張の心拍 GET ?poll=1 の直し"), "改善の流れ");
  assert.equal(ledgerAreaFromTitle("束: 作ったまま off 5 本（柱 #1779 の分）— 試験→on か"), "DB");
  assert.equal(ledgerAreaFromTitle("ブレインの健康: 時計: 時間切れ"), "ブレイン");
  assert.equal(ledgerAreaFromTitle("作業場所の途中: ブレインの RAG のお手本"), "改善の流れ");
});

t("題から推す: 題の頭の名前（長い物から・次の字が区切りの時だけ）", () => {
  assert.equal(ledgerAreaFromTitleHead("試験の正解を今の決めに揃える: AIX【物件について】"), "試験");
  assert.equal(ledgerAreaFromTitle("試験の正解を今の決めに揃える: AIX【物件について】"), "試験");
  assert.equal(ledgerAreaFromTitleHead("AIX-META を RAG の鍵に使う"), "AIX");
  assert.equal(ledgerAreaFromTitleHead("2通目の書き手"), "2通目");
  assert.equal(ledgerAreaFromTitleHead("整理を仕組みにする（竹内さん）"), "DB");
  assert.equal(ledgerAreaFromTitleHead("連携: 印が DB に残らない"), "改善の流れ");
  assert.equal(ledgerAreaFromTitleHead("文字の数え"), null, "「文」の後に漢字＝別の語");
  assert.equal(ledgerAreaFromTitleHead("統括役の見回り"), null, "統括役は統括でない");
  assert.equal(ledgerAreaFromTitleHead("brain-core の流れ"), null, "brain の後に - ＝別の語");
  assert.equal(ledgerAreaFromTitleHead("土台の点検"), null, "種類の名前は頭でも分野にしない");
});

t("題から推す: 中身の語（道具→人と画面→場面→部品→改善の流れの順）", () => {
  assert.equal(ledgerAreaFromTitle("拡張が呼ぶ物件検索の口の残り（resolve-area）"), "拡張", "題の頭の名前（拡張が…）が先");
  assert.equal(ledgerAreaFromTitle("画面の拡張で物件検索の手順を読む"), "物件検索", "頭に名前が無い時は道具の語の順（物件検索→拡張）");
  assert.equal(ledgerAreaFromTitle("近い番の票のうち、正解のボタンがまだ無かった頃の AIX"), "AIX");
  assert.equal(ledgerAreaFromTitle("質の弱い所の原因を深く調べる手順（第2の竹内に聞く）"), "第2の竹内");
  assert.equal(ledgerAreaFromTitle("重い所の直し: AIX【申込へ】で申込・審査中に"), "AIX");
  assert.equal(ledgerAreaFromTitle("流れで整備（初回の問い合わせから完了までの地図）"), "地図");
  assert.equal(ledgerAreaFromTitle("作業員が sha で報告した直しが main に入る（統括役が書く）"), "改善の流れ");
  assert.equal(ledgerAreaFromTitle("quality_daily に書く所の照らし"), "物差し");
  assert.equal(ledgerAreaFromTitle("何の語も無い題"), null);
});

t("柱の行と空の題は推さない", () => {
  assert.equal(ledgerAreaFromTitle("【絶対・柱6】AIX の土台: AIX をデータベースで管理"), null);
  assert.equal(ledgerAreaFromTitle(""), null);
  assert.equal(ledgerAreaFromTitle(null), null);
});

t("書く時の分野（#1886 ②）: 言い換えは正式に・種類の名前は題から・推せない時は空・辞書に無い名前は消さずに残す", () => {
  assert.equal(ledgerAreaForWrite("brain", "何か"), "ブレイン");
  assert.equal(ledgerAreaForWrite("土台", "改善の流れの詰まり: 試験の結果が DB に残っている"), "改善の流れ");
  assert.equal(ledgerAreaForWrite("土台", "連携の地図: 届いていない near_opinion"), "改善の流れ");
  assert.equal(ledgerAreaForWrite("土台", "決めが本番に入っていない: 作っていない（決め 17本）"), "改善の流れ");
  assert.equal(ledgerAreaForWrite("土台", "何の語も無い題"), null);
  assert.equal(ledgerAreaForWrite(undefined, "地図の弱い節: hearing"), "地図");
  assert.equal(ledgerAreaForWrite("新しい分野", "AIX の何か"), "新しい分野", "辞書に無い名前は残す（点検が拾う）");
  assert.equal(ledgerAreaForWrite("", ""), null);
});

t("寄せ直しの案（#1886 ④）: 言い換え→正式・種類の名前と空は題から推せた時だけ・推せない物と辞書に無い名前は動かさない・元の名前を from に残す", () => {
  const plan = ledgerAreaRemapPlan([
    { id: 1, area: "brain", title: "何か" },
    { id: 2, area: "brain", title: "別の何か" },
    { id: 3, area: "ブレイン", title: "何か" },
    { id: 4, area: "土台", title: "改善の流れの詰まり: 試験の結果" },
    { id: 5, area: "土台", title: "何の語も無い題" },
    { id: 6, area: null, title: "地図の弱い節: hearing" },
    { id: 7, area: "", title: "何の語も無い題" },
    { id: 8, area: "謎", title: "AIX の何か" },
    { id: 9, area: " ＡＩＸ ", title: "何か" },
    { id: 10, area: "土台", title: "【絶対・柱6】AIX の土台: AIX をデータベースで管理" },
  ]);
  assert.deepEqual(plan.changes.map((c) => [c.id, c.from, c.to, c.how]), [
    [1, "brain", "ブレイン", "alias"], [2, "brain", "ブレイン", "alias"], [4, "土台", "改善の流れ", "kind"], [6, null, "地図", "empty"], [9, " ＡＩＸ ", "AIX", "name"],
  ]);
  assert.equal(plan.same, 1);
  assert.deepEqual(plan.stay, { kind: 2, empty: 1, unknown: 1 }, "推せない種類の名前（柱の行を含む）・推せない空・辞書に無い名前は動かさない");
  assert.deepEqual(plan.pairs[0], { from: "brain", to: "ブレイン", n: 2 });
  assert.equal(plan.pairs.reduce((s, p) => s + p.n, 0), plan.changes.length, "組の数の和＝変える行の数");
});

t("寄せ直しの案の自己点検（悪い入力）: 空の入力は0・同じ名前は書かない・変える行は全部 to が辞書の正式の名前", () => {
  const empty = ledgerAreaRemapPlan([]);
  assert.deepEqual([empty.changes.length, empty.same, empty.pairs.length], [0, 0, 0]);
  const names = new Set(LEDGER_AREAS.map((e) => e.name));
  const rows = NAMES_1227.map((a, i) => ({ id: i + 1, area: a, title: "AIX の何か" }));
  const plan = ledgerAreaRemapPlan(rows);
  assert.ok(plan.changes.every((c) => names.has(c.to)), "to は全部 正式の名前");
  assert.ok(plan.changes.every((c) => c.from !== c.to), "同じ名前は書かない");
  assert.equal(plan.changes.length + plan.same + plan.stay.kind + plan.stay.empty + plan.stay.unknown, rows.length, "全部の行がどれか1つに入る");
});

t("数え: 多い順・言い換えは正式の名前つき", () => {
  const tally = ledgerAreaTally([{ area: "brain" }, { area: "brain" }, { area: "reply" }, { area: "土台" }, { area: null }, { area: "謎" }, { area: "謎" }, { area: "AIX" }]);
  assert.equal(tally.rows, 8);
  assert.deepEqual([tally.name, tally.alias, tally.kind, tally.empty, tally.unknown], [1, 3, 1, 1, 2]);
  assert.deepEqual(tally.unknownNames, [{ name: "謎", n: 2 }]);
  assert.deepEqual(tally.aliasNames, [{ name: "brain", to: "ブレイン", n: 2 }, { name: "reply", to: "返信", n: 1 }]);
  assert.deepEqual(tally.kindNames, [{ name: "土台", n: 1 }]);
});

console.log(`\n${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
