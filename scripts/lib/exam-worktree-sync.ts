// 2026-11-22 作業員H（統括役・前と今のコードの版の一致）: 試験の依頼を流す前に、係の試験の作業ツリー（既定 exam-night）を origin/main に合わせる。
//   11/22 の ess-1122-* は、今の回が exam-night（origin/main より最大12個古い）、外れた問題の前が今の main（cd3eaab）で、前と今のコードが違った
//   （q351 が3組全部で 前2/3→今0/2）。依頼を1本ずつ流すので、流す前に合わせても他の依頼にぶつからない。
//   ・合わせるのは係の試験の作業ツリーだけ（作業員の作業ツリーは触らない）
//   ・未コミットの変更（追跡しているファイル）があれば合わせずに止めて知らせる。memory/ の md だけの変更は早送りで合わさる時だけ合わせる
//   ・早送り（--ff-only）だけ。できなければ止めて知らせる。止める: EXAM_WORKTREE_SYNC=off
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";

export type SyncDecision = { action: "skip"; why: string } | { action: "stop"; why: string } | { action: "merge"; behind: number; memoryOnlyDirty: boolean };

/** 純: status --porcelain の行と遅れの数から決める */
export function decideSync(i: { enabled: boolean; isExamWorktree: boolean; behind: number; porcelain: string[] }): SyncDecision {
  if (!i.enabled) return { action: "skip", why: "switch_off" };
  if (!i.isExamWorktree) return { action: "skip", why: "not_exam_worktree" };
  if (i.behind <= 0) return { action: "skip", why: "up_to_date" };
  const tracked = i.porcelain.map((l) => l.replace(/\r$/, "")).filter((l) => l.trim() && !l.startsWith("??"));
  const pathOf = (l: string) => l.slice(3).trim().replace(/^"|"$/g, "");
  const nonMemory = tracked.filter((l) => !/^memory\/[^/]+\.md$/.test(pathOf(l)));
  if (nonMemory.length) return { action: "stop", why: `未コミットの変更 ${nonMemory.length}件（${nonMemory.slice(0, 3).map(pathOf).join("・")}）` };
  return { action: "merge", behind: i.behind, memoryOnlyDirty: tracked.length > 0 };
}

/** 係の試験の作業ツリーか（名前で見る・既定 exam-night・EXAM_SYNC_WORKTREES=名前,名前）。
 *  2026-12-12 作業員C（統括役: 12/11 晩の C の依頼が「作業ツリーが origin/main より17〜21個古い」まま流れ、外れた問題の前だけ今の main で比べられた）:
 *  作業員の作業ツリーでも、積んだ時に origin/main そのもの（main の版を env だけ変えて試す依頼・--follow-main）なら、流す前に早送りしてよい＝followMain */
export function isExamWorktree(cwd: string, env: Record<string, string | undefined> = process.env, followMain = false): boolean {
  if (followMain) return true;
  const names = String(env.EXAM_SYNC_WORKTREES ?? "exam-night").split(",").map((s) => s.trim()).filter(Boolean);
  return names.includes(basename(cwd.replace(/[\\/]+$/, "")));
}

/** 積む時に --follow-main を付けてよいか（純）: 作業ツリーの HEAD が origin/main と同じ時だけ（枝の直しは早送りすると試す物が変わる） */
export function followMainAllowed(head: string | null, originMain: string | null): { ok: boolean; why: string } {
  if (!head || !originMain) return { ok: false, why: "HEAD か origin/main が読めない" };
  return head === originMain ? { ok: true, why: "HEAD＝origin/main" } : { ok: false, why: `HEAD（${head.slice(0, 9)}）が origin/main（${originMain.slice(0, 9)}）と違う＝枝の直しは早送りしない` };
}

