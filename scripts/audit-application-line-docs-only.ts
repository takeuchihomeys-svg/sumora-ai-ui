// scripts/audit-application-line-docs-only.ts — 申込の線を書類だけにした時（APPLICATION_LINE_DOCS_ONLY）に線が動く会話の shadow（台帳 #882・読むだけ・22時〜翌9時だけ）
// 2026-11-30 作業員A（竹内さんの決定: 申込の線＝お客様の申込の書類〔記入済みフォーム・本人確認／収入の書類〕が届いた時。【申込へ】の押下だけは申込前）:
//   【申込へ】を押した会話ごとに、今の線（押下・書類）と書類だけの線（書類・記入済みフォーム）を並べ、申込以降か・DeepSeek の線が変わる会話を出す。
//   会話の先頭8字・時刻・変わり方だけを出す（本文は出さない）。--write の時だけ quality_daily app_line_docs_only:* に数を書く。会話の表は書かない
// 実行（22時以降）: npx tsx --env-file=.env.local scripts/audit-application-line-docs-only.ts [--days=120] [--write]
import { createClient } from "@supabase/supabase-js";
import { loadPostApplyFacts, resolvePostApply, deepseekSafeCutoff, toDocsOnlyLine, cutoffMs, type DeepseekCutoff } from "../app/lib/post-apply";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 9; }
const cutLabel = (c: DeepseekCutoff) => { const m = cutoffMs(c); return m === null ? "渡さない" : m === Number.NEGATIVE_INFINITY ? "全部" : `${new Date(m).toISOString().slice(0, 16)} より後`; };

async function main() {
  if (!nightOk()) { console.log("昼（JST 9〜22時）は流さない: 22時以降に流す"); return; }
  delete process.env.APPLICATION_LINE_DOCS_ONLY; // 今の線で読み、書類だけの線は toDocsOnlyLine で作る（同じ読みから2つ）
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "120")) || 120;
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const { data: pushes, error } = await sb.from("aix_usage_logs").select("conversation_id").eq("aix_type", "application_push").gte("created_at", since).limit(2000);
  if (error) throw new Error(error.message);
  const ids = [...new Set(((pushes ?? []) as Array<{ conversation_id: string | null }>).map((r) => r.conversation_id).filter((x): x is string => !!x))];
  type Row = { conv: string; status: string; pushAt: string | null; docLineAt: string | null; before: boolean; after: boolean; cutBefore: string; cutAfter: string };
  const rows: Row[] = [];
  let unreadable = 0;
  for (const id of ids) {
    let f;
    try { f = await loadPostApplyFacts(sb as never, id); } catch { unreadable++; continue; }
    const g = toDocsOnlyLine(f, !f.applicationFormUnreadable);
    if (!g.applicationLineDocsOnly) { unreadable++; continue; }
    const docLine = [f.idDocumentAt, f.applicationFormAt].filter((x): x is string => !!x).sort().at(-1) ?? null;
    const row: Row = {
      conv: id.slice(0, 8), status: String(f.status ?? ""), pushAt: f.applicationPushAt ?? null, docLineAt: docLine,
      before: resolvePostApply(f).postApply, after: resolvePostApply(g).postApply,
      cutBefore: cutLabel(deepseekSafeCutoff(f, { reapply: true })), cutAfter: cutLabel(deepseekSafeCutoff(g, { reapply: true })),
    };
    rows.push(row);
  }
  const moved = rows.filter((r) => r.before !== r.after || r.cutBefore !== r.cutAfter);
  console.log(`申込の線を書類だけにした時の shadow（#882・書かない）: 申込へのある会話 ${ids.length}・読めた ${rows.length}・読めない／フォームが読めない ${unreadable}・線が動く会話 ${moved.length}（申込以降→申込前 ${moved.filter((r) => r.before && !r.after).length}・申込前→申込以降 ${moved.filter((r) => !r.before && r.after).length}）`);
  for (const r of moved) console.log(`- ${r.conv}（${r.status}）: 押下 ${r.pushAt?.slice(0, 16) ?? "—"}・書類の線 ${r.docLineAt?.slice(0, 16) ?? "なし"}・申込以降 ${r.before ? "はい" : "いいえ"}→${r.after ? "はい" : "いいえ"}・DeepSeek ${r.cutBefore}→${r.cutAfter}`);
  if (flag("write")) {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); const src = "scripts/audit-application-line-docs-only.ts（作業員A・#882・shadow）";
    const { error: we } = await sb.from("quality_daily").upsert([
      { day, scope: "all", metric: "app_line_docs_only:moved", value: moved.length, n: rows.length, detail: { convs: moved.map((r) => ({ c: r.conv, push: r.pushAt, doc: r.docLineAt, before: r.before, after: r.after })).slice(0, 40) }, source: src },
      { day, scope: "all", metric: "app_line_docs_only:to_pre_apply", value: moved.filter((r) => r.before && !r.after).length, n: rows.length, detail: null, source: src },
    ], { onConflict: "day,metric,scope" });
    console.log(we ? `書けない: ${we.message}` : "quality_daily に 2行");
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
