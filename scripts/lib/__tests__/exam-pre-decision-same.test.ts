// 判断の前の材料が off と on で1字も同じかの数え（scripts/lib/exam-pre-decision-same.ts・CLI scripts/exam-pre-decision-same.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-pre-decision-same.test.ts（LLM も DB も使わない）
// 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「ブレインの呼び出しの要求の写しの鍵を off と on で比べる」・brain-core は直さない）
//   構造を見る: 窓（最後の判断の呼び出しまで）・並びだけ違う・判断の後ろの違い・時刻の数だけの違い（答えを分け合う／分け合わない）・前の段の答えの揺れ・
//   失敗の場所・名札の正本（brain-core の中の字）・CLI が文の欄を持たない事。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DECISION_ACTIONS, PRE_META_RUN_FIELDS, PRE_RUN_FIELDS, PRE_SNAP_FIELD, PRE_UNUSABLE_WHYS, comparePreDecision, comparePreDecisionPair, envCheckOf, headsVerdictOf, loadPreDecisionSaved, preDecisionCalls, preDecisionEnvLine, preDecisionHeadsLine, preDecisionLine, preDecisionMorningPart, preDecisionSaveDir, preDecisionSavedOf, preEnvSideOf, probeLikeOf, type PreCall, type PreEnvCheck, type PreEnvSide, type PreHeads, type PreResult, type PreRow, type PreSaved, type RelTimeOnly } from "../exam-pre-decision-same";
import { envSideOfTexts, headOfMetaText, matmissFileOf, metaFileOf, preRowsOf, relTimeOnlyBodies, relTimeOnlyFromCassette, snapDayOfMatmissText, switchNamesOf } from "../../exam-pre-decision-same";
import { PRE_KINDS, PRE_WEEK_DAYS, PRE_WEEK_TOP, preDecisionWeekPart, preKindCountsOf, preKindOf, type PreKind } from "../exam-pre-decision-same";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const root = join(__dirname, "..", "..", "..");
const c = (action: string | null, pk: string, sha = `s-${pk}`, src = "pin"): PreCall => ({ action, pk, key: `k-${pk}`, sha, src });
const row = (id: string, calls: PreCall[] | null, o: Partial<PreRow> = {}): PreRow => ({ id, rep: 1, llmCalls: calls, ...o });
const kind = (a: PreRow | undefined, b: PreRow | undefined, rel?: RelTimeOnly) => comparePreDecisionPair(a, b, rel);
/** 試験の見比べ: 鍵の頭が「T:」の2つは時刻の数だけの違い */
const relT: RelTimeOnly = (x, y) => x.pk.startsWith("T:") && y.pk.startsWith("T:");

t("名札の正本: 判断の呼び出しの3つは brain-core の LLM_ACTION_HEADER の字にある・brain-core の名札は全部 判断／判断でない のどちらかに分けてある", () => {
  const bc = readFileSync(join(root, "app/lib/brain-core.ts"), "utf8");
  assert.match(bc, /\[LLM_ACTION_HEADER\]: isFreshLayer \? "brain_fresh" : "brain_full"/);
  assert.match(bc, /\[LLM_ACTION_HEADER\]: "brain_fresh_claude"/);
  const names = new Set<string>();
  for (const m of bc.matchAll(/\[LLM_ACTION_HEADER\]: ([^,}\n]+)/g)) for (const q of m[1].matchAll(/"([^"]+)"/g)) names.add(q[1]);
  const NOT_DECISION = ["brain-warm", "brain_checkpoint", "brain_strategy"]; // 温め・セーブデータ作り・戦略の要約（判断の呼び出しではない）
  assert.deepEqual([...names].sort(), [...DECISION_ACTIONS, ...NOT_DECISION].sort(), "brain-core に新しい名札ができた＝判断の呼び出しか決めて DECISION_ACTIONS か NOT_DECISION に入れる");
  for (const x of NOT_DECISION) assert.equal(DECISION_ACTIONS.has(x), false, x);
});

t("窓: 最後の判断の呼び出しまで（作り直しの brain_fresh_claude も判断）・判断が無ければ null・セーブデータ作りや AIX のブレインは判断でない", () => {
  const calls = [c("conductor_intake", "a"), c("brain_fresh", "b"), c("rpc:match_x", "x"), c("brain_fresh_claude", "b2"), c("reply_generate", "w")];
  assert.deepEqual(preDecisionCalls(calls)?.map((x) => x.pk), ["a", "b", "x", "b2"]);
  assert.equal(preDecisionCalls([c("brain_checkpoint", "k"), c("aix_brain", "q"), c("brain-warm", "w")]), null);
  assert.equal(preDecisionCalls(null), null);
  assert.equal(preDecisionCalls([]), null);
});

t("同じ: 窓の鍵が全部同じ・並びだけ違う（同時に呼んだ物）も同じ・判断の後ろ（書き手・判定・セーブデータ）の違いは見ない", () => {
  const off = row("q1", [c("near", "n"), c("intake", "i"), c("brain_full", "B"), c("reply_generate", "w1"), c(null, "judge1"), c("brain_checkpoint", "k1")]);
  const on = row("q1", [c("intake", "i"), c("near", "n"), c("brain_full", "B", "other-answer"), c("reply_generate", "w2", "x", "record"), c(null, "judge2"), c("brain_checkpoint", "k2", "y", "miss")]);
  assert.deepEqual(kind(off, on), { kind: "same" });
});

t("違う: 判断の呼び出しの要求が変わった（前の段は鍵も答えも同じ）・上流の呼び出しが変わったらその名札・on が長い時はその呼び出し", () => {
  assert.deepEqual(kind(row("q", [c("intake", "i"), c("brain_full", "B1")]), row("q", [c("intake", "i"), c("brain_full", "B2")])), { kind: "differ", at: "brain_full" });
  assert.deepEqual(kind(row("q", [c("near", "n1"), c("brain_full", "B1")]), row("q", [c("near", "n2"), c("brain_full", "B2")])), { kind: "differ", at: "near" });
  assert.deepEqual(kind(row("q", [c("brain_full", "B")]), row("q", [c("rpc:match_y", "y"), c("brain_full", "B")])), { kind: "differ", at: "rpc:match_y" });
  assert.deepEqual(kind(row("q", [c("intake", "i"), c("brain_fresh", "F")]), row("q", [c("intake", "i"), c("brain_fresh", "F"), c("extra", "e"), c("brain_fresh_claude", "R")])), { kind: "differ", at: "extra" });
});

t("名札の無い呼び出しは並べの比べに入れない（12/27 の同じ off どうしで数が 6個と 2個）・名札のある呼び出しがそろえば同じ・名札が無くても窓の中の失敗は数える", () => {
  const off = row("q", [c(null, "u0"), c("brain_full", "B"), c(null, "u1"), c(null, "u2"), c(null, "u3"), c("conductor_intake", "I"), c("brain_fresh", "F")]);
  const on = row("q", [c("brain_full", "B"), c(null, "v1"), c("conductor_intake", "I"), c("brain_fresh", "F")]);
  assert.deepEqual(kind(off, on), { kind: "same" });
  assert.deepEqual(kind(off, row("q", [c("brain_full", "B"), c(null, "v1"), c("conductor_intake", "I2"), c("brain_fresh", "F")])), { kind: "differ", at: "conductor_intake" });
  assert.deepEqual(kind(off, row("q", [c("brain_full", "B"), c(null, "v1", "s", "miss"), c("conductor_intake", "I"), c("brain_fresh", "F")])), { kind: "unusable", why: "失敗" });
});

t("作り直しの判断（最後の判断）までが窓: 最初の判断の後・作り直しの前の違いも数える", () => {
  const off = row("q", [c("brain_fresh", "F"), c("intake2", "a"), c("brain_fresh_claude", "R")]);
  const on = row("q", [c("brain_fresh", "F"), c("intake2", "b"), c("brain_fresh_claude", "R")]);
  assert.deepEqual(kind(off, on), { kind: "differ", at: "intake2" });
});

t("時刻の数だけ違う: 見比べが無ければ 違う（12/27 の別々の2回の型）・答えを分け合えば最後まで見る・分け合わなければその先は見ていない・その先の本当の違いは 違う", () => {
  // 12/27 の本物の型: 最初の brain_full の本文が「N日経過」の数だけ違い、別々に呼んだので答えも違う
  const off = row("q", [c("brain_full", "T:a", "ans-a", "record"), c("intake", "i1", "x1", "record"), c("brain_fresh", "F1", "f1", "record")]);
  const on = row("q", [c("brain_full", "T:b", "ans-b", "record"), c("intake", "i2", "x2", "record"), c("brain_fresh", "F2", "f2", "record")]);
  assert.deepEqual(kind(off, on), { kind: "differ", at: "brain_full" }, "見比べが無い時は鍵の違い＝違う（安全側）");
  assert.deepEqual(kind(off, on, relT), { kind: "time", at: "brain_full", full: false });
  // 答えを分け合う組（probe の同じ録音）なら先まで見る
  const offP = row("q", [c("brain_full", "T:a", "same"), c("intake", "i"), c("brain_fresh", "F")]);
  assert.deepEqual(kind(offP, row("q", [c("brain_full", "T:b", "same"), c("intake", "i"), c("brain_fresh", "F")]), relT), { kind: "time", at: "brain_full", full: true });
  assert.deepEqual(kind(offP, row("q", [c("brain_full", "T:b", "same"), c("intake", "i"), c("brain_fresh", "F2")]), relT), { kind: "differ", at: "brain_fresh" });
  // 時刻のずれの後で、鍵は同じなのに答えが違う＝その先は見ていない
  assert.deepEqual(kind(offP, row("q", [c("brain_full", "T:b", "same"), c("intake", "i", "other"), c("brain_fresh", "F")]), relT), { kind: "time", at: "brain_full", full: false });
});

