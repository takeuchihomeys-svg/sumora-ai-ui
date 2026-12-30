// npx tsx app/lib/__tests__/brain-route-similar-store.test.ts
// 2026-12-30 夜 作業員W1（台帳 #2003 L2 の3段目・統括役 12/30 19時台の決め b1・BRAIN_ROUTE_FIT 既定 off）: 判断する道の似た番の行の置き場と、その運び
//   （作り物の sb と fetch・作り文だけ・DB と LLM には繋がない・会話 id は作り物）
//   構造を見る:
//     ① 置き場: 会話と番の時刻で引く・2分（ちょうどは入る）・200 まで古い物から・置き直しは後ろへ・写して持つ・会話や時刻の読めない番は置かない／引かない・
//        数える番の時刻より後に分かった札（ちょうども）は置く時に消す（型 T14）・読み直しの目印は印 near_map_cols_reread を書くだけ（2分・答えは変えない）
//     ② 行の形: 列の読み（駅・次の駅の札）と RPC の時刻から brainRouteSimilarRowOf と同じ行（列の無い行は駅なし）
//     ③ 入口の意見の読み（作り物の sb）: 地図の段の番は BRAIN_ROUTE_FIT の on と off で同じ1回の読み（turn_at と later つき＝試験も同じ控え）・off は置かない／
//        地図の段が off の番は列を読まない・置かない（on でも）／on で地図の段（記録だけ・使う）の番は置く・地図の段の答え（map）と文の側の答えは off と同じ／
//        今の番より後に変わった駅は似た番の値に入らない／later つきの読みが誤りで落ちた・投げた番だけ今の形で1回読み直す（map は同じ）・置かない・目印を置く／
//        0行で返った番は読み直さない／両方落ちた番は colsOk false・置かない／近い番 0件は読まない・置かない
//     ④ ② の読みの駅の地図の行（altRouteTextOf）: 渡した似た番の行が段の最後の「似た番:」になる・渡さない番と off は今と同じ・答えの欄の頼み（4段目）は付けない
//     ⑤ ② の形（案2 の入れ物）: 今の番の最後の発言の時刻で置き場を引き、2回目の頼みの地図の行に似た番が出る・時刻が違う・無い番は木の頭だけ
//     ⑥ brain-core は値を入れるだけ（地図の材料の routeFitSimilar＝brainRouteSimilarTake に materialMarks を渡す・② の入れ物の turnMsg の2か所・分かれ道の字を置かない）
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
delete process.env.REPLAY_FLOOR_FILE;
for (const k of ["NEAR_MAP_KEY", "NEAR_MAP_KEY_RECORD", "NEAR_SUB_READ", "NEAR_OPINION_TOP2", "BRAIN_ROUTE_FIT", "MAP_TREE_ROUTES_FIT"]) delete process.env[k];
process.env.OPENAI_API_KEY = "test-key-not-real"; // 埋め込みは作り物の fetch が返す

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BRAIN_ROUTE_SIMILAR_MAX, BRAIN_ROUTE_SIMILAR_TTL_MS, NEAR_MAP_COLS_REREAD_MARK, brainRouteSimilarFor, brainRouteSimilarRowsOf, brainRouteSimilarStoreForTest, brainRouteSimilarTake,
  markBrainRouteSimilarReread, putBrainRouteSimilar,
} from "../brain-route-similar-store";
import { brainRouteSimilarRowOf, type BrainRouteSimilarRow, type BrainRouteSimilarSet } from "../brain-route-fit";
import { altRouteTextOf, brainReadFirstCaller, readPlanOf, type ReadFirstReads } from "../brain-read-first";
import { mapTreeOf, type MapTreeRead, type MapTreeReadResult } from "../map-tree-read";
import { MAP_TREE_JOIN, MAP_TREE_REPLY_OPEN, MAP_TREE_V, mapSceneKeyOf, type MapTreeNode } from "../map-tree-key";
import { turnSceneOf } from "../turn-situation";
import { classifyCustomerBurst } from "../customer-reaction-predict";
import { BRAIN_ROUTE_ASK_HEAD } from "../brain-route-answer";

// ─── 作り物の fetch（埋め込みだけ） ───
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const u = String(input instanceof Request ? input.url : input);
  if (u.startsWith("https://api.openai.com/v1/embeddings")) return new Response(JSON.stringify({ data: [{ embedding: [0.01, 0.02, 0.03] }] }), { status: 200, headers: { "content-type": "application/json" } });
  throw new Error("net off (test)");
}) as typeof fetch;

const DAY = 86_400_000;
const S = brainRouteSimilarStoreForTest;
const CONV = "00000000-0000-4000-8000-000000002003";
const row = (station: string | null, next: string | null, nextAtMs: number | null): BrainRouteSimilarRow => ({ station, next, nextAtMs });

