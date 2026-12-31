// scripts/lib/__tests__/conv-prefix.test.ts — 会話の頭8字から conversations の id を引く（台帳 #1729 A・#1730 B・2026-12-25 作業員W1）の試験（偽の表だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/conv-prefix.test.ts（リポジトリの根から）
// 見る物: 1つに決まる頭だけ返す・2つ以上は ambiguous・無いは missing・16進とハイフンでない頭は or の条件に入れない（rejected）・束ごとに引く・読めない時は error
import type { SupabaseClient } from "@supabase/supabase-js";
import { convIdsByPrefix, CONV_PREFIX_RE } from "../conv-prefix";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, info?: unknown) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}${info === undefined ? "" : ` ${JSON.stringify(info).slice(0, 300)}`}`); } };

// 合成の会話 id（本物の会話ではない）
const IDS = ["0a0a0a0a-1111-4111-8111-000000000001", "0b0b0b0b-1111-4111-8111-000000000002", "0b0b0b0b-2222-4222-8222-000000000003", "0c0c0c0c-1111-4111-8111-000000000004"];
const seen: string[] = [];
const fake = (opts: { boom?: boolean; dup?: boolean } = {}) => ({
  from: (table: string) => ({
    select: (cols: string) => ({
      or: (filter: string) => {
        seen.push(`${table}|${cols}|${filter}`);
        const pats = filter.split(",").map((x) => /^id\.like\.([0-9a-f-]{8})\*$/.exec(x)?.[1] ?? null);
        const hit = pats.some((p) => p === null) ? [] : IDS.filter((id) => pats.some((p) => p && id.startsWith(p))).map((id) => ({ id }));
        const rows = opts.dup ? hit.flatMap((x) => [x, x]) : hit;
        return { order: () => ({ range: (from: number, to: number) => Promise.resolve(opts.boom ? { data: null, error: { message: "boom" } } : { data: rows.slice(from, to + 1), error: null }) }) };
      },
    }),
  }),
}) as unknown as SupabaseClient;

(async () => {
  const r = await convIdsByPrefix(fake(), ["0a0a0a0a", "0b0b0b0b", "0d0d0d0d", "0a0a0a0a", "x'; drop"]);
  t("1つに決まる頭だけ返す", r.ids.size === 1 && r.ids.get("0a0a0a0a") === IDS[0], [...r.ids]);
  t("同じ頭の会話が2つなら ambiguous（数えない）", r.ambiguous.join() === "0b0b0b0b");
  t("無い頭は missing", r.missing.join() === "0d0d0d0d");
  t("16進とハイフンでない頭は or の条件に入れず rejected", r.rejected.join() === "x'; drop" && seen.every((s) => !s.includes("drop")), seen);
  t("同じ頭は1回だけ引く（重ねない）", seen.length === 1 && (seen[0].match(/0a0a0a0a/g) ?? []).length === 1, seen);
  t("conversations の id だけを like の頭で引く", seen[0].startsWith("conversations|id|id.like.0a0a0a0a*"), seen[0]);
  seen.length = 0;
  const many = await convIdsByPrefix(fake(), ["0a0a0a0a", "0b0b0b0b", "0c0c0c0c"], 2);
  t("束ごとに引く（束 2 なら 2回）・束をまたいでも答えは同じ", seen.length === 2 && many.ids.get("0c0c0c0c") === IDS[3] && many.ids.get("0a0a0a0a") === IDS[0] && many.ambiguous.join() === "0b0b0b0b", seen);
  const dup = await convIdsByPrefix(fake({ dup: true }), ["0a0a0a0a", "0b0b0b0b"]);
  t("同じ行が2度来ても1つと数える（1つに決まる頭を ambiguous にしない）", dup.ids.get("0a0a0a0a") === IDS[0] && dup.ambiguous.join() === "0b0b0b0b", { ids: [...dup.ids], amb: dup.ambiguous });
  const bad = await convIdsByPrefix(fake({ boom: true }), ["0a0a0a0a"]);
  t("読めない時は error（id は空）", bad.error !== null && bad.error.includes("boom") && bad.ids.size === 0, bad.error);
  t("自己点検: 頭の形の線（8字・16進とハイフンだけ）", CONV_PREFIX_RE.test("dd34f5b0") && CONV_PREFIX_RE.test("0a0a-0a0") && !CONV_PREFIX_RE.test("DD34F5B0") && !CONV_PREFIX_RE.test("dd34f5b") && !CONV_PREFIX_RE.test("dd34f5b0x"));
  console.log(`conv-prefix: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
