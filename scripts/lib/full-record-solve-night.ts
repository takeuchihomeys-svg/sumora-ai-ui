// scripts/lib/full-record-solve-night.ts — 全部の記録の物差しの夜の回（台帳 #1835 ①・#1682 ②）の純関数（LLM 0・DB の読みは文の判定の段の表だけ・本文は外に出さない）
//
// 2026-12-26 作業員W2（#1835 ①「文の一致・一手の一致の物差しを竹内さんの全部の番で毎朝」・KB 2c377b1d・統括役 16:46「あなたの分は今のまま #1835」）:
//   ① の詰まり: 朝の1行（full-record-solve.solveMorningLine）と数え（--summarize）は 12/26 朝にできたが、今のブレインに解かせる夜の回（--run）が無く、
//   「文」の欄は作る所が無かった＝窓の物差し reply_match_28d（n 51・竹内さんの最後の送信 12/20）が 1/15 ごろに 30番を切ると、竹内さんの番の文の一致は毎朝出なくなる。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手が3つ＝ 作る（scripts/full-record-solve-build.ts・今夜の番の表 plan-<晩>.json → 問題の置き場 problems-<晩>.json と番の表 run-<晩>.json・DB を読む・LLM 0）→
//      解く（brain-exam --problems=<置き場> --stage=brain --draft-ids=<竹内さんが返信した番> --no-judge・係の順番待ち・夜だけ・統括役の OK の晩から）→
//      行にする（scripts/full-record-solve.ts --collect・LLM 0・DB は見張りと同じ段の表 rollout_overrides の読みだけ）→ 数える（--summarize --write）→ 朝の1行の「文」と「返信か AIX か・種類・めがけた所」。
//      分かれ道は行にする所だけ（結果の無い問題・解けなかった・同じ晩の行がある）＝訳で数える・黙って捨てない
//   ② 前提: 番の表（run-<晩>.json）は問題の id・番の鍵・正解の写し・お客様の時刻だけ（本文・名前は持たない）。竹内さんの文は問題の置き場（伏せた物・.gitignore の外の exam-cache）にだけある。
//      例外: 結果の無い問題（止めた・落ちた）は行を書かない＝次の晩に選び直される／答案が null・誤り＝「解けなかった」行（一致の n に入れない）／
//      同じ番・同じ晩の行がもうある＝書かない（2回 --collect しても行は増えない）／番の表に無い id の結果＝数えるだけ
//   ③ 入れ物: 行は今の solves.jsonl の1行（番×晩）のまま＝形を変えない。文の判定は見張りと同じ読み（exam-writer-match.matchDraft＝line-watch-judge.judgeTurn・LLM 0）で
//      text は same／same_meaning／partial／different／no_draft の5つだけ。same・same_meaning＝当たり・partial・different・no_draft（竹内さんは返信したのにブレインが AIX で下書きが無い）＝外れ。
//      下書きの生成の失敗（試験の歯止め等）・こちらの通の後・竹内さんの文が無い・比べられない（na）＝null（測れない・0% と書かない）。返信の型 replyKind は下書きの closeKindOf
//   ④ 言い直し: 窓の物差しは本番の見張りとして並べるだけにし、竹内さんの全部の番（作り直せる 1,630番）を毎晩ずらして今のブレインに解かせ、
//      返信か AIX か・種類・めがけた所に加えて「文」も竹内さんの文と比べる（DeepSeek で解いた数は本番の Claude の一致ではない＝朝の1行に道を出す）
import { join } from "node:path";
import type { ExamSpec } from "../brain-exam-add";
import { closeKindOf } from "./guide-measure";
import { matchDraft } from "./exam-writer-match";
import { BRAIN_USD_PER_REP, DRAFT_USD_PER_REP } from "./exam-plan";
import { blockedTagOf } from "./exam-blocked-record";
import { FULL_RECORD_SOLVE_VERSION, SOLVE_COMPOSE_READ, SOLVE_DIR, SOLVE_PART_RE, rowProviderOf, solveBrainOf, solveKeyOf, solveNightEnvOf, solvePartOf, type SolveGold, type SolveGroup, type SolvePick, type SolveProvider, type SolveRow } from "./full-record-solve";
import type { BrainExamOutput } from "./brain-exam-score";
import { solveTmOfTrace, solveTmTrackedOf, type SolveGoldShape } from "./full-record-solve-both";
import { NO_BURST_KINDS, recutPlanOf, timeShiftOf, type ShiftMsg } from "./exam-time-shift";

export const SOLVE_PROBLEM_TYPE = "全部の記録の解き直し";
export const SOLVE_PROBLEM_SOURCE = "竹内さんの全部の記録（full-record/turns.jsonl・scripts/full-record-solve-build.ts・#1682 ②・#1835 ①）";
export const SOLVE_PROBLEM_ADDED_BY = "作業員W2 full-record-solve-build";
/** 昼（JST 9〜22時）に作ってよい問題の数（重い読みをしない＝試しだけ） */
export const SOLVE_BUILD_SAMPLE_MAX = 5;
/** brain-exam の下書きの段の印（ブレインが AIX を選んだので下書きを作らなかった）＝竹内さんは返信したのに AIX＝文は外れ（no_draft） */
export const SOLVE_DRAFT_BRAIN_AIX = "ブレインが AIX";

