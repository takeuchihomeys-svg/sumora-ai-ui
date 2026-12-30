// 2026-12-30 W2（台帳 #1649・竹内さんの決め c6366918・統括役 12/30 16時台の OK）: 本物の外れの比べを竹内さんの基準で判定する
//   （数える＝竹内さんの送信・決め・札なし／参考＝従業員の送信・分からない・7晩は全部と並べる・守りは参考・同じ守りで参考の悪化が3晩で作り直しの先頭・数える問題が10問未満は黄）
// 実行: npx tsx scripts/lib/__tests__/realmiss-owner-std.test.ts（env 不要・一時の置き場だけ・全 OK で exit 0）
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compareGroups, judgeWorseOf, nightStdOf, reportLines, stdLines, stdStatusLine, uncomparableLine, uncomparableOf,
  type CompareReport, type ExamRowLite, type SpecLite, type TableRowLite,
} from "../realmiss-compare";
import type { OwnerStd } from "../exam-owner-standard";
import {
  realmissNightLine, realmissNightRecordOf, realmissNightStateOf, rebuildFirstFile, rebuildFirstLine, rebuildFirstOf, stdCounted, stdText, writeRebuildFirst,
  REALMISS_REBUILD_FIRST_FILE, REALMISS_REBUILD_NIGHTS, REALMISS_STD_MIN, type NightRowIn, type NightStd, type RealmissNightRecord,
} from "../realmiss-night";
import { nightRunState, nightRunsOf, partialNightsOf, realmissFlowVerdict, realmissMorningLine, realmissTally, type GroupRun, type RealmissNightsFact } from "../realmiss-auto";
import { bundleLineOf, realmissComparePath, type RealmissCompareLite } from "../exam-ledger-attach";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };

// ── 比べ: 問題6つ（外れ1・守り4・足した1）。合格＝約束なしの返信・不合格＝確認の約束（言ってはいけない 2段:check） ──
const SP: SpecLite = { id: "", accept: ["返信"], mustNot: ["2段:check"] };
const REPLY = { reply_mode: "auto_reply", reply_direction: "お答えする" };
const P = "承知しました。", F = "空室状況を確認させて頂きます。";
const rb = (id: string, rep: number, draft: string): ExamRowLite => ({ id, rep, brain: REPLY, draft: { text: draft } });
const ids6 = ["q1", "q2", "q3", "q4", "q5", "q6"];
const specs = new Map<string, SpecLite>(ids6.map((id) => [id, { ...SP, id }]));
const table: TableRowLite[] = [
  { id: "q1", kind: "miss", watch: 1, scene: "返信:質問", tags: [] }, // 竹内さん: F,F → P,P（直った）
  { id: "q2", kind: "guard", watch: 2, scene: "返信:質問", tags: [] }, // 参考の守り: P,P → F,F（確かな悪化）
  { id: "q3", kind: "guard", watch: 3, scene: "返信:質問", tags: [] }, // 竹内さん: P,P → P,F（悪化）
  { id: "q4", kind: "guard", watch: 4, scene: "AIX:物件", tags: [] }, // 札なし（今まで通り数える）: P,P → F,F（確かな悪化）
  { id: "q5", kind: "added", watch: 5, scene: "返信:質問", tags: [] }, // 参考の足した問題: P,P → F,P（悪化）
  { id: "q6", kind: "guard", watch: 6, scene: "返信:質問", tags: [] }, // 竹内さん: 同じ
];
const main = [rb("q1", 1, F), rb("q1", 2, F), ...["q2", "q3", "q4", "q5", "q6"].flatMap((id) => [rb(id, 1, P), rb(id, 2, P)])];
const on = [rb("q1", 1, P), rb("q1", 2, P), rb("q2", 1, F), rb("q2", 2, F), rb("q3", 1, P), rb("q3", 2, F), rb("q4", 1, F), rb("q4", 2, F), rb("q5", 1, F), rb("q5", 2, P), rb("q6", 1, P), rb("q6", 2, P)];
const LABEL: Record<string, OwnerStd> = { q1: "owner", q2: "ref", q3: "owner", q4: "none", q5: "ref", q6: "owner" };
const ownerOf = (id: string): OwnerStd => LABEL[id] ?? "none";
const rep0 = compareGroups({ table, specs, main, on });
const rep = compareGroups({ table, specs, main, on, ownerOf });

