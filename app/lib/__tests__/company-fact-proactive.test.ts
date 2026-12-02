// scripts/test-company-fact-proactive.ts — 先回りの会社の事実（app/lib/company-fact-proactive.ts・COMPANY_FACT_PROACTIVE 既定 off）のテスト（LLM/DB なし・費用0）
// 実行: npx tsx scripts/test-company-fact-proactive.ts
// 実物: 竹内さん 11/12 の例「この部屋かなり気に入っている・他にもあるかも・でも取られるのが不安」＋台帳の審査・費用の不安の型（名前は伏せ）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { companyFactProactiveEnabled, buildProactiveFactsNote, proactiveFactsFor, PROACTIVE_MAP, PROACTIVE_UNCONNECTED_TOPICS } from "../company-fact-proactive";
import { COMPANY_FACTS, matchCompanyFacts } from "../company-facts";
import { readAnxietyFine, FINE_TOPICS } from "../mindset-fresh-read";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const BAD = /迷ったら|次の一手|押す|申込へ進|背中|AIX にする|返信にする|してください/;

t("既定 off（on だけで有効）", () => {
  assert.equal(companyFactProactiveEnabled({}), false);
  assert.equal(companyFactProactiveEnabled({ COMPANY_FACT_PROACTIVE: "shadow" }), false);
  assert.equal(companyFactProactiveEnabled({ COMPANY_FACT_PROACTIVE: " ON " }), true);
});

t("off では brain-core の会社の事実の注記が今まで通り（足す式は off の時 空文字・前の式はそのまま）", () => {
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  // 2026-12-01 作業員A（今の main の上に作り直した形）: off の時は空文字を足すだけ（スイッチの確かめの後で読む）・印 company_fact_proactive
  assert.ok(src.includes('if (!cp.companyFactProactiveEnabled()) return ""; const n = cp.buildProactiveFactsNote(customerTextsForCompanyFacts([...typedMessages].reverse()), { account: convAccount }); if (n) companyFactProactiveMark = n.length; return n;'));
  assert.ok(src.includes('(await import("@/app/lib/guarantor-companies")).buildScreeningHistoryNote(customerTextsForCompanyFacts([...typedMessages].reverse()))'));
  assert.equal(src.split("buildProactiveFactsNote").length - 1, 1); // 呼び出しの1か所
  assert.ok(src.includes("if (companyFactProactiveMark) materialMarks.company_fact_proactive = companyFactProactiveMark;"));
});

// ─ 竹内さん 11/12 の実例 ─
t("実物: 『この部屋かなり気に入っている・他にもあるかも・でも取られるのが不安』→ キャンセル料と抑える事実（聞かれていないのに先回り）", () => {
  const text = "このお部屋かなり気に入ってます。でも他にもあるかもしれないし、先に他の方に申込入ったら心配です…";
  assert.deepEqual(matchCompanyFacts(text), []); // 聞いていない（ask に当たらない）
  const note = buildProactiveFactsNote([text], { account: "sumora" });
  assert.match(note, /先回りで使える会社の事実/);
  assert.match(note, /保証会社の審査が通過した後、オーナー審査に移るまではキャンセル料がかからない/);
  assert.match(note, /仮押さえ|お申込みで行う/);
  assert.doesNotMatch(note, BAD);
});
t("実物: 審査の不安（職業・収入）→ 審査の流れと2段（『通る』と言い切らない）", () => {
  const note = buildProactiveFactsNote(["個人事業主なので審査が不安です"], { account: "sumora" });
  assert.match(note, /申込から入居までの流れ/);
  assert.match(note, /審査は2段/);
  assert.match(note, /通ると言い切らない/);
});
t("実物: 保証人がいない不安 → 連帯保証人のルール（保証会社の名前は言い切らない）", () => {
  const note = buildProactiveFactsNote(["保証人がいないのですが大丈夫でしょうか"], { account: "sumora" });
  assert.match(note, /連帯保証人/);
});
t("実物: 初期費用の不安 → ブランドで分けた最大限割引（スモラは2,980円＋前家賃・ギガ/イエヤスは別）・アカウント不明は渡さない", () => {
  const sum = buildProactiveFactsNote(["初期費用が高くて払えるか不安です"], { account: "sumora" });
  assert.match(sum, /2,980円＋前家賃/);
  assert.doesNotMatch(sum, /イエヤス割/);
  const unknown = buildProactiveFactsNote(["初期費用が高くて払えるか不安です"], { account: null });
  assert.doesNotMatch(unknown, /2,980円＋前家賃/); // アカウント不明ならブランド別の事実は渡さない
  assert.match(unknown, /全費用込み/); // ブランドを問わない事実は渡る
});

