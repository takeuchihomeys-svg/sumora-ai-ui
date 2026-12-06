// app/lib/prorated-rent.ts — 日割の家賃の額（純関数・台帳 #882 ③・読むのは prorated-rent-server〔PRORATED_RENT_LINE・既定 off〕）
//
// 2026-11-29 作業員A（統括役の決め・#882 ③）: 会社の事実 prorated_rent（company-facts.ts）の決まりに合わせる:
//   「1日入居の場合は前家賃1ヶ月分のみで日割家賃は発生しない。2日以降の入居は『入居日〜月末の日割家賃』＋『翌月分の前家賃』」。
//   1日あたりの額は、月の家賃（管理費込み）÷その月の日数の円未満切り捨て。
//   実物の確かめ（2026-11-29 時点・2通だけ）:
//     bb8af82a 11-12「12月分の日割り家賃は￥2870円/1日」＝89,000 ÷ 31 = 2,870.9 → 2,870（Y's朝潮橋駅前 208 の家賃 83,000＋管理費 6,000 と見た時に合う。管理費は記録に無く推定）
//     288d474a 10-30「11月2日から30日の間でのご入居の場合、日割り家賃として4,800円/1日」（家賃の記録が無く確かめられない）
//   2026-11-29 竹内さんの決定（KB 955299ea）: 管理費も含める（（家賃＋管理費）÷その月の日数・円未満切り捨て）・管理費込みの家賃が読めない時は計算しない。
//   家賃の出所（2026-11-30 作業員A・統括役の決め）: 送った画像の読み取り（sent_image_properties.facts の rent・admin_fee_yen）→ 無ければ売上サポの資料（property_pickups.pdf_text）。

import { moveInFromCustomerText } from "./contact-promise";

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export type ProratedRent = {
  /** 1日あたりの額（円未満切り捨て） */ perDay: number;
  /** 入居日〜月末の日数（1日入居は 0） */ days: number;
  /** 日割の額（1日入居は 0） */ amount: number;
  /** その月の日数 */ monthDays: number;
};

