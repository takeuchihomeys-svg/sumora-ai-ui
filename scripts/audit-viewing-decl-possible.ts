// scripts/audit-viewing-decl-possible.ts — VIEWING_DECL_POSSIBLE_REASON の前後比べ（読むだけ・DB を書かない・LLM なし）
// 2026-12-13 作業員W2（統括役・根本点検 A2b）
// 実行: npx tsx --env-file=.env.local scripts/audit-viewing-decl-possible.ts --days=60
//   こちらの実送信（sender=staff）に findStaffViewingDeclaration を off／on で当て、読みが変わる通を全部出す。
//   目で読む材料: 前のお客様の2通・後ろの3通・その後7日以内の AIX【待ち合わせ場所】・内覧後のお礼。顧客名は出さない（会話 id の頭8字）。
import { createClient } from "@supabase/supabase-js";
import { findStaffViewingDeclaration } from "../app/lib/viewing-premature";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const DAYS = Number(arg("days", "60"));
const YUMA = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string };
type Aix = { conversation_id: string; aix_type: string; created_at: string };

async function pageAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let p = 0; p < 300; p++) {
    const { data, error } = await q(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
const one = (s: string | null | undefined, n = 160) => (s ?? "").replace(/\n+/g, " / ").slice(0, n);
const jst = (iso: string) => { const d = new Date(Date.parse(iso) + 9 * 3600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const withEnv = <T>(v: string, f: () => T): T => { const p = process.env.VIEWING_DECL_POSSIBLE_REASON; process.env.VIEWING_DECL_POSSIBLE_REASON = v; try { return f(); } finally { if (p === undefined) delete process.env.VIEWING_DECL_POSSIBLE_REASON; else process.env.VIEWING_DECL_POSSIBLE_REASON = p; } };

(async () => {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const staff = await pageAll<Msg>((a, b) => sb.from("messages").select("conversation_id,sender,text,created_at").eq("sender", "staff").gte("created_at", since).ilike("text", "%可能%ので%").order("created_at").range(a, b));
  let scanned = 0;
  const changed: Array<{ m: Msg; off: string | null; on: string | null }> = [];
  for (const m of staff) {
    if (m.conversation_id === YUMA || !m.text) continue;
    scanned++;
    const at = Date.parse(m.created_at);
    const off = withEnv("off", () => findStaffViewingDeclaration(m.text, at));
    const on = withEnv("on", () => findStaffViewingDeclaration(m.text, at));
    if (off !== on) changed.push({ m, off, on });
  }
  console.log(`対象: 実送信（staff・「可能…ので」を含む）${scanned}通（${DAYS}日）・読みが変わる ${changed.length}通`);
  for (const c of changed) {
    const cid = c.m.conversation_id;
    const t0 = Date.parse(c.m.created_at);
    const { data: around } = await sb.from("messages").select("conversation_id,sender,text,created_at").eq("conversation_id", cid)
      .gte("created_at", new Date(t0 - 7 * 86_400_000).toISOString()).lte("created_at", new Date(t0 + 7 * 86_400_000).toISOString()).order("created_at");
    const { data: aix } = await sb.from("aix_usage_logs").select("conversation_id,aix_type,created_at").eq("conversation_id", cid)
      .gte("created_at", new Date(t0 - 3 * 86_400_000).toISOString()).lte("created_at", new Date(t0 + 7 * 86_400_000).toISOString()).order("created_at");
    const rows = (around ?? []) as Msg[];
    const idx = rows.findIndex((r) => r.created_at === c.m.created_at && r.text === c.m.text);
    console.log(`\n=== ${cid.slice(0, 8)} ${jst(c.m.created_at)}  off=${c.off} → on=${c.on}`);
    for (const r of rows.slice(Math.max(0, idx - 3), idx)) console.log(`  前 ${r.sender === "staff" ? "店" : "客"} ${jst(r.created_at)} ${one(r.text)}`);
    console.log(`  ★ 店 ${one(c.m.text, 260)}`);
    for (const r of rows.slice(idx + 1, idx + 5)) console.log(`  後 ${r.sender === "staff" ? "店" : "客"} ${jst(r.created_at)} ${one(r.text)}`);
    console.log(`  AIX: ${((aix ?? []) as Aix[]).map((a) => `${jst(a.created_at)} ${a.aix_type}`).join(" ／ ") || "なし"}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
