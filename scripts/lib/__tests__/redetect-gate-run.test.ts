// scripts/lib/__tests__/redetect-gate-run.test.ts — 柱の子を直に作る6本の書き手の入口（#2235・統括役 01/01 21時台の選択 ア）
// 2027-01-01 作業員W1（統括役の答え・そのまま）: 「試験: 6本それぞれの「同じ根の開いた行がある時は足さずに重ねる」。もう1本、「6本の他に柱の子を直に
//   insert する書き手が増えたら落ちる」自己点検（ファイルを読む形）も足してください」
// 形: ①入口の判定と1行（小さな手元の表＝本物の絞り込みで動く偽の DB）②書き手4本（check-improve-flow・decision-bridge-run・reach-gap-run ×2・
//   weakness-bridge-run）は本物の関数を偽の DB で回す ③exam-fix-loop・pillar-intake は台本の中（main）で書く＝関数で呼べないので、
//   同じ道具名の入口を偽の DB で回し、台本の字で「insert の前に入口・偽なら作らない」を見る ④自己点検: scripts/ と app/ の全部の字を読み、
//   parent_id 付きで work_items に insert する所が名簿（DIRECT_CHILD_WRITERS）の外にあれば落ちる（悪い入力で点検が止めることも見る）
// 例の題は作った文（本番の題・お客様の字は使わない）
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DIRECT_CHILD_WRITERS, directChildInsertSites, gateAllowsInsert, gateClearReopened, gateCtxOf, gateTail } from "../redetect-gate-run";
import { REDETECT_CLEAR_MARK, REDETECT_MERGE_MARK, REDETECT_REOPEN_MARK, REDETECT_STOP_MARK, isReopenedDone } from "../redetect-guard";
import { syncFlowLedger } from "../../check-improve-flow";
import { FLOW_LEDGER_PREFIX } from "../flow-ledger-sync";
import { syncDecisionBundles, bridgeInputsOf, type BridgeSource } from "../decision-bridge-run";
import { decisionBundles, decisionBundleTitle, DECISION_BRIDGE_PILLAR } from "../decision-bridge";
import { applyReachGapPlan, applyFoundationGapPlan } from "../reach-gap-run";
import { REACH_LEDGER_PREFIX } from "../reach-gap-rows";
import { FOUNDATION_LEDGER_PREFIX } from "../foundation-gap-rows";
import { syncWeaknessBundles } from "../weakness-bridge-run";
import { weaknessBundles, weakBundleTitle, type WeakRow } from "../weakness-bridge";
import type { FlowResult } from "../improve-flow-bottlenecks";

const ROOT = join(__dirname, "..", "..", "..");
type Row = Record<string, unknown>;

