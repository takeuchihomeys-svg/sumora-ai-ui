// app/lib/brain-shadow-server.ts — 本番の会話の「影の比べ」の回し（サーバー専用・決まりは brain-shadow.ts・2026-12-06 作業員A）
//
// 本番の番でブレインの判断（off＝お客様に出る方）が出た後ろで、shadow_targets の直し1つを on にした判断を裏で作り、記録だけ残す。
//   ・スイッチ BRAIN_SHADOW_COMPARE（段階で読む・既定 off）。テストの会話・YUMA・申込以降は回さない
//   ・本番を待たせない: 本番の判断の後ろ（after）で動かす・全体の時間切れ（Claude 150秒・DeepSeek 200秒）・失敗は記録の error だけ
//   ・本番を汚さない: 影の流れは switch-stage の入れ物に shadow.readOnly を付け、DB の書き込みを送らない（supabase-server の包み・読みと費用の記録だけ通す）。
//     影の判断は会話の meta・判断の記録・下書きのどこにも書かない（shadow_brain_runs の1行だけ・入れ物の外で書く）
//   ・費用を抑える: ①まず「下見」（on にしてブレインを呼ぶ前の材料の印だけ取って止める）→ target_mark が付いた番だけ ②ブレインまで回す。
//     1日の上限 BRAIN_SHADOW_DAILY_USD（既定 $3）・直しごとの1日の上限 shadow_targets.max_per_day
//
// 2026-12-06 21時台 竹内さんの決め「影の比べを DeepSeek で回す・ちゃんと仕組として動くようにしていく」（BRAIN_SHADOW_PROVIDER・段階で読む・既定 off）:
//   ・provider=deepseek: off と on の両方を影の中で DeepSeek で作り直して比べる（本番の Claude の off とは比べない＝モデルの違いを差に混ぜない）。
//     下見も DeepSeek の流れ（印の所より前に LLM を呼ぶ部品があっても Claude を払わない）。②は off と on を並べて回す
//   ・伏せ方は試験の物を流用（brain-shadow-pii.ts）: 会話に申込の書類・個人の値の通が1通でもあれば回さない（手前で切ると今の番が残らない）・
//     出口で maskPII／maskAltBody を当て、試験と本番の網に当たれば送らない（Claude には戻さない）
//   ・費用: 包みが DeepSeek の値段（混雑時は2倍・安い時間は表の値）で数えた額（ctx の ds.usd）。上限は同じ $3
//   ・歯止め: fetch の包み（llm-alt-provider）が入っていない・DeepSeek の鍵が無い時は回さない。DeepSeek の流れなのに1回も DeepSeek に回らなかった
//     （＝どこかで包みを通らず Claude に行った恐れ）時は、この入れ物（実行の単位）の間 DeepSeek の影を止める（記録 error=ds_not_routed）
//   ・provider=claude（今までの形）: off は本番の analyzeConversation の答え、on は同じ入口に同じ引数（並列の2本目・温めは外す）
//   ⚠ LLM の揺れは残る（同じ入力でも答えが割れることがある）＝1番では決めず、直近7日の数で判定（shadowVerdictOf・直しと provider の組ごと）
import { after } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { stagedOn, STAGE_OFF, loadSwitchStageCtx, runWithSwitchStage, BrainShadowPreflightStop, type SwitchStageCtx, type BrainShadowCtx, type BrainShadowOaNote } from "@/app/lib/switch-stage";
import { parseStage } from "@/app/lib/rollout";
import { isTestOnlyConversation, YUMA_CONVERSATION_ID } from "@/app/lib/test-conversations";
import { isPostApplyStatus, altProviderInstalledAnywhere, shadowDeepseekTarget, BRAIN_SHADOW_ACTION_SUFFIX } from "@/app/lib/llm-alt-provider";
import { claudeUsageUsd, altUsageUsd } from "@/app/lib/llm-price";
import { actionCodeOf, pickShadowTarget, shadowBudgetStop, shadowCandidates, pickShadowTargetByMarks, pickShadowTargetsByMarks, SHADOW_PER_TURN_MAX, SHADOW_NO_MARK_NAME, shadowSkipRowName, shadowOutMarksOf, shadowFlipOf, shadowDiffersOf, shadowRunsPerTurn, SHADOW_FLIP_PER_TURN_MAX, shadowMatchMarks, shadowRowMarksOf, pickStarvedExtra, shadowTodaySums, shadowStageUpStage, shadowSplitOpenai, shadowOpenaiBudgetStop, shadowOpenaiSkipError, SHADOW_OA_PAIR_PREFIX, type ShadowTarget, type ShadowMetaLite, type ShadowProvider, type ShadowTodayRow, type ShadowTodaySums } from "@/app/lib/brain-shadow";
import { shadowConversationStopWhy, shadowPartyNames, shadowApplyDocsGate, shadowApplyDocsRowMark } from "@/app/lib/brain-shadow-pii";
import { isKnownStation } from "@/app/lib/osaka-geo";
import { readRowsUpTo } from "@/app/lib/read-all-rows";

