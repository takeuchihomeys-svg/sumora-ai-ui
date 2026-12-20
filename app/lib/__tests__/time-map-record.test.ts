// 2026-12-09 作業員C: 時間の地図の部品つなぎ（time-map-record.ts）の試験
// 実行: npx tsx app/lib/__tests__/time-map-record.test.ts
import { timeMapFromSources, timeMapRecordOn, timeMapLineStagedOn, timeMapMaterialText, timeMapDropFactsDup } from "../time-map-record";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("NG", n, JSON.stringify(x ?? "")); } };
const ms = (iso: string) => Date.parse(iso);
const now = ms("2026-12-09T01:00:00Z"); // JST 12/09（水）10:00

ok("既定 off", timeMapRecordOn({}) === false);

// 入居の日・内覧（今の状況とカレンダーで同じ日）・期日超えの約束・カレンダーの【必ず】
{
  const { events, rec } = timeMapFromSources({
    nowMs: now,
    moveIn: { kind: "date", startYmd: "2027-01-20", endYmd: null, source: "registered" },
    upcomingViewing: { ymd: "2026-12-12", time: null },
    calendar: [
      { kind: "viewing", atMs: ms("2026-12-12T05:00:00Z"), hasTime: true, done: false, type: "viewing" }, // JST 14:00 同じ日
      { kind: "viewing", atMs: ms("2026-12-01T05:00:00Z"), hasTime: true, done: false, type: "viewing" }, // 過ぎた
      { kind: "promise", atMs: ms("2026-12-10T00:00:00Z"), hasTime: false, done: false, type: "promise" },
      { kind: "promise", atMs: ms("2026-12-11T00:00:00Z"), hasTime: false, done: true, type: "promise" }, // 済み
    ],
    overdue: [{ kind: "check", promisedAt: "2026-12-04T03:00:00Z", dueAt: "2026-12-08T03:00:00Z" }],
  });
  const kinds = events.map((e) => `${e.ymd}:${e.kind}`);
  ok("今日 JST", rec.today === "2026-12-09");
  ok("内覧は同じ日を1つ・時刻はカレンダーから", events.filter((e) => e.kind === "viewing").length === 1 && events.some((e) => e.kind === "viewing" && e.label.includes("14:00")), kinds);
  ok("内覧の出所は今の状況", rec.ev.find((e) => e.k === "viewing")?.src === "viewing_state", rec.ev);
  ok("過ぎた内覧・済んだ約束は入れない", !kinds.includes("2026-12-01:viewing") && !kinds.some((k) => k.startsWith("2026-12-11:promise")), kinds);
  ok("期日超えの約束は今日に", kinds.includes("2026-12-09:promise_due"), kinds);
  ok("カレンダーの【必ず】は期日の日", kinds.includes("2026-12-10:promise_due") && rec.ev.find((e) => e.d === "2026-12-10")?.src === "calendar", rec.ev);
  ok("入居と申込の目安", kinds.includes("2027-01-20:move_in") && events.some((e) => e.kind === "apply_by" && e.soft), kinds);
  ok("日の順", [...events].map((e) => e.ymd).join() === [...events].map((e) => e.ymd).sort().join());
  ok("部品の数", JSON.stringify(rec.n) === JSON.stringify({ viewing_state: 1, cal_viewing: 1, cal_promise: 1, overdue: 1 }), rec.n);
  ok("営業日（水）", rec.open === true);
  ok("印にカレンダーの題・名前が無い", !JSON.stringify(rec).includes("title") && !JSON.stringify(rec).includes("label"));
}

// 入居が月の幅（「冬」）＝日にちで言えない → move_in は unknown のまま（月の幅は PREF_MAP_MOVE_IN の役目）
{
  const winter = { kind: "unknown" as const, startYmd: null, endYmd: null, source: "registered" as const, label: "冬" }; // label は記録に漏れないかを見るための余分な欄
  const { events, rec } = timeMapFromSources({ nowMs: now, moveIn: winter });
  ok("入居が読めない時は入居の行なし", !events.some((e) => e.kind === "move_in" || e.kind === "apply_by") && rec.mi.kind === "unknown" && rec.mi.src === "registered", rec);
  ok("部品が無い番は 0", rec.n.viewing_state + rec.n.cal_viewing + rec.n.cal_promise + rec.n.overdue === 0);
}

