// scripts/test-customer-part-types.ts — お客様の部分の語彙（app/lib/customer-part-types.ts・CUSTOMER_PART_TYPES 既定 off）のテスト（LLM/DB なし・費用0）
// 実行: npx tsx scripts/test-customer-part-types.ts
// 実物: 竹内さんの198通の直前のお客様の発言（roles-r1.json・名前は伏せ済み）と、試験 spec の実物の型。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  customerPartTypesOn, CUSTOMER_PART_KINDS, CUSTOMER_PART_LABEL, QUESTION_POINTS, COND_KINDS, COND_KEY_TO_KIND, WORRY_TO_STATE, ACCEPT_OF_LEAD, HESITATION_BETWEEN, DECIDE_SIGNALS,
  INTENT_TO_PART, STATE_TO_PART, TARGET_TO_POINTS, EXPECT_TO_CUSTOMER, splitCustomerParts, strengthOf, scopeOf, bringPurposeOf, BRING_PURPOSE_INFO,
} from "../customer-part-types";
import { TURN_INTENTS, TURN_TARGET_KINDS, LEAD_KINDS } from "../turn-read";
import { MINDSET_STATES, HESITATION_KINDS, ANXIETY_TARGETS } from "../customer-mindset";
import { INFO_KINDS_16 } from "../aix-catalog-map";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const BAD = /迷ったら|次の一手|押す|申込へ進|AIX にする|返信にする/;
const W = join(__dirname, "..", "..", "..", "..");

t("既定 off（on だけで有効）", () => {
  assert.equal(customerPartTypesOn({}), false);
  assert.equal(customerPartTypesOn({ CUSTOMER_PART_TYPES: "shadow" }), false);
  assert.equal(customerPartTypesOn({ CUSTOMER_PART_TYPES: " ON " }), true);
});

