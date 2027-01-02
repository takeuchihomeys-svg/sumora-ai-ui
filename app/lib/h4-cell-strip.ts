// app/lib/h4-cell-strip.ts — 往復の型（PAIR_MATRIX）がブレインの方向を上書きした番で、ブレインの本質に無い確認の約束（H4）を出口で消す（純関数・DB/LLM なし）
//
// 2026-12-10 作業員F（統括役の決め・はたけ 54f412ce の型・read-to-use ⑧ の30日の数え）:
//   送った番 850 のうち H4 が下書きに残った番 11: スタッフは確認を送らなかった 7・スタッフも確認を送った 4（型なし2・PD_QUESTION1・PS_POSITIVE1）。
//   全体で消すと誤り4＝全体の線は引けない。型が方向の先頭に立った番で、型が CR_ANY・ANY_QUESTION・PS_QUESTION・ANY_FAREWELL の時だけ 5/5 正しい（誤り0・n=5 と少ない）。
//   出口の書き換えは誤削除0の線だけ入れる決まり（おかしな文を1通見つけた時の 5）。この4型だけ・既定 off・C の4型×2問（消すのが正しい番／スタッフも確認を送った番の守り）で段を決める。
//   消すのは「確認の約束」の1文がその行のすべての時だけ（行の途中の一部は消さない＝誤削除を避ける）。消した後に本文が残らない時は消さない。
//   スイッチ H4_CELL_STRIP（段階で読む・既定 off）
//
// 2026-12-24 作業員W2（統括役・外れの型 C の q597 54f412ce・本番30日の送った番 892 の H4 10番に当てて目で読んだ）:
//   ① 消すのは最初の1行だけだった → q597 は「〜管理会社に確認させて頂きます」の行だけ消え、次の行「確認出来次第ご連絡させて頂きます！！」が
//     主語なしで残った（H4 が残ったまま・文が崩れる）。H4＝本質に確認が1つも無い番なので、行ごとの確認の約束は全部消す（3行まで）。
//     どれか1つでも行の一部の約束なら何も消さない（今まで通り・半分だけ消すと文が崩れる）。
//   ② お客様が送る事を条件にした確認（「お送り頂き次第、募集状況を確認させて頂きます」）は誘いで、30日の3番（q581 4e5daff0・q668 a59bedf9・
//     q607 54f412ce 12-07）すべてでスタッフも同じ意味（送ってくだされば確かめる・見積を送る）を書いた → 消さない（その行があれば何も消さない）。
//   ③ 消した行のすぐ次の行が「並行して、」で始まる時は、その言い出しだけ外す（何と並行かが消えるため・b37b3859 12-11）。
//   30日: 4型×型が先頭×H4 の4番のうち行ごと3番（9faff2ec・54f412ce 12-10・b37b3859）を消す・スタッフも確認を送った番 0・条件付きの誘い 0。
//
// 2026-12-24 作業員W2（統括役「90日の送った番の全部に当て、消す行と消した後の本文を全部目で読む」）:
//   90日の送った番 3,222（本質の確かめの記録は 10/09 から）の H4 27 のうち門を通って消す5番を読んだ。スタッフが確認を送った番 0・答えの文を消した番 0。
//   ただし2番は消した後に挨拶だけ（cc083405 10-28「〇〇さんお世話になっております！！」）・受け止めだけ（54f412ce 12-10「かしこまりました！！」）が残り、
//   中身の無い下書きになった（スタッフは2番とも事実で答えた）。
//   ④ 消した後が挨拶・受け止め・お礼の行だけなら消さない（元の下書きのまま＝H4 の warning でスタッフに見せる）。お礼の番（ANY_FAREWELL）は受け止めが正しい中身なので除く。
//   90日: 消す 5→3（2c8a5362・9faff2ec・b37b3859）・3つとも消した後に答えの文が残り、スタッフは確認を送っていない。
//   ⑤ 消す行のすぐ前の行が「はい！！」「もちろんです！！」だけの時は消さない。b37b3859 12-11 は「はい！！」の次の行が確認の約束で、
//     消すと「はい！！」がお客様の問い（12/30 に入居できるか）への「できます」に読める＝意味が変わる（たまたまスタッフも「可能です」と答えたが、
//     下書きはそれを知らずに書いていた）。90日: 消す 3→2（2c8a5362・9faff2ec）。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { auditDraftAgainstContract, type TurnContract } from "./turn-contract";
import { findConfirmPromiseSentence } from "./final-check-brain-align";
import { cellFirst } from "./root-cause-diff";
import { noteWriterMark } from "./writer-mark"; // 2027-01-02 作業員W2（#2253 Q4・統括役の決め: 印なしだけが欠けの部品の印・今夜の形（ア）＝部品の中の口）

type Env = Record<string, string | undefined>;
export const h4CellStripOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("H4_CELL_STRIP", env, STAGE_OFF);
/** 30日で誤り0だった型（read-to-use-1210 ⑧） */
export const H4_STRIP_CELLS: ReadonlySet<string> = new Set(["CR_ANY", "ANY_QUESTION", "PS_QUESTION", "ANY_FAREWELL"]);

