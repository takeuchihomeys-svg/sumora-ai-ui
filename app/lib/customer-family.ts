// app/lib/customer-family.ts — 1人のお客様の2つ目の探し物（子の行）を親と一緒に扱う（2026-10-06 v2.5.78・⑯）
//
// ⑫ の作り（ゆいと: 親 23f2f823・子「ゆいと（物置）」887420dc・profile_label=物置・parent_customer_id=親）:
//   子は自分の条件で検索するが、会話・LINE（line_user_id）は持たない＝お客様に届けるのは親の会話。
//   → 送付済み（sent_properties）は親の会話で送った物も同じ人に届いている＝子の送付済みは「子＋親」で見る（送り直さない）。
//     売上サポの回（property_pickups）は子の id のまま（子の探し物として残す）・会話は親の会話に結ぶ（AIXツールで親の会話から見える）。
import type { SupabaseClient } from "@supabase/supabase-js";

export type FamilyRow = { id: string; parent_customer_id?: string | null };

/** 純: 送付済みを見るお客様の id（子なら子＋親・それ以外は自分だけ） */
export function familyIds(row: FamilyRow | null | undefined): string[] {
  if (!row || !row.id) return [];
  const ids = [String(row.id)];
  if (row.parent_customer_id && String(row.parent_customer_id) !== String(row.id)) ids.push(String(row.parent_customer_id));
  return ids;
}

/** お客様の行を読んで送付済みを見る id を返す（読めない時は自分だけ） */
export async function familyIdsFor(sb: SupabaseClient, customerId: string): Promise<string[]> {
  if (!customerId) return [];
  const { data } = await sb.from("property_customers").select("id, parent_customer_id").eq("id", customerId).maybeSingle();
  if (!data) return [customerId];
  const ids = familyIds(data as FamilyRow);
  // 2026-12-27 統括役（SECOND_PREF_CHILD・既定 off・KB 05e032a2）: 第一希望の行は、第二希望の行（同じ人・同じ会話）で送った物件も送付済み
  //   （送付済みは行ごとに付く＝第二希望の行で送った物を第一希望の検索で送り直さない）。第二希望の行は familyIds で親を含む
  try {
    if (!(data as FamilyRow).parent_customer_id && (await import("./second-pref-child")).secondPrefChildOn()) {
      // 2026-12-28 #2024 ③: 第三希望の行（同じ人・同じ会話）で送った物件も送付済み
      const { data: kids } = await sb.from("property_customers").select("id").eq("parent_customer_id", customerId).in("profile_label", ["第二希望", "第三希望"]).limit(5);
      for (const k of (kids ?? []) as Array<{ id: string }>) if (!ids.includes(String(k.id))) ids.push(String(k.id));
    }
  } catch { /* 読めない時は今まで通り */ }
  return ids;
}

/** 子の行なら親の会話の id（子は自分の会話を持たない）。子でなければ null（今まで通り） */
export async function parentConversationFor(sb: SupabaseClient, customerId: string): Promise<string | null> {
  if (!customerId) return null;
  const { data: row } = await sb.from("property_customers").select("parent_customer_id").eq("id", customerId).maybeSingle();
  const parent = (row as { parent_customer_id?: string | null } | null)?.parent_customer_id ?? null;
  if (!parent) return null;
  // 2026-10-20（P1 f9d261d4）: 親が2つ以上のアカウントにいる時は、お客様が最後に話した会話（updated_at ではなく）
  const { primaryConversationForCustomer } = await import("./customer-conversation-server");
  return (await primaryConversationForCustomer(sb, parent)).id;
}
