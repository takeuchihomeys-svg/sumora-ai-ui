// scripts/audit-shadow-ds-mask.ts — 影の比べを DeepSeek で回す時の伏せ方（brain-shadow-pii）を本番の通に当てる監査（LLM なし・読みだけ・2026-12-06 作業員A）
//   直近の会話（申込以降・テストの会話は外す）の通を、会話ごとに①会話の線（申込の書類・個人の値の通）②出口の伏せと網 に当て、
//   回さない／止める／送る の数と、送る本文に残った値（試験の網 piiValueSignal・本番の網 altPiiSignal・ラベルつきの値）を数える。本文・名前は出さない（id 8字と理由だけ）
//   npx tsx --env-file=.env.local scripts/audit-shadow-ds-mask.ts [--convs=40]
import { createClient } from "@supabase/supabase-js";
import { shadowDsMaskBody, shadowDsBodyText, shadowConversationStopWhy, shadowPartyNames, partyNameParts } from "../app/lib/brain-shadow-pii";
import { isKnownStation } from "../app/lib/osaka-geo";
import { piiValueSignal } from "../app/lib/test-pii-guard";
import { altPiiSignal } from "../app/lib/alt-pii-gate";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";
import { isTestOnlyConversation, YUMA_CONVERSATION_ID } from "../app/lib/test-conversations";

const N = Number(process.argv.find((a) => a.startsWith("--convs="))?.slice(8) ?? 40);
const LABELED = /(?:携帯|電話番号|メール|現住所|生年月日|年収|勤務先)(?!非表示)\s*[:：]?\s*[0-9０-９A-Za-z一-龯]/; // 伏せ字「[電話番号非表示]」は数えない
async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { data: convs, error } = await sb.from("conversations").select("id, status, customer_name, call_name").order("updated_at", { ascending: false }).limit(N * 2);
  if (error) throw new Error(error.message);
  const picked = ((convs ?? []) as Array<{ id: string; status: string | null; customer_name: string | null; call_name: string | null }>).filter((c) => !isPostApplyStatus(c.status) && !isTestOnlyConversation(c.id) && c.id !== YUMA_CONVERSATION_ID).slice(0, N);
  const tally = { conv: 0, skip: 0, stop: 0, send: 0, residual: 0, nameLeft: 0 };
  const reasons = new Map<string, number>();
  for (const c of picked) {
    tally.conv++;
    const { data: ms } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", c.id).order("created_at", { ascending: true }).limit(400);
    const msgs = (ms ?? []) as Array<{ sender: string | null; text: string | null }>;
    const why = shadowConversationStopWhy(msgs);
    if (why) { tally.skip++; reasons.set(`回さない: ${why}`, (reasons.get(`回さない: ${why}`) ?? 0) + 1); continue; }
    // 本番の回しと同じ: 当事者の名前（駅名・この会話の物件名と完全に同じ物は外す・2字に満たなければ回さない）
    const [{ data: sp }, { data: pp }] = await Promise.all([
      sb.from("sent_properties").select("property_name").eq("conversation_id", c.id).limit(500),
      sb.from("property_pickups").select("property_name").eq("conversation_id", c.id).limit(500),
    ]);
    const propNames = new Set([...(sp ?? []), ...(pp ?? [])].map((r) => String((r as { property_name?: string | null }).property_name ?? "").trim()).filter(Boolean));
    const pn = shadowPartyNames([c.customer_name, c.call_name], (n) => isKnownStation(n) || propNames.has(n));
    if (pn.stop) { tally.skip++; reasons.set(`回さない: ${pn.stop}`, (reasons.get(`回さない: ${pn.stop}`) ?? 0) + 1); continue; }
    const user = msgs.slice(-40).map((m) => `[${m.sender === "customer" ? "お客様" : "スタッフ"}] ${m.text ?? ""}`).join("\n");
    const r = shadowDsMaskBody({ system: [{ type: "text", text: "ブレイン" }], messages: [{ role: "user", content: [{ type: "text", text: user }] }] }, pn.mask);
    if (r.stop) { tally.stop++; reasons.set(`止める: ${r.stop}`, (reasons.get(`止める: ${r.stop}`) ?? 0) + 1); continue; }
    tally.send++;
    const sent = shadowDsBodyText(r.body);
    const res = piiValueSignal(sent) ?? altPiiSignal(sent) ?? (LABELED.test(sent) ? "ラベルつきの値" : null);
    if (res) { tally.residual++; console.log(`  残り ${c.id.slice(0, 8)}: ${res}`); }
    // 当事者の名前（表示名・呼び名とその2字以上の部分）が送る本文に残った数（前後の字に関係なく伏せる＝0 のはず）
    if (partyNameParts(pn.mask).some((n) => sent.includes(n))) tally.nameLeft++;
  }
  console.log(JSON.stringify(tally));
  for (const [k, v] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${v}  ${k}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
