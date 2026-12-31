// scripts/lib/__tests__/foundation-ledger-close.test.ts — 土台の埋まりの表が作った開いた行を、同じ表が今朝埋まったと言ったら閉じる（台帳 #2162・3つ目の作り手「土台」・2026-12-31 統括役）
// 実行: npx tsx scripts/lib/__tests__/foundation-ledger-close.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foundationLedgerClose, foundationColsOfTitle, foundationCloseOn, FOUND_CLOSE_MIN_AGE_DAYS, type FoundOpenRow, type FillRow, type FillCell, type FillCol } from "../foundation-fill";
import { AUTO_GAP_CLOSE_RE } from "../pattern-book"; // done の文が4点の門の「点検が自分で閉じた印」に当たる
import { DROP_REASON_RE } from "../stall-detectors";
import { SCENE_NOT_APPLICABLE } from "../../foundation-scene-grid";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`  NG ${name}`); throw e; } };

// 12/31 12時台に foundation-fill --json で読んだ今朝の表（名と欄の埋まりだけ・「誤」は correct=false）
const C = (col: FillCol, s: string): FillCell => ({ col, filled: s.startsWith("埋"), correct: s.endsWith("誤") ? false : null, owner: "統括役", next: null, detail: `${col}の中身` });
const F = (id: string, name: string, spec: Partial<Record<FillCol, string>>): FillRow => ({ id, name, owner: "統括役", cells: (Object.entries(spec) as Array<[FillCol, string]>).map(([c, s]) => C(c, s)), depth: "—", correctOk: 0, correctMeasured: 0, emptyScenes: [] });
const ALL6 = { rules: "埋", measures: "埋", metric: "埋", parts: "埋", scene_rules: "埋", scene_measure: "埋" };
const FOUR = { rules: "埋", measures: "埋", metric: "埋", parts: "埋" };
const FILL: FillRow[] = [
  F("n.trust", "信頼", ALL6), F("n.feeling", "気持ち", { ...ALL6, parts: "埋誤" }), F("n.appeal", "訴求", ALL6), F("n.chrono", "時系列", ALL6), F("n.link", "つなぎ", ALL6), F("n.asks", "要件", ALL6),
  F("l.dealflow", "成約データの流れ（申込までの実際の道）", { rules: "埋", measures: "埋誤", metric: "空誤", parts: "埋" }),
  F("l.intake_reach", "統括の入口がブレインに届く", FOUR), F("l.writer_reach", "統括の決めが書き手に届く", FOUR), F("n.lessons", "統括の学び", { ...FOUR, parts: "埋誤" }),
  F("k2.recommend_or_pickup", "1件ならオススメ・複数ならピックアップ", { ...FOUR, parts: "空誤" }), F("k2.no_acknowledge_check", "AIX【確認します】は候補から外す", FOUR),
];
// 12/31 の開いた「土台」の行 26本（題・段・作った日は台帳のまま）
const D21 = "2026-11-21T03:00:00Z", D26 = "2026-11-26T03:00:00Z", NOW = Date.parse("2026-12-31T22:00:00Z"); // 1/1 07:00 の朝
const R = (id: number, stage: string, created_at: string, title: string): FoundOpenRow => ({ id, stage, origin: "found_gap", created_at, title });
const SC9 = "（短いお礼・検討中・質問・条件・物件を送ってきた・物件を送る・初期費用・内覧・申込）";
const OPEN: FoundOpenRow[] = [
  R(494, "todo", D21, "土台「信頼」の場面ごとの決まりが無い（条件）"),
  R(496, "todo", D21, "土台「気持ち」の場面ごとの決まりが無い（条件・物件を送る）"),
  R(498, "todo", D21, "土台「訴求」の場面ごとの決まりが無い（条件）"),
  R(500, "todo", D21, "土台「時系列」の場面ごとの決まりが無い（短いお礼・検討中・条件・物件を送ってきた・物件を送る）"),
  R(518, "todo", D21, "土台「時系列」の本番の数字が無い"),
  R(521, "todo", D21, "土台「つなぎ」の本番の数字が無い"),
  R(535, "todo", D21, "土台「1件ならオススメ・複数ならピックアップ」の担当の部品が無い"),
  R(537, "todo", D21, "土台「AIX【確認します】は候補から外す」の本番の数字が無い"),
  R(753, "todo", D26, "土台「気持ち」の物差しが場面で分かれていない（全体だけ）"),
  R(756, "todo", D26, "土台「要件」の場面ごとの決まりが無い（検討中・条件・物件を送ってきた・物件を送る）"),
  R(767, "todo", D26, "土台「成約データの流れ（申込までの実際の道）」の決まりが無い"),
  R(768, "todo", D26, "土台「成約データの流れ（申込までの実際の道）」の本番の数字が無い"),
  R(769, "testing", D26, `土台「成約データの流れ（申込までの実際の道）」の場面ごとの決まりが無い${SC9}`),
  R(770, "todo", D26, "土台「成約データの流れ（申込までの実際の道）」の物差しが場面で分かれていない（全体だけ）"),
  R(771, "todo", D26, "土台「統括の入口がブレインに届く」の決まりが無い"),
  R(772, "todo", D26, "土台「統括の入口がブレインに届く」の本番の数字が無い"),
  R(773, "testing", D26, `土台「統括の入口がブレインに届く」の場面ごとの決まりが無い${SC9}`),
  R(774, "todo", D26, "土台「統括の入口がブレインに届く」の物差しが場面で分かれていない（全体だけ）"),
  R(775, "todo", D26, "土台「統括の決めが書き手に届く」の決まりが無い"),
  R(776, "testing", D26, `土台「統括の決めが書き手に届く」の場面ごとの決まりが無い${SC9}`),
  R(777, "todo", D26, "土台「統括の決めが書き手に届く」の物差しが場面で分かれていない（全体だけ）"),
  R(778, "todo", D26, "土台「統括の学び」の決まりが無い"),
  R(779, "testing", D26, `土台「統括の学び」の場面ごとの決まりが無い${SC9}`),
  R(780, "todo", D26, "土台「統括の学び」の物差しが場面で分かれていない（全体だけ）"),
  R(781, "on", D26, "土台「物件確認した（確認の型はブレインが決める）」の担当の部品が無い"),
  R(782, "on", D26, "土台「AIX【確認します】は候補から外す」の担当の部品が無い"),
];

