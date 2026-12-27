// 物件ごとの段（app/lib/route-property-stages.ts・台帳 #1971）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/route-property-stages.test.ts（全 PASS で exit 0）
// 見る物: ①内覧の当日（時刻の前は3・後は4・時刻が無い時はその日いっぱい3）②T の後にしか記録の無い物件は出ない ③ちょうど30日前は線の内
//   ④名前の無い記録は別に数える・送った物件に合わない名前は別の鍵 ⑤段の混ざり ⑥駅と段の食い違い ⑦悪い入力（時刻が読めない・段の無い AIX・取消）
//   ⑧毎朝の物差しの行（route:station_misread:property の頭の下・名前の無い AIX は月ごと・時刻の無い表の行は使わない）
import { propertyStagesAt, stationStageGapOf, viewingDoneAt, propertyKeyOf, PROPERTY_ALIVE_DAYS, STAGE_AIX, PROPERTY_STAGE_METRIC, propertyStageMetricRowsOf, stageRecordsByConvOf, stageRecordsOfLive, propertyStagesLine, PROPERTY_STAGE_LINE_MAX, estNamesOf, type StageRecord } from "../route-property-stages";
import { screeningSensitiveSignal } from "../screening-sensitive";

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
  ok("④ 名前の無い記録の一番上の段（AIX は内覧調整の3・内覧は済んだ4・30日の外の待ち合わせは入れない）", r.noNameAixTop === 3 && r.noNameViewingTop === 4, r);
  ok("④ 名前の無い記録が無ければ null", propertyStagesAt(T("12-10 12:00"), [sent("メゾン本町", "12-01 10:00")]).noNameAixTop === null && propertyStagesAt(T("12-10 12:00"), []).noNameViewingTop === null);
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

ok("⑥ 生きている物件が無い時: 提案より前の駅は ok・提案から先は送付の記録なし", stationStageGapOf("hearing", null, null) === "ok" && stationStageGapOf("pickup", null, null) === "ok" && stationStageGapOf("proposing", null, null) === "no_stage");

