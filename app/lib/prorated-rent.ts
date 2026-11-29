// app/lib/prorated-rent.ts — 日割の家賃の額（純関数・台帳 #882 ③・まだどこからも読まない）
//
// 2026-11-29 作業員A（統括役の決め・#882 ③）: 会社の事実 prorated_rent（company-facts.ts）の決まりに合わせる:
//   「1日入居の場合は前家賃1ヶ月分のみで日割家賃は発生しない。2日以降の入居は『入居日〜月末の日割家賃』＋『翌月分の前家賃』」。
//   1日あたりの額は、月の家賃（管理費込み）÷その月の日数の円未満切り捨て。
//   実物の確かめ（2026-11-29 時点・2通だけ）:
//     bb8af82a 11-12「12月分の日割り家賃は￥2870円/1日」＝89,000 ÷ 31 = 2,870.9 → 2,870（Y's朝潮橋駅前 208 の家賃 83,000＋管理費 6,000 と見た時に合う。管理費は記録に無く推定）
//     288d474a 10-30「11月2日から30日の間でのご入居の場合、日割り家賃として4,800円/1日」（家賃の記録が無く確かめられない）
//   ⚠ 管理費を含めるか・切り捨てか四捨五入かは、実物が2通しか無く決まっていない＝呼ぶ所を作る前に竹内さんに確かめる。
//   ⚠ 家賃の出所: estimate_records.rent は前の30日で 132行中 31行だけ・sent_properties.rent は家賃だけで管理費が無い＝材料の出所もまだ決まっていない。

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
