// 2026-12-25 作業員W1（台帳 #1679・竹内さん 12/24「クロード超えそうならオープン AI でお願い」）: Claude の線を越えたら OpenAI の道がある係を全部 OpenAI に（純関数＋つなぎの形）
// 実行: npx tsx app/lib/__tests__/budget-over-line.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  overLineUsdOf, overLineRoleOf, overLineModelOf, overLinePick, overLineWarmSkip, openaiStopAtUsdFor, examOpenaiStopReason, OVER_LINE_SWITCH, OPENAI_STOP_GAP_DEFAULT,
} from "../budget-over-line";
import { shadowOpenaiStopAtUsd } from "../provider-shadow";
import { budgetSnapshotSeedOf, budgetKeyOf, examBudgetOf, examBudgetNow, writeBudgetSnapshot, resetBudgetCache } from "../llm-budget-route-server";
import { BUDGET_PII_WRITER_PROFILE, readBudgetConfig } from "../llm-budget-route";
import { profileByVersion } from "../provider-profile";

let n = 0;
const t = (name: string, cond: boolean) => { assert.ok(cond, name); n++; };

// ── 線 ──
t("線の既定は特典 $200×0.95＝$190", overLineUsdOf({}, 200) === 190);
t("CLAUDE_OVER_LINE_USD が先", overLineUsdOf({ CLAUDE_OVER_LINE_USD: "180", BRAIN_BUDGET_CLAUDE_LINE_USD: "170" }, 200) === 180);
t("無ければ BRAIN_BUDGET_CLAUDE_LINE_USD（ブレインの自動の線と同じ）", overLineUsdOf({ BRAIN_BUDGET_CLAUDE_LINE_USD: "170" }, 200) === 170);
t("読めない値は飛ばす", overLineUsdOf({ CLAUDE_OVER_LINE_USD: "abc", BRAIN_BUDGET_CLAUDE_LINE_USD: "-1" }, 300) === 285);

// ── 回す係 ──
const role = (n0: string, ctx = {}) => overLineRoleOf(n0, ctx);
t("本番のブレイン（brain_fresh・brain_full・brain_strategy・brain_checkpoint）", ["brain_fresh", "brain_full", "brain_strategy", "brain_checkpoint"].every((x) => role(x) === "brain"));
t("書き手（reply_generate・_flash）", role("reply_generate") === "writer" && role("reply_generate_flash") === "writer");
t("最終の点検の書き直し", role("final_check_revision") === "final_check_revision");
t("AIX の文（aix_template と各ボタン）", ["aix_template", "aix_brain", "viewing_invite", "estimate_sheet", "condition_hearing", "followup_check", "docs_request"].every((x) => role(x) === "aix_text"));
t("物件の読み", ["property_send", "property_recommendation", "property_check_result"].every((x) => role(x) === "property"));
t("予算の表の係も拾う（統括・最終の点検・学び・軽い係）", role("conductor_intake") === "conductor" && role("final_check_rule_check") === "final_check" && role("learn_template_candidates") === "learn" && role("reply_example_learn", { claudeModel: "claude-haiku-4-5" }) === "light");
t("画像・温め・OCR は回さない", ["webhook_image_vision", "property_image_read", "brain-warm", "reply_writer_warm", "aix_template_warm", "final_check_warm_revision", "keep-warm", "ocr_property"].every((x) => role(x) === null));
t("スタッフが画面で待つ係は回さない", ["resolve_area", "suggest_next_action", "recommend_templates", "extract_estimate"].every((x) => role(x) === null));
t("名前で Claude に固定した部品・DeepSeek で直に読む物は回さない", role("brain_fresh_claude") === null && role("property_rank", { noClaudeFallback: true }) === null);
t("表に無い名札は回さない", role("extract_vacancy_date") === null && role("") === null && overLineRoleOf(null) === null);

// ── モデルと版 ──
t("書き手は OpenAI の書き手の版（v2-note-med）・版が表にある", overLineModelOf("writer").profileVersion === BUDGET_PII_WRITER_PROFILE && !!profileByVersion(BUDGET_PII_WRITER_PROFILE));
t("ブレインは BRAIN_OPENAI_MODEL・無ければ表の Sol", overLineModelOf("brain", { brainModel: "gpt-x" }).model === "gpt-x" && overLineModelOf("brain").model === "gpt-6.2-sol");
t("書き直し・AIX の文・物件は書き手と同じモデル・版は名札の既定", (["final_check_revision", "aix_text", "property"] as const).every((r) => overLineModelOf(r, { models: { writer: "gpt-w" } }).model === "gpt-w" && overLineModelOf(r).profileVersion === null));
t("表の係は表のモデル", overLineModelOf("conductor").model === "gpt-6.1-terra" && overLineModelOf("light").model === "gpt-6-luna");

