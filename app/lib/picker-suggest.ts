// app/lib/picker-suggest.ts — AIX のピッカーの【おすすめ】を決める（純関数・DB/LLM なし・画面だけの出口）
//
// 2026-12-10 竹内さん（14:13 スクショ・54f412ce）:「何でこれ入居日について聞かれているのにここは初期費用についてになっているのか
//   原因見つけて改善する ここにAIXの判断やピッカーの判断が弱い原因がある可能性がたかい」
//   原因: page.tsx の各ピッカーの useEffect が、直近20通（こちらの文も含む両側）をつないで正規表現を上から順に当てていた。
//     こちらの見積の文「初期費用さらに70,000円割引…」が初期費用の網に当たり、お客様の今の問い「最短の入居はいつが可能でしょうか？」は
//     入居日の網（入居日|入居可能|いつから|入居時期）にも入らなかった。ブレインの読み（customer_questions「最短の入居はいつか」）も見ていなかった。
//     effba46a（見積書寄り）と同じ型＝古い一語・こちらの文の字が、今のお客様の言葉に勝つ。
//
// 決め方（統括役の決め 12/10）: おすすめの元は上から順に
//   ① 開いている確認の約束（last_brain_meta.check_tag の o＝何を確かめるか・s が open/in_hand の時だけ）
//   ② ブレインの今の番の読み（customer_questions・turn_contract.asks の quote/parts/answer）
//   ③ お客様の今の番の言葉（最後のこちらの文より後の連投）
//   こちらの文（見積・物件のご紹介）は材料にしない。1つの層で候補が2つ以上に割れたら、その層ではおすすめを付けない（次の層へ進まない）。
//   どの層にも根拠が無ければおすすめは付けない（null・一番上を決め打ちしない）。
//
// 2026-12-25 作業員W1（台帳 #1664・AI 提案タブ dda1630f approved・竹内さん 12/24「お客さんが設備について聞きたいとかっていうやつとかも、
//   AIX の確認したから送るんだけど、そこでも設備についてのピッカーに、こう光ってたら押しやすいから」）。スイッチ PICKER_SUGGEST_PROMISE（段・既定 off）。
//   原因（コードの読み）: ①の約束の中身（check_tag.o＝台帳の要件名「設備」「ライフライン」「契約の条件」…）を、①〜③共通の語の網 CHECK_TOPIC_RES で読んでいた。
//     網に 設備 が無い＝約束が「設備」でもお客様が「エアコン…？」でも 設備について は光らない（ライフライン・申込状況・契約の条件・家賃の交渉・周辺の様子・入居者の条件も同じ）。
//     「退去時費用」の約束は網の 退去 と 費用 に割れて何も光らなかった（契約の条件について が正しい）。【必ず】から開くピッカー（promiseCheckPatternOf）は同じ要件名を
//     action-ledger の checkPatternForConfirmTopic（1つの表）で読む＝同じ約束で、【必ず】は 設備について を開き、おすすめは光らない、と食い違っていた。
//   on の時: ①は約束の要件名を同じ表（checkPatternForConfirmTopic）で読む（表に無い名前は今まで通り網）／網に 設備（EQUIP_ASK_RE）を足す／
//     画面から外したピッカー（AIX_PICKER_MOVE_1219 の 募集状況について）は光らせない。外した物だけが根拠の層は、おすすめを付けずに止める
//     （約束は「空き」＝物件確認した の番。下の層の語で上の層の約束を上書きしない＝割れた時と同じ考え方）。
//   off の時は今までと同じ答え（試験で固定）。画面からも読まれるので switch-stage は import しない（client-stages の会話つきの口）。
import { requestedViewingDatesFromMessages } from "./viewing-date-request";
import { checkPatternForConfirmTopic } from "./action-ledger";
import { clientStagedOnFor } from "./client-stages";
import { aixPickerMove1219On, mgmtMenuVisible } from "./aix-picker-move-1219";

