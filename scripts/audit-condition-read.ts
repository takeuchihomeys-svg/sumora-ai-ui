// scripts/audit-condition-read.ts — 物件出しの条件の読み取りの物差し（LLM なし・DB は --write の時だけ quality_daily に書く）
//
// 2026-12-02 作業員D（竹内さん 12/02 昼「これ優先でここの部分細かく把握できるように強化していく」・統括役の頼み③）:
//   作業員C の試験の束（.claude/exam-cache/condition-read-set.json・本番のお客様のヒアリングの答えと項目ごとの正解）に
//   app/lib/condition-tiers.ts の読み（buildConditionTiers）を当てて、項目ごと・段ごとの読めた割合を出す。
//   正解は自由文なので、照らすのは決めつけられる所だけ:
//     layout.first／layout.second の間取り（1K・1DK…の並び）と第二の帖・area の足した区（wards）と基準の駅（commute.to）・
//     項目ごとの強さ（第一・必須・要確認）・NG の語（ng[] の語が NG の節に出たか）・floor（「N階以上」）。
//   読めなかった項目は --gaps で一覧（gap-intake に流す元・明日つなぐ）。
// 実行: npx tsx scripts/audit-condition-read.ts [--set=<json>] [--show] [--gaps] ／ 書く: npx tsx --env-file=.env.local scripts/audit-condition-read.ts --write
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { join } from "node:path";
import { analyzeSumoraForm } from "../app/lib/condition-format";
import { buildConditionTiers, formValuesForTiers, PLAN_ORDER, type ConditionTiers, type CondItem } from "../app/lib/condition-tiers";
import { stationNameVariants } from "../app/lib/area-phrases";
import { stationKeyOf } from "../app/lib/osaka-geo";
import { examCacheRoot } from "./lib/llm-cassette";

type Truth = { strength?: string; first?: string | null; second?: string | null; ng?: string[]; wards?: string[]; commute?: { to?: string | null; minutes?: number | null } | null; confirm?: string | null };
type Item = { id: string; text: string; truth: Record<string, Truth>; toolFields?: Record<string, unknown> };

const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split("=").slice(1).join("=");
// 2026-12-02 夜 統括役: 作業ツリー（exam-night 等）から回すと作業ツリーの .claude/exam-cache を見て「束が無い」で空振りした
//   → 他の台本と同じく倉庫の根の共有の置き場（examCacheRoot・git の common dir）を読む。EXAM_CACHE_ROOT が先
const ROOT = process.env.EXAM_CACHE_ROOT ?? examCacheRoot();
// 「--set=holdout」「--set=set」は共有の置き場の束の名前
const setArg = arg("set", "set");
const SET = /^(?:set|holdout)$/.test(setArg) ? join(ROOT, `condition-read-${setArg}.json`) : setArg;
// 2026-12-04 作業員L 2代目: --env=K=V,K2=V2 で段の読みのスイッチを足して測る（新しいスイッチの on の前後を同じ物差しで）
const envExtra = Object.fromEntries((process.argv.find((x) => x.startsWith("--env="))?.slice(6) ?? "").split(",").filter(Boolean).map((kv) => kv.split("=") as [string, string]));
const ON = { PROPERTY_CONDITION_TIERS: "on", ...envExtra };

