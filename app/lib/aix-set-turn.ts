// app/lib/aix-set-turn.ts — 「AIX をセットした後に来た LINE」を、返信しない番と返信する番に分ける（純関数・DB も LLM も持たない）
//
// 2027-01-02 統括役（台帳 #2307・設計知見 1bc0c0fa）。竹内さん 01/02 18時台:
//   「AIX セットして、で、他に LINE 来ても返信してない部分とかっていうの分かってるんかな。…またずれたりするからさ、そういったところも根本的に理解する必要がある。セットするっていう。」
// 理解の書面:
//   ① 形＝分かれ道。「約束の返信はもう送った・あとは AIX を送るだけ」（＝AIX がセットされている）の間にお客様の LINE が来た時、どちらの手か:
//        お礼・了承だけ → 返信しない（約束を果たす AIX）／質問・物件・条件・別の話が入っている → 返信（AIX はその後）。どちらも最後は AIX に合流する
//   ② 前提＝前: こちらの直前の束に約束の言葉がある。後: その約束を果たす AIX。例外: お客様の返事を待っている約束（「お送りいただければ」「お気に召されましたら」）は開いた約束ではない・催促（まだですか）はお礼ではない
//   ③ 入れ物＝材料の1行（check-promise-flow・pickup-promise-flow・ack-exhausted-reply）は場面ごとに別の網だった → 見分けはここ1つにして、試験の正解・朝の数も同じ物を使う
//   ④ 言い直し＝約束の返信は1回で足りる。お礼にもう一度同じ約束を返すのは不要な返信
// 決め（全部 P1）: 2d0f33cf（10/21 A2・A3）・d9dbb756（12/09）・4caa9324（12/31・条件が揃っていない時も）・11/25 の4つ（①お礼だけ→返信しない・④一言足した→足した所に返信）
// 本番 60日の実送信（2027-01-02 に数えた）: お礼だけ＋約束済み 82番のうち 70番は返信しない（竹内さん本人 13/17）
import { isAckOnlyTurn, isAckOrReviewTurn, isApologyAckTurn, isStampOnlyTurn } from "./ack-topic-scope";
import { staffActsOf } from "./customer-sim-shadow";

/** 約束の種類（果たす AIX が決まっている物だけ） */
export type SetPromiseKind = "pickup" | "check" | "estimate";
export const SET_KIND_JA: Record<SetPromiseKind, string> = { pickup: "物件をピックアップしてお送りする", check: "確認してご連絡する", estimate: "御見積書をお送りする" };
/** 約束を果たす AIX（試験の正解の符号）と、その約束を言うだけの返信の符号 */
export const SET_KIND_AIX: Record<SetPromiseKind, string> = { pickup: "AIX:物件", check: "AIX:property_check_result", estimate: "AIX:estimate_sheet" };
export const SET_KIND_PROMISE: Record<SetPromiseKind, string> = { pickup: "2段:pickup", check: "2段:check", estimate: "2段:estimate" };

/** LINE の絵文字の名前（半角の括弧の短い字・「(emoji)」「(お願いします)」「(Brown bow)」）。数字・問い・円が入る物は絵文字ではない */
const LINE_EMOJI_RE = /\((?![^()\n]*[0-9０-９?？円万駅])[^()\n]{1,24}\)/g;
/** お礼・了承の前後に付く決まり文句（それだけでは話題を足さない） */
const COURTESY_RE = /(?:夜分(?:遅く)?|夜遅く|朝早く|遅く)に(?=(?:大変)?(?:すみません|すいません|申し訳|失礼))|(?:ご)?(?:返信|返事|連絡)?(?:が)?遅く(?:なって|なり)(?:まして)?(?=(?:大変)?(?:すみません|すいません|申し訳))|(?:お忙しい(?:中|ところ)(?:、)?(?:大変)?(?:恐縮|恐れ入り|すみません|申し訳)(?:です|ます|ございません|ありません)?(?:が)?|お手数(?:を)?(?:おかけ)?(?:し|致し|いたし)?(?:まして|て)?(?:大変)?(?:すみません|すいません|申し訳(?:ございません|ありません|ないです)|恐縮です|恐れ入ります)?(?:ます|です)?(?:が)?|(?:すみません|すいません|申し訳(?:ございません|ありません))が|(?:大変)?(?:恐縮|恐れ入り)(?:です|ます)(?:が)?|こちらこそ|引き続き|何卒|どうぞ|どうか|とっても|とても|本当に|ほんとに|いつも|色々と?|いろいろと?|ご丁寧に|ご協力|ご対応|ご連絡|わざわざ|早速|お世話になっております)/g;

