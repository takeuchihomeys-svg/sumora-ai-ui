// 実行: npx tsx scripts/lib/__tests__/exam-null-watch.test.ts
// 2026-12-12 作業員R3: 晩の試験の null の見張り（行の形は晩の結果 exam-queue/results/*.out.log の実物から）
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { examNullWatchOn, parseNullRows, screenWordOf, stopReasonOf, brainCallFailOf, summarizeNullRows, summarizeNight, nullWatchLine, runExamNullWatch } from "../exam-null-watch";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const LANES = "レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 scripts/.replay-out/x-yuma2.json）・YUMA3（f7deb105・線 scripts/.replay-out/x-yuma3.json）";
const SCREEN_Y3 = `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_fresh","to":"deepseek","category":"前科","conversationId":"f7deb105-f908-41ad-95e7-f13aafdfa032","at":{"category":"前科","word":"出所","msgIndex":0,"role":"user","head":"【今の番（材料）】"},"line":"足りない情報（確かめる事）: 答えの出所（会話・資料・会社の事実のどれにあるか）"}`;
const SCREEN_Y2_NOWORD = `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_full","to":"deepseek","category":"職業（夜の仕事・無職 等）","conversationId":"d040f80a-4fae-4fd0-abca-66eb2630906f"}`;
const SCREEN_AIX = `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"aix_template","to":"deepseek","category":"職業（夜の仕事・無職 等）","conversationId":"d040f80a-4fae-4fd0-abca-66eb2630906f","at":{"word":"夜職"}}`;
const STOP_SCREEN = "[llm-test-mode] ⛔ LLM_TEST_MODE=deepseek-all の間に Claude へ行こうとした呼び出しを止めました（名札: brain_full・理由: 本文に審査の事情（職業（夜の仕事・無職 等）））。";
const FAIL_402 = `[llm-test-mode] ⛔ DeepSeek が失敗（brain_full）。テストの間は Claude に戻さない: Error: deepseek 402: {"error":{"message":"Insufficient Balance"}}`;
const FAIL_CASSETTE = `[llm-test-mode] ⛔ DeepSeek が失敗（conductor_intake）。テストの間は Claude に戻さない: Error: deepseek 400: {"type":"error","error":{"type":"cassette_miss","message":"llm-cassette plan: 入力が main と違う（名札なし）"}}`;
const NULL = (lane: string, q: string) => `[${lane}] ✕ ${q}#1 [画像] ブレイン=- 正解=AIX:estimate_sheet|返信 失敗: ブレインが null`;
const OK = (lane: string, q: string) => `[${lane}] ○ ${q}#1 [文] ブレイン=返信 正解=返信`;
const MISS = (lane: string, q: string) => `[${lane}] ✕ ${q}#1 [文] ブレイン=返信 正解=AIX:property_check_result 失敗: 道が違う`;

console.log("スイッチ");
t("EXAM_NULL_WATCH は既定 on", examNullWatchOn({}) === true);
t("=off で止まる", examNullWatchOn({ EXAM_NULL_WATCH: "off" }) === false);

console.log("行の読み");
t("網の語は at.word", screenWordOf(SCREEN_Y3) === "出所");
t("語が無い行は区分", screenWordOf(SCREEN_Y2_NOWORD) === "区分:職業（夜の仕事・無職 等）");
t("DeepSeek の 402", stopReasonOf(FAIL_402) === "DeepSeek の失敗（brain_full・402）", String(stopReasonOf(FAIL_402)));
t("写しの外れ cassette_miss", stopReasonOf(FAIL_CASSETTE) === "DeepSeek の失敗（conductor_intake・cassette_miss）", String(stopReasonOf(FAIL_CASSETTE)));
t("⛔ でない行は null", stopReasonOf(SCREEN_Y3) === null);

console.log("回ごとの結び（レーン）");
const text = [
  "=== テスト「brain-exam-x」 試行錯誤 ===", LANES,
  SCREEN_Y3, STOP_SCREEN, NULL("YUMA3", "q556"),   // 網の null（YUMA3・出所）
  OK("YUMA2", "q100"),                              // 網の行が別レーンにあっても関係ない
  SCREEN_Y2_NOWORD, OK("YUMA2", "q101"),            // 網の行があっても合格なら網の null ではない
  SCREEN_AIX, NULL("YUMA2", "q102"),                // aix_template の網はブレインの網に数えない → 網でない null
  FAIL_402, NULL("YUMA3", "q103"),                  // 網でない null（402）
  MISS("YUMA2", "q104"),
].join("\n");
const rows = parseNullRows(text);
t("回は6つ", rows.length === 6, JSON.stringify(rows.map((r) => r.id)));
const by = (id: string) => rows.find((r) => r.id === id)!;
t("q556 は網の null・語 出所", by("q556").brainNull && by("q556").screenStop && by("q556").words.join() === "出所");
t("q101 は合格・網の null でない", by("q101").pass && !by("q101").screenStop);
// 2026-12-25 W2（#1669 ②）: 網の止まりの区分（cats）を語と別に残す（exam-net-gate の前の回の止まりの控えに使う・語は残さない）
t("q556 の区分は 前科（語の 出所 は区分に入れない）・止まらなかった回は区分なし", by("q556").cats?.join() === "前科" && (by("q101").cats ?? []).length === 0);
t("q102 は網でない null（aix_template の網はブレインの網でない）", by("q102").brainNull && !by("q102").screenStop);
t("q103 の理由は 402", by("q103").reason === "DeepSeek の失敗（brain_full・402）", String(by("q103").reason));
t("q104 は外れだが null でない", !by("q104").brainNull && !by("q104").pass);
t("=== テスト「 でレーンを組み直す（前の網の語を持ち越さない）", parseNullRows([LANES, SCREEN_Y3, "=== テスト「b」", LANES, NULL("YUMA3", "q1")].join("\n"))[0].screenStop === false);

