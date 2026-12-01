// scripts/audit-mechanism-candidates.ts — 新しい仕組みの候補の貯め口（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし・晩の仕事）
//   数え方は scripts/lib/mechanism-candidates.ts。読む物: <exam-cache> の fix-pattern-spread.json・loop-table.json・gap-intake.json・一番新しい mechanism-scout-<日>.md。
//   決め済みの表: <exam-cache>/mechanism-candidates-decided.json（採った物＝台帳の行の番号・採らない物＝理由。同じ候補は二度出さない）。
//   書く物: <exam-cache>/mechanism-candidates.json（morning は朝の1枚が読む・上位3）。
//   実行: npx tsx scripts/audit-mechanism-candidates.ts [--write]
//   決める（統括役）: npx tsx scripts/audit-mechanism-candidates.ts --decide=<key の頭> --adopt|--reject --reason=<理由> [--ledger=<台帳の番号>] [--by=統括役]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { candidatesOf, openCandidates, mechLine, mechMorningLine, type MechDecision } from "./lib/mechanism-candidates";
import { AXIS_JA } from "./lib/gap-subdivide";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };

const Cdir = examCacheRoot();
const decidedFile = join(Cdir, "mechanism-candidates-decided.json");
const decided = rd<Record<string, MechDecision>>(decidedFile) ?? {};
const scout = (() => { try { const f = readdirSync(Cdir).filter((x) => /^mechanism-scout-\d{4}-\d{2}-\d{2}\.md$/.test(x)).sort().pop(); return f ? readFileSync(join(Cdir, f), "utf8") : null; } catch { return null; } })();
const all = candidatesOf({ spread: rd(join(Cdir, "fix-pattern-spread.json")), loop: rd(join(Cdir, "loop-table.json")), intake: rd(join(Cdir, "gap-intake.json")), scoutMd: scout, axisJa: AXIS_JA as Record<string, string> });

if (arg("decide")) {
  const hit = all.filter((c) => c.key.startsWith(arg("decide")) || c.key.includes(arg("decide")));
  if (hit.length !== 1) { console.error(`当たる候補が ${hit.length} 件（1件になるように --decide を長く）: ${hit.map((c) => c.key).join(" ／ ")}`); process.exitCode = 1; }
  else if (!flag("adopt") && !flag("reject")) { console.error("--adopt か --reject"); process.exitCode = 1; }
  else if (flag("reject") && !arg("reason")) { console.error("採らない時は --reason= が要る"); process.exitCode = 1; }
  else {
    decided[hit[0].key] = { decision: flag("adopt") ? "採る" : "採らない", reason: arg("reason"), at: new Date().toISOString(), by: arg("by", "統括役"), ledgerId: arg("ledger") ? Number(arg("ledger")) : null };
    writeFileSync(decidedFile, JSON.stringify(decided, null, 1));
    console.log(`決めた: ${hit[0].key} → ${decided[hit[0].key].decision}`);
  }
} else {
  const open = openCandidates(all, decided);
  const morning = mechMorningLine(open, Object.keys(decided).length);
  console.log(`新しい仕組みの候補（全 ${all.length}・決め済みを外して ${open.length}${scout ? "" : "・外の調べの md はまだ無い"}）`);
  for (const c of open.slice(0, 15)) console.log(`- ${mechLine(c)}`);
  console.log(morning);
  if (flag("write")) { writeFileSync(join(Cdir, "mechanism-candidates.json"), JSON.stringify({ at: new Date().toISOString(), open: open.slice(0, 50).map((c) => ({ ...c, line: mechLine(c) })), decidedN: Object.keys(decided).length, morning }, null, 1)); console.log(`書いた: ${join(Cdir, "mechanism-candidates.json")}`); }
  if (!existsSync(decidedFile)) console.log(`（決め済みの表はまだ無い: ${decidedFile}）`);
}
