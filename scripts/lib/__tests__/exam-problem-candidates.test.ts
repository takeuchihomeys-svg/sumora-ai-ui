// 本番の外れから試験の問題の候補を作る（scripts/lib/exam-problem-candidates.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-problem-candidates.test.ts（全 PASS で exit 0）
import { candidateFromWatch, candidateFromDecision, dedupeCandidates, jstPrevDayRange, type WatchRow } from "../exam-problem-candidates";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error("FAIL", name); } };
const C = "11111111-2222-3333-4444-555555555555";
const w = (o: Partial<WatchRow>): WatchRow => ({ conversation_id: C, customer_turn_at: "2026-11-30T03:00:00.000Z", verdict: "same_meaning", brain_action: null, brain_reply_mode: "auto_reply", scene_key: "返信:質問", verdict_detail: { staff_writer: "takeuchi", path: "返信" }, ...o });

// 照らし
t("従業員の番は外す", candidateFromWatch(w({ verdict: "different", verdict_detail: { staff_writer: "employee", path: "返信" } })) === null);
t("同じ意味の返信は外す", candidateFromWatch(w({})) === null);
const a = candidateFromWatch(w({ verdict_detail: { staff_writer: "takeuchi", path: "AIX", staff_aix: ["estimate_sheet"] } }));
t("AIX の番を返信にした", a?.why === "AIX の番を返信にした" && a.proposal[0] === "AIX:estimate_sheet" && a.brain === "返信" && a.conv8 === "11111111");
const b = candidateFromWatch(w({ brain_reply_mode: "aix", brain_action: "property_send", verdict_detail: { staff_writer: "takeuchi", path: "AIX", staff_aix: ["property_recommendation"], brain_aix: "property_send" } }));
t("AIX の種類が違う", b?.why === "AIX の種類が違う" && b.brain === "AIX:property_send" && b.proposal[0] === "AIX:property_recommendation");
const c = candidateFromWatch(w({ verdict: "different", verdict_detail: { staff_writer: "takeuchi", path: "返信", staff_acts: ["pickup_promise"] } }));
t("返信の中身が違う・約束は 2段", c?.proposal.join() === "2段:pickup");
const d = candidateFromWatch(w({ brain_reply_mode: "aix", brain_action: "viewing_invite", verdict_detail: { staff_writer: "takeuchi", path: "返信" } }));
t("返信の番を AIX にした", d?.why === "返信の番を AIX にした" && d.proposal[0] === "返信");

// 判断の記録
const base = { conversation_id: C, turn_at: "2026-11-30T05:00:00.000Z", suggested_action: null, suggested_reply_mode: "auto_reply", actual_aix_type: "meeting_place", matched: false, scene_key: null };
t("竹内さんだけの番", candidateFromDecision({ ...base, writers: ["takeuchi"] })?.proposal[0] === "AIX:meeting_place");
t("従業員が混ざる番は外す", candidateFromDecision({ ...base, writers: ["takeuchi", "employee"] }) === null);
t("matched は外す", candidateFromDecision({ ...base, matched: true, writers: ["takeuchi"] }) === null);
t("押した AIX が無い番は外す", candidateFromDecision({ ...base, actual_aix_type: null, writers: ["takeuchi"] }) === null);

// まとめ
const x = [a!, { ...a!, source: "decision" as const, at: "2026-11-30T03:30:00.000Z" }, { ...c!, conv: "99999999-0000", conv8: "99999999", at: "2026-11-30T09:00:00.000Z" }];
t("同じ番は照らしを残して1つに", dedupeCandidates(x, []).length === 2 && dedupeCandidates(x, [])[0].source === "watch");
t("spec にある番は外す", dedupeCandidates(x, [{ conv: C, at: "2026-11-30T02:00:00.000Z" }]).length === 1);

// 日の範囲（JST 12/01 10:00 → 前の日 11/30 の 0〜24 時）
const r = jstPrevDayRange(Date.parse("2026-12-01T01:00:00.000Z"));
t("JST の前の日", r.day === "2026-11-30" && r.from === "2026-11-29T15:00:00.000Z" && r.to === "2026-11-30T15:00:00.000Z");

console.log(`exam-problem-candidates: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exitCode = 1;
