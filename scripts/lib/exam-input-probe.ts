// scripts/lib/exam-input-probe.ts — 積む前に同じコミットで off と on の入力を比べ、「届かない」問題を外す候補にする（台帳 #683・作業員L2・2026-12-09・純関数＋小さな読み口）
//
// 統括役の頼み（12/09）: 覚えた表（前の on の回の inputSame）がずれたのは main が毎日変わるから。同じ作業ツリー・同じコミットで、
//   各問題を off と on の両方で LLM を呼ばずに流し（LLM_CASSETTE=probe・brain-exam --no-judge）、要求の並びと答えの行を比べる。
// ■ 外す（届かない）のは、次の全部がそろった時だけ（1つでも欠けたら残す＝安全側・統括役の決め）
//   ① 2本とも行があり、失敗（error）も録音で止まった呼び出し（miss・fail）も無い＝最後まで通った
//   ② 呼び出しの要求の鍵（pk）の並びが1字も同じ
//   ③ 答えの行（ブレインの道の札・本質・下書きの札と本文・材料の印）が同じ
//   ④ on のスイッチが全部「入力だけに効く」（INPUT_ONLY_SWITCHES）時だけ（stub を使ったかに関係なく・統括役 12/09 の決め: 録音で流れても、本番の LLM が別の回に
//      答えの形を変える型がある）。stub の行の理由は「stub あり」と分けて数える（表の確かめの材料）。
//      ブレインの答えが特定の形の時だけ動くスイッチ（BRAIN_COND_OBJECT_GUARD＝equip_add と言った時だけ外す 等）は、stub の答えがその形でないと
//      off も on も同じ所を通り「届かない」と誤るため（統括役 12/09）。表は初め空＝作り手が付けた物だけ効く
// ■ スイッチ EXAM_SELECT_INPUT_DIFF: off（既定）／shadow＝係の記録に1行だけ／on＝外す（--force で外さない）
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** 「入力だけに効く」スイッチ（ブレインへの入力を変えるだけで、答えの後ろでは分かれない）。作り手が確かめて足す。
 * 2026-12-09 作業員L2（統括役の頼み・竹内さん「試験が時間かかりすぎ」）: 物件検索の試験の6本をコードで1つずつ確かめた。
 *   確かめ方: scripts/brain-exam.ts から import で届くファイル（動的 import も含む）で各スイッチを読む所を全部読み、
 *   「ブレインの要求の文（プロンプト・材料）を作る所」だけか、「ブレインの答えの後ろで分かれる所」もあるかを見た。
 *   入れた物:
 *   - PREF_MAP_BRAIN: 読む所は brain-core の条件の材料の後ろの頼み（pref-map-brain.prefMapCondSuffix＝プロンプト）・材料に要る列（prefMapExtraColumns＝DB の読み）・
 *       答えからの取り出し（prefMapRawOf）と保存（analyzeConversation の recordBrainPrefMap）。取り出しと保存は答えに pref_map の欄がある時だけで、
 *       その欄は頼み（prefMapCondSuffix）を足した番にしか書かせない＝頼みが入れば要求の鍵が変わる（②で残る）。道・本質・下書きは読まない
 *   - PREF_MAP_MOVE_IN: ブレインの側は pref-map-move-in-brain.prefMapMoveInCallLine（プロンプトの1行）だけ。もう1つの読み（property-pickups-server の入居の幅）は
 *       brain-exam から届かない（AIX の物件出しの側）
 *   - PREF_MAP_AREA_UNREAD: ブレインの側は prefMapAreaUnreadCallLine（プロンプトの材料）だけ。API の出口の withAreaUnreadPrefMap（search-params・property-customers）は届かない
 *   - SEARCH_RESULT_PREF_LINE: pref-map-use-server.prefMustFitMaterial（propertySearchText＝材料の文と印）だけ。propertySearchText は要求の文にしか使わない
 *   入れない物（答えの後ろで分かれる）:
 *   - BRAIN_COND_OBJECT_SOURCE: brain-core の答えの後の applyCondObjectSource がブレインの答え（condition_change_type）を見て出力を書き換える
 *   - CONDITION_RENT_NO_MAN: condition-reading.rentStatementOf → readConditionStatements。brain-exam から届く読み手は brain-cond-object-source だけで、
 *       答えの後の applyCondObjectSource（condObjectDropOf）の決めを変える（要求の文の側の station-gap-lines はスイッチに関わらず同じ読み）
 *   新しいスイッチを足す時も同じ確かめ（届くファイルで読む所を全部読む）をしてから足す */
