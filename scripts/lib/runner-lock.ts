// scripts/lib/runner-lock.ts — 試験・tsc の係（exam-conductor --run）の鍵（run.lock 等）の生き死にの見分けと、止まった係の知らせ（純関数＋小さな読み）
//
// 2026-12-08 作業員C（統括役の頼み・竹内さん「完了まで長い・完了して反映できていないのもあるのでは」）:
//   12/07 夜〜12/08 11:27 の約16時間、試験と tsc の係が止まっていたのに誰も気づかなかった。run.lock の pid が別のプロセスに使い回されていて、
//   process.kill(pid, 0) が「生きている」と答え、新しい係が「別の係が動いている」と思って帰っていた。
//   ■ 見分け: 鍵に起動時刻（startedAt）と鼓動（beatAt・60秒ごと）を入れる。pid が生きていても
//     ①そのプロセスの起動時刻が鍵の起動時刻と合わない（±10秒）か、②起動時刻が鍵を書いた時刻（at）より後（古い形の鍵）なら「使い回し」＝死んだ扱い。
//   ■ 止まりの見張り: 鼓動が5分（RUNNER_STALE_MIN）を越えて古い（長く止まる同期の呼び出しの間は blockingUntil まで待つ）・鍵が無い・使い回し
//     → notify.jsonl に統括役（main）宛ての1行（同じ鍵・同じ状態・同じ pid は1回だけ）。
import { spawnSync } from "node:child_process";

export type RunnerLock = { pid?: number; at?: string; startedAt?: string; beatAt?: string; blockingUntil?: string; lane?: string };
export type HolderState = "alive" | "none" | "dead" | "reused" | "stale";
/** 鼓動がこれより古い鍵は pid の生き死にに関わらず dead（2026-12-23 統括役・Windows の EPERM で止まったレーン2の再発防止） */
export const HARD_DEAD_MS = 24 * 3_600_000;

export const START_TOLERANCE_MS = 10_000;
export function staleMs(env: Record<string, string | undefined> = process.env): number {
  const m = Number(env.RUNNER_STALE_MIN ?? "5");
  return (Number.isFinite(m) && m > 0 ? m : 5) * 60_000;
}

/** このプロセスの起動時刻（ISO） */
export function selfStartedAtIso(nowMs = Date.now(), uptimeSec = process.uptime()): string {
  return new Date(nowMs - Math.round(uptimeSec * 1000)).toISOString();
}

/** pid の起動時刻（ms）。見られない・いない時は null（Windows は PowerShell・他は ps） */
export function processStartMs(pid: number): number | null {
  try {
    if (process.platform === "win32") {
      const r = spawnSync("powershell", ["-NoProfile", "-Command", `$p = Get-Process -Id ${Math.trunc(pid)} -ErrorAction SilentlyContinue; if ($p) { $p.StartTime.ToUniversalTime().ToString('o') }`], { encoding: "utf8", timeout: 15_000, windowsHide: true });
      const t = Date.parse(String(r.stdout ?? "").trim());
      return Number.isFinite(t) ? t : null;
    }
    const r = spawnSync("ps", ["-o", "lstart=", "-p", String(Math.trunc(pid))], { encoding: "utf8", timeout: 10_000 });
    const t = Date.parse(String(r.stdout ?? "").trim());
    return Number.isFinite(t) ? t : null;
  } catch { return null; }
}

export function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as { code?: string })?.code === "EPERM"; }
}

/**
 * 鍵の持ち主の状態（純関数・読みは引数で渡す）。
 * alive＝動いている／none＝鍵が無い／dead＝pid がいない／reused＝pid が別のプロセスに使い回されている／stale＝生きているが鼓動が古い（止まっている）
 */
