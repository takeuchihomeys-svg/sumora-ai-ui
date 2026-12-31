// scripts/check-ext-speed-same.ts — 拡張を開く時の重さの3つのスイッチが off と on で同じ答えを返すかの照合（読むだけ・書かない・LLM なし・費用0）
//
// 2026-12-23 作業員W2（台帳 #1481・竹内さん「質が悪くなったりしたら一番あかん」・統括役の頼み ②）:
//   a. 一覧: GET /api/property-customers?view=list&limit=50&offset=N を LIST_PAGE_PARALLEL off と on で呼び、全部のページの JSON を丸ごと比べる。
//      会話が2本以上あるお客様（別の LINE 口に会話がある人）の行は数を別に出す（route の convMap は後の行が勝つ＝会話の並びで選ぶ会話が変わりうる・統括役 12/23）。
//   b. ?id=: CUSTOMER_ID_CONV_NARROW off と on で、最近動いたお客様（＋会話が2本以上のお客様）の GET ?id= を丸ごと比べる。
//   c. 判定: property_brain_judgments の最近の batch_key ごとに summary_text・property_url から items を作り、POST /api/property-brain/judge を dry_run:true で
//      JUDGE_PARALLEL_LOAD off と on の両方で呼び、各物件の verdict・score・reason_codes・rank を比べる（on の前に60秒の控えを空ける）。
//   違った時は off をもう1回呼び、2回目の off と on が同じなら「その間にデータが動いた」として数える（本当の違いと分ける）。
// 書かない仕組み（この台本の中だけ）:
//   ・fetch の包み: Supabase への GET・HEAD 以外は送らず空で返す（読みの rpc の名前だけ通す）・Supabase 以外の外（LLM・LINE 等）へは送らずに止める。止めた数を出す
//   ・CUSTOMER_TIERS_ON_READ=off（?id= と判定の道で地図を書く1か所）・判定は dry_run（記録の insert も画像の読み取りもしない）
//   ・段は本番の表（rollout_overrides）で読む（prod-stages）。比べるスイッチと上の書く道の名前だけ env で決める（EXAM_STAGE_TABLE_DROP も付ける）
// 重い読み（全員の並び・全会話）を含むので 22:00〜翌9:00（JST）だけ動く。
// 実行: npx tsx --env-file=.env.local scripts/check-ext-speed-same.ts [--only=list,id,judge] [--ids=20] [--multi=5] [--days=3] [--max-batches=30] [--json=<出力の置き場>]
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ONLY = new Set((arg("only", "list,id,judge")).split(",").map((s) => s.trim()).filter(Boolean));
const N_IDS = Math.max(1, Number(arg("ids", "20")) || 20);
const N_MULTI = Math.max(0, Number(arg("multi", "5")) || 0);
const DAYS = Math.max(1, Number(arg("days", "3")) || 3);
const MAX_BATCHES = Math.max(1, Number(arg("max-batches", "30")) || 30);
const JSON_OUT = arg("json");

// ── 時間の関所（昼は重い読みをしない） ──
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
if (jstHour >= 9 && jstHour < 22) {
  console.error(`[check-ext-speed-same] 今は JST ${jstHour}時。全員の並び・全会話を読むので 22:00〜翌9:00 だけ動く（止めた）`);
  process.exit(2);
}

// ── 書かない・外へ出さない fetch の包み（app の部品を読み込む前に置く） ──
const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPA_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!SUPA_URL || !SUPA_KEY) { console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）"); process.exit(1); }
const SUPA_HOST = new URL(SUPA_URL).host;
const READ_RPC = /^(match_|search_|get_|count_|list_|find_|nearest_|select_|lookup_)/;
const guard = { blockedWrites: new Map<string, number>(), blockedOut: new Map<string, number>(), rpcRead: new Map<string, number>() };
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const rawFetch = globalThis.fetch;
globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  const method = String(init?.method ?? (typeof input === "object" && "method" in (input as Request) ? (input as Request).method : "GET")).toUpperCase();
  let u: URL | null = null;
  try { u = new URL(url); } catch { u = null; }
  if (!u || u.host !== SUPA_HOST) {
    bump(guard.blockedOut, u ? u.host : "?");
    throw new Error(`[check-ext-speed-same] Supabase 以外へは送らない（${u ? u.host : "?"}）`);
  }
  if (method !== "GET" && method !== "HEAD") {
    const rpc = u.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1] ?? null;
    if (rpc && READ_RPC.test(rpc)) { bump(guard.rpcRead, rpc); return rawFetch(input, init); }
    bump(guard.blockedWrites, `${method} ${u.pathname.replace(/^\/rest\/v1\//, "")}`);
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  }
  return rawFetch(input, init);
}) as typeof fetch;

