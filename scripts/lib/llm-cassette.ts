// scripts/lib/llm-cassette.ts — 試験・テストで呼んだ LLM の「要求」と「答え」を録って、同じ要求なら録った答えを返す（API を呼ばない）
//
// 2026-10-15 竹内「テストの時 API 使いすぎてる。もっと質高く重点的に API も節約してテストを回す」
//   決まり・出口・材料の選び方だけの直しは、ブレイン・下書きの要求（プロンプト）が変わらない → 答えも同じで良い＝呼ぶ必要が無い。
//   要求が変わった所（直した所の材料・指示）だけ本当に呼ぶ。
//
// 置き場: 既定 <倉庫の根>/.claude/exam-cache/llm-cassette/（全部の作業ツリーで共有・.gitignore・伏せた会話が入るので倉庫に上げない）。LLM_CASSETTE_DIR で変える。
// モード（LLM_CASSETTE）:
//   off    … 何もしない
//   record … 全部本当に呼び、要求と答えを録る（試験の既定）
//   replay … 要求が同じなら録った答えを返す。無い・変わった物だけ本当に呼んで録る
//   strict … 要求が同じなら録った答え。無い・変わった物は呼ばずに失敗（400）にし、どこが変わったかを出す（API 0回の確かめ）
//   probe  … 下の型の説明。LLM_CASSETTE_EMBED_LIVE=on（近い番の頼みの下ごしらえだけ・2026-12-27 #1698）は、録音の無い埋め込みだけ守りを通して本当に呼ぶ（下の EMBED_LIVE）
// 鍵: 宛先（host+path）＋名札（x-sumora-llm-action）＋本文（JSON を鍵の順に並べ、日時・UUID など毎回変わる物を伏せた物）の sha256。
//   LLM_CASSETTE_KEY=exact で伏せずに鍵にする。LLM_CASSETTE_MASK=<正規表現>,... で伏せる物を足す。
//   同じ要求を同じ回に何度も呼ぶ時（--repeat=3 の過半数）は n 回目に n 番目の録った答えを返す（足りなければ replay は本当に呼んで足す）。
// 置く場所: 共通の入口（llm-test-harness）が一番外に入れる＝別クラウドの包み・使用量の記録より外。
//   → 再生した呼び出しは llm_usage_logs に行が残らない（新しく呼んだ物だけが数に入る）。録った時の usage から「呼んでいたら幾ら」を出す。
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { resolveRouteName, testDeepseekModelOverride, isBrainRouteName, isWriterRouteName, altStreamUsageOf, isExamConductorRouteName, examConductorModelOf, examScreenRouteOf, type ExamScreenPath } from "../../app/lib/llm-alt-provider";
import { examEnvFingerprint, readDotenvLocal } from "./exam-env-fp";
import { currentLane } from "./exam-lane";
import { realNow } from "./exam-clock";
import { pinTimeTolerantOn, sameExceptRelTime } from "./exam-pin-time-tolerant";
import { maskForEmbedding } from "../../app/lib/pii-mask";
import { usageRequestIdOf } from "../../app/lib/llm-batch-mark"; // 2027-01-01 作業員W2（#2202）: バッチの答えの頭→記録と同じ request_id（半額の印）
// 2027-01-01 作業員W1（#2193 案1）: 名前を取らずに入れ物ごと読む＝main の子（brain-exam-main・今の台本を写して main の app/lib で回る）で正本の関数が無い版でも落ちない（brainJsonReaderOf）
import * as checkpointFormat from "../../app/lib/checkpoint-format";

/** 2026-10-18: LLM_TEST_DS_MODEL_BY_ACTION で替えた名札のモデル（無ければ null）。名札の無い返信生成は system の先頭で見分ける（llm-alt と同じ） */
function actionModelOverride(env: Record<string, string | undefined>, action: string | null, body: string | null): string | null {
  // 2026-11-24 作業員L（#670）: 試験だけブレインを OpenAI に回す回（EXAM_BRAIN_PROVIDER=openai）は、ブレインの名札の鍵にモデルを足す（DeepSeek の録音を返さない）
  if ((env.EXAM_BRAIN_PROVIDER ?? "").trim().toLowerCase() === "openai") {
    let h = "";
    if (!action && body) { try { const sys = (JSON.parse(body) as { system?: unknown }).system; h = typeof sys === "string" ? sys : Array.isArray(sys) ? sys.map((b) => (b && typeof b === "object" && typeof (b as { text?: unknown }).text === "string" ? (b as { text: string }).text : "")).join("") : ""; } catch { h = ""; } }
    if (isBrainRouteName(resolveRouteName(action, h.slice(0, 200)))) return `openai:${(env.EXAM_BRAIN_MODEL ?? "").trim() || "gpt-6.2-sol"}:${(env.EXAM_BRAIN_REASONING ?? "").trim()}`;
  }
  if (["openai", "claude"].includes((env.EXAM_WRITER_PROVIDER ?? "").trim().toLowerCase())) {
    let h = "";
    if (!action && body) { try { const sys = (JSON.parse(body) as { system?: unknown }).system; h = typeof sys === "string" ? sys : Array.isArray(sys) ? sys.map((b) => (b && typeof b === "object" && typeof (b as { text?: unknown }).text === "string" ? (b as { text: string }).text : "")).join("") : ""; } catch { h = ""; } }
    if (isWriterRouteName(resolveRouteName(action, h.slice(0, 200)))) return (env.EXAM_WRITER_PROVIDER ?? "").trim().toLowerCase() === "claude" ? "claude-writer" : `openai-writer:${(env.EXAM_WRITER_MODEL ?? "").trim() || "gpt-6.2-sol"}:${(env.EXAM_WRITER_REASONING ?? "").trim()}${(env.EXAM_WRITER_GPT_NOTE ?? "").trim().toLowerCase() === "on" ? ":note" : ""}${(env.EXAM_WRITER_LEN_HINT ?? "").trim().toLowerCase() === "on" ? ":len" : ""}${(env.OPENAI_PROFILE_WRITER ?? "").trim() ? `:${(env.OPENAI_PROFILE_WRITER ?? "").trim()}` : ""}`;
  }
  // 2026-12-29 作業員W1（#2064・統括役の今回だけの許し）: 試験だけ入口の係を OpenAI に回す回（EXAM_CONDUCTOR_PROVIDER=openai）は、入口の名札（llm-alt-provider.isExamConductorRouteName）の鍵にモデルを足す（前の DeepSeek の入口の録音を返さない）。off の時の鍵は1字も変わらない
  if ((env.EXAM_CONDUCTOR_PROVIDER ?? "").trim().toLowerCase() === "openai") {
    if (isExamConductorRouteName(action)) return `openai-conductor:${examConductorModelOf(env)}`;
  }
  if (!(env.LLM_TEST_DS_MODEL_BY_ACTION ?? "").trim()) return null;
  let head = "";
  if (!action && body) {
    try {
      const sys = (JSON.parse(body) as { system?: unknown }).system;
      head = typeof sys === "string" ? sys : Array.isArray(sys) ? sys.map((b) => (b && typeof b === "object" && typeof (b as { text?: unknown }).text === "string" ? (b as { text: string }).text : "")).join("") : "";
    } catch { head = ""; }
  }
  return testDeepseekModelOverride(env, resolveRouteName(action, head.slice(0, 200)));
}

// 2026-12-09 作業員L2（EXAM_SELECT_INPUT_DIFF・統括役の決め）: probe＝積む前の同じコミットの on/off の比べ専用。同じ要求の録音があれば返す・無ければ呼ばずに
//   同じ名札の一番近い録音（nearestEntry＝要求が同じなら同じ物）を stub として返す（無ければ strict と同じ 400）。答えは本物ではない＝比べの「同じ所を通ったか」だけに使う
export type CassetteMode = "off" | "record" | "replay" | "strict" | "probe";
export const CASSETTE_HEADER = "x-llm-cassette";
/**
 * 試験の取り置きの根（録音・前の取り置き）。作業ツリー（.claude/worktrees/agent-*）ごとに分けると、他の担当が録った物・回した「前」が使えない
 * → 倉庫の根の .claude/exam-cache/（.gitignore）に全員で置く。EXAM_CACHE_DIR で変える。git が読めない時は scripts/.exam-cache
 */
export function examCacheRoot(env: Record<string, string | undefined> = process.env): string {
  const e = String(env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
export const DEFAULT_CASSETTE_DIR = join(examCacheRoot(), "llm-cassette");
/** LLM の宛先（ここに行く呼び出しだけ録る・再生する） */
export const LLM_HOSTS = [/(^|\.)api\.anthropic\.com$/, /(^|\.)api\.deepseek\.com$/, /(^|\.)api\.typesafe\.ai$/, /(^|\.)api\.openai\.com$/, /^dashscope[\w-]*\.aliyuncs\.com$/, /\.services\.ai\.azure\.com$/];

export function readCassetteMode(env: Record<string, string | undefined> = process.env): CassetteMode {
  const v = String(env.LLM_CASSETTE ?? "").trim().toLowerCase();
  return v === "record" || v === "replay" || v === "strict" || v === "probe" ? v : "off";
}

// ─── 鍵 ──────────────────────────────────────────────────────────────
/** 毎回変わる物（日時・UUID・時刻）を伏せる。答えの中身に効く物（金額・物件名・会話）は伏せない */
const BASE_MASKS: Array<[RegExp, string]> = [
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>"],
  // 2026-11-05 作業員8: 時差が「+00:00」「+00」「+0」（途中で切った時刻）と揺れ、同じ入力でも鍵が変わっていた（q179 の帳面 estimate_sheet@<ts>+00 / <ts>+0）＝時差は桁が欠けても伏せる
  [/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{1,2}(?::?\d{1,2})?(?!\d))?/g, "<ts>"],
  [/\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?/g, "<date>"],
  [/\d{1,2}月\d{1,2}日/g, "<md>"],
  [/(?<![\d/])\d{1,2}\/\d{1,2}(?![\d/])/g, "<md>"],
  [/(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)/g, "<hm>"],
  [/(?<!\d)\d{1,2}時\d{1,2}分/g, "<hm>"],
  [/\b1[6-9]\d{11}\b/g, "<ms>"],
  [/alt_[0-9a-z]{6,}/g, "<altid>"],
];
function extraMasks(env: Record<string, string | undefined>): Array<[RegExp, string]> {
  return String(env.LLM_CASSETTE_MASK ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => [new RegExp(s, "g"), "<mask>"] as [RegExp, string]);
}
export function maskVolatile(s: string, env: Record<string, string | undefined> = process.env): string {
  if (String(env.LLM_CASSETTE_KEY ?? "").trim() === "exact") return s;
  let out = s;
  for (const [re, rep] of [...BASE_MASKS, ...extraMasks(env)]) out = out.replace(re, rep);
  return out;
}
/** JSON を鍵の順に並べて文字にする（同じ中身なら同じ文字） */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as Record<string, unknown>).sort().map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
/** 鍵に入れる本文（JSON なら並べ直して伏せる・読めなければそのまま伏せる） */
export function normalizeBody(body: string, env: Record<string, string | undefined> = process.env): string {
  let s = body;
  try { const j = JSON.parse(body); s = stableStringify(cassetteNoCacheControl(env) ? dropCacheControl(j) : j); } catch { /* JSON でない */ }
  return maskVolatile(s, env);
}
/**
 * 2026-11-13 作業員8b（統括役の了承・下見が一度も当たらない元）: 入口の統括の録音2つ（q119・11/09 と 11/12）の本文の違いは
 *   system の cache_control に "ttl":"1h" が足された所だけだった（cbbe5a61・費用 C1 の温め）。cache_control は答えを変えない送り方の印なのに鍵に入り、
 *   キャッシュの直しのたびに全問の下見が外れて前を作り直していた（11/10〜12 の夜の基準 planSame 0）。
 *   EXAM_CASSETTE_NO_CACHE_CONTROL=on で鍵から外す（既定 off＝今までの鍵。on にした最初の夜は全部の鍵が変わる＝1回だけ作り直し）
 */
