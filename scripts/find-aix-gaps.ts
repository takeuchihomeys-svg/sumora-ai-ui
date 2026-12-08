// scripts/find-aix-gaps.ts — 「合う AIX が無い場面」を実データから見つけ、竹内さんが選ぶ提案（aix_feature_suggestions・new_picker）にする
// 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0 の③）。読みは scripts/lib/aix-gap-topics.ts（純関数・試験あり）。
//   読む物: line_watch_turns（番ごとのスタッフの手打ち staff_texts・押した AIX staff_aix・AI の下書き draft_last）だけ。
//   夜（JST 22時〜翌9時）だけ DB を読む（営業時間の重い読みはしない）。
//   既定は --dry（表を出すだけ）。書くのは --write かつスイッチ AIX_GAP_SUGGEST=on の時だけ（既定 off）。同じ題の提案が既にあれば足さない。
//   毎朝の報告の1行: --line（「合う AIX が無い場面: 提案 N（新 M）・AIX があるのに手打ち K番」）
//
// 実行: npx tsx --env-file=.env.local scripts/find-aix-gaps.ts [--days=30] [--dry] [--write] [--line] [--min=3]
import { createClient } from "@supabase/supabase-js";
import { DRAFT_SKIP_STATUSES } from "../app/lib/conversation-status";
import { readGapTurn, bucketGaps, proposableBuckets, suggestionRowOf, type GapHit } from "./lib/aix-gap-topics";

const args = new Map<string, string>();
for (const a of process.argv.slice(2)) { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); if (m) args.set(m[1], m[2] ?? "true"); }
const DAYS = Number(args.get("days") ?? "30");
const MIN = Number(args.get("min") ?? "3");
const WRITE = args.has("write") && !args.has("dry");
const LINE_ONLY = args.has("line");

function jstHour(): number { return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24; }

(async () => {
  const h = jstHour();
  if (h >= 9 && h < 22 && !args.has("force-daytime")) { console.error(`今は JST ${h}時＝営業時間。DB の読みは22時〜翌9時だけ（--force-daytime は統括役の許しがある時だけ）`); process.exit(3); }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定（--env-file=.env.local）"); process.exit(2); }
  const sb = createClient(url, key);
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();

  type Row = { id: number; conversation_id: string; created_at: string; staff_texts: Array<{ text?: string | null }> | null; staff_aix: unknown[] | null; draft_last: string | null; conv_status: string | null };
  const hits: GapHit[] = [];
  let read = 0, manual = 0;
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("line_watch_turns")
      .select("id, conversation_id, created_at, staff_texts, staff_aix, draft_last, conv_status")
      .gte("created_at", since).order("id", { ascending: true }).range(from, from + 499);
    if (error) throw error;
    for (const r of (data ?? []) as Row[]) {
      read++;
      // 申込以降は対象外（project_post_apply_out_of_scope）
      if (DRAFT_SKIP_STATUSES.has((r.conv_status ?? "").trim())) continue;
      const staffTexts = (r.staff_texts ?? []).map((s) => String(s?.text ?? "")).filter(Boolean);
      const aixN = (r.staff_aix ?? []).length;
      if (staffTexts.length && !aixN) manual++;
      const hit = readGapTurn({ id: r.id, conversationId: r.conversation_id, at: r.created_at, staffTexts, staffAixCount: aixN, draft: r.draft_last });
      if (hit) hits.push(hit);
    }
    if (!data || data.length < 500) break;
  }
  const buckets = bucketGaps(hits);
  const props = proposableBuckets(buckets, MIN);
  const coveredManual = buckets.filter((b) => b.coveredBy).reduce((n, b) => n + b.a + b.b, 0);

  // 既にある提案（同じ題）は足さない
  const titles = props.map((b) => String(suggestionRowOf(b, DAYS).suggested_title));
  const { data: exist } = titles.length ? await sb.from("aix_feature_suggestions").select("suggested_title, status").in("suggested_title", titles) : { data: [] as Array<{ suggested_title: string; status: string }> };
  const existSet = new Set(((exist ?? []) as Array<{ suggested_title: string }>).map((e) => e.suggested_title));
  const fresh = props.filter((b) => !existSet.has(String(suggestionRowOf(b, DAYS).suggested_title)));

  const line = `合う AIX が無い場面: 提案 ${props.length}（新 ${fresh.length}）・AIX があるのに手打ち ${coveredManual}番（${DAYS}日・手打ちの事実 ${hits.length}番／手打ち ${manual}番）`;
  if (LINE_ONLY) { console.log(line); return; }

  console.log(`== find-aix-gaps（${DAYS}日・読んだ番 ${read}・手打ちだけの番 ${manual}・事実の手打ち ${hits.length}＝型A ${hits.filter((x) => x.kind === "A").length}／型B ${hits.filter((x) => x.kind === "B").length}）`);
  for (const b of buckets) {
    const mark = b.coveredBy ? `AIX あり(${b.coveredBy})` : b.topicKey === "other" ? "話題の語なし" : props.includes(b) ? "★提案" : `少ない(<${MIN}番か1会話)`;
    console.log(`\n■ ${b.label} — ${b.a + b.b}番（A ${b.a}・B ${b.b}・${b.conversations}会話）［${mark}］`);
    for (const e of b.examples) console.log(`   ${e.kind} ${e.c8} ${e.at} 手打ち「${e.staff}」${e.draft ? ` ／下書き「${e.draft}」` : ""}`);
  }
  console.log(`\n${line}`);

  if (!WRITE) { console.log("（--dry: 書いていない）"); return; }
  const on = (process.env.AIX_GAP_SUGGEST ?? "").trim().toLowerCase() === "on";
  if (!on) { console.log("AIX_GAP_SUGGEST が on でないので書かない（既定 off）"); return; }
  for (const b of fresh) {
    const { error } = await sb.from("aix_feature_suggestions").insert(suggestionRowOf(b, DAYS));
    console.log(error ? `書けず: ${b.label} ${error.message}` : `書いた: ${b.label}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
