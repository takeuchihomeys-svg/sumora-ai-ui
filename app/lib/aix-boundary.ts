// app/lib/aix-boundary.ts — AIX の隣どうしの境目（台帳 #688・竹内さん「ここ大切に」・決まった表・LLM なし）
// 2026-11-26 作業員A（統括役の頼み）: AIX の種類ごとの辞書（aix-catalog の when／lines）に、今日までに分かった「隣の AIX・返信との境目」を足す。
//   境目の出所（どれも竹内さん本人の番か竹内さんの決め）:
//     #744 割れる番の分かれ目: 直前のこちらの文が確認の約束 × お客様がお礼だけ → 物件確認した（AIX 13/14）／お客様が別の問い → 返信が先
//     竹内さんの決め 11/25（確認の約束の後 4つ）・11/26（探す約束の後のお礼: 送れる候補の有無）
//     q059・q069（Claude の確かめ）: 一般的な流れ・広告の仕組みの説明は返信で答える（物件確認した ではない）
//   ブレインには材料の1行で渡す（答えの規則ではない・判断は上書きしない）。MATERIAL_PRIORITY の控えの行（キー aix_boundary）に乗せる。
//   スイッチ AIX_BOUNDARY_LINE: 既定 off（材料に入れない）／on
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
/** 今の番より前の一番新しい AIX の種類（無ければ "なし"）。audit-branch-wide の prevAix と同じ読み（送った AIX の一番新しい物） */
export function prevAixOf(rows: ReadonlyArray<{ aix_type?: string | null; created_at?: string | null }>, beforeMs: number): string {
  let best: { t: string; ms: number } | null = null;
  for (const r of rows) { const ms = Date.parse(String(r.created_at ?? "")); if (!r.aix_type || !Number.isFinite(ms) || ms > beforeMs) continue; if (!best || ms > best.ms) best = { t: r.aix_type, ms }; }
  return best?.t ?? "なし";
}
/** 見積か確認の番か（お客様の通に見積・費用の語がある・見積の約束がまだ・確認の場面がある）。直前の AIX の行はこの番だけ */
export const ESTIMATE_TURN_RE = /見積|初期費用|費用|いくら|おいくら/;
/** 境目の表（左の AIX と右＝隣の AIX か返信。when の時は take） */
export const AIX_BOUNDARIES: readonly Boundary[] = [
  { id: "check_ack_wait", aix: "property_check_result", vs: "返信", when: "お客様が送ってきた物件の確認を約束済み・結果はまだ・お客様はお礼／了承だけ", take: "返信は書かず、確認の結果が揃ったら AIX【物件確認した】", source: "竹内さんの決め 11/25 ①・#744 13/14" },
  { id: "check_question", aix: "返信", vs: "property_check_result", when: "確認の約束の後に、お客様が別の問いを足した", take: "まず問いに返信・確認の結果は後で【物件確認した】", source: "竹内さんの決め 11/25 ②" },
  { id: "check_brought_new", aix: "返信", vs: "property_check_result", when: "お客様が今の通で物件を送ってきた・まだ確認の約束をしていない", take: "まず「確認させて頂きます」の約束の返信（結果が手元にある時だけすぐ【物件確認した】）", source: "竹内さんの決め 11/25 ③" },
  { id: "check_ack_plus", aix: "返信", vs: "property_check_result", when: "確認の約束の後、お客様が了承に一言足した", take: "足した所に返信・結果が揃ったら【物件確認した】", source: "竹内さんの決め 11/25 ④" },
  { id: "pickup_ack_ready", aix: "property_send", vs: "返信", when: "探す約束の後、お客様がお礼だけ・送れる候補が揃っている", take: "返信は書かず AIX【物件ピックアップした】", source: "竹内さんの決め 11/26（揃っている時 AIX 2/2）" },
  { id: "pickup_ack_not_ready", aix: "返信", vs: "property_send", when: "探す約束の後、お客様がお礼だけ・送れる候補がまだ揃っていない", take: "受けの短い返信（揃い次第お送り）・揃ったら【物件ピックアップした】", source: "竹内さんの決め 11/26（揃っていない時 返信 4/6）" },
  // 2026-12-02 作業員A（夜の読み night-a-1201・audit-aix-pair-boundary・軸 直前の AIX 64%→74%）: 竹内さん本人が 見積書送る か 物件確認した を押した番を直前の AIX で分けた
  { id: "estimate_vs_check_prev_none", aix: "estimate_sheet", vs: "property_check_result", when: "見積・確認の番で、まだこの会話で AIX を送っていない", take: "見積書送る（物件確認した より先）", source: "竹内さん本人の番 16番中12（75%・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）・本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { id: "estimate_vs_check_prev_recommend", aix: "estimate_sheet", vs: "property_check_result", when: "見積・確認の番で、直前に送った AIX が 物件オススメ", take: "見積書送る", source: "竹内さん本人の番 14番中10（71%・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）・本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { id: "estimate_vs_check_prev_check", aix: "property_check_result", vs: "estimate_sheet", when: "見積・確認の番で、直前に送った AIX が 物件確認した", take: "物件確認した（見積書より先）", source: "竹内さん本人の番 5番中4（80%・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）・本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { id: "general_explain", aix: "返信", vs: "property_check_result", when: "退去予定の部屋の一般的な流れ・広告の仕組みなど、物件ごとの確かめが要らない説明を聞かれた", take: "確かめずに返信で説明する（確認の約束・物件確認した ではない）", source: "q059・q069（竹内さん本人は返信）" },
];
export type BoundaryCtx = { checkScene: string | null; pickupScene: string | null; customerAsked: boolean; /** 2026-12-02: 直前の AIX（prevAixOf）・見積か確認の番か・AIX_BOUNDARY_PREVAIX */ prevAix?: string | null; estimateTurn?: boolean; prevAixOn?: boolean };
/** 今の番に当たる境目（純関数） */
export function boundariesFor(c: BoundaryCtx): Boundary[] {
  const ids: string[] = [];
  if (c.checkScene === "ack_wait") ids.push("check_ack_wait");
  if (c.checkScene === "question_after_promise") ids.push("check_question");
  if (c.checkScene === "brought_no_promise") ids.push("check_brought_new");
  if (c.checkScene === "ack_plus") ids.push("check_ack_plus");
  if (c.pickupScene === "ack_ready") ids.push("pickup_ack_ready");
  if (c.pickupScene === "ack_not_ready") ids.push("pickup_ack_not_ready");
  // 2026-12-02 作業員A（AIX_BOUNDARY_PREVAIX・既定 off）: 見積・確認の番だけ、直前の AIX で 見積書⇄物件確認した の行（確認の約束の後の4行がある番は重ねない）
  if (c.prevAixOn && c.estimateTurn && !c.checkScene) { const p = c.prevAix ?? "なし"; const id = p === "なし" ? "estimate_vs_check_prev_none" : p === "property_recommendation" ? "estimate_vs_check_prev_recommend" : p === "property_check_result" ? "estimate_vs_check_prev_check" : null; if (id) ids.push(id); }
  if (c.customerAsked && !ids.length) ids.push("general_explain");
  return AIX_BOUNDARIES.filter((b) => ids.includes(b.id));
}
/** 材料の1行（当たらない時は ""） */
export function aixBoundaryLine(bs: readonly Boundary[]): string {
  if (!bs.length) return "";
  return `【AIX と返信の境目（竹内さんの決め・材料・決めるのはあなた）】${bs.map((b) => `${b.when} → ${b.take}（${b.source}）`).join("／")}`;
}