// 土曜は管理会社が休み → 次の営業日（月）
{
  const sat = ms("2026-12-12T01:00:00Z");
  const { events, rec } = timeMapFromSources({ nowMs: sat, moveIn: { kind: "unknown", source: null } });
  ok("土曜は休み", rec.open === false && events.some((e) => e.kind === "mgmt_next_open" && e.ymd === "2026-12-14"), events);
}

// 年末年始
{
  const { rec, events } = timeMapFromSources({ nowMs: ms("2026-12-29T01:00:00Z"), moveIn: { kind: "unknown", source: null } });
  ok("年末は休み・次は 1/4", rec.open === false && events.some((e) => e.kind === "mgmt_next_open" && e.ymd === "2027-01-04"), events);
}

// 同じ日・同じ種類の期日超えは1つ
{
  const { rec } = timeMapFromSources({ nowMs: now, moveIn: { kind: "unknown", source: null }, overdue: [
    { kind: "check", promisedAt: "a", dueAt: "2026-12-08T03:00:00Z" }, { kind: "check", promisedAt: "b", dueAt: "2026-12-08T05:00:00Z" }, { kind: "pickup", promisedAt: "c", dueAt: "2026-12-08T05:00:00Z" },
  ] });
  ok("重なりを除く", rec.ev.filter((e) => e.k === "promise_due").length === 2, rec.ev);
}

// 2026-12-09 作業員C（TIME_MAP_LINE）: 材料の1行
ok("1行は既定 off", timeMapLineStagedOn({}) === false && timeMapLineStagedOn({ TIME_MAP_LINE: "on" }) === true);
{
  const { events } = timeMapFromSources({ nowMs: now, moveIn: { kind: "date", startYmd: "2027-01-20", endYmd: null, source: "registered" }, upcomingViewing: { ymd: "2026-12-12", time: "14:00" }, calendar: null, overdue: null });
  const t1 = timeMapMaterialText(events, true), t0 = timeMapMaterialText(events, false);
  ok("前に材料があれば空行で区切る", t1.startsWith("\n\n【時間の地図") && t0.startsWith("【時間の地図"), t1);
  ok("内覧の日と入居が入る", t0.includes("2026-12-12 内覧の日（2026-12-12 14:00）") && t0.includes("入居の希望日（2027-01-20）"), t0);
  ok("予定が無ければ空", timeMapMaterialText([], true) === "");
}

{
  // 2026-12-10 作業員C: TIME_FACTS と重なる2つを外す（約束・申込の目安・内覧・幅の入居は残す）
  const ev = [
    { ymd: "2027-01-10", kind: "move_in" as const, label: "入居の希望日（2027-01-10）", soft: false },
    { ymd: "2026-12-11", kind: "apply_by" as const, label: "申込の目安", soft: true },
    { ymd: "2026-12-12", kind: "viewing" as const, label: "内覧の日", soft: false },
    { ymd: "2026-12-11", kind: "promise_due" as const, label: "約束した連絡", soft: false },
    { ymd: "2026-12-14", kind: "mgmt_next_open" as const, label: "管理会社の次の営業日", soft: false },
  ];
  const off = timeMapDropFactsDup(ev, false);
  ok("TIME_FACTS off なら何も外さない", off.dropped === 0 && off.events.length === 5);
  const on = timeMapDropFactsDup(ev, true);
  ok("on なら入居の日と管理会社の次の営業日の2つを外す", on.dropped === 2 && on.events.map((e) => e.kind).join(",") === "apply_by,viewing,promise_due");
  const range = timeMapDropFactsDup([{ ymd: "2027-01-01", kind: "move_in" as const, label: "入居の時期（幅）", soft: true }], true);
  ok("幅の入居は残す", range.dropped === 0);
}

console.log(`time-map-record: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
