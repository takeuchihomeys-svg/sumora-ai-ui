// scripts/audit-744-brought-split.ts — 台帳 #744: お客様が物件を送ってきた番（今の通か前24時間）で、竹内さんの一手が
//   「返信が先／物件確認した」に割れる所を、こちらの前の通の種類（aix-usage-context.oursKindOf・v4）で分けて数える（読むだけ・LLM なし・22時〜翌8時）
// 2026-11-30 作業員A（統括役の決め）: 過半数（できれば7割以上）が守れている所だけを境目の表（aix-boundary）の案にする。入れるのは試験で悪化0を見てから。
//   前の通が「確認の結果」の所は、お客様の問いの種類（aix-meaning-learn.customerIntentOf）でもう一段分ける。数だけを出す（本文は出さない・会話は id8 だけ）
// 実行: npx tsx --env-file=.env.local scripts/audit-744-brought-split.ts [--days=120] [--min=5]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { oursKindOf, OURS_KIND_VERSION } from "../app/lib/aix-usage-context";
import { customerIntentOf } from "../app/lib/aix-meaning-learn";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const P = (s: string) => Date.parse(s);
const DAY = 86_400_000;
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; }
/** お客様が物件を送ってきた通（ポータルの URL・物件の資料や画面の画像の読み） */
export const BROUGHT_RE = /https?:\/\/(?:[a-z0-9.-]*\.)?(?:suumo|homes|athome|chintai|canary-app|ieagent|smocca|realestate\.yahoo|door\.ac|minimini|apamanshop|eheya|sumaity)|【物件の(?:資料|画面)/i;
const CHECK_PROMISE_RE = /募集状況|空き状況|確認させて(?:頂|いただ)きます|確認出来次第|確認でき次第/;

/** 竹内さんの一手（塊の最初の AIX か、返信の中身） */
export function actOf(aixTypes: ReadonlyArray<string>, ourText: string): string {
  const a = aixTypes[0];
  if (a === "property_check_result" || a === "acknowledge_check") return "AIX 物件確認した";
  if (a) return `AIX ${a}`;
  return CHECK_PROMISE_RE.test(ourText) ? "返信（確認の約束）" : "返信（ほか）";
}

type M = { conversation_id: string; sender: string; text: string | null; created_at: string; staff_writer: string | null; staff_writer_confidence: string | null; staff_writer_source?: string | null; is_aix_generated: boolean | null };
type U = { conversation_id: string; aix_type: string | null; created_at: string };

