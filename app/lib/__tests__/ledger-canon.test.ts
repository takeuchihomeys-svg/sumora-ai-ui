// 台帳 #2223（2027-01-01 作業員W2）: AIX の読み（台帳）を正本にする引く順・使ってよいか・写し方・印と、読み口の配線の順番（構造）を見る。
// 実行: npx tsx app/lib/__tests__/ledger-canon.test.ts（偽の DB の env で）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ledgerCanonOn, ledgerLookupOrder, tableLedgerUsable, detailRowFromLedger, isLedgerRead, withLedgerMark, LEDGER_READ_RAW, LEDGER_FROM_JA,
} from "../ledger-canon";
import { runWithSwitchStage, STAGED_SWITCHES } from "../switch-stage";
import { readResultFromLedger, type ImageLedger } from "../image-read-ledger";

let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); n++; };

// ── スイッチ: 既定 off・段で読む ─────────────────────────────
const sw = STAGED_SWITCHES.find((s) => s.name === "AIX_LEDGER_CANON");
ok(sw && sw.defaultStage.kind === "off", "AIX_LEDGER_CANON は段の名簿にあり既定 off");
eq(ledgerCanonOn({}), false, "env なし＝off");
const ctx = (stage: string | null) => ({ conversationId: "00000000-0000-0000-0000-000000000001", overrides: stage ? [{ switch_name: "AIX_LEDGER_CANON", stage }] : [], loadedAt: 0, fellBack: false });
eq(runWithSwitchStage(ctx("all"), () => ledgerCanonOn({})), true, "表の all で on");
eq(runWithSwitchStage(ctx("off"), () => ledgerCanonOn({ AIX_LEDGER_CANON: "on" })), false, "表の off は env より先");

// ── 引く順: off は今まで通り・on は表の URL を生成ログより先・指紋は持っている時だけ最後 ─────
eq(ledgerLookupOrder(false, false), ["mem", "aix_log"], "off＝覚え→生成ログ（今まで通り）");
eq(ledgerLookupOrder(false, true), ["mem", "aix_log"], "off は指紋があっても表を見ない");
eq(ledgerLookupOrder(true, false), ["mem", "table_url", "aix_log"], "on・指紋なし");
eq(ledgerLookupOrder(true, true), ["mem", "table_url", "aix_log", "table_hash"], "on・指紋あり＝指紋は最後");
for (const on of [false, true]) for (const h of [false, true]) {
  const o = ledgerLookupOrder(on, h);
  eq(o[0], "mem", "いつも覚えが先");
  eq(new Set(o).size, o.length, "同じ所を2回引かない");
  ok(o.every((x) => x in LEDGER_FROM_JA), "言葉の表に全部ある");
}

// ── 表の台帳を使ってよいか: 同じ会話は何でも・別の会話は物件の資料だけ ─────
const C1 = "c1", C2 = "c2";
eq(tableLedgerUsable({ isProperty: true, kind: "property" }, C1, C1), true, "同じ会話の物件");
eq(tableLedgerUsable({ isProperty: false, kind: "estimate" }, C1, C1), true, "同じ会話なら見積でも（その会話の読み）");
eq(tableLedgerUsable({ isProperty: true, kind: "property" }, C2, C1), true, "別の会話でも物件の資料の台帳は使える");
eq(tableLedgerUsable({ isProperty: false, kind: "estimate" }, C2, C1), false, "別の会話の見積は使わない（物件でない本文を会話をまたがせない）");
eq(tableLedgerUsable({ isProperty: false, kind: "property" }, C2, C1), false, "物件の印が無い台帳は別の会話で使わない");
eq(tableLedgerUsable({ isProperty: true, kind: "property" }, null, C1), true, "行の会話が空でも物件の資料は使える");
eq(tableLedgerUsable({ isProperty: false, kind: "other" }, null, C1), false, "行の会話が空の物件でない台帳は使わない");
eq(tableLedgerUsable(null, C1, C1), false, "台帳が無い");

// ── image_details への写し: 物件の資料で条件の行がある時だけ ─────
const L = (p: Partial<ImageLedger>): ImageLedger => ({ v: 1, hash: null, url: "https://x/a.png", kind: "property", transcript: "（作った書き写し）", truncated: false, items: [], isProperty: true, lines: ["間取り: 1K", "  ", "現況: 空室 "], facts: { stations: [], adminFee: null, parking: null, areaSqm: null, jo: [], address: null, washbasin: null }, model: "m1", at: "2027-01-01T00:00:00Z", ...p });
eq(detailRowFromLedger(L({}), "https://x/b.png", C1), { image_url: "https://x/b.png", conversation_id: C1, kind: "property", lines: ["間取り: 1K", "現況: 空室"], model: "ledger:m1" }, "行を整えて写す・URL は送った画像の物・model は ledger:");
eq(detailRowFromLedger(L({ lines: [] }), "u", C1), null, "行が無い台帳は写さない（読み直しの道へ）");
eq(detailRowFromLedger(L({ lines: [" ", ""] }), "u", C1), null, "空白だけの行は無い扱い");
eq(detailRowFromLedger(L({ isProperty: false }), "u", C1), null, "物件の印が無い台帳は写さない");
eq(detailRowFromLedger(L({ kind: "estimate" }), "u", C1), null, "見積の台帳は写さない");
eq(detailRowFromLedger(null, "u", C1), null, "台帳なし");
eq(detailRowFromLedger(L({}), "", C1), null, "URL なし");
eq(detailRowFromLedger(L({ model: "" }), "u", null)?.model, "ledger:?", "モデルが空でも ledger: の頭は付く");

