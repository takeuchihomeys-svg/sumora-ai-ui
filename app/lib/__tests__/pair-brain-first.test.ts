// PAIR_BRAIN_FIRST（往復の型を参考に下げ、ブレインの方向を主に）のテスト。実物は はたけ 54f412ce 12/10 07:07Z（名前・物件名は伏せた）
// 実行: npx tsx app/lib/__tests__/pair-brain-first.test.ts
import assert from "node:assert/strict";
import {
  analyzeSubstance, classifyLastStaffTurn, classifyCustomerResponse, resolveTurnPair, mergeBrainEvidence,
  toBrainMessageLocal, toBrainConversationScope, detectCellConflicts, buildPairDirection, buildTurnPairNote, pairBrainFirstApplies,
} from "../reply-context";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${name}`); };

const STAFF = "〇〇さんお世話になっております！！\n〇〇最短のご入居日について管理会社に確認しましたところ\n最短で12月下旬にご入居出来る予定となります！！\n\n〇〇さんよろしければお申込みしお部屋を抑えてから審査をかけた状態でご内覧もできます😊！！\n一度お申込みはいかがでしょうか！！";
const CUST = "1月からで入居しようと思います。";
const BRAIN_DIR = "お客様の1月入居のご希望を受け止め、1月ご入居で進めるために管理会社へ確認し、お客様のご都合に合わせて内覧の段取りをご案内する流れにする";
const BM: Record<string, unknown> = { reply_direction: BRAIN_DIR, avoid_topics: [], customer_questions: [] };

const build = () => {
  // 本番の番は check_result（LLM の分け）。正規表現だと申込打診に寄るので、ここは本番と同じ分けを渡す
  const staff = { ...classifyLastStaffTurn(STAFF, {}), kind: "check_result" as ReturnType<typeof classifyLastStaffTurn>["kind"], evidence: "確認しましたところ" };
  const local = toBrainMessageLocal(BM), strategy = toBrainConversationScope(BM);
  const sub = mergeBrainEvidence(analyzeSubstance(CUST, undefined, { staffAskedQuestion: staff.kind === "question_to_customer" }), local, true);
  const customer = classifyCustomerResponse(sub, staff, { brain: local });
  const pair = resolveTurnPair(staff, customer, sub, STAFF, {});
  pair.conflicts = detectCellConflicts(pair, strategy, true);
  return { pair, strategy };
};

t("スイッチは既定 off・on でも名簿にないセルは効かない", () => {
  assert.equal(pairBrainFirstApplies("CR_ANY", {}), false);
  assert.equal(pairBrainFirstApplies("CR_ANY", { PAIR_BRAIN_FIRST: "on" }), true);
  assert.equal(pairBrainFirstApplies("ANY_QUESTION", { PAIR_BRAIN_FIRST: "on" }), false);
  assert.equal(pairBrainFirstApplies("ANY_QUESTION", { PAIR_BRAIN_FIRST: "on", PAIR_BRAIN_FIRST_CELLS: "CR_ANY,ANY_QUESTION" }), true);
  assert.equal(pairBrainFirstApplies(null, { PAIR_BRAIN_FIRST: "on" }), false);
});

t("54f412ce: off は今まで通り（セルの「次の一手を1つだけ」が先頭・ブレインは末尾の参考）", () => {
  const { pair, strategy } = build();
  assert.equal(pair.ruleId, "CR_ANY");
  const d = buildPairDirection(pair, { brainReplyDirection: BRAIN_DIR, brainFresh: true, strategy })!;
  assert.ok(d.startsWith("我々が募集状況・確認の結果を報告した直後の返し"));
  assert.ok(d.includes("次の一手を1つだけ"));
  assert.ok(d.endsWith(`brain方向性（参考）:「${BRAIN_DIR}」`));
});

t("54f412ce: on はブレインの方向が先頭・手を絞らない・セルの禁止（具体的な候補日時）は残る", () => {
  const { pair, strategy } = build();
  const d = buildPairDirection(pair, { brainReplyDirection: BRAIN_DIR, brainFresh: true, strategy, brainFirst: true })!;
  assert.ok(d.startsWith(`ブレインの方向（主・この番の本質）:「${BRAIN_DIR}」`));
  assert.ok(d.includes("1つに絞らず"));
  assert.ok(d.indexOf("内覧の段取り") < d.indexOf("次の一手を1つだけ"));
  assert.ok(d.includes("禁止: 募集状況の再確認宣言（報告済み）／具体的な候補日時の提示（AIX 専用）"));
});

t("on でもブレインの方向が古い・無い番は今まで通り", () => {
  const { pair, strategy } = build();
  const off = buildPairDirection(pair, { brainReplyDirection: BRAIN_DIR, brainFresh: true, strategy });
  assert.equal(buildPairDirection(pair, { brainReplyDirection: BRAIN_DIR, brainFresh: false, strategy, brainFirst: true }), buildPairDirection(pair, { brainReplyDirection: BRAIN_DIR, brainFresh: false, strategy }));
  assert.equal(buildPairDirection(pair, { brainReplyDirection: null, brainFresh: true, strategy, brainFirst: true }), buildPairDirection(pair, { brainReplyDirection: null, brainFresh: true, strategy }));
  assert.ok(off);
});

t("往復の注記: on は役割の主がブレイン・必須要素の「1つだけ」を渡さない・禁止は残る／off は今まで通り", () => {
  const { pair, strategy } = build();
  const on = buildTurnPairNote(pair, CUST, "〇〇", { strategy, brainFresh: true, brainFirst: true, brainDir: BRAIN_DIR });
  assert.ok(on.includes(`この返信の役割（ブレインの方向が主）: 「${BRAIN_DIR}」`));
  assert.ok(!on.includes("必須要素（それぞれ本文で1文以上"));
  assert.ok(on.includes("具体的な候補日時の提示（AIX 専用）"));
  const off = buildTurnPairNote(pair, CUST, "〇〇", { strategy, brainFresh: true });
  assert.ok(off.includes("- → この返信の役割: 我々が募集状況・確認の結果を報告した直後の返し"));
  assert.equal(buildTurnPairNote(pair, CUST, "〇〇", { strategy, brainFresh: true, brainFirst: false, brainDir: BRAIN_DIR }), off);
});

console.log(`pair-brain-first: ${n} ok`);
