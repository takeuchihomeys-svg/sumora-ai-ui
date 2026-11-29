// app/lib/aix-usage-context.ts — AIX の種類ごとの「使う時・前提・隣の AIX との境目・竹内さんの実際の使い方」（台帳 #688・純関数・LLM なし）
//
// 2026-11-30 作業員A（統括役の頼み・竹内さん 11/25「AIX の種類ちゃんと読みとって理解できるのか…ここの部分大切に」）:
//   辞書（aix-catalog の when・aix-catalog-learned の中身・aix-catalog-map の情報の種類・aix-boundary の境目）は「AIX の中身」を持つが、
//   「竹内さんがどんな前の通の後に押したか」を本番の記録から数えた表が無かった。ここはその表の作り方（決まった計算）と、表から材料の1行を作る所。
//   表そのものは scripts/learn-aix-usage-context.ts が本番の記録（AIX の送信と前の通・竹内さん本人の番だけ）から作り、aix-usage-context-learned.ts に書く。
//   数だけ（本文・名前・物件名は持たない）。
//   スイッチ AIX_USAGE_CONTEXT_LINE（段階で読む・既定 off）は読む側（aix-usage-context-server）で見る。ここは純関数だけ（画面からも読める）
import { customerIntentOf, type CustomerIntent } from "./aix-meaning-learn";

/**
 * 前のこちらの通の種類（決まった計算・語で見る）。
 * 2026-11-30 作業員A（統括役の頼み・34da968a7 の弱い所）: 初めの7つでは手元の写し（試験の問題の会話・こちらの通 1,899通）の 793通（42%）が「その他」で、
 *   見積の案内 594 は物件の紹介文（家賃・初期費用の語）を拾った物が多かった。実物の型を読んで分けた:
 *   物件を送った（ピックアップさせて頂きました・ご査収ください・🌟の物件の紹介・(室内イメージ)の URL・新着で募集に出ました）／オススメ（特に・1番・かなりオススメ）／
 *   確認の結果（募集終了・募集に出ていない・確認しましたところ・〜とのこと・審査の結果）／初回の挨拶／申込の案内（お申込しお部屋抑え）／電話の案内／検討の待ち（ごゆっくり・お気軽に）。
 *   探す約束は先の形（ピックアップしてお送りさせて頂きます・出次第お送り）だけ＝済んだ形（させて頂きました）は「物件を送った」。上から先に当たった物
 */
export type OursKind =
  | "初回の挨拶" | "確認の結果" | "確認の約束" | "探す約束" | "物件を送った" | "内覧の日程" | "申込の案内" | "電話の案内"
  | "オススメ" | "見積の案内" | "検討の待ち" | "問い返し" | "資料の答え" | "その他" | "なし";
/**
 * 分け方の版（2026-11-30 統括役の決め）。oursKindOf の種類や並びを変えたら必ず上げる。表（aix-usage-context-learned.ts）は作った時の版を持ち、
 *   版が違う表は状況の鍵が合わない＝読む側（aix-usage-context-server）は on でも1行を出さず、印に版ずれを残す。
 *   v1: 初めの7種（34da968a7）／v2: 14種（7796e7c3a）／v3: 資料の答え を分けた（62b41bda8）
 *   v4: 確認の約束・探す約束を含む初回の挨拶はそちらに数える（形より中身・統括役の決め 11/30・#744 の読み）
 */
