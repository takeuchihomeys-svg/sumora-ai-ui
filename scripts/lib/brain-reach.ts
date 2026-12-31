// scripts/lib/brain-reach.ts — 7日後の突き合わせの「ブレインへの届き」3段（2026-12-07 作業員D・竹内さんの決定 12/07・KB b250ded1「改善の循環はブレインと連携させる」P1）
//
// on にした直しごとに、本番に入ってから7日の内の本番のブレインの記録（brain_decision_logs.digest）で数える:
//   ① 持つ … digest.mtk（material_marks のキーの並び）に直しの印が出た番
//   ② 使う … 印の出た番のうち、MATERIAL_PRIORITY の先頭に来た（digest.mpr の4つ目）か判断がその材料の目印どおり（USED_MARKERS）の番
//   ③ 反映 … 印の出た番と出ない番で、竹内さんの一手との一致（line_watch_turns の same・same_meaning ÷ 判定済み）を比べる
//            （同じ7日・同じ物差し＝印の出た番の方が高ければ「近づいた」・判定済みが3番より少なければ「少ない」）
// 印の選び: exam-snapshot-need の SWITCH_TARGET_MARK → conductor-ownership の OWN_ROWS（名前にスイッチ名がある行）。
//   書き手の段の印（writer-marks-table）は本番の digest に欄が無い＝ここでは「印なし」（数えられない・割合の分母に入れない）
// 7日が過ぎて印が1回も出ない直しは台帳に「連携: 届いていない <SWITCH>」（持ち主はその直しの持ち主・開いた同じ鍵があれば足さない）。
//   記録だけ（MARK_EXEMPT）と、段の表で yuma だけの直しは数えない（本番の会話に出ないのが正しい）
// 書くのは --write かつ JST 22〜9時だけ（統括役: 書き込みは22時以降・毎朝の1枚は 9時前）。止める BRAIN_REACH_CHECK=off（self-improve 側）
import type { SupabaseClient } from "@supabase/supabase-js";
import { OWN_ROWS } from "../../app/lib/conductor-ownership";
import { USED_MARKERS } from "../../app/lib/material-priority";
import { SWITCH_TARGET_MARK } from "./exam-snapshot-need";
import { writeHourOk } from "./auto-forecast";
import { REACH_PLACES, WHERE_JA } from "./reach-place-table";
import { findOpenDuplicate, mergeNextStep, titleHeadOf, type OpenRow } from "./ledger-dedup";
import { fetchAllRowsResult } from "./fetch-all-rows";

export const REACH_WINDOW_DAYS = 7;
const D = 86_400_000;
const keysOf = (s: unknown) => (typeof s === "string" && s ? s.split(",") : []);
const CLOSE = new Set(["same", "same_meaning"]), JUDGED = new Set(["same", "same_meaning", "partial", "different"]);

/** スイッチ → 本番の digest.mtk に出る印と、部品の表のキー（純関数） */
export function reachMarkOf(sw: string): { mark: string; key: string | null } | null {
  const own = (m: string) => OWN_ROWS.find((r) => r.mark === m)?.key ?? null;
  if (SWITCH_TARGET_MARK[sw]) return { mark: SWITCH_TARGET_MARK[sw], key: own(SWITCH_TARGET_MARK[sw]) };
  const re = new RegExp(`(^|[^A-Z0-9_])${sw}([^A-Z0-9_]|$)`);
  const r = OWN_ROWS.find((x) => x.mark && re.test(x.name));
  return r ? { mark: r.mark!, key: r.key } : null;
}

