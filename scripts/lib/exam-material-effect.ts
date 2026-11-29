// scripts/lib/exam-material-effect.ts — 台帳 #683: 統括の材料の目録（brain.conductor_brief.extra.materials）から「スイッチ → 効く材料 → 効く問題」を自動で引く（純関数＋手元の結果の読み・LLM なし・DB なし）
//
// 2026-11-30 作業員A（統括役の頼み・L の #684 の表と重ねない）:
//   L の試験の辞書（exam-dictionary.inferSwitchMarks）は material_marks の印（印を付けた部品だけ）から スイッチ→印 を推定する。
//   印の無い部品・印が字数を持たない部品（材料の塊の中に1行を足すだけの物）は、印からは見えない。
//   ここは同じ考え（on の回にだけ出て、同じ問題の off＝main の回と違う）を、目録の材料ごとの字数（k・n）に当てる。
//   ・材料の違い: on の回の目録にあって off に無い材料・字数が違う材料
//   ・揺れ（毎回変わる材料＝時刻 timing 等）: 比べた行の noiseShare 以上で違う材料は、どのスイッチにも数えない
//   ・同時に on のスイッチが maxCo より多い回は分けられないので数えない（inferSwitchMarks と同じ）
//   結果は辞書の switches[sw].matEffect に足す（表は1本＝辞書のまま・新しい表を作らない）。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type MatMap = ReadonlyMap<string, number>;
/** 回した時刻で必ず変わる材料（今日の日付・曜日・時刻の1行）＝スイッチの効きに数えない */
export const TIME_MATERIALS: ReadonlySet<string> = new Set(["timing"]);
export type MatRow = { id: string; mats: MatMap };
export type MatRun = { label: string; switches: readonly string[]; rows: readonly MatRow[] };
export type MatEffect = { materials: Array<{ k: string; n: number }>; problems: string[] };

/** 結果の1行の目録（材料の名前 → 字数）。無ければ null */
export function matsOfRow(r: { brain?: { conductor_brief?: { extra?: { materials?: ReadonlyArray<{ k?: string; n?: number }> } } } | null } | null | undefined): Map<string, number> | null {
  const xs = r?.brain?.conductor_brief?.extra?.materials;
  if (!Array.isArray(xs) || !xs.length) return null;
  const m = new Map<string, number>();
  for (const x of xs) if (x?.k) m.set(x.k, Number(x.n) || 0);
  return m;
}

/** on と off の目録で違う材料（on にだけある・字数が違う） */
export function materialDiff(on: MatMap, off: MatMap): string[] {
  const out: string[] = [];
  for (const [k, n] of on) if (!off.has(k) || off.get(k) !== n) out.push(k);
  return out;
}

/** スイッチごとの 効く材料 と 効く問題（純関数） */
export function inferSwitchMaterialEffects(runs: readonly MatRun[], offOf: (id: string) => MatMap | undefined, o: { minN?: number; maxCo?: number; noiseShare?: number; crossShare?: number } = {}): { effects: Record<string, MatEffect>; noise: string[] } {
  const minN = o.minN ?? 2, maxCo = o.maxCo ?? 3, noiseShare = o.noiseShare ?? 0.5;
  // 揺れ: 比べられる行の全部で数える（スイッチを問わない）
  const diffCount = new Map<string, number>(); let compared = 0;
  const diffs: Array<{ run: MatRun; id: string; keys: string[] }> = [];
  for (const run of runs) for (const row of run.rows) {
    const off = offOf(row.id); if (!off) continue;
    const keys = materialDiff(row.mats, off); compared++;
    for (const k of keys) diffCount.set(k, (diffCount.get(k) ?? 0) + 1);
    diffs.push({ run, id: row.id, keys });
  }
  const noise = new Set([...diffCount].filter(([, n]) => compared > 0 && n / compared >= noiseShare).map(([k]) => k));
  const by = new Map<string, Map<string, Set<string>>>();
  for (const d of diffs) {
    if (!d.run.switches.length || d.run.switches.length > maxCo) continue;
    const keys = d.keys.filter((k) => !noise.has(k)); if (!keys.length) continue;
    for (const sw of d.run.switches) {
      const m = by.get(sw) ?? new Map<string, Set<string>>();
      for (const k of keys) { const ids = m.get(k) ?? new Set<string>(); ids.add(d.id); m.set(k, ids); }
      by.set(sw, m);
    }
  }
  // 2026-11-30 手元の 83回で見た: off（main）の回と on の回の日が違うと、時刻の材料（timing・事実の帳面の「いつ」）は多くのスイッチで違う＝スイッチの効きではない。
  //   スイッチの交差での揺れ: 効く材料に出たスイッチが crossShare 以上（3つ以上）の材料は揺れに足す。印（mark.*）は L の辞書の印の推定が受け持つので数えない（表を重ねない）
  const crossShare = o.crossShare ?? 0.3;
  const swCount = new Map<string, number>();
  for (const m of by.values()) for (const [k, ids] of m) if (ids.size >= minN) swCount.set(k, (swCount.get(k) ?? 0) + 1);
  for (const [k, n] of swCount) if (by.size >= 3 && n >= 3 && n / by.size >= crossShare) noise.add(k);
  for (const k of [...diffCount.keys()]) if (k.startsWith("mark.") || TIME_MATERIALS.has(k)) noise.add(k);
  const effects: Record<string, MatEffect> = {};
  for (const [sw, m0] of by) {
    const m = new Map([...m0].filter(([k]) => !noise.has(k)));
    const materials = [...m].filter(([, ids]) => ids.size >= minN).map(([k, ids]) => ({ k, n: ids.size })).sort((a, b) => b.n - a.n).slice(0, 5);
    if (!materials.length) continue;
    const problems = [...new Set(materials.flatMap((x) => [...m.get(x.k)!]))].sort();
    effects[sw] = { materials, problems };
  }
  return { effects, noise: [...noise].sort() };
}

