// scripts/work-items.ts の純関数のテスト（DB なし）。実行: npx tsx scripts/test-work-items.ts
import { stageMoveNeedsNote, doneCheckOf, isStage } from "./work-items";
let bad = 0;
const ok = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) bad++; };
ok("段の名前", isStage("built_off") && !isStage("finished"));
ok("順に進むのは理由なしでよい", !stageMoveNeedsNote("built_off", "testing") && !stageMoveNeedsNote("testing", "passed"));
ok("戻る・止まる・やめるは理由が要る", stageMoveNeedsNote("passed", "building") && stageMoveNeedsNote("testing", "blocked") && stageMoveNeedsNote("todo", "dropped"));
ok("飛ばすのは理由が要る", stageMoveNeedsNote("todo", "on"));
const now = Date.parse("2026-11-18T12:00:00Z");
ok("off のまま7日", /7日/.test(doneCheckOf({ id: 1, title: "x", stage: "built_off", updated_at: "2026-11-11T12:00:00Z" }, now) ?? ""));
ok("off 3日は黙る", doneCheckOf({ id: 1, title: "x", stage: "built_off", updated_at: "2026-11-15T12:00:00Z" }, now) === null);
ok("on なのにコミット無し", /コミット/.test(doneCheckOf({ id: 1, title: "x", stage: "on", updated_at: "2026-11-18T11:00:00Z", commits: [] }, now) ?? ""));
ok("passed のまま3日", /悪化0/.test(doneCheckOf({ id: 1, title: "x", stage: "passed", updated_at: "2026-11-15T00:00:00Z" }, now) ?? ""));
console.log(bad ? `${bad} failed` : "all ok"); if (bad) process.exit(1);
import { cut, wellFormed } from "./unfinished-inventory";
{
  const ok2 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  const s = "絵文字＝😊😌🌟";
  ok2("cut は絵文字を割らない", cut(s, 5) === "絵文字＝😊" && JSON.stringify(cut(s, 5)).includes("😊"));
  ok2("片割れを落とす", wellFormed(s.slice(0, 5)) === "絵文字＝" && wellFormed("a\uD83Db") === "ab" && wellFormed("😊") === "😊");
}

// 2026-12-24 作業員W1（統括役の頼み）: 台帳が1,000行を超えても後ろの行が見え、取り込みで同じ行を二重に入れない（DB なし・1回1,000行で切れる表の写し）
import { readAllWorkItems, planImport, importKeyOf } from "./work-items";
{
  const ok3 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  type R = { id: number; stage: string; switch_name: string | null; work_log_task: string | null; title: string };
  const ledger: R[] = Array.from({ length: 1404 }, (_, i) => ({ id: i + 1, stage: i % 3 === 0 ? "built_off" : "done", switch_name: `SW_${i + 1}`, work_log_task: null, title: `t${i + 1}` }));
  const calls: Array<[number, number]> = [];
  const mk = (filters: Array<(r: R) => boolean>) => ({
    eq: (c: keyof R, v: string) => mk([...filters, (r) => String(r[c]) === v]),
    not: (c: keyof R, _op: string, v: string) => { const set = v.replace(/[()]/g, "").split(","); return mk([...filters, (r) => !set.includes(String(r[c]))]); },
    order: () => mk(filters),
    range: (from: number, to: number) => { calls.push([from, to]); const all = ledger.filter((r) => filters.every((f) => f(r))).sort((a, b) => a.id - b.id); return Promise.resolve({ data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }); },
    // 今までの読み（.limit）の形: サーバーは1回 1,000行で切る
    limit: (n: number) => Promise.resolve({ data: ledger.filter((r) => filters.every((f) => f(r))).slice(0, Math.min(n, 1000)), error: null }),
  });
  const db = { from: (_t: string) => ({ select: (_c: string) => mk([]) }) };
  (async () => {
    const all = await readAllWorkItems<R>(db as never, "id,stage,switch_name,work_log_task,title");
    ok3("1,404行の台帳を全部読む（1,000行で切れない）", all.length === 1404 && calls.length === 2);
    ok3("後ろの行（#1350・#1404）が見える", all.some((r) => r.id === 1350) && all[all.length - 1].id === 1404);
    ok3("頁の境で重ならず抜けない", new Set(all.map((r) => r.id)).size === 1404 && all[999].id === 1000 && all[1000].id === 1001);
    const legacy = (await mk([]).limit(5000)).data;
    ok3("（前の形）.limit(5000) は 1,000行で切れていた", legacy.length === 1000 && !legacy.some((r) => r.id === 1350));
    const p = planImport([{ switch_name: "SW_1350", stage: "built_off", kb_ids: ["9775539f"] }], all);
    ok3("後ろの行と同じ鍵は更新（新しく入れない）", p.actions.length === 1 && p.actions[0].kind === "update" && (p.actions[0] as { id: number }).id === 1350);
    const pLegacy = planImport([{ switch_name: "SW_1350", stage: "built_off" }], legacy as R[]);
    ok3("（前の形の読みでは）同じ行を足そうとしていた＝穴の再現", pLegacy.actions[0].kind === "insert");
    const p2 = planImport([{ switch_name: "NEW_A", stage: "todo", title: "a" }, { switch_name: "NEW_A", stage: "todo", title: "a2" }, { title: "only title", stage: "todo" }], all);
    ok3("同じ束の中で同じ鍵が2回＝1回だけ足して2回目はその行を更新", p2.actions.map((x) => x.kind).join(",") === "insert,update_new,insert" && (p2.actions[1] as { firstIndex: number }).firstIndex === 0);
    const p3 = planImport([{ switch_name: "SW_2", stage: "todo" }], [...all, { id: 5000, stage: "todo", switch_name: "SW_2", work_log_task: null, title: "dup" }]);
    ok3("台帳に同じ鍵が2行ある時は小さい id を更新し、知らせる", (p3.actions[0] as { id: number }).id === 2 && p3.dupExisting.includes("sw:SW_2"));
    ok3("鍵は switch_name → work_log_task → title の順", importKeyOf({ switch_name: "X", work_log_task: "w", title: "t" }) === "sw:X" && importKeyOf({ work_log_task: "w", title: "t" }) === "wl:w" && importKeyOf({ title: "t" }) === "t:t");
    calls.length = 0;
    const open = await readAllWorkItems<R>(db as never, "id,stage", (q) => (q as unknown as ReturnType<typeof mk>).not("stage", "in", "(done,dropped)") as never);
    ok3("絞り（done・dropped を除く）を付けても全部の頁を読む", open.length === 468 && open.every((r) => r.stage === "built_off"));
    const byStage = await readAllWorkItems<R>(db as never, "id,stage", (q) => (q as unknown as ReturnType<typeof mk>).eq("stage", "done") as never);
    ok3("--list の絞り（段）でも1,000行を超えて読む", byStage.length === 936);
    console.log(process.exitCode ? "work-items ledger FAILED" : "work-items ledger ok 11");
  })();
}
