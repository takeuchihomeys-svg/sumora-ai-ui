// scripts/audit-aix-ledger-canon.ts — 台帳 #2223: AIX を通った資料の画像で、送った後の読み口が AIX の読み（台帳）を引いたか（aix_ledger:reuse）と、
//   別に読み直した値が台帳と食い違うか（aix_ledger:conflict）を数える（読むだけ・LLM 0・費用0）
// 2027-01-01 作業員W2: 数え方は scripts/lib/aix-ledger-canon-audit.ts（純関数・試験 scripts/lib/__tests__/aix-ledger-canon-audit.test.ts）。
//   読む: sent_image_properties の N日（URL・会話・時刻・facts）→ 同じ URL の image_details（model だけ）・image_read_ledgers（読み終えた台帳）・
//         その会話の生成ログの台帳（aix_generate_log.property_details.ledger）。台帳は送った時刻より前（10分の幅）の物だけ「送る前にあった」
//   出す: 数だけ（会話・物件・値・本文は出さない）。22時〜翌8時だけ（DB の全部の行の読み）。--write で quality_daily に書く
// 実行: npx tsx --env-file=.env.local scripts/audit-aix-ledger-canon.ts [--days=30] [--write] [--out=<json>]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { ledgerFromStored, type ImageLedger } from "../app/lib/image-read-ledger";
import { factsFromImageRead } from "../app/lib/candidate-facts";
import { canonAuditOf, canonLineOf, canonQualityRows, detailSrcOf, factDiffFields, type CanonImage } from "./lib/aix-ledger-canon-audit";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => process.argv.includes(`--${k}`);
const DAY = 86_400_000;
const BEFORE_SLACK_MS = 10 * 60_000;
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; }
const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

type Sip = { image_url: string; conversation_id: string | null; created_at: string; facts: Record<string, unknown> | null };
type Led = { ledger: ImageLedger; atMs: number };

async function main() {
  if (!nightOk()) { console.log("DB の全部の行の読みは 22時〜翌8時だけ"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "30")) || 30;
  const since = new Date(Date.now() - days * DAY).toISOString();
  const sips: Sip[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("sent_image_properties").select("image_url, conversation_id, created_at, facts")
      .gte("created_at", since).order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(`sent_image_properties: ${error.message}`);
    sips.push(...((data ?? []) as Sip[]));
    if (!data || data.length < 1000) break;
  }
  const rows = sips.filter((r) => r.image_url && !(r.conversation_id && isTestConversation(r.conversation_id)));
  const urls = [...new Set(rows.map((r) => r.image_url))];
  // 同じ URL の詳しい読みの出所と、表の台帳（URL は長いので 20 ずつ）
  const detailModel = new Map<string, string | null>();
  const tableLed = new Map<string, Led>();
  for (let i = 0; i < urls.length; i += 20) {
    const chunk = urls.slice(i, i + 20);
    const [{ data: d, error: de }, { data: t, error: te }] = await Promise.all([
      sb.from("image_details").select("image_url, model").in("image_url", chunk),
      sb.from("image_read_ledgers").select("image_url, ledger, created_at").in("image_url", chunk).not("ledger", "is", null),
    ]);
    if (de) throw new Error(`image_details: ${de.message}`);
    if (te) throw new Error(`image_read_ledgers: ${te.message}`);
    for (const r of (d ?? []) as Array<{ image_url: string; model: string | null }>) detailModel.set(r.image_url, r.model);
    for (const r of (t ?? []) as Array<{ image_url: string; ledger: unknown; created_at: string }>) {
      const l = ledgerFromStored(r.ledger);
      if (l) tableLed.set(r.image_url, { ledger: l, atMs: Date.parse(r.created_at) });
    }
  }
  // 生成ログの台帳（URL ごとに一番早い物）
  const logLed = new Map<string, Led>();
  const logSince = new Date(Date.parse(since) - 7 * DAY).toISOString();
  for (let from = 0; ; from += 200) {
    const { data, error } = await sb.from("aix_generate_log").select("created_at, led:property_details->ledger")
      .gte("created_at", logSince).not("property_details->ledger", "is", null).order("created_at", { ascending: true }).range(from, from + 199);
    if (error) throw new Error(`aix_generate_log: ${error.message}`);
    for (const r of (data ?? []) as Array<{ created_at: string; led: unknown }>) {
      const l = ledgerFromStored(r.led);
      if (!l || logLed.has(l.url)) continue;
      logLed.set(l.url, { ledger: l, atMs: Date.parse(r.created_at) });
    }
    if (!data || data.length < 200) break;
  }
  const images: CanonImage[] = rows.map((r) => {
    const sentMs = Date.parse(r.created_at);
    const cands = [tableLed.get(r.image_url), logLed.get(r.image_url)].filter((x): x is Led => !!x && Number.isFinite(x.atMs) && x.atMs <= sentMs + BEFORE_SLACK_MS);
    const led = cands.sort((a, b) => a.atMs - b.atMs)[0]?.ledger ?? null;
    const facts = r.facts && typeof r.facts === "object" ? r.facts : null;
    const ledFacts = led && led.isProperty && led.items.length === 1 ? (factsFromImageRead(led.items[0]) as Record<string, unknown>) : null;
    return {
      ledgerBefore: !!led && led.isProperty,
      detailSrc: detailSrcOf(detailModel.get(r.image_url) ?? null),
      factsPresent: !!facts,
      factsFromLedger: facts?.read_from === "ledger",
      diff: factDiffFields(ledFacts, facts),
    };
  });
  const a = canonAuditOf(images);
  console.log(canonLineOf(a, days));
  const out = arg("out");
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ days, audit: a }, null, 2)); console.log(`書いた: ${out}`); }
  if (has("write")) {
    const day = jstDay(Date.now());
    const q = canonQualityRows(a, days).map((x) => ({ day, source: "scripts/audit-aix-ledger-canon.ts", ...x }));
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily: ${error.message}`);
    console.log(`quality_daily に ${q.length} 行（${day}）`);
  }
}

if (process.argv[1] && /audit-aix-ledger-canon\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
