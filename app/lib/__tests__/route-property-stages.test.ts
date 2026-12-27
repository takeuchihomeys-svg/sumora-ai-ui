// 物件ごとの段（app/lib/route-property-stages.ts・台帳 #1971）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/route-property-stages.test.ts（全 PASS で exit 0）
// 見る物: ①内覧の当日（時刻の前は3・後は4・時刻が無い時はその日いっぱい3）②T の後にしか記録の無い物件は出ない ③ちょうど30日前は線の内
//   ④名前の無い記録は別に数える・送った物件に合わない名前は別の鍵 ⑤段の混ざり ⑥駅と段の食い違い ⑦悪い入力（時刻が読めない・段の無い AIX・取消）
import { propertyStagesAt, stationStageGapOf, viewingDoneAt, propertyKeyOf, PROPERTY_ALIVE_DAYS, STAGE_AIX, type StageRecord } from "../route-property-stages";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
/** JST の "MM-DD HH:MM" → ISO（2026年） */
const J = (s: string) => { const m = s.match(/^(\d{2})-(\d{2}) (\d{2}):(\d{2})$/)!; return new Date(Date.UTC(2026, Number(m[1]) - 1, Number(m[2]), Number(m[3]) - 9, Number(m[4]))).toISOString(); };
const T = (s: string) => Date.parse(J(s));
const sent = (name: string, at: string): StageRecord => ({ kind: "sent", name, at: J(at) });
const aix = (aixType: string, names: string[] | null, at: string): StageRecord => ({ kind: "aix", aixType, names, at: J(at) });
const view = (name: string | null, date: string, time: string | null, status: string, at: string | null): StageRecord => ({ kind: "viewing", name, scheduledDate: date, scheduledTime: time, status, at: at === null ? null : J(at) });
const keysOf = (r: ReturnType<typeof propertyStagesAt>) => r.alive.map((a) => `${a.key}:${a.stage}`).join(",");

// 空（最初の客）
{
  const r = propertyStagesAt(T("12-10 12:00"), []);
  ok("記録なし＝空の一覧", r.alive.length === 0 && r.top === null && !r.mixed && r.noNameAix === 0 && r.noNameViewing === 0 && r.unmatched === 0, r);
}

// 段の進み（送った→見積・別の物件は内覧の予定）
{
  const recs = [sent("メゾン本町 302号室", "12-01 10:00"), sent("グラン北堀江", "12-02 10:00"), aix("estimate_sheet", ["メゾン本町"], "12-05 10:00"), view("グラン北堀江", "2026-12-12", "14:00", "scheduled", "12-06 10:00")];
  const r = propertyStagesAt(T("12-10 12:00"), recs);
  ok("段: 見積は2・内覧の予定は3・部屋番号の違いは同じ物件", keysOf(r) === "グラン北堀江:3,メゾン本町:2" && r.top === 3 && r.unmatched === 0, keysOf(r));
  ok("段2以上が2つで段が違う＝混ざる", r.mixed === true);
  ok("鍵は名前を整えた物", propertyKeyOf("メゾン本町 302号室") === "メゾン本町" && propertyKeyOf(" グラン・北堀江（新築） ") === "グラン北堀江");
}

// ① 内覧の当日（時刻の前／後で3と4・時刻が無い時はその日いっぱい3）
{
  const withTime = [sent("サンハイツ", "12-01 10:00"), view("サンハイツ", "2026-12-10", "14:00", "done", "12-05 10:00")];
  ok("① 当日・時刻の前は3", propertyStagesAt(T("12-10 13:59"), withTime).top === 3);
  ok("① 当日・時刻ちょうどから4", propertyStagesAt(T("12-10 14:00"), withTime).top === 4);
  const noTime = [sent("サンハイツ", "12-01 10:00"), view("サンハイツ", "2026-12-10", null, "done", "12-05 10:00")];
  ok("① 時刻が無い時は当日の夜も3", propertyStagesAt(T("12-10 23:59"), noTime).top === 3);
  ok("① 時刻が無い時は次の日の0時から4", propertyStagesAt(T("12-11 00:00"), noTime).top === 4);
  ok("① 内覧が済んだ時刻の線（時刻あり・無し）", viewingDoneAt("2026-12-10", "14:00") === T("12-10 14:00") && viewingDoneAt("2026-12-10", null) === T("12-11 00:00") && Number.isNaN(viewingDoneAt(null, "14:00")));
  const lapsed = [sent("サンハイツ", "12-01 10:00"), view("サンハイツ", "2026-12-10", "14:00", "lapsed", "12-05 10:00")];
  ok("① 流れた内覧は時刻を過ぎても3", propertyStagesAt(T("12-10 18:00"), lapsed).top === 3);
}

// ② T の後にしか記録の無い物件は一覧に出ない
{
  const recs = [sent("メゾン本町", "12-01 10:00"), sent("後で送った館", "12-10 12:01"), aix("estimate_sheet", ["後で見積の館"], "12-11 10:00"), view("後で内覧の館", "2026-12-20", "10:00", "scheduled", "12-10 12:30")];
  const r = propertyStagesAt(T("12-10 12:00"), recs);
  ok("② T の後にしか記録の無い物件は出ない（送った・見積・内覧の行）", keysOf(r) === "メゾン本町:1", keysOf(r));
  const r2 = propertyStagesAt(T("12-10 12:00"), [sent("メゾン本町", "12-01 10:00"), aix("estimate_sheet", ["メゾン本町"], "12-10 12:00")]);
  ok("② ちょうど T の記録も使わない（T より前だけ）", r2.top === 1, keysOf(r2));
}

