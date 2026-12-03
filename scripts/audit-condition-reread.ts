// scripts/audit-condition-reread.ts — 今いるお客様の条件の欄（property_customers）を「今の最新の読み方」で読み直したら何が変わるかを数える（見るだけ・DB に書かない・LLM なし）
//
// 2026-12-03 作業員C（統括役の頼み・竹内さん 12/03「やる」）:
//   ■ 何を「最新の読み方」とするか（作り直さない・今のコードの関数をそのまま呼ぶ）
//     欄を書く本番の入口は app/lib/line-webhook-text.ts の autoParseFormat（フォーム・条件の発言）と extractConditionsFromCasualReply（会話の中の言い直し）。
//     中身は ①LLM（分類 Haiku＋抽出 Sonnet）で欄の値を読む ②決定論の後始末（家賃の単位の直し・routeConditionText で 設備／NG／その他 に振り分け・
//     formOtherWants でフォームの「その他」の行を足す・floorAreaMinFromJo で「N帖以上」を面積の下限に・occupantsFromText で入居人数）。
//     ①はお客様の本文を LLM に送る。試験の決まり（memory/test_protocol_brain.md）は「YUMA 以外の会話で LLM を呼ばない・個人の値を LLM に出さない」で、
//     共通の入口（llm-test-harness）が YUMA 以外の会話の呼び出しを出口で断る＝今いるお客様全員の①の読み直しは決まりの中では回せない。
//     → この道具は決定論の部分だけで数える:
//       (a) 条件の段の読み（app/lib/condition-tiers.ts buildConditionTiers・作業員D・12/03 から PROPERTY_CONDITION_TIERS=all）を、列を入れずに
//           「お客様の一番新しい埋まったフォームの答え（analyzeSumoraForm().values）＋最近の発言」だけから組み、第一（必須）の強さの値を欄の形に直す
//           （家賃の上限・下限・間取り・面積の下限・築年数・徒歩・初期費用）。入居時期とエリアはフォームの答えの字そのもの。
//       (b) 自由文の3つの欄（preferences・ng_points・other_requests）は routeConditionText＋formOtherWants（webhook と同じ後始末）を今の欄に当て直す。
//       (c) 面積の下限は floorAreaMinFromJo（webhook と同じ）。入居人数は occupantsFromText（webhook と同じ）。
//     フォームの答えが無いお客様（発言だけ・画面で直した人）は (a) を作らない（読み直す元が無い）＝(b) だけ数える。
//   ■ 対象: 動いているお客様＝会話の状態が申込より前（DRAFT_SKIP_STATUSES の外）・直近90日にお客様の発言がある・テスト専用の会話は除く（--include-test で YUMA 等も）
//   ■ 出す物: 欄ごとに「変わる・空→埋まる・埋まる→空・値が変わる」の件数、例（会話の頭8字・欄名・前後の値。名前・電話は出さない＝値は maskPII を通し60字まで）。
//     「埋まる→空」は特に目で読む（最新の読み方では空になる＝本番の書き方は空を書かない（null の欄は上書きしない）ので、書き戻す時は空にしない扱いが要る）
//   ■ 重さ: お客様1人ごとに 会話1行・お客様の行1行・発言40通まで（latestCustomerMaterial と同じ）＋最後の発言1行。昼は --only=<会話の頭8字,…> で数件だけ。
//     全件は22時以降（npx tsx --env-file=.env.local scripts/audit-condition-reread.ts --all --out=<json>）。LLM 0回・$0。
// 実行: npx tsx --env-file=.env.local scripts/audit-condition-reread.ts --only=dd34f5b0,40f0db25 --include-test [--show=5] [--out=x.json]
//       npx tsx --env-file=.env.local scripts/audit-condition-reread.ts --all [--days=90] [--limit=400] [--show=5] [--out=x.json]   ← 22時以降
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { buildConditionTiers, formValuesForTiers, type ConditionTiers, type CondPart } from "../app/lib/condition-tiers";
import { analyzeSumoraForm } from "../app/lib/condition-format";
import { latestCustomerMaterial } from "../app/lib/condition-tiers-server";
import { routeConditionText, formOtherWants } from "../app/lib/customer-wants";
import { floorAreaMinFromJo } from "../app/lib/rent-raise";
import { occupantsFromText } from "../app/lib/co-resident";
import { maskPII } from "../app/lib/pii-mask";
import { DRAFT_SKIP_STATUSES } from "../app/lib/conversation-status";
import { isTestConversation } from "../app/lib/test-conversations";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ALL = process.argv.includes("--all");
const ONLY = arg("only").split(",").map((s) => s.trim()).filter(Boolean);
const INCLUDE_TEST = process.argv.includes("--include-test");
const DAYS = Number(arg("days", "90")), LIMIT = Number(arg("limit", "400")), SHOW = Number(arg("show", "5"));
const ON = { PROPERTY_CONDITION_TIERS: "on" };

