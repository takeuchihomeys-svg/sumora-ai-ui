// scripts/audit-aix-pickup-text.ts — AIX【物件ピックアップした】【物件オススメ】の文の材料が、竹内さん（とスタッフ）の送った文の事実を載せているか（LLM 0・DB 0）
//   2026-12-02 夜 作業員C（統括役の頼み）: 束 .claude/exam-cache/aix-pickup-text-set.json（37件）の各件で、A の部品
//   （pickup-tiers-reason の condWordsNote・areaAnchorNote・tiersReasonGuidance と、pickup-search-spec の PICKUP_SPEC_TIERS の1枚の段の1行）を
//   off（今の材料＝探す条件の1枚の文だけ）と on（＋段の1行・元の字・エリアの基準・第二の段の理由・足した場所・物件と段）で作り、
//   正解の部品（pickup/expanded/appeal/fit/caveat/closing）の事実の言葉が材料に載っている率と、入れない事（ng）に触れる数を数える。
//   writer 別（竹内さん／従業員）・第二の段の有無で分けて出す。試験は積まない（材料の載り方だけ）。
//   使い方: npx tsx scripts/audit-aix-pickup-text.ts [--set=<path>] [--raw=<aixset-raw.json>] [--cond=<condition-read-set.json>] [--root=<exam-cache>] [--show]
//   --raw は束を作った時の条件の列の写し（無ければ元の27件は条件の文だけで段を作る）
//   2026-12-03: --ledger=<.claude/exam-cache/ledger-facts-set-1203.json>＝売上サポの行が無い物件オススメで、台帳の設備の行の事実の行（AIX_PROPERTY_FACTS_LEDGER）が送った文の設備をどれだけ載せるか（off 0% → on）。束は scripts/exam-ledger-facts-set.ts で作る
import { readFileSync, existsSync } from "node:fs";
import { buildConditionTiers, type ConditionTiers } from "../app/lib/condition-tiers";
import { analyzeSumoraForm } from "../app/lib/condition-format";
import { condWordsNote, areaAnchorNote, tiersReasonGuidance, tierTwoUsed, areaExtraNote, tierFitSummary } from "../app/lib/pickup-tiers-reason";
import { specTiersOf, effectiveConditions, specConditionsText } from "../app/lib/pickup-search-spec";
import { examCacheRoot } from "./lib/llm-cassette";
import { ledgerFactsNote } from "../app/lib/property-facts-line";
import { equipmentWords } from "../app/lib/candidate-facts";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const root = arg("root", examCacheRoot());
const set = JSON.parse(readFileSync(arg("set", `${root}/aix-pickup-text-set.json`), "utf8")) as { items: any[] };
// 条件の列（property_customers の値）: 元の27件は束を作った時の写し（aixset-raw）、足した10件は条件の束の toolFields
const rawP = arg("raw", ""), condP = arg("cond", `${root}/condition-read-set.json`);
const rawFields = new Map<string, any>();
if (rawP && existsSync(rawP)) for (const r of JSON.parse(readFileSync(rawP, "utf8")) as any[]) if (r.fields) rawFields.set(`${r.kind}|${r.conv8}`, r.fields);
const condFields = new Map<string, any>();
if (existsSync(condP)) for (const c of (JSON.parse(readFileSync(condP, "utf8")) as { items: any[] }).items) condFields.set(c.id, c.toolFields);

