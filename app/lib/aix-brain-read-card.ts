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
export function aixReadCardFirstNote(meta: unknown, action: string, env: Env = typeof process !== "undefined" ? process.env : {}, opts: { lastCustomerAt?: string | null } = {}): string {
  if (!AIX_READ_CARD_FIRST_ACTIONS.has(action) || !aixReadCardFirstOn(env)) return "";
  if (isAixCardMetaStale(meta, opts.lastCustomerAt)) return "";
  return aixBrainReadCard((meta ?? null) as MetaIn).trim();
}
