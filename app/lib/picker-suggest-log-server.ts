// app/lib/picker-suggest-log-server.ts — AIX を送った時のピッカーのおすすめの材料を DB から読み、prefill.picker_suggest の値を作る（記録だけ）
// 2026-12-10 作業員F（統括役の決め①）。決め方は picker-suggest-log.ts（純関数）。PICKER_SUGGEST_LOG（段階で読む・既定 off・記録だけなので段を all に上げて使う）
import { stagedOn } from "./switch-stage";
import { pickerMaterialFromMeta, type PickerMaterial } from "./picker-suggest";
import { latestCustomerTurnText } from "./viewing-date-request";
import { pickerSuggestLogOf, type PickerSuggestLog, type SentChoice } from "./picker-suggest-log";

type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const PICKER_AIX = new Set(["property_check_result", "viewing_invite", "property_send", "estimate_sheet", "application_push", "greeting_viewing"]);

export function pickerSuggestLogOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOn("PICKER_SUGGEST_LOG", env, { kind: "off" });
}

/** 送った時点（atIso の前）の直近20通と last_brain_meta から、おすすめと実際の選び。ピッカーの無い AIX・読めない時は [] */
export async function loadPickerSuggestLog(sb: Sb, o: { conversationId: string; aixType: string; atIso: string; sent: SentChoice }): Promise<PickerSuggestLog[]> {
  if (!PICKER_AIX.has(o.aixType) || !pickerSuggestLogOn()) return [];
  const [{ data: msgs }, { data: conv }] = await Promise.all([
    sb.from("messages").select("sender, text").eq("conversation_id", o.conversationId).lt("created_at", o.atIso).order("created_at", { ascending: false }).limit(20),
    sb.from("conversations").select("last_brain_meta").eq("id", o.conversationId).maybeSingle(),
  ]);
  const last20 = ((msgs ?? []) as Array<{ sender: string; text: string | null }>).reverse().map((m) => ({ sender: m.sender, text: m.text ?? "" }));
  const mat: PickerMaterial = { customerTurn: latestCustomerTurnText(last20), messages: last20, ...pickerMaterialFromMeta((conv as { last_brain_meta?: unknown } | null)?.last_brain_meta ?? null) };
  return pickerSuggestLogOf(o.aixType, mat, o.sent);
}
