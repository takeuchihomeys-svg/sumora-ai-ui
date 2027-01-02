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
  id: number; title: string | null; stage: string; switch_name?: string | null; switch_default?: string | null; parent_id?: number | null;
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
  sameOf?: (r: GuardRow) => boolean,
): GuardResult {
  if (isOwnerRequestRow({ origin: next.origin ?? null, title: next.title ?? null })) return { kind: "create" };
  const key = titleKeyOf(next.title);
  if (key.length < 4) return { kind: "create" };
  const at = (r: GuardRow) => Date.parse(r.done_at ?? r.updated_at ?? "") || 0;
  const isSame = sameOf ?? ((r: GuardRow) => titleKeyOf(r.title) === key);
  const same = rows.filter((r) => r.stage === "done" && r.id !== next.id && isSame(r)).sort((a, b) => at(b) - at(a) || b.id - a.id);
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
  return `[${ts} 入口] ${REDETECT_REOPEN_MARK}: スイッチ ${switchName}（${tool}${newRef ? `・${newRef}` : ""}・#2235）`;
}
/** 済んだ行が「開いた扱い」か（印がある） */
export const isReopenedDone = (r: { stage: string; next_step?: string | null }) => r.stage === "done" && (r.next_step ?? "").includes(REDETECT_REOPEN_MARK);

// ───────── 柱の子を直に作る6本の書き手の入口（統括役 01/01 21時台の選択 ア: DDL を使わず redetectGuardOf を通す） ─────────
// 2027-01-01 22時前 統括役の答え（そのまま）: 「測って閉じる3本は「イ（todo に戻して開き直す）」」「済んだ行は柱の今・次・床・並べ（currentKid・pillar-rank・
//   importance-floor）から全部外れます。そのため「印だけの開いた扱い」では、再発した赤が柱の列に出ず、また沈みます」「段を todo に戻し、done_at は空にします。
//   next_step の頭に「[MM/DD HH:MM 再発] 済んだ行を、同じ題の赤でまた開いた（道具名・前の済み MM/DD・赤の文の頭）」を1行足してください。commits と kb_ids は
//   そのまま残します（消さない）」「開き直しは1晩に1回まで。reach-gap の2晩目待ちの回は開き直しません」
//   「束の3本は「ア」…頭の字（decisionBundleHead・weakBundleHead と同じ形）で済んだ行も照らしてください」
/** 再発で開き直した1行の印（[MM/DD HH:MM 再発]）。ledger-flow-balance が数える */
export const REDETECT_REDO_RE = /\[(\d{2})\/(\d{2}) (\d{2}):(\d{2}) 再発\]/g;
/**
 * 開け直しの1行。頭の印 [MM/DD HH:MM 再発] は前と同じ（ledger-flow-balance の数え・1晩に1回の判定がそのまま読む）。
 * recur があれば印のすぐ後に「また出た N回目（MM/DD）・前に閉じた訳（MM/DD）: 訳」（#2235 ア・recurHeadOf）。後ろは前と同じ「済んだ行を、同じ題の赤でまた開いた（…）」
 */
export function redoNoteOf(ts: string, tool: string, prevDone: string, redHead: string, recur?: RecurNote): string {
  const tail = `済んだ行を、同じ題の赤でまた開いた（${tool}・前の済み ${prevDone || "?"}${redHead ? `・${redHead}` : ""}）`;
  return recur ? `[${ts} 再発] ${recurHeadOf(recur, ts.slice(0, 5))}｜${tail}` : `[${ts} 再発] ${tail}`;
}

