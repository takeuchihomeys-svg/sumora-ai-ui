// npx tsx scripts/lib/__tests__/subdivide-leaves.test.ts
// 2026-12-07 作業員L 2代目: 細かくできる葉（作り物のデータだけ・DB／LLM なし）
import assert from "node:assert/strict";
import { leafKeyOf, joinLeafTurns, leafStatsOf, isSubdivideReady, gapsFromLeafMisses, gapsFromShadowFarther, subdivideDoneWeekOf, subdivideMorningLine,
  subdividePromptOf, parseSubdividePlan, subdivideLedgerRowOf, subdivideOwnerQuestionOf, SUBDIVIDE_TITLE_HEAD, type LeafTurn } from "../subdivide-leaves";

let n = 0; const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };

// 葉の鍵
ok(leafKeyOf({ node: "estimate", branch: "screening_concern", sub1: "apply_screening_worry" }) === "estimate > screening_concern > apply_screening_worry", "3段");
ok(leafKeyOf({ node: "hearing", branch: null, sub1: null }) === "hearing", "駅だけ");
ok(leafKeyOf({ node: null, branch: "x" }) === null, "駅が無ければ葉にしない");

// 結び: お客様の最後の通の後 24時間以内の一番近い照らしの番
const rp = [
  { conv: "aaaaaaaa", at: "2026-11-20T12:27:00Z", node: "proposing", branch: "screening_concern", sub1: null, act: "reply:answer" },
  { conv: "aaaaaaaa", at: "2026-11-20T15:00:00Z", node: "proposing", branch: "other", sub1: null, act: "AIX:pickup" },
  { conv: "bbbbbbbb", at: "2026-11-25T00:00:00Z", node: "hearing", branch: null, sub1: null, act: "reply:promise" },
];
const lw = [
  { conv: "aaaaaaaa-1111", customer_last_at: "2026-11-20T04:41:00Z", verdict: "partial" },
  { conv: "aaaaaaaa-1111", customer_last_at: "2026-11-20T13:00:00Z", verdict: "same_meaning" },
  { conv: "bbbbbbbb-2222", customer_last_at: "2026-11-23T00:00:00Z", verdict: "different" }, // 48時間後＝結ばない
  { conv: "cccccccc-3333", customer_last_at: "2026-11-23T00:00:00Z", verdict: "different" }, // 照らしが無い
  { conv: "aaaaaaaa-1111", customer_last_at: null, verdict: "different" },
];
const j = joinLeafTurns(lw, rp);
ok(j.length === 2, `結べたのは2番 ${j.length}`);
ok(j[0].leaf === "proposing > screening_concern" && j[0].act === "reply:answer" && j[0].conv === "aaaaaaaa", "一番近い番");
ok(j[1].leaf === "proposing > other", "後の番は次の照らし");

// 細かくできる葉: 外れ3件以上・一手2種類以上
const t = (leaf: string, verdict: string, act: string, i: number): LeafTurn => ({ conv: `c${i}`.padEnd(8, "0"), at: `2026-11-2${i % 9}T00:00:00Z`, leaf, verdict, act });
const turns: LeafTurn[] = [
  t("A > x", "different", "reply:answer", 1), t("A > x", "partial", "AIX:pickup", 2), t("A > x", "different", "reply:answer", 3), t("A > x", "same_meaning", "AIX:pickup", 4),
  t("B > y", "different", "reply:answer", 5), t("B > y", "different", "reply:answer", 6), t("B > y", "different", "reply:answer", 7), // 外れ3・一手1種＝細かくできない
  t("C", "different", "reply:answer", 8), t("C", "same_meaning", "AIX:x", 9), // 外れ1
];
const st = leafStatsOf(turns);
const A = st.find((x) => x.leaf === "A > x")!, B = st.find((x) => x.leaf === "B > y")!, Cc = st.find((x) => x.leaf === "C")!;
ok(A.miss === 3 && A.kinds === 2 && A.n === 4, `A: ${JSON.stringify(A)}`);
ok(isSubdivideReady(A) && !isSubdivideReady(B) && !isSubdivideReady(Cc), "細かくできるのは A だけ");
ok(A.share === 0.5 && (A.top === "AIX:pickup" || A.top === "reply:answer"), "割れは A の brainCellsOf から");
ok(A.convs.length === 3 && A.samples.length === 3, "実物の番は外れだけ");

