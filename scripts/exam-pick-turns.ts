// scripts/exam-pick-turns.ts — 新しく足す試験の問題を竹内さんの全部の番から場面・近さで選び、brain-exam-add --add-batch の形で書く（台帳 #1835 ②・KB 2c377b1d）
//   LLM 0・埋め込み 0（近さは表に入っている embedding_v2 を本番と同じ RPC match_conductor_focus で引く）・DB は読むだけ・spec.json と problems.json は書かない
//   部品と決まり（形・前提・入れ物・門の訳）は scripts/lib/exam-pick-turns.ts の頭の注
// 2026-12-26 作業員W2（竹内さん 12/26 14時台「問題集を足すのところ、データちゃんと今まで竹内送ってるやつを見たらいいんじゃない？」・統括役 16:46）
// 使い方:
//   場面で: npx tsx --env-file=.env.local scripts/exam-pick-turns.ts --scene=cost,question [--route-type=cost_question] [--n=20] [--per-conv=1] --tag=<名前>
//   近さで: … --near=q123,q456（試験の問題の番を種に）| --near=msg:<送信の id>（表の番を種に）[--max-distance=0.25] [--scene=…]
//   決め:   --decision="<頭8字>|<決めの言葉>"（既定 2c377b1d＝この道具の決め。スイッチや第2の竹内の考えを試す時はその決め）
//   書く所: --out=<file>（既定 <exam-cache>/exam-pick/<tag>-<JST の日>.json）
//   足す:   npx tsx --env-file=.env.local scripts/brain-exam-add.ts --add-batch=<out>（決めの門・作戦の門・申込の書類の手前で切る・伏せる はそこで通る）
//   下見:   既定で足す入口と同じ門を書かずに通し（＋伏せた後の個人の値）、通る物だけ書く。--no-check で外す（会話の写しを読まない・速い）
//   出すのは数だけ（会話の id・本文・名前は出さない）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { isTestConversation } from "../app/lib/test-conversations";
import { convIndexOf, gapKey } from "./lib/turn-table-gaps";
import { FULL_RECORD_TURNS_FILE, readNowButtonActs, solveKeyOf, withNowButtonActs } from "./lib/full-record-solve";
import { tallyReasons } from "./lib/realmiss-table";
import type { ExamSpec } from "./brain-exam-add";
import { PICK_N_MAX, PICK_TAG, acceptOfAct, custAtApproxMs, decisionArgOf, parsePickTurnLines, parseSeeds, pickOrder, pickSkipOf, specOfPick, specProblemOf, type PickCand, type PickTurn } from "./lib/exam-pick-turns";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const setOf = (s: string) => new Set(s.split(",").map((x) => x.trim()).filter(Boolean));
const SPEC_FILE = "scripts/brain-exam/spec.json";
const FAR_FUTURE = "2999-01-01T00:00:00Z";
/** お客様の時刻（読んだ物）と表の見込み（at − quietH・0.1h 刻み）のずれの上限 */
const CUST_AT_TOL_MS = 6 * 60_000;

type SeedRow = { source_key: string; conversation_id: string; turn_at: string; embedding_v2: string | null };
type Hit = { source_key: string; distance: number; turn_at: string | null };

