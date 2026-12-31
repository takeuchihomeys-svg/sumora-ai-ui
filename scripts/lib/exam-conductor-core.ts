// scripts/lib/exam-conductor-core.ts — 試験の統括の純関数（関所の時間・早めの打ち切り・揺れの回数・問題の選び・入れる順番の表への書き戻し）
//   scripts/exam-conductor.ts が使う。DB・ファイル・子の実行は持たない（テストは scripts/__tests__/exam-conductor.test.ts）
import type { FlakeObs } from "./exam-flake";
import { flakeVerdict } from "./exam-flake";
import { scoredBeforeAnswerChange } from "./exam-answer-changed"; // 2026-12-02 作業員L 2代目
import { underUsable } from "./exam-queue-usable"; // 2026-12-24 作業員W2（#1588）: 積む前の「判断に使える形」の傘

// ─── --switch の名が --env に無い依頼を止める（2026-12-09 作業員C・統括役の頼み）────────────────
//   12/09 に同じ付け忘れが2回続いた（PREF_MAP_BRAIN の p1・p2、昨夜の3本の積み直し）。--switch は名前だけで env を変えないので、
//   --env に無いと「前も今も off」の比べになり、悪化・良化が揺れに化ける（結果の「スイッチの指紋: 既定」で後から気づいた）。
//   決め: --switch の名（コンマ区切り・環境変数の形の物だけ）が --env にも cmd の --switch=NAME=値 にも無ければ積まない。
//   わざと off だけを回す時は --env-off-ok で通す。tsc・tsc-remote は env を使わないので見ない
export function switchEnvMissing(switchArg: string | null | undefined, env: Record<string, string> | null | undefined, runner?: string | null): string[] {
  if (runner === "tsc" || runner === "tsc-remote" || runner === "tsc-local") return [];
  const names = String(switchArg ?? "").split(",").map((x) => x.trim()).filter((x) => /^[A-Z][A-Z0-9_]*$/.test(x));
  const have = new Set(Object.keys(env ?? {}));
  return [...new Set(names)].filter((n) => !have.has(n));
}
export function switchEnvMissingLine(missing: readonly string[]): string {
  return `積まない: ${missing.map((n) => `--env=${n}=on`).join("・")} が無い（off 同士の比べになる）。わざと off だけを回す時は --env-off-ok`;
}

// ─── --not-before の時刻の読み（2026-12-04 作業員L 2代目・統括役の頼み）────────────────
//   今まで Date.parse で読めない書き方（「2026-12-04T22」）は黙って捨てられ、すぐ流れる依頼になっていた（12/02 の今夜の計画の行も同じ）。
//   決め: 短い書き方は JST として読む（理由: 計画の行と人の書き方が「T22」の短い形で、この倉庫の時計は JST＝書いた人の意図どおりに待たせる）。
//   時差（+09:00・Z）付きはそのまま。読めない字は積むのを断る（黙って捨てない）
export const NOT_BEFORE_EXAMPLE = "--not-before=2026-12-04T22（JST の22時）・2026-12-04T22:30・2026-12-04 22:30・2026-12-04T22:00:00+09:00・2026-12-04T13:00:00Z";
export function parseNotBefore(raw: string): { iso: string } | { error: string } {
  const s = String(raw ?? "").trim();
  const bad = { error: `--not-before の時刻が読めない: 「${s}」。書き方の例: ${NOT_BEFORE_EXAMPLE}` };
  if (!s) return bad;
  // 短い書き方（時差なし）＝JST: YYYY-MM-DD[T ]HH[:mm[:ss]] か YYYY-MM-DD だけ（0時）
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2})(?::(\d{2})(?::(\d{2}))?)?)?$/);
  if (m) {
    const n = m.slice(1).map((x) => Number(x ?? 0));
    if (n[1] < 1 || n[1] > 12 || n[2] < 1 || n[2] > 31 || n[3] > 23 || n[4] > 59 || n[5] > 59) return bad;
    const ms = Date.UTC(n[0], n[1] - 1, n[2], n[3] - 9, n[4], n[5]);
    const back = new Date(ms + 9 * 3600_000);
    if (back.getUTCDate() !== n[2] || back.getUTCMonth() !== n[1] - 1) return bad; // 2月30日 等
    return { iso: new Date(ms).toISOString() };
  }
  // 時差付き（Z・+09:00 等）だけ Date.parse に任せる（時差の無い「ふつうの」字は上で JST として読む・それ以外は断る）
  if (/^\d{4}-\d{2}-\d{2}T\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(s) && Number.isFinite(Date.parse(s))) return { iso: new Date(Date.parse(s)).toISOString() };
  return bad;
}

// ─── 関所の時間 ───────────────────────────────────────────────────────────
const jstHM = (d: Date) => { const j = new Date(d.getTime() + 9 * 3600_000); return { h: j.getUTCHours(), dow: j.getUTCDay() }; };
/** DeepSeek の安い時間（平日 JST 10〜13・15〜19 は2倍＝流さない） */
export function cheapNow(d = new Date()): boolean { const { h, dow } = jstHM(d); if (dow === 0 || dow === 6) return true; return !((h >= 10 && h < 13) || (h >= 15 && h < 19)); }
/**
 * 2026-11-26 作業員L（統括役の決め・今月の手元の DeepSeek $381 のうち昼の試験 $161 が晩の関所の外だった）: DeepSeek の試験は JST 8〜22時は流さない（22時まで待たせる）。
 *   流してよい物: tsc／tsc-remote・AI を呼ばない読むだけ（cmd の readOnly）・OpenAI で流す試験（竹内さんが昼に許した物＝ブレインか書き手が openai）・依頼に dayOk（統括役が付ける）。
 *   止める EXAM_DAY_HOLD=off。返すのは止める理由（流してよければ null）
 */
