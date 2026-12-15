// app/lib/aix-brain-read-card.ts — AIX ボタンの文作りに、その会話の最新のブレインの読みを「札」1枚で渡す（台帳 #827・竹内さん 11/27・作業員A）
//   竹内さん 11/27「AIX ボタン（物件確認した 等）の文作りをブレインとつなぐ」。11/26 の地図の外れで、AIX の物件の文に書き手の仕込みが届かないと分かった。
//   棚卸し（11/28 未明）: AIX は turn_contract（AIX_BRAIN_CONTRACT・既定 on）とお客様の状態の欄は読んでいたが、
//     番の目的・仕込みの一言（meta.turn_aims）・main_point・地図の駅と細かい状態（meta.apply_route）は meta にあるのに読んでいない。
//     答え漏れ・逆算の日・やわらかい誘いはブレインの材料の文にだけあって meta に残っていなかった。
//   統括役の条件（11/28）:
//     ① 答え漏れ・誘い等の要約はブレインの出力の欄にしない。判断の後に決まった計算で meta.aix_read_src に残す（AFTER_DECISION_RECORDS と同じ形）。ブレインのプロンプトは変えない
//     ② 札は事実と向きだけ。AIX の文の言い回しは今の手本とトーンのまま。札があるだけで AIX の種類・ピッカーは変えない（試験で見る）
//     ③ 提案タブには今の文と札ありの文を実物で並べる
//   人だけが知る事（確認の結果・金額・日程の確定）は札に入れない＝AIX の入力のまま。古い判断（最後のお客様の発言より前）は渡さない（呼ぶ側の isStaleMeta）。
//   スイッチ AIX_BRAIN_READ_CARD（既定 off・段階で読む）。印: aix-template-generate のログ tag "aix-template-generate:brain-read-card"（字数）＝aix_brain_link
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { turnAimsForAixCard } from "./turn-aims-after";
import { checkResultAimsFor } from "./check-result-aims";

type Env = Record<string, string | undefined>;
export const aixBrainReadCardOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_BRAIN_READ_CARD", env, STAGE_OFF);
// 2026-12-06 作業員A（統括役の頼み・連携の切れ目の1位 #796・案A）: 本番の直近2日のブレインの判断 22 で目的と中期（turn_aims_after）が残っていたのは 4（返信の番だけ作る）＝
//   AIX の番は札に目的・中期が載らなかった。AIX_READ_CARD_AIMS_LIVE（既定 off）: 記録に無い時だけ、その場で最後のお客様の言葉から同じ決まった計算（turnAimsForAixCard）で作る。
//   AIX_READ_CARD_NARROW（既定 off）: 札を「目的・中期・こちら側の状態（our_side_note の頭2行）」だけに絞る（2通目に要る欄だけ・どちらが良いかは試験で選ぶ）。
//   どちらも札（AIX_BRAIN_READ_CARD）が on の時だけ効く。言い回しは足さない（提案タブ）
export const aixReadCardAimsLiveOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_READ_CARD_AIMS_LIVE", env, STAGE_OFF);
export const aixReadCardNarrowOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_READ_CARD_NARROW", env, STAGE_OFF);
export type CardOpts = {
  /** AIMS_LIVE: 記録に目的・中期が無い時に作る元（最後のお客様の言葉・連投はつないで） */
  liveCustomerText?: string | null;
  /** NARROW: 目的・中期・こちら側だけ */
  narrow?: boolean;
  /** NARROW でこちら側を外す（AIX_SECOND_DECIDED がこちら側を既に渡している時・重ねない） */
  ourSideElsewhere?: boolean;
  /** 試験用（既定は turn-aims-after の turnAimsForAixCard） */
  liveAims?: (text: string) => { turnAim?: string; midAim?: string; plant?: string } | null;
};

