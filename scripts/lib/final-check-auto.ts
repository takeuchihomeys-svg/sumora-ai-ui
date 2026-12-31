// scripts/lib/final-check-auto.ts — 効きありで「最後の確かめだけが足りない」スイッチに、最後の確かめを1本ずつ自動で積む（何を積むかを決める）
//
// 2026-12-29 統括役（台帳 #2059 (b)・竹内さんの決め 11/29「試験で悪化0・効きあり・Claude 通過の3つがそろえば統括役を待たず一部から自動で on」・
//   12/26 a92080dd「本番のブレインが OpenAI の間は、最後の確かめも OpenAI で行う（本番と同じ物で確かめる）」・12/27 af0aaa8e で本番のブレインは OpenAI）:
//   見つけた所: 最後の確かめ（LLM_TEST_FINAL_CLAUDE=1）の依頼は 21日で6本・12/20 から0本。積む所はコードに無く（exam-brain.ts の1か所だけ）、朝の段上げの手順にも無い。
//   そのため効きありのスイッチ（12/28・12/29 の朝の AIMS_AFTER_AIX_TOO・BRAIN_AIX_FOLLOWS_PROMISE_ONLY・MINDSET_GAP_NEAR_ONLY）は、
//   守り（#2057）が通っても次の「Claude の確かめがまだ」（no_claude）で毎朝止まり、自動の段上げが一度も働かない形だった。
//
// 理解の書面（直す前）:
//   ① 形＝分かれ道: 朝の判定（night-results.autoOnCandidates）の no_claude の枝 → 1本積む → 次の朝の同じ判定に合流（積んだ物は cl の組として読まれる）
//   ② 前提＝入口は朝の audit-night-results --apply（晩の結果の読み・AUTO_STAGE_ON_FROM_EXAM の書く所と同じ回）。出口＝係の列の依頼（人と同じ exam-conductor --add）。
//      例外: 同じスイッチの最後の確かめが 列にある・流し中・3日以内に済み → 積まない（同じ物を毎朝積まない）／1朝に2本まで／
//      効いた問題が無い・束の組だけ等は no_claude の手前で止まる＝ここに来ない／AIX_ の名は「aix」で止まる＝ここに来ない
//   ③ 入れ物＝この純関数（何を積むか）＋ audit-night-results の --apply（積む・印を出す）。積む依頼は前の人の最後の確かめ（w1-routenext-claude2 等）と同じ形:
//      runner brain-exam・stage brain・1回・夜だけ・上限 $0.6・問題は効いた問題（4問まで）＋届いた守り（2問まで）＋試行で測れない問題（2問まで）
//   ④ 言い直し: 効きありで悪化0のスイッチは、統括役が手で積まなくても、本番と同じ道（今は OpenAI）で最後の確かめを1回だけ自動で積み、通れば次の朝に自動で最初の段へ上がる。
//      印の名は LLM_TEST_FINAL_CLAUDE=1 のまま（最後の確かめは本番の包みを通る＝本番の段 BRAIN_PROVIDER_OPENAI で OpenAI に回る・exam-openai-spare の #1680 ④）。
//   止める: AUTO_FINAL_CHECK_QUEUE=off（shadow＝積む案を出すだけ・既定 on）
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type FinalCheckQueueMode = "off" | "shadow" | "on";
export function finalCheckQueueMode(env: Record<string, string | undefined>): FinalCheckQueueMode {
  const m = String(env.AUTO_FINAL_CHECK_QUEUE ?? "").trim().toLowerCase();
  return m === "off" ? "off" : m === "shadow" ? "shadow" : "on";
}

/** 朝の判定（night-results の AutoOnDecision と同じ形の一部） */
export type FinalCheckDecisionLite = { switch: string; code: string; why: string; effect: readonly string[]; groups: readonly string[] };
/** 判定に入った組（night-results の NightGroup と同じ形の一部） */
export type FinalCheckGroupLite = {
  label: string; switch: string; claude: boolean; kind?: string;
  effect?: readonly string[]; guardsPass?: readonly string[]; reached?: readonly string[]; unmeasurable?: readonly string[];
};
/** 列・流し中・済みの依頼（読むのは readFinalCheckJobs） */
export type FinalCheckJobLite = { label: string; env: Record<string, string>; state: "queued" | "claimed" | "done"; createdAt: string | null };
export type FinalCheckPlan = { switch: string; label: string; only: string[]; why: string };
export type FinalCheckSkip = { switch: string; why: string };

