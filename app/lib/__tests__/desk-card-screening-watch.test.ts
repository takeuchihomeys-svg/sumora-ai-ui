// 2026-12-15 作業員W2（DESK_CARD_SCREENING_WATCH 既定 off・記録だけ）
// 実物の札の行（aix_desk_cards・12/14 の作り直しと 12/13 の晩の試験のログ）。お客様の文は「…」に縮めた。
// 実行: npx tsx app/lib/__tests__/desk-card-screening-watch.test.ts
import { deskCardScreeningHits, deskCardScreeningSummary, deskCardLineKind, deskCardScreeningWatchOn, deskCardScreeningMorningLine, deskCardScreeningMorningOn } from "../desk-card-screening-watch";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };

// 12/13 の晩: 札の題の行「名義貸し」は取り除く表（SCREENING_STATIC_TEXTS_EXTRA）で外れる
const OLD = "・申請の約束の後のお礼は AIX【確認した→初期費用について】／72b25e63 竹内さんの決定: 名義貸し・審査面で怪しい話は AIX【電話をかける】で電話して状況と進め方を打ち合わせる";
// 12/14 の作り直しの後: mgmt_screening の札の入力欄の行・題の行の「外国籍」（12/15 に表に足した＝外れる）
const NOW_FIELD = "入力欄・確認事項: 誰に確認したか（確認した（条件・交渉））（管理会社に確認した／代表に確認した）／審査内容（AIX【審査について】）（審査の結果について／職業・収入について／名義について／保証人について／外国籍について）／契約者の名義（ご本人／ご家族・パートナー）";
const NOW_TITLE = "竹内さんの決定: 84519320 【決定】AIX【確認した→管理会社に確認した】に新しいピッカー『審査について（ご相談）』を作る — 名義・保証人の有無・職／2cefbfef 【決定】AIX に新しく【審査について】のボタンを作る — 中に審査内容の選択肢（職業・名義・保証人・外国籍・時期など）を／a0c5ecf0 ";
const EXAMPLE = "竹内さんの番: 客「…審査的には通りそうですかね?！😭」→「保証会社は全保連となります！！ 信用系の保証会社となり、金融系の情報ではなく過去の家賃滞納やトラブルが無かったかを見る審査となります！！";
// 題が書き換わった時（例: 選択肢に「年齢」を足す）は表と一字違う＝外れない＝見張りが数える
const DRIFT = "2cefbfef 【決定】AIX に新しく【審査について】のボタンを作る — 中に審査内容の選択肢（職業・名義・保証人・外国籍・年齢・時期など）を";
const CLEAN = "使う場面: 募集中と分かっているお部屋の保証会社・保証人・審査の条件";

const hits = deskCardScreeningHits([
  { key: "phone_call", text: OLD },
  { key: "property_check_result/mgmt_screening", text: `${NOW_FIELD}\n${NOW_TITLE}` },
  { key: "guarantor_info", text: EXAMPLE },
  { key: "property_check_result/mgmt_guarantor", text: CLEAN },
  { key: "drift", text: DRIFT },
]);
const by = (k: string) => hits.filter((h) => h.key === k);
ok("名義貸しの題の行は当たるが表で外れる", by("phone_call").length === 1 && by("phone_call")[0].coveredByExtra && by("phone_call")[0].kind === "kb_title", by("phone_call"));
ok("外国籍は2行とも当たり、12/15 に足した表で外れる", by("property_check_result/mgmt_screening").length === 2 && by("property_check_result/mgmt_screening").every((h) => h.coveredByExtra && h.word === "外国籍"), by("property_check_result/mgmt_screening"));
ok("題が一字変わると表で外れない（見張りが数える）", by("drift").length === 1 && !by("drift")[0].coveredByExtra && by("drift")[0].kind === "kb_title", by("drift"));
ok("入力欄の行は other・題の行は kb_title", by("property_check_result/mgmt_screening").map((h) => h.kind).join(",") === "other,kb_title");
ok("竹内さんの番は staff_example", by("guarantor_info")[0]?.kind === "staff_example", by("guarantor_info"));
ok("当たらない行は出ない", by("property_check_result/mgmt_guarantor").length === 0);
const s = deskCardScreeningSummary(hits);
ok("要約: こちらの文で表に無い当たり 1（書き換わった題）・お客様の番 1", s.hits === 5 && s.ownTextUncovered === 1 && s.staffExample === 1, s);
ok("要約に本文は入らない", !JSON.stringify(s).includes("全保連") && !JSON.stringify(s).includes("ピッカー"));
ok("行の種類: 素の文は other", deskCardLineKind("目的: 送る情報: 管理会社に聞いた保証会社") === "other");
ok("スイッチは既定 off", !deskCardScreeningWatchOn({}) && deskCardScreeningWatchOn({ DESK_CARD_SCREENING_WATCH: "on" }));

// 朝の1行（既定 on・記録だけ）
const red = deskCardScreeningMorningLine(s, { cards: 29, generatedAt: "2026-12-13T20:12:24.304Z" });
ok("書き換わった題があれば 🔴 と鍵・語", red.startsWith("- 🔴 札の審査の事情の網") && red.includes("drift「外国籍」(kb_title)") && !red.includes("全保連"), red);
const now = deskCardScreeningMorningLine(deskCardScreeningSummary(deskCardScreeningHits([{ key: "property_check_result/mgmt_screening", text: `${NOW_FIELD}\n${NOW_TITLE}` }, { key: "guarantor_info", text: EXAMPLE }])), { cards: 29, generatedAt: "2026-12-13T20:12:24.304Z" });
ok("今の札（12/14）は表で外れる＝🔴 なし", now.startsWith("- 札の審査の事情の網") && now.includes("表に無い当たり 0") && now.includes("12-13T20:12"), now);
ok("朝の1行は既定 on・=off で止まる", deskCardScreeningMorningOn({}) && !deskCardScreeningMorningOn({ DESK_CARD_SCREENING_MORNING: "off" }));

console.log(`desk-card-screening-watch: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
