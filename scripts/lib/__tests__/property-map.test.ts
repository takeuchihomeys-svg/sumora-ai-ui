// 物件の地図（scripts/lib/property-map.ts）
// 実行: npx tsx scripts/lib/__tests__/property-map.test.ts（全 PASS で exit 0）
import { leafOf, propertyMapOf, mixupStageOf } from "../property-map";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error("FAIL", n); } };
const room = (events: Array<{ at: string; kind: string; topic?: string }>, o: Record<string, unknown> = {}) => ({ key: "k", ref: {} as never, names: ["テスト101"], events: events.map((e) => ({ by: "record" as const, ...e })) as never, sentByUs: true, origin: "ours" as const, ...o });
t("送っただけ", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }])).stage === "sent");
t("見積まで", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T01:00:00Z", kind: "estimate" }])).stage === "estimate");
t("内覧が決まった", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-02T00:00:00Z", kind: "viewing_set" }])).stage === "viewing_set");
t("見送り", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T02:00:00Z", kind: "customer_ask", topic: "ng" }])).stage === "passed");
t("募集終了", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T02:00:00Z", kind: "check_ended" }])).stage === "ended");
const re = leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T00:10:00Z", kind: "recommended" }, { at: "2026-11-03T00:00:00Z", kind: "sent" }]));
t("1時間以内は1回・日を空けた送りは出し直し", re.sendCount === 2 && re.resent);
const rp = leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T02:00:00Z", kind: "customer_ask", topic: "ng" }, { at: "2026-11-05T00:00:00Z", kind: "recommended" }]));
t("見送りの後の出し直し", rp.resentAfterPass);
const m = propertyMapOf({ rooms: [room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }]) as never], turnTargets: [] });
t("地図の段の数", m.byStage.sent === 1 && m.resent === 0);
t("取り違えの段", mixupStageOf(m.leaves, "テスト101", (a, b) => a === b) === "sent" && mixupStageOf(m.leaves, "別", (a, b) => a === b) === "none");
console.log(`property-map: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exitCode = 1;
