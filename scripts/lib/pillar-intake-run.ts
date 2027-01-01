// scripts/lib/pillar-intake-run.ts — 柱の外の開いた行を自動で柱の列へ入れる（台帳 #1837 ①・KB e237c114・4b0a6d3c）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「これでおねがい！！ちゃんと仕組整えて必ず完了までできるように」）:
//   作業員は柱の「次」からしか取らない（8a553342）。見つける道具が作る行は柱の外に生まれ、12/26 には 733本が誰にも取られず溜まっていた。
//   置き場の決まりは scripts/lib/pillar-intake.ts（純関数・試験あり）。ここは読む→近さ→書くだけ。
// 呼ぶ所（どれも同じ関数）:
//   ・scripts/check-improve-flow.ts --ledger（Windows の予定 \sumora\improve-flow から3時間ごと・点検の前に入れる）
//   ・scripts/self-improve.ts --write（朝・見つけた穴を台帳に足した直後）
//   ・scripts/pillar-intake.ts --auto（手で・--dry で書かない）
// 静かに壊れない: 柱の外が 0 なら埋め込みを呼ばない。埋め込みに失敗したら束で決まる行だけ置き、残りは柱の外のまま
//   （6時間を過ぎると流れの点検 work_outside_pillars が赤＝入口が止まったと分かる）。書く時は「まだ柱の外で、親が読んだ時のまま」の行だけ。
// 費用: 柱の外がある時だけ text-embedding-3-small（柱の題・柱の中の開いた行と 120日以内の行 約2,000本＋柱の外・約 $0.002）。LLM なし。
//   DB は work_items を頁で読む（千数百行の小さな表・昼も可）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { embedTexts } from "../../app/lib/design-knowledge-rag-server";
import { cosine } from "../../app/lib/design-knowledge-rag";
import { fetchAllRowsResult } from "./fetch-all-rows";
import {
  isPillarTitle, nextOrders, openBundles, pickPillarBalanced, pillarMembership, placeFloating, rootsToPlace,
  type IntakeRun, type Neighbor, type PillarPick,
} from "./pillar-intake";
import { redetectGuardOf, redetectDropReasonOf, stopNoteOf, reopenNoteOf, type StageRow } from "./redetect-guard";

type Row = { id: number; title: string; area: string | null; origin: string | null; stage: string; parent_id: number | null; pillar_order: number | null; created_at: string; next_step: string | null;
  switch_name: string | null; switch_default: string | null; done_at: string | null; updated_at: string | null };

const OPEN = (s: string) => !["on", "done", "dropped"].includes(s);
const REF_DAYS = 120;
const jst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
const text = (r: Pick<Row, "title" | "area">) => `${r.title ?? ""}`.replace(/\s+/g, " ").slice(0, 300) + (r.area ? ` [${r.area}]` : "");
const empty = (): IntakeRun => ({ floating: 0, placed: 0, toBundle: 0, toPillar: 0, unsure: 0, left: 0, tokens: 0, ids: [] });