// ── 比べるスイッチと書く道は env で決める（表の行は外す） ──
const ENV_NAMES = ["LIST_PAGE_PARALLEL", "CUSTOMER_ID_CONV_NARROW", "JUDGE_PARALLEL_LOAD", "CUSTOMER_TIERS_ON_READ"];
process.env.EXAM_STAGE_TABLE_DROP = [...new Set([...(process.env.EXAM_STAGE_TABLE_DROP ?? "").split(/[,\s]+/).filter(Boolean), ...ENV_NAMES])].join(",");
process.env.CUSTOMER_TIERS_ON_READ = "off";
for (const n of ENV_NAMES.slice(0, 3)) process.env[n] = "off";

// ── route のログ（list-page・judge）を拾い、画面には出さない ──
type ListLog = { ms: number; rounds: number; parallel: boolean; rows: number; reread: number };
let lastListLog: ListLog | null = null;
const rawLog = console.log.bind(console);
console.log = (...a: unknown[]) => {
  if (typeof a[0] === "string" && a[0].startsWith("{\"tag\":")) {
    try {
      const j = JSON.parse(a[0]) as { tag?: string } & Partial<ListLog>;
      if (j.tag === "property-customers:list-page") lastListLog = { ms: Number(j.ms), rounds: Number(j.rounds), parallel: !!j.parallel, rows: Number(j.rows), reread: Number(j.reread) };
      if (j.tag?.startsWith("property-customers:") || j.tag?.startsWith("property-brain:")) return;
    } catch { /* そのまま出す */ }
  }
  rawLog(...a);
};

// ── 比べる道具 ──
const id8 = (v: unknown) => String(v ?? "").slice(0, 8);
/** 値を伏せて短く（お客様の文・名前は出さない。id・時刻・状態・数だけ） */
function safeVal(v: unknown, key: string): string {
  if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "string") {
    if (/(^id$|_id$)/.test(key)) return id8(v);
    if (/(_at$|^account$|^status$|^verdict$|^order$|^site$|_kind$)/.test(key)) return v.slice(0, 40);
    return `（文字 ${v.length}字）`;
  }
  return Array.isArray(v) ? `（配列 ${v.length}）` : "（物）";
}
/** 最初の違いの場所（鍵の並びは見ない・値だけ）。同じなら null */
export function firstDiff(a: unknown, b: unknown, path = "$"): { path: string; a: string; b: string } | null {
  if (Object.is(a, b)) return null;
  const key = path.replace(/\[\d+\]$/, "").split(".").pop() ?? "";
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return { path, a: safeVal(a, key), b: safeVal(b, key) };
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    for (let i = 0; i < Math.max(a.length, bb.length); i++) { const d = firstDiff(a[i], bb[i], `${path}[${i}]`); if (d) return d; }
    return null;
  }
  const ao = a as Record<string, unknown>, bo = b as Record<string, unknown>;
  for (const k of [...new Set([...Object.keys(ao), ...Object.keys(bo)])]) {
    if (!(k in bo) || !(k in ao)) return { path: `${path}.${k}`, a: k in ao ? safeVal(ao[k], k) : "（無い）", b: k in bo ? safeVal(bo[k], k) : "（無い）" };
    const d = firstDiff(ao[k], bo[k], `${path}.${k}`); if (d) return d;
  }
  return null;
}
const median = (xs: number[]) => { const s = xs.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
type Verdict = "same" | "moved" | "diff" | "error";
type One = { key: string; verdict: Verdict; diff?: { path: string; a: string; b: string; row?: string } | null; note?: string };

/** off → on → （違えば）off。2回目の off と on が同じなら moved（その間にデータが動いた） */
async function compareThree<T>(key: string, call: (on: boolean) => Promise<T>, same: (x: T, y: T) => boolean, diffOf: (x: T, y: T) => One["diff"]): Promise<One> {
  try {
    const off1 = await call(false);
    const on = await call(true);
    if (same(off1, on)) return { key, verdict: "same" };
    const off2 = await call(false);
    if (same(off2, on)) return { key, verdict: "moved", note: "1回目の off と on の間にデータが動いた（2回目の off と on は同じ）" };
    if (!same(off1, off2)) return { key, verdict: "moved", diff: diffOf(off2, on), note: "off 同士も違う＝読んでいる間に動き続けている（on との違いは参考）" };
    return { key, verdict: "diff", diff: diffOf(off2, on) };
  } catch (e) { return { key, verdict: "error", note: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) }; }
}
const tally = (xs: One[]) => ({ n: xs.length, same: xs.filter((x) => x.verdict === "same").length, moved: xs.filter((x) => x.verdict === "moved").length, diff: xs.filter((x) => x.verdict === "diff").length, error: xs.filter((x) => x.verdict === "error").length });

