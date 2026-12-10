// app/lib/time-map-record-server.ts — 時間の地図（#808）の見張りの印を書く口（作業員C・2026-12-09・TIME_MAP_RECORD 既定 off・記録だけ）
//   ＋材料の1行（TIME_MAP_LINE・既定 off・2026-12-09 作業員C・統括役「全部前倒し」）: on の時だけ予定表の1行を返す（呼ぶ側が材料に足す）・印 time_map＝1行の字数・申込以降は出さない
//   brain-core の関数の本体が大きすぎて型の流れの解析が止まる（TS「too large for control flow analysis」）ので、判断と書き込みはここに置き、brain-core からは1行で呼ぶ。
//   DB は読まない（brain-core が既に読んだ物だけを受け取る）。失敗しても投げない（本処理を止めない）。
import { timeMapRecordOn, timeMapLineStagedOn, timeMapMaterialText, timeMapFromSources, timeMapDropFactsDup, type CalLite, type OverdueLite } from "./time-map-record";
import { timeFactsEnabled } from "./time-facts";
import { moveInFor } from "./move-in-line";
import { noteWatchMaterials } from "./line-watch-materials-server";
import type { MaterialBlock } from "./material-priority";
// 2026-12-09 晩 作業員L2代目（統括役「全部前倒し」・作業員C の予定表の2件）: ① 内覧の日の食い違いのそろえ（TIME_MAP_VIEWING_ALIGN）② 管理会社の休み・営業時間外の1行（TIME_MAP_MGMT_CLOSED_LINE）。どちらも既定 off・中身は time-map-align
import { timeMapViewingAlignOn, timeMapMgmtClosedLineOn, viewingAlignMark, mgmtStateAt, mgmtClosedLine, mgmtClosedMark, checkKindOf } from "./time-map-align";
import { checkPromiseFlowOf } from "./check-promise-flow";

export function noteTimeMapTurn(a: {
  conversationId: string | null | undefined; postApply: boolean;
  moveInTime: string | null | undefined; msgs: ReadonlyArray<{ sender: string; text?: string | null; created_at: string }>;
  upcomingViewing?: { ymd: string | null; time: string | null } | null;
  timeline?: { viewings: ReadonlyArray<CalLite>; promises: ReadonlyArray<CalLite> } | null;
  overdue?: ReadonlyArray<OverdueLite> | null;
  /** TIME_MAP_LINE: 前に材料があるか（空行で区切る）・印の入れ物（time_map＝1行の字数）・材料の控えの行（MATERIAL_PRIORITY） */
  hasPrev?: boolean; marks?: Record<string, number>; blocks?: MaterialBlock[];
  /** TIME_MAP_MGMT_CLOSED_LINE: 確認の番の見分け（check-promise-flow）に使う行動台帳の入力（brainLedgerInput の messages・recentAixRows） */
  ledger?: { messages: ReadonlyArray<unknown>; recentAixRows?: ReadonlyArray<unknown> | null } | null;
}): string {
  const mgmt = mgmtClosedText(a);
  const tm = timeMapText({ ...a, hasPrev: !!a.hasPrev || !!mgmt });
  return mgmt + tm;
}

/** ② 管理会社の休み・営業時間外の1行（TIME_MAP_MGMT_CLOSED_LINE・既定 off・申込以降は出さない）。印 mgmt_closed_line（1=休みの日・2=営業時間外） */
function mgmtClosedText(a: Parameters<typeof noteTimeMapTurn>[0]): string {
  try {
    if (!timeMapMgmtClosedLineOn() || !a.conversationId || a.postApply || !a.ledger) return "";
    const nowMs = Date.now();
    const st = mgmtStateAt(nowMs);
    if (st.open && !st.afterHours) return "";
    const flow = checkPromiseFlowOf(a.ledger.messages as never, (a.ledger.recentAixRows ?? []) as never, nowMs);
    const kind = checkKindOf(a.ledger.messages as never, nowMs);
    const ln = mgmtClosedLine(st, flow, kind);
    if (!ln) return "";
    if (a.marks) a.marks.mgmt_closed_line = mgmtClosedMark(st, ln, kind);
    a.blocks?.push({ key: "mgmt_closed_line", text: ln, from: "cs" });
    console.log(JSON.stringify({ tag: "brain:mgmt-closed-line", conversationId: a.conversationId, open: st.open, hour: st.hour, scene: flow.scene, kind }));
    return `${a.hasPrev ? "\n\n" : ""}${ln}`;
  } catch (e) {
    console.warn("[mgmt-closed-line] skipped:", e instanceof Error ? e.message : String(e));
    return "";
  }
}

function timeMapText(a: Parameters<typeof noteTimeMapTurn>[0]): string {
  try {
    const recOn = timeMapRecordOn(), lineOn = timeMapLineStagedOn();
    if ((!recOn && !lineOn) || !a.conversationId || a.postApply) return "";
    const alignOn = timeMapViewingAlignOn();
    const nowMs = Date.now();
    const moveIn = moveInFor({ registered: a.moveInTime ?? null, customerMsgs: a.msgs.filter((m) => m.sender === "customer").map((m) => ({ text: m.text ?? null, created_at: m.created_at })), nowIso: new Date(nowMs).toISOString() });
    const { events, rec } = timeMapFromSources({
      nowMs, moveIn,
      upcomingViewing: a.upcomingViewing ? { ymd: a.upcomingViewing.ymd, time: a.upcomingViewing.time } : null,
      calendar: a.timeline ? [...a.timeline.viewings, ...a.timeline.promises] : null,
      overdue: a.overdue ?? null,
      alignViewings: alignOn, msgs: alignOn ? a.msgs : null,
    });
    if (alignOn && lineOn && rec.vc && a.marks) a.marks.time_map_viewing_conflict = viewingAlignMark({ kind: rec.vc, stateYmd: "", calYmd: "" });
    if (recOn) {
      noteWatchMaterials(a.conversationId, "brain", "time_map", rec as unknown as Record<string, unknown>);
      console.log(JSON.stringify({ tag: "brain:time-map-record", conversationId: a.conversationId, n: rec.ev.length, mi: rec.mi.kind }));
    }
    if (!lineOn) return "";
    const dd = timeMapDropFactsDup(events, timeFactsEnabled()); // 2026-12-10 作業員C（統括役）: TIME_FACTS の1行と同じ入居の日・管理会社の次の営業日は外す（印 time_map_facts_dup＝外した数）
    if (dd.dropped && a.marks) a.marks.time_map_facts_dup = dd.dropped;
    const text = timeMapMaterialText(dd.events, !!a.hasPrev);
    if (text) {
      const body = text.trim();
      if (a.marks) a.marks.time_map = body.length;
      a.blocks?.push({ key: "time_map", text: body, from: "cs" });
    }
    return text;
  } catch (e) {
    console.warn("[time-map-record] skipped:", e instanceof Error ? e.message : String(e));
    return "";
  }
}
