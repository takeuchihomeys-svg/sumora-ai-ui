// scripts/lib/miss-cover-run.ts — 外れの問題集の読み書き（番と問題の結び・台帳の行・竹内さんへの問い）。決め方は miss-cover.ts と miss-turn-link.ts（純関数）・LLM 0
//
// 2027-01-02 統括役（竹内さん 01/02 18時台「試験で外したことは…問題集のようにして…根本的原因を改善して反映した後にももう一回試す…分からへんところとかあったら俺に聞く」・KB b3532808・c13ed800）。
//   呼ぶ所: 晩の試験のブレイン（scripts/exam-pick.ts の最後・読みや LLM が落ちても必ず通る）と、番を名簿に結ぶ台本（scripts/realmiss-add-watch.ts --link）。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 毎晩くり返す輪。外れの番 → 問題がある？（無ければ結ぶ・作る・文の試験へ）→ 今の形で当たる？ → 直す行がある？ → 反映した？ → 反映した後の2晩で当たる？ → 直った／開け直す。根が分からなければ竹内さんに聞く。
//   ② 前提: 入口＝外れの層の控え（28日・竹内さん本人の番）・晩ごとの main と全部 on の答え・台帳・問い。出口＝毎晩の組の名簿（自動で結んだ物は exam-cache の realmiss-added-auto.json）・台帳の行・控え cover-<晩>.json・朝の数（exit_chain:miss_*）。
//        例外＝28日の窓から出た番（外れでなくなる＝行は残る）・試しの会話・番の行が消えた・結ぶ先の問題が spec から消えた。
//   ③ 入れ物: 名簿 realmiss-added.json は git で追う（係の場所で書くと、係が新しい main に合わせられなくなる）→ 自動で結ぶ物は git の外の控えに分け、読む所（realmiss-table-run）で足す。控えに会話の id・本文・お客様の名は書かない（番と問題の id だけ）。
//   ④ 言い直し:「外した番は、直って本番に入った後にもう一度解けるまで、毎晩の問題集から消えない」。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { missBreakJaOf, type MissBreak } from "../../app/lib/miss-layer";
import { addFoundGaps } from "./found-gap-ledger";
import { coverAsksOf, coverGapsOf, coverReopenOf, coverRowsOf, coverSummaryOf, COVER_JA, WORK_JA, type CoverItem, type CoverRow, type CoverSummary, type NightCell } from "./miss-cover";
import { LINK_JA, linkPlanOf, nightlyProblemsOf, sameRoute, type LinkPlan, type LinkSpec, type LinkTurn } from "./miss-turn-link";
import { aiCodesOf, burstRouteOf, greetingOnlyFirstSend, OWNER_ACCEPT_TAG, staffCodesOf, type RealmissRow } from "./realmiss-table";
import { classifyTurn, type WatchTurn } from "./reply-match-daily";
import { turnKeyOf } from "./root-keys";

const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const chunk = <T,>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

// ─── 問題の側（ファイル） ───
/** 足す問題の名簿（ids＝id → 足した訳・meta＝表の外の見張りの番の符号: 段の決め〔本番の AI の道〕と比べの場面に使う） */
export type AddedMeta = { watch: number; scene: string; ai: string[]; staff: string[] };
export type AddedFile = { _note?: string; ids?: Record<string, string>; meta?: Record<string, AddedMeta> };
/** 自動で結んだ問題の控え（git の外・exam-cache の下） */
export const AUTO_ADDED_FILE = "realmiss-added-auto.json";
export const autoAddedPath = (cacheRoot: string): string => join(cacheRoot, AUTO_ADDED_FILE);
/** git の名簿と自動の控えを1つに（純関数）。同じ問題は git の方・spec に無い問題は落とす（名簿の読み手は spec に無い id で止まる） */
export function mergeAdded(git: AddedFile | null, auto: AddedFile | null, inSpec: (id: string) => boolean): AddedFile {
  const ids = { ...(git?.ids ?? {}) }, meta = { ...(git?.meta ?? {}) };
  for (const [id, why] of Object.entries(auto?.ids ?? {})) if (!ids[id] && inSpec(id)) ids[id] = why;
  for (const [id, m] of Object.entries(auto?.meta ?? {})) if (!meta[id] && ids[id]) meta[id] = m;
  return { ids, meta };
}

