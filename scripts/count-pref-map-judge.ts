// scripts/count-pref-map-judge.ts — 送る物件の判定と🌟の物差し（毎日の数え・作業員L2・2026-12-09・pref_map ⑤の前に）
//
// 作業員C の設計「お客様のこだわりの地図（condition_tiers.pref_map）」⑤: 判定は決定論のまま地図を読む（must の外れだけ外す候補・second/unsure の外れでは保留にしない）。
//   効いたかを見る物差しを先に置く（足す前に測る）:
//   ① 保留（verdict=hold）なのにスタッフが送った件（sent_at あり）＝保留が強すぎる（30日で 24行・12会話・うち築年数 10行・5会話＝C の数え）
//   ② 🌟（recommended）なのに送らなかった件（sent_at なし・期限切れでない・作ってから1日以上）＝🌟の並べが外れ
//   保留の理由は HOLD_REASON_CODES（と _NG の札）で分ける。理由の札が無い保留は「点が低い」。
// DB は読むだけ（LLM なし）。重い読み（30日の property_pickups）なので 22時〜9時に回す。
// 使い方: npx tsx --env-file=.env.local scripts/count-pref-map-judge.ts [--days=30] [--line] [--samples=5]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { HOLD_REASON_CODES } from "../app/lib/property-brain";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const days = Number(arg("days") ?? 30) || 30;
const samplesN = Number(arg("samples") ?? 5) || 5;
const lineOnly = process.argv.includes("--line");

type Row = { id: number; created_at: string; conversation_id: string | null; property_customer_id: string | null; verdict: string | null; recommended: boolean | null; sent_at: string | null; expired_at: string | null; reason_codes: string[] | null; property_name: string | null; room_no: string | null };

/** 保留の理由の札（判定の hold の札・_NG の札） */
export function holdReasonsOf(codes: ReadonlyArray<string> | null | undefined): string[] {
  const r = (codes ?? []).filter((c) => HOLD_REASON_CODES.has(c) || /^(?:IMAGE|EQUIP|CONDITION)_.*_NG$/.test(c) || c === "ROOM_JO_SOFT_NG" || c === "ROOM_JO_IMG_NG" || c === "LDK_JO_NG" || c === "ALREADY_SENT_SAME_ROOM");
  return r.length ? r : ["点が低い（理由の札なし）"];
}

(async () => {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const rows: Row[] = [];
  for (let f = 0; f < 100000; f += 1000) {
    const { data, error } = await db.from("property_pickups").select("id, created_at, conversation_id, property_customer_id, verdict, recommended, sent_at, expired_at, reason_codes, property_name, room_no")
      .gte("created_at", since).not("batch_id", "like", "YUMA_%").order("id").range(f, f + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const holdSent = rows.filter((r) => r.verdict === "hold" && r.sent_at);
  const holdAll = rows.filter((r) => r.verdict === "hold");
  const starUnsent = rows.filter((r) => r.recommended && !r.sent_at && !r.expired_at && r.created_at < dayAgo);
  const starAll = rows.filter((r) => r.recommended);
  const by: Record<string, { rows: number; convs: Set<string>; samples: string[] }> = {};
  for (const r of holdSent) for (const c of holdReasonsOf(r.reason_codes)) {
    const b = (by[c] ??= { rows: 0, convs: new Set(), samples: [] });
    b.rows++;
    if (r.conversation_id) b.convs.add(r.conversation_id.slice(0, 8));
    if (b.samples.length < samplesN) b.samples.push(`${(r.conversation_id ?? "-").slice(0, 8)}#${r.id}`);
  }
  const conv = (xs: Row[]) => new Set(xs.map((r) => r.conversation_id).filter(Boolean)).size;
  const top = Object.entries(by).sort((a, b) => b[1].rows - a[1].rows);
  const line = `送る物件の判定（${days}日）: 保留なのに送った ${holdSent.length}行・${conv(holdSent)}会話（保留 ${holdAll.length}行の ${holdAll.length ? Math.round((holdSent.length / holdAll.length) * 100) : 0}%・多い理由 ${top.slice(0, 3).map(([k, v]) => `${k} ${v.rows}行/${v.convs.size}会話`).join("・") || "なし"}）／🌟なのに送らなかった ${starUnsent.length}行・${conv(starUnsent)}会話（🌟 ${starAll.length}行）`;
  const out = { at: new Date().toISOString(), days, line, holdSent: holdSent.length, holdSentConvs: conv(holdSent), holdAll: holdAll.length, starUnsent: starUnsent.length, starUnsentConvs: conv(starUnsent), starAll: starAll.length,
    byReason: Object.fromEntries(top.map(([k, v]) => [k, { rows: v.rows, convs: [...v.convs], samples: v.samples }])) };
  const dir = process.env.EXAM_CACHE_ROOT ?? join(process.cwd(), ".claude", "exam-cache");
  try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "pref-map-judge-count.json"), JSON.stringify(out, null, 1)); } catch { /* 書けなくても出す */ }
  console.log(line);
  if (lineOnly) return;
  console.log("保留なのに送った・理由ごと:");
  for (const [k, v] of top) console.log(`  ${k}: ${v.rows}行・${v.convs.size}会話（${[...v.convs].slice(0, 8).join("・")}）`);
})().catch((e) => { console.error(e); process.exit(1); });
