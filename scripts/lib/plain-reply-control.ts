// scripts/lib/plain-reply-control.ts — 当たり前の返信の対照（台帳 #1931 の2つ目・作業員W2 12/27・統括役 12/27 14:4x の OK と条件6つ）
//
// 何のため: 一致の物差し（見張りの same・same_meaning の割合＝朝の 90% の数と同じ数え方）は、材料・決まり・ブレインが効いて一致した番と、
//   誰が書いても一致する「当たり前の返信」の番を同じ1つに数える。同じ番を、同じ OpenAI のモデルに会話だけ渡して（指示は1行・手本も決まりも材料も無し）書かせ、
//   竹内さんの文との一致を同じ判定（line-watch-judge.judgeTurn・LLM を使わない）で数えると、物差しがどの番の出来を見ていないかが数で分かる。
//
// 理解の書面（4点）:
//   ①形＝順に行う手（選ぶ --plan → 回す --run → 数える --score）。回すは番ごとの繰り返し（網 → 伏せ直す → 網 → 呼ぶ → 判定）。
//     分かれ道は番ごとの「送らない」だけ（理由ごとに数え、種類だけ1行で出す）。合流は --score の1か所。
//   ②前提＝入口は frs の OpenAI の回（番の表 run-<晩>*.json・伏せた問題 problems-<晩>*.json・解いた行 solves.jsonl）が朝に行になった後。
//     出口は番ごとの判定と、同じ番の AI（frs の答案）の判定との比べ。例外: こちらの通の後の番・最後の通がお客様でない番・竹内さんの手打ちの文が無い番・
//     申込の書類／個人の値の名残がある番・審査の事情に当たる番は送らない。送り先が OpenAI でなければ1回も呼ばない。上限 $1 を越える前に止める。
//   ③入れ物＝置き場 exam-cache/plain-reply-control（番の表・判定の行・本文の行を別のファイルに）。DB には書かない。
//     本文は手元の本文の行だけ（報告・ログ・コミット文には数と id だけ）。frs の解いた行 SolveRow の text は判定の札（same 等）で本文ではない。
//   ④統括役の言葉: 「呼び先は、frs と同じ OpenAI の係」「渡すのは伏せた後の文だけ（maskExamText・名前は YUMA）。申込の書類の手前で切り、個人の情報は入れない」
//     「本番の網を通す（審査の事情に当たる番は送らない・数と種類だけ1行で出す）。DeepSeek には渡さない」「setupLlmTest で回し…上限は $1」
//     「今日の昼は、LLM を使わずに作り物の文で、道具と試験（変異も）まで作る」＝この台本の純関数はここ・LLM を呼ぶのは scripts/plain-reply-control.ts の --run だけ。
import { basename, join } from "node:path";
import { maskExamText } from "../../app/lib/text-mask-names";
import { cutBeforeApplicationMaterial } from "../../app/lib/test-pii-guard";
import { screeningSensitiveSignal } from "../../app/lib/screening-sensitive";
import { stripScreeningStaticTexts } from "../../app/lib/screening-static-texts";
import { OPENAI_DEFAULT_MODEL, readAltConfig, readAltRoutes, shouldRouteAlt, targetConfigFor, type EnvLike } from "../../app/lib/llm-alt-provider";
import { altPriceOf, altUsageUsd } from "../../app/lib/llm-price";
import { rowProviderOf, solveBlockedItemsOf, solveRowMatMissed, type SolveGold, type SolveRow } from "./full-record-solve";
import { solveStaffTextsOf, solveTextOf, type SolveRun, type SolveText } from "./full-record-solve-night";
import { mcnemarExact } from "./judge-calibration";
import { wilson } from "./prod-yardstick";

export const PLAIN_REPLY_VERSION = "prc-v1";
/** 包みの名札（LLM_ALT_ROUTES=exam_plain_reply=openai で OpenAI に回す・light の係の版） */
export const PLAIN_REPLY_ACTION = "exam_plain_reply";
/** 指示は1行だけ（手本・決まり・材料は渡さない＝「当たり前の返信」） */
export const PLAIN_REPLY_SYSTEM = "あなたは賃貸仲介の会社の LINE 担当です。会話を読み、最後のお客様のメッセージへの返信の本文だけを書いてください。";
/** 費用の上限（統括役の条件 3）。--max-usd・EXAM_MAX_USD はこれより下げるだけ（上げられない） */
export const PLAIN_REPLY_MAX_USD = 1;
/** 1回の答えの上限（考える分も入る） */
export const PLAIN_REPLY_MAX_TOKENS = 1500;
/** 1晩の番の既定の数（frs の OpenAI の回の返信の番はおよそ 50） */
export const PLAIN_REPLY_PICKS_DEFAULT = 80;
const HEAD_AT = "【LINE の会話（古い順）】";

