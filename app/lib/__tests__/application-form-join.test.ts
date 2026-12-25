// 2026-12-10 作業員L2代目（KB 944f1baa→34c4e0e6）: 画面の申込フォームの帯の結合（applyFormJoinText）の試験（作った文・実物の会話は入れない）
// 実行: npx tsx app/lib/__tests__/application-form-join.test.ts
import { applyFormJoinText, isApplicationFormMessage } from "../application-form-detect";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error("✕", name); } };

const sheetA = "[画像] 【物件の資料】\n物件名：テスト館\n号室名：101\n賃料：60,000円\n記載備考：保証会社利用必須（法人契約対象）";
const sheetB = "[画像] 【物件の資料】\n物件名：見本荘\n記載事項：保証会社利用が必須 保証会社名：見本保証";
const said = "ここの2つ気になってます";
ok("前の形（全部つなぐ）は法人のフォームと誤検知する", isApplicationFormMessage([sheetA, sheetB, said].join("\n")).detected === true);
ok("物件の資料の書き起こしを外すと当たらない", isApplicationFormMessage(applyFormJoinText([sheetA, sheetB, said])).detected === false);
const form = "氏名：見本 太郎\nフリガナ：ミホン タロウ\n生年月日：2000/1/1\n勤務先：見本商事\n緊急連絡先：090-0000-0000";
ok("打った申込フォームは今まで通り当たる", isApplicationFormMessage(applyFormJoinText([sheetA, form])).detected === true);
const idImage = "[画像] 氏名 見本 太郎 生年月日 2000年1月1日 勤務先 見本商事";
ok("見出しの無い画像（申込書の画像）は外さない", isApplicationFormMessage(applyFormJoinText([idImage])).detected === true);
ok("他の見出しの画像も外さない", applyFormJoinText(["[画像] 【種類不明】\n氏名"]).includes("氏名"));
ok("空・null を許す", applyFormJoinText([null, undefined, ""]) === "\n\n");

console.log(`application-form-join: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
