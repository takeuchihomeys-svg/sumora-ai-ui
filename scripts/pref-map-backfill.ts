// scripts/pref-map-backfill.ts — こだわりの地図（condition_tiers.pref_map）を全顧客に埋め戻す（決定論だけ・LLM なし・作業員L2・2026-12-09・統括役の頼み）
//
// 作り方: 登録の条件の列（desired_area・floor_plan・rent_*・building_age・walk_minutes・initial_cost_limit・move_in_time・preferences・ng_points・floor_area_min）を
//   condition-tiers.buildConditionTiers（columns の枝・純関数）で読み、prefMapRuleItems で項目ごとの強さにまとめて PrefItem にする（src=columns・強く言った=false・ゆるめる順なし）。
//   会話の発言・フォームの答えは読まない（重い読みになる・ブレインの地図作り PREF_MAP_BRAIN の仕事）。
// 守る事（統括役 12/09）:
//   - 地図がある顧客は上書きしない。無い項目だけ足す（mergePrefMap の full=false に、無い項目だけ渡す）
//   - 書く時は keepExtrasOf で search_mode・pref_map を残し、condition_tiers の他の欄（段 tiers 等）もそのまま
//   - status=merged の行は外す
//   - 書く時は前後を JSON に残す（--apply の時・<exam-cache>/pref-map-backfill/<時刻>.json・お客様の条件の字が入る＝倉庫に上げない）
// 使い方（重い全件読み＝8時より前か22時より後だけ）:
//   npx tsx --env-file=.env.local scripts/pref-map-backfill.ts            … dry-run（数えるだけ・書かない）
//   npx tsx --env-file=.env.local scripts/pref-map-backfill.ts --apply    … 書く（統括役が決める）
//   --limit=N（先頭 N 人だけ）・--id=<property_customer_id>（1人だけ）
//   --requote [--apply] [--show=5] [--ids=<id8,…>（その人だけ）] … 2026-12-10: 列から埋めた項目（src=columns）の字だけ作り直す（強さと字の食い違いの直し・控えは pref-map-requote/）
//   --verify [--from=<控えの JSON>]  … --apply の後の確かめ（既定は一番新しい控え）。控えの人だけ今の condition_tiers を読み、
//     書いた人数・地図が控えどおり・段（tiers）と search_mode と前の地図の項目が残ったかを数える（書かない・控えの人数だけの軽い読み）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepExtrasOf, PREF_KEY_JA } from "../app/lib/pref-map";
import { backfillOf, requoteOf, verifyBackfillRow, type BackfillRow as Row } from "./lib/pref-map-backfill-core";
import { examCacheRoot } from "./lib/llm-cassette";
import { enterSwitchStage, loadSwitchStageCtx } from "../app/lib/switch-stage";
import type { RolloutOverride } from "../app/lib/rollout";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const APPLY = argv.includes("--apply");
const LIMIT = Number(arg("limit") || 0);
const ONE = arg("id");
const COLS = "id,status,desired_area,floor_plan,rent_max,rent_min,building_age,walk_minutes,initial_cost_limit,move_in_time,preferences,ng_points,floor_area_min,condition_tiers";
async function verify(sb: SupabaseClient) {
  const dir = join(examCacheRoot(), "pref-map-backfill");
  const from = arg("from") || (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f)).pop() ?? "" : "");
  if (!from || !existsSync(from)) throw new Error("控えの JSON が無い（--apply の後に流す・--from=<file> で選ぶ）");
  const bk = JSON.parse(readFileSync(from, "utf8")) as { at: string; rows: Array<{ id: string; before: unknown; after: unknown }> };
  const now = new Map<string, unknown>();
  const ids = bk.rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("property_customers").select("id,condition_tiers").in("id", ids.slice(i, i + 200));
    if (error) throw error;
    for (const r of (data ?? []) as Array<{ id: string; condition_tiers: unknown }>) now.set(r.id, r.condition_tiers);
  }
  const why: Record<string, number> = {}; const bad: string[] = [];
  let hadTiers = 0, hadSm = 0;
  for (const r of bk.rows) {
    const b = (r.before && typeof r.before === "object" ? r.before : {}) as Record<string, unknown>;
    if ("tiers" in b) hadTiers++; if ("search_mode" in b) hadSm++;
    const v = verifyBackfillRow(r, now.has(r.id) ? now.get(r.id) : undefined);
    for (const w of v) why[w] = (why[w] ?? 0) + 1;
    if (v[0] !== "書けている") bad.push(`${r.id.slice(0, 8)}（${v.join("・")}）`);
  }
  console.log(`■ 埋め戻しの確かめ（${from}・控えの時刻 ${bk.at}）: 控えの人 ${bk.rows.length}人`);
  console.log(`  書けている ${why["書けている"] ?? 0}人・段があった ${hadTiers}人のうち残った ${hadTiers - (why["段（tiers）が消えた・変わった"] ?? 0)}人・search_mode があった ${hadSm}人のうち残った ${hadSm - (why["search_mode が消えた・変わった"] ?? 0)}人`);
  console.log(`  内訳: ${Object.entries(why).map(([k, n]) => `${k} ${n}`).join("・")}`);
  if (bad.length) console.log(`  要確認（頭8字）: ${bad.slice(0, 20).join("／")}${bad.length > 20 ? ` ほか ${bad.length - 20}人` : ""}`);
  // 書いた後に段の作り直し（saveConditionTiersAfterWrite）や地図の更新が入ると「変わった」に出る＝直後に流す
}

