// npx tsx app/lib/__tests__/summary-requirements-ground.test.ts
// 2026-12-11 作業員D: 要約の要望をお客様の発言の根で分ける（SUMMARY_REQ_GROUNDED・既定 off）
//   実物の型（伏せた形）: 物件への質問が条件に混ざる（エアコン・オートロック）／言っていない条件の作り足し（2口ガスコンロ）／言った条件は残す（平置き）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { groundSummaryRequirements, applyGroundedRequirements, judgeReqPart, annotateSummaryText, SUMMARY_GROUND_NOTE_HEAD, rootTextsFromCustomerRow, GROUND_ROOT_COLS } from "../summary-requirements-ground";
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
// ── 無いことへの残念は条件の芽（統括役 12/11 の目読み・実物 0330a81a の形「オートロックはないんですね…。管理費込10万でもこれ以上は…」）→ 残す
{
  const r = groundSummaryRequirements(["オートロックを気にしている・家賃7万まで"], ["オートロックはないんですね…。", "管理費込10万でもこれ以上の物件はなさそうですか？"]);
  eq(r.requirements, ["オートロックを気にしている・家賃7万まで"], "ないんですね…は残す");
  ok(!r.changed, "変わらない");
  // 質問だけの文で、他に根が無い時は物件への質問（残す部分だけつなぎ直す）
  const q = groundSummaryRequirements(["オートロック付き・家賃7万まで"], ["その部屋オートロックありますか？", "家賃は7万までで"]);
  eq(q.requirements, ["家賃7万まで"], "残る部分だけをつなぎ直す");
  eq(q.propertyQuestions, ["オートロック付き"], "質問だけ→物件への質問");
}
// ── スタッフが条件として受けた物は落とさない・移さない（実物 a8c55dde・0f983e90 の形）
{
  const cust = ["明後日の内見の部屋にはエアコンは付いておりますでしょうか？"];
  const staff = ["エアコン付のお部屋でオススメ出来るお部屋をピックアップさせて頂きました！！"];
  const r = groundSummaryRequirements(["エアコン付き"], cust, { staffTexts: staff });
  eq(r.requirements, ["エアコン付き"], "スタッフが条件として受けた→残す");
  eq(r.parts[0].verdict, "staff_adopted", "staff_adopted");
  const r2 = groundSummaryRequirements(["2口ガスコンロ"], ["キッチンが広めがいい"], { staffTexts: ["かしこまりました！！ 2口ガスコンロとキッチンスペース備わった洋室8畳以上のお部屋も候補に加えさせていただきます"] });
  eq(r2.requirements, ["2口ガスコンロ"], "候補に加え→残す");
  // 物件の紹介文の設備の並びは受けた扱いにしない
  const r3 = groundSummaryRequirements(["カウンターキッチン"], ["家賃7万で"], { staffTexts: ["🌟〇〇 710 駅徒歩5分・敷金礼金なしの好条件で、かなりオススメ出来るお部屋となります！！洋室6.2帖で、カウンターキッチン付き"] });
  eq(r3.dropped, ["カウンターキッチン"], "紹介文だけ→根が無い");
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
// ── 統括役 12/11: 誤って落とす0。書式のひらがな（ねこ可能・実物 5f0befb7 の形）・条件の列・窓の切れ
{
  const form = "（ご希望のお部屋探しご条件）\n③【希望の広さ・間取り】⇒40平米\n⑧【その他ご要望あれば】⇒ねこ可能、審査夜職です";
  eq(groundSummaryRequirements(["猫可", "40㎡"], [form]).requirements, ["猫可", "40㎡"], "ねこ＝猫の組（書式の発言に根）");
  const r1 = groundSummaryRequirements(["猫可"], ["家賃10万前後で"], { rootTexts: rootTextsFromCustomerRow({ pet: true }) });
  eq(r1.requirements, ["猫可"], "pet=true の列に根→残す");
  const r2 = groundSummaryRequirements(["床は白っぽいフローリング希望"], ["家賃7万で"], { rootTexts: rootTextsFromCustomerRow({ preferences: "白いフローリング" }) });
  eq(r2.requirements, ["床は白っぽいフローリング希望"], "preferences の列に根→残す");
  const r3 = groundSummaryRequirements(["エアコン付き"], ["その部屋エアコンありますか？"], { rootTexts: rootTextsFromCustomerRow({ raw_format_text: "⑧【その他ご要望あれば】⇒エアコン" }) });
  eq(r3.requirements, ["エアコン付き"], "書式（raw_format_text）に根→質問でも残す");
  const r4 = groundSummaryRequirements(["2口ガスコンロ", "エアコン付き"], ["その部屋エアコンありますか？"], { windowTruncated: true });
  eq(r4.requirements, ["2口ガスコンロ", "エアコン付き"], "窓が切れている時は落とさない・移さない（確かめられない）");
  ok(!r4.changed && r4.parts.every((p) => p.verdict === "unverified"), "unverified");
  eq(rootTextsFromCustomerRow({ pet: false, preferences: " ", ng_points: "1階NG" }), ["1階NG"], "空の列・pet=false は根にしない");
  eq(rootTextsFromCustomerRow(null), [], "行が無い");
}
// ── 配線:スイッチの行（既定 off）・書く口2か所が段で読む・brain-core には足さない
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

// 2026-12-20 W1（#1417 main へ持ってくる時）: 読む列の一覧と、根の文を作る列が食い違わない（列を足したら両方へ）・本番の列は 12/20 に information_schema で全部あると確かめた
{
  const cols = GROUND_ROOT_COLS.split(",").map((s) => s.trim()).sort();
  const row = Object.fromEntries(cols.map((c) => [c, c === "pet" ? true : `値:${c}`]));
  const texts = rootTextsFromCustomerRow(row);
  eq(texts.length, cols.length, "列ごとに根の文が1つずつ（pet は true の時だけ）");
  ok(cols.filter((c) => c !== "pet").every((c) => texts.includes(`値:${c}`)), "pet 以外の列は全部根の文になる");
}
console.log(`summary-requirements-ground: ${n} OK`);
