// scripts/lib/__tests__/reach-ledger-close.test.ts — 「印が無い」「印が DB に残らない」の持ち主ごとの行を、今朝の組に持ち主が無ければ閉じる（台帳 #2162・4つ目の作り手「連携」・2026-12-31 統括役）
// 実行: npx tsx scripts/lib/__tests__/reach-ledger-close.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reachLedgerClose, reachCloseOn, noMarkTitleOf, noDbTitleOf, type ReachOpenRow } from "../brain-reach";
import { AUTO_GAP_CLOSE_RE } from "../pattern-book"; // done の文が4点の門の「点検が自分で閉じた印」に当たる
import { DROP_REASON_RE } from "../stall-detectors";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`  NG ${name}`); throw e; } };

// 12/31 12時台に今の台帳と段の表で作った組（brain-reach の組み方と同じ・持ち主と直しの一部）
const NOW_GROUPS = {
  noMark: new Map<string, string[]>([
    ["作業員A", ["#9 BRAIN_CONCERN_SUBTOPIC", "#33 TWO_MESSAGE_SEAT_FOLLOWS_FINAL"]],
    ["統括役", ["#258 BRAIN_MATERIAL_CLASH", "#1385 REPLY_NO_UNASKED_PROMISE", "AIX_PROPERTY_X（AIX の書き手）"]],
    ["作業員W2", ["#1383 LINE_WATCH_EVAL_V2", "#1445 STATION_MAP_SERVE_STATIONS_ONLY"]],
    ["作業員W1", ["#1765 NEAR_OPINION_WAIT,NEAR_OPINION_TOP2"]],
  ]),
  noDb: new Map<string, string[]>([
    ["作業員R2", ["MGMT_FACT_CHECK_DIRECT（ブレインの道の出口）・欄はあるが出所を分けられない"]],
    ["W2", ["CHECK_SOURCE_AXIS（ブレインの道の出口）・今は Vercel のログ"]],
  ]),
};
const ADD = " → 直しごとに brain-core の material_marks（digest.mtk）に印・SWITCH_TARGET_MARK に載せる（記録だけ・試験なしで翌晩の束）";
const R = (id: number, title: string, next: string, stage = "todo"): ReachOpenRow => ({ id, title, stage, next_step: next });
// 12/31 の開いた行（題・next_step の頭は台帳のまま・一部）
const OPEN: ReachOpenRow[] = [
  R(998, `${noMarkTitleOf("作業員A")}（ブレイン 12件・AIX・出口 6件）`, `12/26 【ブレイン】#9 BRAIN_CONCERN_SUBTOPIC・#33 TWO_MESSAGE_SEAT_FOLLOWS_FINAL${ADD}`),
  R(1000, `${noMarkTitleOf("統括役")}（ブレイン 3件・AIX・出口 0件）`, "12/26 【ブレイン】#258 BRAIN_MATERIAL_CLASH"),
  R(1422, `${noMarkTitleOf("作業員W2")}（ブレイン 3件・AIX・出口 0件）`, "12/27 【ブレイン】#1383 LINE_WATCH_EVAL_V2"),
  R(1425, `${noMarkTitleOf("作業員R2")}（ブレイン 1件・AIX・出口 0件）`, `【ブレイン】#1399 BROUGHT_ESTIMATE_KEEP_PROMISE${ADD}`),
  R(1505, `${noMarkTitleOf("作業員W4")}（ブレイン 1件・AIX・出口 0件）`, `【ブレイン】#1385 REPLY_NO_UNASKED_PROMISE${ADD}`),
  R(1710, `${noMarkTitleOf("W2")}（ブレイン 1件・AIX・出口 0件）`, `【ブレイン】#1445 STATION_MAP_SERVE_STATIONS_ONLY${ADD}`),
  R(1803, `${noDbTitleOf("作業員R2")}（AIX・出口 1件の印がログだけ・または出所を分けられない）`, "MGMT_FACT_CHECK_DIRECT（ブレインの道の出口）・欄はあるが出所を分けられない"),
  R(1804, `${noDbTitleOf("W2")}（AIX・出口 1件の印がログだけ・または出所を分けられない）`, "CHECK_SOURCE_AXIS（ブレインの道の出口）"),
  R(1806, "連携: 重点の型「連携が切れている」の数を線の下へ（link_broken）", "x"),
  R(1019, "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT（本番に入って7日で印 substate_also_at が0回・296番・#619）", "y"),
];