export const FINAL_CHECK_LIMITS = { perMorning: 2, effect: 4, guards: 2, unmeasurable: 2, recentDays: 3, capUsd: 0.6 } as const;

const isFinalEnv = (env: Record<string, string>) => String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1";
const uniq = (xs: Iterable<string>) => [...new Set([...xs].filter(Boolean))];

/** 依頼の名（同じ日・同じスイッチで1つ）: fin-<スイッチの小文字・24字まで>-<MMDD> */
export function finalCheckLabelOf(sw: string, dayJst: string): string {
  const s = sw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/, "");
  return `fin-${s}-${dayJst.slice(5, 7)}${dayJst.slice(8, 10)}`;
}

/**
 * 何を積むか（純関数）。no_claude で止まったスイッチだけ。効いた問題の多い順・同じ数は名前の順で、1朝に perMorning 本まで。
 *   問題: 効いた問題（決定の effect・組の effect）→ 届いた守り（組の guardsPass→reached のうち効いた問題でない物）→ 試行で測れない問題（悪化0の組の unmeasurable）
 */
export function planFinalChecks(o: {
  decisions: readonly FinalCheckDecisionLite[]; groups: readonly FinalCheckGroupLite[]; jobs: readonly FinalCheckJobLite[];
  nowMs: number; dayJst: string; limits?: Partial<typeof FINAL_CHECK_LIMITS>;
}): { plans: FinalCheckPlan[]; skips: FinalCheckSkip[] } {
  const L = { ...FINAL_CHECK_LIMITS, ...(o.limits ?? {}) };
  const plans: FinalCheckPlan[] = [], skips: FinalCheckSkip[] = [];
  const cands = o.decisions.filter((d) => d.code === "no_claude" && d.effect.length > 0)
    .slice().sort((a, b) => b.effect.length - a.effect.length || a.switch.localeCompare(b.switch));
  for (const d of cands) {
    const sw = d.switch;
    const mine = o.jobs.filter((j) => isFinalEnv(j.env) && String(j.env[sw] ?? "").trim().toLowerCase() === "on");
    const live = mine.find((j) => j.state === "queued" || j.state === "claimed");
    if (live) { skips.push({ switch: sw, why: `最後の確かめが${live.state === "queued" ? "列にある" : "流し中"}（${live.label}）` }); continue; }
    const recent = mine.find((j) => j.state === "done" && j.createdAt && o.nowMs - Date.parse(j.createdAt) < L.recentDays * 86_400_000);
    if (recent) { skips.push({ switch: sw, why: `${L.recentDays}日以内に最後の確かめを積んだ（${recent.label}）＝結果を待つ・同じ物を毎朝積まない` }); continue; }
    if (plans.length >= L.perMorning) { skips.push({ switch: sw, why: `1朝に ${L.perMorning}本まで（次の朝に回す）` }); continue; }
    const gs = o.groups.filter((g) => g.switch === sw && !g.claude);
    const effect = uniq([...d.effect, ...gs.flatMap((g) => g.effect ?? [])]).slice(0, L.effect);
    const eff = new Set(effect);
    const guards = uniq([...gs.flatMap((g) => g.guardsPass ?? []), ...gs.flatMap((g) => g.reached ?? [])]).filter((id) => !eff.has(id)).slice(0, L.guards);
    const um = uniq(gs.filter((g) => !g.kind || g.kind === "悪化0").flatMap((g) => g.unmeasurable ?? [])).filter((id) => !eff.has(id) && !guards.includes(id)).slice(0, L.unmeasurable);
    const only = [...effect, ...guards, ...um];
    plans.push({ switch: sw, label: finalCheckLabelOf(sw, o.dayJst), only,
      why: `効いた ${effect.join(",")}${guards.length ? `・守り ${guards.join(",")}` : ""}${um.length ? `・試行で測れない ${um.join(",")}` : ""}（組 ${d.groups.slice(0, 3).join(",")}）` });
  }
  return { plans, skips };
}

