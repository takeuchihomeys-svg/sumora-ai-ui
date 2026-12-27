// npx tsx app/lib/__tests__/route-map-extras.test.ts
// 2026-12-27 作業員W1（#1759 柱4・STRATEGY_TABLE_LINE／ROUTE_ARMS_LINE／SCENE_TREE_LINE 既定 off）: 地図の文に足す3つの行（記録の数は作り物と今の表）
import assert from "node:assert/strict";
import { applyRouteBrainTextIfEnabled, buildApplyRouteBrainText, routeArmOf, routeTimedArmsOf, ROUTE_NODES, APPLY_ROUTE_EXTRA_MAX, type ApplyRouteLocation } from "../apply-route-map";
import { routeEvidenceMarks } from "../interest-leaf";
import { actJa, recordKeyOf, routeArmsLine, sceneTreeLine, strategyCandidates, strategyCandidatesLine, withRouteMapExtras } from "../route-map-extras";
import { ROUTE_RECORD } from "../route-record-snapshot";
import { leafFirstActs } from "../strategy-table";

const deps = { armOf: routeArmOf, timedArmsOf: routeTimedArmsOf };
const locAt = (node: ApplyRouteLocation["node"], branch: ApplyRouteLocation["branch"] = null): ApplyRouteLocation =>
  ({ node, branch, next: node ? ROUTE_NODES[node].next : null, wayBack: null, aim: node ? ROUTE_NODES[node].aim : [], evidence: [] });
const ON = { STRATEGY_TABLE_LINE: "on", ROUTE_ARMS_LINE: "on", SCENE_TREE_LINE: "on" };

// 鍵と一手の読み方
assert.equal(recordKeyOf({ node: "hearing", branch: null }), "hearing");
assert.equal(recordKeyOf({ node: "pickup", branch: "condition_change" }), "分:condition_change");
assert.equal(actJa("reply:promise"), "約束の返信（2段の1段目）");
assert.equal(actJa("aix:property_send"), "AIX property_send");

// 作戦の表の候補: 進める・待つを2つずつまで・この番の一手が同じ葉は1つ・4つまで・両側を必ず並べる
{
  const rec = { hearing: { n: 100, viewing: 0, viewingN: 0, apply: 0, applyN: 0, acts: [["reply:promise", 60, 0, 0], ["aix:property_send", 20, 0, 0], ["reply:answer", 10, 0, 0], ["aix:estimate_sheet", 5, 0, 0], ["reply:invite_viewing", 4, 0, 0]] as const } };
  const c = strategyCandidates({ station: "hearing", branch: null, signals: ["その他"] }, rec as never);
  assert.ok(c.length >= 2 && c.length <= 4, `2〜4（今 ${c.length}）`);
  assert.ok(c.some((l) => l.push === "進める") && c.some((l) => l.push === "待つ"), "進める葉と待つ葉の両方");
  assert.ok(c.filter((l) => l.push === "進める").length <= 2 && c.filter((l) => l.push === "待つ").length <= 2);
  assert.equal(c[0].id, "pc_promise", "一番多い一手（約束の返信）の葉が先頭");
  const acts = c.flatMap((l) => leafFirstActs(l).slice(0, 1));
  assert.equal(new Set(acts).size, acts.length, "この番の一手が同じ葉は1つ");
  assert.ok(!c.some((l) => l.generic) || c.find((l) => l.generic)!.push === "待つ");
  // 記録の無い駅でも両側を1つずつ（数 0 の葉は後回し）
  const none = strategyCandidates({ station: "hearing", branch: null, signals: ["その他"] }, {} as never);
  assert.deepEqual([none.some((l) => l.push === "進める"), none.some((l) => l.push === "待つ"), none.length <= 4], [true, true, true]);
  // 申込以降・位置の無い番は候補なし
  assert.deepEqual(strategyCandidates({ station: "applying", branch: null, signals: [] }), []);
  // 今の表（全部の記録）: どの本線の駅でも 2〜4 で両側がある
  for (const st of ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed"]) {
    const x = strategyCandidates({ station: st, branch: null, signals: ["その他"] });
    assert.ok(x.length >= 2 && x.length <= 4 && x.some((l) => l.push === "進める") && x.some((l) => l.push === "待つ"), `${st}: ${x.map((l) => l.id).join(",")}`);
  }
  const ln = strategyCandidatesLine(c);
  assert.match(ln, /^作戦の表の候補（.*決め打ちではない）: 進める＝「/);
  assert.match(ln, /待つ＝「/);
  assert.equal(strategyCandidatesLine([]), "");
}