t("ownerOf が無い比べは今まで通り（std の鍵が無い）・ある比べも全部の和は1字も変わらない（7晩は並べる）", () => {
  assert.equal("std" in rep0, false);
  const rest: Partial<CompareReport> = { ...rep };
  delete rest.std;
  assert.deepEqual(rest, rep0, "全部の側（pairs・all・miss・guard・added・札・場面）は同じ");
  assert.deepEqual(rep0.guard.worse, ["q2", "q3", "q4"]);
  assert.deepEqual(rep0.added.worse, ["q5"]);
});

t("竹内さんの基準の和: 参考（従業員の送信・分からない）は数えず参考の和へ・札なしは数える", () => {
  const s = rep.std!;
  assert.deepEqual(s.n, { owner: 3, ref: 2, none: 1 });
  assert.deepEqual(s.refIds, ["q2", "q5"]);
  assert.equal(s.all.n, 4); assert.equal(s.all.compared, 4);
  assert.deepEqual(s.guard.worse, ["q3", "q4"]); assert.deepEqual(s.all.sureWorse, ["q4"]); assert.deepEqual(s.miss.better, ["q1"]);
  assert.equal(s.added.n, 0, "参考の足した問題は数えない");
  assert.deepEqual(s.refAll.worse, ["q2", "q5"]); assert.deepEqual(s.refAll.sureWorse, ["q2"]); assert.deepEqual(s.refGuard.worse, ["q2"]);
});

t("判定の悪化（半分ずつの合図）: 竹内さんの基準があればそちら・無ければ今まで通り・比べのファイル（JSON）でも同じ", () => {
  assert.deepEqual(judgeWorseOf(rep), ["q3", "q4"], "参考の q2・q5 は入らない");
  assert.deepEqual(judgeWorseOf(rep0), ["q2", "q3", "q4", "q5"], "この版の前の比べは全部");
  const json = JSON.parse(JSON.stringify(rep)) as unknown as Parameters<typeof judgeWorseOf>[0];
  assert.deepEqual(judgeWorseOf(json), ["q3", "q4"]);
  const oldJson = JSON.parse(JSON.stringify(rep0)) as unknown as Parameters<typeof judgeWorseOf>[0];
  assert.deepEqual(judgeWorseOf(oldJson), ["q2", "q3", "q4", "q5"]);
  assert.deepEqual(judgeWorseOf(null), []); assert.deepEqual(judgeWorseOf({}), []);
});

t("悪い入力: ownerOf が知らない値を返したら none（安全側＝数える）", () => {
  const odd = compareGroups({ table, specs, main, on, ownerOf: (id) => (id === "q2" ? ("x" as unknown as OwnerStd) : ownerOf(id)) });
  assert.deepEqual(odd.std!.n, { owner: 3, ref: 1, none: 2 });
  assert.ok(odd.std!.guard.worse.includes("q2"));
});

t("晩の控えの数（nightStdOf）: 読めた晩・止めた晩・札が読めない晩・判定に参考が入ったら数える", () => {
  const n = nightStdOf(rep, { on: true, readable: true, labelsAt: "2026-12-29T13:27:00.000Z" });
  assert.deepEqual(n, { on: true, readable: true, labelsAt: "2026-12-29T13:27:00.000Z", owner: 3, ref: 2, none: 1, compared: 4, judgeWorse: ["q3", "q4"], refWorse: ["q2", "q5"], refGuardWorse: ["q2"], refInJudge: 0 });
  const off = nightStdOf(rep0, { on: false, readable: false, labelsAt: null });
  assert.equal(off.on, false); assert.equal(off.compared, 0); assert.deepEqual(off.judgeWorse, []);
  const unread = nightStdOf(rep0, { on: true, readable: false, labelsAt: null });
  assert.equal(unread.on, true); assert.equal(unread.readable, false);
  assert.equal(nightStdOf(rep0, { on: true, readable: true, labelsAt: null }).readable, false, "札を読めたのに std が無い比べは読めない扱い（数える問題の線を当てない）");
  // 悪い入力: 判定の側に参考の問題が混ざった比べ（将来の書き換えの壊れ）→ refInJudge で数える
  const bad = JSON.parse(JSON.stringify(rep)) as CompareReport;
  bad.std!.guard.worse.push("q2");
  assert.equal(nightStdOf(bad, { on: true, readable: true, labelsAt: null }).refInJudge, 1);
});

