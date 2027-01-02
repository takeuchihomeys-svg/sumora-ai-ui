// app/lib/brain-kb-situation.ts — 竹内さんの決定（設計知見 P1）を「状況」で引く（純関数・DB/LLM なし）
//
// 2026-10-23 竹内さん（原則 かなり重要）: 「原則と応用・状況に応じたデータを自分で取りに行く」。
//   優先順位の段（brain-priority-server）の P1 の取り寄せは場面の語の点で引いていて、同じ場面の別の状況の決まりを持ってきた
//   （試験 q047: 送った見積の金額の確かめ＝返信 に「初期費用→AIX 見積書」の決定が4件・q106: 申込の流れの質問＝返信 に「審査の相談→AIX 管理会社に確認した」）。
//   語の点では関係する行もしない行も同じ点だった（34問で測った）。
// 形:
//   ① 決定ごとの状況（app/lib/kb-situations.json・一度だけ Haiku で付けた＝scripts/kb-situation.ts --structure・DB には書かない）:
//      きっかけ（お客様が何を言った・聞いた）・段（ヒアリング〜申込）・もう送った／した事（前提・無い事が前提）・答えを知っているのは誰（材料＝AI が知り得る／スタッフだけ）・した事（返信・約束・AIX）
//   ② 番の状況（turnSituationOf）: お客様の連投の文 → きっかけ（決まった語の型・複数）＋台帳の事実（見積を送った・物件を送った・内覧が決まった・約束が残っている・申込の後）
//      → きっかけごとに答えを知っているのは誰（例: 見積を送った後の金額の確かめ＝材料・空き＝スタッフだけ）
//   ③ 当て方（matchKbSituations）: きっかけが重なり・前提が満たされ・知っている人が同じ・段が合う決定だけ。話題の語では当てない
// スイッチ: BRAIN_PRIORITY_KB_SITUATION=on（既定 off）。on の時は P1 の決定をこの当て方で引く（BRAIN_PRIORITY_KB_P1 の語の点より先）

import type { Env } from "@/app/lib/brain-priority";
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import { resolveReplyScene } from "@/app/lib/reply-scene"; // 2027-01-02 統括役（#2304）: 語の型に当たらない番は場面の正本に聞く（fallbackTriggerOf）
import { contextQualifiersOf } from "@/app/lib/kb-situation-context";
import { moveInLaterBeyondLine } from "@/app/lib/move-in-later-branch-110";

const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
/** BRAIN_PRIORITY_KB_SITUATION（段階で読む・既定 off・2026-12-01 作業員L が作業場所 brain-kb-situation の fb8918612 から今の main の上に作り直した・台帳 #902） */
export function priorityKbSituationOn(env: Env = envOf()): boolean { return stagedOn("BRAIN_PRIORITY_KB_SITUATION", env, STAGE_OFF); }

// ── 語彙（決定の状況・番の状況で同じ物を使う） ────────────────────────────────
/** きっかけ＝お客様が何を言った・聞いた・頼んだか */
export const TRIGGERS = {
  cost_request: "まだ見積を出していない物件の初期費用・見積を聞く・頼む",
  cost_confirm_sent: "こちらが送った見積・伝えた金額の確かめ・中身の質問（合ってますか・〜円ですか・先程の初期費用から〜）",
  discount_request: "値下げ・割引・礼金の調整・交渉・もっと安くならないか",
  payment_question: "支払い方法・カード払い・分割・振込・支払いの時期",
  availability: "空いているか・募集中か・取引できるか・まだあるか（部屋・駐車場の空き）",
  property_fact: "物件の中身・入居の条件の質問（設備・ペット・子ども・二人入居・駐車場の有無・間取り）",
  property_share: "お客様が物件（URL・画像・資料）を送ってきた",
  conditions: "希望条件の提示・変更・追加・物件を探して送ってほしい",
  interest: "送った物件が気になる・いいなと思う（まだ内覧・申込の依頼ではない）",
  viewing_request: "内覧したい・実際に見たい・見られる日はあるか",
  viewing_time: "内覧の日時を決める・指定する・その日は可能か",
  viewing_day: "決まった内覧の当日・前日の連絡（よろしく・向かっています・着きました・遅れます）",
  apply_intent: "申込・契約したい・ここに決めたい・こっちに行きたい",
  // 2026-12-24 作業員W2（#21114 KB ffd6a7c2）: 押さえの頼み・問いは申込の意思（apply_intent）と分ける（「申込したい」の決めを押さえの番に当てない・押さえの決めを申込の番に当てない）
  hold_ask: "部屋を押さえて（確保して）ほしい・押さえられるか・仮押さえできるかの頼み・問い",
  apply_process: "申込から入居までの流れ・審査の流れ・期間・必要書類の質問（一般の手続き）",
  screening_concern: "この方の審査が通るかの不安・事情（ブラック・無職・他社で落ちた・落ちたら）",
  screening_result: "審査の結果・進み具合を聞く",
  move_in_date: "入居日・いつから住めるか",
  considering: "検討します・考えます・迷っている・また連絡します",
  decline: "見送り・キャンセル・他で決めた",
  ack_thanks: "お礼・了承・よろしくお願いしますだけ",
  company_question: "会社・仲介手数料・スモラの仕組み・担当の質問",
  // 2026-12-23 作業員W1（台帳 #1461・竹内さんの決め 730c727e）: 今まで「上のどれでもない」になり、アリバイ会社の決めがどの番にも当たらなかった
  work_verification: "アリバイ会社（在籍確認の代行）・勤務先の用意を使えるか・頼めるか・紹介できるか",
  // 2027-01-02 統括役（台帳 #2304）: 試験の問題 733問のうち 148問（20%）が other だけ＝竹内さんの決めが1本も引かれなかった。時期の言い切りと、型に当たらない質問を別のきっかけにする
  move_in_state: "入居・引越しの時期を言った（〇月から入居します・〇月までに引っ越したい。問いではない）",
  question_other: "上のどれにも当たらない質問（住所・手順・言葉の意味・周辺の様子 など）",
  other: "上のどれでもない",
} as const;
export type Trigger = keyof typeof TRIGGERS;
export const TRIGGER_KEYS = Object.keys(TRIGGERS) as Trigger[];

/** 段（会話の今の駅） */
export const STAGES = ["hearing", "proposing", "viewing", "applying", "contract"] as const;
export type Stage = typeof STAGES[number];

/** もう送った・した事（決定の前提） */
export const SENT_FLAGS = {
  estimate_sent: "御見積書・初期費用の金額をもう送った",
  properties_sent: "こちらから物件をもう送った",
  viewing_booked: "内覧の日時がもう決まっている",
  promise_open: "まだ果たしていない約束（確認・交渉・探す・見積）が残っている",
  applied: "申込の後（審査中・契約の段）",
} as const;
export type SentFlag = keyof typeof SENT_FLAGS;
export const SENT_KEYS = Object.keys(SENT_FLAGS) as SentFlag[];

/**
 * 状況の条件（きっかけだけでは分からない、その決まりが当てはまる前提）。決定に付いた条件は番で全部が確かめられた時だけ当てる。
 *   番で決まった計算で確かめられない条件（出し切り・古い資料・退去予定・引用・結果が揃った）は今は「無い」として扱う＝その決定は引かない（取り違えより引かない方が安全）
 */
export const QUALIFIERS = {
  competitor: "他社・他の不動産と比べている（他社の見積・他社で審査・他社で内覧）",
  first_contact: "初回の問い合わせ・最初の挨拶の番（こちらがまだ返していない）",
  after_promise: "こちらの確認・交渉・探す・見積の約束がまだ果たされていない（約束の直後・約束の続き）",
  multi_request: "1つの発言・連投に別々の依頼が2つ以上ある",
  others_ask: "『他はないですか』『他にも候補があれば』と他の物件を求めている",
  unspecified_property: "どの物件か指していない（送った中の・物件を指さない問い）",
  estimate_only_share: "物件を持ち込んで見積だけを頼んでいる（空き・設備・内覧の問いが無い）",
  distant_or_busy: "遠方・出張・予定が詰まっていてすぐ来られない",
  family_consult: "家族・友人と相談する",
  after_screening_fail: "審査に落ちた後・否決の後",
  exhausted: "条件に合う物件を出し切った後",
  old_material: "7日以上前の資料・古い物件の情報",
  vacating: "退去予定・居住中の部屋",
  quoted: "お客様が引用（メンション）した",
  results_ready: "約束した確認の結果が手元に揃った後",
  // 2026-12-23 作業員W1（台帳 #818・R2）: 前のこちらの通で確かめる条件。番の側は TurnFacts.lastStaff から（kb-situation-context.contextQualifiersOf・BRAIN_KB_SIT_CONTEXT の時だけ）
  no_vacancy_result: "直前のこちらの通で、送った・持ち込みの部屋が募集なし（募集終了・別の間取りだけ募集中）と伝えた後",
  // 2027-01-02 統括役（台帳 #2304）: 直前のこちらの通（TurnFacts.lastStaff）とお客様の文で確かめる条件。「約束の後」だけでは一手が決まらない
  //   （試験 733問: 探す約束の後のお礼 52番のうち 38番は物件の AIX・確認の約束の後のお礼 10番のうち 7番は【物件確認した】）
  promise_search: "直前のこちらの通が、物件を探す・ピックアップしてお送りする約束",
  promise_check: "直前のこちらの通が、空き・条件を確認してご連絡する約束",
  promise_nego: "直前のこちらの通が、金額・入居日などの交渉・申請の約束",
  others_applied: "その部屋にほかの方の申込が先に入っている（1番手・2番手・お申込みが入っている）",
  sns_origin: "SNS（TikTok・インスタ・動画・投稿）を見て来た",
  movein_far: "入居の時期が今日から約110日より先",
  sent_back: "お客様が送ってきた物件が、こちらが前に送った物件と同じ（送り返し）",
  after_hours: "18時以降（管理会社の営業時間外）",
} as const;
export type Qualifier = keyof typeof QUALIFIERS;
export const QUALIFIER_KEYS = Object.keys(QUALIFIERS) as Qualifier[];

