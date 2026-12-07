// app/lib/customer-part-types.ts — お客様が送ってきた「部分」の語彙を1か所に（純関数・DB/LLM なし・作業員21・2026-11-12・既定 off）
//
// 竹内さん 11/12「まだ必要な土台や細分化する場所あれば強化する」（統括役の依頼）。こちら側（作業員4 の our-part-types.ts・作業員16 の our-send-uptake.ts）と同じ細かさで、
// お客様側を1か所にまとめる。今バラバラの turn-read（TURN_INTENTS・TURN_TARGET_KINDS）・customer-mindset（MINDSET_STATES・HESITATION_KINDS・ANXIETY_TARGETS）・
// brain-vocab（作業員17・CONDITION_KINDS・STRENGTH・SCOPE・TOPICS）・mindset-fresh-read（不安の対象×細目）・aix-catalog-map（情報の種類 K1〜K16）の読みを、この語彙から引く対応表にする。
// 目的: 作業員4 の照らし合わせ（CONDUCTOR_EXCHANGE_LEDGER）が、こちらの部分（our-part-types の OUR_PARTS・Expect）とお客様の部分を同じ名前で突き合わせられる事。
// 名前を揃えた所:
//   ・our-part-types.ts の THEIR_PART_KINDS（question/condition/worry/accept/schedule/property_bring/reaction）はそのまま残し、hesitation（迷い）・decide（決める合図）を足した（9種）
//   ・Expect（answer/accept/schedule/property/reaction/fulfil）＝こちらの部分が期待した反応 → EXPECT_TO_CUSTOMER で、どのお客様の部分が答えに当たるか
//   ・条件の種類・強さ・範囲＝brain-vocab.ts（CONDITION_KINDS・must/want・permanent/this_time）と同じ名前
//   ・不安＝mindset-fresh-read.readAnxietyFine の対象（ANXIETY_TARGETS）×細目×主題（TOPICS の key）
//   ・問い＝情報の種類 K1〜K16（aix-catalog-map.INFO_KINDS_16）・対象＝TURN_TARGET_KINDS
// 置き方（道を引っぱらない）: 事実の語彙だけ。「どう返すか」「押す」「迷ったら AIX」は書かない。
// 数: 竹内さんの198通（exam-cache/anatomy-roles/roles-r1.json の customer）に、この語彙の網を当てた通数（scripts/count-customer-parts-198.ts・LLM なし）。数は count 欄。
// スイッチ: CUSTOMER_PART_TYPES（既定 off＝どこからも読まない・shadow／on は後の配線の時に使う）。配線は試験の後。
import { HESITATION_KINDS, MINDSET_STATES, CONDITIONAL_DECIDE_RE, hesitationKindOf, customerOwnText, type HesitationKind } from "./customer-mindset";
import { TURN_INTENTS, TURN_TARGET_KINDS, type LeadKind, type TurnTargetKind } from "./turn-read";
import { readAnxietyFine, isAckLikeTurn, leadsOfPrevBurst, type FineAnxiety, type FreshMsg } from "./mindset-fresh-read";
import { INFO_KINDS_16 } from "./aix-catalog-map";

type Env = Record<string, string | undefined>;
// 2026-12-01 作業員A（合わせの点検 stage-coverage）: 段階で読む。画面からも読まれうる型の表なので switch-stage は import せず、サーバーで置かれる globalThis.__switchStagedOn の口（無い時は env の on だけ）
export function customerPartTypesOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("CUSTOMER_PART_TYPES", env, { kind: "off" }) : String(env.CUSTOMER_PART_TYPES ?? "").trim().toLowerCase() === "on";
}

export const CUSTOMER_PART_KINDS = ["question", "condition", "worry", "accept", "schedule", "property_bring", "reaction", "hesitation", "decide"] as const;
export type CustomerPartKind = typeof CUSTOMER_PART_KINDS[number];
export const CUSTOMER_PART_LABEL: Record<CustomerPartKind, string> = {
  question: "問い", condition: "条件", worry: "不安", accept: "了承", schedule: "日程", property_bring: "物件の持ち込み", reaction: "物件への反応", hesitation: "迷い", decide: "決める合図",
};

