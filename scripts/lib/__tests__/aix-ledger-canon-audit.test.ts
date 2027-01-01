// 台帳 #2223（2027-01-01 作業員W2）: aix_ledger:reuse／conflict の数え（純関数）。値は作った物だけ。
// 実行: npx tsx scripts/lib/__tests__/aix-ledger-canon-audit.test.ts
import assert from "node:assert/strict";
import {
  detailSrcOf, factDiffFields, canonAuditOf, canonQualityRows, canonLineOf, CANON_REUSE_LINE, CANON_CONFLICT_LINE, type CanonImage,
} from "../aix-ledger-canon-audit";

let n = 0;
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// 出所の札
eq(detailSrcOf("ledger:deepseek-flash"), "ledger", "台帳の写し");
eq(detailSrcOf("pickup_lines"), "pickup", "売上サポの行");
eq(detailSrcOf("pickup_text:deepseek-flash"), "pickup", "売上サポの文字層");
eq(detailSrcOf("transcribe:deepseek-flash"), "reread", "書き写しの読み直し");
eq(detailSrcOf("image:deepseek-flash"), "reread", "旧の画像読み");
eq(detailSrcOf("deepseek-flash"), "reread", "札の頭が無い古い行は読み直し");
eq(detailSrcOf("role:aix-estimate"), "role", "見積の役の行");
eq(detailSrcOf(null), "none", "行なし");
eq(detailSrcOf("  "), "none", "空");

// 欄の比べ: 両方に値がある欄だけ・数は数で・字は形をそろえて
eq(factDiffFields({ rent: 50000, station: "A駅", area_sqm: 20.0 }, { rent: 50000, station: "Ａ", area_sqm: 20.04 }), [], "同じ（全角・駅・0.05 以内）");
eq(factDiffFields({ rent: 50000, admin_fee_yen: 3000 }, { rent: 51000, admin_fee_yen: "3000" }), ["rent"], "家賃だけ違う・字の数も数で比べる");
eq(factDiffFields({ area_sqm: 20 }, { area_sqm: 20.5 }), ["area_sqm"], "㎡ の違い");
eq(factDiffFields({ rent: 50000, walk_minutes: null }, { rent: 50000, walk_minutes: 5 }), [], "片方が空の欄は比べない");
eq(factDiffFields({ floor_plan: "1K" }, { floor_plan: "1ＬＤＫ" }), ["floor_plan"], "間取りの違い（形をそろえても違う）");
eq(factDiffFields({ floor_plan: "1ldk" }, { floor_plan: "1ＬＤＫ" }), [], "大文字小文字・全角は同じ");
eq(factDiffFields({ rent: 1 }, null), null, "片方の表が無い＝比べていない");
eq(factDiffFields({ rent: null }, { station: "A" }), null, "両方に値がある欄が0＝比べていない");
eq(factDiffFields({ status: "vacant", vacancy_date: "3月末" }, { status: "move_out_planned", vacancy_date: "3月末" }), ["status"], "現況の違い");

// まとめ
const im = (p: Partial<CanonImage>): CanonImage => ({ ledgerBefore: true, detailSrc: "reread", factsPresent: true, factsFromLedger: false, diff: [], ...p });
const imgs: CanonImage[] = [
  im({ ledgerBefore: false, detailSrc: "reread" }),                       // 台帳なし＝数えない
  im({ detailSrc: "ledger", factsFromLedger: true, diff: [] }),            // 両方台帳
  im({ detailSrc: "pickup", factsPresent: false, diff: null }),            // 行が正本・facts なし＝両方よし
  im({ detailSrc: "reread", diff: ["rent"] }),                              // 読み直し・食い違い
  im({ detailSrc: "reread", diff: ["rent", "station"] }),
  im({ detailSrc: "ledger", factsFromLedger: false, diff: [] }),            // 詳しい読みは台帳・facts は読み直し（同じ値）
  im({ detailSrc: "none", diff: null }),                                    // 比べられない
  im({ detailSrc: "ledger", factsFromLedger: true, diff: ["rent"] }),      // 台帳から来た facts の差は数えない（同じ読みの後の直し）
];
const a = canonAuditOf(imgs);
eq(a.images, 8, "全部の枚数");
eq(a.withLedger, 7, "台帳があった枚数");
eq(a.detail, { ledger: 3, pickup: 1, reread: 2, role: 0, none: 1 }, "詳しい読みの出所");
eq(a.reuseDetailPct, Math.round((4 / 7) * 1000) / 10, "詳しい読みの reuse＝台帳か売上サポ");
eq([a.factsFromLedger, a.factsPresent], [2, 6], "facts の台帳の印");
eq(a.reuseFactsPct, Math.round((2 / 6) * 1000) / 10, "facts の reuse");
eq(a.reuseBoth, 3, "両方とも台帳（facts なしは詳しい読みだけで決める）");
eq([a.anyDiff, a.compared], [2, 3], "食い違いは読み直した facts だけ（台帳から来た facts・比べられない物は入れない）");
eq(a.byField, { rent: 2, station: 1 }, "欄ごとの数");
eq(canonAuditOf([]).reuseAllPct, null, "0枚は null（0% と書かない）");

const q = canonQualityRows(a, 30);
eq(q.map((r) => `${r.metric}/${r.scope}`), ["aix_ledger:reuse/all", "aix_ledger:reuse/detail", "aix_ledger:reuse/facts", "aix_ledger:conflict/all"], "物差しの行");
eq(q[3].value, 2, "conflict の値＝食い違った枚数");
eq(q[3].n, 3, "conflict の n＝比べた枚数");
eq(canonQualityRows(canonAuditOf([]), 30).map((r) => r.metric), ["aix_ledger:conflict"], "台帳が0枚なら reuse の行は書かない");
const line = canonLineOf(a, 30);
ok(line.includes(`線 ${CANON_REUSE_LINE}%`) && line.includes(`線 ${CANON_CONFLICT_LINE}`), "線の数が1行に出る");
ok(line.includes("conflict 2/3") && line.includes("rent 2・station 1"), "食い違いの数と欄が出る（値は出ない）");
ok(!/50000|A駅/.test(line), "値は出さない");

console.log(`aix-ledger-canon-audit: ${n} ok`);
