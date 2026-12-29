// npx tsx app/lib/__tests__/station-expect.test.ts
// 2026-12-28 作業員W1（台帳 #1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の表の読み・1行・根拠の印（作り物の表だけ・お客様の文は入れない）
//   構造を見る: 表の門（版・地図の指紋・段・形・古さ）／次の駅の段の分かれ道（場面のマス・薄い時と場面が読めない時は上の段へ戻した事を書く）／
//   一手ごとの次の駅（本人の太い一手の多い順に3つ＋待つ一手・一手ごとの申込は出さない）／上限 300字で一手を後ろから落とす／根拠と印の往復
//   2026-12-29 #1964（fb3df722 ②）: 素朴な基準の門（朝の当たりが素朴な基準を上回る段の日だけ次の駅の割合・駅の段と測っていない表は出さない）
//   2026-12-29 #1964（統括役 16時台「測るまで出さない」）: 一手ごとの次の駅の門（駅×一手の朝の当たりが素朴な基準を上回る日だけ・今の表は欄が無い＝出さない）
import assert from "node:assert/strict";
import {
  EXPECT_KEY_JOIN, STATION_EXPECT_EVIDENCE, STATION_EXPECT_LINE_MAX, STATION_EXPECT_READ_EVIDENCE, STATION_EXPECT_V,
  expectSceneKeyOf, stationExpectEvidenceOf, stationExpectLineOf, stationExpectLineOn, stationExpectMapFpOf, stationExpectMarkOf,
  stationExpectMovesOpenOf, stationExpectNextOpenOf, stationExpectReadEvidenceOf, stationExpectReadOf, stationExpectTableOf, type ExpectMove, type ExpectMoveGate, type ExpectNextGate, type StationExpectTable,
} from "../station-expect";

const NODES = { pickup: { name: "物件出し" }, proposing: { name: "提案" }, estimate: { name: "見積" }, viewing_arrange: { name: "内覧の調整" } };
const MAIN = ["pickup", "proposing", "estimate", "viewing_arrange"];
const FP = stationExpectMapFpOf(NODES, MAIN);
const mv = (act: string, n: number, nx: Array<[string, number]>, nxN: number, src: ExpectMove["src"] = "takeuchi"): ExpectMove => ({ act, n, nx, nxN, src });
/** 素朴な基準の門が開く朝の数（12/29 の本番の朝の数 shape_record と同じ形: 駅×場面 43.9% 対 駅だけ 40.1%） */
const GATE: ExpectNextGate = { level: "駅×場面", hit: 43.9, naive: 40.1, from: "shape_record.one.split／shape_record.station", day: "2026-12-27" };
/** 一手ごとの次の駅の門が開く作り物の朝の数（2026-12-29 統括役 16時台・朝の数にまだこの段は無い＝本番の表と試験の写しには欄が無い） */
const GATE_MV: ExpectMoveGate = { level: "駅×一手", hit: 50, naive: 40.1, from: "試験（作り物）", day: "2026-12-27" };
const table = (over: Partial<StationExpectTable> = {}): StationExpectTable => ({
  v: STATION_EXPECT_V, builtAt: "2026-12-27T17:00:00.000Z", mapFp: FP, mapV: "m1",
  record: { from: "2026-05-18", to: "2026-12-27", at: "2026-12-27T17:00:00.000Z", turns: 100, convs: 20 },
  level1: "駅×場面", level1From: "試験", gate1: GATE, gateMv: GATE_MV, thinN: 5,
  names: { pickup: "物件出し", proposing: "提案", estimate: "見積", viewing_arrange: "内覧の調整" },
  acts: { "aix:property_send": "物件送付", "reply:promise": "約束の返信", "reply:answer": "答える", "reply:wait": "待つ返信", "aix:estimate_sheet": "見積書", "aix:thin": "薄い一手", "aix:staff": "従業員の一手" },
  rows: {
    pickup: {
      n: 40, c: 12, nx: [["proposing", 20], ["estimate", 6], ["viewing_arrange", 4]], nxN: 30, ap: [8, 40], vw: [10, 40], dA: 6.5, mA: 4, src: "takeuchi",
      mv: [
        mv("aix:thin", 20, [["proposing", 3]], 3), // 本人の番は多いが次の駅の分かる番が薄い＝出さない
        mv("aix:staff", 30, [["proposing", 10]], 10, "staff_polished"), // 本人でない一手＝出さない
        mv("aix:property_send", 15, [["proposing", 10], ["estimate", 2]], 12),
        mv("reply:promise", 12, [["proposing", 6]], 8),
        mv("reply:answer", 9, [["estimate", 5]], 6),
        mv("aix:estimate_sheet", 7, [["estimate", 5]], 5), // 4つ目＝出さない
        mv("reply:wait", 6, [["pickup", 5]], 5), // 待つ一手＝多い順の外でも1つ足す
      ],
    },
    proposing: { n: 4, c: 3, nx: [["estimate", 4]], nxN: 4, ap: [1, 4], vw: [1, 4], dA: null, mA: null, mv: [], src: "takeuchi" }, // 薄い駅
    estimate: { n: 20, c: 6, nx: [["proposing", 3]], nxN: 3, ap: [1, 3], vw: [0, 3], dA: null, mA: null, mv: [], src: "takeuchi" }, // 次も申込も薄い
  },
  cells: { "駅×場面": {
    [`pickup${EXPECT_KEY_JOIN}cost`]: { n: 10, nx: [["estimate", 7], ["proposing", 3]], nxN: 10, src: "takeuchi" },
    [`pickup${EXPECT_KEY_JOIN}viewing`]: { n: 4, nx: [["viewing_arrange", 4]], nxN: 4, src: "takeuchi" },
    [`pickup${EXPECT_KEY_JOIN}question`]: { n: 9, nx: [["proposing", 6], ["estimate", 3]], nxN: 9, src: "staff_polished" },
  } },
  ...over,
});
const NOW = Date.parse("2026-12-28T03:00:00.000Z");

