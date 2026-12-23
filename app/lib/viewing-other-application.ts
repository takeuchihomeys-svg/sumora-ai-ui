// app/lib/viewing-other-application.ts — 他の方の申込がすでに入っている部屋の内覧の依頼は、案内の前に確認（VIEWING_CHECK_OTHER_APPLICATION・既定 off）
//
// 竹内さんの決め（2026-12-22〜23・KB P1 b474e476）: 他の方の申込がすでに入っている（1番手が入っている等）部屋に内覧を頼まれた時は、
//   すぐ内覧の案内（viewing_invite）にせず、まず「内覧できるか確認します」の確認を挟む。確認の結果が出てから案内する。
//
// なぜ届いていなかったか（作業員W1 12/23・台帳 #1432・見張り 25033・試験 q671）＝根本の3つの ③（古い決まりが上書き）＋ ①（決めの道が無い）:
//   材料は届いていた（直前のスタッフの文「現在お申し込みが一件入っておりますが、募集中との事です」は会話の中・ブレインも読める）。
//   LLM は viewing_invite を選び、決まった手順の「まず確認」（viewing-check-first.viewingCheckFirst → two-stage の viewing_check）は2つの古い門で外れた:
//     (a) 6巡目 10/07 VIEWING_CHECK_VACATING_ONLY（既定 on）: 確認を挟むのは退去予定のお部屋だけ・今見られる部屋は内覧誘導
//         ＝申込が入っている部屋は「退去予定ではない」ので内覧誘導に倒れる（申込が入っている場合は決めに無かった）
//     (b) 3巡目: 日時の返事（day_only）は AIX【内覧調整】を直接。お客様の「内覧も可能でしょうか？」は日の語が無いのに
//         classifyCustomerDateReply が day_only と読む（「可能でしょうか」の問いの形）＝日時の指定でないのに確認を挟まない
//   b474e476 にはコードの道が無かった（KB 246945a7 の「決めが届かない」19番の1つ）。
//
// 直し方: viewingCheckFirst（退去予定の門・日時の門）は変えない。他の方の申込が入っている時だけ、その2つの門の前に確認を挟む印を
//   two-stage に渡す（two-stage は viewing_check の約束の文を「申込が入っているので内覧可否含め確認」にする・出所の字は今と同じ viewing_check）。
//   brain-core は呼び出しの1行だけ（KB ac338e01）。スイッチが off の時は最初の1行で null＝今と1文字も変わらない。
//
// 日時を言った依頼（竹内さんの決め 12/23 20:10・KB P1 6e51c279「両方それでお願い」）: 「8日って行けますか」「12/20の14時に内覧できますか」も、
//   申込が入っている部屋は案内の前に確認を挟む（日時の門の前）。理由は日時の有無で変わらない＝内覧そのものができるかを先に確かめる。
//   「8日って行けますか」は台帳の内覧の流れでは希望にならない（内覧の語が無い・stage none・reply none）ので、日時の語＋行く・見る・内覧の語でも依頼と読む。
//   申込の話が無い部屋の日時の返事は今まで通り（AIX【内覧調整】を直接・ここは null）。
//
// 守る線（当てない番）:
//   ・退去予定のお部屋（vacating=true）＝今までの退去予定の道（退去予定の文・退去予定日の直接の答え）のまま
//   ・こちらの申込の進み（「2番手にてお申し込みさせていただきます」）・否定（「お申込は入っておりません」）・仮定（「入り次第」「入っていれば」）
//   ・申込の話の後（同じ通の中も）に こちらが内覧できると伝えた／ご案内すると言った／申込がキャンセル・流れた（q569 の守り）
//   ・物件を並べた一覧（「・」の行が2つ以上）の中の「※ お申込みが入っております」＝どの部屋に内覧を頼まれたか文では決まらない
//   ・72時間より前の申込の話
//
// スイッチ: VIEWING_CHECK_OTHER_APPLICATION（既定 off・switch-stage の名簿）。印: materialMarks.viewing_other_application（当たった番だけ）
// テスト: npx tsx app/lib/__tests__/viewing-other-application.test.ts
import { stagedOnGlobal } from "./staged-global";
import { VIEWING_CHECK_PROMISE_RE } from "./viewing-check-first";

type Env = Record<string, string | undefined>;

export const viewingOtherApplicationOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("VIEWING_CHECK_OTHER_APPLICATION", env);

/** 申込の話を見る時間（申込の話から今回のお客様の連投の最初まで） */
export const OTHER_APPLICATION_WINDOW_MS = 72 * 3600_000;

const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

