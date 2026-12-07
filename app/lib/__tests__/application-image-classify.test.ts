// 実行: npx tsx app/lib/__tests__/application-image-classify.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（竹内さんの決め・APPLICATION_IMAGE_CLASSIFY_ONLY）: 申込以降のお客様の画像は種類だけ・書き起こしをしない
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applicationImageClassifyOnlyOn, classifyOnlyForStatus, classifyOnlyResult, classifyOnlyForConversation, VISION_CLASSIFY_ONLY_PROMPT, VISION_CLASSIFY_ONLY_MAX_TOKENS } from "../application-image-classify";
import { DRAFT_SKIP_STATUSES } from "../conversation-status";
import { imageTextForSave, imageTypeForSave } from "../id-document-guard";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ON = { APPLICATION_IMAGE_CLASSIFY_ONLY: "on" };
const post = [...DRAFT_SKIP_STATUSES][0];
(async () => {
  t("既定 off", !applicationImageClassifyOnlyOn({}) && applicationImageClassifyOnlyOn(ON));
  t("申込以降の状態だけ種類だけにする", classifyOnlyForStatus(post, ON) && !classifyOnlyForStatus("new", ON) && !classifyOnlyForStatus(null, ON) && !classifyOnlyForStatus(post, {}));
  t("種類を頼む文: 1行の TYPE だけ・中の文字を書き出させない・短い", /TYPE: estimate\|floor_plan\|property_photo\|id_document\|income_document\|other/.test(VISION_CLASSIFY_ONLY_PROMPT) && /一切書き出さない/.test(VISION_CLASSIFY_ONLY_PROMPT) && VISION_CLASSIFY_ONLY_MAX_TOKENS <= 30);
  t("答えから書き起こしを捨てる・種類は残す", JSON.stringify(classifyOnlyResult({ imageType: "id_document", content: "氏名 山田太郎" })) === JSON.stringify({ imageType: "id_document", content: "" }));
  t("保存の文: 書き起こしが空なら種類の見出しだけ（中身は入らない）", imageTextForSave("id_document", "") === imageTextForSave("id_document", "") && !/山田/.test(imageTextForSave("property_photo", "")) && imageTypeForSave("id_document", "") === "id_document");
  // 会話の状態を読む口（off は読まない・読めない時は false）
  let reads = 0;
  const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { reads++; return { data: { status: post } }; } }) }) }) };
  t("口: off は状態を読まない", (await classifyOnlyForConversation(db, "c1", {})) === false && reads === 0);
  t("口: on・申込以降なら true", (await classifyOnlyForConversation(db, "c1", ON)) === true && reads === 1);
  t("口: 会話 id が無い・読めない時は false（今まで通り）", (await classifyOnlyForConversation(db, null, ON)) === false && (await classifyOnlyForConversation({ from: () => { throw new Error("x"); } }, "c1", ON)) === false);
  // webhook の配線: 種類は今まで通り保存（申込の画像の印・自動の切り替えはそのまま）・書き起こしは classifyOnly で捨てる
  const wh = readFileSync(join(__dirname, "..", "..", "api", "line-webhook", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  t("配線: 会話の状態を見て classifyOnly を Vision に渡す", /const classifyOnly = await classifyOnlyForConversation\(db, convId\);/.test(wh) && /extractImageContent\(arrayBuf, contentType, classifyOnly\)/.test(wh));
  t("配線: classifyOnly の時は種類の文・短い max_tokens・書き起こしを捨てる", /text: classifyOnly \? VISION_CLASSIFY_ONLY_PROMPT : /.test(wh) && /max_tokens: classifyOnly \? VISION_CLASSIFY_ONLY_MAX_TOKENS : 600/.test(wh) && /return classifyOnly \? classifyOnlyResult\(parseVisionTypeOutput\(raw\)\)/.test(wh));
  t("配線: 種類の保存と申込の画像の自動の切り替えは変えていない", /const savedType = imageTypeForSave\(extractedType, extracted\);/.test(wh) && /await autoPromoteApplyingOnFormImage\(db, convId, new Date\(\)\.toISOString\(\), savedType\);/.test(wh));
  console.log(`application-image-classify: ${pass} pass / ${fail} fail`);
  if (fail) process.exitCode = 1;
})();
