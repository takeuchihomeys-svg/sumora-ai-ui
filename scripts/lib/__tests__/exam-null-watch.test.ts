// 実行: npx tsx scripts/lib/__tests__/exam-null-watch.test.ts
// 2026-12-12 作業員R3: 晩の試験の null の見張り（行の形は晩の結果 exam-queue/results/*.out.log の実物から）
import { mkdtempSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { examNullWatchOn, parseNullRows, screenWordOf, stopReasonOf, brainCallFailOf, brainAbortOf, copyReasonOf, summarizeNullRows, summarizeNight, nullWatchLine, runExamNullWatch, BRAIN_MSGS_EMPTY, NULL_REASON_NONE } from "../exam-null-watch";
import { examCopyLine, parseExamCopyLine, floorDrift } from "../exam-copy-line";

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

// 2026-12-29 作業員W2（台帳 #2036 ①②）: brain-core の止まり（analyzeConversation abort）の名前と、回ごとの「写した通」の行（行の形は rs1893-1228.out.log の実物）
console.log("ブレインの止まり（analyzeConversation abort）の名前");
const AB_EMPTY = "[brain-core] analyzeConversation abort: msgs fetch failed or empty d040f80a-4fae-4fd0-abca-66eb2630906f error: none";
const AB_ERR = "[brain-core] analyzeConversation abort: msgs fetch failed or empty f7deb105-f908-41ad-95e7-f13aafdfa032 error: TypeError: fetch failed";
const AB_NOTEXT = "[brain-core] analyzeConversation abort: all messages have no text d040f80a-4fae-4fd0-abca-66eb2630906f";
const AB_JSON = "[brain-core] analyzeConversation abort: Claude returned no parsable JSON d040f80a-4fae-4fd0-abca-66eb2630906f stop_reason: max_tokens content_len: 1 content[0]_type: text raw: {";
t("通が0（誤り none）", brainAbortOf(AB_EMPTY)?.reason === BRAIN_MSGS_EMPTY && brainAbortOf(AB_EMPTY)?.conv === "d040f80a", JSON.stringify(brainAbortOf(AB_EMPTY)));
t("通が読めない（誤りの頭）", brainAbortOf(AB_ERR)?.reason === "ブレインの通が読めない（TypeError: fetch failed）" && brainAbortOf(AB_ERR)?.conv === "f7deb105", JSON.stringify(brainAbortOf(AB_ERR)));
t("通に文が無い", brainAbortOf(AB_NOTEXT)?.reason === "ブレインの通に文が無い（画像だけ）");
t("答えが JSON で読めない（stop_reason）", brainAbortOf(AB_JSON)?.reason === "ブレインの答えが読めない（stop_reason max_tokens）", JSON.stringify(brainAbortOf(AB_JSON)));
t("知らない種類も名前を付ける（理由の行なしに沈めない）", brainAbortOf("[brain-core] analyzeConversation abort: new kind d040f80a-4fae-4fd0-abca-66eb2630906f")?.reason === "ブレインの止まり（new kind）");
t("合わない行は null（会話 id の無い行・呼び出し失敗の行）", brainAbortOf("[brain-core] analyzeConversation abort: msgs fetch failed or empty") === null && brainAbortOf(HF_CONN) === null);

console.log("回ごとの写した通の行（書く口と読む口）");
const CL_OK = examCopyLine({ id: "q016", rep: 1, copied: 25, head: 21, tail: 4, reusedHead: false, conv: "d040f80a-4fae-4fd0-abca-66eb2630906f", floor: "2026-12-26T14:44:59.000Z" });
t("書いた形（文なし・id の頭8字）", CL_OK === "  写した通: q016#1 25通（前半 21・後半 4）・ブレインに渡した会話 d040f80a・線 2026-12-26T14:44:59.000Z", CL_OK);
const CL_DRIFT = examCopyLine({ id: "q074", rep: 1, copied: 22, head: 20, tail: 2, reusedHead: true, conv: "d040f80a-4fae-4fd0-abca-66eb2630906f", floor: "2026-12-21T14:37:59.000Z", app: { floor: "2026-12-26T14:44:59.000Z", conv: "d040f80a-4fae-4fd0-abca-66eb2630906f" } });
t("null の回は app の線も並べ、同じ会話で違えば（ずれ）", CL_DRIFT.endsWith("・app の線 2026-12-26T14:44:59.000Z（ずれ）") && CL_DRIFT.includes("前半 20・使い回し・後半 2"), CL_DRIFT);
const CL_OTHER = examCopyLine({ id: "q074", rep: 1, copied: 22, head: 20, tail: 2, reusedHead: false, conv: "d040f80a-4fae-4fd0-abca-66eb2630906f", floor: "2026-12-21T14:37:59.000Z", app: { floor: "2026-12-26T14:44:59.000Z", conv: "f7deb105-f908-41ad-95e7-f13aafdfa032" } });
t("app が別の会話の線を見ている時はずれと数えない", !CL_OTHER.includes("（ずれ）") && CL_OTHER.includes("（別の会話 f7deb105）"), CL_OTHER);
t("同じ時刻の別の書き方はずれでない", !floorDrift({ conv: "d040f80a", floor: "2026-12-21T14:37:59.000Z", app: { floor: "2026-12-21T14:37:59Z", conv: "d040f80a" } }));
t("読む口: 数・会話・ずれ", JSON.stringify(parseExamCopyLine(CL_DRIFT)) === JSON.stringify({ id: "q074", rep: 1, copied: 22, conv: "d040f80a", drift: true, appShown: true }), JSON.stringify(parseExamCopyLine(CL_DRIFT)));
t("レーンの頭が付いても読む", parseExamCopyLine(`[YUMA3] ${CL_OK.trim()}`)?.copied === 25);
t("合わない行は null", parseExamCopyLine("書き込み（試験の写し）: 通 +584／-584") === null);
const cp0 = parseExamCopyLine(examCopyLine({ id: "q1", rep: 1, copied: 0, head: 0, tail: 0, reusedHead: false, conv: "d040f80a", floor: null }))!;
t("止まりの名前を分ける: ずれ→読む側の線／0通→写す側／通が0で写した通あり→読む側／ほかは変えない",
  copyReasonOf(parseExamCopyLine(CL_DRIFT)!, BRAIN_MSGS_EMPTY) === "線のずれ（app の線が書いた線と違う・読む側）"
  && copyReasonOf(cp0, BRAIN_MSGS_EMPTY) === "写した通が0（写す側）"
  && copyReasonOf(parseExamCopyLine(CL_OK)!, BRAIN_MSGS_EMPTY) === `${BRAIN_MSGS_EMPTY}・写した通あり（読む側）`
  && copyReasonOf(parseExamCopyLine(CL_OK)!, "ブレインの呼び出し失敗（接続の失敗）") === null && copyReasonOf(parseExamCopyLine(CL_OK)!, undefined) === null);

console.log("実物の順（止まり×3 → 写した通 → null の行）");
const rs = parseNullRows(["=== テスト「brain-exam-main-071fc21」 試行錯誤 ===", AB_EMPTY, AB_EMPTY, AB_EMPTY, NULL("x", "q074").replace(/^\[x\] /, ""), OK("x", "q016").replace(/^\[x\] /, "")].join("\n"));
t("rs1893 の形（写した通の行が無い旧の口）: 名前は 通が0（誤り none）・理由の行なしに沈まない", rs[0].reason === BRAIN_MSGS_EMPTY && rs[1].reason === null, JSON.stringify(rs));
const rs2 = parseNullRows(["=== テスト「a」", AB_EMPTY, AB_EMPTY, AB_EMPTY, CL_DRIFT, NULL("x", "q074").replace(/^\[x\] /, "")].join("\n"));
t("写した通の行がずれを言えば、名前は線のずれ", rs2[0].reason === "線のずれ（app の線が書いた線と違う・読む側）", String(rs2[0].reason));
const ln = parseNullRows([LANES, AB_EMPTY, `[YUMA3] ${examCopyLine({ id: "q8", rep: 1, copied: 0, head: 0, tail: 0, reusedHead: false, conv: "f7deb105", floor: null }).trim()}`, NULL("YUMA3", "q8"), NULL("YUMA2", "q7")].join("\n"));
t("レーン: 止まりは会話 id でレーンに結ぶ（YUMA3 は写す側・YUMA2 は通が0）", ln[0].reason === "写した通が0（写す側）" && ln[1].reason === BRAIN_MSGS_EMPTY, JSON.stringify(ln.map((r) => r.reason)));
t("名前の無い null は今まで通りの印", parseNullRows(NULL("x", "q9").replace(/^\[x\] /, ""))[0].reason === NULL_REASON_NONE);

console.log("実物の順（レーンの行 → === テスト「 の行）");
const real = parseNullRows([LANES, "=== テスト「brain-exam-y」 試行錯誤 ===", SCREEN_Y3, NULL("YUMA2", "q20"), NULL("YUMA3", "q21")].join("\n"));
t("区切りの後もレーンの名が残る: YUMA2 の null は網でない", real[0].brainNull && !real[0].screenStop, JSON.stringify(real[0]));
t("YUMA3 の null は網（出所）", real[1].screenStop && real[1].words.join() === "出所", JSON.stringify(real[1]));

const single = parseNullRows([LANES, "=== テスト「a」", OK("YUMA2", "q30"), "=== テスト「b」", SCREEN_Y2_NOWORD, "✕ q31#1 [x] ブレイン=- 正解=y 失敗: ブレインが null"].join("\n"));
t("レーンの行の無い区切り（1本の口）では前の名の表を消す", single[1].screenStop, JSON.stringify(single[1]));

console.log("答えが返った番は網でない（01/01 統括役 #2194・se1964-on の q353 の形）");
// 実物の順: 同じレーン（YUMA2）に brain_full の審査の語の行 → 答えが読めない abort が2つ（送り直しの後も同じ答え）→ null の行
const SCREEN_Y2_FULL = SCREEN_Y3.replace('"route":"brain_fresh"', '"route":"brain_full"').replace("f7deb105-f908-41ad-95e7-f13aafdfa032", "d040f80a-4fae-4fd0-abca-66eb2630906f");
const AB_JSON_END = AB_JSON.replace("max_tokens", "end_turn");
const ans = parseNullRows([LANES, "=== テスト「se」", SCREEN_Y2_FULL, AB_JSON_END, AB_JSON_END, NULL("YUMA2", "q353"), SCREEN_Y3, NULL("YUMA3", "q401"), SCREEN_Y3, FAIL_402, NULL("YUMA3", "q402")].join("\n"));
t("審査の語の行があっても答えが読めない番は網でない・名前は答えが読めない", ans[0].brainNull && !ans[0].screenStop && ans[0].reason === "ブレインの答えが読めない（stop_reason end_turn）" && ans[0].words.length === 0, JSON.stringify(ans[0]));
t("答えの abort の無い網の番は今まで通り網（q401・語 出所）", ans[1].screenStop && ans[1].words.join() === "出所" && ans[1].reason === null, JSON.stringify(ans[1]));
t("402 の止まりと網の語が両方ある番は今まで通り網を先に（見分けがつかない止まり）", ans[2].screenStop, JSON.stringify(ans[2]));
const laneErr = parseNullRows([LANES, "=== テスト「e」", SCREEN_Y3, AB_ERR, NULL("YUMA3", "q7")].join("\n"));
t("レーンに結ぶ止まりでも答えの返らない物（通が読めない）は今まで通り網を先に（答えが読めない時だけ網でない）", laneErr[0].screenStop && laneErr[0].reason === null, JSON.stringify(laneErr[0]));
const cross = parseNullRows([LANES, "=== テスト「x」", AB_JSON_END, SCREEN_Y3, NULL("YUMA3", "q5"), NULL("YUMA2", "q6")].join("\n"));
t("答えの abort は会話 id でレーンに結ぶ（別のレーンの網の番を網でなくしない）", cross[0].screenStop && !cross[1].screenStop && cross[1].reason === "ブレインの答えが読めない（stop_reason end_turn）", JSON.stringify(cross));
t("まとめ: 答えが読めない null は網の数に入らず、名前の数に入る", (() => { const s = summarizeNullRows("se-on", ans); return JSON.stringify(s).includes("ブレインの答えが読めない（stop_reason end_turn）"); })(), JSON.stringify(summarizeNullRows("se-on", ans)));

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
// 2026-12-29 W2（#2036 ③）: 古いファイルは開かない（3時間ごとの点検）
const old = new Date(Date.now() - 5 * 86_400_000);
utimesSync(join(dir, "r3-a.json"), old, old);
t("minMtimeMs より古い結果は数えない（無ければ今まで通り）", runExamNullWatch(dir, "2026-12-12", { minMtimeMs: Date.now() - 86_400_000 }).sum.labels.length === 0 && runExamNullWatch(dir, "2026-12-12").sum.labels.length === 1);

// 2026-12-29 W2（#2036 ③）: 実物 frs-2026-12-27（全部の記録の解き直し・レーン2本）の形。fr の形の回は今まで null の見張りに入っていなかった（null 3回が見えない）
console.log("全部の記録の解き直しの回（fr の形）");
const frs = [
  "レーン（EXAM_CONCURRENCY=2）: 2本 YUMA2（d040f80a・線 scripts/.replay-out/brain-exam-floor-frs-2026-12-27-yuma2.json）・YUMA3（f7deb105・線 scripts/.replay-out/brain-exam-floor-frs-2026-12-27-yuma3.json）",
  "=== テスト「brain-exam-frs-2026-12-27」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  "[brain-core] Haiku analysis failed: conv=d040f80a-4fae-4fd0-abca-66eb2630906f Connection error.",
  "[YUMA2] ✕ fr-261227-010#1 [全部の記録の解き直し] ブレイン=- 正解=AIX:estimate_sheet 失敗: ブレインが null",
  "[YUMA3] ○ fr-261227-003#1 [全部の記録の解き直し] 本質=返信 ブレイン=返信 正解=返信",
  "[brain-core] analyzeConversation abort: msgs fetch failed or empty d040f80a-4fae-4fd0-abca-66eb2630906f error: none",
  "[YUMA2] 写した通: fr-261227-009#1 30通（前半 29・後半 1）・ブレインに渡した会話 d040f80a・線 2026-12-20T01:00:00.000Z・app の線 2026-12-24T01:00:00.000Z（ずれ）",
  "[YUMA2] ✕ fr-261227-009#1 [全部の記録の解き直し] ブレイン=- 正解=2段 失敗: ブレインが null",
].join("\n");
const fr = parseNullRows(frs);
t("fr の形の回も読む（3回・null 2）", fr.length === 3 && fr.filter((x) => x.brainNull).length === 2, JSON.stringify(fr.map((x) => x.id)));
t("fr の null に名前（接続の失敗・線のずれ）", fr[0].reason === "ブレインの呼び出し失敗（接続の失敗）" && fr[2].reason === "線のずれ（app の線が書いた線と違う・読む側）", JSON.stringify(fr.map((x) => x.reason)));
t("fr の形の写した通の行も読む", parseExamCopyLine("[YUMA2] 写した通: fr-261227-009#1 30通（前半 29・後半 1）・ブレインに渡した会話 d040f80a・線 なし")?.id === "fr-261227-009");
t("回の行でない fr の字は読まない", parseNullRows("fr-261227-009#1 は null").length === 0);

// 2026-12-30 W2（#1918 (a)・統括役「null と取り違えの数えは下ごしらえを外して m・a・g だけ」）: 12/28 の rt-on-1228.out.log の形（係の頭→下ごしらえの回→次の回のレーンの行→外れの回）
console.log("下ごしらえの回は数えない（本物の外れの表の口の形）");
const rt = [
  "=== 2026-12-28T18:00:49.048Z npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --group=on --label=rt-on-1228 ===",
  "=== テスト「brain-exam-rt-on-1228-prep-on」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  NULL("YUMA2", "q001"), NULL("YUMA3", "q002"), SCREEN_Y3,
  "=== llm_usage_logs（route=script:brain-exam-rt-on-1228-prep-on・この回）: 196行 ===",
  LANES,
  "=== テスト「brain-exam-rt-on-1228-m」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  NULL("YUMA2", "q553"), OK("YUMA3", "q554"), SCREEN_Y3, NULL("YUMA3", "q555"),
  "=== テスト「brain-exam-x-prep2」 ===", NULL("YUMA2", "q9"),
  "=== 2026-12-28T20:00:00.000Z npx tsx scripts/brain-exam.ts --label=x ===", NULL("YUMA2", "q10"),
].join("\n");
const stAux = { aux: 0 };
const rtRows = parseNullRows(rt, undefined, stAux);
t("下ごしらえの回（-prep-on・依頼の -prep2）の行は数えない・外した数は stats に（3）", rtRows.map((x) => x.id).join(",") === "q553,q554,q555,q10" && stAux.aux === 3, JSON.stringify({ ids: rtRows.map((x) => x.id), aux: stAux.aux }));
t("下ごしらえの回の網の行は次の回に残らない・次の回のレーンの行（下ごしらえの回の後ろ）は効く", rtRows[0].screenStop === false && rtRows[2].screenStop === true && rtRows[2].words.includes("出所"), JSON.stringify(rtRows.map((x) => [x.id, x.screenStop])));
t("係の頭で下ごしらえの回が終わる（その後の行は数える）", rtRows[3].id === "q10" && rtRows[3].brainNull);
t("stats を渡さなくても同じ行", parseNullRows(rt).length === 4);
const auxSum = summarizeNight("2026-12-28", [{ ...summarizeNullRows("rt-on-1228", rtRows), aux: 3 }, summarizeNullRows("y", [])]);
t("晩のまとめに外した数（組の aux の和）", auxSum.aux === 3 && auxSum.nulls === 3, JSON.stringify({ aux: auxSum.aux, nulls: auxSum.nulls }));
t("1行に数えない回の行の数を出す（無い晩は前の字のまま）", nullWatchLine(auxSum).endsWith("｜数えない回（下ごしらえ・入力の下見）の行 3") && !nullWatchLine(night).includes("数えない回"), nullWatchLine(auxSum));
t("下ごしらえだけの晩は回した回なし＋外した数", nullWatchLine(summarizeNight("2026-12-28", [{ ...summarizeNullRows("p", []), aux: 2 }])) === "- 試験の null（2026-12-28 の晩）: 回した回なし｜数えない回（下ごしらえ・入力の下見）の行 2");
const dir2 = mkdtempSync(join(tmpdir(), "exam-null-watch-aux-"));
writeFileSync(join(dir2, "rt-on-1228.json"), JSON.stringify({ label: "rt-on-1228", at: "2026-12-28T19:16:54.041Z", verdict: "失敗あり（終わりの番号 1）" }));
writeFileSync(join(dir2, "rt-on-1228.out.log"), rt);
writeFileSync(join(dir2, "p-only.json"), JSON.stringify({ label: "p-only", at: "2026-12-28T19:00:00.000Z", verdict: "悪化0" }));
writeFileSync(join(dir2, "p-only.out.log"), ["=== テスト「brain-exam-p-only-prep」 ===", NULL("YUMA2", "q1")].join("\n"));
const r2 = runExamNullWatch(dir2, "2026-12-28");
t("晩の結果を読む: 組ごとの外した数・下ごしらえだけの組も数に出す", r2.sum.aux === 4 && r2.sum.nulls === 3 && r2.sum.labels.find((l) => l.label === "p-only")?.rows === 0 && r2.line.endsWith("の行 4"), JSON.stringify({ aux: r2.sum.aux, nulls: r2.sum.nulls, labels: r2.sum.labels.map((l) => [l.label, l.rows, l.aux]) }));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