export const cassetteNoCacheControl = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_CASSETTE_NO_CACHE_CONTROL ?? "").trim().toLowerCase() === "on";
export function dropCacheControl(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(dropCacheControl);
  if (v && typeof v === "object") { const o: Record<string, unknown> = {}; for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (k !== "cache_control") o[k] = dropCacheControl(x); return o; }
  return v;
}
export function cassetteKey(o: { host: string; path: string; action: string | null; normBody: string }): string {
  return createHash("sha256").update(`${o.host}${o.path}\n${o.action ?? ""}\n${o.normBody}`).digest("hex");
}

/**
 * 鍵に足す印。2026-10-17: DEEPSEEK_MODEL を既定（deepseek-v4-pro）から替えた回は鍵にモデルを足す（既定の鍵は今まで通り）。
 * 2026-10-18: 最後の Claude の確かめ（LLM_TEST_FINAL_CLAUDE）も pro の回と同じ鍵だった → 「Sonnet の回」が pro の回の答えを再生し、
 *   比べが同じに見えた（mc1018-sonnet は brain_fresh を1回も呼んでいない）。Claude の回は印を足して別の鍵にする。DeepSeek へ直に送る要求には足さない。
 */
// ─── 2026-11-30 作業員L（統括役の了承・案1）: 戦略の層（brain_full）の答えを、要求が同じなら何回目でも・off の回でも on の回でも1番目に固定する（既定 off・試験の側だけ）───
//   元: 回ごとに m0 の答えが変わる → m0 が書く ai_summary（顧客プロファイル）と戦略の文が変わる → 今回の層（brain_fresh）の2つ目の塊から後が毎回キャッシュに乗らない
//   （7日の録音 558組の 358組が【顧客プロファイル】の中で、76組が【前回の全体分析】の手前で最初に違った）。
//   鍵は回（rep）とスイッチの指紋（env）を入れない＝要求の中身（伏せた本文）が同じ時だけ使い回す。中身が違えば今まで通り呼ぶ。
//   録る側: brain_full を録った・再生した時、この鍵が無ければ1番目として書く（off の回でも書く＝on の回が off の答えを使える・答えは変えない）
export const layer1SameAnswerOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_LAYER1_SAME_ANSWER ?? "").trim().toLowerCase() === "on";
/**
 * 2026-12-09 作業員L2代目（統括役の決め・全部の試験に入れる）: 係の試験は録る形（record・全部呼ぶ）で流れるので、11/30 の形（record の回は使い回さない）では
 *   on にしても1回も効かない。on の時は録る形でも1番目を返す（1番目が無い要求は今まで通り呼んで、その答えが1番目になる）。
 *   録る形だけ止める: EXAM_LAYER1_SAME_ANSWER_RECORD=off（11/30 の形）
 */
export function layer1AppliesInMode(env: Record<string, string | undefined>, mode: string): boolean {
  if (!layer1SameAnswerOn(env)) return false;
  if (mode !== "record") return true;
  return String(env.EXAM_LAYER1_SAME_ANSWER_RECORD ?? "").trim().toLowerCase() !== "off";
}
/** 判定の文に足す「1つ目に固定 n要求」（cost.json の total.layer1Same・0 なら空）と「読めない1番目を使わなかった n要求」（total.layer1Skip・#2193・0 なら空）（純関数） */
export function layer1NoteOf(cost: { total?: { layer1Same?: number; layer1Skip?: number } } | null | undefined): string {
  const n = Number(cost?.total?.layer1Same ?? 0);
  const k = Number(cost?.total?.layer1Skip ?? 0);
  const same = Number.isFinite(n) && n > 0 ? `・1つ目に固定 ${n}要求（戦略の層・EXAM_LAYER1_SAME_ANSWER）` : "";
  const skip = Number.isFinite(k) && k > 0 ? `・読めない1番目を使わなかった ${k}要求（送り直しは本当に呼んだ・#2193）` : "";
  return same + skip;
}
export const LAYER1_ACTION = "brain_full";
export function layer1KeyOf(o: { host: string; path: string; action: string | null; normBody: string; salt: string }): string | null {
  if (o.action !== LAYER1_ACTION) return null;
  return cassetteKey({ host: o.host, path: o.path, action: o.action, normBody: o.normBody + o.salt + "\n#layer1-same" });
}
// ─── 2027-01-01 作業員W1（#2193 案1・統括役 01/01「読めない答えは使える答えではない・1回だけ呼び直す・固定の目的は読める1番目の共有で保つ」）───
//   元: 上の1番目に固定は、答えが読めるかを見ずに1番目を残して返していた。brain-core は1番目の JSON が読めないと同じ要求でもう1回呼ぶ（json-retry）が、
//   固定の回は同じ要求＝同じ読めない答えを受け取り null になった（se1964-on の q353・録音の全部で読めない答え 1,307 は全部 DeepSeek・全部試験の問題）。
//   一度読めない答えが1番目になると、その要求は次の回も off も on もずっと同じ読めない答え（静かに壊れる）。
//   分かれ道: 返す手＝l1 があり読める→固定（今まで通り）／l1 があり読めない→使わない（layer1Skip に数える）→ふつうの n 番目の道（録る形・replay は本当に呼ぶ）／l1 が無い→ふつうの道。
//            残す手（l1Save）＝来た答えが読めない→残さない／l1 が無い・l1 が読めない→読める答えで書く（書き直す）／読める l1 は変えない。
//   読めるかが分からない時（答えが JSON でない・text の入れ物が無い・正本の関数が無い版）は今まで通り（固定・残す）＝今より悪くしない。
//   読みは brain-core と1つの物（app/lib/checkpoint-format の parseBrainJsonText＝brain-core の tryParseBrainJson）。ここに読みの写しは作らない。
//   試験の比べへの影響: 直した後の最初の晩は、今まで null だった問題で null→答えが出る＝録音の直しの効き（スイッチの効きではない）。同じ晩の off と on の組は、
//   同じ読める1番目を共有するので比べられるまま。
export type BrainJsonReader = (text: string) => Record<string, unknown> | null;
/** brain-core の読みの正本（checkpoint-format の parseBrainJsonText）。無い版（main の子で main の app/lib が古い時）は null（純関数） */
export function brainJsonReaderOf(mod: Record<string, unknown> = checkpointFormat as unknown as Record<string, unknown>): BrainJsonReader | null {
  const f = mod.parseBrainJsonText;
  return typeof f === "function" ? (f as BrainJsonReader) : null;
}
/**
 * 録った答えの本文（Anthropic の形の content／OpenAI 互換の choices）の最初の text の塊が、brain-core と同じ読みで読めるか（純関数）。
 * true＝読める／false＝読めない（brain-core なら送り直しか null）／null＝分からない（本文が JSON でない・text の入れ物が無い・読みの正本が無い版）
 */
