// scripts/lib/__tests__/llm-test-children.test.ts — #1800: 前（main）を作る子の env の組み立て・親と子の印・子の呼び出しを親の報告に入れる・1場面で2回の数え
// 実行: npx tsx scripts/lib/__tests__/llm-test-children.test.ts（倉庫の根から・LLM も DB も使わない・作り物の値だけ。全 ok で exit 0）
//
// 2026-12-26 作業員W1（台帳 #1800・統括役「親の報告の費用と回数に、前を作る子の呼び出しも入れる（12/20 は親が $0.002・子の Claude $0.27 が出なかった）。
//   前と今の両方で Claude が走るなら、1場面で2回と数えて報告に出す」）。止める物:
//   ① 前を作る子の env: 許し（LLM_TEST_ALLOW_CLAUDE）と鍵は受け継ぐ（残す決め）・依頼のスイッチは既定に戻る・親の印（LLM_USAGE_RUN）が渡る
//   ② 印の名前は試験の指紋・構成の hash・録音の鍵に入らない（毎回違う値でも前の取り置きが変わらない）。悪い名前（LLM_TEST_…）なら入る事も固定
//   ③ 置き場（書く・読む・消す・古い物の掃除）と悪い入力（壊れたファイル・別の親・形の違う印・パスにならない値）
//   ④ 報告: 12/20 の型（親 0・子 Claude 1）が「この依頼の LLM（今＋子）」に出る・両方で Claude なら1場面2回・3回以上は ⚠・場面の分からない側
//   ⑤ 係（exam-conductor の summarize）が足す形の行を作らない（子の分を2回数えない）
//   ⑥ 包みの形: 印は読んだ時点（入口より前）・包みの入る順（バッチ→絵文字→記録→route→別クラウド→録音→偽の鍵→置き場）・古い app/lib でも落ちない読み方
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RUN_ENV, CHILDREN_DIR, isRunId, runLinkOf, writeChildLink, readChildLinks, flattenLinks, clearChildLinks, pruneChildLinks, scenesOfCassette, claudeScenePlan, familyReportLines, sideLine,
  type ChildLink, type SideUsage,
} from "../llm-test-children";
import { FP_EXCLUDE_RE, envFingerprintOf, defaultEnvOf, isFpName } from "../exam-env-fp";
import { EXAM_ENV_RE, examConfig, configHash } from "../brain-exam-baseline";
import { transportFpOf } from "../llm-cassette";

