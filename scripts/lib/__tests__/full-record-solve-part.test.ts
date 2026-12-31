// scripts/lib/__tests__/full-record-solve-part.test.ts — 全部の記録の物差しの「本の回の続き」（--plan --part・作る --part だけ）の決まり（作業員W2・2026-12-26・統括役 23:00 の頼み・竹内さんの許し KB 07d4d82a）
//   実行: npx tsx scripts/lib/__tests__/full-record-solve-part.test.ts（作り物の番と表だけ・LLM 0・DB 0）
//   構造を見る: 続きが本の回とほかの回の番を選ばない・続き同士も重ならない・同じ part の選び直しは同じ番・問題の id がぶつからない・別の種類の表を上書きしない
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SOLVE_DIR, SOLVE_ID_MAX, SOLVE_PART_RE, readSolveTonightRuns, solveGroupOf, solveIdOffsetOf, solveKeyOf, solvePartClashOf, solvePartOf, solvePlanFileOf, solvePlanOf, solveTonightKeysOf,
  type SolveTonightRun, type SolveTurnIn,
} from "../full-record-solve";
import * as night from "../full-record-solve-night";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const N = "2026-12-26";
const lf = (s: string) => s.replace(/\r\n/g, "\n");

t("番の表の置き場: part なし＝plan-<晩>.json（今まで通り）・part あり＝plan-<晩>-<part>.json・送り先ごとの置き場", () => {
  assert.equal(solvePlanFileOf("R", N, "openai"), join(SOLVE_DIR("R", "openai"), `plan-${N}.json`));
  assert.equal(solvePlanFileOf("R", N, "openai", null), join(SOLVE_DIR("R", "openai"), `plan-${N}.json`));
  assert.equal(solvePlanFileOf("R", N, "openai", "r1"), join(SOLVE_DIR("R", "openai"), `plan-${N}-r1.json`));
  assert.equal(solvePlanFileOf("R", N), join(SOLVE_DIR("R", "deepseek"), `plan-${N}.json`));
});

t("回の分けの名の正本は1つ（夜の部品は同じ関数を出し直す・形は今まで通り）", () => {
  assert.equal(night.solvePartOf, solvePartOf); assert.equal(night.SOLVE_PART_RE, SOLVE_PART_RE);
  assert.deepEqual(solvePartOf("r1"), { part: "r1", why: null }); assert.deepEqual(solvePartOf(""), { part: null, why: null });
  for (const bad of ["R1", "r-1", "../x", "a".repeat(13)]) assert.ok(solvePartOf(bad).why, bad);
});

// 置き場の作り物: 本の回・写した比べの回・続き r1・ほかの晩・名の違う表・読めない表・番の表でない物
const root = mkdtempSync(join(tmpdir(), "frs-part-"));
const dir = SOLVE_DIR(root, "openai");
mkdirSync(dir, { recursive: true });
const ids = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `fr-261226-${String(a + i).padStart(3, "0")}`);
const runJson = (keys: string[], idList: string[], copied: boolean) => JSON.stringify({ items: keys.map((key, i) => ({ id: idList[i], key })), copiedFrom: copied ? { provider: "deepseek", label: "frs-2026-12-26" } : null });
writeFileSync(join(dir, `run-${N}.json`), runJson(["k1", "k2", "k3"], ids(1, 3), false));
writeFileSync(join(dir, `run-${N}-pair.json`), runJson(["k1", "k9"], ids(1, 2), true));
writeFileSync(join(dir, `run-${N}-r1.json`), runJson(["k4", "k5"], ids(4, 5), false));
writeFileSync(join(dir, "run-2026-12-25.json"), runJson(["z1"], ids(1, 1), false));
writeFileSync(join(dir, `run-${N}-BAD.json`), runJson(["z2"], ids(1, 1), false));
writeFileSync(join(dir, `run-${N}-r2.json`), "{ 読めない");
writeFileSync(join(dir, `plan-${N}.json`), runJson(["z3"], ids(1, 1), false));
const runs = readSolveTonightRuns(root, N, "openai");

