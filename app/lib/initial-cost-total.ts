// app/lib/initial-cost-total.ts — 初期費用の上限を「全部足した合計 − AD の割引」で比べる（純関数＋スイッチ・DB/ネット/LLM に触れない）
//   2026-12-11 作業員F（竹内さんの答え 12/11 16時台 Q10「全部足して AD の割引も引く」・KB e7e50939）
//   今まで（property-brain.ts judgeProperty）: (敷金＋礼金)×家賃 だけを 上限×1.2 と比べていた。
//   ここでは 敷金・礼金・前家賃・仲介手数料・保証料・鍵交換・火災保険 を足し、AD による割引を引いた額で上限と比べる。
//
//   資料に無い項目は推測で埋めない（統括役の指示）。代わりに「確かに言える事」だけを言う:
//     下の線（lowerYen）＝ 読めた項目だけを足し、割引は最大（AD の全額）を引いた額。読めない項目は 0 として足す。
//       割引はこちらが AD の中で決める物（竹内さん 09/27）なので、割引を最大にしても上限を超えるなら「確かに超える」。
//       スモラは割引しても「2,980円＋前家賃」より下にはならない（company-facts max_discount_sumora）＝その額を下の線の床にする。
//     比べる線＝上限×1.2（INITIAL_COST_LIMIT_MARGIN・竹内さんの答え 12/11「AD の全額・上限×1.2」）
//     超える（OVER）     … 下の線 > 上限×1.2。読めない項目は足すほど増えるだけなので、確かに超える
//     上限内（WITHIN）   … 下の線 ≦ 上限×1.2 かつ 全部の項目が読めた（割引を最大にすれば上限内に収まる）
//     読めない（PARTIAL）… 下の線 ≦ 上限×1.2 だが読めない項目がある（言い切れない・0点の観測の札）
//   仲介手数料: スモラ 2,980円（一律）／イエヤス・ギガ 0円（AD が出る物件）・AD が出ない物件は頂く（額は資料に無い＝読めない）／ブランドが分からない時は読めない
//   前家賃: 家賃＋管理費の1ヶ月分（日割は入れない＝入居日で変わる）
//   スイッチ INITIAL_COST_TOTAL（段の表で読む・既定 off）。off は今まで通り (敷金＋礼金)×家賃 と 上限×1.2 を比べる
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const initialCostTotalOn = (env?: Env) => stagedOnGlobal("INITIAL_COST_TOTAL", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）

export type CostBrand = "sumora" | "ieyasu" | "giga";
/** スモラの仲介手数料（company-facts broker_fee_sumora と同じ額） */
export const SUMORA_BROKER_FEE_YEN = 2_980;

/** 読めた額。approx＝「〜」「月額」など、その額が初期費用の全部か言い切れない物（下の線には足すが、全部読めたにしない） */
export type CostItem = { yen: number; approx?: boolean; evidence: string } | null;
export type CostExtras = { guarantee: CostItem; keyExchange: CostItem; insurance: CostItem };

const yenOf = (s: string) => Number(s.replace(/,/g, ""));
const near = (t: string, i: number, n = 40) => t.slice(Math.max(0, i), Math.min(t.length, i + n)).replace(/\s+/g, " ").trim();

/** 資料の文から 保証料（初回）・鍵交換・火災保険 を読む。totalRentYen＝家賃＋管理費（保証料の「総賃料の〇%」の元）・rentYen＝家賃だけ */
export function parseCostExtras(raw: string | null | undefined, rentYen: number | null, totalRentYen: number | null): CostExtras {
  const t = String(raw ?? "").normalize("NFKC");
  return { guarantee: guaranteeOf(t, rentYen, totalRentYen), keyExchange: keyExchangeOf(t), insurance: insuranceOf(t) };
}

// 鍵交換: 「カギ交換費用：33,000円」「鍵交換代33,000円」「カギ鍵交換代：27,500円」「カギ代：30,800円」「鍵交換代(税込)：22,000円」
//   0円: 「カギ交換費用：無料」「鍵交換なし」「鍵交換:希望者のみ」（頼まなければかからない）
const KEY_LABEL = "(?:鍵|カギ|かぎ){1,2}(?:交換)?(?:代|費用|費|料)?";
const KEY_YEN_RE = new RegExp(`${KEY_LABEL}[^0-9\\n、。・■]{0,8}?([0-9][0-9,]{2,})\\s*円`);
const KEY_FREE_RE = new RegExp(`${KEY_LABEL}\\s*[:]?\\s*(?:無料|なし|無し|不要|希望者のみ|任意)|鍵交換(?:は)?(?:なし|無し|無料|不要)`);
function keyExchangeOf(t: string): CostItem {
  const m = KEY_YEN_RE.exec(t);
  const f = KEY_FREE_RE.exec(t);
  // 「カギ交換費用：22,000円（退去時）」＝出る時に払う＝初期費用でない（0円）
  if (m && (!f || m.index <= f.index)) {
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 8);
    return { yen: /^\s*\(?\s*退去時/.test(after) ? 0 : yenOf(m[1]), evidence: near(t, m.index) };
  }
  if (f) return { yen: 0, evidence: near(t, f.index) };
  return null;
}

// 火災保険: 「火災保険 2年契約 20,000円」「火災保険16,000円/2年」「火災保険:月額1060円」「火災保険 個人11,000円～/1年」
//   リアプロの特記「保険：保険要加入 2年\n契約 18,000円」「保険：保険要加入 FLEX少額短期保険 2年契約 20,000円」（保険の名前・改行をまたぐ）・「SBI少額短期保険800円/月」
//   「保険：保険要加入・入居者アプリ設定費：22,000円」は別の費用（・■で止める）
const INS_RE = /(?:火災保険|保険:\s*保険要\s*加入|保険料:|少額短期保険|住宅保険|家財保険)(?:[^0-9・■、。]|\d+年(?:\s*契約)?){0,30}?([0-9][0-9,]{2,})\s*円(\s*[〜~～])?/;
function insuranceOf(t: string): CostItem {
  const m = INS_RE.exec(t);
  if (!m) return null;
  const around = t.slice(m.index, m.index + m[0].length + 8);
  const monthly = /月額|\/月|月々|毎月/.test(around);
  return { yen: yenOf(m[1]), approx: monthly || !!m[2] || undefined, evidence: near(t, m.index) };
}

// 保証料（初回）: 「初回保証料:総賃料の50%」「初回保証料:賃料総額100%」「初回保証料(いえらぶ):賃料総額の50%」「Jリース初回50%」「初回保証料 30,000円」
//   月々の保証料（「保証料:1%(最低:1,000円)」「保証料1,000円/月」）は初期費用でないので読まない。
//   0円: 「保証会社不要」「保証会社なし」（「保証人不要」は連帯保証人の話で保証会社ではない）
const GUAR_PCT_RE = /初回(?:保証料)?(?:\([^)\n]{0,12}\))?[^0-9\n、。]{0,14}?(\d{1,3}(?:\.\d+)?)\s*%/;
const GUAR_YEN_RE = /初回保証料(?:\([^)\n]{0,12}\))?[^0-9\n、。%]{0,10}?([0-9][0-9,]{2,})\s*円/;
const GUAR_NONE_RE = /保証会社(?:の)?(?:利用)?(?:は)?(?:不要|なし|無し|不可)/;
function guaranteeOf(t: string, rentYen: number | null, totalRentYen: number | null): CostItem {
  const p = GUAR_PCT_RE.exec(t);
  const y = GUAR_YEN_RE.exec(t);
  if (y && (!p || y.index <= p.index)) return { yen: yenOf(y[1]), evidence: near(t, y.index) };
  if (p) {
    const pct = Number(p[1]);
    if (!(pct > 0 && pct <= 200)) return null;
    // 元: 「総賃料・賃料総額・総額」＝家賃＋管理費。「賃料の」だけ＝家賃。どちらでもない時は小さい方（家賃）で＝下の線を高く見積もらない
    const seg = t.slice(Math.max(0, p.index), p.index + p[0].length);
    const base = /総賃料|賃料総額|総額|月額総賃料/.test(seg) ? (totalRentYen ?? rentYen) : rentYen;
    if (base == null) return null;
    return { yen: Math.round((base * pct) / 100), evidence: near(t, p.index) };
  }
  const n = GUAR_NONE_RE.exec(t);
  if (n) return { yen: 0, evidence: near(t, n.index) };
  return null;
}

