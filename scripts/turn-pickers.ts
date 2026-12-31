// scripts/turn-pickers.ts — 台帳 #1736 竹内さんの AIX の番に「押したボタン＋主のピッカー」をつなぐ（LLM 0・本文なし・会話 id は頭8字・DB は読むだけ）
//
// 2026-12-25 作業員W2（統括役 12/25 19:30「#1736 aix_usage_logs.picker_choices を全部の記録の番の表に頭8字＋押した時刻でつなぐ・
//   つながらない数と訳・9/27 より前は『記録なし』・DB は晩」）。純関数と理解の書面は scripts/lib/turn-pickers.ts の頭。
//   --fetch 夜だけ（JST 22時〜翌8時半・全部の行を読む）: aix_usage_logs の全部の行の 種類・主のピッカーの列・picker_choices・時刻 を読み、
//           その場でボタン＋ピッカーの鍵（一覧の名前だけ）に変えて <exam-cache>/turn-pickers/presses.json に置く（文・picker_choices の中身・物件名は置かない）
//   --run   DB 0・LLM 0: 固定の写し（--dir）の turns.jsonl と結び、<dir>/turn-pickers.jsonl（AIX の番ごとの鍵と状態）と
//           <exam-cache>/turn-pickers/join-<写しの名>.json（数え）を書く。A8（道を先に決めてから引く）のボタン＋ピッカーの粒がこれを読む
// 実行: npx tsx --env-file=.env.local scripts/turn-pickers.ts --fetch ／ npx tsx scripts/turn-pickers.ts --run --dir=<固定の写し>
import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { TEST_CONVERSATION_IDS } from "../app/lib/test-conversations";
import { PRESS_MISS_NOTE, TURN_PICK_NOTE, joinTurnPickers, pickJoinSummary, pressRowOf, type JoinTurn, type PressDbRow, type PressRow } from "./lib/turn-pickers";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した・rag-map-compare と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const tpDir = join(cacheRoot(), "turn-pickers");
const PRESS_FILE = join(tpDir, "presses.json");
type PressFile = { at: string; read: number; pcFirst: string | null; rows: PressRow[] };
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);
const jst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

async function fetchPresses(): Promise<void> {
  const now = new Date();
  const h = (now.getUTCHours() + 9) % 24, mi = now.getUTCMinutes();
  // 全部の行を読む＝JST 22時〜翌8時半だけ（営業時間の決まり）
  if (!(h >= 22 || h < 8 || (h === 8 && mi < 30)) && !argv.includes("--force")) throw new Error("JST 22時〜翌8時半だけ（全部の行を読む）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const rows: PressRow[] = [];
  let read = 0;
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("aix_usage_logs").select("id, conversation_id, aix_type, check_pattern, send_mode, app_sub_mode, picker_choices, created_at, sent_at").order("id", { ascending: true }).range(i, i + 999);
    if (error) throw new Error(`aix_usage_logs: ${error.message}`);
    const xs = (data ?? []) as unknown as PressDbRow[];
    read += xs.length;
    for (const x of xs) { const r = pressRowOf(x); if (r) rows.push(r); }
    if (xs.length < 1000) break;
  }
  const pcMs = rows.filter((r) => r.pc).map((r) => r.cMs);
  const pcFirst = pcMs.length ? new Date(Math.min(...pcMs)).toISOString() : null;
  mkdirSync(tpDir, { recursive: true });
  writeFileSync(PRESS_FILE, JSON.stringify({ at: now.toISOString(), read, pcFirst, rows } satisfies PressFile));
  const sent = rows.filter((r) => r.sMs !== null).length;
  console.log(`読んだ ${read}行（手元 ${rows.length}・送った ${sent}・picker_choices あり ${pcMs.length}・最初 ${pcFirst ?? "—"}）→ ${PRESS_FILE}`);
}

