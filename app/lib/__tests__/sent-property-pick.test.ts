// app/lib/__tests__/sent-property-pick.test.ts — 竹内さん #8・#18
//   実行: npx tsx app/lib/__tests__/sent-property-pick.test.ts
import { viewingVacancyPickOn, aixToolPickOn, attachChoicesOf, vacateDateFromLines, sameAsPreferred } from "../sent-property-pick";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

t("スイッチ既定 on（2026-11-15）・off で戻す", viewingVacancyPickOn(undefined) && viewingVacancyPickOn("on") && !viewingVacancyPickOn("off") && aixToolPickOn("") && aixToolPickOn("on") && !aixToolPickOn("off"));
t("退去予定の字をそのまま", vacateDateFromLines(["物件名: ロンド・エーデルワイス", "現況: 退去予定", "退去予定: 2026年11月下旬"]) === "2026年11月下旬");
t("退去予定日の見出しも読む", vacateDateFromLines(["退去予定日：12/10"]) === "12/10");
t("無ければ空", vacateDateFromLines(["現況: 空室"]) === "" && vacateDateFromLines(null) === "");
t("ブレインの物件と同じ建物・同じ号室", sameAsPreferred("ロンド・エーデルワイス", "105", "ロンド・エーデルワイス 105号室"));
t("号室が違えば違う", !sameAsPreferred("ロンド・エーデルワイス", "201", "ロンド・エーデルワイス 105号室"));
t("号室が片方に無ければ同じ建物で寄せる", sameAsPreferred("ロンド・エーデルワイス", null, "ロンド・エーデルワイス 105号室"));
t("別の建物は違う", !sameAsPreferred("シーズンフラッツ心斎橋EAST", "204", "ロンド・エーデルワイス 105号室"));
t("ブレインの物件が無ければ選ばない", !sameAsPreferred("A", null, null));

// 2026-12-08 竹内さん（スマホの添付）
t("会話があり一覧が使える＝AIXツールから選ぶと写真・ファイル", JSON.stringify(attachChoicesOf({ conversationId: "c1", toolPickEnv: undefined, listImportEnv: undefined })) === '["tool","file"]');
t("会話が無い＝写真・ファイルだけ", JSON.stringify(attachChoicesOf({ conversationId: "", toolPickEnv: undefined, listImportEnv: undefined })) === '["file"]');
t("AIX ツールの選びが off＝写真・ファイルだけ", JSON.stringify(attachChoicesOf({ conversationId: "c1", toolPickEnv: "off", listImportEnv: undefined })) === '["file"]');
t("一覧の取り込みが off＝写真・ファイルだけ", JSON.stringify(attachChoicesOf({ conversationId: "c1", toolPickEnv: "on", listImportEnv: " OFF " })) === '["file"]');
console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
