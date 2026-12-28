// scripts/audit-second-pref.ts — 第二希望（SECOND_PREF_CUSTOMER_ONLY・SECOND_PREF_CHILD）を on にした時に何が変わるかを本番の読みだけで数える
//   （書かない・LLM 0・夜だけ・2026-12-27 統括役・台帳 #1899・竹内さんの決め 12/27 KB a4fa6861／05e032a2／493462d9）
//   ① 拡張が受け取る段（GET ?id= と同じ並び: loadConditionTiers → 保存した段 → 段ごとのエリア → こだわりの地図）で、
//      今（off）第二の段がある人のうち、on で第二の段が消える人（推測の第二）・残る人（お客様が言った第二）
//   ② on で第二希望の行を作る人（言った項目・要確認）と、作らない理由の内訳（言っていない・ゆるめるだけ 等）
//   ③ 保存した段（列 condition_tiers）に第二の段がある人（on の直後は古い作り方として重ねない＝その場の段を返す）
//   本番の段（rollout_overrides）は 12/27 2時に読んだ値を env に置く: PROPERTY_CONDITION_TIERS・RENT_SECOND_TIER・AREA_SECOND_TIER・
//   PREF_MAP_TIERS・PREF_MAP_RELAX_ORDER・CONDITION_TIERS_STORE は all。--keep-env で手元の env のまま
//   画面に出すのは id8・状態・項目名・数だけ（名前・会話の本文は出さない）。⚠ 9〜22時は重い読みをしない（--force-day で外す・竹内さんの決め）
// 実行: npx tsx --env-file=.env.local scripts/audit-second-pref.ts [--statuses=new_inquiry,hot,property_search] [--ids=<id8,…>] [--show=60] [--out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { loadConditionTiers } from "../app/lib/condition-tiers-server";
import { tiersForResponse, conditionTiersStoreOn, isStoredConditionTiers } from "../app/lib/condition-tiers-store";
import { withAreaSecondTier } from "../app/lib/area-second-tier";
import { withPrefMapTiers } from "../app/lib/pref-map-tiers";
import { secondPrefCustomerOnlyOn, type ConditionTiers } from "../app/lib/condition-tiers";
import { SECOND_PREF_COLUMNS, customerSecondTierOf, customerTierOf, planSecondPrefChild, planThirdPrefChild, type SecondPrefParent } from "../app/lib/second-pref-child";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => process.argv.includes(`--${k}`);
const STATUSES = arg("statuses", "new_inquiry,hot,property_search").split(",").map((s) => s.trim()).filter(Boolean);
const IDS = arg("ids").split(",").map((s) => s.trim()).filter(Boolean);
const SHOW = Number(arg("show", "60"));
const OUT = arg("out");
const TRACE = has("trace"); // 段ごとの中身を出す（--ids と一緒に・数人だけ）

