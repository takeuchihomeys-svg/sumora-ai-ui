// scripts/audit-ng-points-grounded.ts — NG_POINTS_GROUNDED の on で拡張に返す NG の欄が変わるお客様を、本番の値に当てて並べる（読むだけ・DB を書かない・LLM なし）
// 2026-12-15 作業員W2（統括役・振り分け (a) の「目読みの後に上げる」3本の1つ・search-params は入れ物の外＝上げるなら all）
//   本番の道（ng-points-grounding-server.ngPointsForSearch）と同じ材料: 最初の条件の原文（raw_format_text）＋お客様の文（会話ごとに最大400通・画像の書き起こしは除く）。
//   落とす節ごとに理由（via）と、目で読むための手がかり（お客様の文で核の語の前後 15字・最大2つ・名前と番号は伏せる）を出す。
//   落とすのが正しい形: 言っていない（no_root）・できれば（soft）・希望を NG に入れた向きの逆（wish_polarity）。誤り＝お客様が本当に NG と言った節を落とす。
//   DB の読み（お客様ごとに会話と発言）なので 22時〜翌8時だけ（--force で外す）
// 2026-12-23 作業員W2（統括役の頼み④・#1481）: 落ちた節を「全部」（向きが逆・できれば に加えて、同じ核の2つ目＝重なり dup も）・--customers=N で直近 N 人だけ読む（30〜60人の見比べ）。
//   落ちた節＋残った節＝元の節の数を確かめ、合わなければ ⚠ を出す（groundedNgPoints と同じ数え方か）
// 実行: npx tsx --env-file=.env.local scripts/audit-ng-points-grounded.ts [--days=30] [--max=30] [--customers=60] [--json=<file>]
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { groundNgPoints, groundedNgPoints, splitNgClauses, dupKeyOf } from "../app/lib/ng-points-grounding";
import { customerTextsForGrounding } from "../app/lib/ng-points-grounding-server";
import { maskPII } from "../app/lib/pii-mask";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const nightOk = () => { const h = new Date(Date.now() + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; };
function cues(texts: readonly string[], core: string, max = 2): string[] {
  const out: string[] = [];
  const keys = [core, ...core.split(/[・、\s]/)].map((s) => s.trim()).filter((s) => s.length >= 2);
  for (const t0 of texts) {
    const t = t0.normalize("NFKC").replace(/\s+/g, " ");
    for (const k of keys) {
      const i = t.indexOf(k); if (i < 0) continue;
      const s = maskPII(t.slice(Math.max(0, i - 15), i + k.length + 15)); if (!out.includes(s)) out.push(s);
      break;
    }
    if (out.length >= max) break;
  }
  return out;
}

(async () => {
  if (!nightOk() && !process.argv.includes("--force")) { console.log("DB の読みは 22時〜翌8時だけ（--force で外す）"); return; }
  const days = Number(arg("days", "30")) || 30; const max = Number(arg("max", "30")) || 30;
  const customers = Math.min(1000, Math.max(1, Number(arg("customers", "1000")) || 1000));
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.from("property_customers").select("id, parent_customer_id, ng_points, raw_format_text, updated_at")
    .not("ng_points", "is", null).gte("updated_at", since).order("updated_at", { ascending: false }).limit(customers);
  if (error) { console.error(error.message); process.exit(1); }
  const rows = (data ?? []) as Array<{ id: string; parent_customer_id: string | null; ng_points: string | null; raw_format_text: string | null }>;
  let n = 0, changed = 0, dropped = 0, toNull = 0, mismatch = 0;
  const byVia = new Map<string, number>();
  const cases: Array<{ id: string; raw: string; kept: string | null; drops: Array<{ clause: string; via: string; cues: string[] }> }> = [];
  for (const r of rows) {
    if (!String(r.ng_points ?? "").trim()) continue;
    n++;
    const texts = [r.raw_format_text ?? "", ...(await customerTextsForGrounding(sb as never, r.id, r.parent_customer_id))];
    const kept = groundedNgPoints(r.ng_points, texts);
    if (kept === r.ng_points) continue;
    changed++; if (kept == null) toNull++;
    // groundedNgPoints と同じ順で落ちた節を全部: 芯なし（grounded=false の via）と、残る節のうち同じ核の2つ目（dup）
    const all = groundNgPoints(r.ng_points, texts);
    const seenKey = new Set<string>();
    const g: Array<{ clause: string; via: string; core: string }> = [];
    for (const x of all) {
      if (x.grounded === false) { g.push({ clause: x.clause, via: x.via, core: x.core }); continue; }
      const k = dupKeyOf(x.clause);
      if (k && seenKey.has(k)) { g.push({ clause: x.clause, via: "dup", core: x.core }); continue; }
      if (k) seenKey.add(k);
    }
    const keptN = kept ? splitNgClauses(kept).length : 0;
    if (keptN + g.length !== splitNgClauses(String(r.ng_points)).length) mismatch++;
    dropped += g.length;
    for (const x of g) byVia.set(x.via, (byVia.get(x.via) ?? 0) + 1);
    cases.push({ id: r.id.slice(0, 8), raw: maskPII(String(r.ng_points)), kept: kept == null ? null : maskPII(kept), drops: g.map((x) => ({ clause: maskPII(x.clause), via: x.via, cues: x.via === "wish_polarity" || x.via === "dup" ? [] : cues(texts.filter(Boolean), x.core) })) });
  }
  console.log(`NG_POINTS_GROUNDED（${days}日に更新・直近 ${rows.length}人を読んだ・NG の欄あり ${n}人）: 変わる ${changed}人・落とす節 ${dropped}（欄が空になる ${toNull}人）${mismatch ? `・⚠ 残った節＋落ちた節が元の節の数と合わない ${mismatch}人` : ""}`);
  console.log(`  落とす理由: ${[...byVia].map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`\n目で読む（${Math.min(max, cases.length)}人・落とす節が「本当の NG」なら誤り。手がかりはお客様の文で核の語の前後）:`);
  for (const c of cases.slice(0, max)) {
    console.log(`=== ${c.id}  元「${c.raw}」 → on「${c.kept ?? "（空）"}」`);
    for (const d of c.drops) console.log(`   落とす: 「${d.clause}」(${d.via})${d.cues.length ? `  手がかり: ${d.cues.map((s) => `「${s}」`).join(" ")}` : ""}`);
  }
  const json = arg("json"); if (json) writeFileSync(json, JSON.stringify({ days, n, changed, dropped, toNull, cases }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