t("今夜の表の読み: 本の回・比べの回・続きだけ（ほかの晩・名の違う表・読めない表・番の表でない物は数えない）", () => {
  const byPart = new Map(runs.map((r) => [r.part, r] as const)); // 並びは名の順（"-" が "." より前）＝意味を持たない
  assert.equal(runs.length, 3); assert.deepEqual([...byPart.keys()].sort((a, b) => String(a).localeCompare(String(b))), [null, "pair", "r1"].sort((a, b) => String(a).localeCompare(String(b))));
  assert.deepEqual([null, "pair", "r1"].map((p) => byPart.get(p)?.copied), [false, true, false]);
  assert.deepEqual(byPart.get(null)?.keys, ["k1", "k2", "k3"]); assert.deepEqual(byPart.get("r1")?.ids, ids(4, 5));
  assert.deepEqual(readSolveTonightRuns(root, N, "deepseek"), [], "送り先の違う置き場は別");
  assert.deepEqual(readSolveTonightRuns(join(root, "無い"), N, "openai"), []);
});

t("選ばない番: 本の回は回の分けの表だけ（本の回の選び直しは同じ番）・続きは本の回とほかの回（自分は数えない）", () => {
  assert.deepEqual(new Set(solveTonightKeysOf(runs, null)), new Set(["k1", "k9", "k4", "k5"]));
  assert.deepEqual(new Set(solveTonightKeysOf(runs, "r1")), new Set(["k1", "k2", "k3", "k9"]));
  assert.deepEqual(new Set(solveTonightKeysOf(runs, "r2")), new Set(["k1", "k2", "k3", "k9", "k4", "k5"]));
  assert.equal(solveTonightKeysOf(runs, "r2").length, 6, "重ねて数えない");
});

t("問題の id: 本の回も続きも今夜のほかの表の一番大きい番号の後ろ（自分の表と形の違う id は数えない・2026-12-27 #1698 ③ で本の回も）", () => {
  assert.equal(solveIdOffsetOf(runs, null), 5, "本の回は自分の表を数えず、写した比べの回（001〜002）と続き r1（004〜005）の後ろ");
  assert.equal(solveIdOffsetOf(runs.filter((r) => r.part === null), null), 0, "ほかの表が無ければ 001 から（今まで通り）");
  assert.equal(solveIdOffsetOf(runs, "r1"), 3);
  assert.equal(solveIdOffsetOf(runs, "r2"), 5);
  assert.equal(solveIdOffsetOf([{ part: null, ids: ["q123", "fr-261226-01", "fr-261226-007"] }], "r1"), 7);
  assert.equal(SOLVE_ID_MAX, 999);
  // 振った id は続き同士・本の回とぶつからない
  const r2Ids = Array.from({ length: 3 }, (_, i) => night.solveProblemIdOf(N, solveIdOffsetOf(runs, "r2") + i));
  assert.deepEqual(r2Ids, ids(6, 8));
  const all = [...runs.flatMap((r) => (r.copied ? [] : r.ids)), ...r2Ids];
  assert.equal(new Set(all).size, all.length, "本の回と続きの id は重ならない");
});