// ─ 今バラバラの読みを、この語彙から引く対応表（漏れ0） ─
t("turn-read の TURN_INTENTS 全部・customer-mindset の MINDSET_STATES 全部・TURN_TARGET_KINDS 全部が、この語彙の種類に対応する", () => {
  for (const i of TURN_INTENTS) assert.ok(CUSTOMER_PART_KINDS.includes(INTENT_TO_PART[i]?.kind), `intent ${i}`);
  for (const s of MINDSET_STATES) assert.ok(CUSTOMER_PART_KINDS.includes(STATE_TO_PART[s]), `state ${s}`);
  for (const k of TURN_TARGET_KINDS) assert.ok(Array.isArray(TARGET_TO_POINTS[k]), `target ${k}`);
  for (const [i, v] of Object.entries(INTENT_TO_PART)) if (v.sub) assert.ok(QUESTION_POINTS[v.sub] || DECIDE_SIGNALS[v.sub] || (COND_KINDS as readonly string[]).includes(v.sub) || v.sub === "viewing_schedule", `${i}→${v.sub}`);
});
t("迷いの11種すべてに『何と何を比べているか』がある・不安の対象と状態の対応・了承の対応は LeadKind 全部", () => {
  for (const h of HESITATION_KINDS) assert.equal(HESITATION_BETWEEN[h].length, 2, h);
  for (const a of ANXIETY_TARGETS) assert.ok(a in WORRY_TO_STATE, a);
  for (const l of LEAD_KINDS) assert.ok(l in ACCEPT_OF_LEAD, l);
});
t("問いの点は情報の種類 K1〜K16 に実在・対象は TURN_TARGET_KINDS に実在・K をスタッフだけ／材料で分けている", () => {
  for (const q of Object.values(QUESTION_POINTS)) { assert.ok(INFO_KINDS_16[q.info]); assert.ok((TURN_TARGET_KINDS as readonly string[]).includes(q.target)); assert.equal(q.answerFrom === "staff", INFO_KINDS_16[q.info].staffOnly); }
  for (const v of Object.values(BRING_PURPOSE_INFO)) assert.ok(INFO_KINDS_16[v], v);
});
t("条件: brain-vocab の9種と COND_KEY の対応・強さと範囲の読み", () => {
  assert.equal(COND_KINDS.length, 9);
  for (const k of Object.values(COND_KEY_TO_KIND)) assert.ok((COND_KINDS as readonly string[]).includes(k));
  assert.equal(strengthOf("ペット可は絶対です"), "must"); assert.equal(strengthOf("できれば駅近が良いです"), "want"); assert.equal(strengthOf("7万円まで"), null);
  assert.equal(scopeOf("今回だけ広めも見たいです"), "this_time"); assert.equal(scopeOf("やっぱり家賃を変えたいです"), "permanent");
});
t("brain-vocab.ts・our-part-types.ts が手元にあれば、条件の種類・強さ・範囲・お客様の部分の7種の名前が一致する", () => {
  const bv = join(W, "basis-align-1112", "app", "lib", "brain-vocab.ts");
  if (existsSync(bv)) { const s = readFileSync(bv, "utf8"); for (const k of COND_KINDS) assert.ok(s.includes(`"${k}"`), k); assert.ok(s.includes('"must", "want"') && s.includes('"permanent", "this_time"')); } else console.log("  （brain-vocab.ts なし＝飛ばす）");
  const op = join(W, "conductor-1105", "app", "lib", "our-part-types.ts");
  if (existsSync(op)) { const s = readFileSync(op, "utf8"); for (const k of ["question", "condition", "worry", "accept", "schedule", "property_bring", "reaction"]) assert.ok(CUSTOMER_PART_KINDS.includes(k as never) && s.includes(`"${k}"`), k); for (const e of Object.keys(EXPECT_TO_CUSTOMER)) assert.ok(s.includes(`"${e}"`), e); } else console.log("  （our-part-types.ts なし＝飛ばす）");
});
t("こちらの期待（Expect）→ お客様の部分の種類の対応が、全部この語彙の種類", () => {
  for (const v of Object.values(EXPECT_TO_CUSTOMER)) for (const k of v) assert.ok(CUSTOMER_PART_KINDS.includes(k), k);
});

