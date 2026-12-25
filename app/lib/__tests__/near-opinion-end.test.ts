// app/lib/__tests__/near-opinion-end.test.ts — 入口の意見の読みの終わり方（台帳 #1789・2026-12-26 作業員W1・記録だけ）
//   実行: npx tsx app/lib/__tests__/near-opinion-end.test.ts（DB・LLM には繋がない・作り物の sb と fetch・値は作り物だけ）
//   確かめる事（文言の有無でなく構造）:
//     ① 読み（nearOpinionForTurn）の null の4か所と例外が、理由を1つずつ書く（cut・sit・emb・rpc・err）・答えを返す所は ok
//     ② 先に終えた側だけが残る: 読みと時計の順を入れ替えても崩れない（読みが後から空で返っても時計のまま・時計が後から鳴っても理由のまま）
//     ③ brain-core: nop は今まで通り "timeout"（今の時間切れの数は変わらない）・空の番だけ near_opinion_end → digest.noe・同じ行の差し替えだけ
//     ④ 書く言葉と読む言葉が同じ部品（near-opinion-end.ts）・悪い入力（知らない語・印の無い記録・時間切れでない番の noe）は数えを曲げない
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
delete process.env.REPLAY_FLOOR_FILE;
delete process.env.OPENAI_API_KEY; // 埋め込みは最初は鍵なし＝null（emb の確かめ）。後で作り物の鍵と fetch で返す

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markNearOpinionEnd, nearOpinionEndOfDigest, nearOpinionEndCounts, nearOpinionNullTotal, NEAR_OPINION_NULL_WHY } from "../near-opinion-end";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}${info === undefined ? "" : ` → ${JSON.stringify(info)}`}`); } };

// ─── 作り物の fetch: 埋め込み（api.openai.com）だけ返す。DB（supabase.test）は繋がない＝例外（埋め込みの控えの読み書きは黙って飛ばされる） ───
let embedCalls = 0;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const u = String(input instanceof Request ? input.url : input);
  if (u.startsWith("https://api.openai.com/v1/embeddings")) { embedCalls++; return new Response(JSON.stringify({ data: [{ embedding: [0.01, 0.02, 0.03] }] }), { status: 200, headers: { "content-type": "application/json" } }); }
  throw new Error("net off (test)");
}) as typeof fetch;

// ─── 作り物の sb: 読みの並び（from→select→…）を受けて、表と列で答えを決める（"throw"＝読みの例外・delayMs＝遅い読み） ───
type Res = { data: unknown; error: { message: string } | null };
type Step = Res | "throw" | { delayMs: number; res: Res | "throw" };
const OK_EMPTY: Res = { data: [], error: null };
const settle = (st: Step): Promise<Res> => {
  if (st === "throw") return Promise.reject(new Error("read failed (test)"));
  if ("delayMs" in st) { const s = st; return new Promise<void>((r) => setTimeout(r, s.delayMs)).then(() => settle(s.res)); }
  return Promise.resolve(st);
};
interface Q extends PromiseLike<Res> {
  select(c?: string): Q; eq(...a: unknown[]): Q; neq(...a: unknown[]): Q; gte(...a: unknown[]): Q; lt(...a: unknown[]): Q; lte(...a: unknown[]): Q;
  in(...a: unknown[]): Q; or(...a: unknown[]): Q; order(...a: unknown[]): Q; limit(...a: unknown[]): Q; range(...a: unknown[]): Q; maybeSingle(): Q;
}
function fakeSb(o: { onFrom?: (table: string, cols: string) => Step | undefined; rpc?: () => Step }): SupabaseClient {
  const db = {
    from(table: string): Q {
      let cols = "";
      const q: Q = {
        select(c?: string) { cols = c ?? ""; return q; }, eq: () => q, neq: () => q, gte: () => q, lt: () => q, lte: () => q,
        in: () => q, or: () => q, order: () => q, limit: () => q, range: () => q, maybeSingle: () => q,
        then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
          return settle(o.onFrom?.(table, cols) ?? OK_EMPTY).then(ok, ng);
        },
      };
      return q;
    },
    rpc(): PromiseLike<Res> {
      const st = o.rpc?.() ?? OK_EMPTY;
      if (st === "throw") throw new Error("rpc threw (test)"); // 同期の例外＝読みの外側の catch（err）
      return settle(st);
    },
  };
  return db as unknown as SupabaseClient;
}
const turn = (i: number) => ({ conversationId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, propertyCustomerId: null, turnAt: "2026-12-20T10:00:00.000Z", scene: "question", customerTurn: `テストの問い ${i}（作り物）` });
const POST_APPLY_COLS = "status, is_post_apply"; // loadDeepseekCutoff（申込の線）が読む列の頭
const isPostApplyRead = (table: string, cols: string) => table === "conversations" && cols.startsWith(POST_APPLY_COLS);

(async () => {
  const { nearOpinionForTurn, markNearOpinionEnd: reExported } = await import("../conductor-near-opinion-server");
  type Trace = { stage: string; ms: Record<string, number>; end?: string };
  const newTrace = (): Trace => ({ stage: "start", ms: {} });

  // ── ④ 言葉（純関数） ──
  t("5つの理由は cut・sit・emb・rpc・err（増やす時は読む側も同じ部品）", NEAR_OPINION_NULL_WHY.join(",") === "cut,sit,emb,rpc,err");
  { const tr: { end?: string } = {}; markNearOpinionEnd(tr, "rpc"); markNearOpinionEnd(tr, "clock"); markNearOpinionEnd(tr, "ok"); t("先に書いた方が残る（rpc の後の clock・ok は残らない）", tr.end === "rpc", tr); }
  { markNearOpinionEnd(null, "clock"); markNearOpinionEnd(undefined, "err"); t("trace の無い呼び方は何もしない（例外にしない）", true); }
  t("サーバーの部品から同じ関数を受け取る（brain-core の時計はこの import の行）", reExported === markNearOpinionEnd);
  t("digest の読み: clock・理由はそのまま／知らない語は unk／空は null",
    nearOpinionEndOfDigest("clock") === "clock" && nearOpinionEndOfDigest("emb") === "emb" && nearOpinionEndOfDigest("zzz") === "unk" && nearOpinionEndOfDigest(" ") === null && nearOpinionEndOfDigest(null) === null);

  // ── ① 読みの null の4か所と例外・答えを返す所 ──
  { // sit: 状況の文の読み（会話の通）が例外
    const tr = newTrace();
    const r = await nearOpinionForTurn(fakeSb({ onFrom: (table, cols) => (table === "messages" && cols.startsWith("sender") ? "throw" : undefined) }), turn(1), tr);
    t("sit: 状況の文の読みの例外 → null・end=sit", r === null && tr.end === "sit", { r, tr });
  }
  { // cut: 申込の線が読めない（loadDeepseekCutoff が null）＝線の守り
    const tr = newTrace();
    const r = await nearOpinionForTurn(fakeSb({ onFrom: (table, cols) => (isPostApplyRead(table, cols) ? { data: null, error: { message: "x" } } : undefined) }), turn(2), tr);
    t("cut: 申込の線の守り → null・end=cut（sit にしない）", r === null && tr.end === "cut", { r, tr });
  }
  { // emb: 埋め込みが空（鍵なし）
    const tr = newTrace();
    const r = await nearOpinionForTurn(fakeSb({}), turn(3), tr);
    t("emb: 埋め込みが空 → null・end=emb・段は embedding", r === null && tr.end === "emb" && tr.stage === "embedding", { r, tr });
  }
  process.env.OPENAI_API_KEY = "test-key-not-real"; // ここから埋め込みは作り物の fetch が返す
  { // rpc: 近さの引きが失敗
    const tr = newTrace();
    const r = await nearOpinionForTurn(fakeSb({ rpc: () => ({ data: null, error: { message: "x" } }) }), turn(4), tr);
    t("rpc: 近さの引きの失敗 → null・end=rpc・段は rpc", r === null && tr.end === "rpc" && tr.stage === "rpc" && embedCalls >= 1, { r, tr, embedCalls });
  }
  { // err: 近さの引きが同期で例外（読みの外側の catch）
    const tr = newTrace();
    const r = await nearOpinionForTurn(fakeSb({ rpc: () => "throw" }), turn(5), tr);
    t("err: 読みの途中の例外 → null・end=err", r === null && tr.end === "err", { r, tr });
  }
  { // ok: 近い番が0件（答えを返す・意見なし）
    const tr = newTrace();
    const r = await nearOpinionForTurn(fakeSb({ rpc: () => ({ data: [], error: null }) }), turn(6), tr);
    t("ok: 答えを返した（近い番 0件）→ end=ok・null ではない", !!r && r.inBand === 0 && r.op === null && tr.end === "ok", { r, tr });
  }
  { // trace を渡さない呼び方（予算と止め時の 0.65 等）は今まで通り
    const r = await nearOpinionForTurn(fakeSb({ rpc: () => ({ data: null, error: { message: "x" } }) }), turn(7));
    t("trace なしの呼び方は今まで通り null（例外にしない）", r === null);
  }

  // ── ② 先に終えた側だけが残る（brain-core 2381〜2384 と同じ形の競争・時計は markNearOpinionEnd(trace, "clock") の後に null） ──
  const race = (sb: SupabaseClient, i: number, tr: Trace, waitMs: number) => Promise.race([
    nearOpinionForTurn(sb, turn(i), tr),
    new Promise<null>((res) => setTimeout(() => { markNearOpinionEnd(tr, "clock"); res(null); }, waitMs)),
  ]);
  // brain-core 4399・7884 と同じ式（下の ③ で brain-core の行にこの式があることも確かめる）
  const noteOf = (r: { op: unknown; inBand: number } | null) => (r === null ? "timeout" : `x|${r.inBand}`);
  const endOf = (note: string, tr: Trace) => (note === "timeout" ? (tr.end ?? "unk") : undefined);
  const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  { // 読みが先に空（rpc）→ 後から時計が鳴っても rpc のまま
    const tr = newTrace();
    const r = await race(fakeSb({ rpc: () => ({ data: null, error: { message: "x" } }) }), 11, tr, 150);
    await later(200);
    t("読みが先に空 → nop timeout・noe rpc（後の時計は残らない）", r === null && noteOf(r) === "timeout" && endOf(noteOf(r), tr) === "rpc", { r, tr });
  }
  { // 時計が先 → 後から読みが空（cut）で返っても clock のまま
    const tr = newTrace();
    const slowCut = fakeSb({ onFrom: (table, cols) => (isPostApplyRead(table, cols) ? { delayMs: 120, res: { data: null, error: { message: "x" } } } : undefined) });
    const r = await race(slowCut, 12, tr, 30);
    const atTake = endOf(noteOf(r), tr);
    await later(200);
    t("時計が先 → nop timeout・noe clock（後から空で返った cut は残らない）", r === null && atTake === "clock" && endOf(noteOf(r), tr) === "clock", { r, tr, atTake });
  }
  { // 読みが先に答える → nop は答え・noe なし（後の時計は記録に出ない）
    const tr = newTrace();
    const r = await race(fakeSb({ rpc: () => ({ data: [], error: null }) }), 13, tr, 150);
    await later(200);
    t("読みが先に答える → nop は答え・noe なし（end=ok のまま）", r !== null && noteOf(r) === "x|0" && endOf(noteOf(r), tr) === undefined && tr.end === "ok", { r, tr });
  }
  { // 時計が先 → 後から読みが答えても clock（受け取りが遅い先読みの形でも同じ）
    const tr = newTrace();
    const slowOk = fakeSb({ onFrom: (table, cols) => (table === "messages" && cols.startsWith("sender") ? { delayMs: 120, res: OK_EMPTY } : undefined), rpc: () => ({ data: [], error: null }) });
    const p = race(slowOk, 14, tr, 30);
    await later(250); // 置き場の受け取りが両方の後（BRAIN_MATERIAL_PARALLEL=on で先に始めた形）
    const r = await p;
    t("時計が先・受け取りが両方の後 → nop timeout・noe clock", r === null && endOf(noteOf(r), tr) === "clock", { r, tr });
  }

  // ── ③ brain-core の行（同じ行の差し替えだけ・nop は変えない） ──
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").split(/\r?\n/);
  const has = (re: RegExp) => core.filter((l) => re.test(l)).length;
  t("nop は今まで通り: 空も時計も \"timeout\"（今の brain:material_timeout:near_opinion の分子は変わらない）", has(/nearOpinionNote = r === null \? "timeout" : `\$\{nearOpinionDigest\(r\.op\)\}\|\$\{r\.inBand\}`;/) === 1);
  t("時計の行: clock を書いてから null（読みが先なら残らない）", has(/setTimeout\(\(\) => \{ markNearOpinionEnd\(mpNearTrace, "clock"\); res\(null\); \}, nearOpinionWaitMs\(\)\)/) === 1);
  t("時計の関数は読みと同じ import の行で受け取る", has(/const \{ nearOpinionForTurn, nearOpinionWaitMs, markNearOpinionEnd \} = await import\("@\/app\/lib\/conductor-near-opinion-server"\)/) === 1);
  t("meta: 空の番だけ near_opinion_end（上の endOf と同じ式）", has(/near_opinion: nearOpinionNote \?\? undefined, near_opinion_end: nearOpinionNote === "timeout" \? \(mpNearTrace\.end \?\? "unk"\) : undefined,/) === 1);
  t("型: near_opinion と near_opinion_end は1行に1つ（受け口の試験が両方を読む）", has(/^ {2}near_opinion\?: string;/) === 1 && has(/^ {2}near_opinion_end\?: string;/) === 1);
  t("読みは trace（mpNearTrace）を渡す・入れ物に end がある", has(/const mpNearTrace: \{ stage: string; ms: Record<string, number>; end\?: string \} = \{ stage: "start", ms: \{\} \};/) === 1);

  // ── ③ digest: noe は空の番だけ・nop は同じ ──
  const { brainDecisionDigestExtra } = await import("../brain-decision-ledger");
  const dg = (meta: Record<string, unknown>) => brainDecisionDigestExtra(meta, {}) as Record<string, unknown>;
  { const a = dg({ near_opinion: "timeout", near_opinion_end: "clock" }), b = dg({ near_opinion: "timeout" });
    t("digest: nop は noe の有無で変わらない・noe は8字まで", a.nop === "timeout" && b.nop === "timeout" && a.noe === "clock" && !("noe" in b), { a, b }); }
  { const c = dg({ near_opinion: "-|12" }); t("digest: 答えの番に noe は出ない", c.nop === "-|12" && !("noe" in c), c); }
  { const d = dg({ near_opinion: "timeout", near_opinion_end: "a-very-long-word" }); t("digest: 長い語は8字で切る（読む側は unk）", d.noe === "a-very-l" && nearOpinionEndOfDigest(String(d.noe)) === "unk", d); }

  // ── ④ 朝の数え（同じ部品）: 時間切れの番だけ・印なしは別に・時間切れでない番の noe は数えない ──
  const day = [
    { nop: "timeout", noe: "clock" }, { nop: "timeout", noe: "clock" }, { nop: "timeout", noe: "cut" }, { nop: "timeout", noe: "emb" },
    { nop: "timeout", noe: "zzz" }, { nop: "timeout", noe: null }, { nop: "-|12", noe: "clock" }, { nop: "返信/promise_make:30:0.93|30", noe: null }, { nop: null, noe: null },
  ];
  const ec = nearOpinionEndCounts(day);
  t("朝の数え: 時間切れ 6 = 時計 2 + 空 3（cut 1・emb 1・unk 1）+ 印なし 1・答えの番の noe は数えない",
    ec.timeout === 6 && ec.clock === 2 && ec.nullBy.cut === 1 && ec.nullBy.emb === 1 && ec.nullBy.unk === 1 && ec.noMark === 1 && nearOpinionNullTotal(ec) === 3 && ec.clock + nearOpinionNullTotal(ec) + ec.noMark === ec.timeout, ec);

  console.log(`near-opinion-end: ${pass} ok / ${fail} ng`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
