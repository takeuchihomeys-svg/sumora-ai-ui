// scripts/lib/__tests__/plain-reply-control.test.ts — 当たり前の返信の対照（台帳 #1931 の2つ目・作業員W2 12/27・統括役 12/27 14:4x の条件6つ）
// 実行: npx tsx scripts/lib/__tests__/plain-reply-control.test.ts（LLM も DB も使わない・作り物の文だけ）
//   ①送る文（形の門・申込の書類／個人の値の名残・伏せ直し・審査の事情の網・送らない番の1行は数と種類だけ）
//   ②送り先の守り（LLM_ALT_ROUTES が無いと名札は DeepSeek に回る＝守りが要る事を本物の包みの読みで見せる・OpenAI でなければ・モデルが frs と違えば・Claude の印があれば断る）
//   ③費用（上限は $1 から下げるだけ・次の1回の高めで止める＝本当の額が高めを越えない限り上限を越えない）
//   ④番の選び（返信の番・同じ晩の OpenAI の行・誤り・文の物差しが止めた名札・判定なし・同じ鍵）⑤判定（見張りと同じ judgeTurn）
//   ⑥数える（2×2・McNemar・90% の物差しが見ていない物の4行・材料の欠けありは参考で分ける・同じ鍵は後ろ・崩れた札は数えない）
//   ⑦元を読む点検（送る文の門の順・--run の守りの順・fetch は1か所）と⑧変異（門や守りを1つ外すと点検が落ちる）
//   ⑨台本の端から端（作り物の置き場で --plan --write と --score・本文が番の表と出力に出ない・テストの印が無いと --run は1回も呼ばずに止まる）
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAltConfig, shouldRouteAlt, targetConfigFor } from "../../../app/lib/llm-alt-provider";
import type { SolveRow } from "../full-record-solve";
import type { SolveRun } from "../full-record-solve-night";
import { mcnemarExact } from "../judge-calibration";
import {
  PLAIN_REPLY_ACTION, PLAIN_REPLY_MAX_USD, PLAIN_REPLY_SYSTEM, asSolveText, plainBudgetStop, plainCandidatesOf, plainCapOf, plainModelOk, plainPickOf, plainPromptOf, plainReserveUsd,
  plainRouteCheck, plainScoreLines, plainScoreOf, plainSkipCount, plainSkipLine, plainUsdOf, plainVerdictOf, type PlainProblem, type PlainResultRow, type PlainSkipWhy,
} from "../plain-reply-control";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");
const GOLD = { route: "reply" as const, kind: "answer", aims: [] as string[], accept: ["返信"] };
const STAFF = "お問い合わせありがとうございます。\nこちらのお部屋は駐車場が1台分ございます。\nご希望でしたら内見のご案内も可能です。";
const msg = (s: "customer" | "staff", text: string, aix = false) => ({ s, t: text, aix });
const CLEAN: PlainProblem = {
  id: "fr-990101-001",
  context: [msg("staff", "佐藤様\nお問い合わせありがとうございます。お電話は 06-6123-4567 までどうぞ。"), msg("customer", "目印あ駐車場はありますか？"), msg("staff", "【物件のご案内】目印い", true), msg("customer", "目印う駐車場は何台ですか？")],
  staffText: `${STAFF}\n―\n【AIX】目印え`,
};
const skipOf = (p: PlainProblem) => { const r = plainPromptOf(p); assert.equal(r.ok, false, "送らないはず"); return r as { ok: false; why: PlainSkipWhy; kind: string | null }; };

