// app/lib/__tests__/customer-merged.test.ts — 写しのお客様の行の印（作業員D・2026-12-09・竹内さんの決め 12/09）
import { MERGED_STATUS, NOT_MERGED_OR, withMergedMemo, mergedIntoOf, isMergedStatus } from "../customer-merged";
import { EXCLUDED_STATUS } from "../auto-search-plan";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const REAL = "671ecc00-3096-4cb8-bc69-7bcca09a75b0";
const m = withMergedMemo("前からのメモ", REAL, "同じ LINE の人の重複の行");
t("memo の先頭に1行・前のメモは残す", m.startsWith(`写し: 本物 ${REAL}`) && m.endsWith("前からのメモ"), m);
t("2回足さない", withMergedMemo(m, REAL, "x") === m);
t("空の memo", withMergedMemo(null, REAL, "x").startsWith("写し: 本物"));
t("寄せ先を読める", mergedIntoOf(m) === REAL && mergedIntoOf("ふつうのメモ") === null);
t("印の判定", isMergedStatus(MERGED_STATUS) && !isMergedStatus("hot"));
t("空の status の行は外さない形", NOT_MERGED_OR === "status.is.null,status.neq.merged");
t("自動の物件検索は印の行を外す", EXCLUDED_STATUS.has(MERGED_STATUS));
console.log(`customer-merged: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