export type PickerMaterial = {
  /** 開いている確認の約束の「何を確かめるか」（check_tag.o。s が open/in_hand の時だけ） */
  checkObject?: string | null;
  /** ブレインの今の番の読み（customer_questions・asks の quote/parts/answer） */
  brainTexts?: ReadonlyArray<string>;
  /** ブレインの決定の出所（greeting の rule:viewing_day_ack 等） */
  decisionSource?: string | null;
  /** 2026-12-10 作業員D（統括役の決め・二重に読まない）: ブレインの今の物件（last_brain_meta の current_property・current_properties・analyzed_msg_ts）。
   *  おすすめの決め方には使わない。AIX の対象の物件（aix-target-property.ts）が同じ1回の読みから受け取る */
  brainPick?: PickerBrainPickMeta | null;
  /** お客様の今の番の文 */
  customerTurn: string;
  /** 内覧日の読み（viewing ピッカー）に使う会話（古い順・お客様の文だけで読む） */
  messages?: ReadonlyArray<{ sender: string; text?: string | null }>;
  /** 2026-12-25 #1664: 今の会話（画面で段 yuma・pct を会話つきで読む。無ければ会話なしの段） */
  conversationId?: string | null;
};

/** 2026-12-25 #1664: おすすめを約束の要件から決める・設備の網・外したピッカーを光らせない（段・既定 off・画面とサーバーの両方で読む） */
export const PICKER_SUGGEST_PROMISE_SWITCH = "PICKER_SUGGEST_PROMISE";
export const pickerSuggestPromiseOn = (conversationId?: string | null, env?: Record<string, string | undefined>): boolean =>
  clientStagedOnFor("PICKER_SUGGEST_PROMISE", conversationId, env);

const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

// ─── 何について（管理会社・代表・オーナーに確認した） ───

export type CheckTopic =
  | "mgmt_move_in" | "mgmt_initial_cost" | "vacate_date" | "mgmt_parking" | "mgmt_pet" | "mgmt_guarantor"
  | "mgmt_availability" | "mgmt_two_person" | "mgmt_proxy"
  // 2026-12-25 #1664（PICKER_SUGGEST_PROMISE が on の時だけ出る）: 約束の要件名から（【必ず】と同じ表）と 設備 の網。どれも 管理会社に確認した の画面にある鍵
  | "mgmt_equipment" | "mgmt_lifeline" | "mgmt_occupant" | "mgmt_application_status" | "mgmt_contract_terms" | "mgmt_rent_negotiation" | "mgmt_surroundings";

/** おすすめにできる鍵（管理会社に確認した の画面の鍵だけ・試験が page.tsx の画面の鍵と突き合わせる） */
export const CHECK_TOPICS: ReadonlyArray<CheckTopic> = [
  "mgmt_move_in", "mgmt_initial_cost", "vacate_date", "mgmt_parking", "mgmt_pet", "mgmt_guarantor", "mgmt_availability", "mgmt_two_person", "mgmt_proxy",
  "mgmt_equipment", "mgmt_lifeline", "mgmt_occupant", "mgmt_application_status", "mgmt_contract_terms", "mgmt_rent_negotiation", "mgmt_surroundings",
];

/**
 * 2026-12-25 #1664: 設備の語の網（on の時だけ checkTopicsOf に足す）。台帳の要件「設備」の語（action-ledger の確認の要件の表）と
 *   お客様の言い方（温水洗浄便座・床暖房・食洗機・クーラー・エレベーター…）を1つに。
 *   「何畳」の 畳・費用の 鍵交換 は入れない（広さ・初期費用の問いを 設備 にしない）。IH は前後が英字でない時だけ（URL の中の字に当てない）。
 *   ※ 設備の網は他に4か所（aix-confirm-items・aix-gap-topics・check-result-topic・action-ledger の CUSTOMER_EQUIP_RE）＝1つにするのは別の行
 */
export const EQUIP_ASK_RE = /設備|エアコン|クーラー|冷暖房|宅配(?:ボックス|BOX|便ボックス)|コンロ|(?<![A-Za-z])IH(?![A-Za-z])|温水洗浄|洗浄便座|ウォシュレット|洗濯機|洗濯パン|室内洗濯|室内干し|インターネット|ネット(?:回線|無料|環境|使い放題)|光回線|[Ww][Ii]-?[Ff][Ii]|オートロック|モニター付|インターホン|浴室乾燥|浴乾|追い?焚|追焚|独立洗面|洗面台|床暖|食洗|食器洗|給湯|エレベータ|網戸|照明|カーテン|収納|クローゼット|表替|壁紙/;

/** 約束の要件名（台帳の 設備・入居時期・ライフライン…）→ このピッカーの鍵。【必ず】から開くピッカーと同じ表（checkPatternForConfirmTopic）。表に無い・この画面に無い物は null */
export function promiseTopicOf(object: string | null | undefined): CheckTopic | null {
  const cp = checkPatternForConfirmTopic(object);
  return cp && (CHECK_TOPICS as ReadonlyArray<string>).includes(cp) ? (cp as CheckTopic) : null;
}