// ③ ちょうど30日前は線の内
{
  const t = T("12-31 12:00"), day = 864e5;
  const at30 = new Date(t - PROPERTY_ALIVE_DAYS * day).toISOString(), at30p = new Date(t - PROPERTY_ALIVE_DAYS * day - 1).toISOString();
  ok("③ 最後の記録がちょうど30日前＝生きている（内）", propertyStagesAt(t, [{ kind: "sent", name: "メゾン本町", at: at30 }]).alive.length === 1);
  ok("③ 30日と1ミリ秒前＝生きていない（外）", propertyStagesAt(t, [{ kind: "sent", name: "メゾン本町", at: at30p }]).alive.length === 0);
  ok("③ 内覧の予定が T より先なら古い送付でも生きている", propertyStagesAt(T("12-31 12:00"), [sent("サンハイツ", "11-01 10:00"), view("サンハイツ", "2027-01-05", null, "scheduled", "11-20 10:00")]).top === 3);
}

// ④ 名前の無い記録・合わない名前
{
  const recs = [sent("メゾン本町", "12-01 10:00"), aix("estimate_sheet", [], "12-05 10:00"), aix("viewing_invite", null, "12-06 10:00"), aix("estimate_sheet", ["送っていない館"], "12-07 10:00"), view(null, "2026-12-08", "10:00", "done", "12-04 10:00"), aix("meeting_place", [], "10-01 10:00")];
  const r = propertyStagesAt(T("12-10 12:00"), recs);
  ok("④ 名前の無い AIX は段を付けず数える（30日の外は数えない）", r.noNameAix === 2, r);
  ok("④ 名前の無い内覧の記録も別に数える", r.noNameViewing === 1, r);
  ok("④ 送った物件に合わない名前は別の鍵（matched=false）", r.unmatched === 1 && r.alive.some((a) => a.key === "送っていない館" && !a.matched && a.stage === 2), r.alive);
}

// ⑤ 混ざり
{
  const two2 = propertyStagesAt(T("12-10 12:00"), [sent("メゾン本町", "12-01 10:00"), sent("サンハイツ", "12-01 11:00"), aix("estimate_sheet", ["メゾン本町", "サンハイツ"], "12-05 10:00")]);
  ok("⑤ 段2が2つ（同じ段）は混ざらない", two2.mixed === false && two2.top === 2);
  const one = propertyStagesAt(T("12-10 12:00"), [sent("メゾン本町", "12-01 10:00"), sent("サンハイツ", "12-03 10:00"), aix("estimate_sheet", ["メゾン本町"], "12-05 10:00")]);
  ok("⑤ 段2と段1は混ざりに数えない（並行の提案は別）", one.mixed === false && one.top === 2);
  ok("⑤ 並びは段の高い順・同じ段は新しい順", keysOf(propertyStagesAt(T("12-10 12:00"), [sent("aaa館", "12-01 10:00"), sent("bbb館", "12-02 10:00"), sent("ccc館", "12-03 10:00"), aix("estimate_sheet", ["aaa館"], "12-04 10:00")])) === "aaa館:2,ccc館:1,bbb館:1");
}

// ⑥ 駅と段の食い違い
ok("⑥ 見積の段で見積の駅＝ok", stationStageGapOf("estimate", null, 2) === "ok");
ok("⑥ 見積の段で物件ピックアップの駅＝手前", stationStageGapOf("pickup", null, 2) === "behind");
ok("⑥ 見積の段で内覧後の駅＝先", stationStageGapOf("viewed", null, 2) === "ahead");
ok("⑥ 送っただけ（段1）は手前を問わない・気に入ったまで ok", stationStageGapOf("hearing", null, 1) === "ok" && stationStageGapOf("interested", null, 1) === "ok" && stationStageGapOf("estimate", null, 1) === "ahead");
ok("⑥ 内覧の調整・予定（段3）は2つの駅が ok", stationStageGapOf("viewing_arrange", null, 3) === "ok" && stationStageGapOf("viewing_scheduled", null, 3) === "ok" && stationStageGapOf("estimate", null, 3) === "behind");
ok("⑥ 分かれ道が開いている番・駅の無い番は数えない", stationStageGapOf("pickup", "condition_change", 2) === null && stationStageGapOf(null, null, 2) === null && stationStageGapOf("どこでもない駅", null, 2) === null);
ok("⑥ 段が分からない（生きている物件なし）", stationStageGapOf("estimate", null, null) === "no_stage");

// ⑦ 悪い入力
{
  const bad: StageRecord[] = [{ kind: "sent", name: "メゾン本町", at: "読めない" }, aix("property_send", ["メゾン本町"], "12-05 10:00"), aix("property_send", [], "12-05 10:00"), view("メゾン本町", "2026-12-08", "10:00", "キャンセル", "12-04 10:00"), view("メゾン本町", "日付なし", null, "scheduled", "12-04 10:00")];
  const r = propertyStagesAt(T("12-10 12:00"), bad);
  ok("⑦ 時刻が読めない送付・段の無い AIX・取消の内覧・日付の無い内覧は使わない（名前の無い数にも入れない）", r.alive.length === 0 && r.noNameAix === 0 && r.noNameViewing === 0, r);
  ok("⑦ 段を付ける AIX は3つ（読む側もこの一覧で絞る）", Object.keys(STAGE_AIX).sort().join(",") === "estimate_sheet,meeting_place,viewing_invite");
  const live = propertyStagesAt(T("12-10 12:00"), [sent("サンハイツ", "12-01 10:00"), view("サンハイツ", "2026-12-12", "10:00", "scheduled", null)]);
  ok("⑦ 作られた時刻の無い内覧の行（本番の材料）は T の前の物として使う", live.top === 3, keysOf(live));
}

console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