/** 答えを知っているのは誰: materials＝会話・送った物・資料・会社の事実・業界の知識（AI が知り得る）／staff＝スタッフ・管理会社だけ／any＝問わない */
export type Knower = "materials" | "staff" | "any";
/** 決定でした事: reply＝この返信で答える／promise＝確かめる・作る・探すと約束／aix＝AIX で送る／style＝書き方だけ（状況で引かない） */
export type KbAction = "reply" | "promise" | "aix" | "style";

export type KbSituation = {
  id: string;
  /** 1つの番の状況の決まりでない（書き方・仕組み・全般の原則）＝状況で引かない */
  general: boolean;
  /** 決めている事: handling＝言われた事の扱い（返信・約束・AIX・順番・誘う／閉じる）／content＝文の中身・書き方／system＝仕組み。優先順位の段は handling だけ引く */
  about: "handling" | "content" | "system";
  /** きっかけの当て方: any＝どれか1つ／all＝全部が同じ番にある時（複数の依頼の決まり等） */
  match: "any" | "all";
  /** 2027-01-02 統括役（#2304）: 手で読んで確かめた札＝きっかけが3つ以上の any でも当てる（無ければ今まで通り「全般」とみなして引かない）。LLM の札付けは付けない */
  wide?: boolean;
  /** 2027-01-02 統括役（#2304）: 物件の中身の種類（factTopicsOf の名）を手で決めた札。題の例の語で種類が狭まる決めに付ける（[]＝種類を問わない）。無ければ題から */
  topics?: string[];
  /** 2027-01-02 統括役（#2304）: 合図の語。決めが特定の言葉・話題にだけ効く時、どれか1つがお客様の文に無ければ引かない（「引越し業者は紹介していない」が全部のお礼の番に出て席を取っていた）。無ければ見ない */
  cue?: string[];
  triggers: Trigger[];
  /** 状況の条件（全部が番に有る時だけ当てる） */
  qualifiers?: Qualifier[];
  stages: Stage[];
  requires: SentFlag[];
  excludes: SentFlag[];
  knower: Knower;
  action: KbAction;
  aix: string | null;
  /** 状況の一言（記録・見出し用） */
  summary: string;
};

/** 構造化の答え（JSON）を整える（語彙の外は落とす） */
export function normalizeKbSituation(id: string, raw: unknown): KbSituation | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, keys: readonly T[]): T[] => (Array.isArray(v) ? [...new Set(v.map(String).filter((x): x is T => (keys as readonly string[]).includes(x)))] : []);
  const knower = ["materials", "staff", "any"].includes(String(o.knower)) ? (String(o.knower) as Knower) : "any";
  const action = ["reply", "promise", "aix", "style"].includes(String(o.action)) ? (String(o.action) as KbAction) : "style";
  const triggers = pick(o.triggers, TRIGGER_KEYS).filter((t) => t !== "other");
  const about = o.about === "content" || o.about === "system" ? o.about : "handling";
  return {
    id, general: o.general === true || !triggers.length, about, match: o.match === "all" && triggers.length > 1 ? "all" : "any", ...(o.wide === true ? { wide: true } : {}),
    ...(Array.isArray(o.topics) ? { topics: FACT_TOPICS.map(([k]) => k).filter((k) => (o.topics as unknown[]).map(String).includes(k)) } : {}), ...(Array.isArray(o.cue) && o.cue.length ? { cue: o.cue.map((x) => String(x).normalize("NFKC").trim()).filter((x) => x.length >= 1 && x.length <= 20).slice(0, 24) } : {}), triggers, qualifiers: pick(o.qualifiers, QUALIFIER_KEYS), stages: pick(o.stages, STAGES), requires: pick(o.requires, SENT_KEYS), excludes: pick(o.excludes, SENT_KEYS),
    knower, action, aix: o.aix == null || String(o.aix).trim() === "" || String(o.aix) === "null" ? null : String(o.aix).slice(0, 60),
    summary: String(o.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
  };
}

/**
 * 2027-01-02 統括役（台帳 #2304）: 決めをまとめ直す（古い行を退役して新しい行へ）度に札が切れていた（表の退いた 29行のうち 23行は、後継ぎの新しい行に札が無かった）。
 *   → 札の無い今の行へ、上書きされた古い行（superseded_by）の札を引き継ぐ。札を自分で持つ行はそのまま。何段でもたどる（輪になっていても止まる）。
 *   複数の古い行が1つの新しい行にまとまった時は、状況で引ける札（全般でない・扱い）を先に、その中で新しい行の札を使う。
 */
export type KbLineage = { id: string; is_current: boolean; superseded_by?: string | null; created_at?: string | null };
export function inheritSituations(sits: ReadonlyMap<string, KbSituation>, rows: ReadonlyArray<KbLineage>): Map<string, KbSituation> {
  const by = new Map(rows.map((r) => [r.id, r])), got = new Map<string, { s: KbSituation; at: string }>();
  for (const r of rows) {
    const s = sits.get(r.id);
    if (r.is_current || !s || !r.superseded_by) continue;
    let to: string | null | undefined = r.superseded_by; const seen = new Set([r.id]);
    while (to && !seen.has(to)) { seen.add(to); const n = by.get(to); if (!n || n.is_current) break; to = n.superseded_by; }
    const heir = to ? by.get(to) : undefined;
    if (!heir?.is_current || sits.has(heir.id)) continue;
    const at = String(r.created_at ?? ""), cur = got.get(heir.id), use = (x: KbSituation) => (x.general ? 0 : x.about === "handling" ? 2 : 1);
    if (!cur || use(s) > use(cur.s) || (use(s) === use(cur.s) && at > cur.at)) got.set(heir.id, { s: { ...s, id: heir.id }, at });
  }
  return new Map([...got].map(([id, v]) => [id, v.s]));
}

// ── ② 番の状況 ─────────────────────────────────────────────────────────────
export type TurnFacts = {
  /** お客様の連投の文（改行でつないだ物） */
  text: string;
  hasImage?: boolean;
  estimateSent?: boolean;
  propertiesSent?: number;
  viewingBooked?: boolean;
  promiseOpen?: boolean;
  /** 会話の段（conversations.status・checkpoint_stage）。first_reply は hearing */
  status?: string | null;
  /** 初回の番（こちらがまだ1通も返していない） */
  firstContact?: boolean;
  /** 2026-12-23 作業員W1（#818・R2）: 直前のこちらの通の文（BRAIN_KB_SIT_CONTEXT の時だけ当て方に使う・無ければ前のこちらの通の条件は確かめられない＝その決めは引かない） */
  lastStaff?: string | null;
  /** 番の時刻（無ければ今）。入居の遠さ（movein_far）の計算に使う */
  nowMs?: number;
  /** 2026-12-24 作業員W2（統括役 案2・BRAIN_KB_SIT_TURN_QUAL の時だけ入る・既定 off）: 番の側で作る条件（出し切り・退去予定・古い資料・確認の結果）。kb-sit-turn-qual.kbSitTurnQualFacts が作る。無ければ今と同じ */
  turnQualifiers?: Qualifier[];
  /** 2026-12-24 W2（案2）: 確認の結果を伝えた直後の番の、伝えた結果の種類（AIX の check_pattern）。題が種類を名指す決めの照らしに使う（kb-sit-turn-qual.refineForTurnQual） */
  turnResultKinds?: string[];
};
export type TurnSituation = {
  triggers: Trigger[];
  sent: Record<SentFlag, boolean>;
  stage: Stage | null;
  /** きっかけごとの「答えを知っているのは誰」 */
  knower: Partial<Record<Trigger, Exclude<Knower, "any">>>;
  /** 番で確かめられた状況の条件 */
  qualifiers: Qualifier[];
  /** 物件の中身の問いの種類（factTopicsOf） */
  topics?: string[];
  /** お客様の文（合図の語 cue の照らしにだけ使う・記録しない） */
  text?: string;
  /** 2026-12-24 W2（案2）: 伝えた確認の結果の種類（facts.turnResultKinds がある時だけ） */
  resultKinds?: string[];
};