/** 本物の絞り込み（eq・neq・like・in・is・not in・order・range・limit・single）で動く手元の表。insert は id を振る。fail の表は読みで落ちる */
function memDb(tables: Record<string, Row[]>, o: { failRead?: string } = {}) {
  const log = { inserts: [] as Array<{ table: string; row: Row }>, updates: [] as Array<{ table: string; ids: unknown[]; patch: Row }> };
  let nextId = 90_000;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const q = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let mode: "select" | "insert" | "update" | "upsert" = "select";
    let payload: Row | Row[] | null = null;
    let order: [string, boolean] | null = null, rng: [number, number] | null = null, lim: number | null = null, single = false;
    const run = () => {
      const rows = (tables[table] ??= []);
      if (mode === "select" && o.failRead === table) return { data: null, error: { message: "読めない（試験）" } };
      if (mode === "insert") {
        const out = (Array.isArray(payload) ? payload : [payload!]).map((p) => { const r = { id: nextId++, ...p }; rows.push(r); log.inserts.push({ table, row: r }); return r; });
        return { data: single ? out[0] : out, error: null };
      }
      if (mode === "upsert") return { data: null, error: null };
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (mode === "update") { for (const r of hit) Object.assign(r, payload); log.updates.push({ table, ids: hit.map((r) => r.id), patch: payload as Row }); return { data: null, error: null }; }
      let out = hit;
      if (order) { const [k, asc] = order; out = [...out].sort((a, b) => (Number(a[k] ?? 0) - Number(b[k] ?? 0)) * (asc ? 1 : -1)); }
      if (rng) out = out.slice(rng[0], rng[1] + 1);
      if (lim != null) out = out.slice(0, lim);
      const copy = out.map((r) => ({ ...r }));
      return { data: single ? copy[0] ?? null : copy, error: null };
    };
    const api: Record<string, unknown> = {
      select: () => api,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return api; },
      neq: (k: string, v: unknown) => { filters.push((r) => r[k] !== v); return api; },
      like: (k: string, pat: string) => { const re = new RegExp(`^${pat.split("%").map(esc).join(".*")}$`, "s"); filters.push((r) => re.test(String(r[k] ?? ""))); return api; },
      in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return api; },
      is: (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return api; },
      not: (k: string, op: string, v: unknown) => {
        if (op === "in") { const vs = String(v).replace(/^\(|\)$/g, "").split(","); filters.push((r) => !vs.includes(String(r[k]))); }
        else if (op === "is") filters.push((r) => (r[k] ?? null) !== v);
        return api;
      },
      gte: (k: string, v: unknown) => { filters.push((r) => String(r[k] ?? "") >= String(v)); return api; },
      order: (k: string, o2?: { ascending?: boolean }) => { order = [k, o2?.ascending !== false]; return api; },
      range: (a: number, b: number) => { rng = [a, b]; return api; },
      limit: (n: number) => { lim = n; return api; },
      single: () => { single = true; return api; },
      insert: (p: Row | Row[]) => { mode = "insert"; payload = p; return api; },
      update: (p: Row) => { mode = "update"; payload = p; return api; },
      upsert: (p: Row) => { mode = "upsert"; payload = p; return api; },
      then: (ok: (v: unknown) => unknown, ng?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, ng),
    };
    return api;
  };
  return { sb: { from: q } as unknown as SupabaseClient, log, tables };
}
const wiInserts = (log: ReturnType<typeof memDb>["log"]) => log.inserts.filter((x) => x.table === "work_items");
const nextOf = (db: ReturnType<typeof memDb>, id: number) => String(db.tables.work_items.find((r) => r.id === id)?.next_step ?? "");
const lastLine = (s: string) => s.split("\n").pop() ?? "";
const NOW_ISO = new Date().toISOString();

const tests: Array<[string, () => void | Promise<void>]> = [];
const t = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