/** 「お申し込みが一件入っております」「お申込みが入ってしまい」「お申込みが入りましたので」 */
const APP_IN_RE = /(?:お?申し?込み?|お?申込)(?:が|は|も)?[^\n。！!？?]{0,8}?(入って|入り|入った|はいって)/g;
/** 入って／入り の直後の否定・仮定（「入っておりません」「入っていない」「入っておらず」「入り次第」「入っていれば」「入ったら」） */
const APP_IN_NEG_AFTER_RE = /^(?:[^\n。！!？?]{0,3}(?:ませ|ない|おらず|なかっ)|い?れば|たら|ても|次第)/;
/** 「1番手でのお申し込みが入って」「2番手以降でのお申込」「2番手までお申込みが入っている」（保証会社の2番手は申込の語が続かない） */
const RANK_RE = /([1-9一二三])\s*番手(まで|以降)?(?:で|の|にて)*[^\n。！!？?]{0,4}?(?:お?申し?込)/;
/** 「他の方のお申込み」「先行のお申込」 */
const OTHER_PARTY_RE = /他の(?:方|お客様)(?:の|が|から)[^\n。！!？?]{0,8}(?:お?申し?込)|先行(?:して)?の?(?:お?申し?込)/;
/** こちら（このお客様）の申込の進み（aix-new-pickers.OWN_APPLICATION_PROGRESS_RE の申込の形＋「〇〇さんのお申込」） */
const OWN_APPLICATION_RE = /(?:お?申し?込み?|お?申込)(?:させて|しました|します|頂き|いただき|頂い|いただい|ありがとう)|(?:さん|様)(?:の|が)[^\n。！!？?]{0,6}(?:お?申し?込)|受付番手|お?部屋止め/;
/** 申込の話の後で「内覧できる」が分かった・こちらが案内すると言った・申込が無くなった（同じ通の中も） */
const CLEARED_RE = /(?:ご案内|ご内覧|内[覧見])(?:可能|出来|でき)(?:です|となります|ます|な(?:お部屋|状態))|即日(?:ご案内|ご内覧|内[覧見])|退去済|内[覧見]開始(?:して|しており)|ご案内させて(?:頂|いただ)きます|(?:申し?込|申込)[^\n。！!？?]{0,12}(?:キャンセル|流れ|取り下げ|取消|取り消|白紙|無くな|なくな)|キャンセルとなり|再度募集/;
/** 日時の語（今回のお客様の発言に日時がある＝日時の指定。今の決まり＝AIX【内覧調整】を直接） */
const DATE_WORD_RE = /[0-9]{1,2}\s*[\/月日時]|明日|明後日|あさって|今日|本日|今週|来週|再来週|週末|土日|平日|[月火水木金土日]曜|午前|午後|夕方|[0-9]{1,2}:[0-9]{2}/;
const DATE_REPLIES = new Set(["date_time", "day_pick", "day_only", "ask_back"]);
/** 日時と一緒に言う「行く・見る・内覧」（「8日って行けますか」＝台帳の流れでは希望にならない日時の依頼） */
const VISIT_RE = /行け|いけ|行き|いき|伺え|伺い|見に|見れ|見られ|見せ|内[覧見]|案内|見学/;

export type OtherApplicationMention = {
  /** 書き手に渡す言い方（「1番手でのお申し込みが入っております」） */
  phrase: string;
  /** 当たった字（テスト・ログ用） */
  hit: string;
};

/** 1通のこちらの発言から、他の方の申込が入っている話を読む（無ければ null）。一覧（「・」の行が2つ以上）・こちらの申込の進み・否定・仮定は読まない */
export function otherApplicationMention(text: string | null | undefined): OtherApplicationMention | null {
  const t = nfkc(text);
  if (!/申し?込|申込/.test(t)) return null;
  if (t.split("\n").filter((l) => /^\s*[・･]/.test(l)).length >= 2) return null;
  for (const s of t.split(/\n|(?<=[。！!？?])/)) {
    if (OWN_APPLICATION_RE.test(s)) continue;
    const rank = s.match(RANK_RE);
    if (rank) {
      const n = /[1一]/.test(rank[1]) ? 1 : /[2二]/.test(rank[1]) ? 2 : /[3三]/.test(rank[1]) ? 3 : Number(rank[1]);
      // 「N番手まで…入っている」＝N人／「N番手での…入って」＝N番手が入っている／「N番手(以降)での申込(可能・となります)」＝このお客様が N番手＝前に N-1人
      const entered = /^[^\n。！!？?]{0,10}?(?:入って|入り|入った|はいって)/.test(s.slice((rank.index ?? 0) + rank[0].length));
      const others = rank[2] === "まで" || (entered && rank[2] !== "以降") ? n : n - 1;
      if (others >= 1) {
        const phrase = rank[2] === "まで" || others >= 2 ? `${others}番手までお申し込みが入っております` : "1番手でのお申し込みが入っております";
        return { phrase, hit: rank[0] };
      }
      // 「1番手でのお申込みとなります」＝前に誰もいない（他の方の申込の話ではない）→ この文の残りの形を見る
    }
    APP_IN_RE.lastIndex = 0;
    for (let m = APP_IN_RE.exec(s); m; m = APP_IN_RE.exec(s)) {
      const after = s.slice(m.index + m[0].length);
      if (APP_IN_NEG_AFTER_RE.test(after)) continue;
      const one = /(?:一|1)\s*件/.test(m[0]);
      return { phrase: one ? "1番手でのお申し込みが入っております" : "他の方のお申し込みが入っております", hit: m[0] };
    }
    const op = s.match(OTHER_PARTY_RE);
    if (op && !/(?:ませ|ない|おらず)/.test(s.slice((op.index ?? 0) + op[0].length, (op.index ?? 0) + op[0].length + 14))) return { phrase: "他の方のお申し込みが入っております", hit: op[0] };
  }
  return null;
}