const REQUEST_TRIGGERS: ReadonlySet<Trigger> = new Set<Trigger>(["cost_request", "discount_request", "payment_question", "availability", "property_fact", "property_share", "conditions", "viewing_request", "viewing_time", "apply_intent", "apply_process", "screening_result", "move_in_date", "company_question"]);
const COMPETITOR_RE = /他社|他の不動産|違う不動産|他の(?:ところ|所)|他所|よそ|別の不動産/;
// 2026-12-23 W2: 「お部屋他にあったりしませんか」（q664）の「あったり」も他の候補の問い
const OTHERS_ASK_RE = /他(?:に|は|にも)[^。？?\n]{0,12}(?:ない|あり|あっ|候補|ござい)|ほか(?:に|は)[^。？?\n]{0,12}(?:ない|あり|あっ|候補)|他の(?:物件|部屋|お部屋|候補)/;
const DISTANT_RE = /遠方|出張|遠い|忙し|予定が詰|県外|上京|仕事の都合|なかなか行け/;
const FAMILY_RE = /家族|両親|親(?:と|に)|妻|夫|旦那|主人|嫁|彼女|彼氏|友人|友達|パートナー/;
const PROMISE_SEARCH_RE = /ピックアップ(?:させ|し)て|お探し(?:させ|し)|探させて/, PROMISE_CHECK_RE = /確認(?:させて(?:頂|いただ)きます|致します|いたします|出来次第|でき次第|が取れ次第|取れ次第)/, PROMISE_NEGO_RE = /(?:交渉|申請)(?:させて(?:頂|いただ)きます|致します|いたします|してみます)/;
const OTHERS_APPLIED_RE = /(?:[1-9]|一|二|三)\s*番手|申(?:し)?込み?が[^。\n]{0,8}(?:入って|はいって)|先約/, SNS_RE = /tiktok|ティックトック|インスタ|instagram|youtube|ユーチューブ|(?:動画|投稿|リール|ストーリー)(?:を|で|の)?(?:見|拝見|物件|お部屋)/i;
const SCREEN_FAIL_RE = /審査(?:に|が)?落ち|否決|審査(?:に|が)?通りませんでした|審査(?:に|が)?通らなかった/;
const NAMED_PROPERTY_RE = /号室|https?:\/\/|[ァ-ヶー]{3,}|[0-9０-９]{3,4}\s*(?:号|室)|この(?:物件|お部屋|部屋)|こちら(?:の(?:物件|お部屋|部屋))?|ここ/;

/** 番の文・事実・きっかけ → 確かめられた状況の条件 */
export function qualifiersOf(text0: string, triggers: ReadonlyArray<Trigger>, f: Pick<TurnFacts, "promiseOpen" | "firstContact" | "lastStaff" | "nowMs"> = {}): Qualifier[] {
  const text = customerParts(String(text0 ?? "").normalize("NFKC")).join("\n");
  const out: Qualifier[] = [];
  const tr = new Set(triggers);
  if (COMPETITOR_RE.test(text)) out.push("competitor");
  if (f.firstContact) out.push("first_contact");
  if (f.promiseOpen) out.push("after_promise");
  if (triggers.filter((t) => REQUEST_TRIGGERS.has(t)).length >= 2) out.push("multi_request");
  if (OTHERS_ASK_RE.test(text)) out.push("others_ask");
  if (tr.has("cost_request") && !tr.has("property_share") && !NAMED_PROPERTY_RE.test(text)) out.push("unspecified_property");
  if (tr.has("property_share") && tr.has("cost_request") && !["availability", "property_fact", "viewing_request", "viewing_time", "conditions"].some((t) => tr.has(t as Trigger))) out.push("estimate_only_share");
  if (DISTANT_RE.test(text)) out.push("distant_or_busy");
  if (FAMILY_RE.test(text)) out.push("family_consult");
  if (SCREEN_FAIL_RE.test(text)) out.push("after_screening_fail");
  // 2027-01-02 統括役（#2304）: 直前のこちらの通の約束の種類（2つ書いてあれば両方）・ほかの方の申込・SNS
  const staff = String(f.lastStaff ?? "").normalize("NFKC");
  if (f.promiseOpen && PROMISE_SEARCH_RE.test(staff)) out.push("promise_search");
  if (f.promiseOpen && PROMISE_CHECK_RE.test(staff)) out.push("promise_check");
  if (f.promiseOpen && PROMISE_NEGO_RE.test(staff)) out.push("promise_nego");
  if (OTHERS_APPLIED_RE.test(staff) || OTHERS_APPLIED_RE.test(text)) out.push("others_applied");
  if (SNS_RE.test(text)) out.push("sns_origin");
  out.push(...contextQualifiersOf(staff)); // 募集なしを伝えた後（前のこちらの通から決まった計算で分かる）
  if ((tr.has("move_in_state") || tr.has("move_in_date") || tr.has("conditions")) && moveInLaterBeyondLine(text, f.nowMs ?? Date.now())) out.push("movein_far");
  return out;
}

/**
 * 2026-12-24 W2（統括役の頼み・BRAIN_PRIORITY_KB_SITUATION の下だけ）: 申込の後の段（applying・contract＝申込・審査・契約）で、
 *   文が物件を指さない番の画像は「物件の持ち込み」（property_share）にしない。
 *   30日の実物（判断 1,394番・画像の番 338）: 申込の後の画像の番は 235 で、画像の読みは 書類 61・unknown 67・見積 32・物件でない 10・物件 64。
 *   今は全部 property_share になり、「送った物件を送り返した→見積か内覧」（aa2c50ef）・「送った物件は物件確認した」（fd38ad9a）が
 *   在籍証明書・支払いの明細・審査の問いの番に当たっていた（場面違い 833本のうち aa2c50ef 122・fd38ad9a 72）。
 *   段だけで外すと（案A）物件の画像の番も 64 外れ、場面の合う引きを 98 失う（物件の画像の番 46）。物件を指す語がある番は残す（案A3）:
 *   場面違い 833→755・場面違いの番 476→416・場面の合う引き −37/+30（失う物件の画像の番は 30日で3つ）。
 *   申込の前の段は変えない（画像だけの番 12 は全部 物件の画像・文に手がかりの無い画像の番も 物件 10／物件でない 3・unknown 2・見積 1）。
 *   画像の読み（nonPropertyImagesOnly）は brain-core から来ないので、ここでは文と段だけで決める。
 */
const LATE_IMAGE_PROPERTY_CUE_RE = /物件|部屋|間取り|号室|マンション|ハイツ|コーポ|レジデンス|内覧|内見|見学|[0-9]+件/;
export function imageCountsAsPropertyShare(text0: string, status: string | null | undefined): boolean {
  const st = stageOfStatus(status);
  if (st !== "applying" && st !== "contract") return true;
  return LATE_IMAGE_PROPERTY_CUE_RE.test(String(text0 ?? "").normalize("NFKC"));
}

