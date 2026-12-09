// 2026-12-09 作業員L2代目: 時間の地図の2つの足し（time-map-align.ts）の試験
// 実行: npx tsx app/lib/__tests__/time-map-align.test.ts
import { mentionsYmd, decideViewingAlign, alignViewings, viewingAlignMark, mgmtStateAt, mgmtClosedLine, mgmtClosedMark, isCheckTurn, checkKindOf, checkOutOfHours, timeMapViewingAlignOn, timeMapMgmtClosedLineOn } from "../time-map-align";
import { timeMapFromSources } from "../time-map-record";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("NG", n, JSON.stringify(x ?? "")); } };
const ms = (iso: string) => Date.parse(iso);

ok("既定 off（そろえ）", timeMapViewingAlignOn({}) === false);
ok("既定 off（管理会社）", timeMapMgmtClosedLineOn({}) === false);
ok("env on", timeMapViewingAlignOn({ TIME_MAP_VIEWING_ALIGN: "on" }) === true && timeMapMgmtClosedLineOn({ TIME_MAP_MGMT_CLOSED_LINE: "on" }) === true);

// 日の言い方
ok("12/13", mentionsYmd("12/13の14時でお願いします", "2026-12-13"));
ok("12月13日", mentionsYmd("12月13日(日)はいかがでしょうか", "2026-12-13"));
ok("13日だけ", mentionsYmd("やっぱり13日でお願いできますか", "2026-12-13"));
ok("全角", mentionsYmd("１２／１３で", "2026-12-13"));
ok("13日間は数えない", !mentionsYmd("13日間お休みです", "2026-12-13"));
ok("113日は数えない", !mentionsYmd("113日", "2026-12-13"));
ok("12/13 は 3日 ではない", !mentionsYmd("12/13で", "2026-12-03"));
ok("12/5 と 12/15", mentionsYmd("12/5", "2026-12-05") && !mentionsYmd("12/15", "2026-12-05") && !mentionsYmd("15日", "2026-12-05"));

const M = (t: string, at: string) => ({ text: t, created_at: at });
// 会話で後に言い直した（12日→13日）・カレンダーは古い12日のまま → 会話（今の状況 13日）
{
  const al = decideViewingAlign({ stateYmd: "2026-12-13", calYmds: ["2026-12-12"], msgs: [M("12日の14時で内覧お願いします", "2026-12-08T01:00:00Z"), M("すみません、やっぱり13日に変えられますか", "2026-12-09T01:00:00Z")] });
  ok("会話の言い直しが後 → conversation", al?.kind === "conversation", al);
}
// カレンダーの日が後で言われた → calendar
{
  const al = decideViewingAlign({ stateYmd: "2026-12-12", calYmds: ["2026-12-13"], msgs: [M("12日でお願いします", "2026-12-07T01:00:00Z"), M("では12/13の11時でお待ちしております", "2026-12-08T01:00:00Z")] });
  ok("カレンダーの日が後 → calendar", al?.kind === "calendar", al);
}
// 片方しか会話に出ない → 決めない
{
  const al = decideViewingAlign({ stateYmd: "2026-12-12", calYmds: ["2026-12-13"], msgs: [M("12日でお願いします", "2026-12-07T01:00:00Z")] });
  ok("片方だけ → unresolved", al?.kind === "unresolved", al);
}
// 同じ通に両方 → 決めない
{
  const al = decideViewingAlign({ stateYmd: "2026-12-12", calYmds: ["2026-12-13"], msgs: [M("12日か13日でお願いします", "2026-12-07T01:00:00Z")] });
  ok("同じ通 → unresolved", al?.kind === "unresolved", al);
}
// 新しい順に渡しても同じ
{
  const al = decideViewingAlign({ stateYmd: "2026-12-13", calYmds: ["2026-12-12"], msgs: [M("やっぱり13日に", "2026-12-09T01:00:00Z"), M("12日で", "2026-12-08T01:00:00Z")] });
  ok("並びの順に依らない", al?.kind === "conversation", al);
}
ok("同じ日は当てない", decideViewingAlign({ stateYmd: "2026-12-12", calYmds: ["2026-12-12"], msgs: [] }) === null);
ok("カレンダーに2日（内覧2件）は当てない", decideViewingAlign({ stateYmd: "2026-12-12", calYmds: ["2026-12-13", "2026-12-14"], msgs: [] }) === null);
ok("今の状況が無い時は当てない", decideViewingAlign({ stateYmd: null, calYmds: ["2026-12-13"], msgs: [] }) === null);

