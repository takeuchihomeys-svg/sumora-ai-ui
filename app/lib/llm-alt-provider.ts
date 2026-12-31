// app/lib/llm-alt-provider.ts
// Anthropic 宛ての呼び出しを、別のクラウド（Azure AI Foundry / AWS Bedrock）の DeepSeek へ振り向ける層。
//
// 2026-09-19 竹内「クラウド経由でdeepsheekのAPI使えば費用かなり抑えれる可能性あるかな？」
//   →「AWSのクラウド経由する」→「deep sheek V4.1をつかう」→「V4が使えるクラウドはあるか？」
//   → **V4 は Azure AI Foundry にあり（V4-Flash / V4-Pro）、AWS Bedrock には無い（V3.2 まで）**
//   →「この方向性でいく」（返信文 → 分類 → ブレインはシャドーで確かめてから、学習は Claude のまま）
//
// 【なぜ fetch を包むのか】
//   LLM の呼び出しは 77 ファイルに散っている（直接 fetch・SDK 経由が混在）。
//   instrumentation.ts が既に globalThis.fetch を2層（絵文字の片割れ除去・使用量の記録）で包んでいるので、
//   同じ出口に足せば**呼び出し側のコードを1行も変えずに**切り替えられる（設計知見「LLM 呼び出しの出口の型」）。
//
// 【安全側の既定（fail-closed）】
//   ・環境変数が欠けていたら**何もしない**（今までどおり Anthropic）
//   ・切り替えるのは LLM_ALT_ACTIONS に書いた経路だけ。**"all" は用意しない**（全部いっぺんに替えない）
//     返信生成・ブレインは action を持たないので、専用の名前で指定する（reply_generate / brain）
//   ・失敗したら Anthropic にフォールバック（LLM_ALT_FALLBACK=off で止められる）
//   ・画像（Vision）と streaming は対象外＝そのまま Anthropic へ
//   ・応答は Anthropic の形に戻すので、使用量の記録（llm_usage_logs）はそのまま動く（model 名で見分けられる）

import { WRITER_FLASH_ACTION } from "./writer-flash-scenes";
import { profileFor, openaiRequestOf, moveExamplesFirst, shapeHintOf, charsHintOf, openaiProfileGate } from "./provider-profile";
import { budgetPiiToOpenAIOn, BUDGET_PII_WRITER_PROFILE, budgetRoleOf, readBudgetConfig, BUDGET_ROLE_TABLE } from "./llm-budget-route";
import { overLineRoleOf, overLineModelOf } from "./budget-over-line"; // 2026-12-31 作業員W2（#2097）: 試験で本番と同じモデルを引く（純関数だけ・読み込みは llm-budget-route だけ）
import { AIX_BRAIN_ACTION } from "./aix-brain";
import { LLM_ACTION_HEADER, LLM_AUTO_SEND_HEADER, LLM_POST_APPLY_HEADER, LLM_CONVERSATION_HEADER, LLM_CUTOFF_HEADER, recordAltUsage, systemFullKey } from "./llm-usage-recorder";
import { DRAFT_SKIP_STATUSES } from "./conversation-status";
import { parseCutoffMark, countCutoffLeaks, type CutoffMark } from "./post-apply";
import { currentDeepseekScope, type DeepseekScope } from "./deepseek-scope";
import { readTestMode, isTestModeAllowed, isTestModeTarget, testModeBlockedReason, strictClaudeBlockReason, testConversationRefusal, noteTestBlocked, LlmTestBlockedError, finalCheckSelective, finalCheckToDeepseek, examIntakeToOpenAI, INTAKE_OPENAI_ACTION, type LlmTestMode } from "./llm-test-mode";
import { AIX_PICKERS } from "./aix-pickers";
import { isTestOnlyConversation } from "./test-conversations";
import { testPiiRefusal } from "./test-pii-guard";
import { spareAssignMode, spareNowKeyOf, takeSpareProblemCall, noteSpareProblemBlocked } from "./exam-spare-problem"; // 2026-12-25 作業員W2（#1680 ③）: OpenAI の余りの送り先を問題ごとに決めた名簿（試験だけ）
import { altPiiSignal, altPiiGateEnabled, altPiiSignalReapply, altPiiSignalReapplyValues, altReapplyGateEnabled, maskAltBody, maskInsteadEnabled } from "./alt-pii-gate";
import { screeningSensitiveSignal, screeningPiiClaudeEnabled, screeningSensitiveLocate } from "./screening-sensitive";
import { stripScreeningStaticTexts } from "./screening-static-texts"; // 2026-11-26 作業員L: 決まりの文は system と同じく網にかけない
import { altUsageUsd } from "./llm-price";
import { examRealNowMs } from "./exam-real-now"; // 2026-12-29 作業員W2（#2037 (A3)）: 試験の OpenAI の線は本当の今で読む（試験の時計の外）
import { shadowDsMaskBody } from "./brain-shadow-pii"; // 2026-12-06 作業員A（影の比べを DeepSeek で・BRAIN_SHADOW_PROVIDER 既定 off）

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";

export type AltProvider = "azure" | "bedrock" | "deepseek" | "qwen" | "openai";

// ─── 2026-11-24 作業員L（台帳 #670・竹内さん 11/24「OpenAI のブレインの試験は今やって大丈夫」・統括役の頼み）───
//   OpenAI（chat/completions・OpenAI 互換の変換をそのまま使う）。鍵は今の埋め込みと同じ OPENAI_API_KEY。モデルは公式の料金表（developers.openai.com/api/docs/pricing・11/24）:
//     gpt-6.2-astra $8/$0.40/$40・gpt-6.2-sol $2/$0.10/$10・gpt-6.1-terra $1/$0.05/$5・gpt-6-luna $0.10/$0.01/$0.50（入力/キャッシュ/出力・100万あたり・272K 以下）
//   試験だけの切り替え EXAM_BRAIN_PROVIDER=openai（EXAM_BRAIN_MODEL・既定 gpt-6.2-sol）: テスト用の切り替え（LLM_TEST_MODE）の時だけ、ブレインの名札（brain・brain_*）を OpenAI に回す。
//   本番（Vercel・NODE_ENV=production）では isTestModeAllowed が false＝何もしない。本番の振り分け（予算で切り替える）は別の段（#670 の続き）
export const OPENAI_CHAT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
export const OPENAI_DEFAULT_MODEL = "gpt-6.2-sol";
/**
 * 2026-11-24 #670（統括役の頼み・試験だけ・EXAM_WRITER_GPT_NOTE=on）: 書き手の GPT 用の言い添え。11/24 の書き手の比べ（同じ8問）で Luna・Sol は竹内さんの文の 0.74〜0.80倍に短く切り、
 *   謝りを「全然大丈夫です」で受けた（q032・竹内さんの決まり KB 317c7a7c: 要望を言い直して謝った時は送ってくれた事への感謝で受ける・apology-ack の「とんでもございません」）
 */
export const WRITER_GPT_NOTE = [
  "【書き方の補い】",
  "① 文の長さは、手本の文や前にこちらが送った通と同じくらいにする。短くまとめすぎない（受け止め・お答え・お礼・次の一手を省かない）。",
  "② お客様が要望を言い直して謝った時・恐縮している時は「全然大丈夫です」で受けない。「とんでもございません😊！！」か、送って頂いた事・ご連絡頂いた事へのお礼で受ける。",
].join("\n");
/**
 * 2026-11-24 #670（統括役の頼み・試験だけ・EXAM_WRITER_LEN_HINT=on）: 長さの目安を数字で。竹内さんの返信（試験の問題の竹内さんの文 221通・返信／2段が正解の番）は
 *   1通 77字（下から25%）〜120字（中央）〜199字（上から25%）。問題ごとの答えの長さは渡さない（全体の目安だけ）
 */
