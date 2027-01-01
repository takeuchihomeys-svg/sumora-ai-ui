// scripts/owner-feedback-check.ts — 竹内さんの指摘の型ごとの点検の入口（LLM なし・作業員N・2026-11-21・台帳 #472）
//
// 竹内さん 11/21「この俺の指摘のようなのをちゃんと理解して自己改善していく仕組みを作って」「設計知見と協力して」「試験の部分とも連携する」。
//   型ごとに「全分野で同じ穴が無いか」を見る。今ある物を使い回し、無かった4つの型（読めていない・物差し・細分化・把握）だけ新しく数える:
//     unread         … scripts/check-unread.ts（お客様が反応したこちらの画像・お客様の画像・物件確認した の物件名）
//     no_measure     … 連携の地図と台帳のスイッチのうち、scripts/ の台本に名前が1つも出ない物（ファイルと台帳だけ）
//     not_subdivided … 連携の地図の行のうち、埋め方（fill.src）が none の物＝どこから値が来るかが決まっていない（ファイルだけ）
//     left_off       … 台帳の built_off のまま7日以上（work-items の done-check と同じ線）
//     その他の型     … 今ある点検の名前を出すだけ（材料: delivery-check・find-brain-gaps／連携: linkage-watch／決まり: brain-unknowns／故障: ops-anomaly）
//   --write の時だけ書く: 見つけた穴を台帳へ（origin=found_gap・題で重ねない）・owner_pointers のその型の行に点検の日時と穴の数・events
//   --from=<指摘の id> … その指摘の型だけ回し、設計知見を引いて（kb.ts --q=引用 --max-p=1）行に id を残す。決まりが無ければ下書きを残す
//   --decisions … 型が「その他」だけの指摘（型の点検が無い）を、決めの反映（check-decisions-reflected）とつないだ台帳の段で進める（受けて3日超・夜だけ・2027-01-02）
//   実行: npx tsx --env-file=.env.local scripts/owner-feedback-check.ts [--all | --types=unread,no_measure | --decisions] [--from=<id>] [--days=3] [--write]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync } from "node:fs";
import { runTsx } from "./lib/self-improve-growth";
import { LINKAGE_MAP } from "../app/lib/linkage-map";
import { POINTER_KIND_JA, POINTER_KINDS, type PointerKind } from "../app/lib/owner-pointers";
import { currentKbId8, decisionPointerCheck, isOtherOnlyPointer, type PointerState } from "../app/lib/owner-pointers"; // 2027-01-02 統括役: その他の型の点検
import { checkUnread } from "./check-unread";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { hasSceneTag, isSceneRuleTarget, kbSceneUntaggedLine } from "./lib/kb-scene-estimate";
import { currentOwnerOf } from "./lib/live-owner";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

/** rows … その穴のまとまりが表す行の数（地図の行・設計知見の行・欄・台帳の行）。無ければ1行と数える（2026-11-23 作業員N2・統括役「まとまりの数は残し、行の数を並べる」） */
export type Gap = { kind: PointerKind; title: string; detail: string; rows?: number };
/** 穴のまとまりが表す行の数の合計（check_gaps:<型> はまとまりの数・check_gaps_rows:<型> はこの数） */
export const gapRowsOf = (gaps: ReadonlyArray<{ rows?: number }>): number => gaps.reduce((a, g) => a + (typeof g.rows === "number" && g.rows >= 0 ? g.rows : 1), 0);
type CheckOut = { kind: PointerKind; ran: string; gaps: Gap[]; note?: string };

const EXISTING: Partial<Record<PointerKind, string>> = {
  not_delivered: "app/lib/delivery-check.ts・scripts/find-brain-gaps.ts（G1）・app/lib/material-gap-weekly.ts",
  link_broken: "scripts/linkage-watch.ts（連携の地図）・audit-link-brain.ts・統括→書き手の欄ごとの届き（作業員L #466）",
  no_rule: "app/lib/brain-unknowns.ts・scripts/knowledge-gap-weekly.ts・owner_questions",
  no_grasp: "customer-fact-ledger（欄ごとの埋まり方の点検は次の段で作る）",
  exam: "試験の係（hazard-audit・exam-base-pin）",
  process: "毎朝の拾い上げ（#41）・毎週の見回り（30755ce9）",
  outage: "app/lib/ops-anomaly.ts（5分ごと）",
};

