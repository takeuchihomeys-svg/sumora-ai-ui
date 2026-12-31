// 積む時点の点検（exam-preflight）と材料の欄の穴（exam-material-gaps）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-preflight.test.ts（全 PASS で exit 0）
import { preflightAdd, preflightOn, splitToCap, unsolvableFromObs, stoppedForBaseIds, type PreflightInput, parseRowMark, brainNullNeverSolved, parseRowMarksText, auxSectionOf, screenRouteOf, screenRoutes, skipBrainNullOn, type RowMark, skipEmployeeOn, employeeIdsOf, cmdEmployeeSkipOf, cmdWithOnly, cmdZeroProblemRuns, cmdVerdictWithZero } from "../exam-preflight";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { materialGapsOf } from "../exam-material-gaps";
import { weaknessHitsFromMisses } from "../exam-miss-stage";
import { splitWorse, samePathAll } from "../exam-conductor-core";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const base: PreflightInput = { runner: "brain-exam", cwd: "C:/w/exam-night", hasEnvFile: true, fallbackCwd: null, ids: ["q1", "q2", "q3"], guards: ["q3"], planUsd: 0.5, capUsd: 0.8, reps: { q1: 2, q2: 2, q3: 1 }, unitUsd: 0.035, unsolvable: {} };