export type InitialCostInput = {
  rentYen: number | null;
  adminFeeYen: number | null;
  depositMonths: number | null;
  keyMoneyMonths: number | null;
  /** AD の円（読めない時 null）。0＝AD なし */
  adYen: number | null;
  brand: CostBrand | null;
  extras: CostExtras;
};
export type InitialCostItemKey = "deposit_key" | "advance_rent" | "broker" | "guarantee" | "key_exchange" | "insurance" | "ad";
export type InitialCostTotal = {
  /** 読めた項目を足した額（割引の前） */
  sumKnownYen: number;
  /** 引ける割引の最大（AD の全額）。AD が読めない時 null */
  discountMaxYen: number | null;
  /** スモラの床（2,980円＋前家賃）。他のブランド・分からない時 0 */
  floorYen: number;
  /** 下の線＝max(床, 読めた合計 − 割引の最大)。AD が読めない時は床 */
  lowerYen: number;
  /** 読めなかった項目 */
  unknown: InitialCostItemKey[];
};

/** 初期費用の下の線（純関数）。家賃が読めない時 null */
export function initialCostTotal(x: InitialCostInput): InitialCostTotal | null {
  if (x.rentYen == null || !(x.rentYen > 0)) return null;
  const unknown: InitialCostItemKey[] = [];
  let sum = 0;
  if (x.depositMonths == null || x.keyMoneyMonths == null) unknown.push("deposit_key");
  sum += ((x.depositMonths ?? 0) + (x.keyMoneyMonths ?? 0)) * x.rentYen;
  const advance = x.rentYen + (x.adminFeeYen ?? 0);
  if (x.adminFeeYen == null) unknown.push("advance_rent");
  sum += advance;
  let broker: number | null = null;
  if (x.brand === "sumora") broker = SUMORA_BROKER_FEE_YEN;
  else if ((x.brand === "ieyasu" || x.brand === "giga") && x.adYen != null && x.adYen > 0) broker = 0;
  if (broker == null) unknown.push("broker");
  sum += broker ?? 0;
  for (const [k, it] of [["guarantee", x.extras.guarantee], ["key_exchange", x.extras.keyExchange], ["insurance", x.extras.insurance]] as const) {
    if (it == null || it.approx) unknown.push(k);
    sum += it?.yen ?? 0;
  }
  const discountMaxYen = x.adYen != null ? Math.max(0, x.adYen) : null;
  if (discountMaxYen == null) unknown.push("ad");
  const floorYen = x.brand === "sumora" ? SUMORA_BROKER_FEE_YEN + advance : 0;
  const lowerYen = discountMaxYen == null ? floorYen : Math.max(floorYen, sum - discountMaxYen);
  return { sumKnownYen: sum, discountMaxYen, floorYen, lowerYen, unknown };
}

