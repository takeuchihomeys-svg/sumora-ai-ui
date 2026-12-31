// scripts/fill-turn-table-gaps.ts — 全部の記録の竹内さんの番のうち、近い過去の番の表（conductor_turn_vectors）に無い番を、今の作りで表に入れる（夜だけ・埋め込みは OpenAI）
//
// 2026-12-26 作業員W2（台帳 #1764・竹内さんの決め c20fd104・統括役 15時台の OK「表に無い竹内さんの番 959 を今夜 22時の fill-turn-backdata --apply と一緒に入れる・
//   今あるコードで入れられる分だけ・埋め込みは OpenAI・実際の額を報告に」）:
//   竹内さん 12/26 15時台「竹内の送ったやつ今までの分全部データに入れとったらさ…ちゃんと地図とかも当てはめて作っていったらさ、大量に。そうしたら試験もめっちゃ効率良くなるし、質も高くなる」
//   行の作りは今のまま（app/lib/conductor-turn-vectors-server.ts の fillConductorTurnVectors の送信 id の道 sendIds＝日の窓が無い・伏せ・埋め込み v1 と v2・重点）。
//   ここは「どの送信を作るか」を全部の記録の番（<exam-cache>/full-record/turns.jsonl）から決めて渡すだけ。分け方は scripts/lib/turn-table-gaps.ts（純関数・試験あり）。
//   入らない番（追客・ほかのスタッフの後・書き手が sure でない 等）は訳ごとに数えて出す（新しい作りが要る番＝柱1 の子）。
//
// 使い方（npx tsx --env-file=.env.local の後ろ・worktree では EXAM_CACHE_DIR を付ける）:
//   下見（書かない・埋め込みを呼ばない）: scripts/fill-turn-table-gaps.ts [--sample=20]（--sample＝送信を読む会話の数を絞る・昼の確かめ用・昼の全部の下見は --force-day）
//   入れる（JST 22〜9時だけ）:            scripts/fill-turn-table-gaps.ts --apply [--max=800]
//   出す物: 数だけ（会話の id・本文・名前は出さない）。控え <exam-cache>/turn-table-gaps/<JST の日>.json
//
// 2026-12-28 作業員W2（台帳 #1963 (b)・統括役 12/28 18時台「#1963 の作りの案 ④（a）（b）（c）に OK」「本番の作り（fillConductorTurnVectors）は変えないでください」
//   「書くのは夜で、控え → dry → 数え → 私の OK の後です」・19時「1. (b) A3 の作りのコード（既定は数えるだけ・DB なし）」）:
//   A3＝追客の番とほかのスタッフの後の竹内さんの番（上の「入らない」の2つの訳）。行の作り方は scripts/lib/turn-a3-rows.ts（本番と同じ関数で作り、鍵 actual.turn を足す・v2 は作らない）。
//   数える（既定・DB なし・昼も可）:  scripts/fill-turn-table-gaps.ts --a3                     … 記録の番と門の印だけで A3 の候補を数える
//   夜の下見（DB を読む・書かない）:   scripts/fill-turn-table-gaps.ts --a3 --read              … 行を作って数え、計画の控え <日>-a3-dry.json（送信の鍵と型だけ）を残す
//   書く（夜・統括役の OK の後だけ）:  scripts/fill-turn-table-gaps.ts --a3 --apply --plan=<控え> [--max=N] … 計画にある行だけ・表に無い行だけ（同じ鍵は上書きしない）
//     書く前の守り: 表を直に読む台本が全部分けてある（手元と夜の係の写し .claude/worktrees/exam-night の両方で turn-a3-rows.a3UnsplitReadersOf が 0）・
//       全部の行が a3RowGuardOf の内・CONDUCTOR_TURN_VECTORS が on（夜の係の写しは木・逆算の道・名簿・読み違いを晩と朝に回す所＝手元だけ分けてあっても晩の数えに混ざる）
//   本線の下見（--a3 なし）も表を鍵で分けて本線の行だけで数える（A3 の行が入っても今までの出力は1字も同じ・A3 の行の数は後ろに付ける）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { writeHourOk } from "./lib/auto-forecast";
import { STRATEGY_TURNS_FILE } from "./lib/exam-strategy-fields";
import { stripLoneSurrogates } from "../app/lib/conductor-turn-vectors";
import { GAP_REASON_JA, convIndexOf, embedUsdOf, gapKey, gapPlanOf, gapPositionOf, missingTurnsOf, sendLookupsOf, tallyOf, type GapTurn, type SendLite } from "./lib/turn-table-gaps";
import { TURN_ROW_JSON_PATH, TURN_ROW_SELECT, a3CountsOf, a3NoteOf, a3RowGuardOf, splitTurnRows, withoutTurn } from "./lib/turn-row-kind";
import {
  A3_AIX_COLS, A3_BUILD_SKIP_JA, A3_BURST_MAX, A3_CONV_COLS, A3_EMBED_MODEL, A3_MSG_COLS, A3_PICK_SKIP_JA, A3_WATCH_COLS, a3AixMatcherOf, a3EmbedInputOf, a3KindLineOf, a3PicksOf,
  a3PlanMatchOf, a3RowsOf, a3TallyOf, a3UnsplitReadersOf, a3WatchKeyOf, type A3AixLog, type A3Built, type A3Conv, type A3Msg, type A3PlanKey, type A3Turn, type A3Watch,
} from "./lib/turn-a3-rows";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const H = 3_600_000, D = 24 * H;
/** 1回の作りの束（fillConductorTurnVectors の limit の上限 400 と同じ） */
const BATCH = 400;
/** 1つの会話の送信を1回で読む時刻の幅（これより離れた番は別の読み） */
const CLUSTER_MS = 3 * D;