const tailOf = (s: string) => s.normalize("NFKC").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}！!。\s]+$/gu, "").trim();
/** お客様が送る・知らせる事を条件にした確認（誘い）。「お送り頂き次第」「お送りいただけましたら」「送って頂ければ」「お送りください」。
 *  済んだ事の「お送り頂きました物件の〜確認させて頂きます」は条件ではない（消してよい側）。 */
export const CONDITIONAL_CONFIRM_RE = /(?:お送り|送っ|ご共有|共有|教え|ご連絡|ご入力)(?:て)?(?:頂|いただ)(?:き|け)(?:次第|ましたら|ますと|れば|たら)|お送り(?:頂|いただ)ければ|お送り(?:ください|下さい)/;
export function isConditionalConfirmLine(line: string): boolean { return CONDITIONAL_CONFIRM_RE.test(String(line ?? "").normalize("NFKC")); }
const MAX_STRIP_LINES = 3;
/** 挨拶・受け止め・お礼だけの行（中身の無い行）。頭の「〇〇さん」「〇〇様」は外して見る */
const ACK_PHRASE_RE = /^(?:お世話になっております|お世話になります|かしこまりました|承知(?:いた|致)?しました|はい|もちろんです|ありがとうございます|ありがとう御座います|(?:何卒)?(?:よろしく|宜しく)お願い(?:いた|致)?します|ご連絡(?:頂|いただ)?きありがとうございます|お問い合わせありがとうございます)/;
const ACK_NOISE_RE = /^[\p{Extended_Pictographic}\u{FE0F}\u{200D}！!。、,\s]+/u;
export function isAckOnlyLine(line: string): boolean {
  let t = String(line ?? "").normalize("NFKC").trim().replace(/^[^\s！!。、]{1,20}?(?:さん|様)(?=\s|お世話|$|[！!。、])/, "").trim();
  if (!t) return true;
  for (let n = 0; n < 8 && t; n++) {
    const before = t;
    t = t.replace(ACK_NOISE_RE, "");
    const m = t.match(ACK_PHRASE_RE);
    if (m) t = t.slice(m[0].length);
    t = t.replace(ACK_NOISE_RE, "");
    if (t === before) break;
  }
  return !t;
}
const PARALLEL_HEAD_RE = /^(\s*)並行して[、,]\s*/;
/** 問いへの「はい」「もちろんです」だけの行。次の行の確認の約束を消すと、この行が問いへの答え（できます）に読める */
const YES_ONLY_LINE_RE = /^(?:はい|もちろんです|もちろん大丈夫です|大丈夫です|可能です)[\p{Extended_Pictographic}\u{FE0F}\u{200D}！!。、\s]*$/u;

export function h4CellStrip(i: {
  draft: string; contract: TurnContract | null | undefined; cellId: string | null | undefined; effectiveDir: string | null | undefined;
  lastStaffTexts: ReadonlyArray<string>; env?: Env;
}): { text: string; removed: string; removedLines: string[] } | null {
  if (!h4CellStripOn(i.env) || !i.contract || !i.cellId || !H4_STRIP_CELLS.has(i.cellId) || !cellFirst(i.effectiveDir ?? null)) return null;
  if (!auditDraftAgainstContract(i.draft, i.contract, i.lastStaffTexts).some((m) => m.startsWith("H4"))) return null;
  let lines = String(i.draft).split("\n");
  const removedLines: string[] = [];
  for (let n = 0; n < MAX_STRIP_LINES + 1; n++) {
    const hit = findConfirmPromiseSentence(lines.join("\n"), i.env);
    if (!hit) break;
    if (n === MAX_STRIP_LINES) return null; // 4行目もある＝確認が主の文。消さない
    const want = tailOf(hit);
    const idx = lines.findIndex((l) => tailOf(l) === want);
    if (idx < 0) return null; // 行の一部だけの約束は消さない（1つでもあれば何も消さない）
    if (isConditionalConfirmLine(lines[idx])) return null; // お客様が送る事を条件にした誘いは消さない
    { let k = idx - 1; while (k >= 0 && !lines[k].trim()) k--; if (k >= 0 && YES_ONLY_LINE_RE.test(lines[k].normalize("NFKC").trim())) return null; } // 前の行の「はい」が答えに読める
    removedLines.push(lines[idx].trim().slice(0, 80));
    lines = lines.filter((_, k) => k !== idx);
    if (idx < lines.length && PARALLEL_HEAD_RE.test(lines[idx])) lines[idx] = lines[idx].replace(PARALLEL_HEAD_RE, "$1");
  }
  if (!removedLines.length) return null;
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text.replace(/\s/g, "")) return null;
  if (i.cellId !== "ANY_FAREWELL" && text.split("\n").every(isAckOnlyLine)) return null; // 消した後が挨拶・受け止めだけ＝中身の無い下書きになる
  noteWriterMark("h4_cell_strip", removedLines.length); // 書き手の印（on で消した行の数・off は先頭で null）
  return { text, removed: removedLines[0], removedLines };
}
