// scripts/score-aix-aim-nudge-exam.ts — AIX の文の試験（exam-aix-text.ts --snap）の off/on の結果から、AIX_BRAIN_AIM_NUDGE の一言を採点する（読むだけ・LLM なし・DB なし）
// 2026-12-09 作業員L2（台帳 #796・87e7dba6・統括役の頼み）: 試験の正解の文は竹内さんの AIX の文だけで、直後の手打ちの誘いが入っていない＝添えた一言が「余分」に数えられる。
//   物差し: 添えた種類（on の文に AIM_NUDGE_LINE がある・off に無い）vs 竹内さんの誘い（q.snap.takeuchiInvite＝AIX の文の中＋直後30分の手打ち・exam-aix-text-snap --apply-route）。
//   悪化＝竹内さんが誘っていない（または別の種類）のに添えた番。効き＝竹内さんが誘った番で同じ一言を添えた番。試験の点（row.score）の off→on も並べる。
// 実行: npx tsx scripts/score-aix-aim-nudge-exam.ts --qfile=<問題の組の json> --off=<off の結果の json>[,…] --on=<on の結果の json>[,…]（回ごとにカンマで並べる・過半数で決める）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { AIM_NUDGE_LINE, type AimNudgeKind } from "../app/lib/aix-aim-nudge";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const dir = join(examCacheRoot(), "aix-text-exam");
const path = (f: string) => (/^[A-Za-z]:|^\//.test(f) ? f : join(dir, f));
type Row = { id: string; kind: string; text?: string | null; err?: string | null; score?: number | null };
const load = (fs: string) => fs.split(",").filter(Boolean).map((f) => (JSON.parse(readFileSync(path(f), "utf8")) as { rows: Row[] }).rows);
export function addedKindOf(text: string | null | undefined): AimNudgeKind | null {
  const s = text ?? "";
  return s.includes(AIM_NUDGE_LINE.apply) ? "apply" : s.includes(AIM_NUDGE_LINE.viewing) ? "viewing" : null;
}
const majority = <T>(xs: T[]): T | null => { const m = new Map<T, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); let best: T | null = null, n = 0; for (const [k, v] of m) if (v > n) { best = k; n = v; } return n * 2 > xs.length ? best : null; };

if (require.main === module) {
  const qs = (JSON.parse(readFileSync(path(arg("qfile", "questions.json")), "utf8")) as { questions: Array<{ id: string; kind: string; snap?: { takeuchiInvite?: { kind: AimNudgeKind | null } } }> }).questions;
  const offRuns = load(arg("off")), onRuns = load(arg("on"));
  let n = 0, truthInv = 0, same = 0, wrong = 0, kindWrong = 0, noTruth = 0, offHas = 0, flaky = 0; let dScore = 0, nScore = 0;
  const lines: string[] = [];
  for (const q of qs.filter((x) => x.kind === "second")) {
    const tr = q.snap?.takeuchiInvite; if (!tr) { noTruth++; continue; }
    const on = onRuns.map((r) => r.find((x) => x.id === q.id)).filter((x): x is Row => !!x && !x.err);
    const off = offRuns.map((r) => r.find((x) => x.id === q.id)).filter((x): x is Row => !!x && !x.err);
    if (!on.length || !off.length) continue;
    n++;
    if (off.some((r) => addedKindOf(r.text))) offHas++;
    const ks = on.map((r) => addedKindOf(r.text) ?? "none");
    const k = majority(ks); if (k == null) flaky++;
    // 生成の文がもともと同じ一言を持つ番（off にもある）は、スイッチが添えた物ではない＝数えない
    const offK = majority(off.map((r) => addedKindOf(r.text) ?? "none"));
    const added = k && k !== "none" && offK !== k ? (k as AimNudgeKind) : null;
    if (tr.kind) truthInv++;
    if (added && tr.kind === added) same++;
    else if (added && !tr.kind) { wrong++; lines.push(`  悪化 ${q.id} 添えた=${added} 竹内さん=なし`); }
    else if (added && tr.kind && tr.kind !== added) { kindWrong++; lines.push(`  向き違い ${q.id} 添えた=${added} 竹内さん=${tr.kind}`); }
    const so = off.map((r) => r.score ?? 0), sn = on.map((r) => r.score ?? 0);
    if (so.length && sn.length) { dScore += sn.reduce((a, b) => a + b, 0) / sn.length - so.reduce((a, b) => a + b, 0) / so.length; nScore++; }
  }
  console.log(`# AIX_BRAIN_AIM_NUDGE の試験の採点（2通目 ${n}問・off ${offRuns.length}回・on ${onRuns.length}回・竹内さんの誘いの写しが無い ${noTruth}）`);
  console.log(`効き: 竹内さんが誘った ${truthInv} のうち同じ一言を添えた ${same}`);
  console.log(`悪化: 竹内さんが誘っていないのに添えた ${wrong}・向き違い ${kindWrong}／回で揺れて決まらない ${flaky}／off なのに一言がある ${offHas}（0 でなければ試験の env を疑う）`);
  console.log(`試験の点（row.score）の on−off の平均: ${nScore ? (dScore / nScore).toFixed(3) : "—"}（正解の文に手打ちの誘いが無いので、添えると下がりうる＝参考）`);
  for (const l of lines) console.log(l);
}