type TableRow = { source_key: string; conversation_id: string; turn_at: string };

/** 表の行の送信の時刻で鍵を作る（表の行＝番の最初のこちらの送信 msg:<id>） */
async function tableKeysOf(sb: SupabaseClient, rows: ReadonlyArray<TableRow>): Promise<Set<string>> {
  const ids = rows.map((r) => r.source_key).filter((k) => k.startsWith("msg:")).map((k) => k.slice(4));
  const keys = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, created_at").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(`messages（表の送信）: ${error.message}`);
    for (const m of (data ?? []) as Array<{ conversation_id: string; created_at: string }>) { const k = gapKey(m.conversation_id, m.created_at); if (k) keys.add(k); }
  }
  return keys;
}

/** 番の時刻のこちらの送信（会話ごと・近い時刻はまとめて1回で読む） */
async function sendsAt(sb: SupabaseClient, lookups: ReadonlyMap<string, ReadonlyArray<string>>): Promise<{ byKey: Map<string, SendLite>; reads: number }> {
  const byKey = new Map<string, SendLite>();
  let reads = 0;
  for (const [conv, ats] of lookups) {
    const sorted = [...ats].sort();
    for (let i = 0; i < sorted.length;) {
      const start = Date.parse(sorted[i]);
      let j = i;
      while (j + 1 < sorted.length && Date.parse(sorted[j + 1]) - start <= CLUSTER_MS) j++;
      const from = new Date(start).toISOString(), to = new Date(Date.parse(sorted[j]) + 1_000).toISOString();
      const rows = await fetchAllRows<SendLite>((a, b) => sb.from("messages").select("id, conversation_id, created_at, sender, staff_writer, staff_writer_confidence").eq("conversation_id", conv).neq("sender", "customer").gte("created_at", from).lte("created_at", to).order("created_at").order("id").range(a, b), { label: "messages（番の送信）" });
      reads++;
      for (const m of rows) { const k = gapKey(m.conversation_id, m.created_at); if (k && !byKey.has(k)) byKey.set(k, m); }
      i = j + 1;
    }
  }
  return { byKey, reads };
}

/** 埋め込みの呼び出しのトークンを数える（OpenAI の答えの usage・この台本の中だけ・本番のコードは変えない） */
function countEmbeddings(): { tokens: () => number; calls: () => number; failed: () => number } {
  let tokens = 0, calls = 0, failed = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const res = await real(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://api.openai.com/v1/embeddings")) {
      calls++;
      if (!res.ok) failed++;
      else { try { const j = (await res.clone().json()) as { usage?: { total_tokens?: number } }; tokens += Number(j.usage?.total_tokens ?? 0) || 0; } catch { /* 数えられない時は 0 */ } }
    }
    return res;
  }) as typeof fetch;
  return { tokens: () => tokens, calls: () => calls, failed: () => failed };
}

