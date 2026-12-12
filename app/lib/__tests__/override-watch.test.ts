// app/lib/__tests__/override-watch.test.ts — 毎朝の見張り①「上書きの検出」（effba46a 22003 の実物）
import assert from "node:assert/strict";
import { detectOverrides, summarizeOverrides, overrideReportLine, dsFamily, dsSub, isMatchedOverride, textOverrider, overrideMorningVerdict, overrideMorningLine, overrideWatchMorningOn, exitDrift, driftKeyPhrases, type WatchTurn, type Override, type ExitDriftInput } from "../override-watch";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const PREV = "〇〇さん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！\n\n桜川・大国町・南船場・島之内・本町周辺全域から、家賃4〜8万円以内・1K・トイレとお風呂が別・2階以上で〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！";
const DRAFT = "お願いします、承知です。「そうきゅうに」とのことで、お急ぎでご入居をお探しなのですね。\n\nはい😊！！\nお急ぎとのことですので、桜川・大国・南船場・島之内・本町周辺全域から、家賃4〜8万円以内・1K・トイレとお風呂が別・2階以上で、〇〇さんにオススメできるお部屋を急ぎピックアップしてお送りさせて頂きます！！\nピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！";
const T22003: WatchTurn = {
  id: 22003, c8: "effba46a", caller: "manual_hint", tier: "T3", draft: DRAFT, prevStaff: [PREV], fcRevisions: 1,
  fcRemoved: [{ x: "final_check_revision", w: ["NANISOTSU_MISPLACED:warning", "FABRICATED_PROPERTY:block"], r: ["お急ぎとのことですので、桜川・大国町…"] }],
  brain: { ds: "no_aix:rule:two_stage_promise(pickup_unless_ack)", rw: "property_send→返信@rule:two_stage_promise(pickup_unless_ack", rc: "promise" },
};

t("家族の名前", () => { assert.equal(dsFamily("no_aix:rule:two_stage_promise(pickup_unless_ack)"), "rule:two_stage_promise"); assert.equal(dsFamily(null), "?"); });
t("文の段の上書き手の順（✨＞T3＞点検＞書き手）", () => {
  assert.equal(textOverrider({ caller: "manual_hint", tier: "T3", fcRevisions: 1 }), "ヒントの欄（✨）");
  assert.equal(textOverrider({ caller: "manual", tier: "T3", fcRevisions: 0 }), "ブレイン届かず（T3）");
  assert.equal(textOverrider({ caller: "bg_async_direct", tier: "T1", fcRevisions: 2 }), "書き手＋最終の点検の直し");
  assert.equal(textOverrider({ caller: null, tier: "T1", fcRevisions: 0 }), "書き手");
});
t("22003: 判断の決め打ち・言い直し・こだま・出口の直しを全部拾う", () => {
  const o = detectOverrides(T22003);
  assert.ok(o.some((x) => x.stage === "判断" && x.by === "決め打ち:rule:two_stage_promise"));
  assert.ok(o.some((x) => x.stage === "文" && x.by === "ヒントの欄（✨）" && /もう言った文の言い直し/.test(x.what)));
  assert.ok(o.some((x) => x.stage === "文" && /1行目のこだま/.test(x.what)));
  assert.ok(o.some((x) => x.stage === "出口" && /final_check_revision/.test(x.by) && /NANISOTSU_MISPLACED・FABRICATED_PROPERTY で 1文/.test(x.what)));
});
t("竹内さんの実送信の形は食い違いにならない", () => {
  const ok = "はい😊！！\n〇〇さんご希望の地域全域から、〇〇さんにオススメできるお部屋を急ぎピックアップしてお送りさせて頂きます！！\nピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！";
  assert.deepEqual(detectOverrides({ ...T22003, draft: ok, fcRemoved: [], brain: { ds: "llm", rw: null, rc: "promise" } }), []);
});
t("ブレインが約束にしていない番の確認の約束", () => {
  const o = detectOverrides({ ...T22003, prevStaff: [], fcRemoved: [], draft: "かしこまりました！！募集状況確認させて頂きます！！", brain: { ds: "llm", rw: null, rc: "keep" } });
  assert.equal(o.length, 1); assert.match(o[0].what, /約束にしていない（keep）/);
  assert.equal(detectOverrides({ ...T22003, prevStaff: [], fcRemoved: [], draft: "確認させて頂きます！！", brain: { ds: "llm", rw: null, rc: "promise" } }).length, 0);
});
t("挨拶の言い直しは数えない", () => {
  assert.deepEqual(detectOverrides({ ...T22003, draft: "〇〇さんお世話になっております！！\nかしこまりました！！", prevStaff: ["〇〇さんお世話になっております！！\n本日中にお送りさせて頂きます！！"], fcRemoved: [], brain: null }), []);
});
t("実際の一手と合っている上書き（two_stage_promise の3型）・brought_estimate は外さない", () => {
  assert.equal(dsSub("no_aix:rule:two_stage_promise(pickup_unless_ack)"), "pickup_unless_ack");
  assert.equal(dsSub("rule:two_stage_promise(pickup_unless_ack"), "pickup_unless_ack");
  assert.equal(dsSub("llm"), null);
  const j = detectOverrides(T22003).find((x) => x.stage === "判断")!;
  assert.equal(isMatchedOverride(j), true);
  const est = detectOverrides({ ...T22003, brain: { ds: "rule:two_stage_promise(brought_estimate)", rw: "property_check_result→返信@rule:two_stage_promise(brought_estimate)", rc: null } }).find((x) => x.stage === "判断")!;
  assert.equal(isMatchedOverride(est), false);
  assert.equal(isMatchedOverride(detectOverrides(T22003).find((x) => x.stage === "文")!), false);
});
t("まとめと朝の1段", () => {
  const s = summarizeOverrides(10, detectOverrides(T22003));
  assert.equal(s.hitTurns, 1); assert.equal(s.byStage["判断"], 1);
  const line = overrideReportLine("2026-12-09", s);
  assert.match(line, /^【上書きの検出 2026-12-09】下書きのある番 10 のうちブレインの答えと食い違った番 1（判断1・文\d+・出口1）。上位: /);
  assert.match(overrideReportLine("2026-12-09", summarizeOverrides(0, [])), /数えられない/);
});