const PORTAL_RE = /https?:\/\/|suumo|homes\.co|athome|chintai\.net|物件名\s*[:：]|専有面積|賃料\s*[:：]|【物件|(?:下記|以下)(?:の)?(?:物件|お部屋|部屋)/i; // 「下記物件」は 2027-01-02 #2304（外れ 20613）
// 2026-12-23 W2: 「クリーニング代は記載がないように思えたのですが、別途かかることはありますか？」（q553）も費用の問い
const COST_RE = /初期費用|見積|総額|諸費用|費用|いくら|[0-9０-９,，]{4,}\s*円?|[0-9０-９.]+\s*万|クリーニング|清掃(?:費|代)|別途/;
const COST_ASK_RE = /初期費用|見積|いくら|総額|費用(?:は|も|を|って)/;
/** 送った見積・伝えた金額の確かめ（金額の復唱・「合ってますか」・「先程の初期費用」・「〜の費用は別ですか・プラスですか」） */
const COST_CONFIRM_RE = /(?:合って|あって)(?:ます|る|い)|[0-9０-９,，]{4,}\s*円?\s*(?:です|で|って|これ|に)|(?:先程|さっき|先ほど|頂いた|いただいた|送って(?:頂|いただ|くださ|下さ)った)[^。？?\n]{0,12}(?:初期費用|見積|費用|金額)|プラス[0-9０-９,，]*|(?:別|込み|含まれ)(?:です|ます|でしょう)?か|高くなる(?:こと|事)?は|別途(?:で)?(?:かか|必要|発生|費用|料金|請求|お支払)/;
const DISCOUNT_RE = /安く|値下げ|値引|割引|調整(?:する|して|でき)|交渉|下げ(?:られ|て)|礼金(?:を|の)?(?:なし|無し|調整|交渉)|敷金礼金(?:なし|無し)|もっと安/;
const PAYMENT_RE = /支払|払い|カード(?:払|で|決済)|クレジット|分割|振込|振り込/;
// 2026-12-23 W2: 「ハイラインっていつあきますか？？」（q554）・申込の番手の問い（「13階は何人待ちですか？」・KB ec545624）も空き・募集の問い
const AVAIL_RE = /空いて(?:ない|ます|る|い)|空き(?:は|あり|が|状況)|募集(?:中|終わ|終了|して)|まだ(?:あり|空|募集)|取引(?:でき|可能)|紹介(?:でき|可能)|代理契約|埋まっ|いつ(?:頃|ごろ|から)?(?:空|あ)(?:き|く)|(?:空|あ)き(?:ます|ません|そう)(?:か|でしょう)|何人待ち|何番手|申(?:し)?込(?:み)?(?:が|は)?(?:入って|あり(?:ます|ません)か)/;
const FACT_RE = /子(?:ども|供)|二人|ふたり|2人|同居|ペット|猫|犬|駐車場|駐輪場|バイク|設備|洗濯|エアコン|ネット|オートロック|宅配|日当たり|騒音|間取|広さ|何階|角部屋|入居(?:可|でき)|可能ですか|不可/;
const CONDITIONS_RE = /(?:物件|部屋)[^。？?\n]{0,8}(?:ない|あり|ござい)(?:です|ます)?か|探して|送って(?:貰|もら|頂|いただ|くださ|下さ)|ピックアップ|紹介して|(?:物件|部屋|お部屋)(?:は|って|とか)?(?:あり|ござい|ない)(?:ます|ません)?(?:か|かね)|良さそうな|あれば|条件|希望|エリア|家賃|[1-4１-４]\s*(?:K|DK|LDK)\b|ワンルーム/i;
/** 2027-01-02 統括役（#2304）: 設備の希望の言い切り（「ガスコンロがいいんです」が other だった）＝条件の番 */
const EQUIP_WISH_RE = /(?:コンロ|洗面台|浴室乾燥|オートロック|宅配ボックス|バストイレ別|セパレート|カウンターキッチン|駐車場|ベランダ|ペット可)[^。？?\n]{0,6}(?:が(?:いい|良い|よい|欲しい|ほしい)|は?必須)/;
const INTEREST_RE = /気になり|気になって|気になる|いいな|良いな|いい感じ|良さそう|惹かれ|魅力/;
const VIEW_REQ_RE = /内覧|内見|見学|(?:実際に|一度)?見(?:て|に)(?:決め|行き|みたい|たい)|見に行|見たい|案内(?:可能|でき|して)/;
const DATE_RE = /[0-9０-９]{1,2}\s*時|[0-9０-９]{1,2}\s*[\/／月]\s*[0-9０-９]{1,2}|[0-9０-９]{1,2}\s*日(?![本曜])|[月火水木金土日]曜|平日|週末|土日|明日|明後日|今日|本日|来週|今週|午前|午後/;
const VIEW_DAY_RE = /向かって|着きました|到着|遅れ|現地|待ち合わせ|明日よろしく|本日よろしく|今日よろしく/;
/**
 * 2026-12-23 W2（統括役の頼み・16問の other の見直し）: 内覧の時間・日の変更の頼みと、出した時間帯の承諾も内覧の日時（viewing_time）。
 *   実物 q666「14時のご案内に変更できますか？」（36bb96d9・12/05）は「案内に変更」が VIEW_REQ の「案内(可能|でき|して)」にも、日付の枝の「ですか」にも当たらず other だった。
 *   入居・契約・申込・電話の日の変更は外す（VIEW_CHANGE_NOT_RE）。
 *   承諾は「その時間（帯）・その日時で」だけ（30日の実送信の番で2回とも内覧）。「その日で・その日程で」は入居日・契約日の返事にもなり、お客様の文だけでは分けられないので入れない
 */
const VIEW_CHANGE_RE = /(?:ご)?案内(?:の(?:時間|日|日程|日時|時刻))?(?:を|に|は|って)?(?:変更|ずら|早め|遅ら|前倒|後ろ倒)|(?:時間|日程|日時|日にち|時刻|待ち合わせ)(?:を|の|は|って|も)?(?:変更|ずら|早め|遅ら|前倒|後ろ倒)|その(?:時間|時間帯|日時)で(?:お願い|大丈夫|問題|いけ|行け)/;
const VIEW_CHANGE_NOT_RE = /入居|退去|契約|申込|申し込|審査|引っ越|引越|電話|振込|支払/;
/**
 * 2026-12-23 W2: 日・月の目安＋入居・引越しの可否の問いも入居日（move_in_date）。実物 q669「こちらの物件に決めたとして、12/30に入居することは可能でしょうか？」（b37b3859・12/11）は
 *   MOVEIN_RE（入居日・入居時期・いつから・最短）に当たらず other だった。日の目安の後 6字以内に入居・引越しの語、その後 10字以内に問い・可否の語がある時だけ。
 *   言い切りは入れない（「8月に引越し予定です」・30日の実送信の番の「1月中旬くらいには入居できたら助かります」＝希望の言い切りで、問いではない）
 */
const MOVEIN_WHEN_RE = /(?:[0-9０-９]{1,2}\s*[\/／]\s*[0-9０-９]{1,2}|[0-9０-９]{1,2}\s*月(?:\s*[0-9０-９]{1,2}\s*日)?(?:上旬|中旬|下旬|頭|初め|初旬|末|中|半ば|以降|から)?|年内|年明け|今月|来月|再来月|月末|月初)[^。？?\n]{0,6}(?:入居|住み|住め|引っ越|引越)[^。？?\n]{0,10}(?:[？?]|ですか|ますか|でしょう|可能(?!なら|であれば|でしたら)|(?:でき|出来|いけ|行け)(?!たら|れば)|間に合)/;
/** 2026-12-23 W2: 他の部屋の有無の問い（q664「お部屋他にあったりしませんか？」・「他にもありますか？」）＝条件の番。部屋の語以外を挟む「他に何か必要な書類はありますか」は外す */
const MORE_ROOMS_RE = /(?:他|ほか)(?:に|にも|の)(?:も)?(?:(?:いい|良い|よい|おすすめ|オススメ|似た(?:ような)?|同じ(?:ような)?|近い|安い)?(?:物件|部屋|お部屋|ところ|所|とこ|候補))?(?:は|が|って|とか|も)?(?:あり|あっ|ない|無い|ござい)/;
/**
 * 2026-12-24 作業員W2（統括役の頼み・根本①「決めたのに届いていない」・#21114 KB ffd6a7c2）: 話し言葉の申込・押さえの頼みが other になり、状況の札に当たらなかった。
 *   30日のお客様の通（申込・押さえ・契約・決めの語 169通・130の文）で読み直した線:
 *   ・申込の頼み: 「申し込みお願いします／お願いできますでしょうか／お願いしてもよろしいでしょうか」「申し込み進めていただきたい」「すぐ申し込みしたい」
 *     「申し込みだけお願いしたい」「先に契約進めたい」「こちらにしたいのですが」を足す。
 *     入れない: 「申し込みもお願いしておりましたが、進捗は」（前の頼み）・「申し込み入ってる」（他の人）・保険・講座の申し込み・契約書の質問。
 *   ・押さえ（部屋の確保）は HOLD_RE で別に読む（下）。旧の「抑え(て|たい)」は「家賃抑えて」「初期費用25万以内には抑えたい」「（初期費用ご予算）極力抑えたいです」を
 *     申込の意思と読んでいた（30日 3文）。
 */