// ─── 問い（何の＝情報の種類 K・どの物件・どの点） ───────────────────────────────
export type QuestionPoint = { label: string; info: keyof typeof INFO_KINDS_16; target: TurnTargetKind; answerFrom: "staff" | "material"; /** こちらの部分（our-part-types の鍵）への答えになり得る物 */ answers: string[]; re: RegExp; count: number };
export const QUESTION_POINTS: Record<string, QuestionPoint> = {
  vacancy: { label: "空き・募集状況", info: "K1", target: "送った物件", answerFrom: "staff", answers: ["fact.check_result"], re: /空い(?:て|い)|空室|募集(?:中|状況|終了)|まだ(?:あり|ござい)ますか|埋まっ/, count: 10 },
  mgmt_check: { label: "管理会社に確認が要る事（設備・入居・畳・エアコン・代理契約）", info: "K2", target: "送った物件", answerFrom: "staff", answers: [], re: /管理会社|代理契約|エアコン[^。\n]{0,6}(?:付|設置)|畳|変更(?:でき|可)|2人入居|二人入居/, count: 2 },
  negotiation: { label: "交渉（値下げ・礼金・割引）", info: "K3", target: "費用・見積", answerFrom: "staff", answers: ["fact.estimate_amount"], re: /値下げ|下がら|安くな(?:り|ら)|礼金[^。\n]{0,6}(?:なし|無し|なくな|ゼロ|0)|交渉|割引/, count: 2 },
  photo: { label: "写真・室内イメージ", info: "K4", target: "送った物件", answerFrom: "staff", answers: [], re: /写真|動画|室内|お部屋の画像/, count: 0 },
  estimate: { label: "費用・見積の金額", info: "K5", target: "費用・見積", answerFrom: "staff", answers: ["promise.estimate", "fact.estimate_amount"], re: /見積|初期費用|総額|いくら|費用/, count: 12 },
  viewing_schedule: { label: "内覧の日程", info: "K6", target: "内覧の日・場所", answerFrom: "staff", answers: ["question.schedule", "invite.viewing_door"], re: /内覧|内見|見学|見に行/, count: 13 },
  phone: { label: "電話で話したい", info: "K7", target: "その他", answerFrom: "staff", answers: [], re: /電話|通話/, count: 0 },
  company_fact: { label: "会社の事実（手数料・分割・審査期間・必要書類・保証会社の種類）", info: "K8", target: "手続き・審査", answerFrom: "material", answers: ["fact.company"], re: /分割|クレジット|必要書類|流れ|何日|手数料|会社の住所|会社名|審査[^。\n]{0,8}(?:期間|どのくらい|いつ)/, count: 1 },
  material_fact: { label: "資料に書いてある事（入居可能日・退去予定・設備・費用）", info: "K9", target: "送った物件", answerFrom: "material", answers: ["fact.material"], re: /入居(?:可能|できる|いつ|日)|いつから|最短|退去|フリーレント|設備|築|階|広さ|間取り/, count: 10 },
  property_record: { label: "物件の記録（送った物件・どれか）", info: "K10", target: "送った物件", answerFrom: "material", answers: [], re: /さっきの|前に送|この物件|どの(?:お)?部屋|号室/, count: 0 },
};

// ─── 条件（種類・強さ・範囲＝brain-vocab.ts と同じ名前） ──────────────────────────
export const COND_KINDS = ["area_change", "rent_change", "layout_change", "equip_add", "condition_relax", "pickup_request", "multi", "move_in", "initial_cost_cap"] as const;
export type CondKind = typeof COND_KINDS[number];
export const COND_STRENGTHS = ["must", "want"] as const;
export const COND_SCOPES = ["permanent", "this_time"] as const;
/** our-part-types の COND_KEY（area/rent/layout/move_in/size/equipment）→ 条件の種類 */
export const COND_KEY_TO_KIND: Record<string, CondKind> = { area: "area_change", rent: "rent_change", layout: "layout_change", size: "layout_change", equipment: "equip_add", move_in: "move_in" };
const COND_KEY_RE: Array<[string, RegExp]> = [
  ["area", /区|市|駅|線|周辺|エリア|梅田|難波|なんば|天王寺|本町|心斎橋|京橋|新大阪/], ["rent", /[0-9０-９.]+万|家賃|予算/], ["layout", /[1-4１-４][LDKＬＤＫ]{1,3}|ワンルーム|間取り/],
  ["move_in", /[0-9０-９]+月|来月|今月|年内|来年|すぐ|即入居/], ["size", /㎡|平米|帖|畳|広め|広い/], ["equipment", /オートロック|バストイレ|独立洗面|ペット|駐車場|エアコン|洗濯機|キッチン/],
];
export const strengthOf = (t: string): "must" | "want" | null => (/絶対|必須|外せ|必ず|NG|無理|譲れ/.test(t) ? "must" : /できれば|あれば|だと(?:いい|嬉し)|希望|ほしい|欲しい/.test(t) ? "want" : null);
export const scopeOf = (t: string): "permanent" | "this_time" | null => (/今回だけ|ついでに|参考に|比較(?:して|のため)|念のため|一応/.test(t) ? "this_time" : /これから|ずっと|変更|言い直|やっぱり|に変え/.test(t) ? "permanent" : null);

