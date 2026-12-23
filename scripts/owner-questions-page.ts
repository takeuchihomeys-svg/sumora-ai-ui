// scripts/owner-questions-page.ts — 竹内さんへの確認事項のページに貼る md を作る（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし）
//   読む: owner_questions（open と answered・obsolete は外す・上限 --limit）と <exam-cache>/owner-questions-pending.json（晩の口が書く・表にまだ無い行）。
//   書く: --out=<file.md>（無ければ画面だけ）。DB には書かない（--mark-shown の時だけ見せた印を書く）。ページへの貼り付けは統括役。
//   owner_questions は小さい表（数百行まで）で、読むのは上限つきの1回だけ。--no-db で表を読まず晩の json だけ（--dry は作り物の行で形だけ）。
//   --mark-shown: 竹内さんに見せる時だけ。載せた未回答の問いの updated_at を今にする（DB に書くのはこの1つだけ・12/23 統括役）
//   実行: npx tsx --env-file=.env.local scripts/owner-questions-page.ts [--out=<file.md>] [--answered-days=14] [--limit=300] [--no-db] [--dry] [--mark-shown]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { mergeForPage, ownerQuestionsPageMd, type PageQuestion } from "./lib/owner-questions-page";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);

(async () => {
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  let table: PageQuestion[] = [], pending: PageQuestion[] = [];
  let sbShown: SupabaseClient | null = null;
  if (flag("dry")) {
    table = [
      { id: "aaaaaaaa-0000", topic: "関係の地図", question: "催促の後の番は、まずお詫びの返信からにしますか？", options: ["A: お詫びから", "B: 結果から"], recommended: "A", why: "催促の後の番で竹内さんの一手が割れている", status: "open", priority: 1, created_at: "2026-11-30T01:00:00Z", dedupe_key: "k1" },
      { id: "bbbbbbbb-0000", topic: "費用", question: "試験の晩の上限は $10 のままでよいですか？", options: ["○（推奨でよい）", "×（推奨と違う・ひとこと）"], recommended: "はい", status: "answered", answer: "○", answered_at: "2026-11-29T12:00:00Z", dedupe_key: "k2" },
    ];
    pending = [{ topic: "輪の細分化", question: "駅 pickup の番はどう動くのが正しいですか？", options: ["○（推奨でよい）", "×（推奨と違う・ひとこと）"], recommended: null, why: "7割に届く組が無い", priority: 2, dedupe_key: "k3" }, { topic: "重複", question: "（表にある）", dedupe_key: "k1" }];
  } else {
    const pf = join(examCacheRoot(), "owner-questions-pending.json");
    if (existsSync(pf)) { try { pending = ((JSON.parse(readFileSync(pf, "utf8")) as { rows?: PageQuestion[] }).rows ?? []); } catch { pending = []; } }
    if (!flag("no-db")) {
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
      const { data, error } = await sb.from("owner_questions").select("id, kind, topic, question, options, recommended, why, status, answer, answered_at, priority, created_at, dedupe_key").in("status", ["open", "answered"]).order("created_at", { ascending: false }).limit(Number(arg("limit", "300")) || 300);
      if (error) throw new Error(error.message);
      table = (data ?? []) as PageQuestion[];
      sbShown = sb;
    }
  }
  const md = ownerQuestionsPageMd(mergeForPage(table, pending), { today, answeredDays: Number(arg("answered-days", "14")) || 14 });
  console.log(md);
  const out = arg("out"); if (out) { writeFileSync(out, md); console.error(`書いた: ${out}`); }
  // --mark-shown: 竹内さんに見せた未回答の問いの updated_at を今にする（改善の流れの点検 owner_questions_stock が「7日を超えて見せていない」を数える印・12/23 KB e7d32d21）
  if (flag("mark-shown") && sbShown) {
    const ids = table.filter((q) => q.status === "open" && q.id).map((q) => String(q.id));
    const now = new Date().toISOString();
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await sbShown.from("owner_questions").update({ updated_at: now }).in("id", ids.slice(i, i + 100));
      if (error) throw new Error(`見せた印を付けられない: ${error.message}`);
    }
    console.error(`見せた印: 未回答 ${ids.length}問の updated_at を今にした`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