// スイッチ: 既定 off・=on で on
assert.equal(stationExpectLineOn({}), false);
assert.equal(stationExpectLineOn({ STATION_EXPECT_LINE: "on" }), true);

// 地図の指紋: 同じ入力は同じ・駅の名前・本線の並びが変われば変わる
assert.equal(stationExpectMapFpOf({ ...NODES }, [...MAIN]), FP);
assert.notEqual(stationExpectMapFpOf({ ...NODES, pickup: { name: "物件出し2" } }, MAIN), FP, "駅の名前");
assert.notEqual(stationExpectMapFpOf(NODES, [...MAIN].reverse()), FP, "本線の並び");
assert.notEqual(stationExpectMapFpOf({ ...NODES, viewed: { name: "内覧後" } }, MAIN), FP, "駅の数");
assert.match(FP, /^f[0-9a-z]+$/);

// 駅×場面の鍵（木の節の鍵と同じつなぎ）: other・空は null
assert.equal(expectSceneKeyOf("pickup", "cost"), "pickup > cost");
assert.equal(expectSceneKeyOf(" pickup ", " cost "), "pickup > cost");
assert.equal(expectSceneKeyOf("pickup", "other"), null);
assert.equal(expectSceneKeyOf("pickup", ""), null);
assert.equal(expectSceneKeyOf("", "cost"), null);
assert.equal(expectSceneKeyOf(null, null), null);

