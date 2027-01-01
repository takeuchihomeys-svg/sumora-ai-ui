// scripts/root-keys-backfill.ts — 今ある台帳の行の根の鍵（work_items.root_keys）の埋め戻しの案をファイルに出す（#2235 問1 の③・読むだけ・DB に書かない・LLM 0）
//
// 2027-01-01 作業員W1（統括役の知らせ・竹内さん 01/01 20時台「おすすめですすめていって」）:
//   「今の行の埋め戻しは、rootKeysFromText の案をファイルに出すまで（DB に書くのは 01/02 朝に私が案を読んでから）」
// 当て方（scripts/lib/root-keys.ts の1つ）: 列が空の開いた行の題と次の一手に、外れの根の鍵（最新の日の root_layer と aix_root の scope=all の型・検出器）と
//   弱い所の key（開いた物）が語として出る物を鍵にする。束の行（題が「束:」で始まる）は中身の行の鍵を合わせる。列に鍵のある行は触らない。
// 読む物（夜に回す・開いた行 約 1,400行の題と次の一手＝数 MB）: work_items（開いた行・--all で全部）／quality_daily（最新の日の root_layer・aix_root）／brain_weaknesses（開いた物の key）
// 出す物（--out のファイル・題と文は書かない＝id と鍵と件数だけ）: 行ごとの鍵の案・種ごとの数（鍵のある行・行の無い外れの根の鍵）・当てる SQL（root_keys が空の行だけを書く形）
// 使い方: npx tsx --env-file=.env.local scripts/root-keys-backfill.ts --out=<plan.json> [--all]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { rootCountsOf, rootKeysFromText, rootKeysMerge, ROOT_KEY_KINDS } from "./lib/root-keys";
import { fetchAllRows } from "./lib/fetch-all-rows";

const arg = (k: string, d = "") => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const OUT = arg("out");
const ALL = process.argv.includes("--all");

