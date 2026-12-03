// scripts/audit-tiers-after-on.ts — 条件の段（PROPERTY_CONDITION_TIERS）と組の2つ（BRAIN_TIERS_KEEP_PICKUP_AIX・PICKUP_AREA_UNSPECIFIED）を all に上げた後に見る値（読むだけ）
//
// 2026-12-03 作業員D（統括役の頼み・tiers-go-live-1203.md「朝に見る値」を1本に）: on の後の今日の夕方と明朝に回す。
//   npx tsx --env-file=.env.local scripts/audit-tiers-after-on.ts [--since=2026-12-03T05:00+09:00] [--max=300]
//   ・営業時間（JST 9〜22時）は読む行を --max（既定 300・最大 2000）で絞る。夜は --max=2000 まで
//   ・DB は書かない。Vercel のログ（5xx・時間・「[condition-tiers] 読めなかった」）はこの台本では見ない＝最後に見る所を出す
//   ・quality_daily は service の鍵でしか読めない（本体の .env.local は読めない時がある）＝読めない時は exam-night の .env.local を --env-file に渡す
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split("=").slice(1).join("=");
const jstHour = (new Date().getUTCHours() + 9) % 24;
const business = jstHour >= 9 && jstHour < 22;
const MAX = Math.min(Number(arg("max", business ? "300" : "2000")) || 300, business ? 300 : 2000);
// 既定の窓: 今日の JST 0時から（明朝に回す時は --since で on の時刻を渡す）
const jstDay = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const todayJst0 = new Date(`${jstDay}T00:00:00+09:00`);
const SINCE = arg("since", "") ? new Date(arg("since")).toISOString() : todayJst0.toISOString();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
if (!url || !key) { console.error("Supabase の環境変数が無い（--env-file=.env.local を付ける）"); process.exit(1); }
const sb = createClient(url, key);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "-");

// search_audits.intended.condition_tiers は conditionTiersSummary の形（tiers＝段の数・area_extra・unsure＝要確認の項目）
type Tiers = { tiers?: number | null; area_extra?: boolean | null; unsure?: string[] | null } | null;

async function main() {
  console.log(`=== 条件の段を上げた後の値（${SINCE} 以降・行は最大 ${MAX}${business ? "・営業時間なので絞る" : ""}）===\n`);

  // ① 物差し（晩の audit-condition-read が書く quality_daily の condition_read:*・物件出しの pickup:chosen_rate）
  {
    const { data, error } = await sb.from("quality_daily").select("day, metric, value, n")
      .or("metric.like.condition_read:%,metric.eq.pickup:chosen_rate").order("day", { ascending: false }).limit(40);
    if (error) console.log(`① quality_daily: 読めない（${error.message}）`);
    else {
      const by = new Map<string, Array<{ day: string; value: number; n: number | null }>>();
      for (const r of (data ?? []) as Array<{ day: string; metric: string; value: number; n: number | null }>) {
        const a = by.get(r.metric) ?? []; if (a.length < 3) a.push(r); by.set(r.metric, a);
      }
      console.log("① 物差し（新しい3日）");
      for (const m of ["condition_read:all", "condition_read:area", "condition_read:layout", "pickup:chosen_rate"]) {
        const a = by.get(m) ?? [];
        console.log(`  ${m.padEnd(24)} ${a.length ? a.map((r) => `${r.day} ${typeof r.value === "number" && r.value <= 1 ? `${Math.round(r.value * 1000) / 10}%` : r.value}${r.n != null ? `（n=${r.n}）` : ""}`).join("／") : "(行なし)"}`);
      }
      console.log("  見方: condition_read:all が前の日より 5点以上下がれば読み違いの増え（gap-intake の穴を見る）\n");
    }
  }

  // ② search_audits: その日の started の行のうち intended.condition_tiers が付いた割合・段2の回・足した場所の回
  {
    const { data, error } = await sb.from("search_audits").select("id, created_at, site, status, intended")
      .gte("created_at", SINCE).order("created_at", { ascending: false }).limit(MAX);
    if (error) console.log(`② search_audits: 読めない（${error.message}）`);
    else {
      const rows = (data ?? []) as Array<{ intended: { condition_tiers?: Tiers } | null; site: string | null }>;
      const withT = rows.filter((r) => r.intended && r.intended.condition_tiers);
      const two = withT.filter((r) => (r.intended!.condition_tiers!.tiers ?? 0) >= 2);
      const extra = withT.filter((r) => !!r.intended!.condition_tiers!.area_extra);
      const unsure = withT.filter((r) => (r.intended!.condition_tiers!.unsure ?? []).length > 0);
      console.log(`② 拡張の検索の回（search_audits）: ${rows.length} 回${rows.length >= MAX ? "（上限で切った）" : ""}`);
      console.log(`  condition_tiers が付いた  ${withT.length}（${pct(withT.length, rows.length)}）  ← on の後はほぼ全部に付くはず。0 なら API の配線か段のスイッチを疑う`);
      console.log(`  段2のある回              ${two.length}（付いた回の ${pct(two.length, withT.length)}）`);
      console.log(`  足した場所（〜も）の回    ${extra.length}（付いた回の ${pct(extra.length, withT.length)}）`);
      console.log(`  要確認の部品がある回      ${unsure.length}（付いた回の ${pct(unsure.length, withT.length)}）\n`);
    }
  }

  // ③ ブレインの印（conversations.last_brain_meta.material_marks）: 条件の段の1行が届いた番・物件の AIX を守った番
  {
    const { data, error } = await sb.from("conversations").select("id, brain_analyzed_at, last_brain_meta")
      .gte("brain_analyzed_at", SINCE).order("brain_analyzed_at", { ascending: false }).limit(MAX);
    if (error) console.log(`③ ブレインの印: 読めない（${error.message}）`);
    else {
      const rows = (data ?? []) as Array<{ last_brain_meta: { material_marks?: Record<string, number> } | null }>;
      const mm = (k: string) => rows.filter((r) => (r.last_brain_meta?.material_marks?.[k] ?? 0) > 0).length;
      console.log(`③ ブレインの番（その時刻以降に分析した会話の最新の判断）: ${rows.length} 会話${rows.length >= MAX ? "（上限で切った）" : ""}`);
      console.log(`  条件の段の1行が届いた（condition_tiers）          ${mm("condition_tiers")}`);
      console.log(`  探せる条件が揃い物件の AIX を守った（tiers_keep_pickup_aix） ${mm("tiers_keep_pickup_aix")}`);
      console.log("  見方: 守った番が急に増えたら、AIX要対応の通知が増えていないか（スタッフの画面）を見る。0 のままでも、了承だけの番が無ければ正常\n");
    }
  }

  // ④ 弱い所の受け口（gap-intake の「条件の読み違い」・晩の audit-condition-read --write が書く手元の束）
  {
    const f = join(examCacheRoot(), "condition-read.json");
    if (!existsSync(f)) console.log("④ 条件の読み違いの穴: condition-read.json が無い（晩の仕事の前）");
    else {
      const j = JSON.parse(readFileSync(f, "utf8")) as { at?: string; gaps?: unknown[] };
      console.log(`④ 条件の読み違いの穴（gap-intake の源・${j.at ?? "?"}）: ${(j.gaps ?? []).length} 件`);
    }
  }

  console.log("\n⑤ この台本で見ない所（手で見る）: Vercel のログで /api/property-customers?id= と /api/property-brain/search-params の 5xx と時間、警告「[condition-tiers] 読めなかった」の数");
}
main().catch((e) => { console.error(e); process.exit(1); });
