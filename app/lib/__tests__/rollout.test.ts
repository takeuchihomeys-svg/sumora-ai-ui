// app/lib/__tests__/rollout.test.ts — スイッチの段（off／yuma／pct／all・表が優先・悪化で1段下）
//   実行: npx tsx app/lib/__tests__/rollout.test.ts
import { parseStage, stageOf, stageOn, stepDown, stageText, bucketOf, examStageTableDropped } from "../rollout";
import { YUMA_CONVERSATION_ID } from "../test-conversations";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const N = "BRAIN_X";
t("読み: pct:10", stageText(parseStage("pct:10")!) === "pct:10");
t("読み: pct:0 は yuma・pct:100 は all", stageText(parseStage("pct:0")!) === "yuma" && stageText(parseStage("pct:100")!) === "all");
t("読めない値は null", parseStage("maybe") === null);
t("互換: =on は all", stageOf(N, { BRAIN_X: "on" }).kind === "all");
t("無しは off", stageOf(N, {}).kind === "off");
t("_STAGE が =on より先", stageOf(N, { BRAIN_X: "on", BRAIN_X_STAGE: "yuma" }).kind === "yuma");
t("表が env より先", stageOf(N, { BRAIN_X_STAGE: "all" }, [{ switch_name: N, stage: "pct:10" }]).kind === "pct");
t("表の読めない値は無視して env", stageOf(N, { BRAIN_X_STAGE: "all" }, [{ switch_name: N, stage: "?" }]).kind === "all");
t("yuma: YUMA は on・お客様は off", stageOn(N, YUMA_CONVERSATION_ID, { BRAIN_X_STAGE: "yuma" }) && !stageOn(N, "real-1", { BRAIN_X_STAGE: "yuma" }));
const ids = Array.from({ length: 2000 }, (_, i) => `conv-${i}`);
const on10 = ids.filter((c) => stageOn(N, c, { BRAIN_X_STAGE: "pct:10" })).length;
t(`pct:10 はおよそ1割（${on10}/2000）`, on10 > 140 && on10 < 260);
t("同じ会話はいつも同じ組", bucketOf("conv-7", N) === bucketOf("conv-7", N));
t("pct:10 で on の会話は pct:50 でも on", ids.filter((c) => stageOn(N, c, { BRAIN_X_STAGE: "pct:10" })).every((c) => stageOn(N, c, { BRAIN_X_STAGE: "pct:50" })));
t("スイッチが違えば組も違う（同じお客様ばかりに入らない）", ids.filter((c) => stageOn("A", c, { A_STAGE: "pct:10" }) && stageOn("B", c, { B_STAGE: "pct:10" })).length < on10 / 2);
t("1段下: all→pct:50→pct:10→yuma→off", ["all", "pct:50", "pct:10", "yuma"].map((s) => stageText(stepDown(parseStage(s)!))).join(",") === "pct:50,pct:10,yuma,off");
// 2026-12-16 作業員W3（#1393）: 試験の時だけ EXAM_STAGE_TABLE_DROP の名前の表の行を外して env で読む（本番は読まない）
{
  const rows = [{ switch_name: N, stage: "pct:50" }, { switch_name: "OTHER_Y", stage: "yuma" }];
  const save = { VERCEL: process.env.VERCEL, NODE_ENV: process.env.NODE_ENV, D: process.env.EXAM_STAGE_TABLE_DROP };
  delete process.env.VERCEL; delete process.env.EXAM_STAGE_TABLE_DROP; (process.env as Record<string, string>).NODE_ENV = "test";
  t("口なし: 表が優先（試験の会話は env=off でも on）＝見つけた穴", stageOn(N, YUMA_CONVERSATION_ID, { BRAIN_X: "off" }, rows) === true);
  t("口あり: 表を外し env=off なら試験の会話でも off", stageOn(N, YUMA_CONVERSATION_ID, { BRAIN_X: "off", EXAM_STAGE_TABLE_DROP: N }, rows) === false);
  t("口あり: env=on なら on（all とみなす）", stageOn(N, YUMA_CONVERSATION_ID, { BRAIN_X: "on", EXAM_STAGE_TABLE_DROP: N }, rows) === true);
  t("口あり: env も無ければコードの既定", stageOf(N, { EXAM_STAGE_TABLE_DROP: N }, rows).kind === "off" && stageOf(N, { EXAM_STAGE_TABLE_DROP: N }, rows, { kind: "all" }).kind === "all");
  t("口の名前に無いスイッチは表のまま", stageOf("OTHER_Y", { EXAM_STAGE_TABLE_DROP: N, OTHER_Y: "off" }, rows).kind === "yuma");
  t("名前は「,」と空白で並べられる・前方一致はしない", examStageTableDropped("OTHER_Y", { EXAM_STAGE_TABLE_DROP: "A, OTHER_Y" }) && !examStageTableDropped("OTHER", { EXAM_STAGE_TABLE_DROP: "OTHER_Y" }));
  t("process.env の口も読む", (() => { process.env.EXAM_STAGE_TABLE_DROP = N; const r = stageOf(N, {}, rows).kind === "off"; delete process.env.EXAM_STAGE_TABLE_DROP; return r; })());
  t("本番（VERCEL=1）では口を読まない＝表のまま", stageOf(N, { EXAM_STAGE_TABLE_DROP: N, VERCEL: "1" }, rows).kind === "pct" && (() => { process.env.VERCEL = "1"; const r = stageOf(N, { EXAM_STAGE_TABLE_DROP: N }, rows).kind === "pct"; delete process.env.VERCEL; return r; })());
  t("本番（NODE_ENV=production）でも読まない", (() => { (process.env as Record<string, string>).NODE_ENV = "production"; const r = stageOf(N, { EXAM_STAGE_TABLE_DROP: N }, rows).kind === "pct"; (process.env as Record<string, string>).NODE_ENV = "test"; return r; })());
  t("VERCEL_ENV・VERCEL_URL がある時も読まない", stageOf(N, { EXAM_STAGE_TABLE_DROP: N, VERCEL_ENV: "production" }, rows).kind === "pct" && stageOf(N, { EXAM_STAGE_TABLE_DROP: N, VERCEL_URL: "x.vercel.app" }, rows).kind === "pct");
  for (const [k, v] of [["VERCEL", save.VERCEL], ["NODE_ENV", save.NODE_ENV], ["EXAM_STAGE_TABLE_DROP", save.D]] as const) { if (v === undefined) delete (process.env as Record<string, string | undefined>)[k]; else (process.env as Record<string, string>)[k] = v; }
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
