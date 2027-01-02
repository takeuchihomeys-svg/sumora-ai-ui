// app/lib/quality-daily-scope.ts — quality_daily の scope の決まり（CHECK quality_daily_scope_chk）をコードの1か所に置く（台帳 #2282・#2217 の子・LLM 0・DB 0）
//
// 2027-01-02 作業員W1（統括役の頼み・竹内さん 01/02 10時台「下がったのなら根本的な原因見つけて改善するようにちゃんとなっているのか／
//   外れているとわかることはかなり勉強になる部分なので、そのことちゃんと試験のブレインは理解している仕組となっているのか」）:
//   同じ型の3回目。12/15 から audit-material-priority-hit（scope all_staff・12/28 に統括役が直した）、01/01 の晩から audit-miss-layer と
//   audit-exam-writer-match（scope exam）が、表の決まり quality_daily_scope_chk（takeuchi・all・draft・employee だけ）に断られて1行も書けなかった
//   （night-out の出力「new row for relation "quality_daily" violates check constraint "quality_daily_scope_chk"」）。
//   audit-miss-layer は1回の upsert に本番の行も混ぜていたので、竹内さんの組の miss_layer:*・top_owned・foundation_gap:miss_layer も一緒に落ちた。
//   試験は偽の DB で通っていた（決まりは本物の DB にしか無い）。流れの点検も「落ち 4本以下＝緑」で拾わなかった。
//   根: scope の字の決まりがコードに無く、書く台本ごとに字を選んでいた（型も string のまま）。
//   → 決まりの写しをここに1つ置き、migrate-schema の CHECK と同じかを試験（__tests__/quality-daily-scope.test.ts）で止める。
//     書く前に決まりの外の行を分ける（qdScopeSplit）。書く所は組ごとに分けて upsert する（scripts/lib/quality-daily-write.ts）。
//   決まりを変える時（'exam' を足す等）は DDL（竹内さんの OK）と migrate-schema と QD_SCOPES を同じ変更で直す（試験が食い違いを止める）。

/** quality_daily の scope に書ける字（migrate-schema の CHECK quality_daily_scope_chk の写し・順も同じ） */
export const QD_SCOPES = ["takeuchi", "all", "draft", "employee"] as const;
export type QdScope = (typeof QD_SCOPES)[number];
export const QD_SCOPE_CHECK = "quality_daily_scope_chk";
/** scope の既定（DDL の DEFAULT 'all'＝scope を書かない行） */
export const QD_SCOPE_DEFAULT: QdScope = "all";

export const isQdScope = (s: unknown): s is QdScope => typeof s === "string" && (QD_SCOPES as readonly string[]).includes(s);

/** 書く前に分ける（純関数）: 決まりの内の行と外の行。scope が無い行（undefined・null）は DDL の既定 all になる＝内に数える */
export function qdScopeSplit<R extends { scope?: string | null }>(rows: readonly R[]): { ok: R[]; refused: R[]; refusedScopes: string[] } {
  const ok: R[] = [], refused: R[] = [];
  for (const r of rows) (r.scope == null || isQdScope(r.scope) ? ok : refused).push(r);
  return { ok, refused, refusedScopes: [...new Set(refused.map((r) => String(r.scope)))] };
}

/**
 * 案イ（コードだけ・DDL なし・統括役 01/02 の決め）の形: 決まりの外の scope を物差しの名前に入れ、scope は all で書く（純関数・audit-miss-layer と audit-exam-writer-match の試験の組）。
 *   miss_layer:coverage@exam → miss_layer:exam:coverage@all ／ fact_root:top@exam → fact_root:exam:top@all（「:」が無い名前は後ろに :<scope>）。
 *   同じ形の前例: 12/28 の mp:shadow_hit:staff（scope all）・exam:*・toolmap:station:exam:n。読む側（close-line の線・朝の1枚）の名前も同じ変更で直す。
 */
export function qdScopeIntoMetric<R extends { metric: string; scope?: string | null; detail?: Record<string, unknown> | null }>(rows: readonly R[]): R[] {
  return rows.map((r) => {
    if (r.scope == null || isQdScope(r.scope)) return r;
    const i = r.metric.indexOf(":");
    const metric = i < 0 ? `${r.metric}:${r.scope}` : `${r.metric.slice(0, i)}:${r.scope}${r.metric.slice(i)}`;
    return { ...r, metric, scope: QD_SCOPE_DEFAULT, detail: { ...(r.detail ?? {}), scope_in_metric: r.scope } };
  });
}

/** migrate-schema の本文から、最後に書かれた quality_daily_scope_chk の字の並びを読む（純関数・試験が QD_SCOPES と比べる。読めなければ null） */
export function qdScopesInDdl(src: string): string[] | null {
  const re = new RegExp(`${QD_SCOPE_CHECK}\\s+CHECK\\s*\\(\\s*scope\\s+IN\\s*\\(([^)]*)\\)`, "gi");
  let last: string | null = null;
  for (const m of src.matchAll(re)) last = m[1];
  if (last == null) return null;
  return last.split(",").map((s) => s.trim().replace(/^'|'$/g, "")).filter(Boolean);
}
