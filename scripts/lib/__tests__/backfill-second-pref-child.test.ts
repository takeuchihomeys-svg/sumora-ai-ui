// npx tsx scripts/lib/__tests__/backfill-second-pref-child.test.ts
// 2026-12-29 統括役（台帳 #1899・竹内さんの答え 1f69abb0・dbdf3942）: 子の行を作る台本の守り（純関数だけ・本番の DB は読まない）
//   見る物: id8 の読み（形の違う物・重なりを外す）／書く前の守り（対象なし・21人以上・表の SECOND_PREF_CHILD が all でない時は止める）／
//   id8 から親の行への当て（ちょうど1人の時だけ・2人に当たる時は飛ばす・無い時は見つからない）／直に回した時だけ動く（import では DB に触れない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKFILL_MAX, guardOf, parseIds, resolveIds } from "../../backfill-second-pref-child";

let ok = 0, ng = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { ng++; console.log(`  NG  ${name}: ${(e as Error).message}`); } };

t("id8 の読み: 形の違う物と重なりを外し、小文字にそろえる", () => {
  assert.deepEqual(parseIds("382D4296, 382d4296,abc,1bb825f0,,zzzzzzzz,1234567890"), ["382d4296", "1bb825f0"]);
  assert.deepEqual(parseIds(""), []);
});
t("守り: 対象なしは止める", () => assert.match(String(guardOf({ ids: [], childStage: "all" })), /--ids が無い/));
t("守り: 21人以上は止める", () => {
  const ids = Array.from({ length: BACKFILL_MAX + 1 }, (_, i) => i.toString(16).padStart(8, "0"));
  assert.match(String(guardOf({ ids, childStage: "all" })), /人まで/);
  assert.equal(guardOf({ ids: ids.slice(0, BACKFILL_MAX), childStage: "all" }), null);
});
t("守り: 表の SECOND_PREF_CHILD が all でない（off・pct・行なし）時は止める", () => {
  for (const s of ["off", "pct:10", null]) assert.match(String(guardOf({ ids: ["382d4296"], childStage: s })), /all ではない/);
  assert.equal(guardOf({ ids: ["382d4296"], childStage: "all" }), null);
});
t("当て: ちょうど1人・2人に当たる・無いを分ける", () => {
  const rows = [{ id: "382d4296-aaaa" }, { id: "1bb825f0-bbbb" }, { id: "1bb825f0-cccc" }];
  const r = resolveIds(["382d4296", "1bb825f0", "deadbeef"], rows);
  assert.equal(r.found.get("382d4296"), "382d4296-aaaa");
  assert.deepEqual(r.ambiguous, ["1bb825f0"]);
  assert.deepEqual(r.missing, ["deadbeef"]);
  assert.equal(r.found.size, 1);
});
t("直に回した時だけ main が動く（試験の import では DB に触れない）・既定は書かない（--apply の時だけ書く）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "backfill-second-pref-child.ts"), "utf8");
  assert.match(src, /if \(process\.argv\[1\] && \/backfill-second-pref-child\\\.ts\$\/\.test/);
  assert.match(src, /const APPLY = process\.argv\.includes\("--apply"\)/);
  assert.match(src, /if \(!APPLY\) \{ console\.log/);
  assert.match(src, /useProdStages\(\{ label: "backfill-second-pref-child", strict: true \}\)/);
});

console.log(`backfill-second-pref-child: ${ok} OK / ${ng} NG`);
if (ng) process.exitCode = 1;