export function brainAnswerReadable(body: string | null | undefined, read: BrainJsonReader | null = brainJsonReaderOf()): boolean | null {
  if (!read || typeof body !== "string") return null;
  let text: string | null = null;
  try {
    const j = JSON.parse(body) as { content?: unknown; choices?: unknown } | null;
    if (Array.isArray(j?.content)) {
      // brain-core と同じ: content の中の最初の text の塊（無ければ空＝読めない）
      const blk = (j!.content as Array<{ type?: unknown; text?: unknown } | null>).find((c) => c?.type === "text");
      text = typeof blk?.text === "string" ? blk.text : "";
    } else if (Array.isArray(j?.choices)) {
      const c = (j!.choices as Array<{ message?: { content?: unknown } } | null>)[0]?.message?.content;
      text = typeof c === "string" ? c : null;
    }
  } catch { return null; }
  if (text === null) return null;
  return read(text) !== null;
}
// ─── 2027-01-01 作業員W1（#2193 ②・統括役 01/01「同じ型（読めない答えを使い回す）が別の道に残っているので、型ごと閉じます」）───
//   probe の近い録音（stub）も、ブレインの名札では読める答えだけを選ぶ（下の makeCassetteFetch の stub の filter の1行）。
//   元: 近い録音の1番目が読めない答えだと、on の側は同じ読めない答えを2回受け取り（送り直しも同じ stub）null（30日で 3回・q013 q092）。
//   名札は brain-core が tryParseBrainJson（＝parseBrainJsonText）で読む物だけ（brain_fresh／brain_full＝callBrain の名札・brain_fresh_claude＝取り直し）。
//   ほかの名札（書く役など）の答えは文のまま＝この読みでは「読めない」になる＝今まで通り選ぶ。読めるかが分からない形（null）も今まで通り。
export const BRAIN_JSON_ACTIONS: ReadonlySet<string> = new Set(["brain_fresh", "brain_full", "brain_fresh_claude"]);
export function cassetteSalt(env: Record<string, string | undefined>, host: string, actionModel: string | null = null): string {
  if (/deepseek/.test(host)) return "";
  if (String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim()) return "\n#provider=claude";
  // 2026-10-18 flash-writer: 名札ごとに替えたモデル（LLM_TEST_DS_MODEL_BY_ACTION＝書く役だけ flash）があればそれ・無ければ DEEPSEEK_MODEL
  const dsm = String(actionModel ?? env.DEEPSEEK_MODEL ?? "").trim();
  return dsm && dsm !== "deepseek-v4-pro" ? `\n#model=${dsm}` : "";
}
/**
 * 2026-10-21 試験のブレインの穴: 鍵にスイッチ（DAY_SUBJECT_READER 等）と回（--repeat の何回目か）が入っていなかった。
 *   ① スイッチの指紋（exam-env-fp.ts・既定＝.env.local と違うスイッチだけ）を足す＝on の回と off の回が互いの答えを再生しない。
 *      既定（指紋が空）の回は今までの鍵のまま。判定（DeepSeek へ直に送る・名札なし）には足さない（判定の要求はブレインの答えを含む＝答えが同じなら同じ判定でよい）。
 *   ② 2回目以降の回（札の rep が 2 以上）は回を足す＝別の実行で足した確かめの回が 1回目の答えを再生しない（独立な確かめ）。
 *      --replay=strict（呼ばない確かめ）の時は足さない（旧の鍵＝録った n 番目の答え）。止める: LLM_CASSETTE_REP=off
 */
export function cassetteRunSalt(o: { envFp?: string | null; host: string; action: string | null; rep?: string | null; mode: CassetteMode; env?: Record<string, string | undefined> }): string {
  const env = o.env ?? process.env;
  const judge = /deepseek/.test(o.host) && !o.action;
  const envPart = o.envFp && !judge ? `
#env=${o.envFp}` : "";
  const r = Number(o.rep ?? "");
  const repPart = o.mode !== "strict" && Number.isFinite(r) && r >= 2 && String(env.LLM_CASSETTE_REP ?? "").trim().toLowerCase() !== "off" ? `
#rep=${r}` : "";
  return envPart + repPart;
}
/** この回のスイッチの指紋（LLM_CASSETTE_ENV_FP があればそれ・"-"＝なし。無ければ今の作業ツリーで出す） */
export function cassetteEnvFp(env: Record<string, string | undefined>): string {
  const v = String(env.LLM_CASSETTE_ENV_FP ?? "").trim();
  if (v) return v === "-" ? "" : v;
  try { return examEnvFingerprint(env).hash; } catch { return ""; }
}
/**
 * 録った答えがこの回の宛先に合うか（2026-10-18）。前の鍵（印なし）には Claude の回の答えと pro の回の答えが混ざっている
 *   → DeepSeek の試験（LLM_TEST_MODE・Claude の確かめでない）では Claude の答え（usage.model が claude）を返さない。
 *   Claude の確かめでは Claude の答えだけ返す。モデルが分からない物（旧の録音）は返す。
 */
export function cassetteResponseFits(env: Record<string, string | undefined>, model: string | null): boolean {
  if (!model) return true;
  if (String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim()) return /claude/i.test(model);
  if (String(env.LLM_TEST_MODE ?? "").trim()) return !/claude/i.test(model);
  return true;
}

// ─── 費用（録った答えの usage から） ─────────────────────────────────────
export type CassetteUsage = { model: string | null; input_uncached: number; cache_read: number; cache_write: number; cache_write_5m: number; cache_write_1h: number; output_tokens: number };
const n0 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
/** Anthropic の JSON・SSE、OpenAI 互換（DeepSeek）の JSON・SSE から usage を読む */
export function usageOfResponse(text: string, contentType: string): CassetteUsage {
  const u: CassetteUsage = { model: null, input_uncached: 0, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 0 };
  const apply = (x: Record<string, unknown> | undefined | null) => {
    if (!x) return;
    // Anthropic
    if (x.input_tokens != null) u.input_uncached = Math.max(u.input_uncached, n0(x.input_tokens));
    if (x.cache_read_input_tokens != null) u.cache_read = Math.max(u.cache_read, n0(x.cache_read_input_tokens));
    if (x.cache_creation_input_tokens != null) u.cache_write = Math.max(u.cache_write, n0(x.cache_creation_input_tokens));
    const cc = x.cache_creation as Record<string, unknown> | undefined;
    if (cc) { u.cache_write_5m = Math.max(u.cache_write_5m, n0(cc.ephemeral_5m_input_tokens)); u.cache_write_1h = Math.max(u.cache_write_1h, n0(cc.ephemeral_1h_input_tokens)); }
    if (x.output_tokens != null) u.output_tokens = Math.max(u.output_tokens, n0(x.output_tokens));
    // OpenAI 互換（DeepSeek: 一致／不一致）
    if (x.prompt_cache_miss_tokens != null || x.prompt_tokens != null) {
      const hit = n0(x.prompt_cache_hit_tokens ?? (x.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens);
      u.cache_read = Math.max(u.cache_read, hit);
      u.input_uncached = Math.max(u.input_uncached, x.prompt_cache_miss_tokens != null ? n0(x.prompt_cache_miss_tokens) : Math.max(0, n0(x.prompt_tokens) - hit));
    }
    if (x.completion_tokens != null) u.output_tokens = Math.max(u.output_tokens, n0(x.completion_tokens));
  };
  const take = (j: Record<string, unknown>) => {
    if (typeof j.model === "string") u.model = j.model;
    const m = j.message as Record<string, unknown> | undefined;
    if (m && typeof m.model === "string") u.model = m.model;
    apply(j.usage as Record<string, unknown> | undefined); apply(m?.usage as Record<string, unknown> | undefined);
  };
  if (/event-stream/.test(contentType) || /^(event|data):/m.test(text.slice(0, 200))) {
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      try { take(JSON.parse(line.slice(5).trim()) as Record<string, unknown>); } catch { /* [DONE] 等 */ }
    }
  } else { try { take(JSON.parse(text) as Record<string, unknown>); } catch { /* */ } }
  return u;
}
/**
 * 2026-12-29 作業員W2（#2037 (B)・統括役「危ないのは、12/27 の少なめ（0.22倍＝上限が効かない）の向きです」）:
 *   別クラウドの1文字ずつの形は、返る SSE に入力が出ない（message_start は 0・message_delta は出力だけ）＝SSE だけでは入力を数えられなかった
 *   （12/26 frs-oa の4回: 道具 $12.67 対 記録 $16.21＝0.78倍）。alt の読み口（altStreamUsageOf・記録と同じ数え）で足す。項目ごとに大きい方（純関数）
 */
export function withAltStreamUsage(u: CassetteUsage, alt: { input_tokens?: unknown; output_tokens?: unknown; cache_read_input_tokens?: unknown } | null | undefined): CassetteUsage {
  if (!alt) return u;
  return {
    ...u,
    input_uncached: Math.max(u.input_uncached, n0(alt.input_tokens)),
    cache_read: Math.max(u.cache_read, n0(alt.cache_read_input_tokens)),
    output_tokens: Math.max(u.output_tokens, n0(alt.output_tokens)),
  };
}
/** 1回の費用（$）。Claude 以外は別クラウドの単価（混雑時の2倍は at の時刻で＝呼ぶ側は本当の今を渡す・試験の時計の仮の今を渡さない #2037）。
 *  2027-01-01 作業員W2（台帳 #2202）: Claude は記録と同じ request_id（usageRequestIdOf＝"batch:<id>" はバッチ・#1790）で数える＝バッチは半額。
 *  12/31 の最後の確かめの回（予約の回・夜はバッチ）の Claude は、記録（llm_usage_logs）が半額・道具の数えが普通の単価で、道具がいつも多く見えた
 *  （fin-mindset-gap-near-only-1231: brain_full 2回 道具 $0.1104 対 記録 $0.0552＝道具÷記録 1.204 の差 $0.0552 がちょうどこの半分）。request_id が無い時は今まで通り */
export async function usdOfUsage(u: CassetteUsage, at: string, requestId: string | null = null): Promise<number> {
  const { claudeUsageUsd, altUsageUsd } = await import("../../app/lib/llm-price");
  return /claude/.test(u.model ?? "") ? claudeUsageUsd({ ...u, request_id: requestId }) : altUsageUsd({ ...u, created_at: at });
}
/** #2202: 録音の額にバッチの半額を当てるか（止める: EXAM_CASSETTE_BATCH_PRICE=off＝前の数え・Claude はいつも普通の単価） */
export function cassetteBatchPriceOn(env: Record<string, string | undefined>): boolean {
  return String(env.EXAM_CASSETTE_BATCH_PRICE ?? "").trim().toLowerCase() !== "off";
}

// ─── 置き場 ────────────────────────────────────────────────────────────
export type CassetteResponse = { at: string; status: number; contentType: string; body: string; usage: CassetteUsage; usd: number };
export type CassetteEntry = { key: string; host: string; path: string; action: string | null; reqModel: string | null; tag: Record<string, string>; firstAt: string; normBody: string; responses: CassetteResponse[] };
export function entryFile(dir: string, key: string): string { return join(dir, key.slice(0, 2), `${key}.json`); }
export function readEntry(dir: string, key: string): CassetteEntry | null {
  const f = entryFile(dir, key);
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, "utf8")) as CassetteEntry; } catch { return null; }
}
function writeEntry(dir: string, e: CassetteEntry) {
  const f = entryFile(dir, e.key);
  mkdirSync(join(dir, e.key.slice(0, 2)), { recursive: true });
  const isNew = !existsSync(f); // 2026-12-09 作業員L2: 答えを足すだけの書き直し（同じ鍵）は索引に足さない（行が重ならない）
  writeFileSync(f, JSON.stringify(e));
  if (isNew) appendNearIndex(dir, e);
}