const PLAN_RE = /([1-5])\s*(S?LDK|DK|K|R)(?![a-z])/gi;
/** 正解の間取り（「1K〜1LDK」は同じ部屋数の間の間取りも＝PLAN_ORDER・部屋数が違う「1LDK〜2LDK」は両端だけ） */
export const plansIn = (s: string | null | undefined) => {
  const t = String(s ?? "").normalize("NFKC");
  const out = new Set([...t.matchAll(PLAN_RE)].map((m) => `${m[1]}${m[2].toUpperCase()}`));
  for (const m of t.matchAll(/([1-4])\s*(S?LDK|DK|K)\s*[〜~～]\s*([1-4])\s*(S?LDK|DK|K)/gi)) {
    if (m[1] !== m[3]) continue;
    const a = PLAN_ORDER.indexOf(`${m[1]}${m[2].toUpperCase()}` as never), b = PLAN_ORDER.indexOf(`${m[3]}${m[4].toUpperCase()}` as never);
    if (a >= 0 && b > a) for (const x of PLAN_ORDER.slice(a, b + 1)) out.add(x);
  }
  return [...out].sort();
};
const joIn = (s: string | null | undefined) => { const m = String(s ?? "").normalize("NFKC").match(/(\d{1,2}(?:\.\d)?)\s*(?:帖|畳)/); return m ? Number(m[1]) : null; };
const STRENGTH_OF: Record<string, string> = { first: "第一", second: "第二", must: "必須", ng: "NG", unsure: "要確認" };
/** 正解の項目の名前 → condition-tiers の項目 */
const FIELD_ITEM: Record<string, CondItem> = { move_in: "move_in", rent: "rent", layout: "floor_plan", size: "floor_area", area: "area", built: "building_age", walk: "walk", floor: "floor_level", equipment: "equipment", initial_cost: "initial_cost" };

export type Check = { id: string; field: string; check: string; ok: boolean; want: string; got: string };