async function main() {
  const t0 = Date.now();
  // 段は本番の表で読む（入れ物の外の読みも・env で入れた名前は env が勝つ）
  const { useProdStages, stopProdStagesRefresh } = await import("./lib/prod-stages");
  const st = await useProdStages({ label: "check-ext-speed-same", requireTable: false });
  const sb = createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: false } });
  // 会話が2本以上あるお客様（property_customer_id ごとの本数・id だけ）
  // PostgREST は1回に最大1000行（max-rows）なので id の順に区切って全部読む
  const convCount = new Map<string, number>();
  for (let from = 0, guardN = 0; guardN < 100; guardN++, from += 1000) {
    const { data: convIds, error } = await sb.from("conversations").select("id, property_customer_id").not("property_customer_id", "is", null).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(`conversations の読み: ${error.message}`);
    const rs = (convIds ?? []) as Array<{ property_customer_id: string }>;
    for (const r of rs) convCount.set(r.property_customer_id, (convCount.get(r.property_customer_id) ?? 0) + 1);
    if (rs.length < 1000) break;
  }
  const multi = new Set([...convCount].filter(([, c]) => c >= 2).map(([k]) => k));
  // 前提の点検: 一覧の並べる読み（listPage の index・convIndex）は区切らずに読む＝max-rows 1000 を越えると静かに切れる（read-all-rows.ts）
  const { count: pcCount } = await sb.from("property_customers").select("id", { count: "exact", head: true }).or("status.is.null,status.neq.merged");
  const convTotal = [...convCount.values()].reduce((x, y) => x + y, 0);
  const premise = { customers_not_merged: pcCount ?? null, conv_with_customer: convTotal, max_rows: 1000,
    index_cut: (pcCount ?? 0) > 1000, conv_index_cut: convTotal > 1000 };
  const out: Record<string, unknown> = { at: new Date().toISOString(), table_rows: st.rows.length, conv_with_customer: convTotal, multi_conv_customers: multi.size, premise };

  // ── a. 一覧 ──
  if (ONLY.has("list")) {
    const { GET } = await import("../app/api/property-customers/route");
    type Page = { status: number; text: string; json: { rows?: Array<Record<string, unknown>>; has_more?: boolean; next_offset?: number | null; total?: number } | null; log: ListLog | null };
    const call = async (offset: number, on: boolean): Promise<Page> => {
      process.env.LIST_PAGE_PARALLEL = on ? "on" : "off";
      lastListLog = null;
      const res = await GET(new NextRequest(`http://localhost/api/property-customers?view=list&limit=50&offset=${offset}`));
      const text = await res.text();
      let json: Page["json"] = null; try { json = JSON.parse(text); } catch { json = null; }
      return { status: res.status, text, json, log: lastListLog };
    };
    const results: One[] = [];
    const ms = { off: [] as number[], on: [] as number[] }, rounds = { off: [] as number[], on: [] as number[] };
    let multiRows = 0, multiRowsSame = 0, offset: number | null = 0, pages = 0, rereads = 0, wrongMode = 0;
    while (offset !== null && pages < 40) {
      const off0 = offset;
      let lastOff: Page | null = null;
      const r = await compareThree(`offset=${off0}`, async (on) => {
        const p = await call(off0, on);
        if (p.log) { (on ? ms.on : ms.off).push(p.log.ms); (on ? rounds.on : rounds.off).push(p.log.rounds); if (p.log.parallel !== on) wrongMode++; if (on && p.log.reread) rereads++; }
        if (!on) lastOff = p;
        return p;
      }, (x, y) => x.status === y.status && x.text === y.text, (x, y) => {
        const d = firstDiff(x.json ?? x.text, y.json ?? y.text);
        if (!d) return { path: "（値は同じ・鍵の並びか字の並びだけ違う）", a: String(x.text.length), b: String(y.text.length) };
        const i = d.path.match(/^\$\.rows\[(\d+)\]/)?.[1];
        return { ...d, row: i != null ? id8(x.json?.rows?.[Number(i)]?.id) : undefined };
      });
      results.push(r);
      const p = lastOff as Page | null;
      for (const row of p?.json?.rows ?? []) {
        const m = multi.has(String(row.id)) || (!!row.parent_customer_id && multi.has(String(row.parent_customer_id)));
        if (m) { multiRows++; if (r.verdict === "same") multiRowsSame++; }
      }
      pages++;
      offset = p?.json?.has_more ? (p.json.next_offset ?? null) : null;
      if (!p || p.status !== 200) break;
    }
    out.list = { ...tally(results), pages, multi_conv_rows: multiRows, multi_conv_rows_in_same_pages: multiRowsSame, on_reread_pages: rereads, wrong_mode: wrongMode,
      ms_median: { off: median(ms.off), on: median(ms.on) }, rounds_median: { off: median(rounds.off), on: median(rounds.on) }, not_same: results.filter((x) => x.verdict !== "same") };
  }

  // ── b. ?id= ──
  if (ONLY.has("id")) {
    const { GET } = await import("../app/api/property-customers/route");
    const { data: recent } = await sb.from("property_customers").select("id").or("status.is.null,status.neq.merged").order("updated_at", { ascending: false }).limit(N_IDS);
    const ids = ((recent ?? []) as Array<{ id: string }>).map((r) => r.id);
    if (N_MULTI) {
      const { data: mrec } = await sb.from("property_customers").select("id").in("id", [...multi].slice(0, 200)).order("updated_at", { ascending: false }).limit(N_MULTI + ids.length);
      for (const r of (mrec ?? []) as Array<{ id: string }>) { if (ids.filter((x) => multi.has(x)).length >= N_MULTI) break; if (!ids.includes(r.id)) ids.push(r.id); }
    }
    type R = { status: number; text: string; json: unknown };
    const results: One[] = [];
    for (const id of ids) {
      results.push(await compareThree(id8(id), async (on) => {
        process.env.CUSTOMER_ID_CONV_NARROW = on ? "on" : "off";
        const res = await GET(new NextRequest(`http://localhost/api/property-customers?id=${encodeURIComponent(id)}`));
        const text = await res.text();
        let json: unknown = null; try { json = JSON.parse(text); } catch { json = null; }
        return { status: res.status, text, json } as R;
      }, (x, y) => x.status === y.status && x.text === y.text, (x, y) => firstDiff(x.json ?? x.text, y.json ?? y.text) ?? { path: "（値は同じ・鍵の並びだけ違う）", a: String(x.text.length), b: String(y.text.length) }));
    }
    out.id = { ...tally(results), multi_conv: ids.filter((x) => multi.has(x)).length, not_same: results.filter((x) => x.verdict !== "same") };
  }

  // ── c. 判定 ──
  if (ONLY.has("judge")) {
    const { POST } = await import("../app/api/property-brain/judge/route");
    const { __judgeCacheClearForTest } = await import("../app/lib/judge-parallel-load");
    const since = new Date(Date.now() - DAYS * 24 * 3600_000).toISOString();
    const { data: jr } = await sb.from("property_brain_judgments").select("id, property_customer_id, batch_key, site, staff_mode, summary_text, property_url")
      .gte("created_at", since).not("batch_key", "is", null).order("id", { ascending: false }).limit(1000); // 1回の最大（新しい batch から・端の batch は一部でもよい）
    const byBatch = new Map<string, Array<{ id: number; property_customer_id: string; site: string | null; staff_mode: boolean | null; summary_text: string | null; property_url: string | null }>>();
    for (const r of (jr ?? []) as Array<{ id: number; property_customer_id: string; batch_key: string; site: string | null; staff_mode: boolean | null; summary_text: string | null; property_url: string | null }>) {
      if (!r.summary_text) continue;
      const a = byBatch.get(r.batch_key) ?? []; a.push(r); byBatch.set(r.batch_key, a);
    }
    const batches = [...byBatch].slice(0, MAX_BATCHES); // 新しい batch から
    type J = { status: number; key: string; json: { judgments?: Array<{ index: number; rank: number; verdict: string; score: number; reason_codes: string[] }>; ms?: number } | null };
    const results: One[] = [];
    const ms = { off: [] as number[], on: [] as number[] };
    let items = 0;
    for (const [bk, rows0] of batches) {
      const rows = rows0.slice().sort((x, y) => x.id - y.id).slice(0, 60); // 入れた順＝送った items の順
      items += rows.length;
      const body = { property_customer_id: rows[0].property_customer_id, items: rows.map((r) => ({ summary: r.summary_text, url: r.property_url })), site: rows[0].site, staff_mode: rows[0].staff_mode === true, dry_run: true };
      results.push(await compareThree(`${bk}（${rows.length}件）`, async (on) => {
        process.env.JUDGE_PARALLEL_LOAD = on ? "on" : "off";
        if (on) __judgeCacheClearForTest();
        const res = await POST(new NextRequest("http://localhost/api/property-brain/judge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
        const json = (await res.json().catch(() => null)) as J["json"];
        if (json?.ms != null) (on ? ms.on : ms.off).push(json.ms);
        const pick = (json?.judgments ?? []).map((j) => ({ index: j.index, rank: j.rank, verdict: j.verdict, score: j.score, reason_codes: j.reason_codes }));
        return { status: res.status, key: JSON.stringify(pick), json } as J;
      }, (x, y) => x.status === y.status && x.key === y.key, (x, y) => firstDiff(JSON.parse(x.key), JSON.parse(y.key))));
    }
    out.judge = { ...tally(results), batches: batches.length, items, ms_median: { off: median(ms.off), on: median(ms.on) }, not_same: results.filter((x) => x.verdict !== "same") };
  }

  out.guard = { blocked_writes: Object.fromEntries(guard.blockedWrites), blocked_out: Object.fromEntries(guard.blockedOut), rpc_read: Object.fromEntries(guard.rpcRead) };
  out.sec = Math.round((Date.now() - t0) / 1000);
  stopProdStagesRefresh();

  const line = (k: string) => {
    const v = out[k] as (ReturnType<typeof tally> & Record<string, unknown>) | undefined;
    if (!v) return null;
    const extra = k === "list" ? `・ページ ${v.pages}・会話2本以上の行 ${v.multi_conv_rows}（同じだったページの中 ${v.multi_conv_rows_in_same_pages}）・on で読み直したページ ${v.on_reread_pages}・秒の中央値 off ${JSON.stringify((v.ms_median as { off: number | null }).off)}ms／on ${JSON.stringify((v.ms_median as { on: number | null }).on)}ms・回数 off ${(v.rounds_median as { off: unknown }).off}／on ${(v.rounds_median as { on: unknown }).on}${v.wrong_mode ? `・⚠ スイッチが効いていない回 ${v.wrong_mode}` : ""}`
      : k === "id" ? `・会話2本以上のお客様 ${v.multi_conv}人`
      : `・batch ${v.batches}・物件 ${v.items}・srv 秒の中央値 off ${(v.ms_median as { off: unknown }).off}ms／on ${(v.ms_median as { on: unknown }).on}ms`;
    return `- ${k}: ${v.n}件中 同じ ${v.same}・データが動いた ${v.moved}・違う ${v.diff}・失敗 ${v.error}${extra}`;
  };
  rawLog(`■ 速くする3つのスイッチの off／on の照合（${out.sec}秒・段の表 ${st.rows.length}行・お客様に付いた会話 ${out.conv_with_customer}本・会話2本以上のお客様 ${multi.size}人）`);
  rawLog(`- 前提: 写しでないお客様 ${premise.customers_not_merged}人・お客様に付いた会話 ${premise.conv_with_customer}本（一覧の並べる読みは区切らない＝1000 を越えると切れる: お客様 ${premise.index_cut ? "⚠ 越えた" : "越えない"}・会話 ${premise.conv_index_cut ? "⚠ 越えた" : "越えない"}）`);
  for (const k of ["list", "id", "judge"]) { const l = line(k); if (l) rawLog(l); }
  for (const k of ["list", "id", "judge"]) {
    const v = out[k] as { not_same?: One[] } | undefined;
    for (const x of (v?.not_same ?? []).slice(0, 8)) rawLog(`  ${k} ${x.key}: ${x.verdict}${x.diff ? `｜${x.diff.path}${x.diff.row ? `（行 ${x.diff.row}）` : ""}｜off=${x.diff.a}｜on=${x.diff.b}` : ""}${x.note ? `｜${x.note}` : ""}`);
  }
  rawLog(`- 書かない包み: 止めた書き込み ${JSON.stringify(out.guard && (out.guard as { blocked_writes: unknown }).blocked_writes)}・止めた外への呼び出し ${JSON.stringify((out.guard as { blocked_out: unknown }).blocked_out)}・通した読みの rpc ${JSON.stringify((out.guard as { rpc_read: unknown }).rpc_read)}`);
  if (JSON_OUT) { writeFileSync(JSON_OUT, JSON.stringify(out, null, 2)); rawLog(`→ ${JSON_OUT}`); }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