function scriptsText(): string {
  return readdirSync("scripts").filter((f) => f.endsWith(".ts")).map((f) => { try { return readFileSync(`scripts/${f}`, "utf8"); } catch { return ""; } }).join("\n");
}

async function checkUnmeasured(): Promise<CheckOut> {
  const txt = scriptsText();
  const { data } = await sb().from("work_items").select("switch_name").not("switch_name", "is", null).not("stage", "in", "(done,dropped)").limit(3000);
  const names = new Set<string>([...LINKAGE_MAP.flatMap((r) => r.switches ?? []), ...((data ?? []) as Array<{ switch_name: string }>).map((r) => r.switch_name)]);
  const un = [...names].filter((n) => /^[A-Z0-9_]{4,}$/.test(n) && !txt.includes(n)).sort();
  // 2026-12-25 作業員W2（#1695 ③）: rows（まとまりが表す行の数）＝スイッチの数（前は rows が無く check_gaps_rows:no_measure は毎日 1・重点の型の台帳の数はこれを読む）
  return { kind: "no_measure", ran: "scripts/ の台本の中のスイッチの名前", gaps: un.length ? [{ kind: "no_measure", title: `物差しが無いスイッチ ${un.length}個（scripts/ の台本に名前が出ない）`, detail: un.slice(0, 40).join(","), rows: un.length }] : [] };
}

/** 細分化が足りない（純関数の部分）: 1つの欄に複数の意味（同じ key を複数の行が使う・読む側が4つ以上）*/
export function multiMeaningKeys(rows: ReadonlyArray<{ id: string; key: string; readers: readonly string[] }>, minReaders = 4): Array<{ key: string; ids: string[]; readers: number }> {
  const byKey = new Map<string, { ids: string[]; readers: Set<string> }>();
  for (const r of rows) {
    const k = String(r.key ?? "").trim(); if (!k) continue;
    const v = byKey.get(k) ?? { ids: [], readers: new Set<string>() };
    v.ids.push(r.id); for (const x of r.readers ?? []) v.readers.add(x); byKey.set(k, v);
  }
  return [...byKey].filter(([, v]) => v.ids.length > 1 || v.readers.size >= minReaders).map(([key, v]) => ({ key, ids: v.ids, readers: v.readers.size })).sort((a, b) => b.ids.length - a.ids.length || b.readers - a.readers);
}

/**
 * 2026-11-21 芯② 細分化が足りない（統括役の頼み）: 今ある分（連携の地図の fill.src=none）に3つを足す
 *   a 場面や状態で分かれていない決まり … 設計知見の P0/P1 の現行の行で、札に「場面:」が1つも無い物
 *   b 1つの欄に複数の意味 … 連携の地図で同じ key を複数の行が使う・読む側が4つ以上の欄
 *   c 網に当たらない番が多い分け方 … 作業員M の申込までの地図の外れ（62/198 等）は M の台本の出力を読む（まだ置き場が無い＝note で出す）
 */
