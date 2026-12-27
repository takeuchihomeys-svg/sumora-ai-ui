// 申込までの地図の「今どこ」の読み違い（app/lib/route-station-misread.ts）
// 実行: npx tsx app/lib/__tests__/route-station-misread.test.ts（全 PASS で exit 0）
import { stationMisreadsOf, misreadMetricRowsOf, misreadRowsOfTurns, MISREAD_METRIC, MISREAD_ALL_METRIC, MISREAD_SENT_AIX, type MisreadRow, type TurnVectorRow, type SentAixRow, type ViewingRow } from "../route-station-misread";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const R = (o: Partial<MisreadRow>): MisreadRow => ({ conv: "c1", at: "2026-10-10T03:00:00Z", node: "proposing", branch: null, act: "reply:answer", rt: null, detail: null, ...o });

const a = stationMisreadsOf([
  R({ at: "2026-10-10T03:00:00Z", node: "proposing", act: "aix:estimate_sheet" }),
  R({ at: "2026-10-11T03:00:00Z", node: "proposing" }), // 見積を送った後なのに提案中
  R({ at: "2026-10-12T03:00:00Z", node: "estimate" }), // 正しい
]);
ok("見積の後なのに見積より前の駅", a.length === 1 && a[0].kind === "after_estimate" && a[0].at.startsWith("2026-10-11"), a);
ok("条件の言い直しの番は戻りが正しい（数えない）・その後も前の送付を忘れる", stationMisreadsOf([
  R({ at: "2026-10-10T03:00:00Z", act: "aix:estimate_sheet" }), R({ at: "2026-10-11T03:00:00Z", node: "pickup", rt: "condition_feedback" }), R({ at: "2026-10-12T03:00:00Z", node: "proposing" }),
]).length === 0);
ok("分かれ道の番は数えない", stationMisreadsOf([R({ act: "aix:estimate_sheet" }), R({ at: "2026-10-11T03:00:00Z", branch: "brought_property" })]).length === 0);
ok("30日より前の送付は数えない", stationMisreadsOf([R({ act: "aix:estimate_sheet" }), R({ at: "2026-11-20T03:00:00Z" })]).length === 0);
const b = stationMisreadsOf([R({ act: "aix:meeting_place", node: "viewing_arrange" }), R({ at: "2026-10-11T03:00:00Z", node: "estimate" })]);
ok("待ち合わせ場所の後なのに内覧予定より前（見積と重なる時は強い方1つ）", b.length === 1 && b[0].kind === "after_meeting_place", b);
ok("内覧の日が過ぎたのに内覧予定のまま", stationMisreadsOf([R({ node: "viewing_scheduled", at: "2026-10-29T03:00:00Z", detail: "10/28(水)17:00" })])[0]?.kind === "viewing_passed"
  && stationMisreadsOf([R({ node: "viewing_scheduled", at: "2026-10-27T03:00:00Z", detail: "10/28(水)17:00" })]).length === 0);
ok("会話をまたいで覚えない", stationMisreadsOf([R({ act: "aix:estimate_sheet" }), R({ conv: "c2", at: "2026-10-11T03:00:00Z" })]).length === 0);
ok("送付の記録（sentBefore）があれば、行に無い AIX の送付も前の送付として読む", stationMisreadsOf([R({ at: "2026-10-11T03:00:00Z", sentBefore: { estimate_sheet: "2026-10-10T05:00:00Z" } })])[0]?.kind === "after_estimate");
ok("条件の言い直しより前の送付の記録は読まない", stationMisreadsOf([
  R({ at: "2026-10-11T03:00:00Z", node: "pickup", rt: "condition_feedback", sentBefore: { estimate_sheet: "2026-10-10T05:00:00Z" } }),
  R({ at: "2026-10-12T03:00:00Z", node: "proposing", sentBefore: { estimate_sheet: "2026-10-10T05:00:00Z" } }),
]).length === 0);
const mr = misreadMetricRowsOf([R({ act: "aix:estimate_sheet" }), R({ at: "2026-10-11T03:00:00Z" }), R({ at: "2026-10-12T03:00:00Z", node: "estimate" }), R({ conv: "c3" })]);
ok("毎朝の1枚の行", mr[0].metric === "route:station_misread" && mr[0].value === 25 && mr[0].n === 4 && mr.find((x) => x.metric === "route:station_misread:after_estimate")?.value === 1);
// ─── 2026-12-28 作業員W1（#657・統括役 12/28「物差しは割らない・全部の記録は route:station_misread:all・窓と同じ関数」） ───
const winRows = [R({ act: "aix:estimate_sheet" }), R({ at: "2026-10-11T03:00:00Z" }), R({ at: "2026-10-12T03:00:00Z", node: "estimate" }), R({ conv: "c3" })];
const w = misreadMetricRowsOf(winRows), al = misreadMetricRowsOf(winRows, MISREAD_ALL_METRIC);
ok("全部の記録の名前は窓の頭＋:all（定義は1つ）", MISREAD_ALL_METRIC === "route:station_misread:all" && MISREAD_METRIC === "route:station_misread" && al[0].metric === "route:station_misread:all");
ok("同じ行なら窓と全部の記録で数が同じ（名前の頭だけ違う）", w.length === al.length && w.every((x, i) => x.value === al[i].value && x.n === al[i].n && al[i].metric === x.metric.replace(MISREAD_METRIC, MISREAD_ALL_METRIC)), { w, al });
ok("型の名前は窓と同じ並び（:all:<型>）", al.slice(1).map((x) => x.metric.replace(`${MISREAD_ALL_METRIC}:`, "")).join(",") === w.slice(1).map((x) => x.metric.replace(`${MISREAD_METRIC}:`, "")).join(","));

