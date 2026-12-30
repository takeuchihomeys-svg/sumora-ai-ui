// 判断の前の材料が off と on で1字も同じかの数え（scripts/lib/exam-pre-decision-same.ts・CLI scripts/exam-pre-decision-same.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-pre-decision-same.test.ts（LLM も DB も使わない）
// 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「ブレインの呼び出しの要求の写しの鍵を off と on で比べる」・brain-core は直さない）
//   構造を見る: 窓（最後の判断の呼び出しまで）・並びだけ違う・判断の後ろの違い・時刻の数だけの違い（答えを分け合う／分け合わない）・前の段の答えの揺れ・
//   失敗の場所・名札の正本（brain-core の中の字）・CLI が文の欄を持たない事。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DECISION_ACTIONS, PRE_UNUSABLE_WHYS, comparePreDecision, comparePreDecisionPair, preDecisionCalls, preDecisionLine, type PreCall, type PreRow, type RelTimeOnly } from "../exam-pre-decision-same";
import { preRowsOf, relTimeOnlyBodies, relTimeOnlyFromCassette } from "../../exam-pre-decision-same";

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

console.log(`${n} tests ok`);
