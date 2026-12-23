// app/lib/__tests__/daily-improve-share.test.ts — 毎朝の【改善の共有】の文（12/23 竹内さん「売上番長のところで共有を毎日1回」）
//   実行: npx tsx app/lib/__tests__/daily-improve-share.test.ts
import assert from "node:assert/strict";
import { plainTitle, isTidyNote, weightedPct, buildImproveShareText, dailyImproveShareOn, type ImproveShareFacts } from "../daily-improve-share";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

t("題からコードの名前・#番号・id を括弧ごと落とす（従業員に読める形）", () => {
  assert.equal(plainTitle("【決定】AIX の画面の並び替え（AIX_PICKER_MOVE_1219・決め 8ede0717）を全員に"), "AIX の画面の並び替えを全員に");
  assert.equal(plainTitle("言うべき一手が抜ける13番を直す（#1447）"), "言うべき一手が抜ける13番を直す");
  assert.equal(plainTitle("BRAIN_DEMOTE_CLOSED_ACK 締めの後のお礼だけの番"), "締めの後のお礼だけの番");
  assert.ok(plainTitle("あ".repeat(80)).length <= 60);
  // 12/23 の下書きの実物
  assert.equal(plainTitle("2026-12-09 作業員D（統括役の頼み ③）: condition_tiers の段の並び"), "condition_tiers の段の並び");
  assert.equal(plainTitle("（既定 off）: 境界: 読む口を共有する"), "境界: 読む口を共有する");
  assert.equal(plainTitle("#882 申込の線＝書類が届いた時"), "申込の線＝書類が届いた時");
  assert.equal(plainTitle("（名簿にコメント無し）"), "");
  assert.equal(plainTitle("AREA_RANGE_LINE_SECOND: 2026-12-09 作業員D（統括役の頼み ③）: 段の並びを直す"), "段の並びを直す");
});
t("一致は番の数で重み付けする・番が0なら —", () => {
  assert.deepEqual(weightedPct([{ value: 50, n: 10 }, { value: 100, n: 30 }]), { pct: 87.5, n: 40 });
  assert.deepEqual(weightedPct([{ value: null, n: 0 }]), { pct: null, n: 0 });
});
const facts: ImproveShareFacts = {
  day: "2026-12-24",
  match: { all7: 65.2, allPrev7: 60.1, allN: 120, tk7: 76, tkPrev7: null, tkN: 16 },
  switchedOn: ["AIX の画面の並び替えを全員に"],
  decisions: ["アリバイ会社を聞かれたら AIX【確認した】で対応する"],
  finished: [],
  working: ["言うべき一手が抜ける13番を直す"],
  flow: { open: 11, fixed: 2, added: 1 },
};
t("文: 日付と曜日・質の数と先週との差・目標 90%・各節", () => {
  const s = buildImproveShareText(facts);
  assert.ok(s.startsWith("📈【改善の共有】12/24（木）"));
  assert.ok(s.includes("全体 65%（先週 60%・+5）") && s.includes("竹内さんの番 76%") && s.includes("目標 90%"));
  assert.ok(s.includes("■ 全員に入った直し（1件）") && s.includes("・AIX の画面の並び替えを全員に"));
  assert.ok(s.includes("■ 新しく決まった事（竹内さんの決め・1件）"));
  assert.ok(s.includes("■ 終わった作業（0件）\n・なし"));
  assert.ok(s.includes("直して閉じた 2件・新しく見つけた 1件・残り 11件"));
  assert.ok(!/[A-Z]{3,}_[A-Z]/.test(s)); // コードの名前を出さない
});
t("決めが無い日は節ごと出さない・多い時は『ほか N件』", () => {
  const s = buildImproveShareText({ ...facts, decisions: [], finished: Array.from({ length: 9 }, (_, i) => `作業 ${i}`) });
  assert.ok(!s.includes("新しく決まった事"));
  assert.ok(s.includes("・ほか 3件"));
});
t("棚卸しで閉じた行は終わった作業に数えず、数だけ添える（12/23 の棚卸し30行で 155件に膨らんだ）", () => {
  assert.equal(isTidyNote("終わっている（done）（W1 の棚卸し 12/23・#1446）: 証拠 062b56741"), true);
  assert.equal(isTidyNote("試験で悪化0・全員に"), false);
  assert.equal(isTidyNote(null), false);
  const s = buildImproveShareText({ ...facts, tidied: 30 });
  assert.ok(s.includes("■ 終わった作業（0件）") && s.includes("台帳の棚卸しで閉じた前の作業 30件"));
  assert.ok(!buildImproveShareText(facts).includes("棚卸し"));
});
t("止める DAILY_IMPROVE_SHARE=off（既定 on）", () => { assert.equal(dailyImproveShareOn({}), true); assert.equal(dailyImproveShareOn({ DAILY_IMPROVE_SHARE: "off" }), false); });
console.log(`daily-improve-share: ${ok} ok`);
