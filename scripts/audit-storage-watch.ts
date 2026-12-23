// scripts/audit-storage-watch.ts — PC のストレージの見張り（作業員D・2026-12-01・統括役の頼み・読むだけ・何も消さない・LLM なし・晩の仕事）
//   毎晩: C の空きだけ見る（速い）。毎週（日曜の晩）と、空きが 15GB を切った晩は全部を数える（作業場所の数と大きさ・Temp・安全に消せる作業場所）。
//   線と手順は scripts/lib/storage-watch.ts。書く物: <exam-cache>/storage-watch.json（morning は朝の1枚が読む・消す手順つき）。
//   台帳の開いた行は work_items の題・次の一手だけ読む（--no-db で読まない）。消すのは竹内さんに聞いてから。
//   実行: npx tsx --env-file=.env.local scripts/audit-storage-watch.ts [--full] [--no-size] [--no-db] [--write]
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { safeOf, removeSteps, storageMorningLine, fullRunDue, VIDEO_TEMP_RE, queueCwdNames, healthBroken, NODE_MODULES_SENTINELS, type WorktreeInfo, type NodeModulesHealth } from "./lib/storage-watch";

const flag = (k: string) => process.argv.includes(`--${k}`);
const argVal = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
/** 2026-12-20 統括役: 本体の node_modules の無事（消す前後で比べる） */
function nmHealth(repoRoot: string): NodeModulesHealth {
  const nm = join(repoRoot, "node_modules");
  let topLevel = 0; try { topLevel = readdirSync(nm).length; } catch { /* 無い */ }
  const missing = NODE_MODULES_SENTINELS.filter((m) => { try { return readdirSync(join(nm, m)).length === 0; } catch { return true; } });
  return { topLevel, missing: [...missing] };
}
/** 作業場所の中のつなぎ（ジャンクション・シンボリックリンク）を全部探す。つなぎの先へは降りない */
function reparsePoints(dir: string, out: string[] = []): string[] {
  let ents: string[] = []; try { ents = readdirSync(dir); } catch { return out; }
  for (const e of ents) {
    if (e === ".git") continue;
    const f = join(dir, e); let st; try { st = lstatSync(f); } catch { continue; }
    if (st.isSymbolicLink()) { out.push(f); continue; }
    if (st.isDirectory()) reparsePoints(f, out);
  }
  return out;
}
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
  let infos: WorktreeInfo[] = [], tempOld: number | null = null, videoTemp: number | null = null, openText = "", ledgerRead = false;
  const lf = argVal("ledger-file"); if (lf) { try { openText = readFileSync(lf, "utf8"); ledgerRead = true; } catch { /* 読めない */ } }
  // 12/20 統括役: 試験の係の列の依頼（待ち・流れている）の cwd は消さない
  const qRoot = join(examCacheRoot(), "exam-queue");
  const qJobs: Array<{ cwd?: string }> = [];
  try { for (const f of readdirSync(qRoot)) if (f.endsWith(".json") || f.endsWith(".json.claimed")) { try { qJobs.push(JSON.parse(readFileSync(join(qRoot, f), "utf8"))); } catch { /* 書きかけ */ } } } catch { /* 列が無い */ }
  const queueNames = queueCwdNames(qJobs);
  if (full) {
    if (!flag("no-db") && !ledgerRead) {
      // 12/20 統括役: service_role が無い時は anon で読む（題と次の一手だけ）。読めなければ --apply は断る
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } });
      // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（開いた行が 1,000 を超えると後ろの行の作業場所を「台帳に無い」と見る）
      const { data, error } = await fetchAllRowsResult<{ title: string | null; next_step: string | null }>((a, b) => sb.from("work_items").select("title, next_step").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "storage-watch work_items", enabled: true });
      if (!error && data) { ledgerRead = true; openText = (data as Array<{ title: string | null; next_step: string | null }>).map((r) => `${r.title ?? ""} ${r.next_step ?? ""}`).join("\n"); }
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
  const verdicts = infos.map((w) => safeOf(w, { nowMs: now, openLedgerText: openText, queueNames }));
  const safe = verdicts.filter((v) => v.safe).sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0));
  const wtBytes = infos.some((i) => i.sizeBytes != null) ? infos.reduce((a, i) => a + (i.sizeBytes ?? 0), 0) : null;
  const morning = storageMorningLine({ freeBytes, worktrees: infos.length, worktreeBytes: wtBytes, tempOldBytes: tempOld, videoTempBytes: videoTemp, safe, full });
  console.log(morning);
  if (full) {
    const why: Record<string, number> = {}; for (const v of verdicts) for (const w of v.why) { const k = w.replace(/（.*$/, "").replace(/\s*\d+$/, ""); why[k] = (why[k] ?? 0) + 1; }
    console.log(`残す理由: ${Object.entries(why).map(([k, n]) => `${k} ${n}`).join("・")}`);
    console.log(`安全に消せる作業場所（大きい順・上位20）: ${safe.slice(0, 20).map((s) => `${s.name}${s.sizeBytes != null ? `(${Math.round(s.sizeBytes / 1024 ** 2)}MB)` : ""}`).join("・")}`);
  }
  // 2026-12-20 統括役（竹内さん「ちゃんと整理していく仕組みになるようにして」）: --apply で安全な作業場所を片付ける（--apply-when-full は毎週の全部数えの晩だけ）。
  //   順: 本体 node_modules の無事を控える → 作業場所の中のつなぎを全部 cmd /c rmdir で外す（中身は消さない）→ 残っていないか確かめる
  //   → git worktree remove（--force なし・枝は消さない）→ 本体の無事を比べ、崩れたらその場で止める（11/04・12/01・12/06 の事故の教え）。
  //   台帳を読めなかった時は消さない（開いた仕事の作業場所を消さないため）。--apply=N で N 個まで。
  const applyArg = process.argv.find((a) => a === "--apply" || a.startsWith("--apply="));
  if ((applyArg || flag("apply-when-full")) && full) {
    if (!ledgerRead) console.log("片付け: 台帳を読めないので消さない（--ledger-file= で題を渡せる）");
    else {
      const max = Number(applyArg?.split("=")[1] ?? "1000") || 1000;
      const before = nmHealth(repoRoot);
      if (before.topLevel === 0) console.log("片付け: 本体の node_modules が読めないので消さない");
      else {
        let done = 0; const failed: string[] = [];
        for (const s of safe.slice(0, max)) {
          const p = join(wtRoot, s.name);
          // 12/20 竹内さん「まだ行っていない土台や作業もある可能性がある　そこちゃんと把握する」: 中身が main に全部入った物だけ自動で消す。
          //   main に入っていない仕事のある写しは消さず、棚卸しの一覧に回す（枝が残っても、写しが消えると途中の仕事が見えなくなるため）
          const head = git(p, ["rev-parse", "HEAD"]);
          let inMain = false; try { execFileSync("git", ["-C", repoRoot, "merge-base", "--is-ancestor", head, "origin/main"], { stdio: "ignore" }); inMain = !!head; } catch { /* 入っていない */ }
          if (!inMain) { failed.push(`${s.name}（main に入っていない仕事＝棚卸しへ）`); continue; }
          for (const r of reparsePoints(p)) { try { execFileSync("cmd", ["/c", "rmdir", r], { stdio: "ignore" }); } catch { /* 下で確かめる */ } }
          const left = reparsePoints(p);
          if (left.length) { failed.push(`${s.name}（つなぎが外れない ${left.length}）`); continue; }
          try { execFileSync("git", ["-C", repoRoot, "worktree", "remove", `.claude/worktrees/${s.name}`], { stdio: "ignore" }); }
          catch { failed.push(`${s.name}（worktree remove が断った）`); continue; }
          const broken = healthBroken(before, nmHealth(repoRoot));
          if (broken) { console.log(`片付け: ⛔ 止めた（${s.name} の後で ${broken}）。npm ci で戻す`); process.exitCode = 1; break; }
          done++;
        }
        console.log(`片付け: 消した ${done}・消さなかった ${failed.length}${failed.length ? `（${failed.slice(0, 5).join("・")}${failed.length > 5 ? " ほか" : ""}）` : ""}・枝は残した`);
      }
    }
  }
  if (flag("write")) {
    const f = join(examCacheRoot(), "storage-watch.json");
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), full, freeBytes, worktrees: infos.length, worktreeBytes: wtBytes, tempOldBytes: tempOld, videoTempBytes: videoTemp, safe, kept: verdicts.filter((v) => !v.safe), steps: removeSteps(repoRoot, safe.map((s) => s.name)), stepsNote: "消すのは竹内さんに聞いてから。1つずつ: つなぎを外す → worktree remove。1個目の後に本体の node_modules の件数が変わらない事を確かめてから続ける（11/04 の事故）", morning }, null, 1));
    console.log(`書いた: ${f}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