/** 語の網（お客様の言葉・ブレインの読み・約束の中身に当てる。こちらの文には当てない） */
export const CHECK_TOPIC_RES: ReadonlyArray<[CheckTopic, RegExp]> = [
  // 「最短の入居はいつ」「いつ入居できますか」「入居は〜から可能」「いつから住め」「入居可能時期」「即入居」
  ["mgmt_move_in", /入居日|入居可能|入居時期|入居予定|いつから(?:入|住|入居)?|入居(?:は|が|って|を)?[^。\n？?]{0,10}(?:いつ|何日|何月|から可能|からでき|から出来|できます|出来ます|可能)|(?:いつ|何日|何月|最短)[^。\n？?]{0,10}(?:入居|住め|入れ|引っ?越|引越)|即入居|即入/],
  ["mgmt_initial_cost", /初期費用|礼金|敷金|敷礼|仲介手数料|手数料|鍵交換|消臭|保証料|日割|前家賃|総額|いくら(?:です|かかり|になり)|費用/],
  ["vacate_date", /退去予定|退去日|退去月|いつ退去|退去/],
  ["mgmt_parking", /駐車場|パーキング|駐輪|バイク置/],
  ["mgmt_pet", /ペット|飼育|犬|猫|小型犬/],
  ["mgmt_guarantor", /保証会社|保証人|審査(?:は|が|って)?[^。\n]{0,6}(?:通|厳し|甘)/],
  ["mgmt_availability", /空いて(?:ます|ますか|いますか|る)|空き(?:は|あり|ある)|募集(?:中|して|状況|終了)|まだ(?:あり|ある|空い)|埋まっ/],
  ["mgmt_two_person", /二人入居|2人入居|ふたり|同棲|カップル/],
  ["mgmt_proxy", /代理契約|親(?:名義|が契約)|名義/],
];

export function checkTopicsOf(text: string | null | undefined, o: { equip?: boolean } = {}): CheckTopic[] {
  const t = N(text);
  if (!t.trim()) return [];
  const hit = CHECK_TOPIC_RES.filter(([, re]) => re.test(t)).map(([k]) => k);
  if (o.equip && EQUIP_ASK_RE.test(t)) hit.push("mgmt_equipment"); // 2026-12-25 #1664（on の時だけ）
  // 入居日の問いの中の「即入居」等は入居日、「日割」は入居日の話の付き物（入居日だけを残す）
  if (hit.includes("mgmt_move_in") && hit.includes("mgmt_initial_cost") && !/初期費用|礼金|敷金|敷礼|仲介|手数料|いくら|総額|費用/.test(t)) return hit.filter((k) => k !== "mgmt_initial_cost");
  return hit;
}

/** 層ごとに1つに決まった時だけ返す。割れたら null（次の層へ進まない）。根拠なしは undefined（次の層へ） */
function oneOf<T>(xs: ReadonlyArray<T>): T | null | undefined {
  const u = [...new Set(xs)];
  if (u.length === 1) return u[0];
  return u.length > 1 ? null : undefined;
}

export type SuggestFrom = "check" | "brain" | "customer" | null;
export type Suggest<T> = { key: T | null; from: SuggestFrom };

/** 2026-12-25 #1664: check＝①の約束の層だけの読み方（無ければ pick）／visible＝画面に出ている鍵か（無ければ全部） */
type LayerOpts<T> = { check?: (text: string) => ReadonlyArray<T>; visible?: (k: T) => boolean };

function layered<T>(m: PickerMaterial, pick: (text: string) => ReadonlyArray<T>, opt: LayerOpts<T> = {}): Suggest<T> {
  const layers: Array<[SuggestFrom, string[], (text: string) => ReadonlyArray<T>]> = [
    ["check", [m.checkObject ?? ""], opt.check ?? pick],
    ["brain", [...(m.brainTexts ?? [])], pick],
    ["customer", [m.customerTurn], pick],
  ];
  for (const [from, texts, read] of layers) {
    const all = texts.flatMap((t) => read(t));
    const xs = opt.visible ? all.filter(opt.visible) : all;
    // 2026-12-25 #1664: 画面から外したピッカーだけが根拠の層は、おすすめを付けずに止める（下の層の語で上の層を上書きしない）
    if (all.length > 0 && xs.length === 0) return { key: null, from: null };
    const r = oneOf(xs);
    if (r === undefined) continue;
    return { key: r, from: r === null ? null : from };
  }
  return { key: null, from: null };
}

