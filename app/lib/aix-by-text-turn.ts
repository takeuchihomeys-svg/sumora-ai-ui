// app/lib/aix-by-text-turn.ts — AI は AIX・スタッフは AIX の中身（スタッフだけが知る事）を手打ちで送った番を、判断の一致に数えるか（純関数・LLM なし）
//
// 2026-12-21 W2（統括役の頼み・型E「AI は AIX と言ったが人は手打ちの返信」23番の内訳）:
//   12/09〜19 の型Eのうち、物件確認した 7番の5番・内覧 8番の6番は、スタッフが管理会社の答え・申込の入り具合・自分の案内の時間を手打ちで送った番だった
//   （CLAUDE.md の絶対の考え方「スタッフだけが知る情報は AIX」＝AI が AIX を選んだのは役目どおり）。
//   見張りの判定（line-watch-judge v7・v8）は既にこれを same_meaning（aix_by_text_staff_fact／same_via_mapping）としているのに、
//   返信の一致の物差し（scripts/lib/reply-match-daily.classifyTurn）は「道が同じか」だけを見て外れに数えていた＝2つの物差しの食い違い。
//   内覧の時間の手打ち（「13:00からご案内させていただきます」「13:30大丈夫です」「現地エントランス前待ち合わせ」）は見張りの staff_schedule_v2
//   （「予定が入っており」だけ）が拾わないので、ここで1文ずつ当てる。確認の約束の文（「内覧可否含め確認させていただきます」）は当てない＝本物の外れは残す。
//   既定 off（REPLY_MATCH_AIX_BY_TEXT・段の表）。記録だけの物差し（ブレインの判断・文は変えない）。

/** 見張りが「AIX の番の手打ち」と判定した理由 */
export const AIX_BY_TEXT_REASONS: ReadonlySet<string> = new Set(["aix_by_text_staff_fact", "same_via_mapping"]);
/** 内覧の AIX（案内の時間・待ち合わせ） */
export const VIEWING_AIX: ReadonlySet<string> = new Set(["viewing_invite", "meeting_place"]);

const TIME = String.raw`(?:\d{1,2}\s*[:時]\s*\d{0,2}|\d{1,2}\s*[/月]\s*\d{1,2}日?|本日|明日|明後日)`;
/** 時（日）＋ご案内／内覧＋させて頂く・可能・できる */
const SCHEDULE_RE = new RegExp(`${TIME}[^。\\n！!？?]{0,25}?(?:ご案内|ご?内覧|内見)(?:させて(?:頂|いただ)|が?可能|でき)`);
/** 「13:30大丈夫です」＝お客様の時間の了承（スタッフの予定） */
const OK_TIME_RE = /\d{1,2}\s*[:時]\s*\d{0,2}[^。\n！!？?]{0,6}(?:大丈夫|問題(?:ござい|あり)ません)/;
/** 待ち合わせの場所 */
const MEET_RE = /(?:現地|エントランス|駅)[^。\n！!？?]{0,15}(?:待ち合わせ|集合)/;
/** 確認の約束の文は当てない（まだ分からない段＝本物の外れ） */
const CHECK_RE = /確認させて|確認(?:いた|致)します|確認(?:出来|でき)次第/;

/** スタッフの手打ちに、内覧の案内の時間・待ち合わせ（スタッフだけが知る予定）の文があるか */
export function viewingScheduleByText(text: string | null | undefined): boolean {
  const s = String(text ?? "").normalize("NFKC");
  for (const line of s.split(/(?<=[。！!？?])|\n/).map((x) => x.trim()).filter(Boolean)) {
    if (CHECK_RE.test(line)) continue;
    if (SCHEDULE_RE.test(line) || OK_TIME_RE.test(line) || MEET_RE.test(line)) return true;
  }
  return false;
}

/**
 * AI は AIX・スタッフは手打ちの番を、判断の一致に数えるか。
 *   ① 見張りが same／same_meaning で理由が aix_by_text_staff_fact・same_via_mapping
 *   ② ブレインの AIX が内覧（viewing_invite・meeting_place）で、スタッフの手打ちに案内の時間・待ち合わせの文がある
 */
