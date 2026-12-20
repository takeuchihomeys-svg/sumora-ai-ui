// app/lib/__tests__/staff-todo-condition-cue.test.ts — やることリストの「条件の確認」の行（2026-12-08 作業員A・案 B・WORKPLACE_AREA_CUE）
// 実行: npx tsx app/lib/__tests__/staff-todo-condition-cue.test.ts
import { buildStaffTodoList, renderStaffTodoList, type TodoInput } from "../staff-todo-list";
import { todoItemTitle } from "../staff-todo-two-line";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const AT = Date.parse("2026-12-08T14:00:00+09:00");
const conv = (id: string, status = "proposing") => ({ id, customer_name: "（作り物）", account: "A", status, is_post_apply: false });
const base = (): TodoInput => ({ atMs: AT, conversations: [conv("c-1"), conv("c-2", "applying")], aixItems: [], promises: [], facts: [], viewings: [], messages: [] });
const cue = (cid: string, h: number, line = "条件の変更の案（要確認）: 通勤先＝南森町駅・天満駅・扇町駅／希望エリアに JR沿線 を足す") =>
  ({ conversation_id: cid, message_at: new Date(AT - h * 3600_000).toISOString(), line, evidence: "あと職場が南森町、天満、扇町が近いみたいなので…JR沿線も視野に" });

t("案が無ければ行を作らない（今と同じ）", buildStaffTodoList(base()).customers.length === 0);
const l = buildStaffTodoList({ ...base(), conditionCues: [cue("c-1", 2), cue("c-1", 30, "古い案")] });
const its = l.customers.flatMap((c) => c.items).filter((i) => i.source === "condition_cue");
t("1会話1行・新しい案", its.length === 1 && its[0].task.startsWith("条件の変更の案（要確認）: 通勤先＝南森町駅"), its);
t("行の種類は「条件の確認」", its[0]?.kindLabel === "条件の確認");
t("2行の形のタイトル", !!its[0] && todoItemTitle(its[0]) === "条件の変更を確かめる");
t("一覧の文に出る", (renderStaffTodoList(l) ?? "").includes("通勤先＝南森町駅"), renderStaffTodoList(l));
const l2 = buildStaffTodoList({ ...base(), conditionCues: [cue("c-2", 2)] });
t("申込中の会話には出さない", l2.customers.flatMap((c) => c.items).every((i) => i.source !== "condition_cue"));
const marked = buildStaffTodoList({ ...base(), conditionCues: [cue("c-1", 2)], marks: [{ item_key: `cue:c-1:${cue("c-1", 2).message_at}`, conversation_id: "c-1", marked_at: new Date(AT - 3600_000).toISOString() }] });
t("✅を付けたら済み", marked.customers.flatMap((c) => c.items).some((i) => i.source === "condition_cue" && !!i.doneAt));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
