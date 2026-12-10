// final-check-brain-keep.ts — 最終の点検の書き直しが「ブレインの方針の要」を消した／新しい違反を作った時は、書き直しの前の本文に戻す
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 夕「最終チェックの部分もボトルネックにならないようにちゃんと改善されていくように仕組化」）:
//   C の aya ae321772 の調べで、書き直しがブレインの決め（brainReplyDirection「最大限割引」「作成し」）と正しい生成を消し、
//   誤った指摘（ESTIMATE_REPEAT_PROMISE／CONDITION_ECHO_MISSING）に合わせ、書き直しの後に新しい違反（RULE_VIOLATION の中身が変わった）が出ても戻さなかった。
//   C の D 案（書き直しを戻す線）とここを1つにまとめた（C 12/10・スイッチは FC_REVISION_KEEP_BRAIN_KEY 1本）。
// 純関数:
//   revisionLostBrainKeys … 方針の要の語のうち、書き直しの前の本文にあり・後に無い物（語は brainReplyDirection と前の本文の両方にある物だけ＝方針に無い語は守らない）
//   revisionNewViolations … 書き直しの後に出た、前に無かった指摘（code と message の頭 20字で比べる＝ code が同じでも中身が違えば新しい物）
//   keepBrainKey          … 上のどちらかが当たり、消すのが正しい指摘（BRAIN_KEY_NEVER_RE）が無ければ、書き直しの前の本文を返す
// 既定 off（FC_REVISION_KEEP_BRAIN_KEY・段階で読む）。誤って戻す数は scripts/audit-final-check-health.ts の夜の数え（--list を目で読む）で確かめてから上げる。
import { NEVER_KEEP_RE } from "./keep-check-promise";
import { stagedOnGlobal } from "./staged-global";

const KJ = "\\u4E00-\\u9FFF\\u3005\\u30A1-\\u30FA\\u30FC";
const RUN_RE = new RegExp(`[${KJ}]+`, "g");
/** どの番にも出る語（守っても意味が無い・誤って戻す元）。方針の要の語にしない */
export const GENERIC_KEY_WORDS = new Set([
  "確認", "物件", "内覧", "返信", "案内", "連絡", "対応", "状況", "希望", "条件", "お客様", "客様", "様", "提案", "質問", "回答", "必要", "可能",
  "伝", "伝達", "共有", "説明", "丁寧", "簡潔", "今回", "今後", "前回", "次回", "記載", "情報", "内容", "場合", "部分", "お礼", "感謝",
  "受", "了承", "承知", "返答", "応答", "依頼", "相談", "資料", "送付", "送", "物件名", "募集", "空室", "管理会社", "方針", "本質", "文", "番",
]);
/** 消すのが正しい指摘（1つでもあれば戻さない）。keep-check-promise の NEVER_KEEP_RE から ESTIMATE_REPEAT_PROMISE だけ外す:
 *  方針の要の語（「最大限割引」「作成し」）が見積の約束そのものの番では、繰り返しの指摘はブレインの決めとぶつかる（aya ae321772 で誤った指摘・C 12/10） */
export const BRAIN_KEY_NEVER_RE = new RegExp(NEVER_KEEP_RE.source.replace("ESTIMATE_REPEAT_PROMISE|", ""));
const norm = (s: string) => String(s ?? "").normalize("NFKC").replace(/[\s　]+/g, "");

/** 方針の中の要の語（漢字・カタカナの並びで、2字以上かつ一般の語でない物。4字以上は一般の語を含んでも要） */
export function brainKeyWords(direction: string | null | undefined): string[] {
  const d = norm(direction ?? "");
  const out = new Set<string>();
  for (const m of d.match(RUN_RE) ?? []) {
    if (m.length < 2) continue;
    if (m.length < 4 && GENERIC_KEY_WORDS.has(m)) continue;
    // 「最大限割引」の形はそのまま・長い並びは一般の語を除いた残りが2字以上なら要
    let rest = m;
    for (const g of GENERIC_KEY_WORDS) if (g.length >= 2) rest = rest.split(g).join("");
    if (m.length >= 4 || rest.length >= 2) out.add(m);
  }
  return [...out];
}

