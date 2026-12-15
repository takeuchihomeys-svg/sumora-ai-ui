// app/lib/__tests__/llm-test-mode.test.ts
// 2026-09-26 竹内「この形でおこなう」: テスト用の LLM の切り替え（LLM_TEST_MODE=deepseek-all）は
//   ローカル（開発サーバ・scripts）でだけ効き、本番（Vercel・NODE_ENV=production）では絶対に動かない。
// 実行: npx tsx app/lib/__tests__/llm-test-mode.test.ts（全 PASS で exit 0）
import { readFileSync } from "node:fs";
import { screeningSensitiveSignal } from "../screening-sensitive"; // 2026-12-15 作業員W4
import { stripScreeningStaticTexts } from "../screening-static-texts";
import { buildPhaseProhibitionNote } from "../line-reply-prompts";
import {
  isTestModeAllowed, readTestMode, testModeBlockedReason, isBrainCall, isTestModeTarget, usageEnvLabel,
  TEST_MODE_BRAIN_SYSTEM_MARKERS, examIntakeToOpenAI,
} from "../llm-test-mode";
import { buildRuleCheckPrompt, ISSUE_SCHEMA } from "../final-check";
import { systemFullKey, parseAnthropicRequest } from "../llm-usage-recorder";
import { readAltConfig, batchAltDefaultActions, shouldRouteAlt, routedByTestMode, resolveRouteName, willRouteAlt, toOpenAIBody, jsonSchemaInstruction, stripWholeCodeFence } from "../llm-alt-provider";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}

const LOCAL = { NODE_ENV: "development", LLM_TEST_MODE: "deepseek-all", DEEPSEEK_API_KEY: "k" };

console.log("── ★ 本番（Vercel・NODE_ENV=production）では絶対に効かない（鍵2）");
{
  t("VERCEL=1 → false", isTestModeAllowed({ ...LOCAL, VERCEL: "1" }) === false);
  t("VERCEL_ENV=production → false", isTestModeAllowed({ ...LOCAL, VERCEL_ENV: "production" }) === false);
  t("VERCEL_ENV=preview → false", isTestModeAllowed({ ...LOCAL, VERCEL_ENV: "preview" }) === false);
  t("VERCEL_ENV=development（vercel dev）→ false", isTestModeAllowed({ ...LOCAL, VERCEL_ENV: "development" }) === false);
  t("VERCEL_URL がある → false", isTestModeAllowed({ ...LOCAL, VERCEL_URL: "x.vercel.app" }) === false);
  t("NODE_ENV=production（next start）→ false", isTestModeAllowed({ ...LOCAL, NODE_ENV: "production" }) === false);
  t("NODE_ENV=Production（大文字）→ false", isTestModeAllowed({ ...LOCAL, NODE_ENV: "Production" }) === false);
  t("AWS_LAMBDA_FUNCTION_NAME がある → false", isTestModeAllowed({ ...LOCAL, AWS_LAMBDA_FUNCTION_NAME: "f" }) === false);
  // 本番の Vercel に誤って LLM_TEST_MODE が入った形
  const prod = { LLM_TEST_MODE: "deepseek-all", VERCEL: "1", VERCEL_ENV: "production", NODE_ENV: "production", LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "reply_generate", DEEPSEEK_API_KEY: "k" };
  t("本番に誤って入っても readTestMode は null", readTestMode(prod) === null);
  t("本番の readAltConfig は testMode=null（今までの設定のまま）", readAltConfig(prod)?.testMode === null);
  // 11/12 統括役: 3b675547 から夜の一括の読み（BATCH_ALT_DEFAULT_ACTIONS）が既定で足される＝本番の actions は env の reply_generate＋その一覧（テストが古いまま落ちていた）
  t("本番の readAltConfig の actions は reply_generate＋夜の一括の既定だけ", JSON.stringify([...(readAltConfig(prod)?.actions ?? [])].sort()) === JSON.stringify(["reply_generate", ...batchAltDefaultActions(prod)].sort()));
  t("本番: 名札なしの判定（classify）は回さない", shouldRouteAlt(readAltConfig(prod), "classify") === false);
  t("本番: 最終チェックらしき呼び出しも回さない", shouldRouteAlt(readAltConfig(prod), resolveRouteName(null, "以下の各記述について、情報源に根拠があるかどうか")) === false);
  t("本番: LLM_TEST_MODE だけ（ALT なし）なら readAltConfig は null（何もしない）", readAltConfig({ LLM_TEST_MODE: "deepseek-all", VERCEL: "1", NODE_ENV: "production", DEEPSEEK_API_KEY: "k" }) === null);
  t("本番の env ラベルは production のまま", usageEnvLabel(prod) === "production");
  t("本番で入っていたら理由を1行出せる", (testModeBlockedReason(prod) ?? "").includes("無視"));
}

