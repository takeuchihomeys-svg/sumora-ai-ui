// scripts/lib/turn-substate-src.ts — 近い過去の番の表の細かい状態の札（route_substate）の出どころ（route_substate_src）を決める（台帳 #1941 (b)・純関数・LLM 0・DB 0）
//
// 2026-12-27 作業員W2（統括役 12/27 23時台「おすすめの順（先に (b)、tsc 0 の後に書く）で行きます。札の出どころ（llm／v2）の正本は、exam-cache の手元のファイルでなく
//   表の中に置いてください…fill は書き手1つのまま、その出どころを読んで、llm の札の行は残し、ほかの行は網 v2 にします。試験は構造・悪い入力（出どころが無い行・
//   出どころと札が食い違う行・版が上がった時）・mutant でお願いします」）。
//   見つけた穴: 2c で一番良かった「LLM＋網 v2」の札を表に書いても、fill-turn-backdata --apply が route_substate を網 v1（substateIdOf・env を見ない）で
//   埋め直して戻す（結末の決まっていない 90日の内の行は20時間ごとに埋め直す＝12/27 夜で 302行・--refill や版が上がった時は全部の行）。
//   理解の書面 ① 形: fill の1行の中の分かれ道（札の出どころが llm で札が一覧にある → 残す／ほか → 網で作る）。順の手・合流は今のまま。
//   ② 前提: 書き手は fill の1つ（表を作る cron は route_* を書かない）。入口＝表の行の今の札と出どころ。出口＝fill が書く route_substate と route_substate_src。
//      例外: 列がまだ無い（DDL は竹内さんの OK の後）／出どころが null（今までの行）／llm なのに札が空か一覧に無い（食い違い・一覧から id が消えた）／版が上がった時の全部の埋め直し。
//   ③ 入れ物: 新しい列 route_substate_src（TEXT・llm:<回>｜net_v2｜net_v1・NULL＝今までの fill＝網 v1 扱い）。今ある列（backdata_src＝版の正本・grasp＝把握・
//      direction_detail＝向きの中身）には置かない（埋め直しの条件・版の比べ・埋まりの数を狂わせる／名前の辞書に合わない＝統括役へ 12/27 23時台）。
//   ④ 言い直し: 「表の札が LLM で付けた物なら、fill は網で上書きせず残す。ほかの行は網 v2 で作る。どこから来た札かを表の中で持つ」。
// スイッチ: BACKDATA_SUBSTATE_KEEP（scripts の env・既定 off＝今まで通り網 v1・出どころの列は読まない・書かない）。
//   ただし表に llm の行が1つでもあるのに off のまま --apply する時は止める（substateGuardOf＝静かに網 v1 へ戻さない）。
import { SUBSTATES } from "../../app/lib/apply-route-substate";
import { matchSubstateOf } from "../../app/lib/turn-aims-after";

export const SUBSTATE_SRC_COLUMN = "route_substate_src";
export const SUBSTATE_SRC_LLM_PREFIX = "llm:";
export type SubstateSrc = "net_v1" | "net_v2" | `llm:${string}`;
export type SubstateMode = "off" | "on";

/** スイッチ（既定 off）: BACKDATA_SUBSTATE_KEEP=on の時だけ表の出どころを読み、llm の札を残し、ほかは網 v2 */
export function substateKeepModeOf(env: Readonly<Record<string, string | undefined>>): SubstateMode {
  return (env.BACKDATA_SUBSTATE_KEEP ?? "").trim().toLowerCase() === "on" ? "on" : "off";
}
/** 細かい状態の一覧（apply-route-substate の SUBSTATES）にある id か */
export function knownSubstate(id: string | null | undefined): boolean {
  return typeof id === "string" && id.length > 0 && SUBSTATES.some((s) => s.id === id);
}
/** 2b の LLM が「一覧に無い新しい型」と答えた型の名 → 正本の状態（#1941 2d・名の決まりはここ1か所。型の名は LLM が付けた物＝お客様の文ではない） */
export const SUBSTATE_FROM_LLM_NEW: ReadonlyArray<{ id: string; re: RegExp; not: RegExp }> = [
  // 初期費用の確認: 名に「初期費用」の後に確認・見積・内訳・日割（12/27 の 29番を目で読んで 29/29 が初期費用の金額・見積・内訳の問い）。抑える・ゼロ・値下げ・安くは費用の相談＝入れない
  { id: "cost_initial_question", re: /初期費用[^\n]{0,12}(?:確認|見積|内訳|日割)/, not: /抑|ゼロ|値下|安く/ },
];
export function substateOfLlmNewName(name: string | null | undefined): string | null {
  const s = String(name ?? "").normalize("NFKC").trim();
  if (!s) return null;
  const hit = SUBSTATE_FROM_LLM_NEW.find((x) => x.re.test(s) && !x.not.test(s));
  return hit && knownSubstate(hit.id) ? hit.id : null;
}
/** 出どころが llm:<回> か（回の名前が空の「llm:」は llm と見ない） */
export function isLlmSrc(src: string | null | undefined): boolean {
  return typeof src === "string" && src.startsWith(SUBSTATE_SRC_LLM_PREFIX) && src.length > SUBSTATE_SRC_LLM_PREFIX.length;
}
/** 網 v2 の札（送る前のお客様の束から・埋める台本の網 v1＝substateIdOf と同じ取り方で、網だけ v2） */
export function substateNetV2Of(texts: ReadonlyArray<string>): string | null {
  return texts.length ? matchSubstateOf(texts.join("\n"), { ROUTE_SUBSTATE_NET_V2: "on" })?.id ?? null : null;
}

