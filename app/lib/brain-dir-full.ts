// app/lib/brain-dir-full.ts — ブレインの返信の方向を書き手へ渡す時に、後半の手（内覧・見積・探す・確認の約束・申込・電話）を落とさない（W18）
// 2026-12-11 作業員D（統括役 01:11・竹内さん 12/11 01:1x「ブレイン基準で連携して判断していくように」・KB【決定】昔の取り決めを外しブレイン基準で）。
//   旧: generate-reply の「🧠 ブレインの返信の方向」の行は brainDirTop.slice(0, 160)＝160字より後ろに書かれた手（例 はたけ 54f412ce の内覧の段取り）が書き手に届かなかった
//   （scripts/audit-brain-direction-loss.ts の W18・12/10 晩 30日で生成で消えた手の5件）。
//   新（BRAIN_DIR_FULL・既定 off・段で入れる）: 600字までは全文。超える時だけ、頭の160字＋後ろの文のうち手・答える物・約束の語を含む文を順に（全体 600字まで）。
//   切った所は「…」1つ。brain-core には触れない（方向の文そのものは変えない・渡し方だけ）。
import { stagedOnGlobal } from "./staged-global";
import { noteWriterMark } from "./writer-mark"; // 2027-01-02 作業員W2（#2253 Q4・統括役の決め: 印なしだけが欠けの部品の印・今夜の形（ア）＝部品の中の口）

export function brainDirFullOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("BRAIN_DIR_FULL", env);
}

export const BRAIN_DIR_OLD_CUT = 160;
export const BRAIN_DIR_FULL_MAX = 600;
/** 要の語（一手・答える物・約束）。scripts/lib/brain-direction-weakeners.ts の DIR_HAND と同じ手＋答える・約束 */
const KEY_RE = /内覧|内見|ご案内|見学|見積|ピックアップ|探し|探す|新着|確認|問い合わせ|申込|申し込み|電話|答え|回答|約束|お送り|送る|次の一手|進め/;

/** 書き手へ渡す方向の文（純関数）。off は旧の160字切りのまま */
export function brainDirForWriter(dir: string | null | undefined, on: boolean): string {
  const d = String(dir ?? "");
  if (!on) return d.slice(0, BRAIN_DIR_OLD_CUT);
  if (d.length > BRAIN_DIR_OLD_CUT) noteWriterMark("brain_dir_full"); // 書き手の印（on で旧の切り口より長い方向を渡した番＝off と文が違う番）
  if (d.length <= BRAIN_DIR_FULL_MAX) return d;
  const head = d.slice(0, BRAIN_DIR_OLD_CUT);
  const rest = d.slice(BRAIN_DIR_OLD_CUT);
  // 頭の続きの文の切れ目まで（文の途中で切らない）
  const firstEnd = rest.search(/[。！!？?\n]/);
  let out = head + (firstEnd >= 0 ? rest.slice(0, firstEnd + 1) : rest);
  const tail = firstEnd >= 0 ? rest.slice(firstEnd + 1) : "";
  const sents = tail.split(/(?<=[。！!？?\n])/).map((s) => s.trim()).filter(Boolean);
  let skipped = false;
  for (const s of sents) {
    if (!KEY_RE.test(s)) { skipped = true; continue; }
    if (out.length + s.length + (skipped ? 1 : 0) > BRAIN_DIR_FULL_MAX) { skipped = true; break; }
    out += (skipped ? "…" : "") + s; skipped = false;
  }
  if (out.length > BRAIN_DIR_FULL_MAX) out = out.slice(0, BRAIN_DIR_FULL_MAX);
  return skipped && !out.endsWith("…") ? `${out}…` : out;
}
