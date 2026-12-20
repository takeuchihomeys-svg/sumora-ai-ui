// app/lib/__tests__/search-audit-count.test.ts — 検索の回の件数の穴を手順の印から補う（SEARCH_AUDIT_COUNT_FROM_STEPS・作業員D・2026-12-09）
//   実物の印の文（search_audits.steps の d）をそのまま使う
import { countFromSteps, resultWithStepCount, searchAuditCountFromStepsOn } from "../search-audit-count";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

t("既定 off", !searchAuditCountFromStepsOn({}));
const steps = [
  { k: "page:search_armed", d: "物件取得のリロード生存印 検索click直前" },
  { k: "dl:flow_atom_ok_after_search_rows", d: "rows=67" },
  { k: "dl:list_flow_grasp", d: "list_start vfdf8826d list有 next有 行21 AD未 1ページのみ 揃い" },
  { k: "dl:pager_read", d: "番号[1,2] 今2 次無 元=row 葉=td.pager:1:押 td.pager_curren:2:今 次oc=-" },
  { k: "result", d: "rows=undefined sent=undefined" },
];
const c = countFromSteps(steps);
t("rows=67・行21・番号[1,2] を読む", !!c && c.rows_after_search === 67 && c.list_rows === 21 && c.pages === 2, c);
t("「result rows=undefined」は読まない", !!c && !c.from.includes("result"), c);
const z = countFromSteps([{ k: "dl:flow_atom_gap_after_search_rows", d: "rows0" }]);
t("rows0 は 0", !!z && z.rows_after_search === 0, z);
t("手がかりが無ければ null", countFromSteps([{ k: "page:ward", d: null }, { k: "fill_progress", d: "x" }]) === null);
t("配列でなければ null", countFromSteps(null) === null && countFromSteps({}) === null);
t("件数がある result には足さない", resultWithStepCount({ property_count: 33 }, steps) === null);
const r = resultWithStepCount({ sent_selected: 2 }, steps);
t("件数の無い result には count_from_steps を足す（元の欄は残す）", !!r && r.sent_selected === 2 && (r.count_from_steps as { rows_after_search: number }).rows_after_search === 67, r);
t("result が空でも足す", !!resultWithStepCount(null, steps));

console.log(`search-audit-count: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
