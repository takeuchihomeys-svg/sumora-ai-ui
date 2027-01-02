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
import { DIRECT_CHILD_WRITERS, directChildInsertSites, gateAllowsInsert, gateCtxOf, gateTail, loadRecurCandidates, recurLine } from "../redetect-gate-run";
import { REDETECT_MERGE_MARK, REDETECT_REOPEN_MARK, REDETECT_STOP_MARK, RECUR_HOLE_MARK, isReopenedDone, withHeadLine, redoneTonight } from "../redetect-guard";
import { syncFlowLedger } from "../../check-improve-flow";
import { FLOW_LEDGER_PREFIX } from "../flow-ledger-sync";
import { syncDecisionBundles, bridgeInputsOf, type BridgeSource } from "../decision-bridge-run";
import { decisionBundles, decisionBundleTitle, DECISION_BRIDGE_PILLAR } from "../decision-bridge";
import { applyReachGapPlan, applyFoundationGapPlan } from "../reach-gap-run";
import { REACH_LEDGER_PREFIX } from "../reach-gap-rows";
import { FOUNDATION_LEDGER_PREFIX } from "../foundation-gap-rows";
import { syncWeaknessBundles } from "../weakness-bridge-run";
import { weaknessBundles, weakBundleTitle, type WeakRow } from "../weakness-bridge";
import { ledgerFlowBalance } from "../ledger-flow-balance";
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
  const off = mk("off"), ctx1 = gateCtxOf("pillar-intake");
  assert.equal(await gateAllowsInsert(off.sb, ctx1, { title: "試しの直しのスイッチを本番へ", origin: "found_gap" }), false);
  assert.ok(lastLine(nextOf(off, 31)).includes(REDETECT_REOPEN_MARK) && lastLine(nextOf(off, 31)).includes("TEST_GATE_SW"));
  assert.equal(isReopenedDone({ stage: "done", next_step: nextOf(off, 31) }), true);
  const on = mk("all"), ctx2 = gateCtxOf("pillar-intake");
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
const rowOf = (db: ReturnType<typeof memDb>, id: number) => db.tables.work_items.find((r) => r.id === id)!;
// 2027-01-02（#2235 ア）: 印の後ろに「また出た N回目（MM/DD）・前に閉じた訳…」・その後ろ（｜の後）は前と同じ「済んだ行を、同じ題の赤でまた開いた（…）」
const REDO_HEAD_RE = /^\[\d{2}\/\d{2} \d{2}:\d{2} 再発\] また出た \d+回目（\d{2}\/\d{2}）[^｜]*｜済んだ行を、同じ題の赤でまた開いた（/;
t("check-improve-flow（イ）: 点検が緑で済んだ同じ題がまた赤 → 作らずに開き直す（todo・done_at 空・頭に再発の1行・commits と kb_ids は残す）→ 緑で今まで通り閉じる → 同じ晩にまた赤なら開き直さずに止める", async () => {
  const title = `${FLOW_LEDGER_PREFIX}試しの戻り`;
  const db = memDb({ work_items: [{ id: 1, title: "【絶対・柱8】試しの柱", stage: "building" }, { id: 60, title, stage: "done", done_at: "2026-12-31T00:00:00Z", next_step: "点検で緑に戻った", commits: ["abc1234"], kb_ids: ["9e0ef8e5"] }] });
  const r1 = await syncFlowLedger(db.sb, [flowRed("試しの戻り")]);
  const r60 = rowOf(db, 60);
  assert.deepEqual([r60.stage, r60.done_at, wiInserts(db.log).length], ["todo", null, 0]);
  assert.match(nextOf(db, 60).split("\n")[0], REDO_HEAD_RE);
  assert.match(nextOf(db, 60).split("\n")[0], /再発\] また出た 1回目（\d{2}\/\d{2}）・前に閉じた訳: 記録なし｜/, "同じ題の行は1本・前の開き直しなし＝1回目・閉じた1行に時刻が無い＝記録なし");
  assert.match(nextOf(db, 60).split("\n")[0], /（check-improve-flow・前の済み 12\/31・試しの赤の訳）$/);
  assert.equal(nextOf(db, 60).split("\n")[1], "点検で緑に戻った", "前の字は消さない");
  assert.deepEqual([r60.commits, r60.kb_ids], [["abc1234"], ["9e0ef8e5"]]);
  assert.equal(db.log.inserts.filter((x) => x.table === "work_item_events" && x.row.to_stage === "todo").length, 1, "段の記録");
  assert.match(String(r1!.gate), /再発で開き直した 1/);
  await syncFlowLedger(db.sb, [flowRed("試しの戻り")]);
  assert.equal(nextOf(db, 60).split("再発]").length - 1, 1, "開いた行＝書き手が自分で持つ（入口を通らない）");
  await syncFlowLedger(db.sb, [flowRed("試しの戻り", "ok")]);
  assert.equal(rowOf(db, 60).stage, "done", "緑に戻れば今まで通り閉じる");
  await syncFlowLedger(db.sb, [flowRed("試しの戻り")]);
  assert.deepEqual([rowOf(db, 60).stage, wiInserts(db.log).length], ["done", 0], "1晩に1回まで");
  assert.ok(lastLine(nextOf(db, 60)).includes(REDETECT_STOP_MARK) && lastLine(nextOf(db, 60)).includes("1晩に1回まで"));
});
t("開き直し（イ）: 1晩に1回まで（JST 12時〜次の日 12時）・次の晩なら開き直す・頭が【線】なら線の次に足す", async () => {
  const nightMs = Date.parse("2027-01-01T12:00:00Z"); // 01/01 21:00 JST
  const mk = () => memDb({ work_items: [{ id: 65, title: "連携の切れ: 試しの晩", stage: "done", done_at: "2027-01-01T10:00:00Z", next_step: "【線】 own:x ≧ 1\n[01/01 18:00 再発] 済んだ行を、同じ題の赤でまた開いた（reach-gap-run・前の済み 12/30）\n前" }] });
  assert.equal(redoneTonight("[01/01 18:00 再発] x", nightMs), true);
  assert.equal(redoneTonight("[01/01 11:00 再発] x", nightMs), false, "12時より前は前の晩");
  const a = mk();
  assert.equal(await gateAllowsInsert(a.sb, gateCtxOf("reach-gap-run", { nowMs: nightMs }), { title: "連携の切れ: 試しの晩", origin: "found_gap" }), false);
  assert.equal(rowOf(a, 65).stage, "done", "同じ晩は開き直さない");
  const b = mk();
  const nextDay = Date.parse("2027-01-02T04:30:00Z"); // 01/02 13:30 JST＝次の晩
  assert.equal(await gateAllowsInsert(b.sb, gateCtxOf("reach-gap-run", { nowMs: nextDay }), { title: "連携の切れ: 試しの晩", origin: "found_gap", why: "試しの部品 2個" }), false);
  assert.equal(rowOf(b, 65).stage, "todo");
  const lines = nextOf(b, 65).split("\n");
  assert.equal(lines[0], "【線】 own:x ≧ 1", "線は頭に残す");
  assert.match(lines[1], /^\[01\/02 13:30 再発\] また出た 2回目（01\/02）・前に閉じた訳: 記録なし｜済んだ行を、同じ題の赤でまた開いた（reach-gap-run・前の済み 01\/01・試しの部品 2個）$/, "前の開き直しの1行が1つ＝今回で2回目");
  assert.equal(withHeadLine("前", "新"), "新\n前");
  assert.equal(withHeadLine("", "新"), "新");
  assert.equal(withHeadLine("【線】 a", "新"), "【線】 a\n新");
  // 流れの点検の数え: 開き直した行は閉じた数から外れて開いた数に入る（ledger-flow-balance の redone）
  const fb = ledgerFlowBalance([{ ...rowOf(b, 65), created_at: "2026-12-20T00:00:00Z", updated_at: null, progress_at: null } as never], nextDay);
  assert.deepEqual([fb.closed, fb.open, fb.redone], [0, 1, 1]);
});
t("check-improve-flow（#2235 ア）: 同じ題の済んだ行が前に3本・前の開き直し1回 → 一番新しく済んだ行だけ開き直し、頭に「また出た 5回目」・土台の穴・柱・前に閉じた訳の並び（新しい順）・段の記録の注にも回数・尾に 3回目からの数", async () => {
  const title = `${FLOW_LEDGER_PREFIX}試しの何度も戻る詰まり`;
  const closed = (id: number, iso: string, why: string) => ({ id, title, stage: "done", parent_id: 1, done_at: iso, next_step: `点検で緑に戻った（${iso.slice(0, 16)}Z）: ${why}` });
  const db = memDb({ work_items: [
    { id: 1, title: "【絶対・柱8】試しの柱", stage: "building" },
    closed(61, "2026-12-26T01:00:00Z", "試しの訳 A"),
    closed(62, "2026-12-28T01:00:00Z", "試しの訳 B"),
    closed(63, "2026-12-30T01:00:00Z", "試しの訳 C"),
    { ...closed(64, "2027-01-01T03:00:00Z", "試しの訳 D"), next_step: "点検で緑に戻った（2027-01-01T03:00Z）: 試しの訳 D\n[12/31 19:00 再発] 済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 12/31）\n点検で緑に戻った（2026-12-31T05:00Z）: 試しの訳 C2" },
  ] });
  const r = await syncFlowLedger(db.sb, [flowRed("試しの何度も戻る詰まり")]);
  assert.deepEqual([r!.created, wiInserts(db.log).length], [[], 0], "作らない");
  assert.deepEqual([61, 62, 63, 64].map((id) => rowOf(db, id).stage), ["done", "done", "done", "todo"], "開き直すのは一番新しく済んだ行だけ");
  const head = nextOf(db, 64).split("\n")[0];
  assert.match(head, REDO_HEAD_RE);
  assert.match(head, new RegExp(`再発\\] また出た 5回目（\\d{2}/\\d{2}）＝${RECUR_HOLE_MARK}（柱 #1 の子の根の行にまとめる候補・段は自動で変えない）・前に閉じた訳: 01/01 試しの訳 D／12/31 試しの訳 C2／12/30 試しの訳 C／12/28 試しの訳 B｜済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 01/01・試しの赤の訳）$`), "4本 − 1 ＋ 前の開き直し 1 ＋ 今回 1 ＝ 5・訳は新しい順に4つ");
  assert.equal(nextOf(db, 64).split("\n").slice(1).join("\n"), "点検で緑に戻った（2027-01-01T03:00Z）: 試しの訳 D\n[12/31 19:00 再発] 済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 12/31）\n点検で緑に戻った（2026-12-31T05:00Z）: 試しの訳 C2", "前の字は1字も消さない");
  const ev = db.log.inserts.filter((x) => x.table === "work_item_events");
  assert.equal(ev.length, 1);
  assert.match(String(ev[0].row.note), new RegExp(`^#2235 再発で開き直した（同じ題の赤がまた出た・また出た 5回目・${RECUR_HOLE_MARK}）$`), "注の頭は前と同じ（数えの SQL が読む）");
  assert.match(String(r!.gate), /再発で開き直した 1（うち3回目から＝土台の穴 1）/);
  assert.match(String(r!.gate), /#64 5回目/);
  // 同じ回数の数え（読むだけの候補の一覧）: 開いた #64 が 5回目の候補に出る
  const rc = await loadRecurCandidates(db.sb, FLOW_LEDGER_PREFIX);
  assert.deepEqual(rc.list!.map((c) => [c.id, c.n, c.pillar]), [[64, 5, 1]], "開き直した後の数え＝同じ回数");
});
t("根の行にまとめる候補（#2235 ア・読むだけ）: 題の行（済んだ行も）と再発の1行を持つ行を読み、開いた行のうち回数 3 以上だけ・柱と束の下・前に閉じた訳・書かない・読めない時は null", async () => {
  const t1 = `${FLOW_LEDGER_PREFIX}試しの三度目の詰まり`, t2 = `${FLOW_LEDGER_PREFIX}試しの二度目の詰まり`;
  const db = memDb({ work_items: [
    { id: 1, title: "【絶対・柱8】試しの柱", stage: "building", parent_id: null },
    { id: 5, title: "束: 試しの束", stage: "todo", parent_id: 1, next_step: "" },
    { id: 71, title: t1, stage: "done", parent_id: 1, next_step: "点検で緑に戻った（2026-12-27T01:00Z）: 試しの訳 X" },
    { id: 72, title: t1, stage: "done", parent_id: 1, next_step: "点検で緑に戻った（2026-12-29T01:00Z）: 試しの訳 Y" },
    { id: 73, title: t1, stage: "done", parent_id: 1, next_step: "点検で緑に戻った（2026-12-31T01:00Z）: 試しの訳 Z" },
    { id: 74, title: t1, stage: "todo", parent_id: 1, next_step: "試しの次の一手" },
    { id: 75, title: t2, stage: "done", parent_id: 1, next_step: "" },
    { id: 76, title: t2, stage: "todo", parent_id: 1, next_step: "" },
    { id: 77, title: "連携の切れ: 試しの三度開いた行", stage: "todo", parent_id: 5, next_step: "[01/02 10:00 再発] a\n[12/31 10:00 再発] b\n[12/29 10:00 再発] c" },
    { id: 78, title: t1, stage: "dropped", parent_id: 1, next_step: "" },
  ] });
  const r = await loadRecurCandidates(db.sb, FLOW_LEDGER_PREFIX);
  assert.deepEqual(r.list!.map((c) => [c.id, c.n, c.pillar, c.via]), [[74, 3, 1, null], [77, 3, 1, 5]], "やめた行は数えない・2回目の題は出ない");
  assert.deepEqual(r.list![0].reasons.map((c) => `${c.at} ${c.why}`), ["12/31 試しの訳 Z", "12/29 試しの訳 Y", "12/27 試しの訳 X"]);
  assert.deepEqual([db.log.updates.length, db.log.inserts.length], [0, 0], "書かない");
  const line = recurLine(r.list, r.error);
  assert.match(line, /: 2本（#74 3回目（柱 #1・前に閉じた訳 12\/31 試しの訳 Z）・#77 3回目（柱 #1・#5 の下））$/);
  const bad = await loadRecurCandidates(memDb({ work_items: [] }, { failRead: "work_items" }).sb, FLOW_LEDGER_PREFIX);
  assert.equal(bad.list, null);
  assert.match(recurLine(bad.list, bad.error), /読めなかった（台帳を読めない/);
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
t("reach-gap-run（連携の切れ）: 段 on の同じ題の行がある時は足さずに重ねる／数つきで閉じた同じ題は開き直す（イ）・2晩目待ちの回は開き直さない", async () => {
  const title = `${REACH_LEDGER_PREFIX}試しの段`;
  const plan = { nights: ["2027-01-01"], latest: {}, persistent: {}, create: [{ stage: "measure", title, parts: [], next: "n", done: "d" }], update: [], close: [], linked: [], waiting: false };
  const a = memDb({ work_items: [{ id: 3, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 90, title, stage: "on", next_step: "前" }] });
  const ra = await applyReachGapPlan(a.sb, plan as never, { nights: [], ledger: [] });
  assert.deepEqual([ra.created, wiInserts(a.log).length], [[], 0]);
  assert.ok(lastLine(nextOf(a, 90)).includes(`${REDETECT_MERGE_MARK}（reach-gap-run`));
  const d = memDb({ work_items: [{ id: 3, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 91, title, stage: "done", done_at: "2026-12-31T00:00:00Z", next_step: "本番の数: 2個→0個" }] });
  const w = memDb({ work_items: [{ id: 3, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 92, title, stage: "done", done_at: "2026-12-31T00:00:00Z", next_step: "本番の数: 2個→0個" }] });
  const rw = await applyReachGapPlan(w.sb, { ...plan, waiting: true } as never, { nights: [], ledger: [] });
  assert.deepEqual([rowOf(w, 92).stage, wiInserts(w.log).length], ["done", 0], "2晩目待ち（waiting）の回は開き直さない（止めた1行）");
  assert.ok(lastLine(nextOf(w, 92)).includes(REDETECT_STOP_MARK));
  assert.match(String(rw.gate), /止めた 1/);
  const rd = await applyReachGapPlan(d.sb, plan as never, { nights: [], ledger: [] });
  assert.deepEqual([rowOf(d, 91).stage, rowOf(d, 91).done_at, wiInserts(d.log).length], ["todo", null, 0], "緑→赤は止めずに開き直す");
  assert.match(nextOf(d, 91).split("\n")[0], /（reach-gap-run・前の済み 12\/31・n）$/);
  assert.match(String(rd.gate), /再発で開き直した 1/);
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
    assert.ok(new RegExp(`gateCtxOf\\("${w.tool}"`).test(src), `${w.file}: 道具名 ${w.tool} の入口を作っていない`);
  }
  assert.equal(DIRECT_CHILD_WRITERS.length, 6);
  assert.deepEqual(DIRECT_CHILD_WRITERS.filter((w) => w.reopenOnDone).map((w) => w.tool), ["check-improve-flow", "decision-bridge-run", "reach-gap-run", "weakness-bridge-run"], "測って閉じる3本と弱い所の束だけ開き直す");
});

// ───────── ⑤ 束の3本（統括役 22時前の選択 ア）: 題に数や時刻だけが違う物を頭で照らす ─────────
t("weakness-bridge-run（束のア＋開き直す側）: 数だけが違う題の済んだ束に当たる → 作らずに開き直す（段 todo・再発の1行）・同じ晩の2回目は止めた1行", async () => {
  const mkW = (key: string, occ: number): WeakRow => ({ key, title: "試しの弱い所", area: "試しの分野", status: "open", occurrences: occ, last_seen: NOW_ISO } as WeakRow);
  const now1 = [mkW("tmp_gate_weak_1", 3)];
  const before2 = weaknessBundles([mkW("tmp_gate_weak_1", 2), mkW("tmp_gate_weak_2", 5)], Date.now())[0];
  const b = weaknessBundles(now1, Date.now())[0];
  assert.notEqual(weakBundleTitle(before2), weakBundleTitle(b), "数だけが違う題");
  const db = memDb({ brain_weaknesses: now1.map((w) => ({ ...w })), work_items: [{ id: b.pillar, title: "【絶対・柱】試しの柱", stage: "building", owner: "統括役" }, { id: 98, title: weakBundleTitle(before2), stage: "done", done_at: "2026-12-30T00:00:00Z", next_step: "済んだ" }] });
  const run = await syncWeaknessBundles(db.sb, { env: { WEAK_BRIDGE_RECENT_COUNTS: "off" } });
  assert.deepEqual([run.created, wiInserts(db.log).length, rowOf(db, 98).stage, rowOf(db, 98).done_at], [[], 0, "todo", null]);
  assert.match(nextOf(db, 98).split("\n")[0], /^\[\d{2}\/\d{2} \d{2}:\d{2} 再発\] また出た 1回目（\d{2}\/\d{2}）・前に閉じた訳: 記録なし｜済んだ行を、同じ題の赤でまた開いた（weakness-bridge-run・前の済み 12\/30・/);
  assert.match(String(run.gate), /再発で開き直した 1/);
  // 誰かが同じ晩にまた済みにした後、また出た → 1晩に1回まで（止めた1行・作らない）
  Object.assign(rowOf(db, 98), { stage: "done", done_at: NOW_ISO });
  await syncWeaknessBundles(db.sb, { env: { WEAK_BRIDGE_RECENT_COUNTS: "off" } });
  assert.deepEqual([rowOf(db, 98).stage, wiInserts(db.log).length], ["done", 0]);
  assert.ok(lastLine(nextOf(db, 98)).includes(`${REDETECT_STOP_MARK}（weakness-bridge-run`) && lastLine(nextOf(db, 98)).includes("1晩に1回まで"));
});
t("decision-bridge-run（束のア＋イ）: 数だけが違う題の済んだ束に当たる → 作らずに開き直す", async () => {
  const item = (id: string, title: string) => ({ d: { kbId: id, title, createdAt: "2026-12-20T00:00:00Z" }, v: { ledger: [] }, days: 5 });
  const dr: BridgeSource = { notBuilt: [item("aaaaaaaa-1111", "【決定】試しの決め A")], offByAge: [], partial: [] };
  const was: BridgeSource = { notBuilt: [item("aaaaaaaa-1111", "【決定】試しの決め A"), item("bbbbbbbb-2222", "【決定】試しの決め B")], offByAge: [], partial: [] };
  const oldTitle = decisionBundleTitle(decisionBundles(bridgeInputsOf(was, Date.now())).find((x) => x.floating.length)!);
  const newTitle = decisionBundleTitle(decisionBundles(bridgeInputsOf(dr, Date.now())).find((x) => x.floating.length)!);
  assert.notEqual(oldTitle, newTitle);
  const db = memDb({ work_items: [{ id: DECISION_BRIDGE_PILLAR, title: "【絶対・柱3】試しの柱", stage: "building", owner: "統括役" }, { id: 81, title: oldTitle, stage: "done", done_at: "2026-12-30T00:00:00Z", next_step: "0本になったので閉じた" }] });
  const run = await syncDecisionBundles(db.sb, dr);
  assert.deepEqual([run.created, wiInserts(db.log).length, rowOf(db, 81).stage], [[], 0, "todo"]);
  assert.match(nextOf(db, 81).split("\n")[0], /（decision-bridge-run・前の済み 12\/30・/);
});
t("pillar-intake（束のア）: 時刻と数だけが違う題の済んだ束（同じ柱）に当たって止まる・別の柱や別の型（「」の切れ目）は当たらない", async () => {
  const done = (id: number, title: string, parent: number) => ({ id, title, stage: "done", parent_id: parent, done_at: "2026-12-30T00:00:00Z", next_step: "済んだ" });
  const db = memDb({ work_items: [
    done(71, "束: 「試しの型」5 本（柱 #1783 の分・12/30 10:00 に柱の外から集めた）— 同じ型は1行で直す", 1783),
    done(72, "束: 「試しの型の別」2 本（柱 #1784 の分・12/30 10:00 に柱の外から集めた）— 同じ型は1行で直す", 1784),
  ] });
  const title = "束: 「試しの型」3 本（柱 #1783 の分・01/01 21:00 に柱の外から集めた）— 同じ型は1行で直す";
  const c1 = gateCtxOf("pillar-intake");
  assert.equal(await gateAllowsInsert(db.sb, c1, { title, origin: "found_gap", head: "束: 「試しの型」", parentId: 1783 }), false);
  assert.ok(lastLine(nextOf(db, 71)).includes(`${REDETECT_STOP_MARK}（pillar-intake`));
  assert.equal(await gateAllowsInsert(db.sb, gateCtxOf("pillar-intake"), { title: title.replace("#1783", "#1785"), origin: "found_gap", head: "束: 「試しの型」", parentId: 1785 }), true, "別の柱は当たらない");
  assert.equal(await gateAllowsInsert(db.sb, gateCtxOf("pillar-intake"), { title: "束: 「試しの型」1 本（柱 #1784 の分・01/01 21:00）", origin: "found_gap", head: "束: 「試しの型」", parentId: 1784 }), true, "「試しの型の別」に当たらない");
  assert.equal(await gateAllowsInsert(db.sb, gateCtxOf("pillar-intake"), { title, origin: "found_gap" }), true, "頭を渡さないと題の鍵そのまま＝数と時刻が違うので当たらない（今までの穴）");
});

(async () => {
  let ok = 0;
  for (const [name, fn] of tests) {
    try { await fn(); ok++; } catch (e) { console.error(`NG: ${name}`); throw e; }
  }
  console.log(`redetect-gate-run（柱の子を直に作る6本の入口）: ok ${ok}/${tests.length}`);
})().catch((e) => { console.error(e); process.exit(1); });