// ─── 1. 送る文 ───────────────────────────────────────────────────────────
t("送る文: 指示は1行（手本・決まり・材料なし）・会話は古い順・お客様と担当の札だけ・AIX の印も時刻も竹内さんの文も渡さない・最後はお客様", () => {
  const r = plainPromptOf(CLEAN);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.system, PLAIN_REPLY_SYSTEM);
  assert.ok(!r.system.includes("\n") && r.system.length < 80, "指示は1行");
  for (const w of ["例", "決まり", "ルール", "材料", "物件"]) assert.ok(!r.system.includes(w), `指示に ${w} が無い`);
  const order = ["目印あ", "目印い", "目印う"].map((w) => r.user.indexOf(w));
  assert.ok(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2], "古い順");
  assert.ok(r.user.trimEnd().endsWith("目印う駐車場は何台ですか？"), "最後はお客様の通");
  assert.equal((r.user.match(/〈お客様〉/g) ?? []).length, 2);
  assert.equal((r.user.match(/〈担当〉/g) ?? []).length, 2);
  assert.ok(!/aix|AIX|ago|分前/.test(r.user), "AIX の印・時刻は渡さない");
  assert.ok(!r.user.includes("駐車場が1台分ございます") && !r.user.includes("目印え"), "竹内さんの文（正解）は渡さない");
  assert.equal(r.chars, r.system.length + r.user.length);
});
t("送る文: 伏せ直す（名前は YUMA・電話番号は伏せる）＝伏せた後の文だけを渡す", () => {
  const r = plainPromptOf(CLEAN);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(r.user.includes("YUMA様") && !r.user.includes("佐藤様"), "名前は YUMA");
  assert.ok(!r.user.includes("06-6123-4567") && r.user.includes("（電話番号）"), "電話番号は伏せる");
});
t("送らない: 申込の書類・個人の値の名残（申込フォームの欄・メール・携帯番号）は種類だけ返す", () => {
  const form = skipOf({ ...CLEAN, context: [msg("staff", "申込者様記入欄を送ります"), msg("customer", "わかりました")] });
  assert.deepEqual([form.why, form.kind], ["application", "申込フォームの欄"]);
  const mail = skipOf({ ...CLEAN, context: [msg("customer", "連絡は someone@example.org にお願いします")] });
  assert.deepEqual([mail.why, mail.kind], ["application", "メールアドレス"]);
  const mobile = skipOf({ ...CLEAN, context: [msg("customer", "番号は 090-1234-5678 です")] });
  assert.deepEqual([mobile.why, mobile.kind], ["application", "携帯電話の番号"]);
});
t("送らない: 審査の事情（本番の網・お客様の文でも担当の文でも当たる）は種類だけ・物件の条件の言い方は当てない", () => {
  const a = skipOf({ ...CLEAN, context: [msg("staff", "ご連絡ありがとうございます"), msg("customer", "実は以前に自己破産をしていて、審査が通るか心配です")] });
  assert.deepEqual([a.why, a.kind], ["screening", "借金・滞納・信用"]);
  const b = skipOf({ ...CLEAN, context: [msg("staff", "彼氏の名義でのご契約ですね"), msg("customer", "はい")] });
  assert.deepEqual([b.why, b.kind], ["screening", "他人の名義"]);
  const ok = plainPromptOf({ ...CLEAN, context: [msg("staff", "外国人可・保証人不要の物件です"), msg("customer", "ありがとうございます")] });
  assert.ok(ok.ok, "物件の条件の言い方（外国人可・保証人不要）は送ってよい");
});
t("送らない: 形（空・こちらの通の後の番・最後の通がお客様でない・竹内さんの手打ちの文が無い）", () => {
  assert.equal(skipOf({ ...CLEAN, context: [] }).why, "empty");
  assert.equal(skipOf({ ...CLEAN, context: null }).why, "empty");
  assert.equal(skipOf({ ...CLEAN, afterOurs: true }).why, "after_ours");
  assert.equal(skipOf({ ...CLEAN, context: [msg("customer", "こんにちは"), msg("staff", "こんにちは")] }).why, "no_customer_last");
  assert.equal(skipOf({ ...CLEAN, staffText: "【AIX】物件のご案内" }).why, "no_staff_text");
  assert.equal(skipOf({ ...CLEAN, staffText: null }).why, "no_staff_text");
});
t("送らない番の1行: 数と種類だけ（語・本文は出さない）・0件の時も1行", () => {
  const acc = { why: {} as Partial<Record<PlainSkipWhy, number>>, kinds: {} as Record<string, number> };
  plainSkipCount(acc, { why: "screening", kind: "借金・滞納・信用" });
  plainSkipCount(acc, { why: "screening", kind: "借金・滞納・信用" });
  plainSkipCount(acc, { why: "screening", kind: "他人の名義" });
  plainSkipCount(acc, { why: "application", kind: "メールアドレス" });
  plainSkipCount(acc, { why: "after_ours", kind: null });
  const line = plainSkipLine(acc.why, acc.kinds);
  assert.equal(line, "送らない番 5: こちらの通の後の番 1・申込の書類・個人の値の名残 1（種類 メールアドレス 1）・審査の事情 3（種類 借金・滞納・信用 2・他人の名義 1）");
  assert.ok(!/自己破産|名義で|@/.test(line));
  assert.equal(plainSkipLine({}, {}), "送らない番 0（網・申込の書類・形のどれにも当たらない）");
});