export const FIELDS = ["desired_area", "floor_plan", "rent_min", "rent_max", "building_age", "walk_minutes", "initial_cost_limit", "move_in_time", "floor_area_min", "preferences", "ng_points", "other_requests", "occupants"] as const;
export type Field = (typeof FIELDS)[number];
type Row = Record<string, unknown> & { id: string; parent_customer_id?: string | null; raw_format_text?: string | null };
export type Change = { field: Field; kind: "fill" | "empty" | "value"; before: unknown; after: unknown };

const N = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\s+/g, "").replace(/[・、,，/／]+/g, "・").replace(/^・|・$/g, "");
const isEmpty = (v: unknown) => v === null || v === undefined || String(v).trim() === "" || /^(?:特になし|なし|無し|ー|-|null)$/i.test(String(v).trim());
const PLAN_RE = /([1-5])\s*(S?LDK|DK|K|R)(?![a-z])|ワンルーム/gi;
const plansOf = (s: unknown) => [...new Set([...String(s ?? "").normalize("NFKC").matchAll(PLAN_RE)].map((m) => (m[0] === "ワンルーム" ? "1R" : `${m[1]}${m[2].toUpperCase()}`)))].sort();

/** (a) 条件の段の部品（第一・必須）から欄の値（純関数） */
export function columnsFromTiers(t: ConditionTiers | null, form: Record<string, string> | null): Partial<Record<Field, unknown>> {
  const out: Partial<Record<Field, unknown>> = {};
  if (!t || !form) return out;
  const strong = (p: CondPart) => p.strength === "first" || p.strength === "must";
  const parts = t.parts.filter(strong);
  const by = (item: CondPart["item"]) => parts.filter((p) => p.item === item);
  const maxOf = (xs: Array<number | undefined>) => { const v = xs.filter((x): x is number => typeof x === "number" && x > 0); return v.length ? Math.max(...v) : null; };
  const minOf = (xs: Array<number | undefined>) => { const v = xs.filter((x): x is number => typeof x === "number" && x > 0); return v.length ? Math.min(...v) : null; };
  const rent = by("rent");
  out.rent_max = maxOf(rent.map((p) => p.norm?.yenMax));
  out.rent_min = minOf(rent.map((p) => p.norm?.yenMin));
  const plans = [...new Set([...by("floor_plan"), ...t.parts.filter((p) => p.item === "floor_plan" && p.strength === "second")].flatMap((p) => p.norm?.plans ?? []))];
  out.floor_plan = plans.length ? plans.join("・") : null;
  out.floor_area_min = maxOf([...by("floor_area"), ...by("floor_plan")].map((p) => p.norm?.sqm));
  out.building_age = maxOf(by("building_age").map((p) => p.norm?.years));
  out.walk_minutes = maxOf(by("walk").map((p) => p.norm?.minutes));
  out.initial_cost_limit = maxOf(by("initial_cost").map((p) => p.norm?.yenMax));
  // 字そのものの項目（フォームの答え）
  if (form.move_in && !isEmpty(form.move_in)) out.move_in_time = form.move_in.trim();
  if (form.area && !isEmpty(form.area)) out.desired_area = form.area.trim();
  // フォームに答えが無い項目は「読み直しの元が無い」＝比べない（undefined のまま）
  const asked: Record<string, Field[]> = { rent: ["rent_max", "rent_min"], floor_plan: ["floor_plan", "floor_area_min"], building_age: ["building_age"], walk: ["walk_minutes"], initial_cost: ["initial_cost_limit"] };
  for (const [k, fs] of Object.entries(asked)) if (!(k in form)) for (const f of fs) delete out[f];
  return out;
}

