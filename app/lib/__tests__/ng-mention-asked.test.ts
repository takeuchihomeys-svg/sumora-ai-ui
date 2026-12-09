// 2026-12-10 作業員C: 最終チェックの提案禁止物件の名簿から聞かれた物件を外す（ng-mention-asked.ts）の試験。実物の文をそのまま使う
// 実行: npx tsx app/lib/__tests__/ng-mention-asked.test.ts
import { ngExcludeAsked, ngForFinalCheck, splitNgEntry, normBuildingName, ngExcludeAskedStagedOn } from "../ng-mention-asked";

let pass = 0, fail = 0;
function eq(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; } else { fail++; console.log(`✕ ${name}\n  got:  ${g}\n  want: ${w}`); }
}

// ギガ 54f412ce 12/9 の名簿（実物の一部）
const ngGiga = [
  "スプランディッド新大阪VII 1102", "スプランディッド新大阪VI 305", "プロムナードおおさかノール 205", "スプランディッド大阪EAST 202",
  "スプランディッド大阪ベイサイドDUE 405", "メイクス天王寺南 902", "スプランディッド大阪EAST 902", "スプランディッド大阪EAST",
];
const quoteGiga = "【お客様が引用した文】お送りさせて頂きましたお部屋の中でも特にスプランディッド大阪EAST 902号室が敷金礼金なしで初期費用を抑える事ができ・2026年10月築の新築";

// ① 引用で 902 を指した番: 大阪EAST 902 と建物ごとの行は外す・同じ建物の 202 は残す（聞いているのは 902 だけ）・他の建物は残す
{
  const r = ngExcludeAsked({ ng: ngGiga, customerText: "こちら\n最短の入居はいつが可能でしょうか？", quotedText: quoteGiga });
  eq("giga removed", r.removed, ["スプランディッド大阪EAST 902", "スプランディッド大阪EAST"]);
  eq("giga keeps 202 and others", r.ng.includes("スプランディッド大阪EAST 202") && r.ng.includes("メイクス天王寺南 902") && r.ng.includes("スプランディッド新大阪VII 1102"), true);
}
// ② 「新大阪」の部分一致で VII/VI を取り違えない（聞いた文に VII だけ）
{
  const r = ngExcludeAsked({ ng: ngGiga, customerText: "スプランディッド新大阪Ⅶの1102号室はいつ入居できますか？" });
  eq("roman numeral VII only", r.removed, ["スプランディッド新大阪VII 1102"]);
}
// ③ 7d5c6008 12/05「何号室ですか❓」: 名前は文に無い → current_property（ブレイン）で外す
{
  const r = ngExcludeAsked({ ng: ["ラ・フェスタ真田山 402", "メゾン北巽 201"], customerText: "何号室ですか❓", currentProperty: "ラ・フェスタ真田山" });
  eq("current_property", r.removed, ["ラ・フェスタ真田山 402"]);
}
// ④ 043502cc 11/13「ソルレヴェンテ北堀江Qの、1LDKの部屋に空きってないでしょうか」: 号室を言っていない → 建物の行は全部外す
{
  const r = ngExcludeAsked({ ng: ["ソルレヴェンテ北堀江Q 802", "ソルレヴェンテ北堀江Q 1005", "ワイズコート難波イースト 301"], customerText: "上記の件、承知しました。\n\nちなみに、ソルレヴェンテ北堀江Qの、1LDKの部屋に空きってないでしょうか" });
  eq("building no room", r.removed, ["ソルレヴェンテ北堀江Q 802", "ソルレヴェンテ北堀江Q 1005"]);
}
// ⑤ turn_contract の asks[].property
{
  const r = ngExcludeAsked({ ng: ["KSレジデンス上新庄 303", "エスリード新大阪 1201"], customerText: "こちらの初期費用など教えていただけますか？", askedProperties: ["KSレジデンス上新庄 303号室", null] });
  eq("asks property", r.removed, ["KSレジデンス上新庄 303"]);
}
// ⑥ 守り: 聞いていない物件は外さない（お礼だけ・他の物件の話）
{
  const r = ngExcludeAsked({ ng: ngGiga, customerText: "かしこまりました" });
  eq("ack keeps all", r.removed, []);
  const r2 = ngExcludeAsked({ ng: ngGiga, customerText: "他にも新しいお部屋ありますか？" });
  eq("other ask keeps all", r2.removed, []);
}
// ⑦ 守り: 同じ建物の別の号室だけを聞いた時、断られた号室の行は残す
{
  const r = ngExcludeAsked({ ng: ["スプランディッド大阪EAST 902", "スプランディッド大阪EAST 202"], customerText: "スプランディッド大阪EASTの202号室はどうですか？" });
  eq("other room keeps 902", r.removed, ["スプランディッド大阪EAST 202"]);
}
// ⑧ 金額・面積の数字を号室と読まない（「家賃 85000円」「55㎡」）
{
  const r = ngExcludeAsked({ ng: ["メゾンド・カクショ 0501"], customerText: "メゾンド・カクショって55㎡で85000円ですよね？" });
  eq("money not room", r.removed, ["メゾンド・カクショ 0501"]);
}
// 部品
eq("split", splitNgEntry("スプランディッド大阪EAST 902"), { name: "スプランディッド大阪EAST", room: "902" });
eq("split no room", splitNgEntry("スプランディッド大阪EAST"), { name: "スプランディッド大阪EAST", room: null });
eq("norm roman", normBuildingName("スプランディッド新大阪Ⅶ"), normBuildingName("スプランディッド新大阪VII"));
// スイッチ: 既定 off は名簿そのまま・on で狭める
eq("off default", ngExcludeAskedStagedOn({}), false);
eq("route off keeps", ngForFinalCheck(ngGiga, { customerText: "こちら\n最短の入居はいつが可能でしょうか？", quotedText: quoteGiga, env: {} }).length, ngGiga.length);
eq("route on narrows", ngForFinalCheck(ngGiga, { customerText: "こちら\n最短の入居はいつが可能でしょうか？", quotedText: quoteGiga, env: { FC_NG_EXCLUDE_ASKED: "on" } }).length, ngGiga.length - 2);
eq("route on brainMeta asks", ngForFinalCheck(["KSレジデンス上新庄 303"], { customerText: "初期費用など教えて", brainMeta: { turn_contract: { asks: [{ property: "KSレジデンス上新庄" }] } }, env: { FC_NG_EXCLUDE_ASKED: "on" } }), []);

console.log(`ng-mention-asked: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
