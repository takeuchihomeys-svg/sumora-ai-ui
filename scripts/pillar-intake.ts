// scripts/pillar-intake.ts — 柱の外の開いた行を柱の列へ（台帳 #1837・KB e237c114）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「弱い部分とかって見つかったらちゃんと強化されるような仕組み…めっちゃ弱い気する・毎回放置」）:
//   作業員は柱の「次」からしか取らない（8a553342）。柱の外の行（12/26 16時 726 本）は誰も取らない＝放置になる。
//   この台本は ①柱の外の開いた行を、柱の中の行（済みも含む）への近さで柱に振り分ける計画を作り（DB に書かない）、
//   ②計画を見てから --apply で柱の子にする（段は変えない・閉じない・竹内さんの頼みは束ねない）。
//   同じ型（題の頭が3本以上同じ）は1行の束にまとめ、件数で直す。作ったまま off は柱ごとに1束（試験→on か理由つきで閉じる）。
//   迷う行（近い柱が割れている・遠い）は柱に入れず、計画の「迷う」に出す（推測で入れない）。
//   費用: 埋め込み（text-embedding-3-small・約1,000本・$0.002 前後）。LLM は呼ばない。DB は work_items を頁で読むだけ（小さな表・昼も可）。
// 使い方:
//   npx tsx --env-file=.env.local scripts/pillar-intake.ts --out=<plan.json>     # 計画だけ
//   npx tsx --env-file=.env.local scripts/pillar-intake.ts --apply=<plan.json>   # 計画どおりに柱の子へ（その時も柱の外で開いている行だけ）
//   --override=1744:1780,1743:1778  … 統括役が決めた柱（近さで決まらない大きな行）
//   --auto [--dry]                  … 自動の入口（3時間ごとの check-improve-flow --ledger・朝の self-improve --write と同じ・scripts/lib/pillar-intake-run.ts）
//   --closed-review [--write]       … 済みの線（12/26 16時）の前に根拠なしで閉じた行（7日）を持ち主ごとに出す・--write で見直しの行を #1838 の子に1行（同じ題の開いた行があれば作らない）
//   --rank [--dry]                  … 柱の列の自動の帯（100 から）を第2の竹内の仕事の重みで並べ直す（朝の self-improve --write と同じ・scripts/lib/pillar-rank-run.ts）
//   --rules [--dry]                 … 柱の今と次2本に作業の前に読む決まり（設計知見の RAG・P0/P1 の上位）を付ける（朝の self-improve --write と同じ・scripts/lib/pillar-rules-run.ts・#1881 ③）
//   --include-unsure                … 迷う行も一番の柱へ（next_step に「迷い: 二番の柱」を書く＝持ち主が合わなければ動かす。柱の外に残すと誰も取らない・12/26 竹内さん「まず仕組みを完全に」）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { embedTexts } from "../app/lib/design-knowledge-rag-server";
import { cosine } from "../app/lib/design-knowledge-rag";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { bundleKeys, closedBeforeLine, countOf, pickPillarBalanced, rankRows, DONE_LINE_SINCE, type Neighbor, type PillarLedgerRow } from "./lib/pillar-intake";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { gateCtxOf, gateAllowsInsert, gateTail } from "./lib/redetect-gate-run"; // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 柱の子を作る前の入口（同じ題の開いた行に重ねる・済んだ行に止めた1行）
import { rootKeysMerge } from "./lib/root-keys"; // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）

type Row = { id: number; title: string; area: string | null; origin: string | null; stage: string; owner: string | null; switch_name: string | null; parent_id: number | null; pillar_order: number | null; created_at: string; next_step: string | null };
type Plan = {
  at: string;
  pillars: Array<{ id: number; title: string }>;
  assign: Array<{ id: number; pillar: number; order: number; bundle: string | null; conf: number; topSim: number; count: number; origin: string | null; stage: string; title: string; unsure?: boolean; second?: number | null; forced?: boolean }>;
  bundles: Array<{ key: string; pillar: number; order: number; members: number[]; area: string | null }>;
  unsure: Array<{ id: number; conf: number; topSim: number; best: number | null; second: number | null; origin: string | null; title: string }>;
  orphanOpen: number;
  tokens: number;
};