// ── 振り分け ──
const base = { routeName: "brain_fresh", on: true, claudeSpendUsd: 191, lineUsd: 190, openaiUsd: 100, allowanceUsd: 500, stopShare: 0.95 };
t("線を越えた・OpenAI に余地＝回す", overLinePick(base).go === true && overLinePick(base).over === true);
t("線の手前は回さない（記録の印も出さない）", overLinePick({ ...base, claudeSpendUsd: 189.99 }).go === false && overLinePick({ ...base, claudeSpendUsd: 189.99 }).over === false);
t("ちょうど線＝回す", overLinePick({ ...base, claudeSpendUsd: 190 }).go === true);
t("段 off は回さない", overLinePick({ ...base, on: false }).go === false);
t("Claude の使用額が読めない＝Claude のまま", overLinePick({ ...base, claudeSpendUsd: null }).go === false);
t("画像つきは回さない（印は出す）", overLinePick({ ...base, hasImage: true }).go === false && overLinePick({ ...base, hasImage: true }).over === true);
t("OpenAI が本番の線（$475）に届いたら Claude に戻す", overLinePick({ ...base, openaiUsd: 475 }).go === false && overLinePick({ ...base, openaiUsd: 474.99 }).go === true);
t("OpenAI の使用額が読めない＝Claude のまま", overLinePick({ ...base, openaiUsd: null }).go === false);
t("回さない係は線を越えても回さない", overLinePick({ ...base, routeName: "resolve_area" }).go === false);
t("書き手は版つきで回す", (() => { const p = overLinePick({ ...base, routeName: "reply_generate" }); return p.go && p.role === "writer" && p.profileVersion === BUDGET_PII_WRITER_PROFILE; })());

// ── 温め ──
const wb = { on: true, claudeSpendUsd: 195, lineUsd: 190, openaiUsd: 100, allowanceUsd: 500, stopShare: 0.95 };
t("線を越えて本物が OpenAI＝温めを止める", overLineWarmSkip(wb).skip === true);
t("線の手前は温める", overLineWarmSkip({ ...wb, claudeSpendUsd: 150 }).skip === false);
t("OpenAI が本番の線＝本物は Claude＝温める", overLineWarmSkip({ ...wb, openaiUsd: 480 }).skip === false);
t("読めない時・段 off は温める", overLineWarmSkip({ ...wb, openaiUsd: null }).skip === false && overLineWarmSkip({ ...wb, claudeSpendUsd: null }).skip === false && overLineWarmSkip({ ...wb, on: false }).skip === false);
t("温めを止めるのは振り分けが回す時と同じ条件", [150, 190, 200].every((c) => [100, 474, 475, 500].every((o) => overLineWarmSkip({ ...wb, claudeSpendUsd: c, openaiUsd: o }).skip === overLinePick({ ...base, claudeSpendUsd: c, openaiUsd: o }).go)));

// ── 止める順（裏の比べ → 試験 → 本番） ──
const b = { allowanceUsd: 500, stopShare: 0.95 };
const at = (k: "shadow" | "exam" | "production", env = {}) => openaiStopAtUsdFor(k, b, env) as number;
t("既定の間: 裏の比べ 0.10・試験 0.05・本番 0", OPENAI_STOP_GAP_DEFAULT.shadow === 0.1 && OPENAI_STOP_GAP_DEFAULT.exam === 0.05 && OPENAI_STOP_GAP_DEFAULT.production === 0);
t("$500 の枠: 裏の比べ $425 → 試験 $450 → 本番 $475", Math.abs(at("shadow") - 425) < 1e-9 && Math.abs(at("exam") - 450) < 1e-9 && Math.abs(at("production") - 475) < 1e-9);
for (const env of [{}, { PROVIDER_SHADOW_STOP_GAP: "0.2" }, { PROVIDER_SHADOW_STOP_GAP: "0.03" }, { EXAM_OPENAI_STOP_GAP: "0.3" }, { PROVIDER_SHADOW_STOP_GAP: "x", EXAM_OPENAI_STOP_GAP: "0.01" }]) {
  t(`裏の比べの線は provider-shadow と同じ式 ${JSON.stringify(env)}`, Math.abs(at("shadow", env) - (shadowOpenaiStopAtUsd(b, env) as number)) < 1e-9);
  t(`順は崩れない（裏の比べ ≤ 試験 ≤ 本番）${JSON.stringify(env)}`, at("shadow", env) <= at("exam", env) && at("exam", env) <= at("production", env));
}
t("枠が無い時は null", openaiStopAtUsdFor("exam", { allowanceUsd: 0, stopShare: 0.95 }) === null);
t("試験の止める理由: 届いた時だけ文", examOpenaiStopReason(450, 450)?.includes("試験の OpenAI の線") === true && examOpenaiStopReason(449.99, 450) === null && examOpenaiStopReason(null, 450) === null && examOpenaiStopReason(500, null) === null);
t("本番の線（振り分けの止め）と試験の線は別＝本番が最後まで残る", overLinePick({ ...base, openaiUsd: 460 }).go === true && examOpenaiStopReason(460, at("exam")) !== null);

