// app/lib/mindset-fresh-read.ts — お客様の気持ちを「今の一通とこちらの直前の送信」から読み直し、前の番から持ち越すのは「開いている約束」と「口にした不安」だけにする（純関数・DB/LLM なし）
//
// 作業員21・2026-11-12（竹内さん「潜在の不安・信頼が弱い」の②読み違い・統括役の依頼）。
// 読み違いの中身（台帳 mindset-carryover-ack・気持ちの一致 33/100・お礼・了承の番を「安くしたい」「審査の不安」と読む 26番）:
//   ブレインの毎回の材料「気持ちの流れ」（customer-mood-flow.buildMoodFlowNote）が「前回までの気持ち（ブレインの判断・古い→新しい）」を並べる。
//   作業員14 の直し（11/11・TURN_READ=on の時だけ・お礼・了承だけの一通だけ）は残る穴が3つある:
//     ①既定の TURN_READ=log では効かない ②お礼・了承だけ以外（短い確認・普通の質問）の番でも前回の気持ちを並べる
//     ③返信側（customerMemoReplyNoteFor）の注記には ackOnly が渡っていない。
//   竹内さんの番100: 普通の依頼の番を別の気持ちと読んだ41のうち26が前の判断と同じ状態・お礼了承の番26のうち19。
// 直し（3つ・既定 off）:
//   ①今の一通とこちらの直前の送信（誘導・約束）だけで読み直す。前回の気持ち（emotion の並び）は材料から外す
//   ②お礼・了承の番は了承の型（何への了承かはこちらの直前の送信で決める＝check-order.ts の T5 と同じ線）
//   ③持ち越すのは「開いている約束」（こちらが約束して果たしていない物）と「口にした不安」（お客様が自分の言葉で言って、まだ答えていない物）だけ
// 不安の種類を細かくする（作業員17 の brain-vocab.ts の主題の2段・customer-mindset の ANXIETY_TARGETS と MOOD_OBJECTS・情報の種類 K1〜K16 に合わせる）:
//   不安の対象（target）× 細目（detail）× 主題（topic・property|money_procedure）× 答えに要る情報の種類（K 番号）。
//   例: 「審査は何日かかりますか」は審査の不安ではなく手続きの質問（K8 会社の事実＝返信）／「審査が通るか心配」は審査の不安（細目＝職業・収入 等・K2 に確認が要る見込み）。
// 置き方（道を引っぱらない）: ここは読み直しの材料の書き方（事実）だけ。返信か AIX か・押すか待つかは書かない。判断はブレイン。
// スイッチ: MINDSET_FRESH_READ（既定 off＝customer-memo-server の注記は1文字も変わらない・on の時だけ気持ちの流れの注記をこの読み直しに替える）。
import { isAckOnlyTurn, isStampOnlyTurn } from "./ack-topic-scope";
import { ANXIETY_TARGETS, customerOwnText, type AnxietyTarget } from "./customer-mindset";
import { leadCandidatesOf, lastStaffBurst, type LeadKind, type LeadMsg } from "./turn-read";
import { buildMoodFlowNote, type MoodFlow } from "./customer-mood-flow";

type Env = Record<string, string | undefined>;
export function mindsetFreshReadEnabled(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-01 作業員A（棚卸しで作り直し）: 段階の名簿で読む。画面からも読まれ得るので switch-stage を import せず globalThis.__switchStagedOn の口（口が無い所は env の =on だけ）
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("MINDSET_FRESH_READ", env, { kind: "off" }) : String(env.MINDSET_FRESH_READ ?? "").trim().toLowerCase() === "on";
}

/** 作業員17 の brain-vocab.ts の主題（TOPICS）と同じ key（テストで brain-vocab.ts があれば突き合わせる）。group は物件の性質／お金・手続き・事情 */
export const FINE_TOPICS = {
  floor: "property", age: "property", walk: "property", size: "property", sun: "property", equip: "property", noise: "property",
  cost: "money_procedure", screening: "money_procedure", pet_parking: "money_procedure", timing: "money_procedure", household: "money_procedure",
} as const;
export type FineTopic = keyof typeof FINE_TOPICS;

