// app/lib/budget-over-line.ts — Claude の区切りの使用が線に届いたら、OpenAI の道がある係を全部 OpenAI に回す決まり（純関数・DB なし）
//
// 2026-12-25 作業員W1（台帳 #1679・竹内さん 12/24 23時台「クロード超えそうならオープン AI でお願い」・KB d1175c5f・統括役の仕様）
//   ・線: CLAUDE_OVER_LINE_USD → BRAIN_BUDGET_CLAUDE_LINE_USD → Claude の特典×0.95（$200 → $190）。区切りは Claude の区切り（毎月10日 JST・llm-budget-route）
//   ・段: BUDGET_OVER_LINE_OPENAI（rollout.stageOnNow・コードの既定 all＝竹内さんの決め・rollout_overrides に off を書けば止まる）
//   ・回す係: 本番のブレイン（brain_*）・書き手（reply_generate／_flash・OpenAI の書き手の版 v2-note-med）・最終の点検の書き直し（final_check_revision）・
//     AIX の文（aix_template と各ボタンの文）・物件の読み（property_*）・予算の表の係（統括・最終の点検・軽い係・学び＝冷えた関数で Claude に漏れた分も拾う）
//   ・回さない: 画像つき（OpenAI の道は文字だけ）・名前に vision／image／ocr・温め（止める＝overLineWarmSkip）・スタッフが画面で待つ係（STAFF_WAIT_ROUTES・関数 30秒）・
//     名前で Claude に固定した部品（_claude）・DeepSeek で直に読む物（NO_CLAUDE_FALLBACK・呼ぶ側が noClaudeFallback で渡す）・表に無い名札
//   ・自動返信の番は 9/19 の決め（Claude のまま）が入口で先に効く（ここでは見ない・本番 12/10〜24 の Claude のブレイン・書き手の番で自動返信の会話は 0）
//   ・失敗は Claude に戻す（呼ぶ側の budgetFallback）。OpenAI が本番の線（枠×止める割合）に届いたら Claude に戻す
//   ・区切りが変われば Claude の使用額は0から数え直し＝自動で戻る
//   ・OpenAI が線に近づいた時に止める順: 裏の比べ（止める割合−0.10）→ 試験（−0.05）→ 本番（止める割合）＝openaiStopAtUsdFor（本番は最後まで残す）
// テスト: app/lib/__tests__/budget-over-line.test.ts
import { budgetRoleOf, BUDGET_ROLE_TABLE, BUDGET_PII_WRITER_PROFILE, STAFF_WAIT_ROUTES, type BudgetRole } from "./llm-budget-route";

type Env = Record<string, string | undefined>;

export const OVER_LINE_SWITCH = "BUDGET_OVER_LINE_OPENAI";
/** Claude の特典に掛ける割合（線の既定 = 特典 $200 × 0.95 = $190・BRAIN_BUDGET_CLAUDE_LINE_DEFAULT と同じ） */
export const OVER_LINE_CREDIT_SHARE = 0.95;

/** 線（$）: CLAUDE_OVER_LINE_USD → BRAIN_BUDGET_CLAUDE_LINE_USD → 特典×0.95 */
export function overLineUsdOf(env: Env, claudeCreditUsd: number): number {
  for (const k of ["CLAUDE_OVER_LINE_USD", "BRAIN_BUDGET_CLAUDE_LINE_USD"]) {
    const n = Number(String(env[k] ?? "").trim());
    if (String(env[k] ?? "").trim() && Number.isFinite(n) && n > 0) return n;
  }
  const c = Number.isFinite(claudeCreditUsd) && claudeCreditUsd > 0 ? claudeCreditUsd : 200;
  return Math.round(c * OVER_LINE_CREDIT_SHARE * 100) / 100;
}

export type OverLineRole = BudgetRole | "final_check_revision" | "aix_text" | "property";
/** AIX の文の名札（KEEP_CLAUDE_RE のうち 画像・温め・書き手・物件・書き直し を除いた物） */
export const OVER_LINE_AIX_TEXT_RE = /^(?:aix_template|aix_brain|viewing_|estimate_sheet|cost_|condition_hearing|application_push|followup_|acknowledge_|meeting_|guarantor_|phone_|greeting_|docs_request|zenryoku_)/;

