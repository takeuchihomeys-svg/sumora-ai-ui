// npx tsx scripts/lib/__tests__/owner-question-intake.test.ts — 竹内さんへの質問の貯め口（2026-11-30 作業員L・純関数）
import assert from "node:assert/strict";
import { questionOfPlan, questionOfUnplaced, questionOfSceneRule, dedupeQuestions, kbDraftOfAnswer, scrubPii, REC_MARK_RE, recommendFor, verdictLine } from "../owner-question-intake";
import { parseVerdictText } from "../../../app/lib/second-takeuchi-records";

const plan = { needsOwner: true, needsData: false, question: "駅 内覧の後 で、お客様の通が「お礼」の時に返信か AIX か", axis: { axis: "cust", base: 0.5, split: 0.6, groups: [{ value: "お礼", n: 8, top: "返信", share: 0.62 }, { value: "質問", n: 3, top: "AIX:x", share: 0.66 }] } };
const q = questionOfPlan("closing-when｜内覧の後", plan)!;
// 2026-12-28 統括役（#2009・KB 7349b51e）: 返信か AIX かの問い＝お客様への一手＝オススメを付けない。番の多い組の一手は予想として ai_verdict にだけ
assert.equal(q.recommended, null, "一手の問いにオススメを付けない");
assert.equal(parseVerdictText(q.ai_verdict)?.predicted, "「お礼」の時は 返信（62%・8番）", "予想は番の多い組の一手（ai_verdict・読める形）");
assert.equal(parseVerdictText(q.ai_verdict)?.confidence, "低");
assert.ok(q.options.includes("返信") && q.options[q.options.length - 1] === "その他（ひとこと）", JSON.stringify(q.options));
assert.ok(!q.options.some((o) => REC_MARK_RE.test(o)), "一手の問いの選択肢にオススメの印を残さない");
assert.match(q.dedupe_key, /^loop:plan:[0-9a-f]{16}$/);
assert.equal(questionOfPlan("x", { ...plan, needsOwner: false }), null, "決めが要らない物は聞かない");
assert.equal(questionOfPlan("x", { ...plan, needsData: true }), null, "番が少ない物は先に数を集める");
const u = questionOfUnplaced({ name: "新しい土台の案: 場面 ack × お客様の通の種類「お礼」", n: 6, top: "返信", share: 0.5, needsOwner: true, why: "7割に届かない", part: "BASE_ACK_CUST_LINE", convs: ["aaaaaaaa-1111-2222-3333-444444444444"] });
assert.equal(u.recommended, "今は作らず番を集める（一手が7割で決まらない）", "作るかどうか＝仕組みの問い＝オススメを付ける");
assert.deepEqual(u.options, ["○（オススメでよい）", "×（オススメと違う・ひとこと）"], "字はオススメ（竹内さんの「推奨」＝オススメ）");
assert.equal(parseVerdictText(u.ai_verdict)?.predicted, u.recommended, "仕組みの問いも予想を書く（オススメと同じ）");
assert.equal(u.source_ref, "BASE_ACK_CUST_LINE・会話 aaaaaaaa", "会話は頭8字だけ");
assert.equal(questionOfSceneRule({ foundation: "n.promise", scene: "ack", field: "rules" }).dedupe_key, "loop:scene:n.promise:ack:rules");
{ // 場面の決まり＝一手・文の問い: 呼ぶ側の案は予想へ・オススメにしない・○×を付けない
  const sr = questionOfSceneRule({ foundation: "n.promise", scene: "ack", field: "rules", recommended: "まず返信で約束を受ける" });
  assert.equal(sr.recommended, null); assert.equal(parseVerdictText(sr.ai_verdict)?.predicted, "まず返信で約束を受ける");
  assert.ok(!sr.options.some((o) => REC_MARK_RE.test(o) || /^[○×]/.test(o)), JSON.stringify(sr.options));
  assert.equal(questionOfSceneRule({ foundation: "n.promise", scene: "ack", field: "rules" }).ai_verdict, null, "案が無ければ予想も無し（作り話をしない）");
}
assert.equal(recommendFor("system"), true); assert.ok((["move", "text", "fact", "reading"] as const).every((k) => !recommendFor(k)), "仕組み・作業だけオススメ");
assert.equal(parseVerdictText(verdictLine({ predicted: "A｜B", axis: "", principle: "p", confidence: "中" }))?.predicted, "A・B", "欄の中の｜は・に・空は「なし」で読める形を保つ");
assert.equal(dedupeQuestions([q, q, u], new Set([u.dedupe_key])).length, 1, "今回の中と表にある物は重ねない");
assert.equal(scrubPii("連絡は 090-1234-5678 か a@b.jp https://x.y/z"), "連絡は （電話） か （メール） （URL）");
const d = kbDraftOfAnswer({ id: "12345678-aaaa", topic: "輪の細分化", question: "Q?", recommended: "R", answer: "○", answered_at: "2026-12-01T01:00:00Z", source_kind: "gap_subdivide", source_ref: "s" });
assert.equal(d.insight, "竹内さんの決め（2026-12-01）: Q? → R", "「推奨でよい」は推奨を決めとして書く");
assert.equal(d.priority, 1);
assert.equal(kbDraftOfAnswer({ id: "1", topic: "t", question: "Q?", recommended: "R", answer: "× AIX にする", answered_at: null, source_kind: null, source_ref: null }).insight, "竹内さんの決め（）: Q? → × AIX にする");
// オススメの無い問いに「推奨で」＝任せた: 統括役の予想で決めて、任せたと分かるように書く。「はい…」は選択肢そのものの答え
{
  const V = "予想: 返信で受ける｜軸: 段｜原則: p｜自信: 低";
  const base = { id: "1", topic: "t", question: "Q?", recommended: null, answered_at: null, source_kind: null, source_ref: null, ai_verdict: V };
  assert.equal(kbDraftOfAnswer({ ...base, answer: "推奨で" }).insight, "竹内さんの決め（）: Q? → 返信で受ける（竹内さんは任せた＝統括役の予想で決めた）");
  assert.equal(kbDraftOfAnswer({ ...base, answer: "オススメで" }).insight, "竹内さんの決め（）: Q? → 返信で受ける（竹内さんは任せた＝統括役の予想で決めた）");
  assert.equal(kbDraftOfAnswer({ ...base, answer: "はい、返信で良い" }).insight, "竹内さんの決め（）: Q? → はい、返信で良い", "「はい…」は任せたにしない");
  assert.equal(kbDraftOfAnswer({ ...base, ai_verdict: null, answer: "推奨で" }).insight, "竹内さんの決め（）: Q? → 推奨で", "予想が無ければ答えのまま");
  assert.equal(kbDraftOfAnswer({ ...base, recommended: "R", answer: "オススメで" }).insight, "竹内さんの決め（）: Q? → R", "オススメのある問いはオススメを決めに");
}
console.log("owner-question-intake ok 13");
// 2026-11-30 作業員L: 場面の決まりの空き → 問い（数で決める台本がある土台はまだ聞かない）
import { sceneRuleQuestionsOf } from "../owner-question-intake";
{
  const r = sceneRuleQuestionsOf([{ metric: "found:n.link:ack:scene_rules", value: 0 }, { metric: "found:n.asks:ack:scene_rules", value: 0 }, { metric: "found:n.link:question:scene_rules", value: 1 }, { metric: "found:n.link:all:rules", value: 0 }], new Set(["n.asks"]));
  assert.deepEqual(r.questions.map((q) => q.dedupe_key), ["loop:scene:n.link:ack:場面の決まり"]);
  assert.equal(r.counting, 1);
  console.log("owner-question-intake 場面の決まり ok 2");
}
// 2026-12-25 作業員W1（#1700 の続き）: 終わりの1行と番号（書けなかった・読めなかったを「書いた」と言わない）
import { intakeOutcomeOf } from "../owner-question-intake";
import { readFileSync } from "node:fs";
import { join } from "node:path";
{
  assert.deepEqual(intakeOutcomeOf({ write: true, fresh: 3, writeError: null, readErrors: [] }), { line: "書いた 3", failed: false });
  const w = intakeOutcomeOf({ write: true, fresh: 3, writeError: 'new row violates check constraint "owner_questions_kind_chk"', readErrors: [] });
  assert.equal(w.failed, true, "書けなかった＝終わりの番号 1（#1700 の型）"); assert.match(w.line, /^⚠ 書けなかった 3（new row violates check constraint/);
  assert.ok(!/書いた/.test(w.line), "書けなかった時に「書いた」と言わない");
  const r2 = intakeOutcomeOf({ write: false, fresh: 2, writeError: null, readErrors: ["表の dedupe_key: timeout", "答えの行: 502"] });
  assert.equal(r2.failed, true, "読めなかった＝番号 1（「表にもうある 0」に見えない）"); assert.equal(r2.line, "記録だけ（表に書かない）・⚠ 読めない 2（表の dedupe_key: timeout・答えの行: 502）");
  assert.deepEqual(intakeOutcomeOf({ write: false, fresh: 0, writeError: null, readErrors: [] }), { line: "記録だけ（表に書かない）", failed: false }, "晩の段（--db --kb-drafts・書かない）は 0");
  assert.equal(intakeOutcomeOf({ write: true, fresh: 0, writeError: null, readErrors: ["x"] }).failed, true);
  // 自己点検: 台本が終わりの番号をこの1つから決める（前の「process.exitCode = 0」の決め打ちが残っていない）
  const src = readFileSync(join(__dirname, "..", "..", "owner-question-intake.ts"), "utf8");
  assert.ok(/process\.exitCode = oc\.failed \? 1 : 0;/.test(src) && !/^\s*process\.exitCode = 0;\s*$/m.test(src), "台本の終わりの番号が intakeOutcomeOf から決まっていない");
  assert.ok(/writeError = error\.message/.test(src), "書けなかった訳を拾っていない");
  console.log("owner-question-intake 終わりの1行 ok 9");
}
import { sameGapSplit, nightDirAgeOf, turnCountIn } from "../owner-question-intake";
{ // 2026-12-28 統括役（#2005 (4)）: 同じ穴を重ねない（問いの文の番の数が変わると鍵が変わる）・置き場の古さ
  const qp = questionOfPlan;
  const base = { needsOwner: true, needsData: false, axis: { axis: "cust", base: 0.5, split: 0.6, groups: [{ value: "お礼", n: 8, top: "返信", share: 0.62 }] } };
  const a30 = qp("audit-closing-when｜内覧後", { ...base, question: "【竹内さんへの確認・駅 内覧後】決めに行く時が決まっていない（30番）" })!;
  const a15 = qp("audit-closing-when｜内覧後", { ...base, question: "【竹内さんへの確認・駅 内覧後】決めに行く時が決まっていない（15番）" })!;
  const other = qp("audit-closing-when｜提案中", { ...base, question: "【竹内さんへの確認・駅 提案中】決めに行く時が決まっていない（9番）" })!;
  assert.notEqual(a30.dedupe_key, a15.dedupe_key, "前提: 番の数が変わると鍵が変わる（だから鍵だけでは同じ穴を重ねてしまう）");
  assert.equal(a30.source_ref, a15.source_ref, "前提: 同じ穴は source_ref が同じ");
  const open = sameGapSplit([a15, other], [{ source_ref: a30.source_ref, status: "open", question: a30.question }]);
  assert.deepEqual(open.ask.map((r) => r.source_ref), [other.source_ref], "同じ穴が開いている＝聞かない（数だけ変わった問いを重ねない）");
  assert.equal(open.same.length, 1); assert.equal(open.reask.length, 0);
  assert.equal(sameGapSplit([a15], [{ source_ref: a30.source_ref, status: "answered" }]).ask.length, 0, "答えがある穴は聞き直さない（竹内さんが決めた）");
  const closed = sameGapSplit([a15], [{ source_ref: a30.source_ref, status: "obsolete", question: a30.question }]);
  assert.equal(closed.ask.length, 0, "閉じただけの穴も自動では聞き直さない（12/28 朝の閉じた訳は「第2の竹内に答えあり」「束ねた」もある）");
  assert.deepEqual(closed.reask, [{ source_ref: a30.source_ref, before: 30, now: 15 }], "聞き直しの候補として前と今の番の数を出す（統括役が決める）");
  assert.equal(sameGapSplit([a15], [{ source_ref: a30.source_ref, status: "obsolete", question: null }]).reask[0].before, null, "前の文に番の数が無い時は分からない");
  assert.equal(sameGapSplit([a15], []).ask.length, 1, "表が読めない（--db なし）時は今まで通り");
  assert.equal(sameGapSplit([a15], [{ source_ref: null, status: "open" }]).ask.length, 1, "source_ref の無い行で消さない");
  assert.equal(turnCountIn("【竹内さんへの確認・駅 内覧後】決めに行く時が決まっていない（不明・37番）。一番近いのは 8番"), 37, "番の数は最初の「N番」");
  // 置き場の古さ（晩の鍵＝JST の日付を12時で切る）
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  assert.deepEqual(nightDirAgeOf("C:/x/exam-cache/night-a-1201", jst("2026-12-28T23:00:00")), { day: "2026-12-01", staleNights: 27 }, "12/01 の手の回しの置き場は 12/28 の晩に 27晩前");
  assert.deepEqual(nightDirAgeOf("C:\\x\\exam-cache\\night-a-2026-12-28", jst("2026-12-29T03:00:00")), { day: "2026-12-28", staleNights: 0 }, "毎晩の置き場・22時と翌3時は同じ晩");
  assert.deepEqual(nightDirAgeOf("night-a-1230", jst("2027-01-02T23:00:00")), { day: "2026-12-30", staleNights: 3 }, "年をまたぐ MMDD は今の晩より先にならない年");
  assert.deepEqual(nightDirAgeOf("night-a-xyz", jst("2026-12-28T23:00:00")), { day: null, staleNights: null }, "読めない名は分からない（赤にしない）");
  assert.ok(["night-a-1201", "night-a-2026-12-28"].sort().pop() === "night-a-2026-12-28", "名の並びで毎晩の置き場が 12/01 の置き場より後（読み手は一番後を読む）");
  // 自己点検: 台本が同じ穴の分け方を通している・控えに古さを書く
  const src = readFileSync(join(__dirname, "..", "..", "owner-question-intake.ts"), "utf8");
  assert.ok(/sameGapSplit\(dedupeQuestions\(rows, existing\), prior\)/.test(src), "台本が同じ穴を重ねない分け方を通していない");
  assert.ok(/staleNights: age\.staleNights/.test(src) && /select\("dedupe_key, source_ref, status, question"\)/.test(src), "控えに置き場の古さが無い・前の問いの source_ref と status と文を読んでいない");
  assert.ok(/reaskCandidates: sg\.reask, rows: fresh/.test(src), "聞き直しの候補を rows の外に置いていない（ページと朝の1枚に自動で戻る）");
  console.log("owner-question-intake 同じ穴と置き場の古さ ok 17");
}
