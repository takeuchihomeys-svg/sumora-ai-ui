// app/lib/daily-improve-share.ts — 毎朝の【改善の共有】（売上番長グループ・1日1回・LLM なし・DB の事実だけで作る）
//
// 2026-12-23 竹内さん「昨日改善した内容とかで今日改善した内容っていうことを、ちゃんと従業員にも教えるっていうのが俺理解できてないから、
//   あと俺もちゃんと把握できないことがあるから…売上番長のところやね。そこで共有っていうのを毎日1回…仕組み化してちゃんとやっていけるようにすれば、
//   何が変わったんかとか、何が改善されたんかとか、今質はどのくらいまで高くなったんかっていうのが分かるから、それどういう仕事したんかっていうのが分かる」
//   → 朝の報告（/api/cron/morning-report・JST 9:45）の後に2通目で送る（cron を増やさない＝vercel.json は 99/100 本）。
//   出す物（前の24時間・決まった計算だけ＝作り話をしない）:
//     ① 質: 返信の一致（quality_daily reply_match・7日の重み付き平均）全体と竹内さんの番・先週の7日・目標 90%（KB 246945a7）
//     ② 全員に入った直し: rollout_overrides で段が all になった物（名前は台帳 work_items の題に直す・コードの名前は出さない）
//     ③ 新しく決まった事: 設計知見の【決定】（竹内さんの決め）
//     ④ 終わった作業: 台帳が on・done になった物（改善の流れの詰まりは⑥に分ける）
//     ⑤ 今やっている事: 台帳の building（作業員）
//     ⑥ 仕組みの詰まり: 点検の赤で台帳に入った数・直して閉じた数（KB 9e0ef8e5・ec8cb2ad）
//   止める DAILY_IMPROVE_SHARE=off。同じ JST の日に2回は送らない（hanbancyo_settings の improve_share_last_day）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOnGlobal } from "./staged-global";

const H = 3_600_000, D = 24 * H;
export const IMPROVE_SHARE_KEY = "improve_share_last_day";
const FLOW_PREFIX = "改善の流れの詰まり: ";

// 2026-12-23 統括役: 段階で読む（stage-coverage の決まり・既定 all・rollout_overrides に off を書けば止まる・env の off でも止まる）
export const dailyImproveShareOn = (env: Record<string, string | undefined> = process.env) => stagedOnGlobal("DAILY_IMPROVE_SHARE", env, { kind: "all" });

export type ImproveShareFacts = {
  day: string; // JST の今日（YYYY-MM-DD）
  match: { all7: number | null; allPrev7: number | null; allN: number; tk7: number | null; tkPrev7: number | null; tkN: number };
  switchedOn: string[];
  decisions: string[];
  finished: string[];
  /** 棚卸しで閉じた古い行の数（終わった作業には数えない） */
  tidied?: number;
  working: string[];
  flow: { open: number; fixed: number; added: number };
};

