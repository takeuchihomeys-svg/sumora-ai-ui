// scripts/lib/__tests__/miss-turn-link.test.ts — 外れの番と試験の問題の結び（2027-01-02 統括役・KB b3532808）。LLM 0・DB 0
import { goldCoversTurn, LINK_JA, linkPlanOf, nightlyProblemsOf, problemsOfTurn, sameRoute, type LinkSpec, type LinkTurn } from "../miss-turn-link";

let n = 0, bad = 0;
const ok = (name: string, c: boolean, extra = "") => { n++; if (!c) { bad++; console.error(`✗ ${name} ${extra}`); } };
const at = "2026-12-08T10:33:42.203Z", later = (m: number) => new Date(Date.parse(at) + m * 60_000).toISOString();
const sp = (id: string, p: Partial<LinkSpec> = {}): LinkSpec => ({ id, conv: "c1", at, accept: ["AIX:property_check_result"], ...p });
const turn = (p: Partial<LinkTurn> = {}): LinkTurn => ({ id: 21317, conv: "c1", ats: [at, null], staff: ["AIX:property_check_result", "2段:check"], ai: ["AIX:estimate_sheet"], ...p });
const none = new Set<string>();

// 同じ番か: 会話と時刻（10分以内）。番の字が無い手作りの問題も結べる
ok("同じ会話・同じ時刻", problemsOfTurn(turn(), [sp("q582")]).map((x) => x.id).join() === "q582");
ok("番の最後の発言の時刻でも当たる", problemsOfTurn(turn({ ats: [later(-60), at] }), [sp("q582")]).length === 1);
ok("10分より離れた番・別の会話・時刻の無い問題は結ばない", problemsOfTurn(turn(), [sp("a", { at: later(11) }), sp("b", { conv: "c2" }), sp("c", { at: null })]).length === 0);
ok("近い順", problemsOfTurn(turn(), [sp("far", { at: later(8) }), sp("near", { at: later(1) })]).map((x) => x.id).join() === "near,far");
ok("会話や時刻の無い番は何も結ばない", problemsOfTurn({ conv: "", ats: [at] }, [sp("q1", { conv: "" })]).length === 0 && problemsOfTurn({ conv: "c1", ats: [null] }, [sp("q1")]).length === 0);

// 正解が番の道を通すか（通さない問題で測ると「直った」が嘘になる）
ok("正解が番の道を通す", goldCoversTurn(sp("q582"), ["AIX:property_check_result"]));
ok("約束の返信の道", goldCoversTurn(sp("q667", { accept: ["2段:estimate", "返信"], mustNot: ["なし"] }), ["2段:estimate"]));
ok("古い正解（返信だけ）は、竹内さんが約束した番を通さない", !goldCoversTurn(sp("q609", { accept: ["返信"] }), ["2段:check", "2段:estimate"]));
ok("言ってはいけない側に番の道が入る問題は通さない（q655 の形）", !goldCoversTurn(sp("q655", { accept: ["2段:pickup", "返信"], mustNot: ["2段:pickup"] }), ["2段:pickup"]));
ok("物件の AIX は族で見る（送る・ピックアップ・オススメ・探す）", goldCoversTurn(sp("x", { accept: ["AIX:property_recommendation"] }), ["AIX:物件"]) && goldCoversTurn(sp("x", { accept: ["AIX:物件"] }), ["AIX:property_send"]));
ok("ピッカーまで書いた正解は、族だけの番では通さない", !goldCoversTurn(sp("x", { accept: ["AIX:property_check_result/申込あり"] }), ["AIX:property_check_result"]));
ok("正解の無い問題・道の無い番は通さない", !goldCoversTurn(sp("x", { accept: [] }), ["返信"]) && !goldCoversTurn(sp("x"), []));

// 行き先
ok("もうある問題で毎晩の組に居ない＝結ぶ（21317・22145 の形）", (() => { const p = linkPlanOf(turn(), [sp("q582")], none); return p.kind === "link" && p.id === "q582"; })());
ok("もう毎晩の組に居る", linkPlanOf(turn(), [sp("q582")], new Set(["q582"])).kind === "linked");
ok("問題が無い＝作る（22289 の形）", linkPlanOf(turn({ id: 22289 }), [], none).kind === "build");
ok("道は同じ＝文の試験へ（道だけの問題が近くにあっても、当たりと数えないよう結ばない・22003 の形）", linkPlanOf(turn({ staff: ["返信"], ai: ["返信"] }), [sp("q584", { accept: ["返信"] })], none).kind === "text_only");
ok("毎晩の組に居る番は、道が同じでも居ると出す", linkPlanOf(turn({ staff: ["返信"], ai: ["返信"] }), [sp("q584", { accept: ["返信"] })], new Set(["q584"])).kind === "linked");
const stale = linkPlanOf(turn({ id: 25001, staff: ["2段:check"], ai: ["返信"] }), [sp("q609", { accept: ["返信"], watch: 25001 })], new Set(["q609"]));
ok("毎晩の組に居ても、正解が番の道を通さない＝正解を見直す（黙って「居る」にしない）", stale.kind === "stale_gold" && stale.id === "q609");
ok("竹内さんの決めで正解を上書きした問題は、番の道と違っても居ると数える", linkPlanOf(turn({ id: 25001, staff: ["2段:check"], ai: ["返信"] }), [sp("q609", { accept: ["AIX:estimate_sheet"], watch: 25001, ownerGold: true })], new Set(["q609"])).kind === "linked");
ok("古い正解の問題だけが近くにある時は、作る（使い回さない）・訳に問題の名", (() => { const p = linkPlanOf(turn(), [sp("q9", { accept: ["返信"] })], none); return p.kind === "build" && p.why.includes("q9") && p.others.join() === "q9"; })());
ok("2つあれば、番の道を通す方を結ぶ", linkPlanOf(turn(), [sp("old", { accept: ["返信"] }), sp("good", { at: later(2) })], none).id === "good");
ok("番の問題は毎晩の組に居る物だけ・正解が通す物だけ", nightlyProblemsOf(turn(), [sp("a"), sp("b"), sp("c", { accept: ["返信"] })], new Set(["a", "c"])).join() === "a");
ok("道が同じの判定: 片方が空なら同じと言わない", !sameRoute({ staff: [], ai: [] }) && !sameRoute({ staff: ["返信"], ai: [] }) && sameRoute({ staff: ["2段:check", "返信"], ai: ["返信"] }));
ok("行き先の名がそろう", (["linked", "link", "text_only", "stale_gold", "build"] as const).every((k) => LINK_JA[k]));
console.log(bad ? `NG ${bad}/${n}` : `OK ${n}`);
if (bad) process.exit(1);