export function examDayHoldWhy(j: { runner?: string; readOnly?: boolean; dayOk?: boolean; env?: Record<string, string> } | null | undefined, d = new Date(), env: Record<string, string | undefined> = {}): string | null {
  if ((env.EXAM_DAY_HOLD ?? "").trim().toLowerCase() === "off") return null;
  if (!j || j.dayOk) return null;
  if (j.runner === "tsc" || j.runner === "tsc-remote") return null;
  if (j.runner === "cmd" && j.readOnly) return null;
  const je = j.env ?? {};
  if (["EXAM_BRAIN_PROVIDER", "EXAM_WRITER_PROVIDER"].some((k) => String(je[k] ?? "").trim().toLowerCase() === "openai")) return null;
  const { h } = jstHM(d);
  return h >= 8 && h < 22 ? "昼（JST 8〜22時）は DeepSeek の試験を流さない（22時から・昼に流すなら統括役が --day-ok・止める EXAM_DAY_HOLD=off）" : null;
}
/** 本数の上限（JST 9〜22 は1本・それ以外は2本） */
export function maxExamsNow(d = new Date()): number { const { h } = jstHM(d); return h >= 9 && h < 22 ? 1 : 2; }
/**
 * 2027-01-01 作業員W2（台帳 #2196・#2117 の子・統括役 01/01 5時台「notBefore を過ぎて 6時間 tries 0 のまま」を流れの点検で赤に）: 依頼の時刻の関所が d に開いているか（純）。
 *   係の gate の時刻の関所と同じ順（保留・notBefore・tsc・読むだけ・夜だけ JST 22〜9・昼の DeepSeek・混雑の時間〔--urgent は通る〕）。PC の測り・本番の調子・上限の額は見ない
 *   （「長く待つ」が数えるのは、時刻の上では流れてよかった時間だけ）。gate の時刻の関所を変えたらここも直す（試験 queue-head-order が gate の字を見る）
 */
export function timeGatesOpenAt(j: { hold?: unknown; notBefore?: string; nightOnly?: boolean; runner?: string; readOnly?: boolean; dayOk?: boolean; urgent?: boolean; env?: Record<string, string> }, d: Date, env: Record<string, string | undefined> = {}): boolean {
  if (j.hold) return false;
  if (j.notBefore && d.getTime() < Date.parse(j.notBefore)) return false;
  if (j.runner === "tsc" || j.runner === "tsc-remote") return true;
  const { h } = jstHM(d);
  const night = h >= 22 || h < 9;
  if (j.runner === "cmd" && j.readOnly) return !j.nightOnly || night;
  if (j.nightOnly && !night) return false;
  if (examDayHoldWhy(j, d, env)) return false;
  return cheapNow(d) || !!j.urgent;
}