/** 月の家賃（管理費込み）と入居日（YYYY-MM-DD）から日割の額（純関数・読めなければ null） */
export function proratedRent(monthlyTotalYen: number, moveInYmd: string): ProratedRent | null {
  const m = String(moveInYmd ?? "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m || !Number.isFinite(monthlyTotalYen) || monthlyTotalYen <= 0) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const md = daysInMonth(y, mo);
  if (mo < 1 || mo > 12 || d < 1 || d > md) return null;
  const perDay = Math.floor(monthlyTotalYen / md);
  if (d === 1) return { perDay, days: 0, amount: 0, monthDays: md };
  const days = md - d + 1;
  return { perDay, days, amount: perDay * days, monthDays: md };
}

// ═══ 材料の1行（2026-11-30 作業員A・#882 ③・PRORATED_RENT_LINE）═══════════════════════════════
/** 日割を聞いている（お客様の今の番） */
export const PRORATED_ASK_RE = /日割/;
/**
 * 日割を聞いている番か。2026-11-30 実データの確かめ: お客様が貼った見積書（「日割家賃」の行を含む長い通）にも当たった→
 *   短い通（200字まで）で、問いの形（いくら・何円・金額・教え・？・〜か）の時だけ
 */
export function isProratedAsk(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC").trim();
  return PRORATED_ASK_RE.test(t) && t.length <= 200 && /いくら|何円|金額|教え|\?|か[。.!！\s]*$/.test(t);
}

export type ProratedMonth = { y: number; m: number; d: number | null; label: string };
const JST = 9 * 3600e3;
/**
 * 日割の月（と日）を決める。お客様の発言（新しい順・今の番が先頭）から、
 *   ①「12月分」の形（日割の月そのもの） ② 入居・引越しの時期（contact-promise.moveInFromCustomerText）の順。日まで言った時だけ d を持つ。
 *   読めなければ null（計算しない）
 */
export function proratedMonthOf(textsNewestFirst: ReadonlyArray<{ text: string | null | undefined; at: string }>, nowIso: string): ProratedMonth | null {
  const now = new Date(Date.parse(nowIso) + JST);
  const ny = now.getUTCFullYear(), nm = now.getUTCMonth() + 1;
  for (const t of textsNewestFirst) {
    const s = String(t.text ?? "").normalize("NFKC");
    const mm = s.match(/(\d{1,2})月分/);
    if (mm) {
      const m = Number(mm[1]);
      if (m >= 1 && m <= 12) return { y: m >= nm ? ny : ny + 1, m, d: null, label: `${m}月分` };
    }
    const mi = moveInFromCustomerText(s, t.at);
    if (mi) return { y: mi.ymd.y, m: mi.ymd.m, d: /\d日/.test(mi.label) ? mi.ymd.d : null, label: mi.label };
  }
  return null;
}

/**
 * 額の出所を決める（純関数・2026-11-30 統括役の決め）: その部屋の見積の記録（estimate_records.rent）があればそれを一番に見る。
 *   ⚠ 実データ（11/30 の突き合わせ・同じ部屋の送った資料の読み取りと比べた 130行）: 見積の記録の rent は、本文の【】・物件確認の名前の行では家賃だけ（53/63）、
 *   費用メモの行では家賃だけ 32・家賃＋管理費 34 と割れていた＝見積の記録だけでは管理費が分からない。
 *   → 見積の記録がある時は、資料（送った画像の読み取り → 売上サポの資料の順）の家賃か家賃＋管理費が見積の記録と同じ時だけ資料の額を使う。
 *     合わない時は計算しない（mismatch＝印に「食い違い」）。見積の記録だけで資料が無い時も計算しない（管理費が分からない）。
 *   見積の記録が無い時は竹内さんの決めの順（送った画像の読み取り → 売上サポの資料）のまま。
 */
export type RentPair = { rentYen: number; adminYen: number; source: "sent_image" | "pickup" };
export function reconcileRentSources(estimateRentYen: number | null | undefined, pairs: ReadonlyArray<RentPair>):
  | { kind: "use"; pair: RentPair; estimateChecked: boolean }
  | { kind: "mismatch"; estimateRentYen: number; pair: RentPair }
  | { kind: "none"; why: "estimate_only" | "no_amount" } {
  const p = pairs[0];
  const e = typeof estimateRentYen === "number" && Number.isFinite(estimateRentYen) && estimateRentYen > 0 ? estimateRentYen : null;
  if (e === null) return p ? { kind: "use", pair: p, estimateChecked: false } : { kind: "none", why: "no_amount" };
  if (!p) return { kind: "none", why: "estimate_only" };
  if (e === p.rentYen || e === p.rentYen + p.adminYen) return { kind: "use", pair: p, estimateChecked: true };
  return { kind: "mismatch", estimateRentYen: e, pair: p };
}

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
/** 材料の1行（事実だけ・何を書くかは書かない）。家賃・管理費が無い・月が無い時は null */
export function proratedRentLine(o: {
  name: string; roomNo: string | null; rentYen: number | null | undefined; adminYen: number | null | undefined;
  source: "sent_image" | "pickup"; month: ProratedMonth | null;
  /** 見積の記録（estimate_records.rent）と合うのを確かめた */
  estimateChecked?: boolean;
}): { line: string; perDay: number } | null {
  if (!o.month || !Number.isFinite(o.rentYen ?? NaN) || (o.rentYen ?? 0) <= 0 || !Number.isFinite(o.adminYen ?? NaN) || (o.adminYen ?? -1) < 0) return null;
  const total = (o.rentYen as number) + (o.adminYen as number);
  const { y, m, d } = o.month;
  const md = daysInMonth(y, m);
  const r = proratedRent(total, `${y}-${m}-${d ?? 2}`);
  if (!r) return null;
  const src = (o.source === "sent_image" ? "お送りした資料の読み取り" : "売上サポの資料") + (o.estimateChecked ? "・見積の記録と合う" : "");
  const head = `【日割の家賃（決まった計算・会社の決まり prorated_rent に合わせる）】${o.name}${o.roomNo ? ` ${o.roomNo}号室` : ""}: 家賃 ${yen(o.rentYen as number)}＋管理費 ${yen(o.adminYen as number)}＝${yen(total)}（${src}）。${m}月は${md}日 → 1日あたり ${yen(r.perDay)}（円未満切り捨て）。`;
  const tail = d === null ? "入居日が決まれば 入居日〜月末の日数 × 1日あたり＋翌月分の前家賃（1日入居は日割なし・前家賃1ヶ月分のみ）。"
    : d === 1 ? `${m}月1日入居は日割なし（前家賃1ヶ月分のみ）。`
    : `${m}月${d}日入居なら ${r.days}日分 ${yen(r.amount)}＋翌月分の前家賃。`;
  return { line: head + tail, perDay: r.perDay };
}

// ─── 2026-12-06 作業員A（統括役の頼み・#882 ③ の届き）: PRORATED_TARGET_WIDE（段階で読む・既定 off・読むのは prorated-rent-server）──
//   本番の日割の問い 18通（120日）で1行が作れたのは 0（部屋が決まらない 14・入居の月が無い 4・11/30 の数え）。決まった計算で2つを広げる:
//   ① 部屋: 主のお部屋・名前・引用・30日で1部屋だけ、のどれでも決まらない時、直前に送った物件（見積・物件確認した〔お客様の持ち込み〕・ピックアップ等の直近の1回分が1部屋の時）を対象に
//   ② 月: お客様の発言に月が無い時、登録の入居時期（property_customers.move_in_time）を「〇月に入居」として読む（即入居・〇ヶ月以内・来月は読まない＝推測しない）

/** ② 登録の入居時期から日割の月（読めなければ null） */
export function proratedMonthFromRegistered(moveInTime: string | null | undefined, nowIso: string): ProratedMonth | null {
  const t = String(moveInTime ?? "").normalize("NFKC").trim();
  if (!t) return null;
  const mi = moveInFromCustomerText(`${t}に入居希望`, nowIso);
  if (!mi) return null;
  return { y: mi.ymd.y, m: mi.ymd.m, d: /\d日|\d+\/\d+/.test(mi.label) ? mi.ymd.d : null, label: `登録の入居時期 ${mi.label}` };
}

export type WideSentRow = { property_name: string | null; room_no: string | null; channel: string | null; created_at: string };
/**
 * ① 直前に送った物件の部屋（号室まで分かる物だけ・問いより前・14日以内）。
 *   直前の送付の1回分（2分以内の行の束）が1部屋だけの時だけ（見積・物件確認した〔お客様の持ち込み〕・ピックアップ等どの送り方でも。by は送り方）。
 *   束に2部屋以上・14日より前・号室の無い行は決めない（推測しない）
 */
export function wideProratedTarget(rows: ReadonlyArray<WideSentRow>, askedAtIso: string, sameKey: (r: WideSentRow) => string): { name: string; roomNo: string; by: "estimate" | "check" | "latest_one" } | null {
  const askMs = Date.parse(askedAtIso);
  const xs = rows.filter((r) => r.property_name && String(r.room_no ?? "").trim() && Date.parse(r.created_at) <= askMs && askMs - Date.parse(r.created_at) <= 14 * 86_400_000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!xs.length) return null;
  const top = xs[0];
  const batch = xs.filter((r) => Date.parse(top.created_at) - Date.parse(r.created_at) <= 2 * 60_000);
  const keys = new Set(batch.map(sameKey));
  if (keys.size !== 1) return null;
  const by = top.channel === "estimate" ? "estimate" : top.channel === "check" ? "check" : "latest_one";
  return { name: String(top.property_name), roomNo: String(top.room_no), by };
}
