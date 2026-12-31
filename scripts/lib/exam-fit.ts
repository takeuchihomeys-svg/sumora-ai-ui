// scripts/lib/exam-fit.ts — 当てはめの試験（台帳 #1721・まず表示だけ・純関数・LLM 0・DB 0・本文なし）
//
// 2026-12-25 作業員W2（統括役 12/25 8時「当てはめの試験: 問題ごとに (a)絞った候補に竹内さんの手が入るか (b)重点・優先順位が同じか (c)予測した先が実際と合うか
//   (d)AIX のボタンとピッカーが同じか（意味ごと）(e)なぜ（基準）が同じか を数える（まず表示だけ）」・#1708 の作戦の欄の上に作る）:
//   材料は試験の答案（results/<label>.jsonl の brain＝planOf の欄・判断書 conductor_decision は exam-plan-keys に足した）と spec.json の作戦の欄（nextMoves[0]＝その番の竹内さんの一手）。
//   (a) 判断書の候補 2〜4（順位つき・aix:<鍵>／reply）に竹内さんの一手（reply:* は reply・aix:unknown は数えない）が何番目までに入るか・選んだ手が同じか
//   (d) ボタン＝試験の採点の道（row.path.ok・accept の意味の組 AIX:物件 等で採点済み）・ピッカー＝accept に AIX:property_check_result/<形> がある問題で check_pattern が同じか
//   (c) 予測は判断書の pred が (b) 過去の事例の表ができるまで null＝「—」・(b) 重点と優先・(e) 基準は問題に正解の欄が無い＝「測れない」（0 と言わない）
//   合否・採点・問題の hash は変えない（表示だけ）。作戦の欄の無い問題・判断書の無い答案（古い版）は分けて数える
export type FitSpec = { id: string; accept?: readonly unknown[] | null; nextMoves?: readonly unknown[] | null; writer?: unknown };
export type FitRow = { id: string; error?: unknown; brain: Record<string, unknown> | null; path?: { ok?: boolean } | null };
export type FitCount = {
  /** 数えた回（失敗の回を除く） */ rows: number;
  /** 判断書のある回 */ withDecision: number;
  /** 判断書があり、作戦の欄に竹内さんの一手がある回 */ gold: number;
  /** 候補の 1〜4 番目までに竹内さんの一手が入った回（gold が分母） */ hit: [number, number, number, number];
  /** 選んだ手（判断書の pick）が竹内さんの一手と同じ回 */ pickHit: number;
  /** ボタン＝採点の道が合った回（判断書のある回が分母） */ button: { ok: number; n: number };
  /** ピッカー（accept に形がある問題の回） */ picker: { ok: number; n: number };
  /** 作戦の欄の無い問題の回（判断書はある・測れない） */ noGold: number;
  /** 竹内さんの一手の粗い形ごとの回と候補に入った回（4番目まで） */ byGold: Record<string, { n: number; hit4: number }>;
};

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

/** 竹内さんの一手（全部の記録の act）を判断書の手の形に（reply:* → reply・aix:<鍵> → aix:<鍵>・aix:unknown と読めない物は null） */
export function fitMoveOf(m: unknown): string | null {
  if (typeof m !== "string" || !m) return null;
  if (m === "reply" || m.startsWith("reply:")) return "reply";
  if (!m.startsWith("aix:")) return null;
  const k = m.slice(4).split("/")[0].trim();
  return k && k !== "unknown" && /^[a-z0-9_]{2,60}$/.test(k) ? `aix:${k}` : null;
}
/** accept のピッカー（AIX:property_check_result/<形> の <形>） */
export function pickersOf(accept: readonly unknown[] | null | undefined): string[] {
  return (accept ?? []).map(String).map((a) => /^AIX:property_check_result\/([a-z0-9_]+)$/.exec(a)?.[1] ?? null).filter((x): x is string => !!x);
}

/** 当てはめの数え（純関数） */
export function examFitCount(rows: readonly FitRow[], specById: ReadonlyMap<string, FitSpec>): FitCount {
  const c: FitCount = { rows: 0, withDecision: 0, gold: 0, hit: [0, 0, 0, 0], pickHit: 0, button: { ok: 0, n: 0 }, picker: { ok: 0, n: 0 }, noGold: 0, byGold: {} };
  for (const r of rows) {
    if (r.error || !r.brain) continue;
    c.rows++;
    const cd = obj(r.brain.conductor_decision);
    if (!cd) continue;
    c.withDecision++;
    if (typeof r.path?.ok === "boolean") { c.button.n++; if (r.path.ok) c.button.ok++; }
    const sp = specById.get(r.id);
    const pk = pickersOf(sp?.accept);
    if (pk.length && String(r.brain.action ?? "") === "property_check_result") { c.picker.n++; if (pk.includes(String(r.brain.check_pattern ?? ""))) c.picker.ok++; }
    const gold = fitMoveOf(sp?.nextMoves?.[0]);
    if (!gold) { c.noGold++; continue; }
    c.gold++;
    const cands = (Array.isArray(cd.cands) ? cd.cands : []).map((x) => obj(x)?.m).filter((m): m is string => typeof m === "string");
    const at = cands.indexOf(gold);
    for (let k = 0; k < 4; k++) if (at >= 0 && at <= k) c.hit[k]++;
    if (obj(cd.pick)?.m === gold) c.pickHit++;
    const g = (c.byGold[gold.startsWith("aix:") ? gold : "reply"] ??= { n: 0, hit4: 0 });
    g.n++; if (at >= 0) g.hit4++;
  }
  return c;
}

/** 試験のまとめの1行（表示だけ） */
export function examFitLine(c: FitCount): string {
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");
  if (!c.withDecision) return `当てはめ（表示だけ・#1721）: 判断書のある回 0/${c.rows}（判断書 (a) の入った版の答案から数える）`;
  const top = Object.entries(c.byGold).sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([k, v]) => `${k.replace(/^aix:/, "")} ${v.hit4}/${v.n}`).join("・");
  return `当てはめ（表示だけ・#1721・判断書のある回 ${c.withDecision}/${c.rows}）: (a) 竹内さんの手が候補に 1つ目 ${pct(c.hit[0], c.gold)}・2つ目まで ${pct(c.hit[1], c.gold)}・4つ目まで ${pct(c.hit[3], c.gold)}`
    + `（作戦の欄のある回 ${c.gold}・選んだ手が同じ ${pct(c.pickHit, c.gold)}${top ? `・手ごと ${top}` : ""}）`
    + `｜(d) ボタン（道）${pct(c.button.ok, c.button.n)}・ピッカー ${c.picker.n ? `${c.picker.ok}/${c.picker.n}` : "—"}`
    + `｜(c) 予測 —（過去の事例の表ができるまで）｜(b) 重点と優先・(e) 基準は正解の欄なし＝測れない${c.noGold ? `｜作戦の欄の無い回 ${c.noGold}` : ""}`;
}
