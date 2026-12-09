// scripts/audit-focused-estimate-last-send.ts
// 2026-12-09 作業員L2（9faff2ec）: 「一番新しく送った1部屋」（focused-estimate-request.lastSingleSentRoom）が当たる見積もりの依頼の番で、
//   竹内さんたちの次の AIX は何だったか（見積書送る なら当たり）。主のお部屋（focusKey）の有無は数えない＝当たる番の上限で線を見る。
//   読むだけ（messages を DAYS 日ぶん読む重い読み → 22時〜8時に回す）。会話の本文は伏せて画面に出すだけ（ファイルに書かない）
// 実行: npx tsx --env-file=.env.local scripts/audit-focused-estimate-last-send.ts [--days=90] [--show=40]
import { createClient } from "@supabase/supabase-js";
import { isFocusedEstimateAsk, lastSingleSentRoom } from "../app/lib/focused-estimate-request";
import { isConditionFormMessage } from "../app/lib/line-reply-prompts";
import { maskPII } from "../app/lib/pii-mask";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const DAYS = Number(arg("days", "90"));
const SHOW = Number(arg("show", "40"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!);
const YUMA = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const since = new Date(Date.now() - DAYS * 86400e3).toISOString();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function page(table: string, cols: string, s: string | null, tcol = "created_at"): Promise<any[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];
  for (let p = 0; p < 400; p++) {
    let q = sb.from(table).select(cols).order(tcol).range(p * 1000, p * 1000 + 999);
    if (s) q = q.gte(tcol, s);
    const { data, error } = await q; if (error) { console.error(table, error.message); break; }
    out.push(...(data ?? [])); if ((data ?? []).length < 1000) break;
  }
  return out;
}

async function main() {
  const convs = await page("conversations", "id, line_source_type", null);
  const ok = new Set<string>(convs.filter((c) => c.id !== YUMA && c.line_source_type !== "group").map((c) => c.id));
  const msgs = (await page("messages", "conversation_id, sender, text, created_at", since)).filter((m) => ok.has(m.conversation_id));
  const sent = (await page("sent_properties", "conversation_id, property_name, room_no, sent_at", new Date(Date.parse(since) - 30 * 86400e3).toISOString(), "sent_at")).filter((s) => ok.has(s.conversation_id));
  const aix = (await page("aix_usage_logs", "conversation_id, aix_type, sent_at, estimate_sent", since)).filter((a) => a.sent_at && ok.has(a.conversation_id));
  const group = <T extends { conversation_id: string }>(xs: T[]) => { const m = new Map<string, T[]>(); for (const x of xs) { const a = m.get(x.conversation_id) ?? []; a.push(x); m.set(x.conversation_id, a); } return m; };
  const mBy = group(msgs), sBy = group(sent), aBy = group(aix);
  const rows: Array<{ conv: string; at: string; room: string; next: string; text: string }> = [];
  let asks = 0;
  for (const [conv, ms0] of mBy) {
    const ms = ms0.map((m) => ({ ...m, t: Date.parse(m.created_at) })).sort((a, b) => a.t - b.t);
    const sends = sBy.get(conv) ?? [];
    const ax = (aBy.get(conv) ?? []).map((a) => ({ ...a, t: Date.parse(a.sent_at) })).sort((a, b) => a.t - b.t);
    for (let i = 0; i < ms.length; i++) {
      if (ms[i].sender !== "customer") continue;
      let j = i; while (j + 1 < ms.length && ms[j + 1].sender === "customer") j++;
      const tt = ms.slice(i, j + 1); const t0 = tt[0].t, t1 = tt[tt.length - 1].t; i = j;
      const text = tt.map((m) => m.text ?? "").filter((x) => x && !/^\[(画像|動画|スタンプ)/.test(x)).join("\n");
      if (!text || isConditionFormMessage(text) || !isFocusedEstimateAsk(text, true)) continue;
      asks++;
      // 送った部屋（連投より前の送付）を部屋ごとに
      const props = new Map<string, { key: string; name: string; sentByUs: boolean; status: string; events: Array<{ kind: string; at: string }> }>();
      for (const s of sends) {
        if (Date.parse(s.sent_at) > t0) continue;
        const key = `${s.property_name}|${s.room_no ?? ""}`;
        const p = props.get(key) ?? { key, name: `${s.property_name} ${s.room_no ?? ""}`.trim(), sentByUs: true, status: "candidate", events: [] };
        p.events.push({ kind: "sent", at: s.sent_at }); props.set(key, p);
      }
      const room = lastSingleSentRoom([...props.values()], ms.filter((m) => m.t <= t1).map((m) => ({ sender: m.sender, created_at: m.created_at })));
      if (!room) continue;
      const nxt = ax.find((a) => a.t > t1 && a.t < t1 + 72 * 3600e3);
      const next = !nxt ? "none" : nxt.aix_type === "property_check_result" && nxt.estimate_sent ? "check+estimate" : nxt.aix_type;
      rows.push({ conv: conv.slice(0, 8), at: new Date(t0).toISOString().slice(0, 16), room: maskPII(room.name).slice(0, 30), next, text: maskPII(text).replace(/\s+/g, " ").slice(0, 80) });
    }
  }
  const cnt: Record<string, number> = {}; for (const r of rows) cnt[r.next] = (cnt[r.next] ?? 0) + 1;
  console.log(`見積もりの依頼の連投 ${asks}件（直近${DAYS}日・広げた形込み）のうち「一番新しく送った1部屋」が当たる ${rows.length}件`);
  console.log("次の AIX: " + Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" / "));
  for (const r of rows.slice(-SHOW)) console.log(`  [${r.next}] ${r.conv} ${r.at}Z 部屋=${r.room} 今:「${r.text}」`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
