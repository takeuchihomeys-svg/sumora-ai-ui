// scripts/lib/__tests__/count-ledger-close.test.ts — 「数え方を実物で照らしていない」の点検が作った開いた行を、今朝の点検なら作らない時に閉じる（台帳 #2162・5つ目の作り手・2026-12-31 統括役）
// 実行: npx tsx scripts/lib/__tests__/count-ledger-close.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unitsOf, unverifiedOf, unitStatusOf, countLedgerClose, countCloseOn, countGapsForLedger, COUNT_TITLE_HEAD, COUNT_CLOSE_MIN_UNITS, type CountOpenRow, type Verif } from "../count-verified";
import { AUTO_GAP_CLOSE_RE } from "../pattern-book"; // done の文が4点の門の「点検が自分で閉じた印」に当たる
import { DROP_REASON_RE } from "../stall-detectors";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`  NG ${name}`); throw e; } };

// 12/31 13時台に本番の quality_daily（集計の SQL）と git（origin/main）で読んだ今朝の材料。単位は数えの台本の鍵だけ（お客様の物は無い）
const S = "scripts/self-improve.ts";
const ROWS = [
  { metric: "core:off_path:reply.no_draft", source: S }, { metric: "image_fill:sent:pickup:rent", source: "scripts/image-field-fill-daily.ts" },
  { metric: "core:foundation", source: S }, { metric: "growth:pickup_select:理由あり", source: S }, { metric: "core:conductor", source: S },
  { metric: "core:linkage", source: S }, { metric: "growth:trust:promise_kept", source: S }, { metric: "writer_link:field:near:in_draft", source: S },
  { metric: "check_gaps:link_broken", source: S }, { metric: "core:stale", source: S }, { metric: "found:n.appeal:ack:scene_rules", source: S },
  { metric: "aix_first_match", source: S }, { metric: "exam_cost_usd", source: S }, { metric: "exam_worse_runs", source: S },
  { metric: "route:guide", source: "scripts/audit-guide.ts" },
  ...Array.from({ length: 8 }, (_, i) => ({ metric: `never:${i}`, source: `scripts/audit-never-${i}.ts` })), // 一度も照らしていない台本（今朝は 158本）の代わり
];
const EXTRA = [{ script: "scripts/audit-closing-takeuchi.ts", owner: "作業員A", metric: "route:closing" }, { script: "scripts/audit-pickup-conditions-complete.ts", owner: "物件出し", metric: "growth:pickup_ready:最初" }];
const V = (scope: string, day: string, value = 1): Verif => ({ scope, day, value });
const VERIFS: Verif[] = [
  V("scripts/check-off-path.ts", "2026-11-21"), V("scripts/image-field-fill-daily.ts", "2026-11-22"), V("scripts/check-foundation.ts", "2026-11-22"),
  V("scripts/audit-pickup-select-link.ts", "2026-11-23"), V("scripts/check-conductor.ts", "2026-11-22"), V("scripts/check-conductor.ts", "2026-11-23", 0),
  V("scripts/check-linkage.ts", "2026-11-22"), V("scripts/audit-closing-takeuchi.ts", "2026-11-23"), V("scripts/audit-promise-kept.ts", "2026-11-28"),
  V("scripts/audit-writer-linkage.ts", "2026-11-23"), V("scripts/owner-feedback-check.ts", "2026-11-23"), V("scripts/check-stale.ts", "2026-11-22"),
  V("scripts/foundation-fill.ts", "2026-11-23"), V(`${S}#aix_first_match`, "2026-11-23"), V(`${S}#exam_cost_usd`, "2026-11-23"), V(`${S}#exam_worse_runs`, "2026-11-23"),
  V("scripts/audit-guide.ts", "2026-11-23"), V("scripts/work-items.ts", "2026-11-23"),
];
const LC: Record<string, string> = {
  "scripts/check-off-path.ts": "2026-11-29", "scripts/image-field-fill-daily.ts": "2026-11-23", "scripts/check-foundation.ts": "2026-11-30", "scripts/work-items.ts": "2026-12-30",
  "scripts/audit-pickup-select-link.ts": "2026-11-26", "scripts/check-conductor.ts": "2026-11-30", "scripts/check-linkage.ts": "2026-12-30", "scripts/audit-closing-takeuchi.ts": "2026-12-10",
  "scripts/audit-promise-kept.ts": "2026-11-30", "scripts/owner-feedback-check.ts": "2026-12-25", "scripts/check-stale.ts": "2026-12-27", "scripts/foundation-fill.ts": "2026-12-27",
  "scripts/audit-writer-linkage.ts": "2026-12-31", "scripts/audit-guide.ts": "2026-11-20", "scripts/audit-pickup-conditions-complete.ts": "2026-10-02",
};
const lc = (s: string) => LC[s] ?? (s.startsWith("scripts/audit-never-") ? "2026-12-01" : null);
const TODAY = "2026-12-31", NOW = Date.parse("2026-12-31T04:00:00Z");
const UNITS = unitsOf(ROWS, EXTRA);
const NOW_CV = { status: unitStatusOf(UNITS, VERIFS, lc), unverified: unverifiedOf(UNITS, VERIFS, lc, TODAY), complete: true };

