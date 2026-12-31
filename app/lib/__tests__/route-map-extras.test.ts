// npx tsx app/lib/__tests__/route-map-extras.test.ts
// 2026-12-27 作業員W1（#1759 柱4・STRATEGY_TABLE_LINE／ROUTE_ARMS_LINE／SCENE_TREE_LINE 既定 off）: 地図の文に足す3つの行（記録の数は作り物と今の表）
import assert from "node:assert/strict";
import { applyRouteBrainTextIfEnabled, buildApplyRouteBrainText, routeArmOf, routeTimedArmsOf, ROUTE_NODES, APPLY_ROUTE_EXTRA_MAX, type ApplyRouteLocation } from "../apply-route-map";
import { routeEvidenceMarks, ROUTE_EXTRA_DROPPED } from "../interest-leaf";
import { actJa, fitRouteExtraLines, recordKeyOf, routeArmsLine, routeExtraRankOf, ROUTE_EXTRA_KEEP_ORDER, sceneTreeLine, strategyCandidates, strategyCandidatesLine, withRouteMapExtras } from "../route-map-extras";
import { ROUTE_RECORD } from "../route-record-snapshot";
import { leafFirstActs } from "../strategy-table";
import { STATION_EXPECT_V, type StationExpectRead, type StationExpectTable } from "../station-expect";
import { turnSceneOf } from "../turn-situation";
import { mapTreeOf, type MapTreeRead, type MapTreeReadResult } from "../map-tree-read";
import { MAP_TREE_JOIN, MAP_TREE_REPLY_OPEN, MAP_TREE_V, mapSceneKeyOf, type MapTreeNode } from "../map-tree-key";
import { classifyCustomerBurst, REACTION_JA } from "../customer-reaction-predict";
import { BRAIN_ROUTE_ASK_HEAD, brainRouteAnswerFieldOf, withBrainRouteAsk } from "../brain-route-answer";

const deps = { armOf: routeArmOf, timedArmsOf: routeTimedArmsOf };
const locAt = (node: ApplyRouteLocation["node"], branch: ApplyRouteLocation["branch"] = null): ApplyRouteLocation =>
  ({ node, branch, next: node ? ROUTE_NODES[node].next : null, wayBack: null, aim: node ? ROUTE_NODES[node].aim : [], evidence: [] });
const ON = { STRATEGY_TABLE_LINE: "on", ROUTE_ARMS_LINE: "on", SCENE_TREE_LINE: "on" };