/**
 * 回の印（係の label・brain-exam の結果の名）。送り先ごとに分ける（統括役 12/26 21:5x の B）: DeepSeek＝frs-<晩>（今まで通り）・OpenAI＝frs-oa-<晩>。
 *   part（比べの回 pair 等）は印の後ろに付ける＝brain-exam の「同じ印の続きは前の送り先を継ぐ」に別の回が掛からない
 */
export const solveLabelOf = (night: string, provider: SolveProvider = "deepseek", part?: string | null) => `${provider === "openai" ? "frs-oa" : "frs"}-${night}${part ? `-${part}` : ""}`;
/** 番の表の印 → 送り先・晩・回の分け（solveLabelOf の逆・読めない印は null）。写す比べの回の copiedFrom.label から写す元の番の表を引く（2027-01-02 作業員W2・#2247） */
export function solveLabelPartOf(label: string): { provider: SolveProvider; night: string; part: string | null } | null {
  const m = /^(frs-oa|frs)-(\d{4}-\d{2}-\d{2})(?:-([a-z0-9]{1,12}))?$/.exec(String(label ?? ""));
  return m ? { provider: m[1] === "frs-oa" ? "openai" : "deepseek", night: m[2], part: m[3] ?? null } : null;
}
/** 回の分け（比べの回 pair・本の回の続きなど・英小文字と数字 1〜12字）。空＝その晩の本の回。正本は ./full-record-solve（--plan の読み込みを増やさないため・2026-12-26 作業員W2 が移した） */
export { SOLVE_PART_RE, solvePartOf }; // 上の import の名をそのまま出す（re-export だけでは下の parseSolveRun が読めない）
const partTail = (part?: string | null) => (part ? `-${part}` : "");
/** 問題の id（fr-YYMMDD-NNN・spec.json の q 番号とぶつからない＝exam-problems-file の注の fr- の頭） */
export const solveProblemIdOf = (night: string, i: number) => `fr-${night.replace(/-/g, "").slice(2)}-${String(i + 1).padStart(3, "0")}`;
export const solveProblemsFileOf = (root: string, night: string, provider: SolveProvider = "deepseek", part?: string | null) => join(SOLVE_DIR(root, provider), `problems-${night}${partTail(part)}.json`);
export const solveRunFileOf = (root: string, night: string, provider: SolveProvider = "deepseek", part?: string | null) => join(SOLVE_DIR(root, provider), `run-${night}${partTail(part)}.json`);
/** 2027-01-01 統括役（#2247・KB 84c4a643 動線を整える）: 積む1行を画面だけでなく置き場にも残す（画面の切りや流れで失わない・人が写し直さない） */
export const solveAddFileOf = (root: string, night: string, provider: SolveProvider = "deepseek", part?: string | null) => join(SOLVE_DIR(root, provider), `add-${night}${partTail(part)}.txt`);
/** 置き場の番の表の名 → 晩と part（run-<晩>.json・run-<晩>-<part>.json・ほかは null） */
export function solveRunNameOf(file: string): { night: string; part: string | null } | null {
  const m = /^run-(\d{4}-\d{2}-\d{2})(?:-([a-z0-9]{1,12}))?\.json$/.exec(file);
  return m ? { night: m[1], part: m[2] ?? null } : null;
}
const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^fr-\d{6}-\d{3}$/;

// ─── 作る ──────────────────────────────────────────────────────────────────────
/** 下書きの段を回す番（竹内さんが返信した番＝文を比べる番。約束 2段 も返信の文） */
export const solveDraftWanted = (g: SolveGold) => g.route === "reply";

/** 問題の形（brain-exam-add の ExamSpec の id なし・spec.json には足さない）。正解は竹内さんの一手の符号（solveGoldOf の accept）・場面と組は札に・why は札だけ（本文なし） */
/**
 * 2027-01-02 作業員W2（台帳 #2254・竹内さんの決め 67e3adcf・問い 41210539＝ア「切り直して残す」）:
 *   お客様の通の後にこちらが追いかけて送った番（追客）・ほかの人が先に返した番（no_burst＝exam-time-shift の after_other・followup）は外さず、
 *   正解の直前のこちらの通の後で切り直す（afterOurs＝間のこちらの通を場面に残す・brain-exam-add の sceneSliceOf）。切れはそのこちらの通の時刻
 *   （recutPlanOf と同じ・9dccfaf1f の下見の形）。正解の送信の直前で切らない訳: 押した AIX の記録（aix_usage_logs）は送信より前に付くので、正解の一手が材料に漏れる。
 *   そのため、こちらの通から正解までの時の空きは場面に出ない（今＝こちらの通の時刻）。止める EXAM_SOLVE_RECUT=off（今までの切れ＝お客様の通のまま）
 *   理解の書面（決まり8）: ①形＝分かれ道（作る手の中で、切れの後に正解より前のこちらの通があるか）②前提＝切れの前後・正解の時刻・間の通（お客様の通は入らない＝切れはお客様の最後の通）
 *   ③入れ物＝spec.afterOurs（今ある印）と番の表の cutAt・recut（足した欄・読む所は無くても崩れない）④言い直し「外さずに、こちらの通の後の番として解かせる」
 */