console.log("ブレインの呼び出し失敗（会話 id 付き・レーンに結ぶ）");
const HF_CASSETTE = `[brain-core] Haiku analysis failed: conv=d040f80a-4fae-4fd0-abca-66eb2630906f 400 {"type":"error","error":{"type":"cassette_miss","message":"llm-cassette plan: 入力が main と違う（brain_full）"}}`;
const HF_CONN = "[brain-core] Haiku analysis failed: conv=f7deb105-f908-41ad-95e7-f13aafdfa032 Connection error.";
t("写しの外れ", brainCallFailOf(HF_CASSETTE)?.reason === "ブレインの呼び出し失敗（cassette_miss（写しの外れ））" && brainCallFailOf(HF_CASSETTE)?.conv === "d040f80a");
t("接続の失敗", brainCallFailOf(HF_CONN)?.reason === "ブレインの呼び出し失敗（接続の失敗）");
t("合わない行は null", brainCallFailOf(SCREEN_Y3) === null);
const lr = parseNullRows([LANES, HF_CONN, HF_CASSETTE, NULL("YUMA2", "q7"), NULL("YUMA3", "q8"), NULL("YUMA3", "q9")].join("\n"));
t("YUMA2 の null は YUMA2 の失敗（写しの外れ）", lr[0].reason === "ブレインの呼び出し失敗（cassette_miss（写しの外れ））", String(lr[0].reason));
t("YUMA3 の null は YUMA3 の失敗（接続）", lr[1].reason === "ブレインの呼び出し失敗（接続の失敗）", String(lr[1].reason));
t("使った失敗は次の回に持ち越さない", lr[2].reason === "理由の行なし", String(lr[2].reason));

console.log("実物の順（レーンの行 → === テスト「 の行）");
const real = parseNullRows([LANES, "=== テスト「brain-exam-y」 試行錯誤 ===", SCREEN_Y3, NULL("YUMA2", "q20"), NULL("YUMA3", "q21")].join("\n"));
t("区切りの後もレーンの名が残る: YUMA2 の null は網でない", real[0].brainNull && !real[0].screenStop, JSON.stringify(real[0]));
t("YUMA3 の null は網（出所）", real[1].screenStop && real[1].words.join() === "出所", JSON.stringify(real[1]));

const single = parseNullRows([LANES, "=== テスト「a」", OK("YUMA2", "q30"), "=== テスト「b」", SCREEN_Y2_NOWORD, "✕ q31#1 [x] ブレイン=- 正解=y 失敗: ブレインが null"].join("\n"));
t("レーンの行の無い区切り（1本の口）では前の名の表を消す", single[1].screenStop, JSON.stringify(single[1]));

console.log("まとめと1行");
const s1 = summarizeNullRows("r3-a", rows);
t("組の数: 回6・null 3・網 1", s1.rows === 6 && s1.nulls === 3 && s1.screen === 1, JSON.stringify(s1));
const night = summarizeNight("2026-12-12", [s1, summarizeNullRows("c-b", [{ id: "q9", pass: true, brainNull: false, screenStop: false, words: [], reason: null }])]);
const line = nullWatchLine(night);
t("2割を超えたら 🔴（3/7）", line.startsWith("- 🔴 試験の null 3回／7回（42.9%"), line);
t("網の止まりと語の上位", line.includes("うち網の止まり 1・語: 出所 1"), line);
t("網でない理由の名前", line.includes("網でない理由: ") && line.includes("402"), line);
t("多い組に組の名", line.includes("多い組: r3-a 3/6（網 1）"), line);
const calm = nullWatchLine(summarizeNight("2026-12-12", [{ label: "x", rows: 10, nulls: 2, screen: 2, words: { 夜職: 2 }, reasons: {} }]));
t("2割ちょうどは赤にしない", !calm.includes("🔴") && calm.includes("2回／10回（20%"), calm);
t("回した回が無い晩", nullWatchLine(summarizeNight("2026-12-12", [])).includes("回した回なし"));

console.log("晩の結果を読む");
const dir = mkdtempSync(join(tmpdir(), "exam-null-watch-"));
writeFileSync(join(dir, "r3-a.json"), JSON.stringify({ label: "r3-a", at: "2026-12-12T15:00:00.000Z", verdict: "悪化0" }));
writeFileSync(join(dir, "r3-a.out.log"), text);
writeFileSync(join(dir, "old.json"), JSON.stringify({ label: "old", at: "2026-12-05T15:00:00.000Z", verdict: "悪化0" }));
writeFileSync(join(dir, "old.out.log"), NULL("YUMA2", "q1"));
writeFileSync(join(dir, "r3-tsc.json"), JSON.stringify({ label: "r3-tsc", at: "2026-12-12T15:00:00.000Z", verdict: "tsc 0" }));
writeFileSync(join(dir, "r3-tsc.out.log"), NULL("YUMA2", "q1"));
const r = runExamNullWatch(dir, "2026-12-12");
t("その晩の試験の組だけ（古い晩・tsc は数えない）", r.sum.labels.length === 1 && r.sum.labels[0].label === "r3-a", JSON.stringify(r.sum.labels.map((l) => l.label)));
t("無い場所は回した回なし", runExamNullWatch(join(dir, "none"), "2026-12-12").line.includes("回した回なし"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