/** 欄ごとの比べ（純関数）。after が undefined の欄は比べない */
export function diffColumns(row: Partial<Record<Field, unknown>>, after: Partial<Record<Field, unknown>>): Change[] {
  const out: Change[] = [];
  for (const f of FIELDS) {
    if (!(f in after) || after[f] === undefined) continue;
    const b = row[f], a = after[f];
    const be = isEmpty(b), ae = isEmpty(a);
    if (be && ae) continue;
    if (be && !ae) { out.push({ field: f, kind: "fill", before: b ?? null, after: a }); continue; }
    if (!be && ae) { out.push({ field: f, kind: "empty", before: b, after: a ?? null }); continue; }
    const same = f === "floor_plan" ? JSON.stringify(plansOf(b)) === JSON.stringify(plansOf(a))
      : typeof a === "number" || typeof b === "number" ? Number(a) === Number(b)
      : f === "desired_area" || f === "move_in_time" ? N(b) === N(a) || N(b).includes(N(a)) || N(a).includes(N(b))
      : N(b) === N(a); // 自由文の3つの欄は振り分けで節が動いた時も「変わる」
    if (!same) out.push({ field: f, kind: "value", before: b, after: a });
  }
  return out;
}

async function targets(): Promise<Array<{ convId: string; pcId: string; status: string | null }>> {
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  let q = sb.from("conversations").select("id, status, property_customer_id, updated_at").not("property_customer_id", "is", null);
  if (!ALL) {
    // 昼: 頭8字の会話だけ（全件は読まない）
    const out: Array<{ convId: string; pcId: string; status: string | null }> = [];
    for (const p8 of ONLY) {
      const { data } = await sb.from("conversations").select("id, status, property_customer_id").like("id", `${p8}%`).limit(1);
      const c = (data ?? [])[0] as { id: string; status: string | null; property_customer_id: string | null } | undefined;
      if (c?.property_customer_id) out.push({ convId: c.id, pcId: c.property_customer_id, status: c.status });
      else console.log(`${p8}: 会話かお客様の行が無い（外す）`);
    }
    return out;
  }
  q = q.gte("updated_at", since).order("updated_at", { ascending: false }).limit(LIMIT);
  const { data } = await q;
  return ((data ?? []) as Array<{ id: string; status: string | null; property_customer_id: string }>)
    .filter((c) => !DRAFT_SKIP_STATUSES.has(String(c.status ?? "")) && (INCLUDE_TEST || !isTestConversation(c.id)))
    .map((c) => ({ convId: c.id, pcId: c.property_customer_id, status: c.status }));
}

/** フォームの答えから読む欄と、その元のフォームの項目 */
const FORM_KEY_OF: Partial<Record<Field, string>> = { rent_min: "rent", rent_max: "rent", floor_plan: "floor_plan", floor_area_min: "floor_plan", building_age: "building_age", walk_minutes: "walk", initial_cost_limit: "initial_cost", move_in_time: "move_in", desired_area: "area" };
const FORM_FIELDS = new Set<Field>(Object.keys(FORM_KEY_OF) as Field[]);
/** 読めなかった字の型（純関数・D の段の読みに返す材料） */
export function unreadType(raw: string): string {
  const t = String(raw ?? "").normalize("NFKC").trim();
  if (!t) return "フォームの答えが空";
  if (/こだわ|問わ|気にしな|どちらでも|特に|なし|無し|任せ|指定な/.test(t)) return "こだわりなし・問わない（値が無いのが正しい見込み）";
  if (/[一二三四五六七八九十百千]+\s*万|[一二三四五六七八九十]+\s*(?:分|年)/.test(t)) return "漢数字";
  if (/[0-9]/.test(t) && /[〜~\-ー－から]/.test(t)) return "数字の範囲の書き方";
  if (/[0-9]/.test(t) && !/万|円|分|年|帖|畳|㎡|平米|m2|K|DK|LDK|R/i.test(t)) return "単位の無い数字";
  if (/[0-9]/.test(t)) return "数字と言葉の混ざった文";
  return "言葉だけの文";
}
/** お客様の一番新しい埋まったフォームの時刻（latestCustomerMaterial と同じ選び方・同じ40通） */
async function formTimeOf(customerId: string, parentId: string | null): Promise<number | null> {
  const ids = [customerId, parentId].filter((x): x is string => !!x);
  const { data: convs } = await sb.from("conversations").select("id").in("property_customer_id", ids).limit(3);
  const convIds = ((convs ?? []) as Array<{ id: string }>).map((c) => c.id);
  if (!convIds.length) return null;
  const { data: msgs } = await sb.from("messages").select("text, created_at").in("conversation_id", convIds).eq("sender", "customer").not("text", "is", null).order("created_at", { ascending: false }).limit(40);
  for (const m of (msgs ?? []) as Array<{ text: string | null; created_at: string }>) if (formValuesForTiers(analyzeSumoraForm(m.text))) return Date.parse(m.created_at);
  return null;
}
/** 欄ごとの最後に書いた時刻（property_condition_history の最後の変更） */
async function fieldTimesOf(customerId: string): Promise<Map<string, number>> {
  const { data } = await sb.from("property_condition_history").select("changed_field, created_at").eq("property_customer_id", customerId).order("created_at", { ascending: false }).limit(200);
  const out = new Map<string, number>();
  for (const r of (data ?? []) as Array<{ changed_field: string; created_at: string }>) if (!out.has(r.changed_field)) out.set(r.changed_field, Date.parse(r.created_at));
  return out;
}

