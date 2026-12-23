// scripts/audit-no-unasked-promise.ts — REPLY_NO_UNASKED_PROMISE を本番の実際の番に当てる（読むだけ・LLM なし・DB は書かない）
//
// 2026-12-13 作業員W4（竹内さんの決め 1ce03414「答えるだけの番は約束を付けないのが基本」）。
//   line_watch_turns の返信の番（verdict_detail.path=返信・下書きあり）に、app/lib/no-unasked-promise.ts の applyNoUnaskedPromise を当て、
//   当たる番を「直る（下書きが頼まれていない約束を書き・実送信は書いていない）」「悪くなる（実送信も同じ種類の約束を書いた）」
//   「変化なし（下書きにもともと無い）」に分ける。営業時間（9〜22時）は回さない（全件読み）。
// 実行: npx tsx --env-file=.env.local scripts/audit-no-unasked-promise.ts [--days=30] [--show=fix,worse]
import { supabase as sb } from "../app/lib/supabase-server";
import { applyNoUnaskedPromise } from "../app/lib/no-unasked-promise";
import { staffActsOf } from "../app/lib/customer-sim-shadow";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const SHOW = new Set(arg("show", "fix,worse").split(","));
const P = (s: string) => Date.parse(s);
const STAFF_SEARCH_RE = /探させて|お探し(?:させて|いたし|致し)|ピックアップ(?:させて|いたし|致し)|出次第[^\n。]{0,20}お送り/;
const kindsOf = (t: string, staff: boolean) => {
  const a = staffActsOf(t); const k = new Set<string>();
  if (a.has("pickup_promise") || (staff && STAFF_SEARCH_RE.test(t))) k.add("pickup");
  if (a.has("estimate_promise") || (staff && /見積[^\n。]{0,12}お送り/.test(t))) k.add("estimate");
  return k;
};
type Row = { id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; scene_key: string | null; tpo_label: string | null; verdict: string | null; verdict_detail: { path?: string } | null; draft_last: string | null; staff_texts: Array<{ text: string }> | null; decision_id: string | null; materials: { reply?: { spec?: { filterTopics?: string[] } } } | null };