// ─── 不安（対象×細目×主題・mindset-fresh-read の readAnxietyFine）→ customer-mindset の状態 ───
export const WORRY_TO_STATE: Record<string, string | null> = { 審査: "審査の不安", "先に取られる": "先に取られる不安", 費用: "安くしたい", 手続き: null, "物件の中身": null, "立地・治安": null, 日程: null, その他: null };

// ─── 了承（何への了承か＝こちらの直前の部分）。LeadKind → our-part-types の鍵の候補 ───
export const ACCEPT_OF_LEAD: Record<LeadKind, string[]> = {
  内覧: ["invite.viewing_door", "proposal.viewing"], "申込・抑える": ["proposal.hold", "invite.apply_door"], 見積: ["promise.estimate", "fact.estimate_amount"],
  物件を送ってもらう: ["question.property_wish"], 条件を聞く: ["question.area", "question.rent", "question.layout", "question.move_in"],
  新着の約束: ["promise.search", "property.new_arrival"], 確認の約束: ["promise.check"], 関係をつなぐ: [],
};

// ─── 物件の持ち込み（目的＝空き・費用・条件の参考・見たい） ───────────────────────────
export const BRING_PURPOSES = ["vacancy", "cost", "condition_ref", "viewing"] as const;
export type BringPurpose = typeof BRING_PURPOSES[number];
export const BRING_PURPOSE_INFO: Record<BringPurpose, string> = { vacancy: "K1", cost: "K5", condition_ref: "K11", viewing: "K6" };
export function bringPurposeOf(t: string): BringPurpose | null {
  if (!/https?:\/\/|\[画像\]|suumo|homes\.co\.jp/.test(t)) return null;
  const own = customerOwnText(t.replace(/https?:\/\/\S+/g, " ")); // URL を落としてからお客様の言葉だけを見る（URL と同じ行の「空いてますか」を落とさない）
  if (/空い|募集|まだ(?:あり|ござい)|埋まっ/.test(own)) return "vacancy";
  if (/見積|初期費用|いくら|費用/.test(own)) return "cost";
  if (/内覧|内見|見(?:に行|たい)/.test(own)) return "viewing";
  if (/参考|こんな感じ|こういう|近い/.test(own)) return "condition_ref";
  return null; // 目的が言葉に無い＝文脈（直前の送信・初回か）から決める
}

// ─── 迷い（何と何を比べているか） ─────────────────────────────────────────────────
export const HESITATION_BETWEEN: Record<HesitationKind, [string, string]> = {
  複数物件で迷う: ["物件A", "物件B"], "他社・他の物件と比べる": ["こちらの物件", "他社・他の物件"], "家族・同居人に相談": ["自分の気持ち", "家族・同居人の意見"], 費用で迷う: ["予算", "この物件の費用"],
  "立地・周辺で迷う": ["立地・周辺", "他の条件"], "設備・広さの1点で迷う": ["その1点", "他の良い点"], "時期・入居日で迷う": ["入居の希望時期", "お申込みできる時期"], 内覧してから決めたい: ["図面・写真", "実物"],
  "審査・手続きの見通し待ち": ["今の見通し", "審査・手続きの結果"], 決め手が無い: ["今の候補", "もっと良い物件"], "急がない・保留": ["今決める", "後で決める"],
};

// ─── 決める合図（brain-core の purchase_signal の peak の合図と同じ型） ─────────────────
export const DECIDE_SIGNALS: Record<string, { label: string; re: RegExp; count: number }> = {
  apply_intent: { label: "申込の意思・許可を伺う", re: /申し?込(?:み)?(?:して|し)?(?:も|たい|します|させて|をお願い)|お申込みさせて|申請したい/, count: 2 },
  hold: { label: "抑えたい・仮押さえを望む", re: /(?:抑え|押さえ)(?:て|たい)|仮押さえ|キープ|部屋止め/, count: 6 },
  named_property: { label: "物件を名指しで選ぶ", re: /(?:ここ|こちら|[0-9０-９]+号室)(?:に決め|で(?:決め|お願い|大丈夫|いい)|がいい|にします)|に決めます|で申請|に(?:します|したい)/, count: 2 },
  amount_echo: { label: "金額をそのまま復唱する", re: /[0-9０-９,]+円(?:ですか|でしょうか|になる)|[0-9０-９]+万(?:ですか|でお願い|台で)/, count: 1 },
  procedure_q: { label: "買う前提の手続きの質問", re: /保証会社はどこ|必要書類|クレジット払い[^。\n]{0,8}(?:可能|流れ)|審査[^。\n]{0,6}流れ/, count: 1 },
  move_in_calc: { label: "入居日の逆算", re: /いつ(?:から)?入居|入居[^。\n]{0,4}いつ|最長[^。\n]{0,4}いつ/, count: 2 },
  conditional: { label: "〇〇なら決める（条件付き）", re: CONDITIONAL_DECIDE_RE, count: 0 },
};

