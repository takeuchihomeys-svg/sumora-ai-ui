// app/lib/draft-text.ts
// 保存されている下書き（conversations.ai_draft）を「お客様に送る文」に直す（純関数・DB 依存なし）。
//
// 2026-09-18 竹内「これ文の生成とかは返信の下書き通りになるよね、今までのセットされている」の確認中に見つけた穴:
//   画面（page.tsx）は ai_draft を stripInternalTagsOrNull で内部タグを外してから入力欄に出しているのに、
//   自動返信は**生の ai_draft** を送ろうとしていた。つまり
//     ・内部タグ（<<<STOP_REASON:…>>> 等）が入った下書きは、自動返信では送られない（安全側だが黙って止まる）
//     ・もし止め忘れれば、画面に出ていない社内向けの文字がお客様に飛ぶ
//   → 画面と自動返信が**同じ関数**を使う（設計知見「同じ判定は同じ関数・四者同名」）。
//
// これを通した文は、**スタッフが入力欄で見ている文とまったく同じ**になる。
import { stripMetaNarration, isNotACustomerReply, stripMarkdownEmphasis } from "./meta-narration";
import { collapseRepeatedOpener, tidyAckForm } from "./opener-repeat";
// 2026-09-20 竹内（S さん事例）: 受け取っていない申込を「受け取りました」と書く捏造を落とす
import { stripApplyReceivedClaim } from "./apply-claim";

/**
 * 「この会話は締まっているので返信しない」の印（2026-09-21 竹内さんの判断）。
 * 竹内「文締めることなくて完全にしまってたら返信しなくて大丈夫」
 * 判定は app/lib/previous-send-note.ts の shouldSkipDraftAfterClosing。
 */
export const DRAFT_SENTINEL_NO_REPLY = "[返信不要]";
/** 本文として使えない印（社内用の合図）。これが本文全体なら送る物は無い */
const DRAFT_SENTINELS: ReadonlySet<string> = new Set(["[AIX誘導中]", "__SHOWN__", "[画像のみ]", DRAFT_SENTINEL_NO_REPLY]);

