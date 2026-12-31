// 実行: npx tsx app/lib/__tests__/conductor-reflection.test.ts
import { conductorReflectionOn, sceneStats, weakScenes, weekKey, weaknessRow, questionRow, replyQualityDelta, replyQualityWeaknessRow, type WatchRow } from "../conductor-reflection";
// 2026-12-25 作業員W1（#1700）: 確認事項の kind と制約・書きの成否・cron の記録の数・route のつながり
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { REFLECTION_SOURCE_KIND, reflectionWriteOk, reflectionCronSummary } from "../conductor-reflection";
import { OWNER_QUESTION_KINDS } from "../owner-questions";
import { runConductorReflection } from "../conductor-reflection-server";
let passed = 0, failed = 0;
function it(name: string, fn: () => void) { try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); } }
function ok(v: unknown, label = "") { if (!v) throw new Error(`${label} expected truthy`); }
const r = (scene: string, brainAix: boolean, staffAix: boolean): WatchRow => ({ scene_key: scene, brain_action: brainAix ? "property_send" : null, brain_reply_mode: brainAix ? "aix" : "reply", staff_aix: staffAix ? [{ at: "x" }] : [], staff_first_at: "2026-11-01T00:00:00Z" });
it("既定 on（11/07）・off で止める", () => { ok(conductorReflectionOn({})); ok(!conductorReflectionOn({ CONDUCTOR_REFLECTION: "off" })); });
it("場面ごとの当たりと外れの向き・スタッフが返していない番は数えない", () => {
  const rows = [r("対象外:申込以降", true, false), r("ack", true, false), r("ack", true, false), r("ack", false, false), r("ack", true, false), r("ack", true, false), r("ack", false, false), { ...r("ack", true, true), staff_first_at: null }, r("cost", true, true)];
  const s = sceneStats(rows); const ack = s.find((x) => x.scene === "ack")!;
  ok(ack.n === 6 && ack.hit === 2 && ack.brainAixStaffReply === 4, JSON.stringify(ack));
  const w = weakScenes(s); ok(w.length === 1 && w[0].scene === "ack"); ok(!s.some((x) => x.scene.startsWith("対象外")), "対象外は数えない");
  ok(weakScenes(s, { minN: 7 }).length === 0, "件数が少ない場面は上げない");
});
it("週の印・台帳の行・確認事項の行（推奨付き・重ならない鍵）", () => {
  ok(weekKey(new Date("2026-11-07T00:00:00Z")) === "2026-W45", weekKey(new Date("2026-11-07T00:00:00Z")));
  const s = { scene: "ack", n: 6, hit: 2, brainAixStaffReply: 4, brainReplyStaffAix: 0 };
  const w = weaknessRow("2026-W45", s); ok(w.key === "reflect:2026-W45:ack" && w.occurrences === 4 && w.title.includes("33%"));
  const q = questionRow("2026-W45", s); ok(q.dedupe_key === w.key && q.recommended === "はい、返信で良い" && q.options.length === 3 && q.status === "open", JSON.stringify(q));
  const q2 = questionRow("2026-W45", { ...s, scene: "AIX:application_push" }); ok(q2.question.startsWith("ブレインがAIX【") && !q2.question.includes("application_push"), q2.question);
});
it("返信の番の文の質: 終わった週と前の週を比べ・0.6未満が上がった時だけ弱い所に1行・少ない週は比べない", () => {
  const w = (week: string, n: number, avg: number, lowPct: number, lowWriter = 2) => ({ week, n, avg, lowPct, lowBrain: 1, lowWriter });
  const st = [w("2026-10-26", 40, 0.62, 30), w("2026-11-02", 42, 0.6, 35, 5), w("2026-11-09", 3, 0.1, 100)];
  const d = replyQualityDelta(st, "2026-11-09")!;
  ok(d.week === "2026-11-02" && d.prevWeek === "2026-10-26" && d.lowPctDiff === 5 && d.avgDiff === -0.02 && d.lowWriterDiff === 3 && d.rose, JSON.stringify(d));
  const row = replyQualityWeaknessRow("2026-W46", d)!; ok(row.key === "reflect:2026-W46:reply_quality" && row.area === "writer" && row.title.includes("+5"), JSON.stringify(row));
  const down = replyQualityDelta([w("2026-10-26", 40, 0.6, 35), w("2026-11-02", 42, 0.62, 30)], "2026-11-09")!;
  ok(!down.rose && replyQualityWeaknessRow("2026-W46", down) === null, "下がった週は足さない");
  const few = replyQualityDelta([w("2026-10-26", 3, 0.6, 0), w("2026-11-02", 42, 0.5, 60)], "2026-11-09")!;
  ok(few.lowPctDiff === null && !few.rose, "前の週が少ない時は比べない");
  ok(replyQualityDelta([w("2026-11-09", 5, 0.5, 50)], "2026-11-09") === null, "今週の途中だけなら無し");
});