async function checkSubdivide(): Promise<CheckOut> {
  const rows = LINKAGE_MAP.filter((r) => r.fill?.src === "none");
  const byStage: Record<string, string[]> = {};
  for (const r of rows) (byStage[r.stage] = byStage[r.stage] ?? []).push(r.id);
  const gaps: Gap[] = Object.entries(byStage).map(([st, ids]) => ({ kind: "not_subdivided" as const, title: `連携の地図の段 ${st}: 値の来る所が決まっていない行 ${ids.length}`, detail: ids.join(","), rows: ids.length }));
  // 2026-11-29 作業員L: 現行の P0/P1 は 1,230行（11/29）＝.limit(3000) は 1,000行で切れていた。全部を頁で読む
  const { data: kb } = await fetchAllRowsResult<{ id: string; title: string; tags: string[] | null; priority: number | null; created_at: string }>((f, t) => sb().from("system_design_thinking").select("id,title,tags,priority,created_at").eq("is_current", true).lte("priority", 1).order("id").range(f, t), { label: "owner-feedback-check の設計知見" });
  // 返信・AIX の決まりだけ（場面で分かれるべき物）。考え方・回し方の原則は場面に分けない
  // 2026-12-25 作業員W1（台帳 #506）: 定義を scripts/lib/kb-scene-estimate.ts の isSceneRuleTarget に1つにした（埋める計画の kb-scene-fill と同じ数え・中身は前と同じ）。
  //   題は変えない（台帳の行の重なりは題の数字を # にして見る）＝入口の漏れ（直近7日に入った札なし）と表で埋まる数は detail の頭に出す
  const kbRows = (kb ?? []) as Array<{ id: string; title: string; tags: string[] | null; priority: number | null; created_at: string }>;
  const noScene = kbRows.filter((r) => isSceneRuleTarget(r) && !hasSceneTag(r));
  const sceneWatch = kbSceneUntaggedLine(kbRows, Date.now(), 7);
  if (noScene.length) gaps.push({ kind: "not_subdivided", title: `場面で分かれていない返信・AIX の決まり（P0/P1・札「場面:」なし）${noScene.length}行`, detail: `入口の直近7日 ${sceneWatch.entry}行・表で埋まる ${sceneWatch.byCls.strong}・その他の候補 ${sceneWatch.byCls.cross}・分からない ${sceneWatch.byCls.unknown}（埋める計画: scripts/kb-scene-fill.ts）／${noScene.slice(0, 20).map((r) => r.id.slice(0, 8)).join(",")}`, rows: noScene.length });
  const mm = multiMeaningKeys(LINKAGE_MAP.map((r) => ({ id: r.id, key: String(r.key ?? ""), readers: r.readers ?? [] })));
  if (mm.length) gaps.push({ kind: "not_subdivided", title: `1つの欄に複数の意味の候補（同じ欄を複数の行が使う・読む側4つ以上）${mm.length}欄`, detail: mm.slice(0, 12).map((m) => `${m.key}（行 ${m.ids.length}・読む側 ${m.readers}）`).join("／"), rows: mm.length });
  return { kind: "not_subdivided", ran: "連携の地図（fill.src=none・同じ欄の複数の意味）・設計知見 P0/P1 の場面の札", gaps, note: "網に当たらない番の多い分け方（作業員M の地図の外れ）は M の台本の出力の置き場ができたら読む" };
}

async function checkLeftOff(): Promise<CheckOut> {
  const { data } = await sb().from("work_items").select("id,switch_name,updated_at").eq("stage", "built_off").limit(3000);
  const old = ((data ?? []) as Array<{ id: number; switch_name: string | null; updated_at: string }>).filter((r) => Date.now() - Date.parse(r.updated_at) >= 7 * 86_400_000);
  return { kind: "left_off", ran: "台帳の built_off のまま7日以上", gaps: old.length ? [{ kind: "left_off", title: `作った（off）のまま7日以上 ${old.length}行`, detail: old.slice(0, 40).map((r) => `#${r.id}${r.switch_name ? ":" + r.switch_name : ""}`).join(","), rows: old.length }] : [] };
}

async function checkUnreadOut(days: number): Promise<CheckOut> {
  const rows = await checkUnread(days);
  const gaps: Gap[] = rows.filter((r) => r.total > 0 && r.read < r.total).map((r) => ({ kind: "unread", title: `読めていない（${r.field}）${days}日: ${r.total - r.read}/${r.total}`, detail: `例 ${r.examples.join(",")}` }));
  return { kind: "unread", ran: `scripts/check-unread.ts（${days}日）`, gaps };
}

/** 2026-12-25 作業員W2（#1695 ③）: この型を数える点検が無い印（runChecks が今ある点検の名前だけを返した）。穴 0 は「無い」でなく「数えていない」 */
export const STUB_RAN = "今ある点検";
export const isStubCheck = (o: { ran: string }): boolean => o.ran === STUB_RAN;

export async function runChecks(kinds: PointerKind[], days: number): Promise<CheckOut[]> {
  const out: CheckOut[] = [];
  for (const k of kinds) {
    if (k === "unread") out.push(await checkUnreadOut(days));
    else if (k === "no_measure") out.push(await checkUnmeasured());
    else if (k === "not_subdivided") out.push(await checkSubdivide());
    else if (k === "left_off") out.push(await checkLeftOff());
    else out.push({ kind: k, ran: STUB_RAN, gaps: [], note: EXISTING[k] ?? "点検なし（other）" });
  }
  return out;
}

/** 設計知見を引く（kb.ts・LLM なし）。P0/P1 の行の id8 を返す */
function kbIdsFor(q: string): string[] {
  try {
    const outp = runTsx(["scripts/kb.ts", `--q=${q.slice(0, 120)}`, "--max-p=1", "--limit=3"], 90_000);
    return [...new Set([...outp.matchAll(/・([0-9a-f]{8})］/g)].map((m) => m[1]))].slice(0, 5);
  } catch { return []; }
}