export const PLAIN_DIR = (root: string) => join(root, "plain-reply-control");
export const plainPlanFileOf = (root: string, night: string) => join(PLAIN_DIR(root), `plan-${night}.json`);
export const plainResultsFileOf = (root: string, night: string) => join(PLAIN_DIR(root), `results-${night}.jsonl`);
/** 当たり前の返信の本文（手元だけ・報告に出さない） */
export const plainTextsFileOf = (root: string, night: string) => join(PLAIN_DIR(root), `texts-${night}.jsonl`);
export const plainSummaryFileOf = (root: string, night: string) => join(PLAIN_DIR(root), `summary-${night}.json`);

// ─── 1. 番を選ぶ（frs の OpenAI の回・LLM 0・DB 0）────────────────────────────────
export type PlainCandidate = {
  key: string; id: string; label: string; problemsFile: string; scene: string | null;
  /** frs の解いた行の材料の欠け（0／null＝欠けなし＝AI と比べる番・1 以上＝参考だけ） */
  matMiss: number | null;
  /** 同じ番の AI（frs の答案）の文の判定 */
  ai: SolveText;
  gold: SolveGold;
};
export type PlainCandSkip = "otherRun" | "dupKey" | "notReply" | "noRow" | "err" | "textBlocked" | "noText";
export const PLAIN_CAND_SKIP_JA: Record<PlainCandSkip, string> = {
  otherRun: "OpenAI の回でない・別の晩の表", dupKey: "同じ鍵が前の表にもある", notReply: "竹内さんが返信した番でない（AIX の番）", noRow: "解いた行が無い",
  err: "解いた行に誤り", textBlocked: "文の物差しが止めた名札で外れる", noText: "AI の文の判定が無い",
};
const SOLVE_TEXTS: ReadonlyArray<SolveText> = ["same", "same_meaning", "partial", "different", "no_draft"];
export const asSolveText = (v: unknown): SolveText | null => (SOLVE_TEXTS as ReadonlyArray<unknown>).includes(v) ? (v as SolveText) : null;
const zeroSkips = (): Record<PlainCandSkip, number> => ({ otherRun: 0, dupKey: 0, notReply: 0, noRow: 0, err: 0, textBlocked: 0, noText: 0 });

/** 候補（返信の番・同じ晩の OpenAI の解いた行で文の判定がある番）。行は同じ鍵が2つあれば後ろ（新しい方） */
export function plainCandidatesOf(runs: ReadonlyArray<SolveRun>, rows: ReadonlyArray<SolveRow>, night: string): { cands: PlainCandidate[]; skipped: Record<PlainCandSkip, number> } {
  const skipped = zeroSkips();
  const byKey = new Map<string, SolveRow>();
  for (const r of rows) if (r.night === night && rowProviderOf(r) === "openai") byKey.set(r.key, r);
  const cands: PlainCandidate[] = [];
  const seen = new Set<string>();
  for (const run of runs) {
    if (run.night !== night || rowProviderOf(run) !== "openai") { skipped.otherRun += run.items.length; continue; }
    for (const it of run.items) {
      if (seen.has(it.key)) { skipped.dupKey++; continue; }
      seen.add(it.key);
      if (it.gold.route !== "reply" || !it.draft) { skipped.notReply++; continue; }
      const r = byKey.get(it.key);
      if (!r) { skipped.noRow++; continue; }
      if (r.err) { skipped.err++; continue; }
      if (solveBlockedItemsOf(r.blocked).has("text")) { skipped.textBlocked++; continue; }
      const ai = asSolveText(r.text);
      if (!ai) { skipped.noText++; continue; }
      const mm = Number(r.matMiss);
      cands.push({ key: it.key, id: it.id, label: run.label, problemsFile: basename(run.problemsFile), scene: r.scene ?? it.scene ?? null, matMiss: r.matMiss == null || !Number.isFinite(mm) ? null : mm, ai, gold: it.gold });
    }
  }
  return { cands, skipped };
}