/** 種の番の表の行（embedding_v2 を持つ物だけ）。q<番号> は試験の問題の会話とお客様の時刻（±2分）で表の行を引く */
async function seedRowsOf(sb: SupabaseClient, raw: string, spec: ReadonlyArray<{ id: string; conv: string; at: string }>): Promise<{ rows: SeedRow[]; bad: string[] }> {
  const { seeds, bad } = parseSeeds(raw);
  const rows: SeedRow[] = [];
  for (const s of seeds) {
    if (s.kind === "msg") {
      const { data, error } = await sb.from("conductor_turn_vectors").select("source_key, conversation_id, turn_at, embedding_v2").eq("source_key", s.key).maybeSingle();
      if (error) throw new Error(`種 ${s.key.slice(0, 12)}: ${error.message}`);
      const r = data as SeedRow | null;
      if (r?.embedding_v2) rows.push(r); else bad.push(`${s.key.slice(0, 12)}: 表に無い・近さの元が無い`);
      continue;
    }
    const p = spec.find((x) => x.id === s.id);
    if (!p) { bad.push(`${s.id}: 試験に無い`); continue; }
    const t = Date.parse(p.at);
    const near = await fetchAllRows<SeedRow>((a, b) => sb.from("conductor_turn_vectors").select("source_key, conversation_id, turn_at, embedding_v2")
      .eq("conversation_id", p.conv).gte("turn_at", new Date(t - 120_000).toISOString()).lte("turn_at", new Date(t + 120_000).toISOString()).order("turn_at").range(a, b), { label: `種 ${s.id}` });
    const best = near.filter((r) => r.embedding_v2).sort((a, b) => Math.abs(Date.parse(a.turn_at) - t) - Math.abs(Date.parse(b.turn_at) - t))[0];
    if (best) rows.push(best); else bad.push(`${s.id}: その番が表に無い（竹内さんの番でない・まだ入っていない）`);
  }
  return { rows, bad };
}

/** 種ごとに本番と同じ RPC で近い竹内さんの番を引く（種の会話は外す）→ 送信の時刻で全部の記録の番に当てる。距離は種の中で一番近い物 */
async function nearOf(sb: SupabaseClient, seeds: ReadonlyArray<SeedRow>, turns: ReadonlyArray<PickTurn>, o: { maxDistance: number; k: number }): Promise<{ distanceOf: Map<string, number>; hits: number; joined: number }> {
  const all = new Map<string, Hit>();
  for (const s of seeds) {
    const { data, error } = await sb.rpc("match_conductor_focus", {
      query_embedding: s.embedding_v2, p_before: FAR_FUTURE, p_exclude_conv: s.conversation_id, p_exclude_pc: null,
      match_count: o.k, max_distance: o.maxDistance, p_writer: "takeuchi",
    });
    if (error) throw new Error(`match_conductor_focus: ${error.message}`);
    for (const h of (data ?? []) as Hit[]) { const prev = all.get(h.source_key); if (!prev || h.distance < prev.distance) all.set(h.source_key, h); }
  }
  const ids = [...all.keys()].filter((k) => k.startsWith("msg:")).map((k) => k.slice(4));
  const sendOf = new Map<string, { conversation_id: string; created_at: string }>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, created_at").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(`messages: ${error.message}`);
    for (const m of (data ?? []) as Array<{ id: string; conversation_id: string; created_at: string }>) sendOf.set(`msg:${m.id}`, m);
  }
  const turnByGap = new Map<string, PickTurn>();
  for (const t of turns) { const k = gapKey(t.conv, t.at); if (k) turnByGap.set(k, t); }
  const distanceOf = new Map<string, number>();
  for (const [key, h] of all) {
    const m = sendOf.get(key); if (!m) continue;
    const t = turnByGap.get(gapKey(m.conversation_id, m.created_at) ?? ""); if (!t) continue;
    const tk = solveKeyOf(t), prev = distanceOf.get(tk);
    if (prev == null || h.distance < prev) distanceOf.set(tk, h.distance);
  }
  return { distanceOf, hits: all.size, joined: distanceOf.size };
}

