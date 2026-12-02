// scripts/audit-time-map.ts — 時間の地図を試験の写しで数える（作業員L 2代目・2026-12-02・統括役の頼み・ファイルだけ読む・LLM なし・DB なし・晩の仕事）
//   番（試験の問題＝お客様の今の通の時点）ごとに、予定表の材料（入居の時期・約束の期日・内覧の日・管理会社の休み）を葉に分けて数える。
//   入居の時期は本番と同じ読み（app/lib/move-in-line の moveInFor・登録の条件 pc.move_in_time と、その番より前のお客様の通）。
//   約束は promise-drop-watch の openPromisesWithDue（その番より前のこちらの手打ちの文・AIX の記録・送った物件）。内覧は写しの台帳 viewings（取り消しは外す）。
//   数え方は scripts/lib/time-map-leaves.ts。お客様の文は出さない（数と問題の id だけ）。
//   --write: <exam-cache>/time-map.json（gaps は gap-intake・morning は朝の1枚が読む）
//   --qd: 物差しの値だけ quality_daily に（time_map:*・夜だけ・統括役の決め 12/02）
// 実行: npx tsx [--env-file=.env.local] scripts/audit-time-map.ts [--cwd=<exam-night>] [--write] [--qd]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { moveInFor } from "../app/lib/move-in-line";
import { openPromisesWithDue, type PdMsg, type PdAix, type PdSent } from "../app/lib/promise-drop-watch";
import { examCacheRoot } from "./lib/llm-cassette";
import { timeLeavesOf, timeTallyOf, timeGapsOf, timeMorningLine, timeQualityRows, TIME_LEAF_JA, type TimeTurn } from "./lib/time-map-leaves";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type LRow = { ago?: number; row?: Record<string, unknown> };
type Prob = { id: string; conv: string; at: string; pc?: { move_in_time?: string | null } | null; context?: Array<{ s: string; t: string | null; aix?: boolean; ago: number }>; ledger?: Record<string, LRow[]> | null };
const cwd = arg("cwd", process.cwd());
const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8")) as unknown;
const probs = (Array.isArray(raw) ? raw : ((raw as { problems?: unknown[] }).problems ?? Object.values(raw as object))) as Prob[];
const jstYmd = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

const turns: TimeTurn[] = [];
for (const p of probs) {
  if (!p?.at || !p.conv) continue;
  const atMs = Date.parse(p.at);
  const msgs: PdMsg[] = (p.context ?? []).map((m) => ({ sender: m.s === "customer" ? "customer" : "staff", text: m.t ?? null, created_at: new Date(atMs - m.ago * 60_000).toISOString(), is_aix_generated: !!m.aix }));
  const before = (r: LRow) => { const c = r.row?.created_at; return typeof c !== "string" || Date.parse(c) <= atMs; };
  const aix: PdAix[] = (p.ledger?.aix_usage_logs ?? []).filter(before).map((r) => ({ aix_type: (r.row?.aix_type as string | null) ?? null, sent_at: (r.row?.sent_at as string | null) ?? null, created_at: String(r.row?.created_at ?? "") }));
  const sent: PdSent[] = (p.ledger?.sent_properties ?? []).filter(before).map((r) => ({ sent_at: (r.row?.sent_at as string | null) ?? (r.row?.created_at as string | null) ?? null }));
  const moveIn = moveInFor({ registered: p.pc?.move_in_time ?? null, customerMsgs: msgs.filter((m) => m.sender === "customer").map((m) => ({ text: m.text, created_at: m.created_at })), nowIso: p.at });
  const promises = openPromisesWithDue({ status: null, msgs, aix, sent }, atMs);
  const viewings = (p.ledger?.viewings ?? []).filter(before).filter((r) => !/cancel/i.test(String(r.row?.status ?? ""))).map((r) => ({ ymd: String(r.row?.viewing_date ?? "").slice(0, 10), time: (r.row?.viewing_time as string | null) ?? null })).filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v.ymd));
  turns.push({ id: p.id, conv: p.conv, leaves: timeLeavesOf({ todayYmd: jstYmd(p.at), moveIn, promises, viewings }) });
}
const t = timeTallyOf(turns);
const day = jstYmd(new Date().toISOString());
const gaps = timeGapsOf(t, day);
const morning = timeMorningLine(t);
console.log(morning);
for (const [k, n] of Object.entries(t.byLeaf).sort((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${TIME_LEAF_JA[k] ?? k}: ${n}`);
for (const g of gaps) console.log(`  穴: ${g.what} ${g.count}（${g.examIds.slice(0, 5).join("・")}）`);
if (process.argv.includes("--write")) { const f = join(examCacheRoot(), "time-map.json"); writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, source: "試験の写し", tally: t, gaps, morning }, null, 1)); console.log(`書いた: ${f}`); }
// 2026-12-02 統括役の決め: 物差しの値だけ quality_daily に書く（time_map:*・他の表には書かない）。--qd の時だけ・夜（JST 22時〜翌9時）だけ
if (process.argv.includes("--qd")) {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (h >= 9 && h < 22) console.log("quality_daily は夜だけ書く（今は昼・書かない）");
  else void (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const rows = timeQualityRows(t, day);
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (error) { console.error(`quality_daily に書けない: ${error.message}`); process.exitCode = 1; } else console.log(`書いた: quality_daily ${rows.length}行（${day}）`);
  })();
}
