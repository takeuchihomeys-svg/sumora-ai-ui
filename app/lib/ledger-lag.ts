// app/lib/ledger-lag.ts — 台帳だけ遅れ（コードや段は進んでいるのに、仕事の台帳 work_items の段だけ止まった行）の照らし（純関数・LLM なし・DB なし）
//
// 2026-12-12 作業員R3（統括役の頼み・R2 の棚卸し 12/12 で、コードや段は進んでいるのに台帳だけ止まった行が7件）:
//   台帳の switch_name（と next_step に出るスイッチ名）が、本番の段（rollout_overrides）で all／pct、またはコードの既定 on
//   （switch-stage の名簿の defaultStage=all・読み手の `!== "off"`）なのに、台帳の段が building／testing／built_off の行を「台帳だけ遅れ」として出す。
//   確かな物（本番の段 all かつコードの既定 on）は、段を on に進める案のコマンドを付ける（自動では書かない）。
//   本番の段に off が明示されている名前は遅れに数えない（止めてある）。
//   使う所: scripts/work-items.ts --done-check・毎朝の自己改善の1行（LEDGER_LAG_WATCH 既定 on・=off で止まる・記録だけ）。
import { stagedOnGlobal } from "./staged-global"; // 2026-12-16 W1（stage-coverage）

type Env = Record<string, string | undefined>;
export function ledgerLagWatchOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("LEDGER_LAG_WATCH", env, { kind: "all" }); // 2026-12-16 W1: 段で読む（既定 all＝今まで通り on・=off で止まる・stage-coverage）
}

/** 遅れを見る台帳の段 */
export const LAG_STAGES: ReadonlySet<string> = new Set(["building", "testing", "built_off"]);

/**
 * 読み手のソースから「既定 on」（=off でだけ止まる）のスイッチ名を拾う（純関数・近似）。
 *   形: `(env.NAME ?? "").trim().toLowerCase() !== "off"`・`String(env.NAME ?? "")… !== "off"`・`env.NAME ?? "on"`・`process.env.NAME` も同じ
 */
export function codeDefaultOnNamesFromSource(src: string): string[] {
  const out = new Set<string>();
  for (const m of src.matchAll(/(?:env|process\.env)\.([A-Z][A-Z0-9_]{3,})\s*\?\?\s*""\s*\)[^;\n]{0,60}?!==\s*"off"/g)) out.add(m[1]);
  for (const m of src.matchAll(/(?:env|process\.env)\.([A-Z][A-Z0-9_]{3,})\s*\?\?\s*"on"\s*\)/g)) out.add(m[1]);
  // `const v = env ? env.NAME : process.env.NAME; return (v ?? "")… !== "off"`（同じ関数の中・2行以内）
  for (const m of src.matchAll(/env\.([A-Z][A-Z0-9_]{3,})\s*:\s*[^\n]{0,120}\n[^\n]{0,80}\(v \?\? ""\)[^;\n]{0,40}!==\s*"off"/g)) out.add(m[1]);
  return [...out].sort();
}

/** 文の中のスイッチ名（知っている名前だけ・名前の一部に当たらないよう語の境で） */
export function switchNamesIn(text: string | null | undefined, known: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const m of String(text ?? "").matchAll(/(?<![A-Z0-9_])([A-Z][A-Z0-9_]{3,})(?![A-Z0-9_])/g)) if (known.has(m[1])) out.add(m[1]);
  return [...out];
}

export type LagItem = { id: number; title: string; stage: string; switch_name: string | null; next_step: string | null };
export type LagRow = { id: number; title: string; stage: string; switches: Array<{ name: string; prod: string | null; codeOn: boolean }>; sure: boolean; why: string; cmd: string | null };

/**
 * 台帳だけ遅れの行（純関数）。
 *   prod: 本番の段（switch_name → "all" / "pct:50" / "yuma" / "off"）・codeOn: コードの既定 on の名前
 *   1行の中の名前のうち、どれか1つでも「本番 all／pct または既定 on（本番で off の明示なし）」なら遅れ。確かな物は全部の名前が all かつ既定 on の時
 */
export function ledgerLagRows(items: ReadonlyArray<LagItem>, prod: ReadonlyMap<string, string>, codeOn: ReadonlySet<string>): LagRow[] {
  const known = new Set<string>([...prod.keys(), ...codeOn]);
  const out: LagRow[] = [];
  for (const it of items) {
    if (!LAG_STAGES.has(it.stage)) continue;
    const names = [...new Set([...(it.switch_name ? [it.switch_name.trim()] : []), ...switchNamesIn(it.next_step, known)])].filter(Boolean);
    if (!names.length) continue;
    const sw = names.map((name) => ({ name, prod: prod.get(name) ?? null, codeOn: codeOn.has(name) }));
    const live = sw.filter((s) => s.prod !== "off" && (s.prod === "all" || /^pct/.test(String(s.prod)) || s.codeOn));
    if (!live.length) continue;
    const sure = sw.every((s) => s.prod === "all" && s.codeOn);
    const why = live.map((s) => `${s.name}＝${s.prod ? `本番 ${s.prod}` : "本番の段なし"}${s.codeOn ? "・コードの既定 on" : ""}`).join("／");
    const cmd = sure ? `npx tsx --env-file=.env.local scripts/work-items.ts --stage=${it.id} on --note="台帳だけ遅れ: ${sw.map((s) => s.name).join("・")} は本番 all かつコードの既定 on（ledger-lag）"` : null;
    out.push({ id: it.id, title: it.title, stage: it.stage, switches: sw, sure, why, cmd });
  }
  return out.sort((a, b) => Number(b.sure) - Number(a.sure) || a.id - b.id);
}

/** 毎朝の1行 */
export function ledgerLagLine(rows: ReadonlyArray<LagRow>): string {
  const sure = rows.filter((r) => r.sure);
  return `- 台帳だけ遅れ ${rows.length}件（うち確かな物 ${sure.length}＝本番 all かつ既定 on）${rows.length ? `: ${rows.slice(0, 5).map((r) => `#${r.id}[${r.stage}]`).join("・")}` : ""}${rows.length ? "（scripts/work-items.ts --done-check で案のコマンド）" : ""}`;
}

/** 本番の段の行 → 名前ごとの段（"pct:50" の形） */
export function prodStageMap(rows: ReadonlyArray<{ switch_name: string; stage: string }>): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) {
    const s = String(r.stage ?? "").trim().toLowerCase();
    m.set(String(r.switch_name), /^pct/.test(s) || /^\d+%?$/.test(s) ? `pct:${s.replace(/\D/g, "")}` : s);
  }
  return m;
}
