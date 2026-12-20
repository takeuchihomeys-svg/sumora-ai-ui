// 2026-12-09 作業員C: こだわりの地図の (a) の監査の決め（audit-pref-map-a-core.ts）の試験
// 実行: npx tsx scripts/lib/__tests__/audit-pref-map-a-core.test.ts
import { mapForAudit, writerOf, isAutoWrite, arbiterReplayRow, judgeReplayRow, tiersReplay, countLine, type HistRow } from "../audit-pref-map-a-core";
import { buildConditionTiers } from "../../../app/lib/condition-tiers";
import type { PrefMap } from "../../../app/lib/pref-map";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("NG", n, x ?? ""); } };
const pc = { id: "p1", status: null, created_at: "2026-11-01T00:00:00Z", desired_area: "難波", floor_plan: "1DK〜1LDK", rent_max: 80000, building_age: 20, condition_tiers: null };

// 地図
ok("stored: 保存の地図が無ければ null", mapForAudit(pc, "stored", "2000-01-01T00:00:00Z") === null);
const m = mapForAudit(pc, "columns", "2000-01-01T00:00:00Z");
ok("columns: 埋め戻しと同じ作りで項目がある", !!m && m.items.length > 0 && m.items.every((x) => x.src === "columns"));

// 書き手
ok("書き手と発言の id", JSON.stringify(writerOf("p4:abc")) === JSON.stringify({ writer: "p4", messageId: "abc" }) && writerOf("screen_edit").writer === "screen_edit");
ok("自動の書き手だけ", isAutoWrite({ source_message_id: "format:x" }) && !isAutoWrite({ source_message_id: "screen_edit" }) && !isAutoWrite({ source_message_id: "scope:temporary（brain）" }));

// arbiter: 12/03 の実物の形（「この物件はないですか？」で間取りを狭めた）
const h: HistRow = { id: "h1", property_customer_id: "p1", changed_field: "floor_plan", old_value: "1DK〜1LDK", new_value: "1DK", source_message_id: "brain_bridge:m1", created_at: "2026-12-03T05:44:00Z" };
const msg = { text: "この物件はないですか？", created_at: "2026-12-03T05:40:00Z" };
const later: HistRow[] = [{ ...h, id: "h2", old_value: "1DK", new_value: "1DK〜1LDK", source_message_id: "condition_brain:m2", created_at: "2026-12-03T05:56:00Z" }];
const r1 = arbiterReplayRow({ h, map: m, msg, later, nowValue: "1DK〜1LDK" });
ok("狭めて元に戻った → 止めた・正しい候補", r1.action === "skip" && r1.outcome === "止めた・後で元に戻った（正しい候補）", r1);
const r2 = arbiterReplayRow({ h, map: m, msg, later: [], nowValue: "1DK" });
ok("狭めて今も残る → 誤り候補", r2.outcome === "止めた・値が今も残る（誤り候補）", r2);
const r3 = arbiterReplayRow({ h: { ...h, source_message_id: "screen_edit" }, map: m, msg, later: [], nowValue: "1DK" });
ok("人の直しは書く", r3.action === "write");
const r4 = arbiterReplayRow({ h: { ...h, new_value: "1DK〜2LDK" }, map: m, msg, later: [], nowValue: "1DK〜2LDK" });
ok("広げる書き込みは書く", r4.action === "write", r4);
// 地図の時刻が新しい（決まり2）
const newer: PrefMap = { v: 1, at: "2026-12-05T00:00:00Z", conv: "x", items: [{ item: "floor_plan", strength: "first", emphasis: false, relax_rank: null, quote: "1DK", src: "columns", at: "2026-12-05T00:00:00Z" }], disagree: [] };
ok("埋め戻し（columns）の地図が新しくても止めない（12/09 の直し）", arbiterReplayRow({ h: { ...h, new_value: "1DK〜2LDK" }, map: newer, msg, later: [], nowValue: "x" }).action === "write");
const newerMsg: PrefMap = { ...newer, items: [{ ...newer.items[0], src: "message", src_at: "12-05 09:00" }] };
ok("お客様の言葉の地図が新しい → 止める", arbiterReplayRow({ h: { ...h, new_value: "1DK〜2LDK" }, map: newerMsg, msg, later: [], nowValue: "x" }).action === "skip");