export const INPUT_ONLY_SWITCHES: ReadonlySet<string> = new Set<string>([
  "PREF_MAP_BRAIN", "PREF_MAP_MOVE_IN", "PREF_MAP_AREA_UNREAD", "SEARCH_RESULT_PREF_LINE",
]);

export type ProbeCall = { pk: string; src: string; action?: string | null };
export type ProbeRow = {
  id: string; error?: unknown;
  llmCalls?: ProbeCall[] | null;
  path?: { code?: string | null } | null;
  essence?: { code?: string | null } | null;
  draft?: { code?: string | null; text?: string | null } | null;
  brain?: { material_marks?: Record<string, unknown> | null } | null;
};
export type ProbeKeepWhy = "入力だけのスイッチでない" | "行が無い" | "失敗・録音で止まった" | "要求が違う（届いた）" | "答えの行が違う" | "stub あり・入力だけのスイッチでない" | "呼び出しが無い";
export type ProbeResult = { drop: string[]; keep: Array<{ id: string; why: ProbeKeepWhy }>; counts: Record<string, number> };

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
/** 答えの行の指紋（道の札・本質・下書きの札と本文・材料の印の >0 の鍵と数） */
export function outcomeFpOf(r: ProbeRow): string {
  const marks = Object.entries(r.brain?.material_marks ?? {}).filter(([, v]) => Number(v) > 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${Number(v)}`);
  return sha(JSON.stringify([r.path?.code ?? null, r.essence?.code ?? null, r.draft?.code ?? null, r.draft?.text ? sha(r.draft.text) : null, marks]));
}
const stopped = (r: ProbeRow) => !!r.error || (r.llmCalls ?? []).some((c) => c.src === "miss" || c.src === "fail");

/** off と on の行（問題ごとに1行）を比べる（純関数） */
export function compareProbe(o: { ids: readonly string[]; off: readonly ProbeRow[]; on: readonly ProbeRow[]; onSwitches: readonly string[]; inputOnly?: ReadonlySet<string> }): ProbeResult {
  const inputOnly = o.inputOnly ?? INPUT_ONLY_SWITCHES;
  const allInputOnly = o.onSwitches.length > 0 && o.onSwitches.every((s) => inputOnly.has(s));
  const offBy = new Map(o.off.map((r) => [r.id, r])), onBy = new Map(o.on.map((r) => [r.id, r]));
  const drop: string[] = [], keep: ProbeResult["keep"] = [];
  for (const id of new Set(o.ids)) {
    const a = offBy.get(id), b = onBy.get(id);
    const why: ProbeKeepWhy | null = !a || !b ? "行が無い"
      : stopped(a) || stopped(b) ? "失敗・録音で止まった"
      : !(a.llmCalls ?? []).length || !(b.llmCalls ?? []).length ? "呼び出しが無い"
      : (a.llmCalls ?? []).map((c) => c.pk).join(",") !== (b.llmCalls ?? []).map((c) => c.pk).join(",") ? "要求が違う（届いた）"
      : outcomeFpOf(a) !== outcomeFpOf(b) ? "答えの行が違う"
      : !allInputOnly ? ([...(a.llmCalls ?? []), ...(b.llmCalls ?? [])].some((c) => c.src === "stub") ? "stub あり・入力だけのスイッチでない" : "入力だけのスイッチでない")
      : null;
    if (why) keep.push({ id, why }); else drop.push(id);
  }
  const counts: Record<string, number> = { 外す候補: drop.length };
  for (const k of keep) counts[k.why] = (counts[k.why] ?? 0) + 1;
  return { drop, keep, counts };
}

export type InputDiffMode = "off" | "shadow" | "on";
export function inputDiffMode(env: Record<string, string | undefined> = process.env): InputDiffMode {
  const v = (env.EXAM_SELECT_INPUT_DIFF ?? "off").trim().toLowerCase();
  return v === "on" ? "on" : v === "shadow" ? "shadow" : "off";
}
/** 子の env: 試すスイッチを off にした物と on の物。LLM は呼ばない（probe）・判定なし・前の比べなし */
/**
 * 2026-12-09 作業員L2（統括役の頼み）: opts.recordOff（係の EXAM_PROBE_RECORD_OFF=on）の時は off の側だけ、録音が無い呼び出しを本当に呼んで録る（LLM_CASSETTE_PROBE_RECORD=on）。
 *   on の側は録らない＝要求が off と同じなら off の録音を引き、違えば止まる（残す）。既定 off＝今まで通り（両方とも録音・stub だけ）
 */
export function probeEnvs(jobEnv: Record<string, string>, onSwitches: readonly string[], opts: { recordOff?: boolean } = {}): { off: Record<string, string>; on: Record<string, string> } {
  const base: Record<string, string> = { ...jobEnv, LLM_CASSETTE: "probe", EXAM_INPUT_DIFF: "off" };
  delete base.LLM_CASSETTE_PROBE_RECORD;
  const off: Record<string, string> = { ...base, ...(opts.recordOff ? { LLM_CASSETTE_PROBE_RECORD: "on" } : {}) }; for (const s of onSwitches) off[s] = "off";
  return { off, on: { ...base } };
}
export const probeRecordOffOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_PROBE_RECORD_OFF ?? "").trim().toLowerCase() === "on";

/** 比べに使えない行（無い・失敗・録音で止まった・呼び出しが無い）＝「null」 */
export function probeRowUnusable(r: ProbeRow | undefined): boolean {
  return !r || stopped(r) || !(r.llmCalls ?? []).length;
}
/**
 * 2026-12-09 作業員L2（統括役の頼み・作業員C の probe で11問のほぼ全部が null・1問13〜16秒）: off の側で半分以上が使えなければ、on の側を流さずに絞りを諦める
 *   （on を流しても残すしかない＝probe の時間の無駄）。問題が無い時も諦める
 */
export function probeGiveUp(ids: readonly string[], offRows: readonly ProbeRow[]): { giveUp: boolean; unusable: number; n: number } {
  const by = new Map(offRows.map((r) => [r.id, r]));
  const uniq = [...new Set(ids)];
  const unusable = uniq.filter((id) => probeRowUnusable(by.get(id))).length;
  return { giveUp: !uniq.length || unusable * 2 >= uniq.length, unusable, n: uniq.length };
}
/** 1行の記録 */
export function probeLine(r: ProbeResult, mode: InputDiffMode, n: number): string {
  const rest = Object.entries(r.counts).filter(([k]) => k !== "外す候補").map(([k, v]) => `${k} ${v}`).join("・");
  return `同じコミットの on/off の入力の比べ（EXAM_SELECT_INPUT_DIFF=${mode}）: ${n}問のうち外す候補 ${r.drop.length}問${r.drop.length ? `（${r.drop.join(",")}）` : ""}${rest ? `・残す ${rest}` : ""}`;
}

/** 2026-12-09 作業員L2（統括役の頼み）: probe の子の片付けを会話ごとに同時に回す（係の EXAM_PROBE_CLEANUP_PARALLEL=on・既定 off） */
export const probeCleanupParallelOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_PROBE_CLEANUP_PARALLEL ?? "").trim().toLowerCase() === "on";
/** 同時に片付けてよいか: 同じ会話（同じ作業ツリーの側）が2回出てこない時だけ（同じ会話を同時に消さない） */
export function cleanupParallelOk(targets: ReadonlyArray<{ conv: string; child?: boolean }>): boolean {
  const keys = targets.map((t) => `${t.child ? "m" : "w"}:${t.conv}`);
  return targets.length > 1 && new Set(keys).size === keys.length;
}

// ─── 2026-12-09 作業員L2（統括役の決め・試験が自分で賢くなる仕組み）: probe の自動の飛ばし（EXAM_PROBE_AUTO_SKIP=on・既定 off）───
//   係は probe のたびに <results>/probe-history.jsonl に1行（スイッチの組・probe した数・外せた数・秒・諦めたか）を残す。
//   同じスイッチの組（on のスイッチの名前の並び）の直近 PROBE_SKIP_LAST 回で、PROBE_SKIP_MIN_RUNS 回以上あり外せた割合が PROBE_SKIP_MAX_RATE 未満なら飛ばす。
//   飛ばし続けると記録が増えず学び直せないので、一番新しい記録が PROBE_SKIP_STALE_DAYS 日より古ければ probe し直す（コードやスイッチの中身が変われば割合も変わる）。
//   12/09 の on3d（PREF_MAP_BRAIN）は2回で 1/8 しか外せず、1問約70秒が上乗せになった型
export const PROBE_HISTORY_FILE = "probe-history.jsonl";
export const PROBE_SKIP_MIN_RUNS = 2, PROBE_SKIP_MAX_RATE = 0.2, PROBE_SKIP_LAST = 5, PROBE_SKIP_STALE_DAYS = 7;
export type ProbeHistoryRow = { at: string; label?: string; switches: string[]; n: number; drop: number; secs: number; gaveUp?: boolean };
export const probeAutoSkipOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_PROBE_AUTO_SKIP ?? "").trim().toLowerCase() === "on";
/** スイッチの組の名前（並びに関わらず同じ） */
export function probeSwitchKey(switches: readonly string[]): string { return [...new Set(switches)].sort().join("+"); }
/** 記録のファイルを読む（無ければ空・読めない行は外す） */
export function readProbeHistory(file: string): ProbeHistoryRow[] {
  try {
    return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as ProbeHistoryRow; } catch { return null; } })
      .filter((r): r is ProbeHistoryRow => !!r && Array.isArray(r.switches) && Number.isFinite(r.n) && Number.isFinite(r.drop));
  } catch { return []; }
}
/** probe を飛ばすか（純関数）。why は係のログの1行 */
export function probeSkipDecision(history: readonly ProbeHistoryRow[], onSwitches: readonly string[], nowMs = Date.now(),
  o: { minRuns?: number; maxRate?: number; last?: number; staleDays?: number } = {}): { skip: boolean; why: string; runs: number; n: number; drop: number; secs: number } {
  const minRuns = o.minRuns ?? PROBE_SKIP_MIN_RUNS, maxRate = o.maxRate ?? PROBE_SKIP_MAX_RATE, last = o.last ?? PROBE_SKIP_LAST, staleDays = o.staleDays ?? PROBE_SKIP_STALE_DAYS;
  const exactKey = probeSwitchKey(onSwitches);
  // 2026-12-09 作業員L2代目（統括役 13:12 ①・movein-p1 は PREF_MAP_BRAIN+PREF_MAP_MOVE_IN で、記録は PREF_MAP_BRAIN だけ＝0回と見て probe が流れた）:
  //   同じ組の記録が minRuns 回に足りない時は、組が今の組の一部（部分集合）の記録も数える。スイッチを足すと出口が変わり得る所が増えるだけ＝外せる割合は一部の組より上がりにくい
  //   （一部の組で外せない物は、足した組でもまず外せない）。逆（今の組より大きい組）は数えない
  const cur = new Set(onSwitches.filter(Boolean));
  const byAt = (a: ProbeHistoryRow, b: ProbeHistoryRow) => String(a.at).localeCompare(String(b.at));
  const exact = history.filter((h) => probeSwitchKey(h.switches) === exactKey);
  const subset = history.filter((h) => { const s = (h.switches ?? []).filter(Boolean); return s.length > 0 && s.every((x) => cur.has(x)); });
  const useSubset = exact.length < minRuns && subset.length > exact.length;
  const mine = (useSubset ? subset : exact).slice().sort(byAt).slice(-last);
  const key = useSubset ? `${exactKey}（一部の組 ${[...new Set(mine.map((h) => probeSwitchKey(h.switches)))].join("・")} の記録で）` : exactKey;
  const runs = mine.length, n = mine.reduce((s, h) => s + h.n, 0), drop = mine.reduce((s, h) => s + h.drop, 0), secs = mine.reduce((s, h) => s + (h.secs || 0), 0);
  const base = { runs, n, drop, secs };
  if (runs < minRuns || n <= 0) return { skip: false, why: `${key} は過去の probe が ${runs}回（${minRuns}回未満）→ probe する`, ...base };
  const newest = Date.parse(mine[mine.length - 1].at);
  if (!Number.isFinite(newest) || nowMs - newest > staleDays * 86_400_000) return { skip: false, why: `${key} の一番新しい probe が ${staleDays}日より前 → 学び直しに probe する`, ...base };
  const rate = drop / n;
  if (rate < maxRate) return { skip: true, why: `${key} は過去 ${runs}回で ${drop}/${n} しか外せない（${Math.round(rate * 100)}%・probe ${secs}秒）→ probe を飛ばす`, ...base };
  return { skip: false, why: `${key} は過去 ${runs}回で ${drop}/${n} 外せた（${Math.round(rate * 100)}%）→ probe する`, ...base };
}

/**
 * 2026-12-09 作業員L2（統括役の頼み・作業員C の報告 on3d-p1 で q476・q565 の材料が欠けた）: probe を流した後・本番の前に鍵が要る読みをもう一度解くか。
 *   probe の子が残した頼み（同じ問題・同じ鍵）は、流す前の解き（before）より後にでき、本番の回の後（after）まで解かれなかった。
 *   EXAM_PROBE_NEAR_RESOLVE=on（既定 off）で、probe を流した依頼（係が inputProbe を付けた・諦めた回も）だけ
 */
export function needProbeNearResolve(inputProbe: unknown, env: Record<string, string | undefined> = process.env): boolean {
  return !!inputProbe && String(env.EXAM_PROBE_NEAR_RESOLVE ?? "").trim().toLowerCase() === "on";
}
