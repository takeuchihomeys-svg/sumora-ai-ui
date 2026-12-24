// scripts/lib/exam-cmd-result.ts — 係の cmd の試験（本物の外れの表 rt-main/rt-on 等）の事実を読む（ファイルだけ・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1669 追記・統括役「無駄の見張り exam:wasted_usd は 12/23 の比べが全部壊れた晩に $0 と出した」）:
//   audit-exam-quality・audit-exam-unusable は係の結果のうち brain-exam の依頼だけを数え、cmd（rt-main・rt-on）を飛ばしていた（「tsc・cmd は試験の判断ではない」）。
//   12/23 の晩は rt-main-1223 $2.29・rt-on-1223 $4.50 が2本とも終わりの番号 1・比べは使えない（2つの組の点検 groupsOk false）だったのに、使えなかった額は $0。
//   ここで cmd の結果（codes）と、本物の外れの表なら対の全部 on の組の比べ（<cwd>/scripts/brain-exam/results/<on>.realmiss-compare.json）を読んで、
//   exam-unusable.classifyRun（no_result）に渡す。読むだけの cmd（readOnly）は払わないので数えない（呼ぶ側で飛ばす）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { realmissGroupOf, type CmdFacts } from "./exam-unusable";

type ResultJson = Record<string, unknown>;
const cmdsOf = (j: ResultJson): string[] => (Array.isArray(j.cmds) ? j.cmds.map(String) : []);

/** 全部 on の組の label（main の組の label → 対の on の label）。係の結果の cmds の --main= で引く（純） */
export function realmissOnOf(results: ReadonlyArray<ResultJson>): Map<string, string> {
  const out = new Map<string, string>();
  for (const j of results) {
    const g = realmissGroupOf(cmdsOf(j));
    if (g?.group === "on" && g.main && typeof j.label === "string") out.set(g.main, j.label);
  }
  return out;
}

/** cmd の結果の事実。cwd＝依頼の作業ツリー（比べのファイルの置き場）・onOf＝realmissOnOf の結果・read はテストで差し替える */
export function cmdFactsOf(j: ResultJson, cwd: string | null | undefined, onOf: ReadonlyMap<string, string>, read: (p: string) => string = (p) => readFileSync(p, "utf8")): CmdFacts {
  const codes = Array.isArray(j.codes) ? j.codes.map((x) => (typeof x === "number" ? x : null)) : [];
  const g = realmissGroupOf(cmdsOf(j));
  if (!g) return { codes, realmiss: null, compared: null, groupsOk: null };
  const label = String(j.label ?? "");
  const onLabel = g.group === "on" ? label : onOf.get(label) ?? null;
  if (!onLabel || !cwd) return { codes, realmiss: g.group, compared: 0, groupsOk: null };
  try {
    const c = JSON.parse(read(join(String(cwd), "scripts", "brain-exam", "results", `${onLabel}.realmiss-compare.json`))) as { all?: { compared?: number }; groupsOk?: boolean };
    return { codes, realmiss: g.group, compared: Number(c?.all?.compared ?? 0) || 0, groupsOk: typeof c?.groupsOk === "boolean" ? c.groupsOk : null };
  } catch {
    return { codes, realmiss: g.group, compared: 0, groupsOk: null }; // 比べのファイルが無い＝比べていない
  }
}
