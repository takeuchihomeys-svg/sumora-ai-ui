// npx tsx scripts/lib/__tests__/turn-segments.test.ts
// 2026-12-25 作業員W2（台帳 #1682・統括役の決め1 12/25 2時「guideTurnsOf を fullTurnsOf に揃える（はい）」）:
//   番の切り方の正本（turn-segments）・全部の記録の番と地図の監査の番が同じになるか（形で見る）・旧の番の形は1字も変わらないか・
//   切り替え ROUTE_PROGRESS_FULL_TURNS（記録だけ・既定 off）の並べと見込みの始め直し・数え方の版 v7（作った文だけ・本番の本文は使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { turnSegmentsOf, FOLLOWUP_GAP_MS as GAP_SEG } from "../turn-segments";
import { fullTurnsOf, FOLLOWUP_GAP_MS, type FMsg } from "../full-record-turns";
import { guideTurnsOf } from "../guide-measure";
import { turnsSummaryOf, runLabelOf, compareFactOf, compareLineText, rebaseForecastOf, nightOfMs, turnsModeArg, routeFullTurnsOn, REBASE_MARK, type CompareLine } from "../route-full-turns";
import { countVersionOf, COUNT_VERSION, ROUTE_FULL_TURNS_VERSION, countVersionLine } from "../../../app/lib/metric-map";
import { recordOnlyOffFromSource, fullRecordVerdict } from "../improve-flow-bottlenecks";
import { withRouteTurnsFacts } from "../../check-improve-flow";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const at = (h: number) => new Date(Date.UTC(2026, 9, 1, 0, 0) + h * 3_600_000).toISOString();
const cust = (h: number, text: string): FMsg => ({ sender: "customer", text, created_at: at(h) });
const tk = (h: number, text: string, aix = false, writer: string | null = "takeuchi"): FMsg => ({ sender: "staff", text, created_at: at(h), staff_writer: writer, staff_writer_source: writer ? "device" : null, is_aix_generated: aix });
const emp = (h: number, text: string): FMsg => ({ sender: "staff", text, created_at: at(h), staff_writer: "employee", staff_writer_source: "device", is_aix_generated: false });
const src = (rel: string) => readFileSync(join(__dirname, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

// 1つの会話に、番の始まりの形を全部入れる（最初の通が AIX・従業員の後に続けた・追客・ふつう）
const MIXED: FMsg[] = [
  cust(0, "物件ありますか"), tk(1, "物件のご案内", true, null), tk(1.1, "ご確認ください"),          // 最初の通が AIX（first）
  cust(5, "ありがとうございます"), emp(5.5, "確認します"), tk(6, "ご都合のよろしい日時はございますか？"), // 従業員の後に続けた（after_other）
  cust(10, "土曜で"), tk(11, "かしこまりました"), tk(40, "その後いかがでしょうか"),                     // ふつう（first）＋追客（followup）
  cust(41, "見ました"), tk(42, "承知しました"),                                                       // ふつう（first・旧の番も数える）
];
const MIXED_AIX = [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }];

t("正本の切り方: 束の直後・従業員の後に続けた・追客・書き手の決め（null＝分からない番だけ・*＝問わない）", () => {
  assert.equal(GAP_SEG, 24 * 3_600_000); assert.equal(FOLLOWUP_GAP_MS, GAP_SEG, "全部の記録の側も同じ線（正本から）");
  const sg = turnSegmentsOf(MIXED);
  assert.deepEqual(sg.map((x) => [x.start, x.joined]), [[1, "first"], [5, "after_other"], [7, "first"], [8, "followup"], [10, "first"]]);
  assert.equal(sg[2].last, false, "追客の前の切れは並びの最後でない＝お客様の返事はまだ"); assert.equal(sg[2].endAt, at(40));
  assert.equal(sg[3].prevOursAt, at(11)); assert.equal(sg[3].endAt, at(41)); assert.equal(sg[3].last, true);
  assert.deepEqual([sg[1].burstFrom, sg[1].burstTo], [3, 4], "従業員の後に続けた番の束は従業員の通の前のお客様の通");
  assert.equal(turnSegmentsOf(MIXED, { writer: "employee" }).length, 1, "従業員の番は従業員の通がある切れだけ");
  assert.deepEqual(turnSegmentsOf([cust(0, "a"), tk(1, "b", true, null)], { writer: null }).map((x) => x.start), [1], "書き手の分からない切れ");
  assert.deepEqual(turnSegmentsOf(MIXED, { writer: "*" }).map((x) => [x.start, x.joined, x.writer]), [[1, "first", "takeuchi"], [4, "first", "employee"], [7, "first", "takeuchi"], [8, "followup", "takeuchi"], [10, "first", "takeuchi"]], "書き手を問わない時は切れの始めから");
});

t("揃える: 地図の監査の fullTurns の番＝全部の記録の番（時刻と始まりの形が1つずつ同じ）・旧の番は今のまま（3つ足りない）", () => {
  const full = fullTurnsOf(MIXED, MIXED_AIX);
  const gF = guideTurnsOf("c", MIXED as never, MIXED_AIX, [], 48, { fullTurns: true });
  assert.deepEqual(gF.map((x) => [x.at, x.joined]), full.map((x) => [x.at, x.joined]), "番の時刻と形が同じ");
  assert.deepEqual(gF.map((x) => x.act), full.map((x) => x.act), "一手も同じ（AIX の1秒の余裕・早い方・aix:unknown）");
  const gO = guideTurnsOf("c", MIXED as never, MIXED_AIX, [], 48, {});
  assert.deepEqual(gO.map((x) => x.at), [at(11), at(42)], "旧の番（最初の通が AIX・従業員の後・追客を数えない）");
  assert.equal(full.length - gO.length, 3);
  assert.ok(gO.every((x) => !("joined" in x) && !("prevOursAt" in x)), "旧の番の行の形は変わらない（json の欄が増えない）");
  assert.equal(gF.find((x) => x.joined === "followup")?.prevOursAt, at(11));
  // 書き手は番の書き手（AIX の通は書き手が空でも竹内さんの番）・出所は番の通の最初の分かった物
  assert.equal(gF[0].writer, "takeuchi"); assert.equal(gF[0].writerSrc, "device");
});

t("追客の前の番は返事が来ていない＝離れた（返事は追客の番に数える）・追客の番は返事で測る", () => {
  const gF = guideTurnsOf("c", MIXED as never, MIXED_AIX, [], 48, { fullTurns: true });
  const before = gF.find((x) => x.at === at(11))!, fu = gF.find((x) => x.at === at(40))!;
  assert.equal(before.outcome, "left"); assert.equal(before.reply, "silent"); assert.equal(before.hours, null);
  assert.equal(fu.reply === "silent", false, "追客の番はお客様の返事（1時間後）で測る"); assert.equal(fu.hours, 1);
  const gO = guideTurnsOf("c", MIXED as never, MIXED_AIX, [], 48, {});
  assert.equal(gO.find((x) => x.at === at(11))!.hours, 30, "旧の番は追客の後の返事まで1つの番（今と同じ）");
});

t("全部の記録の番: AIX の通があるのに記録が無ければ aix:unknown（手打ちの締めで数えない）・firstMoveH の窓の外の AIX の通は見ない", () => {
  const ms = [cust(0, "物件ありますか"), tk(1, "物件のご案内", true, null), tk(1.1, "ご確認ください")];
  assert.equal(guideTurnsOf("c", ms as never, [], [], 48, { fullTurns: true })[0].act, "aix:unknown");
  assert.equal(fullTurnsOf(ms, [])[0].act, "aix:unknown");
  assert.equal(guideTurnsOf("c", ms as never, [], [], 48, { fullTurns: true })[0].actKind, "aix");
  const late = [cust(0, "物件ありますか"), tk(1, "確認します"), tk(5, "物件のご案内", true, null)];
  assert.match(guideTurnsOf("c", late as never, [], [], 48, { fullTurns: true, firstMoveH: 2 })[0].act, /^reply:/, "窓の外の AIX の通は一手にしない");
});

t("全部の記録の番の束の文: 追客の番も前の番と同じ並び（旧は同じ配列を2回並べ替えて、追客の番だけ新しい順になっていた）", () => {
  const ms = [cust(0, "一つ目"), cust(0.1, "二つ目"), tk(1, "承知しました"), tk(30, "その後いかがでしょうか"), cust(31, "はい")];
  const [a, b] = fullTurnsOf(ms, []);
  assert.equal(a.burstRaw, "一つ目\n二つ目"); assert.equal(b.burstRaw, a.burstRaw, "追客の番の束の文の並び");
});

t("切り替え ROUTE_PROGRESS_FULL_TURNS: 12/28 から既定 all（4晩並べた後・台帳 #1711）＝記録だけの off の見張りから外れる・名簿と読む所の既定が同じ・env の off で止まる・引数で上書き", () => {
  const sw = src("../../../app/lib/switch-stage.ts");
  const off = recordOnlyOffFromSource(sw, new Set());
  assert.equal(off.find((x) => x.name === "ROUTE_PROGRESS_FULL_TURNS"), undefined, "既定 all＝記録だけの off の見張り（3日を超えたら赤）が数えない");
  assert.match(sw, /\{ name: "ROUTE_PROGRESS_FULL_TURNS", defaultStage: \{ kind: "all" \} \}/, "名簿の既定が all");
  assert.match(src("../route-full-turns.ts"), /stagedOn\("ROUTE_PROGRESS_FULL_TURNS", env, STAGE_ALL\)/, "読む所の既定も all（名簿だけ変えても台本の既定が off のままだと届かない・12/28 の確かめ）");
  assert.equal(routeFullTurnsOn({}), true); assert.equal(routeFullTurnsOn({ ROUTE_PROGRESS_FULL_TURNS: "off" }), false); assert.equal(routeFullTurnsOn({ ROUTE_PROGRESS_FULL_TURNS_STAGE: "off" }), false); assert.equal(routeFullTurnsOn({ ROUTE_PROGRESS_FULL_TURNS: "on" }), true);
  assert.equal(turnsModeArg(["--full-turns"]), "full"); assert.equal(turnsModeArg(["--old-turns"]), "old"); assert.equal(turnsModeArg([]), null);
});

t("配線: 地図の監査は旧と新の両方を作り主を切り替えで選ぶ・並べを書く・横の json・追客は lastStaffAt で当てる／全部の記録の表は揃えた後の数／流れの点検は状態と並べ", () => {
  const a = src("../../audit-route-progress-takeuchi.ts");
  assert.match(a, /full: guideTurnsOf\([^\n]*\{ \.\.\.gOpts, fullTurns: true \}\)/);
  assert.match(a, /const PRIMARY: "old" \| "full" = turnsModeArg\(process\.argv\) \?\? \(routeFullTurnsOn\(\) \? "full" : "old"\);/);
  assert.match(a, /if \(!narrowed && !CONVS\.length\) \{ try \{ appendCompare\(cmp\); \}/, "窓を絞った回と会話を選んだ回は並べない");
  assert.match(a, /\.\$\{OTHER\}-turns\.json/);
  assert.match(a, /locOnce\(T, followup \? t\.prevOursAt \?\? null : null\)/);
  assert.ok(!/\brows\.push\(/.test(a), "行は旧と新の箱に入れる");
  const b = src("../../full-record-turns.ts");
  assert.match(b, /guideTurnsOf\(c, msgs as unknown as GMsg\[\], aix, gDs, 48, \{ fullTurns: true \}\)/);
  assert.match(b, /notInGuideFull: turnsOut\.filter\(\(x\) => !x\.inGuideFull\)\.length, guideFullOn: routeFullTurnsOn\(\)/);
  const c = src("../../check-improve-flow.ts");
  assert.match(c, /fullRecord: withRouteTurnsFacts\(fullRecordFacts\(\)\)/);
  const m = src("../metric-map-server.ts");
  assert.equal((m.match(/countVersionOf\(def\.metric, \{ routeFullTurns: routeFullTurnsOn\(\) \}\)/g) ?? []).length, 2, "版の1行と数の detail の2か所");
});

const row = (conv: string, agree: string, outcome: string, joined?: string) => ({ conv, at: at(1), node: "pickup", branch: null, agree, dir: "same", outcome, after: "pickup", ...(joined ? { joined } : {}) });
t("2つの数: 合う側・候補の一致（route:next_match の木と同じ）・進み（route:progress の木と同じ）・新の番の始まりの形ごと", () => {
  const old = [row("a", "aix_match", "advanced"), row("a", "other_aix", "stuck"), row("b", "no_next", "left")];
  const s = turnsSummaryOf(old);
  assert.deepEqual([s.turns, s.convs, s.agree, s.nextMatch, s.nextN, s.progressN], [3, 2, 1, 50, 2, 2], "no_next は木の n に入れない");
  assert.equal(s.byJoined, undefined, "旧の番には形の数を付けない");
  const full = [...old.map((r) => ({ ...r, joined: "first" })), row("c", "reply_match", "advanced", "followup")];
  const f = turnsSummaryOf(full);
  assert.deepEqual(f.byJoined, { first: 3, followup: 1 }); assert.deepEqual(f.agreeByJoined, { first: 1, followup: 1 });
  assert.equal(runLabelOf({ days: 60, maxConv: 400, handInvite: true }), "days=60・max=400");
  assert.equal(runLabelOf({ days: 115, since: "2026-09-01", maxConv: 400, firstMove: true, handInvite: true }), "since=2026-09-01・max=400・first-move");
  assert.equal(nightOfMs(Date.parse("2026-12-24T17:30:00Z")), "2026-12-24", "JST 2時半は前の晩");
  const line = (night: string, label: string, nm: number): CompareLine => ({ at: `${night}T14:00:00Z`, night, label, mode: "old", convs: 10, measured: 9, old: { ...s, nextMatch: nm }, full: { ...f } });
  const lines = [line("2026-12-24", "since=2026-09-01・max=400・first-move", 60), line("2026-12-24", "days=60・max=400", 57.6), line("2026-12-25", "days=60・max=400", 58), line("2026-12-25", "days=60・max=400", 59)];
  const fact = compareFactOf(lines)!;
  assert.deepEqual([fact.label, fact.nights, fact.first, fact.last.old.nextMatch], ["days=60・max=400", 2, "2026-12-24", 59], "地図の木の回を先に・同じ晩は最後の回");
  assert.match(compareLineText(fact.last), /^12-25 days=60・max=400: 旧 3番 候補の一致 59%（n 2）・進み .*／新 4番 .*（新の番の始まり: 束の直後 3・従業員の後に続けた 0・追客 1・主は旧）$/);
  assert.equal(compareFactOf([]), null);
});

t("見込みの始め直し: before を新しい数に・幅は旧の差のまま・変わった日の1行を頭に・済んだ行と葉の行と別の数は飛ばす", () => {
  const it = { id: 608, stage: "waiting_owner", forecast_metric: "route:next_match_60d", forecast_leaf: "route:next_match_60d", forecast_before: "57.6", forecast_before_n: 262, forecast_low: "59", forecast_high: "62", forecast_basis: "作業員R 11/23: …" };
  const r = rebaseForecastOf(it, { value: 55, n: 410 }, "2026-12-27")!;
  assert.deepEqual([r.forecast_before, r.forecast_before_n, r.forecast_low, r.forecast_high, r.forecast_verdict], [55, 410, 56.4, 59.4, "pending"]);
  assert.ok(r.forecast_basis.startsWith(`【2026-12-27 ${REBASE_MARK}`)); assert.ok(r.forecast_basis.endsWith("作業員R 11/23: …"), "前の根拠は消さない");
  assert.match(r.line, /旧 57\.6%（262番）→ 新 55%（410番）/);
  assert.equal(rebaseForecastOf({ ...it, forecast_basis: r.forecast_basis }, { value: 54, n: 420 }, "2026-12-28"), null, "2回目は始め直さない");
  assert.equal(rebaseForecastOf({ ...it, forecast_leaf: "route:progress_60d/station=pickup", forecast_metric: "route:progress_60d" }, { value: 40, n: 300 }, "2026-12-27"), null, "葉の見込みは今は根だけ");
  assert.equal(rebaseForecastOf({ ...it, forecast_metric: "route:sg_match", forecast_leaf: "route:sg_match" }, { value: 40, n: 300 }, "2026-12-27"), null, "数え方が変わらない数");
  assert.equal(rebaseForecastOf({ ...it, forecast_before: null }, { value: 40, n: 300 }, "2026-12-27"), null);
});

t("数え方の版: 地図の2つの根だけ・切り替えが on の日から v7 を前に（off の日は今の版のまま＝毎朝の「版が変わった」は on の日に1回）", () => {
  assert.equal(countVersionOf("route:next_match_60d"), COUNT_VERSION["route:next_match_60d"]);
  assert.equal(countVersionOf("route:next_match_60d", { routeFullTurns: true }), `${ROUTE_FULL_TURNS_VERSION}／${COUNT_VERSION["route:next_match_60d"]}`);
  assert.equal(countVersionOf("route:progress_60d", { routeFullTurns: true })?.startsWith("v7 "), true);
  assert.equal(countVersionOf("aix_turn:match_60d_device", { routeFullTurns: true }), COUNT_VERSION["aix_turn:match_60d_device"], "ほかの根は変えない");
  assert.match(countVersionLine(COUNT_VERSION["route:progress_60d"], countVersionOf("route:progress_60d", { routeFullTurns: true }), true), /数え方の版が変わった/);
  assert.equal(countVersionLine(COUNT_VERSION["route:progress_60d"], countVersionOf("route:progress_60d", { routeFullTurns: false }), true), "");
});

t("流れの点検の行: off の間は旧の番で赤のまま（切り替えと並べを出す）・on なら揃えた後の数・on なのに表が古い形は赤", () => {
  const now = Date.parse("2026-12-25T00:00:00Z");
  const f = { at: "2026-12-24T16:00:00Z", turns: 2179, notInGuide: 865, aixFirst: 400, afterOther: 300, followup: 199, dedup: true };
  const lines: CompareLine[] = [{ at: "2026-12-24T17:00:00Z", night: "2026-12-24", label: "days=60・max=400", mode: "old", convs: 1, measured: 1, old: turnsSummaryOf([row("a", "aix_match", "advanced")]), full: turnsSummaryOf([row("a", "aix_match", "advanced", "first")]) }];
  const offF = withRouteTurnsFacts({ ...f, notInGuideFull: 30 }, { on: false, lines })!;
  const v0 = fullRecordVerdict(offF, now);
  assert.equal(v0.state, "bad"); assert.match(v0.why, /数えない番 865（40%/); assert.match(v0.why, /揃えた後（fullTurns）が数えない番 30/); assert.match(v0.why, /切り替え ROUTE_PROGRESS_FULL_TURNS off/); assert.match(v0.why, /並べた晩 1（12-24〜・12-24 days=60・max=400: 旧 1番/);
  const v1 = fullRecordVerdict(withRouteTurnsFacts({ ...f, notInGuideFull: 30 }, { on: true, lines }), now);
  assert.equal(v1.state, "ok", "on・揃えた後の数えない番 1% は緑"); assert.match(v1.why, /切り替え ROUTE_PROGRESS_FULL_TURNS on/);
  assert.equal(fullRecordVerdict(withRouteTurnsFacts(f, { on: true, lines }), now).state, "bad", "on なのに表に揃えた後の数が無い＝作り直す");
  assert.match(fullRecordVerdict(withRouteTurnsFacts({ ...f, notInGuideFull: 30 }, { on: false, lines: [] }), now).why, /並べはまだ無い/);
  assert.equal(withRouteTurnsFacts(null, { on: true, lines }), null);
});

console.log(`turn-segments ok ${n}`);