export const brainShadowCompareOn = () => stagedOn("BRAIN_SHADOW_COMPARE", process.env, STAGE_OFF);
/** 影を DeepSeek で回すか（段階で読む・既定 off。env の BRAIN_SHADOW_PROVIDER=deepseek も on と同じ） */
export const brainShadowProviderDeepseekOn = () => String(process.env.BRAIN_SHADOW_PROVIDER ?? "").trim().toLowerCase() === "deepseek" || stagedOn("BRAIN_SHADOW_PROVIDER", process.env, STAGE_OFF);
/** 2026-12-09 作業員D: 下見で候補をまとめて on にして印の出た対象を選ぶか（段階で読む・既定 off＝今までどおり対象を1つ選んでから下見） */
export const brainShadowMultiPreflightOn = () => stagedOn("BRAIN_SHADOW_MULTI_PREFLIGHT", process.env, STAGE_OFF);
// 2026-12-10 作業員D（竹内さん「deepseek で大量に」・統括役の決め）: 1つの番で印の出た対象を最大 SHADOW_PER_TURN_MAX(3) まで回す（DeepSeek の影・MULTI_PREFLIGHT の時だけ）。
//   off は1回だけ作って共有し（候補は全部本番で off なので、どの対象の off も同じ入れ物）、on を対象ごとに作る。1日の上限 $3 はそのまま（足す前に見る）
export const brainShadowMultiTargetOn = () => stagedOn("BRAIN_SHADOW_MULTI_TARGET", process.env, STAGE_OFF);
/** 2026-12-16 作業員W1: DeepSeek の影で off も on も2回ずつ回し、off が割れた番を効き・悪化から外す（段階で読む・既定 off・決まりは brain-shadow.ts の shadowFlipOf） */
export const brainShadowFlipGuardOn = () => stagedOn("BRAIN_SHADOW_FLIP_GUARD", process.env, STAGE_OFF);
export const shadowDsSkipLabelOn = () => stagedOn("SHADOW_DS_SKIP_LABEL", process.env, STAGE_OFF); // 2026-12-16 作業員W3: 門で回さなかった行の名前を分ける（既定 off）
// 2026-12-24 作業員W1（統括役の頼み・30本が0回の穴・決まりは brain-shadow.ts）: 当てる印に本番の off の印も足す／直近7日で一番回っていない当たりを1つ足す（どちらも既定 off）
export const shadowMarksFromOffOn = () => stagedOn("SHADOW_MARKS_FROM_OFF", process.env, STAGE_OFF);
export const shadowStarvedSlotOn = () => stagedOn("SHADOW_STARVED_SLOT", process.env, STAGE_OFF);
// 2026-12-24 作業員W1（414dc9d4・既定 off）: 申込の書類の通がある会話を、門で止めずに出口で伏せてから回す（決まりは brain-shadow-pii.ts の shadowApplyDocsGate）
export const shadowMaskApplyDocsOn = () => stagedOn("SHADOW_MASK_APPLY_DOCS", process.env, STAGE_OFF);
// 2027-01-01 作業員W1（台帳 #2185・竹内さんの決め 1986c79e・統括役の OK 01/01 1時台・既定 off）: 段上げの候補（本番の表で一部 on）の1本だけ、off と on の両方を本番と同じ OpenAI で作る（決まりは brain-shadow.ts）
export const brainShadowOpenaiStageUpOn = () => stagedOn("BRAIN_SHADOW_OPENAI_STAGE_UP", process.env, STAGE_OFF);
const TOTAL_TIMEOUT_MS = 150_000;
const TOTAL_TIMEOUT_DS_MS = 200_000;
/** DeepSeek に1回も回らなかった時に止める（この入れ物＝実行の単位の間） */
let dsHaltedWhy: string | null = null;
/** 2027-01-01 W1（#2185）: OpenAI の対の額を数えられなかった時に止める（この入れ物の間・その候補は DeepSeek に戻す） */
let oaHaltedWhy: string | null = null;
/** OpenAI の対の2本が返ってから、使用量の記録（答えの写しを読んでから書く）を待つ時間 */
const OA_USAGE_SETTLE_MS = 300;

type AnalyzeArgs = [string, boolean, string | null, string | null, string, Record<string, unknown> | undefined];
const jstDayStartIso = () => { const j = new Date(Date.now() + 9 * 3600e3); return new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()) - 9 * 3600e3).toISOString(); };