// 表の門
{
  const ok = table();
  assert.equal(stationExpectTableOf(ok, { mapFp: FP, nowMs: NOW }), ok, "使える表はそのまま");
  assert.equal(stationExpectTableOf({ ...ok, v: "station-expect@0" }, { mapFp: FP, nowMs: NOW }), null, "版が違う");
  assert.equal(stationExpectTableOf(ok, { mapFp: "fzzz", nowMs: NOW }), null, "地図の駅が違う");
  assert.equal(stationExpectTableOf({ ...ok, level1: "駅×細かい状態" as never }, { mapFp: FP, nowMs: NOW }), null, "段が違う");
  assert.equal(stationExpectTableOf({ ...ok, thinN: 0 }, { mapFp: FP, nowMs: NOW }), null, "線が 0");
  assert.equal(stationExpectTableOf({ ...ok, rows: { pickup: { ...ok.rows.pickup, ap: [1] as never } } }, { mapFp: FP, nowMs: NOW }), null, "行の形");
  assert.equal(stationExpectTableOf({ ...ok, rows: { pickup: { ...ok.rows.pickup, src: "x" as never } } }, { mapFp: FP, nowMs: NOW }), null, "元の印");
  assert.equal(stationExpectTableOf({ ...ok, cells: { "駅×場面": { a: { n: 1 } as never } } }, { mapFp: FP, nowMs: NOW }), null, "マスの形");
  assert.equal(stationExpectTableOf(null, { mapFp: FP, nowMs: NOW }), null);
  assert.equal(stationExpectTableOf("x", { mapFp: FP, nowMs: NOW }), null);
  // 古さ: 2日まで・今より先（10分を超える）は読まない・時刻が読めない表は読まない・null は時刻を見ない（試験の写し）
  assert.ok(stationExpectTableOf(ok, { mapFp: FP, nowMs: Date.parse(ok.builtAt) + 2 * 86_400_000 - 1 }));
  assert.equal(stationExpectTableOf(ok, { mapFp: FP, nowMs: Date.parse(ok.builtAt) + 2 * 86_400_000 + 1 }), null, "2日より古い");
  assert.equal(stationExpectTableOf(ok, { mapFp: FP, nowMs: Date.parse(ok.builtAt) - 11 * 60_000 }), null, "今より先");
  assert.ok(stationExpectTableOf(ok, { mapFp: FP, nowMs: Date.parse(ok.builtAt) - 9 * 60_000 }), "時計のずれ 10分の内");
  assert.equal(stationExpectTableOf({ ...ok, builtAt: "x" }, { mapFp: FP, nowMs: NOW }), null, "時刻が読めない");
  assert.ok(stationExpectTableOf({ ...ok, builtAt: "x" }, { mapFp: FP, nowMs: NOW, maxAgeDays: null }), "null は時刻を見ない");
  assert.ok(stationExpectTableOf(ok, { mapFp: FP, nowMs: NOW + 100 * 86_400_000, maxAgeDays: null }));
}

