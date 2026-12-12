// app/lib/ng-points-grounding-server.ts
// 2026-12-02 夜 作業員D（統括役の頼み・設計 property-conditions-tiers-1202.md 14章）:
//   拡張に渡す NG の欄（ng_points）を、お客様の言葉に芯のある節だけに絞る。スイッチ NG_POINTS_GROUNDED（既定 off）。
//   欄の値は書き換えない（API の返す値だけ）。元の値は ng_points_raw で一緒に返す。拡張のコードは変えない
//   （score-overlay の −10 点・手順の「NG条件（確認用）」が芯のある NG だけになる）。
//   読む物: 最初の条件の原文（raw_format_text）＋お客様の文（customerTextsForGrounding・会話ごとに最大400通・画像の書き起こしは除く・12/12 作業員N）。
//   失敗・文が無い時は元のまま（groundedNgPoints が判断しない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { groundedNgPoints, ngPointsGroundedOn } from "./ng-points-grounding";

/** 2026-12-12 作業員N（夜の当て直し・統括役）: 芯の材料。条件の段の材料（latestCustomerMaterial＝新しい20通・フォームは最後の1通）では
 *   夏のフォーム・最初の条件の発言（「2階以上」「和室NG」「堺はなしですね」）が届かず、本当の NG まで落ちていた（30日 74人中 約30）。
 *   お客様の文を会話ごとに最大 NG_GROUND_LOOKBACK 通（新しい順）読む。画像・動画・ファイルの書き起こしは読まない（こちらの文や物件の値を写した物） */
export const NG_GROUND_LOOKBACK = 400;
const MEDIA_RE = /^\s*\[(?:画像|動画|ファイル|スタンプ)\]/;
export async function customerTextsForGrounding(sb: SupabaseClient, customerId: string, parentId: string | null): Promise<string[]> {
  const ids = [customerId, parentId].filter((x): x is string => !!x);
  const { data: convs } = await sb.from("conversations").select("id").in("property_customer_id", ids).limit(3);
  const convIds = ((convs ?? []) as Array<{ id: string }>).map((c) => c.id);
  if (!convIds.length) return [];
  const { data: msgs } = await sb.from("messages").select("text").in("conversation_id", convIds).eq("sender", "customer")
    .not("text", "is", null).order("created_at", { ascending: false }).limit(NG_GROUND_LOOKBACK);
  return ((msgs ?? []) as Array<{ text: string | null }>).map((m) => String(m.text ?? "")).filter((t) => t.trim() && !MEDIA_RE.test(t));
}

type Env = Record<string, string | undefined>;
export type NgRow = { id: string; parent_customer_id?: string | null; ng_points?: string | null; raw_format_text?: string | null };

/** 拡張に返す ng_points（スイッチ off・欄が空・失敗は元のまま） */
export async function ngPointsForSearch(sb: SupabaseClient, row: NgRow, env: Env = process.env): Promise<{ ng_points: string | null; ng_points_raw?: string | null }> {
  const raw = row.ng_points ?? null;
  if (!ngPointsGroundedOn(env) || !raw) return { ng_points: raw };
  try {
    const texts = [row.raw_format_text ?? "", ...(await customerTextsForGrounding(sb, row.id, row.parent_customer_id ?? null))];
    return { ng_points: groundedNgPoints(raw, texts), ng_points_raw: raw };
  } catch {
    return { ng_points: raw };
  }
}