// ─── 本番の調子（2026-11-14 作業員F: 数えを軽く） ────────────────────────────
//   11/13 昼の DB 固まりの調べ: prodHealthy の count exact が cron_run_logs（21万行）を2分ごとに頭から読んでいた。
//   数えずに「上限＋1行まで」だけ読む。判断は「LLM の失敗＋cron の失敗 > 上限」のまま＝各々を上限＋1で止めても答えは同じ。
/** 本番の調子を見る間（既定 5分・EXAM_PROD_WATCH_MS で変える） */
export function prodWatchMs(env: Record<string, string | undefined> = process.env): number { const n = Number(env.EXAM_PROD_WATCH_MS); return Number.isFinite(n) && n >= 60_000 ? n : 300_000; }
/** 1つの数えで読む行の上限（上限＋1 読めば「上限を超えた」が分かる） */
export function prodHealthCap(max: number): number { return Math.max(1, Math.floor(max) + 1); }
/** 判断（純関数）。nl・nc は上限＋1で止めた数でも、止めない数でも同じ答え */
export function prodHealthVerdict(nl: number, nc: number, max: number): { ok: boolean; why: string } {
  return nl + nc > max ? { ok: false, why: `本番の失敗 直近10分 LLM ${nl}・cron ${nc}（上限 ${max}）` } : { ok: true, why: `本番の失敗 LLM ${nl}・cron ${nc}` };
}
/** service_role の鍵: 環境に無ければ .env.prod の行から（中身は表示しない）。無ければ "" */
export function serviceKeyFrom(env: Record<string, string | undefined>, readProdEnv: () => string | null): string {
  const e = String(env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (e && e !== "invalid") return e;
  const txt = readProdEnv();
  if (!txt) return "";
  const line = txt.split(/\r?\n/).find((x) => x.startsWith("SUPABASE_SERVICE_ROLE_KEY=")) ?? "";
  return line.slice("SUPABASE_SERVICE_ROLE_KEY=".length).trim().replace(/^"(.*)"$/, "$1");
}

// ─── 係の .env.local からサービスの鍵を読み直す（2026-12-23 W2・統括役の頼み・exam_runs が 12/15〜12/22 に0行）──────────
//   調べた事: 係（--run）は立ち上げた時の env（tsx --env-file=.env.local）しか読まない。12/15 03:35Z に3つの係が立ち上がった時、
//   exam-night の .env.local に SUPABASE_SERVICE_ROLE_KEY が無く、.env.prod も無い＝db() は公開の鍵・upsertExamRun は no_service_key で断った（12/15〜 183回）。
//   12/23 08:54 JST に鍵を入れ直し、08:55 に起こし直した1つ目の係（run.lock）は書けた（00:18Z w2-kbsit-tsc1）が、12/16 から動く2つ目の係
//   （run-remote-1・tsc だけを取る・待ちの行が「60秒ごと」）は鍵なしの env のまま＝その係が取った tsc の依頼は 00:04Z・00:33Z・00:54Z とも書けなかった。
//   決め: 鍵が env に無い（空・"invalid"）時だけ、係の .env.local の行を読み直す（中身は出さない）。env に鍵がある時は替えない
/** .env の文から1つの名前の値（同じ名前が2行あれば後の行＝node の --env-file と同じ・前後の引用符と \r を外す・export 付きも読む）。無ければ "" */
export function dotenvValueOf(text: string | null | undefined, name: string): string {
  let v = "";
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*export\s+/, "").trimStart();
    if (!line.startsWith(`${name}=`)) continue;
    v = line.slice(name.length + 1).trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1").trim();
  }
  return v;
}
/** 鍵の読み直し（純関数）: env に使える鍵があればそのまま（refreshed=false）・無ければ .env.local の文から（あれば refreshed=true）・どちらも無ければ key="" */
export function serviceKeyRefresh(env: Record<string, string | undefined>, readEnvFile: () => string | null): { key: string; refreshed: boolean } {
  const cur = String(env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (cur && cur !== "invalid") return { key: cur, refreshed: false };
  const v = dotenvValueOf(readEnvFile(), "SUPABASE_SERVICE_ROLE_KEY");
  return v && v !== "invalid" ? { key: v, refreshed: true } : { key: "", refreshed: false };
}
/** 係の名前（ログ・知らせ用）: --run は run・--run --remote は run-remote-<lane> */
export function runnerNameOf(argv: readonly string[]): string {
  if (!argv.includes("--remote")) return "run";
  const lane = argv.find((a) => a.startsWith("--lane="))?.slice("--lane=".length) ?? "1";
  return `run-remote-${/^[1-9]$/.test(lane) ? lane : "1"}`;
}
/** 鍵が無い時の知らせの文（係の名前・pid・立ち上げの時刻・どこに鍵を入れるか） */
export function serviceKeyMissingLine(runner: string, pid: number, startedAt: string | null, cwd: string): string {
  return `係（${runner}・pid ${pid}${startedAt ? `・立ち上げ ${startedAt.slice(0, 16)}Z` : ""}）にサービスの鍵（SUPABASE_SERVICE_ROLE_KEY）が無い＝試験の結果が exam_runs に残らず、弱い所も台帳に入らない。係の .env.local（${cwd}）に鍵を入れれば、次の回から係が読み直す（起こし直さなくてよい）`;
}

// ─── ① 早めの打ち切り ─────────────────────────────────────────────────────
//   brain-exam の合格は「その問題の回の過半数が合格」（passN*2 > n）。予定の回数 n のうち落ちた回 f が f*2 >= n になった時点で、その問題はもう合格できない。
//   前（main）で合格していた問題がそうなったら「悪化が確定」＝残りを回しても判断（悪化0か）は変わらない → 止める。
//   どの問題も合否が決まった（残りの回で変わらない）時も止める（残りは答えを変えない回＝無駄）。
//   ※ 行の score.pass は試験の中の採点。最後の集計（rescore）で変わる事がまれにある＝打ち切った後に --report で集計し直した数を正とする
export type RowLite = { id: string; rep: number; error?: string; score?: { pass?: boolean }; foreignMsgs?: number; pcMismatch?: string[]; path?: { code?: string | null } | null; /** 2026-12-02 その回で鍵が要る読みが欠けた数（brain-exam・無い行は古い答案） */ matGap?: number; at?: string };
/** 2026-12-02 作業員L 2代目（統括役の決め②・C の調べ「育つ材料の写しの控えなかった 42回」）: 前と今で、鍵が要る読みの欠け（統括の重点・近い番・書き手の手本）が違う問題か（純関数）。
 *  今の回に欠けがあって前に無い・前に欠けがあって今に無い＝材料の差。前の答案に印（matGap）が無い時は、今に欠けがあれば材料の差とみる。両方とも同じだけ欠けていれば比べは公平＝差にしない */
export function materialDiffOf(id: string, cur: readonly RowLite[], base: readonly RowLite[]): boolean {
  const c = cur.filter((r) => r.id === id), b = base.filter((r) => r.id === id);
  const cGap = c.some((r) => (r.matGap ?? 0) > 0);
  const bKnown = b.some((r) => typeof r.matGap === "number");
  const bGap = b.some((r) => (r.matGap ?? 0) > 0);
  return bKnown ? cGap !== bGap : cGap;
}
const materialDiffOn = () => (process.env.EXAM_MATERIAL_DIFF ?? "").trim().toLowerCase() !== "off";
/** 2026-11-04 作業員2の頼み: 混ざりの印のある回（他の問題の発言が混ざった・条件の行が回す前に違った）は、悪化とも合格とも数えない（brain-exam の混ざりの印と同じ見方） */
export function isMixedRow(r: RowLite): boolean { return (r.foreignMsgs ?? 0) > 0 || (r.pcMismatch ?? []).some((k) => k !== "他の問題の発言"); }
export type EarlyVerdict = { stop: "worse" | "settled" | null; why: string; worse: string[] };
/** flaky: 揺れる問題。11/03 指揮役: n7 で q015 の 3/4→2/4（1回の差）で全体を止めた → 揺れる問題は main の落ちる割合より2回以上多く落ちた時だけ止める（普通の問題は今の線） */
export function earlyVerdict(cur: RowLite[], base: RowLite[], planned: Record<string, number>, flaky: ReadonlySet<string> = new Set()): EarlyVerdict {
  const tally = (rows: RowLite[]) => { const m = new Map<string, { p: number; f: number }>(); for (const r of rows) { if (r.error || isMixedRow(r)) continue; const x = m.get(r.id) ?? { p: 0, f: 0 }; if (r.score?.pass) x.p++; else x.f++; m.set(r.id, x); } return m; };
  const c = tally(cur), b = tally(base);
  const basePass = (id: string) => { const x = b.get(id); return !!x && x.p * 2 > x.p + x.f; };
  /** main の落ちる割合を今の予定の回数に当てた「いつもの落ちる回数」 */
  const baseFails = (id: string, n: number) => { const x = b.get(id); return x && x.p + x.f ? (x.f / (x.p + x.f)) * n : 0; };
  const worse: string[] = [];
  let unsettled = 0;
  for (const [id, n] of Object.entries(planned)) {
    const x = c.get(id) ?? { p: 0, f: 0 };
    const failLocked = x.f * 2 >= n, passLocked = x.p * 2 > n;
    if (failLocked && basePass(id) && (!flaky.has(id) || x.f - baseFails(id, n) >= 2)) worse.push(id);
    if (!failLocked && !passLocked) unsettled++;
  }
  if (worse.length) return { stop: "worse", why: `前に合格していた ${worse.join(",")} が残りの回でも合格に届かない（悪化の確定）`, worse };
  if (Object.keys(planned).length && unsettled === 0) return { stop: "settled", why: "全部の問題の合否が決まった（残りの回は答えを変えない）", worse };
  return { stop: null, why: `決まっていない問題 ${unsettled}`, worse };
}

/** 最後の結果の悪化を「確かな悪化」と「揺れの範囲の差」に分ける（11/03 指揮役）:
 *  前に合格（過半数）で今は不合格の問題のうち、揺れる問題で、合格の回数の差が main の割合に当てて2回未満なら「揺れの範囲」 */
/** 2026-11-04 つなぎの芯の頼み: 今と前（基準）の両方で、失敗・混ざりの無い回が1つ以上ある問題（＝本当に比べた問題）。0 なら「悪化0」ではなく「比べられない」 */
export function comparedIds(cur: RowLite[], base: RowLite[]): string[] {
  const ok = (rows: RowLite[]) => new Set(rows.filter((r) => !r.error && !isMixedRow(r)).map((r) => r.id));
  const b = ok(base);
  return [...ok(cur)].filter((id) => b.has(id));
}
/** 2026-11-04 作業員1（統括役の了承 (b)）: 依頼の作業ツリーの brain-exam.ts が止める印を見ない（3e9a855 より前）時は、上限で止めても子が止まらず殺されて輪になる。
 *  その時は上限を延ばす（longMin・既定 120分）。behind＝依頼の作業ツリーの HEAD が origin/main より古い commit の数（分からなければ null） */
export function staleExamGuard(src: string, behind: number | null, maxMin: number, longMin: number): { maxMin: number; oldStop: boolean; laneOld: boolean; note: string } {
  const oldStop = !src.includes("stopAsked(");
  // 2026-11-04 (i): レーンの直し（取った会話を skip で渡す）が無い brain-exam.ts はレーンが全部 YUMA2 になる＝その依頼だけ1レーン
  const laneOld = !src.includes("skip: LANES");
  const laneNote = laneOld ? "古い brain-exam（レーンが同じ会話になる）・1レーンで回す" : "";
  const behindNote = behind != null && behind > 0 ? `作業ツリーが origin/main より ${behind}個古い` : "";
  if (!oldStop) return { maxMin, oldStop, laneOld, note: [laneNote, behindNote].filter(Boolean).join("・") };
  const m = maxMin > 0 ? Math.max(maxMin, longMin) : maxMin;
  return { maxMin: m, oldStop, laneOld, note: [`古い brain-exam（止める印を見ない）・上限を延ばした ${maxMin}→${m}分`, laneNote, behindNote].filter(Boolean).join("・") };
}
export function pathSameOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean { return (env.EXAM_WORSE_PATH_SAME ?? "").trim().toLowerCase() !== "off"; }
/** その問題の回が前も今も全部同じ道か（道の記録が無い回があれば false＝言い切らない） */
export function samePathAll(id: string, cur: RowLite[], base: RowLite[]): boolean {
  const codes = [...cur, ...base].filter((r) => r.id === id && !r.error && !isMixedRow(r)).map((r) => r.path?.code ?? null);
  return codes.length > 0 && codes.every((c) => c != null && c === codes[0]);
}
export function splitWorse(cur: RowLite[], base: RowLite[], flaky: ReadonlySet<string>): { sure: Array<{ id: string; why: string }>; flake: Array<{ id: string; why: string }>; material: Array<{ id: string; why: string }> } {
  const tally = (rows: RowLite[]) => { const m = new Map<string, { p: number; n: number }>(); for (const r of rows) { if (r.error || isMixedRow(r)) continue; const x = m.get(r.id) ?? { p: 0, n: 0 }; x.n++; if (r.score?.pass) x.p++; m.set(r.id, x); } return m; };
  const c = tally(cur), b = tally(base);
  const sure: Array<{ id: string; why: string }> = [], flake: Array<{ id: string; why: string }> = [], material: Array<{ id: string; why: string }> = [];
  for (const [id, x] of c) {
    // 2026-12-02 作業員L 2代目（統括役の頼み）: 正解が変わる前に採点した前の答え（取り置き）とは比べない（exam-answer-changed・q415 等）
    if (base.some((r) => r.id === id && scoredBeforeAnswerChange(id, r.at))) continue;
    const y = b.get(id);
    if (!y || !(y.p * 2 > y.n) || x.p * 2 > x.n) continue;
    const gap = (y.p / y.n) * x.n - x.p;
    // 2026-11-23 作業員N2（11/22 夜の確かな悪化9本のうち q094・q408・q446 は前も今も1回ずつ）: 分け方は変えず、1回ずつの比べには印だけ付ける（印を消す EXAM_WORSE_SINGLE_MARK=off）
    const single = y.n === 1 && x.n === 1 && (process.env.EXAM_WORSE_SINGLE_MARK ?? "").trim().toLowerCase() !== "off";
    const why = `合格 前 ${y.p}/${y.n} → 今 ${x.p}/${x.n}${single ? "（前も今も1回ずつ＝--repeat=3 で確かめる）" : ""}`;
    // 2026-11-15 作業員I（統括役の穴4: q091・q179・q021 等が悪化と出て良い直しを止める）: 揺れる問題で、道が前も今も全部の回で同じ＝違うのは判定（要点・依頼）の合否だけ
    //   → 揺れの範囲の差に入れる（道の確かな悪化は道の物差し pathRegressions で別に見る）。止める EXAM_WORSE_PATH_SAME=off
    if (flaky.has(id) && gap >= 2 && pathSameOn() && samePathAll(id, cur, base)) { flake.push({ id, why: `${why}（道は前も今も同じ・判定の揺れ）` }); continue; }
    // 2026-12-02 作業員L 2代目（統括役の決め②）: 前と今で鍵が要る読みの欠けが違う問題は「悪化」と言わず「材料の差」に分ける（止める EXAM_MATERIAL_DIFF=off）
    if (materialDiffOn() && materialDiffOf(id, cur, base)) { material.push({ id, why: `${why}（鍵が要る読みの欠けが前と今で違う）` }); continue; }
    (flaky.has(id) && gap < 2 ? flake : sure).push({ id, why });
  }
  return { sure, flake, material };
}

// ─── ③ 問題ごとの揺れで回数を決める ─────────────────────────────────────────
//   試験の揺れの記録（scripts/lib/exam-flake の観測・30日）から、同じ問題・同じモデルで答えが割れた問題を「揺れる」とみて回数を増やす。
//   揺れる問題は flakyReps（3〜6・既定 4）、それ以外は normal（既定 2）。依頼で名指しした揺れる問題（--flaky）も揺れる扱い。
/** 11/04 竹内さんの決定（使い回せる物は使い回す）: 揺れの記録で回数を決める＝安定（独立に3回以上同じ答え）は1回・分からないは normal・揺れるは flakyReps */
export function repsPlan(ids: string[], obsOf: (id: string) => FlakeObs[], o: { normal: number; flakyReps: number; forced?: string[]; model?: string; stableReps?: number; /** 2026-11-05 作業員1（作業員4の気付き・id のぶつかり）: 今の問題の中身の hash の候補（手元の problems.json から・出し切りの正解の差し替えの前後）。渡せば候補に当たる観測だけで揺れを決め、当たらなければ観測なし（別の問題の観測で回数を決めない）。渡さなければ前の形（一番新しい観測の hash） */ hashesOf?: (id: string) => string[] | null }): { reps: Record<string, number>; flaky: Array<{ id: string; why: string }>; stable?: string[] } {
  const fr = Math.min(6, Math.max(3, o.flakyReps));
  const reps: Record<string, number> = {}, flaky: Array<{ id: string; why: string }> = [], stable: string[] = [];
  for (const id of ids) {
    if (o.forced?.includes(id)) { reps[id] = fr; flaky.push({ id, why: "依頼で名指し" }); continue; }
    const obs = obsOf(id);
    // 一番新しい観測の問題の版・モデルで見る（問題を直した前の観測は数えない）
    const last = [...obs].filter((x) => !x.legacy && (!o.model || x.model.includes(o.model))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    const cands = o.hashesOf?.(id) ?? null;
    const want = cands ? cands.find((h) => obs.some((x) => x.problemHash === h)) ?? null : null;
    const v = last && (!cands || want) ? flakeVerdict(obs, { problemHash: want ?? last.problemHash, model: last.model }) : null;
    if (v?.verdict === "flaky") { reps[id] = fr; flaky.push({ id, why: v.why }); }
    else if (v?.verdict === "stable" && o.stableReps != null) { reps[id] = Math.max(1, o.stableReps); stable.push(id); }
    else reps[id] = o.normal;
  }
  return { reps, flaky, stable };
}

// ─── ④ 問題の選び（正解の組・場面の地図） ─────────────────────────────────────
//   --pick=types:型A,型B[@N] … spec の型（場面）ごとに N 問（既定 3・問題の番号の幅に散らして選ぶ）
//   --pick=gold           … 正解の組（scripts/parts-eval/gold-20.json の問題）
//   --pick=map            … 場面の地図（exam-queue/scene-map.json の {スイッチ: {types?, only?, perType?, repeat?}}）から
//   --pick=rag            … brain-exam の --select=rag に任せる（直した差分から関係する問題）
//   どれも --only と足し合わせる（重なりは1つ）
export type SpecLite = { id: string; type: string };
export type SceneMap = Record<string, { types?: string[]; only?: string[]; perType?: number; repeat?: number }>;
export function spreadPick<T>(xs: T[], n: number): T[] { if (xs.length <= n) return xs; const out: T[] = []; for (let i = 0; i < n; i++) out.push(xs[Math.floor((i * xs.length) / n)]); return out; }
export function pickProblems(pick: string, spec: SpecLite[], o: { golds?: string[]; map?: SceneMap; switchName?: string; only?: string[] }): { ids: string[]; selectRag: boolean; repeat?: number; why: string } {
  const only = o.only ?? [];
  const uniq = (xs: string[]) => [...new Set(xs)];
  const byTypes = (types: string[], per: number) => types.flatMap((t) => spreadPick(spec.filter((p) => p.type === t).map((p) => p.id), per));
  if (!pick) return { ids: only, selectRag: false, why: "--only のまま" };
  if (pick === "rag") return { ids: only, selectRag: true, why: "brain-exam --select=rag" };
  if (pick === "gold") return { ids: uniq([...only, ...(o.golds ?? [])]), selectRag: false, why: `正解の組 ${o.golds?.length ?? 0}問` };
  if (pick.startsWith("types:")) {
    const [ts, per] = pick.slice(6).split("@");
    const types = ts.split(",").filter(Boolean);
    const unknown = types.filter((t) => !spec.some((p) => p.type === t));
    if (unknown.length) throw new Error(`spec に無い型: ${unknown.join(",")}（有る型: ${uniq(spec.map((p) => p.type)).join(",")}）`);
    return { ids: uniq([...only, ...byTypes(types, Number(per || 3))]), selectRag: false, why: `型 ${types.join(",")} を ${Number(per || 3)}問ずつ` };
  }
  if (pick === "map") {
    // スイッチが複数（,）の依頼は、地図にある名の項目を足し合わせる（型・名指しは和・数と回数は大きい方）
    const names = String(o.switchName ?? "").split(/[,\s]+/).filter(Boolean);
    const es = names.map((n) => o.map?.[n]).filter((x): x is NonNullable<typeof x> => !!x);
    const e = o.switchName && o.map?.[o.switchName] ? o.map[o.switchName] : es.length ? { types: uniq(es.flatMap((x) => x.types ?? [])), only: uniq(es.flatMap((x) => x.only ?? [])), perType: Math.max(1, ...es.filter((x) => x.types?.length).map((x) => x.perType ?? 3)), repeat: es.some((x) => x.repeat) ? Math.max(...es.map((x) => x.repeat ?? 0)) : undefined } : undefined;
    if (!e) throw new Error(`場面の地図にスイッチ ${o.switchName} が無い（exam-queue/scene-map.json に {"${o.switchName}": {"types": [...], "only": [...]}} を足す）`);
    return { ids: uniq([...only, ...(e.only ?? []), ...byTypes(e.types ?? [], e.perType ?? 3)]), selectRag: false, repeat: e.repeat, why: `場面の地図（${(e.types ?? []).join(",") || "-"}・${(e.only ?? []).length}問）` };
  }
  throw new Error(`--pick=${pick} は無い（types:型@N ／ gold ／ map ／ rag）`);
}

// ─── ② 入れる順番の表（release-order.md）への書き戻し ───────────────────────────
//   スイッチの列にそのスイッチ名がある行の「状態」（最後の列）を結果に置き換える。行が無ければ表はそのまま（changed=false）
export function updateReleaseOrder(md: string, switchName: string, status: string): { md: string; changed: boolean } {
  if (!switchName) return { md, changed: false };
  const lines = md.split(/\r?\n/);
  const eol = md.includes("\r\n") ? "\r\n" : "\n";
  let changed = false;
  const hdr = lines.findIndex((l) => /^\|.*スイッチ.*\|.*状態.*\|\s*$/.test(l));
  if (hdr < 0) return { md, changed: false };
  const cols = lines[hdr].split("|").map((s) => s.trim());
  const swCol = cols.indexOf("スイッチ"), stCol = cols.indexOf("状態");
  const safe = status.replace(/\|/g, "／").replace(/\r?\n/g, " ");
  for (let i = hdr + 2; i < lines.length && lines[i].startsWith("|"); i++) {
    const cells = lines[i].split("|");
    if (cells.length <= Math.max(swCol, stCol)) continue;
    // 2026-12-24 作業員W2（W1 の正規表現の \ の抜けの見張り・統括役の頼み）: 前は /[,s]+/ で、空白で切らず小文字の s で切っていた（"A B" は1つの名のまま・s を含む名は割れる）
    //   12/25 夜に今の main の上で作り直した（11936c4cc の残り・compose-gold の2行は d65d04e8f で main に入っていた）
    if (!switchName.split(/[,\s]+/).filter(Boolean).some((n) => cells[swCol].includes(n))) continue;
    cells[stCol] = ` ${safe} `;
    lines[i] = cells.join("|");
    changed = true;
  }
  return { md: lines.join(eol), changed };
}

// ─── 2026-11-04 統括役（竹内さん「何で詰まるのか原因を調べて改善する」）: 大きい1本が後ろを全部待たせていた（grp-reply 2時間・grpb-after 2時間超×2） ─────
//   (a) 小さい依頼（問題数×回数）を先に。同じ大きさは先に入った順。4時間以上待った依頼は大きさを見ない（大きい物がずっと後ろにならない）。priority（小さいほど先・既定 5）で上書き
//   (b) 1本の時間の上限（既定 40分・依頼の maxMin で上書き）＝ exam-conductor.ts で止めて途中までの結果を出し、残りを分けた依頼にする（remainingIds）
//   (c) 1本の問題数の上限（12問）を超える依頼は足す時に分ける（splitIds）
/**
 * 2026-12-03 作業員A（統括役の頼み・a-acksearch-1202-p2 が 8回続けて 40分で切れ・毎回 0/3問のまま「残りを分けた依頼」で積み直されて空回り＝$0.26×8・晩の8枠）:
 *   (b) の分けた依頼は「進んだ（解けた問題が1問でもある）」前提だった。1問も解けずに切れた依頼を同じ問題のまま積み直すと、同じ所で止まり続ける。
 *   決め: 1問も解けずに切れた（rest が依頼の問題の全部）回が続けて limit 回（既定 2）になったら積み直さず、依頼した人に知らせる（原因を調べる番）。
 *   進んだ回（rest が減った）は今まで通り分けて積む・数え（zeroSplits）は 0 に戻す。止める EXAM_SPLIT_ZERO_STOP=off（既定 off＝今まで通り何度でも積む）
 */
export function examSplitZeroStopOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-24 作業員W2（#1606 の空振り）: 30日の鎖4つで空回り7本を止め、止めた後に進んだ鎖は0 ⇒ 既定 on（=off か傘 EXAM_QUEUE_USABLE=off で止める）
  return underUsable("EXAM_SPLIT_ZERO_STOP", env);
}
export function splitAfterTimeout(o: { only: ReadonlyArray<string>; rest: ReadonlyArray<string>; zeroSplits?: number; limit?: number; on?: boolean }): { requeue: boolean; zeroSplits: number; why: string } {
  const total = new Set(o.only.filter(Boolean)).size;
  const noProgress = o.rest.length > 0 && total > 0 && o.rest.length >= total;
  const zero = noProgress ? (o.zeroSplits ?? 0) + 1 : 0;
  if (!o.rest.length) return { requeue: false, zeroSplits: 0, why: "残り無し" };
  const limit = Math.max(1, o.limit ?? 2);
  if ((o.on ?? examSplitZeroStopOn()) && zero >= limit) return { requeue: false, zeroSplits: zero, why: `同じ ${total}問が ${zero}回続けて 1問も解けずに時間の上限で切れた＝積み直さない（同じ所で止まる・原因を調べる番）` };
  return { requeue: true, zeroSplits: zero, why: noProgress ? `1問も解けずに切れた（続けて ${zero}回）` : "進んだ所までを集計・残りを分ける" };
}

export type JobSizeLite = { runner?: string; only?: string; repeat?: number; cmds?: string[]; createdAt: string; priority?: number };
export function jobSize(j: JobSizeLite): number {
  if (j.runner === "cmd") return (j.cmds?.length ?? 1) * 10;
  if (j.runner === "tsc" || j.runner === "tsc-remote") return 0;
  const n = (j.only ?? "").split(",").filter(Boolean).length || 30;
  return n * Math.max(1, j.repeat ?? 1);
}
export const AGE_NO_SIZE_MS = 4 * 3600_000;
/**
 * 2026-11-18 作業員H（11:10 に係が落ちた: 依頼 k1118-sizejudge-tsc1 の createdAt が数（ミリ秒）で、localeCompare が TypeError）:
 *   依頼の createdAt は ISO の文字の約束だが、手で書いた依頼・別の台本の依頼で数や空が入っても係を止めない。数は ISO に直し、読めない物は空の文字（並びの最後）
 */
export function createdAtIso(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) { try { return new Date(v).toISOString(); } catch { return ""; } }
  return "";
}
/**
 * 2026-11-21 作業員H（統括役の頼み・M の5本が2日間一度も流れず後から積んだ依頼が先に流れた）: 順番は priority だけで決まっていて、
 *   既定（5）で積んだ依頼は、後から -2〜-5 で積まれる依頼がある限り永遠に回ってこなかった（M1119-* 4本・M1120-combo-sendtpl・どれも priority 5）。
 *   待った時間で priority を下げる（6時間ごとに -1・上限なし）＝古い依頼もいつかは先頭に来る。止める EXAM_JOB_AGING=off
 */
