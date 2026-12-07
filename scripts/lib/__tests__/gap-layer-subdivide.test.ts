// scripts/lib/__tests__/gap-layer-subdivide.test.ts — 外れの層ごとの細分化の案（作業員A・2026-12-01）
import { layerOfCause, linkLeafOf, conductorLeafOf, brainCellsOf, writerLeafOf, layerPlanOf, type BrainTurn } from "../gap-layer-subdivide";
import { compareAssembly } from "../reply-assembly-map";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

t("cause → 層", layerOfCause("material") === "連携" && layerOfCause("misread") === "ブレイン" && layerOfCause("aix_turn_as_reply") === "ブレイン" && layerOfCause("counting") === "数え方" && layerOfCause("unknown") === null);
t("L の層の cause をそのまま", layerOfCause("linkage") === "連携" && layerOfCause("conductor") === "統括" && layerOfCause("brain") === "ブレイン" && layerOfCause("writer") === "書き手" && layerOfCause("aix_link") === "AIX");
t("連携: 最初に落ちた段", linkLeafOf({ material: "約束", made: true, delivered: false, read: null, decided: null })?.stage === "届く");
t("連携: 全部できていれば無い", linkLeafOf({ material: "約束", made: true, delivered: true, read: true, decided: true }) === null);
t("連携: 分からない段で止まる（推さない）", linkLeafOf({ material: "約束", made: true, delivered: null, read: false, decided: false }) === null);
t("統括: 5つの判断を先に", conductorLeafOf({ decisions: { 場面: true, 担当: false }, checkOrderOk: false })?.where === "担当");
t("統括: 重点の選びが一番先", conductorLeafOf({ focusOk: false, decisions: { 場面: false } })?.where === "重点の選び");
t("統括: 確認の順 → 材料の優先", conductorLeafOf({ decisions: { 場面: true }, checkOrderOk: true, priorityOk: false })?.where === "材料の優先");
const tu = (act: string, scene: string, station: string, ours: string, i: number): BrainTurn => ({ conv: `c${i}`, act, scene, axes: { station, ours } });
const turns = [
  ...[0, 1, 2].map((i) => tu("返信", "ack", "proposing", "物件を送った", i)), ...[3, 4].map((i) => tu("AIX:viewing_invite", "ack", "proposing", "物件を送った", i)),
  ...[5, 6, 7, 8, 9].map((i) => tu("AIX:estimate_sheet", "cost", "proposing", "物件を送った", i)), tu("返信", "cost", "proposing", "物件を送った", 10),
  tu("返信", "other", "hearing", "初回の挨拶", 11),
];
const cells = brainCellsOf(turns);
t("ブレイン: 割れる組を先に", cells[0].split && cells[0].scene === "ack" && cells[0].share === 0.6, cells);
t("ブレイン: 決まる組", cells.some((c) => !c.split && c.scene === "cost" && c.top === "AIX:estimate_sheet" && c.share === 0.83), cells);
t("ブレイン: 少ない組は出さない", !cells.some((c) => c.scene === "other"));
t("書き手: 出なかった印", JSON.stringify(writerLeafOf(["compose_closing", "brief_carry"], { compose_closing: 1 })) === JSON.stringify(["brief_carry"]));
const p1 = layerPlanOf({ cause: "material" }, { link: { material: "見積の記録", made: true, delivered: true, read: false, decided: null } });
t("まとめ: 連携", p1.layer === "連携" && p1.leaf === "見積の記録・読まれる" && !!p1.fix, p1);
const p2 = layerPlanOf({ cause: "misread" }, { brainTurns: turns });
t("まとめ: ブレイン", p2.layer === "ブレイン" && p2.leaf === "ack×proposing×物件を送った" && /竹内さんの決め/.test(p2.fix ?? ""), p2);
const p3 = layerPlanOf({ cause: "unknown" }, { layer: "統括", conductor: { decisions: { 迷い: false } } });
t("まとめ: L の層の欄を先に使う", p3.layer === "統括" && p3.leaf === "迷い", p3);
{ const c = compareAssembly("ありがとうございます！\n募集状況を確認させて頂きます。", "ありがとうございます！"); const p = layerPlanOf({ cause: "misread" }, { layer: "書き手", assembly: { scene: "property_share", c } }); t("書き手: 組み立ての葉（場面×部品×抜け）", p.leaf === "property_share×約束×抜け" && !!p.fix); }
console.log(`gap-layer-subdivide: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
