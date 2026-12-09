// scripts/compare-image-read-rooms.ts — IMAGE_READ_ROOMS の off/on で、同じ本番の資料の画像の読みの欄が変わるかを比べる（読むだけ・DB に書かない）
// 2026-12-10 作業員D（統括役の頼み・12/11 の晩に積む用意）:
//   on は読みの指示に rooms の1行と JSON の形 "rooms":[] を足す＝指示の全体が変わる。他の欄（駅・㎡・築年・状態・家賃・号室・階）の読みが揺れないかを測る。
//   1枚につき3回読む: off-A・off-B（揺れの幅＝同じ指示の2回）・on。on の食い違い（off-A と on）が揺れ（off-A と off-B）より 5pt 以上多い欄があれば「響く」。
//   画像は sent_image_properties の本番の行（読み直しの行 aix_log:*・backfill は外す・同じ URL は1回）。申込の門（script-deepseek-gate）を通す。
//   使い方: LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/compare-image-read-rooms.ts [--n=40] [--days=30] [--dry] [--out=<json>]
//   --dry は選んだ画像の数だけ出す（LLM を呼ばない）。DeepSeek flash 1回 約$0.001 × 3回 × n。
export {};
import "./lib/script-deepseek-gate";
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "fs";
import { setupLlmTest } from "./lib/llm-test-harness";
import { readPropertyImage } from "../app/lib/property-image-read";
import { factsFromImageRead } from "../app/lib/candidate-facts";
import { isBackfillRow } from "./lib/image-read-fill";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const N = Number(arg("n") ?? 40), DAYS = Number(arg("days") ?? 30), DRY = process.argv.includes("--dry");
const OUT = arg("out") ?? ".claude/exam-cache/d-compare-image-read-rooms.json";
export const KEYS = ["station", "area_sqm", "built_ym", "status", "rent", "room_no", "floor"] as const;

const norm = (v: unknown): string => (v === null || v === undefined ? "" : String(v).replace(/\s/g, "").toLowerCase());
/** 2つの読みで欄が一致するか（両方空も一致） */
export function sameField(a: Record<string, unknown>, b: Record<string, unknown>, k: string): boolean { return norm(a[k]) === norm(b[k]); }

async function readOnce(url: string, rooms: "on" | "off"): Promise<{ facts: Record<string, unknown> | null; rooms: number }> {
  process.env.IMAGE_READ_ROOMS = rooms;
  const r = await readPropertyImage(url, { timeoutMs: 40_000 }).catch(() => null);
  if (!r || !r.isProperty || r.items.length !== 1) return { facts: null, rooms: 0 };
  const it = r.items[0];
  return { facts: factsFromImageRead(it) as Record<string, unknown>, rooms: Array.isArray(it.rooms) ? it.rooms.length : 0 };
}

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { data, error } = await sb.from("sent_image_properties").select("image_url, source, facts")
    .not("facts", "is", null).gte("facts_read_at", new Date(Date.now() - DAYS * 86400_000).toISOString())
    .order("facts_read_at", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const pick = ((data ?? []) as Array<{ image_url: string; source: string | null; facts: Record<string, unknown> | null }>)
    .filter((r) => r.image_url && !isBackfillRow(r) && r.facts?.floor_plan && !seen.has(r.image_url) && (seen.add(r.image_url), true))
    .slice(0, N);
  console.log(`選んだ画像 ${pick.length}（${DAYS}日・読み直しの行を外し・間取りのある行・同じ URL は1回）`);
  if (DRY) return;
  const h = await setupLlmTest("compare-image-read-rooms");
  const agreeOnOff: Record<string, number> = {}, agreeOffOff: Record<string, number> = {};
  for (const k of KEYS) { agreeOnOff[k] = 0; agreeOffOff[k] = 0; }
  let both = 0, roomsOn = 0, failOff = 0, failOn = 0;
  const rows: Array<Record<string, unknown>> = [];
  for (const [i, p] of pick.entries()) {
    const a = await readOnce(p.image_url, "off"), b = await readOnce(p.image_url, "off"), c = await readOnce(p.image_url, "on");
    if (!a.facts || !b.facts) failOff++;
    if (!c.facts) failOn++;
    if (!a.facts || !b.facts || !c.facts) continue;
    both++; if (c.rooms > 0) roomsOn++;
    const diff: string[] = [];
    for (const k of KEYS) { if (sameField(a.facts, c.facts, k)) agreeOnOff[k]++; else diff.push(k); if (sameField(a.facts, b.facts, k)) agreeOffOff[k]++; }
    rows.push({ i, src: p.source, on_diff: diff, rooms: c.rooms });
    if ((i + 1) % 10 === 0) console.log(`  ${i + 1}/${pick.length}`);
  }
  const res = KEYS.map((k) => {
    const on = both ? agreeOnOff[k] / both : 0, noise = both ? agreeOffOff[k] / both : 0;
    return { key: k, off_vs_on: Math.round(on * 1000) / 10, off_vs_off: Math.round(noise * 1000) / 10, gapPt: Math.round((noise - on) * 1000) / 10 };
  });
  const flagged = res.filter((r) => r.gapPt >= 5).map((r) => r.key);
  console.log(`比べた ${both}枚（off の読み失敗 ${failOff}・on の読み失敗 ${failOn}）・on で rooms が入った ${roomsOn}`);
  for (const r of res) console.log(`${r.gapPt >= 5 ? "⚠" : " "} ${r.key.padEnd(10)} off↔on 一致 ${r.off_vs_on}% ／ off↔off（揺れ）${r.off_vs_off}%  差 ${r.gapPt}pt`);
  console.log(both < 30 ? "判定しない（比べた枚数が30未満）" : flagged.length ? `響く欄: ${flagged.join("・")}（揺れより5pt以上多く食い違う）→ off のまま` : "響かない（どの欄も揺れの幅の中）");
  writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), n: pick.length, both, failOff, failOn, roomsOn, res, flagged, rows, run: h.run }, null, 1));
  console.log(`書いた: ${OUT}（費用は scripts/test-llm-usage.ts で t0=${h.t0} 以降）`);
}
main().catch((e) => { console.error(e); process.exit(1); });
