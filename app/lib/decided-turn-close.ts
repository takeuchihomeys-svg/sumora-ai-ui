// app/lib/decided-turn-close.ts — 竹内さんが 12/15 に決めた「この番の締め」2つを、ブレインの番ごとの材料に1行で渡す（純関数・DB/LLM なし）
//
// ① CHECK_PARTIAL_ACK_CLOSE（既定 off・KB P1 216ef0bb）
//   送った部屋が「募集なし（別の間取りだけ募集中）」と返した後、お客様がお礼だけ返した番は「都度確認＋引き続きピックアップ」で締める。
//   「募集に出たら新着で」や「はい！！」だけにはしない。
//   外れの道（会話 58ae93f3・12/09 本番 DB で確かめた）:
//     スタッフの報告「〇〇確認させていただきましたが、現在1Kのお部屋のみ募集中となります！！」は手打ち（AIX の記録が無い）→
//     unavailable-ack.ts の型（checkResultAllUnavailable・unavailableReportOf）は「募集中」の語で一部募集中を外し、AIX の記録も無いので当たらない。
//     ブレイン（場面 ack・dp「l:短いお礼・了承」）の reply_direction が「希望のリビング8畳のお部屋が募集に出次第お送りする約束で閉じる」と決め、
//     下書きはそのまま「募集に出ましたら、新着でお送りさせて頂きます！！」（draft_rewritten）。
//     スタッフの実送信は「お送りいただきました2部屋の募集状況都度確認させていただきます😊！！ 引き続きオススメできるお部屋もピックアップさせていただきます！！」。
//   → 決まった文の1行をブレインの材料に渡す（reply_direction・key_topics に入れさせる）。
//   12/15 夕 竹内さんの答え（KB 357b2fb6）: 全部募集なしの報告の後のお礼だけの番も同じ締め。→ 当てる範囲を全部募集なし（unavailableReportOf・確認の報告の形）まで広げた。
//   書き手の側の 10/16 のサポートの姿勢（unavailable-ack の方向・見本・禁止）も同じスイッチで同じ締めに差し替える（unavailableAckClose）＝食い違う指示を2つ出さない。
//
// ② SECOND_RANK_WAIT_CLOSE（既定 off・KB P1 fa3c2889）
//   2番手で申込中のお客様が、別の物件か空き待ちかを「検討します」と言った番は「空きを毎日確認＋募集が出たらすぐ連絡」の約束を付ける。
//   この番ではピックアップの約束を付けない。
//   外れの道（会話 a3cc571e・12/14 本番 DB）:
//     会話の status は proposing（申込中ではない）→ brain-core の 2番手の並行（parallelSecond・ec4d5990）は status が申込中の時だけなので立たない。
//     材料に「2番手で申込中」の読みが無いまま、ブレインは next_steps「1月末入居…の物件を引き続き検索する／AIX【物件ピックアップした】で送る」・
//     reply_direction「…家賃を抑えられるお部屋を並行して探す」と決めた（ピックアップの約束）。
//     スタッフの実送信は「スプランディッド難波は2番手のままお申し込みを進めさせて頂きます！！ …空き状況は毎日確認させていただきますので…募集出ましたらすぐにご連絡させていただきます！！」。
//   → こちらの文の番手の読み（parallel-second.latestRankMention＝applied）と、お客様の「検討します」＋空き待ち・別の物件の語で番を見分け、決まった文の1行を渡す。
//   12/15 夕 竹内さんの答え（KB 5e6912d4）: ec4d5990（2番手は並行で別の物件も探す）と両方残す（場面で使い分け）。この1行は「この番の返信の約束」だけを今回の決めに合わせ、
//   並行の探し自体（parallel-second の材料）は消さない＝両方を読める形。
//
// ③ HOLD_NEW_ARRIVAL_PIERCE（既定 off・KB P1 470df100・2026-12-23 作業員W1）
//   保留の番の「引き続き新着で〜お送り」は、送った部屋が刺さっていない時だけ付ける（気に入った部屋を検討中の保留には付けない）。
//   読み（刺さっているか）・文は hold-new-arrival.ts（書き手の型の末尾・注記も同じ読み＝食い違う指示を2つ出さない）。
//
// ④ SECOND_RANK_DECLINE_CONTINUE（既定 off・KB P1 46571924・2026-12-23 作業員W2・台帳 #1464）
//   2番手で申込中のお客様が別に持ち込んだ物件を見送って「引き続きよろしく」と言った番も、② と同じ締め（毎日確認＋進捗あり次第ご連絡・ピックアップの約束なし）。
//   実物 25581（a3cc571e・12/19「少し遠いのでやめときます 引き続きよろしくお願いします」）は ② の語（検討／考え＋空き待ち／別の物件）が無く届かなかった。
//   読み・文は second-rank-decline-continue.ts。② の番は読みが外す（同じ番に2行を出さない）。それ以外の2番手の番は当てない（並行の探し ec4d5990 はそのまま・5e6912d4）。
//
// 守る事: brain-core には行を足さない（既存の1行の末尾につなぐ）。当たらない番・off は空＝off と1文字も変わらない（固定の前置きは変えない＝キャッシュを崩さない）。
// 印: materialMarks.check_partial_ack_close / second_rank_wait_close / hold_new_arrival / second_rank_decline_continue（足した番だけ・字数）
// テスト: npx tsx app/lib/__tests__/decided-turn-close.test.ts
import { stagedOnGlobal } from "./staged-global";
import { isAckOnlyTurn } from "./ack-topic-scope";
import { latestRankMention } from "./parallel-second";
import { checkPartialAckCloseOn as closeOn, unavailableReportOf, DECIDED_ACK_CHECK_LINE, DECIDED_ACK_PICKUP_LINE } from "./unavailable-ack";
import { holdNewArrivalOn, readHoldPierce, holdNewArrivalBrainText } from "./hold-new-arrival";
// ④（46571924）。循環の読み込み（あちらもここの splitTurn 等を読む）: 互いに関数の中でだけ使う
import { secondRankDeclineContinueOn, secondRankDeclineContinueTurn, secondRankDeclineContinueText } from "./second-rank-decline-continue";