// 鍵と一手の読み方
assert.equal(recordKeyOf({ node: "hearing", branch: null }), "hearing");
assert.equal(recordKeyOf({ node: "pickup", branch: "condition_change" }), "分:condition_change");
assert.equal(actJa("reply:promise"), "約束の返信（2段の1段目）");
assert.equal(actJa("aix:property_send"), "AIX property_send");
assert.equal(actJa("both:estimate_sheet"), "返信＋AIX estimate_sheet", "2026-12-28 #2012 ①: 地図の木の4段目の返信＋AIX");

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
  const sg = { customerTurnText: "当日の駐車場はありますか", routeType: null, nowMs: Date.parse("2026-12-27T00:00:00Z") };
  const one = (k: string) => withRouteMapExtras(loc, sg, { [k]: "on" }, deps);
  const [s1, a1, t1] = [one("STRATEGY_TABLE_LINE"), one("ROUTE_ARMS_LINE"), one("SCENE_TREE_LINE")];
  assert.deepEqual([s1.extra?.length, a1.extra?.length, t1.extra?.length], [1, 1, 1], "1本ずつ on は行が1つ");
  assert.ok(/^作戦の候補:[a-z_,]+$/.test(s1.evidence[0]) && a1.evidence[0] === "腕:vs_wait_answer" && t1.evidence[0] === "地図の木:1");
  const on = withRouteMapExtras(loc, sg, ON, deps);
  // 2026-12-28 作業員W1（#1994）: 3本 on は足した順（作戦の表→腕→木）に、上限に入る行だけ丸ごと。#1759 ①（上限 620・残す順 物件の段→腕→作戦の表→木）:
  //   今の表ではこの駅の3行の計 453字＝上限の内で全部（420 の時は木の行が落ちていた・その前は木の行を途中で切っていた）
  const want = fitRouteExtraLines([s1.extra![0], a1.extra![0], t1.extra![0]], APPLY_ROUTE_EXTRA_MAX, [s1, a1, t1].map((x) => routeExtraRankOf(x.evidence[0])));
  assert.deepEqual(on.extra, want.kept, "包みの行＝1本ずつの行を足した順に fitRouteExtraLines（残す順つき）");
  const sum3 = [s1, a1, t1].reduce((n, x) => n + x.extra![0].length + 1, -1);
  assert.ok(sum3 <= APPLY_ROUTE_EXTRA_MAX ? want.dropped.length === 0 : want.dropped.includes(2), `3行（${sum3}字）が上限の内なら全部・超えるなら先に落ちるのは木の行`);
  assert.deepEqual(on.evidence, [s1.evidence[0], a1.evidence[0], t1.evidence[0]].map((e, k) => (want.dropped.includes(k) ? ROUTE_EXTRA_DROPPED : "") + e), "落とした行の根拠だけ「足した行を落とした:」");
  assert.ok(!on.extra!.some((l) => l.includes("駐車場")), "お客様の言葉は入れない");
  const text = buildApplyRouteBrainText(on);
  const i = text.indexOf("作戦の表の候補"), j = text.indexOf("※位置は網");
  assert.ok(i > 0 && j > i && text.includes("駅の中の分かれ道（腕）"), "※の行の前に作戦の表と腕");
  assert.ok(on.extra!.every((l) => text.includes(l + "\n")), "残した行は丸ごと文に");
  assert.equal(text.includes("大きな地図の木"), !want.dropped.includes(2), "落とした行は文に無い");
  assert.equal(buildApplyRouteBrainText({ ...on, extra: undefined }), buildApplyRouteBrainText(loc), "行の無い位置の文は今までと同じ");
  const marks: Record<string, number> = {}; const fm: { il?: string } = {};
  routeEvidenceMarks(on.evidence, marks, fm);
  assert.ok(marks.route_strategy >= 2 && marks.route_strategy <= 4 && marks.route_arm === 1, JSON.stringify(marks));
  assert.deepEqual([marks.scene_tree, marks.scene_tree_dropped], want.dropped.includes(2) ? [undefined, 1] : [1, undefined], "木の行の印は見た時だけ scene_tree・落とした時は scene_tree_dropped");
  // 1つだけ on
  const only = withRouteMapExtras(loc, { customerTurnText: "" }, { ROUTE_ARMS_LINE: "on" }, deps);
  assert.deepEqual([only.extra?.length, only.evidence], [1, ["腕:vs_wait_answer"]]);
  // 上限: 足した行は APPLY_ROUTE_EXTRA_MAX まで。1行で超える行は丸ごと落とす（途中で切らない・#1994）・※の行は残す（ほかの部分の上限は今まで通り）
  const long = buildApplyRouteBrainText({ ...loc, extra: ["あ".repeat(APPLY_ROUTE_EXTRA_MAX + 50)] });
  assert.equal(long, buildApplyRouteBrainText(loc), "長い1行は丸ごと落とす（途中で切った行も「…」も無い）");
  assert.ok(long.endsWith("※位置は網。どう返すか・AIX にするかはあなたが会話を読んで決める。"), "※の行は残す");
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
// 2026-12-28 作業員W1（#1994・統括役 12/28 8時台「行の途中で切らない・上限を超えたら行ごとに落とし、どの行を落としたかの印を残す」・地図関連が先 12f57af9）
{
  const MAX = APPLY_ROUTE_EXTRA_MAX;
  const L = (c: string, n: number) => c.repeat(n);
  const TAIL = "\n※位置は網";
  const markOf = (ev: readonly string[]) => { const m: Record<string, number> = {}; routeEvidenceMarks(ev, m, {}); return m; };
  /** #1994 の前の足した行の文（filter(Boolean).join → 上限を超えたら途中で切って「…」） */
  const oldExtra = (xs: readonly string[]) => { const t = xs.filter(Boolean).join("\n"); return t.length > MAX ? t.slice(0, MAX - 1) + "…" : t; };
  /** #1994 の前の地図の文（足した行の無い文の ※の行の前に、今までの足した行の文を入れる） */
  const oldText = (lc: ApplyRouteLocation, xs: readonly string[]) => { const b = buildApplyRouteBrainText({ ...lc, extra: undefined }), c = b.lastIndexOf(TAIL), t = oldExtra(xs); return t ? b.slice(0, c) + "\n" + t + b.slice(c) : b; };

  // ① 純関数: 上限の内は全部を同じ順で（今までの文と1字も同じ）・空の行は数えない／超える時は渡した行そのもの・計は上限の内・落とした行は前に残した行と並べると超える
  assert.deepEqual(fitRouteExtraLines([]), { kept: [], dropped: [] });
  assert.deepEqual(fitRouteExtraLines(["", "あ", "", "い"]), { kept: ["あ", "い"], dropped: [] }, "空の行は数えない（落とした事にもしない）");
  assert.deepEqual(fitRouteExtraLines(["", "あ", "", "い"], MAX, [3, 2, 1, 0]), { kept: ["あ", "い"], dropped: [] }, "残す順つきでも空の行は数えない・表示の順");
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const LEN = Math.round(MAX * 0.6); // 行の長さは上限の 6割まで（上限の内と超えの両方が出る）
  let under = 0, over = 0;
  for (let k = 0; k < 3000; k++) {
    const xs = Array.from({ length: 1 + rnd(5) }, () => (rnd(6) === 0 ? "" : L("あいうえお"[rnd(5)], 1 + rnd(LEN))));
    const f = fitRouteExtraLines(xs);
    if (xs.filter(Boolean).join("\n").length <= MAX) { under++; assert.equal(f.kept.join("\n"), oldExtra(xs), "上限の内は今までと1字も同じ"); assert.deepEqual(f.dropped, []); continue; }
    over++;
    const keptAt = xs.map((_, n) => n).filter((n) => xs[n] && !f.dropped.includes(n));
    assert.deepEqual(f.kept, keptAt.map((n) => xs[n]), "残した行＝渡した行そのもの（同じ順・途中で切らない）");
    assert.ok(f.kept.join("\n").length <= MAX && !f.kept.join("\n").includes("…"), "計は上限の内・「…」なし");
    for (const d of f.dropped) assert.ok([...keptAt.filter((n) => n < d).map((n) => xs[n]), xs[d]].join("\n").length > MAX, "落とした行は前に残した行と並べると上限を超える（前の行が先）");
  }
  assert.ok(under > 300 && over > 300, `上限の内 ${under}・超え ${over} の両方を試す`);
  // #1759 ①: 残す順（rank・小さいほど先・同じ番号は前の行が先）つき。上限の内は rank があっても rank 無しと同じ（全部・表示の順＝今までと1字も同じ）／
  //   超える時: 残した行は渡した行そのもの（表示の順）・計は上限の内・dropped は小さい順・落とした行は「残す順で前に残した行」と並べると超える（残す順が先）
  let rUnder = 0, rOver = 0, rDiff = 0;
  for (let k = 0; k < 3000; k++) {
    const xs = Array.from({ length: 1 + rnd(5) }, () => (rnd(6) === 0 ? "" : L("あいうえお"[rnd(5)], 1 + rnd(LEN))));
    const rk = xs.map(() => rnd(5) - 1);
    const f = fitRouteExtraLines(xs, MAX, rk), f0 = fitRouteExtraLines(xs);
    if (xs.filter(Boolean).join("\n").length <= MAX) { rUnder++; assert.deepEqual(f, f0, "上限の内は rank があっても同じ（全部・表示の順）"); continue; }
    rOver++;
    if (JSON.stringify(f) !== JSON.stringify(f0)) rDiff++;
    const keptAt = xs.map((_, n) => n).filter((n) => xs[n] && !f.dropped.includes(n));
    assert.deepEqual(f.kept, keptAt.map((n) => xs[n]), "残した行は渡した行そのもの・表示の順のまま");
    assert.deepEqual(f.dropped, [...f.dropped].sort((a, b) => a - b), "dropped は小さい順");
    assert.ok(f.dropped.every((n) => xs[n]) && f.kept.join("\n").length <= MAX, "空の行は落とした事にしない・計は上限の内");
    const first = (a: number, b: number) => rk[a] < rk[b] || (rk[a] === rk[b] && a < b);
    for (const d of f.dropped) assert.ok([...keptAt.filter((n) => first(n, d)).map((n) => xs[n]), xs[d]].join("\n").length > MAX, "落とした行は残す順で前に残した行と並べると上限を超える");
  }
  assert.ok(rUnder > 300 && rOver > 300 && rDiff > 100, `残す順つき: 上限の内 ${rUnder}・超え ${rOver}（rank 無しと残す行が違う ${rDiff}）`);

  // ② 落とす順と境目（行の間の改行も数える）。#1759 ①（統括役 12/28 9時台の決め）で上限は 620・境目は 619・620・621 字
  assert.equal(MAX, 620, "上限は 620（#1759 ①）");
  assert.deepEqual([619, 620, 621].map((n) => fitRouteExtraLines([L("あ", n)]).dropped), [[], [], [0]], "1行は 619・620 は入る・621 は丸ごと落とす");
  assert.deepEqual(fitRouteExtraLines([L("あ", 300), L("い", 318)]).dropped, [], "619（300＋改行＋318）は全部");
  assert.deepEqual(fitRouteExtraLines([L("あ", 300), L("い", 319)]).dropped, [], "ちょうど上限（300＋改行＋319＝620）は全部");
  assert.deepEqual(fitRouteExtraLines([L("あ", 300), L("い", 320)]), { kept: [L("あ", 300)], dropped: [1] }, "1字超え（621）は後ろの行を丸ごと");
  assert.deepEqual(fitRouteExtraLines([L("あ", 350), L("い", 300), L("う", 200)]), { kept: [L("あ", 350), L("う", 200)], dropped: [1] }, "入らない行だけ落とし、後ろの短い行は入れば残す");
  assert.deepEqual(fitRouteExtraLines([L("い", 400), L("あ", 250)]), { kept: [L("い", 400)], dropped: [1] }, "残す順が無い時は前の行ほど先（長さでは選ばない）");
  assert.deepEqual(fitRouteExtraLines([L("あ", MAX + 1), L("い", 10)]), { kept: [L("い", 10)], dropped: [0] }, "1行で上限を超える行も丸ごと落とす");
  assert.deepEqual(fitRouteExtraLines([L("あ", 30), L("い", 30)], 40), { kept: [L("あ", 30)], dropped: [1] }, "上限は引数でも");
  // #1759 ①: 残す順（rank・小さいほど先）で入れる・残した行は表示の順（渡した並び）のまま・dropped は小さい順
  assert.deepEqual(fitRouteExtraLines([L("い", 400), L("あ", 250)], MAX, [1, 0]), { kept: [L("あ", 250)], dropped: [0] }, "番号の小さい行が先（後ろの行でも）");
  assert.deepEqual(fitRouteExtraLines([L("い", 400), L("あ", 250)], MAX, [0, 0]), fitRouteExtraLines([L("い", 400), L("あ", 250)]), "同じ番号は前の行が先（残す順が無い時と同じ）");
  assert.deepEqual(fitRouteExtraLines([L("あ", 350), L("い", 300), L("う", 200), L("え", 100)], MAX, [3, 2, 1, 0]), { kept: [L("い", 300), L("う", 200), L("え", 100)], dropped: [0] }, "残す順で入れ、残した行は表示の順");
  assert.deepEqual(fitRouteExtraLines([L("あ", 300), L("い", 300), L("う", 300), L("え", 300)], MAX, [1, 3, 0, 2]), { kept: [L("あ", 300), L("う", 300)], dropped: [1, 3] }, "dropped は小さい順（落ちた順ではない）");
  //   残す順の正本と根拠の頭（物件の段→腕→作戦の表→木・知らない根拠は一番後ろ・「足した行を落とした:」の根拠も一番後ろ）
  assert.deepEqual([...ROUTE_EXTRA_KEEP_ORDER], ["物件の段", "腕", "作戦の候補", "地図の木"], "残す順の正本（統括役 12/28 9時台の決め）");
  assert.deepEqual(["物件の段:2", "腕:vs_wait_answer", "作戦の候補:a,b", "地図の木:1", "物件の段", "x:1", "", ROUTE_EXTRA_DROPPED + "物件の段:2"].map(routeExtraRankOf), [0, 1, 2, 3, 4, 4, 4, 4]);
  //   4本の境目（作戦の表 200・腕 100・木 T・物件の段 170＝計 473＋T）: 619・620 は全部・621 は木の行だけ落とす（残す順が無いと物件の段の行が落ちていた）
  const RK4 = ["作戦の候補:a,b", "腕:x", "地図の木:1", "物件の段:2"].map(routeExtraRankOf);
  const four = (t: number) => [L("作", 200), L("腕", 100), L("木", t), L("物", 170)];
  assert.deepEqual([146, 147].map((t) => fitRouteExtraLines(four(t), MAX, RK4)), [{ kept: four(146), dropped: [] }, { kept: four(147), dropped: [] }], "619・620 は4行とも");
  assert.deepEqual(fitRouteExtraLines(four(148), MAX, RK4), { kept: [L("作", 200), L("腕", 100), L("物", 170)], dropped: [2] }, "621 は木の行だけ落とす（表示の順のまま）");
  assert.deepEqual(fitRouteExtraLines(four(148)).dropped, [3], "残す順が無い時（#1994）は後ろの物件の段の行が落ちていた");
  assert.deepEqual(fitRouteExtraLines([L("作", 400), L("腕", 100), L("木", 100), L("物", 170)], MAX, RK4), { kept: [L("腕", 100), L("木", 100), L("物", 170)], dropped: [0] }, "作戦の表の行が入らない時は落とし、後ろの順の木の行は入れば残す");

  // ③ 地図の文: 上限の内は今までの文と1字も同じ・超える時は入らない行を丸ごと落とす（途中で切った行も「…」も無い）・※の行は残す
  const lh = locAt("hearing"), dots = (t: string) => (t.match(/…/g) ?? []).length;
  const xsU = [L("あ", 150), "", L("い", 150), L("う", 100)];
  assert.equal(buildApplyRouteBrainText({ ...lh, extra: xsU }), oldText(lh, xsU), "上限の内（402字）は今までの文と1字も同じ");
  const xsE = [L("あ", 300), L("い", 319)];
  assert.equal(buildApplyRouteBrainText({ ...lh, extra: xsE }), oldText(lh, xsE), "ちょうど上限（620字）も今までの文と1字も同じ");
  assert.equal(buildApplyRouteBrainText({ ...lh, extra: [L("あ", 300), L("い", 320)] }), oldText(lh, [L("あ", 300)]), "621字は後ろの行を丸ごと落とす");
  const xsO = [L("あ", 350), L("い", 300), L("う", 200)], tO = buildApplyRouteBrainText({ ...lh, extra: xsO });
  assert.equal(tO, oldText(lh, [L("あ", 350), L("う", 200)]), "超える時は入らない行を丸ごと落とす（地図の文の守りは表示の順・包みが先に残す順で落とす）");
  assert.ok(dots(tO) === dots(buildApplyRouteBrainText(lh)) && tO.endsWith("※位置は網。どう返すか・AIX にするかはあなたが会話を読んで決める。"), "「…」を足さない・※の行は残す");
  assert.notEqual(tO, oldText(lh, xsO), "今までは「い」の行を途中で切っていた（ここだけ変わる）");

  // ④ 包み: 入らない行は丸ごと落とし、根拠は「足した行を落とした:<根拠>」・印は <印>_dropped だけ（ブレインが見ていない行の印は付けない）・入る時は今まで通り
  const sigE = { customerTurnText: "", nowMs: Date.parse("2026-12-10T03:00:00Z"), stageSentProps: [{ property_name: "メゾン本町", sent_at: "2026-12-01T01:00:00Z" }], stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: ["メゾン本町"] }] };
  const le = locAt("estimate"), PS = { PROPERTY_STAGE_LINE: "on" };
  const p1 = withRouteMapExtras(le, sigE, PS, deps);
  assert.deepEqual([p1.extra?.length, p1.evidence], [1, ["物件の段:2"]]);
  const room = MAX - p1.extra![0].length; // 前の行がこの長さなら、改行の1字で物件の段の行は入らない
  const d = withRouteMapExtras({ ...le, extra: [L("前", room)] }, sigE, PS, deps);
  assert.deepEqual([d.extra, d.evidence], [[L("前", room)], [ROUTE_EXTRA_DROPPED + "物件の段:2"]], "物件の段の行は丸ごと落とし、根拠は「足した行を落とした:物件の段:2」");
  const mk: Record<string, number> = {}; routeEvidenceMarks(d.evidence, mk, {});
  assert.deepEqual(mk, { property_stage_dropped: 2 }, "印は property_stage_dropped だけ（property_stage は付けない＝影の比べの的にならない）");
  assert.equal(buildApplyRouteBrainText(d), buildApplyRouteBrainText({ ...le, extra: [L("前", room)] }), "地図の文にも出ない");
  const fits = withRouteMapExtras({ ...le, extra: [L("前", room - 1)] }, sigE, PS, deps);
  assert.deepEqual([fits.extra?.length, fits.evidence], [2, ["物件の段:2"]], "ちょうど入る時は今まで通り");
  const huge = L("あ", MAX);
  const h = withRouteMapExtras(le, { ...sigE, stageSentProps: [{ property_name: huge, sent_at: "2026-12-01T01:00:00Z" }], stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: [huge] }] }, PS, deps);
  assert.deepEqual([h.extra, h.evidence], [undefined, [ROUTE_EXTRA_DROPPED + "物件の段:2"]], "1行で上限を超える行は丸ごと落とし、行は無し・根拠だけ");
  assert.equal(buildApplyRouteBrainText(h), buildApplyRouteBrainText(le), "地図の文は off と同じ");
  // #1759 ①: 4本 on で上限を超える時は残す順（物件の段→腕→作戦の表→木）で入れる＝木の行から落ちる・物件の段の行は残る（表示の順は足した順のまま）。
  //   今の表の駅（内覧の予定）の3行に、作り物の物件の名前の長さで物件の段の行の長さを合わせ、4行の計を 619・620・621 字にする
  const lv = locAt("viewing_scheduled"), ALL4 = { ...ON, ...PS };
  const sigN = (n: number) => { const nm = "館" + L("あ", n); return { ...sigE, routeType: null, customerTurnText: "当日の駐車場はありますか", stageSentProps: [{ property_name: nm, sent_at: "2026-12-01T01:00:00Z" }], stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: [nm] }] }; };
  const one4 = (k: string, n: number) => withRouteMapExtras(lv, sigN(n), { [k]: "on" }, deps);
  const k3 = ["STRATEGY_TABLE_LINE", "ROUTE_ARMS_LINE", "SCENE_TREE_LINE"].map((k) => one4(k, 10));
  const s3 = k3.reduce((n, x) => n + x.extra![0].length, 0), p10 = one4("PROPERTY_STAGE_LINE", 10).extra![0].length; // 名前が短いと送った物件に合わない（名前が出ない）ので 11字から
  const n620 = 10 + MAX - 3 - s3 - p10;
  assert.ok(n620 > 10 && one4("PROPERTY_STAGE_LINE", n620).extra![0].length === p10 + n620 - 10, `物件の段の行は名前の長さだけ伸びる（3行の計 ${s3}・物件の段 ${p10}）`);
  for (const [n, sum] of [[n620 - 1, 619], [n620, 620]] as const) {
    const g = withRouteMapExtras(lv, sigN(n), ALL4, deps);
    assert.equal(g.extra!.join("\n").length, sum);
    assert.deepEqual([g.extra!.length, g.evidence.some((x) => x.startsWith(ROUTE_EXTRA_DROPPED))], [4, false], `${sum}字は4行とも・落とした根拠なし`);
  }
  const g21 = withRouteMapExtras(lv, sigN(n620 + 1), ALL4, deps), p21 = one4("PROPERTY_STAGE_LINE", n620 + 1);
  assert.deepEqual(g21.extra, [k3[0].extra![0], k3[1].extra![0], p21.extra![0]], "621字は木の行だけ落とす（物件の段の行は残る・表示の順のまま）");
  assert.deepEqual(g21.evidence, [k3[0].evidence[0], k3[1].evidence[0], ROUTE_EXTRA_DROPPED + k3[2].evidence[0], p21.evidence[0]], "木の行の根拠だけ「足した行を落とした:」");
  const m21 = markOf(g21.evidence);
  assert.ok(m21.scene_tree === undefined && m21.scene_tree_dropped === 1 && m21.property_stage === 2 && m21.route_arm === 1 && m21.route_strategy >= 2, JSON.stringify(m21));
  const tx21 = buildApplyRouteBrainText(g21);
  assert.ok(tx21.includes(p21.extra![0] + "\n") && !tx21.includes("大きな地図の木"), "地図の文に物件の段の行は丸ごと・木の行は無い");
  assert.deepEqual(fitRouteExtraLines([...k3, p21].map((x) => x.extra![0])).dropped, [3], "残す順が無い時（#1994）は物件の段の行が落ちていた");

  // ⑤ 今の表の4行（作り物の物件の材料）: 包みの行＝1本ずつの行を足した順に fitRouteExtraLines・地図の文で2度目に落ちる行は無い・印は残した行と落とした行に分かれる
  //   上限の内の組（1本〜4本の全部の組）は今までの文と1字も同じ。#1759 ①: 短い名前の材料は 4本とも上限 620 の内・長い名前の材料（物件の段の行が長い）は超える＝残す順で木の行から落ちる
  const KEYS = ["STRATEGY_TABLE_LINE", "ROUTE_ARMS_LINE", "SCENE_TREE_LINE", "PROPERTY_STAGE_LINE"] as const;
  const sig4 = {
    customerTurnText: "", nowMs: Date.parse("2026-12-10T03:00:00Z"), routeType: null,
    stageSentProps: ["メゾン本町", "サンハイツ", "リバーサイド南"].map((n) => ({ property_name: n, sent_at: "2026-12-01T01:00:00Z" })),
    stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: ["メゾン本町", "サンハイツ"] }],
    viewingHistoryRows: [{ scheduled_date: "2026-12-12", scheduled_time: "14:00", status: "scheduled", property_name: "リバーサイド南" }],
  };
  const longNm = ["メゾン本町", "サンハイツ", "リバーサイド南", "グランコート"].map((n) => n + L("東", 45));
  const sig4L = {
    ...sig4,
    stageSentProps: longNm.map((n) => ({ property_name: n, sent_at: "2026-12-01T01:00:00Z" })),
    stageAixLogs: [{ aix_type: "estimate_sheet", created_at: "2026-12-05T01:00:00Z", property_names: longNm.slice(0, 3) }],
    viewingHistoryRows: [{ scheduled_date: "2026-12-12", scheduled_time: "14:00", status: "scheduled", property_name: longNm[3] }],
  };
  // 試験の側の残す順（正本と別に書く＝正本の順を入れ替えたら落ちる）
  const PRI = ["物件の段:", "腕:", "作戦の候補:", "地図の木:"];
  const refDropped = (xs: readonly string[], whys: readonly string[]) => {
    const r = (n: number) => PRI.findIndex((p) => whys[n].startsWith(p));
    const ord = xs.map((_, n) => n).sort((a, b) => r(a) - r(b) || a - b), keep = new Set<number>();
    let used = -1;
    for (const n of ord) if (used + 1 + xs[n].length <= MAX) { keep.add(n); used += 1 + xs[n].length; }
    return xs.map((_, n) => n).filter((n) => !keep.has(n));
  };
  const cnt = { 短い名前: { dropAt: 0, allAt: 0, treeFirst: 0 }, 長い名前: { dropAt: 0, allAt: 0, treeFirst: 0 } };
  let same = 0, sets = 0;
  for (const [tag, sg] of [["短い名前", sig4], ["長い名前", sig4L]] as const) for (const node of ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed", "apply_prep"] as const) {
    const l0 = locAt(node), c = cnt[tag];
    const ones = KEYS.map((k) => withRouteMapExtras(l0, sg, { [k]: "on" }, deps)).filter((x) => x.extra?.length);
    const w = fitRouteExtraLines(ones.map((x) => x.extra![0]), MAX, ones.map((x) => routeExtraRankOf(x.evidence[0])));
    assert.deepEqual(w.dropped, refDropped(ones.map((x) => x.extra![0]), ones.map((x) => x.evidence[0])), `${node}: 落とす行は残す順（物件の段→腕→作戦の表→木）で決まる`);
    const got = withRouteMapExtras(l0, sg, Object.fromEntries(KEYS.map((k) => [k, "on"])), deps);
    assert.deepEqual(got.extra ?? [], w.kept, `${node}: 包みの行＝1本ずつの行を足した順に fitRouteExtraLines（残す順つき）`);
    assert.deepEqual(got.evidence, ones.map((x, n) => (w.dropped.includes(n) ? ROUTE_EXTRA_DROPPED : "") + x.evidence[0]), `${node}: 落とした行の根拠だけ替える`);
    assert.deepEqual(fitRouteExtraLines(got.extra ?? []).dropped, [], `${node}: 地図の文で2度目に落ちる行は無い（同じ上限）`);
    const tx = buildApplyRouteBrainText(got);
    assert.ok((got.extra ?? []).every((l) => tx.includes(l + "\n")) && ones.every((x, n) => !w.dropped.includes(n) || !tx.includes(x.extra![0])), `${node}: 残した行は丸ごと文に・落とした行は文に無い`);
    const mm = markOf(got.evidence);
    for (const [n, x] of ones.entries()) {
      const [[k, v]] = Object.entries(markOf(x.evidence));
      assert.deepEqual([mm[k], mm[`${k}_dropped`]], w.dropped.includes(n) ? [undefined, v] : [v, undefined], `${node}: ${k} の印`);
    }
    if (w.dropped.length) c.dropAt++; else c.allAt++;
    if (w.dropped.length && ones.some((x, n) => x.evidence[0].startsWith("地図の木:") && w.dropped.includes(n)) && ones.every((x, n) => !x.evidence[0].startsWith("物件の段:") || !w.dropped.includes(n))) c.treeFirst++;
    for (let mask = 1; mask < 1 << KEYS.length; mask++) {
      const env = Object.fromEntries(KEYS.filter((_, b) => mask & (1 << b)).map((k) => [k, "on"])), r = withRouteMapExtras(l0, sg, env, deps);
      const all = KEYS.filter((k) => k in env).map((k) => withRouteMapExtras(l0, sg, { [k]: "on" }, deps).extra?.[0]).filter((x): x is string => !!x);
      if (all.join("\n").length > MAX) continue;
      sets++;
      assert.deepEqual(r.extra ?? [], all, `${node}: 上限の内の組は行が全部`);
      if (buildApplyRouteBrainText(r) === oldText(l0, all)) same++;
    }
  }
  assert.ok(sets > 0 && same === sets, `上限の内の組 ${sets} のうち今までの文と1字も同じ ${same}`);
  assert.equal(cnt.短い名前.dropAt, 0, "短い名前の材料は4本 on でも上限 620 の内（#1759 ①）");
  assert.ok(cnt.長い名前.dropAt >= 5 && cnt.長い名前.treeFirst === cnt.長い名前.dropAt, `長い名前の材料は超える駅があり、どれも木の行から落として物件の段の行は残す（${JSON.stringify(cnt.長い名前)}）`);
  console.log(`route-map-extras: #1994/#1759 上限 ${MAX}・上限の内の組 ${sets}（今までと同じ ${same}）・4本 on で行を落とした駅 短い名前 ${cnt.短い名前.dropAt}/10・長い名前 ${cnt.長い名前.dropAt}/10（木から落として物件の段は残した ${cnt.長い名前.treeFirst}）`);
}
// 2026-12-28 作業員W1（#1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の1行（表は作り物・読みの値を受け取るだけ・この包みは DB を読まない）
{
  const MAX = APPLY_ROUTE_EXTRA_MAX;
  const L = (c: string, n: number) => c.repeat(n);
  const tb: StationExpectTable = {
    v: STATION_EXPECT_V, builtAt: "2026-12-27T17:00:00.000Z", mapFp: "fx", mapV: null,
    record: { from: "2026-05-18", to: "2026-12-27", at: "2026-12-27T17:00:00.000Z", turns: 100, convs: 20 },
    level1: "駅×場面", level1From: "試験", thinN: 5, gate1: { level: "駅×場面", hit: 43.9, naive: 40.1, from: "試験", day: "2026-12-27" }, // 2026-12-29 #1964: 素朴な基準の門が開く朝の数
    gateMv: { level: "駅×一手", hit: 50, naive: 40.1, from: "試験", day: "2026-12-27" }, // 2026-12-29 #1964（統括役 16時台）: 一手ごとの次の駅の門が開く作り物の朝の数（本番の表にはまだ無い）
    names: { proposing: "提案", estimate: "見積", viewing_arrange: "内覧の調整" }, acts: { "aix:property_send": "物件送付", "aix:viewing_invite": "内覧の案内" },
    rows: {
      pickup: { n: 40, c: 12, nx: [["proposing", 20], ["estimate", 6]], nxN: 30, ap: [8, 40], vw: [10, 40], dA: 6.5, mA: 4, src: "takeuchi", mv: [{ act: "aix:property_send", n: 15, nx: [["proposing", 10]], nxN: 12, src: "takeuchi" }] },
      estimate: { n: 20, c: 6, nx: [["viewing_arrange", 10]], nxN: 12, ap: [6, 20], vw: [5, 20], dA: 3, mA: 2, src: "takeuchi", mv: [{ act: "aix:viewing_invite", n: 8, nx: [["viewing_arrange", 6]], nxN: 7, src: "takeuchi" }] },
    },
    cells: { "駅×場面": {} },
  };
  const read = (table: StationExpectTable | null, o: Partial<StationExpectRead> = {}): StationExpectRead => ({ table, ms: 0, ok: !!table, timeout: false, cached: true, ...o });
  const lp = locAt("pickup"), SX = { STATION_EXPECT_LINE: "on" };
  const sig = { customerTurnText: "", stationExpect: read(tb) };
  // off: 読みの値を渡しても同じ物（1バイトも変わらない）・根拠も付けない
  assert.equal(withRouteMapExtras(lp, sig, {}, deps), lp, "off は同じ物");
  assert.ok(!withRouteMapExtras(lp, sig, { SCENE_TREE_LINE: "on" }, deps).evidence.some((e) => e.startsWith("駅の想定")), "off は根拠も付けない");
  // on: 1行と根拠2つ（行・読み）・駅は変えない
  const on = withRouteMapExtras(lp, sig, SX, deps);
  assert.equal(on.node, "pickup", "駅は変えない");
  assert.equal(on.extra?.length, 1);
  assert.ok(on.extra![0].startsWith("駅の想定（竹内さん本人の記録 5/18〜12/27") && on.extra![0].includes("次の駅〔上の段へ戻した・場面が読めない番・この駅の本人 30番〕: 提案 67%・見積 20%"), on.extra![0]);
  assert.ok(on.extra![0].includes("一手ごとの次の駅: 物件送付→提案 83%（12番）") && on.extra![0].includes("申込の見込み（駅の段・この駅の本人 40番/12会話）: 30日の内 20%"), on.extra![0]);
  assert.deepEqual(on.evidence, ["駅の想定:b:1", "駅の想定の読み:c:1"]);
  // 2026-12-29 #1964（統括役 16時台「測るまで出さない」）: 一手ごとの門の朝の数が無い表（今の本番）は一手ごとの次の駅を出さない・根拠の一手の数は 0
  const noMv = withRouteMapExtras(lp, { ...sig, stationExpect: read({ ...tb, gateMv: undefined }) }, SX, deps);
  assert.ok(!noMv.extra![0].includes("一手ごと") && noMv.extra![0].includes("次の駅〔上の段へ戻した") && noMv.extra![0].includes("申込の見込み"), noMv.extra![0]);
  assert.deepEqual(noMv.evidence, ["駅の想定:b:0", "駅の想定の読み:c:1"]);
  const mk: Record<string, number> = {}, fm: { il?: string; sxt?: string } = {};
  routeEvidenceMarks(on.evidence, mk, fm);
  assert.deepEqual([mk.station_expect, mk.station_expect_timeout, fm.sxt], [3, undefined, "c|1"], "印は元（3＝上の段へ戻した）・digest の sxt");
  // 場面のマス（今の番のお客様の文の場面＝turn-situation.turnSceneOf・全部の記録の番の場面と同じ読み）
  const txt = "初期費用はいくらくらいになりますか";
  const sc = turnSceneOf(txt);
  assert.ok(sc, "作り文の場面が読める");
  const tbS: StationExpectTable = { ...tb, cells: { "駅×場面": { [`pickup > ${sc}`]: { n: 9, nx: [["estimate", 7], ["proposing", 2]], nxN: 9, src: "takeuchi" } } } };
  const onS = withRouteMapExtras(lp, { customerTurnText: txt, stationExpect: read(tbS) }, SX, deps);
  assert.ok(onS.extra![0].includes("次の駅（この駅でこの場面の本人 9番）: 見積 78%・提案 22%"), onS.extra![0]);
  assert.equal(onS.evidence[0], "駅の想定:t:1");
  // 木の1行: 駅の想定が出た番は出さない・出ない番（表に無い駅）は今まで通り（読みの根拠は残す）
  const both = withRouteMapExtras(lp, sig, { ...SX, SCENE_TREE_LINE: "on" }, deps);
  assert.ok(both.extra!.length === 1 && both.extra![0] === on.extra![0] && !both.evidence.some((e) => e.startsWith("地図の木:")), "木は出さない（同じ駅の割合を2回並べない）");
  const lh2 = locAt("hearing");
  const noRow = withRouteMapExtras(lh2, sig, { ...SX, SCENE_TREE_LINE: "on" }, deps), treeH = withRouteMapExtras(lh2, sig, { SCENE_TREE_LINE: "on" }, deps);
  assert.ok(treeH.extra?.length === 1, "ヒアリングは木の行がある（今の表）");
  assert.deepEqual(noRow.extra, treeH.extra, "表に無い駅は木の行のまま");
  assert.deepEqual(noRow.evidence, [...treeH.evidence, "駅の想定の読み:c:1"], "読みの根拠は残す");
  // 読めない（時間切れ）: 行は無し・根拠と時間切れの印だけ（地図の文は off と同じ）
  const to = withRouteMapExtras(lp, { customerTurnText: "", stationExpect: read(null, { ms: 1500, timeout: true, cached: false }) }, SX, deps);
  assert.deepEqual([to.extra, to.evidence], [undefined, ["駅の想定の読み:1500:0:t"]]);
  const mk2: Record<string, number> = {}, fm2: { sxt?: string } = {};
  routeEvidenceMarks(to.evidence, mk2, fm2);
  assert.deepEqual([mk2.station_expect, mk2.station_expect_timeout, fm2.sxt], [undefined, 1, "1500|0"]);
  assert.equal(buildApplyRouteBrainText(to), buildApplyRouteBrainText(lp), "地図の文は off と同じ");
  // 読みの値が無い（null・渡さない）: 同じ物
  assert.equal(withRouteMapExtras(lp, { customerTurnText: "", stationExpect: null }, SX, deps), lp);
  assert.equal(withRouteMapExtras(lp, { customerTurnText: "" }, SX, deps), lp);
  // 上限: 入らない時は駅の想定の行を丸ごと落とす（正本の並びの外＝知らない根拠の一番後ろ・木と同じ一番先に落とす所）
  assert.equal(routeExtraRankOf("駅の想定:t:3"), ROUTE_EXTRA_KEEP_ORDER.length);
  assert.equal(routeExtraRankOf("駅の想定:t:3"), routeExtraRankOf("地図の木:1") + 1, "木のすぐ後ろ（同じ番に2つは並ばない）");
  const room = MAX - on.extra![0].length;
  const dr = withRouteMapExtras({ ...lp, extra: [L("前", room)] }, sig, SX, deps);
  assert.deepEqual([dr.extra, dr.evidence], [[L("前", room)], [ROUTE_EXTRA_DROPPED + "駅の想定:b:1", "駅の想定の読み:c:1"]], "丸ごと落とし、根拠は「足した行を落とした:駅の想定:…」");
  const mk3: Record<string, number> = {}; routeEvidenceMarks(dr.evidence, mk3, {});
  assert.deepEqual(mk3, { station_expect_dropped: 3 }, "落とした行の印は station_expect_dropped だけ（見ていない行を見た事にしない）");
  const fit = withRouteMapExtras({ ...lp, extra: [L("前", room - 1)] }, sig, SX, deps);
  assert.deepEqual([fit.extra?.length, fit.evidence], [2, ["駅の想定:b:1", "駅の想定の読み:c:1"]], "ちょうど入る時は今まで通り");
  // 入口: off は出さない・on は ※の行の前・駅は同じ
  const s2 = { stage: "estimate_sent" as const, routeType: null, customerTurnText: "", stationExpect: read(tb) };
  const a = applyRouteBrainTextIfEnabled(s2, {}), b = applyRouteBrainTextIfEnabled(s2, SX);
  assert.ok(!a.text.includes("駅の想定") && b.text.includes("駅の想定（竹内さん本人の記録"), "off は出さない・on は出す");
  assert.ok(b.text.indexOf("駅の想定") < b.text.indexOf("※位置は網"), "※の行の前");
  assert.equal(b.loc?.node, a.loc?.node, "入口でも駅は同じ");
  assert.ok(b.text.includes("内覧の案内→内覧の調整 86%（7番）"), "見積の駅の一手");
}
// 2026-12-28 作業員W1（#2004 ④・MAP_TREE_LINE 既定 off）: 木の節の1行（木は作り物・読みの値を受け取るだけ・この包みは DB を読まない）
//   ① 駅の想定の1行が同じ番に出る時は次の駅を外す ② 申込への一番太い道は出さない ③ 出た番は古い木の1行を出さない ④ 読みの根拠（届いたか・時間切れ）は行が無くても残す
{
  const txt = "初期費用はいくらくらいになりますか";
  const sc = turnSceneOf(txt), ck = classifyCustomerBurst(txt.split("\n"));
  const k1 = "pickup", k2 = mapSceneKeyOf(k1, sc)!, k3 = `${k2}${MAP_TREE_JOIN}${ck}`;
  assert.ok(sc && k2, "作り文の場面が読める");
  const nd = (key: string, depth: 1 | 2 | 3 | 4, parent: string | null, o: Partial<MapTreeNode> = {}): MapTreeNode => ({
    key, origin: "takeuchi", depth, station: "pickup", scene: depth >= 2 ? sc : null, ck: depth >= 3 ? ck : null, act: null, parent,
    n: 20, convs: 8, advanced: 5, reached: 2, finished: 3, ap30: 2, ap30N: 15, next: { proposing: [12, 2, 6], estimate: [5, 1, 3], "end:open": [3, 0, 2] }, nextReply: {}, goalAct: null, readKey: key, ...o,
  });
  const detail = {
    v: MAP_TREE_V, built_at: "2026-12-28T13:00:00.000Z", thinN: 5, thinConvs: 3, mapVersion: null, mapFp: "fx",
    names: { pickup: "物件ピックアップ", proposing: "物件の提案", estimate: "見積", viewing_arrange: "内覧の調整" },
    record: { from: "2026-05-18", to: "2026-12-27", rows: 100, convs: 20 },
    network: { best: [{ from: "pickup", path: ["pickup", "proposing", "applying"], steps: 2, p: 0.3 }] },
    nodes: [
      nd(k1, 1, null, { n: 40, convs: 12 }), nd(k2, 2, k1, { n: 25, convs: 10 }), nd(k3, 3, k2),
      nd(`${k3}${MAP_TREE_JOIN}reply:answer`, 4, k3, { act: "reply:answer", n: 12, convs: 6, nextReply: { thanks: 8, question: 2 }, next: { proposing: [9, 1, 5] } }),
      nd(`${k3}${MAP_TREE_JOIN}aix:estimate_sheet`, 4, k3, { act: "aix:estimate_sheet", n: 6, convs: 4, nextReply: { question: 4, [MAP_TREE_REPLY_OPEN]: 2 }, next: { estimate: [6, 1, 4] } }),
      nd("estimate", 1, null, { station: "estimate", n: 10, convs: 5, next: { viewing_arrange: [6, 2, 4], "end:open": [4, 0, 2] } }),
    ],
  };
  const tree = mapTreeOf(detail, { nowMs: Date.parse("2026-12-28T14:00:00.000Z"), mapFp: "fx" })!;
  assert.ok(tree && tree.nodes.size === 6, "作り物の木が読める");
  const read = (t: MapTreeRead | null, o: Partial<MapTreeReadResult> = {}): MapTreeReadResult => ({ tree: t, ms: 0, ok: !!t, timeout: false, cached: true, ...o });
  const lp = locAt("pickup"), MT = { MAP_TREE_LINE: "on" };
  const sig = { customerTurnText: txt, mapTree: read(tree) };
  // off: 読みの値を渡しても同じ物（1バイトも変わらない）・根拠も付けない
  assert.equal(withRouteMapExtras(lp, sig, {}, deps), lp, "off は同じ物");
  assert.ok(!withRouteMapExtras(lp, sig, { SCENE_TREE_LINE: "on" }, deps).evidence.some((e) => e.startsWith("木の節")), "off は根拠も付けない");
  // on: 1行（今の節＝駅:場面:お客様の通・本人の一手は名前で・道は出さない）と根拠2つ（行・読み）・駅は変えない
  const on = withRouteMapExtras(lp, sig, MT, deps);
  assert.equal(on.node, "pickup", "駅は変えない");
  assert.equal(on.extra?.length, 1);
  const ln = on.extra![0];
  assert.ok(ln.startsWith("地図の木（竹内さん本人の記録 5/18〜12/27・数だけ・どの一手もあなたが会話を読んで決める）: この駅・この場面・このお客様の通の本人 20番/8会話／次の駅: 物件の提案 60%・見積 25%・まだ 15%／"), ln);
  assert.ok(ln.includes(`${actJa("reply:answer")}（12番）→お客様 ${REACTION_JA.thanks} 80%・次 物件の提案 75%`), ln);
  assert.ok(ln.includes(`${actJa("aix:estimate_sheet")}（6番）→お客様 ${REACTION_JA.question} 100%・次 見積 100%`), "窓が開いている番は返事の割合から除く");
  assert.ok(!ln.includes("申込への一番太い道"), "道は出さない（#2003 で駅ごとの実際の申込の割合と並べる）");
  assert.deepEqual(on.evidence, ["木の節:3:t:2", "木の節の読み:c:1"]);
  const mk: Record<string, number> = {}, fm: { il?: string; sxt?: string; mtt?: string } = {};
  routeEvidenceMarks(on.evidence, mk, fm);
  assert.deepEqual([mk.map_tree, mk.map_tree_timeout, fm.mtt], [3, undefined, "c|1"], "印は読んだ段（3＝お客様の通）・digest の mtt");
  // 通の文が無い番: 場面なし・通なしの節が無ければ駅の段へ戻す（訳を書く・一手は並べない）
  const noTxt = withRouteMapExtras(lp, { customerTurnText: "", mapTree: read(tree) }, MT, deps);
  assert.ok(noTxt.extra![0].includes("〔上の段へ戻した・この場面は本人の番が少ない・この駅の本人 40番/12会話〕／次の駅: 物件の提案 30%"), noTxt.extra![0]);
  assert.deepEqual(noTxt.evidence, ["木の節:1:b:0", "木の節の読み:c:1"]);
  // ① 駅の想定の1行が同じ番に出る時は次の駅を外す（次の駅の出どころは #1964 の1つ）
  const tb: StationExpectTable = {
    v: STATION_EXPECT_V, builtAt: "2026-12-27T17:00:00.000Z", mapFp: "fx", mapV: null,
    record: { from: "2026-05-18", to: "2026-12-27", at: "2026-12-27T17:00:00.000Z", turns: 100, convs: 20 },
    level1: "駅×場面", level1From: "試験", thinN: 5, gate1: { level: "駅×場面", hit: 43.9, naive: 40.1, from: "試験", day: "2026-12-27" }, names: { proposing: "提案" }, acts: {},
    rows: { pickup: { n: 40, c: 12, nx: [["proposing", 20]], nxN: 30, ap: [8, 40], vw: [10, 40], dA: 6.5, mA: 4, src: "takeuchi", mv: [] } },
    cells: { "駅×場面": {} },
  };
  const both = withRouteMapExtras(lp, { ...sig, stationExpect: { table: tb, ms: 0, ok: true, timeout: false, cached: true } }, { ...MT, STATION_EXPECT_LINE: "on" }, deps);
  assert.equal(both.extra?.length, 2);
  assert.ok(both.extra![0].startsWith("駅の想定（") && both.extra![1].startsWith("地図の木（") && !both.extra![1].includes("次の駅:"), both.extra!.join(" ‖ "));
  assert.ok(both.extra![1].includes(`${actJa("reply:answer")}（12番）`), "一手は残す");
  assert.ok(both.evidence[0].startsWith("駅の想定:"));
  assert.deepEqual(both.evidence.slice(1), ["木の節:3:t:2", "駅の想定の読み:c:1", "木の節の読み:c:1"]);
  // ③ 出た番は古い木（SCENE_TREE_LINE）を出さない・木に節の無い駅は古い木のまま（読みの根拠は残す）
  const withOld = withRouteMapExtras(lp, sig, { ...MT, SCENE_TREE_LINE: "on" }, deps);
  assert.deepEqual(withOld.extra, on.extra, "古い木の1行は出さない（同じ駅の数を2回並べない）");
  assert.ok(!withOld.evidence.some((e) => e.startsWith("地図の木:")));
  const lh = locAt("hearing");
  const noNode = withRouteMapExtras(lh, sig, { ...MT, SCENE_TREE_LINE: "on" }, deps), treeH = withRouteMapExtras(lh, sig, { SCENE_TREE_LINE: "on" }, deps);
  assert.ok(treeH.extra?.length === 1, "ヒアリングは古い木の行がある（今の表）");
  assert.deepEqual(noNode.extra, treeH.extra, "木に節の無い駅は古い木の行のまま");
  assert.deepEqual(noNode.evidence, [...treeH.evidence, "木の節の読み:c:1"], "読みの根拠は残す");
  // ④ 読めない（時間切れ）: 行は無し・根拠と時間切れの印だけ（地図の文は off と同じ）
  const to = withRouteMapExtras(lp, { customerTurnText: txt, mapTree: read(null, { ms: 1500, timeout: true, cached: false }) }, MT, deps);
  assert.deepEqual([to.extra, to.evidence], [undefined, ["木の節の読み:1500:0:t"]]);
  const mk2: Record<string, number> = {}, fm2: { mtt?: string } = {};
  routeEvidenceMarks(to.evidence, mk2, fm2);
  assert.deepEqual([mk2.map_tree, mk2.map_tree_timeout, fm2.mtt], [undefined, 1, "1500|0"]);
  assert.equal(buildApplyRouteBrainText(to), buildApplyRouteBrainText(lp), "地図の文は off と同じ");
  // 読みの値が無い（null・渡さない）: 同じ物
  assert.equal(withRouteMapExtras(lp, { customerTurnText: txt, mapTree: null }, MT, deps), lp);
  assert.equal(withRouteMapExtras(lp, { customerTurnText: txt }, MT, deps), lp);
  // 上限: 入らない時は木の節の行を丸ごと落とす（正本の並びの外＝駅の想定と同じ一番先に落とす所）・印は map_tree_dropped だけ
  assert.equal(routeExtraRankOf("木の節:3:t:2"), ROUTE_EXTRA_KEEP_ORDER.length);
  const room = APPLY_ROUTE_EXTRA_MAX - ln.length;
  const dr = withRouteMapExtras({ ...lp, extra: ["前".repeat(room)] }, sig, MT, deps);
  assert.deepEqual([dr.extra, dr.evidence], [["前".repeat(room)], [ROUTE_EXTRA_DROPPED + "木の節:3:t:2", "木の節の読み:c:1"]]);
  const mk3: Record<string, number> = {}; routeEvidenceMarks(dr.evidence, mk3, {});
  assert.deepEqual(mk3, { map_tree_dropped: 3 }, "落とした行の印は map_tree_dropped だけ（見ていない行を見た事にしない）");
  // 入口: off は出さない・on は ※の行の前・駅は同じ
  const s2 = { stage: "estimate_sent" as const, routeType: null, customerTurnText: "", mapTree: read(tree) };
  const a = applyRouteBrainTextIfEnabled(s2, {}), b = applyRouteBrainTextIfEnabled(s2, MT);
  assert.ok(!a.text.includes("地図の木（竹内さん本人の記録") && b.text.includes("地図の木（竹内さん本人の記録"), "off は出さない・on は出す");
  assert.ok(b.text.indexOf("地図の木（竹内さん本人の記録") < b.text.indexOf("※位置は網"), "※の行の前");
  assert.equal(b.loc?.node, a.loc?.node, "入口でも駅は同じ");
  assert.ok(b.text.includes("次の駅: 内覧の調整 60%・まだ 40%"), "見積の駅の木の節");
  // 2026-12-28 作業員W1（#2003・MAP_TREE_ROUTES_LINE 既定 off）: 逆算の道の1行（同じ作り物の木・同じ読みの値・この包みは DB を読まない）
  //   ① 木の1行が off でも出す（読みの根拠は1つ）② 両方 on は木の1行の後・読みの根拠は2回足さない ③ 駅の想定が出た番は1手先の割合を外す
  //   ④ 読めない・道の無い駅は行なし（読みの根拠だけ）⑤ 上限で落ちる時は残す順の外（木の節と同じ一番先）・印は map_tree_routes_dropped だけ
  //   12/28 17時台（地図の案1・2）: 見積の道に その次（見積の駅の次に一番多い 内覧の調整）・ピックアップの駅に申込の枝は無い＝k の外の申込は足さない
  const RT = { MAP_TREE_ROUTES_LINE: "on" };
  const RL = "逆算の道（竹内さん本人の番・数だけ・どの道で進めるかはあなたが会話を読んで決める）: "
    + "①物件の提案へ（この通の次 60%・12番/6会話・申込まで 2番 17%）→網に申込への太い道なし／②見積へ（駅の次 13%・5番/3会話・申込まで 1番 20%・その次 内覧の調整 60%）→網に申込への太い道なし"
    + "｜今の駅（物件ピックアップ）の申込まで 2番 5%（40番）";
  assert.ok(!on.extra!.some((x) => x.startsWith("逆算の道")) && !on.evidence.some((e) => e.startsWith("逆算の道:")), "off（木の1行だけ on）は出さない");
  const ro = withRouteMapExtras(lp, sig, RT, deps);
  assert.equal(ro.node, "pickup", "駅は変えない");
  assert.deepEqual(ro.extra, [RL], "木の1つ目（この通の次）＋駅の段で埋める・終わり（まだ）は道にしない・古い木（会話の数が無い）は番で数える");
  assert.deepEqual(ro.evidence, ["逆算の道:2:1:0:0:1", "木の節の読み:c:1"], "読みの根拠は木の1行が off でも付ける");
  const mk4: Record<string, number> = {}, fm4: { mtt?: string } = {};
  routeEvidenceMarks(ro.evidence, mk4, fm4);
  assert.deepEqual([mk4.map_tree_routes, mk4.map_tree, mk4.map_tree_timeout, fm4.mtt], [2, undefined, undefined, "c|1"], "印は出した道の数・木の節の印は付けない");
  const rb = withRouteMapExtras(lp, sig, { ...MT, ...RT }, deps);
  assert.deepEqual(rb.extra, [ln, RL], "木の1行の後に逆算の道（木の1行は道を出さない＝同じ道を2回並べない）");
  assert.deepEqual(rb.evidence, ["木の節:3:t:2", "逆算の道:2:1:0:0:1", "木の節の読み:c:1"], "読みの根拠は2回足さない");
  const rs = withRouteMapExtras(lp, { ...sig, stationExpect: { table: tb, ms: 0, ok: true, timeout: false, cached: true } }, { ...RT, STATION_EXPECT_LINE: "on" }, deps);
  assert.ok(rs.extra![0].startsWith("駅の想定（") && rs.extra![1].startsWith("逆算の道（"), rs.extra!.join(" ‖ "));
  assert.ok(rs.extra![1].includes("①物件の提案へ（12番/6会話・申込まで 2番 17%）") && !/(駅|この場面|この通)の次 /.test(rs.extra![1]), "駅の想定が出た番は1手先の割合を外す（次の駅の割合の出どころは #1964 の1つ）");
  assert.ok(rs.extra![1].includes("②見積へ（5番/3会話・申込まで 1番 20%・その次 内覧の調整 60%）"), "その次（1手先の駅の次）は残す＝駅の想定の次の駅とは別の数");
  const rto = withRouteMapExtras(lp, { customerTurnText: txt, mapTree: read(null, { ms: 1500, timeout: true, cached: false }) }, RT, deps);
  assert.deepEqual([rto.extra, rto.evidence], [undefined, ["木の節の読み:1500:0:t"]], "読めない: 行なし・時間切れの根拠だけ");
  assert.equal(withRouteMapExtras(lp, { customerTurnText: txt, mapTree: null }, RT, deps), lp, "読みの値が無い: 同じ物");
  const rh = withRouteMapExtras(lh, sig, RT, deps);
  assert.deepEqual([rh.extra, rh.evidence], [lh.extra, [...lh.evidence, "木の節の読み:c:1"]], "木に節の無い駅は行なし・読みの根拠だけ");
  assert.equal(routeExtraRankOf("逆算の道:2:1:0:0:1"), ROUTE_EXTRA_KEEP_ORDER.length, "残す順の外（一番先に落とす）");
  const room2 = APPLY_ROUTE_EXTRA_MAX - RL.length;
  const rdr = withRouteMapExtras({ ...lp, extra: ["前".repeat(room2)] }, sig, RT, deps);
  assert.deepEqual([rdr.extra, rdr.evidence], [["前".repeat(room2)], [ROUTE_EXTRA_DROPPED + "逆算の道:2:1:0:0:1", "木の節の読み:c:1"]]);
  const mk5: Record<string, number> = {}; routeEvidenceMarks(rdr.evidence, mk5, {});
  assert.deepEqual(mk5, { map_tree_routes_dropped: 2 }, "落とした行の印は map_tree_routes_dropped だけ（見ていない行を見た事にしない）");
  // 入口: off は出さない・on は ※の行の前・駅は同じ（見積の駅は駅の段だけ＝木の1つ目なし）
  const ra = applyRouteBrainTextIfEnabled(s2, RT);
  assert.ok(!a.text.includes("逆算の道（") && ra.text.includes("逆算の道（"), "off は出さない・on は出す");
  assert.ok(ra.text.indexOf("逆算の道（") < ra.text.indexOf("※位置は網"), "※の行の前");
  assert.equal(ra.loc?.node, a.loc?.node, "入口でも駅は同じ");
  assert.ok(ra.text.includes("①内覧の調整へ（駅の次 60%・6番/4会話・申込まで 2番 33%）→網に申込への太い道なし｜今の駅（見積）の申込まで 2番 20%（10番）"), "見積の駅の逆算の道");
  // 2026-12-29 作業員W1（#2003 手5・MAP_TREE_ROUTES_FIT 既定 off）: 道の当てはめの1行（同じ作り物の木・同じ読みの値・この包みは DB を読まない）
  //   ① 木の1行が off でも出す（読みの根拠は1つ）② 逆算の道と両方 on は道の当てはめだけ（同じ道を2回並べない）③ 木の1行と両方 on は木の1行の後・木の1行の次の駅を外す
  //   ④ 駅の想定が出た番は割合を外す ⑤ 読めない・道の無い駅は行なし ⑥ 上限で落ちる時は残す順の外・印は map_tree_routes_fit_dropped だけ
  //   ⑦ 道の当てはめが落ちて木の1行が残る番は、入るなら木の1行を次の駅つきに戻す（次の駅の割合を失わない）・入らなければ外したまま（木の1行を失わない）
  const FT = { MAP_TREE_ROUTES_FIT: "on" };
  const FL = "道の当てはめ（竹内さん本人の番・数だけ・当てはまるかはあなたが会話と把握を読んで決める）: "
    + "今の節＝この通 20番/8会話／当てはまりそう ①物件の提案へ（60%・申込まで 2番 17%）②見積へ（25%・申込まで 1番 20%・その次 内覧の調整 60%）"
    + "｜今の駅（物件ピックアップ）の申込まで 2番 5%（40番）";
  const FE = "道の当てはめ:2:0:0:3:2:1";
  assert.ok(![...on.extra!, ...ro.extra!].some((x) => x.startsWith("道の当てはめ")), "off（木の1行・逆算の道だけ on）は出さない");
  const fo = withRouteMapExtras(lp, sig, FT, deps);
  assert.equal(fo.node, "pickup", "駅は変えない");
  assert.deepEqual(fo.extra, [FL], "道＝駅の次の駅の全部（まだ は道にしない）・古い木（会話の数が無い）は番で数える");
  assert.deepEqual(fo.evidence, [FE, "木の節の読み:c:1"], "読みの根拠は木の1行が off でも付ける");
  const mk6: Record<string, number> = {}, fm6: { mtt?: string } = {};
  routeEvidenceMarks(fo.evidence, mk6, fm6);
  assert.deepEqual([mk6.map_tree_routes_fit, mk6.map_tree_routes, mk6.map_tree, fm6.mtt], [2, undefined, undefined, "c|1"], "印は並べた道の数・逆算の道と木の節の印は付けない");
  assert.deepEqual(withRouteMapExtras(lp, sig, { ...FT, ...RT }, deps), fo, "逆算の道と両方 on は道の当てはめだけ（同じ道を2回並べない）");
  const lnNoNext = ln.replace("／次の駅: 物件の提案 60%・見積 25%・まだ 15%", "");
  assert.notEqual(lnNoNext, ln, "作り物の木の1行に次の駅がある（この試験の前提）");
  const fb = withRouteMapExtras(lp, sig, { ...MT, ...FT }, deps);
  assert.deepEqual(fb.extra, [lnNoNext, FL], "木の1行の後に道の当てはめ・木の1行は次の駅を外す（同じ節の割合を2回並べない）・一手は残す");
  assert.deepEqual(fb.evidence, ["木の節:3:t:2", FE, "木の節の読み:c:1"], "読みの根拠は2回足さない");
  assert.deepEqual(withRouteMapExtras(lp, sig, { ...MT, ...FT, ...RT }, deps), fb, "3つとも on も同じ");
  const fsx = withRouteMapExtras(lp, { ...sig, stationExpect: { table: tb, ms: 0, ok: true, timeout: false, cached: true } }, { ...FT, STATION_EXPECT_LINE: "on" }, deps);
  assert.ok(fsx.extra![0].startsWith("駅の想定（") && fsx.extra![1].startsWith("道の当てはめ（"), fsx.extra!.join(" ‖ "));
  assert.ok(fsx.extra![1].includes("①物件の提案へ（申込まで 2番 17%）②見積へ（申込まで 1番 20%・その次 内覧の調整 60%）"), "駅の想定が出た番は割合を外す（その次は残す）");
  const fto = withRouteMapExtras(lp, { customerTurnText: txt, mapTree: read(null, { ms: 1500, timeout: true, cached: false }) }, FT, deps);
  assert.deepEqual([fto.extra, fto.evidence], [undefined, ["木の節の読み:1500:0:t"]], "読めない: 行なし・時間切れの根拠だけ");
  assert.equal(withRouteMapExtras(lp, { customerTurnText: txt, mapTree: null }, FT, deps), lp, "読みの値が無い: 同じ物");
  const fh = withRouteMapExtras(lh, sig, FT, deps);
  assert.deepEqual([fh.extra, fh.evidence], [lh.extra, [...lh.evidence, "木の節の読み:c:1"]], "木に節の無い駅は行なし・読みの根拠だけ");
  assert.equal(routeExtraRankOf(FE), ROUTE_EXTRA_KEEP_ORDER.length, "残す順の外（一番先に落とす）");
  const room3 = APPLY_ROUTE_EXTRA_MAX - FL.length;
  const fdr = withRouteMapExtras({ ...lp, extra: ["前".repeat(room3)] }, sig, FT, deps);
  assert.deepEqual([fdr.extra, fdr.evidence], [["前".repeat(room3)], [ROUTE_EXTRA_DROPPED + FE, "木の節の読み:c:1"]]);
  const mk7: Record<string, number> = {}; routeEvidenceMarks(fdr.evidence, mk7, {});
  assert.deepEqual(mk7, { map_tree_routes_fit_dropped: 2 }, "落とした行の印は map_tree_routes_fit_dropped だけ（見ていない行を見た事にしない）");
  // ⑦ 次の駅つきの木の1行は入るが道の当てはめは入らない番: 木の1行を次の駅つきに戻す
  const room4 = APPLY_ROUTE_EXTRA_MAX - 1 - ln.length;
  const fsw = withRouteMapExtras({ ...lp, extra: ["前".repeat(room4)] }, sig, { ...MT, ...FT }, deps);
  assert.deepEqual(fsw.extra, ["前".repeat(room4), ln], "道の当てはめが落ちた番は木の1行に次の駅を戻す");
  assert.deepEqual(fsw.evidence, ["木の節:3:t:2", ROUTE_EXTRA_DROPPED + FE, "木の節の読み:c:1"]);
  // 次の駅つきは入らないが、外した木の1行は入る番: 外したまま
  const room5 = APPLY_ROUTE_EXTRA_MAX - 1 - lnNoNext.length;
  const fkeep = withRouteMapExtras({ ...lp, extra: ["前".repeat(room5)] }, sig, { ...MT, ...FT }, deps);
  assert.deepEqual(fkeep.extra, ["前".repeat(room5), lnNoNext], "次の駅つきが入らなければ外したまま（木の1行を失わない）");
  assert.deepEqual(fkeep.evidence, ["木の節:3:t:2", ROUTE_EXTRA_DROPPED + FE, "木の節の読み:c:1"]);
  // 入口: off は出さない・on は ※の行の前・駅は同じ（見積の駅は駅の段だけ）
  const fa = applyRouteBrainTextIfEnabled(s2, FT);
  assert.ok(!a.text.includes("道の当てはめ（") && fa.text.includes("道の当てはめ（"), "off は出さない・on は出す");
  assert.ok(fa.text.indexOf("道の当てはめ（") < fa.text.indexOf("※位置は網"), "※の行の前");
  assert.equal(fa.loc?.node, a.loc?.node, "入口でも駅は同じ");
  assert.ok(fa.text.includes("①内覧の調整へ（60%・申込まで 2番 33%）｜今の駅（見積）の申込まで 2番 20%（10番）"), "見積の駅の道の当てはめ");
  // 2026-12-30 作業員W1（#2003 L2 の2段目・BRAIN_ROUTE_FIT 既定 off）: 判断する道の段（同じ作り物の木・同じ読みの値・この包みは DB を読まない）
  //   ① off・道の当てはめが off の番・候補の無い番は同じ物 ② on は道の当てはめの1行の後ろに段・根拠は行の根拠の後で読みの根拠の前に1つ
  //   ③ 似た番の頭1（木の頭に無い道・数える番より前に分かった札だけ）は最後に「似た番:」 ④ 1行の上限で段が入らない番は段を落とす（印は _dropped）
  //   ⑤ 地図の文の上限で1行ごと落ちる番は両方 _dropped・木の1行を次の駅つきに戻すのは今まで通り
  const BF = { BRAIN_ROUTE_FIT: "on" };
  const SEG = "／判断する道: ①物件の提案②見積";
  const BE = "判断する道:2:0:0:0";
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目）: 段が残った番は段の根拠の次に段の駅の id の並び（答えの欄の番号を駅に戻す元・印は変えない）。落とした番は足さない
  const VE = "判断する道の駅:proposing,estimate";
  const simV = [{ station: "pickup", next: "viewing_arrange", nextAtMs: Date.parse("2026-12-28T12:00:00.000Z") }];
  const simAt = (iso: string) => ({ rows: simV, atMs: Date.parse(iso) });
  assert.equal(withRouteMapExtras(lp, sig, BF, deps), lp, "道の当てはめが off の番は同じ物（行も根拠も足さない）");
  assert.deepEqual(withRouteMapExtras(lp, sig, { ...MT, ...BF }, deps), on, "木の1行だけ on の番も同じ");
  assert.deepEqual(withRouteMapExtras(lp, { ...sig, routeFitSimilar: simAt("2026-12-28T14:00:00.000Z") }, { ...FT, BRAIN_ROUTE_FIT: "off" }, deps), fo, "off は似た番の行を渡しても道の当てはめだけと同じ");
  const bo = withRouteMapExtras(lp, sig, { ...FT, ...BF }, deps);
  assert.deepEqual([bo.node, bo.extra, bo.evidence], ["pickup", [FL + SEG], [FE, BE, VE, "木の節の読み:c:1"]], "道の当てはめの1行の後ろに段（当てはまりそうが2本＝詳しく書く道は同じ）・段の根拠の次に駅の id");
  const mk8: Record<string, number> = {}, fm8: { rfc?: string } = {}; routeEvidenceMarks(bo.evidence, mk8, fm8);
  assert.deepEqual(mk8, { map_tree_routes_fit: 2, brain_route_fit: 2 }, "印は見せた道の数");
  assert.deepEqual([fm8.rfc, withBrainRouteAsk(bo).ask], ["proposing,estimate", brainRouteAnswerFieldOf(2)], "段の駅の id は flow_marks.rfc に・頼みは2本（木の節の読みの mtt は今のまま）");
  const bb = withRouteMapExtras(lp, sig, { ...MT, ...FT, ...BF }, deps);
  assert.deepEqual([bb.extra, bb.evidence], [[lnNoNext, FL + SEG], ["木の節:3:t:2", FE, BE, VE, "木の節の読み:c:1"]], "木の1行と両方 on も同じ並び");
  const bs = withRouteMapExtras(lp, { ...sig, nowMs: Date.parse("2026-12-28T11:00:00.000Z"), routeFitSimilar: simAt("2026-12-28T14:00:00.000Z") }, { ...FT, ...BF }, deps);
  assert.deepEqual([bs.extra, bs.evidence], [[FL + SEG + "③似た番:内覧の調整"], [FE, "判断する道:3:1:0:0", "判断する道の駅:proposing,estimate,viewing_arrange", "木の節の読み:c:1"]], "似た番の頭1 は最後に（駅の id も段の順）");
  const bLate = withRouteMapExtras(lp, { ...sig, nowMs: Date.parse("2026-12-28T14:00:00.000Z"), routeFitSimilar: simAt("2026-12-28T11:00:00.000Z") }, { ...FT, ...BF }, deps);
  assert.deepEqual(bLate, bo, "数える番（今の番の時刻）より後に分かった札は入れない（木の頭だけ・nowMs は見ない）");
  assert.deepEqual(withRouteMapExtras(lp, { ...sig, routeFitSimilar: { rows: [], atMs: Date.parse("2026-12-28T14:00:00.000Z") } }, { ...FT, ...BF }, deps), bo, "似た番の行が空は木の頭だけ");
  const bsx = withRouteMapExtras(lp, { ...sig, stationExpect: { table: tb, ms: 0, ok: true, timeout: false, cached: true } }, { ...FT, ...BF, STATION_EXPECT_LINE: "on" }, deps);
  assert.deepEqual(bsx.extra, [fsx.extra![0], fsx.extra![1] + SEG], "駅の想定が出た番は割合を外した1行の後ろに段");
  assert.deepEqual(withRouteMapExtras(lh, sig, { ...FT, ...BF }, deps), fh, "木に節の無い駅（候補が無い番）は同じ");
  assert.equal(withRouteMapExtras(lp, { customerTurnText: txt, mapTree: null }, { ...FT, ...BF }, deps), lp, "読みの値が無い: 同じ物");
  // ⑤ 地図の文の上限: 1行ごと落ちる番は両方落とした形・ちょうど入る番は今まで通り・木の1行の戻し
  const bdr = withRouteMapExtras({ ...lp, extra: ["前".repeat(room3)] }, sig, { ...FT, ...BF }, deps);
  assert.deepEqual([bdr.extra, bdr.evidence], [["前".repeat(room3)], [ROUTE_EXTRA_DROPPED + FE, ROUTE_EXTRA_DROPPED + BE, "木の節の読み:c:1"]], "段の分だけ長い1行は落ちる");
  const mk9: Record<string, number> = {}; routeEvidenceMarks(bdr.evidence, mk9, {});
  assert.deepEqual(mk9, { map_tree_routes_fit_dropped: 2, brain_route_fit_dropped: 2 }, "落とした行の印は _dropped だけ");
  const room6 = APPLY_ROUTE_EXTRA_MAX - 1 - (FL + SEG).length;
  const bin = withRouteMapExtras({ ...lp, extra: ["前".repeat(room6)] }, sig, { ...FT, ...BF }, deps);
  assert.deepEqual([bin.extra, bin.evidence], [["前".repeat(room6), FL + SEG], [FE, BE, VE, "木の節の読み:c:1"]], "ちょうど入る時は落とさない");
  const bsw = withRouteMapExtras({ ...lp, extra: ["前".repeat(room4)] }, sig, { ...MT, ...FT, ...BF }, deps);
  assert.deepEqual([bsw.extra, bsw.evidence], [["前".repeat(room4), ln], ["木の節:3:t:2", ROUTE_EXTRA_DROPPED + FE, ROUTE_EXTRA_DROPPED + BE, "木の節の読み:c:1"]], "道の当てはめが落ちた番は木の1行に次の駅を戻す（今まで通り）");
  // ④ 1行の上限（350字）: 名前の長い木では段が入らない＝1行は道の当てはめのまま・段は落とした形
  const treeL = mapTreeOf({ ...detail, names: { ...detail.names, proposing: `物件の提案${"ー".repeat(150)}` } }, { nowMs: Date.parse("2026-12-28T14:00:00.000Z"), mapFp: "fx" })!;
  const sigL = { customerTurnText: txt, mapTree: read(treeL) };
  const fL = withRouteMapExtras(lp, sigL, FT, deps), bL = withRouteMapExtras(lp, sigL, { ...FT, ...BF }, deps);
  assert.ok(fL.extra![0].length > 300 && fL.extra![0].length <= 350, `前提: 道の当てはめの1行が上限の近く（${fL.extra![0].length}字）`);
  assert.deepEqual([bL.extra, bL.evidence], [fL.extra, [fL.evidence[0], ROUTE_EXTRA_DROPPED + BE, "木の節の読み:c:1"]], "段を落とし、1行は同じ");
  const mk10: Record<string, number> = {}; routeEvidenceMarks(bL.evidence, mk10, {});
  assert.deepEqual(mk10, { map_tree_routes_fit: 2, brain_route_fit_dropped: 2 }, "段を落とした番は brain_route_fit を付けない");
  // 2026-12-31 4時台 4段目: 段か1行を落とした番は駅の id を足さない＝答えの欄も頼まない（同じ物を返す）
  assert.ok([bdr, bsw, bL].every((x) => !x.evidence.some((e) => e.includes("判断する道の駅:")) && withBrainRouteAsk(x) === x), "落とした番は駅の id も頼みも無い");
  // 入口: on は道の当てはめの1行の後ろに段（見積の駅は木の頭1本）
  const ba = applyRouteBrainTextIfEnabled(s2, { ...FT, ...BF });
  assert.ok(ba.text.includes("｜今の駅（見積）の申込まで 2番 20%（10番）／判断する道: ①内覧の調整"), "見積の駅の判断する道");
  // 2026-12-31 4時台 4段目: 入口は段を残した番だけ答えの欄の頼み（地図の文の最後の1行・上限で切った後）。頼みを外した形は3段目と1字も同じ
  const ask1 = brainRouteAnswerFieldOf(1);
  assert.deepEqual([ba.loc?.ask, ba.loc?.evidence.includes("判断する道の駅:viewing_arrange")], [ask1, true], "見積の駅は1本の頼み");
  assert.ok(ba.text.endsWith(`\n${ask1}`) && ba.text.split(BRAIN_ROUTE_ASK_HEAD).length === 2, "頼みは地図の文の最後に1回");
  assert.equal(buildApplyRouteBrainText({ ...ba.loc!, ask: undefined }), ba.text.slice(0, -(ask1.length + 1)), "頼みを外すと今の形");
  assert.equal(applyRouteBrainTextIfEnabled(s2, { ...FT, BRAIN_ROUTE_FIT: "off" }).text, fa.text, "入口の off は道の当てはめだけと同じ");
  assert.ok(!fa.text.includes(BRAIN_ROUTE_ASK_HEAD) && fa.loc?.ask === undefined, "off は頼まない");
}
console.log("route-map-extras: ok");