// ───────── ① 入口の判定と1行 ─────────
t("入口: 題の鍵が同じ開いた行（空白と記号だけ違う）→ 作らずに重ねる・2回目は同じ印を足さない（pillar-intake の道具名）", async () => {
  const db = memDb({ work_items: [{ id: 11, title: "束: 試しの型 3本（作った文）", stage: "todo", next_step: "前の一手" }] });
  const ctx = gateCtxOf("pillar-intake");
  assert.equal(await gateAllowsInsert(db.sb, ctx, { title: "束:試しの型 3本 (作った文)", origin: "found_gap" }), false);
  assert.ok(lastLine(nextOf(db, 11)).includes(`${REDETECT_MERGE_MARK}（pillar-intake`), nextOf(db, 11));
  assert.ok(nextOf(db, 11).startsWith("前の一手\n"), "前の字は残す");
  assert.equal(await gateAllowsInsert(db.sb, ctx, { title: "束: 試しの型 3本（作った文）", origin: "found_gap" }), false);
  assert.equal(nextOf(db, 11).split(REDETECT_MERGE_MARK).length - 1, 1, "同じ印を重ねない");
  assert.deepEqual([ctx.counts.merge, ctx.counts.create], [2, 0]);
  assert.match(gateTail(ctx), /重ねた 2/);
});
t("入口: 済んだ同じ題（スイッチなし・止める書き手 exam-fix-loop）→ 作らずに済んだ行へ止めた1行", async () => {
  const db = memDb({ work_items: [{ id: 21, title: "試験の輪: 試しの外れの型を直す", stage: "done", done_at: "2026-12-30T00:00:00Z", next_step: "済んだ" }] });
  const ctx = gateCtxOf("exam-fix-loop");
  assert.equal(ctx.reopenOnDone, false);
  assert.equal(await gateAllowsInsert(db.sb, ctx, { title: "試験の輪: 試しの外れの型を直す", origin: "found_gap" }), false);
  assert.ok(lastLine(nextOf(db, 21)).includes(REDETECT_STOP_MARK));
  assert.equal(ctx.counts.stop, 1);
});
t("入口: 済んだ行のスイッチが本番で on でない → 開いた扱い（段の表 off）／on（段の表 all）なら止める", async () => {
  const mk = (stage: string) => memDb({
    work_items: [{ id: 31, title: "試しの直しのスイッチを本番へ", stage: "done", switch_name: "TEST_GATE_SW", switch_default: "off", done_at: "2026-12-30T00:00:00Z", next_step: "済んだ" }],
    rollout_overrides: [{ switch_name: "TEST_GATE_SW", stage }],
  });
  const off = mk("off"), ctx1 = gateCtxOf("weakness-bridge-run");
  assert.equal(await gateAllowsInsert(off.sb, ctx1, { title: "試しの直しのスイッチを本番へ", origin: "found_gap" }), false);
  assert.ok(lastLine(nextOf(off, 31)).includes(REDETECT_REOPEN_MARK) && lastLine(nextOf(off, 31)).includes("TEST_GATE_SW"));
  assert.equal(isReopenedDone({ stage: "done", next_step: nextOf(off, 31) }), true);
  const on = mk("all"), ctx2 = gateCtxOf("weakness-bridge-run");
  assert.equal(await gateAllowsInsert(on.sb, ctx2, { title: "試しの直しのスイッチを本番へ", origin: "found_gap" }), false);
  assert.ok(lastLine(nextOf(on, 31)).includes(REDETECT_STOP_MARK));
});
t("入口: 竹内さんの頼み・鍵が短い・同じ回で閉じる行（skip）・読めない時は作る／試し（dry）は書かない", async () => {
  const rows = [{ id: 41, title: "試しの頼みの行をやり切る", stage: "done", next_step: "" }, { id: 42, title: "試しの閉じる行の題", stage: "todo", next_step: "" }];
  const db = memDb({ work_items: rows.map((r) => ({ ...r })) });
  assert.equal(await gateAllowsInsert(db.sb, gateCtxOf("pillar-intake"), { title: "試しの頼みの行をやり切る", origin: "owner_request" }), true, "頼み直しは新しい頼み");
  assert.equal(await gateAllowsInsert(db.sb, gateCtxOf("pillar-intake"), { title: "ab", origin: "found_gap" }), true);
  const sk = gateCtxOf("check-improve-flow"); sk.skip.add(42);
  assert.equal(await gateAllowsInsert(db.sb, sk, { title: "試しの閉じる行の題", origin: "found_gap" }), true, "閉じる行には重ねない");
  const bad = memDb({ work_items: [] }, { failRead: "work_items" }), bc = gateCtxOf("exam-fix-loop");
  assert.equal(await gateAllowsInsert(bad.sb, bc, { title: "試しの読めない時の題", origin: "found_gap" }), true);
  assert.match(String(bc.error), /台帳を読めない/);
  assert.match(gateTail(bc), /台帳を読めない/);
  const dry = memDb({ work_items: rows.map((r) => ({ ...r })) }), dc = gateCtxOf("pillar-intake", { dry: true });
  assert.equal(await gateAllowsInsert(dry.sb, dc, { title: "試しの閉じる行の題", origin: "found_gap" }), false);
  assert.equal(dry.log.updates.length, 0, "試しは書かない");
});

