// 2027-01-01 作業員W2（台帳 #2199・統括役 01/01 7時台の決め「#2199 の印の出所は「ウ」」）: DeepSeek の残高切れの単体テスト（LLM も DB も使わない・残高の口は偽の口・git も呼ばない）
//   ① 係の関所（exam-queue-flow の usesDeepSeekJob・dsStateOf・dsBalanceHoldWhy）② 取りの輪（pickJob の dsBlocked・pickLogLines の「残高切れで待つ前の依頼」）
//   ③ 残高の口（ds-balance-read・10分に1回まで）④ 費用の見張りの線と確認事項の型（cost-record-watch・red-owner-ask）⑤ 流れの点検の行と見張りの数え（deepseek_balance・queueHeadOrderOf の ds）
//   今朝の本番の形（本番の DB の llm_usage_logs・model deepseek・12/31 20:30Z〜）: 200 の行の最後 21:21:54Z → 21:21:55Z から試験の alt_failed（status 0）238行 →
//   係の回り 21:23:05Z（rt-on-1231 は空きメモリ 822MB で待った）→ 21:28:08Z に rt-on-1231 を流した（上限 $4.02・22:00 まで32分すべて失敗・null 27/29）→
//   21:28:35Z に本番の 402（learn_supervisor_pro）→ 費用の見張りの控え 21:43:08Z $0。前の回 rt-main-1231（上限 $2.98）は 19:28:06Z〜21:22:09Z
// 実行: npx tsx scripts/lib/__tests__/ds-balance-gate.test.ts
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  usesDeepSeekJob, dsFreeCmdWhy, dsBalanceGateOn, dsOutWhy, dsLastRowOf, dsStateOf, dsReservedUsd, dsLineUsd, dsBalanceHoldWhy, dsStateLine, blocksQueueWhy, pickJob, pickLogLines,
  DS_FREE_CMDS, DS_OUT_WHY_HEAD, DS_BALANCE_FLOOR_USD, DS_BEHIND_WHY, DS_LINE_MAX, type DsRow, type DsRun, type DsState, type QueueSkip,
} from "../exam-queue-flow";
import { st2ProviderOf } from "../st2-send-gate";
import { readDsBalance, dsBalanceDue, dsBalanceLastOf, fetchDsBalanceOnce, DS_BALANCE_MIN_GAP_MS, DS_BALANCE_URL, DS_BALANCE_LAST_FILE, type DsBalanceFetch } from "../ds-balance-read";
import { balanceLowLineUsd, balanceLowOf, dayDropOf, dsTopupAskOf, costWatchLineOf, BALANCE_LOW_USD_DEFAULT, DS_TOPUP_WATCH, BALANCE_LAG_MIN, type BalanceReading } from "../cost-record-watch";
import { redOwnerAskRowOf, redOwnerAskDecisionOf, writeRedOwnerAsk, redOwnerAskKeyOf, redOwnerAskWatchOk, jstDayOf, type RedOwnerAskDb, type RedOwnerAskRow } from "../red-owner-ask";
import { dsBalanceVerdict, queueHeadOrderVerdict, IMPROVE_FLOW_BOTTLENECKS } from "../improve-flow-bottlenecks";
import { STALL_TYPE_BY_ID } from "../stall-types";
import { queueHeadOrderOf } from "../stall-detectors";
import { DS_GATE_ALLOW, deepseekWithoutCutoff } from "../hazard-audit-core";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 700) : "")); } };
const Z = (s: string) => Date.parse(s);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;

