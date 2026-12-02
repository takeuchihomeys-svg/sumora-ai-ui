// 実行: npx tsx app/lib/__tests__/aix-link-intake.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（AIX の連携の地図の⑤-1・AIX_LINK_TO_INTAKE）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixLinkIntakeOn, aixLinkIntakeRowOf, aixLinkIntakeLine, buildAixLinkIntakeRows, AIX_LINK_INTAKE_TABLE } from "../aix-link-intake";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
t("既定 off", !aixLinkIntakeOn({}) && aixLinkIntakeOn({ AIX_LINK_TO_INTAKE: "on" }));
t("表は今は空＝on でも何も足さない（統括役の決めの後に写す）", AIX_LINK_INTAKE_TABLE.length === 0 && aixLinkIntakeRowOf("cost") === null && aixLinkIntakeLine(null) === "");
const turns = [
  ...Array.from({ length: 4 }, () => ({ scene: "cost", takeuchi: "AIX:estimate_sheet", stage: "一致" })),
  { scene: "cost", takeuchi: "AIX:estimate_sheet", stage: "ブレイン→AIX の番を返信に（統括も返信と読んだ）" },
  { scene: "cost", takeuchi: "AIX:物件", stage: "ブレイン→返信の番を AIX に" },
  { scene: "cost", takeuchi: "返信", stage: "AIX の番でない" },
  ...Array.from({ length: 5 }, () => ({ scene: "question", takeuchi: "返信", stage: "AIX の番でない" })),
  { scene: "ack", takeuchi: "AIX:property_send", stage: "一致" },
];
const rows = buildAixLinkIntakeRows(turns);
const c = rows.find((r) => r.scene === "cost");
t("場面ごとの行: AIX の割合・一番多い AIX・外れやすい段", !!c && c.n === 7 && c.aix === 6 && c.topAix === "estimate_sheet" && c.topAixN === 5 && c.miss === "ブレイン→AIX の番を返信に（統括も返信と読んだ）" && c.missN === 1);
t("返信の番を AIX に は AIX の番の外れに数えない", !rows.some((r) => /返信の番を AIX に/.test(String(r.miss))));
t("竹内さんが AIX の番が半分未満の場面・5番未満の場面は行にしない", !rows.some((r) => r.scene === "question") && !rows.some((r) => r.scene === "ack"));
const ln = aixLinkIntakeLine(c!);
t("1行: 事実・決まりではない・割合と段", /事実・決まりではない/.test(ln) && /7番中 6番（86%）/.test(ln) && /統括も返信と読んだ/.test(ln) && /今の番を読んで決める/.test(ln));
t("表を渡すと場面で引ける", aixLinkIntakeRowOf("cost", rows)?.scene === "cost" && aixLinkIntakeRowOf(null, rows) === null);
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("配線: 入口の統括の材料・on の時だけ・印 aix_link_intake", /al\.aixLinkIntakeOn\(\)/.test(src) && /materialMarks\.aix_link_intake = ln\.length/.test(src));
console.log(`aix-link-intake: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
