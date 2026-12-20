// 実行: npx tsx app/lib/__tests__/route-weak-loop.test.ts
// 2026-12-16 作業員W4（台帳 #687）: 一番弱い駅を直しの輪のどこで止まっているかまで1行に
import { routeWeakLoop, routeWeakLoopLine, stationLabelOf, stationOfSource, itemIsForStation, routeWeakLoopMorningOn } from "../route-weak-loop";
let pass = 0, fail = 0;
const t = (name: string, c: boolean) => { if (c) pass++; else { fail++; console.log(`  ✗ ${name}`); } };

t("駅の名前（本線）", stationLabelOf("viewing_scheduled") === "内覧予定");
t("駅の名前（分かれ道）", stationLabelOf("分:move_in_later") === "入居時期が先");
t("知らない鍵はそのまま", stationLabelOf("xxx") === "xxx");
t("source から駅", stationOfSource("scripts/audit-route-station-daily.ts（作業員A・#687）・分:considering") === "分:considering");
t("題で駅を当てる（鍵・名前）", itemIsForStation("地図の穴: station=viewing_scheduled", "viewing_scheduled", "内覧予定") && itemIsForStation("分かれ道「入居時期が先」の次の一手", "分:move_in_later", "入居時期が先"));
t("関係ない題は当てない", !itemIsForStation("見積書の直し", "viewing_scheduled", "内覧予定"));
t("既定 off", !routeWeakLoopMorningOn({}) && routeWeakLoopMorningOn({ ROUTE_WEAK_LOOP_MORNING: "on" }));

const rows = Array.from({ length: 8 }, (_, i) => ({ day: `2026-12-${String(12 - i).padStart(2, "0")}`, station: "viewing_scheduled", weak: 3.365 + (i === 7 ? 0.004 : 0), n: 48 }));
const items = [
  { id: 1293, stage: "built_off", title: "VIEWING_SCHEDULED_STATE_LINE: 内覧予定の駅に…" },
  { id: 872, stage: "built_off", title: "APPLY_ROUTE_GREETING_SENT_SKIP（…内覧予定の番は…）" },
  { id: 980, stage: "todo", title: "地図の穴: route:progress_60d/station=viewing_scheduled" },
  { id: 739, stage: "on", title: "地図の土台の空き: 材料が無い駅 17（内覧予定・…）" },
  { id: 1, stage: "todo", title: "見積書の直し" },
];
const stale = routeWeakLoop(rows, items, "2026-12-16")!;
t("4日前の数は古い", stale.ageDays === 4 && stale.stale);
t("古い時の次の一手は数を直す", stale.next.kind === "fix_counts");
t("8日続けて1位・動き小＝止まっている", stale.sameDays === 8 && stale.stuck);
t("台帳の段を数える（駅の物だけ）", stale.counts.built_off === 2 && stale.counts.todo === 1 && stale.counts.on === 1);
const fresh = routeWeakLoop(rows, items, "2026-12-13")!;
t("新しい数なら作った off を試験へ（新しい id から）", !fresh.stale && fresh.next.kind === "exam" && fresh.next.ids[0] === 1293);
const onlyTodo = routeWeakLoop(rows, items.filter((x) => x.stage === "todo"), "2026-12-12")!;
t("todo だけなら候補を作る", onlyTodo.next.kind === "make_candidate" && onlyTodo.ageDays === 0);
t("台帳に無ければ足す", routeWeakLoop(rows, [], "2026-12-12")!.next.kind === "add_ledger");
const swapped = routeWeakLoop([{ day: "2026-12-12", station: "分:considering", weak: 2, n: 14 }, ...rows.slice(1)], items, "2026-12-12")!;
t("1位が替わった日は1日目", swapped.sameDays === 1 && !swapped.stuck && swapped.label === "検討・保留");
t("行が無ければ null", routeWeakLoop([], items, "2026-12-12") === null && routeWeakLoopLine(null) === null);
const line = routeWeakLoopLine(stale)!;
t("1行に駅・何日前・止まり・次", line.includes("内覧予定") && line.includes("4日前") && line.includes("直しが回っていない") && line.includes("晩の費用0の仕事"));
console.log(`route-weak-loop: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