const arg = (k: string, d = "") => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const OVERRIDE = new Map(arg("override").split(",").map((x) => x.split(":").map(Number)).filter((x) => x.length === 2 && x.every(Number.isFinite)) as Array<[number, number]>);
const INCLUDE_UNSURE = process.argv.includes("--include-unsure");
const OPEN = (s: string) => !["on", "done", "dropped"].includes(s);
const ORDER_BASE = 100; // 柱の今と手で決めた次（0〜）の後ろに並べる
const jst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");

async function readRows(sb: SupabaseClient): Promise<Row[]> {
  return fetchAllRows<Row>((a, b) => sb.from("work_items").select("id,title,area,origin,stage,owner,switch_name,parent_id,pillar_order,created_at,next_step").order("id").range(a, b), { label: "work_items" });
}

function pillarOfMap(rows: Row[], pillarIds: Set<number>): Map<number, number> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<number, number>();
  for (const r of rows) {
    let cur: Row | undefined = r; const seen = new Set<number>();
    while (cur && !seen.has(cur.id)) {
      if (pillarIds.has(cur.id)) { if (cur.id !== r.id) out.set(r.id, cur.id); break; }
      seen.add(cur.id);
      cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined;
    }
  }
  return out;
}

async function makePlan(sb: SupabaseClient): Promise<Plan> {
  const rows = await readRows(sb);
  const pillars = rows.filter((r) => r.title.startsWith("【絶対・柱") && r.stage !== "dropped");
  const pillarIds = new Set(pillars.map((p) => p.id));
  const inPillar = pillarOfMap(rows, pillarIds);
  const attached = rows.filter((r) => inPillar.has(r.id));
  const floating = rows.filter((r) => r.parent_id == null && !pillarIds.has(r.id) && OPEN(r.stage));
  // 親はあるが柱につながらない開いた行（親の木が柱に届かない）＝これも柱の列から見えない。数だけ出す（親から外すかは次の段で決める）
  const orphanOpen = rows.filter((r) => r.parent_id != null && !pillarIds.has(r.id) && !inPillar.has(r.id) && OPEN(r.stage)).length;
  const text = (r: Row) => `${r.title}`.replace(/\s+/g, " ").slice(0, 300) + (r.area ? ` [${r.area}]` : "");
  const refs = [...pillars.map((p) => ({ pillar: p.id, t: p.title.replace(/\s+/g, " ").slice(0, 300) })), ...attached.map((r) => ({ pillar: inPillar.get(r.id)!, t: text(r) }))];
  const all = [...refs.map((x) => x.t), ...floating.map(text)];
  const vecs: Array<number[] | null> = []; let tokens = 0;
  for (let i = 0; i < all.length; i += 200) { const e = await embedTexts(all.slice(i, i + 200)); vecs.push(...e.vectors); tokens += e.tokens; }
  const refVec = vecs.slice(0, refs.length), flVec = vecs.slice(refs.length);
  const picks = floating.map((r, i) => {
    const v = flVec[i];
    const nb: Neighbor[] = v ? refs.flatMap((ref, j) => (refVec[j] ? [{ pillar: ref.pillar, sim: cosine(v, refVec[j]!) }] : [])) : [];
    const p = pickPillarBalanced(nb); // 柱の大きさで偏らない選び方（12/26 の1回目は柱3 に 215本が寄った）
    const forced = OVERRIDE.get(r.id);
    if (forced) return { r, p: { ...p, pillar: forced }, forced: true, unsure: false };
    if (p.pillar == null && INCLUDE_UNSURE && p.top != null) return { r, p: { ...p, pillar: p.top }, forced: false, unsure: true };
    return { r, p, forced: false, unsure: false };
  });
  const keys = bundleKeys(floating);
  const assign: Plan["assign"] = []; const unsure: Plan["unsure"] = []; const bundles: Plan["bundles"] = [];
  for (const pid of pillarIds) {
    const mine = picks.filter((x) => x.p.pillar === pid);
    const byKey = new Map<string, Row[]>();
    for (const { r } of mine) { const k = keys.get(r.id); if (k) byKey.set(k, [...(byKey.get(k) ?? []), r]); }
    // 柱の中で3本以上そろった型だけ束に（作ったまま off は1本でも束＝同じ手）
    const bundled = new Set<number>();
    const units: Array<{ kind: "row"; r: Row } | { kind: "bundle"; key: string; members: Row[] }> = [];
    for (const [k, ms] of byKey) if (k === "built_off" ? ms.length >= 2 : ms.length >= 3) { units.push({ kind: "bundle", key: k, members: rankRows(ms) }); ms.forEach((m) => bundled.add(m.id)); }
    for (const { r } of mine) if (!bundled.has(r.id)) units.push({ kind: "row", r });
    // 並べ: 束は中身の件数の和と本数・行は題の件数（rankRows と同じ順）
    const score = (u: (typeof units)[number]) => (u.kind === "row" ? countOf(u.r.title) : u.members.reduce((s, m) => s + Math.max(1, countOf(m.title)), 0));
    const isReq = (u: (typeof units)[number]) => (u.kind === "row" && u.r.origin === "owner_request" ? 1 : 0);
    const first = (u: (typeof units)[number]) => (u.kind === "row" ? Date.parse(u.r.created_at) : Math.min(...u.members.map((m) => Date.parse(m.created_at))));
    units.sort((a, b) => score(b) - score(a) || isReq(b) - isReq(a) || first(a) - first(b));
    units.forEach((u, i) => {
      const order = ORDER_BASE + i;
      if (u.kind === "bundle") {
        const areas = u.members.map((m) => m.area).filter(Boolean) as string[];
        const area = areas.sort((a, b) => areas.filter((x) => x === b).length - areas.filter((x) => x === a).length)[0] ?? null;
        bundles.push({ key: u.key, pillar: pid, order, members: u.members.map((m) => m.id), area });
        for (const m of u.members) { const x = picks.find((y) => y.r.id === m.id)!; assign.push({ id: m.id, pillar: pid, order, bundle: u.key, conf: x.p.conf, topSim: x.p.topSim, count: countOf(m.title), origin: m.origin, stage: m.stage, title: m.title.slice(0, 90), unsure: x.unsure, second: x.p.second, forced: x.forced }); }
      } else {
        const x = picks.find((y) => y.r.id === u.r.id)!;
        assign.push({ id: u.r.id, pillar: pid, order, bundle: null, conf: x.p.conf, topSim: x.p.topSim, count: countOf(u.r.title), origin: u.r.origin, stage: u.r.stage, title: u.r.title.slice(0, 90), unsure: x.unsure, second: x.p.second, forced: x.forced });
      }
    });
  }
  for (const { r, p } of picks) if (p.pillar == null) unsure.push({ id: r.id, conf: p.conf, topSim: p.topSim, best: p.top ?? null, second: p.second, origin: r.origin, title: r.title.slice(0, 90) });
  return { at: new Date().toISOString(), pillars: pillars.map((p) => ({ id: p.id, title: p.title.slice(0, 60) })), assign, bundles, unsure, orphanOpen, tokens };
}

