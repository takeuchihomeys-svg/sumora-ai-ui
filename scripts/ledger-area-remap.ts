// scripts/ledger-area-remap.ts — 台帳の今ある行の分野を辞書で寄せ直す（#1886 ④・柱9・KB 268aa254「寄せる時は元の名前を残す（消さない）」）
//   既定は数えるだけ（DB は読むだけ・LLM 0）。案の決まりは app/lib/ledger-area-dict.ts の ledgerAreaRemapPlan（純関数・試験あり）。
//   --out=<file>: 案（id・元の名前・先の名前）をファイルに書く（見せてから寄せる）
//   --apply --plan=<file>: 案と今の DB を比べ、今も同じ元の名前で同じ先になる行だけ area を書き換える（area だけ・updated_at・段・progress_at は変えない）。
//     元の名前は記録のファイル（--record=<file>・既定 scripts/data/ledger-area-remap-<日>.json）に残す＝リポジトリに入れる。
//     出来事の表 work_item_events には書かない: audit-unfinished と quality-chain-health が「最後に動いた時」に全部の出来事を読むので、
//     千行が今動いたように見え、14日動いていない行の見張りが黙って外れる（12/27 統括役が読んで確かめた）
//   --undo --record=<file>: 記録の通りに戻す（今も先の名前の行だけ）
// 実行: npx tsx --env-file=.env.local scripts/ledger-area-remap.ts [--out=<file>] [--apply --plan=<file> [--record=<file>]] [--undo --record=<file>]
import { readFileSync, writeFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { ledgerAreaRemapPlan, resolveLedgerArea, type LedgerAreaRemap } from "../app/lib/ledger-area-dict";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);

type Row = { id: number; area: string | null; title: string | null; stage: string | null; created_at: string };
type Change = Pick<LedgerAreaRemap, "id" | "from" | "to">;
type Sb = SupabaseClient; // 2026-12-28 統括役: ReturnType<typeof createClient> は型の引数が unknown のままで update の引数が never になる（tsc-batch-1228-noon）

const pairKey = (c: Change) => `${c.from === null ? "\u0000" : c.from}\u0001${c.to}`;

/** 同じ元→先の組ごとに、今も元の名前の行だけ書き換える（読んだ時のままを条件に）。書けた行を返す */
async function writeGroups(sb: Sb, changes: Change[], dir: "apply" | "undo"): Promise<Change[]> {
  const groups = new Map<string, Change[]>();
  for (const c of changes) { const k = pairKey(c); const g = groups.get(k); if (g) g.push(c); else groups.set(k, [c]); }
  const done: Change[] = [];
  for (const g of groups.values()) {
    const now = dir === "apply" ? g[0].from : g[0].to;
    const next = dir === "apply" ? g[0].to : g[0].from;
    for (let i = 0; i < g.length; i += 200) {
      const chunk = g.slice(i, i + 200);
      const ids = chunk.map((c) => c.id);
      let q = sb.from("work_items").update({ area: next }).in("id", ids);
      q = now === null ? q.is("area", null) : q.eq("area", now);
      const { data, error } = await q.select("id");
      if (error) throw new Error(`書けない（${now ?? "空"}→${next ?? "空"}）: ${error.message}`);
      const got = new Set(((data ?? []) as Array<{ id: number }>).map((r) => r.id));
      done.push(...chunk.filter((c) => got.has(c.id)));
    }
  }
  return done;
}

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });

  if (flag("undo")) {
    const recFile = arg("record");
    if (!recFile) throw new Error("--undo には --record=<file> が要る");
    const rec = JSON.parse(readFileSync(recFile, "utf8")) as { changes: Change[] };
    const back = await writeGroups(sb, rec.changes, "undo");
    console.log(`戻した ${back.length} / 記録 ${rec.changes.length}（今も先の名前の行だけ）`);
    return;
  }

  const read = await fetchAllRowsResult<Row>((a, b) => sb.from("work_items").select("id, area, title, stage, created_at").order("id").range(a, b), { label: "work_items" });
  if (read.error || !read.data) throw new Error(`台帳が読めない: ${read.error?.message ?? "空"}`);
  const rows = read.data;
  const plan = ledgerAreaRemapPlan(rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const open = (id: number) => !["done", "dropped"].includes(byId.get(id)?.stage ?? "");
  const since7 = Date.now() - 7 * 86_400_000;
  const in7 = rows.filter((r) => Date.parse(r.created_at) >= since7);
  const empty7Now = in7.filter((r) => { const x = resolveLedgerArea(r.area, r.title); return x.how === "kind" || x.how === "empty"; }).length;
  const empty7After = in7.filter((r) => { const x = resolveLedgerArea(r.area, r.title); return (x.how === "kind" || x.how === "empty") && !x.area; }).length;

  console.log(`台帳 ${rows.length}行: 変える ${plan.changes.length}（開いた行 ${plan.changes.filter((c) => open(c.id)).length}）・もう正式の名前 ${plan.same}・動かさない 種類の名前 ${plan.stay.kind}／空 ${plan.stay.empty}／辞書に無い ${plan.stay.unknown}`);
  const how = (h: string) => plan.changes.filter((c) => c.how === h).length;
  console.log(`  変える訳: 言い換え ${how("alias")}・種類の名前を題から ${how("kind")}・空を題から ${how("empty")}・形の違う正式の名前 ${how("name")}`);
  console.log(`  7日の行 ${in7.length}: 空と種類の名前 今 ${empty7Now} → 寄せた後 ${empty7After}（tidy:ledger_area_empty7 の見込み）`);
  console.log("  元→先（多い順・上30）:");
  for (const p of plan.pairs.slice(0, 30)) console.log(`    ${p.from === null ? "(空)" : p.from === "" ? "(空の字)" : p.from} → ${p.to}  ${p.n}`);

  const out = arg("out");
  if (out) {
    writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), rows: rows.length, same: plan.same, stay: plan.stay, pairs: plan.pairs, changes: plan.changes.map(({ id, from, to }) => ({ id, from, to })) }, null, 1));
    console.log(`案を書いた: ${out}`);
  }

  if (!flag("apply")) { console.log("（数えただけ・書いていない）"); return; }
  const planFile = arg("plan");
  if (!planFile) throw new Error("--apply には --plan=<見せた案のファイル> が要る（見せてから寄せる）");
  const shown = JSON.parse(readFileSync(planFile, "utf8")) as { changes: Change[] };
  const nowKeys = new Map(plan.changes.map((c) => [c.id, pairKey(c)]));
  const todo = shown.changes.filter((c) => nowKeys.get(c.id) === pairKey(c));
  console.log(`見せた案 ${shown.changes.length} のうち、今も同じ元→先 ${todo.length}（違う物は書かない）`);
  const done = await writeGroups(sb, todo, "apply");
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");
  const recFile = arg("record", `scripts/data/ledger-area-remap-${day}.json`);
  writeFileSync(recFile, JSON.stringify({ at: new Date().toISOString(), by: "scripts/ledger-area-remap.ts（#1886 ④）", note: "元の名前の記録（消さない）。戻す: --undo --record=<このファイル>", changes: done }, null, 1));
  console.log(`書いた ${done.length} / ${todo.length}・元の名前の記録: ${recFile}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
