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
// 2026-12-01 作業員C: 見送りの網（detectPropertyPass の wide にそろえる）と本番の取り違えの照らし
import { passTimesOf, leafWithPass, prodMixupOf } from "../property-map";
{
  const eq = (a: string, b: string) => a.replace(/\s/g, "").includes(b.replace(/\s/g, "")) || b.replace(/\s/g, "").includes(a.replace(/\s/g, ""));
  const rA = room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }], { key: "a", names: ["セレニテ阿波座"] }) as never;
  const rB = room([{ at: "2026-11-01T00:00:10Z", kind: "sent" }], { key: "b", names: ["ルッソ豊中"] }) as never;
  const rOld = room([{ at: "2026-10-01T00:00:00Z", kind: "sent" }], { key: "old", names: ["昔の物件"] }) as never;
  const det = (text: string) => /セレニテはあまり好きじゃ/.test(text) ? { object: "セレニテ", basis: "named" } : /こちらの2件はパス/.test(text) ? { object: "こちらの2件", basis: "demonstrative" } : null;
  const msgs = [{ sender: "staff", text: "2件お送りします", created_at: "2026-11-01T00:00:20Z" }, { sender: "customer", text: "こちらの2件はパスします", created_at: "2026-11-01T01:00:00Z" }];
  const pm = passTimesOf(msgs, [rA, rB, rOld], det, eq);
  t("指し示しの見送りは直前に送ったまとまりだけ", pm.has("a") && pm.has("b") && !pm.has("old"));
  const pm2 = passTimesOf([{ sender: "customer", text: "少しセレニテはあまり好きじゃありません", created_at: "2026-11-02T00:00:00Z" }], [rA, rB], det, eq);
  t("名前の見送りはその物件だけ", pm2.has("a") && !pm2.has("b"));
  t("見送りの時刻で段が見送りになる", leafWithPass(rA, "2026-11-02T00:00:00Z").stage === "passed" && leafWithPass(rA, null).stage === "sent");
  t("本番の取り違え", prodMixupOf({ brainProp: "セレニテ阿波座", staffProps: ["セレニテ阿波座 403"], same: eq }) === "match" && prodMixupOf({ brainProp: "ルッソ豊中", staffProps: ["セレニテ阿波座"], same: eq }) === "miss" && prodMixupOf({ brainProp: null, staffProps: ["x"], same: eq }) === "brain_null" && prodMixupOf({ brainProp: "x", staffProps: [], same: eq }) === "no_staff_property");
  console.log(`property-map（見送り・本番の取り違え）: PASS ${pass} / FAIL ${fail}`);
  if (fail) process.exitCode = 1;
}