// ─── 2026-12-09 作業員L2（統括役の頼み）: 近い録音の索引（EXAM_CASSETTE_NEAR_INDEX=on の時だけ引く・既定 off）──────────
//   近い録音の探し（nearestEntry）は全部の録音を順に読み、3,000個か0.8秒で打ち切る。録音が 17万個を超え毎回打ち切り＝stub が引けない・遅い。
//   名札（action）ごとの索引ファイル <dir>/_index/<名札の hash>.jsonl に {k: 鍵, p: 問題, at: 初めて録った時} を1行ずつ足し、
//   探す時は「同じ名札・同じ問題」の録音だけを読む（無ければ同じ名札の新しい順に NEAR_INDEX_MAX 個）。時間で打ち切らない＝off と on で同じ物を引く。
//   索引は _index があれば録るたびに足す（重なりは読む時に外す）。今までの録音は scripts/cassette-index-build.ts で1回作る（_index/_built.txt が出来てから引く）
// 2026-12-09 実測（19万個）: 同じ問題が無い時に500個読むと3.6秒 → 50個で0.3秒。同じ問題がある時は0.07〜0.3秒（今までは毎回0.8秒で打ち切り・引けない）
export const NEAR_INDEX_DIR = "_index", NEAR_INDEX_BUILT = "_built.txt", NEAR_INDEX_MAX = 50;
export const cassetteNearIndexOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_CASSETTE_NEAR_INDEX ?? "").trim().toLowerCase() === "on";
export function nearIndexFile(dir: string, action: string | null): string {
  return join(dir, NEAR_INDEX_DIR, `${createHash("sha256").update(action ?? "\u0000none").digest("hex").slice(0, 16)}.jsonl`);
}
export function appendNearIndex(dir: string, e: Pick<CassetteEntry, "key" | "action" | "tag" | "firstAt">): void {
  try {
    if (!existsSync(join(dir, NEAR_INDEX_DIR))) return;
    appendFileSync(nearIndexFile(dir, e.action), JSON.stringify({ k: e.key, p: e.tag?.problem ?? null, at: e.firstAt ?? null }) + "\n");
  } catch { /* 索引に書けなくても録音は残す */ }
}
type NearIdxLine = { k: string; p: string | null; at: string | null };
const nearIdxCache = new Map<string, { size: number; lines: NearIdxLine[] }>();
function readNearIndex(file: string): NearIdxLine[] {
  let size = -1; try { size = statSync(file).size; } catch { return []; }
  const c = nearIdxCache.get(file);
  if (c && c.size === size) return c.lines;
  const seenK = new Set<string>(); const lines: NearIdxLine[] = [];
  for (const l of readFileSync(file, "utf8").split("\n")) {
    if (!l) continue;
    try { const x = JSON.parse(l) as NearIdxLine; if (x.k && !seenK.has(x.k)) { seenK.add(x.k); lines.push(x); } } catch { /* 書きかけの行 */ }
  }
  nearIdxCache.set(file, { size, lines });
  return lines;
}
/** 索引で近い録音を探す。索引が無い（作っていない）時は undefined＝今までの探しに戻る */
export function nearestEntryIndexed(dir: string, action: string | null, tag: Record<string, string>, normBody: string): CassetteEntry | null | undefined {
  if (!existsSync(join(dir, NEAR_INDEX_DIR, NEAR_INDEX_BUILT))) return undefined;
  const all = readNearIndex(nearIndexFile(dir, action));
  const same = tag.problem ? all.filter((x) => x.p === tag.problem) : [];
  const cands = same.length ? same : [...all].sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")) || a.k.localeCompare(b.k)).slice(0, NEAR_INDEX_MAX);
  let best: CassetteEntry | null = null, bestScore = -1;
  for (const c of [...cands].sort((a, b) => a.k.localeCompare(b.k))) {
    const e = readEntry(dir, c.k);
    if (!e || e.action !== action) continue;
    const sameProblem = tag.problem && e.tag?.problem === tag.problem ? 1_000_000_000 : 0;
    const score = sameProblem + commonPrefix(e.normBody, normBody) - Math.abs(e.normBody.length - normBody.length) / 1000;
    if (score > bestScore) { bestScore = score; best = e; }
  }
  return best;
}
/** 録った物の中で、同じ名札（・同じ問題）の一番近い物（変わった所を見せる用） */
//   2026-11-27 作業員L（統括役の了承 A）: 探す量に上限（0.8秒か 3,000 個の早い方）。録音が 17万個になり、録音なしの1回ごとに全部を同期で
//   読み直して数分止まっていた（q472 の印だけ見る回・Promise.race の時間切れも働かない）。探した結果は見出し（表示）だけ＝打ち切っても
//   strict の判定（呼ばない・数える）は変わらない。打ち切った時は lim.truncated を立てる。C（箱ごとの目次）は録音がさらに増えて A で足りなくなったら
export const NEAREST_MAX_MS = 800, NEAREST_MAX_FILES = 3000; // 統括役は 2秒と決めたが、この PC で 3,000 個を読むと 2秒を超え「1秒以内」の線に入らない＝秒の上限だけ 0.8秒に
export function nearestEntry(dir: string, action: string | null, tag: Record<string, string>, normBody: string, lim: { maxMs?: number; maxFiles?: number; truncated?: boolean; index?: boolean } = {}): CassetteEntry | null {
  lim.truncated = false;
  if (lim.index) { const r = nearestEntryIndexed(dir, action, tag, normBody); if (r !== undefined) return r; }
  if (!existsSync(dir)) return null;
  const maxMs = lim.maxMs ?? NEAREST_MAX_MS, maxFiles = lim.maxFiles ?? NEAREST_MAX_FILES, t0 = Date.now();
  let best: CassetteEntry | null = null, bestScore = -1, n = 0;
  for (const sub of readdirSync(dir)) {
    if (Date.now() - t0 > maxMs) { lim.truncated = true; return best; }
    const d = join(dir, sub);
    let files: string[] = [];
    try { files = readdirSync(d).filter((f) => f.endsWith(".json")); } catch { continue; }
    for (const f of files) {
      if (n++ >= maxFiles || Date.now() - t0 > maxMs) { lim.truncated = true; return best; }
      let e: CassetteEntry;
      try { e = JSON.parse(readFileSync(join(d, f), "utf8")) as CassetteEntry; } catch { continue; }
      if (e.action !== action) continue;
      const sameProblem = tag.problem && e.tag?.problem === tag.problem ? 1_000_000_000 : 0;
      const prefix = commonPrefix(e.normBody, normBody);
      const score = sameProblem + prefix - Math.abs(e.normBody.length - normBody.length) / 1000;
      if (score > bestScore) { bestScore = score; best = e; }
    }
  }
  return best;
}
function commonPrefix(a: string, b: string): number { const n = Math.min(a.length, b.length); let i = 0; while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++; return i; }
/** 変わった所（最初に違う所の前後）を短く */
export function diffHint(oldBody: string, newBody: string, span = 90): string {
  const i = commonPrefix(oldBody, newBody);
  if (i === oldBody.length && i === newBody.length) return "（同じ）";
  // 後ろからの一致も見て、違う区間だけを出す
  let j = 0; while (j < oldBody.length - i && j < newBody.length - i && oldBody.charCodeAt(oldBody.length - 1 - j) === newBody.charCodeAt(newBody.length - 1 - j)) j++;
  const cut = (s: string) => s.replace(/\\n/g, "⏎").replace(/\s+/g, " ");
  const o = cut(oldBody.slice(Math.max(0, i - 30), Math.min(oldBody.length - j, i + span)));
  const nw = cut(newBody.slice(Math.max(0, i - 30), Math.min(newBody.length - j, i + span)));
  return `${i}字目から（前 ${oldBody.length}字→今 ${newBody.length}字）\n      前: …${o}…\n      今: …${nw}…`;
}

// ─── 数え ──────────────────────────────────────────────────────────────
export type CassetteTally = { real: number; realUsd: number; replayed: number; replayUsd: number; missed: number; unrecordable: number; /** 2026-10-21 入力の差: main と同じ要求に main の答えを返した数（replayed にも入る） */ pinned?: number; /** 2026-11-30 戦略の層を1番目の答えで使い回した数（EXAM_LAYER1_SAME_ANSWER=on・replayed にも入る） */ layer1Same?: number; /** 2027-01-01 #2193: 1番目が読めない答えだったので使わなかった数（ふつうの n 番目の道へ・replayed には入れない） */ layer1Skip?: number };
const emptyTally = (): CassetteTally => ({ real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 });
export type CassetteStats = {
  mode: CassetteMode; dir: string;
  total: CassetteTally;
  byAction: Map<string, CassetteTally>;
  byTag: Map<string, CassetteTally>;
  misses: Array<{ action: string | null; tag: Record<string, string>; hint: string }>;
  /** 2026-10-15: RPC match_*（読むだけの似た物探し）の録音・再生の数（LLM の数えとは別） */
  rpc?: { replayed: number; recorded: number; failed: number };
};

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** 包みを替える時に、前の包みの印（別クラウドの __sumoraAltProvider・記録の Symbol 等）を写す。写さないと開発用の「包みが外れた」判定で二重に包まれる */
export function wrapGlobalFetch(make: (prev: FetchLike) => FetchLike): void {
  const prev = globalThis.fetch as unknown as FetchLike & Record<string | symbol, unknown>;
  const next = make(prev) as unknown as Record<string | symbol, unknown>;
  for (const k of [...Object.getOwnPropertyNames(prev), ...Object.getOwnPropertySymbols(prev)]) {
    if (k === "length" || k === "name" || k === "prototype") continue;
    try { if (!(k in next)) next[k] = prev[k]; } catch { /* */ }
  }
  globalThis.fetch = next as unknown as typeof fetch;
}