async function requote(sb: SupabaseClient) {
  // 2026-12-10 作業員L2（台帳 #1080）: 段の表（rollout_overrides）を読み、本番と同じ段で条件を読み直す。
  //   入れ物の外の台本は表が効かず env だけ（CONDITION_TIERS_AREA_EXAMPLES・TIERS_AREA_PLAN 等が off）＝本番が作った地図の字と違う字になり、
  //   字の選び方が違うだけの人（「ミナミから徒歩20分」→「ミナミ」等の7人）まで直そうとしていた。--env-stages で前の読み（env だけ）
  if (!argv.includes("--env-stages")) {
    const { data: ov, error: oe } = await sb.from("rollout_overrides").select("switch_name, stage");
    if (oe || !ov?.length) throw new Error(`段の表が読めない（${oe?.message ?? "0行"}）＝本番と同じ段で読めないので止めた（env だけで読むなら --env-stages）`);
    enterSwitchStage(await loadSwitchStageCtx(null, async () => ov as RolloutOverride[]));
    console.log(`段の表 ${ov.length}行で読む（会話 id なし＝all の段だけ効く）`);
  }
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("property_customers").select(COLS).not("condition_tiers->pref_map", "is", null).order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  const at = new Date().toISOString();
  const SHOW = Number(arg("show") || 5);
  let people = 0, items = 0, written = 0, failed = 0; const byItem: Record<string, number> = {};
  const backup: Array<{ id: string; before: unknown; after: unknown }> = [];
  // 2026-12-10 作業員L2（#1079）: --ids=<id8,id8,…> の時はその人だけ（「・」の切れ端の3人だけ直す・同じ強さの字の選び方の違いの7人は触らない）
  const IDS = arg("ids").split(",").map((x) => x.trim()).filter(Boolean);
  for (const r of rows) {
    if (IDS.length && !IDS.some((x) => r.id.startsWith(x))) continue;
    const q = requoteOf(r);
    if (!q.next) continue;
    people++; items += q.changed.length;
    for (const c of q.changed) byItem[c.item] = (byItem[c.item] ?? 0) + 1;
    if (people <= SHOW) for (const c of q.changed) console.log(`  ${r.id.slice(0, 8)} ${PREF_KEY_JA[c.item as keyof typeof PREF_KEY_JA] ?? c.item}=${c.strength}: 「${c.from}」→「${c.to}」`);
    if (!APPLY) continue;
    const ct = r.condition_tiers && typeof r.condition_tiers === "object" ? (r.condition_tiers as Record<string, unknown>) : {};
    const after = { ...ct, ...keepExtrasOf(ct), pref_map: q.next };
    backup.push({ id: r.id, before: r.condition_tiers ?? null, after });
    const { error } = await sb.from("property_customers").update({ condition_tiers: after }).eq("id", r.id);
    if (error) { failed++; console.warn(`  書けない ${r.id.slice(0, 8)}: ${error.message}`); } else written++;
  }
  if (APPLY && backup.length) {
    const dir = join(examCacheRoot(), "pref-map-requote");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `${at.replace(/[:.]/g, "-")}.json`);
    writeFileSync(f, JSON.stringify({ at, n: backup.length, rows: backup }, null, 1));
    console.log(`前後の控え: ${f}`);
  }
  console.log(`■ 地図の字の作り直し（${APPLY ? "書いた" : "dry-run・書かない"}）: 地図のある ${rows.length}人のうち 直す ${people}人・${items}項目${APPLY ? `（書いた ${written}・書けない ${failed}）` : ""}`);
  console.log(`  項目ごと: ${Object.entries(byItem).map(([k, v]) => `${k} ${v}`).join("・")}`);
}

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  if (argv.includes("--verify")) { await verify(sb); return; }
  if (argv.includes("--requote")) { await requote(sb); return; }
  const rows: Row[] = [];
  if (ONE) {
    const { data, error } = await sb.from("property_customers").select(COLS).eq("id", ONE).maybeSingle();
    if (error) throw error; if (data) rows.push(data as Row);
  } else {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("property_customers").select(COLS).order("id").range(from, from + 999);
      if (error) throw error;
      rows.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000 || (LIMIT && rows.length >= LIMIT)) break;
    }
  }
  const list = LIMIT ? rows.slice(0, LIMIT) : rows;
  const at = new Date().toISOString();
  const why: Record<string, number> = {}, byItem: Record<string, number> = {}, byStrength: Record<string, number> = {};
  let people = 0, items = 0, written = 0, failed = 0;
  const backup: Array<{ id: string; before: unknown; after: unknown }> = [];
  for (const r of list) {
    const b = backfillOf(r, at);
    why[b.why] = (why[b.why] ?? 0) + 1;
    if (!b.next) continue;
    people++; items += b.add.length;
    for (const x of b.add) { byItem[PREF_KEY_JA[x.item]] = (byItem[PREF_KEY_JA[x.item]] ?? 0) + 1; byStrength[x.strength] = (byStrength[x.strength] ?? 0) + 1; }
    if (!APPLY) continue;
    const ct = r.condition_tiers && typeof r.condition_tiers === "object" ? (r.condition_tiers as Record<string, unknown>) : {};
    const after = { ...ct, ...keepExtrasOf(ct), pref_map: b.next };
    backup.push({ id: r.id, before: r.condition_tiers ?? null, after });
    const { error } = await sb.from("property_customers").update({ condition_tiers: after }).eq("id", r.id);
    if (error) { failed++; console.warn(`  書けない ${r.id.slice(0, 8)}: ${error.message}`); } else written++;
  }
  if (APPLY && backup.length) {
    const dir = join(examCacheRoot(), "pref-map-backfill");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `${at.replace(/[:.]/g, "-")}.json`);
    writeFileSync(f, JSON.stringify({ at, n: backup.length, rows: backup }, null, 1));
    console.log(`前後の控え: ${f}`);
  }
  console.log(`■ こだわりの地図の埋め戻し（${APPLY ? "書いた" : "dry-run・書かない"}）: 読んだ ${list.length}人`);
  console.log(`  入る: ${people}人・${items}項目${APPLY ? `（書いた ${written}・書けない ${failed}）` : ""}`);
  console.log(`  項目ごと: ${Object.entries(byItem).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  強さごと: ${Object.entries(byStrength).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  人ごとの内訳: ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
})().catch((e) => { console.error(e); process.exit(1); });
