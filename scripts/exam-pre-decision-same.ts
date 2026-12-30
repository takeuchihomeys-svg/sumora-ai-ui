// scripts/exam-pre-decision-same.ts — off と on の答案の jsonl を読み、判断の前の材料（判断の呼び出しまでの要求の鍵）が1字も同じかの1行を出す（読むだけ・LLM 0・DB 0）
// 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）。中身は scripts/lib/exam-pre-decision-same.ts（純関数）
// 実行: npx tsx scripts/exam-pre-decision-same.ts <off.jsonl> <on.jsonl> [--cassette-dir=<録音の置き場>] [--label=<名前>] [--json=<出す先>]
//   読むのは行の id・rep・error・llmCalls（pk・key・sha・action・src）だけ。会話・答案の文は読まない・出さない。
//   --cassette-dir があれば、鍵の違う呼び出しの録音の本文（normBody）を読み、相対の時刻の数（N分・N時間・N日＋前/経過/後）だけの違いかを見る（本文は出さない）
import { readFileSync, writeFileSync } from "node:fs";
import { comparePreDecision, preDecisionLine, type PreCall, type PreRow, type RelTimeOnly } from "./lib/exam-pre-decision-same";

/** jsonl の1行から比べに要る欄だけ（読めない行は数に出す） */
export function preRowsOf(text: string): { rows: PreRow[]; bad: number } {
  const rows: PreRow[] = [];
  let bad = 0;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as { id?: unknown; rep?: unknown; error?: unknown; llmCalls?: unknown };
      if (typeof j.id !== "string") { bad++; continue; }
      const calls = Array.isArray(j.llmCalls) ? (j.llmCalls as Array<Record<string, unknown>>).filter((c) => c && typeof c.pk === "string").map((c) => ({ pk: String(c.pk), key: str(c.key), sha: str(c.sha), action: str(c.action), src: str(c.src) })) : null;
      rows.push({ id: j.id, rep: typeof j.rep === "number" ? j.rep : 1, error: j.error ? "error" : undefined, llmCalls: calls });
    } catch { bad++; }
  }
  return { rows, bad };
}

/**
 * 相対の時刻の言い方（数＋分/時間/日＋前/経過/後 か何も付かない）。前の main の答えの使い回しの許し（exam-pin-time-tolerant の REL_RE＝前/経過だけ・1刻みまで）より広い:
 *   12/27 の本物の組（tml-off-1227 と 1227b・同じ off）で、前/経過を印に替えても「（約N時間後）」「N時間（」の数が回ごとにずれて残った（作業員W2 12/30）。
 *   ここは「スイッチのせいでない違い」を分けるだけ（同じ に数えない・時刻の数だけ違う の行は別に数える）＝広くてよい。日付と時刻（<md>・<hm>）は鍵の段で伏せてある
 */
export const REL_ANY_RE = /(\d+(?:\.\d+)?)(分|時間|日)(前|経過|後)?/g;
/** 2つの本文が相対の時刻の数だけ違うか（数の個数・単位・前/経過/後は全部同じ・それ以外の字も全部同じ・ずれの大きさは問わない＝off と on は数時間離れて流れる）（純関数） */
export function relTimeOnlyBodies(a: string, b: string): boolean {
  if (a === b) return false;
  const split = (s: string) => { const toks: string[] = []; const shape = s.replace(REL_ANY_RE, (_m, _n: string, unit: string, tail: string | undefined) => { toks.push(unit + (tail ?? "")); return `\u0000${unit}${tail ?? ""}`; }); return { shape, toks }; };
  const A = split(a), B = split(b);
  return A.toks.length > 0 && A.shape === B.shape && A.toks.join("|") === B.toks.join("|");
}

/** 録音の置き場から本文を読む見比べ（key が無い・録音が無い・読めない時は false） */
export function relTimeOnlyFromCassette(dir: string, read: (dir: string, key: string) => { normBody?: unknown } | null): RelTimeOnly {
  return (x: PreCall, y: PreCall) => {
    if (!x.key || !y.key) return false;
    const ea = read(dir, x.key), eb = read(dir, y.key);
    return typeof ea?.normBody === "string" && typeof eb?.normBody === "string" && relTimeOnlyBodies(ea.normBody, eb.normBody);
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/exam-pre-decision-same.ts")) {
  void (async () => {
    const args = process.argv.slice(2);
    const files = args.filter((a) => !a.startsWith("--"));
    const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
    if (files.length !== 2) { console.error("使い方: npx tsx scripts/exam-pre-decision-same.ts <off.jsonl> <on.jsonl> [--cassette-dir=<録音の置き場>] [--label=<名前>] [--json=<出す先>]"); process.exit(2); }
    const [off, on] = files.map((f) => preRowsOf(readFileSync(f, "utf8")));
    const dir = opt("cassette-dir");
    const rel = dir ? relTimeOnlyFromCassette(dir, (await import("./lib/llm-cassette")).readEntry) : undefined;
    const r = comparePreDecision(off.rows, on.rows, rel);
    console.log(preDecisionLine(r, opt("label")) + (dir ? "" : "（録音の本文を見ていない＝時刻のずれも 違う に数える・--cassette-dir で分ける）"));
    if (off.bad || on.bad) console.log(`  読めない行: off ${off.bad}・on ${on.bad}`);
    const out = opt("json");
    if (out) writeFileSync(out, JSON.stringify({ ...r, bad: { off: off.bad, on: on.bad } }, null, 1));
    process.exit(r.ok ? 0 : 1);
  })();
}
