// scripts/audit-reply-assembly.ts — 返信の組み立ての地図: 竹内さんの返信と下書きを部品（受け・答え・約束・次の一手・寄り添い・締め）で照らし、
//   場面×部品×（抜け・余計・順番）の葉で数える（読むだけ・LLM なし・2026-12-01 作業員A・統括役の頼み②）。数え方は scripts/lib/reply-assembly-map.ts
//   元は2つ:
//     --src=exam（既定・ファイルだけ）: 試験の答案の下書き（row.draft.text）と問題の竹内さんの通（staffText）。場面は問題のお客様の通から resolveReplyScene
//     --src=db（重い読み＝JST 22〜8時だけ・それ以外は止まる）: 見張りの番（line_watch_turns の draft_last と staff_texts・場面は scene_key）。
//       書き手は竹内さん本人だけ（messages.staff_writer=takeuchi・AIX でない）＝compose-prod-daily と同じ線。申込より後（conv_status）は外す
//   --write で exam-cache の直下の reply-assembly.json（gap-intake の口・layer-gap-files）。--gaps=<file> で葉ごとの外れを層 writer の穴（gap-intake の形・source=reply_miss）に。土台の行への振り分けは明日 L の地図の型に合わせる（今は null）
// 実行: npx tsx [--env-file=<.env.local>] scripts/audit-reply-assembly.ts [--src=exam|db] [--cwd=<exam-night>] [--days=14] [--min=3] [--json=<file>] [--gaps=<file>]
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { compareAssembly, tallyAssembly, assemblyGaps, type AssemblyCompare } from "./lib/reply-assembly-map";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { LAYER_GAP_FILES, toIntakeGaps } from "./lib/layer-gap-files";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Row = { scene: string | null; c: AssemblyCompare; id: string };
const textOf = (x: unknown): string => (typeof x === "string" ? x : Array.isArray(x) ? x.map((m) => (m && typeof m === "object" ? String((m as { text?: unknown }).text ?? "") : String(m ?? ""))).join("\n") : x && typeof x === "object" ? String((x as { text?: unknown }).text ?? "") : "");

function fromExam(cwd: string, days: number): Row[] {
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<{ id: string; customer?: unknown; staffText?: unknown }>;
  const pm = new Map(probs.map((p) => [p.id, p]));
  const dir = join(cwd, "scripts", "brain-exam", "results");
  const latest = new Map<string, { at: string; draft: string }>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
    const fp = join(dir, f); if (statSync(fp).mtimeMs < Date.now() - days * 864e5) continue;
    for (const l of readFileSync(fp, "utf8").split("\n")) {
      if (!l.includes('"draft"')) continue;
      let r: { id?: string; at?: string; draft?: unknown }; try { r = JSON.parse(l); } catch { continue; }
      const d = textOf(r.draft); if (!r.id || !d.trim() || !pm.has(r.id)) continue;
      const p = latest.get(r.id); if (!p || p.at < String(r.at ?? "")) latest.set(r.id, { at: String(r.at ?? ""), draft: d });
    }
  }
  const out: Row[] = [];
  for (const [id, v] of latest) {
    const p = pm.get(id)!; const st = textOf(p.staffText); if (!st.trim()) continue;
    out.push({ id, scene: resolveReplyScene({ customerText: textOf(p.customer) }).scene, c: compareAssembly(st, v.draft) });
  }
  return out;
}

