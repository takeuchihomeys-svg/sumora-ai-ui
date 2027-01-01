// scripts/lib/redetect-guard.ts — 台帳の入口で「済んだ行と同じ題の出し直し」を止める（#2235 問3・統括役 01/01 20時台の選択 ア・LLM 0・DB 0・純関数）
//
// 2027-01-01 作業員W1（統括役の答え・そのまま）:
//   「行を作る入口（work-items.ts --add と pillar-intake-run）は、同じ題の済んだ行があれば作りません。代わりに、済んだ行の next_step に
//    「[日時 入口] 同じ題の出し直しを止めた（元の道具）」を1行足してください。済んだ行のスイッチが on でない時は、作らずに、その済んだ行を開いた扱いで
//    数えに出してください（反映の抜けを隠さない）」
// 本番の実物（01/01 20時台）: 止まった未着手 141本のうち 7本（#604〜#607・#651・#863・#906）が、この行を作る前に済んだ行と同じ題だった
//   （例 #651 は済んだ #487・#603 と同じ題。#603 の next_step に「#487 と同じ…重ねて出た行」とあるのに、見つける道具がもう一度作った）。
// 理解の書面（絶対ルール 8）:
//   ① 形＝入口の分かれ道（作る／作らずに済んだ行へ1行／作らずに済んだ行を開いた扱い）。3つとも「行を足す」の手の前で合流して終わる
//   ② 前提: 入口は2つ。work-items.ts --add（手と一部の見張り）は作る前に止める。pillar-intake-run（全部の見つける道具が作った行が柱へ入る所）は
//      もう作られた行なので、柱に置かずに理由つきで dropped（消さない）にする。例外: 竹内さんの頼みの行（isOwnerRequestRow）は止めない（頼み直しは新しい頼み）
//   ③ 入れ物: 題の鍵（titleKeyOf: 空白と記号の揺れを消す）・判定（redetectGuardOf）・済んだ行に足す1行（stopNoteOf／reopenNoteOf）・
//      開いた扱いの印（REDETECT_REOPEN_MARK＝ledger-flow-balance が開いた行に数える）
//   ④ 言い直し: 済んだ事をもう一度作らない。ただし済んだのにスイッチが本番で on でない物は、済んだと言えないので、開いた行として数えに出す
import { isOwnerRequestRow } from "./stall-detectors";

/** 済んだ行に足す1行の印（止めた） */
export const REDETECT_STOP_MARK = "同じ題の出し直しを止めた";
/** 済んだ行に足す1行の印（スイッチが on でない＝開いた扱いで数える）。ledger-flow-balance がこの印の済んだ行を開いた行に数える */
export const REDETECT_REOPEN_MARK = "出し直しが来た・スイッチが本番で on でない＝反映の抜け（開いた扱いで数える）";