// ⑧ 毎朝の物差しの行（route:station_misread:property の頭の下・記録だけ）
{
  const turn = (conv: string, at: string, node: string | null, branch: string | null = null) => ({ conversation_id: conv, turn_at: /^\d{2}-\d{2} /.test(at) ? J(at) : at, route_node: node, route_branch: branch });
  const recs = stageRecordsByConvOf({
    sent: [{ conversation_id: "c1", property_name: "メゾン本町 302", sent_at: J("12-01 10:00") }, { conversation_id: "c2", property_name: "サンハイツ", sent_at: J("12-01 10:00") }, { conversation_id: "c2", property_name: "グラン北堀江", sent_at: J("12-02 10:00") },
      { conversation_id: "c4", property_name: "時刻の無い館", sent_at: null }, { conversation_id: "c7", property_name: "コーポ西長堀", sent_at: J("12-01 10:00") }, { conversation_id: "c8", property_name: "レジデンス南堀江", sent_at: J("12-01 10:00") }],
    aix: [{ conversation_id: "c1", aix_type: "estimate_sheet", created_at: J("12-05 10:00"), property_names: ["メゾン本町"] }, { conversation_id: "c2", aix_type: "estimate_sheet", created_at: J("12-05 10:00"), property_names: ["サンハイツ"] },
      { conversation_id: "c3", aix_type: "viewing_invite", created_at: J("12-05 10:00"), property_names: [] },
      { conversation_id: "c7", aix_type: "estimate_sheet", created_at: J("12-02 10:00"), property_names: ["コーポ西長堀"] }, { conversation_id: "c7", aix_type: "estimate_sheet", created_at: J("12-03 10:00"), property_names: [] }],
    vis: [{ conversation_id: "c2", property_name: "グラン北堀江", scheduled_date: "2026-12-12", scheduled_time: "14:00", status: "scheduled", created_at: J("12-06 10:00") },
      { conversation_id: "c7", property_name: "コーポ西長堀", scheduled_date: "2026-12-04", scheduled_time: "10:00", status: "done", created_at: J("12-02 10:00") },
      { conversation_id: "c8", property_name: null, scheduled_date: "2026-12-03", scheduled_time: "10:00", status: "done", created_at: J("12-02 10:00") }],
    applied: [{ conversation_id: "c1", property_name: "メゾン本町", applied_at: null }],
  });
  ok("⑧ 時刻の無い行は使わない（送付・申込）", !recs.has("c4") && (recs.get("c1") ?? []).length === 2, [...recs.entries()].map(([k, v]) => `${k}:${v.length}`));
  const rows = propertyStageMetricRowsOf([
    turn("c1", "12-06 10:00", "estimate"), // 段2・見積の駅＝ok
    turn("c1", "12-07 10:00", "pickup"), // 段2・物件1つで手前＝single
    turn("c2", "12-07 10:00", "estimate"), // 段3（内覧の予定）と段2が混ざる・見積の駅は段3より手前＝behind・mixed
    turn("c2", "12-08 10:00", "viewing_scheduled", "condition_change"), // 分かれ道＝数えない
    turn("c3", "12-07 10:00", "viewing_arrange"), // 名前の無い AIX＝noname（食い違いに混ぜない）
    turn("c5", "12-07 10:00", "proposing"), // 記録が無いのに提案の駅＝no_stage
    turn("c5", "12-01 10:00", "hearing"), // 記録が無い・ヒアリング＝照らす物が無い（分母に入れない）
    turn("c6", "12-07 10:00", null), // 駅の無い番＝数えない
    turn("c1", "読めない", "estimate"),
    turn("c7", "12-07 10:00", "viewed"), // 内覧後（段4）・名前の無い見積（段2）は段4より上でない＝ふつうに照らす＝ok
    turn("c8", "12-07 10:00", "viewing_arrange"), // 送った（段1）だけ・名前の無い内覧（済んだ＝段4）が上＝一番上が分からない＝noname_viewing
  ], recs, T("12-28 06:00"));
  const v = (k: string) => rows.find((r) => r.metric === (k ? `${PROPERTY_STAGE_METRIC}:${k}` : PROPERTY_STAGE_METRIC));
  ok("⑧ 頭の名前は route:station_misread の下", PROPERTY_STAGE_METRIC === "route:station_misread:property" && rows.every((r) => r.metric.startsWith("route:station_misread:property")));
  ok("⑧ 照らせた番 4（ok 2・手前 2）＝食い違い 50%（物件の無いヒアリングの番は分母に入れない・名前の無い見積が下の段なら照らす）", v("")?.value === 50 && v("")?.n === 4 && v("behind")?.value === 2 && v("ahead")?.value === 0, rows);
  ok("⑧ 物件1つの食い違い 1・段が混ざる 1", v("single")?.value === 1 && v("mixed")?.value === 1, rows);
  ok("⑧ 送付の記録なし 1（n は駅のある番 8）", v("no_stage")?.value === 1 && v("no_stage")?.n === 8, rows);
  ok("⑧ 名前の無い内覧が上の段＝noname_viewing 1（n は駅のある番）", v("noname_viewing")?.value === 1 && v("noname_viewing")?.n === 8, rows);
  const nn = v("noname_aix");
  const bm = (nn?.detail?.byMonth ?? {}) as Record<string, { n: number; noname: number; noname_viewing: number; no_stage: number; judged: number; gap: number }>;
  ok("⑧ 名前の無い AIX は今月の数・月ごとの detail", nn?.value === 1 && nn?.n === 8 && nn?.detail?.month === "2026-12" && bm["2026-12"]?.noname === 1 && bm["2026-12"]?.noname_viewing === 1 && bm["2026-12"]?.judged === 4 && bm["2026-12"]?.gap === 2 && bm["2026-12"]?.no_stage === 1, nn);
  const next = propertyStageMetricRowsOf([turn("c3", "12-07 10:00", "viewing_arrange")], recs, T("01-05 10:00") + 365 * 864e5);
  ok("⑧ 今月に番が無ければ 0（前の月は detail に残る）", next.find((r) => r.metric.endsWith(":noname_aix"))?.value === 0 && next.find((r) => r.metric.endsWith(":noname_aix"))?.n === 0 && next[0].value === null);
}