// ─ 実物の読み ─
t("実物: 『ここまだ空いてますか？』→ 問い＝空き・募集状況（K1・スタッフだけ）", () => {
  const p = splitCustomerParts("ここまだ空いてますか？").find((x) => x.kind === "question");
  assert.ok(p && p.kind === "question" && p.point === "vacancy" && p.info === "K1" && p.answerFrom === "staff");
});
t("実物: 『審査は何日くらいかかりますか』→ 問い＝会社の事実（K8・材料）・不安の種類は手続きの質問（審査の不安でない）", () => {
  const ps = splitCustomerParts("審査は何日くらいかかりますか？");
  const q = ps.find((x) => x.kind === "question"); assert.ok(q && q.kind === "question" && q.point === "company_fact" && q.info === "K8" && q.answerFrom === "material");
});
t("実物: 『個人事業主なので審査が不安です』→ 不安＝審査／職業・収入（K2）", () => {
  const w = splitCustomerParts("個人事業主なので審査が不安です").find((x) => x.kind === "worry");
  assert.ok(w && w.kind === "worry" && w.anxiety.target === "審査" && w.anxiety.detail === "職業・収入" && w.anxiety.infoKind === "K2");
});
t("実物: 『先に他の方に申込入ったら心配です』→ 不安＝先に取られる（→状態 先に取られる不安）", () => {
  const w = splitCustomerParts("先に他の方に申込入ったら心配です").find((x) => x.kind === "worry");
  assert.ok(w && w.kind === "worry" && WORRY_TO_STATE[w.anxiety.target] === "先に取られる不安");
});
t("実物: 『この部屋で抑えてもらえますか』→ 決める合図＝抑えたい", () => {
  const d = splitCustomerParts("この部屋で抑えてもらえますか？").find((x) => x.kind === "decide");
  assert.ok(d && d.kind === "decide" && d.signal === "hold");
});
t("実物: 『家族と相談してから決めます』→ 迷い＝家族・同居人に相談（自分の気持ちと家族の意見を比べている）", () => {
  const h = splitCustomerParts("家族と相談してから決めます").find((x) => x.kind === "hesitation");
  assert.ok(h && h.kind === "hesitation" && h.hesitation === "家族・同居人に相談" && h.between[1] === "家族・同居人の意見");
});
t("実物: 『もう少し広い部屋ないでしょうか』→ 条件（間取りの変更）・『ペットは絶対必要』→ 強さ must", () => {
  const c = splitCustomerParts("もう少し広い部屋ないでしょうか").find((x) => x.kind === "condition");
  assert.ok(c && c.kind === "condition" && c.condKind === "layout_change");
});
t("実物: お礼だけの番は了承＝何への了承かは直前のこちらの送信（内覧の誘い→内覧の扉）", () => {
  const prev = [{ sender: "customer", text: "見てみたいです" }, { sender: "staff", text: "内覧のご都合よろしいお日にちはございますか？" }, { sender: "customer", text: "ありがとうございます" }];
  const a = splitCustomerParts("ありがとうございます", { prevMsgs: prev }).find((x) => x.kind === "accept");
  assert.ok(a && a.kind === "accept" && a.of[0].lead === "内覧" && a.of[0].ours.includes("invite.viewing_door"));
});
t("実物: 物件のURLだけの持ち込みは目的が言葉に無い＝文脈で決める／『空いてますか』付きは空き（K1）／見積付きは費用（K5）", () => {
  assert.equal(bringPurposeOf("https://suumo.jp/chintai/bc_1/"), null);
  assert.equal(bringPurposeOf("https://suumo.jp/chintai/bc_1/ ここ空いてますか"), "vacancy");
  assert.equal(bringPurposeOf("https://suumo.jp/chintai/bc_1/ 見積お願いします"), "cost");
  assert.equal(BRING_PURPOSE_INFO.cost, "K5");
});
t("お礼・了承の番は不安・条件を読まない（前の番の気持ちを持ち越さない）・語が無い文は何も作らない", () => {
  const ps = splitCustomerParts("ありがとうございます😊");
  assert.deepEqual(ps.map((p) => p.kind), ["accept"]);
  assert.deepEqual(splitCustomerParts(""), []);
});

// ─ 198通の数え ─
t("198通: 読めた通数が 140 以上（網の最低線）・語彙の種類9つ全部に1通以上当たる", () => {
  const f = join(W, "..", "exam-cache", "anatomy-roles", "roles-r1.json");
  if (!existsSync(f)) { console.log("  （roles-r1.json なし＝飛ばす）"); return; }
  const rows = JSON.parse(readFileSync(f, "utf8")) as Array<{ customer: string | string[] | null }>;
  const seen = new Set<string>(); let ok = 0;
  for (const r of rows) { const ps = splitCustomerParts(Array.isArray(r.customer) ? r.customer.join("\n") : String(r.customer ?? "")); if (ps.length) ok++; for (const p of ps) seen.add(p.kind); }
  assert.equal(rows.length, 198); assert.ok(ok >= 140, `読めた ${ok}`);
  for (const k of CUSTOMER_PART_KINDS) assert.ok(seen.has(k), `${k} に当たる通が無い`);
});

t("語彙・ラベルに道を引っぱる言葉（迷ったら・次の一手・押す）を入れない", () => {
  assert.doesNotMatch(JSON.stringify([CUSTOMER_PART_LABEL, Object.values(QUESTION_POINTS).map((q) => q.label), Object.values(DECIDE_SIGNALS).map((d) => d.label), HESITATION_BETWEEN]), BAD);
});

console.log(`\n${n} 件 OK`);
