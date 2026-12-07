// 2026-12-03 作業員A: 物件オススメの1通目の帖数は資料に字で有る時だけ（竹内さん決め 案A・AIX_REC_JO_FROM_LEDGER_ONLY）
//   文は過去の下書きの実物の行（名前を含まない行だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recJoFromLedgerOnly, recJoMode, joClaimsInText, ledgerJoValues } from "../rec-jo-ledger";

let ok = 0, ng = 0;
function t(name: string, f: () => unknown) { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }

const L1 = "DK約6.3帖に洋室約2.7帖の専有面積27.32㎡の1DKとなります！！";
const L2 = "リビング9帖・洋室8帖の1LDK、専有面積42.3㎡のゆとりあるお部屋です！！";
const L3 = "家賃管理費込80,000円の1K（洋室7.1帖・25.23㎡）となります！！";
const L4 = "洋室6帖のワンルームで、駅徒歩6分となっております！！";
const NOJO = { transcript: "間取タイプ: 1DK\n専有面積: 27.32㎡", lines: ["間取り: 1DK"] };

t("既定 off・=shadow・=on", () => recJoMode({}) === "off" && recJoMode({ AIX_REC_JO_FROM_LEDGER_ONLY: "shadow" }) === "shadow" && recJoMode({ AIX_REC_JO_FROM_LEDGER_ONLY: "on" }) === "on");
t("主張を読む（全角・小数・畳）", () => { const c = joClaimsInText("ＤＫ６．３帖・和室6畳・25.3㎡"); return c.length === 2 && c[0].value === 6.3 && c[1].value === 6; });
t("台帳の帖: 帖の字・洋6・LDK10.3 を読み、㎡・階・分は読まない", () => { const v = ledgerJoValues({ transcript: "洋室 6.3帖\nLDK10.3 洋6\n専有面積 25.3㎡ 2階 徒歩6分" }); return v.includes(6.3) && v.includes(10.3) && v.includes(6) && !v.includes(25.3) && !v.includes(2); });
t("off は何もしない", () => { const r = recJoFromLedgerOnly(L1, NOJO, "off"); return r.text === L1 && r.removed.length === 0; });
t("台帳が無い時は外さない", () => { const r = recJoFromLedgerOnly(L1, null, "on"); return r.skipped === "no_ledger" && r.text === L1; });
t("書き起こしが空の時も外さない", () => { const r = recJoFromLedgerOnly(L1, { transcript: "", lines: [] }, "on"); return r.skipped === "no_ledger" && r.text === L1; });
t("shadow は文を変えず、外すはずと外した後を返す", () => { const r = recJoFromLedgerOnly(L1, NOJO, "shadow"); return r.text === L1 && r.removed.length === 2 && r.after === "DKに洋室の専有面積27.32㎡の1DKとなります！！"; });
t("on: 「リビング9帖・洋室8帖」→「リビング・洋室」", () => recJoFromLedgerOnly(L2, NOJO, "on").text === "リビング・洋室の1LDK、専有面積42.3㎡のゆとりあるお部屋です！！");
t("on: 括弧の中「（洋室7.1帖・25.23㎡）」→「（洋室・25.23㎡）」", () => recJoFromLedgerOnly(L3, NOJO, "on").text === "家賃管理費込80,000円の1K（洋室・25.23㎡）となります！！");
t("資料に字で有る帖は残す", () => { const r = recJoFromLedgerOnly(L2, { transcript: "LDK 9帖 洋室 8帖" }, "on"); return r.text === L2 && r.kept.length === 2 && r.removed.length === 0; });
t("片方だけ有る時は無い方だけ外す", () => { const r = recJoFromLedgerOnly(L2, { transcript: "洋室 8.0帖" }, "on"); return r.text === "リビング・洋室8帖の1LDK、専有面積42.3㎡のゆとりあるお部屋です！！" && r.removed.join() === "9帖"; });
t("「6帖のワンルーム」→「洋室のワンルーム」（部屋の言葉は残す）", () => recJoFromLedgerOnly(L4, NOJO, "on").text === "洋室のワンルームで、駅徒歩6分となっております！！");
t("帖の無い文は触らない", () => { const s = "専有面積25.3㎡の1Kです！！"; return recJoFromLedgerOnly(s, NOJO, "on").text === s; });
const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
t("配線: 物件オススメの出口で mode≠off の時だけ・資料＝台帳＋売上サポの資料・on の時だけ文を変える", () => route.includes("rj.recJoFromLedgerOnly(message_text, rjDoc, rjMode)") && route.includes("if (rjMode === \"on\") message_text = rjRes.text;") && route.includes("pickupRowsForFacts.map((r) => r.pdf_text ?? \"\")"));
console.log(`rec-jo-ledger: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