const show = (v: unknown) => (v === null || v === undefined ? "（空）" : maskPII(String(v)).replace(/\n/g, " ").slice(0, 60));

(async () => {
  if (!ALL && !ONLY.length) { console.log("--only=<会話の頭8字,…>（昼）か --all（22時以降）を付けてください"); return; }
  const list = await targets();
  const since = Date.now() - DAYS * 86400_000;
  const counts: Record<string, { fill: number; empty: number; value: number }> = {};
  const examples: Record<string, string[]> = {};
  const rows: Array<{ conv8: string; source: string; changes: Change[] }> = [];
  const newer: Record<string, Record<string, number>> = {};
  const compared: Record<string, number> = {}; // 比べた欄（どちらかに値がある・元がある）＝同じ＋変わる
  const unread: Record<string, string[]> = {};
  let looked = 0, withForm = 0, skippedOld = 0;
  for (const t of list) {
    // 直近 DAYS 日にお客様の発言がある人だけ
    const { data: last } = await sb.from("messages").select("created_at").eq("conversation_id", t.convId).eq("sender", "customer").order("created_at", { ascending: false }).limit(1);
    const lastAt = Date.parse(String(((last ?? [])[0] as { created_at?: string } | undefined)?.created_at ?? ""));
    if (!(lastAt >= since)) { skippedOld++; continue; }
    const { data: pc } = await sb.from("property_customers").select(`id, parent_customer_id, raw_format_text, ${FIELDS.join(", ")}`).eq("id", t.pcId).maybeSingle();
    if (!pc) continue;
    const row = pc as unknown as Row;
    looked++;
    const mat = await latestCustomerMaterial(sb, row.id, row.parent_customer_id ?? null);
    const after: Partial<Record<Field, unknown>> = {};
    let source = "欄だけ";
    if (mat.form) {
      withForm++; source = "フォーム";
      const tiers = buildConditionTiers({ form: mat.form, texts: mat.texts, imageTexts: [], env: ON });
      Object.assign(after, columnsFromTiers(tiers, mat.form));
    }
    // (b) 自由文の3つの欄（webhook と同じ後始末を今の欄に当て直す）
    const rawForm = String(row.raw_format_text ?? "");
    const routed = routeConditionText({
      preferences: row.preferences as string | null, ng_points: row.ng_points as string | null,
      other_requests: [row.other_requests as string | null, formOtherWants(rawForm)].filter(Boolean).join("・") || null,
    });
    after.preferences = routed.preferences; after.ng_points = routed.ng_points; after.other_requests = routed.other_requests;
    // (c) 面積の下限・入居人数（webhook と同じ・元の字があるお客様だけ）
    if (rawForm && after.floor_area_min == null && row.floor_area_min == null) {
      const fa = floorAreaMinFromJo(rawForm, typeof row.floor_plan === "string" ? row.floor_plan : null);
      if (fa) after.floor_area_min = fa.sqm;
    }
    if (rawForm) { const occ = occupantsFromText(rawForm); if (occ) after.occupants = occ.count; }
    const changes = diffColumns(row as Partial<Record<Field, unknown>>, after);
    for (const f of FIELDS) if (f in after && after[f] !== undefined && !(isEmpty((row as Record<string, unknown>)[f]) && isEmpty(after[f]))) compared[f] = (compared[f] ?? 0) + 1;
    rows.push({ conv8: t.convId.slice(0, 8), source, changes });
    // 2026-12-03 夜（統括役）: 「値が変わる」はどちらが新しいか（フォームの時刻 vs 欄を書いた時刻＝条件の履歴の最後）・「埋まる→空」は読めなかった字の型
    const formAt = mat.form && changes.length ? await formTimeOf(row.id, row.parent_customer_id ?? null) : null;
    const hist = changes.some((c) => c.kind === "value") ? await fieldTimesOf(row.id) : new Map<string, number>();
    for (const c of changes) {
      (counts[c.field] ??= { fill: 0, empty: 0, value: 0 })[c.kind]++;
      let tag = "";
      if (c.kind === "value") {
        const fAt = hist.get(c.field) ?? null;
        const side = !FORM_FIELDS.has(c.field) ? "振り分け（時刻は比べない）" : formAt === null ? "フォームの時刻なし" : fAt === null ? "履歴なし（同じフォームの読み方の差の見込み）" : fAt > formAt ? "欄が新しい" : "フォームが新しい";
        (newer[c.field] ??= {})[side] = ((newer[c.field] ??= {})[side] ?? 0) + 1;
        tag = `［${side}］`;
      }
      if (c.kind === "empty") {
        const raw = FORM_KEY_OF[c.field] && mat.form ? mat.form[FORM_KEY_OF[c.field]!] ?? "" : "";
        const ty = FORM_FIELDS.has(c.field) ? unreadType(raw) : "振り分けで節が全部ほかの欄へ";
        (unread[ty] ??= []).push(`${t.convId.slice(0, 8)} ${c.field} 「${show(raw).slice(0, 40)}」`);
        tag = `［${ty}］`;
      }
      const key = `${c.field}:${c.kind}`;
      const ex = (examples[key] ??= []);
      if (ex.length < (c.kind === "empty" ? 50 : SHOW)) ex.push(`${t.convId.slice(0, 8)} ${tag}${show(c.before)} → ${show(c.after)}`);
    }
  }
  console.log("\n「値が変わる」のどちらが新しいか（書き戻して良さそうなのは「フォームが新しい」だけ）:");
  for (const [f, m] of Object.entries(newer)) console.log(`  ${f}: ${Object.entries(m).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log("\n「埋まる→空」の読めなかった字の型（D の段の読みに返す材料）:");
  for (const [ty, xs] of Object.entries(unread)) { console.log(`  ■ ${ty} ${xs.length}`); for (const x of xs.slice(0, 12)) console.log(`    ${x}`); }
  console.log(`対象 ${list.length}（直近${DAYS}日に発言なしで外した ${skippedOld}）・見た ${looked}・フォームの答えあり ${withForm}・変わる人 ${rows.filter((r) => r.changes.length).length}`);
  console.log("欄ごと（変わる＝空→埋まる＋埋まる→空＋値が変わる）:");
  for (const f of FIELDS) {
    const c = counts[f] ?? { fill: 0, empty: 0, value: 0 }; if (!compared[f]) continue;
    console.log(`  ${f}: 同じ ${(compared[f] ?? 0) - (c.fill + c.empty + c.value)}・変わる ${c.fill + c.empty + c.value}（空→埋まる ${c.fill}・埋まる→空 ${c.empty}・値が変わる ${c.value}）`);
  }
  console.log("\n例（会話の頭8字・前 → 後・値は伏せて60字まで）:");
  for (const [k, ex] of Object.entries(examples)) { console.log(`  ■ ${k}${k.endsWith(":empty") ? "（目で読む）" : ""}`); for (const e of ex) console.log(`    ${e}`); }
  const out = arg("out");
  if (out) writeFileSync(out, JSON.stringify({ made: new Date().toISOString(), days: DAYS, looked, withForm, counts, rows: rows.map((r) => ({ ...r, changes: r.changes.map((c) => ({ ...c, before: show(c.before), after: show(c.after) })) })) }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