export type SolveRecut = { at: string; afterOurs: true; kind: "after_other" | "followup" };
export const solveRecutOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean => (env.EXAM_SOLVE_RECUT ?? "").trim().toLowerCase() !== "off";
/** 切り直しの案（純関数）。custAt＝お客様の最後の通・goldAt＝竹内さんの送信・between＝その間の通（送信者と時刻だけ） */
export function solveRecutOf(custAt: string, goldAt: string, between: ReadonlyArray<ShiftMsg>): SolveRecut | null {
  const ts = timeShiftOf({ cutAt: custAt, goldAt, msgs: between });
  if (!NO_BURST_KINDS.has(ts.kind)) return null;
  const rc = recutPlanOf({ cutAt: custAt, goldAt, msgs: between, kind: ts.kind });
  return rc && rc.afterOurs ? { at: rc.at, afterOurs: true, kind: ts.kind === "followup" ? "followup" : "after_other" } : null;
}
export function solveSpecOf(p: SolvePick, o: { fullConv: string; custAt: string; afterOurs?: boolean }): Omit<ExamSpec, "id"> {
  const why = `全部の記録の解き直し（場面 ${p.scene ?? "なし"}・${p.group === "hold" ? "取っておいた組" : "当てる組"}・${p.why === "new" ? "まだ解いていない番" : p.why === "other_ref" ? "ほかの版で解いた番" : "今の版で解いた番"}）: 正解は竹内さんの一手 ${p.gold.accept.join("|")}（#1682・#1835 ①・KB 2c377b1d）`;
  const tags = ["全部の記録", "竹内さんの番", "書き手:竹内さん", ...(p.scene ? [`場面:${p.scene}`] : []), `組:${p.group}`];
  return { conv: o.fullConv, at: o.custAt, type: SOLVE_PROBLEM_TYPE, accept: [...p.gold.accept], mustNot: [], why, tags: o.afterOurs ? [...tags, "こちらの通の後"] : tags, stage: "brain", source: SOLVE_PROBLEM_SOURCE, addedBy: SOLVE_PROBLEM_ADDED_BY, ...(o.afterOurs ? { afterOurs: true } : {}) } as Omit<ExamSpec, "id">;
}
/** 作る前の自己点検（会話・正解・お客様の時刻が送信より前） */
export function solveSpecProblemOf(s: Pick<ExamSpec, "conv" | "at" | "accept">, sendAt: string): string | null {
  if (!s.conv || !s.at || !s.accept?.length) return "会話・時刻・正解のどれかが無い";
  const a = Date.parse(s.at), b = Date.parse(sendAt);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return "時刻が読めない";
  if (a > b) return "お客様の時刻が竹内さんの送信より後";
  return null;
}

export type SolveRunItem = { id: string; key: string; conv: string; at: string; custAt: string; scene: string | null; group: SolveGroup; why: SolvePick["why"]; gold: SolveGold; draft: boolean; /** 2027-01-02 #2254: 切り直した番だけ（切れの時刻と種類） */ cutAt?: string; recut?: SolveRecut["kind"] };
export type SolveRun = {
  v: string; night: string; ref: string; label: string; problemsFile: string; at: string; picks: number; sample: number | null; items: SolveRunItem[]; skipped: Record<string, number>;
  /** 解く送り先（無い＝今までの番の表＝DeepSeek）と回の分け（比べの回 pair・無い＝本の回）・比べの元（copy-from の送り先と番の表の印） */
  provider?: SolveProvider; part?: string | null; copiedFrom?: { provider: SolveProvider; label: string } | null;
};
export const solveRunItemOf = (id: string, p: SolvePick, custAt: string, rc: SolveRecut | null = null): SolveRunItem => ({
  id, key: p.key, conv: p.conv, at: p.at, custAt, scene: p.scene, group: p.group, why: p.why, gold: p.gold, draft: solveDraftWanted(p.gold), ...(rc ? { cutAt: rc.at, recut: rc.kind } : {}),
});
/** 番の表（run-<晩>.json）の読み。形の崩れ（晩・id・鍵・正解）は訳を返す＝黙って0問にしない */
export function parseSolveRun(raw: unknown): { run: SolveRun | null; why: string | null } {
  const r = raw as SolveRun | null;
  if (!r || typeof r !== "object") return { run: null, why: "番の表が読めない" };
  if (!NIGHT_RE.test(String(r.night)) || typeof r.label !== "string" || typeof r.ref !== "string" || !Array.isArray(r.items)) return { run: null, why: "番の表の頭（晩・印・版・番）が崩れている" };
  if (r.provider != null && r.provider !== "deepseek" && r.provider !== "openai") return { run: null, why: `番の表の送り先が読めない（${String(r.provider)}）` };
  if (r.part != null && !SOLVE_PART_RE.test(String(r.part))) return { run: null, why: `番の表の回の分けが読めない（${String(r.part)}）` };
  // 印は送り先と回の分けから決まる物と同じ（違う＝別の送り先の結果を読む・同じ印の続きで送り先が継がれる）
  if (r.label !== solveLabelOf(r.night, rowProviderOf(r), r.part ?? null)) return { run: null, why: `番の表の印が送り先と合わない（${r.label}・送り先 ${rowProviderOf(r)}）` };
  const ids = new Set<string>();
  for (const it of r.items) {
    if (!it || !ID_RE.test(String(it.id)) || typeof it.key !== "string" || it.key !== solveKeyOf({ conv: it.conv, at: it.at }) || !it.gold || !Array.isArray(it.gold.accept)) return { run: null, why: `番の表の行が崩れている（${String(it?.id ?? "?")}）` };
    if (ids.has(it.id)) return { run: null, why: `番の表の id が重なっている（${it.id}）` };
    ids.add(it.id);
  }
  return { run: r, why: null };
}