// ───────── また出た回数と前に閉じた訳（#2235 ア・統括役 01/02 16時台の答え） ─────────
// 2027-01-02 作業員W1（統括役の答え・そのまま）:
//   「improve-flow は「閉じた同じ名の行を開け直して、また出た回数を数える」。開け直す時は work_item_events に1行、題は変えず、next_step の頭に
//    「また出た N回目（MM/DD）・前に閉じた訳 …」を足す。3回目からは「直し方が足りていない＝土台の穴」として、親の柱の今やる1つの候補に上げる」
//   同じ日の続き: 「N回目の数え方: あなたの案（同じ題の鍵の前の行の数＋再発の1行の数＋今回）でよいです。3回目からは「前に閉じた訳」を並べて、
//    柱の子として一段上の根の行にまとめる候補として出す（自動で段は変えない）」
// 本番の数（01/02 16時台・軽い読み）: 関所（01/01 夜）の前の7日に、改善の流れの詰まりの行 106本のうち 58本が、済んだ同じ題の後の作り直し
//   （絶対リストの行は同じ題で 10本）。関所の後（01/02 10:41〜）は作り直し 0・開け直し 3。今までの開け直しの1行は「前の済み MM/DD・赤の頭」だけで、
//   何回目か・前に何で閉じたかが行に無い＝9回閉じて9回また出た行も1回目と同じ並びに沈む（開いた行で同じ題の歴史が 3回目より後の物 6本・柱8 の自動の帯か束の下）。
// 理解の書面（絶対ルール 8）:
//   ① 形＝開け直しの手（関所の redo）の中の分かれ道: また出た回数 N が RECUR_HOLE_MIN より小さい → 回数と前に閉じた訳の1行／以上 → その1行に
//      「土台の穴・根の行にまとめる候補・前に閉じた訳の並び」を足す。どちらも段を todo に戻す今までの手へ合流。
//      候補の一覧（recurRootCandidatesOf）は開いた行を毎回数え直して出すだけ（書かない・段を変えない・まとめるかは統括役が決める）
//   ② 前提: 数え＝同じ題の行（やめた行を除く・この行も入れる）の数 − 1（関所の前の作り直し・1本目は数えない）＋ 再発の1行の数（同じ題の行の全部）。
//      開け直す時はこれ＋1（今回）。同じ題の照らし方は関所と同じ（gateSameOf: 束の書き手は題の頭・同じ親）。
//      前に閉じた訳＝check-improve-flow が緑で閉じた時の「点検で緑に戻った（…Z）: 訳」。束の書き手の閉じた1行は形がまちまち＝読まずに「記録なし」
//      （前の済みの日は今まで通り後ろに出る）。例外: 竹内さんの頼みの行・題の鍵が短い行は関所を通らない（今まで通り）
//   ③ 入れ物: 再発の1行（頭の印は変えない）・work_item_events の注（「#2235 再発で開き直した」の頭は変えない＝数えの SQL がそのまま読む）・候補は純関数
//   ④ 言い直し: 閉じた物がまた出たら、何回目か・前は何で閉じたかを行の頭に書く。3回目からは閉じ方（直し方）が根に届いていない印なので、
//      前に閉じた訳を並べて、柱の下に根の行を1本立ててまとめる候補に出す。段は自動で変えない
/** 土台の穴の線（また出た 3回目から） */
export const RECUR_HOLE_MIN = 3;
/** 3回目からの印（開け直しの1行・work_item_events の注・候補の1行が同じ字） */
export const RECUR_HOLE_MARK = "直し方が足りていない＝土台の穴";
/** 前に閉じた訳の1つ（at＝JST の MM/DD・ms＝並べの時刻） */
export type CloseReason = { id: number; at: string; ms: number; why: string };
/** 開け直しの1行に足す物（n＝今回を入れたまた出た回数・pillar＝根の行を立てる柱） */
export type RecurNote = { n: number; reasons: ReadonlyArray<CloseReason>; pillar?: number | null };
/** 数えに使う行の形 */
export type RecurRow = { id: number; title?: string | null; stage: string; next_step?: string | null; done_at?: string | null; parent_id?: number | null };

const RECUR_WHY_MAX = 36;
/** check-improve-flow が緑で閉じた時の1行（syncFlowLedger の「点検で緑に戻った（YYYY-MM-DDTHH:MMZ）: 訳」・12/31 までの全部置き換えの形も同じ字） */
const FLOW_CLOSE_RE = /点検で緑に戻った（(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})Z）[:：]\s*([^\n]*)/g;
const mmddJst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(5, 10).replace("-", "/");
const clipWhy = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > RECUR_WHY_MAX ? `${t.slice(0, RECUR_WHY_MAX)}…` : t; };