export const OURS_KIND_VERSION = "v4";
export function oursKindOf(text: string | null | undefined): OursKind {
  const t = String(text ?? "").normalize("NFKC").trim();
  if (!t) return "なし";
  if (/募集(?:が|は)?終了|募集に出ていない|募集(?:状況)?(?:を)?確認(?:させて|致し|いたし)?(?:頂|いただ)?き?ましたところ|確認(?:させて|致し|いたし)(?:頂|いただ)?き?(?:まして|ましたところ|ましたが)|とのこと(?:です|でした)|とのご(?:連絡|回答|返事)(?:が|と)?(?:ございました|ありました|なりました)?|(?:より|から)ご返事があり|審査(?:否決|通過|承認|に通)|募集中(?:となります|となっております|でした|です)/.test(t)) return "確認の結果";
  if (/確認(?:して|させて|いた)し?(?:て)?(?:頂|いただ)?き?(?:ます|致します)|確認(?:が取れ|でき|出来)次第|確認(?:して|し)?(?:ご連絡|お伝え|お送り)|(?:進捗|連絡|返答)(?:が)?(?:あり|入り)次第(?:ご連絡|お伝え)|交渉させて(?:頂|いただ)き|確認させて(?:頂|いただ)き、[^。!\n]{0,60}(?:頂|いただ)きます/.test(t)) return "確認の約束";
  // 「お部屋探しを担当させて頂きます」は挨拶の決まり文句（探す約束ではない）
  const tSearch = t.replace(/(?:お部屋)?探しを担当させて(?:頂|いただ)きます/g, "");
  if (/(?:ピックアップ|お探し|探し|探させ|お調べ|調べさせ|ご紹介)[^。!\n]{0,24}(?:頂|いただ)きます|(?:お探し|ピックアップ)(?:して|し)?(?:お送り|お届け)(?:させて)?(?:頂|いただ)?き?(?:ます|致します)|探してお届けします|(?:出来|でき|出|見つかり|見つけ|揃い)次第(?:[^。!\n]{0,12})?お送り|(?:見つけ|揃い)次第/.test(tSearch)) return "探す約束";
  // v4（統括役の決め 11/30・形より中身）: 挨拶の中に確認の約束・探す約束があればそちらに数える＝挨拶は約束の後で見る
  if (/はじめまして|担当させて(?:頂|いただ)きます/.test(t)) return "初回の挨拶";
  if (/ピックアップ(?:させて|して|し)?(?:頂|いただ)きました|お送りさせて(?:頂|いただ)きました|お探しさせて(?:頂|いただ)きました|ご査収ください|^🌟|\(室内イメージ\)|募集に出ました|募集が出ました|新着で|^お待たせ(?:致|いた)しました/.test(t)) return "物件を送った";
  if (/(?:内覧|内見|見学|待ち合わせ|ご案内)/.test(t) && /\d{1,2}時|\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}|\d{1,2}日|本日|明日|何時|日時|ご都合|曜|現地/.test(t)) return "内覧の日程";
  if (/お申込|お申し込|申込(?:み)?(?:頂|いただ)|お部屋(?:を)?(?:抑え|押さえ)/.test(t)) return "申込の案内";
  if (/お電話/.test(t)) return "電話の案内";
  if (/オススメ|おすすめ|お勧め/.test(t)) return "オススメ";
  if (/見積|初期費用|割引|分割|お支払/.test(t)) return "見積の案内";
  if (/ごゆっくり|お気軽に(?:ご連絡|お申し付け)|ご検討/.test(t)) return "検討の待ち";
  if (/[?？]|でしょうか|ますか|ませんか/.test(t)) return "問い返し";
  // 資料の答え（設備・距離・広さ・入居時期・費用の決まり等を答えた通・v3）: 物件の事柄の語＋言い切りの形
  if (/エアコン|徒歩|駅まで|乗り換え|帖|㎡|築|階|駐車場|駐輪場|バイク|ペット|インターネット|オートロック|宅配ボックス|浴室|シャワー|洗面|コンロ|キッチン|収納|鍵|告知事項|フリーレント|退去|入居可能|ご入居|クリーニング|保証会社|間取り|日当たり|向き|相場|治安|家賃|敷金|礼金|火災保険|更新|リノベーション|写真/.test(t)
    && /となります|ございます|ございません|ついて(?:おり|い)|付いて(?:おり|い)|可能です|可能となります|かかりません|かからない|不要|必要|です[!！。😊😌]|ません[!！。]|でした[!！。]|おります/.test(t)) return "資料の答え";
  return "その他";
}

/** 1つの番の状況（竹内さんが動いた番の前） */
export type TurnContext = { cust: CustomerIntent; ours: OursKind; prevAix: string | null };
export function contextOf(o: { customerText: string; prevOursText: string | null | undefined; prevAix: string | null | undefined }): TurnContext {
  return { cust: customerIntentOf(o.customerText), ours: oursKindOf(o.prevOursText), prevAix: o.prevAix ?? null };
}
export const contextKey = (c: TurnContext) => `${c.cust}|${c.ours}|${c.prevAix ?? "なし"}`;

/** 前提として見る「前にあったか」の AIX（30日以内） */
export const PRIOR_FLAGS: Readonly<Record<string, string>> = {
  property_send: "物件を送った",
  property_recommend: "物件をオススメした",
  property_check_result: "物件確認の結果を送った",
  estimate_sheet: "見積書を送った",
  viewing_invite: "内覧の調整をした",
  application_push: "申込へを送った",
};

/** 竹内さんの1つの動き（AIX の種類か「返信」） */
export type Decision = { action: string; ctx: TurnContext; gapMin: number | null; priors: ReadonlyArray<string> };

export type UsageProfile = {
  n: number;
  /** お客様の前の通の種類の割合（上位） */
  cust: Array<[string, number]>;
  /** 前のこちらの通の種類の割合（上位） */
  ours: Array<[string, number]>;
  /** 直前の AIX の割合（上位・なし を含む） */
  prevAix: Array<[string, number]>;
  /** 前提: 30日以内にあった AIX の割合（6割以上だけ） */
  priors: Array<[string, number]>;
  /** お客様の通から押すまでの分の中央値 */
  gapMedianMin: number | null;
  /** 境目: この AIX が一番多い状況ごとに、同じ状況で竹内さんが選んだ他の動き（AIX か返信）の割合 */
  neighbors: Array<{ ctx: string; n: number; self: number; others: Array<[string, number]> }>;
};

