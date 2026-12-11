// npx tsx app/lib/__tests__/summary-requirements-ground.test.ts
// 2026-12-11 作業員D: 要約の要望をお客様の発言の根で分ける（SUMMARY_REQ_GROUNDED・既定 off）
//   実物の型（伏せた形）: 物件への質問が条件に混ざる（エアコン・オートロック）／言っていない条件の作り足し（2口ガスコンロ）／言った条件は残す（平置き）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { groundSummaryRequirements, applyGroundedRequirements, judgeReqPart, annotateSummaryText, SUMMARY_GROUND_NOTE_HEAD } from "../summary-requirements-ground";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };

// ── 型1: 物件への質問が条件に混ざる（エアコン・実物 5c5f2146 の形）
{
  const cust = ["新大阪の1LDKで75,000円以内で探してます", "〇〇ハイツの部屋にエアコンは付いておりますでしょうか？", "ありや"];
  const r = groundSummaryRequirements(["エアコン付き", "1LDK以上・収納多め", "家賃共益費込75,000円まで"], cust);
  eq(r.requirements, ["1LDK以上・収納多め", "家賃共益費込75,000円まで"], "エアコン付きは要望から外れる");
  eq(r.propertyQuestions, ["エアコン付き"], "エアコン付きは物件への質問へ");
  eq(r.dropped, [], "落とす物は無い");
  ok(r.changed, "変わった");
}
// ── 型1: 反応の言い方（オートロックはないんですね）
{
  const r = groundSummaryRequirements(["オートロックを気にしている・家賃7万まで"], ["そこはオートロックはないんですね", "家賃は7万までで"]);
  eq(r.requirements, ["家賃7万まで"], "残る部分だけをつなぎ直す");
  eq(r.propertyQuestions, ["オートロックを気にしている"], "反応の文だけ→物件への質問");
}
// ── 型2: 言っていない条件の作り足し（2口ガスコンロ・実物 0f983e90 の形）
{
  const cust = ["キッチンが今日の7階の部屋くらいあれば", "8畳くらいの1Kで", "家賃は抑えたいです"];
  const r = groundSummaryRequirements(["JR難波徒歩10分以内・礼金なし", "8畳以上希望（7畳は内覧可）・6畳不可", "2口ガスコンロ・家賃を抑えたい"], cust);
  eq(r.requirements, ["JR難波徒歩10分以内・礼金なし", "8畳以上希望（7畳は内覧可）・6畳不可", "家賃を抑えたい"], "2口ガスコンロだけ落ちる・括弧の中は区切らない");
  eq(r.dropped, ["2口ガスコンロ"], "落とした物を控える");
}
// ── 言った条件は残す（平置き・実物 615499ba の形＝「じゃないと」は希望の言い方）
{
  const r = groundSummaryRequirements(["駐車場平置き（大きめの車）"], ["車が大きいので平置きじゃないとサイズ的に難しいです"]);
  eq(r.requirements, ["駐車場平置き（大きめの車）"], "平置きは残す");
  ok(!r.changed, "変わらない");
}
// ── 質問の形でも希望の言い方があれば条件（「ペット可の物件ありますか？猫を飼ってます」）
{
  const j = judgeReqPart("ペット可", ["猫を飼ってるのですが大丈夫ですか？"]);
  eq(j.verdict, "keep", "飼ってる＝希望の言い方→条件");
  const j2 = judgeReqPart("バストイレ別", ["バストイレ別でお願いします"]);
  eq(j2.verdict, "keep", "質問の形でない文→条件");
}
// ── 語の組が無い部分は判断しない（家賃・エリア・入居時期）
{
  const j = judgeReqPart("1月末入居", ["エアコンありますか？"]);
  eq(j.verdict, "no_term", "語の組が無い部分は判断しない");
}
// ── 悪い入力: お客様の発言が無い／要望が無い／文字でない要素
{
  const r = groundSummaryRequirements(["エアコン付き"], []);
  eq(r.requirements, ["エアコン付き"], "発言が無い時は何も変えない");
  ok(!r.changed, "発言が無い時は changed=false");
  eq(groundSummaryRequirements(null, ["a"]).requirements, [], "null は空");
  eq(groundSummaryRequirements([1, "", "家賃7万"] as unknown[], ["家賃7万で"]).requirements, ["家賃7万"], "文字でない要素と空は捨てる");
}
// ── JSON に当てる（他の欄は残す・変わらない時は同じ物）
{
  const json = { situation: "s", requirements: ["エアコン付き", "2口ガスコンロ", "家賃7万"], emotion: "e" };
  const { json: out, result } = applyGroundedRequirements(json, ["その部屋エアコンありますか？", "家賃7万で"]);
  eq(out.requirements, ["家賃7万"], "要望は根のある物だけ");
  eq((out as Record<string, unknown>).property_questions, ["エアコン付き"], "property_questions");
  eq((out as Record<string, unknown>).requirements_dropped, ["2口ガスコンロ"], "requirements_dropped");
  eq(out.situation, "s", "他の欄は残す");
  ok(result?.changed, "changed");
  const same = { requirements: ["家賃7万"] };
  ok(applyGroundedRequirements(same, ["家賃7万で"]).json === same, "変わらない時は同じ物");
  const noReq = { situation: "x" };
  ok(applyGroundedRequirements(noReq, ["a"]).result === null, "requirements が無い時は当てない");
}
// ── 文（ai_summary）は書き換えず、点検の行を付ける・付け直す
{
  const text = "同棲で1LDK以上・エアコン付きを希望。\n★決まるパターン: x";
  const r = groundSummaryRequirements(["エアコン付き", "2口ガスコンロ"], ["エアコンありますか？"]);
  const a = annotateSummaryText(text, r)!;
  ok(a.startsWith(text), "元の文はそのまま");
  const note = a.split("\n").filter((l) => l.startsWith(SUMMARY_GROUND_NOTE_HEAD));
  eq(note.length, 1, "点検の行は1つ");
  ok(note[0].includes("エアコン付きは物件への質問") && note[0].includes("2口ガスコンロはお客様の発言に無い条件"), "点検の行の中身");
  const again = annotateSummaryText(a, r)!;
  eq(again.split("\n").filter((l) => l.startsWith(SUMMARY_GROUND_NOTE_HEAD)).length, 1, "付け直しても1つ");
  eq(annotateSummaryText(a, { ...r, changed: false, propertyQuestions: [], dropped: [] }), text, "変わりが無い時は前の点検の行を外す");
  eq(annotateSummaryText(null, r), null, "null はそのまま");
}
// ── 配線: スイッチの行（既定 off）・書く口2か所が段で読む・brain-core には足さない
{
  const row = STAGED_SWITCHES.find((s) => s.name === "SUMMARY_REQ_GROUNDED");
  ok(row && row.defaultStage.kind === "off", "SUMMARY_REQ_GROUNDED は既定 off");
  const root = join(__dirname, "..", "..");
  const save = readFileSync(join(root, "lib", "brain-only-summary-save.ts"), "utf8");
  ok(/if \(stagedOn\("SUMMARY_REQ_GROUNDED"\)\)/.test(save), "saveBrainSummary が段で読む");
  ok(save.indexOf('stagedOn("SUMMARY_REQ_GROUNDED")') < save.indexOf(".update({"), "保存の前に当てる");
  const route = readFileSync(join(root, "api", "customer-summary", "route.ts"), "utf8");
  ok(route.includes('stagedOn("SUMMARY_REQ_GROUNDED")') && route.indexOf('stagedOn("SUMMARY_REQ_GROUNDED")') < route.indexOf("const summary = jsonToText"), "要約の route は文を作る前に当てる");
  const core = readFileSync(join(root, "lib", "brain-core.ts"), "utf8");
  ok(!core.includes("SUMMARY_REQ_GROUNDED"), "brain-core には足さない");
}

console.log(`summary-requirements-ground: ${n} OK`);