export function checkItem(it: Item): Check[] {
  const form = analyzeSumoraForm(it.text);
  const ct: ConditionTiers | null = buildConditionTiers({ form: formValuesForTiers(form), columns: (it.toolFields ?? null) as never, env: ON, texts: formValuesForTiers(form) ? [] : [it.text] });
  const out: Check[] = [];
  const add = (field: string, check: string, ok: boolean, want: unknown, got: unknown) => out.push({ id: it.id, field, check, ok, want: String(want ?? ""), got: String(got ?? "") });
  if (!ct) { add("all", "読めた", false, "段", "null"); return out; }
  const t1 = ct.tiers[0], t2 = ct.tiers.find((x) => x.rank === 2) ?? null;
  for (const [field, tr] of Object.entries(it.truth ?? {})) {
    if (!tr) continue;
    const item = FIELD_ITEM[field];
    // 強さ（第一・必須・要確認）: その項目の部分の一番強い物
    if (item && tr.strength && (tr.first || tr.confirm || tr.strength === "要確認")) {
      // 2026-12-02 夕: C の束の elevator（2階以上の部屋だけ必須・竹内さんの決め 33）は別の項目＝設備の強さからは外して照らす
      // 正解の項目の中の部分（equipment.parts＝条件つきの必須など）は、強さ（一番強い物）からは外して部分ごとに照らす
      const elevatorApart = !!it.truth?.elevator || ((tr as { parts?: Array<{ text?: string }> }).parts ?? []).some((x) => /エレベ/.test(String(x.text ?? "")));
      const ps = ct.parts.filter((p) => p.item === item && p.strength !== "ng" && p.strength !== "second" && !(item === "equipment" && elevatorApart && /エレベ|EV|ＥＶ/.test(p.text) && p.strength === "must"));
      const got = ps.some((p) => p.strength === "unsure") ? "要確認" : ps.some((p) => p.strength === "must") ? "必須" : ps.length ? "第一" : "";
      if (got || tr.strength === "要確認") add(field, "強さ", got === tr.strength, tr.strength, got || "(読めず)");
    }
    // 正解の部分ごと（{ text, strength }）: 部分の頭の語（括弧の前）が読みの同じ項目の部分に出て、強さも合うか
    for (const tp of ((tr as { parts?: Array<{ text?: string; strength?: string }> }).parts ?? [])) {
      const key = String(tp.text ?? "").split(/[（(]/)[0].replace(/\s+/g, "");
      if (!key || !item) continue;
      const hit = ct.parts.filter((p) => p.item === item && p.text.includes(key.slice(0, 4)));
      const SJ: Record<string, string> = { must: "必須", first: "第一", second: "第二", ng: "NG", unsure: "要確認" };
      // 条件（conditional: "floor>=2"）は、読みの部分の norm.floorMin と照らす
      const cm = String((tp as { conditional?: string }).conditional ?? "").match(/floor\s*>=\s*(\d+)/);
      add(field, "部分", hit.some((p) => SJ[p.strength] === tp.strength && (!cm || p.norm?.floorMin === Number(cm[1]))),`${key}:${tp.strength}`, hit.map((p) => `${p.text}:${SJ[p.strength]}`).join("・") || "(読めず)");
    }
    if (field === "elevator" && tr.strength) {
      const ev = ct.parts.filter((p) => p.item === "equipment" && /エレベ|EV|ＥＶ/.test(p.text));
      const got = ev.some((p) => p.strength === "must") ? "必須" : ev.length ? "第一" : "";
      add(field, "強さ", got === tr.strength, tr.strength, got || "(読めず)");
    }
    if (field === "layout") {
      const wf = plansIn(tr.first), ws = plansIn(tr.second);
      if (wf.length) add(field, "第一の間取り", JSON.stringify(wf) === JSON.stringify([...t1.floor_plans].sort()), wf.join("/"), t1.floor_plans.join("/"));
      if (ws.length) add(field, "第二の間取り", !!t2 && JSON.stringify(ws) === JSON.stringify([...t2.floor_plans].sort()), ws.join("/"), t2?.floor_plans.join("/") ?? "(段なし)");
      const wj = joIn(tr.second);
      if (wj != null) add(field, "第二の帖", t2?.room_jo_min === wj, wj, t2?.room_jo_min ?? "(なし)");
      if (!ws.length && !tr.second) add(field, "段を作らない", !t2 || !t2.changed.includes("floor_plan"), "第一だけ", t2 ? t2.line : "第一だけ");
    }
    if (field === "area") {
      const wards = tr.wards ?? [];
      const got = new Set([...(ct.area?.plan?.extra?.wards ?? []), ...(ct.area?.phrases ?? []).flatMap((h) => h.wards)]);
      if (wards.length && ct.area?.plan) add(field, "足した区", wards.every((w) => got.has(w)), wards.join("・"), [...got].join("・"));
      const toRaw = tr.commute?.to as unknown;
      const tos = (Array.isArray(toRaw) ? toRaw : toRaw ? [toRaw] : []).map((x) => String(x).replace(/駅$/, ""));
      // 基準の駅: area_plan の起点と、言い方（1本・周辺・N駅以内・自転車・車・ミナミ/キタ）の起点
      const bases = [...(ct.area?.plan?.anchors.map((a) => a.station) ?? []), ...(ct.area?.phrases ?? []).flatMap((h) => h.base)];
      // 駅名の揺れ（難波＝なんば・忍ヶ丘＝忍ケ丘）は L2 の stationKeyOf で寄せて照らす
      const k = (x: string) => { const y = x.replace(/[（(].*$/, ""); return stationKeyOf(y) ?? stationNameVariants(y).map((v) => stationKeyOf(v)).find((z): z is string => !!z) ?? y; };
      for (const to of tos) add(field, "基準の駅", bases.some((b) => k(b) === k(to) || to.includes(b) || b.includes(to)), to, bases.join("・") || "(範囲なし)");
      if (tr.second) add(field, "エリアの第二", !!t2?.area_add?.length, tr.second, t2?.area_add?.join("・") ?? "(なし)");
    }
    for (const ngw of tr.ng ?? []) {
      // 正解の言い方は言い換え（「洗濯機置き場がリビング」）なので、名詞の切れ端（が・の・は・括弧で切った2字以上）が全部 NG の部分に出たかで照らす
      const w = ngw.replace(/NG$/, "").replace(/^大阪市/, "");
      const keys = w.split(/[がのはを（）()、・\s]+/).map((x) => x.replace(/なし$/, "")).filter((x) => x.length >= 2);
      // エリアの NG は item も area で照らす（設備の NG に紛れた場所を見逃さない・cr002・12/02 夜）
      const ok = ct.parts.some((p) => p.strength === "ng" && (field !== "area" || p.item === "area") && (p.text.includes(w) || (keys.length > 0 && keys.every((k) => p.text.includes(k)))));
      add(field, "NG", ok, ngw, ct.parts.filter((p) => p.strength === "ng").map((p) => p.text).join("・") || "(なし)");
    }
    if (field === "floor" && tr.first) { const m = String(tr.first).normalize("NFKC").match(/(\d)\s*階以上/); if (m) add(field, "階の下限", ct.parts.some((p) => p.item === "floor_level" && p.norm?.floorMin === Number(m[1])), m[0], ct.parts.filter((p) => p.item === "floor_level").map((p) => p.text).join("・") || "(なし)"); }
    void STRENGTH_OF;
  }
  return out;
}

export function summarize(checks: Check[]): Array<{ key: string; n: number; ok: number; rate: number }> {
  const by = new Map<string, { n: number; ok: number }>();
  for (const c of checks) for (const key of [`${c.field}:${c.check}`, c.field, "all"]) { const v = by.get(key) ?? { n: 0, ok: 0 }; v.n++; if (c.ok) v.ok++; by.set(key, v); }
  return [...by.entries()].map(([key, v]) => ({ key, n: v.n, ok: v.ok, rate: Math.round((v.ok / v.n) * 1000) / 10 })).sort((a, b) => a.key.localeCompare(b.key));
}

/** 読み違いを穴の形に（照らしごとに1つ・会話の頭8字は5まで） */
export function gapsOf(checks: ReadonlyArray<Check>, items: ReadonlyArray<Item & { conv8?: string }>, day: string): Gap[] {
  const by = new Map<string, Check[]>();
  for (const c of checks) if (!c.ok) by.set(`${c.field}:${c.check}`, [...(by.get(`${c.field}:${c.check}`) ?? []), c]);
  const conv8 = (id: string) => items.find((x) => x.id === id)?.conv8 ?? id;
  return [...by.entries()].map(([k, cs]) => {
    const g = { source: "property_map" as const, foundation: null, scene: null, cause: "misread" as const, what: `条件の読み違い ${k}`.slice(0, 30), count: cs.length, convs: [...new Set(cs.map((c) => conv8(c.id)))].slice(0, 5), examIds: [], firstSeen: day, lastSeen: day, fixSwitch: "PROPERTY_CONDITION_TIERS" };
    return { key: gapKeyOf(g), ...g };
  });
}

if (require.main === module) (async () => {
  if (!existsSync(SET)) { console.log(`束が無い: ${SET}（作業員C の condition-read-set.json）`); return; }
  const set = JSON.parse(readFileSync(SET, "utf8")) as { day?: string; items: Item[] };
  const checks = set.items.flatMap(checkItem);
  const sum = summarize(checks);
  console.log(`条件の読み取りの物差し（束 ${set.items.length}件・照らし ${checks.length}）`);
  for (const s of sum) console.log(`  ${s.key.padEnd(24)} ${String(s.ok).padStart(3)}/${String(s.n).padEnd(3)} ${s.rate}%`);
  if (process.argv.includes("--gaps") || process.argv.includes("--show")) {
    console.log("\n読み違い（項目・照らし・正解・読み）:");
    for (const c of checks.filter((x) => !x.ok)) console.log(`  ${c.id} ${c.field}:${c.check}  正解「${c.want}」  読み「${c.got}」`);
  }
  if (process.argv.includes("--write")) {
    // 弱い所（統括役の頼み④）: 読み違えた項目を gap-intake へ（exam-cache/condition-read.json の gaps・同じ照らしは1つに）
    const day0 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    writeFileSync(join(ROOT, "condition-read.json"), JSON.stringify({ at: new Date().toISOString(), day: day0, summary: sum, gaps: gapsOf(checks, set.items, day0) }, null, 1));
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const rows = sum.filter((s) => !s.key.includes(":") || s.n >= 3).map((s) => ({ day, metric: `condition_read:${s.key}`, scope: "all", value: s.rate, n: s.n, source: "audit-condition-read", detail: { set: set.day ?? null } }));
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`書いた: quality_daily ${rows.length}行（${day}）`);
  }
})();
