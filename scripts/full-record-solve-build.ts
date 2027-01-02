// scripts/full-record-solve-build.ts — 全部の記録の物差しの夜の回の1つ目の手「作る」（台帳 #1835 ①・#1682 ②・KB 2c377b1d）
//   今夜の番の表（<exam-cache>/full-record-solve/plan-<晩>.json・full-record-solve.ts --plan --write）→ 問題の置き場 problems-<晩>.json と番の表 run-<晩>.json。
//   DB を読む（会話の id・お客様の最後の通の時刻・問題の材料＝brain-exam-add.buildProblem の申込の門・申込の書類の手前で切る・伏せる）・LLM 0・埋め込み 0。
//   spec.json と problems.json は書かない（試験の問題集に足さない＝物差しの問題だけ）。伏せた後に個人の値が残る問題は書かない（realmiss と同じ problemPiiLeft）。
//   昼（JST 9〜22時）は --sample=N（5まで）の試しだけ（営業時間に重い読みをしない）・夜は全部。
//   形と前提は scripts/lib/full-record-solve-night.ts の頭の注（作る → 解く（係の順番待ち・統括役の OK の晩から）→ 行にする --collect）
//   送り先（統括役 12/26 21:5x の B・理解の書面は scripts/lib/full-record-solve.ts の「送り先」の注）:
//     --provider=deepseek（既定・今まで通り）｜openai（置き場 full-record-solve-openai・印 frs-oa-<晩>・env はブレインも書き手も OpenAI・回の頭の余りの関所 EXAM_PROVIDER_AUTO=on）。
//     OpenAI の時は積む1行を出す前に今夜の OpenAI の余りの関所（exam-openai-spare・DB の読みだけ・LLM 0）で確かめ、断られたら1行を出さない（積まずに報告）。
//     比べの回: --provider=openai --copy-from=deepseek --part=pair ＝ DeepSeek のその晩の番の表と問題をそのまま写す（同じ問題・DB を読まない）＝同じ番を2つの送り先で並べる
//   2026-12-30 作業員W2（#1835 (i)・統括役 12/30 01時台）: 作った問題（写す問題も）のうち、ブレインと書き手に渡る材料が審査の事情の網に当たる物は送り先によらず外し、
//     「作れなかった」に訳「審査の事情（どこ・区分）」で数える（scripts/lib/full-record-solve-screen.ts の書面・#2097 の答えまで両方の回で外す）
//   2026-12-31 作業員W2（#2097・竹内さんの答え 2415b490）: 答えが出た＝回全体が OpenAI の回（--provider=openai）は作る所で外さない（出口が本番と同じ OpenAI のモデルへ回す）。
//     DeepSeek の回は今まで通り外す・写す比べの回（--copy-from）は写す元によらず外す（scripts/lib/full-record-solve-screen.ts の 12/31 の注）
// 実行:
//   npx tsx --env-file=.env.local scripts/full-record-solve-build.ts [--night=YYYY-MM-DD] [--sample=3] [--write] [--cost-dir=<brain-exam の results>] [--provider=openai] [--copy-from=deepseek --part=pair [--copy-part=<元の回の分け>]] [--cap-usd=4]
//   （--write で置き場と番の表を書く・無ければ数えるだけ。最後に出る係の順番待ちの1行は人が積む＝この台本は積まない・LLM を呼ばない。--cap-usd は出す1行の上限を書き換える）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { convIndexOf } from "./lib/turn-table-gaps";
import { tallyReasons } from "./lib/realmiss-table";
import {
  FULL_RECORD_SOLVE_VERSION, SOLVE_DIR, SOLVE_PROVIDER_NOTE, costPerTurnOf, examCostSamplesOf, readSolveRows, solveCostPickOf, solveNightEnvOf, solveNightGuardOf, solvePlanFileOf, solveProviderOf,
  upcomingNightKeyOf, type SolvePlan, SOLVE_ID_MAX, readSolveTonightRuns, solveIdOffsetOf, solvePartClashOf,
} from "./lib/full-record-solve";
import {
  SOLVE_BUILD_SAMPLE_MAX, solveRecutOf, solveRecutOn, type SolveRecut, parseSolveRun, solveLabelOf, solvePartOf, solveProblemIdOf, solveProblemsFileOf, solveQueueCmdOf, solveRunCostOf, solveRunFileOf, solveAddFileOf, solveCarryEnvOf, solveRunItemOf, solveSpecOf, solveSpecProblemOf,
  type SolveRun, type SolveRunItem,
} from "./lib/full-record-solve-night";
import { solveScreenFilterOf, solveScreenLineOf, solveScreeningSkipOf, type SolveScreenIn } from "./lib/full-record-solve-screen";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();

