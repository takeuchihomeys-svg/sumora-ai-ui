// app/lib/__tests__/time-map-next.test.ts — 次の一手の日付（時間の地図×申込までの地図・#808・2026-12-16 作業員W2）
//   実行: npx tsx app/lib/__tests__/time-map-next.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildTimeMap, type MoveInInput, type PromiseDue } from "../time-map";
import { nextStepDate, timeMapNextLine, timeMapNextDateOn, timeMapNextDupOverdue } from "../time-map-next";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, got?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, got ?? ""); } };
const TODAY = "2026-12-16"; // 水曜
const mi = (ymd: string): MoveInInput => ({ kind: "date", startYmd: ymd, endYmd: null, source: "registered" });
const ev = (o: { moveIn?: string; viewings?: string[]; promises?: PromiseDue[] }) =>
  buildTimeMap({ todayYmd: TODAY, moveIn: o.moveIn ? mi(o.moveIn) : null, viewings: (o.viewings ?? []).map((ymd) => ({ ymd })), promises: o.promises ?? [] });

// ── 選ぶ順（構造）: 約束 → 内覧の当日 → 110日の線 → 内覧／申込の目安 ──
{
  const e = ev({ moveIn: "2027-02-15", viewings: ["2026-12-18"], promises: [{ kind: "check", promisedAt: "2026-12-14T10:00:00+09:00", dueAt: "2026-12-15T18:00:00+09:00", overdue: true }] });
  const n = nextStepDate({ todayYmd: TODAY, node: "viewing_scheduled", events: e });
  t("約束の期日が一番先（内覧・入居より前に選ぶ）", n?.kind === "promise" && n.ymd === TODAY, n);
}
{
  const e = ev({ moveIn: "2027-02-15", viewings: ["2026-12-18"] });
  const n = nextStepDate({ todayYmd: TODAY, node: "viewing_scheduled", events: e });
  t("内覧予定の駅は内覧の当日", n?.kind === "viewing" && n.ymd === "2026-12-18", n);
  const n2 = nextStepDate({ todayYmd: TODAY, node: "proposing", events: e });
  t("内覧の日があっても内覧予定の駅でなければ入居から逆算", n2?.kind === "viewing_window", n2);
}
{
  const n = nextStepDate({ todayYmd: TODAY, node: "proposing", events: ev({ moveIn: "2027-06-01" }) });
  t("入居まで110日より先は 時期を伝えて待つ（今から探すのは入居の110日前）", n?.kind === "wait_far" && n.ymd === "2027-02-11", n);
  const n2 = nextStepDate({ todayYmd: TODAY, node: "viewed", events: ev({ moveIn: "2027-06-01" }) });
  t("110日の線は内覧の前の駅だけ（内覧後は申込の目安）", n2?.kind === "apply_window", n2);
}
{
  const n = nextStepDate({ todayYmd: TODAY, node: "proposing", events: ev({ moveIn: "2027-02-15" }) });
  t("内覧の前の駅＝内覧の目安（入居の37〜30日前）", n?.kind === "viewing_window" && n.ymd === "2027-01-09" && /2027-01-16/.test(n.why), n);
}
{
  const n = nextStepDate({ todayYmd: TODAY, node: "viewed", events: ev({ moveIn: "2027-01-31" }) });
  t("内覧後＝申込の目安（年末年始・祝日を営業日に寄せる 01-04〜01-15）", n?.kind === "apply_window" && n.ymd === "2027-01-04" && /2027-01-15/.test(n.why), n);
}
{
  const n = nextStepDate({ todayYmd: TODAY, node: "proposing", events: ev({ moveIn: "2027-01-10" }) });
  t("内覧の目安が過ぎていて申込の目安が残る時は申込（今日）", n?.kind === "apply_window" && n.ymd === TODAY, n);
}
// ── 出さない番 ──
t("分かれ道の上は出さない", nextStepDate({ todayYmd: TODAY, node: "proposing", branch: "postponed", events: ev({ moveIn: "2027-02-15" }) }) === null);
t("申込以降の駅は出さない", nextStepDate({ todayYmd: TODAY, node: "applying", events: ev({ moveIn: "2027-02-15" }) }) === null);
t("入居も約束も内覧も無ければ出さない", timeMapNextLine({ todayYmd: TODAY, node: "proposing", events: ev({}) }) === "");
t("駅が分からなければ出さない", timeMapNextLine({ todayYmd: TODAY, node: null, events: ev({ moveIn: "2027-02-15" }) }) === "");
// ── 1行の形: 管理会社の休みに寄せる・逆算の鎖 ──
{
  const e = ev({ promises: [{ kind: "check", promisedAt: "2026-12-16T10:00:00+09:00", dueAt: "2026-12-19T18:00:00+09:00", overdue: false }] });
  const ln = timeMapNextLine({ todayYmd: TODAY, node: "interested", events: e });
  t("約束の期日が土曜なら次の営業日（月曜）に寄せて書く", /2026-12-21（5日後）（2026-12-19 は管理会社の休み→2026-12-21）/.test(ln), ln);
  t("約束の番は逆算の鎖を付けない", !/逆算/.test(ln), ln);
}
{
  const ln = timeMapNextLine({ todayYmd: TODAY, node: "proposing", events: ev({ moveIn: "2027-02-15" }) });
  t("内覧の目安は休みに寄せない（管理会社の一手でない）・逆算の鎖を付ける", ln.startsWith("【次の一手の日付") && /2027-01-09（24日後） 内覧/.test(ln) && /逆算: 入居 2027-02-15 ← 申込/.test(ln), ln);
  t("言い切らない（目安・決めるのはあなた）", /目安/.test(ln) && /決めるのはあなた/.test(ln));
}
// ── 重なりの直し（2026-12-16 統括役）: 期日超えの約束の行が出ている番は日付だけ・同じ約束を2度書かない ──
{
  const over: PromiseDue = { kind: "check", promisedAt: "2026-12-12T10:00:00+09:00", dueAt: "2026-12-15T18:00:00+09:00", overdue: true };
  const e = ev({ moveIn: "2027-02-15", promises: [over] });
  const full = timeMapNextLine({ todayYmd: TODAY, node: "interested", events: e });
  const short = timeMapNextLine({ todayYmd: TODAY, node: "interested", events: e, overdueLineShown: true });
  t("期日超えの約束の行が無い時は中身（種類・期日）を書く", /check・期日 2026-12-15/.test(full), full);
  t("期日超えの約束の行が出ている時は日付だけ（種類・期日を書かない）", /2026-12-16（今日）/.test(short) && !/check/.test(short) && !/期日 2026-12-15/.test(short) && /「期限を過ぎたこちらの約束」の行/.test(short), short);
  t("重なりの見分け: 期日超え×行あり だけ true", timeMapNextDupOverdue(nextStepDate({ todayYmd: TODAY, node: "interested", events: e }), true) && !timeMapNextDupOverdue(nextStepDate({ todayYmd: TODAY, node: "interested", events: e }), false));
  const notOver: PromiseDue = { kind: "calendar", promisedAt: "", dueAt: "2026-12-18T00:00:00+09:00", overdue: false };
  const e2 = ev({ promises: [notOver] });
  t("期限前の約束（期日超えの行に無い）は行が出ていても短くしない", !timeMapNextDupOverdue(nextStepDate({ todayYmd: TODAY, node: "interested", events: e2 }), true) && /calendar・期日 2026-12-18/.test(timeMapNextLine({ todayYmd: TODAY, node: "interested", events: e2, overdueLineShown: true })));
}
// ── スイッチ・配線（既定 off・段の表・brain-core に行を足していない）──
t("既定 off", timeMapNextDateOn({}) === false);
t("on で入る", timeMapNextDateOn({ TIME_MAP_NEXT_DATE: "on" }) === true);
{
  const root = join(__dirname, "..");
  const ss = readFileSync(join(root, "switch-stage.ts"), "utf8");
  t("段の表に登録（既定 off）", /name: "TIME_MAP_NEXT_DATE", defaultStage: \{ kind: "off" \}/.test(ss));
  const sg = readFileSync(join(root, "station-gap-lines.ts"), "utf8");
  t("station-gap-lines が予定表と同じ入居の読み（moveInFor）と部品で作る", /moveInFor\(/.test(sg) && /timeMapFromSources\(/.test(sg) && /timeMapNextLine\(/.test(sg) && /"time_map_next"/.test(sg));
  const bc = readFileSync(join(root, "brain-core.ts"), "utf8");
  const line = bc.split(/\r?\n/).find((l) => l.includes("sg.stationGapLinesFor({")) ?? "";
  t("brain-core は既存の呼び出しの引数で渡すだけ（予定表の部品3つ）", /upcomingViewing: customerState\?\.upcomingViewing/.test(line) && /timeline: situationTimelineRec/.test(line) && /overdue: overduePromisesUsed/.test(line));
}
// ── つないだ呼び出し（off は 1字も変わらない・on で1行）──
(async () => {
  const sgm = await import("../station-gap-lines");
  const base = { node: "proposing", branch: null, postApply: false, messages: [{ sender: "customer", createdAt: "2026-12-16T01:00:00Z", text: "2月15日入居希望です" }], aixRows: [], viewingHistory: [], lineTasks: [], turnText: null, conditionMoveIn: null, nowMs: Date.parse("2026-12-16T03:00:00Z") };
  delete process.env.TIME_MAP_NEXT_DATE;
  const off = await sgm.stationGapLinesFor(base);
  t("off は time_map_next を出さない", !off.some((l) => l.key === "time_map_next"), off);
  process.env.TIME_MAP_NEXT_DATE = "on";
  const on = await sgm.stationGapLinesFor(base);
  const l = on.find((x) => x.key === "time_map_next");
  t("on: 会話の入居（2/15）から内覧の目安の1行", !!l && /2027-01-09/.test(l.text), on);
  process.env.CONDUCTOR_OVERDUE_PROMISES = "on";
  const od = await sgm.stationGapLinesFor({ ...base, overdue: [{ kind: "check", promisedAt: "2026-12-12T01:00:00Z", dueAt: "2026-12-15T09:00:00Z" }] });
  t("on＋期日超えの行が出る番は印 time_map_next_dup（重なった番の数）", od.some((x) => x.key === "time_map_next_dup") && !od.some((x) => x.key === "time_map_next"), od);
  process.env.CONDUCTOR_OVERDUE_PROMISES = "off"; // 既定 on・止める時だけ off
  const od2 = await sgm.stationGapLinesFor({ ...base, overdue: [{ kind: "check", promisedAt: "2026-12-12T01:00:00Z", dueAt: "2026-12-15T09:00:00Z" }] });
  t("期日超えの行のスイッチが off なら中身を書く（印 time_map_next）", od2.some((x) => x.key === "time_map_next" && /期日/.test(x.text)), od2);
  delete process.env.CONDUCTOR_OVERDUE_PROMISES;
  const ap = await sgm.stationGapLinesFor({ ...base, postApply: true });
  t("on でも申込以降は出さない", !ap.some((x) => x.key === "time_map_next"));
  delete process.env.TIME_MAP_NEXT_DATE;
  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
