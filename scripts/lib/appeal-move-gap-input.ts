// scripts/lib/appeal-move-gap-input.ts — #2076 の数えの入口: 問題集（problems.json）を1問ずつ流して読み、問題の会話と AIX の記録で訴求の段を回し直す
//   （作業員W2・2026-12-31・LLM 0・DB 0・本文は外に出さない＝返すのは訴求の種類・段・場面だけ）
//
// 回し直しの形（本番のブレイン app/lib/brain-core.ts の appealTiming と同じ口・#2008 の的選びと同じ形）:
//   msgs＝問題の会話（context の s・t・ago を、問題の時刻 at から ago 分前の時刻に）・aixLogs＝ledger.aix_usage_logs（同じく at − ago）・
//   notViewable＝resolveBrainPropertyState（スタッフの文から退去予定を読む・内覧の案内の後は外す＝moveOutViewingReleased）を問題の時刻で。
//   本番は内覧の段（台帳の viewingFlow.stage）も渡すが、ここは渡さない（台帳を作り直さない）＝本番より粗い。違いは試験の答えの brain.appeal_timing と比べて数える。
//   off＝APPEAL_POSITIVE_VIEWING_OPTIONAL を消した既定・on＝それを on にした時（#2008 のスイッチ）。回し終えたら env は元に戻す。
// 問題集は 50MB あるので全部を一度に持たない: jsonArrayItems は配列の1つずつを流して返す（文字列の中の括弧は数えない）。
import { createReadStream } from "node:fs";
import { resolveAppealFromConversation, type AppealMsg, type AppealAixLog } from "../../app/lib/appeal-timing";
import { resolveBrainPropertyState } from "../../app/lib/property-send-state";
import { moveOutViewingReleased } from "../../app/lib/move-out-context";
import type { AppealView } from "./appeal-move-gap";

export type ProblemCtx = { s?: string | null; t?: string | null; aix?: boolean | null; ago?: number | null };
export type ProblemLike = {
  id?: unknown; at?: unknown; context?: unknown;
  ledger?: { aix_usage_logs?: ReadonlyArray<{ ago?: number | null; row?: { aix_type?: string | null } | null }> | null } | null;
};

/** JSON の配列のファイルを1つずつ流して返す（全部を一度に持たない・文字列の中の括弧と \" は数えない） */
export async function* jsonArrayItems(path: string): AsyncGenerator<unknown> {
  const stream = createReadStream(path, { encoding: "utf8", highWaterMark: 1 << 20 });
  let depth = 0, inStr = false, esc = false, carry = "", open = false;
  for await (const chunk of stream as AsyncIterable<string>) {
    let from = 0;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === 92) esc = true; // \
        else if (c === 34) inStr = false; // "
        continue;
      }
      if (c === 34) { inStr = true; continue; }
      if (c === 123 || c === 91) { // { [
        depth++;
        if (depth === 2) { open = true; from = i; carry = ""; }
      } else if (c === 125 || c === 93) { // } ]
        if (depth === 2 && open) { const text = carry + chunk.slice(from, i + 1); carry = ""; open = false; yield JSON.parse(text); }
        depth--;
      }
    }
    if (open) carry += chunk.slice(from);
  }
  if (open || depth !== 0) throw new Error(`配列が閉じていない（depth ${depth}）`);
}

const MIN = 60_000;
/** 問題から回し直しの材料を作る（会話の無い・時刻の読めない問題は null）。
 *  退去予定の読みの「今」は問題の時刻（その番の本番と同じ）。o.nowMs は比べるためだけの口（試験の答えは本当の今で読んだ番がある・q057） */
export function appealInputsOf(p: ProblemLike, o: { nowMs?: number } = {}): { msgs: AppealMsg[]; aixLogs: AppealAixLog[]; notViewable: boolean | null; atMs: number } | null {
  const atMs = Date.parse(String(p.at ?? ""));
  if (!Number.isFinite(atMs) || !Array.isArray(p.context)) return null;
  const ctx = (p.context as ProblemCtx[]).filter((m) => !!m && typeof m === "object");
  const msgs: AppealMsg[] = ctx
    .map((m) => ({ sender: String(m.s ?? ""), text: m.t ?? null, createdAt: new Date(atMs - Number(m.ago ?? 0) * MIN).toISOString() }))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const aixLogs: AppealAixLog[] = (p.ledger?.aix_usage_logs ?? [])
    .map((l) => ({ aixType: l?.row?.aix_type ?? null, at: new Date(atMs - Number(l?.ago ?? 0) * MIN).toISOString() }));
  const newestFirst = [...msgs].reverse();
  const notViewable = resolveBrainPropertyState({
    messages: msgs.map((m) => ({ sender: m.sender, text: m.text })),
    viewingReleased: moveOutViewingReleased(newestFirst.map((m) => ({ sender: m.sender, text: m.text })), "newest_first"),
    nowMs: o.nowMs ?? atMs,
  }).notViewable ?? null;
  return { msgs, aixLogs, notViewable, atMs };
}

const viewOf = (r: ReturnType<typeof resolveAppealFromConversation>): AppealView =>
  r ? { kind: r.verdict.kind, level: r.verdict.level, scene: r.input.scene ?? null } : null;

/** off と on の訴求の段（回し終えたら APPEAL_POSITIVE_VIEWING_OPTIONAL を元の値に戻す） */
export function appealViewsOf(p: ProblemLike, o: { nowMs?: number } = {}): { off: AppealView; on: AppealView; read: boolean } {
  const inp = appealInputsOf(p, o);
  if (!inp) return { off: null, on: null, read: false };
  const prev = process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL;
  try {
    delete process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL;
    const off = viewOf(resolveAppealFromConversation({ msgs: inp.msgs, aixLogs: inp.aixLogs, notViewable: inp.notViewable }));
    process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL = "on";
    const on = viewOf(resolveAppealFromConversation({ msgs: inp.msgs, aixLogs: inp.aixLogs, notViewable: inp.notViewable }));
    return { off, on, read: true };
  } finally {
    if (prev === undefined) delete process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL;
    else process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL = prev;
  }
}
