// 2026-12-28 統括役（#1997・流れの点検 night_zero_cost_jobs）: MATERIAL_PRIORITY の当たりの書く行の鍵（scripts/audit-material-priority-hit.ts の mpRowKeyOf）
// 12/15〜12/27 はスタッフ全体の行が scope all_staff で CHECK quality_daily_scope_chk に毎晩弾かれ、1行も書けていなかった。
// 許される scope は migrate-schema の CHECK から読む（値の写しを持たない＝制約が変われば試験が追う）
// 実行: npx tsx scripts/lib/__tests__/material-priority-hit-key.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mpRowKeyOf, mpWriterOf } from "../../audit-material-priority-hit";

let passed = 0, failed = 0;
const t = (name: string, ok: boolean) => { if (ok) passed++; else { failed++; console.log(`NG ${name}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const mig = readFileSync(join(ROOT, "app", "api", "migrate-schema", "route.ts"), "utf8");
const m = mig.match(/quality_daily_scope_chk CHECK \(scope IN \(([^)]*)\)\)/);
const allowed = new Set((m?.[1] ?? "").split(",").map((x) => x.trim().replace(/^'|'$/g, "")).filter(Boolean));
t("migrate-schema から許される scope が読める", allowed.size >= 4 && allowed.has("all") && !allowed.has("all_staff"));
t("竹内さん本人の行は今のまま（mp:shadow_hit・scope all）", JSON.stringify(mpRowKeyOf("takeuchi")) === JSON.stringify({ metric: "mp:shadow_hit", scope: "all" }));
t("スタッフ全体は metric を分ける（mp:shadow_hit:staff）", mpRowKeyOf("all").metric === "mp:shadow_hit:staff");
t("どちらの scope も CHECK が許す値", allowed.has(mpRowKeyOf("all").scope) && allowed.has(mpRowKeyOf("takeuchi").scope));
t("2つの行の鍵がぶつからない（同じ日に両方書ける）", mpRowKeyOf("all").metric !== mpRowKeyOf("takeuchi").metric);
t("--writer=all でスタッフ全体・無ければ竹内さん本人", mpWriterOf(["x", "--writer=all"]) === "all" && mpWriterOf(["x"]) === "takeuchi");
console.log(`material-priority-hit-key: ${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