// ─ 渡さない物 ─
t("お客様が既に聞いている事実は重ねて渡さない（キャンセル料を聞いた＋取られる不安）", () => {
  const text = "キャンセル料はかかりますか？先に他の方に申込入ったら心配です";
  const asked = matchCompanyFacts(text).map((f) => f.id);
  assert.ok(asked.includes("cancel"));
  const note = buildProactiveFactsNote([text], { account: "sumora" });
  assert.ok(!note.includes("オーナー審査に移るまではキャンセル料がかからない") || note.includes("仮押さえ")); // cancel は渡さず hold_room は渡る
  assert.doesNotMatch(note, /キャンセル料として家賃1ヶ月分が必要[\s\S]*キャンセル料として家賃1ヶ月分が必要/);
});
t("質問の形（審査は何日かかりますか）は先回りでない＝何も足さない", () => {
  assert.equal(buildProactiveFactsNote(["審査は何日くらいかかりますか？"], { account: "sumora" }), "");
});
t("不安の語が無い番・お礼だけの番は何も足さない（関係ない会話には出さない）", () => {
  assert.equal(buildProactiveFactsNote(["ありがとうございます"], { account: "sumora" }), "");
  assert.equal(buildProactiveFactsNote(["明日の14時でお願いします"], { account: "sumora" }), "");
  assert.equal(buildProactiveFactsNote([], { account: "sumora" }), "");
});
t("物件の資料で答える不安（階・築・広さ・日当たり・設備・ペット駐車場・家族）は会社の事実につながらない", () => {
  for (const w of ["2階だと虫が入ってこないか心配です", "築年数が古いのが気になります", "狭くないか心配です"]) assert.equal(buildProactiveFactsNote([w], { account: "sumora" }), "", w);
  for (const k of PROACTIVE_UNCONNECTED_TOPICS) assert.ok((FINE_TOPICS as Record<string, string>)[k], k);
});

// ─ 表の整合 ─
t("表の事実 id が company-facts.ts に実在・1番につき最大3事実・『押す』の言葉を表の理由に書かない", () => {
  for (const r of PROACTIVE_MAP) { for (const id of r.facts) assert.ok(COMPANY_FACTS.some((f) => f.id === id), id); assert.doesNotMatch(r.why, /迷ったら|次の一手|押す/); }
  const anx = readAnxietyFine("初期費用が高くて不安・審査も心配・先に他の方に申込入ったら心配・入居日も間に合うか心配");
  assert.ok(proactiveFactsFor(anx, { account: "sumora" }).length <= 3);
});
t("事実の文は company-facts.ts の物をそのまま使う（二重に持たない）", () => {
  const f = COMPANY_FACTS.find((x) => x.id === "hold_room")!;
  const note = buildProactiveFactsNote(["他にもあるかもしれないけど先に他の人に申込入ったら心配"], { account: "sumora" });
  assert.ok(note.includes(f.fact.slice(0, 40)) || note.includes(COMPANY_FACTS.find((x) => x.id === "cancel")!.fact.slice(0, 40)));
});

console.log(`\n${n} 件 OK`);
