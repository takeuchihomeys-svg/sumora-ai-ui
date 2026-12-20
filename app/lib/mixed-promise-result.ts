/**
 * 2026-12-18 作業員W1（竹内さんの決め「中身で分ける」・統括役の依頼）スイッチ MIXED_PROMISE_RESULT_SPLIT（既定 off）。
 *
 * 1通の返信に【確認の約束】（「お送り頂きましたお部屋の募集状況確認させて頂きます」）と【確認の結果】（「〇〇はお申込みをお受けできない…とのご返答でした」）が
 * 一緒に書かれた時、【物件確認した】の要対応を「本文で済み」にするか:
 *   - 約束した物件と結果を書いた物件が別 → 要対応を残す（約束した方の確認がまだ）
 *   - 同じ物件 → 本文で済み（今まで通り）
 * 実例: 7f73dc32 11/24 10:52（約束＝お送り頂いたお部屋／結果＝前に申し込んだ別の物件）で済みに閉じ、同じ日 18:55 にスタッフが【物件確認した】を押した。
 *
 * 分け方（語の一覧で AIX を決めるのではなく、本文の中の2つの文の「何について」を比べるだけ）:
 *   約束の文 … 「確認させて頂きます／確認致します」（条件付き「次第」「でしたら」・探し続ける宣言・結果の文そのものは除く）
 *   別の物件 … 両方に物件名があって重ならない／結果に名前があり約束に名前が無く「お送り頂いた・他の・追加・残り」の印がある／
 *               結果に名前が無くても約束に「他の・別の・追加・残り」の印がある
 *   それ以外（両方名前なし・名前が重なる）… 同じ物件として済み（今まで通り＝誤って残すより今の形を守る）
 */
// 2026-12-18 統括役の指摘（Vercel ビルド ERROR）: aix-item-cleanup は画面の部品 brain-attention からも読まれる＝switch-stage（node:async_hooks）を import しない。段階は staged-global の口で読む
import { stagedOnGlobal } from "./staged-global";
import { confirmPropertyNameOf, isPropertyWatchDeclaration } from "./action-ledger";

type Env = Record<string, string | undefined>;
export const mixedPromiseResultSplitOn = (env: Env = typeof process !== "undefined" ? process.env : {}) =>
  stagedOnGlobal("MIXED_PROMISE_RESULT_SPLIT", env);

const sentencesOf = (t: string) => t.split(/\n|(?<=[。！!？?])(?![。！!？?])/).map((s) => s.trim()).filter(Boolean);
const PROMISE_RE = /確認(?:を)?(?:させて(?:頂|いただ)きます|(?:致|いた)します)/;
const CONDITIONAL_RE = /次第|でしたら|ましたら|(?:頂|いただ)ければ/;
/** 約束の文が結果とは別の物件を指す印 */
const OTHER_MARK_RE = /他の|ほかの|別の|追加|残り/;
const SENT_MARK_RE = /お送り(?:頂|いただ)(?:きました|いた)|お送りいただきました/;
const GENERIC_HEAD_RE = /^(?:こちら|そちら|お部屋|物件|お送り|ご紹介|ご案内|管理会社|確認|先ほど|現在|本日|また|なお|ちなみに|[ぁ-ゖ])/;

/** 結果の文の主語の物件名（「アーバネックス堺筋本町は…」「〇〇 301号室につきまして…」）。名前でなければ null */
export function reportHeadName(sentence: string): string | null {
  const s = sentence.normalize("NFKC").trim();
  const m = /^(.{2,30}?)(?:は|につきまして|について|の(?:募集|お部屋|管理会社|空き|ご入居))/.exec(s);
  if (!m) return null;
  const name = m[1].replace(/\s*[0-9]{2,4}号室$/, "").trim();
  if (name.length < 2 || GENERIC_HEAD_RE.test(name) || /[、。!！?？]/.test(name)) return null;
  return name;
}

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");
const overlap = (a: string, b: string) => { const x = norm(a), y = norm(b); return x.includes(y) || y.includes(x); };

export type MixedSplit = { mixed: boolean; same: boolean; why: string; promise?: string; reportName?: string | null; promiseNames?: string[] };

/** 本文 text と、その中の結果の文 report から、約束と結果が同じ物件かを分ける（純関数） */
export function splitMixedPromiseResult(text: string, report: string): MixedSplit {
  const rep = report.trim();
  const promises = sentencesOf(text).filter((s) => PROMISE_RE.test(s) && !CONDITIONAL_RE.test(s) && !isPropertyWatchDeclaration(s) && !rep.includes(s) && !s.includes(rep));
  if (!promises.length) return { mixed: false, same: true, why: "no_promise" };
  const reportName = reportHeadName(rep);
  const promiseNames = promises.map((p) => confirmPropertyNameOf(p) ?? reportHeadName(p)).filter((x): x is string => !!x);
  const p0 = promises[0];
  if (reportName && promiseNames.some((n) => n.split("・").some((x) => overlap(x, reportName)))) return { mixed: true, same: true, why: "same_name", promise: p0, reportName, promiseNames };
  if (reportName && promiseNames.length) return { mixed: true, same: false, why: "different_names", promise: p0, reportName, promiseNames };
  const other = promises.some((p) => OTHER_MARK_RE.test(p));
  const sent = promises.some((p) => SENT_MARK_RE.test(p));
  if (reportName && (other || sent)) return { mixed: true, same: false, why: "named_result_vs_other_rooms", promise: p0, reportName, promiseNames };
  if (!reportName && other) return { mixed: true, same: false, why: "other_rooms_mark", promise: p0, reportName, promiseNames };
  return { mixed: true, same: true, why: "unclear_keep_current", promise: p0, reportName, promiseNames };
}
