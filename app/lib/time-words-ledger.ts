// app/lib/time-words-ledger.ts — 文を書く・判断する LLM に「時を表す言葉がいつ言われたか」と「今日」を渡す共通の1か所（純関数）
//
// 2026-12-10 作業員L2（竹内さん 12/10 夕「日付把握していない等も含めて根本的な部分の土台入れたり…他でもちゃんと応用して出来るのか」）:
//   aya ae321772: 9/23 のお客様「年明けに連絡します」を、日付の無い履歴で読んだ最終チェックの書き直しが
//   12/10 に「年明けにご連絡ありがとうございます」と書いた（今日と発言の日が LLM に届いていなかった）。
//   同じ穴を LLM 呼び出しごとに点検すると、履歴の行に日付が無い所が多い（生成・AIX の文・最終チェックの点検・整形・強化）。
//   履歴の行の形（「スモラ:」「お客様:」で始まる）は多くの正規表現が頼っているので変えない。代わりに
//   「時の言葉を含む今日より前の発言」だけを、発言の日・何日前つきで別の段に並べる（どの呼び出しも同じ関数で）。
//   スイッチ PROMPT_TIME_WORDS_LEDGER（段・既定 off）。判定は呼ぶ側で timeWordsLedgerOn() を見る。
import { jstDayStartMs, jstParts, WEEKDAYS_JA } from "./jst-date";
import { stagedOnGlobal } from "./staged-global";
import { noteWriterMark } from "./writer-mark"; // 2027-01-02 作業員W2（#2253 Q4・統括役の決め: 印なしだけが欠けの部品の印・今夜の形（ア）＝部品の中の口）

type Env = Record<string, string | undefined>;
const DAY_MS = 24 * 3600 * 1000;

export function timeWordsLedgerOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("PROMPT_TIME_WORDS_LEDGER", env);
}

/** 時を表す言葉（季節・月・週・日・「先日／後日／また連絡」）。数字の月は「〇月」「〇月末」等 */
export const TIME_WORD_RE = new RegExp([
  "年明け", "年始", "年末", "年内", "年度", "来年", "今年", "去年", "昨年",
  "再来月", "来月", "今月", "先月", "月末", "月初", "上旬", "中旬", "下旬",
  "再来週", "来週", "今週", "先週", "週末", "週明け",
  "明後日", "あさって", "明日", "あした", "昨日", "今日", "本日", "今夜", "今晩",
  "お盆", "GW", "ゴールデンウィーク", "連休", "正月", "春", "夏", "秋", "冬",
  "[0-9０-９]{1,2}月", "先日", "後日", "近々", "落ち着いたら", "また(?:改めて)?(?:ご)?連絡", "改めて(?:ご)?連絡",
].join("|"));

export type LedgerMsg = { sender: string; text: string | null | undefined; createdAt: string | number | null | undefined };

function dayLabel(ms: number): string {
  const p = jstParts(ms);
  return `${p.m}/${p.d}（${WEEKDAYS_JA[p.dow]}）`;
}

/** 当たった語の前後を短く切り出す（1行・改行は空白） */
function excerpt(text: string, idx: number, len: number): string {
  const flat = text.replace(/\s+/g, " ");
  const at = Math.max(0, Math.min(idx, flat.length));
  const s = Math.max(0, at - 24);
  const e = Math.min(flat.length, at + len + 24);
  return `${s > 0 ? "…" : ""}${flat.slice(s, e)}${e < flat.length ? "…" : ""}`;
}

/**
 * 今日（JST）より前の発言で、時の言葉を含む物を新しい順に max 件。無ければ ""。
 * 申込の書類・画像・スタンプだけの行は見ない（[画像] 等）。今日の発言は「今日」と同じ日なので並べない（生成の時刻の段が受け持つ）。
 */
export function buildTimeWordsLedger(msgs: ReadonlyArray<LedgerMsg>, nowMs: number, opts: { max?: number } = {}): string {
  const max = opts.max ?? 6;
  const todayStart = jstDayStartMs(nowMs);
  const rows: string[] = [];
  for (let i = msgs.length - 1; i >= 0 && rows.length < max; i--) {
    const m = msgs[i];
    const text = String(m?.text ?? "");
    if (!text || /^\s*\[(?:画像|動画|スタンプ|ファイル)[^\]]*\]\s*$/.test(text)) continue;
    const t = typeof m.createdAt === "number" ? m.createdAt : Date.parse(String(m.createdAt ?? ""));
    if (!Number.isFinite(t) || t >= todayStart) continue;
    const hit = TIME_WORD_RE.exec(text.replace(/\s+/g, " "));
    if (!hit) continue;
    const days = Math.round((todayStart - jstDayStartMs(t)) / DAY_MS);
    const who = m.sender === "customer" ? "お客様" : "こちら";
    rows.push(`・${dayLabel(t)}・${days}日前 ${who}「${excerpt(text, hit.index, hit[0].length)}」`);
  }
  if (rows.length === 0) return "";
  if (timeWordsLedgerOn()) noteWriterMark("time_words_ledger", rows.length); // 書き手の印（on の時だけ・行の数）
  return `\n\n【🗓 時を表す言葉の発言日（今日は ${dayLabel(nowMs)}・日本時間）】\n${rows.join("\n")}\n` +
    "→ 履歴の「年明け」「来月」「明日」「〇月」「先日」等は、その発言の日から数えた時。今日と比べ、まだ来ていない時期を来た事のように書かない" +
    "（例: 9/23 の「年明けに連絡します」は 12/10 にはまだ年明け前）。前の発言の時の言葉を受ける時は、今日から見た言い方に直すか日付に触れない。";
}

/** 【現在時刻】の1行（日付の無い呼び出しに足す共通の形） */
export function nowFloorLine(nowMs: number): string {
  const p = jstParts(nowMs);
  return `【現在時刻】${p.y}/${p.m}/${p.d}（${WEEKDAYS_JA[p.dow]}）${p.hour}:${String(p.minute).padStart(2, "0")} JST`;
}
