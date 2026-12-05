// npx tsx app/lib/__tests__/deep-recheck-multi-ask.test.ts
// 2026-12-05 作業員A（q554・BRAIN_DEEP_RECHECK_MULTI_ASK 既定 off）: 依頼が2つの番の読み直しの材料に「依頼ごとに今答えられるか／確かめないと答えられないか」
import { deepRecheckMaterial, deepRecheckFor, deepRecheckMultiAskOn, MULTI_ASK_RECHECK_LINE } from "../brain-depth";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const ON = { BRAIN_DEEP_RECHECK_MULTI_ASK: "on" };
t("既定 off", () => !deepRecheckMultiAskOn({}) && deepRecheckMultiAskOn(ON));
t("off は今の材料のまま（1文も変わらない）", () => !deepRecheckMaterial("複数の依頼", {}).includes(MULTI_ASK_RECHECK_LINE));
t("on・複数の依頼: 依頼ごとに分けて、結果がまだ無い依頼があれば確認の約束の返信", () => { const m = deepRecheckMaterial("複数の依頼", ON); return m.includes("依頼ごとに") && m.includes("確認してご連絡します") && m.includes("内覧の日程の誘い"); });
t("on でも申込・審査の番は今のまま（複数の依頼の番だけ）", () => !deepRecheckMaterial("申込", ON).includes(MULTI_ASK_RECHECK_LINE) && !deepRecheckMaterial("審査", ON).includes(MULTI_ASK_RECHECK_LINE));
t("読み直しは最初が AIX の番だけ（返信の番は読み直さない＝今まで通り）", () => {
  const prev = process.env.BRAIN_DEEP_RECHECK_MULTI_ASK; process.env.BRAIN_DEEP_RECHECK_MULTI_ASK = "on";
  const a = deepRecheckFor({ depth: "deep", reason: "複数の依頼" }, "viewing_invite");
  const b = deepRecheckFor({ depth: "deep", reason: "複数の依頼" }, null);
  if (prev === undefined) delete process.env.BRAIN_DEEP_RECHECK_MULTI_ASK; else process.env.BRAIN_DEEP_RECHECK_MULTI_ASK = prev;
  return !!a && a.material.includes(MULTI_ASK_RECHECK_LINE) && b === null;
});
console.log(`deep-recheck-multi-ask: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
