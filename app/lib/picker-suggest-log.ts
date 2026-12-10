// app/lib/picker-suggest-log.ts — AIX を送った時に、ピッカーのおすすめ（picker-suggest.ts）とスタッフが実際に選んだ物を1つ残す（純関数・記録だけ）
//
// 2026-12-10 作業員F（統括役の決め①・竹内さん 12/10 KB P1「この連携の部分ちゃんとおこなうように」）:
//   画面の「予測 vs 実際」（action_pattern_logs の *submode）はピッカーを開いておすすめがあった時だけ書かれ、30日で2行だった
//   （AIX の送信は約300通・ブレインのカード・ボタンから直に開く道ではピッカーを通らない）。
//   AIX の送信は全部 /api/log-aix-usage を通る＝そこで「その時に開いていたらおすすめは何だったか」を同じ決め方（L2 の picker-suggest.ts）で求め、
//   aix_usage_logs.prefill.picker_suggest に残す（新しい列なし）。判断・画面は変えない。PICKER_SUGGEST_LOG（段階で読む・既定 off・記録だけなので all に上げて使う）。
import {
  suggestMgmtCheck, suggestKoshoParent, suggestViewing, suggestPropertySend, suggestEstimate, suggestApplication, suggestGreeting,
  type PickerMaterial, type SuggestFrom,
} from "./picker-suggest";

export type PickerSuggestLog = {
  /** どのピッカーのおすすめか */
  picker: "mgmt_check" | "kosho_parent" | "viewing" | "property_send" | "estimate" | "application" | "greeting";
  /** おすすめ（根拠が無ければ null＝おすすめを付けない） */
  key: string | null;
  from: SuggestFrom;
  /** スタッフが実際に選んだ物（分からない時は null） */
  chosen: string | null;
  /** おすすめと実際が同じか（どちらかが null の時は null） */
  hit: boolean | null;
};

export type SentChoice = { checkPattern?: string | null; appSubMode?: string | null; sendMode?: string | null; pickerChoices?: unknown };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : null);
const pc = (s: SentChoice, k: string): string | null => (s.pickerChoices && typeof s.pickerChoices === "object" && !Array.isArray(s.pickerChoices) ? str((s.pickerChoices as Record<string, unknown>)[k]) : null);

function mk(picker: PickerSuggestLog["picker"], sug: { key: string | null; from: SuggestFrom }, chosen: string | null): PickerSuggestLog {
  return { picker, key: sug.key, from: sug.from, chosen, hit: sug.key != null && chosen != null ? sug.key === chosen : null };
}

/** 送った AIX の種類ごとに、おすすめと実際の選び（ピッカーの無い AIX は []） */
export function pickerSuggestLogOf(aixType: string | null | undefined, m: PickerMaterial, sent: SentChoice): PickerSuggestLog[] {
  switch (String(aixType ?? "")) {
    case "property_check_result": {
      const cp = str(sent.checkPattern);
      const out: PickerSuggestLog[] = [];
      // 「何について確認した」（管理会社）は check_pattern が mgmt_*／vacate_date の時だけ実際が分かる（募集中・終了の報告は別の軸＝chosen は null）
      out.push(mk("mgmt_check", suggestMgmtCheck(m), cp && /^(?:mgmt_|vacate_date$)/.test(cp) ? cp : null));
      const parent = cp && /^(?:mgmt|daihyo|owner)(?:_|$)/.test(cp) ? cp.split("_")[0] : null;
      out.push(mk("kosho_parent", suggestKoshoParent(m), parent));
      return out;
    }
    case "viewing_invite": return [mk("viewing", suggestViewing(m), pc(sent, "viewing_mode"))];
    case "property_send": return [mk("property_send", suggestPropertySend(m), str(sent.sendMode) ?? pc(sent, "send_mode"))];
    case "estimate_sheet": return [mk("estimate", suggestEstimate(m), pc(sent, "estimate_count"))];
    case "application_push": return [mk("application", suggestApplication(m), str(sent.appSubMode))];
    case "greeting_viewing": {
      const a = str(sent.appSubMode);
      return [mk("greeting", suggestGreeting(m), a ? (a.startsWith("after") ? "after" : a === "before" ? "before" : null) : null)];
    }
    default: return [];
  }
}
