// app/lib/contract-terms-all-sent.ts — 送った物件の全体を指す問い（「教えてくださったところに駐車場ってありますか？」）で、送った物件を全部見る（純関数・台帳 #882 ⑤）
//
// 2026-11-29 作業員A（統括役の決め・竹内さんの決定 311b379e ⑦「指す物（どの物件等）が決まらない時は聞き返さず全部まとめて答える／確かめるのが基本。
//   物件が多すぎる時（4つ以上など）だけ聞き返す」）:
//   実物 7ec16043 11-20「教えてくださったところに駐車場ってありますか？」→ スタッフ「お送りさせていただきましたお部屋の中でエステムコート大阪城南のみ敷地内駐車場が備わったお部屋となります」。
//   契約条件の対象の選び（equipment-question.pickEquipmentTargets）は max 1 で一番新しい送付（ディナスティ清水谷・駐車場は管理会社へ問合せ）だけを見て、
//   しかも 14日の窓の外（エステムコートは 11/04・番は 11/20）だった＝資料にある「駐車場: 2台」が届かず、下書きは「資料に記載がなく…確認」と書いた。
// ここは「全体を指すか」の決まった計算と、送った物件の並べ方だけ。読むのは contract-terms-answer-server（CONTRACT_TERMS_ALL_SENT・段階で読む・既定 off・印 contract_all_sent）。

/** 送った物件の全体を指す言い方（名前・号室・引用で1つに決まる時はこの網の前に1つに決まる＝呼ぶ側が先に見る） */
export const WHOLE_SENT_REF_RE = /(?:教えて|送って|ご紹介|紹介して|出して|見せて|ピックアップして)(?:くださった|下さった|頂いた|いただいた|もらった|貰った|くれた)(?:ところ|所|物件|お部屋|部屋|中|分|やつ)|(?:送って|教えて)(?:もらった|頂いた|いただいた|くれた)の(?:は|って|に|で|の中)|(?:どの|いずれの|全部の|すべての|全ての)(?:物件|お部屋|部屋)(?:も|に|が|で)|どれか(?:に|で)|(?:この|これらの|今回の)(?:中|候補)(?:で|に|から)/;
export function isWholeSentReference(text: string | null | undefined): boolean {
  return WHOLE_SENT_REF_RE.test(String(text ?? "").normalize("NFKC"));
}

export type SentLite = { property_name: string; room_no: string | null; created_at: string; image_url?: string | null };
/** 全体を指す時に見る物件の数の上限（竹内さんの決定 ⑦: 4つ以上など多すぎる時だけ聞き返す＝それより多い時は全部を渡さず聞き返しの材料に） */
export const ALL_SENT_MAX = 6;
export const ALL_SENT_DAYS = 30;
/**
 * 送った物件を新しい順に、同じ建物・号室は1つにして並べる（純関数）。問いより後・窓より前の送付は外す。
 * 多すぎる（max より多い）時は tooMany＝全部まとめて答える代わりに、どの物件か聞き返す材料にする（呼ぶ側が1行で伝える）。
 */
export function pickAllSentTargets(sentNewestFirst: readonly SentLite[], askedAt: string, o: { days?: number; max?: number } = {}): { rows: SentLite[]; tooMany: boolean; total: number } {
  const asked = Date.parse(askedAt); const days = o.days ?? ALL_SENT_DAYS; const max = o.max ?? ALL_SENT_MAX;
  const seen = new Set<string>(); const rows: SentLite[] = [];
  const core = (s: string) => String(s ?? "").normalize("NFKC").replace(/[\s　・･]/g, "");
  for (const r of sentNewestFirst) {
    const at = Date.parse(r.created_at);
    if (!r.property_name || !Number.isFinite(at) || at > asked || asked - at > days * 86_400_000) continue;
    const k = `${core(r.property_name)}|${String(r.room_no ?? "").replace(/^0+/, "")}`;
    if (seen.has(k)) continue;
    seen.add(k); rows.push(r);
  }
  return { rows: rows.slice(0, max), tooMany: rows.length > max, total: rows.length };
}

/** 全体を指す問いの見出しの1行（事実だけ・何をするかは書かない） */
export function allSentHeader(n: number, tooMany: boolean, total: number): string {
  return tooMany
    ? `【送った物件の全体を指す問い（事実）】お客様は送った物件の全体を聞いている（送った物件 ${total}件・多いので新しい ${n}件の資料だけを下に並べた）。`
    : `【送った物件の全体を指す問い（事実）】お客様は送った物件の全体を聞いている（送った物件 ${n}件の資料を下に並べた）。`;
}
