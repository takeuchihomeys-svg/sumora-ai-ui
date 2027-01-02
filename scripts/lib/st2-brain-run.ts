// scripts/lib/st2-brain-run.ts — 第2の竹内のブレイン v2（st2-move-v2）を回す（scripts/st2-move-predict.ts --prompt=st2-move-v2 から呼ぶ・v1 の道は通らない）
//
// 2027-01-02 作業員W1（台帳 #2235・統括役 01/02「v2 は同じ晩・同じ 421問・同じ flash で v1 と比べる・線＝符号で v1 より3点以上・悪い場面なし（それ以外の番の数で見る）」）。
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手（頭を読む → v1 と同じ問題の並びと手本（0円の物差し2つ）→ 後ろの材料 → 先を見ない門 → 関所の見込み → --dry なら見込みで終わる →
//      夜だけ: 1つ目で頭を温める → 残りを並べて呼ぶ → 採点 → 最後の行 →（--compare）v1 と同じ問題で比べる →（--write）考えの採点の控えと表）。
//   ② 前提: 問題の分け方（金＝竹内さん本人の番）は台本が v1 と同じ式で渡す（ここで分け直さない）。呼ぶのは st2Send だけ（送り先の関所・先を見ない門・送る文の関所）。
//      考えの深さ high・出力 4000 まで・読めなければ low でもう1回（st2-llm の本物の道）。上限の額は ST2_BUDGET（--max-usd と係の EXAM_MAX_USD の小さい方）。
//      例外: 頭が欠けた・DB が読めない＝呼ばずに止める。続けて5回読めない＝止める（それまでの答えは残す・考えの採点は書かない）。
//   ③ 入れ物: 出す物は数・場面・符号・問題の id だけ（本文は出さない）。--json に行（id・場面・当たり・考えの元の番・使った考え）。
//      考えの採点は「それ以外」の番だけを控え <exam-cache>/st2-brain/thought-score.json に回の名で置き換え、表の hit_n・miss_n は3つの控えの和で書く（--write の時だけ）。
//      立っている AIX の行が出た番（立っている物あり・無し）と出ない番（記録の前）に分けた当たりと v1 との比べも出す（統括役 01/02 19時台・行の数 aixOpen は行ごとに控えへ）。
//   ④ 言い直し: 「v1 と同じ問題・同じ0円の物差しで、頭（決め・考え・AIX の意味）と RAG（竹内さんの近い番・近い決め・場面の割合）を足した v2 が何点上がるかを、
//      考えの元の番とそれ以外に分けて出す」
import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { altPriceOf } from "../../app/lib/llm-price";
import { examCacheRoot } from "./llm-cassette";
import { ST2_NOT_WORK_CS } from "./second-takeuchi-thoughts";
import { assertPriorOnly, baselineOf, pickExamples, type Mask, type St2Problem } from "./st2-move-predict";
import { st2Plan, st2Send, ST2_BUDGET, ST2_REAL_TRANSPORTS } from "./st2-llm";
import { st2GateLine, st2GateTally, st2PoolFor, st2ProviderOf, st2TextBlockReason, st2WhyHeadCounts, ST2_GATE_VERSION, type St2GateTurn } from "./st2-send-gate";
import {
  aixSplitLines, AIX_SPLIT, brainHeadHash, brainRowOf, brainRunLabelOf, brainSceneLines, brainSummaryOf, brainSystemPrompt, brainThoughtAddOf, brainUserPrompt, compareWithV1, emptyDist, likeGateOf, originWhyOf,
  parseBrainAnswer, st2BrainHeadMissing, thoughtTallyLines, thoughtTallyOf, ST2_BRAIN_EFFORT, ST2_BRAIN_MAX_TOKENS, ST2_BRAIN_TIMEOUT_MS, ST2_BRAIN_VERSION,
  type St2BrainAnswer, type St2BrainRow, type St2BrainTail, type St2OriginProblem, type St2V1Row,
} from "./st2-brain";
import { brainLoadLine, loadBrainHead, loadBrainTails, loadOriginIn } from "./st2-brain-load";
import { brainTotalsOf, thoughtColumnsOf, withBrainRun } from "./pick-thought-score";
import { brainScoreLedgerFileOf, readBrainScoreLedger, readExamScoreTotals, readPickScoreTotals } from "./pick-thought-score-run";

