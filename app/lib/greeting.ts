// app/lib/greeting.ts
// G30（2026-09-08）: 冒頭挨拶の決定論化（生成・後処理・検査の三者同名）。
// G31（2026-09-09）: 挨拶行（接触の事実）と開口語（顧客メッセージの意味）の二層分離。
// G32（2026-09-09 Fable5 じゅにあ事例・竹内方針）: 「お待たせ致しました」を返信から全廃。
//   ・自動返信へ移行するため「返信を待たせた」という前提が消える。経過時間は挨拶の根拠にしない（audit にのみ残す）。
//   ・挨拶行 = first（真の初回）／late_apology（顧客が結果を催促）／standard（当日未挨拶: 〇〇さんお世話になっております）／none（当日挨拶済み）＋夜間接頭辞。
//   ・開口語 = classifyCustomerResponse の kind から（依頼・条件・断り→かしこまりました／了承・感想→はい／情報質問・結果報告→なし）。
//   ・二層は standard→開口語 のみ（正解: お世話に→かしこまりました 54／→はい 9。お待たせ→開口語 0／はじめまして→開口語 0）。
//   ・「お待たせ致しました／お待たせいたしました／お待たせしました」は禁止語: 後処理 stripWaited で文節ごと除去、final-check BANNED_WORD で block。
//   ・生成（buildGreetingNote）・後処理（enforceOpening）・検査（final-check ⑦）・保存（toGreetingLite）が同じ GreetingDecision を参照する（四者同名）。
import { canonOf } from "./validate-reply";
import { isYesNoConfirmQuestion } from "./opener-question";
import { jstDayStartMs } from "./jst-date"; // 2026-09-12 竹内方針D: JST の日付計算は jst-date に一本化
import type { CustomerResponseKind, SubstanceKind } from "./reply-context"; // type-only（実行時の循環 import なし）
import { isConditionFormMessage, isApplyGuideThinking } from "./reply-context"; // reply-context は greeting を import しない（循環なし）
// 2026-09-17 竹内（Hina 事例）: 了承＋こちらが既に言ったことの後押しは「はい」（依存ゼロの純関数モジュール）
import { resolveAckPush } from "./opener-ack-push";
import { isPropertyShareNoAsk, isViewingDayNotice, VIEWING_DAY_NOTICE_REPLY } from "./reply-subscene"; // reply-subscene は greeting を import しない（循環なし）
import { countsAsTalkOrGreeting, applyDailyGreeting } from "./daily-greeting"; // daily-greeting は import なしの純関数（循環なし）
import { stripHeadTimeGreeting, timeGreetingEnabled } from "./time-greeting"; // time-greeting は daily-greeting だけを import（循環なし）

/** お客様が条件フォームを送ってくれた時の感謝の1文（竹内 2026-09-12・あや事例。スタッフ実送信の型） */
export const CONDITION_FORM_THANKS = "ご条件お送り頂きありがとうございます😊！！";
const CONDITION_FORM_THANKS_RE = /ご?条件[^\n。！!]{0,8}お送り(?:頂|いただ)き[^\n。！!]{0,4}ありがとう|ご(?:入力|記入)(?:頂|いただ)き[^\n。！!]{0,4}ありがとう/;
/**
 * その書き出しが「条件フォームへの感謝」か（**この仕組みが自分で足した行**か）。
 *
 * 2026-09-21 竹内「最終チェックの部分でかしこまりましたで文送る指摘あるのに改善されていない。
 *   これなら最終チェックの意味がない。なぜかしこまりましたにへんこうできていなかったのか」
 *   → final-check が間に合わなかったのではない。**2つの仕組みが正面衝突**していた:
 *       enforceOpening（下）… 条件フォームを受けたら先頭に必ずこの1文を足す（竹内 2026-09-12 あや事例）
 *       final-check の CONDITION_OPENING … 条件提示の場面は「かしこまりました！！」一択と指摘する
 *     後処理が必ず勝つので、指摘は**永久に直らない**（毎回出る雑音になる）。
 *   → 検査の側で「自分が足した行」を免除する（設計知見「同じ事実について書くなと書けを別の場所から渡さない」）。
 *
 * 実送信（直近180日・条件フォーム直後の返信137件・scripts/audit-opening-closing-newline.ts）:
 *   はじめまして（初回）62.0% ／ 〇〇お送り頂きありがとうございます系 20%前後 ／ かしこまりました 8.8%
 *   ＝ **どちらも「一択」にできる形ではない**。だから片方を消すのではなく、衝突だけを外す。
 */
export function isConditionFormThanksOpening(head: string | null | undefined): boolean {
  return CONDITION_FORM_THANKS_RE.test((head ?? "").split("\n")[0] ?? "");
}

export type GreetingKind = "first" | "late_apology" | "standard" | "none";
export type OpenerKind = "kashikomari" | "hai" | "none";

export const OPENER_TEXT: Record<OpenerKind, string> = { kashikomari: "かしこまりました！！", hai: "はい！！", none: "" };
export const OPENER_JA: Record<OpenerKind, string> = {
  kashikomari: "「かしこまりました！！」", hai: "「はい😊！！」", none: "開口語なし（本題・回答・目的語付きの受領お礼から）",
};

/** 監査値。決定には一切使わない（週次 SQL で「待たせた時間 × 冒頭」の分布を見るためだけに保存） */
export type GreetingAudit = {
  waitedMs: number | null;
  originCreatedAt: string | null;
  originTextHead: string | null;
  alreadyGreetedToday: boolean;
  customerKind: CustomerResponseKind | null;
  isDeliverableReply: boolean;
};

export type GreetingDecision = {
  kind: GreetingKind;
  /** 挨拶行（夜間接頭辞込み）。"" = 挨拶行なし */
  openingLine: string;
  /** @deprecated = openingLine（final-check.expectedOpening・既存ログ互換） */
  opening: string;
  nightPrefix: string;
  /** 挨拶行を後処理で確定差し込みするか（first / late_apology / 夜間 = true） */
  enforce: boolean;
  /** 開口語（挨拶行の次、または先頭） */
  opener: OpenerKind;
  /** 許容する開口語。LLM 生成がこの集合内なら尊重、外なら opener に置換（none なら除去）。足すことはしない */
  openerAllowed: OpenerKind[];
  openerReason: string;
  reason: string;
  audit: GreetingAudit;
  /** お客様が条件フォーム（①〜⑧）を送ってくれた → 開口語の代わりに「ご条件お送り頂きありがとうございます😊！！」（初回は挨拶行が兼ねるので false） */
  conditionFormThanks?: boolean;
  /**
   * 2026-09-18 竹内（ゆうこ事例）: お客様の質問に答える場面では、開口語を**返信の中身**で決め直す
   * （その場で答える→「はい」／これから動く→「かしこまりました」）。enforceOpener が classifyReplyBody で使う
   */
  openerBodyRule?: boolean;
  /**
   * 2026-10-02: 竹内さんが場面を名指しで決めた開口語（みく事例＝申込の案内の後の迷いは かしこまりました／Hina 事例＝了承＋後押しは はい／
   * 条件フォーム／はじめまして・催促の謝罪）。これが true の時だけ、出口（enforceOpener）が書いてある はい⇔かしこまりました を入れ替える。
   * false（実データの割合で決めた場面）は、書いてある開口語を入れ替えない（人の実送信 46通を書き換えていたため・enforceOpener の注記）
   */
  openerStrict?: boolean;
  /**
   * 2026-10-02 ⑫: この LINE で最初の返事だが、お客様が以前のやり取りを示している（「お世話になっております」「以前お世話になった」）→
   * 挨拶は「〇〇さんお世話になっております！！」で、LLM が書いた初回の自己紹介（はじめまして…鈴木と申します）も剥がす（enforceOpening）
   */
  stripFirstIntro?: boolean;
  /**
   * 2026-12-24 作業員W1（竹内さんの決め KB ed425c2f・RETURNING_OPENING_WIDE）: 以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事＝
   * 「〇〇さんお久しぶりです！！⏎お世話になっております！！」。LLM が書いた「お久しぶりです・ご無沙汰しております」の頭の行も剥がす（enforceOpening・重ねない）
   */
  returningLong?: boolean;
  /**
   * 2026-10-02 夜 竹内さん「かしこまりましたとか違う」（ゆいと「内見はできない感じってことですかね？」）: お客様の発言がこちらの言った事・状況の確かめの質問。
   * この時は、本文がこれから動く引き受け（ピックアップ・お送り・確認させて 等）でない限り「かしこまりました」を置かない（enforceOpener が外す）。
   * 人の手打ち 180日の確かめの質問 41通: 本題から 28・はい 8・かしこまりました 5（5通とも本文はピックアップ・見積書を送る引き受け）
   */
  openerConfirmQuestion?: boolean;
  /**
   * 2026-10-07 7巡目: お客様は物件（URL・画像）を送ってきただけで問い・依頼の言葉が無い（reply-subscene.isPropertyShareNoAsk）。
   * 人の手打ち 90日でこの番を「かしこまりました」で始めたのは 37番中2番（5%）＝注記で「かしこまりました」で始めないと渡す（出口では書き換えない）
   */
  propertyShareNoAsk?: boolean;
  /** 2026-10-07 7巡目: 内覧当日の連絡（遅れる・向かっている・付き添い・問いなし）＝返事は「かしこまりました！！⏎お気をつけてお越しください😌！！」の2行（人 12/17） */
  viewingDayNotice?: boolean;
};

/**
 * 2026-10-02 ⑫（YUMA の繰り返しの実送信テスト・再生 first_contact_05「お世話になっております。まだ家探ししてるのですが、相談よろしいでしょうか？」に
 *   初回の「はじめまして😊！！…担当させて頂きます鈴木と申します」を付けた）: この LINE での最初のお客様の発言が以前のやり取りを示すか。
 * 線（240日・scripts/audit-first-greeting-returning.ts）: 会話の最初のお客様の発言にこの語がある 25会話で、スタッフの最初の返事の冒頭は
 *   お世話になっております 17・はじめまして 2（どちらも「〜様から紹介いただきました」＝初めての人・もう1件は語が「お世話になっております」だけ）・その他 6（はじめましてではない）。
 * 紹介・はじめましての語があれば初めてのお客様として扱う（当てない）
 */