// ── 2026-12-25 作業員W1（#1700・統括役 12/25 4時・KB 8b4e8c53「書いた件数0のまま ok」）──
//   週の振り返りの確認事項が kind='conductor_reflection'（制約 owner_questions_kind_chk の外）で毎週落ち、route は ok のまま＝11/09〜12/21 の7回とも問いが0行だった。
//   止める物: ①kind が制約の3つの中（制約の正本＝migrate-schema の CHECK と、コードの名簿 OWNER_QUESTION_KINDS を突き合わせる）
//   ②書けなければ ok=false・status 500 ③偽の DB が本物と同じ制約を当てる（自己点検）④cron の記録に書くべき数・書いた数・エラーが残る ⑤route が中身と記録の口につながっている
const ROOT = join(__dirname, "..", "..", "..");
/** CHECK (<列> IN ('a', 'b')) の中の値（その名の制約が無ければ null）。純関数 */
function checkValuesOf(src: string, name: string, col: string): string[] | null {
  const m = src.replace(/\r\n/g, "\n").match(new RegExp(`CONSTRAINT ${name} CHECK \\(${col} IN \\(([^)]*)\\)\\)`));
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
}
const MIGRATE = readFileSync(join(ROOT, "app", "api", "migrate-schema", "route.ts"), "utf8");
const DB_KINDS = checkValuesOf(MIGRATE, "owner_questions_kind_chk", "kind");
const DB_STATUS = checkValuesOf(MIGRATE, "owner_questions_status_chk", "status");
/** 本物の DB と同じ制約の当て（偽の DB が使う）。落ちる時は本物と同じ文 */
function oqConstraintError(rows: ReadonlyArray<Record<string, unknown>>): string | null {
  if (rows.some((x) => !(DB_KINDS ?? []).includes(String(x.kind)))) return 'new row for relation "owner_questions" violates check constraint "owner_questions_kind_chk"';
  if (rows.some((x) => !(DB_STATUS ?? []).includes(String(x.status)))) return 'new row for relation "owner_questions" violates check constraint "owner_questions_status_chk"';
  return null;
}
type Up = { table: string; rows: Array<Record<string, unknown>> };
/** 偽の DB: 見張りの番を返し、upsert を控え、owner_questions には本物と同じ制約を当てる。ai_reply_examples などは読めない＝文の質は「読めない」 */
function fakeSb(o: { watch?: WatchRow[]; watchError?: string; qError?: string; wError?: string }) {
  const ups: Up[] = [];
  const sb = {
    from(table: string) {
      const q = {
        select: () => q, gte: () => q, not: () => q, order: () => q, in: () => q,
        range: async (a: number, b: number) => (table !== "line_watch_turns" ? { data: null, error: { message: "試験では読まない" } }
          : o.watchError ? { data: null, error: { message: o.watchError } } : { data: (o.watch ?? []).slice(a, b + 1), error: null }),
        upsert: async (rows: Array<Record<string, unknown>>) => {
          ups.push({ table, rows });
          if (table === "brain_weaknesses") return { error: o.wError ? { message: o.wError } : null };
          if (table !== "owner_questions") return { error: null };
          const ce = o.qError ?? oqConstraintError(rows);
          return { error: ce ? { message: ce } : null };
        },
      };
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, ups };
}
const NOW_MS = Date.parse("2026-12-27T19:10:00Z"); // 月曜 JST 4:10（12/28 の回）
const weakWeek = [r("ack", true, false), r("ack", true, false), r("ack", true, false), r("ack", true, false), r("ack", false, false), r("ack", false, false)]; // 6番で当たり2＝弱い場面1
const goodWeek = [r("ack", true, true), r("ack", true, true), r("ack", false, false), r("ack", false, false), r("ack", true, true)]; // 全部当たり＝弱い場面0
const S = { scene: "ack", n: 6, hit: 2, brainAixStaffReply: 4, brainReplyStaffAix: 0 };
const sameSet = (a: ReadonlyArray<string> | null, b: ReadonlyArray<string>) => !!a && [...a].sort().join() === [...b].sort().join();
async function itA(name: string, fn: () => Promise<void>) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); } }
type Body = { ok: boolean; asked: number; wrote: number; qError: string | null; wError: string | null; weak: string[]; week: string };

