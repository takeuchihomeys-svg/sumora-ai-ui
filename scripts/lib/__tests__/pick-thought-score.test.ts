// 実行: npx tsx scripts/lib/__tests__/pick-thought-score.test.ts
// 2027-01-02 作業員W1（#2235・統括役の頼み B）: 試験のブレインの予想を 1本ずつの組の結果と照らし、根拠の考えを番ごとに1回数える。値はすべて作った物
import type { MissPick, PickFile } from "../exam-pick";
import type { OneProblem, OneResult } from "../one-only";
import {
  missVerdictOf, nightScoreOf, nightsToScore, oneIndexOf, pickScoreLineOf, pickTotalsOf, thoughtColumnsOf, thoughtRefsOf, turnKeyOf, withNightScore,
} from "../pick-thought-score";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${typeof note === "string" ? note : JSON.stringify(note)}`); } }

const miss = (id: string, sws: string[], thoughts: string[], o: Partial<MissPick> = {}): MissPick => ({
  id, turn: o.turn === undefined ? `t-${id}` : o.turn, weight: 1, state: "need_on" as MissPick["state"], why: "作った訳", layer: "読み違い", think: "作った考え",
  picks: sws.map((sw) => ({ sw, p: 0.4, how: "作った" })), refs: [...thoughts.map((id2) => ({ kind: "thought" as const, id: id2 })), { kind: "kb" as const, id: "abcd1234" }], build: null, ...o,
});
const file = (misses: MissPick[], night = "2027-01-02"): PickFile => ({ v: 1, night, at: `${night}T13:05:00Z`, basedOn: `rt-main-${night.slice(5).replace("-", "")}`, mode: "on", head: { chars: 1, hash: "h", sections: [] }, misses, failed: [], rank: [], usage: { calls: 1, usd: 0, hit: 0 } });
const prob = (id: string, move: OneProblem["move"], sure = true): OneProblem => ({ id, main: { pass: 0, n: 3 }, on: { pass: 3, n: 3 }, move, sure, reach: "mark", inputDiff: true });
const res = (sw: string, problems: OneProblem[], o: Partial<OneResult> = {}): OneResult => ({ v: 1, label: `one-${sw.toLowerCase()}-0102`, switch: sw, night: "2027-01-02", at: "2027-01-02T16:00:00Z", main: "rt-main-0102", head: "abc", ok: true, why: null, problems, usd: 0.5, capUsd: 2, recheckSkipped: [], ...o });

// ── 部品 ──
t("turnKeyOf: 番が無ければ問題の id", turnKeyOf({ id: "q1", turn: "27379" }) === "27379" && turnKeyOf({ id: "q1", turn: null }) === "q:q1" && turnKeyOf({ id: "q1", turn: " " }) === "q:q1");
t("thoughtRefsOf: kind=thought だけ・重ねない", JSON.stringify(thoughtRefsOf({ refs: [{ kind: "thought", id: "or:a" }, { kind: "kb", id: "x" }, { kind: "thought", id: "or:a" }, { kind: "thought", id: "ax:b" }] })) === JSON.stringify(["or:a", "ax:b"]));
{
  const idx = oneIndexOf([
    res("SW_A", [prob("q1", "良くなった", false)], { at: "2027-01-02T15:00:00Z" }),
    res("SW_A", [prob("q1", "良くなった", true)], { at: "2027-01-02T17:00:00Z" }),
    res("SW_B", [prob("q1", "良くなった")], { night: "2027-01-01" }),
    res("SW_C", [prob("q1", "良くなった")], { ok: false }),
  ], "2027-01-02");
  t("oneIndexOf: 同じ晩・ok だけ・確かめ直した回で確かに", idx.get("SW_A")?.get("q1")?.sure === true && !idx.has("SW_B") && !idx.has("SW_C"), [...idx.keys()]);
  const idx2 = oneIndexOf([res("SW_A", [prob("q1", "悪くなった", true)], { at: "2027-01-02T15:00:00Z" }), res("SW_A", [prob("q1", "比べられない", true)], { at: "2027-01-02T17:00:00Z" })], "2027-01-02");
  t("oneIndexOf: 後の比べられない回で前の確かな回を消さない", idx2.get("SW_A")?.get("q1")?.move === "悪くなった");
}

// ── 1番の照らし ──
{
  const idx = oneIndexOf([
    res("SW_A", [prob("q1", "良くなった"), prob("q2", "同じ"), prob("q3", "良くなった", false), prob("q4", "悪くなった")]),
    res("SW_B", [prob("q2", "良くなった"), prob("q5", "比べられない")]),
  ], "2027-01-02");
  const v = (m: MissPick) => missVerdictOf(m, idx);
  t("当たり: 予想したスイッチで良くなった・確か", v(miss("q1", ["SW_A"], ["or:a"])).v === "hit" && v(miss("q1", ["SW_A"], ["or:a"])).sw === "SW_A");
  t("当たり: 予想のどれか1つで直れば当たり（SW_A は同じ・SW_B で良くなった）", v(miss("q2", ["SW_A", "SW_B"], ["or:a"])).v === "hit" && v(miss("q2", ["SW_A", "SW_B"], ["or:a"])).sw === "SW_B");
  t("外れ: 比べられて（同じ・悪くなった かつ確か）どの予想も直さなかった", v(miss("q2", ["SW_A"], ["or:a"])).v === "miss" && v(miss("q4", ["SW_A"], ["or:a"])).why === "比べて直らなかった");
  t("数えない: 良くなったが確かめ直せていない", v(miss("q3", ["SW_A"], ["or:a"])).v === "unscored" && v(miss("q3", ["SW_A"], ["or:a"])).why === "比べられない");
  t("数えない: 予想なし（picks が空）", v(miss("q1", [], ["or:a"])).why === "予想なし");
  t("数えない: 予想したスイッチの組がその晩に無い", v(miss("q1", ["SW_GONE"], ["or:a"])).why === "組が無い");
  t("数えない: 組はあるがその問題を比べていない・比べられない", v(miss("q9", ["SW_A"], ["or:a"])).why === "比べられない" && v(miss("q5", ["SW_B"], ["or:a"])).why === "比べられない");
}

// ── 1晩の採点（考え×番で1回） ──
{
  const results = [res("SW_A", [prob("q1", "良くなった"), prob("q2", "同じ"), prob("q3", "良くなった"), prob("q4", "同じ")])];
  const pf = file([
    miss("q1", ["SW_A"], ["or:a", "ax:b"], { turn: "T1" }),
    miss("q2", ["SW_A"], ["or:a"], { turn: "T1" }), // 同じ番・外れ → 当たりが勝つ
    miss("q3", ["SW_A"], ["or:a"], { turn: "T2" }),
    miss("q4", ["SW_A"], ["ax:b", "ax:b"], { turn: "T3" }),
    miss("q5", [], ["or:a"], { turn: "T4" }),
  ]);
  const s = nightScoreOf(pf, results);
  t("番ごとに1回: or:a は T1（当たり・外れより当たり）と T2（当たり）＝当たり2", s.add["or:a"]?.hit === 2 && s.add["or:a"]?.miss === 0, s.add);
  t("番ごとに1回: ax:b は T1 当たり・T3 外れ（同じ番に2回書いても1回）", s.add["ax:b"]?.hit === 1 && s.add["ax:b"]?.miss === 1, s.add);
  t("数えない番は考えに付けない（q5 の予想なし）", s.pairs.every((p) => p.turn !== "T4") && s.counts["予想なし"] === 1);
  t("数え: 良くなった 2・直らなかった 2・予想なし 1", s.counts["良くなった"] === 2 && s.counts["比べて直らなかった"] === 2 && s.counts["予想なし"] === 1, s.counts);
  t("kb の根拠は考えに数えない", !Object.keys(s.add).some((k) => k === "abcd1234"));
  const other = nightScoreOf(file([miss("q1", ["SW_A"], ["or:a"])], "2027-01-01"), results);
  t("違う晩の組では照らさない（組が無い）", other.counts["組が無い"] === 1 && Object.keys(other.add).length === 0);

  // ── 控え ──
  const l1 = withNightScore(null, s, "2027-01-03T18:00:00Z");
  const l2 = withNightScore(l1, s, "2027-01-03T19:00:00Z");
  t("控え: 同じ晩は置き換え（2度数えない）", pickTotalsOf(l2).get("or:a")?.hit === 2 && Object.keys(l2.nights).length === 1);
  const s2 = nightScoreOf(file([miss("q2", ["SW_A"], ["or:a"], { turn: "T9" })], "2027-01-02"), results);
  const l3 = withNightScore(l1, { ...s2, night: "2027-01-01" }, "2027-01-03T19:00:00Z");
  t("控え: 晩をまたいで足す", pickTotalsOf(l3).get("or:a")?.hit === 2 && pickTotalsOf(l3).get("or:a")?.miss === 1, [...pickTotalsOf(l3)]);

  // ── 数える晩 ──
  t("nightsToScore: 今の晩より前・控えに無い・窓 7日の内・古い順", JSON.stringify(nightsToScore(["2027-01-02", "2027-01-01", "2026-12-20", "2027-01-03", "bad", "2027-01-01"], l1, "2027-01-03")) === JSON.stringify(["2027-01-01"]), nightsToScore(["2027-01-02", "2027-01-01", "2026-12-20", "2027-01-03"], l1, "2027-01-03"));
  t("nightsToScore: 今の晩はまだ数えない（組が流れ切っていない）", nightsToScore(["2027-01-03"], null, "2027-01-03").length === 0);

  // ── 表に書く値 ──
  const cols = thoughtColumnsOf(pickTotalsOf(l3), [{ id: "or:a", hit: 1, miss: 0 }, { id: "st:c", hit: 0, miss: 2 }, { id: "pr:gone", hit: 1, miss: 1 }], [
    { id: "or:a", hit_n: 0, miss_n: 0 }, { id: "ax:b", hit_n: 1, miss_n: 1 }, { id: "st:c", hit_n: 0, miss_n: 0 },
  ]);
  t("表: 足した数（この控え＋考えの試験）・同じ値の行は書かない・表に無い考えは書かない", JSON.stringify(cols.rows) === JSON.stringify([{ id: "or:a", hit_n: 3, miss_n: 1 }, { id: "st:c", hit_n: 0, miss_n: 2 }]) && cols.same === 1 && JSON.stringify(cols.unknown) === JSON.stringify(["pr:gone"]), cols);
  const line = pickScoreLineOf({ scored: [s], skipped: 1, files: 3, written: cols.rows.length, unknown: cols.unknown.length, dry: true });
  t("1行（数だけ）", line.includes("数えた晩 2027-01-02") && line.includes("良くなった 2") && line.includes("当たり 3・外れ 1") && line.includes("（dry）2行") && line.includes("表に無い考え 1"), line);
  t("1行: 読めない時は訳", pickScoreLineOf({ scored: [], skipped: 0, files: 0, written: 0, unknown: 0, dry: true, error: "壊れた控え" }).includes("読めない（壊れた控え）"));
}

console.log(`pick-thought-score: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
