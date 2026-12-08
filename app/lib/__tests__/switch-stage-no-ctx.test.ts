// 2026-12-08 作業員C（統括役「入れ物の外の点検」(c)）: 入れ物（ALS）の外で名簿の名前を読んだら覚える（[switch-stage:no-ctx] の元）。
//   入れ物の外では表（rollout_overrides）の段が all も含めて効かない＝「上げたのに効いていない」を見つける点検
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stagedOn, runWithSwitchStage, noCtxReads, __resetNoCtxReadsForTest, STAGED_SWITCHES } from "../switch-stage";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const A = STAGED_SWITCHES[0].name, B = STAGED_SWITCHES[1].name;
const ctx = { conversationId: "c1", overrides: [{ switch_name: A, stage: "all" }], loadedAt: 0, fellBack: false } as Parameters<typeof runWithSwitchStage>[0];

__resetNoCtxReadsForTest();
t("入れ物の中で読んだ名前は覚えない", () => { runWithSwitchStage(ctx, () => stagedOn(A, {})); return noCtxReads().length === 0; });
t("入れ物の中なら表の all が効く", () => runWithSwitchStage(ctx, () => stagedOn(A, {})) === true);
t("入れ物の外では表が効かない（今の形＝env だけ）", () => stagedOn(A, {}) === false);
t("入れ物の外で読んだ名簿の名前を覚える", () => noCtxReads().includes(A));
t("名簿に無い名前は覚えない", () => { stagedOn("NOT_IN_LIST_XYZ", {}); return !noCtxReads().includes("NOT_IN_LIST_XYZ"); });
t("同じ名前は1回だけ（重ねない）", () => { stagedOn(A, {}); stagedOn(B, {}); return noCtxReads().filter((n) => n === A).length === 1 && noCtxReads().includes(B); });
t("答えは変えない（env の =on は今と同じ）", () => stagedOn(A, { [A]: "on" }) === true);
t("消せる（試験用）", () => { __resetNoCtxReadsForTest(); return noCtxReads().length === 0; });
const src = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
t("本番（Vercel）だけ出す・SWITCH_NO_CTX_LOG=off で止まる", () => src.includes("!process.env.VERCEL") && src.includes("SWITCH_NO_CTX_LOG"));
t("出す札の形", () => src.includes("[switch-stage:no-ctx]") && src.includes("table="));

console.log(`switch-stage-no-ctx ok ${ok}${ng ? ` ng ${ng}` : ""}`);
if (ng) process.exit(1);
