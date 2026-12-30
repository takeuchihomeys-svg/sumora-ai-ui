// scripts/lib/__tests__/exam-ledger-attach.test.ts — 係の結果を exam_runs と台帳に結ぶ形（#1589・2026-12-24 作業員W2）
//   構造を見る: 単独／束／結果でない回の分かれ道・束で単独と人の結果を上書きしない・束の行で振り分けを読み違えない・印は足して重ねない・
//   閉じた行は触らない・列が無い間は台帳だけ書く・係の finish から呼ばれている・付け直しの振り分け（悪化0 と言えるのは「確かな悪化0」だけ）・off-reason の (d) の訳。
//   実行: npx tsx scripts/lib/__tests__/exam-ledger-attach.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  runAttachOf, ledgerPatchOf, attachBucketOf, attachRunToDb, bundleLineOf, isBundleLine, isRealmissOnCmd, LEDGER_LINE_HEAD, LEDGER_LABELS_KEEP, ledgerAttachOn,
  type RunAttach, type LedgerRowLite, type AttachDb, type RealmissCompareLite,
} from "../exam-ledger-attach";
import { foldRow } from "../../exam-ledger-backfill";
import { classifyOff } from "../off-reason";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const AT = "2026-12-23T14:00:00.000Z";
const C_RE = /悪化(?![0０]|なし|無し|が無|は無|は0)|差が無い|差なし|差は無|変わらない|揺れの内|割れ|保留|落ちた|悪くな/; // off-reason.ts と同じ

// ① 分かれ道（単独／束／全部 on の組／結果でない回）
t("単独の回: switch の欄の1本・判定の文を「係: label（日付）単独:」で", () => {
  const a = runAttachOf({ job: { label: "w2-x-on", switch: "SW_A", env: { SW_A: "on" } }, result: { verdict: "確かな悪化0（合格 10→11）", at: AT } });
  assert.deepEqual(a.switches, ["SW_A"]); assert.equal(a.bundle, false);
  assert.ok(a.line!.startsWith(`${LEDGER_LINE_HEAD}w2-x-on（12/23）単独: 確かな悪化0`), a.line!);
});
t("束の回（env の on が2本）: 束の行に「悪化」の字を入れない（作ったまま off の振り分けが束の全部を (c) と読み違えない）", () => {
  const a = runAttachOf({ job: { label: "w2-b", switch: "", env: { SW_A: "on", SW_B: "on", SW_C: "off" } }, result: { verdict: "確かな悪化1（q12）", at: AT } });
  assert.deepEqual([...a.switches].sort(), ["SW_A", "SW_B"]); assert.equal(a.bundle, true);
  assert.ok(isBundleLine(a.line) && !C_RE.test(a.line!), a.line!);
});
t("全部 on の組（realmiss の --group=on）: 控えの on を試したスイッチに・比べから 確かに下がった／上がった・組がそろっていない", () => {
  const job = { label: "rt-on-1223", switch: "REALMISS", runner: "cmd", cmds: ["scripts/realmiss-table-run.ts --group=on --label=rt-on-1223 --main=rt-main-1223"], cwd: "C:/x" };
  assert.ok(isRealmissOnCmd(job.cmds) && !isRealmissOnCmd(["scripts/realmiss-table-run.ts --group=main"]));
  const cmp = { groupsOk: false, all: { n: 132, compared: 82, sureWorse: ["q1", "q2"], sureBetter: ["q3"] }, guard: { sureWorse: ["q2", "q9"] }, added: { sureWorse: [] as string[] } };
  const a = runAttachOf({ job, result: { verdict: "失敗あり（終わりの番号 1）", at: AT }, note: { group: "on", on: ["SW_A", "SW_B", "SW_A"] }, compare: cmp });
  assert.deepEqual(a.switches, ["SW_A", "SW_B"]); assert.equal(a.bundle, true);
  for (const w of ["束 2本で試した", "確かに下がった 3（守り 2）", "確かに上がった 1", "比べた 82/132", "組がそろっていない"]) assert.ok(a.line!.includes(w), `${w} ← ${a.line}`);
  assert.ok(!C_RE.test(a.line!) && isBundleLine(a.line), a.line!);
  assert.equal(runAttachOf({ job, result: { verdict: "x" }, note: null }).line, null); // 控えが無ければ結ばない
  assert.ok(bundleLineOf(3, null).includes("比べの控えが無い"));
});

