// scripts/takeuchi-hist.ts — 竹内さんの過去の番の傾向の地図と、竹内さんの番の表の候補を作る（LLM なし・DB は読むだけ・本番に書かない・spec.json に書かない）
//
// 2026-12-23 作業員W1（台帳 #1434・竹内さんの決め KB e7be4f09・統括役の承認 12/23）。決まりと部品は scripts/lib/takeuchi-hist.ts:
//   ① 見張りの番（line_watch_turns）を本番の一致の物差し（reply-match-daily.classifyTurn・物差しの直し2つ on＝本物の外れの表の作りと同じ）で分け、
//      まとまりの送信の端末の印（messages）で書き手を決める。文の癖だけの番は「書き手:たぶん」で数えるだけ
//   ② 1番ずつ: 場面（ブレインの道に引きずられない場面）・お客様の型（その時点の条件欄・customerAt）・会話の段（送った物件・内覧・見積書の有無）・
//      お客様の文の印・竹内さんの一手（最初の一手・順・二段）・書き方の部品・本番の AI の一手
//   ③ 地図: 場面×お客様の型・場面×段・前の一手（その前の番でスタッフが最後にした事）×場面・場面だけ。端末で確かな竹内さんの番が5番以上で一番多い一手が過半数の升だけ決まりの候補。
//      前半と後半で一番多い一手が変わった升・今の AI（直近30日）の一番多い一手が違う升は「決めと食い違う候補」に出す（新しい決めを先にする・読んで分ける）
//   ④ 表の候補: 本物の外れの表の作り（realmiss-table.missSpecOf／guardSpecOf）を通した外れ・守り（会話 id・本文は出さない＝見張りの id だけ）
//   お客様の文・名前は出さない（見張りの id・会話の頭8字・場面・符号だけ）。昼（JST 9〜22時）は7日までの見本だけ（全部の読みは夜）
//
// 使い方:
//   昼の見本（7日まで）: npx tsx --env-file=.env.local scripts/takeuchi-hist.ts --since=2026-12-15 --until=2026-12-21
//   夜の全部:            npx tsx --env-file=.env.local scripts/takeuchi-hist.ts --since=2026-07-01 --until=2026-12-22 --out=<置き場の dir>
//   --ids=20732,22160,…  その番の升と一手も出す
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { classifyTurn, type WatchTurn } from "./lib/reply-match-daily";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { customerAt, isCustomerSend, type ConditionHistoryRow } from "../app/lib/scoring-learning-episodes";
import { conversationPatternOf, customerPatternOf, type PatternConditions } from "../app/lib/customer-pattern";
import { PORTAL_URL_RE } from "../app/lib/condition-source-gate";
import { isApplicationFormMessage } from "../app/lib/application-form-detect";
import { tallyReasons, type TurnClassLite } from "./lib/realmiss-table";
import { UNIT_USD } from "./lib/exam-brain";
import {
  FLAG_JA, flagSplitOf, isSure, lastMoveOf, MIN_N, rotationPlanOf, sourceTableOf, tableItemOf, takeuchiTurnOf, trendMapOf, WRITER_JA, MAP_EXCLUDE_JA,
  type Cell, type Flags, type HistRow, type StaffMsg, type TakeuchiTurn,
} from "./lib/takeuchi-hist";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const jstStart = (day: string) => new Date(Date.parse(`${day}T00:00:00+09:00`)).toISOString();
const jstHour = () => new Date(Date.now() + 9 * 3_600_000).getUTCHours();
const chunks = <T,>(xs: T[], n: number) => { const o: T[][] = []; for (let i = 0; i < xs.length; i += n) o.push(xs.slice(i, i + n)); return o; };
type Row = Record<string, unknown>;
const CUST_COLS = "id, rent_max, max_rent, rent_min, floor_plan, layout, walk_minutes, building_age, initial_cost_limit, preferences, ng_points, other_requests, additional_conditions, pet, move_in_time, created_at, floor_area_min, raw_format_text, desired_area, commute_station, commute_minutes, requirement_strength, profile_label, parent_customer_id, status";
const PROP_IMG = new Set(["floor_plan", "property_photo"]);
const VIEWING_AIX = new Set(["viewing_invite", "meeting_place", "viewing_schedule"]);
const DAY_MS = 86_400_000;
/** 昼に読んでよい窓（日） */
const DAYTIME_MAX_DAYS = 7;