async function main() {
  if (!nightOk()) { console.log("DB の全件読みは 22時〜翌8時だけ"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "120")) || 120, min = Number(arg("min", "5")) || 5;
  const since = new Date(Date.now() - days * DAY).toISOString();
  async function pageAll<T>(table: string, cols: string, apply: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await apply(sb.from(table).select(cols)).order("created_at", { ascending: true }).range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break;
    }
    return out;
  }
  const msgs = (await pageAll<M>("messages", "conversation_id, sender, text, created_at, staff_writer, staff_writer_confidence, staff_writer_source, is_aix_generated", (q) => q.gte("created_at", since))).filter((m) => !isTestConversation(m.conversation_id));
  const uses = (await pageAll<U>("aix_usage_logs", "conversation_id, aix_type, created_at", (q) => q.gte("created_at", since))).filter((u) => u.aix_type && !isTestConversation(u.conversation_id));
  const byConv = new Map<string, M[]>(); for (const m of msgs) (byConv.get(m.conversation_id) ?? byConv.set(m.conversation_id, []).get(m.conversation_id)!).push(m);
  const usesBy = new Map<string, U[]>(); for (const u of uses) (usesBy.get(u.conversation_id) ?? usesBy.set(u.conversation_id, []).get(u.conversation_id)!).push(u);

  type Row = { conv: string; when: "今の通" | "前24時間"; prev: string; cust: string; act: string };
  const rows: Row[] = [];
  let postApply = 0;
  for (const [conv, list] of byConv) {
    const us = usesBy.get(conv) ?? [];
    for (let k = 1; k < list.length; k++) {
      const first = list[k];
      if (first.sender === "customer" || list[k - 1].sender !== "customer") continue; // 塊の最初のこちらの通
      if (!(first.staff_writer === "takeuchi" && first.staff_writer_confidence === "sure")) continue;
      // 2026-12-02 作業員A（統括役の決め・L の調べ: 文の癖で「竹内さん」と付いた番に従業員の番が混ざる。直近8日の11件は端末で全部従業員）: --device-only で書き手が端末で決まった番だけ
      if (process.argv.includes("--device-only") && !["device", "group_speaker"].includes(String(first.staff_writer_source ?? ""))) continue;
      let j = k - 1; const burst: string[] = [];
      while (j >= 0 && list[j].sender === "customer") { burst.unshift(list[j].text ?? ""); j--; }
      const custAt = P(list[j + 1].created_at);
      const nowBrought = burst.some((t) => BROUGHT_RE.test(t));
      const prevBrought = list.slice(0, j + 1).some((m) => m.sender === "customer" && custAt - P(m.created_at) <= DAY && BROUGHT_RE.test(m.text ?? ""));
      if (!nowBrought && !prevBrought) continue;
      if (us.some((u) => u.aix_type === "application_push" && P(u.created_at) < custAt && custAt - P(u.created_at) < 60 * DAY)) { postApply++; continue; }
      const prevOurs = j >= 0 ? list[j].text : null;
      // 塊（次のお客様の通まで）の AIX と文
      let e = k; const ours: string[] = [];
      while (e < list.length && list[e].sender !== "customer") { ours.push(list[e].text ?? ""); e++; }
      const endAt = e < list.length ? P(list[e].created_at) : Infinity;
      const aixTypes = us.filter((u) => P(u.created_at) >= custAt && P(u.created_at) < endAt).map((u) => u.aix_type!);
      rows.push({ conv: conv.slice(0, 8), when: nowBrought ? "今の通" : "前24時間", prev: oursKindOf(prevOurs), cust: customerIntentOf(burst.join("\n")), act: actOf(aixTypes, ours.join("\n")) });
    }
  }
  const group = (key: (r: Row) => string) => {
    const g = new Map<string, Row[]>(); for (const r of rows) g.set(key(r), [...(g.get(key(r)) ?? []), r]);
    return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
  };
  const fmt = (rs: Row[]) => {
    const c = new Map<string, number>(); for (const r of rs) c.set(r.act, (c.get(r.act) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${n}（${Math.round((n / rs.length) * 100)}%）`).join("・");
  };
  console.log(`#744 持ち込みの番（竹内さん本人・${days}日・分け方 ${OURS_KIND_VERSION}）: ${rows.length}番（申込以降で除いた ${postApply}）`);
  console.log(`\n全体: ${fmt(rows)}`);
  const cands: string[] = [];
  for (const [k, rs] of group((r) => `${r.when}｜前の通 ${r.prev}`)) {
    console.log(`- ${k}（${rs.length}）: ${fmt(rs)}`);
    const top = fmt(rs).split("・")[0]; const share = Number(top.match(/（(\d+)%）/)?.[1] ?? 0);
    if (rs.length >= min && share >= 70) cands.push(`${k} → ${top}（n=${rs.length}）`);
    if (/確認の結果/.test(k)) for (const [k2, rs2] of group((r) => `${r.when}｜前の通 ${r.prev}｜お客様 ${r.cust}`).filter(([kk]) => kk.startsWith(k))) {
      console.log(`    - ${k2.split("｜").pop()}（${rs2.length}）: ${fmt(rs2)}`);
      const t2 = fmt(rs2).split("・")[0]; const s2 = Number(t2.match(/（(\d+)%）/)?.[1] ?? 0);
      if (rs2.length >= min && s2 >= 70) cands.push(`${k2} → ${t2}（n=${rs2.length}）`);
    }
  }
  console.log(`\n境目の表の案（n≥${min}・7割以上）:\n${cands.map((c) => `- ${c}`).join("\n") || "- なし"}`);
  // 2026-11-30: 朝の1枚（scripts/morning-a-digest.ts）が読む json
  const json = arg("json"); if (json) { const { writeFileSync } = await import("node:fs"); writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), kind: "a744", n: rows.length, decided: cands })); console.log(`書いた: ${json}`); }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