/**
 * 2026-12-29 統括役（#2059 (b) の続き・竹内さんの決め d2c52b34「試験のopenai１日１０ドルまで」）: 最後の確かめのブレインの送り先。
 *   見つけた抜け: 最後の確かめは本番の段 BRAIN_PROVIDER_OPENAI で OpenAI に回るのに、積む時の関所（exam-cost-gate.isOpenaiNightJob）は
 *   依頼の env の EXAM_BRAIN_PROVIDER／EXAM_WRITER_PROVIDER だけで OpenAI の依頼を見分ける＝印の無い fin-* は試験の OpenAI の晩の上限 $10 に数えられない。
 *   12/29 の晩は予定がもう $9.45（nmk1890 の対＋night-oa＋frs-oa）で、2本（各 $0.6）が通ると $10 を越え得た。
 *   決め: 本番のブレインが OpenAI（exam-openai-spare.planFinalClaudeBrain の prodOpenai＝最後の確かめの入口と同じ読み）なら依頼に EXAM_BRAIN_PROVIDER=openai を付ける
 *   （関所が OpenAI の晩の合計に入れて数え、越える時は断る・入口の印 mark と同じ印＝走る道は今と同じ）。Claude なら付けない（Claude と DeepSeek の晩の上限で数える）。
 *   送り先が読めない時は積まない（d2c52b34 の上限に数えられないまま OpenAI に回り得る＝決まりを守れない）
 */
export type FinalCheckBrainRoute = "openai" | "claude" | "unknown";
export function finalCheckBrainRouteOf(prodOpenai: boolean | null | undefined): FinalCheckBrainRoute {
  return prodOpenai === true ? "openai" : prodOpenai === false ? "claude" : "unknown";
}

/** 積む引数（人と同じ exam-conductor --add・積む前の関所をそのまま通る）。夜だけ・JST 22時から・1回・stage brain・上限 $0.6・本番のブレインが OpenAI なら OpenAI の印 */
export function finalCheckAddArgv(p: FinalCheckPlan, o: { cwd: string; notBeforeIso: string; capUsd?: number; brain: Exclude<FinalCheckBrainRoute, "unknown"> }): string[] {
  const env = [`${p.switch}=on`, "LLM_TEST_FINAL_CLAUDE=1", ...(o.brain === "openai" ? ["EXAM_BRAIN_PROVIDER=openai"] : [])].join(",");
  return ["scripts/exam-conductor.ts", "--add", `--label=${p.label}`, "--owner=統括役（自動・#2059）", `--switch=${p.switch}`, `--cwd=${o.cwd}`,
    `--only=${p.only.join(",")}`, "--stage=brain", "--repeat=1", "--night", `--cap-usd=${o.capUsd ?? FINAL_CHECK_LIMITS.capUsd}`,
    `--not-before=${o.notBeforeIso}`, `--env=${env}`, "--notify=main"];
}

/** その日の JST 22:00 の時刻（UTC の ISO）。朝の回（JST 0〜22時）から見た今晩 */
export function tonightJst22Iso(nowMs: number): string {
  const jst = new Date(nowMs + 9 * 3_600_000);
  const d = jst.toISOString().slice(0, 10);
  return new Date(`${d}T22:00:00+09:00`).toISOString();
}

/** 済みの依頼のファイル名の頭（2026-12-28T08-11-36-762Z-<label>.json）の日付が sinceMs の日より前なら読まない（済みは 4,600本ある・12/29） */
export function doneFileRecent(name: string, sinceMs: number): boolean {
  const m = /^(\d{4}-\d{2}-\d{2})T/.exec(name);
  if (!m) return true; // 形の違う名は読む（落とさない）
  return Date.parse(`${m[1]}T23:59:59Z`) >= sinceMs;
}

/** 列（*.json・*.json.claimed）と済み（done/*.json・sinceMs より新しい日付の物）の依頼を読む（読めない物は飛ばす） */
export function readFinalCheckJobs(queueDir: string, sinceMs = 0): FinalCheckJobLite[] {
  const out: FinalCheckJobLite[] = [];
  const read = (dir: string, re: RegExp, state: FinalCheckJobLite["state"]) => {
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir).filter((x) => re.test(x) && (state !== "done" || doneFileRecent(x, sinceMs)))) {
      try {
        const j = JSON.parse(readFileSync(join(dir, f), "utf8")) as { label?: string; env?: Record<string, string>; createdAt?: string };
        if (!j || typeof j.label !== "string") continue;
        out.push({ label: j.label, env: j.env ?? {}, state, createdAt: j.createdAt ?? null });
      } catch { /* 印・壊れたファイルは飛ばす */ }
    }
  };
  read(queueDir, /\.json$/, "queued");
  read(queueDir, /\.json\.claimed$/, "claimed");
  read(join(queueDir, "done"), /\.json$/, "done");
  return out;
}