const share = (xs: ReadonlyArray<string>, top = 4): Array<[string, number]> => {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, v]) => [k, Math.round((v / Math.max(1, xs.length)) * 100) / 100]);
};
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/** 竹内さんの動きの全部から、AIX の種類ごとの表を作る（純関数）。min 未満の種類は作らない */
export function buildUsageProfiles(ds: ReadonlyArray<Decision>, opts: { min?: number; neighborMin?: number } = {}): Record<string, UsageProfile> {
  const min = opts.min ?? 5, nMin = opts.neighborMin ?? 4;
  const byCtx = new Map<string, Decision[]>();
  for (const d of ds) { const k = contextKey(d.ctx); byCtx.set(k, [...(byCtx.get(k) ?? []), d]); }
  const out: Record<string, UsageProfile> = {};
  for (const action of [...new Set(ds.map((d) => d.action))].filter((a) => a !== "返信").sort()) {
    const mine = ds.filter((d) => d.action === action);
    if (mine.length < min) continue;
    const priorCount = new Map<string, number>();
    for (const d of mine) for (const p of new Set(d.priors)) priorCount.set(p, (priorCount.get(p) ?? 0) + 1);
    const priors = [...priorCount.entries()].map(([k, v]) => [k, Math.round((v / mine.length) * 100) / 100] as [string, number]).filter(([, v]) => v >= 0.6).sort((a, b) => b[1] - a[1]);
    const ctxTop = share(mine.map((d) => contextKey(d.ctx)), 3);
    const neighbors = ctxTop.map(([ctx]) => {
      const all = byCtx.get(ctx) ?? [];
      const self = all.filter((d) => d.action === action).length;
      return { ctx, n: all.length, self: Math.round((self / Math.max(1, all.length)) * 100) / 100, others: share(all.filter((d) => d.action !== action).map((d) => d.action), 3).map(([k, v]) => [k, Math.round(v * (all.length - self) / Math.max(1, all.length) * 100) / 100] as [string, number]) };
    }).filter((x) => x.n >= nMin);
    out[action] = {
      n: mine.length,
      cust: share(mine.map((d) => d.ctx.cust)),
      ours: share(mine.map((d) => d.ctx.ours)),
      prevAix: share(mine.map((d) => d.ctx.prevAix ?? "なし")),
      priors,
      gapMedianMin: median(mine.map((d) => d.gapMin).filter((x): x is number => x !== null && Number.isFinite(x))),
      neighbors,
    };
  }
  return out;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmt = (xs: ReadonlyArray<[string, number]>) => xs.map(([k, v]) => `${k} ${pct(v)}`).join("・");
/** 材料の1行（事実だけ・押す／押さないは書かない）。label＝ボタンの名前 */
export function usageProfileLine(action: string, label: string, p: UsageProfile | undefined): string | null {
  if (!p || p.n < 5) return null;
  const parts = [
    `竹内さんが【${label}】を押した${p.n}回の前の通: お客様は ${fmt(p.cust)}／こちらの前の通は ${fmt(p.ours)}／直前の AIX は ${fmt(p.prevAix)}`,
  ];
  if (p.priors.length) parts.push(`前提（30日以内にあった）: ${p.priors.map(([k, v]) => `${PRIOR_FLAGS[k] ?? k} ${pct(v)}`).join("・")}`);
  const nb = p.neighbors.filter((x) => x.others.length);
  if (nb.length) parts.push(`同じ状況での竹内さんの他の一手: ${nb.map((x) => `［${x.ctx.replace(/\|/g, "×")}・${x.n}番］この AIX ${pct(x.self)}・${fmt(x.others)}`).join("／")}`);
  return parts.join("。") + "。";
}

/**
 * 今の番の状況と同じ状況で、竹内さんがどう動いたか（表の境目から引く・純関数）。同じ状況の数が一番多い行を使う。n が少ない（4番未満）・無い時は null
 *   labels: AIX の種類 → ボタンの名前
 */
export function contextDistributionLine(ctx: TurnContext, table: Readonly<Record<string, UsageProfile>>, labels: Readonly<Record<string, string>>): string | null {
  const key = contextKey(ctx);
  let best: { n: number; dist: Array<[string, number]> } | null = null;
  for (const [action, p] of Object.entries(table)) {
    for (const nb of p.neighbors) {
      if (nb.ctx !== key || nb.n < 4) continue;
      if (!best || nb.n > best.n) best = { n: nb.n, dist: [[action, nb.self] as [string, number], ...nb.others].sort((a, b) => b[1] - a[1]) };
    }
  }
  if (!best) return null;
  const name = (a: string) => (a === "返信" ? "返信" : `AIX【${labels[a] ?? a}】`);
  return `【竹内さんの実際の一手（記録・決まりではない）】今の番と同じ状況（お客様の通: ${ctx.cust}×こちらの前の通: ${ctx.ours}×直前の AIX: ${ctx.prevAix ? (labels[ctx.prevAix] ?? ctx.prevAix) : "なし"}）の${best.n}番で、竹内さんは ${best.dist.map(([a, v]) => `${name(a)} ${pct(v)}`).join("・")}。`;
}
