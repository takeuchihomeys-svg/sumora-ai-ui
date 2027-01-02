// scripts/lib/__tests__/cm-unavail-opening-audit.test.ts — 物件なかったの書き出しの型の数え（台帳 #2218 イ・純関数・作った文だけ・本番の会話は使わない）
//   実行: npx tsx scripts/lib/__tests__/cm-unavail-opening-audit.test.ts
//   見る物: 挨拶・宛名（〇〇さん）・前置き（お待たせ）を外した書き出しの行・型（名前／件数／物件（名前なし）／名前（お送り頂きました無し）／お詫びから／確認の結果から／その他／読めない）・
//     句読点の入る「…につきまして」を名前にしない・押した物件名との合い・送った人・押下1つの1件（送った通が無い時は直さずに送った時だけ生成の文）・送った人×12/26 の前後の数え・判断の材料
import assert from "node:assert/strict";
import {
  caseOf, CM_UNAVAIL_PCT_START, nameMatchOf, openingLineOf, openingOf, openingTypeOf, OPENING_TYPES, tallyCases, verdictOfTally, writerOf, type AuditCase, type UsageRow,
} from "../cm-unavail-opening-audit";

let n = 0;
const ok = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const T = (text: string) => openingTypeOf(text);

ok("書き出しの行: 挨拶の行を外す・挨拶と同じ行の本文は残す・宛名（〇〇さん）を外す・前置き（お待たせ）の行を飛ばす・改行の形を問わない", () => {
  assert.equal(openingLineOf("お世話になっております。\nお送り頂きましたサンプル館101につきまして、募集が終了しておりました。"), "お送り頂きましたサンプル館101につきまして、募集が終了しておりました。");
  assert.equal(openingLineOf("お世話になっております！！お送り頂きました物件1件につきまして"), "お送り頂きました物件1件につきまして");
  assert.equal(openingLineOf("テストさんお世話になっております！！\r\nお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ"), "お送り頂きました物件3件につきまして募集状況確認させて頂きましたところ");
  assert.equal(openingLineOf("テストさんお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ"), "お送り頂きました物件3件につきまして募集状況確認させて頂きましたところ", "宛名と本文が同じ行");
  assert.deepEqual(openingOf("テストさんお待たせ致しました！！\nお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ"), { line: "お送り頂きました物件3件につきまして募集状況確認させて頂きましたところ", preface: true });
  assert.deepEqual(openingOf("大変お待たせいたしました。お送り頂きましたサンプル館につきまして"), { line: "お送り頂きましたサンプル館につきまして", preface: true }, "前置きと本文が同じ行");
  assert.deepEqual(openingOf("お送り頂きましたサンプル館につきまして"), { line: "お送り頂きましたサンプル館につきまして", preface: false });
  assert.equal(openingLineOf(""), "");
  assert.equal(openingLineOf("お世話になっております。"), "");
  assert.equal(openingLineOf("物件につきまして"), "物件につきまして", "さん・様の無い行の頭は外さない");
});

ok("書き出しの行: 宛名・前置き・挨拶が重なる形（宛名→お待たせ→お世話に・お世話に→お待たせ）・宛名だけの行・ありがとうございますの前置きも外す", () => {
  assert.deepEqual(openingOf("テストさんお待たせ致しました！！お世話になっております。\nお送り頂きましたサンプル館につきまして"), { line: "お送り頂きましたサンプル館につきまして", preface: true });
  assert.deepEqual(openingOf("お世話になっております。お待たせ致しました。お送り頂きました物件2件につきまして"), { line: "お送り頂きました物件2件につきまして", preface: true });
  assert.deepEqual(openingOf("テスト様\nお世話になっております。\nサンプル館につきまして、募集が終了しておりました。"), { line: "サンプル館につきまして、募集が終了しておりました。", preface: false });
  assert.deepEqual(openingOf("テストさんご連絡ありがとうございます！\n確認致しましたところ、お部屋は埋まっておりました。"), { line: "確認致しましたところ、お部屋は埋まっておりました。", preface: true });
  assert.equal(T("テストさんご連絡ありがとうございます！\n確認致しましたところ、お部屋は埋まっておりました。").type, "確認の結果から");
  assert.equal(T("につきまして、募集が終了しておりました。").type, "物件（名前なし）", "名前の無い「につきまして」は空の名前にしない");
});