export type ViewingOtherApplicationInput = {
  /** ブレインの今の AIX（viewing_invite の時だけ見る） */
  finalAix: string | null | undefined;
  /** 退去予定日の直接の答え（viewingDateAnswer）。あれば今までの退去予定の道（brain-core は値をそのまま渡す） */
  dateAnswer: unknown;
  /** 台帳の内覧の流れ（brainLedger.facts.viewingFlow） */
  flow: { stage: string; currentReply: string | null; currentWish: boolean } | null | undefined;
  /** 退去予定か（viewingRoomVacating の答え・または真偽）。退去予定は今までの退去予定の道のまま */
  vacating?: boolean | { vacating: boolean } | null;
  /** 今回のお客様の連投（unrepliedTurn.text） */
  turnText: string | null | undefined;
  /** 会話（古い順） */
  messagesOldestFirst: ReadonlyArray<{ sender: string; text?: string | null; created_at: string }>;
};
export type ViewingOtherApplication = { phrase: string; hit: string; mentionAt: string; /** お客様が日時を言った（6e51c279） */ dateAsked: boolean };

/**
 * 内覧の依頼（日時なし）の番で、そのお部屋に他の方の申込が入っている話が直前（72時間以内・まだ内覧できると伝えていない）にあるか。
 *   あれば two-stage が viewing_check の約束（申込が入っているので内覧可否含め確認）にする。off・当たらない番は null。
 */
export function viewingOtherApplicationFor(i: ViewingOtherApplicationInput, markSink?: Record<string, number> | null, env: Env = typeof process !== "undefined" ? process.env : {}): ViewingOtherApplication | null {
  if (!viewingOtherApplicationOn(env)) return null;
  if ((env.VIEWING_CHECK_FIRST ?? "").toLowerCase() === "off") return null;
  if (i.finalAix !== "viewing_invite" || i.dateAnswer || !i.flow) return null;
  if (i.flow.stage !== "none" && i.flow.stage !== "wished") return null;
  const vacating = typeof i.vacating === "object" && i.vacating ? i.vacating.vacating : i.vacating;
  if (vacating === true) return null;
  const turnText = nfkc(i.turnText);
  const dateReply = !!i.flow.currentReply && DATE_REPLIES.has(i.flow.currentReply);
  const dateVisit = DATE_WORD_RE.test(turnText) && VISIT_RE.test(turnText);
  // 内覧の依頼: 台帳の今回の希望・日時の返事（6e51c279＝日時を言っても挟む）・日時＋行く／見るの語
  if (!i.flow.currentWish && !dateReply && !dateVisit) return null;
  const dateAsked = i.flow.currentReply === "date_time" || i.flow.currentReply === "day_pick" || ((dateReply || dateVisit) && DATE_WORD_RE.test(turnText));
  const msgs = i.messagesOldestFirst;
  let k = msgs.length;
  while (k > 0 && msgs[k - 1].sender === "customer") k--;
  if (k === msgs.length) return null;
  const turnAt = Date.parse(msgs[k].created_at);
  let found: ViewingOtherApplication | null = null;
  for (let j = 0; j < k; j++) {
    const m = msgs[j];
    if (m.sender === "customer") continue;
    const text = nfkc(m.text);
    const hit = otherApplicationMention(text);
    if (hit && (!Number.isFinite(turnAt) || turnAt - Date.parse(m.created_at) <= OTHER_APPLICATION_WINDOW_MS)) found = { ...hit, mentionAt: m.created_at, dateAsked };
    if (found && CLEARED_RE.test(text) && !VIEWING_CHECK_PROMISE_RE.test(text)) found = null;
  }
  if (found && markSink) markSink.viewing_other_application = 1;
  return found;
}

/** two-stage の viewing_check の約束の方向（他の方の申込が入っている時）。実送信の形は 25033 のスタッフの文 */
export function viewingOtherApplicationDirection(a: { phrase: string; dateAsked?: boolean }): string {
  if (a.dateAsked) return `お客様が日時を言って内覧を希望しているが、そのお部屋には他の方のお申し込みがすでに入っている（${a.phrase}）。その日時での内覧の案内（日程の確定・候補日）はまだせず、お申し込みが入っている事を伝えたうえで、ご希望の日時も含めて内覧できるか（内覧の可否）を確認すると約束する返信にする（実際の送信の形「かしこまりました！！\n${a.phrase}ので、内覧可否含め確認させていただきます！！」・ご希望の日時に内覧できるとは書かない・別の候補日は出さない）`;
  return `お客様が内覧を希望しているが、そのお部屋には他の方のお申し込みがすでに入っている（${a.phrase}）。候補日はまだ出さず、お申し込みが入っている事を伝えたうえで、内覧できるか（内覧の可否）を確認すると約束する返信にする（実際の送信の形「かしこまりました！！\n${a.phrase}ので、内覧可否含め確認させていただきます！！」・内覧できるとは書かない・候補日・日時は書かない）`;
}