/** customer-mindset / turn-read の MOOD_OBJECTS（審査の不安・先に取られる不安）の細目と同じ名前 */
export const SCREENING_DETAILS = ["職業・収入", "勤続・転職", "保証人・保証会社", "過去の滞納・信用", "年齢・その他"] as const;
export const TAKEN_DETAILS = ["人気の物件", "入居日が先", "迷っている間"] as const;

export type FineAnxiety = {
  target: AnxietyTarget;
  /** 細目（MOOD_OBJECTS の object と同じ名前・無ければ null） */
  detail: string | null;
  /** brain-vocab の主題 key（無ければ null） */
  topic: FineTopic | null;
  direction: "前向き" | "後ろ向き";
  /** 答えに要る情報の種類（K 番号・情報の種類の表）。K2 等＝スタッフだけが知る／K8・K9＝手元の材料で答えられる */
  infoKind: string | null;
  /** 質問の形か（「審査は何日かかりますか」＝手続きの質問）。心配の形か（「通るか心配」）か */
  form: "質問" | "心配";
  quote: string;
};

const WORRY = "(?:心配|不安|大丈夫(?:でしょうか|ですか|かな)|通(?:る|り)(?:か|ますか|でしょうか)|落ち(?:る|ない)|厳しい|難しい|怖|ドキドキ|気になって)";
type Rule = { re: RegExp; target: AnxietyTarget; detail?: string; topic?: FineTopic; direction: FineAnxiety["direction"]; infoKind: string | null; form?: "質問" | "心配" };
const RULES: ReadonlyArray<Rule> = [
  // 手続きの質問（審査の期間・流れ・必要書類）＝心配ではなく会社の事実（K8）
  { re: /審査[^。\n]{0,10}(?:何日|どのくらい|どれくらい|どの位|期間|いつ頃|流れ)|必要書類|入居まで[^。\n]{0,8}(?:期間|何日|どのくらい|流れ)|申込[^。\n]{0,6}から[^。\n]{0,8}(?:入居|審査)/, target: "手続き", topic: "screening", direction: "前向き", infoKind: "K8", form: "質問" },
  // 審査の不安（細目つき・見込みの確認はスタッフ側の確認が要る K2）
  { re: new RegExp(`(?:無職|フリーランス|個人事業|パート|アルバイト|バイト|派遣|収入|年収|職業|夜職|水商売)[^。\\n]{0,14}${WORRY}|${WORRY}[^。\\n]{0,10}(?:収入|職業|年収|無職)|(?:収入|職業|年収)[^。\\n]{0,10}審査`), target: "審査", detail: "職業・収入", topic: "screening", direction: "前向き", infoKind: "K2" },
  { re: new RegExp(`(?:転職|入社|勤続|試用期間|就職)[^。\\n]{0,14}(?:審査|${WORRY})|審査[^。\\n]{0,10}(?:転職|勤続|試用期間)`), target: "審査", detail: "勤続・転職", topic: "screening", direction: "前向き", infoKind: "K2" },
  { re: new RegExp(`(?:保証人|連帯保証|保証会社|緊急連絡先)[^。\\n]{0,14}(?:いない|居ない|立てられ|頼め|なし|無い|${WORRY})`), target: "審査", detail: "保証人・保証会社", topic: "screening", direction: "前向き", infoKind: "K8" },
  { re: new RegExp(`(?:滞納|ブラック|延滞|債務|信用情報|過去に|名義)[^。\\n]{0,14}(?:審査|${WORRY}|あり|ある)|審査[^。\\n]{0,10}(?:滞納|ブラック|名義)`), target: "審査", detail: "過去の滞納・信用", topic: "screening", direction: "前向き", infoKind: "K2" },
  { re: new RegExp(`(?:年齢|高齢|[5-9]0代|外国籍|国籍|在留)[^。\\n]{0,14}(?:審査|${WORRY}|大丈夫)`), target: "審査", detail: "年齢・その他", topic: "screening", direction: "前向き", infoKind: "K2" },
  { re: new RegExp(`審査[^。\\n]{0,12}${WORRY}|${WORRY}[^。\\n]{0,10}審査|審査(?:が|に|は)?[^。\\n]{0,6}通(?:る|り)`), target: "審査", detail: "年齢・その他", topic: "screening", direction: "前向き", infoKind: "K2" },
  // 先に取られる不安（前向き）
  { re: /(?:他の?方|他の人|先に)[^。\n]{0,10}(?:申込|申し込|入って|取られ|埋まっ)|埋まっ[^。\n]{0,6}(?:しまう|ちゃう|ない|たら)|早い者勝ち|人気(?:の)?物件/, target: "先に取られる", detail: "人気の物件", direction: "前向き", infoKind: "K1" },
  { re: /(?:入居(?:日|時期)|引っ越し|引越し|退去)[^。\n]{0,14}(?:間に合|待っ|先|遅)[^。\n]{0,8}(?:埋まっ|取られ|申込|入って)|(?:埋まっ|取られ)[^。\n]{0,12}(?:入居日|時期)/, target: "先に取られる", detail: "入居日が先", direction: "前向き", infoKind: "K9" },
  { re: /(?:迷っている間|考えている間|検討している間|悩んでる間|待っている間)[^。\n]{0,10}(?:埋まっ|取られ|なくなっ|無くなっ)/, target: "先に取られる", detail: "迷っている間", direction: "前向き", infoKind: "K1" },
  // 費用
  { re: new RegExp(`(?:初期費用|総額|費用|予算|金額)[^。\\n]{0,12}(?:${WORRY}|高|払えな|足りな|ギリギリ|抑えたい|抑えられ)`), target: "費用", topic: "cost", direction: "後ろ向き", infoKind: "K5" },
  // 物件の中身（主題の property 側）
  { re: new RegExp(`(?:[0-9一二三四五六七八九]階|低層|高層|1階|２階)[^。\\n]{0,10}(?:${WORRY}|虫|防犯|音)`), target: "物件の中身", topic: "floor", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:築|築年|古さ|古い)[^。\\n]{0,10}(?:${WORRY}|気に)`), target: "物件の中身", topic: "age", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:狭|広さ|間取り|収納)[^。\\n]{0,10}(?:${WORRY}|気に)`), target: "物件の中身", topic: "size", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:日当たり|日あたり|陽当たり|南向き|北向き)[^。\\n]{0,10}(?:${WORRY}|気に)`), target: "物件の中身", topic: "sun", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:設備|エアコン|洗濯機|バス|トイレ|キッチン|ネット|Wi-?Fi)[^。\\n]{0,10}(?:${WORRY}|気に|ある(?:か|でしょうか))`), target: "物件の中身", topic: "equip", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:騒音|治安|防犯|音|虫)[^。\\n]{0,10}(?:${WORRY}|気に)`), target: "立地・治安", topic: "noise", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:駅|徒歩|距離|通勤|立地|周辺)[^。\\n]{0,10}(?:${WORRY}|気に|遠)`), target: "立地・治安", topic: "walk", direction: "後ろ向き", infoKind: "K9" },
  { re: new RegExp(`(?:ペット|犬|猫|駐車場|駐輪場|バイク|楽器)[^。\\n]{0,10}(?:${WORRY}|大丈夫|可能|いい(?:です)?か|できます)`), target: "物件の中身", topic: "pet_parking", direction: "後ろ向き", infoKind: "K2" },
  { re: new RegExp(`(?:家族|2人|二人|同居|子供|子ども|お子)[^。\\n]{0,10}(?:${WORRY}|入居|住め|大丈夫)`), target: "その他", topic: "household", direction: "後ろ向き", infoKind: "K2" },
  { re: new RegExp(`(?:入居日|入居時期|引っ越し|引越し|いつから|間に合)[^。\\n]{0,12}(?:${WORRY}|間に合|遅|いつ)`), target: "日程", topic: "timing", direction: "後ろ向き", infoKind: "K9" },
];

