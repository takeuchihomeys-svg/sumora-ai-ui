// scripts/appeal-move-gap.ts — #2076 訴求の段×竹内さん本人のその番の一手の食い違いを作戦の表の葉ごとに数えて1行（LLM 0・DB 0・本番に書かない・本文は出さない）
//
// 2026-12-31 作業員W2（台帳 #2076・統括役 12/31 01:4x「書面4点のその順で作ってください」）。数え方は scripts/lib/appeal-move-gap.ts（純関数）、
//   問題集の読みと訴求の段の回し直しは scripts/lib/appeal-move-gap-input.ts（試験 scripts/lib/__tests__/appeal-move-gap.test.ts）。
// 使い方（npx tsx の後ろ・env は要らない）:
//   scripts/appeal-move-gap.ts [--problems=<道>] [--spec=<道>] [--dry]
//     問題集（既定 scripts/brain-exam/problems.json＝係の作業ツリーの物）を1問ずつ流して読む（50MB を一度に持たない）。spec は作戦の欄（葉・nextMoves）だけ使う。
//     晩の1行を出し、<exam-cache>/appeal-move-gap/summary.json と <JST の日>.json に葉ごとの内訳（問題の番号と数だけ）を書く。--dry は書かない。
//   回す所: 晩の初めの費用0の仕事（scripts/lib/exam-night-jobs.ts の nightZeroCostSteps・exam-problem-fields の後）。
//   分かれ道: 問題集が無い作業ツリーは何もしない（終わりの番号 0）／spec が無い・配列でない時は数えない（1）／1問の回し直しが投げた時はその問題だけ数えずに数を添える。
//   段の読み: コードの既定と env だけ（off と on は APPEAL_POSITIVE_VIEWING_OPTIONAL の env だけ違う）。段の表（rollout_overrides）を読む部品を読み込まない＝DB 0（下の cacheRootOf）。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { appealMoveGapAggOf, appealMoveGapLineOf, type GapRow } from "./lib/appeal-move-gap";
import { appealViewsOf, jsonArrayItems, type ProblemLike } from "./lib/appeal-move-gap-input";

/** 係の置き場（scripts/lib/llm-cassette.ts の examCacheRoot と同じ答え・試験で同じか見る）。
 *  llm-cassette を import しない訳（12/31 に読み込みを数えて分かった）: llm-cassette は switch-stage を読み込み、switch-stage は段の口（globalThis.__switchStagedOn）を置く。
 *  置かれると訴求の段の読み（appeal-timing の stagedOnGlobal）が入れ物の外の段の読みになり、1回目で段の表を裏で読みに行く（係の晩は --env-file＝DB を読む）。
 *  読み終わった後は表の段が env より先に効きうる＝同じ晩の中で off と on の答えが途中から変わる。この数えは表を読む部品を読み込まない（試験で import をたどって止める） */
export function cacheRootOf(env: Record<string, string | undefined> = process.env): string {
  const e = String(env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}

const args = process.argv.slice(2);
const arg = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const dry = args.includes("--dry");
const problemsPath = arg("problems") ?? join("scripts", "brain-exam", "problems.json");
const specPath = arg("spec") ?? join("scripts", "brain-exam", "spec.json");

type SpecFields = { leaf: string | null; hole: string | null; moves: string[] };
/** spec の作戦の欄（葉・穴・nextMoves）だけ。欄が無い問題（従業員の番・表に当たらない番）は入れない */
export function specFieldsOf(spec: ReadonlyArray<Record<string, unknown>>): Map<string, SpecFields> {
  const m = new Map<string, SpecFields>();
  for (const s of spec) {
    const st = s.strategy as { leaf?: unknown; hole?: unknown } | null | undefined;
    if (typeof s.id !== "string" || !st || typeof st !== "object" || !Array.isArray(s.nextMoves)) continue;
    m.set(s.id, {
      leaf: typeof st.leaf === "string" ? st.leaf : null,
      hole: typeof st.hole === "string" ? st.hole : null,
      moves: (s.nextMoves as unknown[]).filter((x): x is string => typeof x === "string"),
    });
  }
  return m;
}

async function main() {
  if (!existsSync(problemsPath)) { console.log(`訴求の段×竹内さんの一手（#2076）: 問題集が無い（${basename(problemsPath)}）＝数える物なし`); return; }
  if (!existsSync(specPath)) { console.error(`訴求の段×竹内さんの一手（#2076）: spec.json が無い＝数えない`); process.exitCode = 1; return; }
  const rawSpec = JSON.parse(readFileSync(specPath, "utf8")) as unknown;
  if (!Array.isArray(rawSpec)) { console.error(`訴求の段×竹内さんの一手（#2076）: spec.json が配列でない＝数えない`); process.exitCode = 1; return; }
  const fields = specFieldsOf(rawSpec as Array<Record<string, unknown>>);
  const rows: GapRow[] = [];
  const seen = new Set<string>();
  const threw: string[] = [];
  for await (const item of jsonArrayItems(problemsPath)) {
    const p = item as ProblemLike;
    const id = typeof p?.id === "string" ? p.id : null;
    const f = id ? fields.get(id) : undefined;
    if (!id || !f || seen.has(id)) continue;
    seen.add(id);
    try {
      const v = appealViewsOf(p);
      rows.push({ id, leaf: f.leaf, hole: f.hole, moves: f.moves, off: v.off, on: v.on });
    } catch {
      threw.push(id);
    }
  }
  const agg = appealMoveGapAggOf(rows);
  const notInProblems = fields.size - seen.size;
  const line = appealMoveGapLineOf(agg, { notInProblems, withFields: fields.size });
  console.log(line + (threw.length ? `｜回し直しが投げた ${threw.length}（${threw.slice(0, 5).join(",")}）` : ""));
  if (dry) return;
  const now = Date.now();
  const day = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
  const dir = join(cacheRootOf(), "appeal-move-gap");
  mkdirSync(dir, { recursive: true });
  const out = { at: new Date(now).toISOString(), day, problemsFile: basename(problemsPath), withFields: fields.size, notInProblems, threw, line, agg };
  writeFileSync(join(dir, `${day}.json`), JSON.stringify(out, null, 1));
  writeFileSync(join(dir, "summary.json"), JSON.stringify(out, null, 1));
}

if (require.main === module) main().catch((e) => { console.error(`訴求の段×竹内さんの一手（#2076）: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
