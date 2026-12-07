// scripts/lib/night-checks-1130.ts — 今夜（11/30 22時以降）の本番の確かめ2本の決まった計算（純関数・LLM なし・DB なし）
// 2026-11-30 作業員A（統括役の決め）
//   ① #657 ②: 御見積書の後にこちらが新しい物件を送った番で、竹内さん本人の次の一手がどの駅の一手か（提案中に戻ったと見てよいか）
//   ② q102: お客様の「他にありますか」の類の番で、竹内さん本人が 左右（物件の AIX＋全力サポート）／左だけ／右だけ／返信 のどれか
import { naturalOf } from "../../app/lib/route-misread-move";
import { MAIN_ROUTE } from "../../app/lib/apply-route-map";

const PROPOSING = MAIN_ROUTE.indexOf("proposing" as never), ESTIMATE = MAIN_ROUTE.indexOf("estimate" as never);
const SEND = new Set(["property_send", "property_recommendation"]);

/** ① 竹内さんの次の AIX が「見積より前（提案中・気に入った）」の駅の一手か・見積より先の一手か・どちらでもないか */
export function floorResetSideOf(nextAix: string | null): "before_estimate" | "estimate_or_after" | "unknown" {
  if (!nextAix) return "unknown";
  const idx = naturalOf(nextAix).mainIdx;
  if (!idx.length) return "unknown";
  // その AIX が次の一手になる駅が全部 見積より前（ピックアップ・提案中・気に入った）＝提案に戻った側／どれか1つでも見積から先＝見積の床のまま
  if (idx.every((i) => i < ESTIMATE)) return idx.some((i) => i >= PROPOSING - 1) ? "before_estimate" : "unknown";
  return "estimate_or_after";
}

/** 会話の AIX の記録（古い順）から、御見積書の後に新しい物件を送った時点の一覧（送付の時刻）。30日の内 */
export function sendsAfterEstimate(aix: ReadonlyArray<{ aix_type: string; at: string }>): string[] {
  const out: string[] = []; let estAt: number | null = null;
  for (const a of [...aix].sort((x, y) => x.at.localeCompare(y.at))) {
    const t = Date.parse(a.at);
    if (a.aix_type === "estimate_sheet") { estAt = t; continue; }
    if (estAt !== null && SEND.has(a.aix_type) && t - estAt <= 30 * 864e5) { out.push(a.at); estAt = null; }
  }
  return out;
}

/** ② 「他にありますか」の類（物件を送った後のお客様の問い） */
export const OTHER_ASK_RE = /(?:他|ほか)(?:に|の|にも)?(?:物件|お部屋|部屋)?(?:は|も)?(?:まだ)?(?:あり|ない|有り|無い)(?:ます|です)?(?:でしょう)?か|(?:他|ほか)(?:に|にも)(?:も)?(?:ない|あります|ありますか)|他(?:の)?(?:物件|お部屋)(?:も|は)(?:見たい|知りたい|ありますか)|もう少し(?:見て|見たい|送って)/;
export function isOtherAsk(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  return t.length <= 200 && OTHER_ASK_RE.test(t) && !/他の方|他社|ほかの方/.test(t);
}
/** 竹内さんの塊の一手: AIX の種類の並びから 左右／左だけ／右だけ／返信 */
export function otherAskActOf(aixTypes: readonly string[]): "左右" | "左だけ" | "右だけ" | "返信" | "ほかの AIX" {
  const left = aixTypes.some((a) => SEND.has(a)), right = aixTypes.includes("zenryoku_support");
  if (left && right) return "左右";
  if (left) return "左だけ";
  if (right) return "右だけ";
  return aixTypes.length ? "ほかの AIX" : "返信";
}