t("読む行: 頭の次に竹内さんの基準の段（判定はここ）・その後に全部の問題（7晩は並べる）・std が無ければ今までの行のまま", () => {
  const lines = reportLines(rep, { main: "rt-main-1230", on: "rt-on-1230" });
  assert.match(lines[0], /^■ 本物の外れの表: main/);
  assert.match(lines[1], /^ {2}竹内さんの基準（判定はここ）: 数える 4問（竹内さんの送信・決め 3・札なし・印が違う 1）・参考 2問（従業員・分からない＝作り直すまで判定に入れない）$/);
  const iJudge = lines.findIndex((l) => l.includes("判定の悪化（半分ずつの合図）: q3,q4"));
  const iRef = lines.findIndex((l) => l.includes("参考の悪化（判定に入れない）: q2,q5（うち守り 1）"));
  const iAll = lines.findIndex((l) => l.startsWith("  全部の問題（7晩は並べる・判定には使わない）:"));
  const iAllSum = lines.findIndex((l) => l.startsWith("  全部: "));
  assert.ok(iJudge > 1 && iRef > iJudge && iAll > iRef && iAllSum === iAll + 1, "順: 頭 → 竹内さんの基準 → 全部の問題");
  assert.ok(lines.some((l) => l.includes(`数える問題で比べた 4（⚠ 線 ${REALMISS_STD_MIN} より少ない＝黄）`)));
  const old = reportLines(rep0, { main: "rt-main-1230", on: "rt-on-1230" });
  assert.equal(old.some((l) => l.includes("竹内さんの基準")), false);
  assert.deepEqual(stdLines(rep0), []);
  assert.deepEqual(old, lines.filter((_, i) => i === 0 || i > iAll), "std の段を除けば今までの行と同じ");
});

t("比べの頭の1行: 止めた・札が読めない・読めた（印が違う・札なしの数）", () => {
  assert.match(stdStatusLine({ on: false, readable: false, builtAt: null }), /AUTO_STAGE_OWNER_STANDARD=off）: 止めている＝全部の問題で判定する$/);
  assert.match(stdStatusLine({ on: true, readable: false, builtAt: null }), /=on）: 書き手の札 writer-labels\.json が無い・読めない＝全部の問題で判定する/);
  assert.match(stdStatusLine({ on: true, readable: true, builtAt: "2026-12-29T13:27:00.000Z", stale: 2, noLabel: 0 }), /=on）: 判定は竹内さんの基準・全部の問題は並べるだけ｜札 2026-12-29T13:27｜今まで通り数える 印が違う 2・札なし 0$/);
  assert.doesNotMatch(stdStatusLine({ on: true, readable: true, builtAt: "2026-12-29T13:27:00.000Z", stale: 0, noLabel: 0 }), /今まで通り数える/);
});

// ── 晩の控え（数える問題が少ない晩は黄・一部落ちが先・止めた晩と古い晩は今まで通り） ──
const NR = (id: string, m: boolean, o: boolean, kind = "miss"): NightRowIn => ({ id, kind, scene: "返信:質問", main: m, on: o, comparable: m && o });
const rows = (n: number) => Array.from({ length: n }, (_, i) => NR(`p${i}`, true, true));
const stdOf = (compared: number, o: Partial<NightStd> = {}): NightStd => ({ on: true, readable: true, labelsAt: null, owner: compared, ref: 3, none: 0, compared, judgeWorse: [], refWorse: ["r1"], refGuardWorse: [], refInJudge: 0, ...o });
const mm = (key: string) => `${key.slice(5, 7)}${key.slice(8, 10)}`;
const recOf = (key: string, rs: NightRowIn[], std: NightStd | null, unreadable?: string): RealmissNightRecord => realmissNightRecordOf({
  key, at: `${key}T15:00:00.000Z`, from: "run", labels: { main: `rt-main-${mm(key)}`, on: `rt-on-${mm(key)}` }, rows: rs,
  parts: { main: [{ key: "m", label: `rt-main-${mm(key)}-m`, ids: ["x"], exit: 0, spentUsd: 1, capUsd: 3, completed: true, done: 20 }], on: [] }, unitBrainUsd: 0.037, std, unreadable,
});