const N = (s: string) => String(s ?? "").normalize("NFKC");
const PLAN_RE = /[1-4](?:SLDK|LDK|SDK|DK|K)|1R|ワンルーム/g;
/** 正解の部品から「事実の言葉」を取り出す（エリアの地名・間取り・金額・設備の言葉・理由の言葉） */
function factsOf(part: string | null, kind: string): string[] {
  if (!part) return [];
  const t = N(part);
  const out = new Set<string>();
  for (const m of t.match(PLAN_RE) ?? []) out.add(m.toUpperCase());
  for (const m of t.match(/\d{1,3}(?:\.\d)?万円?|\d{2,3},\d{3}円/g) ?? []) out.add(m.replace(/円$/, ""));
  const KEY = /オートロック|ペット|敷金|礼金|バス・?トイレ別|風呂トイレ別|2階以上|独立洗面|カウンターキッチン|家具|家電|築浅|新築|駐車場|宅配|浴室乾燥|インターネット|退去予定|フリーレント|審査|保証会社|洋室|帖/g;
  for (const m of t.match(KEY) ?? []) out.add(m);
  if (kind === "area") for (const w of t.replace(/(周辺全域|沿線全域|エリア全域|全域|圏内|周辺|エリア|から)/g, "").split(/[・、\s]/).map((x) => x.trim()).filter((x) => x.length >= 2 && x.length <= 10)) out.add(w);
  if (kind === "expanded") for (const m of t.match(/少な|絞|広げ|併せ|含め|募集はござ|募集にでて|出ていない|ございません/g) ?? []) out.add(m);
  return [...out];
}
function hit(facts: string[], material: string): number { const m = N(material).toUpperCase(); return facts.filter((f) => m.includes(N(f).toUpperCase())).length; }
/** 入れない事に触れる行の数（駅名を5つ以上並べた行・条件を5つ以上詰めた行） */
function ngTouches(material: string): number {
  return N(material).split(/\n| \/ /).filter((l) => (l.match(/・/g)?.length ?? 0) >= 4 || (l.match(/駅/g)?.length ?? 0) >= 5).length;
}

