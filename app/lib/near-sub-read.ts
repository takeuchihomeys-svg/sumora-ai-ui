// app/lib/near-sub-read.ts — 今の番の細かい状態の速い読み手（#1890 B・記録だけ・既定 off）の決まった部分（純関数・DB/LLM なし）
//
// 2026-12-28 作業員W2（台帳 #1890・統括役の決め 12/28 の 3「B＝今の番の細かい状態の読み手。別のスイッチにして、最初は本番で記録だけ」と
//   その後の条件5つ (a)〜(e)・#2003 の入口の候補＝答えは欄で持つ）:
//   ① 形: 順に行う手の外の、裏の1本（入口の意見の先読みの中で始めて待たない・waitUntil）。返信・材料・meta は1字も変えない。
//   ② 前提: 夜の 2b（#1941・表の竹内さんの番を gpt-6-luna で細かい状態の一覧＋none＋new に分けた）と同じ一覧の文・同じ呼び出しの口
//      （Anthropic 宛ての fetch＝llm-alt-provider の包み・名札 classify_* は予算の表の light 係＝gpt-6-luna）。
//      2b との違い: 今の番の駅は先読みの時に無いので「今の駅」の行は渡さない。
//      例外: 申込の書類・審査の事情・個人の値の網に当たる番は送らない（2b と同じ門＋brain-shadow-pii の網）。
//      試験（LLM_TEST_MODE・写しの再生）・影の入れ物（brain-shadow は Claude 宛てを DeepSeek に回す）・DeepSeek に回る設定・gpt-6-luna に行かない時・
//      1日の上限・OpenAI の枠の止め線（影と同じ線）は呼ばない（理由はログの1行だけ）。
//   ③ 入れ物: provider_shadow_logs（影の記録と同じ表・action=classify_near_substate・output は欄の JSON・本文なし）と llm_usage_logs（包みが付ける）。列・DDL なし。
//   ④ 言い直し: お客様の今の番の細かい状態を、伏せた状況の文だけで小さいモデルに速く読ませ、待ち時間（2秒の枠に入るか）・夜の札との一致・費用を本番で数える。
//      材料に使うのは数を見てから（統括役の決め 3）。答えの欄は他の部品が後で読める形（#2003: 細かい状態・状況の読み・時間）。
// テスト: app/lib/__tests__/near-sub-read.test.ts
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { SUBSTATES } from "./apply-route-substate";
import { ROUTE_NODES, ROUTE_BRANCHES } from "./apply-route-map";
import { maskExamText } from "./text-mask-names";
import { cutBeforeApplicationMaterial } from "./test-pii-guard";
import { screeningSensitiveSignal } from "./screening-sensitive";
import { stripScreeningStaticTexts } from "./screening-static-texts";
import { APPLY_DOCS_RE } from "./conductor-turn-vectors";
import { shadowDsMaskBody } from "./brain-shadow-pii";
import { shadowOpenaiStopAtUsd } from "./provider-shadow";
import { matchSubstateOf } from "./turn-aims-after";
import { REPLY_SCENE_JA } from "./reply-scene";

type Env = Record<string, string | undefined>;
const ENV0 = (): Env => (typeof process !== "undefined" ? process.env : {});

/** 名札（llm_usage_logs の route・provider_shadow_logs の action）。classify_ ＋ Haiku の型＝予算の表の light 係（gpt-6-luna）。DeepSeek の名簿には無い */
export const NEAR_SUB_ACTION = "classify_near_substate";
/** 行き先の小さいモデル（予算の表 BUDGET_ROLE_TABLE.light・使い方の表 openai-light-v1） */
export const NEAR_SUB_MODEL = "gpt-6-luna";
/** 呼ぶ時の本文のモデル（包みが light 係を選ぶ鍵＝Haiku の型） */
export const NEAR_SUB_CLAUDE_MODEL = "claude-haiku-4-5";
export const NEAR_SUB_MAX_TOKENS = 80;
export const NEAR_SUB_TIMEOUT_MS = 15_000;
/** 1日（JST）の上限 $（NEAR_SUB_READ_DAILY_USD で下げられる・上は $1 まで） */
export const NEAR_SUB_DAILY_USD_DEFAULT = 0.1;
export const NEAR_SUB_DAILY_USD_MAX = 1;
export const NEAR_SUB_LOG_TAG = "brain:near-sub";