/** 管理会社に確認した →「何について確認しましたか？」
 *  2026-12-25 #1664（PICKER_SUGGEST_PROMISE が on の時）: ①は約束の要件名を【必ず】と同じ表で・網に設備・画面から外した物は光らせない。o で段を渡せる（試験・台本） */
export function suggestMgmtCheck(m: PickerMaterial, o: { on?: boolean; hideMove1219?: boolean } = {}): Suggest<CheckTopic> {
  if (!(o.on ?? pickerSuggestPromiseOn(m.conversationId))) return layered(m, (t) => checkTopicsOf(t));
  const hide = o.hideMove1219 ?? aixPickerMove1219On();
  const words = (t: string): CheckTopic[] => checkTopicsOf(t, { equip: true });
  return layered<CheckTopic>(m, words, {
    check: (t) => { const k = promiseTopicOf(t); return k ? [k] : words(t); },
    visible: (k) => mgmtMenuVisible(k, hide),
  });
}

/** 代表・オーナーに確認した: 初期費用について確認した／その他（初期費用の根拠がある時だけ initial_cost・他の話題なら other） */
export function suggestCostOrOther(m: PickerMaterial): Suggest<"initial_cost" | "other"> {
  return layered(m, (t) => checkTopicsOf(t).map((k) => (k === "mgmt_initial_cost" ? "initial_cost" as const : "other" as const)));
}

/** 確認した（条件・交渉）の親: 管理会社／代表／オーナー（約束の中身・お客様の言葉にその語がある時だけ） */
export function suggestKoshoParent(m: PickerMaterial): Suggest<"mgmt" | "daihyo" | "owner"> {
  return layered(m, (t) => {
    const s = N(t);
    const out: Array<"mgmt" | "daihyo" | "owner"> = [];
    if (/オーナー|大家/.test(s)) out.push("owner");
    if (/代表/.test(s)) out.push("daihyo");
    if (/管理会社/.test(s)) out.push("mgmt");
    return out;
  });
}

// ─── 内覧・物件・見積・申込・挨拶 ───

/** 内覧へ: 日程変更／内覧日指定あり／退去予定物件（お客様の言葉）／通常 は根拠が無ければ付けない */
export function suggestViewing(m: PickerMaterial): Suggest<"通常" | "退去予定物件" | "内覧日指定あり" | "日程変更"> {
  const t = N(m.customerTurn);
  if (/変更|ずら|別の日|日程.*変え/.test(t)) return { key: "日程変更", from: "customer" };
  const custOnly = (m.messages ?? []).map((x) => ({ sender: x.sender, text: x.text ?? "" }));
  if (custOnly.length && requestedViewingDatesFromMessages(custOnly).length > 0) return { key: "内覧日指定あり", from: "customer" };
  if (/キャンセル|予定.*合わな|都合.*悪|厳しい.*日程|日程.*厳しい/.test(t)) return { key: "日程変更", from: "customer" };
  const vac = layered(m, (s) => (/退去予定|退去日|退去後|退去月|月末退去|居住中/.test(N(s)) ? ["退去予定物件" as const] : []));
  if (vac.key) return vac;
  return { key: null, from: null };
}

/** 物件ピックアップした: 代替／条件広げ／新着（お客様の言葉・ブレインの読み） */
export function suggestPropertySend(m: PickerMaterial): Suggest<"normal" | "new_arrival" | "widen" | "alternative"> {
  return layered(m, (s) => {
    const t = N(s);
    const out: Array<"new_arrival" | "widen" | "alternative"> = [];
    if (/代替|別の物件|他の物件|他にも|ほかの(?:物件|お部屋)|空室なし|空きなし|募集終了|埋まっ/.test(t)) out.push("alternative");
    if (/条件(?:を)?広げ|エリア(?:を)?広げ|家賃.*上げ|築年数.*広げ|条件.*変更|少し広げ|範囲(?:を)?広げ/.test(t)) out.push("widen");
    if (/新着|新しく出た|新しいお部屋|新規募集|新しい物件|さっき出た/.test(t)) out.push("new_arrival");
    return out;
  });
}