/**
 * 解く回の brain-exam の引数（係の --cmd に入れる・置き場の道に空白があるので引用符で包む＝係の splitCmdArgs が1つの引数にする）。
 *   2026-12-27 作業員W2（#1698・統括役 12/27 08:5x の決め ①）: --only に番の表の全部の id。係の下ごしらえ（scripts/lib/exam-near-prep.ts jobExamCallsOf）は
 *   brain-exam の --only の問題だけを拾う＝--problems だけの行は「問題が決まっていない」で外れ、12/26 の晩の frs の5本は全部の問題で鍵が要る読みが欠けた。
 *   brain-exam は --problems の問題を --only で絞るだけ（同じ問題・同じ数）
 */
export function solveExamArgsOf(run: Pick<SolveRun, "label" | "problemsFile" | "items">): string[] {
  const draftIds = run.items.filter((x) => x.draft).map((x) => x.id);
  return [
    "scripts/brain-exam.ts", `--label=${run.label}`, `--problems="${run.problemsFile}"`, `--only=${run.items.map((x) => x.id).join(",")}`, "--stage=brain",
    ...(draftIds.length ? [`--draft-ids=${draftIds.join(",")}`] : []), "--no-judge", "--repeat=1", "--conv=auto",
  ];
}
/** 下書きの段の上乗せ（1回）＝係の見込みと同じ（exam-plan の DRAFT_USD_PER_REP − BRAIN_USD_PER_REP・下書きの1回の分） */
export const SOLVE_DRAFT_ADDON_USD = Math.max(0, Math.round((DRAFT_USD_PER_REP - BRAIN_USD_PER_REP) * 10_000) / 10_000);
/** 費用の見込み: ブレインの段は1番の実額（中央・p90）×番、下書きの段は上乗せ×返信の番（高めは上乗せの2倍）。係の上限の目安＝高めの 1.25倍を 0.1 刻みで上へ（最低 $0.5） */
export function solveRunCostOf(items: ReadonlyArray<Pick<SolveRunItem, "draft">>, brain: { perTurn: number | null; p90: number | null }): { usd: number | null; hi: number | null; capUsd: number | null } {
  if (brain.perTurn == null || !items.length) return { usd: null, hi: null, capUsd: null };
  const n = items.length, d = items.filter((x) => x.draft).length;
  const usd = Math.round((n * brain.perTurn + d * SOLVE_DRAFT_ADDON_USD) * 100) / 100;
  const hi = Math.round((n * (brain.p90 ?? brain.perTurn) + d * SOLVE_DRAFT_ADDON_USD * 2) * 100) / 100;
  return { usd, hi, capUsd: Math.max(0.5, Math.ceil(hi * 1.25 * 10) / 10) };
}
/**
 * 係の順番待ちに積む1行（統括役の OK の晩に流す・夜だけ・送り先の env（既定 DeepSeek だけ・OpenAI は番の表の送り先が openai の時だけ）・上限つき）。積むのは人（この台本は積まない）。
 *   2026-12-27（#1698・統括役 08:5x の決め ②）: env に写しの日 EXAM_DB_SNAPSHOT_DAY=<晩>。写しの日は JST 4時で変わる＝12/26 の晩は本の回・pair が 12-26、
 *   r1・r2（05:35〜）が 12-27 で流れた。晩の全部の回と下ごしらえを同じ写しの日にする（下ごしらえで作った頼みの日と流す回の日をずらさない）
 */
/**
 * 積む1行の並び（係の --priority・小さいほど先・既定 5）。2027-01-02 作業員W2（#2249 ⑤・統括役 01/02 0時台）: 毎晩の OpenAI の2つ目の目（night-oa・8）と夜の基準（night-base・9）の後ろ。
 *   既定の 5 だと大きい解き直しの回が毎晩の回より先に流れ、先に $30 前後を使うと毎晩の回が自分の上限 $10 を越えたと見て回の頭で止まる恐れ（01/01 の晩の8本は統括役が手で 10 にした）。
 *   係は待った時間で並びを下げる（6時間ごとに 1・exam-conductor-core の effectivePriority）＝毎晩の回より6時間以上前に積むと同じ並びになる（晩に積む物）
 */
