// app/lib/ng-points-grounding-server.ts
// 2026-12-02 夜 作業員D（統括役の頼み・設計 property-conditions-tiers-1202.md 14章）:
//   拡張に渡す NG の欄（ng_points）を、お客様の言葉に芯のある節だけに絞る。スイッチ NG_POINTS_GROUNDED（既定 off）。
//   欄の値は書き換えない（API の返す値だけ）。元の値は ng_points_raw で一緒に返す。拡張のコードは変えない
//   （score-overlay の −10 点・手順の「NG条件（確認用）」が芯のある NG だけになる）。
//   読む物: 最初の条件の原文（raw_format_text）＋お客様の最近の発言（latestCustomerMaterial・会話の物を40通まで）。
//   失敗・文が無い時は元のまま（groundedNgPoints が判断しない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { groundedNgPoints, ngPointsGroundedOn } from "./ng-points-grounding";
import { latestCustomerMaterial } from "./condition-tiers-server";

type Env = Record<string, string | undefined>;
export type NgRow = { id: string; parent_customer_id?: string | null; ng_points?: string | null; raw_format_text?: string | null };

/** 拡張に返す ng_points（スイッチ off・欄が空・失敗は元のまま） */
export async function ngPointsForSearch(sb: SupabaseClient, row: NgRow, env: Env = process.env): Promise<{ ng_points: string | null; ng_points_raw?: string | null }> {
  const raw = row.ng_points ?? null;
  if (!ngPointsGroundedOn(env) || !raw) return { ng_points: raw };
  try {
    const m = await latestCustomerMaterial(sb, row.id, row.parent_customer_id ?? null);
    const texts = [row.raw_format_text ?? "", ...Object.values(m.form ?? {}), ...m.texts];
    return { ng_points: groundedNgPoints(raw, texts), ng_points_raw: raw };
  } catch {
    return { ng_points: raw };
  }
}