/** 2026-12-11 竹内さんの答え①（Q10 の続き）: 割引は AD の全額・比べる線は上限×1.2（今の敷礼の比べと同じ余裕）。呼ぶ側が上限に掛けて initialCostVerdict に渡す */
export const INITIAL_COST_LIMIT_MARGIN = 1.2;
export type InitialCostVerdict = "INITIAL_COST_OVER_LIMIT" | "INITIAL_COST_WITHIN_LIMIT" | "INITIAL_COST_PARTIAL";
/** 上限との比べ（純関数）。超える＝確かに超える時だけ・上限内＝全部読めた時だけ・それ以外は PARTIAL */
export function initialCostVerdict(total: InitialCostTotal, limitYen: number): InitialCostVerdict {
  if (total.lowerYen > limitYen) return "INITIAL_COST_OVER_LIMIT";
  return total.unknown.length === 0 ? "INITIAL_COST_WITHIN_LIMIT" : "INITIAL_COST_PARTIAL";
}

/** 会話の account からブランド（final-check-facts-source.brandOf と同じ読み） */
export function costBrandOf(account: string | null | undefined): CostBrand | null {
  const a = String(account ?? "").toLowerCase();
  if (/ieyasu|イエヤス/.test(a)) return "ieyasu";
  if (/giga|ギガ/.test(a)) return "giga";
  if (/sumora|スモラ/.test(a)) return "sumora";
  return null;
}
