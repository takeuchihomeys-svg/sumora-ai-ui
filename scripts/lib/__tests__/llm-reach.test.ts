// 2026-12-25 作業員W1（台帳 #1719）: 入口から import をたどって LLM の呼び出しの印に届くか（scripts/lib/llm-reach.ts）
// 実行: npx tsx scripts/lib/__tests__/llm-reach.test.ts
import { llmReachOf, codeLinesOf, namedImportsOf, LLM_CALL_SIGN, LLM_REACH_SAFE } from "../llm-reach";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

// 合成の倉庫（中身は作り物・本物の宛先へは行かない）
const repo = (files: Record<string, string>) => ({ read: (p: string) => (p in files ? files[p] : null), has: (p: string) => p in files });
const PROVIDER = 'const URL = "https://api.anthropic.com/v1/messages";\nexport async function callClaudeX(b: string) { return fetch(URL, { method: "POST", body: b }); }\nexport function routeName(x: string) { return x; }\n';
const CASSETTE = 'import { routeName } from "../../app/lib/provider";\nexport function examCacheRoot() { return "/tmp/x"; }\nexport function record() { return routeName("a"); }\n';

{ // 深い所の印に届く・届かない
  const r = repo({ "scripts/a.ts": 'import { b } from "./lib/b";\nb();\n', "scripts/lib/b.ts": 'import { callClaudeX } from "../../app/lib/provider";\nexport const b = () => callClaudeX("q");\n', "app/lib/provider.ts": PROVIDER });
  const x = llmReachOf("scripts/a.ts", r.read, r.has);
  t("2段下の呼び出しの印に届く", x.hits.includes("app/lib/provider.ts") && x.hits.includes("scripts/lib/b.ts") && x.files === 3, x);
  const y = llmReachOf("scripts/lib/b.ts", repo({ "scripts/lib/b.ts": "export const b = 1;\n" }).read, repo({ "scripts/lib/b.ts": "" }).has);
  t("印の無い1本は 0", y.hits.length === 0 && y.files === 1, y);
}
{ // コメントの中の名前は数えない・文字列の URL は数える
  t("コメントの行の callDeepSeek( は数えない", !codeLinesOf("// 直の口 callDeepSeek( を塞ぐ\n *   callClaude( の説明\n/* new OpenAI( */\n").some((l) => LLM_CALL_SIGN.test(l)));
  t("行末のコメントの中は数えない", !codeLinesOf('const a = 1; // ここで callOpenAi( を呼ばない\n').some((l) => LLM_CALL_SIGN.test(l)));
  t("文字列の中の宛先の URL は数える（https:// の // で切らない）", codeLinesOf('const u = "https://api.deepseek.com/chat";\n').some((l) => LLM_CALL_SIGN.test(l)));
  t("括弧の無い名前（文の中）は数えない", !LLM_CALL_SIGN.test("vision-alt-provider.callDeepSeekRead の直の口"));
  t("SDK の import は数える", LLM_CALL_SIGN.test('import Anthropic from "@anthropic-ai/sdk";') && LLM_CALL_SIGN.test('import OpenAI from "openai";'));
  // 自己点検: 印の1つ1つが単独で当たる（1つを消すと、その形の呼び出しだけ素通りになる）
  const each = ['"https://api.anthropic.com/v1/messages"', '"https://api.openai.com/v1/chat"', '"https://api.deepseek.com/chat"', '"@anthropic-ai/sdk"', 'from "openai"', "new Anthropic({", "new OpenAI({", "callClaude(x)", "callDeepSeekRead(x)", "callOpenAi(x)", "callOpenAIChat(x)", "callLlm(x)"];
  t("自己点検: 印の形は1つずつ単独で当たる", each.every((s) => LLM_CALL_SIGN.test(s)), each.filter((s) => !LLM_CALL_SIGN.test(s)));
  // 2026-12-29 作業員W2（台帳 #2037）: DeepSeek の残高の口（GET /user/balance・トークンを使わない）だけは印にしない。外すのはその道ちょうど（引用符で閉じる）だけ
  const bal = ['"https://api.deepseek.com/user/balance"', "'https://api.deepseek.com/user/balance'", "`https://api.deepseek.com/user/balance`"];
  t("#2037: 残高の口（引用符で閉じる /user/balance）は印にしない（3つの引用符とも）", bal.every((s) => !LLM_CALL_SIGN.test(`fetch(${s}, { headers })`)), bal.filter((s) => LLM_CALL_SIGN.test(`fetch(${s}, { headers })`)));
  const stillLlm = ['"https://api.deepseek.com"', '"https://api.deepseek.com/chat/completions"', '"https://api.deepseek.com/user/balance/x"', '"https://api.deepseek.com/user/balances"', '`https://api.deepseek.com/user/balance${q}`', '"https://api.deepseek.com/v1/user/balance"'];
  t("#2037: 基の URL・/chat・残高の口の先や似た道は今まで通り印（外すのはちょうどの1つだけ）", stillLlm.every((s) => LLM_CALL_SIGN.test(s)), stillLlm.filter((s) => !LLM_CALL_SIGN.test(s)));
  t("#2037: 同じ行に残高の口と /chat が並べば印（外すのは残高の口の1か所だけ）", LLM_CALL_SIGN.test('const a = "https://api.deepseek.com/user/balance", b = "https://api.deepseek.com/chat";'));
}
{ // たどらない線: 型だけ・録音の層の examCacheRoot だけ
  const base = { "app/lib/provider.ts": PROVIDER, "scripts/lib/llm-cassette.ts": CASSETTE };
  const only = repo({ ...base, "scripts/a.ts": 'import { examCacheRoot } from "./lib/llm-cassette";\nexamCacheRoot();\n' });
  const x = llmReachOf("scripts/a.ts", only.read, only.has);
  t("録音の層を examCacheRoot だけで読む線はたどらない", x.hits.length === 0 && x.skipped.length === 1 && x.skipped[0] === "scripts/a.ts→scripts/lib/llm-cassette.ts", x);
  const more = repo({ ...base, "scripts/a.ts": 'import { examCacheRoot, record } from "./lib/llm-cassette";\nrecord();\n' });
  t("ほかの名前も読めばたどる（印に届く）", llmReachOf("scripts/a.ts", more.read, more.has).hits.includes("app/lib/provider.ts"));
  const two = repo({ ...base, "scripts/a.ts": 'import { examCacheRoot } from "./lib/llm-cassette";\nimport * as C from "./lib/llm-cassette";\nC.record();\n' });
  t("同じ所を import * as でも読めばたどる", llmReachOf("scripts/a.ts", two.read, two.has).hits.includes("app/lib/provider.ts"));
  const dyn = repo({ ...base, "scripts/a.ts": 'import { examCacheRoot } from "./lib/llm-cassette";\nconst m = await import("./lib/llm-cassette");\n' });
  t("動的 import が並べばたどる", llmReachOf("scripts/a.ts", dyn.read, dyn.has).hits.includes("app/lib/provider.ts"));
  const re = repo({ ...base, "scripts/a.ts": 'export { examCacheRoot } from "./lib/llm-cassette";\n' });
  t("export … from はたどる（控えめ）", llmReachOf("scripts/a.ts", re.read, re.has).hits.includes("app/lib/provider.ts"));
  const ty = repo({ ...base, "scripts/a.ts": 'import type { Foo } from "../app/lib/provider";\nconst x: Foo = 1;\n' });
  t("型だけの import はたどらない（動かない）", llmReachOf("scripts/a.ts", ty.read, ty.has).hits.length === 0);
  const mix = repo({ ...base, "scripts/a.ts": 'import { type Foo, callClaudeX } from "../app/lib/provider";\ncallClaudeX("q");\n' });
  t("型と値が混ざった import はたどる", llmReachOf("scripts/a.ts", mix.read, mix.has).hits.includes("app/lib/provider.ts"));
  const multi = repo({ ...base, "scripts/a.ts": 'import {\n  examCacheRoot,\n  record,\n} from "./lib/llm-cassette";\n' });
  t("複数行の import の名前も読む", namedImportsOf('import {\n  a,\n  b as c,\n} from "./x";\n')[0]?.names.join(",") === "a,b" && llmReachOf("scripts/a.ts", multi.read, multi.has).hits.includes("app/lib/provider.ts"));
  // 自己点検: 例外の名簿を空にすると、同じ入口で印に届く（例外が効いている所を確かめる・何でも通す形でない）
  t("自己点検: 例外の名簿を空にすると examCacheRoot だけの線もたどる", llmReachOf("scripts/a.ts", only.read, only.has, {}).hits.includes("app/lib/provider.ts"));
  t("自己点検: 例外は録音の層の examCacheRoot の1つだけ", JSON.stringify(LLM_REACH_SAFE) === JSON.stringify({ "scripts/lib/llm-cassette.ts": ["examCacheRoot"] }));
}
{ // 本物の倉庫: 呼び出しの実装は印で見つかる（印が古くなって何も見つけない形を止める）
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const p = llmReachOf("app/lib/llm-alt-provider.ts", read, has);
  t("本物: 呼び出しの実装（llm-alt-provider）に印がある", p.hits.includes("app/lib/llm-alt-provider.ts"), p.hits);
  t("本物: 録音の層は名簿のとおり置き場にある", has("scripts/lib/llm-cassette.ts") && /export function examCacheRoot\(/.test(read("scripts/lib/llm-cassette.ts") ?? ""));
  // 2026-12-29 作業員W2（#2037）: 費用の記録の見張りは残高の口を呼ぶが LLM 0。口を /chat に替えると印が出る（外しが目隠しになっていない）
  // 2027-01-01 作業員W2（#2199）: 残高の口は lib（scripts/lib/ds-balance-read.ts）の1か所に移した（係の関所と見張りの両方が使う）。
  //   見張りは口の字を持たず lib を import する→たどって lib の口に届き、印は 0。lib の口を /chat に替えると、見張りからたどって lib に印が出る
  const W = "scripts/cost-record-watch.ts", L = "scripts/lib/ds-balance-read.ts", wsrc = read(W) ?? "", lsrc = read(L) ?? "";
  const w = llmReachOf(W, read, has);
  t("#2037 本物: 費用の記録の見張りは残高の口を持つが、たどって LLM の印 0", has(W) && has(L) && /from "\.\/lib\/ds-balance-read"/.test(wsrc) && !/api\.deepseek\.com/.test(wsrc) && /api\.deepseek\.com\/user\/balance/.test(lsrc) && w.files > 3 && w.hits.length === 0, w.hits);
  const swapped = (p: string) => (p === L ? lsrc.replace("https://api.deepseek.com/user/balance", "https://api.deepseek.com/chat/completions") : read(p));
  t("#2037 自己点検: 見張りの口を /chat に替えると印が出る", llmReachOf(W, swapped, has).hits.includes(L));
}
console.log(`llm-reach: ${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
