// scripts/owner-pointers.ts — 竹内さんの指摘の帳面（owner_pointers）を見る・過去分を埋める（LLM なし・作業員N・2026-11-21・台帳 #472）
//   使い方（鍵のある .env で）:
//     --list [--state=fixing]                 型ごと・状態ごとの数と上位
//     --backfill [--since=2026-11-10T15:00Z] [--dry]   台帳の owner_request の行から埋める（(source, source_ref) で重ならない・何度流しても同じ）
//     --sweep [--since=2026-12-12] [--only=kb|work_items] [--need-quote] [--dry] [--check] [--top=60]   帳面の掃き（竹内さんの決定の設計知見・SQL で直に足した owner_request も拾う・重ねない・2026-12-23）
//                                             --need-quote: 状況に竹内さんの言葉がある決定だけ（題だけの決定は入れない・統括役の決め 12/23）
//     --example=<帳面の id> --turns=23303,24140   例の番（見張りの番の id）を check_detail.example_turns に足す（本当にある番だけ・重ねない）
//     --fill-examples [--dry]                   閉じていない行の言葉・設計知見の状況と本文・台帳の題と次の一手から #5〜6桁の番を拾って足す
//   お客様の文・名前は入れない（引用は竹内さんの言葉だけ）。
import { createClient } from "@supabase/supabase-js";
import { pointerFromWorkItem, pointerKindsOf, pointerAreasOf, POINTER_KIND_JA, type PointerKind, type WorkItemLite } from "../app/lib/owner-pointers";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