async function main() {
  const since = arg("since"), until = arg("until");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error("--since・--until は YYYY-MM-DD（JST）");
  const days = Math.round((Date.parse(jstStart(until)) - Date.parse(jstStart(since))) / DAY_MS) + 1;
  if (jstHour() >= 9 && jstHour() < 22 && days > DAYTIME_MAX_DAYS) { console.log(`営業時間（JST 9〜22時）は ${DAYTIME_MAX_DAYS}日までの見本だけ（今は ${days}日）。全部の読みは夜に回す`); return; }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（見張りの表は公開キーでは読めない）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const untilNext = new Date(Date.parse(jstStart(until)) + DAY_MS).toISOString();
  const page = <T,>(label: string, q: (f: number, t: number) => unknown) => fetchAllRowsResult<T>((f, t) => q(f, t) as PromiseLike<{ data: T[] | null; error: { message: string } | null }>, { label });
  const must = <T,>(r: { data: T[] | null; error: { message: string } | null }, what: string): T[] => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data ?? []; };

  // ① 見張りの番
  const rows = must(await page<HistRow>("line_watch_turns", (f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix, tpo_label, decision_id")
    .gte("customer_turn_at", jstStart(since)).lt("customer_turn_at", untilNext).order("id").range(f, t)), "line_watch_turns");
  const convIds = [...new Set(rows.map((r) => r.conversation_id))];
  const lo = new Date(Date.parse(jstStart(since)) - DAY_MS).toISOString(), hi = new Date(Date.parse(untilNext) + 2 * DAY_MS).toISOString();
  // ② スタッフの通（端末の印・本文は読まない）・お客様の通（印のため・出さない）・会話→お客様・AIX の記録
  const staff = new Map<string, StaffMsg[]>(), cust = new Map<string, Array<{ atMs: number; text: string; img: string | null }>>();
  const pcOf = new Map<string, string>(), aixOf = new Map<string, Array<{ type: string; atMs: number }>>();
  for (const c of chunks(convIds, 40)) {
    for (const m of must(await page<Row>("messages:staff", (f, t) => sb.from("messages").select("conversation_id, created_at, staff_writer, staff_writer_source, is_aix_generated")
      .in("conversation_id", c).eq("sender", "staff").gte("created_at", lo).lt("created_at", hi).order("id").range(f, t)), "messages:staff")) {
      const k = String(m.conversation_id); if (!staff.has(k)) staff.set(k, []);
      staff.get(k)!.push({ atMs: Date.parse(String(m.created_at)), writer: (m.staff_writer as string | null) ?? null, source: (m.staff_writer_source as string | null) ?? null, aix: m.is_aix_generated === true });
    }
    for (const m of must(await page<Row>("messages:customer", (f, t) => sb.from("messages").select("conversation_id, created_at, text, image_type")
      .in("conversation_id", c).eq("sender", "customer").lt("created_at", hi).order("id").range(f, t)), "messages:customer")) {
      const k = String(m.conversation_id); if (!cust.has(k)) cust.set(k, []);
      cust.get(k)!.push({ atMs: Date.parse(String(m.created_at)), text: String(m.text ?? ""), img: (m.image_type as string | null) ?? null });
    }
    const { data: cv, error: ce } = await sb.from("conversations").select("id, property_customer_id").in("id", c);
    if (ce) throw new Error(`conversations: ${ce.message}`);
    for (const r of (cv ?? []) as Row[]) if (r.property_customer_id) pcOf.set(String(r.id), String(r.property_customer_id));
    for (const a of must(await page<Row>("aix_usage_logs", (f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at")
      .in("conversation_id", c).in("aix_type", [...VIEWING_AIX, "estimate_sheet"]).lt("created_at", hi).order("id").range(f, t)), "aix_usage_logs")) {
      const k = String(a.conversation_id); if (!aixOf.has(k)) aixOf.set(k, []);
      aixOf.get(k)!.push({ type: String(a.aix_type), atMs: Date.parse(String(a.created_at)) });
    }
  }
  // ブレインの決めの出所（brain_decision_logs.decision_source・決め打ち・見張り・合図の名）
  const decisionIds = [...new Set(rows.map((r) => String((r as HistRow & { decision_id?: string | null }).decision_id ?? "")).filter(Boolean))];
  const srcOf = new Map<string, string | null>();
  for (const c of chunks(decisionIds, 100)) { // uuid 100個で URL が約 3.7k 字（GET の長さの上限の内）
    const { data: ds, error: de } = await sb.from("brain_decision_logs").select("id, decision_source").in("id", c);
    if (de) throw new Error(`brain_decision_logs: ${de.message}`);
    for (const d of (ds ?? []) as Row[]) srcOf.set(String(d.id), (d.decision_source as string | null) ?? null);
  }
  for (const xs of staff.values()) xs.sort((a, b) => a.atMs - b.atMs);
  for (const xs of cust.values()) xs.sort((a, b) => a.atMs - b.atMs);
  // ③ その時点の条件欄（型）と送った物件（段）
  const pcs = [...new Set(pcOf.values())];
  const custRow = new Map<string, Row>(), hist = new Map<string, ConditionHistoryRow[]>(), sents = new Map<string, Row[]>();
  for (const c of chunks(pcs, 80)) {
    for (const r of must(await page<Row>("property_customers", (f, t) => sb.from("property_customers").select(CUST_COLS).in("id", c).order("id").range(f, t)), "property_customers")) custRow.set(String(r.id), r);
    for (const h of must(await page<Row>("property_condition_history", (f, t) => sb.from("property_condition_history").select("property_customer_id, changed_field, old_value, created_at").in("property_customer_id", c).order("id").range(f, t)), "property_condition_history")) {
      const k = String(h.property_customer_id); if (!hist.has(k)) hist.set(k, []);
      hist.get(k)!.push({ changed_field: String(h.changed_field), old_value: h.old_value, created_at: String(h.created_at) });
    }
    for (const s of must(await page<Row>("sent_properties", (f, t) => sb.from("sent_properties").select("property_customer_id, sent_at, delivery, source").in("property_customer_id", c).order("id").range(f, t)), "sent_properties")) {
      const k = String(s.property_customer_id); if (!sents.has(k)) sents.set(k, []);
      sents.get(k)!.push(s);
    }
  }

  // ④ 1番ずつ（本番の一致の物差し・物差しの直し2つ on＝本物の外れの表の作りと同じ）
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_BURST_ROUTE = "off";
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const turns: TakeuchiTurn[] = [], clsOf = new Map<number, TurnClassLite>(), rowOf = new Map<number, HistRow>();
  for (const r of rows) { clsOf.set(r.id, classifyTurn(r as unknown as WatchTurn, isTest) as unknown as TurnClassLite); rowOf.set(r.id, r); }
  // その前の番でスタッフが最後にした事（同じ会話・時刻の順・同じ番の重ねは鎖に入れない）
  const prevOf = new Map<number, string>(), chain = new Map<string, HistRow[]>();
  for (const r of rows) { if (clsOf.get(r.id)!.skip === "duplicate_turn") continue; if (!chain.has(r.conversation_id)) chain.set(r.conversation_id, []); chain.get(r.conversation_id)!.push(r); }
  for (const xs of chain.values()) {
    xs.sort((a, b) => a.customer_turn_at.localeCompare(b.customer_turn_at) || a.id - b.id);
    xs.forEach((r, i) => prevOf.set(r.id, i === 0 ? "前:なし" : `前:${lastMoveOf(xs[i - 1])}`));
  }
  for (const r of rows) {
    const c = clsOf.get(r.id)!;
    const t0 = Date.parse(r.customer_turn_at), t1 = Date.parse(String(r.customer_last_at || r.customer_turn_at));
    const cm = cust.get(r.conversation_id) ?? [];
    const own = cm.filter((m) => m.atMs >= t0 - 1_000 && m.atMs <= t1 + 1_000 && !isApplicationFormMessage(m.text).detected);
    const atIso = String(r.customer_last_at || r.customer_turn_at), atMs = Date.parse(atIso);
    const pc = pcOf.get(r.conversation_id) ?? null, base = pc ? custRow.get(pc) : undefined;
    const pattern = base ? customerPatternOf(customerAt(base, hist.get(pc as string) ?? [], atIso).c as PatternConditions).patternKey : null;
    const before = cm.filter((m) => m.atMs < t0 - 1_000);
    const ax = (aixOf.get(r.conversation_id) ?? []).filter((a) => a.atMs < atMs);
    const cp = conversationPatternOf({
      broughtProperties: before.filter((m) => PORTAL_URL_RE.test(m.text) || PROP_IMG.has(String(m.img ?? ""))).length,
      sentBefore: pc ? (sents.get(pc) ?? []).filter((s) => isCustomerSend(s) && Date.parse(String(s.sent_at)) < atMs).length : 0,
      viewingBefore: ax.some((a) => VIEWING_AIX.has(a.type)), estimateBefore: ax.some((a) => a.type === "estimate_sheet"),
    });
    const sm = staff.get(r.conversation_id) ?? [];
    turns.push(takeuchiTurnOf(r, c, sm.filter((m) => m.atMs >= t0 - 60_000 && m.atMs <= t1 + 2 * DAY_MS), {
      customerText: own.filter((m) => !m.img).map((m) => m.text).join("\n"), hasImage: own.some((m) => !!m.img), firstTurn: before.length === 0,
      pattern, stage: cp.stage, bringsOwn: cp.bringsOwn, prev: prevOf.get(r.id) ?? "前:なし",
      decision: (() => { const id = String((r as HistRow & { decision_id?: string | null }).decision_id ?? ""); return id && srcOf.has(id) ? { found: true, source: srcOf.get(id) ?? null } : { found: false, source: null }; })(),
    }));
  }

  // ─── 出す ───
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "-");
  const byWriter = tallyReasons(turns.map((t) => WRITER_JA[t.writer]));
  const ex = tallyReasons(turns.filter((t) => t.exclude).map((t) => MAP_EXCLUDE_JA[t.exclude!]));
  const sure = turns.filter(isSure);
  const sureStyle = turns.filter((t) => !t.exclude && t.writer === "takeuchi_style");
  console.log(`■ 見張りの番 ${rows.length}（${since}〜${until} JST・${days}日）・会話 ${convIds.length}`);
  console.log(`  書き手: ${byWriter.map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  地図から外した: ${ex.map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  端末で確かな竹内さんの番 ${sure.length}（書き手の決め: 通の印 ${sure.filter((t) => t.writerBasis === "messages").length}・見張りの印 ${sure.filter((t) => t.writerBasis === "judge_device").length}・まとまりに従業員も ${sure.filter((t) => t.mixed).length}）・文の癖だけ（書き手:たぶん）${sureStyle.length}`);
  console.log(`  竹内さんの一手: AIX ${pct(sure.filter((t) => t.route === "aix").length, sure.length)}・二段 ${sure.filter((t) => t.twoStage).length}`);
  // 月ごとの番の数（書き手ごと・統括役 12/23「明朝の竹内さんへの報告に月ごとの竹内さんの番の数を1行で」）
  const months = [...new Set(turns.map((t) => t.month))].sort();
  const monthly = months.map((m) => {
    const xs = turns.filter((t) => t.month === m), sent = xs.filter((t) => t.route);
    return { month: m, turns: xs.length, sent: sent.length, takeuchiDevice: sent.filter((t) => t.writer === "takeuchi_device").length, takeuchiSure: xs.filter(isSure).length,
      employeeDevice: sent.filter((t) => t.writer === "employee_device").length, takeuchiStyle: sent.filter((t) => t.writer === "takeuchi_style").length, unknown: sent.filter((t) => t.writer === "unknown" || t.writer === "employee_style").length };
  });
  console.log("  月ごと（見張りの番・送信のあった番のうち書き手ごと）:");
  for (const x of monthly) console.log(`    ${x.month}: 番 ${x.turns}・送信あり ${x.sent}・竹内さん（端末）${x.takeuchiDevice}（${pct(x.takeuchiDevice, x.sent)}・地図に入る ${x.takeuchiSure}）・従業員（端末）${x.employeeDevice}・たぶん竹内さん ${x.takeuchiStyle}・不明 ${x.unknown}`);
  console.log(`  1行: 竹内さんの番（端末で確かな送信）${monthly.map((x) => `${Number(x.month.slice(5))}月 ${x.takeuchiDevice}`).join("・")}`);
  const aiSince = new Date(Date.parse(untilNext) - 30 * DAY_MS).toISOString();
  const maps: Record<string, Cell[]> = {
    "場面×お客様の型": trendMapOf(turns, (t) => `${t.sit}×${t.pattern}`, { aiSince }),
    "場面×段": trendMapOf(turns, (t) => `${t.sit}×${t.stage}`, { aiSince }),
    "前の一手×場面": trendMapOf(turns, (t) => `${t.prev}×${t.sit}`, { aiSince }),
    "場面": trendMapOf(turns, (t) => t.sit, { aiSince }),
  };
  const fmtCell = (c: Cell) => `${c.key} n${c.n}${c.nStyle ? `（たぶん${c.nStyle}）` : ""}: ${c.codes.slice(0, 3).map((x) => `${x.code} ${x.n}`).join("・")}${c.majority ? ` → 候補 ${c.majority.code}（${c.majority.pct}%）` : ""}${c.changed ? `［前半 ${c.changed.early}→後半 ${c.changed.late}］` : ""}${c.ai ? `｜AI(30日) ${c.ai.code} ${c.ai.pct}%/${c.ai.n}${c.aiDiffers ? " ⚠違う" : ""}` : ""}`;
  for (const [name, cells] of Object.entries(maps)) {
    console.log(`\n■ 地図 ${name}（升 ${cells.length}・候補 ${cells.filter((c) => c.majority).length}・前後で変わった ${cells.filter((c) => c.changed).length}・AI と違う ${cells.filter((c) => c.aiDiffers).length}）`);
    for (const c of cells.filter((x) => x.n >= MIN_N).slice(0, name === "場面" ? 20 : 25)) console.log(`  ${fmtCell(c)}`);
  }
  // 決めと食い違う候補（新しい決めを先にする・読んで分ける）
  const conflicts = Object.values(maps).flat().filter((c) => c.changed || c.aiDiffers);
  console.log(`\n■ 決めと食い違う候補（前後で変わった・今の AI と違う）${conflicts.length} 升`);
  for (const c of conflicts.slice(0, 30)) console.log(`  ${fmtCell(c)} 例 #${c.ids.join(",#")}`);
  // 印ごと（見積の見張りの束・審査の相談の升）
  const splits: Record<string, ReturnType<typeof flagSplitOf>> = {};
  for (const f of ["estimateGuardBlocks", "screeningConsult", "screening", "screeningHere", "nameLending", "firstTurn", "media"] as Array<keyof Flags>) splits[f] = flagSplitOf(turns, f);
  splits["見積書の AIX を押した番×見積の見張り"] = flagSplitOf(turns, "estimateGuardBlocks", (t) => t.primary === "AIX:estimate_sheet" || t.seq.includes("AIX:estimate_sheet"));
  console.log("\n■ 印ごとの竹内さんの一手（端末で確かな番）");
  for (const [k, s] of Object.entries(splits)) {
    const nOn = s.on.reduce((a, x) => a + x.n, 0), nOff = s.off.reduce((a, x) => a + x.n, 0);
    console.log(`  ${FLAG_JA[k as keyof Flags] ?? k}: あり ${nOn}（${s.on.slice(0, 4).map((x) => `${x.code} ${x.n}`).join("・")}）／なし ${nOff}（${s.off.slice(0, 3).map((x) => `${x.code} ${x.n}`).join("・")}）${Object.keys(s.onIds).length ? ` 例 ${Object.entries(s.onIds).slice(0, 3).map(([c, ids]) => `${c}:#${ids.slice(0, 4).join(",#")}`).join(" ")}` : ""}`);
  }
  // 決めの出所ごとの道の外れ（書き手を問わず・外れの多い順＝直す順の材料）
  const sources = sourceTableOf(turns);
  console.log(`\n■ ブレインの決めの出所ごとの道の外れ（外さない番・書き手を問わず・外れの多い順・出所 ${sources.length}）`);
  for (const s of sources.slice(0, 20)) console.log(`  ${s.src}: 番 ${s.n}・道の外れ ${s.routeMiss}/${s.withAi}（${s.missPct}%）｜スタッフ ${s.staff.map((x) => `${x.code} ${x.n}`).join("・")}｜AI ${s.ai.map((x) => `${x.code} ${x.n}`).join("・")}${s.takeuchi.length ? `｜竹内さん（端末）${s.takeuchi.map((x) => `${x.code} ${x.n}`).join("・")}` : ""}${s.missIds.length ? ` 例 #${s.missIds.join(",#")}` : ""}`);
  // 見たい番
  const ids = arg("ids").split(",").map(Number).filter(Boolean);
  for (const id of ids) {
    const t = turns.find((x) => x.id === id);
    if (!t) { console.log(`  #${id}: 窓に無い`); continue; }
    const cell = maps["場面×お客様の型"].find((c) => c.key === `${t.sit}×${t.pattern}`);
    const on = (Object.keys(t.flags) as Array<keyof Flags>).filter((k) => t.flags[k]).map((k) => FLAG_JA[k]);
    console.log(`  #${id} ${t.conv8} ${t.month} ${WRITER_JA[t.writer]} 場面=${t.sit} ${t.prev} 型=${t.pattern} 段=${t.stage}${t.exclude ? ` 外す=${MAP_EXCLUDE_JA[t.exclude]}` : ""} 一手=${t.primary} 順=${t.seq} 符号=${t.codes.join("|")} AI=${(t.aiCodes ?? ["なし"]).join("|")} 印=${on.join("・") || "なし"}${cell ? ` ｜升 ${fmtCell(cell)}` : ""}`);
  }
  // 表の候補（本物の外れの表の作りを通す）
  const items: Array<{ watch: number; kind: string; sit: string; month: string; accept: string[]; mustNot: string[]; tags: string[] }> = [], skips: string[] = [];
  for (const t of turns.filter((x) => x.writer === "takeuchi_device")) {
    const o = tableItemOf(rowOf.get(t.id)!, clsOf.get(t.id)!, t);
    if ("skip" in o) { skips.push(o.skip); continue; }
    items.push({ watch: t.id, kind: o.meta.kind, sit: t.sit, month: t.month, accept: o.spec.accept, mustNot: o.spec.mustNot, tags: o.spec.tags });
  }
  const pairs = tallyReasons(items.filter((x) => x.kind === "miss").map((x) => x.tags.find((g) => g.startsWith("外れ:")) ?? "?"));
  console.log(`\n■ 竹内さんの番の表の候補: 外れ ${items.filter((x) => x.kind === "miss").length}・守り ${items.filter((x) => x.kind === "guard").length}（端末の竹内さんの番 ${turns.filter((x) => x.writer === "takeuchi_device").length} のうち）`);
  console.log(`  外れの道の組: ${pairs.map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  外した: ${tallyReasons(skips).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  // 費用の見込み（1晩・main と全部 on の2組・1回ずつ・1問1回の値は exam-brain.UNIT_USD＝10/17 の実測）。守りは外れと同じくらいの数から（統括役 12/23）
  const nMiss = items.filter((x) => x.kind === "miss").length, nGuard = Math.min(items.filter((x) => x.kind === "guard").length, Math.max(nMiss, 1));
  const runs = (nMiss + nGuard) * 2;
  console.log(`  費用の見込み（外れ ${nMiss} 全部＋守り ${nGuard}・2組×1回＝${runs}回）: draft $${(runs * (UNIT_USD.brain + UNIT_USD.draftExtra)).toFixed(1)}・brain だけ $${(runs * UNIT_USD.brain).toFixed(1)}（DeepSeek の高い時間は ×${UNIT_USD.peakRatio}）`);
  // 回し方の案（統括役 12/23: 明晩から W2 の表と順に回す・1晩 $10・外れ→守りの順）。道だけの採点はブレインの出力で決まる＝brain だけで足りる
  for (const [name, unit] of [["brain だけ", UNIT_USD.brain], ["draft", UNIT_USD.brain + UNIT_USD.draftExtra]] as Array<[string, number]>) {
    const p = rotationPlanOf(nMiss, nGuard, unit, 10, 2);
    console.log(`  回し方の案（${name}・竹内さんの表だけの晩・1晩 $10・2組）: 1晩 ${p.perNight}問（約 $${p.perNightUsd}）→ ${p.nights}晩で一巡（外れ ${nMiss} を先に・残りを守り）`);
  }
  console.log("  （spec.json には書かない。問題にする数と回し方は統括役と決める）");
  const out = arg("out");
  if (out) {
    mkdirSync(out, { recursive: true });
    const stamp = { since, until, builtAt: new Date().toISOString(), rows: rows.length, sure: sure.length, style: sureStyle.length, byWriter: Object.fromEntries(byWriter), excluded: Object.fromEntries(ex), monthly };
    writeFileSync(path.join(out, "takeuchi-hist-map.json"), JSON.stringify({
      note: "竹内さんの番の傾向の地図（KB e7be4f09・scripts/takeuchi-hist.ts）。会話 id・本文は入れない",
      sceneWhy: "場面は見張りの scene_key でなく、TPO→お客様の文で決めた場面＋前:<符号>（前の番でスタッフが最後にした事）。scene_key はブレインが AIX を選ぶと「AIX:<種類>」になり、竹内さんの一手と比べると AI と同じかどうかを数えてしまうため（統括役の採用 12/23）",
      ...stamp, maps, splits, conflicts, sources,
    }, null, 1));
    writeFileSync(path.join(out, "takeuchi-hist-candidates.json"), JSON.stringify({ note: "竹内さんの番の表の候補（本物の外れの表の作りを通した・spec.json には未記入）。会話 id・本文は入れない＝見張りの id だけ", ...stamp, counts: { miss: items.filter((x) => x.kind === "miss").length, guard: items.filter((x) => x.kind === "guard").length, skips: Object.fromEntries(tallyReasons(skips)) }, items }, null, 1));
    writeFileSync(path.join(out, "takeuchi-hist-turns.json"), JSON.stringify(turns.map((t) => ({ ...t })), null, 0));
    console.log(`\n書いた: ${path.join(out, "takeuchi-hist-map.json")}・takeuchi-hist-candidates.json・takeuchi-hist-turns.json`);
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
