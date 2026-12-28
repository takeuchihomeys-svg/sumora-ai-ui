// scripts/audit-branch-wide.ts — #752: 分かれ道の番を 60日 と 6/1 以降（竹内さん 11/29「過去の竹内の LINE を見る」）で並べ、n が足りた分かれ道を gap-subdivide の案にする
//   （ファイルだけ読む・DB を読まない・LLM なし・2026-11-30 作業員A・統括役の決め）
//   元: audit-route-progress-takeuchi の json（竹内さん本人の番・申込以降とテストは外してある・番の時点の地図の位置・oursKind＝前の通の種類 v4）。
//   今夜: 晩の仕事の 60日の照らし（--days=60）と、6/1 以降の照らし（--days=<6/1からの日数> --max-conv=3000）の2つを並べる。古い番も竹内さんの一手なのでそのまま使う
// 実行: npx tsx scripts/audit-branch-wide.ts --from60=<json> --fromWide=<json> [--json=<file>] [--questions=<file>]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { subdivideGap, handoffDraftOf, type GapTurn } from "./lib/gap-subdivide";
import { BRANCH_STONES } from "../app/lib/route-next-stone";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
export type RpRow = { conv: string; at: string; writerSrc?: string | null; node: string | null; branch: string | null; act: string; rt?: string | null; sub1?: string | null; oursKind?: string; sentBefore?: Record<string, string> | null };

/** 照らしの1行 → 穴の番の実物（一手と軸の値） */
export function gapTurnOfRow(r: RpRow): GapTurn {
  const prev = Object.entries(r.sentBefore ?? {}).sort((a, b) => b[1].localeCompare(a[1]))[0]?.[0] ?? "なし";
  return { conv: r.conv.slice(0, 8), act: r.act, axes: { ours: r.oursKind ?? null, cust: r.rt ?? null, substate: r.sub1 ?? null, prevAix: prev } };
}
/** 分かれ道ごとの番（純関数） */
export function branchTurns(rows: readonly RpRow[]): Map<string, GapTurn[]> {
  const m = new Map<string, GapTurn[]>();
  for (const r of rows) if (r.branch) m.set(r.branch, [...(m.get(r.branch) ?? []), gapTurnOfRow(r)]);
  return m;
}

if (require.main === module) {
  // 2026-12-02 作業員A（統括役の決め・L の調べ: 文の癖で「竹内さん」と付いた番に従業員の番が混ざる。直近8日の11件は端末で全部従業員）: --device-only で行の writerSrc が device・group_speaker の番だけ（writerSrc の無い古い json は全部外れる＝route-progress を --device-only で作り直す）
  const deviceOnly = process.argv.includes("--device-only");
  const load = (f: string): RpRow[] => (f && existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as RpRow[]).filter((r) => !deviceOnly || ["device", "group_speaker"].includes(String(r.writerSrc ?? ""))) : []);
  const r60 = load(arg("from60")), rWide = load(arg("fromWide"));
  if (!r60.length && !rWide.length) { console.log("照らしの json が無い（--from60 と --fromWide）"); process.exit(0); }
  const b60 = branchTurns(r60), bWide = branchTurns(rWide);
  const now = new Date().toISOString(); const out: unknown[] = []; const qs: string[] = [];
  console.log(`#752 分かれ道の番: 60日 ${r60.length}番・6/1 以降 ${rWide.length}番（竹内さん本人・申込以降とテストは除く）`);
  for (const b of BRANCH_STONES) {
    const t60 = b60.get(b.branch) ?? [], tW = bWide.get(b.branch) ?? [];
    const g0 = { source: "scene_grid" as const, foundation: "route.path", scene: null, station: `分:${b.branch}`, cause: "unknown" as const, what: `分かれ道「${b.name}」の材料の細分化`, count: tW.length, convs: tW.map((t) => t.conv), examIds: [], firstSeen: now, lastSeen: now };
    const plan = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, tW.length ? tW : t60);
    console.log(`\n■ ${b.name}（分:${b.branch}）: 60日 ${t60.length}番・6/1 以降 ${tW.length}番`);
    console.log(handoffDraftOf(plan, "作業員A", { eff: [], guard: [] }).split("\n").slice(1).join("\n"));
    if (plan.needsOwner) qs.push(`## ${b.name}（分:${b.branch}・6/1 以降 ${tW.length}番）\n${plan.question}`);
    out.push({ branch: b.branch, name: b.name, n60: t60.length, nWide: tW.length, plan });
  }
  // 2026-12-28 統括役（#2005 (4)・毎晩の鎖に入れた）: 晩の置き場（night-a-<晩>）はこの台本が初めて書く＝無ければ作る
  const json = arg("json"); if (json) { mkdirSync(dirname(json), { recursive: true }); writeFileSync(json, JSON.stringify({ builtAt: now, branches: out })); console.log(`書いた: ${json}`); }
  const qf = arg("questions"); if (qf) { mkdirSync(dirname(qf), { recursive: true }); writeFileSync(qf, `# 竹内さんへの確認の下書き（#752・6/1 以降の番で・作業員A）\n\n${qs.join("\n\n") || "（決めが要る分かれ道は無い）"}\n`); console.log(`書いた: ${qf}`); }
}