t("問題の id（もう片方の送り先・統括役 12/27 08:5x の決め ③）: 12/26 の晩の取り違え（DeepSeek・pair の 001〜010 と OpenAI の本の回の 001〜010 が別の番で同じ id）を作らない", () => {
  const ds: SolveTonightRun[] = [{ part: null, keys: ["d1"], ids: ids(1, 10), copied: false }];
  const oaPair: SolveTonightRun = { part: "pair", keys: ["d1"], ids: ids(1, 10), copied: true };
  // 今夜の流れ: DeepSeek 10 → OpenAI の pair（写す・id はそのまま）→ OpenAI の本の回は 011 から
  assert.equal(solveIdOffsetOf([], null, []), 0, "DeepSeek の本の回（今夜の最初の表）は 001 から");
  const oaMain = solveIdOffsetOf([oaPair], null, ds);
  assert.equal(oaMain, 10);
  const mainIds = Array.from({ length: 70 }, (_, i) => night.solveProblemIdOf(N, oaMain + i));
  assert.equal(mainIds[0], "fr-261226-011"); assert.equal(mainIds[69], "fr-261226-080");
  assert.equal(new Set([...ids(1, 10), ...mainIds]).size, 80, "比べの10番と本の回の70番の id は重ならない");
  assert.equal(solveIdOffsetOf([oaPair], null, []), 10, "もう片方の表が読めなくても同じ置き場の写した表で同じ始まり");
  // 写した表はもう片方の側で数えない＝DeepSeek の表を作り直しても pair の写した id とずれない
  assert.equal(solveIdOffsetOf([], null, [oaPair]), 0, "DeepSeek の作り直しは OpenAI の pair（こちらの写し）を数えない");
  assert.equal(solveIdOffsetOf([], null, [oaPair, { part: null, keys: [], ids: mainIds, copied: false }]), 80, "写していない OpenAI の表の後ろからは振る");
  // 自己点検: 前の決まり（本の回は 0）なら OpenAI の本の回は 001 から＝pair と同じ id になる（この試験が止める）
  const oldRule = (rs: ReadonlyArray<SolveTonightRun>, part: string | null) => (part == null ? 0 : solveIdOffsetOf(rs, part));
  const bad = Array.from({ length: 70 }, (_, i) => night.solveProblemIdOf(N, oldRule([oaPair], null) + i));
  assert.ok(bad.some((id) => ids(1, 10).includes(id)), "前の決まりでは pair の id とぶつかる");
});

t("別の種類の表は上書きしない: 写した比べの回の名で続きを作らない・続きの名で写さない・同じ種類の作り直しと新しい名は通る", () => {
  assert.ok(solvePartClashOf(runs, "pair", false), "pair を続きで上書きしない");
  assert.ok(solvePartClashOf(runs, "r1", true), "続き r1 を写しで上書きしない");
  assert.equal(solvePartClashOf(runs, "pair", true), null); assert.equal(solvePartClashOf(runs, "r1", false), null);
  assert.equal(solvePartClashOf(runs, "r3", false), null); assert.equal(solvePartClashOf(runs, null, false), null);
});

// 作り物の番 160（--plan の通り: 今夜の表の鍵を「今夜の行（brain なし）」として solvePlanOf に渡す）
const convs = Array.from({ length: 400 }, (_, i) => `c${i.toString(16).padStart(7, "0")}`);
const iso = (d: number) => new Date(Date.UTC(2026, 8, 1, 3) + d * 3_600_000).toISOString();
const TURNS: SolveTurnIn[] = Array.from({ length: 160 }, (_, i) => ({ conv: convs[i % 120], at: iso(i), n: i, scope: "in", status: "作り直せる（材料そろう）", scene: ["ack", "cost", "viewing"][i % 3], act: "reply:answer", handInvite: null }));
const planOf = (tonight: ReadonlyArray<SolveTonightRun>, part: string | null, cap: number) =>
  solvePlanOf(TURNS, solveTonightKeysOf(tonight, part).map((key) => ({ key, night: N, ref: "r9", brain: null })), { cap, ref: "r9", night: N });
const asRun = (part: string | null, keys: string[], copied = false): SolveTonightRun => ({ part, keys, ids: [], copied });

t("今夜の流れ（ペア10→本の回34→続き38→続き38）: 続きは本の回・ペア・ほかの続きと重ならず、合わせて上限120の110番・同じ part の選び直しは同じ番", () => {
  const pairKeys = TURNS.slice(0, 10).map((x) => solveKeyOf(x));
  const tonight: SolveTonightRun[] = [asRun("pair", pairKeys, true)];
  const main = planOf(tonight, null, 44);
  assert.equal(main.picks.length, 34, "本の回 44−ペア10");
  tonight.push(asRun(null, main.picks.map((x) => x.key)));
  const r1 = planOf(tonight, "r1", 82);
  assert.equal(r1.doneTonight, 44); assert.equal(r1.picks.length, 38);
  tonight.push(asRun("r1", r1.picks.map((x) => x.key)));
  const r2 = planOf(tonight, "r2", 120);
  assert.equal(r2.doneTonight, 82); assert.equal(r2.picks.length, 38);
  const all = [...pairKeys, ...main.picks.map((x) => x.key), ...r1.picks.map((x) => x.key), ...r2.picks.map((x) => x.key)];
  assert.equal(new Set(all).size, all.length, "ペア・本の回・続きの番は重ならない");
  assert.equal(main.picks.length + r1.picks.length + r2.picks.length, 110);
  assert.deepEqual(planOf(tonight, "r1", 82).picks.map((x) => x.key), r1.picks.map((x) => x.key), "r1 の選び直しは同じ番（自分の表は数えない）");
  assert.deepEqual(planOf(tonight.filter((r) => r.part !== "r1" && r.part !== null), null, 44).picks.map((x) => x.key), main.picks.map((x) => x.key), "本の回の選び直しは同じ番（今まで通り）");
  assert.ok(r1.picks.every((x) => solveGroupOf(x.conv) === x.group), "組は会話で決まる（続きでも同じ線）");
});