(async () => {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  if (h >= 9 && h < 22 && !process.argv.includes("--force")) { console.log("営業時間（9〜22時）は全件読みをしない（--force で回す）"); return; }
  const since = new Date(Date.now() - DAYS * 86400e3).toISOString();
  const rows: Row[] = [];
  for (let off = 0; ; off += 500) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, customer_last_at, scene_key, tpo_label, verdict, verdict_detail, draft_last, staff_texts, decision_id, materials").gte("customer_turn_at", since).order("customer_turn_at").range(off, off + 499);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 500) break;
  }
  const tgt = rows.filter((r) => r.verdict_detail?.path === "返信" && r.verdict && r.verdict !== "na" && r.draft_last);
  const decIds = [...new Set(tgt.map((r) => r.decision_id).filter((x): x is string => !!x))];
  const dig = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < decIds.length; i += 50) {
    const { data } = await sb.from("brain_decision_logs").select("id, digest").in("id", decIds.slice(i, i + 50));
    for (const d of (data ?? []) as Array<{ id: string; digest: Record<string, unknown> | null }>) dig.set(d.id, d.digest ?? {});
  }
  const cnt: Record<string, number> = {};
  const GATE_WHY = new Set(["brought", "searching_said"]);
  const gate: Record<string, { draftPromise: number; staffSaid: number; staffNot: number; takeuchiNot: number; byKind: Record<string, number>; ids: string[] }> = {};
  for (const r of tgt) {
    const dg = (r.decision_id ? dig.get(r.decision_id) : null) ?? {};
    const { data: ms } = await sb.from("messages").select("created_at, text").eq("conversation_id", r.conversation_id).eq("sender", "customer").gte("created_at", new Date(P(r.customer_turn_at) - 1000).toISOString()).lte("created_at", r.customer_last_at ?? r.customer_turn_at).order("created_at");
    const cust = ((ms ?? []) as Array<{ text: string | null }>).map((m) => m.text ?? "").join("\n");
    const res = applyNoUnaskedPromise({
      on: true, topics: r.materials?.reply?.spec?.filterTopics ?? [], direction: typeof dg.dir === "string" ? dg.dir : null,
      input: {
        customerText: cust, conditionChangeType: typeof dg.cond === "string" ? dg.cond : null,
        conditionPresented: /^条件/.test(r.tpo_label ?? "") || r.scene_key === "返信:条件提示", ackOnly: r.scene_key === "返信:短い了承・お礼",
        openPickupPromise: /ピックアップ約束(?:中|未履行|への了承)/.test(r.tpo_label ?? ""), farMoveIn: /far_move_in/.test(String(dg.ds ?? "")),
      },
    });
    let cls = "not_applied";
    if (res.applied) {
      const unasked = ["pickup", "estimate"].filter((k) => !res.asked.includes(k as "pickup" | "estimate"));
      const staffT = (r.staff_texts ?? []).map((x) => x.text).join("\n");
      const sK = kindsOf(staffT, true), dK = kindsOf(r.draft_last ?? "", false);
      cls = unasked.some((k) => sK.has(k)) ? (unasked.some((k) => dK.has(k)) ? "worse" : "worse_nodraft") : unasked.some((k) => dK.has(k)) ? "fix" : "no_change";
      if (SHOW.has(cls) || (cls === "worse_nodraft" && SHOW.has("worse"))) {
        console.log(`[${cls}] #${r.id} ${r.conversation_id.slice(0, 8)} ${r.customer_turn_at.slice(0, 16)} ${r.scene_key} 外した話題=${JSON.stringify(res.dropped)}`);
        console.log(`  客: ${cust.replace(/\n/g, " / ").slice(-160)}`);
        console.log(`  下書き: ${(r.draft_last ?? "").replace(/\n/g, " ").slice(0, 200)}`);
        console.log(`  実送信: ${staffT.replace(/\n/g, " ").slice(0, 200)}\n`);
      }
    }
    cnt[cls] = (cnt[cls] ?? 0) + 1;
    // 2026-12-23 W1（統括役の頼み・19520・21054・21342）: 入口（答えるだけの番の読み）が「頼まれた」と読んで当てなかった番のうち、
    //   下書きはその約束を書き・スタッフは言っていない番を型ごとに数える（件数が多ければ質の直しの次の候補・1件の狭い直しはしない）
    if (!res.applied && GATE_WHY.has(res.why)) {
      const sK = kindsOf((r.staff_texts ?? []).map((x) => x.text).join("\n"), true), dK = kindsOf(r.draft_last ?? "", false);
      if (dK.size) {
        const g = (gate[res.why] ??= { draftPromise: 0, staffSaid: 0, staffNot: 0, takeuchiNot: 0, byKind: {}, ids: [] });
        const notSaid = [...dK].filter((k) => !sK.has(k));
        g.draftPromise++;
        if (!notSaid.length) g.staffSaid++;
        else {
          g.staffNot++;
          if ((r.verdict_detail as unknown as { staff_writer?: string } | null)?.staff_writer === "takeuchi") g.takeuchiNot++;
          for (const k of notSaid) g.byKind[k] = (g.byKind[k] ?? 0) + 1;
          if (g.ids.length < 30) g.ids.push(`#${r.id} ${r.conversation_id.slice(0, 8)} ${r.scene_key ?? "-"}`);
        }
      }
    }
  }
  console.log(`返信の番 ${tgt.length}（${DAYS}日）`, cnt);
  console.log(`\n入口が「頼まれた」と読んで当てなかった番（not_applied・why=${[...GATE_WHY].join("／")}）で、下書きが約束（ピックアップ・見積）を書いた番:`);
  for (const [why, g] of Object.entries(gate)) {
    console.log(`  ${why}: 下書きに約束 ${g.draftPromise}・スタッフも言った ${g.staffSaid}・スタッフは言っていない ${g.staffNot}（うち竹内さんの番 ${g.takeuchiNot}・種類 ${JSON.stringify(g.byKind)}）`);
    for (const x of g.ids) console.log(`    ${x}`);
  }
})();
