// scripts/strategy-kb-link.ts — 今までの設計知見と第2の竹内の考えを作戦の表の葉に結び、穴を出す（台帳 #1681 ④・2026-12-25 作業員W1・読むだけ・LLM 0・費用0）
//
// 読む物: system_design_thinking（現行・P0〜P2 の題・札・段＝頁ごと／話題に当たる行と葉の kb 欄の行だけ本文）・takeuchi_thoughts（id だけ）
// 書く物: <exam-cache>/strategy-table/kb-links.json（葉ごとの決まり・結び付かない決まり・決まりの無い葉・話題ごとの数・考えの結び）＋日付つきの写し
//   語の当たりは候補（迷う物は夜に DeepSeek で確かめる＝別の回）。出力は手元だけ（設計知見の題を含む・外に出さない）
// 実行: npx tsx --env-file=.env.local scripts/strategy-kb-link.ts [--out=<dir>] [--no-write]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { kbTopicsOf, kbLinkReportOf, kbLinkMorningLine, type KbRow } from "./lib/strategy-kb-link";
import { STRATEGY_LEAVES, STRATEGY_THOUGHT_LINKS, thoughtUnlinked } from "../app/lib/strategy-table";
// 2026-12-26 統括役（#1827）: 作戦の表はお客様の番の表＝仕事の進め方の考え（場面 work）は「結ばない考え」に数えない
import { ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("環境変数（NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY）が無い（--env-file=.env.local で）"); process.exit(2); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const t0 = Date.now();
  let reads = 0;
  type Head = { id: string; title: string | null; tags: string[] | null; priority: number | null };
  const heads = await fetchAllRows<Head>((from, to) => { reads++; return sb.from("system_design_thinking").select("id,title,tags,priority").eq("is_current", true).lte("priority", 2).order("id").range(from, to); }, { label: "system_design_thinking 題" });
  const kb8 = new Set(STRATEGY_LEAVES.flatMap((l) => l.kb.map((k) => k.toLowerCase())));
  const want = heads.filter((h) => kbTopicsOf({ title: h.title ?? "", tags: h.tags }).length > 0 || kb8.has(h.id.slice(0, 8).toLowerCase()));
  const insight = new Map<string, string>();
  for (let i = 0; i < want.length; i += 100) {
    const ids = want.slice(i, i + 100).map((h) => h.id);
    reads++;
    const { data, error } = await sb.from("system_design_thinking").select("id,insight").in("id", ids);
    if (error) throw new Error(`system_design_thinking 本文: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; insight: string | null }>) insight.set(r.id, r.insight ?? "");
  }
  reads++;
  const { data: th, error: thErr } = await sb.from("takeuchi_thoughts").select("id").not("scenes", "cs", ST2_NOT_WORK_CS).limit(500);
  if (thErr) throw new Error(`takeuchi_thoughts: ${thErr.message}`);
  const sec = Math.round((Date.now() - t0) / 100) / 10;

  const rows: KbRow[] = want.map((h) => ({ id: h.id, title: h.title ?? "", tags: h.tags, priority: h.priority, insight: insight.get(h.id) ?? "" }));
  const r = kbLinkReportOf(rows);
  const thoughtIds = ((th ?? []) as Array<{ id: string }>).map((x) => x.id);
  const linkedIds = new Set(STRATEGY_THOUGHT_LINKS.map((x) => x.id));
  const thoughts = { all: thoughtIds.length, linked: thoughtIds.filter((id) => linkedIds.has(id)).length, unlinked: thoughtUnlinked(thoughtIds), inTableNotInDb: [...linkedIds].filter((id) => !thoughtIds.includes(id)) };
  const line = kbLinkMorningLine(r, STRATEGY_LEAVES.length, thoughts);
  const out = { generatedAt: new Date().toISOString(), reads, seconds: sec, headRows: heads.length, ...r, thoughts, morningLine: line,
    note: "語の当たりは候補（結びの正しさは夜に DeepSeek で確かめる・段3 で葉の決まりとして引く前に）。決まりの無い葉＝竹内さんに聞く候補・結び付かない決まり＝表に無い作戦か退役の候補" };
  if (!has("no-write")) {
    const dir = arg("out") || join(examCacheRoot(), "strategy-table");
    mkdirSync(dir, { recursive: true });
    const dated = join(dir, `kb-links-${jstDay(Date.now()).replace(/-/g, "")}.json`);
    writeFileSync(dated, `${JSON.stringify(out, null, 1)}\n`);
    copyFileSync(dated, join(dir, "kb-links.json"));
    console.log(`書いた: ${dir}（kb-links と日付つきの写し）`);
  }
  console.log(`\n■ ${line}`);
  console.log(`  読み ${reads}回・${sec}秒・現行 P0〜P2 の題 ${heads.length}行・話題に当たる ${r.topicRows}行（本文を読んだ ${want.length}行）`);
  console.log(`  話題ごと（行／葉に結んだ／欄に結ぶ候補）: ${Object.entries(r.byTopic).map(([k, v]) => `${k} ${v.rows}/${v.leaf}/${v.field}`).join("・")}`);
  console.log(`  欄に結ぶ候補: ${Object.entries(r.byField).map(([k, v]) => `${k} ${v.length}`).join("・")}`);
  console.log(`  決まり（P0〜P1）の無い葉 ${r.ruleless.length}: ${r.ruleless.join("・") || "なし"}`);
  console.log(`  何の決まりも無い葉 ${r.bare.length}: ${r.bare.join("・") || "なし"}`);
  console.log(`  どこにも結ばない決まり ${r.unlinked.length}（P0〜P1 ${r.unlinked.filter((x) => (x.p ?? 9) <= 1).length}）: ${r.unlinked.map((x) => x.id8).join("・")}`);
  console.log(`  葉ごとの決まりの数（直に／語で・P0〜P1 だけ）: ${STRATEGY_LEAVES.map((l) => `${l.id} ${r.byLeaf[l.id].direct.length}/${r.byLeaf[l.id].matched.filter((x) => (x.p ?? 9) <= 1).length}`).join("・")}`);
  console.log(`  第2の竹内の考え: ${thoughts.linked}/${thoughts.all} を結んだ・結びの無い考え ${thoughts.unlinked.join("・") || "なし"}・表にあって DB に無い ${thoughts.inTableNotInDb.join("・") || "なし"}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(2); });