/** その文字列が「本文ではない印」か（画面・自動返信・生成の3者が同じ判定を見る） */
export function isDraftSentinel(text: string | null | undefined): boolean {
  return DRAFT_SENTINELS.has((text ?? "").trim());
}
/** 生成に失敗した時の画面向けの置き文（お客様への文ではない） */
const FAILURE_PLACEHOLDER_RE = /^[（(]AI返信の生成に失敗/;

/**
 * 末尾に残った孤立の「」」を落とす（開きの「」より閉じの「」」が多い時だけ・末尾だけ）。
 *
 * 2026-09-23 S2／S4 の実測: 生成の末尾に「」」が残る回が 1/3（手本の「スモラ: 「…」」の引用符を写す型）。
 *   最終チェックは warning 止まりで本文に残っていた。
 *   実送信 365日で「変わる通」は scripts/audit-s9-gap-lines.ts C で 0 通＝誤削除0 なので出口で落とす。
 *   ⚠ 対になっている「」」（「〇〇」と物件名を囲む形）は数が釣り合うので触らない。
 */
export function stripOrphanClosingQuote(text: string): string {
  let t = text.replace(/\s+$/, "");
  let changed = false;
  while (t.endsWith("」")) {
    const open = (t.match(/「/g) ?? []).length;
    const close = (t.match(/」/g) ?? []).length;
    if (close <= open) break;
    t = t.slice(0, -1).replace(/\s+$/, "");
    changed = true;
  }
  return changed ? t : text;
}

/**
 * 下書きから内部メタタグ（スタッフ向けの社内指示）を外す。
 * 顧客向けの返信文に絶対に混ぜてはいけない物だけを落とす。
 */
/**
 * 2026-12-10 作業員D（統括役）: 生成のストリームの内部の印（<<<FINAL_CHECK:…>>>・<<<SUGGESTED_AIX:…>>>・<<<STOP_REASON:…>>> 等）を
 * 保存の前に全部外す（下書きを保存する3つの口＝cron の generate-pending-drafts・generate-draft-bg・generate-draft-bg-async が使う）。
 * 実物: 見張りの控え 18159（d88bc551・11/26）の下書きが「<<<FINAL_CHECK:{…}>>>」だけだった（本文が空の生成で、保存の口が
 * SUGGESTED_AIX と STOP_REASON しか外していなかった）。画面・自動返信は draftToSendableText で外すので送られてはいないが、
 * 印だけの下書きが ai_draft に座ると作り直しの口（ai_draft IS NULL の時だけ保存）が止まる。外して空なら「空の生成」として扱う。
 * 誤削除0: 実送信 365日 12,031通に「<<<」は 0通（stripInternalTags の 9/20 の監査）＋見張りの控え全 3,249番で「<<<」を含む下書き 9番は全部この印（12/10 の監査）。
 */
export function stripStreamTrailers(text: string | null | undefined): string {
  return String(text ?? "").replace(/\n?<<<[A-Z_]{3,}:[\s\S]*?(?:>>>|$)/g, "").trim();
}

export function stripInternalTags(text: string): string {
  let t = text
    // 2026-09-20 竹内「他にも文生成の問題起きないか徹底的にテスト」:
    //   旧実装は閉じタグ（>>>）を**必須**にしていたため、生成のストリームが途中で切れたトレーラーが
    //   剥がれずに本文へ残っていた。実物（下書き5件・最新 9/18）:
    //     「…確認出来次第ご連絡させて頂きます😌！！ <<<FINAL_CHECK:{"ok":true,"issu」＝JSON が途中で終わっている。
    //   閉じタグが無ければ**末尾まで**落とす。またタグ名を並べるのをやめて <<<大文字:…> の形で1本化し、
    //   これから増える内部タグも自動で落ちるようにする（実送信365日 12,031通に「<<<」「>>>」は**0通**＝誤削除0）。
    .replace(/\n?<<<[A-Z_]{3,}:[\s\S]*?(?:>>>|$)/g, "")
    // 2026-09-20: スタッフ向けの注記を AI が本文の先頭に書き写すことがある（プロンプトの見出しを写す型）。
    //   実物「【⚠️センシティブ案件: この返信案は参考のみ。送信前に必ず手動確認（キャンセル・リスケ検知）】」
    //   注記の行だけ落として本文は残す（実送信に「⚠」は**0通**＝誤削除0。物件名の【…】には ⚠ が無いので当たらない）
    .replace(/(^|\n)[ \t]*【[^】\n]{0,6}⚠[^】\n]{0,80}】[ \t]*/g, "$1")
    .trim();
  // AI が返信全体を「」で囲んで出力することがある → 先頭「末尾」のペアのみ除去
  if (t.startsWith("「") && t.endsWith("」")) t = t.slice(1, -1).trim();
  // 2026-09-23: 末尾に孤立した「」」だけが残る回（手本の引用符の写し）。実送信365日で変わる通は0＝誤削除0
  t = stripOrphanClosingQuote(t);
  // 2026-09-18 竹内: Markdown の強調記号は LINE では記号のまま出る（中の文字は残す）
  t = stripMarkdownEmphasis(t);
  // 2026-09-15 竹内「こんなの絶対にいれない」: AI の作業メモは入力欄の入口でも落とす
  t = stripMetaNarration(t).text;
  // 2026-09-20 竹内（S さん事例）「まだ申込情報の意味不明なのが出ている」:
  //   受け取っていない申込を「お申込み情報を確かに受け取りました」と書く捏造を落とす。
  //   竹内さんの言う「申込情報」＝ AIX【申込へ】が送る**申込フォーマット**で、
  //   それが記入されて返ってきた時でもスタッフは「お送りいただきありがとうございます」と書き、
  //   「受け取りました」とは**誰も書かない**（実送信365日 12,046通で 0通）。
  //   全件監査: 実送信0件・手本0件が変わり、下書きで変わるのは捏造の1件だけ（scripts/audit-apply-claim.ts）。
  t = stripApplyReceivedClaim(t).text;
  return t;
}

/**
 * DB から読んだ ai_draft を「送れる本文」に直す。送る物が無ければ null。
 * 画面の入力欄に出す文と、自動返信で送る文は、必ずこの関数を通した物にする。
 */
export function draftToSendableText(text: string | null | undefined): string | null {
  if (!text) return null;
  const raw = text.trim();
  if (DRAFT_SENTINELS.has(raw)) return null;
  if (FAILURE_PLACEHOLDER_RE.test(raw)) return null;
  // 2026-09-18 竹内「社内への確認みたいな文は絶対に送らない・テキストボックスにも入らないように」:
  //   文全体が「返信そのもの／この会話そのもの」について述べている＝お客様への返信ではない。
  //   一部を削るのではなく**丸ごと使わない**（削ると残りが意味を成さず、かえって危ない）
  if (isNotACustomerReply(raw)) return null;
  // 2026-10-06 ⑫（ゆいと「かしこまりました が並んでいる」）: 画面・送信の直前の最後の網でも続く同じ開口語の行を1つに（どの出口の後に重なっても残さない）
  // 2026-10-20 竹内さん（18c6ef71）: 同じ段の中で重なった「かしこまりました」を1つに（ACK_DEDUPE・既定 on）・挨拶の段に付いた受けを中身の段の頭へ（ACK_BLOCK_PLACE・10/21 から既定 on）
  const out = tidyAckForm(collapseRepeatedOpener(stripInternalTags(raw)).text);
  if (!out) return null;
  // 整形した後に社内向けの文だけが残った場合も使わない（先頭だけ削れて後ろが残る形を塞ぐ）
  if (isNotACustomerReply(out)) return null;
  return out;
}

/**
 * 2026-10-02 ⑫（YUMA の実送信テストの送る前の点検で見つけた・竹内さんの指示「行末の空白を落とす・人の文で確かめてから」）:
 *   AI の下書きの行末の空白（半角・全角・タブ）を落とす。空白だけの行は空行になる（LINE の見た目は同じ）。
 *   人の手打ち 365日 7,078通で行末の空白は58通（申込フォームの欄名の後ろ・日時の後ろ）＝見えない・意味を持たせていない
 *   （scripts/audit-trailing-space.ts）。スタッフが直した文には当てない（generate-reply の下書きだけ）
 */
export function stripTrailingLineSpaces(text: string): string {
  return String(text ?? "").replace(/[ \t　]+(?=\n|$)/g, "");
}

/**
 * 2026-10-02 ⑫ 6巡目（YUMA の再生 first_contact_02・DeepSeek）: 下書きに「【 日付:10/2(金)】」の行が出て、その後に初回の自己紹介が2回目として並んだ。
 *   日付だけの【】の行（日付の見出し）を落とす。人の手打ち 365日 13,630通で この形の行は 0（【物件名 号室】・【お待ち合わせ場所】は日付だけではないので当たらない）
 */
const DATE_TAG_LINE_RE = /^\s*【\s*(?:日付\s*[:：]?\s*)?(?:\d{4}[\/-])?\d{1,2}\s*[\/月]\s*\d{1,2}日?\s*(?:[（(][月火水木金土日][）)])?\s*】\s*$/;
export function stripSystemDateTagLines(text: string): string {
  const src = String(text ?? "");
  if (!src.split("\n").some((l) => DATE_TAG_LINE_RE.test(l))) return src;
  return src.split("\n").filter((l) => !DATE_TAG_LINE_RE.test(l)).join("\n").replace(/\n{3,}/g, "\n\n");
}

/**
 * 2026-10-02 ⑫: 初回の自己紹介の文（「この度ご連絡頂きありがとうございます」「…担当させて頂きます…と申します」）の2回目以降を落とす。
 *   人の手打ち 365日 13,630通で同じ自己紹介の文を2回書いた通は 0
 */
const INTRO_SENTENCE_RE = /[^\n！!。]*(?:この度ご連絡頂きありがとうございます|担当させて頂きます[^\n！!。]{0,10}と申します)[！!。]*/g;
export function dedupeFirstIntroSentences(text: string): string {
  const src = String(text ?? "");
  const seen = new Set<string>();
  let changed = false;
  const out = src.replace(INTRO_SENTENCE_RE, (s) => {
    const key = s.replace(/^.*?(この度ご連絡|担当させて頂きます)/, "$1").replace(/[！!。\s]/g, "");
    if (seen.has(key)) { changed = true; return ""; }
    seen.add(key);
    return s;
  });
  if (!changed) return src;
  return out.split("\n").filter((l, i, arr) => l.trim() !== "" || (i > 0 && arr[i - 1].trim() !== "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