// 今の流れを壊さない: 普通の依頼（鍵あり・上限内・解ける問題・守りあり）は積む・知らせも無い
{
  const r = preflightAdd(base);
  ok("普通の依頼は積む", r.go && !r.blocks.length && !r.warns.length, JSON.stringify(r));
  ok("点検は既定 on・off で止める", preflightOn({}) && !preflightOn({ EXAM_ADD_PREFLIGHT: "off" }));
  ok("tsc・tsc-remote は点検しない", preflightAdd({ ...base, runner: "tsc-remote", hasEnvFile: false }).go);
  ok("掘り（--dig）は比べの数と守りを見ない", preflightAdd({ ...base, ids: ["q1"], guards: [], dig: true }).go && !preflightAdd({ ...base, ids: ["q1"], guards: [], dig: true }).warns.length);
  ok("1問だけの依頼（守りなし）は数の線で止めない", preflightAdd({ ...base, ids: ["q1"], guards: [] }).go);
}
// ① 鍵が無い → 積まない・exam-night に替える案
{
  const r = preflightAdd({ ...base, hasEnvFile: false, fallbackCwd: "C:/w/exam-night" });
  ok("鍵が無いと積まない", !r.go && /\.env\.local/.test(r.blocks[0]));
  ok("替える案に exam-night", r.hints.some((h) => h.includes("--cwd=C:/w/exam-night")));
  ok("cmd の依頼も鍵を見る", !preflightAdd({ ...base, runner: "cmd", hasEnvFile: false }).go);
}
// ② 前も今も解けない問題 → 積まない・外した --only の案
{
  const r = preflightAdd({ ...base, unsolvable: { q2: "申込の門で外れた" } });
  ok("解けない問題は外して積む（まるごと止めない）", r.go && r.drop.join(",") === "q2" && r.warns.some((w) => w.includes("q2")));
  ok("比べられる問題を返す", r.comparable.join(",") === "q1,q3");
}
{
  const r = preflightAdd({ ...base, neverPassed: { q1: "直近の記録 4回とも不合格" } });
  ok("一度も合格していない問題は積むが知らせる（直す狙いの問題を止めない）", r.go && r.warns.some((w) => w.includes("q1")));
}
// ③ 比べられる問題が少ない
{
  const r = preflightAdd({ ...base, ids: ["q1", "q2"], guards: [], unsolvable: { q1: "x", q2: "y" } });
  ok("両方で解ける問題が0なら積まない", !r.go && r.blocks.some((b) => b.includes("比べた問題が少なく")));
}
// ④ 上限を超える → 分け方と上限の案
{
  const r = preflightAdd({ ...base, planUsd: 0.91, capUsd: 0.8 });
  ok("上限を超えると積まない", !r.go && r.blocks.some((b) => b.includes("$0.91")));
  ok("上限の案（切り上げ）", r.hints.some((h) => h.includes("--cap-usd=1.0")));
  ok("揺れる問題の案", r.hints.some((h) => h.includes("q1×2")));
  const parts = splitToCap(["a", "b", "c", "d"], { a: 4, b: 4, c: 1, d: 1 }, 0.035, 0.3);
  ok("上限に入る分け方（安い順に詰める）", parts.length === 3 && parts[0].join(",") === "c,d" && parts.flat().length === 4, JSON.stringify(parts));
  ok("上限が無い依頼は上限を見ない", preflightAdd({ ...base, planUsd: 9, capUsd: null }).go);
}
// ⑤ 守りが無い → 積むが知らせる
{
  const r = preflightAdd({ ...base, guards: [] });
  ok("守りが無いのは積んで知らせる", r.go && r.warns.some((w) => w.includes("守り")));
}
// 揺れの記録から解けない問題
{
  ok("4回とも不合格は解けない", unsolvableFromObs([{ sig: "AIX:x|✕" }, { sig: "AIX:x|✕" }, { sig: "返信|✕" }, { sig: "返信|✕" }]) !== null);
  ok("1回でも合格なら解ける", unsolvableFromObs([{ sig: "AIX:x|✕" }, { sig: "AIX:x|○" }, { sig: "返信|✕" }, { sig: "返信|✕" }]) === null);
  ok("記録が少なければ決めない", unsolvableFromObs([{ sig: "返信|✕" }]) === null);
}
// 夜の基準に入れる: 流す前に止まった依頼の問題
{
  const now = Date.parse("2026-11-15T12:00:00Z");
  const ids = stoppedForBaseIds([
    { label: "a", verdict: "流す前に止めた: 前を作る分 $0.6 が上限", at: "2026-11-15T01:00:00Z", only: "q1,q2" },
    { label: "b", verdict: "悪化0", at: "2026-11-15T01:00:00Z", only: "q9" },
    { label: "c", verdict: "流す前に止めた: x", at: "2026-11-10T01:00:00Z", only: "q8" },
  ], { nowMs: now });
  ok("止まった依頼（直近2日）の問題だけ", ids.join(",") === "q1,q2", ids.join(","));
}
// 材料の欄の穴
{
  const g = materialGapsOf([
    { id: "q1", ledger: { inserted: { aix_usage_logs: 18, sent_properties: 0 }, errors: [] }, brain: { turn_contract: { asks: [{ kind: "question", about: "cost", basis: "none", route: "reply" }, { kind: "feeling", about: "x", basis: "conversation", route: "reply" }] } }, inputDiff: { firstChanged: "brain_full" } },
  ], { id: "q1", ledger: { aix_usage_logs: new Array(18).fill({}), sent_properties: [{}, {}] } });
  ok("台帳の写しの不足", g.some((x) => x === "台帳の写しが足りない: sent_properties 0/2"), JSON.stringify(g));
  ok("答えの出所なし", g.some((x) => x.startsWith("答えの出所が無い: question・cost")));
  ok("出所のある依頼は数えない", !g.some((x) => x.includes("feeling")));
  ok("最初に入力が違った呼び出し", g.some((x) => x.includes("brain_full")));
  ok("お客様の文（quote）は入れない", !JSON.stringify(g).includes("quote"));
  const g2 = materialGapsOf([{ id: "q1" }, { id: "q1", ledger: { inserted: {}, errors: [{}] } }], null);
  ok("回が2つ以上なら回の数を付ける", g2.length === 1 && g2[0].includes("（1/2回）"), JSON.stringify(g2));
  const hits = weaknessHitsFromMisses("lab", [{ id: "q1", n: 2, stage: "two_stage", markers: ["two-stage:check"], line: "x", reps: [1] }], { gapsOf: () => ["台帳の写しが足りない: sent_properties 0/2"] });
  ok("弱い所の台帳の行に材料の穴を問題ごとに", hits.length === 1 && JSON.stringify(hits[0].evidence.material_gaps) === JSON.stringify({ q1: ["台帳の写しが足りない: sent_properties 0/2"] }), JSON.stringify(hits));
  const hits0 = weaknessHitsFromMisses("lab", [{ id: "q1", n: 2, stage: "two_stage", markers: ["two-stage:check"], line: "x", reps: [1] }], {});
  ok("穴が無い・gapsOf が無い時は今まで通り（material_gaps を付けない）", hits0.length === 1 && hits0[0].evidence.material_gaps === undefined);
}
// 揺れる問題で道が同じなら判定の揺れ（穴4）
{
  const row = (id: string, rep: number, pass: boolean, code: string) => ({ id, rep, score: { pass }, path: { code } });
  const base = [row("q1", 1, true, "AIX:x"), row("q1", 2, true, "AIX:x"), row("q1", 3, true, "AIX:x"), row("q1", 4, true, "AIX:x")];
  const cur = [row("q1", 1, false, "AIX:x"), row("q1", 2, false, "AIX:x"), row("q1", 3, false, "AIX:x"), row("q1", 4, true, "AIX:x")];
  const w = splitWorse(cur, base, new Set(["q1"]));
  ok("揺れる問題で道が全部同じ＝判定の揺れ（確かな悪化にしない）", w.sure.length === 0 && w.flake.length === 1 && w.flake[0].why.includes("道は前も今も同じ"), JSON.stringify(w));
  const cur2 = cur.map((r, k) => (k < 3 ? { ...r, path: { code: "返信" } } : r));
  ok("道が変わったら今まで通り確かな悪化", splitWorse(cur2, base, new Set(["q1"])).sure.length === 1);
  ok("揺れない問題は今まで通り確かな悪化", splitWorse(cur, base, new Set()).sure.length === 1);
  process.env.EXAM_WORSE_PATH_SAME = "off";
  ok("止めると今まで通り", splitWorse(cur, base, new Set(["q1"])).sure.length === 1);
  delete process.env.EXAM_WORSE_PATH_SAME;
  ok("道の記録が無い回があれば同じと言い切らない", !samePathAll("q1", [{ id: "q1", rep: 1 }], base));
}
// 2026-12-09 作業員L2代目（統括役 13:12 ③）: ブレインが null で一度も解けていない問題
{
  ok("null: 行を読む（レーン無し）", JSON.stringify(parseRowMark("✕ q097#1 [AIXの種類] ブレイン=- 正解=AIX:meeting_place 失敗: ブレインが null")) === JSON.stringify({ id: "q097", pass: false, brainNull: true }));
  ok("null: 行を読む（レーン付き・合格）", JSON.stringify(parseRowMark("[YUMA4] ○ q150#2 [返信かAIXか] ブレイン=返信 正解=返信")) === JSON.stringify({ id: "q150", pass: true, brainNull: false }));
  ok("null: 外れだが null でない行", parseRowMark("✕ q071#1 [道] ブレイン=返信 正解=AIX")?.brainNull === false);
  ok("null: 回の番号の直後に【】が付く行も読む（12/09 areaunread-p2 の q326）", parseRowMark("○ q326#1【brain_full から違う】 [一般的な事を保留しない] 本質=返信 ブレイン=返信 正解=返信")?.pass === true && parseRowMark("✕ q204#1【brain_full から違う】 [帳面] ブレイン=2段:check 正解=AIX")?.id === "q204");
  ok("null: 合わない行は読まない", parseRowMark("  違った段 判定: q137#1,q097#1") === null && parseRowMark("") === null);
  ok("null: スイッチは既定 off", !skipBrainNullOn({}) && skipBrainNullOn({ EXAM_ADD_SKIP_BRAIN_NULL: "on" }));
  const mk = (id: string, pass: boolean, brainNull: boolean, label: string, atMs: number): RowMark => ({ id, pass, brainNull, label, atMs });
  const m: RowMark[] = [mk("q097", false, true, "a", 1), mk("q097", false, true, "b", 2), mk("q150", false, true, "a", 1), mk("q150", false, true, "a", 2), mk("q113", false, true, "a", 1), mk("q113", true, false, "b", 3), mk("q072", false, true, "c", 1)];
  const r = brainNullNeverSolved(m, ["q097", "q150", "q113", "q072", "q999"]);
  ok("null: 2本の依頼で null・合格なし → 外す", !!r.q097 && r.q097.includes("null 2回"), JSON.stringify(r));
  ok("null: 1本の依頼の中の前と今の2回も数える", !!r.q150 && r.q150.includes("1本の依頼"));
  ok("null: 一度でも合格があれば外さない", !r.q113);
  ok("null: 1回だけ・記録なしは外さない", !r.q072 && !r.q999);
  ok("null: null が半分未満（ほかは null でない外れ）は外さない", !brainNullNeverSolved([mk("q1", false, true, "a", 1), mk("q1", false, true, "b", 2), mk("q1", false, false, "c", 3), mk("q1", false, false, "d", 4), mk("q1", false, false, "e", 5)], ["q1"]).q1);
  ok("null: 新しい順 8件だけ見る（古い合格は効かない）", !!brainNullNeverSolved([mk("q1", true, false, "z", 0), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => mk("q1", false, true, `l${i}`, i))], ["q1"]).q1);
  // 網で止まった null（審査の事情 → brain_full が Claude へ → deepseek-all で止まる）は数えない
  const alt = (conv: string) => `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_full","to":"deepseek","category":"x","conversationId":"${conv}-0000-0000-0000-000000000000"}`;
  const one = ["=== テスト「brain-exam-main」 ===", alt("d040f80a"), "✕ q097#1 [種類] ブレイン=- 正解=AIX 失敗: ブレインが null", "✕ q113#1 [種類] ブレイン=- 正解=返信 失敗: ブレインが null", "=== テスト「brain-exam-x」 ===", alt("d040f80a"), "✕ q097#1 [種類] ブレイン=- 正解=AIX 失敗: ブレインが null"].join("\r\n");
  const r1 = parseRowMarksText(one);
  ok("網: レーン1本の口で網の後の null は網の null・網の無い null はその他", r1.length === 3 && r1[0].screenStop && !r1[1].screenStop && r1[2].screenStop, JSON.stringify(r1));
  const multi = ["レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）・YUMA4（40f0db25・線 b）", alt("40f0db25"), "[YUMA2] ✕ q150#1 [x] ブレイン=- 正解=y 失敗: ブレインが null", "[YUMA4] ✕ q097#1 [x] ブレイン=- 正解=y 失敗: ブレインが null", "[YUMA4] ✕ q098#1 [x] ブレイン=- 正解=y 失敗: ブレインが null"].join("\n");
  const r2 = parseRowMarksText(multi);
  ok("網: レーンごとに見る（別のレーンの網は付けない・付けた後は消す）", !r2[0].screenStop && r2[1].screenStop && !r2[2].screenStop, JSON.stringify(r2));
  // 2026-12-12 作業員R3: 実物の口は「レーン（」の行 → 「=== テスト「」の行の順。区切りで名の表を消すと1本扱いに落ち、別のレーンの網で付け違えた
  const realOrder = parseRowMarksText(["レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）・YUMA4（40f0db25・線 b）", "=== テスト「brain-exam-x」 試行錯誤 ===", alt("40f0db25"), "[YUMA2] ✕ q150#1 [x] ブレイン=- 正解=y 失敗: ブレインが null", "[YUMA4] ✕ q097#1 [x] ブレイン=- 正解=y 失敗: ブレインが null"].join("\n"));
  ok("網: 実物の順（レーン → 区切り）でもレーンごとに見る（YUMA4 の網を YUMA2 に付けない）", !realOrder[0].screenStop && realOrder[1].screenStop, JSON.stringify(realOrder));
  const thenSingle = parseRowMarksText(["レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）", "=== テスト「a」", "[YUMA2] ○ q1#1 [x] ブレイン=返信 正解=返信", "=== テスト「b」", alt("d040f80a"), "✕ q2#1 [x] ブレイン=- 正解=y 失敗: ブレインが null"].join("\n"));
  ok("網: レーンの行の無い区切り（1本の口）では前の名の表を消す", thenSingle[1].screenStop, JSON.stringify(thenSingle));
  const sm = (id: string, screenStop: boolean, label: string, atMs: number): RowMark => ({ id, pass: false, brainNull: true, label, atMs, screenStop });
  ok("網: 網の null だけの問題は外さない", !brainNullNeverSolved([sm("q1", true, "a", 1), sm("q1", true, "b", 2)], ["q1"]).q1);
  ok("網: その他の null が2回あれば外す（網の null は数に入れない）", (brainNullNeverSolved([sm("q1", true, "a", 1), sm("q1", false, "b", 2), sm("q1", false, "c", 3)], ["q1"]).q1 ?? "").includes("null 2回"));
  // 2026-12-10 作業員C: brain_fresh の網（材料の欄の「出所」）も網の null。12/09 晩の c-time-map-trio p1 の口と同じ形
  const fresh = (conv: string) => `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_fresh","to":"deepseek","category":"前科","conversationId":"${conv}-4fae-4fd0-abca-66eb2630906f","at":{"category":"前科","word":"出所","msgIndex":0,"role":"user","head":"【今の番（材料）】"}}`;
  const desk = (conv: string) => `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"aix_desk_consult","to":"deepseek","category":"前科","conversationId":"${conv}-4fae-4fd0-abca-66eb2630906f"}`;
  const r3 = parseRowMarksText(["レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）・YUMA5（a7ac4c90・線 b）", fresh("a7ac4c90"), desk("d040f80a"), "[YUMA5] ✕ q083#1 [主語の抜け] ブレイン=- 正解=AIX:property_check_result|2段:check 失敗: ブレインが null", "[YUMA2] ✕ q039#1【brain_full から違う】 [x] ブレイン=- 正解=y 失敗: ブレインが null"].join("\n"));
  ok("網: brain_fresh の網の後の null は網の null・aix_desk_consult は数えない", r3[0].screenStop && !r3[1].screenStop, JSON.stringify(r3));
  ok("網: 名札の既定は brain_full と brain_fresh・EXAM_SCREEN_ROUTES で戻せる", screenRoutes({}).join(",") === "brain_full,brain_fresh" && screenRoutes({ EXAM_SCREEN_ROUTES: "brain_full" }).join(",") === "brain_full" && screenRouteOf(fresh("x"), ["brain_full"]) === null);
  // 2026-12-09 作業員L2代目（統括役 14:27）: 正解が従業員の番の問題（守りの q187 が3本で回らず分母にだけ入った）
  // 2026-12-24 作業員W2（#1606 の空振り・害0）: 既定 on・=off で止める
  ok("従業員の番: スイッチは既定 on・=off で止まる", skipEmployeeOn({}) && !skipEmployeeOn({ EXAM_ADD_SKIP_EMPLOYEE: "off" }) && skipEmployeeOn({ EXAM_ADD_SKIP_EMPLOYEE: "on" }));
  ok("従業員の番: writer:employee だけを拾う", [...employeeIdsOf([{ id: "q187", writer: "employee" }, { id: "q188", writer: "takeuchi" }, { id: "q189" }])].join(",") === "q187");
  // 2026-12-30 W2（#1918 (a)・統括役「null と取り違えの数えは下ごしらえを外して m・a・g だけ」）: 比べる脚でない回（下ごしらえ・入力の下見）の行は数えない
  ok("回の頭: 下ごしらえ（-prep-on・-prep-main・依頼の -prep・-prep2）と入力の下見（-probe-off・-probe-on）は比べる脚でない",
    ["rt-on-1228-prep-on", "rt-main-1228-prep-main", "c1943-prep", "c1943-prep2", "x-probe-off", "x-probe-on"].every((n) => auxSectionOf(`=== テスト「brain-exam-${n}」 試行錯誤 ===`) === true));
  ok("回の頭: 表の回（-m・-a・-g）と普通の依頼・brain-exam でない回は脚", ["rt-on-1228-m", "rt-on-1228-a", "rt-main-1228-g", "frs-2026-12-29", "rsn2-probe-off-1230"].every((n) => auxSectionOf(`=== テスト「brain-exam-${n}」 ===`) === false)
    && auxSectionOf("=== テスト「a」") === false);
  ok("回の頭: 係の頭（=== <時刻>）は回の外・ほかの行は今の回のまま（null）", auxSectionOf("=== 2026-12-28T18:00:49.048Z npx tsx scripts/realmiss-table-run.ts --group=on ===") === false
    && auxSectionOf("=== llm_usage_logs（route=script:brain-exam-rt-on-1228-prep-on・この回）: 196行 ===") === null && auxSectionOf("レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）") === null && auxSectionOf("✕ q1#1 失敗: ブレインが null") === null);
  const NUL = (lane: string, q: string) => `[${lane}] ✕ ${q}#1 [x] ブレイン=- 正解=y 失敗: ブレインが null`;
  const rtLog = [
    "=== 2026-12-28T18:00:49.048Z npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --group=on --label=rt-on-1228 ===",
    "=== テスト「brain-exam-rt-on-1228-prep-on」 試行錯誤 ===", NUL("YUMA2", "q001"), alt("40f0db25"), NUL("YUMA4", "q002"),
    "レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）・YUMA4（40f0db25・線 b）",
    "=== テスト「brain-exam-rt-on-1228-m」 試行錯誤 ===", NUL("YUMA4", "q553"), alt("40f0db25"), NUL("YUMA2", "q554"), NUL("YUMA4", "q555"),
    "=== テスト「brain-exam-rt-on-1228-prep-main」 ===", NUL("YUMA2", "q003"),
    "=== 2026-12-28T20:00:00.000Z npx tsx scripts/brain-exam.ts --label=y ===", NUL("YUMA2", "q010"),
  ].join("\n");
  const st = { aux: 0 };
  const rm = parseRowMarksText(rtLog, st);
  ok("下ごしらえの回の行は数えない・外した数は stats に（12/28 の口の形）", rm.map((x) => x.id).join(",") === "q553,q554,q555,q010" && st.aux === 3, JSON.stringify({ ids: rm.map((x) => x.id), aux: st.aux }));
  ok("下ごしらえの回の網は次の回に残らない・下ごしらえの回の後ろのレーンの行は次の回に効く", !rm[0].screenStop && !rm[1].screenStop && rm[2].screenStop, JSON.stringify(rm));
  ok("係の頭の後は数える・stats を渡さなくても同じ", rm[3].id === "q010" && parseRowMarksText(rtLog).length === 4);
}
{
  // 2026-12-31 統括役（台帳 #2173）: 係の cmd の brain-exam も従業員の番を積む前に見る・0問で終わった回を「流し終えた」にしない（12/31 の口の形）
  const emp = new Set(["q501", "q502"]);
  const all = cmdEmployeeSkipOf(["scripts/brain-exam.ts", "--only=q501,q502", "--label=x"], ["q501", "q502"], emp);
  ok("cmd の --only が全部従業員の番＝積まない（all）", all.all && all.hit.join(",") === "q501,q502", JSON.stringify(all));
  const part = cmdEmployeeSkipOf(["scripts/brain-exam.ts", "--only=q501,q010"], ["q501", "q010"], emp);
  ok("一部だけ＝知らせだけ（all でない・当たりは q501）", !part.all && part.hit.join(",") === "q501", JSON.stringify(part));
  const inc = cmdEmployeeSkipOf(["scripts/brain-exam.ts", "--only=q501,q502", "--include-employee"], ["q501", "q502"], emp);
  ok("--include-employee があれば見ない（brain-exam が回す）", !inc.all && inc.hit.length === 0, JSON.stringify(inc));
  ok("問題が空なら all にしない", !cmdEmployeeSkipOf(["scripts/brain-exam.ts"], [], emp).all);
  // 一部なら --only から外して積む（cmdWithOnly）
  ok("--only を残りの問題に書き換える（前後の引数はそのまま）", cmdWithOnly("scripts/brain-exam.ts --only=q501,q010 --label=x", ["q010"]) === "scripts/brain-exam.ts --only=q010 --label=x");
  ok("--only が最後でも書き換える", cmdWithOnly("scripts/brain-exam.ts --label=x --only=q501,q010,q011", ["q010", "q011"]) === "scripts/brain-exam.ts --label=x --only=q010,q011");
  ok("引用符つき・2か所・残りが空は書き換えない（null）", cmdWithOnly(`scripts/brain-exam.ts --only="q501,q010"`, ["q010"]) === null && cmdWithOnly("scripts/brain-exam.ts --only=q501 --only=q010", ["q010"]) === null && cmdWithOnly("scripts/brain-exam.ts --only=q501", []) === null);
  ok("--only の無い字・似た名前の引数は書き換えない", cmdWithOnly("scripts/brain-exam.ts --label=x", ["q010"]) === null && cmdWithOnly("scripts/brain-exam.ts --only-kind=a", ["q010"]) === null);
  const log0 = ["=== 2026-12-31T05:00:00.000Z npx tsx --env-file=.env.local scripts/brain-exam.ts --only=q501 --label=shd-off ===", "回す前の確かめ: 0問・合計 0回（ブレイン 1回／回）・見込み 約 $0.00（DeepSeek・1回 $0.03 の目安）"].join("\n");
  const z0 = cmdZeroProblemRuns(log0);
  ok("口の 0問の回を数える（12/31 の形）", z0.zero === 1 && z0.runs === 1, JSON.stringify(z0));
  const DONE = "流し終えた（採点は依頼者）";
  ok("全部 0問＝「0問（…）」に変える", /^0問（/.test(cmdVerdictWithZero(DONE, z0)), cmdVerdictWithZero(DONE, z0));
  const z2 = cmdZeroProblemRuns(log0 + "\n回す前の確かめ: 3問・合計 6回（ブレイン 1回／回）・見込み 約 $0.18（DeepSeek・1回 $0.03 の目安）");
  ok("一部 0問＝判定の後ろに数を足す", z2.zero === 1 && z2.runs === 2 && cmdVerdictWithZero(DONE, z2) === `${DONE}・うち brain-exam の 0問の回 1/2本`, cmdVerdictWithZero(DONE, z2));
  ok("0問の無い口・brain-exam でない口は変えない", cmdVerdictWithZero(DONE, cmdZeroProblemRuns("回す前の確かめ: 3問・合計 3回")) === DONE && cmdVerdictWithZero(DONE, cmdZeroProblemRuns("exam-aix-text の口")) === DONE);
  ok("10問を 0問と取り違えない", cmdZeroProblemRuns("回す前の確かめ: 10問・合計 10回").zero === 0);
  // 係につながっているか（正本 exam-conductor.ts の字で見る）
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  ok("exam-conductor の cmd の積む前に従業員の番の関所がある", /cmdEmployeeSkipOf\(a, ids, employeeIdsOf\(spec\)\)/.test(src) && /if \(sk\.all\) throw new Error\(`積まない:/.test(src));
  ok("exam-conductor の係の cmd の判定に 0問の数えがある", /verdict = cmdVerdictWithZero\(verdict, cmdZeroProblemRuns\(runText\)\)/.test(src));
  ok("exam-conductor の cmd の積む前に、一部なら --only から外す（依頼の字を書き換える）", /next = cmdWithOnly\(c, kept\)/.test(src) && /if \(next\) \{ cmds\[ci\] = next; ids\.splice\(0, ids\.length, \.\.\.kept\); \}/.test(src));
}
console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
