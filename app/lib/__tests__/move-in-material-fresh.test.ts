// 2026-12-10 作業員C: 手続きの質問の資料の入居時期の新しさ（move-in-material-fresh.ts）の試験。実物の時刻を使う
// 実行: npx tsx app/lib/__tests__/move-in-material-fresh.test.ts
import { moveInMaterialStale, procedureMaterialFreshDays, procedureMaterialFreshOn } from "../move-in-material-fresh";
let pass = 0, fail = 0;
const eq = (n: string, g: unknown, w: unknown) => { if (JSON.stringify(g) === JSON.stringify(w)) pass++; else { fail++; console.log(`✕ ${n} got ${JSON.stringify(g)} want ${JSON.stringify(w)}`); } };
// ギガ 54f412ce: 大阪EAST 902 の資料の読み取り 11/15 07:59Z・お客様の問い 12/9 09:54Z（24日）→ 古い
const q = Date.parse("2026-12-09T09:54:23Z");
eq("giga 24d stale", moveInMaterialStale("2026-11-15T07:59:18.848Z", q, 7), true);
// 同じ会話の 12/9 03:46Z に読んだ新大阪VII 1102（同じ日）→ 新しい
eq("same day fresh", moveInMaterialStale("2026-12-09T03:46:10.254Z", q, 7), false);
// fb8ab8d5 型の4日 → 新しい側（7日の線の内）
eq("4d fresh", moveInMaterialStale("2026-09-05T10:00:00Z", Date.parse("2026-09-09T10:00:00Z"), 7), false);
// 84b560f4 型の9日 → 古い
eq("9d stale", moveInMaterialStale("2026-10-25T10:00:00Z", Date.parse("2026-11-03T10:00:00Z"), 7), true);
// 時刻が無い・読めない → 今まで通り（古くない）
eq("null", moveInMaterialStale(null, q, 7), false);
eq("bad", moveInMaterialStale("x", q, 7), false);
eq("days default", procedureMaterialFreshDays({}), 7);
eq("days env", procedureMaterialFreshDays({ PROCEDURE_MATERIAL_FRESH_DAYS: "10" }), 10);
eq("off default", procedureMaterialFreshOn({}), false);
eq("on", procedureMaterialFreshOn({ PROCEDURE_MATERIAL_FRESH: "on" }), true);
console.log(`move-in-material-fresh: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