export const JOB_AGING_STEP_MS = 6 * 3600_000;
export const JOB_LONG_WAIT_MS = 24 * 3600_000;
export function jobAgingOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.EXAM_JOB_AGING ?? "").trim().toLowerCase() !== "off";
}
/** 待った時間を足した priority（小さいほど先） */
export function effectivePriority(j: Pick<JobSizeLite, "priority" | "createdAt">, nowMs: number = Date.now(), on: boolean = jobAgingOn()): number {
  const p = j.priority ?? 5;
  if (!on) return p;
  const t = Date.parse(createdAtIso(j.createdAt as unknown));
  if (!Number.isFinite(t)) return p;
  return p - Math.max(0, Math.floor((nowMs - t) / JOB_AGING_STEP_MS));
}
/** 長く待っている（24時間以上）か。知らせる線 */
export function longWaiting(j: Pick<JobSizeLite, "createdAt">, nowMs: number = Date.now()): boolean {
  const t = Date.parse(createdAtIso(j.createdAt as unknown));
  return Number.isFinite(t) && nowMs - t >= JOB_LONG_WAIT_MS;
}
export function compareJobs(a: JobSizeLite, b: JobSizeLite, nowMs: number = Date.now()): number {
  const pa = effectivePriority(a, nowMs), pb = effectivePriority(b, nowMs);
  if (pa !== pb) return pa - pb;
  const ca = createdAtIso(a.createdAt as unknown), cb = createdAtIso(b.createdAt as unknown);
  const sa = nowMs - Date.parse(ca) >= AGE_NO_SIZE_MS ? 0 : jobSize(a);
  const sb = nowMs - Date.parse(cb) >= AGE_NO_SIZE_MS ? 0 : jobSize(b);
  if (sa !== sb) return sa - sb;
  if (!ca !== !cb) return ca ? -1 : 1; // 読めない createdAt は後ろへ
  return ca.localeCompare(cb);
}
export const JOB_MAX_PROBLEMS = 12;
/** 問題の id を12問ずつに分ける（揺れる問題は入っている側に付ける） */
export function splitIds(ids: string[], max: number = JOB_MAX_PROBLEMS): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += max) out.push(ids.slice(i, i + max));
  return out.length ? out : [[]];
}
/** 時間の上限で止めた時に、予定の回数まで流し終わっていない問題 */
export function remainingIds(planned: Record<string, number>, rows: RowLite[]): string[] {
  const done = new Map<string, number>();
  for (const r of rows) if (!r.error) done.set(r.id, (done.get(r.id) ?? 0) + 1);
  return Object.entries(planned).filter(([id, n]) => (done.get(id) ?? 0) < n).map(([id]) => id);
}