let globalTag: Record<string, string> = {};
// 2026-11-04 作業員1・指揮役の了承: レーン（scripts/lib/exam-lane.ts・EXAM_CONCURRENCY>1）の中では札をレーンごとに持つ（並べた問題の録音・控えを混ぜない）。レーンの外は今まで通り1つ
const tagNow = (): Record<string, string> => currentLane()?.cassetteTag ?? globalTag;
/** 今の問題・回を札にする（数えを問題ごとに分け、変わった所を探す時に同じ問題の録音を先に見る）。札を付け直すとその回の呼び出しの控え・main の答えの使い済みを空にする（回し直しの回） */
export function setCassetteTag(tag: Record<string, string>): void {
  const lane = currentLane();
  if (lane) lane.cassetteTag = { ...tag }; else globalTag = { ...tag };
  const k = tagKeyOf(tagNow());
  if (k) { callLog.delete(k); pinUsed.delete(k); }
}

// ─── 2026-10-21 入力の差（main と同じ要求なら main の答えをそのまま使う） ─────────────────────────────
// 竹内さん 10/21「試験の次の節約（質は落とさない）」①: q177・q139・q049 は入力が main と全く同じなのに呼んで「悪くなった」と出た
//   （スイッチの指紋・回の印が鍵に入るので、同じ要求でも別の答えを新しく呼んでいた）。
//   問題×回ごとに「どの要求（pk＝本文＋宛先＋名札＋モデルの印。スイッチの指紋と回の印は入れない）に、どの答え（録音の鍵＋本文の sha）を使ったか」を控え、
//   結果の行（llmCalls）に残す → main の取り置きの行にも残る。今の版の同じ問題×回で同じ pk の要求が来たら、main が使った答えをそのまま返す（呼ばない）。
//   段ごとに効く: 1段目が同じなら main の答え → それを材料にした2段目の要求も同じなら main の答え …（最初に違った段から本当に呼ぶ）。
//   全部の呼び出しが main の答えで済んだ回＝「入力が同じ」（答え・判定も main と同じ＝悪化・改善と数えない）。
/** 1回の呼び出しの控え（pk＝要求の印・key＝録音の置き場の鍵・sha＝返した答えの本文の印・src＝どこから） */
export type CallRef = { pk: string; key: string; sha: string; action: string | null; src: "pin" | "replay" | "record" | "miss" | "fail" | "stub";
  /** 2026-11-24 作業員L（#670・切り替えが効いたかの確かめ）: 応答のモデル名と id（読み切りの形だけ・1文字ずつの形は無い） */
  respModel?: string | null; respId?: string | null;
  /** 2026-12-09 作業員L2代目（EXAM_PIN_TIME_TOLERANT）: main の答えを相対の時刻の小さなずれだけ違う要求に使った */ timeTolerant?: true;
  /** 2026-12-27 作業員W2（#1698 (a)・LLM_CASSETTE_EMBED_LIVE）: 下ごしらえで埋め込みだけ本当に呼んだ（record／fail の時）・その額。呼ばなかった訳（miss の時・cap＝1問の上限・unmasked＝伏せる関数を通っていない文） */
  live?: "embed"; usd?: number; liveSkip?: EmbedLiveSkipKind;
  /** 2026-12-31 作業員W2（#2097）: 試験で回全体が OpenAI の時の新しい道（net＝網の4つの名札・scope＝審査の事情だけの blocked）の答え＝本当に呼んだが録っていない（record の時だけ） */
  noRec?: ExamScreenPath };
const callLog = new Map<string, CallRef[]>();
const pinUsed = new Map<string, Set<number>>();
let pins: Map<string, CallRef[]> | null = null;
let pinOnly = false;
/**
 * 2026-10-21 確かめる人: pk はスイッチの指紋を入れないが、要求の本文に出ずに答えを変える「運び方」のスイッチ
 *   （別クラウドの振り分け LLM_ALT_*・DeepSeek の打ち切り／落ちた時の Claude DEEPSEEK_*・ALT_STREAM_CUT・QWEN_*・最後の確かめを Claude に LLM_TEST_FINAL_CHECK_CLAUDE 等）
 *   を替えた回が main の答えを使うと悪化が隠れる → .env.local と違う物だけ pk に足す（既定の回は空＝今までの控えがそのまま合う）
 */
const TRANSPORT_RE = /^(?:LLM_ALT_|DEEPSEEK_|QWEN_|AZURE_AI_|BEDROCK_|VISION_ALT_|ALT_STREAM_CUT$|LLM_TEST_FINAL_CHECK_CLAUDE$|LLM_TEST_ALLOW_CLAUDE$)/;
const TRANSPORT_SKIP_RE = /KEY|SECRET|TOKEN|ACCESS|^DEEPSEEK_MODEL$/;
export function transportFpOf(env: Record<string, string | undefined>, dotenv: Record<string, string>): string {
  const names = [...new Set([...Object.keys(env), ...Object.keys(dotenv)])].filter((k) => TRANSPORT_RE.test(k) && !TRANSPORT_SKIP_RE.test(k)).sort();
  const diff = names.filter((k) => String(env[k] ?? "").trim() !== String(dotenv[k] ?? "").trim()).map((k) => `${k}=${String(env[k] ?? "").trim()}`);
  return diff.length ? createHash("sha256").update(diff.join(",")).digest("hex").slice(0, 10) : "";
}
function tagKeyOf(t: Record<string, string>): string | null { return t.problem ? `${t.problem}#${t.rep || "1"}` : null; }
export function shaOfBody(text: string): string { return createHash("sha256").update(text).digest("hex").slice(0, 16); }
/**
 * main の答えの控えを入れる（{ "q177#1": CallRef[] }）。only＝下見（plan・呼ばない）: main と同じ要求は main の答え・違う要求は呼ばずに止める（400）。
 *   null で外す。
 */
export function setCassettePins(p: Record<string, CallRef[]> | null, o: { only?: boolean } = {}): void {
  pins = p ? new Map(Object.entries(p).map(([k, v]) => [k, v.filter((c) => c.sha && c.key && (c.src === "pin" || c.src === "replay" || c.src === "record"))])) : null;
  pinOnly = !!o.only && !!p;
  pinUsed.clear();
}
export function cassettePinsActive(): boolean { return !!pins; }
export function hasPinsFor(problem: string, rep: number | string): boolean { return !!pins?.get(`${problem}#${rep}`)?.length; }
/** この問題×回の呼び出しの控え（結果の行の llmCalls に入れる） */
export function cassetteCallsOf(problem: string, rep: number | string): CallRef[] { return (callLog.get(`${problem}#${rep}`) ?? []).map((c) => ({ ...c })); }
/** 入力の差の判定: 全部の呼び出しが main の答え（pin）＝同じ。最初に違った段（名札）と、main の答えで済んだ数 */
export type InputDiff = { same: boolean; calls: number; pinned: number; firstChanged: string | null; changed: string[] };
export function inputDiffOf(calls: CallRef[], hadPins: boolean): InputDiff {
  const pinned = calls.filter((c) => c.src === "pin").length;
  const ch = calls.filter((c) => c.src !== "pin");
  return { same: hadPins && calls.length > 0 && ch.length === 0, calls: calls.length, pinned, firstChanged: ch[0] ? (ch[0].action ?? "判定") : null, changed: [...new Set(ch.map((c) => c.action ?? "判定"))] };
}
/** main の行（llmCalls 付き）から控えを作る（同じ問題×回が2つあれば先の物） */
export function pinsFromRows(rows: Array<{ id: string; rep: number; llmCalls?: CallRef[]; error?: string }>): Record<string, CallRef[]> {
  const out: Record<string, CallRef[]> = {};
  for (const r of rows) { const k = `${r.id}#${r.rep}`; if (!r.error && r.llmCalls?.length && !out[k]) out[k] = r.llmCalls; }
  return out;
}
function logCall(c: CallRef): CallRef { const k = tagKeyOf(tagNow()); if (k) { let a = callLog.get(k); if (!a) { a = []; callLog.set(k, a); } a.push(c); } return c; }
/** 同じ pk の main の答え（まだ使っていない物）を探して返す。録音が消えている・sha が合わない時は null */
function findPinned(dir: string, pk: string, fuzzy?: { normBody: string; pkOf: (normBody: string) => string } | null): { ref: CallRef; resp: CassetteResponse; timeTolerant?: true } | null {
  const k = tagKeyOf(tagNow());
  const list = k ? pins?.get(k) : undefined;
  if (!k || !list?.length) return null;
  let used = pinUsed.get(k); if (!used) { used = new Set(); pinUsed.set(k, used); }
  for (let i = 0; i < list.length; i++) {
    if (used.has(i) || list[i].pk !== pk) continue;
    const e = readEntry(dir, list[i].key);
    const resp = e?.responses.find((r) => shaOfBody(r.body) === list[i].sha);
    if (!resp) continue;
    used.add(i);
    return { ref: list[i], resp };
  }
  // 2026-12-09 作業員L2代目（scripts/lib/exam-pin-time-tolerant.ts・既定 off）: 同じ鍵が無い時、まだ使っていない main の答えのうち
  //   要求の違いが「N分前・N時間前・N日経過」の1刻みのずれだけの物を使う（塩・モデルの印が同じ＝録音の本文から作り直した鍵が main の pk と同じ物だけ）
  if (fuzzy) {
    for (let i = 0; i < list.length; i++) {
      if (used.has(i)) continue;
      const e = readEntry(dir, list[i].key);
      if (!e || typeof e.normBody !== "string" || !sameExceptRelTime(e.normBody, fuzzy.normBody)) continue;
      if (fuzzy.pkOf(e.normBody) !== list[i].pk) continue;
      const resp = e.responses.find((r) => shaOfBody(r.body) === list[i].sha);
      if (!resp) continue;
      used.add(i);
      return { ref: list[i], resp, timeTolerant: true };
    }
  }
  return null;
}

const STATS_KEY = Symbol.for("sumora.llmCassetteStats");
export function cassetteStats(): CassetteStats | null { return ((globalThis as unknown as Record<symbol, unknown>)[STATS_KEY] as CassetteStats | undefined) ?? null; }