t("自己点検（悪い入力を止める）: 前の決まり（本の回の表を数えない）のまま続きを選ぶと本の回の番を2回払う＝この試験が気づく", () => {
  const pairKeys = TURNS.slice(0, 10).map((x) => solveKeyOf(x));
  const tonight: SolveTonightRun[] = [asRun("pair", pairKeys, true)];
  const main = planOf(tonight, null, 44);
  tonight.push(asRun(null, main.picks.map((x) => x.key)));
  const oldRule = (rs: ReadonlyArray<SolveTonightRun>) => [...new Set(rs.filter((r) => r.part != null).flatMap((r) => r.keys))]; // 前の tonightPartKeysOf と同じ（本の回を入れない）
  const bad = solvePlanOf(TURNS, oldRule(tonight).map((key) => ({ key, night: N, ref: "r9", brain: null })), { cap: 82, ref: "r9", night: N });
  const mainKeys = new Set(main.picks.map((x) => x.key));
  assert.ok(bad.picks.filter((x) => mainKeys.has(x.key)).length > 0, "前の決まりでは本の回の番がまた選ばれる");
  const good = planOf(tonight, "r1", 82);
  assert.equal(good.picks.filter((x) => mainKeys.has(x.key)).length, 0, "今の決まりでは0");
});

t("台本の形: --plan は今夜の表の決まり（solveTonightKeysOf）と part 付きの置き場だけ・前の読み（tonightPartKeysOf）は無い・夜の部品を頭で読まない", () => {
  const src = lf(readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8"));
  assert.ok(src.includes("solveTonightKeysOf(tonightRuns, part)"));
  assert.ok(src.includes("solvePlanFileOf(root, night, PROVIDER, part)"));
  assert.ok(!/function tonightPartKeysOf/.test(src), "前の読みを残さない（決まりを2つにしない）");
  assert.ok(!/^import (?!type )[^\n]*from "\.\/lib\/full-record-solve-night"/m.test(src), "--plan の頭で夜の部品を読まない（--collect の中で読む・型だけの import は消える）");
});

t("台本の形: 作るは --part だけで本の回の続き（part の番の表から・id は続きの始まりから）・別の種類の表を上書きしない", () => {
  const src = lf(readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8"));
  assert.ok(!src.includes("--part は --copy-from と一緒の時だけ"), "続きを断らない");
  assert.ok(src.includes("solvePlanFileOf(root, night, provider, part)"));
  assert.ok(src.includes("solveIdOffsetOf(tonightRuns, part, otherRuns)") && src.includes("solveProblemIdOf(night, idOffset + plan.picks.indexOf(p))"));
  assert.ok(src.includes('const otherRuns = readSolveTonightRuns(root, night, provider === "openai" ? "deepseek" : "openai");'), "もう片方の送り先の今夜の表を読む（#1698 ③）");
  assert.ok(src.includes("solvePartClashOf(tonightRuns, part, !!copyFrom)"));
  assert.ok(src.includes("idOffset + plan.picks.length > SOLVE_ID_MAX"), "3桁を越える前に止める");
  assert.ok(src.includes("writeFileSync(solveRunFileOf(root, night, provider, part)"), "番の表は part の名で書く（本の回の置き場を書き換えない）");
});

rmSync(root, { recursive: true, force: true });
console.log(`\nfull-record-solve-part: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
