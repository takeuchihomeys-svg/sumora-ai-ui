// scripts/audit-regex-backslash-reads.ts — #1725 の \ の抜けの直し（695919781）で、本番のお客様の文の読みが変わる通を数える（夜・記録だけ・LLM 0・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/25 19時の答え 10「本番30日のお客様の文で読みが変わる通の数を、夜に記録だけで数えてよい」）
//   作り方: 今のファイルの、直した正規表現の所だけを直す前（\s → s）に戻した写し（app/lib/<名>.__w1old.ts・同じ置き場＝相対の import がそのまま効く）を作り、
//   今（直した後）と直す前で、お客様の文を読む関数の答え（JSON）が違う通を数える。写しは終わりに必ず消す（finally）。コミットしない。
//   対象はお客様の文を読む5つ（家賃の相場の問い・条件の答え・敷礼／バス・トイレ／ペットの語・自由文の希望エリアの並び・乗り換えの分の問い）。
//   お客様の文を読まない直し（AIX の取りこぼしの話題＝スタッフの文・駅名の丁目・約束の見出し・物件名の空白・材料の食い違いの見出し・台本）は数えない（名前だけ出す）。
//   読む物: messages（sender=customer・直近 days 日・本文は関数に渡すだけで出さない・YUMA の会話は除く）。出す物: 関数ごとの違う通・会話の数・違いの種類の数だけ
// 実行（夜 22〜8時 JST だけ・--force-day は統括役の許しがある時）:
//   npx tsx --env-file=.env.local scripts/audit-regex-backslash-reads.ts [--days=30] [--json=<道>（数だけ）]
//   --self-test: DB を読まずに作った文で写しの作りと比べを確かめる（昼も可・LLM 0）
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { loadSwitchStageCtx, runWithSwitchStage } from "../app/lib/switch-stage";

const ROOT = join(__dirname, "..");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const has = (k: string) => process.argv.includes(`--${k}`);
const YUMA = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
type Fn = (t: string) => unknown;
/** 戻す所: 今のファイルにちょうど1回ある直した後の文字（\s を含む）→ \s を s にした文字が直す前 */
export type RevertTarget = { file: string; label: string; fragments: string[]; fns: Array<{ name: string; call: (m: Record<string, unknown>) => Fn }> };
const fnOf = (m: Record<string, unknown>, k: string): ((...a: unknown[]) => unknown) => {
  const f = m[k];
  if (typeof f !== "function") throw new Error(`関数が無い: ${k}`);
  return f as (...a: unknown[]) => unknown;
};
export const TARGETS: RevertTarget[] = [
  { file: "app/lib/rent-question.ts", label: "家賃の相場の問い（ASK_FORM_RE）", fragments: [String.raw`(?:ですよね|ですかね|ですか|でしょうか|よね|かな|か)?\s*[？?💦😭🥲、,]`],
    fns: [{ name: "customerAsksRentLevel", call: (m) => (t) => fnOf(m, "customerAsksRentLevel")(t) }, { name: "customerAsksRentLevelExtra", call: (m) => (t) => fnOf(m, "customerAsksRentLevelExtra")(t) }] },
  { file: "app/lib/condition-answer-read.ts", label: "条件の答えの築年数の行（kindOf）", fragments: [String.raw`/年\s*(?:以内|未満|以下)|築/`],
    fns: [{ name: "readConditionAnswer", call: (m) => (t) => fnOf(m, "readConditionAnswer")(t) }] },
  { file: "app/lib/ext-cond-words.ts", label: "敷礼・バストイレの「・」のつなぎ（clauses）", fragments: [String.raw`.replace(/(敷金|敷)[・･]\s*(礼金|礼)/g, "$1$2").replace(/(トイレ)[・･]\s*(お?風呂|バス)/g, "$1$2").replace(/(お?風呂|バス)[・･]\s*(トイレ)/g, "$1$2")`],
    fns: [{ name: "shikireiVariant", call: (m) => (t) => fnOf(m, "shikireiVariant")(t) }, { name: "bathVariant", call: (m) => (t) => fnOf(m, "bathVariant")(t) }, { name: "petWant", call: (m) => (t) => fnOf(m, "petWant")(t) }] },
  { file: "app/lib/customer-from-freetext.ts", label: "自由文の希望エリアの並び（AREA_LIST_RE・split）", fragments: [String.raw`(?:区|市|駅)\s*[、・,，/／と]\s*)+[一-龠ァ-ヶー]{1,6}(?:区|市|駅))\s*(?:エリア`, String.raw`m[1].split(/\s*[、・,，/／と]\s*/)`],
    fns: [{ name: "freetextCustomerFields", call: (m) => (t) => fnOf(m, "freetextCustomerFields")([t], {}) }] },
  { file: "app/lib/osaka-area-profile.ts", label: "乗り換えの分の問いの後ろ（readRideAsks の tail）", fragments: [String.raw`.match(/^\s*[)）]?\s*(?:の)?\s*(?:駅)?\s*[(（]?\s*(?:約|およそ)?[0-9]{1,3}\s*分\s*(?:前後|くらい|ぐらい|程度|ほど)?\s*(?:まで|以内)?\s*[)）]?/)`],
    fns: [{ name: "readRideAsks", call: (m) => (t) => fnOf(m, "readRideAsks")(t) }] },
];
/** お客様の文を読まない直し（数えない・名前だけ） */
export const NOT_CUSTOMER = ["app/lib/aix-gap-topics.ts（スタッフの文）", "app/lib/area-second-tier.ts（駅名の丁目）", "app/lib/material-clash.ts（材料の見出し）", "app/lib/promise-calendar.ts（約束の見出し・名前）", "app/lib/sent-image-aix-attribute.ts（物件名）", "scripts の5つ（台本）"];

