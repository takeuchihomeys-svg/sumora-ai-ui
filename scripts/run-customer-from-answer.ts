// scripts/run-customer-from-answer.ts — AUTO_CUSTOMER_FROM_ANSWER の口（customer-from-answer.ensureCustomerFromAnswer）を手で1回呼ぶ
//   2026-12-10 作業員F（統括役の頼み ④: effba46a はお客様が次に話すまで行ができないので、今の条件で行を1回だけ作る）
//   既定は読むだけ（dryRun）。--apply で作る。会話に行が既にあれば何もしない（口の中で確かめる）。
//   条件の答えを探す範囲は口と同じ（お客様の新しい5通）だが、時間の幅は --hours で広げられる（既定 24）
//   npx tsx --env-file=.env.local scripts/run-customer-from-answer.ts --conv=<会話 id か頭8字> [--hours=24] [--apply]
import { createClient } from "@supabase/supabase-js";
import { ensureCustomerFromAnswer } from "../app/lib/customer-from-answer";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const apply = process.argv.includes("--apply");
const hours = Number(arg("hours") ?? "24");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

async function main() {
  const head = arg("conv");
  if (!head || head.length < 8) throw new Error("--conv=<会話 id か頭8字> が要る");
  const { data } = await sb.from("conversations").select("id").gte("id", head.length >= 36 ? head : `${head}-0000-0000-0000-000000000000`).lte("id", head.length >= 36 ? head : `${head}-ffff-ffff-ffff-ffffffffffff`).limit(2);
  const rows = (data ?? []) as Array<{ id: string }>;
  if (rows.length !== 1) throw new Error(`会話が1つに決まらない（${rows.length}）`);
  const id = rows[0].id;
  // 口の時間の幅は 6時間なので、最後のお客様の通の時刻に合わせて今を置く（--hours より古い通は見ない）
  const { data: last } = await sb.from("messages").select("created_at").eq("conversation_id", id).eq("sender", "customer").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const lastMs = last ? Date.parse((last as { created_at: string }).created_at) : NaN;
  if (!Number.isFinite(lastMs) || Date.now() - lastMs > hours * 3600_000) throw new Error(`お客様の最後の通が ${hours} 時間より前`);
  const r = await ensureCustomerFromAnswer(sb, id, { force: true, dryRun: !apply, nowMs: lastMs + 60_000 });
  console.log(JSON.stringify({ conversation: id.slice(0, 8), apply, action: r.action, reason: r.reason ?? null, customerId: r.customerId ?? null, fields: r.fields ?? null, filled: r.filled ?? null }));
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
