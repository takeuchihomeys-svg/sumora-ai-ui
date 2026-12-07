// scripts/measure-ledger-room-jo.ts — 台帳の書き起こしに間取り図の部屋の帖を写す（IMAGE_LEDGER_ROOM_JO）の off/on の費用・秒・写した帖（2026-12-03 作業員A）
//   memory/test_protocol_brain.md どおり: LLM_TEST_MODE=deepseek-all・入口 setupLlmTest・読みの記録はテスト専用の会話 YUMA4 に付ける（お客様の会話に LLM の記録を付けない）。
//   材料: 直近の物件オススメの生成ログに残った台帳の画像（物件の資料・kind=property だけ＝見積書・書類は使わない）。画像は物件の募集資料で個人の値は無い
//   off/on は別の実行に分ける（route=script:ledger-room-jo-<mode> で費用を分けて数える）。
//   実行: LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/measure-ledger-room-jo.ts --mode=off|on [--n=5] [--rows=40] [--out=<json>]
//   --out: 読んだ台帳を url→台帳 の JSON に書く（scripts/audit-rec-jo-ledger.ts --ledgers= で当て直す・scratchpad に置く）
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { setupLlmTest, type LlmTestHarness } from "./lib/llm-test-harness";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const mode = arg("mode", "off") === "on" ? "on" : "off";
const n = Number(arg("n", "5"));
const rowsN = Number(arg("rows", "40"));
const outPath = arg("out", "");
const YUMA4 = "40f0db25-5fa9-4b96-bc19-3e1e5aba20c2";

let h: LlmTestHarness | null = null;
async function main() {
  h = await setupLlmTest(`ledger-room-jo-${mode}`);
  process.env.IMAGE_LEDGER_ROOM_JO = mode;
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { joClaimsInText, ledgerJoValues } = await import("../app/lib/rec-jo-ledger");
  // 監査と同じ並び（直近60日・🌟・帖の数がある）から、台帳の画像（物件の資料）を取る
  const { data } = await sb.from("aix_generate_log").select("created_at, conversation_id, generated_text, ledger:property_details->ledger")
    .eq("action_type", "property_recommendation").gte("created_at", new Date(Date.now() - 60 * 86400_000).toISOString())
    .order("created_at", { ascending: false }).limit(Math.max(rowsN * 4, 100));
  const rows = ((data ?? []) as Array<{ generated_text: string | null; conversation_id: string | null; ledger: { url?: string; kind?: string } | null }>)
    .filter((r) => r.conversation_id && (r.generated_text ?? "").trim().startsWith("🌟") && joClaimsInText(r.generated_text ?? "").length > 0).slice(0, rowsN);
  const urls = [...new Set(rows.filter((r) => r.ledger?.url && r.ledger.kind === "property").map((r) => String(r.ledger!.url)))].slice(0, n);
  const m = await import("../app/lib/image-read-ledger");
  const out: Record<string, unknown> = outPath && existsSync(outPath) ? JSON.parse(readFileSync(outPath, "utf8")) : {};
  const per: Array<{ i: number; ms: number; truncated: boolean; tlen: number; roomLine: boolean; jo: number[]; linesJo: number; itemsJo: boolean }> = [];
  for (const [i, url] of urls.entries()) {
    const t = Date.now();
    const l = await m.readLedgerFreshForTest(url, { conversationId: YUMA4, timeoutMs: 45_000 });
    const ms = Date.now() - t;
    if (!l) { console.log(`#${i} 読めない ${ms}ms`); continue; }
    out[url] = l;
    const roomLine = /間取り図の部屋\s*[:：]/.test(l.transcript);
    per.push({
      i, ms, truncated: l.truncated, tlen: l.transcript.length, roomLine, jo: ledgerJoValues(l),
      // 2通目・物件出しへの道: 条件の行（lines）と物件の一覧（items）に帖が入ったか（items は間取りの字だけが段の材料）
      linesJo: l.lines.filter((x) => /\d\s*(?:帖|畳)/.test(x)).length,
      itemsJo: l.items.some((it) => /\d\s*(?:帖|畳)/.test(String(it.floorPlan ?? ""))),
    });
    console.log(`#${i} ${mode} ${ms}ms 切れ=${l.truncated} 字数=${l.transcript.length} 部屋の行=${roomLine} 帖=${ledgerJoValues(l).join("・") || "-"} 行の帖=${per[per.length - 1].linesJo} 間取りの字に帖=${per[per.length - 1].itemsJo}`);
  }
  if (outPath) writeFileSync(outPath, JSON.stringify(out));
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
  console.log(JSON.stringify({ mode, images: urls.length, read: per.length, avgMs: avg(per.map((p) => p.ms)), roomLine: per.filter((p) => p.roomLine).length, truncated: per.filter((p) => p.truncated).length, withJo: per.filter((p) => p.jo.length).length, linesJo: per.reduce((a, p) => a + p.linesJo, 0), itemsJo: per.filter((p) => p.itemsJo).length }));
}
main().catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { if (h) await h.finish(); setTimeout(() => process.exit(process.exitCode ?? 0), 500); });
