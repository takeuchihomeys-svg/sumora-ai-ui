// 2026-11-27 作業員L（統括役の決め）: 中心の材料の塊の印（記録だけ・既定 on）。プロンプトが1字も変わらない＝印はプロンプトを組んだ後・材料の目録の後に足し、material_marks にだけ入る
// 実行: npx tsx app/lib/__tests__/core-material-marks.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "../brain-core.ts"), "utf8");
const at = (needle: string) => { const i = src.indexOf(needle); assert.ok(i >= 0, `見つからない: ${needle}`); return i; };
const coreAt = at("const core: Record<string, string> = { core_sent_props: sentPropsText");
assert.ok(at("const customerSpecificTextFull = buildCustomerSpecific(new Set<string>());") < coreAt, "ブレインのプロンプトを組んだ後に足す");
assert.ok(at("{ split: [\"customerState\"], marks: materialMarks }") < coreAt, "材料の目録（指示書の入力）の後に足す＝目録も変わらない");
// 印の後で materialMarks を読むのは記録（meta.material_marks）だけ
// 昼の届きの確かめの1行（console に出すだけ・EXAM_MARKS_PREFLIGHT=on の時だけ）は読みに数えない
// 2026-12-06 作業員L 2代目（束・A の影の比べ）: 影の下見の止め（shadowPreflightStop・影の流れだけ印を持って止める・プロンプトは変えない）も同じ下見なので数えない
const after = src.slice(coreAt + 200).split(/\r?\n/).filter((l) => !l.includes('process.env.EXAM_MARKS_PREFLIGHT === "on"') && !/^\s*shadowPreflightStop\(materialMarks\);/.test(l)).join("\n");
// 2026-11-30 作業員A（L の見つけ）: 印の名前に数字がある（date_wish_s3_fired・demote_date_wish_s3）書き込みを読みに数えていた＝名前に数字も許す
// 2026-12-24 作業員W2（統括役の頼み・main で 12/11 319f17b8d から赤のまま）: 印を書くだけの関数へ materialMarks を渡すのも記録に数える。
//   旧の形は「渡す」を読みと数えていた（twoStageUnlessBrainAix の marks・normalizeMindset の ctx.marks・markDemotedFamilies）。部品は印を落としていない（3つとも書くだけ）。
//   名簿の関数は呼び先の中身も確かめる: 印の入れ物は「あるか」の確かめと書き込み（[..] = ／ .名前 =）と型の宣言だけ（読んで判断に使えば落とす）。名簿に無い関数へ渡すのは今まで通り落とす
const MARK_WRITERS: ReadonlyArray<{ fn: string; file: string; ref: string; call: RegExp }> = [
  { fn: "twoStageUnlessBrainAix", file: "../two-stage-keep-brain-aix.ts", ref: "i.marks", call: /twoStageUnlessBrainAix\(\{[^;]*marks: $/ },
  { fn: "normalizeMindset", file: "../customer-mindset.ts", ref: "ctx.marks", call: /normalizeMindset\([^;]*marks: $/ },
  { fn: "markDemotedFamilies", file: "../override-demote.ts", ref: "marks", call: /markDemotedFamilies\($/ },
  // 2026-12-29 作業員W1（#2064 案2・BRAIN_READ_FIRST）: callBrain の入れ物は番の材料の turn に materialMarks を入れ、read_first を書くだけ（読んで判断に使わない）
  { fn: "brainReadFirstCaller", file: "../brain-read-first.ts", ref: "t.marks", call: /turn: \(\) => \(\{[^;]*marks: $/ },
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off）: meta の欄 route_fit の値の1行は、to が当てはまらない道を指した番に brain_route_fit_clash を書くだけ（読まない）
  { fn: "brainRouteAnswerOf", file: "../brain-route-answer.ts", ref: "marks", call: /brainRouteAnswerOf\([^;]*$/ },
];
/** 関数の本体（export function <fn> から列の頭の } まで）で、印の入れ物を書く以外に使っていないか（読みの断片を返す・無ければ空） */
function markReadsIn(body: string, ref: string): string[] {
  const esc = ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ok = [new RegExp(`^if \\(${esc}\\)`), new RegExp(`^${esc}\\[[^\\]]+\\] = (?!=)`), new RegExp(`^${esc}\\.[a-z0-9_]+ = (?!=)`), new RegExp(`^${esc.replace(/^.*\\\./, "")}\\??: Record<string, number>`)];
  const out: string[] = [];
  const re = new RegExp(`(?<![A-Za-z0-9_.])${esc}(?![A-Za-z0-9_])`, "g");
  for (const m of body.matchAll(re)) {
    const head = body.slice(Math.max(0, m.index! - 4), m.index!);
    const from = /if \($/.test(head) ? m.index! - 4 : m.index!;
    const end = body.indexOf("\n", from); const piece = body.slice(from, end < 0 ? body.length : end); // 行の終わりまで（鍵の式が長い時も = を見る）
    if (!ok.some((r) => r.test(piece))) out.push(piece.slice(0, 60));
  }
  return out;
}
const fnBody = (file: string, fn: string) => { const s = readFileSync(join(__dirname, file), "utf8"); const i = s.indexOf(`export function ${fn}`); assert.ok(i >= 0, `見つからない: ${fn}`); const j = s.slice(i).search(/\r?\n\}\r?\n/); return s.slice(i, i + (j < 0 ? s.length : j + 3)); };
for (const w of MARK_WRITERS) assert.deepEqual(markReadsIn(fnBody(w.file, w.fn), w.ref), [], `${w.fn} は印を書くだけ（${w.ref} を読んで判断に使わない）`);
// 自己点検: 読みの形は落とし、書く形は通す
assert.deepEqual(markReadsIn("export function f(i: { marks?: Record<string, number> }) {\n  if (i.marks) i.marks[k] = 1;\n  if (i.marks) i.marks.a_b = 1;\n}\n", "i.marks"), []);
assert.equal(markReadsIn("export function f(i) {\n  if (i.marks?.a) return null;\n}\n", "i.marks").length, 1, "?. で読むのは落とす");
assert.equal(markReadsIn("export function f(marks: Record<string, number>) {\n  const n = Object.keys(marks).length;\n}\n", "marks").length, 1, "数えて使うのは落とす");
assert.equal(markReadsIn("export function f(marks: Record<string, number>) {\n  if (marks[k] === 1) go();\n}\n", "marks").length, 1, "=== で読むのは落とす");
const lines = after.split("\n");
const uses: string[] = [];
for (const line of lines) for (const m of line.matchAll(/materialMarks(?!\.[a-z0-9_]+\s*=(?!=))(?!\[)/g)) {
  const around = line.slice(Math.max(0, m.index! - 40), m.index! + 60);
  if (/material_marks:|materialMarks\)\.length|\.\.\.materialMarks/.test(around)) { uses.push(around); continue; }
  const before = line.slice(0, m.index!);
  const w = MARK_WRITERS.find((x) => x.call.test(before));
  if (w && /^materialMarks(?:,|\s*\}|\))/.test(line.slice(m.index!))) { uses.push(`記録（${w.fn} が書く）`); continue; }
  uses.push(`✗ ${around}`);
}
assert.ok(uses.length >= 1 && uses.every((u) => !u.startsWith("✗ ")), `印の後の materialMarks の読みは記録だけ: ${uses.filter((u) => u.startsWith("✗ ")).join(" ／ ")}`);
assert.ok(/CORE_MATERIAL_MARKS \?\? ""\)\.trim\(\)\.toLowerCase\(\) !== "off"/.test(src), "既定 on・=off で止める");
for (const k of ["core_sent_props", "core_ledger", "core_aix_history", "core_estimate_records", "core_viewings", "core_promise", "core_cond"]) assert.ok(src.includes(`${k}: `), k);
console.log("core-material-marks ok 11");
