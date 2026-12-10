// scripts/lib/read-to-use.ts — ブレインの読み→使い先の連携の数え（純関数・LLM なし・DB なし）
//
// 2026-12-10 作業員F（竹内さん 12/10 KB P1「この連携の部分ちゃんとおこなうように 変なボトルネックとなっている部分がある可能性もある
//   その点も含めて徹底的に改善するようにする」・統括役の頼み）:
//   今日の実例はどれも「ブレインは正しく読めていたのに、使う所に届かず、別の物が勝った」型（effba46a・54f412ce）。
//   型ごとに番を数えるための分け方をここに置く（台本は scripts/audit-read-to-use.ts）。
//
// ピッカーのおすすめは app/page.tsx の「各picker開く時の推奨サブモード自動検知」（a3c22fa81 の時点）の写し。
//   数えるためだけの写し＝画面の決まりはここで変えない（直しは L2 のピッカー8つの直し）。

export type Msg = { sender: string; text: string | null };

/** AIX の鍵（"property_check_result:available" → "property_check_result"）。返信は "reply" */
export function aixKey(v: string | null | undefined): string {
  const s = String(v ?? "").trim();
  if (!s) return "reply";
  return s.split(/[:/(]/)[0].trim() || "reply";
}

/** decision_source の「勝った決まり」（"no_aix:llm+estimate_to_reply" → "estimate_to_reply"・"guard:first_contact+keep_hearing" → "keep_hearing"） */
export function winnerRule(ds: string | null | undefined): string {
  const s = String(ds ?? "").trim();
  if (!s || s === "llm") return "llm";
  const parts = s.replace(/^no_aix:/, "").split("+");
  const last = parts[parts.length - 1] || s;
  return last.replace(/^(?:brain|rule|guard|signal|correction|promise):/, "").replace(/\(.*$/, "") || "llm";
}

/** turn_contract の数え digest.tc（"2:r1p1a0n0" ＝依頼2・返信1・約束1・AIX0・なし0）を読む */
export function parseTc(tc: string | null | undefined): { n: number; r: number; p: number; a: number; none: number } | null {
  const m = /^(\d+):r(\d+)p(\d+)a(\d+)n(\d+)/.exec(String(tc ?? ""));
  if (!m) return null;
  return { n: +m[1], r: +m[2], p: +m[3], a: +m[4], none: +m[5] };
}

/** 2つの用の番か（返信で答える依頼と AIX の依頼・約束と AIX のように、違う出口が2つ以上） */
export function twoPurposeKinds(tc: ReturnType<typeof parseTc>): string | null {
  if (!tc) return null;
  const kinds = [tc.r > 0 ? "返信" : "", tc.p > 0 ? "約束" : "", tc.a > 0 ? "AIX" : ""].filter(Boolean);
  return kinds.length >= 2 ? kinds.join("+") : null;
}

/** 組み立て digest.tm（"single:R" / "aix_first:A>R" …）と最終の AIX の食い違い */
export function planFinalClash(tm: string | null | undefined, finalAix: string | null | undefined): "plan_reply_final_aix" | "plan_aix_final_reply" | null {
  const s = String(tm ?? "");
  if (!s) return null;
  const hasA = /A/.test(s.split(":")[1] ?? "");
  if (!hasA && finalAix) return "plan_reply_final_aix";
  if (hasA && !finalAix) return "plan_aix_final_reply";
  return null;
}

// ── 画面のピッカーのおすすめ（page.tsx の写し） ──
const joinAll = (msgs: readonly Msg[]) => msgs.map((m) => m.text || "").join(" ");

/** 管理会社に確認した picker（page.tsx 4141〜） */
export function pickerPropertyCheck(last20: readonly Msg[]): string | null {
  const allText = joinAll(last20);
  if (/初期費用|礼金|敷金|仲介|費用/.test(allText)) return "mgmt_initial_cost";
  if (/入居日|入居可能|いつから|入居時期/.test(allText)) return "mgmt_move_in";
  if (/駐車場|パーキング|駐輪/.test(allText)) return "mgmt_parking";
  if (/ペット|飼育|犬|猫/.test(allText)) return "mgmt_pet";
  if (/退去予定|退去日|退去月|いつ退去|退去/.test(allText)) return "vacate_date";
  return null;
}
/** 見積書 picker */
export function pickerEstimate(last20: readonly Msg[]): string {
  return /複数|2件|3件|両方|①.*②|複数の物件|まとめて/.test(joinAll(last20)) ? "multi" : "single";
}
/** 申込へ！ picker（お客様の文だけ） */
export function pickerApplication(last20: readonly Msg[]): string {
  const t = last20.filter((m) => m.sender === "customer").map((m) => m.text || "").join(" ");
  return /申込します|申し込みます|申込みます|お申込みします|決めます|決めました|申し込みたい|お願いします/.test(t) ? "confirm" : "push";
}
/** 物件ピックアップした picker */
export function pickerPropertySend(last20: readonly Msg[]): string {
  const allText = joinAll(last20);
  if (/代替|別の物件|空室なし|空きなし|募集終了/.test(allText)) return "alternative";
  if (/条件広げ|エリア広げ|家賃.*上げ|家賃.*上限|築年数.*広げ|条件.*変更|少し広げ/.test(allText)) return "widen";
  if (/新着|新しく出た|新しいお部屋|新規募集|新しい物件|さっき出た/.test(allText)) return "new_arrival";
  return "normal";
}
/** 挨拶（内覧前後）picker（ブレインの rule:viewing_day_ack を先に見る所は数えない＝語の部分だけ） */
export function pickerGreeting(last20: readonly Msg[]): string {
  return /ありがとうございました|いかがでしたか|お申込|申込.*ご検討|内覧.*終わ|終わりました|いかがでしょう.*内覧/.test(joinAll(last20)) ? "after" : "before";
}

/** ブレインの読んだ質問（digest.q）の話題（管理会社に確認した picker と同じ語の分け） */
export function questionTopic(qs: readonly string[]): string | null {
  const t = qs.join(" ");
  if (/入居|いつから|最短/.test(t)) return "mgmt_move_in";
  if (/初期費用|礼金|敷金|仲介|費用|見積/.test(t)) return "mgmt_initial_cost";
  if (/駐車場|パーキング|駐輪/.test(t)) return "mgmt_parking";
  if (/ペット|飼育|犬|猫/.test(t)) return "mgmt_pet";
  if (/退去/.test(t)) return "vacate_date";
  return null;
}

/** 数えの束 */
export type Tally = Record<string, number>;
export const bump = (t: Tally, k: string, n = 1) => { t[k] = (t[k] ?? 0) + n; };
export const topN = (t: Tally, n = 12) => Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, n);