// ─── 今バラバラの読みを、この語彙から引く対応表 ───────────────────────────────────
/** turn-read の TURN_INTENTS（19）→ お客様の部分の種類（と細目の手がかり） */
export const INTENT_TO_PART: Record<string, { kind: CustomerPartKind; sub: string | null }> = {
  "内覧したい": { kind: "schedule", sub: "viewing_schedule" }, "申込したい・抑えたい": { kind: "decide", sub: "apply_intent" }, "初期費用を抑えたい": { kind: "question", sub: "estimate" },
  "家賃を下げたい": { kind: "question", sub: "negotiation" }, "もっと良い部屋・別の物件も見たい": { kind: "condition", sub: "pickup_request" }, "もっと広い部屋": { kind: "condition", sub: "layout_change" },
  "設備の確かめ": { kind: "question", sub: "material_fact" }, "条件に合うかの確かめ": { kind: "question", sub: "material_fact" }, "空き・募集状況の確かめ": { kind: "question", sub: "vacancy" },
  "費用の確かめ": { kind: "question", sub: "estimate" }, "日程の調整・連絡": { kind: "schedule", sub: null }, "手続き・審査の質問": { kind: "question", sub: "company_fact" },
  "条件を伝える・言い直す": { kind: "condition", sub: null }, "気に入った・感想": { kind: "reaction", sub: null }, "まだ刺さっていない・興味が薄い": { kind: "reaction", sub: null },
  "検討する・保留・相談": { kind: "hesitation", sub: null }, "断り・他で決めた": { kind: "reaction", sub: null }, "お礼・了承": { kind: "accept", sub: null }, "その他": { kind: "question", sub: null },
};
/** customer-mindset の MINDSET_STATES（12）→ お客様の部分の種類 */
export const STATE_TO_PART: Record<string, CustomerPartKind> = {
  刺さっている: "reaction", 興味が薄い: "reaction", 急いでいる: "condition", 審査の不安: "worry", 先に取られる不安: "worry", 抑えたい: "decide", 安くしたい: "question", 内覧したい: "schedule",
  時間が無い: "schedule", 迷い: "hesitation", "不満・離れかけ": "reaction", 普通の依頼: "question",
};
/** turn-read の TURN_TARGET_KINDS（10）→ 問いの点（どの点か）の手がかり */
export const TARGET_TO_POINTS: Record<TurnTargetKind, string[]> = {
  送った物件: ["vacancy", "material_fact", "photo", "property_record"], 持ち込み物件: ["vacancy", "estimate"], 新着の1件: ["vacancy", "material_fact"], 探す条件: [], "費用・見積": ["estimate", "negotiation"],
  "内覧の日・場所": ["viewing_schedule"], "手続き・審査": ["company_fact"], "会社・店": ["company_fact"], こちらの約束の結果: ["vacancy", "mgmt_check"], その他: [],
};
/** こちらの部分の期待（our-part-types の Expect）→ 答えに当たるお客様の部分（照らし合わせの名前をそろえる） */
export const EXPECT_TO_CUSTOMER: Record<string, CustomerPartKind[]> = {
  answer: ["condition", "question", "worry"], accept: ["accept", "decide"], schedule: ["schedule"], property: ["property_bring", "reaction"], reaction: ["reaction", "hesitation", "decide", "question"], fulfil: ["accept"],
};

// ─── 読み（決まった言い方だけ・判断はブレイン） ──────────────────────────────────
export type CustomerPart =
  | { kind: "question"; point: string; info: string; target: TurnTargetKind; answerFrom: "staff" | "material"; quote: string }
  | { kind: "condition"; condKind: CondKind; strength: "must" | "want" | null; scope: "permanent" | "this_time" | null; keys: string[]; quote: string }
  | { kind: "worry"; anxiety: FineAnxiety }
  | { kind: "accept"; of: Array<{ lead: LeadKind; ours: string[] }> }
  | { kind: "schedule"; quote: string }
  | { kind: "property_bring"; purpose: BringPurpose | null }
  | { kind: "reaction"; quote: string }
  | { kind: "hesitation"; hesitation: HesitationKind; between: [string, string]; quote: string }
  | { kind: "decide"; signal: string; quote: string };

