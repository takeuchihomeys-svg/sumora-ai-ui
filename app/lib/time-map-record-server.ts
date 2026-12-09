// app/lib/time-map-record-server.ts — 時間の地図（#808）の見張りの印を書く口（作業員C・2026-12-09・TIME_MAP_RECORD 既定 off・記録だけ）
//   ＋材料の1行（TIME_MAP_LINE・既定 off・2026-12-09 作業員C・統括役「全部前倒し」）: on の時だけ予定表の1行を返す（呼ぶ側が材料に足す）・印 time_map＝1行の字数・申込以降は出さない
//   brain-core の関数の本体が大きすぎて型の流れの解析が止まる（TS「too large for control flow analysis」）ので、判断と書き込みはここに置き、brain-core からは1行で呼ぶ。
//   DB は読まない（brain-core が既に読んだ物だけを受け取る）。失敗しても投げない（本処理を止めない）。
import { timeMapRecordOn, timeMapLineStagedOn, timeMapMaterialText, timeMapFromSources, type CalLite, type OverdueLite } from "./time-map-record";
import { moveInFor } from "./move-in-line";
import { noteWatchMaterials } from "./line-watch-materials-server";
import type { MaterialBlock } from "./material-priority";

export function noteTimeMapTurn(a: {
  conversationId: string | null | undefined; postApply: boolean;
  moveInTime: string | null | undefined; msgs: ReadonlyArray<{ sender: string; text?: string | null; created_at: string }>;
  upcomingViewing?: { ymd: string | null; time: string | null } | null;
  timeline?: { viewings: ReadonlyArray<CalLite>; promises: ReadonlyArray<CalLite> } | null;
  overdue?: ReadonlyArray<OverdueLite> | null;
  /** TIME_MAP_LINE: 前に材料があるか（空行で区切る）・印の入れ物（time_map＝1行の字数）・材料の控えの行（MATERIAL_PRIORITY） */
  hasPrev?: boolean; marks?: Record<string, number>; blocks?: MaterialBlock[];
}): string {
  try {
    const recOn = timeMapRecordOn(), lineOn = timeMapLineStagedOn();
    if ((!recOn && !lineOn) || !a.conversationId || a.postApply) return "";
    const nowMs = Date.now();
    const moveIn = moveInFor({ registered: a.moveInTime ?? null, customerMsgs: a.msgs.filter((m) => m.sender === "customer").map((m) => ({ text: m.text ?? null, created_at: m.created_at })), nowIso: new Date(nowMs).toISOString() });
    const { events, rec } = timeMapFromSources({
      nowMs, moveIn,
      upcomingViewing: a.upcomingViewing ? { ymd: a.upcomingViewing.ymd, time: a.upcomingViewing.time } : null,
      calendar: a.timeline ? [...a.timeline.viewings, ...a.timeline.promises] : null,
      overdue: a.overdue ?? null,
    });
    if (recOn) {
      noteWatchMaterials(a.conversationId, "brain", "time_map", rec as unknown as Record<string, unknown>);
      console.log(JSON.stringify({ tag: "brain:time-map-record", conversationId: a.conversationId, n: rec.ev.length, mi: rec.mi.kind }));
    }
    if (!lineOn) return "";
    const text = timeMapMaterialText(events, !!a.hasPrev);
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