export function isReturningCustomerOpening(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  if (!t.trim() || /紹介|はじめまして|初めまして/.test(t)) return false;
  return /お世話になって(?:おります|ます|います)|お世話になりました|以前(?:に)?(?:こちら|お世話|お願い|契約|ご対応|やり取り|連絡|相談)|前回(?:は|も)?(?:お世話|ご対応|対応|契約)/.test(t);
}

type SwEnv = Record<string, string | undefined>;
/** 段の表で読む既定 off のスイッチ（画面からも読まれる lib なので switch-stage を import せず __switchStagedOn の口・無ければ env の =on） */
const readOffStaged = (name: string, env: SwEnv): boolean => {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: SwEnv, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
};
/**
 * 2026-12-24 作業員W1（竹内さんの決め KB ed425c2f「以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事は『〇〇さんお久しぶりです！！ お世話になっております！！』・名乗りは付けない」）:
 *   久しぶりの印（ご無沙汰・お久しぶり・以前借りた・前回契約した 等）。isReturningCustomerOpening の印（お世話になっております・以前お世話になった）に無く、
 *   下書きが初回の名乗り（はじめまして・担当させて頂きます）で始めていた（120日でこの印の最初の発言 4会話のうち下書き 2が はじめまして・人は 0）。紹介・はじめましての語があれば当てない。
 *   RETURNING_OPENING_WIDE（既定 off・段の表で読む）
 */
export const RETURNING_LONG_RE = /ご無沙汰|お久しぶり|久しぶり|以前(?:に)?(?:借り|お部屋|契約|住ま|入居)|前回(?:は|も)?(?:借り|お部屋|契約)|前に(?:借り|お部屋|契約|お世話)/;
export function returningOpeningWideOn(env: SwEnv = typeof process !== "undefined" ? process.env : {}): boolean { return readOffStaged("RETURNING_OPENING_WIDE", env); }
export function isReturningAfterLongOpening(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  if (!t.trim() || /紹介|はじめまして|初めまして/.test(t)) return false;
  return RETURNING_LONG_RE.test(t);
}
/** 久しぶりのお客様の最初の返事の頭に LLM が書いた「〇〇さんお久しぶりです！！」「ご無沙汰しております」の行（決定の挨拶行に差し替えるので剥がす） */
export const RETURNING_LONG_HEAD_RE = /^(?:「?[^\n！!。]{0,15}(?:さん|様)[、,\s]*)?(?:お久しぶりです|お久しぶりでございます|ご無沙汰(?:しております|しています|です|致しております|いたしております))[！!。]*[ \t]*\n?\s*/;

/** DB（tpo_debug.greeting → reply_context_snapshot）・check-reply 転送用の軽量形 */
export type GreetingDecisionLite = Pick<GreetingDecision, "kind" | "openingLine" | "nightPrefix" | "enforce" | "opener" | "openerAllowed" | "openerReason" | "reason" | "audit" | "openerBodyRule" | "openerStrict" | "openerConfirmQuestion">;
export function toGreetingLite(d: GreetingDecision): GreetingDecisionLite {
  return {
    kind: d.kind, openingLine: d.openingLine, nightPrefix: d.nightPrefix, enforce: d.enforce,
    opener: d.opener, openerAllowed: d.openerAllowed, openerReason: d.openerReason, reason: d.reason, audit: d.audit,
    // 2026-09-18 竹内（ゆうこ事例）: 検査（final-check ⑦-e）も後処理と同じ線を見る（四者同名）
    openerBodyRule: d.openerBodyRule,
    openerStrict: d.openerStrict,
    openerConfirmQuestion: d.openerConfirmQuestion,
  };
}

const OPENER_KINDS: OpenerKind[] = ["kashikomari", "hai", "none"];
/**
 * DB から復元した古い greeting（G30/G31 形式・kind="waited"・opening のみ 等）を G32 Lite に正規化。
 * waited は standard へ写像し、opening 中の「お待たせ致しました」は「お世話になっております」に置換する。形が壊れていれば null（fail-open）
 */
export function normalizeGreetingLite(raw: unknown): GreetingDecisionLite | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const rawKind = typeof r.kind === "string" ? r.kind : "";
  const kind: GreetingKind | null =
    rawKind === "first" || rawKind === "late_apology" || rawKind === "standard" || rawKind === "none" ? rawKind
    : rawKind === "waited" ? "standard" : null;
  if (!kind) return null;
  const openingRaw = typeof r.openingLine === "string" ? r.openingLine : typeof r.opening === "string" ? r.opening : "";
  const openingLine = openingRaw.replace(/お待たせ(?:致|いた)?しました/g, "お世話になっております");
  const nightPrefix = typeof r.nightPrefix === "string" ? r.nightPrefix : openingLine.startsWith(NIGHT_PREFIX) ? NIGHT_PREFIX : "";
  const opener = OPENER_KINDS.includes(r.opener as OpenerKind) ? (r.opener as OpenerKind) : "none";
  const openerAllowed = Array.isArray(r.openerAllowed) && r.openerAllowed.every((k) => OPENER_KINDS.includes(k as OpenerKind)) && r.openerAllowed.length
    ? (r.openerAllowed as OpenerKind[]) : [...OPENER_KINDS];
  const a = (r.audit && typeof r.audit === "object" ? r.audit : {}) as Partial<GreetingAudit>;
  return {
    kind, openingLine, nightPrefix,
    enforce: typeof r.enforce === "boolean" ? r.enforce : kind === "first" || kind === "late_apology" || !!nightPrefix,
    opener, openerAllowed,
    openerReason: typeof r.openerReason === "string" ? r.openerReason : "復元（旧形式）",
    reason: typeof r.reason === "string" ? r.reason : "復元（旧形式）",
    audit: {
      waitedMs: typeof a.waitedMs === "number" ? a.waitedMs : null,
      originCreatedAt: typeof a.originCreatedAt === "string" ? a.originCreatedAt : null,
      originTextHead: typeof a.originTextHead === "string" ? a.originTextHead : null,
      alreadyGreetedToday: !!a.alreadyGreetedToday,
      customerKind: (a.customerKind ?? null) as CustomerResponseKind | null,
      isDeliverableReply: !!a.isDeliverableReply,
    },
  };
}

export const CONTINUOUS_CHAT_MS = 60 * 60 * 1000;
export const NIGHT_START_HOUR = 22;
export const NIGHT_END_HOUR = 5;
export const NIGHT_PREFIX = "夜遅くに失礼します！！";

type Msg = { sender: string; text?: string; createdAt?: string; isAix?: boolean };
const MEDIA_ONLY_RE = /^\s*(?:\[(?:画像|動画|スタンプ|ファイル)\]\s*)+$/;

export function isNightHourJST(jstHour: number): boolean {
  return jstHour >= NIGHT_START_HOUR || jstHour < NIGHT_END_HOUR;
}

/** route.ts から移設（二重定義禁止・route.ts は import に置換） */
export function buildFirstGreeting(customerName: string): string {
  const n = canonOf(customerName); // 2026-09-12 竹内方針C: 確定名（resolveAddressName）を再正規化しない（「ちゃん」を剥がさない）
  return `${n ? `${n}さん、` : ""}はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！`;
}

/**
 * 進捗催促（顧客が「結果」を催促した）の判定。route.ts の進捗催促ラベルと final-check の late_apology 検査はこれを使う（同名）。
 * 了承のみ（isAckOnly）は催促ではない（「よろしくお願いします」「お願いします」を催促に数えない）。
 */
export const PROGRESS_PUSH_RE = /まだ(?:です|でしょう|ですか|なの|かな)|(?:連絡|返事|返信)(?:が|は)?(?:ない|無い|来ない|きてない|来てない|頂けて|いただけて)|進捗|いつ(?:頃|ごろ)?(?:送|届|来|ご連絡|連絡|になり)|どうなっ(?:て|た)|お待ちして(?:おり|い)ます(?:が|けど)|催促/;
// 2026-10-28 作業員4（竹内さんの指摘 #6 てん・#12 勇気「ご連絡遅くなり申し訳御座いません」が出る）:
//   「いつ(頃)になり(ますか)」は、こちらの約束への催促（資料はいつになりますか）だけでなく、先の事の時期の質問
//   （最短入居日っていつになりますか・支払い時期はいつになりますか）にも当たり、進捗催促＝遅れの謝りにしていた。
//   PROGRESS_PUSH_NARROW=on: 「いつ…になり」は同じ文にこちらの約束の語（連絡・返事・結果・見積・資料・送る）がある時だけ催促に数える。他の語はそのまま
const PROGRESS_PUSH_RE_NARROW = /まだ(?:です|でしょう|ですか|なの|かな)|(?:連絡|返事|返信)(?:が|は)?(?:ない|無い|来ない|きてない|来てない|頂けて|いただけて)|進捗|いつ(?:頃|ごろ)?(?:送|届|来|ご連絡|連絡)|どうなっ(?:て|た)|お待ちして(?:おり|い)ます(?:が|けど)|催促/;
const WHEN_BECOME_RE = /いつ(?:頃|ごろ)?になり/;
const OUR_PROMISE_WORD_RE = /連絡|返事|返信|お返答|ご回答|結果|見積|資料|お送り|送って|送り/;
export function progressPushNarrowOn(): boolean { return (process.env.PROGRESS_PUSH_NARROW ?? "").trim().toLowerCase() !== "off"; }
export function isProgressPushMessage(text: string | null | undefined, opts: { isAckOnly?: boolean } = {}): boolean {
  const t = (text ?? "").trim();
  if (!t || opts.isAckOnly) return false;
  if (!progressPushNarrowOn()) return PROGRESS_PUSH_RE.test(t);
  if (PROGRESS_PUSH_RE_NARROW.test(t)) return true;
  // 「いつになりますか」は文（。？！改行で切る）ごとに、こちらの約束の語と一緒の時だけ
  return t.split(/[。？?！!\n]/).some((s) => WHEN_BECOME_RE.test(s) && OUR_PROMISE_WORD_RE.test(s));
}

