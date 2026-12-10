// scripts/audit-aix-target-property.ts — AIX の対象の物件・欄ごとの手入力の数え（2026-12-10 作業員D・竹内さん 12/10 P1 2つ）
//   ① 対象の物件: 過去 N 日の AIX の記録（aix_usage_logs・送った物件名 property_names がある行）ごとに
//      その時の会話（送った時刻より前の発言）とブレインの判断（brain_decision_logs の building_key／room_no・analyzed_msg_ts）から
//      app/lib/aix-target-property.ts の答えを作り、実際に開いた時の先入れ（prefill）と送った物件名（property_names[0]）に比べる。
//      分け: 旧=先入れあり（そのまま／直した）・旧=空 × 新=入る（送った物件と同じ／違う）・新も空
//      ※ お客様が送ってきた物件の候補（customerShared）は画面の材料なので、ここでは発言の文だけで見る（新の入る数は少なめに出る＝控えめ）
//   ② 欄ごとの手入力: prefill（開いた時に入れた欄・そのまま使ったか）と picker_choices（送った時の値）から、
//      欄ごとに「入っていた・そのまま」「入っていたが直した」「空で開いて人が入れた（picker_choices に値がある・先入れ無し）」を数え、
//      空で開いて人が入れた数の多い順に並べる（＝無駄な入力の順位）
//   実行（重い読み・夜だけ 22〜8時 JST）: npx tsx --env-file=.env.local scripts/audit-aix-target-property.ts --days=30 [--list] [--fields]
//   顧客名・本文は出さない（会話は id8・物件名は出す）
import { createClient } from "@supabase/supabase-js";
import { aixTargetProperty } from "../app/lib/aix-target-property";
import { customerTurnOf } from "../app/lib/aix-prefill";
import { extractPropertyLabels } from "../app/lib/action-ledger";
import { propertyBaseName } from "../app/lib/aix-prefill";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const has = (k: string) => process.argv.includes(`--${k}`);
const days = Number(arg("days") ?? 30);
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
if (jstHour >= 8 && jstHour < 22 && !has("force-day")) {
  console.error(`今は JST ${jstHour}時。重い読みは 22〜8時だけ（--force-day は統括役の許しがある時だけ）`);
  process.exit(2);
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

type Row = { id: string; conversation_id: string; aix_type: string; check_pattern: string | null; created_at: string; property_names: string[] | null; prefill: Record<string, { value: string; source: string; kept: boolean; final?: string }> | null; picker_choices: Record<string, unknown> | null };
const NAME_FIELDS = new Set(["aboutPropName", "interiorPropertyName", "checkUnavailablePropName", "exclusivePropName", "otherRoomPropertyName", "moveInPropName", "mgmtGuarantorPropertyName", "checkPropNames0", "viewingPropertyName", "meetingPropertyName", "appPropertyName", "giCards0"]);
const squash = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/[　\s]+/g, "").toLowerCase();
const sameProp = (a: string, b: string) => { const x = squash(propertyBaseName(a)); const y = squash(propertyBaseName(b)); return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x)); };