const SCHEDULE_RE = /(?:もう少し先の日|別の日|他の日|日程|[0-9０-９]+[\/月][0-9０-９]+日?|明日|明後日|土曜|日曜|平日|午前|午後|[0-9０-９]+時)/;
const REACTION_RE = /気になり|いいですね|良いですね|見てみたい|ここ(?:に|が)|微妙|高い|遠い|狭い|好き|素敵|理想/;
const Q_RE = /[?？]|ですか|ますか|でしょうか|かな|教えて/;

export function splitCustomerParts(text: string | null | undefined, o: { prevMsgs?: ReadonlyArray<FreshMsg> } = {}): CustomerPart[] {
  const t0 = String(text ?? "").normalize("NFKC").trim();
  if (!t0) return [];
  const out: CustomerPart[] = [];
  const own = customerOwnText(t0) || t0;
  // 了承（お礼・了承だけ＝何への了承かは直前のこちらの送信）
  if (isAckLikeTurn(t0)) {
    const leads = o.prevMsgs ? leadsOfPrevBurst(o.prevMsgs as never) : [];
    out.push({ kind: "accept", of: leads.map((l) => ({ lead: l.kind, ours: ACCEPT_OF_LEAD[l.kind] ?? [] })) });
    return out;
  }
  const bring = bringPurposeOf(t0);
  if (/https?:\/\/|^\[画像\]/.test(t0)) out.push({ kind: "property_bring", purpose: bring });
  for (const a of readAnxietyFine(own)) out.push({ kind: "worry", anxiety: a });
  const h = hesitationKindOf(own);
  if (h) out.push({ kind: "hesitation", hesitation: h.kind, between: HESITATION_BETWEEN[h.kind], quote: h.quote });
  for (const [sig, d] of Object.entries(DECIDE_SIGNALS)) { const m = own.match(d.re); if (m) { out.push({ kind: "decide", signal: sig, quote: m[0].slice(0, 30) }); break; } }
  const keys = COND_KEY_RE.filter(([, re]) => re.test(own)).map(([k]) => k);
  if (keys.length >= 2 || /^[①1]/.test(own) || /条件|変更|言い直|やっぱり/.test(own)) {
    const kinds = [...new Set(keys.map((k) => COND_KEY_TO_KIND[k]))];
    out.push({ kind: "condition", condKind: kinds.length > 1 ? "multi" : (kinds[0] ?? "pickup_request"), strength: strengthOf(own), scope: scopeOf(own), keys, quote: own.slice(0, 30) });
  } else if (/もう少し(?:広|安|新|駅|近|綺麗|きれい)/.test(own)) out.push({ kind: "condition", condKind: /広/.test(own) ? "layout_change" : /安/.test(own) ? "rent_change" : "condition_relax", strength: strengthOf(own), scope: scopeOf(own), keys, quote: (own.match(/もう少し[^。\n]{0,8}/) ?? [""])[0] });
  else if (keys.length === 1 && !Q_RE.test(own)) out.push({ kind: "condition", condKind: COND_KEY_TO_KIND[keys[0]], strength: strengthOf(own), scope: scopeOf(own), keys, quote: own.slice(0, 30) });
  if (Q_RE.test(own)) {
    for (const [point, q] of Object.entries(QUESTION_POINTS)) { const m = own.match(q.re); if (m) { out.push({ kind: "question", point, info: q.info, target: q.target, answerFrom: q.answerFrom, quote: m[0].slice(0, 30) }); break; } }
  }
  if (SCHEDULE_RE.test(own) && !/[0-9０-９]+月(?:頃|上旬|中旬|下旬|入居)/.test(own) && !out.some((p) => p.kind === "schedule")) out.push({ kind: "schedule", quote: (own.match(SCHEDULE_RE) ?? [""])[0] });
  if (!out.some((p) => p.kind === "decide" || p.kind === "hesitation") && REACTION_RE.test(own)) out.push({ kind: "reaction", quote: (own.match(REACTION_RE) ?? [""])[0] });
  return out;
}

export { TURN_INTENTS, TURN_TARGET_KINDS, MINDSET_STATES, HESITATION_KINDS, INFO_KINDS_16 };