// ①b 2026-12-30 W2（#1649・統括役 12/30 17時台「bundleLineOf は「並べる」にしてください（全部の数と竹内さんの基準の数を1行に並べる・判定の字は付けない）」）
type OldCmp = { groupsOk?: boolean; all?: { n?: number; compared?: number; sureWorse?: string[]; sureBetter?: string[] }; guard?: { sureWorse?: string[] }; added?: { sureWorse?: string[] } };
/** 2f79b3248 までの bundleLineOf の写し（竹内さんの基準の無い控えは、この1行と1字も同じでなければならない） */
const oldBundleLineOf = (n: number, cmp: OldCmp | null | undefined): string => {
  const u = (xs: string[]) => [...new Set(xs.map((x) => String(x).trim()).filter(Boolean))];
  if (!cmp?.all) return `束 ${n}本で試した（個別の判定でない）: 比べの控えが無い（main の結果が無い・途中で止まった）`;
  const down = u([...(cmp.all.sureWorse ?? []), ...(cmp.guard?.sureWorse ?? []), ...(cmp.added?.sureWorse ?? [])]).length;
  const up = u(cmp.all.sureBetter ?? []).length;
  const guardDown = (cmp.guard?.sureWorse ?? []).length;
  return `束 ${n}本で試した（個別の判定でない・半分ずつで狭める）: 確かに下がった ${down}（守り ${guardDown}）・確かに上がった ${up}・比べた ${cmp.all.compared ?? "?"}/${cmp.all.n ?? "?"}${cmp.groupsOk === false ? "・組がそろっていない" : ""}`;
};
const CMP_OLD: OldCmp = { groupsOk: false, all: { n: 132, compared: 82, sureWorse: ["q1", "q2"], sureBetter: ["q3"] }, guard: { sureWorse: ["q2", "q9"] }, added: { sureWorse: [] } };
const STD = { n: { owner: 50, ref: 32, none: 18 }, all: { n: 100, compared: 60, sureWorse: ["q2"], sureBetter: ["q3"] }, guard: { sureWorse: ["q2"] }, added: { sureWorse: [] as string[] } };
t("竹内さんの基準の無い控え（止めた・札の表が読めない・前の版）と std.all の無い壊れた控えは、今までの1行と1字も同じ（付け直しが前の回の1行を書き換えない）", () => {
  const bases: OldCmp[] = [CMP_OLD, { ...CMP_OLD, groupsOk: true }, { ...CMP_OLD, added: { sureWorse: ["q8"] } }, { all: {} }, { all: { n: 5, compared: 3, sureWorse: ["q1", " q1 ", ""], sureBetter: ["q2"] }, guard: { sureWorse: ["q1"] } }, {}];
  const bads: Array<RealmissCompareLite["std"]> = [undefined, null, {}, { n: { ref: 3 } }, { all: undefined, guard: { sureWorse: ["q7"] } }];
  for (const b of bases) for (const s of bads) assert.equal(bundleLineOf(4, { ...b, std: s }), oldBundleLineOf(4, b), JSON.stringify({ b, s }));
  assert.equal(bundleLineOf(4, null), oldBundleLineOf(4, null)); assert.equal(bundleLineOf(4, undefined), oldBundleLineOf(4, undefined));
});
t("竹内さんの基準のある控え: 全部と竹内さんの基準を同じ物差し・同じ順で1行に並べ、参考の問題の数も並べる・組がそろっていないは最後に1つ", () => {
  const line = bundleLineOf(2, { ...CMP_OLD, std: STD });
  assert.equal(line, "束 2本で試した（個別の判定でない・半分ずつで狭める）: 全部 確かに下がった 3（守り 2）・確かに上がった 1・比べた 82/132｜竹内さんの基準 確かに下がった 1（守り 1）・確かに上がった 1・比べた 60/100・参考 32問・組がそろっていない");
  const [whole, std] = line.split("｜");
  assert.ok(whole.endsWith(oldBundleLineOf(2, { ...CMP_OLD, groupsOk: true }).split(": ")[1]), "全部の数は今までの数のまま");
  assert.equal(std.split("・").filter((x) => x === "組がそろっていない").length, 1);
  assert.equal(line.split("確かに下がった").length - 1, 2, "同じ物差しが2つだけ（全部・竹内さんの基準）");
  assert.equal(bundleLineOf(2, { ...CMP_OLD, groupsOk: true, std: STD }).endsWith("・参考 32問"), true);
  assert.ok(bundleLineOf(2, { ...CMP_OLD, std: { ...STD, n: null } }).includes("・参考 ?問"), "参考の数が無い控えは ? と出す（0 と書かない）");
  assert.ok(bundleLineOf(2, { ...CMP_OLD, std: { all: { n: 7 } } }).includes("｜竹内さんの基準 確かに下がった 0（守り 0）・確かに上がった 0・比べた ?/7・参考 ?問"));
});
t("並べた1行: 判定の字（判定はここ・色・⚠）と「悪化」の字が無い・束の行と見分けられる（off-reason は束だけ (d)）・長い名と半分の札でも 400字で切れない", () => {
  const job = { label: "rt-on-2026-12-30-oa-half-a-1-2-owner-standard", switch: "REALMISS", runner: "cmd", cmds: ["scripts/realmiss-table-run.ts --group=on --label=rt-on-2026-12-30-oa-half-a-1-2-owner-standard"], cwd: "C:/x" };
  const sws = Array.from({ length: 310 }, (_, i) => `SW_${i}`);
  const a = runAttachOf({ job, result: { verdict: "失敗あり（終わりの番号 1）", at: AT }, note: { group: "on", half: "a-1-2", on: sws }, compare: { ...CMP_OLD, std: STD } });
  assert.ok(a.bundle && isBundleLine(a.line) && !C_RE.test(a.line!), a.line!);
  assert.ok(!/判定|⚠|黄|緑|赤/.test(a.line!.replace("個別の判定でない", "")), a.line!);
  assert.ok(a.line!.length < 400 && a.line!.endsWith("・参考 32問・組がそろっていない"), a.line!);
  const v = classifyOff({ id: 9, title: "t", owner: "W2", switch_name: "SW_1", next_step: null, blocker: null, exam_labels: [job.label], exam_result: a.line }, { map: [] });
  assert.equal(v.reason, "d"); assert.ok(v.why.includes("束"), v.why);
});
t("結果でない回は結ばない: tsc・立ち上がりの失敗・影で流さない・固まり・関所で回さなかった・結果のファイルが無い・試したスイッチが無い・判定の文が無い", () => {
  const j = { label: "x", switch: "SW_A" };
  assert.equal(runAttachOf({ job: { ...j, runner: "tsc-remote" }, result: { verdict: "tsc 0" } }).line, null);
  assert.equal(runAttachOf({ job: j, result: { verdict: "止めた", crashes: 3 } }).line, null);
  assert.equal(runAttachOf({ job: j, result: { verdict: "流さない", skippedBy: "shadow-gate" } }).line, null);
  assert.equal(runAttachOf({ job: j, result: { verdict: "固まり: 取った印から 300分", stale: true } }).line, null);
  assert.equal(runAttachOf({ job: j, result: { verdict: "回さなかった（費用0）: 効く問題が無い" } }).line, null);
  assert.equal(runAttachOf({ job: j, result: null }).line, null);
  assert.equal(runAttachOf({ job: { label: "rt-main-1", switch: "", env: {} }, result: { verdict: "済み" } }).line, null);
  assert.equal(runAttachOf({ job: j, result: { verdict: "  " } }).line, null);
});

