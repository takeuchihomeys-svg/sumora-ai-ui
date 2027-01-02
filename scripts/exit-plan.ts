// scripts/exit-plan.ts — 出口の計画: 作ったまま off の全部に「次の手」を1つずつ付け、今夜試す物を1本だけ on の組として係に積む（2027-01-02 統括役・台帳 #2253・KB 180ef0ef）
//   決まりは scripts/lib/exit-plan.ts（理解の書面もそこ）・組の作りは scripts/lib/one-only.ts・流すのは scripts/realmiss-table-run.ts --group=on --just=<SW>。
//   読む物: 今夜の main の組の控えと答え・候補の名簿・晩ごとの効き・1本だけの組の控え・台帳（off／試験中）・段の表・影の比べ。LLM 0。書くのは控え（exam-cache/exit-plan/<晩>.json）と、--write の時だけ quality_daily（exit_chain）。
//   実行（npx tsx --env-file=.env.local の後ろ）:
//     scripts/exit-plan.ts [--night=MMDD] [--root=<答えのある作業ツリー>] [--all]   見るだけ
//     scripts/exit-plan.ts --queue [--max=4]   今夜の main の組が終わっていれば、上から順に exam-conductor --add（人と同じ口・--force なし）で積む（晩の上限で断られたら止める）
//     scripts/exit-plan.ts --write   数を quality_daily に（朝の仕事）
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { applyPicks, pickFileOf, pickMode, type PickFile } from "./lib/exam-pick";
import { brainQdRowsOf, morningPickCheck, readPickFile } from "./lib/exam-pick-score"; // 2027-01-02 作業員W2（#2233）: 朝の答え合わせと quality_daily exit_chain:brain_*
import { qdWriteOk, upsertQdGroups, type QdWriteGroup } from "./lib/quality-daily-write";
import { coverQdRowsOf, latestCover } from "./lib/miss-cover-run"; // 2027-01-02 統括役（外れの問題集・KB b3532808）: 直った見込み・手が止まっている番・切れ目・聞く番
import { EXIT_CODES, EXIT_JA, EXIT_LIMITS, EXIT_PLAN_DIR, exitAddArgv, exitBaseRateOf, exitCapUsdOf, exitGatesOf, exitHistOf, exitMainLabelOf, exitNeverFiredOf, exitOffParents, exitOneOf, exitPlanLine, exitStackedOf, planExit, type ExitProblem, type ExitSwitch } from "./lib/exit-plan";
import { mergeOneResults, oneGroupsOf, oneLabelOf } from "./lib/one-only";
import { readOneResults, usableOneResults } from "./lib/one-only-files";
import { ownCodeChangedSince } from "./lib/switch-own-code";
import { nightFlakyOf } from "./lib/night-problem-marks";
import { loadOwnerPending, switchNamesOfCell } from "./lib/owner-pending";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { aggregateSwitchEffect, firedOf, switchMarkDefOf, type EffectRowLite } from "./lib/switch-effect";
import { groupRowsOf, nightKeyOfMs, readNightEffects } from "./lib/switch-effect-files";
import { tallyRows, type ExamRowLite, type SpecLite } from "./lib/realmiss-compare";
import type { CandRow } from "./lib/realmiss-candidates";
import { guardKindIndex, requiredGuardKinds, type GuardProblemLite } from "./lib/exam-guard-kinds";
import { ownerStandardIndex, ownerStandardOn } from "./lib/exam-owner-standard";
import { NET_STOPS_FILE, readNetStops } from "./lib/exam-net-gate";
import { addRefusalLineOf } from "./lib/realmiss-auto";
import { SWITCH_PREREQ } from "./lib/exam-env-check";
import { SWITCH_TARGET_MARK, targetMarkOf } from "./lib/exam-snapshot-need";
import { onSwitchesInDir, stagedAllNames } from "./lib/switch-mark-coverage";
import { readProdEnvCache } from "./lib/exam-prod-env";
import { loadShadowHitRows, shadowGateOf, stageUpHold } from "./lib/stage-up-candidates-load";
import { dutyGateDecision, dutyGateMode, DUTY_BASELINE_FILE, loadDutyBaseline, switchDutyOf } from "./lib/switch-duty-gate";
import { OWN_ROWS } from "../app/lib/conductor-ownership";
import { CONDUCTOR_DUTY } from "./lib/conductor-duty";
import { MARK_EXEMPT } from "./audit-switch-marks";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const ls = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
type MainNote = { label: string; ids: string[]; parts: Array<{ key: "m" | "a" | "g" | "x"; ids: string[]; draftIds: string[] }>; head: string; at: string; endedAt?: string; candidates: string; dropFp: string };
type Cand = { on: string[]; keepOff: string[]; rows: CandRow[]; day: string };
type Job = { label: string; env?: Record<string, string> | null };
type PlanFile = { v: 1; night: string; runs: Array<{ at: string; main: string; mainReady: boolean; line: string; queued: string[]; refused: Array<{ sw: string; why: string }>; slots: number; /** 試験のブレインの控えをどう使ったか（night＝控えの晩・null は控え無し） */ brain?: { night: string | null; used: string[]; aimed: string[]; note: string } }>; rows: unknown[] };

