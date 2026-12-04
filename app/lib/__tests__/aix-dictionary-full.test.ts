// npx tsx app/lib/__tests__/aix-dictionary-full.test.ts
// 2026-12-04 作業員A（台帳 #688 の続き・AIX_DICTIONARY_FULL 既定 off）: 辞書の1行に使う時を足し、前提だけの6種類も出す
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixDictionaryLine, aixDictionaryFullLine, aixDictionaryLineFor, aixDictionaryAnyOn, aixDictionaryFullOn, aixWhenOf, AIX_DICTIONARY, AIX_DICTIONARY_FULL_ONLY } from "../aix-dictionary";
import { AIX_CATALOG } from "../aix-catalog";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const ON = { AIX_DICTIONARY_FULL: "on" };

t("既定 off・どちらかで on", () => !aixDictionaryFullOn({}) && !aixDictionaryAnyOn({}) && aixDictionaryAnyOn(ON) && aixDictionaryAnyOn({ AIX_DICTIONARY_LINE: "on" }));
t("off（LINE だけ）の1行は今と同じ", () => aixDictionaryLineFor(["estimate_sheet"], { AIX_DICTIONARY_LINE: "on" }) === aixDictionaryLine(["estimate_sheet"]) && aixDictionaryLineFor(["cost_breakdown"], {}) === "");
t("使う時はカタログの when から引く（同じ文を2か所に書かない）", () => { const cat = AIX_CATALOG.find((c) => c.aixType === "estimate_sheet")!.when; return aixWhenOf("estimate_sheet", 999) === cat.replace(/\s+/g, " ").trim(); });
t("全部入りの1行: 使う時・前提・手本・境目は別の行と書く", () => { const l = aixDictionaryFullLine(["estimate_sheet"]); return l.includes("使う時＝") && l.includes("前提＝見積を出す物件") && l.includes("手本＝お客様") && l.includes("境目は別の行"); });
t("前提だけの6種類は全部入りの時だけ出る（手本なし）", () => { const l = aixDictionaryFullLine(["cost_breakdown"]); return l.includes("前提＝御見積書を送ってある") && !l.includes("手本＝") && aixDictionaryLine(["cost_breakdown"]) === ""; });
t("6種類はブレインが選べる種類でカタログに有る・前の10種類と重ならない", () => Object.keys(AIX_DICTIONARY_FULL_ONLY).length === 6 && Object.keys(AIX_DICTIONARY_FULL_ONLY).every((k) => !AIX_DICTIONARY[k] && AIX_CATALOG.some((c) => c.aixType === k && c.brainSelectable)));
t("ピッカー付き（property_check_result/unavailable）も種類で引く・2つまで", () => { const l = aixDictionaryFullLine(["property_check_result/unavailable", "estimate_sheet", "viewing_invite"]); return l.includes("property_check_result:") && l.includes("estimate_sheet:") && !l.includes("viewing_invite:"); });
t("お名前・電話の形が入っていない（字は短く）", () => { const l = aixDictionaryFullLine(Object.keys({ ...AIX_DICTIONARY, ...AIX_DICTIONARY_FULL_ONLY })); return !/様[」『]|\d{3}-\d{4}-\d{4}/.test(l) && l.length < 700; });
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: brain-core は1行のまま（AnyOn と LineFor に差し替えただけ）", () => bc.includes("if (ad.aixDictionaryAnyOn() && ar.loc?.next?.aix?.length) { const dl = ad.aixDictionaryLineFor(ar.loc.next.aix);") && !bc.includes("ad.aixDictionaryLineOn()"));
console.log(`aix-dictionary-full: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