/** 連携の地図の段・指摘の型 → 持ち主（統括役の割り振り 11/21）。決まらない物は統括役 */
export const STAGE_OWNER: Record<string, string> = {
  in: "作業員L", read: "作業員L", sent: "作業員L", next: "作業員L", bridge: "作業員L",
  writer: "作業員M", conductor: "作業員M", staff: "作業員M", check: "作業員H", tool_cond: "作業員K2", tool_rank: "作業員K2", tool_api: "作業員K2", tool_react: "作業員K2",
};
export const KIND_OWNER: Partial<Record<PointerKind, string>> = { unread: "作業員G", left_off: "統括役", no_measure: "統括役", exam: "作業員H", link_broken: "作業員L" };
// 2026-12-25 作業員W2（#1695 ③）: 上の2つの表の名前（作業員L・M・H・K2・G＝11/21 の割り振りのまま）をそのまま台帳の行の持ち主に書いていた
//   （kb-insert・owner-pointers --check・work-items の口から流れる --write・12/01 から 作業員G の行 2）。読み替えの表 live-owner の1か所を通す:
//   段は live-owner の STAGE_TO_LIVE（段の持ち場）・型の名前は今いる作業員へ（もういない名前は統括役）
export function gapOwnerOf(g: { kind: PointerKind; title: string }): string {
  const st = g.title.match(/連携の地図の段 ([a-z_]+):/)?.[1];
  if (st) return STAGE_OWNER[st] ? currentOwnerOf(st) : "統括役";
  return currentOwnerOf(KIND_OWNER[g.kind] ?? "統括役");
}

async function writeResults(outs: CheckOut[], fromId: number | null) {
  const db = sb();
  const now = new Date().toISOString();
  // 見つけた穴を台帳へ（題で重ねない・origin=found_gap）
  const { data: open } = await db.from("work_items").select("id,title").eq("origin", "found_gap").not("stage", "in", "(done,dropped)").limit(3000);
  const have = new Set(((open ?? []) as Array<{ title: string }>).map((r) => r.title.replace(/[0-9]+/g, "#")));
  const added: Record<string, number[]> = {};
  for (const o of outs) for (const g of o.gaps) {
    if (have.has(g.title.replace(/[0-9]+/g, "#"))) continue;
    // 2026-11-21 統括役: 持ち主・priority の空いた行を出さない（段・型から持ち主を決める・決まらない物は統括役へ）
    const owner = gapOwnerOf(g);
    const { data: ins } = await db.from("work_items").insert({ title: g.title, origin: "found_gap", stage: "todo", area: "指摘の点検", owner, priority: 10, next_step: `指摘の型「${POINTER_KIND_JA[g.kind]}」の点検で見つけた${fromId ? `（指摘 P${fromId}）` : ""}: ${g.detail.slice(0, 300)}` }).select("id").single();
    if (ins) { (added[o.kind] = added[o.kind] ?? []).push(ins.id); await db.from("work_item_events").insert({ item_id: ins.id, to_stage: "todo", actor: "owner-feedback-check", kind: "assign", note: `指摘の型 ${o.kind} の点検で足した・持ち主 ${owner}${fromId ? `（指摘 P${fromId}）` : ""}` }); }
  }
  // その型の指摘の行に点検の記録。2026-12-23 作業員W1: 1行に型が複数ある時、前は型ごとに上書きして最後の型の穴の数だけが残っていた
  //   （P515 は細分化 7・物差し 1 の穴なのに 0）→ 行ごとに型を集めて by_kind に残し（前の回の型も残す）、穴の数はその合計で1回だけ書く
  const per = new Map<number, { state: string; workItemIds: number[]; prev: unknown; kinds: CheckOut[] }>();
  for (const o of outs) {
    // 2026-12-25 作業員W2（KB 4dfe36db と同じ型）: .limit(3000) は 1,000行で静かに切れる（型ごとの閉じていない指摘は 12/25 に最大 329・帳面は 1日 約80行）→ id の並びで全部読む
    const { data: ps } = await fetchAllRowsResult((a, b) => {
      let q = db.from("owner_pointers").select("id,state,work_item_ids,check_detail").contains("kinds", [o.kind]).neq("state", "closed");
      if (fromId) q = q.eq("id", fromId);
      return q.order("id").range(a, b);
    }, { label: `owner_pointers ${o.kind}` });
    for (const p of (ps ?? []) as Array<{ id: number; state: string; work_item_ids: number[] | null; check_detail: unknown }>) {
      const cur = per.get(p.id) ?? { state: p.state, workItemIds: p.work_item_ids ?? [], prev: p.check_detail, kinds: [] };
      cur.kinds.push(o);
      cur.workItemIds = [...new Set([...cur.workItemIds, ...(added[o.kind] ?? [])])];
      per.set(p.id, cur);
    }
  }
  for (const [id, c] of per) {
    const m = mergeCheckDetail(c.prev, c.kinds, now);
    await db.from("owner_pointers").update({ checked_at: now, checked_gaps: m.gaps, check_detail: m.detail, work_item_ids: c.workItemIds, state: c.state === "received" ? "checked" : c.state, updated_at: now }).eq("id", id);
    await db.from("owner_pointer_events").insert({ pointer_id: id, kind: "check", from_state: c.state, to_state: c.state === "received" ? "checked" : null, actor: "owner-feedback-check", detail: { kinds: c.kinds.map((o) => o.kind), gaps: m.gaps, added: c.kinds.flatMap((o) => added[o.kind] ?? []) } });
  }
  return added;
}