/** 見積書: 複数／1件（お客様の言葉・ブレインの読みに数がある時だけ） */
export function suggestEstimate(m: PickerMaterial): Suggest<"single" | "multi"> {
  return layered(m, (s) => {
    const t = N(s);
    if (/両方|全部|それぞれ|どちらも|まとめて|[2-9]\s*(?:件|つ|部屋|物件)|二つ|三つ|①.*②/.test(t)) return ["multi" as const];
    if (/この(?:お)?部屋|こちらの(?:お)?部屋|[1一]\s*(?:件|つ)(?:だけ|の)/.test(t)) return ["single" as const];
    return [];
  });
}

/** 申込へ: 申込の意思がお客様の今の番にある時だけ format（申込フォーマット送る・実送信 30日 10/11 がこれ）。「お願いします」だけでは付けない（旧は confirm＝申込確定を勧めていた） */
export function suggestApplication(m: PickerMaterial): Suggest<"push" | "confirm" | "format"> {
  const t = N(m.customerTurn);
  if (/申込(?:み)?(?:します|したい|させて|お願い)|申し込(?:みます|みたい|ませて|みをお願い)|お申込みします|(?:ここ|こちら|この部屋|このお部屋)に?(?:決め|します)|決めました|契約したい/.test(t)) return { key: "format", from: "customer" };
  return { key: null, from: null };
}

/** 挨拶（内覧前後）: ブレインの rule:viewing_day_ack は after。お客様の今の番の内覧の後の言葉なら after */
export function suggestGreeting(m: PickerMaterial): Suggest<"before" | "after"> {
  if (m.decisionSource === "rule:viewing_day_ack") return { key: "after", from: "brain" };
  const t = N(m.customerTurn);
  // 「ありがとうございました」だけは内覧の後と限らない（物件の URL を送る前のお礼で after にした・a3cc571e 12/10）
  if (/(?:内覧|見学|内見)[^。\n]{0,10}(?:ありがとう|終わ|でき(?:まし|た)|行けて|よかった|良かった)|(?:本日|今日|先ほど)は(?:どうも)?ありがとうございました|終わりました|見てきました/.test(t)) return { key: "after", from: "customer" };
  // 「向かってます・遅れます」は before の根拠にしない（会って内覧した後に、間にお客様の文が無いまま内覧後の挨拶を送る番がある・30日で2件 after）
  return { key: null, from: null };
}

// ─── 材料: last_brain_meta から ───

type AnyObj = Record<string, unknown>;
const asObj = (v: unknown): AnyObj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as AnyObj) : null);
const asStr = (v: unknown): string => (typeof v === "string" ? v : "");

/** brainPickFromMetas に渡す形（DB の鍵のまま） */
export type PickerBrainPickMeta = { current_property: string | null; current_properties: string[]; analyzed_msg_ts: string | null };
export type PickerMetaMaterial = Pick<PickerMaterial, "checkObject" | "brainTexts" | "decisionSource" | "brainPick">;

/** last_brain_meta（DB の形）から、約束の中身とブレインの今の番の読み（と今の物件）を取り出す */
export function pickerMaterialFromMeta(meta: unknown): PickerMetaMaterial {
  const m = asObj(meta);
  if (!m) return { checkObject: null, brainTexts: [], decisionSource: null, brainPick: null };
  const ct = asObj(m.check_tag);
  const checkObject = ct && (ct.s === "open" || ct.s === "in_hand") ? asStr(ct.o) || null : null;
  const texts: string[] = [];
  for (const q of Array.isArray(m.customer_questions) ? m.customer_questions : []) if (asStr(q)) texts.push(asStr(q));
  const tc = asObj(m.turn_contract);
  for (const a of Array.isArray(tc?.asks) ? (tc!.asks as unknown[]) : []) {
    const ao = asObj(a);
    if (!ao) continue;
    for (const p of Array.isArray(ao.parts) ? (ao.parts as unknown[]) : []) { const po = asObj(p); if (po && asStr(po.part)) texts.push(asStr(po.part)); }
    if (asStr(ao.quote)) texts.push(asStr(ao.quote));
  }
  const ts = asStr(m.analyzed_msg_ts) || null;
  const brainPick: PickerBrainPickMeta | null = ts ? {
    current_property: asStr(m.current_property).trim() || null,
    current_properties: (Array.isArray(m.current_properties) ? m.current_properties : []).map(asStr).filter((x) => x.trim()).slice(0, 8),
    analyzed_msg_ts: ts,
  } : null;
  return { checkObject, brainTexts: texts, decisionSource: asStr(m.decision_source) || null, brainPick };
}
