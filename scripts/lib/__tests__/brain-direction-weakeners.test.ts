// 2026-12-25 作業員W1（台帳 #1719）: 遡りの印の次（nextCursorOf）と書き手ごとの数（writerSplitOf）・scripts/lib/brain-direction-weakeners.ts
// 実行: npx tsx scripts/lib/__tests__/brain-direction-weakeners.test.ts（自己完結・LLM も DB も使わない・中身は作り物）
import { nextCursorOf, addToCursor, writerSplitOf, type Cursor, type LossItem } from "../brain-direction-weakeners";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

const item = (exId: string, stage: LossItem["stage"], key = "W14:CR_ANY"): LossItem => ({ exId, conv: `c-${exId}`, at: "2026-12-01T00:00:00Z", hand: "viewing", stage, keys: [key], winner: "x", rule: null, exit: null });
const prev: Cursor = { oldest: "2026-11-10T00:00:00Z", newest: "2026-12-09T00:00:00Z", done: false, windows: 3, totals: { "W14:CR_ANY": 4 }, examples: {} };
const NOW = "2026-12-25T13:00:00Z";
const fwdG: Array<[string, LossItem[]]> = [["W14:CR_ANY", [item("e1", "gen")]]];
const backG: Array<[string, LossItem[]]> = [["W24", [item("e2", "gen", "W24"), item("e3", "gen", "W24")]]];

{ // 遡りの印の次
  const c = nextCursorOf(prev, { groups: fwdG, failed: false }, { groups: backG, failed: false, withDir: 5, olderIso: "2026-10-11T00:00:00Z" }, NOW);
  t("前へと後ろへが読めた晩: newest は今・oldest は後ろの窓の始め・数は足し算・窓は2つ", c.newest === NOW && c.oldest === "2026-10-11T00:00:00Z" && !c.done && c.windows === 5 && c.totals["W14:CR_ANY"] === 5 && c.totals.W24 === 2, c);
  const f = nextCursorOf(prev, { groups: fwdG, failed: true }, { groups: backG, failed: false, withDir: 5, olderIso: "2026-10-11T00:00:00Z" }, NOW);
  t("前への読みが途中で落ちた: newest と前の数は動かさない（後ろは進む）", f.newest === prev.newest && f.totals["W14:CR_ANY"] === 4 && f.oldest === "2026-10-11T00:00:00Z", f);
  const b = nextCursorOf(prev, { groups: fwdG, failed: false }, { groups: backG, failed: true, withDir: 0, olderIso: "2026-10-11T00:00:00Z" }, NOW);
  t("自己点検（12/10 の形の穴）: 後ろの窓が1頁目で落ちて「方向あり 0」でも、済み（done）にしない・oldest も動かさない", !b.done && b.oldest === prev.oldest && b.totals.W24 === undefined, b);
  const e = nextCursorOf(prev, { groups: [], failed: false }, { groups: [], failed: false, withDir: 0, olderIso: "2026-10-11T00:00:00Z" }, NOW);
  t("後ろの窓が読めて方向あり 0＝ここで済み", e.done && e.oldest === "2026-10-11T00:00:00Z");
  const d = nextCursorOf({ ...prev, done: true }, { groups: fwdG, failed: false }, { groups: backG, failed: false, withDir: 5, olderIso: "2026-10-11T00:00:00Z" }, NOW);
  t("済みの印は後ろへ読まない（前へだけ足す）", d.done && d.oldest === prev.oldest && d.totals.W24 === undefined && d.totals["W14:CR_ANY"] === 5);
  t("後ろの窓が無い晩（null）は前へだけ", nextCursorOf(prev, { groups: fwdG, failed: false }, null, NOW).oldest === prev.oldest);
  t("前の印を書き換えない（写しを返す）", prev.totals["W14:CR_ANY"] === 4 && prev.windows === 3 && addToCursor(prev, fwdG, {}) !== prev);
}
{ // 書き手ごとの数（竹内さん本人の番＝お手本）
  const dir = ["e1", "e2", "e3", "e4", "e5"].map((exId) => ({ exId }));
  const w = new Map<string, "takeuchi" | "employee">([["e1", "takeuchi"], ["e2", "takeuchi"], ["e3", "employee"]]);
  const s = writerSplitOf(dir, [item("e1", "gen"), item("e1", "exit", "W24"), item("e3", "exit"), item("e4", "gen")], w);
  t("竹内さん本人: 方向のある例 2・消えた手 2・手が消えた例 1・うち生成で 1", s.takeuchi.seen === 2 && s.takeuchi.hands === 2 && s.takeuchi.turns === 1 && s.takeuchi.genTurns === 1, s);
  t("ほかのスタッフ: 1・1・1・生成で 0", s.employee.seen === 1 && s.employee.hands === 1 && s.employee.turns === 1 && s.employee.genTurns === 0, s);
  t("書き手の分からない例は unknown に数え、どちらにも入れない", s.unknown === 2 && s.takeuchi.seen + s.employee.seen + s.unknown === dir.length);
  t("手が消えた例は見た例を超えない（同じ例の2つの手は1例）", s.takeuchi.turns <= s.takeuchi.seen && s.employee.turns <= s.employee.seen);
  const none = writerSplitOf([], [], new Map());
  t("空の入力は全部0", none.takeuchi.seen === 0 && none.employee.turns === 0 && none.unknown === 0);
}
console.log(`brain-direction-weakeners: ${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