// 並びのそろえ
{
  const v = [{ ymd: "2026-12-12", time: null, src: "viewing_state" as const }, { ymd: "2026-12-13", time: "11:00", src: "calendar" as const }];
  const a1 = alignViewings(v, { kind: "calendar", stateYmd: "2026-12-12", calYmd: "2026-12-13" });
  ok("calendar → 13日の1つ・時刻つき", a1.length === 1 && a1[0].ymd === "2026-12-13" && a1[0].time === "11:00" && /カレンダー/.test(String(a1[0].note)), a1);
  const a2 = alignViewings(v, { kind: "unresolved", stateYmd: "2026-12-12", calYmd: "2026-12-13" });
  ok("unresolved → 2つとも注", a2.length === 2 && a2.every((x) => /食い違い/.test(String(x.note))), a2);
  ok("null → そのまま", alignViewings(v, null).length === 2 && alignViewings(v, null).every((x) => !("note" in x)));
  ok("印", viewingAlignMark(null) === 0 && viewingAlignMark({ kind: "calendar", stateYmd: "", calYmd: "" }) === 1 && viewingAlignMark({ kind: "unresolved", stateYmd: "", calYmd: "" }) === 2);
}

// 予定表の部品つなぎ（time-map-record）: off は今と同じ・on で1つに
{
  const base = {
    nowMs: ms("2026-12-09T01:00:00Z"),
    moveIn: { kind: "unknown" as const },
    upcomingViewing: { ymd: "2026-12-12", time: null },
    calendar: [{ kind: "viewing" as const, atMs: ms("2026-12-13T02:00:00Z"), hasTime: true, done: false, type: "viewing" }],
    msgs: [M("12日でお願いします", "2026-12-07T01:00:00Z"), M("では12/13の11時でお待ちしております", "2026-12-08T01:00:00Z")],
  };
  const off = timeMapFromSources(base);
  ok("off: 内覧2つ・vc なし", off.events.filter((e) => e.kind === "viewing").length === 2 && off.rec.vc === undefined, off.events);
  const on = timeMapFromSources({ ...base, alignViewings: true });
  const vs = on.events.filter((e) => e.kind === "viewing");
  ok("on: 内覧1つ（13日 11:00）", vs.length === 1 && vs[0].ymd === "2026-12-13" && vs[0].label.includes("11:00"), vs);
  ok("on: vc=calendar", on.rec.vc === "calendar", on.rec);
  ok("on: 出所 calendar", on.rec.ev.find((e) => e.k === "viewing")?.src === "calendar", on.rec.ev);
  const offLabels = off.events.map((e) => e.label).join("|");
  ok("off の文は今と同じ（注なし）", !/食い違い|後で言われた/.test(offLabels), offLabels);
}