// ── 冷えた関数の控え（区切りの鍵が違う控えは使わない） ──
{
  const now = Date.parse("2026-12-25T03:00:00Z");
  const key = budgetKeyOf({}, now);
  const seed = budgetSnapshotSeedOf({ key, lastId: 10, at: now - 3_600_000, claudeUsd: 195, openaiUsd: 80, deepseekUsd: 1, since: "x" }, key, now);
  t("今の区切りの控えは使う", !!seed && seed.claudeUsd === 195 && seed.openaiUsd === 80);
  t("区切りの鍵が違う控えは使わない（区切りが変われば戻る）", budgetSnapshotSeedOf({ key: "old|old", lastId: 10, at: now, claudeUsd: 300 }, key, now) === null);
  const nextPeriod = Date.parse("2027-01-10T00:00:00+09:00");
  t("区切りの日（10日 JST）で鍵が変わる", budgetKeyOf({}, nextPeriod) !== budgetKeyOf({}, nextPeriod - 60_000));
}

// ── 試験の線の材料（手元の試験は本番の枠・区切りの env を持たない＝本番が書く控えの1行だけを読む） ──
{
  const now = Date.parse("2026-12-25T03:00:00Z");
  const prodKey = "2026-12-09T15:00:00.000Z|2026-12-09T15:00:00.000Z"; // 本番の控えの鍵の形（Claude・OpenAI とも 12/10 JST 0時から）
  const snap = { key: prodKey, lastId: 10, at: now - 30 * 60_000, claudeUsd: 170, openaiUsd: 454, deepseekUsd: 1, since: "x", openaiAllowanceUsd: 500, openaiStopShare: 0.95 };
  const eb = examBudgetOf(snap, now);
  t("本番の控えの枠・止める割合・使用額で読む", !!eb && eb.openaiUsd === 454 && eb.allowanceUsd === 500 && eb.stopShare === 0.95 && eb.since === "2026-12-09T15:00:00.000Z");
  t("手元の env の鍵と合わなくても読む（手元の鍵では控えが使えない＝試しの none の訳）", budgetSnapshotSeedOf(snap, budgetKeyOf({}, now), now) === null && budgetKeyOf({}, now) !== prodKey && !!eb);
  t("試験の線: $500×(0.95−0.05)＝$450 を越えたら止める", examOpenaiStopReason(eb!.openaiUsd, openaiStopAtUsdFor("exam", { allowanceUsd: eb!.allowanceUsd, stopShare: eb!.stopShare })) !== null
    && examOpenaiStopReason(449, openaiStopAtUsdFor("exam", { allowanceUsd: 500, stopShare: 0.95 })) === null);
  t("枠が書かれていない控え（12/25 より前の形）は決められない＝止めない", examBudgetOf({ ...snap, openaiAllowanceUsd: undefined }, now) === null && examBudgetOf({ ...snap, openaiStopShare: 0 }, now) === null);
  t("3時間より古い控え・先の時刻の控えは使わない", examBudgetOf({ ...snap, at: now - 4 * 3_600_000 }, now) === null && examBudgetOf({ ...snap, at: now + 5 * 60_000 }, now) === null);
  t("控えの後に OpenAI の区切りが変わったら使わない（1/10 JST 0時を過ぎた）", examBudgetOf({ ...snap, at: Date.parse("2027-01-09T14:30:00Z") }, Date.parse("2027-01-09T15:30:00Z")) === null
    && examBudgetOf({ ...snap, at: Date.parse("2027-01-09T14:00:00Z") }, Date.parse("2027-01-09T14:50:00Z")) !== null);
  t("鍵・使用額が無い控えは使わない", examBudgetOf({ ...snap, key: undefined }, now) === null && examBudgetOf({ ...snap, openaiUsd: "x" }, now) === null && examBudgetOf(null, now) === null && examBudgetOf({ ...snap, key: "a|b" }, now) === null);
}