console.log("── ★ 鍵1: 明示しないと何もしない");
{
  t("未設定 → null", readTestMode({ NODE_ENV: "development" }) === null);
  t("off → null", readTestMode({ NODE_ENV: "development", LLM_TEST_MODE: "off" }) === null);
  t("書き間違い → null", readTestMode({ NODE_ENV: "development", LLM_TEST_MODE: "deepseek" }) === null);
  t("書き間違いは理由を出す", (testModeBlockedReason({ LLM_TEST_MODE: "deepseek" }) ?? "").includes("知らない値"));
  t("未設定なら理由も出さない", testModeBlockedReason({}) === null);
  t("開発サーバ（development）→ deepseek-all", readTestMode(LOCAL) === "deepseek-all");
  t("scripts（NODE_ENV 無し）→ deepseek-all", readTestMode({ LLM_TEST_MODE: "deepseek-all" }) === "deepseek-all");
  t("手元の env ラベルは local:deepseek-all", usageEnvLabel(LOCAL) === "local:deepseek-all");
  t("手元で切り替え無しは local のまま", usageEnvLabel({ NODE_ENV: "development" }) === "local");
}

console.log("── ★ 2026-10-01 からブレインも対象（竹内「ブレインの API もテストの時は DeepSeek・方向確定してからクロード」）");
{
  for (const name of ["brain_fresh", "brain_full", "brain-warm", "brain_fresh_claude", "brain", "brain_strategy", "brain_checkpoint"]) {
    t(`名札 ${name} はブレイン（見分けは残す）`, isBrainCall(name, null));
    t(`名札 ${name} も切り替えの対象（DeepSeek）`, isTestModeTarget("deepseek-all", name, null) === true);
  }
  t("最終チェック（名札なし・classify）は対象", isTestModeTarget("deepseek-all", "classify", "以下の各記述について、情報源に根拠があるかどうか") === true);
  t("返信本文（reply_generate）は対象", isTestModeTarget("deepseek-all", "reply_generate", "【指示の優先順位（競合時はこの順で解決すること）】ハードゲート") === true);
  t("切り替え無しなら何も対象にしない", isTestModeTarget(null, "classify", null) === false);
  // 実ファイルの文面と照合（プロンプトの冒頭を変えたらここで落ちる＝静かに対象に入らない）
  const brainCore = readFileSync("app/lib/brain-core.ts", "utf8");
  const checkpointHead = brainCore.match(/const CHECKPOINT_STATIC_SYSTEM = `([^\n]*)/)?.[1] ?? "";
  const strategyHead = brainCore.match(/const STRATEGY_SYSTEM = `([^\n]*)/)?.[1] ?? "";
  t("brain-core のセーブデータ作りの system 先頭がブレイン扱い", !!checkpointHead && isBrainCall("classify", checkpointHead), checkpointHead.slice(0, 40));
  t("brain-core の戦略の整理の system 先頭がブレイン扱い", !!strategyHead && isBrainCall(resolveRouteName(null, strategyHead), strategyHead), strategyHead.slice(0, 40));
  t("brain-core の名札 brain_fresh / brain_full が残っている", brainCore.includes('"brain_fresh" : "brain_full"'));
  t("見分けの語が3つ", TEST_MODE_BRAIN_SYSTEM_MARKERS.length === 3);
}

