// scripts/lib/__tests__/ledger-dedup.test.ts — 台帳に足す前の重ね防止（2026-12-10 作業員F・統括役の頼み）
// 実行: npx tsx scripts/lib/__tests__/ledger-dedup.test.ts
import assert from "node:assert/strict";
import { titleHeadOf, findOpenDuplicate, mergeNextStep, duplicateGroups, type OpenRow } from "../ledger-dedup";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; void name; };

// 実物の形（12/10 朝の ROUTE_SUBSTATE_ALSO_AT・4回足されていた）
const ROWS: OpenRow[] = [
  { id: 700, title: "ROUTE_SUBSTATE_ALSO_AT: 状態の葉も同時に見る", stage: "on", switch_name: "ROUTE_SUBSTATE_ALSO_AT", next_step: "本番 all" },
  { id: 1019, title: "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT（本番に入って7日で印 rsa が0回・40番・#700）", stage: "todo", switch_name: null, next_step: "#700 の印が出ない" },
  { id: 1032, title: "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT（本番に入って7日で印 rsa が0回・52番・#700）", stage: "todo", switch_name: null },
  { id: 1051, title: "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT（本番に入って7日で印 rsa が0回・61番・#700）", stage: "todo", switch_name: null },
  { id: 1077, title: "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT（本番に入って7日で印 rsa が0回・70番・#700）", stage: "todo", switch_name: null },
  { id: 900, title: "連携: 印が無い 作業員D（ブレイン 3件・AIX・出口 1件）", stage: "todo", switch_name: null },
  { id: 901, title: "連携: 印が無い 作業員D（ブレイン 3件・AIX・出口 1件）", stage: "dropped", switch_name: null },
  { id: 950, title: "連携: 届いていない OLD_SW（…）", stage: "done", switch_name: null },
];

t("題の頭は「（」の前", () => {
  assert.equal(titleHeadOf("連携: 届いていない ROUTE_SUBSTATE_ALSO_AT（本番に入って7日で…）"), "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT");
  assert.equal(titleHeadOf("  連携:  印が無い 作業員D "), "連携: 印が無い 作業員D");
});

t("題の頭が同じ開いた行があれば一番古い行に重ねる（番の数が違っても同じ）", () => {
  const d = findOpenDuplicate(ROWS, { title: "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT", switchName: "ROUTE_SUBSTATE_ALSO_AT" });
  assert.equal(d?.id, 1019);
});

t("題の頭の行が無ければ switch_name が同じ開いた行に重ねる", () => {
  const only = ROWS.filter((r) => r.id === 700);
  assert.equal(findOpenDuplicate(only, { title: "連携: 届いていない ROUTE_SUBSTATE_ALSO_AT", switchName: "ROUTE_SUBSTATE_ALSO_AT" })?.id, 700);
});

t("done・dropped の行には重ねない（無ければ null＝足す）", () => {
  assert.equal(findOpenDuplicate(ROWS, { title: "連携: 届いていない OLD_SW" }), null);
  assert.equal(findOpenDuplicate(ROWS.filter((r) => r.id === 901), { title: "連携: 印が無い 作業員D" }), null);
  assert.equal(findOpenDuplicate(ROWS, { title: "連携: 届いていない NEW_SW", switchName: "NEW_SW" }), null);
});

t("next_step は前に足す・同じ一言は書かない（毎朝同じ文で更新しない）", () => {
  assert.equal(mergeNextStep("前の手", "印が出ない", "12/10"), "12/10 印が出ない／前: 前の手");
  assert.equal(mergeNextStep("12/10 印が出ない／前: 前の手", "印が出ない", "12/11"), null);
  assert.equal(mergeNextStep(null, "印が出ない", "12/10"), "12/10 印が出ない");
  assert.equal(mergeNextStep("x", "", "12/10"), null);
  assert.equal(mergeNextStep("a".repeat(2000), "b", "12/10")!.length, 1500);
});

t("重なりの組: 題の全文（system-check と同じ）と題の頭", () => {
  const g = duplicateGroups(ROWS);
  assert.equal(g.extraByTitle, 0); // 番の数が違うので全文では重ならない
  assert.equal(g.extraByHead, 3);
  assert.deepEqual(g.byHead[0].map((r) => r.id), [1019, 1032, 1051, 1077]);
  const same = duplicateGroups([...ROWS, { id: 1080, title: "連携: 印が無い 作業員D（ブレイン 3件・AIX・出口 1件）", stage: "todo" }]);
  assert.equal(same.extraByTitle, 1);
});

t("題の頭が12字未満は頭で重ねない（全文が同じ物だけ）", () => {
  const short: OpenRow[] = [
    { id: 562, title: "記録に残らない（印の欄）", stage: "on" },
    { id: 564, title: "記録に残らない（AIX の札）", stage: "todo" },
  ];
  assert.equal(findOpenDuplicate(short, { title: "記録に残らない（見積の額）" }), null);
  assert.equal(findOpenDuplicate(short, { title: "記録に残らない（AIX の札）" })?.id, 564);
  assert.equal(duplicateGroups(short).extraByHead, 0);
});

console.log(`ok ${n}`);