// 1行: 場面のマスが太い番＝そのマス（元は本人）
{
  const t = table();
  const l = stationExpectLineOf(t, { node: "pickup" }, "cost");
  assert.ok(l, "行が出る");
  assert.equal(l!.src, "takeuchi");
  assert.equal(l!.key, "pickup > cost");
  assert.ok(l!.line.startsWith("駅の想定（竹内さん本人の記録 5/18〜12/27・数だけ・どの一手もあなたが会話を読んで決める）: "), l!.line);
  assert.ok(l!.line.includes("次の駅（この駅でこの場面の本人 10番）: 見積 70%・提案 30%"), l!.line);
  // 一手ごと: 本人の太い一手の多い順に3つ＋待つ一手（薄い一手・本人でない一手・4つ目は出さない）
  assert.ok(l!.line.includes("一手ごとの次の駅: 物件送付→提案 83%（12番）・約束の返信→提案 75%（8番）・答える→見積 83%（6番）・待つ返信→物件出し 100%（5番）"), l!.line);
  assert.equal(l!.moves, 4);
  for (const no of ["薄い一手", "従業員の一手", "見積書"]) assert.ok(!l!.line.includes(no), no);
  // 申込の見込みは駅の段だけ・1つだけ（一手ごとの申込は出さない）
  assert.ok(l!.line.includes("申込の見込み（駅の段・この駅の本人 40番/12会話）: 30日の内 20%（申込に進んだ番は中央 6.5日・4手で申込）"), l!.line);
  assert.equal(l!.line.split("申込の見込み").length - 1, 1);
  const seg = l!.line.split("／");
  assert.equal(seg.length, 3, "次の駅／一手ごと／申込の見込み の3つ");
  assert.ok(!seg[1].includes("申込"), "一手ごとの所に申込の数は無い");
  assert.ok(!/勧め|一番良い|おすすめ/.test(l!.line), "一手を勧めない");
  assert.ok(l!.line.length <= STATION_EXPECT_LINE_MAX);
  // 根拠と印
  const ev = stationExpectEvidenceOf(l!);
  assert.equal(ev, `${STATION_EXPECT_EVIDENCE}t:4`);
  assert.equal(stationExpectMarkOf(ev), 1);
}
// 場面のマスが薄い番・場面が読めない番＝上の段（駅）へ戻した事を書く
{
  const t = table();
  const thin = stationExpectLineOf(t, { node: "pickup" }, "viewing")!;
  assert.equal(thin.src, "backoff");
  assert.equal(thin.key, "pickup");
  assert.ok(thin.line.includes("次の駅〔上の段へ戻した・この場面は本人の番が少ない・この駅の本人 30番〕: 提案 67%・見積 20%・内覧の調整 13%"), thin.line);
  assert.equal(stationExpectMarkOf(stationExpectEvidenceOf(thin)), 3);
  const none = stationExpectLineOf(t, { node: "pickup" }, null)!;
  assert.ok(none.line.includes("次の駅〔上の段へ戻した・場面が読めない番・この駅の本人 30番〕"), none.line);
  const other = stationExpectLineOf(t, { node: "pickup" }, "other")!;
  assert.ok(other.line.includes("場面が読めない番"), "other は場面なし");
  const noCell = stationExpectLineOf(t, { node: "pickup" }, "apply")!;
  assert.ok(noCell.line.includes("この場面は本人の番が少ない"), "マスが無い場面");
}
// 磨いた従業員のマス（#2002 が埋める）: 元の印 2・文にそう書く
{
  const l = stationExpectLineOf(table(), { node: "pickup" }, "question")!;
  assert.equal(l.src, "staff_polished");
  assert.ok(l.line.includes("次の駅（磨いた従業員の流れ・この場面 9番）: 提案 67%・見積 33%"), l.line);
  assert.equal(stationExpectEvidenceOf(l), `${STATION_EXPECT_EVIDENCE}s:4`);
  assert.equal(stationExpectMarkOf(stationExpectEvidenceOf(l)), 2);
}
// 1手先の段が駅（W2 の朝の数が駅だけを選んだ日）: 場面を見ない。2026-12-29 #1964 から駅の段は素朴な基準そのもの（差 0）＝門が開かない＝
//   次の駅の割合を出さない（一手ごとの次の駅と申込の見込みは出す）
{
  const t = table({ level1: "駅", gate1: { level: "駅", hit: 40.1, naive: 40.1, from: "shape_record.station", day: "2026-12-27" } });
  assert.equal(stationExpectNextOpenOf(t), false, "駅の段は開かない");
  const l = stationExpectLineOf(t, { node: "pickup" }, "cost")!;
  assert.equal(l.src, "takeuchi");
  assert.equal(l.key, "pickup");
  assert.ok(!l.line.includes("次の駅（") && !l.line.includes("次の駅〔"), l.line);
  assert.ok(l.line.includes("一手ごとの次の駅: 物件送付→提案 83%（12番）") && l.line.includes("申込の見込み（駅の段・この駅の本人 40番/12会話）"), l.line);
  assert.ok(!l.line.includes("場面"), l.line);
  // 駅の当たりが素朴を上回る作り物でも、駅の段は開かない（素朴な基準＝駅だけで一番多い次の駅そのもの）
  assert.equal(stationExpectNextOpenOf({ level1: "駅", gate1: { level: "駅", hit: 50, naive: 40, from: "x", day: "2026-12-27" } }), false);
}
// 2026-12-29 #1964（竹内さんの決め fb3df722 ②「素朴な基準を上回らない指標は使わない」）: 素朴な基準の門
{
  const open = table();
  assert.equal(stationExpectNextOpenOf(open), true, "駅×場面 43.9 対 素朴 40.1＝開く");
  const lo = stationExpectLineOf(open, { node: "pickup" }, "cost")!;
  const segOpen = lo.line.split("／");
  // 閉じる: 朝の数が無い（測っていない）・同じ（上回らない）・下回る・朝の数の段が表の段と違う
  const closed: Array<[string, StationExpectTable]> = [
    ["朝の数が無い", table({ gate1: undefined })],
    ["同じ", table({ gate1: { ...GATE, hit: 40.1 } })],
    ["下回る", table({ gate1: { ...GATE, hit: 39.9 } })],
    ["段が違う", table({ gate1: { ...GATE, level: "駅" } })],
  ];
  for (const [why, t] of closed) {
    assert.equal(stationExpectNextOpenOf(t), false, why);
    const l = stationExpectLineOf(t, { node: "pickup" }, "cost")!;
    assert.ok(l, `${why}: 一手ごとと申込の見込みがあるので行は出る`);
    assert.ok(!l.line.includes("次の駅（") && !l.line.includes("次の駅〔"), `${why}: ${l.line}`);
    const seg = l.line.split("／");
    assert.equal(seg.length, 2, `${why}: 一手ごと／申込の見込み の2つ`);
    assert.equal(seg[0].replace(/^駅の想定（[^）]*）: /, ""), segOpen[1], `${why}: 一手ごとの字は開いた日と同じ`);
    assert.equal(seg[1], segOpen[2], `${why}: 申込の見込みの字は開いた日と同じ`);
    assert.equal(l.src, "takeuchi", `${why}: 元の印は本人のまま`);
    assert.equal(l.key, "pickup", `${why}: マスを引かない`);
    assert.equal(l.moves, lo.moves);
    // 上の段へ戻す番（薄いマス・場面が読めない番）も、戻した駅の割合を出さない
    for (const sc of ["viewing", null, "question"]) {
      const b = stationExpectLineOf(t, { node: "pickup" }, sc)!;
      assert.ok(!b.line.includes("次の駅") || b.line.includes("一手ごとの次の駅") && !b.line.includes("次の駅（") && !b.line.includes("次の駅〔"), `${why}/${sc}: ${b.line}`);
      assert.equal(b.src, "takeuchi", `${why}/${sc}: 戻した印・磨いた従業員の印は付けない`);
    }
  }
  // 次の駅しか無い駅（一手も申込の見込みも薄い）: 開いた日は次の駅だけの行・閉じた日は行を出さない
  const onlyNext = { rows: { pickup: { ...open.rows.pickup, mv: [], ap: [1, 4] as const } } };
  assert.ok(stationExpectLineOf(table(onlyNext), { node: "pickup" }, "cost")!.line.includes("次の駅（この駅でこの場面の本人 10番）"));
  assert.equal(stationExpectLineOf(table({ ...onlyNext, gate1: undefined }), { node: "pickup" }, "cost"), null, "閉じた日に残る物が無い＝行を出さない");
  // 表の門: gate1 は無くても読む（古い表＝測っていない）・形が違えば読まない
  assert.ok(stationExpectTableOf(table({ gate1: undefined }), { mapFp: FP, nowMs: NOW }));
  assert.equal(stationExpectTableOf(open, { mapFp: FP, nowMs: NOW })?.gate1, GATE);
  for (const bad of [null, "x", { ...GATE, level: "駅×細かい状態" }, { ...GATE, hit: "43.9" }, { ...GATE, naive: NaN }, { ...GATE, day: 20261227 }, { level: "駅×場面", hit: 1, naive: 0 }])
    assert.equal(stationExpectTableOf({ ...open, gate1: bad as never }, { mapFp: FP, nowMs: NOW }), null, JSON.stringify(bad));
}
// 2026-12-29 #1964（統括役 16時台の決め「測るまで出さないでください（fb3df722 ②）」）: 一手ごとの次の駅の門（駅×一手の朝の当たり gateMv）
//   作り物の表は門が開く朝の数を持つ（上の一手ごとの試験は開いた日の形）。今の本番の表と試験の写しは欄が無い＝閉じる
{
  const open = table();
  assert.equal(stationExpectMovesOpenOf(open), true, "作り物の朝の数 50 対 素朴 40.1＝開く");
  assert.equal(stationExpectMovesOpenOf({ gateMv: { ...GATE_MV, level: "駅×場面" as never } }), false, "段の名が違う");
  const closed: Array<[string, StationExpectTable]> = [
    ["朝の数が無い（今の本番の表）", table({ gateMv: undefined })],
    ["同じ", table({ gateMv: { ...GATE_MV, hit: 40.1 } })],
    ["下回る", table({ gateMv: { ...GATE_MV, hit: 39.9 } })],
  ];
  for (const [why, t] of closed) {
    assert.equal(stationExpectMovesOpenOf(t), false, why);
    assert.equal(stationExpectNextOpenOf(t), true, `${why}: 次の駅の門とは別`);
    for (const sc of ["cost", "viewing", null, "question"]) {
      const lOpen = stationExpectLineOf(open, { node: "pickup" }, sc)!;
      const l = stationExpectLineOf(t, { node: "pickup" }, sc)!;
      assert.ok(l, `${why}/${sc}: 次の駅と申込の見込みがあるので行は出る`);
      assert.ok(lOpen.line.includes("一手ごとの次の駅"), `${why}/${sc}: 開いた日は一手ごとがある`);
      assert.ok(!l.line.includes("一手ごと"), `${why}/${sc}: ${l.line}`);
      for (const a of Object.values(t.acts)) assert.ok(!l.line.includes(a), `${why}/${sc}: 一手の名前を出さない（${a}）`);
      assert.deepEqual(l.line.split("／"), lOpen.line.split("／").filter((s) => !s.startsWith("一手ごとの次の駅")), `${why}/${sc}: 次の駅と申込の見込みの字は開いた日と同じ`);
      assert.equal(l.moves, 0, `${why}/${sc}: 根拠の一手の数は 0`);
      assert.equal(stationExpectEvidenceOf(l), stationExpectEvidenceOf({ src: lOpen.src, moves: 0 }), `${why}/${sc}: 根拠の元の印は開いた日と同じ`);
      assert.equal(l.key, lOpen.key, `${why}/${sc}: マスは同じ`);
    }
  }
  // 次の駅の門も閉じた日: 申込の見込みだけの行・申込の見込みも薄ければ行を出さない
  const lb = stationExpectLineOf(table({ gate1: undefined, gateMv: undefined }), { node: "pickup" }, "cost")!;
  assert.ok(lb.line.startsWith("駅の想定（") && lb.line.includes("申込の見込み（駅の段・この駅の本人 40番/12会話）"), lb.line);
  assert.equal(lb.line.split("／").length, 1, lb.line);
  assert.ok(!lb.line.includes("次の駅"), lb.line);
  assert.equal(stationExpectLineOf(table({ gate1: undefined, gateMv: undefined, rows: { pickup: { ...open.rows.pickup, ap: [1, 4] } } }), { node: "pickup" }, "cost"), null, "残る物が無い＝行を出さない");
  // 一手ごとしか無い駅（次の駅も申込の見込みも薄い）: 開いた日は一手ごとだけの行・閉じた日は行を出さない
  const onlyMv: Partial<StationExpectTable> = { rows: { pickup: { ...open.rows.pickup, nx: [], nxN: 0, ap: [1, 4] } }, cells: {} };
  assert.ok(stationExpectLineOf(table(onlyMv), { node: "pickup" }, "cost")!.line.includes("一手ごとの次の駅: 物件送付→提案 83%（12番）"));
  assert.equal(stationExpectLineOf(table({ ...onlyMv, gateMv: undefined }), { node: "pickup" }, "cost"), null, "閉じた日に残る物が無い＝行を出さない");
  // 表の門: gateMv は無くても読む（測っていない＝閉じる）・形や段の名が違えば読まない
  assert.ok(stationExpectTableOf(table({ gateMv: undefined }), { mapFp: FP, nowMs: NOW }));
  assert.equal(stationExpectTableOf(open, { mapFp: FP, nowMs: NOW })?.gateMv, GATE_MV);
  for (const bad of [null, "x", { ...GATE_MV, level: "駅×場面" }, { ...GATE_MV, hit: "50" }, { ...GATE_MV, naive: NaN }, { ...GATE_MV, day: 20261227 }, { level: "駅×一手", hit: 1, naive: 0 }])
    assert.equal(stationExpectTableOf({ ...open, gateMv: bad as never }, { mapFp: FP, nowMs: NOW }), null, JSON.stringify(bad));
}
// 行を出さない: 申込から先・表に無い駅・薄い駅・次も一手も申込も薄い駅・本人でない行・位置が無い
{
  const t = table();
  assert.equal(stationExpectLineOf(t, { node: "applying" }, "cost"), null);
  assert.equal(stationExpectLineOf(t, { node: "won" }, "cost"), null);
  assert.equal(stationExpectLineOf(t, { node: "viewed" }, "cost"), null);
  assert.equal(stationExpectLineOf(t, { node: "proposing" }, "cost"), null, "駅の番が thinN より少ない");
  assert.equal(stationExpectLineOf(t, { node: "estimate" }, "cost"), null, "次の駅も一手も申込も薄い");
  assert.equal(stationExpectLineOf(table({ rows: { pickup: { ...t.rows.pickup, src: "backoff" } } }), { node: "pickup" }, "cost"), null);
  assert.equal(stationExpectLineOf(t, { node: null }, "cost"), null);
}
// 申込の見込みが薄い駅: 見込みを出さない（次の駅と一手はそのまま）
{
  const t = table();
  const l = stationExpectLineOf(table({ rows: { pickup: { ...t.rows.pickup, ap: [1, 4] } } }), { node: "pickup" }, "cost")!;
  assert.ok(!l.line.includes("申込の見込み") && l.line.includes("一手ごとの次の駅"), l.line);
  const noAfter = stationExpectLineOf(table({ rows: { pickup: { ...t.rows.pickup, dA: null, mA: null } } }), { node: "pickup" }, "cost")!;
  assert.ok(noAfter.line.endsWith("30日の内 20%"), noAfter.line);
}
// 上限 300字: 一手を後ろから落とす（待つ一手から）・次の駅と申込の見込みは残す
{
  const long = "とても長い一手の名前".repeat(4);
  const t = table();
  const acts = Object.fromEntries(Object.keys(t.acts).map((k) => [k, `${long}${k}`]));
  const l = stationExpectLineOf(table({ acts }), { node: "pickup" }, "cost")!;
  assert.ok(l.line.length <= STATION_EXPECT_LINE_MAX, String(l.line.length));
  assert.ok(l.moves < 4 && l.moves >= 0, String(l.moves));
  assert.ok(l.line.includes("次の駅（この駅でこの場面の本人 10番）") && l.line.includes("申込の見込み"), l.line);
  assert.ok(!l.line.includes("reply:wait"), "待つ一手（後ろ）から落とす");
  assert.equal(stationExpectEvidenceOf(l), `${STATION_EXPECT_EVIDENCE}t:${l.moves}`);
}
// 読みの根拠と digest の欄 sxt の往復
{
  assert.equal(stationExpectReadEvidenceOf({ ms: 123.4, ok: true, timeout: false, cached: false }), `${STATION_EXPECT_READ_EVIDENCE}123:1`);
  assert.equal(stationExpectReadEvidenceOf({ ms: 1500, ok: false, timeout: true, cached: false }), `${STATION_EXPECT_READ_EVIDENCE}1500:0:t`);
  assert.equal(stationExpectReadEvidenceOf({ ms: 0, ok: true, timeout: false, cached: true }), `${STATION_EXPECT_READ_EVIDENCE}c:1`);
  assert.equal(stationExpectReadEvidenceOf({ ms: null, ok: false, timeout: false, cached: false }), `${STATION_EXPECT_READ_EVIDENCE}0:0`);
  assert.deepEqual(stationExpectReadOf(`${STATION_EXPECT_READ_EVIDENCE}123:1`), { sxt: "123|1", timeout: false });
  assert.deepEqual(stationExpectReadOf(`${STATION_EXPECT_READ_EVIDENCE}1500:0:t`), { sxt: "1500|0", timeout: true });
  assert.deepEqual(stationExpectReadOf(`${STATION_EXPECT_READ_EVIDENCE}c:1`), { sxt: "c|1", timeout: false });
  assert.equal(stationExpectReadOf(`${STATION_EXPECT_READ_EVIDENCE}x:1`), null);
  assert.equal(stationExpectReadOf(`${STATION_EXPECT_READ_EVIDENCE}12:2`), null);
  assert.equal(stationExpectMarkOf(`${STATION_EXPECT_EVIDENCE}?:1`), 1, "読めない元は 1");
}