console.log("── ★ llm-alt-provider への組み込み");
{
  const cfg = readAltConfig({ ...LOCAL });
  t("LLM_ALT_* 無しでも切り替えだけで有効（DeepSeek 本家）", cfg?.provider === "deepseek" && cfg?.testMode === "deepseek-all");
  t("DeepSeek の鍵が無ければ null（何もしない）", readAltConfig({ NODE_ENV: "development", LLM_TEST_MODE: "deepseek-all" }) === null);
  t("名札なし（判定・最終チェック）を回す", shouldRouteAlt(cfg, "classify", "以下の各記述について") === true);
  t("AIX（property_send）も回す", shouldRouteAlt(cfg, "property_send") === true);
  t("brain_fresh も回す（10/01〜）", shouldRouteAlt(cfg, "brain_fresh") === true);
  t("brain_full も回す", shouldRouteAlt(cfg, "brain_full") === true);
  t("戦略の整理（brain_strategy）・セーブデータ（brain_checkpoint）・取り直し（brain_fresh_claude）も回す（10/01 に Claude へ漏れていた3つ）",
    shouldRouteAlt(cfg, "brain_strategy") && shouldRouteAlt(cfg, "brain_checkpoint") && shouldRouteAlt(cfg, "brain_fresh_claude"));
  t("ブレインの system（スモラAI）も回す", shouldRouteAlt(cfg, resolveRouteName(null, "あなたはスモラAI。与えられた会話履歴を読んで"), "あなたはスモラAI。与えられた会話履歴を読んで") === true);
  t("セーブデータ作り（名札なしの形）も回す", shouldRouteAlt(cfg, "classify", "あなたは不動産賃貸仲介のLINE会話の記録係です。") === true);
  t("切り替えだけが理由か（routedByTestMode）", routedByTestMode(cfg, "classify") === true);
  const both = readAltConfig({ ...LOCAL, LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "reply_generate,brain_fresh" });
  t("LLM_ALT_ACTIONS に brain_fresh を明示した時は今までどおり回す（影の比較用）", shouldRouteAlt(both, "brain_fresh") === true);
  const normal = readAltConfig({ NODE_ENV: "development", LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "reply_generate", DEEPSEEK_API_KEY: "k" });
  t("切り替え無しの手元は今までどおり（classify は回さない）", shouldRouteAlt(normal, "classify") === false && normal?.testMode === null);
  t("切り替え無しの手元は reply_generate だけ回す", shouldRouteAlt(normal, "reply_generate") === true);
  t("willRouteAlt: 切り替えありで名札なしはマスクする側（回る）", willRouteAlt(null, {}, { ...LOCAL }) === true);
  t("willRouteAlt: 申込以降は回さない（個人情報の歯止めは切り替えでも同じ）", willRouteAlt(null, { postApply: true }, { ...LOCAL }) === false);
  t("willRouteAlt: brain_fresh も回る（10/01〜・ブレインの取り直しも DeepSeek）", willRouteAlt("brain_fresh", {}, { ...LOCAL }) === true);
}