// 12/31 の開いた 21本（題・段・作った日は台帳のまま）
const R = (id: number, rest: string, made: string, stage = "todo"): CountOpenRow => ({ id, title: `${COUNT_TITLE_HEAD}${rest}`, stage, created_at: `${made}T00:00:00Z` });
const OPEN: CountOpenRow[] = [
  R(581, "統括役 の数えの台本", "2026-11-21"), R(582, "作業員P の数えの台本", "2026-11-21"), R(628, "作業員A の数えの台本", "2026-11-23"), R(630, "物件出し の数えの台本", "2026-11-23"),
  R(634, "scripts/check-off-path.ts", "2026-11-23"), R(635, "scripts/image-field-fill-daily.ts", "2026-11-23"), R(700, "scripts/check-foundation.ts", "2026-11-25"),
  R(750, "scripts/work-items.ts", "2026-11-26"), R(854, "scripts/audit-pickup-select-link.ts", "2026-11-28"), R(862, "作業員L の数えの台本", "2026-11-29"),
  R(863, "scripts/check-conductor.ts", "2026-11-29"), R(864, "scripts/check-linkage.ts", "2026-11-29"), R(905, "scripts/audit-closing-takeuchi.ts", "2026-12-02"),
  R(906, "scripts/audit-promise-kept.ts", "2026-12-02"), R(907, "scripts/audit-writer-linkage.ts", "2026-12-02", "testing"), R(908, "scripts/owner-feedback-check.ts", "2026-12-02"),
  R(1007, "scripts/check-stale.ts", "2026-12-08"), R(1508, `${S}#aix_first_match`, "2026-12-24"), R(1509, `${S}#exam_cost_usd`, "2026-12-24"), R(1510, `${S}#exam_worse_runs`, "2026-12-24"),
  R(1987, "scripts/foundation-fill.ts", "2026-12-28"),
];

