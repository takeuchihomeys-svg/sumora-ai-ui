// 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「LLM なしを確かめて、晩の費用0の仕事に入れる」）:
//   入口の台本から import をたどれるファイルの「コードの行」に、LLM の呼び出しの印（宛先の URL・SDK の import・new Anthropic/OpenAI・
//   callClaude/callDeepSeek/callOpenAi…( の呼び出し）があるか。読むだけの純関数（ファイルを読む手は外から渡す）。
//   晩の費用0の仕事に足した台本を試験で止める（scripts/lib/__tests__/exam-night-jobs.test.ts）。
//   たどらない線は2つだけ:
//     ① 型だけの import（import type { … }）＝動かない
//     ② 試験の録音の層 scripts/lib/llm-cassette.ts を「置き場の根 examCacheRoot だけ」の名前つき import で読む線
//        （晩の台本の慣わし・録音の層は LLM の宛先の名簿と route 名の道具を読むので、たどると呼ばない台本まで印が付く）
//   ほかの名前・import * as・既定の import・require・動的 import・export … from は全部たどる（控えめ＝印が出たら人が見る）。
import { importSpecsOf, resolveSpec } from "./changed-tests";

/** LLM の呼び出しの印（コードの行だけに当てる）。呼び出しの名前は括弧つき（コメントや文の中の名前で当てない）
 *  2026-12-29 作業員W2（台帳 #2037・統括役 12/29 17時台「毎朝の『残高の減り ÷ 記録の額』…（LLM 0）」）: DeepSeek の残高の口
 *  「https://api.deepseek.com/user/balance」（GET・トークンを使わない＝LLM の呼び出しでない・scripts/cost-record-watch.ts）だけは印にしない。
 *  外すのは引用符ですぐ閉じるその道ちょうどだけ（/user/balance/… や基の URL「https://api.deepseek.com」・/chat は今まで通り印＝試験 llm-reach.test.ts） */
export const LLM_CALL_SIGN = /api\.anthropic\.com|api\.openai\.com|api\.deepseek\.com(?!\/user\/balance["'`])|["']@anthropic-ai\/sdk["']|from\s+["']openai["']|new\s+Anthropic\s*\(|new\s+OpenAI\s*\(|\bcall(?:Claude|DeepSeek|OpenAi|OpenAI|Llm|LLM)\w*\s*\(/;

/** コメントの行（// ・ * ・ /* で始まる）と行末の「 // …」を除いたコードの行。URL の「https://」は // の前が空白でないので消えない */
export function codeLinesOf(src: string): string[] {
  return src.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/(^|\s)\/\/.*$/, ""));
}

/** 名前つき import（import { a, b as c } from "x"・import type { … } は typeOnly）。複数行の import も読む */
export function namedImportsOf(src: string): Array<{ spec: string; names: string[]; typeOnly: boolean }> {
  const out: Array<{ spec: string; names: string[]; typeOnly: boolean }> = [];
  const re = /\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])([^"'\n]+)\3/g;
  for (const m of src.matchAll(re)) {
    const names = m[2].split(",").map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim()).filter(Boolean);
    out.push({ spec: m[4], names, typeOnly: !!m[1] });
  }
  return out;
}

/** たどらない線の②（行き先のファイル → その名前だけなら読まない） */
export const LLM_REACH_SAFE: Readonly<Record<string, readonly string[]>> = { "scripts/lib/llm-cassette.ts": ["examCacheRoot"] };

export type LlmReach = { files: number; hits: string[]; skipped: string[] };

/** 入口からたどれるファイルの数・印のあるファイル・たどらなかった線（from→to）。read が null＝無いファイル（数えない） */
export function llmReachOf(entry: string, read: (p: string) => string | null, has: (p: string) => boolean, safe: Readonly<Record<string, readonly string[]>> = LLM_REACH_SAFE): LlmReach {
  const seen = new Set<string>(), hits: string[] = [], skipped: string[] = [];
  const q = [entry];
  while (q.length) {
    const f = q.shift()!;
    if (seen.has(f)) continue;
    const src = read(f);
    if (src == null) continue;
    seen.add(f);
    if (codeLinesOf(src).some((l) => LLM_CALL_SIGN.test(l))) hits.push(f);
    const specs = importSpecsOf(src), named = namedImportsOf(src);
    for (const s of new Set(specs)) {
      const r = resolveSpec(f, s, has);
      if (!r || seen.has(r)) continue;
      const all = specs.filter((x) => x === s).length;
      const typeN = named.filter((n) => n.spec === s && n.typeOnly).length;
      const ok = safe[r];
      const safeN = ok ? named.filter((n) => n.spec === s && !n.typeOnly && n.names.length > 0 && n.names.every((x) => ok.includes(x))).length : 0;
      if (typeN === all || (ok && typeN + safeN === all)) { skipped.push(`${f}→${r}`); continue; }
      q.push(r);
    }
  }
  return { files: seen.size, hits, skipped };
}
