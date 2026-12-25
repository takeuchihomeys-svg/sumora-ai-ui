// 2026-12-25 作業員W2（台帳 #1689 の見直しの中で見つけた）: 試験の正解の形の点検（exam-gold-lint.ts）の試験。
//   前半は作った問題（実物の会話は使わない）。後半は今の spec.json を点検し、名簿（KNOWN＝12/25 に見つけた4問）にない矛盾が出たら止める＝
//   正解の一手が自分の禁止に当たる問題を足したら、ここで分かる（次から自動で見つかる見張り）。名簿の矛盾が直ったら名簿から外す（直った事も止めて知らせる）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brainsOfMove, goldContradictionsOf, goldContradictions } from "../exam-gold-lint";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };

// ── 作った問題 ──────────────────────────────────────────
t("族の採点: 禁止 AIX:property_send は正解 AIX:property_recommendation にも当たる＝矛盾", () => {
  const r = goldContradictionsOf({ id: "x1", accept: ["AIX:property_recommendation"], mustNot: ["AIX:property_send"] });
  return r.length === 1 && r[0].field === "accept" && r[0].move === "AIX:property_recommendation" && r[0].mustNot === "AIX:property_send";
});
t("ほかの正解の一手は数えない（返信・2段:pickup は禁止に当たらない）", () =>
  goldContradictionsOf({ id: "x2", accept: ["返信", "2段:pickup", "AIX:property_recommendation"], mustNot: ["なし", "AIX:property_send"] }).map((c) => c.move).join() === "AIX:property_recommendation");
t("族の正解 AIX:物件 は種類が全部禁止に当たる時だけ矛盾", () =>
  goldContradictionsOf({ id: "x3", accept: ["AIX:物件"], mustNot: ["AIX:property_send"] }).length === 1
  && goldContradictionsOf({ id: "x4", accept: ["AIX:物件"], mustNot: ["AIX:estimate_sheet"] }).length === 0);
t("厳しい採点の正解（acceptStrict）も見る・禁止は族の採点で当てる（q039 の形）", () =>
  goldContradictionsOf({ id: "x5", accept: ["AIX:cost_explain"], acceptStrict: ["AIX:property_recommendation", "2段:pickup"], mustNot: ["AIX:物件", "2段:pickup"] })
    .map((c) => `${c.field}:${c.move}`).join() === "acceptStrict:AIX:property_recommendation,acceptStrict:2段:pickup");
t("矛盾の無い形は出さない（禁止なし・別の一手・別の族）", () => goldContradictions([
  { id: "y1", accept: ["2段:check"] },
  { id: "y2", accept: ["AIX:property_check_result/募集状況"], mustNot: ["AIX:estimate_sheet", "返信"] },
  { id: "y3", accept: ["返信"], mustNot: ["2段:check", "なし"] },
  { id: "y4", accept: ["2段:pickup"], mustNot: ["AIX:物件"] },
]).length === 0);
t("ピッカーの違い: ピッカーつきの禁止は別のピッカーの正解に当たらない・族の禁止は当たる", () =>
  goldContradictionsOf({ id: "y5", accept: ["AIX:property_check_result/sent_equipment"], mustNot: ["AIX:property_check_result/募集状況"] }).length === 0
  && goldContradictionsOf({ id: "y6", accept: ["AIX:property_check_result/sent_equipment"], mustNot: ["AIX:property_check_result"] }).length === 1);
t("作れない一手は数えない（AIX:左右・AIX だけ・初回の符号）", () =>
  brainsOfMove("AIX:左右") === null && brainsOfMove("AIX") === null && brainsOfMove("初回:check") === null
  && goldContradictionsOf({ id: "y7", accept: ["AIX:左右"], mustNot: ["右:全力"] }).length === 0);
t("2段:photo は確認の約束＋撮影の向きで作る（禁止 2段:check に当たる＝矛盾として出る）", () =>
  goldContradictionsOf({ id: "y8", accept: ["2段:photo"], mustNot: ["2段:check"] }).length === 1
  && goldContradictionsOf({ id: "y9", accept: ["2段:photo"], mustNot: ["2段:estimate"] }).length === 0);
t("なし・返信の符号: 禁止なしは なし の正解に当たる・返信の正解には当たらない", () =>
  goldContradictionsOf({ id: "y10", accept: ["なし"], mustNot: ["なし"] }).length === 1
  && goldContradictionsOf({ id: "y11", accept: ["返信"], mustNot: ["なし"] }).length === 0);

// ── 今の spec.json（名簿は 12/25 に見つけた4問・直す案は統括役へ）──────────────
//   q039: acceptStrict が 11/05（8cc9bade0）の前の形のまま＝厳しい採点では何を出しても合格しない
//   q520・q524・q525: 禁止 AIX:property_send が族の採点で正解 AIX:property_recommendation に当たる（12/01 brain-exam-add --add-batch）
const KNOWN = [
  "q039 acceptStrict AIX:property_recommendation", "q039 acceptStrict 2段:pickup",
  "q520 accept AIX:property_recommendation", "q524 accept AIX:property_recommendation", "q525 accept AIX:property_recommendation",
];
{
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "brain-exam", "spec.json"), "utf8")) as Array<{ id: string; accept?: string[]; acceptStrict?: string[]; mustNot?: string[] }>;
  const found = goldContradictions(spec).map((c) => `${c.id} ${c.field} ${c.move}`);
  const added = found.filter((x) => !KNOWN.includes(x)), fixed = KNOWN.filter((x) => !found.includes(x));
  t(`spec.json（${spec.length}問）: 名簿にない矛盾が無い（正解の一手が自分の禁止に当たる問題を足していない）${added.length ? `: ${added.join("・")}` : ""}`, () => spec.length > 600 && added.length === 0);
  t(`spec.json: 名簿の矛盾が直ったら名簿から外す${fixed.length ? `（直った: ${fixed.join("・")}）` : ""}`, () => fixed.length === 0);
}

console.log(`exam-gold-lint: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
