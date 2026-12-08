// scripts/find-aix-gaps.ts — 「合う AIX が無い場面」を実データから見つけ、竹内さんが選ぶ提案（aix_feature_suggestions・new_picker）にする
// 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0 の③）。読みは scripts/lib/aix-gap-topics.ts（純関数・試験あり）。
//   読む物: line_watch_turns（番ごとのスタッフの手打ち staff_texts・押した AIX staff_aix・AI の下書き draft_last）だけ。
//   夜（JST 22時〜翌9時）だけ DB を読む（営業時間の重い読みはしない）。
//   既定は --dry（表を出すだけ）。書くのは --write かつスイッチ AIX_GAP_SUGGEST（env の on か rollout_overrides の all・既定 off）の時だけ。同じ題の提案が既にあれば足さない。
//   毎朝の報告の1行: --line（「合う AIX が無い場面: 提案 N（新 M）・AIX があるのに手打ち K番」）
//
// 実行: npx tsx --env-file=.env.local scripts/find-aix-gaps.ts [--days=30] [--dry] [--write] [--line] [--min=3]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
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

  // 2026-12-08: line_watch_turns は見張りの抜き取り（30日 663番）で薄い＝スタッフの手打ち（messages・AIX でない通）を元にする（30日 約870通）。
  //   型 B（下書きが約束・推測）は、その番の line_watch_turns があれば draft_last で見る。AIX が前後15分に送られていたら数えない。
  type Msg = { id: string; conversation_id: string; created_at: string; text: string | null };
  const hits: GapHit[] = [];
  const manual: Msg[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, created_at, text")
      .eq("sender", "staff").or("is_aix_generated.is.null,is_aix_generated.eq.false").gte("created_at", since)
      .order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    manual.push(...((data ?? []) as Msg[]));
    if (!data || data.length < 1000) break;
  }
  const statusCache = new Map<string, string | null>();
  for (const m of manual) {
    const pre = readGapTurn({ id: m.id, conversationId: m.conversation_id, at: m.created_at, staffTexts: [m.text ?? ""], staffAixCount: 0, draft: null });
    if (!pre) continue;
    // 申込以降は対象外（project_post_apply_out_of_scope）
    if (!statusCache.has(m.conversation_id)) {
      const { data: c } = await sb.from("conversations").select("status").eq("id", m.conversation_id).maybeSingle();
      statusCache.set(m.conversation_id, (c as { status?: string | null } | null)?.status ?? null);
    }
    if (DRAFT_SKIP_STATUSES.has((statusCache.get(m.conversation_id) ?? "").trim())) continue;
    const t = Date.parse(m.created_at), lo = new Date(t - 15 * 60_000).toISOString(), hi = new Date(t + 15 * 60_000).toISOString();
    const { count: aixN } = await sb.from("aix_usage_logs").select("id", { count: "exact", head: true }).eq("conversation_id", m.conversation_id).gte("created_at", lo).lte("created_at", hi);
    const { data: wt } = await sb.from("line_watch_turns").select("draft_last").eq("conversation_id", m.conversation_id).lte("created_at", m.created_at).gte("created_at", new Date(t - 6 * 3600_000).toISOString()).order("created_at", { ascending: false }).limit(1);
    const hit = readGapTurn({ id: m.id, conversationId: m.conversation_id, at: m.created_at, staffTexts: [m.text ?? ""], staffAixCount: aixN ?? 0, draft: ((wt ?? [])[0] as { draft_last?: string | null } | undefined)?.draft_last ?? null });
    if (hit) hits.push(hit);
  }
  const manualN = manual.length;
  const buckets = bucketGaps(hits);
  // 2026-12-09 作業員D（AIX_MISSING_BRAIN・竹内さん「ブレインと連携」）: ブレインが返信を選んだ番で言った「合う AIX が無い」（brain_decision_logs.digest.am）を話題ごとに数え、
  //   手打ちの事実の見つけ方と並べる。両方で当たった話題＝強い候補（★）。スイッチが off の間は digest.am が無い＝0（今まで通り）
  const brainBy = new Map<string, { n: number; convs: Set<string>; wants: string[] }>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, am:digest->am").gte("created_at", since).not("digest->am", "is", null).range(from, from + 999);
    if (error) { console.error("digest.am を読めず:", error.message); break; }
    for (const r of (data ?? []) as Array<{ conversation_id: string | null; am: { want?: string; topic?: string | null } | null }>) {
      const key = r.am?.topic ?? "other";
      const cur = brainBy.get(key) ?? { n: 0, convs: new Set<string>(), wants: [] };
      cur.n++; if (r.conversation_id) cur.convs.add(r.conversation_id); if (r.am?.want && cur.wants.length < 3) cur.wants.push(String(r.am.want).slice(0, 30));
      brainBy.set(key, cur);
    }
    if (!data || data.length < 1000) break;
  }
  const topics: Record<string, { label: string; manual: number; brain: number; strong: boolean; conversations: number; coveredBy: string | null; examples: string[]; wants: string[] }> = {};
  for (const b of buckets) topics[b.topicKey] = { label: b.label, manual: b.a + b.b, brain: 0, strong: false, conversations: b.conversations, coveredBy: b.coveredBy, examples: b.examples.map((e) => e.c8), wants: [] };
  for (const [k, v] of brainBy) {
    const t = topics[k] ?? (topics[k] = { label: k, manual: 0, brain: 0, strong: false, conversations: 0, coveredBy: null, examples: [], wants: [] });
    t.brain = v.n; t.wants = v.wants; t.examples = [...new Set([...t.examples, ...[...v.convs].map((c) => c.slice(0, 8))])].slice(0, 5);
  }
  for (const t of Object.values(topics)) t.strong = t.manual > 0 && t.brain > 0 && !t.coveredBy;
  const strongN = Object.values(topics).filter((t) => t.strong).length;
  const props = proposableBuckets(buckets, MIN);
  const coveredManual = buckets.filter((b) => b.coveredBy).reduce((n, b) => n + b.a + b.b, 0);

  // 既にある提案（同じ題）は足さない
  const titles = props.map((b) => String(suggestionRowOf(b, DAYS).suggested_title));
  const { data: exist } = titles.length ? await sb.from("aix_feature_suggestions").select("suggested_title, status").in("suggested_title", titles) : { data: [] as Array<{ suggested_title: string; status: string }> };
  const existSet = new Set(((exist ?? []) as Array<{ suggested_title: string }>).map((e) => e.suggested_title));
  const fresh = props.filter((b) => !existSet.has(String(suggestionRowOf(b, DAYS).suggested_title)));

  // 使われ方の見張り（統括役 12/08）: AIX があるのに手打ちだった話題の上位
  const coveredTop = buckets.filter((b) => b.coveredBy).slice(0, 3).map((b) => `${b.label} ${b.a + b.b}`).join("・");
  const line = `合う AIX が無い場面: 提案 ${props.length}（新 ${fresh.length}）・AIX があるのに手打ち ${coveredManual}番${coveredTop ? `（${coveredTop}）` : ""}（${DAYS}日・手打ちの事実 ${hits.length}番／手打ち ${manualN}通）${brainBy.size ? `・ブレインが言った番 ${[...brainBy.values()].reduce((n, v) => n + v.n, 0)}（両方で当たった強い候補 ${strongN}）` : ""}`;
  // 朝の報告（self-improve）が読む置き場（--json を付けない時は既定の所）
  const jsonOut = args.get("json") ?? join(examCacheRoot(), "aix-gaps.json");
  try {
    mkdirSync(dirname(jsonOut), { recursive: true });
    writeFileSync(jsonOut, JSON.stringify({ at: new Date().toISOString(), days: DAYS, line, proposals: props.map((b) => b.label), fresh: fresh.map((b) => b.label), covered: buckets.filter((b) => b.coveredBy).map((b) => ({ label: b.label, n: b.a + b.b, coveredBy: b.coveredBy })), topics }, null, 2));
  } catch (e) { console.error("json を書けず:", e instanceof Error ? e.message : e); }
  if (LINE_ONLY) { console.log(line); return; }

  console.log(`== find-aix-gaps（${DAYS}日・スタッフの手打ち ${manualN}通・事実の手打ち ${hits.length}＝型A ${hits.filter((x) => x.kind === "A").length}／型B ${hits.filter((x) => x.kind === "B").length}）`);
  for (const b of buckets) {
    const mark = b.coveredBy ? `AIX あり(${b.coveredBy})` : b.topicKey === "other" ? "話題の語なし" : props.includes(b) ? "★提案" : `少ない(<${MIN}番か1会話)`;
    console.log(`\n■ ${b.label} — ${b.a + b.b}番（A ${b.a}・B ${b.b}・${b.conversations}会話）［${mark}］`);
    for (const e of b.examples) console.log(`   ${e.kind} ${e.c8} ${e.at} 手打ち「${e.staff}」${e.draft ? ` ／下書き「${e.draft}」` : ""}`);
  }
  console.log(`\n${line}`);

  if (!WRITE) { console.log("（--dry: 書いていない）"); return; }
  // スイッチ AIX_GAP_SUGGEST（既定 off）: env の on か、段の表 rollout_overrides の all（会話に付かない道具なので all だけ見る）
  const { data: ov } = await sb.from("rollout_overrides").select("stage").eq("switch_name", "AIX_GAP_SUGGEST").maybeSingle();
  const on = (process.env.AIX_GAP_SUGGEST ?? "").trim().toLowerCase() === "on" || String((ov as { stage?: string } | null)?.stage ?? "") === "all";
  if (!on) { console.log("AIX_GAP_SUGGEST が on でないので書かない（既定 off）"); return; }
  for (const b of fresh) {
    const row = suggestionRowOf(b, DAYS), tb = topics[b.topicKey];
    // 2026-12-09 作業員D: ブレインも言った話題は数を足して残す（強い候補・並べる点が2倍）
    if (tb?.brain) row.implementation_notes = JSON.stringify({ ...JSON.parse(String(row.implementation_notes)), brain: tb.brain, strong: tb.strong });
    const { error } = await sb.from("aix_feature_suggestions").insert(row);
    console.log(error ? `書けず: ${b.label} ${error.message}` : `書いた: ${b.label}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