/** その番のお客様の最後の通の時刻（竹内さんの最初の送信より前・時刻だけ読む＝exam-pick-turns と同じ読み） */
async function custAtRead(sb: SupabaseClient, fullConv: string, sendAt: string): Promise<string | null> {
  const { data, error } = await sb.from("messages").select("created_at").eq("conversation_id", fullConv).eq("sender", "customer")
    .lt("created_at", new Date(Date.parse(sendAt)).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle(); // 一番新しい1通だけ（切り捨ての読みではない）
  if (error) throw new Error(`messages: ${error.message}`);
  return (data as { created_at: string } | null)?.created_at ?? null;
}

/** 2027-01-02 作業員W2（#2254・竹内さんの決め 67e3adcf）: お客様の最後の通と竹内さんの送信の間の通（送信者と時刻だけ・本文は読まない）→ 切り直しの案 */
async function recutRead(sb: SupabaseClient, fullConv: string, custAt: string, sendAt: string): Promise<SolveRecut | null> {
  // 間の通は全部読む（切り捨てると「こちらの最後の通」が前にずれる）・並びは時刻と id で決める（頁の境でずれない）
  const before = new Date(Date.parse(sendAt)).toISOString();
  const rows = await fetchAllRows<{ sender: string | null; created_at: string; staff_writer?: string | null }>((a, b) => sb.from("messages").select("sender, created_at, staff_writer")
    .eq("conversation_id", fullConv).gt("created_at", custAt).lt("created_at", before).order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b), { label: "messages（切り直し）" });
  return solveRecutOf(custAt, sendAt, rows);
}

/**
 * OpenAI の回だけ: 今夜の OpenAI の余りの関所（brain-exam の回の頭と同じ planExamProvider・名指しの OpenAI の回）で、積む前に通るかを見る。
 *   通る＝関所が数えた（昼・枠が分からない等で数えていないは通らない）・見込みが今夜の残りの内・使い方の表の版が決まる。DB は余りの読みだけ・LLM 0
 *   2026-12-29 作業員W2（#1680 決め A）: capUsd＝積む1行の --cap-usd（係が EXAM_MAX_USD で回に渡す）＝回の頭と同じく見込みと回の上限の小さい方で数える
 */