export const SOLVE_QUEUE_PRIORITY = 10;
export function solveQueueCmdOf(run: Pick<SolveRun, "label" | "problemsFile" | "items" | "provider" | "night">, o: { cwd: string; capUsd: number; owner?: string; carryEnv?: Readonly<Record<string, string>> }): string {
  const inner = solveExamArgsOf(run).join(" ").replace(/"/g, '\\"');
  const carry = rowProviderOf(run) === "openai" ? (o.carryEnv ?? {}) : {};
  const env = Object.entries({ ...solveNightEnvOf(rowProviderOf(run)), EXAM_DB_SNAPSHOT_DAY: run.night, ...carry }).map(([k, v]) => `${k}=${v}`).join(",");
  return `npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --night --runner=cmd --label=${run.label} --owner=${o.owner ?? "作業員W2"} --cwd="${o.cwd}" --cap-usd=${o.capUsd} --priority=${SOLVE_QUEUE_PRIORITY} --env=${env} --cmd="${inner}"`;
}

/**
 * 2027-01-01 統括役（#2247・KB 84c4a643・efe7e41d）: 竹内さんの OpenAI の足し（EXAM_OPENAI_EXTRA_NIGHT_USD）と晩の上限（EXAM_OPENAI_NIGHT_CAP_USD）を、
 *   作る時の env に付けていれば積む1行の env にも写す。brain-exam は回の頭でも余りの関所（EXAM_PROVIDER_AUTO=on）を通すので、積む時だけ足しがあっても
 *   回の頭で「今夜の残り $0」と止まる（01/01 の晩は手で書き足した）。OpenAI の回だけ・数の値だけ（0 より大きい数・それ以外は写さない）。env は書き換えない（その回の1行に付けるだけ）。
 */
export const SOLVE_CARRY_ENV_NAMES = ["EXAM_OPENAI_NIGHT_CAP_USD", "EXAM_OPENAI_EXTRA_NIGHT_USD"] as const;
export function solveCarryEnvOf(env: Readonly<Record<string, string | undefined>>, provider: SolveProvider): Record<string, string> {
  if (provider !== "openai") return {};
  const out: Record<string, string> = {};
  for (const k of SOLVE_CARRY_ENV_NAMES) { const v = String(env[k] ?? "").trim(); if (/^\d+(\.\d+)?$/.test(v) && Number(v) > 0) out[k] = v; }
  return out;
}

// ─── 行にする ───────────────────────────────────────────────────────────────────
export type SolveText = "same" | "same_meaning" | "partial" | "different" | "no_draft";
export type SolveDraftIn = { text?: string | null; skipped?: string | null } | null | undefined;
/** 竹内さんの文（問題の staffText・通の区切りは「\n―\n」・AIX の通【AIX】は入れない＝手打ちの文だけ） */
export function solveStaffTextsOf(staffText: string | null | undefined): string[] {
  return String(staffText ?? "").split(/\n―\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("【AIX】"));
}
/** 文の判定（竹内さんが返信した番だけ・見張りと同じ読み）。null＝測れない（n に入れない） */
export function solveTextOf(gold: SolveGold, draft: SolveDraftIn, staffTexts: ReadonlyArray<string>, o: { skippedNote?: string | null } = {}): SolveText | null {
  if (gold.route !== "reply" || o.skippedNote || !draft) return null;
  const tx = String(draft.text ?? "").trim();
  if (!tx) return String(draft.skipped ?? "").trim() === SOLVE_DRAFT_BRAIN_AIX ? "no_draft" : null;
  if (!staffTexts.length) return null;
  const v = matchDraft(tx, staffTexts).verdict;
  return v === "same" || v === "same_meaning" || v === "partial" || v === "different" ? v : null;
}

/** brain-exam の結果の行のうち読む所（答案・下書き・誤り・道） */
export type SolveResultIn = {
  id: string; rep?: number | null; model?: string | null; brain?: Record<string, unknown> | null; error?: string | null; draft?: (NonNullable<SolveDraftIn> & { code?: string | null }) | null; draftSkippedNote?: string | null;
  /** brain-exam の答案の送り先の版（examProfileVersions・OpenAI の係だけ版が入る・DeepSeek は null）。無い＝古い答案＝番の表の送り先を信じる */
  profiles?: { brain?: string | null; writer?: string | null } | null;
  /** 2027-01-02 作業員W2（#2247）: 答案の trace（brain-exam の TRACE_KEYS・two_message_plan_digest＝ブレインの組）。無い＝古い答案 */
  trace?: Record<string, unknown> | null;
};
export const SOLVE_COLLECT_SKIP = {
  noResult: "結果が無い（次の晩に選び直す）",
  /** 2027-01-02 作業員W2（#2247・統括役 01/02 0時台「items に結果の無い番（外した番）を 外した（no_burst・今夜の係から外した）の訳で数える」）: 表の写しで no_burst の番に結果が無い時 */
  dropped: "外した（no_burst・今夜の係から外した）",
  sameNight: "同じ晩の行がもうある",
  notInRun: "番の表に無い id の結果",
  otherProvider: "答案の送り先が番の表と違う（混ぜない）",
} as const;
/** 答案の送り先が番の表の送り先と合うか（OpenAI の回＝ブレインも書き手も版がある・DeepSeek の回＝どちらも版が無い・版の欄が無い古い答案は合うとみる） */
export function resultProviderOk(provider: SolveProvider, r: Pick<SolveResultIn, "profiles">): boolean {
  const p = r.profiles;
  if (!p || typeof p !== "object") return true;
  return provider === "openai" ? !!p.brain && !!p.writer : !p.brain && !p.writer;
}
/**
 * 2026-12-27 作業員W2（#1698・#1835・統括役 12/27 08:1x「--collect の前に、欠けた問題を数から外すか印を付けてください」）: brain-exam の <label>.matmiss.json の読み（純関数）。
 *   12/26 の晩の OpenAI の回は古い版の係（下ごしらえなし）で流れ、本の回 34/34・r1 38/38・r2 37/37 の全部の問題で近い竹内さんの番・番の形の読みが欠けた（比べの回 pair は DeepSeek で先に流れた番＝欠け 0）。
 *   has＝記録がある（写しを使った回・欠け 0 でも書く）・of(id)＝その問題の欠けた回（記録に無い問題は 0・「?」は問題が分からない欠けで数えない）。形の違う物・無い＝has false（記録なし＝印を付けない）
 */
export function solveMatMissOf(file: unknown): { has: boolean; of: (id: string) => number; names: (id: string) => string[] | null; named: boolean; skip: number; problems: number; composeOnly: number } {
  const none = { has: false, of: () => 0, names: () => null, named: false, skip: 0, problems: 0, composeOnly: 0 };
  if (!file || typeof file !== "object" || Array.isArray(file)) return none;
  const f = file as { skip?: unknown; byProblem?: unknown; byProblemName?: unknown };
  const by: Record<string, number> = {};
  if (f.byProblem && typeof f.byProblem === "object" && !Array.isArray(f.byProblem)) {
    for (const [k, v] of Object.entries(f.byProblem as Record<string, unknown>)) { const n = Number(v); if (k && k !== "?" && Number.isFinite(n) && n > 0) by[k] = n; }
  }
  // 2026-12-27（#1698・統括役 08:5x）: 問題ごとの欠けた読みの名（byProblemName・#1698 頼み5 の brain-exam から）。名の記録が無い回は names＝null（書き方の例だけの番を数えられない）
  const byName: Record<string, string[]> = {};
  const named = !!f.byProblemName && typeof f.byProblemName === "object" && !Array.isArray(f.byProblemName);
  if (named) {
    for (const [k, v] of Object.entries(f.byProblemName as Record<string, unknown>)) {
      if (!by[k] || !v || typeof v !== "object" || Array.isArray(v)) continue;
      const ns = Object.entries(v as Record<string, unknown>).filter(([n, c]) => n && Number(c) > 0).map(([n]) => n).sort();
      if (ns.length) byName[k] = ns;
    }
  }
  const skip = Number(f.skip);
  return {
    has: true, of: (id: string) => by[id] ?? 0, names: (id: string) => (named && by[id] ? byName[id] ?? [] : null), named,
    skip: Number.isFinite(skip) && skip > 0 ? skip : 0, problems: Object.keys(by).length,
    composeOnly: Object.values(byName).filter((ns) => ns.length > 0 && ns.every((n) => n === SOLVE_COMPOSE_READ)).length,
  };
}
/**
 * 2026-12-27 作業員W2（#1835・統括役 12/27 08:5x の決め「歯止めで止めた番の印・止まった段に頼る物差しだけ数えから外す」）: 試験の歯止めで止めた呼び出しの問題ごとの名札。
 *   読む物は2つ（どちらも純関数・本文は持たない＝id と名札と数だけ）:
 *   ・solveBlockedOf: brain-exam の <label>.blocked.json（今の版の brain-exam が問題ごとに書く・止まり 0 でも書く）
 *   ・solveBlockedOfLog: 係の口 exam-queue/results/<label>.out.log（.blocked.json の無い回＝12/26 の晩・古い brain-exam の作業ツリー）。
 *     レーンごとに、⛔ の行の直前の会話の頭8字（レーンの頭の行「レーン（…）: YUMA2（d040f80a…）」で決める）を見て、そのレーンの次の結果の行（[YUMA2] ○ <id>#1）の問題に付ける
 *     （exam-preflight の網の null と同じ結び方）。最後の「=== … brain-exam.ts」の回だけ・終わりの「テストの歯止めで止めた呼び出し」の一覧（同じ行の繰り返し）は数えない
 *   has＝記録がある（終わりまで流れた回の口・止めた 0 回も記録）。unassigned＝問題に当てられなかった ⛔ の数（0 でない時は印が足りない＝朝の1行に出す）
 */
export type SolveBlocked = { has: boolean; byProblem: Record<string, Record<string, number>>; total: number; unassigned: number; src: "json" | "log" | "none" };
const BLOCKED_NONE: SolveBlocked = { has: false, byProblem: {}, total: 0, unassigned: 0, src: "none" };
const tagCounts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) { const n = Number(c); if (k && Number.isFinite(n) && n > 0) out[k] = n; }
  return out;
};
export function solveBlockedOf(file: unknown): SolveBlocked {
  if (!file || typeof file !== "object" || Array.isArray(file)) return BLOCKED_NONE;
  const f = file as { byProblem?: unknown; total?: unknown; unassigned?: unknown };
  const byProblem: Record<string, Record<string, number>> = {};
  if (f.byProblem && typeof f.byProblem === "object" && !Array.isArray(f.byProblem)) {
    for (const [id, v] of Object.entries(f.byProblem as Record<string, unknown>)) { const c = tagCounts(v); if (id && Object.keys(c).length) byProblem[id] = c; }
  }
  const n = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; };
  return { has: true, byProblem, total: n(f.total), unassigned: n(f.unassigned), src: "json" };
}
export function solveBlockedOfLog(text: string): SolveBlocked {
  const all = String(text ?? "").split(/\r?\n/);
  let start = 0;
  for (let i = 0; i < all.length; i++) if (all[i].startsWith("=== ") && /brain-exam\.ts/.test(all[i])) start = i;
  const lines = all.slice(start);
  const doneAt = lines.findIndex((l) => /／止めた \d+回/.test(l)); // 試験の終わりの数の行（止めた 0 回でも出る）＝終わりまで流れた回
  if (doneAt < 0) return BLOCKED_NONE;
  const listAt = lines.findIndex((l) => l.includes("テストの歯止めで止めた呼び出し"));
  const end = listAt >= 0 && listAt < doneAt ? listAt : doneAt;
  const laneOf = new Map<string, string>();
  const lh = lines.find((l) => l.startsWith("レーン（"));
  if (lh) for (const m of lh.matchAll(/(YUMA\d*)（([0-9a-f]{8})/g)) laneOf.set(m[2], m[1]);
  const pending = new Map<string, string[]>();
  const byProblem: Record<string, Record<string, number>> = {};
  let lastConv = "", total = 0;
  for (let i = 0; i < end; i++) {
    const l = lines[i];
    const c = /"conversationId":"([0-9a-f]{8})/.exec(l) ?? /conv=([0-9a-f]{8})/.exec(l);
    if (c) lastConv = c[1];
    // 行の頭の ⛔ だけ（noteTestBlocked の1行目）。例外の口の「  cause: LlmTestBlockedError: [llm-test-mode] ⛔ …」は同じ1回の繰り返し＝数えない（12/26 の pair の 573行目）
    if (l.startsWith("[llm-test-mode] ⛔")) {
      total++;
      const tag = blockedTagOf(l); // brain-exam の <label>.blocked.json と同じ読み（scripts/lib/exam-blocked-record.ts）
      const lane = laneOf.size ? laneOf.get(lastConv) ?? "?" : "*";
      pending.set(lane, [...(pending.get(lane) ?? []), tag]);
      continue;
    }
    // 結果の行（brain-exam の「[<レーン>] ○|✕ <問題>#<回> …」・1本の時はレーンの頭なし）。区切り待ちの行（「[YUMA3] DB の読みの区切り待ち…→ <問題>#1」）は印が無い＝当てない
    const r = /^(?:\[([^\]\s]+)\]\s+)?[○✕]\s+([A-Za-z0-9_-]+)#\d+/.exec(l);
    if (!r) continue;
    const lane = laneOf.size ? r[1] ?? "?" : "*";
    const ps = pending.get(lane);
    if (!ps?.length) continue;
    const m = (byProblem[r[2]] ??= {});
    for (const t of ps) m[t] = (m[t] ?? 0) + 1;
    pending.set(lane, []);
  }
  let unassigned = [...pending.values()].reduce((a, ps) => a + ps.length, 0);
  // 試験の終わりの数（llm_usage_logs と控えの多い方）より ⛔ の行が少ない＝問題に当てられない止まりがある（行に出ない分は unassigned に足して total を揃える）
  const harness = Number(/／止めた (\d+)回/.exec(lines[doneAt])?.[1]);
  if (Number.isFinite(harness) && harness > total) { unassigned += harness - total; total = harness; }
  return { has: true, byProblem, total, unassigned, src: "log" };
}
/** 問題の止めた名札（並べて重ねない）。記録の無い回は null（行に欄を持たない） */
export const solveBlockedTagsOf = (b: SolveBlocked, id: string): string[] | null => (b.has ? Object.keys(b.byProblem[id] ?? {}).sort() : null);
/** 書いた行に揃える印（どれも問題 id から・渡さない欄は触らない）。matMissNames と blocked の null は「欄を持たない」 */
export type SolveRemark = { matMiss?: (id: string) => number; matMissNames?: (id: string) => string[] | null; blocked?: (id: string) => string[] | null; m8?: (id: string) => boolean };
/**
 * もう書いた行に印を付け直す（純関数・solves.jsonl の文）。番の表と同じ晩・同じ送り先で、番の表の番の行だけ、渡した欄（材料の欠け matMiss・欠けた読みの名 matMissNames・止めた名札 blocked）を問題 id から揃える。
 *   ほかの行と読めない行は文のまま残す（並びも同じ）・2回流しても変わらない（changed 0）。null の欄は消す（記録に名が無い＝欄を持たない）
 */
