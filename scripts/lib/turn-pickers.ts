// scripts/lib/turn-pickers.ts — 竹内さんの AIX の番に「押したボタン＋主のピッカー」をつなぐ（台帳 #1736・純関数・LLM 0・DB 0・本文なし・会話 id は頭8字）
//
// 2026-12-25 作業員W2（統括役 12/25 19:30「#1736 aix_usage_logs.picker_choices（9/27 から・1,769行・名前だけ・文なし）を全部の記録の番の表に
//   頭8字＋押した時刻でつなぐ・つながらない数と訳・9/27 より前は『記録なし』・DB は晩」・竹内さん「状況を把握→道を決める→その道の中で
//   地図の駅・分かれ道・場面ごとに竹内さんの過去の一手を引く（AIX はボタン＋ピッカーまで）」）:
//   理解の書面 ① 形＝合流（番の表と押した記録の2つを、番の最初の AIX の1点で結ぶ）。順に行う手ではない。
//   ② 前提: 表の一手 act は「番の始め−1秒〜番の終わり の、送った AIX の記録（sent_at あり）で一番早い物」の種類（full-record-turns の fullTurnsOf の inTurn と同じ）。
//      表に番の終わり（endAt）は無い→次の竹内さんの番の始めを外の枠にする。一番早い記録は下の枠が同じなので表の物と同じになる（種類が act と違えば type_mismatch で数える＝自分の確かめ）。
//      入口: 固定の写し（表を作った時刻 snapshot まで）。例外: picker_choices の最初（DB で 2026-09-27 07:58Z）より前の番＝『記録なし』・aix:unknown の番（記録が無い）・
//      表を作った後の記録・ほかの書き手の番・同じ番の2つ目以降・送っていない記録・試しの会話。
//   ③ 入れ物: 表（turns.jsonl）にピッカーの列は無い・写しのファイルは指紋つきで固定→別のファイル turn-pickers.jsonl を写しの横に置く
//      （会話の頭8字＋番の番号・ボタン＋ピッカーの鍵・状態）。A8 の「ボタン＋ピッカー」の粒がこれを読む。記録の値は一覧（AIX_CATALOG）の名前だけ書く（一覧に無い値は書かない）。
//   ④ 言い直し: 竹内さんが AIX を押した番ごとに「どのボタンのどのピッカーを選んだか」を足し、ボタン＋ピッカーの上位1〜4の物差しを測れるようにする。
//      つながらない押した記録は数と訳を出す。9/27 より前の番は『記録なし』（外れではない）。
//   同じ型: 主のピッカーがあるボタン 11 のうち catalogKeyOfPress に場合が無いのは cost_explain の1つ（本番の鍵の数えでも button_only）＝ここは主のピッカーの値を読んで鍵にする（本番の関数は変えない）
import { AIX_CATALOG, MAIN_PICKER_FIELD, catalogKeyOfPress } from "../../app/lib/aix-catalog";

const H = 3_600_000;
/** 表の nextCustH は 0.1時間（6分）に丸めてある＝次のお客様の通の前後 3分は境目（どちらとも言えない） */
export const PICKER_BOUNDARY_MS = 3 * 60_000;
/** aix:unknown の番の直前（時刻のずれ）とみなす幅 */
export const PICKER_NEAR_UNKNOWN_MS = 120_000;

export type PressDbRow = {
  conversation_id: string | null; aix_type: string | null;
  check_pattern?: string | null; send_mode?: string | null; app_sub_mode?: string | null; picker_choices?: unknown;
  created_at: string; sent_at: string | null;
};
/** 押した記録の鍵の状態: recorded＝ピッカーまで記録／no_picker＝ピッカーの無いボタン／unknown_value＝記録の値が一覧に無い／unknown_button＝一覧に無いボタン／empty＝ピッカーのあるボタンで値の記録なし */
export type PressKeyStatus = "recorded" | "no_picker" | "unknown_value" | "unknown_button" | "empty";
/** 手元に置く押した記録（名前と時刻だけ・文と picker_choices の中身は置かない） */
export type PressRow = { c: string; t: string; cMs: number; sMs: number | null; key: string; ks: PressKeyStatus; pc: boolean };