export const WRITER_LEN_HINT = "【長さの目安】竹内さんの返信は1通 およそ80〜200字（真ん中は120字ほど）。お客様の通が長い・答える事が多い時は長めに、短いお礼への返しは短くてよい。";
/** 試験だけの書き手の言い添え（名前ごとに足す: EXAM_WRITER_GPT_NOTE=on・EXAM_WRITER_LEN_HINT=on）。無ければ null */
export function writerExamNotes(env: EnvLike): string | null {
  const on = (k: string) => (env[k] ?? "").trim().toLowerCase() === "on";
  const parts = [on("EXAM_WRITER_GPT_NOTE") ? WRITER_GPT_NOTE : null, on("EXAM_WRITER_LEN_HINT") ? WRITER_LEN_HINT : null].filter((x): x is string => !!x);
  return parts.length ? parts.join("\n") : null;
}
/** ブレインの出力の主な欄（11/24 の試験で DeepSeek・Sol がほぼ全部の答案で返した欄）。試験だけの言い添え EXAM_BRAIN_JSON_KEYS=on で使う */
export const BRAIN_OUTPUT_KEYS: readonly string[] = ["reply_mode", "action", "aix", "check_pattern", "reply_direction", "key_topics", "avoid_topics", "customer_questions", "next_steps", "turn_contract", "reason"];
/** ブレインの名札か（brain・brain_*。名前で Claude に固定した部品 *_claude は外す） */
export function isBrainRouteName(name: string | null | undefined): boolean {
  const n = String(name ?? "");
  return (n === "brain" || n.startsWith("brain_")) && !n.endsWith("_claude");
}
/** 返信の書き手の名札か（reply_generate・書く役の flash） */
export function isWriterRouteName(name: string | null | undefined): boolean {
  const n = String(name ?? "");
  return n === "reply_generate" || n === WRITER_FLASH_ACTION;
}
/** 2026-11-24 #670（統括役: Claude の費用は主に書き手）: 試験だけ、返信の書き手を回す相手（EXAM_WRITER_PROVIDER=openai・EXAM_WRITER_MODEL 既定 gpt-6.2-sol） */
export function examWriterTarget(env: EnvLike): ProviderTarget | null {
  if ((env.EXAM_WRITER_PROVIDER ?? "").trim().toLowerCase() !== "openai") return null;
  if (!isTestModeAllowed(env)) return null;
  const apiKey = (env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return { provider: "openai", endpoint: OPENAI_CHAT_ENDPOINT, apiKey, model: (env.EXAM_WRITER_MODEL ?? "").trim() || OPENAI_DEFAULT_MODEL };
}
/** 試験だけ: ブレインを回す相手（EXAM_BRAIN_PROVIDER=openai・テスト用の切り替えを効かせてよい環境だけ）。それ以外は null */
export function examBrainTarget(env: EnvLike): ProviderTarget | null {
  if ((env.EXAM_BRAIN_PROVIDER ?? "").trim().toLowerCase() !== "openai") return null;
  if (!isTestModeAllowed(env)) return null;
  const apiKey = (env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return { provider: "openai", endpoint: OPENAI_CHAT_ENDPOINT, apiKey, model: (env.EXAM_BRAIN_MODEL ?? "").trim() || OPENAI_DEFAULT_MODEL };
}
/**
 * 2026-12-29 作業員W1（台帳 #2064・統括役の許し 12/29「EXAM_CONDUCTOR_PROVIDER=openai（試験だけ・EXAM_BRAIN_PROVIDER と同じ形）は作ってよい」）:
 *   試験の入口の係（本番の予算の振り分けで係 conductor の名札＝conductor_intake）だけ、本番と同じ OpenAI のモデルへ回す。
 *   訳: 本番の入口は gpt-6.1-terra・試験（deepseek-all）は deepseek-v4-pro で、試験の脚の相手が入口だけ本番と食い違っていた。
 *   既定 off（名指しした脚だけ効く＝今までの OpenAI の脚の結果と混ぜない）。モデルは EXAM_CONDUCTOR_MODEL → 本番の係の表（LLM_BUDGET_ROLE_MODELS の conductor）→ BUDGET_ROLE_TABLE.conductor の順。
 *   審査の事情の網は今のまま先に効く（網に当たった入口の読みは LLM_TEST_ALLOW_INTAKE_OPENAI の道だけ・examRoleOa に入れない・DeepSeek には出さない）。本番（Vercel）では null。
 *   録音の鍵: scripts/lib/llm-cassette.ts の actionModelOverride が入口の名札に openai-conductor:<モデル> を足す（off の鍵は1字も変わらない）。
 *   限り: 積む前の費用の関所（scripts/lib/exam-cost-gate.ts）は、入口だけ OpenAI の脚（ブレイン・書き手は DeepSeek）を DeepSeek の依頼に数える（統括役 12/29: 今は直さない）。
 */
export function isExamConductorRouteName(name: string | null | undefined): boolean {
  return budgetRoleOf(name) === "conductor";
}
export function examConductorModelOf(env: EnvLike): string {
  return (env.EXAM_CONDUCTOR_MODEL ?? "").trim() || readBudgetConfig(env).models.conductor || BUDGET_ROLE_TABLE.conductor.model;
}
export function examConductorTarget(env: EnvLike): ProviderTarget | null {
  if ((env.EXAM_CONDUCTOR_PROVIDER ?? "").trim().toLowerCase() !== "openai") return null;
  if (!isTestModeAllowed(env)) return null;
  const apiKey = (env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return { provider: "openai", endpoint: OPENAI_CHAT_ENDPOINT, apiKey, model: examConductorModelOf(env) };
}
/**
 * 2026-12-31 作業員W2（台帳 #2097・竹内さんの答え 2415b490／KB 7149d0c6「回全体が OpenAI の試験では、審査の事情を含む材料も OpenAI に送ってよい」・
 *   統括役 12/30 23時台「#2097 は (1) で作ってください」「返信の入口が審査の事情で付けた blocked の番も、この答えの中に入ります」）:
 *   試験で回全体が OpenAI（ブレインも書き手も EXAM_*_PROVIDER=openai）の時だけ、審査の事情が元で Claude に戻され、試験の守りで止まっていた呼び出しを本番と同じ OpenAI のモデルへ回す。
 *   (網) 網に当たると止めていた4つの名札（EXAM_SCREEN_NET_ACTIONS・12/26 の frs-oa の3回で 37回止めた）→ 本番の振り分けの関数で決まるモデル（試験の側で新しい表は作らない）。
 *   (箱) 返信の入口が審査の事情だけで blocked にした番（箱の screeningOnlyBlocked・同じ3回で reply_generate の「申込以降の会話」26回）→
 *        書き手は試験の書き手・ブレインは試験のブレイン・ほかは本番と同じモデル。入口の係（conductor_*）は入口の道だけ（#2064）。
 *   変えない事: 申込以降そのもの（箱の印なし）・回全体が OpenAI でない試験（DeepSeek の回・ブレインだけ OpenAI の回・probe の組）・本番（testMode が null）は1字も変わらない。
 *     DeepSeek には決して出さない。本番に OpenAI の道が無い名札（スタッフが画面で待つ係・物件の読み 等）は今まで通り止める。新しい道の OpenAI が失敗しても Claude に戻さない。
 *   録音（統括役「録音の鍵に送り先を足してください（または録らない）」）: 新しい道の答えに印（examScreenRouteOf）を付け、試験の録音（scripts/lib/llm-cassette.ts）は録らない
 *     ＝後の DeepSeek の replay／probe の回が OpenAI の答えを引かない（止まるはずの番が答えを持たない）。
 *   試験: app/lib/__tests__/llm-alt-provider-exam-screen.test.ts（全部 OpenAI）・-partial（ブレインだけ OpenAI）・-prod（本番）
 */
export function examAllOpenai(cfg: Pick<AltProviderConfig, "testMode" | "examBrain" | "examWriter">): boolean {
  return !!cfg.testMode && cfg.examBrain?.provider === "openai" && cfg.examWriter?.provider === "openai";
}
/** (網) で本番と同じ OpenAI へ回す4つの名札（網に当たって止めていた物・書き手とブレインは今までの道 examRoleOa） */
export const EXAM_SCREEN_NET_ACTIONS: ReadonlySet<string> = new Set(["aix_desk_consult", "aix_desk_command", "final_check_anomaly_scan", "final_check_revision"]);
/** 本番でこの名札が OpenAI に回る時のモデル（予算の振り分けの表 → 無ければ線を越えた時の表）。本番に OpenAI の道が無い名札は null */
export function examProductionOpenaiModelOf(routeName: string | null | undefined, claudeModel: string | null | undefined, env: EnvLike): string | null {
  const bc = readBudgetConfig(env);
  const role = budgetRoleOf(routeName, { claudeModel: claudeModel ?? null, extra: bc.extra });
  if (role) return bc.models[role] ?? BUDGET_ROLE_TABLE[role].model;
  const ol = overLineRoleOf(routeName, { claudeModel: claudeModel ?? null, noClaudeFallback: !!routeName && NO_CLAUDE_FALLBACK_ACTIONS.has(routeName) });
  return ol ? overLineModelOf(ol, { models: bc.models, brainModel: env.BRAIN_OPENAI_MODEL ?? null }).model : null;
}
/** 宛先と鍵は試験の書き手の相手（OpenAI）から・モデルだけ替える */
function examOaTargetOf(cfg: Pick<AltProviderConfig, "examWriter">, model: string | null): ProviderTarget | null {
  return model && cfg.examWriter?.provider === "openai" ? { ...cfg.examWriter, model } : null;
}
/** (網) の相手: 回全体が OpenAI の試験で、4つの名札の時だけ（ほかは null） */
export function examScreenNetTarget(cfg: Pick<AltProviderConfig, "testMode" | "examBrain" | "examWriter">, routeName: string | null | undefined, claudeModel: string | null | undefined, env: EnvLike): ProviderTarget | null {
  if (!examAllOpenai(cfg) || !routeName || !EXAM_SCREEN_NET_ACTIONS.has(routeName)) return null;
  return examOaTargetOf(cfg, examProductionOpenaiModelOf(routeName, claudeModel, env));
}
/** (箱) の相手: 回全体が OpenAI の試験で、箱に審査の事情だけの印がある時だけ。書き手 → 試験の書き手・ブレイン → 試験のブレイン・入口の係 → null・ほか → 本番と同じモデル */
export function examScreenScopeTarget(cfg: Pick<AltProviderConfig, "testMode" | "examBrain" | "examWriter">, routeName: string | null | undefined, scope: Pick<DeepseekScope, "screeningOnlyBlocked"> | null | undefined, claudeModel: string | null | undefined, env: EnvLike): ProviderTarget | null {
  if (!examAllOpenai(cfg) || scope?.screeningOnlyBlocked !== true) return null;
  if (isWriterRouteName(routeName)) return cfg.examWriter ?? null;
  if (isBrainRouteName(routeName)) return cfg.examBrain ?? null;
  if (isExamConductorRouteName(routeName)) return null;
  return examOaTargetOf(cfg, examProductionOpenaiModelOf(routeName, claudeModel, env));
}
export type ExamScreenPath = "net" | "scope";
/** 網に当たった番の相手（書き手・ブレインは今までの道＝null）: (箱) の相手が先・無ければ (網) の相手・どちらも無ければ null（今まで通り止める） */
export function examScreenOtherOf(cfg: Pick<AltProviderConfig, "testMode" | "examBrain" | "examWriter">, routeName: string | null | undefined, scopeTarget: ProviderTarget | null, claudeModel: string | null | undefined, env: EnvLike): { target: ProviderTarget; path: ExamScreenPath } | null {
  if (isWriterRouteName(routeName) || isBrainRouteName(routeName)) return null;
  if (scopeTarget) return { target: scopeTarget, path: "scope" };
  const net = examScreenNetTarget(cfg, routeName, claudeModel, env);
  return net ? { target: net, path: "net" } : null;
}
/** 新しい道（網・箱）で OpenAI に回した答えの印（試験の録音が録らない・包みが返した Response そのものに付く） */
const examScreenRouteByRes = new WeakMap<Response, ExamScreenPath>();
export function examScreenRouteOf(res: Response): ExamScreenPath | null {
  return examScreenRouteByRes.get(res) ?? null;
}
/**
 * 2026-12-25 作業員W2（台帳 #1680・竹内さんの決め 12/24 KB 061d883d「OpenAI の枠が余りそうなら試験でも OpenAI を使ってよい」）:
 *   試験だけ（テスト用の切り替えの時だけ）、審査の事情の網に当たって Claude に行く（＝試験の歯止めで止まり、その問題が測れない・12/23 の晩は 88回）呼び出しを
 *   OpenAI の余りへ回す。DeepSeek には今まで通り出さない（網は残す）。失敗しても Claude には戻さない（試験の歯止め）。
 *   回数は積む前の関所（scripts/lib/exam-openai-spare.ts）が決めた EXAM_OPENAI_SPARE_MAX_CALLS まで（無い・0 なら回さない＝今と同じ）。
 *   入り切り EXAM_OPENAI_SPARE=on（既定 off）・モデル EXAM_OPENAI_SPARE_MODEL（既定 gpt-6.2-sol）。本番（Vercel）では isTestModeAllowed が false＝null
 */
export function examSpareTarget(env: EnvLike): ProviderTarget | null {
  if ((env.EXAM_OPENAI_SPARE ?? "").trim().toLowerCase() !== "on") return null;
  if (!isTestModeAllowed(env)) return null;
  const apiKey = (env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return { provider: "openai", endpoint: OPENAI_CHAT_ENDPOINT, apiKey, model: (env.EXAM_OPENAI_SPARE_MODEL ?? "").trim() || OPENAI_DEFAULT_MODEL };
}
let examSpareTaken = 0;
/** 余りの道を1回使ってよいか（使う時は数える）。上限 EXAM_OPENAI_SPARE_MAX_CALLS が無い・0 以下・使い切った時は false */
export function takeExamSpareCall(env: EnvLike): boolean {
  // 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「問題ごとに決まった送り先（main と on で同じ）」）: 名簿（EXAM_OPENAI_SPARE_PROBLEMS・"-" も）がある回は、
  //   名簿の問題の回か・1回の答えの上限の内かだけで決める（app/lib/exam-spare-problem.ts）。回数の数え（process ごと＝main と on で別）には戻らない
  if (spareAssignMode(env)) { if (!takeSpareProblemCall(env)) return false; examSpareTaken++; return true; }
  const max = Math.floor(Number((env.EXAM_OPENAI_SPARE_MAX_CALLS ?? "").trim()));
  if (!(max > 0) || examSpareTaken >= max) return false;
  examSpareTaken++;
  return true;
}
/** この実行で余りの道を使った回数（llm-test-harness の終わりの1行・試験の記録） */
export const examSpareCallsTaken = (): number => examSpareTaken;
/** 試験用: 数えを 0 に戻す */
export const resetExamSpareCallsForTest = (): void => { examSpareTaken = 0; };

/** DeepSeek 本家 API（OpenAI 互換）。Azure と同じ変換処理がそのまま使える */
export const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/v1/chat/completions";
/**
 * 2026-09-29 竹内「昨日かなり DeepSeek で API 費用を使った。更に節約できないか」— 記事の型「固定の長い前置きは DeepSeek のキャッシュ、
 *   毎回変わる短い入力（分類・仕分け・前処理）は Qwen Flash（最安）」の**作りだけ**（鍵が無いので動かさない・既定は OFF）。
 *   Alibaba Cloud Model Studio の国際版（シンガポール）・OpenAI 互換。モデルは qwen3.7-flash（公式料金 2026-09-29: 入力 $0.03／出力 $0.13 per 1M・32k 以下、
 *   暗黙のコンテキストキャッシュ命中は入力の 20%）。qwen3.8-flash は $0.15／$0.47 で DeepSeek flash と同等なので、判定・分類の用途は 3.7-flash。
 *   対象は本番7日で $8.7 の「前置きが短く毎回変わる入力だけ」の判定（resolve_area・suggest_next_action・reply_example_learn・recommend_templates・
 *   classify_condition…）。本文を書く物（返信・AIX）・ブレインは対象にしない。
 *   使い方: QWEN_API_KEY を入れ、LLM_ALT_ROUTES=resolve_area=qwen,suggest_next_action=qwen のように**名前ごと**に書く（"all" は作らない）。
 *   歯止め（自動返信・申込以降・時刻の線の印・失敗は Claude に戻す・記録）は DeepSeek と同じ出口を通る。
 *   ⚠ 思考の切り方が違う: DeepSeek は thinking:{type:"disabled"}、DashScope は enable_thinking:false（toOpenAIBody の thinkingStyle）
 *   ⚠ キャッシュの usage の形が違う: usage.prompt_tokens_details.cached_tokens（fromOpenAIResponse が cache_read に写す）
 */
export const QWEN_ENDPOINT = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions";
export const QWEN_DEFAULT_MODEL = "qwen3.7-flash";
/**
 * 文生成の既定は **deepseek-v4-pro**（2026-09-19 竹内「deepseek-v4-proで文生成した方が良いね V4.1よりも」）。
 *
 * 【なぜ安い方（deepseek-flash = V4.1-Flash）にしないか】
 *   AIX の文生成を実測（30日118回）で見積もると 今の Sonnet $8.46 → Pro $3.46 / Flash $0.78。
 *   **差は月 $2.7 しかない**ので、お客様に送る文の質を優先する方が合理的。
 *
 * 【正直な但し書き】
 *   deepseek-v4-pro は V4-Pro-0813 ＝ **V4 世代**で、deepseek-flash（V4.1）より半世代古い。
 *   「新しい方が良い」とは限らず、接客文のような含みのある文はモデルが大きい方が有利なことが多い、
 *   というのが Pro を選ぶ理由。実データで比べられるようになったら測り直す。
 */
export const DEEPSEEK_DEFAULT_MODEL = "deepseek-v4-pro";
/** もう一方（安いが小さい）。DEEPSEEK_MODEL で切り替えられる */
export const DEEPSEEK_FLASH_MODEL = "deepseek-flash";
export type EnvLike = Record<string, string | undefined>;

export type AltProviderConfig = {
  provider: AltProvider;
  /** 2026-11-25: OpenAI の使い方の表の版を名指し（予算の振り分けの個人情報の番の書き手・無ければ係の既定） */
  profileVersion?: string;
  /** Azure: chat/completions の完全な URL（api-version まで含む） */
  endpoint: string;
  apiKey: string;
  /** Azure: デプロイ名（DeepSeek-V4-Flash 等）／Bedrock: モデル ID */
  model: string;
  /** 切り替える経路。空なら無効 */
  actions: Set<string>;
  fallbackToAnthropic: boolean;
  /**
   * 自動返信オンの会話も切り替えるか。
   *
   * 2026-09-19 竹内「ここの自動返信の部分も慣れて問題なければ切り変えていくから、
   *   性質理解して穴を防げるようになったら切り替えていく方向性でいく形で」→ 既定 false で作った。
   *
   * 2026-09-21 竹内「自動返信の部分もDeepsheekに切り替える。そうすれば変にAPI消費することもないので」
   *   → **既定を true に反転**（竹内さんの判断）。
   *   ⚠ 環境変数では開けない（Vercel の環境変数は権限が無くて読み書きできない・403）。
   *     設計知見「環境変数は『入れれば動く』ではなく『入れなくても正しく動く』既定値にする」に従い、
   *     コードの既定を変える。戻す時は LLM_ALT_AUTO_SEND=off。
   *   ⚠ 切り替わるのは LLM_ALT_ACTIONS に書いてある経路だけ。ここは「自動返信だからという理由で
   *     止めるかどうか」の歯止めであって、対象を増やすものではない。
   *   ⚠ 申込以降（DRAFT_SKIP_STATUSES）の歯止めと、失敗時の Anthropic フォールバックはそのまま。
   */
  allowAutoSend: boolean;
  /**
   * テスト用の切り替え（llm-test-mode.ts・2026-09-26 竹内「この形でおこなう」）。
   * "deepseek-all" の時は、LLM_ALT_ACTIONS に書いていない呼び出しも**ブレイン以外は全部** DeepSeek に回し、失敗しても Claude に戻さない。
   * 本番（Vercel・NODE_ENV=production）では readTestMode が必ず null を返す＝常に null（今までどおり）。
   */
  testMode: LlmTestMode | null;
  /**
   * 2026-09-29 名前ごとの振り分け（LLM_ALT_ROUTES=resolve_area=qwen,classify_condition=deepseek）。
   * 書いた名前だけ、その相手（provider の鍵・モデル）に回す。鍵の無い相手は落とす（fail-closed）。空なら今までどおり LLM_ALT_ACTIONS だけ
   */
  routes: Map<string, AltProviderConfig>;
  /** 2026-11-24 #670: 試験だけ、ブレインの名札を回す相手（examBrainTarget） */
  examBrain?: ProviderTarget | null;
  /** 2026-11-24 #670: 試験だけ、返信の書き手の名札を回す相手（examWriterTarget） */
  examWriter?: ProviderTarget | null;
  /** 2026-12-29 作業員W1（#2064）: 試験だけ、入口の係の名札（conductor_intake）を回す相手（examConductorTarget） */
  examConductor?: ProviderTarget | null;
};

/** 相手（provider）ごとの宛先・鍵・モデル。欠けていれば null */
export type ProviderTarget = { provider: AltProvider; endpoint: string; apiKey: string; model: string };

/** 環境変数から相手（provider）ごとの宛先・鍵・モデルだけを読む（純関数）。欠けていれば null */
export function readProviderTarget(env: EnvLike, provider: string): ProviderTarget | null {
  const p = (provider ?? "").trim().toLowerCase();
  if (p === "azure") {
    const endpoint = (env.AZURE_AI_ENDPOINT ?? "").trim();
    const apiKey = (env.AZURE_AI_KEY ?? "").trim();
    const model = (env.AZURE_AI_MODEL ?? "").trim();
    if (!endpoint || !apiKey || !model) return null;
    return { provider: "azure", endpoint, apiKey, model };
  }
  if (p === "bedrock") {
    const region = (env.BEDROCK_REGION ?? "").trim();
    const model = (env.BEDROCK_DEEPSEEK_MODEL_ID ?? "").trim();
    if (!region || !model || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) return null;
    return { provider: "bedrock", endpoint: region, apiKey: "", model };
  }
  if (p === "deepseek") {
    const apiKey = (env.LLM_ALT_DEEPSEEK_KEY ?? env.DEEPSEEK_API_KEY ?? "").trim();
    const model = (env.DEEPSEEK_MODEL ?? DEEPSEEK_DEFAULT_MODEL).trim();
    if (!apiKey || !model) return null;
    return { provider: "deepseek", endpoint: DEEPSEEK_ENDPOINT, apiKey, model };
  }
  if (p === "openai") {
    const apiKey = (env.OPENAI_API_KEY ?? "").trim();
    const model = (env.OPENAI_MODEL ?? OPENAI_DEFAULT_MODEL).trim();
    if (!apiKey || !model) return null;
    return { provider: "openai", endpoint: OPENAI_CHAT_ENDPOINT, apiKey, model };
  }
  if (p === "qwen") {
    // 鍵は QWEN_API_KEY だけ（DEEPSEEK_API_KEY を流用しない＝別の会社）。無ければ何もしない
    const apiKey = (env.QWEN_API_KEY ?? "").trim();
    const model = (env.QWEN_MODEL ?? QWEN_DEFAULT_MODEL).trim();
    const endpoint = (env.QWEN_ENDPOINT ?? QWEN_ENDPOINT).trim();
    if (!apiKey || !model || !endpoint) return null;
    return { provider: "qwen", endpoint, apiKey, model };
  }
  return null;
}

/**
 * LLM_ALT_ROUTES（"resolve_area=qwen,suggest_next_action=qwen"）を読む（純関数）。
 * 形が崩れた項目・知らない相手・鍵の無い相手は落とす。"all"・"*" は受け付けない（全部いっぺんに替えない）。
 * 返す値は 名前 → 相手
 */
export function readAltRoutes(env: EnvLike): Map<string, ProviderTarget> {
  const out = new Map<string, ProviderTarget>();
  const raw = (env.LLM_ALT_ROUTES ?? "").trim();
  if (!raw) return out;
  for (const part of raw.split(",")) {
    const [nameRaw, provRaw] = part.split("=");
    const name = (nameRaw ?? "").trim();
    const prov = (provRaw ?? "").trim().toLowerCase();
    if (!name || !prov || name === "all" || name === "*") continue;
    // 本文・ブレイン・物件の読み取りは名前ごとの振り分けでも回さない（isAltRouteDenied）
    if (isAltRouteDenied(name)) { console.warn(`[llm-alt] LLM_ALT_ROUTES の ${name} は振り分けられない名前なので無視`); continue; }
    const target = readProviderTarget(env, prov);
    if (!target) continue;
    out.set(name, target);
  }
  return out;
}

/**
 * 名前ごとの振り分け（LLM_ALT_ROUTES）に書けない名前（2026-09-29 検証の反証: 旧は brain 以外を何でも通し、
 * 鍵を入れた日に `reply_generate=qwen` の1行でお客様への本文の相手が替わった）。
 *   ・お客様に届く本文: 返信生成（reply_generate）・AIX テンプレ生成（aix_template）・AIX の本文（AIX_PICKERS の全種類と property_send_* 等の派生）
 *   ・ブレイン（brain / brain_*・2026-09-23 竹内「毎回の分析もクロード」）
 *   ・物件の判断・読み取り（NO_CLAUDE_FALLBACK_ACTIONS＝DeepSeek 直・Qwen には回さない）
 * 振り分けてよいのは判定・分類・前処理（resolve_area・suggest_next_action・classify_condition・recommend_templates・reply_example_learn 等）だけ
 */
export function isAltRouteDenied(name: string): boolean {
  const n = (name ?? "").trim();
  if (!n) return true;
  if (n === "reply_generate" || n === WRITER_FLASH_ACTION || n === "aix_template" || n === AIX_BRAIN_ACTION) return true;
  if (n === "brain" || n.startsWith("brain_")) return true;
  if (NO_CLAUDE_FALLBACK_ACTIONS.has(n)) return true;
  for (const aix of Object.keys(AIX_PICKERS)) if (n === aix || n.startsWith(`${aix}_`)) return true;
  return false;
}

/**
 * ブレインの部品ごとの DeepSeek のスイッチ（2026-10-15 竹内「核となるブレインはアンソロピック（Claude）に。核じゃない所を DeepSeek にする。
 *   個人情報は渡さないのを徹底。そうすれば質は落ちずに費用が下がる」）。
 * 核（Claude のまま・ここに載せない）: 今の番の判断 brain_fresh・会話全体の分析 brain_full・戦略の層 brain_strategy（毎回の判断の前提に入る）・
 *   追加の調査の2回目（判断を差し替える）・定期見直し brain-sweep（判断の取りこぼしを拾う＝同じ brain_fresh／brain_full）・お客様の要約 customer_summary（ブレインに「必ず読むこと」で入る）。
 * 載せる物は「今の番の判断に直接は効かない」と確かめた物だけ。既定は全部 off（Claude）＝比べて差が無いと確かめた物だけ既定を on にする。
 *   brain_checkpoint（セーブデータ）: 10/15 に比べた（scripts/compare-checkpoint-deepseek.ts・5会話）。創作は Claude・DeepSeek とも0だが、
 *     Claude が残した数字の 19%／34%（同じ入力の1回目／2回目）を DeepSeek は落とす＝『永久保持』の事実が消える → 既定 off のまま。
 *   回るのは時刻の線が「全部渡してよい（申込の記録が無い）」会話だけ（maybeCreateCheckpoint が印を付ける・それ以外は Claude）。
 * env の値 "on" で回す・"off" で止める（無ければ def）。
 */
export const BRAIN_DS_PARTS: Readonly<Record<string, { env: string; def: "on" | "off" }>> = {
  brain_checkpoint: { env: "BRAIN_DS_CHECKPOINT", def: "off" },
};
/** on になっているブレインの部品の名札 */
export function brainDsPartsOn(env: EnvLike = process.env): string[] {
  return Object.entries(BRAIN_DS_PARTS)
    .filter(([, p]) => ((env[p.env] ?? p.def).trim().toLowerCase() || p.def) === "on")
    .map(([name]) => name);
}

/**
 * 環境変数から設定を読む。欠けていたら null（＝何もしない）。
 *   LLM_ALT_PROVIDER=azure
 *   AZURE_AI_ENDPOINT=https://<リソース名>.services.ai.azure.com/openai/v1/chat/completions
 *   AZURE_AI_KEY=...
 *   AZURE_AI_MODEL=DeepSeek-V4-Flash   ← Foundry の「デプロイ名」（モデル名とは別物）
 *   LLM_ALT_ACTIONS=property_send,condition_hearing   ← 切り替える経路だけを書く
 *
 * ⚠ エンドポイントは「openai/v1」の経路（api-version を付けない・暗黙のバージョン管理）。
 *   2026-09-19 に Microsoft Learn で確認。古い「models/chat/completions?api-version=...」も
 *   まだ動くが、api-version を書き間違えると 404 になるので v1 の方を使う。
 *   .openai.azure.com と .services.ai.azure.com のどちらのホストでも同じものを指す。
 *   鍵は Authorization: Bearer でも api-key でも通るので、下の callAzure は両方を送っている。
 */
/**
 * 2026-11-03 作業員6（統括「env の値を読まずに、夜の一括の読み用の既定の名札をコードで足す」）:
 *   夜の cron の一括の読み（下読み・解剖）だけを、既定で DeepSeek に回す名札の一覧。env の LLM_ALT_ACTIONS と合わせて使う
 *   （BRAIN_DS_PARTS と同じ扱い＝主の相手が無ければ DeepSeek 本家）。本番の返信の名札（reply_compose_intent 等）は入れない（比べの後に決める）。
 *   外す: LLM_ALT_BATCH_DEFAULT=off（全部）／LLM_ALT_BATCH_EXCLUDE=名札,名札（一部）。出口の alt-pii-gate はいつも通り通る。
 */
export const BATCH_ALT_DEFAULT_ACTIONS: readonly string[] = ["reply_anatomy"];
export function batchAltDefaultActions(env: EnvLike = process.env): string[] {
  if ((env.LLM_ALT_BATCH_DEFAULT ?? "").trim().toLowerCase() === "off") return [];
  const ex = new Set((env.LLM_ALT_BATCH_EXCLUDE ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  return BATCH_ALT_DEFAULT_ACTIONS.filter((a) => !ex.has(a));
}

export function readAltConfig(env: EnvLike = process.env): AltProviderConfig | null {
  // 2026-09-26 テスト用の切り替え（LLM_TEST_MODE=deepseek-all）。本番（Vercel・NODE_ENV=production）では必ず null＝下は今までと同じ
  const testMode = readTestMode(env);
  // テスト用の切り替えだけで LLM_ALT_PROVIDER が無い時は DeepSeek 本家（鍵は LLM_ALT_DEEPSEEK_KEY / DEEPSEEK_API_KEY）
  // 2026-09-29 名前ごとの振り分け（LLM_ALT_ROUTES）。LLM_ALT_PROVIDER が無くても、振り分けだけで有効になる（最初の相手を主にする）
  const routeTargets = readAltRoutes(env);
  const firstRouteProvider = routeTargets.size > 0 ? [...routeTargets.values()][0].provider : "";
  const explicitProvider = (env.LLM_ALT_PROVIDER ?? "").trim().toLowerCase();
  // 2026-10-15 (b): 最後の Claude の時に最終チェックの一部だけ DeepSeek に回す切り替え（LLM_TEST_FINAL_CHECK_CLAUDE・本番では常に false）
  const finalSel = finalCheckSelective(env);
  // 2026-10-15 ブレインの部品ごとのスイッチ（BRAIN_DS_PARTS・既定 off）。on の部品は LLM_ALT_ACTIONS に書いたのと同じ扱い（主の相手が無ければ DeepSeek 本家）
  const partsOn = brainDsPartsOn(env);
  const provider = explicitProvider || (testMode || finalSel || partsOn.length ? "deepseek" : "") || firstRouteProvider;
  const actionsRaw = [(env.LLM_ALT_ACTIONS ?? "").trim(), ...partsOn].filter(Boolean).join(",");
  // 2026-11-24 #670: 別クラウドの設定が何も無くても、予算の振り分け（LLM_BUDGET_ROUTE）が on/shadow で OpenAI の鍵があれば包みを入れる（主の相手は OpenAI・actions は空＝予算の決まりの名札だけ回る）
  const budgetOnly = !actionsRaw && !testMode && !finalSel && routeTargets.size === 0 && !explicitProvider && (env.LLM_BUDGET_ROUTE ?? "").trim().toLowerCase() !== "off"; // 2026-11-25 既定 on
  if (budgetOnly) { const oa = readProviderTarget(env, "openai"); return oa ? { ...oa, actions: new Set<string>(), fallbackToAnthropic: true, allowAutoSend: false, testMode: null, routes: new Map() } : null; }
  if (!actionsRaw && !testMode && !finalSel && routeTargets.size === 0) return null;
  // 2026-09-29 検証の反証: 主の相手（LLM_ALT_PROVIDER）もテスト用の切り替えも無く**振り分けだけ**の時は、主は無い（振り分けた名前だけ回す）。
  //   旧は最初の振り分けの相手が主になり、LLM_ALT_ACTIONS=reply_generate が残っていると本文が Qwen に行った（PROVIDER 無しなら旧来は null＝Claude）
  const routesOnly = !explicitProvider && !testMode && !finalSel;
  const envActionsRaw = (env.LLM_ALT_ACTIONS ?? "").trim();
  if (routesOnly && envActionsRaw) console.warn("[llm-alt] LLM_ALT_PROVIDER が無いので LLM_ALT_ACTIONS は効かない（振り分け LLM_ALT_ROUTES の名前だけ回す）");
  //   主の相手が無い時、部品のスイッチは効く（部品の名前だけ）・LLM_ALT_ACTIONS は今までどおり効かない
  const actions = routesOnly ? new Set<string>(partsOn) : new Set(actionsRaw.split(",").map((s) => s.trim()).filter(Boolean));
  if (actions.size === 0 && !testMode && !finalSel && routeTargets.size === 0) return null;
  // 2026-09-23 竹内「これなら質落ちるから毎回の分析もクロードの方が良いね」:
  //   ブレインは**毎回の分析（brain_fresh）も会話全体の分析（brain_full）も Claude のまま**。既定では回さない。
  //   一度 DeepSeek に回して実測した結果（scripts/shadow-brain-deepseek.ts・10会話・同じ入力で両方を走らせた）:
  //     ・Claude との一致は action 9/10・段階 10/10・返信モード 9/10。費用は 1回 $0.054 → $0.007。
  //     ・しかし **DeepSeek 自身の揺れの方が大きい**（同じ入力の2回目との自分同士の一致 action 7/10・intent 4/10。
  //       Claude は 9/10・8/10）。一致率90%は実力差ではなく揺れの幅の中だった。
  //     ・返信の方向に **していない約束を書く**（家賃交渉を確認する／物件を仮押さえ 等）。竹内さんの
  //       「成約データにない創作文を入れない」に反する。一致率はこの壊れ方を一切捕まえない。
  //     ・返信の方向が空で返る回があった（10件中1件）。
  //   → 質を優先して Claude に戻す。試す時だけ LLM_ALT_ACTIONS に brain_fresh を書く（影の比較スクリプトはこれを使う）。
  //   詳しい数字は memory/dept_line_reply.md、判断の型は設計知見「モデルを替える前に『揺れ』を測る」
  const fallbackToAnthropic = (env.LLM_ALT_FALLBACK ?? "on") !== "off";
  // 2026-09-21 竹内「自動返信の部分もDeepsheekに切り替える」→ 既定 on。戻す時は LLM_ALT_AUTO_SEND=off
  const allowAutoSend = (env.LLM_ALT_AUTO_SEND ?? "on").trim().toLowerCase() !== "off";
  // 相手ごとの宛先・鍵・モデルは readProviderTarget（azure / bedrock / deepseek / qwen）。主の相手が欠けていれば null（今までどおり）
  const main = readProviderTarget(env, provider);
  if (!main) return null;
  // 名前ごとの振り分けの相手は、主と同じ歯止め（fallback・自動返信・testMode）を持ち、actions は空・routes は持たない
  const routes = new Map<string, AltProviderConfig>();
  for (const [name, target] of routeTargets) {
    routes.set(name, { ...target, actions: new Set<string>(), fallbackToAnthropic, allowAutoSend, testMode, routes: new Map() });
  }
  // 2026-11-03 夜の一括の読みの既定の名札（batchAltDefaultActions）は、別クラウドの設定がある時だけ足す（無い時は今までどおり null＝回さない・
  //   主の相手や null の判定は変えない＝ほかの名札の振り分けは1つも変わらない）
  for (const a of batchAltDefaultActions(env)) actions.add(a);
  const examBrain = testMode ? examBrainTarget(env) : null;
  const examWriter = testMode ? examWriterTarget(env) : null;
  const examConductor = testMode ? examConductorTarget(env) : null;
  return { ...main, actions, fallbackToAnthropic, allowAutoSend, testMode, routes, ...(examBrain ? { examBrain } : {}), ...(examWriter ? { examWriter } : {}), ...(examConductor ? { examConductor } : {}) };
}

/** 参考（2026-09-19 の判断・readProviderTarget に移した）:
  // DeepSeek 本家。OpenAI 互換なので Azure と同じ変換（toOpenAIBody / fromOpenAIResponse）で通る。
  // 既に DEEPSEEK_API_KEY が物件評価・駅名解決で使われているので、鍵はそれを流用する。
  //
  // 2026-09-19 竹内「deepseek-v4-proで文生成した方が良いね」→ 既定は deepseek-v4-pro。
  //   料金（1M あたり・混雑時は倍）
  //     deepseek-v4-pro : 一致 $0.022 / 不一致 $0.66 / 出力 $1.98
  //     deepseek-flash  : 一致 $0.003 / 不一致 $0.15 / 出力 $0.6（V4.1・1M コンテキスト）
  //   ※ 旧称の deepseek-chat も通るが、どの版かが名前から分からないので既定にしない
  //
  // 鍵は LLM_ALT_DEEPSEEK_KEY が優先、無ければ DEEPSEEK_API_KEY。
  // 2026-09-19 竹内「AIX用と返信用分けた方が良いかな？」:
  //   DEEPSEEK_API_KEY は既に物件評価・駅名解決が使っており、そのまま使うと費用が混ざる。
  //   DeepSeek のキャッシュはアカウント単位なので**鍵を分けてもキャッシュは共有される**（分けて損がない）。
 */

/** この名前の呼び出しを実際に受ける相手（名前ごとの振り分けがあればそれ・無ければ主） */
export function targetConfigFor(cfg: AltProviderConfig, routeName: string | null): AltProviderConfig {
  // 2026-11-24 #670: 試験だけ、ブレインの名札は EXAM_BRAIN_PROVIDER の相手（OpenAI）
  if (cfg.examBrain && isBrainRouteName(routeName)) return { ...cfg, ...cfg.examBrain, routes: new Map() };
  if (cfg.examWriter && isWriterRouteName(routeName)) return { ...cfg, ...cfg.examWriter, routes: new Map() };
  // 2026-12-29 作業員W1（#2064）: 試験だけ、入口の係の名札は EXAM_CONDUCTOR_PROVIDER の相手（OpenAI・本番と同じ係のモデル）
  if (cfg.examConductor && isExamConductorRouteName(routeName)) return { ...cfg, ...cfg.examConductor, routes: new Map() };
  const base0 = (routeName && cfg.routes?.get(routeName)) || cfg;
  // 2026-10-21 書く役の flash（writer-flash-scenes.ts・WRITER_FLASH_SCENES）: 名札 reply_generate_flash は同じ DeepSeek の鍵で flash のモデルに送る
  // 2026-10-22 AIX のブレイン（指揮官・実行役・aix-brain.ts）も DeepSeek の時は flash（伏せた材料だけ・申込以降／審査の事情は入口で Claude に固定）
  const base = (routeName === WRITER_FLASH_ACTION || routeName === AIX_BRAIN_ACTION) && base0.provider === "deepseek" ? { ...base0, model: DEEPSEEK_FLASH_MODEL } : base0;
  // 2026-10-18 試験だけ（flash の書く役の調べ）: 名札ごとの DeepSeek のモデル。テスト用の切り替え（testMode）の時だけ効く＝本番は今まで通り
  const ov = cfg.testMode && base.provider === "deepseek" ? testDeepseekModelOverride(process.env, routeName) : null;
  return ov && ov !== base.model ? { ...base, model: ov } : base;
}

/**
 * 2026-10-18 竹内さん「flash の特徴に合わせていないのが原因では」を確かめる道具（試験だけ）:
 *   LLM_TEST_DS_MODEL_BY_ACTION="reply_generate=deepseek-flash,final_check_*=deepseek-flash" … 書いた名札だけ DeepSeek のモデルを替える（末尾 * は前方一致）。
 *   ブレインは既定（pro）のまま＝録音の再生で同じ判断に固定し、下書きを書く役だけを flash と pro で比べる。
 *   テスト用の切り替え（LLM_TEST_MODE＝本番では必ず無い）の時だけ読む。本番の既定は変えない。
 */
export function testDeepseekModelOverride(env: EnvLike, routeName: string | null): string | null {
  const raw = (env.LLM_TEST_DS_MODEL_BY_ACTION ?? "").trim();
  if (!raw || !routeName || !readTestMode(env)) return null;
  for (const part of raw.split(",")) {
    const [k, v] = part.split("=").map((x) => (x ?? "").trim());
    if (!k || !v) continue;
    if (k.endsWith("*") ? routeName.startsWith(k.slice(0, -1)) : routeName === k) return v;
  }
  return null;
}

/**
 * この名札が DeepSeek に回る時のモデル名（回らない・DeepSeek 以外なら null）。
 * 2026-10-18 書く役を flash に合わせる直し（generate-reply の flash-writer）が「今の書く役は flash か」を見るのに使う。
 */
export function altDeepseekModelFor(action: string, opts: { postApply?: boolean; autoSend?: boolean } = {}, env: EnvLike = process.env): string | null {
  if (opts.postApply) return null;
  const cfg = readAltConfig(env);
  if (!cfg) return null;
  if (opts.autoSend && !cfg.allowAutoSend) return null;
  const route = resolveRouteName(action, null);
  if (!shouldRouteAlt(cfg, route)) return null;
  const t = targetConfigFor(cfg, route);
  return t.provider === "deepseek" ? t.model : null;
}

/**
 * この呼び出しを別クラウドに回すか。
 * action は呼び出し側が付ける x-sumora-llm-action。返信生成・ブレインは action を持たないので、
 * system プロンプトの先頭で見分けて仮の名前を割り当てる（下の resolveRouteName）。
 */
/**
 * 物件の判断・読み取りの action（2026-09-25 竹内「分析 DeepSeek で必ず行う。クロードに切り替えない。物件判断のところ」）。
 * 今は全部 vision-alt-provider.callDeepSeekRead で直接 DeepSeek を呼び、この fetch の包みは通らない。
 * 将来この名札で Anthropic 宛てに書かれても、別クラウドに回した後は**失敗しても・変換できなくても Claude に倒さない**（LLM_ALT_FALLBACK に関係なく）。
 * お客様への返信（reply_generate）・AIX の本文（property_send / property_recommendation 等）・ブレインは入れない（今のまま）
 */
export const NO_CLAUDE_FALLBACK_ACTIONS: ReadonlySet<string> = new Set([
  "property_rank", "pickup_image_analysis", "pickup_image_analysis_auto", "condition_summary",
  "property_brain_image", "property_image_detail", "property_image_read",
  // 2026-09-25 検索の点検の見立て（search-audit-diagnose.ts・竹内「DeepSeek の API で行う」）
  "search_audit",
  // 2026-11-04 AIX の統括・逆向きの相談（設計から DeepSeek だけ・Claude に倒さない）
  "aix_desk_command", "aix_desk_consult",
]);
/** 2026-11-04 統括役: AIX の統括と逆向きの相談は、DeepSeek が主の相手なら LLM_ALT_ACTIONS に書かなくても DeepSeek に回す（env の LLM_ALT_ACTIONS は Secret で、書き直すと他の回し先が全部消えるため・本番で一度も動いていなかった） */
export const DESK_DEEPSEEK_ACTIONS: ReadonlySet<string> = new Set(["aix_desk_command", "aix_desk_consult"]);

export function shouldRouteAlt(cfg: AltProviderConfig | null, routeName: string | null, systemHead: string | null = null): boolean {
  if (!cfg || !routeName) return false;
  // 2026-11-24 #670: 試験だけ、ブレインの名札を OpenAI に（examBrainTarget）
  if (cfg.examBrain && isBrainRouteName(routeName) && isTestModeAllowed(process.env)) return true;
  if (cfg.examWriter && isWriterRouteName(routeName) && isTestModeAllowed(process.env)) return true;
  if (cfg.examConductor && isExamConductorRouteName(routeName) && isTestModeAllowed(process.env)) return true; // 2026-12-29 作業員W1（#2064）: 入口の係
  // 2026-11-24 #670（統括役の許し・Claude $1 まで）: 試験だけ、返信の書き手を本番と同じ Claude で（EXAM_WRITER_PROVIDER=claude・LLM_TEST_ALLOW_CLAUDE に名札が要る）
  if (isWriterRouteName(routeName) && (process.env.EXAM_WRITER_PROVIDER ?? "").trim().toLowerCase() === "claude" && cfg.testMode && isTestModeAllowed(process.env)) return false;
  if (cfg.actions.has(routeName)) return true;
  // 2026-10-21 書く役の flash: 返信生成（reply_generate）を DeepSeek に回している時だけ、同じ門で回す（Claude の構成なら回さない）
  if (routeName === WRITER_FLASH_ACTION) return cfg.provider === "deepseek" && cfg.actions.has("reply_generate");
  // 2026-10-22 AIX のブレイン（AIX_BRAIN でそのボタンが入っている時だけ呼ばれる・既定＝内覧日調整だけ）: DeepSeek が主の相手なら flash に回す（入口が申込以降・審査の事情・時刻の線を Claude に固定し、名前を伏せてから呼ぶ）
  if (routeName === AIX_BRAIN_ACTION) return cfg.provider === "deepseek";
  if (DESK_DEEPSEEK_ACTIONS.has(routeName)) return cfg.provider === "deepseek";
  // 2026-09-29 名前ごとの振り分け（LLM_ALT_ROUTES）に書いた名前
  if (cfg.routes?.has(routeName)) return true;
  // 2026-09-23: ブレインは層で名札を分けた（brain_fresh / brain_full）。設定に古い "brain" と書いてあれば両方を指す
  if (routeName.startsWith("brain_") && cfg.actions.has("brain")) return true;
  // 2026-10-15 (b): 最後の Claude でも、LLM_TEST_FINAL_CHECK_CLAUDE に書いていない最終チェックは DeepSeek（本番では常に false）
  if (finalCheckToDeepseek(process.env, routeName)) return true;
  return routedByTestMode(cfg, routeName, systemHead);
}

/**
 * テスト用の切り替え（LLM_TEST_MODE=deepseek-all）**だけ**が理由で回すか。
 * 2026-10-01 からブレイン（brain_fresh / brain_full / 戦略の整理 / セーブデータ / 取り直し）も対象（llm-test-mode.isTestModeTarget の説明）。
 * 鍵を重ねる: 設定を読んだ時（readTestMode）＋ここで実行中の環境をもう一度（isTestModeAllowed(process.env)）。
 */
export function routedByTestMode(cfg: AltProviderConfig | null, routeName: string | null, systemHead: string | null = null): boolean {
  if (!cfg?.testMode || !routeName) return false;
  if (!isTestModeAllowed(process.env)) return false;
  return isTestModeTarget(cfg.testMode, routeName, systemHead);
}

/**
 * 切り替えの単位になる名前を決める。
 *   ・x-sumora-llm-action があればそれ（AIX の種類。AIX は名札を持っている）
 *   ・無ければ system の先頭で見分ける（返信生成とブレインは名札を持たないため）
 *
 * 2026-09-19 竹内の方針: 返信文 → 分類 → ブレイン の順に替える。名前を分けないと順番に替えられない。
 *
 * ⚠ 見分けの語は**実際のプロンプトの文面**に依存する。文面を変えると判定が外れて
 *   「気づかないうちに対象が変わる」（設計知見「静かに壊れる」）。
 *   → 語を定数にして、テストが実ファイル（line-reply-prompts.ts / brain-core.ts / route.ts）と
 *     照合する。プロンプトの冒頭を変えたらテストが落ちる。
 *
 * 2026-09-19 実データで見つけた誤判定: AIX テンプレート生成（/api/aix-template-generate）も
 *   「【指示の優先順位…」で始まるので、「指示の優先順位」だけで見ると**返信文と混ざる**。
 *   返信文の方は続きが「ハードゲート」、テンプレ生成は「ハルシネーション絶対禁止」なのでそこで分ける。
 */
export const ROUTE_MARKERS = {
  /** 返信生成（/api/generate-reply）の system 先頭。priorityOrderNote の1行目 */
  reply_generate: "ハードゲート",
  /** ブレイン（次の1アクション／会話全体の戦略） */
  brain: ["スモラAI", "会話全体の戦略"],
  /** AIX テンプレート生成（返信文とは別物・当面は替えない） */
  aix_template: "ハルシネーション絶対禁止",
} as const;

/**
 * 自動返信オンの会話の下書きか（呼び出し側が x-sumora-llm-auto-send: 1 を付ける）。
 * 2026-09-19 竹内「自動返信モードのお客さんの返信はクロードのAPI使う形でいく」。
 * **この印がある呼び出しは、LLM_ALT_ACTIONS に何を書いていても Claude のまま**（人の目を通さずに送るため）。
 */
export function isAutoSendCall(headers: Headers): boolean {
  const v = (headers.get(LLM_AUTO_SEND_HEADER) ?? "").trim();
  return v === "1" || v.toLowerCase() === "true";
}
/**
 * 2026-12-25 作業員W1（台帳 #1679・統括役 12/24 夜「OpenAI が線に近づいた時に止める順は、裏の比べ→試験→本番（本番は最後まで残す）」）:
 *   試験で OpenAI に送る番は、OpenAI の使用が試験の線（枠×(止める割合−0.05)・budget-over-line.openaiStopAtUsdFor）に届いたら送らない（理由の文を返す）。
 *   使用額が読めない時は null（今まで通り送る・試験の前の関所は #1680）。
 *   手元の試験の env には本番の OpenAI の枠と区切りが無い＝本番が毎時書く控えの1行（枠・止める割合つき・examBudgetNow）だけを読む。
 *   月の行（llm_usage_logs）は読まない＝試験の作業ごとに最大5万行の読みを出さない（12/25 の試しで手元の鍵 12/01 と本番の 12/10 が合わず控えが使えなかった）
 */
async function examOpenaiStopWhy(): Promise<string | null> {
  try {
    const [{ examBudgetNow }, { supabase }, ol] = await Promise.all([import("./llm-budget-route-server"), import("./supabase-server"), import("./budget-over-line")]);
    // 2026-12-29 作業員W2（#2037 (A3)）: 控えの1行は本当の今に書かれる＝本当の今で比べる（試験の時計の仮の今だと控えが「先の時刻」で null＝止めなかった・12/27 から）。
    //   この関数を呼ぶのは試験の間だけ（cfg.testMode）・本番は試験の時計が無い＝Date.now() と同じ値
    const eb = await examBudgetNow(supabase, examRealNowMs());
    if (!eb) return null;
    return ol.examOpenaiStopReason(eb.openaiUsd, ol.openaiStopAtUsdFor("exam", { allowanceUsd: eb.allowanceUsd, stopShare: eb.stopShare }, process.env));
  } catch { return null; }
}

/**
 * 申込以降の会話か（呼び出し側が x-sumora-llm-post-apply: 1 を付ける）。
 * 2026-09-19 竹内「申込以降は渡さなくて大丈夫、申込までのツールなので」
 *   申込フェーズ以降は個人情報（本人確認書類・申込書・勤務先・年収・保証人）が集中するうえ、
 *   このツールの仕事は申込までなので、別クラウドに回す必要がそもそも無い。
 * **この印がある呼び出しは、LLM_ALT_ACTIONS に何を書いていても Claude のまま**（スイッチは用意しない）。
 */
export function isPostApplyCall(headers: Headers): boolean {
  const v = (headers.get(LLM_POST_APPLY_HEADER) ?? "").trim();
  return v === "1" || v.toLowerCase() === "true";
}

/**
 * 「DeepSeek に渡す時刻の線」の二重の鍵（純関数）。2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、切り替えたところ以降渡せば個人情報防げる」
 *   入口（返信生成・AIX）が線（post-apply.ts deepseekSafeCutoff）で材料を切り、印（ヘッダ x-sumora-llm-deepseek-cutoff か deepseek-scope の箱）を置く。
 *   出口はその印を見る:
 *     blocked                          … 回さない（申込中・判定が読めない・線より前の発言への返信）
 *     会話の呼び出し（会話 ID・箱あり）で印なし … 回さない（線を引かずに来た呼び出し＝入口の取りこぼし）
 *     会話の無い呼び出し（物件の読み取り等）   … 今までどおり
 */
export type CutoffGate = "route" | "claude:blocked" | "claude:no_mark";
export function cutoffGateDecision(o: { conversationId: string | null; inScope: boolean; mark: CutoffMark | null }): CutoffGate {
  if (o.mark?.kind === "blocked") return "claude:blocked";
  if ((o.conversationId || o.inScope) && !o.mark) return "claude:no_mark";
  return "route";
}

/** 出口の網に当てる本文（system と messages の文字だけ・画像は含まない） */
export function altBodyText(body: AnthropicBody): string {
  const parts: string[] = [flattenContent(body.system) ?? ""];
  for (const m of body.messages ?? []) parts.push(flattenContent(m.content) ?? "");
  return parts.join("\n");
}

/**
 * 状態が「申込以降」か。判定は conversation-status.DRAFT_SKIP_STATUSES を正とする
 * （同じ事実を2か所に置かない。あちらは「自動下書きを作らない状態」で、集合は同じ）。
 */
export function isPostApplyStatus(status: string | null | undefined): boolean {
  return DRAFT_SKIP_STATUSES.has((status ?? "").trim());
}

/**
 * この呼び出しは今の設定で別クラウドに回るか。**呼び出し側が「マスクするか」を決めるために使う**。
 *
 * 2026-09-19 竹内「お客さんの本名や電話番号は絶対にマスキングするように」:
 *   マスクは外に出す時だけ掛ける。Claude に行く時は1バイトも変えない
 *   （常にマスクすると、今まで積み上げた品質が全経路で一度に変わってしまう）。
 * fetch の出口（下の歯止め）と同じ条件をここでも見るので、判断がズレない。
 */
export function willRouteAlt(
  action: string | null,
  opts: { postApply?: boolean; autoSend?: boolean } = {},
  env: EnvLike = process.env,
): boolean {
  if (opts.postApply) return false;
  // 2026-12-06 作業員A（竹内さんの決め 12/06 21時台・BRAIN_SHADOW_PROVIDER 既定 off）: 影の比べの DeepSeek の流れでは全部 DeepSeek に回る
  //   ＝brain-core が DeepSeek に回る時の名前の伏せ（当事者の別名・セーブデータ・戦略の伏せ）をそのまま通す（試験の deepseek-all と同じ道）。本番・試験では null＝今まで通り
  if (shadowDsNote()) return true;
  const cfg = readAltConfig(env);
  if (!cfg) return false;
  if (opts.autoSend && !cfg.allowAutoSend) return false;
  const will = shouldRouteAlt(cfg, resolveRouteName(action, null));
  // 2026-09-24 YUMA テストで見つけた穴（静かに壊れる）: 開発サーバでコードを直すと（HMR）globalThis.fetch が包み直され、
  //   ここでは「回す」と判断して名前も伏せるのに、実際の呼び出しは Claude に行っていた（DeepSeek のはずの12回が Sonnet）。
  //   回すと判断した時に包みが外れていれば包み直す。
  //   ⚠ 開発サーバだけ（2026-09-24 反証）: 本番では Next.js 16 が最初のリクエストで globalThis.fetch を自分の包み（patch-fetch・印を写さない）で
  //     上書きするので、一番外に印が無い＝「外れた」と誤判定して包みを二重にする。二重だと DeepSeek が失敗した時に
  //     外側→内側で DeepSeek を2回試し（最大 90秒×2）、alt_failed も2行になる。本番の包みは内側に残っていて回っているので触らない
  if (will && process.env.NODE_ENV !== "production" && !isAltFetchInstalled()) {
    console.warn("[llm-alt] fetch の包みが外れていたので包み直します（開発サーバの HMR 等）");
    installed = false;
    installAltProvider(env);
  }
  return will;
}

/** 影の比べの DeepSeek の流れの数え（switch-stage.brainShadowDeepseekNow・globalThis 越し）。影でない時は null */
function shadowDsNote(): { routed: number; usd: number; stops: string[]; errors: string[]; names?: string[] } | null {
  try { return (globalThis as { __brainShadowDeepseek?: () => { routed: number; usd: number; stops: string[]; errors: string[]; names?: string[] } | null }).__brainShadowDeepseek?.() ?? null; } catch { return null; }
}
/** 2027-01-01 作業員W1（#2185）: 影の OpenAI の対で見送りが決まった時の理由（switch-stage.brainShadowOpenaiNow・globalThis 越し）。影でない時・見送りでない時は null */
function shadowOaSkipNow(): string | null {
  try { return (globalThis as { __brainShadowOpenai?: () => { claudeSkip: string | null } | null }).__brainShadowOpenai?.()?.claudeSkip ?? null; } catch { return null; }
}
/** 包みが入っているか（影の DeepSeek を回す前に見る＝包みが無いと Claude に行くので回さない）。束が分かれても見えるよう globalThis に置く */
export const ALT_INSTALLED_KEY = "__sumoraAltInstalled";
export function altProviderInstalledAnywhere(): boolean { return (globalThis as unknown as Record<string, unknown>)[ALT_INSTALLED_KEY] === true; }
/** 影の DeepSeek の宛先（鍵が無ければ null＝回さない）。モデルは BRAIN_SHADOW_DS_MODEL（既定は試験のブレインと同じ DeepSeek の主のモデル） */
export function shadowDeepseekTarget(env: EnvLike = process.env): ProviderTarget | null {
  const t = readProviderTarget(env, "deepseek");
  if (!t) return null;
  const m = (env.BRAIN_SHADOW_DS_MODEL ?? "").trim();
  return m ? { ...t, model: m } : t;
}
/** 影の DeepSeek の費用の名札（llm_usage_logs.action）＝元の名札＋":bshadow"（影の費用だけを数える） */
export const BRAIN_SHADOW_ACTION_SUFFIX = ":bshadow";

const ALT_FETCH_MARK = "__sumoraAltProvider";
/** 包みの内側の箱（llm-usage-recorder の開発サーバ用の包み直しが使う） */
export const ALT_INNER_BOX = Symbol.for("sumora.altInnerBox");
function isAltFetchInstalled(): boolean {
  return !!(globalThis.fetch as unknown as Record<string, unknown>)[ALT_FETCH_MARK];
}

export function resolveRouteName(action: string | null, systemHead: string | null): string | null {
  if (action) return action;
  const head = (systemHead ?? "").slice(0, 120);
  if (!head) return "classify";
  if (ROUTE_MARKERS.brain.some((m) => head.includes(m))) return "brain";
  if (head.includes(ROUTE_MARKERS.aix_template)) return "aix_template";
  if (head.includes(ROUTE_MARKERS.reply_generate)) return "reply_generate";
  return "classify";
}

type AnthropicBlock = { type?: string; text?: string };
type AnthropicMessage = { role?: string; content?: string | AnthropicBlock[] };
export type AnthropicBody = {
  model?: string;
  system?: string | AnthropicBlock[];
  messages?: AnthropicMessage[];
  max_tokens?: number;
  temperature?: number;
  stream?: boolean;
  /** AIX の callClaude は {type:"disabled"} を送っている。DeepSeek も同じ形を受け取る */
  thinking?: { type: "disabled" | "enabled" };
  /** Anthropic の構造化出力（final-check・suggest-template が json_schema で使う） */
  output_config?: { format?: { type?: string; schema?: unknown } };
};

/**
 * 2026-09-26 テスト用の切り替えで見つけた穴（YUMA 実測）: final-check は Anthropic の構造化出力（output_config の json_schema）で
 *   JSON を強制しているが、OpenAI 互換への変換はこれを捨てていた → DeepSeek は ```json で囲んだり `issues: []` と書いたりして
 *   JSON.parse が3本とも失敗（fail-open＝最終チェックが素通り）。
 *   → テスト用の切り替えの時だけ、スキーマを指示文に書き足して DeepSeek の JSON モード（response_format: json_object）で返させる。
 *   本番の経路（LLM_ALT_ACTIONS で回す物）は今までどおり触らない（本番の動きを変えない）。
 */
export function jsonSchemaInstruction(body: AnthropicBody): string | null {
  const f = body.output_config?.format;
  if (!f || f.type !== "json_schema" || f.schema == null) return null;
  return `\n\n【出力形式（必須）】次の JSON Schema に従う JSON オブジェクトを1つだけ出力する。\`\`\` で囲まない・前置きや説明を書かない。\n${JSON.stringify(f.schema)}`;
}

/** 応答の全体が ``` で囲まれていたら外す（テスト用の切り替えの読み切りの形だけで使う） */
export function stripWholeCodeFence(text: string): string {
  const m = text.trim().match(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/);
  return m ? m[1].trim() : text;
}

/** Anthropic の content（文字列 or ブロック配列）を平文にする。画像ブロックがあれば null（対象外） */
export function flattenContent(content: string | AnthropicBlock[] | undefined): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const b of content) {
    if (!b || typeof b !== "object") continue;
    if (b.type && b.type !== "text") return null; // image 等は対象外
    if (typeof b.text === "string") parts.push(b.text);
  }
  return parts.join("\n");
}

/**
 * 2026-12-09 作業員D（統括役の頼み）: 審査の事情の網に当たった時のログ用。どの通（何番目・role）・塊（見出し）・語かだけを返す（記録だけ・答えは変えない）。
 *   網と同じく各通を stripScreeningStaticTexts してから見る。失敗してもログを止めない
 */
/**
 * 2026-12-10 作業員C（統括役の頼み・「前の基準なし」の根）: 試験（testMode）の時だけ、網に当たった語の前後（同じ行・最大80字）をログに出す。
 *   こちらの決まった文（見出し・欄の名前・決まりの文）に当たったのか、お客様の文に当たったのかを口で見分けて、
 *   screening-static-texts の取り除く表を実物から作るため。本番（testMode でない）では出さない。答えは変えない
 */
export function screeningHitLineForTest(messages: ReadonlyArray<{ role?: string; content?: string | AnthropicBlock[] }> | undefined, word: string): string | null {
  try {
    for (const m of messages ?? []) {
      const t = stripScreeningStaticTexts(flattenContent(m.content) ?? "");
      const pos = t.indexOf(word);
      if (pos < 0) continue;
      const ls = t.lastIndexOf("\n", pos) + 1, le = t.indexOf("\n", pos);
      const line = t.slice(ls, le < 0 ? t.length : le);
      const at = pos - ls;
      return line.slice(Math.max(0, at - 50), at + word.length + 30);
    }
    return null;
  } catch { return null; }
}
export function screeningLocateForLog(messages: ReadonlyArray<{ role?: string; content?: string | AnthropicBlock[] }> | undefined): ReturnType<typeof screeningSensitiveLocate> {
  try {
    return screeningSensitiveLocate((messages ?? []).map((m) => ({ role: m.role ?? null, text: stripScreeningStaticTexts(flattenContent(m.content) ?? "") })));
  } catch {
    return null;
  }
}

/**
 * Anthropic の本文 → OpenAI 互換（Azure AI Foundry / DeepSeek 本家）の本文。対象外なら null。
 *
 * 2026-09-19 実際に叩いて分かったこと（scripts/check-deepseek.ts）:
 *   **DeepSeek V4 は思考モードが既定でオン**（effort は high）。思考は reasoning_content に入り、
 *   本文（content）とは別だが、**max_tokens は思考ぶんも食う**。max_tokens=64 で試したら
 *   思考だけで使い切って**本文が空**になった。AIX の max_tokens は 256〜1500 なので、
 *   そのままだと空の下書きが返ることがある。
 *   → DeepSeek 宛ては thinking:{type:"disabled"} を送る。
 *     AIX の callClaude は元々 Anthropic に thinking:{type:"disabled"} を送っており、
 *     変換でそれを捨てていた＝**元からある意図をそのまま通す**形にする。
 *   ※ Azure には付けない（知らない項目で 400 を返す相手がいるため）。
 */
export function toOpenAIBody(
  body: AnthropicBody,
  model: string,
  opts: { disableThinking?: boolean; allowStream?: boolean; jsonSchemaToJsonMode?: boolean;
    /** 思考の切り方。deepseek（既定）= thinking:{type:"disabled"}／qwen（DashScope）= enable_thinking:false */
    thinkingStyle?: "deepseek" | "qwen";
    /** 2026-11-24 #670: OpenAI（max_completion_tokens・temperature を送らない・思考は reasoning_effort） */
    openai?: { reasoningEffort?: string | null;
      /** 2026-11-24 #670: OpenAI の自動キャッシュの束ね（係ごと・prompt_cache_key） */
      cacheKey?: string | null;
      /** 2026-11-24 #670（試験だけ・EXAM_BRAIN_JSON_KEYS=on）: 出力の欄の言い添え＋JSON モード（Luna が action だけの JSON を返した） */
      jsonKeys?: readonly string[] | null;
      /** 2026-11-24 #670（試験だけ・EXAM_WRITER_GPT_NOTE=on）: 書き手の GPT 用の言い添え（system の最後＝キャッシュの先頭は変えない） */
      writerNote?: string | null;
      /** 2026-11-24 #670（表の版 v2）: 手本の文を system の先頭に固定 */
      examplesFirst?: boolean;
      verbosity?: string | null;
      shapeHint?: boolean;
      charsHint?: boolean;
      /** 2026-12-12 作業員R4（OPENAI_PROMPT_CACHE_RETENTION・既定なし）: prompt_cache_retention（"24h" 等）。文は変えない */
      cacheRetention?: string | null } } = {},
): Record<string, unknown> | null {
  // 2026-09-19 竹内「返信の部分も deepseek に切り替えよかな」: 変換（createSseConverter）を
  //   用意した相手だけ 1文字ずつの形を通す。用意していない相手（Bedrock 等）は今までどおり対象外。
  if (body.stream && !opts.allowStream) return null;
  const systemText = flattenContent(body.system);
  if (systemText === null) return null;
  const messages: Array<{ role: string; content: string }> = [];
  if (systemText) messages.push({ role: "system", content: systemText });
  for (const m of body.messages ?? []) {
    const text = flattenContent(m.content);
    if (text === null) return null; // 画像つきは対象外
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: text });
  }
  if (messages.filter((m) => m.role !== "system").length === 0) return null;
  // テスト用の切り替えの時だけ: 構造化出力（json_schema）を JSON モード＋指示文に移す（jsonSchemaInstruction の説明）
  const schemaNote = opts.jsonSchemaToJsonMode && !body.stream ? jsonSchemaInstruction(body) : null;
  if (schemaNote) {
    if (messages[0]?.role === "system") messages[0].content += schemaNote;
    else messages.unshift({ role: "system", content: schemaNote.trim() });
  }
  // 呼び出し側（AIX の callClaude）が Anthropic に送っている thinking をそのまま尊重する。
  // 指定が無い時も DeepSeek 宛ては切る（既定オンなので、黙って max_tokens を食われて本文が空になる）
  const thinking = opts.disableThinking
    ? (body.thinking?.type === "enabled" ? body.thinking : { type: "disabled" as const })
    : undefined;
  // 2026-09-29 Qwen（DashScope の OpenAI 互換）は thinking の形を知らないので enable_thinking で切る（判定・分類の用途は常に切る）
  const thinkingField = !thinking ? {}
    : opts.thinkingStyle === "qwen" ? { enable_thinking: thinking.type === "enabled" }
    : { thinking };
  if (opts.openai) {
    const keys = opts.openai.jsonKeys?.length ? opts.openai.jsonKeys : null;
    if (opts.openai.examplesFirst && messages[0]?.role === "system") messages[0].content = moveExamplesFirst(messages[0].content);
    if (opts.openai.charsHint) { const lastUser = [...messages].reverse().find((m) => m.role === "user"); const h = lastUser ? charsHintOf(messages.filter((m) => m.role === "user").map((m) => m.content).join("\n")) : null; if (lastUser && h) lastUser.content += `\n\n${h}`; }
    if (opts.openai.shapeHint) { const lastUser = [...messages].reverse().find((m) => m.role === "user"); const h = lastUser ? shapeHintOf(messages.filter((m) => m.role === "user").map((m) => m.content).join("\n")) : null; if (lastUser && h) lastUser.content += `\n\n${h}`; }
    if (opts.openai.writerNote) { if (messages[0]?.role === "system") messages[0].content += `\n\n${opts.openai.writerNote}`; else messages.unshift({ role: "system", content: opts.openai.writerNote }); }
    if (keys) {
      const note = `\n\n【出力の形（必須）】JSON オブジェクトを1つだけ出す。次の欄を全部入れる（分からない欄も空の値で入れる・欄を省かない）: ${keys.join(", ")}`;
      if (messages[0]?.role === "system") messages[0].content += note; else messages.unshift({ role: "system", content: note.trim() });
    }
    // 思考（reasoning）の分も max_completion_tokens に入る＝Anthropic の max_tokens の2倍を上限にする（思考で本文が空にならないように）
    const maxOut = Math.max(typeof body.max_tokens === "number" ? body.max_tokens : 4096, 4096) * 2;
    return {
      model,
      messages,
      max_completion_tokens: maxOut,
      ...(opts.openai.reasoningEffort ? { reasoning_effort: opts.openai.reasoningEffort } : {}),
      ...(schemaNote || keys ? { response_format: { type: "json_object" } } : {}),
      ...(opts.openai.cacheKey ? { prompt_cache_key: opts.openai.cacheKey } : {}),
      ...(opts.openai.cacheKey && opts.openai.cacheRetention ? { prompt_cache_retention: opts.openai.cacheRetention } : {}),
      ...(opts.openai.verbosity ? { verbosity: opts.openai.verbosity } : {}),
      ...(body.stream && opts.allowStream ? { stream: true, stream_options: { include_usage: true } } : {}),
    };
  }
  return {
    model,
    messages,
    ...(typeof body.max_tokens === "number" ? { max_tokens: body.max_tokens } : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    ...thinkingField,
    ...(schemaNote ? { response_format: { type: "json_object" } } : {}),
    // 1文字ずつの形。usage は最後の chunk で受け取る（include_usage）
    ...(body.stream && opts.allowStream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}

/**
 * OpenAI 互換の応答 → Anthropic Messages API の応答（呼び出し側は違いに気付かない）。
 *
 * 2026-09-19 竹内「プロンプトキャッシュも使う」:
 *   DeepSeek のコンテキストキャッシュは**既定でオン・コードの変更は不要**（api-docs.deepseek.com/guides/kv_cache）。
 *   前置きが前回と一致した分だけ自動で安くなる（deepseek-flash: 一致 $0.003/M・不一致 $0.15/M ＝ **50倍差**）。
 *   応答の usage に prompt_cache_hit_tokens / prompt_cache_miss_tokens が入るので、
 *   Anthropic の cache_read_input_tokens に移して llm_usage_logs に残す。
 *   → 移さないと「全部が新規入力」として記録され、**キャッシュが効いているか確かめられない**。
 */
export function fromOpenAIResponse(json: {
  /** 2026-11-24 #670: 相手の応答の id（OpenAI の chatcmpl-…）。あればそのまま返す（切り替えが効いたかを答案ごとに確かめる） */
  id?: string;
  choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
  usage?: {
    prompt_tokens?: number; completion_tokens?: number;
    prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number;
    /** OpenAI 互換の共通の形（Qwen／DashScope はここに暗黙キャッシュの命中を返す） */
    prompt_tokens_details?: { cached_tokens?: number };
  };
}, model: string): Record<string, unknown> {
  const text = json.choices?.[0]?.message?.content ?? "";
  const finish = json.choices?.[0]?.finish_reason ?? "stop";
  const u = json.usage;
  // 2026-09-29 Qwen は prompt_tokens_details.cached_tokens（OpenAI 互換の共通の形）。DeepSeek の形が無い時だけそちらを見る
  const cacheHit = u?.prompt_cache_hit_tokens ?? u?.prompt_tokens_details?.cached_tokens ?? 0;
  // DeepSeek は prompt_tokens = 一致 + 不一致。新規入力は「不一致」の方（無ければ prompt_tokens − 命中）
  const uncached = u?.prompt_cache_miss_tokens ?? Math.max(0, (u?.prompt_tokens ?? 0) - cacheHit);
  return {
    id: typeof json.id === "string" && json.id ? json.id : `alt_${Date.now().toString(36)}`,
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text }],
    stop_reason: finish === "length" ? "max_tokens" : "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: uncached,
      output_tokens: u?.completion_tokens ?? 0,
      // DeepSeek は「書き込み」を別課金しない（一致/不一致の2つだけ）
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: cacheHit,
    },
  };
}

// ── ストリーミングの変換（OpenAI 互換 → Anthropic）────────────────────────────
// 2026-09-19 竹内「返信の部分も deepseek に切り替えよかな」:
//   返信文の生成は .stream() で呼ぶので、今までは対象外にしていた（body.stream で null）。
//   ここを通すには、DeepSeek が返す OpenAI 形式の SSE を **Anthropic 形式の SSE に組み直す**必要がある
//   （呼び出し側は LangChain の ChatAnthropic で、Anthropic のイベント名しか読めない）。
//   文字が1文字ずつ出てくる見た目はそのまま保たれる。
//
// 変換は純関数（createSseConverter）にしてテストで固定する。ここがズレると
// 「生成が途中で止まる・空になる」という形で静かに壊れる。

/** Anthropic の SSE 1件分を組み立てる */
function sseEvent(type: string, payload: Record<string, unknown>): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
}

/**
 * OpenAI 互換の SSE を Anthropic の SSE に変換する。
 *   push(line) … 受け取った 1 行を渡すと、出すべき Anthropic の SSE を返す（無ければ空配列）
 *   end()      … 終端のイベントを返す
 * usage は DeepSeek が最後の chunk（stream_options.include_usage）で返すので、message_delta に載せる。
 */
/**
 * 2026-10-16 竹内悠馬（弱い所②「下書きが挨拶1行だけ残る穴」）: 10/15 03:00〜04:47 JST の DeepSeek の詰まりで、最初の1文字の後に止まった1文字ずつの形は
 *   旧は end_turn で閉じていた＝呼び出し側は「最後まで書けた」と読み、挨拶1行だけの下書き（「〇〇さんお世話になっております！！」）を保存した
 *   （本番 line_watch_turns: 10/15 03:20 の2番・同じ時刻に [llm-alt] stream error）。
 *   途中で切れた（読み取りの失敗・終わりの印 finish_reason が来ないまま閉じた）時は stop_reason をこの値にする＝呼び出し側が作り直せる。
 */
export const ALT_STREAM_CUT_STOP = "alt_stream_cut";
/** 戻す ALT_STREAM_CUT=off（旧: 途中で切れても end_turn） */
export function altStreamCutEnabled(env: Record<string, string | undefined> = process.env): boolean { return (env.ALT_STREAM_CUT ?? "").trim().toLowerCase() !== "off"; }
export function createSseConverter(model: string) {
  let started = false;
  let finish = "end_turn";
  let gotFinish = false;
  let errored = false;
  let out = 0, inUncached = 0, inCached = 0;
  let closed = false;
  const startEvents = (): string[] => {
    started = true;
    return [
      sseEvent("message_start", {
        message: {
          id: `alt_${Date.now().toString(36)}`, type: "message", role: "assistant", model,
          content: [], stop_reason: null, stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        },
      }),
      sseEvent("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    ];
  };
  return {
    push(line: string): string[] {
      const t = line.trim();
      if (!t.startsWith("data:")) return [];
      const data = t.slice(5).trim();
      if (!data || data === "[DONE]") return [];
      let j: {
        choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
        usage?: { completion_tokens?: number; prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; prompt_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
      };
      try { j = JSON.parse(data); } catch { return []; }
      const res: string[] = [];
      if (j.usage) {
        out = j.usage.completion_tokens ?? out;
        // 2026-11-24 作業員L（#670）: OpenAI の1文字ずつの形は prompt_tokens_details.cached_tokens（DeepSeek の形が無い時だけ見る）。旧は命中を全部「新規」に数えていた（書き手の Sol の費用が約10倍に出た）
        const hit = j.usage.prompt_cache_hit_tokens ?? j.usage.prompt_tokens_details?.cached_tokens;
        inCached = hit ?? inCached;
        inUncached = j.usage.prompt_cache_miss_tokens ?? (typeof j.usage.prompt_tokens === "number" ? Math.max(0, j.usage.prompt_tokens - (hit ?? 0)) : inUncached);
      }
      const c = j.choices?.[0];
      if (c?.finish_reason) { finish = c.finish_reason === "length" ? "max_tokens" : "end_turn"; gotFinish = true; }
      const text = c?.delta?.content;
      if (typeof text === "string" && text.length > 0) {
        if (!started) res.push(...startEvents());
        res.push(sseEvent("content_block_delta", { index: 0, delta: { type: "text_delta", text } }));
      }
      return res;
    },
    end(): string[] {
      if (closed) return [];
      closed = true;
      const res: string[] = [];
      if (!started) res.push(...startEvents()); // 1文字も来なかった時も形を壊さない
      res.push(sseEvent("content_block_stop", { index: 0 }));
      res.push(sseEvent("message_delta", { delta: { stop_reason: (errored || !gotFinish) && altStreamCutEnabled() ? ALT_STREAM_CUT_STOP : finish, stop_sequence: null }, usage: { output_tokens: out } }));
      res.push(sseEvent("message_stop", {}));
      return res;
    },
    /** 読み取りが途中で失敗した（終わりの印は ALT_STREAM_CUT_STOP） */
    fail(): void { errored = true; },
    usage: () => ({ input_tokens: inUncached, output_tokens: out, cache_read_input_tokens: inCached }),
  };
}

/**
 * 2026-12-29 作業員W2（台帳 #2037 (B)）: 1文字ずつの形で返した Response ごとの「読めた分の usage」（入力は命中を除く・記録 recordAltUsage と同じ数え）。
 *   返す Anthropic の SSE は入力を 0（message_start）・出力だけ（message_delta）のまま＝SSE だけを読む側（試験の録音 scripts/lib/llm-cassette.ts）は
 *   入力を数えられなかった（12/26 frs-oa の4回: 試験の道具 $12.67 対 記録 $16.21＝0.78倍・差は書き手 reply_generate の流す答えの入力と一致）。
 *   SSE の中身と記録の1行は変えない（この口を読むのは試験の録音だけ・本番の読み手は読まない）。Response が捨てられれば一緒に消える（WeakMap）
 */
export type AltStreamUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
const altStreamUsageByRes = new WeakMap<Response, () => AltStreamUsage>();
/** 別クラウドの1文字ずつの形で返した Response なら、その時点で読めた分の usage。それ以外・読めない時は null */
export function altStreamUsageOf(res: Response): AltStreamUsage | null {
  try { const f = altStreamUsageByRes.get(res); return f ? f() : null; } catch { return null; }
}

// ── DeepSeek が混んでいる・落ちている時の予備（2026-10-15）────────────────────────────
// 2026-10-15 10:33 JST〜 DeepSeek（deepseek-v4-pro）が「200 を返したまま1文字も流さない」状態になり、
//   返信生成（reply_generate・1文字ずつの形）が 28回全部 90秒待って stream_error（出力0）。
//   旧の作りは 200 の時点で Response を返していたので、その後に止まっても Claude に戻す所（下の catch）を通らず、
//   呼び出し側は空の文を受け取り「empty draft」で下書きが無い（または挨拶1行だけの下書き）になった。
//   AIX（property_check_result・読み切りの形）は 90秒待って失敗→Claude に戻したが、呼び出し側の 25秒の signal が
//   既に切れていて Claude 側が 3ms で fetch_error（予備が効かなかった）。
// 直し:
//   ① 1文字ずつの形は「最初の1文字」が来るまで Response を返さない（既定 15秒・DEEPSEEK_FIRST_TOKEN_MS）。
//      来なければ・何も来ずに終われば失敗として投げる → いつもの catch で Claude に作り直す
//      （本番7日の reply_generate は全体でも p99 9.4秒・最大 12秒なので、15秒で最初の1文字が来ないのは異常）
//   ② 読み切りの形の待ちの上限を 90秒 → 60秒（DEEPSEEK_TIMEOUT_MS・本番7日の最大は property_recommendation 36秒）
//   ③ 回路の遮断: 混雑の失敗（5xx・429・時間切れ・最初の1文字が来ない・空）が続けて 2回起きたら、
//      5分間（DEEPSEEK_BREAKER_COOLDOWN_MS）は DeepSeek を試さず最初から Claude（待ちを払わない）。
//      5分たったら1回だけ試し、通れば元に戻す・駄目ならまた 5分。インスタンスごとの記憶（DB は見ない）
//   ④ Claude に戻す時、呼び出し側の signal が待っている間に切れていたら、新しい 45秒の signal で送る
//   戻す: DEEPSEEK_FALLBACK_CLAUDE=off（①〜④を全部やめて今までどおり・90秒）。
//   変わらない所: 物件の判断・読み取り（NO_CLAUDE_FALLBACK_ACTIONS）は Claude に倒さない・テスト用の切り替えの間は Claude に戻さない・
//     LLM_ALT_FALLBACK=off なら戻さない。申込以降・自動返信オフ等で Claude に行く歯止めはこの前で済んでいる（Claude に回すのは安全側）

export type AltBusyGuard = {
  enabled: boolean;
  /** 1文字ずつの形: 最初の1文字が来るまでの上限（ms） */
  firstTokenMs: number;
  /** 読み切りの形・1文字ずつの形の全体の上限（ms） */
  totalMs: number;
  /** 続けて何回の混雑の失敗で回路を遮断するか */
  breakerFailures: number;
  /** 遮断している時間（ms） */
  breakerCooldownMs: number;
};

const intEnv = (v: string | undefined, def: number, min: number, max: number): number => {
  const n = Number((v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

/** 環境変数から予備の設定を読む（純関数）。DEEPSEEK_FALLBACK_CLAUDE=off で今までどおり（全体 90秒・最初の1文字は待たない・遮断なし） */
export function readBusyGuard(env: EnvLike = process.env): AltBusyGuard {
  const enabled = (env.DEEPSEEK_FALLBACK_CLAUDE ?? "on").trim().toLowerCase() !== "off";
  if (!enabled) return { enabled: false, firstTokenMs: 0, totalMs: 90_000, breakerFailures: 0, breakerCooldownMs: 0 };
  return {
    enabled: true,
    firstTokenMs: intEnv(env.DEEPSEEK_FIRST_TOKEN_MS, 15_000, 3_000, 90_000),
    totalMs: intEnv(env.DEEPSEEK_TIMEOUT_MS, 60_000, 10_000, 90_000),
    breakerFailures: intEnv(env.DEEPSEEK_BREAKER_FAILURES, 2, 1, 20),
    breakerCooldownMs: intEnv(env.DEEPSEEK_BREAKER_COOLDOWN_MS, 5 * 60_000, 10_000, 60 * 60_000),
  };
}

/** OpenAI 用の待ち時間（純関数）。未設定は渡された値のまま */
export function openaiGuardOf(guard: AltBusyGuard, env: EnvLike = process.env, profile?: { firstTokenMs: number | null; totalMs: number | null }): AltBusyGuard {
  if (!guard.enabled) return guard;
  const ft = String(env.OPENAI_FIRST_TOKEN_MS ?? "").trim(), to = String(env.OPENAI_TIMEOUT_MS ?? "").trim();
  // env が先・無ければ使い方の表の値・それも無ければ渡された値（DeepSeek と同じ）
  return { ...guard, firstTokenMs: ft ? intEnv(ft, guard.firstTokenMs, 3_000, 120_000) : profile?.firstTokenMs ?? guard.firstTokenMs, totalMs: to ? intEnv(to, guard.totalMs, 10_000, 180_000) : profile?.totalMs ?? guard.totalMs };
}

/** 混雑・無応答による失敗（回路の遮断に数える物）。400 等の「送り方が悪い」失敗は数えない */
export class AltBusyError extends Error {
  constructor(public readonly kind: "first_token_timeout" | "empty_stream" | "timeout" | "http_5xx" | "http_429" | "network", message: string) {
    super(message);
    this.name = "AltBusyError";
  }
}

/** 投げられた物が混雑の失敗か（純関数） */
/**
 * 失敗の行の印（2026-11-13 作業員8b・統括役の了承）: 試験の下見（llm-cassette の plan）は録音と入力が違うと 400 cassette_miss を返して止める＝DeepSeek の失敗ではない（2ms・費用0）。
 *   alt_failed に数えると試験の失敗率が 10% に見えた（11/12 401/3785 のほぼ全部が下見）。本文に cassette_miss がある時だけ plan_miss。本番は録音を通らない＝今まで通り alt_failed
 */
export function altFailureType(e: unknown): "alt_failed" | "plan_miss" { return /cassette_miss/.test(String(e)) ? "plan_miss" : "alt_failed"; }
/** 2026-12-02 作業員L 2代目: 試験の間の混雑の送り直しの印（同じ要求の2回目には付いている＝2回目は送り直さない） */
export const TEST_BUSY_RETRIED = Symbol.for("sumora.testBusyRetried");
/** 試験の間だけ混雑の失敗を1回送り直すか（純関数）。本番（testMode なし）・混雑でない失敗・2回目・本文が文字列でない要求は送り直さない */
export function testBusyRetryOk(o: { testMode: string | null | undefined; busy: boolean; retried: boolean; bodyIsString: boolean }, env: EnvLike = process.env): boolean {
  if (!o.testMode || !o.busy || o.retried || !o.bodyIsString) return false;
  return (env.EXAM_BUSY_RETRY ?? "").trim().toLowerCase() !== "off";
}
export function isBusyFailure(e: unknown): boolean {
  if (e instanceof AltBusyError) return true;
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return true;
    if (e.name === "TypeError" && /fetch failed|network|ECONN|socket/i.test(e.message)) return true;
    if (/\b(5\d\d|429)\b/.test(e.message.slice(0, 20))) return true; // callOpenAICompatible の「deepseek 503: …」
  }
  return false;
}

/** 回路の遮断（相手ごと・インスタンスの中だけの記憶）。now を渡せるのはテスト用 */
export function createAltBreaker(guard: Pick<AltBusyGuard, "breakerFailures" | "breakerCooldownMs">, now: () => number = Date.now) {
  let consecutive = 0;
  let openUntil = 0;
  return {
    /** 今は DeepSeek を試さず最初から Claude にするか */
    isOpen(): boolean { return guard.breakerFailures > 0 && now() < openUntil; },
    onSuccess(): void { consecutive = 0; openUntil = 0; },
    onFailure(busy: boolean): void {
      if (!busy || guard.breakerFailures <= 0) return;
      consecutive++;
      // 遮断が明けた後の1回目（試し）が駄目なら、すぐまた遮断（consecutive は数え続けている）
      if (consecutive >= guard.breakerFailures) openUntil = now() + guard.breakerCooldownMs;
    },
    state: () => ({ consecutive, openUntil }),
  };
}
const breakers = new Map<string, ReturnType<typeof createAltBreaker>>();
function breakerFor(target: AltProviderConfig, guard: AltBusyGuard) {
  const key = `${target.provider}:${target.model}`;
  let b = breakers.get(key);
  if (!b) { b = createAltBreaker(guard); breakers.set(key, b); }
  return b;
}
/** テスト用: 遮断の記憶を消す */
export function resetAltBreakers(): void { breakers.clear(); }

/**
 * 1文字ずつの形の本文を、最初の中身（Anthropic の SSE が1つ以上出る所）まで読む。
 * 来れば読んだ分を返し、後はそのまま読み続けられる。来ないまま終わる・上限を過ぎると AltBusyError。
 * keep-alive の行（": keep-alive"）や空の行は中身に数えない。
 */
export async function readUntilFirstContent(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  conv: { push(line: string): string[] },
  firstTokenMs: number,
  /** 続きを読む側と同じ decoder（文字の途中で chunk が切れた時の持ち越しを失わない） */
  dec: TextDecoder = new TextDecoder(),
): Promise<{ events: string[]; rest: string }> {
  let buf = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new AltBusyError("first_token_timeout", `最初の1文字が ${firstTokenMs}ms 来ない`)), firstTokenMs);
  });
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) {
        const events = conv.push(buf);
        if (events.length > 0) return { events, rest: "" };
        throw new AltBusyError("empty_stream", "1文字も来ないまま終わった");
      }
      buf += dec.decode(value, { stream: true });
      const events: string[] = [];
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        events.push(...conv.push(line));
      }
      if (events.length > 0) return { events, rest: buf };
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * OpenAI 互換のエンドポイント（Azure AI Foundry / DeepSeek 本家）を呼ぶ。
 * 本文の形が同じなので、宛先と鍵の渡し方だけ変えれば同じ変換処理が使える。
 */
async function callOpenAICompatible(
  cfg: AltProviderConfig,
  body: AnthropicBody,
  originalFetch: typeof fetch,
  // 2026-09-23 竹内「おこなう」: 1文字ずつの形は**読み切れなくても必ず1行残す**（errorType に切れ方を入れる）。
  //   旧: 最後まで読み切った時だけ書いていたので、途中で切れる・受け手が閉じると行が無く、費用の検算で数が合わなかった
  onUsage?: (u: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number }, errorType: string | null) => void,
  // 2026-10-15 DeepSeek の障害の予備（readBusyGuard）。省略時は今までどおり（全体 90秒・最初の1文字は待たない）
  guard: AltBusyGuard = readBusyGuard({ DEEPSEEK_FALLBACK_CLAUDE: "off" }),
  /** 2026-11-24 #670: OpenAI の prompt_cache_key（係ごと）と試験の欄の言い添えに使う名札 */
  routeName: string | null = null,
): Promise<Response | null> {
  // 1文字ずつの形は DeepSeek だけ通す（Anthropic の SSE に組み直す変換を用意しているため）
  const allowStream = cfg.provider === "deepseek" || cfg.provider === "openai"; // 2026-11-24 #670: OpenAI の SSE も同じ形（include_usage）
  // テスト用の切り替えの時だけ構造化出力を JSON モードに移す（本番の経路は今までどおり）
  const testShape = !!cfg.testMode;
  // 2026-11-24 作業員L（#670 の子・竹内さん「GPT の性質に合わせるのを徹底する仕組み」）: OpenAI は使い方の表（provider-profile）を必ず通す。
  //   表に無い版を名指しした時は送らない（投げる＝本番は Claude に戻る・試験は失敗）。試験の印（EXAM_*）は試験の時だけ読む
  const profEnv: EnvLike = cfg.testMode ? process.env : Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("EXAM_")));
  const prof = cfg.provider === "openai" ? (cfg.profileVersion ? openaiProfileGate(cfg.profileVersion) : profileFor("openai", routeName, profEnv)) : null;
  if (cfg.provider === "openai" && !prof) throw new Error(`openai: 使い方の表に版が無い（${routeName ?? "名札なし"}）`);
  const parts = prof ? openaiRequestOf(prof, { routeName, maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : null, env: profEnv }) : null;
  if (parts) console.log(JSON.stringify({ tag: "llm-alt:profile", route: routeName, version: parts.version, effort: parts.reasoningEffort }));
  // 2026-09-29 Qwen も思考は既定で切る（判定・分類の用途）。切り方は DashScope の enable_thinking
  const payload = toOpenAIBody(body, cfg.model, {
    disableThinking: cfg.provider === "deepseek" || cfg.provider === "qwen", allowStream, jsonSchemaToJsonMode: testShape || cfg.provider === "openai",
    thinkingStyle: cfg.provider === "qwen" ? "qwen" : "deepseek",
    ...(parts && prof ? { openai: {
      reasoningEffort: parts.reasoningEffort,
      cacheKey: parts.promptCacheKey,
      jsonKeys: parts.jsonObject && prof.output.keys?.length ? prof.output.keys : null,
      writerNote: parts.notes,
      examplesFirst: parts.examplesFirst,
      verbosity: parts.verbosity,
      shapeHint: parts.shapeHint,
      charsHint: parts.charsHint,
      cacheRetention: parts.promptCacheRetention ?? null,
    } } : {}),
  });
  if (!payload) return null;
  // 2026-11-24 作業員L（#670・統括役の頼み③）: OpenAI 用の待ち時間（最初の1文字・全体）。考える深さを上げると最初の1文字が遅く、DeepSeek 用の 15秒・60秒では Claude への戻りが増える。
  //   OPENAI_FIRST_TOKEN_MS・OPENAI_TIMEOUT_MS（既定は未設定＝今まで通り DeepSeek と同じ値）
  if (cfg.provider === "openai") guard = openaiGuardOf(guard, process.env, parts ? { firstTokenMs: parts.firstTokenMs, totalMs: parts.totalMs } : undefined);
  const res = await originalFetch(cfg.endpoint, {
    method: "POST",
    headers: cfg.provider === "deepseek" || cfg.provider === "qwen" || cfg.provider === "openai"
      ? { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` }
      // Azure は api-key / Authorization のどちらでも通るので両方送る
      : { "Content-Type": "application/json", "api-key": cfg.apiKey, Authorization: `Bearer ${cfg.apiKey}` },
    // 2026-10-07 3巡目: 文字数で切った所で絵文字（サロゲートの組）が半分になると、JSON に孤立した \udXXX が入り
    //   DeepSeek が 400「unexpected end of hex escape」で断る（再生のブレインで 54番中 1番・Claude は通す）→ 送る前に孤立した半分を U+FFFD に置き換える
    body: wellFormedJson(payload),
    signal: AbortSignal.timeout(guard.totalMs),
  });
  if (!res.ok) {
    const msg = `${cfg.provider} ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`;
    // 混雑（5xx・429）は回路の遮断に数える。400 等（送り方が悪い）は数えない（今までどおり Claude に戻すだけ）
    if (guard.enabled && (res.status >= 500 || res.status === 429)) throw new AltBusyError(res.status === 429 ? "http_429" : "http_5xx", msg);
    throw new Error(msg);
  }

  // ── 1文字ずつの形: OpenAI の SSE を読みながら Anthropic の SSE を書き出す ──
  if (body.stream && allowStream) {
    if (!res.body) throw new Error(`${cfg.provider}: streaming の本文が無い`);
    const conv = createSseConverter(cfg.model);
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const reader = res.body.getReader();
    // 2026-10-15: 最初の1文字が来るまで Response を返さない（来なければ投げる＝呼び出し元の catch で Claude に作り直す）
    let head: { events: string[]; rest: string } = { events: [], rest: "" };
    if (guard.enabled) {
      try {
        head = await readUntilFirstContent(reader, conv, guard.firstTokenMs, dec);
      } catch (e) {
        reader.cancel().catch(() => { /* 既に終わっている */ });
        throw e;
      }
    }
    // 記録は1回だけ（読み切り・途中で切れた・受け手が閉じた、のどれか1つ）
    let reported = false;
    const report = (errorType: string | null) => {
      if (reported) return;
      reported = true;
      try { onUsage?.(conv.usage(), errorType); } catch { /* 記録の失敗で応答を止めない */ }
    };
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let buf = head.rest;
        try {
          for (const ev of head.events) controller.enqueue(enc.encode(ev));
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            // 行が完成した分だけ処理する（chunk の途中で切れた行は次に持ち越す）
            let nl: number;
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl);
              buf = buf.slice(nl + 1);
              for (const ev of conv.push(line)) controller.enqueue(enc.encode(ev));
            }
          }
          for (const ev of conv.push(buf)) controller.enqueue(enc.encode(ev));
          for (const ev of conv.end()) controller.enqueue(enc.encode(ev));
          report(null);
        } catch (e) {
          // 途中で切れた時も形は閉じる（呼び出し側の parser を壊さない）。行も残す（読めた分の usage＋切れ方）
          conv.fail();
          try { for (const ev of conv.end()) controller.enqueue(enc.encode(ev)); } catch { /* 閉じ済み */ }
          console.warn("[llm-alt] stream error:", String(e));
          report("stream_error");
        } finally {
          try { controller.close(); } catch { /* 受け手が先に閉じた */ }
        }
      },
      cancel() {
        // 受け手（SDK・タイムアウト）が先に閉じた時。DeepSeek 側の読み込みも止め、行は残す
        reader.cancel().catch(() => { /* 既に終わっている */ });
        report("stream_cancelled");
      },
    });
    const sseRes = new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });
    altStreamUsageByRes.set(sseRes, () => conv.usage()); // #2037 (B): 読む口を添えるだけ（SSE・記録は変えない）
    return sseRes;
  }
  const json = await res.json() as Parameters<typeof fromOpenAIResponse>[0];
  // テスト用の切り替えの時だけ: 全体が ```json で囲まれた応答を外す（Claude 前提の JSON.parse がそのまま読めるように）
  if (testShape && json.choices?.[0]?.message && typeof json.choices[0].message.content === "string") {
    json.choices[0].message.content = stripWholeCodeFence(json.choices[0].message.content);
  }
  return new Response(JSON.stringify(fromOpenAIResponse(json, cfg.model)), {
    status: 200, headers: { "content-type": "application/json" },
  });
}

/** AWS Bedrock（Converse API）を呼ぶ。SDK は使う時だけ読み込む */
async function callBedrock(cfg: AltProviderConfig, body: AnthropicBody): Promise<Response | null> {
  if (body.stream) return null;
  const systemText = flattenContent(body.system);
  if (systemText === null) return null;
  const messages: Array<{ role: "user" | "assistant"; content: Array<{ text: string }> }> = [];
  for (const m of body.messages ?? []) {
    const text = flattenContent(m.content);
    if (text === null) return null;
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: [{ text }] });
  }
  if (messages.length === 0) return null;
  const { BedrockRuntimeClient, ConverseCommand } = await import("@aws-sdk/client-bedrock-runtime");
  const client = new BedrockRuntimeClient({ region: cfg.endpoint });
  const out = await client.send(new ConverseCommand({
    modelId: cfg.model,
    ...(systemText ? { system: [{ text: systemText }] } : {}),
    messages,
    inferenceConfig: {
      ...(typeof body.max_tokens === "number" ? { maxTokens: body.max_tokens } : {}),
      ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    },
  }));
  const text = (out.output?.message?.content ?? []).map((c) => ("text" in c ? c.text : "")).join("");
  const payload = {
    id: `alt_${Date.now().toString(36)}`, type: "message", role: "assistant", model: cfg.model,
    content: [{ type: "text", text }],
    stop_reason: out.stopReason === "max_tokens" ? "max_tokens" : "end_turn", stop_sequence: null,
    usage: {
      input_tokens: out.usage?.inputTokens ?? 0, output_tokens: out.usage?.outputTokens ?? 0,
      cache_creation_input_tokens: 0, cache_read_input_tokens: 0,
    },
  };
  return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
}