console.log("── ★ 構造化出力（final-check の json_schema）を JSON モードに移すのは切り替えの時だけ");
{
  const schema = { type: "object", properties: { issues: { type: "array" } } };
  const body = { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "check" }], output_config: { format: { type: "json_schema", schema } } };
  const prodBody = toOpenAIBody(body, "deepseek-v4-pro", { disableThinking: true });
  t("本番の形（フラグなし）は今までどおり response_format を付けない", prodBody !== null && !("response_format" in prodBody));
  t("本番の形は system も足さない", JSON.stringify(prodBody?.messages) === JSON.stringify([{ role: "user", content: "check" }]));
  const testBody = toOpenAIBody(body, "deepseek-v4-pro", { disableThinking: true, jsonSchemaToJsonMode: true });
  t("切り替えの形は response_format: json_object", JSON.stringify(testBody?.response_format) === JSON.stringify({ type: "json_object" }));
  const msgs = (testBody?.messages ?? []) as Array<{ role: string; content: string }>;
  t("切り替えの形はスキーマを system に書き足す（JSON の語を含む）", msgs[0]?.role === "system" && msgs[0].content.includes("JSON Schema") && msgs[0].content.includes("\"issues\""));
  t("output_config が無ければ何も足さない", !("response_format" in (toOpenAIBody({ ...body, output_config: undefined }, "m", { jsonSchemaToJsonMode: true }) ?? {})));
  t("jsonSchemaInstruction: json_schema 以外は null", jsonSchemaInstruction({ output_config: { format: { type: "text" } } }) === null);
  t("```json 囲みを外す", stripWholeCodeFence("```json\n{\"issues\":[]}\n```") === "{\"issues\":[]}");
  t("囲みが無ければそのまま", stripWholeCodeFence("{\"issues\":[]}") === "{\"issues\":[]}");
  t("文の途中のコードは触らない", stripWholeCodeFence("前置き\n```json\n{}\n```") === "前置き\n```json\n{}\n```");
  const fc = readFileSync("app/lib/final-check.ts", "utf8");
  t("final-check はまだ output_config の json_schema を使っている（使わなくなったらこの橋渡しを見直す）", /output_config: \{ format: \{ type: "json_schema"/.test(fc));
}

console.log("── ★ 前置きキャッシュ: 切り替えの形でも「固定の前置きが先頭・毎回変わる所が後ろ」のまま（DeepSeek は先頭一致）");
// 2026-09-26 実測（YUMA・env=local:deepseek-all）: 判定・最終チェックの命中は同じ場面の2回目 91%・3回目 99%、別の場面でも 87〜88%。
//   最初に見えた「9回で 10%」は、2回の生成の間に JSON モードのスキーマ指示（system の先頭に足す）を入れた＝先頭が変わった＋初回の冷え、だった。
//   ここでは、その並びが崩れない（スキーマ指示が毎回同じ・動的部より前・固定の前置きが一字一句同じ）ことを固定する
{
  const lcp = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  const flat = (p: Record<string, unknown> | null) => ((p?.messages ?? []) as Array<{ role: string; content: string }>).map((m) => `<${m.role}>${m.content}`).join("\n");
  const schema = { type: "object", properties: { issues: { type: "array" } } };
  const FIXED = "返信文を以下の観点で確認してください。".repeat(40);
  const mk = (dyn: string) => ({
    model: "claude-haiku-4-5", max_tokens: 100, thinking: { type: "disabled" as const },
    output_config: { format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: [{ type: "text", text: FIXED, cache_control: { type: "ephemeral" } }, { type: "text", text: dyn }] as Array<{ type: string; text: string }> }],
  });
  const a = toOpenAIBody(mk("[REPLY]\nかしこまりました😊！！\n[/REPLY]"), "deepseek-v4-pro", { disableThinking: true, jsonSchemaToJsonMode: true });
  const b = toOpenAIBody(mk("【現在時刻】9/26 19:44\n[REPLY]\nはい😊！！\n[/REPLY]"), "deepseek-v4-pro", { disableThinking: true, jsonSchemaToJsonMode: true });
  const fa = flat(a), fb = flat(b);
  const common = lcp(fa, fb);
  t("別の会話・別の下書きでも、固定の前置き（cache_control のブロック）全体が共通の先頭に入る", common >= fa.indexOf(FIXED) + FIXED.length, `common=${common}`);
  t("スキーマの指示は固定の前置きより前で、2回とも同じ（毎回変わる値を含まない）", fa.indexOf("JSON Schema") >= 0 && fa.indexOf("JSON Schema") < fa.indexOf(FIXED));
  // system を持つ呼び出し（verify 型: 固定の指示を system に・動的は user）: スキーマは system の末尾＝動的部より前
  const mkSys = (dyn: string) => ({ ...mk(dyn), system: [{ type: "text", text: FIXED, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: dyn }] });
  const sa = flat(toOpenAIBody(mkSys("情報源A"), "m", { jsonSchemaToJsonMode: true }));
  const sb = flat(toOpenAIBody(mkSys("情報源B・別の会話"), "m", { jsonSchemaToJsonMode: true }));
  t("system を持つ呼び出しは、固定の system＋スキーマの指示まで共通の先頭", lcp(sa, sb) >= sa.indexOf("<user>"), `common=${lcp(sa, sb)} user=${sa.indexOf("<user>")}`);
  // 実物（final-check の判定の1つ目）で: 下書きだけ違う2回の変換が、固定の前置きの終わりまで一致する
  const fcMod = { buildRuleCheckPrompt, ISSUE_SCHEMA };
  const ctx = { isAix: true } as Parameters<typeof buildRuleCheckPrompt>[1];
  const real = (d: string) => ({ model: "claude-haiku-4-5", max_tokens: 100, output_config: { format: { type: "json_schema", schema: fcMod.ISSUE_SCHEMA } }, messages: [{ role: "user", content: fcMod.buildRuleCheckPrompt(d, ctx) }] });
  const stableText = fcMod.buildRuleCheckPrompt("x", ctx)[0].text;
  const ra = flat(toOpenAIBody(real("かしこまりました😊！！"), "m", { jsonSchemaToJsonMode: true }));
  const rb = flat(toOpenAIBody(real("はい😊！！\n内覧のご都合如何でしょうか？"), "m", { jsonSchemaToJsonMode: true }));
  t("★ 実物（final-check の判定）: 固定の前置きの終わりまで一字一句同じ", lcp(ra, rb) >= ra.indexOf(stableText) + stableText.length, `common=${lcp(ra, rb)}`);
}

console.log("── 記録の sys_key_full は Anthropic 宛ての行と同じハッシュ（別クラウドに回した行に全文を入れない）");
{

  const system = [{ type: "text", text: "固定".repeat(500), cache_control: { type: "ephemeral" } }, { type: "text", text: "二つ目" }];
  const k = systemFullKey(system);
  t("ハッシュ（8桁）で、全文ではない", k !== null && /^[0-9a-f]{8}$/.test(k));
  t("Anthropic 宛ての行（parseAnthropicRequest）と同じ値", k === parseAnthropicRequest(JSON.stringify({ model: "m", system, messages: [] })).sys_key_full);
  t("system が無ければ null", systemFullKey(undefined) === null);
  const provider = readFileSync("app/lib/llm-alt-provider.ts", "utf8");
  t("llm-alt-provider は sysKeyFull に全文（sysHead）を渡さない", !/sysKeyFull: sysHead/.test(provider) && /systemFullKey\(body\.system\)/.test(provider));
}