type Env = Record<string, string | undefined>;
const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

/** スイッチは unavailable-ack と同じ1つ（書き手の側の差し替えと必ずそろう） */
export const checkPartialAckCloseOn = (env?: Env): boolean => closeOn(env);
export const secondRankWaitCloseOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("SECOND_RANK_WAIT_CLOSE", env);

export type CloseMsg = { sender: string; text: string | null | undefined; created_at: string };

/** 中身の無い通（画像・スタンプ・動画・ファイルだけ・空） */
const NO_CONTENT = /^\s*(?:\[(?:画像|スタンプ|動画|ファイル)\]\s*)*$/;

/** 新しい順の会話から、今のお客様の番（先頭の連続するお客様の通）と、その前のこちらの中身のある通（新しい順）を分ける */
export function splitTurn(newestFirst: ReadonlyArray<CloseMsg>): { customerText: string; staffBefore: CloseMsg[] } {
  const cust: string[] = [];
  let i = 0;
  for (; i < newestFirst.length && newestFirst[i].sender === "customer"; i++) cust.unshift(N(newestFirst[i].text));
  const staffBefore: CloseMsg[] = [];
  for (; i < newestFirst.length; i++) {
    const m = newestFirst[i];
    if (m.sender === "customer") continue;
    if (NO_CONTENT.test(N(m.text))) continue;
    staffBefore.push(m);
  }
  return { customerText: cust.join("\n"), staffBefore };
}

// ═══ ① 一部募集中の報告の後のお礼 ═════════════════════════════════════════════════════════════
/** 物件確認の結果の文（確認した・確認させて頂いた） */
const CHECKED_RE = /確認(?:させて|して|いた)?(?:いただ|頂)?(?:き|け)?(?:まし|ました|た)(?:が|ところ|結果|、)|確認(?:いた|致)しました/;
/** 「〇〇のみ／だけ募集中」 */
const ONLY_AVAILABLE_RE = /(?:のみ|だけ)(?:が|の)?(?:現在)?(?:募集中|募集(?:が|に)?(?:出て|でて)|空(?:き|室)(?:が|と)?(?:ござい|あり|なって|です|となり))/;
/** 「別の間取り・ほかのお部屋は募集中」 */
const OTHER_AVAILABLE_RE = /(?:別|他|ほか)の(?:間取り|お部屋|部屋|号室|階|タイプ)[^。！!\n]{0,20}(?:募集中|募集(?:が|に)?(?:出て|でて)|空(?:き|室)(?:が|と)?(?:ござい|あり|なって))/;

/** こちらの文が「お送り頂いたお部屋は募集なし（別の間取り・お部屋だけ募集中）」の物件確認の報告か */
export function partialVacancyReportOf(staffText: string | null | undefined): boolean {
  const t = N(staffText);
  if (!CHECKED_RE.test(t)) return false;
  return ONLY_AVAILABLE_RE.test(t) || OTHER_AVAILABLE_RE.test(t);
}
/** 12/15 夕（357b2fb6）: 全部募集なしの物件確認の報告（確認した＋募集に出ていない・今ご紹介出来るお部屋が同じ文に無い） */
export function allUnavailableReportOf(staffText: string | null | undefined): boolean {
  const t = N(staffText);
  return CHECKED_RE.test(t) && unavailableReportOf(t);
}
/** お礼の締めを決めの形にする物件確認の報告（一部募集中・全部募集なし） */
export function vacancyNoReportOf(staffText: string | null | undefined): boolean {
  return partialVacancyReportOf(staffText) || allUnavailableReportOf(staffText);
}

