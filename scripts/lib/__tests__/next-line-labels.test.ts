// scripts/lib/__tests__/next-line-labels.test.ts — digest.nl を種類の名前に戻す（台帳 #1761・LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/next-line-labels.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nextLineLabelsOf } from "../next-line-labels";
import { REACTION_JA } from "../../../app/lib/customer-reaction-predict";
import { NEXT_LINE_BASE } from "../../../app/lib/after-decision-records";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

t("本番の形（14日 437行の全部の形）: 名前に「・」を含む種類（お礼・了承）を割らない", () => {
  assert.deepEqual(nextLineLabelsOf("お礼・了承・質問"), ["お礼・了承", "質問"]);
  assert.deepEqual(nextLineLabelsOf("質問・返事なし"), ["質問", "返事なし"]);
  assert.deepEqual(nextLineLabelsOf("お礼・了承・その他"), ["お礼・了承", "その他"]);
  assert.deepEqual(nextLineLabelsOf("お礼・了承・返事なし"), ["お礼・了承", "返事なし"]);
  assert.deepEqual(nextLineLabelsOf("質問・お礼・了承"), ["質問", "お礼・了承"]);
  assert.deepEqual(nextLineLabelsOf("質問・その他"), ["質問", "その他"]);
  assert.deepEqual(nextLineLabelsOf("その他・返事なし"), ["その他", "返事なし"]);
});
t("ほかの「・」入りの名前（止まる・検討・内覧・申込へ進む）と、全部の種類の2つ組を往復できる", () => {
  assert.deepEqual(nextLineLabelsOf("止まる・検討・お礼・了承"), ["止まる・検討", "お礼・了承"]);
  assert.deepEqual(nextLineLabelsOf("内覧・申込へ進む・質問"), ["内覧・申込へ進む", "質問"]);
  assert.equal(Object.values(REACTION_JA).filter((x) => x.includes("・")).length, 3, "「・」入りの名前の数が変わったら読み方を見直す");
  const names = Object.values(REACTION_JA);
  for (const a of names) for (const b of names) { if (a === b) continue; assert.deepEqual(nextLineLabelsOf(`${a}・${b}`), [a, b], `${a}・${b}`); }
});
t("悪い入力: 空・null・一覧に無い名前・配列・余分な「・」", () => {
  assert.deepEqual(nextLineLabelsOf(""), []);
  assert.deepEqual(nextLineLabelsOf(null), []);
  assert.deepEqual(nextLineLabelsOf(undefined), []);
  assert.deepEqual(nextLineLabelsOf("新しい種類・質問"), ["新しい種類", "質問"], "一覧に無い名前は「・」までを1つ");
  assert.deepEqual(nextLineLabelsOf(["お礼・了承", "質問"]), ["お礼・了承", "質問"], "配列はそのまま");
  assert.deepEqual(nextLineLabelsOf("・質問・・返事なし・"), ["質問", "返事なし"]);
  assert.deepEqual(nextLineLabelsOf("お礼"), ["お礼"], "名前の頭だけ（お礼）は一覧の名前に足りない＝そのまま1つ（当たりにしない）");
});
t("前の割り方（「・」で割る）だと お礼・了承 が当たらない＝直した理由の再現・物差しの NEXT_LINE_BASE は配列で同じ名前", () => {
  const old = "お礼・了承・質問".split("・").filter(Boolean);
  assert.equal(old.includes(REACTION_JA.thanks), false);
  assert.equal(nextLineLabelsOf("お礼・了承・質問").includes(REACTION_JA.thanks), true);
  assert.deepEqual([...NEXT_LINE_BASE], nextLineLabelsOf(NEXT_LINE_BASE.join("・")));
});
t("数える台本は新しい読み方を使う（「・」で割る行が残っていない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "audit-next-line-ready.ts"), "utf8").split(/\r?\n/);
  assert.ok(src.some((l) => /nextLineLabelsOf\(r\.digest\?\.nl\)/.test(l)), "nextLineLabelsOf で読んでいない");
  assert.equal(src.some((l) => /digest\?\.nl[^\n]*\.split\("・"\)/.test(l)), false, "digest.nl を「・」で割る行が残っている");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
