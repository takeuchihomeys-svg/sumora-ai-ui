// scripts/audit-exam-writer-match.ts — 試験の下書きの段の結果を、竹内さんの実送信（problems.json の staffText）と見張りと同じ読みで並べる（読むだけ・LLM なし・費用0・記録だけ）
//   計算は scripts/lib/exam-writer-match.ts（as_is／same_meaning／miss／na・作業員A の自動返信の地図と同じ名前）
// 実行: npx tsx scripts/audit-exam-writer-match.ts --labels=<印,…> [--results=<scripts/brain-exam/results>] [--problems=<problems.json>] [--json=<file>] [--fact-roots] [--write]
// 2027-01-01 作業員W1（台帳 #2221 ②・試験の比べが事実の種類を捨てる）:
//   --fact-roots: 下書きと実送信の事実の違いに根を付けて数える（app/lib/fact-root・本番の scripts/audit-fact-root と同じ根の名前・値と本文は出さない）。
//     試験は会話・実送信・記録の日付をずらして解かせる（brain-exam.shiftProblem）ので、根は同じ日数だけ実送信と会話をずらしてから比べる（scripts/lib/fact-root-exam）。
//     ずらしをそろえると判定（as_is／miss 等）が変わる答案の数も出す＝今までの比べの試験の形の外れの数。
//   EXAM_WRITER_MATCH_SHIFT=on: 表の判定（match）もずらしをそろえた比べにする（既定 off＝今までの比べのまま・変わる数を見てから決める）。
//   --write（夜だけ・22〜9時）: quality_daily の fact_root:*（scope exam）へ。--fact-roots を含む。
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { matchDraft, writerMatchTable, type WriterMatch } from "./lib/exam-writer-match";
import { examFactRootsInputOf, examShiftDaysOf, examStaffTextsOf, type ExamProblemFr } from "./lib/fact-root-exam";
import { factRootLinesOf, factRootQdRows, factRootTally, type FactRootItem } from "../app/lib/fact-root";
import { qdWriteOk, upsertQdGroups } from "./lib/quality-daily-write";
import { qdScopeIntoMetric } from "../app/lib/quality-daily-scope";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const WRITE = flag("write");
const FR = flag("fact-roots") || WRITE;
const SHIFT = (process.env.EXAM_WRITER_MATCH_SHIFT ?? "").trim().toLowerCase() === "on";
const RES = arg("results", join(process.cwd(), "scripts/brain-exam/results"));
type Prob = ExamProblemFr & { scene?: string; type?: string };
const probs = JSON.parse(readFileSync(arg("problems", join(process.cwd(), "scripts/brain-exam/problems.json")), "utf8")) as Prob[] | Record<string, Prob>;
const byId = new Map((Array.isArray(probs) ? probs : Object.values(probs)).map((p) => [p.id, p]));
let sceneOf = (id: string) => byId.get(id)?.type ?? "?";
try { const d = JSON.parse(readFileSync(join(process.cwd(), "..", "..", "exam-cache", "exam-dictionary.json"), "utf8")) as { problems: Record<string, { scene?: string }> }; sceneOf = (id) => d.problems[id]?.scene ?? byId.get(id)?.type ?? "?"; } catch { /* 種類で代える */ }
const rows: Array<{ label: string; id: string; rep: number; scene: string; match: WriterMatch; reason: string | null; facts?: unknown; factRoots?: Array<Pick<FactRootItem, "kind" | "side" | "root" | "why">>; shift?: { days: number; exact: boolean; match: WriterMatch } }> = [];
const frTurns: FactRootItem[][] = [];
const shiftSt = { n: 0, exact: 0, moved: 0, movedExact: 0, moves: new Map<string, number>() };
// 2026-11-30 作業員L（輪の表・統括役の頼み）: --recent-hours=N で、前の N 時間に書かれた結果の中から下書きの行がある組を全部読む（晩の仕事用・--labels と併せてもよい）
const recentH = Number(arg("recent-hours", "0")) || 0;
const recentLabels = recentH && existsSync(RES) ? readdirSync(RES).filter((f) => f.endsWith(".jsonl") && Date.now() - statSync(join(RES, f)).mtimeMs <= recentH * 3_600_000).filter((f) => readFileSync(join(RES, f), "utf8").includes('"draft":{')).map((f) => f.replace(/.jsonl$/, "")) : [];
const labels = [...new Set([...arg("labels").split(",").filter(Boolean), ...recentLabels])];
for (const label of labels) {
  const f = join(RES, `${label}.jsonl`);
  if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
  for (const l of readFileSync(f, "utf8").split("\n").filter(Boolean)) {
    let r: { id: string; rep: number; at?: string; shiftDays?: number; brain?: Record<string, unknown> | null; draft?: { text?: string | null } | null; draftSkippedNote?: string; path?: { code?: string } };
    try { r = JSON.parse(l); } catch { continue; }
    const p = byId.get(r.id);
    const staff = (p?.staffText ?? "").split(/\n―\n/).map((s) => s.replace(/^【AIX】/, "").trim()).filter(Boolean);
    const m = r.draftSkippedNote ? { match: "na" as const, reason: "draft_skipped", facts: null } : matchDraft(r.draft?.text ?? null, staff);
    const row: (typeof rows)[number] = { label, id: r.id, rep: r.rep, scene: sceneOf(r.id), match: m.match, reason: m.reason };
    if ((FR || SHIFT) && p && !r.draftSkippedNote && r.draft?.text) {
      const sd = examShiftDaysOf(p, r);
      const st = examStaffTextsOf(p, sd.days);
      const m2 = matchDraft(r.draft.text, st.texts, FR ? { roots: examFactRootsInputOf(p, r, sd.days, st) } : {});
      shiftSt.n++; if (sd.exact) shiftSt.exact++;
      if (m2.match !== m.match) { shiftSt.moved++; if (sd.exact) shiftSt.movedExact++; const k = `${m.match} → ${m2.match}`; shiftSt.moves.set(k, (shiftSt.moves.get(k) ?? 0) + 1); }
      row.shift = { days: sd.days, exact: sd.exact, match: m2.match };
      if (FR) { const fr = m2.factRoots ?? []; frTurns.push(fr); row.facts = m2.facts; row.factRoots = fr.map((x) => ({ kind: x.kind, side: x.side, root: x.root, why: x.why })); }
      if (SHIFT) { row.match = m2.match; row.reason = m2.reason; }
    }
    rows.push(row);
  }
}
const tb = writerMatchTable(rows);
console.log(`下書き × 竹内さんの実送信（見張りと同じ読み・${rows.length}回${SHIFT ? "・日のずらしをそろえた比べ" : ""}）`);
for (const t of tb) console.log(`  ${t.scene}: ${t.n}回・そのまま ${t.as_is}・意味が同じ ${t.same_meaning}・外れ ${t.miss}・比べられない ${t.na}`);
const tally = FR ? factRootTally(frTurns) : null;
if (FR || SHIFT) {
  console.log(`\n日のずらしをそろえると判定が変わる答案: ${shiftSt.moved}/${shiftSt.n}（日数が答案にある ${shiftSt.exact} のうち ${shiftSt.movedExact}・残りは時計の固定の式で見積もり）`);
  for (const [k, v] of [...shiftSt.moves].sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(3)}  ${k}`);
}
if (tally) { console.log(""); for (const line of factRootLinesOf(tally, { label: "試験（ずらしをそろえた比べ）" })) console.log(line); }
if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), shiftMode: SHIFT, rows, table: tb, ...(tally ? { factRoot: tally } : {}), ...(FR || SHIFT ? { shift: { ...shiftSt, moves: Object.fromEntries(shiftSt.moves) } } : {}) }, null, 1));
if (WRITE && tally) {
  (async () => {
    const now = Date.now();
    const h = new Date(now + 9 * 3_600_000).getUTCHours();
    if (h >= 9 && h < 22) { console.error(`9〜22時は --write をしない（今 ${h}時）`); process.exitCode = 2; return; }
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const day = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
    const q = factRootQdRows(tally, { day, scope: "exam", source: "scripts/audit-exam-writer-match.ts", extra: { labels, answers: shiftSt.n, shiftExact: shiftSt.exact, shiftMoved: shiftSt.moved } });
    // 2027-01-02 作業員W1（#2282）: scope exam は quality_daily_scope_chk の外で 01/01 の晩から断られていた。決まりの外の行は送らずに断りの文（終わりの番号 1）。
    //   形は案イ（統括役 01/02 の決め・DDL なし）: qdScopeIntoMetric で fact_root:exam:<名>@all（例 fact_root:exam:coverage）。#2221 の線も同じ名前
    const res = await upsertQdGroups(sb, [{ label: `試験・${day}`, rows: qdScopeIntoMetric(q) }]);
    if (!qdWriteOk(res)) process.exitCode = 1;
  })().catch((e) => { console.error(e); process.exitCode = 1; });
}
