// npx tsx scripts/lib/__tests__/job-cwds.test.ts
// 2026-12-04 作業員D: 朝の1枚の届きの関所が、依頼の作業ツリーの答えの行を読めるように（jobCwdsOf）・1問だけの組の線
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { jobCwdsOf } from "../../build-exam-dictionary";
import { dictReachGate, type ExamDictionary } from "../exam-dictionary";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };

const q = mkdtempSync(join(tmpdir(), "jobcwd-"));
mkdirSync(join(q, "done"));
writeFileSync(join(q, "done", "2026-12-03T03-02-17Z-a-x.json"), JSON.stringify({ label: "a-x", cwd: "C:/w/a-aix" }));
writeFileSync(join(q, "2026-12-04T01-00-00Z-b-y.json"), JSON.stringify({ label: "b-y", cwd: "C:/w/b" }));
writeFileSync(join(q, "done", "broken.json"), "{");
const m = jobCwdsOf(q);
t("done の依頼の cwd を label で引く", m.get("a-x") === "C:/w/a-aix");
t("待っている依頼の cwd も引く", m.get("b-y") === "C:/w/b");
t("壊れたファイルは飛ばす", m.size === 2);
t("フォルダが無い時は空", jobCwdsOf(join(q, "none")).size === 0);
rmSync(q, { recursive: true, force: true });

const dict = { v: 1, builtAt: "", problems: {}, switches: { SW: { marks: [{ mark: "sw_mark", source: "手" }] } } } as unknown as ExamDictionary;
const rows = [{ id: "q1", marks: { sw_mark: 1 } }];
t("1問だけの組: 線が 3 のままだと 1/1 でも届かず（前の形）", dictReachGate(dict, "SW", rows, ["q1"]).verdict === "届かず");
t("1問だけの組: 線を問題の数までにすると比べる", dictReachGate(dict, "SW", rows, ["q1"], Math.max(1, Math.min(3, 1))).verdict === "比べる");

console.log(`\njob-cwds: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