// ⑨ 本番の材料の1行（#1971 ③・PROPERTY_STAGE_LINE）
{
  const live = stageRecordsOfLive({
    sent: [{ property_name: "メゾン本町", sent_at: J("12-01 10:00") }, { property_name: "持ち込みの館", sent_at: J("12-01 11:00"), shared_only: true }],
    aix: [{ aix_type: "estimate_sheet", created_at: J("12-05 10:00"), property_names: ["メゾン本町"] }, { aix_type: "property_send", created_at: J("12-02 10:00"), property_names: ["メゾン本町"] }],
    vis: [{ property_name: "メゾン本町", scheduled_date: "2026-12-12", scheduled_time: "14:00", status: "scheduled" }],
  });
  ok("⑨ 共有だけの物件と段の無い AIX は入れない・内覧の行は作られた時刻なし（もう分かっている）", live.length === 3 && live.every((r) => !(r.kind === "sent" && r.name === "持ち込みの館")) && live.some((r) => r.kind === "viewing" && r.at === null), live);
  const noHi = propertyStagesAt(T("12-10 12:00"), [sent("メゾン本町", "12-01 10:00")]);
  ok("⑨ 段2以上が無ければ行は空", propertyStagesLine(noHi, ["メゾン本町"]) === "");
  const recs = [sent("メゾン本町 302", "12-01 10:00"), sent("サンハイツ", "12-02 10:00"), sent("グラン北堀江", "12-03 10:00"), aix("estimate_sheet", ["メゾン本町"], "12-05 10:00"), aix("viewing_invite", ["送っていない館"], "12-06 10:00"), view("サンハイツ", "2026-12-08", "10:00", "done", "12-04 10:00")];
  const st = propertyStagesAt(T("12-10 12:00"), recs);
  const ln = propertyStagesLine(st, ["メゾン本町 302", "サンハイツ", "グラン北堀江"]);
  ok("⑨ 名前は送った物件の名前に戻す・段の高い順・合わない物は名前を出さない・送っただけは数", ln.includes("サンハイツ＝内覧後") && ln.includes("（送った一覧に無い物件）＝内覧の調整・予定") && ln.includes("メゾン本町 302＝見積") && ln.includes("ほか送っただけ 1件") && !ln.includes("送っていない館") && ln.indexOf("サンハイツ") < ln.indexOf("メゾン本町"), ln);
  ok("⑨ 駅は会話に1つ・どの物件の話かは会話を読んで決める（決め打ちしない）", ln.endsWith("地図の駅は会話に1つ（この番がどの物件の話かは会話を読んで決める）"), ln);
  const unk = propertyStagesAt(T("12-10 12:00"), [sent("メゾン本町", "12-01 10:00"), aix("estimate_sheet", ["メゾン本町"], "12-05 10:00"), aix("meeting_place", [], "12-06 10:00")]);
  ok("⑨ 名前の無い記録が上の段の時は「先かもしれない」を添える", propertyStagesLine(unk, ["メゾン本町"]).includes("一番進んだ段はこれより先かもしれない"));
  const many = propertyStagesAt(T("12-10 12:00"), ["a館1", "b館2", "c館3", "d館4", "e館5"].flatMap((n, i) => [sent(n, `12-0${i + 1} 10:00`), aix("estimate_sheet", [n], `12-0${i + 2} 10:00`)]));
  const lm = propertyStagesLine(many, ["a館1", "b館2", "c館3", "d館4", "e館5"]);
  ok(`⑨ 名前で並べるのは ${PROPERTY_STAGE_LINE_MAX} 件まで・残りは数`, (lm.match(/＝見積/g) ?? []).length === PROPERTY_STAGE_LINE_MAX && lm.includes("ほか段の進んだ物件 1件"), lm);
  // 網（審査の事情）に当たらない（決まった語だけで作る・物件名は材料にもう出ている物）。わざと網の語を足すと当たる＝点検が生きている
  ok("⑨ 行の決まった語は審査の事情の網に当たらない", screeningSensitiveSignal(ln) === null && screeningSensitiveSignal(propertyStagesLine(unk, ["メゾン本町"])) === null && screeningSensitiveSignal(lm) === null);
  ok("⑨ 網の点検が生きている（網の語を足すと当たる）", screeningSensitiveSignal(`${ln}滞納`) !== null);
}

