// 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「案B でよい」）: 夜の入口の1回の、弱い所の鍵ごとの数（weaknesses.byKey）の試験
// 実行: npx tsx app/lib/__tests__/brain-weakness-night-counts.test.ts（全 PASS で exit 0）
//   縛る物: ①寄せ方が表に足すのと同じ（nThisRun と同じ数）②テストの会話の印は数えない（通算の道は今までどおり）③弱い所に寄せない型は入れない
//   ④鍵と数だけ（会話 id・文が出ない）⑤夜の入口（collectBrainUnknowns）の結果に付く・表に書けなかった晩も付く・止めると付かない
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aggregateWeaknessHits, weaknessHitsFromUnknownAggs, weaknessNightCountsOf, isWeaknessKey } from "../brain-weaknesses";
import { aggregateUnknowns, type UnknownHit } from "../brain-unknowns";
import { collectBrainUnknowns } from "../brain-unknowns-server";
import { isTestConversation, YUMA_CONVERSATION_ID } from "../test-conversations";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };

const C1 = "00000000-0000-4000-8000-000000000001", C2 = "00000000-0000-4000-8000-000000000002";
const hit = (kind: UnknownHit["kind"], key: string, cid?: string, label = key): UnknownHit => ({ kind, key, label, ref: cid ? { conversation_id: cid, at: "2027-01-01T01:00:00.000Z" } : {} });
const hits: UnknownHit[] = [
  hit("company_rule_missing", "FABRICATED_POLICY", C1),
  hit("company_rule_missing", "FABRICATED_AMOUNT", C2),   // 別の型の鍵でも弱い所は同じ1行に寄る
  hit("staff_only_fact", "vacancy", C1),
  hit("low_confidence_reason", "fc_warn", C2),
  hit("low_confidence_reason", "fc_warn", C1),
  hit("low_confidence_reason", "tone_low", C1),            // 同じ型の別の鍵は別の弱い所
  hit("watch_break", "staff_todo:stale_pending"),          // 例の無いつなぎの切れ（会話 id なし）も数える
  hit("knowledge_gap", "kg:a", C1), hit("knowledge_gap", "kg:b", C2), hit("knowledge_gap", "kg:c", C2),
  hit("material_missing", "mx:property_record", C1),
  hit("exam_miss_type", "判定の誤り", C1),                  // 試験の型は弱い所に寄せない
];
const nThisRunOf = (hs: ReadonlyArray<UnknownHit>) => Object.fromEntries(aggregateWeaknessHits(weaknessHitsFromUnknownAggs(aggregateUnknowns(hs))).map((a) => [a.key, a.n ?? 1]));

// ① 表に足すのと同じ寄せ方・同じ数（テストの会話の無い時は nThisRun と1つも違わない）
{
  const r = weaknessNightCountsOf(hits, () => false);
  eq(r.byKey, nThisRunOf(hits), "寄せ方と数が表に足す道（nThisRun）と同じ");
  ok(r.testDropped === 0, "テストの会話が無ければ外すのは 0");
  ok(r.byKey["unknown:company-rules-missing"] === 2, "2つの鍵が同じ弱い所に寄って 2");
  ok(r.byKey["unknown:knowledge-gap"] === 3, "3つの鍵が同じ弱い所に寄って 3");
  ok(r.byKey["unknown:low-confidence:fc_warn"] === 2 && r.byKey["unknown:staff-only-in-draft"] === 1 && r.byKey["watch-break:staff_todo"] === 1, "型ごとの鍵の数");
  ok(r.byKey["unknown:material-missing:wiring:unread"] === 1, "読めなかった材料（mx:）は wiring:unread");
  ok(r.byKey["unknown:low-confidence:tone_low"] === 1, "同じ型の別の鍵は別の弱い所に 1");
  ok(Object.values(r.byKey).reduce((s, x) => s + x, 0) === hits.length - 1, "試験の型の1つだけが入らない（合計＝印の数 − 1）");
  ok(Object.keys(r.byKey).every(isWeaknessKey), "鍵は全部 弱い所の鍵の形");
  ok(!Object.keys(r.byKey).some((k) => k.startsWith("exam")), "試験の型（exam_miss_type）は寄せない");
}
// ② テストの会話の印は数えない（通算の道＝nThisRun には入ったまま）
{
  const withTest = [...hits, hit("knowledge_gap", "kg:a", YUMA_CONVERSATION_ID), hit("staff_only_fact", "vacancy", YUMA_CONVERSATION_ID)];
  ok(isTestConversation(YUMA_CONVERSATION_ID), "YUMA はテストの会話");
  const r = weaknessNightCountsOf(withTest, isTestConversation);
  ok(r.testDropped === 2, "テストの会話の印 2つを外した数");
  eq(r.byKey, nThisRunOf(hits), "外した後は本番の印だけの数と同じ");
  const all = nThisRunOf(withTest);
  ok(all["unknown:knowledge-gap"] === 4 && r.byKey["unknown:knowledge-gap"] === 3, "通算の道は 4・夜の数は 3");
  ok(weaknessNightCountsOf(withTest, () => false).byKey["unknown:staff-only-in-draft"] === 2, "判定を渡さなければ外さない（判定は呼ぶ側が決める）");
  const onlyTest = weaknessNightCountsOf([hit("knowledge_gap", "kg:a", YUMA_CONVERSATION_ID)], isTestConversation);
  ok(Object.keys(onlyTest.byKey).length === 0 && onlyTest.testDropped === 1, "テストの会話だけの晩は空の数");
}
// ③ 空・寄せない型だけ
{
  eq(weaknessNightCountsOf([], () => false), { byKey: {}, testDropped: 0 }, "印が無ければ空");
  eq(weaknessNightCountsOf([hit("exam_miss_type", "x", C1)], () => false).byKey, {}, "寄せない型だけなら空");
}
// ④ 鍵と数だけ（会話 id・ラベルの文が出ない）
{
  const s = JSON.stringify(weaknessNightCountsOf([...hits, hit("knowledge_gap", "kg:z", C1, "お客様の名前のような文")], () => false));
  ok(!s.includes(C1) && !s.includes(C2), "会話 id を出さない");
  ok(!s.includes("お客様の名前のような文"), "ラベルの文を出さない");
}