/** 絵文字の名前と決まり文句を外した字（外した結果が空なら絵文字・決まり文句だけの番） */
export function ackCore(text: string | null | undefined): string {
  return String(text ?? "").normalize("NFKC").replace(LINE_EMOJI_RE, " ").replace(/は[ー〜ぁ]+い/g, "はい").replace(/おねがい/g, "お願い").replace(COURTESY_RE, "").replace(/^[\s　、。,.]+|[\s　、,]+$/g, "").trim();
}
/**
 * 純粋なお礼・了承だけの番か。スタンプ・絵文字だけの番も入れる。
 * 謝り＋了承（「遅くにすみません。よろしくお願いします」）は apology で分ける: 探す約束の後は了承と同じ（竹内さん 9/11）・確認の約束の後は「一言足した」（11/25 の④＝返信）
 */
export function pureAckOf(text: string | null | undefined): { ack: boolean; apology: boolean } {
  const raw = String(text ?? "").normalize("NFKC").trim();
  if (!raw) return { ack: false, apology: false };
  if (isStampOnlyTurn(raw)) return { ack: true, apology: false };
  const core = ackCore(raw);
  if (!core) return { ack: /\(/.test(raw) || /\p{Extended_Pictographic}/u.test(raw) || /こちらこそ/.test(raw), apology: false };
  if (!core.replace(/[\p{Extended_Pictographic}\u{200D}\u{FE0F}\u{1F3FB}-\u{1F3FF}\s]/gu, "")) return { ack: true, apology: false }; // 絵文字だけ
  if (isAckOnlyTurn(core) || (isAckOrReviewTurn(core) && !/検討/.test(core))) return { ack: true, apology: false }; // 「検討します」は受けの返信をする番（60日の実送信 25676・q029）
  if (isApologyAckTurn(core)) return { ack: true, apology: true };
  return { ack: false, apology: false };
}

/** 約束の語の足し（2027-01-02 見張りの実物 14129・12048: 代表への割引の確認・ご案内できる日の確認は staffActsOf の網の外だった）。「管理会社に〜確認」「代表に〜確認・交渉」「内覧・ご案内できる（日）か確認」「初期費用・見積を〜お送り・作成」 */
const EXTRA_PROMISE_RE: Partial<Record<SetPromiseKind, RegExp>> = {
  // 済んだ形（「交渉させていただきました」「ご案内日確認致しましたところ」）は約束ではない＝下の DONE_RE.check で閉じる
  check: /(?:代表|管理会社|オーナー|大家|貸主)[^。！!\n]{0,30}(?:確認|交渉)(?:を)?(?:させて|致し|いたし)|(?:内覧|内見|ご案内)[^。！!\n]{0,14}確認(?:を)?(?:させて|致し|いたし)|(?:家賃|賃料|初期費用|敷金|礼金)[^。！!\n]{0,12}交渉(?:を)?(?:させて|致し|いたし)/,
  estimate: /(?:初期費用|見積)[^。！!\n]{0,20}(?:お送り|作成)(?:を)?(?:し|させて|致し|いたし)[^。！!\n]{0,10}(?:ます|頂きます|いただきます)/,
};
/** お客様の動きを待っている約束（条件つき）＝まだ開いていない: 同じ文に「お送り頂けましたら・頂きますと・確定しましたら・お気に召されましたら」がある */
const WAIT_CUSTOMER_RE = /(?:お送り|お申し付け|ご連絡|ご返信|ご返答|教えて|お知らせ|ご記入|フォーマット|ご確認|お選び|ご希望)[^。！!\n]{0,12}(?:いただけ|頂け|いただき次第|頂き次第|ましたら|頂いた(?:ら|際)|いただいた(?:ら|際)|(?:頂|いただ)きますと)|お気に召(?:され|し)|(?:確定|決まり|決定|分かり|わかり)(?:し)?ましたら|(?:ご希望|ご興味|気になる)[^。！!\n]{0,14}(?:でしたら|ましたら|あれば)/;
/** もう果たした文（「ピックアップさせて頂きました」「確認させて頂きましたところ」「御見積書となります」）＝その種類の約束は閉じる */
const DONE_RE: Record<SetPromiseKind, RegExp> = {
  pickup: /ピックアップ(?:させて(?:頂|いただ)き|いたし|致し|し)ました|🌟/,
  check: /(?:確認|交渉)(?:を)?(?:させて(?:頂|いただ)き|いたし|致し|し|取れ|出来|でき)まし(?:た|て)|確認が(?:取れ|出来|でき)|(?:現在|只今)募集中|募集(?:ストップ|終了)|お申し?込みが入/,
  estimate: /見積(?:書|もり|り)?[^。！!\n]{0,12}(?:となります|になります|でございます|同封|(?:お送り|作成)(?:させて(?:頂|いただ)き|いたし|致し|し)ました)/,
};
/** 約束ではない文（お客様に探し始めをお勧めする・「お待たせ致しました」＝前の約束をまとめて果たした） */
const NOT_PROMISE_RE = /お部屋探し(?:いただ|頂)く|(?:お勧め|おすすめ|オススメ)(?:いたします|致します|します)/;
const WAITED_RE = /お待たせ(?:致し|いたし|し)ました/;
/** お客様への問い・お願いが同じ束にある（「どちらのエリアか教えて頂けましたら」）＝お礼だけでは答えになっていない（この部品は口を出さない） */
const ASK_CUSTOMER_RE = /(?:でしょうか|ですか|ますか|ませんか)\s*[？?！!。\n😊😌]|(?:でしょうか|ですか|ますか)$|教えて(?:頂|いただ)|お聞かせ(?:頂|いただ|下さ|くださ)|ご(?:返信|返答|記入)(?:頂|いただ|下さ|くださ)/;
/** 直前のこちらの束の、もう開いている約束の種類（文の順に見る・お客様待ちの文は外す・果たした文で閉じる） */
export function openPromisesOf(staffBurst: string | null | undefined): SetPromiseKind[] {
  const out = new Set<SetPromiseKind>();
  for (const s of String(staffBurst ?? "").split(/(?<=[。！!？?\n])/)) {
    if (!s.trim()) continue;
    if (WAITED_RE.test(s)) out.clear();
    const acts = staffActsOf(s), wait = WAIT_CUSTOMER_RE.test(s) || NOT_PROMISE_RE.test(s);
    for (const [k, act] of [["pickup", "pickup_promise"], ["check", "check_promise"], ["estimate", "estimate_promise"]] as const) {
      if (DONE_RE[k].test(s)) out.delete(k);
      else if ((acts.has(act) || EXTRA_PROMISE_RE[k]?.test(s)) && !wait) out.add(k);
    }
  }
  return [...out];
}
export function asksCustomerOf(staffBurst: string | null | undefined): boolean { return ASK_CUSTOMER_RE.test(String(staffBurst ?? "")); }

export type AixSetTurn = {
  /** お礼・了承だけで、こちらの直前の束に開いた約束がある＝返信せず約束を果たす AIX の番 */ noReply: boolean;
  /** 開いている約束 */ promises: SetPromiseKind[];
  /** 純粋なお礼・了承だけか */ ack: boolean;
  /** 謝り＋了承か */ apology: boolean;
  /** 直前の束にお客様への問いがある（お礼だけでは答えになっていない＝noReply にしない） */ asked: boolean;
};
/** 会話（新しい順）から: お客様の今の連投と、その直前のこちらの束。本番（aix-set-ack）も試験の正解（ack-set-gold）もここだけを使う */
export function aixSetTurnOfMessages(newestFirst: ReadonlyArray<{ sender: string; text: string | null }>): AixSetTurn | null {
  const cust: string[] = [], staff: string[] = [];
  let i = 0;
  while (i < newestFirst.length && newestFirst[i].sender === "customer") cust.unshift(String(newestFirst[i++].text ?? ""));
  while (i < newestFirst.length && newestFirst[i].sender !== "customer") staff.unshift(String(newestFirst[i++].text ?? ""));
  const c = cust.join("\n").trim();
  if (!c || !staff.length) return null;
  return aixSetTurnOf({ customerText: c, hasImage: /\[(?:画像|動画|ファイル)\]/.test(c), staffBurst: staff.join("\n") });
}
/** 今の番（お客様の連投の全部の字・画像の有無）と、直前のこちらの束から */
export function aixSetTurnOf(o: { customerText: string | null | undefined; hasImage?: boolean; staffBurst: string | null | undefined }): AixSetTurn {
  const a = pureAckOf(o.customerText);
  const promises = openPromisesOf(o.staffBurst);
  const ack = a.ack && !o.hasImage;
  const open = a.apology ? promises.filter((p) => p === "pickup") : promises; // 謝り＋了承は、探す約束の時だけ了承と同じ
  const asked = asksCustomerOf(o.staffBurst);
  return { noReply: ack && open.length > 0 && !asked, promises: open, ack, apology: a.apology, asked };
}
