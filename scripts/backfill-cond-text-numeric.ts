// scripts/backfill-cond-text-numeric.ts — 文字の列（other_requests・preferences）に入ったのに数の列に入らなかった条件の過去分の埋め（COND_TEXT_NUMERIC_FILL の過去分）
// 2026-12-09 作業員F（統括役の頼み）。作り方は app/lib/cond-text-numeric.numericFromText と同じ（築浅→10・築〇年以内・〇万以内→rent_max・〇㎡以上→floor_area_min。〇畳・広めは値にしない＝一覧の要確認だけ）。
//   新しい方だけ: その言い方が文字の列に足された時刻（条件の履歴で、その区切りが初めて new_value に出た行）が、数の列の最後の変更（履歴）より新しい時だけ書く。
//   足された時刻が履歴に無い物は書かない（時刻不明として一覧に出す）。数の列の最後の変更が人の直し（screen_edit）より古い言い足しは書かない。
//   --list（既定・書かない）／--apply（書く・property_condition_history に書き手 text_numeric_backfill で残す）。22時〜翌8時（JST）だけ流す。
// 使い方: npx tsx --env-file=.env.local scripts/backfill-cond-text-numeric.ts [--list] [--apply] [--days=180]
import { createClient } from "@supabase/supabase-js";
import { numericFromText } from "../app/lib/cond-text-numeric";
import { recordConditionHistory } from "../app/lib/condition-history";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const APPLY = process.argv.includes("--apply");
const days = Number(arg("days", "180"));
const hourJst = (new Date().getUTCHours() + 9) % 24;
if (hourJst >= 8 && hourJst < 22) { console.error(`22時〜翌8時（JST）だけ流す（今 ${hourJst}時）`); process.exit(1); }
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
type Pc = { id: string; customer_name: string | null; other_requests: string | null; preferences: string | null; building_age: number | null; rent_max: number | null; floor_area_min: number | null; updated_at: string };
type Hist = { changed_field: string; old_value: string | null; new_value: string | null; created_at: string; source_message_id: string | null };

async function main() {
  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 本番と同じ段（rollout_overrides）で読む。表が読めない・env と表が食い違う時は止める
  enterSwitchStage((await useProdStages({ label: "backfill-cond-text-numeric", strict: true })).ctx!);
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const rows: Pc[] = [];
  const seen = new Set<string>();
  for (const pat of ["%築浅%", "%新しめ%", "%築%年以内%", "%万以内%", "%万まで%", "%万程度%", "%㎡以上%", "%平米以上%", "%畳%", "%帖%", "%広め%"]) {
    for (const col of ["other_requests", "preferences"]) {
      const { data, error } = await sb.from("property_customers").select("id, customer_name, other_requests, preferences, building_age, rent_max, floor_area_min, updated_at").gte("updated_at", since).ilike(col, pat).limit(1000);
      if (error) throw error;
      for (const r of (data ?? []) as Pc[]) if (!seen.has(r.id)) { seen.add(r.id); rows.push(r); }
    }
  }
  let write = 0, skipOld = 0, skipUnknown = 0, pendingN = 0;
  for (const pc of rows) {
    const text = [pc.other_requests, pc.preferences].filter(Boolean).join("・");
    const r = numericFromText(text);
    if (r.pending.length) { pendingN++; console.log(`要確認 ${pc.id.slice(0, 8)} ${r.pending.map((p) => `${p.kind === "size_jo" ? `畳（約${p.candidateM2}㎡の部屋）` : "広め（数なし）"}`).join("・")}`); }
    const cand = Object.entries(r.updates).filter(([k, v]) => Number((pc as unknown as Record<string, unknown>)[k]) !== v);
    if (!cand.length) continue;
    const { data: h } = await sb.from("property_condition_history").select("changed_field, old_value, new_value, created_at, source_message_id").eq("property_customer_id", pc.id).order("created_at", { ascending: true });
    const hist = (h ?? []) as Hist[];
    const updates: Record<string, number> = {};
    for (const [k, v] of cand) {
      const ev = r.evidence[k] ?? "";
      const addedAt = hist.find((x) => ["other_requests", "preferences"].includes(x.changed_field) && String(x.new_value ?? "").includes(ev) && !String(x.old_value ?? "").includes(ev))?.created_at ?? null;
      const lastNum = [...hist].reverse().find((x) => x.changed_field === k) ?? null;
      const cur = (pc as unknown as Record<string, unknown>)[k];
      const line = `${pc.id.slice(0, 8)} ${k}: ${cur ?? "空"} → ${v}（言い足し ${addedAt?.slice(0, 16) ?? "時刻不明"}・数の列の最後 ${lastNum ? `${lastNum.created_at.slice(0, 16)} ${String(lastNum.source_message_id ?? "").split(":")[0] || "-"}` : "履歴なし"}）`;
      if (!addedAt) { skipUnknown++; console.log(`書かない（時刻不明） ${line}`); continue; }
      if (lastNum && lastNum.created_at >= addedAt) { skipOld++; console.log(`書かない（数の列の方が新しい） ${line}`); continue; }
      updates[k] = v;
      console.log(`${APPLY ? "書く" : "書く案"} ${line}`);
    }
    if (!Object.keys(updates).length) continue;
    write++;
    if (APPLY) {
      const { error } = await sb.from("property_customers").update(updates).eq("id", pc.id);
      if (error) { console.warn(`失敗 ${pc.id.slice(0, 8)}: ${error.message}`); continue; }
      await recordConditionHistory(sb, pc.id, pc as unknown as Record<string, unknown>, updates, "text_numeric_backfill");
    }
  }
  console.log(`\n対象の行 ${rows.length} → ${APPLY ? "書いた" : "書く案"} ${write}行・書かない（数の列の方が新しい）${skipOld}・書かない（時刻不明）${skipUnknown}・要確認（畳・広め）${pendingN}行`);
}
main().catch((e) => { console.error(e); process.exit(1); });
