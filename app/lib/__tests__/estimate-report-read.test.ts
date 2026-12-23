// npx tsx app/lib/__tests__/estimate-report-read.test.ts
// ESTIMATE_REPORT_NOT_PROMISE（2026-12-23 W2・台帳 #744 の9番の 20732・#1474・KB 246945a7）
// 実物（本番の下書きの時の記録・こちらの塊・名前と物件名は伏せた）:
//   20732（12/07 従業員の番）: 塊の物件オススメのカードの締め「🌟最大限割引しました初期費用の御見積書同封させて頂きました！」を
//     旧の語（STAFF_ESTIMATE_PROMISE_RE）が見積の約束と読み、門が二重の約束（staff_promised）で立って、
//     書き手の「〇〇と〇〇の2件、最大限割引した初期費用の御見積書を作成しお送りさせて頂きます😊！！」（別の2件への初めての約束）を消した
//   23855（12/15）: 塊は本当の約束（「〇〇の初期費用を最大限割引した御見積書を作成し、お送りさせて頂きます😊！！」）＝今のまま門が立つ
//   ほかの形は手元の問題の写しから（q072 作成しております・q208 御見積しお送り・q327 とあわせてご連絡・q175 〇〇 406号室…となります）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readStaffEstimateReport, estimateReportGateInputs, estimateReportNotPromiseOn } from "../estimate-report-read";
import { estimateRedeclareArmed, logMatchesCurrent, type RedeclareAixLog } from "../redeclare-gate";
import { enforceAixGates } from "../validate-reply";
import { STAFF_ESTIMATE_PROMISE_RE } from "../line-reply-prompts";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${name}`); };
const ROOT = join(__dirname, "..", "..", "..");
const ON = { ESTIMATE_REPORT_NOT_PROMISE: "on" };
const OFF = {};

// ── 実物の塊（伏せ字だけ） ──
// 20732: 物件オススメのカード（AIX・11行）＋スタッフの手打ちの一言（塊の最後の2通）
const CARD_20732 = [
  "🌟メゾンA南堀江 1203号室",
  "",
  "新築・敷金礼金なしで〇〇さんにかなりオススメ出来るお部屋となります！！",
  "",
  "リビング10.1帖・洋室4.9帖・洋室3.0帖の2LDK、専有面積43.9㎡のお部屋です！！",
  "広々とした浴槽も特徴的で足を伸ばしての入浴が可能なサイズの浴槽も備わっております！！",
  "家賃管理費込197,000円で、カウンターキッチン・3口コンロ・食器洗い乾燥機も備わっております！！",
  "地下鉄千日前線「西長堀」駅徒歩7分の立地となります！！",
  "",
  "🌟最大限割引しました初期費用の御見積書同封させて頂きました！",
].join("\n");
const AFTER_20732 = "お送りさせて頂きましたお部屋の中でも特にメゾンA南堀江 1203号室が敷金礼金なしで初期費用を抑える事ができ、Toshi さんにかなりオススメ出来るお部屋となります😊！！\n\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！".replace("Toshi さん", "〇〇さん");
const BLOCK_20732 = ["〇〇さん お待たせ致しました！！ 北区・中央区周辺全域から〇〇さんにオススメできるお部屋ピックアップさせて頂きました😊！！ お手隙の際にご査収ください😌！！", "[画像]", CARD_20732, AFTER_20732].join("\n");
const DRAFT_20732 = "〇〇さんお世話になっております！！\nかしこまりました！！\nビルB堺筋本町とハイツC城東関目の2件、最大限割引した初期費用の御見積書を作成しお送りさせて頂きます😊！！\n\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！";
const PROMISE_20732 = "ビルB堺筋本町とハイツC城東関目の2件、最大限割引した初期費用の御見積書を作成しお送りさせて頂きます😊！！";
const CUR_20732 = ["ハイツC城東関目 204号室", "ビルB堺筋本町 701号室"];
// 23855: 本当の約束
const BLOCK_23855 = "かしこまりました！！\nコーポDの初期費用を最大限割引した御見積書を作成し、お送りさせて頂きます😊！！";

const NOW = Date.parse("2026-12-07T03:42:00Z");

/** route の門の流れを写す（generate-reply の redeclare-gate の所と同じ渡し方） */
function runGate(block: string, draft: string, cur: string[], opts: { env: Record<string, string>; brainKeep?: boolean; logs?: RedeclareAixLog[]; costAsk?: boolean }) {
  const staffPromised = STAFF_ESTIMATE_PROMISE_RE.test(block);
  const inp = estimateReportGateInputs({ staffBlock: block, staffPromisedEstimate: staffPromised, logs: opts.logs ?? [], now: NOW, env: opts.env });
  const gate = estimateRedeclareArmed({ legacy: staffPromised, logs: inp.logs, now: NOW, currentProperties: cur, costAsk: !!opts.costAsk, staffPromisedEstimate: inp.staffPromisedEstimate, env: {} });
  // 送った物件・送った名前の免除は本物の記録だけ（route と同じ: 報告の記録は旗の判断にだけ渡す）
  const base = opts.logs ?? [];
  const sentSame = base.some((l) => (l.aix_type === "estimate_sheet" || l.estimate_sent) && logMatchesCurrent(l.property_names, cur));
  const sentNames = [...new Set(base.flatMap((l) => l.property_names ?? []))];
  const r = enforceAixGates(draft, {
    estimatePromised: staffPromised, lastStaffMsg: block, customerMessage: "ありがとうございます。この中でしたらビルB堺筋本町かハイツC城東関目がいいなぁと思いました",
    estimateRedeclareArmed: gate.armed, estimateSentSameProperty: sentSame, estimateSentNames: sentNames,
    estimateDoublePromise: gate.reason === "staff_promised", brainKeepEstimate: !!opts.brainKeep,
  });
  const removed = r.edits.filter((e) => e.rule === "見積作成宣言の繰り返し").map((e) => e.before.trim());
  return { inp, gate, removed, cleaned: r.cleaned };
}

t("名簿: 既定 off・書き手の印・台帳 #1474", () => {
  const sw = STAGED_SWITCHES.find((s) => s.name === "ESTIMATE_REPORT_NOT_PROMISE");
  assert.ok(sw && sw.defaultStage.kind === "off");
  assert.deepEqual(SWITCH_WRITER_MARK.ESTIMATE_REPORT_NOT_PROMISE, { mark: "estimate_report_not_promise", path: "draft", ledger: 1474 });
  assert.equal(estimateReportNotPromiseOn({}), false);
  assert.equal(estimateReportNotPromiseOn(ON), true);
});

t("20732 の塊: 旧の語に当たるのはカードの締め（送った報告）だけ・物件はカードの見出し", () => {
  assert.ok(STAFF_ESTIMATE_PROMISE_RE.test(BLOCK_20732), "旧の読みは約束と読む（今の本番）");
  const r = readStaffEstimateReport(BLOCK_20732);
  assert.equal(r.legacy, true);
  assert.equal(r.reportOnly, true);
  assert.deepEqual(r.reports, ["🌟最大限割引しました初期費用の御見積書同封させて頂きました！"]);
  assert.deepEqual(r.others, []);
  assert.deepEqual(r.names, ["メゾンA南堀江 1203号室"]);
});

t("23855 の塊: 本当の約束＝報告だけではない（今のまま）", () => {
  const r = readStaffEstimateReport(BLOCK_23855);
  assert.equal(r.legacy, true);
  assert.equal(r.reportOnly, false);
  assert.equal(r.others.length, 1);
});

t("確かめられない言い方が1つでもあれば報告だけと読まない（q327・q208・q072 の形）", () => {
  for (const s of [
    "お送り頂きました2件の物件、募集状況を確認させて頂き、最大限割引させて頂いた初期費用の御見積書とあわせてご連絡させて頂きます😌！！",
    "募集状況と最大限割引しました初期費用御見積しお送りさせて頂きます😌！！",
    "募集中で同じ間取りの最安値のお部屋でお見積書作成しております！！",
    "確認出来次第、最大限割引させて頂いた初期費用の御見積書とあわせてご連絡させて頂きます！！",
  ]) {
    const r = readStaffEstimateReport(`${CARD_20732}\n${s}`);
    assert.equal(r.legacy, true, s);
    assert.equal(r.reportOnly, false, s);
    assert.ok(r.others.includes(s.trim()), s);
  }
});

t("報告の文の中の部屋（q175・q102 の形）・呼びかけは外す", () => {
  const a = readStaffEstimateReport("〇〇さんビルE難波SOUTH 406号室最大限割引しました初期費用の御見積書となります！！");
  assert.equal(a.reportOnly, true);
  assert.deepEqual(a.names, ["ビルE難波SOUTH 406号室"]);
  const b = readStaffEstimateReport("マンションF豊中302号室、最大限割引しました初期費用の御見積書となります！！");
  assert.deepEqual(b.names, ["マンションF豊中 302号室"]);
  const c = readStaffEstimateReport("【コーポG 701号室】 初期費用さらに 🌟110,000円割引させて頂き 初期費用：215,980円\nコーポG 701号室の最大限割引させていただいたお見積書お送りさせていただきました！！");
  assert.equal(c.reportOnly, true);
  assert.ok(c.names.some((x) => x.replace(/\s+/g, "") === "コーポG701号室"));
});

t("カードが2枚: それぞれの見出し・前のカードの締めで止まる", () => {
  const card2 = CARD_20732.replace("🌟メゾンA南堀江 1203号室", "🌟レジデンスH 502");
  const r = readStaffEstimateReport(`${CARD_20732}\n${card2}`);
  assert.equal(r.reportOnly, true);
  assert.deepEqual(r.names, ["メゾンA南堀江 1203号室", "レジデンスH 502"]);
  // 見出しの無い物件確認の締めは、前のカードの締めの所で止まる（前のカードの物件にしない）
  const chk = readStaffEstimateReport(`${CARD_20732}\nこちらの2件現在募集中となります！！\n最大限割引しました御見積書同封させて頂きました！！`);
  assert.equal(chk.reportOnly, true);
  assert.deepEqual(chk.names, ["メゾンA南堀江 1203号室"]);
  // 物件が読めない報告だけ
  const none = readStaffEstimateReport("最大限割引させていただきましたお見積書もお送りさせていただきました！！");
  assert.equal(none.reportOnly, true);
  assert.deepEqual(none.names, []);
});

t("旧の語が無い塊・文をまたいでしか当たらない塊は触らない", () => {
  const r = readStaffEstimateReport("お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！");
  assert.equal(r.legacy, false);
  assert.equal(r.reportOnly, false);
});

t("門の入力: off・旧の旗なし・本当の約束は今のまま／報告だけの時だけ旗を下ろし報告の物件の見積の記録を足す", () => {
  const off = estimateReportGateInputs({ staffBlock: BLOCK_20732, staffPromisedEstimate: true, logs: [], now: NOW, env: OFF });
  assert.deepEqual([off.staffPromisedEstimate, off.applied, off.logs.length], [true, false, 0]);
  const noFlag = estimateReportGateInputs({ staffBlock: BLOCK_20732, staffPromisedEstimate: false, logs: [], now: NOW, env: ON });
  assert.deepEqual([noFlag.staffPromisedEstimate, noFlag.applied, noFlag.logs.length], [false, false, 0]);
  const promise = estimateReportGateInputs({ staffBlock: BLOCK_23855, staffPromisedEstimate: true, logs: [], now: NOW, env: ON });
  assert.deepEqual([promise.staffPromisedEstimate, promise.applied, promise.logs.length], [true, false, 0]);
  const on = estimateReportGateInputs({ staffBlock: BLOCK_20732, staffPromisedEstimate: true, logs: [], now: NOW, env: ON });
  assert.equal(on.staffPromisedEstimate, false);
  assert.equal(on.applied, true);
  assert.deepEqual(on.logs, [{ aix_type: "estimate_sheet", created_at: new Date(NOW).toISOString(), property_names: ["メゾンA南堀江 1203号室"], estimate_sent: true, check_pattern: null }]);
});

t("20732 の当て: off は別の2件への初めての約束を消す（今の本番と同じ）・on は残す", () => {
  const off = runGate(BLOCK_20732, DRAFT_20732, CUR_20732, { env: OFF });
  assert.equal(off.gate.reason, "staff_promised");
  assert.deepEqual(off.removed, [PROMISE_20732]);
  const on = runGate(BLOCK_20732, DRAFT_20732, CUR_20732, { env: ON });
  assert.equal(on.gate.armed, false);
  assert.equal(on.gate.reason, "sent_other_property");
  assert.deepEqual(on.removed, []);
  assert.ok(on.cleaned.includes(PROMISE_20732));
});

t("報告の物件そのものへの言い直しは on でも消す（同じ物件の送付と同じ線）・ブレインが決めた時だけ残す", () => {
  const again = "〇〇さんお世話になっております！！\nメゾンA南堀江 1203号室の最大限割引した初期費用の御見積書を作成しお送りさせて頂きます😊！！";
  const on = runGate(BLOCK_20732, again, ["メゾンA南堀江 1203号室"], { env: ON });
  assert.equal(on.gate.reason, "sent_same_property");
  assert.equal(on.removed.length, 1);
  // 物件が読めない時（ブレインの今の物件が無い）も門は立つ
  const unknown = runGate(BLOCK_20732, again, [], { env: ON });
  assert.equal(unknown.gate.armed, true);
  assert.equal(unknown.removed.length, 1);
  // ブレインが見積の約束を決めた番（brainKeepsRedeclare）: off は二重の約束の厳しい線で消す・on は同じ物件の送付の線（免除あり）で残す
  const offKeep = runGate(BLOCK_20732, again, ["メゾンA南堀江 1203号室"], { env: OFF, brainKeep: true });
  const onKeep = runGate(BLOCK_20732, again, ["メゾンA南堀江 1203号室"], { env: ON, brainKeep: true });
  assert.equal(offKeep.removed.length, 1);
  assert.equal(onKeep.removed.length, 0);
});

t("23855 の当て: 本当の約束の後の言い直しは off も on も消す（変わらない）", () => {
  const draft = "はい😊！！\nコーポDの御見積書は、出来次第お送りさせて頂きます！！";
  const off = runGate(BLOCK_23855, draft, ["コーポD 903号室"], { env: OFF });
  const on = runGate(BLOCK_23855, draft, ["コーポD 903号室"], { env: ON });
  assert.equal(off.gate.reason, "staff_promised");
  assert.deepEqual(on.removed, off.removed);
  assert.equal(on.inp.applied, false);
});

t("消す文は増えない: 塊×今の物件×ブレインの免除×文の組で on の消しは off の消しの中", () => {
  const blocks = [
    BLOCK_20732, BLOCK_23855, `${CARD_20732}\n確認出来次第、最大限割引させて頂いた初期費用の御見積書とあわせてご連絡させて頂きます！！`,
    "〇〇さんビルE難波SOUTH 406号室最大限割引しました初期費用の御見積書となります！！",
    "最大限割引させていただきましたお見積書もお送りさせていただきました！！",
    `${CARD_20732}\nこちらの2件現在募集中となります！！\n最大限割引しました御見積書同封させて頂きました！！`,
    "お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！",
  ];
  const curs = [CUR_20732, ["メゾンA南堀江 1203号室"], ["ビルE難波SOUTH 406号室"], []];
  const drafts = [
    DRAFT_20732,
    "かしこまりました！！\nメゾンA南堀江 1203号室の最大限割引した初期費用の御見積書を作成しお送りさせて頂きます！！",
    "かしこまりました！！\nビルE難波SOUTH 406号室の御見積書をお送りさせて頂きました！！\nお気に召されましたらお部屋ご案内させて頂きます！！",
    "はい😊！！\n御見積書は、出来次第お送りさせて頂きます！！",
  ];
  const logsSet: RedeclareAixLog[][] = [[], [{ aix_type: "estimate_sheet", created_at: new Date(NOW - 3600e3).toISOString(), property_names: ["ビルE難波SOUTH 406号室"], estimate_sent: true, check_pattern: null }]];
  let combos = 0, fewer = 0;
  for (const b of blocks) for (const c of curs) for (const d of drafts) for (const keep of [false, true]) for (const logs of logsSet) for (const costAsk of [false, true]) {
    const off = runGate(b, d, c, { env: OFF, brainKeep: keep, logs, costAsk });
    const on = runGate(b, d, c, { env: ON, brainKeep: keep, logs, costAsk });
    for (const s of on.removed) assert.ok(off.removed.includes(s), `on だけが消した: ${s}｜塊 ${b.slice(0, 30)}`);
    if (on.removed.length < off.removed.length) fewer++;
    combos++;
  }
  assert.ok(combos === blocks.length * curs.length * drafts.length * 2 * logsSet.length * 2);
  assert.ok(fewer > 0, "on で消さなくなる組がある");
  console.log(`  組 ${combos}・on で消さなくなった組 ${fewer}・on だけが消した組 0`);
});

t("route の配線: 門の入力の直しと印・旧の staffPromisedEstimate を直接渡さない", () => {
  const r = readFileSync(join(ROOT, "app/api/generate-reply/route.ts"), "utf8");
  assert.ok(r.includes('import { estimateReportGateInputs } from "@/app/lib/estimate-report-read";'));
  assert.ok(r.includes("const estimateReport = estimateReportGateInputs({ staffBlock: lastStaffMsgForSearch, staffPromisedEstimate, logs: redeclareLogs, now: redeclareNow });"));
  assert.ok(r.includes('if (estimateReport.applied) { noteWriterMark("estimate_report_not_promise");'));
  assert.ok(r.includes("legacy: estimatePromised, logs: estimateReport.logs, now: redeclareNow, currentProperties: redeclareProps,"));
  assert.ok(r.includes("staffPromisedEstimate: estimateReport.staffPromisedEstimate,"));
  const iLogs = r.indexOf("const redeclareLogs = recentAixRows.map(");
  const iRep = r.indexOf("const estimateReport = estimateReportGateInputs(");
  const iGate = r.indexOf("const estimateGate = estimateRedeclareArmed({");
  assert.ok(iLogs > 0 && iRep > iLogs && iGate > iRep);
  // 送った物件・送った名前・空室の旗は本物の記録（redeclareLogs）のまま＝報告の記録は旗の判断にだけ
  assert.ok(r.includes("const estimateSentSameProperty = redeclareLogs.some("));
  assert.ok(r.includes("const estimateSentNames = [...new Set(redeclareLogs.filter("));
  assert.ok(r.includes("const vacancyGate = vacancyRedeclareArmed({ legacy: !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck), logs: redeclareLogs,"));
});

console.log(`\nestimate-report-read: ${n} pass`);
