// scripts/route-full-turns.ts — 申込までの地図の監査の番の数え方（旧＝guideTurnsOf の番／新＝全部の記録の番）の2つの数を晩ごとに並べて見る・on の日に台帳の見込みを始め直す
//   ふだんは DB を読まない（exam-cache/route-progress-full-turns/compare.jsonl だけ）・LLM 0・費用0。--rebase-forecast の時だけ work_items を軽く読む（--apply で見込みの欄と出来事を書く）
// 2026-12-25 作業員W2（台帳 #1682・統括役の決め1 12/25 2時「guideTurnsOf を fullTurnsOf に揃える（はい）」）:
//   統括役「記録だけのスイッチ（既定 off）で、旧と新の2つの数を3日並べて出し、3日以内に on にします」
//   「地図の一致の数が変わるので、台帳の見込みの欄（forecast）は新しい数で始め直し、変わった日を1行残してください」
//   並べは毎晩の地図の監査（audit-route-progress-takeuchi・3つの回: 試験の係の晩の仕事 since=2026-09-01・地図の木 days=60・朝の自己改善 days=21）が書く
// 実行: npx tsx --env-file=.env.local scripts/route-full-turns.ts [--nights=7]
//       npx tsx --env-file=.env.local scripts/route-full-turns.ts --rebase-forecast [--label=days=60] [--apply] [--actor=作業員W2] [--force]
//         見込みの始め直しの案（route:next_match_60d・route:progress_60d の根の見込みがある行）。切り替えが off の時は流さない（試しは --force・書くのは --apply だけ）
import { createClient } from "@supabase/supabase-js";
import { readCompare, compareNightsOf, compareLineText, rebaseForecastOf, routeFullTurnsOn, REBASE_METRICS, type ForecastRow } from "./lib/route-full-turns";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const on = routeFullTurnsOn();
  const by = compareNightsOf(readCompare());
  const nights = Number(arg("nights", "7")) || 7;
  console.log(`■ 申込までの地図の監査の番の数え方（旧＝guideTurnsOf の番／新＝全部の記録の番）・切り替え ROUTE_PROGRESS_FULL_TURNS ${on ? "on（主は新）" : "off（記録だけ・主は旧）"}`);
  if (!by.size) console.log("  並べはまだ無い（晩の地図の監査 audit-route-progress-takeuchi が compare.jsonl に書く）");
  for (const [label, ls] of by) {
    console.log(`\n## ${label}（並べた晩 ${ls.length}）`);
    for (const l of ls.slice(-nights)) console.log(`   ${compareLineText(l)}`);
  }
  if (!process.argv.includes("--rebase-forecast")) return;

  const label = arg("label", "days=60");
  const key = [...by.keys()].find((k) => k === label || k.startsWith(`${label}・`));
  const last = key ? by.get(key)!.slice(-1)[0] : null;
  if (!last) { console.error(`\n--rebase-forecast: 札 ${label} の並べが無い（地図の木の回が新しい数を書いてから）`); process.exit(1); }
  if (!on && !process.argv.includes("--force")) { console.error("\n--rebase-forecast: 切り替えが off のまま（on にした日に流す・案だけ見る試しは --force）"); process.exit(1); }
  const apply = process.argv.includes("--apply");
  if (apply && !on) { console.error("\n--apply は切り替えが on の時だけ（off のまま書くと見込みと毎晩の数の数え方が食い違う）"); process.exit(1); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const { data, error } = await sb.from("work_items").select("id, stage, forecast_metric, forecast_leaf, forecast_before, forecast_before_n, forecast_low, forecast_high, forecast_basis")
    .in("forecast_metric", [...REBASE_METRICS]).not("forecast_before", "is", null).order("id").limit(200);
  if (error) { console.error(`work_items: ${error.message}`); process.exit(1); }
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  console.log(`\n## 見込みの始め直し（${key}・${last.night} の新の番の数・${apply ? "書く" : "案だけ（--apply で書く）"}）`);
  let wrote = 0;
  for (const it of (data ?? []) as ForecastRow[]) {
    const next = it.forecast_metric === "route:next_match_60d" ? { value: last.full.nextMatch, n: last.full.nextN } : { value: last.full.progress, n: last.full.progressN };
    if (next.value == null) { console.log(`   #${it.id}: 新しい数が無い（${it.forecast_metric}）`); continue; }
    const plan = rebaseForecastOf(it, { value: next.value, n: next.n }, day);
    if (!plan) { console.log(`   #${it.id}: 飛ばす（始め直し済み・葉の見込み・数え方の変わらない数）`); continue; }
    console.log(`   #${it.id}（${it.stage ?? "?"}）${plan.line}`);
    if (!apply) continue;
    // 読んだ時の根拠のままの行だけ書く（間に誰かが書き換えたら書かない）
    const base = sb.from("work_items").update({ forecast_before: plan.forecast_before, forecast_before_n: plan.forecast_before_n, forecast_low: plan.forecast_low, forecast_high: plan.forecast_high, forecast_verdict: plan.forecast_verdict, forecast_basis: plan.forecast_basis }).eq("id", it.id);
    const up = await (it.forecast_basis == null ? base.is("forecast_basis", null) : base.eq("forecast_basis", it.forecast_basis)).select("id");
    if (up.error || !(up.data ?? []).length) { console.log(`     書けなかった（${up.error?.message ?? "読んだ後に行が替わった"}）`); continue; }
    const ev = await sb.from("work_item_events").insert({ item_id: it.id, from_stage: it.stage ?? null, to_stage: it.stage ?? null, kind: "note", actor: arg("actor", "作業員W2"), note: plan.line });
    if (ev.error) console.log(`     見込みは書いたが、出来事の行を書けなかった: ${ev.error.message}`);
    wrote++;
  }
  if (apply) console.log(`   書いた ${wrote}行`);
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