/**
 * 2026-11-05 作業員1（統括役の指示・11/04 夜に手で分けた形を係で）: 依頼の大きさから時間を見積もり、上限に収まらない依頼は足す時に分ける。
 *   見積もり: 回数（問題ごとの reps・揺れる問題は多い）× 前と今の2（前が取り置き済みでも多めに見る）÷（1レーン 1時間に約60回 × レーン）＋ 下見 20分×15問ごと。
 *   古い作業ツリー（止める印・レーンの直しが無い）は1レーン。分ける時は重い問題から軽い塊へ入れて重さをそろえる（12問は今まで通りの上限）。
 */
export function estimateJobMin(ids: ReadonlyArray<string>, reps: Readonly<Record<string, number>>, o: { lanes: number; runsPerHourPerLane?: number; overheadPer15Min?: number }): number {
  const runs = ids.reduce((s, id) => s + (reps[id] ?? 2), 0) * 2;
  const rate = (o.runsPerHourPerLane ?? 60) * Math.max(1, o.lanes);
  return Math.round((runs / rate) * 60 + (o.overheadPer15Min ?? 20) * Math.ceil(ids.length / 15));
}
export function splitByTime(ids: ReadonlyArray<string>, reps: Readonly<Record<string, number>>, o: { lanes: number; maxMin: number; targetMin?: number; maxProblems?: number; runsPerHourPerLane?: number }): string[][] {
  const maxP = o.maxProblems ?? JOB_MAX_PROBLEMS;
  const target = Math.max(20, Math.min(o.targetMin ?? 70, Math.floor(o.maxMin * 0.8)));
  const total = estimateJobMin(ids, reps, o);
  let n = Math.max(Math.ceil(total / target), Math.ceil(ids.length / maxP), 1);
  for (; n <= ids.length; n++) {
    const parts: Array<{ ids: string[]; w: number }> = Array.from({ length: n }, () => ({ ids: [], w: 0 }));
    for (const id of [...ids].sort((a, b) => (reps[b] ?? 2) - (reps[a] ?? 2))) {
      const p = parts.filter((x) => x.ids.length < maxP).reduce((m, x) => (x.w < m.w ? x : m));
      p.ids.push(id); p.w += reps[id] ?? 2;
    }
    const ok = parts.every((p) => estimateJobMin(p.ids, reps, o) <= target || p.ids.length <= 1);
    if (ok || n === ids.length) return parts.filter((p) => p.ids.length).map((p) => ids.filter((x) => p.ids.includes(x)));
  }
  return [ [...ids] ];
}