type Row = { id: string; writer: string; tiers2: boolean; kind: string; facts: number; off: number; on: number; ngOff: number; ngOn: number; partsOff: Record<string, [number, number]>; partsOn: Record<string, [number, number]> };
// 2026-12-03 作業員C（統括役の頼み・AIX_PROPERTY_FACTS_LEDGER）: --ledger=<束> の時は、売上サポの行が無い物件オススメで、台帳の設備の行（写し）から作る事実の行（ledgerFactsNote）が
//   送った文の設備の言葉（equipmentWords でそろえた設備・家具家電などの語）をどれだけ載せるかを off（材料なし）→ on で数える。数字・名前は見ない
if (arg("ledger")) {
  const lset = JSON.parse(readFileSync(arg("ledger"), "utf8")) as { items: Array<{ id: string; conv8: string; eqLines: string[]; sentText: string }> };
  let tot = 0, hitOn = 0, withAny = 0, extra = 0;
  for (const it of lset.items) {
    const truth = [...new Set(equipmentWords(it.sentText))];
    const note = ledgerFactsNote({ lines: it.eqLines }, false, { AIX_PROPERTY_FACTS_LEDGER: "on" });
    const mat = new Set(equipmentWords(note));
    const h = truth.filter((w) => mat.has(w));
    tot += truth.length; hitOn += h.length; if (truth.length) withAny++; extra += [...mat].filter((w) => !truth.includes(w)).length;
    if (process.argv.includes("--show")) console.log(`${it.id} ${it.conv8} 正解の設備 ${truth.length}・載る ${h.length}（${h.join("/")}）・抜け [${truth.filter((w) => !mat.has(w)).join("/")}]`);
  }
  console.log(`台帳の設備の行 ${lset.items.length}件（送った文に設備の言葉がある ${withAny}件・言葉 ${tot}）: 載る率 off 0.0% → on ${tot ? (100 * hitOn / tot).toFixed(1) : "-"}%（${hitOn}/${tot}）・材料にあって文に無い設備 ${extra}語`);
  process.exit(0);
}
const rows: Row[] = [];
for (const it of set.items) {
  const form = it.condText ? analyzeSumoraForm(it.condText).values ?? null : null;
  const cols = it.condSetId ? condFields.get(it.condSetId) : rawFields.get(`${it.kind}|${it.conv8}`);
  const t: ConditionTiers | null = buildConditionTiers({ form: form && Object.keys(form).length ? form : null, columns: cols ?? null, texts: it.condText ? [it.condText] : [] } as never);
  const offText = specConditionsText(effectiveConditions((cols ?? null) as never, null));
  const plans = [...new Set((N(`${it.staffText} ${it.staffText2 ?? ""}`).toUpperCase().match(PLAN_RE) ?? []))];
  const wards = (N(`${it.staffText}`).match(/[^\s・、]{1,4}区/g) ?? []);
  const tierLine = specTiersOf(t)?.line ?? "";
  const onText = [offText, tierLine, condWordsNote(t), areaAnchorNote(t), tiersReasonGuidance(tierTwoUsed(t, plans)), areaExtraNote(t, wards), tierFitSummary(t, plans)].filter(Boolean).join("\n");
  const p = it.truth.parts;
  const parts: Record<string, string | null> = it.kind === "pickup"
    ? { area: p.pickup?.area_phrase ?? null, pickup: p.pickup?.text ?? null, expanded: p.expanded, appeal: p.appeal, closing: p.closing }
    : { lead: p.lead, caveat: p.caveat, appeal: [...(p.appeal?.card_points ?? []), p.appeal?.text ?? ""].join(" "), fit: p.fit, closing: p.closing };
  const partsOff: Row["partsOff"] = {}, partsOn: Row["partsOn"] = {};
  let facts = 0, off = 0, on = 0;
  for (const [k, v] of Object.entries(parts)) {
    const fs = factsOf(v, k);
    if (!fs.length) continue;
    const a = hit(fs, offText), b = hit(fs, onText);
    partsOff[k] = [a, fs.length]; partsOn[k] = [b, fs.length]; facts += fs.length; off += a; on += b;
  }
  rows.push({ id: it.id, writer: String(it.writer ?? "takeuchi/device").split("/")[0], tiers2: (t?.tiers?.length ?? 0) >= 2, kind: it.kind, facts, off, on, ngOff: ngTouches(offText), ngOn: ngTouches(onText), partsOff, partsOn });
  if (process.argv.includes("--show")) console.log(it.id, it.kind, "off:", offText.slice(0, 80), "| on+:", onText.slice(offText.length, offText.length + 160).replace(/\n/g, " ⏎ "));
}
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
function line(label: string, rs: Row[]) {
  const f = rs.reduce((s, r) => s + r.facts, 0), a = rs.reduce((s, r) => s + r.off, 0), b = rs.reduce((s, r) => s + r.on, 0);
  const ngA = rs.reduce((s, r) => s + r.ngOff, 0), ngB = rs.reduce((s, r) => s + r.ngOn, 0);
  console.log(`  ${label.padEnd(22)} 件 ${String(rs.length).padStart(2)}  事実 ${String(f).padStart(3)}  載る off ${a}（${pct(a, f)}）→ on ${b}（${pct(b, f)}）  ng に触れる行 off ${ngA} → on ${ngB}`);
}
console.log(`AIX の文の材料の載り方（束 ${rows.length}件・LLM 0・DB 0）`);
line("全体", rows);
line("竹内さん", rows.filter((r) => r.writer === "takeuchi"));
line("従業員", rows.filter((r) => r.writer === "employee"));
line("第二の段あり", rows.filter((r) => r.tiers2));
line("第二の段なし", rows.filter((r) => !r.tiers2));
line("物件ピックアップした", rows.filter((r) => r.kind === "pickup"));
line("物件オススメ", rows.filter((r) => r.kind === "recommend"));
console.log("部品ごと（off → on・載った事実／事実）:");
const keys = [...new Set(rows.flatMap((r) => Object.keys(r.partsOn)))];
for (const k of keys) {
  const a = rows.reduce((s, r) => s + (r.partsOff[k]?.[0] ?? 0), 0), b = rows.reduce((s, r) => s + (r.partsOn[k]?.[0] ?? 0), 0), n = rows.reduce((s, r) => s + (r.partsOn[k]?.[1] ?? 0), 0);
  console.log(`  ${k.padEnd(10)} ${a}/${n}（${pct(a, n)}） → ${b}/${n}（${pct(b, n)}）`);
}
