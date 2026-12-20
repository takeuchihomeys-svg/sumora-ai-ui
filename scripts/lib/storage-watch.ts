// scripts/lib/storage-watch.ts — PC のストレージの見張り（作業員D・2026-12-01・統括役の頼み・純関数・消さない）
//   C の空き・作業場所（.claude/worktrees）の数と大きさ・Temp の大きさ（7日より古い物・動画編集 AI の一時フォルダは別に）を数え、
//   安全に消せる作業場所の一覧を出す。消すのは竹内さんに聞いてから（今まで通り）。
//   安全の線（全部を満たす物だけ）:
//     ① 守る作業場所（今使っている物）ではない・3日以内に触っていない
//     ② 記録していない変更が無い（行の終わりだけの違い・試験の印のファイル等の雑音は除く）
//     ③ 中身が残る: 名前のある枝に乗っている（枝は消さない）か、HEAD が main か別の枝に入っている
//     ④ 台帳の開いた行（todo〜on・waiting_owner・blocked）の題・次の一手に、作業場所の名前か枝の名前が出てこない
export const FREE_ALERT_GB = 15;
export const PROTECTED_WORKTREES: readonly string[] = ["exam-night", "boss-merge-1212", "merge-1130", "a-aix-1123", "todo-old-1124", "train-1112", "c-exam-1201", "d-relation-1201", "cursor-ext", "base-c982"]; // 12/01 統括役: cursor-ext・base-c982 も今使っている／12/20 統括役の合流の写し boss-merge-1212

/** 2026-12-20 統括役（竹内さん「ちゃんと整理していく仕組みになるようにして」）: 試験の係の列で待っている・流れている依頼の cwd（作業場所）は消さない。
 *  依頼ファイル（*.json・*.json.claimed）の cwd の末尾の名前を返す（純関数に近い・読めない物は飛ばす） */
export function queueCwdNames(jobs: ReadonlyArray<{ cwd?: string | null }>): string[] {
  const out = new Set<string>();
  for (const j of jobs) {
    const m = String(j.cwd ?? "").replace(/\\/g, "/").match(/\.claude\/worktrees\/([^/]+)/);
    if (m) out.add(m[1]);
  }
  return [...out];
}

/** 本体の node_modules が無事か（消す前と後で比べる）。上の段の数と、つなぎで消えやすかった包みの中身の有無 */
export type NodeModulesHealth = { topLevel: number; missing: string[] };
export const NODE_MODULES_SENTINELS: readonly string[] = ["typescript", "tsx", "next", "@supabase/supabase-js", "pdfjs-dist", "rimraf", "@napi-rs/canvas"];
export function healthBroken(before: NodeModulesHealth, after: NodeModulesHealth): string | null {
  if (after.topLevel < before.topLevel) return `本体の node_modules の上の段が ${before.topLevel}→${after.topLevel} に減った`;
  const lost = after.missing.filter((m) => !before.missing.includes(m));
  if (lost.length) return `本体の包みの中身が消えた: ${lost.join("・")}`;
  return null;
}
/** 記録していない変更のうち雑音として数えない物（棚卸し 12/01 の L の見立てと同じ） */
export const NOISE_RE = /(^|\/)(gate-excluded\.json|rules_digest_review\.md|tmp-[^/]*\.ts|kb-[^/]*\.json)$/;
/** 動画編集 AI の一時フォルダ（Python の mkdtemp の既定 tmpXXXX・名前に動画の語）。Temp の数とは別に出す */
export const VIDEO_TEMP_RE = /^tmp[a-z0-9_]{6,}$|tiktok|video|ffmpeg|whisper|動画/i;