/** n 番まで。材料の欠けなし（AI と比べる番）を先に・その中は鍵の順（選び直しで同じ番＝同じ番を2回払わない） */
export function plainPickOf(cands: ReadonlyArray<PlainCandidate>, n: number): PlainCandidate[] {
  const k = Number.isInteger(n) && n > 0 ? n : PLAIN_REPLY_PICKS_DEFAULT;
  return [...cands].sort((a, b) => Number(solveRowMatMissed(a)) - Number(solveRowMatMissed(b)) || a.key.localeCompare(b.key)).slice(0, k);
}

// ─── 2. 渡す文（網・伏せ直し）────────────────────────────────────────────────
export type PlainCtxMsg = { s: string; t: string; aix?: boolean };
export type PlainProblem = { id: string; afterOurs?: boolean | null; context?: PlainCtxMsg[] | null; staffText?: string | null };
export type PlainSkipWhy = "empty" | "after_ours" | "no_customer_last" | "no_staff_text" | "application" | "screening";
export const PLAIN_SKIP_JA: Record<PlainSkipWhy, string> = {
  empty: "会話が空", after_ours: "こちらの通の後の番", no_customer_last: "最後の通がお客様でない", no_staff_text: "竹内さんの手打ちの文が無い",
  application: "申込の書類・個人の値の名残", screening: "審査の事情",
};
export type PlainPrompt = { ok: true; system: string; user: string; chars: number } | { ok: false; why: PlainSkipWhy; kind: string | null };

/** 会話の文（古い順・お客様と担当の札だけ・時刻・AIX の印・場面の名は渡さない） */
export function plainUserTextOf(msgs: ReadonlyArray<{ s: string; t: string }>): string {
  return [HEAD_AT, ...msgs.map((m) => `〈${m.s === "customer" ? "お客様" : "担当"}〉\n${m.t}`)].join("\n\n");
}

/**
 * 送る文を作る。順は ①形（空・こちらの通の後・最後の通がお客様・竹内さんの手打ちの文）②申込の書類・個人の値の名残（伏せる前の1通ずつ）
 *   ③伏せ直す（maskExamText・名前は YUMA）④伏せた後にもう一度②　⑤本番の網（審査の事情・決まりの文を外してから＝llm-alt-provider と同じ当て方・伏せる前の文にも当てる）。
 *   どれかに当たれば送らない（理由と種類だけ返す・語と本文は返さない）。
 */
export function plainPromptOf(p: PlainProblem): PlainPrompt {
  const ctx = Array.isArray(p.context) ? p.context.filter((m) => m && typeof m.t === "string") : [];
  if (!ctx.length) return { ok: false, why: "empty", kind: null };
  if (p.afterOurs) return { ok: false, why: "after_ours", kind: null };
  if (ctx[ctx.length - 1].s !== "customer") return { ok: false, why: "no_customer_last", kind: null };
  if (!solveStaffTextsOf(p.staffText).length) return { ok: false, why: "no_staff_text", kind: null };
  const raw = cutBeforeApplicationMaterial(ctx.map((m) => ({ text: m.t })));
  if (raw.cutAt !== null) return { ok: false, why: "application", kind: raw.reason };
  const msgs = ctx.map((m) => ({ s: m.s === "customer" ? "customer" : "staff", t: maskExamText(m.t, null) }));
  const masked = cutBeforeApplicationMaterial(msgs.map((m) => ({ text: m.t })));
  if (masked.cutAt !== null) return { ok: false, why: "application", kind: masked.reason };
  const user = plainUserTextOf(msgs);
  const sens = screeningSensitiveSignal(stripScreeningStaticTexts(user)) ?? screeningSensitiveSignal(stripScreeningStaticTexts(ctx.map((m) => m.t).join("\n")));
  if (sens) return { ok: false, why: "screening", kind: sens.category };
  return { ok: true, system: PLAIN_REPLY_SYSTEM, user, chars: PLAIN_REPLY_SYSTEM.length + user.length };
}