export function remarkSolveLines(text: string, run: Pick<SolveRun, "night" | "items" | "provider">, fields: SolveRemark): { text: string; changed: number; seen: number } {
  const provider = rowProviderOf(run);
  const idOfKey = new Map(run.items.map((x) => [x.key, x.id] as const));
  let changed = 0, seen = 0;
  const lines = String(text ?? "").split(/\r?\n/);
  const out = lines.map((line) => {
    if (!line.trim()) return line;
    let r: unknown;
    try { r = JSON.parse(line); } catch { return line; }
    if (!r || typeof r !== "object" || Array.isArray(r)) return line;
    const row = r as Record<string, unknown> & { night?: unknown; key?: unknown; provider?: string | null };
    if (row.night !== run.night || rowProviderOf(row) !== provider || typeof row.key !== "string") return line;
    const id = idOfKey.get(row.key);
    if (!id) return line;
    seen++;
    const next: Record<string, unknown> = { ...row };
    if (fields.matMiss) next.matMiss = fields.matMiss(id);
    for (const k of ["matMissNames", "blocked"] as const) {
      const f = fields[k];
      if (!f) continue;
      const v = f(id);
      if (v == null) delete next[k]; else next[k] = v;
    }
    // 2027-01-02 作業員W2（#2247）: 本番の M8 と同じ番の印（true の時だけ持つ・false は欄を消す）
    if (fields.m8) { if (fields.m8(id)) next.m8 = true; else delete next.m8; }
    const same = (k: string) => JSON.stringify(row[k]) === JSON.stringify(next[k]);
    if (same("matMiss") && same("matMissNames") && same("blocked") && same("m8")) return line;
    changed++;
    return JSON.stringify(next);
  });
  return { text: out.join("\n"), changed, seen };
}
/** 名の並びの欄（null＝記録なし＝欄を持たない・[]＝記録あり・名なし） */
const optList = <K extends "matMissNames" | "blocked">(k: K, v: string[] | null): Partial<Record<K, string[]>> => (v == null ? {} : ({ [k]: v } as Partial<Record<K, string[]>>));
/**
 * 結果 → 行（純関数）。番の表の問題ごとに最初の回（rep の小さい物）だけを読む。答案が null か誤りの問題は「解けなかった」行（brain null・err）。
 *   文は竹内さんが返信した番だけ（solveTextOf）・返信の型は下書きの closeKindOf・費用は問題ごとの実額（cost.json の byTag）。本文は行に入れない（札と数だけ）。
 *   matMissOf（12/27 #1698）: 材料の欠けの記録がある回だけ渡す＝行に matMiss（欠けた回・0＝欠けなし）。渡さない＝記録なし＝行に欄を持たない（今までの形）
 *   matMissNamesOf・blockedOf（12/27 #1698・#1835）: 欠けた読みの名・止めた名札。null を返す問題は欄を持たない（記録なし）
 *   2027-01-02 作業員W2（#2247 ②）: ブレインの組＝答案の trace.two_message_plan_digest を brain.tm に（回の答案が1行でも組を記録していれば、無い行は null＝組なし・
 *   1行も無い回は欄を持たない＝記録なし）。goldShapeOf を渡すと正解に竹内さんの組（gold.shape・gold.move・gold.shapeKey＝表の本線の行・写しの台本がお客様の束の最初の通で結ぶ）。行に custAt（番の表の値）。
 *   結果の無い番のうち写しが no_burst の番は「外した」（今夜の係から外した・#2247 イ）・ほかは「結果が無い」
 */
