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
import { codeDefaultOnable } from "./night-results"; // 2027-01-02 統括役（#2253）: 表は効かないがコードの既定で on にできる物は最後の確かめまで進める
import { nightKeyOf } from "./exam-night-jobs"; // 2027-01-02 W2（出口の鎖④）: 取り分を数える晩の鍵（係の関所と同じ決め）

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
/** 2027-01-02 W2: retry＝控えの回数（前の回までに積めなかった数）・rerun＝比べられなかった最後の確かめの何本目か・env＝依頼に足す env（やり直しは前を今の main で作る） */
export type FinalCheckPlan = { switch: string; label: string; only: string[]; why: string; retry?: number; rerun?: number; env?: string[] };
/** 2027-01-02 W2: defer＝後回し（控えに残す）・hold＝後の関所で止めた（控えに訳を残す）・alert＝回数を待たずに台帳へ・queued＝もう列か済みにある（控えから消す） */
export type FinalCheckSkip = { switch: string; why: string; defer?: boolean; hold?: boolean; alert?: boolean; queued?: boolean };

export const FINAL_CHECK_LIMITS = { perMorning: 2, effect: 4, guards: 2, unmeasurable: 2, recentDays: 3, capUsd: 0.6, rerunMax: 2 } as const;

const isFinalEnv = (env: Record<string, string>) => String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1";
const uniq = (xs: Iterable<string>) => [...new Set([...xs].filter(Boolean))];

/** 依頼の名（同じ日・同じスイッチで1つ）: fin-<スイッチの小文字・24字まで>-<MMDD> */
export function finalCheckLabelOf(sw: string, dayJst: string): string {
  const s = sw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/, "");
  return `fin-${s}-${dayJst.slice(5, 7)}${dayJst.slice(8, 10)}`;
}

/**
 * 何を積むか（純関数）。no_claude で止まったスイッチと、比べられなかった最後の確かめの積み直し（rerun・統括役 01/02 (a)）。
 *   並び: 控え（前の回までに積めなかった物で、次に積み直す日が来た物）の回数の多い順 → 効いた問題の多い順 → 名前の順で、1朝に perMorning 本まで。
 *   積む前に後の関所（hold＝表に行がある・今の段・段が効かない・影で負け・受け持ち表）を見て、止まる物は積まない（お金を使う前に見る・統括役 01/02）。
 *   比べられなかった物の積み直しは同じスイッチで合計 rerunMax 本まで（前は夜の基準でなく今の main で作る＝EXAM_BASELINE_NIGHTLY=off）・越えたら台帳へ（alert）。
 *   問題: 効いた問題（決定の effect・組の effect）→ 届いた守り（組の guardsPass→reached のうち効いた問題でない物）→ 試行で測れない問題（悪化0の組の unmeasurable）
 */
