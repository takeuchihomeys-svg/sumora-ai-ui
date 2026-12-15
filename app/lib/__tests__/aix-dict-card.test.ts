// app/lib/__tests__/aix-dict-card.test.ts — #688 AIX の辞書の札（AIX_DICT_CARD・既定 off）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aixDictCard, aixDictCardLine, aixDictCardLineOr, aixDictCoverage, aixDictCardOn, brainSelectableTypes, currentBoundaries,
  neighborsInText, AIX_DICT_OWNER_QUESTIONS, openOwnerQuestions, KB_BOUNDARIES, OPEN_BOUNDARY_IDS, BOUNDARY_V2_REPLACES, AIX_NAME_IN_TEXT,
} from "../aix-dict-card";
import { AIX_BOUNDARIES } from "../aix-boundary";
import { AIX_CATALOG } from "../aix-catalog";
import { AIX_DICTIONARY } from "../aix-dictionary";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const ON = { AIX_DICT_CARD: "on" };

t("既定 off＝空・今の辞書の1行に戻る", () => {
  assert.equal(aixDictCardOn({}), false);
  assert.equal(aixDictCardLine(["estimate_sheet"], {}), "");
  assert.equal(aixDictCardLineOr(["estimate_sheet"], () => "今の1行", {}), "今の1行");
});
t("スイッチは段の表に既定 off で載っている", () => {
  assert.match(readFileSync("app/lib/switch-stage.ts", "utf8"), /\{ name: "AIX_DICT_CARD", defaultStage: \{ kind: "off" \} \}/);
});
t("brain-core に行を足していない（読み手は案だけ）", () => {
  assert.doesNotMatch(readFileSync("app/lib/brain-core.ts", "utf8"), /aix-dict-card|aixDictCard/);
});
t("ブレインが選べる種類は全部札が作れる", () => {
  for (const k of brainSelectableTypes()) assert.ok(aixDictCard(k), k);
  assert.equal(aixDictCard("no_such"), null);
});
t("ボタン名の読みは全部カタログのボタン名の中の字", () => {
  for (const [k, names] of Object.entries(AIX_NAME_IN_TEXT)) {
    const btns = AIX_CATALOG.filter((c) => c.aixType === k).map((c) => c.button + (c.picker?.label ?? ""));
    assert.ok(btns.length, k);
    for (const n of names) assert.ok(btns.some((b) => b.includes(n)), `${k}: ${n}`);
  }
});
t("隣は文字に出てくるボタン名だけ（自分は除く・返信も拾う）", () => {
  assert.deepEqual(neighborsInText("1件に絞って推す時は物件オススメ。まだ無い時は約束の返信", "property_send").sort(), ["property_recommendation", "返信"].sort());
  assert.deepEqual(neighborsInText("物件ピックアップ", "property_send"), []);
});
t("V2 の off/on で旧行と新行が入れ替わる（両方は出ない）", () => {
  const off = currentBoundaries(false).map((b) => b.id), on = currentBoundaries(true).map((b) => b.id);
  for (const [nu, old] of Object.entries(BOUNDARY_V2_REPLACES)) {
    assert.ok(off.includes(old) && !off.includes(nu), old);
    assert.ok(on.includes(nu) && !on.includes(old), nu);
  }
  assert.equal(off.length, on.length);
  for (const id of Object.keys(BOUNDARY_V2_REPLACES)) assert.ok(AIX_BOUNDARIES.some((b) => b.id === id), id);
});
t("物件確認した の札: 境目の行（返信・見積書送る）と手本", () => {
  const c = aixDictCard("property_check_result", { v2On: false })!;
  assert.ok(c.boundaries.some((b) => b.id === "check_ack_wait"));
  assert.ok(c.boundaries.some((b) => b.id === "estimate_vs_check_prev_check"));
  assert.ok(c.neighbors.includes("返信") && c.neighbors.includes("estimate_sheet"));
  assert.deepEqual(c.example, AIX_DICTIONARY.property_check_result.examples[0]);
  assert.deepEqual(c.gaps, []);
});
t("ピッカーの付いた種類も札（物件確認した/unavailable 等の鍵を種類に直す）", () => {
  assert.equal(aixDictCard("property_check_result/unavailable")?.aix, "property_check_result");
});
t("設計知見の境目は竹内さんの生の言葉と KB id を持つ（12/15 の答えを反映）", () => {
  const by = (id: string) => KB_BOUNDARIES.find((b) => b.id === id)!;
  assert.equal(by("kb_why_cheap").aix, "cost_explain"); assert.match(by("kb_why_cheap").take, /AIXの初期費用を説明の部分/); assert.match(by("kb_why_cheap").source, /d144af29/);
  assert.equal(by("kb_competitor_cheaper").aix, "estimate_sheet"); assert.match(by("kb_competitor_cheaper").take, /AIXの見積書からおくる/); assert.equal(by("kb_competitor_cheaper").source, "56d334a6");
  assert.doesNotMatch(by("kb_competitor_cheaper").take, /初期費用についてからおくる/);
  assert.equal(by("kb_recommend_then_own_room").aix, "property_check_result"); assert.equal(by("kb_recommend_then_own_room").source, "a95995dd");
  assert.equal(by("kb_followup_split").aix, "followup_revive"); assert.equal(by("kb_followup_split").vs, "property_send"); assert.match(by("kb_followup_split").take, /物件関連の追客はいつも物件の方　申込などはAIXの追客する/); assert.equal(by("kb_followup_split").source, "7ea3753e");
  assert.equal(by("kb_phone_after").vs, "phone_call");
  assert.ok(aixDictCard("phone_call")!.boundaries.some((b) => b.id === "kb_phone_after"));
  assert.ok(!KB_BOUNDARIES.some((b) => /d9d6ba29|0796cefa/.test(b.source))); // 退役した行は出所にしない
});
t("答え待ちは無い＝設計知見の境目は全部材料の1行に出る（設計知見の行が先）", () => {
  assert.equal(OPEN_BOUNDARY_IDS.size, 0);
  const l = aixDictCardLine(["estimate_sheet"], ON, { v2On: false });
  assert.match(l, /AIXの見積書からおくる/);
  assert.ok(l.indexOf("AIXの見積書からおくる") < l.indexOf("estimate_vs_check") || !/estimate_vs_check/.test(l));
  assert.match(aixDictCardLine(["followup_revive"], ON), /申込などはAIXの追客する/);
  assert.match(aixDictCardLine(["cost_explain"], ON), /初期費用を説明の部分/);
});
t("on の1行: 使う時・前提・線・境目・手本・2つまで", () => {
  const l = aixDictCardLine(["property_check_result", "estimate_sheet", "viewing_invite"], ON, { v2On: false });
  assert.match(l, /^【AIX の辞書の札/);
  assert.match(l, /property_check_result（物件確認した/);
  assert.match(l, /estimate_sheet（見積書送る）/);
  assert.doesNotMatch(l, /viewing_invite（/);
  assert.match(l, /使う時＝/); assert.match(l, /前提＝/); assert.match(l, /境目＝/); assert.match(l, /手本＝お客様「/);
  assert.equal(aixDictCardLine(["no_such"], ON), "");
});
t("物差し: 欠け（追客する＝12/15 の答えで境目が入り手本だけ・前提だけの5種類＝手本）", () => {
  const { cards } = aixDictCoverage({ v2On: false });
  const g = Object.fromEntries(cards.map((c) => [c.aix, c.gaps.join(",")]));
  for (const k of ["followup_revive", "acknowledge_check", "cost_explain", "cost_breakdown", "guarantor_info", "zenryoku_support"]) assert.equal(g[k], "手本", k);
  for (const k of ["property_check_result", "property_send", "estimate_sheet", "viewing_invite", "meeting_place", "phone_call"]) assert.equal(g[k], "", k);
});
t("物差し: 文字の上で片側だけの線を拾い、札の mirror で全部閉じる", () => {
  const { oneSided, open, cards } = aixDictCoverage({ v2On: false });
  const s = oneSided.map((x) => `${x.aix}>${x.vs}`);
  assert.ok(s.includes("estimate_sheet>property_send"));
  assert.ok(s.includes("zenryoku_support>property_send"));
  assert.ok(!s.includes("viewing_invite>meeting_place")); // 両側に線がある
  assert.deepEqual(open, []);
  const ps = cards.find((c) => c.aix === "property_send")!;
  assert.ok(ps.mirror.some((m) => m.from === "zenryoku_support" && /物件ピックアップ/.test(m.text)));
  assert.ok(ps.neighbors.includes("followup_revive")); // 12/15 7ea3753e の行で両側に
  assert.ok(cards.find((c) => c.aix === "followup_revive")!.neighbors.includes("property_send"));
});
t("竹内さんに聞く問い: 3つとも答え済み（生の言葉・KB id・反映した境目の行）", () => {
  assert.equal(AIX_DICT_OWNER_QUESTIONS.length, 3);
  assert.deepEqual(openOwnerQuestions(), []);
  for (const q of AIX_DICT_OWNER_QUESTIONS) {
    assert.match(q.question, /(ですか|ますか)$/, q.id);
    assert.ok(q.answer && /^[0-9a-f]{8}$/.test(q.answer.kb), q.id);
    assert.ok(KB_BOUNDARIES.some((b) => b.id === q.answer!.boundary && b.source.includes(q.answer!.kb)), q.id);
  }
  const ans = Object.fromEntries(AIX_DICT_OWNER_QUESTIONS.map((q) => [q.id, q.answer!.kb]));
  assert.deepEqual(ans, { competitor_estimate_cheaper: "56d334a6", estimate_after_recommend: "a95995dd", followup_vs_new_property: "7ea3753e" });
});

console.log(`\naix-dict-card: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
