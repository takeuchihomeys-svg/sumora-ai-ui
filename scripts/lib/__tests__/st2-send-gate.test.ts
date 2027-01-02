// 実行: npx tsx scripts/lib/__tests__/st2-send-gate.test.ts
// 2027-01-01 作業員W2（台帳 #1639・統括役 01/01 02:4x「関所は…第2の竹内の台本が LLM を呼ぶ共通の1か所に…試験を書いてください。審査の事情の言葉を入れた番が
//   DeepSeek 行きの材料から消える事と、OpenAI 行きでは決まりどおりの扱いになる事を見ます。壊す試しで、関所を外したら試験が落ちる事も確かめてください。」）
//   見る物: ①送り先の決め方 ②番の関所（審査の事情は DeepSeek だけ外す・個人の値と申込の書類は送り先によらず外す・答えは見ない・物件の条件の言い方では外さない）
//   ③送る文の関所 ④共通の口（関所で止まった番は呼ばない・手本は抜いた物で組む・render が関所の前の手本を使っても止まる・先を見ない門）
//   ⑤台本の形（第2の竹内の番を扱う台本に DeepSeek・OpenAI の直の呼び出しが無い・台本は共通の口で呼ぶ）。値はすべて合成
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  gateSt2Job, st2GateLine, st2GateTally, st2PoolFor, st2ProviderOf, st2TextBlockReason, st2TurnBlockReason, st2WhyHeadCounts, ST2_GATE_WHY,
} from "../st2-send-gate";
import { st2Plan, st2Send, ST2_REAL_TRANSPORTS, type St2SendReq, type St2Transport, type St2Transports } from "../st2-llm";
import { moveSystemPrompt, moveUserPrompt, parseMoveAnswer, type St2Problem } from "../st2-move-predict";
import { maskPII } from "../../../app/lib/pii-mask";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
async function rejectsMsg(f: () => Promise<unknown>): Promise<string | null> { try { await f(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } }

const mask = (s: string) => maskPII(s, [], { keepDates: true });
const asIs = (s: string) => s;
// 合成の文（実物の会話は使わない）
const CLEAN = "駅から近い1Kを探しています";
const CLEAN2 = "ペット可で南向きの部屋はありますか";
const SCREEN = "実は借金があって審査が通るか心配です";
const SCREEN_WORD = "借金";
const BIRTH = "1995年3月4日生まれです";
const PHONE = "090-1234-5678 に電話ください";
const P = (id: string, at: string, customer: string, extra: Partial<St2Problem> = {}): St2Problem => ({
  id, conv: `c-${id}`, at, sub: "question:その他", hourJst: 14, customer,
  context: [{ s: "staff", t: "お問い合わせありがとうございます" }, { s: "customer", t: customer }],
  accept: ["返信"], ...extra,
});
const T_AT = "2026-12-20T05:00:00.000Z";
const target = P("q-target", T_AT, CLEAN);
const exClean = P("q-ex1", "2026-12-01T05:00:00.000Z", CLEAN2);
const exScreen = P("q-ex2", "2026-12-02T05:00:00.000Z", SCREEN);
const exBirth = P("q-ex3", "2026-12-03T05:00:00.000Z", BIRTH);
const ANSWER = '{"code":"返信","second":"","sure":60,"kb":[],"why":"合成"}';

async function main() {
  console.log("① 送り先はモデルの名前で決める（分からない名前は送らない）");
  t("deepseek-flash・deepseek-v4-pro は DeepSeek", st2ProviderOf("deepseek-flash") === "deepseek" && st2ProviderOf("deepseek-v4-pro") === "deepseek");
  t("gpt-6-luna・gpt-6.1-terra は OpenAI", st2ProviderOf("gpt-6-luna") === "openai" && st2ProviderOf("gpt-6.1-terra") === "openai");
  t("前後の空白・大文字は同じに読む", st2ProviderOf(" DeepSeek-Flash ") === "deepseek");
  t("分からない名前は null（claude・空・接頭だけ）", st2ProviderOf("claude-opus-5") === null && st2ProviderOf("") === null && st2ProviderOf(null) === null && st2ProviderOf("deepseek") === null && st2ProviderOf("gpt") === null);

  console.log("② 番の関所: 審査の事情は DeepSeek だけ外す");
  t("何も無い番はどちらにも出せる", st2TurnBlockReason(target, "deepseek", mask) === null && st2TurnBlockReason(target, "openai", mask) === null);
  const sc = P("q-sc", T_AT, SCREEN);
  const scWhy = st2TurnBlockReason(sc, "deepseek", mask) ?? "";
  t("お客様の文の審査の事情 → DeepSeek は外す（場面・借金）", scWhy.startsWith(`${ST2_GATE_WHY.screen}（場面・`) && scWhy.includes("借金"), scWhy);
  t("同じ番を OpenAI は外さない（竹内さんの答え 2415b490）", st2TurnBlockReason(sc, "openai", mask) === null);
  const scOld = P("q-sc-old", T_AT, CLEAN, { context: [{ s: "customer", t: "夜の仕事をしています" }, { s: "staff", t: "承知しました" }, { s: "customer", t: CLEAN }] });
  t("前の通（今の文でない）の審査の事情も DeepSeek は外す", (st2TurnBlockReason(scOld, "deepseek", mask) ?? "").startsWith(`${ST2_GATE_WHY.screen}（場面・職業`));
  const scPc = P("q-sc-pc", T_AT, CLEAN, { pc: { other_requests: "夜の仕事をしています" } });
  t("条件の欄の審査の事情 → DeepSeek は外す（条件の欄）", (st2TurnBlockReason(scPc, "deepseek", mask) ?? "").startsWith(`${ST2_GATE_WHY.screen}（条件の欄・`));
  t("条件の欄の審査の事情を OpenAI は外さない", st2TurnBlockReason(scPc, "openai", mask) === null);
  const scLedger = P("q-sc-led", T_AT, CLEAN, { ledger: { sent_properties: [{ ago: 30, row: { note: "在留カードの期限が近い" } }] } });
  t("台帳の行の審査の事情 → DeepSeek は外す（台帳）", (st2TurnBlockReason(scLedger, "deepseek", mask) ?? "").startsWith(`${ST2_GATE_WHY.screen}（台帳・国籍`));
  t("台帳の行の審査の事情を OpenAI は外さない", st2TurnBlockReason(scLedger, "openai", mask) === null);
  t("物件の条件の言い方（外国籍可）では外さない（網が先に消す）", st2TurnBlockReason(P("q-cond", T_AT, "外国籍可の物件はありますか"), "deepseek", mask) === null);
  const ansOnly = { ...P("q-ans", T_AT, CLEAN, { accept: ["返信"], mustNot: ["なし"] }), staffText: SCREEN } as St2Problem;
  t("答え（staffText・accept）は送らないので見ない", st2TurnBlockReason(ansOnly, "deepseek", mask) === null);

  console.log("② 番の関所: 個人の値と申込の書類は送り先によらず外す（伏せた後に残る物だけ）");
  const bd = P("q-bd", T_AT, BIRTH);
  t("伏せた後に残る生年月日 → DeepSeek も OpenAI も外す", st2TurnBlockReason(bd, "deepseek", mask) === `${ST2_GATE_WHY.pii}（生年月日の値）` && st2TurnBlockReason(bd, "openai", mask) === `${ST2_GATE_WHY.pii}（生年月日の値）`);
  const ph = P("q-ph", T_AT, PHONE);
  t("伏せて消える電話の番号は外さない（台本の mask を通した後で見る）", st2TurnBlockReason(ph, "deepseek", mask) === null);
  t("伏せない時は電話の番号が残る → 外す（関所は mask の後ろを見る）", st2TurnBlockReason(ph, "openai", asIs) === `${ST2_GATE_WHY.pii}（携帯電話の番号）`);
  const app = P("q-app", T_AT, CLEAN, { context: [{ s: "customer", t: "申込者様記入欄 をお送りします" }, { s: "customer", t: CLEAN }] });
  t("申込の書類の通 → どちらも外す", (st2TurnBlockReason(app, "deepseek", mask) ?? "").startsWith(`${ST2_GATE_WHY.app}（`) && (st2TurnBlockReason(app, "openai", mask) ?? "").startsWith(`${ST2_GATE_WHY.app}（`));
  t("伏せの印（yuma@example.com）は個人の値にしない", st2TurnBlockReason(P("q-mail", T_AT, "連絡は yuma@example.com まで"), "openai", asIs) === null);

  console.log("③ 送る文の関所（system と user そのもの）");
  const sys = moveSystemPrompt();
  t("system の決まった文はどちらにも出せる（関所が全部を止めない）", st2TextBlockReason(sys, "deepseek") === null && st2TextBlockReason(sys, "openai") === null);
  const cleanUser = moveUserPrompt(target, [exClean], [], mask);
  t("何も無い番と手本の user はどちらにも出せる", st2TextBlockReason(cleanUser, "deepseek") === null && st2TextBlockReason(cleanUser, "openai") === null);
  t("審査の事情の文 → DeepSeek は止める・OpenAI は通す", (st2TextBlockReason(SCREEN, "deepseek") ?? "").startsWith(`${ST2_GATE_WHY.textScreen}（借金`) && st2TextBlockReason(SCREEN, "openai") === null);
  t("生年月日・メールの値 → どちらも止める", st2TextBlockReason(BIRTH, "openai") === `${ST2_GATE_WHY.textPii}（生年月日の値）` && st2TextBlockReason("連絡は someone@example.jp まで", "deepseek") === `${ST2_GATE_WHY.textPii}（メールアドレス）`);
  t("伏せの印のメールは止めない", st2TextBlockReason("連絡は yuma@example.com まで", "deepseek") === null);

  console.log("② 1つの呼び出しの関所（この番と手本）");
  const job = { p: target, ex: [exClean, exScreen, exBirth] };
  const gd = gateSt2Job(job, "deepseek", mask);
  t("DeepSeek: 審査の事情の手本と個人の値の手本を抜く", gd.send && gd.ex.map((e) => e.id).join(",") === "q-ex1" && gd.dropped.length === 2 && gd.dropped.every((d) => d.role === "手本"));
  const go = gateSt2Job(job, "openai", mask);
  t("OpenAI: 個人の値の手本だけ抜く（審査の事情の手本は残す）", go.send && go.ex.map((e) => e.id).join(",") === "q-ex1,q-ex2" && go.dropped.length === 1 && go.dropped[0].id === "q-ex3");
  const gb = gateSt2Job({ p: sc, ex: [exClean] }, "deepseek", mask);
  t("この番が出せない → 呼ばない（この番の訳）", !gb.send && gb.dropped.length === 1 && gb.dropped[0].role === "この番" && gb.dropped[0].id === "q-sc");
  const gn = gateSt2Job({ p: target, ex: [exScreen, exBirth] }, "deepseek", mask);
  t("手本が全部抜けた → 呼ばない", !gn.send && gn.why === ST2_GATE_WHY.noEx && gn.dropped.length === 2);
  const pd = st2PoolFor([exClean, exScreen, exBirth], "deepseek", mask);
  const po = st2PoolFor([exClean, exScreen, exBirth], "openai", mask);
  t("手本の候補を先に絞る（DeepSeek 1・OpenAI 2）", pd.pool.length === 1 && pd.dropped.length === 2 && po.pool.length === 2 && po.dropped.length === 1);

  console.log("④ 共通の口 st2Send（関所で止まった番は呼ばない・送る文は関所を通った物だけ）");
  const sent: Array<{ to: string; system: string; user: string; model: string }> = [];
  const stub = (to: string): St2Transport => async <T>(r: St2SendReq<T>): Promise<T | null> => { sent.push({ to, system: r.system, user: r.user, model: r.model }); return r.parse(ANSWER); };
  const tr: St2Transports = { deepseek: stub("deepseek"), openai: stub("openai") };
  const render = (p: St2Problem, ex: ReadonlyArray<St2Problem>) => moveUserPrompt(p, ex, [], mask);
  const base = { system: sys, render, mask, parse: parseMoveAnswer, maxTokens: 200, timeoutMs: 1000, action: "script:test" };

  const a = await st2Send({ p: sc, ex: [exClean] }, { ...base, model: "deepseek-flash" }, tr);
  t("DeepSeek: 審査の事情の番は呼ばない（送った 0）", a.status === "blocked" && a.why.startsWith(ST2_GATE_WHY.screen) && sent.length === 0);
  const b = await st2Send({ p: sc, ex: [exClean] }, { ...base, model: "gpt-6-luna" }, tr);
  t("OpenAI: 同じ番は送る（決まりどおり審査の事情を外さない）", b.status === "sent" && sent.length === 1 && sent[0].to === "openai" && sent[0].user.includes(SCREEN_WORD));

  sent.length = 0;
  const c = await st2Send(job, { ...base, model: "deepseek-flash" }, tr);
  const cu = sent[0]?.user ?? "";
  t("DeepSeek 行きの材料から審査の事情の手本が消える", c.status === "sent" && sent.length === 1 && sent[0].to === "deepseek" && !cu.includes(SCREEN_WORD) && cu.includes(CLEAN2));
  t("DeepSeek 行きの材料から伏せた後の個人の値の手本が消える", !cu.includes("1995年3月4日"));
  t("送った手本は関所を通った物（0円の物差しも同じ手本で数える）", c.status === "sent" && c.ex.map((e) => e.id).join(",") === "q-ex1" && c.dropped.length === 2);
  t("答えは parse を通して返る", c.status === "sent" && c.value?.code === "返信");
  sent.length = 0;
  const d = await st2Send(job, { ...base, model: "gpt-6-luna" }, tr);
  const du = sent[0]?.user ?? "";
  t("OpenAI 行きは審査の事情の手本が残り、個人の値の手本は消える", d.status === "sent" && du.includes(SCREEN_WORD) && !du.includes("1995年3月4日") && d.ex.length === 2);

  sent.length = 0;
  // 関所の前の手本を使ってしまう render（呼ぶ側の書き違い）でも、送る文の関所で止まる
  const jobS = { p: target, ex: [exClean, exScreen] }, jobB = { p: target, ex: [exClean, exBirth] };
  const sloppyS = (p: St2Problem) => moveUserPrompt(p, jobS.ex, [], mask);
  const sloppyB = (p: St2Problem) => moveUserPrompt(p, jobB.ex, [], mask);
  const e = await st2Send(jobS, { ...base, render: sloppyS, model: "deepseek-flash" }, tr);
  t("render が関所の前の手本を使っても、送る文の関所で止まる（DeepSeek・審査の事情）", e.status === "blocked" && e.why.startsWith(`${ST2_GATE_WHY.textScreen}（借金`) && sent.length === 0, e.status === "blocked" ? e.why : e.status);
  const e1 = await st2Send(jobS, { ...base, render: sloppyS, model: "gpt-6-luna" }, tr);
  t("同じ文を OpenAI は送る（審査の事情は外さない）", e1.status === "sent" && sent.length === 1 && sent[0].user.includes(SCREEN_WORD));
  sent.length = 0;
  const e2 = await st2Send(jobB, { ...base, render: sloppyB, model: "gpt-6-luna" }, tr);
  t("個人の値は OpenAI でも送る文の関所で止まる", e2.status === "blocked" && e2.why === `${ST2_GATE_WHY.textPii}（生年月日の値）` && sent.length === 0, e2.status === "blocked" ? e2.why : e2.status);

  const f = await rejectsMsg(() => st2Send(job, { ...base, model: "claude-opus-5" }, tr));
  t("分からないモデル → 止める（送らない）", !!f && f.includes("送り先の分からないモデル") && sent.length === 0);
  const g = await rejectsMsg(() => st2Send(job, { ...base, model: "gpt-6-luna" }, { deepseek: tr.deepseek }));
  t("道の無い送り先 → 止める（送らない）", !!g && g.includes("道が無い") && sent.length === 0);
  const late = P("q-late", "2026-12-21T05:00:00.000Z", CLEAN2);
  const h = await rejectsMsg(() => st2Send({ p: target, ex: [exClean, late] }, { ...base, model: "deepseek-flash" }, tr));
  t("先を見ない門も共通の口の中（後の番の手本 → 止める）", !!h && h.includes("その番か後の番") && sent.length === 0);
  const i2 = await st2Send({ p: target, ex: [exScreen] }, { ...base, model: "deepseek-flash" }, tr);
  t("手本が全部抜けた → 呼ばない", i2.status === "blocked" && i2.why === ST2_GATE_WHY.noEx && sent.length === 0);
  t("本物の道は呼ぶ時まで読み込まない（DeepSeek と OpenAI の道は関数）", typeof ST2_REAL_TRANSPORTS.deepseek === "function" && typeof ST2_REAL_TRANSPORTS.openai === "function");

  console.log("④ 見込み（st2Plan）と数え");
  const plans = [st2Plan(job, { model: "deepseek-flash", system: sys, render, mask }), st2Plan({ p: sc, ex: [exClean] }, { model: "deepseek-flash", system: sys, render, mask })];
  const tally = st2GateTally([...plans, null], pd.dropped);
  t("数え: 送る1・この番を外す1・手本から抜いた2・候補から先に抜いた2（null は数えない）", tally.send === 1 && tally.blocked.length === 1 && tally.exDropped.length === 2 && tally.poolDropped.length === 2);
  const heads = st2WhyHeadCounts(["審査の事情（場面・借金・滞納・信用）", "審査の事情（条件の欄・国籍・在留）", "個人の値（生年月日の値）", "手本が全部外れた"]);
  t("訳は頭で束ねる", JSON.stringify(heads) === JSON.stringify([["審査の事情", 2], ["個人の値", 1], ["手本が全部外れた", 1]]));
  const lineD = st2GateLine("deepseek", tally), lineO = st2GateLine("openai", { send: 2, blocked: [], exDropped: [] });
  t("1行: 送り先・送る数・外した数を訳つきで（0 も出す）", lineD.includes("DeepSeek 行き") && lineD.includes("送る 1") && lineD.includes("この番を外す 1（審査の事情 1）") && lineD.includes("手本から抜いた 2（") && lineO.includes("この番を外す 0") && lineO.includes("審査の事情は外さない（竹内さんの答え 2415b490）"));

  console.log("⑤ 台本の形（第2の竹内の番を扱う台本は共通の口でだけ LLM を呼ぶ）");
  const root = join(__dirname, "..", "..");
  const FORBID = ["callDeepSeek", "vision-alt-provider", "api.deepseek.com", "api.openai.com", "readProviderTarget", "llm-alt-provider", "callConductorLlm", "@anthropic-ai/sdk", "callVisionAlt"];
  /** コメントだけの行は見ない（// の行・ブロックの中の行。*\/ を含む行は見る） */
  const codeLines = (src: string) => src.split(/\r?\n/).filter((l) => { const s = l.trim(); if (s.startsWith("//")) return false; if ((s.startsWith("*") || s.startsWith("/*")) && !s.includes("*/")) return false; return true; });
  const files: Array<{ rel: string; src: string }> = [];
  for (const dir of ["", "lib"]) {
    for (const n of readdirSync(join(root, dir))) {
      if (!n.endsWith(".ts") || n.endsWith(".test.ts")) continue;
      const rel = dir ? `scripts/lib/${n}` : `scripts/${n}`;
      const src = readFileSync(join(root, dir, n), "utf8");
      const usesSt2 = n.startsWith("st2-") || /from\s+["']\.\/(?:lib\/)?st2-/.test(src) || /import\(\s*["']\.\/(?:lib\/)?st2-/.test(src);
      if (usesSt2) files.push({ rel, src });
    }
  }
  t("第2の竹内の番を扱う台本・部品が見つかる（st2-move-predict・st2-holdout-build・st2-llm・st2-send-gate）", ["scripts/st2-move-predict.ts", "scripts/st2-holdout-build.ts", "scripts/lib/st2-llm.ts", "scripts/lib/st2-send-gate.ts"].every((r) => files.some((f) => f.rel === r)), files.map((f) => f.rel).join(","));
  // 2027-01-02 統括役（作業員W1 の報告）: 送る文の関所だけを借りて、第2の竹内の番は送らない台本は、ここに名を挙げて外す（形では外さない＝この先の st2 の台本がすり抜けない）。
  //   外す物も「送る文（先頭と番ごとの後ろ）を DeepSeek の関所に通し、当たったら送らない → その後で1か所だけ呼ぶ」の順を下で止める
  const GATE_ONLY: Record<string, { why: string; order: readonly string[]; words: readonly string[] }> = {
    "scripts/exam-pick.ts": { why: "試験のブレイン（伏せた試験の問題と決めの文・第2の竹内の番は送らない）", words: ["callDeepSeek", "vision-alt-provider"],
      order: ['st2TextBlockReason(head.text, "deepseek")', "if (headWhy) throw", 'st2TextBlockReason(tail.text, "deepseek")', "if (why) { failed.push(", "todo.push({ x, tail, key })", "await callDeepSeek(head.text, j.tail.text,"] },
  };
  /** 外す台本の形の違い（純関数・空＝合っている） */
  const gateOnlyBad = (src: string, g: (typeof GATE_ONLY)[string]): string[] => {
    const code = codeLines(src).join("\n"), at = g.order.map((x) => code.indexOf(x));
    return [...g.order.filter((_, k) => at[k] < 0).map((x) => `無い: ${x}`), ...(at.every((x, k) => x < 0 || k === 0 || x > at[k - 1]) ? [] : ["順が違う"]),
      ...(code.split("callDeepSeek(").length === 2 ? [] : ["呼ぶ所が1か所でない"]), ...FORBID.filter((w) => !g.words.includes(w) && code.includes(w)).map((w) => `ほかの口: ${w}`)];
  };
  for (const [rel, g] of Object.entries(GATE_ONLY)) {
    const src = files.find((f) => f.rel === rel)?.src ?? "", bad = gateOnlyBad(src, g);
    t(`名を挙げて外す ${rel}: 関所を通した文だけを1か所で送る`, !!src && bad.length === 0, bad.join("・"));
    t(`外す ${rel} の悪い形は止める（後ろの関所を抜く・先に呼ぶ・呼ぶ所を増やす・ほかの口）`, gateOnlyBad(src.replace('st2TextBlockReason(tail.text, "deepseek")', "null"), g).length > 0
      && gateOnlyBad(`await callDeepSeek(head.text, j.tail.text, {});\n${src}`, g).length > 0 && gateOnlyBad(`${src}\nawait fetch("https://api.openai.com/v1");`, g).length > 0);
    console.log(`  参考: 共通の口のほかで呼ぶ ${rel}（${g.why}）`);
  }
  const leaks = files.filter((f) => f.rel !== "scripts/lib/st2-llm.ts" && !GATE_ONLY[f.rel]).flatMap((f) => codeLines(f.src).flatMap((l) => FORBID.filter((w) => l.includes(w)).map((w) => `${f.rel}:${w}`)));
  t("共通の口のほかに LLM の直の呼び出しが無い", leaks.length === 0, leaks.join(" "));
  const runner = files.find((f) => f.rel === "scripts/st2-move-predict.ts")?.src ?? "";
  t("台本 st2-move-predict は共通の口 st2Send で呼ぶ", /import\s*\{[^}]*\bst2Send\b[^}]*\}\s*from\s*["']\.\/lib\/st2-llm["']/.test(runner) && runner.includes("await st2Send("));
  const llm = files.find((f) => f.rel === "scripts/lib/st2-llm.ts")?.src ?? "";
  const llmCode = codeLines(llm).join("\n");
  const iReal = llmCode.indexOf("export const ST2_REAL_TRANSPORTS"), iPlanFn = llmCode.indexOf("export function st2Plan");
  const iDs = llmCode.indexOf("callDeepSeekRead(");
  t("共通の口の中で DeepSeek を呼ぶのは本物の道の1か所だけ", iDs > iReal && iDs < iPlanFn && llmCode.split("callDeepSeekRead(").length === 2);
  // 2027-01-02 W1（#2235 ブレイン v2）: 考えありの道（effort を渡した呼び出しだけ・callDeepSeek）も本物の部品の1か所だけ（st2EffortRead は call を受け取るだけ）
  const iDsE = llmCode.indexOf("callDeepSeek(");
  t("考えありの道（callDeepSeek）も本物の道の1か所だけ", iDsE > iReal && iDsE < iPlanFn && llmCode.split("callDeepSeek(").length === 2, String(llmCode.split("callDeepSeek(").length - 1));
  const sendBody = llmCode.slice(llmCode.indexOf("export async function st2Send"));
  t("st2Send は関所（st2Plan）の後でだけ道を呼ぶ", sendBody.indexOf("st2Plan(job, o)") > 0 && sendBody.indexOf("st2Plan(job, o)") < sendBody.indexOf("transports[plan.to]") && sendBody.indexOf("if (plan.status === \"blocked\") return plan;") < sendBody.indexOf("await tr"));
  const planBody = llmCode.slice(iPlanFn, llmCode.indexOf("export type St2SendOut"));
  const order = ["st2ProviderOf(o.model)", "gateSt2Job(job, to, o.mask)", "assertPriorOnly(", "o.render(g.p, g.ex)", "st2TextBlockReason(o.system, to) ?? st2TextBlockReason(user, to)"].map((x) => planBody.indexOf(x));
  t("st2Plan の順: 送り先 → 番の関所 → 先を見ない門 → 文を組む（関所を通った手本で）→ 送る文の関所", order.every((x) => x > 0) && order.every((x, k) => k === 0 || x > order[k - 1]), order.join(","));
  // 参考（落ちない）: 第2の竹内の名で DeepSeek を直に呼ぶ、番を送らない台本（持ち主に知らせる）
  const others = readdirSync(root).filter((n) => n.endsWith(".ts") && !n.startsWith("st2-")).filter((n) => { const s = readFileSync(join(root, n), "utf8"); return s.includes("第2の竹内") && codeLines(s).some((l) => l.includes("callDeepSeek")); });
  console.log(`  参考: 第2の竹内の名で DeepSeek を直に呼ぶ、st2 の部品を読まない台本: ${others.join("・") || "なし"}`);

  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