export function aixTurnByText(o: { verdict: string | null; reason: string; brainAction: string | null | undefined; staffTexts: readonly string[] }): "watch_reason" | "viewing_schedule" | null {
  if ((o.verdict === "same" || o.verdict === "same_meaning") && AIX_BY_TEXT_REASONS.has(o.reason)) return "watch_reason";
  if (VIEWING_AIX.has(String(o.brainAction ?? "")) && o.staffTexts.some((t) => viewingScheduleByText(t))) return "viewing_schedule";
  return null;
}
// 2026-12-24 W1（統括役 12/24 05:48・型E 12問の読み・KB 246945a7）: 上の2つ（見張りの理由・内覧の予定の文）は、申込の受け・保証会社・費用の内訳・
//   内覧の予定の別の言い方（「14:15分〇〇前にて待ち合わせ」「本日のご案内を14時に変更させていただきます」）を拾わない。
//   型E の30日 41番を目で読むと、ブレインの AIX と同じ種類の中身をスタッフが手打ちした番があった（申込の受け 2・保証会社 2・費用の内訳 1・内覧の予定 2）。
//   種類ごとに、ブレインの AIX がその種類の時だけ当てる＝違う種類の中身の手打ちは外れのまま（例: 申込の後押しの AIX に、スタッフは管理会社に確かめた入居時期を手打ち）。
//   申込の後押しの文（「お気に召されましたらお申し込み…いかがでしょうか」）は AI が書ける返信＝当てない。確認の約束の文も当てない（まだ分からない段＝本物の外れ）。
//   既定 off（REPLY_MATCH_AIX_BY_TEXT_KINDS・段の表）。記録だけの物差し（ブレインの判断・文は変えない）。
export type AixContentKind = "apply_accept" | "guarantor" | "cost_breakdown" | "viewing_schedule";
/** 申込を受けた・進める（こちらが申込を入れる手続き）。「2番手にてお申し込みさせていただきます」「お申し込みさせていただきます」 */
const APPLY_ACCEPT_RE = /(?:お申し?込み?|お申込)(?:を)?(?:させて|進めさせて)(?:頂|いただ)きます|\d\s*番手(?:にて|で)(?:の)?(?:お申し?込み?|お申込)/;
/** 申込の後押し・問いかけ（AI が書ける返信の文） */
const APPLY_PUSH_RE = /お気に召されましたら|いかがでしょうか|如何でしょうか|ご検討|でしたら|頂けましたら|いただけましたら/;
/** 保証会社の名前・種類を答えた文 */
const GUARANTOR_RE = /(?:独立系|信販系|信用系)(?:の)?保証会社|保証会社[は:：\s]*(?:株式会社)?[^\s。、！!？?]{2,20}?(?:株式会社)?(?:という|となり|でございます|を?採用)/;
/** 費用の項目と金額・見積書の直し（費用の内訳の中身） */
const COST_RE = /(?:内訳|保証金|割引額|スモ割|日割|仲介手数料|共益費|管理費|保証委託料|サポート費用|鍵交換|消毒|クリーニング)[^。\n！!？?]{0,25}?\d[\d,]*\s*円|見積書から(?:消え|抜け)/;
/** 内覧の予定の別の言い方: 時刻＋場所の前・入口での待ち合わせ／案内の時刻の変更 */
const MEET_AT_RE = /\d{1,2}\s*[:時]\s*\d{0,2}\s*分?[^。\n！!？?]{0,30}?(?:前|入口|ロビー|改札)(?:にて|で)(?:の)?(?:待ち合わせ|集合)/;
const SCHEDULE_CHANGE_RE = /(?:ご案内|ご?内覧|内見)[^。\n！!？?]{0,12}?\d{1,2}\s*[:時]\s*\d{0,2}[^。\n！!？?]{0,4}?変更させて(?:頂|いただ)/;
const KIND_BY_AIX: Readonly<Record<string, AixContentKind>> = {
  application_push: "apply_accept", guarantor_info: "guarantor", cost_breakdown: "cost_breakdown", cost_explain: "cost_breakdown", viewing_invite: "viewing_schedule", meeting_place: "viewing_schedule",
};
// 2026-12-24 W1（統括役 12/24 09:0x・#20380＝q666 と #17428 を目で読んで）: 内覧の2つの AIX は中身が違うのに、1つの「内覧の予定」に
//   まとめて読んでいた。そのため AI が meeting_place で、確定した内覧の時刻の変更の手打ち（#20380）を一致に数えていた
//   （決め 95a09d19「時間の変更は内覧日調整」）。逆に AI が viewing_invite で、時刻が決まった後の待ち合わせの手打ち（#17428）も
//   一致に数えていた（決め d2ef6e7b「内覧日時確定後は AIX【待ち合わせ】で場所を送る」・一覧 viewing_invite の near「日と時刻が決まった後は待ち合わせ」）。
//   今は AIX ごとに当てる文を分ける: 内覧日調整＝案内の時刻の変更、待ち合わせ＝時刻＋場所の前での待ち合わせ。
//   日時と場所をそろえて送り直した文は、待ち合わせの形（MEET_AT_RE）に当たるので meeting_place のまま一致に数える。
const VIEWING_LINE_BY_AIX: Readonly<Record<string, RegExp>> = { viewing_invite: SCHEDULE_CHANGE_RE, meeting_place: MEET_AT_RE };
const lineHit = (k: AixContentKind, line: string, action: string): boolean => {
  if (CHECK_RE.test(line)) return false;
  if (k === "apply_accept") return APPLY_ACCEPT_RE.test(line) && !APPLY_PUSH_RE.test(line);
  if (k === "guarantor") return GUARANTOR_RE.test(line);
  if (k === "cost_breakdown") return COST_RE.test(line);
  return VIEWING_LINE_BY_AIX[action]?.test(line) ?? false;
};
/** ブレインの AIX と同じ種類の中身を、スタッフが手打ちした番か（当たれば種類・無ければ null） */
export function aixContentByText(brainAction: string | null | undefined, staffTexts: readonly string[]): AixContentKind | null {
  const action = String(brainAction ?? "").split("/")[0];
  const k = KIND_BY_AIX[action];
  if (!k) return null;
  for (const t of staffTexts) {
    for (const line of String(t ?? "").normalize("NFKC").split(/(?<=[。！!？?])|\n/).map((x) => x.trim()).filter(Boolean)) if (lineHit(k, line, action)) return k;
  }
  return null;
}