async function main() {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("aix_usage_logs").select("id,conversation_id,aix_type,check_pattern,created_at,property_names,prefill,picker_choices").gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  console.log(`AIX の記録 ${rows.length}行（${days}日）`);

  // ② 欄ごと
  if (has("fields")) {
    const f = new Map<string, { kept: number; changed: number; manual: number }>();
    const bump = (k: string, w: "kept" | "changed" | "manual") => { const c = f.get(k) ?? { kept: 0, changed: 0, manual: 0 }; c[w]++; f.set(k, c); };
    for (const r of rows) {
      const pre = r.prefill ?? {};
      for (const [k, v] of Object.entries(pre)) bump(k, v.kept ? "kept" : "changed");
      for (const [k, v] of Object.entries(r.picker_choices ?? {})) {
        const filled = Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && String(v).trim() !== "" && v !== false;
        if (filled && !(k in pre)) bump(`${r.aix_type}.${k}`, "manual");
      }
      if ((r.property_names ?? []).length && !Object.keys(pre).some((k) => NAME_FIELDS.has(k))) bump(`${r.aix_type}.物件名`, "manual");
    }
    const list = [...f.entries()].sort((a, b) => b[1].manual - a[1].manual || b[1].changed - a[1].changed);
    console.log("\n② 欄ごと（空で開いて人が入れた数の多い順）  欄 | 空→人が入れた | 先入れ→直した | 先入れ→そのまま");
    for (const [k, c] of list.slice(0, 40)) console.log(`  ${k} | ${c.manual} | ${c.changed} | ${c.kept}`);
  }

  // ① 対象の物件
  const target = rows.filter((r) => (r.property_names ?? []).length > 0);
  const convIds = [...new Set(target.map((r) => r.conversation_id))];
  const tally: Record<string, number> = {};
  const listOut: string[] = [];
  const add = (k: string, line?: string) => { tally[k] = (tally[k] ?? 0) + 1; if (line && has("list")) listOut.push(`${k}\t${line}`); };
  for (const cid of convIds) {
    const { data: msgs } = await sb.from("messages").select("sender,text,created_at").eq("conversation_id", cid).order("created_at").limit(3000);
    const { data: decs } = await sb.from("brain_decision_logs").select("building_key,room_no,analyzed_msg_ts,created_at").eq("conversation_id", cid).order("created_at").limit(3000);
    for (const r of target.filter((x) => x.conversation_id === cid)) {
      const t = Date.parse(r.created_at);
      const before = (msgs ?? []).filter((m) => Date.parse(m.created_at) < t).slice(-40).map((m) => ({ sender: m.sender as string, text: (m.text ?? "") as string, rawCreatedAt: m.created_at as string }));
      const dec = [...(decs ?? [])].reverse().find((d) => Date.parse(d.created_at) < t) ?? null;
      const turn = customerTurnOf(before);
      const staffSent: string[] = [];
      for (const m of [...before].reverse()) { if (m.sender === "customer") continue; for (const n of extractPropertyLabels(m.text)) if (!staffSent.includes(n)) staffSent.push(n); }
      const pre = r.prefill ?? {};
      const pickup = Object.values(pre).filter((v) => v.source === "pickup").map((v) => v.value);
      const ans = aixTargetProperty({
        pickupNames: pickup, staffSent, customerTurnText: turn.map((m) => m.text).join("\n"),
        brain: dec?.building_key ? { buildingKey: dec.building_key, roomNo: dec.room_no, analyzedMsgTs: dec.analyzed_msg_ts } : null,
        latestCustomerAt: [...before].reverse().find((m) => m.sender === "customer")?.rawCreatedAt ?? null,
        customerTexts: before.filter((m) => m.sender === "customer").map((m) => m.text),
      });
      const sent = r.property_names![0];
      const oldF = Object.entries(pre).find(([k]) => NAME_FIELDS.has(k))?.[1] ?? null;
      const label = `${r.aix_type}/${r.check_pattern ?? "-"}\t${cid.slice(0, 8)}\t${r.id.slice(0, 8)}\t送った=${sent}\t新=${ans?.value ?? "空"}(${ans?.source ?? "-"})`;
      if (oldF) add(oldF.kept ? "旧=先入れ→そのまま" : "旧=先入れ→直した", label);
      else if (!ans) add("旧=空・新=空", label);
      else add(sameProp(ans.value, sent) ? `旧=空・新=入る→送った物件と同じ（${ans.source}）` : `旧=空・新=入る→送った物件と違う（${ans.source}）`, label);
    }
  }
  console.log(`\n① 対象の物件（送った物件名がある ${target.length}行・会話 ${convIds.length}）`);
  for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
  if (has("list")) { console.log("\n--list（違う・同じの行）"); for (const l of listOut.filter((x) => x.startsWith("旧=空・新=入る"))) console.log("  " + l); }
}
main().catch((e) => { console.error(e); process.exit(1); });
