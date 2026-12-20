// scripts/compare-image-read-openai.ts — 物件の資料の画像の読みを DeepSeek と OpenAI（gpt-6.1-terra）で比べる（読むだけ・DB に書かない）
// 2026-12-10 作業員F（統括役 (d)「画像の読みの OpenAI の道・40件の比べは今夜か明晩」・OpenAI $500 の使い道）:
//   D の compare-image-read-rooms と同じ7つの欄（駅・㎡・築年・状態・家賃・号室・階）・同じ画像の選び方（sent_image_properties の本番の行・
//   読み直しの行 aix_log:*・backfill は外す・間取りのある行・同じ URL は1回）。
//   1枚につき3回読む: DeepSeek-A・DeepSeek-B（揺れの幅＝同じ宛先の2回）・OpenAI。
//   ① OpenAI と DeepSeek-A の食い違いが揺れ（A と B）より 5pt 以上多い欄＝「読みが違う」欄
//   ② 保存済みの facts（本番で読んで照合済みの値）との一致を DeepSeek-A と OpenAI で並べる（どちらが本番の記録に近いか）
//   ③ 読めた数（isProperty かつ 1件）・秒・費用（usage から 100万あたりの値段で）
//   申込の門（script-deepseek-gate・/chat/completions は OpenAI も通る）を通す。送る文字は固定の読みの指示だけ（会話の文字は入らない）。
//   使い方（22〜8時・夜だけ）:
//     LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/compare-image-read-openai.ts [--n=40] [--days=30] [--dry] [--out=<json>] [--model=gpt-6.1-terra]
//   --dry は選んだ画像の数だけ出す（LLM を呼ばない）。費用の目安: DeepSeek 約$0.001×2・terra 約$0.005 × n（40枚で $0.3 前後）
export {};
import "./lib/script-deepseek-gate";
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "fs";
import { setupLlmTest } from "./lib/llm-test-harness";
import { isBackfillRow } from "./lib/image-read-fill";
import { altPriceOf } from "../app/lib/llm-price";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const N = Number(arg("n") ?? 40), DAYS = Number(arg("days") ?? 30), DRY = process.argv.includes("--dry");
const OUT = arg("out") ?? ".claude/exam-cache/f-compare-image-read-openai.json";
const MODEL = arg("model");
export const KEYS = ["station", "area_sqm", "built_ym", "status", "rent", "room_no", "floor"] as const;

const norm = (v: unknown): string => (v === null || v === undefined ? "" : String(v).replace(/\s/g, "").toLowerCase());
export function sameField(a: Record<string, unknown>, b: Record<string, unknown>, k: string): boolean { return norm(a[k]) === norm(b[k]); }
/** 保存済みの値がある欄だけ数える（両方空は数えない） */
export function savedHit(saved: Record<string, unknown>, got: Record<string, unknown> | null, k: string): 0 | 1 | null {
  if (norm(saved[k]) === "") return null;
  return got && norm(got[k]) === norm(saved[k]) ? 1 : 0;
}
/** 100万トークンあたりの値段（llm-price の表・混雑の倍は見ない） */
export function costOf(model: string, u: { input: number; output: number; cacheHit?: number } | undefined): number {
  const p = altPriceOf(model); if (!p || !u) return 0;
  const hit = u.cacheHit ?? 0;
  return ((Math.max(0, u.input - hit) * p.in) + hit * p.read + u.output * p.out) / 1e6;
}

