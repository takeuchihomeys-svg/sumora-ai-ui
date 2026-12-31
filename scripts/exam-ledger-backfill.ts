// scripts/exam-ledger-backfill.ts — 結果の印が無い台帳の行に、前の回（係の済みの依頼の env・全部 on の組の控えの on）から印と結果の1行を付け直し、振り分ける
//
// 2026-12-24 作業員W2（台帳 #1589 ②・統括役「結果の印が無い115本を、前の回の設定（exam-queue の env）から付け直して振り分ける」）。
//   読む物: 手元の係のファイル（exam-queue/done の依頼・results の結果・係の作業ツリーの全部 on の組の控えと比べ）と、台帳の軽い読み1本（スイッチのある開いた行・約600行）。
//   書く物（--apply の時だけ）: 台帳の行の exam_labels・exam_result（係の finish と同じ形＝scripts/lib/exam-ledger-attach.ts）と、exam_runs.switch_names（列がある時だけ）。
//   振り分け（ATTACH_BUCKET_JA）: 単独で試した 悪化あり／悪化0／判断に使えない・束だけで試した・どこでも試していない。数と台帳の id だけ出す（中身・会話は出さない）。
//   LLM 0回・費用0。DB の書き込みは行ごとの update（数百行）＝夜か昼の軽い時間に。
//
// 実行:
//   npx tsx --env-file=.env.local scripts/exam-ledger-backfill.ts                 # 数えるだけ（書かない）
//   npx tsx --env-file=.env.local scripts/exam-ledger-backfill.ts --apply         # 台帳と exam_runs に書く
//   [--days=30]（済みの依頼の作った日の窓）[--rows=all]（印のある行も新しい回で足す・既定は印の無い行だけ）[--stage=built_off]（段で絞る）[--json-out=<path>]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import {
  runAttachOf, ledgerPatchOf, attachBucketOf, writeSwitchNames, isRealmissOnCmd, realmissNotePath, realmissComparePath, ATTACH_BUCKET_JA, ATTACH_SKIP_STAGES,
  type AttachBucket, type JobLite, type LedgerRowLite, type RunAttach, type AttachDb,
} from "./lib/exam-ledger-attach";

const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const readJson = <T,>(f: string): T | null => { try { return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : null; } catch { return null; } };

/** 済みの依頼から結ぶ形を作る（純に近い・ファイルだけ読む）。新しい順でなく時刻の順 */
export function attachesFromQueue(queueDir: string, sinceMs: number): { attaches: RunAttach[]; jobs: number; skipped: Record<string, number> } {
  const done = join(queueDir, "done"), res = join(queueDir, "results");
  const out: RunAttach[] = []; const skipped: Record<string, number> = {}; let jobs = 0;
  for (const f of existsSync(done) ? readdirSync(done).filter((x) => x.endsWith(".json")) : []) {
    const j = readJson<JobLite & { createdAt?: string }>(join(done, f));
    if (!j?.label) continue;
    const t = Date.parse(String(j.createdAt ?? ""));
    if (Number.isFinite(t) && t < sinceMs) continue;
    jobs++;
    const result = readJson<Record<string, unknown>>(join(res, `${j.label}.json`));
    const on = isRealmissOnCmd(j.cmds) && j.cwd;
    const a = runAttachOf({ job: j, result, note: on ? readJson(realmissNotePath(j.cwd!, j.label)) : null, compare: on ? readJson(realmissComparePath(j.cwd!, j.label)) : null });
    if (!a.line) { skipped[a.why] = (skipped[a.why] ?? 0) + 1; continue; }
    out.push(a);
  }
  out.sort((x, y) => String(x.at ?? "").localeCompare(String(y.at ?? "")));
  return { attaches: out, jobs, skipped };
}

/** 1行に、その行のスイッチを試した回を時刻の順に当てた後の形と振り分け（純） */
export function foldRow(row: LedgerRowLite, attaches: ReadonlyArray<RunAttach>): { patch: { exam_labels?: string[]; exam_result?: string } | null; bucket: AttachBucket; runs: number } {
  const sw = String(row.switch_name ?? "").trim();
  const mine = attaches.filter((a) => a.switches.includes(sw));
  let st: LedgerRowLite = { ...row };
  for (const a of mine) { const p = ledgerPatchOf(st, a); if (p) st = { ...st, ...p }; }
  const labelsChanged = JSON.stringify(st.exam_labels ?? []) !== JSON.stringify(row.exam_labels ?? []);
  const resultChanged = (st.exam_result ?? "") !== (row.exam_result ?? "");
  const patch = labelsChanged || resultChanged ? { ...(labelsChanged ? { exam_labels: st.exam_labels ?? [] } : {}), ...(resultChanged ? { exam_result: st.exam_result ?? "" } : {}) } : null;
  return { patch, bucket: attachBucketOf(mine), runs: mine.length };
}