// ─── 2. 送り先の守り ─────────────────────────────────────────────────────
const ENV = { LLM_TEST_MODE: "deepseek-all", DEEPSEEK_API_KEY: "ds-test", OPENAI_API_KEY: "oa-test", LLM_ALT_ROUTES: `${PLAIN_REPLY_ACTION}=openai` } as Record<string, string | undefined>;
t("送り先の守り: LLM_ALT_ROUTES が無いと、この名札は deepseek-all で DeepSeek に回る（本物の包みの読み）＝守りが断る", () => {
  const noRoute = { ...ENV, LLM_ALT_ROUTES: undefined };
  const cfg = readAltConfig(noRoute);
  assert.ok(cfg && shouldRouteAlt(cfg, PLAIN_REPLY_ACTION), "包みは回す");
  assert.equal(cfg ? targetConfigFor(cfg, PLAIN_REPLY_ACTION).provider : null, "deepseek", "守りが無ければ DeepSeek に行く");
  const c = plainRouteCheck(noRoute);
  assert.equal(c.ok, false);
  assert.ok(c.why.some((w) => w.includes("LLM_ALT_ROUTES")) && c.why.some((w) => w.includes("OpenAI でない（deepseek）")));
});
t("送り先の守り: 名札を OpenAI に振り分け・モデルは frs の書き手と同じ（gpt-6.2-sol）なら通す", () => {
  const c = plainRouteCheck(ENV);
  assert.deepEqual(c, { ok: true, why: [], model: "gpt-6.2-sol" });
  const cfg = readAltConfig(ENV);
  assert.equal(cfg ? targetConfigFor(cfg, PLAIN_REPLY_ACTION).provider : null, "openai");
  assert.equal(plainRouteCheck({ ...ENV, OPENAI_MODEL: "gpt-6-luna", EXAM_WRITER_MODEL: "gpt-6-luna" }).ok, true, "frs の書き手も同じモデルなら通す");
});
t("送り先の守り: DeepSeek に振り分け・OpenAI の鍵なし・モデルが frs と違う・Claude の印・テストの印なし は断る", () => {
  const bad: Array<[string, Record<string, string | undefined>, string]> = [
    ["DeepSeek に振り分け", { ...ENV, LLM_ALT_ROUTES: `${PLAIN_REPLY_ACTION}=deepseek` }, "OpenAI でない"],
    ["OpenAI の鍵なし", { ...ENV, OPENAI_API_KEY: undefined }, "LLM_ALT_ROUTES"],
    ["モデルが frs の書き手と違う", { ...ENV, OPENAI_MODEL: "gpt-6-luna" }, "frs の書き手と違う"],
    ["Claude の印（ALLOW）", { ...ENV, LLM_TEST_ALLOW_CLAUDE: PLAIN_REPLY_ACTION }, "LLM_TEST_ALLOW_CLAUDE"],
    ["最後の Claude", { ...ENV, LLM_TEST_FINAL_CLAUDE: "1" }, "LLM_TEST_FINAL_CLAUDE"],
    ["テストの印なし", { ...ENV, LLM_TEST_MODE: undefined }, "deepseek-all でない"],
  ];
  for (const [name, env, want] of bad) {
    const c = plainRouteCheck(env);
    assert.equal(c.ok, false, `${name}: 断るはず`);
    assert.ok(c.why.some((w) => w.includes(want)), `${name}: 訳に「${want}」（${c.why.join("／")}）`);
  }
});
t("答えのモデルの確かめ: 守りで決めた OpenAI のモデルと同じ時だけ", () => {
  assert.equal(plainModelOk("gpt-6.2-sol", "gpt-6.2-sol"), true);
  for (const [got, want] of [["deepseek-v4-pro", "gpt-6.2-sol"], ["claude-haiku-4-5", "gpt-6.2-sol"], [null, "gpt-6.2-sol"], ["gpt-6.2-sol", null], ["gpt-6-luna", "gpt-6.2-sol"], [42, "gpt-6.2-sol"]] as Array<[unknown, string | null]>) {
    assert.equal(plainModelOk(got, want), false, `${String(got)}→${String(want)}`);
  }
});

// ─── 3. 費用 ─────────────────────────────────────────────────────────────
t("上限: $1 から下げるだけ（上げられない・読めない値は $1）・--max-usd と EXAM_MAX_USD の小さい方", () => {
  assert.equal(PLAIN_REPLY_MAX_USD, 1);
  assert.equal(plainCapOf(), 1);
  assert.equal(plainCapOf("0.5"), 0.5);
  assert.equal(plainCapOf("5"), 1);
  assert.equal(plainCapOf("abc", "-1", "0", null, undefined, ""), 1);
  assert.equal(plainCapOf("0.8", "0.3"), 0.3);
});
t("1回の額: 値段の表（gpt-6.2-sol 入力 $2・控え $0.1・出力 $10／100万）・高めの見込み＝字数×1.5＋出力の上限いっぱい", () => {
  assert.ok(Math.abs(plainUsdOf("gpt-6.2-sol", { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 200 }) - 0.00702) < 1e-9);
  assert.equal(plainUsdOf("gpt-6.2-sol", null), 0);
  assert.ok(Math.abs(plainReserveUsd("gpt-6.2-sol", 1000) - 0.018) < 1e-9);
  assert.equal(plainBudgetStop(0.99, 0.018, 1), true);
  assert.equal(plainBudgetStop(0.5, 0.018, 1), false);
  assert.equal(plainBudgetStop(Number.NaN, 0.01, 1), true, "数えが壊れたら止める");
});
t("上限の守り: 本当の額が高めの見込みを越えない限り、止めるまでの合計は上限を越えない（作り物の額で 200 回）", () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 200; k++) {
    const cap = 0.05 + rnd() * 0.95;
    let spent = 0;
    for (;;) {
      const chars = Math.floor(200 + rnd() * 4000);
      const reserve = plainReserveUsd("gpt-6.2-sol", chars);
      if (plainBudgetStop(spent, reserve, cap)) break;
      spent += reserve * rnd();
    }
    assert.ok(spent <= cap + 1e-12, `合計 ${spent} が上限 ${cap} を越えた`);
  }
});

