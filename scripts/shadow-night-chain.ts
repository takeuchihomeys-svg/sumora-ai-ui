// scripts/shadow-night-chain.ts — 影の比べ（DeepSeek）から朝の段上げまでを1本でつなぐ晩の鎖（2026-12-10 作業員D）
//
// 竹内さんの決め（12/10 P1）「これで循環していくように スイッチいれていくようにする」「deepseek で大量に」・統括役の決め（12/10 昼「案は全部進めてください」）。
//   晩（22時以降）: ① 影で違った番を試験の問題にする（shadow-exam-intake --apply）
//                   ② DeepSeek の影で段上げの候補（promote）になり Claude の確かめ待ち（wait）の直しだけ、Claude の確かめを exam-conductor に積む
//                      （1直し最大2問×1回・--force は使わない・1晩の見積り $1 まで・積んだら shadow_targets.claude_check=pending・claude_check_note=label=<札>）
//                   ③ 割れた（split）・止める（stop）直しの問題の id をファイルに書いて作業員C に渡す（本文なし）
//   朝（--morning）: pending の直しの試験の結果（exam-queue/results/<札>.json）を読み、悪化0で比べられた＝pass／悪化あり＝fail を書く。
//                   決まらない物（比べられない・結果がまだ）は pending のまま一覧に出す（段上げしない）
// 使い方（試験の問題を置く作業ツリー＝exam-night で・鍵は exam-night の .env.local）:
//   見る:  npx tsx --env-file=.env.local scripts/shadow-night-chain.ts            （DB にも試験にも書かない・やる事だけ出す）
//   晩:    npx tsx --env-file=.env.local scripts/shadow-night-chain.ts --apply    （22時〜8時だけ動く）
//   朝:    npx tsx --env-file=.env.local scripts/shadow-night-chain.ts --morning --apply
//   選び:  --max-usd=1（1晩の Claude の見積りの上限）--usd-per-q=0.12（1問1回の見積り）--days=7（intake の日数）
import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { serviceKeyFrom } from "./lib/exam-conductor-core";
import { examCacheRoot } from "./lib/llm-cassette";
import { shadowVerdictOf, claudeConfirmStateOf, claudeConfirmPick, SHADOW_LINES, type ShadowVerdict } from "../app/lib/brain-shadow";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const APPLY = flag("apply"), MORNING = flag("morning");
const jstNow = () => new Date(Date.now() + 9 * 3600_000);
const jstDate = () => jstNow().toISOString().slice(0, 10);
const jstHour = () => jstNow().getUTCHours();
const envFileArg = () => { const i = process.execArgv.concat(process.argv).find((a) => a.startsWith("--env-file=")); return i ? i.slice("--env-file=".length) : ".env.local"; };

/** 試験の結果から pass／fail／決まらない（朝の判定の1か所） */
function confirmResultOf(j: { worse?: number | null; worseSure?: unknown[] | null; verdict?: string | null } | null): "pass" | "fail" | null {
  if (!j) return null;
  if ((j.worseSure?.length ?? 0) > 0 || (typeof j.worse === "number" && j.worse > 0)) return "fail";
  if (j.worse === 0 && !/^比べられない/.test(String(j.verdict ?? ""))) return "pass";
  return null;
}
const labelOf = (sw: string) => `shc-${sw.toLowerCase().replace(/_/g, "-").slice(0, 28)}-${jstDate().slice(5).replace("-", "")}`;
const labelInNote = (note: string | null) => /label=([\w.-]+)/.exec(String(note ?? ""))?.[1] ?? null;

type Row = { switch_name: string; provider: string | null; differs: boolean | null; outcome: string | null; question_id: string | null; created_at: string };

