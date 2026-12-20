// scripts/audit-pickup-spec-drift.ts — #820 PICKUP_SPEC_SHARED の値打ちを LLM なしで測る（読むだけ・書かない・作業員W3・2026-12-15・統括役の選び (b)）
//
// 何を測るか: 【物件ピックアップした】は「探す命令を積んだ時の条件」で探し、2通目の文（aix-template-generate）は「文を作った時の条件」で書く。
//   PICKUP_SPEC_SHARED は文を探した時の1枚に揃える。その値打ち＝探した時と文を作った時で条件の欄がずれた回の数。
//   本番 12/15 の軽い読み: aix の探す命令 30日 26本・今回だけの上書き（search_override）0本＝上書きの側の値打ちは今は無い。残りは「鮮度」（命令の後に P4・橋・フォームが書いた）。
// やり方（1本ずつ・LLM 0）:
//   ① automation_commands（payload.source=aix・aix_action=property_send・N日）→ 会話 → お客様の行（今の値）
//   ② property_condition_history で「命令の時の行」と「文を作った時の行」を戻す（今の値から、その時刻より後の書き込みを古い順に old_value へ戻す）
//   ③ 文を作った時刻＝その会話の aix_generate_log（source=aix-template-generate・action property_send・命令の後 48時間の最初の1行）。無ければ命令の後のスタッフの最初の通
//   ④ 探した時の1枚（buildPickupSearchSpec・上書きは命令の payload）と、文を作った時の行の文（specConditionsText）を欄ごとに比べる
//   ⑤ 書けた文（generated_text）と送った文（スタッフの通）に specTextMismatch（家賃の上限・間取りが探した条件と違う）を当てる
// 出す物: 命令の数・上書きの数・ずれた回と欄ごとの数・文の食い違い（AI の文／送った文）・例（会話 id の頭8字・欄の名前だけ。お客様の字は出さない）
// 重い読み（30日の命令・履歴・生成の記録）＝ 22時より後か 8時より前だけ。
//   ⑥ 試験の網（app/lib/exam-test-snapshot）は1枚を通さない（aix-template-generate が automation_commands を直に読む）＝夜の試験では on と off の入力が同じになる。だから先にこの当てで値打ちを測る
// 使い方: npx tsx --env-file=.env.local scripts/audit-pickup-spec-drift.ts [--days=30] [--show=10] [--json=<出力先>]
//         npx tsx scripts/audit-pickup-spec-drift.ts --self-test（DB なし・戻しの計算の点検）
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { buildPickupSearchSpec, effectiveConditions, specTextMismatch, type SpecRow } from "../app/lib/pickup-search-spec";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

/** 文と探す条件に効く欄（pickup-search-spec の 1枚と同じ欄） */
export const SPEC_FIELDS = ["desired_area", "area_mode", "floor_plan", "rent_max", "rent_min", "walk_minutes", "building_age", "floor_area_min", "pet", "move_in_time", "preferences", "ng_points", "other_requests"] as const;
type Hist = { changed_field: string; old_value: string | null; new_value: string | null; created_at: string; source_message_id?: string | null };
const NUM = new Set(["rent_max", "rent_min", "walk_minutes", "building_age", "floor_area_min"]);
const back = (f: string, v: string | null): unknown => (v == null || v === "" ? null : NUM.has(f) ? Number(v) : f === "pet" ? v === "true" : v);

