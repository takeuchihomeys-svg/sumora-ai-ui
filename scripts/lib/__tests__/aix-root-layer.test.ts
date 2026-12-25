// 2026-12-25 作業員W1（台帳 #1719・切れ目の物差し）: AIX のボタン・ピッカーが竹内さんと違う番の内訳（matchMisses）と一致率（matchRate）の足し算・scripts/lib/aix-root-layer.ts
// 実行: npx tsx scripts/lib/__tests__/aix-root-layer.test.ts（自己完結・LLM も DB も使わない・中身は作り物）
import { matchMisses, matchRate, type AixTurn, type AixVerdict, type Writer } from "../aix-root-layer";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

const row = (writer: Writer, v: Partial<AixVerdict>) => ({ t: { writer } as unknown as AixTurn, v: { inScope: true, match: true, pickerMatch: null, layer: null, key: null, old: [], ...v } as AixVerdict });
const rows = [
  row("takeuchi", { match: true, pickerMatch: null }), // 合った（ピッカーなし）
  row("takeuchi", { match: true, pickerMatch: true }), // 合った
  row("takeuchi", { match: true, pickerMatch: false }), // ボタンは合いピッカーが違う
  row("takeuchi", { match: false }), // ボタンが違う
  row("takeuchi", { match: false }), // ボタンが違う
  row("takeuchi", { inScope: false, match: false }), // 数えの外
  row("employee", { match: false }), // ほかのスタッフ
];
{
  const m = matchMisses(rows, "takeuchi"), r = matchRate(rows, "takeuchi");
  t("竹内さん本人: ボタンが違う 2・ピッカーが違う 1", m.buttonMiss === 2 && m.pickerMiss === 1, m);
  t("自己点検: 内訳を足すと 番 − 合った番（matchRate の hit の外）", m.buttonMiss + m.pickerMiss === r.n - r.hit && r.n === 5 && r.hit === 2, { m, r });
  t("数えの外（inScope でない）とほかのスタッフは入れない", matchMisses(rows, "employee").buttonMiss === 1 && matchMisses(rows, "all").buttonMiss === 3);
  const a = matchMisses(rows, "all"), ra = matchRate(rows, "all");
  t("全体でも足し算が合う", a.buttonMiss + a.pickerMiss === ra.n - ra.hit);
  t("空は0", matchMisses([], "takeuchi").buttonMiss === 0 && matchMisses([], "takeuchi").pickerMiss === 0);
}
console.log(`aix-root-layer: ${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