const APPLY_INTENT_RE = /申(?:し)?込(?:み)?(?:たい|します|ます|させ|して(?!(?:おり|い)ま)|いたし|でき)|申(?:し)?込(?:み)?(?:を|も|だけ)?(?:したい|しても|進め|お願い(?!して(?:おり|い)ま))|契約(?:したい|させ|します|いたし)|契約(?:を)?進めたい|(?:ここ|こちら|こっち|そちら|この(?:物件|お部屋|部屋))(?:に|で)(?:決め|しよう|します|お願い|したい)|決めました|行きたいです|(?:に|へ)行きたい/;
/** 申込の語でも意思でない（他の人の申込・保険・講座の申し込み・前にした申込） */
const APPLY_INTENT_NOT_RE = /申(?:し)?込(?:み)?(?:が|は)?(?:入っ|入り|中)|(?:保険|講座|電気|ガス|水道|ネット)[^。？?\n]{0,8}申(?:し)?込|申(?:し)?込(?:み)?(?:の|を)?(?:ご連絡|案内|流れ)|(?:お)?申(?:し)?込(?:み)?(?:し|いたし)ました|申(?:し)?込(?:み)?して(?:頂|いただ)きました/;
/**
 * 押さえ（部屋の確保）の頼み・問い（きっかけ hold_ask・竹内さんの決め ffd6a7c2「押さえられますか」は手続きの問い）。
 *   話し言葉: 押さえといて・押さえてもよいですか・押さえられますか・押さえることって・仮押さえ・おさえて・302号室抑えておいて
 *   費用を抑える言い方は入れない: 同じ文か（漢字の「抑え」だけ）すぐ前の2つの文に費用・家賃・予算・金額・〜万・以内がある時・願いの形（抑えたい）で部屋を指す語が無い時
 */
const HOLD_RE = /仮(?:押さえ|抑え|おさえ)|(?:押さえ|抑え|おさえ)(?:て|と[いきく]|たい|られ|れ(?:ます|る|ません)|る(?:こと|事|の)|ても|させ)|(?:お部屋|部屋|物件|号室)[^。？?\n]{0,6}(?:確保|キープ)/;
const HOLD_COST_RE = /費用|家賃|予算|コスト|金額|価格|値段|出費|安く|安い|[0-9０-９]+\s*万|以内/;
/** 押さえの頼み・問いか（前の文 prev＝すぐ前の2つの文は、漢字の「抑え」の時だけ費用の文脈を見る） */
export function holdAsk(p: string, prev = ""): boolean {
  if (!HOLD_RE.test(p) || HOLD_COST_RE.test(p)) return false;
  // 「抑えたい・押さえたい」（願いの形）だけの時は部屋を指す語がある時だけ（30日の実物「（初期費用の予算）現時点では未定です。できるだけ抑えたいと考えています」を押さえと読まない）
  if (!HOLD_RE.test(p.replace(/(?:押さえ|抑え|おさえ)たい/g, "□")) && !/部屋|号室|物件|ここ|こちら|そちら|この/.test(p)) return false;
  if (!/押さえ|おさえ/.test(p) && HOLD_COST_RE.test(prev)) return false;
  return true;
}
// 2027-01-02 統括役（#2304）: 「申込は入居希望日のどれくらい前からできますか」（KB d26c69ee）も手続きの問い
const APPLY_PROC_RE = /流れ|手続き|必要書類|書類|審査(?:など|って|の(?:流れ|期間|日数)|は(?:どの|何日|いつ))|詳細|何日|ど(?:れ|の)(?:くらい|ぐらい)(?:かかり|で|前)|何(?:週間|[ヶかカケ]月)前|期間|どうすれば|どうしたら|(?:何|なに)が必要/;
/** 2027-01-02 統括役（#2304・外れ 22221「1月からで入居しようと思います。」が other だった）: 入居・引越しの時期の言い切り（問いは move_in_date） */
const MOVEIN_STATE_RE = /(?:[0-9]{1,2}\s*月|年内|年明け|来月|再来月|今月|来年)[^。？?\n]{0,10}(?:入居|引(?:っ)?越|住み(?:たい|始め))|(?:入居|引(?:っ)?越し?)(?:時期|希望日?|予定日?|開始)?\s*[:：は]?[^。？?\n]{0,12}(?:[0-9]{1,2}\s*月|年内|年明け|来年|来月|再来月)/;
const SCREEN_CONCERN_RE = /審査(?:に)?(?:通|落ち|とお|大丈夫|不安|厳し|難し)|落ちたら|ブラック|滞納|無職|収入|自己破産|保証会社[^。？?\n]{0,10}(?:通|落)|厳しい(?:か|と)/;
// 2026-12-23 作業員W1（#1461）: アリバイ会社・在籍確認の代行・勤務先の用意の問い（two-stage の WORK_SUPPORT_ASK_RE と同じ語＋「在籍確認の代行」）。
//   「在籍確認はありますか」だけ（管理会社・保証会社に聞く審査の問い）は入れない
const WORK_VERIFY_RE = /アリバイ|在籍確認[^\n。？?]{0,4}代行|勤務先[^\n。]{0,12}(?:用意|工作|空欄)|お仕事(?:先|面)[^\n。]{0,8}(?:用意|サポート)/;
const SCREEN_RESULT_RE = /審査(?:の)?(?:結果|状況|どう|進み|まだ)|結果(?:は|って|が)/;
const MOVEIN_RE = /入居(?:日|可能日|時期)|いつから(?:住|入居)|最短|いつ(?:頃)?入居/;
/**
 * 2026-12-23 W2（統括役の頼み）: 後で返す・誰かと一緒に見る・相談するも保留（considering）。実物 q672「彼女とも一緒に見てみて、…気になるものがあれば随時連携させていただきます」（d3f3003e・12/19）・
 *   q576「後ほど確認致します」・q553「後ほどご連絡させていただきます」（b37b3859・12/03）は other だった。「相談させてください」（こちらへの相談の頼み）は入れない（誰かと・また の時だけ）。
 *   相談・話した後の言い方（30日の実送信の番の「妻と相談した結果、〇〇が1番気になります。明日は内見可能でしょうか」）は保留でないので外す
 */
const CONSIDER_RE = /検討|考え(?:ます|させ|てみ|中)|迷(?:って|い)|悩(?:んで|み)|また(?:ご)?連絡|改めて(?:ご)?連絡|決まり次第|保留|後ほど(?:ご)?(?:連絡|確認|返信|お返事|拝見|見|検討)|随時(?:ご)?(?:連絡|連携)|(?:一緒に|二人で|ふたりで|家族で)[^。？?\n]{0,8}(?:見てみ(?!た|まし)|確認(?!した|しまし|済)|相談(?!した|しまし|済)|話し(?!た|まし))|(?:家族|相方|彼女|彼氏|妻|夫|嫁|旦那|主人|親|両親|母|父|上司)(?:とも?|に)[^。？?\n]{0,8}(?:見てみ(?!た|まし)|確認(?!した|しまし|済)|相談(?!した|しまし|済)|話し(?!た|まし))|また相談|ゆっくり(?:見|確認|考え)|なければ[^。？?\n]{0,10}(?:この中|その中|どれか)[^。？?\n]{0,6}(?:決め|選)/; // 2027-01-02 統括役（#2304・KB a191a331）: 「これより良い物件が出なければこの中から決めたい」も保留
// 2026-12-23 W2: 「候補からは外れます」（q670・e2c6d9ce 12/12）・「こちらの2件はパスします」も見送り
const DECLINE_RE = /見送|キャンセル|他(?:社|で)(?:で)?決め|やめ(?:ます|てお)|辞退|今回は(?:大丈夫|結構)|無くなり|なくなり|候補(?:から|には)?(?:は)?外(?:れ|し|させ)|候補外|パス(?:します|で(?:お願い)?|させて)|やっぱり(?:もう)?(?:大丈夫|結構|いいです|いらない|不要)|(?:確認|見積(?:書|もり)?)は(?:もう)?(?:大丈夫|結構|不要)/; // 2027-01-02 統括役（#2304・KB 91fce4a6）: 頼んだ確認の取りやめ
// 2026-12-23 W2: 「はーい」（q667）・「宜しくお願いいたします」・「有難う御座います」・「こちらこそ引き続き」・「とっても助かります」も了承（絵文字・LINE の絵文字の名前は ackForm で先に外す）
const ACK_RE = /^(?:\s|[!！。、.…~〜ー😊😌🙇‍♀️🙇💦✨🙏]|ありがとう(?:ござい(?:ます|ました)|御座い(?:ます|ました))?|有(?:り)?難う(?:ござい(?:ます|ました)|御座い(?:ます|ました))?|承知(?:しました|いたしました|致しました)?|了解(?:です|しました|いたしました|致しました)?|わかりました|分かりました|かしこまりました|よろしく(?:お願い(?:します|いたします|致します|しま?す|申し上げます))?|宜しく(?:お願い(?:します|致します|いたします|申し上げます))?|お願い(?:します|いたします|致します|ます)|は[ーぁ〜~]*い|助かります|お世話になって(?:い|お)ります|こちらこそ|引き続き|今後とも|どうぞ|(?:とっても|とても|本当に|ほんとに|大変)|\[スタンプ\])+$/;
/**
 * 2026-12-23 W2（統括役の頼み・16問の other の見直し）: 了承・お礼だけかを見る前に、絵文字（肌の色・性別の印を含む）・LINE の絵文字の名前（「(Brown bow)」「(よろしく)」）・顔文字を外す。
 *   実物 q637「ありがとうございます😭」（58ae93f3・12/09）は 😭 が ACK_RE の字の組に無く other だった。30日の実送信の番で「宜しくお願いいたします(Brown bow)」「(emoji)」も同じ形
 */
