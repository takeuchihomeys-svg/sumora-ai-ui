// npx tsx app/lib/__tests__/ext-cond-columns.test.ts
// 2026-12-10 作業員L2: 文にだけある構造を列 structure_types へ（EXT_COND_COLUMN_FILL）。文は 60日の実物の言い方（名前なし）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { structureWant, structureFill, withExtCondColumnFill, extCondColumnFillOn, softClause } from "../ext-cond-columns";
import { addedText } from "../cond-text-numeric";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.equal(a, b, m); n++; };
const W = (t: string) => structureWant(t)?.value ?? null;
eq(W("木造NG"), "鉄骨造　RC造　SRC造", "木造NG");
eq(W("木造以外"), "鉄骨造　RC造　SRC造", "木造以外");
eq(W("鉄筋コンクリート希望"), "RC造　SRC造", "鉄筋コンクリート");
eq(W("RC造"), "RC造　SRC造", "RC");
eq(W("鉄筋または鉄骨造"), "鉄骨造　RC造　SRC造", "鉄筋または鉄骨");
eq(W("鉄骨造・鉄筋造"), "鉄骨造　RC造　SRC造", "鉄骨造・鉄筋造");
eq(W("SRC造"), "SRC造", "SRC");
eq(W("鉄筋の部屋（築年数は古くても可）"), "RC造　SRC造", "築の可は構造の幅ではない");
eq(W("軽量鉄骨"), null, "軽量鉄骨は寄せない（希望の向きが分からない）");
for (const s of ["RC造だと嬉しい", "できれば鉄筋", "木造でも可", "構造はこだわらない", "現在1LDKの木造に居住中", "木造希望"]) eq(W(s), null, `寄せない: ${s}`);
// 列の形は拡張の STRUCTURE_MAP の語（読むだけ・ずれの見張り）
const ps = readFileSync(join(__dirname, "..", "..", "..", "chrome-extension", "page-script.js"), "utf8");
for (const w of ["鉄骨造", "RC造", "SRC造"]) ok(ps.includes(`"${w}":`), `STRUCTURE_MAP に ${w}`);
// 列が空の時だけ・書き込みが列を持たない時だけ
ok(!structureFill("木造NG", {}, { structure_types: "RC造" }).kinds.length, "列が埋まっていれば寄せない");
ok(!structureFill("木造NG", { structure_types: null }, {}).kinds.length, "書き込みが列を持つ時は上書きしない");
const cur = { preferences: "南向き", other_requests: null, structure_types: null };
ok(withExtCondColumnFill({ other_requests: "木造NG" }, cur, addedText, { env: {} }).structure_types === undefined, "off は何もしない");
eq(withExtCondColumnFill({ other_requests: "木造NG" }, cur, addedText, { env: { EXT_COND_COLUMN_FILL: "on" } }).structure_types, "鉄骨造　RC造　SRC造", "on で列を足す");
ok(withExtCondColumnFill({ other_requests: "木造NG" }, { ...cur, other_requests: "木造NG" }, addedText, { env: { EXT_COND_COLUMN_FILL: "on" } }).structure_types === undefined, "新しく足された文字でなければ寄せない");
ok(softClause("理想は2LDK45平米以上") && !softClause("50平米以上"), "広さの過去分は「理想」を外す");
ok(!extCondColumnFillOn({}), "既定 off");
console.log(`ext-cond-columns: ${n} OK`);
