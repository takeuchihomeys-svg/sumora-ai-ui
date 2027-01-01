// scripts/weakness-night-counts-fill.ts — 夜の入口の記録（cron_run_logs の link-brain-watch）の前の晩に、弱い所の鍵ごとの数（weaknesses.byKey）を1回だけ埋める（台帳 #2178）
//
// 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「最初の14日は、夜に1回だけ案A の読みで埋める」）:
//   byKey の無い晩（既定は窓の終わりが直近15日）を、夜の入口と同じ関数で数え直す（scripts/lib/weakness-night-counts.ts の recountNight:
//   loadTurnUnknowns → つなぎの切れは記録の links から unknownsFromLinkSummary → loadSelfReportHits → loadProdMissHits → weaknessNightCountsOf）。
//   数え直しが記録の数（種類ごとの数・自己申告・本番の外れ・弱い所の数の合計）と合う晩だけ、--write で byKey・testDropped・byKeyFill（印 fill@1 と時刻）を足す。
//   合わない晩は書かずに、合わない所の数だけ出す（朝の数えでは欠けの晩になる）。
//   つなぎの切れは記録に例の印（会話 id）が無いので、テストの会話を落とせない（生の回も例の2件だけ落とす）。題の札は鍵に効かないので渡さない。
//   読む物（夜の入口と同じ・プロセスの中で網に当てるだけ）: line_watch_turns（final_check・draft_last）・brain_decision_logs（digest の mm・mx）・
//     申込の記録と否決の語で絞った messages（申込の後の門）・本番の外れの番とこちらの送信の時刻。
//   出す物: 晩ごとの鍵の数と点検の結果だけ（会話 id・文は出さない・書かない）。LLM なし・$0。
// 実行（夜だけ JST 22〜6時・7:30〜9時・空き 1,000MB 以上）:
//   npx tsx --env-file=.env.local scripts/weakness-night-counts-fill.ts [--days=15] [--write]
import { createClient } from "@supabase/supabase-js";
import { loadTurnUnknowns } from "../app/lib/brain-unknowns-server";
import { unknownsFromLinkSummary } from "../app/lib/brain-unknowns";
import { loadProdMissHits, loadSelfReportHits } from "../app/lib/unknowns-intake-server";
import { isTestConversation } from "../app/lib/test-conversations";
import { NIGHT_COUNTS_CRON, fillWindowOk, nightsToFill, recountNight, withNightCounts } from "./lib/weakness-night-counts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const write = process.argv.includes("--write");
const days = Math.max(1, Math.min(30, Number(arg("days") ?? 15) || 15));
const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const sum = (o: Record<string, number>) => Object.values(o).reduce((s, n) => s + n, 0);

async function main(): Promise<number> {
  const nowMs = Date.now();
  if (!fillWindowOk(nowMs)) { console.error(`今は JST ${jst(new Date(nowMs).toISOString())}。埋めの読みは 22〜6時と 7:30〜9時だけ`); return 2; }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）"); return 1; }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await sb.from("cron_run_logs").select("id, started_at, ok, result_json").eq("cron_name", NIGHT_COUNTS_CRON)
    .gte("started_at", new Date(nowMs - (days + 2) * 86_400_000).toISOString()).order("started_at", { ascending: true }).range(0, 199);
  if (error) { console.error(`cron_run_logs を読めなかった（${error.message}）`); return 1; }
  const targets = nightsToFill((data ?? []) as Array<{ id: string; ok: boolean | null; result_json: unknown }>, nowMs, days);
  console.log(`埋める晩 ${targets.length}（窓の終わりが直近${days}日・byKey の無い回）${write ? "" : "・下見（--write で書く）"}`);
  const total: Record<string, number> = {};
  let okN = 0, wrote = 0;
  for (const t of targets) {
    const r = await recountNight(t, {
      loadTurn: (a, b) => loadTurnUnknowns(sb, a, b),
      loadSelf: (a, b) => loadSelfReportHits(sb, a, b),
      loadProd: (a, b) => loadProdMissHits(sb, a, b),
      linkHits: (links) => unknownsFromLinkSummary({ links: Object.fromEntries(Object.entries(links).map(([k, v]) => [k, { byType: v.byType ?? {} }])) }),
      isTest: isTestConversation,
    });
    let done = "";
    if (r.check.ok) {
      okN++;
      for (const [k, n] of Object.entries(r.counts.byKey)) total[k] = (total[k] ?? 0) + n;
      if (write) {
        // 書く直前に読み直す（byKey か印が入っていれば withNightCounts が null を返す＝書かない）
        const { data: cur, error: ce } = await sb.from("cron_run_logs").select("result_json").eq("id", t.id).single();
        const next = ce ? null : withNightCounts((cur as { result_json?: unknown } | null)?.result_json, r.counts, new Date().toISOString());
        if (!next) done = "・書かなかった（読み直しで数か印があった・読めなかった）";
        else {
          const { error: ue } = await sb.from("cron_run_logs").update({ result_json: next } as never).eq("id", t.id);
          if (ue) done = `・書けなかった（${ue.message}）`; else { wrote++; done = "・書いた"; }
        }
      }
    }
    const s = r.sources;
    console.log(`- ${jst(t.fromIso)}〜${jst(t.toIso)}: 鍵 ${Object.keys(r.counts.byKey).length}・数 ${sum(r.counts.byKey)}（テストの会話で落とした ${r.counts.testDropped}・番 ${s.turn}・つなぎ ${s.link}・自己申告 ${s.self}・本番の外れ ${s.prod}）・点検 ${r.check.ok ? "合う" : `合わない（${r.check.why.join("・")}）`}${done}`);
  }
  const top = Object.entries(total).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  console.log(`合う晩 ${okN}/${targets.length}${write ? `・書いた ${wrote}` : ""}。合う晩の鍵の多い順: ${top.map(([k, n]) => `${k} ${n}`).join("・") || "-"}`);
  return 0;
}

main().then((code) => process.exit(code)).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