{
  const cs = foundationLedgerClose(OPEN, FILL, NOW);
  const by = new Map(cs.map((c) => [c.id, c]));
  const ids = (st: string) => cs.filter((c) => c.stage === st).map((c) => c.id).join(",");
  t("12/31 の実物: 今朝の表で埋まった欄の todo 14 を done・場面で分けない土台の場面の行 4 を dropped", () => {
    assert.equal(ids("done"), "494,496,498,500,518,521,537,753,756,767,771,772,775,778");
    assert.equal(ids("dropped"), "770,774,777,780");
  });
  t("空き（誤り）の欄の行は残す: #535 部品が無い（空誤）・#768 本番の数字が無い（空誤）", () => { assert.ok(!by.has(535) && !by.has(768)); });
  t("人が持っている行（testing・on）は触らない", () => { for (const id of [769, 773, 776, 779, 781, 782]) assert.ok(!by.has(id), String(id)); });
  t("場面で分けない土台は foundation-scene-grid の名簿そのもの（dropped の4本の土台）", () => {
    for (const [id, fid] of [[770, "l.dealflow"], [774, "l.intake_reach"], [777, "l.writer_reach"], [780, "n.lessons"]] as const) {
      assert.ok(SCENE_NOT_APPLICABLE.has(fid), fid);
      assert.match(by.get(id)!.why, /場面で分けない土台/);
    }
  });
  t("理由の字: 欄の名と日の数", () => {
    assert.match(by.get(518)!.why, /^今朝の土台の埋まりの表で「時系列」の本番の数字（.+）の欄が埋まった・40日前の行$/);
    assert.match(by.get(494)!.why, /「信頼」の場面の決まり（.+）の欄が埋まった・40日前の行$/);
    assert.match(by.get(770)!.why, /「成約データの流れ（申込までの実際の道）」は場面で分けない土台.*・35日前の行$/);
  });
  t("4点の門: done の文は「点検で緑に戻った（」＝点検の閉じ・dropped は理由の字（4点の門に数わらない）", () => {
    assert.ok(AUTO_GAP_CLOSE_RE.test(`点検で緑に戻った（01/01 07:03・朝の自己改善・#2162）: ${by.get(518)!.why}`));
    const dr = `[01/01 07:03 朝の自己改善] 閉じた理由: ${by.get(770)!.why}（#2162・作った点検が自分で閉じる）`;
    assert.ok(DROP_REASON_RE.test(dr) && !AUTO_GAP_CLOSE_RE.test(dr));
  });
}
t("題の読み: 作る手（addFillGaps の headOf・foundation-scene-grid）の6つの形・読めない形は null", () => {
  assert.deepEqual(foundationColsOfTitle("場面ごとの決まりが無い（条件）"), ["scene_rules"]);
  assert.deepEqual(foundationColsOfTitle("物差しが場面で分かれていない（全体だけ）"), ["scene_measure"]);
  assert.deepEqual(foundationColsOfTitle("物差しが無い"), ["measures", "scene_measure"]);
  assert.deepEqual(foundationColsOfTitle("決まりが無い"), ["rules"]);
  assert.deepEqual(foundationColsOfTitle("本番の数字が無い"), ["metric"]);
  assert.deepEqual(foundationColsOfTitle("担当の部品が無い"), ["parts"]);
  assert.equal(foundationColsOfTitle("よく分からない形"), null);
});
t("「物差しが無い」は物差しと場面の物差しの両方が埋まった時だけ（場面で分けない土台は物差しだけ）", () => {
  const fill = [...FILL, F("n.x", "X", { ...ALL6, scene_measure: "空" }), F("n.y", "Y", ALL6)];
  const cs = foundationLedgerClose([R(901, "todo", D26, "土台「X」の物差しが無い"), R(902, "todo", D26, "土台「Y」の物差しが無い"), R(903, "todo", D26, "土台「統括の学び」の物差しが無い")], fill, NOW);
  assert.equal(cs.map((c) => `${c.id}:${c.stage}`).join(","), "902:done,903:done");
});
t("埋まっていても誤りの欄（既定 on の部品が無い・物差しの数が7日に出ていない）は閉じない", () => {
  const cs = foundationLedgerClose([R(904, "todo", D26, "土台「統括の学び」の担当の部品が無い"), R(905, "todo", D26, "土台「成約データの流れ（申込までの実際の道）」の物差しが無い")], FILL, NOW);
  assert.equal(cs.length, 0);
});
t("土台×場面の表が読めなかった朝（どの土台にも場面の欄が無い）は場面の行を判断しない・ほかの欄の行は判断する", () => {
  const noGrid = FILL.map((f) => ({ ...f, cells: f.cells.filter((c) => c.col !== "scene_rules" && c.col !== "scene_measure") }));
  const cs = foundationLedgerClose(OPEN, noGrid, NOW);
  assert.ok(!cs.some((c) => [494, 496, 498, 500, 753, 756, 770, 774, 777, 780].includes(c.id)));
  assert.equal(cs.filter((c) => c.stage === "done").map((c) => c.id).join(","), "518,521,537,767,771,772,775,778");
});
t("表に無い土台の行は dropped（名が変わった・無くなった）・表が欠けた朝（土台 8 未満）は何もしない", () => {
  const cs = foundationLedgerClose([R(906, "todo", D26, "土台「もう無い土台」の決まりが無い")], FILL, NOW);
  assert.equal(cs.length, 1);
  assert.equal(cs[0].stage, "dropped");
  assert.match(cs[0].why, /「もう無い土台」が無い/);
  assert.equal(foundationLedgerClose(OPEN, FILL.slice(0, 7), NOW).length, 0);
});
t("todo でない・7日未満・found_gap でない・題が土台でない行は触らない", () => {
  const recent = new Date(NOW - (FOUND_CLOSE_MIN_AGE_DAYS - 1) * 86_400_000).toISOString();
  const cs = foundationLedgerClose([R(907, "todo", recent, "土台「信頼」の決まりが無い"), { ...R(908, "todo", D26, "土台「信頼」の決まりが無い"), origin: "owner_request" }, R(909, "todo", D26, "地図の穴: 信頼"), R(910, "blocked", D26, "土台「信頼」の決まりが無い")], FILL, NOW);
  assert.equal(cs.length, 0);
});
t("上限 max・スイッチ（既定 on・=off で止まる）", () => {
  assert.equal(foundationLedgerClose(OPEN, FILL, NOW, { max: 2 }).map((c) => c.id).join(","), "494,496");
  assert.equal(foundationCloseOn({}), true);
  assert.equal(foundationCloseOn({ FOUNDATION_LEDGER_CLOSE: "off" }), false);
  assert.equal(foundationCloseOn({ FOUNDATION_LEDGER_CLOSE: " OFF " }), false);
});
// 配線（行の頭が // の注記は見ない）: 今朝の表で閉じる・todo の行だけ書き換える・書けた行だけ数える・done は4点の門の印・dropped は理由の字・前の next_step は下に残す
{
  const strip = (f: string) => readFileSync(join(__dirname, ...f.split("/")), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const si = strip("../../self-improve.ts");
  const fi = si.indexOf("const ff = doMetrics ? await foundationFill(sb)"), gi = si.indexOf("flag(\"write\") && foundationCloseOn()"), ci = si.indexOf("foundationLedgerClose(fdRows, ff.fill, at.getTime())"), li = si.indexOf("- 土台の行を閉じた ");
  const blk = ci > 0 && li > ci ? si.slice(ci, li) : "";
  t("配線: 朝の自己改善が今朝の表（ff.fill）の後でスイッチを見て閉じる", () => { assert.ok(fi > 0 && gi > fi && ci > gi && li > ci); });
  t("配線: todo の行だけ書き換える・書けた行だけ数える・前の next_step は消さずに下へ", () => {
    assert.ok(blk.includes('.eq("id", c.id).eq("stage", "todo").select("id")') && blk.includes("if (!ce && (up ?? []).length) closedFd++;") && blk.includes("\\n${prev}"));
  });
  t("配線: done は「点検で緑に戻った（」・dropped は「閉じた理由:」", () => {
    assert.ok(blk.includes("点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}") && blk.includes("閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）"));
  });
}

console.log(`foundation-ledger-close ok ${n}`);