/** 報告からお礼の番までの上限（generate-reply の AIX 実行済みの窓と同じ 72時間） */
export const PARTIAL_ACK_WINDOW_MS = 72 * 60 * 60 * 1000;

export type PartialAckInput = { messages: ReadonlyArray<CloseMsg>; hasImage?: boolean; postApply?: boolean; nowMs?: number };
export function checkPartialAckTurn(i: PartialAckInput): boolean {
  if (i.hasImage || i.postApply) return false;
  const { customerText, staffBefore } = splitTurn(i.messages);
  if (!customerText || !isAckOnlyTurn(customerText)) return false;
  const last = staffBefore[0];
  if (!last || !vacancyNoReportOf(last.text)) return false;
  const t = Date.parse(last.created_at);
  const now = i.nowMs ?? Date.now();
  return Number.isFinite(t) && now - t <= PARTIAL_ACK_WINDOW_MS;
}

export const PARTIAL_ACK_HEAD = "【この番の締め（竹内さんの決め 216ef0bb・357b2fb6）】";
// 2026-12-16 作業員W3（統括役の頼み・試験 w3-close-on1 の q637）: on でも reply_direction が「都度確認し、新着が出次第お送りする旨を約束して締める」になり、2つの締めの後ろに新着の約束が残った（印 check_partial_ack_close は届いていた）。「だけ」の禁止では足した形を止められないので、新着の約束を締めに足さない旨を末尾に1文（CHECK_PARTIAL_ACK_CLOSE は本番 off のまま＝既定 off・brain-core の行は増えない）
export const PARTIAL_ACK_TEXT = `
${PARTIAL_ACK_HEAD}直前にこちらが物件確認の結果として「お送り頂いたお部屋は募集に出ていない（全部募集なし、または別の間取り・お部屋だけ募集中）」と返し、お客様はお礼だけを返した番。返信で受けて「${DECIDED_ACK_CHECK_LINE}」と「${DECIDED_ACK_PICKUP_LINE}」の2つで締める（reply_direction と key_topics に入れる・aix は null＝返信の番・竹内さんの決め 216ef0bb・357b2fb6）。「募集に出ましたら新着でお送り」の約束だけ・「はい！！」だけ・内覧や申込の誘いにはしない。「新着が出次第お送り」の約束も締めに足さない（締めは上の2つだけ）。`;

// ═══ ② 2番手で申込中の「検討します」 ═══════════════════════════════════════════════════════════
/** 検討する・考える・迷っている */
const CONSIDER_RE = /検討(?:します|しま|中|させて|して(?:み|い|お)|したい|する)|考え(?:ます|させて|てみ|中|たい)|迷って|悩んで/;
/** 空き待ち・別の物件・見送りの分かれ道 */
const WAIT_OR_ALT_RE = /空き待ち|空くのを待|空き(?:を|が)?待|待つか|待ちます|待とう|(?:時期|入居)[^。\n]{0,10}(?:後ろ|伸ば|延ば|ずら)|見送|別の(?:物件|お部屋|部屋)|他の(?:物件|お部屋|部屋)|ほかの(?:物件|お部屋|部屋)|に(?:する|しよう)か|申し?込むか/;
/** 探す依頼（この時はピックアップの約束が頼まれている＝この1行は出さない） */
const PICKUP_ASK_RE = /探して(?:ください|下さい|ほしい|欲しい|もらえ|頂け|いただけ)|送って(?:ください|下さい|ほしい|欲しい)|紹介して|ピックアップして|(?:他|ほか)にも[^。\n]{0,8}(?:あれば|ありますか|ないですか)/;
/** 2番手の申込の取り下げ（別の場面） */
const CANCEL_RE = /キャンセル|取り下げ|取消|取り消し|辞退/;

export function secondRankConsiderTurnText(customerText: string): boolean {
  const t = N(customerText);
  return CONSIDER_RE.test(t) && WAIT_OR_ALT_RE.test(t) && !PICKUP_ASK_RE.test(t) && !CANCEL_RE.test(t);
}

/** 番手の申込を読むこちらの文の窓（parallel-second の PARALLEL_LOOKBACK_MS と同じ 60日） */
export const SECOND_RANK_LOOKBACK_MS = 60 * 86_400_000;

