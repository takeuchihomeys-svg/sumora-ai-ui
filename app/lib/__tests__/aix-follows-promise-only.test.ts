// 2026-12-24 作業員W2（統括役の頼み・本物の外れの型E・KB be81beea・竹内さんの決め ce45f2ac）: aix-follows-contract ④ BRAIN_AIX_FOLLOWS_PROMISE_ONLY（既定 off）
//   見積書送る／物件確認した の AIX なのに、ブレイン自身の turn_contract の依頼は約束だけ（route=promise が1つ以上・route=aix が0）＝約束の返信に揃える。
//   実物の形（本番の digest tc=1:r0p1a0n0）: #23190「初期費用はどれぐらいになりますか？」方向「初期費用の御見積書を最大限割引で作成してお送りする約束を伝える」aix=estimate_sheet／
//   #24300「スプランディッド中之島 アーバンエックス東梅田はどうですか？」方向「募集状況を確認し…」aix=property_check_result。
//   当てない: 依頼に AIX がある（#22893 の形）・aix の欄が空や別の AIX・約束を果たす AIX（promise:*・見積の催促 30deb9fb）・AIX【確認します】
// 実行: npx tsx app/lib/__tests__/aix-follows-promise-only.test.ts
import { alignAixToContract, brainAixFollowsPromiseOnlyOn, promiseOnlyFollow, replyPlanAfterFollow, type ContractAskLite } from "../aix-follows-contract";

let n = 0, ng = 0;
const t = (name: string, ok: boolean) => { n++; if (!ok) { ng++; console.log(`✗ ${name}`); } };
const ON = { BRAIN_AIX_FOLLOWS_PROMISE_ONLY: "on" };
const OFF = { BRAIN_AIX_FOLLOWS_PROMISE_ONLY: "off" };
const promiseEstimate: ContractAskLite[] = [{ route: "promise", about: "property_cost", aix: null }];
const promiseCheck: ContractAskLite[] = [{ route: "promise", about: "brought_property", aix: "property_check_result" }];
const run = (i: Partial<Parameters<typeof alignAixToContract>[0]>, env: Record<string, string>) => {
  const marks: Record<string, number> = {};
  const v = alignAixToContract({ finalAix: null, rawAix: null, asks: [], ...i, marks, env });
  return { v, marks };
};
const isPromiseOnly = (r: ReturnType<typeof run>) => r.v?.to === "reply" && r.v.rule === "promise_only" && r.marks.follows_promise_only === 1;

// 既定 off
t("既定 off", brainAixFollowsPromiseOnlyOn({}) === false && brainAixFollowsPromiseOnlyOn(ON) === true);

// ① #23190 の形（見積書送る・依頼は見積の約束だけ）
{
  const i = { finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: promiseEstimate, decisionSource: "llm" };
  t("off: 今のまま（揃えない・印なし）", (() => { const r = run(i, OFF); return r.v === null && !r.marks.follows_promise_only; })());
  t("既定（env に名前なし）も今のまま", run(i, {}).v === null);
  t("on: 約束の返信に揃える・印 follows_promise_only", isPromiseOnly(run(i, ON)));
  t("純関数: 形に当たる", promiseOnlyFollow(i) === true);
  t("AIX の名に添え書き（estimate_sheet（見積書送る））も同じ", isPromiseOnly(run({ ...i, finalAix: "estimate_sheet（見積書送る）", rawAix: "estimate_sheet（見積書送る）" }, ON)));
}
// ② #24300 の形（物件確認した・依頼は確認の約束だけ。約束の依頼に後の AIX の名が付いていても約束）
t("on: 物件確認した＋確認の約束だけ＝約束の返信", isPromiseOnly(run({ finalAix: "property_check_result", rawAix: "property_check_result", asks: promiseCheck, decisionSource: "llm" }, ON)));
t("on: 約束と返信の依頼が混ざる（AIX の依頼0）も揃える", isPromiseOnly(run({ finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: [{ route: "reply", about: "question" }, ...promiseEstimate] }, ON)));

