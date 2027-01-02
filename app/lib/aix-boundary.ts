// app/lib/aix-boundary.ts — AIX の隣どうしの境目（台帳 #688・竹内さん「ここ大切に」・決まった表・LLM なし）
// 2026-11-26 作業員A（統括役の頼み）: AIX の種類ごとの辞書（aix-catalog の when／lines）に、今日までに分かった「隣の AIX・返信との境目」を足す。
//   境目の出所（どれも竹内さん本人の番か竹内さんの決め）:
//     #744 割れる番の分かれ目: 直前のこちらの文が確認の約束 × お客様がお礼だけ → 物件確認した（AIX 13/14）／お客様が別の問い → 返信が先
//     竹内さんの決め 11/25（確認の約束の後 4つ）・11/26（探す約束の後のお礼: 送れる候補の有無）
//     q059・q069（Claude の確かめ）: 一般的な流れ・広告の仕組みの説明は返信で答える（物件確認した ではない）
//   ブレインには材料の1行で渡す（答えの規則ではない・判断は上書きしない）。MATERIAL_PRIORITY の控えの行（キー aix_boundary）に乗せる。
//   スイッチ AIX_BOUNDARY_LINE: 既定 off（材料に入れない）／on
// 【退役 12/16 #1366】材料の1行としては on にしない（統括役の決め）: 確認の4行＝BRAIN_CHECK_PROMISE_FLOW・ピックアップ＝BRAIN_PICKUP_PROMISE_FLOW／ACK_PICKUP_SEARCH_NOW・見積⇄確認＝ESTIMATE_CHECK_FIRST＋AIX_CATALOG_BOUNDARY_NOTES に置き換わり、旧3行は今の決めと逆か古い・general_explain は問いの番の全部に付く。表 AIX_BOUNDARIES は AIX_DICT_CARD と監査の元として残す。
import { FORM_LABEL_RE, TEMPLATE_ECHO_RE } from "./reply-context"; // 2026-12-13 作業員W1（PREVAIX_ESTIMATE_NARROW）
export function aixBoundaryLineOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-01 作業員A（統括役の決め）: 段階の名簿で読む（本番で pct を入れられる）。画面からも読まれ得るので switch-stage を import せず、サーバーで置かれる
  //   globalThis.__switchStagedOn の口を使う（company-facts と同じ）。口が無い所は今までと同じ env の =on だけ（既定 off）
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("AIX_BOUNDARY_LINE", env, { kind: "off" }) : (env.AIX_BOUNDARY_LINE ?? "").trim().toLowerCase() === "on";
}
export type Boundary = { id: string; aix: string; vs: string; when: string; take: string; source: string };
/** 2026-12-02 作業員A（夜の読み night-a-1201 の audit-aix-pair-boundary・統括役の頼み）: 見積書送る⇄物件確認した の境目を直前の AIX で分ける3行を渡すか。
 *   AIX_BOUNDARY_PREVAIX（既定 off・段階の口）。AIX_BOUNDARY_LINE の中で読む（そちらが off なら渡らない） */
export function aixBoundaryPrevAixOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("AIX_BOUNDARY_PREVAIX", env, { kind: "off" }) : (env.AIX_BOUNDARY_PREVAIX ?? "").trim().toLowerCase() === "on";
}
/** 2026-12-13 作業員W1（統括役の頼み・R2 の 12/12 の見直しの案）: 旧3行（estimate_vs_check_prev_none・estimate_vs_check_prev_check・pickup_ack_not_ready）を
 *   今の決まり（a092eb66・1f03674d・d9dbb756・9de893ed・44fd05d5・0f475703・a685c629）に合わせた V2 の3行に替えるか。PREVAIX_BOUNDARY_V2（既定 off・段階の口）。
 *   off の時は旧3行のまま（今と同じ）。brain-core は触らない（boundariesFor の中で読む） */
