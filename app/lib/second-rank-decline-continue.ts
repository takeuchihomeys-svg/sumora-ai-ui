// app/lib/second-rank-decline-continue.ts — 2番手で申込中のお客様が、別の物件を見送って「引き続き」と言った番の締めの1行（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W2（台帳 #1464・竹内さんの決め 12/23 19:40 KB 46571924 P1「それで進めてお願い。それで」・owner_questions 75e07b09）
//   決め: 2番手で申込中のお客様が別に持ち込んだ物件を見送って「引き続きよろしく」と言った番も、申込中のお部屋の空きを毎日確認＋進捗あり次第ご連絡で締める
//         （別の部屋のピックアップの約束は付けない）。fa3c2889（②「検討します」の番）を広げる形。5e6912d4「検討の番だけ空き確認・それ以外の2番手は並行で探す」の「だけ」にこの番を1つ足す。
//   実物 25581（見張り line_watch_turns・会話 a3cc571e・12/19 13:07 JST・判断 dcdb80df）:
//     お客様「わかりました！ ついてれば魅力的だと思ったんですが 少し遠いのでやめときます 引き続きよろしくお願いします」（持ち込んだソルテラスの見送り）
//     ブレインの方向「ソルテラスの見送りを受け止め、条件に合うお部屋をピックアップして送る約束で締める」→ 下書きもその通り（新着のピックアップの約束）
//     スタッフの実送信「かしこまりました！！ 引き続きスプランディッド難波の2番手ご連絡と他空き部屋の再募集、毎日確認しておりますので進捗あり次第ご連絡させていただきます！！」
//     （12/14 にこちらが「スプランディッド難波は2番手のままお申し込みを進めさせて頂きます！！ …空き状況は毎日確認…募集出ましたらすぐにご連絡」と約束済み）
//   根（根本①・決めたのに届いていない）: 決め fa3c2889（2番手で申込中の「検討します」の番は空きを毎日確認＋すぐ連絡・ピックアップの約束は付けない）は
//     decided-turn-close の SECOND_RANK_WAIT_CLOSE（既定 off）が持つが、番の読み（secondRankConsiderTurnText）は「検討／考え」＋「空き待ち／別の物件／見送」の語が要り、
//     「やめときます／引き続きよろしく」の番に当たらない。断りの決め打ち（generate-reply の withdrawal）がブレインの一手を消したのではない（本質の契約が上で、型は形だけ）。
//   つなぎ: decided-turn-close.decidedTurnCloseLine の ④（② SECOND_RANK_WAIT_CLOSE の隣・brain-core は今の1行のまま＝行を足さない）。
//   スイッチ SECOND_RANK_DECLINE_CONTINUE（段階で読む・既定 off）。off・当たらない番は空＝今と1文字も変わらない。印 materialMarks.second_rank_decline_continue（字数）
//   ② の番（検討します）は読みが外す（secondRankConsiderTurnText）＝同じ番に2行を出さない。それ以外の2番手の番（探す依頼・お礼だけ・物件の問い）は当てない＝並行の探し（ec4d5990）はそのまま。
//   申込の段の会話（isPostApplyStatus）でも外さない＝② と同じ（2番手で申込中の会話は申込の段のことがある・外すと決めがまた届かない）。
//   循環の読み込み（decided-turn-close ⇄ ここ）: 互いの物は関数の中でだけ使う（読み込みの時に値を使わない）
// テスト: npx tsx app/lib/__tests__/second-rank-decline-continue.test.ts
import { splitTurn, appliedRoomNameOf, secondRankConsiderTurnText, SECOND_RANK_LOOKBACK_MS, type CloseMsg } from "./decided-turn-close";
import { latestRankMention } from "./parallel-second";
import { CUST_WITHDRAWAL_RE, SEARCH_END_RE } from "./reply-context";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const secondRankDeclineContinueOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("SECOND_RANK_DECLINE_CONTINUE", env);

const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

/** 物件を見送る＝場面の「返信:断り・キャンセル」と同じ読み（reply-context の CUST_WITHDRAWAL_RE・25581 はここで断りの場面になった）。
 *  探すのを止める・他社で決めた（SEARCH_END_RE）は外す＝この番ではない */
