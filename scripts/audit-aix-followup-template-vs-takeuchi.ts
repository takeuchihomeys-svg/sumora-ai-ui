// scripts/audit-aix-followup-template-vs-takeuchi.ts — AIX の続き（決まった文）のテンプレートと、竹内さんの実送信の多数派の形を比べる（読むだけ・LLM なし・費用0）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 18:05 KB 1eba4f39「これがAIXの申込への次におくるAIXテンプレート部分なのに毎回この文のニュアンスの部分が選ばれていない
//   AIXテンプレートの質がかなり悪いイメージが高い このような場合の連携できていない部分がある可能性がある」・基準 KB 76c249e0／ce349a3f＝竹内さんの送信がお手本）。
//   templates の【AIX】のカテゴリの行（フォーマット本体・AI が作る見出しの行は除く）ごとに、書き出し（最初の一文）が同じ実送信を集め、
//   書き手（staff_writer）ごとに「テンプレートの文のまま送った割合」（数字・号室・名前を伏せて比べる）と近さを出す。
//   そのままの割合が高い＝竹内さんは決まった文として送っている → AI 最適化で書き換えると竹内さんの形から外れる（AIX_TEMPLATE_VERBATIM の候補）。
// 実行: npx tsx --env-file=.env.local scripts/audit-aix-followup-template-vs-takeuchi.ts [--days=90] [--json=<path>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { normTemplateText, templateHead, verbatimSim } from "../app/lib/aix-template-verbatim";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const days = Number(arg("days", "90")) || 90;
  const { data: tq, error: te } = await sb.from("templates").select("id, label, category, text").like("category", "%【AIX】%").limit(1000);
  if (te) throw new Error(te.message);
  const tmpls = ((tq ?? []) as Array<{ id: string; label: string; category: string; text: string | null }>)
    .filter((t) => (t.text ?? "").trim() && !/記入欄】|フォーマット\s*個人用|AIが[^\n]{0,10}生成/.test(t.text ?? ""))
    .map((t) => ({ ...t, head: templateHead(t.text ?? ""), norm: normTemplateText(t.text ?? "") }))
    .filter((t) => t.head.length >= 10);
  // 同じ文の重複行（カテゴリの写し）は1つにまとめる
  const uniq = new Map<string, typeof tmpls[number] & { ids: string[] }>();
  for (const t of tmpls) { const u = uniq.get(t.norm); if (u) u.ids.push(t.id); else uniq.set(t.norm, { ...t, ids: [t.id] }); }
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const msgs: Array<{ text: string; w: string; aix: boolean }> = [];
  for (let p = 0; p < 40; p++) {
    const { data, error } = await sb.from("messages").select("text, staff_writer, is_aix_generated").eq("sender", "staff").gte("created_at", since).not("text", "is", null).order("created_at").range(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    for (const m of (data ?? []) as Array<{ text: string; staff_writer: string | null; is_aix_generated: boolean | null }>) msgs.push({ text: m.text, w: m.staff_writer ?? "?", aix: !!m.is_aix_generated });
    if ((data ?? []).length < 1000) break;
  }
  const out: Array<Record<string, unknown>> = [];
  for (const t of uniq.values()) {
    // 書き出しが同じで、文全体もある程度近い（0.4 以上）送信だけ（同じ一文を含むだけの別の文を数えない）
    const hits = msgs.filter((m) => normTemplateText(m.text).includes(t.head) && verbatimSim(t.text ?? "", m.text) >= 0.4);
    if (!hits.length) continue;
    const by = (w: string) => {
      const xs = hits.filter((m) => m.w === w);
      const sims = xs.map((m) => verbatimSim(t.text ?? "", m.text));
      return { n: xs.length, verbatim: xs.length ? Math.round((sims.filter((s) => s >= 0.9).length / xs.length) * 100) : null, sim: xs.length ? Math.round((sims.reduce((a, b) => a + b, 0) / xs.length) * 100) : null };
    };
    const tk = by("takeuchi"), em = by("employee");
    out.push({ label: t.label, category: t.category, ids: t.ids.map((x) => x.slice(0, 8)), takeuchi: tk, employee: em, gap: tk.sim != null ? 100 - tk.sim : null });
  }
  out.sort((a, b) => ((b.takeuchi as { n: number }).n - (a.takeuchi as { n: number }).n));
  console.log(`=== AIX の続きのテンプレート vs 実送信（直近 ${days}日・スタッフの送信 ${msgs.length}・テンプレート ${uniq.size}）===`);
  console.log("そのまま＝数字・号室・名前を伏せて近さ0.9以上の割合／近さ＝平均（%）。竹内さんの番が多く、そのままの割合が高い物＝AI 最適化で書き換えない候補");
  for (const r of out) {
    const tk = r.takeuchi as { n: number; verbatim: number | null; sim: number | null }, em = r.employee as typeof tk;
    console.log(`- ${String(r.category).padEnd(18)} ${String(r.label).padEnd(28)} 竹内さん ${tk.n}通 そのまま ${tk.verbatim ?? "—"}% 近さ ${tk.sim ?? "—"}%｜他のスタッフ ${em.n}通 そのまま ${em.verbatim ?? "—"}% 近さ ${em.sim ?? "—"}%  [${(r.ids as string[]).join(",")}]`);
  }
  const j = arg("json"); if (j) writeFileSync(j, JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
