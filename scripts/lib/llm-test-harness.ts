// scripts/lib/llm-test-harness.ts — テスト（YUMA・ブレイン・返信・AIX）のスクリプトが**最初に**呼ぶ共通の入口
//
// 2026-10-01 竹内「テスト行う際必ずこのやりかた（ブレインのぶぶん）読むようにしたらいける。1～4すべて改善する。設計知見と協力して改善する」
//   手順書: memory/test_protocol_brain.md（テストの前に必ず読む）
//   10/01 の実測（llm_usage_logs・env=local*）: deepseek-all のつもりの回で Claude 46回（ブレインの戦略・セーブデータ・取り直し・見積書の画像の読み取り・
//   印の無い YUMA のブレイン）／記録の無い Claude（コンソールとの差 約$1.8）／和樹さんの会話で LLM 3回、が起きた。
//   スクリプトごとに包み（fetch）を入れていたので、入れ忘れ・入れる順の違い・process.exit で記録が落ちる、がばらばらに起きていた。
//   → このファイル1つを通す:
//     ① どちらのテストかを必ず明示させる（LLM_TEST_MODE=deepseek-all＝試行錯誤／LLM_TEST_FINAL_CLAUDE=1＝最後の確かめ）。どちらも無ければ止める
//     ② 開発サーバと同じ包み（絵文字の片割れ除去→使用量の記録→別クラウド）を、LLM を呼ぶモジュールを読む前に入れる
//     ③ deepseek-all の間は ANTHROPIC_API_KEY を偽の値にする＝包みを通らない Claude は 401 で必ず落ちる（黙って払わない）
//     ④ 行の route を "script:<名前>" にする（同時に走る他の担当の行と分けて数える）
//     ⑤ YUMA 以外の会話を断る（assertYuma）・場面の材料から申込の書類を落とす（test-pii-guard）
//     ⑥ 終わる時に記録の書き込みを待ち、この回の行（model・回数・費用）を出す。deepseek-all で Claude が1回でもあれば失敗で終わる
//       2026-12-26 作業員W1（#1800）: 許し（LLM_TEST_ALLOW_CLAUDE）で通した Claude は行の env が :allow＝漏れと分けて出す（許しがあっても漏れは失敗）
//     ⑦ 2026-12-26 作業員W1（#1800）: この回から起こした子（前を作る子・選びの子）の呼び出しも同じ数え方で報告に足す（llm-test-children.ts・前と今の両方で Claude なら1場面2回）
//
// 使い方（LLM を呼ぶモジュールは必ず setupLlmTest の後に dynamic import する。Anthropic SDK は作られた時点の fetch を握る）:
//   import { setupLlmTest } from "./lib/llm-test-harness";
//   const h = await setupLlmTest("yuma-xxx-test");
//   const { analyzeConversation } = await import("../app/lib/brain-core");
//   ...
//   await h.finish();   // 最後に必ず（失敗しても finally で）
import { createClient } from "@supabase/supabase-js";
import { readTestRun, readTestMode, readFinalClaude, readAllowClaude, testBlockedLog, isTestModeAllowed, applyFinalClaudeProductionModels, type LlmTestRun } from "../../app/lib/llm-test-mode";
// 2026-10-15 確かめ: 試験の「前」（--baseline=main）はこのファイルを main の作業ツリーに写して回す → main に無い名前（10/15 に足した物）でも落ちないよう、まとめて読んで有れば使う
import * as testModeLib from "../../app/lib/llm-test-mode";
import { YUMA_CONVERSATION_ID, isTestOnlyConversation } from "../../app/lib/test-conversations";
import { claudeUsageUsd, altUsageUsd } from "../../app/lib/llm-price";
import { isBatchRequestId, llmSecondsByRoute, llmSecondsLine, type LlmSecondsByRoute } from "../../app/lib/llm-batch-mark";
import { cutBeforeApplicationMaterial, applicationMaterialReason } from "../../app/lib/test-pii-guard";
import { processRunLink, writeChildLink, readChildLinks, flattenLinks, clearChildLinks, pruneChildLinks, scenesOfCassette, familyReportLines, type ChildLink, type SideUsage } from "./llm-test-children";

export const YUMA = YUMA_CONVERSATION_ID;

// 2026-12-26 作業員W1（台帳 #1800）: 親と子の印はこのファイルを読んだ時点で置く（env の LLM_USAGE_RUN）。brain-exam は前（main）を作る子の env を
//   入口（setupLlmTest）より前に組む＝入口の中で置くと子に渡らない。子は入口で置き場に route を書き、親は終わりに子の呼び出しを同じ数え方で報告に足す（llm-test-children.ts）
const RUN_LINK = processRunLink(process.env);