/** 直す前の写しの中身（純関数）。戻す所がちょうど1回ずつ無ければ誤りを返す */
export function revertedSource(src: string, fragments: readonly string[]): { ok: true; text: string } | { ok: false; why: string } {
  let text = src;
  for (const f of fragments) {
    if (!f.includes(String.raw`\s`)) return { ok: false, why: `戻す所に \\s が無い: ${f.slice(0, 40)}` };
    const n = text.split(f).length - 1;
    if (n !== 1) return { ok: false, why: `戻す所が ${n} 回（1回であるべき）: ${f.slice(0, 40)}` };
    text = text.replace(f, () => f.replace(/\\s/g, "s"));
  }
  return { ok: true, text };
}
export const oldPathOf = (file: string) => file.replace(/\.ts$/, ".__w1old.ts");
export type Diff = "same" | "null_to_value" | "value_to_null" | "value_changed";
export function diffOf(a: unknown, b: unknown): Diff {
  const ja = JSON.stringify(a ?? null), jb = JSON.stringify(b ?? null);
  if (ja === jb) return "same";
  const na = a == null || a === false, nb = b == null || b === false;
  return na && !nb ? "null_to_value" : !na && nb ? "value_to_null" : "value_changed";
}

type Loaded = { t: RevertTarget; oldM: Record<string, unknown>; newM: Record<string, unknown> };
async function loadPairs(made: string[]): Promise<{ loaded: Loaded[]; errors: string[] }> {
  const loaded: Loaded[] = [], errors: string[] = [];
  for (const t of TARGETS) {
    const abs = join(ROOT, t.file), oldAbs = join(ROOT, oldPathOf(t.file));
    const r = revertedSource(readFileSync(abs, "utf8"), t.fragments);
    if (!r.ok) { errors.push(`${t.file}: ${r.why}`); continue; }
    writeFileSync(oldAbs, r.text); made.push(oldAbs);
    const [oldM, newM] = await Promise.all([import(pathToFileURL(oldAbs).href), import(pathToFileURL(abs).href)]);
    loaded.push({ t, oldM: oldM as Record<string, unknown>, newM: newM as Record<string, unknown> });
  }
  return { loaded, errors };
}
function cleanup(made: string[]) { for (const p of made) { try { if (existsSync(p)) unlinkSync(p); } catch { /* 次の回に消す */ } } }

export type FnCount = { file: string; fn: string; n: number; changed: number; convs: number; kinds: Record<Diff, number> };
function compare(loaded: Loaded[], texts: ReadonlyArray<{ conv: string; text: string }>): { counts: FnCount[]; anyChanged: number; errors: string[] } {
  const counts: FnCount[] = [], errors: string[] = [];
  const anyIdx = new Set<number>();
  for (const L of loaded) for (const f of L.t.fns) {
    const o = f.call(L.oldM), nw = f.call(L.newM);
    const c: FnCount = { file: L.t.file, fn: f.name, n: 0, changed: 0, convs: 0, kinds: { same: 0, null_to_value: 0, value_to_null: 0, value_changed: 0 } };
    const convs = new Set<string>();
    texts.forEach((x, i) => {
      let d: Diff;
      try { d = diffOf(o(x.text), nw(x.text)); } catch (e) { errors.push(`${f.name}: ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`); return; }
      c.n++; c.kinds[d]++;
      if (d !== "same") { c.changed++; convs.add(x.conv); anyIdx.add(i); }
    });
    c.convs = convs.size;
    counts.push(c);
  }
  return { counts, anyChanged: anyIdx.size, errors: [...new Set(errors)].slice(0, 10) };
}

