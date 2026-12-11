// scripts/audit-aix-five-effect.ts — AIX ツールで判断する5項目（c588b1121・84e8c4825・fa3942fd7）の5本のスイッチを、本番の物件出しの記録に off／on で当てて変わる数を数える（読むだけ・LLM なし・費用 0）
// 2026-12-12 作業員R3（統括役の頼み・夜の確かめ）。段上げの候補を決めるための「効き」と「誤りの見本」:
//   ① EQUIP_WANT_ALIAS_WIDE   お客様の設備の言い方の言い換え → parseEquipmentWants の希望のキーが増える人
//   ② EQUIP_SCORE_TEXT_LOOSE  資料の言い換えを採点の設備にも → お客様が望む設備が「記載なし→○」に上がる物件（直近 N 日の property_pickups）
//   ③ MOVE_IN_SET_AT_HISTORY  入居時期の年の基準を条件を直した日に → parseMoveInWant の「いつまで」が変わる人
//   ④ MOVE_IN_RENT_EARLY_NOTE 入居できる日が入居の始まりより30日以上早い印（0点）→ 印が付く物件
//   ⑤ MOVE_IN_RANGE_API       GET ?id= の move_in_range → 範囲の読める人・読めない人
//   出力は数と見本（会話・お客様の id の頭8字・資料の根拠の語だけ。名前は出さない）
// 実行（夜）: npx tsx --env-file=.env.local scripts/audit-aix-five-effect.ts [--days=30] [--samples=6]
import { createClient } from "@supabase/supabase-js";
import { parseEquipmentWants, parseListingEquipment, type EquipKey } from "../app/lib/listing-equipment";
import { fillLooseEquipment } from "../app/lib/listing-equipment-loose";
import { parseMoveInWant } from "../app/lib/move-in-want";
import { parseListingTerms, moveInAvailableFrom } from "../app/lib/listing-terms";
import { moveInRangeOf } from "../app/lib/move-in-range";
import { MOVE_IN_RENT_EARLY_DAYS } from "../app/lib/property-brain";
import { NO_LINE_TEST_CONVERSATIONS } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Math.max(1, Number(arg("days", "30")) || 30);
const SAMPLES = Math.max(0, Number(arg("samples", "6")) || 6);
const TEST_PC = new Set(NO_LINE_TEST_CONVERSATIONS.map((c) => c.propertyCustomerId));
type Cust = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function withEnv<T>(k: string, v: string, f: () => T): T {
  const old = process.env[k]; process.env[k] = v;
  try { return f(); } finally { if (old === undefined) delete process.env[k]; else process.env[k] = old; }
}
const wantKeys = (c: Cust) => parseEquipmentWants(c as never).wants.filter((w) => w.mode === "must").map((w) => String(w.key));

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const custs: Cust[] = [];
  for (let off = 0; ; off += 500) {
    const { data, error } = await sb.from("property_customers").select("id, created_at, move_in_time, preferences, ng_points, other_requests, additional_conditions, pet, floor_min").order("created_at").range(off, off + 499);
    if (error) throw new Error(error.message);
    custs.push(...((data ?? []) as Cust[]).filter((c) => !TEST_PC.has(c.id)));
    if ((data ?? []).length < 500) break;
  }
  const byId = new Map(custs.map((c) => [c.id, c]));
  const hist = new Map<string, string>();
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("property_condition_history").select("property_customer_id, created_at").eq("changed_field", "move_in_time").order("created_at").range(off, off + 999);
    if (error) throw new Error(error.message);
    for (const h of (data ?? []) as Array<{ property_customer_id: string; created_at: string }>) hist.set(h.property_customer_id, h.created_at); // 古い順＝最後が残る
    if ((data ?? []).length < 1000) break;
  }
  const nowIso = new Date().toISOString();
  const id8 = (s: string) => String(s).slice(0, 8);
  const out: string[] = [];

  // ① 言い換え（お客様の側）
  const alias: string[] = [];
  for (const c of custs) {
    const a = withEnv("EQUIP_WANT_ALIAS_WIDE", "off", () => wantKeys(c)), b = withEnv("EQUIP_WANT_ALIAS_WIDE", "on", () => wantKeys(c));
    const added = b.filter((k) => !a.includes(k)), lost = a.filter((k) => !b.includes(k));
    if (added.length || lost.length) alias.push(`${id8(c.id)} 足す=${added.join(",") || "-"} 消える=${lost.join(",") || "-"}`);
  }
  out.push(`① EQUIP_WANT_ALIAS_WIDE: お客様 ${custs.length}人中 希望のキーが変わる ${alias.length}人（消える ${alias.filter((s) => !s.endsWith("消える=-")).length}人）`, ...alias.slice(0, SAMPLES).map((s) => `   ${s}`));

  // ③ 入居時期の年の基準
  const setAt: string[] = []; let withMove = 0, withHist = 0;
  for (const c of custs) {
    if (!String(c.move_in_time ?? "").trim()) continue; withMove++;
    const h = hist.get(c.id); if (!h) continue; withHist++;
    const a = parseMoveInWant(c.move_in_time, { registeredAt: c.created_at, today: nowIso });
    const b = parseMoveInWant(c.move_in_time, { registeredAt: h, today: nowIso });
    if (a.kind !== b.kind || a.wantBy !== b.wantBy) setAt.push(`${id8(c.id)} 「${String(c.move_in_time).slice(0, 20)}」 作った日 ${String(c.created_at).slice(0, 10)}→${a.kind}/${a.wantBy ?? "-"} ／直した日 ${h.slice(0, 10)}→${b.kind}/${b.wantBy ?? "-"}`);
  }
  out.push(`③ MOVE_IN_SET_AT_HISTORY: 入居時期のある ${withMove}人・直した記録のある ${withHist}人中 読みが変わる ${setAt.length}人`, ...setAt.slice(0, SAMPLES).map((s) => `   ${s}`));

  // ⑤ 範囲の読み
  let rFrom = 0, rUnread = 0, rNone = 0, rUrgent = 0;
  for (const c of custs) {
    if (!String(c.move_in_time ?? "").trim()) continue;
    const r = moveInRangeOf(c.move_in_time, { nowIso, setAtIso: hist.get(c.id) ?? c.created_at });
    if (r.from || r.to) rFrom++; if (r.kind === "unread") rUnread++; if (r.urgency === "undecided") rNone++; if (r.urgency === "urgent") rUrgent++;
  }
  out.push(`⑤ MOVE_IN_RANGE_API: 入居時期のある ${withMove}人中 日の範囲が読める ${rFrom}・急ぎ ${rUrgent}・未定 ${rNone}・読めない（null で元の文）${rUnread}`);

  // ②④ 物件出しの記録（直近 N 日）
  const from = new Date(Date.now() - DAYS * 86400_000).toISOString();
  const pks: Cust[] = [];
  for (let off = 0; ; off += 300) {
    const { data, error } = await sb.from("property_pickups").select("id, created_at, property_customer_id, conversation_id, pdf_text, reason_codes, verdict").gte("created_at", from).not("pdf_text", "is", null).order("created_at").range(off, off + 299);
    if (error) throw new Error(error.message);
    pks.push(...((data ?? []) as Cust[]).filter((p) => byId.has(p.property_customer_id)));
    if ((data ?? []).length < 300) break;
  }
  const wantMemo = new Map<string, string[]>();
  const wantOf = (pc: string) => { if (!wantMemo.has(pc)) wantMemo.set(pc, withEnv("EQUIP_WANT_ALIAS_WIDE", "off", () => wantKeys(byId.get(pc)!))); return wantMemo.get(pc)!; };
  const loose: string[] = []; let looseFilledAny = 0; const looseKeyN = new Map<string, number>();
  const early: string[] = []; let earlyBase = 0;
  for (const p of pks) {
    const c = byId.get(p.property_customer_id)!;
    const eq = parseListingEquipment(p.pdf_text);
    const fl = fillLooseEquipment(eq.items, p.pdf_text);
    if (fl.filled.length) looseFilledAny++;
    const hitWant = fl.filled.filter((k) => wantOf(c.id).includes(k));
    if (hitWant.length) {
      for (const k of hitWant) looseKeyN.set(k, (looseKeyN.get(k) ?? 0) + 1);
      loose.push(`${id8(p.conversation_id ?? c.id)}/${id8(p.id)} 望む設備が○に=${hitWant.join(",")} 根拠=${hitWant.map((k) => `「${String(fl.items[k as EquipKey]?.evidence ?? "").slice(0, 18)}」`).join("")}`);
    }
    const r = moveInRangeOf(c.move_in_time ?? null, { nowIso: p.created_at, setAtIso: c.created_at });
    if (!r.from) continue; earlyBase++;
    const t = parseListingTerms(p.pdf_text, { today: p.created_at });
    const avail = moveInAvailableFrom(t.moveIn, { today: p.created_at });
    if (avail && Date.parse(`${r.from}T00:00:00Z`) - Date.parse(`${avail}T00:00:00Z`) >= MOVE_IN_RENT_EARLY_DAYS * 86_400_000)
      early.push(`${id8(p.conversation_id ?? c.id)}/${id8(p.id)} 希望の始まり ${r.from}（「${String(c.move_in_time).slice(0, 16)}」）・資料の入居できる日 ${avail}（${t.moveIn.kind}・「${String(t.moveIn.raw ?? "").slice(0, 16)}」）・今の札 ${(p.reason_codes ?? []).filter((x: string) => /^MOVE_IN/.test(x)).join(",") || "-"}`);
  }
  out.push(`② EQUIP_SCORE_TEXT_LOOSE: 直近${DAYS}日の物件 ${pks.length}件中 言い換えで○が足される ${looseFilledAny}件・そのうちお客様の望む設備に当たる ${loose.length}件（${[...looseKeyN].map(([k, n]) => `${k} ${n}`).join("・") || "-"}）`, ...loose.slice(0, SAMPLES).map((s) => `   ${s}`));
  out.push(`④ MOVE_IN_RENT_EARLY_NOTE: 入居の始まりが読める物件 ${earlyBase}件中 印が付く ${early.length}件（0点・印だけ）`, ...early.slice(0, SAMPLES).map((s) => `   ${s}`));
  console.log(`=== AIX 5項目の効き（off→on・本番・読むだけ・${nowIso.slice(0, 16)}）===`);
  console.log(out.join("\n"));
}
main().catch((e) => { console.error(e); process.exit(1); });
