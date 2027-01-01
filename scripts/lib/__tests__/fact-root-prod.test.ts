// scripts/lib/__tests__/fact-root-prod.test.ts — 本番の見張りの番 → 事実の違いの根の入力（台帳 #2221・純関数）。文と値は全部作った物
import { factRootInputOf, recordDateOf, recordTimeOf, recordsByKind, recordsThisTurnOf, FR_WINDOW_MS, type FrRecords, type FrWatchRow } from "../fact-root-prod";
import { factRootsOf } from "../../../app/lib/fact-root";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra ?? ""); } };

ok("記録の日付", recordDateOf("2027-01-09") === "1/9" && recordDateOf(null) === null);
ok("記録の時刻", recordTimeOf("10:30:00") === "10:30" && recordTimeOf("9:05") === "9:05");
const T = Date.parse("2027-01-01T03:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const rec: FrRecords = {
  sent: [
    { property_name: "サクラハイツ", room_no: "205", rent: 65000, sent_at: iso(T - 86_400_000) },
    { property_name: "モミジハイツ", room_no: null, rent: null, sent_at: iso(T + 10 * 60_000) },
  ],
  viewings: [{ scheduled_date: "2027-01-09", scheduled_time: "10:00:00", property_name: "サクラハイツ", created_at: iso(T - 3_600_000) }],
  names: ["テスト", null],
};
{
  const r = recordsByKind(rec, T);
  ok("記録: 送った時刻より前の物件だけ", r.property?.includes("サクラハイツ") === true && r.property?.includes("205号室") === true && !r.property?.includes("モミジハイツ"), r);
  ok("記録: 内覧の日付と時刻", r.datetime?.includes("1/9") === true && r.datetime?.includes("10:00") === true, r);
  ok("記録: 家賃は円", r.money?.includes("65000円") === true, r);
  ok("記録: 空の名前は入れない", r.name?.length === 1, r);
  const tt = recordsThisTurnOf(rec, T);
  ok("その番に送った物件（送信〜30分）", tt.property?.includes("モミジハイツ") === true && !tt.property?.includes("サクラハイツ"), tt);
}
const w: FrWatchRow = {
  id: 1, conversation_id: "00000000-test", customer_turn_at: iso(T - 60_000), customer_last_at: iso(T - 30_000), staff_first_at: iso(T),
  draft_last: "内覧は1月5日でしたね", draft_first: null, draft_versions: 1, draft_first_at: null,
  staff_texts: [{ text: "内覧は1月9日でしたね", burst: true }, { text: "後の文", burst: false }], staff_aix: [{ aix_type: "property_send", burst: true }, { aix_type: "estimate_sheet", burst: false }],
  facts: { conflict: ["datetime"] },
};
{
  const msgs = [
    { sender: "customer", text: "1月9日で内覧お願いします", created_at: iso(T - FR_WINDOW_MS - 86_400_000) },
    { sender: "customer", text: "よろしくお願いします", created_at: iso(T - 60_000) },
    { sender: "staff", text: "後の発言", created_at: iso(T + 60_000) },
  ];
  const x = factRootInputOf(w, msgs, rec, { mats: "材料", scm: null, lsh: null, bdir: "方向" });
  ok("入力: 下書きとまとまりの文", x?.draft === "内覧は1月5日でしたね" && x?.staff === "内覧は1月9日でしたね", x);
  ok("入力: 窓は4日前から・番の後は入れない", !!x && !x.convWindow.includes("1月9日") && !x.convWindow.includes("後の発言") && !!x.convAll?.includes("1月9日"), x);
  ok("入力: まとまりの AIX だけ", JSON.stringify(x?.pressedAix) === JSON.stringify(["property_send"]), x?.pressedAix);
  const r = x ? factRootsOf(x)[0] : null;
  ok("根: 内覧の日付は記録にも窓より前の会話にもある→取り切れていない（会話が先）", r?.root === "not_captured", r);
  const y = factRootInputOf(w, null, null, null);
  ok("読んでいない所は null（見ていない）", y?.convAll === null && y?.records === null && y?.writerMats === null && factRootsOf(y!)[0].unseen.length === 3, y);
}
ok("下書きかスタッフの文が無い番は null", factRootInputOf({ ...w, staff_texts: [{ text: "x", burst: false }] }, [], rec, null) === null);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
