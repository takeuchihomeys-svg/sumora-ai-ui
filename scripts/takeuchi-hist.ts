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
  FLAG_JA, flagSplitOf, isSure, MIN_N, prevMoveOf, rotationPlanOf, sourceTableOf, tableItemOf, takeuchiTurnOf, trendMapOf, WRITER_JA, MAP_EXCLUDE_JA,
  ALL_EST_PATHS, EST_COND_JA, EST_CONDS, estimateCondOf, estimatePathsOf, estimateTableOf, hiraganaAckGap, isCheckFirstCond, takeuchiAgainstOf,
  type Cell, type EstCondCell, type EstimateCond, type Flags, type HistRow, type StaffMsg, type TakeuchiTurn,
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
    // AIX の記録は全部の種類（段の内覧・見積の有無と、窓が閉じた後に押した AIX＝「前:」に使う・6月から 3,770行と小さい）
    for (const a of must(await page<Row>("aix_usage_logs", (f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at")
      .in("conversation_id", c).lt("created_at", hi).order("id").range(f, t)), "aix_usage_logs")) {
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
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS ??= "off"; process.env.REPLY_MATCH_AIX_SAME_TEXT ??= "off"; /* 2026-12-24 W1 午後: 2本を既定 all にした（毎日の物差し）。この台本の数え方は前のまま（env で on にした時だけ数える）＝揃えるかは持ち主の決め */ process.env.REPLY_MATCH_BURST_ROUTE = "off";
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const turns: TakeuchiTurn[] = [], clsOf = new Map<number, TurnClassLite>(), rowOf = new Map<number, HistRow>();
  for (const r of rows) { clsOf.set(r.id, classifyTurn(r as unknown as WatchTurn, isTest) as unknown as TurnClassLite); rowOf.set(r.id, r); }
  // その前の番でスタッフが最後にした事（同じ会話・時刻の順・同じ番の重ねは鎖に入れない）
  const prevOf = new Map<number, string>(), chain = new Map<string, HistRow[]>();
  for (const r of rows) { if (clsOf.get(r.id)!.skip === "duplicate_turn") continue; if (!chain.has(r.conversation_id)) chain.set(r.conversation_id, []); chain.get(r.conversation_id)!.push(r); }
  for (const xs of chain.values()) {
    xs.sort((a, b) => a.customer_turn_at.localeCompare(b.customer_turn_at) || a.id - b.id);
    // 前の番の窓の最後の送信。窓が閉じた後に押した AIX（スタッフからの新着の物件オススメ等）があればそれ（prevMoveOf）
    const presses = (aixOf.get(xs[0].conversation_id) ?? []).slice().sort((a, b) => a.atMs - b.atMs);
    xs.forEach((r, i) => prevOf.set(r.id, `前:${prevMoveOf(i === 0 ? null : xs[i - 1], presses, Date.parse(r.customer_turn_at))}`));
  }
  // その番のお客様の文（出さない・見積の決めの条件とひらがなの了承の数えにだけ使う）
  const turnCust = new Map<number, { text: string; hasImage: boolean; propImageTexts: string[] }>();
  for (const r of rows) {
    const c = clsOf.get(r.id)!;
    const t0 = Date.parse(r.customer_turn_at), t1 = Date.parse(String(r.customer_last_at || r.customer_turn_at));
    const cm = cust.get(r.conversation_id) ?? [];
    const own = cm.filter((m) => m.atMs >= t0 - 1_000 && m.atMs <= t1 + 1_000 && !isApplicationFormMessage(m.text).detected);
    turnCust.set(r.id, { text: own.filter((m) => !m.img).map((m) => m.text).join("\n"), hasImage: own.some((m) => !!m.img), propImageTexts: own.filter((m) => PROP_IMG.has(String(m.img ?? ""))).map((m) => m.text) });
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
  console.log(`  （押し間違い・手打ちを見張りが本来の AIX に当てはめた番は本来の AIX で数えた: ${turns.filter((t) => t.mapped).length} 番）`);

  // ⑤ 見積の決め打ち・見張りの道と竹内さんの決め（統括役 12/23: 直近30日・決めの条件に当たる／当たらないに分ける）。
  //   見積の道の番の会話だけ、こちらの文（本文・出さない）と AIX の記録を絞って読む（番の21日前から）
  const EST_LOOKBACK_MS = 21 * DAY_MS;
  const estCand = turns.filter((t) => !t.exclude && t.at >= aiSince && estimatePathsOf(t).length > 0);
  const condOf = new Map<number, EstimateCond>(), condWhy = new Map<number, string>();
  if (estCand.length) {
    const estConvs = [...new Set(estCand.map((t) => rowOf.get(t.id)!.conversation_id))];
    const estLo = new Date(Math.min(...estCand.map((t) => Date.parse(rowOf.get(t.id)!.customer_turn_at))) - EST_LOOKBACK_MS).toISOString();
    const sText = new Map<string, Array<{ atMs: number; text: string }>>(), sPress = new Map<string, Array<{ atMs: number; type: string }>>();
    for (const c of chunks(estConvs, 40)) {
      for (const m of must(await page<Row>("messages:staff-text", (f, t) => sb.from("messages").select("conversation_id, created_at, text")
        .in("conversation_id", c).eq("sender", "staff").gte("created_at", estLo).lt("created_at", untilNext).order("id").range(f, t)), "messages:staff-text")) {
        const tx = String(m.text ?? "").trim();
        if (!tx || /^\[(?:画像|動画|スタンプ|ファイル)\]$/.test(tx)) continue;
        const k = String(m.conversation_id); if (!sText.has(k)) sText.set(k, []);
        sText.get(k)!.push({ atMs: Date.parse(String(m.created_at)), text: tx });
      }
      for (const a of must(await page<Row>("aix_usage_logs:all", (f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at")
        .in("conversation_id", c).gte("created_at", estLo).lt("created_at", untilNext).order("id").range(f, t)), "aix_usage_logs:all")) {
        const k = String(a.conversation_id); if (!sPress.has(k)) sPress.set(k, []);
        sPress.get(k)!.push({ atMs: Date.parse(String(a.created_at)), type: String(a.aix_type) });
      }
    }
    for (const xs of [...sText.values(), ...sPress.values()]) xs.sort((a, b) => a.atMs - b.atMs);
    for (const t of estCand) {
      const r = rowOf.get(t.id)!, t0 = Date.parse(r.customer_turn_at), from = t0 - EST_LOOKBACK_MS;
      const tc = turnCust.get(t.id) ?? { text: "", hasImage: false, propImageTexts: [] };
      const o = estimateCondOf({
        staffTexts: (sText.get(r.conversation_id) ?? []).filter((s) => s.atMs < t0 && s.atMs >= from),
        presses: (sPress.get(r.conversation_id) ?? []).filter((p) => p.atMs < t0 && p.atMs >= from),
        customerText: tc.text, propImageTexts: tc.propImageTexts,
      });
      condOf.set(t.id, o.cond); condWhy.set(t.id, o.why);
    }
  }
  const estRows = estimateTableOf(turns, condOf);
  const fmtCond = (c: EstCondCell) =>
    `番 ${c.n}・外れ ${c.miss}${c.staffOk !== null ? `・スタッフが決めどおり ${c.staffOk}` : ""}${c.aiOk !== null ? `・AI が決めどおり ${c.aiOk}` : ""}・AI が見積 ${c.aiEstimate}・竹内さん ${c.takeuchi}｜スタッフ ${c.staff.map((x) => `${x.code} ${x.n}`).join("・")}${c.missIds.length ? ` 外れ #${c.missIds.join(",#")}` : ""}`;
  console.log(`\n■ 見積の決め打ち・見張りの道と竹内さんの決め（直近30日・外さない番・書き手を問わず・見積の道の番 ${estCand.length}）`);
  for (const row of estRows) {
    console.log(`  ${row.path}: 番 ${row.n}・道の外れ ${row.miss}`);
    for (const cond of EST_CONDS) { const c = row.byCond[cond]; if (c) console.log(`    ${EST_COND_JA[cond]}: ${fmtCond(c)}`); }
  }
  const all = estRows.find((x) => x.path === ALL_EST_PATHS);
  if (all) {
    const sum = (pick: (c: EstimateCond) => boolean, f: (c: EstCondCell) => number) => EST_CONDS.filter(pick).reduce((a, k) => a + (all.byCond[k] ? f(all.byCond[k]!) : 0), 0);
    console.log(`  まとめ: 物件確認した が先の条件に当たる番 ${sum(isCheckFirstCond, (c) => c.n)}（外れ ${sum(isCheckFirstCond, (c) => c.miss)}・AI が見積 ${sum(isCheckFirstCond, (c) => c.aiEstimate)}・スタッフが決めどおり ${sum(isCheckFirstCond, (c) => c.staffOk ?? 0)}）`
      + `・見積だけの約束の番 ${all.byCond.est_only_promise?.n ?? 0}（外れ ${all.byCond.est_only_promise?.miss ?? 0}・AI が決めどおり ${all.byCond.est_only_promise?.aiOk ?? 0}）・条件なし・費用の問いだけ ${sum((k) => k === "none" || k === "cost_only", (c) => c.n)}（外れ ${sum((k) => k === "none" || k === "cost_only", (c) => c.miss)}）`);
  }
  const against = takeuchiAgainstOf(turns, condOf);
  console.log(`  竹内さん（端末）が決めの言う一手と違う一手 ${against.length}${against.length ? `: ${against.map((x) => `#${x.id}（${x.at.slice(5, 10)}・${EST_COND_JA[x.cond].split("（")[0]}・一手 ${x.primary}）`).join("・")}` : ""}`);
  // #22160 の形（統括役 12/23: 内覧を了承した番を見積の番と読んだ・地図の升で数える）: 前の番が内覧の AIX で、スタッフの一手も内覧の AIX なのに見積の道を通った番
  const VIEW_CODES = new Set(["AIX:viewing_invite", "AIX:meeting_place", "AIX:viewing_schedule"]);
  const viewAsEst = estCand.filter((t) => VIEW_CODES.has(t.prev.replace(/^前:/, "")) && t.primary.split("+").some((p) => VIEW_CODES.has(p)));
  console.log(`  内覧の AIX の後でスタッフも内覧の一手なのに見積の道を通った番（#22160 の形）${viewAsEst.length}${viewAsEst.length ? ` 例 #${viewAsEst.map((t) => t.id).sort((a, b) => b - a).slice(0, 8).join(",#")}` : ""}・升 ${tallyReasons(viewAsEst.map((t) => `${t.prev}×${t.sit}`)).slice(0, 3).map(([k, v]) => `${k} ${v}`).join("・") || "-"}`);

  // ⑥ ひらがなの了承（統括役 12/23 の頼み (c)）: 直近30日の外さない番（画像なし）で、ひらがなの了承だけの番と、そのうち道・下書きが崩れた番。くらべに今の読みで了承だけの番
  const hiraTurns: TakeuchiTurn[] = [], ackTurns: TakeuchiTurn[] = [];
  const gapKind = { substance: 0, turn: 0 };
  for (const t of turns) {
    if (t.exclude || t.at < aiSince) continue;
    const tc = turnCust.get(t.id);
    if (!tc || tc.hasImage || !tc.text.trim()) continue;
    const g = hiraganaAckGap(tc.text);
    if (g.gap) { hiraTurns.push(t); if (g.substance) gapKind.substance++; if (g.turn) gapKind.turn++; } else if (g.ackNow) ackTurns.push(t);
  }
  const brk = (xs: TakeuchiTurn[]) => {
    const withAi = xs.filter((t) => t.aiCodes), miss = withAi.filter((t) => t.mustNot.length > 0);
    const diff = xs.filter((t) => /^(?:different|partial)$/.test(String(rowOf.get(t.id)!.verdict ?? "")));
    return { n: xs.length, withAi: withAi.length, routeMiss: miss.length, judgeDiff: diff.length, textOnly: diff.filter((t) => !(t.aiCodes && t.mustNot.length > 0)).length,
      prev: tallyReasons(xs.map((t) => t.prev)).slice(0, 4), src: tallyReasons(miss.flatMap((t) => t.src)).slice(0, 4), missIds: miss.sort((a, b) => b.id - a.id).slice(0, 8).map((t) => t.id) };
  };
  const hb = brk(hiraTurns), ab = brk(ackTurns);
  console.log(`\n■ ひらがなの了承（おねがいします・りょうかい・しょうち）だけの番（直近30日・外さない番・画像なし）: ${hb.n}（ブレインの約束の了承の読みが外す ${gapKind.substance}・2択の了承の読みが外す ${gapKind.turn}）`);
  console.log(`  AI の出力あり ${hb.withAi}・道の外れ ${hb.routeMiss}（${pct(hb.routeMiss, hb.withAi)}）・見張りの判定が違う／一部違う ${hb.judgeDiff}（うち道は合っていて文が違う ${hb.textOnly}）｜前の一手 ${hb.prev.map(([k, v]) => `${k} ${v}`).join("・") || "-"}｜外れの出所 ${hb.src.map(([k, v]) => `${k} ${v}`).join("・") || "-"}${hb.missIds.length ? ` 例 #${hb.missIds.join(",#")}` : ""}`);
  console.log(`  くらべ（今の読みで了承だけの番）: ${ab.n}・道の外れ ${ab.routeMiss}/${ab.withAi}（${pct(ab.routeMiss, ab.withAi)}）・判定が違う／一部違う ${ab.judgeDiff}`);
  // 見たい番
  const ids = arg("ids").split(",").map(Number).filter(Boolean);
  for (const id of ids) {
    const t = turns.find((x) => x.id === id);
    if (!t) { console.log(`  #${id}: 窓に無い`); continue; }
    const cell = maps["場面×お客様の型"].find((c) => c.key === `${t.sit}×${t.pattern}`);
    const on = (Object.keys(t.flags) as Array<keyof Flags>).filter((k) => t.flags[k]).map((k) => FLAG_JA[k]);
    const ec = condOf.get(id);
    console.log(`  #${id} ${t.conv8} ${t.month} ${WRITER_JA[t.writer]} 場面=${t.sit} ${t.prev} 型=${t.pattern} 段=${t.stage}${t.exclude ? ` 外す=${MAP_EXCLUDE_JA[t.exclude]}` : ""} 一手=${t.primary}${t.mapped ? "（本来の AIX）" : ""} 順=${t.seq} 符号=${t.codes.join("|")} AI=${(t.aiCodes ?? ["なし"]).join("|")} 出所=${t.src.join("+") || "-"} 印=${on.join("・") || "なし"}${ec ? ` 見積の決め=${EST_COND_JA[ec].split("（")[0]}（${condWhy.get(id)}）` : ""}${cell ? ` ｜升 ${fmtCell(cell)}` : ""}`);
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
      estimate: { note: "見積の決め打ち・見張りの道×竹内さんの決めの条件（直近30日・統括役 12/23）", rows: estRows, takeuchiAgainst: against, condOf: Object.fromEntries(condOf) },
      hiraganaAck: { note: "ひらがなの了承だけの番（直近30日・統括役 12/23 (c)）", ...hb, gapKind, compare: ab },
    }, null, 1));
    writeFileSync(path.join(out, "takeuchi-hist-candidates.json"), JSON.stringify({ note: "竹内さんの番の表の候補（本物の外れの表の作りを通した・spec.json には未記入）。会話 id・本文は入れない＝見張りの id だけ", ...stamp, counts: { miss: items.filter((x) => x.kind === "miss").length, guard: items.filter((x) => x.kind === "guard").length, skips: Object.fromEntries(tallyReasons(skips)) }, items }, null, 1));
    writeFileSync(path.join(out, "takeuchi-hist-turns.json"), JSON.stringify(turns.map((t) => ({ ...t })), null, 0));
    console.log(`\n書いた: ${path.join(out, "takeuchi-hist-map.json")}・takeuchi-hist-candidates.json・takeuchi-hist-turns.json`);
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