// 駅の中の腕: 内覧予定は番への返しの腕と時刻の腕・腕の無い駅と分かれ道の番は出さない
{
  const vs = routeArmsLine(locAt("viewing_scheduled"), null, deps);
  assert.equal(vs.armId, "vs_wait_answer");
  assert.match(vs.line, /^駅の中の分かれ道（腕）: この番は「お問い合わせに答えて内覧の日を待つ（申込を急がない）」（待つ/);
  assert.match(vs.line, /時刻で送る手（番への返しにはしない）/);
  assert.equal(routeArmsLine(locAt("viewed"), "apply_intent", deps).line, "", "内覧後の申込の意思の腕（申込のご案内）は地図の次の一手と同じ＝重ねて出さない");
  assert.equal(routeArmsLine(locAt("viewed"), "cost_question", deps).armId, "vd_wait_answer", "内覧後のほかの番は答えて待つの腕");
  assert.deepEqual(routeArmsLine(locAt("estimate"), null, deps), { line: "", armId: null }, "腕の無い駅");
  assert.deepEqual(routeArmsLine(locAt("viewed", "viewing_lapsed"), null, deps), { line: "", armId: null }, "分かれ道の番");
  const same = { ...locAt("viewing_scheduled"), next: { label: "お問い合わせに答えて内覧の日を待つ（申込を急がない）", aix: [] } };
  assert.equal(routeArmsLine(same, null, deps).line, "", "腕の一手が地図の次の一手と同じ番は出さない");
}

// 大きな地図の木: n 10 未満は出さない・申込の分かる番 5 以上の一手だけ・割合は分母つき
{
  const rec = {
    hearing: { n: 30, viewing: 3, viewingN: 30, apply: 6, applyN: 30, acts: [["reply:promise", 20, 4, 20], ["aix:property_send", 6, 2, 6], ["reply:answer", 3, 1, 3]] as const },
    tiny: { n: 9, viewing: 1, viewingN: 9, apply: 1, applyN: 9, acts: [] as const },
  };
  const meta = { from: "2026-05-30", to: "2026-12-20" };
  const t = sceneTreeLine("hearing", rec as never, meta);
  assert.equal(t.depth, 1);
  assert.match(t.line, /^大きな地図の木（竹内さんの全部の記録 5\/30〜12\/20・この位置の番 30）: 14日の内に内覧 10%（3\/30）・30日の内に申込 20%（6\/30）/);
  assert.match(t.line, /申込まで行った番の一手の多い順: 約束の返信（2段の1段目） 4\/20・AIX property_send 2\/6（数だけ/);
  assert.ok(!t.line.includes("答える返信"), "申込の分かる番が 5 未満の一手は出さない");
  assert.deepEqual(sceneTreeLine("tiny", rec as never, meta), { line: "", depth: 0 }, "n 10 未満");
  assert.deepEqual(sceneTreeLine("nope", rec as never, meta), { line: "", depth: 0 });
  assert.ok(sceneTreeLine("hearing").line.length > 0 && ROUTE_RECORD.hearing.n >= 10, "今の表の聞き取りの駅");
}