// ─── 4. 番の選び ─────────────────────────────────────────────────────────
const N = "2099-01-01";
const at = (i: number) => `2099-01-0${1 + (i % 5)}T0${i % 10}:00:00.000Z`;
const item = (i: number, route: "reply" | "aix" = "reply") => ({ id: `fr-990101-${String(i).padStart(3, "0")}`, key: `c${i}|${at(i)}`, conv: `c${i}`, at: at(i), custAt: at(i), scene: `場面${i % 2}`, group: "fit" as const, why: "new" as const, gold: { ...GOLD, route }, draft: route === "reply" });
const runOf = (label: string, items: ReturnType<typeof item>[], o: Partial<SolveRun> = {}): SolveRun => ({ v: "x", night: N, ref: "r", label, problemsFile: `C:/x/problems-${N}.json`, at: at(0), picks: items.length, sample: null, items: items as SolveRun["items"], skipped: {}, provider: "openai", part: null, ...o });
const row = (i: number, o: Partial<SolveRow> = {}): SolveRow => ({ v: "x", key: `c${i}|${at(i)}`, conv: `c${i}`, night: N, at: at(i), ref: "r", scene: `場面${i % 2}`, gold: GOLD, brain: { codes: ["返信"], label: "返信", twoChoice: false }, text: "same", err: null, provider: "openai", matMiss: 0, blocked: [], ...o });
t("番の選び: 返信の番・同じ晩の OpenAI の行・誤り／文の止めた名札／判定なしは外す・同じ鍵は前の表だけ・同じ晩の行は後ろ", () => {
  const runs = [
    runOf(`frs-oa-${N}`, [item(1), item(2, "aix"), item(3), item(4), item(5), item(6), item(7), item(8)]),
    runOf(`frs-oa-${N}-pair`, [item(1), item(9)], { part: "pair" }),
    runOf(`frs-${N}`, [item(10)], { provider: "deepseek" }),
  ];
  const rows = [
    row(1, { text: "different" }), row(1, { text: "same" }), row(1, { provider: "deepseek", text: "partial" }), row(1, { night: "2098-12-31", text: "partial" }),
    row(4, { err: "誤り" }), row(5, { blocked: ["reply_generate"] }), row(6, { blocked: ["aix_property"], text: "partial" }), row(7, { text: null }), row(8, { text: "no_draft", matMiss: 2 }),
    row(9, { text: "same_meaning" }), row(10, { provider: "deepseek" }),
  ];
  const { cands, skipped } = plainCandidatesOf(runs, rows, N);
  assert.deepEqual(cands.map((c) => [c.id, c.ai, c.matMiss, c.label]), [
    ["fr-990101-001", "same", 0, `frs-oa-${N}`], ["fr-990101-006", "partial", 0, `frs-oa-${N}`], ["fr-990101-008", "no_draft", 2, `frs-oa-${N}`], ["fr-990101-009", "same_meaning", 0, `frs-oa-${N}-pair`],
  ]);
  assert.deepEqual(skipped, { otherRun: 1, dupKey: 1, notReply: 1, noRow: 1, err: 1, textBlocked: 1, noText: 1 });
  assert.equal(cands[0].problemsFile, `problems-${N}.json`, "問題の表は名だけ（置き場の外を読まない）");
  const picks = plainPickOf(cands, 3);
  assert.deepEqual(picks.map((c) => c.id), ["fr-990101-001", "fr-990101-006", "fr-990101-009"], "材料の欠けなしが先・その中は鍵の順");
  assert.equal(plainPickOf(cands, 0).length, 4, "読めない数は既定");
  assert.equal(asSolveText("xyz"), null);
});

// ─── 5. 判定 ─────────────────────────────────────────────────────────────
t("判定: 見張りと同じ judgeTurn（同じ文は same・言い換えは same_meaning・AIX の番・空・手打ちの文なしは測れない）", () => {
  assert.equal(plainVerdictOf(GOLD, STAFF, STAFF), "same");
  assert.equal(plainVerdictOf(GOLD, "お問い合わせありがとうございます。こちらのお部屋は駐車場が1台分ございます。内見のご案内もできます。", STAFF), "same_meaning");
  const other = plainVerdictOf(GOLD, "明日はお休みをいただいております。", STAFF);
  assert.ok(other === "partial" || other === "different", `外れ（${String(other)}）`);
  assert.equal(plainVerdictOf({ ...GOLD, route: "aix" }, STAFF, STAFF), null);
  assert.equal(plainVerdictOf(GOLD, "", STAFF), null);
  assert.equal(plainVerdictOf(GOLD, STAFF, "【AIX】物件のご案内"), null);
});