async function main() {
  // ── ① 置き場 ──
  {
    S.clear();
    const at = "2026-12-20T10:00:00.000Z";
    const rows = [row("pickup", "viewing_arrange", Date.parse("2026-12-10T00:00:00.000Z")), row("estimate", null, null)];
    putBrainRouteSimilar(CONV, at, rows, 1_000);
    const got = brainRouteSimilarFor(CONV, { created_at: at }, 1_000 + BRAIN_ROUTE_SIMILAR_TTL_MS);
    assert.deepEqual(got, { rows, atMs: Date.parse(at) }, "会話と番の時刻で引く・数える番の時刻は置いた番の時刻・2分ちょうどは入る");
    assert.equal(brainRouteSimilarFor(CONV, { created_at: "2026-12-20T10:00:01.000Z" }, 1_000), null, "番の時刻が違えば引かない（別の番に渡らない）");
    assert.equal(brainRouteSimilarFor("00000000-0000-4000-8000-000000009999", { created_at: at }, 1_000), null, "会話が違えば引かない");
    for (const bad of [null, undefined, {}, { created_at: null }, { created_at: "" }]) assert.equal(brainRouteSimilarFor(CONV, bad, 1_000), null, "今の番の発言が無い・時刻が無い番は引かない");
    for (const bad of [null, undefined, ""]) assert.equal(brainRouteSimilarFor(bad, { created_at: at }, 1_000), null, "会話の無い番は引かない");
    assert.equal(brainRouteSimilarFor(CONV, { created_at: at }, 1_001 + BRAIN_ROUTE_SIMILAR_TTL_MS), null, "2分を過ぎたら引かない");
    assert.equal(S.size(), 0, "過ぎた物は引いた時に消す");
    // 置かない番（会話・時刻が読めない）
    putBrainRouteSimilar(null, at, rows, 0); putBrainRouteSimilar("", at, rows, 0); putBrainRouteSimilar(CONV, null, rows, 0);
    putBrainRouteSimilar(CONV, "", rows, 0); putBrainRouteSimilar(CONV, "時刻でない", rows, 0);
    assert.equal(S.size(), 0, "会話か番の時刻が読めない番は置かない");
    // 写して持つ
    const mine = [row("pickup", "estimate", 5)];
    putBrainRouteSimilar(CONV, at, mine, 0);
    mine.push(row("x", "y", 1)); mine[0].next = "applying";
    assert.deepEqual(brainRouteSimilarFor(CONV, { created_at: at }, 0)?.rows, [row("pickup", "estimate", 5)], "渡した配列を後で変えても置いた行は変わらない");
    // 置く時に2分を過ぎた物を消す
    S.clear();
    putBrainRouteSimilar(CONV, at, rows, 0);
    putBrainRouteSimilar(CONV, "2026-12-20T10:05:00.000Z", rows, BRAIN_ROUTE_SIMILAR_TTL_MS + 1);
    assert.equal(S.size(), 1, "置く時に2分を過ぎた物は消す");
    // 型 T14: 数える番の時刻より後に分かった札は置く時に消す（ちょうども消す・時刻の分からない札も消す・駅は残す）
    S.clear();
    const atMs = Date.parse(at);
    putBrainRouteSimilar(CONV, at, [row("pickup", "estimate", atMs - 1), row("pickup", "applying", atMs), row("pickup", "proposing", atMs + 1), row("pickup", "viewing_arrange", null), row(null, null, null)], 0);
    assert.deepEqual(brainRouteSimilarFor(CONV, { created_at: at }, 0)?.rows, [row("pickup", "estimate", atMs - 1), row("pickup", null, null), row("pickup", null, null), row("pickup", null, null), row(null, null, null)], "今の番より後（ちょうども）に分かった次の駅は似た番の値に入らない");
    // 読み直しの目印: 印を書くだけ（答えは brainRouteSimilarFor と同じ）
    S.clear();
    const mk0: Record<string, number> = { a: 1 };
    assert.equal(brainRouteSimilarTake(CONV, { created_at: at }, mk0, 0), null, "目印も行も無い番は null");
    assert.deepEqual(mk0, { a: 1 }, "目印の無い番は印を書かない");
    markBrainRouteSimilarReread(CONV, at, 0);
    const mk1: Record<string, number> = { a: 1 };
    assert.equal(brainRouteSimilarTake(CONV, { created_at: at }, mk1, BRAIN_ROUTE_SIMILAR_TTL_MS), null, "読み直した番は行を置かない＝値は null（木の頭だけ）");
    assert.deepEqual(mk1, { a: 1, [NEAR_MAP_COLS_REREAD_MARK]: 1 }, "読み直した番は印 near_map_cols_reread＝1（2分ちょうどは入る）");
    assert.equal(NEAR_MAP_COLS_REREAD_MARK, "near_map_cols_reread", "印の名（統括役の今夜の数えが読む名・変えない）");
    const mk2: Record<string, number> = {};
    brainRouteSimilarTake(CONV, { created_at: at }, mk2, BRAIN_ROUTE_SIMILAR_TTL_MS + 1);
    assert.deepEqual(mk2, {}, "2分を過ぎた目印は印にしない");
    const mk3: Record<string, number> = {};
    brainRouteSimilarTake(CONV, { created_at: "2026-12-20T10:00:01.000Z" }, mk3, 0);
    brainRouteSimilarTake("00000000-0000-4000-8000-000000009999", { created_at: at }, mk3, 0);
    brainRouteSimilarTake(CONV, null, mk3, 0);
    assert.deepEqual(mk3, {}, "番の時刻・会話が違う番・発言の無い番は印にしない");
    assert.doesNotThrow(() => brainRouteSimilarTake(CONV, { created_at: at }, null, 0), "印の入れ物が無くても投げない");
    putBrainRouteSimilar(CONV, at, rows, 0);
    const mk4: Record<string, number> = {};
    assert.deepEqual(brainRouteSimilarTake(CONV, { created_at: at }, mk4, 0), brainRouteSimilarFor(CONV, { created_at: at }, 0), "値は brainRouteSimilarFor と同じ");
    assert.equal(mk4[NEAR_MAP_COLS_REREAD_MARK], 1, "行と目印が両方ある番も印を書く");
    S.clear();
    markBrainRouteSimilarReread(null, at, 0); markBrainRouteSimilarReread(CONV, null, 0); markBrainRouteSimilarReread(CONV, "時刻でない", 0);
    assert.equal(S.rereadSize(), 0, "会話か番の時刻が読めない番は目印を置かない");
    for (let i = 0; i <= BRAIN_ROUTE_SIMILAR_MAX; i++) markBrainRouteSimilarReread(CONV, new Date(Date.parse("2026-12-20T00:00:00.000Z") + i * 1_000).toISOString(), 10);
    assert.equal(S.rereadSize(), BRAIN_ROUTE_SIMILAR_MAX, "目印も 200 まで（古い物から消す）");
    // 数の上限: 古い物から・置き直しは後ろへ
    S.clear();
    const atI = (i: number) => new Date(Date.parse("2026-12-20T00:00:00.000Z") + i * 1_000).toISOString();
    for (let i = 0; i < BRAIN_ROUTE_SIMILAR_MAX; i++) putBrainRouteSimilar(CONV, atI(i), rows, 10);
    assert.equal(S.size(), BRAIN_ROUTE_SIMILAR_MAX, "上限までは全部持つ");
    putBrainRouteSimilar(CONV, atI(0), rows, 10); // 置き直し＝新しい物として後ろへ
    putBrainRouteSimilar(CONV, atI(BRAIN_ROUTE_SIMILAR_MAX), rows, 10);
    assert.equal(S.size(), BRAIN_ROUTE_SIMILAR_MAX, "上限を超えたら古い物から消す");
    assert.equal(brainRouteSimilarFor(CONV, { created_at: atI(1) }, 10), null, "一番古い物（置き直していない 1番目）が消える");
    assert.ok(brainRouteSimilarFor(CONV, { created_at: atI(0) }, 10) && brainRouteSimilarFor(CONV, { created_at: atI(BRAIN_ROUTE_SIMILAR_MAX) }, 10), "置き直した物と新しい物は残る");
    S.clear();
  }

  // ── ② 行の形 ──
  {
    const hits = [
      { source_key: "msg:a", turn_at: "2026-12-01T00:00:00.000Z" }, { source_key: "msg:b", turn_at: "2026-12-02T00:00:00.000Z" },
      { source_key: "msg:c", turn_at: null }, { source_key: "msg:d", turn_at: "2026-12-03T00:00:00.000Z" },
    ];
    const cols = new Map<string, { node: string | null; later?: unknown }>([
      ["msg:a", { node: "pickup", later: [{ n: "viewing_arrange", d: 2 }, { n: "applying", d: 5 }] }],
      ["msg:b", { node: "estimate", later: null }],
      ["msg:c", { node: "pickup", later: [{ n: "proposing", d: 1 }] }],
    ]);
    const got = brainRouteSimilarRowsOf(hits, cols);
    assert.deepEqual(got, [
      row("pickup", "viewing_arrange", Date.parse("2026-12-01T00:00:00.000Z") + 2 * DAY),
      row("estimate", null, null),
      row("pickup", "proposing", null),
      row(null, null, null),
    ], "札の頭＝次の駅・時刻は行の時刻＋d 日・時刻の無い行は分かっていない・列の無い行は駅なし");
    assert.deepEqual(got, hits.map((h) => brainRouteSimilarRowOf({ route_node: cols.get(h.source_key)?.node ?? null, turn_at: h.turn_at, later: cols.get(h.source_key)?.later })), "1行の形は brainRouteSimilarRowOf と同じ");
    assert.equal(JSON.stringify(got).includes("msg:"), false, "行に鍵（会話の番の id）を持たない");
  }

  // ── ③ 入口の意見の読み（作り物の sb） ──
  {
    type Res = { data: unknown; error: { message: string } | null };
    const OK_EMPTY: Res = { data: [], error: null };
    type Call = { table: string; cols: string; inArgs: unknown[] };
    const tNow = "2026-12-20T10:00:00.000Z";
    const atNow = Date.parse(tNow);
    type Row = { source_key: string; distance: number; turn_at: string | null; actual: { route?: string; aix?: string | null } | null; node: string | null; sub: string | null; later: unknown };
    const K = (i: number) => `msg:00000000-0000-4000-9000-${String(i).padStart(12, "0")}`;
    const P: Row[] = [
      { source_key: K(1), distance: 0.1, turn_at: "2026-12-01T00:00:00.000Z", actual: { route: "aix", aix: "aix_a" }, node: "pickup", sub: null, later: [{ n: "viewing_arrange", d: 2 }] },
      { source_key: K(2), distance: 0.12, turn_at: "2026-12-02T00:00:00.000Z", actual: { route: "reply" }, node: "pickup", sub: "cost_installment", later: [{ n: "proposing", d: 1 }, { n: "estimate", d: 3 }] },
      { source_key: K(3), distance: 0.15, turn_at: "2026-12-03T00:00:00.000Z", actual: { route: "aix", aix: "aix_b" }, node: "estimate", sub: null, later: [] },
      { source_key: K(4), distance: 0.22, turn_at: "2026-12-04T00:00:00.000Z", actual: { route: "reply" }, node: "pickup", sub: null, later: [{ n: "viewing_arrange" }] },
      { source_key: K(5), distance: 0.25, turn_at: "2026-12-05T00:00:00.000Z", actual: { route: "aix", aix: "aix_a" }, node: null, sub: null, later: null },
      { source_key: K(6), distance: 0.18, turn_at: "2026-12-25T00:00:00.000Z", actual: { route: "aix", aix: "aix_a" }, node: "pickup", sub: null, later: [{ n: "applying", d: 1 }] }, // 今の番より後
      { source_key: K(7), distance: 0.19, turn_at: "2026-12-06T00:00:00.000Z", actual: null, node: "pickup", sub: null, later: [{ n: "applying", d: 1 }] }, // 一手の無い番
      { source_key: K(8), distance: 0.28, turn_at: "2026-12-07T00:00:00.000Z", actual: { route: "none" }, node: "pickup", sub: null, later: [{ n: "applying", d: 1 }] },
      { source_key: K(9), distance: 0.35, turn_at: "2026-12-08T00:00:00.000Z", actual: { route: "aix", aix: "aix_a" }, node: "pickup", sub: null, later: [{ n: "applying", d: 1 }] }, // 線 0.3 の外
      { source_key: K(10), distance: 0.13, turn_at: "2026-12-15T00:00:00.000Z", actual: { route: "reply" }, node: "pickup", sub: null, later: [{ n: "applying", d: 10 }] }, // 次の駅に変わったのは今の番より後（12/25）
      { source_key: K(11), distance: 0.14, turn_at: "2026-12-19T10:00:00.000Z", actual: { route: "aix", aix: "aix_a" }, node: "pickup", sub: null, later: [{ n: "estimate", d: 1 }] }, // 変わったのは今の番ちょうど
    ].sort((a, b) => a.distance - b.distance);
    const sitOf = (key: string) => `場面: question\nお客様: 作り物 ${key.slice(-3)}`;
    type Mode = "ok" | "error" | "empty" | "throw";
    const mk = (o: { later?: Mode; plain?: Mode; rpcEmpty?: boolean } = {}) => {
      const calls: Call[] = [];
      const sb = {
        from(table: string) {
          const c: Call = { table, cols: "", inArgs: [] };
          calls.push(c);
          const settle = (): Promise<Res> => {
            if (table === "conductor_turn_vectors" && c.cols.includes("route_node")) {
              const withLater = c.cols.includes("later:direction_detail->later"), withAt = c.cols.includes("turn_at");
              const mode = (withLater ? o.later : o.plain) ?? "ok";
              if (mode === "throw") return Promise.reject(new Error("cols failed (test)"));
              if (mode === "error") return Promise.resolve({ data: null, error: { message: "x" } });
              if (mode === "empty") return Promise.resolve(OK_EMPTY);
              const keys = new Set((c.inArgs[1] as string[]) ?? []);
              const data = P.filter((p) => keys.has(p.source_key)).map((p) => ({ source_key: p.source_key, route_node: p.node, route_substate: p.sub, situation: sitOf(p.source_key), ...(withAt ? { turn_at: p.turn_at } : {}), ...(withLater ? { later: p.later } : {}) }));
              return Promise.resolve({ data, error: null });
            }
            if (table === "conductor_turn_vectors" && c.cols === "source_key, situation") {
              const keys = new Set((c.inArgs[1] as string[]) ?? []);
              return Promise.resolve({ data: P.filter((p) => keys.has(p.source_key)).map((p) => ({ source_key: p.source_key, situation: sitOf(p.source_key) })), error: null });
            }
            return Promise.resolve(OK_EMPTY);
          };
          const qq = {
            select(cc?: string) { c.cols = cc ?? ""; return qq; }, eq: () => qq, neq: () => qq, gte: () => qq, lt: () => qq, lte: () => qq,
            in(...a: unknown[]) { c.inArgs = a; return qq; }, or: () => qq, order: () => qq, limit: () => qq, range: () => qq, maybeSingle: () => qq,
            then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null) { return settle().then(ok, ng); },
          };
          return qq;
        },
        rpc(_name: string, args: Record<string, unknown>) {
          if (o.rpcEmpty) return Promise.resolve({ data: [], error: null });
          const data = P.filter((p) => p.distance <= Number(args.max_distance)).slice(0, Number(args.match_count)).map((p) => ({ source_key: p.source_key, distance: p.distance, turn_at: p.turn_at, focus: null, actual: p.actual }));
          return Promise.resolve({ data, error: null });
        },
      };
      return { sb: sb as unknown as SupabaseClient, calls };
    };
    const { nearOpinionForTurn, NEAR_MAP_COLS, NEAR_MAP_COLS_LATER } = await import("../conductor-near-opinion-server");
    const { nearMapColsLaterReadOn } = await import("../brain-route-similar-store");
    assert.equal(NEAR_MAP_COLS, "source_key, route_node, route_substate, situation", "今の形の列（読み直す時の形）は今のまま");
    assert.equal(NEAR_MAP_COLS_LATER, `${NEAR_MAP_COLS}, turn_at, later:direction_detail->later`, "地図の段の読みは行の時刻と later（木の作りと同じ道）を足した形");
    const turnArgs = { conversationId: CONV, propertyCustomerId: null, turnAt: tNow, scene: "question", customerTurn: "分割で払えますか（作り物）" };
    const colsCalls = (calls: Call[]) => calls.filter((c) => c.table === "conductor_turn_vectors" && c.cols.includes("route_node")).map((c) => c.cols);
    const textPart = (r: { op: unknown; line: string; inBand: number } | null) => JSON.stringify(r ? { op: r.op, line: r.line, inBand: r.inBand } : null);
    const want = P.filter((p) => p.distance <= 0.3).filter((p) => (p.actual?.route === "aix" || p.actual?.route === "reply") && (!p.turn_at || Date.parse(p.turn_at) < atNow));
    const rawRows = want.map((p) => brainRouteSimilarRowOf({ route_node: p.node, turn_at: p.turn_at, later: p.later }));
    const wantRows = rawRows.map((r) => (r.next !== null && r.nextAtMs !== null && r.nextAtMs < atNow ? r : { ...r, next: null, nextAtMs: null }));
    assert.equal(want.length, 7, "作り物の前提: 線 0.3 の内で今より前の返信と AIX の番は 7");
    const iLate = want.findIndex((p) => p.source_key === K(10)), iEq = want.findIndex((p) => p.source_key === K(11));
    assert.ok(rawRows[iLate].nextAtMs! > atNow && rawRows[iEq].nextAtMs === atNow, "作り物の前提: 札の時刻が今の番より後の番と、ちょうどの番がある");
    const run = async (env: Record<string, string>, o: Parameters<typeof mk>[0] = {}) => {
      S.clear();
      for (const k of ["NEAR_MAP_KEY", "NEAR_MAP_KEY_RECORD", "BRAIN_ROUTE_FIT", "NEAR_MAP_COLS_LATER_READ"]) delete process.env[k];
      Object.assign(process.env, env);
      const m = mk(o);
      const res = await nearOpinionForTurn(m.sb, turnArgs);
      const marks: Record<string, number> = {};
      const put = brainRouteSimilarTake(CONV, { created_at: tNow }, marks);
      const size = S.size(), reread = S.rereadSize();
      for (const k of ["NEAR_MAP_KEY", "NEAR_MAP_KEY_RECORD", "BRAIN_ROUTE_FIT", "NEAR_MAP_COLS_LATER_READ"]) delete process.env[k];
      return { res, cols: colsCalls(m.calls), colsFull: m.calls.filter((c) => c.table === "conductor_turn_vectors" && c.cols.includes("route_node")), put, size, reread, marks };
    };
    const RR = { [NEAR_MAP_COLS_REREAD_MARK]: 1 };
    const base = await run({});
    assert.ok(base.res && base.cols.length === 0 && base.size === 0 && base.reread === 0, "全部 off: 列を読まない・置かない");
    // 地図の段（記録だけ）で BRAIN_ROUTE_FIT が off＝同じ1回の読み・置かない
    const recOff = await run({ NEAR_MAP_KEY_RECORD: "on" });
    assert.deepEqual(recOff.cols, [NEAR_MAP_COLS_LATER], "off: 列の読みは1回・on と同じ URL（試験も同じ控え・off は later を使わないだけ）");
    assert.ok(recOff.res?.map && recOff.res.map.colsOk === true && recOff.res.map.hits.length === want.length, "off: 地図の段の答えは今まで通り");
    assert.deepEqual([recOff.size, recOff.reread, recOff.marks], [0, 0, {}], "off: 置かない・目印も印も無い");
    // 地図の段が off の番には効かせない
    const fitOnly = await run({ BRAIN_ROUTE_FIT: "on" });
    assert.ok(fitOnly.cols.length === 0 && fitOnly.size === 0 && fitOnly.res && !("map" in fitOnly.res), "地図の段が off の番は on でも列を読まない・置かない（引きを増やさない）");
    assert.equal(textPart(fitOnly.res), textPart(base.res), "地図の段が off の番の答えは今と同じ");
    // on・記録だけ
    const recOn = await run({ NEAR_MAP_KEY_RECORD: "on", BRAIN_ROUTE_FIT: "on" });
    assert.deepEqual(recOn.cols, [NEAR_MAP_COLS_LATER], "on: off と同じ1回の読み（読みを2本にしない）");
    assert.deepEqual(recOn.put, { rows: wantRows, atMs: atNow } satisfies BrainRouteSimilarSet, "on: 線 0.3 の内の今より前の返信と AIX の番の行を、数える番の時刻（今の番）と置く");
    assert.deepEqual(recOn.put?.rows[0], row("pickup", "viewing_arrange", Date.parse("2026-12-01T00:00:00.000Z") + 2 * DAY), "一番近い番の行（札の頭・時刻＝行の時刻＋d 日）");
    assert.deepEqual([recOn.put?.rows[iLate], recOn.put?.rows[iEq]], [row("pickup", null, null), row("pickup", null, null)], "型 T14: 今の番より後（ちょうども）に変わった駅は似た番の値に入らない");
    assert.ok(!JSON.stringify(recOn.put).includes("applying"), "型 T14: 後から分かった申込の札が値のどこにも無い");
    assert.deepEqual([recOn.size, recOn.reread, recOn.marks], [1, 0, {}], "on: 置くのは今の番の1つ・読み直していない番は印なし");
    assert.deepEqual(recOn.res?.map, recOff.res?.map, "on: 地図の段の答え（行の駅・細かい状態・状況の文）は off と同じ");
    assert.equal(textPart(recOn.res), textPart(recOff.res), "on: 文の側の答えは off と同じ");
    // later つきの読みが誤りで落ちた・投げた番＝今の形で1回読み直す・置かない・目印（on でも off でも）
    for (const fit of [{ BRAIN_ROUTE_FIT: "on" }, {}] as Array<Record<string, string>>) {
      for (const mode of ["error", "throw"] as const) {
        const r = await run({ NEAR_MAP_KEY_RECORD: "on", ...fit }, { later: mode });
        const tag = `${"BRAIN_ROUTE_FIT" in fit ? "on" : "off"}・later つきの読み ${mode}`;
        assert.deepEqual(r.cols, [NEAR_MAP_COLS_LATER, NEAR_MAP_COLS], `${tag}: 今の形で1回読み直す`);
        assert.deepEqual(r.res?.map, recOff.res?.map, `${tag}: 地図の段の答えは同じ（並べ替えを later に頼らせない）`);
        assert.deepEqual([r.size, r.reread, r.marks, r.put], [0, 1, RR, null], `${tag}: 置かない（木の頭だけ）・目印を置き、材料の印 near_map_cols_reread＝1`);
      }
    }
    // 0行で返った番は読み直さない（今の形でも同じ0行）
    const empty = await run({ NEAR_MAP_KEY_RECORD: "on", BRAIN_ROUTE_FIT: "on" }, { later: "empty" });
    assert.deepEqual(empty.cols, [NEAR_MAP_COLS_LATER], "later つきの読みが0行: 読み直さない");
    assert.ok(empty.res?.map?.colsOk === false && empty.reread === 0 && JSON.stringify(empty.marks) === "{}", "0行: 地図の段は列が読めない扱い（今のまま）・目印なし");
    assert.ok(!!empty.put && empty.put.rows.length === want.length && empty.put.rows.every((x) => x.station === null && x.next === null), "0行: 似た番の行は駅なし（頭にならない）");
    const both = await run({ NEAR_MAP_KEY_RECORD: "on", BRAIN_ROUTE_FIT: "on" }, { later: "error", plain: "error" });
    assert.ok(both.cols.length === 2 && both.res?.map?.colsOk === false && both.size === 0 && both.reread === 1, "両方落ちた番: colsOk false・置かない・目印は置く");
    assert.equal(textPart(both.res), textPart(recOff.res), "両方落ちた番も文の側の答えは同じ");
    // 使う段
    const useOff = await run({ NEAR_MAP_KEY: "on" });
    const useOn = await run({ NEAR_MAP_KEY: "on", BRAIN_ROUTE_FIT: "on" });
    assert.deepEqual([useOff.cols, useOn.cols, useOff.size, useOn.put?.rows], [[NEAR_MAP_COLS_LATER], [NEAR_MAP_COLS_LATER], 0, wantRows], "使う段も on と off で同じ1回の読み・on だけ置く");
    assert.deepEqual([useOn.res?.map, textPart(useOn.res)], [useOff.res?.map, textPart(useOff.res)], "使う段の答えも off と同じ");
    // 近い番 0件
    const zero = await run({ NEAR_MAP_KEY_RECORD: "on", BRAIN_ROUTE_FIT: "on" }, { rpcEmpty: true });
    assert.ok(zero.cols.length === 0 && zero.size === 0 && zero.reread === 0 && zero.res?.inBand === 0, "近い番 0件: 読まない・置かない");
    // 2026-12-31 2時台 戻すスイッチ NEAR_MAP_COLS_LATER_READ（既定 on＝ここまでの形）: off は前の URL（68b6d3940 の前の列の字のまま）で1回読み、置き場に置かない
    {
      const OLD = "source_key, route_node, route_substate, situation"; // 68b6d3940 の前の列（字のまま・NEAR_MAP_COLS を通さない）
      const OFF = { NEAR_MAP_COLS_LATER_READ: "off" };
      assert.deepEqual([nearMapColsLaterReadOn({}), nearMapColsLaterReadOn({ NEAR_MAP_COLS_LATER_READ: "on" }), nearMapColsLaterReadOn(OFF), nearMapColsLaterReadOn({ NEAR_MAP_COLS_LATER_READ: " OFF " })], [true, true, false, false], "既定 on・=off で止まる");
      for (const mapEnv of [{ NEAR_MAP_KEY_RECORD: "on" }, { NEAR_MAP_KEY: "on" }] as Array<Record<string, string>>) {
        for (const fit of [{ BRAIN_ROUTE_FIT: "on" }, {}] as Array<Record<string, string>>) {
          const tag = `${Object.keys(mapEnv)[0]}・BRAIN_ROUTE_FIT ${"BRAIN_ROUTE_FIT" in fit ? "on" : "off"}・戻す off`;
          const onArm = await run({ ...mapEnv, ...fit });
          const r = await run({ ...mapEnv, ...fit, ...OFF });
          assert.deepEqual(r.cols, [OLD], `${tag}: 前の URL の列で1回だけ読む`);
          assert.deepEqual(r.colsFull.map((c) => [c.table, c.cols, c.inArgs]), onArm.colsFull.map((c) => [c.table, OLD, c.inArgs]), `${tag}: 表・列・鍵（in）の全部が前と1字も同じ（違うのは列の字だけで、それも前の字）`);
          assert.deepEqual([r.size, r.reread, r.marks, r.put], [0, 0, {}, null], `${tag}: 置き場に置かない・目印も印も無い`);
          assert.deepEqual(r.res?.map, onArm.res?.map, `${tag}: 地図の段の答え（行の駅・細かい状態・状況の文）は on と同じ`);
          assert.equal(textPart(r.res), textPart(onArm.res), `${tag}: 文の側の答えも同じ`);
        }
      }
      const offErr = await run({ NEAR_MAP_KEY_RECORD: "on", BRAIN_ROUTE_FIT: "on", ...OFF }, { plain: "error" });
      assert.deepEqual([offErr.cols, offErr.res?.map?.colsOk, offErr.size, offErr.reread, offErr.marks], [[OLD], false, 0, 0, {}], "戻す off で前の URL の読みが誤り: 読み直さない・列が読めない扱い（前と同じ）・目印なし");
      const offLaterErr = await run({ NEAR_MAP_KEY_RECORD: "on", BRAIN_ROUTE_FIT: "on", ...OFF }, { later: "error" });
      assert.deepEqual([offLaterErr.cols, offLaterErr.size, offLaterErr.reread], [[OLD], 0, 0], "戻す off は later つきを読まない（later の誤りは起きない）");
      const offBase = await run({ ...OFF });
      assert.ok(offBase.cols.length === 0 && offBase.size === 0, "地図の段が off の番は戻す off でも読まない");
    }
    S.clear();
  }

  // ── ④ ② の読みの駅の地図の行 ──
  const txt = "初期費用はいくらくらいになりますか";
  const sc = turnSceneOf(txt), ck = classifyCustomerBurst(txt.split("\n"));
  const k1 = "pickup", k2 = mapSceneKeyOf(k1, sc)!, k3 = `${k2}${MAP_TREE_JOIN}${ck}`;
  assert.ok(sc && k2, "作り文の場面が読める");
  const nd = (key: string, depth: 1 | 2 | 3 | 4, parent: string | null, o: Partial<MapTreeNode> = {}): MapTreeNode => ({
    key, origin: "takeuchi", depth, station: "pickup", scene: depth >= 2 ? sc : null, ck: depth >= 3 ? ck : null, act: null, parent,
    n: 20, convs: 8, advanced: 5, reached: 2, finished: 3, ap30: 2, ap30N: 15, next: { proposing: [12, 2, 6], estimate: [5, 1, 3], "end:open": [3, 0, 2] }, nextReply: {}, goalAct: null, readKey: key, ...o,
  });
  const detail = {
    v: MAP_TREE_V, built_at: "2026-12-28T13:00:00.000Z", thinN: 5, thinConvs: 3, mapVersion: null, mapFp: "fx",
    names: { pickup: "物件ピックアップ", proposing: "物件の提案", estimate: "見積", viewing_arrange: "内覧の調整" },
    record: { from: "2026-05-18", to: "2026-12-27", rows: 100, convs: 20 },
    network: { best: [{ from: "pickup", path: ["pickup", "proposing", "applying"], steps: 2, p: 0.3 }] },
    nodes: [
      nd(k1, 1, null, { n: 40, convs: 12 }), nd(k2, 2, k1, { n: 25, convs: 10 }), nd(k3, 3, k2),
      nd(`${k3}${MAP_TREE_JOIN}reply:answer`, 4, k3, { act: "reply:answer", n: 12, convs: 6, nextReply: { thanks: 8, question: 2 }, next: { proposing: [9, 1, 5] } }),
      nd(`${k3}${MAP_TREE_JOIN}aix:estimate_sheet`, 4, k3, { act: "aix:estimate_sheet", n: 6, convs: 4, nextReply: { question: 4, [MAP_TREE_REPLY_OPEN]: 2 }, next: { estimate: [6, 1, 4] } }),
    ],
  };
  const tree = mapTreeOf(detail, { nowMs: Date.parse("2026-12-28T14:00:00.000Z"), mapFp: "fx" })!;
  assert.ok(tree, "作り物の木が読める");
  const readOf = (t: MapTreeRead | null): MapTreeReadResult => ({ tree: t, ms: 0, ok: !!t, timeout: false, cached: true });
  const reads: ReadFirstReads = { stationExpect: null, mapTree: readOf(tree) };
  const ENV = { MAP_TREE_ROUTES_FIT: "on", BRAIN_ROUTE_FIT: "on" };
  const AT = "2026-12-28T14:00:00.000Z";
  const simRows = [row("pickup", "viewing_arrange", Date.parse("2026-12-28T12:00:00.000Z"))];
  const SEG = "／判断する道: ①物件の提案②見積";
  const SIM = "③似た番:内覧の調整";
  {
    const nowMs = Date.parse("2026-12-28T11:00:00.000Z");
    const a0 = altRouteTextOf("pickup", { customerText: txt, nowMs, reads }, ENV);
    const a1 = altRouteTextOf("pickup", { customerText: txt, nowMs, reads, routeFitSimilar: { rows: simRows, atMs: Date.parse(AT) } }, ENV);
    assert.ok(a0.includes(SEG) && !a0.includes("似た番:"), "似た番の行を渡さない番は木の頭だけ");
    assert.ok(a1.includes(SEG + SIM), "渡した似た番の行は段の最後の「似た番:」");
    assert.ok(![a0, a1].some((x) => x.includes(BRAIN_ROUTE_ASK_HEAD)), "② の読みの駅の地図の行には答えの欄の頼みを付けない（頼みは決まりの駅の地図の文だけ・2026-12-31 4時台 4段目）");
    assert.equal(a1.replace(SIM, ""), a0, "違うのは段の似た番だけ");
    assert.equal(altRouteTextOf("pickup", { customerText: txt, nowMs, reads, routeFitSimilar: null }, ENV), a0, "null は渡さない番と同じ");
    const offEnv = { MAP_TREE_ROUTES_FIT: "on" };
    assert.equal(altRouteTextOf("pickup", { customerText: txt, nowMs, reads, routeFitSimilar: { rows: simRows, atMs: Date.parse(AT) } }, offEnv), altRouteTextOf("pickup", { customerText: txt, nowMs, reads }, offEnv), "BRAIN_ROUTE_FIT が off は渡しても今と同じ");
  }

  // ── ⑤ ② の形（案2 の入れ物）が置き場を今の番の時刻で引く ──
  {
    type B = { type: "text"; text: string };
    type Msg = { content: Array<{ type: string; text?: string }>; usage: Record<string, number>; stop_reason: string };
    const ROUTE = "\n【申込までの地図（決定論の位置・材料）】本線: 問い合わせ→［内覧調整］\n今どこ: 内覧調整\n※位置は網。";
    const msgOf = (text: string): Msg => ({ content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" });
    const READ1 = { read_station: "pickup", read_station_why: "作り文", checkpoint_stage: "proposing", customer_intent: "question" };
    const DECIDE1 = { action: "作り文", reason: "作り文", aix: null, reply_direction: "作り文", checkpoint_stage: "proposing", customer_intent: "question" };
    const runP2 = async (turnMsg: { created_at?: string | null } | undefined) => {
      const calls: string[] = [];
      const replies = [msgOf(JSON.stringify(READ1)), msgOf(JSON.stringify(DECIDE1))];
      const call = brainReadFirstCaller<B, Msg>({
        send: (content) => { calls.push(content.map((b) => b.text).join("\n")); return Promise.resolve(replies.shift() ?? msgOf("{}")); },
        content: () => [{ type: "text", text: "会話の塊（作り文）" }, { type: "text", text: `材料の頭（作り文）${ROUTE}\n材料の尻（作り文）` }],
        headers: {},
        turn: () => ({ fresh: true, postApply: false, route: ROUTE, mask: (s: string) => s, ruleNode: "viewing_arrange", customerText: txt, conversationId: CONV, marks: {}, flow: {}, turnMsg }),
      }, { plans: () => [readPlanOf("p2")], readMs: 1_000, log: () => undefined, reads: async () => reads, env: ENV, now: () => Date.parse("2026-12-28T11:00:00.000Z") });
      await call();
      return calls;
    };
    S.clear();
    const c0 = await runP2({ created_at: AT });
    assert.equal(c0.length, 2, "② 読む→一手の2回");
    assert.ok(!c0[0].includes("判断する道"), "1回目は地図の行を外す");
    assert.ok(c0[1].includes(SEG) && !c0[1].includes("似た番:"), "置き場に無い番は ② の読みの駅の地図の行に木の頭だけ");
    putBrainRouteSimilar(CONV, AT, simRows);
    const c1 = await runP2({ created_at: AT });
    assert.ok(c1[1].includes(SEG + SIM), "今の番の時刻で置き場を引き、② の読みの駅の地図の行に似た番が出る");
    const c2 = await runP2({ created_at: "2026-12-28T14:00:01.000Z" });
    assert.ok(c2[1].includes(SEG) && !c2[1].includes("似た番:"), "時刻が違う番は引かない");
    const c3 = await runP2(undefined);
    assert.ok(c3[1].includes(SEG) && !c3[1].includes("似た番:"), "今の番の発言を渡さない番は引かない");
    S.clear();
  }

  // ── ⑥ brain-core は値を入れるだけ ──
  {
    const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").split(/\r?\n/);
    const codeOf = (l: string) => l.split(" // ")[0].trim();
    const sim = core.filter((l) => l.includes("brainRouteSimilarTake("));
    assert.equal(sim.length, 1, "brain-core で置き場を引くのは地図の材料の1か所");
    assert.equal(core.filter((l) => l.includes("brainRouteSimilarFor(")).length, 0, "brain-core は印も書く brainRouteSimilarTake だけを使う");
    assert.equal(codeOf(sim[0]), 'routeFitSimilar: (await import("@/app/lib/brain-route-similar-store")).brainRouteSimilarTake(conversationId, lastMsgAR, materialMarks),', "地図の材料の欄に値を入れるだけ（分かれ道の字を置かない・印の入れ物は渡すだけ）");
    const iCore = core.findIndex((l) => l.includes("const core: Record<string, string> = { core_sent_props"));
    const iSim = core.findIndex((l) => l.includes("brainRouteSimilarTake("));
    assert.ok(iCore > 0 && iSim > 0 && iSim < iCore, "印を書くのは中心の材料の印（core-material-marks の見張る所）より前");
    const tm = core.filter((l) => l.includes("turnMsg:"));
    assert.equal(tm.length, 1, "② の入れ物に今の番の発言を渡すのは1か所");
    assert.equal(tm[0].split("turnMsg: typedMessages[0] })").length, 2, "turn() の欄に値を入れるだけ");
    assert.ok(core.some((l) => l.includes("const lastMsgAR = typedMessages[0];")), "地図の材料の今の番の発言は ② の入れ物と同じ typedMessages[0]");
  }

  console.log("brain-route-similar-store: ok");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
