// keep-check-promise.ts — ブレインが「確認の約束」を決めた番で、最終の点検の直し・作り直しが確認の約束の文を消した時は残す
//
// 2026-12-10 作業員D（統括役の指示・竹内さん「ブレインもちゃんと文に連携できるようにしていく」の点検の続き）:
//   30日の本番の下書き 458番の点検で、ブレインが 2段:check（送られた物件の確認の約束）・約束を決めたのに、
//   最終の点検の指摘（ESTIMATE_NO_TRIGGER・TIMING_VOCAB_MISMATCH・AIX_BOUNDARY_PROMISE・SENSITIVE_CASE・RULE_VIOLATION の作り直し）で
//   確認の約束の文が消え、スタッフはまさにその文を送っていた番があった（82c4d3e8・8739fa57・5760594f・110b3053・3ec3e8a4）。
//   書き手はブレインの決めを書いていたのに、出口がそれを消していた＝ブレインと文の連携が出口で切れていた。
// ここは純関数だけ: 直す前の文と直した後の文を比べ、消えた確認の約束の文を、元の並びの位置に戻す（足すだけ・他の文は変えない）。
//   戻さない時（理由を返す）:
//     ・ブレインが確認の約束を決めていない番
//     ・引き金の指摘が上の5つに無い（他の指摘の直しには触らない）
//     ・物件名・名前・事実の捏造や提案禁止の物件など、消すのが正しい指摘が1つでもある（NEVER_KEEP）
//     ・直した後の文にもう確認の約束がある（二重にしない）
//   既定 off（FC_KEEP_CHECK_PROMISE・段階で読む）。出口の決まり「誤削除0」は scripts/audit-keep-check-promise.ts の30日の監査で確かめる
import { splitExitSentences } from "./exit-edits";
import { stagedOnGlobal } from "./staged-global";

/** 確認の約束を消した時に戻してよい指摘（統括役の指示の5つ） */
export const KEEP_TRIGGER_RE = /^(?:ESTIMATE_NO_TRIGGER|TIMING_VOCAB_MISMATCH|AIX_BOUNDARY_PROMISE|SENSITIVE_CASE|RULE_VIOLATION)(?::|$)/;
/** 消すのが正しい指摘（1つでもあれば戻さない）: 物件・名前・金額・日付の捏造、提案禁止の物件、言い切り、同じ約束の繰り返し */
export const NEVER_KEEP_RE = /^(?:NG_PROPERTY_MENTION|FABRICATED_[A-Z_]+|NAME_[A-Z_]+|BANNED_WORD|SYSTEM_MARKER_LEAK|ESTIMATE_REPEAT_PROMISE|DOUBLE_DECLARATION|REPEATED_SENTENCE|BRAIN_ALREADY_SAID|SCHEDULE_ASSERT_UNCONFIRMED|VACANCY_ASSERTION|STATE_REGRESSION|POST_APPLY_VIEWING|APPLY_[A-Z_]+|UNSENT_CLAIM|DONE_PRESUPPOSED_WITHOUT_EVIDENCE)(?::|$)/;

const CHECK_WORD_RE = /確認|問い合わせ|問合せ|お調べ/;
const PROMISE_FORM_RE = /させて頂|させていただ|致します|いたします/;
/** 結果を言い切っている文（約束ではない）は戻さない */
const RESULT_RE = /ございません|ございました|空いて(?:おり|い)|募集中(?:です|となります)|募集終了|可能です|不可|でした|となっております/;

/** 確認の約束の文か（確認の語＋約束の形・結果の言い切りなし・金額なし） */
export function isCheckPromiseSentence(s: string): boolean {
  const t = String(s ?? "").trim();
  if (!t || t.length > 140) return false;
  if (!CHECK_WORD_RE.test(t) || !PROMISE_FORM_RE.test(t)) return false;
  if (RESULT_RE.test(t)) return false;
  if (/[0-9０-９][0-9０-９,，]*\s*(?:円|万)/.test(t)) return false;
  return true;
}

export type KeepCheckResult = { text: string; kept: string[]; reason: "kept" | "no_brain_check" | "no_trigger" | "never_code" | "after_has_check" | "none_removed" };

const codeOf = (c: string) => String(c ?? "").replace(/^surface:/, "").trim();