// 偽物の DB（読んだ表を数える）
type Q = { table: string; filters: Array<[string, string, unknown]> };
function fakeDb(o: { snapshot: unknown | null; rows: Array<Record<string, unknown>> }) {
  const log: Q[] = []; const upserts: Array<Record<string, unknown>> = [];
  const sb = {
    from(table: string) {
      const q: Q = { table, filters: [] }; log.push(q);
      const chain: Record<string, unknown> = {};
      const self = () => chain;
      for (const m of ["select", "order", "limit"]) chain[m] = self;
      chain.eq = (k: string, v: unknown) => { q.filters.push(["eq", k, v]); return chain; };
      chain.gte = (k: string, v: unknown) => { q.filters.push(["gte", k, v]); return chain; };
      chain.gt = (k: string, v: unknown) => { q.filters.push(["gt", k, v]); return chain; };
      chain.maybeSingle = async () => ({ data: o.snapshot ? { detail: o.snapshot } : null, error: null });
      chain.upsert = async (row: Record<string, unknown>) => { upserts.push(row); return { error: null }; };
      chain.then = (res: (v: unknown) => unknown) => {
        const gt = q.filters.find((f) => f[0] === "gt");
        const data = o.rows.filter((r) => !gt || Number(r.id) > Number(gt[2]));
        return Promise.resolve({ data, error: null }).then(res);
      };
      return chain;
    },
  };
  return { sb, log, upserts };
}

