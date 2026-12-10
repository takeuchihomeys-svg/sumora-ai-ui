// AIX の続きの決まった文はテンプレートのまま（2026-12-10 作業員D・竹内さん KB 1eba4f39）
// 実行: npx tsx app/lib/__tests__/aix-template-verbatim.test.ts
import { verbatimTemplateText, verbatimSim, templateHead, normTemplateText, aixTemplateVerbatimOn } from "../aix-template-verbatim";

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) passed++; else { failed++; console.log(`✗ ${m}`); } };

// templates 696d0402（②申込時フォーマット（続き））の文＝竹内さんの 12/10 18:02 の実送信と同じ
const T2 = "こちらお申込に必要なご情報となります😊！！\n上記フォーマットご入力いただき、ご本人確認書類として運転免許証またはマイナンバーカードの裏表の写真をお送りください！！\n※マイナンバーカードの場合は番号部分をマスキングいただけますと幸いです😌！！\nお送り頂き次第、お部屋お申込し抑えさせて頂きます！！";
// AI 最適化が書き直した形（9/26・9/9 の記録の形・マスキングの一文が消え締めが「可能です」）
const ADAPTED = "こちらお申込に必要なご情報となります😊！！\n上記フォーマットご入力いただき、ご本人確認書類として運転免許証またはマイナンバーカードの裏表の写真をお送りください！！\nお送り頂き次第、お部屋お申込み可能です！！";

ok(verbatimTemplateText({ category: "申込へ！【AIX】", label: "②申込時フォーマット（続き）", text: T2 }) === T2, "②続きはテンプレートの文のまま");
ok(verbatimTemplateText({ category: "申込へ！【AIX】", label: " ②申込時フォーマット（続き） ", text: `\n${T2}\n` }) === T2, "前後の空白は整える");
ok(verbatimTemplateText({ category: "申込へ！【AIX】", label: "①申込時フォーマット（緊急連絡先）", text: "フォーマット 個人用…" }) === null, "①フォーマット本体は対象外");
ok(verbatimTemplateText({ category: "物件オススメ【AIX】", label: "②申込時フォーマット（続き）", text: T2 }) === null, "カテゴリが違えば対象外");
ok(verbatimTemplateText({ category: "申込へ！【AIX】", label: "②申込時フォーマット（続き）", text: T2.replace("お部屋", "〇〇マンション〇〇号室") }) === null, "穴（〇〇）がある文は対象外（埋めるのは LLM／画面）");
ok(verbatimTemplateText({ category: "申込へ！【AIX】", label: "②申込時フォーマット（続き）", text: "アカウント名さん " + T2 }) === null, "アカウント名の穴も対象外");
ok(verbatimSim(T2, T2) === 1, "同じ文の近さは1");
ok(verbatimSim(T2, ADAPTED) < 0.9, `書き直した形は「そのまま」の線0.9の下（${verbatimSim(T2, ADAPTED).toFixed(2)}）`);
ok(verbatimSim(T2, T2.replace("お部屋", "シーズンフラッツ心斎橋1203号室お部屋")) >= 0.9, "物件名・号室を足しただけは「そのまま」");
ok(templateHead(T2) === normTemplateText("こちらお申込に必要なご情報となります").slice(0, 20), "書き出しは最初の一文の頭20字");
ok(!normTemplateText("1203号室です😊！！").includes("1203"), "比べる形は数字・号室・絵文字を落とす");
ok(aixTemplateVerbatimOn({}) === false && aixTemplateVerbatimOn({ AIX_TEMPLATE_VERBATIM: "on" }) === true, "スイッチは既定 off・=on で入る");

console.log(`aix-template-verbatim: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