// ⑤ 夜の入口（collectBrainUnknowns）の結果に付く（偽の DB・表はどれも空から）
type Res = { data: unknown; error: { message: string } | null };
function fakeSb(opts: { weaknessWriteError?: boolean } = {}) {
  const writes: Record<string, unknown[]> = {};
  const from = (table: string) => {
    let upserted: unknown[] | null = null;
    const b: Record<string, unknown> = {};
    const chain = () => b;
    for (const m of ["select", "gte", "lt", "order", "range", "in", "eq", "not", "is", "limit"]) b[m] = chain;
    b.upsert = (rows: unknown[]) => { upserted = rows; writes[table] = rows; return b; };
    b.then = (resolve: (r: Res) => unknown) => {
      if (upserted) {
        if (table === "brain_weaknesses" && opts.weaknessWriteError) return Promise.resolve({ data: null, error: { message: "書けない（試験）" } }).then(resolve);
        return Promise.resolve({ data: (upserted as Array<Record<string, unknown>>).map((r, i) => ({ id: i + 1, ...r })), error: null }).then(resolve);
      }
      return Promise.resolve({ data: [], error: null }).then(resolve);
    };
    return b;
  };
  return { sb: { from } as unknown as SupabaseClient, writes };
}
async function main() {
  const extra = [...hits, hit("knowledge_gap", "kg:a", YUMA_CONVERSATION_ID)];
  const a = fakeSb();
  const u = await collectBrainUnknowns(a.sb, "2026-12-31T12:05:00.000Z", "2027-01-01T12:05:00.000Z", extra);
  const w = u.weaknesses as Record<string, unknown>;
  eq(w.byKey, nThisRunOf(hits), "結果の weaknesses.byKey は本番の印だけの数（既定 on）");
  ok(w.testDropped === 1, "結果にテストの会話で外した数");
  ok(typeof w.rows === "number" && typeof w.hits === "number", "今までの rows・hits はそのまま");
  ok(((a.writes.brain_weaknesses ?? []) as Array<{ key: string; occurrences: number }>).find((r) => r.key === "unknown:knowledge-gap")?.occurrences === 4, "表の通算にはテストの会話の分も今までどおり足す");
  const b = fakeSb();
  const off = await collectBrainUnknowns(b.sb, "2026-12-31T12:05:00.000Z", "2027-01-01T12:05:00.000Z", extra, { nightCounts: false });
  const wo = off.weaknesses as Record<string, unknown>;
  ok(!("byKey" in wo) && !("testDropped" in wo), "止める（nightCounts=false）と付かない");
  ok(wo.rows === w.rows && wo.hits === w.hits, "止めても今までの数は同じ");
  const c = fakeSb({ weaknessWriteError: true });
  const er = await collectBrainUnknowns(c.sb, "2026-12-31T12:05:00.000Z", "2027-01-01T12:05:00.000Z", extra);
  const we = er.weaknesses as Record<string, unknown>;
  ok(typeof we.error === "string", "表に書けない晩は error");
  eq(we.byKey, nThisRunOf(hits), "表に書けない晩も鍵ごとの数は残す");
  // ⑥ cron の口: 夜の入口を呼ぶのは1か所で、止めのスイッチ（既定 on・=off で止める）を渡す
  {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const src = readFileSync(join(__dirname, "..", "..", "api", "cron", "link-brain-watch", "route.ts"), "utf8");
    const calls = src.split("collectBrainUnknowns(").length - 1;
    ok(calls === 1, "cron の呼び出しは1か所");
    const line = src.split(/\r?\n/).find((l) => l.includes("collectBrainUnknowns(")) ?? "";
    ok(line.includes("nightCounts: (process.env.BRAIN_WEAKNESS_NIGHT_COUNTS ?? \"\").trim().toLowerCase() !== \"off\""), "止めのスイッチは既定 on（=off だけ止める）で渡す");
  }
  console.log(`brain-weakness-night-counts ok ${n}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
