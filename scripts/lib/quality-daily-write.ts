// scripts/lib/quality-daily-write.ts — quality_daily へ組ごとに分けて書く（台帳 #2282・#2217 の子・LLM 0）
//
// 2027-01-02 作業員W1（統括役の頼み「本番の行と試験の行は別の upsert にして、片方が落ちてももう片方は残る形」）:
//   1回の upsert は1行でも断られると丸ごと落ちる（01/01 の晩の audit-miss-layer＝試験の行の scope exam で竹内さんの組の行も0行）。
//   → 組（本番・試験 等）ごとに upsert し、決まり（app/lib/quality-daily-scope の QD_SCOPES）の外の行は送らずに断りの文を出す。
//   断りの文には QD_SCOPE_REFUSED_MARK を入れる（流れの点検 night_zero_cost_jobs が「表の決まりに断られた書き込み」として赤にする・improve-flow-bottlenecks）。
//   呼ぶ側は qdWriteOk が false なら終わりの番号を 1 にする（断りを黙らせない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { qdScopeSplit, QD_SCOPE_CHECK, QD_SCOPES } from "../../app/lib/quality-daily-scope";

export type QdWriteRowLike = { day: string; metric: string; scope?: string | null };
export type QdWriteGroup<R extends QdWriteRowLike = QdWriteRowLike> = { label: string; rows: readonly R[] };
export type QdWritePlan<R extends QdWriteRowLike = QdWriteRowLike> = { label: string; send: R[]; refused: R[]; refusedScopes: string[] };
export type QdWriteResult = { label: string; sent: number; refused: number; error: string | null };

/** 断りの文の目印（流れの点検がこの字で拾う） */
export const QD_SCOPE_REFUSED_MARK = "quality_daily の scope の決まりの外";

/** 組ごとの送る行と断る行（純関数） */
export function qdWritePlanOf<R extends QdWriteRowLike>(groups: ReadonlyArray<QdWriteGroup<R>>): Array<QdWritePlan<R>> {
  return groups.map((g) => { const s = qdScopeSplit(g.rows); return { label: g.label, send: s.ok, refused: s.refused, refusedScopes: s.refusedScopes }; });
}
/** 断りの1行（純関数・値は入れない＝物差しの名前の数と scope の字だけ） */
export function qdRefusedLineOf(p: Pick<QdWritePlan, "label" | "refused" | "refusedScopes">): string {
  return `quality_daily（${p.label}）: ${p.refused.length}行を書かない（${QD_SCOPE_REFUSED_MARK}: scope ${p.refusedScopes.join("・")}・${QD_SCOPE_CHECK} は ${QD_SCOPES.join("・")} だけ）`;
}
/** 全部の組が書けたか（純関数）: 断った行が無く、DB の誤りも無い */
export const qdWriteOk = (rs: readonly QdWriteResult[]): boolean => rs.every((r) => r.refused === 0 && r.error == null);

/** 組ごとに upsert する（onConflict は day,metric,scope）。1つの組が落ちても次の組は書く */
export async function upsertQdGroups<R extends QdWriteRowLike>(
  sb: SupabaseClient, groups: ReadonlyArray<QdWriteGroup<R>>,
  o: { log?: (s: string) => void; err?: (s: string) => void } = {},
): Promise<QdWriteResult[]> {
  const log = o.log ?? ((s: string) => console.log(s)), err = o.err ?? ((s: string) => console.error(s));
  const out: QdWriteResult[] = [];
  for (const p of qdWritePlanOf(groups)) {
    if (p.refused.length) err(qdRefusedLineOf(p));
    let error: string | null = null;
    if (p.send.length) {
      const { error: e } = await sb.from("quality_daily").upsert(p.send as never, { onConflict: "day,metric,scope" });
      if (e) { error = e.message; err(`quality_daily（${p.label}）: ${e.message}`); }
      else log(`quality_daily（${p.label}）: ${p.send.length}行`);
    }
    out.push({ label: p.label, sent: error ? 0 : p.send.length, refused: p.refused.length, error });
  }
  return out;
}