async function main() {
  if (flag("a3")) return mainA3();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const apply = flag("apply");
  const now = Date.now();
  if (apply && !writeHourOk(now)) throw new Error("--apply は夜だけ（JST 22〜9時・DB の重い読みの決まり）");
  const sample = Number(arg("sample", "0")) || 0;
  // 全部の下見は番の時刻の送信を数百回読む＝昼（JST 9〜22時）は --sample か --force-day（統括役の OK の時だけ）
  if (!apply && !sample && !writeHourOk(now) && !flag("force-day")) throw new Error("昼の全部の下見は重い読み（JST 9〜22時）: --sample=<会話の数> で絞るか、夜に回す（統括役の OK の時だけ --force-day）");
  const max = Number(arg("max", "0")) || 0;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const file = STRATEGY_TURNS_FILE(examCacheRoot());
  if (!existsSync(file)) throw new Error(`全部の記録の番の表が無い（${file}・scripts/full-record-turns.ts を先に）`);
  const turns = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as GapTurn);

  // #1963: 表の行を鍵 actual.turn で分け、本線の行だけで下見する（A3 の行が入っても今までの出力は1字も同じ・A3 の番は今まで通り訳 followup／after_other で出る）
  const tableAll = await fetchAllRows<TableRow & { turn?: unknown }>((a, b) => sb.from("conductor_turn_vectors").select(`source_key, conversation_id, turn_at, ${TURN_ROW_SELECT}`).order("source_key").range(a, b), { label: "conductor_turn_vectors" });
  const rowSplit = splitTurnRows(tableAll, (r) => r.turn);
  const a3 = a3CountsOf(rowSplit);
  const table: TableRow[] = rowSplit.main.map(withoutTurn);
  const tableKeys = await tableKeysOf(sb, table);
  const ats = table.map((r) => r.turn_at).sort();
  const first = ats[0] ?? null, last = ats[ats.length - 1] ?? null;
  const missing = missingTurnsOf(turns, tableKeys);
  console.log(`全部の記録の番 ${turns.length}・表 ${table.length}行（送信の時刻で合った ${turns.length - missing.length}）・表に無い ${missing.length}（表の最初 ${first?.slice(0, 10) ?? "なし"}・最後 ${last?.slice(0, 10) ?? "なし"}）${a3NoteOf(a3)}`);
  console.log(`  位置: ${tallyOf(missing, (t) => gapPositionOf(t.at, first, last)).map(([k, n]) => `${k} ${n}`).join("・")}／番の形: ${tallyOf(missing, (t) => String(t.joined ?? "?")).map(([k, n]) => `${k} ${n}`).join("・")}`);

  // 会話の頭8字 → 本当の id（表の行と会話の表）
  const convRows = await fetchAllRows<{ id: string }>((a, b) => sb.from("conversations").select("id").order("id").range(a, b), { label: "conversations" });
  const convIndex = convIndexOf([...table.map((r) => r.conversation_id), ...convRows.map((r) => r.id)]);
  let lookups = sendLookupsOf(missing, convIndex);
  if (sample) lookups = new Map([...lookups.entries()].slice(0, sample));
  const { byKey, reads } = await sendsAt(sb, lookups);
  // --sample の時は読んだ会話の番だけを分ける（ほかの会話の番は送信を読んでいない＝「送信が無い」と数えない）
  const sampled = new Set(lookups.keys());
  const scoped = sample ? missing.filter((t) => { const k = gapKey(t.conv, t.at); return !!k && sampled.has(convIndex.get(k.slice(0, 8)) ?? ""); }) : missing;
  const plan = gapPlanOf(scoped, convIndex, byKey);
  const insert = max ? plan.insert.slice(0, max) : plan.insert;
  console.log(`送信の読み ${reads}回${sample ? `（--sample=${sample}: ${lookups.size}会話だけ）` : ""}・入れられる ${plan.insert.length}${max && plan.insert.length > max ? `（--max=${max} で ${insert.length}）` : ""}・入らない ${plan.skip.length}`);
  console.log(`  入れられる番の位置: ${tallyOf(plan.insert, (x) => gapPositionOf(x.turn.at, first, last)).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}／月: ${tallyOf(plan.insert, (x) => x.turn.at.slice(0, 7)).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}`);
  // 申込の後の番（scope post_apply）も今の作りは入れる（表には前から 248 行ある・申込の書類の番だけ作りの中で外す）＝数を出して見えるように
  console.log(`  入れられる番の範囲: ${tallyOf(plan.insert, (x) => String(x.turn.scope ?? "?")).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}`);
  for (const [r, n] of tallyOf(plan.skip, (x) => x.reason)) console.log(`  入らない: ${GAP_REASON_JA[r as keyof typeof GAP_REASON_JA] ?? r} ${n}`);

  const out: Record<string, unknown> = {
    at: new Date(now).toISOString(), file, turns: turns.length, tableBefore: table.length, ...(a3.followup + a3.after_other + a3.unknown ? { a3Before: a3 } : {}), missing: missing.length,
    position: Object.fromEntries(tallyOf(missing, (t) => gapPositionOf(t.at, first, last))), joined: Object.fromEntries(tallyOf(missing, (t) => String(t.joined ?? "?"))),
    insertable: plan.insert.length, insertScope: Object.fromEntries(tallyOf(plan.insert, (x) => String(x.turn.scope ?? "?"))), skip: Object.fromEntries(tallyOf(plan.skip, (x) => x.reason)), sample: sample || null, apply,
  };
  if (apply && insert.length) {
    const { fillConductorTurnVectors } = await import("../app/lib/conductor-turn-vectors-server");
    const { conductorTurnVectorsOn } = await import("../app/lib/conductor-turn-vectors");
    if (!conductorTurnVectorsOn()) throw new Error("CONDUCTOR_TURN_VECTORS が off（表に書かない）");
    const emb = countEmbeddings();
    const sum = { candidates: 0, built: 0, skippedExisting: 0, skippedApplyDocs: 0, written: 0, timeBudgetHit: 0, failedBatches: 0 };
    for (let i = 0; i < insert.length; i += BATCH) {
      const ids = insert.slice(i, i + BATCH).map((x) => x.sendId);
      // 1つの束が書けなくても（DB の断り等）ほかの束は進める＝入れた数は最後に表の行の数の増えで数える（束の途中まで書けた分も入る）
      try {
        const r = await fillConductorTurnVectors(sb, { sendIds: ids, apply: true, limit: BATCH, budgetMs: 20 * 60_000 });
        sum.candidates += r.candidates; sum.built += r.built; sum.skippedExisting += r.skippedExisting; sum.skippedApplyDocs += r.skippedApplyDocs; sum.written += r.written; if (r.timeBudgetHit) sum.timeBudgetHit++;
        console.log(`  束 ${i / BATCH + 1}: 渡した ${ids.length}・作った ${r.built}・書いた ${r.written}・もうある ${r.skippedExisting}・申込の書類 ${r.skippedApplyDocs}${r.timeBudgetHit ? "・時間の予算で止めた" : ""}`);
      } catch (e) {
        sum.failedBatches++;
        console.log(`  束 ${i / BATCH + 1}: 渡した ${ids.length}・失敗（${String(e instanceof Error ? e.message : e).slice(0, 100)}）`);
      }
    }
    const { count } = await sb.from("conductor_turn_vectors").select("source_key", { count: "exact", head: true });
    const grew = count == null ? null : count - tableAll.length; // 入れた番の正本＝表の行の数の増え（夜の cron と重なれば その分も入る・A3 の行も含めた全部の行で数える）
    const notBuilt = sum.candidates - sum.skippedExisting - sum.built - sum.skippedApplyDocs; // お客様の発言への一手でない・テストの会話 等（作りの中で外れた）
    const usd = embedUsdOf(emb.tokens());
    console.log(`入れた ${grew ?? "?"}番（作りの数え ${sum.written}）・表の全部 ${count ?? "?"}番（前 ${tableAll.length}）・埋め込み ${emb.calls()}回 ${emb.tokens()} トークン $${usd.toFixed(5)}（失敗 ${emb.failed()}）${sum.failedBatches ? `・失敗した束 ${sum.failedBatches}` : ""}`);
    console.log(`  作りの中で入らなかった: 申込の書類の番 ${sum.skippedApplyDocs}・お客様の発言への一手でない等 ${Math.max(0, notBuilt)}・作ったが埋め込みが無く書けない ${sum.built - sum.written}`);
    Object.assign(out, { fill: sum, notBuilt: Math.max(0, notBuilt), tableAfter: count ?? null, grew, embed: { calls: emb.calls(), tokens: emb.tokens(), usd, failed: emb.failed() } });
  }
  const dir = join(examCacheRoot(), "turn-table-gaps");
  mkdirSync(dir, { recursive: true });
  const day = new Date(now + 9 * H).toISOString().slice(0, 10);
  writeFileSync(join(dir, `${day}${apply ? "" : "-dry"}.json`), JSON.stringify(out, null, 1));
}

