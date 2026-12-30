// scripts/lib/__tests__/window-gap-ledger.test.ts — 自動で作る台帳の行の分野が空にならない（#1886 柱9・2026-12-31 統括役）
//   読む窓の穴の行の形の正本 windowGapLedgerItem（scripts/lib/read-windows.ts）と、自己改善の作り手が分野を付けているかの構造の試験。
//   12/31 07:03 の #2157（読む窓が狭くて届かない: 送ったピックアップの入居時期（審査の部屋））が分野なしで入った穴を止める
//   （作り手が分野を渡さず、既定の「土台」＝種類の語から題で推すだけで、題の語で推せない窓は空のまま入った）。
//   実行: npx tsx scripts/lib/__tests__/window-gap-ledger.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { READ_WINDOWS, windowGapLedgerItem, WINDOW_GAP_AREA_FALLBACK, type WindowMiss } from "../read-windows";
import { LEDGER_AREAS, ledgerAreaForWrite, ledgerAreaFromTitle } from "../../../app/lib/ledger-area-dict";

const ROOT = join(__dirname, "..", "..", "..");
const AREAS = new Set(LEDGER_AREAS.map((a) => a.name));
let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✕ ${name}`); throw e; } };
const missOf = (w: (typeof READ_WINDOWS)[number]): WindowMiss => ({ id: w.id, label: w.label, where: w.where, limit: w.limit, stage: w.stage, why: w.why, n: 16, outside: 2, rate: 12.5, convs: ["c1", "c2"] });

// ① 正本の形
t("推せない時の分野は辞書の正式の名前", () => assert.ok(AREAS.has(WINDOW_GAP_AREA_FALLBACK), WINDOW_GAP_AREA_FALLBACK));
t("全部の窓で行の分野が辞書の正式の名前・書く時もそのまま残る（addFoundGaps の ledgerAreaForWrite を通っても同じ）", () => {
  for (const w of READ_WINDOWS) {
    const g = windowGapLedgerItem(missOf(w));
    assert.ok(g.title.startsWith("読む窓が狭くて届かない: "), g.title);
    assert.ok(AREAS.has(g.area), `${w.id}: ${g.area}`);
    assert.equal(ledgerAreaForWrite(g.area, g.title), g.area, w.id);
    assert.equal(g.owner, w.stage);
    assert.equal(g.priority, 20);
    assert.ok(g.next.includes("窓の外 2/16（12.5%）") && g.next.includes("（台帳 #505）"), g.next);
  }
});
t("題の語で推せない窓（12/31 の #2157 の窓）はブレイン・推せる窓は題の分野", () => {
  const byId = new Map(READ_WINDOWS.map((w) => [w.id, w]));
  const g = windowGapLedgerItem(missOf(byId.get("sent_props")!));
  assert.equal(ledgerAreaFromTitle(g.title), null, "この窓の題は語で推せない（だから前は分野が空だった）");
  assert.equal(g.area, WINDOW_GAP_AREA_FALLBACK);
  const g2 = windowGapLedgerItem(missOf(byId.get("timeline.customer")!));
  assert.notEqual(ledgerAreaFromTitle(g2.title), null, g2.title);
  assert.equal(g2.area, ledgerAreaFromTitle(g2.title), "推せる時は題の分野");
});

// ② 構造: 作り手は正本を呼ぶ（題を2か所に書かない）・自己改善の行は全部分野を持つ
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const si = src("scripts/self-improve.ts"), cw = src("scripts/check-windows.ts");
t("読む窓の行は self-improve も check-windows も正本 windowGapLedgerItem を呼ぶ（題の字を書かない）", () => {
  for (const [name, s] of [["self-improve", si], ["check-windows", cw]] as const) {
    assert.ok(s.includes("windowGapLedgerItem(m)"), name);
    assert.ok(!/title:\s*`読む窓が狭くて届かない/.test(s), `${name} に題の字が残っている`);
  }
});
t("自己改善が台帳に足す行（ledger.push の形）は全部分野を持つ（分野が空の行を作らない）", () => {
  const pushes = [...si.matchAll(/ledger\.push\(\{[^\n]*?\}\);/g)].map((m) => m[0]);
  assert.ok(pushes.length >= 5, String(pushes.length));
  for (const p of pushes) assert.ok(/\barea:/.test(p), p.slice(0, 160));
  assert.ok(si.includes("ledger.push(windowGapLedgerItem(m))"));
});

console.log(`window-gap-ledger ok ${ok}`);
