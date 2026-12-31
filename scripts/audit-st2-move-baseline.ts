// scripts/audit-st2-move-baseline.ts — 第2の竹内の一手の0円の物差し（竹内さん本人の番＝金で、LLM なしの当て方2つの当たりを場面ごとに・スタッフの番＝銀にする番の数も）
//   2026-12-24 夜 作業員W1（台帳 #1639・竹内さんの決め be7569b1・統括役 12/24 20時「金＝竹内さんの実際の番・銀＝第2の竹内の予想…場面ごとに線を超えた所だけ」）。
//   決め方は scripts/lib/st2-move-baseline.ts（純関数）。番の分けは本番の一致の物差し（reply-match-daily.classifyTurn・本物の外れの表の作りと同じ2つの直しを on）、
//   正解の符号は本物の外れの表と同じ線（realmiss-table.staffCodesOf・返事のまとまりの送信・申込以降・内覧の挨拶だけ・スタッフだけが知る事の手打ちは外す）。W2 の物は読むだけ
//   読む物: line_watch_turns（窓の中の判定の付いた番・1,000行ずつ）。書く物は --json のファイルだけ（DB に書かない・LLM なし・費用 0）
//   DB を読むのは夜だけ（22〜8時 JST・--force-day は統括役の許しがある時だけ）。画面とファイルには数・場面・符号だけ（会話の文・名前は出さない）
// 実行: npx tsx --env-file=.env.local scripts/audit-st2-move-baseline.ts [--days=90] [--staff-days=28] [--json=<出力>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { classifyTurn, type WatchTurn } from "./lib/reply-match-daily";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { burstRouteOf, greetingOnlyFirstSend, OUT_OF_SCOPE_SCENE_RE, POST_APPLY_TEXT_RE, staffCodesOf, staffTextsOf, type RealmissRow } from "./lib/realmiss-table";
import { evalBaselines, rateBand, sceneLine, ST2_LINE_DRAFT, type GoldTurn } from "./lib/st2-move-baseline";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const days = Math.max(1, Number(arg("days") ?? 90) || 90);
const staffDays = Math.max(1, Number(arg("staff-days") ?? 28) || 28);
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

type Row = RealmissRow & { tpo_label?: string | null };
/** 金にする番の正解（本物の外れの表の守りの番と同じ外し方・外れの番も入れる＝竹内さんがした一手そのもの） */
function goldOf(r: Row, c: ReturnType<typeof classifyTurn>): { route: "reply" | "aix"; codes: string[] } | { skip: string } {
  if (c.skip) return { skip: c.skip };
  if (!c.staffRoute) return { skip: "no_staff_route" };
  if (OUT_OF_SCOPE_SCENE_RE.test(String(r.scene_key ?? ""))) return { skip: "out_of_scope_scene" };
  if (POST_APPLY_TEXT_RE.test(staffTextsOf(r).map((t) => t.text).join("\n").normalize("NFKC"))) return { skip: "post_apply_text" };
  if (greetingOnlyFirstSend(r)) return { skip: "greeting_only" };
  const route = burstRouteOf(r) ?? c.staffRoute;
  const staffOnly = arr(((r.verdict_detail ?? {}) as { facts?: { staffOnly?: unknown } }).facts?.staffOnly).filter((k) => k !== "name");
  if (staffOnly.length && route === "reply") return { skip: "staff_only_text" };
  const codes = staffCodesOf(r, route);
  if (!codes.length) return { skip: "no_codes" };
  return { route, codes };
}