/** 番手で申込んだ文から申込中のお部屋の名前（取れなければ null） */
export function appliedRoomNameOf(staffText: string | null | undefined): string | null {
  for (const s of N(staffText).split(/[\n。！!？?]+/)) {
    const m = /([^\s、,「」『』()（）:：]{2,30}?)\s*(?:の|は|を|に|も)?\s*[2-9二三]番手/.exec(s.trim());
    if (!m) continue;
    const name = m[1].replace(/^(?:かしこまりました|承知しました|お世話になっております)/, "").trim();
    if (name.length >= 2 && !/^(?:お部屋|こちら|そちら|物件|お客様|申込|お申込み?)$/.test(name)) return name;
  }
  return null;
}

export type SecondRankInput = { messages: ReadonlyArray<CloseMsg>; hasImage?: boolean; nowMs?: number };
export function secondRankWaitTurn(i: SecondRankInput): { hit: boolean; room: string | null } {
  if (i.hasImage) return { hit: false, room: null };
  const { customerText, staffBefore } = splitTurn(i.messages);
  if (!customerText || !secondRankConsiderTurnText(customerText)) return { hit: false, room: null };
  const now = i.nowMs ?? Date.now();
  const recent = staffBefore.filter((m) => { const t = Date.parse(m.created_at); return Number.isFinite(t) && now - t <= SECOND_RANK_LOOKBACK_MS; });
  if (latestRankMention(recent.map((m) => m.text), customerText) !== "applied") return { hit: false, room: null };
  const applied = recent.find((m) => /[2-9二三]番手/.test(N(m.text)));
  return { hit: true, room: appliedRoomNameOf(applied?.text) };
}

export const SECOND_RANK_HEAD = "【この番の締め（竹内さんの決め fa3c2889）】";
export function secondRankWaitText(room: string | null): string {
  const r = room ? `「${room}」` : "申込中のお部屋";
  return `
${SECOND_RANK_HEAD}このお客様は${r}に2番手で申込中で、今の発言は別の物件にするか空き待ちにするかを「検討します」と言った番。返信で受けて、${r}の空き状況は毎日確認させて頂き、募集が出ましたらすぐにご連絡させて頂く約束で締める（reply_direction と key_topics に入れる・お客様が2番手のままでよいと言っていれば2番手のまま進める事も受ける）。この番の返信では別のお部屋をピックアップしてお送りする約束を付けない（next_steps の今すぐの一手にも物件ピックアップ・AIX【物件ピックアップした】を置かない）。2番手の並行の探し（ec4d5990）を止める指示ではない。申込を迫らない。`;
}

// ═══ brain-core の口（1つの式で呼ぶ・印も書く）。off・当たらない番は空 ═══════════════════════════
export type DecidedCloseInput = { messages: ReadonlyArray<CloseMsg>; hasImage?: boolean; postApply?: boolean; nowMs?: number };
export function decidedTurnCloseLine(i: DecidedCloseInput, marks?: Record<string, number> | null, env?: Env): string {
  let out = "";
  try {
    if (checkPartialAckCloseOn(env) && checkPartialAckTurn(i)) {
      out += PARTIAL_ACK_TEXT;
      if (marks) marks.check_partial_ack_close = PARTIAL_ACK_TEXT.length;
    }
    if (secondRankWaitCloseOn(env)) {
      const v = secondRankWaitTurn(i);
      if (v.hit) {
        const s = secondRankWaitText(v.room);
        out += s;
        if (marks) marks.second_rank_wait_close = s.length;
      }
    }
    // ④ 2番手で申込中の「別の物件の見送り＋引き続き」（46571924）。② の番（検討します）は読み（declineContinueTurnText）が外す＝同じ番に2行を出さない
    if (secondRankDeclineContinueOn(env)) {
      const v = secondRankDeclineContinueTurn(i);
      if (v.hit) {
        const s = secondRankDeclineContinueText(v.room);
        out += s;
        if (marks) marks.second_rank_decline_continue = s.length;
      }
    }
    // ③ 保留の番の新着の一言（470df100）。番手の話の番は hold-new-arrival の読みが外す（②と食い違わない）
    if (holdNewArrivalOn(env)) {
      const s = holdNewArrivalBrainText(readHoldPierce({ messages: i.messages, hasImage: i.hasImage, postApply: i.postApply }), env);
      if (s) {
        out += s;
        if (marks) marks.hold_new_arrival = s.length;
      }
    }
  } catch {
    return ""; // 読めない時は今まで通り（材料を足さない）
  }
  return out;
}