const declinesProperty = (t: string): boolean => CUST_WITHDRAWAL_RE.test(t) && !SEARCH_END_RE.test(t);
/** 探しを続ける（引き続き・またお願い・他のお部屋も） */
const CONTINUE_RE = /引き続き|引きつづき|これからも|また(?:よろしく|宜しく|お願い)|(?:他|ほか)(?:の|も)[^。\n]{0,8}(?:お願い|よろしく|探)/;
/** 申込そのもの・番手の話（申込中のお部屋をやめる・取り下げる番は別の場面） */
const APPLICATION_TALK_RE = /番手|申込|申し込|キャンセル|取り下げ|取消|取り消し|辞退/;
/** 探す・送る依頼（ピックアップの約束が頼まれている＝この1行は出さない・decided-turn-close ② と同じ線） */
const PICKUP_ASK_RE = /探して(?:ください|下さい|ほしい|欲しい|もらえ|頂け|いただけ)|送って(?:ください|下さい|ほしい|欲しい)|紹介して|ピックアップして|(?:他|ほか)にも[^。\n]{0,8}(?:あれば|ありますか|ないですか)/;

/** 申込中のお部屋の名前の頭（「スプランディッド」と「スプランディット」のような書きの揺れを同じに見る＝頭4字） */
const roomHead = (room: string | null): string | null => {
  const r = N(room).replace(/\s+/g, "");
  return r.length >= 4 ? r.slice(0, 4) : null;
};

/** お客様の今の番が「別の物件の見送り＋引き続き」か（申込中のお部屋そのものの話・探す依頼・②の「検討します」の番は外す） */
export function declineContinueTurnText(customerText: string, appliedRoom: string | null = null): boolean {
  const t = N(customerText);
  if (!declinesProperty(t) || !CONTINUE_RE.test(t)) return false;
  if (APPLICATION_TALK_RE.test(t) || PICKUP_ASK_RE.test(t)) return false;
  if (secondRankConsiderTurnText(t)) return false; // ② の番（fa3c2889 の本体）はそちらが持つ
  const h = roomHead(appliedRoom);
  if (h && t.replace(/\s+/g, "").includes(h)) return false; // 申込中のお部屋を見送る番ではない
  return true;
}

export type DeclineContinueInput = { messages: ReadonlyArray<CloseMsg>; hasImage?: boolean; nowMs?: number };
/** 新しい順の会話から、2番手で申込中（こちらの文の番手の読みが applied・60日以内）＋別の物件の見送り＋引き続き の番か */
export function secondRankDeclineContinueTurn(i: DeclineContinueInput): { hit: boolean; room: string | null } {
  if (i.hasImage) return { hit: false, room: null };
  const { customerText, staffBefore } = splitTurn(i.messages);
  if (!customerText) return { hit: false, room: null };
  const now = i.nowMs ?? Date.now();
  const recent = staffBefore.filter((m) => { const t = Date.parse(m.created_at); return Number.isFinite(t) && now - t <= SECOND_RANK_LOOKBACK_MS; });
  if (latestRankMention(recent.map((m) => m.text), customerText) !== "applied") return { hit: false, room: null };
  const applied = recent.find((m) => /[2-9二三]番手/.test(N(m.text)));
  const room = appliedRoomNameOf(applied?.text);
  if (!declineContinueTurnText(customerText, room)) return { hit: false, room: null };
  return { hit: true, room };
}

export const SECOND_RANK_DECLINE_HEAD = "【この番の締め（2番手で申込中・別のお部屋の見送り）】";
/** ブレインの材料の1行（reply_direction・key_topics に入れさせる）。decided-turn-close の ② と同じ形 */
export function secondRankDeclineContinueText(room: string | null): string {
  const r = room ? `「${room}」` : "申込中のお部屋";
  return `
${SECOND_RANK_DECLINE_HEAD}このお客様は${r}に2番手で申込中で、今の発言は別のお部屋を見送り、引き続きのお部屋探しを頼んだ番。返信で受けて、${r}の2番手の進捗と空き状況（他のお部屋の再募集）は毎日確認させて頂いており、進捗あり次第ご連絡させて頂く約束で締める（reply_direction と key_topics に入れる）。この番の返信では別のお部屋をピックアップしてお送りする約束を付けない（next_steps の今すぐの一手にも物件ピックアップ・AIX【物件ピックアップした】を置かない）。2番手の並行の探し（ec4d5990）を止める指示ではない。申込を迫らない。`;
}