// ─── 6. 数える ───────────────────────────────────────────────────────────
const res = (i: number, ai: string | null, plain: string | null, o: Partial<PlainResultRow> = {}): PlainResultRow => ({ v: "prc-v1", key: `k${i}`, id: `fr-990101-${String(i).padStart(3, "0")}`, label: "frs-oa-x", night: N, at: at(i), scene: i % 2 ? "場面甲" : "場面乙", matMiss: 0, ai: asSolveText(ai), plain: asSolveText(plain), err: null, usd: 0.01, model: "gpt-6.2-sol", chars: 100, ...o });
const ROWS: PlainResultRow[] = [
  res(1, "same", "same"), res(2, "same_meaning", "same"), res(3, "same", "same_meaning"),
  res(4, "same", "partial"), res(5, "same_meaning", "different"),
  res(6, "partial", "same"),
  res(7, "partial", "partial"), res(8, "different", "partial"), res(9, "no_draft", "different"), res(10, "partial", "different"),
  res(11, "same", "same", { matMiss: 2 }), res(12, "partial", "same", { matMiss: 1 }),
  res(13, "same", null, { err: "status 500", usd: 0 }),
  res(14, "same", "partial"), res(14, "same", "same"),
  res(15, "same", "xyz"),
];
t("数える: 2×2（材料の欠けなし）・McNemar・欠けありは参考で分ける・誤り・崩れた札は数えない・同じ鍵は後ろ", () => {
  const s = plainScoreOf(ROWS);
  assert.equal(s.rows, 15, "鍵ごとに1行");
  assert.equal(s.errs, 1);
  assert.deepEqual([s.plain.n, s.plain.hit, s.plain.partial, s.plain.different], [13, 7, 3, 3]);
  assert.ok(s.plain.lo < 7 / 13 && 7 / 13 < s.plain.hi);
  assert.deepEqual({ ...s.pair, p: undefined }, { n: 11, both: 4, aiOnly: 2, plainOnly: 1, neither: 4, p: undefined });
  assert.equal(s.pair.p, mcnemarExact(2, 1));
  assert.deepEqual({ ...s.pairMiss, p: undefined }, { n: 2, both: 1, aiOnly: 0, plainOnly: 1, neither: 0, p: undefined });
  const kou = s.scenes.find((c) => c.scene === "場面甲"), otsu = s.scenes.find((c) => c.scene === "場面乙");
  assert.ok(kou && otsu);
  assert.equal(kou!.n + otsu!.n, s.plain.n);
  assert.equal(kou!.pairN + otsu!.pairN, s.pair.n);
  assert.equal(kou!.both + otsu!.both, s.pair.both);
});
t("報告の行: 90% の物差しが見ていない物を4行（数だけ）・内訳の点が足し引きで合う・少ない時は傾きを読まない", () => {
  const L = plainScoreLines(plainScoreOf(ROWS));
  const all = L.join("\n");
  assert.ok(all.includes("竹内さんとの一致 7/13（53.8%"), all);
  assert.ok(all.includes("AI 54.5% 対 当たり前 45.5%・両方一致 4・AI だけ 2・当たり前だけ 1・両方外れ 4"), all);
  assert.ok(all.includes("① AI の一致 6番のうち 4番（66.7%）は当たり前の返信でも一致"), all);
  assert.ok(all.includes("② 当たり前の返信が外れる 6番に限ると AI の一致は 33.3%（全体は 54.5%）"), all);
  assert.ok(all.includes("③ 当たり前が一致して AI が外れた 1番"), all);
  assert.ok(all.includes("④ 一致の数の分け方: 当たり前でも取れる分 36.4点＋AI の上乗せ 18.2点＝AI の一致 54.5%・当たり前の一致から AI が落とした分 9.1点（差し引きの上乗せ 9.1点）"), all);
  assert.ok(all.includes("参考（材料の欠けあり 2番"), all);
  assert.ok(all.includes("場面ごと"), all);
  const few = plainScoreLines(plainScoreOf(ROWS.slice(0, 3))).join("\n");
  assert.ok(few.includes("10番未満＝傾きは読まない"));
  assert.ok(plainScoreLines(plainScoreOf([])).join("\n").includes("一致 0/0（—"), "0件でも落ちない");
});

