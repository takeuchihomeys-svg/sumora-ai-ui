// 試験の統括の列で「待っている試験」の数え方と、作り置きの全問の止め（scripts/lib/exam-pc-state.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-pc-state-waiting.test.ts（全 PASS で exit 0）
// 2026-12-28 統括役（#2021）: 係の設定（prod-env.json・runner-watch.json・tsc-daily.json）を「待っている試験」と数え、
//   作り置きの全問を 11/15〜12/28 に延べ 384回後回しにしていた。数え方を列の依頼の名前の正本（isQueuedJobFile）にそろえ、
//   全問は 10/28 の絶対ルールで EXAM_WHOLE_WARM=on の時だけにする（数え方を直しても流れ始めない）
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conductorExamWaiting, wholeWarmAllowed, WHOLE_WARM_STOP_LINE } from "../exam-pc-state";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

const NOW = new Date("2026-12-28T06:00:00.000Z");

// ── 係の設定だけの列は「待っている試験 0」
const cfgOnly = mkdtempSync(join(tmpdir(), "pcw-"));
for (const f of ["config.json", "scene-map.json", "prod-env.json", "runner-watch.json", "tsc-daily.json"]) writeFileSync(join(cfgOnly, f), JSON.stringify({ day: "2026-12-28", n: 3 }));
writeFileSync(join(cfgOnly, "config.json.bak-1224-1631"), "{}");
ok("係の設定だけ: 待っている試験は 0（前は prod-env・runner-watch・tsc-daily の3つを数えた）", conductorExamWaiting(NOW, cfgOnly).length === 0, conductorExamWaiting(NOW, cfgOnly));

// ── 本物の依頼は数える・tsc と読むだけの cmd・保留・始める時刻が先の物は数えない
const q = mkdtempSync(join(tmpdir(), "pcw-"));
for (const f of ["config.json", "scene-map.json", "prod-env.json", "runner-watch.json", "tsc-daily.json"]) writeFileSync(join(q, f), "{}");
writeFileSync(join(q, "2026-12-28T00-52-44-073Z-fit-x.json"), JSON.stringify({ label: "fit-x", runner: "brain-exam" }));
writeFileSync(join(q, "2026-12-28T01-00-00-000Z-run-y.json.claimed"), JSON.stringify({ label: "run-y", runner: "brain-exam" }));
writeFileSync(join(q, "2026-12-28T01-10-00-000Z-tsc-z.json"), JSON.stringify({ label: "tsc-z", runner: "tsc-remote" }));
writeFileSync(join(q, "2026-12-28T01-20-00-000Z-ro-w.json"), JSON.stringify({ label: "ro-w", runner: "cmd", readOnly: true }));
writeFileSync(join(q, "2026-12-28T01-30-00-000Z-hold-v.json"), JSON.stringify({ label: "hold-v", runner: "brain-exam", hold: "竹内さん待ち" }));
writeFileSync(join(q, "2026-12-28T01-40-00-000Z-later-u.json"), JSON.stringify({ label: "later-u", runner: "brain-exam", notBefore: "2026-12-28T13:30:00.000Z" }));
writeFileSync(join(q, "2026-12-12T05-00-08-060Z-old-t.json.skipped-superseded"), JSON.stringify({ label: "old-t", runner: "brain-exam" }));
{
  const w = conductorExamWaiting(NOW, q).sort();
  ok("依頼だけ数える: 待ち fit-x と流れている run-y", JSON.stringify(w) === JSON.stringify(["fit-x", "run-y"]), w);
}
ok("列が無い所でも落ちない", conductorExamWaiting(NOW, join(q, "nai")).length === 0);

// ── 作り置きの全問は EXAM_WHOLE_WARM=on の時だけ
ok("全問: 既定は止める", wholeWarmAllowed({}) === false);
ok("全問: on で流す", wholeWarmAllowed({ EXAM_WHOLE_WARM: "on" }) === true);
ok("全問: 大文字・空白の on も流す", wholeWarmAllowed({ EXAM_WHOLE_WARM: " ON " }) === true);
ok("全問: on 以外（1・true）は止める", wholeWarmAllowed({ EXAM_WHOLE_WARM: "1" }) === false && wholeWarmAllowed({ EXAM_WHOLE_WARM: "true" }) === false);
ok("止める文に 10/28 の絶対ルールと流し方がある", WHOLE_WARM_STOP_LINE.includes("10/28 の絶対ルール") && WHOLE_WARM_STOP_LINE.includes("EXAM_WHOLE_WARM=on"));

// ── 形の点検: exam-brain.ts の予約の回は、全問の止めを数え方（conductorExamWaiting）より先に・--force の門の外で見る
{
  const src = readFileSync(join(__dirname, "..", "..", "exam-brain.ts"), "utf8");
  const iStop = src.indexOf("ps.wholeWarmAllowed()");
  const iWait = src.indexOf("ps.conductorExamWaiting()");
  ok("exam-brain.ts: 全問の止めがある", iStop > 0);
  ok("exam-brain.ts: 止めは数え方より先", iStop > 0 && iWait > 0 && iStop < iWait, { iStop, iWait });
  const blockStart = iStop > 0 ? src.lastIndexOf("if (whole) {", iStop) : -1;
  ok("exam-brain.ts: 止めは --force の門の外（if (whole) の中）", blockStart > 0 && iStop - blockStart < 200 && !src.slice(blockStart, iStop).includes('flag("force")'), { blockStart, iStop });
}

console.log(`exam-pc-state-waiting: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
