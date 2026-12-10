// scripts/backfill-floor-min.ts — 2026-12-09 作業員D（統括役の頼み・CONDITION_FLOOR_MIN_STORE を all にした後の一括の埋め）
//   既にいるお客様の こだわり・NG・その他 から「〇階以上」の下限を読み、列 floor_min を埋める。読みは floor-min-store.ts の1か所（本番の書く口と同じ）。
//   全件読み＝22時〜8時だけ（営業時間は自分で断る）。既定は見るだけ。--list で書く予定の行と元の節を出す（目で読む用）。
//   書く時は --apply --out=<前後の json>（条件付き: 今の値が読んだ時のままの時だけ・消さない）。
//   npx tsx --env-file=.env.local scripts/backfill-floor-min.ts [--list] [--apply --out=<json>] [--exclude=<id8,…>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { planFloorMin, type FloorMinCols } from "../app/lib/floor-min-store";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");
const LIST = process.argv.includes("--list");
const OUT = arg("out", "");
const EXCLUDE = arg("exclude", "").split(",").map((s) => s.trim()).filter(Boolean);
const FLOOR_CLAUSE_RE = /階|ＦＬ|1F|１Ｆ/;

function jstHour(): number { return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date())); }

type Row = FloorMinCols & { id: string; customer_name?: string | null };

async function main() {
  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 本番と同じ段（rollout_overrides）で読む。表が読めない・env と表が食い違う時は止める
  enterSwitchStage((await useProdStages({ label: "backfill-floor-min", strict: true })).ctx!);
  const h = jstHour();
  if (h >= 8 && h < 22) throw new Error(`全件読みは 22時〜8時だけ（今 JST ${h}時）`);
  if (APPLY && !OUT) throw new Error("--apply には --out=<前後を残す json> が要る");
  const rows: Row[] = [];
  for (let off = 0; ; off += 1000) {
    const r = await sb.from("property_customers").select("id, preferences, ng_points, other_requests, floor_min").order("id").range(off, off + 999);
    if (r.error) throw new Error(r.error.message);
    rows.push(...((r.data ?? []) as Row[]));
    if ((r.data ?? []).length < 1000) break;
  }
  const plans = rows.map((r) => ({ r, p: planFloorMin(r) }));
  const writes = plans.filter((x) => x.p.write != null && !EXCLUDE.some((e) => String(x.r.id).startsWith(e)));
  const stale = plans.filter((x) => x.p.stale);
  const floorTalk = plans.filter((x) => x.p.computed == null && FLOOR_CLAUSE_RE.test(`${x.r.preferences ?? ""}・${x.r.ng_points ?? ""}・${x.r.other_requests ?? ""}`));
  const byVal = writes.reduce<Record<string, number>>((o, x) => { o[String(x.p.write)] = (o[String(x.p.write)] ?? 0) + 1; return o; }, {});
  console.log(`お客様 ${rows.length}行 → floor_min を書く ${writes.length}行 ${JSON.stringify(byVal)}・既にある/同じ ${plans.filter((x) => x.p.computed != null && x.p.write == null).length}行・文から消えた(stale) ${stale.length}行・階の字はあるが書かない ${floorTalk.length}行`);
  const floorClauses = (r: Row) => [["こだわり", r.preferences], ["その他", r.other_requests], ["NG", r.ng_points]]
    .flatMap(([k, v]) => String(v ?? "").split(/[・、,，\n]/).map((c) => c.trim()).filter((c) => FLOOR_CLAUSE_RE.test(c)).map((c) => `${k}:${c}`)).join(" ／ ");
  if (LIST) {
    console.log("── 書く予定");
    for (const x of writes) console.log(`  ${String(x.r.id).slice(0, 8)} ${x.p.current ?? "空"}→${x.p.write}  ${floorClauses(x.r)}`);
    console.log("── 階の字はあるが書かない（できれば・高層階・条件の節 等）");
    for (const x of floorTalk) console.log(`  ${String(x.r.id).slice(0, 8)}  ${floorClauses(x.r)}`);
    if (stale.length) { console.log("── 列はあるが文から消えた（消さない）"); for (const x of stale) console.log(`  ${String(x.r.id).slice(0, 8)} 列=${x.p.current}`); }
  }
  if (!APPLY) { console.log("（見るだけ。書く時は --apply --out=<json>・目読みで誤り0の後）"); return; }
  const log: Array<Record<string, unknown>> = [];
  let written = 0;
  for (const x of writes) {
    let q = sb.from("property_customers").update({ floor_min: x.p.write }).eq("id", x.r.id);
    q = x.p.current == null ? q.is("floor_min", null) : q.eq("floor_min", x.p.current);
    const { data: up, error } = await q.select("id");
    const n = (up ?? []).length; written += n;
    log.push({ id: x.r.id, before: { floor_min: x.p.current }, after: { floor_min: x.p.write }, clauses: floorClauses(x.r), written: n, error: error?.message ?? null });
  }
  writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), written, rows: log }, null, 2));
  console.log(`書いた ${written}/${writes.length}行（前後: ${OUT}）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