export type LinkBase = { spec: LinkSpec[]; nightly: Set<string>; inTable: Set<string>; added: AddedFile };
type SpecIn = { id: string; conv?: string; at?: string; accept?: string[]; mustNot?: string[]; watch?: number; tags?: string[]; source?: string };
/** 問題の出所の字「見張り #12345」の番（表にも名簿にも居ない昔の問題は、ここにしか番が無い） */
export const watchOfSource = (source: unknown): number | null => { const m = /見張り(?:の番)?\s*#?\s*(\d{4,7})(?!\d)/.exec(String(source ?? "")); return m ? Number(m[1]) : null; };
/** 問題と、毎晩の組に居る問題（表の行＋足した問題の名簿＋自動で結んだ物） */
export function linkBaseOf(root: string, cacheRoot?: string): LinkBase {
  const dir = join(root, "scripts", "brain-exam"), raw = readJson<SpecIn[]>(join(dir, "spec.json")) ?? [], has = new Set(raw.map((s) => s.id));
  const table = readJson<{ windows?: Record<string, { rows?: Array<{ id: string; watch?: number }> }> }>(join(dir, "realmiss-table.json"));
  const added = mergeAdded(readJson<AddedFile>(join(dir, "realmiss-added.json")), cacheRoot ? readJson<AddedFile>(autoAddedPath(cacheRoot)) : null, (id) => has.has(id));
  const inTable = new Set<string>(), watchOf = new Map<string, number>();
  for (const w of Object.values(table?.windows ?? {})) for (const r of w.rows ?? []) { inTable.add(r.id); if (r.watch) watchOf.set(r.id, r.watch); }
  for (const [id, m] of Object.entries(added.meta ?? {})) if (m.watch && !watchOf.has(id)) watchOf.set(id, m.watch);
  const spec = raw.map((s): LinkSpec => ({ id: s.id, conv: s.conv, at: s.at, accept: s.accept, mustNot: s.mustNot, watch: watchOf.get(s.id) ?? s.watch ?? watchOfSource(s.source), ownerGold: (s.tags ?? []).includes(OWNER_ACCEPT_TAG) }));
  return { spec, nightly: new Set([...inTable, ...Object.keys(added.ids ?? {})]), inTable, added };
}

// ─── 番の側（見張りの行） ───
const WATCH_COLS = "id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix";
export async function readWatchRows(sb: SupabaseClient, ids: readonly number[]): Promise<RealmissRow[]> {
  const out: RealmissRow[] = [];
  for (const c of chunk([...new Set(ids)], 200)) { const { data, error } = await sb.from("line_watch_turns").select(WATCH_COLS).in("id", c); if (error) throw new Error(`見張りの行が読めない（${error.message}）`); out.push(...((data ?? []) as unknown as RealmissRow[])); }
  return out;
}
/** 見張りの行 → 番の道（試しの会話は null）。道の決まりは表を作る台本と同じ（返事のまとまりの送信・果たした約束も） */
export function linkTurnOf(r: RealmissRow, isTest: (conv: string) => boolean): LinkTurn | null {
  const c = classifyTurn(r as unknown as WatchTurn, isTest);
  if (c.skip === "test") return null;
  const route = burstRouteOf(r) ?? c.staffRoute;
  return { id: r.id, conv: r.conversation_id, ats: [r.customer_turn_at, r.customer_last_at], staff: route ? staffCodesOf(r, route) : [], ai: aiCodesOf(r, c.aiRoute) };
}
export const linkPlansOf = (turns: readonly LinkTurn[], base: LinkBase): LinkPlan[] => turns.map((t) => linkPlanOf(t, base.spec, base.nightly));

// ─── 1晩の回 ───
export type CoverMissIn = { id: number; layer: string | null; flags?: readonly string[]; brk?: MissBreak | null; notes?: readonly string[] };
export type CoverRunIn = {
  root: string; cacheRoot: string; night: string; misses: readonly CoverMissIn[]; cellsOf: (problem: string) => readonly NightCell[];
  /** 試験の側の外れの切れ目（問題 → 部品×段）。本番の側に印が無い番はこれを使う */ examLink?: ReadonlyMap<string, string>;
  /** 試験のブレインの「何を作れば直るか」（番 → 1行） */ builds?: ReadonlyMap<number, string>;
  nowMs: number; write: boolean; say?: (s: string) => void; isTest: (conv: string) => boolean;
};
export type CoverFile = { v: 1; night: string; at: string; n: number; byState: CoverSummary["byState"]; byWork: CoverSummary["byWork"]; byLink: CoverSummary["byLink"]; idle: number[]; asks: ReturnType<typeof coverAsksOf>; linked: string[]; toBuild: number[]; added: number[]; reopened: number[]; rows: CoverRow[] };
export const coverFileOf = (cacheRoot: string, night: string): string => join(cacheRoot, "exam-brain", `cover-${night}.json`);
/** 一番新しい控え（壊れた物は飛ばす） */
export function latestCover(cacheRoot: string): CoverFile | null {
  const d = join(cacheRoot, "exam-brain"), fs = existsSync(d) ? readdirSync(d).filter((f) => /^cover-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse() : [];
  for (const f of fs) { const j = readJson<CoverFile>(join(d, f)); if (j?.v === 1) return j; }
  return null;
}

/** 朝の数（quality_daily exit_chain:miss_*・scope all）。その晩の控えが無ければ書かない（前の晩の数を今日の数にしない） */
export function coverQdRowsOf(c: CoverFile | null, night: string, o: { day: string; source: string }): Array<{ day: string; metric: string; scope: "all"; value: number; n: number; source: string; detail: Record<string, unknown> }> {
  if (!c || c.night !== night) return [];
  const row = (key: string, value: number, detail: Record<string, unknown>) => ({ day: o.day, metric: `exit_chain:miss_${key}`, scope: "all" as const, value, n: c.n, source: o.source, detail: { night, ...detail } });
  return [
    row("fixed", c.byState.fixed_main, { byState: c.byState }),
    row("idle", c.idle.length, { turns: c.idle.slice(0, 40), byWork: c.byWork }),
    row("link", c.byLink.reduce((a, b) => a + b.n, 0), { byLink: c.byLink }),
    row("ask", c.asks.length, { turns: c.asks.map((a) => a.turn), why: c.asks.slice(0, 10).map((a) => a.kind) }),
    row("reopened", c.reopened.length, { items: c.reopened, added: c.added, linked: c.linked }),
  ];
}

export async function runMissCover(sb: SupabaseClient, o: CoverRunIn): Promise<CoverFile> {
  const say = o.say ?? (() => {}), base = linkBaseOf(o.root, o.cacheRoot), ids = o.misses.map((m) => m.id), keys = ids.map((id) => turnKeyOf(id)).filter((k): k is string => !!k);
  const rows = await readWatchRows(sb, ids), rowOf = new Map(rows.map((r) => [r.id, r])), turns = new Map(rows.flatMap((r) => { const t = linkTurnOf(r, o.isTest); return t ? [[t.id, t] as const] : []; })), sceneOf = new Map(rows.map((r) => [r.id, String(r.scene_key || "場面なし")]));
  const plans = new Map([...turns.values()].map((t) => [t.id, linkPlanOf(t, base.spec, base.nightly)] as const));
  // もうある問題は、その場で毎晩の組に結ぶ（人の手を待たない）
  const linked: string[] = [], auto = readJson<AddedFile>(autoAddedPath(o.cacheRoot)) ?? {};
  for (const p of plans.values()) {
    if (p.kind !== "link" || !p.id) continue;
    const t = turns.get(p.turn)!;
    auto.ids = { ...(auto.ids ?? {}), [p.id]: `竹内さんとの一致の外れ（見張り #${p.turn}・${o.night} の晩に自動で結んだ）` };
    auto.meta = { ...(auto.meta ?? {}), [p.id]: { watch: p.turn, scene: sceneOf.get(p.turn) ?? "場面なし", ai: [...t.ai], staff: [...t.staff] } };
    base.nightly.add(p.id); linked.push(p.id);
  }
  // 台帳の行（番の鍵で結んだ物）・反映した時刻・竹内さんへの問い
  const items: CoverItem[] = [];
  for (const c of chunk(keys, 100)) { const { data, error } = await sb.from("work_items").select("id, stage, title, progress_at, updated_at, root_keys, blocker").overlaps("root_keys", c).order("id").limit(500); if (error) throw new Error(`台帳が読めない（${error.message}）`); for (const r of (data ?? []) as CoverItem[]) if (!items.some((x) => x.id === r.id)) items.push(r); }
  const onAt = new Map<number, string>(), shipped = items.filter((x) => x.stage === "on").map((x) => x.id);
  if (shipped.length) { const { data, error } = await sb.from("work_item_events").select("item_id, at").in("item_id", shipped).eq("to_stage", "on").order("at").limit(900); if (error) throw new Error(`段の記録が読めない（${error.message}）`); for (const e of (data ?? []) as Array<{ item_id: number; at: string }>) onAt.set(e.item_id, e.at); }
  const { data: qs, error: qe } = await sb.from("owner_questions").select("ref_watch_turn_id").eq("status", "open").in("ref_watch_turn_id", ids).limit(900);
  if (qe) throw new Error(`竹内さんへの問いが読めない（${qe.message}）`);
  const asked = new Set(((qs ?? []) as Array<{ ref_watch_turn_id: number | null }>).map((q) => Number(q.ref_watch_turn_id)));

  const problemsOf = (id: number): string[] => { const t = turns.get(id); return t ? nightlyProblemsOf(t, base.spec, base.nightly) : []; };
  const cover = coverRowsOf({
    misses: o.misses.map((m) => { const t = turns.get(m.id), p = plans.get(m.id), viaExam = problemsOf(m.id).map((q) => o.examLink?.get(q)).find((x) => !!x) ?? null; return { id: m.id, layer: m.layer ?? "unknown", flags: m.flags, link: m.brk ? missBreakJaOf(m.brk) : viaExam, textOnly: !!t && sameRoute(t), asked: asked.has(m.id), outside: rowOf.has(m.id) && greetingOnlyFirstSend(rowOf.get(m.id)!) ? "人の返事が無く、挨拶の AIX だけの番" : m.notes?.includes("after_apply") ? "申込の後の番（問題は申込の門で作れない）" : null, why: !t ? "見張りの行が無いか試しの会話" : p && p.kind !== "linked" && p.kind !== "link" ? `${LINK_JA[p.kind]}（${p.why}）` : null }; }),
    problemsOf, cellsOf: o.cellsOf, items, nowMs: o.nowMs, onAtOf: (id) => onAt.get(id) ?? null,
  });
  const sum = coverSummaryOf(cover), asks = coverAsksOf(cover), gaps = coverGapsOf(cover, (layer) => (layer === "exit_writer" || layer === "station" ? "作業員W1" : "統括役"), (t) => o.builds?.get(t) ?? null), reopen = coverReopenOf(cover), outside = new Set(cover.filter((r) => r.state === "outside").map((r) => r.turn)), toBuild = [...plans.values()].filter((p) => (p.kind === "build" || p.kind === "stale_gold") && !outside.has(p.turn)).map((p) => p.turn);
  say(`■ 外れの問題集: ${sum.line}`);
  for (const r of cover) say(`  #${r.turn} ${COVER_JA[r.state].split("＝")[0]}｜${r.problems.join("・") || "問題なし"} 今の形 ${r.main}・全部 on ${r.on}｜${r.link ?? "切れ目の印なし"}｜${WORK_JA[r.work]}${r.items.length ? ` ${r.items.map((i) => `#${i}`).join("・")}` : ""}${r.problems.length ? "" : `｜${r.why}`}`);
  if (linked.length) say(`  毎晩の組に自動で結ぶ ${linked.length}問: ${linked.join("・")}`);
  if (toBuild.length) say(`  問題を作る・正解を見直す番 ${toBuild.length}: ${toBuild.join("・")}（作る: scripts/realmiss-add-watch.ts --watch=${toBuild.join(",")} --why="<訳>"）`);
  if (asks.length) say(`  竹内さんに聞く番 ${asks.length}: ${asks.map((a) => `#${a.turn} ${a.why}`).join("／")}`);
  for (const r of reopen) say(`  開け直す #${r.itemId}: ${r.note}`);
  let added: number[] = [];
  const reopened: number[] = [];
  if (o.write) {
    if (linked.length) { mkdirSync(o.cacheRoot, { recursive: true }); writeFileSync(autoAddedPath(o.cacheRoot), JSON.stringify({ _note: "外れの番を自動で毎晩の組に結んだ控え（scripts/lib/miss-cover-run.ts が書く・scripts/realmiss-table-run.ts が名簿に足して読む）", ids: auto.ids, meta: auto.meta }, null, 1) + "\n"); }
    added = await addFoundGaps(sb, gaps.map((g) => ({ title: g.title, owner: g.owner, next: g.next, rootKeys: g.rootKeys, priority: 10, area: "試験" })), "外れの問題集");
    for (const r of reopen) {
      const at = new Date(o.nowMs).toISOString(), { data: cur } = await sb.from("work_items").select("next_step").eq("id", r.itemId).maybeSingle(), prev = String((cur as { next_step?: string | null } | null)?.next_step ?? "");
      // 【線】の行は1行目のまま残し、その下に足す
      const nl = prev.indexOf("\n"), line = prev.startsWith("【線】") ? `${nl < 0 ? prev : prev.slice(0, nl)}\n` : "", rest = line ? (nl < 0 ? "" : prev.slice(nl + 1)) : prev;
      const { error } = await sb.from("work_items").update({ stage: "todo", next_step: `${line}[${o.night} 外れの問題集] ${r.note}\n${rest}`, progress_at: at, updated_at: at }).eq("id", r.itemId).eq("stage", "on");
      if (error) { say(`  ⚠ #${r.itemId} を開け直せない（${error.message}）`); continue; }
      await sb.from("work_item_events").insert({ item_id: r.itemId, from_stage: "on", to_stage: "todo", actor: "外れの問題集", note: r.note });
      reopened.push(r.itemId);
    }
  }
  const file: CoverFile = { v: 1, night: o.night, at: new Date(o.nowMs).toISOString(), n: sum.n, byState: sum.byState, byWork: sum.byWork, byLink: sum.byLink, idle: sum.idle, asks, linked, toBuild, added, reopened, rows: cover };
  if (o.write) { mkdirSync(join(o.cacheRoot, "exam-brain"), { recursive: true }); writeFileSync(coverFileOf(o.cacheRoot, o.night), JSON.stringify(file)); say(`  控え: ${coverFileOf(o.cacheRoot, o.night)}・立てた行 ${added.length ? added.map((i) => `#${i}`).join("・") : "なし"}・開け直した行 ${reopened.length ? reopened.map((i) => `#${i}`).join("・") : "なし"}`); }
  return file;
}
