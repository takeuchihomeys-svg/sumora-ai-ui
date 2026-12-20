// scripts/audit-mgmt-fact-check-direct.ts — 12/02 の決め（KB 9c749549）を広げる MGMT_FACT_CHECK_DIRECT の当て（読むだけ・DB に書かない）
// 2026-12-12 作業員R2。当ては app/lib/mgmt-fact-check-direct.ts（mgmtFactAskOf）。
//   30日のお客様の連投ごとに当て、その後のスタッフの手で分ける:
//     昼（9〜18時）: 約束→結果（約束を挟んだ＝決めでは挟まない）／結果の手打ち・AIX（約束なしで結果＝決めの形）／資料で即答（事実の「資料にあれば即答」の側）／その他
//     夜: 約束（10/28 の決めの形）／その他
//   --list で当たった通を全部出す（目で読んで、問いでない通＝誤りを数える）
// 実行（夜）: npx tsx --env-file=.env.local scripts/audit-mgmt-fact-check-direct.ts [--days=30] [--list] [--self-test]
import { createClient } from "@supabase/supabase-js";
import { mgmtFactAskOf, mgmtOpenHour } from "../app/lib/mgmt-fact-check-direct";
import { looksLikeCheckResultText, looksLikeCheckPromiseText } from "../app/lib/check-result-offer";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
type M = { conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
const jstHour = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).getUTCHours();
const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");

export type Outcome = "約束→結果" | "約束のみ" | "結果（約束なし）" | "即答" | "なし";
/** 当たった連投の後のスタッフの通（次のお客様の通まで＋結果は26時間以内）から形を決める */
export function outcomeOf(after: ReadonlyArray<M>, turnAt: string): Outcome {
  const limit = Date.parse(turnAt) + 26 * 3600e3;
  const staff = after.filter((m) => m.sender !== "customer" && Date.parse(m.created_at) <= limit && m.text && m.text !== "[画像]");
  if (!staff.length) return "なし";
  const firstReply = staff[0];
  const promised = staff.some((m) => !m.is_aix_generated && looksLikeCheckPromiseText(m.text));
  const result = staff.some((m) => looksLikeCheckResultText(m.text) || (!!m.is_aix_generated && /確認させて(?:頂|いただ)き|とのこと|との事/.test(m.text ?? "")));
  if (promised && result) return "約束→結果";
  if (promised) return "約束のみ";
  if (result) return "結果（約束なし）";
  return firstReply ? "即答" : "なし";
}

function selfTest() {
  let bad = 0; const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log(`✗ ${m}`); } };
  const t = "2026-12-02T05:31:00Z";
  ok(outcomeOf([{ conversation_id: "c", sender: "staff", text: "猫の飼育可能か管理会社に確認させて頂きます！！", created_at: "2026-12-02T05:40:00Z", is_aix_generated: false },
    { conversation_id: "c", sender: "staff", text: "管理会社に確認させて頂きましたが、猫の飼育は出来ません。", created_at: "2026-12-02T06:40:00Z", is_aix_generated: false }], t) === "約束→結果", "約束→結果");
  ok(outcomeOf([{ conversation_id: "c", sender: "staff", text: "はい😊！！こちらのお部屋はペット飼育可能のお部屋となります！！", created_at: "2026-12-02T05:40:00Z", is_aix_generated: false }], t) === "即答", "即答");
  ok(outcomeOf([], t) === "なし", "なし");
  console.log(bad ? `✗ ${bad}件` : "✓ 全部"); if (bad) process.exit(1);
}

async function main() {
  if (flag("self-test")) return selfTest();
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const from = new Date(Date.now() - days * 86400_000).toISOString();
  const rows: M[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, sender, text, created_at, is_aix_generated")
      .gte("created_at", from).order("conversation_id").order("created_at").range(off, off + 999);
    if (error) { console.log(`読めない: ${error.message}`); return; }
    rows.push(...((data ?? []) as M[]).filter((r) => !TEST_IDS.has(r.conversation_id)));
    if ((data ?? []).length < 1000) break;
  }
  const byConv = new Map<string, M[]>();
  for (const r of rows) { const a = byConv.get(r.conversation_id) ?? []; a.push(r); byConv.set(r.conversation_id, a); }
  const tally = new Map<string, number>(); const lines: string[] = []; let hits = 0;
  for (const ms of byConv.values()) {
    ms.sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (let i = 0; i < ms.length; i++) {
      if (ms[i].sender !== "customer" || (i + 1 < ms.length && ms[i + 1].sender === "customer")) continue; // 連投の最後で当てる
      let s = i; while (s > 0 && ms[s - 1].sender === "customer") s--;
      const block = ms.slice(s, i + 1).map((m) => m.text ?? "").filter((x) => !/^\[画像\]/.test(x)).join("\n");
      const ask = mgmtFactAskOf(block);
      if (!ask) continue;
      hits++;
      const at = ms[i].created_at;
      const day = mgmtOpenHour(jstHour(at));
      const oc = outcomeOf(ms.slice(i + 1), at);
      const k = `${day ? "昼" : "夜"}・${oc}`;
      tally.set(k, (tally.get(k) ?? 0) + 1);
      const firstStaff = ms.slice(i + 1).find((m) => m.sender !== "customer" && m.text && m.text !== "[画像]");
      lines.push(`${k} ${ask.topic} ${ms[i].conversation_id.slice(0, 8)} ${jst(at)}｜客:${block.replace(/\s+/g, " ").replace(/https?:\S+/g, "<URL>").slice(0, 80)}｜手:${(firstStaff?.text ?? "-").replace(/\s+/g, " ").slice(0, 70)}`);
    }
  }
  console.log(`${days}日・会話 ${byConv.size}・当たった連投 ${hits}`);
  console.log([...tally].sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k}: ${v}`).join("\n"));
  if (flag("list")) for (const l of lines.sort()) console.log(l);
}
void main();