// ───────── ② 書き手4本を本物の関数で（同じ根の開いた行がある時は足さずに重ねる） ─────────
const flowRed = (label: string, state: FlowResult["state"] = "bad"): FlowResult => ({ id: "tmp_gate_flow", label, state, why: "試しの赤の訳", owner: "統括役", next: "試しの次の一手" });
t("check-improve-flow: 段 on の同じ題の行（書き手の読みの外）がある時は足さずに重ねる", async () => {
  const title = `${FLOW_LEDGER_PREFIX}試しの詰まり`;
  const db = memDb({ work_items: [{ id: 1, title: "【絶対・柱8】試しの柱", stage: "building" }, { id: 50, title, stage: "on", next_step: "前" }] });
  const r = await syncFlowLedger(db.sb, [flowRed("試しの詰まり")]);
  assert.ok(r);
  assert.deepEqual([r!.created, wiInserts(db.log).length], [[], 0]);
  assert.ok(lastLine(nextOf(db, 50)).includes(`${REDETECT_MERGE_MARK}（check-improve-flow`));
  assert.match(String(r!.gate), /重ねた 1/);
});
t("check-improve-flow: 点検が緑で済んだ同じ題がまた赤 → 作らずに開いた扱い（2回目は足さない）→ 緑に戻ったら外す", async () => {
  const title = `${FLOW_LEDGER_PREFIX}試しの戻り`;
  const db = memDb({ work_items: [{ id: 1, title: "【絶対・柱8】試しの柱", stage: "building" }, { id: 60, title, stage: "done", done_at: "2026-12-31T00:00:00Z", next_step: "点検で緑に戻った" }] });
  await syncFlowLedger(db.sb, [flowRed("試しの戻り")]);
  await syncFlowLedger(db.sb, [flowRed("試しの戻り")]);
  assert.equal(wiInserts(db.log).length, 0);
  assert.equal(nextOf(db, 60).split(REDETECT_REOPEN_MARK).length - 1, 1, "開いた扱いの間は足さない");
  assert.equal(isReopenedDone({ stage: "done", next_step: nextOf(db, 60) }), true);
  const g = await syncFlowLedger(db.sb, [flowRed("試しの戻り", "ok")]);
  assert.ok(lastLine(nextOf(db, 60)).includes(REDETECT_CLEAR_MARK));
  assert.equal(isReopenedDone({ stage: "done", next_step: nextOf(db, 60) }), false);
  assert.match(String(g!.gate), /開いた扱いを外した 1/);
});
t("check-improve-flow: 同じ題の鍵でも、同じ回で閉じる行（正本に無い題）には重ねずに作る", async () => {
  const db = memDb({ work_items: [{ id: 1, title: "【絶対・柱8】試しの柱", stage: "building" }, { id: 70, title: `${FLOW_LEDGER_PREFIX}試しの 揺れ`, stage: "todo", next_step: "" }] });
  const r = await syncFlowLedger(db.sb, [flowRed("試しの揺れ")]);
  assert.equal(r!.created.length, 1, "閉じる行に重ねると赤が消える");
  assert.equal(db.tables.work_items.find((x) => x.id === 70)!.stage, "dropped", "正本に無い題の行は書き手が閉じる");
});
t("decision-bridge-run: 段 on の同じ題の束（書き手の読みの外）がある時は足さずに重ねる", async () => {
  const dr: BridgeSource = { notBuilt: [{ d: { kbId: "aaaaaaaa-1111", title: "【決定】試しの決め", createdAt: "2026-12-20T00:00:00Z" }, v: { ledger: [] }, days: 5 }], offByAge: [], partial: [] };
  const b = decisionBundles(bridgeInputsOf(dr, Date.now())).find((x) => x.floating.length)!;
  const db = memDb({ work_items: [{ id: DECISION_BRIDGE_PILLAR, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 80, title: decisionBundleTitle(b), stage: "on", next_step: "前" }] });
  const run = await syncDecisionBundles(db.sb, dr);
  assert.deepEqual([run.created, wiInserts(db.log).length], [[], 0]);
  assert.ok(lastLine(nextOf(db, 80)).includes(`${REDETECT_MERGE_MARK}（decision-bridge-run`));
  assert.match(String(run.gate), /重ねた 1/);
});
t("reach-gap-run（連携の切れ）: 段 on の同じ題の行がある時は足さずに重ねる／数つきで閉じた同じ題は開いた扱い", async () => {
  const title = `${REACH_LEDGER_PREFIX}試しの段`;
  const plan = { nights: ["2027-01-01"], latest: {}, persistent: {}, create: [{ stage: "measure", title, parts: [], next: "n", done: "d" }], update: [], close: [], linked: [], waiting: false };
  const a = memDb({ work_items: [{ id: 3, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 90, title, stage: "on", next_step: "前" }] });
  const ra = await applyReachGapPlan(a.sb, plan as never, { nights: [], ledger: [] });
  assert.deepEqual([ra.created, wiInserts(a.log).length], [[], 0]);
  assert.ok(lastLine(nextOf(a, 90)).includes(`${REDETECT_MERGE_MARK}（reach-gap-run`));
  const d = memDb({ work_items: [{ id: 3, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 91, title, stage: "done", done_at: "2026-12-31T00:00:00Z", next_step: "本番の数: 2個→0個" }] });
  const rd = await applyReachGapPlan(d.sb, plan as never, { nights: [], ledger: [] });
  assert.equal(wiInserts(d.log).length, 0);
  assert.ok(lastLine(nextOf(d, 91)).includes(REDETECT_REOPEN_MARK), "緑→赤は止めずに開いた扱い");
  assert.match(String(rd.gate), /開いた扱い 1/);
  await applyReachGapPlan(d.sb, { ...plan, create: [], waiting: true } as never, { nights: [], ledger: [] });
  assert.equal(isReopenedDone({ stage: "done", next_step: nextOf(d, 91) }), true, "2晩目待ち（waiting）の回は外さない");
  await applyReachGapPlan(d.sb, { ...plan, create: [] } as never, { nights: [], ledger: [] });
  assert.ok(lastLine(nextOf(d, 91)).includes(REDETECT_CLEAR_MARK), "赤でなくなった回に外す");
});
t("reach-gap-run（土台の穴）: 段 on の同じ題の行がある時は足さずに重ねる", async () => {
  const title = `${FOUNDATION_LEDGER_PREFIX}試しの型`;
  const plan = { nights: ["2027-01-01"], waiting: false, latest: [], persistent: [], create: [{ key: "tmp_key", title, ja: "試しの型", layer: "read", owner: "統括役", pillar: "柱5", n: 2, ids: [], next: "n", done: "d" }], update: [], close: [] };
  const db = memDb({ work_items: [{ id: 5, title: "【絶対・柱5】試しの柱", stage: "building" }, { id: 95, title, stage: "on", next_step: "前" }] });
  const r = await applyFoundationGapPlan(db.sb, plan as never, { nights: [], ledger: [] });
  assert.deepEqual([r.created, wiInserts(db.log).length], [[], 0]);
  assert.ok(lastLine(nextOf(db, 95)).includes(`${REDETECT_MERGE_MARK}（reach-gap-run`));
});
t("weakness-bridge-run: 段 on の同じ題の束（書き手の読みの外）がある時は足さずに重ねる", async () => {
  const weak: WeakRow[] = [{ key: "tmp_gate_weak_1", title: "試しの弱い所", area: "試しの分野", status: "open", occurrences: 3, last_seen: NOW_ISO } as WeakRow];
  const b = weaknessBundles(weak, Date.now())[0];
  const db = memDb({ brain_weaknesses: weak.map((w) => ({ ...w })), work_items: [{ id: b.pillar, title: "【絶対・柱】試しの柱", stage: "building", owner: "統括役" }, { id: 99, title: weakBundleTitle(b), stage: "on", next_step: "前" }] });
  const run = await syncWeaknessBundles(db.sb, { env: { WEAK_BRIDGE_RECENT_COUNTS: "off" } });
  assert.deepEqual([run.created, wiInserts(db.log).length], [[], 0]);
  assert.ok(lastLine(nextOf(db, 99)).includes(`${REDETECT_MERGE_MARK}（weakness-bridge-run`));
  assert.match(String(run.gate), /重ねた 1/);
});

