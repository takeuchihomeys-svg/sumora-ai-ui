// scripts/lib/decision-bridge-run.ts — 夜の「決めが本番に入ったか」の数えの、台帳の行の無い決めを柱3 の束にする（台帳 #1881 ②・KB 931ffc7f）
//   決まりは scripts/lib/decision-bridge.ts（純関数・試験あり）。ここは書くだけ（数えは呼ぶ側の checkDecisionsReflected の結果をもらう＝読み直さない）。
//   呼ぶ所: scripts/self-improve.ts の夜の回（JST 22〜9時・--write の時だけ・決めの数えの直後）。LLM なし・埋め込みなし。
//   書く物: 分けごとに1行の束（同じ頭の開いた行があれば題と next_step を今の数に・無ければ柱3 の子に作る）。
//   宙に浮いた決めが 0 になった分けの束は、本番の数（measured_after=0・measured_n=その分けの決めの数）を付けて閉じる（済みの線 f06c2a00 の「本番の数」）。
// 2026-12-31 作業員W2（台帳 #1874・統括役 12/31 14時台）: 今ある束の行は丸ごと置き換えない（閉じる時も）。頭の【線】と持ち主の行を残して結びの塊だけ替え、
//   updated_at は todo の行だけ進める（decisionBundlePatch・scripts/lib/ledger-next-merge.ts）。閉じる時の updated_at は今のまま。
//   塊の形が崩れて替えられない束は書かずに error に残す（投げると呼ぶ側の core:decision_floating の行まで書かれない）
import { ledgerAreaForWrite } from "../../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import type { SupabaseClient } from "@supabase/supabase-js";
import { BRIDGE_KINDS, DECISION_BRIDGE_HEAD, DECISION_BRIDGE_PILLAR, decisionBundleHead, decisionBundleNext, decisionBundlePatch, decisionBundleTitle, decisionBundles, floatingTotal, isDecisionBlockStart, type BridgeInput, type BridgeKind } from "./decision-bridge";
import { mergeAutoBlock } from "./ledger-next-merge";
import { gateCtxOf, gateAllowsInsert, gateTail } from "./redetect-gate-run"; // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 柱の子を作る前の入口

type Item = { d: { kbId?: string | null; title: string; createdAt?: string | null }; v: { ledger: number[]; offHint?: boolean }; days?: number | null };
export type BridgeSource = { notBuilt: ReadonlyArray<Item>; offByAge: ReadonlyArray<Item>; partial: ReadonlyArray<Item> };
export type DecisionBridgeRun = { floating: number; byKind: Record<BridgeKind, number>; created: number[]; updated: number[]; closed: number[]; error?: string; dry?: boolean; gate?: string };

const KB_931 = "931ffc7f-6f1f-43a3-9b60-b41848b4a28d";
const jst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");

export function bridgeInputsOf(dr: BridgeSource, nowMs: number): Record<BridgeKind, BridgeInput[]> {
  const days = (x: Item) => x.days ?? (x.d.createdAt ? Math.max(0, Math.floor((nowMs - Date.parse(x.d.createdAt)) / 86_400_000)) : null);
  const m = (x: Item): BridgeInput => ({ kbId: x.d.kbId ?? null, title: x.d.title, days: days(x), ledger: x.v.ledger ?? [], offHint: x.v.offHint });
  return { not_built: dr.notBuilt.map(m), built_off: dr.offByAge.map(m), partial: dr.partial.map(m) };
}

