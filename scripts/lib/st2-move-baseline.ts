// scripts/lib/st2-move-baseline.ts — 第2の竹内の「一手」の0円の物差し（竹内さん本人の番＝金で、LLM なしの2つの当て方の当たりを場面ごとに測る・純関数・DB なし）
//
// 2026-12-24 夜 作業員W1（台帳 #1639・竹内さんの決め be7569b1・統括役 12/24 20時「金＝竹内さんの実際の番・銀＝第2の竹内の予想。銀は、取っておいた金の番で当たりを測り、
//   場面ごとに線を超えた所だけ試験と見張りに使う」）:
//   第2の竹内の予想（LLM）を回す前に、LLM なしの当て方2つの当たりを同じ金の番で測る。予想がこれを超えない場面では銀を使わない。
//     ① 場面の多い道: その番より前の日の竹内さんの番のうち、同じ場面で一番多い道の符号
//     ② 近い番の道: その番より前の日の竹内さんの番のうち、同じ場面（同じ TPO があれば先）でいちばん新しい番の最初の符号
//   先を見ない: 手本はその番の JST の日より前の日の番だけ・同じ会話の番は手本から外す（#1636 の日付で分けた当て直しと同じ考え）
//   道の符号と正解は本物の外れの表と同じ線（scripts/lib/realmiss-table.ts の staffCodesOf＝試験の spec の accept・返信／2段:<種類>／AIX:<種類>）。
//   当たり: 道（返信か AIX か）と符号（予想の符号が正解の組に入るか＝judgePath の accept と同じ考え）の2段
// テスト: npx tsx scripts/lib/__tests__/st2-move-baseline.test.ts（合成の値だけ）

export type GoldTurn = {
  /** 会話の頭8字＋番の時刻（画面・ファイルに出すのはこれだけ） */
  key: string; conv: string; at: string;
  scene: string; tpo: string | null;
  route: "reply" | "aix";
  /** 正解の符号の組（staffCodesOf・先頭が主の符号） */
  codes: string[];
};
export type MovePred = { route: "reply" | "aix"; code: string } | null;
export const routeOfCode = (code: string): "reply" | "aix" => (code.startsWith("AIX") ? "aix" : "reply");
const jstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

/** 手本にできる番（その番の JST の日より前の日・同じ会話でない） */
export function priorOf(all: ReadonlyArray<GoldTurn>, t: GoldTurn): GoldTurn[] {
  const d = jstDay(t.at);
  return all.filter((x) => jstDay(x.at) < d && x.conv !== t.conv);
}
/** ① 場面の多い道（同じ数なら新しい番の符号を先に） */
export function sceneMajority(prior: ReadonlyArray<GoldTurn>, scene: string): MovePred {
  const same = prior.filter((x) => x.scene === scene);
  if (!same.length) return null;
  const tally = new Map<string, { n: number; last: string }>();
  for (const x of same) for (const c of new Set(x.codes)) { const v = tally.get(c) ?? { n: 0, last: "" }; v.n++; if (x.at > v.last) v.last = x.at; tally.set(c, v); }
  const [code] = [...tally].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last) || a[0].localeCompare(b[0]))[0];
  return { route: routeOfCode(code), code };
}
/** ② 近い番の道（同じ場面・同じ TPO のいちばん新しい番 → 無ければ同じ場面のいちばん新しい番） */
export function nearestOwn(prior: ReadonlyArray<GoldTurn>, t: GoldTurn): MovePred {
  const latest = (xs: GoldTurn[]) => [...xs].sort((a, b) => b.at.localeCompare(a.at))[0];
  const same = prior.filter((x) => x.scene === t.scene);
  const pick = (t.tpo ? latest(same.filter((x) => x.tpo === t.tpo)) : undefined) ?? latest(same);
  if (!pick || !pick.codes.length) return null;
  return { route: pick.route, code: pick.codes[0] };
}