// 包み: off は同じ物・on は行と根拠・材料の文は ※の前・印
{
  const loc = locAt("viewing_scheduled");
  assert.equal(withRouteMapExtras(loc, { customerTurnText: "x" }, {}, deps), loc, "全部 off は同じ物（文も1バイトも同じ）");
  const on = withRouteMapExtras(loc, { customerTurnText: "当日の駐車場はありますか", routeType: null, nowMs: Date.parse("2026-12-27T00:00:00Z") }, ON, deps);
  assert.equal(on.extra?.length, 3);
  assert.ok(on.evidence.some((e) => /^作戦の候補:[a-z_,]+$/.test(e)) && on.evidence.includes("腕:vs_wait_answer") && on.evidence.includes("地図の木:1"));
  assert.ok(!on.extra!.some((l) => l.includes("駐車場")), "お客様の言葉は入れない");
  const text = buildApplyRouteBrainText(on);
  const i = text.indexOf("作戦の表の候補"), j = text.indexOf("※位置は網");
  assert.ok(i > 0 && j > i && text.includes("駅の中の分かれ道（腕）") && text.includes("大きな地図の木"), "※の行の前に3行");
  assert.equal(buildApplyRouteBrainText({ ...on, extra: undefined }), buildApplyRouteBrainText(loc), "行の無い位置の文は今までと同じ");
  const marks: Record<string, number> = {}; const fm: { il?: string } = {};
  routeEvidenceMarks(on.evidence, marks, fm);
  assert.ok(marks.route_strategy >= 2 && marks.route_strategy <= 4 && marks.route_arm === 1 && marks.scene_tree === 1, JSON.stringify(marks));
  // 1つだけ on
  const only = withRouteMapExtras(loc, { customerTurnText: "" }, { ROUTE_ARMS_LINE: "on" }, deps);
  assert.deepEqual([only.extra?.length, only.evidence], [1, ["腕:vs_wait_answer"]]);
  // 上限: 足した行は APPLY_ROUTE_EXTRA_MAX まで（ほかの部分の上限は今まで通り）
  const long = buildApplyRouteBrainText({ ...loc, extra: ["あ".repeat(APPLY_ROUTE_EXTRA_MAX + 50)] });
  assert.ok(long.includes("…\n※位置は網"), "長い行は切って ※の行は残す");
  // 位置の無い番・申込以降は足さない
  assert.equal(withRouteMapExtras(locAt(null), { customerTurnText: "" }, ON, deps).extra, undefined);
  assert.equal(withRouteMapExtras(locAt("applying"), { customerTurnText: "" }, ON, deps).extra, undefined, "申込以降は作戦の表・腕・木のどれにも当たらない");
}