t("比べられない: 鍵が違う所より前に、鍵は同じで答え（sha）が違う呼び出しがある＝別々に呼んだ答えの揺れ・鍵が全部同じなら答えが違っても同じ", () => {
  const off = row("q", [c("near", "n", "ans1", "record"), c("brain_full", "B1")]);
  const on = row("q", [c("near", "n", "ans2", "record"), c("brain_full", "B2")]);
  assert.deepEqual(kind(off, on), { kind: "unusable", why: "前の段の答えが違う" });
  assert.deepEqual(kind(off, on, relT), { kind: "unusable", why: "前の段の答えが違う" });
  assert.deepEqual(kind(row("q", [c("near", "n", "ans1"), c("brain_full", "B")]), row("q", [c("near", "n", "ans2"), c("brain_full", "B")])), { kind: "same" });
});

t("比べられない: 行が無い・行の失敗・窓の中の録音で止まった（miss）と呼び出しの失敗（fail）・判断の呼び出しが無い（窓の外の miss は数えない）", () => {
  const ok = row("q", [c("brain_full", "B")]);
  assert.deepEqual(kind(undefined, ok), { kind: "unusable", why: "行が無い" });
  assert.deepEqual(kind(ok, undefined), { kind: "unusable", why: "行が無い" });
  assert.deepEqual(kind(row("q", [c("brain_full", "B")], { error: "x" }), ok), { kind: "unusable", why: "失敗" });
  assert.deepEqual(kind(ok, row("q", [c("near", "n", "s", "miss"), c("brain_full", "B")])), { kind: "unusable", why: "失敗" });
  assert.deepEqual(kind(row("q", [c("brain_full", "B", "s", "fail")]), ok), { kind: "unusable", why: "失敗" });
  assert.deepEqual(kind(ok, row("q", [c("brain_checkpoint", "k")])), { kind: "unusable", why: "判断の呼び出しが無い" });
  assert.deepEqual(kind(ok, row("q", null)), { kind: "unusable", why: "判断の呼び出しが無い" });
  assert.deepEqual(kind(ok, row("q", [c("brain_full", "B"), c("reply_generate", "w", "s", "miss")])), { kind: "same" });
});

t("まとめ: 問題×回ごと・同じ問題×回の2行目は使わない・凍結の外と言えるのは 違う 0・時刻の先を見ていない 0・同じ 1以上 だけ", () => {
  const off = [row("q1", [c("brain_full", "A")]), row("q1", [c("brain_full", "A")], { rep: 2 }), row("q2", [c("brain_full", "C")]), row("q3", [c("brain_full", "D")], { error: "x" })];
  const on = [row("q1", [c("brain_full", "A")]), row("q1", [c("brain_full", "Z")]), row("q1", [c("brain_full", "A")], { rep: 2 }), row("q2", [c("brain_full", "C2")]), row("q3", [c("brain_full", "D")]), row("q4", [c("brain_full", "E")])];
  const r = comparePreDecision(off, on);
  assert.equal(r.n, 5);
  assert.deepEqual(r.same, ["q1#1", "q1#2"]);
  assert.deepEqual(r.differ, [{ key: "q2#1", at: "brain_full" }]);
  assert.deepEqual(r.unusable.map((u) => `${u.key}:${u.why}`), ["q3#1:失敗", "q4#1:行が無い"]);
  assert.equal(r.ok, false, "違う 1 がある");
  assert.equal(comparePreDecision([row("q1", [c("brain_full", "A")])], [row("q1", [c("brain_full", "A")])]).ok, true);
  assert.equal(comparePreDecision([row("q1", null)], [row("q1", null)]).ok, false, "同じ 0＝数が出ていない");
  assert.equal(comparePreDecision([], []).ok, false);
  const s = row("q1", [c("brain_full", "A")]);
  const full = [row("q2", [c("brain_full", "T:a", "same")])], fullOn = [row("q2", [c("brain_full", "T:b", "same")])];
  const notFull = [row("q2", [c("brain_full", "T:a", "x1"), c("brain_fresh", "F")])], notFullOn = [row("q2", [c("brain_full", "T:b", "x2"), c("brain_fresh", "F")])];
  assert.equal(comparePreDecision([s, ...full], [s, ...fullOn], relT).ok, true, "時刻の数だけで全部見た行は止めない");
  const r2 = comparePreDecision([s, ...notFull], [s, ...notFullOn], relT);
  assert.equal(r2.ok, false, "時刻のずれの先を見ていない行があれば凍結の外と言わない");
  assert.deepEqual(r2.time, [{ key: "q2#1", at: "brain_full", full: false }]);
});