/** 送らなかった番の1行（数と種類だけ・語と本文は出さない） */
export function plainSkipLine(why: Partial<Record<PlainSkipWhy, number>>, kinds: Record<string, number>): string {
  const total = Object.values(why).reduce((a: number, x) => a + (x ?? 0), 0);
  if (!total) return "送らない番 0（網・申込の書類・形のどれにも当たらない）";
  const kindPart = (w: PlainSkipWhy) => {
    const ks = Object.entries(kinds).filter(([k]) => k.startsWith(`${w}:`)).map(([k, n]) => `${k.slice(w.length + 1)} ${n}`);
    return ks.length ? `（種類 ${ks.join("・")}）` : "";
  };
  const parts = (Object.keys(PLAIN_SKIP_JA) as PlainSkipWhy[]).filter((w) => (why[w] ?? 0) > 0).map((w) => `${PLAIN_SKIP_JA[w]} ${why[w]}${w === "screening" || w === "application" ? kindPart(w) : ""}`);
  return `送らない番 ${total}: ${parts.join("・")}`;
}
/** 数えに1つ足す（種類は 理由:種類 の札で数える） */
export function plainSkipCount(acc: { why: Partial<Record<PlainSkipWhy, number>>; kinds: Record<string, number> }, r: { why: PlainSkipWhy; kind: string | null }): void {
  acc.why[r.why] = (acc.why[r.why] ?? 0) + 1;
  if (r.kind && (r.why === "screening" || r.why === "application")) acc.kinds[`${r.why}:${r.kind}`] = (acc.kinds[`${r.why}:${r.kind}`] ?? 0) + 1;
}

// ─── 3. 送り先の守り（呼ぶ前に1回・DeepSeek にも Claude にも行かない形でなければ1回も呼ばない）────────
/** frs の書き手のモデル（EXAM_WRITER_PROVIDER=openai の時の examWriterTarget と同じ決め方） */
export const frsWriterModelOf = (env: EnvLike): string => (env.EXAM_WRITER_MODEL ?? "").trim() || OPENAI_DEFAULT_MODEL;
export type PlainRoute = { ok: boolean; why: string[]; model: string | null };
/** 2026-12-30 作業員W2（#2081 (d) の読み直しの道具 scripts/grasp-reread.ts も同じ守りを使う）: 名札を渡せる（既定は当たり前の返信の名札＝今までと同じ） */
export function plainRouteCheck(env: EnvLike, action: string = PLAIN_REPLY_ACTION): PlainRoute {
  const why: string[] = [];
  const v = (k: string) => String(env[k] ?? "").trim();
  if (v("LLM_TEST_MODE") !== "deepseek-all") why.push(`LLM_TEST_MODE が deepseek-all でない（${v("LLM_TEST_MODE") || "空"}・setupLlmTest の試行錯誤の形で回す）`);
  if (v("LLM_TEST_FINAL_CLAUDE") && !/^(?:0|false|off|no)$/i.test(v("LLM_TEST_FINAL_CLAUDE"))) why.push("LLM_TEST_FINAL_CLAUDE が付いている（Claude は使わない）");
  if (v("LLM_TEST_ALLOW_CLAUDE")) why.push("LLM_TEST_ALLOW_CLAUDE が付いている（Claude は使わない）");
  const route = readAltRoutes(env).get(action);
  if (!route) why.push(`LLM_ALT_ROUTES に ${action}=openai が無い（無いと DeepSeek に回る）`);
  else if (route.provider !== "openai") why.push(`振り分けの相手が OpenAI でない（${route.provider}）`);
  const cfg = readAltConfig(env);
  const target = cfg ? targetConfigFor(cfg, action) : null;
  if (!cfg || !shouldRouteAlt(cfg, action)) why.push("別クラウドの包みがこの名札を回さない（Claude に行く）");
  else if (!target || target.provider !== "openai") why.push(`この名札の送り先が OpenAI でない（${target?.provider ?? "なし"}）`);
  const model = target && target.provider === "openai" ? target.model : null;
  const want = frsWriterModelOf(env);
  if (model && model !== want) why.push(`モデルが frs の書き手と違う（${model}・frs は ${want}）`);
  if (model && !/^gpt-/.test(model)) why.push(`OpenAI のモデルの名でない（${model}）`);
  if (model && !altPriceOf(model)) why.push(`モデルの値段が表に無い（${model}＝上限を数えられない）`);
  return { ok: why.length === 0, why, model };
}
/** 答えのモデルが守りで決めたモデルと同じ OpenAI か（違えばその場で回を止める） */
export const plainModelOk = (got: unknown, want: string | null): boolean => typeof got === "string" && /^gpt-/.test(got) && !!want && got === want;