export type SubstateWhy = "off_net_v1" | "llm_kept" | "llm_bad" | "net_v2";
export const SUBSTATE_WHY_JA: Record<SubstateWhy, string> = {
  off_net_v1: "スイッチ off（網 v1・出どころは書かない）",
  llm_kept: "llm の札を残した",
  llm_bad: "llm なのに札が空か一覧に無い→網 v2",
  net_v2: "網 v2",
};
export type SubstateDecision = { label: string | null; src: SubstateSrc | null; why: SubstateWhy };
/**
 * 1行の札と出どころ（純関数）。
 *   off: 今まで通り（網 v1・src null＝出どころの列は書かない）
 *   on: 今の出どころが llm:<回> で札が一覧にある → 札と出どころをそのまま残す（表の版＝backdata_src が上がっても残す）
 *       llm:<回> なのに札が空か一覧に無い → 網 v2（食い違い＝数える）
 *       ほか（null・net_v1・net_v2・知らない値）→ 網 v2
 */
export function substateDecisionOf(o: {
  mode: SubstateMode; current: { label: string | null; src: string | null } | null; netV1: string | null; netV2: string | null;
}): SubstateDecision {
  if (o.mode !== "on") return { label: o.netV1, src: null, why: "off_net_v1" };
  const cur = o.current;
  if (cur && isLlmSrc(cur.src)) {
    if (knownSubstate(cur.label)) return { label: cur.label, src: cur.src as SubstateSrc, why: "llm_kept" };
    return { label: o.netV2, src: "net_v2", why: "llm_bad" };
  }
  return { label: o.netV2, src: "net_v2", why: "net_v2" };
}

/** on なのに表に列が無い → 止める理由（null＝止めない） */
export function substateColumnGuardOf(o: { mode: SubstateMode; hasColumn: boolean }): string | null {
  return o.mode === "on" && !o.hasColumn
    ? `BACKDATA_SUBSTATE_KEEP=on なのに表に ${SUBSTATE_SRC_COLUMN} の列が無い（migrate-schema の列を先に流す・DDL は竹内さんの OK の後）`
    : null;
}
/** off のまま --apply すると llm の札を網 v1 で上書きして戻す・網 v2 の行は札と出どころが食い違う → 止める理由（列があり、出どころの入った行が1つでもある時だけ・null＝止めない） */
export function substateGuardOf(o: { mode: SubstateMode; hasColumn: boolean; srcRows: number; llmRows: number; apply: boolean }): string | null {
  if (!o.apply || o.mode === "on" || !o.hasColumn || !(o.srcRows > 0 || o.llmRows > 0)) return null;
  return `表に札の出どころが入った行が ${Math.max(o.srcRows, o.llmRows)}（うち llm ${o.llmRows}）あるのに BACKDATA_SUBSTATE_KEEP が off（off のまま --apply すると網 v1 で上書きして llm の札が戻り、出どころと札が食い違う）。BACKDATA_SUBSTATE_KEEP=on を付けて流す`;
}
/** 表の版（backdata_src）に入れる網の印: off＝今まで通り sub:v1／on＝sub:v2keep（on にした最初の1回は全部の行を埋め直す＝llm の札は残し、ほかを網 v2 に） */
export function substateSrcTagOf(mode: SubstateMode): string {
  return mode === "on" ? "sub:v2keep" : "sub:v1";
}