export type UsageSummary = {
  rows: number; claudeCalls: number; claudeUsd: number; altCalls: number; altUsd: number; blocked: number;
  /** 2026-12-25 作業員W2（#1680・KB 061d883d）: altCalls・altUsd のうち OpenAI（gpt-*）。OpenAI の余りの内＝1日 $5〜10 の試験の上限（Claude と DeepSeek）とは別に数える */
  openaiCalls: number; openaiUsd: number;
  /** 2026-12-26 作業員W1（#1790）: claudeCalls・claudeUsd のうちバッチ（半額で数えた額）と、Claude の秒を道ごと（直とバッチを混ぜない） */
  claudeBatchCalls: number; claudeBatchUsd: number; claudeSec: LlmSecondsByRoute;
  /** 2026-12-26 作業員W1（#1800）: Claude の行を許しの印（env の :allow）で分けた数（llm-test-mode の splitTestClaudeUsage・その版の app/lib に無い時は null＝分けられない） */
  claudeAllowed: number | null; claudeAllowedUsd: number | null; claudeLeak: number | null;
  byKey: Array<{ key: string; calls: number; usd: number }>;
  /** 2026-12-30 統括役（#2123）: 読めなかった時の訳（DB の error・1回読み直しても読めない）。この時の数は 0 で入るが数えていない＝出す所は「読めない」と出す */
  unreadable?: string | null;
};

export type LlmTestHarness = {
  name: string;
  run: LlmTestRun;
  /** この回の開始時刻（ISO・llm_usage_logs をこの時刻以降で数える） */
  t0: string;
  /** llm_usage_logs.route に入る値 */
  routeLabel: string;
  /** llm_usage_logs.env に入る値 */
  envLabel: string;
  /** YUMA 以外なら止める（LLM の呼び出し・書き込みの前に呼ぶ） */
  assertYuma: (conversationId: string | null | undefined, what?: string) => void;
  /** 2026-10-09: YUMA かテスト専用の会話（YUMA2〜・LINE につながっていない）でなければ止める。--conv で別の会話を使うスクリプトはこちら */
  assertTestConversation: (conversationId: string | null | undefined, what?: string) => void;
  /** 場面の材料（1通ずつ）に申込の書類・本人確認書類・収入の書類・個人の値があれば止める */
  assertSceneSafe: (texts: ReadonlyArray<string | null | undefined>, sceneId?: string) => void;
  /** 本番の会話から写す材料を、最初の書類の手前で切る（切った理由を出す） */
  cutBeforeApplicationMaterial: typeof cutBeforeApplicationMaterial;
  /** 場面の時刻（他の実行より新しく・重ならないように、今＋offsetMin 分を最後の通にして stepSec 秒ずつ前へ） */
  sceneTimes: (count: number, opts?: { offsetMin?: number; stepSec?: number }) => string[];
  /** YUMA に自分以外の新しい行（今から recentMin 分以内・未来の時刻）があるか。ownIds は自分が入れた行の id */
  foreignYumaRows: (ownIds: ReadonlyArray<string>, recentMin?: number, conversationId?: string) => Promise<Array<{ id: string; created_at: string; sender: string; text: string }>>;
  /** 他の実行の行が無くなるまで待つ（最大 maxWaitMin 分・過ぎたら止める）。conversationId でテスト専用の会話（YUMA2〜）を見る（既定 YUMA） */
  waitUntilYumaQuiet: (ownIds: ReadonlyArray<string>, opts?: { maxWaitMin?: number; recentMin?: number; conversationId?: string }) => Promise<void>;
  /** この回の llm_usage_logs を数える（書き込みを待ってから） */
  summary: () => Promise<UsageSummary>;
  /** 終わり: 書き込みを待ち、数を出し、deepseek-all で Claude があれば・止めた呼び出しがあれば exitCode=1 */
  finish: () => Promise<UsageSummary>;
};

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

function fail(msg: string): never {
  console.error(`\n⛔ ${msg}\n  手順書: memory/test_protocol_brain.md\n`);
  throw new Error(msg.split("\n")[0]);
}

/**
 * 2026-12-30 統括役（#2123・作業員W2 が #1721 で見つけた）: 回の数えは error を見ずに data ?? [] で数えていた＝12/30 04:45 の DB の切れで、
 *   llm_usage_logs に 111行ある回を「この回 0行」と出した（読めない時に 0 と出す静かな壊れ）。読み1回を、落ちたら waitMs おいて1回だけ読み直す。
 *   投げた時も error として返す（終わりの点検で落ちない）。作り物の読み手で試験する
 */