/** 合わせる（副作用あり）。結果を1行で返す */
export function syncExamWorktree(cwd: string, env: Record<string, string | undefined> = process.env, followMain = false, pairPinned = false): { ok: boolean; line: string } {
  const g = (a: string[]) => execFileSync("git", ["-C", cwd, ...a], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  const enabled = String(env.EXAM_WORKTREE_SYNC ?? "").trim().toLowerCase() !== "off";
  const isExam = isExamWorktree(cwd, env, followMain);
  if (!enabled || !isExam) return { ok: true, line: "" };
  // 2026-12-29 統括役: 対の後ろの組で前の組と同じ版（decidePairPin の pin）＝早送りしない（呼ぶ側が理由の行を出す）
  if (pairPinned) return { ok: true, line: "" };
  try { g(["fetch", "-q", "origin", "main"]); } catch (e) { return { ok: true, line: `作業ツリーを合わせられない（fetch の失敗・今のまま流す）: ${String(e).slice(0, 120)}` }; }
  let behind = 0; try { behind = Number(g(["rev-list", "--count", "HEAD..origin/main"]).trim()) || 0; } catch { /* 数えられなければ合わせない */ }
  const porcelain = (() => { try { return g(["status", "--porcelain"]).split("\n"); } catch { return []; } })();
  const d = decideSync({ enabled, isExamWorktree: isExam, behind, porcelain });
  if (d.action === "skip") return { ok: true, line: "" };
  if (d.action === "stop") return { ok: false, line: `作業ツリーが origin/main より ${behind}個古いが、${d.why}＝合わせずに止める（前と今のコードの版がずれる）` };
  // 2027-01-02 作業員W2（晩の並べる段・scripts/lib/night-side-lane.ts）: 同じ作業ツリーで晩の段（RAG の効きの数・全部の試験）が試験と並んで流れている間は早送りしない
  //   （全部の試験は40分の間に1本ずつ子を起こし、その時の作業ツリーのファイルを読む＝途中で早送りすると前と後の版が混ざる・書き換えの最中の子は半分のファイルを読む）。
  //   印は作業ツリーの git の置き場（git status に出ない）・持ち主の子が生きていて期限の前だけ効く。依頼は今の版のまま流す（fetch に失敗した時と同じ扱い）。止める EXAM_SYNC_SIDE_HOLD=off
  { const hw = syncHoldNow(cwd, env); if (hw) return { ok: true, line: `作業ツリーは origin/main より ${behind}個古いが、${hw}＝早送りを待つ（今の版のまま流す・止める EXAM_SYNC_SIDE_HOLD=off）` }; }
  try { g(["merge", "--ff-only", "-q", "origin/main"]); } catch (e) { return { ok: false, line: `作業ツリーを早送りで合わせられない（${String(e).slice(0, 160)}）＝止める` }; }
  const head = (() => { try { return g(["rev-parse", "--short", "HEAD"]).trim(); } catch { return "?"; } })();
  return { ok: true, line: `作業ツリーを origin/main に合わせた（${behind}個進めて ${head}${d.memoryOnlyDirty ? "・memory/ の未コミットの md はそのまま" : ""}）` };
}

// 2026-12-29 統括役（13時の見回り・12/28 の晩の本物の外れの表の実物）: 係は依頼を流す前に毎回 exam-night を origin/main へ早送りする（上の syncExamWorktree）。
//   rt-main-1228 は版 3dd8a9ea2 で流れ、12/29 03:00:49 に rt-on-1228 を流す直前に 1個進めて c2d220905 になった（Cursor の 01:35 の push）＝2つの組を違う版で比べた（「⚠ 版が違う」）。
//   off／on の対（nmk1890-off／on・cat1943e-off／on・se1964-off／on）も、2組の間に main が進めば同じ事が起きる。
//   → 対の後ろの組は、前の組が流れた版が今の作業ツリーと同じなら早送りしない（同じ版で比べる）。版が既に違う時は戻せないので ⚠ を出して今まで通り。
//   前の組の版は係が結果の JSON に残す runHead（この直しから）。runHead の無い前の形の結果は今まで通り。止める: EXAM_PAIR_PIN=off

/** 対の相手の名（ハイフンで切った塊の on／off／main を入れ替えた物・純）。rt-on-1228 → rt-off-1228・rt-main-1228／nmk1890-off → nmk1890-on */
export function pairPartnerLabels(label: string): string[] {
  const parts = String(label ?? "").split("-");
  const out = new Set<string>();
  parts.forEach((p, i) => {
    const alts = p === "on" ? ["off", "main"] : p === "off" || p === "main" ? ["on"] : [];
    for (const a of alts) out.add([...parts.slice(0, i), a, ...parts.slice(i + 1)].join("-"));
  });
  out.delete(label);
  return [...out];
}

/**
 * 2027-01-02 統括役（台帳 #2253・出口の鎖 b）: 前の組と同じ版のまま流す相手の名（純）。on／off／main の対（pairPartnerLabels）に、1本だけ on の組 one-<スイッチ>-<MMDD> → その晩の main の組 rt-main-<MMDD> を足す
 *   （1本だけ on の組は main の組の答えを off の側に使う＝版が進むと比べられない）。追い越しの数え（stall-detectors）は今まで通り対だけを見る
 */
export function sameVersionPartners(label: string): string[] {
  const m = /^one-.+-(\d{4})$/.exec(String(label ?? ""));
  return [...new Set([...pairPartnerLabels(label), ...(m ? [`rt-main-${m[1]}`] : [])])];
}

export type PairPartnerRun = { label: string; at: string | null; runHead: string | null };
/** 対の後ろの組を前の組と同じ版のまま流すか（純）。partners＝相手の結果（流れた時刻 at と流した版 runHead）・head＝今の作業ツリーの HEAD。
 *  相手が windowMs（既定 18時間）以内に流れていて、その版が今の HEAD と同じなら pin（早送りしない）。版が違えば pin しないで ⚠ の行を返す */
export function decidePairPin(i: { partners: ReadonlyArray<PairPartnerRun>; head: string | null; nowMs: number; enabled: boolean; windowMs?: number }): { pin: boolean; line: string; partner?: string } {
  if (!i.enabled) return { pin: false, line: "" };
  const win = i.windowMs ?? 18 * 3_600_000;
  const ms = (s: string | null) => (s ? Date.parse(s) : NaN);
  const recent = i.partners
    .filter((p) => Number.isFinite(ms(p.at)) && i.nowMs - ms(p.at) >= 0 && i.nowMs - ms(p.at) <= win)
    .sort((a, b) => ms(b.at) - ms(a.at));
  const p = recent[0];
  if (!p || !p.runHead) return { pin: false, line: "" };
  if (i.head && p.runHead === i.head) return { pin: true, partner: p.label, line: `対の後ろ: 前の組 ${p.label} と同じ版 ${i.head.slice(0, 9)} のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）` };
  return { pin: false, line: `⚠ 対の前の組 ${p.label} は版 ${p.runHead.slice(0, 9)}・今の作業ツリーは ${i.head ? i.head.slice(0, 9) : "?"}＝同じ版に戻せない（今まで通り合わせる・比べは版の違いを ⚠ で出す）` };
}

const sameDirPath = (a: string, b: string) => { const n = (s: string) => String(s ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); return n(a) === n(b); };
/**
 * 2027-01-01 作業員W2（台帳 #2196・#2117 の子・統括役 01/01 5時台「穴ア」）: 依頼でない早送り（毎朝の1枚・本物の外れの表の関所の前）の守り（純）。
 *   12/29・12/30 は rt-main と rt-on が続けて流れて同じ版で比べられた（依頼の前の decidePairPin）が、rt-main の後・rt-on の前に毎朝の1枚（JST 6:30〜）が入ると、
 *   その前の早送りは対の守りを見ずに exam-night を進めていた。→ 並び（waiting）に同じ作業ツリーの対の後ろが待っていて、相手が流れた版が今の HEAD と同じなら早送りしない。
 *   判定は decidePairPin をそのまま使う（同じ判定を2つに書かない）。保留の依頼はすぐ流れないので見ない。止める EXAM_PAIR_PIN=off（enabled=false）。
 *   依頼の前の早送り（runJob）は今まで通りその依頼が自分の対だけを見る（他の対のために止めると、待つ半分が昼・上限で待つ間ずっと main に追いつけない）＝流れの点検が数える
 */
export function queuePairPin(i: { waiting: ReadonlyArray<{ label: string; cwd?: string; hold?: unknown }>; cwd: string; partnersOf: (label: string) => ReadonlyArray<PairPartnerRun>; head: string | null; nowMs: number; enabled: boolean; windowMs?: number }): { pin: boolean; line: string; label: string } {
  if (!i.enabled) return { pin: false, line: "", label: "" };
  for (const w of i.waiting) {
    if (!w || !w.cwd || w.hold || !sameDirPath(w.cwd, i.cwd)) continue;
    const d = decidePairPin({ partners: i.partnersOf(w.label), head: i.head, nowMs: i.nowMs, enabled: true, windowMs: i.windowMs });
    if (d.pin) return { pin: true, line: `対の後ろ ${w.label} が並びで待つ（前の組 ${d.partner ?? "?"} と同じ版 ${String(i.head ?? "").slice(0, 9)}）＝早送りしない（2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）`, label: w.label };
  }
  return { pin: false, line: "", label: "" };
}

/** 作業ツリーの HEAD（全部の sha・読めなければ null） */
export function headOfCwd(cwd: string): string | null {
  try { return execFileSync("git", ["-C", cwd, "rev-parse", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || null; } catch { return null; }
}

// ─── 早送りを待たせる印（2027-01-02 作業員W2・晩の並べる段） ─────────────────────────────
export const SYNC_HOLD_FILE = "exam-sync-hold.json";
export type SyncHold = { pid: number; at: string; untilAt: string; why: string };
/** 純: 印が今効いているか。持ち主（pid）が生きていて期限（untilAt）の前なら訳、そうでなければ null（Windows は pid を使い回す＝期限で切る） */
export function syncHoldWhy(h: Partial<SyncHold> | null, nowMs: number, alive: (pid: number) => boolean): string | null {
  if (!h) return null;
  const until = Date.parse(String(h.untilAt ?? ""));
  if (!Number.isFinite(until) || nowMs >= until) return null;
  const pid = Number(h.pid);
  if (!Number.isFinite(pid) || pid <= 0 || !alive(pid)) return null;
  return String(h.why ?? "").trim().slice(0, 160) || "早送りを待つ印";
}
const pidAliveSync = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as { code?: string }).code === "EPERM"; } };
/** 印の道（作業ツリーの git の置き場・git rev-parse --git-path）。読めなければ null */
export function syncHoldPathOf(cwd: string): string | null {
  try {
    const out = execFileSync("git", ["-C", cwd, "rev-parse", "--git-path", SYNC_HOLD_FILE], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
    return out ? (isAbsolute(out) ? out : join(cwd, out)) : null;
  } catch { return null; }
}
/** 今効いている印の訳（無い・切れた・止めた時は null）。syncExamWorktree が早送りの直前に見る */
export function syncHoldNow(cwd: string, env: Record<string, string | undefined> = process.env, nowMs = Date.now()): string | null {
  if (String(env.EXAM_SYNC_SIDE_HOLD ?? "").trim().toLowerCase() === "off") return null;
  const p = syncHoldPathOf(cwd);
  if (!p || !existsSync(p)) return null;
  try { return syncHoldWhy(JSON.parse(readFileSync(p, "utf8")) as Partial<SyncHold>, nowMs, pidAliveSync); } catch { return null; }
}
/** 印を置く（副作用）。pid＝作業ツリーを読む子・untilAt＝段の上限＋猶予 */
export function setSyncHold(cwd: string, h: { pid: number; untilMs: number; why: string }, nowMs = Date.now()): boolean {
  const p = syncHoldPathOf(cwd);
  if (!p) return false;
  try { writeFileSync(p, JSON.stringify({ pid: h.pid, at: new Date(nowMs).toISOString(), untilAt: new Date(h.untilMs).toISOString(), why: h.why } satisfies SyncHold)); return true; } catch { return false; }
}
/** 印を外す（副作用）。pid を渡した時は、その pid の印だけ外す（別の子の印は残す） */
export function clearSyncHold(cwd: string, pid?: number): void {
  const p = syncHoldPathOf(cwd);
  if (!p || !existsSync(p)) return;
  try {
    if (pid != null) { const h = JSON.parse(readFileSync(p, "utf8")) as Partial<SyncHold>; if (Number(h.pid) !== pid) return; }
    unlinkSync(p);
  } catch { /* 外せなくても期限で切れる */ }
}