export async function intakeFloating(sb: SupabaseClient, opts: { dry?: boolean } = {}): Promise<IntakeRun> {
  const run = empty();
  if (opts.dry) run.dry = true;
  const { data, error } = await fetchAllRowsResult<Row>(
    (a, b) => sb.from("work_items").select("id,title,area,origin,stage,parent_id,pillar_order,created_at,next_step,switch_name,switch_default,done_at,updated_at").order("id").range(a, b),
    { label: "pillar-intake auto" },
  );
  if (error || !data) return { ...run, error: `台帳を読めなかった（${error?.message ?? "?"}）` };
  const rows = data;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pillarRows = rows.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped");
  const pillarIds = new Set(pillarRows.map((r) => r.id));
  if (!pillarIds.size) return { ...run, error: "柱の行が無い" };
  const inside = pillarMembership(rows);
  const outside = rows.filter((r) => OPEN(r.stage) && !pillarIds.has(r.id) && !inside.has(r.id));
  run.floating = outside.length;
  if (!outside.length) return run;
  let floating = rootsToPlace(outside, rows);

  // 2027-01-01 作業員W1（#2235 問3・統括役の選択 ア）: 済んだ行と同じ題の出し直しは柱に置かない＝理由つき dropped（消さない）にして、済んだ行に1行。
  //   済んだ行のスイッチが本番で on でない時は「開いた扱い」の印（ledger-flow-balance が開いた行に数える＝反映の抜けを隠さない）。竹内さんの頼みの行は止めない
  const doneRows = rows.filter((r) => r.stage === "done");
  let overrides: StageRow[] | null = null;
  const guards = new Map<number, Exclude<ReturnType<typeof redetectGuardOf>, { kind: "create" }>>();
  for (const r of floating) {
    let g = redetectGuardOf({ title: r.title, origin: r.origin, id: r.id }, doneRows);
    if (g.kind !== "create" && (g.done.switch_name ?? "").trim()) {
      if (!overrides) {
        const { data: ov, error: oe } = await sb.from("rollout_overrides").select("switch_name,stage");
        if (oe) { run.error = `段の表を読めない（${oe.message}）＝出し直しの行は置かずに残した`; guards.set(r.id, g); continue; }
        overrides = (ov ?? []) as StageRow[];
      }
      g = redetectGuardOf({ title: r.title, origin: r.origin, id: r.id }, doneRows, overrides);
    }
    if (g.kind !== "create") guards.set(r.id, g);
  }
  if (guards.size) {
    floating = floating.filter((r) => !guards.has(r.id));
    const ts0 = jst();
    for (const [id, g] of guards) {
      const r = byId.get(id)!;
      if (opts.dry) { run.redetectStopped = (run.redetectStopped ?? 0) + 1; if (g.kind === "reopen") run.redetectReopened = (run.redetectReopened ?? 0) + 1; continue; }
      if (run.error?.startsWith("段の表を読めない") && g.kind === "stop" && (g.done.switch_name ?? "").trim()) continue; // スイッチの段が分からない物は動かさない
      const tool = "pillar-intake-run";
      const reason = redetectDropReasonOf(g, tool);
      const { data: upd, error: ue } = await sb.from("work_items").update({ stage: "dropped", blocker: reason, next_step: `${r.next_step ?? ""}\n[${ts0} 入口] ${reason}`, updated_at: new Date().toISOString() } as never)
        .eq("id", id).eq("stage", r.stage).select("id");
      if (ue || !upd?.length) continue;
      await sb.from("work_item_events").insert({ item_id: id, from_stage: r.stage, to_stage: "dropped", actor: "入口（pillar-intake-run）", note: reason } as never);
      const note = g.kind === "reopen" ? reopenNoteOf(ts0, tool, g.switchName, `#${id}`) : stopNoteOf(ts0, tool, `#${id}`);
      const d = byId.get(g.done.id);
      await sb.from("work_items").update({ next_step: `${d?.next_step ?? g.done.next_step ?? ""}\n${note}`, updated_at: new Date().toISOString() } as never).eq("id", g.done.id).eq("stage", "done");
      if (d) d.next_step = `${d.next_step ?? ""}\n${note}`;
      run.redetectStopped = (run.redetectStopped ?? 0) + 1;
      if (g.kind === "reopen") run.redetectReopened = (run.redetectReopened ?? 0) + 1;
    }
    if (!floating.length) return run;
  }

  // 近さ: 柱の題と柱の中の行（開いた物と 120日以内に作った物）。柱の外の行どうしは比べない（柱の列に入っている物が正）
  const since = Date.now() - REF_DAYS * 86_400_000;
  const refs = [
    ...pillarRows.map((p) => ({ pillar: p.id, t: text(p) })),
    ...rows.filter((r) => inside.has(r.id) && (OPEN(r.stage) || Date.parse(r.created_at) >= since)).map((r) => ({ pillar: inside.get(r.id)!, t: text(r) })),
  ];
  const picks = new Map<number, PillarPick>();
  try {
    const all = [...refs.map((x) => x.t), ...floating.map(text)];
    const vecs: Array<number[] | null> = [];
    for (let i = 0; i < all.length; i += 200) { const e = await embedTexts(all.slice(i, i + 200)); vecs.push(...e.vectors); run.tokens += e.tokens; }
    const refVec = vecs.slice(0, refs.length), flVec = vecs.slice(refs.length);
    floating.forEach((r, i) => {
      const v = flVec[i];
      if (!v) return;
      const nb: Neighbor[] = refs.flatMap((ref, j) => (refVec[j] ? [{ pillar: ref.pillar, sim: cosine(v, refVec[j]!) }] : []));
      picks.set(r.id, pickPillarBalanced(nb));
    });
  } catch (e) {
    run.error = `埋め込みに失敗（${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}）＝束で決まる行だけ置いた`;
  }

  const places = placeFloating(floating, picks, openBundles(rows, inside), nextOrders(rows, pillarIds));
  run.left = outside.length - places.length - (run.redetectStopped ?? 0); // 入口で止めた出し直しは「置けなかった」に数えない（#2235）
  if (opts.dry) {
    run.placed = places.length; run.toBundle = places.filter((p) => p.via === "bundle").length; run.toPillar = places.length - run.toBundle;
    run.unsure = places.filter((p) => p.unsure).length; run.ids = places.map((p) => p.id);
    return run;
  }
  const ts = jst();
  const bundleAdds = new Map<number, number[]>();
  for (const p of places) {
    const r = byId.get(p.id)!;
    const where = p.via === "bundle" ? `束 #${p.parent}（柱 #${p.pillar}）` : `柱 #${p.pillar}`;
    const note = `\n[${ts} 統括役] 柱の外から${where}の子へ（自動の入口・scripts/lib/pillar-intake-run.ts・#1837・KB e237c114）`
      + (p.unsure ? `・迷い: 二番は柱 #${p.second ?? "?"}（合わなければ持ち主が動かす）` : "")
      + (r.parent_id != null ? `・元の親 #${r.parent_id} は閉じていて柱につながらない` : "");
    const patch: Record<string, unknown> = { parent_id: p.parent, next_step: `${r.next_step ?? ""}${note}`, updated_at: new Date().toISOString() };
    if (p.order != null) patch.pillar_order = p.order;
    let q = sb.from("work_items").update(patch as never).eq("id", p.id).not("stage", "in", "(on,done,dropped)");
    q = r.parent_id == null ? q.is("parent_id", null) : q.eq("parent_id", r.parent_id);
    const { data: upd, error: ue } = await q.select("id");
    if (ue || !upd?.length) { run.left++; continue; }
    run.placed++; run.ids.push(p.id);
    if (p.via === "bundle") { run.toBundle++; bundleAdds.set(p.parent, [...(bundleAdds.get(p.parent) ?? []), p.id]); } else run.toPillar++;
    if (p.unsure) run.unsure++;
  }
  // 束には「同じ型が届いた」を1行（中身の数が増えたと持ち主に見える）
  for (const [bid, ids] of bundleAdds) {
    const b = byId.get(bid);
    if (!b) continue;
    await sb.from("work_items").update({ next_step: `${b.next_step ?? ""}\n[${ts} 統括役] 同じ型が届いた: ${ids.map((x) => `#${x}`).join("・")}（自動の入口・#1837）`, updated_at: new Date().toISOString() } as never).eq("id", bid);
  }
  return run;
}