// ① 穴の形
const gs = gapsFromLeafMisses(st, "2026-12-07");
ok(gs.length === 3 && gs.every((g) => g.source === "line_watch_miss"), "外れのある葉が穴");
ok(gs.find((g) => g.what.includes("A > x"))!.what.startsWith("細かくできる葉") && gs.find((g) => g.what.includes("B > y"))!.what.startsWith("本番の外れ"), "細かくできる葉の印");
ok(gs.find((g) => g.what.includes("A > x"))!.station === "A", "駅は葉の先頭");

// ② 影で遠のいた（error・marked=false・differs なし は数えない・provider は混ぜない）
const now = Date.parse("2026-12-07T00:00:00Z"), at = new Date(now - 3_600_000).toISOString();
const sr = [
  { switch_name: "S1", differs: true, outcome: "farther", created_at: at, provider: "deepseek" },
  { switch_name: "S1", differs: true, outcome: "farther", created_at: at, provider: "claude" },
  { switch_name: "S1", differs: true, outcome: "farther", created_at: at, provider: "deepseek", error: "x" },
  { switch_name: "S2", differs: true, outcome: "farther", created_at: at, provider: "deepseek", marked: false },
  { switch_name: "S3", differs: true, outcome: "closer", created_at: at, provider: "deepseek" },
];
const sf = gapsFromShadowFarther(sr, "2026-12-07", now);
ok(sf.length === 2 && sf.every((g) => g.source === "shadow_farther" && g.fixSwitch === "S1" && g.count === 1), `影: ${JSON.stringify(sf.map((g) => g.what))}`);
ok(sf.some((g) => g.what.includes("deepseek")) && sf.some((g) => g.what.includes("claude")), "provider ごと");

// 今週分けた葉・朝の1行
const rows = [
  { title: `${SUBDIVIDE_TITLE_HEAD}A > x`, stage: "built_off", updated_at: at },
  { title: `${SUBDIVIDE_TITLE_HEAD}B`, stage: "todo", updated_at: at },
  { title: `${SUBDIVIDE_TITLE_HEAD}C`, stage: "on", updated_at: "2026-11-01T00:00:00Z" },
  { title: "別の行", stage: "on", updated_at: at },
];
ok(subdivideDoneWeekOf(rows, now) === 1, "直しまで進んだ7日の葉だけ");
ok(subdivideMorningLine(2, 1).includes("細かくできる葉 2 件・今週分けた葉 1 件"), "朝の1行");

// 案の頼み・読み・台帳・問い
const pr = subdividePromptOf("A > x", [{ act: "reply:answer", customer: "審査が心配です", staff: "大丈夫です" }]);
ok(pr.includes("A > x") && pr.includes("例1") && pr.includes("needs_owner"), "頼む文");
const plan = parseSubdividePlan('前置き {"splits":[{"name":"収入の話あり","when":"収入の言葉","act":"reply:answer"},{"name":"無し","when":"他","act":"AIX:pickup"}],"needs_owner":true,"owner_question":"どちらを先にしますか"} 後');
ok(!!plan && plan.splits.length === 2 && plan.needs_owner, "読める");
ok(parseSubdividePlan('{"splits":[{"name":"1","when":"w","act":"a"}]}') === null && parseSubdividePlan("JSON なし") === null, "分かれ1つ・JSON なしは null");
const lr = subdivideLedgerRowOf(A, plan!);
ok(lr.title === `${SUBDIVIDE_TITLE_HEAD}A > x` && lr.origin === "found_gap" && lr.stage === "waiting_owner" && lr.next.includes("収入の話あり"), "台帳の行");
const oq = subdivideOwnerQuestionOf(A, plan!);
ok(!!oq && oq.question.startsWith("【細分化・A > x】") && oq.dedupe_key === "subdivide:A > x", "問い");
ok(subdivideOwnerQuestionOf(A, { ...plan!, needs_owner: false }) === null, "決めが要らない時は問いを作らない");

console.log(`subdivide-leaves ok ${n}`);