export function ackForm(s: string): string {
  return String(s ?? "")
    .replace(/m\(_ _\)m|\(_ _\)/g, "")
    .replace(/\([^()\n]{1,24}\)|（[^（）\n]{1,24}）/g, "")
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u2640\u2642\u2E12]/gu, "")
    .replace(/\s+/g, "");
}
/** 了承・お礼だけの通か（ackForm の後が空＝絵文字・LINE の絵文字・スタンプだけの通も了承） */
function isAckOnly(s: string): boolean {
  const f = ackForm(s);
  return f === "" ? String(s ?? "").trim() !== "" : ACK_RE.test(f);
}
const COMPANY_RE = /仲介手数料|手数料|スモラ|御社|貴社|担当(?:者|の方)?(?:は|って)|店舗|(?:^|[^証理越し])会社(?:は|って)/; // 2027-01-02 統括役（#2304）: 保証会社・管理会社・引越し会社は「こちらの会社」ではない

const STATUS_TO_STAGE: Record<string, Stage> = {
  first_reply: "hearing", hearing: "hearing", proposing: "proposing", viewing: "viewing", viewing_scheduled: "viewing", viewed: "viewing",
  applying: "applying", applied: "applying", screening: "applying", contract: "contract", contracted: "contract", closed: "contract",
};
export function stageOfStatus(s: string | null | undefined): Stage | null { return s ? STATUS_TO_STAGE[String(s).trim().toLowerCase()] ?? null : null; }

/** 画像の読み取り（[画像] の後の資料の文字）を除いたお客様の文の区切り。画像の後は、お客様の文らしい行（です・ます・お願い・？）が来るまで資料の文字として読まない（「実際に見学したい」等の画面の文言を依頼と読まない） */
export function customerParts(text: string): string[] {
  const out: string[] = [];
  let inImage = false;
  for (const line0 of text.split(/\n+/)) {
    const line = line0.trim();
    if (!line) { inImage = false; continue; }
    if (/^\[画像\]/.test(line)) { inImage = true; continue; }
    if (inImage && !/(?:です|ます|でしょう|下さい|ください|お願い|[？?])\s*[。！!😊🙇‍♀️💦]*$/u.test(line)) continue;
    inImage = false;
    out.push(...line.split(/(?<=[。？?！!])/).map((x) => x.trim()).filter(Boolean));
  }
  return out;
}

/** 番の文 → きっかけ（複数）。決まった語の型だけ（外のサービスに会話を送らない） */
export function triggersOf(text0: string, f: Pick<TurnFacts, "hasImage" | "estimateSent" | "status"> = {}): Trigger[] {
  const text = String(text0 ?? "").normalize("NFKC").replace(/⁣/g, "").trim();
  const out = new Set<Trigger>();
  if (!text && !f.hasImage) return [];
  const imageIn = !!f.hasImage || /^\s*\[画像\]/m.test(text);
  if (PORTAL_RE.test(text) || (imageIn && imageCountsAsPropertyShare(text, f.status))) out.add("property_share");
  // 文ごと（連投・句点・？で切る）に見る＝1つの文の意思と質問を両方拾う
  const parts = customerParts(text);
  const ps = parts.length ? parts : [text];
  ps.forEach((p, pi) => {
    const costy = COST_ASK_RE.test(p) || (COST_RE.test(p) && /[？?]|ですか|ますか/.test(p));
    if (costy) {
      // 送った見積の確かめは見積を送った後だけ（送る前の「いくら」は見積の依頼）
      if (f.estimateSent && COST_CONFIRM_RE.test(p)) out.add("cost_confirm_sent");
      else if (COST_ASK_RE.test(p) && !DISCOUNT_RE.test(p)) out.add("cost_request");
      else if (f.estimateSent) out.add("cost_confirm_sent");
    }
    if (DISCOUNT_RE.test(p)) out.add("discount_request");
    if (PAYMENT_RE.test(p) && /[？?]|ですか|ますか|でしょう/.test(p)) out.add("payment_question");
    if (AVAIL_RE.test(p)) out.add("availability");
    if (FACT_RE.test(p) && /[？?]|ですか|ますか|でしょう|かね/.test(p) && !AVAIL_RE.test(p.replace(/駐車場|駐輪場/g, ""))) out.add("property_fact");
    if (SCREEN_CONCERN_RE.test(p)) out.add("screening_concern");
    else if (SCREEN_RESULT_RE.test(p)) out.add("screening_result");
    if (APPLY_INTENT_RE.test(p) && !APPLY_INTENT_NOT_RE.test(p) && !/内覧|内見|見学|見に/.test(p)) out.add("apply_intent");
    if (holdAsk(p, ps.slice(Math.max(0, pi - 2), pi).join(" "))) out.add("hold_ask");
    if (APPLY_PROC_RE.test(p) && (/審査|申込|申し込|契約|入居|手続|書類|流れ/.test(p) || out.has("apply_intent"))) out.add("apply_process");
    if (MOVEIN_RE.test(p) || MOVEIN_WHEN_RE.test(p)) out.add("move_in_date");
    else if (MOVEIN_STATE_RE.test(p) && !ASK_RE.test(p)) out.add("move_in_state");
    if (VIEW_DAY_RE.test(p)) out.add("viewing_day");
    if (VIEW_REQ_RE.test(p)) out.add(DATE_RE.test(p) ? "viewing_time" : "viewing_request");
    else if (DATE_RE.test(p) && (/お願い|可能|空いて|大丈夫|いけ|行け|ですか|でしょう|から/.test(p)) && !/入居|退去|引っ越|引越/.test(p)) out.add("viewing_time");
    if (VIEW_CHANGE_RE.test(p) && !VIEW_CHANGE_NOT_RE.test(p)) out.add("viewing_time");
    if (INTEREST_RE.test(p) && !out.has("viewing_request")) out.add("interest");
    if (CONSIDER_RE.test(p)) out.add("considering");
    if (DECLINE_RE.test(p)) out.add("decline");
    if (COMPANY_RE.test(p) && /[？?]|ですか|ますか/.test(p)) out.add("company_question");
    if (WORK_VERIFY_RE.test(p)) out.add("work_verification");
    const pc = p.replace(/(?:入居|ご)?希望日/g, ""); // 「入居希望日」は条件の「希望」でない（2027-01-02 #2304）
    if (CONDITIONS_RE.test(pc) && !costy && !WORK_VERIFY_RE.test(p) && !/^(?:よろしく|お願い)/.test(p) && (/探|送って|ピックアップ|紹介|あれば|ありますか|ございますか|ないですか|条件|希望/.test(pc))) out.add("conditions");
    else if (EQUIP_WISH_RE.test(p)) out.add("conditions");
    else if (MORE_ROOMS_RE.test(p) && /[？?]|か(?:ね)?[。！!]*$|でしょう/.test(p)) out.add("conditions");
  });
  if (!out.size) out.add(fallbackTriggerOf(text));
  else if (parts.every((p) => isAckOnly(p))) out.add("ack_thanks");
  return [...out];
}

const ASK_RE = /[？?]|ですか|ますか|でしょうか|ですかね|ますかね|かな(?:$|[。！!])|教えて/;
/**
 * 2027-01-02 統括役（台帳 #2304・竹内さん「外れてる部分をちゃんと原因見つけて…根本的な部分」）: 語の型に1つも当たらない番のきっかけ。
 *   ① 形: 分かれ道（了承だけ → お礼／他の物件の求め → 条件／設備などの語のある問い → 中身の問い／場面の正本 reply-scene が言い切れる → その場面／ほかの問い → question_other／残り → other）。1つだけ返す。
 *   ② 前提: 入口は語の型（上の loop）が全部外れた番だけ＝当たっていた番は1字も変わらない。画像の字は customerParts が外した後の文で見る。例外: 空の番は triggersOf の頭で [] のまま。
 *   ③ 入れ物: お礼・条件の語の一覧をここにもう1つ作らず、場面の正本（resolveReplyScene）に聞く。申込（apply）と質問（question）の場面は広すぎてどの決めとも結べないので、きっかけにしない。
 *   ④ 言い直し: 「確認ありがとうございます」「家賃管理費込みで5〜6万でお願いしたいです」「他はないですか？」が「どれでもない」になり、竹内さんの決めが1本も引かれていなかった。
 */