// #2004 ⑧（2026-12-28 作業員W1）: 表の鍵が #1966 の正本「駅:場面」で書かれていても同じマスを読む（両方の書き方を通す・鍵の正本は map-tree-key）
{
  const base = table();
  const cells = base.cells["駅×場面"] ?? {};
  const canon = Object.fromEntries(Object.entries(cells).map(([k, v]) => [k.replace(EXPECT_KEY_JOIN, ":"), v]));
  assert.deepEqual(Object.keys(canon).sort(), ["pickup:cost", "pickup:question", "pickup:viewing"]);
  const t = table({ cells: { "駅×場面": canon } });
  const a = stationExpectLineOf(base, { node: "pickup" }, "cost"), b = stationExpectLineOf(t, { node: "pickup" }, "cost");
  assert.ok(a && b, "どちらの書き方でも行が出る");
  assert.equal(b!.line, a!.line, "同じマス＝同じ1行");
  assert.equal(b!.src, a!.src);
  assert.equal(a!.key, "pickup > cost");
  assert.equal(b!.key, "pickup:cost", "鍵は表にあった字");
  // 磨いた従業員のマスも、どちらの書き方でも同じ
  assert.equal(stationExpectLineOf(t, { node: "pickup" }, "question")!.src, "staff_polished");
  // 薄いマス・場面が読めない番は、どちらの書き方でも上の段へ戻す
  for (const tb of [base, t]) {
    assert.equal(stationExpectLineOf(tb, { node: "pickup" }, "viewing")!.src, "backoff");
    assert.equal(stationExpectLineOf(tb, { node: "pickup" }, "other")!.src, "backoff");
    assert.equal(stationExpectLineOf(tb, { node: "pickup" }, " ")!.src, "backoff");
  }
  // 両方の書き方が並んだ表は正本（駅:場面）を先に読む
  const both = table({ cells: { "駅×場面": { ...cells, "pickup:cost": { n: 12, nx: [["proposing", 12]], nxN: 12, src: "takeuchi" } } } });
  const c = stationExpectLineOf(both, { node: "pickup" }, "cost");
  assert.equal(c!.key, "pickup:cost");
  assert.ok(c!.line.includes("次の駅（この駅でこの場面の本人 12番）: 提案 100%"), c!.line);
  // 表の門（stationExpectTableOf）はどちらの書き方の表も通す
  assert.ok(stationExpectTableOf(t, { mapFp: FP, nowMs: NOW }));
}
console.log("station-expect: ok");