async function readAll<T>(sb: SupabaseClient, table: string, cols: string, build?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select(cols).order("id", { ascending: true }).range(from, from + 999);
    if (build) q = build(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function latestRows(sb: SupabaseClient, prefix: string) {
  const d = await sb.from("quality_daily").select("day").like("metric", `${prefix}:%`).order("day", { ascending: false }).limit(1);
  if (d.error) throw new Error(`quality_daily: ${d.error.message}`);
  const day = d.data?.[0]?.day as string | undefined;
  if (!day) return { day: null, rows: [] as Array<{ metric: string; value: number | string | null; detail: { ledger?: string | null } | null }> };
  const rows = await fetchAllRows<{ metric: string; value: number | string | null; detail: { ledger?: string | null } | null }>((a, b) => sb.from("quality_daily").select("metric, value, detail").eq("day", day).eq("scope", "all").like("metric", `${prefix}:%`).order("metric").range(a, b), { label: `quality_daily ${prefix}`, enabled: true });
  return { day, rows };
}

/** SQL の文字の値（' を重ねる） */
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  if (!OUT) throw new Error("--out=<plan.json> が要る（DB には書かない・案だけ）");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });

  type Row = { id: number; title: string | null; stage: string; parent_id: number | null; next_step: string | null; root_keys: string[] | null };
  const rows = await readAll<Row>(sb, "work_items", "id, title, stage, parent_id, next_step, root_keys", ALL ? undefined : (q) => q.not("stage", "in", "(done,dropped)"));
  const reply = await latestRows(sb, "root_layer");
  const aix = await latestRows(sb, "aix_root");
  const weak = await readAll<{ id: string; key: string | null; occurrences: number | null }>(sb, "brain_weaknesses", "id, key, occurrences", (q) => q.in("status", ["open", "in_progress"]));
  const counts = rootCountsOf([...reply.rows, ...aix.rows], weak);

  // 1 行ごと（列に鍵のある行は触らない）
  const plan = new Map<number, { keys: string[]; source: "text" | "children" }>();
  const has = (r: Row) => (r.root_keys ?? []).length > 0;
  const isBundle = (r: Row) => /^束[:：]\s/.test((r.title ?? "").normalize("NFKC"));
  for (const r of rows) {
    if (has(r) || isBundle(r)) continue;
    const keys = rootKeysFromText(`${r.title ?? ""} ${r.next_step ?? ""}`, counts);
    if (keys.length) plan.set(r.id, { keys, source: "text" });
  }
  // 2 束の行は中身の鍵を合わせる（列の鍵と案の鍵の両方）
  for (const b of rows.filter((r) => isBundle(r) && !has(r))) {
    const kids = rows.filter((r) => r.parent_id === b.id);
    const keys = rootKeysMerge([], kids.flatMap((k) => [...(k.root_keys ?? []), ...(plan.get(k.id)?.keys ?? [])]));
    if (keys.length) plan.set(b.id, { keys, source: "children" });
  }

  // 3 数（種ごと: 鍵・件数・開いた行のある鍵・行の無い鍵）
  const keyRows = new Map<string, number[]>();
  for (const r of rows) for (const k of rootKeysMerge(r.root_keys ?? [], plan.get(r.id)?.keys ?? [])) keyRows.set(k, [...(keyRows.get(k) ?? []), r.id]);
  const sum = (ks: string[]) => ks.reduce((a, k) => a + (counts.get(k) ?? 0), 0);
  const byKind = ROOT_KEY_KINDS.map((kind) => {
    const ks = [...counts.keys()].filter((k) => k.startsWith(`${kind}:`));
    const covered = ks.filter((k) => keyRows.has(k));
    const bare = ks.filter((k) => !keyRows.has(k)).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
    return {
      kind, keys: ks.length, n: sum(ks), covered: covered.length, coveredN: sum(covered), bare: bare.length, bareN: sum(bare),
      // 弱い所の key は文の事がある＝名を出さない（数だけ）
      bareTop: kind === "weak" ? [] : bare.slice(0, 10).map((k) => ({ key: k, n: counts.get(k) ?? 0 })),
      coveredTop: kind === "weak" ? [] : covered.sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)).slice(0, 10).map((k) => ({ key: k, n: counts.get(k) ?? 0, rows: (keyRows.get(k) ?? []).slice(0, 8) })),
    };
  });
  const sql = [...plan.entries()].sort((a, b) => a[0] - b[0])
    .map(([id, p]) => `update work_items set root_keys = array[${p.keys.map(lit).join(", ")}]::text[] where id = ${id} and root_keys = '{}'::text[];`);
  const out = {
    generatedAt: new Date().toISOString(), scope: ALL ? "all" : "open", days: { root_layer: reply.day, aix_root: aix.day },
    read: { rows: rows.length, withKeys: rows.filter(has).length, rootCounts: counts.size, weaknesses: weak.length },
    planned: { rows: plan.size, fromText: [...plan.values()].filter((p) => p.source === "text").length, bundles: [...plan.values()].filter((p) => p.source === "children").length },
    byKind, rows: [...plan.entries()].sort((a, b) => a[0] - b[0]).map(([id, p]) => ({ id, source: p.source, keys: p.keys, n: sum(p.keys) })), sql,
  };
  writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(`台帳の行 ${rows.length}（${ALL ? "全部" : "開いた行"}・列に鍵がある ${out.read.withKeys}）・外れの根の鍵 ${counts.size}（返信 ${reply.day ?? "-"}・AIX ${aix.day ?? "-"}・弱い所 ${weak.length}）`);
  console.log(`埋め戻しの案: ${plan.size} 行（語で当てた ${out.planned.fromText}・束の行 ${out.planned.bundles}）`);
  for (const k of byKind) console.log(`  ${k.kind}: 鍵 ${k.keys}（件数 ${k.n}）・行のある鍵 ${k.covered}（件数 ${k.coveredN}）・行の無い鍵 ${k.bare}（件数 ${k.bareN}）`);
  console.log(`案: ${OUT}（SQL ${sql.length} 文・root_keys が空の行だけを書く形・DB には書いていない）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