/** 題の鍵: NFKC・小文字・空白と記号（句読点・括弧・中黒・コロン・矢印・引用符など）を消す。長音「ー」と数字・英字・かな漢字は残す */
export function titleKeyOf(t: string | null | undefined): string {
  return (t ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u3000]+/g, "")
    .replace(/[・、。,.:;!?()\[\]{}<>「」『』【】〔〕"'`~〜\-‐–—_=+*/\\|#…→←⇒＝]/g, "");
}

export type GuardRow = {
  id: number; title: string | null; stage: string; switch_name?: string | null; switch_default?: string | null;
  done_at?: string | null; updated_at?: string | null; next_step?: string | null;
};
/** 段の表（rollout_overrides）の1行 */
export type StageRow = { switch_name: string; stage: string };

/** スイッチが本番で全部 on か: 段の表が all／on なら on・off／pct／shadow は on でない。表に無ければ台帳の既定（switch_default）が on の時だけ on */
export function switchOnOf(name: string, overrides: ReadonlyArray<StageRow>, switchDefault?: string | null): boolean {
  const o = overrides.find((x) => x.switch_name === name);
  if (o) { const s = String(o.stage ?? "").trim().toLowerCase(); return s === "all" || s === "on"; }
  return String(switchDefault ?? "").trim().toLowerCase() === "on";
}

export type GuardResult =
  | { kind: "create" }
  | { kind: "stop"; done: GuardRow; why: string }
  | { kind: "reopen"; done: GuardRow; switchName: string; why: string };

/**
 * 新しく作る行（題・起こり・題）を、済んだ行と照らす。同じ題の鍵の済んだ行が無ければ create。
 * ある時: その済んだ行（一番新しく済んだ物）のスイッチが本番で on でなければ reopen、それ以外は stop。竹内さんの頼みの行は止めない（create）。
 */
export function redetectGuardOf(
  next: { title: string | null | undefined; origin?: string | null; id?: number | null },
  rows: ReadonlyArray<GuardRow>,
  overrides: ReadonlyArray<StageRow> = [],
): GuardResult {
  if (isOwnerRequestRow({ origin: next.origin ?? null, title: next.title ?? null })) return { kind: "create" };
  const key = titleKeyOf(next.title);
  if (key.length < 4) return { kind: "create" };
  const at = (r: GuardRow) => Date.parse(r.done_at ?? r.updated_at ?? "") || 0;
  const same = rows.filter((r) => r.stage === "done" && r.id !== next.id && titleKeyOf(r.title) === key).sort((a, b) => at(b) - at(a) || b.id - a.id);
  if (!same.length) return { kind: "create" };
  const done = same[0];
  const sw = (done.switch_name ?? "").trim();
  if (sw && !switchOnOf(sw, overrides, done.switch_default)) return { kind: "reopen", done, switchName: sw, why: `済んだ #${done.id} と同じ題・スイッチ ${sw} が本番で on でない` };
  return { kind: "stop", done, why: `済んだ #${done.id} と同じ題` };
}

/** 済んだ行の next_step に足す1行（止めた・元の道具） */
export function stopNoteOf(ts: string, tool: string, newRef?: string): string {
  return `[${ts} 入口] ${REDETECT_STOP_MARK}（${tool}${newRef ? `・${newRef}` : ""}・#2235）`;
}
/** 済んだ行の next_step に足す1行（開いた扱い） */
export function reopenNoteOf(ts: string, tool: string, switchName: string, newRef?: string): string {
  // スイッチ名が空＝測って閉じる書き手の点検がまた赤（緑→赤・insertGateOf の reopenOnDone）
  return `[${ts} 入口] ${REDETECT_REOPEN_MARK}: ${switchName ? `スイッチ ${switchName}` : "点検がまた赤（緑→赤）"}（${tool}${newRef ? `・${newRef}` : ""}・#2235）`;
}
/** 開いた扱いを外した印（測って閉じる書き手が緑に戻った時に足す）。最後の「開いた扱い」より後にあれば開いた扱いでない */
export const REDETECT_CLEAR_MARK = "開いた扱いを外した（また緑）";
/** 済んだ行が「開いた扱い」か（最後の開いた扱いの印が、最後の外した印より後にある） */
export const isReopenedDone = (r: { stage: string; next_step?: string | null }) => {
  if (r.stage !== "done") return false;
  const t = r.next_step ?? "";
  const a = t.lastIndexOf(REDETECT_REOPEN_MARK);
  return a >= 0 && a > t.lastIndexOf(REDETECT_CLEAR_MARK);
};
/** 済んだ行に足す1行（開いた扱いを外した・また緑） */
export function clearNoteOf(ts: string, tool: string): string {
  return `[${ts} 入口] ${REDETECT_CLEAR_MARK}（${tool}・#2235）`;
}

// ───────── 柱の子を直に作る6本の書き手の入口（統括役 01/01 21時台の選択 ア: DDL を使わず redetectGuardOf を通す） ─────────
/** 開いた行に重ねた印（足さずに重ねた） */
export const REDETECT_MERGE_MARK = "同じ題の開いた行に重ねた";
export function mergeNoteOf(ts: string, tool: string): string {
  return `[${ts} 入口] ${REDETECT_MERGE_MARK}（${tool}・#2235）`;
}
/** 作る前の判定: 同じ題の鍵の開いた行 → 重ねる／済んだ行 → 止める・開いた扱い（redetectGuardOf）／無い → 作る */
export type InsertGateResult = { kind: "create" } | { kind: "merge"; open: GuardRow; why: string } | Exclude<GuardResult, { kind: "create" }>;
const GATE_OPEN: ReadonlySet<string> = new Set(["todo", "building", "built_off", "testing", "passed", "on", "waiting_owner", "blocked"]);
/**
 * 書き手の入口の判定（純関数）。opts.reopenOnDone: 測って閉じる書き手（点検が緑で自動で済みにする check-improve-flow・reach-gap-run・decision-bridge-run）は、
 * 済んだ行と同じ題がまた出た＝緑→赤に戻った＝済んだと言えない。止めると赤が台帳から消えるので、止めずに「開いた扱い」（済んだ行に印・数えに出す）にする
 */
export function insertGateOf(
  next: { title: string | null | undefined; origin?: string | null; id?: number | null },
  rows: ReadonlyArray<GuardRow>,
  overrides: ReadonlyArray<StageRow> = [],
  opts: { reopenOnDone?: boolean } = {},
): InsertGateResult {
  if (isOwnerRequestRow({ origin: next.origin ?? null, title: next.title ?? null })) return { kind: "create" };
  const key = titleKeyOf(next.title);
  if (key.length < 4) return { kind: "create" };
  const open = rows.filter((r) => GATE_OPEN.has(r.stage) && r.id !== next.id && titleKeyOf(r.title) === key).sort((a, b) => a.id - b.id)[0];
  if (open) return { kind: "merge", open, why: `開いた #${open.id} と同じ題` };
  const g = redetectGuardOf(next, rows, overrides);
  if (g.kind === "stop" && opts.reopenOnDone) return { kind: "reopen", done: g.done, switchName: "", why: `済んだ #${g.done.id} と同じ題が点検でまた出た（緑→赤）` };
  return g;
}
/** 入口で止めて dropped にする時の訳（stall-detectors の DROP_REASON_RE に当たる語「重な」「→ #」を含む） */
export const redetectDropReasonOf = (g: Exclude<GuardResult, { kind: "create" }>, tool: string) => `${g.why}の出し直しを入口で止めた（重なり → #${g.done.id}・${tool}・#2235）`;
