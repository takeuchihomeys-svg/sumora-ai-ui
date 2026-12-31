// PAIR_BRAIN_FIRST_WIDE（往復の型の上書きの多い6型も、ブレインの方向を主・型は参考に）のテスト
// 実行: npx tsx app/lib/__tests__/pair-brain-first-wide.test.ts
// 実物（名前・物件名は伏せた）: 2026-12-21 W1 の台本 find-offtarget-drafts（本番30日）で見つけた「型がブレインの方向を上書きして新たにピックアップを書かせた番」
//   3bc32fb5 12/09 PS_POSITIVE「こちら見積も見たいです！」→ ブレインは御見積の約束・下書きは「新たにピックアップ」
//   58ae93f3 12/09 PS_QUESTION「ここって空いてますか？？」→ ブレインは募集状況の確認・下書きは「新たにピックアップ」
//   af78236a 12/11 ANY_CONDITION_CHANGE「〇〇で、駐車場ひとつ借りたいです」→ ブレインは資料の駐車場の空きを答え確認を添える・下書きは駐車場付きで新たにピックアップ
import assert from "node:assert/strict";
import {
  analyzeSubstance, classifyLastStaffTurn, classifyCustomerResponse, resolveTurnPair, mergeBrainEvidence,
  toBrainMessageLocal, toBrainConversationScope, detectCellConflicts, buildPairDirection, buildTurnPairNote, pairBrainFirstApplies,
  PAIR_BRAIN_FIRST_WIDE_CELLS,
} from "../reply-context";
import type { CustomerResponse } from "../reply-context";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${name}`); };

type StaffKind = ReturnType<typeof classifyLastStaffTurn>["kind"];
type CustKind = ReturnType<typeof classifyCustomerResponse>["kind"];
const build = (staffText: string, staffKind: StaffKind, cust: string, custKind: CustKind, brainDir: string) => {
  const BM: Record<string, unknown> = { reply_direction: brainDir, avoid_topics: [], customer_questions: [] };
  const staff = { ...classifyLastStaffTurn(staffText, {}), kind: staffKind };
  const local = toBrainMessageLocal(BM), strategy = toBrainConversationScope(BM);
  const sub = mergeBrainEvidence(analyzeSubstance(cust, undefined, { staffAskedQuestion: false }), local, true);
  // 本番の分け（LLM・ブレイン）は試験では再現しないので、実物の型になる分けを渡す
  const customer = { ...classifyCustomerResponse(sub, staff, { brain: local }), kind: custKind } as CustomerResponse;
  const pair = resolveTurnPair(staff, customer, sub, staffText, {});
  pair.conflicts = detectCellConflicts(pair, strategy, true);
  return { pair, strategy };
};

const SENT = "〇〇さんお世話になっております！！\n〇〇さんにオススメのお部屋をピックアップさせて頂きました😊！！\n気になるお部屋ございましたらお気軽にご連絡下さい！！";
const CHECKED = "〇〇さんお世話になっております！！\n〇〇の募集状況確認させて頂きましたところ、現在も募集中とのことです😊！！";
const CASES = [
  { id: "3bc32fb5", rule: "PS_POSITIVE", staff: SENT, staffKind: "property_send" as StaffKind, cust: "こちら見積も見たいです！", custKind: "positive" as CustKind,
    brain: "〇〇さんが送ってきた物件の初期費用・御見積を頼まれている。最大限割引した初期費用の御見積書を作成しお送りすると約束する返信にする（金額は書かない・募集状況は御見積書と一緒に確かめる）" },
  { id: "58ae93f3", rule: "PS_QUESTION", staff: SENT, staffKind: "property_send" as StaffKind, cust: "ここって空いてますか？？\n〇〇 7階 https://suumo.jp/chintai/bc_000/", custKind: "question" as CustKind,
    brain: "〇〇さんが送ってきた物件の募集状況を確認し、最大限割引した初期費用の御見積書と両方お送りすると約束する返信にする（結果・金額は書かない）" },
  { id: "af78236a", rule: "ANY_CONDITION_CHANGE", staff: CHECKED, staffKind: "check_result" as StaffKind, cust: "〇〇で、駐車場ひとつ借りたいです", custKind: "condition_change" as CustKind,
    brain: "資料の駐車場空き1台・月3,850円をお伝えし、101号室の募集状況を確認してご連絡する旨を添える" },
];

t("名簿: PAIR_BRAIN_FIRST_WIDE は既定 off・6型", () => {
  assert.ok(STAGED_SWITCHES.some((s) => s.name === "PAIR_BRAIN_FIRST_WIDE" && s.defaultStage.kind === "off"));
  assert.deepEqual([...PAIR_BRAIN_FIRST_WIDE_CELLS].sort(), ["ANY_CONDITION_CHANGE", "ANY_QUESTION", "PD_CONDITION_CHANGE", "PS_CONDITION_CHANGE", "PS_POSITIVE", "PS_QUESTION"]);
});

t("スイッチ: WIDE off は今まで通り・WIDE on は6型だけ・PAIR_BRAIN_FIRST（CR_ANY）の答えは変えない", () => {
  for (const c of PAIR_BRAIN_FIRST_WIDE_CELLS) {
    assert.equal(pairBrainFirstApplies(c, {}), false, c);
    assert.equal(pairBrainFirstApplies(c, { PAIR_BRAIN_FIRST: "on" }), false, `${c}: PAIR_BRAIN_FIRST だけでは入らない`);
    assert.equal(pairBrainFirstApplies(c, { PAIR_BRAIN_FIRST_WIDE: "on" }), true, c);
  }
  assert.equal(pairBrainFirstApplies("CR_ANY", { PAIR_BRAIN_FIRST_WIDE: "on" }), false, "WIDE は CR_ANY を入れない");
  assert.equal(pairBrainFirstApplies("CR_ANY", { PAIR_BRAIN_FIRST: "on" }), true);
  assert.equal(pairBrainFirstApplies("PS_PICKUP_THANKS", { PAIR_BRAIN_FIRST_WIDE: "on" }), false, "6型の外は入らない");
  assert.equal(pairBrainFirstApplies(null, { PAIR_BRAIN_FIRST_WIDE: "on" }), false);
});

for (const c of CASES) {
  t(`${c.id}: 型は ${c.rule}`, () => {
    const { pair } = build(c.staff, c.staffKind, c.cust, c.custKind, c.brain);
    assert.equal(pair.ruleId, c.rule);
  });
  t(`${c.id}: off は型が先頭・ブレインは末尾の参考（今まで通り）`, () => {
    const { pair, strategy } = build(c.staff, c.staffKind, c.cust, c.custKind, c.brain);
    const on = pairBrainFirstApplies(pair.ruleId, {});
    assert.equal(on, false);
    const d = buildPairDirection(pair, { brainReplyDirection: c.brain, brainFresh: true, strategy, brainFirst: on })!;
    assert.ok(!d.startsWith("ブレインの方向"), d.slice(0, 60));
    assert.ok(d.endsWith(`brain方向性（参考）:「${c.brain}」`));
  });
  t(`${c.id}: WIDE on はブレインの方向が先頭・型は参考・禁止は残る（方向と往復文脈の両方）`, () => {
    const { pair, strategy } = build(c.staff, c.staffKind, c.cust, c.custKind, c.brain);
    const on = pairBrainFirstApplies(pair.ruleId, { PAIR_BRAIN_FIRST_WIDE: "on" });
    assert.equal(on, true);
    const d = buildPairDirection(pair, { brainReplyDirection: c.brain, brainFresh: true, strategy, brainFirst: on })!;
    assert.ok(d.startsWith(`ブレインの方向（主・この番の本質）:「${c.brain}」`), d.slice(0, 80));
    const iBrain = d.indexOf(c.brain), iRef = d.indexOf("場面の型（参考");
    assert.ok(iBrain >= 0 && iRef > iBrain, "ブレイン → 型（参考）の順");
    assert.ok(d.includes("禁止: "));
    const note = buildTurnPairNote(pair, c.cust, "〇〇", { strategy, brainFresh: true, brainFirst: on, brainDir: c.brain } as Parameters<typeof buildTurnPairNote>[3]);
    const iRole = note.indexOf("この返信の役割（ブレインの方向が主）"), iType = note.indexOf("場面の型（参考");
    assert.ok(iRole >= 0 && iType > iRole, note.slice(0, 300));
    assert.ok(!note.includes("必須要素（それぞれ本文で1文以上"), "型の必須要素は渡さない");
  });
}

t("WIDE on でもブレインの方向が古い・無い番は今まで通り", () => {
  const c = CASES[0];
  const { pair, strategy } = build(c.staff, c.staffKind, c.cust, c.custKind, c.brain);
  assert.equal(buildPairDirection(pair, { brainReplyDirection: c.brain, brainFresh: false, strategy, brainFirst: true }), buildPairDirection(pair, { brainReplyDirection: c.brain, brainFresh: false, strategy }));
  assert.equal(buildPairDirection(pair, { brainReplyDirection: null, brainFresh: true, strategy, brainFirst: true }), buildPairDirection(pair, { brainReplyDirection: null, brainFresh: true, strategy }));
});

console.log(`\npair-brain-first-wide: ${n} pass`);
