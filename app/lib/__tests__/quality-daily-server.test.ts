// app/lib/__tests__/quality-daily-server.test.ts — 見張りの判定の後の返信の一致（2026-11-21 作業員N）
//   実行: npx tsx app/lib/__tests__/quality-daily-server.test.ts
import { replyMatchOf, qualityDailyFromEvalOn } from "../quality-daily-server";
import { needsFix, groupOf } from "../../../scripts/lib/self-improve-growth";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

t("既定 on・=off で止める", qualityDailyFromEvalOn({}) && !qualityDailyFromEvalOn({ QUALITY_DAILY_FROM_EVAL: "off" }));
const m = replyMatchOf([{ verdict: "same", writer: "takeuchi" }, { verdict: "different", writer: "takeuchi" }, { verdict: "same_meaning", writer: "employee" }, { verdict: "partial", writer: null }]);
t("全体の一致", m.all.n === 4 && m.all.value === 50);
t("竹内さんの番", m.takeuchi.n === 2 && m.takeuchi.value === 50);
t("番が無い日は null", replyMatchOf([]).all.value === null);

// 伸びしろの見張り（毎朝の1枚と同じ決まり）
t("前の日より下がった＝down", needsFix(60, 70, 50, 10) === "down");
t("前の週から上がっていない＝flat", needsFix(70, 65, 70, 10) === "flat");
t("上がった＝候補にしない", needsFix(80, 70, 60, 10) === null);
t("数が少ない日は見ない", needsFix(10, 90, 90, 2) === null);
t("直した割合は低い方が良い", needsFix(95, 90, 97, 10, 3, false) === "down" && needsFix(80, 85, 90, 10, 3, false) === null);
t("種類の分け", groupOf("property_send") === "物件" && groupOf("property_check_result") === "物件確認" && groupOf("estimate_sheet") === "見積" && groupOf("meeting_place") === "内覧" && groupOf("phone_call") === "電話" && groupOf("x") === "その他");