// ─── A3（#1963 (b)）: 追客・ほかのスタッフの後の竹内さんの番 ─────────────────────────
/** 倉庫の台本と本番のファイル（表を直に読む所の名簿の守り・__tests__ と node_modules は見ない） */
function repoFilesOf(root: string): Array<{ path: string; src: string }> {
  const out: Array<{ path: string; src: string }> = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(join(root, rel))) {
      if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
      const r = `${rel}/${name}`;
      if (statSync(join(root, r)).isDirectory()) walk(r);
      else if (/\.(ts|tsx|mjs|cjs|js)$/.test(name)) out.push({ path: r, src: readFileSync(join(root, r), "utf8") });
    }
  };
  for (const d of ["scripts", "app"]) if (existsSync(join(root, d))) walk(d);
  return out;
}

/**
 * 夜の係が台本を回す写し（exam-conductor の cwd＝試験の置き場 .claude/exam-cache の隣の .claude/worktrees/exam-night・--night-root= で変える）。無ければ null。
 *   A3 の行を書く前に、ここも分けてあることを確かめる（晩の木・逆算の道・朝の名簿・読み違いはこの写しの台本が読む＝手元だけ分けてあっても晩の数えに混ざる）
 */
function nightRootOf(): string | null {
  const p = arg("night-root") || join(dirname(examCacheRoot()), "worktrees", "exam-night");
  return existsSync(join(p, "scripts")) ? p : null;
}

