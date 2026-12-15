// app/lib/__tests__/aix-dict-card.test.ts — #688 AIX の辞書の札（AIX_DICT_CARD・既定 off）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aixDictCard, aixDictCardLine, aixDictCardLineOr, aixDictCoverage, aixDictCardOn, brainSelectableTypes, currentBoundaries,
  neighborsInText, AIX_DICT_OWNER_QUESTIONS, KB_BOUNDARIES, OPEN_BOUNDARY_IDS, BOUNDARY_V2_REPLACES, AIX_NAME_IN_TEXT,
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
t("設計知見の境目（2845c395 C2/C3・ed35b9b4）は生の言葉を持つ", () => {
  const why = KB_BOUNDARIES.find((b) => b.id === "kb_why_cheap")!;
  assert.equal(why.aix, "cost_explain"); assert.match(why.take, /AIXの初期費用を説明の部分/);
  assert.match(KB_BOUNDARIES.find((b) => b.id === "kb_competitor_cheaper")!.take, /AIXの初期費用についてからおくる/);
  assert.equal(KB_BOUNDARIES.find((b) => b.id === "kb_phone_after")!.vs, "phone_call");
  assert.ok(aixDictCard("phone_call")!.boundaries.some((b) => b.id === "kb_phone_after"));
});
t("答え待ちの問いと重なる境目は材料の1行に出さない（札の中には持つ）", () => {
  assert.ok(OPEN_BOUNDARY_IDS.has("kb_competitor_cheaper"));
  assert.ok(aixDictCard("cost_breakdown")!.boundaries.some((b) => b.id === "kb_competitor_cheaper"));
  const l = aixDictCardLine(["cost_breakdown"], ON);
  assert.doesNotMatch(l, /初期費用についてからおくる/);
  assert.match(l, /初期費用を説明の部分/);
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
t("物差し: 欠けは今日の4つの表から（追客する＝境目と手本・前提だけの5種類＝手本）", () => {
  const { cards } = aixDictCoverage({ v2On: false });
  const g = Object.fromEntries(cards.map((c) => [c.aix, c.gaps.join(",")]));
  assert.equal(g.followup_revive, "境目,手本");
  for (const k of ["acknowledge_check", "cost_explain", "cost_breakdown", "guarantor_info", "zenryoku_support"]) assert.equal(g[k], "手本", k);
  for (const k of ["property_check_result", "property_send", "estimate_sheet", "viewing_invite", "meeting_place", "phone_call"]) assert.equal(g[k], "", k);
});
t("物差し: 片側だけの線（見積書送る→物件ピックアップ 等）を拾う", () => {
  const { oneSided } = aixDictCoverage({ v2On: false });
  const s = oneSided.map((x) => `${x.aix}>${x.vs}`);
  assert.ok(s.includes("estimate_sheet>property_send"));
  assert.ok(s.includes("zenryoku_support>property_send"));
  assert.ok(!s.includes("viewing_invite>meeting_place")); // 両側に線がある
});
t("竹内さんに聞く問い: 出所（KB id か表の id）を持ち、答えを書いていない", () => {
  assert.ok(AIX_DICT_OWNER_QUESTIONS.length >= 3);
  for (const q of AIX_DICT_OWNER_QUESTIONS) {
    assert.match(q.question, /(ですか|ますか)$/, q.id);
    assert.match(q.evidence, /[0-9a-f]{8}|estimate_vs_check|aix-catalog/, q.id);
  }
  assert.equal(new Set(AIX_DICT_OWNER_QUESTIONS.map((q) => q.id)).size, AIX_DICT_OWNER_QUESTIONS.length);
});

console.log(`\naix-dict-card: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