async function main() {
  const readProd = () => { for (const p of [".env.prod", join(dirname(dirname(examCacheRoot())), ".env.prod")]) { try { return readFileSync(p, "utf8"); } catch { /* 次 */ } } return null; };
  const key = serviceKeyFrom(process.env, readProd);
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（shadow_brain_runs・shadow_targets は RLS が有効）。exam-night の .env.local を --env-file に渡す");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key);
  const resultsDir = join(examCacheRoot(), "exam-queue", "results");
  const { data: tg, error: te } = await sb.from("shadow_targets").select("switch_name, claude_check, claude_check_note");
  if (te) throw new Error(`shadow_targets が読めない: ${te.message}`);
  const targets = (tg ?? []) as Array<{ switch_name: string; claude_check: string | null; claude_check_note: string | null }>;

  if (MORNING) {
    const pend = targets.filter((t) => t.claude_check === "pending");
    if (!pend.length) { console.log("Claude の確かめ pending の直しは 0"); return; }
    for (const t of pend) {
      const label = labelInNote(t.claude_check_note);
      const f = label ? join(resultsDir, `${label}.json`) : null;
      const j = f && existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
      const res = confirmResultOf(j);
      if (!res) { console.log(`  決まらない: ${t.switch_name}（札 ${label ?? "なし"}・${j ? String(j.verdict ?? "").slice(0, 60) : "結果がまだ"}）→ pending のまま`); continue; }
      const note = `${t.claude_check_note ?? ""}・朝 ${jstDate()}: 悪化 ${j.worse}・良くなった ${j.better ?? "?"}・${j.usd ?? ""}`.slice(0, 300);
      console.log(`  ${res === "pass" ? "通過" : "落ち"}: ${t.switch_name}（札 ${label}・悪化 ${j.worse}・良くなった ${j.better ?? "?"}）`);
      if (APPLY) {
        const { error } = await sb.from("shadow_targets").update({ claude_check: res, claude_check_at: new Date().toISOString(), claude_check_note: note })
          .eq("switch_name", t.switch_name).eq("claude_check", "pending");
        if (error) console.warn(`    書けない: ${error.message}`);
      }
    }
    return;
  }

  const h = jstHour();
  if (APPLY && h >= 8 && h < 22) throw new Error(`晩の鎖は 22時〜8時だけ（今 JST ${h}時）。見るだけなら --apply を外す`);
  const cwd = resolve(arg("cwd", process.cwd()));
  const envFile = envFileArg(); // 下の shell: true の呼び出しでは引用符で包む（絶対の道に空白があると切れる・2026-12-31 #1592）

  // ① 影で違った番を問題にする（--apply の時だけ spec.json と question_id を書く）
  console.log(`① 影→問題（shadow-exam-intake${APPLY ? " --apply" : "・見るだけ"}）`);
  const r1 = spawnSync("npx", ["tsx", `"--env-file=${envFile}"`, "scripts/shadow-exam-intake.ts", `--days=${arg("days", "7")}`, ...(APPLY ? ["--apply"] : [])], { cwd, encoding: "utf8", shell: true });
  console.log(String(r1.stdout ?? "").split("\n").slice(0, 12).map((l) => `   ${l}`).join("\n"));
  if (r1.status !== 0) console.warn(`   intake が止まった（${String(r1.stderr ?? "").trim().split("\n").pop()}）・続きは今ある question_id で進める`);

  // ② 判定と Claude の確かめ
  const since = new Date(Date.now() - SHADOW_LINES.windowDays * 86_400_000).toISOString();
  const { data: rows, error } = await sb.from("shadow_brain_runs").select("switch_name, provider, differs, outcome, question_id, created_at")
    .gte("created_at", since).eq("marked", true).is("error", null).limit(5000);
  if (error) throw new Error(error.message);
  const rs = (rows ?? []) as Row[];
  const verdicts = shadowVerdictOf(rs).filter((v) => v.provider === "deepseek");
  const checkOf = new Map(targets.map((t) => [t.switch_name, t.claude_check]));
  const maxUsd = Number(arg("max-usd", "1")) || 1, perQ = Number(arg("usd-per-q", "0.12")) || 0.12;
  let spent = 0;
  const queued: string[] = [], skipped: string[] = [];
  console.log(`② Claude の確かめ（DeepSeek の promote で wait の直し・最大2問×1回・1晩 $${maxUsd} まで・1問 $${perQ} の見積り）`);
  for (const v of verdicts) {
    if (claudeConfirmStateOf(v, checkOf.get(v.switch_name)) !== "wait") continue;
    const qs = claudeConfirmPick(rs, v.switch_name).slice(0, 2);
    if (!qs.length) { skipped.push(`${v.switch_name}（問題がまだ無い）`); continue; }
    if (spent + qs.length * perQ > maxUsd) { skipped.push(`${v.switch_name}（今晩の $${maxUsd} を超える）`); continue; }
    const label = labelOf(v.switch_name);
    const argv = ["tsx", `"--env-file=${envFile}"`, "scripts/exam-conductor.ts", "--add", `--label=${label}`, "--owner=作業員D", `--switch=${v.switch_name}`, `"--cwd=${cwd}"`,
      `--only=${qs.join(",")}`, "--stage=brain", "--repeat=1", `--env=LLM_TEST_FINAL_CLAUDE=1,${v.switch_name}=on`];
    console.log(`   ${v.switch_name}: 問題 ${qs.join(",")}・札 ${label}`);
    if (!APPLY) { spent += qs.length * perQ; queued.push(v.switch_name); continue; }
    const r2 = spawnSync("npx", argv, { cwd, encoding: "utf8", shell: true });
    if (r2.status !== 0) { skipped.push(`${v.switch_name}（積めない: ${String(r2.stderr || r2.stdout || "").trim().split("\n").pop()?.slice(0, 120)}）`); continue; }
    const { error: ue } = await sb.from("shadow_targets").update({ claude_check: "pending", claude_check_at: new Date().toISOString(), claude_check_note: `label=${label}・問題 ${qs.join(",")}・前: ${checkOf.get(v.switch_name) ?? "null"}` })
      .eq("switch_name", v.switch_name);
    if (ue) console.warn(`   pending を書けない: ${ue.message}`);
    spent += qs.length * perQ; queued.push(v.switch_name);
  }
  console.log(`   積んだ ${queued.length}（見積り $${spent.toFixed(2)}）${queued.length ? `: ${queued.join("・")}` : ""}`);
  for (const s of skipped) console.log(`   積まない: ${s}`);

  // ③ 割れた・止める直しの問題を作業員C へ（id だけ）
  const splits = verdicts.filter((v): v is ShadowVerdict => v.verdict === "split" || v.verdict === "stop").map((v) => ({
    switch_name: v.switch_name, verdict: v.verdict, n: v.n, differs: v.differs, closer: v.closer, farther: v.farther, same: v.same,
    question_ids: [...new Set(rs.filter((r) => r.switch_name === v.switch_name && r.differs && r.question_id).map((r) => r.question_id as string))],
  }));
  console.log(`③ 割れた・止める直し ${splits.length}${splits.length ? `: ${splits.map((s) => `${s.switch_name}（${s.verdict}・問題 ${s.question_ids.length}）`).join("・")}` : ""}`);
  if (APPLY && splits.length) {
    const dir = join(examCacheRoot(), "shadow-intake"); mkdirSync(dir, { recursive: true });
    const f = join(dir, `split-${jstDate()}.json`);
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), for: "作業員C", items: splits }, null, 2));
    console.log(`   書いた: ${f}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