let pass = 0, ng = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { ng++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const FAKE_KEY = "sk-ant-unit-test-fake-0002"; // 作り物
const side = (o: Partial<SideUsage> & Pick<SideUsage, "who" | "label">): SideUsage => ({ rows: 1, claudeCalls: 0, claudeUsd: 0, altCalls: 0, altUsd: 0, openaiCalls: 0, openaiUsd: 0, blocked: 0, claudeAllowed: 0, claudeLeak: 0, scenes: null, ...o });

function main() {
  console.log("── ① 前（main）を作る子の env（brain-exam の prepareMainBaseline と同じ defaultEnvOf）");
  const parentEnv: Record<string, string | undefined> = { LLM_TEST_MODE: "deepseek-all", LLM_TEST_ALLOW_CLAUDE: "brain_full", ANTHROPIC_API_KEY: FAKE_KEY, REPLY_UNIT_TEST_SWITCH: "on", PATH: "x" };
  const P = runLinkOf(parentEnv, 4100, Date.UTC(2026, 11, 20, 13, 0, 0));
  t("親の印は形どおり・親は無い（係から起こされた最初の回）", isRunId(P.self) && P.parent === null && parentEnv[RUN_ENV] === P.self, P.self);
  const fp = envFingerprintOf(parentEnv, {}, new Map());
  t("依頼のスイッチは指紋に入る（前は既定に戻す物）・印は入らない", fp.pairs.some(([k]) => k === "REPLY_UNIT_TEST_SWITCH") && !fp.pairs.some(([k]) => k === RUN_ENV), fp.text);
  const childEnv = defaultEnvOf(parentEnv, fp, {});
  t("子: 依頼のスイッチは既定に戻る（前＝本番の構成）", childEnv.REPLY_UNIT_TEST_SWITCH === undefined);
  t("子: 許し（LLM_TEST_ALLOW_CLAUDE）は受け継ぐ＝前と今で同じ道（残す決め・費用は親の報告に出す）", childEnv.LLM_TEST_ALLOW_CLAUDE === "brain_full" && childEnv.LLM_TEST_MODE === "deepseek-all");
  t("子: 鍵は本物のまま受け継ぐ（子の入口が偽の値に差し替え・本物は包みの中の控えへ）", childEnv.ANTHROPIC_API_KEY === FAKE_KEY);
  t("子: 親の印が渡る", childEnv[RUN_ENV] === P.self);
  const C = runLinkOf(childEnv, 4200, Date.UTC(2026, 11, 20, 13, 0, 5));
  t("子は親の印を親として持ち、自分の印に置き換える（孫に渡す）", C.parent === P.self && childEnv[RUN_ENV] === C.self && C.self !== P.self);
  t("同じ process で読み直した値（同じ pid）は親にしない", runLinkOf({ [RUN_ENV]: "4300-abcdef" }, 4300, 1).parent === null);
  t("悪い入力: パスになる値・形の違う値・空は親にしない", runLinkOf({ [RUN_ENV]: "../../etc" }, 1, 1).parent === null && runLinkOf({ [RUN_ENV]: "abc" }, 1, 1).parent === null && runLinkOf({ [RUN_ENV]: "" }, 1, 1).parent === null && runLinkOf({ [RUN_ENV]: "12-ab/cd" }, 1, 1).parent === null);

  console.log("── ② 印の名前は試験の指紋・構成の hash・録音の鍵に入らない");
  {
    t("指紋の外（FP_EXCLUDE_RE・isFpName）", FP_EXCLUDE_RE.test(RUN_ENV) && !isFpName(RUN_ENV, new Map()));
    t("指紋: 印だけ違う env は指紋が空", envFingerprintOf({ [RUN_ENV]: "1-aaaa" }, {}, new Map()).hash === "");
    const h0 = configHash(examConfig({}, {}));
    t("構成の hash の外（EXAM_ENV_RE）＝印が毎回違っても前の取り置きは同じ", !EXAM_ENV_RE.test(RUN_ENV) && configHash(examConfig({ [RUN_ENV]: "1-aaaa" }, {})) === h0 && configHash(examConfig({ [RUN_ENV]: "2-bbbb" }, {})) === h0);
    t("録音の鍵の外（transportFpOf）", transportFpOf({ [RUN_ENV]: "1-aaaa" }, {}) === "");
    t("悪い名前なら入る（LLM_TEST_… は構成の hash に入る＝名前を LLM_TEST_ に変えない）", EXAM_ENV_RE.test("LLM_TEST_RUN_ID") && configHash(examConfig({ LLM_TEST_RUN_ID: "1" }, {})) !== h0);
  }

  console.log("── ③ 置き場");
  const root = mkdtempSync(join(tmpdir(), "llm-test-children-"));
  try {
    const link: ChildLink = { v: 1, parent: P.self, self: C.self, pid: 4200, route: "script:brain-exam-main-aaaaaaa-bbbbbbbbbb-rzzzz", name: "brain-exam-main-aaaaaaa-bbbbbbbbbb-rzzzz", kind: "baseline", run: "deepseek-all", t0: "2026-12-20T13:00:06.000Z", marks: true };
    t("子が書ける", writeChildLink(root, link));
    let got = readChildLinks(root, P.self);
    t("親が読める（route・種類・開始・印の版）", got.length === 1 && got[0].route === link.route && got[0].kind === "baseline" && got[0].t0 === link.t0 && got[0].marks === true);
    t("別の親の印では読めない", readChildLinks(root, "9999-zzzz").length === 0);
    // 終わりの書き直し（場面と孫）
    const gc: ChildLink = { v: 1, parent: C.self, self: "4300-grand1", pid: 4300, route: "script:brain-exam-sel-x", name: "brain-exam-sel-x", kind: "child", run: "deepseek-all", t0: "2026-12-20T13:00:07.000Z" };
    t("終わりの書き直し（場面・孫）", writeChildLink(root, { ...link, end: "2026-12-20T13:05:00.000Z", scenes: { q653: [1] }, kids: [gc] }));
    got = readChildLinks(root, P.self);
    t("書き直した物を読む（1件のまま・場面・孫）", got.length === 1 && JSON.stringify(got[0].scenes) === JSON.stringify({ q653: [1] }) && (got[0].kids ?? []).length === 1 && got[0].end === "2026-12-20T13:05:00.000Z");
    t("孫も1列に（親が数える順）", flattenLinks(got).map((l) => l.route).join(",") === `${link.route},${gc.route}`);
    // 悪い入力
    const dir = join(root, CHILDREN_DIR, P.self);
    writeFileSync(join(dir, "4500-broken.json"), "{ 書きかけ");
    writeFileSync(join(dir, "4600-other.json"), JSON.stringify({ ...link, self: "4600-other1", parent: "1111-xxxx" }));
    writeFileSync(join(dir, "4700-noscript.json"), JSON.stringify({ ...link, self: "4700-nosc01", route: "/api/generate-reply" }));
    writeFileSync(join(dir, "4800-badkid.json"), JSON.stringify({ ...link, self: "4800-badkid", kids: [{ ...gc, parent: "2222-yyyy" }] }));
    writeFileSync(join(dir, "4900-badt0.json"), JSON.stringify({ ...link, self: "4900-badt01", t0: "いつか" }));
    got = readChildLinks(root, P.self);
    t("壊れたファイル・別の親・script: でない route・読めない時刻は読まない", got.length === 2 && !got.some((l) => ["4600-other1", "4700-nosc01", "4900-badt01"].includes(l.self)), got.map((l) => l.self).join(","));
    t("親の違う孫は落とす", (got.find((l) => l.self === "4800-badkid")?.kids ?? []).length === 0);
    t("形の違う印では書かない（パスにしない）", !writeChildLink(root, { ...link, parent: "../x" }) && !writeChildLink(root, { ...link, self: "a/b" }) && !existsSync(join(root, "x")));
    // 消す・掃除
    clearChildLinks(root, P.self);
    t("読み終えた置き場を消す", readChildLinks(root, P.self).length === 0 && !existsSync(dir));
    const oldDir = join(root, CHILDREN_DIR, "5000-oldold"), newDir = join(root, CHILDREN_DIR, "5001-newnew"), junk = join(root, CHILDREN_DIR, "not-a-run");
    for (const d of [oldDir, newDir, junk]) mkdirSync(d, { recursive: true });
    const old = (Date.now() - 4 * 86_400_000) / 1000;
    utimesSync(oldDir, old, old); utimesSync(junk, old, old);
    t("落ちた親の古い置き場（3日より古い）だけ消す・形の違う名前は触らない", pruneChildLinks(root, Date.now()) === 1 && !existsSync(oldDir) && existsSync(newDir) && existsSync(junk));
    t("置き場が無い根でも落ちない", pruneChildLinks(join(root, "無い"), Date.now()) === 0 && readChildLinks(join(root, "無い"), P.self).length === 0);
  } finally { rmSync(root, { recursive: true, force: true }); }

  console.log("── ④ 報告（12/20 の型・1場面で2回）");
  const calls = (m: Record<string, Array<{ src: string }>>) => (p: string, r: number) => m[`${p}#${r}`] ?? [];
  const sc = scenesOfCassette(["q653", "(問題の外)", "q100"], calls({ "q653#1": [{ src: "record" }], "q100#1": [{ src: "replay" }, { src: "pin" }], "q100#2": [{ src: "record" }, { src: "replay" }] }));
  t("場面ごとの新しく呼んだ回（録音・前の答えで済んだ回は入れない・問題の外は入れない）", JSON.stringify(sc) === JSON.stringify({ q653: [1], q100: [2] }), JSON.stringify(sc));
  t("失敗した回（fail）・呼ばなかった回（miss）だけの回は数えない", JSON.stringify(scenesOfCassette(["q1"], calls({ "q1#1": [{ src: "fail" }], "q1#2": [{ src: "miss" }] }))) === JSON.stringify({ q1: [] }));
  {
    type C2 = { src: string; respModel?: string | null };
    const m2 = (m: Record<string, C2[]>) => (p: string, r: number) => m[`${p}#${r}`] ?? [];
    const sc2 = scenesOfCassette(["q2"], m2({ "q2#1": [{ src: "record", respModel: "deepseek-v4-pro" }, { src: "record", respModel: "gpt-6.1" }], "q2#2": [{ src: "record", respModel: "deepseek-v4-pro" }, { src: "record", respModel: "claude-sonnet-5" }], "q2#3": [{ src: "record", respModel: null }], "q2#4": [{ src: "replay", respModel: "claude-sonnet-5" }] }));
    t("答えのモデル名が Claude 以外と分かる回（DeepSeek・OpenAI だけ）は数えない・Claude の答えのある回と名前の無い回（1文字ずつ）は数える・録音の再生は数えない", JSON.stringify(sc2) === JSON.stringify({ q2: [2, 3] }), JSON.stringify(sc2));
  }
  // 12/20 の型（作り物の値）: 親は録音で済み DeepSeek 等 $0.002・前を作る子が許しで Claude 1回 $0.27
  const own = side({ who: "今", label: "script:brain-exam-w1-unit", rows: 1, altCalls: 1, altUsd: 0.002, scenes: { q653: [] } });
  const kid = side({ who: "前", label: "script:brain-exam-main-unit", rows: 2, claudeCalls: 1, claudeUsd: 0.27, claudeAllowed: 1, claudeLeak: 0, altCalls: 1, altUsd: 0.0011, openaiCalls: 1, openaiUsd: 0.0011, scenes: { q653: [1] } });
  const L = familyReportLines(own, [kid]);
  const all = L.join("\n");
  t("子が無い時は何も足さない（今までの報告のまま）", familyReportLines(own, []).length === 0);
  t("子の行: 前（main）を作る子・Claude 1回・許した1", /前（main）を作る子 script:brain-exam-main-unit: Claude 1回 \$0\.2700（許した 1・漏れ 0）/.test(all), all);
  t("この依頼の LLM（今＋子）: Claude 1回 $0.27（今 0・子 1）・全部 $0.2731", all.includes("この依頼の LLM（今＋子）: Claude 1回 $0.2700（今 0回・子 1回）") && all.includes("全部 $0.2731"), all);
  t("場面: q653 は前1回（1場面1回）", all.includes("1場面・最大 1回（q653 前1回）") && !all.includes("前と今の両方"), all);
  // 両方で Claude
  const own2 = side({ who: "今", label: "script:brain-exam-w1-unit", claudeCalls: 1, claudeUsd: 0.05, claudeAllowed: 1, scenes: { q653: [1] } });
  const p2 = claudeScenePlan([own2, kid]);
  t("前と今の両方で Claude → 1場面で2回", p2.maxRuns === 2 && p2.both.join(",") === "q653" && p2.over.length === 0);
  const L2 = familyReportLines(own2, [kid]).join("\n");
  t("報告に「今1＋前1＝2回」と「両方で Claude が走った場面 1」", L2.includes("q653 今1＋前1＝2回") && L2.includes("前と今の両方で Claude が走った場面 1"), L2);
  // 3回以上
  const own3 = side({ who: "今", label: "script:brain-exam-w1-unit", claudeCalls: 2, claudeUsd: 0.1, claudeAllowed: 2, scenes: { q653: [1, 2] } });
  const p3 = claudeScenePlan([own3, kid]);
  t("今2回＋前1回＝3回 → ⚠", p3.maxRuns === 3 && p3.over.join(",") === "q653" && familyReportLines(own3, [kid]).some((l) => l.startsWith("⚠ 場面ごとに3回以上")));
  // Claude を使わない側は場面に数えない・場面の分からない側
  const p4 = claudeScenePlan([side({ who: "今", label: "a", scenes: { q1: [1] } }), side({ who: "前", label: "b", claudeCalls: 1, scenes: null })]);
  t("Claude 0回の側の新しく呼んだ回は数えない・場面の分からない側は別に出す", p4.scenes.length === 0 && p4.unknownSides.length === 1 && p4.unknownSides[0].startsWith("前"));
  // 子の漏れ・印の無い版・記録の無い子
  t("子の漏れは ⛔ の行", familyReportLines(own, [side({ ...kid, claudeAllowed: 0, claudeLeak: 1 })]).some((l) => l.startsWith("⛔ 子に漏れ")));
  const oldKid = side({ ...kid, claudeAllowed: null, claudeLeak: null });
  t("印を付けない版の子は「分けられない」と出す（漏れにしない）", sideLine(oldKid).includes("許したか漏れかは分けられない版") && !familyReportLines(own, [oldKid]).some((l) => l.startsWith("⛔")));
  t("呼び出しの記録が無い子の数", familyReportLines(own, [], 2).some((l) => l.includes("呼び出しの記録が無い子 2本")));

  console.log("── ⑤ 係（exam-conductor の summarize）が足す形を作らない（子の行は子の process が自分で出す＝親の足した行まで足すと2回数える）");
  {
    const conductor = readFileSync("scripts/exam-conductor.ts", "utf8");
    // 2026-12-31 作業員W2（#2037）: 費用の2つ（usd・usdOpenai）の読みは exam-cost-gate.examOutUsdOf へ移した（summarize がそれを呼ぶ＝係が読む形は同じ5つ）
    const gate = readFileSync("scripts/lib/exam-cost-gate.ts", "utf8");
    const RES = [/DeepSeek・Jev 等 \d+回 \$([0-9.]+)/, /うち OpenAI \d+回 \$([0-9.]+)/, /悪くなった (\d+)/, /良くなった (\d+)/, /合格 前 (\d+) → 今 (\d+)/];
    t("係が読む形は今もこの5つ（変わったらこの試験を直す）", ["/DeepSeek・Jev 等 \\d+回 \\$([0-9.]+)/g", "/うち OpenAI \\d+回 \\$([0-9.]+)/g"].every((s) => gate.includes(s)) && conductor.includes("const cost = examOutUsdOf(out);") && ["/悪くなった (\\d+)/g", "/良くなった (\\d+)/g", "/合格 前 (\\d+) → 今 (\\d+)/g"].every((s) => conductor.includes(s)));
    const lines = [...L, ...familyReportLines(own2, [kid]), ...familyReportLines(own3, [kid]), ...familyReportLines(own, [oldKid], 1), sideLine(kid), sideLine(own)];
    t("足した行はどれも係の形に当たらない", lines.length > 10 && lines.every((l) => RES.every((re) => !re.test(l))), lines.filter((l) => RES.some((re) => re.test(l))).join(" | "));
    t("自己点検: 係の形の行（今の1行）なら当たる", RES[0].test("  Claude 0回 $0.0000／DeepSeek・Jev 等 1回 $0.0020／止めた 0回") && RES[1].test("  うち OpenAI 1回 $0.0011（OpenAI の余りの内）"));
  }

  console.log("── ⑥ 包みの形（llm-test-harness）");
  {
    const src = readFileSync("scripts/lib/llm-test-harness.ts", "utf8");
    const setupAt = src.indexOf("export async function setupLlmTest");
    const linkAt = src.indexOf("const RUN_LINK = processRunLink(process.env);");
    t("印は読んだ時点で置く（入口の関数より前・brain-exam は子の env を入口より前に組む）", setupAt > 0 && linkAt > 0 && linkAt < setupAt);
    const body = src.slice(setupAt);
    const at = (s: string) => body.indexOf(s);
    const order = ["installClaudeBatch(env)", "installLlmFetchSanitizer()", "installLlmUsageRecorder()", "setScriptRouteLabel(`script:${name}`)", "installAltProvider()", "installLlmCassette(env)", "env.ANTHROPIC_API_KEY = rec.TEST_API_KEY_SENTINEL", "writeChildLink(linkRoot, myLink)"];
    t("包みの入る順: バッチ→絵文字→記録→route→別クラウド→録音→偽の鍵→置き場", order.every((s) => at(s) > 0) && order.every((s, i) => i === 0 || at(order[i - 1]) < at(s)), order.map((s) => `${s.slice(0, 24)}@${at(s)}`).join(" "));
    t("偽の鍵は deepseek-all の時だけ・本物は包みの中の控えへ", /if \(strict\) \{\s*const real = \(env\.ANTHROPIC_API_KEY \?\? ""\)\.trim\(\);\s*if \(real && real !== rec\.TEST_API_KEY_SENTINEL\) rec\.stashRealAnthropicKeyForTest\(real\);/.test(body));
    t("係が読む1行の形は変えない", body.includes("console.log(`  Claude ${s.claudeCalls}回 $${s.claudeUsd.toFixed(4)}／DeepSeek・Jev 等 ${s.altCalls}回 $${s.altUsd.toFixed(4)}／止めた ${Math.max(s.blocked, blockedLog.length)}回`);"));
    t("古い app/lib（試験の前は main の作業ツリー）でも落ちない: 新しい名前は名前空間から読む", !/import \{[^}]*splitTestClaudeUsage[^}]*\} from "\.\.\/\.\.\/app\/lib\/llm-test-mode"/.test(src) && src.includes('typeof testModeLib.splitTestClaudeUsage === "function"'));
    t("漏れは許しがあっても数える（旧の「許しが無い時だけ」は古い版の時だけ）", at("if (s.claudeLeak != null) { if (s.claudeLeak > 0)") > 0 && at("readAllowClaude(env).size === 0") > at("if (s.claudeLeak != null)"));
    t("子の数えは同じ関数（usageOf）・読み終えたら消す・古い物を掃除", body.includes("const u = await usageOf(k.route, k.t0);") && body.includes("return usageOf(routeLabel, t0);") && body.includes("clearChildLinks(linkRoot, RUN_LINK.self); pruneChildLinks(linkRoot, Date.now());"));
    const kidsSrc = readFileSync("scripts/lib/llm-test-children.ts", "utf8");
    const specs = [...kidsSrc.matchAll(/\bfrom\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)|\brequire\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    t("親子の部品は node: だけを読む（main の作業ツリーに写しても落ちない）", specs.length >= 1 && specs.every((s) => s.startsWith("node:")), specs.join(","));
    const exam = readFileSync("scripts/brain-exam.ts", "utf8");
    t("前提: brain-exam は入口を静的に読む（読んだ時点の印が子の env に入る）・子の env は defaultEnvOf(process.env …) から", /^import \{ setupLlmTest[^\n]*from "\.\/lib\/llm-test-harness";$/m.test(exam) && exam.includes("const mainEnv = defaultEnvOf(process.env, ENV_FP, baseDotenvOf(process.env));") && exam.includes("const childEnv: NodeJS.ProcessEnv = { ...(mainEnv as NodeJS.ProcessEnv)"));
    t("前提: 前を作る（prepareMainBaseline）のは入口（setupLlmTest）より前", exam.indexOf("const go = await prepareMainBaseline();") > 0 && exam.indexOf("const go = await prepareMainBaseline();") < exam.indexOf("h = await setupLlmTest("));
  }

  console.log(`\n${pass} ok / ${ng} NG`);
  process.exit(ng === 0 ? 0 : 1);
}
main();