/** 埋め込みを束ねて1回で（本番の作りの embedBatch と同じ型・同じ伏せ・2000字まで＝入力は a3EmbedInputOf で作って渡す）。失敗した物は null */
async function embedA3(inputs: string[]): Promise<Array<number[] | null>> {
  const rawKey = process.env.OPENAI_API_KEY ?? "";
  const apiKey = rawKey.charCodeAt(0) === 0xfeff ? rawKey.slice(1) : rawKey;
  if (!apiKey || !inputs.length) return inputs.map(() => null);
  try {
    const r = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: A3_EMBED_MODEL, input: inputs }), signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) return inputs.map(() => null);
    const j = (await r.json()) as { data?: Array<{ index: number; embedding: number[] }> };
    const out: Array<number[] | null> = inputs.map(() => null);
    for (const d of j.data ?? []) out[d.index] = d.embedding;
    return out;
  } catch { return inputs.map(() => null); }
}

/** 会話の束ごとに読む（.in の束 A3_CONV_BATCH・頁で全部・並びは時刻→会話→id で決まる＝頁の境で抜けも重なりも無い） */
const A3_CONV_BATCH = 25;
async function readByConvs<T>(sb: SupabaseClient, table: string, cols: string, convs: ReadonlyArray<string>, order: string, tie: string): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < convs.length; i += A3_CONV_BATCH) {
    const ids = convs.slice(i, i + A3_CONV_BATCH);
    out.push(...(await fetchAllRows<T>((a, b) => sb.from(table).select(cols).in("conversation_id", ids).order(order).order("conversation_id").order(tie).range(a, b) as unknown as PromiseLike<{ data: T[] | null; error: { message: string } | null }>, { label: `${table}（A3 の会話）` })));
  }
  return out;
}

const tallyLine = (xs: Array<[string, number]>, max = 8): string => xs.slice(0, max).map(([k, n]) => `${k} ${n}`).join("・") || "なし";
const NO_CONV_JA: Record<string, string> = { no_conv: "会話の頭8字が会話の表に無い", conv_ambiguous: "会話の頭8字が2つ以上の会話に当たる（取り違えないよう作らない）" };