/** globalThis.fetch を包む（instrumentation.ts から。二重に包まない） */
let installed = false;
/**
 * 2026-11-29 作業員L（#670・竹内さん 11/29）: 本番の影の比べ。Claude に行くブレイン・書き手の呼び出しの一部（provider-shadow.shadowStopWhy）を、
 *   同じ要求で OpenAI にも投げ、答えを provider_shadow_logs に残すだけ（送らない・本番の答えに使わない）。待たせない（呼ぶ側は await しない）。
 *   費用は llm_usage_logs に名札 <元の名札>:shadow で残る（1日の上限・今月の余地の関所はここから数える）
 */
function fireShadow(body: AnthropicBody, routeName: string | null, conv: string | null, cfg: AltProviderConfig, headers: Headers, original: typeof fetch): void {
  const sp = shadowToOpenAI(body, routeName, conv, !!cfg.testMode, isAutoSendCall(headers), cfg, original).catch(() => { /* 記録だけ */ });
  import("@vercel/functions").then((m) => m.waitUntil(sp)).catch(() => { /* Vercel 以外 */ });
}
async function shadowToOpenAI(body: AnthropicBody, routeName: string | null, conversationId: string | null, testMode: boolean, autoSend: boolean, cfg: AltProviderConfig, original: typeof fetch): Promise<void> {
  const ps = await import("./provider-shadow");
  if (testMode || !routeName || !ps.SHADOW_ROUTES.has(routeName) || !ps.shadowPicked(conversationId, Number(process.env.PROVIDER_SHADOW_EVERY ?? "") || 5)) return;
  const on = await ps.providerShadowOnNow(conversationId); // 段階で読む（rollout_overrides・1分の控え）
  if (!on) return;
  const srv = await import("./provider-shadow-server");
  // 2026-12-10 作業員F: 区切りの終わりの5日前からの影の上限の自動の寄せ（PROVIDER_SHADOW_AUTO_CAP・段の口・既定 off・上限 $20）
  const sb0 = await srv.shadowBudgetNow();
  const autoCapOn = sb0 ? await (await import("./rollout")).stageOnNow("PROVIDER_SHADOW_AUTO_CAP", conversationId).catch(() => false) : false;
  const why = ps.shadowStopWhy({ routeName, conversationId, testMode, autoSend, on }, sb0 ? { ...sb0, autoCapOn } : null);
  if (why) { console.log(JSON.stringify({ tag: "provider-shadow:skip", routeName, why })); return; }
  const oa = readProviderTarget(process.env, "openai");
  if (!oa) return;
  const sCfg: AltProviderConfig = { ...cfg, ...oa, routes: new Map(), testMode: null, examBrain: null, examWriter: null, examConductor: null, fallbackToAnthropic: false };
  const t0 = Date.now();
  const reqKey = systemFullKey(body.system); // 2026-11-30: 組の鍵（llm_usage_logs.sys_key_full と同じハッシュ）
  let usd = 0;
  let reported = false; // 2026-12-25 W1（#1677 ②）: 影1回に費用の行は1つだけ（時間切れの後に遅れて返っても二重に数えない）
  const { altPriceOf } = await import("./llm-price");
  const onUsage = (u: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number }, errorType: string | null) => {
    if (reported) return;
    reported = true;
    usd = ps.shadowUsdOf(u, altPriceOf(oa.model));
    srv.noteShadowSpend(usd);
    recordAltUsage({ model: oa.model, action: ps.shadowActionOf(routeName), conversationId, usage: u, status: errorType ? 0 : 200, errorType, durationMs: Date.now() - t0, sysHead: null, sysKeyFull: null, maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : null });
  };
  try {
    const res = await Promise.race([
      callOpenAICompatible(sCfg, { ...body, stream: false } as AnthropicBody, original, onUsage, openaiGuardOf(readBusyGuard({ DEEPSEEK_FALLBACK_CLAUDE: "off" })), routeName),
      new Promise<null>((r) => setTimeout(() => r(null), 60_000)),
    ]);
    if (!res) { onUsage(ps.SHADOW_ZERO_USAGE, "timeout_or_null"); await srv.recordShadow({ req_key: reqKey, sentAtMs: t0, conversation_id: conversationId, action: routeName, model: oa.model, output: "", usd, ms: Date.now() - t0, ok: false, error: "timeout_or_null" }); return; }
    const j = await res.json().catch(() => null) as { content?: Array<{ text?: string }> } | null;
    // 2026-12-25 W1（#1677 ②）: callOpenAICompatible は読み切りの形では onUsage を呼ばない（1文字ずつの形だけ）＝影の道は応答の usage からここで書く。
    //   12/10〜24 は影 1,028回の費用が1行も残らず（:shadow 0・usd 0）、1日の上限と今月の OpenAI の数えが影を数えていなかった
    onUsage(ps.shadowUsageOf(j), res.ok ? null : `status_${res.status}`);
    const text = (j?.content ?? []).map((c) => c.text ?? "").join("");
    await srv.recordShadow({ req_key: reqKey, sentAtMs: t0, conversation_id: conversationId, action: routeName, model: oa.model, output: text, usd, ms: Date.now() - t0, ok: res.ok && !!text, error: res.ok ? null : `status_${res.status}` });
  } catch (e) {
    onUsage(ps.SHADOW_ZERO_USAGE, altFailureType(e)); // 失敗も0円の1行（投げた回数を数えられる・本番の道と同じ）
    await srv.recordShadow({ req_key: reqKey, sentAtMs: t0, conversation_id: conversationId, action: routeName, model: oa.model, output: "", usd, ms: Date.now() - t0, ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 200) });
  }
}