ok("型: お送り頂きました〈名前〉につきまして＝名前・件数の形・物件だけの形", () => {
  assert.deepEqual(T("お世話になっております。\nお送り頂きましたサンプル館101につきまして、募集が終了しておりました。"), { type: "名前", name: "サンプル館101" });
  assert.deepEqual(T("お送りいただきましたテストハイツ・サンプル館につきまして"), { type: "名前", name: "テストハイツ・サンプル館" }, "複数の名前は1つの名前として");
  assert.deepEqual(T("お送り頂きました、サンプル館につきまして"), { type: "名前", name: "サンプル館" }, "頭の読点は名前に入れない");
  for (const x of ["お送り頂きました物件1件につきまして", "お送り頂きました物件３件につきまして", "お送り頂きました物件2件ともにつきまして", "お送り頂きました3件の物件につきまして"]) assert.equal(T(x).type, "件数", x);
  for (const x of ["お送り頂きました物件につきまして", "お送り頂きましたお部屋につきまして", "お送りいただきましたこちらの物件につきまして", "お送り頂きましたにつきまして"]) assert.equal(T(x).type, "物件（名前なし）", x);
});

ok("型: 宛名と前置きのある実際の形（名前は作った物）でも件数・名前を取り違えない（前は宛名ごと「名前（お送り頂きました無し）」・お待たせの行で「その他」）", () => {
  assert.equal(T("テストさんお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！").type, "件数");
  assert.equal(T("テストさんお待たせ致しました！！\nお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！").type, "件数");
  assert.deepEqual(T("テストさんお世話になっております！！\nお送り頂きましたサンプル館につきまして募集状況確認させて頂きましたところ"), { type: "名前", name: "サンプル館" });
});

ok("型: お送り頂きましたの無い〈名前〉につきまして・お詫びから・確認の結果から・その他・読めない（句読点の入る「…につきまして」は名前にしない）", () => {
  assert.deepEqual(T("テストハイツ202につきまして、募集が終了しておりました。"), { type: "名前（お送り頂きました無し）", name: "テストハイツ202" });
  assert.equal(T("物件につきまして、募集が終了しておりました。").type, "物件（名前なし）");
  assert.equal(T("物件2件につきまして、どちらも募集が終了しておりました。").type, "件数");
  assert.equal(T("大変申し訳ございません、サンプル館につきまして募集が終了しておりました。").type, "お詫びから", "前は「名前（お送り頂きました無し）」で名前に「申し訳ございません、」が入った");
  assert.equal(T("申し訳ございません。お送り頂いた物件は募集が終了しておりました。").type, "お詫びから");
  assert.equal(T("確認致しましたところ、サンプル館につきまして募集が終了しておりました。").type, "確認の結果から");
  assert.equal(T("募集状況を確認しましたところ、お部屋はすでに埋まっておりました。").type, "確認の結果から");
  assert.equal(T("ご紹介頂きました物件ですが、募集が終了しておりました。").type, "その他");
  assert.equal(T("承知しました！また何かあればご連絡ください。").type, "読めない", "物件なかったの文でない");
  assert.equal(T("").type, "読めない");
  for (const x of ["名前", "件数", "物件（名前なし）", "名前（お送り頂きました無し）", "お詫びから", "確認の結果から", "その他", "読めない"]) assert.ok(OPENING_TYPES.includes(x as never), x);
});

ok("押した物件名と合うか: 表記の揺れ（全角・空白・様）を見ない・片方が無ければ null・1字の名は見ない", () => {
  assert.equal(nameMatchOf("サンプル館101", ["サンプル館"]), true);
  assert.equal(nameMatchOf("ｻﾝﾌﾟﾙ 館", ["サンプル館"]), true);
  assert.equal(nameMatchOf("テストハイツ", ["サンプル館"]), false);
  assert.equal(nameMatchOf(undefined, ["サンプル館"]), null);
  assert.equal(nameMatchOf("サンプル館", []), null);
  assert.equal(nameMatchOf("サンプル館", ["館"]), null, "1字の名は比べない");
});

ok("送った人: 竹内さん＝takeuchi かつ確かさ sure・竹内さんで確かでない＝unknown・ほかの名＝employee・名が無い＝unknown", () => {
  assert.deepEqual([writerOf("takeuchi", "sure"), writerOf("takeuchi", "guess"), writerOf("staff_a", null), writerOf(null, "sure"), writerOf(" ", "sure")], ["takeuchi", "unknown", "employee", "unknown", "unknown"]);
});