// ② 管理会社の今
{
  const sat = mgmtStateAt(ms("2026-12-12T03:00:00Z")); // JST 12/12（土）12時
  ok("土曜は休み・次は月曜", !sat.open && sat.next === "2026-12-14", sat);
  const wedNight = mgmtStateAt(ms("2026-12-09T13:40:00Z")); // JST 12/09（水）22:40
  ok("水曜 22時は営業時間外・次は木曜", wedNight.open && wedNight.afterHours && wedNight.next === "2026-12-10", wedNight);
  const friNight = mgmtStateAt(ms("2026-12-11T10:00:00Z")); // JST 12/11（金）19時
  ok("金曜 19時 → 次は月曜", friNight.afterHours && friNight.next === "2026-12-14", friNight);
  const morning = mgmtStateAt(ms("2026-12-09T23:30:00Z")); // JST 12/10（木）8:30
  ok("朝8時台 → 今日", morning.afterHours && morning.next === "2026-12-10", morning);
  const noon = mgmtStateAt(ms("2026-12-10T03:00:00Z")); // JST 12/10（木）12時
  ok("営業中", noon.open && !noon.afterHours, noon);
  const nye = mgmtStateAt(ms("2026-12-30T03:00:00Z"));
  ok("年末は休み・次は 1/4", !nye.open && nye.next === "2027-01-04", nye);

  const flowCheck = { scene: "ack_wait", brought24h: true, checkPromised: true, resultSent: false };
  const flowNone = { scene: null, brought24h: false, checkPromised: false, resultSent: false };
  const flowDone = { scene: null, brought24h: false, checkPromised: true, resultSent: true };
  ok("確認の番", isCheckTurn(flowCheck) && !isCheckTurn(flowNone) && !isCheckTurn(flowDone) && !isCheckTurn(null));
  // 確かめる中身の種類（実物の言い回し: KB 9fd703f4 の下書き・5d9e56b5 の下書き・竹内さん本人の「募集状況確認させて頂きます」）
  const S = (t: string, h: number) => ({ sender: "staff", text: t, createdAt: new Date(ms("2026-12-09T09:00:00Z") - h * 3600e3).toISOString() });
  const C = (t: string, h: number) => ({ sender: "customer", text: t, createdAt: new Date(ms("2026-12-09T09:00:00Z") - h * 3600e3).toISOString() });
  const at = ms("2026-12-09T09:00:00Z");
  const kMgmt = checkKindOf([C("駐車場が機械式になるかと思いますが、平置きの方にできますか？また鍵交換代はなくせますか？", 1), S("駐車場を平置きに出来るか、鍵交換代をなくせるかにつきましては、管理会社に確認させて頂きます！！確認出来次第ご連絡させて頂きます！！", 0.5)], at);
  ok("交渉の番 → mgmt", kMgmt === "mgmt", kMgmt);
  const kVac = checkKindOf([C("[画像] 物件情報 1K 6階", 1), C("あとこちら", 0.9), S("お送り頂きました2件、募集状況確認させて頂きます！！", 0.5)], at);
  ok("募集状況の番 → vacancy", kVac === "vacancy", kVac);
  const kList = checkKindOf([S("・シティハイツ 401号室 駐車場あり こちら現在も募集中となります！！", 3), C("ここはまだ空いてますか？", 0.2)], at);
  ok("紹介の文の「駐車場あり」では mgmt にしない", kList === "vacancy", kList);
  ok("どちらの語も無い → unknown", checkKindOf([C("ありがとうございます", 0.1)], at) === "unknown");
  ok("24時間より前は見ない", checkKindOf([S("管理会社に確認させて頂きます", 30), C("お願いします", 0.1)], at) === "unknown");

  const wed19 = mgmtStateAt(ms("2026-12-09T10:00:00Z")); // JST 12/09（水）19時
  const wed8 = mgmtStateAt(ms("2026-12-08T23:30:00Z")); // JST 12/09（水）8:30
  // 管理会社への確認・交渉: 休みの日・9時前・18時以降
  const m1 = mgmtClosedLine(sat, flowCheck, "mgmt");
  ok("交渉・休みの日 → 1行・次は月曜", /今日は管理会社の休み/.test(m1) && m1.includes("12/14(月)") && /1ceffebb/.test(m1), m1);
  ok("印 1", mgmtClosedMark(sat, m1, "mgmt") === 1);
  const m19 = mgmtClosedLine(wed19, flowCheck, "mgmt");
  ok("交渉・19時 → 1行・次は木曜", /18時以降/.test(m19) && m19.includes("12/10(木)"), m19);
  ok("印 2", mgmtClosedMark(wed19, m19, "mgmt") === 2);
  const m8 = mgmtClosedLine(wed8, flowCheck, "mgmt");
  ok("交渉・9時前 → 1行・今日", /9時前/.test(m8) && m8.includes("12/9(水)"), m8);
  ok("交渉・営業中は出さない", mgmtClosedLine(noon, flowCheck, "mgmt") === "");
  // 募集状況の確認（と分からない番）: 21時以降だけ
  ok("募集状況・19時は出さない（5fe999f8）", mgmtClosedLine(wed19, flowCheck, "vacancy") === "" && mgmtClosedLine(friNight, flowCheck, "vacancy") === "");
  ok("分からない番・19時も出さない", mgmtClosedLine(wed19, flowCheck, "unknown") === "" && mgmtClosedLine(wed19, flowCheck) === "");
  ok("募集状況・休みの日の昼は出さない（1ceffebb ②）", mgmtClosedLine(sat, flowCheck, "vacancy") === "");
  ok("募集状況・9時前は出さない", mgmtClosedLine(wed8, flowCheck, "vacancy") === "");
  const v22 = mgmtClosedLine(wedNight, flowCheck, "vacancy");
  ok("募集状況・22時 → 1行・明日", /21時を過ぎている/.test(v22) && v22.includes("12/10(木)") && /5fe999f8/.test(v22) && !/管理会社の営業時間外/.test(v22), v22);
  ok("印 3", mgmtClosedMark(wedNight, v22, "vacancy") === 3);
  const satNight = mgmtStateAt(ms("2026-12-12T13:00:00Z")); // JST 12/12（土）22時
  ok("募集状況・土曜22時 → 明日は日曜（営業日に寄せない）", mgmtClosedLine(satNight, flowCheck, "vacancy").includes("12/13(日)"));
  ok("確認の番でなければ出さない", mgmtClosedLine(sat, flowNone, "mgmt") === "" && mgmtClosedMark(sat, "") === 0);
  ok("時間外の線", checkOutOfHours(wed19, "mgmt") && !checkOutOfHours(wed19, "vacancy") && checkOutOfHours(wedNight, "vacancy") && checkOutOfHours(sat, "mgmt") && !checkOutOfHours(sat, "vacancy"));
}

console.log(`time-map-align: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
