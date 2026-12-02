// scripts/audit-mechanism-candidates.ts — 新しい仕組みの候補の貯め口（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし・晩の仕事）
//   数え方は scripts/lib/mechanism-candidates.ts。読む物: <exam-cache> の fix-pattern-spread.json・loop-table.json・gap-intake.json・一番新しい mechanism-scout-<日>.md。
//   扱いの表（2026-12-02 統括役の頼み）: 作った（どこで・スイッチ名）／作らない（理由）／竹内さん待ち／未定。
//     repo の scripts/lib/mechanism-decisions.json（手で埋めた表・コミットで残る）＋ <exam-cache>/mechanism-candidates-decided.json（--decide で書く・後から上書き）。
//     表に無い候補は「未定」。初めて見た日を <exam-cache>/mechanism-candidates-seen.json に控え、毎晩の出直しを「今日初めて」と分ける。
//   書く物: <exam-cache>/mechanism-candidates.json（morning＝未定と竹内さん待ちだけ・朝の1枚が読む）。
//   実行: npx tsx scripts/audit-mechanism-candidates.ts [--write] [--table]
//   決める（統括役）: npx tsx scripts/audit-mechanism-candidates.ts --decide=<key の一部> --state=作った|作らない|竹内さん待ち|未定 [--where=] [--switch=] [--reason=] [--note=] [--ledger=] [--by=統括役]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { candidatesOf, openCandidates, mechLine, mechMorningLine, decisionsOf, decisionLine, waitingOwner, seenUpdate, stateOf, MECH_STATES, type MechDecision, type MechSeed, type MechState } from "./lib/mechanism-candidates";
import { AXIS_JA } from "./lib/gap-subdivide";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };

const Cdir = examCacheRoot();
const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const decidedFile = join(Cdir, "mechanism-candidates-decided.json"), seenFile = join(Cdir, "mechanism-candidates-seen.json");
const cache = rd<Record<string, MechDecision>>(decidedFile) ?? {};
const seed = (rd<{ items?: MechSeed[] }>(join(__dirname, "lib", "mechanism-decisions.json"))?.items ?? []);
const decided = decisionsOf(seed, cache);
const scout = (() => { try { const f = readdirSync(Cdir).filter((x) => /^mechanism-scout-\d{4}-\d{2}-\d{2}\.md$/.test(x)).sort().pop(); return f ? readFileSync(join(Cdir, f), "utf8") : null; } catch { return null; } })();
const all = candidatesOf({ spread: rd(join(Cdir, "fix-pattern-spread.json")), loop: rd(join(Cdir, "loop-table.json")), intake: rd(join(Cdir, "gap-intake.json")), scoutMd: scout, axisJa: AXIS_JA as Record<string, string> });

if (arg("decide")) {
  const keys = [...new Set([...all.map((c) => c.key), ...Object.keys(decided)])];
  const hit = keys.filter((k) => k.includes(arg("decide")));
  const st = arg("state") as MechState;
  if (hit.length !== 1) { console.error(`当たる候補が ${hit.length} 件（1件になるように --decide を長く）: ${hit.slice(0, 8).join(" ／ ")}`); process.exitCode = 1; }
  else if (!MECH_STATES.includes(st)) { console.error(`--state= は ${MECH_STATES.join("|")}`); process.exitCode = 1; }
  else if (st === "作らない" && !arg("reason")) { console.error("作らない時は --reason= が要る"); process.exitCode = 1; }
  else if (st === "作った" && !arg("where")) { console.error("作った時は --where= が要る（スイッチがあれば --switch=）"); process.exitCode = 1; }
  else {
    cache[hit[0]] = { state: st, ...(arg("where") ? { where: arg("where") } : {}), ...(arg("switch") ? { switchName: arg("switch") } : {}), ...(arg("reason") ? { reason: arg("reason") } : {}), ...(arg("note") ? { note: arg("note") } : {}), at: new Date().toISOString(), by: arg("by", "統括役"), ledgerId: arg("ledger") ? Number(arg("ledger")) : null };
    writeFileSync(decidedFile, JSON.stringify(cache, null, 1));
    console.log(`決めた: ${hit[0]} → ${st}`);
  }
} else {
  const open = openCandidates(all, decided);
  const waiting = waitingOwner(decided, all);
  const { seen, fresh } = seenUpdate(rd<Record<string, string>>(seenFile) ?? {}, open, day);
  const doneN = Object.values(decided).filter((d) => ["作った", "作らない"].includes(stateOf(d))).length;
  const morning = mechMorningLine(open, doneN, waiting, fresh);
  console.log(`新しい仕組みの候補（元から ${all.length}・未定 ${open.length}・竹内さん待ち ${waiting.length}・作った／作らない ${doneN}${scout ? "" : "・外の調べの md はまだ無い"}）`);
  for (const c of open.slice(0, 15)) console.log(`- ${mechLine(c)}${seen[c.key] === day ? "（今日初めて）" : ""}`);
  if (flag("table")) { console.log("\n扱いの表:"); for (const [k, d] of Object.entries(decided)) console.log(`- ${decisionLine(d.what ?? all.find((c) => c.key === k)?.what ?? k, d)}`); }
  console.log(morning);
  if (flag("write")) {
    writeFileSync(seenFile, JSON.stringify(seen));
    writeFileSync(join(Cdir, "mechanism-candidates.json"), JSON.stringify({ at: new Date().toISOString(), open: open.slice(0, 50).map((c) => ({ ...c, line: mechLine(c), firstSeen: seen[c.key] })), waiting, doneN, table: Object.entries(decided).map(([k, d]) => ({ key: k, line: decisionLine(d.what ?? all.find((c) => c.key === k)?.what ?? k, d) })), morning }, null, 1));
    console.log(`書いた: ${join(Cdir, "mechanism-candidates.json")}`);
  }
}