// ───────── ③ 台本の中で書く2本（exam-fix-loop・pillar-intake）: 同じ道具名の入口と、台本の字 ─────────
for (const tool of ["exam-fix-loop", "pillar-intake"]) {
  t(`${tool}: 同じ根の開いた行がある時は足さずに重ねる（同じ道具名の入口）`, async () => {
    const db = memDb({ work_items: [{ id: 7, title: "試しの柱の子の題（作った文）", stage: "testing", next_step: "前" }] });
    const ctx = gateCtxOf(tool);
    assert.equal(await gateAllowsInsert(db.sb, ctx, { title: "試しの柱の子の題 作った文", origin: "found_gap" }), false);
    assert.ok(lastLine(nextOf(db, 7)).includes(`${REDETECT_MERGE_MARK}（${tool}`));
  });
}

// ───────── ④ 自己点検: 柱の子を直に insert する所は名簿の6本だけ・6本は全部入口を通す ─────────
t("自己点検の点検: 悪い入力を止める（識別子の payload・改行をまたぐ呼び方・入口が if で止めない形）", () => {
  const direct = `async function f(sb) {\n  await sb.from("work_items").insert({ parent_id: 5, title: "x" }).select("id").single();\n}`;
  assert.deepEqual(directChildInsertSites(direct), [{ line: 2, gated: false }]);
  const viaRow = `const row = { title: \`a \${g(1)} (b)\`, parent_id: p };\nconst { data } = await sb.from("work_items")\n  .insert(row).select("id").single();`;
  assert.equal(directChildInsertSites(viaRow).length, 1);
  const noParent = `await sb.from("work_items").insert({ title: \`a \${f({ x: 1 })} (b)\`, next_step: "parent_id は字だけ" });\nconst parent_id = 1;`;
  assert.equal(directChildInsertSites(noParent).length, 0, "字の中の parent_id と後ろの文は payload でない");
  const gated = `for (const c of xs) {\n  if (!(await gateAllowsInsert(sb, gate, { title: c.title }))) continue;\n  await sb.from("work_items").insert({ parent_id: 1, title: c.title });\n}`;
  assert.deepEqual(directChildInsertSites(gated), [{ line: 3, gated: true }]);
  const ignored = `await gateAllowsInsert(sb, gate, { title });\nawait sb.from("work_items").insert({ parent_id: 1, title });`;
  assert.deepEqual(directChildInsertSites(ignored), [{ line: 2, gated: false }], "偽でも作る形は通さない");
});
t("自己点検: scripts/ と app/ で parent_id 付きで work_items に insert するのは名簿の6本だけ・6本の全部の所が入口を通す", () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n === "__tests__" || n.startsWith(".")) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|js)$/.test(n)) files.push(p);
    }
  };
  walk(join(ROOT, "scripts")); walk(join(ROOT, "app"));
  const listed = new Set(DIRECT_CHILD_WRITERS.map((w) => w.file));
  const found = new Map<string, Array<{ line: number; gated: boolean }>>();
  for (const p of files) {
    const rel = p.slice(ROOT.length + 1).replace(/\\/g, "/");
    if (/(^|\/)tmp-/.test(rel)) continue;
    const sites = directChildInsertSites(readFileSync(p, "utf8"));
    if (sites.length) found.set(rel, sites);
  }
  const outside = [...found.keys()].filter((f) => !listed.has(f));
  assert.deepEqual(outside, [], `名簿の外で柱の子を直に作る書き手: ${outside.join("・")}（scripts/lib/redetect-gate-run.ts の DIRECT_CHILD_WRITERS に足し、insert の前に gateAllowsInsert を通す）`);
  for (const w of DIRECT_CHILD_WRITERS) {
    const sites = found.get(w.file) ?? [];
    assert.ok(sites.length >= 1, `${w.file}: 柱の子の insert が見つからない（名簿が古い・字の形が変わった）`);
    for (const s of sites) assert.ok(s.gated, `${w.file}:${s.line}: insert の前に入口（if (!(await gateAllowsInsert(…))) continue/return）が無い`);
    const src = readFileSync(join(ROOT, w.file), "utf8");
    assert.ok(src.includes(`gateCtxOf("${w.tool}")`), `${w.file}: 道具名 ${w.tool} の入口を作っていない`);
  }
  assert.equal(DIRECT_CHILD_WRITERS.length, 6);
  assert.deepEqual(DIRECT_CHILD_WRITERS.filter((w) => w.reopenOnDone).map((w) => w.tool), ["check-improve-flow", "decision-bridge-run", "reach-gap-run"], "測って閉じる3本だけ開いた扱い");
});
t("gateClearReopened: 題の頭が違う済んだ行・赤のままの行は外さない", async () => {
  const db = memDb({ work_items: [
    { id: 61, title: `${FLOW_LEDGER_PREFIX}試しの赤のまま`, stage: "done", next_step: `x\n[01/01 21:00 入口] ${REDETECT_REOPEN_MARK}: 点検がまた赤（緑→赤）（check-improve-flow・#2235）` },
    { id: 62, title: "別の頭: 試しの行", stage: "done", next_step: `x\n[01/01 21:00 入口] ${REDETECT_REOPEN_MARK}: 点検がまた赤（緑→赤）（check-improve-flow・#2235）` },
  ] });
  const out = await gateClearReopened(db.sb, gateCtxOf("check-improve-flow"), { prefix: FLOW_LEDGER_PREFIX, redTitles: [`${FLOW_LEDGER_PREFIX}試しの赤のまま`] });
  assert.deepEqual(out, []);
  assert.equal(db.log.updates.length, 0);
});

(async () => {
  let ok = 0;
  for (const [name, fn] of tests) {
    try { await fn(); ok++; } catch (e) { console.error(`NG: ${name}`); throw e; }
  }
  console.log(`redetect-gate-run（柱の子を直に作る6本の入口）: ok ${ok}/${tests.length}`);
})().catch((e) => { console.error(e); process.exit(1); });