// ─── 4. 費用（値段の表 llm-price で数える・上限の前で止める）─────────────────────────
export function plainCapOf(...raws: unknown[]): number {
  let cap = PLAIN_REPLY_MAX_USD;
  for (const r of raws) { const x = Number(r); if (r != null && String(r).trim() !== "" && Number.isFinite(x) && x > 0) cap = Math.min(cap, x); }
  return cap;
}
/** 1回の高めの見込み（入力は字数×1.5 トークン・出力は上限いっぱい） */
export function plainReserveUsd(model: string, chars: number, maxTokens = PLAIN_REPLY_MAX_TOKENS): number {
  return altUsageUsd({ model, input_uncached: Math.ceil(Math.max(0, chars) * 1.5), cache_read: 0, output_tokens: maxTokens });
}
export type PlainUsage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null } | null | undefined;
export function plainUsdOf(model: string, usage: PlainUsage): number {
  return altUsageUsd({ model, input_uncached: Number(usage?.input_tokens ?? 0), cache_read: Number(usage?.cache_read_input_tokens ?? 0), output_tokens: Number(usage?.output_tokens ?? 0) });
}
/** 次の1回を呼ぶと上限を越え得るか（越え得るなら呼ばずに止める） */
export const plainBudgetStop = (spentUsd: number, reserveUsd: number, capUsd: number): boolean => !(spentUsd + reserveUsd <= capUsd);

// ─── 5. 判定（見張りと同じ judgeTurn・LLM 0）─────────────────────────────────────
export function plainVerdictOf(gold: SolveGold, text: string | null | undefined, staffText: string | null | undefined): SolveText | null {
  return solveTextOf(gold, { text: String(text ?? "") }, solveStaffTextsOf(staffText));
}