async function main() {
  const apply = flag("apply");
  const days = Number(arg("days", "30")) || 30;
  const queueDir = join(examCacheRoot(), "exam-queue");
  const { attaches, jobs, skipped } = attachesFromQueue(queueDir, Date.now() - days * 86_400_000);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  if (!String(process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim()) { console.log("サーバーの鍵（SUPABASE_SERVICE_ROLE_KEY）が無い＝台帳を読めない・書けない（RLS）。鍵のある .env.local で流す"); process.exitCode = 1; return; }
  // 2026-12-25 統括役（合流・supabase-limit-guard）: limit(5000) は1回 1,000行で切れる（開いた行は約600＝いずれ越える）＝1,000行ずつ回して読む
  const stageArg = arg("stage");
  const ledgerQ = () => { let q = sb.from("work_items").select("id, stage, switch_name, exam_labels, exam_result").not("switch_name", "is", null).not("stage", "in", `(${ATTACH_SKIP_STAGES.join(",")})`); if (stageArg) q = q.eq("stage", stageArg); return q; };
  const { data, error } = await fetchAllRowsResult((from, to) => ledgerQ().order("id").range(from, to), { max: 5000, label: "台帳" });
  if (error) throw new Error(`台帳を読めない: ${error.message}`);
  const rows = (data ?? []) as LedgerRowLite[];
  const target = arg("rows") === "all" ? rows : rows.filter((r) => !(r.exam_labels?.length) && !(r.exam_result ?? "").trim());
  const buckets: Record<AttachBucket, number[]> = { single_worse: [], single_ok: [], single_unclear: [], bundle_only: [], untested: [] };
  const patches: Array<{ id: number; patch: NonNullable<ReturnType<typeof foldRow>["patch"]> }> = [];
  for (const r of target) {
    const f = foldRow(r, attaches);
    buckets[f.bucket].push(r.id);
    if (f.patch) patches.push({ id: r.id, patch: f.patch });
  }
  console.log(`■ 結果の印の付け直し（#1589 ②・${apply ? "書く" : "数えるだけ"}）: 済みの依頼 ${jobs}本（${days}日）・結べる回 ${attaches.length}（単独 ${attaches.filter((a) => !a.bundle).length}・束 ${attaches.filter((a) => a.bundle).length}）`);
  console.log(`  結ばない回: ${Object.entries(skipped).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "0"}`);
  console.log(`  台帳の行 ${rows.length}（開いた・スイッチあり）のうち見た ${target.length}${target.length === rows.length ? "" : "（印の無い行）"}・印を付ける ${patches.length}`);
  for (const k of Object.keys(buckets) as AttachBucket[]) console.log(`  - ${ATTACH_BUCKET_JA[k]}: ${buckets[k].length}${buckets[k].length ? `（#${buckets[k].slice(0, 40).join("・#")}${buckets[k].length > 40 ? " ほか" : ""}）` : ""}`);
  const out = arg("json-out");
  if (out) writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, jobs, attaches: attaches.length, rows: rows.length, target: target.length, buckets, patches: patches.map((p) => ({ id: p.id, labels: p.patch.exam_labels?.length ?? null, result: p.patch.exam_result != null })) }, null, 1));
  if (!apply) { console.log("  （--apply で書く）"); return; }
  let ok = 0, ng = 0;
  for (const p of patches) {
    const { error: ue } = await sb.from("work_items").update({ ...p.patch, updated_at: new Date().toISOString() }).eq("id", p.id);
    if (ue) { ng++; if (ng <= 3) console.log(`  #${p.id} に書けない（${ue.message.slice(0, 80)}）`); } else ok++;
  }
  console.log(`  台帳に書いた ${ok}・書けない ${ng}`);
  // exam_runs の名（列がある時だけ・同じ label は上書き）
  const probe = await sb.from("exam_runs").select("switch_names").limit(1);
  if (probe.error) { console.log(`  exam_runs.switch_names: 列がまだ無い（DDL の後にもう一度 --apply）`); return; }
  let sn = 0;
  for (const a of attaches) if ((await writeSwitchNames(sb as unknown as AttachDb, a.label, a.switches)) === "written") sn++;
  console.log(`  exam_runs に名を書いた回 ${sn}/${attaches.length}（exam_runs に行の無い label は書かれない）`);
}

if (/exam-ledger-backfill\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