/**
 * before（直す前）→ after（直した後）で消えた確認の約束の文を戻す。
 * 戻す単位は行（行の中の確認の約束の文だけを残した形）。位置は、元の文で直前にあって直した後にも残っている行の後ろ。
 */
export function keepCheckPromise(i: { before: string; after: string; codes: ReadonlyArray<string>; brainCheck: boolean }): KeepCheckResult {
  const after = String(i.after ?? "");
  const same = (reason: KeepCheckResult["reason"]): KeepCheckResult => ({ text: after, kept: [], reason });
  if (!i.brainCheck) return same("no_brain_check");
  const codes = i.codes.map(codeOf);
  if (codes.some((c) => NEVER_KEEP_RE.test(c))) return same("never_code");
  if (!codes.some((c) => KEEP_TRIGGER_RE.test(c))) return same("no_trigger");
  if (splitExitSentences(after).some(isCheckPromiseSentence)) return same("after_has_check");

  const norm = (l: string) => l.replace(/[\s　]+/g, "");
  const afterLines = after.split("\n");
  const afterKeys = afterLines.map(norm);
  const beforeLines = String(i.before ?? "").split("\n");
  const keptLines: Array<{ line: string; anchor: string | null }> = [];
  let lastKept: string | null = null;
  for (const bl of beforeLines) {
    const k = norm(bl);
    if (!k) continue;
    if (afterKeys.includes(k)) { lastKept = k; continue; }
    const sents = splitExitSentences(bl).filter(isCheckPromiseSentence);
    // 直した後の文に同じ文が残っていれば戻さない
    const missing = sents.filter((s) => !norm(after).includes(norm(s)));
    if (!missing.length) continue;
    const prev = keptLines[keptLines.length - 1];
    if (prev && prev.anchor === lastKept) prev.line += "\n" + missing.join("");   // 続けて消えた行は1つにまとめて元の順で戻す
    else keptLines.push({ line: missing.join(""), anchor: lastKept });
  }
  if (!keptLines.length) return same("none_removed");

  const out = [...afterLines];
  for (const { line, anchor } of keptLines) {
    let at = anchor ? out.map(norm).lastIndexOf(anchor) + 1 : -1;
    if (at <= 0) {
      // 直前の行が残っていない: 1行目が挨拶・受けの短い行ならその後ろ、そうでなければ先頭
      const first = (out[0] ?? "").trim();
      at = first && first.length <= 40 && /(?:！！|!!|。)$/.test(first) && !isCheckPromiseSentence(first) ? 1 : 0;
    }
    out.splice(at, 0, line);
  }
  return { text: out.join("\n"), kept: keptLines.map((k) => k.line), reason: "kept" };
}

// ─── 本番の口（generate-reply が最終の点検の直しの直後に呼ぶ）──────────

/** 既定 off（段階で読む・FC_KEEP_CHECK_PROMISE） */
export function keepCheckPromiseOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOnGlobal("FC_KEEP_CHECK_PROMISE", env);
}

/** ブレインがこの番で確認の約束を決めたか（2段の約束の決め・本質の依頼に約束の道がある） */
export function brainDecidedCheckPromise(meta: unknown, contract: { asks?: ReadonlyArray<{ route?: string | null }> } | null | undefined): boolean {
  const ds = String((meta as { decision_source?: unknown } | null | undefined)?.decision_source ?? "");
  if (/^rule:two_stage_promise/.test(ds)) return true;
  return !!contract?.asks?.some((a) => a.route === "promise");
}

/** 本番の口: スイッチが off なら after をそのまま返す。戻した時はログに残す */
export function keepCheckPromiseAtExit(i: { before: string; after: string; codes: ReadonlyArray<string>; brainCheck: boolean; conversationId?: string | null; where: string }, env: Record<string, string | undefined> = process.env): string {
  if (!keepCheckPromiseOn(env) || i.before === i.after) return i.after;
  const r = keepCheckPromise(i);
  if (r.reason === "kept") console.log(JSON.stringify({ tag: "fc:keep-check-promise", conversationId: i.conversationId ?? null, where: i.where, kept: r.kept.map((s) => s.slice(0, 60)), codes: i.codes.slice(0, 8) }));
  return r.text;
}