// ── 今朝の本番の形 ──
const T_LAST200 = "2026-12-31T21:21:54.718Z";
const T_PASS = Z("2026-12-31T21:23:05.992Z"); // 係の回り（rt-on-1231: 空きメモリ 822MB（1000 未満））
const T_RTON = Z("2026-12-31T21:28:08.897Z"); // 係が rt-on-1231 を流した
const T_402 = "2026-12-31T21:28:35.628Z"; // 本番の最初の 402
const ROWS: DsRow[] = [
  { at: "2026-12-31T21:20:02.576Z", status: 200 }, { at: "2026-12-31T21:21:10.000Z", status: 200 }, { at: T_LAST200, status: 200 },
  ...Array.from({ length: 238 }, (_, i) => ({ at: iso(Z("2026-12-31T21:21:55.572Z") + i * 6_800), status: 0 })), // 試験の alt_failed（402 の番号が残らない）
  { at: "2026-12-31T21:38:17.964Z", status: 0 }, // no_response
  { at: T_402, status: 402 }, { at: "2026-12-31T21:28:36.100Z", status: 402 }, { at: "2026-12-31T21:58:53.871Z", status: 402 },
];
const rowsUpTo = (ms: number) => ROWS.filter((r) => Z(r.at) <= ms);
// 費用の見張りの控え（<exam-cache>/cost-watch/ds-balance.jsonl の実物）
const R = (at: string, usd: number | null, status = 200): BalanceReading => ({ at, status, usd });
const READINGS: BalanceReading[] = [R("2026-12-30T15:06:11.754Z", 18.56), R("2026-12-30T21:39:46.139Z", 9.52), R("2026-12-31T15:28:19.658Z", 4.02), R("2026-12-31T21:43:08.265Z", 0), R("2026-12-31T22:06:22.453Z", 0)];
// 係の中の DeepSeek の回（rt-main-1231・上限 $2.98・19:28:06Z〜21:22:09Z）
const RUNS: DsRun[] = [{ label: "rt-main-1231", startMs: Z("2026-12-31T19:28:06.036Z"), endMs: Z("2026-12-31T21:22:09.962Z"), capUsd: 2.98 }];
// 列（01/01 06:23 の並び・env と上限は列のファイルのまま）＋今夜積む st2 の Luna（OpenAI）
type QJ = { label: string; runner?: string; readOnly?: boolean; nightOnly?: boolean; notBefore?: string; hold?: string; env?: Record<string, string>; capUsd?: number; cmds?: string[] };
const DSALL = { LLM_TEST_MODE: "deepseek-all" };
const RTON: QJ = { label: "rt-on-1231", runner: "cmd", nightOnly: true, env: DSALL, capUsd: 4.02, cmds: ["scripts/realmiss-table-run.ts"] };
const LUNA_CMD = "scripts/st2-move-predict.ts --model=gpt-6-luna --max-usd=0.5 --json=../../exam-cache/st2-gold-luna-0101.json";
const LUNA: QJ = { label: "st2-gold-luna-0101", runner: "cmd", nightOnly: true, env: { EXAM_BRAIN_PROVIDER: "openai" }, capUsd: 0.5, cmds: [LUNA_CMD] };
const FLASH: QJ = { label: "st2-gold-flash-0101", runner: "cmd", nightOnly: true, capUsd: 0.4, cmds: ["scripts/st2-move-predict.ts --model=deepseek-flash --max-usd=0.4 --json=../../exam-cache/st2-gold-flash-0101.json"] };
// 列のファイルの形（cmds は頭の引数まで・--only の名簿と作業の場所は写さない）
const QUEUE: QJ[] = [
  RTON,
  { label: "fit-2026-12-31-auto", runner: "cmd", nightOnly: true, hold: "DeepSeek の残高切れ・入金の後に統括役が外す", env: { ...DSALL, EXAM_BRAIN_PROVIDER: "openai" }, capUsd: 0.85, cmds: ["scripts/fit-loop.ts --run --max-turns=30 --max-usd=0.85"] },
  { label: "fin-mindset-gap-near-only-1231-r", runner: "brain-exam", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z", hold: "DeepSeek の残高切れ", env: { MINDSET_GAP_NEAR_ONLY: "on", LLM_TEST_FINAL_CLAUDE: "1", EXAM_BRAIN_PROVIDER: "openai" }, capUsd: 0.6 },
  { label: "se1964oa-off", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z", env: { ...DSALL, EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" }, capUsd: 2, cmds: ["scripts/brain-exam.ts --label=se1964oa-off --conv=auto --repeat=1 --stage=brain --order=as-is"] },
  { label: "se1964oa-on", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z", env: { ...DSALL, EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai", STATION_EXPECT_LINE: "on" }, capUsd: 2, cmds: ["scripts/brain-exam.ts --label=se1964oa-on --conv=auto --repeat=1 --stage=brain --order=as-is"] },
  { label: "night-oa-2026-12-31", runner: "cmd", nightOnly: true, env: { ...DSALL, EXAM_BRAIN_PROVIDER: "openai", EXAM_BRAIN_MODEL: "gpt-6.2-sol" }, capUsd: 3, cmds: ["scripts/brain-exam.ts --label=night-oa-2026-12-31 --conv=auto --stage=brain --repeat=1"] },
  { label: "night-base-2026-12-31", runner: "cmd", nightOnly: true, env: { ...DSALL }, capUsd: 1.29, cmds: ["scripts/brain-exam.ts --label=night-base-2026-12-31 --conv=auto --baseline=main --baseline-only --stage=brain --repeat=4"] },
  { label: "jl2191", runner: "cmd", nightOnly: true, notBefore: "2027-01-01T13:00:00.000Z", env: { EXAM_DB_SNAPSHOT_DAY: "2026-12-31" }, capUsd: 1.5, cmds: ["scripts/brain-exam.ts --label=jl2191 --conv=auto --repeat=1 --stage=brain"] },
];
// 01/01 22:01Z〜 に積まれた最後の Claude の組（ブレイン OpenAI・夜だけ・13:00Z から）
const FIN_APPLY: QJ = { label: "fin-apply-route-interest-lea-0101", runner: "brain-exam", nightOnly: true, notBefore: "2027-01-01T13:00:00.000Z", env: { APPLY_ROUTE_INTEREST_LEAF: "on", LLM_TEST_FINAL_CLAUDE: "1", EXAM_BRAIN_PROVIDER: "openai" }, capUsd: 0.6 };
const FIN_AIX: QJ = { label: "fin-brain-aix-follows-promis-0101", runner: "brain-exam", nightOnly: true, notBefore: "2027-01-01T13:00:00.000Z", env: { BRAIN_AIX_FOLLOWS_PROMISE_ONLY: "on", LLM_TEST_FINAL_CLAUDE: "1", EXAM_BRAIN_PROVIDER: "openai" }, capUsd: 0.6 };
// 係の gate の順の写し（保留 → notBefore → tsc → 読むだけ → 夜だけ →〔昼・混雑は晩なので通る〕→ DeepSeek の残高切れ → PC の測り）
type PcVal = { free: number };
const fakeGate = (nowMs: number, ds: () => DsState, runs: ReadonlyArray<DsRun>, pc: () => PcVal, env: Record<string, string> = {}, calls: string[] = []) => async (j: QJ): Promise<{ ok: boolean; why: string }> => {
  calls.push(j.label);
  if (j.hold) return { ok: false, why: `保留（${j.hold}）` };
  if (j.notBefore && nowMs < Date.parse(j.notBefore)) return { ok: false, why: `${j.notBefore} から` };
  if (j.runner === "tsc-remote" || j.runner === "tsc") return { ok: true, why: "tsc の1日の上限の手前" };
  if (j.runner === "cmd" && j.readOnly) return { ok: true, why: "読むだけ（AI を呼ばない・試験の門の外）" };
  const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  if (j.nightOnly && h >= 9 && h < 22) return { ok: false, why: "夜だけの依頼（JST 22〜9）" };
  if (j && dsBalanceGateOn(env) && usesDeepSeekJob(j)) { const w = dsBalanceHoldWhy(j, ds(), { runs, env }); if (w) return { ok: false, why: w }; }
  const p = pc();
  if (p.free < 1000) return { ok: false, why: `空きメモリ ${p.free}MB（1000 未満）` };
  return { ok: true, why: `本番の失敗 直近10分 LLM 0・cron 0・空き ${p.free}MB` };
};
// 残高の口の偽（USD の total_balance を返す・叩いた回数を数える）
const fakeFetch = (usdOf: () => string | null, counter: { n: number; urls: string[]; auth: string[] }, status = 200): DsBalanceFetch => async (url, init) => {
  counter.n++; counter.urls.push(url); counter.auth.push(init.headers.Authorization ?? "");
  const v = usdOf();
  return { status, json: async () => (v == null ? { error: "x" } : { is_available: Number(v) > 0, balance_infos: [{ currency: "CNY", total_balance: "1.00" }, { currency: "USD", total_balance: v, granted_balance: "0.00", topped_up_balance: v }] }) };
};
const KEY_ENV = { DEEPSEEK_API_KEY: "test-key-0101" }; // 作り物の鍵（口は偽の口・宛先に出ない）