/** その番のお客様の最後の通の時刻（竹内さんの最初の送信より前・時刻だけ読む） */
async function custAtRead(sb: SupabaseClient, fullConv: string, sendAt: string): Promise<string | null> {
  const { data, error } = await sb.from("messages").select("created_at").eq("conversation_id", fullConv).eq("sender", "customer")
    .lt("created_at", new Date(Date.parse(sendAt)).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle(); // 一番新しい1通だけ（切り捨ての読みではない）
  if (error) throw new Error(`messages: ${error.message}`);
  return (data as { created_at: string } | null)?.created_at ?? null;
}

/**
 * 足す入口の下見の関数（brain-exam-add --add-batch の addBatch と同じ順の門・書かない）。止まる時は訳の頭（数えるための短い字）を返す。
 *   addBatch に無い1つ: 伏せた後に個人の値が残る問題は書かない（realmiss-table-build と同じ problemPiiLeft・名前は会話の表示名）
 */
async function addPathCheckOf(sb: SupabaseClient, root: string): Promise<(s: Omit<ExamSpec, "id">, spec: ReadonlyArray<{ conv: string; at: string }>) => Promise<string | null>> {
  const { buildProblem } = await import("./brain-exam-add"); // 台本の入口（require.main）は走らない
  const { decisionGateRefusal } = await import("./lib/exam-problem-decisions-server");
  const { loadStrategyIndex, strategyGateRefusal, STRATEGY_TURNS_FILE } = await import("./lib/exam-strategy-fields");
  const { problemPiiLeft } = await import("./lib/realmiss-table");
  const strategyLoaded = loadStrategyIndex(STRATEGY_TURNS_FILE(root));
  return async (s, spec) => {
    if (await decisionGateRefusal(sb, s as never)) return "足す入口: 決めの欄の門";
    if (strategyGateRefusal(s, strategyLoaded)) return "足す入口: 作戦の欄の門";
    if (spec.some((x) => x.conv === s.conv && Math.abs(Date.parse(x.at) - Date.parse(s.at)) < 60_000)) return "足す入口: もう入っている";
    const b = await buildProblem({ ...s, id: "q000" } as ExamSpec);
    if (typeof b === "string") return `足す入口: ${b.startsWith("申込の門") ? "申込の門" : b.slice(0, 24)}`;
    const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", s.conv).maybeSingle();
    const raw = String((conv as { customer_name?: string | null } | null)?.customer_name ?? "");
    return problemPiiLeft(b as never, [raw, ...raw.split(/[\s　]+/)]) ? "足す入口: 伏せた後に個人の値が残る" : null;
  };
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const tag = arg("tag").trim();
  if (!/^[\w぀-ヿ一-鿿ー:-]{1,40}$/.test(tag)) throw new Error("--tag=<名前>（40字まで・空白なし）が要る＝足した問題の札「表から:<名前>」");
  const n = Math.min(PICK_N_MAX, Math.max(1, Number(arg("n", "20")) || 20));
  const perConv = Math.max(1, Number(arg("per-conv", "1")) || 1);
  const maxDistance = Math.min(0.5, Math.max(0.05, Number(arg("max-distance", "0.25")) || 0.25));
  const decision = decisionArgOf(arg("decision"));
  if ("why" in decision) throw new Error(`--decision: ${decision.why}`);
  const root = examCacheRoot();
  const tf = FULL_RECORD_TURNS_FILE(root);
  if (!existsSync(tf)) throw new Error(`全部の記録の番の表が無い（${tf}・scripts/full-record-turns.ts を先に）`);
  const parsed = parsePickTurnLines(readFileSync(tf, "utf8"));
  const nb = readNowButtonActs(root);
  const turns = nb.at ? (withNowButtonActs(parsed.turns, nb.by).turns as PickTurn[]) : parsed.turns;
  const spec = existsSync(SPEC_FILE) ? (JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<{ id: string; conv: string; at: string }>) : [];
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const convIds = await fetchAllRows<{ id: string }>((a, b) => sb.from("conversations").select("id").order("id").range(a, b), { label: "conversations" });
  const convIdx = convIndexOf(convIds.map((r) => r.id));

  let near: Awaited<ReturnType<typeof nearOf>> | null = null, seedBad: string[] = [], seedN = 0;
  if (arg("near")) {
    const s = await seedRowsOf(sb, arg("near"), spec);
    seedBad = s.bad; seedN = s.rows.length;
    if (!s.rows.length) throw new Error(`近さの種が1つも読めない: ${s.bad.join("／")}`);
    near = await nearOf(sb, s.rows, turns, { maxDistance, k: Math.min(400, Math.max(80, n * 4)) });
  }
  const gate = {
    fullConvOf: (c8: string) => convIdx.get(c8), isTest: isTestConversation,
    scenes: arg("scene") ? setOf(arg("scene")) : null, routeTypes: arg("route-type") ? setOf(arg("route-type")) : null,
    existing: spec, distanceOf: near?.distanceOf ?? null,
  };
  const skipped: string[] = [], cands: PickCand[] = [];
  for (const t of turns) {
    const why = pickSkipOf(t, gate);
    if (why) { skipped.push(why); continue; }
    const k = solveKeyOf(t);
    cands.push({ t, key: k, conv: t.conv, at: t.at, scene: String(t.scene ?? "なし"), code: (acceptOfAct(t.act) ?? ["?"])[0], distance: near ? near.distanceOf.get(k) ?? null : null });
  }
  const order = pickOrder(cands, cands.length, perConv); // 並べは全部（作れない番を飛ばして n まで取る）
  const out: unknown[] = [], late: string[] = [];
  const seedLabel = arg("near").split(",").map((x) => x.trim().slice(0, 12)).join(",");
  // 足す入口の下見（既定 on・--no-check で外す）: brain-exam-add --add-batch と同じ門（決めの欄・作戦の欄・もう入っている・buildProblem＝申込の門・申込の書類の手前で切る・伏せる）に
  //   realmiss と同じ「伏せた後に個人の値が残らないか」を足して、通る物だけ書く（書いた物はそのまま足せる・書かないので spec は変わらない）
  const check = !argv.includes("--no-check") ? await addPathCheckOf(sb, root) : null;
  for (const c of order) {
    if (out.length >= n) break;
    const full = convIdx.get(c.conv.slice(0, 8).toLowerCase())!;
    // お客様の時刻は近さの番も同じ読み（送信の前の最後のお客様の通）＝作戦の門（turnForProblem の at − quietH）と同じ物差し。表の turn_at は番のまとまりの作りで違う事がある（12/26 の試しで 9番に1つ）
    const custAt = await custAtRead(sb, full, c.t.at);
    if (!custAt) { late.push("お客様の通が読めない"); continue; }
    if (Math.abs(Date.parse(custAt) - custAtApproxMs(c.t)) > CUST_AT_TOL_MS) { late.push("お客様の時刻が表と合わない（6分を超える）"); continue; }
    const s = specOfPick(c, { fullConv: full, custAt: new Date(Date.parse(custAt)).toISOString(), tag, decision, seed: near ? seedLabel : null });
    const bad = specProblemOf(s, c.t.at) ?? (check ? await check(s, spec) : null);
    if (bad) { late.push(bad); continue; }
    out.push(s);
  }
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const file = arg("out") || join(root, "exam-pick", `${tag}-${day}.json`);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(out, null, 1));

  const count = (xs: ReadonlyArray<string>) => tallyReasons(xs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  const picked = out as Array<{ accept: string[]; tags: string[] }>;
  console.log(`全部の記録の番 ${turns.length}（崩れた行 ${parsed.bad}・今のボタンの印 ${nb.at ? `${nb.by.size}番` : "無し＝元の一手"}）・試験の問題 ${spec.length}`);
  if (near) console.log(`近さ: 種 ${seedN}${seedBad.length ? `（読めない ${seedBad.length}: ${seedBad.join("／")}）` : ""}・線 ${maxDistance}・引いた番 ${near.hits}・全部の記録に当たった ${near.joined}`);
  console.log(`門を通った ${cands.length}・外した ${skipped.length}（${count(skipped)}）`);
  console.log(`足す形 ${out.length}/${n}${late.length ? `・作れなかった ${late.length}（${count(late)}）` : ""}`);
  console.log(`  正解の符号: ${count(picked.map((p) => p.accept[0]))}`);
  console.log(`  場面: ${count(picked.map((p) => p.tags.find((x) => x.startsWith("場面:"))?.slice(3) ?? "なし"))}`);
  console.log(`書いた: ${file}（札「${PICK_TAG}:${tag}」）`);
  console.log(`足す: npx tsx --env-file=.env.local scripts/brain-exam-add.ts --add-batch=${file}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
