// 実行: npx tsx scripts/lib/__tests__/exam-owner-pass.test.ts
// 2026-12-24 夜 作業員W1（台帳 #1649）: 試験の竹内さんの問題での通り具合（本物の外れの表の夜の比べ × 書き手の札）。値はすべて合成
import { ownerPassOf, ownerPassLine, ownerPassRows, majorityOk, isNightCompareFile, type OwnerPassCompare, type OwnerPassPair } from "../exam-owner-pass";
import { runExamOwnerPass } from "../../exam-owner-pass";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWriterLabels } from "../exam-writer-labels";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const pr = (id: string, kind: OwnerPassPair["kind"], main: [number, number] | null, on: [number, number] | null, move: string, sure: string | null = null): OwnerPassPair =>
  ({ id, kind, main: main ? { n: main[0], pass: main[1] } : null, on: on ? { n: on[0], pass: on[1] } : null, move, sure });
const cmp: OwnerPassCompare = {
  main: "rt-main-1225", on: "rt-on-1225", at: "2026-12-25T16:30:00.000Z",
  pairs: [
    pr("q1", "miss", [2, 0], [2, 2], "良くなった", "確かな直り"),
    pr("q2", "miss", [1, 0], [1, 0], "同じ"),
    pr("q3", "guard", [1, 1], [1, 0], "悪くなった", "確かな悪化"),
    pr("q4", "guard", [3, 2], [3, 2], "同じ"),
    pr("q5", "added", [0, 0], [0, 0], "比べられない"),
    pr("q6", "miss", [1, 0], [1, 1], "良くなった", "確かな直り"),
    pr("q7", "guard", [1, 1], [1, 1], "同じ"),
    pr("q8", "miss", [1, 0], [1, 1], "良くなった"),
  ],
};
const W: Record<string, "takeuchi" | "employee" | "unknown"> = { q1: "takeuchi", q2: "takeuchi", q3: "takeuchi", q4: "takeuchi", q5: "takeuchi", q6: "employee", q7: "unknown" };
const r = ownerPassOf(cmp, (id) => (W[id] ? { writer: W[id] } : null));

console.log("過半数の回が合格（night-results と同じ線）");
t("2回中2回・3回中2回＝合格／1回中0回・2回中1回・回なし＝不合格", majorityOk({ n: 2, pass: 2 }) && majorityOk({ n: 3, pass: 2 }) && !majorityOk({ n: 1, pass: 0 }) && !majorityOk({ n: 2, pass: 1 }) && !majorityOk(null) && !majorityOk({ n: 0, pass: 0 }));

console.log("書き手ごとに分ける（竹内さんの札の問題だけが主）");
const tk = r.by.takeuchi;
t("竹内さん: 表の5問・比べた4問（回の無い q5 は分母に入れない）", tk.n === 5 && tk.ran === 4, JSON.stringify(tk));
t("竹内さん: main 2/4（q3・q4）→ 全部 on 2/4（q1・q4）", tk.mainPass === 2 && tk.onPass === 2, JSON.stringify(tk));
t("良くなった・悪くなった・確かな悪化は W2 の比べの判定のまま", tk.better.join() === "q1" && tk.worse.join() === "q3" && tk.sureWorse.join() === "q3" && tk.sureBetter.join() === "q1");
t("外れ・守り・足したに分ける", tk.byKind.miss.ran === 2 && tk.byKind.miss.onPass === 1 && tk.byKind.guard.ran === 2 && tk.byKind.guard.mainPass === 2 && tk.byKind.added.n === 1 && tk.byKind.added.ran === 0);
t("従業員・分からない・札なしは別に数える", r.by.employee.n === 1 && r.by.unknown.n === 1 && r.by.none.n === 1 && r.all.n === 8 && r.all.ran === 7);

console.log("朝の1行と quality_daily");
const meta = { night: "2026-12-25", rebuildPending: 385, labelsAt: "2026-12-25T13:00:00.000Z" };
const line = ownerPassLine(r, meta);
t("竹内さんの問題の数と main → 全部 on・確かな悪化の id・作り直し待ちの数", line.includes("竹内さん 4問で main 2/4 → 全部 on 2/4") && line.includes("確かな悪化 q3") && line.includes("従業員 1・分からない 1・札なし 1") && line.includes("作り直し待ち（試験の全部の問題）385") && line.includes("C 確かめ"), line);
t("外れ・守りの内訳（比べた問題がある物だけ）", line.includes("外れ 0/2→1/2") && line.includes("守り 2/2→1/2") && !line.includes("足した"), line);
const rows = ownerPassRows(r, meta);
const row = (m: string, s: string) => rows.find((x) => x.metric === m && x.scope === s)!;
t("6行（main／on × 竹内さん・従業員・全体）・晩の日・値は%・n は比べた問題", rows.length === 6 && rows.every((x) => x.day === "2026-12-25") && row("exam_owner_pass:main", "takeuchi").value === 50 && row("exam_owner_pass:main", "takeuchi").n === 4 && row("exam_owner_pass:on", "all").n === 7, JSON.stringify(rows.map((x) => [x.metric, x.scope, x.value, x.n])));
t("全体の行に書き手ごとの数・作り直し待ち・札の時刻", (() => { const d = row("exam_owner_pass:main", "all").detail as Record<string, unknown>; return JSON.stringify(d.writers) === JSON.stringify({ takeuchi: 5, employee: 1, unknown: 1, none: 1 }) && d.rebuildPending === 385 && d.labelsAt === meta.labelsAt; })());
t("比べた問題が0の書き手は値なし（n=0 で書く＝回っていると分かる）", (() => { const e = ownerPassRows(ownerPassOf({ ...cmp, pairs: [pr("q5", "added", [0, 0], [0, 0], "比べられない")] }, () => ({ writer: "employee" })), meta); return e.every((x) => x.n === 0 && x.value === null); })());
t("竹内さんの札の問題が無い時は「比べた問題が無い」と書く", ownerPassLine(ownerPassOf(cmp, () => null), meta).includes("竹内さんの札の問題で比べた問題が無い（表の竹内さんの問題 0）"));

