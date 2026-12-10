// app/lib/__tests__/reply-echo.test.ts — 返信の下書きのオウム返し／前の文の繰り返しの度合い（2026-12-10 作業員C・KB 8f2f88aa）
import { replyEchoOf, echoCore, containRate } from "../reply-echo";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

// 実物（516631e4 12/10・名前は伏せた）
const staff = "Kさんご連絡頂きありがとうございます！！\nお部屋探しを担当させていただきます鈴木と申します😊！！\n\n浪速区・天王寺区周辺全域から初期費用ゼロの1LDKでKさんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n\n初期費用も最大限割引させて頂きKさんのお引越しにかかる費用を出来る限り抑えさせて頂きます😌！！\nピックアップ出来次第ご連絡させて頂きますので、何卒よろしくお願い致します！！";
const cust = "かしこまりました。\n宜しくお願い致します！";
const draft = "はい😊！！\nピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！";
const e = replyEchoOf({ draft, prevStaff: staff, customerNow: cust });
t("KAWASAKI 型: 前の文の繰り返し", e.echo && e.vsStaff >= 0.9, e);
t("決まり文句は中身にしない", echoCore("はい😊！！かしこまりました！！何卒よろしくお願い致します！！") === "", echoCore("はい😊！！かしこまりました！！何卒よろしくお願い致します！！"));
t("決まり文句だけの下書きは echo にしない（中身が短い）", !replyEchoOf({ draft: "はい😊！！よろしくお願い致します！！", prevStaff: staff, customerNow: cust }).echo);
const answer = replyEchoOf({ draft: "はい！！審査は早ければ2〜3日で結果が出ますので、12月20日頃からご入居頂ける目安となります！！", prevStaff: "お部屋の資料お送りさせて頂きました！！", customerNow: "最短いつから住めますか？" });
t("問いへの答え（新しい中身）は echo にしない", !answer.echo && answer.vsEither < 0.3, answer);
const parrot = replyEchoOf({ draft: "はい！！11月18日の内覧で承知致しました！！", prevStaff: "ご都合よろしいお日にちございますでしょうか！！", customerNow: "11月18日の内覧でお願いします" });
t("お客様の言葉のオウム返しも測る（vsCustomer）", parrot.vsCustomer > 0.5, parrot);
t("含まれ率: 空は 0", containRate("", "abc") === 0);
console.log(`reply-echo: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