export function installAltProvider(env: EnvLike = process.env): boolean {
  if (installed && isAltFetchInstalled()) return true;
  // LLM_TEST_MODE が入っているのに効かせない時（本番・知らない値）は1行だけ知らせる。経路は今までどおり
  const blocked = testModeBlockedReason(env);
  if (blocked) console.warn("[llm-test-mode] 無視:", blocked);
  const cfg = readAltConfig(env);
  if (!cfg) return false; // 設定が無ければ何もしない＝今までどおり Anthropic
  // 2026-10-15 DeepSeek の障害の予備（最初の1文字の上限・回路の遮断）。DEEPSEEK_FALLBACK_CLAUDE=off で今までどおり
  const guard = readBusyGuard(env);
  // 2026-09-27: 包みの内側（素通しの先）を箱に入れる。開発サーバで記録の包みが外れた時（Next の resetFetch）に、
  //   llm-usage-recorder.ensureLlmFetchChainInDev が**この包みの内側**へ記録の包みを差し込めるように（本番と同じ順を保つ）
  const box: { fn: typeof fetch } = { fn: globalThis.fetch };
  const original = ((i: RequestInfo | URL, n?: RequestInit) => box.fn(i, n)) as typeof fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    if (!url || !url.startsWith(ANTHROPIC_MESSAGES_URL)) return original(input as RequestInfo, init);
    // 2027-01-01 作業員W1（#2185・統括役 01/01 1時台「本番の振り分けが Claude に回す番では、影は Claude を呼ばない・その番は OpenAI の対を回さずに見送り」）:
    //   影の OpenAI の対の流れで Claude に出ようとした後（記録の出口 llm-usage-recorder が止めて claudeSkip を残した後）は、残りの呼び出しも送らない（見送りの対で OpenAI を払わない）。
    //   影でない時・見送りでない時は null＝素通り（同期・DB の読みも待ちも無い）
    const oaSkip = shadowOaSkipNow();
    if (oaSkip) throw new Error(`[brain-shadow] OpenAI の影は見送り（${oaSkip}）・残りの呼び出しは送らない`);

    let body: AnthropicBody | null = null;
    try { body = typeof init?.body === "string" ? JSON.parse(init.body) as AnthropicBody : null; } catch { body = null; }
    if (!body && shadowDsNote()) { shadowDsNote()?.errors.push("body_unreadable"); throw new Error("[brain-shadow] 本文が読めない（影は Claude に回さない）"); } // 2026-12-06 作業員A
    if (!body) return original(input as RequestInfo, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const sysHead = flattenContent(body.system);
    // 記録の sys_key_full は Anthropic 宛ての行と同じハッシュ（全文をそのまま入れない・2026-09-26 まで 75,016字の全文が入っていた）
    const sysKeyFull = systemFullKey(body.system);
    const routeName = resolveRouteName(headers.get(LLM_ACTION_HEADER), sysHead);
    const scope = currentDeepseekScope();
    const convForGate = headers.get(LLM_CONVERSATION_HEADER) ?? scope?.conversationId ?? null;
    // テストの歯止めで止める時: llm_usage_logs に error_type=test_blocked の行（費用0）を残してから投げる（テストの間だけ通る）
    const blockAndThrow = (msg: string): never => {
      recordAltUsage({ model: "test-blocked", action: routeName, conversationId: convForGate, usage: {}, status: 0, errorType: "test_blocked",
        durationMs: 0, sysHead, sysKeyFull, maxTokens: typeof body!.max_tokens === "number" ? body!.max_tokens : null });
      throw noteTestBlocked(msg);
    };
    // 2026-10-01 竹内「1～4すべて改善する」: テストの間（deepseek-all／final-claude）は YUMA 以外の会話の呼び出しを断る（本番は readTestRun が null＝何もしない）
    const refusal = testConversationRefusal(process.env, convForGate);
    if (refusal) blockAndThrow(refusal);
    // 2026-12-06 作業員A（竹内さんの決め 12/06 21時台「影の比べを DeepSeek で回す」・BRAIN_SHADOW_PROVIDER 既定 off）:
    //   影の比べの DeepSeek の流れ（off と on の両方）は、Claude 宛ての呼び出しを全部 DeepSeek に回す。伏せてから送る（brain-shadow-pii・試験と同じ伏せ方）。
    //   伏せきれない・審査の事情・失敗は送らず例外（Claude には決して戻さない＝影で Claude を払わない）。費用は名札＋":bshadow" で残す。本番・試験では通らない
    const sdn = cfg.testMode ? null : shadowDsNote();
    if (sdn) {
      const action = `${routeName ?? "unknown"}${BRAIN_SHADOW_ACTION_SUFFIX}`;
      const t = shadowDeepseekTarget(process.env);
      if (!t) { sdn.errors.push("no_deepseek_key"); throw new Error("[brain-shadow] DeepSeek の鍵が無い（影は Claude に回さない）"); }
      const mk = shadowDsMaskBody(body, sdn.names ?? []);
      const maxTok = typeof mk.body.max_tokens === "number" ? mk.body.max_tokens : null;
      if (mk.stop) {
        sdn.stops.push(mk.stop);
        recordAltUsage({ model: t.model, action, conversationId: convForGate, usage: {}, status: 0, errorType: "alt_skipped_pii", durationMs: 0, sysHead: null, sysKeyFull: null, maxTokens: maxTok });
        throw new Error(`[brain-shadow] pii_stop: ${mk.stop}`);
      }
      const t0s = Date.now();
      const tcfg: AltProviderConfig = { ...cfg, ...t, routes: new Map() };
      const writeUsage = (u: Record<string, number>, errorType: string | null = null) => { sdn.usd += altUsageUsd({ model: t.model, input_uncached: u.input_tokens ?? 0, cache_read: u.cache_read_input_tokens ?? 0, output_tokens: u.output_tokens ?? 0, created_at: new Date().toISOString() }); recordAltUsage({ model: t.model, action, conversationId: convForGate, usage: u, status: 200, errorType, durationMs: Date.now() - t0s, stream: !!mk.body.stream, sysHead: null, sysKeyFull: null, maxTokens: maxTok }); };
      try {
        const res = await callOpenAICompatible(tcfg, mk.body as AnthropicBody, original, (u, et) => writeUsage(u as unknown as Record<string, number>, et), readBusyGuard({ DEEPSEEK_FALLBACK_CLAUDE: "off" }), routeName);
        if (!res) throw new Error("DeepSeek に送れない形（画像つき等）");
        sdn.routed++;
        if (!mk.body.stream) { try { res.clone().json().then((j: { usage?: Record<string, number> }) => writeUsage(j.usage ?? {})).catch(() => { }); } catch { /* 記録だけ */ } }
        return res;
      } catch (e) {
        const msg = (e instanceof Error ? e.message : String(e)).slice(0, 160);
        sdn.errors.push(msg);
        recordAltUsage({ model: t.model, action, conversationId: convForGate, usage: {}, status: 0, errorType: altFailureType(e), durationMs: Date.now() - t0s, sysHead: null, sysKeyFull: null, maxTokens: maxTok });
        throw new Error(`[brain-shadow] DeepSeek の失敗（Claude には戻さない）: ${msg}`);
      }
    }
    // 2026-10-01: Claude に行く所は全部ここを通す。deepseek-all の間は黙って Claude に行かせず止める（LLM_TEST_ALLOW_CLAUDE に書いた名札だけ通す）。
    //   本番・普段の手元（deepseek-all でない）は strictClaudeBlockReason が null ＝今までどおり original
    // 2026-11-29 作業員L（#670・PROVIDER_SHADOW・既定 off）: Claude に行くブレインと書き手の一部の番を、裏で OpenAI にも投げて答えを記録だけ（本番の答えは変えない・待たせない）
    const shadowOnce = () => fireShadow(body!, routeName, convForGate, cfg, headers, original);
    const toClaude = (why: string): Promise<Response> => {
      const blocked = strictClaudeBlockReason(process.env, { action: routeName, why });
      if (blocked) blockAndThrow(blocked);
      if (cfg.testMode) console.warn("[llm-test-mode] LLM_TEST_ALLOW_CLAUDE で Claude に通す", JSON.stringify({ route: routeName, why }));
      shadowOnce();
      return original(input as RequestInfo, init);
    };
    // 2026-09-19 竹内「自動返信モードのお客さんの返信はクロードのAPI使う形でいく」:
    //   人の目を通さずに送る文なので、既定では**何を指定していても**別のクラウドに回さない（最優先の歯止め）。
    //   竹内「慣れて問題なければ切り変えていく」→ LLM_ALT_AUTO_SEND=on にした時だけ開く
    // 2026-12-01 作業員L（竹内さん 12/01「ブレインのところをオープンAIにスイッチできるように」・「とりあえず月 $200 で」・台帳 #670・既定 off）:
    //   本番のブレイン（brain_fresh／brain_full）を rollout_overrides の BRAIN_PROVIDER_OPENAI（会話 id で固定の段）で OpenAI へ（app/lib/brain-provider-switch.ts）。
    //   OpenAI の枠×0.95 で Claude に戻す・失敗は Claude に戻す・DeepSeek には回さない・自動返信の番は BRAIN_PROVIDER_OPENAI_AUTO_SEND が on の時だけ
    let brainProviderTarget: AltProviderConfig | null = null;
    if (!cfg.testMode) {
      try {
        const bp = await import("./brain-provider-switch");
        if (bp.isBrainRouteName(routeName)) {
          const { stageOnNow } = await import("./rollout");
          const autoSend = isAutoSendCall(headers);
          const manualOn = await stageOnNow("BRAIN_PROVIDER_OPENAI", convForGate);
          // 2026-12-10 作業員F（竹内さん 12/10「アンソロピックのAPIつかったらスイッチできるように。特典で毎月おさえれるように」）: BRAIN_BUDGET_AUTO_OPENAI（既定 off）。
          //   手のスイッチが off の番だけ、Claude の区切り（10日〜）の使用額が線（既定 $190）に届いたら OpenAI へ（場面は BRAIN_BUDGET_AUTO_SCENES で絞れる）。
          //   枠×0.95・自動返信・失敗の戻しは下の brainProviderPick のまま。使用額が読めない時は Claude
          let autoGo = false;
          if (!manualOn && await stageOnNow("BRAIN_BUDGET_AUTO_OPENAI", convForGate)) {
            const [{ readBudgetConfig: rb0, claudeMonthSpendUsd: cms0, spendWindowStart: sws0 }, { budgetSumsNoWait: bs0 }, { supabase: sb0 }] = await Promise.all([import("./llm-budget-route"), import("./llm-budget-route-server"), import("./supabase-server")]);
            const c0 = rb0(process.env); const now0 = Date.now(); const s0 = bs0(sb0, now0, process.env);
            const spend0 = s0 ? cms0(c0, { useBase: sws0(c0, now0).useBase, sinceUsd: s0.claudeUsd }) : null;
            const ap = bp.brainBudgetAutoPick({ routeName, on: true, claudeSpendUsd: spend0, lineUsd: bp.brainBudgetLineUsd(process.env), scene: headers.get("x-sumora-scene"), scenes: bp.brainBudgetScenes(process.env) });
            autoGo = ap.go;
            console.log(JSON.stringify({ tag: "brain-budget-auto", route: routeName, go: ap.go, why: ap.why, conversationId: convForGate }));
          }
          const on = manualOn || autoGo;
          if (on) {
            const [{ readBudgetConfig }, { budgetSumsNoWait }, { supabase: sbBp }] = await Promise.all([import("./llm-budget-route"), import("./llm-budget-route-server"), import("./supabase-server")]);
            const bcfg = readBudgetConfig(process.env);
            const s = budgetSumsNoWait(sbBp, Date.now(), process.env);
            const pick = bp.brainProviderPick({ routeName, on, autoSend, autoSendOn: autoSend ? await stageOnNow("BRAIN_PROVIDER_OPENAI_AUTO_SEND", convForGate) : false,
              openaiUsd: s ? s.openaiUsd : null, allowanceUsd: bcfg.openaiAllowanceUsd, stopShare: bcfg.openaiStopShare, model: process.env.BRAIN_OPENAI_MODEL ?? null });
            const oa = pick.openai ? readProviderTarget(process.env, "openai") : null;
            if (oa && pick.model) brainProviderTarget = { ...cfg, ...oa, model: pick.model, routes: new Map() };
            console.log(JSON.stringify({ tag: "brain-provider", route: routeName, openai: !!brainProviderTarget, model: brainProviderTarget ? pick.model : null, why: oa || !pick.openai ? pick.why : "OpenAI の鍵が無い", conversationId: convForGate }));
          }
        }
      } catch (e) { console.warn("[brain-provider] 決められない → Claude のまま:", e instanceof Error ? e.message : String(e)); }
    }
    if (isAutoSendCall(headers) && !cfg.allowAutoSend && !brainProviderTarget) return toClaude("自動返信の会話（LLM_ALT_AUTO_SEND=off）");
    // 2026-09-19 竹内「申込以降は渡さなくて大丈夫、申込までのツールなので」:
    //   申込フェーズ以降は個人情報（本人確認書類・申込書・勤務先・年収・保証人）が集中し、
    //   かつこのツールの仕事は申込までなので、回す必要がそもそも無い。**スイッチは用意しない**
    const postApplyHere = isPostApplyCall(headers); // 2026-11-25: 歯止めは下（予算の判定の後）で見る＝OpenAI に回る番だけ越える
    // 2026-11-24 作業員L（台帳 #670・竹内さん 11/24「Claude はあと $25 使ったら OpenAI に切り替える」）: LLM_BUDGET_ROUTE（既定 off）。
    //   今月の Claude の使用額が CLAUDE_SWITCH_AT_USD を超えたら、係の表（llm-budget-route.BUDGET_ROLE_TABLE）の名札だけ OpenAI に回す。
    //   自動返信・申込以降は上で Claude に戻している。下の時刻の線・個人の値の網はそのまま通す（DeepSeek と同じ歯止め）。テストの間は使わない（試験は EXAM_BRAIN_PROVIDER）
    let budgetTarget: AltProviderConfig | null = null;
    let budgetFallback = true;
    // 2026-11-25 既定 on（=off で止まる）。読みは表にある名札の時だけ（budgetDecisionFor）
    if (!cfg.testMode && (process.env.LLM_BUDGET_ROUTE ?? "").trim().toLowerCase() !== "off") {
      try {
        const [{ budgetDecisionFor }, { supabase: sbBudget }] = await Promise.all([import("./llm-budget-route-server"), import("./supabase-server")]);
        // 2026-11-25 竹内さんの決め（案 A）: brain は brain-sweep の時だけ・Haiku の係は Luna（経路と元のモデルを渡す）
        const { httpRouteNow } = await import("./llm-budget-route-server");
        const d = await budgetDecisionFor(sbBudget, routeName, Date.now(), process.env, { httpRoute: await httpRouteNow(), claudeModel: typeof body?.model === "string" ? body.model : null });
        if (d.route === "openai" && d.model) {
          const oa = readProviderTarget(process.env, "openai");
          if (d.shadow || !oa) console.log(JSON.stringify({ tag: "llm-budget", route: routeName, role: d.role, model: d.model, shadow: d.shadow, noKey: !oa, reason: d.reason }));
          else { budgetTarget = { ...cfg, ...oa, model: d.model, routes: new Map() }; budgetFallback = d.fallbackToClaude; }
        }
      } catch (e) { console.warn("[llm-budget] 振り分けを決められない → 今まで通り:", e instanceof Error ? e.message : String(e)); }
    }
    // 2026-12-25 作業員W1（台帳 #1679・竹内さん 12/24「クロード超えそうならオープン AI でお願い」・KB d1175c5f）: BUDGET_OVER_LINE_OPENAI（段・コードの既定 all）。
    //   Claude の区切り（10日〜）の使用が線（既定 $190）に届いたら、予算の表で回らなかった係（本番のブレイン・書き手・書き直し・AIX の文・物件の読み）も OpenAI へ（app/lib/budget-over-line.ts）。
    //   冷えた関数は毎時の控えの1行で決める（#1677 ④・budgetSpendNow）。画像つき・スタッフが画面で待つ係・名前で Claude に固定した部品は Claude のまま。失敗は Claude に戻す。
    //   自動返信の番は上の 9/19 の歯止めで先に Claude（ここに来ない）。個人情報の網は下で OpenAI に回る番として通す（11/25 の決め・piiPassToOpenAI）
    //   替えるのは Claude に行く番だけ: LLM_ALT_ACTIONS に無い名札はここで OpenAI へ。DeepSeek に回る番は DeepSeek のまま（安い・書き手は試験で Sol が DeepSeek より下）、
    //   歯止め（申込以降・時刻の線・個人の値・審査の事情）で Claude に戻る時だけ piiPassToOpenAI が OpenAI に替える
    let overLineTarget: AltProviderConfig | null = null;
    if (!cfg.testMode && !budgetTarget && !brainProviderTarget && (process.env.LLM_BUDGET_ROUTE ?? "").trim().toLowerCase() !== "off") {
      try {
        const ol = await import("./budget-over-line");
        const claudeModel = typeof body?.model === "string" ? body.model : null;
        const noClaudeFallback = !!routeName && NO_CLAUDE_FALLBACK_ACTIONS.has(routeName);
        if (ol.overLineRoleOf(routeName, { claudeModel, noClaudeFallback })) {
          const { stageOnNow } = await import("./rollout");
          if (await stageOnNow(ol.OVER_LINE_SWITCH, convForGate, { kind: "all" })) {
            const [{ readBudgetConfig: rbOl }, { budgetSpendNow }, { supabase: sbOl }] = await Promise.all([import("./llm-budget-route"), import("./llm-budget-route-server"), import("./supabase-server")]);
            const bcfg = rbOl(process.env);
            const sp = await budgetSpendNow(sbOl, Date.now(), process.env);
            const pick = ol.overLinePick({ routeName, on: true, claudeSpendUsd: sp.claudeUsd, lineUsd: ol.overLineUsdOf(process.env, bcfg.claudeCreditUsd), openaiUsd: sp.openaiUsd,
              allowanceUsd: bcfg.openaiAllowanceUsd, stopShare: bcfg.openaiStopShare, hasImage: (body?.messages ?? []).some((m) => flattenContent(m.content) === null),
              claudeModel, noClaudeFallback, models: bcfg.models, brainModel: process.env.BRAIN_OPENAI_MODEL ?? null });
            const oa = pick.go ? readProviderTarget(process.env, "openai") : null;
            if (pick.go && oa && pick.model) {
              overLineTarget = { ...cfg, ...oa, model: pick.model, routes: new Map(), ...(pick.profileVersion ? { profileVersion: pick.profileVersion } : {}) };
              if (!shouldRouteAlt(cfg, routeName, sysHead)) { budgetTarget = overLineTarget; budgetFallback = true; }
            }
            if (pick.over) console.log(JSON.stringify({ tag: "llm-budget:over-line", route: routeName, role: pick.role, openai: !!overLineTarget, now: !!budgetTarget, model: overLineTarget ? pick.model : null, why: pick.go && !oa ? "OpenAI の鍵が無い" : pick.why, from: sp.from, conversationId: convForGate }));
          }
        }
      } catch (e) { console.warn("[llm-budget:over-line] 決められない → 今まで通り:", e instanceof Error ? e.message : String(e)); }
    }
    // 2026-11-30 作業員L（#670 ①・統括役の決め）: 場面ごとの切り替えの表（PROVIDER_SCENE_TABLE・段階で読む・既定 off）。予算で回っていない番だけ、
    //   場面の行（rollout_overrides の PROVIDER_SCENE:<brain|writer>:<場面>）が on なら OpenAI へ。下の歯止め（個人の値・審査の事情・申込以降）はそのまま通す
    // 2026-12-01 作業員L: ブレインの全体のスイッチ（BRAIN_PROVIDER_OPENAI）が決めた相手（予算で回っていない番だけ）
    if (!budgetTarget && brainProviderTarget) { budgetTarget = brainProviderTarget; budgetFallback = true; }
    if (!cfg.testMode && !budgetTarget && headers.get("x-sumora-scene")) {
      try {
        const { sceneRouteToOpenAI } = await import("./provider-scene-route");
        let hit = await sceneRouteToOpenAI(routeName, headers.get("x-sumora-scene"), convForGate);
        // 2026-12-01 作業員L（竹内さん 12/01「月 $200」）: ブレインの名札は場面の行でも OpenAI の枠×0.95 で Claude に戻す（使用額が読めない時も Claude）
        if (hit) {
          const bp = await import("./brain-provider-switch");
          if (bp.isBrainRouteName(routeName)) {
            const [{ readBudgetConfig: rbc }, { budgetSumsNoWait }, { supabase: sbBp }] = await Promise.all([import("./llm-budget-route"), import("./llm-budget-route-server"), import("./supabase-server")]);
            const bcfg = rbc(process.env);
            const s = budgetSumsNoWait(sbBp, Date.now(), process.env);
            const pick = bp.brainProviderPick({ routeName, on: true, autoSend: false, autoSendOn: false, openaiUsd: s ? s.openaiUsd : null, allowanceUsd: bcfg.openaiAllowanceUsd, stopShare: bcfg.openaiStopShare });
            if (!pick.openai) { console.log(JSON.stringify({ tag: "provider-scene", route: routeName, scene: headers.get("x-sumora-scene"), name: hit.name, openai: false, why: pick.why, conversationId: convForGate })); hit = null; }
          }
        }
        const oa = hit ? readProviderTarget(process.env, "openai") : null;
        if (hit && oa) {
          const { readBudgetConfig, BUDGET_ROLE_TABLE } = await import("./llm-budget-route");
          const model = readBudgetConfig(process.env).models[hit.route] ?? BUDGET_ROLE_TABLE[hit.route].model;
          budgetTarget = { ...cfg, ...oa, model, routes: new Map() }; budgetFallback = true;
          console.log(JSON.stringify({ tag: "provider-scene", route: routeName, scene: headers.get("x-sumora-scene"), name: hit.name, model, conversationId: convForGate }));
        }
      } catch (e) { console.warn("[provider-scene] 決められない → 今まで通り:", e instanceof Error ? e.message : String(e)); }
    }
    // 2026-11-25 竹内さんの決め: 個人情報の歯止めの番の書き手は、線を超えている間だけ OpenAI の書き手の版で（歯止めに当たった時だけ使う控え）
    let piiWriterTarget: AltProviderConfig | null = null;
    const piiToOpenAI = !cfg.testMode && budgetPiiToOpenAIOn() && (process.env.LLM_BUDGET_ROUTE ?? "").trim().toLowerCase() !== "off";
    if (piiToOpenAI && !budgetTarget && (routeName === "reply_generate" || routeName === "reply_generate_flash")) {
      try {
        const [{ budgetDecisionFor, httpRouteNow }, { supabase: sbBudget }] = await Promise.all([import("./llm-budget-route-server"), import("./supabase-server")]);
        const d = await budgetDecisionFor(sbBudget, routeName, Date.now(), process.env, { httpRoute: await httpRouteNow(), claudeModel: typeof body?.model === "string" ? body.model : null, piiWriter: true });
        const oa = d.route === "openai" && d.model && !d.shadow ? readProviderTarget(process.env, "openai") : null;
        if (oa) piiWriterTarget = { ...cfg, ...oa, model: d.model as string, routes: new Map(), profileVersion: BUDGET_PII_WRITER_PROFILE };
      } catch { /* 決められなければ今まで通り */ }
    }
    /** 個人情報の歯止めに当たった時: OpenAI に回る番（線を超えている・許す設定）なら越えて OpenAI へ。DeepSeek には決して回さない */
    const piiPassToOpenAI = (why: string): boolean => {
      if (!piiToOpenAI) return false;
      if (!budgetTarget && piiWriterTarget) { budgetTarget = piiWriterTarget; budgetFallback = true; }
      // 2026-12-25 作業員W1（#1679）: Claude の線を越えている間は、DeepSeek に回る番が歯止めで Claude に戻る時も OpenAI へ（DeepSeek には決して回さない）
      if (!budgetTarget && overLineTarget) { budgetTarget = overLineTarget; budgetFallback = true; }
      if (!budgetTarget || budgetTarget.provider !== "openai") return false;
      console.log(JSON.stringify({ tag: "llm-budget:pii-to-openai", route: routeName, why, model: budgetTarget.model }));
      return true;
    };
    // 2026-12-31 作業員W2（#2097・竹内さんの答え 2415b490）: 試験で回全体が OpenAI の時だけ、返信の入口が審査の事情だけで blocked にした番（箱の screeningOnlyBlocked）は
    //   申込以降の印・時刻の線（blocked）の歯止めを越えて OpenAI へ（examScreenScopeTarget・本番は testMode が null＝通らない・DeepSeek には出さない・Claude に戻さない）
    const examScope = cfg.testMode ? examScreenScopeTarget(cfg, routeName, scope, typeof body?.model === "string" ? body.model : null, process.env) : null;
    const examPath: { v: ExamScreenPath | null } = { v: null };
    const examScreenPass = (why: string): boolean => {
      if (!examScope) return false;
      if (examPath.v !== "scope") console.log(JSON.stringify({ tag: "llm-test:scope-screening", route: routeName, why, to: "openai", model: examScope.model, conversationId: convForGate }));
      budgetTarget = { ...cfg, ...examScope, routes: new Map() }; budgetFallback = false; examPath.v = "scope";
      return true;
    };
    if (postApplyHere && !piiPassToOpenAI("申込以降") && !examScreenPass("申込以降の印（審査の事情だけ）")) return toClaude("申込以降の会話（個人情報の歯止め・YUMA なら status_manual_back_at を最新に）");
    if (!budgetTarget && !shouldRouteAlt(cfg, routeName, sysHead)) return toClaude("LLM_ALT_ACTIONS に無い名札");

    // 2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、切り替えたところ以降渡せば個人情報防げる」: 二重の鍵。
    //   入口が線を引いた印（ヘッダ優先・無ければリクエストの箱）が無い会話の呼び出し・blocked は回さない。
    //   cut（線より後だけに切った）の時は、線より前のお客様の発言が本文に残っていないかを網で見る（入口の取りこぼしの最後の歯止め）
    // 2026-10-01: テストの間だけ、YUMA（竹内さん本人のテスト用の会話）で印が無い呼び出しは「全部渡してよい」と読む
    //   （10/01 08:03 の brain_fresh 30回は、スクリプトが印を置かずに呼んで黙って Claude に行っていた。YUMA 以外は上で断っている）
    const markRaw = parseCutoffMark(headers.get(LLM_CUTOFF_HEADER)) ?? scope?.mark ?? null;
    //   2026-10-09: LINE につながっていないテスト専用の会話（YUMA2〜）も YUMA と同じ（isTestOnlyConversation）
    const mark: CutoffMark | null = markRaw ?? (cfg.testMode && isTestOnlyConversation(convForGate) ? { kind: "all" } as CutoffMark : null);
    const gate = cutoffGateDecision({ conversationId: convForGate, inScope: !!scope, mark });
    if (gate !== "route" && !piiPassToOpenAI(`時刻の線（${gate}）`) && !(gate === "claude:blocked" && examScreenPass(`時刻の線（${gate}）`))) {
      console.warn("[llm-alt] 時刻の線の印なし・渡さない会話 → Claude のまま", JSON.stringify({ route: routeName, gate, conversationId: convForGate }));
      return toClaude(`時刻の線（${gate}）`);
    }
    if (mark?.kind === "cut") {
      let leaks = -1;
      try { leaks = countCutoffLeaks(altBodyText(body), scope?.netChunks ? await scope.netChunks() : []); } catch { leaks = -1; }
      if (leaks !== 0 && !piiPassToOpenAI("線より前の発言")) {
        // -1 ＝ 網の材料が読めない（fail-closed）
        console.warn("[llm-alt] 線より前のお客様の発言が本文に残っている → Claude のまま", JSON.stringify({ route: routeName, leaks, conversationId: convForGate }));
        return toClaude("線より前のお客様の発言が本文に残っている");
      }
    }
    // 2026-10-21 竹内さんの決定（ec4d5990）: 印 masked（2番手で申込中・並行で探す）は出口の網が動いている時だけ渡す（伏せる仕組みが止まっていれば Claude）
    const reapplyNet = (mark?.kind === "cut" || mark?.kind === "masked") && altReapplyGateEnabled(process.env);
    if (mark?.kind === "masked" && !reapplyNet && !piiPassToOpenAI("masked")) return toClaude("印 masked だが出口の網（LLM_ALT_PII_GATE / LLM_ALT_REAPPLY_GATE）が止まっている");
    // 2026-10-21 竹内さんの決定（414dc9d4）「申込中のところのお客さんの情報マスキングすればちゃんと DeepSeek に渡せる」:
    //   線のある呼び出し（cut）と masked は、網に当たったら Claude に戻す前に、まず申込情報の値（年収・生年月日・勤務先・書類の読み取り・申込フォームの欄・携帯・メール）を
    //   伏せ字に置き換える（alt-pii-gate.maskAltBody）。置き換えた後にまだ値が残る時だけ Claude。審査の事情は伏せずに Claude（下の網）。止める REAPPLY_MASK_INSTEAD=off
    let maskedRemain: string | null = null;
    if (reapplyNet && maskInsteadEnabled(process.env)) {
      const mk = maskAltBody(body);
      maskedRemain = mk.remain;
      if (!mk.remain) {
        if (mk.changed) console.log(JSON.stringify({ tag: "llm-alt:masked-application-values", route: routeName, mark: mark?.kind, conversationId: convForGate }));
        body = mk.masked;
      }
    }
    const maskMode = reapplyNet && maskInsteadEnabled(process.env);
    // 2026-10-01 再生の場面に記入済みの申込フォームが混ざり DeepSeek に渡った事故（⑦・会話 ae321772）: テストの間は個人の値がある本文を送らない（本番は null）
    const piiRefusal = testPiiRefusal(process.env, altBodyText(body), "DeepSeek");
    if (piiRefusal) blockAndThrow(piiRefusal);
    // 2026-10-15 竹内「個人情報は渡さないのを徹底」: 本番でも、回す本文に個人の値（携帯番号・メール・記入済みの申込フォーム・生年月日・個人番号・口座番号）が
    //   残っていれば DeepSeek に出さない（入口の伏せ漏れの最後の歯止め・alt-pii-gate.ts）。実データ 10/01〜15 の 2,830通: 伏せた後も当たる通 6
    //   （空白区切りの携帯番号・記入済みの申込フォーム＝申込へ を押す前に届くと時刻の線が引かれない）・スタッフ／AIX の通 0。
    //   物件の判断・読み取り（Claude に倒さない名札）は送らずに失敗にする。費用0の行を残す（後から回数を数える）。止める LLM_ALT_PII_GATE=off
    // 2026-10-21（023ec7bd）申込から戻ったお客様（線より後だけに切った呼び出し＝cut）は、messages の本文に申込情報の名残（年収・生年月日らしい日付・勤務先・
    //   本人確認書類／収入の書類の読み取り・申込フォームの欄・入口で伏せた跡）が1つでもあれば Claude（alt-pii-gate.altPiiSignalReapply）。止める LLM_ALT_REAPPLY_GATE=off
    const piiGate = altPiiGateEnabled(process.env)
      // 伏せる形（maskMode）: 伏せきれなかった値（maskedRemain）・伏せた後の値の網・審査の事情だけで戻す（欄の見出し・伏せ字の跡では戻さない）
      ? maskMode
        ? maskedRemain
          ?? altPiiSignal(altBodyText(body))
          ?? (screeningPiiClaudeEnabled() ? (screeningSensitiveSignal(stripScreeningStaticTexts((body.messages ?? []).map((m) => flattenContent(m.content) ?? "").join("\n"))) ? "審査の事情" : null) : null)
        : altPiiSignal(altBodyText(body))
        ?? (reapplyNet
          ? altPiiSignalReapply((body.messages ?? []).map((m) => flattenContent(m.content) ?? "").join("\n"))
            // 2026-10-21 確かめ役: AIX は会話の材料を system の動的な塊に入れる → system にも値だけの網（指示文の語では止めない）
            ?? altPiiSignalReapplyValues(flattenContent(body.system))
            // 2026-10-21 確かめ役: 線より後に作ったセーブデータ・会話の方向にも審査の事情（夜職・滞納・名義…）が持ち越される（実データ 4a79a43e のセーブデータ）。
            //   入口の会話単位の判定（SCREENING_PII_CLAUDE）の取りこぼしの歯止めとして、線のある呼び出しの messages にも当てる
            ?? (screeningPiiClaudeEnabled() ? (screeningSensitiveSignal(stripScreeningStaticTexts((body.messages ?? []).map((m) => flattenContent(m.content) ?? "").join("\n"))) ? "審査の事情" : null) : null)
          : null)
      : null;
    if (piiGate && !piiPassToOpenAI(`本文に個人の値（${piiGate}）`)) {
      recordAltUsage({ model: targetConfigFor(cfg, routeName).model, action: routeName, conversationId: convForGate, usage: {}, status: 0, errorType: "alt_skipped_pii",
        durationMs: 0, stream: !!body.stream, sysHead, sysKeyFull, maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : null });
      console.warn("[llm-alt] 本文に個人の値 → DeepSeek に出さない", JSON.stringify({ route: routeName, signal: piiGate, conversationId: convForGate,
        ...(piiGate === "審査の事情" ? { at: screeningLocateForLog(body.messages) } : {}) }));
      if (routeName && NO_CLAUDE_FALLBACK_ACTIONS.has(routeName)) throw new Error(`${routeName}: 本文に個人の値（${piiGate}）があるので DeepSeek に送らない（Claude には倒さない）`);
      return toClaude(`本文に個人の値（${piiGate}）`);
    }
    // 2026-11-25 作業員L（竹内さんの決め 11/25 昼・予算の振り分けの既定 on）: OpenAI に回す呼び出しは、印（all・cut・masked・会話なし）に関わらず
    //   messages に審査の事情があれば Claude（印 all の呼び出しは入口の会話単位の判定に頼っていた＝統括の受け口・brain-sweep・学びは入口が違う）。
    //   試験 app/lib/__tests__/llm-budget-on-privacy.test.ts で見つけた穴。止める SCREENING_PII_CLAUDE=off（DeepSeek の網と同じ）
    // 2026-11-25 統括役の頼み（竹内さんの決め）: この網は DeepSeek には必ず残す（印 all でも本文に審査の事情があれば DeepSeek に出さない）・
    //   OpenAI には LLM_BUDGET_PII_TO_OPENAI=off の時だけ（既定は OpenAI に回してよい）
    const toOpenAINow = !!budgetTarget && budgetTarget.provider === "openai";
    if (screeningPiiClaudeEnabled() && (!toOpenAINow || !piiToOpenAI)) {
      const sens = screeningSensitiveSignal(stripScreeningStaticTexts((body.messages ?? []).map((m) => flattenContent(m.content) ?? "").join("\n")));
      // 2026-11-27 作業員L（竹内さんの決め 11/25・11/27）: 試験（deepseek-all）の入口の読み（conductor_intake）だけ、本番と同じ道（OpenAI・統括の係のモデル）へ。
      //   DeepSeek には出さない（この番は DeepSeek に行かない）。OpenAI が失敗しても Claude には戻さない（試験の歯止め）。入り切り LLM_TEST_ALLOW_INTAKE_OPENAI=on
      const examOa = sens && cfg.testMode && examIntakeToOpenAI(process.env, routeName) ? readProviderTarget(process.env, "openai") : null;
      // 2026-11-29 作業員L（#670・統括役: 試験の OpenAI の比べで書き手・ブレインの番が審査の事情の網で Claude に戻され、試験の歯止めで止まり全部「生成に失敗」だった）:
      //   試験で OpenAI を名指しした係（EXAM_WRITER_PROVIDER・EXAM_BRAIN_PROVIDER=openai）は、本番と同じく OpenAI に回してよい（竹内さんの決め 11/25「OpenAI は可」・DeepSeek には出さない）
      // 2026-12-31 作業員W2（#2097・竹内さんの答え 2415b490）: 試験で回全体が OpenAI の時だけ、書き手・ブレインの外の名札も (箱)（審査の事情だけの blocked）→ (網)（4つの名札）の順で
      //   本番と同じ OpenAI のモデルへ（examScreenOtherOf・どちらも無ければ null＝今まで通り止める）。新しい道の答えには印を付ける（試験の録音が録らない）
      const examOther = sens && cfg.testMode ? examScreenOtherOf(cfg, routeName, examScope, typeof body.model === "string" ? body.model : null, process.env) : null;
      const examRoleOa = sens && cfg.testMode ? (isWriterRouteName(routeName) ? cfg.examWriter : isBrainRouteName(routeName) ? cfg.examBrain : examOther?.target) ?? null : null;
      if (sens && !examOa && examRoleOa && examRoleOa.provider === "openai") {
        budgetTarget = { ...cfg, ...examRoleOa, routes: new Map() }; budgetFallback = false;
        if (examOther) examPath.v = examOther.path;
        console.log(JSON.stringify({ tag: "llm-test:role-screening", route: routeName, to: "openai", model: examRoleOa.model, category: sens.category, conversationId: convForGate }));
      } else if (sens && examOa) {
        const { readBudgetConfig, BUDGET_ROLE_TABLE } = await import("./llm-budget-route");
        const model = readBudgetConfig(process.env).models.conductor ?? BUDGET_ROLE_TABLE.conductor.model;
        budgetTarget = { ...cfg, ...examOa, model, routes: new Map() }; budgetFallback = false;
        // 印（届いたかを見る用・統括役の B）: 入口の読みが審査の事情の網に当たって OpenAI に回った番
        console.log(JSON.stringify({ tag: "llm-test:intake-screening", route: routeName, to: "openai", model, category: sens.category, conversationId: convForGate }));
      } else if (sens && cfg.testMode && examSpareTarget(process.env) && takeExamSpareCall(process.env)) {
        // 2026-12-25 作業員W2（#1680・KB 061d883d）: 試験だけ、網に当たる呼び出しを OpenAI の余りへ（回数は関所の EXAM_OPENAI_SPARE_MAX_CALLS まで・DeepSeek には出さない・Claude に戻さない）
        const spareOa = examSpareTarget(process.env)!;
        budgetTarget = { ...cfg, ...spareOa, routes: new Map() }; budgetFallback = false;
        console.log(JSON.stringify({ tag: "llm-test:spare-screening", route: routeName, to: "openai", model: spareOa.model, category: sens.category, conversationId: convForGate, n: examSpareCallsTaken() }));
      } else if (sens && !(overLineTarget && piiPassToOpenAI(`審査の事情（${sens.category}）`))) { // 2026-12-25 W1（#1679）: 線を越えている間は Claude でなく OpenAI
        if (cfg.testMode && routeName === INTAKE_OPENAI_ACTION) console.log(JSON.stringify({ tag: "llm-test:intake-screening", route: routeName, to: "blocked", category: sens.category, conversationId: convForGate }));
        if (cfg.testMode) noteSpareProblemBlocked(process.env); // 2026-12-25 作業員W2（#1680 ③）: 名簿の問題の回なのに止めた（1回の答えの上限・道の抜け）を数える（流れの点検 exam_openai_spare）
        // 2026-12-09 作業員D: どの通・塊・語で当たったか（記録だけ・答えは変えない）。語と見出しは決まった物だけ
        console.warn("[llm-alt] 本文に審査の事情 → 別クラウドに出さない", JSON.stringify({ route: routeName, to: toOpenAINow ? "openai" : cfg.provider, category: sens.category, conversationId: convForGate, at: screeningLocateForLog(body.messages), ...(cfg.testMode ? { line: screeningHitLineForTest(body.messages, sens.word) } : {}) }));
        return toClaude(`本文に審査の事情（${sens.category}）`);
      }
    }
    // 2026-10-20 竹内「個人情報が絡む部分はかならずクロードにする」: 学びの経路（learn_*）は会話をまとめて読む（会話の呼び出しの印が無い）ので、
    //   今は全部 Claude だが（LLM_ALT_ACTIONS に無い・実数 30日 1,210回すべて Claude）、将来 DeepSeek に回した時に審査の事情
    //   （screening-sensitive.ts）が messages（system は除く＝指示文の語で止めない）に入っていれば Claude に戻す。戻す SCREENING_PII_CLAUDE=off
    if (routeName?.startsWith("learn_") && screeningPiiClaudeEnabled() && !(budgetTarget && piiToOpenAI)) {
      const sens = screeningSensitiveSignal(stripScreeningStaticTexts((body.messages ?? []).map((m) => flattenContent(m.content) ?? "").join("\n")));
      if (sens) {
        console.warn("[llm-alt] 学びの本文に審査の事情 → Claude のまま", JSON.stringify({ route: routeName, category: sens.category, at: screeningLocateForLog(body.messages) }));
        return toClaude(`学びの本文に審査の事情（${sens.category}）`);
      }
    }
    // 開発環境だけ: DeepSeek に送る本文を書き出す（線より前の中身が入っていないかを目で確かめる用・本番では VERCEL_ENV が付くので動かない）
    if (process.env.DEBUG_PROMPT_DIR && !process.env.VERCEL_ENV) {
      try {
        const fs = await import("node:fs");
        fs.writeFileSync(`${process.env.DEBUG_PROMPT_DIR}/alt-${routeName}-${Date.now()}.txt`, `mark=${mark ? JSON.stringify(mark) : "none"} conversation=${convForGate ?? "-"}\n\n${altBodyText(body)}`, "utf8");
      } catch { /* 書けなくても止めない */ }
    }

    // 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」）:
    //   試験だけ、名簿の問題の回（EXAM_OPENAI_SPARE_NOW が名簿の問題）は、網に当たらず DeepSeek に行く呼び出しも OpenAI の余りへ（網に当たる物は上の余りの道）。
    //   網に当たる名札は組で違う（12/24 の rt-main-1224r／rt-on-1224r: 網に当たった 27問のうち 7問で名札の集合が違う）＝網の当たりだけで回すと、同じ問題の同じ番が
    //   main は DeepSeek・on は OpenAI になる。入口の読み（conductor_intake）は入口の道が on なら同じく統括の係のモデル（網に当たった時の道と揃える）。
    //   上限（1回の答え EXAM_OPENAI_SPARE_PER_REP_MAX）を超えた・OpenAI の使用が試験の線に届いた（W1 #1679 の examOpenaiStopWhy・止める順 裏の比べ→試験→本番）時は DeepSeek のまま。
    //   DeepSeek 以外の相手（名前ごとの振り分け等）は替えない
    if (cfg.testMode && !budgetTarget && spareNowKeyOf(process.env)) {
      const spareOa = targetConfigFor(cfg, routeName).provider === "deepseek" ? examSpareTarget(process.env) : null;
      const lineOff = (process.env.EXAM_OPENAI_STOP_LINE ?? "").trim().toLowerCase() === "off";
      if (spareOa && (lineOff || !(await examOpenaiStopWhy())) && takeExamSpareCall(process.env)) {
        let model = spareOa.model;
        if (examIntakeToOpenAI(process.env, routeName)) { const { readBudgetConfig, BUDGET_ROLE_TABLE } = await import("./llm-budget-route"); model = readBudgetConfig(process.env).models.conductor ?? BUDGET_ROLE_TABLE.conductor.model; }
        budgetTarget = { ...cfg, ...spareOa, model, routes: new Map() }; budgetFallback = false;
        console.log(JSON.stringify({ tag: "llm-test:spare-problem", route: routeName, to: "openai", model, problem: spareNowKeyOf(process.env), conversationId: convForGate, n: examSpareCallsTaken() }));
      }
    }
    const started = Date.now();
    const conversationId = headers.get(LLM_CONVERSATION_HEADER);
    // 2026-09-29 名前ごとの振り分け（LLM_ALT_ROUTES）があればその相手（Qwen 等）・無ければ主の相手
    const target = budgetTarget ?? targetConfigFor(cfg, routeName);
    // 2026-12-25 作業員W1（#1679・止める順 裏の比べ→試験→本番）: 試験で OpenAI に送る番は、OpenAI の使用が試験の線に届いたら送らない（本番の線を最後まで残す）。止める EXAM_OPENAI_STOP_LINE=off
    if (cfg.testMode && target.provider === "openai" && (process.env.EXAM_OPENAI_STOP_LINE ?? "").trim().toLowerCase() !== "off") {
      const stopWhy = await examOpenaiStopWhy();
      if (stopWhy) blockAndThrow(stopWhy);
    }
    // 2026-10-15 Claude に作り直してよい呼び出しか（物件の判断・読み取り・テストの間・LLM_ALT_FALLBACK=off は戻さない＝遮断もしない）
    const mayFallBack = budgetTarget ? budgetFallback : guard.enabled && cfg.fallbackToAnthropic && !cfg.testMode && !(routeName && NO_CLAUDE_FALLBACK_ACTIONS.has(routeName));
    // Claude に戻す時、呼び出し側の signal が DeepSeek を待つ間に切れていたら新しい 45秒で送る
    //   （10/15 13:01 AIX property_check_result: DeepSeek 90秒の後に 25秒の signal で Claude を呼び 3ms で fetch_error）
    const claudeInit = (): RequestInit | undefined => (guard.enabled && init?.signal?.aborted ? { ...init, signal: AbortSignal.timeout(45_000) } : init);
    const breaker = mayFallBack ? breakerFor(target, guard) : null;
    if (breaker?.isOpen()) {
      // 回路の遮断中: DeepSeek を試さず最初から Claude（待ちを払わない）。費用を後から数えられるよう0円の行を1つ残す
      recordAltUsage({
        model: target.model, action: routeName, conversationId: headers.get(LLM_CONVERSATION_HEADER), usage: {},
        status: 0, errorType: "alt_skipped_breaker", durationMs: 0, stream: !!body.stream,
        sysHead, sysKeyFull, maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : null,
      });
      console.warn("[llm-alt] DeepSeek の回路を遮断中 → 最初から Claude", JSON.stringify({ route: routeName, ...breaker.state() }));
      return original(input as RequestInfo, init);
    }
    try {
      const writeUsage = (usage: Record<string, number>, ms: number, errorType: string | null = null) => recordAltUsage({
        model: target.model, action: routeName, conversationId,
        usage, status: 200, errorType, durationMs: ms, stream: !!body.stream,
        sysHead, sysKeyFull, maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : null,
      });
      const res = target.provider === "bedrock"
        ? await callBedrock(target, body)
        // 1文字ずつの形は応答を読み切ってから usage が分かるので、コールバックで受ける（切れた時も errorType 付きで1行）
        : await callOpenAICompatible(target, body, original, (u, errorType) => writeUsage(u as unknown as Record<string, number>, Date.now() - started, errorType), guard, routeName);
      if (!res) {
        // 物件の判断・読み取りは変換できなくても Claude に倒さない（呼び出し側が「読み取れなかった」の印を付ける）
        if (routeName && NO_CLAUDE_FALLBACK_ACTIONS.has(routeName)) throw new Error(`${routeName}: DeepSeek に送れない形（Claude には倒さない）`);
        // テスト用の切り替えでも画像つきは DeepSeek（文字だけ）に送れない。2026-10-01: 黙って Claude にせず止める（extract_estimate 7回が漏れていた）
        return toClaude("DeepSeek に送れない形（画像つき・1文字ずつの形 等）"); // 画像等は今までどおり（本番）
      }
      breaker?.onSuccess();
      const ms = Date.now() - started;
      console.log("[llm-alt]", JSON.stringify({ route: routeName, provider: target.provider, model: target.model, stream: !!body.stream, ms, ...(cfg.testMode ? { testMode: cfg.testMode } : {}) }));
      // 2026-09-19 本番の検証で見つけた穴: fetch の出口の記録は Anthropic 宛てだけを見るので、
      //   別クラウドに回った分は1行も残らなかった（費用も質も後から追えない）。ここで自分で書く。
      //   1文字ずつの形は上のコールバックで書くので、ここでは読み切りの形だけ
      if (!body.stream) {
        try {
          const clone = res.clone();
          clone.json().then((j: { usage?: Record<string, number> }) => writeUsage(j.usage ?? {}, ms)).catch(() => { });
        } catch { /* 記録の失敗で応答を止めない */ }
      }
      if (examPath.v) examScreenRouteByRes.set(res, examPath.v); // 2026-12-31 作業員W2（#2097）: 新しい道（網・箱）の答えの印＝試験の録音が録らない（examScreenRouteOf・本番は付かない）
      return res;
    } catch (e) {
      // 2026-10-01 テストの歯止めで止めた物（画像つき等）は DeepSeek の失敗ではない＝そのまま投げる（本番では起きない）
      if (e instanceof LlmTestBlockedError) throw e;
      const busy = isBusyFailure(e);
      breaker?.onFailure(busy);
      console.warn("[llm-alt] failed:", String(e), JSON.stringify({ route: routeName, busy, ...(breaker ? breaker.state() : {}) }));
      // 失敗も1行残す（フォールバックの回数が後から数えられる）
      recordAltUsage({
        model: target.model, action: routeName, conversationId, usage: {},
        status: 0, errorType: altFailureType(e), durationMs: Date.now() - started,
        sysHead, sysKeyFull, maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : null,
      });
      // 2026-11-24 #670: 予算で OpenAI に回した物は係の表の fallbackToClaude で決める（既定は全部 Claude に戻す＝下書きが出ないのを避ける）
      if (budgetTarget) { if (!budgetFallback) throw e; return original(input as RequestInfo, claudeInit()); }
      if (!cfg.fallbackToAnthropic) throw e;
      // 2026-09-26 テスト用の切り替えの間は**失敗しても Claude に戻さない**（失敗は失敗として出す）。
      //   理由: 戻すと、費用が黙って Claude に漏れる＋「DeepSeek で回したつもりの結果」が実は Claude の結果になり、試行錯誤の比較が混ざる。
      //   最終チェック等の呼び出し側はそれぞれ失敗時の扱い（fail-open 等）を持っているので、テストではそれがそのまま見える。
      //   本番（testMode は常に null）はここを通らない＝今までどおり Anthropic にフォールバック
      // 2026-12-02 作業員L 2代目（D の調べ: 12/02 1:01 に deepseek-v4-pro の時間切れ 60秒が同じ番で3件＝混雑・試験の間は Claude に戻さないので、その回が丸ごと外れて揺れに見えた）:
      //   試験の間だけ、混雑の失敗（時間切れ・5xx・429）は1回だけ同じ要求を送り直す（本番＝testMode が無い時は通らない・EXAM_BUSY_RETRY=off で止める）
      if (testBusyRetryOk({ testMode: cfg.testMode, busy, retried: !!(init as Record<symbol, unknown> | undefined)?.[TEST_BUSY_RETRIED], bodyIsString: typeof init?.body === "string" }, process.env)) {
        console.warn(`[llm-test-mode] DeepSeek の混雑の失敗（${routeName}）→ 1回だけ送り直す: ${String(e).slice(0, 120)}`);
        return (globalThis.fetch as typeof fetch)(input as RequestInfo, { ...init, [TEST_BUSY_RETRIED]: true } as RequestInit);
      }
      if (cfg.testMode) { console.error(`[llm-test-mode] ⛔ DeepSeek が失敗（${routeName}）。テストの間は Claude に戻さない: ${String(e).slice(0, 200)}`); throw e; }
      if (routeName && NO_CLAUDE_FALLBACK_ACTIONS.has(routeName)) throw e; // 物件の判断・読み取りは Claude に倒さない
      return original(input as RequestInfo, claudeInit()); // 失敗したら今までどおり Anthropic で返す
    }
  }) as typeof fetch;
  (globalThis.fetch as unknown as Record<string, unknown>)[ALT_FETCH_MARK] = true;
  (globalThis.fetch as unknown as Record<symbol, unknown>)[ALT_INNER_BOX] = box;
  installed = true;
  (globalThis as unknown as Record<string, unknown>)[ALT_INSTALLED_KEY] = true;
  console.log("[llm-alt] installed", JSON.stringify({ provider: cfg.provider, model: cfg.model, actions: [...cfg.actions],
    ...(cfg.routes.size > 0 ? { routes: [...cfg.routes.entries()].map(([k, v]) => `${k}=${v.provider}:${v.model}`) } : {}),
    ...(cfg.testMode ? { testMode: cfg.testMode } : {}) }));
  if (cfg.testMode) console.warn(`[llm-test-mode] ${cfg.testMode}: ブレインも含めて全部の Claude 呼び出しを ${cfg.provider}（${cfg.model}）に回す・Claude に行く物は止める（LLM_TEST_ALLOW_CLAUDE で名札ごとに通す）・失敗しても Claude に戻さない（ローカル専用・手順書 memory/test_protocol_brain.md）`);
  return true;
}

/** JSON にする前に、孤立したサロゲート（絵文字の半分）を U+FFFD に置き換える（DeepSeek は孤立した \udXXX を受け付けない） */
export function wellFormedJson(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === "string" ? x.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�") : x));
}