// ─── 1回だけの取り込み（2b の LLM の札＋2a の網 v2 の札 → 表の2列）─────────────────
export type ImportLlmRow = { sk: string; id?: string | null; err?: string | null; /** id が new の時の型の名（#1941 2d: SUBSTATE_FROM_LLM_NEW に当たれば正本の状態として取り込む） */ new?: string | null };
export type ImportNetRow = { sk: string; stored?: string | null; v2: string | null };
export type ImportPlanRow = { sk: string; before: string | null; label: string | null; src: SubstateSrc };
export type ImportPlan = { rows: ImportPlanRow[]; llm: number; net: number; llmNotCatalog: number; llmConflict: number; llmOutside: number; netUnknown: number; /** llm のうち new の型の名から正本の状態にした行（#1941 2d） */ llmFromNew: number };
const RUN_RE = /^[A-Za-z0-9._-]{3,40}$/;
/**
 * 取り込みの計画（純関数）。書く行は 2a の網の控え（net）にある行だけ。
 *   LLM の答え（誤りの無い行）の id が一覧にある → 札＝その id・出どころ llm:<回>
 *   それ以外（none・new・答えなし・誤り・一覧に無い id）→ 札＝2a の網 v2（一覧に無い値は null）・出どころ net_v2
 *   同じ sk に違う id の答えが2つ以上 → llm と見ない（網 v2・数える）／net に無い sk の LLM の答えは書かない（数える）
 * before は 2a を読んだ時の表の札（書く時に今の札と同じ行だけ書く＝間に誰かが書いた行は飛ばす）
 */
export function substateImportPlanOf(o: { run: string; llm: ReadonlyArray<ImportLlmRow>; net: ReadonlyArray<ImportNetRow> }): ImportPlan {
  if (!RUN_RE.test(o.run)) throw new Error(`取り込みの回の名前は英数字と ._- の3〜40字（--substate-run）: ${o.run}`);
  const ids = new Map<string, string | null>();
  let llmConflict = 0;
  const seenConflict = new Set<string>();
  const fromNew = new Set<string>();
  for (const r of o.llm) {
    if (!r || typeof r.sk !== "string" || !r.sk || r.err) continue;
    const raw = typeof r.id === "string" && r.id ? r.id : null;
    const mapped = raw === "new" ? substateOfLlmNewName(r.new) : null; // #1941 2d: new の型の名が正本の状態に当たれば、その状態
    const id = mapped ?? raw;
    if (mapped) fromNew.add(r.sk);
    if (!ids.has(r.sk)) { ids.set(r.sk, id); continue; }
    if (ids.get(r.sk) !== id && !seenConflict.has(r.sk)) { seenConflict.add(r.sk); llmConflict++; }
  }
  const netKeys = new Set(o.net.map((r) => r.sk));
  let llmOutside = 0;
  for (const sk of ids.keys()) if (!netKeys.has(sk)) llmOutside++;
  const rows: ImportPlanRow[] = [];
  let llm = 0, net = 0, llmNotCatalog = 0, netUnknown = 0, llmFromNew = 0;
  const seen = new Set<string>();
  for (const r of o.net) {
    if (!r || typeof r.sk !== "string" || !r.sk || seen.has(r.sk)) continue;
    seen.add(r.sk);
    const before = typeof r.stored === "string" && r.stored ? r.stored : null;
    const id = seenConflict.has(r.sk) ? null : ids.get(r.sk) ?? null;
    if (id && knownSubstate(id)) { rows.push({ sk: r.sk, before, label: id, src: `llm:${o.run}` as SubstateSrc }); llm++; if (fromNew.has(r.sk)) llmFromNew++; continue; }
    if (id && id !== "none" && id !== "new") llmNotCatalog++;
    const v2 = typeof r.v2 === "string" && r.v2 ? r.v2 : null;
    if (v2 && !knownSubstate(v2)) netUnknown++;
    rows.push({ sk: r.sk, before, label: v2 && knownSubstate(v2) ? v2 : null, src: "net_v2" });
    net++;
  }
  return { rows, llm, net, llmNotCatalog, llmConflict, llmOutside, netUnknown, llmFromNew };
}
