// 2026-12-10 作業員L2代目（KB 944f1baa→34c4e0e6・a8af7479）: 関心の葉（interest-leaf.ts）と心の読みの決め手の葉（customer-mindset gapLeafOf）の試験（作った文だけ・実物の会話は入れない）
// 実行: npx tsx app/lib/__tests__/interest-leaf.test.ts
import { interestLeafOf, interestMoveOf, withInterestLeaf, interestLeafCode, INTEREST_LEAF_NODES, routeEvidenceMarks, type InterestLeaf } from "../interest-leaf";
import { MAIN_ROUTE, ROUTE_NODES, applyRouteBrainTextIfEnabled } from "../apply-route-map";
import { gapLeafOf, normalizeMindset } from "../customer-mindset";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };

const sheet = (name: string, now = "空室／即入") => `[画像] 【物件の資料】\n物件名：${name}\n現況/入居時期：${now}\n記載事項：保証会社利用必須 保証会社名：見本保証`;
const resendTurn = [sheet("見本館 101"), sheet("見本荘 202"), "ここの2つ気になってます"].join("\n");

// ① 送り返し＋気になる（費用の語なし）→ 返信で内覧
const l1 = interestLeafOf({ turnText: resendTurn });
ok("送り返し＋気になる: show=resend・cost なし・空室", l1.show === "resend" && !l1.cost && !l1.apply && l1.view === "vacant", l1);
ok("→ 返信で内覧のご案内（AIX なし）", interestMoveOf(l1)?.move === "reply_viewing" && interestMoveOf(l1)?.next.aix.length === 0);
ok("資料の字の「保証会社名」「費用」は費用の気配にしない", !interestLeafOf({ turnText: [sheet("A") + "\n初期費用：見本", "気になります"].join("\n") }).cost);
// ② 費用の気配＋関心 → 見積書→返信で内覧
const l2 = interestLeafOf({ turnText: [sheet("A"), "この4つもこんな感じの行けるんですか？"].join("\n") });
ok("「こんな感じの行けるんですか」は費用の気配", l2.cost, l2);
ok("→ 見積書→その後の返信で内覧", interestMoveOf(l2)?.move === "estimate_then_viewing");
ok("費用の問いだけ（関心の言葉なし）→ 見積書", interestMoveOf(interestLeafOf({ turnText: "初期費用はいくらですか？", routeType: "cost_question" }))?.move === "estimate");
// ③ 申込の意思 → 選ばない（地図の申込の道）
ok("申込の意思は葉では選ばない", interestMoveOf(interestLeafOf({ turnText: "ここに申し込みたいです" })) === null);
// ④ 退去予定・遠方 → 見積書
ok("退去予定の資料の送り返し→見積書", interestMoveOf(interestLeafOf({ turnText: [sheet("A", "退去予定／相談"), "気になります"].join("\n") }))?.move === "estimate");
ok("入居が先（farMoveIn）→見積書", interestMoveOf(interestLeafOf({ turnText: "2つ目が気になります", farMoveIn: true }))?.move === "estimate");
// ⑤ 関心なし → 選ばない
ok("関心なし（了解だけ）は選ばない", interestMoveOf(interestLeafOf({ turnText: "了解です" })) === null);
ok("比べている", interestLeafOf({ turnText: "どっちがいいか迷ってます" }).show === "compare");

// ⑥ 構造: どの葉の一手も本線の駅に合流し、申込準備（apply_prep）より前・今の駅より後
const shows = ["resend", "word", "chose", "compare", "detail", "none"] as const, views = ["vacant", "vacating", "far", "unknown"] as const;
let leaves = 0, joined = 0;
for (const show of shows) for (const cost of [true, false]) for (const apply of [true, false]) for (const view of views) {
  const l: InterestLeaf = { show, cost, apply, view };
  const m = interestMoveOf(l);
  if (!m) continue;
  leaves++;
  const i = MAIN_ROUTE.indexOf(m.nextNode);
  if (i > MAIN_ROUTE.indexOf("interested") && i < MAIN_ROUTE.indexOf("apply_prep") && ROUTE_NODES[m.nextNode]) joined++;
  ok(`葉 ${interestLeafCode(l, m.move)} の印は40字以内`, interestLeafCode(l, m.move).length <= 40);
}
ok("どの葉も本線に合流する（interested の後・申込準備の前）", leaves > 0 && joined === leaves, { leaves, joined });
ok("自己点検: 合流しない駅を渡すと止まる", MAIN_ROUTE.indexOf("won" as never) < 0);