/** また出た回数（今回を入れない）: 同じ題の行（やめた行を除く・この行も入れる）の数 − 1 ＋ 再発の1行の数（同じ題の行の全部） */
export function recurTimesOf(rows: ReadonlyArray<Pick<RecurRow, "stage" | "next_step">>): number {
  const live = rows.filter((r) => r.stage !== "dropped");
  if (!live.length) return 0;
  let stamps = 0;
  for (const r of live) stamps += [...String(r.next_step ?? "").matchAll(REDETECT_REDO_RE)].length;
  return live.length - 1 + stamps;
}

/** 前に閉じた訳（新しい順・同じ日の同じ訳は1つ・max まで）: 同じ題の行の全部の next_step から「点検で緑に戻った（…Z）: 訳」を集める */
export function closeReasonsOf(rows: ReadonlyArray<Pick<RecurRow, "id" | "next_step">>, max = 4): CloseReason[] {
  const all: CloseReason[] = [];
  for (const r of rows) {
    for (const m of String(r.next_step ?? "").matchAll(FLOW_CLOSE_RE)) {
      const ms = Date.parse(`${m[1]}T${m[2]}:00Z`);
      if (Number.isFinite(ms)) all.push({ id: r.id, at: mmddJst(ms), ms, why: clipWhy(m[3]) });
    }
  }
  all.sort((a, b) => b.ms - a.ms || b.id - a.id);
  const seen = new Set<string>();
  const out: CloseReason[] = [];
  for (const c of all) {
    const k = `${c.at}|${c.why}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

/** 開け直しの1行の頭（印の後ろ）: 「また出た N回目（MM/DD）・前に閉じた訳（MM/DD）: 訳」。3回目からは土台の穴・根の行にまとめる候補・前に閉じた訳の並び */
export function recurHeadOf(r: RecurNote, day: string): string {
  if (r.n < RECUR_HOLE_MIN) {
    const last = r.reasons[0];
    return `また出た ${r.n}回目（${day}）・${last ? `前に閉じた訳（${last.at}）: ${last.why}` : "前に閉じた訳: 記録なし"}`;
  }
  const list = r.reasons.length ? r.reasons.map((c) => `${c.at} ${c.why}`).join("／") : "記録なし";
  return `また出た ${r.n}回目（${day}）＝${RECUR_HOLE_MARK}（${r.pillar ? `柱 #${r.pillar}` : "柱"} の子の根の行にまとめる候補・段は自動で変えない）・前に閉じた訳: ${list}`;
}

/** 柱までの親の読み（id → 親・題） */
export type ParentInfo = { parent_id: number | null; title: string | null };
/** 行から親をたどって柱（題が「【絶対・柱」）に着くか: { pillar, via＝柱のすぐ下の行（その行自身が柱の子ならその行） }・着かなければ null（8段まで・輪は止める） */
export function pillarViaOf(id: number, parents: ReadonlyMap<number, ParentInfo>): { pillar: number; via: number } | null {
  let cur = Number(id);
  const seen = new Set<number>();
  for (let d = 0; d < 8; d++) {
    if (seen.has(cur)) return null;
    seen.add(cur);
    const p = parents.get(cur)?.parent_id;
    if (p == null) return null;
    if (String(parents.get(Number(p))?.title ?? "").startsWith("【絶対・柱")) return { pillar: Number(p), via: cur };
    cur = Number(p);
  }
  return null;
}

/** 根の行にまとめる候補の1つ（via＝柱の子の下にいる時の柱の子） */
export type RecurCandidate = { id: number; title: string; n: number; pillar: number | null; via: number | null; reasons: CloseReason[] };
const RECUR_CLOSED: ReadonlySet<string> = new Set(["done", "on", "dropped"]);
/**
 * 根の行にまとめる候補（純関数・書かない・段を変えない）: 開いた行（済み・on・やめた でない）のうち、同じ題の鍵の行で数えた「また出た回数」が min 以上の物。
 * rows＝題の行（同じ題の済んだ行も入れる）・parents＝柱までの親（rows の行の親も入れる）。並べは回数の多い順→番号
 */
export function recurRootCandidatesOf(rows: ReadonlyArray<RecurRow>, parents: ReadonlyMap<number, ParentInfo>, min = RECUR_HOLE_MIN): RecurCandidate[] {
  const groups = new Map<string, RecurRow[]>();
  for (const r of rows) {
    if (r.stage === "dropped") continue;
    const k = titleKeyOf(r.title);
    if (k.length < 4) continue;
    const g = groups.get(k);
    if (g) g.push(r); else groups.set(k, [r]);
  }
  const out: RecurCandidate[] = [];
  for (const g of groups.values()) {
    const open = g.filter((r) => !RECUR_CLOSED.has(r.stage));
    if (!open.length) continue;
    const n = recurTimesOf(g);
    if (n < min) continue;
    const reasons = closeReasonsOf(g);
    for (const r of open) {
      const p = pillarViaOf(r.id, parents);
      out.push({ id: Number(r.id), title: String(r.title ?? "").slice(0, 60), n, pillar: p?.pillar ?? null, via: p && p.via !== Number(r.id) ? p.via : null, reasons });
    }
  }
  return out.sort((a, b) => b.n - a.n || a.id - b.id);
}

/** 候補の1行（check-improve-flow --ledger の出力）。list が null＝読めなかった */
export function recurLine(list: ReadonlyArray<RecurCandidate> | null, error?: string): string {
  const label = `また出た${RECUR_HOLE_MIN}回目からの行（${RECUR_HOLE_MARK}・柱の子の根の行にまとめる候補・段は自動で変えない・#2235 ア）`;
  if (!list) return `- ${label}: 読めなかった${error ? `（${error}）` : ""}`;
  if (!list.length) return `- ${label}: 0本`;
  const head = list.slice(0, 8).map((c) => `#${c.id} ${c.n}回目（${c.pillar ? `柱 #${c.pillar}` : "柱の外"}${c.via ? `・#${c.via} の下` : ""}${c.reasons[0] ? `・前に閉じた訳 ${c.reasons[0].at} ${c.reasons[0].why}` : ""}）`).join("・");
  return `- ${label}: ${list.length}本（${head}${list.length > 8 ? "・ほか" : ""}）`;
}
/** next_step の頭に1行（頭が【線】の行なら線の次に＝線を頭に残す） */
export function withHeadLine(prev: string | null | undefined, line: string): string {
  const p = prev ?? "";
  if (!p) return line;
  const nl = p.indexOf("\n");
  const first = nl < 0 ? p : p.slice(0, nl);
  if (first.trimStart().startsWith("【線】")) return nl < 0 ? `${p}\n${line}` : `${first}\n${line}\n${p.slice(nl + 1)}`;
  return `${line}\n${p}`;
}
/** 晩の鍵（JST の 12時から次の日の 12時まで＝1晩・examNightKeyOf・foundationGapNightOf と同じ） */
export const gateNightKeyOf = (ms: number) => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
/** 再発の1行の時刻（ms・年は今の JST の年・今より1日を超えて先なら前の年） */
export function redoStampsOf(next: string | null | undefined, nowMs: number): number[] {
  const y = Number(new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 4));
  const out: number[] = [];
  for (const m of (next ?? "").matchAll(REDETECT_REDO_RE)) {
    const at = (yy: number) => Date.UTC(yy, Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4])) - 9 * 3_600_000;
    const t = at(y);
    out.push(t > nowMs + 86_400_000 ? at(y - 1) : t);
  }
  return out;
}
/** この晩にもう開き直したか（1晩に1回まで） */
export const redoneTonight = (next: string | null | undefined, nowMs: number) => redoStampsOf(next, nowMs).some((t) => gateNightKeyOf(t) === gateNightKeyOf(nowMs));
/** 開いた行に重ねた印（足さずに重ねた） */
export const REDETECT_MERGE_MARK = "同じ題の開いた行に重ねた";
export function mergeNoteOf(ts: string, tool: string): string {
  return `[${ts} 入口] ${REDETECT_MERGE_MARK}（${tool}・#2235）`;
}
/** 作る前の判定: 同じ題の鍵の開いた行 → 重ねる／済んだ行 → 止める・開いた扱い（redetectGuardOf）・測って閉じる書き手は開き直す（redo）／無い → 作る */
export type InsertGateResult = { kind: "create" } | { kind: "merge"; open: GuardRow; why: string } | { kind: "redo"; done: GuardRow; why: string } | Exclude<GuardResult, { kind: "create" }>;
const GATE_OPEN: ReadonlySet<string> = new Set(["todo", "building", "built_off", "testing", "passed", "on", "waiting_owner", "blocked"]);
// 頭は記号を残して比べる（「」や（ が切れ目＝「連携」と「連携の切れ」を取り違えない）。空白の揺れと全角・半角だけ消す
const headNorm = (s: string | null | undefined) => (s ?? "").normalize("NFKC").replace(/[\s\u3000]+/g, "");
/**
 * 関所の照らし方（insertGateOf と開け直しのまた出た回数の数えが同じ物を使う・#2235 ア）: 頭があれば頭（記号を残して比べる・parentId があれば同じ親の行だけ）・
 * 無ければ題の鍵。鍵（か頭）が短い時は null（照らさずに作る）
 */
