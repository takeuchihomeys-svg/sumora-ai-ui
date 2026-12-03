// 2026-12-03 作業員A: 売上サポの行が無い物件オススメに、押下で読んだ台帳の設備の言葉だけを渡す（AIX_PROPERTY_FACTS_LEDGER・#476）
//   台帳の行は直近の物件オススメの台帳（aix_generate_log.property_details.ledger.lines）の設備の行の実物の形（名前・住所は含まない行だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ledgerFactsNote, ledgerFactsMark, propertyFactsLedgerOn, trackSettled, settledNow } from "../property-facts-line";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
const ON = { AIX_PROPERTY_FACTS_LEDGER: "on" };
const LED = { lines: [
  "所在地: 大阪市〇〇区〇〇1丁目",
  "賃料: 6.5万円 / 管理費: 5,000円",
  "間取り: 1K（洋室7.5帖・25.3㎡）",
  "設備: 角部屋・給湯器（ガス）・ガスコンロ（2口）・システムキッチン・浴室乾燥機・シャワートイレ・洗髪洗面化粧台・バス・トイレ別・洗濯機置場（室内）・エアコン・ネット使用料不要・オートロック",
  "号室: 301",
] };

(async () => {
  await t("既定 off は空", () => ledgerFactsNote(LED, false, {}) === "" && !propertyFactsLedgerOn({}));
  await t("on: 設備の行の言葉を並べる", () => { const n = ledgerFactsNote(LED, false, ON); return n.includes("設備:") && n.includes("浴室乾燥機") && n.includes("オートロック") && n.includes("角部屋") && n.includes("ネット使用料不要"); });
  await t("on: 帖数・㎡・金額・号室・所在地は入らない（数字なし）", () => { const n = ledgerFactsNote(LED, false, ON); return !/\d+(?:\.\d+)?\s*(?:帖|畳|㎡|円|万)/.test(n) && !n.includes("301") && !n.includes("大阪市") && !n.includes("6.5"); });
  await t("on: 売上サポの行がある時は今のまま（台帳で上書きしない）", () => ledgerFactsNote(LED, true, ON) === "");
  await t("on: 台帳が無い・設備の行が無い時は空", () => ledgerFactsNote(null, false, ON) === "" && ledgerFactsNote({ lines: ["賃料: 6万円"] }, false, ON) === "");
  await t("on: インフラの語（都市ガス・給湯 等）は落とす", () => !ledgerFactsNote({ lines: ["設備: 水道公営、都市ガス、排水下水、給湯、独立洗面台"] }, false, ON).includes("都市ガス"));
  await t("待たない: 済んでいない約束は null・済んだら値", async () => {
    let res: (v: string) => void = () => {};
    const p = trackSettled(new Promise<string>((r) => { res = r; }));
    const before = settledNow(p);
    res("x"); await p; await Promise.resolve();
    return before === null && settledNow(p) === "x" && settledNow(null) === null;
  });
  // 2026-12-03 C の測り: 括弧の修飾を前に付けて残す（実物の台帳の行の形）
  const REAL = { lines: ["設備: 角部屋・風呂・トイレ（水洗）・洗面台（独立）・暖房便座・バス・トイレ別・インターホン（カメラ付き）・エレベーター・バルコニー/ベランダ", "設備: 洗濯機置場（室内）・ガスコンロ（2口）・給湯器（ガス）・追焚機能"] };
  await t("括弧の修飾: 洗面台（独立）→独立洗面台・洗濯機置場（室内）→室内洗濯機置場・インターホン（カメラ付き）→カメラ付きインターホン", () => { const n = ledgerFactsNote(REAL, false, ON); return n.includes("独立洗面台") && n.includes("室内洗濯機置場") && n.includes("カメラ付きインターホン") && !/、洗面台、/.test(n); });
  await t("「バス・トイレ別」は割らない", () => { const n = ledgerFactsNote(REAL, false, ON); return n.includes("バス・トイレ別") && !/、バス、/.test(n) && !/、トイレ別/.test(n); });
  await t("洗髪洗面化粧台は独立洗面台に読み替えない（#479）", () => { const n = ledgerFactsNote({ lines: ["設備: 洗髪洗面化粧台・バス・トイレ別"] }, false, ON); return n.includes("洗髪洗面化粧台") && !n.includes("独立洗面台"); });
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: 台帳の読みは今の1回（trackSettled で包む）・文の材料は訴求の材料の後・行がある時は渡さない", () => route.includes(".trackSettled(import(\"@/app/lib/image-read-ledger\")") && route.includes("${recAppeal.note}${recLedgerFactsNote}") && route.includes("settledNow(recLedgerPromise), pickupRowsForFacts.length > 0)"));
  // 2026-12-03 統括役: on の後の本番で載った率を見る印（言葉は残さず数だけ）
  await t("印: off／行あり／未読／設備なし／載った", () => {
    const a = ledgerFactsMark(LED, false, {}), b = ledgerFactsMark(LED, true, ON), c = ledgerFactsMark(null, false, ON);
    const d = ledgerFactsMark({ lines: ["所在地: 大阪市〇〇区", "賃料: 6.5万円"] }, false, ON), e = ledgerFactsMark(LED, false, ON);
    return a.state === "off" && b.state === "pickup_row" && c.state === "not_ready" && d.state === "no_equipment" && e.state === "in" && e.words >= 5 && !JSON.stringify(e).includes("オートロック");
  });
  // 2026-12-04 統括役の見回り: off の時は入れ物の様子（外か・表の読みが時間切れか）を残す
  await t("印の stage: 入れ物の外は null・時間切れは fellBack・表に all があれば off にならない", async () => {
    const ss = await import("../switch-stage");
    const outside = ledgerFactsMark(LED, false, {});
    const fell = ss.runWithSwitchStage({ conversationId: "c", overrides: [], loadedAt: 0, fellBack: true }, () => ledgerFactsMark(LED, false, {}));
    const ok = ss.runWithSwitchStage({ conversationId: "c", overrides: [{ switch_name: "AIX_PROPERTY_FACTS_LEDGER", stage: "all" }], loadedAt: 0, fellBack: false }, () => ledgerFactsMark(LED, false, {}));
    return outside.state === "off" && outside.stage === null && fell.state === "off" && fell.stage?.fellBack === true && fell.stage.rows === 0 && ok.state === "in" && ok.stage === undefined;
  });
  await t("配線: 印を生成ログの conditions_snapshot.ledger_facts に残す", () => route.includes("conditionsSnapshot.ledger_facts = (await import(\"@/app/lib/property-facts-line\")).ledgerFactsMark("));
  console.log(`ledger-facts-note: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