// ⑩ 見積の記録の id のつながりで名前を付ける（#1971・統括役 12/28 8時台・見つけ①「見積の記録に物件の id がある物だけ、その記録の物件名を使う・あいまいな一致はしない」）
{
  const at5 = J("12-05 10:00"), at6 = J("12-06 10:00"), at7 = J("12-07 10:00");
  const sentRows = [{ property_name: "メゾン本町", sent_at: J("12-01 10:00") }];
  const aixRows = [
    { aix_type: "estimate_sheet", created_at: at5, property_names: ["", "リバーサイド南", "メゾン本町"] }, // 0 は空の名前（番号は空を除く前のまま）
    { aix_type: "estimate_sheet", created_at: at6, property_names: ["ベイコート"] }, // つながる記録が違う番号・違う AIX だけ
    { aix_type: "meeting_place", created_at: at7, property_names: ["シティ東"] }, // 見積の AIX ではない
  ];
  const est = [
    { aix_at: at5, item_index: 1, property_name: "リバーサイド南 403号室" },
    { aix_at: at5, item_index: 2, property_name: "別の書き方の名前" }, // 送った物件に合う鍵（メゾン本町）は送った名前のまま
    { aix_at: at6, item_index: 1, property_name: "番号違いの名前" }, // 番号が違う＝使わない
    { aix_at: J("12-04 10:00"), item_index: 0, property_name: "別の AIX の名前" }, // つながる AIX の時刻が違う＝使わない
    { aix_at: at7, item_index: 0, property_name: "待ち合わせの名前" }, // 見積の AIX でない行には付けない
  ];
  const recs = stageRecordsOfLive({ sent: sentRows, aix: aixRows, est });
  const st = propertyStagesAt(T("12-10 12:00"), recs);
  const ln = propertyStagesLine(st, ["メゾン本町"]);
  ok("⑩ 送った物件に合わない見積の物件は、同じ AIX・同じ番号の見積の記録の物件名", ln.includes("リバーサイド南 403号室＝見積"), ln);
  ok("⑩ 送った物件に合う鍵は送った名前のまま（記録の名前に替えない）", ln.includes("メゾン本町＝見積") && !ln.includes("別の書き方の名前"), ln);
  ok("⑩ 番号違い・時刻の違う AIX の記録は使わない（名前は出さない）", !ln.includes("番号違いの名前") && !ln.includes("別の AIX の名前") && (ln.match(/（送った一覧に無い物件）＝見積/g) ?? []).length === 1, ln);
  ok("⑩ 見積の AIX でない行（待ち合わせ）には付けない", !ln.includes("待ち合わせの名前") && ln.includes("（送った一覧に無い物件）＝内覧の調整・予定"), ln);
  const lbRows = st.alive.filter((a) => a.label);
  ok("⑩ label は合わない鍵の1つだけ・合う鍵と名の付かない鍵は label を持たない", lbRows.length === 1 && lbRows[0].label === "リバーサイド南 403号室" && !lbRows[0].matched && st.alive.filter((a) => !a.label).every((a) => !("label" in a)), st.alive);
  ok("⑩ つながりが無い時は今までと同じ記録（estNames を持たない）", JSON.stringify(stageRecordsOfLive({ sent: sentRows, aix: aixRows })) === JSON.stringify(stageRecordsOfLive({ sent: sentRows, aix: aixRows, est: [] })) && stageRecordsOfLive({ sent: sentRows, aix: aixRows }).every((r) => !("estNames" in r)));
  ok("⑩ つながりが無い時の行は今までと同じ（名前は出さない）", propertyStagesLine(propertyStagesAt(T("12-10 12:00"), stageRecordsOfLive({ sent: sentRows, aix: aixRows })), ["メゾン本町"]).includes("（送った一覧に無い物件）＝見積"));
  ok("⑩ estNamesOf: 見積の AIX でない・時刻が読めない・番号が外れは使わない", estNamesOf(aixRows[2], est) === null && estNamesOf({ aix_type: "estimate_sheet", created_at: "?", property_names: ["x"] }, est) === null
    && estNamesOf(aixRows[0], [{ aix_at: at5, item_index: -1, property_name: "負" }, { aix_at: at5, item_index: 1.5, property_name: "小数" }, { aix_at: at5, item_index: 1, property_name: "  " }]) === null
    && JSON.stringify(estNamesOf(aixRows[0], est)) === JSON.stringify([null, "リバーサイド南 403号室", "別の書き方の名前"]));
  ok("⑩ 名前の付いた行も審査の事情の網に当たらない（決まった語のまま）", screeningSensitiveSignal(ln) === null);
  const forged = { ...st, alive: st.alive.map((a) => (a.matched ? { ...a, label: "付けてはいけない名前" } : a)) };
  ok("⑩ 行は送った物件に合う鍵に label があっても送った名前を出す", !propertyStagesLine(forged, ["メゾン本町"]).includes("付けてはいけない名前") && propertyStagesLine(forged, ["メゾン本町"]).includes("メゾン本町＝見積"));
}

console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