export function fallbackTriggerOf(text: string): Trigger {
  if (isAckOnly(text)) return "ack_thanks";
  if (OTHERS_ASK_RE.test(text)) return "conditions";
  const ask = ASK_RE.test(text);
  if (ask && factTopicsOf(text).length) return "property_fact";
  const scene = resolveReplyScene({ customerText: text.replace(/\([^()\n]{1,24}\)/g, "") }).scene;
  if (scene === "ack") return "ack_thanks";
  if (scene === "conditions" && !ask) return "conditions";
  if (scene === "considering") return "considering";
  if (scene === "viewing") return DATE_RE.test(text) ? "viewing_time" : "viewing_request";
  return ask ? "question_other" : "other";
}

/** きっかけごとの「答えを知っているのは誰」（話題の語でなく、答えが今ある材料に有るか） */
export function knowerOf(t: Trigger, sent: Record<SentFlag, boolean>): Exclude<Knower, "any"> | null {
  switch (t) {
    case "cost_confirm_sent": return "materials"; // こちらが送った見積・伝えた金額＝会話に有る
    case "apply_process": return "materials"; // 一般の流れ・期間・書類＝会社の事実・業界の知識
    case "company_question": return "materials";
    case "cost_request": return "staff"; // まだ作っていない見積（別の物件の見積を前に送っていても）＝スタッフ。送った見積の確かめは cost_confirm_sent
    case "availability": case "property_fact": case "discount_request": case "screening_result": return "staff";
    case "screening_concern": return "staff"; // この方の見込みは管理会社・保証会社
    case "work_verification": return "staff"; // 2026-12-23 竹内さんの決め 730c727e: 返信で答えず AIX【確認した】＝スタッフが確かめる
    case "move_in_date": return "staff";
    default: return null;
  }
}

export function turnSituationOf(f: TurnFacts): TurnSituation {
  const sent: Record<SentFlag, boolean> = {
    estimate_sent: !!f.estimateSent, properties_sent: (f.propertiesSent ?? 0) > 0, viewing_booked: !!f.viewingBooked, promise_open: !!f.promiseOpen,
    applied: (() => { const s = stageOfStatus(f.status); return s === "applying" || s === "contract"; })(),
  };
  const triggers = triggersOf(f.text, { hasImage: f.hasImage, estimateSent: f.estimateSent, status: f.status });
  const knower: TurnSituation["knower"] = {};
  for (const t of triggers) { const k = knowerOf(t, sent); if (k) knower[t] = k; }
  const q0 = qualifiersOf(f.text, triggers, f);
  // 2026-12-24 W2（案2）: 番の側の条件は入っている時だけ足す（off は facts に無い＝今と同じ配列）
  const qualifiers = f.turnQualifiers?.length ? [...new Set([...q0, ...f.turnQualifiers])] : q0;
  return { triggers, sent, stage: stageOfStatus(f.status), knower, qualifiers, text: customerParts(String(f.text ?? "").normalize("NFKC")).join("\n"), topics: factTopicsOf(customerParts(String(f.text ?? "").normalize("NFKC")).join(" ")), ...(f.turnResultKinds?.length ? { resultKinds: f.turnResultKinds } : {}) };
}

// ── ③ 当て方 ───────────────────────────────────────────────────────────────
/**
 * 物件の中身の問い（property_fact）の「何の事か」（子ども・二人入居・ペット・駐車場 等）。物件の中身の決まりは中身の種類が同じ時だけ当てる
 *   （「フリーレントは物件ごと」の決まりを「子ども不可ですか」に当てない）。決定は題から・番はお客様の文から（決まった語の表）
 */
export const FACT_TOPICS: ReadonlyArray<readonly [string, RegExp]> = [
  ["子ども", /子(?:ども|供)|お子様|小学生|中学生|赤ちゃん|年齢|入居者の条件/],
  ["二人入居", /二人|ふたり|2人|同居|ルームシェア/],
  ["代理契約", /代理契約|名義/],
  ["ペット", /ペット|猫|犬|飼育/],
  ["駐車場", /駐車場|駐輪場|バイク置き場|バイク/],
  ["フリーレント", /フリーレント/],
  ["保証会社", /保証会社|保証人/],
  ["鍵", /鍵/],
  ["設備", /洗濯|エアコン|ネット|オートロック|宅配|設備|浴室|お風呂|バス|トイレ|コンロ|収納|日当たり/],
  ["更新", /更新料|更新/],
  ["礼金敷金", /礼金|敷金/],
  ["ライフライン", /ライフライン|水道|電気(?!コンロ)|(?:都市)?ガス(?!コンロ)|プロパン/],
  ["火災保険", /火災保険|保険/],
];
export function factTopicsOf(text: string): string[] {
  const t = String(text ?? "").normalize("NFKC");
  return FACT_TOPICS.filter(([, re]) => re.test(t)).map(([k]) => k);
}

/**
 * 題から決まった計算で直す（Haiku の付けた状況の取りこぼしを、題にはっきり書いてある条件だけ足す・LLM なし）:
 *   引用・メンション → quoted（番で確かめられない＝引かない）／AIX の文（1通目・2通目・テンプレート）・締め・書き出しの決まりで扱いの語が無い → content
 */
export function refineKbSituation<T extends KbSituation>(s: T, title: string): T {
  const t = String(title ?? "");
  const q = new Set(s.qualifiers ?? []);
  if (/引用|メンション/.test(t)) q.add("quoted");
  if (/7日以上前|古い資料/.test(t)) q.add("old_material");
  if (/出し切/.test(t)) q.add("exhausted");
  if (/退去予定|居住中/.test(t)) q.add("vacating");
  const contentOnly = /[12１２]通目|テンプレート|の文(?:は|も|に)|締め|書き出し|言い方|呼び名/.test(t) && !/返信で|約束|の番は|で返す|AIX ?【[^】]+】(?:で|を選)/.test(t);
  return { ...s, qualifiers: [...q], about: contentOnly && s.about === "handling" && !s.wide ? "content" : s.about }; // wide＝手で読んだ札は題の語で中身の決めに落とさない（a7a7ae4c「刺さっていない時は誘わず新着で締める」が落ちていた）
}

/**
 * 2026-12-24 作業員W2（統括役 12/24・W1 の P1 の棚卸し）: 親の決まりを1つずつに分けた子の行（表に14行: 2845c395 の子4・79cf95c8 の子4・74618976 の子3・e2558968 の子3）は、
 *   本文の後ろに「（親 2845c395「【決定】他社との比べの返し方: …」の決まりの1つ。竹内さんの言葉と理由は親の本文）」を持つ。向きが逆の子
 *   （d2f73ddf 他社で決まった→お礼で終える／dbb39be9 他社で探す→別の物件を出す約束・12/24 退役し同じ中身の 5b05cb7d へ）が同じ親の題を運ぶので、子の本文から親の題を外す。
 *   ⚠ 今は材料に効かない: ブレインに描くのは題だけ（brain-priority.renderPulledBlock）。本文（PulledKbRow.insight）は持つだけで描かない
 *   （brain-core が読むのは数・描いた字・id 頭8字だけ）。後で本文を出す時の備え（brain-priority-server の状況の枠で使う）
 */
export const PARENT_REF_RE = /（親 [0-9a-f]{8}「[^」]*」[^）]*）/g;
export function childBodyOf(insight: string | null | undefined): string {
  return String(insight ?? "").replace(PARENT_REF_RE, "").replace(/\s+/g, " ").trim();
}