export function planFinalChecks(o: {
  decisions: readonly FinalCheckDecisionLite[]; groups: readonly FinalCheckGroupLite[]; jobs: readonly FinalCheckJobLite[];
  nowMs: number; dayJst: string; limits?: Partial<Record<keyof typeof FINAL_CHECK_LIMITS, number>>;
  /** 2027-01-02 W2: 控え（前の回までに積めなかった物を先に積み直す） */ ledger?: FinalCheckRefusalLedger | null;
  /** 2027-01-02 W2: 後の関所（止まる訳・通るなら null） */ hold?: (sw: string) => string | null;
  /** 2027-01-02 W2 (a): Claude の組が比べられないだけで止まった名と訳（claude_not_ok のうち積み直す物） */ rerun?: ReadonlyMap<string, string>;
}): { plans: FinalCheckPlan[]; skips: FinalCheckSkip[] } {
  const L = { ...FINAL_CHECK_LIMITS, ...(o.limits ?? {}) };
  const plans: FinalCheckPlan[] = [], skips: FinalCheckSkip[] = [];
  const rows = o.ledger?.rows ?? {};
  const due = (sw: string): number => { const r = rows[sw]; return r && r.state === "open" && FINAL_CHECK_RETRY_KINDS.has(r.kind) && r.nextDay <= o.dayJst ? r.count : 0; };
  const rerun = o.rerun ?? new Map<string, string>();
  const cands = o.decisions.filter((d) => (d.code === "no_claude" || (d.code === "claude_not_ok" && rerun.has(d.switch))) && d.effect.length > 0)
    .slice().sort((a, b) => due(b.switch) - due(a.switch) || b.effect.length - a.effect.length || a.switch.localeCompare(b.switch));
  for (const d of cands) {
    const sw = d.switch;
    const re = d.code === "claude_not_ok" ? (rerun.get(sw) ?? "") : null;
    const held = o.hold ? o.hold(sw) : null;
    if (held) { skips.push({ switch: sw, why: `後の関所で止まる＝積まない（${held}）`, hold: true }); continue; }
    const mine = o.jobs.filter((j) => isFinalEnv(j.env) && String(j.env[sw] ?? "").trim().toLowerCase() === "on");
    const live = mine.find((j) => j.state === "queued" || j.state === "claimed");
    if (live) { skips.push({ switch: sw, why: `最後の確かめが${live.state === "queued" ? "列にある" : "流し中"}（${live.label}）`, queued: true }); continue; }
    const tries = mine.filter((j) => j.state === "done").length;
    if (re != null && tries >= L.rerunMax) { skips.push({ switch: sw, why: `最後の確かめが ${tries}本とも比べられない（${re}）＝積み直さない（統括役へ）`, hold: true, alert: true }); continue; }
    const recent = re != null ? undefined : mine.find((j) => j.state === "done" && j.createdAt && o.nowMs - Date.parse(j.createdAt) < L.recentDays * 86_400_000);
    if (recent) { skips.push({ switch: sw, why: `${L.recentDays}日以内に最後の確かめを積んだ（${recent.label}）＝結果を待つ・同じ物を毎朝積まない`, queued: true }); continue; }
    if (plans.length >= L.perMorning) { skips.push({ switch: sw, why: `1朝に ${L.perMorning}本まで（次の朝に回す）`, defer: true }); continue; }
    const gs = o.groups.filter((g) => g.switch === sw && !g.claude);
    const effect = uniq([...d.effect, ...gs.flatMap((g) => g.effect ?? [])]).slice(0, L.effect);
    const eff = new Set(effect);
    const guards = uniq([...gs.flatMap((g) => g.guardsPass ?? []), ...gs.flatMap((g) => g.reached ?? [])]).filter((id) => !eff.has(id)).slice(0, L.guards);
    const um = uniq(gs.filter((g) => !g.kind || g.kind === "悪化0").flatMap((g) => g.unmeasurable ?? [])).filter((id) => !eff.has(id) && !guards.includes(id)).slice(0, L.unmeasurable);
    const only = [...effect, ...guards, ...um];
    const retry = due(sw);
    plans.push({ switch: sw, label: re != null ? `${finalCheckLabelOf(sw, o.dayJst)}-r${tries + 1}` : finalCheckLabelOf(sw, o.dayJst), only,
      ...(retry ? { retry } : {}), ...(re != null ? { rerun: tries + 1, env: ["EXAM_BASELINE_NIGHTLY=off"] } : {}),
      why: `${re != null ? `比べられなかった最後の確かめの積み直し（${tries + 1}本目・前は夜の基準でなく今の main で作る）・` : ""}${retry ? `控えの ${retry}回目・` : ""}効いた ${effect.join(",")}${guards.length ? `・守り ${guards.join(",")}` : ""}${um.length ? `・試行で測れない ${um.join(",")}` : ""}（組 ${d.groups.slice(0, 3).join(",")}）` });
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
export function finalCheckAddArgv(p: FinalCheckPlan, o: { cwd: string; notBeforeIso: string; capUsd?: number; brain: Exclude<FinalCheckBrainRoute, "unknown">; /** 既定 true（夜だけ）・昼に流す時だけ false（finalCheckWhenOf） */ night?: boolean }): string[] {
  const env = [`${p.switch}=on`, "LLM_TEST_FINAL_CLAUDE=1", ...(p.env ?? []), ...(o.brain === "openai" ? ["EXAM_BRAIN_PROVIDER=openai"] : [])].join(",");
  return ["scripts/exam-conductor.ts", "--add", `--label=${p.label}`, "--owner=統括役（自動・#2059）", `--switch=${p.switch}`, `--cwd=${o.cwd}`,
    `--only=${p.only.join(",")}`, "--stage=brain", "--repeat=1", ...(o.night === false ? [] : ["--night"]), `--cap-usd=${o.capUsd ?? FINAL_CHECK_LIMITS.capUsd}`,
    `--not-before=${o.notBeforeIso}`, `--env=${env}`, "--notify=main"];
}

/** その日の JST 22:00 の時刻（UTC の ISO）。朝の回（JST 0〜22時）から見た今晩 */
export function tonightJst22Iso(nowMs: number): string {
  const jst = new Date(nowMs + 9 * 3_600_000);
  const d = jst.toISOString().slice(0, 10);
  return new Date(`${d}T22:00:00+09:00`).toISOString();
}

/**
 * 2027-01-02 作業員W2（統括役 01/02 の続き②・KB 612ac823「OpenAI の試験は昼も1本ずつ可」）: 最後の確かめを流す時刻（純）。
 *   ① 形: 分かれ道（本番のブレインの送り先が OpenAI の朝の回 → 今日の昼 12時から／ほか → 今晩 22時から）→ 同じ --add・同じ関所に合流
 *   ② 前提: 係の昼の関所（exam-conductor-core.examDayHoldWhy）は EXAM_BRAIN_PROVIDER=openai の依頼を昼も流す・昼は1本ずつ（maxExamsNow）・混雑の時間は待つ（cheapNow）。
 *      試験の OpenAI の晩の上限は晩の鍵（exam-night-jobs.nightKeyOf＝JST 12時で切り替わる）ごと＝12時からの依頼はその日の晩と同じ上限に数える（新しい上限は作らない）。
 *      12時より前に流すと前の晩の鍵（朝にはほぼ使い切り）に数えられる＝12時から。Claude の送り先は昼に流さない（昼は OpenAI の試験だけ）
 *   ③ 入れ物: この純関数が時刻と --night の有無を決める → audit-night-results が finalCheckAddArgv に渡す（係の関所は今のまま）
 *   ④ 言い直し: 本番のブレインが OpenAI なら、朝の回に積む最後の確かめは今日の昼 12時から1本ずつ流し、その日の晩の上限に数える。晩の回と Claude の時は今まで通り今晩 22時から。
 *   止める FINAL_CHECK_DAY=off（全部 今晩 22時から）
 */
export type FinalCheckWhen = { notBeforeIso: string; night: boolean; why: string };
export function finalCheckWhenOf(o: { nowMs: number; brain: Exclude<FinalCheckBrainRoute, "unknown">; env: Record<string, string | undefined> }): FinalCheckWhen {
  const tonight = { notBeforeIso: tonightJst22Iso(o.nowMs), night: true };
  if ((o.env.FINAL_CHECK_DAY ?? "").trim().toLowerCase() === "off") return { ...tonight, why: "FINAL_CHECK_DAY=off＝今晩 22時から" };
  if (o.brain !== "openai") return { ...tonight, why: "送り先が Claude＝今晩 22時から（昼に流すのは OpenAI の試験だけ）" };
  const jst = new Date(o.nowMs + 9 * 3_600_000);
  if (jst.getUTCHours() >= 12) return { ...tonight, why: "昼 12時より後の回＝今晩 22時から" };
  return { notBeforeIso: new Date(`${jst.toISOString().slice(0, 10)}T12:00:00+09:00`).toISOString(), night: false,
    why: "送り先が OpenAI の朝の回＝今日の昼 12時から1本ずつ（KB 612ac823・その日の晩の OpenAI の上限に数える・止める FINAL_CHECK_DAY=off）" };
}

/**
 * 2027-01-02 作業員W2（統括役 01/02「1本だけ on の組が増えたら1朝2本では足りない・昼の最後の確かめで1日の本数を上げられる形に（OpenAI の枠の中で）」）:
 *   1回に積む本数の上限（純）。昼（送り先 OpenAI の朝の回＝今日の昼 12時から）は FINAL_CHECK_DAY_MAX（既定 4・1〜8）、晩（Claude の送り先・晩の回）は今まで通り perMorning（2本）。
 *   本当に積める本数は係の関所（試験の OpenAI の晩の上限・取り分を引いた残り）が決める＝越える物は断られて控えに残り、次の回に先に積み直す（新しい上限は作らない）
 */
export const FINAL_CHECK_DAY_MAX_DEFAULT = 4;
export const FINAL_CHECK_DAY_MAX_CEIL = 8;
export function finalCheckPerDayMax(env: Record<string, string | undefined>, night: boolean): number {
  if (night) return FINAL_CHECK_LIMITS.perMorning;
  const n = Math.floor(Number(String(env.FINAL_CHECK_DAY_MAX ?? "").trim() || NaN));
  return Number.isFinite(n) && n >= 1 ? Math.min(FINAL_CHECK_DAY_MAX_CEIL, n) : FINAL_CHECK_DAY_MAX_DEFAULT;
}
/** 積む案を本数の上限で切る（純）: 上限を越えた案は後回しの印（次の回に回す＝控えに残る） */
export function trimFinalCheckPlans(f: { plans: FinalCheckPlan[]; skips: FinalCheckSkip[] }, max: number): { plans: FinalCheckPlan[]; skips: FinalCheckSkip[] } {
  if (f.plans.length <= max) return f;
  return { plans: f.plans.slice(0, max), skips: [...f.skips, ...f.plans.slice(max).map((p): FinalCheckSkip => ({ switch: p.switch, why: `1回に ${max}本まで（次の回に回す）`, defer: true }))] };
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

// ─── 2027-01-02 作業員W2（出口の鎖の後ろ半分・統括役 01/02「fin-* の断りを消さない」「お金を使う前に後の関所を見る」） ───
// 理解の書面（直す前）:
//   見つけた所（本番の控え・12/31 朝〜01/02 朝の5回・「--add が断った」と出た 10本）:
//     4本は実は列に入っていた（--add を 90秒で打ち切っても、Windows では shell の下の node が生き残って後から依頼を書いた）。
//     4本は本当の断り（試験の OpenAI の晩の上限 2・作業ツリーが origin/main より 1個古い 2）だが、訳は出力の最後の1行（記録の途中の行・Node.js v…）に隠れた。
//     2本は跡が無い（依頼も断りの控え exam-refusals.jsonl も無い）。朝の1行 quality_daily auto_final_check_queue は名だけで、断った物を次に積み直す所が無く、
//     「1朝に2本まで」で後回しになった物も次の朝に順が上がらない（far-other・branch-split は 12/31 朝から4回続けて積めなかった）。
//     さらに、最後の確かめに通っても後の関所（表に行がある・今の段・段が効かない・影で負け・受け持ち表）で止まる物にも積んでいた（MINDSET_GAP_NEAR_ONLY に2回）。
//   ① 形＝分かれ道: 積む前に後の関所 → 止まる物は積まない（止めた）。積む1本ごとに 積んだ／断られた（訳あり）／打ち切り（積めたか分からない）／落ちた／
//      後回し（1朝の本数・回の時間の枠）に分かれ、どれも控え（conductor-marks/final-check-refusals.json）に合流する。次の回（朝に積めなかった物は
//      同じ日の晩の初めの回・晩なら次の朝）の planFinalChecks が控えの物を先に積み直す。積めた物は控えから消え、判定から外れた物は閉じた印と訳を残す
//   ② 前提＝入口は audit-night-results --apply（晩の初め 22:05・枠 5分／朝の回 4〜8時台・枠 10分）。出口は人と同じ exam-conductor --add。
//      例外: 打ち切りの後も --add が生きて依頼か断りを書く事がある＝打ち切りの後に少し待ち、列と断りの控えを見て分ける（同じ名の二重は --add の鍵が断る）
//   ③ 入れ物＝この純関数（分け・待ちの長さ・控えの足し・台帳の行・取り分）＋ audit-night-results（副作用）＋ exam-conductor の openaiAddGateOf（取り分を引く1か所）
//   ④ 言い直し: 最後の確かめは、断られても打ち切られても黙って消えない。名前・日・回数・訳・次に積み直す日を控えに残し、次の回に先に積み直す。
//      3回続けて積めない物（比べられないが2回続いた物はすぐ）は、訳と一緒に台帳（#2059）に1行出す。試験の OpenAI の晩の上限の中に、
//      まだ積めていない最後の確かめの分を先に取っておく（新しい上限は作らない）。

export type FinalCheckAddKind = "queued" | "refused" | "timeout" | "failed" | "deferred" | "held";
export const FINAL_CHECK_KIND_JA: Record<FinalCheckAddKind, string> = { queued: "積んだ", refused: "断られた", timeout: "打ち切り", failed: "落ちた", deferred: "後回し", held: "止めた" };
/** 積み直す（取り分を取っておく）種類。止めた（後の関所で止まる）は積み直さない＝取り分も取らない */
export const FINAL_CHECK_RETRY_KINDS: ReadonlySet<FinalCheckAddKind> = new Set<FinalCheckAddKind>(["refused", "timeout", "failed", "deferred"]);
/** 積む1本の結果（sec＝--add にかかった秒・後回しと止めたは null・alert＝回数を待たずに台帳へ） */
export type FinalCheckAddOutcome = { switch: string; label: string; kind: FinalCheckAddKind; why: string; sec: number | null; alert?: boolean };

/** 1本の --add の待ち（回の枠の残りから）。min より短くなる時は積まずに後回し（次の回へ） */
export const FINAL_CHECK_ADD_TIMEOUT = { minSec: 60, maxSec: 240, marginSec: 45, waitAfterSec: 30 } as const;
/** 回の枠（--frame-sec・係が audit-night-results を打ち切る秒）の既定＝晩の初めの回の 5分（朝の回は係が 600 を渡す） */
export const FINAL_CHECK_FRAME_SEC_DEFAULT = 300;
/** 3回続けて積めなかったら台帳に1行（統括役への知らせ） */
export const FINAL_CHECK_STUCK_AT = 3;
/** 知らせる台帳の行（最後の確かめを自動で積む仕事） */
export const FINAL_CHECK_LEDGER_ITEM = 2059;
/** 比べられなかった最後の確かめを積み直す上限（同じスイッチで合計の本数・統括役 01/02 (a)） */
export const FINAL_CHECK_RERUN_MAX = FINAL_CHECK_LIMITS.rerunMax;

/** --add の出力から断りの1行を拾う（純）。「積まない」を含む行を stderr → stdout の順に後ろから探す（Error: と時刻の頭は外す）。無ければ null */
export function addRefusalReasonOf(stdout: string, stderr: string): string | null {
  for (const s of [stderr, stdout]) {
    const lines = String(s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!/積まない/.test(lines[i])) continue;
      return lines[i].replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+/, "").replace(/^(?:Uncaught\s+)?Error:\s*/, "").slice(0, 240);
    }
  }
  return null;
}

/** 落ちた時の訳の1行（純）: Error の行 → 無ければ stderr の最後の意味のある行（Node.js v… と at … の行は外す）→ stdout の最後の行 */
export function addFailReasonOf(stdout: string, stderr: string): string {
  const err = String(stderr ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const e = err.find((l) => /^(?:\w*Error|Error)[:\s]/.test(l));
  if (e) return e.slice(0, 240);
  const meaningful = err.filter((l) => !/^Node\.js v\d/.test(l) && !/^at\s/.test(l) && !/^\^+$/.test(l));
  if (meaningful.length) return meaningful[meaningful.length - 1].slice(0, 240);
  const out = String(stdout ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return (out[out.length - 1] ?? "出力なし").replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+/, "").slice(0, 240);
}

/**
 * 1本の --add の結果を分ける（純）。status＝終わりの番号（打ち切りは null）・timedOut＝spawnSync の打ち切り（signal か ETIMEDOUT）・
 * queuedFile＝列か済みにその名の依頼がある（打ち切りの後に書かれた物も）・refusal＝断りの控え（exam-refusals.jsonl）にその名の行が始めた後にある
 */
export function finalCheckAddOutcomeOf(o: {
  plan: { switch: string; label: string }; status: number | null; timedOut: boolean; stdout: string; stderr: string; sec: number;
  queuedFile: boolean; refusal: { why: string } | null;
}): FinalCheckAddOutcome {
  const base = { switch: o.plan.switch, label: o.plan.label, sec: o.sec };
  const said = addRefusalReasonOf(o.stdout, o.stderr);
  if (o.queuedFile) return { ...base, kind: "queued", why: o.status === 0 ? "積んだ" : `--add は ${o.sec}秒で${o.timedOut ? "打ち切り" : `終わりの番号 ${o.status}`}だったが、依頼は列に入った` };
  if (o.refusal) return { ...base, kind: "refused", why: o.refusal.why.slice(0, 240) };
  if (said) return { ...base, kind: "refused", why: said };
  if (o.status === 0 && !o.timedOut) return { ...base, kind: "queued", why: "積んだ（終わりの番号 0・列の依頼はまだ見えない）" };
  if (o.timedOut || o.status == null) return { ...base, kind: "timeout", why: `--add が ${o.sec}秒で終わらない（打ち切り・依頼も断りの控えも無い＝次の回に列を見て積み直す・最後の行: ${addFailReasonOf(o.stdout, "").slice(0, 120)}）` };
  return { ...base, kind: "failed", why: `終わりの番号 ${o.status}: ${addFailReasonOf(o.stdout, o.stderr)}` };
}

/** 1本の --add の待ち（ミリ秒・純）。回の枠の残り（余白と打ち切りの後の待ちを引く）をこの1本に渡す（最大 maxSec）・minSec に届かなければ null＝後回し */
export function finalCheckAddTimeoutMs(o: { frameSec: number; startedMs: number; nowMs: number }): number | null {
  const L = FINAL_CHECK_ADD_TIMEOUT;
  const leftSec = o.frameSec - (o.nowMs - o.startedMs) / 1000 - L.marginSec - L.waitAfterSec;
  if (!(leftSec >= L.minSec)) return null;
  return Math.floor(Math.min(L.maxSec, leftSec)) * 1000;
}

/** 控えの1行（頼みの5つ: 名前＝switch と label・日＝firstDay〜lastDay・回数＝count・訳＝kind と why・次に積み直す日＝nextDay） */
export type FinalCheckRefusalRow = {
  switch: string; label: string; firstDay: string; lastDay: string; count: number; kind: FinalCheckAddKind; why: string; nextDay: string; sec: number | null;
  /** 台帳に行を出した時の回数（0＝まだ） */ reported: number;
  /** 回数を待たずに台帳へ（比べられないが2回続いた等） */ alert?: boolean;
  /** open＝積み直す・closed＝判定から外れた（訳は closedWhy・14日で消す） */ state: "open" | "closed"; closedWhy?: string;
  history: Array<{ day: string; kind: FinalCheckAddKind; why: string; sec: number | null; slot?: "朝" | "晩" }>;
};
export type FinalCheckRefusalLedger = { v: 1; updatedAt: string | null; rows: Record<string, FinalCheckRefusalRow> };
export const emptyFinalCheckLedger = (): FinalCheckRefusalLedger => ({ v: 1, updatedAt: null, rows: {} });

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 次に積み直す日（純）: 朝の回（JST 12時より前）に積めなかった物は同じ日の晩の初めの回・晩の回なら次の日の朝の回 */
export function nextRetryDayOf(day: string, nowMs: number): string {
  return new Date(nowMs + 9 * 3_600_000).getUTCHours() < 12 ? day : addDays(day, 1);
}

/**
 * 控えに1回分を足す（純）。積んだ＝行を消す・それ以外＝回数 +1・訳・次の日を更新（履歴は6件まで）。
 * close＝判定から外れた名と訳（行を閉じる・回数は残す）。閉じて14日たった行は消す。同じ日・同じ回（朝／晩）・同じ種類の2回目は数えない（同じ回を2度流した時）
 */
export function mergeFinalCheckOutcomes(ledger: FinalCheckRefusalLedger | null | undefined, outcomes: readonly FinalCheckAddOutcome[],
  o: { day: string; nowMs: number; close?: ReadonlyArray<{ switch: string; why: string }> }): FinalCheckRefusalLedger {
  const rows: Record<string, FinalCheckRefusalRow> = JSON.parse(JSON.stringify(ledger?.rows ?? {}));
  const nextDay = nextRetryDayOf(o.day, o.nowMs);
  const slot: "朝" | "晩" = nextDay === o.day ? "朝" : "晩";
  for (const x of outcomes) {
    if (x.kind === "queued") { delete rows[x.switch]; continue; }
    const prev = rows[x.switch];
    const live = prev && prev.state === "open" ? prev : null;
    const last = live ? live.history[live.history.length - 1] : undefined;
    const same = !!last && last.day === o.day && last.kind === x.kind && last.slot === slot;
    const count = (live?.count ?? 0) + (same ? 0 : 1);
    const history = same && live ? live.history : [...(live?.history ?? []), { day: o.day, kind: x.kind, why: x.why.slice(0, 120), sec: x.sec, slot }].slice(-6);
    rows[x.switch] = {
      switch: x.switch, label: x.label, firstDay: live?.firstDay ?? o.day, lastDay: o.day, count, kind: x.kind, why: x.why.slice(0, 240), nextDay, sec: x.sec,
      reported: live?.reported ?? 0, ...(x.alert || live?.alert ? { alert: true } : {}), state: "open", history,
    };
  }
  for (const c of o.close ?? []) {
    const r = rows[c.switch];
    if (r && r.state === "open" && !outcomes.some((x) => x.switch === c.switch)) rows[c.switch] = { ...r, state: "closed", closedWhy: c.why.slice(0, 160), lastDay: o.day };
  }
  for (const [k, r] of Object.entries(rows)) if (r.state === "closed" && Date.parse(`${o.day}T00:00:00Z`) - Date.parse(`${r.lastDay}T00:00:00Z`) >= 14 * 86_400_000) delete rows[k];
  return { v: 1, updatedAt: new Date(o.nowMs).toISOString(), rows };
}

/**
 * 台帳に出す行（純）: 開いた行で、
 *   積み直す種類（断られた・打ち切り・落ちた・後回し）は、回数が3に届いた物と、前に出してから3回増えた物（まだ積めない＝もう一度知らせる）。
 *   止めた（後の関所で止まる・統括役 01/02「積まない物は台帳に訳を残す」）と回数を待たない印（alert）は、まだ出していない物を1回だけ（毎朝同じ訳を重ねない）
 */
export function stuckFinalChecks(ledger: FinalCheckRefusalLedger | null | undefined, at: number = FINAL_CHECK_STUCK_AT): FinalCheckRefusalRow[] {
  return Object.values(ledger?.rows ?? {}).filter((r) => r.state === "open" && (((r.alert || r.kind === "held") && r.reported === 0)
    || (FINAL_CHECK_RETRY_KINDS.has(r.kind) && r.count >= at && (r.reported === 0 || r.count - r.reported >= at))))
    .sort((a, b) => b.count - a.count || a.switch.localeCompare(b.switch));
}
/** 台帳の1行（純・時刻は書かない＝呼ぶ側が頭に付ける） */
export function finalCheckStuckLine(r: FinalCheckRefusalRow): string {
  const kinds = new Map<string, number>();
  for (const h of r.history) kinds.set(FINAL_CHECK_KIND_JA[h.kind], (kinds.get(FINAL_CHECK_KIND_JA[h.kind]) ?? 0) + 1);
  const mix = [...kinds].map(([k, n]) => `${k} ${n}`).join("・");
  const retry = FINAL_CHECK_RETRY_KINDS.has(r.kind);
  const next = retry ? `次に積み直す日 ${r.nextDay}` : "止めた＝後の関所が通るまで積まない";
  const head = retry ? `${r.switch} の最後の確かめが ${r.count}回続けて積めない` : `${r.switch} の最後の確かめを積まない`;
  return `自動（最後の確かめ・#2059）: ${head}（${r.firstDay}〜${r.lastDay}・${mix}）。訳: ${r.why.slice(0, 140)}。${next}（名 ${r.label}・控え conductor-marks/final-check-refusals.json）`;
}

/** 控えの置き場（列の *.json は依頼として読まれるので exam-queue には置かない） */
export function finalCheckLedgerPath(cacheRoot: string): string { return join(cacheRoot, "conductor-marks", "final-check-refusals.json"); }
/** 控えを読む（無い・壊れた時は空） */
export function readFinalCheckLedger(path: string): FinalCheckRefusalLedger {
  try {
    const j = JSON.parse(readFileSync(path, "utf8")) as FinalCheckRefusalLedger;
    return j && j.v === 1 && j.rows && typeof j.rows === "object" ? j : emptyFinalCheckLedger();
  } catch { return emptyFinalCheckLedger(); }
}

/** 列（名の後ろ）・済み・結果のファイルの名に、その名の依頼があるか（純）。やり直し（-r2…）と分けた依頼（-p1…）も見る */
export function finalCheckLabelSeen(names: readonly string[], label: string): boolean {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("(?:^|-)" + esc + "(?:-r\\d+)?(?:-p\\d+)?\\.json(?:\\.claimed)?$");
  return names.some((n) => re.test(n));
}
/** 断りの控え（exam-refusals.jsonl の本文）から、その名の行で sinceMs より後の物の最後（純） */
export function refusalForLabelSince(text: string, label: string, sinceMs: number): { why: string; at: string } | null {
  let hit: { why: string; at: string } | null = null;
  for (const l of String(text ?? "").split(/\r?\n/)) {
    if (!l.includes(label)) continue;
    try {
      const j = JSON.parse(l) as { at?: string; label?: string; why?: string };
      if (j.label === label && typeof j.at === "string" && Date.parse(j.at) >= sinceMs) hit = { why: String(j.why ?? "断り（訳なし）"), at: j.at };
    } catch { /* 壊れた行は飛ばす */ }
  }
  return hit;
}

/**
 * ④ 試験の OpenAI の晩の上限の中の「最後の確かめの取り分」（純・realmiss-auto.realmissReserveUsd と同じ形）。
 *   控えの開いた行で積み直す種類（断られた・打ち切り・落ちた・後回し）のうち、その晩に積み直す物（次に積み直す日がその晩の日と同じか前・2日より古くない）で、
 *   その晩の名の依頼がまだ無い物の本数 × 1本の上限（昼の1日の本数 finalCheckPerDayMax まで）。最後の確かめの依頼そのもの（fin-）は 0。止める FINAL_CHECK_RESERVE=off
 */
export function finalCheckReserveUsd(x: { label: string; nightKey: string; env: Record<string, string | undefined>; names: readonly string[]; ledger: FinalCheckRefusalLedger | null | undefined }): { usd: number; why: string } {
  if ((x.env.FINAL_CHECK_RESERVE ?? "").trim().toLowerCase() === "off") return { usd: 0, why: "FINAL_CHECK_RESERVE=off" };
  if (/^fin-/.test(x.label)) return { usd: 0, why: "最後の確かめの依頼そのもの" };
  const minDay = addDays(x.nightKey, -2);
  const due = Object.values(x.ledger?.rows ?? {}).filter((r) => r.state === "open" && FINAL_CHECK_RETRY_KINDS.has(r.kind) && r.nextDay <= x.nightKey && r.lastDay >= minDay
    && !finalCheckLabelSeen(x.names, finalCheckLabelOf(r.switch, x.nightKey)));
  if (!due.length) return { usd: 0, why: "その晩に積み直す最後の確かめなし" };
  const n = Math.min(finalCheckPerDayMax(x.env, false), due.length); // 01/02 統括役の足し: 昼の1日の本数まで（既定 4・晩だけの時も上限の取り分はこの数で見る）
  return { usd: Number((n * FINAL_CHECK_LIMITS.capUsd).toFixed(2)), why: `その晩に積み直す最後の確かめ ${n}本がまだ列に無い（${due.slice(0, n).map((r) => r.switch).join(",")}）` };
}

/** (a) 最後の確かめの判定が「比べられない（基準の回が無い）」「比べた問題が少ない」か（純・統括役 01/02）。確かな悪化・悪化0 は入れない（悪化は作業員の直しへ） */
export function notComparableVerdict(verdict: string): boolean {
  return /^(?:比べられない|比べた問題が少ない)/.test(String(verdict ?? "").trim());
}

/**
 * (c②) 最後の確かめの結果を 24時間より後も使うか（純・統括役 01/02「fin- の結果は 7日読む・その間にそのスイッチのコードが変わっていたら使わない」）。
 *   ageMs＝結果からの時間・runHead＝流した版・changedFiles＝その版から今までに変わった、そのスイッチの名を読むファイル（null＝数えられない）
 */
export const FINAL_CHECK_RESULT_DAYS = 7;
export function finalCheckResultUsable(o: { ageMs: number; runHead: string | null; changedFiles: readonly string[] | null }): { use: boolean; why: string } {
  if (o.ageMs <= 24 * 3_600_000) return { use: true, why: "24時間以内" };
  if (o.ageMs > FINAL_CHECK_RESULT_DAYS * 86_400_000) return { use: false, why: `${FINAL_CHECK_RESULT_DAYS}日より前` };
  if (!o.runHead) return { use: false, why: "流した版が結果に無い（コードが変わったか分からない）" };
  if (o.changedFiles == null) return { use: false, why: "そのスイッチのコードが変わったか数えられない" };
  if (o.changedFiles.length) return { use: false, why: `流した版 ${o.runHead.slice(0, 9)} の後にそのスイッチのコードが変わった（${o.changedFiles.slice(0, 3).join("・")}${o.changedFiles.length > 3 ? ` ほか ${o.changedFiles.length - 3}` : ""}）` };
  return { use: true, why: `流した版 ${o.runHead.slice(0, 9)} から、そのスイッチのコードは変わっていない` };
}

/** (a) 比べられなかった最後の確かめの積み直しの候補（純）: claude_not_ok の名で、その名の Claude の組が全部「比べられない／比べた問題が少ない」の物 → 名と訳 */
export function finalCheckRerunOf(decisions: readonly FinalCheckDecisionLite[], groups: ReadonlyArray<{ switch: string; claude: boolean; verdict?: string }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of decisions) {
    if (d.code !== "claude_not_ok") continue;
    const cl = groups.filter((g) => g.switch === d.switch && g.claude);
    if (cl.length && cl.every((g) => notComparableVerdict(g.verdict ?? ""))) out.set(d.switch, cl.map((g) => String(g.verdict ?? "").split("（")[0]).join("・").slice(0, 80));
  }
  return out;
}

/**
 * 積む前に見る後の関所（純・統括役 01/02「お金を使う前に後の関所を見る」）。最後の確かめに通っても段が上がらない物は積まない。
 *   順: 段の表に行がある（段上げの書く所が書かない）→ 今の段が最初の段以上（autoOnWriteBlock）→ 段が効かない（stageUpHold）→ 本番の影で負け（shadowGateOf）→ 受け持ち表に行が無い
 *   2027-01-02 統括役（#2253）: 段が効かない物のうちコードの既定で on にできる物（codeDefaultOnable）は止めない＝通ったら「コードの既定で on 待ち」（出口の数の行が赤で出す）
 */
export function finalCheckHoldWhy(o: { hasRow: string | null; writeBlock: string | null; stageHold: string | null; shadow: string | null; duty: { ok: boolean; why: string } | null }): string | null {
  if (o.hasRow != null) return `段の表に行がもうある（${o.hasRow}）＝段上げの書く所は書かない・上げ下げは見張りと自動の段上げ`;
  if (o.writeBlock) return `今の段: ${o.writeBlock}`;
  if (o.stageHold && !codeDefaultOnable(o.stageHold)) return `段が効かない: ${o.stageHold}`;
  if (o.shadow) return `本番の影の比べ: ${o.shadow}`;
  if (o.duty && !o.duty.ok) return `受け持ち表に行が無い（${o.duty.why}）`;
  return null;
}

/** (c②) 「そのスイッチのコード」と見るファイル（純）: 名を含むファイルのうち本番のコード（app/）。名簿・受け持ち表・試験は外す（全部の名を持つので毎日変わる） */
export function switchCodeFilesOf(files: readonly string[]): string[] {
  return files.map((f) => f.replace(/^HEAD:/, "").replace(/\\/g, "/")).filter((f) => /^app\//.test(f) && !/__tests__\//.test(f)
    && !/^app\/lib\/(?:switch-stage|conductor-ownership)\.ts$/.test(f));
}

/** 台帳の行の次の手（next_step）の1行目の後ろに行を足す（純・1行目は今の一手のまま） */
export function prependLedgerLines(nextStep: string | null | undefined, lines: readonly string[]): string {
  const s = String(nextStep ?? "");
  if (!lines.length) return s;
  const i = s.indexOf("\n");
  const first = i < 0 ? s : s.slice(0, i), rest = i < 0 ? "" : s.slice(i + 1);
  return [first, ...lines, ...(rest ? [rest] : [])].join("\n");
}

/** ④ 積む前に作業ツリーを揃えるか（純）: 止める FINAL_CHECK_ALIGN=off・この作業ツリーの試験が流し中・対の後ろが待つ時は揃えない */
export function finalCheckAlignDecision(o: { env: Record<string, string | undefined>; claimedHere: boolean; pairPin: { pin: boolean; line: string } }): { go: boolean; why: string } {
  if ((o.env.FINAL_CHECK_ALIGN ?? "").trim().toLowerCase() === "off") return { go: false, why: "FINAL_CHECK_ALIGN=off" };
  if (o.claimedHere) return { go: false, why: "この作業ツリーの試験が流し中＝揃えない（試験の最中は早送りしない）" };
  if (o.pairPin.pin) return { go: false, why: o.pairPin.line || "対の後ろが待つ＝揃えない" };
  return { go: true, why: "揃える（早送りだけ）" };
}

/**
 * ④ 係の関所（exam-conductor の openaiAddGateOf）から1か所で呼ぶ形（控えを読む・realmissReserveFor と同じ形）。nightMs＝その依頼が流れる晩の時刻（gateNowMsOf）。
 *   読めない時は 0（今まで通り）。note＝関所の1行に足す注
 */
export function finalCheckReserveFor(o: { label: string; nightMs: number; env: Record<string, string | undefined>; names: readonly string[]; cacheRoot: string }): { usd: number; why: string; note: string } {
  try {
    const r = finalCheckReserveUsd({ label: o.label, nightKey: nightKeyOf(o.nightMs), env: o.env, names: o.names, ledger: readFinalCheckLedger(finalCheckLedgerPath(o.cacheRoot)) });
    return { ...r, note: r.usd > 0 ? `（最後の確かめの取り分 $${r.usd.toFixed(2)} を先に引いた上限・${r.why}・止める FINAL_CHECK_RESERVE=off）` : "" };
  } catch (e) { return { usd: 0, why: `数えられない（${e instanceof Error ? e.message.slice(0, 60) : String(e)}）`, note: "" }; }
}