async function main() {
  const t0 = Date.now();
  if (jstHour >= 8 && jstHour < 22 && !has("force-day")) { console.error(`今は JST ${jstHour}時。line_watch_turns を読むのは 22〜8時だけ（--force-day は統括役の許しがある時だけ）`); process.exit(2); }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const nowMs = Date.now();
  const since = new Date(nowMs - Math.max(days, staffDays) * 86_400_000).toISOString();
  let pages = 0;
  const { data, error } = await fetchAllRowsResult<Row>((f, t) => { pages++; return sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, tpo_label, draft_last, staff_texts, staff_aix")
    .gte("customer_turn_at", since).not("verdict", "is", null).order("id").range(f, t) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>; }, { label: "line_watch_turns" });
  if (error) { console.error(`読めない（${error.message.slice(0, 160)}・読み ${pages}回・${Math.round((Date.now() - t0) / 1000)}秒）`); process.exit(1); }
  const rows = data ?? [];
  // 本番の一致の物差しの直し2つ（本物の外れの表の作り scripts/realmiss-table-build.ts と同じ）
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on";
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const goldFrom = nowMs - days * 86_400_000, staffFrom = nowMs - staffDays * 86_400_000;
  const gold: GoldTurn[] = [];
  const skips: Record<string, number> = {};
  const silver: Record<string, { employee: number; unknown: number; takeuchi: number }> = {};
  for (const r of rows) {
    const c = classifyTurn(r as unknown as WatchTurn, isTest);
    const g = goldOf(r, c);
    const atMs = Date.parse(r.customer_turn_at);
    const scene = r.scene_key || "場面なし";
    if ("skip" in g) { const k = `${c.writerTakeuchi ? "竹内さん" : "ほか"}:${g.skip}`; skips[k] = (skips[k] ?? 0) + 1; continue; }
    if (atMs >= staffFrom) {
      const w = String(((r.verdict_detail ?? {}) as { staff_writer?: unknown }).staff_writer ?? "");
      const s = silver[scene] ?? (silver[scene] = { employee: 0, unknown: 0, takeuchi: 0 });
      if (c.writerTakeuchi) s.takeuchi++; else if (w === "employee") s.employee++; else s.unknown++;
    }
    if (c.writerTakeuchi && atMs >= goldFrom) gold.push({ key: `${String(r.conversation_id).slice(0, 8)}@${r.customer_turn_at}`, conv: r.conversation_id, at: r.customer_turn_at, scene, tpo: r.tpo_label ?? null, route: g.route, codes: g.codes });
  }
  const ev = evalBaselines(gold);
  const band = (h: { n: number; route: number; code: number }) => ({ ...h, routeBand: rateBand(h.route, h.n), codeBand: rateBand(h.code, h.n) });
  const silverAll = Object.values(silver).reduce((a, s) => ({ employee: a.employee + s.employee, unknown: a.unknown + s.unknown, takeuchi: a.takeuchi + s.takeuchi }), { employee: 0, unknown: 0, takeuchi: 0 });
  console.log(`### 第2の竹内の一手の0円の物差し（金＝竹内さん本人の番 ${days}日・先を見ない・線の案 n≥${ST2_LINE_DRAFT.minN}・下の端 道${ST2_LINE_DRAFT.routeLow}%・符号${ST2_LINE_DRAFT.codeLow}%）`);
  console.log(sceneLine(ev.all));
  for (const e of ev.perScene) console.log(sceneLine(e));
  console.log(`### 銀にする番の数（${staffDays}日・判定の付いた番・外す番を除く）: 竹内さん ${silverAll.takeuchi}・従業員 ${silverAll.employee}・書き手が分からない ${silverAll.unknown}`);
  for (const [scene, s] of Object.entries(silver).sort((a, b) => (b[1].employee + b[1].unknown) - (a[1].employee + a[1].unknown)).slice(0, 20)) console.log(`- ${scene}: 竹内さん ${s.takeuchi}・従業員 ${s.employee}・分からない ${s.unknown}`);
  console.log(`  外した番: ${Object.entries(skips).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  読んだ番 ${rows.length}・読み ${pages}回・${Math.round((Date.now() - t0) / 100) / 10}秒`);
  const out = arg("json");
  if (out) {
    writeFileSync(out, JSON.stringify({
      at: new Date().toISOString(), days, staffDays, line: ST2_LINE_DRAFT, rows: rows.length, pages, ms: Date.now() - t0,
      gold: { n: gold.length, all: { ...ev.all, majority: band(ev.all.majority), nearest: band(ev.all.nearest) }, perScene: ev.perScene.map((e) => ({ ...e, majority: band(e.majority), nearest: band(e.nearest) })) },
      silver: { all: silverAll, perScene: silver }, skips,
    }, null, 1));
    console.log(`  書いた: ${out}`);
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