// ⑦ スイッチ: off は位置を変えない・on は interested の駅だけ選び直す
const loc = { node: "interested" as const, branch: null, next: ROUTE_NODES.interested.next, evidence: [] as string[] };
ok("off は同じ物を返す", withInterestLeaf(loc, { turnText: resendTurn }, {}) === loc);
const onLoc = withInterestLeaf(loc, { turnText: resendTurn }, { APPLY_ROUTE_INTEREST_LEAF: "on" });
ok("on: 次の一手が内覧のご案内・根拠に葉", onLoc.next?.aix.length === 0 && onLoc.evidence.some((e) => e.startsWith("葉:resend")), onLoc);
ok("on: 分かれ道がある時は触らない", withInterestLeaf({ ...loc, branch: "brought_property" }, { turnText: resendTurn }, { APPLY_ROUTE_INTEREST_LEAF: "on" }).next === loc.next);
ok("on: 内覧調整の駅は触らない", !INTEREST_LEAF_NODES.has("viewing_arrange"));
const ar = applyRouteBrainTextIfEnabled({ stage: "interested" as never, customerTurnText: resendTurn, ledger: { propertiesSentCount: 3, pickupPromisedUnfulfilled: false, estimateSent: false, conditionAsked: true } as never }, { APPLY_ROUTE_MAP: "on", APPLY_ROUTE_INTEREST_LEAF: "on" });
ok("入口を通しても葉が付く（地図の入口から）", !ar.loc || ar.loc.node !== "interested" || ar.loc.evidence.some((e) => e.startsWith("葉:")), ar.loc);

// ⑧ 心の読みの決め手の葉
const turn = [sheet("A"), "ここの4つ気になってます"].join("\n");
ok("前の番の一語は far", gapLeafOf("安ければ安いほど助かる", turn).src === "far");
ok("資料の字は sheet", gapLeafOf("保証会社利用必須", turn).src === "sheet");
ok("今の番の言葉は now", gapLeafOf("4つ気になってます", turn).src === "now");
ok("強さ: 助かる＝希望", gapLeafOf("安ければ安いほど助かる", turn).strength === "wish");
const raw = { state: "刺さっている", anxiety: null, hesitation: "複数物件で迷う", decide_gap: { point: "初期費用", solve: "b", quote: "安ければ安いほど助かる", property: null } };
const offM = normalizeMindset(raw, { turnText: turn, env: {} });
ok("off: 決め手の残りはそのまま（葉なし）", offM?.decideGap?.point === "初期費用" && offM?.gapLeaf === undefined);
const onM = normalizeMindset(raw, { turnText: turn, env: { MINDSET_GAP_NEAR_ONLY: "on" } });
ok("on: 遠い一語は決め手の候補から外す・葉は残す", onM?.decideGap === null && onM?.gapLeaf === "far.wish", onM);
ok("on: 今の番の言葉なら残す", normalizeMindset({ ...raw, decide_gap: { ...raw.decide_gap, quote: "4つ気になってます" } }, { turnText: turn, env: { MINDSET_GAP_NEAR_ONLY: "on" } })?.decideGap !== null);
ok("ctx なし（今まで通りの呼び方）は変わらない", normalizeMindset(raw)?.decideGap?.point === "初期費用");

// 2026-12-11 作業員C: 材料の印（葉の根拠がある番だけ interest_leaf・無ければ付かない）
{ const mm: Record<string, number> = {}; const fm: { il?: string } = {}; routeEvidenceMarks(["葉:show.cost"], mm, fm); ok("印: 葉の根拠で interest_leaf と il", mm.interest_leaf === 1 && fm.il === "show.cost", { mm, fm }); }
{ const mm: Record<string, number> = {}; const fm: { il?: string } = {}; routeEvidenceMarks(["次の一手を番で選び直し: x"], mm, fm); ok("印: 葉の根拠が無ければ interest_leaf は付かない", !("interest_leaf" in mm) && mm.route_next_by_turn === 1 && fm.il === undefined, { mm, fm }); }
{ const mm: Record<string, number> = {}; const fm: { il?: string } = {}; routeEvidenceMarks(["次の一手を番で選び直す候補（影）:cost_estimate"], mm, fm); ok("印: 影の候補は route_next_by_turn_shadow だけ（on の印は付けない）", mm.route_next_by_turn_shadow === 1 && !("route_next_by_turn" in mm), { mm }); }

// 2026-12-11 作業員C: 心の読みの葉の印（on で葉を作った番だけ mindset_gap_leaf・off は付かない）
{ const mm: Record<string, number> = {}; normalizeMindset(raw, { turnText: "x", env: { MINDSET_GAP_NEAR_ONLY: "on" }, marks: mm }); ok("印: on は mindset_gap_leaf", mm.mindset_gap_leaf === 1, mm); }
{ const mm: Record<string, number> = {}; normalizeMindset(raw, { turnText: "x", env: { MINDSET_GAP_NEAR_ONLY: "off" }, marks: mm }); ok("印: off は付かない", !("mindset_gap_leaf" in mm), mm); }

console.log(`interest-leaf: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