async function mainA3() {
  const now = Date.now();
  const read = flag("read"), apply = flag("apply");
  const file = STRATEGY_TURNS_FILE(examCacheRoot());
  if (!existsSync(file)) throw new Error(`全部の記録の番の表が無い（${file}・scripts/full-record-turns.ts を先に）`);
  const turns = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as A3Turn);
  const dir = join(examCacheRoot(), "turn-table-gaps");
  mkdirSync(dir, { recursive: true });
  const day = new Date(now + 9 * H).toISOString().slice(0, 10);

  // 1) 数える（記録の番と門の印だけ・DB なし）
  const a3Turns = turns.filter((t) => t.joined === "followup" || t.joined === "after_other");
  const p0 = a3PicksOf(turns, null);
  console.log(`A3（#1963）全部の記録の番 ${turns.length}・A3 の番 ${a3KindLineOf(a3Turns.map((t) => ({ kind: t.joined as "followup" | "after_other" })))}`);
  console.log(`  候補（表はまだ見ない）${a3KindLineOf(p0.pick)}・うち門の印の無い古い記録 ${p0.pick.filter((x) => x.unmarked).length}（書き手・申込の書類の門は夜の読みで確かめる）`);
  for (const [r, n] of a3TallyOf(p0.skip, (x) => x.reason)) console.log(`  外す: ${A3_PICK_SKIP_JA[r as keyof typeof A3_PICK_SKIP_JA] ?? r} ${n}（${a3KindLineOf(p0.skip.filter((x) => x.reason === r))}）`);
  console.log(`  候補の駅（記録の地図）: ${tallyLine(a3TallyOf(p0.pick, (x) => String(x.turn.stationName ?? "?")))}／最初の通が AIX: ${p0.pick.filter((x) => x.turn.firstIsAix).length}`);
  const readers = a3UnsplitReadersOf(repoFilesOf(join(__dirname, "..")));
  console.log(`  書く前に分ける読み手（表を直に読むのに正本で分けていない台本）: ${readers.length}${readers.length ? `（${readers.join("・")}）` : ""}`);
  const nightRoot = nightRootOf();
  const nightReaders = nightRoot ? a3UnsplitReadersOf(repoFilesOf(nightRoot)) : null;
  console.log(`  夜の係の写し（晩と朝の台本を回す所）で分けていない読み手: ${nightReaders == null ? "写しが見つからない（--night-root=）" : `${nightReaders.length}${nightReaders.length ? `（${nightReaders.join("・")}）` : ""}`}`);
  const counted = {
    at: new Date(now).toISOString(), file, turns: turns.length, a3Turns: Object.fromEntries(a3TallyOf(a3Turns, (t) => String(t.joined))), pick: Object.fromEntries(a3TallyOf(p0.pick, (x) => x.kind)),
    unmarked: p0.pick.filter((x) => x.unmarked).length, skip: Object.fromEntries(a3TallyOf(p0.skip, (x) => `${x.kind}:${x.reason}`)), unsplitReaders: readers, nightUnsplitReaders: nightReaders,
  };
  if (!read && !apply) { writeFileSync(join(dir, `${day}-a3-count.json`), JSON.stringify(counted, null, 1)); return; }

  // 2) 夜の読み（DB）: 表の鍵・会話・通・AIX の記録・見張りの番。行を作る（埋め込みの前）
  if (!writeHourOk(now)) throw new Error("--a3 の --read／--apply は夜だけ（JST 22〜9時・DB の重い読みの決まり）");
  if (apply && readers.length) throw new Error(`表を直に読むのに分けていない読み手がある（${readers.join("・")}）＝A3 の行を書く前に分ける（統括役「W1 の4本を分けてから」）`);
  if (apply && (nightReaders == null || nightReaders.length)) throw new Error(`夜の係の写しで表を直に読むのに分けていない読み手がある（${nightReaders == null ? "写しが見つからない" : nightReaders.join("・")}）＝分けた束が main に入り、夜の係の写しが早送りされてから書く`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const tableAll = await fetchAllRows<TableRow & { turn?: unknown }>((a, b) => sb.from("conductor_turn_vectors").select(`source_key, conversation_id, turn_at, ${TURN_ROW_SELECT}`).order("source_key").range(a, b), { label: "conductor_turn_vectors" });
  const a3Before = a3CountsOf(splitTurnRows(tableAll, (r) => r.turn));
  const tableKeys = await tableKeysOf(sb, tableAll); // 本線も A3 も（同じ番を2回入れない）
  const p = a3PicksOf(turns, tableKeys);
  const convIds = await fetchAllRows<{ id: string }>((a, b) => sb.from("conversations").select("id").order("id").range(a, b), { label: "conversations" });
  const convIndex = convIndexOf([...tableAll.map((r) => r.conversation_id), ...convIds.map((r) => r.id)]);
  const need = [...new Set(p.pick.map((x) => convIndex.get(x.key.slice(0, 8))).filter((x): x is string => !!x))].sort();
  const convOfId = new Map<string, A3Conv>();
  for (let i = 0; i < need.length; i += 100) {
    const { data, error } = await sb.from("conversations").select(A3_CONV_COLS).in("id", need.slice(i, i + 100));
    if (error) throw new Error(`conversations（A3 の会話）: ${error.message}`);
    for (const c of (data ?? []) as A3Conv[]) convOfId.set(c.id, c);
  }
  const msgs = await readByConvs<A3Msg>(sb, "messages", A3_MSG_COLS, need, "created_at", "id");
  const aixRows = await readByConvs<A3AixLog>(sb, "aix_usage_logs", A3_AIX_COLS, need, "created_at", "id");
  const afterConvs = [...new Set(p.pick.filter((x) => x.kind === "after_other").map((x) => convIndex.get(x.key.slice(0, 8))).filter((x): x is string => !!x))].sort();
  const watchRows = await readByConvs<A3Watch>(sb, "line_watch_turns", A3_WATCH_COLS, afterConvs, "customer_turn_at", "id");
  const msgsBy = new Map<string, A3Msg[]>(); for (const m of msgs) { const l = msgsBy.get(m.conversation_id); if (l) l.push(m); else msgsBy.set(m.conversation_id, [m]); }
  const aixBy = new Map<string, A3AixLog[]>(); for (const a of aixRows) { const l = aixBy.get(a.conversation_id); if (l) l.push(a); else aixBy.set(a.conversation_id, [a]); }
  const matchers = new Map<string, ReturnType<typeof a3AixMatcherOf>>();
  const watch = new Map<string, A3Watch>(watchRows.map((w) => [a3WatchKeyOf(w.conversation_id, w.customer_turn_at), w]));
  const res = a3RowsOf(p.pick, {
    convOf: (c8) => { if (!convIndex.has(c8)) return undefined; const id = convIndex.get(c8); if (id == null) return null; return convOfId.get(id); },
    msgsOf: (id) => msgsBy.get(id) ?? [],
    aixOf: (id) => { let f = matchers.get(id); if (!f) { f = a3AixMatcherOf(aixBy.get(id) ?? []); matchers.set(id, f); } return f; },
    watch,
  });
  // 埋め込みの前の守り（埋め込みだけ仮の値・ほかの欄は書く形のまま）
  const preBad = res.built.map((b) => a3RowGuardOf({ ...b.row, embedding: [0] })).filter((x): x is string => !!x);
  const chars = res.built.reduce((n, b) => n + a3EmbedInputOf(b.row.situation).length, 0);
  const B = res.built, after = B.filter((b) => b.info.kind === "after_other");
  console.log(`夜の読み: 表 ${tableAll.length}行（A3 の行 追客 ${a3Before.followup}・ほかの後 ${a3Before.after_other}・読めない ${a3Before.unknown}）・候補 ${a3KindLineOf(p.pick)}（もう表にある ${p.skip.filter((x) => x.reason === "in_table").length}）・会話 ${need.length}・通 ${msgs.length}・AIX の記録 ${aixRows.length}・見張りの番 ${watchRows.length}`);
  console.log(`  作れた ${a3KindLineOf(B.map((b) => b.info))}・作れない ${res.skip.length}・守りの外 ${preBad.length}${preBad.length ? `（${tallyLine(a3TallyOf(preBad, (x) => x))}）` : ""}`);
  for (const [r, n] of a3TallyOf(res.skip, (x) => x.reason)) console.log(`  作れない: ${(A3_BUILD_SKIP_JA as Record<string, string>)[r] ?? NO_CONV_JA[r] ?? r} ${n}（${a3KindLineOf(res.skip.filter((x) => x.reason === r).map((x) => x.pick))}）`);
  console.log(`  場面: ${tallyLine(a3TallyOf(B, (b) => b.row.scene))}／一手: ${tallyLine(a3TallyOf(B, (b) => (b.info.aix ? `aix:${b.info.aix}` : "返信")))}`);
  console.log(`  組み合わせの型: ${tallyLine(a3TallyOf(B, (b) => b.info.shape ?? "なし"))}／直前のこちら: ${tallyLine(a3TallyOf(B, (b) => b.info.lastKind ?? "なし"))}`);
  console.log(`  ほかの後 ${after.length}: 先に返した書き手 ${tallyLine(a3TallyOf(after, (b) => b.info.firstWriter))}・段階が見張りの番から付いた ${after.filter((b) => b.info.stage).length}／束が ${A3_BURST_MAX}通より多い ${B.filter((b) => b.info.burstOver).length}`);
  console.log(`  埋め込みの見込み: ${B.length}行・${chars}字（トークンは字の数より少ない見込み）・多くて ${embedUsdOf(chars).toFixed(5)}（${A3_EMBED_MODEL}・v1 だけ・v2 は作らない）`);
  const plan: A3PlanKey[] = B.map((b) => ({ source_key: b.row.source_key, kind: b.info.kind }));
  const out: Record<string, unknown> = {
    ...counted, tableBefore: tableAll.length, a3Before, picks: Object.fromEntries(a3TallyOf(p.pick, (x) => x.kind)), inTable: p.skip.filter((x) => x.reason === "in_table").length,
    built: Object.fromEntries(a3TallyOf(B, (b) => b.info.kind)), buildSkip: Object.fromEntries(a3TallyOf(res.skip, (x) => `${x.pick.kind}:${x.reason}`)), guardBad: preBad.length,
    scene: Object.fromEntries(a3TallyOf(B, (b) => b.row.scene)), aix: Object.fromEntries(a3TallyOf(B, (b) => b.info.aix ?? "reply")), afterFirstWriter: Object.fromEntries(a3TallyOf(after, (b) => b.info.firstWriter)),
    stageFromWatch: after.filter((b) => b.info.stage).length, burstOver: B.filter((b) => b.info.burstOver).length, embedChars: chars, embedUsdMax: embedUsdOf(chars), plan,
  };
  if (!apply) { const pf = join(dir, `${day}-a3-dry.json`); writeFileSync(pf, JSON.stringify(out, null, 1)); console.log(`  控え（計画）: ${pf}（送信の鍵と型だけ・書く時は --plan= に渡す）`); return; }

  // 3) 書く（夜・統括役の OK を出した計画の行だけ・表に無い行だけ・全部の行が守りの内の時だけ）
  const { conductorTurnVectorsOn } = await import("../app/lib/conductor-turn-vectors");
  if (!conductorTurnVectorsOn()) throw new Error("CONDUCTOR_TURN_VECTORS が off（表に書かない）");
  if (preBad.length) throw new Error(`守りの外の行 ${preBad.length}（書かない・${tallyLine(a3TallyOf(preBad, (x) => x))}）`);
  const planFile = arg("plan");
  if (!planFile || !existsSync(planFile)) throw new Error("--apply は --plan=<夜の下見の控え>（統括役の OK を出した計画）が要る");
  const planJ = JSON.parse(readFileSync(planFile, "utf8")) as { at?: string; plan?: A3PlanKey[] };
  if (!Array.isArray(planJ.plan) || !planJ.at || !(now - Date.parse(planJ.at) <= 24 * H)) throw new Error("計画が読めないか古い（24時間より前）＝夜の下見をやり直して数えを報告する");
  const m = a3PlanMatchOf(B, planJ.plan);
  const max = Number(arg("max", "0")) || 0;
  let write: A3Built[] = max ? m.write.slice(0, max) : m.write;
  const exist = new Set<string>();
  for (let i = 0; i < write.length; i += 200) {
    const { data, error } = await sb.from("conductor_turn_vectors").select("source_key").in("source_key", write.slice(i, i + 200).map((b) => b.row.source_key));
    if (error) throw new Error(`conductor_turn_vectors（書く前の確かめ）: ${error.message}`);
    for (const r of (data ?? []) as Array<{ source_key: string }>) exist.add(r.source_key);
  }
  write = write.filter((b) => !exist.has(b.row.source_key));
  const emb = countEmbeddings();
  const vecs: Array<number[] | null> = [];
  for (let i = 0; i < write.length; i += 100) vecs.push(...(await embedA3(write.slice(i, i + 100).map((b) => a3EmbedInputOf(b.row.situation)))));
  const rows = write.flatMap((b, i) => (vecs[i] ? [{ ...b.row, embedding: vecs[i] as number[] }] : []));
  const bad = rows.map((r) => a3RowGuardOf(r)).filter((x): x is string => !!x);
  if (bad.length) throw new Error(`守りの外の行 ${bad.length}（1行も書かない・${tallyLine(a3TallyOf(bad, (x) => x))}）`);
  let written = 0, failed = 0;
  for (let i = 0; i < rows.length; i += 200) {
    // 同じ鍵の行があれば何もしない（ignoreDuplicates＝ON CONFLICT DO NOTHING・本線の行を上書きしない）。片割れのサロゲートは本番の flush と同じ正本で外す（埋め込みの数の配列は触らない）
    const { data, error } = await sb.from("conductor_turn_vectors").upsert(rows.slice(i, i + 200).map((r) => ({ ...stripLoneSurrogates(r), embedding: JSON.stringify(r.embedding) })), { onConflict: "source_key", ignoreDuplicates: true }).select("source_key");
    if (error) { failed++; console.log(`  束 ${i / 200 + 1}: 失敗（${error.message.slice(0, 100)}）`); continue; }
    written += (data ?? []).length;
  }
  const { count: total } = await sb.from("conductor_turn_vectors").select("source_key", { count: "exact", head: true });
  const { count: a3After } = await sb.from("conductor_turn_vectors").select("source_key", { count: "exact", head: true }).not(TURN_ROW_JSON_PATH, "is", null);
  const usd = embedUsdOf(emb.tokens());
  console.log(`書いた ${written}行（計画 ${planJ.plan.length}・計画に無く作れた ${m.notPlanned}・計画にあるが作れない ${m.gone}・もう表にある ${exist.size}・埋め込みが無い ${write.length - rows.length}${failed ? `・失敗した束 ${failed}` : ""}）・表の全部 ${total ?? "?"}行（前 ${tableAll.length}）・A3 の行 ${a3After ?? "?"}・埋め込み ${emb.calls()}回 ${emb.tokens()} トークン ${usd.toFixed(5)}（失敗 ${emb.failed()}）`);
  Object.assign(out, { apply: { plan: planJ.plan.length, notPlanned: m.notPlanned, gone: m.gone, existing: exist.size, noEmbedding: write.length - rows.length, written, failedBatches: failed, tableAfter: total ?? null, a3After: a3After ?? null, embed: { calls: emb.calls(), tokens: emb.tokens(), usd, failed: emb.failed() } } });
  writeFileSync(join(dir, `${day}-a3.json`), JSON.stringify(out, null, 1));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