export type WaitedOrigin = { createdAt: string; textHead: string; waitedMs: number };
/**
 * 監査用: 最後のスタッフ発言より後の「実質のある（isSubstantive）」最古の顧客メッセージからの経過。
 * G32 では挨拶の決定に使わない（audit にのみ保存）。了承のみ・画像のみは起点にしない。messages は oldest-first。
 */
export function computeWaitedOrigin(messages: Msg[], now: number, isSubstantive: (text: string) => boolean): WaitedOrigin | null {
  let lastStaffIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].sender === "staff") { lastStaffIdx = i; break; }
  }
  for (const m of messages.slice(lastStaffIdx + 1)) {
    if (m.sender !== "customer" || !m.createdAt) continue;
    const t = Date.parse(m.createdAt);
    if (!Number.isFinite(t)) continue;
    const text = (m.text ?? "").trim();
    if (!text || MEDIA_ONLY_RE.test(text) || !isSubstantive(text)) continue;
    return { createdAt: m.createdAt, textHead: text.replace(/\s+/g, " ").slice(0, 40), waitedMs: Math.max(0, now - t) };
  }
  return null;
}

export function msSinceLastStaff(messages: Msg[], now = Date.now()): number | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.sender === "staff" && m.createdAt) {
      const t = Date.parse(m.createdAt);
      return Number.isFinite(t) ? Math.max(0, now - t) : null;
    }
  }
  return null;
}

/**
 * お客様の未返信の連投の頭が、その前のこちらの発言と同じ JST の日か（会話の続き）。
 * 2026-10-06 ⑫ 朱莉: 竹内さん「挨拶入れるのは1日最初のLINE 続けての会話のところに急に挨拶等入れない」。
 * 下書きを翌日に作ると「今日まだ挨拶していない」で「お世話になっております」が付いていた。
 * 線: scripts/audit-greeting-continuation.ts（続きの会話を翌日に返した 453 番でスタッフの挨拶 41%＝付けない方が多数）
 * 2026-10-08 8巡目: 挨拶の決定には使わない（GREETING_BY_DAY_R8=off の時だけ）。竹内さん「日にちをまたいだら挨拶を入れている」・
 *   この番は 60字以上で挨拶 59%（scripts/audit-r8-greeting-day.ts）＝お客様の頭が今日の番と同じ形
 */
/** 2026-11-05 竹内さん: 続きの番は、その日最初の会話文でも挨拶を省く（既定 on・=off で 10/08 の形） */
export function greetingContinuationSkipOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.GREETING_CONTINUATION_SKIP ?? "").trim().toLowerCase() !== "off";
}
/**
 * 2026-11-21 作業員L（竹内さん 11/21「全て推奨で」＝確認事項 a56a67ab「続きの番は省く」・KB 95f492fc の決定を AIX にも）:
 *   AIX の本体（aix/action）と2通目（aix-template-generate）は、返信と違い「その日最初の会話文なら必ず付ける」（10/08）のままだった。
 *   画面から来る一覧（createdAt は表示の形・rawCreatedAt が ISO）を continuedSameDay の形にそろえて、続きの番かを返す。GREETING_CONTINUATION_SKIP=off で止まる
 */
export function aixContinuationSkip(list: ReadonlyArray<{ sender?: string | null; text?: string | null; createdAt?: string | null; rawCreatedAt?: string | null }>, env: Record<string, string | undefined> = process.env, now: number = Date.now()): boolean {
  // 2026-11-21 竹内さんの決定（試験の正解の竹内さんの文で続きの番の挨拶あり6問を伝えた上で、改めて「続きの番は省く」）: 既定 on（=off で止める）
  if ((env.AIX_GREETING_CONTINUATION_SKIP ?? "").trim().toLowerCase() === "off") return false;
  if (!greetingContinuationSkipOn(env)) return false;
  const msgs: Msg[] = list.map((m) => ({ sender: m.sender === "customer" ? "customer" : "staff", text: m.text ?? "", createdAt: (m.rawCreatedAt ?? m.createdAt) ?? undefined }));
  // 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d・返信の resolveGreeting と同じ線）: 一晩空いた続きの番は省かない（AIX を押した時刻＝送る時刻で決める）
  if (greetingOvernightContinuationOn(env) && overnightContinuation(msgs, now)) return false;
  return continuedSameDay(msgs);
}
/**
 * 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d「前の日に続いていた会話へ一晩空いて返す時は〇〇さんお世話になっておりますを付ける・0時を回ってすぐの続きは付けない」・4ea97ead を上書き）:
 *   続きの番（continuedSameDay）でも、返す時（now＝送る時刻）がお客様の連投の頭より後の JST の日で、連投の頭から返す時までの間に8時間以上の空き（一晩）がある時は true。
 *   竹内さんの実送信（60日・返信の番）: 前の日に続いていた会話へ翌朝 8:32〜16:36 に返した12通すべてで付け、0:14〜0:21 に返した3通（4時間以内）は付けていない。
 *   空きは「連投の頭・連投の会話文・返す時」の並びの最大の間（夜にお客様が続け、翌朝また1通来た番も一晩空いた番）。画像・スタンプだけの発言は数えない。
 *   GREETING_OVERNIGHT_CONTINUATION（既定 off・段の表で読む）
 */
export const OVERNIGHT_GAP_MS = 8 * 3_600_000;
export function greetingOvernightContinuationOn(env: SwEnv = typeof process !== "undefined" ? process.env : {}): boolean { return readOffStaged("GREETING_OVERNIGHT_CONTINUATION", env); }
export function overnightContinuation(messages: Msg[], now: number): boolean {
  if (!continuedSameDay(messages)) return false;
  let i = messages.length - 1;
  while (i > 0 && messages[i - 1].sender === "customer") i--;
  const headAt = Date.parse(messages[i].createdAt ?? "");
  if (!Number.isFinite(headAt) || !Number.isFinite(now) || jstDayStartMs(now) <= jstDayStartMs(headAt)) return false;
  const pts = messages.slice(i)
    .filter((m) => !!m.createdAt && (m.text ?? "").trim() && !MEDIA_ONLY_RE.test(m.text ?? ""))
    .map((m) => Date.parse(m.createdAt as string)).filter((t) => Number.isFinite(t) && t <= now);
  pts.push(headAt, now);
  pts.sort((a, b) => a - b);
  for (let k = 1; k < pts.length; k++) if (pts[k] - pts[k - 1] >= OVERNIGHT_GAP_MS) return true;
  return false;
}
/**
 * 2026-12-24 作業員W1（KB c6b63c7d「前の晩に作った下書きを翌朝送る時は、作った時刻ではなく送る時刻で決める」）: 挨拶の無い下書きに、今（送る前）の時刻で
 *   一晩空いた続きの番になっていれば「〇〇さんお世話になっております！！」を足す（純・足すだけ・本文の文字は消さない）。
 *   足さない: 一晩空いていない／今日こちらが会話文を送った（computeAlreadyGreetedToday）／お客様は了承・お礼だけ（10/09 の挨拶は省いてよい番）／
 *   頭に挨拶・お詫び・名乗りの行がある（applyDailyGreeting の ANY_OPENING_RE と下の網）。cron generate-pending-drafts が朝からの下書きに当てる
 */
export function overnightGreetingFixup(draft: string, messages: Msg[], now: number, call: string): { text: string; added: boolean; why: string } {
  if (!draft.trim()) return { text: draft, added: false, why: "下書きなし" };
  if (!overnightContinuation(messages, now)) return { text: draft, added: false, why: "一晩空いた続きの番でない" };
  if (computeAlreadyGreetedToday(messages, now)) return { text: draft, added: false, why: "今日こちらが会話文を送った" };
  let i = messages.length - 1;
  while (i > 0 && messages[i - 1].sender === "customer") i--;
  const unreplied = messages.slice(i).filter((m) => m.sender === "customer").map((m) => m.text ?? "").join("\n").trim();
  if (isAckThanksOnlyText(unreplied)) return { text: draft, added: false, why: "お客様は了承・お礼だけ（挨拶は省いてよい・10/09）" };
  if (/^[^\n]{0,30}(?:ご連絡遅くなり|申し訳|はじめまして|初めまして|お久しぶり|ご無沙汰)/.test(draft.trimStart())) return { text: draft, added: false, why: "頭にお詫び・名乗り・久しぶりの行" };
  const r = applyDailyGreeting(draft, { staffSentToday: false, greetingPhrase: "お世話になっております！！", name: call });
  return r.action === "added" ? { text: r.text, added: true, why: "一晩空いた続きの番（送る前の時刻で挨拶を足した）" } : { text: draft, added: false, why: "頭に挨拶がある・足せない形" };
}
export function continuedSameDay(messages: Msg[]): boolean {
  let i = messages.length - 1;
  if (i < 0 || messages[i].sender !== "customer") return false;
  while (i > 0 && messages[i - 1].sender === "customer") i--;
  const head = messages[i];
  let k = i - 1;
  while (k >= 0 && messages[k].sender !== "customer" && (!messages[k].text || /^\[(?:画像|動画|スタンプ|ファイル)\]$/.test((messages[k].text ?? "").trim()))) k--;
  const prev = messages[k];
  if (!prev || prev.sender === "customer" || !prev.createdAt || !head.createdAt) return false;
  const day = (iso: string) => jstDayStartMs(Date.parse(iso));
  return day(prev.createdAt) === day(head.createdAt);
}

/**
 * JST 当日 0:00〜23:59（now＝送る時刻の日）にこちらの会話文（AIX 含む）があれば true。createdAt が 1 件も無ければ undefined。
 * 2026-10-08 8巡目（竹内さん「スタッフは日にちをまたいだら挨拶を入れている。日にち意識」）: 資料文（🌟物件カード・【】見積の本体・
 *   室内イメージの URL・画像・スタンプ等＝daily-greeting.isMaterialOnlyText）は「その日の会話文」に数えない（テンプレートの staffTalkedToday と同じ線・3b9e237f）。
 *   人の手打ち 180日 5,496通（scripts/audit-r8-greeting-day.ts）: 資料文を数えない線で判定が変わる 347通のうち、人の送信と合う側へ 221通・外れる側へ 126通
 *   （資料文だけの日の添え文「〇〇さんお世話になっております！！1件新着で…」に人が挨拶を置く）。
 *   戻す: GREETING_TALK_ONLY_R8=off（旧＝画像/動画だけを除くテキストすべてを数える）
 */