/**
 * 点検の記録を型ごとに重ねる（純関数）: 前の by_kind は残し、この回の型だけ差し替える。穴の数は全部の型の合計。
 *   他の鍵（例の番 example_turns・同じ型の数え same_type など）はそのまま残す（統括役の決め 12/23: 点検が書き直す時も例の番は消さない）。前の形の ran・gaps・note だけ捨てる
 */
type KindDetail = { ran: string; gaps: string[]; note: string | null; at: string };
export function mergeCheckDetail(prev: unknown, outs: ReadonlyArray<{ kind: string; ran: string; gaps: ReadonlyArray<{ title: string }>; note?: string }>, at: string): { detail: Record<string, unknown> & { by_kind: Record<string, KindDetail> }; gaps: number } {
  const base = prev && typeof prev === "object" && !Array.isArray(prev) ? { ...(prev as Record<string, unknown>) } : {};
  const old = (base.by_kind && typeof base.by_kind === "object" ? (base.by_kind as Record<string, KindDetail>) : null) ?? {};
  delete base.ran; delete base.gaps; delete base.note;
  const by_kind: Record<string, KindDetail> = { ...old };
  for (const o of outs) by_kind[o.kind] = { ran: o.ran, gaps: o.gaps.map((g) => g.title), note: o.note ?? null, at };
  return { detail: { ...base, by_kind }, gaps: Object.values(by_kind).reduce((s, k) => s + (k.gaps?.length ?? 0), 0) };
}


/**
 * 2027-01-02 統括役（流れの点検 owner_pointers_flow の赤「受けたまま3日を超える指摘 115」・うち型が「その他」だけ 113本）:
 *   型の点検の無い指摘を、決めの反映（check-decisions-reflected の verdicts）とつないだ台帳の行の段で進める（app/lib/owner-pointers.ts decisionPointerCheck）。
 *   受けたまま（received）で days 日を超えた行だけ（決めてすぐは「作っていない」で当たり前）。夜の毎朝の1枚（self-improve）が同じ verdicts で呼ぶ（設計知見を2回読まない）
 */