t("今朝の材料の形（本物どおり）: 単位 25・穴は一度も 9／ズレ 1／変わった 11／古い 3・照らし済みは audit-guide だけ", () => {
  assert.ok(UNITS.length >= COUNT_CLOSE_MIN_UNITS && UNITS.length === 25);
  const by = NOW_CV.unverified.reduce<Record<string, number>>((a, u) => ({ ...a, [u.kind]: (a[u.kind] ?? 0) + 1 }), {});
  assert.deepEqual(by, { never: 9, mismatch: 1, changed: 11, old: 3 });
  assert.deepEqual(UNITS.filter((u) => !NOW_CV.unverified.some((x) => x.key === u.key)).map((u) => u.key), ["scripts/audit-guide.ts"]);
  assert.deepEqual([...new Set(NOW_CV.unverified.filter((u) => u.kind === "never").map((u) => u.owner))], ["統括役"], "今の読み替えでは一度も照らしていない台本の持ち主は全部 統括役（作る側も #581 の1行にまとめる）");
  assert.deepEqual(countGapsForLedger(NOW_CV.unverified).filter((g) => g.title.endsWith("の数えの台本")).map((g) => g.title), [`${COUNT_TITLE_HEAD}統括役 の数えの台本`]);
});
t("本物の 21本: dropped 5（持ち主の名の読み替え 582・628・630・862／単位が無い 750）・done 0・残す 16", () => {
  const cs = countLedgerClose(OPEN, NOW_CV, NOW);
  assert.deepEqual(cs.map((c) => `${c.id}:${c.stage}`), ["582:dropped", "628:dropped", "630:dropped", "750:dropped", "862:dropped"]);
  assert.match(cs[0].why, /持ち主の名「作業員P」は今の読み替え（live-owner）で「統括役」になり.*「数え方を実物で照らしていない: 統括役 の数えの台本」の行に入っている（40日前の行）/);
  assert.match(cs[3].why, /今朝の点検に数えの単位「scripts\/work-items.ts」が無い（直近14日に quality_daily を書いていない・土台の表の物差しにも無い/);
});
t("残す: 今朝も穴の行（変わった・ズレ・古い）・持ち主が今朝の穴の持ち主の行（#581）・testing の行（#907）", () => {
  const ids = new Set(countLedgerClose(OPEN, NOW_CV, NOW).map((c) => c.id));
  for (const id of [581, 634, 635, 700, 854, 863, 864, 905, 906, 907, 908, 1007, 1508, 1509, 1510, 1987]) assert.ok(!ids.has(id), `#${id} は残す`);
});
t("done（単位の行）: 照らし済みで照らした後に台本が変わっていない単位は「照らし済み」で閉じる", () => {
  const cs = countLedgerClose([R(2001, "scripts/audit-guide.ts", "2026-11-23")], NOW_CV, NOW);
  assert.deepEqual(cs.map((c) => c.stage), ["done"]);
  assert.match(cs[0].why, /今朝の点検で「scripts\/audit-guide.ts」は照らし済み（照らした日 2026-11-23・台本の最後の変更 2026-11-20・38日前の行）/);
});
t("done（# の単位）: 30日の内に照らし直した物は台本の変更日なしで閉じる・30日を超えたら残す", () => {
  const cv = { ...NOW_CV, status: unitStatusOf(UNITS, [...VERIFS, V(`${S}#exam_cost_usd`, "2026-12-20")], lc), unverified: unverifiedOf(UNITS, [...VERIFS, V(`${S}#exam_cost_usd`, "2026-12-20")], lc, TODAY) };
  assert.deepEqual(countLedgerClose(OPEN, cv, NOW).filter((c) => c.id >= 1508).map((c) => `${c.id}:${c.stage}`), ["1509:done"]);
});
t("git が読めない朝（台本の最後の変更が分からない）は、照らしの記録があっても単位の行を done にしない", () => {
  const blind = () => null;
  const cv = { status: unitStatusOf(UNITS, VERIFS, blind), unverified: unverifiedOf(UNITS, VERIFS, blind, TODAY), complete: true };
  // unverifiedOf は変更日なしだと「変わった」を出さない＝穴に見えない。閉じる手はそれを緑と言わない
  assert.ok(!cv.unverified.some((u) => u.key === "scripts/check-linkage.ts"));
  assert.deepEqual(countLedgerClose(OPEN, cv, NOW).filter((c) => c.stage === "done").map((c) => c.id), []);
});
t("done（持ち主の行）: 今の持ち主の一度も照らしていない台本が 0本なら閉じる（読み替えの先にも無い）", () => {
  const cv = { ...NOW_CV, unverified: NOW_CV.unverified.filter((u) => u.kind !== "never") };
  const cs = countLedgerClose([R(2002, "作業員W1 の数えの台本", "2026-12-01"), R(2003, "作業員L の数えの台本", "2026-12-01")], cv, NOW);
  assert.deepEqual(cs.map((c) => `${c.id}:${c.stage}`), ["2002:done", "2003:done"]);
  assert.match(cs[0].why, /今朝の点検で「作業員W1」の一度も照らしていない数えの台本が 0本（30日前の行）/);
  assert.match(cs[1].why, /「統括役」の一度も照らしていない数えの台本が 0本/);
});
t("読みが欠けた朝は閉じない: complete=false・単位が線より少ない", () => {
  assert.deepEqual(countLedgerClose(OPEN, { ...NOW_CV, complete: false }, NOW), []);
  assert.deepEqual(countLedgerClose(OPEN, { ...NOW_CV, status: NOW_CV.status.slice(0, COUNT_CLOSE_MIN_UNITS - 1) }, NOW), []);
});
t("7日の線: 作って7日たっていない行は閉じない", () => {
  assert.deepEqual(countLedgerClose([R(2004, "scripts/work-items.ts", "2026-12-28"), R(2005, "作業員P の数えの台本", "2026-12-24")], NOW_CV, NOW).map((c) => c.id), [2005]);
});
t("todo の行だけ: building・testing・blocked の行は人が持っているので閉じない", () => {
  assert.deepEqual(countLedgerClose(["building", "testing", "blocked", "waiting_owner"].map((s, i) => R(2010 + i, "scripts/work-items.ts", "2026-11-26", s)), NOW_CV, NOW), []);
});
t("題の揺れ: 空白なしの持ち主の行も持ち主の行として読む・台本の道の形でない題は触らない・別の題の行は見ない", () => {
  const cs = countLedgerClose([R(2020, "統括役の数えの台本", "2026-11-26"), R(2021, "作業員Pの数えの台本", "2026-11-26"), R(2022, "なにか", "2026-11-26"), { id: 2023, title: "土台「信頼」の決まりが無い", stage: "todo", created_at: "2026-11-26T00:00:00Z" }], NOW_CV, NOW);
  assert.deepEqual(cs.map((c) => `${c.id}:${c.stage}`), ["2021:dropped"]);
});
t("上限 max・並びは id の順・スイッチ（既定 on・=off で止まる）", () => {
  assert.deepEqual(countLedgerClose([...OPEN].reverse(), NOW_CV, NOW, { max: 2 }).map((c) => c.id), [582, 628]);
  assert.equal(countCloseOn({}), true);
  assert.equal(countCloseOn({ COUNT_LEDGER_CLOSE: "off" }), false);
  assert.equal(countCloseOn({ COUNT_LEDGER_CLOSE: " OFF " }), false);
});
t("4点の門: 朝の自己改善が書く done の文は AUTO_GAP_CLOSE_RE・dropped の文は DROP_REASON_RE に当たる", () => {
  const stamp = "01/01 07:00";
  const cs = [...countLedgerClose(OPEN, NOW_CV, NOW), ...countLedgerClose([R(2001, "scripts/audit-guide.ts", "2026-11-23")], NOW_CV, NOW)];
  assert.ok(cs.some((c) => c.stage === "done") && cs.some((c) => c.stage === "dropped"));
  for (const c of cs) {
    const line = c.stage === "done" ? `点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}` : `[${stamp} 朝の自己改善] 閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）`;
    assert.ok(c.stage === "done" ? AUTO_GAP_CLOSE_RE.test(line) : DROP_REASON_RE.test(line), line);
  }
});
t("unitStatusOf: 同じ単位は新しい記録の日・# の単位は台本の変更日を持たない", () => {
  const st = new Map(NOW_CV.status.map((s) => [s.key, s] as const));
  assert.equal(st.get("scripts/check-conductor.ts")?.lastVerified, "2026-11-23");
  assert.equal(st.get(`${S}#aix_first_match`)?.lastChange, null);
  assert.equal(st.get("scripts/audit-never-0.ts")?.lastVerified, null);
});