/** 方針の要の語のうち、書き直しの前の本文にあり、後に無い物（語は方針と前の本文の両方にある物だけ） */
export function revisionLostBrainKeys(before: string, after: string, direction: string | null | undefined): string[] {
  const b = norm(before), a = norm(after);
  if (!b || b === a) return [];
  return brainKeyWords(direction).filter((k) => b.includes(k) && !a.includes(k));
}

export type IssueHead = string; // "CODE:message の頭 20字"（severity は入れない）
/** 指摘を比べる形（code と message の頭 20字）。severity 付きの "CODE:block" だけの古い記録は code だけで比べる */
export function issueHead(i: { code: string; message?: string | null }): IssueHead {
  return `${String(i.code ?? "").trim()}:${norm(i.message ?? "").slice(0, 20)}`;
}
const codePart = (h: string) => String(h ?? "").replace(/^surface:/, "").split(":")[0];

/**
 * 書き直しの後に出た、前に無かった指摘（code＋message の頭で比べる）。
 * pre／post のどちらかが message を持たない（"CODE:block" の形）時は code だけで比べる（古い記録・数えの側）。
 */
export function revisionNewViolations(pre: ReadonlyArray<IssueHead>, post: ReadonlyArray<IssueHead>, o: { codeOnly?: boolean } = {}): string[] {
  const sev = /^(?:block|warning|info)$/;
  const codeOnly = o.codeOnly || [...pre, ...post].some((h) => sev.test(String(h).split(":")[1] ?? ""));
  const key = (h: string) => (codeOnly ? codePart(h) : String(h));
  const had = new Set(pre.map(key));
  return [...new Set(post.map(key))].filter((k) => k && !had.has(k));
}

export type KeepBrainKeyResult = { text: string; reverted: boolean; reason: "reverted_key" | "reverted_new" | "reverted_both" | "same" | "never_code" | "none"; lost: string[]; added: string[] };

/** 書き直しを戻すか（戻すなら before を返す）。postBlock＝書き直しの後に新しく出た指摘が block か（warning の言い回しだけの新しい指摘では戻さない） */
export function keepBrainKey(i: {
  before: string; after: string; direction: string | null | undefined;
  preCodes: ReadonlyArray<string>; preHeads?: ReadonlyArray<IssueHead>; postHeads?: ReadonlyArray<IssueHead>; postBlockCodes?: ReadonlyArray<string>;
}): KeepBrainKeyResult {
  const r = (reason: KeepBrainKeyResult["reason"], lost: string[] = [], added: string[] = []): KeepBrainKeyResult =>
    ({ text: reason.startsWith("reverted") ? i.before : i.after, reverted: reason.startsWith("reverted"), reason, lost, added });
  if (!i.before || norm(i.before) === norm(i.after)) return r("same");
  if (i.preCodes.some((c) => BRAIN_KEY_NEVER_RE.test(String(c).replace(/^surface:/, "")))) return r("never_code");
  const lost = revisionLostBrainKeys(i.before, i.after, i.direction);
  const blockNew = new Set((i.postBlockCodes ?? []).map(codePart));
  const added = i.preHeads && i.postHeads ? revisionNewViolations(i.preHeads, i.postHeads).filter((h) => blockNew.has(codePart(h))) : [];
  if (lost.length && added.length) return r("reverted_both", lost, added);
  if (lost.length) return r("reverted_key", lost);
  if (added.length) return r("reverted_new", [], added);
  return r("none");
}

// ─── 本番の口（generate-reply が最終の点検の直しの直後に呼ぶ）──────────
/** 既定 off（段階で読む・FC_REVISION_KEEP_BRAIN_KEY） */
export function keepBrainKeyOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOnGlobal("FC_REVISION_KEEP_BRAIN_KEY", env);
}
/** 本番の口: off なら after のまま。戻した時はログに残す */
export function keepBrainKeyAtExit(i: Parameters<typeof keepBrainKey>[0] & { conversationId?: string | null; where: string }, env: Record<string, string | undefined> = process.env): string {
  if (!keepBrainKeyOn(env) || i.before === i.after) return i.after;
  const res = keepBrainKey(i);
  if (res.reverted) console.log(JSON.stringify({ tag: "fc:keep-brain-key", conversationId: i.conversationId ?? null, where: i.where, reason: res.reason, lost: res.lost.slice(0, 6), added: res.added.slice(0, 6).map((s) => s.slice(0, 40)) }));
  return res.text;
}