(async () => {
  // ── ① DeepSeek を使う依頼の見分け（列のファイルの形のまま・統括役 01/01 7時台「EXAM_BRAIN_PROVIDER だけで決めないでください」） ──
  {
    t("brain-exam はブレイン OpenAI・最後の Claude でも使う（fin-mindset・fin-apply・fin-brain-aix・runner の無い依頼）", [QUEUE[2], FIN_APPLY, FIN_AIX].every((j) => usesDeepSeekJob(j)) && usesDeepSeekJob({ runner: "brain-exam", env: { EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" } }) && usesDeepSeekJob({}));
    t("ブレイン OpenAI＋deepseek-all の cmd は使う（fit・se1964oa の組・night-oa・night-base＝判定・係の受け・AIX の机が DeepSeek に行く）", [QUEUE[1], QUEUE[3], QUEUE[4], QUEUE[5], QUEUE[6]].every((j) => usesDeepSeekJob(j)));
    t("env にブレイン OpenAI だけ（LLM_TEST_MODE が無い＝係の既定の deepseek-all）でも使う", usesDeepSeekJob({ runner: "cmd", env: { EXAM_BRAIN_PROVIDER: "openai" }, cmds: ["scripts/fit-loop.ts --run"] })
      && usesDeepSeekJob({ runner: "cmd", env: { EXAM_BRAIN_PROVIDER: " OpenAI ", EXAM_WRITER_PROVIDER: "openai" }, cmds: ["scripts/brain-exam.ts --label=x"] }) && usesDeepSeekJob({ runner: "cmd", env: { EXAM_BRAIN_PROVIDER: "openai" } }));
    t("cmds の無い cmd・送り先の印の無い台本（jl2191）・st2 の flash は使う", usesDeepSeekJob(QUEUE[7]) && usesDeepSeekJob(FLASH) && usesDeepSeekJob({ runner: "cmd", env: {} }) && usesDeepSeekJob({ runner: "cmd" }) && usesDeepSeekJob({ runner: "cmd", cmds: [] }));
    t("台本の作りで DeepSeek を呼ばない形だけ外す: st2 の Luna（--model=gpt-*・env の印は見ない）", !usesDeepSeekJob(LUNA) && !usesDeepSeekJob({ runner: "cmd", cmds: [LUNA_CMD] }) && !usesDeepSeekJob({ runner: "cmd", env: DSALL, cmds: [LUNA_CMD] })
      && (dsFreeCmdWhy(LUNA_CMD) ?? "").startsWith("第2の竹内の台本（#1639）") && DS_FREE_CMDS.length === 1 && DS_FREE_CMDS.every((x) => x.why.length >= 20));
    t("st2 でも確かでない形は使う（--model が無い＝既定 deepseek-flash・2つ・分からない名前・空白で割れる・別の台本・ほかの cmd と並ぶ）", [
      "scripts/st2-move-predict.ts --max-usd=0.5", "scripts/st2-move-predict.ts --model=gpt-6-luna --model=deepseek-flash", "scripts/st2-move-predict.ts --model=luna",
      "scripts/st2-move-predict.ts --model gpt-6-luna", "scripts/st2-move-predict-x.ts --model=gpt-6-luna", "scripts/brain-exam.ts --model=gpt-6-luna", "",
    ].every((c) => dsFreeCmdWhy(c) === null) && usesDeepSeekJob({ runner: "cmd", cmds: [LUNA_CMD, "scripts/fit-loop.ts --run"] })
      && !usesDeepSeekJob({ runner: "cmd", cmds: ["scripts\\st2-move-predict.ts --model=GPT-6-Luna", "./scripts/st2-move-predict.ts --model=gpt-6.2-sol"] }));
    t("tsc・tsc-remote・読むだけは AI を呼ばない", !usesDeepSeekJob({ runner: "tsc" }) && !usesDeepSeekJob({ runner: "tsc-remote" }) && !usesDeepSeekJob({ runner: "cmd", readOnly: true, env: DSALL }));
  }

  // ── ② 印（一番新しい印で決める） ──
  {
    const at0628 = dsLastRowOf(rowsUpTo(T_RTON));
    t("21:28:08Z の前の印の行は 21:21:54Z の 200（その後の試験の alt_failed〔この写しで 55行〕と no_response は status 0＝印にしない）", at0628?.status === 200 && at0628.at === T_LAST200 && rowsUpTo(T_RTON).filter((r) => r.status === 0 && Z(r.at) > Z(T_LAST200)).length === 55, at0628);
    t("21:28:35Z からは 402 が一番新しい印", dsLastRowOf(rowsUpTo(Z("2026-12-31T21:30:00Z")))?.status === 402 && dsLastRowOf(ROWS)?.at === "2026-12-31T21:58:53.871Z");
    t("印の行が無い・時刻の読めない行は外す", dsLastRowOf([]) === null && dsLastRowOf([{ at: "x", status: 200 }]) === null);
    const rd = { at: iso(T_PASS), usd: 0 };
    const s1 = dsStateOf(rd, at0628);
    t("読み（21:23:05Z $0）が 200 の行（21:21:54Z）より新しい＝読みの額で決める", s1.kind === "amount" && s1.usd === 0 && s1.by === "reading", s1);
    const s402 = dsStateOf(rd, { at: T_402, status: 402 });
    t("402 の行が読みより新しい＝切れ（読みの額は出すだけ）", s402.kind === "out" && s402.by === "row402" && s402.usd === 0, s402);
    t("読めない（残高の口の失敗）＋402 の行＝切れ", dsStateOf(null, { at: T_402, status: 402 }).kind === "out" && dsStateOf({ at: iso(T_PASS), usd: null }, { at: T_402, status: 402 }).kind === "out");
    t("読めない＋200 の行＝開く（額は分からない）・印が何も無い＝止めない", dsStateOf(null, { at: T_LAST200, status: 200 }).kind === "open" && dsStateOf(null, null).kind === "none");
    t("$0 の読みの後の 200 の行＝開く（入金の後）", dsStateOf({ at: "2027-01-01T13:38:00Z", usd: 0 }, { at: "2027-01-01T13:41:00Z", status: 200 }).kind === "open");
    t("$0.50 の読みの後の 200 の行＝開かない（額は読みのまま＝線で決める）", (() => { const s = dsStateOf({ at: "2027-01-01T13:38:00Z", usd: 0.5 }, { at: "2027-01-01T13:41:00Z", status: 200 }); return s.kind === "amount" && s.usd === 0.5; })());
    t("402 の後の入金の初めの読み（$20）が新しい＝読みの額で開く", (() => { const s = dsStateOf({ at: "2027-01-01T13:48:00Z", usd: 20 }, { at: "2027-01-01T13:30:00Z", status: 402 }); return s.kind === "amount" && s.usd === 20; })());
    t("同じ時刻は読みを使う", dsStateOf({ at: T_402, usd: 5 }, { at: T_402, status: 402 }).kind === "amount");
    t("印の1行（log・知らせ）", dsStateLine(s402) === "402 の行 01/01 06:28・残高の口 01/01 06:23 $0.00" && dsStateLine(s1) === "残高 $0.00（01/01 06:23 の読み）" && dsStateLine(dsStateOf(null, null)).startsWith("印なし"), [dsStateLine(s402), dsStateLine(s1)]);
  }

  // ── ③ 線と理由（残高 ＜ max($1, 上限)・読みに入っていない回の上限を引く） ──
  {
    t("線＝max($1, 上限)", DS_BALANCE_FLOOR_USD === 1 && dsLineUsd(4.02) === 4.02 && dsLineUsd(0.5) === 1 && dsLineUsd(undefined) === 1 && dsLineUsd(null) === 1 && dsLineUsd(-3) === 1);
    const amt = (usd: number, at = "2027-01-01T13:48:00Z"): DsState => dsStateOf({ at, usd }, null);
    const job = (cap?: number): QJ => ({ label: "x", runner: "cmd", env: DSALL, capUsd: cap });
    t("$0 より上でも線（$1）の下は止める（線を $0 にすると $0.50 で始まる）", dsBalanceHoldWhy(job(0.5), amt(0.5))?.startsWith(DS_OUT_WHY_HEAD) === true && dsBalanceHoldWhy(job(0.5), amt(0.99)) !== null);
    t("ちょうど線は流す・上限が線を上げる（$1.20 は上限 $1.29 の依頼を止める）", dsBalanceHoldWhy(job(0.5), amt(1)) === null && dsBalanceHoldWhy(job(1.29), amt(1.2)) !== null && dsBalanceHoldWhy(job(1.29), amt(1.29)) === null);
    t("OpenAI だけの依頼・止めた gate・開く・印なしは止めない", dsBalanceHoldWhy(LUNA, amt(0)) === null && dsBalanceHoldWhy(job(1), amt(0), { env: { EXAM_DS_BALANCE_GATE: "off" } }) === null
      && dsBalanceHoldWhy(job(1), dsStateOf(null, { at: T_LAST200, status: 200 })) === null && dsBalanceHoldWhy(job(1), dsStateOf(null, null)) === null);
    const lag = BALANCE_LAG_MIN * MIN;
    const readAt = Z("2027-01-01T14:00:00Z");
    t("読みに入っていない回: 反映の遅れ（20分）の内に終わった回とまだ流れている回の上限（上限なしは $1）", dsReservedUsd([{ label: "a", startMs: readAt - 40 * MIN, endMs: readAt - 5 * MIN, capUsd: 2 }, { label: "b", startMs: readAt - 3 * MIN, endMs: null, capUsd: null }, { label: "c", startMs: readAt - 90 * MIN, endMs: readAt - 25 * MIN, capUsd: 3 }], readAt, lag) === 3
      && dsReservedUsd([{ label: "d", startMs: 0, endMs: readAt - lag, capUsd: 2 }], readAt, lag) === 0, BALANCE_LAG_MIN);
    const tight = dsBalanceHoldWhy(job(1.29), amt(3, iso(readAt)), { runs: [{ label: "a", startMs: readAt - 40 * MIN, endMs: readAt - 5 * MIN, capUsd: 2 }] });
    t("読み $3 から5分前に終わった上限 $2 を引くと $1 ＜ 線 $1.29＝止める（2本続けて途中で切れない）", tight === `${DS_OUT_WHY_HEAD}（残高 $3.00−読みに入っていない DeepSeek の依頼の上限 $2.00＝$1.00・01/01 23:00 の読み ＜ 線 $1.29＝max($1, この依頼の上限 $1.29)）＝DeepSeek を使う依頼は入金の後の初めの読みで流す・OpenAI だけの依頼は流す（止める EXAM_DS_BALANCE_GATE=off）`, tight);
    t("25分前に終わった回は引かない＝$3 で流す", dsBalanceHoldWhy(job(1.29), amt(3, iso(readAt)), { runs: [{ label: "c", startMs: readAt - 90 * MIN, endMs: readAt - 25 * MIN, capUsd: 2 }] }) === null);
    // 今朝の rt-on-1231（上限 $4.02）: 21:23:05Z の読み $0・rt-main-1231（上限 $2.98）は 21:22:09Z に終わった＝読みに入っていない
    const why0628 = dsBalanceHoldWhy(RTON, dsStateOf({ at: iso(T_PASS), usd: 0 }, dsLastRowOf(rowsUpTo(T_RTON))), { runs: RUNS });
    t("今朝の形: 21:28:08Z の rt-on-1231 は残高の読みで止まる（残高と線を出す）", why0628 === `${DS_OUT_WHY_HEAD}（残高 $0.00−読みに入っていない DeepSeek の依頼の上限 $2.98＝$0 未満・01/01 06:23 の読み ＜ 線 $4.02＝max($1, この依頼の上限 $4.02)）＝DeepSeek を使う依頼は入金の後の初めの読みで流す・OpenAI だけの依頼は流す（止める EXAM_DS_BALANCE_GATE=off）`, why0628);
    t("今朝の形: 残高の口が反映の遅れで $1.80 を返していても、上限 $4.02 の rt-on-1231 は止まる", dsBalanceHoldWhy(RTON, dsStateOf({ at: iso(T_PASS), usd: 1.8 }, dsLastRowOf(rowsUpTo(T_RTON)))) !== null);
    t("今朝の形: 残高の口が読めないと 402 の行だけでは止められない（21:28:08Z の一番新しい印は 200）", dsBalanceHoldWhy(RTON, dsStateOf(null, dsLastRowOf(rowsUpTo(T_RTON)))) === null);
    const why402 = dsBalanceHoldWhy(RTON, dsStateOf(null, dsLastRowOf(rowsUpTo(Z("2026-12-31T21:30:00Z")))));
    t("402 の後は残高の口が読めなくても止まる（402 の行を見ないと止まらない）", why402 === `${DS_OUT_WHY_HEAD}（402 の行 01/01 06:28・残高の口は読めていない・線 $4.02＝max($1, この依頼の上限 $4.02)）＝DeepSeek を使う依頼は入金の後の初めの読みで流す・OpenAI だけの依頼は流す（止める EXAM_DS_BALANCE_GATE=off）`, why402);
    t("理由の頭で残高切れと分かる・後ろの全部は止めない（取りの輪の dsBlocked）", dsOutWhy(why0628 ?? "") && dsOutWhy(why402 ?? "") && !blocksQueueWhy(why0628 ?? "") && blocksQueueWhy("空きメモリ 822MB（1000 未満）") && !dsOutWhy("空きメモリ 822MB（1000 未満）"));
    t("止める EXAM_DS_BALANCE_GATE=off", !dsBalanceGateOn({ EXAM_DS_BALANCE_GATE: "off" }) && dsBalanceGateOn({}) && dsBalanceGateOn({ EXAM_DS_BALANCE_GATE: "on" }));
  }

  // ── ④ 取りの輪（今朝の 21:28:08Z の並び） ──
  {
    const ds0628 = () => dsStateOf({ at: iso(T_PASS), usd: 0 }, dsLastRowOf(rowsUpTo(T_RTON)));
    const pc = (free: number) => { const c = { n: 0 }; return { c, f: () => { c.n++; return { free }; } }; };
    const calls: string[] = [];
    const p1 = pc(1100);
    const r = await pickJob([...QUEUE, LUNA], fakeGate(T_RTON, ds0628, RUNS, p1.f, {}, calls), {});
    t("今朝の形＋Luna: DeepSeek を使う8本は流さず、OpenAI だけの Luna を流す", r.picked?.label === LUNA.label && r.skipped.length === 8 && r.skipped.every((s) => s.dsOut && !s.pcWide), r.skipped.map((s) => s.label));
    t("残高切れの後ろの DeepSeek の依頼は関所を見ない（関所は rt-on-1231 と Luna の2回・PC の測りは Luna の1回）", JSON.stringify(calls) === JSON.stringify(["rt-on-1231", LUNA.label]) && p1.c.n === 1, calls);
    t("待つ理由は頭の1つだけ（後ろは DS_BEHIND_WHY・「待つ:」の行に出さない）", r.whys.length === 1 && r.whys[0].startsWith(`rt-on-1231: ${DS_OUT_WHY_HEAD}（残高 $0.00`) && r.skipped.slice(1).every((s) => s.why === DS_BEHIND_WHY), r.whys);
    const ll = r.picked ? pickLogLines(r.picked, r.skipped) : [];
    t("流す時の1行は「残高切れで待つ前の依頼」（追い越しでない・名を全部）", ll.length === 1 && ll[0].startsWith("残高切れで待つ前の依頼（DeepSeek を使う・8本・OpenAI だけの依頼は流す）: rt-on-1231: DeepSeek の残高切れ（残高 $0.00") && QUEUE.every((j) => ll[0].includes(`${j.label}: `)) && !ll[0].includes("追い越し"), ll);
    const real = await pickJob(QUEUE, fakeGate(T_RTON, ds0628, RUNS, pc(1100).f), {});
    const waitLine = `待つ: ${real.whys.slice(0, 3).join("／")}（${QUEUE.length}本待ち）`;
    t("今朝の並び（Luna なし）: rt-on-1231 を流さない・「待つ:」に残高と線", real.picked === null && waitLine.includes("rt-on-1231: DeepSeek の残高切れ（残高 $0.00") && waitLine.includes("線 $4.02＝max($1, この依頼の上限 $4.02)") && waitLine.endsWith("（8本待ち）"), waitLine);
    const offR = await pickJob(QUEUE, fakeGate(T_RTON, ds0628, RUNS, pc(1100).f, { EXAM_DS_BALANCE_GATE: "off" }), {});
    t("止めた形（EXAM_DS_BALANCE_GATE=off）: 今朝と同じく rt-on-1231 が流れる", offR.picked?.label === "rt-on-1231");
    const lowMem = await pickJob([...QUEUE, LUNA], fakeGate(T_PASS, ds0628, RUNS, pc(822).f), {});
    t("空きメモリが線の下なら Luna も待つ（PC 全体の理由）・理由は残高切れと空きメモリの2つ", lowMem.picked === null && lowMem.whys.length === 2 && lowMem.whys[1] === `${LUNA.label}: 空きメモリ 822MB（1000 未満）` && lowMem.skipped[lowMem.skipped.length - 1].pcWide, lowMem.whys);
    const tscQ: QJ[] = [RTON, { label: "tsc-bundle-0101", runner: "tsc-remote" }];
    const tr = await pickJob(tscQ, fakeGate(T_RTON, ds0628, RUNS, pc(1100).f), {});
    t("tsc は残高切れの後も流れる（行を出さない）", tr.picked?.label === "tsc-bundle-0101" && tr.picked !== null && pickLogLines(tr.picked, tr.skipped).length === 0);
    const topup = await pickJob([...QUEUE, LUNA], fakeGate(T_RTON, () => dsStateOf({ at: "2026-12-31T21:40:00Z", usd: 20 }, dsLastRowOf(rowsUpTo(T_RTON))), [], pc(1100).f), {});
    t("入金の後の初めの読み（$20）で頭の rt-on-1231 から流す", topup.picked?.label === "rt-on-1231" && topup.skipped.length === 0);
    // 統括役 01/01 7時台「試験に「ブレイン OpenAI＋deepseek-all の依頼が残高 $0 で流れない」を1本」: 今夜 22:30 JST・残高 $0 の読み（22:25・200 の行より新しい）・
    //   保留を外した se1964oa の組と night-oa（ブレイン OpenAI＋deepseek-all）と fin の2本（最後の Claude＋ブレイン OpenAI の brain-exam）
    const T_NIGHT = Z("2027-01-01T13:30:00Z");
    const ds0 = () => dsStateOf({ at: "2027-01-01T13:25:00Z", usd: 0 }, { at: T_LAST200, status: 200 });
    const brainOa: QJ[] = [QUEUE[3], QUEUE[4], QUEUE[5], FIN_APPLY, FIN_AIX];
    const c2: string[] = [];
    const bo = await pickJob(brainOa, fakeGate(T_NIGHT, ds0, [], pc(1100).f, {}, c2), {});
    t("ブレイン OpenAI＋deepseek-all の依頼は残高 $0 で流れない（頭の se1964oa-off の「待つ:」に残高と線・後ろは関所を見ない）", bo.picked === null && bo.whys.length === 1
      && bo.whys[0].startsWith(`se1964oa-off: ${DS_OUT_WHY_HEAD}（残高 $0.00・01/01 22:25 の読み ＜ 線 $2.00＝max($1, この依頼の上限 $2.00)）`) && bo.skipped.length === 5 && bo.skipped.every((s) => s.dsOut) && JSON.stringify(c2) === JSON.stringify(["se1964oa-off"]), { whys: bo.whys, c2 });
    const one = await pickJob([FIN_AIX], fakeGate(T_NIGHT, ds0, [], pc(1100).f), {});
    t("最後の Claude＋ブレイン OpenAI の brain-exam（fin の1本だけ）も残高 $0 で流れない", one.picked === null && one.whys[0].startsWith(`fin-brain-aix-follows-promis-0101: ${DS_OUT_WHY_HEAD}（残高 $0.00`), one.whys);
    const bo2 = await pickJob([...brainOa, LUNA], fakeGate(T_NIGHT, ds0, [], pc(1100).f), {});
    t("同じ並びの後ろの Luna（cmds が st2 の --model=gpt-*）だけ流れる", bo2.picked?.label === LUNA.label && bo2.skipped.length === 5);
    const bo3 = await pickJob(brainOa, fakeGate(T_NIGHT, () => dsStateOf({ at: "2027-01-01T13:25:00Z", usd: 20 }, null), [], pc(1100).f), {});
    t("入金の後（$20）は頭の se1964oa-off から流れる", bo3.picked?.label === "se1964oa-off" && bo3.skipped.length === 0);
    const many: QueueSkip[] = Array.from({ length: DS_LINE_MAX + 2 }, (_, i) => ({ label: `d${i}`, why: i ? DS_BEHIND_WHY : `${DS_OUT_WHY_HEAD}（…）`, exam: true, pcWide: false, dsOut: true }));
    const ml = pickLogLines({ label: "luna", runner: "cmd" }, many);
    t("名は DS_LINE_MAX 本まで・残りは数", ml.length === 1 && ml[0].includes(`d${DS_LINE_MAX - 1}: `) && !ml[0].includes(`d${DS_LINE_MAX}: `) && ml[0].endsWith("／ほか 2本"), ml);
  }

  // ── ⑤ 残高の口（10分に1回まで・偽の口・控えに鍵を書かない） ──
  {
    const dir = mkdtempSync(join(tmpdir(), "ds-bal-"));
    try {
      const c = { n: 0, urls: [] as string[], auth: [] as string[] };
      let v: string | null = "0.00";
      const f = fakeFetch(() => v, c);
      const a = await readDsBalance({ dir, nowMs: T_PASS, env: KEY_ENV, fetchImpl: f });
      t("初めて: 叩いて控えを置く（USD の total_balance・宛先は残高の口）", a.fresh && c.n === 1 && a.attempt.usd === 0 && a.readable?.usd === 0 && a.attempt.at === iso(T_PASS) && c.urls[0] === DS_BALANCE_URL && DS_BALANCE_URL === "https://api.deepseek.com/user/balance" && existsSync(join(dir, DS_BALANCE_LAST_FILE)), { a, c });
      const b = await readDsBalance({ dir, nowMs: T_RTON, env: KEY_ENV, fetchImpl: f });
      t("5分後（rt-on-1231 の流す前）: 叩かずに控えの答え", !b.fresh && c.n === 1 && b.readable?.at === iso(T_PASS) && b.readable?.usd === 0);
      const c9 = await readDsBalance({ dir, nowMs: T_PASS + 9 * MIN + 59_000, env: KEY_ENV, fetchImpl: f });
      const c10 = await readDsBalance({ dir, nowMs: T_PASS + 10 * MIN, env: KEY_ENV, fetchImpl: f });
      t("10分に1回まで（9分59秒は叩かない・10分で叩く）", !c9.fresh && c10.fresh && c.n === 2 && DS_BALANCE_MIN_GAP_MS === 10 * MIN);
      const txt = readFileSync(join(dir, DS_BALANCE_LAST_FILE), "utf8");
      t("控えに鍵を書かない（鍵は Authorization の頭だけ）", !txt.includes("test-key") && c.auth.length === 2 && c.auth.every((x) => x === "Bearer test-key-0101"));
      const bad = await readDsBalance({ dir, nowMs: T_PASS + 21 * MIN, env: KEY_ENV, fetchImpl: async () => { c.n++; throw new Error("network"); } });
      t("読めない回（通信の失敗）も1回に数え、読めた答えは前のまま残す", bad.fresh && bad.attempt.status === 0 && bad.attempt.usd === null && bad.readable?.usd === 0 && bad.readable?.at === iso(T_PASS + 10 * MIN), bad);
      const again = await readDsBalance({ dir, nowMs: T_PASS + 25 * MIN, env: KEY_ENV, fetchImpl: f });
      t("読めない回の後も10分は叩かない", !again.fresh && c.n === 3);
      v = "20.00";
      const up = await readDsBalance({ dir, nowMs: T_PASS + 31 * MIN, env: KEY_ENV, fetchImpl: f });
      t("入金の後の初めの読みで readable が新しい額", up.fresh && up.readable?.usd === 20 && c.n === 4);
      const nk = await readDsBalance({ dir, nowMs: T_PASS + 45 * MIN, env: {}, fetchImpl: f });
      t("鍵が無い時は叩かない（status 0・読めた答えは残す）", nk.fresh && c.n === 4 && nk.attempt.status === 0 && nk.readable?.usd === 20);
      const s401 = await fetchDsBalanceOnce("k", "2027-01-01T00:00:00Z", fakeFetch(() => "5.00", { n: 0, urls: [], auth: [] }, 401));
      t("200 以外は読めない（usd null）", s401.status === 401 && s401.usd === null);
      writeFileSync(join(dir, DS_BALANCE_LAST_FILE), "{broken");
      const br = await readDsBalance({ dir, nowMs: T_PASS + 46 * MIN, env: KEY_ENV, fetchImpl: f });
      t("控えが壊れていたら叩き直す", br.fresh && c.n === 5);
      t("控えの形: 壊れた・形が違う＝null・時計が先＝叩く", dsBalanceLastOf("x") === null && dsBalanceLastOf(JSON.stringify({ attempt: { at: "y" } })) === null
        && dsBalanceDue({ attempt: { at: iso(T_PASS + 5 * MIN), status: 200, usd: 1 }, readable: null }, T_PASS) && !dsBalanceDue({ attempt: { at: iso(T_PASS), status: 200, usd: 1 }, readable: null }, T_PASS + MIN));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  // ── ⑥ 費用の見張りの線（既定 $10）と1日の減り ──
  {
    t("線: 既定 $10・env で変えられる・数でない／0 以下は既定", BALANCE_LOW_USD_DEFAULT === 10 && balanceLowLineUsd({}) === 10 && balanceLowLineUsd({ COST_WATCH_BALANCE_LOW_USD: "5" }) === 5
      && ["abc", "0", "-1", "", " "].every((x) => balanceLowLineUsd({ COST_WATCH_BALANCE_LOW_USD: x }) === 10));
    const now = READINGS[3];
    const dd = dayDropOf(READINGS, now);
    t("1日の減り（実物の控え）: 12/31 06:39 JST の $9.52 → 01/01 06:43 の $0＝約 $9.5／日", dd?.perDayUsd === 9.5 && dd.from.at === "2026-12-30T21:39:46.139Z" && dd.to.usd === 0, dd);
    const dd2 = dayDropOf(READINGS, READINGS[2]);
    t("1日の減り: 01/01 00:28 JST の $4.02 は12時間以上前のうち一番新しい 12/31 06:39 の $9.52 から約 $7.41／日（6時間前の控えは使わない）", dd2?.perDayUsd === 7.41 && dd2.from.at === "2026-12-30T21:39:46.139Z", dd2);
    t("入金の窓（増えた）・前が無い・今が読めない＝出さない", dayDropOf([R("2027-01-01T00:00:00Z", 1)], R("2027-01-02T00:00:00Z", 20)) === null && dayDropOf([], now) === null && dayDropOf(READINGS, R("x", null)) === null);
    const low = balanceLowOf(now, 10, READINGS);
    t("線の下: 残高 $0 ＜ 線 $10（ちょうどは上）", low.below && low.usd === 0 && low.at === now.at && low.daysLeft === 0 && !balanceLowOf(R("2027-01-01T00:00:00Z", 10), 10).below && balanceLowOf(R("2027-01-01T00:00:00Z", 9.99), 10).below);
    t("読めない時は線の下と言わない", !balanceLowOf(R("x", null, 0), 10).below && balanceLowOf(null, 10).usd === null);
    const lowB = balanceLowOf(READINGS[2], 10, READINGS);
    t("01/01 00:28 JST の $4.02 は線の下・約 0.5日で尽きる（今朝 06:21 に尽きた）", lowB.below && lowB.daysLeft === 0.5, lowB);
    const base = { at: "2027-01-01T00:00:00Z", balance: null, runs: [] };
    const l1 = costWatchLineOf({ ...base, low, ask: "足した（足す（ds-topup-2027-01-01））" });
    t("朝の1行: 線の下は頭と中に 🔴・残高・線・1日の減り・確認事項", l1.startsWith("- 🔴 ") && l1.includes("｜🔴 DeepSeek の残高 $0 ＜ 線 $10（01/01 06:43・入金が要る・1日の減り 約 $9.5・このままだと約 0日・確認事項 足した") , l1);
    const l2 = costWatchLineOf({ ...base, low: balanceLowOf(R("2027-01-01T13:48:00Z", 20), 10, READINGS) });
    t("朝の1行: 線の上は赤にしない", !l2.includes("🔴") && l2.includes("｜残高 $20 ≥ 線 $10"), l2);
    t("朝の1行: 読めた残高が無い＝字だけ（赤にしない）・読まない回（undefined）は字を出さない", costWatchLineOf({ ...base, low: null }).includes("｜残高の線: 読めた残高が無い") && !costWatchLineOf({ ...base, low: null }).includes("🔴")
      && costWatchLineOf(base) === costWatchLineOf({ ...base, low: undefined }) && !costWatchLineOf(base).includes("残高の線"));
  }

  // ── ⑦ 見張りの赤を竹内さんの手につなぐ型（確認事項の1行・1日1行まで） ──
  {
    const nowMs = Z("2026-12-31T21:43:08.265Z");
    const low = balanceLowOf(READINGS[3], 10, READINGS);
    const row = dsTopupAskOf(low, nowMs);
    t("線の下の日の1行: 1日1行の鍵（JST の日付）・台帳 #2199・見張りの赤", row?.dedupe_key === "ds-topup-2027-01-01" && row.source_kind === "watch_red" && row.source_ref === "2199" && row.priority === 1 && row.kind === "question" && DS_TOPUP_WATCH === "ds-topup", row);
    t("問いに残高と線と1日の減り（数と時刻だけ）", !!row && row.question.includes("残高 $0・01/01 06:43 の読み・線 $10・1日の減り 約 $9.5（12/31 06:39 $9.52 → 01/01 06:43 $0）") && row.question.includes("入金しますか") && !/Users[\\/]|AppData|scratchpad/.test(JSON.stringify(row)), row?.question);
    t("選択肢と予想とオススメ（仕組みと作業の問い＝オススメを付ける）", !!row && row.options.length === 2 && row.options[0].startsWith("ア）入金する（オススメ）") && row.options[1].startsWith("イ）今は入金しない") && row.recommended === row.options[0] && row.ai_verdict.startsWith("予想: ア（入金する）｜軸: "), row);
    t("線の上・読めない日は1行を作らない", dsTopupAskOf(balanceLowOf(R("2027-01-01T13:48:00Z", 20), 10), nowMs) === null && dsTopupAskOf(balanceLowOf(null, 10), nowMs) === null);
    t("鍵の日付は JST（UTC の 15時は次の日）", jstDayOf(Z("2026-12-31T15:00:00Z")) === "2027-01-01" && jstDayOf(Z("2026-12-31T14:59:59Z")) === "2026-12-31" && redOwnerAskKeyOf("ds-topup", Z("2026-12-31T15:00:00Z")) === "ds-topup-2027-01-01");
    t("見張りの名の形（_ と % を使わない）・形が違えば作らない", redOwnerAskWatchOk("ds-topup") && !redOwnerAskWatchOk("ds_topup") && !redOwnerAskWatchOk("a%") && !redOwnerAskWatchOk("DS") && (() => { try { redOwnerAskRowOf({ watch: "x_y", nowMs, topic: "t", question: "q", options: ["a"], recommendedIndex: null, why: "w", predict: { index: 0, axis: "a" }, ledger: null }); return false; } catch { return true; } })());
    const g = redOwnerAskRowOf({ watch: "abc", nowMs, topic: "t", question: "q", options: ["一つ目: 説明", "二つ目"], recommendedIndex: null, why: "w", predict: { index: 1, axis: "軸" }, ledger: null });
    t("型: オススメなしは空・source_ref は見張りの名・予想は選択肢の頭", g.recommended === "" && g.source_ref === "abc" && g.ai_verdict === "予想: イ（二つ目）｜軸: 軸" && g.options[0] === "ア）一つ目: 説明", g);
    const k = "ds-topup-2027-01-01";
    t("足すか: 無い＝足す・同じ日がある＝足さない・前の日が開いている＝重ねない・前の日が答え済み＝足す・ほかの見張りの開いた行は見ない",
      redOwnerAskDecisionOf({ dedupe_key: k }, "ds-topup", []).write
      && redOwnerAskDecisionOf({ dedupe_key: k }, "ds-topup", [{ dedupe_key: k, status: "answered" }]).state === "today_exists"
      && redOwnerAskDecisionOf({ dedupe_key: k }, "ds-topup", [{ dedupe_key: "ds-topup-2026-12-31", status: "open" }]).state === "open_before"
      && redOwnerAskDecisionOf({ dedupe_key: k }, "ds-topup", [{ dedupe_key: "ds-topup-2026-12-31", status: "answered" }]).write
      && redOwnerAskDecisionOf({ dedupe_key: k }, "ds-topup", [{ dedupe_key: "exam-savings:x", status: "open" }]).write);
    // 偽の表の口（本番の DB に試しで書かない）
    const fake = (prior: Array<{ dedupe_key: string; status: string }>, o: { selErr?: boolean; upData?: Array<{ id: string }> } = {}) => {
      const log: string[] = []; const ups: Array<{ rows: RedOwnerAskRow[]; opt: { onConflict: string; ignoreDuplicates: boolean } }> = [];
      const db: RedOwnerAskDb = { from: () => ({
        select: (cols: string) => ({ like: (col: string, pat: string) => ({ order: (oc: string, oo: { ascending: boolean }) => ({ limit: async (n: number) => { log.push(`select ${cols}|${col} like ${pat}|${oc} ${oo.ascending}|${n}`); return o.selErr ? { data: null, error: { message: "boom" } } : { data: prior, error: null }; } }) }) }),
        upsert: (rows: RedOwnerAskRow[], opt: { onConflict: string; ignoreDuplicates: boolean }) => ({ select: async () => { ups.push({ rows, opt }); return { data: o.upData ?? [{ id: "u1" }], error: null }; } }),
      }) };
      return { db, log, ups };
    };
    if (row) {
      const f1 = fake([]);
      const w1 = await writeRedOwnerAsk(f1.db, row, "ds-topup");
      t("書く: 前の行を見張りの名で探してから1行（一意の鍵 dedupe_key・重ねない）", w1.state === "add" && f1.ups.length === 1 && f1.ups[0].rows.length === 1 && f1.ups[0].opt.onConflict === "dedupe_key" && f1.ups[0].opt.ignoreDuplicates && f1.log[0] === "select dedupe_key, status, created_at|dedupe_key like ds-topup-%|created_at false|10", { w1, log: f1.log });
      const f2 = fake([{ dedupe_key: "ds-topup-2026-12-31", status: "open" }]);
      const w2 = await writeRedOwnerAsk(f2.db, row, "ds-topup");
      t("書かない: 前の日の行が開いている", w2.state === "open_before" && f2.ups.length === 0);
      const f3 = fake([], { selErr: true });
      const w3 = await writeRedOwnerAsk(f3.db, row, "ds-topup");
      t("読めない時は書かない（見張りは止めない）", w3.state === "error" && f3.ups.length === 0 && w3.why.includes("boom"));
      const f4 = fake([], { upData: [] });
      t("一意の鍵で弾かれた＝今日の分はある", (await writeRedOwnerAsk(f4.db, row, "ds-topup")).state === "today_exists");
    }
  }

  // ── ⑧ 流れの点検の行・止まりの型・見張りの数え ──
  {
    const nowMs = Z("2027-01-01T00:00:00Z");
    const F = (usd: number | null, at: string | null, lineUsd = 10) => ({ usd, at, lineUsd, source: "ds-balance-last.json", ask: null });
    t("判定: 線の下は赤・入金が要る・確認事項の答えも出す", dsBalanceVerdict(F(0, "2026-12-31T21:43:08.265Z"), nowMs).state === "bad" && dsBalanceVerdict({ ...F(0, "2026-12-31T21:43:08.265Z"), ask: "足した（…）" }, nowMs).why.includes("入金が要る") && dsBalanceVerdict({ ...F(0, "2026-12-31T21:43:08.265Z"), ask: "足した（…）" }, nowMs).why.includes("竹内さんへの確認事項: 足した"));
    t("判定: ちょうど線と上は緑", dsBalanceVerdict(F(10, "2026-12-31T21:43:08.265Z"), nowMs).state === "ok" && dsBalanceVerdict(F(25, "2026-12-31T21:43:08.265Z"), nowMs).state === "ok");
    t("判定: 読めない・読めた控えが無い・30時間より古い＝？", dsBalanceVerdict(null, nowMs).state === "unknown" && dsBalanceVerdict(F(null, null), nowMs).state === "unknown" && dsBalanceVerdict(F(0, "2026-12-30T17:00:00Z"), nowMs).state === "unknown" && dsBalanceVerdict(F(0, "2026-12-30T19:00:00Z"), nowMs).state === "bad");
    const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
    const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "deepseek_balance");
    t("正本の行: deepseek_balance（台帳 #2199・列の頭の追い越しの次）・止まりの型は持ち主", !!row && row.ledgerItem === 2199 && row.owner === "統括役" && ids.indexOf("deepseek_balance") === ids.indexOf("queue_head_order") + 1 && STALL_TYPE_BY_ID.deepseek_balance === "owner_stalled");
    const EN = "C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night";
    const L = [
      "2027-01-01T13:10:00.000Z 足した: rsn2-probe-off-0101（作業員W2・・1本の試験）",
      "2027-01-01T13:10:30.000Z 足した: rsn2-probe-on-0101（作業員W2・・1本の試験）",
      `2027-01-01T13:20:00.000Z 流す: rsn2-probe-off-0101（作業員W2・・1本・${EN}）`,
      "2027-01-01T13:50:00.000Z   済み: rsn2-probe-off-0101 → 流し終えた（採点は依頼者）",
      "2027-01-01T13:55:00.000Z   残高切れで待つ前の依頼（DeepSeek を使う・1本・OpenAI だけの依頼は流す）: rsn2-probe-on-0101: DeepSeek の残高切れ（402 の行 01/01 22:54・残高の口は読めていない・線 $1.00＝max($1, この依頼の上限 $0.40)）＝…",
      `2027-01-01T13:55:00.100Z 流す: st2-gold-luna-0101（作業員W2・・1本・${EN}）`,
    ];
    const NOW = Z("2027-01-01T14:30:00Z");
    const f = queueHeadOrderOf(L, NOW, 3);
    const c = f.cases.find((x) => x.second === "rsn2-probe-on-0101");
    t("見張り: 残高切れで待つ後ろの組の前に Luna が流れた＝理由 ds・版は同じ", !!c && c.reason === "ds" && JSON.stringify(c.by) === JSON.stringify(["st2-gold-luna-0101"]) && !c.versionLost, c);
    const v = queueHeadOrderVerdict({ ...f, longWaits: [], days: 3 });
    t("判定: 版が同じなら赤にしない（数は出す）", v.state === "ok" && v.why.includes("残高切れで待つ間に OpenAI だけの依頼が先に流れた対の後ろ 1（版は同じ・赤にしない）"), v);
    const L2 = [...L.slice(0, 5), "2027-01-01T13:55:00.050Z   作業ツリーを origin/main に合わせた（2個進めて abc123def・memory/ の未コミットの md はそのまま）", L[5]];
    const v2 = queueHeadOrderVerdict({ ...queueHeadOrderOf(L2, NOW, 3), longWaits: [], days: 3 });
    t("判定: 間に早送りがあり版を失ったら赤のまま", v2.state === "bad" && v2.why.includes("DeepSeek の残高切れで待つ") && v2.why.includes("版を失った"), v2);
  }

  // ── ⑨ 字の点検（係の本体に口の宛先を書かない・lib は1つ・許可の一覧） ──
  {
    const lib = join(__dirname, "..");
    const cond = readFileSync(join(lib, "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
    const crw = readFileSync(join(lib, "..", "cost-record-watch.ts"), "utf8").replace(/\r\n/g, "\n");
    const dsr = readFileSync(join(lib, "ds-balance-read.ts"), "utf8").replace(/\r\n/g, "\n");
    t("係の本体と費用の見張りの台本に残高の口の宛先が無い（lib の1つだけ）", !cond.includes("api.deepseek.com") && !crw.includes("api.deepseek.com") && dsr.includes('export const DS_BALANCE_URL = "https://api.deepseek.com/user/balance";'));
    t("係と費用の見張りは同じ lib の口を通す", cond.includes("readDsBalance({ dir: join(examCacheRoot(), COST_WATCH_DIR), env: process.env })") && crw.includes("const rd = await readDsBalance({ dir: DIR, env: process.env });") && !/function readBalance\(/.test(crw));
    const gateBody = cond.slice(cond.indexOf("async function gate(j?: ExamJob, m?: GatePassMeasure)"), cond.indexOf("// ─── 順番待ち"));
    const iCheap = gateBody.indexOf("if (!cheapNow() && !(j as { urgent?: boolean } | null)?.urgent)"), iDs = gateBody.indexOf("if (j && dsBalanceGateOn(process.env) && usesDeepSeekJob(j)) { const dw = await dsBalanceHoldWhyNow(j); if (dw) return { ok: false, why: dw }; }"), iPc = gateBody.indexOf("const pc = m ? m.pc() : pcState();");
    t("gate: 残高切れは混雑の時間の後・PC の測りの前", iCheap > 0 && iDs > iCheap && iPc > iDs, { iCheap, iDs, iPc });
    const iRun = cond.indexOf("await runJob(picked);"), iStart = cond.lastIndexOf("const dsRun: DsRun | null = usesDeepSeekJob(picked)", iRun), iEnd = cond.indexOf("if (dsRun) dsRun.endMs = Date.now();", iRun);
    t("係: DeepSeek の回を runJob の前に覚え、後に終わりを書く", iStart > 0 && iRun > iStart && iEnd > iRun && iEnd - iRun < 80);
    t("係: DB の印は 200／402 の一番新しい1行（6時間の窓・created_at と status だけ）", cond.includes('.select("created_at, status").ilike("model", "deepseek%").in("status", [200, 402])') && cond.includes('.order("created_at", { ascending: false }).limit(1)'));
    t("許可の一覧: lib を理由つきで足し、口を持たない台本の古い許可は外す", (DS_GATE_ALLOW["scripts/lib/ds-balance-read.ts"] ?? "").startsWith("残高の口だけ・トークンも会話の材料も送らない") && !DS_GATE_ALLOW["scripts/cost-record-watch.ts"]
      && !deepseekWithoutCutoff(dsr, "scripts/lib/ds-balance-read.ts") && deepseekWithoutCutoff(dsr, "scripts/lib/ds-balance-read-copy.ts") && !deepseekWithoutCutoff(crw, "scripts/cost-record-watch.ts"));
    t("費用の見張り: 線の下の日だけ確認事項に書く（--no-ask で書かない・型は red-owner-ask）", crw.includes("const row = NO_ASK ? null : dsTopupAskOf(low, nowMs);") && crw.includes("await writeRedOwnerAsk(sb as unknown as RedOwnerAskDb, row, DS_TOPUP_WATCH)"));
    t("係の既定: 最後の Claude でない依頼にいつも LLM_TEST_MODE=deepseek-all（env の印で外さない訳）", cond.includes('...(finalClaude ? {} : { LLM_TEST_MODE: "deepseek-all" })'));
    // DS_FREE_CMDS の st2 が「台本の作りで確か」な訳: LLM を呼ぶのは st2Send の1か所だけ・送り先はモデルの名前で決まる・子の台本も fetch も直の口も無い
    const st2 = readFileSync(join(lib, "..", "st2-move-predict.ts"), "utf8").replace(/\r\n/g, "\n");
    const st2llm = readFileSync(join(lib, "st2-llm.ts"), "utf8").replace(/\r\n/g, "\n");
    const st2Code = st2.split("\n").filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l)).join("\n");
    t("st2 の台本: LLM を呼ぶのは st2Send の1か所だけ（子の台本・fetch・DeepSeek と OpenAI の直の口が無い）", (st2Code.match(/\bst2Send\(/g) ?? []).length === 1
      && !/\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork|fetch)\s*\(/.test(st2Code) && !/callDeepSeekRead|api\.deepseek\.com|api\.openai\.com|child_process/.test(st2Code));
    t("st2 の道: 送り先はモデルの名前（st2Plan の st2ProviderOf(o.model)）・道は送り先の表（transports[plan.to]）・台本の名前は初めの --model=", st2llm.includes("const to = st2ProviderOf(o.model);") && st2llm.includes("const tr = transports[plan.to];")
      && st2.includes('const model = (arg("model") ?? "deepseek-flash").trim();') && st2.includes("const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);"));
    t("モデルの名前の形が st2ProviderOf の openai と同じ（係の関所は写しを持つ）", ["gpt-6-luna", "GPT-6-Luna", "gpt-6.2-sol", "gpt-", "gpt-x_y", "gpt-6-luna-0101", "deepseek-flash", "deepseek-v4-pro", "luna", "openai-gpt-6"]
      .every((m) => (dsFreeCmdWhy(`scripts/st2-move-predict.ts --model=${m}`) != null) === (st2ProviderOf(m) === "openai")));
  }

  console.log(`ds-balance-gate: ${passed} OK / ${failed} NG`);
  if (failed) process.exitCode = 1;
})().catch((e) => { console.log("止まった:", e instanceof Error ? e.stack : String(e)); process.exitCode = 1; });