/**
 * 手元の結果（scripts/brain-exam/results/*.jsonl・*.meta.json）から目録を読む。main-* は off（同じ問題の目録を新しい方で1つ）、それ以外は on の回。
 *   switchesOf: その回で試したスイッチ（辞書と同じ決め方を呼ぶ側から渡す）
 */
export function readMaterialRuns(dir: string, switchesOf: (label: string, meta: unknown) => readonly string[]): { runs: MatRun[]; off: Map<string, MatMap> } {
  const runs: MatRun[] = []; const off = new Map<string, MatMap>();
  if (!existsSync(dir)) return { runs, off };
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith(".jsonl") || f.includes(".base-merged")) continue;
    const label = f.replace(/\.jsonl$/, "");
    let txt = ""; try { txt = readFileSync(join(dir, f), "utf8"); } catch { continue; }
    const rows: MatRow[] = [];
    for (const l of txt.split("\n")) {
      if (!l.includes('"materials"')) continue;
      try { const r = JSON.parse(l) as { id?: string; error?: unknown }; if (!r.id || r.error) continue; const m = matsOfRow(r as never); if (m) rows.push({ id: r.id, mats: m }); } catch { /* 壊れた行は飛ばす */ }
    }
    if (!rows.length) continue;
    if (label.startsWith("main-")) { for (const r of rows) off.set(r.id, r.mats); continue; }
    const meta = (() => { try { return JSON.parse(readFileSync(join(dir, `${label}.meta.json`), "utf8")); } catch { return null; } })();
    runs.push({ label, switches: switchesOf(label, meta), rows });
  }
  return { runs, off };
}

/**
 * 2026-11-30 統括役の決め（1週間は記録だけ）: 目録からの推定（matEffect）と L の印の推定（marks・marked）が食い違うスイッチ。朝の1枚に出す（あれば）。
 *   no_mark … 材料は動くのに、手の印も推定の印も無い（届きの関所で「印なし」になる部品）
 *   apart   … 印の出た問題と材料の動いた問題が1つも重ならない（どちらかが別の部品を拾っている恐れ）
 */
export type MatMarkDisagree = { sw: string; kind: "no_mark" | "apart"; materials: string[]; matProblems: number; markedProblems: number };
export function matMarkDisagreements(switches: Readonly<Record<string, { marks?: ReadonlyArray<{ mark: string }>; marked?: readonly string[]; matEffect?: MatEffect }>>): MatMarkDisagree[] {
  const out: MatMarkDisagree[] = [];
  for (const [sw, s] of Object.entries(switches)) {
    const me = s.matEffect; if (!me?.problems.length) continue;
    const base = { sw, materials: me.materials.map((m) => m.k), matProblems: me.problems.length, markedProblems: s.marked?.length ?? 0 };
    if (!(s.marks ?? []).length) { out.push({ ...base, kind: "no_mark" }); continue; }
    const marked = new Set(s.marked ?? []);
    if (marked.size && !me.problems.some((id) => marked.has(id))) out.push({ ...base, kind: "apart" });
  }
  return out.sort((a, b) => a.sw.localeCompare(b.sw));
}
/** 朝の1枚の1行の理由（無ければ null） */
export function matMarkDisagreeWhy(ds: readonly MatMarkDisagree[], max = 3): string | null {
  if (!ds.length) return null;
  const s = ds.slice(0, max).map((d) => `${d.sw}（${d.kind === "no_mark" ? "印なしで材料が動く" : "印の問題と材料の問題が重ならない"}・${d.materials.slice(0, 2).join("/")}）`).join("／");
  return `${ds.length}件: ${s}${ds.length > max ? " ほか" : ""}（記録だけ・選びには使わない）`;
}