export type ReachDecision = { id: string; atMs: number; digest: Record<string, unknown> };
export type ReachOut = {
  verdict: "届いた" | "届いていない" | "印なし" | "窓の途中";
  mark: string | null; turns: number; hold: number; used: number; usedMarker: boolean;
  closeOn: number; judgedOn: number; closeOff: number; judgedOff: number;
  reflect: "近づいた" | "遠のいた" | "同じ" | "少ない" | "—";
};
/** 直し1つの3段（純関数）。ds は窓の外も入ってよい（ここで切る）・watch は decision_id → verdict */
export function reachOf(sw: string, startMs: number, ds: readonly ReachDecision[], watch: ReadonlyMap<string, string | null>, nowMs: number, windowDays = REACH_WINDOW_DAYS): ReachOut {
  const m = reachMarkOf(sw);
  const end = Math.min(startMs + windowDays * D, nowMs);
  const inWin = ds.filter((d) => d.atMs >= startMs && d.atMs < end);
  const base: ReachOut = { verdict: "印なし", mark: m?.mark ?? null, turns: inWin.length, hold: 0, used: 0, usedMarker: false, closeOn: 0, judgedOn: 0, closeOff: 0, judgedOff: 0, reflect: "—" };
  if (!m) return base;
  const um = m.key ? USED_MARKERS[m.key] : undefined;
  base.usedMarker = !!um;
  for (const d of inWin) {
    const has = keysOf(d.digest.mtk).includes(m.mark);
    const v = watch.get(d.id);
    if (v && JUDGED.has(v)) { if (has) { base.judgedOn++; if (CLOSE.has(v)) base.closeOn++; } else { base.judgedOff++; if (CLOSE.has(v)) base.closeOff++; } }
    if (!has) continue;
    base.hold++;
    const head = m.key ? keysOf(String(d.digest.mpr ?? "").split("|")[3]).includes(m.key) : false;
    if (head || (um && um(d.digest) === true)) base.used++;
  }
  if (base.hold) {
    if (base.judgedOn < 3 || base.judgedOff < 3) base.reflect = "少ない";
    else { const a = base.closeOn / base.judgedOn, b = base.closeOff / base.judgedOff; base.reflect = a > b ? "近づいた" : a < b ? "遠のいた" : "同じ"; }
  }
  base.verdict = base.hold > 0 ? "届いた" : nowMs >= startMs + windowDays * D ? "届いていない" : "窓の途中";
  return base;
}

export const reachTitleOf = (sw: string) => `連携: 届いていない ${sw}`;
export const noMarkTitleOf = (owner: string) => `連携: 印が無い ${owner}`;
export const noDbTitleOf = (owner: string) => `連携: 印が DB に残らない ${owner}`;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");
export function reachLineOf(id: number, sw: string, r: ReachOut): string {
  if (r.verdict === "印なし") return `  - #${id} ${sw}: 印なし（本番の digest に出る印が決まっていない・届きを数えられない）`;
  return `  - #${id} ${sw}: ${r.verdict}｜持つ ${r.hold}/${r.turns}番・使う ${r.usedMarker || r.used ? `${r.used}/${r.hold}` : "目印なし"}・反映 ${r.reflect}（印あり ${pct(r.closeOn, r.judgedOn)} ${r.judgedOn}番 ／ 印なし ${pct(r.closeOff, r.judgedOff)} ${r.judgedOff}番）`;
}

/**
 * 2026-12-31 統括役（台帳 #2162・4つ目の作り手「連携」）: 「印が無い」「印が DB に残らない」の持ち主ごとの行で、今朝の組にその持ち主がもう無い行を閉じる（作った点検が自分で閉じる）。
 *   前は addRow が足すか書き直すだけで、持ち主の分が 0 になった行は開いたまま（12/31: 開いた 22本のうち 3本＝印の要らない名簿に入った 1・持ち主が変わった 2）。
 *   理解の書面（決まり8）: ①形＝閉じる手の分かれ道（行に書いた直しが今朝どの組にも無い→done／ほかの持ち主の組にある→dropped（その行に入っている）／今朝の組に持ち主がある→残す）。
 *     作る手（addRow）と閉じる手は同じ朝の組 noMarkBy・noDbBy を読む（合流）
 *   ②前提＝入口は brainReach が毎朝作る組（台帳と段の表が読めた朝・書ける時間だけ）・行は題の頭「連携: 印が無い 持ち主」「連携: 印が DB に残らない 持ち主」・stage todo だけ（人が持っている行は触らない）。
 *     書いた直しは next_step の頭（「／前:」より前＝最後に書き直した中身）に今朝の組の直しの名が出るかで見る（名は英大文字の区切りで当てる・カンマでつないだ名は1つずつ）
 *   ③入れ物＝題の頭と next_step の頭で表せる（新しい札は作らない） ④言い直し＝「作った点検が今は出さない行は、その点検が閉じる」（#2162）を4つ目の作り手に当てる
 */