(async () => {
  await itA("#1700 確認事項の kind は制約の3つの中・出所は source_kind に残す・制約の正本（migrate-schema・SQL）とコードの名簿が同じ", async () => {
    ok(DB_KINDS?.length === 3 && DB_STATUS?.length === 3, `migrate-schema の CHECK が読めない: ${JSON.stringify({ DB_KINDS, DB_STATUS })}`);
    ok(sameSet(DB_KINDS, OWNER_QUESTION_KINDS), `制約 ${DB_KINDS} とコード ${OWNER_QUESTION_KINDS} が違う`);
    const sql = readFileSync(join(ROOT, "scripts", "owner-questions-migration.sql"), "utf8");
    ok(sameSet(checkValuesOf(sql, "owner_questions_kind_chk", "kind"), OWNER_QUESTION_KINDS), "owner-questions-migration.sql の CHECK が違う");
    for (const scene of ["ack", "AIX:application_push", "返信:意図:chat"]) {
      const q = questionRow("2026-W52", { ...S, scene });
      ok((OWNER_QUESTION_KINDS as readonly string[]).includes(q.kind) && q.kind === "question", `kind が制約の外: ${q.kind}`);
      ok(q.source_kind === REFLECTION_SOURCE_KIND && (DB_STATUS ?? []).includes(q.status), JSON.stringify(q));
    }
    ok(REFLECTION_SOURCE_KIND === "conductor_reflection", "出所の印（流れの点検 reflection_questions_week が読む）は今まで通り");
    // 自己点検: 読み取りは制約の無い文で null・違う並びはそのまま返す（＝食い違いを見つけられる）
    ok(checkValuesOf("create table x (kind text)", "owner_questions_kind_chk", "kind") === null, "制約の無い文は null");
    ok(!sameSet(checkValuesOf("CONSTRAINT owner_questions_kind_chk CHECK (kind IN ('question', 'conductor_reflection'))", "owner_questions_kind_chk", "kind"), OWNER_QUESTION_KINDS), "違う並びは違うと出る");
  });
  await itA("#1700 偽の DB の自己点検: 制約の外の kind（元の conductor_reflection）と status は本物と同じく落ちる", async () => {
    ok(/owner_questions_kind_chk/.test(oqConstraintError([{ ...questionRow("2026-W52", S), kind: "conductor_reflection" }]) ?? ""), "元の kind が落ちない");
    ok(/owner_questions_status_chk/.test(oqConstraintError([{ ...questionRow("2026-W52", S), status: "pending" }]) ?? ""), "status の外が落ちない");
    ok(oqConstraintError([questionRow("2026-W52", S)]) === null, "今の行は通る");
  });
  await itA("#1700 書ける週: 弱い場面1 → 弱い所の台帳と確認事項に1行ずつ・ok・status 200", async () => {
    const { sb, ups } = fakeSb({ watch: weakWeek });
    const res = await runConductorReflection(sb, { write: true, nowMs: NOW_MS });
    const b = res.body as Body;
    ok(res.status === 200 && b.ok && b.asked === 1 && b.wrote === 1 && b.qError === null && b.wError === null, JSON.stringify(b));
    ok(b.week === "2026-W52" && b.weak.join() === "ack", JSON.stringify(b));
    const oq = ups.filter((u) => u.table === "owner_questions");
    ok(oq.length === 1 && oq[0].rows.length === 1 && oq[0].rows[0].kind === "question" && oq[0].rows[0].source_kind === "conductor_reflection" && oq[0].rows[0].dedupe_key === "reflect:2026-W52:ack", JSON.stringify(oq));
    ok(ups.filter((u) => u.table === "brain_weaknesses").length === 1, "弱い所の台帳に1回");
  });
  await itA("#1700 書けない週: 確認事項か弱い所の台帳が落ちた＝ok=false・status 500・訳つき（元は ok:true のまま）", async () => {
    const q = fakeSb({ watch: weakWeek, qError: "violates check constraint" });
    const rq = await runConductorReflection(q.sb, { write: true, nowMs: NOW_MS });
    const b = rq.body as Body;
    ok(rq.status === 500 && !b.ok && b.asked === 0 && b.wrote === 1 && /violates/.test(b.qError ?? ""), JSON.stringify(b));
    const w = fakeSb({ watch: weakWeek, wError: "timeout" });
    const rw = await runConductorReflection(w.sb, { write: true, nowMs: NOW_MS });
    ok(rw.status === 500 && (rw.body as Body).wError === "timeout" && (rw.body as Body).asked === 1, "弱い所の台帳だけ落ちても失敗");
    const e = fakeSb({ watchError: "read timeout" });
    const re = await runConductorReflection(e.sb, { write: true, nowMs: NOW_MS });
    ok(re.status === 500 && (re.body as Body).ok === false, "見張りの番が読めなければ 500");
  });
  await itA("#1700 失敗にしない形: 書かない回（dry・off）・弱い場面0の週は ok・何も書かない・純関数の境目", async () => {
    const d = fakeSb({ watch: weakWeek });
    const rd = await runConductorReflection(d.sb, { write: false, nowMs: NOW_MS });
    ok(rd.status === 200 && (rd.body as Body).ok && d.ups.length === 0 && (rd.body as Body).asked === 0, JSON.stringify(rd.body));
    const g = fakeSb({ watch: goodWeek });
    const rg = await runConductorReflection(g.sb, { write: true, nowMs: NOW_MS });
    ok(rg.status === 200 && (rg.body as Body).ok && g.ups.length === 0 && (rg.body as Body).weak.length === 0, JSON.stringify(rg.body));
    ok(reflectionWriteOk({ write: true, weak: 2, wrote: 2, asked: 2, qError: null, wError: null }));
    ok(!reflectionWriteOk({ write: true, weak: 2, wrote: 2, asked: 0, qError: null, wError: null }), "書くべき物があるのに問い0は失敗");
    ok(!reflectionWriteOk({ write: true, weak: 2, wrote: 0, asked: 2, qError: null, wError: null }), "台帳0も失敗");
    ok(!reflectionWriteOk({ write: true, weak: 2, wrote: 2, asked: 2, qError: "x", wError: null }), "エラーがあれば失敗");
    ok(reflectionWriteOk({ write: true, weak: 0, wrote: 0, asked: 0, qError: null, wError: null }), "弱い場面0は失敗でない");
    ok(reflectionWriteOk({ write: false, weak: 3, wrote: 0, asked: 0, qError: null, wError: null }), "書かない回は失敗でない");
  });
  await itA("#1700 cron の記録の数: 書くべき数（弱い場面）・書いた数・エラー・書かない回の印（表と本文は入れない）", async () => {
    const { sb } = fakeSb({ watch: weakWeek, qError: "violates check constraint" });
    const res = await runConductorReflection(sb, { write: true, nowMs: NOW_MS });
    const s = reflectionCronSummary(res.body)!;
    ok(s.weak === 1 && s.asked === 0 && s.wrote === 1 && s.write === true && /violates/.test(String(s.qError)) && s.week === "2026-W52", JSON.stringify(s));
    ok(JSON.stringify(s.weakScenes) === '["ack"]' && !("scenes" in s) && !("replyQuality" in s), "場面の札だけ・表や本文は入れない");
    ok(reflectionCronSummary(null) === null && reflectionCronSummary("x") === null, "読めない形は null");
    const sk = reflectionCronSummary({ ok: true, skipped: "営業時間（JST 9〜22）は動かない" })!;
    ok(typeof sk.skipped === "string" && sk.weak === null && sk.write === null, JSON.stringify(sk));
  });
  await itA("#1700 route が中身と記録の口につながっている（中身の status をそのまま返す・summarize で数を残す・元の kind に戻っていない）", async () => {
    const src = readFileSync(join(ROOT, "app", "api", "cron", "conductor-reflection", "route.ts"), "utf8").replace(/\r\n/g, "\n");
    ok(/const r = await runConductorReflection\(sb, \{ write \}\);\n\s*return NextResponse\.json\(r\.body, \{ status: r\.status \}\);/.test(src), "route が runConductorReflection の status をそのまま返していない");
    ok(/withCronLog\("conductor-reflection", handleGET, \{ summarize: reflectionCronSummary \}\)/.test(src), "cron の記録に数が残らない");
    ok(!/upsert\(/.test(src), "route に書きが残っている（中身は runConductorReflection の1か所）");
    ok(!/kind:\s*"conductor_reflection"/.test(readFileSync(join(ROOT, "app", "lib", "conductor-reflection.ts"), "utf8")), "制約の外の kind が戻った");
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