const U = (o: Partial<UsageRow> = {}): UsageRow => ({ conversation_id: "0123456789abcdef", created_at: "2026-12-20T03:00:00.000Z", line_message_id: "m1", generated_text: "お送り頂きました物件1件につきまして", was_edited: false, property_names: ["サンプル館"], ...o });
ok("押下1つの1件: 送った通があればそれ・無ければ直さずに送った時だけ生成の文（直した・分からない時は読めない）・会話は頭8字だけ", () => {
  const a = caseOf(U(), { text: "お送り頂きましたサンプル館101につきまして", staff_writer: "takeuchi", staff_writer_confidence: "sure" });
  assert.deepEqual(a, { conv8: "01234567", at: "2026-12-20T03:00:00.000Z", writer: "takeuchi", sentType: "名前", sentFrom: "message", genType: "件数", nameMatchesPress: true, wasEdited: false, preface: false });
  const g = caseOf(U(), null);
  assert.deepEqual([g.sentFrom, g.sentType, g.writer, g.nameMatchesPress], ["generated", "件数", "unknown", null]);
  assert.deepEqual([caseOf(U({ was_edited: true }), null).sentFrom, caseOf(U({ was_edited: true }), null).sentType], ["none", "読めない"]);
  assert.deepEqual([caseOf(U({ was_edited: null }), null).sentFrom, caseOf(U({ generated_text: "  " }), null).genType], ["none", null]);
  assert.equal(caseOf(U(), { text: "テストさんお待たせ致しました！！\nお送り頂きました物件1件につきまして", staff_writer: "staff_a", staff_writer_confidence: null }).preface, true);
});

ok("数え: 送った人×12/26（JST 0時）の前後・区切りちょうどは後・生成と同じ型・名前の合い・直した・生成の文で代えた・前置き", () => {
  const c = (o: Partial<AuditCase>): AuditCase => ({ conv8: "01234567", at: "2026-12-20T03:00:00.000Z", writer: "takeuchi", sentType: "名前", sentFrom: "message", genType: "名前", nameMatchesPress: true, wasEdited: false, preface: false, ...o });
  const t = tallyCases([
    c({}), c({ sentType: "件数", genType: "名前", nameMatchesPress: null, wasEdited: true, preface: true }), c({ sentType: "読めない", genType: "名前", nameMatchesPress: null, wasEdited: null }),
    c({ at: CM_UNAVAIL_PCT_START, sentFrom: "generated" }), c({ writer: "employee", nameMatchesPress: false }),
  ]);
  assert.deepEqual(Object.keys(t).sort(), ["employee|前", "takeuchi|前", "takeuchi|後"]);
  const a = t["takeuchi|前"];
  assert.deepEqual([a.n, a.byType["名前"], a.byType["件数"], a.byType["読めない"], a.sameAsGen, a.withGen, a.nameMatchesPress, a.nameWithPress, a.edited, a.editedKnown, a.fromGenerated, a.preface], [3, 1, 1, 1, 1, 2, 1, 1, 1, 2, 0, 1]);
  assert.deepEqual([t["takeuchi|後"].n, t["takeuchi|後"].fromGenerated], [1, 1]);
  assert.deepEqual([t["employee|前"].nameMatchesPress, t["employee|前"].nameWithPress], [0, 1]);
});

ok("判断の材料: 竹内さんの前の通で読める物 3未満＝数が足りない・名前が過半数＝名前から始まる・名前 0＝名前から始まらない・ほかは割れ", () => {
  const c = (sentType: AuditCase["sentType"], writer: AuditCase["writer"] = "takeuchi"): AuditCase => ({ conv8: "01234567", at: "2026-12-20T03:00:00.000Z", writer, sentType, sentFrom: "message", genType: null, nameMatchesPress: null, wasEdited: null, preface: false });
  assert.equal(verdictOfTally(tallyCases([c("名前"), c("名前"), c("読めない"), c("名前", "employee")])).verdict, "数が足りない");
  assert.equal(verdictOfTally({}).verdict, "数が足りない");
  const yes = verdictOfTally(tallyCases([c("名前"), c("名前"), c("件数")]));
  assert.equal(yes.verdict, "名前から始まる"); assert.ok(yes.why.includes("名前 2・ほか 1（件数 1）"), yes.why);
  assert.equal(verdictOfTally(tallyCases([c("件数"), c("物件（名前なし）"), c("お詫びから")])).verdict, "名前から始まらない");
  assert.equal(verdictOfTally(tallyCases([c("名前"), c("件数"), c("物件（名前なし）"), c("名前（お送り頂きました無し）")])).verdict, "割れ");
});

console.log(`cm-unavail-opening-audit: ${n} ok`);