export type DecisionSweep = { looked: number; moved: number; unread: number[]; byFinal: Record<string, number>; plan: Array<{ id: number; from: string; to: string | null; gaps: number; note: string }> };
export async function sweepDecisionPointers(db: SupabaseClient, verdicts: ReadonlyArray<{ kbId: string | null; status: string; why?: string; ledger?: number[] }>, o: { days?: number; dry?: boolean; actor?: string; nowMs?: number } = {}): Promise<DecisionSweep> {
  const nowMs = o.nowMs ?? Date.now();
  const cut = new Date(nowMs - (o.days ?? 3) * 86400e3).toISOString();
  type P = { id: number; state: PointerState; kinds: string[] | null; kb_ids: string[] | null; work_item_ids: Array<number | string> | null; check_detail: unknown };
  const { data: ps, error } = await fetchAllRowsResult<P>((a, b) => db.from("owner_pointers").select("id,state,kinds,kb_ids,work_item_ids,check_detail").eq("state", "received").lt("said_at", cut).order("id").range(a, b), { label: "その他の型の指摘" });
  if (error) throw new Error(`指摘の帳面を読めない: ${error.message}`);
  const rows = (ps ?? []).filter(isOtherOnlyPointer);
  const vmap = new Map(verdicts.filter((v) => v.kbId).map((v) => [String(v.kbId).slice(0, 8), v]));
  // 退役した決めの置き換え（2列だけ・頁で全部）
  const { data: ret, error: rerr } = await fetchAllRowsResult<{ id: string; superseded_by: string | null }>((a, b) => db.from("system_design_thinking").select("id,superseded_by").eq("is_current", false).not("superseded_by", "is", null).order("id").range(a, b), { label: "退役した決めの置き換え" });
  if (rerr) throw new Error(`退役の置き換えを読めない: ${rerr.message}`);
  const sup = new Map((ret ?? []).map((r) => [r.id.slice(0, 8), String(r.superseded_by)]));
  // 台帳の段（指摘がつないだ行＋決めがつないだ行）
  const want = new Set<number>();
  for (const p of rows) {
    for (const x of p.work_item_ids ?? []) if (Number(x) > 0) want.add(Number(x));
    for (const k of p.kb_ids ?? []) for (const x of vmap.get(currentKbId8(k, sup))?.ledger ?? []) want.add(x);
  }
  const stageById = new Map<number, string>();
  const ids = [...want];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: werr } = await db.from("work_items").select("id,stage").in("id", ids.slice(i, i + 200));
    if (werr) throw new Error(`台帳を読めない: ${werr.message}`);
    for (const w of (data ?? []) as Array<{ id: number; stage: string }>) stageById.set(Number(w.id), w.stage);
  }
  const out: DecisionSweep = { looked: rows.length, moved: 0, unread: [], byFinal: {}, plan: [] };
  const now = new Date(nowMs).toISOString();
  for (const p of rows) {
    const r = decisionPointerCheck(p, vmap, { supersededBy: sup, stageById });
    if (!r) { out.unread.push(p.id); continue; }
    out.byFinal[r.final] = (out.byFinal[r.final] ?? 0) + 1;
    out.plan.push({ id: p.id, from: p.state, to: r.to, gaps: r.gaps.length, note: r.note });
    if (!r.to) continue;
    out.moved++;
    if (o.dry) continue;
    const m = mergeCheckDetail(p.check_detail, [{ kind: "other", ran: "決めの反映（check-decisions-reflected）と台帳の段", gaps: r.gaps.map((title) => ({ title })), note: r.note }], now);
    const wi = [...new Set([...(p.work_item_ids ?? []).map((x) => Number(x)).filter((x) => x > 0), ...r.ledger])];
    const { error: uerr } = await db.from("owner_pointers").update({ checked_at: now, checked_gaps: m.gaps, check_detail: m.detail, work_item_ids: wi, state: r.to, updated_at: now }).eq("id", p.id).eq("state", p.state);
    if (uerr) throw new Error(`指摘 P${p.id} を書けない: ${uerr.message}`);
    await db.from("owner_pointer_events").insert({ pointer_id: p.id, kind: "check", from_state: p.state, to_state: r.to, actor: o.actor ?? "owner-feedback-check --decisions", detail: { kinds: ["other"], gaps: r.gaps.length, decision: r.found.map((f) => `${f.kb}=${f.status}${f.via ? `（${f.via} から）` : ""}`), ledger: r.ledger } });
  }
  return out;
}
/** 毎朝の1枚・道具の1行 */
export function decisionSweepLine(r: DecisionSweep, dry: boolean): string {
  const by = Object.entries(r.byFinal).map(([k, n]) => `${k} ${n}`).join("・") || "なし";
  return `- 型が「その他」の指摘（受けたまま3日超）を決めの反映と台帳で点検: ${r.looked}本・${dry ? "進められる" : "進めた"} ${r.moved}（${by}）・読めない ${r.unread.length}${r.unread.length ? `（P${r.unread.slice(0, 8).join(",P")}）` : ""}`;
}