export async function syncDecisionBundles(sb: SupabaseClient, dr: BridgeSource, opts: { dry?: boolean } = {}): Promise<DecisionBridgeRun> {
  const bundles = decisionBundles(bridgeInputsOf(dr, Date.now()));
  const byKind = Object.fromEntries(BRIDGE_KINDS.map((k) => [k, bundles.find((b) => b.kind === k)?.floating.length ?? 0])) as Record<BridgeKind, number>;
  const run: DecisionBridgeRun = { floating: floatingTotal(bundles), byKind, created: [], updated: [], closed: [], ...(opts.dry ? { dry: true } : {}) };
  const { data: open, error: oe } = await sb.from("work_items").select("id,title,parent_id,stage,next_step").like("title", `${DECISION_BRIDGE_HEAD}%`).not("stage", "in", "(on,done,dropped)").order("id").range(0, 49);
  if (oe) return { ...run, error: `台帳を読めなかった（${oe.message}）` };
  if (opts.dry) return run;
  const openRows = (open ?? []) as Array<{ id: number; title: string; parent_id: number | null; stage: string | null; next_step: string | null }>;
  const stamp = jst();
  const nowIso = new Date().toISOString();
  // 2027-01-01 作業員W1（#2235・統括役の選択 ア・22時前の選択 束はア／測って閉じるはイ）: 作る前に入口。題に数が入るので頭（decisionBundleHead）で照らす。
  //   同じ頭の開いた行（段 on など自分の読みの外）に重ね、同じ頭の済んだ束がまた出たら開き直す（段 todo・頭に再発の1行・1晩に1回まで）
  const gate = gateCtxOf("decision-bridge-run");
  for (const b of bundles) {
    const hit = openRows.find((r) => r.title.startsWith(decisionBundleHead(b.kind)));
    if (!b.floating.length) {
      if (!hit) continue;
      // 0 になった＝本番の数で閉じる（夜の数えの数をそのまま付ける）。頭の【線】と持ち主の行は残す（#1874）
      const closeNext = (() => { try {
        return mergeAutoBlock(hit.next_step, `${decisionBundleNext(b, stamp)}\n[${stamp} 夜の数え・#1881 ②] 台帳の行の無い決めが 0本になったので閉じた（本番の数: 夜の数えの ${b.all}本のうち行の無い物 0）`, isDecisionBlockStart);
      } catch (e) { run.error = `束の行の next_step を替えられなかった（${b.kind}: ${e instanceof Error ? e.message : String(e)}）`; return null; } })();
      if (closeNext == null) continue;
      const { error: ce } = await sb.from("work_items").update({
        stage: "done", done_at: nowIso, measured_at: nowIso, measured_after: 0, measured_n: b.all, title: decisionBundleTitle(b), updated_at: nowIso,
        next_step: closeNext,
      } as never).eq("id", hit.id).not("stage", "in", "(on,done,dropped)");
      if (!ce) run.closed.push(hit.id);
      continue;
    }
    const patch = (() => { try { return decisionBundlePatch(b, stamp, hit ?? null, nowIso); } catch (e) { run.error = `束の行の next_step を替えられなかった（${b.kind}: ${e instanceof Error ? e.message : String(e)}）`; return null; } })();
    if (!patch) continue;
    if (hit) {
      const { error: ue } = await sb.from("work_items").update({ ...patch, ...(hit.parent_id == null ? { parent_id: DECISION_BRIDGE_PILLAR } : {}) } as never).eq("id", hit.id);
      if (!ue) run.updated.push(hit.id);
      continue;
    }
    if (!(await gateAllowsInsert(sb, gate, { title: patch.title, origin: "found_gap", head: decisionBundleHead(b.kind), why: patch.title.slice(decisionBundleHead(b.kind).length) }))) continue;
    const { data: last } = await sb.from("work_items").select("pillar_order").eq("parent_id", DECISION_BRIDGE_PILLAR).not("pillar_order", "is", null).order("pillar_order", { ascending: false }).range(0, 0);
    const order = Math.max(100, Number((last?.[0] as { pillar_order?: number } | undefined)?.pillar_order ?? 99) + 1);
    const { data: owner } = await sb.from("work_items").select("owner").eq("id", DECISION_BRIDGE_PILLAR).range(0, 0);
    // kb_ids は 931ffc7f だけ（宙に浮いた決めの id を入れると次の晩に「行がある」に数えて自分で数を消す）
    const { data: ins, error: ie } = await sb.from("work_items").insert({
      ...patch, origin: "found_gap", stage: "todo", area: ledgerAreaForWrite("土台", patch.title), owner: ((owner?.[0] as { owner?: string } | undefined)?.owner ?? "統括役"),
      parent_id: DECISION_BRIDGE_PILLAR, pillar_order: order, kb_ids: [KB_931],
    } as never).select("id").single();
    if (ie || !ins) { run.error = `束の行を作れなかった（${b.kind}: ${ie?.message ?? "?"}）`; continue; }
    run.created.push((ins as { id: number }).id);
  }
  const tail = gateTail(gate);
  return tail ? { ...run, gate: tail } : run;
}

export function decisionBridgeLine(r: DecisionBridgeRun): string {
  if (r.error && !r.created.length && !r.updated.length && !r.closed.length) return `- 決めの台帳への橋（#1881 ②）: 動かなかった（${r.error}）`;
  const by = BRIDGE_KINDS.map((k) => `${k === "not_built" ? "作っていない" : k === "built_off" ? "作ったまま off" : "一部だけ"} ${r.byKind[k]}`).join("・");
  return `- 決めの台帳への橋（#1881 ②）: 台帳の行の無い決め ${r.floating}本（${by}）を柱3 の束に（作った ${r.created.length}${r.created.length ? `: #${r.created.join("・#")}` : ""}・更新 ${r.updated.length}・0 で閉じた ${r.closed.length}）${r.dry ? "（試し・書いていない）" : ""}${r.gate ?? ""}${r.error ? `｜${r.error}` : ""}`;
}