async function main() {
  const selfTest = has("self-test");
  const jstH = (new Date().getUTCHours() + 9) % 24;
  if (!selfTest && jstH >= 8 && jstH < 22 && !has("force-day")) { console.log("止めた: お客様の文の30日の読みは夜（22〜8時 JST）だけ（--self-test は昼も可）"); process.exit(2); }
  const made: string[] = [];
  try {
    const { loaded, errors } = await loadPairs(made);
    if (errors.length) { console.log(`自己点検の誤り（写しが作れない）:\n${errors.map((e) => `- ${e}`).join("\n")}`); process.exitCode = 1; }
    let texts: Array<{ conv: string; text: string }>;
    if (selfTest) {
      texts = ["家賃6万以下の物件はないですか ？", "家賃6万以下はないですか？", "天王寺区\n1LDK\n家賃8万\n10年 以内\n3月", "敷・ 礼なしで、バス・ トイレ別", "浪速区、 天王寺区エリアで1LDK 8万円まで", "大阪駅、御堂筋線（梅田乗り換えなし） の駅（15 分前後まで）", "よろしくお願いします"].map((text) => ({ conv: "self", text }));
    } else {
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
      const days = Number(arg("days") || 30);
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      const { data, error } = await fetchAllRowsResult<{ conversation_id: string; text: string | null }>((f, t) => sb.from("messages").select("conversation_id, text").eq("sender", "customer").gte("created_at", since).not("text", "is", null).order("created_at", { ascending: true }).range(f, t), { label: "audit-regex-backslash-reads のお客様の文" });
      if (error) { console.log(`止めた: ${error.message.slice(0, 120)}`); process.exitCode = 2; return; }
      texts = ((data ?? []) as Array<{ conversation_id: string; text: string | null }>).filter((r) => r.conversation_id !== YUMA && String(r.text ?? "").trim()).map((r) => ({ conv: r.conversation_id, text: String(r.text) }));
    }
    // 段は本番と同じ読み（rollout_overrides・cron と同じ入れ物）。--self-test は DB を読まず AREA_PLAN_MORE_FORMS=all だけ（本番は all）
    const ctx = await loadSwitchStageCtx(null, selfTest ? async () => [{ switch_name: "AREA_PLAN_MORE_FORMS", stage: "all" }] : undefined);
    const r = runWithSwitchStage(ctx, () => compare(loaded, texts));
    console.log(`お客様の文 ${texts.length}通（会話 ${new Set(texts.map((x) => x.conv)).size}）・どれかの読みが変わる ${r.anyChanged}通`);
    for (const c of r.counts) console.log(`- ${c.file.replace("app/lib/", "")} ${c.fn}: 違う ${c.changed}/${c.n}通・会話 ${c.convs}（無→有 ${c.kinds.null_to_value}・有→無 ${c.kinds.value_to_null}・値が変わる ${c.kinds.value_changed}）`);
    console.log(`数えない（お客様の文を読まない直し）: ${NOT_CUSTOMER.join("・")}`);
    if (r.errors.length) console.log(`関数の誤り（その通は数えない）: ${r.errors.join("／")}`);
    if (selfTest) {
      // readRideAsks は後ろの分の読みでも span が伸びる＝直す前の tail でも作った文の答えは同じ（12/25 に確かめた）→違いを求めない
      const need = ["customerAsksRentLevel", "readConditionAnswer", "shikireiVariant", "bathVariant", "freetextCustomerFields"];
      const bad = r.counts.filter((c) => need.includes(c.fn) && !c.changed).map((c) => c.fn);
      const missing = need.filter((n) => !r.counts.some((c) => c.fn === n));
      console.log(bad.length || missing.length ? `自己点検の誤り: 作った文で違いが出ない ${bad.join("・") || "なし"}・関数が読めない ${missing.join("・") || "なし"}` : "自己点検: 作った文で直した関数の違いが出た（5つ）");
      if (bad.length || missing.length) process.exitCode = 1;
    }
    const json = arg("json");
    if (json) writeFileSync(json, JSON.stringify({ at: new Date().toISOString(), texts: texts.length, anyChanged: r.anyChanged, counts: r.counts, notCustomer: NOT_CUSTOMER, errors: [...errors, ...r.errors] }, null, 1));
  } finally { cleanup(made); }
}
// 試験（audit-regex-backslash-reads.test.ts）が読み込んだ時は回さない（名前の終わりで見る）
if (/audit-regex-backslash-reads\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