export function prevAixBoundaryV2On(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("PREVAIX_BOUNDARY_V2", env, { kind: "off" }) : (env.PREVAIX_BOUNDARY_V2 ?? "").trim().toLowerCase() === "on";
}
/** 今の番より前の一番新しい AIX の種類（無ければ "なし"）。audit-branch-wide の prevAix と同じ読み（送った AIX の一番新しい物） */
export function prevAixOf(rows: ReadonlyArray<{ aix_type?: string | null; created_at?: string | null }>, beforeMs: number): string {
  let best: { t: string; ms: number } | null = null;
  for (const r of rows) { const ms = Date.parse(String(r.created_at ?? "")); if (!r.aix_type || !Number.isFinite(ms) || ms > beforeMs) continue; if (!best || ms > best.ms) best = { t: r.aix_type, ms }; }
  return best?.t ?? "なし";
}
/**
 * 2026-12-13 作業員W1（統括役の頼み・PREVAIX_ESTIMATE_NARROW・既定 off）: 見積の番の語の読みを狭める。
 *   30日で見積の2行（v2_origin 49・v2_promise 28）が当たった77番のスタッフの返信を目で読むと、語で当たった番の多くは見積の依頼ではなかった:
 *     ・条件フォームの項目名「⑦【初期費用の限度額】⇒」（語「初期費用」で当たる・スタッフは最初の挨拶＋探す約束の返信）
 *     ・物件探しの条件としての初期費用（「初期費用ゼロの物件ありますか」「初期費用を安く済ませたくて」「初期費用50000円くらいの物件」→スタッフは探す約束）
 *   この2つだけを語の読みの前に剥がす（reply-context の FORM_LABEL_RE と同じ項目名・TEMPLATE_ECHO_RE＝貼り返したフォームの雛形）。
 *   残す物: 「この物件の初期費用教えて」「お見積もりどうなりますか」「ここはいくらくらい」＝竹内さん 12/12 b7836765「送った物件の初期費用はいくら？は基本は見積書」の番。
 *   見積の約束がまだ（estimatePromisedUnfulfilled）の側は触らない（向きは合っていて、ずれは押す時刻）。
 */
export function prevAixEstimateNarrowOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("PREVAIX_ESTIMATE_NARROW", env, { kind: "off" }) : (env.PREVAIX_ESTIMATE_NARROW ?? "").trim().toLowerCase() === "on";
}
/** 物件探しの条件としての初期費用（安く・抑え・ゼロ・○万円くらいの物件）。見積の依頼ではない */
export const ESTIMATE_COND_COST_RE = /(?:でき(?:る)?(?:だけ|限り)|なるべく|極力)?初期費用(?:は|を|が|も)?\s*(?:でき(?:る)?(?:だけ|限り)|なるべく|極力|かなり)?\s*(?:安[いくめ]|抑え|少な[いく]|低[いく]|ゼロ|0円|０円|無し|なし|無料|かから|最低限)[^。！？!?\n]{0,15}|初期費用\s*[0-9０-９][0-9０-９.,，]*\s*(?:万|円)[^。！？!?\n]{0,12}?(?:くらい|位|程度|以内|まで|以下)[^。！？!?\n]{0,10}/g;
/** 見積の番の語を読む前に、条件フォームの項目名・貼り返しの雛形・条件としての初期費用を剥がす（PREVAIX_ESTIMATE_NARROW の時だけ使う） */
export function estimateTurnNarrowText(text: string): string {
  return String(text ?? "").replace(TEMPLATE_ECHO_RE, " ").replace(FORM_LABEL_RE, " ").replace(ESTIMATE_COND_COST_RE, " ");
}
/** 見積の番の語の読み。PREVAIX_ESTIMATE_NARROW=on の時だけ test() が estimateTurnNarrowText を通す（brain-core は ab.ESTIMATE_TURN_RE.test(…) のまま・行を足さない） */
/**
 * 型 D＝お客様が他社の見積書（画像・リンク）を見せて「ここより安くなりますか」と聞いた番（相見積もりの依頼）。
 *   2026-12-15 作業員W1（統括役の頼み・竹内さん 12/15 の答え 56d334a6「AIXの見積書からおくる」）: **見積の番に残す**（AIX【見積書送る】から割引した見積を送る）。
 *   87ff68e1（10/20）の竹内さんの返しも「抑えた見積の約束＋AIX【見積書送る】＋申込への背中押し」で、返信だけにする形ではない。
 *   12/13 の「返信へ寄せる（見積の番から外す）」は読み違いだった＝その向きは取り消し（PREVAIX_ESTIMATE_NARROW は既定 off のまま）。
 *   狭める読み（条件の初期費用を剥がす）より先に当てる＝型 D の文に条件の語が混ざっても見積の番から落とさない。
 *   両方そろう時だけ: ① 他社の見積の物（画像の読みの【見積書…】・「見積書 https://…」のリンク・他社／別の会社の見積）② 安くなるかの問い（ここより・この金額より・頑張れ・安くなるなら・値引き など）
 */