t("控えの状態: 竹内さんの基準で比べた問題が線より少ない晩は thin（黄）・線ちょうどは流れた・一部落ちが先・止めた晩と std の無い晩は今まで通り", () => {
  const thin = realmissNightStateOf(recOf("2026-12-30", rows(20), stdOf(REALMISS_STD_MIN - 1)));
  assert.equal(thin.state, "thin");
  assert.equal(thin.why, `数える問題が少ない（竹内さんの基準で比べた ${REALMISS_STD_MIN - 1}問・線 ${REALMISS_STD_MIN}）・比べた 20/20・竹内さんの基準 比べた ${REALMISS_STD_MIN - 1}（参考 3・参考の悪化 1）`);
  const edge = realmissNightStateOf(recOf("2026-12-30", rows(20), stdOf(REALMISS_STD_MIN)));
  assert.equal(edge.state, "flowed"); assert.equal(edge.why, `比べた 20/20・竹内さんの基準 比べた ${REALMISS_STD_MIN}（参考 3・参考の悪化 1）`);
  const both = realmissNightStateOf(recOf("2026-12-30", [...rows(5), NR("g1", false, true, "guard")], stdOf(2)));
  assert.equal(both.state, "partial", "一部落ちと少なさが重なれば一部落ち（7晩の3回に入る）"); assert.match(both.why, /・竹内さんの基準 比べた 2（参考 3・参考の悪化 1）$/);
  const off = realmissNightStateOf(recOf("2026-12-30", rows(3), stdOf(0, { on: false, readable: false })));
  assert.equal(off.state, "flowed", "止めた晩は数える問題の線を当てない"); assert.match(off.why, /・竹内さんの基準 止めている（AUTO_STAGE_OWNER_STANDARD=off＝全部で数えた）$/);
  const unread = realmissNightStateOf(recOf("2026-12-30", rows(3), stdOf(0, { readable: false })));
  assert.equal(unread.state, "flowed"); assert.match(unread.why, /・竹内さんの基準 札の表が読めない（全部で数えた）$/);
  const old = realmissNightStateOf(recOf("2026-12-30", rows(3), null));
  assert.equal(old.state, "flowed"); assert.equal(old.why, "比べた 3/3", "std の無い晩（この版の前）は前の字のまま");
  assert.equal(realmissNightStateOf(recOf("2026-12-30", [], stdOf(0))).state, "zero", "比べた 0 は赤のまま");
});

t("控えの1行と std の書き方: thin は「黄（数える問題が少ない）」・読めない晩は std を書かない・判定に参考が入った晩は ⚠", () => {
  assert.match(realmissNightLine(recOf("2026-12-30", rows(20), stdOf(4))), /^2026-12-30 rt-main-1230×rt-on-1230: 黄（数える問題が少ない）・数える問題が少ない（/);
  const u = recOf("2026-12-30", rows(2), stdOf(4), "比べの行が無い");
  assert.equal("std" in u, false);
  assert.equal("std" in recOf("2026-12-30", rows(2), null), false);
  assert.deepEqual(recOf("2026-12-30", rows(2), stdOf(4)).std, stdOf(4));
  assert.equal(stdText(stdOf(12, { refInJudge: 2 })), "・竹内さんの基準 比べた 12（参考 3・参考の悪化 1）・⚠ 判定の悪化に参考 2");
  assert.equal(stdText(null), "");
  assert.equal(stdCounted(stdOf(1)), true); assert.equal(stdCounted(stdOf(1, { on: false })), false); assert.equal(stdCounted(stdOf(1, { readable: false })), false); assert.equal(stdCounted(undefined), false);
});

// ── 作り直しの先頭（同じ守りで参考の悪化が3晩続いた問題） ──
const g = (key: string, refGuardWorse: string[], o: Partial<NightStd> = {}) => recOf(key, rows(12), stdOf(12, { refGuardWorse, ...o }));