async function fromDb(days: number): Promise<Row[]> {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  if (h >= 8 && h < 22) throw new Error(`今は JST ${h}時＝重い DB の読みは 22〜8時だけ（--src=exam は今でも回る）`);
  const { createClient } = await import("@supabase/supabase-js");
  const { isTestConversation } = await import("../app/lib/test-conversations");
  const { isPostApplyStatus } = await import("../app/lib/llm-alt-provider");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const from = new Date(Date.now() - days * 864e5).toISOString();
  type W = { id: number; conversation_id: string; conv_status: string | null; scene_key: string | null; draft_last: string | null; staff_texts: Array<{ at?: string; text?: string }> | null; staff_aix: unknown };
  const rows: W[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, conv_status, scene_key, draft_last, staff_texts, staff_aix")
      .gte("customer_turn_at", from).not("draft_last", "is", null).order("customer_turn_at").range(i, i + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as W[])); if ((data ?? []).length < 1000) break;
  }
  const out: Row[] = [];
  for (const w of rows) {
    if (isTestConversation(w.conversation_id) || isPostApplyStatus(w.conv_status) || (Array.isArray(w.staff_aix) ? w.staff_aix.length > 0 : !!w.staff_aix)) continue; // 2026-12-01 夜: staff_aix は AIX が無い番も空の配列（[]）＝空なら返信の番
    const texts = (w.staff_texts ?? []).map((s) => String(s.text ?? "")).filter(Boolean); if (!texts.length) continue;
    const first = (w.staff_texts ?? []).find((s) => s.at); if (!first?.at) continue;
    const t = Date.parse(first.at);
    const { data } = await sb.from("messages").select("staff_writer, is_aix_generated").eq("conversation_id", w.conversation_id).neq("sender", "customer")
      .gte("created_at", new Date(t - 2000).toISOString()).lte("created_at", new Date(t + 2000).toISOString()).limit(1);
    const m = ((data ?? []) as Array<{ staff_writer: string | null; is_aix_generated: boolean }>)[0];
    if (!m || m.is_aix_generated || m.staff_writer !== "takeuchi") continue;
    out.push({ id: String(w.id), scene: w.scene_key ?? null, c: compareAssembly(texts, String(w.draft_last ?? "")) });
  }
  return out;
}

if (require.main === module) {
  (async () => {
    const src = arg("src", "exam"), days = Number(arg("days", "14")) || 14, minN = Number(arg("min", "3")) || 3;
    const rows = src === "db" ? await fromDb(days) : fromExam(arg("cwd", process.cwd()), days);
    const t = tallyAssembly(rows);
    console.log(`返信の組み立ての地図（${src}・${days}日）: 番 ${t.turns}・部品が揃った番 ${t.perfect}`);
    for (const [sc, s] of Object.entries(t.scenes).sort((a, b) => b[1].turns - a[1].turns)) console.log(`- ${sc} ${s.turns}番: 竹内さん ${Object.entries(s.has).map(([p, n]) => `${p}${n}`).join("・")}／下書き ${Object.entries(s.draftHas).map(([p, n]) => `${p}${n}`).join("・")}`);
    console.log(`- 葉（上位）: ${Object.entries(t.leaves).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ${n}`).join("／")}`);
    const gaps = assemblyGaps(t, { minN });
    console.log(`- 層 writer の穴（${minN}番以上・2割以上）: ${gaps.length}`);
    for (const g of gaps.slice(0, 10)) console.log(`  ${g.leaf} ${g.n}/${g.of}（${Math.round(g.rate * 100)}%）`);
    const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ src, days, tally: t, gaps, ids: rows.map((r) => r.id) })); console.log(`書いた: ${js}`); }
    const gf = arg("gaps") || (process.argv.includes("--write") ? join(examCacheRoot(), LAYER_GAP_FILES.replyAssembly) : "");
    if (gf) {
      const now = new Date().toISOString();
      // cause＝層（L の exam-miss-layer 8d6e3c027 と同じ: GapCause に writer を足した方に合わせる）
      writeFileSync(gf, JSON.stringify({ builtAt: now, src, gaps: toIntakeGaps(gaps.map((g) => ({ source: "reply_miss", layer: "writer", foundation: null, scene: g.scene, station: null, cause: "writer", what: `組み立て: ${g.part}の${g.kind}`.slice(0, 30), count: g.n, convs: [], examIds: [], firstSeen: now, lastSeen: now }))) }));
      console.log(`書いた: ${gf}`);
    }
  })().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
}