// 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」(a)・KB 246945a7）: AI は AIX・スタッフはまとまりで押さずに手打ち、その手打ちが AI の下書きと同じ文の番。
//   見張り（line-watch-judge）は AI の AIX の番でも、まとまりで押さず手打ちを送った時は下書きと返事のまとまりの文の近さ（judgeText）で判定する。
//   返信の番の中身の一致と同じ物差し。その理由が exact（同じ文）か acts_equal_close（言った事が同じで、似ている度 SAME_MEANING_SIM 0.5 か残り SAME_MEANING_KEPT 0.6 以上）の番は、
//   AI が出した物（約束の文・条件のヒアリングの形）をスタッフがそのまま送った＝判断の一致。30日の 4本全部で判断の外れの AI の AIX→手打ち 47番のうち 11番
//   （条件のヒアリングの2番を含む）を目で読み、11番とも手打ちが下書きどおりだった＝誤り0。
//   acts_equal_employee_wording（言い回しが遠いのを従業員の書き方として一致にした物）は入れない。実物 20380 は、下書きが「時刻を変えられるか確認」で、
//   スタッフは「時刻を変えました」と送った。確認の約束と済んだ事で、本物の外れ（決め 95a09d19「時間の変更は内覧日調整」）。
//   既定 off（REPLY_MATCH_AIX_SAME_TEXT・段の表）。記録だけの物差し（ブレインの判断・文は変えない）。
export const AIX_SAME_TEXT_REASONS: ReadonlySet<string> = new Set(["exact", "acts_equal_close"]);
export function aixSameTextTurn(o: { verdict: string | null; reason: string; draft: string | null | undefined }): boolean {
  return (o.verdict === "same" || o.verdict === "same_meaning") && AIX_SAME_TEXT_REASONS.has(o.reason) && !!String(o.draft ?? "").trim();
}