// ── 台帳から来た読みの印: readResultFromLedger の raw と同じ字 ─────
const rr = readResultFromLedger(L({ items: [{ propertyName: "（作った名前）", roomNumber: "101" }] }));
eq(rr.raw, LEDGER_READ_RAW, "readResultFromLedger の印と同じ字（片方を変えたら止まる）");
eq(isLedgerRead(rr.raw), true, "台帳の読みと分かる");
eq(isLedgerRead("{\"items\":[]}"), false, "DeepSeek の読みは台帳ではない");
eq(isLedgerRead(readResultFromLedger(L({ items: [] })).raw), false, "物件の無い台帳の結果は印なし（facts を作らない道）");
eq(isLedgerRead(null), false, "空");

// ── facts の印: on かつ台帳の時だけ read_from・src は変えない ─────
const base = { rent: 50000, src: "image", model: "m" };
eq(withLedgerMark(base, true, false), base, "off は同じ物（1字も変わらない）");
eq(withLedgerMark(base, false, true), base, "台帳でない読みは印なし");
eq(withLedgerMark(base, true, true), { ...base, read_from: "ledger" }, "on・台帳＝read_from=ledger");
eq(withLedgerMark(base, true, true).src, "image", "src は変えない（他の読み口が見ている）");

// ── 配線の構造（文言の有無でなく順番）─────────────────────────
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
{
  const s = src("image-read-ledger.ts");
  const body = s.slice(s.indexOf("export async function findStoredLedger"), s.indexOf("async function ledgerFromCanonTable"));
  ok(/for \(const from of ledgerLookupOrder\(on, !!opts\.hash\)\)/.test(body), "findStoredLedger は引く順の純関数で回す（順を手で書かない）");
  ok(!/from\("aix_generate_log"\)/.test(body), "findStoredLedger の本体に生成ログの読みを直に書かない（ledgerFromAixLog に1つ）");
  const canon = s.slice(s.indexOf("async function ledgerFromCanonTable"), s.indexOf("async function ledgerFromAixLog"));
  ok(canon.indexOf("tableLedgerUsable(") > 0 && canon.indexOf("tableLedgerUsable(") < canon.indexOf("memPut(out)"), "表の台帳は使ってよいか確かめてから覚える");
  const lo = s.slice(s.indexOf("export async function loadOrReadLedger"), s.indexOf("export function readLedgerFreshForTest"));
  ok(lo.indexOf("findStoredLedger(") < lo.indexOf("readLedger(url"), "loadOrReadLedger は引いてから読む");
  ok(/if \(ledgerCanonOn\(\)\) await store\.saveLedgerRow\(copy/.test(lo), "指紋で当たった別の URL は on の時だけ表に残す");
}
{
  const s = src("image-detail-store.ts");
  const ens = s.slice(s.indexOf("export async function ensureImageDetail"));
  const iRow = ens.indexOf("detailFromPickupRow(imageUrl"), iLed = ens.indexOf("detailFromLedger(imageUrl"), iProp = ens.indexOf("detailFromPickupByProperty(imageUrl");
  const iRead = ens.indexOf("readPropertyImageDetailByTranscript(imageUrl");
  const iCut = ens.indexOf("loadDeepseekCutoff"), iDoc = ens.indexOf("sentImageIsDocTurn");
  ok(iCut > 0 && iDoc > 0 && iCut < iLed && iDoc < iLed, "申込中の線・書類の番の守りは台帳の写しより先（守りを飛ばさない）");
  ok(iRow > 0 && iRow < iLed, "売上サポの行（URL・行 ID）を台帳より先に見る（行が正本）");
  ok(iLed < iProp, "台帳は物件名で結ぶ道（物件名の読みを起こしうる）より先");
  ok(iLed < iRead, "台帳は書き写しの読み直しより先");
  ok(/const fromLedger = fromPickupRow \? null : await detailFromLedger/.test(ens), "行に結べた時は台帳を見ない");
  const fn = s.slice(s.indexOf("async function detailFromLedger"), s.indexOf("export async function primeImageDetailsFromPickups"));
  ok(fn.indexOf("if (!ledgerCanonOn()) return null") > 0 && fn.indexOf("if (!ledgerCanonOn()) return null") < fn.indexOf("findStoredLedger("), "off の時は表も生成ログも引かない");
}
{
  const s = src("sent-image-record.ts");
  ok(/withLedgerMark\(\{ \.\.\.g\.facts, src: "image"/.test(s), "送った後の値は印の関数を通す");
  ok(/isLedgerRead\(read\.raw\) && !retriedThin/.test(s), "欄の少ない読みを読み直した時は台帳の印を付けない");
}

console.log(`ledger-canon: ${n} ok`);
