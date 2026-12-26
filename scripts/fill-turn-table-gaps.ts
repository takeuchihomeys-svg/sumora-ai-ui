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
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { writeHourOk } from "./lib/auto-forecast";
import { STRATEGY_TURNS_FILE } from "./lib/exam-strategy-fields";
import { GAP_REASON_JA, convIndexOf, embedUsdOf, gapKey, gapPlanOf, gapPositionOf, missingTurnsOf, sendLookupsOf, tallyOf, type GapTurn, type SendLite } from "./lib/turn-table-gaps";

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

  const table = await fetchAllRows<TableRow>((a, b) => sb.from("conductor_turn_vectors").select("source_key, conversation_id, turn_at").order("source_key").range(a, b), { label: "conductor_turn_vectors" });
  const tableKeys = await tableKeysOf(sb, table);
  const ats = table.map((r) => r.turn_at).sort();
  const first = ats[0] ?? null, last = ats[ats.length - 1] ?? null;
  const missing = missingTurnsOf(turns, tableKeys);
  console.log(`全部の記録の番 ${turns.length}・表 ${table.length}行（送信の時刻で合った ${turns.length - missing.length}）・表に無い ${missing.length}（表の最初 ${first?.slice(0, 10) ?? "なし"}・最後 ${last?.slice(0, 10) ?? "なし"}）`);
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
    at: new Date(now).toISOString(), file, turns: turns.length, tableBefore: table.length, missing: missing.length,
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
    const grew = count == null ? null : count - table.length; // 入れた番の正本＝表の行の数の増え（夜の cron と重なれば その分も入る）
    const notBuilt = sum.candidates - sum.skippedExisting - sum.built - sum.skippedApplyDocs; // お客様の発言への一手でない・テストの会話 等（作りの中で外れた）
    const usd = embedUsdOf(emb.tokens());
    console.log(`入れた ${grew ?? "?"}番（作りの数え ${sum.written}）・表の全部 ${count ?? "?"}番（前 ${table.length}）・埋め込み ${emb.calls()}回 ${emb.tokens()} トークン $${usd.toFixed(5)}（失敗 ${emb.failed()}）${sum.failedBatches ? `・失敗した束 ${sum.failedBatches}` : ""}`);
    console.log(`  作りの中で入らなかった: 申込の書類の番 ${sum.skippedApplyDocs}・お客様の発言への一手でない等 ${Math.max(0, notBuilt)}・作ったが埋め込みが無く書けない ${sum.built - sum.written}`);
    Object.assign(out, { fill: sum, notBuilt: Math.max(0, notBuilt), tableAfter: count ?? null, grew, embed: { calls: emb.calls(), tokens: emb.tokens(), usd, failed: emb.failed() } });
  }
  const dir = join(examCacheRoot(), "turn-table-gaps");
  mkdirSync(dir, { recursive: true });
  const day = new Date(now + 9 * H).toISOString().slice(0, 10);
  writeFileSync(join(dir, `${day}${apply ? "" : "-dry"}.json`), JSON.stringify(out, null, 1));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