export function solveRowsOf(run: SolveRun, results: ReadonlyArray<SolveResultIn>, o: { staffTextOf: (id: string) => string | null; usdOf: (id: string) => number | null; existing?: ReadonlyArray<Pick<SolveRow, "key" | "night" | "provider">>; nowIso: string; matMissOf?: ((id: string) => number) | null; matMissNamesOf?: ((id: string) => string[] | null) | null; blockedOf?: ((id: string) => string[] | null) | null; goldShapeOf?: ((it: SolveRunItem) => SolveGoldShape) | null; m8Of?: ((id: string) => boolean) | null }): { rows: SolveRow[]; skip: Record<string, number>; text: Record<string, number> } {
  const skip: Record<string, number> = {}, text: Record<string, number> = {};
  const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
  const provider = rowProviderOf(run);
  // 同じ晩の行は同じ送り先の行だけ見る（置き場が別＝ほかの送り先の行は来ない・来ても同じ番を書かない訳にしない）
  const have = new Set((o.existing ?? []).filter((r) => r.night === run.night && rowProviderOf(r) === provider).map((r) => r.key));
  const firstOf = new Map<string, SolveResultIn>();
  const inRun = new Set(run.items.map((x) => x.id));
  const tmTracked = solveTmTrackedOf(results.filter((r) => inRun.has(r.id)));
  for (const r of [...results].sort((a, b) => (Number(a.rep) || 1) - (Number(b.rep) || 1))) {
    if (!inRun.has(r.id)) { bump(skip, SOLVE_COLLECT_SKIP.notInRun); continue; }
    if (!resultProviderOk(provider, r)) { bump(skip, SOLVE_COLLECT_SKIP.otherProvider); continue; }
    if (!firstOf.has(r.id)) firstOf.set(r.id, r);
  }
  const rows: SolveRow[] = [];
  for (const it of run.items) {
    const r = firstOf.get(it.id);
    const gs = o.goldShapeOf ? o.goldShapeOf(it) : null;
    if (!r) { bump(skip, gs?.why === "no_burst" ? SOLVE_COLLECT_SKIP.dropped : SOLVE_COLLECT_SKIP.noResult); continue; }
    if (have.has(it.key)) { bump(skip, SOLVE_COLLECT_SKIP.sameNight); continue; }
    const brain0 = r.error ? null : solveBrainOf((r.brain ?? null) as unknown as BrainExamOutput | null);
    const brain = brain0 && tmTracked ? { ...brain0, tm: solveTmOfTrace(r.trace) } : brain0;
    const draftText = String(r.draft?.text ?? "").trim();
    const tx = brain ? solveTextOf(it.gold, r.draft ?? null, solveStaffTextsOf(o.staffTextOf(it.id)), { skippedNote: r.draftSkippedNote ?? null }) : null;
    if (it.gold.route === "reply") bump(text, tx ?? "測れない");
    rows.push({
      v: FULL_RECORD_SOLVE_VERSION, key: it.key, conv: it.conv, night: run.night, at: o.nowIso, ref: run.ref, scene: it.scene, gold: gs ? { ...it.gold, shape: gs.shape, move: gs.move, shapeKey: gs.key ?? null, ...(gs.why ? { shapeWhy: gs.why } : {}) } : it.gold, brain, custAt: it.custAt,
      replyKind: brain && draftText ? closeKindOf(draftText) : null, text: tx, err: r.error ? String(r.error).slice(0, 120) : brain ? null : "答案が無い",
      // 道の札: brain-exam の model は OpenAI の回も deepseek-all のまま＝OpenAI の回はブレインの版を札に（朝の「道」を読み違えない）
      usd: o.usdOf(it.id), model: provider === "openai" ? `openai:${String(r.profiles?.brain ?? "?")}` : r.model ?? null, provider,
      ...(o.matMissOf ? { matMiss: o.matMissOf(it.id) } : {}),
      ...optList("matMissNames", o.matMissNamesOf?.(it.id) ?? null), ...optList("blocked", o.blockedOf?.(it.id) ?? null),
      ...(o.m8Of?.(it.id) ? { m8: true } : {}),
    });
    have.add(it.key);
  }
  return { rows, skip, text };
}
