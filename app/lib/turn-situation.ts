// app/lib/turn-situation.ts — 番の状況の読み（お客様の束の文の合図・場面）の純関数（LLM 0・DB 0・本文は返さない＝種類の名前だけ）
//
// 2026-12-25 作業員W2（統括役の決め 12/25 (a)「統括の判断書 v1」・理解の書面「場面と合図は全部の記録の表と同じ関数で作る」）:
//   scripts/lib/full-record-turns.ts から移した（本番の判断書 app/lib/conductor-decision.ts と全部の記録の表・作戦の表が同じ関数で読む）。
//   中身は変えていない（full-record-turns.ts は同じ名前で読み直す＝試験 full-record-turns.test.ts がそのまま通る）。足したのは holdIntentOf だけ
//   （申込の意思のうち「押さえたい」だけ・applyIntentOf の hold の式をそのまま・判断書の手元の材料の欄が読む）
import { resolveReplyScene } from "./reply-scene";

const H = 3_600_000;

/** ① お客様の発言の合図（統括役 12/25 の8つ・語の決まりで分ける・LLM 0）。並びは統括役の並び。当たらなければ ["その他"]
 *  2026-12-25 3時 W2（W1 の頼み・統括役 12/25 02:06「全部の記録のお客様の合図の8つに『決めたい・申込したい（申込の意思）』がありません。見積の駅の申込の誘い9番のうち5番が『合図なし』…
 *    customerSignalsOf に足してください（申込の意思を読む既存の表 SUBSTATES の apply_intent に揃える）」）: 「申込の意思」を「その他」の前に足した（前の7つの並びは変えない）。
 *    名前と中身は駅の中の状態 apply_intent（申込の意思・抑えたい）に揃える＝決める合図の表 customer-part-types.DECIDE_SIGNALS の apply_intent（申込の意思・許可を伺う）と hold（抑えたい）と
 *    named_property の「ここに決め」の形。DECIDE_SIGNALS の広い所（hold の「抑えたい」＝費用を抑えたい・named_property の「に(します|したい)」＝日程・連絡の日）はそのまま使うと
 *    違う番に付くので、費用・日程の語が前にある物と、ほかの申込（保険・電気・ネット等）は外す（試験 full-record-turns.test.ts の悪い例） */
export const SIGNALS = ["部屋を見たい", "費用を気にする", "遠方", "比べている", "入居が先", "家族と相談", "返事が止まった", "申込の意思", "その他"] as const;
export type Signal = (typeof SIGNALS)[number];
export const QUIET_SIGNAL_H = 48;
const PHOTO_VIEW_RE = /(?:写真|画像|図面|間取り図?|動画|資料|URL|リンク)(?:を|も|が|は)?(?:もう少し|もっと|全部)?見(?:たい|せ|れ|ら)/g;
const VIEW_RE = /内覧|内見|見学|見に行|見に来|見たい|見れ(?:ます|る|ません)|見られ(?:ます|る)|実際に見|お部屋を見|部屋を見/;
const COST_RE = /初期費用|費用|お金|安く|安い|お安|値下|値引|交渉|予算|見積|総額|いくら|何円|手数料|敷金|礼金|フリーレント|家賃.{0,6}(?:高|下が|下げ|安)/;
const FAR_RE = /遠方|県外|上京|来阪|地方から|(?:東京|関東|名古屋|愛知|福岡|九州|北海道|東北|四国|広島|岡山|沖縄|海外|実家)(?:から|に住|在住|に居)|現地に行け|行けない|伺えない|来られない|オンライン|ビデオ通話|テレビ電話|動画で(?:見|確認)/;
const COMPARE_RE = /比較|比べ|迷って|迷い|悩んで|悩み中|他の物件|ほかの物件|他にも|他社|別の(?:物件|不動産|会社)|検討中|検討して|どちらが|どっちが|候補/;
const FAMILY_RE = /家族|両親|親と|親に|親が|父|母|妻|夫|旦那|嫁|主人|彼氏|彼女|パートナー|婚約者|同居人|相談して|相談します|相談させ|相談中|話し合/;
const LATER_WORD_RE = /まだ先|再来月|来年|年明け|半年|(?:[2-9]|[二三四五六七八九])\s*[ヶかカケ]月(?:後|先|以上)/;
const MOVE_CTX_RE = /入居|引越|引っ越|住み始|契約|退去|転勤|異動|就職|入学|転職/;
/** 申込の意思（申込したい・申込しても良いか・契約したい・ここに決め・決めたい・抑えたい） */
const APPLY_WILL_RE = /申し?込(?:み)?(?:を)?(?:して|し)?(?:も(?:いい|良い|よい|大丈夫|よろし|宜し)|たい|します|させて|お願い)|お申し?込みさせて|申し込みます|申込みます|申請(?:したい|します|させて)|契約(?:したい|します|させて)|(?:ここ|こちら)(?:に決め|で決め)|(?:この(?:お)?部屋|この物件|[0-9０-９]+号室)(?:に決め|で(?:決め|お願い)|にします|にしたい)|に決めます|に決めました|決めたい/;
/** 押さえる（抑える）の頼み。2026-12-25 03時 W2: 本番の全部の記録で当たった 67番の語を数えると、漢字の「抑え」27 のうち「抑えたい」15 の多くは費用の話（安く・なるべく・できるだけ等が同じ文に 7）だった。
 *  そこで「抑え」は、物の語（部屋・物件・ここ・こちら・号室）が前にある形か、頼む形（抑えてもらえますか等）で費用の語が同じ文にも前の文にも無い時だけにする。
 *  「ここ・こちら」＋「でお願い／にします」も日時・場所の候補への返事に付くので外し、「この部屋・この物件・N号室」の時だけ残す */