/** お客様が自分の言葉で言った不安を、細かい型で読む（決まった言い方だけ・読めなければ空。判断はブレイン） */
export function readAnxietyFine(text: string | null | undefined): FineAnxiety[] {
  const t = customerOwnText(text).normalize("NFKC");
  if (!t.trim()) return [];
  const out: FineAnxiety[] = [];
  for (const r of RULES) {
    const m = t.match(r.re);
    if (!m) continue;
    // 同じ対象×細目は1つに（先に当たった物＝より細かい規則が上）
    if (out.some((o) => o.target === r.target && (o.detail ?? "") === (r.detail ?? "") && o.topic === (r.topic ?? null))) continue;
    if (out.some((o) => o.target === "審査" && r.target === "審査")) continue; // 審査の不安は細目の1つだけ
    out.push({ target: r.target, detail: r.detail ?? null, topic: r.topic ?? null, direction: r.direction, infoKind: r.infoKind, form: r.form ?? "心配", quote: Array.from(m[0]).slice(0, 30).join("") });
  }
  return out;
}

/** お礼・了承の番（文字のお礼・了承だけ、またはスタンプだけ） */
export function isAckLikeTurn(text: string | null | undefined): boolean { return isAckOnlyTurn(text) || isStampOnlyTurn(text); }