function urlOf(input: RequestInfo | URL): URL | null {
  try { return new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url); } catch { return null; }
}
function headersOf(input: RequestInfo | URL, init?: RequestInit): Headers {
  return new Headers(init?.headers ?? (typeof input === "object" && input instanceof Request ? input.headers : undefined));
}
export function isLlmUrl(u: URL | null): boolean { return !!u && LLM_HOSTS.some((re) => re.test(u.hostname)); }
/**
 * 2026-10-15（試験の節約の確かめ）: 読むだけの似た物探し（Supabase の RPC match_*＝RAG・手本・勝ちパターン・テンプレ）も録って返す。
 *   同じ番を2回回しても、RAG が DB の時間切れ（statement timeout）で空になる回と当たる回で材料が変わり、ブレインの要求が変わって
 *   再生が外れていた（10/15 cache1015b: q025 の brain_full が【関連ナレッジ】の有無だけで外れ、続く brain_fresh・判定も新しく呼んだ）。
 *   埋め込み（OpenAI）は録音から返るので、同じ要求なら RPC の本文（ベクトル）も同じ＝録った結果を返せば材料も同じになる。
 *   録るのは成功した答えだけ。strict でも RPC は止めない（DB を読むだけで費用は無い）。止める: LLM_CASSETTE_RPC=off
 */
export function isMatchRpcUrl(u: URL | null, env: Record<string, string | undefined> = process.env): boolean {
  if (!u || String(env.LLM_CASSETTE_RPC ?? "").trim().toLowerCase() === "off") return false;
  return /\.supabase\.co$/.test(u.hostname) && /\/rest\/v1\/rpc\/match_[a-z_]+$/.test(u.pathname);
}
export type CassetteRpcTally = { replayed: number; recorded: number; failed: number };

// ─── 2026-12-27 作業員W2（台帳 #1698・統括役 12/27 10:4x の決め (a)「下ごしらえで埋め込みだけ本当に呼ぶ」）: EMBED_LIVE ─────────────
// なぜ: 近い番の頼みの下ごしらえ（scripts/lib/exam-near-prep.ts nearPrepEnv・probe・録らない）は、埋め込み（OpenAI）も録音が無ければ止めていた（400）
//   → generateEmbedding が null → 近い番の意見が end=emb で終わり、鍵が要る読み（match_conductor_focus・conductor_turn_vectors）の頼みが作られない。
//   embedding_cache に無い状況の文の問題だけが欠け、先に流した脚だけ読みが欠けた（tml-off-1227: 6問・36回。後に流した tml-on-1227 は 0）。
//   本番の回（record）は同じ伏せた文を同じ宛先に出している＝新しい出口ではない。費用はほぼ 0（tml-off-1227 の脚1本で埋め込み 78回 $0.0003）。
// 守る事（統括役の決めの番号のまま）:
//   ① 本当に呼ぶのは埋め込み（api.openai.com の /v1/embeddings）だけ。ほかの LLM は今まで通り（録音があれば返す・無ければ近い録音の stub／止める）
//   ② 1問あたりの上限 LLM_CASSETTE_EMBED_LIVE_MAX（既定 20・0＝呼ばない）。超えたら呼ばずに今まで通り止め（400）、控えの liveSkip と下ごしらえの行に数を出す
//   ③ 呼んだ物は控え（結果の行の llmCalls）に live:"embed" と額（usd）を残す。録音にも録る（同じ文の次の下ごしらえは再生＝呼ばない）
//   ④ 渡す文は今の伏せる関数（app/lib/pii-mask.ts maskForEmbedding）を通った後の物だけ＝もう一度通しても変わらない文だけ呼ぶ（違えば呼ばない）
//   ⑤ ここは DB に書かない。呼び元の書き込み（generateEmbedding の embedding_cache の upsert・統括の学びの埋め込みの llm_usage_logs）は本番の回と同じ道のまま
//   効くのは probe の録らない回（LLM_CASSETTE_PROBE_RECORD が on でない）で LLM_CASSETTE_EMBED_LIVE=on の時だけ（入れるのは nearPrepEnv だけ）。strict は今まで通り API 0回。
//   埋め込みには近い録音の stub（別の文の埋め込み）を返さない＝頼みの本文のベクトルが別の文の物になると、解き（exam-near-resolve）が違う近い番を控えるため
export const EMBED_LIVE_MAX_DEFAULT = 20;
export type EmbedLiveSkipKind = "cap" | "unmasked";
export function embedLiveOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.LLM_CASSETTE_EMBED_LIVE ?? "").trim().toLowerCase() === "on";
}
/** 1問あたりの上限（純関数）: 空・読めない値は既定 20。0 は「呼ばない」 */
export function embedLiveMax(env: Record<string, string | undefined> = process.env): number {
  const s = String(env.LLM_CASSETTE_EMBED_LIVE_MAX ?? "").trim();
  const n = s ? Number(s) : Number.NaN;
  return Number.isInteger(n) && n >= 0 ? n : EMBED_LIVE_MAX_DEFAULT;
}
/** 埋め込みの宛先か（純関数）: api.openai.com の /v1/embeddings だけ（chat・responses・ほかの宛先は違う） */
export function isEmbeddingUrl(u: URL | null): boolean {
  return !!u && u.hostname === "api.openai.com" && u.pathname === "/v1/embeddings";
}
/** 渡す文が伏せる関数を通った後の物でない訳（純関数・通った後の物なら null）: input（文字か文字の並び）の全部が、もう一度通しても変わらない時だけ null */
export function embedInputUnmaskedWhy(body: string | null, mask: (s: string) => string = maskForEmbedding): string | null {
  let j: unknown;
  try { j = JSON.parse(body ?? ""); } catch { return "本文が読めない"; }
  const input = j && typeof j === "object" ? (j as { input?: unknown }).input : undefined;
  const xs: unknown[] | null = typeof input === "string" ? [input] : Array.isArray(input) ? input : null;
  if (!xs || !xs.length) return "input が無い";
  if (!xs.every((x) => typeof x === "string")) return "input が文字でない";
  const bad = (xs as string[]).filter((x) => mask(x) !== x).length;
  return bad ? `伏せる関数を通っていない文 ${bad}/${xs.length}` : null;
}
/** 本当に呼ぶかの決め（純関数）: null＝呼ぶ・{kind, why}＝呼ばない（伏せていない文を先に見る・次に1問の上限） */
export function embedLiveSkipOf(o: { used: number; max: number; body: string | null; mask?: (s: string) => string }): { kind: EmbedLiveSkipKind; why: string } | null {
  const um = embedInputUnmaskedWhy(o.body, o.mask);
  if (um) return { kind: "unmasked", why: um };
  if (o.used >= o.max) return { kind: "cap", why: `1問の上限 ${o.max}回に届いた（LLM_CASSETTE_EMBED_LIVE_MAX）` };
  return null;
}

/**
 * 包みを作る（純粋に inner を包む・テストで使う）。stats に数える。
 * 返り値の Response には x-llm-cassette: replay|record|miss を付ける（判定の費用を二重に数えないため）
 */
