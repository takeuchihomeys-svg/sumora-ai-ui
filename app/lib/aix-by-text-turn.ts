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