// ③ 当てない
t("依頼に AIX がある（#22893 の形・ブレインが AIX を選んだ）", run({ finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: [{ route: "aix", aix: "estimate_sheet" }] }, ON).v === null);
t("依頼に AIX と約束の両方", run({ finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: [{ route: "aix", aix: "estimate_sheet" }, ...promiseCheck] }, ON).v === null);
t("aix の欄が空（合図・規則から来た AIX）", run({ finalAix: "estimate_sheet", rawAix: "", asks: promiseEstimate }, ON).v === null);
t("aix の欄が別の AIX", run({ finalAix: "estimate_sheet", rawAix: "property_check_result", asks: promiseEstimate }, ON).v === null);
t("約束を果たす AIX（promise:estimate・見積の催促 30deb9fb）", run({ finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: promiseEstimate, decisionSource: "promise:estimate" }, ON).v === null);
t("約束を果たす AIX（promise:check）", run({ finalAix: "property_check_result", rawAix: "property_check_result", asks: promiseCheck, decisionSource: "promise:check" }, ON).v === null);
t("AIX【確認します】（acknowledge_check はそれ自体が約束）", run({ finalAix: "acknowledge_check", rawAix: "acknowledge_check", asks: promiseCheck }, ON).v === null);
t("依頼が返信だけ（約束なし）は揃えない", run({ finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: [{ route: "reply", about: "question" }] }, ON).v === null);
t("依頼が空", run({ finalAix: "estimate_sheet", rawAix: "estimate_sheet", asks: [] }, ON).v === null);
t("AIX なし", run({ finalAix: null, rawAix: null, asks: promiseEstimate }, ON).v === null);
t("内覧の誘い・申込の AIX は ④ の外", run({ finalAix: "viewing_invite", rawAix: "viewing_invite", asks: promiseCheck }, ON).v === null && run({ finalAix: "application_push", rawAix: "application_push", asks: promiseEstimate }, ON).v === null);

// ④ 物件の AIX は今までの①②のまま（on でも off と同じ答え）
{
  const cases: Array<Partial<Parameters<typeof alignAixToContract>[0]>> = [
    { finalAix: "property_send", rawAix: "property_send", asks: [{ route: "reply" }, { route: "none" }] }, // ① all_reply
    { finalAix: "property_send", rawAix: "", asks: [{ route: "aix", aix: "property_check_result" }] }, // ② contract_check_aix
    { finalAix: "property_send", rawAix: "property_send", asks: promiseEstimate }, // どれでもない
    { finalAix: "property_recommendation", rawAix: "property_recommendation", asks: [{ route: "promise", about: "search_condition" }] },
  ];
  for (const c of cases) t(`物件の AIX は off と同じ ${c.finalAix}/${JSON.stringify(c.asks).slice(0, 40)}`, JSON.stringify(run(c, ON).v) === JSON.stringify(run(c, OFF).v) && !run(c, ON).marks.follows_promise_only);
}

// ⑤ 返信の方向は変えない（ブレインの方向がもう約束。「…お送りする」で終わっても今送る向きに書き換えない）
{
  const dir = "初期費用の御見積書を最大限割引で作成してお送りする";
  const p = replyPlanAfterFollow({ direction: dir, keyTopics: ["最大限割引した御見積書をお送りする"], avoidTopics: [], openPickupPromise: true, rule: "promise_only" });
  t("promise_only: 方向・話題・避ける事をそのまま（changed=false）", p.changed === false && p.direction === dir && p.keyTopics.length === 1 && p.avoidTopics.length === 0);
  const q = replyPlanAfterFollow({ direction: dir, keyTopics: [], avoidTopics: [], openPickupPromise: true, rule: "all_reply" });
  t("（比べ）all_reply は今まで通り書き換える", q.changed === true);
}

console.log(`${ng ? "NG" : "OK"} ${n - ng}/${n}`);
if (ng) process.exit(1);