// 入口（applyRouteBrainTextIfEnabled）: off は今までと同じ文・on は行が足される
{
  const s = { stage: "estimate_sent" as const, customerTurnText: "見積ありがとうございます。費用はこれで全部ですか？", routeType: null };
  const off = applyRouteBrainTextIfEnabled(s, {});
  const on = applyRouteBrainTextIfEnabled(s, ON);
  assert.ok(off.loc && !off.loc.extra && !off.text.includes("作戦の表の候補"));
  assert.ok(on.text.startsWith(off.text.slice(0, off.text.indexOf("※位置は網"))), "前の部分は同じ");
  assert.ok(on.text.includes("作戦の表の候補") && on.text.includes("大きな地図の木") && !on.text.includes("駅の中の分かれ道（腕）"), "見積の駅には腕が無い");
  assert.ok(!on.text.includes("費用はこれで全部"), "お客様の言葉は入れない");
}
// 2026-12-28 作業員W1（#1971 ③・PROPERTY_STAGE_LINE 既定 off）: 物件ごとの段の1行（材料は今ある値を受け取るだけ・駅は変えない）
{
  const now = Date.parse("2026-12-10T03:00:00Z");
  const sig = {
    customerTurnText: "",
    nowMs: now,
    stageSentProps: [{ property_name: "メゾン本町", sent_at: "2026-12-01T01:00:00Z" }, { property_name: "サンハイツ", sent_at: "2026-12-02T01:00:00Z" }, { property_name: "持ち込みの館", sent_at: "2026-12-03T01:00:00Z", shared_only: true }],
    stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: ["メゾン本町"] }, { aix_type: "property_send", created_at: "2026-12-02T01:00:00Z", property_names: ["サンハイツ"] }],
    viewingHistoryRows: [{ scheduled_date: "2026-12-12", scheduled_time: "14:00", status: "scheduled", property_name: "サンハイツ" }],
  };
  const loc = locAt("estimate");
  assert.equal(withRouteMapExtras(loc, sig, {}, deps), loc, "off は同じ物（1バイトも変わらない）");
  const on = withRouteMapExtras(loc, sig, { PROPERTY_STAGE_LINE: "on" }, deps);
  assert.equal(on.node, "estimate", "駅は変えない");
  assert.equal(on.extra?.length, 1);
  const ln = on.extra![0];
  assert.ok(ln.startsWith("物件ごとの段") && ln.includes("サンハイツ＝内覧の調整・予定") && ln.includes("メゾン本町＝見積"), ln);
  assert.ok(ln.indexOf("サンハイツ") < ln.indexOf("メゾン本町"), "段の高い順");
  assert.ok(!ln.includes("持ち込みの館"), "共有だけの物件は送ったに入れない");
  assert.deepEqual(on.evidence, ["物件の段:3"]);
  const marks: Record<string, number> = {};
  routeEvidenceMarks(on.evidence, marks, {});
  assert.equal(marks.property_stage, 3);
  assert.equal(withRouteMapExtras(loc, { ...sig, stageAixLogs: [], viewingHistoryRows: [] }, { PROPERTY_STAGE_LINE: "on" }, deps), loc, "段2以上が無い番（送っただけ）は同じ物");
  assert.equal(withRouteMapExtras(loc, { customerTurnText: "" }, { PROPERTY_STAGE_LINE: "on" }, deps), loc, "材料を渡さない呼び出しも同じ物");
  // 入口: off は出さない・on は ※の行の前に入る
  const s2 = { stage: "estimate_sent" as const, routeType: null, ...sig };
  const a = applyRouteBrainTextIfEnabled(s2, {}), b = applyRouteBrainTextIfEnabled(s2, { PROPERTY_STAGE_LINE: "on" });
  assert.ok(!a.text.includes("物件ごとの段") && b.text.includes("物件ごとの段"), "off は出さない・on は出す");
  assert.ok(b.text.indexOf("物件ごとの段") < b.text.indexOf("※位置は網"), "※の行の前");
  assert.equal(b.loc?.node, a.loc?.node, "入口でも駅は同じ");
}
// 2026-12-28 作業員W1（#1971・統括役 12/28 8時台・見つけ①）: 見積の記録のつながり（stageEstimateLinks）で、送った物件に合わない見積の物件に名前が付く
{
  const now = Date.parse("2026-12-10T03:00:00Z");
  const sig = {
    customerTurnText: "",
    nowMs: now,
    stageSentProps: [{ property_name: "メゾン本町", sent_at: "2026-12-01T01:00:00Z" }],
    stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: ["リバーサイド南"] }],
    stageEstimateLinks: [{ aix_at: "2026-12-05T01:00:00.000+00:00", item_index: 0, property_name: "リバーサイド南 403号室" }],
  };
  const loc = locAt("estimate");
  assert.equal(withRouteMapExtras(loc, sig, {}, deps), loc, "off は同じ物（つながりを渡しても1バイトも変わらない）");
  const on = withRouteMapExtras(loc, sig, { PROPERTY_STAGE_LINE: "on" }, deps);
  assert.ok(on.extra?.[0]?.includes("リバーサイド南 403号室＝見積"), "on は見積の記録の名前（時刻の書き方が違っても同じ時刻なら同じ AIX）");
  const noLink = withRouteMapExtras(loc, { ...sig, stageEstimateLinks: [] }, { PROPERTY_STAGE_LINE: "on" }, deps);
  assert.ok(noLink.extra?.[0]?.includes("（送った一覧に無い物件）＝見積"), "つながりが無ければ今までと同じ");
  assert.deepEqual(on.evidence, noLink.evidence, "印（段）は名前で変わらない");
  const a = applyRouteBrainTextIfEnabled({ stage: "estimate_sent" as const, routeType: null, ...sig }, {});
  assert.ok(!a.text.includes("物件ごとの段") && !a.text.includes("リバーサイド"), "入口でも off は出さない");
}
console.log("route-map-extras: ok");