const CATALOG_KEYS: ReadonlySet<string> = new Set(AIX_CATALOG.map((e) => e.key));
const CATALOG_TYPES: ReadonlySet<string> = new Set(AIX_CATALOG.map((e) => e.aixType));
const NO_PICKER_TYPES: ReadonlySet<string> = new Set(AIX_CATALOG.filter((e) => !e.picker).map((e) => e.aixType));

/** 押した記録 → ボタン＋主のピッカーの鍵（名前だけ・文は渡さない＝推定しない）。値が一覧に無い時は値を書かない */
export function pressKeyOf(r: Pick<PressDbRow, "aix_type" | "check_pattern" | "send_mode" | "app_sub_mode" | "picker_choices">): { key: string; ks: PressKeyStatus } {
  const t = String(r.aix_type ?? "").trim();
  if (!CATALOG_TYPES.has(t)) return { key: t || "(種類なし)", ks: "unknown_button" };
  if (NO_PICKER_TYPES.has(t)) return { key: t, ks: "no_picker" };
  const k = catalogKeyOfPress({ aix_type: t, check_pattern: r.check_pattern ?? null, send_mode: r.send_mode ?? null, app_sub_mode: r.app_sub_mode ?? null, picker_choices: r.picker_choices, text: null });
  let key: string | null = k.source === "recorded" ? k.key : null;
  if (!key) {
    // catalogKeyOfPress に場合の無いボタン（12/25 は cost_explain だけ）も、主のピッカーの値が記録にあれば鍵にする
    const f = MAIN_PICKER_FIELD[t];
    const pc = r.picker_choices && typeof r.picker_choices === "object" ? (r.picker_choices as Record<string, unknown>) : {};
    const v = f ? pc[f] : undefined;
    const s = typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
    if (s) key = `${t}/${s}`;
  }
  if (!key) return { key: t, ks: "empty" };
  return CATALOG_KEYS.has(key) ? { key, ks: "recorded" } : { key: `${t}/(一覧に無い値)`, ks: "unknown_value" };
}

/** DB の行 → 手元の行（会話は頭8字・時刻は ms・picker_choices は有り無しだけ） */
export function pressRowOf(r: PressDbRow): PressRow | null {
  const cMs = Date.parse(r.created_at);
  if (!r.conversation_id || !Number.isFinite(cMs)) return null;
  const s = r.sent_at ? Date.parse(r.sent_at) : NaN;
  const { key, ks } = pressKeyOf(r);
  return { c: String(r.conversation_id).slice(0, 8), t: String(r.aix_type ?? ""), cMs, sMs: Number.isFinite(s) ? s : null, key, ks, pc: r.picker_choices !== null && r.picker_choices !== undefined };
}

export type JoinTurn = { conv: string; n: number; at: string; act?: string | null; scope?: string | null; nextCustH?: number | null };
/** 番の状態: 押した記録の鍵の状態のほか none_before＝picker_choices の最初より前で値の記録なし（記録なし）／no_row＝aix:unknown の番／row_missing＝枠に送った記録が無い／type_mismatch＝一番早い記録の種類が act と違う */
export type TurnPickStatus = PressKeyStatus | "none_before" | "no_row" | "row_missing" | "type_mismatch";
export const TURN_PICK_NOTE: Readonly<Record<TurnPickStatus, string>> = {
  recorded: "ボタン＋ピッカーまで記録",
  no_picker: "ピッカーの無いボタン（ボタンで足りる）",
  unknown_value: "記録の値が一覧に無い",
  unknown_button: "一覧に無いボタン",
  empty: "記録が空（ピッカーのあるボタン・9/27 より後）",
  none_before: "記録なし（9/27 より前）",
  no_row: "AIX の記録が無い番（aix:unknown）",
  row_missing: "枠に送った記録が無い（表の後に変わった）",
  type_mismatch: "一番早い記録の種類が表と違う",
};
/** ボタン＋ピッカーが分かる（A8 の粒の正解に使える）状態 */
export const PICK_KNOWN: ReadonlySet<TurnPickStatus> = new Set<TurnPickStatus>(["recorded", "no_picker", "unknown_value", "unknown_button"]);
export type TurnPick = { conv: string; n: number; at: string; act: string; scope: string | null; status: TurnPickStatus; key: string | null };