/**
 * 2026-11-05 作業員1（弱い所 id 293・統括役の指示）: 止めた回の片付け先を、この回の出力から全部拾う。
 *   1本の回は「テストの会話: YUMA3（…）」、レーンの回は「レーン（…）: 4本 YUMA2（…・線 scripts/.replay-out/brain-exam-floor-<label>-yuma2.json）・…」。
 *   main の子（前を作る・label が main- で始まる）の行も同じ出力に出る＝その label・会話も拾う（子の置き場は brain-exam-main）。
 *   旧は「テストの会話:」の最後の1本だけを見て、レーンの回は「読めない」で片付けなかった（殺された回の行が残り、次の回が「他の問題の発言」で回し直す）。
 */
export function cleanupTargets(outText: string, label: string): Array<{ conv: string; label: string; child: boolean }> {
  const out = new Map<string, { conv: string; label: string; child: boolean }>();
  for (const m of outText.matchAll(/(YUMA\d+)（[0-9a-f]{6,}・線 scripts\/\.replay-out\/brain-exam-floor-(.+?)-yuma\d+\.json）/g)) {
    const lb = m[2];
    out.set(`${lb}|${m[1]}`, { conv: m[1], label: lb, child: lb !== label && /^main-/.test(lb) });
  }
  for (const m of outText.matchAll(/テストの会話: (YUMA\d+)（[^\n]*?線 scripts\/\.replay-out\/brain-exam-floor-(.+?)(?:-yuma\d+)?\.json/g)) {
    out.set(`${m[2]}|${m[1]}`, { conv: m[1], label: m[2], child: m[2] !== label && /^main-/.test(m[2]) });
  }
  if (!out.size) { const c = [...outText.matchAll(/テストの会話: (YUMA\d+)（/g)].pop()?.[1]; if (c) out.set(`${label}|${c}`, { conv: c, label, child: false }); }
  return [...out.values()];
}

