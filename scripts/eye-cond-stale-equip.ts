// scripts/eye-cond-stale-equip.ts — 直す順5の目読み（読むだけ・1人ずつ id を指定・LLM なし）
// 2026-12-11 作業員F（統括役）: audit-condition-layers の「古い恐れ」「設備:②あり③に無い」「築年:②あり③空」の誤検知を割る。
// 使い方: npx tsx --env-file=.env.local scripts/eye-cond-stale-equip.ts --kind=stale|equip|age --ids=36bb96d9,37677382
// 伏せ: お客様の文は maskPII＋「〇〇さん/様」を伏せる。会話 id は頭8字だけ。
import { createClient } from "@supabase/supabase-js";
import { maskPII } from "../app/lib/pii-mask";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const KIND = arg("kind", "stale");
const IDS = arg("ids", "").split(",").filter(Boolean);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const mask = (s: unknown) => maskPII(String(s ?? "").replace(/[^\s、。！!？?]{1,8}(さん|様|くん|ちゃん)/g, "〇〇$1")).replace(/\s+/g, " ");
const nrm = (s: unknown) => String(s ?? "").normalize("NFKC");
const COND_RE = /\d+(\.\d+)?万|[1-4]\s*(LDK|DK|K)|ワンルーム|築|\d+階|ペット|駅|区で|エリア|徒歩\d+分/;
const FORM_RE = /記入欄|緊急連絡|生年月日|現住所|フリガナ|携帯番号|勤務先/;

(async () => {
  for (const id8 of IDS) {
    const { data: cs } = await sb.from("conversations").select("id, property_customer_id, status").gte("id", `${id8}-0000-0000-0000-000000000000`).lte("id", `${id8}-ffff-ffff-ffff-ffffffffffff`).limit(1);
    const c = cs?.[0]; if (!c?.property_customer_id) { console.log(`=== ${id8}: 会話か客が無い`); continue; }
    const { data: p } = await sb.from("property_customers").select("building_age, preferences, other_requests, ng_points, rent_max, floor_plan, desired_area, walk_minutes, floor_min, pet, created_at, updated_at, ai_summary_json").eq("id", c.property_customer_id).maybeSingle();
    if (!p) continue;
    const req = ((p.ai_summary_json as { requirements?: string[] } | null)?.requirements ?? []).map(nrm);
    console.log(`\n=== ${id8}（${c.status ?? "-"}・客の行 作成 ${String(p.created_at).slice(0, 10)}）`);
    if (KIND === "stale") {
      const { data: h } = await sb.from("property_condition_history").select("changed_field, new_value, created_at").eq("property_customer_id", c.property_customer_id).order("created_at", { ascending: false }).limit(6);
      const lw = h?.[0]?.created_at ? Date.parse(h[0].created_at) : 0;
      console.log(`  履歴: ${(h ?? []).map((x) => `${String(x.created_at).slice(5, 16)} ${x.changed_field}=${mask(x.new_value).slice(0, 30)}`).join(" | ") || "なし"}`);
      console.log(`  列: 家賃〜${p.rent_max ?? "-"} 間=${mask(p.floor_plan) || "-"} 地=${mask(p.desired_area).slice(0, 40) || "-"} 築=${p.building_age ?? "-"} 徒=${p.walk_minutes ?? "-"} 階=${p.floor_min ?? "-"} ペ=${p.pet ?? "-"}`);
      const { data: ms } = await sb.from("messages").select("text, created_at").eq("conversation_id", c.id).eq("sender", "customer").order("created_at", { ascending: false }).limit(40);
      const late = (ms ?? []).filter((m) => Date.parse(m.created_at) > lw + 3600_000 && COND_RE.test(nrm(m.text)) && !/https?:\/\//.test(m.text ?? "") && !FORM_RE.test(m.text ?? "")).reverse();
      for (const m of late.slice(-5)) console.log(`  後の発言 ${String(m.created_at).slice(5, 16)}: ${mask(m.text).slice(0, 110)}`);
    } else {
      const words = KIND === "age" ? req.filter((r) => /築|新築/.test(r)) : req.filter((r) => /バス|トイレ|洗面|オートロック|口|宅配|洗濯|エアコン|駐車|駐輪|ネット|浴室|追い焚|追焚|独立|設備/.test(r));
      console.log(`  ②要約: ${words.map((w) => mask(w).slice(0, 70)).join(" / ") || "(当たる行なし)"}`);
      console.log(`  ③列: 築=${p.building_age ?? "-"} 希望=${mask(p.preferences).slice(0, 80) || "-"} その他=${mask(p.other_requests).slice(0, 80) || "-"} NG=${mask(p.ng_points).slice(0, 40) || "-"}`);
      const { data: ms } = await sb.from("messages").select("text, created_at").eq("conversation_id", c.id).eq("sender", "customer").order("created_at", { ascending: false }).limit(60);
      const re = KIND === "age" ? /築|新築|新しめ|新しい/ : /バス|トイレ|洗面|オートロック|コンロ|口|宅配|洗濯|エアコン|駐車|駐輪|ネット|浴室|追い焚|追焚|独立/;
      for (const m of (ms ?? []).filter((m) => re.test(nrm(m.text)) && !FORM_RE.test(m.text ?? "")).reverse().slice(-4)) console.log(`  ①発言 ${String(m.created_at).slice(5, 16)}: ${mask(m.text).slice(0, 110)}`);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
})();