async function main(): Promise<void> {
  const t0 = Date.now(), lap = ((): ((s: string) => void) => { let p = t0; return (s) => { const n = Date.now(); if (flag("time")) console.log(`  [${n - p}ms] ${s}`); p = n; }; })(), cache = examCacheRoot(), root = arg("root", process.cwd()), Q = join(cache, "exam-queue");
  const nightKey = nightKeyOfMs(t0), mmdd = arg("night") || nightKey.slice(5).replace("-", ""), tonight = mmdd === nightKey.slice(5).replace("-", "");
  const RESULTS = join(root, "scripts", "brain-exam", "results");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } });

  // ─── 今夜の main の組（控え・候補・答え） ───
  const noteOf = (l: string) => readJson<MainNote>(join(RESULTS, `${l}.realmiss.json`));
  const mainLabel = exitMainLabelOf(mmdd, (l) => !!noteOf(l)?.endedAt) ?? `rt-main-${mmdd}`;
  const note = noteOf(mainLabel);
  const head = (() => { try { return execFileSync("git", ["-C", root, "rev-parse", "--short=9", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "?"; } })();
  const candFiles = ls(join(cache, "realmiss-candidates")).filter((f) => /^\d{8}\.json$/.test(f)).sort();
  const cand = readJson<Cand>(note?.candidates || join(cache, "realmiss-candidates", candFiles[candFiles.length - 1] ?? "none"));
  if (!cand) throw new Error("候補の名簿が読めない（realmiss-candidates/<日>.json）");
  const mainRows = (note ? groupRowsOf(RESULTS, mainLabel) : []) as unknown as ExamRowLite[];
  const mainWhy = !note ? `main の組 ${mainLabel} の控えが無い` : !note.endedAt ? `main の組 ${mainLabel} がまだ終わっていない` : !mainRows.length ? "main の答えの行が0" : note.head !== head ? `版が main の組と違う（main ${note.head}・今 ${head}）` : null;
  const mainReady = !mainWhy || (flag("any-head") && !!note?.endedAt && mainRows.length > 0);

  lap("main の組と候補");
  // ─── 問題（揺れ・参考・網・守りの種類） ───
  const problems = readJson<Array<{ id: string; sub?: string; type?: string } & Record<string, unknown>>>(join(root, "scripts", "brain-exam", "problems.json")) ?? [];
  const specs = new Map((readJson<SpecLite[]>(join(root, "scripts", "brain-exam", "spec.json")) ?? []).map((s) => [s.id, s]));
  const marks = nightFlakyOf({ root, cacheRoot: cache });
  const guards = guardKindIndex(problems as unknown as GuardProblemLite[]), required = requiredGuardKinds(guards);
  const owner = ownerStandardOn() ? ownerStandardIndex(readJson(join(root, "scripts", "brain-exam", "writer-labels.json")), problems) : null;
  const isRef = (id: string) => !!owner?.readable && owner.of(id) === "ref";
  const net = readNetStops(join(cache, NET_STOPS_FILE))?.byProblem ?? {};
  const tally = tallyRows(mainRows, specs), byId = new Map(problems.map((p) => [p.id, p]));
  const probs: ExitProblem[] = (note?.parts ?? []).flatMap((p) => p.ids.map((id) => {
    const t = tally.get(id), n = net[id], x = byId.get(id);
    return { id, scene: String(x?.sub ?? x?.type ?? "?"), part: p.key === "a" ? "added" as const : p.key === "g" ? "guard" as const : "miss" as const, mainPass: t && t.n ? t.pass * 2 > t.n : null, flaky: marks.isFlaky(id), ref: isRef(id),
      netStop: !!n && n.net > 0 && t0 - Date.parse(n.at) < 3 * 86_400_000 && !(t && t.n), draft: p.draftIds.includes(id), kinds: guards.byId[id] ?? [] };
  }));

  lap(`問題 ${probs.length}`);
  // ─── スイッチ（候補の名簿 ∪ 台帳の off・試験中） ───
  const [led, ovr, hits, pending] = await Promise.all([
    // 2027-01-02 統括役（supabase-limit-guard）: 1回 1,000行で黙って切れる読みを頁で（台帳の off は 385行・段の表は 447行＝増えると静かに抜ける）
    fetchAllRowsResult<{ id: number; switch_name: string; stage: string }>((a, b) => sb.from("work_items").select("id, switch_name, stage").in("stage", ["built_off", "testing", "passed"]).not("switch_name", "is", null).order("id").range(a, b), { label: "work_items" }),
    fetchAllRowsResult<{ switch_name: string; stage: string }>((a, b) => sb.from("rollout_overrides").select("switch_name, stage").order("switch_name").range(a, b), { label: "rollout_overrides" }), loadShadowHitRows(sb as never), loadOwnerPending(sb)]);
  if (led.error || ovr.error) throw new Error(`台帳か段の表が読めない（${led.error?.message ?? ovr.error?.message}）`);
  if (!pending) throw new Error("竹内さん待ちの問いが読めない＝積まない（答え待ちを越えて試さない）");
  lap("DB");
  const ledgerOf = new Map<string, number>();
  for (const r of (led.data ?? []) as Array<{ id: number; switch_name: string }>) for (const n of switchNamesOfCell(r.switch_name)) ledgerOf.set(n, Math.max(ledgerOf.get(n) ?? 0, r.id));
  const table = new Map(((ovr.data ?? []) as Array<{ switch_name: string; stage: string }>).map((r) => [r.switch_name, String(r.stage).trim().toLowerCase()]));
  const candRow = new Map(cand.rows.map((r) => [r.sw, r])), candOn = new Set(cand.on), mainOff = new Set([...cand.on, ...cand.keepOff]);
  const names = [...new Set([...cand.rows.map((r) => r.sw), ...ledgerOf.keys()])].sort();
  const prodEnv = readProdEnvCache(join(Q, "prod-env.json"))?.env ?? {}, defaultOn = new Set([...onSwitchesInDir("app/lib"), ...stagedAllNames(STAGED_SWITCHES)]);
  const prodOnWhy = (n: string): string | null => {
    if (table.has(n)) return table.get(n) === "all" ? "段の表 all" : null;
    const st = String(prodEnv[`${n}_STAGE`] ?? "").trim().toLowerCase(), v = String(prodEnv[n] ?? "").trim().toLowerCase();
    if (st) return st !== "off" ? `本番の組 ${n}_STAGE=${st}` : null;
    if (v) return v === "on" ? "本番の組で on" : null;
    return defaultOn.has(n) && !mainOff.has(n) ? "コードの既定で on" : null;
  };
  lap("本番の組と既定");
  const nights = readNightEffects(cache, t0), skip = (id: string) => marks.isFlaky(id) || isRef(id);
  const agg = aggregateSwitchEffect(nights, { flaky: marks.isFlaky, ref: isRef }), eff = new Map(agg.rows.map((r) => [r.sw, r]));
  const baseRate = exitBaseRateOf(nights, new Set(agg.nights.map((n) => n.on)), skip);
  lap("晩の効き");
  const known = new Set(STAGED_SWITCHES.map((s) => s.name));
  const ones = usableOneResults(readOneResults(cache, t0), (sw, from) => ownCodeChangedSince({ cwd: root, sw, from, known }));
  const oneGroups = new Map(oneGroupsOf(ones.use, { flaky: marks.isFlaky, ownerOf: (id) => owner?.of(id) ?? "none", kindsOf: (id) => guards.byId[id] ?? [] }).map((g) => [g.switch, g])), merged = mergeOneResults(ones.use);
  lap("1本だけの組の控え");
  const first = String(process.env.AUTO_STAGE_ON_FIRST ?? "pct:10").trim();
  const hold = stageUpHold(names.map((n) => ({ switch_name: n, stage: first }))), shadow = shadowGateOf([], hits, t0).blocks;
  lap(`段が効くか・影（${names.length}本）`);
  const dutyOpt = { targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT }, gateMode = dutyGateMode(), dutyBase = loadDutyBaseline(() => readFileSync(DUTY_BASELINE_FILE, "utf8"));
  const parents = new Set(Object.values(SWITCH_PREREQ).flatMap((p) => Object.keys(p.needs)));
  // 今夜もう試す物（作業員の組・この計画の前の回）: 列と済みの依頼（晩の鍵の前の日から後に作った物だけ読む）・名だけの確かめは結果と取り下げも
  const since = new Date(Date.parse(`${nightKey}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10), inQ = ls(Q), inDone = ls(join(Q, "done"));
  const jobs = [...inQ.filter((f) => /\.json(\.claimed)?$/.test(f)).map((f) => join(Q, f)), ...inDone.filter((f) => f.slice(0, 10) >= since && f.endsWith(".json")).map((f) => join(Q, "done", f))].map((f) => readJson<Job>(f)).filter((j): j is Job => !!j?.label);
  const stackedSw = tonight ? exitStackedOf(jobs, new Set(names)) : new Set<string>();
  const allNames = [...inQ, ...inDone, ...ls(join(Q, "withdrawn"))].join("\n"), oneTonight = new Set([...allNames.matchAll(new RegExp(`-(one-[a-z0-9-]+-${mmdd})\\.json`, "g"))].map((m) => m[1]));
  lap(`列と済み（${jobs.length}）`);
  // 2027-01-02 統括役（#2307）: off でも立つ印（その型の番に来たら立つ）は、今夜の main の答えから狙いの問題が分かる
  const mainMarks = [...firedOf(mainRows as unknown as EffectRowLite[])], mainFiredOf = (sw: string): string[] => { const ms = switchMarkDefOf(sw).marks; return ms.length ? mainMarks.filter(([, s]) => ms.some((m) => s.has(m))).map(([id]) => id) : []; };
  const sws: ExitSwitch[] = names.map((sw) => {
    const c = candRow.get(sw), g = oneGroups.get(sw), e = eff.get(sw);
    return {
      sw, ledgerId: ledgerOf.get(sw) ?? c?.ledgerId ?? null, tableStage: table.get(sw) ?? null, prodOn: prodOnWhy(sw), inCand: candOn.has(sw), candWhy: c ? `${c.cls}・${c.why}`.slice(0, 120) : "候補の名簿に無い（コードに読む所が無いか、もう既定で on）",
      gates: exitGatesOf(sw, { staged: known, pending, tableStage: table.get(sw) ?? null, hold: hold.get(sw) ?? null, shadow: shadow.get(sw) ?? null, duty: gateMode !== "off" ? dutyGateDecision(switchDutyOf(sw, dutyOpt), gateMode, dutyBase) : null }),
      offParents: exitOffParents(sw, SWITCH_PREREQ as never, { mainOff, prodOn: (n) => prodOnWhy(n) !== null }), mark: targetMarkOf(sw), isParent: parents.has(sw),
      hist: exitHistOf(e), one: g ? exitOneOf(g, merged.get(sw)!) : null, effectOk: e?.verdict === "効きあり" ? e.why : null, neverFired: exitNeverFiredOf(e), mainFired: mainFiredOf(sw), stackedTonight: stackedSw.has(sw) || oneTonight.has(oneLabelOf(sw, mmdd)),
    };
  });
  const slots = Math.max(0, EXIT_LIMITS.perNight - oneTonight.size);
  const plan = planExit(sws, probs, { baseRate, requiredKinds: required, mainReady, slots: sws.length });
  // 試験のブレイン（scripts/exam-pick.ts・2027-01-02）: 外れを1番ずつ読んだ予想で、どれから試すか・どの番を狙うかを替える（計画の関所・守り・1組の数と額の上限は上のまま）。
  //   今夜の控えが無い晩（DeepSeek が止まった等）は3晩以内の一番新しい控えで並べる。控えがどれも無い・EXAM_PICK=off は今まで通り数の順
  const pickAt = (n: string): PickFile | null => { const p = readJson<PickFile>(pickFileOf(cache, n)); return p?.v === 1 && Array.isArray(p.rank) && Array.isArray(p.misses) ? p : null; };
  const brainMode = pickMode(process.env), found = brainMode === "off" ? null : [0, 1, 2, 3].map((d) => pickAt(new Date(Date.parse(`${nightKey}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10))).find((p) => !!p) ?? null;
  const pick = found && brainMode === "shadow" ? { ...found, mode: "shadow" as const } : found;
  const probOf = new Map(probs.map((p) => [p.id, p])), swOf = new Map(sws.map((s) => [s.sw, s]));
  const compared = (id: string, sw: string) => { const o = swOf.get(sw)?.one; return !!o && o.compared.includes(id) && !o.unsure.includes(id); };
  const brain = applyPicks(plan.stack, pick, { okTarget: (id, sw) => { const p = probOf.get(id); return !!p && p.mainPass === false && !p.flaky && !p.ref && !p.netStop && !compared(id, sw); }, keep: (id) => (probOf.get(id)?.kinds.length ?? 0) > 0 });
  const before = new Map(plan.stack.map((r) => [r.sw, r.ids]));
  const stack = brain.stack.map((r) => (r.ids === before.get(r.sw) ? r : { ...r, capUsd: exitCapUsdOf(r.ids, new Set([...(swOf.get(r.sw)?.hist?.touched ?? []), ...(swOf.get(r.sw)?.mainFired ?? []), ...r.ids.filter((id) => !before.get(r.sw)!.includes(id))]), (id) => !!probOf.get(id)?.draft) }));
  const stackAt = new Map(stack.map((r, i) => [r.sw, { ids: r.ids, why: r.why, order: i + 1 }]));
  const passable = sws.filter((s) => !(s.tableStage && s.tableStage !== "off") && !s.prodOn && !s.gates.length).length, offN = plan.rows.length - plan.counts.live;

  lap("計画");
  // ─── 出す ───
  console.log(`${exitPlanLine(plan)}`);
  console.log(`  main の組 ${mainLabel}: ${mainWhy ?? `そろった（${probs.length}問・合格 ${probs.filter((p) => p.mainPass).length}）`}${mainWhy && mainReady ? "（--any-head＝見るだけ）" : ""}・全体の動き ${baseRate}・使った晩 ${agg.nights.length}・1本だけの組の控え ${ones.use.length}（使わない ${ones.dropped.length}）・off ${offN}本のうち後の関所を全部通れる形 ${passable}本・今夜積んだ ${oneTonight.size}/${EXIT_LIMITS.perNight}`);
  console.log(`  ${brain.note}`);
  for (const d of ones.dropped.slice(0, 6)) console.log(`  使わない控え ${d.label}: ${d.why}`);
  for (const [i, r] of stack.slice(0, flag("all") ? 999 : 12).entries()) console.log(`  ${String(i + 1).padStart(2)}. ${r.sw}（#${r.ledgerId ?? "—"}・${oneLabelOf(r.sw, mmdd)}・${r.ids.length}問・上限 $${r.capUsd.toFixed(2)}${r.nearPrep ? "・下ごしらえから" : ""}${r.exit === "code_default" ? "・通ったらコードの既定で on" : ""}）: ${r.why}`);
  for (const c of EXIT_CODES) { if (c === "stack") continue; const xs = plan.rows.filter((r) => r.code === c); if (xs.length) console.log(`  【${EXIT_JA[c]} ${xs.length}】${(flag("all") ? xs : xs.slice(0, 8)).map((r) => (flag("all") ? `\n    ${r.sw}（${r.why}）` : r.sw)).join(flag("all") ? "" : ",")}${!flag("all") && xs.length > 8 ? ` ほか${xs.length - 8}` : ""}`); }

  // ─── 積む（今夜の main がそろっている時だけ・上から・晩の上限で断られたら止める） ───
  const queued: string[] = [], refused: Array<{ sw: string; why: string }> = [];
  if (flag("queue")) {
    const max = Math.min(slots, Math.max(0, Number(arg("max", String(EXIT_LIMITS.perCall))) || 0));
    if (!tonight || mainWhy) console.log(`  積まない: ${!tonight ? "今夜の晩でない（--night）" : mainWhy}`);
    else for (const r of stack) {
      if (queued.length >= max || refused.length >= 8) break;
      const label = oneLabelOf(r.sw, mmdd), argv = exitAddArgv(r, { cwd: root.replace(/\\/g, "/"), label, mainLabel });
      const q = (x: string) => (/[\s"]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x);
      const ra = spawnSync("npx", ["tsx", "--env-file=.env.local", ...argv.map(q)], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 120_000 });
      if (ra.status === 0) { queued.push(label); console.log(`  ◎ 積んだ ${label}`); continue; }
      const why = addRefusalLineOf(String(ra.stderr || ra.stdout || "")) || `終わりの番号 ${ra.status}${ra.error ? `・${ra.error.message}` : ""}`;
      refused.push({ sw: r.sw, why }); console.log(`  ・ 断られた ${r.sw}: ${why}`);
      if (/上限/.test(why)) break;
    }
  }
  const file = join(cache, EXIT_PLAN_DIR, `${tonight ? nightKey : `view-${mmdd}`}.json`);
  const prev = readJson<PlanFile>(file);
  const rec: PlanFile = { v: 1, night: tonight ? nightKey : mmdd, runs: [...(prev?.runs ?? []), { at: new Date().toISOString(), main: mainLabel, mainReady: !mainWhy, line: exitPlanLine(plan), queued, refused, slots, brain: { night: pick?.night ?? null, used: brain.used.slice(0, 20), aimed: brain.aimed.slice(0, 20), note: brain.note } }].slice(-40), rows: plan.rows.map((r) => { const s = stackAt.get(r.sw), ids = s?.ids ?? r.ids; return { sw: r.sw, id: r.ledgerId, code: r.code, why: r.why, next: r.next, score: r.score, exit: r.exit, ...(ids.length ? { ids } : {}), ...(s ? { order: s.order } : {}), ...(s && s.why !== r.why ? { brain: s.why } : {}) }; }) };
  mkdirSync(join(cache, EXIT_PLAN_DIR), { recursive: true }); writeFileSync(file, JSON.stringify(rec));
  if (flag("write")) {
    const day = new Date(t0 + 9 * 3_600_000).toISOString().slice(0, 10), source = "scripts/exit-plan.ts（統括役・#2253）";
    // 2027-01-02 作業員W2（#2233）: 表の決まり quality_daily_scope_chk（scope は takeuchi・all・draft・employee だけ・app/lib/quality-daily-scope）に合わせ、中身の名は物差しの名に入れて
    //   scope は all（統括役 01/02 の決め「案イ」＝qdScopeIntoMetric と同じ名前: exit_chain:off・exit_chain:code:stack 等）。前の形（metric exit_chain・scope off ほか）は
    //   決まりの外で、1回の upsert が丸ごと断られる形だった（01/02 17時台に本番の DB で確かめた: CHECK は4つの字だけ・exit_chain の行はまだ0行＝朝の段は 01/03 の朝が初め）。
    //   読む側 quality-chain-health（書いたかの印）も同じ名前（exit_chain:off・all）に直した
    const base = (key: string, value: number, n: number, detail?: unknown) => ({ day, metric: `exit_chain:${key}`, scope: "all", value, n, source, detail: detail ?? null });
    const rows = [base("off", offN, plan.rows.length, { line: exitPlanLine(plan) }), base("passable", passable, offN), base("stacked", oneTonight.size, EXIT_LIMITS.perNight, { labels: [...oneTonight], runs: rec.runs.length, refused: rec.runs.flatMap((r) => r.refused).slice(-10) }),
      base("results", ones.use.filter((r) => t0 - Date.parse(r.at) < 86_400_000).length, oneTonight.size, { dropped: ones.dropped.slice(0, 12) }), ...EXIT_CODES.map((c) => base(`code:${c}`, plan.counts[c], plan.rows.length, { names: plan.rows.filter((r) => r.code === c).map((r) => r.sw).slice(0, 60) }))];
    // 2027-01-02 作業員W2（#2233・KB cb9a0410・56470b45・統括役 01/02 17時の頼み）: 試験のブレインの朝の答え合わせ。その晩の控え pick-<晩>.json と1本だけの組の控えで
    //   予想した組ごとの当たり外れを数え、score-<晩>.json に書く（次の晩の scripts/exam-pick.ts が必ず読む物の当たり外れの段に入れる・calibLinesOf）。
    //   3行: exit_chain:brain_used（積んだ組のうち試験のブレインの並びから出た数＝計画の控えの runs[].queued・見張り exam_brain_used と同じ数え）・brain_hit（予想の当たり）・
    //   brain_build（候補で直らない番の作る案の数）。並べに使った控えは積んだ回の runs[].brain.night（前の晩の控えで並べた晩はそれで数え・控え無しで並べた晩は控えなし）
    const check = morningPickCheck(cache, nightKey, readOneResults(cache, t0));
    const qRun = [...rec.runs].reverse().find((r) => r.queued.length > 0), usedNight = qRun?.brain ? qRun.brain.night : undefined;
    const usedPick = usedNight === null ? null : usedNight && usedNight !== nightKey ? readPickFile(cache, usedNight) : check.pick;
    const brainRows = brainQdRowsOf(usedPick, rec.runs.flatMap((r) => r.queued), check.score, { day, source, night: nightKey });
    console.log(`  試験のブレインの答え合わせ ${nightKey}: ${check.path ? `比べた ${check.score.n}組・直った ${check.score.hit}組・比べられない ${check.score.notCompared}組（${check.path}）` : "その晩の控えが無い（書かない）"}・積んだ ${brainRows[0].n}本のうち並びから ${brainRows[0].value}本`);
    // 2027-01-02 統括役（KB b3532808）: 外れの問題集の数（その晩の控え cover-<晩>.json がある時だけ・exit_chain:miss_fixed／miss_idle／miss_link／miss_ask／miss_reopened）
    const missRows = coverQdRowsOf(latestCover(cache), nightKey, { day, source });
    console.log(`  外れの問題集 ${nightKey}: ${missRows.length ? `外れ ${missRows[0].n}番・今の形で当たる ${missRows[0].value}・手が止まっている ${missRows[1].value}` : "その晩の控えが無い（書かない）"}`);
    // 組ごとに書く（1つの組が断られても、もう片方は残る・決まりの外の行は送らずに断りの文＝流れの点検 night_zero_cost_jobs が赤にする）
    const groups: QdWriteGroup[] = [{ label: `出口の数・${day}`, rows }, { label: `試験のブレイン・${day}`, rows: brainRows.map((r) => ({ ...r, day, source })) }, ...(missRows.length ? [{ label: `外れの問題集・${day}`, rows: missRows }] : [])];
    if (!qdWriteOk(await upsertQdGroups(sb, groups))) process.exitCode = 1;
  }
  console.log(`  控え: ${file}（${Math.round((Date.now() - t0) / 1000)}秒）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