const TV = (o: Partial<TurnVectorRow>): TurnVectorRow => ({ conversation_id: "c1", turn_at: "2026-10-11T03:00:00Z", route_node: "proposing", route_branch: null, act_kind: "reply", aix_type: null, ...o });
const AX = (o: Partial<SentAixRow>): SentAixRow => ({ conversation_id: "c1", aix_type: "estimate_sheet", created_at: "2026-10-10T05:00:00Z", ...o });
const VH = (o: Partial<ViewingRow>): ViewingRow => ({ conversation_id: "c1", scheduled_date: "2026-10-20", status: "scheduled", created_at: "2026-10-09T00:00:00Z", ...o });
const t1 = misreadRowsOfTurns([
  TV({ turn_at: "2026-10-10T05:00:00Z", act_kind: "aix", aix_type: "estimate_sheet" }),
  TV({ turn_at: "2026-10-11T03:00:00Z", act_kind: "both", aix_type: "property_send" }),
  TV({ turn_at: "2026-10-12T03:00:00Z", act_kind: null, route_branch: "condition_change" }),
], [AX({})], [VH({}), VH({ scheduled_date: "2026-10-25", created_at: "2026-10-10T00:00:00Z", status: "キャンセル" }), VH({ scheduled_date: "2026-10-30", created_at: "2026-10-11T12:00:00Z" })]);
ok("act: aix／both は aix:<種類>・ほかは act_kind のまま・空は空", t1[0].act === "aix:estimate_sheet" && t1[1].act === "aix:property_send" && t1[2].act === "", t1.map((x) => x.act));
ok("送付の記録は番より前の物だけ（同じ時刻の番は入れない）", Object.keys(t1[0].sentBefore ?? {}).length === 0 && t1[1].sentBefore?.estimate_sheet === "2026-10-10T05:00:00Z", t1.map((x) => x.sentBefore));
ok("内覧の日は番より前に作られた取消でない一番新しい予定（M/D）", t1[0].detail === "10/20" && t1[1].detail === "10/20" && t1[2].detail === "10/30", t1.map((x) => x.detail));
ok("条件変更の分かれ道は条件の言い直し（rt=condition_feedback）", t1[2].rt === "condition_feedback" && t1[0].rt === null && t1[2].branch === "condition_change");
ok("30日より前の送付・別の会話の送付・床に使わない種類は入れない", Object.keys(misreadRowsOfTurns([TV({ turn_at: "2026-11-20T03:00:00Z" })], [AX({}), AX({ conversation_id: "c2", created_at: "2026-11-19T00:00:00Z" }), AX({ aix_type: "property_send", created_at: "2026-11-19T00:00:00Z" })], [])[0].sentBefore ?? {}).length === 0);
ok("同じ種類は一番新しい送付", misreadRowsOfTurns([TV({ turn_at: "2026-10-20T03:00:00Z" })], [AX({}), AX({ created_at: "2026-10-15T00:00:00Z" }), AX({ created_at: "2026-10-12T00:00:00Z" })], [])[0].sentBefore?.estimate_sheet === "2026-10-15T00:00:00Z");
// 通しで: 見積の後なのに提案の駅＝読み違い1・番より後の送付は数えない（悪い入力）
const e2e = stationMisreadsOf(misreadRowsOfTurns([TV({ turn_at: "2026-10-10T03:00:00Z", route_node: "pickup" }), TV({ turn_at: "2026-10-11T03:00:00Z" })], [AX({})], []));
ok("通し: 見積を送った後の提案の駅は after_estimate", e2e.length === 1 && e2e[0].kind === "after_estimate" && e2e[0].at.startsWith("2026-10-11"), e2e);
ok("通し: 送付が番より後なら数えない", stationMisreadsOf(misreadRowsOfTurns([TV({ turn_at: "2026-10-09T03:00:00Z" })], [AX({})], [])).length === 0);
ok("通し: 取消の内覧は過ぎた日に数えない", stationMisreadsOf(misreadRowsOfTurns([TV({ route_node: "viewing_scheduled", turn_at: "2026-10-28T03:00:00Z" })], [], [VH({ scheduled_date: "2026-10-25", status: "cancelled" })])).length === 0
  && stationMisreadsOf(misreadRowsOfTurns([TV({ route_node: "viewing_scheduled", turn_at: "2026-10-28T03:00:00Z" })], [], [VH({ scheduled_date: "2026-10-25" })]))[0]?.kind === "viewing_passed");
ok("床に使う種類は SENT_FLOOR の3つ（読む側の台本も同じ一覧）", [...MISREAD_SENT_AIX].sort().join(",") === "estimate_sheet,meeting_place,viewing_invite");

console.log(`route-station-misread: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
