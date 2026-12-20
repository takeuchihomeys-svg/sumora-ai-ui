// WMI が答えない時の数え方（scripts/lib/exam-pc-state.ts の pcStateFromQueue）
// 実行: npx tsx scripts/lib/__tests__/exam-pc-state-fallback.test.ts（全 PASS で exit 0）
// 2026-12-20 統括役: WMI が固まり pcState が catch→tsc:true で係が一晩止まった → 係の列の .claimed で数える
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pcStateFromQueue } from "../exam-pc-state";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

const empty = mkdtempSync(join(tmpdir(), "pcq-"));
{
  const s = pcStateFromQueue(empty, 2000);
  ok("空の列: 試験0・空きはそのまま", s.exams === 0 && s.free === 2000, s);
  ok("空の列: tsc は動いていない（tsc.lock が無ければ）", s.tsc === false, s);
}

const q = mkdtempSync(join(tmpdir(), "pcq-"));
writeFileSync(join(q, "a.json.claimed"), JSON.stringify({ label: "a", runner: "brain-exam" }));
writeFileSync(join(q, "b.json.claimed"), JSON.stringify({ label: "b", runner: "tsc-remote" }));
writeFileSync(join(q, "c.json.claimed"), JSON.stringify({ label: "c", runner: "cmd", readOnly: true }));
writeFileSync(join(q, "d.json"), JSON.stringify({ label: "d", runner: "brain-exam" }));
{
  const s = pcStateFromQueue(q, 1500);
  ok("流れている試験だけ数える（tsc-remote・読むだけ・待ちは数えない）", s.exams === 1, s);
  ok("tsc-remote は手元の tsc ではない", s.tsc === false, s);
}

writeFileSync(join(q, "e.json.claimed"), JSON.stringify({ label: "e", runner: "tsc" }));
writeFileSync(join(q, "f.json.claimed"), "{書きかけ");
{
  const s = pcStateFromQueue(q, 1500);
  ok("手元の tsc の .claimed は tsc あり", s.tsc === true, s);
  ok("書きかけは流れている扱い（多めに見る）", s.exams === 2, s);
}

ok("列が無い所でも落ちない", pcStateFromQueue(join(q, "nai"), 100).exams === 0);

console.log(`exam-pc-state-fallback: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