// ② 台帳の1行への足し方
const row = (o: Partial<LedgerRowLite> = {}): LedgerRowLite => ({ id: 1, stage: "built_off", switch_name: "SW_A", exam_labels: null, exam_result: null, ...o });
const single = (label: string, verdict = "確かな悪化0"): RunAttach => ({ label, at: AT, switches: ["SW_A"], bundle: false, line: `${LEDGER_LINE_HEAD}${label}（12/23）単独: ${verdict}`, why: "単独の回" });
const bundle = (label: string, tail = "x"): RunAttach => ({ label, at: AT, switches: ["SW_A", "SW_B"], bundle: true, line: `${LEDGER_LINE_HEAD}${label}（12/23）・束 2本で試した（個別の判定でない）: ${tail}`, why: "束の回" });
t("印は足す（同じ label は重ねない）・新しい方から残す", () => {
  assert.deepEqual(ledgerPatchOf(row({ exam_labels: ["old"] }), single("n1"))!.exam_labels, ["old", "n1"]);
  assert.equal(ledgerPatchOf(row({ exam_labels: ["n1"], exam_result: single("n1").line }), single("n1")), null);
  const many = Array.from({ length: LEDGER_LABELS_KEEP }, (_, i) => `l${i}`);
  const p = ledgerPatchOf(row({ exam_labels: many }), single("new"))!;
  assert.equal(p.exam_labels.length, LEDGER_LABELS_KEEP); assert.equal(p.exam_labels[p.exam_labels.length - 1], "new"); assert.ok(!p.exam_labels.includes("l0"));
});
t("単独の結果は上書き・束は空か束の行の時だけ（単独と人の結果を束で上書きしない）", () => {
  assert.equal(ledgerPatchOf(row({ exam_result: "人の結果: q197 が悪化1" }), single("s2"))!.exam_result, single("s2").line);
  assert.equal(ledgerPatchOf(row({ exam_result: "人の結果: q197 が悪化1" }), bundle("b1"))!.exam_result, undefined);
  assert.equal(ledgerPatchOf(row({ exam_result: single("s1").line }), bundle("b1"))!.exam_result, undefined);
  assert.equal(ledgerPatchOf(row({ exam_result: bundle("b0").line }), bundle("b1"))!.exam_result, bundle("b1").line);
  assert.equal(ledgerPatchOf(row(), bundle("b1"))!.exam_result, bundle("b1").line);
});
t("閉じた行（done・dropped・on）・別のスイッチの行・結ばない回は触らない", () => {
  assert.equal(ledgerPatchOf(row({ stage: "done" }), single("x")), null);
  assert.equal(ledgerPatchOf(row({ stage: "dropped" }), single("x")), null);
  // 2026-12-27 統括役（#1888）: on の行に印を足すと引き金が progress_at を今にし、閉じた時刻の点検が「今朝 on にした」と読む
  assert.equal(ledgerPatchOf(row({ stage: "on" }), single("x")), null);
  assert.equal(ledgerPatchOf(row({ stage: "on" }), bundle("b1")), null);
  assert.equal(foldRow(row({ stage: "on" }), [single("s1")]).patch, null);
  assert.ok(ledgerPatchOf(row({ stage: "waiting_owner" }), single("x")), "waiting_owner は今まで通り書く");
  assert.ok(ledgerPatchOf(row({ stage: "testing" }), single("x")), "testing は今まで通り書く");
  assert.equal(ledgerPatchOf(row({ switch_name: "SW_Z" }), single("x")), null);
  assert.equal(ledgerPatchOf(row(), { ...single("x"), line: null }), null);
});

