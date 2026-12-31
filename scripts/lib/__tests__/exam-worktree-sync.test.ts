// 係の試験の作業ツリーを流す前に origin/main に合わせる（scripts/lib/exam-worktree-sync.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-worktree-sync.test.ts（全 PASS で exit 0）
import { decideSync, isExamWorktree, followMainAllowed, pairPartnerLabels, decidePairPin } from "../exam-worktree-sync";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const base = { enabled: true, isExamWorktree: true, behind: 12, porcelain: [] as string[] };
ok("遅れていて変更なし→合わせる", decideSync(base).action === "merge");
ok("遅れていない→何もしない", decideSync({ ...base, behind: 0 }).action === "skip");
ok("止めるスイッチ・試験の作業ツリーでない→何もしない", decideSync({ ...base, enabled: false }).action === "skip" && decideSync({ ...base, isExamWorktree: false }).action === "skip");
ok("未追跡のファイルだけ→合わせる", decideSync({ ...base, porcelain: ["?? scripts/brain-exam/gate-excluded.json", ""] }).action === "merge");
const mem = decideSync({ ...base, porcelain: [" M memory/rules_digest_review.md"] });
ok("memory/ の md だけの変更→合わせる（早送りで合わさる時だけ）", mem.action === "merge" && (mem as { memoryOnlyDirty: boolean }).memoryOnlyDirty);
const st = decideSync({ ...base, porcelain: [" M memory/rules_digest_review.md", " M scripts/brain-exam.ts"] });
ok("コードの未コミットの変更→止める", st.action === "stop" && /scripts\/brain-exam\.ts/.test((st as { why: string }).why), st);
ok("memory/ の下の深い所は止める", decideSync({ ...base, porcelain: [" M memory/sub/x.md"] }).action === "stop");
ok("試験の作業ツリーの名前", isExamWorktree("C:/x/.claude/worktrees/exam-night", {}) && !isExamWorktree("C:/x/.claude/worktrees/k2-apr-1120", {}) && isExamWorktree("C:/x/wt-a/", { EXAM_SYNC_WORKTREES: "wt-a" }));
// 2026-12-12 作業員C: --follow-main（積んだ時に HEAD＝origin/main の依頼は作業員の作業ツリーでも流す前に早送り）
ok("followMain なら作業員の作業ツリーも合わせる対象", isExamWorktree("C:/x/.claude/worktrees/c-search-brain-1209", {}, true) && !isExamWorktree("C:/x/.claude/worktrees/c-search-brain-1209", {}, false));
ok("--follow-main は HEAD＝origin/main の時だけ", followMainAllowed("abc123", "abc123").ok && !followMainAllowed("abc123", "def456").ok && !followMainAllowed(null, "def456").ok);
ok("followMain でも未コミットの変更があれば止める（今まで通り）", decideSync({ enabled: true, isExamWorktree: isExamWorktree("C:/x/c-a", {}, true), behind: 3, porcelain: [" M scripts/brain-exam/spec.json"] }).action === "stop");
ok("followMain で遅れていて綺麗なら早送り", decideSync({ enabled: true, isExamWorktree: isExamWorktree("C:/x/c-a", {}, true), behind: 21, porcelain: ["?? scripts/brain-exam/problems.json.bak"] }).action === "merge");
// 2026-12-29 統括役（12/28 の晩の実物）: rt-main-1228 は 3dd8a9ea2・rt-on-1228 は流す直前の早送りで c2d220905＝違う版で比べた
ok("対の相手の名: on↔off・on↔main を入れ替える", JSON.stringify(pairPartnerLabels("rt-on-1228")) === JSON.stringify(["rt-off-1228", "rt-main-1228"]) && JSON.stringify(pairPartnerLabels("nmk1890-off")) === JSON.stringify(["nmk1890-on"]) && JSON.stringify(pairPartnerLabels("rt-main-1228")) === JSON.stringify(["rt-on-1228"]) && JSON.stringify(pairPartnerLabels("cat1943e-on")) === JSON.stringify(["cat1943e-off", "cat1943e-main"]), pairPartnerLabels("rt-on-1228"));
ok("対の相手の名: on／off／main の塊が無い名は相手なし（語の中の on は数えない）", pairPartnerLabels("tsc-bundle-eve2-1229a").length === 0 && pairPartnerLabels("ontology-x").length === 0 && pairPartnerLabels("").length === 0);
const H1 = "3dd8a9ea2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", H2 = "c2d220905bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const nowPin = Date.parse("2026-12-28T18:00:49Z");
const mainRun = { label: "rt-main-1228", at: "2026-12-28T18:00:40Z", runHead: H1 };
const pinned = decidePairPin({ partners: [mainRun], head: H1, nowMs: nowPin, enabled: true });
ok("実物: 前の組が同じ版で流れた→早送りしない（pin）・行に前の組と版", pinned.pin && pinned.line.includes("rt-main-1228") && pinned.line.includes("3dd8a9ea2"), pinned);
const moved = decidePairPin({ partners: [mainRun], head: H2, nowMs: nowPin, enabled: true });
ok("前の組と今の版が既に違う→pin しない・⚠ の行で両方の版", !moved.pin && moved.line.startsWith("⚠") && moved.line.includes("3dd8a9ea2") && moved.line.includes("c2d220905"), moved);
ok("相手の結果が無い（この組が前の半分）→今まで通り（行なし）", (() => { const d = decidePairPin({ partners: [], head: H1, nowMs: nowPin, enabled: true }); return !d.pin && d.line === ""; })());
ok("相手の結果に版の記録が無い（前の形）→今まで通り", (() => { const d = decidePairPin({ partners: [{ ...mainRun, runHead: null }], head: H1, nowMs: nowPin, enabled: true }); return !d.pin && d.line === ""; })());
ok("相手が18時間より前（前の晩の同じ名）→今まで通り", !decidePairPin({ partners: [{ ...mainRun, at: "2026-12-27T23:00:00Z" }], head: H1, nowMs: nowPin, enabled: true }).pin);
ok("相手の時刻が今より後・読めない時刻→今まで通り", !decidePairPin({ partners: [{ ...mainRun, at: "2026-12-28T19:00:00Z" }], head: H1, nowMs: nowPin, enabled: true }).pin && !decidePairPin({ partners: [{ ...mainRun, at: "x" }], head: H1, nowMs: nowPin, enabled: true }).pin);
ok("止めるスイッチ EXAM_PAIR_PIN=off→pin しない・行なし", (() => { const d = decidePairPin({ partners: [mainRun], head: H1, nowMs: nowPin, enabled: false }); return !d.pin && d.line === ""; })());
ok("相手が2つ（off と main）なら新しい方で決める", decidePairPin({ partners: [{ label: "rt-off-1228", at: "2026-12-28T10:00:00Z", runHead: H2 }, mainRun], head: H1, nowMs: nowPin, enabled: true }).pin);
ok("今の HEAD が読めない→pin しない（⚠）", (() => { const d = decidePairPin({ partners: [mainRun], head: null, nowMs: nowPin, enabled: true }); return !d.pin && d.line.startsWith("⚠"); })());
console.log(`exam-worktree-sync: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