// ── つなぎの形（本番の包みと温め） ──
const src = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8");
{
  const w = src("app/lib/llm-alt-provider.ts");
  const iAuto = w.indexOf("if (isAutoSendCall(headers) && !cfg.allowAutoSend && !brainProviderTarget) return toClaude(");
  const iBudget = w.indexOf("const d = await budgetDecisionFor(sbBudget, routeName");
  const iOver = w.indexOf("ol.overLinePick({ routeName, on: true");
  const iScene = w.indexOf("const { sceneRouteToOpenAI } = await import(\"./provider-scene-route\")");
  const iPost = w.indexOf("if (postApplyHere && !piiPassToOpenAI(\"申込以降\")"); // 2026-12-31 作業員W2（#2097）: 後ろに試験の (箱) の1つ（&& !examScreenPass）が付いても同じ行を見る
  t("包みの順: 自動返信の歯止め → 予算の表 → 線を越えた時 → 場面の表 → 申込以降の網", iAuto > 0 && iAuto < iBudget && iBudget < iOver && iOver < iScene && iScene < iPost);
  t("線を越えた時は試験の間は通らない・予算で決まっていない番だけ・段は会話で読む（既定 all）", /if \(!cfg\.testMode && !budgetTarget && !brainProviderTarget && \(process\.env\.LLM_BUDGET_ROUTE/.test(w) && w.includes(`stageOnNow(ol.OVER_LINE_SWITCH, convForGate, { kind: "all" })`));
  t("Claude に行く番（LLM_ALT_ACTIONS に無い名札）だけすぐ回す・失敗は Claude に戻す（budgetFallback = true）", w.includes("if (!shouldRouteAlt(cfg, routeName, sysHead)) { budgetTarget = overLineTarget; budgetFallback = true; }"));
  t("DeepSeek に回る番は歯止めで Claude に戻る時だけ OpenAI へ（piiPassToOpenAI の控え）", w.includes("if (!budgetTarget && overLineTarget) { budgetTarget = overLineTarget; budgetFallback = true; }"));
  t("審査の事情の網も線の上では OpenAI（DeepSeek には出さない）", w.includes("} else if (sens && !(overLineTarget && piiPassToOpenAI("));
  t("画像つきは flattenContent で見分ける", w.includes("hasImage: (body?.messages ?? []).some((m) => flattenContent(m.content) === null)"));
  t("試験の OpenAI は試験の線で止める（送る前）", /if \(cfg\.testMode && target\.provider === "openai"[^\n]*\n\s*const stopWhy = await examOpenaiStopWhy\(\);\n\s*if \(stopWhy\) blockAndThrow\(stopWhy\);/.test(w.replace(/\r\n/g, "\n")));
  t("段の名前", OVER_LINE_SWITCH === "BUDGET_OVER_LINE_OPENAI");
}
for (const [file, needle] of [
  ["app/lib/prefix-warm-server.ts", "if (ol.skip) return [{ name: \"*\", warmed: false, reason: \"over_line_openai\" }];"],
  ["app/api/cron/brain-sweep/route.ts", "if (ol.skip) return { warmed: false, reason: \"over_line_openai\" };"],
  // 2026-12-27 統括役（#1888）: keep-warm は記録を始めてから見送る形に変えた（記録の後に返す・並びは cron-over-line-logged.test.ts が見る）
  ["app/api/cron/keep-warm/route.ts", "return NextResponse.json({ ok: true, warmed: [], skipped: 0, reason: \"over_line_openai\" });"],
  ["app/lib/cache-warm-switch-server.ts", "reason: \"over_line_openai\" }] };"],
] as const) {
  const s = src(file);
  t(`温めの入口で止める: ${file}`, s.includes(needle) && s.includes("await overLineWarmSkipNow(supabase, nowMs)"));
}
async function dbChecks() {
  const now = Date.parse("2026-12-25T03:00:00Z");
  // 試験の線の材料は控えの1行だけ（月の行 llm_usage_logs は読まない）・5分の控えで2回目は読まない
  resetBudgetCache();
  const snap = { key: "2026-12-09T15:00:00.000Z|2026-12-09T15:00:00.000Z", lastId: 10, at: now - 30 * 60_000, claudeUsd: 170, openaiUsd: 60, deepseekUsd: 1, since: "x", openaiAllowanceUsd: 500, openaiStopShare: 0.95 };
  const a = fakeDb({ snapshot: snap, rows: [] });
  const e1 = await examBudgetNow(a.sb as never, now);
  const e2 = await examBudgetNow(a.sb as never, now + 60_000);
  t("試験の線の材料: 控えの1行だけ読む（月の行は読まない）", !!e1 && e1.openaiUsd === 60 && a.log.every((q) => q.table === "quality_daily") && a.log.length === 1);
  t("試験の線の材料: 5分の控え（2回目は読まない）", !!e2 && a.log.length === 1);
  // 控えを書く時に本番の枠と止める割合も書く
  resetBudgetCache();
  const row = (id: number, model: string, input: number) => ({ id, model, route: null, created_at: "2026-12-24T04:00:00Z", input_uncached: input, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 0 });
  const env = { OPENAI_ALLOWANCE_FROM: "2026-12-10", OPENAI_ALLOWANCE_FROM_USD: "500" } as Record<string, string>;
  const b = fakeDb({ snapshot: null, rows: [row(1, "claude-sonnet-5-5", 1_000_000), row(2, "gpt-6.1-terra", 1_000_000)] });
  const w = await writeBudgetSnapshot(b.sb as never, now, env);
  const d = (b.upserts[0]?.detail ?? {}) as Record<string, unknown>;
  const cfg = readBudgetConfig(env, now);
  t("控えに本番の枠と止める割合を書く", w.written === true && d.openaiAllowanceUsd === cfg.openaiAllowanceUsd && d.openaiStopShare === cfg.openaiStopShare && cfg.openaiAllowanceUsd === 500);
  t("書いた控えをそのまま試験の線の材料に読める", !!examBudgetOf(d, now + 60_000) && examBudgetOf(d, now + 60_000)!.allowanceUsd === 500);
  resetBudgetCache();
  // 試験の側の止めは月の数え（budgetSpendNow・budgetSumsNoWait）を呼ばない
  const w2 = src("app/lib/llm-alt-provider.ts").replace(/\r\n/g, "\n");
  const body = w2.slice(w2.indexOf("async function examOpenaiStopWhy()"), w2.indexOf("async function examOpenaiStopWhy()") + 900);
  //   2026-12-29 作業員W2（#2037 (A3)）: 控えは本当の今で読む（試験の時計の仮の今だと控えが「先の時刻」で null＝止めなかった）＝examRealNowMs()（試験の時計が無い本番は Date.now() と同じ）
  t("試験の止めは控えの1行だけ（budgetSpendNow・budgetSumsNoWait・monthSums を呼ばない）", body.includes("await examBudgetNow(supabase, examRealNowMs())") && !/budgetSpendNow|budgetSumsNoWait|monthSums/.test(body.slice(0, body.indexOf("} catch { return null; }"))));
}
dbChecks().then(() => console.log(`budget-over-line ok ${n}`)).catch((e) => { console.error(e); process.exit(1); });