export function makeCassetteFetch(inner: FetchLike, o: { mode: CassetteMode; dir: string; stats: CassetteStats; env?: Record<string, string | undefined>; log?: (s: string) => void; envFp?: string; transportFp?: string }): FetchLike {
  const env = o.env ?? process.env;
  const tfp = o.transportFp ?? (() => { try { return transportFpOf(env, readDotenvLocal()); } catch { return ""; } })();
  const log = o.log ?? ((s: string) => console.warn(s));
  const seen = new Map<string, number>(); // この回で同じ鍵を何回呼んだか
  const embedUsed = new Map<string, number>(); // 2026-12-27 W2（#1698 (a)）: 問題ごとに埋め込みを本当に呼んだ数（この包みの間・上の EMBED_LIVE）
  const tallyOf = (m: Map<string, CassetteTally>, k: string) => { let t = m.get(k); if (!t) { t = emptyTally(); m.set(k, t); } return t; };
  const bump = (action: string | null, f: (t: CassetteTally) => void) => {
    f(o.stats.total); f(tallyOf(o.stats.byAction, action ?? "(名札なし)"));
    const tg = tagNow().problem ?? "(問題の外)"; f(tallyOf(o.stats.byTag, tg));
  };
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const u = urlOf(input);
    if (o.mode !== "off" && isMatchRpcUrl(u, env)) return rpcCassette(inner, input, init, u!, o, seen);
    if (o.mode === "off" || !isLlmUrl(u)) return inner(input, init);
    const headers = headersOf(input, init);
    const action = headers.get("x-sumora-llm-action");
    let body: string | null = typeof init?.body === "string" ? init.body : null;
    if (body === null && !init?.body && typeof input === "object" && input instanceof Request) { try { body = await input.clone().text(); } catch { body = null; } }
    const method = (init?.method ?? (typeof input === "object" && input instanceof Request ? input.method : "GET")).toUpperCase();
    if (body === null && method !== "GET") { bump(action, (t) => t.unrecordable++); return inner(input, init); }
    const normBody = normalizeBody(body ?? "", env);
    // 2026-10-17: 要求は別クラウドへ振り替える前（Anthropic の形）で録る＝DEEPSEEK_MODEL を既定（deepseek-v4-pro）から替えた回も同じ鍵になり、
    //   pro の答えを flash の回に返していた（モデルの比べが全部「同じ」に見えた）。既定と違う時だけ鍵にモデルを足す（既定の鍵は今まで通り）
    //   DeepSeek へ直に送る要求（判定など）は本文にモデル名がある＝足さない。2026-10-18: Claude の確かめの回も別の鍵（cassetteSalt）
    //   2026-10-18: 名札ごとにモデルを替えた回（LLM_TEST_DS_MODEL_BY_ACTION＝書く役だけ flash）は、その名札の要求だけ鍵にモデルを足す
    //   （ブレインは既定のモデルの鍵のまま＝pro の答えの再生で判断を固定できる）
    const actionModel = !/deepseek/.test(u!.host) ? actionModelOverride(env, action, body) : null;
    const pk = cassetteKey({ host: u!.host, path: u!.pathname, action, normBody: normBody + cassetteSalt(env, u!.host, actionModel) + (tfp ? `\n#transport=${tfp}` : "") });
    if (pins) {
      const sfx = cassetteSalt(env, u!.host, actionModel) + (tfp ? `\n#transport=${tfp}` : "");
      const pin = findPinned(o.dir, pk, pinTimeTolerantOn(env) ? { normBody, pkOf: (nb) => cassetteKey({ host: u!.host, path: u!.pathname, action, normBody: nb + sfx }) } : null);
      if (pin) {
        bump(action, (t) => { t.replayed++; t.replayUsd += pin.resp.usd; t.pinned = (t.pinned ?? 0) + 1; });
        logCall({ pk, key: pin.ref.key, sha: pin.ref.sha, action, src: "pin", ...(pin.timeTolerant ? { timeTolerant: true as const } : {}) });
        return new Response(pin.resp.body, { status: pin.resp.status, headers: { "content-type": pin.resp.contentType, [CASSETTE_HEADER]: "replay", "x-llm-cassette-pin": "1" } });
      }
      if (pinOnly) {
        o.stats.misses.push({ action, tag: { ...tagNow() }, hint: "入力が main と違う（下見なので呼ばない）" });
        bump(action, (t) => t.missed++);
        logCall({ pk, key: "", sha: "", action, src: "miss" });
        return new Response(JSON.stringify({ type: "error", error: { type: "cassette_miss", message: `llm-cassette plan: 入力が main と違う（${action ?? "名札なし"}）` } }), { status: 400, headers: { "content-type": "application/json", [CASSETTE_HEADER]: "miss" } });
      }
    }
    const l1Key = layer1KeyOf({ host: u!.host, path: u!.pathname, action, normBody, salt: cassetteSalt(env, u!.host, actionModel) + (tfp ? `\n#transport=${tfp}` : "") }); // off の回はこの上で返している
    // #2193 案1（上の brainAnswerReadable）: 残す手＝読めない答えは1番目にしない／1番目が無いか読めない時だけ書く（読めない1番目は読める答えで書き直す）／読める1番目は変えない
    const l1Save = (resp: CassetteEntry["responses"][number]) => {
      if (!l1Key || brainAnswerReadable(resp.body) === false) return;
      const cur = readEntry(o.dir, l1Key);
      if (cur && !cur.responses.some((r) => brainAnswerReadable(r.body) === false)) return;
      try { writeEntry(o.dir, { key: l1Key, host: u!.host, path: u!.pathname, action, reqModel: null, tag: { ...tagNow() }, firstAt: resp.at, normBody, responses: [resp] }); } catch { /* 書けなければ今まで通り */ }
    };
    if (l1Key && layer1AppliesInMode(env, o.mode)) {
      const h1 = readEntry(o.dir, l1Key)?.responses.filter((r) => cassetteResponseFits(env, r.usage?.model ?? null))[0] ?? null;
      // #2193 案1: 返す手＝読めない1番目は使わない（数えて、下のふつうの n 番目の道へ＝送り直しは本当に呼ぶ・本番と同じ）
      if (h1 && brainAnswerReadable(h1.body) === false) bump(action, (t) => { t.layer1Skip = (t.layer1Skip ?? 0) + 1; });
      else if (h1) {
        bump(action, (t) => { t.replayed++; t.replayUsd += h1.usd; t.layer1Same = (t.layer1Same ?? 0) + 1; });
        logCall({ pk, key: l1Key, sha: shaOfBody(h1.body), action, src: "replay" });
        return new Response(h1.body, { status: h1.status, headers: { "content-type": h1.contentType, [CASSETTE_HEADER]: "replay", "x-llm-cassette-layer1": "1" } });
      }
    }
    const keyFor = (mode: CassetteMode) => cassetteKey({ host: u!.host, path: u!.pathname, action, normBody: normBody + cassetteSalt(env, u!.host, actionModel) + cassetteRunSalt({ envFp: o.envFp, host: u!.host, action, rep: tagNow().rep, mode, env }) });
    // 2026-10-21 確かめる人: strict は旧の鍵（回なし）だが、回を足して録った2回目以降（record/replay で録った物）があればそちらを再生する
    //   （無いと --repeat=2 で録った回を strict で流すと2回目が「録った答えは1個」で止まる）
    let key = keyFor(o.mode);
    // probe: スイッチの指紋（#env）を鍵に入れない＝off と on で要求が同じなら同じ録音を引く（片方だけ本物の答えになるのを防ぐ）
    if (o.mode === "probe") key = cassetteKey({ host: u!.host, path: u!.pathname, action, normBody: normBody + cassetteSalt(env, u!.host, actionModel) + cassetteRunSalt({ envFp: null, host: u!.host, action, rep: tagNow().rep, mode: "strict", env }) });
    else if (o.mode === "strict") { const k2 = keyFor("replay"); if (k2 !== key && readEntry(o.dir, k2)) key = k2; }
    const nth = seen.get(key) ?? 0; seen.set(key, nth + 1);
    const entry = readEntry(o.dir, key);
    // 2026-10-18: 録った答えのうち、この回の宛先（Claude／DeepSeek）に合う物だけを n 番目として返す（cassetteResponseFits）
    const hit = o.mode !== "record" ? (entry?.responses.filter((r) => cassetteResponseFits(env, r.usage?.model ?? null))[nth] ?? null) : null;
    if (hit) {
      l1Save(hit);
      bump(action, (t) => { t.replayed++; t.replayUsd += hit.usd; });
      logCall({ pk, key, sha: shaOfBody(hit.body), action, src: "replay" });
      return new Response(hit.body, { status: hit.status, headers: { "content-type": hit.contentType, [CASSETTE_HEADER]: "replay" } });
    }
    // 2026-12-09 作業員L2（統括役の頼み・作業員C の probe で地図の子11問がほぼ全部 null）: 新しい問題・今のコミットで要求が変わった所は録音が無く、
    //   近い録音の探しも録音が多すぎて打ち切り（NEAREST_MAX_FILES）＝stub も引けずに止まっていた。LLM_CASSETTE_PROBE_RECORD=on（係が off の側だけに付ける）の時は、
    //   録音が無ければ本当に呼んで probe の鍵（スイッチの指紋なし・回なし＝前（main）の1回目と同じ鍵）で録る。on の側は付けない＝要求が同じならその録音を引き、違えば今まで通り止める（残す）
    const probeRecord = o.mode === "probe" && String(env.LLM_CASSETTE_PROBE_RECORD ?? "").trim().toLowerCase() === "on";
    // 2026-12-27 作業員W2（#1698 (a)・上の EMBED_LIVE）: 録らない probe で録音の無い埋め込みだけ、守り（伏せた文・1問の上限）を通れば本当に呼ぶ（下の録る枝へ）。
    //   通らなければ今まで通り止める（stub は返さない）
    const embedGate = o.mode === "probe" && !probeRecord && embedLiveOn(env) && isEmbeddingUrl(u);
    let embedLive = false;
    let embedSkip: { kind: EmbedLiveSkipKind; why: string } | null = null;
    if (embedGate) {
      const pid = tagNow().problem ?? "(問題の外)";
      const used = embedUsed.get(pid) ?? 0;
      embedSkip = embedLiveSkipOf({ used, max: embedLiveMax(env), body });
      if (!embedSkip) { embedUsed.set(pid, used + 1); embedLive = true; }
    }
    if (o.mode === "probe" && !probeRecord && !embedGate) {
      const lim: { truncated?: boolean; index?: boolean } = { index: cassetteNearIndexOn(env) };
      const near0 = nearestEntry(o.dir, action, tagNow(), normBody, lim);
      const near = lim.truncated ? null : near0; // 打ち切りで探した時は off と on で別の録音になりうる＝使わない（止める＝残す側）
      const stub = near?.responses.filter((r) => cassetteResponseFits(env, r.usage?.model ?? null) && r.status >= 200 && r.status < 300 && !(BRAIN_JSON_ACTIONS.has(action ?? "") && brainAnswerReadable(r.body) === false))[0] ?? null; // #2193 ②: ブレインの読めない答えは選ばない（上の BRAIN_JSON_ACTIONS）
      if (stub) {
        bump(action, (t) => t.missed++);
        logCall({ pk, key: near!.key, sha: shaOfBody(stub.body), action, src: "stub" });
        return new Response(stub.body, { status: stub.status, headers: { "content-type": stub.contentType, [CASSETTE_HEADER]: "replay", "x-llm-cassette-stub": "1" } });
      }
      // 近い録音も無い＝strict と同じに止める（下の strict の枝へ）
    }
    if (!embedLive && (o.mode === "strict" || (o.mode === "probe" && !probeRecord))) {
      // 2026-11-27 作業員L（統括役の了承 B）: 印だけ見る回（EXAM_MARKS_PREFLIGHT=on）は近い録音を探さない（見出しは要らない・速さが要る）
      //   録った答えがある時（数が足りないだけ）も見出しに使わないので探さない
      const skipNear = env.EXAM_MARKS_PREFLIGHT === "on" || o.mode === "probe";
      const lim: { truncated?: boolean; index?: boolean } = { index: cassetteNearIndexOn(env) };
      const near = entry || skipNear ? null : nearestEntry(o.dir, action, tagNow(), normBody, lim);
      const why = embedSkip ? `埋め込みを本当に呼ばない（${embedSkip.why}）`
        : entry ? `録った答えは ${entry.responses.length} 個（この回 ${nth + 1} 回目）`
        : skipNear ? "近い録音は探していない（印だけ見る回）"
        : lim.truncated ? `近い録音は探していない（録音が多すぎる・${NEAREST_MAX_FILES}個か${NEAREST_MAX_MS / 1000}秒で打ち切り）`
        : near ? diffHint(near.normBody, normBody) : "同じ名札の録音なし";
      o.stats.misses.push({ action, tag: { ...tagNow() }, hint: why });
      bump(action, (t) => t.missed++);
      logCall({ pk, key, sha: "", action, src: "miss", ...(embedSkip ? { liveSkip: embedSkip.kind } : {}) });
      log(`[llm-cassette] ⛔ 録音なし（呼ばない）: ${action ?? "(名札なし)"} ${tagNow().problem ?? ""} — ${why}`);
      const msg = `llm-cassette strict: 要求が録音と違う（${action ?? "名札なし"}）`;
      return new Response(JSON.stringify({ type: "error", error: { type: "cassette_miss", message: msg } }), { status: 400, headers: { "content-type": "application/json", [CASSETTE_HEADER]: "miss" } });
    }
    const res = await inner(input, init);
    const at = new Date().toISOString();
    // 2026-12-29 作業員W2（#2037・統括役「どちらの数えが正しいかは DeepSeek 側の数で決めて」）: 額は本当の今で出す。
    //   旧は上の at（試験の時計＝元の番の曜日・時刻の仮の今・12/27 から既定で全部の回）で DeepSeek の混雑2倍を決め、12/28 の回の「新しく呼んだ $」が
    //   記録（llm_usage_logs は DB の今）の 1.16〜1.64倍になった。DeepSeek は本当の時刻で2倍を取る（12/29 10:11 の4回で残高 −$0.07・記録の2倍ありが $0.0732・なしは $0.0366）。
    //   at（録った時刻の控え・近い録音の並び）は今のまま
    const priceAt = new Date(realNow()).toISOString();
    const ct = res.headers.get("content-type") ?? "";
    // 録るのは成功した答えだけ（失敗を再生すると直った後も失敗が返る）
    if (res.status >= 200 && res.status < 300) {
      // 2026-12-31 作業員W2（#2097・統括役 12/30 23時台「(1) で新しく OpenAI に回す呼び出しは、録音の鍵に送り先を足してください（または録らない）。
      //   そうしないと、後の DeepSeek の replay／probe の回が OpenAI の答えを引きます」）: 新しい道（網・箱）の答えは録らない（数える・控えの行は noRec つきで残す）。
      //   鍵に送り先を足すだけでは足りない＝probe の近い録音（nearestEntry）は鍵の印を見ずに同じ名札の録音を返す。録らなければ引く物が無い
      const noRec = examScreenRouteOf(res);
      const clone = res.clone();
      const ref = logCall({ pk, key, sha: "", action, src: "record", ...(embedLive ? { live: "embed" as const } : {}), ...(noRec ? { noRec } : {}) });
      const done = clone.text().then(async (text) => {
        ref.sha = shaOfBody(text);
        try { const rj = JSON.parse(text) as { model?: unknown; id?: unknown }; ref.respModel = typeof rj.model === "string" ? rj.model : null; ref.respId = typeof rj.id === "string" ? rj.id : null; } catch { /* 1文字ずつの形 */ }
        // #2037 (B): 別クラウドの1文字ずつの形は SSE に入力が出ない＝alt の読み口で足す（clone を読み切った後＝読めた分は全部入っている）
        const usage = withAltStreamUsage(usageOfResponse(text, ct), altStreamUsageOf(res));
        // #2202: バッチの答え（llm-claude-batch が付ける x-claude-batch の頭）は記録と同じく半額（記録の係と同じ usageRequestIdOf で読む）
        const usd = await usdOfUsage(usage, priceAt, cassetteBatchPriceOn(env) ? usageRequestIdOf(res.headers) : null).catch(() => 0);
        if (embedLive) ref.usd = usd; // #1698 (a) ③: 下ごしらえの行の llmCalls に額を残す（flushCassette の後に写される）
        bump(action, (t) => { t.real++; t.realUsd += usd; });
        if (noRec) return;
        const cur = readEntry(o.dir, key);
        let reqModel: string | null = null; try { reqModel = String((JSON.parse(body ?? "{}") as { model?: unknown }).model ?? "") || null; } catch { /* */ }
        const e: CassetteEntry = cur ?? { key, host: u!.host, path: u!.pathname, action, reqModel, tag: { ...tagNow() }, firstAt: at, normBody, responses: [] };
        e.responses.push({ at, status: res.status, contentType: ct, body: text, usage, usd });
        writeEntry(o.dir, e);
        l1Save(e.responses[e.responses.length - 1]);
      }).catch((err) => log(`[llm-cassette] 録れなかった: ${err instanceof Error ? err.message : err}`));
      pending.add(done); void done.finally(() => pending.delete(done));
    } else { bump(action, (t) => t.real++); logCall({ pk, key, sha: "", action, src: "fail", ...(embedLive ? { live: "embed" as const } : {}) }); }
    return res;
  };
}
/** RPC match_* の録音・再生（LLM の数えには入れない・stats.rpc に数える）。record は全部呼んで録る・replay/strict は録音があれば返す */
async function rpcCassette(
  inner: FetchLike, input: RequestInfo | URL, init: RequestInit | undefined, u: URL,
  o: { mode: CassetteMode; dir: string; stats: CassetteStats; env?: Record<string, string | undefined>; log?: (s: string) => void },
  seen: Map<string, number>,
): Promise<Response> {
  const env = o.env ?? process.env;
  const rpc = (o.stats.rpc ??= { replayed: 0, recorded: 0, failed: 0 });
  const body = typeof init?.body === "string" ? init.body : null;
  if (body === null) return inner(input, init);
  const action = `rpc:${u.pathname.split("/").pop()}`;
  const normBody = normalizeBody(body, env);
  // 鍵に問い合わせの文字（select・limit 等）も入れる
  const key = cassetteKey({ host: u.host, path: `${u.pathname}${u.search}`, action, normBody });
  const nth = seen.get(key) ?? 0; seen.set(key, nth + 1);
  const entry = o.mode !== "record" ? readEntry(o.dir, key) : null;
  // DB の読み取りは同じ要求なら同じ答えでよい（--repeat の n 回目も最後の録音を返す）
  const hit = entry?.responses.length ? entry.responses[Math.min(nth, entry.responses.length - 1)] : null;
  if (hit) { rpc.replayed++; return new Response(hit.body, { status: hit.status, headers: { "content-type": hit.contentType, [CASSETTE_HEADER]: "replay" } }); }
  const res = await inner(input, init);
  if (res.status >= 200 && res.status < 300) {
    const at = new Date().toISOString();
    const ct = res.headers.get("content-type") ?? "application/json";
    const done = res.clone().text().then((text) => {
      rpc.recorded++;
      const cur = readEntry(o.dir, key);
      const e: CassetteEntry = cur ?? { key, host: u.host, path: `${u.pathname}${u.search}`, action, reqModel: null, tag: { ...tagNow() }, firstAt: at, normBody, responses: [] };
      if (!cur || o.mode === "record") e.responses.push({ at, status: res.status, contentType: ct, body: text, usage: { model: null, input_uncached: 0, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 0 }, usd: 0 });
      writeEntry(o.dir, e);
    }).catch(() => { /* 録れなくても続ける */ });
    pending.add(done); void done.finally(() => pending.delete(done));
  } else rpc.failed++;
  return res;
}
const pending = new Set<Promise<unknown>>();
/** 録音の書き込みを待つ（終わりに数える前に） */
export async function flushCassette(): Promise<void> { while (pending.size) await Promise.allSettled([...pending]); }