/** 速い読み手を回すか（段で読む・既定 off） */
export const nearSubReadOn = (env: Env = ENV0()): boolean => stagedOn("NEAR_SUB_READ", env, STAGE_OFF);
export function nearSubDailyCapUsd(env: Env = ENV0()): number {
  const raw = String(env.NEAR_SUB_READ_DAILY_USD ?? "").trim();
  const v = raw ? Number(raw) : NaN;
  return Number.isFinite(v) && v >= 0 ? Math.min(v, NEAR_SUB_DAILY_USD_MAX) : NEAR_SUB_DAILY_USD_DEFAULT;
}
/** JST の今日の始まり（ISO） */
export function jstDayStartIso(nowMs: number): string {
  const j = new Date(nowMs + 9 * 3_600_000);
  return new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()) - 9 * 3_600_000).toISOString();
}

const nameOf = (id: string): string => {
  const n = (ROUTE_NODES as Record<string, { name?: string } | undefined>)[id]?.name ?? (ROUTE_BRANCHES as Record<string, { name?: string } | undefined>)[id]?.name;
  return n ? `${n}（${id}）` : id;
};
/** 答えてよい札（細かい状態の一覧の id＋none＋new） */
export const NEAR_SUB_IDS: ReadonlySet<string> = new Set<string>([...SUBSTATES.map((s) => s.id), "none", "new"]);
/** 一覧の文（夜の 2b と同じ文＝夜の札と比べられる） */
export function nearSubSystem(): string {
  return [
    "あなたは賃貸仲介の LINE のやり取りを分ける係です。状況の文（担当の直前の送信の要点・開いている約束・送った物・お客様の言葉）を読み、",
    "お客様の今の状態を下の一覧から1つだけ選びます。一覧に合う物が無く、はっきりした型がある時は new にして短い名前（15字以内・人や物件の名前・数字は書かない）を付けます。",
    "型と言えない時（お礼だけ・挨拶だけ・あいづち・了解だけ）は none です。答えは JSON 1行だけ: {\"id\":\"<一覧の id か none か new>\",\"new\":\"<new の時だけ>\"}",
    "",
    "一覧（id: 中身［その状態が出やすい所］）:",
    ...SUBSTATES.map((s) => `- ${s.id}: ${s.label}［${nameOf(String(s.at))}］`),
  ].join("\n");
}
export const nearSubUserOf = (text: string): string => `状況:\n${text}`;

export type NearSubInput = { stop: string; system?: undefined; user?: undefined } | { stop: null; system: string; user: string };
/**
 * 送ってよい形にする（2b と同じ門＋brain-shadow-pii の網）。stop が null の時だけ送る。
 *   空 → empty／申込の書類（APPLY_DOCS_RE・申込の書類の手前で切る線）→ application／審査の事情 → screening／個人の値の網 → pii
 */
export function nearSubInputOf(situationV2: string | null | undefined): NearSubInput {
  const raw = String(situationV2 ?? "").trim();
  if (!raw) return { stop: "empty" };
  if (APPLY_DOCS_RE.test(raw) || cutBeforeApplicationMaterial([{ text: raw }]).cutAt !== null) return { stop: "application" };
  const text = maskExamText(raw, null);
  if (APPLY_DOCS_RE.test(text) || cutBeforeApplicationMaterial([{ text }]).cutAt !== null) return { stop: "application" };
  if (screeningSensitiveSignal(stripScreeningStaticTexts(text)) ?? screeningSensitiveSignal(stripScreeningStaticTexts(raw))) return { stop: "screening" };
  const net = shadowDsMaskBody({ messages: [{ role: "user", content: nearSubUserOf(text) }] }, []);
  if (net.stop) return { stop: "pii" };
  const c = net.body.messages?.[0]?.content;
  const user = typeof c === "string" ? c : "";
  if (!user.trim()) return { stop: "empty" };
  return { stop: null, system: nearSubSystem(), user };
}