/** 題を従業員に読める形に: 【…】の札・コードの名前（英大文字と _ の並び）・#番号・頭8字の id を括弧ごと落とす */
export function plainTitle(title: string, max = 60): string {
  let s = String(title ?? "").replace(/^[\s　﻿]+/, "").replace(/^【[^】]{0,12}】/, "");
  // 先にコードの名前（括弧ごと・裸のまま）を落とす＝頭がスイッチの名前の題（「AREA_X: 2026-12-09 作業員D…」）も、次の頭の掃除が効く
  s = s.replace(/[（(][^（）()]*(?:[A-Z][A-Z0-9]*_[A-Z0-9_]+|#\d+|\b[0-9a-f]{8}\b|=off|=on)[^（）()]*[）)]/g, "");
  s = s.replace(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g, "").replace(/^[\s:：・]+/, "");
  // 頭の日付・作業員の名・#番号・（既定 off）の札（12/23 の下書きで「2026-12-09 作業員D（統括役の頼み ③）:」が残った）。重なって付く物もあるので2回
  for (let i = 0; i < 2; i++) {
    s = s.replace(/^\d{4}-\d{2}-\d{2}\s*/, "").replace(/^(?:作業員|統括役)[^\s:：（(]*(?:[（(][^）)]*[）)])?\s*[:：]?\s*/, "").replace(/^#\d+\s*/, "");
    s = s.replace(/^[（(]既定\s*(?:off|on|shadow)[^）)]*[）)]\s*[:：]?\s*/i, "").replace(/^[\s:：・]+/, "");
  }
  s = s.replace(/\s{2,}/g, " ").replace(/^[\s:：・]+|[\s:：・]+$/g, "");
  if (!s || /^[（(][^（）()]*[）)]$/.test(s)) return ""; // 「（名簿にコメント無し）」のような中身の無い題は出さない
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** 段の動きの控えが「棚卸し」（前に終わっていた物を台帳に書いただけ）か。作業員の棚卸し・統括役の掃き・流れの点検の閉じ */
export function isTidyNote(note: string | null | undefined): boolean {
  return /棚卸し|work-log-sweep|掃き/.test(String(note ?? ""));
}

/** 重み付き平均（value は %・n は番の数）。n の合計が0なら null */
export function weightedPct(rows: ReadonlyArray<{ value: number | null; n: number | null }>): { pct: number | null; n: number } {
  let num = 0, den = 0;
  for (const r of rows) if (r.value !== null && r.n) { num += Number(r.value) * r.n; den += r.n; }
  return { pct: den ? Math.round((num / den) * 10) / 10 : null, n: den };
}

const fmtPct = (x: number | null) => (x === null ? "—" : `${Math.round(x)}%`);
const diff = (a: number | null, b: number | null) => (a === null || b === null ? "" : `（先週 ${fmtPct(b)}・${a - b >= 0 ? "+" : ""}${Math.round(a - b)}）`);
const list = (xs: string[], max: number) => [...xs.slice(0, max).map((x) => `・${x}`), ...(xs.length > max ? [`・ほか ${xs.length - max}件`] : [])];

/** 共有の文（純関数） */
export function buildImproveShareText(f: ImproveShareFacts): string {
  const [y, m, d] = f.day.split("-").map(Number);
  const wd = "日月火水木金土"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const lines: string[] = [`📈【改善の共有】${m}/${d}（${wd}）昨日から変わった事`, ""];
  lines.push("■ 質（返信の一致・7日）", `・全体 ${fmtPct(f.match.all7)}${diff(f.match.all7, f.match.allPrev7)}／竹内さんの番 ${fmtPct(f.match.tk7)}${diff(f.match.tk7, f.match.tkPrev7)}`, "・目標 90%（竹内さんの返信と同じ判断・同じ中身になる割合）");
  lines.push("", `■ 全員に入った直し（${f.switchedOn.length}件）`, ...(f.switchedOn.length ? list(f.switchedOn, 6) : ["・なし"]));
  if (f.decisions.length) lines.push("", `■ 新しく決まった事（竹内さんの決め・${f.decisions.length}件）`, ...list(f.decisions, 6));
  lines.push("", `■ 終わった作業（${f.finished.length}件）`, ...(f.finished.length ? list(f.finished, 6) : ["・なし"]));
  if (f.tidied) lines.push(`（ほかに、台帳の棚卸しで閉じた前の作業 ${f.tidied}件）`);
  if (f.working.length) lines.push("", "■ 今やっている事", ...list(f.working, 4));
  lines.push("", `■ 仕組みの詰まり: 直して閉じた ${f.flow.fixed}件・新しく見つけた ${f.flow.added}件・残り ${f.flow.open}件`);
  lines.push("", "分からない所・おかしな所があれば、このグループで教えてください🙏");
  const text = lines.join("\n");
  return text.length > 4900 ? `${text.slice(0, 4900)}\n…（以下省略）` : text;
}

const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);

/** 前の24時間の事実を DB から集める（どれも小さい読み） */
export async function loadImproveShareFacts(sb: SupabaseClient, nowMs = Date.now()): Promise<ImproveShareFacts> {
  const since = new Date(nowMs - D).toISOString();
  const day0 = jstDay(nowMs - D); // 昨日（JST）まで
  const day7 = jstDay(nowMs - 7 * D), day14 = jstDay(nowMs - 14 * D);
  const [matchQ, overQ, kbQ, doneQ, buildQ, flowOpenQ, flowFixedQ, flowAddQ] = await Promise.all([
    sb.from("quality_daily").select("day, scope, value, n").eq("metric", "reply_match").in("scope", ["all", "takeuchi"]).gte("day", day14).lte("day", day0).limit(100),
    sb.from("rollout_overrides").select("switch_name, stage, updated_at").eq("stage", "all").gte("updated_at", since).limit(200),
    sb.from("system_design_thinking").select("title").eq("is_current", true).like("title", "【決定】%").gte("created_at", since).order("created_at", { ascending: true }).limit(50),
    // 終わった＝この24時間に段が on／done に動いた物（updated_at だと控えを書き足しただけの行も入る）
    sb.from("work_item_events").select("item_id, note").in("to_stage", ["on", "done"]).gte("at", since).order("at", { ascending: true }).limit(500),
    sb.from("work_items").select("title, priority, owner, updated_at").eq("stage", "building").gte("updated_at", new Date(nowMs - 3 * D).toISOString()).order("priority", { ascending: true }).limit(50),
    sb.from("work_items").select("id", { count: "exact", head: true }).like("title", `${FLOW_PREFIX}%`).not("stage", "in", "(on,done,dropped)"),
    sb.from("work_items").select("id", { count: "exact", head: true }).like("title", `${FLOW_PREFIX}%`).eq("stage", "done").gte("updated_at", since),
    sb.from("work_items").select("id", { count: "exact", head: true }).like("title", `${FLOW_PREFIX}%`).gte("created_at", since),
  ]);
  const mrows = (matchQ.data ?? []) as Array<{ day: string; scope: string; value: number | null; n: number | null }>;
  const pick = (scope: string, from: string, to: string) => weightedPct(mrows.filter((r) => r.scope === scope && r.day > from && r.day <= to));
  const all7 = pick("all", day7, day0), allPrev = pick("all", day14, day7), tk7 = pick("takeuchi", day7, day0), tkPrev = pick("takeuchi", day14, day7);
  // 段が all になったスイッチの名前は台帳の題に直す（題が無い物は出さない＝コードの名前を従業員に見せない）
  const names = ((overQ.data ?? []) as Array<{ switch_name: string }>).map((r) => r.switch_name);
  let switchedOn: string[] = [];
  if (names.length) {
    const { data: wi } = await sb.from("work_items").select("switch_name, title, id").in("switch_name", names).order("id", { ascending: false }).limit(500);
    const titleOf = new Map<string, string>();
    for (const r of (wi ?? []) as Array<{ switch_name: string; title: string }>) if (!titleOf.has(r.switch_name)) titleOf.set(r.switch_name, r.title);
    switchedOn = names.map((n) => titleOf.get(n)).filter((t): t is string => !!t).map((t) => plainTitle(t));
  }
  // 竹内さんの頼み（打ち合わせ・頼み）を先に、次に優先の小さい順（数が多い日も上の6件が大事な物になる）
  const ownerFirst = (o: string | null) => (o === "owner_request" || o === "meeting" ? 0 : 1);
  // 棚卸しで閉じた行（前に終わっていた物を台帳に書いただけ）は「終わった作業」に数えず、数だけ添える（12/23 の棚卸し30行で 155件に膨らんだ）
  const evs = (doneQ.data ?? []) as Array<{ item_id: number; note: string | null }>;
  const tidiedIds = new Set(evs.filter((e) => isTidyNote(e.note)).map((e) => e.item_id));
  const workIds = [...new Set(evs.filter((e) => !isTidyNote(e.note)).map((e) => e.item_id))].filter((id) => !tidiedIds.has(id));
  let doneRows: Array<{ title: string; priority: number | null; origin: string | null }> = [];
  if (workIds.length) {
    const { data } = await sb.from("work_items").select("title, priority, origin, stage").in("id", workIds.slice(0, 300)).in("stage", ["on", "done"]).limit(300);
    doneRows = (data ?? []) as typeof doneRows;
  }
  const finishedRows = doneRows
    .filter((r) => !r.title.startsWith(FLOW_PREFIX))
    .sort((a, b) => ownerFirst(a.origin) - ownerFirst(b.origin) || (a.priority ?? 99) - (b.priority ?? 99));
  const workers = ((buildQ.data ?? []) as Array<{ title: string; owner: string | null }>).filter((r) => r.owner && !/統括役/.test(r.owner));
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  return {
    day: jstDay(nowMs),
    match: { all7: all7.pct, allPrev7: allPrev.pct, allN: all7.n, tk7: tk7.pct, tkPrev7: tkPrev.pct, tkN: tk7.n },
    switchedOn: uniq(switchedOn),
    decisions: uniq(((kbQ.data ?? []) as Array<{ title: string }>).map((r) => plainTitle(r.title, 70))),
    finished: uniq(finishedRows.map((r) => plainTitle(r.title))),
    tidied: tidiedIds.size,
    working: uniq(workers.map((r) => plainTitle(r.title))),
    flow: { open: flowOpenQ.count ?? 0, fixed: flowFixedQ.count ?? 0, added: flowAddQ.count ?? 0 },
  };
}

/** 朝の報告の後に1日1回だけ送る。送った・飛ばした理由を返す */
export async function sendDailyImproveShare(sb: SupabaseClient, o: { groupId: string; token: string; nowMs?: number; dry?: boolean }): Promise<{ sent: boolean; reason: string; text?: string }> {
  if (!dailyImproveShareOn()) return { sent: false, reason: "DAILY_IMPROVE_SHARE=off" };
  const nowMs = o.nowMs ?? Date.now();
  const today = jstDay(nowMs);
  const { data: last } = await sb.from("hanbancyo_settings").select("value").eq("key", IMPROVE_SHARE_KEY).maybeSingle();
  if (!o.dry && (last?.value as string | undefined) === today) return { sent: false, reason: `今日（${today}）はもう送った` };
  const text = buildImproveShareText(await loadImproveShareFacts(sb, nowMs));
  if (o.dry) return { sent: false, reason: "dry", text };
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${o.token}` },
    body: JSON.stringify({ to: o.groupId, messages: [{ type: "text", text }] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return { sent: false, reason: `LINE ${res.status}` };
  await sb.from("hanbancyo_settings").upsert({ key: IMPROVE_SHARE_KEY, value: today }, { onConflict: "key" });
  return { sent: true, reason: "ok" };
}