type ReadOnce = { facts: Record<string, unknown> | null; ms: number; usd: number };

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { data, error } = await sb.from("sent_image_properties").select("image_url, source, facts")
    .not("facts", "is", null).gte("facts_read_at", new Date(Date.now() - DAYS * 86400_000).toISOString())
    .order("facts_read_at", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const pick = ((data ?? []) as Array<{ image_url: string; source: string | null; facts: Record<string, unknown> | null }>)
    .filter((r) => r.image_url && !r.image_url.startsWith("data:") && !isBackfillRow(r) && r.facts?.floor_plan && !seen.has(r.image_url) && (seen.add(r.image_url), true))
    .slice(0, N);
  console.log(`選んだ画像 ${pick.length}（${DAYS}日・読み直しの行を外し・間取りのある行・同じ URL は1回）`);
  if (DRY) return;
  const h = await setupLlmTest("compare-image-read-openai");
  const { readPropertyImage, imageReadProvider, IMAGE_READ_OPENAI_MODEL_DEFAULT, PROPERTY_IMAGE_MODEL_DEFAULT } = await import("../app/lib/property-image-read");
  const { factsFromImageRead } = await import("../app/lib/candidate-facts");
  if (!(process.env.OPENAI_API_KEY ?? "").trim()) throw new Error("OPENAI_API_KEY が無い（比べられない）");
  if (MODEL) process.env.IMAGE_READ_OPENAI_MODEL = MODEL;
  const oaModel = (process.env.IMAGE_READ_OPENAI_MODEL ?? IMAGE_READ_OPENAI_MODEL_DEFAULT).trim();
  const dsModel = (process.env.PROPERTY_IMAGE_MODEL ?? PROPERTY_IMAGE_MODEL_DEFAULT).trim();

  async function readOnce(url: string, provider: "deepseek" | "openai"): Promise<ReadOnce> {
    process.env.IMAGE_READ_PROVIDER = provider === "openai" ? "openai" : "";
    if (imageReadProvider() !== provider) throw new Error(`宛先が替わらない（${provider}）`);
    const t0 = Date.now();
    const r = await readPropertyImage(url, { timeoutMs: 60_000 }).catch(() => null);
    const ms = Date.now() - t0, usd = costOf(provider === "openai" ? oaModel : dsModel, r?.usage);
    if (!r || !r.isProperty || r.items.length !== 1) return { facts: null, ms, usd };
    return { facts: factsFromImageRead(r.items[0]) as Record<string, unknown>, ms, usd };
  }

  const z = () => Object.fromEntries(KEYS.map((k) => [k, 0])) as Record<string, number>;
  const agreeOa = z(), agreeNoise = z(), savedDs = z(), savedOa = z(), savedN = z();
  let both = 0, failDs = 0, failOa = 0, msDs = 0, msOa = 0, usdDs = 0, usdOa = 0;
  const rows: Array<Record<string, unknown>> = [];
  for (const [i, p] of pick.entries()) {
    const a = await readOnce(p.image_url, "deepseek"), b = await readOnce(p.image_url, "deepseek"), c = await readOnce(p.image_url, "openai");
    msDs += a.ms; msOa += c.ms; usdDs += a.usd + b.usd; usdOa += c.usd;
    if (!a.facts) failDs++;
    if (!c.facts) failOa++;
    const saved = p.facts ?? {};
    for (const k of KEYS) {
      const sd = savedHit(saved, a.facts, k), so = savedHit(saved, c.facts, k);
      if (sd !== null) { savedN[k]++; savedDs[k] += sd; savedOa[k] += so ?? 0; }
    }
    if (!a.facts || !b.facts || !c.facts) { rows.push({ i, src: p.source, fail: { ds: !a.facts, ds2: !b.facts, oa: !c.facts } }); continue; }
    both++;
    const diff: string[] = [];
    for (const k of KEYS) { if (sameField(a.facts, c.facts, k)) agreeOa[k]++; else diff.push(k); if (sameField(a.facts, b.facts, k)) agreeNoise[k]++; }
    rows.push({ i, src: p.source, oa_diff: diff, ms: { ds: a.ms, oa: c.ms } });
    if ((i + 1) % 10 === 0) console.log(`  ${i + 1}/${pick.length}`);
  }
  // 申込の門・宛先を元に戻す（この後に同じ実体で読む物が無くても）
  process.env.IMAGE_READ_PROVIDER = "";
  const pct = (x: number, n: number) => (n ? Math.round((x / n) * 1000) / 10 : 0);
  const res = KEYS.map((k) => ({
    key: k, ds_vs_oa: pct(agreeOa[k], both), ds_vs_ds: pct(agreeNoise[k], both), gapPt: Math.round((pct(agreeNoise[k], both) - pct(agreeOa[k], both)) * 10) / 10,
    saved_n: savedN[k], saved_ds: pct(savedDs[k], savedN[k]), saved_oa: pct(savedOa[k], savedN[k]),
  }));
  const flagged = res.filter((r) => r.gapPt >= 5).map((r) => r.key);
  const n = pick.length;
  console.log(`比べた ${both}枚／${n}（読めなかった DeepSeek ${failDs}・OpenAI ${failOa}）・model ${dsModel} ↔ ${oaModel}`);
  console.log(`秒（1枚の平均）DeepSeek ${n ? Math.round(msDs / n / 100) / 10 : 0} ／ OpenAI ${n ? Math.round(msOa / n / 100) / 10 : 0}・費用 DeepSeek $${usdDs.toFixed(4)}（2回分）／ OpenAI $${usdOa.toFixed(4)}`);
  for (const r of res) console.log(`${r.gapPt >= 5 ? "⚠" : " "} ${r.key.padEnd(10)} DS↔OA 一致 ${r.ds_vs_oa}% ／ DS↔DS（揺れ）${r.ds_vs_ds}%  差 ${r.gapPt}pt ｜ 保存済みと一致 DS ${r.saved_ds}% ／ OA ${r.saved_oa}%（${r.saved_n}枚）`);
  console.log(both < 30 ? "判定しない（比べた枚数が30未満）" : flagged.length ? `読みが違う欄: ${flagged.join("・")}（揺れより5pt以上多く食い違う）` : "読みは揺れの幅の中（宛先を替えても欄は変わらない）");
  writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), n, both, failDs, failOa, dsModel, oaModel, msDs, msOa, usdDs, usdOa, res, flagged, rows, run: h.run }, null, 1));
  console.log(`書いた: ${OUT}（費用は scripts/test-llm-usage.ts で t0=${h.t0} 以降）`);
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/compare-image-read-openai.ts")) main().catch((e) => { console.error(e); process.exit(1); });