async function backfill() {
  const since = arg("since", "2026-11-10T15:00:00Z");
  const { data, error } = await sb().from("work_items").select("id,title,requested_quote,requested_at,created_at,stage,kb_ids,switch_name,origin").eq("origin", "owner_request").limit(3000);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Array<WorkItemLite & { origin: string }>).filter((w) => (w.requested_at ?? w.created_at) >= since).map(pointerFromWorkItem);
  const by: Record<string, number> = {};
  for (const r of rows) by[r.kinds[0]] = (by[r.kinds[0]] ?? 0) + 1;
  console.log(`埋める ${rows.length}行（${since} 以降の owner_request）・主の型 ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${POINTER_KIND_JA[k as PointerKind]} ${n}`).join("・")}`);
  if (flag("dry")) return;
  // 一意の索引は部分索引（source_ref が null でない行だけ）なので PostgREST の onConflict に使えない＝先に入っている source_ref を読んで外す
  // 2026-12-25 作業員W2（KB 4dfe36db と同じ型）: 帳面の読みは id の並びで全部（.limit(5000) は 1,000行で静かに切れる＝切れると入っている行をもう一度足す）
  const pdb = sb();
  const { data: have } = await fetchAllRowsResult((a, b) => pdb.from("owner_pointers").select("id,source_ref").eq("source", "work_item").order("id").range(a, b), { label: "owner_pointers work_item" });
  const seen = new Set(((have ?? []) as Array<{ source_ref: string }>).map((r) => r.source_ref));
  const fresh = rows.filter((r) => !seen.has(r.source_ref));
  for (let i = 0; i < fresh.length; i += 50) {
    const { error: e2 } = await sb().from("owner_pointers").insert(fresh.slice(i, i + 50));
    if (e2) throw new Error(e2.message);
  }
  console.log(`新しく ${fresh.length}行・もう入っていた ${rows.length - fresh.length}行`);
  const { count } = await sb().from("owner_pointers").select("id", { count: "exact", head: true });
  console.log(`入れた（表の行 ${count}）`);
}

async function list() {
  // 2026-12-25 作業員W2: 全部読む（.limit(2000) は 1,000行で切れ、「指摘 N行」の数と型ごとの数が 1,000 で止まる）
  const ldb = sb(), stateArg = arg("state");
  const { data, error } = await fetchAllRowsResult((a, b) => {
    let q = ldb.from("owner_pointers").select("id,said_at,quote,kinds,areas,state,work_item_ids");
    if (stateArg) q = q.eq("state", stateArg);
    return q.order("said_at", { ascending: false }).order("id").range(a, b);
  }, { label: "owner_pointers list" });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const by: Record<string, number> = {}, st: Record<string, number> = {};
  for (const r of rows) { by[r.kinds?.[0] ?? "other"] = (by[r.kinds?.[0] ?? "other"] ?? 0) + 1; st[r.state] = (st[r.state] ?? 0) + 1; }
  console.log(`指摘 ${rows.length}行｜状態 ${JSON.stringify(st)}｜主の型 ${JSON.stringify(by)}`);
  for (const r of rows.slice(0, Number(arg("top", "20")) || 20)) console.log(`- P${r.id} [${r.state}] ${String(r.said_at).slice(5, 10)} ${(r.kinds ?? []).join(",")}｜${String(r.quote).slice(0, 60)}｜台帳 ${(r.work_item_ids ?? []).map((x: number) => "#" + x).join(" ")}`);
}

/** 型と分野の決まりが変わった時に、台帳から来た行の kinds・areas だけを分け直す（状態・つなぎは触らない） */
async function reclassify() {
  const rdb = sb();
  const { data: ps, error } = await fetchAllRowsResult((a, b) => rdb.from("owner_pointers").select("id,source_ref,kinds,areas").eq("source", "work_item").order("id").range(a, b), { label: "owner_pointers reclassify" });
  if (error) throw new Error(error.message);
  const ids = ((ps ?? []) as Array<{ source_ref: string }>).map((p) => Number(p.source_ref)).filter(Boolean);
  const { data: ws } = await sb().from("work_items").select("id,title,requested_quote,requested_at,created_at,stage,kb_ids,switch_name").in("id", ids).limit(5000);
  const byId = new Map(((ws ?? []) as WorkItemLite[]).map((w) => [String(w.id), w]));
  let changed = 0;
  for (const p of (ps ?? []) as Array<{ id: number; source_ref: string; kinds: string[]; areas: string[] }>) {
    const w = byId.get(p.source_ref); if (!w) continue;
    const r = pointerFromWorkItem(w);
    if (JSON.stringify(r.kinds) === JSON.stringify(p.kinds) && JSON.stringify(r.areas) === JSON.stringify(p.areas)) continue;
    if (!flag("dry")) await sb().from("owner_pointers").update({ kinds: r.kinds, areas: r.areas, updated_at: new Date().toISOString() }).eq("id", p.id);
    changed++;
  }
  console.log(`分け直した ${changed}行${flag("dry") ? "（--dry・書いていない）" : ""}`);
}

/**
 * 設計知見から埋める（source=meeting・source_ref=KB の id）。2026-11-21 統括役: 拡張・統括Pro の竹内さんの決定も owner_pointers に入れる（作業員G の頼み）。
 *   対象: 現行の行で、札「竹内さんの決定」か題に「竹内さん」「【決定】」「【絶対・最優先】」がある物（--since 以降・土台の取り込み＝札「竹内さんの土台」は除く）。
 *   言葉は本文・状況の「竹内（さん）「…」」の引用を優先し、無ければ題。台帳の行（work_items.kb_ids）で既に指摘になっている決定は重ねない。
 */
async function fromKb() {
  const since = arg("since", "2026-11-10T15:00:00Z");
  const { data, error } = await sb().from("system_design_thinking").select("id,title,insight,context,tags,created_at").eq("is_current", true).gte("created_at", since).limit(3000);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Array<{ id: string; title: string; insight: string | null; context: string | null; tags: string[] | null; created_at: string }>)
    .filter((r) => !(r.tags ?? []).includes("竹内さんの土台") && ((r.tags ?? []).includes("竹内さんの決定") || /竹内さん|【決定】|【絶対・最優先】|【大切な考え方】/.test(r.title)));
  const { data: wi } = await sb().from("work_items").select("kb_ids").not("kb_ids", "eq", "{}").limit(5000);
  const inLedger = new Set(((wi ?? []) as Array<{ kb_ids: string[] }>).flatMap((w) => (w.kb_ids ?? []).map((x) => String(x).slice(0, 8))));
  const mdb = sb();
  const { data: have } = await fetchAllRowsResult((a, b) => mdb.from("owner_pointers").select("id,source_ref").eq("source", "meeting").order("id").range(a, b), { label: "owner_pointers meeting" });
  const seen = new Set(((have ?? []) as Array<{ source_ref: string }>).map((r) => r.source_ref));
  const quoteOf = (r: { title: string; insight: string | null; context: string | null }) => {
    const m = `${r.context ?? ""} ${r.insight ?? ""}`.match(/竹内(?:さん)?[^「」]{0,16}「([^」]{4,200})」/);
    return (m ? m[1] : r.title).slice(0, 300);
  };
  const fresh = rows.filter((r) => !seen.has(r.id) && !inLedger.has(r.id.slice(0, 8))).map((r) => {
    const text = `${r.title} ${(r.insight ?? "").slice(0, 300)} ${(r.tags ?? []).join(" ")}`;
    const kinds = pointerKindsOf(text);
    const areas = pointerAreasOf(`${text} ${(r.tags ?? []).includes("Chrome拡張") ? "拡張" : ""}`);
    return { said_at: r.created_at, quote: quoteOf(r), kinds, areas, state: "received", kb_ids: [r.id.slice(0, 8)], source: "meeting", source_ref: r.id };
  });
  const by: Record<string, number> = {};
  for (const r of fresh) for (const a of r.areas) by[a] = (by[a] ?? 0) + 1;
  console.log(`設計知見から ${fresh.length}行（決定 ${rows.length}・台帳で指摘済み ${rows.filter((r) => inLedger.has(r.id.slice(0, 8))).length}・入っていた ${rows.filter((r) => seen.has(r.id)).length}）・分野 ${JSON.stringify(by)}`);
  if (flag("dry")) return;
  for (let i = 0; i < fresh.length; i += 50) { const { error: e2 } = await sb().from("owner_pointers").insert(fresh.slice(i, i + 50)); if (e2) throw new Error(e2.message); }
  console.log("入れた");
}

/**
 * 2026-12-23 作業員W1（竹内さんの決め 6b99087e・統括役の頼み）: 帳面の掃き。since 以降の竹内さんの決定（設計知見・isOwnerDecisionKb）と台帳の owner_request で、
 *   帳面に無い物を足す（設計知見は source=kb・言葉は状況の竹内さんの言葉だけ）・同じ決定の kb の行があれば台帳はつなぐ（重ねない）。
 *   台帳を SQL で直に足した行（work_item_events の無い owner_request）もここで拾う。--dry は数と題だけ。LLM なし・軽い読み
 *   --check を付けると、足した行ごとに型の点検（owner-feedback-check --from --days=1 --write）を流す（1行 30〜60秒・数が多い時は付けない）
 */
async function sweep() {
  const { sweepPointers } = await import("../app/lib/owner-pointers-server");
  const sinceIso = arg("since") ? new Date(arg("since").length <= 10 ? `${arg("since")}T00:00:00+09:00` : arg("since")).toISOString() : new Date(Date.now() - 14 * 86_400_000).toISOString();
  const only = arg("only") === "kb" || arg("only") === "work_items" ? (arg("only") as "kb" | "work_items") : undefined;
  const r = await sweepPointers(sb(), { sinceIso, dry: flag("dry"), only, requireQuote: flag("need-quote") });
  console.log(`帳面の掃き（${sinceIso.slice(0, 16)} 以降${only ? `・${only} だけ` : ""}${flag("need-quote") ? "・竹内さんの言葉がある決定だけ" : ""}${flag("dry") ? "・--dry 書いていない" : ""}）: 設計知見の決定を足す ${r.kbAdd}（うち言葉が題だけ ${r.titleQuotes}）・台帳を足す ${r.wiAdd}・台帳をつなぐ ${r.wiLink}`);
  for (const k of r.plan.kbAdd.slice(0, Math.max(0, Number(arg("top", "60")) || 0))) console.log(`  + KB ${k.id.slice(0, 8)} ${String(k.created_at).slice(5, 10)} ${k.title.slice(0, 70)}`);
  for (const w of r.plan.wiAdd) console.log(`  + 台帳 #${w.id} ${String(w.created_at).slice(5, 10)} ${w.title.slice(0, 70)}`);
  for (const l of r.plan.wiLink) console.log(`  ＝ 台帳 #${l.workItemId} → ${l.pointer.id > 0 ? `P${l.pointer.id}` : `この回で足す KB ${String(l.pointer.source_ref).slice(0, 8)}`}`);
  if (flag("dry")) return;
  console.log(`書いた: 足した ${r.added.length}行・つないだ ${r.linked.length}行${r.errors.length ? `・入らなかった ${r.errors.length}（${r.errors.slice(0, 5).join("／")}）` : ""}`);
  if (flag("check") && r.added.length) {
    const { runTsx } = await import("./lib/self-improve-growth");
    for (const id of r.added) {
      try { console.log(runTsx(["scripts/owner-feedback-check.ts", `--from=${id}`, "--days=1", "--write"], 240_000).split("\n").slice(0, 4).map((l) => `    P${id} ${l}`).join("\n")); }
      catch (e) { console.log(`    P${id} 点検を流せなかった: ${e instanceof Error ? e.message.slice(0, 100) : e}`); }
    }
  }
}