export type SituationMatch ={ id: string; score: number; on: Trigger[]; why: string };
/** 当て方の細かい設定（既定＝本番の形。比べ・テスト用に変えられる） */
export type MatchOpts = {
  /** 段で外す（既定 true。34問の比べで外す方が精度が上（外さない 30%→外す 32%・拾い率 20%→19%）） */
  stageStrict?: boolean;
  /** match=any で きっかけがこの数以上の決定は「全般」とみなして引かない（既定 3。34問: 4→3 で精度 37%→43%・拾い率 17% のまま） */
  broadAt?: number;
  /** 引かない about（既定 system・content＝仕組み・文の中身の決まり。34問で content も引くと精度 19%・外すと 32%） */
  skipAbout?: ReadonlyArray<KbSituation["about"]>;
  /** 2026-12-24 W2: 申込の意思の番を申込の段の札にも当てる（forwardStageOk）。既定 false＝旧の厳しさ。30日の判断 1,394 の当て（読むだけ）で、変わる 15番の多くが
   *  再申込の決め f30352d9（再申込の条件を札が持たない）と「こちらでお願いいたします」（内覧の日の返事）の申込の読み違いで、当たりより外れが多かった。札の直し（f30352d9 の条件）の後に比べ直す */
  forwardStage?: boolean;
  /** 2027-01-02 統括役（#2304・UNSURE_QUALIFIERS の注）: 番では確かめられない条件の決めを外さずに引く時の減点（1つごと・無ければ今まで通り外す） */
  unsurePenalty?: number;
  /** 番の側で計算した条件（BRAIN_KB_SIT_TURN_QUAL が on の番の 出し切り・退去予定・古い資料・結果）。計算して無ければ「分からない」でなく「無い」＝外す */
  sure?: ReadonlySet<Qualifier>;
  /** 2027-01-02 統括役（#2304）: 段が1つだけ違う決めを外さずに引く時の減点（無ければ今まで通り外す） */
  nearStagePenalty?: number;
};
/**
 * 2027-01-02 統括役（台帳 #2304）: 「決めを生んだ番にその決めが届くか」（試験の問題の decisions 157本）を数えると 43本（27%）だけだった。切れた所の多い順:
 *   ・番の側で作れない条件（引用した・出し切った・古い資料・退去予定・結果が揃った）を「無い」とみなして外していた（例 5cb26143「決まった内覧で見積を引用して『この4つもこんな感じで』→待ち合わせ」は、
 *     その番そのもの〔外れ 22160〕に引かれない）
 *   ・会話の段（conversations.status）は遅れて変わるのに、段が1つ違うだけで外していた
 *   → 分からない物は「無い」でなく「分からない」。外さずに点を下げ、当たりの字に「番では確かめられない前提」を書いてブレインに決めさせる（題に条件が書いてある・描く枠に「食い違えば使わず原則で」がある）。
 *   はっきり違う物（確かめられる条件が無い・段が2つ以上離れている）は今まで通り外す。
 */
export const UNSURE_QUALIFIERS: ReadonlySet<Qualifier> = new Set<Qualifier>(["exhausted", "old_material", "vacating", "quoted", "results_ready", "sent_back", "after_hours"]);
/** 段の離れ（決めの段のうち一番近い物まで・分からなければ 0） */
export function stageGap(stages: ReadonlyArray<Stage>, now: Stage | null): number {
  if (!stages.length || !now) return 0;
  const i = STAGES.indexOf(now);
  return Math.min(...stages.map((s) => Math.abs(STAGES.indexOf(s) - i)));
}
/**
 * 2026-12-24 作業員W2（統括役の頼み・#21114 KB ffd6a7c2）: 段は会話の status（conversations.status）から読むので、お客様が「申込したい・押さえて」「内覧したい」と
 *   言った番はまだ前の段（proposing・viewing）にいる。札の段（申込の決め＝applying・内覧の決め＝viewing）は、その言葉で次の段へ進む番の決まりなのに、
 *   段を厳しく見る当て方（stageStrict）で外れていた（ffd6a7c2 は stages=["applying"]・押さえの問いの番 30日 19番は全部 申込の前の段）。
 *   → 番のきっかけが次の段へ進める物で、札も同じきっかけを持ち、札の段がその先の段の時だけ通す（前の段へ戻す・別のきっかけで通すはしない）。
 *   ⚠ 既定は使わない（MatchOpts.forwardStage・下の注）。ffd6a7c2 は札の段を直した（kb-situations.json: hearing・proposing・viewing・きっかけ hold_ask）。
 *   内覧の頼み（viewing_request・viewing_time→viewing）は入れない: 34問の比べ（scripts/kb-situation.ts --eval）で、内覧の時間の変更の決め（95a09d19＝12/24 退役し時間の部分は f9df2089・f44ca5c3）が
 *   見積と内覧の複数の依頼の番（q048）の正解 a71c2481 を上位3から押し出した（精度 11%→8%）。
 */
export const FORWARD_STAGE: Partial<Record<Trigger, Stage>> = { apply_intent: "applying" };
export function forwardStageOk(s: Pick<KbSituation, "stages" | "triggers">, t: Pick<TurnSituation, "stage" | "triggers">): boolean {
  if (!t.stage) return true;
  const now = STAGES.indexOf(t.stage);
  return s.triggers.some((tr) => {
    const to = FORWARD_STAGE[tr];
    return !!to && t.triggers.includes(tr) && s.stages.includes(to) && STAGES.indexOf(to) > now;
  });
}
/** 1つの決定が番の状況に当たるか（当たらなければ null）。点＝重なったきっかけの数＋重なりの割合＋条件・前提の小さな足し */
export function matchOne(s: KbSituation & { topics?: string[] }, t: TurnSituation & { topics?: string[] }, o: MatchOpts = {}): SituationMatch | null {
  if (s.general || !s.triggers.length) return null;
  if ((o.skipAbout ?? ["system", "content"]).includes(s.about ?? (s.action === "style" ? "content" : "handling"))) return null;
  // きっかけを多く並べた決定（match=any）は特定の状況の決まりでない＝全般（原則の層が受け持つ）
  if (s.match !== "all" && !s.wide && s.triggers.length >= (o.broadAt ?? 3)) return null; // wide＝手で読んで確かめた札（#2304）
  // 前提: 決定が要る「もう送った事」が全部あり、「無い事が前提」の物が1つも無い
  if (s.requires.some((f) => !t.sent[f])) return null;
  if (s.excludes.some((f) => t.sent[f])) return null;
  // 合図の語: 特定の話題の決めは、その語がお客様の文にある時だけ
  const cue = s.cue?.length ? s.cue.filter((w) => (t.text ?? "").includes(w)) : null;
  if (cue && !cue.length) return null;
  // 状況の条件: 決定に付いた条件が全部この番に有る時だけ（例「他社と比べている」「物件を出し切った後」）
  const lacking = (s.qualifiers ?? []).filter((q) => !(t.qualifiers ?? []).includes(q));
  if (lacking.some((q) => o.unsurePenalty == null || !UNSURE_QUALIFIERS.has(q) || o.sure?.has(q))) return null;
  const stageOk = !s.stages.length || !t.stage || s.stages.includes(t.stage) || ((o.forwardStage ?? false) && forwardStageOk(s, t));
  if ((o.stageStrict ?? true) && !stageOk && !(o.nearStagePenalty != null && stageGap(s.stages, t.stage) <= 1)) return null;
  const on: Trigger[] = [];
  for (const tr of s.triggers) {
    if (!t.triggers.includes(tr)) continue;
    // 答えを知っている人: 決定が「材料／スタッフ」を決めていて、番のそのきっかけの知っている人が分かる時は同じ時だけ
    const k = t.knower[tr];
    if (s.knower !== "any" && k && k !== s.knower) continue;
    // 物件の中身の問いは中身の種類が同じ時だけ（決定が種類を書いている時）
    if (tr === "property_fact" && s.topics?.length && t.topics && !s.topics.some((x) => t.topics!.includes(x))) continue;
    on.push(tr);
  }
  if (!on.length) return null;
  if (s.match === "all" && on.length < s.triggers.length) return null;
  // 番のきっかけのうち決定が触れない物が多い＝別の状況の決まりの見込み（例: 番は「金額の確かめ＋内覧の日時」・決定は「見積の依頼」）。重なりの割合で並べる
  const cover = on.length / Math.max(1, t.triggers.filter((x) => x !== "ack_thanks" || t.triggers.length === 1).length);
  // 決定の側の重なりの割合（決定のきっかけの多くが当たった＝状況が近い）
  const own = on.length / s.triggers.length;
  const qs = (s.qualifiers ?? []).filter((q) => !lacking.includes(q));
  const score = -(o.unsurePenalty ?? 0) * lacking.length - (stageOk ? 0 : o.nearStagePenalty ?? 0) + on.length + cover + own + 0.3 * qs.length + 0.1 * s.requires.length + (stageOk && s.stages.length ? 0.2 : 0) + (s.about === "handling" ? 0.2 : 0) + (cue ? 0.6 : 0);
  return { id: s.id, score, on, why: `${on.join("+")}${cue ? `・合図「${cue.slice(0, 2).join("・")}」` : ""}${qs.length ? `・${qs.join("+")}` : ""}${s.requires.length ? `・前提 ${s.requires.join("+")}` : ""}${lacking.length ? `・番では確かめられない前提 ${lacking.map((q) => QUALIFIERS[q].slice(0, 24)).join("／")}` : ""}` };
}

/** 決定の状況の一覧 → 番の状況に当たる物を点の順に上位 k（同点は新しい行＝並びの順を保つため渡された順） */
export function matchKbSituations(sits: ReadonlyArray<KbSituation & { topics?: string[] }>, t: TurnSituation, k = 3, o: MatchOpts = {}): SituationMatch[] {
  const out: SituationMatch[] = [];
  sits.forEach((s) => { const m = matchOne(s, t, o); if (m) out.push(m); });
  return out.map((m, i) => ({ m, i })).sort((a, b) => b.m.score - a.m.score || b.i - a.i).slice(0, k).map((x) => x.m);
}
