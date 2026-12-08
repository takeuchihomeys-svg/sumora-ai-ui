// 2026-12-09 作業員C: こだわりの地図 (a) の見張りの決め（watch-pref-map-a-core.ts）の試験
// 実行: npx tsx scripts/lib/__tests__/watch-pref-map-a-core.test.ts
import { arbiterSkipsOf, arbiterLiveOutcome, judgeLiveOutcome, offTargets, countText } from "../watch-pref-map-a-core";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("NG", n, x ?? ""); } };

// 番の印（pref-map-write-arbiter-server が書く形）
const mat = { brain: {
  arbiter_skip_brain_bridge: { switch: "PREF_MAP_WRITE_ARBITER", customerId: "62ffc5aa-0000", writer: "brain_bridge", messageId: "m1", fields: [{ field: "floor_plan", reason: "根拠の発言にfloor_planの言葉が無いのに狭める", current: "1LDK、1DK", proposed: "1LDK" }], at: "2026-12-10T05:58:07Z" },
  condition_suggest: { mode: "on", fields: [] },
  arbiter_skip_x: { switch: "OTHER", customerId: "z" },
} };
const marks = arbiterSkipsOf("conv1", "2026-12-10T05:56:00Z", mat);
ok("印だけ拾う", marks.length === 1 && marks[0].writer === "brain_bridge" && marks[0].fields[0].proposed === "1LDK" && marks[0].at === "2026-12-10T05:58:07Z", marks);
ok("materials が空", arbiterSkipsOf("c", "t", null).length === 0 && arbiterSkipsOf("c", "t", { brain: null }).length === 0);

const m = marks[0], f = m.fields[0];
ok("後で人が同じ値を書いた → 誤り候補", arbiterLiveOutcome(m, f, [{ property_customer_id: "62ffc5aa-0000", changed_field: "floor_plan", new_value: "1LDK", source_message_id: "screen_edit", created_at: "2026-12-10T06:30:00Z" }], "1LDK、1DK").outcome === "止めた・後で同じ値が書かれた（誤り候補）");
ok("止めた前の書き込みは数えない", arbiterLiveOutcome(m, f, [{ property_customer_id: "62ffc5aa-0000", changed_field: "floor_plan", new_value: "1LDK", source_message_id: "p4:x", created_at: "2026-12-10T05:00:00Z" }], "1LDK、1DK").outcome === "止めた（値はそのまま）");
ok("別のお客様の書き込みは数えない", arbiterLiveOutcome(m, f, [{ property_customer_id: "other", changed_field: "floor_plan", new_value: "1LDK", source_message_id: "screen_edit", created_at: "2026-12-10T06:30:00Z" }], "1LDK、1DK").outcome === "止めた（値はそのまま）");
ok("今の値が止めた値 → 誤り候補", arbiterLiveOutcome(m, f, [], "1LDK").outcome === "止めた・今の値が止めた値（誤り候補）");
ok("今の値が元のまま → そのまま", arbiterLiveOutcome(m, f, [], "1LDK、1DK").outcome === "止めた（値はそのまま）");
ok("止めた値が空 → そのまま", arbiterLiveOutcome(m, { field: "floor_plan", proposed: "" }, [], "").outcome === "止めた（値はそのまま）");

// judge
ok("外した・送った → 誤って外す", judgeLiveOutcome({ reason_codes: ["BUILDING_AGE_OVER", "PREF_MAP_MUST_DROP"], sent_at: "2026-12-10T07:00:00Z" }).outcome === "外した・スタッフは送った（誤って外す）");
ok("外した・送っていない", judgeLiveOutcome({ reason_codes: ["PREF_MAP_MUST_DROP"], sent_at: null }).outcome === "外した・送っていない");
const s = judgeLiveOutcome({ reason_codes: ["INITIAL_COST_NOT_ZERO_PREF_SOFT"], sent_at: null });
ok("第二の外れに下げた", s.outcome === "第二の外れに下げた" && s.soft.length === 1);
ok("地図の札なし → 触れていない", judgeLiveOutcome({ reason_codes: ["AD_LOW"], sent_at: "x" }).outcome === "触れていない" && judgeLiveOutcome({ reason_codes: null, sent_at: null }).outcome === "触れていない");

// off に戻す
const counts = [
  { name: "PREF_MAP_WRITE_ARBITER" as const, acted: 3, wrong: 0, note: "" },
  { name: "PREF_MAP_JUDGE" as const, acted: 2, wrong: 1, note: "外した 2" },
  { name: "PREF_MAP_TIERS" as const, acted: 0, wrong: 0, note: "" },
];
ok("誤りのあるスイッチだけ off", JSON.stringify(offTargets(counts)) === JSON.stringify(["PREF_MAP_JUDGE"]));
ok("誤り 0 なら何も戻さない", offTargets(counts.map((c) => ({ ...c, wrong: 0 }))).length === 0);
ok("数えの1行", countText(counts[1]) === "PREF_MAP_JUDGE: 働いた 2・誤り 1（外した 2）");

console.log(`watch-pref-map-a-core: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