/** つながらない押した記録の訳 */
export type PressMiss = "not_sent" | "test_conv" | "no_conv" | "after_table" | "near_unknown_turn" | "before_first_turn" | "second_in_turn" | "in_unknown_turn" | "in_reply_turn" | "boundary" | "outside_turn";
export const PRESS_MISS_NOTE: Readonly<Record<PressMiss, string>> = {
  not_sent: "送っていない（sent_at が無い＝表も使わない）",
  test_conv: "試しの会話",
  no_conv: "会話が表に無い（竹内さんの番が無い会話）",
  after_table: "表を作った後の記録",
  near_unknown_turn: "AIX の種類が分からない番の直前（時刻のずれ・2分の内）",
  before_first_turn: "その会話の竹内さんの最初の番より前（ほかの書き手の番）",
  second_in_turn: "同じ番の2つ目以降の AIX（番の一手は最初の AIX）",
  in_unknown_turn: "AIX の種類が分からない番の枠の中",
  in_reply_turn: "返信の番の枠の中（番の終わりの切れの違い）",
  boundary: "次のお客様の通の前後3分（丸めの境目）",
  outside_turn: "竹内さんの番の外（次のお客様の通の後・ほかの書き手の番）",
};

/**
 * 番の表と押した記録を結ぶ（純関数）。AIX の番ごとに一番早い送った記録を当て、余った記録は訳を付けて返す。
 * snapshotMs＝表を作った時刻・pcFirstMs＝picker_choices の最初の記録の時刻・testConvs＝試しの会話の頭8字
 */
export function joinTurnPickers(turns: ReadonlyArray<JoinTurn>, rows: ReadonlyArray<PressRow>, o: { snapshotMs: number; pcFirstMs: number; testConvs?: ReadonlySet<string> }): { picks: TurnPick[]; miss: Array<PressMiss | null>; usedBy: Array<number | null> } {
  const tBy = new Map<string, Array<JoinTurn & { ms: number }>>();
  for (const t of turns) {
    const ms = Date.parse(t.at);
    if (!Number.isFinite(ms)) continue;
    if (!tBy.has(t.conv)) tBy.set(t.conv, []);
    tBy.get(t.conv)!.push({ ...t, ms });
  }
  for (const xs of tBy.values()) xs.sort((a, b) => a.ms - b.ms || a.n - b.n);
  const rBy = new Map<string, number[]>();
  rows.forEach((r, i) => { if (r.sMs === null) return; if (!rBy.has(r.c)) rBy.set(r.c, []); rBy.get(r.c)!.push(i); });
  for (const xs of rBy.values()) xs.sort((a, b) => rows[a].sMs! - rows[b].sMs! || rows[a].cMs - rows[b].cMs);
  const usedBy: Array<number | null> = rows.map(() => null);
  const picks: TurnPick[] = [];
  for (const [conv, ts] of tBy) {
    const ri = rBy.get(conv) ?? [];
    for (let k = 0; k < ts.length; k++) {
      const t = ts[k];
      const act = String(t.act ?? "");
      if (!act.startsWith("aix:")) continue;
      const base = { conv, n: t.n, at: t.at, act, scope: t.scope ?? null };
      if (act === "aix:unknown") { picks.push({ ...base, status: "no_row", key: null }); continue; }
      const lo = t.ms - 1000, hi = k + 1 < ts.length ? ts[k + 1].ms : Infinity;
      const inWin = ri.filter((i) => rows[i].sMs! >= lo && rows[i].sMs! < hi);
      if (!inWin.length) { picks.push({ ...base, status: "row_missing", key: null }); continue; }
      // 同じ時刻の記録が並ぶ時は種類が act と同じ物を先に（表の並びと揃える）
      const first = rows[inWin[0]].sMs!;
      const same = inWin.filter((i) => rows[i].sMs === first);
      const want = act.slice(4);
      const hit = same.find((i) => rows[i].t === want) ?? inWin[0];
      const r = rows[hit];
      if (r.t !== want) { picks.push({ ...base, status: "type_mismatch", key: null }); continue; }
      usedBy[hit] = picks.length;
      const status: TurnPickStatus = r.ks === "empty" ? (t.ms < o.pcFirstMs ? "none_before" : "empty") : r.ks;
      picks.push({ ...base, status, key: PICK_KNOWN.has(status) ? r.key : null });
    }
  }
  const test = o.testConvs ?? new Set<string>();
  const miss: Array<PressMiss | null> = rows.map((r, i): PressMiss | null => {
    if (usedBy[i] !== null) return null;
    if (r.sMs === null) return "not_sent";
    if (test.has(r.c)) return "test_conv";
    const ts = tBy.get(r.c);
    if (!ts) return "no_conv";
    if (r.sMs >= o.snapshotMs) return "after_table";
    if (ts.some((u) => u.act === "aix:unknown" && r.sMs! >= u.ms - PICKER_NEAR_UNKNOWN_MS && r.sMs! < u.ms - 1000)) return "near_unknown_turn";
    let k = -1;
    for (let q = 0; q < ts.length; q++) if (ts[q].ms - 1000 <= r.sMs) k = q;
    if (k < 0) return "before_first_turn";
    const t = ts[k];
    const custMs = typeof t.nextCustH === "number" && Number.isFinite(t.nextCustH) ? t.ms + t.nextCustH * H : Infinity;
    if (Number.isFinite(custMs) && Math.abs(r.sMs - custMs) <= PICKER_BOUNDARY_MS) return "boundary";
    if (r.sMs < custMs) { const a = String(t.act ?? ""); return a === "aix:unknown" ? "in_unknown_turn" : a.startsWith("aix:") ? "second_in_turn" : "in_reply_turn"; }
    return "outside_turn";
  });
  return { picks, miss, usedBy };
}