/** 答えの1行を読む（一覧に無い id は誤り・新しい型の名前は持たない＝本文を残さない） */
export function parseNearSubAnswer(text: string | null | undefined): { id: string; isNew: boolean } | null {
  const m = String(text ?? "").match(/\{[^{}]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as { id?: unknown };
    const id = typeof o.id === "string" ? o.id.trim() : "";
    return NEAR_SUB_IDS.has(id) ? { id, isNew: id === "new" } : null;
  } catch { return null; }
}

/** 状況の文の「進み:」の言葉（conductor-focus.stageAt の答えの全部・決まった言葉だけ欄に残す） */
export const NEAR_SUB_PROGRESS: ReadonlyArray<string> = ["申込の後押しの後", "内覧の確定の後", "内覧の案内の後", "見積書の後", "物件を送った後", "やり取りの始め", "初回"];
/** 状況の文の場面と進み（決まった言葉の時だけ・他は null） */
export function nearSubSituationOf(situationV2: string | null | undefined): { scene: string | null; progress: string | null } {
  const s = String(situationV2 ?? "");
  const sc = /^場面:\s*(.+)$/m.exec(s)?.[1]?.trim() ?? "";
  const pr = /^進み:\s*(.+)$/m.exec(s)?.[1]?.trim() ?? "";
  return { scene: Object.prototype.hasOwnProperty.call(REPLY_SCENE_JA, sc) ? sc : null, progress: NEAR_SUB_PROGRESS.includes(pr) ? pr : null };
}

/** 記録の欄（provider_shadow_logs.output・本文なし）。他の部品が後で読む形（#2003） */
export type NearSubOutput = {
  v: 1;
  /** id＝読み手の札（一覧の id・none・new・読めない時 null）／new＝一覧に無い型と言った／net＝同じ番の網 v1 の札（比べ用） */
  substate: { id: string | null; new: boolean; net: string | null };
  /** 状況の読み（状況の文の場面・進み） */
  situation: { scene: string | null; progress: string | null };
  /** since_start＝先読みの始めから答えまで（2秒の枠に入るか）／call＝呼び出しの往復 */
  ms: { since_start: number | null; call: number | null };
};
const msOf = (x: number | null | undefined): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x) : null);
export function nearSubOutputOf(o: { answer: { id: string; isNew: boolean } | null; customerTurn: string | null | undefined; situationV2: string | null | undefined; sinceStartMs: number | null; callMs: number | null }): NearSubOutput {
  let net: string | null = null;
  try { net = matchSubstateOf(o.customerTurn ?? "", {})?.id ?? null; } catch { net = null; }
  return { v: 1, substate: { id: o.answer?.id ?? null, new: !!o.answer?.isNew, net }, situation: nearSubSituationOf(o.situationV2), ms: { since_start: msOf(o.sinceStartMs), call: msOf(o.callMs) } };
}

/** 呼ぶ前の止め（null＝呼んでよい）。決まった順（安い確かめから） */
export type NearSubGate = {
  on: boolean;
  env: Env;
  /** 影の入れ物の中（brain-shadow の流れ＝包みが Claude 宛てを DeepSeek に回す・DB に書けない） */
  inShadow: boolean;
  /** Anthropic の鍵と OpenAI の行き先がある */
  hasKeys: boolean;
  /** 名札が別クラウドの振り分けに当たる時の相手（readAltConfig＋shouldRouteAlt＋targetConfigFor・当たらなければ null） */
  altProvider: string | null;
  /** 影の費用の控え（provider-shadow-server.shadowBudgetNow・読めない時 null） */
  budget: { monthOpenaiUsd: number; allowanceUsd?: number; stopShare?: number } | null;
  /** この名札の今日の $（読めない時 null） */
  mineTodayUsd: number | null;
  capUsd: number;
  /** 予算の振り分けの答え（llm-budget-route-server.budgetDecisionFor・読めない時 null） */
  decision: { route: string; model: string | null; shadow: boolean } | null;
};
export function nearSubStopWhy(g: NearSubGate): string | null {
  if (!g.on) return "off";
  if (String(g.env.LLM_TEST_MODE ?? "").trim() || String(g.env.REPLAY_FLOOR_FILE ?? "").trim()) return "test_mode";
  if (g.inShadow) return "shadow_ctx";
  if (!g.hasKeys) return "no_key";
  if (g.altProvider && g.altProvider !== "openai") return "alt_route";
  if (!g.budget) return "budget_unread";
  const stopAt = shadowOpenaiStopAtUsd(g.budget, g.env);
  if (stopAt !== null && g.budget.monthOpenaiUsd >= stopAt) return "openai_stop";
  if (g.mineTodayUsd === null || !Number.isFinite(g.mineTodayUsd)) return "daily_unread";
  if (g.mineTodayUsd >= g.capUsd) return "daily_cap";
  if (!g.decision || g.decision.route !== "openai" || g.decision.shadow || !String(g.decision.model ?? "").startsWith(NEAR_SUB_MODEL)) return "not_luna";
  return null;
}
