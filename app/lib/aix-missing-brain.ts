// app/lib/aix-missing-brain.ts — ブレインが「合う AIX が無い」を言える欄（作業員D・2026-12-09・竹内さん 12/09「AIX も必要な物が見つかれば記録して、俺に確認する仕組みも作る」「ブレインと連携して作業を進めれば、もっと質高く早くできる」）
//
// 竹内さんの絶対的な考え方（P0）: スタッフだけが知る情報は AIX で送る。なのに返信を選んだ番で、本当は人だけが知る情報が要る時がある。
//   その時「合う AIX が無い」とブレインが自分で言える欄 aix_missing {want, why} を足す。
// 頼むのは、お客様の今の発言が「人だけが知る情報」の話題（find-aix-gaps と同じ GAP_TOPICS）で、確かめを求めている番だけ。
//   頼みは user の最後の別ブロック（キャッシュの区切りの外）に足す＝system の固定部分・会話のブロックは1文字も変えない。
//   話題に当たらない番・スイッチ off の番はプロンプトも出力も保存も今まで通り（どの関数も空を返す）。
// 受け取り: AIX を選ばなかった（aix が null）番の aix_missing だけ残す → meta.aix_missing → brain_decision_logs.digest.am（新しい列なし）。
//   判断・返信・AIX の選びには使わない（記録だけ）。毎晩 find-aix-gaps が digest.am を読み、手打ちの事実の見つけ方と並べて、両方で当たった話題を強い候補にする。
// スイッチ AIX_MISSING_BRAIN（段階で読む・既定 off）。on にする前に brain-exam で前後を比べる（頼みの1ブロックが判断を動かさないか）。
// brain-core の大きな関数には分かれ道を足さない（制御の余白）。分かれ道は全部ここに置き、brain-core からは式の中で呼ぶだけ。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { gapTopicOf } from "./aix-gap-topics";

type Env = Record<string, string | undefined>;
export const aixMissingBrainOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_MISSING_BRAIN", env, STAGE_OFF);

/** 確かめを求めている言い方（質問・依頼）。話題の語だけ（「ペットはいません」）では頼まない */
const ASK_RE = /[?？]|(?:です|ます|でしょう|ません)か|教えて|確認|知りたい|聞きたい|いけますか|大丈夫|可能|でき(?:る|ます)/;

export type AixMissingCue = { topic: string; label: string };

/** この番で頼むか（純関数・スイッチを見ない）。お客様の今の発言が人だけが知る情報の話題で、確かめを求めている時だけ */
export function aixMissingCueOf(customerText: string | null | undefined): AixMissingCue | null {
  const t = String(customerText ?? "").normalize("NFKC").trim();
  if (!t || !ASK_RE.test(t)) return null;
  const g = gapTopicOf(t);
  return g ? { topic: g.key, label: g.label } : null;
}

export const AIX_MISSING_FIELD = `"aix_missing": {"want": "欲しい AIX（スタッフが何を確かめて何を送る AIX か・30字以内）", "why": "なぜ今の AIX（能力マップ）では足りないか（40字以内）"}`;

/** 頼みの文（純関数） */
export function aixMissingCueText(cue: AixMissingCue): string {
  return `【この番だけの頼み（合う AIX が無い時の記録・判断は変えない）】お客様の今の発言は「${cue.label}」の確かめで、スタッフだけが知る情報（管理会社への確認・募集状況・金額・日程・写真など）が要るかもしれない。aix を null（返信）にした時、本当は人だけが知る情報が要るのに能力マップに合う AIX が無いと思ったら、JSON の最上位に次の欄を足す: ${AIX_MISSING_FIELD}。合う AIX がある・返信の材料だけで答えられる・aix を選んだ時は "aix_missing": null。`;
}

/** user の最後に足すブロック（off・話題に当たらない時は同じ配列を返す＝1文字も変えない） */
export function withAixMissingCue<T extends { type: "text"; text: string }>(blocks: T[], customerText: string | null | undefined, env?: Env): T[] {
  if (!aixMissingBrainOn(env)) return blocks;
  const cue = aixMissingCueOf(customerText);
  if (!cue) return blocks;
  return [...blocks, { type: "text", text: aixMissingCueText(cue) } as T];
}

export type AixMissing = { want: string; why: string | null; topic: string | null };

/** ブレインの JSON から受け取る（純関数）。aix を選んだ番・want が無い番は null。字数は切る */
export function acceptAixMissing(parsed: unknown, customerText?: string | null): AixMissing | null {
  const p = (parsed ?? null) as { aix?: unknown; aix_missing?: unknown } | null;
  if (!p || (typeof p.aix === "string" && p.aix.trim())) return null;
  const v = p.aix_missing as { want?: unknown; why?: unknown } | null | undefined;
  const want = typeof v?.want === "string" ? v.want.trim().slice(0, 40) : "";
  if (!want) return null;
  const why = typeof v?.why === "string" && v.why.trim() ? v.why.trim().slice(0, 60) : null;
  return { want, why, topic: aixMissingCueOf(customerText)?.topic ?? gapTopicOf(want)?.key ?? null };
}

/** meta に入れる値（off の時は undefined＝meta に何も足さない） */
export function aixMissingRawOf(parsed: unknown, customerText?: string | null, env?: Env): AixMissing | undefined {
  if (!aixMissingBrainOn(env)) return undefined;
  return acceptAixMissing(parsed, customerText) ?? undefined;
}