// 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」(b)・KB 246945a7）: スタッフが見積書を手で送った番を、見積書の AIX と同じ種類に読む（KINDS に見積の種類が無かった）。
//   実物を読んだ（30日・軽い読み）: AI が見積書の AIX の番で、判断の外れの手打ちに「見積書お送りさせていただきました…ご査収ください」があった5番
//   （20869・21740・23107・26856・19921）は、メッセージの表で見ると5番とも見積書は AIX（見積書）で送っていた。押したのはまとまりの後で、手打ちはその AIX の
//   1分以内の添え書きだった。手で見積書を送った番ではない。30日の全会話でも、手打ちの「見積書…お送り…ました」34通のうち 33通は AIX の 15分以内の添え書きだった。
//   手の画像と一緒だった1通は、AI の AIX が物件確認した（見張りの理由で一致済み）だった。
//   後の AIX は番の道にしない（REPLY_MATCH_BURST_ROUTE ①「後の AIX（前の番の約束の見積書）は番の道にしない」）。後の添え書きを数えて一致にすると、① を裏から崩す。
//   そのため当てるのは返事のまとまりの手打ちだけ（まとまりで AIX を押していない番＝道が返信の時）。見積書を送った過去形
//   （お送り・送付・添付・同封…ました）だけを当てる。次は当てない（決めの言葉が無いので保守的に）:
//   約束（お送りさせていただきます）・「となります」（30日の送った体 33通のうち5通・AIX の添え書きにもある）・作成しました・
//   前に送った物の振り返り（見積書のすぐ前の 先ほど・昨日／でしょうか）・確認の約束。30日の手打ちの送った体 33通のうち 28通に当たる。
//   手の画像と一緒の1通（25008）にも当たる。
//   既定 off（REPLY_MATCH_AIX_ESTIMATE_BY_TEXT・段の表）。記録だけの物差し（ブレインの判断・文は変えない）。
export const ESTIMATE_SENT_AIX: ReadonlySet<string> = new Set(["estimate_sheet"]);
const ESTIMATE_SENT_RE = /(?:御|お)?見積(?:書|もり|り)(?:を)?[^\n。！!？?]{0,6}?(?:お送り|送付|添付|同封)(?:させて(?:頂|いただ)き|いたし|致し|し)ました/;
// 振り返りの語は見積書のすぐ前だけ（「先ほどお見積書お送りしました」＝前に送った物の話）。「昨日ご内覧いただいた〇〇号室のお見積書をお送りしました」は送った文（実物の形）
const ESTIMATE_LOOKBACK_RE = /(?:先日|昨日|先程|先ほど|以前|前回)[^\n。！!？?]{0,4}(?:御|お)?見積|でしょうか/;
/** ブレインの AIX が見積書で、スタッフの返事のまとまりの手打ちに、見積書を送った文（過去形）があるか（まとまりの手打ちだけを渡す） */
export function aixEstimateSentByText(brainAction: string | null | undefined, burstTexts: readonly string[]): boolean {
  if (!ESTIMATE_SENT_AIX.has(String(brainAction ?? "").split("/")[0])) return false;
  for (const t of burstTexts) {
    for (const line of String(t ?? "").normalize("NFKC").split(/(?<=[。！!？?])|\n/).map((x) => x.trim()).filter(Boolean)) {
      if (CHECK_RE.test(line) || ESTIMATE_LOOKBACK_RE.test(line)) continue;
      if (ESTIMATE_SENT_RE.test(line)) return true;
    }
  }
  return false;
}