/** 判断の後に meta に残す材料の要約（決まった計算・ブレインの出力ではない） */
export type AixReadSrc = { unanswered?: string; soft_next?: string; backplan?: string; station_state?: string; aims?: { turnAim?: string; midAim?: string; plant?: string } };
const MAX = 140;
const cut = (s: string | null | undefined) => {
  const t = String(s ?? "").replace(/\s+/g, " ").replace(/^【|】$/g, "").trim();
  return t ? (t.length > MAX ? `${t.slice(0, MAX)}…` : t) : "";
};
/** ブレインの材料の塊（materialBlocks）と保留の柔らかい次の一手の文から、AIX に渡す分だけを短く取る */
export function aixReadSrcOf(i: { blocks: ReadonlyArray<{ key: string; text: string }>; holdSoftNext?: string | null; aims?: { turnAim?: string; midAim?: string; plant?: string } | null }): AixReadSrc | null {
  const pick = (k: string) => cut(i.blocks.find((b) => b.key === k)?.text);
  const out: AixReadSrc = {};
  const ua = pick("unanswered"); if (ua) out.unanswered = ua;
  const bp = pick("route_backplan"); if (bp) out.backplan = bp;
  const ss = pick("station_state"); if (ss) out.station_state = ss;
  const sn = cut(i.holdSoftNext); if (sn) out.soft_next = sn;
  if (i.aims && (i.aims.turnAim || i.aims.midAim || i.aims.plant)) out.aims = { ...(i.aims.turnAim ? { turnAim: cut(i.aims.turnAim) } : {}), ...(i.aims.midAim ? { midAim: cut(i.aims.midAim) } : {}), ...(i.aims.plant ? { plant: cut(i.aims.plant) } : {}) };
  return Object.keys(out).length ? out : null;
}

type MetaIn = {
  // 2026-11-28 統括役: ブレインの出力の turn_aims（BRAIN_TURN_AIMS・11/12 に道を引いて凍結）は読まない。判断の後の決まった計算（TURN_AIMS_AFTER）の側だけ
  turn_aims_after?: { turnAim?: string; midAim?: string; plant?: string; state?: string } | null;
  main_point?: unknown;
  apply_route?: { node?: string | null; branch?: string | null; substate?: unknown } | null;
  aix_read_src?: AixReadSrc | null;
  /** NARROW で読むこちら側の状態（ブレインの meta の our_side_note） */
  our_side_note?: string | null;
} | null | undefined;

/** 仕込みに確認・約束が入っていたら渡さない（brain-turn-aims の PLANT_NOT_PROMISE_RE と同じ線・q065 の教訓） */
const PLANT_NG = /確認|確かめ|管理会社|ご?連絡(?:し|させ|いた)|約束|お調べ/;