// ③ 振り分け（付け直しの後）と off-reason の (d) の訳
t("振り分け: 一番新しい単独の結果で 悪化あり／悪化0／判断に使えない・単独が無ければ 束だけ・何も無ければ 試していない", () => {
  assert.equal(attachBucketOf([single("a", "確かな悪化0"), single("b", "確かな悪化1（q9）")]), "single_worse");
  assert.equal(attachBucketOf([single("a", "確かな悪化1"), single("b", "確かな悪化0（合格 9→10）")]), "single_ok");
  assert.equal(attachBucketOf([single("a", "合格の確かな悪化0・道の悪化あり（q3）")]), "single_worse");
  assert.equal(attachBucketOf([single("a", "スイッチが効いた問題 0/12（出力の印が一度も立たない＝届かず・既定 on の判断に使わない）・元の判定: 確かな悪化0")]), "single_unclear");
  assert.equal(attachBucketOf([bundle("b")]), "bundle_only");
  assert.equal(attachBucketOf([]), "untested");
});
t("悪化0 と言えるのは「確かな悪化0」だけ: 採点は依頼者・比べた問題が少ない・読めない・知らない形の文は 判断に使えない（段上げの候補にしない）", () => {
  for (const v of ["流し終えた（採点は依頼者）", "比べた問題が少ない（4問 < 8・欄の有る無し）", "結果を読めない", "読めない（off と on の結果の組が決まらない）", "済み", "確かな悪化0・差が無い"]) {
    assert.equal(attachBucketOf([single("a", v)]), "single_unclear", v);
  }
  assert.equal(attachBucketOf([single("a", "確かな悪化0・比べた 12問（同じ文 3）・直った 2・欄の有る無し")]), "single_ok");
});
t("付け直しの1行: その行のスイッチの回を時刻の順に当てる（印は全部・結果は一番新しい単独）", () => {
  const f = foldRow(row(), [single("s1", "確かな悪化1"), bundle("b1"), single("s2", "確かな悪化0"), { ...single("z"), switches: ["SW_Z"] }]);
  assert.deepEqual(f.patch!.exam_labels, ["s1", "b1", "s2"]); assert.equal(f.patch!.exam_result, single("s2", "確かな悪化0").line);
  assert.equal(f.bucket, "single_ok"); assert.equal(f.runs, 3);
  assert.equal(foldRow(row({ switch_name: "SW_Q" }), [single("s1")]).patch, null);
});
t("off-reason: 束の行だけの行は (d)「束だけで試した」（束の文に「揺れの内」があっても (c) にしない）・単独で悪化0 は (d)「段上げの候補」・単独で悪化あり は (c)", () => {
  const ctx = { map: [] };
  const base = { id: 9, title: "t", owner: "W2", switch_name: "SW_A", next_step: null, blocker: null };
  const vb = classifyOff({ ...base, exam_labels: ["b1"], exam_result: bundle("b1").line }, ctx);
  assert.equal(vb.reason, "d"); assert.ok(vb.why.includes("束"), vb.why);
  const vbw = classifyOff({ ...base, exam_labels: ["b2"], exam_result: bundle("b2", "確かな下がり0・揺れの内・差が無い").line }, ctx);
  assert.equal(vbw.reason, "d", vbw.why);
  const vo = classifyOff({ ...base, exam_labels: ["s1"], exam_result: single("s1", "確かな悪化0（合格 9→10）").line }, ctx);
  assert.equal(vo.reason, "d"); assert.ok(vo.why.includes("段上げの候補"), vo.why);
  const vu = classifyOff({ ...base, exam_labels: ["s1"], exam_result: single("s1", "スイッチが効いた問題 0/3（既定 on の判断に使わない）").line }, ctx);
  assert.equal(vu.reason, "d"); assert.ok(vu.why.includes("判断に使えない"), vu.why);
  assert.equal(classifyOff({ ...base, exam_labels: ["s1"], exam_result: single("s1", "確かな悪化 2（q1 x／q2 y）").line }, ctx).reason, "c");
  // 人の書いた結果（頭が「係: 」でない）は今まで通り
  assert.equal(classifyOff({ ...base, exam_labels: ["h1"], exam_result: "q197 が悪化1" }, ctx).reason, "c");
  assert.equal(classifyOff({ ...base, exam_labels: ["h1"], exam_result: "見た" }, ctx).why, "試験の記録はあるが結果の印が無い");
});