export const COMPETITOR_ESTIMATE_RE = /\[画像\]\s*【見積書[^】\n]{0,12}】|見積(?:書|もり|り)\s*[:：]?\s*(?:<URL>|https?:\/\/)|(?:他社|他の(?:不動産|会社|業者)|別の(?:不動産|会社|業者))(?:さん)?[^。！？!?\n]{0,15}見積/;
export const BARGAIN_ASK_RE = /(?:ここ|こちら|この金額|この値段|この見積(?:書|もり|り)?|他社(?:さん)?|そこ)より[^。！？!?\n]{0,12}(?:安|頑張|抑え|下げ|下が)|頑張(?:れ|って)(?:たり|ます|ません|ない|もらえ|頂け|いただけ)|安く(?:なり|なる|なら|でき|して)|値引き?|値下げ|(?:もっと|さらに|更に)(?:安|下が|下げ|抑え)/;
/** 型 D（他社の見積書を見せて安くなるか）の番か */
export function isCompetitorEstimateBargain(text: string): boolean { const s = String(text ?? ""); return COMPETITOR_ESTIMATE_RE.test(s) && BARGAIN_ASK_RE.test(s); }
class EstimateTurnRe extends RegExp {
  test(s: string): boolean {
    const t = String(s ?? "");
    if (!prevAixEstimateNarrowOn()) return super.test(t);
    if (isCompetitorEstimateBargain(t)) return true; // 型 D は見積の番に残す（56d334a6・87ff68e1）
    return super.test(estimateTurnNarrowText(t));
  }
}
/** 見積か確認の番か（お客様の通に見積・費用の語がある・見積の約束がまだ・確認の場面がある）。直前の AIX の行はこの番だけ */
export const ESTIMATE_TURN_RE: RegExp = new EstimateTurnRe("見積|初期費用|費用|いくら|おいくら");
/** 境目の表（左の AIX と右＝隣の AIX か返信。when の時は take） */
export const AIX_BOUNDARIES: readonly Boundary[] = [
  { id: "check_ack_wait", aix: "property_check_result", vs: "返信", when: "お客様が送ってきた物件の確認を約束済み・結果はまだ・お客様はお礼／了承だけ", take: "返信は書かず、確認の結果が揃ったら AIX【物件確認した】", source: "竹内さんの決め 11/25 ①・#744 13/14" },
  { id: "check_question", aix: "返信", vs: "property_check_result", when: "確認の約束の後に、お客様が別の問いを足した", take: "まず問いに返信・確認の結果は後で【物件確認した】", source: "竹内さんの決め 11/25 ②" },
  { id: "check_brought_new", aix: "返信", vs: "property_check_result", when: "お客様が今の通で物件を送ってきた・まだ確認の約束をしていない", take: "まず「確認させて頂きます」の約束の返信（結果が手元にある時だけすぐ【物件確認した】）", source: "竹内さんの決め 11/25 ③" },
  { id: "check_ack_plus", aix: "返信", vs: "property_check_result", when: "確認の約束の後、お客様が了承に一言足した", take: "足した所に返信・結果が揃ったら【物件確認した】", source: "竹内さんの決め 11/25 ④" },
  { id: "pickup_ack_ready", aix: "property_send", vs: "返信", when: "探す約束の後、お客様がお礼だけ・送れる候補が揃っている", take: "返信は書かず AIX【物件ピックアップした】", source: "竹内さんの決め 11/26（揃っている時 AIX 2/2）" },
  // 2027-01-02 統括役（#2307・#598 の残り）: 11/26 の「揃っていない時は受けの短い返信」は 12/02・12/31 の竹内さんの決めで変わった（4caa9324＝候補の記録が無い・条件が揃っていない時も、今ある条件で探して AIX）→ 2行とも今の決めに直した（どちらも off の部品が読む行＝on にする前に直した）
  { id: "pickup_ack_not_ready", aix: "property_send", vs: "返信", when: "探す約束の後、お客様がお礼だけ・送れる候補の記録はまだ無い", take: "返信は書かず（受けの短い返信・足りない条件を聞く返信にしない）、今ある条件で探して AIX【物件ピックアップした】", source: "竹内さんの決め 12/31 4caa9324（11/26 の受けの短い返信を改めた）" },
  // 2026-12-02 作業員A（夜の読み night-a-1201・audit-aix-pair-boundary・軸 直前の AIX 64%→74%）: 竹内さん本人が 見積書送る か 物件確認した を押した番を直前の AIX で分けた
  { id: "estimate_vs_check_prev_none", aix: "estimate_sheet", vs: "property_check_result", when: "見積・確認の番で、まだこの会話で AIX を送っていない", take: "見積書送る（物件確認した より先）", source: "竹内さん本人の番 16番中12（75%・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）・本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { id: "estimate_vs_check_prev_recommend", aix: "estimate_sheet", vs: "property_check_result", when: "見積・確認の番で、直前に送った AIX が 物件オススメ", take: "見積書送る", source: "竹内さん本人の番 14番中10（71%・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）・本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { id: "estimate_vs_check_prev_check", aix: "property_check_result", vs: "estimate_sheet", when: "見積・確認の番で、直前に送った AIX が 物件確認した", take: "物件確認した（見積書より先）", source: "竹内さん本人の番 5番中4（80%・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）・本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  // 2026-12-13 作業員W1（PREVAIX_BOUNDARY_V2・既定 off）: 旧3行の替わり。on の時だけ旧3行の代わりに渡す（表には並べるが、boundariesFor が片方だけ選ぶ）
  //   ・prev_none は「まだ AIX なし→見積書が先」で、持ち込みの部屋（44fd05d5・0f475703: 募集状況の確認＋御見積書の約束→確かめた後に物件確認した・a685c629 結果に見積書同封）と逆。
  //     9de893ed（こちらが送った部屋への見積の依頼は見積書送る 52件中47・確認が先は持ち込みだけ）の通り、部屋の出所で分ける。
  //   ・prev_check は「直前が物件確認した→物件確認した が先」で、a092eb66（約束の中身で分ける: 確認＋見積→物件確認した が先・その後に見積書／見積だけ→すぐ見積書）に上書きされた。
  //   ・pickup_ack_not_ready は「候補の記録が無ければ返信」で、1f03674d（候補の記録が無くても条件が揃っていれば【物件ピックアップした】）・d9dbb756（お礼だけの番は開いた約束を果たす AIX）に上書きされた。
  // 2026-12-13 作業員W1 の案（触っていない・統括役の判断待ち）: estimate_vs_check_prev_recommend は 9de893ed と同じ向き（物件オススメの後の見積の依頼はたいていこちらが送った部屋）で合うが、
  //   直前の AIX が物件オススメでも、その後にお客様が持ち込んだ部屋の見積を頼む番がある＝粗い。V2 の estimate_vs_check_v2_origin と同じ「部屋の出所で分ける」1行に寄せられる（寄せるかは当ての数を見てから）。
  { id: "estimate_vs_check_v2_origin", aix: "estimate_sheet", vs: "property_check_result", when: "見積・確認の番で、まだこの会話で AIX を送っていない", take: "見積を頼まれた部屋がこちらの送った部屋なら 見積書送る／お客様が持ち込んだ部屋なら、まず「募集状況の確認＋最大限割引した御見積書」の約束の返信→確かめた後に【物件確認した】（結果に御見積書を同封）", source: "竹内さんの決め 9de893ed（送った部屋への見積の依頼は見積書 52件中47）・44fd05d5・0f475703（持ち込みは確認＋見積の約束→後で物件確認した）" },
  { id: "estimate_vs_check_v2_promise", aix: "estimate_sheet", vs: "property_check_result", when: "見積・確認の番で、直前に送った AIX が 物件確認した", take: "見積の約束の中身で分ける: 確認＋見積の約束で、その確認の結果をまだ返していなければ【物件確認した】が先（お客様が結果の後に新しく持ち込んだ部屋も、まだ確かめていないので【物件確認した】に御見積書を同封）／結果を返した後か、見積だけの約束なら、返信を挟まずすぐ 見積書送る", source: "竹内さんの決め a092eb66（12/02）・44fd05d5（持ち込みは確認＋見積の両方）" },
  { id: "pickup_ack_v2_conditions", aix: "property_send", vs: "返信", when: "探す約束の後、お客様がお礼・了承だけ・送れる候補の記録はまだ無い", take: "返信は書かず AIX【物件ピックアップした】（候補の記録が無くても・条件が揃っていない時も、今ある条件で探す）", source: "竹内さんの決め 4caa9324（12/31・1f03674d の「条件が揃っていれば」を広げた）・d9dbb756（12/09 お礼だけの番は開いた約束を果たす AIX）" },
  { id: "general_explain", aix: "返信", vs: "property_check_result", when: "退去予定の部屋の一般的な流れ・広告の仕組みなど、物件ごとの確かめが要らない説明を聞かれた", take: "確かめずに返信で説明する（確認の約束・物件確認した ではない）", source: "q059・q069（竹内さん本人は返信）" },
];
export type BoundaryCtx = { checkScene: string | null; pickupScene: string | null; customerAsked: boolean; /** 2026-12-02: 直前の AIX（prevAixOf）・見積か確認の番か・AIX_BOUNDARY_PREVAIX */ prevAix?: string | null; estimateTurn?: boolean; prevAixOn?: boolean; /** 2026-12-13 PREVAIX_BOUNDARY_V2（渡さない時は env／段階の口で読む） */ v2On?: boolean };
/** 今の番に当たる境目（純関数） */
export function boundariesFor(c: BoundaryCtx): Boundary[] {
  const ids: string[] = [];
  if (c.checkScene === "ack_wait") ids.push("check_ack_wait");
  if (c.checkScene === "question_after_promise") ids.push("check_question");
  if (c.checkScene === "brought_no_promise") ids.push("check_brought_new");
  if (c.checkScene === "ack_plus") ids.push("check_ack_plus");
  if (c.pickupScene === "ack_ready") ids.push("pickup_ack_ready");
  const v2 = c.v2On ?? prevAixBoundaryV2On();
  if (c.pickupScene === "ack_not_ready") ids.push(v2 ? "pickup_ack_v2_conditions" : "pickup_ack_not_ready");
  // 2026-12-02 作業員A（AIX_BOUNDARY_PREVAIX・既定 off）: 見積・確認の番だけ、直前の AIX で 見積書⇄物件確認した の行（確認の約束の後の4行がある番は重ねない）
  if (c.prevAixOn && c.estimateTurn && !c.checkScene) { const p = c.prevAix ?? "なし"; const id = p === "なし" ? (v2 ? "estimate_vs_check_v2_origin" : "estimate_vs_check_prev_none") : p === "property_recommendation" ? "estimate_vs_check_prev_recommend" : p === "property_check_result" ? (v2 ? "estimate_vs_check_v2_promise" : "estimate_vs_check_prev_check") : null; if (id) ids.push(id); }
  if (c.customerAsked && !ids.length) ids.push("general_explain");
  return AIX_BOUNDARIES.filter((b) => ids.includes(b.id));
}
/** 材料の1行（当たらない時は ""） */
export function aixBoundaryLine(bs: readonly Boundary[]): string {
  if (!bs.length) return "";
  return `【AIX と返信の境目（竹内さんの決め・材料・決めるのはあなた）】${bs.map((b) => `${b.when} → ${b.take}（${b.source}）`).join("／")}`;
}
/** 2026-12-13 作業員W1（PREVAIX_BOUNDARY_V2 の当て・テスト用・純関数）: 行が言う向き（AIX の種類・返信は "返信"・決まらない時 null）。
 *   facts は呼ぶ側（scripts/audit-prevaix-boundary-v2.ts）が会話から読む: roomOrigin＝見積を頼まれた部屋の出所／checkOpen＝確認＋見積の約束でその確認の結果をまだ返していない／
 *   conditionsReady＝条件（エリア・家賃・間取り）が揃っている */
export type BoundaryFacts = { roomOrigin?: "sent" | "brought" | null; checkOpen?: boolean | null; conditionsReady?: boolean | null };
export function boundaryExpect(id: string, f: BoundaryFacts = {}): string | null {
  switch (id) {
    case "estimate_vs_check_prev_none": return "estimate_sheet";
    case "estimate_vs_check_prev_recommend": return "estimate_sheet";
    case "estimate_vs_check_prev_check": return "property_check_result";
    case "pickup_ack_not_ready": case "pickup_ack_ready": return "property_send"; // 2027-01-02: 候補の記録が無い番も 12/31 の決め 4caa9324
    case "estimate_vs_check_v2_origin": return f.roomOrigin === "sent" ? "estimate_sheet" : f.roomOrigin === "brought" ? "property_check_result" : null;
    case "estimate_vs_check_v2_promise": return f.checkOpen == null ? null : f.checkOpen ? "property_check_result" : "estimate_sheet";
    case "pickup_ack_v2_conditions": return "property_send"; // 2027-01-02: 条件の揃いでは分けない（4caa9324）
    default: return null;
  }
}
