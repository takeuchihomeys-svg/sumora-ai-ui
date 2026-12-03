// 2026-12-03 作業員A: 本番の物件オススメで台帳の事実が載った率（scripts/lib/ledger-facts-rate.ts）
import { summarizeLedgerFactsRate, ledgerFactsRateLine, type RateRow } from "../ledger-facts-rate";

let ok = 0, ng = 0;
function t(name: string, f: () => unknown) { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
const r = (conv8: string, state: string | null, words = 0, extra: Partial<RateRow> = {}): RateRow => ({ conv8, mark: state ? { state, words } : null, guardSkipped: null, ledgerLater: false, ...extra });

const rows = [r("aaaa1111", "in", 6), r("bbbb2222", "in", 4), r("cccc3333", "not_ready"), r("dddd4444", "no_equipment"), r("eeee5555", "pickup_row"), r("ffff6666", null, 0, { guardSkipped: "ledger_not_ready", ledgerLater: true })];
const s = summarizeLedgerFactsRate(rows);
t("数: 全6・印5・印なし1", () => s.total === 6 && s.marked === 5 && s.unmarked.total === 1 && s.unmarked.guardNotReady === 1 && s.unmarked.ledgerLater === 1);
t("率: 対象は pickup_row を除く4件の中の2件＝50%・全部の中 40%", () => s.inRate === 0.5 && s.inRateAll === 0.4);
t("載った時の言葉の平均 5", () => s.avgWords === 5);
t("間に合わなかった会話は頭8字だけ", () => s.notReadyConvs.length === 1 && s.notReadyConvs[0] === "cccc3333");
t("朝の1行に率と内訳", () => { const l = ledgerFactsRateLine(s); return l.includes("50.0%") && l.includes("in 2") && l.includes("not_ready 1"); });
t("印が0件の時は配線の前と書く", () => ledgerFactsRateLine(summarizeLedgerFactsRate([r("x", null)])).includes("印のある物件オススメ 0件"));
t("空は率なし", () => { const e = summarizeLedgerFactsRate([]); return e.inRate === null && e.inRateAll === null; });
t("off の元: 外・時間切れ・表は読めた・様子なし", () => { const o = summarizeLedgerFactsRate([{ conv8: "a", mark: { state: "off", stage: null }, guardSkipped: null, ledgerLater: false }, { conv8: "b", mark: { state: "off", stage: { fellBack: true, rows: 0 } }, guardSkipped: null, ledgerLater: false }, { conv8: "c", mark: { state: "off", stage: { fellBack: false, rows: 9 } }, guardSkipped: null, ledgerLater: false }, { conv8: "d", mark: { state: "off" }, guardSkipped: null, ledgerLater: false }]).offWhy; return o.outside === 1 && o.fellBack === 1 && o.tableRead === 1 && o.unknown === 1; });
console.log(`ledger-facts-rate: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