console.log("夜の比べのファイルの選び方");
t("<label>.realmiss-compare.json だけ・半分ずつは外す", isNightCompareFile("rt-on-1225.realmiss-compare.json") && !isNightCompareFile("rt-on-1225.realmiss.json") && !isNightCompareFile("rt-on-1225-bisect-3.realmiss-compare.json") && !isNightCompareFile("rt-on-1225-half-a.realmiss-compare.json"));

console.log("台本（ファイルだけ・合成の置き場）");
(async () => {
  const root = mkdtempSync(join(tmpdir(), "w1-eop-"));
  try {
    const dir = join(root, "brain-exam");
    mkdirSync(join(dir, "results"), { recursive: true });
    const C = "c0000000-0000-4000-8000-000000000001";
    const problems = ["q1", "q2", "q3"].map((id) => ({ id, conv: C, at: "2026-12-01T01:00:00.000Z", builtAt: "2026-12-01T00:00:00.000Z", tags: id === "q3" ? ["書き手:従業員"] : ["書き手:竹内さん"], staffText: "YUMA様、承知いたしました。" }));
    const labels = buildWriterLabels({ problems, prev: null, lookups: new Map(), nowIso: "2026-12-25T13:00:00.000Z", problemsPath: "p" });
    writeFileSync(join(dir, "problems.json"), JSON.stringify(problems));
    writeFileSync(join(dir, "writer-labels.json"), JSON.stringify(labels));
    // 問題の更新の時刻を札より前に（札の後に変わっていない）
    utimesSync(join(dir, "problems.json"), new Date("2026-12-25T12:00:00Z"), new Date("2026-12-25T12:00:00Z"));
    const c2: OwnerPassCompare = { main: "rt-main-1225", on: "rt-on-1225", at: "2026-12-25T16:30:00.000Z", pairs: [pr("q1", "miss", [1, 0], [1, 1], "良くなった", "確かな直り"), pr("q2", "guard", [1, 1], [1, 1], "同じ"), pr("q3", "miss", [1, 0], [1, 0], "同じ")] };
    writeFileSync(join(dir, "results", "rt-on-1225.realmiss-compare.json"), JSON.stringify(c2));
    const now = Date.parse("2026-12-25T23:00:00Z");
    const a = await runExamOwnerPass({ dirs: [dir], nowMs: now, quiet: true });
    t("比べと札を読んで竹内さん 2問で main 1/2 → 全部 on 2/2・従業員 1", a.line.includes("竹内さん 2問で main 1/2 → 全部 on 2/2") && a.line.includes("従業員 1") && a.wrote === 0, a.line);
    // W2 が q2 を変えた（札の後に problems.json が変わった）＝q2 の札は無い扱い
    writeFileSync(join(dir, "problems.json"), JSON.stringify(problems.map((p) => (p.id === "q2" ? { ...p, staffText: "YUMA様、確認いたします。" } : p))));
    utimesSync(join(dir, "problems.json"), new Date("2026-12-25T14:00:00Z"), new Date("2026-12-25T14:00:00Z"));
    const b =await runExamOwnerPass({ dirs: [dir], nowMs: now, quiet: true });
    t("札の後に問題が変われば中身の印で確かめる（q2 は札なし）", b.line.includes("竹内さん 1問で main 0/1 → 全部 on 1/1") && b.line.includes("札なし 1"), b.line);
    const old = await runExamOwnerPass({ dirs: [dir], nowMs: now + 40 * 3_600_000, quiet: true });
    t("30時間より古い比べは使わない（無いと書く）", old.line.includes("本物の外れの表の夜の比べが無い") && old.rows.length === 0, old.line);
    rmSync(join(dir, "writer-labels.json"));
    const nl = await runExamOwnerPass({ dirs: [dir], nowMs: now, quiet: true });
    t("札の表が無い時はそう書く（数は全部札なし）", nl.line.includes("書き手の札が無い") && nl.line.includes("札なし 3"), nl.line);
  } finally { rmSync(root, { recursive: true, force: true }); }
  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