// ─── 7. 元を読む点検 ─────────────────────────────────────────────────────
type Contract = { ok: boolean; why: string[] };
function fnBody(src: string, head: string, next: RegExp): string {
  const i = src.indexOf(head);
  if (i < 0) return "";
  const rest = src.slice(i + head.length);
  const m = rest.match(next);
  return head + (m && m.index !== undefined ? rest.slice(0, m.index) : rest);
}
/** 送る文の門の順（形 → 伏せる前の名残 → 伏せ直す → 伏せた後の名残 → 文 → 網 → 送ってよい） */
function promptContract(src0: string): Contract {
  const src = src0.replace(/\r\n/g, "\n");
  const why: string[] = [];
  const body = fnBody(src, "export function plainPromptOf(", /\n\/\*\* 送らなかった番の1行/);
  if (!body) return { ok: false, why: ["plainPromptOf が無い"] };
  const marks: Array<[string, string]> = [
    ["最後の通がお客様", "if (ctx[ctx.length - 1].s !== \"customer\") return"],
    ["竹内さんの手打ちの文", "if (!solveStaffTextsOf(p.staffText).length) return"],
    ["伏せる前の名残", "const raw = cutBeforeApplicationMaterial(ctx.map((m) => ({ text: m.t })));\n  if (raw.cutAt !== null) return"],
    ["伏せ直す", "t: maskExamText(m.t, null)"],
    ["伏せた後の名残", "const masked = cutBeforeApplicationMaterial(msgs.map((m) => ({ text: m.t })));\n  if (masked.cutAt !== null) return"],
    ["伏せた文で作る", "const user = plainUserTextOf(msgs);"],
    ["審査の事情の網", "const sens = screeningSensitiveSignal(stripScreeningStaticTexts(user))"],
    ["網に当たれば送らない", "if (sens) return { ok: false, why: \"screening\""],
    ["送ってよい", "return { ok: true, system: PLAIN_REPLY_SYSTEM, user,"],
  ];
  let last = -1;
  for (const [name, m] of marks) {
    const i = body.indexOf(m);
    if (i < 0) { why.push(`${name} が無い`); continue; }
    if (i < last) why.push(`${name} の順が違う`);
    last = Math.max(last, i);
  }
  if ((body.match(/return \{ ok: true/g) ?? []).length !== 1) why.push("送ってよいの出口が1つでない");
  return { ok: why.length === 0, why };
}
/** --run の守りの順（入口 → YUMA → 送り先の守り（断れば戻る）→ 番ごとに 門 → 上限 → fetch → 答えのモデル）・fetch はこの1か所・finally で終わり */
function runContract(src0: string): Contract {
  const src = src0.replace(/\r\n/g, "\n");
  const why: string[] = [];
  const body = fnBody(src, "async function run(", /\nfunction score\(/);
  if (!body) return { ok: false, why: ["run が無い"] };
  const marks: Array<[string, string]> = [
    ["入口（setupLlmTest）", "const h = await setupLlmTest(\"plain-reply-control\");"],
    ["YUMA の確かめ", "h.assertYuma(YUMA_CONVERSATION_ID,"],
    ["送り先の守り", "const route = plainRouteCheck(process.env);"],
    ["守りが断れば1回も呼ばない", "if (!route.ok || !route.model) { console.log(`⛔ 送り先の守り: 1回も呼ばない（${route.why.join(\"／\")}）`); process.exitCode = 3; return; }"],
    ["上限の読み", "const cap = plainCapOf(arg(\"max-usd\"), process.env.EXAM_MAX_USD);"],
    ["送る文の門", "const pr = plainPromptOf(p);\n      if (!pr.ok) { plainSkipCount(acc, pr); continue; }"],
    ["上限の前で止める", "if (plainBudgetStop(spent, reserve, cap)) {"],
    ["呼ぶ", "const res = await fetch(\"https://api.anthropic.com/v1/messages\", {"],
    ["YUMA の印と名札", "...sumoraLlmMarks(PLAIN_REPLY_ACTION, YUMA_CONVERSATION_ID) },"],
    ["伏せた文だけ送る", "system: pr.system, messages: [{ role: \"user\", content: pr.user }] }),"],
    ["答えのモデルの確かめ", "else if (!plainModelOk(gotModel, model)) err ="],
    ["違うモデルなら回を止める", "if (gotModel && !plainModelOk(gotModel, model)) { stopped ="],
    ["終わり（finally）", "} finally {\n    await h.finish();\n  }"],
  ];
  let last = -1;
  for (const [name, m] of marks) {
    const i = body.indexOf(m);
    if (i < 0) { why.push(`${name} が無い`); continue; }
    if (i < last) why.push(`${name} の順が違う`);
    last = Math.max(last, i);
  }
  const all = (src.match(/\bfetch\(/g) ?? []).length, inBody = (body.match(/\bfetch\(/g) ?? []).length;
  if (all !== 1 || inBody !== 1) why.push(`fetch が run の中の1か所でない（台本 ${all}・run ${inBody}）`);
  if (/api\.deepseek\.com|DEEPSEEK_API_KEY/.test(src)) why.push("DeepSeek を名指ししている");
  if (/p\.context|staffText\b[^)]*content/.test(fnBody(body, "const res = await fetch(", /\n\s+const d = /))) why.push("送る本文に問題の生の欄を入れている");
  return { ok: why.length === 0, why };
}
const LIB = readFileSync(join(ROOT, "scripts", "lib", "plain-reply-control.ts"), "utf8");
const CLI = readFileSync(join(ROOT, "scripts", "plain-reply-control.ts"), "utf8");
t("元を読む: 送る文の門の順（形 → 名残 → 伏せ直す → 名残 → 網 → 送ってよい）", () => { const c = promptContract(LIB); assert.ok(c.ok, c.why.join("／")); });
t("元を読む: --run の守りの順（入口 → YUMA → 送り先の守り → 門 → 上限 → fetch → 答えのモデル → finally）・fetch は1か所・DeepSeek を名指ししない", () => { const c = runContract(CLI); assert.ok(c.ok, c.why.join("／")); });

// ─── 8. 変異（点検が効いているか） ─────────────────────────────────────────
t("変異: 送る文の門を1つ外す・伏せ直しを外す・伏せる前の文で作る・網の後で出す と点検が落ちる", () => {
  const src = LIB.replace(/\r\n/g, "\n");
  const mutants: Array<[string, string]> = [
    ["網を消す", src.replace("  if (sens) return { ok: false, why: \"screening\", kind: sens.category };\n", "")],
    ["網の当て先を消す", src.replace("const sens = screeningSensitiveSignal(stripScreeningStaticTexts(user)) ?? ", "const sens = ")],
    ["伏せる前の名残を消す", src.replace("  if (raw.cutAt !== null) return { ok: false, why: \"application\", kind: raw.reason };\n", "")],
    ["伏せ直しを外す", src.replace("t: maskExamText(m.t, null)", "t: m.t")],
    ["伏せた後の名残を消す", src.replace("  if (masked.cutAt !== null) return { ok: false, why: \"application\", kind: masked.reason };\n", "")],
    ["伏せる前の文で作る", src.replace("const user = plainUserTextOf(msgs);", "const user = plainUserTextOf(ctx);")],
    ["竹内さんの文の門を消す", src.replace("  if (!solveStaffTextsOf(p.staffText).length) return { ok: false, why: \"no_staff_text\", kind: null };\n", "")],
    ["網より前に出口を足す", src.replace("  const user = plainUserTextOf(msgs);\n", "  const user = plainUserTextOf(msgs);\n  if (user.length > 1e9) return { ok: true, system: PLAIN_REPLY_SYSTEM, user, chars: 0 };\n")],
  ];
  for (const [name, m] of mutants) {
    assert.notEqual(m, src, `${name}: 変異が当たっていない（元の形が変わった）`);
    assert.equal(promptContract(m).ok, false, `${name}: 点検が落ちない`);
  }
});
t("変異: 送り先の守りを外す・断っても進む・上限を外す・答えのモデルを見ない・生の問題を送る・fetch を足す・YUMA の印を外す・finally を外す と点検が落ちる", () => {
  const src = CLI.replace(/\r\n/g, "\n");
  const REFUSE = "    if (!route.ok || !route.model) { console.log(`⛔ 送り先の守り: 1回も呼ばない（${route.why.join(\"／\")}）`); process.exitCode = 3; return; }\n";
  assert.ok(src.includes(REFUSE));
  const mutants: Array<[string, string]> = [
    ["送り先の守りを消す", src.replace("    const route = plainRouteCheck(process.env);\n", "    const route = { ok: true, why: [] as string[], model: \"gpt-6.2-sol\" as string | null };\n")],
    ["断っても進む", src.replace(REFUSE, "    if (!route.ok || !route.model) console.log(\"⚠\");\n")],
    ["上限を外す", src.replace("      if (plainBudgetStop(spent, reserve, cap)) {", "      if (false && plainBudgetStop(spent, reserve, cap)) {")],
    ["答えのモデルを見ない", src.replace("        else if (!plainModelOk(gotModel, model)) err = `答えのモデルが守りと違う（${gotModel ?? \"不明\"}）`;\n", "")],
    ["生の問題を送る", src.replace("system: pr.system, messages: [{ role: \"user\", content: pr.user }] }),", "system: pr.system, messages: [{ role: \"user\", content: JSON.stringify(p.context) }] }),")],
    ["送る文の門を消す", src.replace("      if (!pr.ok) { plainSkipCount(acc, pr); continue; }\n", "      if (!pr.ok) continue;\n")],
    ["fetch を足す", src.replace("function score(root: string, night: string): void {", "async function other() { return fetch(\"https://api.deepseek.com/x\"); }\nfunction score(root: string, night: string): void {")],
    ["YUMA の印を外す", src.replace("...sumoraLlmMarks(PLAIN_REPLY_ACTION, YUMA_CONVERSATION_ID) },", "...sumoraLlmMarks(PLAIN_REPLY_ACTION) },")],
    ["finally を外す", src.replace("  } finally {\n    await h.finish();\n  }", "  } catch { /* */ }\n  await h.finish();")],
    ["入口より前に呼ぶ", src.replace("  const h = await setupLlmTest(\"plain-reply-control\");\n", "  await fetch(\"https://api.anthropic.com/v1/messages\");\n  const h = await setupLlmTest(\"plain-reply-control\");\n")],
  ];
  for (const [name, m] of mutants) {
    assert.notEqual(m, src, `${name}: 変異が当たっていない（元の形が変わった）`);
    assert.equal(runContract(m).ok, false, `${name}: 点検が落ちない`);
  }
});

// ─── 9. 台本の端から端（作り物の置き場・LLM 0・DB 0） ────────────────────────────
t("台本: --plan --write は送らない番を数と種類だけ・番の表と出力に本文が出ない／--score は数だけ／テストの印が無い --run は1回も呼ばずに止まる", () => {
  const dir = mkdtempSync(join(tmpdir(), "prc-"));
  try {
    const sd = join(dir, "full-record-solve-openai");
    mkdirSync(sd, { recursive: true });
    const items = [1, 2, 3, 4, 5].map((i) => item(i));
    writeFileSync(join(sd, `run-${N}.json`), JSON.stringify(runOf(`frs-oa-${N}`, items, { problemsFile: join(sd, `problems-${N}.json`) })));
    const probs = [
      { ...CLEAN, id: items[0].id },
      { ...CLEAN, id: items[1].id, context: [msg("staff", "ご連絡ありがとうございます"), msg("customer", "本文の目印か実は以前に自己破産をしていて")] },
      { ...CLEAN, id: items[2].id, context: [msg("staff", "本文の目印き申込者様記入欄を送ります"), msg("customer", "わかりました")] },
      { ...CLEAN, id: items[3].id },
      { ...CLEAN, id: items[4].id, afterOurs: true },
    ];
    writeFileSync(join(sd, `problems-${N}.json`), JSON.stringify(probs));
    writeFileSync(join(sd, "solves.jsonl"), [row(1), row(2), row(3), row(4, { matMiss: 1, text: "partial" }), row(5)].map((r) => JSON.stringify(r)).join("\n") + "\n");
    const C = join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx", "69f9afb961c37556", "node_modules", "tsx", "dist", "cli.mjs");
    const tsx = existsSync(C) ? [C] : [join(ROOT, "node_modules", "tsx", "dist", "cli.mjs")];
    const env = { ...process.env, EXAM_CACHE_DIR: dir, CHANGED_TESTS_RECORD: "off", LLM_TEST_MODE: "", LLM_ALT_ROUTES: "" };
    const runCli = (...a: string[]) => spawnSync(process.execPath, [...tsx, "--tsconfig", join(ROOT, "tsconfig.json"), join(ROOT, "scripts", "plain-reply-control.ts"), ...a], { cwd: ROOT, env, encoding: "utf8", timeout: 90_000 });
    const p = runCli("--plan", `--night=${N}`, "--write");
    const out = `${p.stdout}\n${p.stderr}`;
    assert.equal(p.status, 0, out);
    assert.ok(out.includes("候補 5"), out);
    assert.ok(out.includes("送らない番 3: こちらの通の後の番 1・申込の書類・個人の値の名残 1（種類 申込フォームの欄 1）・審査の事情 1（種類 借金・滞納・信用 1）"), out);
    assert.ok(out.includes("選んだ 2（材料の欠けなし＝AI と比べる 1・欠けあり＝参考 1）"), out);
    assert.ok(out.includes("--label=prc-2099-01-01") && out.includes(`LLM_ALT_ROUTES=${PLAIN_REPLY_ACTION}=openai`) && out.includes("--cap-usd=1"), out);
    const planText = readFileSync(join(dir, "plain-reply-control", `plan-${N}.json`), "utf8");
    for (const w of ["目印", "駐車場", "自己破産", "申込者様記入欄", "YUMA", "佐藤"]) {
      assert.ok(!planText.includes(w), `番の表に本文（${w}）が無い`);
      assert.ok(!out.includes(w), `出力に本文（${w}）が無い`);
    }
    const plan = JSON.parse(planText) as { picks: Array<{ id: string }>; model: string };
    assert.deepEqual(plan.picks.map((x) => x.id), [items[0].id, items[3].id]);
    assert.equal(plan.model, "gpt-6.2-sol");
    // --run はテストの印が無いので入口で止まる（1回も呼ばない・判定の行を書かない）
    const r = runCli("--run", `--night=${N}`);
    assert.notEqual(r.status, 0, "テストの印なしで進まない");
    assert.ok(!existsSync(join(dir, "plain-reply-control", `results-${N}.jsonl`)), "判定の行を書いていない");
    // --score（作り物の判定の行）
    writeFileSync(join(dir, "plain-reply-control", `results-${N}.jsonl`), [res(1, "same", "same", { key: items[0].key }), res(4, "partial", "partial", { key: items[3].key, matMiss: 1 })].map((x) => JSON.stringify(x)).join("\n") + "\n");
    const s = runCli("--score", `--night=${N}`);
    const sOut = `${s.stdout}\n${s.stderr}`;
    assert.equal(s.status, 0, sOut);
    assert.ok(sOut.includes("竹内さんとの一致 1/2（50%"), sOut);
    assert.ok(sOut.includes("材料の欠けなし 1番") && sOut.includes("参考（材料の欠けあり 1番"), sOut);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`plain-reply-control: PASS（${n}）`);