// 配線（行の頭が // の注記は見ない）
{
  const strip = (f: string) => readFileSync(join(__dirname, ...f.split("/")), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const si = strip("../../self-improve.ts");
  const gi = si.indexOf("ledger.push(...countGapsForLedger(cv.unverified));"), wi = si.indexOf('flag("write") && countCloseOn()'), ci = si.indexOf("countLedgerClose(cvRows, cv, at.getTime())"), li = si.indexOf("- 数え方の行を閉じた ");
  const blk = ci > 0 && li > ci ? si.slice(ci, li) : "";
  t("配線: 朝の自己改善が今朝の点検（cv）で行を作った後にスイッチを見て閉じる", () => { assert.ok(gi > 0 && wi > gi && ci > wi && li > ci); });
  t("配線: todo の行だけ書き換える・書けた行だけ数える・前の next_step は消さずに下へ・done は4点の門の字", () => {
    assert.ok(blk.includes('.eq("id", c.id).eq("stage", "todo").select("id")') && blk.includes("if (!ce && (up ?? []).length) closedCv++;") && blk.includes("\\n${prev}"));
    assert.ok(blk.includes("点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}") && blk.includes("閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）"));
  });
  const ck = strip("../../check-count-verified.ts");
  t("点検の読み: id の順で全部読む（20,000行の止まりと並べ順なしのページ読みをやめた）・今朝の全部の単位の状態と読み切れたかを返す", () => {
    assert.equal((ck.match(/\.order\("id"\)\.range\(a, b\)/g) ?? []).length, 2);
    assert.ok(!/i < 20_000/.test(ck) && !/\.limit\(5000\)/.test(ck));
    assert.ok(ck.includes("status: unitStatusOf(units, vs, lc), complete"));
  });
}

console.log(`count-ledger-close ok ${n}`);