t("1行: 同じ/全部・時刻の数だけ（全部見た／見ていない）・違うの問題×回と名札・比べられないの訳ごとの数・判断の4つ", () => {
  const off = [row("q1", [c("brain_full", "A")]), row("q2", [c("brain_full", "C")]), row("q3", null)];
  const on = [row("q1", [c("brain_full", "A")]), row("q2", [c("near", "n"), c("brain_full", "C")]), row("q3", null)];
  const line = preDecisionLine(comparePreDecision(off, on), "net2-1230");
  assert.match(line, /（net2-1230）: 同じ 1\/3・時刻の数だけ違う 0・違う 1（q2#1: near から）・比べられない 1（/);
  for (const w of PRE_UNUSABLE_WHYS) assert.ok(line.includes(`${w} `), w);
  assert.match(line, /判断の呼び出しが無い 1/);
  assert.match(line, /凍結に触れる/);
  assert.match(preDecisionLine(comparePreDecision([row("q1", [c("brain_full", "A")])], [row("q1", [c("brain_full", "A")])])), /同じ 1\/1・時刻の数だけ違う 0・違う 0・比べられない 0（.*）＝判断の前の材料は off と on で同じ（凍結の外）$/);
  assert.match(preDecisionLine(comparePreDecision([], [])), /数が出ていない/);
  const lt = preDecisionLine(comparePreDecision([row("q2", [c("brain_full", "T:a", "x1")])], [row("q2", [c("brain_full", "T:b", "x2")])], relT));
  assert.match(lt, /時刻の数だけ違う 1（全部見た 0・その先は答えが別々で見ていない 1）・違う 0/);
  assert.match(lt, /probe の off\/on で確かめ直す/);
  const many = Array.from({ length: 10 }, (_, i) => `q${i}`);
  const l2 = preDecisionLine(comparePreDecision(many.map((id) => row(id, [c("brain_full", "A")])), many.map((id) => row(id, [c("brain_full", "B")]))));
  assert.equal((l2.match(/ から/g) ?? []).length, 8, "違うは8つまで並べる");
  assert.match(l2, / …）/);
});

t("本文の見比べ: 相対の時刻の数だけの違いは true（ずれの大きさは問わない）・単位・前/経過・ほかの字・数の個数が違えば false・同じ本文と時刻の無い本文も false", () => {
  assert.equal(relTimeOnlyBodies("物件A（19日経過）・3日前に送った", "物件A（18日経過）・10日前に送った"), true);
  assert.equal(relTimeOnlyBodies("16.7時間経過", "19.9時間経過"), true);
  // 12/27 の本物で前/経過を替えても残った形（約N時間後・N時間（）
  assert.equal(relTimeOnlyBodies("<md>（月） <hm>（約12時間後）・あと9時間（予定）", "<md>（月） <hm>（約9時間後）・あと10時間（予定）"), true);
  assert.equal(relTimeOnlyBodies("約12時間後", "約12時間前"), false, "後と前");
  assert.equal(relTimeOnlyBodies("3日前", "3時間前"), false, "単位");
  assert.equal(relTimeOnlyBodies("3日前", "3日経過"), false, "前/経過");
  assert.equal(relTimeOnlyBodies("物件A（3日前）", "物件B（4日前）"), false, "ほかの字");
  assert.equal(relTimeOnlyBodies("3日前・5日前", "3日前"), false, "数の個数");
  assert.equal(relTimeOnlyBodies("3日前", "3日前"), false, "同じ本文は鍵の違いの訳にならない");
  assert.equal(relTimeOnlyBodies("予算8万円", "予算9万円"), false, "相対の時刻でない数");
});

t("録音の置き場から読む見比べ: 鍵が無い・録音が無い・本文が字でない時は false（違う に数える＝安全側）・読むのは渡した鍵だけ", () => {
  const seen: string[] = [];
  const store: Record<string, { normBody?: unknown }> = { ka: { normBody: "5日前" }, kb: { normBody: "6日前" }, kc: { normBody: 3 } };
  const read = (_dir: string, key: string) => { seen.push(key); return store[key] ?? null; };
  const rel = relTimeOnlyFromCassette("D", read);
  const call = (key: string | null): PreCall => ({ pk: `p-${key}`, key, sha: null, action: "brain_full", src: "record" });
  assert.equal(rel(call("ka"), call("kb")), true);
  assert.equal(rel(call("ka"), call("kz")), false);
  assert.equal(rel(call("ka"), call("kc")), false);
  assert.equal(rel(call(null), call("kb")), false);
  assert.deepEqual(seen, ["ka", "kb", "ka", "kz", "ka", "kc"]);
});

t("CLI の読み: 比べに要る欄だけを持つ（文の欄は持たない）・読めない行と id の無い行を数える・rep の既定は 1・error は印だけ", () => {
  const text = [
    JSON.stringify({ id: "q1", rep: 2, draft: { text: "お客様の文" }, llmCalls: [{ pk: "p", key: "k", sha: "s", action: "brain_full", src: "pin", respModel: "m" }, { sha: "no-pk" }] }),
    JSON.stringify({ id: "q2", error: "長い失敗の文", llmCalls: "壊れた" }),
    "{壊れた行",
    JSON.stringify({ rep: 1 }),
    "",
  ].join("\r\n");
  const { rows, bad } = preRowsOf(text);
  assert.equal(bad, 2);
  assert.deepEqual(rows, [
    { id: "q1", rep: 2, error: undefined, llmCalls: [{ pk: "p", key: "k", sha: "s", action: "brain_full", src: "pin" }] },
    { id: "q2", rep: 1, error: "error", llmCalls: null },
  ]);
});

// ── 毎朝の網の道の1行の隣（統括役の決め 12/30 10時台: probe の組が無い日は 0 と書かず「未（組なし）」・「同じ」と「時刻の数だけ違う」は足さずに分ける）
const HEAD = "段を上げる前の off/on（probe の組）の判断の前の材料";
const NOW = Date.parse("2026-12-30T21:00:00.000Z"); // JST 12/31 06:00（朝の回）
const res = (o: Partial<PreResult> = {}): PreResult => ({ n: 0, same: [], time: [], differ: [], unusable: [], ok: false, ...o });
/** 版は既定で同じ（#2114 の前の試験の形はそのまま・版の分かれ道は下の試験で見る）。heads=null で前の形（heads の欄なし） */
const SAME_HEADS: PreHeads = { off: "abc1234de", on: "abc1234de" };
/** env も既定で同じ＝試すスイッチだけ違う（#2115・env の分かれ道は下の試験で見る）。env=null で前の形（env の欄なし） */
const SAME_ENV: PreEnvCheck = { verdict: "same", tested: ["X_SW"], others: [], run: [], hidden: 0 };
const saved = (label: string, at: string, probe: boolean, r: PreResult, heads: PreHeads | null = SAME_HEADS, env: PreEnvCheck | null = SAME_ENV): PreSaved => ({ label, at, off: "off.jsonl", on: "on.jsonl", probe, result: r, ...(heads ? { heads } : {}), ...(env ? { env } : {}) });
const okRes = res({ n: 3, same: ["q1#1", "q2#1", "q3#1"], ok: true });

t("毎朝の1行の隣: 置き場を読めない（null）は 未（置き場を読めない）・組が無い日（空・probe でない物だけ・24時間より前だけ・先の時刻）は 未（組なし）＝0 と書かない", () => {
  assert.equal(preDecisionMorningPart(null, NOW), `${HEAD}: 未（置き場を読めない）`);
  assert.equal(preDecisionMorningPart([], NOW), `${HEAD}: 未（組なし）`);
  assert.equal(preDecisionMorningPart([saved("rec-pair", "2026-12-30T14:00:00.000Z", false, okRes)], NOW), `${HEAD}: 未（組なし）`, "record の組（答えが別々）は毎朝の数に出さない");
  assert.equal(preDecisionMorningPart([saved("old", "2026-12-29T13:30:00.000Z", true, okRes)], NOW), `${HEAD}: 未（組なし・最後の組 old 12/29 22:30）`, "24時間より前＝最後の組の名前と時刻（JST）だけ");
  assert.equal(preDecisionMorningPart([saved("future", "2026-12-31T01:00:00.000Z", true, okRes)], NOW).startsWith(`${HEAD}: 未（組なし`), true, "今より先の時刻の組は使わない");
  assert.equal(preDecisionMorningPart([saved("bad-at", "いつか", true, okRes)], NOW), `${HEAD}: 未（組なし）`, "時刻の読めない組は使わない");
  for (const s of [preDecisionMorningPart(null, NOW), preDecisionMorningPart([], NOW)]) assert.doesNotMatch(s, /同じ 0|違う 0/);
  assert.equal(preDecisionMorningPart([saved("edge", "2026-12-29T21:00:00.000Z", true, okRes)], NOW).includes("同じ 3"), true, "ちょうど24時間は入る");
  assert.equal(preDecisionMorningPart([saved("edge2", "2026-12-29T20:59:59.000Z", true, okRes)], NOW).includes("未（組なし"), true, "24時間と1秒前は入らない");
});

t("毎朝の1行の隣の数: 一番新しい probe の組・同じ と 時刻の数だけ違う は足さずに別々・先を見ていない数・違うは問題×回と名札・言い切り方は3つ", () => {
  const mixed = res({ n: 5, same: ["q1#1", "q2#1"], time: [{ key: "q3#1", at: "brain_full", full: true }, { key: "q4#1", at: "brain_full", full: false }], unusable: [{ key: "q5#1", why: "失敗" }] });
  const s1 = preDecisionMorningPart([saved("older", "2026-12-30T13:00:00.000Z", true, okRes), saved("rsn2-1230", "2026-12-30T14:10:00.000Z", true, mixed)], NOW);
  assert.equal(s1, `${HEAD}: 同じ 2・時刻の数だけ違う 2（先を見ていない 1）・違う 0・比べられない 1／5（rsn2-1230・12/30 23:10・版 abc1234de・試す X_SW）＝言い切れない`);
  assert.doesNotMatch(s1, /同じ 4/, "同じ と 時刻の数だけ違う を足さない");
  const s2 = preDecisionMorningPart([saved("newest", "2026-12-30T15:00:00.000Z", true, okRes), saved("mid", "2026-12-30T14:00:00.000Z", true, mixed)], NOW);
  assert.equal(s2, `${HEAD}: 同じ 3・時刻の数だけ違う 0・違う 0・比べられない 0／3（newest・12/31 00:00・版 abc1234de・試す X_SW）＝同じ（凍結の外）`, "一番新しい組（並べの向き）・時刻が全部見えていれば（先を見ていない 0）括弧を出さない");
  const differ = res({ n: 6, same: ["q1#1"], differ: [1, 2, 3, 4, 5].map((i) => ({ key: `q${i}#2`, at: i === 1 ? "brain_full" : "brain_fresh" })) });
  const s3 = preDecisionMorningPart([saved("d", "2026-12-30T14:00:00.000Z", true, differ)], NOW);
  assert.equal(s3, `${HEAD}: 同じ 1・時刻の数だけ違う 0・違う 5（q1#2: brain_full・q2#2: brain_fresh・q3#2: brain_fresh・q4#2: brain_fresh …）・比べられない 0／6（d・12/30 23:00・版 abc1234de・試す X_SW）＝変わった（凍結に触れる）`);
  assert.equal(preDecisionMorningPart([saved("p", "2026-12-30T14:00:00.000Z", true, mixed), saved("np", "2026-12-30T20:00:00.000Z", false, okRes)], NOW).includes("（p・"), true, "新しくても probe でない組は飛ばす");
});

t("probe の組の見分け: 窓の名札のある呼び出しに record（本当に呼んで録った）が1つでもあれば いいえ・判断の後ろと名札の無い呼び出しは見ない・呼び出しが無ければ いいえ", () => {
  const p = (src: string, extra: PreCall[] = []) => [row("q1", [c("conductor_intake", "a", "sa", "replay"), c("brain_full", "b", "sb", src), ...extra])];
  assert.equal(probeLikeOf(p("stub"), p("replay")), true);
  assert.equal(probeLikeOf(p("record"), p("replay")), false, "off の窓に record");
  assert.equal(probeLikeOf(p("replay"), p("record")), false, "on の窓に record");
  assert.equal(probeLikeOf(p("stub", [c("reply_generate", "w", "sw", "record")]), p("stub")), true, "判断の後ろ（書き手）の record は見ない");
  assert.equal(probeLikeOf([row("q1", [c(null, "e", "se", "record"), c("brain_full", "b", "sb", "stub")])], p("stub")), true, "名札の無い呼び出し（埋め込み）は窓の比べの外");
  assert.equal(probeLikeOf([], []), false);
  assert.equal(probeLikeOf([row("q1", null)], [row("q1", [c("reply_generate", "w")])]), false, "判断の呼び出しが無い＝比べた物が無い");
});

t("残す形: ファイルは名前だけ（道を持たない＝利用者の名前の入ったパスを残さない）・probe の印・結果はそのまま・置き場は取り置きの根の下の pre-decision-same", () => {
  const r = res({ n: 1, same: ["q1#1"], ok: true });
  const rows = [row("q1", [c("brain_full", "b", "sb", "stub")])];
  const s = preDecisionSavedOf({ label: "rsn2-1230", atIso: "2026-12-30T14:10:00.000Z", offFile: "C:\\Users\\someone\\x\\rsn2-probe-off.jsonl", onFile: "/c/Users/someone/x/rsn2-probe-on.jsonl", offRows: rows, onRows: rows, result: r });
  assert.deepEqual(s, { label: "rsn2-1230", at: "2026-12-30T14:10:00.000Z", off: "rsn2-probe-off.jsonl", on: "rsn2-probe-on.jsonl", probe: true, result: r });
  assert.doesNotMatch(JSON.stringify(s), /Users|someone/);
  assert.equal(preDecisionSavedOf({ label: "x", atIso: "2026-12-30T14:10:00.000Z", offFile: "a.jsonl", onFile: "b.jsonl", offRows: [row("q1", [c("brain_full", "b", "sb", "record")])], onRows: rows, result: r }).probe, false);
  assert.equal(preDecisionSaveDir("R"), join("R", "pre-decision-same"));
});

t("置き場の読み: 無い置き場は空・.json だけ・壊れた物と形の違う物は飛ばす（毎朝の1行は読めた物だけで決める）", () => {
  const base = mkdtempSync(join(tmpdir(), "w2-pre-decision-"));
  try {
    const dir = preDecisionSaveDir(base);
    assert.deepEqual(loadPreDecisionSaved(dir), [], "まだ置き場が無い");
    mkdirSync(dir, { recursive: true });
    const good = saved("good", "2026-12-30T14:10:00.000Z", true, okRes);
    writeFileSync(join(dir, "good.json"), JSON.stringify(good));
    writeFileSync(join(dir, "broken.json"), "{壊れた");
    writeFileSync(join(dir, "shape.json"), JSON.stringify({ label: "shape", at: "2026-12-30T14:10:00.000Z", probe: true, result: { n: 3, same: 3, time: [], differ: [], unusable: [] } }));
    writeFileSync(join(dir, "nocount.json"), JSON.stringify({ ...good, label: "nocount", result: { ...okRes, n: "3" } }));
    writeFileSync(join(dir, "nolabel.json"), JSON.stringify({ ...good, label: 1 }));
    writeFileSync(join(dir, "note.txt"), JSON.stringify(good));
    assert.deepEqual(loadPreDecisionSaved(dir), [good]);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

t("毎朝の回と CLI のつなぎ: check-linkage は置き場を取り置きの根から読み、読めない時は null（未（置き場を読めない））・CLI の --save は --label が要り同じ置き場へ", () => {
  const cl = readFileSync(join(root, "scripts/check-linkage.ts"), "utf8");
  assert.match(cl, /preDecision = loadPreDecisionSaved\(preDecisionSaveDir\(examCacheRoot\(\)\)\); \} catch \{ preDecision = null; \}/);
  assert.match(cl, /const preNow = Date\.now\(\);/);
  assert.match(cl, /preDecisionMorningPart\(preDecision, preNow\)\}\$\{preDecisionWeekPart\(preDecision, preNow\)\}/, "7日の訳の数（#2117）は一番新しい組の字のすぐ後ろ・同じ時刻で数える");
  const cli = readFileSync(join(root, "scripts/exam-pre-decision-same.ts"), "utf8");
  assert.match(cli, /args\.includes\("--save"\) && !\/\^\[A-Za-z0-9\._-\]\+\$\/\.test\(opt\("label"\)\)/);
  assert.match(cli, /preDecisionSaveDir\(\(await import\("\.\/lib\/llm-cassette"\)\)\.examCacheRoot\(\)\)/);
});

// ── 組を流した版（#2114・統括役 12/30 12時台「良い案です」: 版が違う組は「比べられない」として数えから外す）
t("版の見比べ: 両方読めて同じ＝same（短い sha と長い sha は頭7字以上で合えば同じ）・違う＝differ・どちらか読めない＝unknown", () => {
  assert.equal(headsVerdictOf({ off: "abc1234de", on: "abc1234de" }), "same");
  assert.equal(headsVerdictOf({ off: " abc1234de ", on: "abc1234de" }), "same", "前後の空白は見ない");
  assert.equal(headsVerdictOf({ off: "abc1234de", on: "abc1234de0123456789abcdef0123456789abcd" }), "same", "短い sha と長い sha");
  assert.equal(headsVerdictOf({ off: "abc1234de", on: "def5678ab" }), "differ");
  assert.equal(headsVerdictOf({ off: "abc1234de", on: "abc1234df" }), "differ", "最後の1字だけ違う");
  assert.equal(headsVerdictOf({ off: "abc12", on: "abc1234de" }), "differ", "頭が7字より短い物は同じと言わない（数えない側に倒す）");
  for (const h of [undefined, null, { off: null, on: "abc1234de" }, { off: "abc1234de", on: null }, { off: "", on: "abc1234de" }, { off: "  ", on: "  " }, { off: null, on: null }] as Array<PreHeads | null | undefined>) assert.equal(headsVerdictOf(h), "unknown", JSON.stringify(h));
  assert.equal(headsVerdictOf({ off: 1, on: "abc1234de" } as unknown as PreHeads), "unknown", "字でない欄は読めない");
});

t("CLI の版の1行と判断の前の1行: 版が違う＝数を出さず比べられない（凍結の外と言わない）・読めない＝数は出すが言い切らない・同じ＝今までの1行のまま・渡さない＝今までの形", () => {
  const r = res({ n: 3, same: ["q1#1", "q2#1", "q3#1"], ok: true });
  const dif: PreHeads = { off: "abc1234de", on: "def5678ab" };
  const lineDiff = preDecisionLine(r, "rsn2-1230", dif);
  assert.equal(lineDiff, "- 判断の前の材料（判断の呼び出しまでの要求の鍵）が off と on で1字も同じか（rsn2-1230）: 比べられない（版が違う off abc1234de・on def5678ab＝同じ・違うに数えない・3 組）");
  assert.doesNotMatch(lineDiff, /同じ \d|違う \d|凍結の外/);
  const lineUnk = preDecisionLine(r, "x", { off: null, on: "abc1234de" });
  assert.match(lineUnk, /同じ 3\/3/);
  assert.match(lineUnk, /＝言い切れない（流した版が読めない）$/);
  assert.doesNotMatch(lineUnk, /凍結の外/);
  assert.equal(preDecisionLine(r, "x", null).endsWith("＝言い切れない（流した版が読めない）"), true, "null も読めない");
  assert.equal(preDecisionLine(r, "x", SAME_HEADS), preDecisionLine(r, "x"), "版が同じ＝今までの1行と1字も同じ");
  assert.match(preDecisionLine(r, "x"), /＝判断の前の材料は off と on で同じ（凍結の外）$/);
  const dr = res({ n: 2, same: ["q1#1"], differ: [{ key: "q2#1", at: "brain_full" }] });
  assert.match(preDecisionLine(dr, "x", { off: "abc1234de", on: null }), /違う 1（q2#1: brain_full から）.*＝言い切れない（流した版が読めない）$/, "読めない組は違うも言い切らない（数は出す）");
  assert.equal(preDecisionHeadsLine(SAME_HEADS), "  流した版: off abc1234de・on abc1234de（同じ）");
  assert.equal(preDecisionHeadsLine(dif), "  流した版: off abc1234de・on def5678ab（違う＝比べられない・同じ・違うに数えない）");
  assert.equal(preDecisionHeadsLine({ off: null, on: "abc1234de0123" }), "  流した版: off ?・on abc1234de（読めない＝数は出すが言い切らない）", "長い sha は頭9字");
});

t("毎朝の1行の隣と版: 版が違う組は数を出さない（同じ・違うに数えない）・版の無い組（前の形）と読めない組は版 読めない＋言い切らない・版が同じは版を並べる", () => {
  const differ = res({ n: 2, same: ["q1#1"], differ: [{ key: "q2#1", at: "brain_full" }] });
  const sd = preDecisionMorningPart([saved("d2", "2026-12-30T14:00:00.000Z", true, okRes, { off: "abc1234de", on: "def5678ab" })], NOW);
  assert.equal(sd, `${HEAD}: 比べられない（版が違う off abc1234de・on def5678ab＝同じ・違うに数えない・d2・12/30 23:00）`);
  assert.doesNotMatch(sd, /同じ \d|違う \d|凍結/, "版が違う組の数（同じ 3）を出さない");
  assert.equal(preDecisionMorningPart([saved("d3", "2026-12-30T14:00:00.000Z", true, differ, { off: "abc1234de", on: "def5678ab" })], NOW).includes("変わった"), false, "版が違う組の違うも 変わった と言わない");
  const sOld = preDecisionMorningPart([saved("old-shape", "2026-12-30T14:00:00.000Z", true, okRes, null)], NOW);
  assert.equal(sOld, `${HEAD}: 同じ 3・時刻の数だけ違う 0・違う 0・比べられない 0／3（old-shape・12/30 23:00・版 読めない・試す X_SW）＝言い切れない（版が読めない）`, "前の形（heads の欄なし）は 凍結の外 と言わない");
  const sNull = preDecisionMorningPart([saved("half", "2026-12-30T14:00:00.000Z", true, differ, { off: "abc1234de", on: null })], NOW);
  assert.equal(sNull.endsWith("＝言い切れない（版が読めない）"), true, "片方読めない組の違うも言い切らない");
  assert.match(sNull, /違う 1（q2#1: brain_full）/, "数は出す");
  assert.equal(preDecisionMorningPart([saved("newer-diff", "2026-12-30T15:00:00.000Z", true, okRes, { off: "abc1234de", on: "def5678ab" }), saved("older-same", "2026-12-30T14:00:00.000Z", true, okRes)], NOW).includes("比べられない（版が違う"), true, "一番新しい組の版が違えばそれを出す（古い同じ版の組に逃げない）");
});

t("残す形と置き場の読みの版: 渡した版は heads に残る（読めない側は null）・置き場の heads の壊れた形は読めない扱い（欄の字だけ残す）・heads の無い物は前の形のまま", () => {
  const r = res({ n: 1, same: ["q1#1"], ok: true });
  const rows = [row("q1", [c("brain_full", "b", "sb", "stub")])];
  assert.deepEqual(preDecisionSavedOf({ label: "h", atIso: "2026-12-30T14:10:00.000Z", offFile: "a.jsonl", onFile: "b.jsonl", offRows: rows, onRows: rows, result: r, heads: { off: "abc1234de", on: null } }).heads, { off: "abc1234de", on: null });
  assert.equal("heads" in preDecisionSavedOf({ label: "h", atIso: "2026-12-30T14:10:00.000Z", offFile: "a.jsonl", onFile: "b.jsonl", offRows: rows, onRows: rows, result: r }), false, "渡さない時は欄を作らない");
  const base = mkdtempSync(join(tmpdir(), "w2-pre-decision-h-"));
  try {
    const dir = preDecisionSaveDir(base);
    mkdirSync(dir, { recursive: true });
    const withH = saved("with-h", "2026-12-30T14:10:00.000Z", true, okRes);
    const noH = saved("no-h", "2026-12-30T14:10:00.000Z", true, okRes, null);
    writeFileSync(join(dir, "a-with-h.json"), JSON.stringify(withH));
    writeFileSync(join(dir, "b-no-h.json"), JSON.stringify(noH));
    writeFileSync(join(dir, "c-bad-h.json"), JSON.stringify({ ...noH, label: "bad-h", heads: "abc1234de" }));
    writeFileSync(join(dir, "d-mixed-h.json"), JSON.stringify({ ...noH, label: "mixed-h", heads: { off: 1, on: "abc1234de", extra: "x" } }));
    writeFileSync(join(dir, "e-null-h.json"), JSON.stringify({ ...noH, label: "null-h", heads: null }));
    const got = new Map(loadPreDecisionSaved(dir).map((s) => [s.label, s] as const));
    assert.deepEqual(got.get("with-h"), withH);
    assert.deepEqual(got.get("no-h"), noH);
    assert.equal("heads" in (got.get("no-h") ?? {}), false);
    assert.deepEqual(got.get("bad-h")?.heads, { off: null, on: null }, "字の heads は読めない");
    assert.deepEqual(got.get("mixed-h")?.heads, { off: null, on: "abc1234de" }, "字でない側は null・知らない欄は持たない");
    assert.deepEqual(got.get("null-h")?.heads, { off: null, on: null });
    for (const l of ["bad-h", "mixed-h", "null-h"]) assert.equal(headsVerdictOf(got.get(l)?.heads), "unknown", l);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

t("CLI の版の読み: 答えの jsonl の隣の <label>.meta.json の head（字で空でない物だけ）・CLI は版を1行・判断の前の1行・--json・--save に渡し、終わりの値 0 は版が同じ時だけ", () => {
  assert.equal(metaFileOf("C:/x/results/rsn2-probe-off-1230.jsonl"), "C:/x/results/rsn2-probe-off-1230.meta.json");
  assert.equal(metaFileOf("C:\\x\\results\\a.JSONL"), "C:\\x\\results\\a.meta.json");
  assert.equal(metaFileOf("a.jsonl.bak"), "a.jsonl.bak.meta.json", "末尾が .jsonl でない物は名前の後ろに足す");
  assert.equal(headOfMetaText(JSON.stringify({ head: "abc1234de", startedAt: "x" })), "abc1234de");
  assert.equal(headOfMetaText(JSON.stringify({ head: " abc1234de " })), "abc1234de");
  for (const bad of [JSON.stringify({ head: "" }), JSON.stringify({ head: "  " }), JSON.stringify({ head: 1 }), JSON.stringify({}), "null", "{壊れ", "", null, undefined]) assert.equal(headOfMetaText(bad), null, String(bad));
  const cli = readFileSync(join(root, "scripts/exam-pre-decision-same.ts"), "utf8");
  assert.match(cli, /const metaTexts = files\.map\(\(f\) => readText\(metaFileOf\(f\)\)\);/);
  assert.match(cli, /const heads: PreHeads = \{ off: headOfMetaText\(metaTexts\[0\]\), on: headOfMetaText\(metaTexts\[1\]\) \};/);
  assert.match(cli, /preDecisionLine\(r, opt\("label"\), heads, env\)/);
  assert.match(cli, /console\.log\(preDecisionHeadsLine\(heads\)\)/);
  assert.match(cli, /result: r, heads, env \}\)/, "--save に版と env を渡す");
  assert.match(cli, /heads, headsVerdict: headsVerdictOf\(heads\), env \}/, "--json に版と env");
  assert.match(cli, /process\.exit\(r\.ok && headsVerdictOf\(heads\) === "same" && env\.verdict === "same" \? 0 : 1\)/);
});

// ── 組の env（#2115・統括役 12/30 12時台「違う名前の集まりが --switch の名前とちょうど同じ組だけを数える形で良いです。値を残さず、KEY・SECRET・TOKEN の形の名前は名前も残さない」）
/** brain-exam の meta.json と同じ形（envFp.pairs は名前→値の表・switches はスイッチの形の名前→値・回の設定の欄） */
const metaOf = (pairs: Record<string, string>, o: Record<string, unknown> = {}, switches: Record<string, string> = { BRAIN_A: "on", TURN_B: "off" }) => ({
  layer1Same: true, providerProfiles: { brain: "openai-brain-v1", writer: null, unknown: [] }, envFp: { hash: "h-ignored", text: "t-ignored", pairs },
  conv: "YUMA2,YUMA3", concurrency: 2, layer: "prod", ledger: true, draft: false, stage: "brain", cassette: "probe", exhaustedRule: true, model: "deepseek-all",
  startedAt: "2026-12-30T13:00:00.000Z", head: "abc1234de", floorGaps: null, inject: null, basis: null, switches, ...o,
});
const sideOf = (pairs: Record<string, string>, o: Record<string, unknown> = {}, switches?: Record<string, string>, snap: string | null = "2026-12-29"): PreEnvSide => preEnvSideOf(metaOf(pairs, o, switches), snap);
const SW = "ROUTE_SUBSTATE_NET_V2";

t("env の写し: envFp.pairs は名前→値の表（meta.json の形）も [名前, 値] の並びも読む・形の違う並び・pairs の無い指紋・指紋が無い・meta が表でない物は読めない（null）", () => {
  const s = preEnvSideOf(metaOf({ [SW]: "on", OTHER_X: "1" }), "2026-12-29");
  assert.deepEqual(s.pairs, { [SW]: "on", OTHER_X: "1" });
  assert.deepEqual(s.switches, { BRAIN_A: "on", TURN_B: "off" });
  assert.equal(s.run?.cassette, "probe");
  assert.equal(s.run?.providerProfiles, JSON.stringify({ brain: "openai-brain-v1", writer: null, unknown: [] }), "表の欄は JSON の字で比べる");
  assert.equal(s.run?.[PRE_SNAP_FIELD], "2026-12-29", "DB の写しの日は呼ぶ側が渡す");
  assert.equal(preEnvSideOf(metaOf({}), null).run?.[PRE_SNAP_FIELD], "", "写しの日が無い＝空の字（両方無ければ同じ）");
  assert.deepEqual(Object.keys(s.run ?? {}).sort(), [...PRE_RUN_FIELDS].sort(), "回の設定の欄は決めた物だけ");
  for (const f of ["startedAt", "head", "floorGaps", "envFp", "switches"]) assert.equal(PRE_RUN_FIELDS.includes(f), false, `${f} は回の設定に入れない（時刻・版は別・数え・env は別に比べる）`);
  assert.deepEqual(PRE_RUN_FIELDS, [...PRE_META_RUN_FIELDS, PRE_SNAP_FIELD]);
  assert.deepEqual(preEnvSideOf({ envFp: { pairs: [[SW, "on"], ["N", 2]] } }).pairs, { [SW]: "on", N: "2" }, "[名前, 値] の並び");
  assert.equal(preEnvSideOf({ envFp: { pairs: [[SW, "on"], ["", "x"]] } }).pairs, null, "名前が空の並びは読めない");
  assert.equal(preEnvSideOf({ envFp: { pairs: [[SW, "on"], "x"] } }).pairs, null, "形の違う並びは読めない");
  assert.equal(preEnvSideOf({ envFp: { hash: "h", text: "t" } }).pairs, null, "pairs の無い指紋は読めない");
  assert.equal(preEnvSideOf({ head: "x" }).pairs, null, "指紋が無い");
  assert.equal(preEnvSideOf({ envFp: [1] }).pairs, null, "指紋が並び");
  for (const bad of [null, undefined, "x", 1, [metaOf({})]]) assert.deepEqual(preEnvSideOf(bad), { pairs: null, switches: null, run: null }, JSON.stringify(bad));
  assert.equal(preEnvSideOf({ envFp: { pairs: {} } }).switches, null, "switches の無い meta は switches だけ null（pairs と回の設定は読む）");
});

t("組の env の見比べ: 値の違う名前の集まりが --switch とちょうど同じ組だけ same・ほかの名前か回の設定も違う＝differ・試すスイッチが違わない＝switch_same・読めない／--switch なしで違いあり＝unknown", () => {
  const off = sideOf({ OTHER_X: "1" }), on = sideOf({ OTHER_X: "1", [SW]: "on" });
  assert.deepEqual(envCheckOf(off, on, [SW]), { verdict: "same", tested: [SW], others: [], run: [], hidden: 0 }, "off は .env.local のまま（pairs に無い）・on だけ値あり＝試すスイッチだけ違う");
  assert.equal(envCheckOf(sideOf({ [SW]: "off" }), sideOf({ [SW]: "on" }), [SW]).verdict, "same", "両方に値");
  assert.equal(envCheckOf(sideOf({ [SW]: "off" }), sideOf({ [SW]: "on" }), [` ${SW} `, SW]).verdict, "same", "名前の前後の空白と重なりは見ない");
  const d1 = envCheckOf(sideOf({ [SW]: "off", ZED: "1", ALPHA: "1" }), sideOf({ [SW]: "on", ZED: "2" }), [SW]);
  assert.deepEqual(d1, { verdict: "differ", tested: [SW], others: ["ALPHA", "ZED"], run: [], hidden: 0 }, "ほかの名前（片方だけの物も）は並べて出す");
  const d2 = envCheckOf(sideOf({ [SW]: "off" }, { cassette: "record" }), sideOf({ [SW]: "on" }), [SW]);
  assert.deepEqual(d2, { verdict: "differ", tested: [SW], others: [], run: ["cassette"], hidden: 0 }, "回の設定（録音の形）が違う");
  assert.deepEqual(envCheckOf(sideOf({ [SW]: "off" }, {}, undefined, "2026-12-28"), sideOf({ [SW]: "on" }), [SW]).run, [PRE_SNAP_FIELD], "DB の写しの日が違う");
  assert.deepEqual(envCheckOf(sideOf({ [SW]: "off" }, {}, undefined, null), sideOf({ [SW]: "on" }), [SW]).run, [PRE_SNAP_FIELD], "片方だけ写しの日がある");
  assert.deepEqual(envCheckOf(sideOf({ [SW]: "off" }, {}, { BRAIN_A: "on" }), sideOf({ [SW]: "on" }, {}, { BRAIN_A: "off" }), [SW]).others, ["BRAIN_A"], "switches（.env.local から来る値も入る）の違いも数える");
  assert.deepEqual(envCheckOf(sideOf({ [SW]: "off", EMPTY_X: "" }), sideOf({ [SW]: "on" }), [SW]).others, ["EMPTY_X"], "空の値に変えた名前も .env.local のままの側と違う");
  const hid = envCheckOf(sideOf({ [SW]: "off", BRAIN_INPUT_KEY_STRICT: "on" }), sideOf({ [SW]: "on", BRAIN_INPUT_KEY_STRICT: "off", API_TOKEN_X: "v" }), [SW]);
  assert.deepEqual(hid, { verdict: "differ", tested: [SW], others: [], run: [], hidden: 2 }, "鍵の形の名前は名前を出さず数だけ");
  assert.equal(envCheckOf(sideOf({ [SW]: "on" }), sideOf({ [SW]: "on" }), [SW]).verdict, "switch_same", "試すスイッチが両方 on");
  assert.equal(envCheckOf(sideOf({}), sideOf({}), [SW]).verdict, "switch_same", "どちらも .env.local のまま");
  assert.equal(envCheckOf(sideOf({}), sideOf({}), []).verdict, "switch_same", "--switch なしで違いが1つも無い＝off と on が同じ組");
  assert.equal(envCheckOf(sideOf({ A_SW: "off", B_SW: "off" }), sideOf({ A_SW: "on", B_SW: "off" }), ["A_SW", "B_SW"]).verdict, "switch_same", "2つ試すなら2つとも違う時だけ（ちょうど同じ集まり）");
  assert.equal(envCheckOf(sideOf({ A_SW: "off", B_SW: "off" }), sideOf({ A_SW: "on", B_SW: "on" }), ["B_SW", "A_SW"]).verdict, "same");
  const noSw = envCheckOf(sideOf({ [SW]: "off" }), sideOf({ [SW]: "on" }), []);
  assert.deepEqual(noSw, { verdict: "unknown", tested: [], others: [SW], run: [], hidden: 0 }, "--switch なしで違いあり＝言い切らない");
  assert.equal(envCheckOf(sideOf({ [SW]: "off" }, { cassette: "record" }), sideOf({ [SW]: "on" }), []).verdict, "differ", "回の設定の違いは --switch が無くても differ");
  const readable = sideOf({ [SW]: "on" });
  for (const [a, b] of [[null, readable], [readable, undefined], [{ ...readable, pairs: null }, readable], [readable, { ...readable, run: null }]] as Array<[PreEnvSide | null | undefined, PreEnvSide | null | undefined]>) assert.equal(envCheckOf(a, b, [SW]).verdict, "unknown");
  assert.equal(envCheckOf({ ...sideOf({ [SW]: "off" }), switches: null }, sideOf({ [SW]: "on" }, {}, { BRAIN_A: "x" }), [SW]).verdict, "same", "片方の switches が無い時は switches を比べない（pairs と回の設定で決める）");
  assert.deepEqual(envCheckOf(sideOf({}), sideOf({ SECRET_SW: "on" }), ["SECRET_SW"]), { verdict: "same", tested: [], others: [], run: [], hidden: 0 }, "鍵の形の試すスイッチも名前を残さない");
  const vals = JSON.stringify([d1, d2, hid, noSw]);
  assert.doesNotMatch(vals, /"on"|"off"|"record"|"probe"|2026-12-2/, "値を持たない（名前と欄の名前だけ）");
});

t("env の1行と判断の前の1行: ほかも違う・試すスイッチが同じ＝数を出さず比べられない・読めない＝数は出すが言い切らない・same と渡さない＝今までの1行と1字も同じ・版が違うが先", () => {
  const r = res({ n: 3, same: ["q1#1", "q2#1", "q3#1"], ok: true });
  const dEnv: PreEnvCheck = { verdict: "differ", tested: [SW], others: ["ALPHA", "ZED"], run: ["cassette"], hidden: 1 };
  const lineD = preDecisionLine(r, "rsn2-1230", SAME_HEADS, dEnv);
  assert.equal(lineD, "- 判断の前の材料（判断の呼び出しまでの要求の鍵）が off と on で1字も同じか（rsn2-1230）: 比べられない（env が違う 名前 ALPHA・ZED・鍵の形の名前 1・回の設定 cassette＝同じ・違うに数えない・3 組）");
  assert.doesNotMatch(lineD, /同じ \d|違う \d|凍結の外/);
  const lineS = preDecisionLine(r, "x", SAME_HEADS, { verdict: "switch_same", tested: [SW], others: [], run: [], hidden: 0 });
  assert.equal(lineS, `- 判断の前の材料（判断の呼び出しまでの要求の鍵）が off と on で1字も同じか（x）: 比べられない（試すスイッチ ${SW} が off と on で同じ・3 組）`);
  const lineU = preDecisionLine(r, "x", SAME_HEADS, { verdict: "unknown", tested: [], others: [SW], run: [], hidden: 0 });
  assert.match(lineU, /同じ 3\/3/);
  assert.match(lineU, /＝言い切れない（組の env が読めない）$/);
  assert.equal(preDecisionLine(r, "x", SAME_HEADS, null).endsWith("＝言い切れない（組の env が読めない）"), true, "null も読めない");
  assert.equal(preDecisionLine(r, "x", SAME_HEADS, SAME_ENV), preDecisionLine(r, "x"), "env が same＝今までの1行と1字も同じ");
  assert.equal(preDecisionLine(r, "x", SAME_HEADS, SAME_ENV), preDecisionLine(r, "x", SAME_HEADS), "env を渡さない＝今までの形");
  assert.match(preDecisionLine(r, "x", { off: "abc1234de", on: "def5678ab" }, dEnv), /比べられない（版が違う/, "版が違うが先");
  assert.match(preDecisionLine(r, "x", { off: null, on: "abc1234de" }, { ...SAME_ENV, verdict: "unknown" }), /＝言い切れない（流した版が読めない）$/, "どちらも読めない時は版を先に言う");
  assert.match(preDecisionLine(r, "x", { off: null, on: "abc1234de" }, dEnv), /比べられない（env が違う/, "版が読めなくても env が違えば比べられない");
  assert.equal(preDecisionEnvLine(SAME_ENV), "  組の env: 試すスイッチ X_SW（ほかの名前と回の設定は同じ）");
  assert.equal(preDecisionEnvLine(dEnv), `  組の env: 試すスイッチ ${SW}（ほかも違う＝比べられない・同じ・違うに数えない: 名前 ALPHA・ZED・鍵の形の名前 1・回の設定 cassette）`);
  assert.equal(preDecisionEnvLine({ verdict: "switch_same", tested: [SW], others: [], run: [], hidden: 0 }), `  組の env: 試すスイッチ ${SW}（試すスイッチが off と on で同じ＝比べられない）`);
  assert.equal(preDecisionEnvLine({ verdict: "unknown", tested: [], others: [SW], run: [], hidden: 0 }), `  組の env: 試すスイッチ （--switch なし）（読めない＝数は出すが言い切らない・名前 ${SW}）`);
  assert.equal(preDecisionEnvLine({ verdict: "unknown", tested: [SW], others: [], run: [], hidden: 0 }), `  組の env: 試すスイッチ ${SW}（読めない＝数は出すが言い切らない）`);
  const many: PreEnvCheck = { verdict: "differ", tested: [SW], others: ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"], run: [], hidden: 0 };
  assert.match(preDecisionEnvLine(many), /名前 A1・A2・A3・A4・A5・A6 ほか 2）$/, "名前は6つまで");
});

t("毎朝の1行の隣と env: ほかも違う・試すスイッチが同じ組は数を出さない・env の無い組（前の形）は env 読めない＋言い切らない・版が違うが先・同じは試すスイッチの名前を並べる", () => {
  const dEnv: PreEnvCheck = { verdict: "differ", tested: [SW], others: ["ALPHA"], run: [], hidden: 0 };
  const sd = preDecisionMorningPart([saved("e1", "2026-12-30T14:00:00.000Z", true, okRes, SAME_HEADS, dEnv)], NOW);
  assert.equal(sd, `${HEAD}: 比べられない（env が違う 名前 ALPHA＝同じ・違うに数えない・e1・12/30 23:00）`);
  assert.doesNotMatch(sd, /同じ \d|違う \d|凍結/);
  const ss = preDecisionMorningPart([saved("e2", "2026-12-30T14:00:00.000Z", true, okRes, SAME_HEADS, { verdict: "switch_same", tested: [SW], others: [], run: [], hidden: 0 })], NOW);
  assert.equal(ss, `${HEAD}: 比べられない（試すスイッチ ${SW} が off と on で同じ・e2・12/30 23:00）`);
  const sOld = preDecisionMorningPart([saved("old-env", "2026-12-30T14:00:00.000Z", true, okRes, SAME_HEADS, null)], NOW);
  assert.equal(sOld, `${HEAD}: 同じ 3・時刻の数だけ違う 0・違う 0・比べられない 0／3（old-env・12/30 23:00・版 abc1234de・env 読めない）＝言い切れない（env が読めない）`, "#2115 の前の形は 凍結の外 と言わない");
  const differ = res({ n: 2, same: ["q1#1"], differ: [{ key: "q2#1", at: "brain_full" }] });
  const sU = preDecisionMorningPart([saved("u", "2026-12-30T14:00:00.000Z", true, differ, SAME_HEADS, { ...SAME_ENV, verdict: "unknown" })], NOW);
  assert.match(sU, /違う 1（q2#1: brain_full）.*＝言い切れない（env が読めない）$/, "env の読めない組の違うも言い切らない（数は出す）");
  assert.match(preDecisionMorningPart([saved("hv", "2026-12-30T14:00:00.000Z", true, okRes, { off: "abc1234de", on: "def5678ab" }, dEnv)], NOW), /比べられない（版が違う/, "版が違うが先");
  assert.match(preDecisionMorningPart([saved("hu", "2026-12-30T14:00:00.000Z", true, okRes, null, null)], NOW), /・版 読めない・env 読めない）＝言い切れない（版が読めない）$/, "どちらも読めない時は版を先に言う");
  assert.match(preDecisionMorningPart([saved("newer-env", "2026-12-30T15:00:00.000Z", true, okRes, SAME_HEADS, dEnv), saved("older-ok", "2026-12-30T14:00:00.000Z", true, okRes)], NOW), /比べられない（env が違う/, "一番新しい組の env が違えばそれを出す（古い組に逃げない）");
});

t("残す形と置き場の読みの env: 渡した env は名前だけ残る（値なし）・置き場の壊れた env は洗う（判定の外は unknown・鍵の形の名前と字でない物は落とす・欄の外の名前は落とす・数でない hidden は 0）・env の無い物は前の形のまま", () => {
  const r = res({ n: 1, same: ["q1#1"], ok: true });
  const rows = [row("q1", [c("brain_full", "b", "sb", "stub")])];
  const o = { label: "e", atIso: "2026-12-30T14:10:00.000Z", offFile: "a.jsonl", onFile: "b.jsonl", offRows: rows, onRows: rows, result: r };
  const env = envCheckOf(sideOf({ [SW]: "off", ALPHA: "v-1" }), sideOf({ [SW]: "on", ALPHA: "v-2" }), [SW]);
  const s = preDecisionSavedOf({ ...o, env });
  assert.deepEqual(s.env, { verdict: "differ", tested: [SW], others: ["ALPHA"], run: [], hidden: 0 });
  assert.doesNotMatch(JSON.stringify(s), /v-1|v-2/, "値を残さない");
  assert.equal("env" in preDecisionSavedOf(o), false, "渡さない時は欄を作らない");
  assert.deepEqual(preDecisionSavedOf({ ...o, env: { verdict: "same", tested: [SW, "MY_API_KEY"], others: ["X_SECRET"], run: ["cassette", "nope"], hidden: 1 } }).env, { verdict: "same", tested: [SW], others: [], run: ["cassette"], hidden: 1 }, "書く前も洗う");
  const base = mkdtempSync(join(tmpdir(), "w2-pre-decision-e-"));
  try {
    const dir = preDecisionSaveDir(base);
    mkdirSync(dir, { recursive: true });
    const withE = saved("with-e", "2026-12-30T14:10:00.000Z", true, okRes);
    const noE = saved("no-e", "2026-12-30T14:10:00.000Z", true, okRes, SAME_HEADS, null);
    writeFileSync(join(dir, "a.json"), JSON.stringify(withE));
    writeFileSync(join(dir, "b.json"), JSON.stringify(noE));
    writeFileSync(join(dir, "c.json"), JSON.stringify({ ...noE, label: "bad-e", env: { verdict: "maybe", tested: [SW, 1, "", "DB_PASSWORD"], others: "ALPHA", run: ["cassette", "head"], hidden: -2, values: { [SW]: "on" } } }));
    writeFileSync(join(dir, "d.json"), JSON.stringify({ ...noE, label: "str-e", env: "same" }));
    writeFileSync(join(dir, "e.json"), JSON.stringify({ ...noE, label: "frac-e", env: { verdict: "differ", tested: [], others: [], run: [], hidden: 1.5 } }));
    const got = new Map(loadPreDecisionSaved(dir).map((x) => [x.label, x] as const));
    assert.deepEqual(got.get("with-e"), withE);
    assert.deepEqual(got.get("no-e"), noE);
    assert.equal("env" in (got.get("no-e") ?? {}), false);
    assert.deepEqual(got.get("bad-e")?.env, { verdict: "unknown", tested: [SW], others: [], run: ["cassette"], hidden: 0 }, "洗った形・知らない欄（values）は持たない");
    assert.deepEqual(got.get("str-e")?.env, { verdict: "unknown", tested: [], others: [], run: [], hidden: 0 }, "字の env は読めない");
    assert.equal(got.get("frac-e")?.env?.hidden, 0, "整数でない hidden は 0");
    assert.equal(preDecisionMorningPart([got.get("bad-e")!], NOW).endsWith("＝言い切れない（env が読めない）"), true, "洗って unknown になった組は言い切らない");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

t("CLI の env の読み: jsonl の隣の matmiss（DB の写しの日）・meta の本文から env の写し（読めない meta は null）・--switch は env の名前の形だけ・CLI は env の1行を出す", () => {
  assert.equal(matmissFileOf("C:/x/results/rsn2-probe-off-1230.jsonl"), "C:/x/results/rsn2-probe-off-1230.matmiss.json");
  assert.equal(matmissFileOf("C:\\x\\a.JSONL"), "C:\\x\\a.matmiss.json");
  assert.equal(matmissFileOf("a.jsonl.bak"), "a.jsonl.bak.matmiss.json");
  assert.equal(snapDayOfMatmissText(JSON.stringify({ at: "x", day: " 2026-12-29 ", byProblem: {} })), "2026-12-29");
  for (const bad of [JSON.stringify({ day: "" }), JSON.stringify({ day: 20261229 }), JSON.stringify({}), "{壊れ", "", null, undefined]) assert.equal(snapDayOfMatmissText(bad), null, String(bad));
  const side = envSideOfTexts(JSON.stringify(metaOf({ [SW]: "on" })), JSON.stringify({ day: "2026-12-29" }));
  assert.deepEqual(side?.pairs, { [SW]: "on" });
  assert.equal(side?.run?.[PRE_SNAP_FIELD], "2026-12-29");
  assert.equal(envSideOfTexts(JSON.stringify(metaOf({ [SW]: "on" })), null)?.run?.[PRE_SNAP_FIELD], "", "matmiss が無い");
  for (const bad of [null, undefined, "{壊れ", "null", "[1]", "3"]) assert.equal(envSideOfTexts(bad, null), null, String(bad));
  assert.deepEqual(switchNamesOf(`${SW}, TIME_MAP_LINE ,,${SW}`), [SW, "TIME_MAP_LINE"]);
  assert.deepEqual(switchNamesOf(""), []);
  assert.deepEqual(switchNamesOf("A=on,1BAD,ok_name,x y"), ["ok_name"], "名前の形でない物は落とす");
  const cli = readFileSync(join(root, "scripts/exam-pre-decision-same.ts"), "utf8");
  assert.match(cli, /const env = envCheckOf\(envSideOfTexts\(metaTexts\[0\], readText\(matmissFileOf\(files\[0\]\)\)\), envSideOfTexts\(metaTexts\[1\], readText\(matmissFileOf\(files\[1\]\)\)\), switchNamesOf\(opt\("switch"\)\)\);/);
  assert.match(cli, /console\.log\(preDecisionEnvLine\(env\)\)/);
});

// ── 7日の訳の数（#2117・統括役 12/30 12時台「良い案です」）: 組ごとの訳は毎朝の1行の隣と同じ分かれ道の順・7日の窓・朝の1行の隣の字
const envOf = (o: Partial<PreEnvCheck>): PreEnvCheck => ({ ...SAME_ENV, ...o });
const DIFF_HEADS: PreHeads = { off: "abc1234de", on: "fff0000aa" };
/** 訳ごとの見本（heads・env）と、その組1つの毎朝の1行の隣に出る字（同じ分かれ道を通っている印） */
const KIND_CASES: Array<{ kind: PreKind; heads: PreHeads | null; env: PreEnvCheck | null; morning: RegExp }> = [
  { kind: "版が違う", heads: DIFF_HEADS, env: envOf({ verdict: "differ", run: ["cassette"] }), morning: /比べられない（版が違う/ },
  { kind: "回の設定が違う", heads: SAME_HEADS, env: envOf({ verdict: "differ", run: ["cassette"], others: ["ALPHA"] }), morning: /比べられない（env が違う 名前 ALPHA・回の設定 cassette/ },
  { kind: "env の名前が違う", heads: SAME_HEADS, env: envOf({ verdict: "differ", others: ["ALPHA"] }), morning: /比べられない（env が違う 名前 ALPHA＝/ },
  { kind: "env の名前が違う", heads: SAME_HEADS, env: envOf({ verdict: "differ", hidden: 1 }), morning: /比べられない（env が違う 鍵の形の名前 1/ },
  { kind: "試すスイッチが同じ", heads: null, env: envOf({ verdict: "switch_same" }), morning: /比べられない（試すスイッチ X_SW が off と on で同じ/ },
  { kind: "版が読めない", heads: null, env: SAME_ENV, morning: /＝言い切れない（版が読めない）/ },
  { kind: "版が読めない", heads: { off: null, on: "abc1234de" }, env: null, morning: /＝言い切れない（版が読めない）/ },
  { kind: "env が読めない", heads: SAME_HEADS, env: null, morning: /＝言い切れない（env が読めない）/ },
  { kind: "env が読めない", heads: SAME_HEADS, env: envOf({ verdict: "unknown" }), morning: /＝言い切れない（env が読めない）/ },
  { kind: "比べられた", heads: SAME_HEADS, env: SAME_ENV, morning: /＝同じ（凍結の外）/ },
];
t("7日の訳（#2117）: 組ごとの訳は毎朝の1行の隣と同じ分かれ道の順（版が違う → env が違う（回の設定が先） → 試すスイッチが同じ → 版が読めない → env が読めない → 比べられた）", () => {
  for (const k of KIND_CASES) {
    const s = saved(`k-${k.kind}`, "2026-12-30T20:00:00.000Z", true, okRes, k.heads, k.env);
    assert.equal(preKindOf(s), k.kind, `${k.kind}（${JSON.stringify({ h: k.heads, e: k.env?.verdict })}）`);
    assert.match(preDecisionMorningPart([s], NOW), k.morning, `${k.kind} の組は毎朝の1行の隣でも同じ訳`);
  }
  assert.deepEqual([...new Set(KIND_CASES.map((k) => k.kind))].sort(), [...PRE_KINDS].sort(), "見本は訳の全部");
});
t("7日の窓: probe の組だけ・ちょうど7日は入る・7日と1秒前は入らない・今より先と時刻の読めない組は数えない", () => {
  const at7 = new Date(NOW - PRE_WEEK_DAYS * 86_400_000).toISOString(), at7s = new Date(NOW - PRE_WEEK_DAYS * 86_400_000 - 1000).toISOString();
  const xs = [saved("edge7", at7, true, okRes), saved("old", at7s, true, okRes), saved("rec", "2026-12-30T20:00:00.000Z", false, okRes), saved("future", "2026-12-31T01:00:00.000Z", true, okRes), saved("bad", "いつか", true, okRes), saved("now", "2026-12-30T21:00:00.000Z", true, okRes, DIFF_HEADS)];
  const c = preKindCountsOf(xs, NOW);
  assert.deepEqual([c.n, c.by["比べられた"], c.by["版が違う"]], [2, 1, 1]);
  assert.equal(PRE_KINDS.reduce((s, k) => s + c.by[k], 0), c.n, "訳の和＝組の数（1組1つ）");
});
t("朝の1行の隣の字: 比べられたはいつも出す・ほかは多い順に3つまで（同じ数は訳の順）・残りはほか・比べられた 0 で2組以上は ⚠・1組だけは ⚠ にしない", () => {
  const mk = (kind: PreKind, i: number) => { const k = KIND_CASES.find((x) => x.kind === kind)!; return saved(`${kind}-${i}`, `2026-12-2${4 + (i % 5)}T20:00:00.000Z`, true, okRes, k.heads, k.env); };
  const six = [mk("版が違う", 0), mk("版が違う", 1), mk("env が読めない", 2), mk("回の設定が違う", 3), mk("試すスイッチが同じ", 4), mk("版が読めない", 0)];
  assert.equal(PRE_WEEK_TOP, 3);
  assert.equal(preDecisionWeekPart(six, NOW), "／⚠ 7日の probe の組 6: 比べられた 0・版が違う 2・回の設定が違う 1・試すスイッチが同じ 1・ほか 2（比べられないまま）", "同じ 1 の訳は PRE_KINDS の順・残り2つ（版が読めない・env が読めない）はほか");
  assert.equal(preDecisionWeekPart([mk("版が違う", 0)], NOW), "／7日の probe の組 1: 比べられた 0・版が違う 1", "1組だけは ⚠ にしない");
  assert.equal(preDecisionWeekPart([mk("比べられた", 0), mk("版が違う", 1), mk("版が違う", 2)], NOW), "／7日の probe の組 3: 比べられた 1・版が違う 2", "比べられた組がある7日は ⚠ にしない");
  assert.equal(preDecisionWeekPart([mk("比べられた", 0), mk("比べられた", 1)], NOW), "／7日の probe の組 2: 比べられた 2", "全部比べられた7日はほかの訳を出さない");
  const withName = saved("sw", "2026-12-30T20:00:00.000Z", true, okRes, SAME_HEADS, envOf({ verdict: "differ", tested: ["ROUTE_SUBSTATE_NET_V2"], others: ["ALPHA_FLAG"], run: ["cassette"] }));
  assert.doesNotMatch(preDecisionWeekPart([withName, withName], NOW), /ROUTE_SUBSTATE_NET_V2|ALPHA_FLAG|cassette/, "名前と欄の名は出さない（数と訳だけ）");
});
t("組の無い7日は 未（組なし）（0 と書かない）・置き場を読めない＝読めない・record の組だけの7日も 未", () => {
  assert.equal(preDecisionWeekPart([], NOW), "／7日の probe の組: 未（組なし）");
  assert.equal(preDecisionWeekPart([saved("rec", "2026-12-30T20:00:00.000Z", false, okRes)], NOW), "／7日の probe の組: 未（組なし）");
  assert.equal(preDecisionWeekPart(null, NOW), "／7日の probe の組: 読めない");
  for (const s of [preDecisionWeekPart([], NOW), preDecisionWeekPart(null, NOW)]) assert.doesNotMatch(s, / 0[：:・]| 0$/);
});
t("本番の形（#2114・#2115 の後の probe の3晩）: 版が違う2晩と env の名前が違う1晩＝比べられないままの型が朝の1行の隣に ⚠ で出る", () => {
  const nights = [saved("rsn2-1228", "2026-12-28T14:10:00.000Z", true, okRes, DIFF_HEADS), saved("rsn2-1229", "2026-12-29T14:10:00.000Z", true, okRes, DIFF_HEADS), saved("rsn2-1230", "2026-12-30T14:10:00.000Z", true, okRes, SAME_HEADS, envOf({ verdict: "differ", others: ["EXAM_INPUT_DIFF"] }))];
  const line = `${preDecisionMorningPart(nights, NOW)}${preDecisionWeekPart(nights, NOW)}`;
  assert.match(line, /^段を上げる前の off\/on（probe の組）の判断の前の材料: 比べられない（env が違う 名前 EXAM_INPUT_DIFF＝同じ・違うに数えない・rsn2-1230・12\/30 23:10）／⚠ 7日の probe の組 3: 比べられた 0・版が違う 2・env の名前が違う 1（比べられないまま）$/);
});

console.log(`${n} tests ok`);
