// 実行: npx tsx scripts/lib/__tests__/mp-hit-writer.test.ts
// 2026-12-15 作業員W1（台帳 #747）: MATERIAL_PRIORITY の shadow の当たりを、スタッフの誰の一手でも当てる（--writer=all・既定は今と同じ竹内さん本人だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mpWriterOf, mpCountsWriter, mpRowKeyOf, takeuchiMoveAfter } from "../../audit-material-priority-hit";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

console.log("既定は今と同じ（竹内さん本人だけ）");
t("引数なし → takeuchi", mpWriterOf(["node", "x.ts", "--hours=24", "--write"]) === "takeuchi");
t("--writer=all → all", mpWriterOf(["node", "x.ts", "--writer=all"]) === "all");
t("--writer=takeuchi・その他の値 → takeuchi", mpWriterOf(["--writer=takeuchi"]) === "takeuchi" && mpWriterOf(["--writer=al"]) === "takeuchi");
t("takeuchi: 竹内さん本人だけ数える", mpCountsWriter("takeuchi", "takeuchi") && !mpCountsWriter("suzuki", "takeuchi") && !mpCountsWriter(null, "takeuchi"));
t("all: スタッフの誰でも・書き手の分からない通も数える", mpCountsWriter("takeuchi", "all") && mpCountsWriter("suzuki", "all") && mpCountsWriter(null, "all"));

// 偽の DB（読みだけの形）で一手の取り方を確かめる
type Q = Record<string, unknown>;
function fakeSb(msg: Q | null, aix: string | null) {
  const chain = (rows: unknown[]) => { const c: Record<string, unknown> = {}; for (const k of ["select", "eq", "gt", "lt", "gte", "lte", "order"]) c[k] = () => c; c.limit = async () => ({ data: rows }); return c; };
  return { from: (tb: string) => tb === "messages" ? chain(msg ? [msg] : []) : chain(aix ? [{ aix_type: aix }] : []) } as unknown as Parameters<typeof takeuchiMoveAfter>[0];
}
(async () => {
  console.log("一手の取り方（偽の DB）");
  const at = "2026-12-10T01:00:00Z";
  t("竹内さんの返信 → \"\"（既定）", (await takeuchiMoveAfter(fakeSb({ created_at: "2026-12-10T01:05:00Z", is_aix_generated: false, staff_writer: "takeuchi" }, null), "c", at)) === "");
  t("他のスタッフの返信 → null（既定は今と同じ）", (await takeuchiMoveAfter(fakeSb({ created_at: "2026-12-10T01:05:00Z", is_aix_generated: false, staff_writer: "suzuki" }, null), "c", at)) === null);
  t("他のスタッフの返信 → \"\"（all）", (await takeuchiMoveAfter(fakeSb({ created_at: "2026-12-10T01:05:00Z", is_aix_generated: false, staff_writer: "suzuki" }, null), "c", at, "all")) === "");
  t("他のスタッフの AIX → 種類（all・「/」の前だけ）", (await takeuchiMoveAfter(fakeSb({ created_at: "2026-12-10T01:05:00Z", is_aix_generated: true, staff_writer: "suzuki" }, "property_check_result/x"), "c", at, "all")) === "property_check_result");
  t("こちらの通なし → null", (await takeuchiMoveAfter(fakeSb(null, null), "c", at, "all")) === null);

  console.log("書く所（scope を分けて今の物差しを変えない）");
  const src = readFileSync(join(__dirname, "..", "..", "audit-material-priority-hit.ts"), "utf8");
  // 2026-12-28 統括役（#1997）: scope all_staff は CHECK quality_daily_scope_chk に毎晩弾かれていた → スタッフ全体は metric を分け、scope は all（mpRowKeyOf）
  t("既定（竹内さん本人）は今と同じ mp:shadow_hit・scope all", JSON.stringify(mpRowKeyOf("takeuchi")) === JSON.stringify({ metric: "mp:shadow_hit", scope: "all" }));
  t("all は metric を分ける mp:shadow_hit:staff・scope は CHECK が許す all（all_staff は使わない）", JSON.stringify(mpRowKeyOf("all")) === JSON.stringify({ metric: "mp:shadow_hit:staff", scope: "all" }));
  t("書く所は mpRowKeyOf の鍵だけを使う（scope の字を自分で書かない）", /\.\.\.mpRowKeyOf\(writer\)/.test(src) && !/all_staff"/.test(src.replace(/\/\/.*$/gm, "")));
  t("重なりの鍵は day,metric,scope", /onConflict: "day,metric,scope"/.test(src));
  console.log(`mp-hit-writer: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
