// scripts/conductor-decision-hand.ts — 統括の判断書 v1 の「手の一致」を日ごとに見る（台帳 #1720 完了の条件 ③・軽い読み・LLM 0・本文と会話 id は出さない）
//
// 2026-12-25 作業員W2: 本番は見張りの判定の後（/api/cron/line-watch-eval・JST 20:40）に quality_daily conductor_decision:hand_cands／hand_pick を書く。
//   この台本は同じ関数（app/lib/quality-daily-server.loadDecisionHandDay・数え方は app/lib/conductor-decision-hand.ts）で日ごとの表を出す。
//   既定は読むだけ（書かない）。--write で同じ行を quality_daily に入れ直す（cron の前に1回だけ埋める時など・統括役の OK の後）。
// 実行: npx tsx --env-file=.env.local scripts/conductor-decision-hand.ts [--days=3] [--today] [--write]
import { createClient } from "@supabase/supabase-js";
import { loadDecisionHandDay } from "../app/lib/quality-daily-server";
import { HAND_FROM_DAY, HAND_SCOPES, HAND_SRCS, handDailyRows, type HandAgg } from "../app/lib/conductor-decision-hand";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Math.max(1, Math.min(30, Number(arg("days", "3")) || 3));
const TODAY = argv.includes("--today");
const WRITE = argv.includes("--write");
const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const SCOPE_JA: Record<string, string> = { all: "全体", takeuchi: "竹内さん", employee: "従業員" };
const SRC_JA: Record<string, string> = { desk: "AIX の統括", map: "地図の次", feel: "気持ちの表の次", pri: "優先の AIX" };
const f = (x: number | null) => (x == null ? "—" : `${x}%`);

/** 1行（本文・会話 id なし） */
export function handLine(scope: string, a: HandAgg): string {
  const src = HAND_SRCS.map((s) => `${SRC_JA[s]} ${a.src[s].n ? `${a.src[s].hit}/${a.src[s].n}` : "—"}`).join("・");
  return `  ${SCOPE_JA[scope] ?? scope} n=${a.n}: 候補に入る ${f(a.cands)}・選んだ手と合う ${f(a.pick)}・道 ${f(a.path)}・系統で候補 ${f(a.fam)}・候補にあったのに選ばない ${f(a.notPicked)}` +
    `｜順位 1:${a.rank["1"]} 2:${a.rank["2"]} 3:${a.rank["3"]} 4:${a.rank["4"]} 外:${a.rank.out}｜出所 ${src}` +
    `｜数えない 判断書なし ${a.skip.no_cdv}・手なし ${a.skip.no_move}・種類なし ${a.skip.untyped}｜手の元 見張りの欄 ${a.fm.stored}・控えの列 ${a.fm.computed}`;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) { console.error("鍵が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key);
  const now = Date.now();
  const days = [...(TODAY ? [0] : []), ...Array.from({ length: DAYS }, (_, i) => i + 1)].map((k) => jstDay(now - k * 86_400_000)).filter((d) => d >= HAND_FROM_DAY);
  console.log(`判断書の手の一致（スタッフの最初の一手・見張りの判定の付いた番〔na・未判定を除く〕・YUMA を除く・LLM 0）: ${days.length ? days.join("・") : `${HAND_FROM_DAY} より前は数えない`}`);
  const rows: Array<Record<string, unknown>> = [];
  for (const d of days) {
    const one = await loadDecisionHandDay(sb as never, d);
    console.log(`${d}（判断の id のある番 ${one.turns}）`);
    for (const s of HAND_SCOPES) console.log(handLine(s, one.agg[s]));
    rows.push(...handDailyRows(d, one.agg, "conductor-decision-hand"));
  }
  if (WRITE && rows.length) {
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    console.log(error ? `書けなかった: ${error.message}` : `quality_daily に ${rows.length} 行（conductor_decision:hand_cands／hand_pick）`);
  } else if (rows.length) console.log(`（読むだけ・書く時は --write・行は ${rows.length}）`);
}

if (process.argv[1] && /conductor-decision-hand\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