/** 開いている約束（こちらが約束・誘導して、まだ果たしていない/答えをもらっていない物）の種類。直前の送信の束から見る */
const OPEN_PROMISE_KINDS: ReadonlySet<LeadKind> = new Set<LeadKind>(["確認の約束", "新着の約束", "見積", "物件を送ってもらう"]);
export type OpenLead = { kind: LeadKind; quote: string; promise: boolean };
export function leadsOfPrevBurst(msgs: ReadonlyArray<LeadMsg>): OpenLead[] {
  const burst = lastStaffBurst(msgs);
  const out: OpenLead[] = [];
  for (const m of [...burst].reverse()) for (const c of leadCandidatesOf(m.text)) if (!out.some((x) => x.kind === c.kind)) out.push({ kind: c.kind, quote: c.quote, promise: OPEN_PROMISE_KINDS.has(c.kind) });
  return out.slice(0, 3);
}

/** 不安に対して、こちらがもう答えたか（答え済みなら持ち越さない）。対象ごとの語 */
const ANSWERED: Record<string, RegExp> = {
  審査: /審査|保証会社|通りやす|全力でサポート|大丈夫です|ご安心/,
  手続き: /審査|流れ|期間|必要書類|日程/,
  "先に取られる": /お申込|申込|抑え|押さえ|確認(?:させて|致し)|募集状況/,
  費用: /見積|初期費用|割引|還元|仲介手数料/,
  物件の中身: /ございます|ありません|可能|不可|確認(?:させて|致し)|資料/,
  "立地・治安": /周辺|駅|治安|内覧|ご案内/,
  日程: /入居|日程|お日にち|可能/,
  その他: /大丈夫|可能|確認(?:させて|致し)/,
};
export type FreshMsg = { sender: string; text: string | null | undefined; createdAt?: string; isAix?: boolean | null };
/** 口にした不安のうち、まだ答えていない物（直近3つのお客様の束まで遡る・古い順に新しいほど優先）。今の一通の不安は常に含む */
export function openSpokenAnxieties(msgs: ReadonlyArray<FreshMsg>): FineAnxiety[] {
  // 束に分ける
  const turns: Array<{ cust: string; staffAfter: string }> = [];
  for (const m of msgs) {
    if (m.sender === "customer") {
      if (!turns.length || turns[turns.length - 1].staffAfter !== "") turns.push({ cust: String(m.text ?? ""), staffAfter: "" });
      else turns[turns.length - 1].cust += "\n" + String(m.text ?? "");
    } else if (turns.length) turns[turns.length - 1].staffAfter += "\n" + String(m.text ?? "");
  }
  const out: FineAnxiety[] = [];
  for (const [i, tr] of turns.slice(-3).entries()) {
    const isNow = i === turns.slice(-3).length - 1 && tr.staffAfter === "";
    for (const a of readAnxietyFine(tr.cust)) {
      if (!isNow && tr.staffAfter && (ANSWERED[a.target] ?? ANSWERED["その他"]).test(tr.staffAfter)) continue; // もう答えた
      if (!out.some((o) => o.target === a.target && o.detail === a.detail && o.topic === a.topic)) out.push(a);
    }
  }
  return out.slice(0, 3);
}

