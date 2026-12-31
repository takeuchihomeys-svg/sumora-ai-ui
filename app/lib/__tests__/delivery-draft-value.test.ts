// 2026-12-31 統括役（#907・柱3・朝の1枚の連携の弱い所「使われていない: 答えに使う事実の出所 0/3」）: 下書きで探す値（draftValueOf）
//   事実の出所の value は出所の名前（会話・資料・会社の事実・一般）＝書き手の注記の［出所: …］に届いたかを見る値。下書きの語にはならないので、
//   その名前を下書きで探していた writer_link:field:fact_source:in_draft は 12/23〜12/31 の9日ほぼ 0%（入ったのは1番だけ）だった。
//   本番の実物4件（12/31 の72時間）を目で読むと、4件とも下書きは答えの中身を使っていた＝数え方のずれ。下書きでは答え（answer）の中身を探す。
// 実行: npx tsx app/lib/__tests__/delivery-draft-value.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DELIVERY_FIELDS, draftValueOf } from "../delivery-check";
import { inDraftOf } from "../../../scripts/lib/writer-field-metrics";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const field = (key: string) => DELIVERY_FIELDS.find((f) => f.key === key)!;
const fact = field("fact_source");

// ① 事実の出所: value は出所の名前・下書きで探す値は答えの中身
const meta1: Record<string, unknown> = { turn_contract: { asks: [{ quote: "初期費用はもっと下がりますか", route: "reply", basis: "company_fact", answer: "見積には可能な割引を最大限反映していると伝える" }] } };
ok("① value は出所の名前（会社の事実）", fact.value(meta1) === "会社の事実", fact.value(meta1));
ok("① 下書きで探す値は答えの中身", draftValueOf(fact, meta1) === "見積には可能な割引を最大限反映していると伝える", draftValueOf(fact, meta1));

// ② 前の数え（出所の名前を下書きで探す）は、答えを使った下書きでも入らない＝0% の訳。答えの中身を探せば入る
const draft1 = "お世話になっております！！ 初期費用を最大限割引した御見積書を作成いたします！！";
ok("② 出所の名前を探すと入らない（前の数え）", inDraftOf("fact_source", String(fact.value(meta1)), draft1) === false);
ok("② 答えの中身を探すと入る（今の数え）", inDraftOf("fact_source", String(draftValueOf(fact, meta1)), draft1) === true);
ok("② 答えを使っていない下書きは入らない", inDraftOf("fact_source", String(draftValueOf(fact, meta1)), "かしこまりました！！ 何卒よろしくお願い致します！！") === false);

// ③ 下書きで別の値を探す欄は事実の出所だけ。ほかの欄は value をそのまま探す（前と同じ数え）
const rich: Record<string, unknown> = {
  conductor_focus: { focus: "relation", why: "短い了承。受けて関係を続ける番", focus_sub: "了承" },
  turn_contract: { asks: [
    { quote: "空いていれば内覧したいです", route: "promise", basis: "staff", answer: "空室を確かめてから日程を出す" },
    { quote: "敷金はいくらですか", route: "reply", basis: "material", answer: "資料の敷金1ヶ月を伝える" },
  ] },
  our_side_note: "・開いている約束: 確認の約束「空室を確認させて頂きます」（2時間前）",
  latent_read: { feeling: { what: "審査に通るか不安" } },
  our_send_uptake: [{ hook: "hooked", point: "駅から近い" }],
  turn_aims: { turnAim: "内覧の日程を決める", midAim: "申込まで進める" },
};
const withDraftValue = DELIVERY_FIELDS.filter((f) => f.draftValue).map((f) => f.key);
ok("③ draftValue を持つ欄は事実の出所だけ（足す時はこの試験も直す）", JSON.stringify(withDraftValue) === JSON.stringify(["fact_source"]), withDraftValue);
for (const f of DELIVERY_FIELDS.filter((x) => !x.draftValue)) ok(`③ ${f.key}: 下書きで探す値は value と同じ`, draftValueOf(f, rich) === f.value(rich), { dv: draftValueOf(f, rich), v: f.value(rich) });

// ④ 依頼が2つ（1つ目は事実の出所でない）: 出所の名前も答えの中身も、同じ2つ目の依頼から読む
ok("④ value は2つ目の依頼の出所（資料）", fact.value(rich) === "資料", fact.value(rich));
ok("④ 下書きで探す値も2つ目の依頼の答え", draftValueOf(fact, rich) === "資料の敷金1ヶ月を伝える", draftValueOf(fact, rich));

// ⑤ 答えが空の依頼は数えない（value も下書きで探す値も無い）
const meta5: Record<string, unknown> = { turn_contract: { asks: [{ quote: "駐車場はありますか", route: "reply", basis: "material", answer: "" }] } };
ok("⑤ 答えが空なら value は無い", fact.value(meta5) === null, fact.value(meta5));
ok("⑤ 答えが空なら下書きで探す値も無い", draftValueOf(fact, meta5) === null, draftValueOf(fact, meta5));

// ⑥ 下書き・竹内さんの通に入ったかを数える台本2本は draftValueOf を通す（value をそのまま探す前の形に戻さない）
for (const rel of ["scripts/audit-writer-linkage.ts", "scripts/audit-writer-field-takeuchi.ts"]) {
  const src = readFileSync(join(__dirname, "../../..", rel), "utf8");
  ok(`⑥ ${rel}: draftValueOf を通す`, /draftValueOf\(f, /.test(src));
  ok(`⑥ ${rel}: value をそのまま探す前の形が無い`, !/inDraftOf\(f\.key, String\(v\),/.test(src));
}

console.log(`delivery-draft-value: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