export async function readOnceMore<T>(read: () => PromiseLike<{ data: T | null; error: { message?: string } | null }>, waitMs = 3000): Promise<{ data: T | null; error: string | null }> {
  const once = async (): Promise<{ data: T | null; error: string | null }> => {
    try { const r = await read(); return { data: r.data ?? null, error: r.error ? String(r.error.message || "読めない") : null }; } catch (e) { return { data: null, error: e instanceof Error ? e.message : String(e) }; }
  };
  const a = await once();
  if (!a.error) return a;
  await new Promise((r) => setTimeout(r, waitMs));
  return once();
}
/** この回の行の頭（#2123）: 読めない時は「0行」と出さない。読み手（exam-null-watch・exam-preflight 等）は頭の「=== llm_usage_logs（route=…・この回）:」で区切る＝読める時の形は変えない */
export function usageHeadOf(route: string, s: { rows: number; unreadable?: string | null }): string {
  return `=== llm_usage_logs（route=${route}・この回）: ${s.unreadable ? `読めない（${s.unreadable.slice(0, 120)}）＝数は分からない` : `${s.rows}行`} ===`;
}

export async function setupLlmTest(name: string): Promise<LlmTestHarness> {
  const env = process.env;
  // 2026-10-15 (d): 入口を通った印（llm-usage-recorder の網は、印の無いスクリプトのテストの LLM 呼び出しを止める）
  testModeLib.markLlmTestHarness?.(name);
  if (!isTestModeAllowed(env)) fail("本番の環境（VERCEL・NODE_ENV=production）ではテストの入口を使えません");
  const strict = readTestMode(env) === "deepseek-all";
  const final = readFinalClaude(env);
  if (strict && final) fail("LLM_TEST_MODE=deepseek-all と LLM_TEST_FINAL_CLAUDE=1 が両方付いています。試行錯誤なら前だけ・最後の確かめなら後ろだけを付けて起動し直してください");
  const run = readTestRun(env);
  if (!run) fail("テストの種類が付いていません。試行錯誤（ブレインも返信も DeepSeek）なら `LLM_TEST_MODE=deepseek-all`、最後の Claude の確かめなら `LLM_TEST_FINAL_CLAUDE=1` を起動コマンドの先頭に付けてください（.env.local には書かない）");
  if (env.LLM_USAGE_RECORD === "off" || !env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) fail("使用量の記録（llm_usage_logs）が使えません。LLM_USAGE_RECORD=off を外し、--env-file=.env.local で起動してください");

  // 最後の確かめは本番と同じモデル（Sonnet 5.5）に（.env.local に無いと Sonnet 5 で走る）
  const modelNote = applyFinalClaudeProductionModels(env);
  if (modelNote) console.log(modelNote);
  // 2026-10-21 試験の節約③: 夜・予約の回の Claude の呼び出しは Message Batches（半額）に回す（一番内側＝録音・使用量の記録は答えを見る）。EXAM_CLAUDE_BATCH=off で止める
  (await import("./llm-claude-batch")).installClaudeBatch(env);
  // ② 開発サーバと同じ順（instrumentation.ts）: 絵文字の片割れ除去 → 使用量の記録 → 別クラウド
  const san = await import("../../app/lib/llm-request-sanitize");
  san.installLlmFetchSanitizer();
  const rec = await import("../../app/lib/llm-usage-recorder");
  const recorded = await rec.installLlmUsageRecorder();
  if (!recorded && !(globalThis.fetch as unknown as Record<symbol, unknown>)[Symbol.for("sumora.llmUsageRecorder")]) fail("使用量の記録の包みを入れられませんでした");
  rec.setScriptRouteLabel(`script:${name}`);
  const alt = await import("../../app/lib/llm-alt-provider");
  const altOn = alt.installAltProvider();
  if (strict && !altOn) fail("deepseek-all なのに DeepSeek の包みが入りません（DEEPSEEK_API_KEY／LLM_ALT_DEEPSEEK_KEY が .env.local にあるか）");
  // 2026-10-15 竹内「テストの時 API 使いすぎてる」: LLM の要求と答えを録る・同じ要求は録った答えを返す（LLM_CASSETTE=record|replay|strict・scripts/lib/llm-cassette.ts）。
  //   一番外に入れる＝再生した呼び出しは別クラウド・使用量の記録を通らない（llm_usage_logs に行が残らない＝新しく呼んだ物だけが数に入る）
  const cassette = await import("./llm-cassette");
  cassette.installLlmCassette(env);

  // ③ deepseek-all の間は Claude の鍵を偽の値に（包みを通らない呼び出しを 401 で落とす）。LLM_TEST_ALLOW_CLAUDE の名札だけ包みの中で本物に戻す
  if (strict) {
    const real = (env.ANTHROPIC_API_KEY ?? "").trim();
    if (real && real !== rec.TEST_API_KEY_SENTINEL) rec.stashRealAnthropicKeyForTest(real);
    env.ANTHROPIC_API_KEY = rec.TEST_API_KEY_SENTINEL;
  }

  // 2026-12-26 作業員W2（台帳 #1680 ④・統括役 12/26 02時 (c)「本番のブレインが OpenAI の間は最後の確かめも OpenAI」）: 最後の確かめの入口で1回、
  //   この回の本番の道のブレインの送り先（手の段・自動の段と使用額）を読み、1行と exam-cache/openai-spare/final-brain.jsonl に残す（既定 shadow＝それだけ）。
  //   on（FINAL_CLAUDE_BRAIN_FOLLOW=on）の時だけ: 使用額を温める・EXAM_BRAIN_PROVIDER=openai の印（録音の鍵と版の記録）。理解の書面は scripts/lib/exam-openai-spare.ts
  if (final) {
    try {
      const fsp = await import("./exam-openai-spare");
      const fmode = fsp.finalBrainFollowModeOf(env);
      if (fmode !== "off") {
        const rd = await import("./exam-openai-spare-read");
        const db = sb(), now = Date.now();
        const f = await rd.loadFinalBrainFacts(db as never, env, now, { warm: fmode === "on" });
        const p = fsp.planFinalClaudeBrain({ mode: fmode, ...f });
        if (p.warm && !(await rd.warmFinalBrainSpend(db as never, env, now))) console.warn("  最後の確かめのブレイン: 使用額を温められない（始めの数回は Claude になり得る）");
        if (p.mark && !(env.EXAM_BRAIN_PROVIDER ?? "").trim()) {
          env.EXAM_BRAIN_PROVIDER = "openai";
          if (!(env.EXAM_BRAIN_MODEL ?? "").trim() && (env.BRAIN_OPENAI_MODEL ?? "").trim()) env.EXAM_BRAIN_MODEL = env.BRAIN_OPENAI_MODEL;
        }
        console.log(`  ${p.line}`);
        try {
          const nfs = await import("node:fs"), np = await import("node:path");
          nfs.mkdirSync(rd.SPARE_DIR(), { recursive: true });
          nfs.appendFileSync(np.join(rd.SPARE_DIR(), "final-brain.jsonl"), JSON.stringify({ at: new Date(now).toISOString(), route: `script:${name}`, mode: fmode, ...f, prodOpenai: p.prodOpenai, path: p.path, mark: p.mark, warm: p.warm }) + "\n");
        } catch { /* 記録だけ */ }
      }
    } catch (e) { console.warn(`  最後の確かめのブレインを読めない（そのまま）: ${e instanceof Error ? e.message : e}`); }
  }

  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 試験の台本も本番と同じ段（rollout_overrides）で読む（入れ物の外の読みが表で効くように控えを置く）。
  //   env で明示した名前（NAME=on/off・NAME_STAGE・起動の前でも後でも）は env が勝つ＝表で off の物を env=on にして off/on を比べられる（食い違いは警告だけ）。表が読めない（サーバーの鍵が無い）時は警告して env だけで続ける。
  //   brain-exam は試験の土台（examEnv）ごと変わるので今は入れない（統括役の決め待ち）。LLM_TEST_PROD_STAGES=off で前と同じ（env だけ）
  if (!/^brain-exam/.test(name) && String(env.LLM_TEST_PROD_STAGES ?? "").trim().toLowerCase() !== "off") {
    const { useProdStages } = await import("./prod-stages");
    await useProdStages({ label: `llm-test ${name}`, strict: false, requireTable: false });
  }

  const t0 = new Date().toISOString();
  const { usageEnvLabel } = await import("../../app/lib/llm-test-mode");
  const envLabel = usageEnvLabel(env);
  const routeLabel = `script:${name}`;
  const allow = [...readAllowClaude(env)];
  console.log(`\n=== テスト「${name}」 ${run === "deepseek-all" ? "試行錯誤（全部 DeepSeek・Claude は止める）" : "最後の確かめ（本番と同じ組み合わせ・Claude を使う）"} ===`);
  console.log(`  env=${envLabel} route=${routeLabel} 開始=${t0}${allow.length ? ` LLM_TEST_ALLOW_CLAUDE=${allow.join(",")}` : ""}`);
  if (run === "final-claude") console.log("  ⚠ 最後の確かめは場面ごとに1〜2回まで。費用は終わりに出ます");
  // 2026-12-26 作業員W1（#1800）: 親から起こされた回（前を作る子・選びの子）は、入口で置き場に route と開始を書く（切られても親が DB の行を数えられる）
  let linkRoot: string | null = null;
  try { linkRoot = cassette.examCacheRoot(); } catch { linkRoot = null; }
  const splitOn = typeof testModeLib.splitTestClaudeUsage === "function"; // この版の app/lib が許しの印（:allow）を付けるか（試験の前は main の作業ツリーで回る＝古い版もある）
  const myLink: ChildLink | null = RUN_LINK.parent ? { v: 1, parent: RUN_LINK.parent, self: RUN_LINK.self, pid: process.pid, route: routeLabel, name, kind: env.BRAIN_EXAM_BASELINE_CHILD === "1" ? "baseline" : "child", run, t0, marks: splitOn } : null;
  if (myLink && linkRoot && !writeChildLink(linkRoot, myLink)) console.warn("  親の報告への置き場を書けない（この回の呼び出しは親の報告に入らない・自分の報告には出る）");
  if (allow.length && run === "deepseek-all") console.log(`  ⚠ LLM_TEST_ALLOW_CLAUDE の名札は Claude で回る（${splitOn ? `行の env は ${envLabel}:allow・費用は終わりに「許した」で出る` : "この版の記録は許した印を付けない＝漏れと分けられない"}${RUN_LINK.parent ? "" : "・この回から起こす子（前を作る子 等）にも同じ許しが渡る"}）`);

  const assertYuma = (conversationId: string | null | undefined, what = "LLM の呼び出し・書き込み") => {
    if (String(conversationId ?? "").trim() !== YUMA) fail(`テストは YUMA（${YUMA}）だけ。${conversationId ?? "(なし)"} で${what}をしません。お客様の会話は scripts/replay-brain-readonly.ts --copy-to-yuma で伏せ字にして写してから`);
  };
  const assertTestConversation = (conversationId: string | null | undefined, what = "LLM の呼び出し・書き込み") => {
    if (!isTestOnlyConversation(conversationId)) fail(`テストは YUMA かテスト専用の会話（YUMA2〜・app/lib/test-conversations.ts）だけ。${conversationId ?? "(なし)"} で${what}をしません`);
  };
  const assertSceneSafe = (texts: ReadonlyArray<string | null | undefined>, sceneId = "") => {
    for (const t of texts) {
      const r = applicationMaterialReason(t ?? "");
      if (r) fail(`場面${sceneId ? `「${sceneId}」` : ""}に ${r} が入っています。申込の書類・本人確認書類・収入の書類・個人の値より前で切ってください（cutBeforeApplicationMaterial）`);
    }
  };
  const sceneTimes = (count: number, opts: { offsetMin?: number; stepSec?: number } = {}) => {
    const end = Date.now() + (opts.offsetMin ?? 2) * 60_000;
    const step = (opts.stepSec ?? 20) * 1000;
    return Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * step).toISOString());
  };
  const foreignYumaRows = async (ownIds: ReadonlyArray<string>, recentMin = 10, conversationId: string = YUMA) => {
    assertTestConversation(conversationId, "行の確かめ");
    const since = new Date(Date.now() - recentMin * 60_000).toISOString();
    const { data } = await sb().from("messages").select("id, created_at, sender, text").eq("conversation_id", conversationId).gte("created_at", since).order("created_at", { ascending: true }).limit(200);
    const own = new Set(ownIds);
    // 2026-10-01: 未来の時刻の行（他の実行が「自分の場面を一番新しくする」ために置いた物）も他人の物として数える（⑤の行が⑦の3巡目に混ざった）
    return ((data ?? []) as Array<{ id: string; created_at: string; sender: string; text: string | null }>).filter((r) => !own.has(r.id)).map((r) => ({ ...r, text: String(r.text ?? "") }));
  };
  const waitUntilYumaQuiet = async (ownIds: ReadonlyArray<string>, opts: { maxWaitMin?: number; recentMin?: number; conversationId?: string } = {}) => {
    const conv = opts.conversationId ?? YUMA;
    const convName = conv === YUMA ? "YUMA" : `テストの会話 ${conv.slice(0, 8)}`;
    const deadline = Date.now() + (opts.maxWaitMin ?? 10) * 60_000;
    for (;;) {
      const f = await foreignYumaRows(ownIds, opts.recentMin ?? 10, conv);
      if (f.length === 0) return;
      if (Date.now() > deadline) fail(`${convName} に他の実行の行が ${f.length} 件あります（最新 ${f[f.length - 1].created_at}）。他の担当のテストが終わるのを待つか、相手に片付けを頼んでから流してください`);
      console.warn(`  … ${convName} に他の実行の行 ${f.length} 件（未来の時刻 ${f.filter((r) => Date.parse(r.created_at) > Date.now()).length} 件）→ 30秒待ちます`);
      await new Promise((r) => setTimeout(r, 30_000));
    }
  };

  // 2026-12-26 作業員W1（#1800）: 数え方を1つに（この回の route も、子の route も同じ関数で数える）
  const usageOf = async (route: string, since: string): Promise<UsageSummary> => {
    // 2026-12-30 統括役（#2123）: 読めない時は1回だけ読み直し、それでも読めなければ unreadable に訳を入れる（上の readOnceMore の注）
    const { data, error: unreadable } = await readOnceMore(() => sb().from("llm_usage_logs")
      .select("created_at, action, model, status, error_type, env, input_uncached, cache_read, cache_write_5m, cache_write_1h, cache_write, output_tokens, request_id, duration_ms")
      .eq("route", route).gte("created_at", since).order("created_at").limit(5000));
    const rows = (data ?? []) as Array<Record<string, unknown> & { model: string | null; action: string | null; status: number; error_type: string | null; env: string | null; created_at: string; request_id?: string | null; duration_ms?: number | null }>;
    const sp = splitOn ? testModeLib.splitTestClaudeUsage(rows) : null;
    const by = new Map<string, { calls: number; usd: number }>();
    let claudeCalls = 0, claudeUsd = 0, altCalls = 0, altUsd = 0, blocked = 0, openaiCalls = 0, openaiUsd = 0, claudeBatchCalls = 0, claudeBatchUsd = 0;
    const claudeOk: typeof rows = [];
    for (const r of rows) {
      const isClaude = /claude/.test(r.model ?? "");
      if (r.error_type === "test_blocked") { blocked++; continue; }
      const usd = isClaude ? claudeUsageUsd(r) : altUsageUsd(r); // #1790: request_id が batch:<id> の行は半額（llm-price）
      if (isClaude && r.status < 400) { claudeCalls++; claudeUsd += usd; if (r.status > 0) claudeOk.push(r); if (isBatchRequestId(r.request_id)) { claudeBatchCalls++; claudeBatchUsd += usd; } } else if (!isClaude) { altCalls++; altUsd += usd; }
      if (!isClaude && /^gpt-/.test(r.model ?? "")) { openaiUsd += usd; if (r.status > 0 && r.status < 400) openaiCalls++; }
      const k = `${r.action ?? "(名札なし)"} ${r.model}${r.status >= 400 || r.status === 0 ? ` status=${r.status}` : ""}`;
      const v = by.get(k) ?? { calls: 0, usd: 0 };
      v.calls++; v.usd += usd; by.set(k, v);
    }
    return { rows: rows.length, claudeCalls, claudeUsd, altCalls, altUsd, blocked, openaiCalls, openaiUsd, claudeBatchCalls, claudeBatchUsd, claudeSec: llmSecondsByRoute(claudeOk),
      claudeAllowed: sp ? sp.allowed.length : null, claudeAllowedUsd: sp ? sp.allowed.reduce((a, r) => a + claudeUsageUsd(r), 0) : null, claudeLeak: sp ? sp.leak.length : null,
      byKey: [...by].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.usd - a.usd), unreadable };
  };
  const summary = async (): Promise<UsageSummary> => {
    await rec.flushLlmUsage();
    await new Promise((r) => setTimeout(r, 800));
    return usageOf(routeLabel, t0);
  };

  const finish = async () => {
    const cas = await import("./llm-cassette");
    await cas.flushCassette();
    const s = await summary();
    const cst = cas.cassetteStats();
    if (cst) console.log(`\n${cas.formatCassetteStats(cst)}`);
    const blockedLog = testBlockedLog();
    console.log(`\n${usageHeadOf(routeLabel, s)}`); // 2026-12-30 統括役（#2123）: 読めない時は 0行と出さない
    for (const b of s.byKey) console.log(`  ${String(b.calls).padStart(3)}回 $${b.usd.toFixed(4)}  ${b.key}`);
    console.log(`  Claude ${s.claudeCalls}回 $${s.claudeUsd.toFixed(4)}／DeepSeek・Jev 等 ${s.altCalls}回 $${s.altUsd.toFixed(4)}／止めた ${Math.max(s.blocked, blockedLog.length)}回`);
    // 2026-12-26 作業員W1（#1800）: Claude のうち許しで通した分（env の :allow・LLM_TEST_ALLOW_CLAUDE）。手順書「費用は報告に書く」
    if (s.claudeAllowed) console.log(`  Claude のうち許した（LLM_TEST_ALLOW_CLAUDE・env=${envLabel}:allow） ${s.claudeAllowed}回 $${(s.claudeAllowedUsd ?? 0).toFixed(4)}（費用は報告に書く）`);
    // 2026-12-26 作業員W1（#1790）: Claude の額のうちバッチ（半額で数えた分）と、Claude の秒を道ごと（直とバッチを混ぜない）。上の行の形は変えない（係の summarize が読む）
    if (s.claudeBatchCalls) console.log(`  うちバッチ（半額で数えた） ${s.claudeBatchCalls}回 $${s.claudeBatchUsd.toFixed(4)}`);
    { const sec = llmSecondsLine(s.claudeSec); if (sec) console.log(`  ${sec}`); }
    // 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d）: OpenAI の分は余りの内＝試験の上限（Claude と DeepSeek）とは別に数える（係の summarize が「うち OpenAI」を読む）。
    //   網に当たって止まった呼び出し・余りの道の回数を exam-cache/openai-spare/runs.jsonl に1行（流れの点検 exam_openai_spare が読む・本文は書かない）
    {
      const spareOn = (process.env.EXAM_OPENAI_SPARE ?? "").trim().toLowerCase() === "on";
      const blockedScreening = blockedLog.filter((l) => /理由: 本文に審査の事情/.test(l)).length;
      let spareTaken: number | null = null;
      if (spareOn) { try { spareTaken = (await import("../../app/lib/llm-alt-provider")).examSpareCallsTaken(); } catch { spareTaken = null; } }
      const maxRaw = Math.floor(Number((process.env.EXAM_OPENAI_SPARE_MAX_CALLS ?? "").trim()));
      const spareMax = spareOn ? (Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : 0) : null;
      // 2026-12-25 作業員W2（#1680 ③）: 送り先を問題ごとに決めた名簿の回（EXAM_OPENAI_SPARE_PROBLEMS・app/lib/exam-spare-problem.ts）は、名簿の数・使った回・上限で断った数・名簿の問題なのに網で止めた数を出す
      let pb: { assigned: number; reps: number; capped: number; blockedAssigned: number } | null = null;
      if (spareOn) { try { const PB = await import("../../app/lib/exam-spare-problem"); if (PB.spareAssignMode(process.env)) { const st = PB.spareProblemStats(); pb = { assigned: PB.assignedSpareProblems(process.env).size, reps: st.reps, capped: st.capped, blockedAssigned: st.blockedAssigned }; } } catch { pb = null; } }
      if (s.openaiCalls || s.openaiUsd > 0 || spareOn) console.log(`  うち OpenAI ${s.openaiCalls}回 $${s.openaiUsd.toFixed(4)}（OpenAI の余りの内・試験の上限とは別${spareOn ? `・余りの道 ${spareTaken ?? "?"}回／${pb ? `問題ごとの名簿 ${pb.assigned}問（使った回 ${pb.reps}・1回の答えの上限で断った ${pb.capped}・名簿の問題なのに網で止めた ${pb.blockedAssigned}）` : `上限 ${spareMax}回`}` : ""}）`);
      if (blockedScreening) console.log(`  審査の事情の網で止まった呼び出し ${blockedScreening}回${spareOn ? "" : "（EXAM_OPENAI_SPARE=on なら OpenAI の余りの内で測れる・KB 061d883d）"}`);
      if (routeLabel.startsWith("script:brain-exam") || blockedScreening || s.openaiCalls) {
        try {
          const dir = (await import("node:path")).join(cas.examCacheRoot(), "openai-spare");
          const nfs = await import("node:fs");
          nfs.mkdirSync(dir, { recursive: true });
          nfs.appendFileSync((await import("node:path")).join(dir, "runs.jsonl"), JSON.stringify({ at: new Date().toISOString(), route: routeLabel, blockedScreening, openaiCalls: s.openaiCalls, openaiUsd: Math.round(s.openaiUsd * 10000) / 10000, spareOn, spareTaken, spareMax, spareMode: spareOn ? (pb ? "problem" : "call") : null, spareAssigned: pb?.assigned ?? null, blockedAssigned: pb?.blockedAssigned ?? null, spareCapped: pb?.capped ?? null }) + "\n");
        } catch { /* 記録だけ */ }
      }
    }
    console.log("  ※ 開発サーバ経由（/api/...）の呼び出しはこの数に入らない。scripts/test-llm-usage.ts --since=" + t0 + " で YUMA・env 全体を数える");
    // 2026-12-26 作業員W1（#1800・統括役「親の報告の費用と回数に、前を作る子の呼び出しも入れる」）: この回から起こした子（前を作る子・選びの子・孫）を同じ数え方（usageOf）で足す。
    //   場面ごとの Claude の回しは録音の控え（新しく Claude を呼んだかもしれない回・答えのモデル名で見る）で数える＝前と今の両方で Claude が走った場面は1場面で2回。上の行（係の summarize が読む形）は変えない
    const ownScenes = cst ? scenesOfCassette(cst.byTag.keys(), (p, r) => cas.cassetteCallsOf(p, r)) : null;
    const sideOf = (u: UsageSummary, blockedN = u.blocked) => ({ rows: u.rows, claudeCalls: u.claudeCalls, claudeUsd: u.claudeUsd, altCalls: u.altCalls, altUsd: u.altUsd, openaiCalls: u.openaiCalls, openaiUsd: u.openaiUsd, blocked: blockedN, claudeAllowed: u.claudeAllowed, claudeLeak: u.claudeLeak });
    let direct: ChildLink[] = [];
    if (linkRoot) {
      direct = readChildLinks(linkRoot, RUN_LINK.self);
      const kidLinks = flattenLinks(direct);
      if (kidLinks.length) {
        const sides: SideUsage[] = [];
        let quiet = 0;
        for (const k of kidLinks) {
          try {
            const u = await usageOf(k.route, k.t0);
            if (u.unreadable) { console.warn(`  子 ${k.route} の呼び出しを読めない: ${u.unreadable}（数は分からない・#2123）`); continue; }
            if (!u.rows) { quiet++; continue; }
            const side = sideOf(u);
            sides.push({ who: k.kind === "baseline" ? "前" : "子", label: k.route, ...side, ...(k.marks === false ? { claudeAllowed: null, claudeLeak: null } : {}), scenes: k.scenes ?? null });
          } catch (e) { console.warn(`  子 ${k.route} の呼び出しを読めない: ${e instanceof Error ? e.message : e}`); }
        }
        for (const l of familyReportLines({ who: "今", label: routeLabel, ...sideOf(s, Math.max(s.blocked, blockedLog.length)), scenes: ownScenes }, sides, quiet)) console.log(l);
      }
    }
    // 子の回は自分の置き場に終わりと場面と孫を足す（親が読む）。親の回は読み終えた置き場を消す（落ちた親の古い置き場は3日で消す）
    if (myLink && linkRoot) writeChildLink(linkRoot, { ...myLink, end: new Date().toISOString(), scenes: ownScenes, kids: direct });
    if (linkRoot) { clearChildLinks(linkRoot, RUN_LINK.self); pruneChildLinks(linkRoot, Date.now()); }
    // 2026-10-15 (c): 最後の Claude はその日の env=local:final-claude の合計（開発サーバ /api/* の分も・全部の route）と上限の残りを出す
    if (run === "final-claude") {
      try {
        const since = testModeLib.jstDayStartIso?.() ?? new Date(Date.now() - 86_400_000).toISOString();
        const { data } = await sb().from("llm_usage_logs").select("created_at, model, status, error_type, input_uncached, cache_read, cache_write_5m, cache_write_1h, cache_write, output_tokens, request_id") // #1790: バッチは半額
          .eq("env", envLabel).gte("created_at", since).limit(10000);
        const rows = (data ?? []) as Array<Record<string, unknown> & { model: string | null; status: number; created_at: string }>;
        const cl = rows.filter((r) => /claude/.test(r.model ?? "") && r.status > 0 && r.status < 400);
        const al = rows.filter((r) => !/claude/.test(r.model ?? "") && r.status > 0 && r.status < 400);
        const usd = cl.reduce((s, r) => s + claudeUsageUsd(r), 0) + al.reduce((s, r) => s + altUsageUsd(r), 0);
        const max = testModeLib.finalClaudeDailyMax?.(env) ?? null;
        console.log(`  今日（JST）の env=${envLabel} の合計: Claude ${cl.length}回・DeepSeek 等 ${al.length}回 $${usd.toFixed(4)}（開発サーバの分も含む）${max ? `・Claude の上限 ${max}回（残り ${Math.max(0, max - cl.length)}回・LLM_TEST_FINAL_CLAUDE_DAILY_MAX）` : "・上限なし"}`);
      } catch (e) { console.warn(`  今日の final-claude の合計を読めない: ${e instanceof Error ? e.message : e}`); }
    }
    if (blockedLog.length) { console.error(`\n⛔ テストの歯止めで止めた呼び出し ${blockedLog.length}回（上のログの理由を読んで直す）:`); for (const b of blockedLog.slice(0, 10)) console.error(`  ${b}`); process.exitCode = 1; }
    // 2026-12-26 作業員W1（#1800）: 漏れは許しの印（:allow）の無い Claude だけ＝許しがあっても漏れを数える（旧は許しが1つでもあると数えなかった）。
    //   印を付けない古い版の app/lib（試験の前は main の作業ツリーで回る）は旧のまま
    if (run === "deepseek-all") {
      // 2026-12-30 統括役（#2123）: 読めない時は「漏れ 0」と読まない。呼び出しの時の止め（Claude に行く物は止まる）は別にあるので、終わりの番号は変えずに確かめ方を出す
      if (s.unreadable) console.error(`\n⚠ deepseek-all の漏れの点検ができない（llm_usage_logs を読めない・${s.unreadable}）。scripts/test-llm-usage.ts --since=${t0} で後から数える`);
      if (s.claudeLeak != null) { if (s.claudeLeak > 0) { console.error(`\n⛔ deepseek-all なのに許しの印の無い Claude が ${s.claudeLeak}回記録されています（漏れ・許した ${s.claudeAllowed ?? 0}回とは別）。手順書の「漏れの見つけ方」を見てください`); process.exitCode = 1; } }
      else if (s.claudeCalls > 0 && readAllowClaude(env).size === 0) { console.error(`\n⛔ deepseek-all なのに Claude が ${s.claudeCalls}回記録されています（漏れ）。手順書の「漏れの見つけ方」を見てください`); process.exitCode = 1; }
    }
    return s;
  };

  return { name, run: run as LlmTestRun, t0, routeLabel, envLabel, assertYuma, assertTestConversation, assertSceneSafe, cutBeforeApplicationMaterial, sceneTimes, foreignYumaRows, waitUntilYumaQuiet, summary, finish };
}
