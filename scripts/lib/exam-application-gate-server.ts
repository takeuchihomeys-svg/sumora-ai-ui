// scripts/lib/exam-application-gate-server.ts — 試験と表の側の門（exam-application-gate.examTurnApplicationReason）の材料を1会話ずつ引く（読むだけ）
//
// 2026-12-24 W2（統括役 12/24）: 記録は本番と同じ loadTurnApplicationRecords（app/lib/turn-application-gate-server）で引き、
//   門の外の材料（申込へ押下の種類・書類の印の通の送り手）だけをここで足す。どれも conversation_id の index のある列で limit つき。
//   読めない・上限に当たった材料は null（門は今まで通り全部数える＝迷えば外す）。記録が読めない会話は材料を引かない（門が外す）。
import { loadTurnApplicationRecords } from "../../app/lib/turn-application-gate-server";
import { applicationMaterialReason } from "../../app/lib/test-pii-guard";
import { isIdDocument } from "../../app/lib/id-document-guard";
import { isPersonalDocument } from "../../app/lib/personal-document-guard";
import { DOC_CANDIDATE_OR } from "../../app/lib/second-takeuchi-data-server";
import type { ExamGateExtra, ExamGateInput } from "./exam-application-gate";

export const EXAM_GATE_PRESS_CAP = 200;
export const EXAM_GATE_DOC_CAP = 300;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = { from: (table: string) => any };
type Res = { data: unknown; error: { message: string } | null };

/** 書類の印の通か（turn-application-gate-server の docAts と同じ判定） */
export function isDocMark(m: { text: string | null; image_type: string | null }): boolean {
  return !!applicationMaterialReason(m.text) || isIdDocument(m.image_type, m.text) || isPersonalDocument(m.image_type, m.text);
}

export async function loadExamGateInput(sb: Sb, conversationId: string): Promise<ExamGateInput> {
  const rec = await loadTurnApplicationRecords(sb, conversationId);
  if (rec.unreadable) return { rec, extra: null };
  try {
    const [p, d] = (await Promise.all([
      sb.from("aix_usage_logs").select("created_at, app_sub_mode").eq("conversation_id", conversationId).eq("aix_type", "application_push").order("created_at", { ascending: true }).limit(EXAM_GATE_PRESS_CAP),
      sb.from("messages").select("created_at, text, image_type, sender").eq("conversation_id", conversationId).or(DOC_CANDIDATE_OR).order("created_at", { ascending: true }).limit(EXAM_GATE_DOC_CAP),
    ])) as [Res, Res];
    const pr = (p.error ? null : (p.data ?? [])) as Array<{ created_at: string; app_sub_mode: string | null }> | null;
    const dr = (d.error ? null : (d.data ?? [])) as Array<{ created_at: string; text: string | null; image_type: string | null; sender: string | null }> | null;
    const extra: ExamGateExtra = {
      presses: pr && pr.length < EXAM_GATE_PRESS_CAP ? pr.map((x) => ({ at: x.created_at, subMode: x.app_sub_mode ?? null })) : null,
      docMarks: dr && dr.length < EXAM_GATE_DOC_CAP ? dr.filter(isDocMark).map((m) => ({ at: m.created_at, customer: m.sender === "customer" })) : null,
    };
    return { rec, extra };
  } catch {
    return { rec, extra: null };
  }
}