/** 今の行から、atIso より後の書き込みを新しい順に old_value へ戻す＝その時刻の行（純関数） */
export function rowAt(current: Record<string, unknown>, history: ReadonlyArray<Hist>, atIso: string): Record<string, unknown> {
  const out: Record<string, unknown> = { ...current };
  const later = history.filter((h) => h.created_at > atIso && (SPEC_FIELDS as ReadonlyArray<string>).includes(h.changed_field)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  for (const h of later) out[h.changed_field] = back(h.changed_field, h.old_value);
  return out;
}
/** 2つの行で文に出る欄の違い（specConditionsText の行ごと） */
export function specFieldDiff(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const ea = effectiveConditions(a as SpecRow, null), eb = effectiveConditions(b as SpecRow, null);
  return (["desired_area", "floor_plan", "rent_max", "rent_min", "walk_minutes", "building_age", "floor_area_min", "pet", "move_in_time", "preferences", "ng_points", "other_requests"] as const)
    .filter((k) => String((ea as Record<string, unknown>)[k] ?? "") !== String((eb as Record<string, unknown>)[k] ?? ""));
}

function selfTest() {
  const cur = { floor_plan: "1LDK", rent_max: 90000, desired_area: "梅田" };
  const h: Hist[] = [
    { changed_field: "floor_plan", old_value: "1K", new_value: "1DK", created_at: "2026-12-01T01:00:00Z" },
    { changed_field: "floor_plan", old_value: "1DK", new_value: "1LDK", created_at: "2026-12-02T01:00:00Z" },
    { changed_field: "rent_max", old_value: "80000", new_value: "90000", created_at: "2026-12-03T01:00:00Z" },
  ];
  assert.deepEqual(rowAt(cur, h, "2026-12-04T00:00:00Z"), cur);
  assert.deepEqual(rowAt(cur, h, "2026-12-02T12:00:00Z"), { ...cur, rent_max: 80000 });
  assert.deepEqual(rowAt(cur, h, "2026-12-01T12:00:00Z"), { ...cur, floor_plan: "1DK", rent_max: 80000 });
  assert.deepEqual(rowAt(cur, h, "2026-11-30T00:00:00Z"), { ...cur, floor_plan: "1K", rent_max: 80000 });
  assert.deepEqual(specFieldDiff(rowAt(cur, h, "2026-12-01T12:00:00Z"), cur), ["floor_plan", "rent_max"]);
  assert.deepEqual(specFieldDiff(cur, cur), []);
  console.log("self-test ok 6");
}

(async () => {
  if (argv.includes("--self-test")) { selfTest(); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const days = Number(arg("days", "30")), SHOW = Number(arg("show", "10"));
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data: cmds, error } = await sb.from("automation_commands").select("id,created_at,payload").gte("created_at", since).eq("payload->>source", "aix").order("created_at").limit(2000);
  if (error) throw error;
  const rows = ((cmds ?? []) as Array<{ id: string; created_at: string; payload: Record<string, unknown> | null }>).filter((c) => (c.payload?.aix_action ?? "property_send") === "property_send" && c.payload?.conversation_id);
  const PC_COLS = `id,${SPEC_FIELDS.join(",")}`;
  let withOverride = 0, noPc = 0, noText = 0, drifted = 0, genMis = 0, sentMis = 0;
  const byField: Record<string, number> = {}, byWriter: Record<string, number> = {};
  const examples: string[] = [], out: unknown[] = [];
  for (const c of rows) {
    const conv = String(c.payload!.conversation_id);
    if (c.payload?.search_override) withOverride++;
    const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", conv).maybeSingle();
    const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id;
    if (!pcId) { noPc++; continue; }
    const [{ data: pc }, { data: hist }, { data: gen }, { data: staff }] = await Promise.all([
      sb.from("property_customers").select(PC_COLS).eq("id", pcId).maybeSingle(),
      sb.from("property_condition_history").select("changed_field,old_value,new_value,created_at,source_message_id").eq("property_customer_id", pcId).gte("created_at", new Date(Date.parse(c.created_at) - 30 * 864e5).toISOString()).order("created_at").limit(500),
      sb.from("aix_generate_log").select("created_at,generated_text,action_type,conditions_snapshot").eq("conversation_id", conv).eq("action_type", "property_send").gte("created_at", c.created_at).lte("created_at", new Date(Date.parse(c.created_at) + 48 * 3600e3).toISOString()).order("created_at").limit(5),
      sb.from("messages").select("text,created_at").eq("conversation_id", conv).eq("sender", "staff").gt("created_at", c.created_at).order("created_at").limit(3),
    ]);
    if (!pc) { noPc++; continue; }
    const g = ((gen ?? []) as Array<{ created_at: string; generated_text: string | null; conditions_snapshot: { source?: string } | null }>).find((x) => x.conditions_snapshot?.source === "aix-template-generate") ?? null;
    const sent = ((staff ?? []) as Array<{ text: string | null; created_at: string }>).find((m) => (m.text ?? "").length > 20) ?? null;
    const genAt = g?.created_at ?? sent?.created_at ?? null;
    if (!genAt) { noText++; continue; }
    const H = (hist ?? []) as Hist[];
    const atCmd = rowAt(pc as unknown as Record<string, unknown>, H, c.created_at), atGen = rowAt(pc as unknown as Record<string, unknown>, H, genAt);
    const spec = buildPickupSearchSpec({ customerId: pcId, row: atCmd as SpecRow, override: (c.payload?.search_override ?? null) as never, history: H.filter((h) => h.created_at <= c.created_at) as never, nowIso: c.created_at });
    const diff = specFieldDiff(atCmd, atGen);
    const mg = g?.generated_text ? specTextMismatch(spec, g.generated_text) : [];
    const ms = sent?.text ? specTextMismatch(spec, sent.text) : [];
    if (diff.length) drifted++;
    for (const f of diff) byField[f] = (byField[f] ?? 0) + 1;
    for (const h of H.filter((x) => x.created_at > c.created_at && x.created_at <= genAt)) { const w = String(h.source_message_id ?? "null").split(":")[0]; byWriter[w] = (byWriter[w] ?? 0) + 1; }
    if (mg.length) genMis++; if (ms.length) sentMis++;
    const row = { conv8: conv.slice(0, 8), cmdAt: c.created_at, genAt, override: !!c.payload?.search_override, drift: diff, genMismatch: mg, sentMismatch: ms, contested: spec.contested.map((x) => `${x.field}:${x.writers.join(">")}`) };
    out.push(row);
    if ((diff.length || mg.length || ms.length) && examples.length < SHOW) examples.push(`  ${row.conv8} 命令 ${c.created_at.slice(5, 16)}→文 ${genAt.slice(5, 16)}: ずれ[${diff.join(",")}] AIの文[${mg.join(",")}] 送った文[${ms.join(",")}]${row.contested.length ? ` 取り合い[${row.contested.join(",")}]` : ""}`);
  }
  console.log(`■ #820 探した条件と文の条件のずれ（LLM 0・${days}日・書かない）: aix の探す命令 ${rows.length}本（今回だけの上書き ${withOverride}）`);
  console.log(`  比べた ${rows.length - noPc - noText}本（お客様の行なし ${noPc}・文の時刻なし ${noText}）`);
  console.log(`  命令の後・文の前に条件が変わった回 ${drifted}本／欄ごと: ${Object.entries(byField).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  その間の書き手: ${Object.entries(byWriter).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  文が探した条件と違う（家賃の上限・間取り）: AI の文 ${genMis}本・送った文 ${sentMis}本`);
  if (examples.length) console.log(examples.join("\n"));
  console.log("  読み方: ずれ0・食い違い0なら PICKUP_SPEC_SHARED の値打ちは今は無い（試験は積まない）。ずれがあれば、その回の会話で文の条件が古い／新しいどちらが正しいかを目で読む");
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), days, n: rows.length, withOverride, noPc, noText, drifted, byField, byWriter, genMis, sentMis, rows: out }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