// 2026-12-25 作業員W2（#1720 ③ 手の一致）: 読む形（本文を読まない・判定の付いた番だけ・頁読み・判断の id で cdv）・YUMA を外す・記録の前の日は読まない・書く形・cron の置き場
(async () => {
  const { loadDecisionHandDay, refreshDecisionHandDays } = await import("../quality-daily-server");
  const { YUMA_CONVERSATION_ID } = await import("../test-conversations");
  const { HAND_METRIC_CANDS } = await import("../conductor-decision-hand");
  type Op = [string, unknown[]];
  const mk = (res: Record<string, unknown[]>) => {
    const calls: Array<{ table: string; ops: Op[] }> = [];
    const sb = {
      from(table: string) {
        const c = { table, ops: [] as Op[] };
        calls.push(c);
        const q: Record<string, unknown> = {};
        for (const op of ["select", "gte", "lt", "not", "neq", "eq", "in", "order", "range", "limit", "upsert"]) q[op] = (...a: unknown[]) => { c.ops.push([op, a]); return q; };
        q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: res[table] ?? [], error: null }).then(ok);
        return q;
      },
    };
    return { sb, calls };
  };
  const cdv = { v: "v1", p: "reply", c: ["reply", "aix:estimate_sheet"], sg: { m: "" } };
  const { sb, calls } = mk({
    line_watch_turns: [
      { conversation_id: "c1", decision_id: "d1", brain_action: "", verdict: "same", writer: "takeuchi", fm: { v: "fm1", kind: "text" }, t0: null, staff_aix: [] },
      { conversation_id: "c2", decision_id: "d2", brain_action: "", verdict: "different", writer: "employee", fm: null, t0: null, staff_aix: [{ at: "2026-12-25T03:00:00Z", aix_type: "estimate_sheet" }] },
      { conversation_id: YUMA_CONVERSATION_ID, decision_id: "d3", brain_action: "", verdict: "same", writer: "takeuchi", fm: { v: "fm1", kind: "text" }, t0: null, staff_aix: [] },
    ],
    brain_decision_logs: [{ id: "d1", cdv }, { id: "d2", cdv }, { id: "d3", cdv }],
  });
  const one = await loadDecisionHandDay(sb as never, "2026-12-25");
  t("手の一致: YUMA を外して2番・竹内さん1・従業員1（控えの列から AIX）", one.turns === 2 && one.agg.all.n === 2 && one.agg.takeuchi.cands === 100 && one.agg.employee.cands === 100 && one.agg.employee.pick === 0 && one.agg.all.fm.computed === 1);
  const lw = calls.find((c) => c.table === "line_watch_turns")!.ops;
  const sel = String(lw.find(([o]) => o === "select")?.[1]?.[0] ?? "");
  const cols = sel.split(",").map((x) => x.trim());
  t("手の一致: 本文を読まない（staff_texts は最初の文の時刻だけ・draft なし）", cols.includes("t0:staff_texts->0->>at") && !cols.includes("staff_texts") && !/draft|final_check|materials/.test(sel));
  t("手の一致: 判定の付いた番だけ（未判定・na を除く・判断の id あり）・頁読み", lw.some(([o, a]) => o === "not" && a[0] === "verdict") && lw.some(([o, a]) => o === "neq" && a[0] === "verdict" && a[1] === "na") && lw.some(([o, a]) => o === "not" && a[0] === "decision_id") && lw.some(([o, a]) => o === "order" && a[0] === "id") && lw.some(([o]) => o === "range"));
  t("手の一致: 日は JST の0時から24時間", lw.some(([o, a]) => o === "gte" && a[1] === "2026-12-24T15:00:00.000Z") && lw.some(([o, a]) => o === "lt" && a[1] === "2026-12-25T15:00:00.000Z"));
  const bd = calls.find((c) => c.table === "brain_decision_logs")!.ops;
  t("手の一致: 判断の記録は id で cdv だけ（100件ずつ・上限つき）", String(bd.find(([o]) => o === "select")?.[1]?.[0]) === "id, cdv:digest->cdv" && bd.some(([o, a]) => o === "in" && a[0] === "id") && bd.some(([o, a]) => o === "limit" && a[0] === 100));
  // 書く: 記録の前の日（12/25 より前）は読まない・書かない＝12/27 の夜は 12/26・12/25 の2日分（12/24 は飛ばす）
  const w = mk({ line_watch_turns: [], brain_decision_logs: [] });
  const n = await refreshDecisionHandDays(w.sb as never, 3, Date.parse("2026-12-27T11:40:00Z"));
  const reads = w.calls.filter((c) => c.table === "line_watch_turns").length;
  const up = w.calls.find((c) => c.table === "quality_daily")?.ops.find(([o]) => o === "upsert");
  const upRows = (up?.[1]?.[0] ?? []) as Array<{ day: string; metric: string; scope: string }>;
  t("手の一致: 記録の前の日は読まない（3日のうち2日）・2日 × 3 scope × 2本を入れ直す（day,metric,scope）", n === 12 && reads === 2 && upRows.length === 12 && !upRows.some((r) => r.day < "2026-12-25") && upRows.some((r) => r.metric === HAND_METRIC_CANDS && r.scope === "takeuchi") && (up?.[1]?.[1] as { onConflict?: string })?.onConflict === "day,metric,scope");
  const none = mk({});
  t("手の一致: 全部が記録の前なら何も書かない", (await refreshDecisionHandDays(none.sb as never, 3, Date.parse("2026-12-25T11:40:00Z"))) === 0 && !none.calls.some((c) => c.table === "quality_daily"));
  // cron の置き場: 見張りの判定の後（dry でない時）・返信の一致の後・2つのスイッチ・try で包む
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const src = readFileSync(join(__dirname, "..", "..", "api", "cron", "line-watch-eval", "route.ts"), "utf8").split(/\r?\n/);
  const iDry = src.findIndex((l) => l.includes("if (!dry) {"));
  const iReply = src.findIndex((l) => l.includes("refreshReplyMatchDays(supabase"));
  const iHand = src.findIndex((l) => l.includes("refreshDecisionHandDays(supabase"));
  const iFinish = src.findIndex((l) => l.includes("await finishCronLog(logId"));
  t("cron: 手の一致は dry でない時・返信の一致の後・終わりの記録の前に1回", iDry > 0 && iDry < iReply && iReply < iHand && iHand < iFinish && src.filter((l) => l.includes("refreshDecisionHandDays(")).length === 1);
  t("cron: QUALITY_DAILY_FROM_EVAL と CONDUCTOR_DECISION_RECORD の両方で止まる・try で包む", /qualityDailyFromEvalOn\(\) && cd\.conductorDecisionRecordOn\(\)/.test(src[iHand]) && src.slice(iReply + 1, iHand).some((l) => /^\s*try \{/.test(l)) && src.slice(iHand, iFinish).some((l) => /catch \(e\)/.test(l)));
  console.log(`\n${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
})();
