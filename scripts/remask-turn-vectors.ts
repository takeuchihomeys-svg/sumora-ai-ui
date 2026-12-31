// scripts/remask-turn-vectors.ts — 近い番の表（conductor_turn_vectors）の文を今の名前の伏せで伏せ直す（#1956・2026-12-27 統括役）
//   作る所の伏せが表示名だけだった（呼び名・こちらの文の頭の「〇〇さん」・英字の名前の残りが漏れた・状況の文 v2 に英字の名前＋さん 7行）。
//   作る所は compose-name-mask の otherCustomerNameTokens／maskOtherCustomerNames を通すように直した。今ある行の文（situation・situation_v2・focus）も同じ伏せで直す。
//   既定は数えるだけ（DB は読むだけ・LLM 0・文は出さない＝数と鍵の頭8字だけ）。--apply で変わる行だけ書く（埋め込み・札・時刻は変えない）。
// 実行: npx tsx --env-file=.env.local scripts/remask-turn-vectors.ts [--apply] [--conv=<会話 id の頭8字,…>]
import { createClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { leftLatinNameTokens, maskOtherCustomerNames, otherCustomerNameTokens } from "../app/lib/compose-name-mask";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);

type Row = { source_key: string; conversation_id: string | null; situation: string | null; situation_v2: string | null; focus: string | null };
const COLS = ["situation", "situation_v2", "focus"] as const;

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const read = await fetchAllRowsResult<Row>((a, b) => sb.from("conductor_turn_vectors").select("source_key, conversation_id, situation, situation_v2, focus").order("source_key").range(a, b), { label: "conductor_turn_vectors" });
  if (read.error || !read.data) throw new Error(`表が読めない: ${read.error?.message ?? "空"}`);
  const heads = arg("conv").split(",").map((s) => s.trim()).filter(Boolean);
  const rows = read.data.filter((r) => !heads.length || heads.some((h) => (r.conversation_id ?? "").startsWith(h)));
  const convs = [...new Set(rows.map((r) => r.conversation_id).filter((x): x is string => !!x))];

  // 会話ごとの伏せる名前（表示名・呼び名・こちらの通の頭の「〇〇さん」）＝作る所と同じ
  const tokensOf = new Map<string, string[]>();
  for (let i = 0; i < convs.length; i += 50) {
    const ids = convs.slice(i, i + 50);
    const { data: cs, error: ce } = await sb.from("conversations").select("id, customer_name, call_name").in("id", ids).limit(100);
    if (ce) throw new Error(`会話が読めない: ${ce.message}`);
    const staff = await fetchAllRowsResult<{ conversation_id: string; text: string | null }>((a, b) => sb.from("messages").select("conversation_id, text").in("conversation_id", ids).neq("sender", "customer").order("id").range(a, b), { label: "messages（こちらの通）" });
    if (staff.error || !staff.data) throw new Error(`通が読めない: ${staff.error?.message ?? "空"}`);
    const textsOf = new Map<string, string[]>();
    for (const m of staff.data) { const a = textsOf.get(m.conversation_id) ?? []; a.push(m.text ?? ""); textsOf.set(m.conversation_id, a); }
    for (const c of (cs ?? []) as Array<{ id: string; customer_name: string | null; call_name: string | null }>) {
      tokensOf.set(c.id, otherCustomerNameTokens({ customerName: c.customer_name, callName: c.call_name, staffTexts: textsOf.get(c.id) ?? [] }));
    }
  }

  let changed = 0, leftBefore = 0, leftAfter = 0;
  const byCol: Record<string, number> = { situation: 0, situation_v2: 0, focus: 0 };
  const patches: Array<{ key: string; patch: Partial<Record<(typeof COLS)[number], string>> }> = [];
  for (const r of rows) {
    const tokens = tokensOf.get(r.conversation_id ?? "") ?? [];
    const patch: Partial<Record<(typeof COLS)[number], string>> = {};
    for (const col of COLS) {
      const v = r[col];
      if (!v) continue;
      if (leftLatinNameTokens(v).length) leftBefore++;
      const m = maskOtherCustomerNames(v, tokens);
      if (leftLatinNameTokens(m).length) leftAfter++;
      if (m !== v) { patch[col] = m; byCol[col]++; }
    }
    if (Object.keys(patch).length) { changed++; patches.push({ key: r.source_key, patch }); }
  }
  console.log(`表 ${rows.length}行（会話 ${convs.length}）: 伏せ直しで変わる行 ${changed}（situation ${byCol.situation}・situation_v2 ${byCol.situation_v2}・focus ${byCol.focus}）`);
  console.log(`  英字の名前＋さん／様が残る欄: 前 ${leftBefore} → 後 ${leftAfter}（YUMA と会社・サイトの名前は数えない）`);
  console.log(`  変わる行の鍵の頭: ${patches.slice(0, 12).map((p) => p.key.replace(/^msg:/, "").slice(0, 8)).join("・")}${patches.length > 12 ? " …" : ""}`);
  if (!flag("apply")) { console.log("（数えただけ・書いていない）"); return; }
  let wrote = 0;
  for (const p of patches) {
    const { error } = await sb.from("conductor_turn_vectors").update(p.patch).eq("source_key", p.key);
    if (error) throw new Error(`書けない（${p.key.slice(0, 12)}）: ${error.message}`);
    wrote++;
  }
  console.log(`書いた ${wrote} / ${patches.length}（文だけ・埋め込み・札・時刻は変えていない）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