/** 2026-11-05 作業員1（作業員3の気付き）: vercel inspect の出力から組み立ての状態（READY・ERROR・BUILDING 等）。読めなければ null */
/** 2026-11-06 作業員1: vercel inspect の出力（表は stderr・stdout は空のことがある）を1つの文に。spawnSync の結果をそのまま渡す */
export function inspectOutputText(r: { stdout?: Buffer | string | null; stderr?: Buffer | string | null } | null | undefined): string {
  return `${String(r?.stdout ?? "")}\n${String(r?.stderr ?? "")}`;
}
export function remoteDeployState(text: string): "READY" | "ERROR" | "CANCELED" | "BUILDING" | "QUEUED" | null {
  const m = String(text ?? "").match(/status\s*[●•]?\s*(Ready|Error|Canceled|Building|Queued|Initializing)/i);
  if (!m) return null;
  const v = m[1].toLowerCase();
  return v === "ready" ? "READY" : v === "error" ? "ERROR" : v === "canceled" ? "CANCELED" : v === "queued" ? "QUEUED" : "BUILDING";
}

// ─── 2026-11-05 作業員4（竹内さん KB P1 95f492fc ⑤・統括役「2つに分ける」）: 危ない所の見張りの手元の分を夜1回 ─────────────
//   本番の分（DB・LP）は Vercel の cron /api/cron/hazard-audit-db。手元の分（作業ツリー・node_modules のリンク・試験の係のログ・git・手元の problems.json）は
//   2つ目の流す役（--run --remote・PC で常に動いている）が、JST の日ごとに1回、夜（既定 JST 3時台以降・9時前）に scripts/hazard-audit.ts --save を回す。
/** 今夜の見張りを回す時か: その JST の日にまだ回していない・JST の時が from〜to（既定 3〜9時）の間 */
export function hazardAuditDue(lastJstDay: string | null, now: Date = new Date(), fromHour = 3, toHour = 9): { due: boolean; day: string } {
  const j = new Date(now.getTime() + 9 * 3600_000);
  const day = j.toISOString().slice(0, 10), h = j.getUTCHours();
  return { due: lastJstDay !== day && h >= fromHour && h < toHour, day };
}