export function computeAlreadyGreetedToday(messages: Msg[], now = Date.now()): boolean | undefined {
  if (!messages.some((m) => !!m.createdAt)) return undefined;
  const dayStartUtc = jstDayStartMs(now);
  const dayEndUtc = dayStartUtc + 24 * 3600 * 1000 - 1;
  const talkOnly = process.env.GREETING_TALK_ONLY_R8 !== "off";
  return messages.some((m) => {
    if (m.sender !== "staff" || !m.createdAt) return false;
    if (!m.text || m.text === "[画像]" || m.text === "[動画]") return false;
    // 2026-10-13 竹内さん（ゆーた）: 挨拶の語を含む通は資料文の形でも「今日挨拶した」に数える（daily-greeting.countsAsTalkOrGreeting・GREETING_ONCE_PER_DAY=off で旧）
    if (talkOnly && !countsAsTalkOrGreeting(m.text)) return false;
    const ts = Date.parse(m.createdAt);
    return Number.isFinite(ts) && ts >= dayStartUtc && ts <= dayEndUtc;
  });
}

/**
 * 開口語の決定（顧客メッセージの意味 → かしこまりました／はい／なし）。件数は正解 1,355 件（2026-05-25〜09-09）。
 * 挨拶行が first / late_apology の時は開口語なし（はじめまして→開口語 0 件・謝罪行の後に開口語を置く正解なし）。
 */
export function resolveOpener(o: {
  greetingKind: GreetingKind;
  customerKind: CustomerResponseKind | null;
  customerSecondary?: CustomerResponseKind[];
  substanceKinds?: SubstanceKind[];
  isDeliverableReply?: boolean;
  /** 未返信の顧客発言に条件フォーム（①〜⑧）がある */
  customerSentConditionForm?: boolean;
  /** 直前のこちらの発言に申込でお部屋を抑える案内があり、お客様が検討・迷いで返した（reply-context.isApplyGuideThinking） */
  applyGuideThinking?: boolean;
  /** 了承＋こちらが既に言ったことの後押しだけ（新しい依頼ではない）＝「はい」（2026-09-17 竹内・Hina 事例） */
  ackPush?: boolean;
}): Pick<GreetingDecision, "opener" | "openerAllowed" | "openerReason" | "openerBodyRule" | "openerStrict"> {
  const r = (opener: OpenerKind, openerAllowed: OpenerKind[], openerReason: string, openerBodyRule = false, openerStrict = false) =>
    ({ opener, openerAllowed, openerReason, openerBodyRule, openerStrict });
  if (o.greetingKind === "first" || o.greetingKind === "late_apology") {
    return r("none", ["none"], `${o.greetingKind}: 挨拶行が開口語を兼ねる（正解: はじめまして→開口語 0 件）`, false, true);
  }
  if (o.isDeliverableReply) return r("none", ["none", "hai"], "結果報告は物件名・結果・名前行から本題（正解: 結果報告の冒頭は お世話に／名前行／🌟物件名。お待たせは廃止）");
  // 2026-09-12 竹内（あや事例）「フォーマット送ってもらった事に対して感謝をする。感謝して物件ピックアップする事を伝える」
  //   → 開口語「かしこまりました」ではなく「ご条件お送り頂きありがとうございます😊！！」から（スタッフ実送信の型）
  if (o.customerSentConditionForm) return r("none", ["none"], "お客様が条件フォームを送ってくれた → 開口語ではなく「ご条件お送り頂きありがとうございます😊！！」の感謝から", false, true);
  // 2026-09-15 竹内（みく事例）「申込誘導してからの返信なので、はいではなくて、かしこまりましたでお客さんの気持ちを受け入れる形」
  if (o.applyGuideThinking) return r("kashikomari", ["kashikomari"], "申込の案内の後の検討・迷い → 「かしこまりました」でお客様の気持ちを受け止める（竹内 みく事例）", false, true);
  // 2026-09-17 竹内（Hina 事例）「この場合は はい が答えとして正しい。かしこまりましただと違和感でる」:
  //   了承（承知しました）＋こちらが既に言ったことの後押し（「写真またお願いします」）は**新しい依頼ではない**ので受け止めの「はい」。
  //   実データ（365日・了承語で始まり「お願いします」を含む発言のうち開口語つきの返信19件）: 新しい中身が無い12件は「はい」、
  //   日時・追加の依頼・条件つきの7件は「かしこまりました」＝89%がこの線で分かれる（opener-ack-push.resolveAckPush）。
  //   旧: この通は kind=other・substance=[statement] で「分類不能: LLM の開口語を尊重」に落ち、LLM が かしこまりました を書いていた
  if (o.ackPush) return r("hai", ["hai", "none"], "了承＋こちらが既に言ったことの後押し（新しい依頼ではない）→ 受け止めの「はい」（実データ 12/19。竹内 Hina 事例）", false, true);
  const kinds = new Set(o.substanceKinds ?? []);
  const asksAction = kinds.has("request") || kinds.has("condition") || kinds.has("schedule") || kinds.has("decision");
  switch (o.customerKind) {
    case "decline":
    case "condition_change":
      return r("kashikomari", ["kashikomari", "none"], "依頼・条件・断りの引き受け（正解 依頼形112／条件提示31／日程23、了承のみ 2）");
    case "question":
      // 2026-09-18 竹内（ゆうこ事例）「かしこまりましたとはいの使い分け」:
      //   お客様の質問に答える場面の開口語は、**お客様の文ではなく返信の中身**で分かれる（実データ 365日・情報質問への返信1,112件）:
      //     その場で答える（〜となります／〜はございません） … はい 76 ／ かしこまりました 29
      //     これから動く（確認させて頂きます）           … はい 36 ／ かしこまりました 175
      //   → openerBodyRule=true にして、生成文が出来てから enforceOpener が classifyReplyBody で決め直す（どちらとも取れない時は触らない）
      //   依頼形の質問（「〜で探して頂けますか」87件）も同じ線で問題ない: その場で答えた25件は**開口語そのものが0件**（本題から始める）で
      //   反証が無く、引き受けた62件は かしこまりました 33／はい 3 ＝ この線と同じ向き。
      //   ※ 「治安はどうですか？」のようなエリアの質問は substance に condition が付いて asksAction=true になる（ゆうこ事例の実際の経路）。
      //     だから asksAction の側で分けず、質問はどちらも中身で決める。
      return asksAction
        ? r("kashikomari", ["kashikomari", "none"], "依頼形の質問（「〜で探して頂けますか」）は引き受け。開口語を置くなら返信の中身で決める（答える→はい／動く→かしこまりました）", true)
        : r("none", ["none", "kashikomari", "hai"], "情報質問は回答文から（正解 質問→挨拶なし113／かしこまり67／はい24）。開口語を置くなら返信の中身で決める（答える→はい／動く→かしこまりました）", true);
    case "ack_only":
    case "positive":
    case "thinking":
    case "will_send_later":
      return asksAction
        ? r("kashikomari", ["kashikomari", "hai", "none"], "了承＋行動要求（申込・内覧・日程）は引き受け")
        : r("hai", ["hai", "none"], "了承・感想・保留の受け止め（正解 了承のみ→はい37／かしこまりました 2）");
    case "concern":
      // 2026-09-10 Fable5 みく事例: ここに来るのは「懸念の対象語が本文に実在する」時だけになった
      //   （resolveTurnPair / classifyCustomerResponse が証拠ゼロの concern を thinking・ack_only に降格するため）。
      //   「ありがとうございます！確認させていただきます」は thinking → 上の分岐で hai になる
      return r("none", ["none", "kashikomari"], "懸念は受け止め文から（正解 懸念→はい 1）");
    case "answer":
      return r("none", ["none", "hai", "kashikomari"], "我々の質問への回答は本題から");
    default:
      return asksAction
        ? r("kashikomari", ["kashikomari", "none", "hai"], "行動要求あり")
        : r("none", ["none", "hai", "kashikomari"], "分類不能: LLM の開口語を尊重");
  }
}

