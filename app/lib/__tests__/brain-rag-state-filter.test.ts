// 節約②: ナレッジ検索の段階の違う行を落とす（2026-10-27）のテスト
// 実行: npx tsx app/lib/__tests__/brain-rag-state-filter.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { filterKnowledgeByState, brainRagStateFilterOn, brainRagKnowledgeFetch60On, knowledgeFetchCountFor, knowledgeFetchCountOf } from "../brain-rag-state-filter";
import { runWithSwitchStage, type SwitchStageCtx } from "../switch-stage";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${JSON.stringify(d)}`); } };
const rows = [
  { id: 1, conversation_state: "proposing" }, { id: 2, conversation_state: "applying" }, { id: 3, conversation_state: "感謝返し" },
  { id: 4, conversation_state: null }, { id: 5, conversation_state: "viewing" }, { id: 6, conversation_state: "aix_property_send" }, { id: 7, conversation_state: "proposing" },
];
const got = filterKnowledgeByState(rows, "proposing", 4).map((r) => r.id);
t("状態の名前が違う行を落とし、TPO・AIX の種類・空の行は残す・順は保つ・k 件", JSON.stringify(got) === JSON.stringify([1, 3, 4, 6]), got);
t("今の状態が分からない時は落とさない", filterKnowledgeByState(rows, null, 10).length === 7);
t("既定 on（2026-11-15）・off で戻す", brainRagStateFilterOn({}) && brainRagStateFilterOn({ BRAIN_RAG_STATE_FILTER: "on" }) && !brainRagStateFilterOn({ BRAIN_RAG_STATE_FILTER: "off" }));
// 2026-12-31 7時台 作業員W1（台帳 #2092 ②・統括役の条件 (a)(b)）: ナレッジの引く数の表。引く数のスイッチ off の4通りは brain-core の前の式と同じ数・on で変わるのは絞り on の今の発言の層だけ
{
  const before = (filterOn: boolean, fresh: boolean) => (filterOn ? (fresh ? 30 : 60) : (fresh ? 12 : 30)); // brain-core の前の式（2510行）の写し
  const onWant = (filterOn: boolean, fresh: boolean) => (filterOn && fresh ? 60 : before(filterOn, fresh));
  const name = (filterOn: boolean, fresh: boolean) => `絞り ${filterOn ? "on" : "off"}・${fresh ? "今の発言" : "戦略"}の層`;
  const combos: Array<[boolean, boolean]> = [[true, true], [true, false], [false, true], [false, false]];
  for (const [f, fr] of combos) t(`引く数 off: ${name(f, fr)}＝前の式と同じ ${before(f, fr)}`, knowledgeFetchCountFor(fr, f, false) === before(f, fr), knowledgeFetchCountFor(fr, f, false));
  for (const [f, fr] of combos) t(`引く数 on: ${name(f, fr)}＝${onWant(f, fr)}`, knowledgeFetchCountFor(fr, f, true) === onWant(f, fr), knowledgeFetchCountFor(fr, f, true));
  t("引く数 on で変わるのは1通りだけ（絞り on の今の発言の層 30→60）", combos.filter(([f, fr]) => knowledgeFetchCountFor(fr, f, true) !== knowledgeFetchCountFor(fr, f, false)).map(([f, fr]) => name(f, fr)).join() === name(true, true));
  t("スイッチの読み: 既定 off・on・off・_STAGE（brainRagExamplesOn と同じ型）", !brainRagKnowledgeFetch60On({}) && brainRagKnowledgeFetch60On({ BRAIN_RAG_KNOWLEDGE_FETCH60: "on" }) && !brainRagKnowledgeFetch60On({ BRAIN_RAG_KNOWLEDGE_FETCH60: "off" }) && brainRagKnowledgeFetch60On({ BRAIN_RAG_KNOWLEDGE_FETCH60_STAGE: "all" }) && !brainRagKnowledgeFetch60On({ BRAIN_RAG_KNOWLEDGE_FETCH60: "true" }));
  const envs: Array<[string, Record<string, string>, number, number]> = [
    ["env 空（本番の今＝絞り on・引く数 off）", {}, 30, 60],
    ["絞り off", { BRAIN_RAG_STATE_FILTER: "off" }, 12, 30],
    ["引く数 on", { BRAIN_RAG_KNOWLEDGE_FETCH60: "on" }, 60, 60],
    ["絞り off・引く数 on", { BRAIN_RAG_STATE_FILTER: "off", BRAIN_RAG_KNOWLEDGE_FETCH60: "on" }, 12, 30],
  ];
  for (const [what, env, fresh, comb] of envs) {
    const got: number[] = [knowledgeFetchCountOf(true, env), knowledgeFetchCountOf(false, env)];
    t(`env で読む: ${what}＝今の発言 ${fresh}・戦略 ${comb}`, got[0] === fresh && got[1] === comb, got);
  }
  const ctx = (stage: string): SwitchStageCtx => ({ conversationId: "conv-fetch60-test", overrides: [{ switch_name: "BRAIN_RAG_KNOWLEDGE_FETCH60", stage }], loadedAt: 0, fellBack: false });
  t("段の表の行が先（表 all＝60・表 off は env の on より先＝30）", runWithSwitchStage(ctx("all"), () => knowledgeFetchCountOf(true, {})) === 60 && runWithSwitchStage(ctx("off"), () => knowledgeFetchCountOf(true, { BRAIN_RAG_KNOWLEDGE_FETCH60: "on" })) === 30);
  // 源: brain-core は表を呼ぶ1か所だけ（前の三項は無い）・絞りの行の上位 12／30 は前のまま
  const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\s+/g, " ");
  t("源: brain-core の引く数は knowledgeFetchCountOf(isFreshLayer) の1か所", (bc.match(/knowledgeFetchCountOf\(/g) ?? []).length === 1 && bc.includes("match_count: knowledgeFetchCountOf(isFreshLayer), min_importance: 8,"));
  t("源: 前の三項の式は brain-core に無い", !bc.includes("(isFreshLayer ? 30 : 60) : (isFreshLayer ? 12 : 30)"));
  t("源: 絞りの行の上位 12／30 は前のまま", bc.includes("if (brainRagStateFilterOn()) ragKnowledgeRaw = filterKnowledgeByState(ragKnowledgeRaw, convStatus, isFreshLayer ? 12 : 30);"));
}
console.log(`\n${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