const HOLD_ASK = "て(?:もら|頂|いただ|ほし|欲し|おいて|くだ|おけ)";
const APPLY_HOLD_STRONG_RE = new RegExp(`仮押さえ|仮抑え|部屋止め|キープ(?:して|でき|したい|お願い)|(?:部屋|物件|ここ|こちら|そちら|号室)(?:を|は|って|も)?(?:先に|一旦|いったん|とりあえず|すぐに?)?(?:抑え|押さえ)(?:${HOLD_ASK}|たい|られ(?:ます|る))`);
const APPLY_HOLD_BARE_RE = new RegExp(`押さえ(?:${HOLD_ASK}|たい|られ(?:ます|る))|抑え${HOLD_ASK}`);
const COST_CTX_RE = /費用|家賃|予算|金額|コスト|出費|料金|値段|支払|月額|初期|お金|安く|なるべく|できるだけ|出来るだけ|できる限り|出来る限り|少しでも|極力|低く|最低限|[0-9]+(?:万|円)/;
/** 申込の意思に見えて違う物: 費用を抑えたい・日程を決めたい・ほかの申込（保険・電気・ネット等）・申込が入っている（他の方の申込） */
const APPLY_NOT_COST_RE = /(?:費用|家賃|予算|金額|コスト|出費|料金|値段|支払|月額|初期|お金)[^。\n]{0,5}(?:を|は)?(?:抑え|押さえ)/;
const APPLY_NOT_DECIDE_RE = /(?:日程|日時|日にち|時間|場所|条件|エリア|予定|曜日|引っ?越し日|入居日|日付|時期|内覧|内見|見学)[^。\n]{0,4}(?:を|が|は)?決めたい/;
const APPLY_NOT_OTHER_RE = /(?:保険|講座|電気|ガス|水道|ネット|回線|Wi-?Fi|wifi)[^。？?\n]{0,8}申し?込|申し?込(?:み)?(?:が|は)?(?:入っ|入り|中)/;
/** 申込の意思があるか（1文ずつ見る＝外す語が別の文にあっても消さない） */
export function applyIntentOf(text: string): boolean {
  let prev = "";
  for (const seg of String(text ?? "").normalize("NFKC").split(/[。！!？?\n]/)) {
    if (!seg.trim()) continue;
    const before = prev; prev = seg;
    if (APPLY_NOT_OTHER_RE.test(seg)) continue;
    const will = APPLY_WILL_RE.test(seg) && !(APPLY_NOT_DECIDE_RE.test(seg) && !/申し?込|契約|申請|(?:ここ|こちら|この(?:お)?部屋|この物件|号室)/.test(seg));
    const hold = !APPLY_NOT_COST_RE.test(seg) && (APPLY_HOLD_STRONG_RE.test(seg) || (APPLY_HOLD_BARE_RE.test(seg) && !COST_CTX_RE.test(seg) && !COST_CTX_RE.test(before)));
    if (will || hold) return true;
  }
  return false;
}
/** 文の中の「N月」のうち、入居・引越の話の行で、通の月から2か月以上先の物があるか（JST の月で数える） */
export function monthsAheadOf(text: string, atMs: number): number | null {
  const base = new Date(atMs + 9 * H).getUTCMonth() + 1;
  let best: number | null = null;
  for (const line of text.split("\n")) {
    if (!MOVE_CTX_RE.test(line)) continue;
    for (const mm of line.matchAll(/(\d{1,2})\s*月/g)) {
      const n = Number(mm[1]); if (!(n >= 1 && n <= 12)) continue;
      const ahead = (n - base + 12) % 12;
      if (best == null || ahead > best) best = ahead;
    }
  }
  return best;
}
/** 2026-12-25 W2: 「返事が止まった」は追客の番の silentH（こちらの前の通からお客様の返事が無い時間）で見る。段1 は quietH（お客様の通からこちらの返しまで＝こちらの遅れ）で見ていて意味が逆だった */
export function customerSignalsOf(text: string, o: { atMs: number; silentH: number | null }): Signal[] {
  const t = String(text ?? "").normalize("NFKC");
  const tv = t.replace(PHOTO_VIEW_RE, "");
  const out = new Set<Signal>();
  if (VIEW_RE.test(tv)) out.add("部屋を見たい");
  if (COST_RE.test(t)) out.add("費用を気にする");
  if (FAR_RE.test(t)) out.add("遠方");
  if (COMPARE_RE.test(t)) out.add("比べている");
  const ahead = monthsAheadOf(t, o.atMs);
  if (LATER_WORD_RE.test(t) || (ahead != null && ahead >= 2)) out.add("入居が先");
  if (FAMILY_RE.test(t)) out.add("家族と相談");
  if (o.silentH != null && o.silentH >= QUIET_SIGNAL_H) out.add("返事が止まった");
  if (applyIntentOf(t)) out.add("申込の意思");
  if (!out.size) out.add("その他");
  return SIGNALS.filter((s) => out.has(s));
}
/** 2026-12-25 W2（判断書 v1 の⑦手元の材料「押さえたい」）: applyIntentOf の hold の式だけ（1文ずつ・ほかの申込の文は外す・費用の語の前後は外す）。申込の意思の合図は今まで通り applyIntentOf */
export function holdIntentOf(text: string): boolean {
  let prev = "";
  for (const seg of String(text ?? "").normalize("NFKC").split(/[。！!？?\n]/)) {
    if (!seg.trim()) continue;
    const before = prev; prev = seg;
    if (APPLY_NOT_OTHER_RE.test(seg)) continue;
    if (!APPLY_NOT_COST_RE.test(seg) && (APPLY_HOLD_STRONG_RE.test(seg) || (APPLY_HOLD_BARE_RE.test(seg) && !COST_CTX_RE.test(seg) && !COST_CTX_RE.test(before)))) return true;
  }
  return false;
}

/**
 * 点検 3: 番の場面は答えから作らない。takeuchi_records.scene は押した AIX の種類から作る行がある（second-takeuchi-records.sendSceneOf の AIX_SCENE:
 *   estimate_sheet→cost 等・12/25 本番 aix_usage_logs 由来 1,054行のうち 896行）＝場面を合図や作戦の表の鍵に使うと答えを先に見る形になる。
 *   番の場面はお客様の束の文だけから読む（返信の場面の決まり resolveReplyScene・数えの purpose＝取り込みの AIX でない送信と同じ線）。other は null
 */
export function turnSceneOf(burstRaw: string): string | null {
  const t = String(burstRaw ?? "").trim();
  if (!t) return null;
  const sc = resolveReplyScene({ customerText: t, purpose: "count" }).scene;
  return sc === "other" ? null : sc;
}