type Prob = St2Problem & Record<string, unknown>;
/** st2Send に渡す番の形（この番＝問題・手本の枠＝近い番の関所の形） */
type V2Turn = St2GateTurn & { id: string; at: string; knownAt?: string | null };
export type St2BrainRunIn = {
  problems: number; gold: ReadonlyArray<Prob>; targets: number; skipped: Record<string, number>; answerKb8: ReadonlyMap<string, ReadonlyArray<string>>; labelsNote: string;
  model: string; conc: number; maxCalls: number; maxUsd: number; dry: boolean; write: boolean; json: string | null; compare: string | null; forceDay: boolean; scoreLabel: string | null; mask: Mask;
};
/** 続けて読めない・呼べない回がこの数になったら止める（v1 と同じ） */
const STOP_AFTER_FAILS = 5;
const TOK_PER_CHAR = 0.8;

async function pool<T, R>(items: ReadonlyArray<T>, n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i], i); } }));
  return out;
}

export async function runSt2BrainV2(c: St2BrainRunIn): Promise<void> {
  const to = st2ProviderOf(c.model);
  if (!to) throw new Error(`送り先の分からないモデル: ${c.model}（deepseek-* か gpt-*）`);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const hl = await loadBrainHead(sb);
  const missing = st2BrainHeadMissing(hl.head);
  if (missing.length) throw new Error(`頭が欠けている: ${missing.join("・")}（欠けた頭では呼ばない）`);
  const system = brainSystemPrompt(hl.head);

  // v1 と同じ問題の並びと手本（手本の無い番は v1 も呼ばない＝同じ問題で比べる・0円の物差し2つも v1 と同じ物）
  const exPool = st2PoolFor(c.gold, to, c.mask);
  const all = c.gold.map((p) => ({ p, ex: pickExamples(p, exPool.pool) })).filter((j) => j.ex.length > 0);
  const run = c.maxCalls ? all.slice(0, c.maxCalls) : all;
  console.log(`問題 ${c.problems}｜竹内さん ${c.gold.length}（金）・作り直し待ち ${c.targets}｜外した ${Object.entries(c.skipped).map(([k, v]) => `${k} ${v}`).join("・") || "0"}｜手本0 ${c.gold.length - all.length}｜呼ぶ ${run.length}（金だけ）${c.labelsNote}`);
  console.log(`${ST2_BRAIN_VERSION} の頭: ${system.length}字（${brainHeadHash(hl.head)}）・P0 ${hl.head.p0.length}・考え ${hl.head.thoughts.length}（お客様の番・work を外す）・AIX-META ${hl.head.aix.length}`);

  const origin = await loadOriginIn(sb, hl, c.answerKb8);
  const { tails, stat } = await loadBrainTails(sb, run.map((j) => j.p), c.gold, { concurrency: 4 });
  console.log(brainLoadLine(stat));
  const originOf = new Map(run.map((j) => [j.p.id, originWhyOf(j.p as St2OriginProblem, origin)] as const));
  const originCount = new Map<string, number>();
  for (const w of originOf.values()) if (w) originCount.set(w, (originCount.get(w) ?? 0) + 1);
  console.log(`考えの元の番: ${[...originOf.values()].filter(Boolean).length}/${run.length}（${[...originCount].map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）｜根拠の記録 ${origin.stat.evidence}・問い ${origin.stat.oq}・決め ${origin.stat.kb}・問題を指す問い ${origin.stat.qids}・番を指す問い ${origin.stat.watch}`);

  // 送る文の関所に当たる近い番・近い決めは先に抜く（1つの決めの字で番ごと呼べなくしない・送る時は st2Send が文の全部をもう一度見る）
  let txtLike = 0, txtKb = 0;
  for (const [id, t] of tails) {
    const like = t.like.filter((l) => !st2TextBlockReason(c.mask(`${l.gist} ${l.did} ${l.after ?? ""}`), to));
    const decisions = t.decisions.filter((d) => !st2TextBlockReason(c.mask(`${d.title} ${d.insight}`), to));
    txtLike += t.like.length - like.length; txtKb += t.decisions.length - decisions.length;
    tails.set(id, { ...t, like, decisions });
  }
  console.log(`送る文の関所で先に抜いた: 近い番 ${txtLike}・近い決め ${txtKb}`);
  const probById = new Map(run.map((j) => [j.p.id, j.p] as const));
  const tailOf = (id: string): St2BrainTail => tails.get(id) ?? { like: [], decisions: [], dist: emptyDist(), joined: false };
  // 先を見ない門（呼ぶ前に全部・--dry でも・落ちる形）: 近い番は竹内さんの送信の時刻で・近い決めは作った時刻で
  for (const j of run) {
    const t = tailOf(j.p.id);
    assertPriorOnly(j.p, t.like.map((l) => ({ at: l.at, id: l.ref, knownAt: l.knownAt })));
    assertPriorOnly(j.p, t.decisions.map((d) => ({ at: d.at, id: `kb:${d.id}` })));
  }
  const jobs = run.map((j) => ({ p: j.p as unknown as V2Turn, ex: tailOf(j.p.id).like.map((l) => likeGateOf(l) as V2Turn) }));
  const render = (p: V2Turn, ex: ReadonlyArray<V2Turn>) => {
    const prob = probById.get(p.id);
    if (!prob) throw new Error(`組む問題が無い: ${p.id}`);
    const t = tailOf(p.id), keep = new Set(ex.map((e) => e.id));
    return brainUserPrompt(prob, { ...t, like: t.like.filter((l) => keep.has(l.ref)) }, c.mask);
  };
  const plans = jobs.map((j) => st2Plan<V2Turn>(j, { model: c.model, system, render, mask: c.mask }));
  console.log(st2GateLine(to, st2GateTally(plans, [])));
  const baseOf = new Map(run.map((j) => [j.p.id, { b: baselineOf(j.p, j.ex), n: j.ex.length }] as const));
  const rowOf = (p: Prob, a: St2BrainAnswer | null): St2BrainRow => {
    const t = tailOf(p.id), b = baseOf.get(p.id) ?? { b: { majority: null, nearest: null }, n: 0 };
    return brainRowOf(p, a, b.b, b.n, { origin: originOf.get(p.id) ?? null, joined: t.joined, likeN: t.like.length, kbN: t.decisions.length, aixOpen: t.aix ? t.aix.items.length : null });
  };

  if (c.dry) {
    const ready = plans.flatMap((pl) => (pl.status === "ready" ? [pl] : []));
    const chars = ready.map((pl) => pl.user.length).sort((a, b) => a - b);
    const tot = chars.reduce((a, b) => a + b, 0);
    const pr = altPriceOf(c.model);
    const sysTok = system.length * TOK_PER_CHAR;
    const est = (outTok: number) => (pr ? `$${((tot * TOK_PER_CHAR * pr.in + sysTok * pr.in + Math.max(0, ready.length - 1) * sysTok * pr.read + ready.length * outTok * pr.out) / 1e6).toFixed(2)}` : "値段の表に無い");
    console.log(`問いの字（関所を通った ${ready.length}）: system ${system.length}（前置きのキャッシュ・1回目だけ書く）・user p50 ${chars[Math.floor(chars.length / 2)] ?? 0}・p90 ${chars[Math.floor(chars.length * 0.9)] ?? 0}・合計 ${tot}`);
    console.log(`費用の見込み（${c.model}・夜・1字 ${TOK_PER_CHAR} トークン・出力は考えの字を含む）: 1回 1,500 なら ${est(1500)}｜2,500 なら ${est(2500)}｜上限 ${ST2_BRAIN_MAX_TOKENS} まで全部なら ${est(ST2_BRAIN_MAX_TOKENS)}（切れて low で読み直す回はこの外・上限の額 $${c.maxUsd}）`);
    const dryRows = run.flatMap((j, i) => (plans[i].status === "ready" ? [rowOf(j.p, null)] : []));
    const s = brainSummaryOf(dryRows);
    console.log("0円の物差し（金・関所を通った番・場面ごと・v1 と同じ手本から）:");
    for (const l of brainSceneLines(s)) console.log(l.replace(/｜第2の竹内 [^｜]*/, "").replace(/（読めない \d+）/, ""));
    console.log(`立っている AIX の行（関所を通った番・それ以外）: ${AIX_SPLIT.map((g) => `${g.label} ${dryRows.filter((r) => !r.origin && g.has(r)).length}`).join("・")}`);
    return;
  }

  const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (!(jstHour >= 22 || jstHour < 8) && !c.forceDay) { console.error(`昼（JST ${jstHour}時）は LLM を回さない（22〜8時・--force-day は統括役の許しがある時だけ）`); process.exit(2); }
  if (!ST2_REAL_TRANSPORTS[to]) { console.error(`${to} の道が無い`); process.exit(1); }
  const { setupLlmTest } = await import("./llm-test-harness");
  const h = await setupLlmTest(`st2-move-predict-v2-${to}`);
  const t0 = Date.now();
  try {
    ST2_BUDGET.maxUsd = c.maxUsd;
    let fails = 0, stopped = false, calls = 0;
    const send = async (j: { p: V2Turn; ex: V2Turn[] }) => {
      if (stopped) return null;
      const out = await st2Send<V2Turn, St2BrainAnswer>(j, {
        model: c.model, system, render, mask: c.mask, parse: (text) => parseBrainAnswer(text, hl.thoughtIds),
        maxTokens: ST2_BRAIN_MAX_TOKENS, timeoutMs: ST2_BRAIN_TIMEOUT_MS, action: "script:st2-move-predict", effort: ST2_BRAIN_EFFORT,
      });
      if (out.status === "blocked") return out;
      calls++;
      if (out.value) fails = 0; else if (++fails >= STOP_AFTER_FAILS) { stopped = true; console.error(`続けて ${fails} 回 読めない・呼べない → 止める`); }
      return out;
    };
    // 頭を温める: 関所を通った1つ目を先に1回（前置きのキャッシュを書く）→ 残りを並べて呼ぶ
    const outs: Array<Awaited<ReturnType<typeof send>>> = new Array(jobs.length).fill(null);
    const first = plans.findIndex((pl) => pl.status === "ready");
    if (first >= 0) outs[first] = await send(jobs[first]);
    const rest = jobs.map((j, i) => ({ j, i })).filter((x) => x.i !== first);
    const restOut = await pool(rest, c.conc, (x) => send(x.j));
    rest.forEach((x, k) => { outs[x.i] = restOut[k]; });

    const gate = st2GateTally(outs, []);
    console.log(st2GateLine(to, gate));
    const rows: St2BrainRow[] = [];
    run.forEach((j, i) => { if (plans[i].status !== "ready") return; const o = outs[i]; rows.push(rowOf(j.p, o && o.status === "sent" ? o.value : null)); });
    const s = brainSummaryOf(rows);
    const tally = thoughtTallyOf(rows);
    const inTok = ST2_BUDGET.inTok ?? 0, cacheTok = ST2_BUDGET.cacheTok ?? 0, outTok = ST2_BUDGET.outTok ?? 0;
    console.log(`\n第2の竹内の一手（金 ${rows.length}問・${c.model}・${ST2_BRAIN_VERSION}・考え ${ST2_BRAIN_EFFORT}・呼んだ ${calls}・${Math.round((Date.now() - t0) / 1000)}秒${stopped ? "・途中で止めた" : ""}）`);
    for (const l of brainSceneLines(s)) console.log(l);
    console.log("立っている AIX の行で分ける（それ以外の番）:");
    for (const l of aixSplitLines(rows)) console.log(l);
    for (const l of thoughtTallyLines(tally)) console.log(l);
    console.log(`この回の費用（手元の数え）: $${ST2_BUDGET.spentUsd.toFixed(3)}（呼んだ ${ST2_BUDGET.calls}・上限 $${c.maxUsd}・上限で呼ばなかった ${ST2_BUDGET.over}）｜入力 ${inTok}（キャッシュに当たった ${cacheTok}・${inTok ? Math.round((cacheTok / inTok) * 100) : 0}%）・出力 ${outTok}`);
    let cmp: ReturnType<typeof compareWithV1> | null = null;
    if (c.compare) {
      if (!existsSync(c.compare)) console.log(`v1 と比べる: v1 の控えが無い（${c.compare}）`);
      else {
        const v1 = JSON.parse(readFileSync(c.compare, "utf8")) as { rows?: St2V1Row[]; prompt?: string; model?: string };
        cmp = compareWithV1(v1.rows ?? [], rows);
        console.log(`\nv1（${v1.prompt ?? "?"}・${v1.model ?? "?"}）と同じ問題で比べる（それ以外の番・符号の当たり）:`);
        for (const l of cmp.lines) console.log(l);
        for (const g of AIX_SPLIT) {
          const part = compareWithV1(v1.rows ?? [], rows.filter(g.has));
          console.log(`  ${g.label}: ${(part.lines[part.lines.length - 2] ?? "").replace(/^- 全体: /, "")}`);
        }
      }
    }
    const label = c.scoreLabel || brainRunLabelOf(c.model);
    if (c.json) {
      mkdirSync(dirname(c.json), { recursive: true });
      writeFileSync(c.json, JSON.stringify({
        at: new Date().toISOString(), model: c.model, prompt: ST2_BRAIN_VERSION, effort: ST2_BRAIN_EFFORT, head: brainHeadHash(hl.head), label,
        counts: { problems: c.problems, gold: c.gold.length, calls, stopped }, load: stat, originStat: origin.stat,
        gate: { version: ST2_GATE_VERSION, to, send: gate.send, blocked: st2WhyHeadCounts(gate.blocked), exDropped: st2WhyHeadCounts(gate.exDropped) },
        cost: { usd: ST2_BUDGET.spentUsd, calls: ST2_BUDGET.calls, over: ST2_BUDGET.over, inTok, cacheTok, outTok },
        other: s.other, origin: s.origin, all: s.all, tally, compare: cmp ? { v1Rows: cmp.common, scenes: cmp.scenes } : null, rows,
      }, null, 1));
      console.log(`控え: ${c.json}`);
    }
    if (c.write) {
      if (stopped || ST2_BUDGET.over > 0) console.log("考えの採点: 書かない（途中で止めた・上限で呼ばなかった番がある＝数が欠ける）");
      else {
        const root = examCacheRoot();
        const next = withBrainRun(readBrainScoreLedger(root), label, { at: new Date().toISOString(), model: c.model, prompt: ST2_BRAIN_VERSION, n: rows.length, add: brainThoughtAddOf(tally) });
        const { data: cur, error } = await sb.from("takeuchi_thoughts").select("id, hit_n, miss_n").not("scenes", "cs", ST2_NOT_WORK_CS).limit(500);
        if (error) throw new Error(`takeuchi_thoughts が読めない: ${error.message}`);
        const cols = thoughtColumnsOf(readPickScoreTotals(root), readExamScoreTotals(root), (cur ?? []) as Array<{ id: string; hit_n: number | null; miss_n: number | null }>, brainTotalsOf(next));
        const at = new Date().toISOString();
        for (const r of cols.rows) {
          const { error: e } = await sb.from("takeuchi_thoughts").update({ hit_n: r.hit_n, miss_n: r.miss_n, last_scored_at: at }).eq("id", r.id);
          if (e) throw new Error(`takeuchi_thoughts に書けない（${r.id}）: ${e.message}`);
        }
        const file = brainScoreLedgerFileOf(root);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(next, null, 1));
        console.log(`考えの採点（3つ目の元・それ以外の番だけ）: 回 ${label}・表 ${cols.rows.length}行（同じ ${cols.same}・表に無い ${cols.unknown.length}）・控え ${file}`);
      }
    }
  } finally {
    await h.finish();
  }
}