/** 2026-12-23 作業員W1（統括役の決め 5）: 例の番を1行に足す */
async function example() {
  const { attachExampleTurns } = await import("../app/lib/owner-pointers-server");
  const pid = Number(arg("example"));
  const turns = arg("turns").split(",").map((x) => Number(x.trim().replace(/^#/, ""))).filter((n) => Number.isInteger(n) && n > 0);
  if (!pid || !turns.length) { console.log("使い方: --example=<帳面の id> --turns=23303,24140"); return; }
  const got = await attachExampleTurns(sb(), pid, turns, arg("actor", "owner-pointers --example"));
  console.log(got.length ? `P${pid} に例の番 ${got.map((n) => `#${n}`).join(",")} を足した` : `P${pid}: 足す番なし（無い番・もう入っている番は足さない）`);
}

/** 2026-12-23 作業員W1: 閉じていない行の文から例の番を拾って足す（言葉・設計知見の状況と本文・台帳の題と竹内さんの言葉と次の一手） */
async function fillExamples() {
  const { exampleTurnRefsOf } = await import("../app/lib/owner-pointers");
  const { attachExampleTurns } = await import("../app/lib/owner-pointers-server");
  const db = sb();
  const { data: ps, error } = await fetchAllRowsResult((a, b) => db.from("owner_pointers").select("id,quote,source,source_ref,work_item_ids").neq("state", "closed").order("id").range(a, b), { label: "owner_pointers fill-examples" });
  if (error) throw new Error(error.message);
  const rows = (ps ?? []) as Array<{ id: number; quote: string; source: string | null; source_ref: string | null; work_item_ids: number[] | null }>;
  // 設計知見は自分の決定（source=kb・meeting の source_ref＝KB の id）だけ読む（検索で足した kb_ids は別の決定なので見ない）
  const isUuid = (x: string | null) => !!x && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  const kbIds = [...new Set(rows.filter((r) => (r.source === "kb" || r.source === "meeting") && isUuid(r.source_ref)).map((r) => String(r.source_ref)))];
  const wis = [...new Set(rows.flatMap((r) => r.work_item_ids ?? []))];
  const kbText = new Map<string, string>();
  for (let i = 0; i < kbIds.length; i += 150) {
    const { data } = await db.from("system_design_thinking").select("id,context,insight").in("id", kbIds.slice(i, i + 150));
    for (const k of (data ?? []) as Array<{ id: string; context: string | null; insight: string | null }>) kbText.set(k.id, `${k.context ?? ""} ${k.insight ?? ""}`);
  }
  const wiText = new Map<number, string>();
  for (let i = 0; i < wis.length; i += 300) {
    const { data } = await db.from("work_items").select("id,title,requested_quote,next_step").in("id", wis.slice(i, i + 300));
    for (const w of (data ?? []) as Array<{ id: number; title: string; requested_quote: string | null; next_step: string | null }>) wiText.set(w.id, `${w.title} ${w.requested_quote ?? ""} ${w.next_step ?? ""}`);
  }
  let hit = 0, added = 0;
  for (const r of rows) {
    const text = [r.quote, kbText.get(String(r.source_ref)) ?? "", ...(r.work_item_ids ?? []).map((w) => wiText.get(w) ?? "")].join(" ");
    const turns = exampleTurnRefsOf(text);
    if (!turns.length) continue;
    hit++;
    if (flag("dry")) { console.log(`  P${r.id}: ${turns.map((n) => `#${n}`).join(",")}`); continue; }
    const got = await attachExampleTurns(db, r.id, turns, "owner-pointers --fill-examples");
    added += got.length;
    if (got.length) console.log(`  P${r.id}: 例の番 ${got.map((n) => `#${n}`).join(",")}`);
  }
  console.log(`例の番を拾う（閉じていない ${rows.length}行）: 文に番がある行 ${hit}${flag("dry") ? "（--dry 書いていない）" : `・足した番 ${added}`}`);
}

(async () => {
  if (flag("sweep")) await sweep();
  else if (arg("example")) await example();
  else if (flag("fill-examples")) await fillExamples();
  else if (flag("from-kb")) await fromKb();
  else if (flag("reclassify")) await reclassify();
  else if (flag("backfill")) await backfill();
  else if (flag("list")) await list();
  else console.log("使い方: --list [--state=] ／ --backfill [--since=] [--dry] ／ --sweep [--since=2026-12-12] [--only=kb|work_items] [--need-quote] [--dry] [--check] [--top=60] ／ --example=<id> --turns= ／ --fill-examples [--dry]");
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