async function main() {
  const days = Number(arg("days", "3")) || 3;
  // 2027-01-02 統括役: 型が「その他」だけの指摘の点検（設計知見を全部読む＝夜 JST 22〜9時だけ）
  if (flag("decisions")) {
    const h = new Date(Date.now() + 9 * 3600e3).getUTCHours();
    if (!(h >= 22 || h < 9)) { console.log("決めの反映の点検は設計知見を全部読む＝夜（JST 22〜9時）だけ"); return; }
    const { checkDecisionsReflected } = await import("./check-decisions-reflected");
    const dr = await checkDecisionsReflected(sb());
    const r = await sweepDecisionPointers(sb(), dr.verdicts ?? [], { days, dry: !flag("write") });
    console.log(decisionSweepLine(r, !flag("write")));
    for (const x of r.plan.slice(0, Number(arg("top", "40")) || 40)) console.log(`  P${x.id} ${x.from}→${x.to ?? "（そのまま）"}｜穴 ${x.gaps}｜${x.note.slice(0, 140)}`);
    return;
  }
  const fromId = arg("from") ? Number(arg("from")) : null;
  let kinds: PointerKind[] = flag("all") ? POINTER_KINDS.filter((k) => k !== "other") : (arg("types").split(",").filter((k) => (POINTER_KINDS as readonly string[]).includes(k)) as PointerKind[]);
  let pointer: { id: number; quote: string; kinds: PointerKind[]; kb_ids: string[] | null; source: string | null } | null = null;
  if (fromId) {
    const { data, error } = await sb().from("owner_pointers").select("id,quote,kinds,kb_ids,source").eq("id", fromId).single();
    if (error || !data) throw new Error(`指摘 P${fromId} が無い`);
    pointer = data as unknown as { id: number; quote: string; kinds: PointerKind[]; kb_ids: string[] | null; source: string | null };
    if (!kinds.length) kinds = pointer!.kinds.filter((k) => k !== "other");
  }
  if (!kinds.length && pointer) { console.log(`指摘 P${pointer.id} は型が「その他」だけ＝型の点検は無い。受けて3日を超えたら決めの反映の点検（--decisions・夜・毎朝の1枚）で進める`); return; }
  if (!kinds.length) { console.log("使い方: --decisions [--write] ／ --all ／ --types=unread,no_measure ／ --from=<指摘の id> [--days=3] [--write]"); return; }
  const outs = await runChecks(kinds, days);
  console.log(`指摘の型の点検（${kinds.length}型・${days}日${pointer ? `・指摘 P${pointer.id}` : ""}）`);
  for (const o of outs) {
    console.log(`- ${POINTER_KIND_JA[o.kind]}（${o.kind}）: ${o.ran}｜穴 ${o.gaps.length}（行 ${gapRowsOf(o.gaps)}）${o.note ? `｜${o.note}` : ""}`);
    for (const g of o.gaps) console.log(`    ・${g.title}｜${g.detail.slice(0, 160)}`);
  }
  if (pointer) {
    const ids = kbIdsFor(pointer.quote);
    console.log(`設計知見（${pointer.quote.slice(0, 40)}）: ${ids.join(",") || ((pointer.kb_ids ?? []).length ? `引けない・今の ${(pointer.kb_ids ?? []).join(",")} を残す` : "なし→下書きを残す")}`);
    // 2026-12-23 作業員W1: 今ある kb_ids は消さずに足す（設計知見の口 source=kb の行は自分の決定の id8 を持つ・台帳の行は台帳の kb_ids）。
    //   source=kb の行は決定がもう設計知見にある＝下書き（kb_draft）を作らない（作ると同じ決定をもう一度 kb-insert させてしまう）
    const merged = [...new Set([...(pointer.kb_ids ?? []), ...ids])];
    if (flag("write") && (merged.length || pointer.source !== "kb")) await sb().from("owner_pointers").update(merged.length ? { kb_ids: merged } : { kb_draft:`竹内さんの決定（${new Date(Date.now() + 9 * 3600e3).toISOString().slice(5, 10).replace("-", "/")}）: ${pointer.quote.slice(0, 200)} — 型 ${pointer.kinds.map((k) => POINTER_KIND_JA[k]).join("・")}（P1 の下書き・統括役が読んで kb-insert）` }).eq("id", pointer.id);
  }
  if (flag("write")) { const added = await writeResults(outs, fromId); console.log(`書いた: 台帳に足した ${Object.values(added).flat().length}行 ${JSON.stringify(added)}`); }
}

if (process.argv[1]?.endsWith("owner-feedback-check.ts")) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