const inc = (m: Record<string, number>, k: string, v = 1) => { m[k] = (m[k] ?? 0) + v; };
export type PickJoinSummary = {
  turns: { aix: number; byStatus: Record<string, number>; inScope: number; inScopeByStatus: Record<string, number>; before: Record<string, number>; after: Record<string, number>; byButton: Record<string, Record<string, number>> };
  presses: { all: number; used: number; byMiss: Record<string, number>; pc: { all: number; used: number; byMiss: Record<string, number> } };
};
/** 数えるだけ（本文なし） */
export function pickJoinSummary(picks: ReadonlyArray<TurnPick>, rows: ReadonlyArray<PressRow>, j: { miss: ReadonlyArray<PressMiss | null>; usedBy: ReadonlyArray<number | null> }, pcFirstMs: number): PickJoinSummary {
  const byStatus: Record<string, number> = {}, inScopeByStatus: Record<string, number> = {}, before: Record<string, number> = {}, after: Record<string, number> = {};
  const byButton: Record<string, Record<string, number>> = {};
  let inScope = 0;
  for (const p of picks) {
    inc(byStatus, p.status);
    if (p.scope === "in") { inScope++; inc(inScopeByStatus, p.status); }
    inc(Date.parse(p.at) < pcFirstMs ? before : after, p.status);
    inc((byButton[p.act.slice(4)] ??= {}), p.status);
  }
  const byMiss: Record<string, number> = {}, pcMiss: Record<string, number> = {};
  let used = 0, pcAll = 0, pcUsed = 0;
  rows.forEach((r, i) => {
    if (r.pc) pcAll++;
    if (j.usedBy[i] !== null) { used++; if (r.pc) pcUsed++; return; }
    const w = j.miss[i] ?? "(訳なし)";
    inc(byMiss, w);
    if (r.pc) inc(pcMiss, w);
  });
  return { turns: { aix: picks.length, byStatus, inScope, inScopeByStatus, before, after, byButton }, presses: { all: rows.length, used, byMiss, pc: { all: pcAll, used: pcUsed, byMiss: pcMiss } } };
}