export function resolveGreeting(opts: {
  customerName: string;
  isFirstEverReply: boolean;
  alreadyGreetedToday: boolean;
  recentMessages: Msg[];
  jstHour: number;
  now?: number;
  /** 顧客が結果を催促した（isProgressPushMessage）。了承のみでは true にならない */
  isProgressPush?: boolean;
  /** 監査用の実質判定。route.ts は (t) => analyzeSubstance(t).has を渡す */
  isSubstantive: (text: string) => boolean;
  /** classifyCustomerResponse(...).kind */
  customerKind: CustomerResponseKind | null;
  customerSecondary?: CustomerResponseKind[];
  substanceKinds?: SubstanceKind[];
  /** この返信自体が成果物（AIX 物件送付・確認結果・見積）を届ける → 開口語なし */
  isDeliverableReply?: boolean;
}): GreetingDecision {
  const now = opts.now ?? Date.now();
  const name = canonOf(opts.customerName); // 2026-09-12 竹内方針C: 確定名を再正規化しない
  const call = name ? `${name}さん` : "";
  const origin = computeWaitedOrigin(opts.recentMessages, now, opts.isSubstantive);
  const sinceStaff = msSinceLastStaff(opts.recentMessages, now);
  const continuous = sinceStaff !== null && sinceStaff < CONTINUOUS_CHAT_MS;
  // 2026-09-12 竹内（Aoi 事例）: お客様への返信に「夜遅くに失礼します／夜分遅くに失礼致します」を入れない。
  //   旧: 22:00〜04:59（会話連続中を除く）は決定論で先頭に付与していた → 付与をやめる（AI が書いても banned-phrasing が除去）
  void isNightHourJST; void continuous;
  const nightPrefix = "";
  const audit: GreetingAudit = {
    waitedMs: origin?.waitedMs ?? null, originCreatedAt: origin?.createdAt ?? null, originTextHead: origin?.textHead ?? null,
    alreadyGreetedToday: opts.alreadyGreetedToday, customerKind: opts.customerKind, isDeliverableReply: !!opts.isDeliverableReply,
  };

  // 未返信の顧客発言（最後のスタッフ発言より後）に条件フォームがあるか（判定は reply-context.isConditionFormMessage と同じ）
  const lastStaffIdx = opts.recentMessages.map((m, i) => (m.sender === "staff" ? i : -1)).filter((i) => i >= 0).at(-1) ?? -1;
  const customerSentConditionForm = opts.recentMessages.slice(lastStaffIdx + 1)
    .some((m) => m.sender === "customer" && isConditionFormMessage(m.text ?? ""));
  // 直前のこちらの文（画像・動画だけの発言は飛ばす＝御見積書の画像の後に本文が来ない送り方もある）
  const lastStaffText = [...opts.recentMessages].reverse()
    .find((m) => m.sender === "staff" && (m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test((m.text ?? "").trim()))?.text ?? "";
  const applyGuideThinking = isApplyGuideThinking(opts.customerKind, lastStaffText);
  // 2026-09-17 竹内（Hina 事例）: 未返信のお客様の連投が「了承＋こちらが既に言ったことの後押し」か。
  //   対象（写真・見積書…）がこちらの直近の発言にあるかまで見るので、直近のこちらの発言を渡す
  const unrepliedCustomerText = opts.recentMessages.slice(lastStaffIdx + 1)
    .filter((m) => m.sender === "customer").map((m) => m.text ?? "").join("\n").trim();
  const recentStaffTexts = opts.recentMessages
    .filter((m) => m.sender === "staff" && (m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test((m.text ?? "").trim()))
    .map((m) => m.text ?? "");
  const ackPush = resolveAckPush(unrepliedCustomerText, recentStaffTexts).push;

  const mk = (kind: GreetingKind, openingLine: string, enforce: boolean, reason: string): GreetingDecision => {
    const op = resolveOpener({
      greetingKind: kind, customerKind: opts.customerKind, customerSecondary: opts.customerSecondary,
      substanceKinds: opts.substanceKinds, isDeliverableReply: !!opts.isDeliverableReply, customerSentConditionForm, applyGuideThinking, ackPush,
    });
    const conditionFormThanks = customerSentConditionForm && kind !== "first" && kind !== "late_apology" && !opts.isDeliverableReply;
    return { kind, openingLine, opening: openingLine, nightPrefix, enforce, ...op, reason, audit, conditionFormThanks, openerConfirmQuestion: isYesNoConfirmQuestion(unrepliedCustomerText) || undefined,
      propertyShareNoAsk: (process.env.GREETING_OPENER_R7 !== "off" && kind !== "first" && isPropertyShareNoAsk(unrepliedCustomerText)) || undefined,
      viewingDayNotice: (process.env.VIEWING_DAY_NOTICE_R7 !== "off" && kind !== "first" && isViewingDayNotice(unrepliedCustomerText)) || undefined };
  };

  // 2026-10-02 ⑫: この LINE で最初の返事でも、お客様が以前のやり取りを示す（お世話になっております・以前お世話になった）時は
  //   初回の自己紹介でなく「〇〇さんお世話になっております！！」（スタッフの実送信 17/19・isReturningCustomerOpening の注記）
  // 2026-12-24 作業員W1（竹内さんの決め KB ed425c2f・RETURNING_OPENING_WIDE 既定 off）: 以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事は
  //   「〇〇さんお久しぶりです！！⏎お世話になっております！！」（竹内さんの実送信は1行目「〇〇さんお久しぶりです！！！」で改行）。初回の名乗りも「代表の竹内です」も付けない
  if (opts.isFirstEverReply && returningOpeningWideOn() && isReturningAfterLongOpening(unrepliedCustomerText)) {
    return { ...mk("standard", `${nightPrefix}${call}お久しぶりです！！\nお世話になっております！！`, true, "この LINE で最初の返事・以前お部屋を決めたお客様が久しぶりに（ご無沙汰・お久しぶり・以前借りた 等・竹内さん 12/24 ed425c2f）"), stripFirstIntro: true, returningLong: true };
  }
  if (opts.isFirstEverReply && isReturningCustomerOpening(unrepliedCustomerText)) {
    return { ...mk("standard", `${nightPrefix}${call}お世話になっております！！`, true, "この LINE で最初の返事・お客様は以前のやり取りあり（お世話になっております）"), stripFirstIntro: true };
  }
  if (opts.isFirstEverReply) return mk("first", nightPrefix + buildFirstGreeting(name), true, "真の初回");
  if (opts.isProgressPush) return mk("late_apology", `${nightPrefix}${call}${call ? "、" : ""}ご連絡遅くなり申し訳御座いません！！`, true, "顧客が結果を催促（進捗催促TPO）");
  if (opts.alreadyGreetedToday) return mk("none", nightPrefix, !!nightPrefix, "当日挨拶済み（同日連続会話は開口語または本題から）");
  // 2026-10-06 ⑫ 竹内さん（朱莉 10/03）「挨拶入れるのは1日最初のLINE 続けての会話のところに急に挨拶等入れない」:
  //   お客様の発言がこちらの前の発言と同じ日（JST）に続けて来た番は、返事が翌日になっても会話の続き＝挨拶を入れない。
  //   人の手打ち（180日・scripts/audit-greeting-continuation.ts）: この番 453 で「お世話になっております」を入れたのは 41%（入れない 59%）。
  //   お客様の発言が別の日の番は 43〜62% で入れる＝今まで通り
  // 2026-10-08 8巡目 竹内さん「スタッフは日にちをまたいだら挨拶（お世話になっております）を入れている。日にち意識」:
  //   上の線（続きの会話は翌日でも挨拶なし）を外し、挨拶は「その JST の日（送る時刻の日）の最初のこちらの会話文か」だけで決める。
  //   人の手打ち 180日（scripts/audit-r8-greeting-day.ts）: この番 514通で挨拶 47%（60字以上 59%・60字未満 19%）＝
  //   お客様の頭が今日の番（45%・60字以上 50%・未満 21%）と同じ形。standard は「必須ではない」（短い返信には置かない）の注記なので、
  //   60字以上だけ挨拶と見なした一致は 旧 4,584 → 新 4,647 / 5,496。戻す: GREETING_BY_DAY_R8=off（旧＝続きの会話は挨拶なし）
  // 2026-11-05 竹内さんの答え（KB P1 95f492fc ①・確認事項 a56a67ab「続きの番は省く」）: 続きの番（お客様の発言がこちらの前の発言と同じ JST の日に続けて来た番）は、
  //   返事がその日最初の会話文になっても「お世話になっております」を付けない（竹内さんの実際の送信: 続きの番で今日まだ会話文が無い11番のうち挨拶は1番）。
  //   10/08 の「日をまたいだら挨拶」（GREETING_BY_DAY_R8）より新しい決まり。戻す GREETING_CONTINUATION_SKIP=off（10/08 の形）
  // 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d・4ea97ead を上書き・GREETING_OVERNIGHT_CONTINUATION 既定 off）: 続きの番でも、返す時（now）が翌日以降で
  //   一晩（8時間以上）空いた時は省かない＝下の「その日最初の会話文」の決まりへ（0時を回ってすぐの続きは今まで通り省く）。now は送る時の点検（check-reply）では送る時刻
  const overnight = greetingOvernightContinuationOn() && overnightContinuation(opts.recentMessages, now);
  const ovNote = overnight ? "・続きの番でも一晩空いた（翌日・8時間以上・竹内さん 12/24 c6b63c7d）" : "";
  if (greetingContinuationSkipOn() && continuedSameDay(opts.recentMessages) && !overnight) return mk("none", nightPrefix, !!nightPrefix, "会話の続き（お客様の発言がこちらの前の発言と同じ日）＝その日最初でも挨拶なし（竹内さん 11/05）");
  if (process.env.GREETING_BY_DAY_R8 === "off" && continuedSameDay(opts.recentMessages) && !overnight) return mk("none", nightPrefix, !!nightPrefix, "会話の続き（お客様の発言がこちらの前の発言と同じ日）＝挨拶なし");
  // 2026-10-08 竹内さん「今日初めての連絡なら『お世話になっております』を付ける。2回目以降なら入れない」:
  //   その JST の日の最初のこちらの会話文（資料文・画像は数えない＝computeAlreadyGreetedToday）なら「〇〇さんお世話になっております！！」を**必ず**置く（enforce=true）。
  //   旧（G33・9/20）は「必須ではない（実送信の1/3）」で LLM に選ばせていた。お客様が時刻の挨拶で始めても同じ（enforceOpening が時刻の挨拶を剥がして差し替える）。
  //   戻す: GREETING_DAILY_REQUIRED=off（旧＝付けてもよい）
  // 2026-10-09 竹内さん「その日最初でも、お客様が了承・お礼だけの番は挨拶を省いてよい」: 竹内さんの手打ち（その日最初の返信）で了承だけ 28%・お礼だけ 11% しか挨拶しない。
  //   了承・お礼だけの番は「必ず」にしない（付けてもよい＝enforce なし）。戻す GREETING_SKIP_ACK_DAILY=off
  if (dailyGreetingRequired() && (process.env.GREETING_SKIP_ACK_DAILY ?? "").toLowerCase() !== "off" && isAckThanksOnlyText(unrepliedCustomerText))
    return mk("standard", `${nightPrefix}${call}お世話になっております！！`, !!nightPrefix, `その日最初・お客様は了承・お礼だけ（挨拶は省いてよい・竹内さん 10/09）${ovNote}`);
  if (dailyGreetingRequired()) return mk("standard", `${nightPrefix}${call}お世話になっております！！`, true, `その日最初のこちらの会話文（必ず「お世話になっております」・竹内さん 10/08）${ovNote}`);
  return mk("standard", `${nightPrefix}${call}お世話になっております！！`, !!nightPrefix, `継続会話・当日未挨拶${ovNote}`);
}

/** その日最初の会話文に「お世話になっております」を必ず置く（2026-10-08 竹内さん）。GREETING_DAILY_REQUIRED=off で旧（付けてもよい） */
/** お礼・了承・よろしくだけの1通（記号・絵文字を除いて見る） */
const ACK_THANKS_ONLY_RE = /^(?:はい|了解(?:です|しました)?|わかりました|分かりました|承知(?:しました|致しました|いたしました)|かしこまりました|ありがとうございます|ありがとうございました|有難うございます|よろしくお願い(?:します|致します|いたします)|宜しくお願い(?:します|致します)|お願いします|助かります)+$/;
/**
 * 了承・お礼だけかを見る前に、空白・改行・記号・絵文字を落とす（2か所＝その日最初の挨拶を省いてよい番・一晩空いた続きの番の挨拶を足さない番で同じ関数）。
 * 2026-12-24 作業員W1（統括役の頼み）: resolveGreeting の GREETING_SKIP_ACK_DAILY の網は `\s` と `\p{Extended_Pictographic}` の `\` が抜けて
 *   `[s！!…]|[p{Extended_Pictographic}…]` になっていた＝空白・改行（連投のつなぎ）と多くの絵文字を落とさず、代わりに英字の s と p・E・x・t…を落としていた。
 *   連投の了承（「ありがとうございます⏎よろしくお願いします」）や絵文字つきのお礼が「了承・お礼だけ」に当たらず、挨拶が「必ず」になっていた（10/09 の決めとずれる）
 */
const ACK_STRIP_RE = /[\s！!。、〜~ー😊😌🙇🙏✨👍]|[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;
export function isAckThanksOnlyText(s: string | null | undefined): boolean {
  return ACK_THANKS_ONLY_RE.test(String(s ?? "").normalize("NFKC").replace(ACK_STRIP_RE, ""));
}
export function dailyGreetingRequired(): boolean {
  return (process.env.GREETING_DAILY_REQUIRED ?? "").trim().toLowerCase() !== "off";
}

/** 挨拶行の剥離（お待たせ系は禁止語なので剥がし対象として維持） */
export const GREETING_STRIP_RE =
  /^(?:「?[^\n！!。]{0,15}(?:さん|様)[、,\s]*)?(?:夜遅くに失礼(?:します|致します|いたします)|夜分遅くに失礼(?:します|致します|いたします)|お世話になっております|お待たせ(?:致|いた)?しました|いつもありがとうございます|ご連絡遅くなり申し訳(?:御座|ござ)いません)[^！!。\n]{0,10}?(?:[！!。]+|\n)\s*/;
/** 初回専用（旧 route.ts greetingSentencePattern を移設） */
export const FIRST_GREETING_SENTENCE_RE =
  /^(?:「?[^\n！!。]{0,15}(?:さん|様)[、,。\s]*)?(?:はじめまして|初めまして|お世話に|ご連絡|この度|こんにちは|こんばんは|おはよう|夜分遅く|夜遅く|お部屋探し[^！!。\n]{0,30}申します|[^！!。\n]{0,20}と申します)[^！!。\n]{0,40}?(?:[！!。]+|\n)\s*/;

/** 2026-10-02 ⑫: 初回の自己紹介の文（はじめまして・この度ご連絡頂き・お部屋探しを担当…申します）だけ。以前のお客様の最初の返事で剥がす */
export const RETURNING_FIRST_INTRO_RE =
  /^(?:「?[^\n！!。]{0,15}(?:さん|様)[、,。\s]*)?(?:はじめまして|初めまして|この度ご連絡|お部屋探し[^！!。\n]{0,30}申します)[^！!。\n]{0,40}?(?:[！!。]+|\n)\s*/;

/** 禁止語（G32）。final-check BANNED_WORDS_DETERMINISTIC と同名の語
 *  2026-10-02 ⑫ 8巡目: 「お待たせしております」（DeepSeek の下書き）が言い換えで禁止をすり抜けた → して(おります|います) も同じ禁止にする（人の手打ち 365日で1通。「お待たせしてしまい申し訳…」の謝りは文ごと消すと意味が変わるので当てない） */
export const WAITED_RE = /お待たせ(?:(?:致|いた)?しました|して(?:おります|います))/;
/** 文中どこにあっても「〇〇さんお待たせ致しました！！」の文節ごと除去（同一文内の名前呼びかけも含めて） */
export const WAITED_SENTENCE_RE = /[^\n！!。]*お待たせ(?:(?:致|いた)?しました|して(?:おります|います))[^\n！!。]{0,10}(?:[！!。]+)?[ \t]*/g;
export function stripWaited(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text
    .replace(WAITED_SENTENCE_RE, () => { removed++; return ""; })
    .replace(/^[ \t]*\n/, "")
    .replace(/\n{3,}/g, "\n\n");
  return { text: removed ? out : text, removed };
}

/** 開口語（挨拶行を剥がした後の先頭）。final-check ⑦-e と enforceOpener が同名 */
export const OPENER_HEAD_RE = /^(かしこまりました|承知(?:いた|致)?しました|了解(?:いた|致)?しました|承りました|はい)([😊😌]*)[！!。]*\s*/;

export function detectOpener(text: string): { opener: OpenerKind; match: string; emoji: string; canonical: boolean } | null {
  const m = OPENER_HEAD_RE.exec(text.trimStart());
  if (!m) return null;
  const isHai = m[1] === "はい";
  return { opener: isHai ? "hai" : "kashikomari", match: m[0], emoji: m[2] ?? "", canonical: isHai || m[1] === "かしこまりました" };
}

/**
 * 返信の中身（開口語の次から後ろ）が「その場で答える」か「これから動く・お客様の希望を飲む」か。
 * 2026-09-18 竹内（ゆうこ事例）: お客様は治安を質問しただけなのに「かしこまりました」で始まっていた。
 *   「かしこまりました」は**引き受ける**場面の語なので、その場で答える返信は「はい」。
 *
 * 実データ（365日・お客様の質問への返信1,200通）で線を引き直した経過:
 *   ① 最初は「させて頂きます」だけを引き受けと見た → その場で答える側に かしこまりました が29件残った。
 *      中身を見たら全部が**日程・電話・内覧の調整**（「13時は可能ですか？」→「かしこまりました！！13時でご案内可能です！！」）。
 *      ＝「可能です」「大丈夫です」は答えではなく**お客様の希望を飲む承諾**。ここを引き受け側に移した。
 *   ② 引き直した結果:
 *      answer（その場で答える）  164件 … はい 28 ／ かしこまりました **1**   ← ほぼ例外なし。ここだけ直す
 *      undertake（引き受け・承諾）827件 … はい 77 ／ かしこまりました 227     ← はいも普通に書く。**触らない**
 *      unknown                   209件 … はい 10 ／ かしこまりました 9        ← 触らない
 * どちらとも取れない時は "unknown"（fail-closed）。
 */
export type ReplyBodyKind = "answer" | "undertake" | "unknown";
/**
 * これから動く（引き受け）・お客様の希望を飲む（承諾）の語。
 * 「可能です」「大丈夫です」「お待ち合わせ」「お電話ください」はここ（①の計測で分かった）
 */
const BODY_UNDERTAKE_RE = /させて頂き|させていただき|確認(?:致し|し|させて)|進めさせて|手配|ご用意|お調べ|ピックアップ|お送り(?:致し|し)ます|可能(?:です|でござい)|大丈夫です|問題(?:ござい|あり)ません|お待ち合わせ|(?:お掛け|おかけ|お電話)ください|承ります/;
/** その場で答えている語（断定の結び）。引き受け・承諾の語が1つも無い時だけ見る */
const BODY_ANSWER_RE = /となります|ございません|ありません|でございます|です[！!。\n]|でした[！!。\n]/;
export function classifyReplyBody(body: string): ReplyBodyKind {
  const t = (body ?? "").trim();
  if (!t) return "unknown";
  if (BODY_UNDERTAKE_RE.test(t)) return "undertake";
  return BODY_ANSWER_RE.test(t) ? "answer" : "unknown";
}

/** 確かめの質問への返事で かしこまりました を残してよい本文（これから動く引き受け） */
const CONFIRM_Q_UNDERTAKE_RE = /ピックアップ|お送り(?:致し|いたし|し|させて(?:頂|いただ)き)ます|確認させて|お調べ|探させて|交渉させて|手配/;

function openerLiteral(k: OpenerKind, emoji: string): string {
  if (k === "none") return "";
  return k === "hai" ? `はい${emoji}！！` : `かしこまりました${emoji}！！`;
}

/**
 * 開口語層のみ（挨拶行を剥がした rest に対して呼ぶ）。LLM の開口語を尊重し、openerAllowed に無い時だけ置換／除去。
 * 無い時に足すことはしない（成約データに無い組合せを作らない）。承知／了解 → かしこまりました に正規化（正解 承知 4 vs かしこまりました 311）。
 */
export function enforceOpener(rest: string, d: Pick<GreetingDecision, "opener" | "openerAllowed" | "openerBodyRule" | "openerStrict"> & { openerConfirmQuestion?: boolean }): { rest: string; fixes: string[] } {
  const fixes: string[] = [];
  const op = detectOpener(rest);
  if (!op) return { rest, fixes };
  const body = rest.trimStart().slice(op.match.length).trimStart();
  // 2026-10-02 夜 竹内さん「かしこまりましたとか違う。ここの最初の言い回しで文がかなり違うようになるから」:
  //   確かめの質問（「〜ってことですかね？」）への返事で、本文が引き受け（ピックアップ・お送り・確認させて 等）でない時の かしこまりました は外して本題から
  //   （人の手打ち: 本題から 28・はい 8・かしこまりました 5＝5通とも引き受け＝この線で人の文は1通も変わらない・scripts/audit-opener-yesno-question.ts）
  if (d.openerConfirmQuestion && op.opener === "kashikomari" && body && !CONFIRM_Q_UNDERTAKE_RE.test(body)) {
    fixes.push(`開口語「${op.match.trim()}」を除去（確かめの質問への答え＝本題から。竹内さん 10/02 ゆいと）`);
    return { rest: body, fixes };
  }
  // 2026-09-18 竹内（ゆうこ事例）: 質問に答える場面だけ、開口語を**返信の中身**で決め直す。
  //   allowed の判定より先に置く（question の allowed は かしこまりました も はい も含むので、通り抜けてしまう）
  //   直すのは「その場で答える返信」の側だけ（実データ はい28／かしこまりました1）。
  //   引き受け・承諾の側は スタッフも「はい」を書く（はい77／かしこまりました227）ので触らない
  if (d.openerBodyRule && body && classifyReplyBody(body) === "answer") {
    if (op.opener !== "hai") {
      fixes.push(`開口語「${op.match.trim()}」→「${openerLiteral("hai", op.emoji)}」（その場で答える返信＝はい。実データ はい28／かしこまりました1。竹内 ゆうこ事例）`);
      return { rest: `${openerLiteral("hai", op.emoji)}\n${body}`, fixes };
    }
    if (op.canonical) return { rest, fixes };
  }
  if (d.openerAllowed.includes(op.opener)) {
    if (op.canonical) return { rest, fixes };
    if (!body) return { rest, fixes };
    fixes.push(`開口語「${op.match.trim()}」を「${openerLiteral(op.opener, op.emoji)}」に正規化`);
    return { rest: `${openerLiteral(op.opener, op.emoji)}\n${body}`, fixes };
  }
  // 2026-10-02 竹内「初期のころ制約かけまくっていたので、理想の文がぶつかってしまって…そこもみつける」:
  //   人の実送信（60日・AIX を除く手打ち 2,516通・scripts/audit-exits-vs-human.ts）をこの出口に通すと、
  //   はい⇔かしこまりました の入れ替え・開口語の除去が 46通あった。中身はどれも人として自然な開口語だった:
  //     「今からでも大丈夫ですか？」→「はい！！お手隙の際にお電話おかけください！！」（→ かしこまりました に書き換えていた）
  //     「抑えるだけ抑えててもいいんですか？」→「はい！！もちろんです😊！！」（同上）
  //     「お願いします！」→「かしこまりました！！お部屋お申込みさせて頂きます！！」（→ はい に書き換えていた）
  //   上の classifyReplyBody の実測でも「引き受け・承諾の中身」は はい77／かしこまりました227、「どちらとも取れない」は 10／9 で、
  //   どちらも普通に使う＝出口で入れ替える根拠が無い（final-check の開口語も 9/21 に「一択」をやめている）。
  //   → 竹内さんが場面を名指しした時（openerStrict）以外は、はい・かしこまりました を入れ替えない・消さない。
  //     ただし「その場で答える中身」に かしこまりました は 1/29 なので、その時だけ はい にする（上の openerBodyRule と同じ線）。
  //     了承・感想だけの場面（decision が はい）に かしこまりました で「ごゆっくりご確認ください」のように動かない中身は 2/39 なので、
  //     その時も はい にする（T14）。かしこまりました を残すのは、中身が「これから動く・ご希望を飲む」時だけ。
  if (!d.openerStrict && body && (op.opener === "hai" || op.opener === "kashikomari")) {
    const bodyKind = classifyReplyBody(body);
    if (op.opener === "kashikomari" && (bodyKind === "answer" || (d.opener === "hai" && bodyKind !== "undertake"))) {
      fixes.push(`開口語「${op.match.trim()}」→「${openerLiteral("hai", op.emoji)}」（その場で答える返信＝はい。実データ はい28／かしこまりました1）`);
      return { rest: `${openerLiteral("hai", op.emoji)}\n${body}`, fixes };
    }
    if (op.canonical) return { rest, fixes };
    fixes.push(`開口語「${op.match.trim()}」を「${openerLiteral(op.opener, op.emoji)}」に正規化`);
    return { rest: `${openerLiteral(op.opener, op.emoji)}\n${body}`, fixes };
  }
  if (!body) return { rest, fixes }; // 開口語だけの本文（本文ゼロ防止フェイルオープン）
  const to = d.opener !== "none" && d.openerAllowed.includes(d.opener) ? openerLiteral(d.opener, op.emoji) : "";
  fixes.push(to ? `開口語「${op.match.trim()}」→「${to}」（decision.opener=${d.opener}）` : `開口語「${op.match.trim()}」を除去（decision.opener=none）`);
  return { rest: to ? `${to}\n${body}` : body, fixes };
}

/**
 * 冒頭の後処理（四者同名の「後処理」）。
 * ① 先頭の挨拶行を剥がす（お待たせ系含む）→ ② 文中の「お待たせ」文節を禁止語として除去 → ③ 開口語層 → ④ decision の挨拶行を差し込む（enforce 時のみ確定、standard/none は LLM が挨拶行を書いた時だけ差し替え）
 */
export function enforceOpening(text: string, d: GreetingDecision): { cleaned: string; fixes: string[] } {
  const fixes: string[] = [];
  let rest = text.trimStart();
  const stripRe = d.kind === "first" ? FIRST_GREETING_SENTENCE_RE : GREETING_STRIP_RE;
  let stripped = false;
  // 2026-10-02 ⑫: 以前のお客様の最初の返事は、挨拶行（GREETING_STRIP_RE）に加えて初回の自己紹介の文だけを剥がす
  //   （FIRST_GREETING_SENTENCE_RE は「ご連絡頂きありがとうございます」「本日ご案内させていただきました鈴木と申します」まで剥がす＝人の文 35会話で当てて目で読んだ）
  const firstIntroRe = d.stripFirstIntro ? RETURNING_FIRST_INTRO_RE : null;
  // 2026-12-24 作業員W1（ed425c2f）: 久しぶりのお客様の最初の返事は LLM が書いた「〇〇さんお久しぶりです！！」の行も剥がす（決定の2行の挨拶に差し替える・重ねない）
  const longHeadRe = d.returningLong ? RETURNING_LONG_HEAD_RE : null;
  // 2026-10-08 竹内さん（り 8f705d16「こんばんは。この時間に送るのおかしい」「お客さんに送る挨拶は『お世話になっております』」）:
  //   時刻の挨拶（こんばんは／こんにちは／おはようございます）も挨拶の行として剥がす（お客様の挨拶のオウム返し）。
  //   standard なら下で決定の挨拶「〇〇さんお世話になっております！！」に差し替わり、今日すでに送っていれば挨拶なし。
  //   竹内さんの手打ち 1,812通で時刻の挨拶から書き出したのは朝の2通だけ（time-greeting.ts）。戻す: TIME_GREETING_R11=off
  const timeOn = timeGreetingEnabled();
  for (let i = 0; i < 4; i++) {
    const tg = timeOn ? stripHeadTimeGreeting(rest) : { text: rest, removed: null };
    if (tg.removed) {
      rest = tg.text.trimStart();
      stripped = true;
      fixes.push(`時刻の挨拶「${tg.removed}」を除去（お客様の挨拶のオウム返し・送る時刻とずれる）`);
      continue;
    }
    if (!(stripRe.test(rest) || (firstIntroRe?.test(rest) ?? false) || (longHeadRe?.test(rest) ?? false))) break;
    rest = rest.replace(stripRe, "");
    if (firstIntroRe) rest = rest.replace(firstIntroRe, "");
    if (longHeadRe) rest = rest.replace(longHeadRe, "");
    stripped = true;
    fixes.push("LLM生成の冒頭挨拶を除去");
  }
  // G32: 「お待たせ」は位置を問わず禁止語。剥がした痕跡は stripped と同じ扱い（standard なら決定論の挨拶行に差し替わる）
  const w = stripWaited(rest);
  if (w.removed) { rest = w.text; stripped = true; fixes.push(`禁止語「お待たせ致しました」の文節を${w.removed}件除去`); }
  rest = rest.trim();
  const o = enforceOpener(rest, d);
  rest = o.rest.trim();
  fixes.push(...o.fixes);
  // 2026-09-12 竹内（あや事例）: 条件フォームを送ってくれた時は感謝の1文から（無ければ本文の先頭に足す。スタッフ実送信の型）
  let thanked = false;
  if (d.conditionFormThanks && rest && !CONDITION_FORM_THANKS_RE.test(rest)) {
    rest = `${CONDITION_FORM_THANKS}\n${rest}`;
    thanked = true;
    fixes.push("条件フォームへの感謝「ご条件お送り頂きありがとうございます」を先頭に追加");
  }
  const touched = stripped || o.fixes.length > 0 || thanked;
  if (!d.enforce) {
    if (!touched) return { cleaned: text, fixes };
    return { cleaned: d.openingLine && stripped ? `${d.openingLine}\n${rest}` : rest || text, fixes };
  }
  if (!d.openingLine) return { cleaned: rest || text, fixes };
  if (!rest) return { cleaned: text.trim() || d.openingLine, fixes }; // 本文ゼロ防止フェイルオープン
  // 2026-10-08 その日最初の会話文の挨拶を必ず置く形（GREETING_DAILY_REQUIRED）: 本文が「〇〇さん」の呼びかけから始まる時は、
  //   挨拶の行に名前があるので本文の頭の呼びかけを外す（「〇〇さんお世話になっております！！⏎〇〇さん…」と名前を重ねない）。
  //   「〇〇さんにオススメ」「〇〇さんのご希望」のように名前が文の一部の時は外さない
  if (d.kind === "standard") {
    // 2026-12-24 作業員W1: 2行の挨拶（久しぶりのお客様「〇〇さんお久しぶりです！！⏎お世話になっております！！」）も1行目から呼び名を取る（1行の挨拶は今と同じ答え）
    const call = d.openingLine.replace(d.nightPrefix, "").split("\n")[0].replace(/(?:お世話になっております|お久しぶりです)！！$/, "");
    if (call && rest.startsWith(call) && !/^[にのがはへもとを]/.test(rest.slice(call.length))) {
      const after = rest.slice(call.length).replace(/^[、,！!。\s　]+/, "");
      if (after) { rest = after; fixes.push(`本文の頭の呼びかけ「${call}」を外した（挨拶の行に名前がある）`); }
    }
  }
  fixes.push(`冒頭を「${d.openingLine}」に固定（${d.kind}/${d.reason}）`);
  return { cleaned: `${d.openingLine}\n${d.kind === "first" ? "\n" : ""}${rest}`, fixes };
}

/** 生成プロンプト【⏰ 挨拶ルール・最優先】を decision から生成（route.ts の greetingNote を置換。四者同名） */
export function buildGreetingNote(d: GreetingDecision, jstHour: number): string {
  const head = "\n【⏰ 挨拶ルール・最優先】";
  const forbidden = (["kashikomari", "hai"] as OpenerKind[]).filter((k) => !d.openerAllowed.includes(k)).map((k) => OPENER_JA[k]);
  const where = d.openingLine ? "挨拶行の次の行" : "先頭";
  // 2026-10-07 7巡目: 「〜で始めても良い」が開口語を誘っていた。人の手打ち（120日・スタッフだけが知る報告と AI の下書きそのままを除く・scripts/audit-r7-opener-branch.ts）は
  //   この決定（開口語なし）の番で 本題から 情報質問 63%（動く中身）/84%（答える中身）・分類不能 57%/85% なのに、AI の下書きは かしこまりました 50%・はい 48%（分類不能）だった。
  //   開口語を置いてよい時を中身で絞る（引き受け＝かしこまりました／はい・いいえの答え＝はい）。戻す: GREETING_OPENER_R7=off
  const r7Opener = process.env.GREETING_OPENER_R7 !== "off";
  const openerLine = d.opener === "none"
    ? `開口語: なし。${where}は本題（回答・物件名・結果・「ご条件お送り頂きありがとうございます！！」のような目的語付きの受領お礼）から始める（${d.openerReason}）${d.openerAllowed.length > 1
      ? (r7Opener
        ? `。スタッフはこの場面で本題から書き出すのが6〜8割。${d.openerAllowed.filter((k) => k !== "none").map((k) => OPENER_JA[k]).join("／")}を置くのは、お客様の依頼をこれから引き受ける時（かしこまりました）・はい／いいえで答えられる問いに「はい」と答える時だけ`
        : `。${d.openerAllowed.filter((k) => k !== "none").map((k) => OPENER_JA[k]).join("／")}で始めても良い`)
      : ""}`
    : r7Opener
      // 7巡目: 旧文「絵文字は「かしこまりました😊！！」「はい😊！！」の位置のみ」が開口語に絵文字を誘っていた。
      //   人の手打ち 60日: かしこまりました 499通で絵文字つき 13%・はい 249通で 45%。AI の下書きは 22%／68%
      // 開口語の後は改行1つ（人の手打ち: 開口語の後に空行 8%・AI の下書き 22%・scripts/audit-r7-style-trend.ts）
      ? `開口語: ${where}は ${OPENER_JA[d.opener]}（${d.openerReason}）。開口語の形は「かしこまりました！！」（スタッフは9割が絵文字なし）／「はい！！」か「はい😊！！」（半々）。開口語の行の後は改行1つで本文（空行を入れない・スタッフは9割）`
      : `開口語: ${where}は ${OPENER_JA[d.opener]}（${d.openerReason}）。絵文字は「かしこまりました😊！！」「はい😊！！」の位置のみ`;
  // 2026-09-18 竹内（ゆうこ事例）: 生成の段階でも「返信の中身で決める」線を渡す（後処理 enforceOpener と同名）
  const bodyRuleLine = d.openerBodyRule
    ? "開口語を置くなら**返信の中身**で決める: その場で答える文（「〜となります」「〜はございません」）なら「はい😊！！」。「かしこまりました」はこれから動く時（確認・手配）とお客様のご希望を飲む時（「13時で可能です」）の語なので、質問に即答するのに使わない。"
    : "";
  // 2026-10-02 夜 竹内さん「かしこまりましたとか違う」: 確かめの質問（「〜ってことですかね？」）への答えは「かしこまりました」で始めない（本題から・答えなら「はい」）
  const confirmQLine = d.openerConfirmQuestion ? "お客様は確かめの質問（「〜ってことですかね？」等）をしている。「かしこまりました」で始めない（答えから書く・はい／いいえが答えなら「はい😊！！」も可）。" : "";
  const psLine = d.propertyShareNoAsk ? "お客様は物件を送ってきただけ（問い・依頼の言葉なし）。「かしこまりました」で始めない（スタッフは 37番中2番だけ）。「お部屋お送り頂きありがとうございます😊！！」か、本題（「お送り頂きました〇〇の募集状況確認させて頂きます！！」）から始める。" : "";
  const vdLine = d.viewingDayNotice ? `お客様の発言は内覧当日の連絡（遅れる・向かっている・付き添い）。返事は${d.kind === "standard" && d.enforce ? "（決まった挨拶の行の後に）" : ""}「${VIEWING_DAY_NOTICE_REPLY}」の2行だけ（${d.kind === "standard" && d.enforce ? "" : "挨拶・"}「全然大丈夫です」「遅れて問題ございません」「現地でお待ちしております」「〇時に〇〇でお待ちしております」は足さない・スタッフの実送信 12/17 がこの形）。` : "";
  const forbidLine = vdLine + psLine + confirmQLine + bodyRuleLine + (forbidden.length ? `開口語の禁止: ${forbidden.join("／")}で始めない。` : "")
    + (d.conditionFormThanks ? `お客様が条件フォームを送ってくれたので、${where}は必ず「${CONDITION_FORM_THANKS}」（フォームへの感謝）→ 続けてお客様の条件（エリア・家賃・間取り等をお客様の語のまま）で物件をピックアップしてお送りする宣言。` : "");
  // 2026-10-08 竹内さん（り 8f705d16）: 時刻の挨拶は書かない（お客様が「こんばんは」と書いていてもまねない）。TIME_GREETING_R11=off で旧
  const timeLine = timeGreetingEnabled() ? "「こんばんは」「こんにちは」「おはようございます」の時刻の挨拶は書かない（お客様が時刻の挨拶で始めていてもまねない・送る時刻とずれる。竹内さんは時刻の挨拶を使わず、挨拶は「〇〇さんお世話になっております！！」だけ）。" : "";
  const common = `${timeLine}「お待たせ致しました」「お待たせしました」は禁止語（返信を待たせた体裁を作らない。結果報告でも使わない）。「ありがとうございます」「ご連絡ありがとうございます」だけの書き出しは禁止（目的語付き「〇〇お送り頂きありがとうございます」は可）。「夜遅くに失礼します」「夜分遅くに失礼致します」は返信に書かない（時間帯を問わず）。`;
  switch (d.kind) {
    case "first":
      return `${head}これはお客様への【はじめての返信】。必ず「${d.openingLine}」で始める（一字一句変更・省略・追加禁止。この行の後に空行を挟んで本文）。この後に「かしこまりました」「はい」を続けない。${common}`;
    case "late_apology":
      return `${head}お客様が結果を催促している。必ず「${d.openingLine}」で始める（一字一句変更禁止。この行の後に改行して現状事実1文＋次アクション1文）。この行が開口語を兼ねるので「かしこまりました」「はい」を置かない。${common}`;
    case "standard": {
      // G33（2026-09-20 竹内「お客さんの名前入れる部分注意して」）: 挨拶行は**必須ではない**。
      //   旧文言は「長い返信・重要な連絡・結果報告の先頭行は固定」だったが、実送信（直近120日・当日はじめて
      //   の送信 1312通／はじめまして除く）は「お世話になっております」33%。長さ別でも 3.2%／26.0%／45.2%／
      //   37.5%／9.6% と**どこも過半数に届かず**、300字以上ではむしろ 9.6% ＝ 旧文言と逆だった。
      //   設計知見「必須にしてよいのは過半数が守っている形だけ」により、固定をやめて実測の比率を見せる。
      //   下書き→実送信の差分でも「お世話→名前」92件・「お世話→なし」94件がこの付けすぎ由来（計186件）。
      //   夜間接頭辞がある時だけは enforce=true（後処理が先頭を固定する）ので、従来どおり固定と伝える。
      if (d.enforce && !d.nightPrefix) {
        // 2026-10-08 竹内さん: その日最初の会話文は必ず「〇〇さんお世話になっております！！」（後処理 enforceOpening が先頭を固定する）
        return `${head}現在${jstHour}時台（JST）・本日この方への最初の送信（${d.reason}）。先頭行は必ず「${d.openingLine}」（一字一句変更・省略禁止。名前の後で改行しない。この行の後に改行して本文）。${openerLine}。${forbidLine}${common}`;
      }
      if (d.enforce) {
        return `${head}現在${jstHour}時台（JST）・深夜帯のため先頭行は「${d.openingLine}」で固定（一字一句変更禁止。この行の後に改行して本文）。${openerLine}。${forbidLine}${common}`;
      }
      const callOnly = d.openingLine.replace(d.nightPrefix, "").replace(/お世話になっております！！$/, "");
      const choices = [
        "本題からすぐ入る（約30%）",
        `「${d.openingLine}」を置く（約33%・置くなら一字一句変更禁止）`,
        "開口語（かしこまりました／はい）から入る（約19%）",
        callOnly ? `「${callOnly}」だけ置いて改行し本題（約8%）` : "",
      ].filter(Boolean);
      return `${head}現在${jstHour}時台（JST）・本日この方への送信はまだ（${d.reason}）。冒頭は次から場面で選ぶ（カッコ内は実際のスタッフの割合）: ${choices.join("／")}。「${d.openingLine}」は**必須ではない**（実送信の1/3）。短い返信・その場で答える返信・物件や資料をそのまま送る長文には置かず、本題か開口語から始める。${openerLine}。${forbidLine}${common}`;
    }
    default:
      return `${head}本日の会話で冒頭挨拶は使用済み（${d.reason}）。「お世話になっております」「いつもありがとうございます」を書かない。${d.nightPrefix ? `ただし深夜帯のため先頭行は「${d.nightPrefix}」で固定（この行の後に改行して本文）。` : ""}${openerLine}。${forbidLine}${common}`;
  }
}