// judge
const must: PrefMap = { v: 1, at: "x", conv: "x", items: [{ item: "building_age", strength: "must", emphasis: false, relax_rank: null, quote: "築浅は絶対", src: "message", at: "x" }, { item: "initial_cost", strength: "second", emphasis: false, relax_rank: null, quote: "", src: "form", at: "x" }], disagree: [] };
const isHold = (c: string) => ["BUILDING_AGE_OVER", "INITIAL_COST_NOT_ZERO", "AD_LOW"].includes(c);
const j1 = judgeReplayRow({ id: 1, property_customer_id: "p1", verdict: "hold", reason_codes: ["BUILDING_AGE_OVER"], sent_at: "2026-12-01T00:00:00Z", created_at: "x" }, must, isHold);
ok("必須の外れ・スタッフは送った → 誤って外す", j1.outcome === "外す候補に上げた・スタッフは送った（誤って外す）", j1);
const j2 = judgeReplayRow({ id: 2, property_customer_id: "p1", verdict: "hold", reason_codes: ["INITIAL_COST_NOT_ZERO"], sent_at: "2026-12-01T00:00:00Z", created_at: "x" }, must, isHold);
ok("第二の外れだけ・送った → 良くなった", j2.outcome === "保留の札が全部解けた・スタッフは送った（良くなった）", j2);
const j3 = judgeReplayRow({ id: 3, property_customer_id: "p1", verdict: "hold", reason_codes: ["INITIAL_COST_NOT_ZERO", "AD_LOW"], sent_at: null, created_at: "x" }, must, isHold);
ok("希望でない札が残る → 保留のまま", j3.outcome === "一部の札が解けた（保留のまま）", j3);
ok("地図なし → 変わらない", judgeReplayRow({ id: 4, property_customer_id: null, verdict: "hold", reason_codes: ["BUILDING_AGE_OVER"], sent_at: null, created_at: "x" }, null, isHold).outcome === "変わらない");

// tiers
const t = buildConditionTiers({ columns: { desired_area: "難波", floor_plan: "1DK〜1LDK", rent_max: 80000 } as never });
ok("段なし → 変わらない", tiersReplay(null, m, []).outcome === "変わらない");
ok("地図なし → 変わらない", tiersReplay(t, null, []).outcome === "変わらない");
const fpMust: PrefMap = { v: 1, at: "x", conv: "x", items: [{ item: "floor_plan", strength: "must", emphasis: false, relax_rank: null, quote: "1LDKは必須", src: "message", at: "x" }, { item: "rent", strength: "must", emphasis: false, relax_rank: null, quote: "8万まで", src: "message", at: "x" }], disagree: [] };
const tr = tiersReplay(t, fpMust, [["FLOOR_PLAN_MISMATCH"]]);
if (t?.tiers[1]?.changed.some((c) => c === "floor_plan" || c === "rent")) {
  ok("必須の項目は第二で替えない → 変わる", tr.outcome !== "変わらない", tr);
  ok("スタッフが間取りを外して送っていた → 誤り候補", !t.tiers[1].changed.includes("floor_plan") || tr.wrong.includes("floor_plan"), tr);
} else ok("（第二の段に家賃・間取りの替えが無い条件）変わらない", tr.outcome === "変わらない" || tr.outcome === "第二を作らなくなった", tr);

ok("数えの1行", countLine("X", ["a", "b（誤り候補）", "a"], /誤り候補/) === "X: 3行・誤り候補 1・a 2／b（誤り候補） 1");
console.log(`audit-pref-map-a-core: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