export type WorktreeInfo = {
  name: string; branch: string | null; headInBranch: boolean; dirty: string[]; lastTouchMs: number; sizeBytes: number | null;
};
export type SafeVerdict = { name: string; safe: boolean; why: string[]; sizeBytes: number | null; branch: string | null };
export function safeOf(w: WorktreeInfo, o: { nowMs: number; openLedgerText: string; protectedNames?: readonly string[]; queueNames?: readonly string[] }): SafeVerdict {
  const why: string[] = [];
  if ((o.protectedNames ?? PROTECTED_WORKTREES).includes(w.name)) why.push("今使っている作業場所");
  if ((o.queueNames ?? []).includes(w.name)) why.push("試験の係の列の依頼が使う");
  if (o.nowMs - w.lastTouchMs < 3 * 86_400_000) why.push("3日以内に触った");
  const dirty = w.dirty.filter((f) => !NOISE_RE.test(f));
  if (dirty.length) why.push(`記録していない変更 ${dirty.length}（${dirty.slice(0, 3).join("・")}${dirty.length > 3 ? " ほか" : ""}）`);
  if (!w.branch && !w.headInBranch) why.push("枝が無く HEAD がどの枝にも入っていない");
  const t = o.openLedgerText;
  if (t.includes(w.name) || (w.branch && w.branch.length >= 6 && t.includes(w.branch))) why.push("台帳の開いた行に名前が出る");
  return { name: w.name, safe: why.length === 0, why, sizeBytes: w.sizeBytes, branch: w.branch };
}
const gb = (b: number | null | undefined) => (b == null ? "—" : `${Math.round((b / 1024 ** 3) * 10) / 10}GB`);
/** 消す手順（竹内さんに聞いてから）。node_modules のつなぎ（本体へのジャンクション）を先に外す＝11/04 の事故の教え
 *  2026-12-01 作業員D（片付けで起きた事）: node_modules が本物のフォルダで、その中の包み（pdfjs-dist・rimraf・@napi-rs/canvas）だけが本体へのつなぎだった作業場所があり、
 *  worktree remove がつなぎをたどって本体の3つの包みの中身を消した（exam-cloud の同じ版から写して戻した）。node_modules の中も含め、作業場所の中のつなぎを全部探して先に外す */
export function removeSteps(repoRoot: string, names: readonly string[]): string[] {
  const root = repoRoot.replace(/\//g, "\\");
  return names.flatMap((n) => [
    `powershell -c "Get-ChildItem -Recurse -Force -Attributes ReparsePoint '${root}\\.claude\\worktrees\\${n}' | ForEach-Object { cmd /c rmdir $_.FullName }"   ← 中のつなぎを全部外す（node_modules の中も・中身は消さない）`,
    `cmd /c rmdir "${root}\\.claude\\worktrees\\${n}\\node_modules"   ← つなぎだけ外す（中身は消さない）`,
    `git -C "${root}" worktree remove ".claude/worktrees/${n}"   ← 枝は消さない`,
  ]);
}
export function storageMorningLine(o: { freeBytes: number | null; worktrees: number; worktreeBytes: number | null; tempOldBytes: number | null; videoTempBytes: number | null; safe: readonly SafeVerdict[]; full: boolean }): string {
  const low = o.freeBytes != null && o.freeBytes < FREE_ALERT_GB * 1024 ** 3;
  const safeBytes = o.safe.reduce((a, s) => a + (s.sizeBytes ?? 0), 0);
  return `- ${low ? "⚠ " : ""}ストレージ: C の空き ${gb(o.freeBytes)}${low ? `（${FREE_ALERT_GB}GB を切った）` : ""}${o.full ? `・作業場所 ${o.worktrees}（${gb(o.worktreeBytes)}）・Temp の7日より古い物 ${gb(o.tempOldBytes)}・動画編集 AI の一時 ${gb(o.videoTempBytes)}・安全に消せる作業場所 ${o.safe.length}（${gb(safeBytes)}・消すのは竹内さんに聞いてから・手順は storage-watch.json）` : ""}`;
}
/** 毎週（日曜の晩 JST）か、空きが線を切った時だけ全部を数える */
export function fullRunDue(nowMs: number, freeBytes: number | null, force = false): boolean {
  if (force) return true;
  if (freeBytes != null && freeBytes < FREE_ALERT_GB * 1024 ** 3) return true;
  return new Date(nowMs + 9 * 3_600_000).getUTCDay() === 0;
}
