// scripts/lib/__tests__/cron-wrap-reach.test.ts — 記録の無い vercel.json の cron 7本（台帳 #1458・12/23 の点検の赤）が、コードでは記録を残す形か
//   実行: npx tsx scripts/lib/__tests__/cron-wrap-reach.test.ts
//   2026-12-23 作業員W1: 7本のうち6本は a4d1e0820（12/23 14:40）で withCronLog に包み済み・本番で次の回がまだ（名前の控えは1日）。
//   1本（/api/cron/update-template-suggest-quality）は POST だけ＝Vercel の cron の GET は 405＝包まず竹内さんに「動かすか外すか」。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unloggedCrons, splitUnloggedCrons, cronLogOfRoute } from "../stall-detectors";
import { IMPROVE_FLOW_BOTTLENECKS, unloggedText, type FlowFacts } from "../improve-flow-bottlenecks";
import { cronUnloggedSplitFacts } from "../../check-improve-flow";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`  OK  ${name}`); } catch (e) { console.log(`  NG  ${name}: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; } };
const ROOT = join(__dirname, "..", "..", "..");
const SEVEN = [
  "/api/admin/bulk-judge-knowledge",
  "/api/analyze-aix-flow",
  "/api/analyze-template-modifications",
  "/api/backfill-embeddings",
  "/api/cleanup-images",
  "/api/cron/update-template-suggest-quality",
  "/api/send-scheduled-messages",
];
const POST_ONLY = ["/api/cron/update-template-suggest-quality"];
const srcOf = (path: string) => { try { return readFileSync(join(ROOT, "app", ...path.split("/").filter(Boolean), "route.ts"), "utf8"); } catch { return null; } };
const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as { crons: Array<{ path: string }> };

// 2026-12-25 作業員W1（#1709 の初めの1件）: POST だけの1本は efec4e62d（12/24 22:37）で crons から外れた（竹内さんの決め KB b5890470「一度も動いていない update-template-suggest-quality を crons から外す」）。
//   vercel.json を変えたのにこの試験（vercel.json を読む側）を回さず、main で 12/24 22:37 から赤のままだった＝変えたファイルを読む側の試験も回す（scripts/changed-tests.ts）
t("包んだ6本は vercel.json の cron にある・POST だけの1本は外した（竹内さんの決め KB b5890470・12/24）", () => {
  const paths = new Set(vercel.crons.map((c) => c.path.split("?")[0]));
  assert.deepEqual(SEVEN.filter((p) => !POST_ONLY.includes(p) && !paths.has(p)), []);
  assert.deepEqual(POST_ONLY.filter((p) => paths.has(p)), [], "外した1本が vercel.json に戻った（竹内さんの決め b5890470 と違う）");
});

// 判定の関数（unloggedCrons）に、route の文から読んだ名前を記録として渡す＝コードが cron の名前で記録するなら「記録あり」になる
const codeNames = SEVEN.flatMap((p) => cronLogOfRoute(srcOf(p) ?? "").names);
t("判定の関数で: 包んだ6本は全部『記録あり』・残るのは POST だけの1本（竹内さんの確認待ち）だけ", () => {
  assert.deepEqual(unloggedCrons(SEVEN, codeNames), POST_ONLY);
});
t("分ける: 包んでいない 0・GET が無い 1・包んだがまだ回っていない 6・読めない 0", () => {
  const s = cronUnloggedSplitFacts(SEVEN, ROOT);
  assert.deepEqual(s.notWrapped, []);
  assert.deepEqual(s.noGet, POST_ONLY);
  assert.deepEqual(s.wrappedNotRun, SEVEN.filter((p) => !POST_ONLY.includes(p)));
  assert.deepEqual(s.unread, []);
});
t("名前は path の最後の区切りと同じ（毎分の send-scheduled-messages は hourly の包み）", () => {
  for (const p of SEVEN.filter((x) => !POST_ONLY.includes(x))) assert.ok(cronLogOfRoute(srcOf(p) ?? "").names.includes(p.split("/").pop()!), p);
  assert.match(srcOf("/api/send-scheduled-messages") ?? "", /withCronLog\("send-scheduled-messages", handleCronGET, \{ hourly: true \}\)/);
});

// ── 壊す: 包みを外す・名前を違える・GET を消す と落ちる ──
const without = (path: string, f: (s: string) => string) => (p: string) => (p === path ? f(srcOf(p) ?? "") : srcOf(p));
t("壊す①: bulk-judge-knowledge の包みを外すと『包んでいない』に出て、判定の関数でも記録なしに戻る", () => {
  const unwrap = (s: string) => s.replace('withCronLog("bulk-judge-knowledge", handleCronGET)', "handleCronGET");
  const broken = without("/api/admin/bulk-judge-knowledge", unwrap);
  assert.deepEqual(splitUnloggedCrons(SEVEN, broken).notWrapped, ["/api/admin/bulk-judge-knowledge"]);
  const names = SEVEN.flatMap((p) => cronLogOfRoute(broken(p) ?? "").names);
  assert.deepEqual(unloggedCrons(SEVEN, names), ["/api/admin/bulk-judge-knowledge", ...POST_ONLY]);
});
t("壊す②: 名前を path と違える（withCronLog(\"bulk-judge\")）と『包んでいない』", () => {
  const broken = without("/api/admin/bulk-judge-knowledge", (s) => s.replace('withCronLog("bulk-judge-knowledge"', 'withCronLog("bulk-judge"'));
  assert.deepEqual(splitUnloggedCrons(SEVEN, broken).notWrapped, ["/api/admin/bulk-judge-knowledge"]);
});
t("壊す③: GET の行を消すと『GET が無い』（cron は 405）", () => {
  const broken = without("/api/cleanup-images", (s) => s.replace(/export const GET = [^\n]+/, ""));
  assert.deepEqual(splitUnloggedCrons(SEVEN, broken).noGet, ["/api/cleanup-images", ...POST_ONLY].sort());
});

// ── 名前の形（他の route の書き方） ──
t("名前の形: startCronLog の三項・insert の cron_name・export { GET }", () => {
  assert.deepEqual(cronLogOfRoute('const logId = await startCronLog(backfill ? "conductor-turn-vectors-backfill" : "conductor-turn-vectors");\nexport async function GET() {}').names, ["conductor-turn-vectors-backfill", "conductor-turn-vectors"]);
  assert.deepEqual(cronLogOfRoute('supabase.from("cron_run_logs").insert({ cron_name: "staff-todo-list", started_at: x });\nexport const GET = h;').names, ["staff-todo-list"]);
  assert.equal(cronLogOfRoute("export { handler as GET };").hasGet, true);
  assert.equal(cronLogOfRoute("export async function POST() {}").hasGet, false);
});

// ── 点検の行の文: 何をすればよいかが分かる形 ──
const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "recurring_jobs_running")!;
const facts = (extra: Partial<FlowFacts>) => ({ nowMs: Date.parse("2026-12-23T12:00:00Z"), cronJobs: [], ...extra }) as FlowFacts;
t("点検の行: 分けた物があれば『包んでいない／GET が無い／包んだがまだ回っていない』で出す（赤のまま）", () => {
  const r = row.judge(facts({ cronUnlogged: SEVEN, cronUnloggedSplit: cronUnloggedSplitFacts(SEVEN, ROOT) }));
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("記録の無い vercel.json の cron 7") && r.why.includes("GET が無い＝cron は 405") && r.why.includes("包んだがまだ回っていない（次の回で消える） 6") && !r.why.includes("包んでいない"), r.why);
});
t("点検の行: 分けた物が無ければ今までの書き方", () => {
  assert.equal(unloggedText(["/api/x"], null), "/api/x");
  const r = row.judge(facts({ cronUnlogged: ["/api/x"] }));
  assert.ok(r.why.includes("記録の無い vercel.json の cron 1（/api/x）"), r.why);
});

console.log(`\ncron-wrap-reach: ${ok} OK${process.exitCode ? "（NG あり）" : ""}`);