t("作り直しの先頭: 1日ずつ続く3晩のすべてに出た守りだけ・晩が空く・足りない・止めた晩は続きを切る・同じ晩の重なりは1つ", () => {
  assert.equal(REALMISS_REBUILD_NIGHTS, 3);
  const r = rebuildFirstOf([g("2026-12-30", ["g2", "g1", "g3"]), g("2026-12-29", ["g1", "g2"]), g("2026-12-28", ["g2", "g1", "g9"]), g("2026-12-27", ["g5"])]);
  assert.deepEqual(r, { ids: ["g1", "g2"], nights: ["2026-12-30", "2026-12-29", "2026-12-28"], why: null }, "新しい3晩だけ・id 順");
  const gap = rebuildFirstOf([g("2026-12-30", ["g1"]), g("2026-12-29", ["g1"]), g("2026-12-27", ["g1"])]);
  assert.deepEqual(gap.ids, []); assert.equal(gap.why, "晩が続いていない（2026-12-29 の前の晩が 2026-12-27）");
  const few = rebuildFirstOf([g("2026-12-30", ["g1"]), g("2026-12-29", ["g1"]), null, undefined]);
  assert.deepEqual(few.ids, []); assert.equal(few.why, "竹内さんの基準で数えた晩が 2/3");
  const offMid = rebuildFirstOf([g("2026-12-30", ["g1"]), g("2026-12-29", ["g1"], { on: false }), g("2026-12-28", ["g1"]), g("2026-12-27", ["g1"])]);
  assert.deepEqual(offMid.ids, [], "止めた晩は数えた晩にならない＝続きが切れる"); assert.match(offMid.why ?? "", /^晩が続いていない/);
  const dup = rebuildFirstOf([g("2026-12-30", ["g1"]), g("2026-12-30", ["g7"]), g("2026-12-29", ["g1"]), g("2026-12-28", ["g1"])]);
  assert.deepEqual(dup.ids, ["g1"], "同じ晩の2つ目は数えない");
  assert.equal(rebuildFirstLine(r), "作り直しの先頭（同じ守りで参考の悪化が3晩続いた・#1649）: 2問（g1,g2）（2026-12-30・2026-12-29・2026-12-28）");
  assert.equal(rebuildFirstLine(gap), "作り直しの先頭（同じ守りで参考の悪化が3晩続いた・#1649）: なし（晩が続いていない（2026-12-29 の前の晩が 2026-12-27））");
  const root = mkdtempSync(join(tmpdir(), "rebuild-first-"));
  try {
    const f = writeRebuildFirst(root, r, "2026-12-30T20:00:00.000Z");
    assert.equal(f, rebuildFirstFile(root)); assert.ok(f.endsWith(REALMISS_REBUILD_FIRST_FILE));
    assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { v: 1, at: "2026-12-30T20:00:00.000Z", nights: ["2026-12-30", "2026-12-29", "2026-12-28"], ids: ["g1", "g2"], why: null });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ── 朝の1行と流れの点検（realmiss-auto）: thin は黄（赤にしない・一部落ちの7晩の数えに入れない） ──
const gr = (label: string, codes: number[], at: string): GroupRun => ({ label, codes, verdict: codes.every((c) => c === 0) ? "流し終えた" : "失敗あり", at });
const runOf = (key: string, rec: RealmissNightRecord) => nightRunsOf({ keys: [key], marks: new Map(), results: [gr(`rt-main-${mm(key)}`, [0], `${key}T14:00:00Z`), gr(`rt-on-${mm(key)}`, [1], `${key}T16:00:00Z`)], queueNames: [], compare: null, nights: new Map([[key, rec]]) })[0];
const jst = (s: string) => Date.parse(`${s}+09:00`);

t("朝の1行と流れの点検: 数える問題が少ない晩は黄の1行・流れの点検は ok（黄）・数え thin・一部落ちの7晩には入れない", () => {
  const key = "2026-12-30", morning = jst("2026-12-31T07:00:00");
  const thinRun = runOf(key, recOf(key, rows(20), stdOf(4)));
  const s = nightRunState(thinRun, morning);
  assert.equal(s.state, "thin"); assert.match(s.why, /^main rt-main-1230・全部 on rt-on-1230・数える問題が少ない（竹内さんの基準で比べた 4問・線 10）/);
  const f: RealmissNightsFact = { since: "2026-12-01", runs: [thinRun, runOf("2026-12-29", recOf("2026-12-29", rows(20), stdOf(15)))] };
  const tl = realmissTally(f, morning);
  assert.equal(tl.thin, 1); assert.equal(tl.ok, 1); assert.equal(tl.open, 0); assert.equal(tl.broken, 0);
  assert.equal(partialNightsOf(f, morning, key), 0);
  const line = realmissMorningLine(f, morning)!;
  assert.match(line, /^- 昨晩（12\/30）の本物の外れの表は黄・数える問題が少ない（main rt-main-1230・/);
  assert.match(line, /・直近2晩: 流れた 1・数える問題が少ない 1・積まれなかった 0・壊れた 0（#1649）$/);
  const v = realmissFlowVerdict(f, morning);
  assert.equal(v.state, "ok"); assert.match(v.why, /^12\/30 の晩: 黄・数える問題が少ない（main rt-main-1230・/);
  const green: RealmissNightsFact = { since: "2026-12-01", runs: [runOf(key, recOf(key, rows(20), stdOf(15)))] };
  assert.equal(realmissMorningLine(green, morning), null, "流れた晩は今まで通り出さない");
  assert.doesNotMatch(realmissFlowVerdict(green, morning).why, /数える問題が少ない/);
});

// ── 朝の1枚の一番上の1行（realmiss-uncomparable の morning）: 竹内さんの基準と作り直しの先頭を並べる ──
t("比べられない数の1行: 竹内さんの基準の数を並べる・少なければ ⚠・作り直しの先頭の数・std が無ければ前の字のまま", () => {
  const u = uncomparableOf(rep);
  const base = uncomparableLine(u, { main: "rt-main-1230", on: "rt-on-1230" });
  assert.equal(base, "- 夜の比べ（本物の外れの表 rt-on-1230／rt-main-1230）: 比べられない 0/6・比べた 6");
  const withStd = uncomparableLine(u, { main: "rt-main-1230", on: "rt-on-1230", std: nightStdOf(rep, { on: true, readable: true, labelsAt: null }), rebuildFirst: 2 });
  assert.equal(withStd, "- 夜の比べ（本物の外れの表 rt-on-1230／rt-main-1230）: 比べられない 0/6・比べた 6・竹内さんの基準 比べた 4（参考 2・参考の悪化 2）（⚠ 数える問題が少ない・線 10）・作り直しの先頭 2問");
  const offLine = uncomparableLine(u, { main: "rt-main-1230", on: "rt-on-1230", std: nightStdOf(rep0, { on: false, readable: false, labelsAt: null }), rebuildFirst: null });
  assert.match(offLine, /・比べた 6・竹内さんの基準 止めている（AUTO_STAGE_OWNER_STANDARD=off＝全部で数えた）$/);
});

// ── 台帳の束の1行（exam-ledger-attach の bundleLineOf・統括役 12/30 17時台「並べる」）: 比べの控え（JSON）→ 係の finish → 台帳 ──
t("台帳の束の1行: 比べの控え（JSON）から全部と竹内さんの基準を並べる・参考の守り（q2 の確かな下がり）は竹内さんの基準の数に入らない・std の無い控えは前の1行のまま・控えは std ごと書き係が同じ所を読む", () => {
  const head = { main: "rt-main-1230", on: "rt-on-1230", groupsOk: true };
  const j = JSON.parse(JSON.stringify({ ...head, ...rep })) as RealmissCompareLite;
  const j0 = JSON.parse(JSON.stringify({ ...head, ...rep0 })) as RealmissCompareLite;
  assert.equal(bundleLineOf(3, j0), "束 3本で試した（個別の判定でない・半分ずつで狭める）: 確かに下がった 2（守り 2）・確かに上がった 1・比べた 6/6");
  assert.equal(bundleLineOf(3, j), "束 3本で試した（個別の判定でない・半分ずつで狭める）: 全部 確かに下がった 2（守り 2）・確かに上がった 1・比べた 6/6｜竹内さんの基準 確かに下がった 1（守り 1）・確かに上がった 1・比べた 4/4・参考 2問");
  const src = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /writeFileSync\(compareFile\(onLabel\), JSON\.stringify\(\{ main: mainLabel, on: onLabel, [^\n]*, \.\.\.rep \}, null, 1\)\);/, "比べの控えは rep ごと（std も）書く");
  assert.ok(src.includes('const RESULTS_DIR = join("scripts", "brain-exam", "results");') && src.includes("const compareFile = (label: string) => join(RESULTS_DIR, `${label}.realmiss-compare.json`);"));
  assert.equal(realmissComparePath("C:/x", "rt-on-1230"), join("C:/x", "scripts", "brain-exam", "results", "rt-on-1230.realmiss-compare.json"), "係は台本と同じ置き場を読む");
  const ec = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  assert.ok(ec.includes("compare: on ? rj(la.realmissComparePath(j.cwd!, j.label)) : null"), "係の finish は比べの控えをそのまま渡す（欄を選び直さない）");
});

// ── 表の台本のつなぎ（文言でなく置き所）: 判定は judgeWorseOf の1か所・札は ownerStandardIndex の1つ・brain-exam.ts は変えない ──
t("表の台本のつなぎ: 比べに ownerOf・頭の1行は比べの前・合図と半分ずつは judgeWorseOf・控えに std・作り直しの先頭は控えの後・札は W1 の表と ownerStandardIndex", () => {
  const src = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
  const cap = src.slice(src.indexOf("function compareAndPrint("), src.indexOf("\n}\n", src.indexOf("function compareAndPrint(")));
  assert.match(cap, /const rep = compareGroups\(\{ [^\n]*, ownerOf: os\.ix \? os\.ix\.of : null \}\);/);
  assert.ok(cap.indexOf("console.log(stdStatusLine(") < cap.indexOf("const rep = compareGroups("), "頭の1行は比べの前");
  assert.ok(cap.indexOf("const nstd = nightStdOf(rep, { on: os.on, readable: os.readable, labelsAt: os.builtAt });") > cap.indexOf("const rep = compareGroups("));
  assert.match(cap, /const worse = judgeWorseOf\(rep\);\n {2}if \(worse\.length\) console\.log\(`\\n {2}半分ずつ（1行）/);
  assert.ok(cap.indexOf("const rebuildFirst = nightRec ? rebuildFirstAfter(nightRec) : null;") > cap.indexOf("const nightRec = opts.morning ? writeNightRecord("), "作り直しの先頭は控えの後");
  assert.match(cap, /std: nstd, rebuildFirst: rebuildFirst\?\.ids\.length \?\? null \}\);/);
  assert.equal((src.match(/\.guard\.worse, \.\.\./g) ?? []).length, 0, "合図の id を手で並べる所が残っていない（judgeWorseOf の1か所）");
  const bi = src.slice(src.indexOf("async function bisect("), src.indexOf("\n}\n", src.indexOf("async function bisect(")));
  assert.ok(bi.includes("const worse = judgeWorseOf(cmp);") && bi.includes("worse: rep ? judgeWorseOf(rep) : []"), "半分ずつの絞りも判定の悪化");
  const ox = src.slice(src.indexOf("function ownerIx("), src.indexOf("function nightBackfill("));
  assert.ok(ox.includes("const on = ownerStandardOn();") && ox.includes('join("scripts", "brain-exam", "writer-labels.json")') && ox.includes("ownerStandardIndex(labels, probs)"), "札は W1 の表・読み口は段上げの門と同じ");
  assert.ok(ox.includes("if (ownerIxMemo) return ownerIxMemo;"), "問題集は1回だけ読む（半分ずつでも読み直さない）");
  const wr = src.slice(src.indexOf("function writeNightRecord("), src.indexOf("function rebuildFirstAfter("));
  assert.match(wr, /doneOf: \(label\) => partDoneCount\(label\), unitBrainUsd: PLAN_UNIT\.brain, std,\n/);
  const ra = src.slice(src.indexOf("function rebuildFirstAfter("), src.indexOf("function ownerIx("));
  assert.ok(ra.includes("if (!stdCounted(rec.std)) return null;") && ra.includes("} catch (e) {"), "数えた晩だけ・書けなくても比べは止めない");
  const be = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  assert.equal(/ownerStandardIndex|judgeWorseOf|writer-labels\.json/.test(be), false, "採点の要約（brain-exam.ts）は変えない（統括役 12/30 16時台・朝の行 C）");
  const rc = readFileSync(join(__dirname, "..", "realmiss-compare.ts"), "utf8");
  const rn = readFileSync(join(__dirname, "..", "realmiss-night.ts"), "utf8");
  assert.ok(/import type \{ OwnerStd \} from "\.\/exam-owner-standard";/.test(rc), "札の型だけを読む（数え方の正本は exam-owner-standard の1つ）");
  assert.equal(/from "\.\/realmiss-compare"/.test(rn), false, "realmiss-night は realmiss-compare を読まない（輪にしない）");
});

console.log(`realmiss-owner-std ok ${ok}`);