export type Hits = { n: number; route: number; code: number };
export type SceneEval = {
  scene: string;
  /** 金の番（数えた番） */ n: number;
  /** 手本がある番（予想が出せた番） */ covered: number;
  majority: Hits; nearest: Hits;
  /** 金の主の符号の数（多い順・上位5） */ codes: Array<[string, number]>;
};
const hitOf = (h: Hits, p: MovePred, t: GoldTurn) => { if (!p) return; h.n++; if (p.route === t.route) h.route++; if (t.codes.includes(p.code)) h.code++; };

/** 場面ごとの当たり（場面の名前の順・全体は scene="全体"） */
export function evalBaselines(turns: ReadonlyArray<GoldTurn>): { perScene: SceneEval[]; all: SceneEval } {
  const sorted = [...turns].sort((a, b) => a.at.localeCompare(b.at));
  const by = new Map<string, SceneEval>();
  const mk = (scene: string): SceneEval => ({ scene, n: 0, covered: 0, majority: { n: 0, route: 0, code: 0 }, nearest: { n: 0, route: 0, code: 0 }, codes: [] });
  const all = mk("全体");
  const codeTally = new Map<string, Map<string, number>>();
  for (const t of sorted) {
    const s = by.get(t.scene) ?? mk(t.scene); by.set(t.scene, s);
    const prior = priorOf(sorted, t);
    const ma = sceneMajority(prior, t.scene), ne = nearestOwn(prior, t);
    for (const e of [s, all]) { e.n++; if (ma || ne) e.covered++; hitOf(e.majority, ma, t); hitOf(e.nearest, ne, t); }
    const ct = codeTally.get(t.scene) ?? new Map<string, number>(); codeTally.set(t.scene, ct);
    if (t.codes[0]) ct.set(t.codes[0], (ct.get(t.codes[0]) ?? 0) + 1);
  }
  for (const [scene, ct] of codeTally) by.get(scene)!.codes = [...ct].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { perScene: [...by.values()].sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene)), all };
}

/** 率と幅（下の端＝率−2SE・n が0なら null） */
export function rateBand(hit: number, n: number): { rate: number | null; se: number | null; low: number | null } {
  if (!n) return { rate: null, se: null, low: null };
  const p = hit / n, se = Math.sqrt((p * (1 - p)) / n);
  const r1 = (x: number) => Math.round(x * 1000) / 10;
  return { rate: r1(p), se: r1(se), low: r1(Math.max(0, p - 2 * se)) };
}
/** 線の案（統括役に数を出してから決める・今は案）: 番が10以上・下の端が 道80%・符号70% 以上 */
export const ST2_LINE_DRAFT = { minN: 10, routeLow: 80, codeLow: 70 } as const;
export function overLine(h: Hits, line = ST2_LINE_DRAFT): { route: boolean; code: boolean } {
  if (h.n < line.minN) return { route: false, code: false };
  return { route: (rateBand(h.route, h.n).low ?? 0) >= line.routeLow, code: (rateBand(h.code, h.n).low ?? 0) >= line.codeLow };
}

/** 1場面の1行（数と符号だけ） */
export function sceneLine(e: SceneEval): string {
  const f = (h: Hits) => { const r = rateBand(h.route, h.n), c = rateBand(h.code, h.n); return `道 ${r.rate ?? "—"}%（下 ${r.low ?? "—"}）・符号 ${c.rate ?? "—"}%（下 ${c.low ?? "—"}）／${h.n}番`; };
  const ol = overLine(e.majority), on = overLine(e.nearest);
  return `- ${e.scene}: 金 ${e.n}番（手本あり ${e.covered}）｜場面の多い道 ${f(e.majority)}${ol.route || ol.code ? `【線を超えた: ${[ol.route ? "道" : "", ol.code ? "符号" : ""].filter(Boolean).join("・")}】` : ""}｜近い番の道 ${f(e.nearest)}${on.route || on.code ? `【線を超えた: ${[on.route ? "道" : "", on.code ? "符号" : ""].filter(Boolean).join("・")}】` : ""}｜主の符号 ${e.codes.map(([c, n]) => `${c} ${n}`).join("・") || "—"}`;
}
