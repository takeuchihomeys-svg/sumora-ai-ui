// app/lib/reply-breaks.ts — 返信の段落の空行を通の長さで整える（純関数・DB/LLM なし・空白だけを変える＝字は消さない）
//
// 2026-12-24 作業員W1（竹内さんの決め KB ad98546a「返信の段落の空行は長さで分ける — 140字以上の通は挨拶・答え・約束・締めの段ごとに1行あけ、それより短い通は詰めて書く」）
//   竹内さんの返信の番（60日・最初の連投・1通ずつ）: 140字以上 53/56 通で空行あり（初回の名乗りの通 29/29・それ以外 24/27）・60〜139字 21/58・60字未満 2/17。
//   下書き: 140字以上 48/60（初回 31/31・それ以外 17/29）・60〜139字 18/41・60字未満 1/21。
//   ここで直すのは決めがはっきりしている2つだけ:
//     ① 140字未満の通は空行を詰める（初回の名乗りの通は除く＝竹内さんの 60〜139字の初回の通は 2/2 で空行あり・今の enforceOpening の初回の形）
//     ② 140字以上で空行が1つも無い通は、頭の挨拶の行（〇〇さんお世話になっております！！ 等）の後に1行あける（竹内さんの挨拶の後の境目 33/39 が空行）
//   140字以上の通の挨拶の後以外の段（答え・約束・締めの間）は、竹内さんの実送信でも段の変わり目の約半分（71/171）しか空行が無く、決めの「段ごと」とずれる
//   ＝決めの細部が分からないので触らない（W1 の問いの束へ）。AIX の文（60〜139字は 26通中21通で空行あり・竹内さんがそのまま送る型の文）も触らない（同じく問いへ）。
//   → 2026-12-24 竹内さんの答え（KB 238d40e8・owner_questions 674d88cc「挨拶の後は必ず・他は切れ目」）: 挨拶の行の後は**必ず**1行あける・
//     答え・約束・締めの間は話が変わる所だけ（AI に任せる）・締めの前は必ず空けるとはしない。
//     ＝②を「空行が1つも無い通」だけでなく、**ほかに空行がある通でも挨拶の行の直後が詰まっていれば**1行あける形に広げた（字は消さない・ほかの空行は書き手のまま）。
//   1つの下書きが画面で2通に分かれる時（draft-bubbles.splitDraftBubbles）は、1通ずつの長さで決める（分かれ目の空白は元のまま）。
//   REPLY_BREAKS_BY_LENGTH（既定 off・段の表で読む）。出口は generate-reply の仕上げ（tidy の後と修正ループの後）
import { splitDraftBubbles } from "./draft-bubbles";

type SwEnv = Record<string, string | undefined>;
export function replyBreaksByLengthOn(env: SwEnv = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: SwEnv, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("REPLY_BREAKS_BY_LENGTH", env, { kind: "off" }) : (env.REPLY_BREAKS_BY_LENGTH ?? "").trim().toLowerCase() === "on";
}

export const BREAK_LONG_CHARS = 140;
const BLANK_RE = /\n[ \t　]*\n/;
/** 頭の挨拶の行（1行に挨拶だけ。名前つき・2行の久しぶりの挨拶も） */
const GREETING_LINE_RE = /^[ \t　]*(?:[^\n！!。]{0,15}(?:さん|様))?[、,]?(?:お世話になっております|いつもお世話になっております|お久しぶりです|ご無沙汰しております)[！!😊😌]*[ \t　]*$/u;
/** 初回の名乗りの通（はじめまして・担当させて頂きます・と申します）＝短くても空行を詰めない */
const FIRST_INTRO_RE = /はじめまして|初めまして|担当させて(?:頂き|いただき)ます|と申します/;
/** 通の字数（空白・改行・見えない区切りを除く） */
export const bubbleChars = (s: string) => s.replace(/[\s　⁣]/g, "").length;

/** 1通の空行を長さで整える */
export function breaksOfBubble(b: string): { text: string; change: string | null } {
  const chars = bubbleChars(b);
  if (!chars) return { text: b, change: null };
  if (chars < BREAK_LONG_CHARS) {
    if (!BLANK_RE.test(b) || FIRST_INTRO_RE.test(b.split("\n").slice(0, 4).join("\n"))) return { text: b, change: null };
    return { text: b.replace(/\n(?:[ \t　]*\n)+/g, "\n"), change: `${chars}字の通の空行を詰めた` };
  }
  // 238d40e8: 挨拶の行の後は必ず1行（ほかに空行があっても挨拶の直後が詰まっていれば）。ほかの段の間は書き手に任せる
  const lines = b.split("\n");
  let k = 0;
  while (k < lines.length && !lines[k].trim()) k++;
  let g = k;
  while (g < lines.length && GREETING_LINE_RE.test(lines[g])) g++;
  if (g === k || g >= lines.length || !lines[g].trim() || !lines.slice(g).some((l) => l.trim())) return { text: b, change: null };
  return { text: [...lines.slice(0, g), "", ...lines.slice(g)].join("\n"), change: `${chars}字の通の挨拶の行の後に1行あけた` };
}

/** 下書き全体（画面で2通に分かれる時は1通ずつ） */
export function breaksByLength(text: string): { text: string; changes: string[] } {
  const src = String(text ?? "");
  if (!src.trim()) return { text: src, changes: [] };
  const sp = splitDraftBubbles(src);
  if (sp && src.startsWith(sp[0])) {
    const at = src.indexOf(sp[1], sp[0].length);
    if (at >= 0) {
      const gap = src.slice(sp[0].length, at), tail = src.slice(at + sp[1].length);
      const a = breaksOfBubble(sp[0]), b = breaksOfBubble(sp[1]);
      const changes = [a.change && `1通目: ${a.change}`, b.change && `2通目: ${b.change}`].filter((x): x is string => !!x);
      return { text: changes.length ? `${a.text}${gap}${b.text}${tail}` : src, changes };
    }
  }
  const one = breaksOfBubble(src);
  return { text: one.text, changes: one.change ? [one.change] : [] };
}