/**
 * 2026-11-20 作業員H（作業員M の頼み・AIX の2通目の系統の前と今を比べる道）: 依頼の --after-aix-draft=<none|hint> を読む（純関数）。
 *   none＝AIX を送った後の返信の下書きを指定なしで作る／hint＝自動の下書き（afterAixDraftHint）。無い・空は付けない（今まで通り）。違う値は error
 */
export function parseAfterAixDraft(v: string | null | undefined): { value: "none" | "hint" | null } | { error: string } {
  const s = String(v ?? "").trim();
  if (!s) return { value: null };
  if (s === "none" || s === "hint") return { value: s };
  return { error: `--after-aix-draft=${s} は無い（none か hint）` };
}
/** 依頼から brain-exam に渡す引数（付けていない依頼は空＝今までの argv のまま）。前（main）の子にも childArgs でそのまま渡る */
export function afterAixDraftArgv(j: { afterAixDraft?: string | null }): string[] {
  return j.afterAixDraft === "none" || j.afterAixDraft === "hint" ? [`--after-aix-draft=${j.afterAixDraft}`] : [];
}

// ─── 最後の Claude の確かめの回数（2026-12-05 作業員L 2代目・統括役の頼み） ───────────────
//   12/04 の晩、Claude の確かめ4組（依頼は repeat=1・5〜6問＝12回以内）が、係の揺れの回数（揺れる問題×4）と夜の基準の回数
//   （NIGHT_BASE_REPEAT）で --repeat=4 に上がり、brain-exam の「最後の Claude は20回まで」の止めで前も今も 0回で落ちた（比べられない）。
//   LLM_TEST_FINAL_CLAUDE=1 の依頼は、揺れ・安定・夜の基準で回数を変えず依頼の repeat のまま回す（test_protocol_brain の「場面ごとに1〜2回」）。
export const FINAL_CLAUDE_MAX_CALLS = 20; // brain-exam の --allow-many-claude の線と同じ
export function isFinalClaudeEnv(env?: Record<string, string> | null): boolean { return String(env?.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1"; }
/** Claude の確かめの回数の計画: 全問 依頼の repeat（1以上）・--repeat も同じ・Claude の呼び出し数（問題×回×ブレインの回数）が20を超えるかも返す */
export function finalClaudeRunPlan(ids: string[], repeat: number, callsPer = 2): { reps: Record<string, number>; repeatArg: number; calls: number; over: boolean } {
  const r = Math.max(1, Math.floor(Number(repeat) || 1));
  const calls = ids.length * r * callsPer;
  return { reps: Object.fromEntries(ids.map((id) => [id, r])), repeatArg: r, calls, over: calls > FINAL_CLAUDE_MAX_CALLS };
}