/** AIX の文作りに足す札（無ければ ""）。事実と向きだけ・言い回しの指示はしない・AIX の種類とピッカーには触れない */
export function aixBrainReadCard(meta: MetaIn, opts: CardOpts = {}): string {
  const live = (opts.liveCustomerText ?? "").trim();
  if (!meta && !live) return "";
  const rows: string[] = [];
  let ta: { turnAim?: string; midAim?: string; plant?: string } | null = meta?.turn_aims_after ?? meta?.aix_read_src?.aims ?? null;
  // AIMS_LIVE: 記録に目的も中期も無い時だけ、その場で同じ決まった計算で作る（当たらなければ作らない）
  if (!(ta?.turnAim || ta?.midAim) && live) ta = (opts.liveAims ?? turnAimsForAixCard)(live) ?? ta;
  if (ta?.turnAim) rows.push(`この番の目的: ${cut(ta.turnAim)}`);
  if (ta?.midAim) rows.push(`次の2〜3番の狙い: ${cut(ta.midAim)}`);
  if (opts.narrow) {
    // NARROW: 目的・中期・こちら側だけ（2通目に要る欄だけ）
    if (!opts.ourSideElsewhere) {
      const os = String(meta?.our_side_note ?? "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 2).map((x) => cut(x));
      if (os.length) rows.push(`こちら側の状態: ${os.join(" ／ ")}`);
    }
  } else {
    if (ta?.plant && !PLANT_NG.test(ta.plant)) rows.push(`先の番のための一言（入れるかは文の流れで・言い回しは手本のまま）: ${cut(ta.plant)}`);
    const mp = typeof meta?.main_point === "string" ? meta.main_point : (meta?.main_point as { text?: string } | null | undefined)?.text;
    if (mp) rows.push(`要点: ${cut(mp)}`);
    const ar = meta?.apply_route;
    const st = ar ? (ar.branch ? `分:${ar.branch}` : ar.node) : null;
    const sub = ar && ar.substate && typeof ar.substate === "object" ? (ar.substate as { id?: string }).id : null;
    if (st) rows.push(`申込までの地図の今の駅: ${st}${sub ? `（細かい状態 ${sub}）` : ""}`);
    const src = meta?.aix_read_src;
    if (src?.station_state) rows.push(`駅の状態: ${src.station_state}`);
    if (src?.backplan) rows.push(`入居からの逆算: ${src.backplan}`);
    if (src?.unanswered) rows.push(`まだ答えていない事（この AIX で受ける物だけ触れる）: ${src.unanswered}`);
    if (src?.soft_next) rows.push(`やわらかい次の一手の候補: ${src.soft_next}`);
  }
  if (!rows.length) return "";
  return `\n\n【ブレインの読み（材料・事実と向きだけ）】\n${rows.map((r) => `・${r}`).join("\n")}\n`
    + `※ 言い回しは今の手本とトーンのまま。この札で AIX の種類・ピッカー・確認の結果・金額・日程は変えない（それは入力と資料のまま）。\n`;
}

/** AIMS_LIVE の元: 会話の末尾のお客様の連投（こちらの通が来たところで止める・最大5通・600字） */
export function trailingCustomerText(msgs: ReadonlyArray<{ sender?: string | null; text?: string | null }>): string {
  const out: string[] = [];
  for (let i = msgs.length - 1; i >= 0 && out.length < 5; i--) {
    const m = msgs[i];
    if (m?.sender !== "customer") { if (out.length) break; continue; }
    const t = String(m.text ?? "").trim();
    if (t) out.unshift(t);
  }
  return out.join("\n").slice(0, 600);
}

/** 印: その場で作った目的・中期が札に載ったか（記録に無く・AIMS_LIVE の元があり・札に目的か中期の行がある） */
export function cardLiveAimsUsed(meta: MetaIn, opts: CardOpts, card: string): boolean {
  const ta = meta?.turn_aims_after ?? meta?.aix_read_src?.aims ?? null;
  return !(ta?.turnAim || ta?.midAim) && !!(opts.liveCustomerText ?? "").trim() && /この番の目的|次の2〜3番の狙い/.test(card);
}

// 2026-12-10 作業員D（台帳 #827・統括役の頼み）: 札は今 2通目（aix-template-generate）にしか届いていない。AIX【物件確認した】の1通目（aix/action）には届かず、
//   30日の物差し（aix_generate_log の AI の文と実際に送った文を文の単位で比べた）で、物件確認した 85通のうち 82通をスタッフが直し、
//   足した文には結果・金額（人だけが知る事＝入力のまま）のほかに「申込の誘い」10・「内覧」7・「次の一手（探す・約束）」8 があった＝札の向き（目的・次の狙い・やわらかい次の一手）の側。
//   AIX_READ_CARD_FIRST（既定 off・段階で読む）: 物件確認した の1通目にも同じ札を渡す（札の中身・言い回しの決まりは2通目と同じ。確認の結果・金額・日程は入力と資料のまま）。
//   電話の内容（STAFF_CHECK_NOTE_MATERIAL）は補足の欄（staff_note＝入力）に入り、確認の札（BRAIN_CHECK_RESULT_TURN）はブレインの材料の1行で札の欄（turn_aims_after・aix_read_src）とは別＝重ならない
export const aixReadCardFirstOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_READ_CARD_FIRST", env, STAGE_OFF);
/** 1通目に札を渡す AIX（今は物件確認しただけ・広げる時はここに足す） */
export const AIX_READ_CARD_FIRST_ACTIONS: ReadonlySet<string> = new Set(["property_check_result"]);
/** 2026-12-15 作業員W1（#827 の足りない物 a）: 古い判断の門。2通目（aix-template-generate の isStaleMeta）と同じ基準＝
 *  ブレインが読んだ発言の時刻（analyzed_msg_ts）より後にお客様の発言がある時は、札の目的・次の狙いは前の番の物＝渡さない。
 *  どちらかの時刻が無い・読めない時は古さで落とさない（2通目と同じ） */
export function isAixCardMetaStale(meta: unknown, lastCustomerAt: string | null | undefined): boolean {
  const at = (meta as { analyzed_msg_ts?: unknown } | null | undefined)?.analyzed_msg_ts;
  if (typeof at !== "string" || !at || !lastCustomerAt) return false;
  const a = Date.parse(at), c = Date.parse(lastCustomerAt);
  if (Number.isNaN(a) || Number.isNaN(c)) return false;
  return c > a;
}
/** aix/action の口: off・対象外の AIX・材料が無い・古い判断の時は "" */
/**
 * 2026-12-15 作業員W1（#827 の足りない物 c・統括役の頼み・根本の②「材料が届いていない」）: 物件確認した の1通目に、記録に目的・中期が無い時だけ
 *   2通目の AIX_READ_CARD_AIMS_LIVE と同じ作り方（trailingCustomerText → turn-aims-after.turnAimsForAixCard）で目的と中期をその場で作って札に載せる。
 *   12/01〜の 物件確認した の1通目の写し5問で、札の材料（turn_aims_after・main_point・aix_read_src）を持つ番は 0＝札が空になっていた（本番も AIX の番は目的・中期を作らない）。
 *   古い判断（isAixCardMetaStale）の時は判断を捨て、最後のお客様の連投から作った目的・中期だけを渡す（その場で作る物は今の番の物＝古くならない）。
 *   費用: 作る所は LLM を呼ばない（turnAimsForAixCard＝正規表現で細かい状態を当てる決まった計算・TURN_AIMS_AFTER が off なら作らない）＝1通あたり 0 円。
 *     増えるのは1通目の文を書く LLM への入力の札の行だけ（目的30字＋中期40字＋見出しと但し書き ≒ 230字 ≒ 約200トークン・キャッシュの外）。
 *     12/01〜の本番の 物件確認した の1通目（llm_usage_logs・action=property_check_result）は claude-sonnet-5-5 が 56回・deepseek-v4-pro が 12回。
 *     llm-price の単価で: Sonnet 5.5（入力 $2/100万）＝1通 約 $0.0004（約0.06円）／DeepSeek pro（キャッシュ外 $0.66/100万・混む時間は2倍）＝約 $0.00013（約0.02〜0.04円）。150円/ドル。
 *   スイッチ AIX_READ_CARD_FIRST_AIMS_LIVE（段で読む・既定 off）。AIX_READ_CARD_FIRST が on の時だけ効く。印 aix_card_first_aims_live。
 */
export const aixReadCardFirstAimsLiveOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_READ_CARD_FIRST_AIMS_LIVE", env, STAGE_OFF);
/** 物件確認した の1通目では過ぎた段の目的（確認の約束） */
export const FIRST_PAST_STAGE_AIM_RE = /確認の約束/;
export type FirstCardOpts = { lastCustomerAt?: string | null; /** AIMS_LIVE の元（呼ぶ側が trailingCustomerText で作る・スイッチが off なら渡さなくてよい） */ liveCustomerText?: string | null; /** 試験用 */ liveAims?: CardOpts["liveAims"]; /** 確認の結果のピッカー（check_pattern）。AIX_READ_CARD_FIRST_RESULT_AIMS の表を引く */ checkPattern?: string | null; /** 結果の下位の値（お部屋止め 申込可能／申込不可） */ checkSub?: string | null };
/** 1通目の札の材料（札を作る前の形・印と試験で使う） */
export function aixReadCardFirstInput(meta: unknown, env: Env = typeof process !== "undefined" ? process.env : {}, opts: FirstCardOpts = {}): { meta: MetaIn; cardOpts: CardOpts } | null {
  const stale = isAixCardMetaStale(meta, opts.lastCustomerAt);
  const live = aixReadCardFirstAimsLiveOn(env) ? String(opts.liveCustomerText ?? "").trim() : "";
  // 2026-12-15 作業員W1（#827 c の2・AIX_READ_CARD_FIRST_RESULT_AIMS 既定 off）: 記録に目的・中期が無い時は、確認の結果（ピッカー）の表（竹内さんの決め・KB id 付き）を先に使う。
  //   結果は入力で分かっている＝網（AIMS_LIVE）より確か。表に無い結果は今まで通り（網か、何も載せない）
  const rec = (stale ? null : (meta as MetaIn))?.turn_aims_after ?? (stale ? null : (meta as MetaIn))?.aix_read_src?.aims ?? null;
  const ra = !(rec?.turnAim || rec?.midAim) ? checkResultAimsFor(opts.checkPattern, env, opts.checkSub) : null;
  if (ra) return { meta: { ...((stale ? {} : (meta ?? {})) as object), turn_aims_after: { turnAim: ra.turnAim, midAim: ra.midAim } } as MetaIn, cardOpts: {} };
  if (stale && !live) return null;
  // 確認の約束の段の目的（持ち込みの空きの問い＝brought_vacancy「募集状況の確認の約束」）は、物件確認した（確認の結果を送る番）では過ぎた段＝渡さない。
  //   写し5問の当てで 2問がこの形（お客様の「埋まってますか」＋URL）だった。結果の番の目的を推測で作らない＝その時は札に目的・中期を載せない
  const base = opts.liveAims ?? turnAimsForAixCard;
  const liveAims: CardOpts["liveAims"] = (t) => { const r = base(t); return r && FIRST_PAST_STAGE_AIM_RE.test(String(r.turnAim ?? "")) ? null : r; };
  return { meta: stale ? null : ((meta ?? null) as MetaIn), cardOpts: { liveCustomerText: live || null, liveAims } };
}
export function aixReadCardFirstNote(meta: unknown, action: string, env: Env = typeof process !== "undefined" ? process.env : {}, opts: FirstCardOpts = {}): string {
  if (!AIX_READ_CARD_FIRST_ACTIONS.has(action) || !aixReadCardFirstOn(env)) return "";
  const inp = aixReadCardFirstInput(meta, env, opts);
  if (!inp) return "";
  return aixBrainReadCard(inp.meta, inp.cardOpts).trim();
}
/** 印: 1通目の札に確認の結果の表の目的・中期が載ったか */
export function aixReadCardFirstResultAimsUsed(meta: unknown, env: Env | undefined, opts: FirstCardOpts, card: string): boolean {
  const rec = (meta as MetaIn)?.turn_aims_after ?? (meta as MetaIn)?.aix_read_src?.aims ?? null;
  const stale = isAixCardMetaStale(meta, opts.lastCustomerAt);
  return !!card && (stale || !(rec?.turnAim || rec?.midAim)) && !!checkResultAimsFor(opts.checkPattern, env, opts.checkSub) && /この番の目的/.test(card);
}
/** 印: 1通目の札にその場で作った目的・中期が載ったか */
export function aixReadCardFirstLiveUsed(meta: unknown, env: Env | undefined, opts: FirstCardOpts, card: string): boolean {
  const inp = aixReadCardFirstInput(meta, env, opts);
  return !!inp && !!card && cardLiveAimsUsed(inp.meta, inp.cardOpts, card);
}