// ── 朝の1行（2026-12-12 作業員C2・竹内さん 12/12 ①「🔴 は実際に送った文から離れた出口の数」）──
//   本番の実物（名前は〇〇に伏せた）。目の判定: 22230 rev・22321 regen/rev＝悪く／22482・22402・22715 w＝正しく・変わらない／22160＝実送信なし
const ex = (id: number, x: string): Override => ({ stage: "出口", by: `最終の点検の直し（${x}）`, what: "", id, c8: "x" });
const jd = (id: number): Override => ({ stage: "判断", by: "決め打ち:rule:two_stage_promise", what: "", id, c8: "x" });
const E22230: ExitDriftInput = { id: 22230,
  draft: "〇〇さんお世話になっております！！\n年明けにご連絡いただきありがとうございます😊！！\nお送り頂いたお部屋の初期費用の御見積書はお送りさせて頂きます😌！！",
  staff: ["〇〇さんお世話になっております！！\nご連絡いただきありがとうございます😊！！\nお送り頂いたお部屋の最大限割引させていただいた初期費用の御見積書作成しお送りさせて頂きます😌！！\n何卒よろしくお願い致します！！"],
  entries: [{ x: "final_check_revision", r: ["ご条件お送り頂きありがとうございます😊！！", "お送り頂いたお部屋の募集状況を確認のうえ、最大限割引した初期費用の御見積書を作成し、お送りさせて頂き"] },
    { x: "wording_1002", r: ["お送り頂いたお部屋の初期費用の御見積書はお送りさせて頂きますね😌！！"] }] };
const E22321: ExitDriftInput = { id: 22321,
  draft: "かしこまりました！！\n内覧なしでのお進めも問題ございません😊！！\n\n1月ご入居に向けて、どのお部屋でお進めされるかお聞かせください！！",
  staff: ["かしこまりました！！\nお申込みし審査かけさせて頂きます😊！！"],
  entries: [{ x: "final_check_regen", r: ["1月ご入居ですと、どのお部屋でお進めしましょうか😊！！", "スプランディッド大阪EASTでお進めの場合は、お申込みでお部屋を抑えさせて頂きます！！"] },
    { x: "final_check_revision", r: ["お申込みでお部屋を抑えさせて頂きます！！"] }] };
const E22482: ExitDriftInput = { id: 22482,
  draft: "かしこまりました！！\n桜川駅・難波駅・芦原橋駅周辺全域から家賃7万〜14万・1LDK・敷金礼金なし・対面キッチン・浴室乾燥付き・二口ガスコンロ・ウォークインクローゼット・24時間ゴミ捨て可・4階以上・築浅で〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n年内即日ご入居に間に合うよう最善を尽くさせて頂きます😌！！\n何卒よろしくお願い致します！！",
  staff: ["ご希望のご条件お送り頂きありがとうございます😊！！\n\nかしこまりました！！\n桜川駅・難波駅・芦原橋駅周辺全域から家賃7万〜14万・1LDK・敷金礼金なし・対面キッチン・浴室乾燥付き・二口ガスコンロ・ウォークインクローゼット・24時間ゴミ捨て可・4階以上・築浅の物件で〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n\n年内即日ご入居に間に合うよう最善を尽くさせて頂きます😌！！\n何卒よろしくお願い致します！！"],
  entries: [{ x: "final_check_revision", r: ["桜川・難波・芦原橋周辺全域から家賃7万〜14万・1LDK・敷金礼金なし・4階以上・築浅・対面キッチン", "無事ご入居間に合いますように最善を尽くさせて頂きます😌！！"] }] };
const E22402: ExitDriftInput = { id: 22402,
  draft: "〇〇さんお世話になっております！！\nお送り頂きました物件の募集状況確認させて頂きます！！\n確認出来次第、最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます！！",
  staff: ["〇〇さんお世話になっております！！\nお送り頂きました物件の募集状況確認させて頂きます！！\n確認出来次第、最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます！！"],
  entries: [{ x: "final_check_regen", r: ["確認出来次第ご連絡させて頂きます！！"] }, { x: "wording_1002", r: ["お送り頂きました物件の募集状況確認させて頂きます😊！！"] }] };