export type ReachOpenRow = { id: number; title: string; stage: string; next_step?: string | null };
export type ReachClose = { id: number; title: string; stage: "done" | "dropped"; why: string };
export const reachCloseOn = (env: Record<string, string | undefined> = process.env) => (env.REACH_LEDGER_CLOSE ?? "on").trim().toLowerCase() !== "off";
const swNamesOfLabel = (label: string) => label.replace(/^#\d+\s+/, "").split("（")[0].split(",").map((x) => x.trim()).filter(Boolean);
export function reachLedgerClose(open: ReadonlyArray<ReachOpenRow>, now: { noMark: ReadonlyMap<string, readonly string[]>; noDb: ReadonlyMap<string, readonly string[]> }): ReachClose[] {
  const NO_MARK = titleHeadOf(noMarkTitleOf("")), NO_DB = titleHeadOf(noDbTitleOf(""));
  const where = new Map<string, Set<string>>(); // 直しの名 → 今朝その名がある行（「印が無い 持ち主」）
  for (const [head, m] of [[NO_MARK, now.noMark], [NO_DB, now.noDb]] as const) for (const [ow, labels] of m) for (const l of labels) for (const sw of swNamesOfLabel(l)) {
    if (!where.has(sw)) where.set(sw, new Set());
    where.get(sw)!.add(`${head.replace(/^連携: /, "")} ${ow}`);
  }
  const out: ReachClose[] = [];
  for (const r of [...open].sort((a, b) => a.id - b.id)) {
    if (r.stage !== "todo") continue;
    const head = titleHeadOf(r.title);
    const kind = head.startsWith(`${NO_MARK} `) ? "noMark" : head.startsWith(`${NO_DB} `) ? "noDb" : null;
    if (!kind) continue;
    const owner = head.slice((kind === "noMark" ? NO_MARK : NO_DB).length).trim();
    if (!owner || (kind === "noMark" ? now.noMark : now.noDb).has(owner)) continue;
    const latest = String(r.next_step ?? "").split("／前:")[0];
    const moved = [...where].filter(([sw]) => new RegExp(`(^|[^A-Z0-9_])${sw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Z0-9_]|$)`).test(latest));
    const what = kind === "noMark" ? "印が無い直し" : "印が DB に残らない直し";
    if (moved.length) out.push({ id: r.id, title: r.title, stage: "dropped", why: `今朝のブレインへの届きの点検で「${owner}」の${what}は 0・書いた直しは今朝「${[...new Set(moved.flatMap(([, s]) => [...s]))].join("」「")}」の行に入っている（${moved.slice(0, 4).map(([sw]) => sw).join("・")}${moved.length > 4 ? ` ほか ${moved.length - 4}` : ""}・持ち主が変わった）` });
    else out.push({ id: r.id, title: r.title, stage: "done", why: `今朝のブレインへの届きの点検で「${owner}」の${what}は 0（書いた直しに印が付いた・印の要らない名簿に入った・on でなくなった＝今朝の点検なら作らない行）` });
  }
  return out;
}

export type BrainReachOut = { lines: string[]; closed: number; reached: number; reachPct: number | null; noMark: number; added: number };
/** on にした直しの届き（毎朝の self-improve・軽い読み: 45日の判断の記録と見張りの番）。write でない時は数えるだけ */
export async function brainReach(sb: SupabaseClient, o: { now?: number; write?: boolean; exempt: Readonly<Record<string, string>> }): Promise<BrainReachOut> {
  const now = o.now ?? Date.now();
  const out: BrainReachOut = { lines: [], closed: 0, reached: 0, reachPct: null, noMark: 0, added: 0 };
  const [{ data: wi, error }, { data: ro, error: roErr }] = await Promise.all([
    // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「見張りが読む所を先に」）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む
    fetchAllRowsResult<{ id: number; stage: string; title: string; owner: string | null; switch_name: string }>((a, b) => sb.from("work_items").select("id,stage,title,owner,switch_name").not("switch_name", "is", null).order("id").range(a, b), { label: "brain-reach work_items", enabled: true }),
    sb.from("rollout_overrides").select("switch_name,stage,updated_at").limit(1000),
  ]);
  if (error) { out.lines.push(`- ブレインへの届き: 台帳を読めない（${error.message}）`); return out; }
  const all = (wi ?? []) as Array<{ id: number; stage: string; title: string; owner: string | null; switch_name: string }>;
  const roMap = new Map(((ro ?? []) as Array<{ switch_name: string; stage: string; updated_at: string }>).map((r) => [r.switch_name, r]));
  const roStage = (sw: string) => String(roMap.get(sw)?.stage ?? "").trim().toLowerCase();
  const targets = all.filter((it) => it.stage !== "done" && it.stage !== "dropped" && !o.exempt[it.switch_name]
    && (it.stage === "on" || (roStage(it.switch_name) !== "" && roStage(it.switch_name) !== "off")) && roStage(it.switch_name) !== "yuma");
  // 印の決まっていない直し＝MARK_EXEMPT（道具・見張り・試験・台帳だけ）に載っていない＝ブレインの材料の直しで印が無い（統括役 12/07: m が減るのを毎朝見る）
  const noMarkItems = targets.filter((it) => !reachMarkOf(it.switch_name));
  out.noMark = noMarkItems.length;
  const markTargets = targets.filter((it) => reachMarkOf(it.switch_name));
  const since = now - 45 * D;
  const started: Array<{ it: (typeof targets)[number]; startMs: number }> = [];
  for (let i = 0; i < markTargets.length; i += 200) {
    const ids = markTargets.slice(i, i + 200).map((x) => x.id);
    const { data: ev } = await fetchAllRowsResult<{ item_id: number; at: string }>((a, b) => sb.from("work_item_events").select("item_id,at").in("item_id", ids).eq("to_stage", "on").order("at", { ascending: true }).order("id").range(a, b), { label: "brain-reach work_item_events", enabled: true }); // 2026-12-24 作業員W1: .limit(5000)→.range
    const first = new Map<number, number>();
    for (const e of (ev ?? []) as Array<{ item_id: number; at: string }>) if (!first.has(e.item_id)) first.set(e.item_id, Date.parse(e.at));
    for (const it of markTargets.slice(i, i + 200)) {
      const s = first.get(it.id) ?? (roMap.get(it.switch_name) ? Date.parse(roMap.get(it.switch_name)!.updated_at) : NaN);
      if (Number.isFinite(s) && s >= since) started.push({ it, startMs: s });
    }
  }
  // 2026-12-10 作業員F（統括役の頼み・二重の台帳の行の根本）: 開いた行は switch_name の有無に関わらず読む（足す行には switch_name が無いので、
  //   前は次の朝の重ね防止に入らず毎朝もう1行足していた）。題の頭か switch_name が同じ開いた行があれば足さずに next_step を更新（scripts/lib/ledger-dedup）
  const { data: openAll } = await fetchAllRowsResult<OpenRow>((a, b) => sb.from("work_items").select("id,title,stage,switch_name,next_step").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "brain-reach open", enabled: true }); // 2026-12-24 作業員W1: .limit(5000)→.range（開いた行が 1,000 を超えると重ね防止から漏れる）
  const openRows: OpenRow[] = ((openAll ?? []) as OpenRow[]).slice();
  const canWrite = !!o.write && writeHourOk(now);
  const rows: string[] = [];
  const dayJst = new Date(now + 9 * 3600e3).toISOString().slice(5, 10).replace("-", "/");
  const addRow = async (title: string, full: string, owner: string, next: string, note: string, sw?: string) => {
    const dup = findOpenDuplicate(openRows, { title, switchName: sw });
    if (dup) {
      const merged = mergeNextStep(dup.next_step, next, dayJst);
      if (!merged) return;
      if (!canWrite) { rows.push(`    → 台帳の更新の候補: #${dup.id}（${titleHeadOf(dup.title)}）の next に「${next.slice(0, 40)}…」`); return; }
      const { error: ue } = await sb.from("work_items").update({ next_step: merged, updated_at: new Date(now).toISOString() }).eq("id", dup.id);
      if (ue) { rows.push(`    → 台帳を更新できない: #${dup.id} ${ue.message}`); return; }
      dup.next_step = merged; rows.push(`    → 台帳を更新した（足さない）: #${dup.id} ${titleHeadOf(dup.title)}`);
      return;
    }
    openRows.push({ id: -1, title: full, stage: "todo", switch_name: null, next_step: next });
    if (!canWrite) { rows.push(`    → 台帳の候補: ${full}（${owner}）`); return; }
    const { data: ins, error: e } = await sb.from("work_items").insert({ title: full, stage: "todo", owner, origin: "found_gap", next_step: next, requested_at: new Date(now).toISOString() }).select("id").single();
    if (e) { rows.push(`    → 台帳に足せない: ${e.message}`); return; }
    await sb.from("work_item_events").insert({ item_id: (ins as { id: number }).id, from_stage: null, to_stage: "todo", actor: "self-improve", note });
    out.added++; rows.push(`    → 台帳に足した: #${(ins as { id: number }).id} ${title}（${owner}）`);
  };
  // 印が無い直し: 持ち主ごとに1行（統括役 12/07: 入口は1つ・行の中でブレインと AIX・出口を分けて並べる・印を書く所を足す記録だけの直し）
  //   AIX・出口の側は scripts/lib/reach-place-table.ts の表（コードを読んで作った・on かどうかは問わない＝on にする前に印が要る）。持ち主は台帳の直しの持ち主・無ければ表の持ち主
  const ownerOfSw = new Map(all.filter((x) => x.stage !== "done" && x.stage !== "dropped").map((x) => [x.switch_name, x.owner || ""] as const));
  const ownOf = (sw: string, fb: string) => ownerOfSw.get(sw) || fb || "統括役";
  type Ent = { label: string; add: string };
  const noMarkBy = new Map<string, { brain: Ent[]; aix: Ent[] }>(), noDbBy = new Map<string, Ent[]>();
  const nm = (ow: string) => { if (!noMarkBy.has(ow)) noMarkBy.set(ow, { brain: [], aix: [] }); return noMarkBy.get(ow)!; };
  for (const it of noMarkItems) nm(it.owner || "統括役").brain.push({ label: `#${it.id} ${it.switch_name}`, add: "brain-core の material_marks（digest.mtk）に印・SWITCH_TARGET_MARK に載せる" });
  for (const r of REACH_PLACES) {
    const ow = ownOf(r.sw, r.owner), label = `${r.sw}（${WHERE_JA[r.where]}）`;
    if (r.kind === "none") nm(ow).aix.push({ label, add: r.addAt ?? "" });
    else if (r.kind === "log" || r.addAt) noDbBy.set(ow, [...(noDbBy.get(ow) ?? []), { label: `${label}${r.kind === "log" ? `・今は ${r.place.split("（")[0]}` : "・欄はあるが出所を分けられない"}`, add: r.addAt ?? "" }]);
  }
  const short = (xs: Ent[], n: number) => `${xs.slice(0, n).map((x) => x.label.split("（")[0]).join("・")}${xs.length > n ? ` ほか ${xs.length - n}` : ""}`;
  const noMarkLines: string[] = [];
  for (const [ow, g] of [...noMarkBy.entries()].sort((a, b) => (b[1].brain.length + b[1].aix.length) - (a[1].brain.length + a[1].aix.length))) {
    noMarkLines.push(`  - 印が無い（${ow}）: ブレイン ${g.brain.length}件${g.brain.length ? `（${short(g.brain, 8)}）` : ""}／AIX・出口 ${g.aix.length}件${g.aix.length ? `（${short(g.aix, 6)}）` : ""}`);
    await addRow(noMarkTitleOf(ow), `${noMarkTitleOf(ow)}（ブレイン ${g.brain.length}件・AIX・出口 ${g.aix.length}件）`, ow,
      [g.brain.length ? `【ブレイン】${g.brain.map((x) => x.label).join("・")} → 直しごとに ${g.brain[0].add}` : "", g.aix.length ? `【AIX・出口】${g.aix.map((x) => `${x.label} → ${x.add}`).join("／")}` : ""].filter(Boolean).join("　") + "（記録だけ・試験なしで翌晩の束）",
      "ブレインへの届き（印が無い直し・持ち主ごと）");
  }
  for (const [ow, xs] of noDbBy) {
    noMarkLines.push(`  - 印が DB に残らない（${ow}）${xs.length}件: ${short(xs, 8)}`);
    await addRow(noDbTitleOf(ow), `${noDbTitleOf(ow)}（AIX・出口 ${xs.length}件の印がログだけ・または出所を分けられない）`, ow,
      `${xs.map((x) => `${x.label} → ${x.add}`).join("／")}（ログの印を aix_usage_logs の meta か conditions_snapshot に写す・記録だけ・試験なしで翌晩の束）`, "AIX・出口への届き（印が DB に残らない・持ち主ごと）");
  }
  // 2026-12-31 統括役（台帳 #2162・4つ目の作り手「連携」）: 今朝の組に持ち主がもう無い「印が無い」「印が DB に残らない」の行を閉じる（決まりは reachLedgerClose・todo の行だけ・書ける時間だけ・
  //   段の表が読めた朝だけ・前の next_step は消さずに上に1行）。12/31 の見込み: done 1・dropped 2。止める: REACH_LEDGER_CLOSE=off
  if (canWrite && !roErr && reachCloseOn()) {
    const noMarkNow = new Map([...noMarkBy].map(([k, g]) => [k, [...g.brain, ...g.aix].map((x) => x.label)] as const));
    const noDbNow = new Map([...noDbBy].map(([k, xs]) => [k, xs.map((x) => x.label)] as const));
    const at = new Date(now).toISOString(), stamp = new Date(now + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
    let closedR = 0;
    for (const c of reachLedgerClose(openRows.filter((r) => r.id > 0), { noMark: noMarkNow, noDb: noDbNow })) {
      const prev = openRows.find((r) => r.id === c.id)?.next_step ?? "";
      const { data: up, error: ce } = await sb.from("work_items").update({ stage: c.stage, done_at: at, progress_at: at, next_step: `${c.stage === "done" ? `点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}` : `[${stamp} 朝の自己改善] 閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）`}\n${prev}`.slice(0, 4000) }).eq("id", c.id).eq("stage", "todo").select("id");
      if (!ce && (up ?? []).length) closedR++;
    }
    noMarkLines.push(`  - 持ち主の組が今朝は無い行を閉じた ${closedR}（印が付いた・印の要らない名簿に入った・持ち主が変わった＝今朝の点検なら作らない行・todo の行だけ・#2162）`);
  }
  const tail = () => { out.reachPct = out.closed ? Math.round((out.reached / out.closed) * 1000) / 10 : null;
    out.lines.push(`- ブレインへの届き: 届いた割合 ${out.reachPct ?? "—"}%（数えられる直し ${out.closed}件中 ${out.reached}・7日の窓が閉じた物）｜印が無くて数えられない材料の直し ${out.noMark}件${canWrite ? `・台帳に足した ${out.added}` : o.write ? "・JST 9〜22時なので台帳に書かない" : ""}`, ...rows, ...noMarkLines); };
  if (!started.length) { tail(); return out; }
  const from = new Date(Math.min(...started.map((x) => x.startMs))).toISOString();
  const ds: ReachDecision[] = [];
  for (let p = 0; p < 20; p++) {
    const { data, error: e } = await sb.from("brain_decision_logs").select("id,created_at,digest").gte("created_at", from).order("created_at").range(p * 1000, p * 1000 + 999);
    if (e) { out.lines.push(`- ブレインへの届き: 判断の記録を読めない（${e.message}）`); return out; }
    for (const r of (data ?? []) as Array<{ id: string; created_at: string; digest: Record<string, unknown> | null }>) ds.push({ id: r.id, atMs: Date.parse(r.created_at), digest: r.digest ?? {} });
    if ((data ?? []).length < 1000) break;
  }
  const watch = new Map<string, string | null>();
  for (let p = 0; p < 20; p++) {
    const { data } = await sb.from("line_watch_turns").select("decision_id,verdict").gte("created_at", from).not("decision_id", "is", null).range(p * 1000, p * 1000 + 999);
    for (const r of (data ?? []) as Array<{ decision_id: string; verdict: string | null }>) watch.set(r.decision_id, r.verdict);
    if ((data ?? []).length < 1000) break;
  }
  for (const { it, startMs } of started.sort((a, b) => a.startMs - b.startMs)) {
    const r = reachOf(it.switch_name, startMs, ds, watch, now);
    rows.push(reachLineOf(it.id, it.switch_name, r));
    if (r.verdict === "窓の途中") continue;
    out.closed++;
    if (r.verdict === "届いた") { out.reached++; continue; }
    await addRow(reachTitleOf(it.switch_name), `${reachTitleOf(it.switch_name)}（本番に入って7日で印 ${r.mark} が0回・${r.turns}番・#${it.id}）`, it.owner || "統括役",
      `#${it.id} ${it.switch_name} の印 ${r.mark} が本番のブレインの記録に出ない。材料に届かない所（入口・条件・段の表）を確かめてつなぐか、印の付け方を直す`, "ブレインへの届き（7日で印0回）", it.switch_name);
  }
  tail();
  return out;
}
