// scripts/route-fit-night.ts — #2003 L2 4段目の答え（meta.route_fit）の晩の数え（読むだけ・LLM 0・書くのは手元のファイルだけ・quality_daily に書かない）
//
// 2026-12-31 6時台 作業員W1（台帳 #2003・統括役 12/31 5時台の決め 1〜4）: 数えの正本は scripts/lib/route-fit-night.ts（純関数）。
//   この台本は、試験の答案の行と、元の番（問題の会話と時刻）の近い番の表の行（その番の駅と実際の次の駅）をつないで渡すだけ。
//   近い番の表は本線の行だけ（型の札 turn・scripts/lib/turn-row-kind）・問題の時刻の前後 2分の中で一番近い行（routeFitTurnOf・scripts/exam-pick-turns と同じ線）。
//   段を見せた番の問題だけ表を読む（1問1回・同じ問題の繰り返しの答案は前の読みを使う）。読めなかった問いは数を出す（静かに「元の番なし」にしない）。
//   22〜8時は problems.json を触らない決まり（統括役）なので、その時間は表を読む形では回さない（--no-db は答案だけで数える＝② は全部「元の番なし」）。
//   出口: <exam-cache>/route-fit-night/<label>.txt と .json（番の id は問題の番号だけ・駅の id だけ・本文と会話 id は書かない）
//
// 実行（鍵のある env・8時の後）:
//   npx tsx --env-file=<鍵のある env> scripts/route-fit-night.ts --label=rt-on-1231 [--results=<答案の置き場>] [--problems=<problems.json>] [--no-db]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { TURN_ROW_SELECT } from "./lib/turn-row-kind";
import { routeFitAnswerOf, routeFitCaseOf, routeFitNightLine, routeFitNightOf, routeFitTurnOf, ROUTE_FIT_TURN_NEAR_MS, type RouteFitNightRow, type RouteFitTurnRow } from "./lib/route-fit-night";

const arg = (k: string): string | null => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const has = (k: string): boolean => process.argv.includes(`--${k}`);
type Turn = Pick<RouteFitNightRow, "found" | "cur" | "next">;
const NO_TURN: Turn = { found: false, cur: null, next: null };

/** 元の番の近い番の表の行を読む（会話の id と時刻で・前後 2分）。読めない時は err（数えに出す） */
async function turnOf(sb: SupabaseClient, conv: string, at: string): Promise<Turn & { err?: string }> {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return NO_TURN;
  const { data, error } = await sb.from("conductor_turn_vectors").select(`turn_at, route_node, later:direction_detail->later, ${TURN_ROW_SELECT}`)
    .eq("conversation_id", conv).gte("turn_at", new Date(t - ROUTE_FIT_TURN_NEAR_MS).toISOString()).lte("turn_at", new Date(t + ROUTE_FIT_TURN_NEAR_MS).toISOString()).order("turn_at");
  if (error || !data) return { ...NO_TURN, err: String(error?.code ?? "no_data") };
  return routeFitTurnOf(data as unknown as RouteFitTurnRow[], t);
}

async function main(): Promise<void> {
  const label = arg("label");
  if (!label || !/^[\w.-]+$/.test(label)) throw new Error("--label=<答案の名札>（英数と . - _ だけ）が要る");
  const noDb = has("no-db");
  const h = (new Date().getUTCHours() + 9) % 24; // 日本の時（UTC+9・夏時間なし）
  if (!noDb && (h >= 22 || h < 8)) throw new Error("22〜8時は problems.json を触らない決まり（統括役）＝8時の後に回す（--no-db なら答案だけで数える）");
  const file = join(resolve(arg("results") ?? "scripts/brain-exam/results"), `${label}.jsonl`);
  if (!existsSync(file)) throw new Error(`答案が無い: ${label}.jsonl`);
  let bad = 0;
  const answers = readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).flatMap((l) => {
    try { const a = routeFitAnswerOf(JSON.parse(l)); if (a) return [a]; } catch { /* 下で数える */ }
    bad++; return [];
  });
  const rows: RouteFitNightRow[] = [];
  const db = { asked: 0, err: 0, noProblem: 0, codes: new Map<string, number>() };
  if (noDb) {
    for (const a of answers) rows.push({ ...a, ...NO_TURN });
  } else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file）");
    const sb = createClient(url, key, { auth: { persistSession: false } });
    const probs = JSON.parse(readFileSync(resolve(arg("problems") ?? "scripts/brain-exam/problems.json"), "utf8")) as unknown;
    const list = (Array.isArray(probs) ? probs : []) as Array<{ id?: unknown; conv?: unknown; at?: unknown }>;
    const byId = new Map(list.filter((p) => p && typeof p.id === "string").map((p) => [p.id as string, p]));
    const seen = new Map<string, Turn>();
    for (const a of answers) {
      if (routeFitCaseOf(a).k === "no_seg") { rows.push({ ...a, ...NO_TURN }); continue; }
      let turn = seen.get(a.id);
      if (!turn) {
        const p = byId.get(a.id);
        if (!p || typeof p.conv !== "string" || typeof p.at !== "string") { db.noProblem++; turn = NO_TURN; }
        else {
          db.asked++;
          const r = await turnOf(sb, p.conv, p.at);
          if (r.err) { db.err++; db.codes.set(r.err, (db.codes.get(r.err) ?? 0) + 1); }
          turn = { found: r.found, cur: r.cur, next: r.next };
        }
        seen.set(a.id, turn);
      }
      rows.push({ ...a, ...turn });
    }
  }
  const s = routeFitNightOf(rows);
  const codes = [...db.codes].map(([c, n]) => `${c} ${n}`).join("・");
  const head = `答案 ${answers.length}行（読めない行 ${bad}）・${noDb ? "表を読まない（--no-db）" : `元の番の表の問い ${db.asked}（読めない ${db.err}${codes ? `＝${codes}` : ""}）・問題に無い ${db.noProblem}`}`;
  const line = `${routeFitNightLine(label, s)}\n${head}`;
  console.log(line);
  const dir = join(examCacheRoot(), "route-fit-night");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${label}.txt`), `${line}\n`);
  writeFileSync(join(dir, `${label}.json`), JSON.stringify({
    label, noDb, bad, db: { asked: db.asked, err: db.err, noProblem: db.noProblem, codes: Object.fromEntries(db.codes) }, counts: s,
    rows: rows.map((r) => { const c = routeFitCaseOf(r); return { id: r.id, case: c.k, via: c.k === "to" ? c.via : null, cur: r.cur, next: r.next, found: r.found }; }),
  }));
  console.log(`手元のファイル: <exam-cache>/route-fit-night/${label}.txt・.json（quality_daily には書かない）`);
  if (!noDb && db.asked > 0 && db.err === db.asked) throw new Error("元の番の表が1つも読めなかった（鍵・権限を見る）");
}

if (process.argv[1] && /route-fit-night\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().then(() => { process.exitCode = 0; }).catch((e) => { console.error(`[route-fit-night] ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
}