/** 本番の判断の後ろで1行: 影の比べを後ろに積む（待たない・失敗しても本番は変わらない） */
export function scheduleBrainShadow(o: { conversationId: string; convStatus: string | null; offMeta: unknown; args: AnalyzeArgs }): void {
  try {
    if (!brainShadowCompareOn()) return;
    if (!o.offMeta || isTestOnlyConversation(o.conversationId) || o.conversationId === YUMA_CONVERSATION_ID || isPostApplyStatus(o.convStatus)) return;
    const job = () => runBrainShadow(o).catch((e) => console.warn(JSON.stringify({ tag: "brain-shadow:failed", conv: o.conversationId.slice(0, 8), error: e instanceof Error ? e.message : String(e) })));
    try { after(job); } catch { void job(); }
  } catch { /* 影は本番を止めない */ }
}

// 2027-01-01 W1（#2185）: 数えは brain-shadow.ts の shadowTodaySums（usd＝OpenAI の行を除いた額＝DeepSeek の上限が読む・OpenAI の行が無い日は今と同じ数）
async function todayState(): Promise<ShadowTodaySums> {
  const { data } = await supabase.from("shadow_brain_runs").select("switch_name, usd, provider, error").gte("created_at", jstDayStartIso()).limit(2000);
  return shadowTodaySums((data ?? []) as ShadowTodayRow[]);
}
/** 直近7日の対象ごとの回数（error の無い行だけ・SHADOW_STARVED_SLOT の時だけ読む・7日で数百行＝軽い）。
 *  2026-12-24 W1（1,000行切れの関所・KB 4dfe36db）: .limit(5000) は PostgREST の max-rows で 1,000行に静かに切れる＝頁で読む（.order("id").range・5,000行まで） */
async function recentRunCounts(): Promise<Map<string, number>> {
  const since = new Date(Date.now() - 7 * 86400e3).toISOString();
  const { data } = await readRowsUpTo<{ switch_name: string }>((a, b) => supabase.from("shadow_brain_runs").select("switch_name").gte("created_at", since).is("error", null).order("id").range(a, b), 5000, true);
  const m = new Map<string, number>();
  for (const r of data) m.set(r.switch_name, (m.get(r.switch_name) ?? 0) + 1);
  return m;
}

/** その会話で、時刻の窓の中の LLM の費用（Claude の影の分・llm_usage_logs は影でも書く）。DeepSeek の影は ds.usd を使う */
async function usdBetween(conversationId: string, fromIso: string, toIso: string): Promise<number> {
  const { data } = await supabase.from("llm_usage_logs").select("model, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens, created_at, action")
    .eq("conversation_id", conversationId).gte("created_at", fromIso).lte("created_at", toIso).limit(200);
  return ((data ?? []) as Array<Record<string, unknown>>).reduce((a, r) => a + claudeUsageUsd(r as never) + altUsageUsd(r as never), 0);
}