export function gateSameOf(next: { title: string | null | undefined }, opts: { head?: string | null; parentId?: number | null } = {}): { same: (r: GuardRow) => boolean; byHead: boolean } | null {
  const headKey = opts.head ? headNorm(opts.head) : "";
  const key = titleKeyOf(next.title);
  if ((headKey || key).length < 4) return null;
  return headKey
    ? { same: (r: GuardRow) => headNorm(r.title).startsWith(headKey) && (opts.parentId == null || r.parent_id === opts.parentId), byHead: true }
    : { same: (r: GuardRow) => titleKeyOf(r.title) === key, byHead: false };
}
/**
 * 書き手の入口の判定（純関数）。opts.reopenOnDone: 測って閉じる書き手（点検が緑で自動で済みにする check-improve-flow・reach-gap-run・decision-bridge-run）は、
 * 済んだ行と同じ題がまた出た＝緑→赤に戻った＝済んだと言えない。止めると赤が台帳から消え、印だけでは柱の列に出ないので、開き直す（redo＝段を todo に戻す）。
 * opts.head: 題に数や時刻が入る束の書き手（決めの橋・弱い所・pillar-intake の束）は、題の頭（数の前まで）で照らす。opts.parentId があれば同じ親の行だけ
 */
export function insertGateOf(
  next: { title: string | null | undefined; origin?: string | null; id?: number | null },
  rows: ReadonlyArray<GuardRow>,
  overrides: ReadonlyArray<StageRow> = [],
  opts: { reopenOnDone?: boolean; head?: string | null; parentId?: number | null } = {},
): InsertGateResult {
  if (isOwnerRequestRow({ origin: next.origin ?? null, title: next.title ?? null })) return { kind: "create" };
  const sg = gateSameOf(next, opts);
  if (!sg) return { kind: "create" };
  const sameOf = sg.same;
  const headKey = sg.byHead;
  const open = rows.filter((r) => GATE_OPEN.has(r.stage) && r.id !== next.id && sameOf(r)).sort((a, b) => a.id - b.id)[0];
  if (open) return { kind: "merge", open, why: `開いた #${open.id} と同じ題${headKey ? "の頭" : ""}` };
  const g = redetectGuardOf(next, rows, overrides, sameOf);
  if (g.kind !== "create" && opts.reopenOnDone) return { kind: "redo", done: g.done, why: `済んだ #${g.done.id} と同じ題${headKey ? "の頭" : ""}が点検でまた赤（緑→赤）` };
  return g;
}
/** 入口で止めて dropped にする時の訳（stall-detectors の DROP_REASON_RE に当たる語「重な」「→ #」を含む） */
export const redetectDropReasonOf = (g: Exclude<GuardResult, { kind: "create" }>, tool: string) => `${g.why}の出し直しを入口で止めた（重なり → #${g.done.id}・${tool}・#2235）`;
