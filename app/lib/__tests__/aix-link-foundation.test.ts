// app/lib/__tests__/aix-link-foundation.test.ts — AIX の連携の地図の新しい土台2つ（2026-12-01 作業員A・どちらも既定 off／記録だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixDeskReviewReplyOn, reviewReplyTriggers } from "../aix-commander";
import { AIX_TEXT_RECEIPT_MARKS } from "../../../scripts/lib/writer-marks-table";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");

// ① AIX_DESK_REVIEW_REPLY
t("①既定 off", aixDeskReviewReplyOn({}) === false && aixDeskReviewReplyOn({ AIX_DESK_REVIEW_REPLY: "on" }) === true);
t("①入口が AIX と読んだ → conductor_aix", JSON.stringify(reviewReplyTriggers({ todos: [{ kind: "answer" }, { kind: "aix" }] })) === JSON.stringify(["conductor_aix"]));
t("①入口の読みが無い → no_brief", JSON.stringify(reviewReplyTriggers(null)) === JSON.stringify(["no_brief"]));
t("①入口が AIX と読んでいない → 足さない", reviewReplyTriggers({ todos: [{ kind: "answer" }] }).length === 0);
const bc = read("app/lib/brain-core.ts");
t("①相談のきっかけに足すのは on の時だけ・印", /if \(ac\.aixDeskReviewReplyOn\(\)\) \{ const rv = ac\.reviewReplyTriggers\(\(await intakeDoneGet\(\)\)\?\.answer \?\? null\); for \(const x of rv\) if \(!triggers\.includes\(x\)\) triggers\.push\(x\); if \(rv\.length\) materialMarks\.aix_desk_review = 1;/.test(bc));
t("①ブレインが返信にした番の相談の中だけ（道は変えない）", bc.indexOf("ac.aixDeskReviewReplyOn()") > bc.indexOf('if (consultMode !== "off" && replyMode !== "aix" && !finalAix'));
// ② AIX の文の書き手の受け取りの印
const tg = read("app/api/aix-template-generate/route.ts");
t("②印の名前", AIX_TEXT_RECEIPT_MARKS.length === 3);
t("②ブレインの判断の注記", /if \(brainMetaSection\.trim\(\) && !isStaleMeta\) noteWriterMark\("aix_text_got_brain"\)/.test(tg));
t("②統括の重点", /if \(fl\) \{ noteWriterMark\("aix_text_got_focus"\)/.test(tg));
t("②統括の指示書の地図の欄", tg.includes('const ra = routeAimNoteForWriter((brainMeta as Record<string, unknown> | null)?.conductor_brief ?? null); if (ra) noteWriterMark("aix_text_got_brief"); return ra;'));
console.log(`aix-link-foundation: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
