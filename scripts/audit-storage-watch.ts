// scripts/audit-storage-watch.ts — PC のストレージの見張り（作業員D・2026-12-01・統括役の頼み・読むだけ・何も消さない・LLM なし・晩の仕事）
//   毎晩: C の空きだけ見る（速い）。毎週（日曜の晩）と、空きが 15GB を切った晩は全部を数える（作業場所の数と大きさ・Temp・安全に消せる作業場所）。
//   線と手順は scripts/lib/storage-watch.ts。書く物: <exam-cache>/storage-watch.json（morning は朝の1枚が読む・消す手順つき）。
//   台帳の開いた行は work_items の題・次の一手だけ読む（--no-db で読まない）。消すのは竹内さんに聞いてから。
//   実行: npx tsx --env-file=.env.local scripts/audit-storage-watch.ts [--full] [--no-size] [--no-db] [--write]
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { safeOf, removeSteps, storageMorningLine, fullRunDue, VIDEO_TEMP_RE, type WorktreeInfo } from "./lib/storage-watch";

const flag = (k: string) => process.argv.includes(`--${k}`);
const git = (cwd: string, args: string[]) => { try { return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
/** 大きさ（つなぎ・シンボリックリンクはたどらない＝node_modules のジャンクションは数えない） */
function sizeOf(p: string, filter?: (name: string, st: { mtimeMs: number }) => boolean, depth = 0): number {
  let n = 0;
  let ents: string[] = []; try { ents = readdirSync(p); } catch { return 0; }
  for (const e of ents) {
    const f = join(p, e); let st; try { st = lstatSync(f); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (depth === 0 && filter && !filter(e, st)) continue;
    n += st.isDirectory() ? sizeOf(f, undefined, depth + 1) : st.size;
  }
  return n;
}

(async () => {
  const now = Date.now();
  let freeBytes: number | null = null;
  try { const s = statfsSync("C:\\"); freeBytes = s.bavail * s.bsize; } catch { /* 読めない */ }
  const full = fullRunDue(now, freeBytes, flag("full"));
  const repoRoot = dirname(git(process.cwd(), ["rev-parse", "--path-format=absolute", "--git-common-dir"]) || join(process.cwd(), ".git"));
  const wtRoot = join(repoRoot, ".claude", "worktrees");
  let infos: WorktreeInfo[] = [], tempOld: number | null = null, videoTemp: number | null = null, openText = "";
  if (full) {
    if (!flag("no-db")) {
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
      const { data } = await sb.from("work_items").select("title, next_step").not("stage", "in", "(done,dropped)").limit(3000);
      openText = ((data ?? []) as Array<{ title: string | null; next_step: string | null }>).map((r) => `${r.title ?? ""} ${r.next_step ?? ""}`).join("\n");
    }
    const names = existsSync(wtRoot) ? readdirSync(wtRoot).filter((n) => { try { return statSync(join(wtRoot, n)).isDirectory() && existsSync(join(wtRoot, n, ".git")); } catch { return false; } }) : [];
    for (const name of names) {
      const p = join(wtRoot, name);
      const br = git(p, ["rev-parse", "--abbrev-ref", "HEAD"]);
      const branch = br && br !== "HEAD" ? br : null;
      const headInBranch = !!branch || !!git(p, ["branch", "-a", "--contains", "HEAD"]);
      const dirty: string[] = [];
      for (const l of git(p, ["status", "--porcelain"]).split("\n").filter(Boolean)) {
        const f = l.slice(3).replace(/^"|"$/g, "");
        if (l.startsWith(" M") || l.startsWith("M ")) { try { execFileSync("git", ["-C", p, "diff", "--quiet", "--ignore-cr-at-eol", "--", f], { stdio: "ignore" }); continue; } catch { /* 本当の差 */ } }
        dirty.push(f);
      }
      let lastTouchMs = 0; try { lastTouchMs = Math.max(statSync(join(p, ".git")).mtimeMs, Date.parse(git(p, ["log", "-1", "--format=%cI"]) || "0") || 0); } catch { /* */ }
      infos.push({ name, branch, headInBranch, dirty, lastTouchMs, sizeBytes: flag("no-size") ? null : sizeOf(p) });
    }
    const T = tmpdir(), old = now - 7 * 86_400_000;
    tempOld = sizeOf(T, (n, st) => st.mtimeMs < old && !VIDEO_TEMP_RE.test(n));
    videoTemp = sizeOf(T, (n) => VIDEO_TEMP_RE.test(n));
  }
  const verdicts = infos.map((w) => safeOf(w, { nowMs: now, openLedgerText: openText }));
  const safe = verdicts.filter((v) => v.safe).sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0));
  const wtBytes = infos.some((i) => i.sizeBytes != null) ? infos.reduce((a, i) => a + (i.sizeBytes ?? 0), 0) : null;
  const morning = storageMorningLine({ freeBytes, worktrees: infos.length, worktreeBytes: wtBytes, tempOldBytes: tempOld, videoTempBytes: videoTemp, safe, full });
  console.log(morning);
  if (full) {
    const why: Record<string, number> = {}; for (const v of verdicts) for (const w of v.why) { const k = w.replace(/（.*$/, "").replace(/\s*\d+$/, ""); why[k] = (why[k] ?? 0) + 1; }
    console.log(`残す理由: ${Object.entries(why).map(([k, n]) => `${k} ${n}`).join("・")}`);
    console.log(`安全に消せる作業場所（大きい順・上位20）: ${safe.slice(0, 20).map((s) => `${s.name}${s.sizeBytes != null ? `(${Math.round(s.sizeBytes / 1024 ** 2)}MB)` : ""}`).join("・")}`);
  }
  if (flag("write")) {
    const f = join(examCacheRoot(), "storage-watch.json");
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), full, freeBytes, worktrees: infos.length, worktreeBytes: wtBytes, tempOldBytes: tempOld, videoTempBytes: videoTemp, safe, kept: verdicts.filter((v) => !v.safe), steps: removeSteps(repoRoot, safe.map((s) => s.name)), stepsNote: "消すのは竹内さんに聞いてから。1つずつ: つなぎを外す → worktree remove。1個目の後に本体の node_modules の件数が変わらない事を確かめてから続ける（11/04 の事故）", morning }, null, 1));
    console.log(`書いた: ${f}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