/** 名札 → 線を越えた時に回す係（null＝Claude のまま） */
export function overLineRoleOf(routeName: string | null | undefined, ctx: { claudeModel?: string | null; noClaudeFallback?: boolean } = {}): OverLineRole | null {
  const n = String(routeName ?? "").trim();
  if (!n || n.endsWith("_claude") || ctx.noClaudeFallback) return null;
  // 画像の名札（_vision・_image・ocr_）と温め。「revision」の中の vision には当てない（final_check_revision は回す係）
  if (/(?:^|[_-])(?:vision|images?|ocr)(?:$|[_-])|warm/i.test(n)) return null;
  if (STAFF_WAIT_ROUTES.has(n)) return null;
  if (n === "brain" || n.startsWith("brain_")) return "brain";
  if (n === "reply_generate" || n === "reply_generate_flash") return "writer";
  if (n.startsWith("final_check_revision")) return "final_check_revision";
  if (n.startsWith("property_")) return "property";
  if (OVER_LINE_AIX_TEXT_RE.test(n)) return "aix_text";
  return budgetRoleOf(n, { claudeModel: ctx.claudeModel ?? null, extra: true });
}

/** 係 → OpenAI のモデルと使い方の表の版（null＝名札から profileFor で決める） */
export function overLineModelOf(role: OverLineRole, o: { models?: Partial<Record<BudgetRole, string>>; brainModel?: string | null } = {}): { model: string; profileVersion: string | null } {
  const writerModel = o.models?.writer ?? BUDGET_ROLE_TABLE.writer.model;
  if (role === "brain") return { model: String(o.brainModel ?? "").trim() || o.models?.brain || BUDGET_ROLE_TABLE.brain.model, profileVersion: null };
  // 書き手は 11/25 の竹内さんの決めで作った OpenAI の書き手の版（Sol medium＋v2-note・手本を前に）
  if (role === "writer") return { model: writerModel, profileVersion: BUDGET_PII_WRITER_PROFILE };
  // お客様に届く文（書き直し・AIX の文）と物件の読みは書き手と同じモデル（Sol）・版は名札の既定（final_check／light）
  if (role === "final_check_revision" || role === "aix_text" || role === "property") return { model: writerModel, profileVersion: null };
  return { model: o.models?.[role] ?? BUDGET_ROLE_TABLE[role].model, profileVersion: null };
}

// ── OpenAI の止める順（裏の比べ → 試験 → 本番）────────────────────────────
export type OpenaiStopKind = "shadow" | "exam" | "production";
export const OPENAI_STOP_GAP_DEFAULT: Readonly<Record<OpenaiStopKind, number>> = { shadow: 0.10, exam: 0.05, production: 0 };
const gapEnvOf = (raw: string | undefined, d: number): number => {
  const s = String(raw ?? "").trim();
  const n = Number(s);
  return s && Number.isFinite(n) && n >= 0 && n <= 0.5 ? n : d;
};
/**
 * 止める線（$）。裏の比べは provider-shadow.shadowOpenaiStopAtUsd と同じ式（env PROVIDER_SHADOW_STOP_GAP）・試験は EXAM_OPENAI_STOP_GAP（既定 0.05）を
 *   裏の比べの間より大きくしない（試験の線 ≥ 裏の比べの線）・本番は 枠×止める割合。枠が無い時は null
 */
export function openaiStopAtUsdFor(kind: OpenaiStopKind, b: { allowanceUsd: number | null | undefined; stopShare: number | null | undefined }, env: Env = {}): number | null {
  const a = Number(b.allowanceUsd);
  if (!(a > 0)) return null;
  const share = Number.isFinite(Number(b.stopShare)) && b.stopShare != null ? Number(b.stopShare) : 0.95;
  const shadowGap = gapEnvOf(env.PROVIDER_SHADOW_STOP_GAP, OPENAI_STOP_GAP_DEFAULT.shadow);
  const gap = kind === "production" ? 0 : kind === "shadow" ? shadowGap : Math.min(gapEnvOf(env.EXAM_OPENAI_STOP_GAP, OPENAI_STOP_GAP_DEFAULT.exam), shadowGap);
  return a * Math.max(0, share - gap);
}

