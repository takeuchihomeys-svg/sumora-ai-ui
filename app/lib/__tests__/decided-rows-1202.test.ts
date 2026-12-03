// 実行: npx tsx app/lib/__tests__/decided-rows-1202.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（統括役の頼み）: 夜の読み night-a-1201 の7割で決まった組を表の行にした分（AIX_BOUNDARY_PREVAIX・BRANCH_SPLIT_PREVAIX・分かれ道と駅の行）
import { boundariesFor, prevAixOf, aixBoundaryPrevAixOn, ESTIMATE_TURN_RE } from "../aix-boundary";
import { branchSplitOf, branchSplitLine, BRANCH_SPLITS } from "../route-branch-split";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ids = (c: Parameters<typeof boundariesFor>[0]) => boundariesFor(c).map((b) => b.id);
const base = { checkScene: null, pickupScene: null, customerAsked: false };
t("AIX_BOUNDARY_PREVAIX 既定 off", !aixBoundaryPrevAixOn({}) && aixBoundaryPrevAixOn({ AIX_BOUNDARY_PREVAIX: "on" }));
t("off（prevAixOn なし）は今までと同じ＝何も足さない", ids({ ...base, prevAix: "なし", estimateTurn: true }).length === 0);
t("on・見積の番・AIX なし → 見積書が先", ids({ ...base, prevAixOn: true, prevAix: "なし", estimateTurn: true })[0] === "estimate_vs_check_prev_none");
t("on・直前が物件オススメ → 見積書", ids({ ...base, prevAixOn: true, prevAix: "property_recommendation", estimateTurn: true })[0] === "estimate_vs_check_prev_recommend");
t("on・直前が物件確認した → 物件確認した", ids({ ...base, prevAixOn: true, prevAix: "property_check_result", estimateTurn: true })[0] === "estimate_vs_check_prev_check");
t("on でも見積・確認の番でなければ足さない", ids({ ...base, prevAixOn: true, prevAix: "なし", estimateTurn: false }).length === 0);
t("on でも確認の約束の後の場面（4行）がある番は重ねない", !ids({ checkScene: "ack_wait", pickupScene: null, customerAsked: false, prevAixOn: true, prevAix: "なし", estimateTurn: true }).some((x) => x.startsWith("estimate_vs_check")));
t("直前の AIX の読み: 番より後は数えない・無ければ なし", prevAixOf([{ aix_type: "property_send", created_at: "2026-10-01T00:00:00Z" }, { aix_type: "property_recommendation", created_at: "2026-10-02T00:00:00Z" }, { aix_type: "estimate_sheet", created_at: "2026-10-05T00:00:00Z" }], Date.parse("2026-10-03T00:00:00Z")) === "property_recommendation" && prevAixOf([], Date.now()) === "なし");
t("見積の番の語", ESTIMATE_TURN_RE.test("初期費用知りたいです") && !ESTIMATE_TURN_RE.test("内覧お願いします"));
// 分かれ道
const off = {}, on = { BRANCH_SPLIT_PREVAIX: "on" };
t("審査の相談×前の通なし: 竹内さんの決め 12/02（その場で答える返信）の行・1行は決めとして言う", (() => { const r = branchSplitOf("screening_concern", null, BRANCH_SPLITS, { env: off }); return r?.act === "返信" && !!r.owner && /竹内さんの決め 12\/02/.test(branchSplitLine(r)) && !/%/.test(branchSplitLine(r)); })());
t("条件変更×直前が物件オススメ: BRANCH_SPLIT_PREVAIX off なら当たらない", branchSplitOf("condition_change", "何か", BRANCH_SPLITS, { prevAix: "property_recommendation", env: off }) === null);
const cc = branchSplitOf("condition_change", "何か", BRANCH_SPLITS, { prevAix: "property_recommendation", env: on });
t("条件変更×直前が物件オススメ: on なら当たる・1行は直前の AIX の言い方", cc?.prevAix === "property_recommendation" && /直前に送った AIX が「property_recommendation」/.test(branchSplitLine(cc)));
t("条件変更×まだ AIX が無いは端末だけで n<5＝表に無い", branchSplitOf("condition_change", null, BRANCH_SPLITS, { prevAix: "なし", env: on }) === null);
t("今までの行（持ち込み×探す約束）は変わらない", branchSplitOf("brought_property", "物件をピックアップしてお送りさせて頂きます", BRANCH_SPLITS)?.act === "2段:check");
t("表の行は全部 7割以上・5番以上・出所あり", BRANCH_SPLITS.every((x) => (!!x.owner || (x.share >= 0.7 && x.n >= 5)) && !!x.source && (!!x.ours || !!x.prevAix)));
console.log(`decided-rows-1202: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