/** 会話の通（古い→新しい・本文だけ）。申込の書類・個人の値の通があるかを見る用 */
async function conversationTexts(conversationId: string): Promise<Array<{ text: string | null }>> {
  const { data, error } = await supabase.from("messages").select("text, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(3000);
  if (error) throw new Error(`messages を読めない: ${error.message}`);
  return ((data ?? []) as Array<{ text: string | null }>).map((m) => ({ text: m.text }));
}

async function runBrainShadow(o: { conversationId: string; convStatus: string | null; offMeta: unknown; args: AnalyzeArgs }): Promise<void> {
  const t0 = Date.now();
  const { data: tg } = await supabase.from("shadow_targets").select("switch_name, stage, priority, max_per_day, target_mark");
  const targets = (tg ?? []) as ShadowTarget[];
  if (!targets.length) return;
  const st = await todayState();
  if (shadowBudgetStop(st.usd)) { console.log(JSON.stringify({ tag: "brain-shadow:skip", why: "daily_cap", usd: st.usd })); return; }
  const base = await loadSwitchStageCtx(o.conversationId);
  // 段階で読むスイッチだけ（本番で既に on の直しは影にしない＝比べにならない）
  const stagedOff = (name: string) => !runWithSwitchStage(base, () => stagedOn(name));
  // 2026-12-09 作業員D（BRAIN_SHADOW_MULTI_PREFLIGHT）: on の時は回してよい候補を全部 on にして下見し、印の出た候補から選ぶ（決まりは brain-shadow.ts）
  const multi = runWithSwitchStage(base, () => brainShadowMultiPreflightOn());
  const candidates = multi ? shadowCandidates(targets, st.count, stagedOff) : [];
  let target: ShadowTarget | null = multi ? (candidates[0] ?? null) : pickShadowTarget(targets, st.count, stagedOff);
  if (!target) return;
  const provider: ShadowProvider = runWithSwitchStage(base, () => brainShadowProviderDeepseekOn()) ? "deepseek" : "claude";
  const ds = provider === "deepseek";
  const prodOff = o.offMeta as ShadowMetaLite & { analyzed_msg_ts?: string | null };
  const withStage = (stage: "all" | "off", swName?: string) => { const sw = swName ?? (target as ShadowTarget).switch_name; return [...base.overrides.filter((r) => r.switch_name !== sw), { switch_name: sw, stage, reason: "brain-shadow" }]; };
  const ctxOf = (shadow: BrainShadowCtx, stage: "all" | "off" = "all", swName?: string): SwitchStageCtx => ({ ...base, overrides: withStage(stage, swName), shadow } as SwitchStageCtx);
  const multiTarget = multi && ds && runWithSwitchStage(base, () => brainShadowMultiTargetOn());
  const flipGuard = ds && runWithSwitchStage(base, () => brainShadowFlipGuardOn());
  // 2027-01-01 W1（#2185・既定 off）: DeepSeek の影（multi の時だけ）で、段上げの候補の1本を本番と同じ OpenAI の対に回す（行は finally で一緒に書く）
  const oaOn = !!multi && ds && runWithSwitchStage(base, () => brainShadowOpenaiStageUpOn());
  /** 段上げの候補か: 本番の表（rollout_overrides）のその名の段が一部 on（yuma・pct:N＝自動の on の pct:10 も入る） */
  const isStageUp = (name: string) => shadowStageUpStage(parseStage(base.overrides.find((r) => r.switch_name === name)?.stage));
  let oaP: Promise<Record<string, unknown>> | null = null;
  let oaWhy: string | null = null;
  // 2つ目以降の対象（on だけ別に回す）。行は finally で1行ずつ書く
  let extras: ShadowTarget[] = [];
  const extraRows: Array<Record<string, unknown>> = [];
  // 下見の入れ物（multi の時は候補を全部 on・②は選んだ1つだけ on＝ほかの候補は今のまま）
  const candNames = new Set(candidates.map((c) => c.switch_name));
  const preCtxOf = (shadow: BrainShadowCtx): SwitchStageCtx => (multi
    ? ({ ...base, overrides: [...base.overrides.filter((r) => !candNames.has(r.switch_name)), ...candidates.map((c) => ({ switch_name: c.switch_name, stage: "all", reason: "brain-shadow-multi" }))], shadow } as SwitchStageCtx)
    : ctxOf(shadow));
  const { analyzeConversation } = await import("@/app/lib/brain-core");
  const [conv, urgent, status, pcId, source, opts] = o.args;
  // 並列の2本目・温めは外す（影で余計な呼び出しを作らない）
  const shadowOpts = { ...(opts ?? {}), cacheWarm: null, parallelSecond: undefined } as Parameters<typeof analyzeConversation>[5];
  const startedIso = new Date().toISOString();
  const row: Record<string, unknown> = { conversation_id: o.conversationId, analyzed_msg_ts: prodOff?.analyzed_msg_ts ?? null, switch_name: multi ? SHADOW_NO_MARK_NAME : target.switch_name, provider };
  const setOff = (m: ShadowMetaLite) => {
    row.off_action = String(m?.action ?? "") || null; row.off_reply_mode = String(m?.reply_mode ?? "") || null;
    row.off_check_pattern = String((m as { check_pattern?: unknown })?.check_pattern ?? "") || null;
  };
  if (!ds) setOff(prodOff);
  const limitMs = ds ? TOTAL_TIMEOUT_DS_MS : TOTAL_TIMEOUT_MS;
  const deadline = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), Math.max(1000, limitMs - (Date.now() - t0))))]);
  const notes: BrainShadowCtx[] = [];
  let names: string[] = [];
  let applyDocsMasked = false; // SHADOW_MASK_APPLY_DOCS で門を通した番（行に印を付ける）
  const shadowOf = (preflight: boolean): BrainShadowCtx => { const c: BrainShadowCtx = { readOnly: true, preflight, provider: ds ? "deepseek" : null, names }; notes.push(c); return c; };
  // 2027-01-01 作業員W1（台帳 #2185・BRAIN_SHADOW_OPENAI_STAGE_UP 既定 off）: 段上げの候補の1本を、off と on の両方とも本番と同じ振り分け（OpenAI）で作る（決まりは brain-shadow.ts）。
  //   入れ物は provider "openai"（包みの DeepSeek の影の道を通らない・名前の伏せも当てない＝本番のブレインがもう OpenAI に送っている材料と同じ）・readOnly（DB に書かない）。
  //   Claude に出ようとした呼び出しは記録の出口（llm-usage-recorder）が送らずに止め、残りは包み（llm-alt-provider）が送らない＝この対は「見送り:」の行（Claude は呼ばない）。
  //   額は記録の出口が数えた note.usd（名札 ":bshadow"）。記録が1回も届かない・額が 0 の対は数えられない恐れ＝この入れ物の間 OpenAI の対を止める（DeepSeek の ds_not_routed と同じ形）
  const runOaPair = async (t: ShadowTarget, marksOfRow: string[]): Promise<Record<string, unknown>> => {
    const t1 = Date.now();
    const note: BrainShadowOaNote = { usd: 0, calls: 0, claudeSkip: null };
    const r: Record<string, unknown> = { conversation_id: o.conversationId, analyzed_msg_ts: prodOff?.analyzed_msg_ts ?? null, switch_name: t.switch_name, provider: "openai", marked: true, on_marks: marksOfRow };
    try {
      if (!altProviderInstalledAnywhere()) { r.error = shadowOpenaiSkipError("包みが無い（本番の振り分けが Claude）"); return r; }
      const runOa = (stage: "all" | "off") => deadline(runWithSwitchStage(ctxOf({ readOnly: true, preflight: false, provider: "openai", oa: note }, stage, t.switch_name), () => analyzeConversation(conv, urgent, status, pcId, source, shadowOpts))) as Promise<ShadowMetaLite>;
      const [onR, offR] = await Promise.allSettled([runOa("all"), runOa("off")]);
      // 読み切りの形の使用量は、包みが答えの写しを読んでから書く（llm-alt-provider の clone().json().then）＝少し待ってから数と額を読む（影の裏の待ちだけ・本番は待たない）
      await new Promise((res) => setTimeout(res, OA_USAGE_SETTLE_MS));
      // ブレインが止めた呼び出しの失敗を握って既定の答えを返すことがある＝見送りが決まった対は答えを見ない
      if (note.claudeSkip) { r.error = shadowOpenaiSkipError(note.claudeSkip); return r; }
      const bad = [onR, offR].find((x): x is PromiseRejectedResult => x.status === "rejected");
      if (bad) { r.error = (bad.reason instanceof Error ? bad.reason.message : String(bad.reason)).slice(0, 200); return r; }
      if (!note.calls || !(note.usd > 0)) {
        oaHaltedWhy = note.calls ? "OpenAI の対の額が 0（値段の表に無いモデルの恐れ）" : "OpenAI の対で使用量の記録が1回も届かなかった（額を数えられない恐れ）";
        r.error = note.calls ? "oa_unpriced" : "oa_no_usage";
        console.warn(JSON.stringify({ tag: "brain-shadow:oa-halted", conv: o.conversationId.slice(0, 8), why: oaHaltedWhy }));
        return r;
      }
      const on = (onR as PromiseFulfilledResult<ShadowMetaLite>).value, off = (offR as PromiseFulfilledResult<ShadowMetaLite>).value;
      r.off_action = String(off?.action ?? "") || null; r.off_reply_mode = String(off?.reply_mode ?? "") || null;
      r.off_check_pattern = String((off as { check_pattern?: unknown })?.check_pattern ?? "") || null;
      r.on_action = String(on?.action ?? "") || null; r.on_reply_mode = String(on?.reply_mode ?? "") || null;
      r.on_check_pattern = String((on as { check_pattern?: unknown })?.check_pattern ?? "") || null;
      r.differs = shadowDiffersOf(actionCodeOf(off), actionCodeOf(on), false);
      r.on_marks = shadowOutMarksOf(marksOfRow, on as never, off as never);
    } catch (e) {
      r.error = note.claudeSkip ? shadowOpenaiSkipError(note.claudeSkip) : (e instanceof Error ? e.message : String(e)).slice(0, 200);
    } finally {
      r.usd = Math.round(note.usd * 1e5) / 1e5; r.ms = Date.now() - t1;
    }
    return r;
  };
  try {
    if (ds) {
      // DeepSeek の影を回してよいか（包み・鍵・止めた後・会話の書類）
      if (dsHaltedWhy) { row.error = `ds_halted: ${dsHaltedWhy}`.slice(0, 200); return; }
      if (!altProviderInstalledAnywhere()) { row.error = "ds_no_wrapper"; return; }
      if (!shadowDeepseekTarget(process.env)) { row.error = "ds_no_key"; return; }
      const why = shadowConversationStopWhy(await conversationTexts(o.conversationId));
      // 当事者の名前（表示名・呼び名）を出口の伏せに渡す（brain-core の伏せと二重の鍵）
      const { data: cv } = await supabase.from("conversations").select("customer_name, call_name").eq("id", o.conversationId).maybeSingle();
      // SHADOW_MASK_APPLY_DOCS（既定 off）: on の時は申込の書類の通があっても止めず、出口（llm-alt-provider の影の道・shadowDsMaskBody）で伏せてから回す。伏せきれない番は出口が送らずに止める（Claude に戻さない）
      const docGate = shadowApplyDocsGate(why, runWithSwitchStage(base, () => shadowMaskApplyDocsOn()));
      applyDocsMasked = docGate.masked;
      if (docGate.skip) { row.error = `ds_skip: ${docGate.skip}`.slice(0, 200); row.switch_name = shadowSkipRowName(String(row.switch_name), { multi: !!multi, on: runWithSwitchStage(base, () => shadowDsSkipLabelOn()) }); return; }
      // 2026-12-06 統括役の決め: 当事者の名前は前後の字に関係なく伏せる。駅名・この会話の物件名と完全に同じ名前だけ外す。伏せきれない（2字に満たない）時は回さない
      const [{ data: sp }, { data: pp }] = await Promise.all([
        supabase.from("sent_properties").select("property_name").eq("conversation_id", o.conversationId).limit(500),
        supabase.from("property_pickups").select("property_name").eq("conversation_id", o.conversationId).limit(500),
      ]);
      const propNames = new Set([...(sp ?? []), ...(pp ?? [])].map((r) => String((r as { property_name?: string | null }).property_name ?? "").trim()).filter(Boolean));
      const pn = shadowPartyNames([cv?.customer_name, cv?.call_name], (n) => isKnownStation(n) || propNames.has(n));
      if (pn.stop) { row.error = `ds_skip: ${pn.stop}`; row.switch_name = shadowSkipRowName(String(row.switch_name), { multi: !!multi, on: runWithSwitchStage(base, () => shadowDsSkipLabelOn()) }); return; }
      names = pn.mask;
    }
    // ① 下見: on にしてブレインを呼ぶ前の材料の印だけ取る
    let marks: string[] = [];
    const pre = shadowOf(true);
    try {
      await deadline(runWithSwitchStage(preCtxOf(pre), () => analyzeConversation(conv, urgent, status, pcId, source, shadowOpts)));
    } catch (e) {
      if (e instanceof BrainShadowPreflightStop) marks = e.marks; else if (!pre.marks) throw e;
    }
    // 途中で止めの例外が握られた時も、入れ物に残った印を読む。印の所まで来なかった（marks 無し）＝下見で分からない＝回さない
    if (!marks.length && pre.marks) marks = pre.marks;
    if (!pre.marks) { row.error = pre.ds?.stops.length ? `pii_stop: ${pre.ds.stops[0]}`.slice(0, 200) : "preflight_not_reached"; return; }
    // 当てる印（SHADOW_MARKS_FROM_OFF の時は本番の off の印も・on_marks には off:<印> で残す）
    const hitMarks = runWithSwitchStage(base, () => shadowMarksFromOffOn()) ? shadowMatchMarks(marks, prodOff) : marks;
    const rowMarks = shadowRowMarksOf(marks, hitMarks);
    row.on_marks = rowMarks;
    if (multi) {
      // 2027-01-01 W1（#2185・既定 off）: 段上げの候補で印の出た1本は本番と同じ OpenAI の対へ（別の行・別の上限 $2）＝その1本は DeepSeek に重ねない。
      //   止めた後・上限の時は今まで通り DeepSeek の候補に残す。off の時は dsCands が candidates そのもの＝下の選び方は1字も変わらない
      const oaSplit = shadowSplitOpenai(candidates, hitMarks, { on: oaOn, isStageUp, halted: oaHaltedWhy, budgetStop: oaOn && shadowOpenaiBudgetStop(st) });
      const dsCands = oaSplit.ds;
      oaWhy = oaSplit.why;
      if (oaSplit.oa) {
        oaP = runOaPair(oaSplit.oa, rowMarks);
        // 1本目の行にも印（ほかに印の出た候補が無く SHADOW_NO_MARK_NAME の行のままになっても「印はあったが OpenAI の対に回した」と読める）
        row.on_marks = [...rowMarks, `${SHADOW_OA_PAIR_PREFIX}${oaSplit.oa.switch_name}`];
      }
      // 印の出た候補が無い番は SHADOW_NO_MARK_NAME の行のまま（どの対象の1日の上限も使わない・下見の費用だけ残す）
      const picked = pickShadowTargetByMarks(dsCands, hitMarks);
      if (!picked) { row.marked = false; return; }
      target = picked; row.switch_name = picked.switch_name; row.marked = true;
      if (multiTarget) {
        extras = pickShadowTargetsByMarks(dsCands, hitMarks, flipGuard ? SHADOW_FLIP_PER_TURN_MAX : SHADOW_PER_TURN_MAX).filter((t) => t.switch_name !== picked.switch_name);
        if (runWithSwitchStage(base, () => shadowStarvedSlotOn())) { const sv = pickStarvedExtra(dsCands, hitMarks, [picked, ...extras], await recentRunCounts()); if (sv) extras = [...extras, sv]; }
        // 1日の上限: 今日の額＋下見＋（off と on の2本＋足す on）を下見の額で見積もって、超えるなら足さない
        const preUsd = pre.ds?.usd ?? 0;
        while (extras.length && shadowBudgetStop(st.usd + preUsd * shadowRunsPerTurn(extras.length, flipGuard))) extras = extras.slice(0, -1);
      }
    } else row.marked = target.target_mark ? hitMarks.includes(target.target_mark) : hitMarks.length > 0;
    if (!row.marked) return;
    // ② 材料が変わる番だけブレインまで（書き込みは送らない）
    const run = (shadow: BrainShadowCtx, stage: "all" | "off", swName?: string) => deadline(runWithSwitchStage(ctxOf(shadow, stage, swName), () => analyzeConversation(conv, urgent, status, pcId, source, shadowOpts))) as Promise<ShadowMetaLite>;
    let onMeta: ShadowMetaLite, offMeta: ShadowMetaLite;
    // 揺れの守り（flipGuard）: 2回目の off・on（無い時は null）
    let onMeta2: ShadowMetaLite | null = null, offMeta2: ShadowMetaLite | null = null;
    const runTwice = (c: BrainShadowCtx | null, sw: string) => (c ? run(c, "all", sw).then((m) => m as ShadowMetaLite | null, () => null) : Promise.resolve(null));
    if (ds) {
      const onC = shadowOf(false), offC = shadowOf(false);
      // 足す対象の on は notes に入れない（費用はその対象の行に付ける）
      const onC2 = flipGuard ? shadowOf(false) : null, offC2 = flipGuard ? shadowOf(false) : null;
      const exC = extras.map((): BrainShadowCtx => ({ readOnly: true, preflight: false, provider: "deepseek", names }));
      const exC2 = extras.map((): BrainShadowCtx | null => (flipGuard ? { readOnly: true, preflight: false, provider: "deepseek", names } : null));
      const exP = extras.map((t, i) => run(exC[i], "all", t.switch_name).then((m) => ({ m, e: null as string | null }), (e: unknown) => ({ m: null as ShadowMetaLite | null, e: (e instanceof Error ? e.message : String(e)).slice(0, 200) })));
      const exP2 = extras.map((t, i) => runTwice(exC2[i], t.switch_name));
      const exDone = Promise.all(exP), exDone2 = Promise.all(exP2);
      // 2回目は失敗しても1回目で比べる（割れない扱い）。off の2回目は "off" の入れ物で回す
      const off2P = offC2 ? run(offC2, "off").then((m) => m as ShadowMetaLite | null, () => null) : Promise.resolve(null);
      [onMeta, offMeta, onMeta2, offMeta2] = await Promise.all([run(onC, "all"), run(offC, "off"), runTwice(onC2, (target as ShadowTarget).switch_name), off2P]);
      const exRes = await exDone, exRes2 = await exDone2;
      // 2回目の呼び出しで伏せ・失敗・回らなかった物は2回目を捨てる（1回目だけで比べる）
      const okSecond = (c: BrainShadowCtx | null) => !!c && !(c.ds?.stops.length) && !(c.ds?.errors.length) && !!(c.ds?.routed ?? 0);
      if (!okSecond(onC2)) onMeta2 = null;
      if (!okSecond(offC2)) offMeta2 = null;
      extras.forEach((_, i) => { if (!okSecond(exC2[i])) exRes2[i] = null; });
      extras.forEach((t, i) => {
        const c = exC[i], r = exRes[i];
        const er: Record<string, unknown> = { conversation_id: o.conversationId, analyzed_msg_ts: prodOff?.analyzed_msg_ts ?? null, switch_name: t.switch_name, provider, marked: true, on_marks: rowMarks, usd: Math.round(((c.ds?.usd ?? 0) + (exC2[i]?.ds?.usd ?? 0)) * 1e5) / 1e5 }; // 2回目の on の額も足す（揺れの守り）
        const bad = [...(c.ds?.stops ?? []).map((s) => `pii_stop: ${s}`), ...(c.ds?.errors ?? []).map((s) => `ds_error: ${s}`)];
        if (r.e) er.error = r.e; else if (bad.length) er.error = bad[0].slice(0, 200); else if (!(c.ds?.routed ?? 0)) er.error = "ds_not_routed";
        else {
          er.on_action = String(r.m?.action ?? "") || null; er.on_reply_mode = String(r.m?.reply_mode ?? "") || null;
          er.on_check_pattern = String((r.m as { check_pattern?: unknown })?.check_pattern ?? "") || null;
          er.__onMeta = r.m; er.__onMeta2 = exRes2[i];
        }
        extraRows.push(er);
      });
      // 伏せきれず止めた・DeepSeek が失敗した呼び出しがあれば、その番は比べない（ブレインが失敗を握って既定の答えを返すことがある）
      const bad = [onC, offC].flatMap((c) => [...(c.ds?.stops ?? []).map((s) => `pii_stop: ${s}`), ...(c.ds?.errors ?? []).map((s) => `ds_error: ${s}`)]);
      if (bad.length) { row.error = bad[0].slice(0, 200); return; }
      if (!(onC.ds?.routed ?? 0) || !(offC.ds?.routed ?? 0)) {
        dsHaltedWhy = "DeepSeek に1回も回らなかった（包みを通らず Claude に行った恐れ）";
        row.error = "ds_not_routed"; console.warn(JSON.stringify({ tag: "brain-shadow:ds-halted", conv: o.conversationId.slice(0, 8), why: dsHaltedWhy }));
        return;
      }
      setOff(offMeta);
    } else {
      onMeta = await run(shadowOf(false), "all");
      offMeta = prodOff;
    }
    row.on_action = String(onMeta?.action ?? "") || null;
    row.on_reply_mode = String(onMeta?.reply_mode ?? "") || null;
    row.on_check_pattern = String((onMeta as { check_pattern?: unknown })?.check_pattern ?? "") || null;
    // 2026-12-16 作業員W1（BRAIN_SHADOW_FLIP_GUARD）: off の2回が割れた番は differs=null（効き・悪化の数から外れる）＋印 flip:off。on の割れは印 flip:on だけ
    const offCode = actionCodeOf(offMeta), off2 = offMeta2 ? actionCodeOf(offMeta2) : null;
    const fl = shadowFlipOf([offCode, off2], [actionCodeOf(onMeta), onMeta2 ? actionCodeOf(onMeta2) : null]);
    row.differs = shadowDiffersOf(offCode, actionCodeOf(onMeta), fl.offSplit);
    // 2026-12-09 作業員D: ②の出口の印と condition_change_type の off／on を on_marks の後ろに足す（DDL なし・読む所は朝の数えだけ）
    row.on_marks = [...shadowOutMarksOf(rowMarks, onMeta as never, offMeta as never), ...fl.marks];
    // 足した対象の行: off は共有（同じ番・同じ off）
    for (const er of extraRows) {
      const m = er.__onMeta as ShadowMetaLite | undefined;
      if (!m) continue;
      er.off_action = row.off_action; er.off_reply_mode = row.off_reply_mode; er.off_check_pattern = row.off_check_pattern;
      const m2 = er.__onMeta2 as ShadowMetaLite | null | undefined;
      const efl = shadowFlipOf([offCode, off2], [actionCodeOf(m), m2 ? actionCodeOf(m2) : null]);
      er.differs = shadowDiffersOf(offCode, actionCodeOf(m), efl.offSplit);
      er.on_marks = [...shadowOutMarksOf(rowMarks, m as never, offMeta as never), ...efl.marks];
    }
  } catch (e) {
    row.error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  } finally {
    row.ms = Date.now() - t0;
    if (ds) row.usd = Math.round(notes.reduce((a, c) => a + (c.ds?.usd ?? 0), 0) * 1e5) / 1e5;
    else { try { row.usd = Math.round((await usdBetween(o.conversationId, startedIso, new Date().toISOString())) * 1e5) / 1e5; } catch { row.usd = 0; } }
    // 1本目が比べられなかった番（off が無い）は足した対象も比べない（off を共有しているため）
    // SHADOW_MASK_APPLY_DOCS で門を通した番: 回せた行は on_marks に印・伏せきれず止めた行は error を ds_mask_stop: に言い直す（off の時は1字も変えない）
    Object.assign(row, shadowApplyDocsRowMark(row, applyDocsMasked));
    const extraOut: Array<Record<string, unknown>> = row.error ? [] : extraRows.map((er) => { const { __onMeta: _m, __onMeta2: _m2, ...rest } = er; void _m; void _m2; return shadowApplyDocsRowMark<Record<string, unknown>>({ ...rest, ms: row.ms }, applyDocsMasked); });
    // 2027-01-01 W1（#2185）: OpenAI の対の行（off を共有しない＝1本目が比べられなかった番でも書く・伏せの印は付けない＝DeepSeek の伏せを通っていない）
    let oaRow: Record<string, unknown> | null = null;
    if (oaP) { try { oaRow = await oaP; } catch { oaRow = null; } }
    const { error } = await supabase.from("shadow_brain_runs").insert([row, ...extraOut, ...(oaRow ? [oaRow] : [])]);
    if (error) console.warn("[brain-shadow] 記録に失敗:", error.message);
    console.log(JSON.stringify({ tag: "brain-shadow", conv: o.conversationId.slice(0, 8), sw: row.switch_name, multi: multi ? candidates.length : undefined, extra: extraOut.length ? extraOut.map((r) => r.switch_name) : undefined, provider, flip: flipGuard || undefined, marked: row.marked ?? false, differs: row.differs ?? null, usd: row.usd, ms: row.ms, error: row.error ?? null, action_suffix: ds ? BRAIN_SHADOW_ACTION_SUFFIX : null,
      oa: oaRow ? { sw: oaRow.switch_name, differs: oaRow.differs ?? null, usd: oaRow.usd, ms: oaRow.ms, error: oaRow.error ?? null } : (oaWhy ?? undefined) }));
  }
}