/** 試験の OpenAI を止める理由（純関数・届いていない・読めない時は null） */
export function examOpenaiStopReason(openaiUsd: number | null, stopAtUsd: number | null): string | null {
  if (openaiUsd == null || !Number.isFinite(openaiUsd) || stopAtUsd == null || !Number.isFinite(stopAtUsd)) return null;
  return openaiUsd >= stopAtUsd ? `試験の OpenAI の線（使用 $${openaiUsd.toFixed(2)} ≥ $${stopAtUsd.toFixed(2)}・止める順 裏の比べ→試験→本番）` : null;
}

export type OverLinePick = { go: boolean; over: boolean; role: OverLineRole | null; model: string | null; profileVersion: string | null; why: string };
/** 1回の呼び出しの振り分け（純関数）。over＝Claude の線に届いている（回さなかった訳を記録に出すかの目安） */
export function overLinePick(i: {
  routeName: string | null | undefined; on: boolean; claudeSpendUsd: number | null; lineUsd: number;
  openaiUsd: number | null; allowanceUsd: number; stopShare: number; hasImage?: boolean;
  claudeModel?: string | null; noClaudeFallback?: boolean; models?: Partial<Record<BudgetRole, string>>; brainModel?: string | null;
}): OverLinePick {
  const role = overLineRoleOf(i.routeName, { claudeModel: i.claudeModel, noClaudeFallback: i.noClaudeFallback });
  const no = (why: string, over = false): OverLinePick => ({ go: false, over, role, model: null, profileVersion: null, why });
  if (!role) return no("回す係でない");
  if (!i.on) return no(`${OVER_LINE_SWITCH} が off`);
  const c = i.claudeSpendUsd;
  if (c == null || !Number.isFinite(c)) return no("Claude の使用額が読めない（Claude のまま）");
  if (c < i.lineUsd) return no(`Claude ${c.toFixed(2)} < 線 ${i.lineUsd}`);
  if (i.hasImage) return no("画像つき（OpenAI の道は文字だけ）", true);
  const o = i.openaiUsd;
  if (o == null || !Number.isFinite(o)) return no("OpenAI の使用額が読めない（Claude のまま）", true);
  const stopAt = openaiStopAtUsdFor("production", { allowanceUsd: i.allowanceUsd, stopShare: i.stopShare });
  if (stopAt == null) return no("OpenAI の枠が無い", true);
  if (o >= stopAt) return no(`OpenAI ${o.toFixed(2)} ≥ 本番の線 ${stopAt.toFixed(2)}（Claude に戻す）`, true);
  const m = overLineModelOf(role, { models: i.models, brainModel: i.brainModel });
  return { go: true, over: true, role, model: m.model, profileVersion: m.profileVersion, why: `Claude ${c.toFixed(2)} ≥ 線 ${i.lineUsd}・OpenAI ${o.toFixed(2)}／${stopAt.toFixed(2)}` };
}

/** Claude の温めを止めるか（純関数）: 線を越えて本物が OpenAI に回っている間だけ止める（OpenAI が本番の線に届いた・読めない時は本物が Claude なので温める） */
export function overLineWarmSkip(i: { on: boolean; claudeSpendUsd: number | null; lineUsd: number; openaiUsd: number | null; allowanceUsd: number; stopShare: number }): { skip: boolean; why: string } {
  if (!i.on) return { skip: false, why: `${OVER_LINE_SWITCH} が off` };
  const c = i.claudeSpendUsd;
  if (c == null || !Number.isFinite(c)) return { skip: false, why: "Claude の使用額が読めない" };
  if (c < i.lineUsd) return { skip: false, why: `Claude ${c.toFixed(2)} < 線 ${i.lineUsd}` };
  const stopAt = openaiStopAtUsdFor("production", { allowanceUsd: i.allowanceUsd, stopShare: i.stopShare });
  const o = i.openaiUsd;
  if (o == null || !Number.isFinite(o) || stopAt == null || o >= stopAt) return { skip: false, why: "本物は Claude のまま（OpenAI が本番の線・読めない）" };
  return { skip: true, why: `over_line_openai（Claude ${c.toFixed(2)} ≥ 線 ${i.lineUsd}・本物は OpenAI に回る＝Claude の温めは読まれない）` };
}