// 2026-11-27 入口の読みだけ OpenAI（竹内さんの決め 11/25・11/27）: 試験（deepseek-all）・名札 conductor_intake・LLM_TEST_ALLOW_INTAKE_OPENAI=on の3つが揃った時だけ
{
  const on = { LLM_TEST_MODE: "deepseek-all", LLM_TEST_ALLOW_INTAKE_OPENAI: "on" };
  t("入口の読み: 3つ揃えば OpenAI", examIntakeToOpenAI(on, "conductor_intake") === true);
  t("入口の読み: 他の名札は今まで通り（止める）", examIntakeToOpenAI(on, "brain_full") === false && examIntakeToOpenAI(on, null) === false);
  t("入口の読み: スイッチが無ければ今まで通り", examIntakeToOpenAI({ LLM_TEST_MODE: "deepseek-all" }, "conductor_intake") === false);
  t("入口の読み: 試験でなければ何もしない", examIntakeToOpenAI({ LLM_TEST_ALLOW_INTAKE_OPENAI: "on" }, "conductor_intake") === false);
  t("入口の読み: 本番（Vercel）では必ず何もしない", examIntakeToOpenAI({ ...on, VERCEL: "1" }, "conductor_intake") === false && examIntakeToOpenAI({ ...on, NODE_ENV: "production" }, "conductor_intake") === false);
}

// 2026-12-15 作業員W4（統括役の頼み・w4-nup-on1）: deepseek-all の試験で reply_generate が審査の事情の網に当たり Claude の道（@langchain/anthropic）に入って止まった穴。
//   当たっていたのはこちらの決まった文（禁止ルールの「滞納歴」・パターンK1 の「夜職」・本質の帯の「［出所: …］」）。前（main）の回は指紋の戻しで
//   SCREENING_STATIC_TEXTS_EXTRA の =on が消えていた。→ 試験の中は既定で取り除く（本番は今まで通り）。お客様の本当の事情は試験の中でも当たる（DeepSeek に出さない）
{
  const saved = { mode: process.env.LLM_TEST_MODE, extra: process.env.SCREENING_STATIC_TEXTS_EXTRA };
  const prompt = [buildPhaseProhibitionNote("proposing"), buildPhaseProhibitionNote("viewing"),
    "→ 審査ハードル高い顧客（夜職・過去滞納歴・保証人なし）には STEP 2 と STEP 3 の間に「独立系保証会社でのご審査が可能です」を挟む",
    "- 1. 「パシフィックリゾン小阪202号室は築年数が古いですか？」→ 返信で答える：築年数を確認して伝える［出所: 資料の値・確認が要る］",
    "- 2. 「エクセルエルは？」→ 約束する（結果は後で AIX）：管理会社に募集状況を確認して報告する［出所: スタッフだけ（管理会社）・確認が要る］"].join("\n");
  delete process.env.SCREENING_STATIC_TEXTS_EXTRA;
  process.env.LLM_TEST_MODE = "deepseek-all";
  t("試験（deepseek-all）: 前の回（=on が消えた）でもこちらの決まった文では網に当たらない", screeningSensitiveSignal(stripScreeningStaticTexts(prompt)) === null, JSON.stringify(screeningSensitiveSignal(stripScreeningStaticTexts(prompt))));
  t("試験: お客様の本当の事情（12/15 の実物の文）は当たる＝DeepSeek に出さない", screeningSensitiveSignal(stripScreeningStaticTexts(`${prompt}\n[顧客 11/20 23:58] 滞納まだあるのでセーフティ以外やと大変かと思いますがよろしくお願いします`))?.category === "借金・滞納・信用");
  process.env.SCREENING_STATIC_TEXTS_EXTRA = "off";
  t("試験でも =off を名指しすれば今まで通り当たる", screeningSensitiveSignal(stripScreeningStaticTexts(prompt)) !== null);
  delete process.env.SCREENING_STATIC_TEXTS_EXTRA; delete process.env.LLM_TEST_MODE;
  t("本番（LLM_TEST_MODE なし）は今まで通り当たる＝呼び先は変わらない", screeningSensitiveSignal(stripScreeningStaticTexts(prompt)) !== null);
  if (saved.mode !== undefined) process.env.LLM_TEST_MODE = saved.mode; if (saved.extra !== undefined) process.env.SCREENING_STATIC_TEXTS_EXTRA = saved.extra;
}
console.log(`\n${pass} passed / ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