/** 一番外に入れる（共通の入口が呼ぶ）。off なら何もしない */
export function installLlmCassette(env: Record<string, string | undefined> = process.env): CassetteStats | null {
  const mode = readCassetteMode(env);
  if (mode === "off") return null;
  const dir = String(env.LLM_CASSETTE_DIR ?? "").trim() || DEFAULT_CASSETTE_DIR;
  mkdirSync(dir, { recursive: true });
  const stats: CassetteStats = { mode, dir, total: emptyTally(), byAction: new Map(), byTag: new Map(), misses: [] };
  (globalThis as unknown as Record<symbol, unknown>)[STATS_KEY] = stats;
  const envFp = cassetteEnvFp(env);
  wrapGlobalFetch((prev) => makeCassetteFetch(prev, { mode, dir, stats, env, envFp }));
  console.log(`[llm-cassette] ${envFp ? `スイッチの指紋 ${envFp}（既定の回の録音は使わない）・` : ""}${mode === "record" ? "録る（全部呼ぶ）" : mode === "replay" ? "再生（同じ要求は呼ばない・変わった所だけ呼ぶ）" : "再生だけ（変わった所も呼ばずに止める）"}・置き場 ${dir}`);
  return stats;
}

/** 終わりの数え（1回の試験の終わりに出す） */
export function formatCassetteStats(s: CassetteStats, extra: { reusedProblems?: number; reusedUsd?: number } = {}): string {
  const t = s.total;
  const L: string[] = [];
  L.push(`=== この回の API（試験の道具の数え・${s.mode}）===`);
  L.push(`  新しく呼んだ   ${t.real}回 $${t.realUsd.toFixed(4)}`);
  L.push(`  再生で済んだ   ${t.replayed}回（呼んでいたら $${t.replayUsd.toFixed(4)}）${t.pinned ? `・うち main と入力が同じで main の答えを使った ${t.pinned}回` : ""}`);
  if (t.missed) L.push(`  録音なし・要求が変わった（strict で呼ばずに止めた） ${t.missed}回`);
  if (t.unrecordable) L.push(`  録れない形（本文が文字でない）${t.unrecordable}回（そのまま呼んだ）`);
  if (s.rpc && (s.rpc.replayed || s.rpc.recorded || s.rpc.failed)) L.push(`  似た物探し（RPC match_*・DB を読むだけ）: 再生 ${s.rpc.replayed}・録った ${s.rpc.recorded}・失敗 ${s.rpc.failed}（失敗は録らない＝次の回にもう一度読む）`);
  if (extra.reusedProblems != null) L.push(`  前の結果を使い回した ${extra.reusedProblems}問${extra.reusedUsd ? `（前を回していたら約 $${extra.reusedUsd.toFixed(4)}）` : ""}`);
  const acts = [...s.byAction].sort((a, b) => (b[1].real + b[1].replayed + b[1].missed) - (a[1].real + a[1].replayed + a[1].missed));
  if (acts.length) L.push(`  名札ごと（呼んだ/再生/止めた）: ${acts.map(([k, v]) => `${k} ${v.real}/${v.replayed}${v.missed ? `/${v.missed}` : ""}`).join("・")}`);
  if (s.misses.length) {
    L.push(`  変わった所（最初の5件・直した所の材料・指示が出ていれば正しい）:`);
    for (const m of s.misses.slice(0, 5)) L.push(`    - ${m.action ?? "(名札なし)"} ${m.tag.problem ?? ""}: ${m.hint}`);
  }
  return L.join("\n");
}
/** 問題ごとの数え（JSON にして残す・前の結果を使い回した時の「呼んでいたら」に使う） */
export function tallyByTagJson(s: CassetteStats): Record<string, CassetteTally> { return Object.fromEntries(s.byTag); }