function run(): void {
  const dir = arg("dir");
  if (!dir) throw new Error("--dir=<固定の写し> が要る（full-record-pin/<版>-<日>）");
  if (!existsSync(PRESS_FILE)) { console.error(`⛔ 押した記録が手元に無い（${PRESS_FILE}）＝夜に --fetch`); process.exitCode = 1; return; }
  const pf = JSON.parse(readFileSync(PRESS_FILE, "utf8")) as PressFile;
  const turns = readJsonl<JoinTurn>(join(dir, "turns.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string };
  const snapshotMs = Date.parse(summary.at ?? "");
  if (!Number.isFinite(snapshotMs)) throw new Error("summary.json の at が読めない（表を作った時刻）");
  const pcFirstMs = pf.pcFirst ? Date.parse(pf.pcFirst) : Infinity;
  const pin = existsSync(join(dir, "pin.json")) ? (JSON.parse(readFileSync(join(dir, "pin.json"), "utf8")) as { v?: string; files?: Array<{ name: string; fp: string }> }) : null;
  const test = new Set(TEST_CONVERSATION_IDS.map((x) => x.slice(0, 8)));
  const j = joinTurnPickers(turns, pf.rows, { snapshotMs, pcFirstMs, testConvs: test });
  const s = pickJoinSummary(j.picks, pf.rows, j, pcFirstMs);
  writeFileSync(join(dir, "turn-pickers.jsonl"), j.picks.map((p) => JSON.stringify(p)).join("\n") + "\n");
  const outJson = join(tpDir, `join-${basename(dir)}.json`);
  mkdirSync(tpDir, { recursive: true });
  writeFileSync(outJson, JSON.stringify({ at: new Date().toISOString(), table: summary.at, pin: pin?.v ?? null, turnsFp: pin?.files?.find((f) => f.name === "turns.jsonl")?.fp ?? null, presses: pf.at, pcFirst: pf.pcFirst, summary: s }, null, 1));
  const fmt = (m: Record<string, number>, note: Record<string, string>) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${note[k]?.split("（")[0] ?? k} ${v}`).join("・") || "—";
  const L: string[] = [];
  L.push(`# #1736 竹内さんの AIX の番にボタン＋ピッカーをつなぐ（LLM 0・DB 0）表 ${summary.at}（写し ${pin?.v ?? basename(dir)}）・押した記録 ${pf.at} の ${pf.rows.length}行・picker_choices の最初 ${pf.pcFirst ? `${jst(Date.parse(pf.pcFirst))} JST` : "—"}`);
  L.push(`AIX の番 ${s.turns.aix}（範囲の内 ${s.turns.inScope}）: ${fmt(s.turns.byStatus, TURN_PICK_NOTE)}`);
  L.push(`  範囲の内: ${fmt(s.turns.inScopeByStatus, TURN_PICK_NOTE)}`);
  L.push(`  picker_choices の最初より前: ${fmt(s.turns.before, TURN_PICK_NOTE)}`);
  L.push(`  後: ${fmt(s.turns.after, TURN_PICK_NOTE)}`);
  L.push(`  ボタンごと: ${Object.entries(s.turns.byButton).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0)).map(([b, m]) => `${b} ${Object.entries(m).map(([k, v]) => `${k}${v}`).join("/")}`).join("｜")}`);
  L.push(`押した記録 ${s.presses.all}（番の一手につながった ${s.presses.used}）・つながらない訳: ${fmt(s.presses.byMiss, PRESS_MISS_NOTE)}`);
  L.push(`  picker_choices のある行 ${s.presses.pc.all}（つながった ${s.presses.pc.used}）・つながらない訳: ${fmt(s.presses.pc.byMiss, PRESS_MISS_NOTE)}`);
  L.push(`書いた: ${join(dir, "turn-pickers.jsonl")}（${j.picks.length}番）・${outJson}`);
  console.log(L.join("\n"));
}

async function main() {
  if (argv.includes("--fetch")) return fetchPresses();
  if (argv.includes("--run")) return run();
  console.log(`使い方: --fetch（JST 22時〜翌8時半）→ --run --dir=<固定の写し>。手元の押した記録: ${existsSync(PRESS_FILE) ? PRESS_FILE : "無し"}`);
}
main().catch((e) => { console.error(String((e as Error)?.message ?? e)); process.exitCode = 1; });