const jstHour = new Date(Date.now() + 9 * 3600_000).getUTCHours();
if (jstHour >= 9 && jstHour < 22 && !has("force-day")) {
  console.error(`今は JST ${jstHour}時＝営業時間（9〜22時）は本番の重い読みをしない（竹内さんの決め）。夜に回すか、--force-day`);
  process.exit(2);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）"); process.exit(2); }
const sb = createClient(url, key, { auth: { persistSession: false } }) as unknown as SupabaseClient;

// 本番の段（12/27 2時の rollout_overrides）と同じにする。第二希望の2つは回ごとに切り替える
if (!has("keep-env")) {
  for (const n of ["PROPERTY_CONDITION_TIERS", "RENT_SECOND_TIER", "AREA_SECOND_TIER", "PREF_MAP_TIERS", "PREF_MAP_RELAX_ORDER", "CONDITION_TIERS_STORE"]) process.env[n] = "on";
}
type Env = Record<string, string | undefined>;
const envWith = (only: "on" | "off"): Env => ({ ...process.env, SECOND_PREF_CUSTOMER_ONLY: only, SECOND_PREF_CHILD: only });

type Row = Record<string, unknown> & { id: string; parent_customer_id?: string | null; profile_label?: string | null; status?: string | null; condition_tiers?: unknown };
const COLS = ["id", "customer_name", "status", "account", "assignee", "parent_customer_id", "profile_label", "raw_format_text", "condition_tiers", ...SECOND_PREF_COLUMNS].join(",");

/** GET ?id= と同じ並びで、拡張が受け取る段（第二希望の印は付けない＝段そのもの） */
async function apiTiers(row: Row, env: Env): Promise<ConditionTiers | null> {
  // 段の読みは process.env を見る部品がある＝回の間だけ env を置き換える（並べて回さない＝この関数は1つずつ呼ぶ）
  const saved = { a: process.env.SECOND_PREF_CUSTOMER_ONLY, b: process.env.SECOND_PREF_CHILD };
  process.env.SECOND_PREF_CUSTOMER_ONLY = env.SECOND_PREF_CUSTOMER_ONLY;
  process.env.SECOND_PREF_CHILD = env.SECOND_PREF_CHILD;
  try {
    const ct = await loadConditionTiers(sb, row as never, env);
    const stored = row.condition_tiers ?? null;
    const t0 = tiersForResponse(ct as unknown as Record<string, unknown> | null, stored, conditionTiersStoreOn(env), { customerOnly: secondPrefCustomerOnlyOn(env) });
    const t1 = t0 ? await withAreaSecondTier(sb, t0 as unknown as ConditionTiers, env) : null;
    const t2 = t1 ? withPrefMapTiers(t1, stored, env) : null;
    if (TRACE) for (const [k, v] of [["live", ct], ["resp", t0], ["area", t1], ["map", t2]] as const) console.log(`  [trace ${row.id.slice(0, 8)} ${env.SECOND_PREF_CHILD} ${k}] rule=${(v as { second_rule?: string } | null)?.second_rule ?? "-"} stale=${(v as { stored_stale?: string } | null)?.stored_stale ?? "-"} ` + JSON.stringify(((v as ConditionTiers | null)?.tiers ?? []).map((x) => ({ r: x.rank, o: (x as { origin?: string }).origin ?? null, ch: x.changed, relax: (x as { relax?: unknown }).relax ?? null, said: (x.said ?? []).map((y) => y.item), hold: (x as { hold?: unknown }).hold ?? null }))).slice(0, 400));
    return t2;
  } finally {
    process.env.SECOND_PREF_CUSTOMER_ONLY = saved.a;
    process.env.SECOND_PREF_CHILD = saved.b;
  }
}
const second = (t: ConditionTiers | null) => (t?.tiers ?? []).find((x) => x.rank === 2) ?? null;
const originOf = (t: ConditionTiers | null): string => { const s = second(t); return s ? String(s.origin ?? (s.said?.length ? "customer" : "derived")) : "-"; };

// 2026-12-28 作業員W1（#2024 ②③）: 第二希望の行の内訳（said＝「第二希望」と書いた・width＝幅の言葉・line＝沿線の駅 12/09）と第三希望の行（plan3）
type Line = { id8: string; status: string | null; stored2: boolean; off2: string; on2: string; on2hold: boolean; plan: string; stated: string[]; hold: string | null; kind?: string; plan3?: string };

(async () => {
  const t0 = Date.now();
  const rows = await fetchAllRows<Row>((a, b) => {
    return sb.from("property_customers").select(COLS).is("parent_customer_id", null).in("status", STATUSES).order("id").range(a, b) as never;
  }, { label: "property_customers" });
  const target = IDS.length ? rows.filter((r) => IDS.some((p) => r.id.startsWith(p))) : rows;
  console.log(`読んだ行 ${rows.length}（状態 ${STATUSES.join("・")}・親の行だけ）→ 見る ${target.length}`);
  const out: Line[] = [];
  let i = 0;
  const work = async () => {
    for (;;) {
      const r = target[i++];
      if (!r) return;
      try {
        const tOff = await apiTiers(r, envWith("off"));
        const tOn = await apiTiers(r, envWith("on"));
        // 第二希望の行を作る口（条件を書いた後）と同じ: その場の段に、言った第二希望がある時だけ段ごとのエリア
        const eOn = envWith("on");
        const live = await loadConditionTiers(sb, r as never, eOn);
        // 2026-12-28 #2024 ②: サーバー（routeSecondPrefChild）と同じ＝印 customer_only の段でエリアがあれば段ごとのエリア（沿線の駅の第二はここで初めてできる）
        const tt = live && live.second_rule === "customer_only" && (live.area || customerSecondTierOf(live) || customerTierOf(live, 3)) ? await withAreaSecondTier(sb, live, eOn) : live;
        const got = planSecondPrefChild(r as unknown as SecondPrefParent, tt, new Date().toISOString());
        const plan = "fields" in got ? got : null;
        const t2k = (tt?.tiers ?? []).find((x) => x.rank === 2);
        const kind = !plan ? undefined : (t2k?.said ?? []).length ? "said" : t2k?.area?.from === "line" ? "line" : "width";
        const got3 = planThirdPrefChild(r as unknown as SecondPrefParent, tt, new Date().toISOString());
        const plan3 = "fields" in got3 ? "作る" : `作らない:${(got3 as { skip: string }).skip}`;
        if (TRACE && plan) { const t2 = (tt?.tiers ?? []).find((x) => x.rank === 2); console.log(`  [plan ${r.id.slice(0, 8)}] said=${JSON.stringify(t2?.said ?? [])} area_add=${JSON.stringify((t2 as { area_add?: unknown } | undefined)?.area_add ?? null)} evidence=${JSON.stringify(plan.meta.evidence).slice(0, 200)}`); }
        const stored = r.condition_tiers;
        out.push({
          id8: r.id.slice(0, 8), status: (r.status ?? null) as string | null,
          stored2: isStoredConditionTiers(stored) && stored.tiers.some((x) => x.rank === 2),
          off2: originOf(tOff), on2: originOf(tOn), on2hold: !!second(tOn)?.hold,
          plan: plan ? "作る" : `作らない:${(got as { skip: string }).skip}`,
          stated: plan ? Object.entries(plan.meta.items).filter(([, v]) => v?.state === "stated").map(([k]) => k) : [],
          hold: plan?.meta.hold ?? null, kind, plan3,
        });
      } catch (e) {
        out.push({ id8: r.id.slice(0, 8), status: (r.status ?? null) as string | null, stored2: false, off2: "?", on2: "?", on2hold: false, plan: `読めない:${e instanceof Error ? e.message.slice(0, 60) : String(e)}`, stated: [], hold: null });
      }
      if (out.length % 50 === 0) console.log(`  …${out.length}/${target.length}`);
    }
  };
  // ⚠ apiTiers は process.env を回の間だけ置き換える＝並べると混ざる＝1人ずつ
  await work();

  const n = (f: (x: Line) => boolean) => out.filter(f).length;
  const off2 = out.filter((x) => x.off2 !== "-" && x.off2 !== "?");
  const gone = off2.filter((x) => x.on2 === "-");
  const kept = off2.filter((x) => x.on2 !== "-");
  const created = out.filter((x) => x.plan === "作る");
  const skipWhy = new Map<string, number>();
  for (const x of out.filter((y) => y.plan !== "作る")) skipWhy.set(x.plan, (skipWhy.get(x.plan) ?? 0) + 1);
  console.log(`\n① 拡張が受け取る段: 今（off）第二の段がある ${off2.length} 人（推測 ${n((x) => x.off2 === "derived")}・お客様 ${n((x) => x.off2 === "customer")}）`);
  console.log(`   on で消える ${gone.length} 人・残る ${kept.length} 人（残る人の第二が要確認 ${kept.filter((x) => x.on2hold).length}）`);
  console.log(`   on で新しく第二の段が出る人 ${n((x) => (x.off2 === "-") && x.on2 !== "-")}（0 のはず＝出たら読み違いを疑う）`);
  console.log(`② on で第二希望の行を作る ${created.length} 人（要確認つき ${created.filter((x) => x.hold).length}・「第二希望」と書いた ${created.filter((x) => x.kind === "said").length}・幅の言葉 ${created.filter((x) => x.kind === "width").length}・沿線の駅 ${created.filter((x) => x.kind === "line").length}）`);
  console.log(`②' on で第三希望の行を作る ${n((x) => x.plan3 === "作る")} 人${out.filter((x) => x.plan3 === "作る").map((x) => ` ${x.id8}`).join("")}`);
  for (const [k, v] of [...skipWhy.entries()].sort((a, b) => b[1] - a[1])) console.log(`   ${k}: ${v}`);
  console.log(`③ 保存した段に第二の段がある ${n((x) => x.stored2)} 人（on の直後は重ねない・条件を書き直すと新しい作り方で保存）`);
  console.log(`\n作る人（全員）:`);
  for (const x of created) console.log(`  ${x.id8} ${x.status} 言った: ${x.stated.join("・") || "-"}${x.hold ? `・要確認: ${x.hold}` : ""}（off の第二 ${x.off2}→on ${x.on2}）`);
  console.log(`\n第二の段が残る人（作る人を除く・先頭 ${SHOW}）:`);
  for (const x of kept.filter((y) => y.plan !== "作る").slice(0, SHOW)) console.log(`  ${x.id8} ${x.status} off ${x.off2} → on ${x.on2}${x.on2hold ? "（要確認）" : ""} ${x.plan}`);
  console.log(`\n読めなかった ${n((x) => x.plan.startsWith("読めない"))}・かかった ${Math.round((Date.now() - t0) / 1000)}秒`);
  if (OUT) { writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), statuses: STATUSES, lines: out }, null, 1)); console.log(`書いた: ${OUT}`); }
})().catch((e) => { console.error(e); process.exit(1); });