export function holderState(lock: RunnerLock | null, o: { nowMs: number; isAlive: (pid: number) => boolean; startOf: (pid: number) => number | null; staleMs: number }): HolderState {
  if (!lock?.pid) return "none";
  // 2026-12-23 統括役（KB 9e0ef8e5 改善の流れの詰まり・runners_alive）: 鼓動が24時間より古い鍵は、pid が「生きている」と出ても持ち主ではない＝dead。
  //   実物: 12/16 に止まったレーン2の鍵（pid 19988・鼓動 9123分前）が、Windows でいない pid にも process.kill(pid,0) が EPERM を返すため「生きている」と読まれ、
  //   12/23 に2回起動しても引き継げず、レーン2が1週間止まっていた。係は1分ごとに鼓動を書く（長い待ちは blockingUntil）ので、24時間の止まりは落ちている
  const beat0 = Date.parse(lock.beatAt ?? lock.at ?? "");
  const blocking0 = Date.parse(lock.blockingUntil ?? "");
  if (Number.isFinite(beat0) && o.nowMs - beat0 > HARD_DEAD_MS && !(Number.isFinite(blocking0) && o.nowMs <= blocking0)) return "dead";
  if (!o.isAlive(lock.pid)) return "dead";
  const st = o.startOf(lock.pid);
  if (st != null) {
    const want = lock.startedAt ? Date.parse(lock.startedAt) : NaN;
    if (Number.isFinite(want) && Math.abs(st - want) > START_TOLERANCE_MS) return "reused";
    // 古い形の鍵（startedAt が無い）: 鍵を書いた時刻より後に起きたプロセスは持ち主ではない
    const wrote = lock.at ? Date.parse(lock.at) : NaN;
    if (!Number.isFinite(want) && Number.isFinite(wrote) && st > wrote + START_TOLERANCE_MS) return "reused";
  }
  const beat = Date.parse(lock.beatAt ?? lock.at ?? "");
  const blocking = Date.parse(lock.blockingUntil ?? "");
  if (Number.isFinite(beat) && o.nowMs - beat > o.staleMs && !(Number.isFinite(blocking) && o.nowMs <= blocking)) return "stale";
  return "alive";
}

/** 新しい係がこの鍵を取ってよいか（持ち主が動いていなければ取る。stale は生きているので取らない＝二重に流さない・知らせだけ） */
export function mayTakeLock(state: HolderState): boolean {
  return state === "none" || state === "dead" || state === "reused";
}

/** 係の鍵のファイル名。--remote は --lane=1|2（既定 1）＝run-remote-1.lock／run-remote-2.lock */
export function lockNameOf(remote: boolean, lane: string | undefined): string {
  if (!remote) return "run.lock";
  const n = String(lane ?? "1").trim();
  return `run-remote-${/^[1-9]$/.test(n) ? n : "1"}.lock`;
}
/** 見張る鍵（run-remote.lock は 12/08 より前の形・残っていれば見る） */
export const WATCHED_LOCKS = ["run.lock", "run-remote-1.lock", "run-remote-2.lock"] as const;

export function stateWhy(name: string, state: HolderState, lock: RunnerLock | null, nowMs: number): string {
  const who = lock?.pid ? `pid ${lock.pid}` : "";
  const beatMin = lock ? Math.round((nowMs - Date.parse(lock.beatAt ?? lock.at ?? "")) / 60_000) : NaN;
  if (state === "none") return `係がいない（${name} が無い）`;
  if (state === "dead") return Number.isFinite(beatMin) && beatMin * 60_000 > HARD_DEAD_MS ? `係が落ちている（${name}・${who} の鼓動が ${Math.round(beatMin / 60)}時間止まっている＝引き継ぐ）` : `係が落ちている（${name}・${who} がいない）`;
  if (state === "reused") return `係が落ちている（${name}・${who} は別のプロセスに使い回されている＝鍵だけ残っている）`;
  if (state === "stale") return `係が ${Number.isFinite(beatMin) ? beatMin : "?"}分動いていない（${name}・${who} は生きているが鼓動が止まっている）`;
  return `動いている（${name}・${who}）`;
}

/** 知らせるか（同じ鍵・同じ状態・同じ pid は1回だけ・動いている時は前の知らせを消す）。seen はファイルに残す控え */
export function alertsToSend(states: Array<{ name: string; state: HolderState; pid?: number }>, seen: Record<string, string>): { send: Array<{ name: string; state: HolderState; key: string }>; next: Record<string, string> } {
  const next: Record<string, string> = { ...seen };
  const send: Array<{ name: string; state: HolderState; key: string }> = [];
  for (const s of states) {
    if (s.state === "alive") { delete next[s.name]; continue; }
    const key = `${s.state}|${s.pid ?? ""}`;
    if (next[s.name] === key) continue;
    next[s.name] = key;
    send.push({ name: s.name, state: s.state, key });
  }
  return { send, next };
}

/** tsc-remote の同じ作業ツリーを2つのレーンが同時に上げない印のファイル名（作業ツリーの道の短い印） */
export function cwdBusyName(cwd: string): string {
  const s = cwd.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `busy-${(h >>> 0).toString(16)}.json`;
}
