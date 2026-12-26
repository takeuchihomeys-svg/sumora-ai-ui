// scripts/lib/quality-daily-scope.ts — quality_daily の scope に書ける値（DB の CHECK quality_daily_scope_chk と同じ・純関数・DB/LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1832 ①・統括役 12/26 22:40「近い番の意見の届き（brain:near_opinion_reach）が 22:28 に終わりの番号 1 で落ちている」）:
//   ① 形: 分かれ道（書く行の scope が CHECK の4つの中か → 書く ／ 外か → 書く前に止める）。
//   ② 前提: DB は scope を takeuchi・all・draft・employee の4つだけ通す（app/api/migrate-schema/route.ts の quality_daily_scope_chk）。
//      1行でも外れると upsert の全部の行が弾かれる（同じ回の all の行も書かれない）。同じ型の落ち方は 11/26〜11/28 にもあった（scripts/audit-on-after.ts の注）。
//      組や段の名は scope でなく metric の名に入れる（例 brain:near_opinion_reach:NEAR_OPINION_WAIT:on・scope all）。
//   ③ 入れ物: この4つの名簿と、書く前の照らし（外れた行と、同じ day・metric・scope の重なりを返す）。名簿と CHECK の文がずれたら試験が止める。
//   ④ 言い直し: 「DB が受け取らない scope と、1回の upsert で同じ鍵が2度ある行を、書く前に見つけて止める」。
// テスト: scripts/lib/__tests__/quality-daily-scope.test.ts

/** quality_daily_scope_chk が通す scope（migrate-schema の CHECK と同じ並び） */
export const QUALITY_DAILY_SCOPES = ["takeuchi", "all", "draft", "employee"] as const;
export type QualityDailyScope = (typeof QUALITY_DAILY_SCOPES)[number];

export function isQualityDailyScope(s: unknown): s is QualityDailyScope {
  return typeof s === "string" && (QUALITY_DAILY_SCOPES as readonly string[]).includes(s);
}

/** 書く前の照らし: badScope＝CHECK の外の scope の行・dupKeys＝1回の upsert で同じ (day, metric, scope) が2度以上ある鍵（ON CONFLICT が同じ行を2度触って落ちる） */
export function qualityDailyRowProblems(rows: ReadonlyArray<{ day?: unknown; metric?: unknown; scope?: unknown }>): { badScope: string[]; dupKeys: string[] } {
  const badScope: string[] = [];
  const seen = new Set<string>(), dup = new Set<string>();
  for (const r of rows) {
    if (!isQualityDailyScope(r?.scope)) badScope.push(`${String(r?.metric ?? "")}|${String(r?.scope ?? "")}`);
    const k = `${String(r?.day ?? "")}|${String(r?.metric ?? "")}|${String(r?.scope ?? "")}`;
    if (seen.has(k)) dup.add(k);
    seen.add(k);
  }
  return { badScope, dupKeys: [...dup] };
}