// ─── 6. 数える（同じ番の AI と比べる）────────────────────────────────────────────
export type PlainResultRow = {
  v: string; key: string; id: string; label: string; night: string; at: string; scene: string | null; matMiss: number | null;
  ai: SolveText | null; plain: SolveText | null; err: string | null; usd: number; model: string | null; chars: number;
};
export type PlainPair = { n: number; both: number; aiOnly: number; plainOnly: number; neither: number; p: number };
export type PlainScene = { scene: string; n: number; plainHit: number; pairN: number; aiHit: number; both: number };
export type PlainScore = {
  rows: number; errs: number; usd: number;
  plain: { n: number; hit: number; partial: number; different: number; lo: number; hi: number };
  pair: PlainPair; pairMiss: PlainPair; scenes: PlainScene[];
};
export const plainHit = (v: SolveText | null | undefined): boolean => v === "same" || v === "same_meaning";
function pairOf(rows: ReadonlyArray<PlainResultRow>): PlainPair {
  let both = 0, aiOnly = 0, plainOnly = 0, neither = 0;
  for (const r of rows) {
    const a = plainHit(r.ai), b = plainHit(r.plain);
    if (a && b) both++; else if (a) aiOnly++; else if (b) plainOnly++; else neither++;
  }
  return { n: rows.length, both, aiOnly, plainOnly, neither, p: mcnemarExact(aiOnly, plainOnly) };
}
/** 鍵が2つある時は後ろの行（続きから回した時の新しい方）。判定の札が崩れた行は数えない */
export function plainScoreOf(rows0: ReadonlyArray<PlainResultRow>): PlainScore {
  const last = new Map<string, PlainResultRow>();
  for (const r of rows0) if (r && typeof r.key === "string") last.set(r.key, r);
  const rows = [...last.values()];
  const measured = rows.filter((r) => !r.err && asSolveText(r.plain) !== null);
  const plain = { n: measured.length, hit: measured.filter((r) => plainHit(r.plain)).length, partial: measured.filter((r) => r.plain === "partial").length, different: measured.filter((r) => r.plain === "different").length, lo: 0, hi: 1 };
  const w = wilson(plain.hit, plain.n);
  plain.lo = w.lo; plain.hi = w.hi;
  const withAi = measured.filter((r) => asSolveText(r.ai) !== null);
  const pair = pairOf(withAi.filter((r) => !solveRowMatMissed(r)));
  const pairMiss = pairOf(withAi.filter((r) => solveRowMatMissed(r)));
  const by = new Map<string, PlainScene>();
  for (const r of measured) {
    const s = r.scene ?? "（場面なし）";
    const c = by.get(s) ?? { scene: s, n: 0, plainHit: 0, pairN: 0, aiHit: 0, both: 0 };
    c.n++; if (plainHit(r.plain)) c.plainHit++;
    if (asSolveText(r.ai) !== null && !solveRowMatMissed(r)) { c.pairN++; if (plainHit(r.ai)) c.aiHit++; if (plainHit(r.ai) && plainHit(r.plain)) c.both++; }
    by.set(s, c);
  }
  const usd = rows.reduce((a, r) => a + (Number.isFinite(r.usd) ? r.usd : 0), 0);
  return { rows: rows.length, errs: rows.filter((r) => !!r.err).length, usd: Math.round(usd * 1e4) / 1e4, plain, pair, pairMiss, scenes: [...by.values()].sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene)) };
}
const pct = (k: number, n: number) => (n > 0 ? `${Math.round((k / n) * 1000) / 10}%` : "—");
const pt = (k: number, n: number) => (n > 0 ? `${Math.round((k / n) * 1000) / 10}点` : "—");
export const PLAIN_FEW = 10;
/** 報告の行（数と場面の名だけ・本文と例の文は出さない） */
export function plainScoreLines(s: PlainScore): string[] {
  const L: string[] = [];
  const P = s.pair, few = P.n < PLAIN_FEW;
  L.push(`当たり前の返信（frs と同じ OpenAI のモデル・会話だけ・指示は1行）: 竹内さんとの一致 ${s.plain.hit}/${s.plain.n}（${pct(s.plain.hit, s.plain.n)}・95% ${pct(Math.round(s.plain.lo * 1000), 1000)}〜${pct(Math.round(s.plain.hi * 1000), 1000)}）・一部だけ同じ ${s.plain.partial}・違う ${s.plain.different}（数え方は見張りの same・same_meaning＝90% の物差しと同じ・一部だけ同じは外れ）`);
  L.push(`同じ番の AI（frs の答案・材料の欠けなし ${P.n}番）: AI ${pct(P.both + P.aiOnly, P.n)} 対 当たり前 ${pct(P.both + P.plainOnly, P.n)}・両方一致 ${P.both}・AI だけ ${P.aiOnly}・当たり前だけ ${P.plainOnly}・両方外れ ${P.neither}（McNemar p=${P.p.toFixed(3)}）${few ? `・${PLAIN_FEW}番未満＝傾きは読まない` : ""}`);
  L.push(`90% の物差しが見ていない物（材料の欠けなしの ${P.n}番・数だけ）:`);
  L.push(`  ① AI の一致 ${P.both + P.aiOnly}番のうち ${P.both}番（${pct(P.both, P.both + P.aiOnly)}）は当たり前の返信でも一致＝この番では材料・決まり・ブレインの効きが一致の数に出ない`);
  L.push(`  ② 当たり前の返信が外れる ${P.aiOnly + P.neither}番に限ると AI の一致は ${pct(P.aiOnly, P.aiOnly + P.neither)}（全体は ${pct(P.both + P.aiOnly, P.n)}）＝全体の数は当たり前の番で上がり、効きの要る番の出来を薄めて見せる`);
  L.push(`  ③ 当たり前が一致して AI が外れた ${P.plainOnly}番は、物差しではただの外れの1つ（材料・決まりで外した疑いの番として別に数えていない）`);
  L.push(`  ④ 一致の数の分け方: 当たり前でも取れる分 ${pt(P.both, P.n)}＋AI の上乗せ ${pt(P.aiOnly, P.n)}＝AI の一致 ${pct(P.both + P.aiOnly, P.n)}・当たり前の一致から AI が落とした分 ${pt(P.plainOnly, P.n)}（差し引きの上乗せ ${pt(P.aiOnly - P.plainOnly, P.n)}）`);
  if (s.pairMiss.n) L.push(`参考（材料の欠けあり ${s.pairMiss.n}番・上の数には入れない）: AI ${pct(s.pairMiss.both + s.pairMiss.aiOnly, s.pairMiss.n)} 対 当たり前 ${pct(s.pairMiss.both + s.pairMiss.plainOnly, s.pairMiss.n)}・両方一致 ${s.pairMiss.both}・AI だけ ${s.pairMiss.aiOnly}・当たり前だけ ${s.pairMiss.plainOnly}・両方外れ ${s.pairMiss.neither}`);
  if (s.scenes.length) L.push(`場面ごと（当たり前の一致/番｜材料の欠けなしで AI の一致/番・両方一致）: ${s.scenes.map((c) => `${c.scene} ${c.plainHit}/${c.n}｜${c.aiHit}/${c.pairN}・${c.both}`).join("・")}`);
  L.push(`呼んだ回 ${s.rows}（誤り ${s.errs}）・$${s.usd.toFixed(4)}（値段の表で数えた額・本当の額は test-llm-usage）`);
  return L;
}