function show(plan: Plan) {
  console.log(`柱の外の開いた行: ${plan.assign.length + plan.unsure.length} 本 → 柱へ ${plan.assign.length}（束 ${plan.bundles.length}）・迷う ${plan.unsure.length}｜埋め込み ${plan.tokens} 語`);
  for (const p of plan.pillars) {
    const a = plan.assign.filter((x) => x.pillar === p.id);
    if (!a.length) { console.log(`- #${p.id} ${p.title}: 0`); continue; }
    const req = a.filter((x) => x.origin === "owner_request").length;
    const bs = plan.bundles.filter((b) => b.pillar === p.id);
    console.log(`- #${p.id} ${p.title}: ${a.length} 本（竹内さんの頼み ${req}・束 ${bs.length}: ${bs.map((b) => `${b.key}×${b.members.length}`).join("・")}）`);
    const top = [...new Map(a.map((x) => [x.bundle ? `b:${x.bundle}` : `r:${x.id}`, x])).values()].sort((x, y) => x.order - y.order).slice(0, 5);
    for (const x of top) console.log(`    ${x.order} ${x.bundle ? `束「${x.bundle}」` : `#${x.id}`}${x.count ? `（${x.count}）` : ""} ${x.bundle ? "" : x.title.slice(0, 70)}`);
  }
  console.log(`迷う（柱に入れない・統括役が見る）: ${plan.unsure.length}｜親はあるが柱につながらない開いた行: ${plan.orphanOpen}`);
  for (const u of plan.unsure.slice(0, 15)) console.log(`    #${u.id} 自信 ${u.conf}・近さ ${u.topSim} ${u.title.slice(0, 70)}`);
}

/**
 * 入口が束を作らせなかった時の中身（#2235）: 同じ頭の開いた束があればその子に、済んだ束しか無ければ柱の子に1本ずつ（柱の外に置いたままにしない）。
 * 書いた行の数を返す。ここは束の行を作らない（parent_id を付け替えるだけ）
 */
async function placeUnbundled(sb: SupabaseClient, gate: ReturnType<typeof gateCtxOf>, b: { pillar: number; order: number }, members: number[], byId: Map<number, { next_step: string | null }>, note: (pillar: number, extra?: string) => string): Promise<number> {
  const g = gate.log[gate.log.length - 1];
  const to = g?.kind === "merge" ? g.to : b.pillar;
  let n = 0;
  for (const id of members) {
    const r = byId.get(id)!;
    const { error } = await sb.from("work_items").update({ parent_id: to, ...(to === b.pillar ? { pillar_order: b.order } : {}), next_step: `${r.next_step ?? ""}${note(b.pillar, `・束は作らない（入口 #2235: ${g?.kind ?? "?"} → #${g?.to ?? "?"}）`)}` } as never).eq("id", id).is("parent_id", null);
    if (error) throw new Error(`#${id}: ${error.message}`);
    n++;
  }
  return n;
}

async function apply(sb: SupabaseClient, plan: Plan) {
  const now = await readRows(sb);
  const byId = new Map(now.map((r) => [r.id, r]));
  const still = (id: number) => { const r = byId.get(id); return !!r && r.parent_id == null && OPEN(r.stage); };
  const note = (pillar: number, extra = "") => `\n[${jst()} 統括役] 柱の外から柱 #${pillar} の子へ（scripts/pillar-intake.ts・#1837・KB e237c114）${extra}`;
  let rowsDone = 0, bundlesDone = 0, skipped = 0;
  const gate = gateCtxOf("pillar-intake");
  for (const b of plan.bundles) {
    const members = b.members.filter(still);
    if (members.length < (b.key === "built_off" ? 2 : 3)) { skipped += members.length; continue; }
    const title = b.key === "built_off"
      ? `束: 作ったまま off ${members.length} 本（柱 #${b.pillar} の分・${jst()} に柱の外から集めた）— 試験→on か、理由と置き換え先つきで dropped（#1640 の自動の段上げに乗せる）`
      : `束: 「${b.key}」${members.length} 本（柱 #${b.pillar} の分・${jst()} に柱の外から集めた）— 同じ型は1行で直す・件数の多い物から・済んだ物は理由つきで dropped`;
    // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: 束の行の根の鍵＝中身の行の鍵を合わせた物（読めない時は空のまま作る）
    // 2027-01-01 作業員W1（#2235・22時前の選択 束はア）: 題に数と時刻が入る＝頭（束: 「型」／束: 作ったまま off）と同じ柱で照らす。束を作らない時も中身は柱の外に置いたままにしない
    if (!(await gateAllowsInsert(sb, gate, { title, origin: "found_gap", head: b.key === "built_off" ? "束: 作ったまま off " : `束: 「${b.key}」`, parentId: b.pillar }))) { rowsDone += await placeUnbundled(sb, gate, b, members, byId, note); continue; }
    const { data: mk } = await sb.from("work_items").select("id, root_keys").in("id", members);
    const rootKeys = rootKeysMerge([], ((mk ?? []) as Array<{ root_keys?: string[] | null }>).flatMap((x) => x.root_keys ?? []));
    const { data, error } = await sb.from("work_items").insert({
      title, area: b.area, origin: "found_gap", stage: "todo", owner: "統括役", parent_id: b.pillar, pillar_order: b.order, ...(rootKeys.length ? { root_keys: rootKeys } : {}),
      next_step: `今: 中身 ${members.length} 本（${members.slice(0, 12).map((x) => `#${x}`).join("・")}${members.length > 12 ? " ほか" : ""}）を見て、同じ根本なら1つの直しにまとめる（KB e237c114・#1837）`,
      kb_ids: ["e237c114-ec28-45a5-811b-920e68a18bee"],
    }).select("id").single();
    if (error || !data) throw new Error(`束の行: ${error?.message}`);
    bundlesDone++;
    for (const id of members) {
      const r = byId.get(id)!;
      const { error: e2 } = await sb.from("work_items").update({ parent_id: data.id, next_step: `${r.next_step ?? ""}${note(b.pillar, `・束 #${data.id}`)}` } as never).eq("id", id).is("parent_id", null);
      if (e2) throw new Error(`#${id}: ${e2.message}`);
      rowsDone++;
    }
  }
  for (const a of plan.assign.filter((x) => !x.bundle)) {
    if (!still(a.id)) { skipped++; continue; }
    const r = byId.get(a.id)!;
    const extra = a.forced ? "・統括役が柱を決めた" : a.unsure ? `・迷い: 二番は柱 #${a.second ?? "?"}（合わなければ持ち主が動かす）` : "";
    const { error } = await sb.from("work_items").update({ parent_id: a.pillar, pillar_order: a.order, next_step: `${r.next_step ?? ""}${note(a.pillar, extra)}` } as never).eq("id", a.id).is("parent_id", null);
    if (error) throw new Error(`#${a.id}: ${error.message}`);
    rowsDone++;
  }
  console.log(`柱の子にした行 ${rowsDone}・束 ${bundlesDone}・もう柱の外でない／閉じていたので飛ばした ${skipped}${gateTail(gate)}`);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  // 2026-12-26 統括役（#1838 ⑦・KB f06c2a00）: 線の前の閉じは赤に積まず、見直しの行で1本ずつ見る（7日の窓で消えるのを待って放置しない）
  if (process.argv.includes("--closed-review")) {
    const { data, error } = await fetchAllRowsResult<PillarLedgerRow>((a, b) => sb.from("work_items").select("id,parent_id,stage,origin,title,owner,created_at,done_at,progress_at,updated_at,measured_at,measured_after,next_step").order("id").range(a, b), { label: "closed-review" });
    if (error || !data) throw new Error(`台帳を読めなかった: ${error?.message}`);
    const ids = closedBeforeLine(data, Date.now(), 7);
    const byId = new Map(data.map((r) => [r.id, r]));
    const groups = new Map<string, number[]>();
    for (const id of ids) { const r = byId.get(id)!; const k = `${r.owner ?? "?"}・${r.stage}${r.origin === "owner_request" ? "・竹内さんの頼み" : ""}`; groups.set(k, [...(groups.get(k) ?? []), id]); }
    const lines = [...groups].sort((a, b) => b[1].length - a[1].length).map(([k, xs]) => `${k} ${xs.length}本: ${xs.map((x) => `#${x}`).join("・")}`);
    const req = ids.filter((id) => byId.get(id)!.origin === "owner_request").length;
    console.log(`済みの線の前（${new Date(DONE_LINE_SINCE + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ")} JST より前・7日）に根拠なしで閉じた行 ${ids.length}本（竹内さんの頼み ${req}本）`);
    for (const l of lines) console.log(`- ${l}`);
    if (process.argv.includes("--write") && ids.length) {
      const head = "済みの線の前の根拠なしの閉じの見直し";
      const { data: open } = await sb.from("work_items").select("id").like("title", `${head}%`).not("stage", "in", "(on,done,dropped)").range(0, 0);
      if (open?.length) { console.log(`開いた見直しの行 #${(open[0] as { id: number }).id} があるので作らない`); return; }
      const reviewTitle = `${head}（${ids.length}本・うち竹内さんの頼み ${req}本・#1838 の子）: 1本ずつ ①本番の数を付ける ②今夜・明日の数なら「数待ち: 何を（MM/DD に見る）」③続きが柱の行にあるなら「続き #N」を書いて dropped（理由つき）④竹内さんの頼みは数を付けてから竹内さんに見せる`;
      const gate = gateCtxOf("pillar-intake");
      if (!(await gateAllowsInsert(sb, gate, { title: reviewTitle, origin: "found_gap" }))) { console.log(`見直しの行は作らない${gateTail(gate)}`); return; }
      const { data: ins, error: ie } = await sb.from("work_items").insert({
        title: reviewTitle,
        origin: "found_gap", stage: "todo", owner: "統括役", area: "改善の流れ", parent_id: 1838, // #1886 ②
        next_step: `今: 持ち主ごとの中身（${jst()} の数え・scripts/pillar-intake.ts --closed-review）\n${lines.join("\n")}`.slice(0, 4000),
        kb_ids: ["f06c2a00-ffbc-451f-8edf-1437b77b8f92"],
      }).select("id").single();
      if (ie || !ins) throw new Error(`見直しの行: ${ie?.message}`);
      console.log(`見直しの行を作った: #${(ins as { id: number }).id}（#1838 の子）`);
    }
    return;
  }
  // 2026-12-26 統括役（#1837 ④）: --rank は朝の並べ直しと同じ関数（--dry で書かない・前に出す候補を全部出す）
  // 2026-12-26 統括役（#1881 ③）: --rules は朝の「作業の前に読む決まり」と同じ関数（柱の今と次2本・7日のうちに付けた行は引かない・--dry で書かない）
  if (process.argv.includes("--rules")) { const { markPillarHeads, rulesLine } = await import("./lib/pillar-rules-run"); console.log(rulesLine(await markPillarHeads(sb, { dry: process.argv.includes("--dry") }))); return; }
  if (process.argv.includes("--rank")) { const { rankPillars, rankLine } = await import("./lib/pillar-rank-run"); const r = await rankPillars(sb, { dry: process.argv.includes("--dry") }); console.log(rankLine(r)); for (const c of r.candidates) console.log(`    #${c.id} 柱 #${c.pillar} 点 ${c.score}${c.decision ? "・決め" : ""}${"over" in c && c.over ? `・手の帯の #${c.over} より重い` : ""}: ${c.title}`); return; }
  // 2026-12-26 統括役（#1837 ①）: --auto は3時間ごとの自動の入口と同じ関数（--dry で書かない）
  if (process.argv.includes("--auto")) { const { intakeFloating } = await import("./lib/pillar-intake-run"); const { intakeLine } = await import("./lib/pillar-intake"); console.log(intakeLine(await intakeFloating(sb, { dry: process.argv.includes("--dry") }))); return; }
  const applyPath = arg("apply");
  if (applyPath) { await apply(sb, JSON.parse(readFileSync(applyPath, "utf8")) as Plan); return; }
  const plan = await makePlan(sb);
  show(plan);
  const out = arg("out");
  if (out) { writeFileSync(out, JSON.stringify(plan, null, 2)); console.log(`計画: ${out}`); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
