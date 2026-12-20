// exit-edits.ts — 出口ごとの変化の記録（2026-10-14 竹内さん「出口の規則が正しい文を消す」・区切り1 記録の穴）
//
// 返信の生成の後、本文は 20 前後の出口（validate-reply の外の guardPropertyNames・strip*・applyLedgerAutoFix・enforceOpening・
// 最終チェックの書き直し・書き直しの後の applySurfaceFixes 等）を通る。旧は validate-reply の enforceAixGates の分（gateEdits）しか残らず、
// 「人の正しい文をどの出口が消したか」を数えられなかった（scratchpad nonbrain の洗い出し）。
// ここは純関数だけ: 出口の前と後の文を文の単位で比べ、消えた文・足された文を tpo_debug.postprocess.exitEdits に残す（本文は変えない）。
// 戻す: EXIT_EDITS_LOG=off（記録しない）

export type ExitEdit = {
  /** 1＝1回目の生成・2＝最終チェックの作り直し・0＝最終チェックの後（gen を問わない掛け直し） */
  gen: number;
  /** 出口の名前（例 guardPropertyNames・stripVagueDeferral・final_check_revision） */
  exit: string;
  /** 消えた文（先頭 60 字・最大 6） */
  removed: string[];
  /** 足された文（先頭 60 字・最大 6） */
  added: string[];
  /** 出口が自分で返した理由（applySurfaceFixes の applied・最終チェックの指摘のコード 等・最大 8） */
  why?: string[];
};

const MAX_SENT = 6;
const MAX_EDITS = 60;
const CUT = 60;

export function exitEditsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.EXIT_EDITS_LOG !== "off";
}

/** 文に分ける（改行・文末の記号。「！！」等の連続は1文） */
export function splitExitSentences(text: string): string[] {
  return String(text ?? "")
    .split(/\n|(?<=[。！!？?])(?![。！!？?])/)
    .map((s) => s.replace(/[\s　]+$/g, "").replace(/^[\s　]+/g, ""))
    .filter((s) => s.length > 0);
}

/** 多重集合の差（before にあって after に無い文・after にあって before に無い文） */
export function diffExitSentences(before: string, after: string): { removed: string[]; added: string[] } {
  const a = splitExitSentences(before);
  const b = splitExitSentences(after);
  const count = new Map<string, number>();
  for (const s of b) count.set(s, (count.get(s) ?? 0) + 1);
  const removed: string[] = [];
  for (const s of a) {
    const n = count.get(s) ?? 0;
    if (n > 0) count.set(s, n - 1);
    else removed.push(s);
  }
  const countA = new Map<string, number>();
  for (const s of a) countA.set(s, (countA.get(s) ?? 0) + 1);
  const added: string[] = [];
  for (const s of b) {
    const n = countA.get(s) ?? 0;
    if (n > 0) countA.set(s, n - 1);
    else added.push(s);
  }
  return { removed, added };
}

export type ExitRecorder = {
  readonly edits: ExitEdit[];
  /** before と after を比べて変わっていれば1件積む（文の違いが無い＝空白だけの変化は積まない）。after をそのまま返す */
  record: (gen: number, exit: string, before: string, after: string, why?: string[]) => string;
};

export function createExitRecorder(enabled = exitEditsEnabled()): ExitRecorder {
  const edits: ExitEdit[] = [];
  return {
    edits,
    record(gen, exit, before, after, why) {
      if (!enabled || before === after || edits.length >= MAX_EDITS) return after;
      const d = diffExitSentences(before, after);
      if (!d.removed.length && !d.added.length && !(why && why.length)) return after;
      const e: ExitEdit = {
        gen, exit,
        removed: d.removed.slice(0, MAX_SENT).map((s) => s.slice(0, CUT)),
        added: d.added.slice(0, MAX_SENT).map((s) => s.slice(0, CUT)),
      };
      if (why && why.length) e.why = why.slice(0, 8).map((w) => String(w).slice(0, 80));
      edits.push(e);
      return after;
    },
  };
}

// ─── 2026-12-10 作業員D（統括役・竹内さん「ブレインもちゃんと文に連携できるようにしていく」の点検の続き）──────────
// 30日の点検で、最終の点検・出口の書き換えが「確認の約束」などブレインの決めた文を消す番が 21番見つかったが、
// 見張りの控え（line_watch_turns.final_check）には直す前の文が残らず、数えられなかった（revision_count は 0 のまま・fc_revised の印だけ）。
// 出口の記録（exitEdits）は ai_draft_check.tpo_debug にしか無く、会話の最新の1番分しか残らない。
// → 最終の点検の直し（final_check_revision・final_check_regen）と、その後の掛け直し（gen 0）で消えた文と、理由のコードを
//   confidence.fc_removed に小さく載せる（DB の仕掛けが confidence を丸ごと控えに写すので、列も仕掛けも足さない＝DDL なし）。
//   記録だけ（本文は変えない）。止める: 出口の記録そのもの EXIT_EDITS_LOG=off（記録が空になり fc_removed も載らない）
export type FcRemoved = { v: 1; n: number; e: Array<{ x: string; g: number; r: string[]; w?: string[] }> };
const FC_MAX_EDITS = 6;
const FC_MAX_SENT = 3;
const FC_CUT = 50;
/** 最終の点検の直しと、その後の出口で消えた文だけを小さくまとめる（消えた文が無ければ null） */
export function fcRemovedOf(edits: ReadonlyArray<ExitEdit>): FcRemoved | null {
  const hit = edits.filter((e) => e.removed.length > 0 && (e.exit.startsWith("final_check_") || e.gen === 0));
  if (!hit.length) return null;
  return {
    v: 1,
    n: hit.reduce((a, e) => a + e.removed.length, 0),
    e: hit.slice(0, FC_MAX_EDITS).map((e) => ({
      x: e.exit, g: e.gen,
      r: e.removed.slice(0, FC_MAX_SENT).map((t) => t.slice(0, FC_CUT)),
      ...(e.why && e.why.length ? { w: e.why.slice(0, 6).map((w) => String(w).slice(0, 40)) } : {}),
    })),
  };
}
/** confidence があればそこに fc_removed を足した物を返す（無ければ・消えた文が無ければ元のまま）。元の物は変えない */
export function withFcRemoved<T extends object>(confidence: T | null | undefined, edits: ReadonlyArray<ExitEdit>): T | null | undefined {
  if (!confidence || typeof confidence !== "object") return confidence;
  const fr = fcRemovedOf(edits);
  return fr ? { ...confidence, fc_removed: fr } : confidence;
}
