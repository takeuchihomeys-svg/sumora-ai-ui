// scripts/lib/night-side-lane.ts — 晩の費用0の仕事の後ろの長い段を、試験と並べて流す道（2027-01-02 作業員W2・統括役 01/02 15時台の頼み）
//
// 統括役 01/02 の見つけた事: 晩の費用0の仕事は試験と同じ係の輪で1本ずつ spawnSync で流れ、その間は試験が1本も始まらない
//   （段の秒の和 12/26 103分 → 01/01 161分・鎖の始まりから終わりまで 01/01 は 22:12〜01:24 の192分・試験の1本目 01:45）。
//   鎖の一番後ろの2段（RAG の効きの数 29〜31分・全部の試験を1回 40分）は試験の材料を作らないのに、この2つを待つために試験が約70分遅れていた。
//
// 理解の書面（決まり8・直す前）:
//   ①形: 順に行う手の鎖（晩の費用0の仕事）から後ろの2段を外し、「並べて流す道」に移す。道の中は順に行う手（RAG → 全部の試験・2本は同時に流さない＝
//     今の鎖と同じ順・同じメモリの重なり）。試験の列とは合流しない（朝の点検が同じ置き場を読む所が合流点）。分かれ道ではない。
//   ②前提: 前＝鎖の同期の段が全部終わった所（試験の材料を書く段＝問題集の欄・書き手の札・近さの選びは全部この前のまま）。
//     後＝朝の点検（night-out/<晩>/<段>.txt・all-tests-night.json・quality_daily rag:*・改善の流れの点検の night_zero_cost_jobs）が今と同じ物を読む。
//     入口＝鎖の後（その晩に1回・晩の鍵 nightKeyOf）・出口＝night-out の1枚と係の log の1行（今と同じ頭「晩の費用0の仕事・<段>: 済み・N秒・…」）。
//     例外: 空きメモリが足りない（待つ → NIGHT_SIDE_HOLD_MIN 分で新しい試験を始めずに待つ → 最長 NIGHT_SIDE_HOLD_MAX_MIN 分で試験を止めるのをやめる →
//     締めの時刻で諦める・訳を night-out と log に残す）／係の起動し直し（前の係の子が生きていれば見届ける・死んでいれば1回だけ流し直す）／
//     2つの係（晩ごとの鍵のファイルで1つだけ）／朝までに終わらない（段の上限で終わる見込みが締めを越える段は始めない・上限を越えた子は止める）。
//   ③入れ物: 今の鎖は1列の spawnSync＝並べる形を表せない → 段の並びを「鎖」と「並べる」に分ける関数（splitNightSteps・台本の名の一覧で選ぶ）を先に作る。
//     係の輪は1本＝並べる段の子は出力をファイルへ（親が spawnSync で止まっていても子は止まらない）・終わりは close の callback で受ける・始めるのは 60秒の時計と
//     輪の合間（新しい試験を取る前）。流れの点検の名簿の並び（鎖の順）も、並べた晩は「鎖 → 並べた段」にそろえる（rosterInRunOrder）。
//   ④言い直し: 後ろの2段は試験の入力を作らないので試験を待たせる訳が無い。並べても朝に読む物は同じ所に同じ形で出す。PC は 7.8GB なので空きを見てから始め、
//     足りなければ試験を止めて待つのは最長30分まで（今より悪くしない）。止める NIGHT_SIDE_LANE=off（今まで通り鎖の中で spawnSync）。
//
// 選んだ形（統括役の案＝lane 1〔REMOTE_ONLY の係〕に渡す、との比べ）: 同じ係の中で並べる（lane 1 は使わない）。訳:
//   (1) lane 1 の依頼は流す前に exam-night を origin/main へ早送りする（runJob → syncExamWorktree）＝main の係の試験の最中に早送りが入る（12/27 に2回あった形）。
//   (2) lane 1 の cmd の依頼は night-out/<晩>/<段>.txt と「晩の費用0の仕事・」の log の行を書かない＝朝の点検（NIGHT_JOBS・night_zero_cost_jobs）が読む物が変わる。
//   (3) lane 1 の依頼は試験の env（jobBaseEnv・LLM_TEST_MODE 等）で流れる＝鎖の env（係の env＋.env.local）と違う（RAG は本物の埋め込みの鍵と DB の鍵を読む）。
//   (4) 読むだけの依頼は関所でメモリを見ない＝③の空きの線を1か所に置けない。同じ係の中なら、鎖と同じ env・cwd・出力の置き場・log のまま子を非同期にするだけで済む。
//   並べると、main の係の試験の前の早送りが全部の試験の最中に入りうる（全部の試験は40分の間に子を1本ずつ起こす）＝子が流れている間は作業ツリーの git の置き場に
//   「早送りを待つ印」を置く（scripts/lib/exam-worktree-sync.ts の setSyncHold・別の係の早送りも同じ印を見る・止める EXAM_SYNC_SIDE_HOLD=off）。
import { spawn as nodeSpawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import { nightKeyOf } from "./exam-night-jobs";
import { nightOutNameOf } from "./night-out";
import { NIGHT_CHAIN_TIMES_FILE, type ChainTimesRow } from "./night-chain-times";
export { NIGHT_CHAIN_LINE_MIN, NIGHT_CHAIN_TIMES_FILE, chainTimesRowOf, nightChainVerdict, rosterInRunOrder, type ChainTimesRow } from "./night-chain-times";

type Env = Record<string, string | undefined>;
export type NightStep = { name: string; args: string[]; timeoutMin: number };
/** 並べる段の決め: script＝鎖の名簿の args[0]・lineMb＝試験と並べて始める空きの線・floorMb＝輪の合間（この係の試験が流れていない時）に始める下限・
 *  db＝始める前に DB の読みの区切り（paceNightDb）を見る */
export type SideSpec = { script: string; lineMb: number; floorMb: number; db: boolean; why: string };

export const NIGHT_SIDE_LANE_ENV = "NIGHT_SIDE_LANE";
/** 並べて流す段（この順に1本ずつ＝今の鎖の順）。線の訳:
 *  RAG の効きの数: 最大の RSS 約 400MB（W1 12/30 の手の1回）＋試験の関所の線 1000MB（EXAM_MIN_FREE_MB）＝1500MB あれば並べても試験が始められる。下限は台本の中の関所と同じ 500MB
 *  全部の試験: 子は1本ずつ・上限 1536MB（--heap の既定）。多くは数百MB＝1800MB あれば並べても試験の関所の 1000MB が残る。下限は試験の関所と同じ 1000MB（今は関所なしで流している）
 *  DB: RAG は DB の要求 約7,100本（db-throttle の待ち込み）＝鎖と同じく始める前に区切りを見る。全部の試験は DB 0（偽の宛先）＝見ない */
export const NIGHT_SIDE_SPECS: readonly SideSpec[] = [
  { script: "scripts/audit-rag-quality.ts", lineMb: 1500, floorMb: 500, db: true, why: "RAG の効きの数（約30分・DB 約7,100本・埋め込み 約 $0.04）" },
  { script: "scripts/all-tests-night.ts", lineMb: 1800, floorMb: 1000, db: false, why: "全部の試験を1回（約40分・LLM 0・DB 0）" },
];
/** 空きが線に届かないまま待つ分（これを越えたら新しい試験を始めずに待つ・NIGHT_SIDE_HOLD=off なら試験は止めない） */
export const NIGHT_SIDE_HOLD_MIN_DEFAULT = 20;
/** 試験を止めて待つのはこの分まで（越えたら試験を止めるのをやめ、締めまで空きを待つ＝一晩じゅう試験を止めない） */
export const NIGHT_SIDE_HOLD_MAX_MIN_DEFAULT = 30;
/** 締め: 晩の翌朝のこの時刻（JST）までに段の上限で終わらない段は始めない（朝の1枚 06:30 とその前の早送りの前に出力をそろえる） */
export const NIGHT_SIDE_CUT_HOUR_DEFAULT = 6;
/** 係の起動し直しの後、前の子の pid が生きて見えても、始めてから 上限＋この分 を過ぎたら止める（Windows は pid を使い回す） */
export const NIGHT_SIDE_GRACE_MIN = 15;
/** 流し直しは1回まで（途中で落ちた・起動に失敗した時） */
export const NIGHT_SIDE_MAX_TRIES = 2;
/** 鍵のファイルの鼓動がこの分より古ければ、持ち主の pid が生きて見えても取る（pid の使い回し） */
export const NIGHT_SIDE_LOCK_STALE_MIN = 90;
/** 鍵のファイルの鼓動を書き直す間（分） */
export const NIGHT_SIDE_BEAT_MIN = 5;
/** 0xC0000142＝子の起動に失敗（係の起動し直し・資源の不足）・鎖の spawnFails と同じ番号 */
export const SPAWN_FAIL_STATUS = 3221225794;
export const NIGHT_SIDE_STATE_FILE = "side-lane.json";
export const NIGHT_SIDE_LOCK_FILE = "side-lane.lock";

export function nightSideOn(env: Env = {}): boolean {
  return String(env[NIGHT_SIDE_LANE_ENV] ?? "").trim().toLowerCase() !== "off";
}
const numEnv = (env: Env, k: string, d: number): number => { const v = String(env[k] ?? "").trim(); const n = Number(v); return v !== "" && Number.isFinite(n) && n >= 0 ? n : d; };
export const nightSideHoldMin = (env: Env = {}): number | null => (String(env.NIGHT_SIDE_HOLD ?? "").trim().toLowerCase() === "off" ? null : numEnv(env, "NIGHT_SIDE_HOLD_MIN", NIGHT_SIDE_HOLD_MIN_DEFAULT));
export const nightSideHoldMaxMin = (env: Env = {}): number => numEnv(env, "NIGHT_SIDE_HOLD_MAX_MIN", NIGHT_SIDE_HOLD_MAX_MIN_DEFAULT);
const scriptOf = (st: { args: readonly string[] }) => String(st.args[0] ?? "").replace(/\\/g, "/");

/** 鎖の名簿を「鎖（今まで通り spawnSync）」と「並べる（この道）」に分ける（純）。並べる段は名簿の順のまま・一覧の名が名簿に無い時は missing（名を変えたか外した） */
export function splitNightSteps<T extends NightStep>(steps: readonly T[], env: Env = {}, specs: readonly SideSpec[] = NIGHT_SIDE_SPECS): { chain: T[]; side: Array<T & { spec: SideSpec }>; missing: string[] } {
  if (!nightSideOn(env)) return { chain: [...steps], side: [], missing: [] };
  const specOf = (st: T) => specs.find((s) => scriptOf(st) === s.script) ?? null;
  const chain: T[] = [], side: Array<T & { spec: SideSpec }> = [];
  for (const st of steps) { const sp = specOf(st); if (sp) side.push({ ...st, spec: sp }); else chain.push(st); }
  const missing = specs.filter((s) => !steps.some((st) => scriptOf(st) === s.script)).map((s) => s.script);
  return { chain, side, missing };
}
/** 名簿で並べる段より後ろにある鎖の段の名（純）。並べると、これらは並べる段より先に流れる＝並べる段の出力を読む段があってはいけない（試験が構造で止める） */
export function sideAfterChain(steps: readonly NightStep[], specs: readonly SideSpec[] = NIGHT_SIDE_SPECS): string[] {
  const first = steps.findIndex((st) => specs.some((s) => s.script === scriptOf(st)));
  return first < 0 ? [] : steps.slice(first + 1).filter((st) => !specs.some((s) => s.script === scriptOf(st))).map((st) => st.name);
}

/** 締めの時刻（晩の鍵の翌日の cutHour 時 JST）。晩の鍵が読めなければ NaN */
export function sideCutMs(key: string, env: Env = {}): number {
  const d = Date.parse(`${key}T00:00:00+09:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key)) || !Number.isFinite(d)) return NaN;
  return d + 86_400_000 + numEnv(env, "NIGHT_SIDE_CUT_HOUR", NIGHT_SIDE_CUT_HOUR_DEFAULT) * 3_600_000;
}
const hhmm = (ms: number) => (Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(11, 16) : "?");
const minSince = (iso: string | null | undefined, nowMs: number): number | null => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? Math.max(0, Math.round((nowMs - t) / 60_000)) : null; };

export type SideRunState = "waiting" | "starting" | "running" | "done" | "failed" | "skipped";
export type SideRun = {
  name: string; stepName: string; args: string[]; timeoutMin: number; spec: SideSpec;
  state: SideRunState; tries: number;
  /** 並べる道の頭になった時刻（前の段が終わった時・流し直しを決めた時）＝待った分の起点 */
  waitFrom: string;
  holdSince?: string | null; holdDoneAt?: string | null; orphanAlive?: boolean;
  pid?: number | null; startedAt?: string | null; endedAt?: string | null;
  status?: number | null; sec?: number | null; why?: string; waitedMin?: number;
};
export type SideState = { v: 1; key: string; runnerPid: number; createdAt: string; runs: SideRun[]; missing?: string[] };

export function newSideState(key: string, side: ReadonlyArray<NightStep & { spec: SideSpec }>, names: readonly string[], runnerPid: number, nowIso: string, missing: readonly string[] = []): SideState {
  return { v: 1, key, runnerPid, createdAt: nowIso, missing: [...missing],
    runs: side.map((st, i) => ({ name: names[i] ?? nightOutNameOf(st.args, new Set()), stepName: st.name, args: [...st.args], timeoutMin: st.timeoutMin, spec: st.spec, state: "waiting" as const, tries: 0, waitFrom: nowIso })) };
}

export type SideDecision = { act: "start" | "wait" | "hold" | "release" | "give-up"; why: string };
/** 頭で待っている段を今始めるか（純）。idle＝係の輪の合間（この係の試験が流れていない）。
 *  順: 締めを越える→諦める／線以上→並べて始める／合間で下限以上→始める／試験を止めて待つ（待った分が holdAfterMin 以上・最長 holdMaxMin 分で release）／待つ */
export function decideSideStart(run: Pick<SideRun, "timeoutMin" | "spec" | "waitFrom"> & Partial<Pick<SideRun, "holdSince" | "holdDoneAt">>, o: { nowMs: number; freeMb: number; cutMs: number; holdAfterMin: number | null; holdMaxMin?: number; idle: boolean }): SideDecision {
  const waited = minSince(run.waitFrom, o.nowMs) ?? 0;
  const free = Math.round(o.freeMb);
  if (!Number.isFinite(o.cutMs) || o.nowMs + run.timeoutMin * 60_000 > o.cutMs) {
    return { act: "give-up", why: `朝までに終わらない（段の上限 ${run.timeoutMin}分で締め ${hhmm(o.cutMs)} を越える・待った ${waited}分・空き ${free}MB）` };
  }
  if (free >= run.spec.lineMb) return { act: "start", why: `空き ${free}MB（線 ${run.spec.lineMb}MB 以上）＝試験と並べて始める${waited ? `・待った ${waited}分` : ""}` };
  if (o.idle && free >= run.spec.floorMb) return { act: "start", why: `空き ${free}MB（線 ${run.spec.lineMb}MB 未満・係の輪の合間で下限 ${run.spec.floorMb}MB 以上）＝始める${waited ? `・待った ${waited}分` : ""}` };
  if (o.holdAfterMin != null && !run.holdDoneAt) {
    const maxMin = o.holdMaxMin ?? NIGHT_SIDE_HOLD_MAX_MIN_DEFAULT;
    if (run.holdSince) {
      const held = minSince(run.holdSince, o.nowMs) ?? maxMin; // 読めない印は切れた扱い（一晩じゅう試験を止めない）
      if (held >= maxMin) return { act: "release", why: `試験を止めて ${held}分待っても空き ${free}MB が下限 ${run.spec.floorMb}MB に届かない＝試験を止めるのをやめる（締め ${hhmm(o.cutMs)} まで空きを待つ）` };
      return { act: "hold", why: `空き ${free}MB が線 ${run.spec.lineMb}MB に届かない＝新しい試験を始めずに待つ（止めて ${held}分・最長 ${maxMin}分・下限 ${run.spec.floorMb}MB）` };
    }
    if (waited >= o.holdAfterMin) return { act: "hold", why: `空き ${free}MB が線 ${run.spec.lineMb}MB に ${waited}分届かない＝新しい試験を始めずに待つ（最長 ${maxMin}分・下限 ${run.spec.floorMb}MB）` };
  }
  return { act: "wait", why: `空き ${free}MB が線 ${run.spec.lineMb}MB 未満・待つ（${waited}分${o.holdAfterMin == null ? "・試験は止めない（NIGHT_SIDE_HOLD=off）" : run.holdDoneAt ? "・試験を止める待ちは済んだ" : `・${o.holdAfterMin}分で試験を止めて待つ`}・締め ${hhmm(o.cutMs)}）` };
}

/** 係の起動し直しの後に見つけた「流している」段（この係が子を持っていない）の扱い（純）。keep＝前の係の子が生きている・dead＝子がいない・overdue＝上限＋猶予を過ぎた */
export function orphanRunOf(run: Pick<SideRun, "startedAt" | "timeoutMin">, o: { nowMs: number; alive: boolean; graceMin?: number }): "keep" | "dead" | "overdue" {
  if (!o.alive) return "dead";
  const st = Date.parse(run.startedAt ?? "");
  if (Number.isFinite(st) && o.nowMs - st > (run.timeoutMin + (o.graceMin ?? NIGHT_SIDE_GRACE_MIN)) * 60_000) return "overdue";
  return "keep";
}

/** 晩ごとの鍵のファイルの扱い（純）。mine＝この係の物・take＝無い／持ち主が死んだ／鼓動が staleMin より古い（取る）・other＝生きている別の係の物（触らない） */
export function sideLockDecision(lock: { pid?: number; at?: string } | null, me: number, alive: (pid: number) => boolean, o: { nowMs?: number; staleMin?: number } = {}): "mine" | "take" | "other" {
  const p = Number(lock?.pid);
  if (!lock || !Number.isFinite(p) || p <= 0) return "take";
  if (p === me) return "mine";
  if (!alive(p)) return "take";
  const at = Date.parse(String(lock.at ?? ""));
  if (o.nowMs != null && Number.isFinite(at) && o.nowMs - at > (o.staleMin ?? NIGHT_SIDE_LOCK_STALE_MIN) * 60_000) return "take";
  return "other";
}

/** 終わりの1行（今の鎖の行と同じ頭・同じ形＋「並べて」の印） */
export function sideDoneLine(run: Pick<SideRun, "stepName">, r: { status: number | null; sec: number; tail: string; waitedMin: number; note?: string }): string {
  return `晩の費用0の仕事・${run.stepName}: ${r.status === 0 ? "済み" : `落ちた（終わりの番号 ${r.status}${r.note ? "・" + r.note : ""}）`}・${r.sec}秒・${r.tail.slice(0, 160)}（並べて・待ち ${r.waitedMin}分）`;
}

// ─── 控えのファイル（係が書く・流れの点検が読む） ─────────────────────────────────────────
const readJsonFile = <T,>(p: string): T | null => { try { return JSON.parse(readFileSync(p, "utf8")) as T; } catch { return null; } };
const writeJsonAtomic = (p: string, v: unknown) => { const tmp = `${p}.tmp`; writeFileSync(tmp, JSON.stringify(v, null, 1)); renameSync(tmp, p); };
const readText = (p: string) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
export function readChainTimes(marksDir: string, max = 30): ChainTimesRow[] {
  try {
    const p = join(marksDir, NIGHT_CHAIN_TIMES_FILE);
    if (!existsSync(p)) return [];
    return readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).slice(-max).map((l) => { try { return JSON.parse(l) as ChainTimesRow; } catch { return null; } }).filter((x): x is ChainTimesRow => !!x);
  } catch { return []; }
}
export function appendChainTimes(marksDir: string, row: ChainTimesRow): void {
  try { mkdirSync(marksDir, { recursive: true }); writeFileSync(join(marksDir, NIGHT_CHAIN_TIMES_FILE), JSON.stringify(row) + "\n", { flag: "a" }); } catch { /* 控えが書けなくても晩は止めない */ }
}
/** その晩の置き場（night-out/<晩>）の控えにある並べた段の名（無ければ空＝並べていない晩） */
export function sideNamesIn(nightDir: string): string[] {
  const s = readJsonFile<SideState>(join(nightDir, NIGHT_SIDE_STATE_FILE));
  return (Array.isArray(s?.runs) ? s!.runs : []).map((r) => String(r?.name ?? "")).filter(Boolean);
}

// ─── 係の中の役（非同期の子を持つ・deps を差し替えて試験する） ───────────────────────────
/** 空きメモリ（MB・os.freemem＝free-mem-guard と同じ測り） */
export const osFreeMb = (): number => Math.round(freemem() / 1048576);
/** pid が生きているか（signal 0・権限で断られたら生きている） */
export function pidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as { code?: string }).code === "EPERM"; }
}
export type SideChild = { pid?: number; onClose: (cb: (code: number | null) => void) => void };
/** 鎖の spawnSyncBeat と同じ形（npx・shell・係の env）で非同期に起こす。出力はファイルの fd へ（親が spawnSync で止まっていても子は書ける） */
export function nodeSideSpawn(argv: string[], o: { cwd: string; outFd: number; errFd: number }): SideChild {
  const c = nodeSpawn("npx", argv, { cwd: o.cwd, shell: true, env: process.env, stdio: ["ignore", o.outFd, o.errFd], windowsHide: true });
  return { pid: c.pid, onClose: (cb) => { let once = false; const fire = (code: number | null) => { if (!once) { once = true; cb(code); } }; c.on("close", (code) => fire(code)); c.on("error", () => fire(null)); } };
}
export type SideDeps = {
  cacheRoot: string; cwd: string; env: Env; pid: number;
  log: (line: string) => void;
  now: () => number;
  freeMb: () => number;
  pace: (script: string) => Promise<{ waitedMs: number; why?: string }>;
  spawn: (argv: string[], o: { cwd: string; outFd: number; errFd: number }) => SideChild;
  killTree: (pid?: number) => void;
  alive: (pid: number) => boolean;
  saveOut: (dir: string, name: string, body: string) => void;
  bodyOf: (r: { name: string; args: readonly string[]; status: number | null; sec: number; stdout: string; stderr: string; at: string }) => string;
  /** 作業ツリーの早送りを待つ印（on＝子を起こした時・off＝子が終わった時）。無ければ置かない */
  hold?: (on: boolean, h: { pid: number; untilMs: number; why: string }) => void;
  /** 時計の間（ms・0 で時計を使わない＝試験） */
  timerMs?: number;
};

export function createNightSideLane(d: SideDeps) {
  const dirOf = (key: string) => join(d.cacheRoot, "night-out", key);
  const statePath = (key: string) => join(dirOf(key), NIGHT_SIDE_STATE_FILE);
  const lockPath = (key: string) => join(dirOf(key), NIGHT_SIDE_LOCK_FILE);
  const kids = new Map<string, { child: SideChild; timedOut: boolean }>(); // 段の名→この係が持つ子
  const noted = new Set<string>(); // 同じ知らせは1回
  const iso = (ms: number) => new Date(ms).toISOString();
  let busy = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const note = (k: string, line: string) => { if (!noted.has(k)) { noted.add(k); d.log(line); } };
  const load = (key: string) => readJsonFile<SideState>(statePath(key));
  const save = (s: SideState) => { try { mkdirSync(dirOf(s.key), { recursive: true }); writeJsonAtomic(statePath(s.key), s); } catch (e) { note(`save:${s.key}`, `  ⚠ 並べる段の控えを書けない（${String(e instanceof Error ? e.message : e).slice(0, 100)}）`); } };
  const lockOk = (key: string): boolean => {
    const p = lockPath(key), nowMs = d.now();
    const lk = readJsonFile<{ pid?: number; at?: string }>(p);
    const dec = sideLockDecision(lk, d.pid, d.alive, { nowMs });
    if (dec === "mine") {
      const at = Date.parse(String(lk?.at ?? ""));
      if (!Number.isFinite(at) || nowMs - at >= NIGHT_SIDE_BEAT_MIN * 60_000) { try { writeFileSync(p, JSON.stringify({ ...lk, pid: d.pid, at: iso(nowMs) })); } catch { /* 鼓動が書けなくても続ける */ } }
      return true;
    }
    if (dec === "other") { note(`other:${key}:${lk?.pid}`, `  並べる段: ${key} の晩は別の係（pid ${lk?.pid}）が持っている＝この係は流さない（2つの係で2回流さない）`); return false; }
    try {
      mkdirSync(dirOf(key), { recursive: true });
      if (lk || existsSync(p)) writeFileSync(p, JSON.stringify({ pid: d.pid, at: iso(nowMs), took: lk?.pid ?? null }));
      else { const fd = openSync(p, "wx"); try { writeFileSync(fd, JSON.stringify({ pid: d.pid, at: iso(nowMs) })); } finally { closeSync(fd); } }
    } catch { /* 同時に取りに来た＝先に書いた方（下で読み直す） */ }
    return sideLockDecision(readJsonFile<{ pid?: number; at?: string }>(p), d.pid, d.alive, { nowMs }) === "mine";
  };
  const pending = (s: SideState) => s.runs.some((r) => r.state === "waiting" || r.state === "starting" || r.state === "running");
  const ensureTimer = () => { const ms = d.timerMs ?? 60_000; if (!timer && ms > 0) { timer = setInterval(() => { void tick(); }, ms); (timer as { unref?: () => void }).unref?.(); } };
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };
  const headNext = (s: SideState, nowMs: number) => { const nx = s.runs.find((r) => r.state === "waiting"); if (nx) nx.waitFrom = iso(nowMs); };
  const unhold = (pid: number | null | undefined) => { if (pid) { try { d.hold?.(false, { pid, untilMs: 0, why: "" }); } catch { /* 印は期限でも切れる */ } } };

  function finishRun(s: SideState, run: SideRun, status: number | null, note2?: string) {
    const outP = join(dirOf(s.key), `${run.name}.side-out.log`), errP = join(dirOf(s.key), `${run.name}.side-err.log`);
    const stdout = readText(outP), stderr = readText(errP);
    const endMs = d.now(), st = Date.parse(run.startedAt ?? "");
    const sec = Number.isFinite(st) ? Math.max(0, Math.round((endMs - st) / 1000)) : 0;
    try { d.saveOut(dirOf(s.key), run.name, d.bodyOf({ name: `${run.stepName}（並べて）`, args: run.args, status, sec, stdout, stderr, at: iso(endMs) })); } catch { /* 出力が書けなくても続ける */ }
    const tail = stdout.trim().split(/\r?\n/).filter(Boolean).pop() ?? "";
    Object.assign(run, { state: (status === 0 ? "done" : "failed") as SideRunState, endedAt: iso(endMs), status, sec, ...(note2 ? { why: note2 } : {}) });
    unhold(run.pid);
    d.log(sideDoneLine(run, { status, sec, tail, waitedMin: run.waitedMin ?? 0, note: note2 }));
    headNext(s, endMs);
  }
  function giveUp(s: SideState, run: SideRun, why: string) {
    const nowMs = d.now();
    Object.assign(run, { state: "skipped" as SideRunState, endedAt: iso(nowMs), status: null, sec: 0, why, holdSince: null });
    try { d.saveOut(dirOf(s.key), run.name, d.bodyOf({ name: `${run.stepName}（並べて）`, args: run.args, status: null, sec: 0, stdout: `飛ばした: ${why}`, stderr: "", at: iso(nowMs) })); } catch { /* */ }
    d.log(`晩の費用0の仕事・${run.stepName}: 落ちた（飛ばした: ${why}）・0秒・並べる段（訳は night-out/${s.key}/${run.name}.txt）`);
    headNext(s, nowMs);
  }
  async function startRun(s: SideState, run: SideRun, why: string): Promise<void> {
    run.state = "starting"; save(s);
    if (run.spec.db) {
      try { const w = await d.pace(run.args[0]); if (w.waitedMs) d.log(`  DB の読みの区切り待ち ${Math.round(w.waitedMs / 1000)}秒（${w.why ?? ""}）→ ${run.stepName}（並べて）`); } catch { /* 区切りを見られなくても流す（鎖と同じ） */ }
    }
    const dir = dirOf(s.key);
    let outFd = -1, errFd = -1, child: SideChild;
    try {
      mkdirSync(dir, { recursive: true });
      outFd = openSync(join(dir, `${run.name}.side-out.log`), run.tries ? "a" : "w");
      errFd = openSync(join(dir, `${run.name}.side-err.log`), run.tries ? "a" : "w");
      child = d.spawn(["tsx", "--env-file=.env.local", ...run.args.map((x) => (/\s/.test(x) ? `"${x}"` : x))], { cwd: d.cwd, outFd, errFd });
    } catch (e) {
      for (const fd of [outFd, errFd]) if (fd >= 0) { try { closeSync(fd); } catch { /* */ } }
      const msg = `起動に失敗（${String(e instanceof Error ? e.message : e).slice(0, 100)}）`;
      run.startedAt = null;
      finishRun(s, run, null, msg); save(s); return;
    }
    const startMs = d.now();
    Object.assign(run, { state: "running" as SideRunState, pid: child.pid ?? null, startedAt: iso(startMs), tries: run.tries + 1, waitedMin: minSince(run.waitFrom, startMs) ?? 0, holdSince: null, orphanAlive: false });
    save(s);
    if (child.pid) { try { d.hold?.(true, { pid: child.pid, untilMs: startMs + (run.timeoutMin + NIGHT_SIDE_GRACE_MIN) * 60_000, why: `晩の並べる段「${run.stepName.slice(0, 40)}」が流れている（pid ${child.pid}）` }); } catch { /* 印が置けなくても流す */ } }
    d.log(`並べる段を始めた: ${run.stepName}（pid ${child.pid ?? "?"}・${why}・上限 ${run.timeoutMin}分${run.tries > 1 ? `・${run.tries}回目` : ""}）`);
    const h = { child, timedOut: false };
    kids.set(run.name, h);
    child.onClose((code) => {
      for (const fd of [outFd, errFd]) { try { closeSync(fd); } catch { /* */ } }
      kids.delete(run.name);
      const cur = load(s.key) ?? s;
      const r = cur.runs.find((x) => x.name === run.name) ?? run;
      const nowMs = d.now();
      if (!h.timedOut && code === SPAWN_FAIL_STATUS && r.tries < NIGHT_SIDE_MAX_TRIES && nowMs + r.timeoutMin * 60_000 <= sideCutMs(cur.key, d.env)) {
        unhold(r.pid);
        Object.assign(r, { state: "waiting" as SideRunState, waitFrom: iso(nowMs), pid: null, holdSince: null, why: `起動に失敗（終わりの番号 ${code}・${r.tries}回目）＝もう1回だけ流す` });
        d.log(`  並べる段: ${r.stepName} は起動に失敗（終わりの番号 ${code}・${r.tries}回目）＝もう1回だけ流す`);
        save(cur); void tick(); return;
      }
      finishRun(cur, r, h.timedOut ? null : code, h.timedOut ? `時間切れ（上限 ${r.timeoutMin}分で止めた）` : undefined);
      save(cur);
      void tick();
    });
  }

  /** 60秒の時計・係の輪の合間・子の終わりから呼ぶ。流している子の上限・前の係の子・頭で待っている段の始め方を見る（段は名簿の順に1本ずつ） */
  async function tick(o: { idle?: boolean } = {}): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const key = nightKeyOf(d.now());
      const s = load(key);
      if (!s || !Array.isArray(s.runs) || !pending(s)) { stopTimer(); return; }
      ensureTimer();
      if (!lockOk(key)) return;
      const nowMs = d.now();
      for (const run of s.runs) {
        if (run.state === "running") {
          const h = kids.get(run.name);
          if (h) {
            const st = Date.parse(run.startedAt ?? "");
            if (!h.timedOut && Number.isFinite(st) && nowMs - st > run.timeoutMin * 60_000) { h.timedOut = true; d.log(`  並べる段の上限（${run.timeoutMin}分）を越えた＝止める: ${run.stepName}（pid ${run.pid}）`); d.killTree(run.pid ?? undefined); }
            return; // この係の子が流れている＝次は終わってから
          }
          const v = orphanRunOf(run, { nowMs, alive: run.pid ? d.alive(run.pid) : false });
          if (v === "keep") {
            if (!run.orphanAlive) { run.orphanAlive = true; save(s); }
            note(`orphan:${key}:${run.name}:${run.pid}`, `  並べる段: 前の係の子（${run.stepName}・pid ${run.pid}）が流れている＝見届ける（終わりの番号は取れない）`);
            return;
          }
          if (v === "overdue") { d.killTree(run.pid ?? undefined); finishRun(s, run, null, `上限を越えて前の係の子が残っていた（止めた）`); save(s); continue; }
          // dead: 前の係の子が生きているのを見ていた＝最後まで流れて終わった（番号は取れない・流し直さない）／見ていない＝係の起動し直しで一緒に落ちた（1回だけ流し直す）
          if (run.orphanAlive) { finishRun(s, run, null, `前の係の子が終わった（終わりの番号は取れない・出力は ${run.name}.side-out.log）`); save(s); continue; }
          const again = run.tries < NIGHT_SIDE_MAX_TRIES && nowMs + run.timeoutMin * 60_000 <= sideCutMs(key, d.env);
          if (!again) { finishRun(s, run, null, `途中で落ちた（係の起動し直しか子の落ち・${run.tries}回目・流し直さない）`); save(s); continue; }
          unhold(run.pid);
          d.log(`  並べる段: ${run.stepName} は途中で落ちた（pid ${run.pid}・${run.tries}回目）＝もう1回だけ流す`);
          Object.assign(run, { state: "waiting" as SideRunState, waitFrom: iso(nowMs), pid: null, holdSince: null, why: `途中で落ちた（${run.tries}回目）＝流し直す` });
          save(s);
        }
        if (run.state === "starting") { if (kids.has(run.name)) return; run.state = "waiting"; save(s); }
        if (run.state !== "waiting") continue;
        const dec = decideSideStart(run, { nowMs, freeMb: d.freeMb(), cutMs: sideCutMs(key, d.env), holdAfterMin: nightSideHoldMin(d.env), holdMaxMin: nightSideHoldMaxMin(d.env), idle: !!o.idle });
        if (dec.act === "give-up") { giveUp(s, run, dec.why); save(s); continue; }
        if (dec.act === "start") { await startRun(s, run, dec.why); return; }
        if (dec.act === "hold" && !run.holdSince) { run.holdSince = iso(nowMs); save(s); }
        if (dec.act === "release") { run.holdSince = null; run.holdDoneAt = iso(nowMs); save(s); }
        note(`${dec.act}:${key}:${run.name}:${run.tries}`, `  並べる段を待つ: ${run.stepName}（${dec.why}）`);
        return; // 頭の段が始まるまで次の段は見ない（順に行う手）
      }
      if (!pending(s)) stopTimer();
    } finally { busy = false; }
  }

  return {
    /** 鎖の同期の段が全部終わった後に1回。並べる段の控えを作って始める（同じ晩の控えが既にあれば作り直さない） */
    async begin(key: string, side: ReadonlyArray<NightStep & { spec: SideSpec }>, outUsed: Set<string>, missing: readonly string[] = []): Promise<void> {
      for (const m of missing) d.log(`  ⚠ 並べる段の一覧（scripts/lib/night-side-lane.ts の NIGHT_SIDE_SPECS）の ${m} が鎖の名簿に無い（名を変えたか外した）＝並べない・一覧を直す`);
      if (!side.length) return;
      const names = side.map((st) => nightOutNameOf(st.args, outUsed));
      const have = load(key);
      if (have?.runs?.length) d.log(`  並べる段: ${key} の晩の控えがもうある（${have.runs.map((r) => `${r.name}=${r.state}`).join("・")}）＝作り直さない`);
      else {
        if (!lockOk(key)) return;
        save(newSideState(key, side, names, d.pid, iso(d.now()), missing));
        d.log(`晩の費用0の仕事の後ろ ${side.length}段を試験と並べて流す（${side.map((x) => `${x.name.slice(0, 20)}（線 ${x.spec.lineMb}MB）`).join(" → ")}・止める ${NIGHT_SIDE_LANE_ENV}=off）`);
      }
      await tick({ idle: true }); // 鎖の直後＝この係の試験はまだ流れていない
    },
    tick,
    /** 係の輪が新しい試験を取る前に呼ぶ（輪の合間＝下限で始められる）。頭の段が「試験を止めて待つ」の間は訳を返す（呼ぶ側は試験を取らずに待つ）・それ以外は null */
    async beforePick(): Promise<string | null> {
      const key = nightKeyOf(d.now());
      const s0 = load(key);
      if (!s0 || !Array.isArray(s0.runs) || !pending(s0)) return null;
      if (busy) { const w = s0.runs.find((r) => (r.state === "waiting" || r.state === "starting") && r.holdSince); return w ? `並べる段（${w.stepName.slice(0, 40)}）を始めている途中` : null; }
      await tick({ idle: true });
      const r = load(key)?.runs.find((x) => x.state === "waiting" && x.holdSince);
      if (!r) return null;
      const why = `並べる段（${r.stepName.slice(0, 40)}）が空きメモリ待ち＝新しい試験を始めずに待つ（止めて ${minSince(r.holdSince, d.now()) ?? 0}分・最長 ${nightSideHoldMaxMin(d.env)}分・止めない NIGHT_SIDE_HOLD=off）`;
      note(`pick:${key}:${r.name}:${r.holdSince}`, `待つ: ${why}`);
      return why;
    },
    stateOf: (key: string) => load(key),
  };
}

/** 係の中で1つだけ作る（晩の鎖の所で作り、輪の合間で同じ物を使う・係の起動し直しの後は控えから続ける） */
let madeLane: ReturnType<typeof createNightSideLane> | null = null;
export function nightSideLaneOnce(mk: () => SideDeps): ReturnType<typeof createNightSideLane> { return (madeLane ??= createNightSideLane(mk())); }
export const nightSideLaneMade = (): ReturnType<typeof createNightSideLane> | null => madeLane;
