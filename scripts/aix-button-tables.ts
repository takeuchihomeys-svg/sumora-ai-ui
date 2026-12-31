// scripts/aix-button-tables.ts — 台帳 #688 a: 竹内さんの全部の記録から、AIX のボタンごとの7つの表と「返信か AIX か」の道の境目の表を作り直し、
//   辞書・一覧に書いてある事との食い違いを点検する（LLM 0・DB 0・本文なし・会話は頭8字）
//
// 2026-12-25 作業員W1（統括役 12/25 19:2x「6つの表を毎晩作り直す台本と、辞書の前提が表と食い違ったら止まる試験を作ってよい（昼は LLM 0・DB 0）」・19:31 の2つの足し。
//   理解の書面・線・点検の種類は scripts/lib/aix-button-tables.ts の頭）
//   読む物: <dir>/turns.jsonl・<dir>/turn-outcomes.jsonl（W2 の全部の記録・既定 <exam-cache>/full-record）
//          #1736 のピッカー: --pickers=<file> ／無ければ <dir>/turn-pickers.jsonl ／無ければ <exam-cache>/full-record-pin/*/turn-pickers.jsonl の新しい物
//          （会話＋番＋時刻＋手が同じ番だけつなぐ＝写しの版が違っても取り違えない）
//          ブレインの一覧の塊を作る env: <exam-cache>/exam-queue/prod-env.json があればその写し（本番と同じスイッチ）・無ければこの手元の env。
//          値は出さない（塊は線が出るかの includes にだけ使い、表示しない）。段の表（rollout_overrides）は読まない（DB 0）
//   書く物: <exam-cache>/aix-button-tables/tables-<JST 日>.json と latest.json（版・作った時刻・元の指紋・表・点検）。--out=<dir> で置き場を変える。--no-write で書かない
//   --check: 止まる食い違いが1つでもあれば終わりの番号 3（辞書のスイッチを on にする前の門。夜の鎖では付けずに数だけ出す）
//   DB 0 の守り: app の部品（switch-stage）は読み込んだ時と段を引く時に rollout_overrides を読みに行くことがある（process.env に鍵がある時だけ）
//     →鍵の2つを消し ROLLOUT_STALE_OK を off にしてから、部品を動的に読む（--env-file を付けて回されても DB に行かない）
//   実行: npx tsx scripts/aix-button-tables.ts [--dir=] [--pickers=] [--check] [--route-cap=60] [--no-write]
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import type { FrOut, FrPick, FrTurn } from "./lib/aix-button-tables";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した・W2 turn-pickers.ts と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);
const fp = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex").slice(0, 12);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");

/** ピッカーの写し: 明示 → 同じ置き場 → 固定の写しの新しい物（無ければ null） */
export function pickersFileOf(root: string, dir: string, explicit: string): string | null {
  if (explicit) return existsSync(explicit) ? explicit : null;
  const same = join(dir, "turn-pickers.jsonl");
  if (existsSync(same)) return same;
  const pinRoot = join(root, "full-record-pin");
  if (!existsSync(pinRoot)) return null;
  const cands = readdirSync(pinRoot).map((d) => join(pinRoot, d, "turn-pickers.jsonl")).filter((f) => existsSync(f));
  cands.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return cands[0] ?? null;
}

/** DB 0 の守り（部品を読む前に呼ぶ）: 表の読みの鍵を消し、先読みを止める */
export function cutDbEnv(env: Record<string, string | undefined> = process.env): void {
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.NEXT_PUBLIC_SUPABASE_URL;
  env.ROLLOUT_STALE_OK = "off";
}

async function main(): Promise<void> {
  cutDbEnv();
  const { AIX_BUTTON_LABELS } = await import("../app/lib/aix-taxonomy");
  const { aixDictCard } = await import("../app/lib/aix-dict-card");
  const { TABLES_VERSION, buildTables, conflictLine, defaultConflictRefs, tableConflicts, tablesLines } = await import("./lib/aix-button-tables");
  const root = cacheRoot();
  const dir = arg("dir") || join(root, "full-record");
  const turnsF = join(dir, "turns.jsonl"), outsF = join(dir, "turn-outcomes.jsonl");
  for (const f of [turnsF, outsF]) if (!existsSync(f)) { console.error(`止めた: 全部の記録が無い（${f}）＝W2 の full-record-turns を先に`); process.exit(1); }
  const pickF = pickersFileOf(root, dir, arg("pickers"));
  const turns = readJsonl<FrTurn>(turnsF), outs = readJsonl<FrOut>(outsF), picks = pickF ? readJsonl<FrPick>(pickF) : null;
  const summaryF = join(dir, "summary.json");
  const tableAt = existsSync(summaryF) ? String((JSON.parse(readFileSync(summaryF, "utf8")) as { at?: string }).at ?? "") : "";
  const envF = join(root, "exam-queue", "prod-env.json");
  const env: Record<string, string | undefined> = existsSync(envF) ? (JSON.parse(readFileSync(envF, "utf8")) as Record<string, string>) : { ...process.env };
  cutDbEnv(env); // 塊に渡す写しからも表の読みの鍵を消す（段は env だけで決まる＝本番の rollout_overrides は効かない・知らせるだけの点検にだけ使う）
  const built = buildTables(turns, outs, picks);
  const conflicts = tableConflicts(built, defaultConflictRefs(env));
  const labels = AIX_BUTTON_LABELS as Record<string, string>;
  const premiseOf = (k: string) => { const p = aixDictCard(k)?.premise ?? ""; return p.trim() ? p : null; };
  const now = Date.now();
  console.log(`# #688 a AIX のボタンごとの7つの表と道の境目（版 ${TABLES_VERSION}・LLM 0・DB 0・本文なし）表 ${tableAt || "-"}・塊の env ${existsSync(envF) ? "本番の写し" : "この手元"}`);
  for (const l of tablesLines(built, conflicts, { labels, premiseOf, routeCap: Number(arg("route-cap", "60")) || 60 })) console.log(l);
  if (!has("no-write")) {
    const out = arg("out") || join(root, "aix-button-tables");
    mkdirSync(out, { recursive: true });
    const doc = {
      v: TABLES_VERSION, at: new Date(now).toISOString(), tableAt,
      src: { dir, turns: fp(turnsF), outcomes: fp(outsF), pickers: pickF ? { file: pickF, fp: fp(pickF) } : null, env: existsSync(envF) ? "prod-env" : "local" },
      totals: { turns: built.turns, aixTurns: built.aixTurns, replyTurns: built.replyTurns, picks: built.picks },
      line: conflictLine(conflicts), conflicts, route: built.route, buttons: built.buttons,
    };
    const f1 = join(out, `tables-${jstDay(now)}.json`);
    writeFileSync(f1, JSON.stringify(doc, null, 1));
    writeFileSync(join(out, "latest.json"), JSON.stringify(doc, null, 1));
    console.log(`書いた: ${f1}・latest.json`);
  }
  if (has("check") && conflicts.some((c) => c.stop)) process.exitCode = 3;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/aix-button-tables.ts")) main().catch((e) => { console.error(`止めた: ${String((e as Error)?.message ?? e)}`); process.exitCode = 1; });