async function openaiSpareCheck(sb: SupabaseClient, reps: number, draftReps: number, capUsd: number): Promise<{ ok: boolean; line: string }> {
  const sp = await import("./lib/exam-openai-spare");
  const { loadExamSpareFacts } = await import("./lib/exam-openai-spare-read");
  const { examProfileVersions } = await import("../app/lib/provider-profile");
  const env = { ...process.env, ...solveNightEnvOf("openai") };
  const f = await loadExamSpareFacts(sb as never, env, Date.now());
  const d = sp.decideExamSpare(f, env);
  const pv = examProfileVersions(env);
  const plan = sp.planExamProvider({
    mode: "on", manual: { brain: true, writer: true }, gate: { hold: d.hold, why: d.why, nightLeftUsd: d.nightLeftUsd, perCallUsd: d.perCallUsd, skipped: !!f.skipped, extraLeftUsd: d.extraLeftUsd },
    reps, draftReps, partner: "none", partnerRoles: null, resume: null, profileOk: { brain: !!pv.brain, writer: !!pv.writer }, skip: null, capUsd,
  });
  const why = f.skipped ? `関所が数えていない（${f.skipped}）` : !pv.brain || !pv.writer ? "使い方の表の版が決まらない係がある（provider-profile）" : plan.action !== "keep" ? plan.why : null;
  return { ok: !why, line: `${plan.line}｜今夜の残り $${d.nightLeftUsd.toFixed(2)}${d.extraLeftUsd > 0 ? `（うち竹内さんの足し 07d4d82a $${d.extraLeftUsd.toFixed(2)}）` : ""}・1回 $${d.perCallUsd.toFixed(3)}（${d.perCallFrom}）${why ? `→ 積まない（${why}）` : "→ 通る"}` };
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const now = Date.now();
  const night = arg("night") || upcomingNightKeyOf(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) throw new Error(`--night は YYYY-MM-DD（${night}）`);
  const provider = solveProviderOf(arg("provider"));
  if (!provider) throw new Error(`--provider は deepseek か openai（${arg("provider")}）`);
  const pt = solvePartOf(arg("part"));
  if (pt.why) throw new Error(pt.why);
  const part = pt.part;
  const copyFromRaw = arg("copy-from");
  const copyFrom = copyFromRaw ? solveProviderOf(copyFromRaw) : null;
  if (copyFromRaw && !copyFrom) throw new Error(`--copy-from は deepseek か openai（${copyFromRaw}）`);
  if (copyFrom && (copyFrom === provider || !part)) throw new Error("--copy-from は別の送り先から・--part=<名>（比べの回）と一緒に（本の回の置き場を上書きしない）");
  // 2027-01-01 統括役（台帳 #2247・竹内さん 23時台「DeepSeek も使って連動してできるだけ費用を抑え質も高める」）: 写す元を本の回でなく元の送り先の回の分け（--copy-part=<名>・例 both1）にもできる＝同じ問題を OpenAI と DeepSeek で並べる
  const cp = solvePartOf(arg("copy-part"));
  if (cp.why) throw new Error(`--copy-part: ${cp.why}`);
  const copyPart = cp.part;
  if (copyPart && !copyFrom) throw new Error("--copy-part は --copy-from と一緒に（写す元の回の分け）");
  // 2026-12-26 作業員W2（統括役 23:00・竹内さんの許し 07d4d82a）: --part だけ（--copy-from なし）＝本の回の続き。--plan --part=<名> の番の表から作る
  //   （本の回の置き場 run-<晩>.json・problems-<晩>.json は書かない＝積んだ本の回の問題を書き換えない）。同じ名の表が別の種類（写した比べの回）なら上書きしない
  const tonightRuns = readSolveTonightRuns(examCacheRoot(), night, provider);
  const clash = solvePartClashOf(tonightRuns, part, !!copyFrom);
  if (clash) throw new Error(`${clash}（${solveRunFileOf(examCacheRoot(), night, provider, part)}）`);
  const capArg = arg("cap-usd");
  const capOverride = capArg ? Number(capArg) : null;
  if (capOverride != null && !(Number.isFinite(capOverride) && capOverride > 0 && capOverride <= 10)) throw new Error(`--cap-usd は 0 より大きく 10 まで（${capArg}）`);
  const sampleRaw = arg("sample");
  const sample = sampleRaw ? Number(sampleRaw) : null;
  if (sample != null && (!Number.isInteger(sample) || sample < 1)) throw new Error(`--sample は 1 以上の整数（${sampleRaw}）`);
  const h = jstHour(now);
  if (h >= 9 && h < 22 && (sample == null || sample > SOLVE_BUILD_SAMPLE_MAX)) throw new Error(`昼（JST 9〜22時）は --sample=${SOLVE_BUILD_SAMPLE_MAX} までの試しだけ（営業時間に重い読みをしない・今 ${h}時）`);
  const guard = solveNightGuardOf({ ...process.env, ...solveNightEnvOf(provider) }, provider);
  const root = examCacheRoot();

  const sb = createClient(url, key, { auth: { persistSession: false } });
  let problems: unknown[] = [], items: SolveRunItem[] = [];
  const skipped: string[] = [];
  let ref = "", picksN = 0, copiedFrom: SolveRun["copiedFrom"] = null;
  // 審査の事情の網の口（作る所の口＝決まった文を外した後・本番の網そのもの）。両方の道で同じ口
  const { screeningSignalOfMaterial } = await import("../app/lib/screening-static-texts");
  if (copyFrom) {
    // 比べの回: 別の送り先のその晩の本の回の番の表と問題を、そのまま写す（同じ問題＝比べが公平・DB を読まない）
    const srcRunFile = solveRunFileOf(root, night, copyFrom, copyPart);
    if (!existsSync(srcRunFile)) throw new Error(`写す元の番の表が無い（${srcRunFile}）`);
    const src = parseSolveRun(JSON.parse(readFileSync(srcRunFile, "utf8")));
    if (!src.run) throw new Error(`写す元の番の表: ${src.why}（${srcRunFile}）`);
    if (!existsSync(src.run.problemsFile)) throw new Error(`写す元の問題の置き場が無い（${src.run.problemsFile}）`);
    const ids = new Set(src.run.items.map((x) => x.id));
    const srcProblems = (JSON.parse(readFileSync(src.run.problemsFile, "utf8")) as Array<{ id?: unknown }>).filter((p) => ids.has(String(p?.id ?? "")));
    if (srcProblems.length !== ids.size) throw new Error(`写す元の問題の数が番の表と合わない（問題 ${srcProblems.length}・番 ${ids.size}）`);
    const pick = sample != null ? new Set(src.run.items.slice(0, sample).map((x) => x.id)) : ids;
    problems = srcProblems.filter((p) => pick.has(String(p.id)));
    items = src.run.items.filter((x) => pick.has(x.id));
    // 写す元が外しの前に作った晩でも、審査の事情の網に当たる問題は写さない（番の表の行も同じ id で外す）
    const sf = solveScreenFilterOf(problems as SolveScreenIn[], items, screeningSignalOfMaterial);
    problems = sf.problems; items = sf.items; skipped.push(...sf.skipped);
    ref = src.run.ref; picksN = src.run.picks; copiedFrom = { provider: copyFrom, label: src.run.label };
  } else {
    const pf = solvePlanFileOf(root, night, provider, part);
    if (!existsSync(pf)) throw new Error(`今夜の番の表が無い（${pf}）。先に npx tsx scripts/full-record-solve.ts --plan --night=${night}${provider === "openai" ? " --provider=openai" : ""}${part ? ` --part=${part}` : ""} --write`);
    const plan = JSON.parse(readFileSync(pf, "utf8")) as SolvePlan & { provider?: string };
    if (plan.night !== night || !Array.isArray(plan.picks)) throw new Error(`番の表の晩が違う・番が無い（${pf}）`);
    if ((plan.provider === "openai" ? "openai" : "deepseek") !== provider) throw new Error(`番の表の送り先（${plan.provider ?? "deepseek"}）と --provider（${provider}）が違う（${pf}）`);
    const picks = sample != null ? plan.picks.slice(0, sample) : plan.picks;
    ref = plan.ref; picksN = plan.picks.length;
    // 問題の id は今夜のほかの表（同じ置き場のほかの part・もう片方の送り先の表）の一番大きい番号の後ろから（2026-12-27 #1698 ③: 本の回も同じ晩の別の番と同じ id にしない）
    const otherRuns = readSolveTonightRuns(root, night, provider === "openai" ? "deepseek" : "openai");
    const idOffset = solveIdOffsetOf(tonightRuns, part, otherRuns);
    if (idOffset + plan.picks.length > SOLVE_ID_MAX) throw new Error(`問題の id が3桁に収まらない（始まり ${idOffset}＋番 ${plan.picks.length} > ${SOLVE_ID_MAX}）`);
    if (idOffset) console.log(`  ${part ? `回の分け ${part}（本の回の続き）` : "本の回"}: 問題の id は fr-…-${String(idOffset + 1).padStart(3, "0")} から（今夜のほかの表${otherRuns.length ? `・もう片方の送り先の表 ${otherRuns.length}` : ""}の一番大きい番号 ${idOffset} の後ろ）`);
    const convIds = await fetchAllRows<{ id: string }>((a, b) => sb.from("conversations").select("id").order("id").range(a, b), { label: "conversations" });
    const convIdx = convIndexOf(convIds.map((r) => r.id));
    const { buildProblem } = await import("./brain-exam-add"); // 台本の入口（require.main）は走らない＝問題を作る部品だけ
    const { problemPiiLeft } = await import("./lib/realmiss-table");
    for (let i = 0; i < picks.length; i++) {
      const p = picks[i];
      const full = convIdx.get(String(p.conv).slice(0, 8).toLowerCase());
      if (!full) { skipped.push("会話の id が決まらない"); continue; }
      const custAt = await custAtRead(sb, full, p.at);
      if (!custAt) { skipped.push("お客様の通が読めない"); continue; }
      const custIso = new Date(Date.parse(custAt)).toISOString();
      const rc = solveRecutOn() ? await recutRead(sb, full, custIso, p.at) : null; // #2254: 追客・ほかの人が先に返した番は、正解の直前のこちらの通の後で切り直す
      const s = solveSpecOf(p, { fullConv: full, custAt: rc?.at ?? custIso, afterOurs: rc?.afterOurs });
      const bad = solveSpecProblemOf(s, p.at);
      if (bad) { skipped.push(bad); continue; }
      const id = solveProblemIdOf(night, idOffset + plan.picks.indexOf(p));
      const b = await buildProblem({ ...s, id } as never, { goldAt: p.at }); // 2027-01-02 W2（#2254）: 正解＝竹内さんの番の送信の時刻（ずれの関所・既定 off＝何もしない）
      if (typeof b === "string") { skipped.push(b.startsWith("申込の門") ? "申込の門" : b.slice(0, 24)); continue; }
      const screen = provider === "openai" ? null : solveScreeningSkipOf(b as SolveScreenIn, screeningSignalOfMaterial); // 審査の事情の材料（伏せた後）＝DeepSeek の回だけ外す（回全体が OpenAI の回は竹内さんの答え 2415b490 で外さない・#2097）・DB を読む前に
      if (screen) { skipped.push(screen); continue; }
      const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", full).maybeSingle(); // 伏せの確かめだけ（出さない）
      const raw = String((conv as { customer_name?: string | null } | null)?.customer_name ?? "");
      if (problemPiiLeft(b as never, [raw, ...raw.split(/[\s　]+/)])) { skipped.push("伏せた後に個人の値が残る"); continue; }
      problems.push(b);
      items.push(solveRunItemOf(id, p, custIso, rc));
    }
  }

  const costDir = arg("cost-dir") || join(process.cwd(), "scripts", "brain-exam", "results");
  const brainCost = solveCostPickOf(readSolveRows(root, provider).rows, costPerTurnOf(examCostSamplesOf(costDir, { take: 40 }), { provider })); // 行が少なくても過去の試験の実額が無ければ行（2027-01-02 作業員W2・KB 84c4a643）
  const est = solveRunCostOf(items, brainCost);
  const fwd = (p: string) => p.replace(/\\/g, "/"); // 係の --cmd に入れる道は / で（引用符の中の \ の読み違いを作らない）
  const problemsFile = fwd(solveProblemsFileOf(root, night, provider, part));
  const run: SolveRun = {
    v: FULL_RECORD_SOLVE_VERSION, night, ref, label: solveLabelOf(night, provider, part), problemsFile, at: new Date(now).toISOString(), picks: picksN, sample,
    items, skipped: Object.fromEntries(tallyReasons(skipped)), provider, part, copiedFrom,
  };
  const count = (xs: ReadonlyArray<string>) => tallyReasons(xs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  const drafts = items.filter((x) => x.draft).length;
  console.log(`全部の記録の物差し 夜の回 ① 作る（#1835 ①・#1682 ②・LLM 0）: 晩 ${night}・版 ${ref}・送り先 ${SOLVE_PROVIDER_NOTE[provider]}${part ? `・回の分け ${part}` : ""}${copiedFrom ? `（${SOLVE_PROVIDER_NOTE[copiedFrom.provider]} の ${copiedFrom.label} の番と問題をそのまま写す）` : ""}・今夜の番 ${picksN}${sample != null ? `（試し ${items.length}）` : ""}`);
  console.log(`  作れた問題 ${items.length}（竹内さんが返信した番＝文を比べる ${drafts}・AIX の番 ${items.length - drafts}・取っておいた組 ${items.filter((x) => x.group === "hold").length}）・作れなかった ${skipped.length}（${count(skipped)}）`);
  console.log(`  ${solveScreenLineOf(skipped, provider)}`);
  console.log(`  切り直した番（#2254・竹内さんの決め 67e3adcf・追客とほかの人の後は外さずこちらの通の後で）: 追客 ${items.filter((x) => x.recut === "followup").length}・ほかの人の後 ${items.filter((x) => x.recut === "after_other").length}${solveRecutOn() ? "" : "（EXAM_SOLVE_RECUT=off＝切り直さない）"}`);
  const capUsd = capOverride ?? est.capUsd ?? 0.5;
  console.log(`  費用の見込み（解く回）: ${est.usd == null ? `—（${SOLVE_PROVIDER_NOTE[provider]} のブレインの段の過去の実額が無い）` : `約 $${est.usd.toFixed(2)}（高め $${(est.hi ?? 0).toFixed(2)}）→ 係の上限の目安 ${est.capUsd}`}・ブレインの段 1番 ${brainCost.perTurn == null ? "—" : `$${brainCost.perTurn}`}（${brainCost.src}${brainCost.few ? ` の少ない行 ${brainCost.rows}本` : ""}）＋下書きの段は返信の番だけ｜出す1行の上限 --cap-usd=${capUsd}${capOverride != null ? "（--cap-usd で書き換え）" : ""}`);
  console.log(`  夜の回の守り（${SOLVE_PROVIDER_NOTE[provider]}）: ${guard.ok ? "OK" : `断る（${guard.why.join("／")}）`}`);
  let spareOk = true;
  if (provider === "openai" && items.length) {
    const sc = await openaiSpareCheck(sb, items.length, drafts, capUsd);
    spareOk = sc.ok;
    console.log(`  ${sc.line}`);
  }
  if (flag("write") && items.length) {
    mkdirSync(SOLVE_DIR(root, provider), { recursive: true });
    writeFileSync(problemsFile, JSON.stringify(problems, null, 1));
    writeFileSync(solveRunFileOf(root, night, provider, part), JSON.stringify(run, null, 1));
    console.log(`  書いた: ${problemsFile}（伏せた問題 ${items.length}）／${solveRunFileOf(root, night, provider, part)}（番の表・本文なし）`);
    if (!guard.ok || !spareOk) { console.log(`  積む1行は出さない（${!guard.ok ? "夜の回の守りが断る" : "OpenAI の余りの関所が通らない"}）＝積まずに報告`); process.exitCode = 3; return; }
    // 2027-01-01 統括役（#2247・KB 84c4a643）: 竹内さんの足しの env を1行に写す・--write の時は1行を置き場（add-<晩>[-<分け>].txt）にも残す
    const addLine = solveQueueCmdOf(run, { cwd: fwd(process.cwd()), capUsd, carryEnv: solveCarryEnvOf(process.env, provider) });
    console.log(`  解く（統括役の OK の晩に係へ積む・この台本は積まない）: ${addLine}`);
    if (flag("write")) { const af = solveAddFileOf(root, night, provider, part); writeFileSync(af, addLine + "\n"); console.log(`  積む1行を書いた: ${af}`); }
    console.log(`  行にする（解いた後・LLM 0）: npx tsx scripts/full-record-solve.ts --collect --night=${night}${provider === "openai" ? " --provider=openai" : ""}${part ? ` --part=${part}` : ""} --write → --summarize --write${provider === "openai" ? " --provider=openai" : ""}`);
  } else console.log(flag("write") ? "  作れた問題が0＝書かない" : "  （数えるだけ・書く時は --write）");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