{
  const cs = reachLedgerClose(OPEN, NOW_GROUPS);
  const by = new Map(cs.map((c) => [c.id, c]));
  t("12/31 の実物: 印の要らない名簿に入った #1425 は done・持ち主が変わった #1505・#1710 は dropped", () => {
    assert.equal(cs.filter((c) => c.stage === "done").map((c) => c.id).join(","), "1425");
    assert.equal(cs.filter((c) => c.stage === "dropped").map((c) => c.id).join(","), "1505,1710");
  });
  t("今朝の組に持ち主がある行・種類の違う行（印が DB に残らない 作業員R2・W2）・ほかの題は残す", () => {
    for (const id of [998, 1000, 1422, 1803, 1804, 1806, 1019]) assert.ok(!by.has(id), String(id));
  });
  t("理由の字: dropped は今朝入っている行と直しの名・done は持ち主の分が 0", () => {
    assert.match(by.get(1505)!.why, /「作業員W4」の印が無い直しは 0・書いた直しは今朝「印が無い 統括役」の行に入っている（REPLY_NO_UNASKED_PROMISE・持ち主が変わった）/);
    assert.match(by.get(1710)!.why, /「印が無い 作業員W2」の行に入っている（STATION_MAP_SERVE_STATIONS_ONLY/);
    assert.match(by.get(1425)!.why, /「作業員R2」の印が無い直しは 0（/);
  });
  t("4点の門: done の文は「点検で緑に戻った（」・dropped は理由の字（4点の門に数わらない）", () => {
    assert.ok(AUTO_GAP_CLOSE_RE.test(`点検で緑に戻った（01/01 06:45・朝の自己改善・#2162）: ${by.get(1425)!.why}`));
    const dr = `[01/01 06:45 朝の自己改善] 閉じた理由: ${by.get(1505)!.why}（#2162・作った点検が自分で閉じる）`;
    assert.ok(DROP_REASON_RE.test(dr) && !AUTO_GAP_CLOSE_RE.test(dr));
  });
}
t("書いた直しは next_step の頭（「／前:」より前）だけで見る（前の中身に今の組の名があっても done）", () => {
  const cs = reachLedgerClose([R(901, `${noMarkTitleOf("作業員Z")}（ブレイン 1件）`, `12/28 【ブレイン】#1399 BROUGHT_ESTIMATE_KEEP_PROMISE${ADD}／前: 12/20 【ブレイン】#1385 REPLY_NO_UNASKED_PROMISE`)], NOW_GROUPS);
  assert.equal(cs.map((c) => `${c.id}:${c.stage}`).join(","), "901:done");
});
t("名は区切りで当てる（REPLY_NO_UNASKED_PROMISE_V2 は REPLY_NO_UNASKED_PROMISE に当てない）・カンマでつないだ名は1つずつ", () => {
  const cs = reachLedgerClose([R(902, `${noMarkTitleOf("作業員Y")}（ブレイン 1件）`, `【ブレイン】#2000 REPLY_NO_UNASKED_PROMISE_V2${ADD}`), R(903, `${noMarkTitleOf("作業員X")}（ブレイン 1件）`, `【ブレイン】#1793 NEAR_OPINION_TOP2${ADD}`)], NOW_GROUPS);
  assert.equal(cs.map((c) => `${c.id}:${c.stage}`).join(","), "902:done,903:dropped");
  assert.match(cs[1].why, /「印が無い 作業員W1」の行に入っている（NEAR_OPINION_TOP2/);
});
t("todo でない行（人が持っている）は触らない・題の頭が違う行（届いていない）は見ない", () => {
  assert.equal(reachLedgerClose([R(904, `${noMarkTitleOf("作業員R2")}（ブレイン 1件）`, "x", "on"), R(905, "連携: 届いていない X_SWITCH", "y")], NOW_GROUPS).length, 0);
});
t("スイッチ（既定 on・=off で止まる）", () => {
  assert.equal(reachCloseOn({}), true);
  assert.equal(reachCloseOn({ REACH_LEDGER_CLOSE: "off" }), false);
  assert.equal(reachCloseOn({ REACH_LEDGER_CLOSE: " OFF " }), false);
});
// 配線（行の頭が // の注記は見ない）: 組を作った後・書ける時間で段の表が読めた朝だけ・todo の行だけ書き換える・書けた行だけ数える・前の next_step は下に残す
{
  const src = readFileSync(join(__dirname, "..", "brain-reach.ts"), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const ai = src.lastIndexOf("await addRow(noDbTitleOf(ow)"), gi = src.indexOf("if (canWrite && !roErr && reachCloseOn())"), ci = src.indexOf("reachLedgerClose(openRows.filter((r) => r.id > 0), { noMark: noMarkNow, noDb: noDbNow })"), ti = src.indexOf("const tail = () => {");
  const blk = gi > 0 && ti > gi ? src.slice(gi, ti) : "";
  t("配線: 持ち主ごとの組を足した後・tail の前・書ける時間と段の表が読めた朝とスイッチの門の中", () => { assert.ok(ai > 0 && gi > ai && ci > gi && ti > ci); });
  t("配線: 段の表の読みの失敗を受け取る（roErr）", () => { assert.ok(src.includes("{ data: ro, error: roErr }] = await Promise.all([")); });
  t("配線: todo の行だけ書き換える・書けた行だけ数える・前の next_step は消さずに下へ・done と dropped の文", () => {
    assert.ok(blk.includes('.eq("id", c.id).eq("stage", "todo").select("id")') && blk.includes("if (!ce && (up ?? []).length) closedR++;") && blk.includes("\\n${prev}"));
    assert.ok(blk.includes("点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}") && blk.includes("閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）"));
  });
}

console.log(`reach-ledger-close ok ${n}`);
