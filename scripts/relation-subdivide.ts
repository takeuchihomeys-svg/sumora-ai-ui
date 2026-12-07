// scripts/relation-subdivide.ts — 台帳 #878 関係の地図の ②細分化の案 と ④つなぎ（輪の表で「無い」と出た段・作業員A・2026-11-30・統括役の頼み）
//   手元の写しだけ・DB を読まない・LLM なし・記録だけ。数え方（信頼・打った手と効き）は L の app/lib/relation-meters.ts（写しを1字も変えずに持つ）。
//   ② 細分化: 試験の問題ごとに 信頼の合図（お客様の催促・深い質問の話題）を軸にして、駅ごとに 竹内さんの一手が分かれるか（gap-subdivide.scoreAxes）を見る。
//      分かれる駅＝その駅では関係の数を材料にする値打ちがある（分ける案）。分かれない駅＝渡しても一手は変わらない（渡さない）。
//   ④ つなぎ: メーターの欄ごとに、どの土台（受け持ち表）・統括のどこ（連携の地図の行）に渡すかの案を決まった表で出す（RELATION_LINKS）。重みは付けない（#878 ③・deal_outcomes で照らす）
// 実行: npx tsx scripts/relation-subdivide.ts [--cwd=<exam-night>] [--days=30] [--min=8] [--json=<file>]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { scoreAxes, subdivideGap, handoffDraftOf, type GapTurn } from "./lib/gap-subdivide";
import { CHASE_RE, DEEP_TOPICS } from "../app/lib/relation-meters";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

/** お客様の今の連投から 信頼の合図の軸の値（純関数） */
export function relationAxesOf(customerText: string): { chase: string; deep: string } {
  const t = String(customerText ?? "").normalize("NFKC");
  return { chase: CHASE_RE.test(t) ? "催促あり" : "なし", deep: DEEP_TOPICS.find((d) => d.re.test(t))?.ja ?? "なし" };
}

/** ④ つなぎの表: メーターの欄 → 土台・統括のどこ・印の案（決まった表・持ち主が直す） */
export type RelationLink = { meter: string; field: string; foundation: string; conductor: string; why: string; mark: string };
export const RELATION_LINKS: readonly RelationLink[] = [
  { meter: "②信頼", field: "約束（守った・3日を超えた遅れ・果たさず期日過ぎ・まだ）", foundation: "n.promise", conductor: "conductor.our_side（こちら側の帳面・開いている約束）", why: "遅れ・期日過ぎの約束は、こちら側の帳面がもう持つ開いた約束の「どれだけ待たせたか」の重さ＝同じ所に足す（別の欄を作らない）", mark: "relation_promise" },
  { meter: "②信頼", field: "返事の速さ（こちらの最後の通→お客様・直近10回の中央）", foundation: "n.trust", conductor: "conductor.focus（重点）", why: "返事が遅くなった・速くなった は、この番で一番大切にする事（関係をつなぐか・前へ進めるか）の材料", mark: "relation_reply_speed" },
  { meter: "②信頼", field: "深い質問の話題（費用・審査・契約・入居日・内覧・申込）＋お客様の催促", foundation: "n.trust", conductor: "conductor.focus（重点）", why: "深い質問＝食いつき・催促＝待たせた合図。②の細分化で一手が分かれた駅だけに渡す", mark: "relation_deep" },
  { meter: "④打った手と効き", field: "手ごとの回数と、手の後の最初の反応（進んだ／止まった／返事なし）・返事までの中央の分", foundation: "n.appeal", conductor: "conductor.focus（重点）／書き手の訴求", why: "同じ手を何度打っても止まっている＝訴求を変える合図。訴求の土台（n.appeal）の下に、効いた手・効かない手の事実として", mark: "relation_effect" },
];

if (require.main === module) {
  const cwd = arg("cwd", process.cwd()); const days = Number(arg("days", "30")) || 30; const min = Number(arg("min", "8")) || 8;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0] & { customer?: string }>;
  const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - days * 864e5);
  const byStation = new Map<string, GapTurn[]>();
  for (const p of probs) {
    const r = routes.get(p.id); if (!r) continue; const t0 = gapTurnOfProblem(p); if (!t0) continue;
    const st = r.branch ? `分:${r.branch}` : r.node ?? "不明";
    const t: GapTurn = { ...t0, axes: { ...t0.axes, ...relationAxesOf(String(p.customer ?? "")), station: st } };
    byStation.set(st, [...(byStation.get(st) ?? []), t]);
  }
  const now = new Date().toISOString(); const out: unknown[] = [];
  console.log(`#878 関係の地図 ②細分化（試験の写し・前の${days}日・駅ごと・信頼の合図＝催促・深い質問の話題で竹内さんの一手が分かれるか）`);
  for (const [st, ts] of [...byStation].sort((a, b) => b[1].length - a[1].length)) {
    if (ts.length < min) continue;
    const sc = scoreAxes(ts, ["chase", "deep"]);
    const g0 = { source: "found_gap" as const, foundation: "n.trust", scene: null, station: st, cause: "unknown" as const, what: "関係の数（信頼）で一手が分かれるか", count: ts.length, convs: ts.map((t) => t.conv), examIds: ts.map((t) => t.examId).filter((x): x is string => !!x), firstSeen: now, lastSeen: now };
    const plan = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, ts, { axes: ["chase", "deep"] });
    const best = sc[0];
    console.log(`- ${st}（${ts.length}問）: ${best ? `${best.axis === "chase" ? "催促" : "深い質問の話題"}で ${Math.round(best.base * 100)}%→${Math.round(best.split * 100)}%（+${Math.round(best.gain * 100)}pt）` : "分ける値が無い"}${plan.decidedGroups.length ? `・7割の組: ${plan.decidedGroups.map((x) => `${x.value}→${x.top}（${Math.round(x.share * 100)}%・${x.n}）`).join("／")}` : ""}`);
    out.push({ station: st, n: ts.length, scores: sc, plan, draft: handoffDraftOf(plan, "作業員L", { eff: plan.decidedGroups.length ? g0.examIds.slice(0, 6) : [], guard: [] }) });
  }
  console.log("\n#878 ④つなぎの案（メーターの欄 → 土台・統括のどこ・印）:");
  for (const l of RELATION_LINKS) console.log(`- ${l.meter}・${l.field} → 土台 ${l.foundation}・統括 ${l.conductor}・印 ${l.mark}（${l.why}）`);
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: now, days, stations: out, links: RELATION_LINKS })); console.log(`書いた: ${json}`); }
}