const fineText = (a: FineAnxiety) => `${a.target}${a.detail ? `／${a.detail}` : ""}${a.topic ? `（主題 ${a.topic}・${FINE_TOPICS[a.topic] === "property" ? "物件の性質" : "お金・手続き・事情"}）` : ""}・${a.direction}・${a.form}「${a.quote}」${a.infoKind ? `［答えに要る情報 ${a.infoKind}］` : ""}`;

/**
 * 気持ちの流れの注記を、読み直しの注記に替える（TURN_READ に関係なく・MINDSET_FRESH_READ=on の時だけ呼ぶ）。
 *   前回までの気持ち（emotion の並び）は渡さない。持ち越すのは「開いている約束」と「口にした不安」だけ。
 */
export function buildFreshMoodNote(i: { flow: MoodFlow | null; msgs: ReadonlyArray<FreshMsg>; lastCustomerTurn: string }): string {
  const leads = leadsOfPrevBurst(i.msgs as ReadonlyArray<LeadMsg>);
  const open = leads.filter((l) => l.promise);
  const anx = openSpokenAnxieties(i.msgs);
  const head = "\n【気持ちの読み直し（今の一通とこちらの直前の送信から・前回までの気持ちは引き継がない）】";
  if (isAckLikeTurn(i.lastCustomerTurn)) {
    const lines = [
      "- 今回の一通は、こちらの直前の送信・約束へのお礼・了承だけ。何への了承かは、こちらの直前の送信で決める" + (leads.length ? `（直前の送信の誘導の候補: ${leads.map((l) => `${l.kind}「${l.quote}」`).join("／")}）` : ""),
      "- mindset は 普通の依頼（了承・お礼）。前回の気持ち（刺さっている・安くしたい・審査の不安 等）は持ち越さない。新しい気持ちの言葉がある時だけ別の状態にする",
    ];
    if (open.length) lines.push(`- 開いている約束（こちらが約束して、まだ果たしていない物）: ${open.map((l) => `${l.kind}「${l.quote}」`).join("／")}`);
    if (anx.length) lines.push(`- 口にした不安でまだ答えていない物: ${anx.map(fineText).join("／")}`);
    return `${head}\n${lines.join("\n")}\n`;
  }
  const lines: string[] = ["- 気持ちは、今の一通の言葉と、こちらの直前の送信への反応から読み直す。前回の判断（emotion の並び）は材料にしない"];
  if (anx.length) lines.push(`- 口にした不安（まだ答えていない物）: ${anx.map(fineText).join("／")}`);
  else lines.push("- 口にした不安: 今の一通・直近の束には無い（審査の不安・先に取られる不安は、お客様の言葉に無ければ読まない）");
  if (open.length) lines.push(`- 開いている約束: ${open.map((l) => `${l.kind}「${l.quote}」`).join("／")}`);
  // 決まった計算の変化・言葉・反応（前回までの気持ちの行だけ除く）
  const flow = buildMoodFlowNote(i.flow, { prevEmotions: [] }).trim();
  const keep = flow ? flow.split("\n").filter((l) => l.startsWith("- ")).join("\n") : "";
  return `${head}\n${lines.join("\n")}${keep ? "\n" + keep : ""}\n`;
}

export { ANXIETY_TARGETS };