// ④ 係の finish から呼ばれている（exam_runs の1行の後・止める口）
t("係の finish が exam_runs の1行の後に台帳へ結ぶ・止める EXAM_LEDGER_ATTACH=off", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const f = src.indexOf("function finish("), i = src.indexOf("const w = await upsertExamRun(db() as never, row);", f), k = src.indexOf("la.attachRunToDb(db() as never, a)", f);
  assert.ok(f > 0 && i > f && k > i, "finish の中で exam_runs の後に台帳へ結ぶ");
  assert.ok(/if \(w\.ok\) \{\s*const la = await import\("\.\/lib\/exam-ledger-attach"\);\s*if \(la\.ledgerAttachOn\(\)\)/.test(src.slice(i, k)), "exam_runs に書けた時だけ・止める口を通る");
  assert.equal(ledgerAttachOn({}), true); assert.equal(ledgerAttachOn({ EXAM_LEDGER_ATTACH: "off" }), false); assert.equal(ledgerAttachOn({ EXAM_LEDGER_ATTACH: " OFF " }), false);
});

// ⑤ DB（作り物）: 列が無い間は台帳だけ・読めない／書けないは数えて投げない
type W = { table: string; patch: Record<string, unknown>; id?: unknown };
const fakeDb = (o: { rows: LedgerRowLite[]; noColumn?: boolean; readError?: boolean }) => {
  const writes: W[] = [];
  const reads: string[][] = [];
  const db = {
    from(table: string) {
      let mode: "select" | "update" = "select"; let patch: Record<string, unknown> = {}; let sws: string[] = [];
      const q: Record<string, unknown> = {
        select() { mode = "select"; return q; },
        update(p: Record<string, unknown>) { mode = "update"; patch = p; return q; },
        in(_c: string, v: unknown[]) { sws = v as string[]; reads.push(sws); return q; },
        not() { return q; }, limit() { return q; },
        eq(_c: string, v: unknown) { if (mode === "update") writes.push({ table, patch, id: v }); return q; },
        then(res: (r: { data?: unknown; error: { message: string } | null }) => void) {
          if (mode === "update" && table === "exam_runs" && o.noColumn) return Promise.resolve(res({ error: { message: "Could not find the 'switch_names' column of 'exam_runs' in the schema cache" } }));
          if (mode === "select") return Promise.resolve(res(o.readError ? { error: { message: "timeout" } } : { data: o.rows.filter((r) => sws.includes(String(r.switch_name))), error: null }));
          return Promise.resolve(res({ error: null }));
        },
      };
      return q;
    },
  };
  return { db: db as unknown as AttachDb, writes, reads };
};
async function dbTests() {
  const f1 = fakeDb({ rows: [row({ id: 1 }), row({ id: 2, switch_name: "SW_B" }), row({ id: 3, exam_labels: ["s9"], exam_result: single("s9").line })], noColumn: true });
  const r1 = await attachRunToDb(f1.db, single("s9"));
  assert.equal(r1.switchNames, "no_column"); assert.equal(r1.rows, 2); assert.equal(r1.patched, 1); assert.ok(r1.line.includes("列がまだ無い"), r1.line);
  assert.deepEqual(f1.writes.filter((w) => w.table === "work_items").map((w) => w.id), [1]);
  const f2 = fakeDb({ rows: [row({ id: 1 }), row({ id: 2, switch_name: "SW_B" })] });
  const r2 = await attachRunToDb(f2.db, bundle("b1"));
  assert.equal(r2.switchNames, "written"); assert.equal(r2.patched, 2); assert.equal(r2.results, 2);
  assert.deepEqual(f2.writes.find((w) => w.table === "exam_runs")!.patch, { switch_names: ["SW_A", "SW_B"] });
  const r3 = await attachRunToDb(f2.db, { ...single("x"), line: null, why: "結果でない回（tsc）" });
  assert.equal(r3.patched, 0); assert.ok(r3.line.includes("結ばない"));
  // 250本の束は 100本ずつ読む
  const f3 = fakeDb({ rows: [] });
  await attachRunToDb(f3.db, { ...bundle("b3"), switches: Array.from({ length: 250 }, (_, i) => `SW_${i}`) });
  assert.deepEqual(f3.reads.map((r) => r.length), [100, 100, 50]);
  // 読めない時は数えて投げない
  const f4 = fakeDb({ rows: [row()], readError: true });
  const r4 = await attachRunToDb(f4.db, single("s4"));
  assert.equal(r4.patched, 0); assert.equal(r4.errors.length, 1); assert.ok(r4.line.includes("誤り 1"), r4.line);
  ok++;
}

dbTests().then(() => { console.log(`exam-ledger-attach ok ${ok}`); }).catch((e) => { console.error("✗ DB（作り物）", e); process.exit(1); });