const E22715: ExitDriftInput = { id: 22715,
  draft: "〇〇さんお世話になっております！！\nはい！！\nKSレジデンス上新庄303号室の12/30ご入居可否につきましては、管理会社に確認させて頂き、確認出来次第ご連絡させて頂きます！！\n並行して、内覧はご都合よろしいお日にち御座いますでしょうか！！\nお気に召されましたらお部屋ご案内させて頂きます！！",
  staff: ["〇〇さん\nお世話になっております！！\n\nはい！！\nKSレジデンス上新庄303号室12月下旬でのご入居可能です😊！！\n\nお気に召されましたらお部屋お申込みさせていただきます！！", "審査円滑に進みましたら1週間程で完了し、契約書類の手続きを1週間程となりますので、最短で2週間程でご入居可能です！！"],
  entries: [{ x: "wording_1002", r: ["はい😊！！", "お気に召されましたらお部屋ご案内させて頂きます😌！！"] }] };
const E22160: ExitDriftInput = { id: 22160, draft: "明日12/11の13:00からの内覧、かしこまりました！！", staff: [], entries: [{ x: "final_check_revision", r: ["はい😊！！", "明日12/11のお昼にご内覧頂けますね！！"] }] };

t("要の語句: 漢字・カタカナ・英数の並び（数字だけ・2字の英字・一般の語は外す）", () => {
  assert.deepEqual(driftKeyPhrases("NR 402号室の確認、本日何卒"), ["402号室", "本日何卒"]);
  assert.ok(driftKeyPhrases("最大限割引した御見積書を作成し").includes("作成"));
});
t("離れた: 22230（最大限割引・作成が実送信にあるのに消えた）・22321（申込）", () => {
  const a = exitDrift(E22230); assert.equal(a.drifted.length, 1); assert.equal(a.drifted[0].x, "final_check_revision"); assert.match(a.drifted[0].why, /最大限割引/);
  const b = exitDrift(E22321); assert.deepEqual(b.drifted.map((x) => x.x), ["final_check_regen", "final_check_revision"]); assert.match(b.drifted[0].why, /申込/);
});
t("離れていない: 22482・22402（正しく直した）・22715（絵文字を外した文に近い実送信の文も絵文字なし）", () => {
  for (const e of [E22482, E22402, E22715]) assert.equal(exitDrift(e).drifted.length, 0, String(e.id));
});
t("絵文字: 外した文に一番近い実送信の文に絵文字があれば離れた", () => {
  const e: ExitDriftInput = { id: 1, draft: "はい！！\n何卒よろしくお願い致します！！", staff: ["はい😊！！\n何卒よろしくお願い致します！！"], entries: [{ x: "wording_1002", r: ["はい😊！！"] }] };
  assert.match(exitDrift(e).drifted[0]?.why ?? "", /絵文字/);
});
t("実送信なしは数えられない（22160）", () => { const d = exitDrift(E22160); assert.equal(d.judged, false); assert.equal(d.drifted.length, 0); });
t("12/10 の形: 出口が多くても 🔴 は離れた数で付く", () => {
  const all = [jd(1), ex(22230, "final_check_revision"), ex(22230, "wording_1002"), ex(22321, "final_check_regen"), ex(22321, "final_check_revision"), ex(22482, "final_check_revision"), ex(22160, "final_check_revision")];
  const v = overrideMorningVerdict(all, [E22230, E22321, E22482, E22160]);
  assert.equal(v.red, true); assert.equal(v.drifted, 3); assert.deepEqual(v.driftTurns, [22230, 22321]); assert.equal(v.unjudged, 1);
  assert.match(overrideMorningLine("2026-12-10", 22, all, [E22230, E22321, E22482, E22160]), /^- 🔴 上書きの検出（2026-12-10）: 下書きのある番 22 のうち食い違い 5（判断1・文0・出口6）・出口の上位3: final_check_revision 4.*｜実際に送った文から離れた出口 3（実送信なしで数えられない番 1）: #22230/);
});
t("12/11 の形: 出口が判断より多くても、離れた出口が0なら赤くない", () => {
  const all = [jd(1), ex(22482, "final_check_revision"), ex(22402, "final_check_regen"), ex(22402, "wording_1002"), ex(22715, "wording_1002")];
  const v = overrideMorningVerdict(all, [E22482, E22402, E22715]); assert.equal(v.red, false); assert.equal(v.drifted, 0);
  assert.match(overrideMorningLine("2026-12-11", 14, all, [E22482, E22402, E22715]), /^- 上書きの検出.*出口4）.*離れた出口 0（watch/);
});
t("番0は数えられない・スイッチは既定 on／off で止まる", () => {
  assert.match(overrideMorningLine("2026-12-12", 0, []), /数えられない/);
  assert.equal(overrideWatchMorningOn({}), true); assert.equal(overrideWatchMorningOn({ OVERRIDE_WATCH_MORNING: " OFF " }), false);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
