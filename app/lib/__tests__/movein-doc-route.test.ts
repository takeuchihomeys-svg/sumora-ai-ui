// 入居日の問いを資料で分ける表（app/lib/movein-doc-route.ts・AIX_MOVEIN_DOC_ROUTE・台帳 #2168・竹内さん 12/31 7b576a28）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/movein-doc-route.test.ts（全 PASS で exit 0）
// 見る物（2026-12-31 作業員W1・統括役 12/31 16時台の書面2の OK）:
//   ①スイッチと名簿 ②表の形（7行・分かれ道は ①②の2つ・(4) は竹内さんの答え 6928c0ac で ①）③資料の行 → (1)〜(7)
//   ④4つの読み手（R1 場面の証拠の注・R2 AIX の一覧・R3 資料の道・R4 出口）が同じ表の道を指す（期待は表の行から作る＝(4) の行を替えても試験は直さない）
//   ⑤off は今まで通り ⑥自己点検（(4) の行だけ替えると4つが一緒に動く・表が一列なら止まる）⑦字の点検（古い型・審査の網・退役した id）
// 資料の行は全部作り物（お客様の文・物件名は入れない）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AIX_MOVEIN_DOC_ROUTE_SWITCH, MOVEIN_CASE_ROUTE, MOVEIN_CASES, MOVEIN_ROUTE_HAND, MOVEIN_DOC_ROUTE_KB, MOVEIN_DOC_ROUTE_MARK,
  aixMoveInDocRouteOn, moveInDocRouteActive, moveInRouteOf, moveInCaseOf, moveInRouteWhen, moveInDocRouteRuleText, moveInCaseFromDocs,
  moveInAboutKeepsAix, moveInDocRouteLine, moveInDocRouteHeadAdd, moveInDocRouteMarks, type MoveInCase, type MoveInRoute,
} from "../movein-doc-route";
import { readMoveInMaterial, routeConfirmTopic, buildConfirmTopicNote, moveInDocRouteOf } from "../procedure-question";
import { routeContractTerm, buildContractTermsNote, type ContractRoute } from "../contract-terms-question";
import { moveInAboutDirect, keepMoveInAboutOverBrain, keepMoveInMgmtOverBrain, moveInAboutPromptNote, moveInAboutMarks, moveInCaseForExit } from "../aix-movein-about";
import { resolveCheckKindWithBrain, normalizeBrainCheckPattern } from "../brain-check-pattern";
import { propertyCheckKindFor } from "../aix-taxonomy";
import { catalogBlockForBrain, AIX_CATALOG } from "../aix-catalog";
import {
  ABOUT_MOVE_IN_KEY, ABOUT_MOVE_IN_STAFF_ONLY, ABOUT_MOVE_IN_INFO_TAIL, MOVEIN_CATALOG_MARK, ABOUT_SIBLINGS_MARK,
  aboutMoveInWhen, aboutMoveInLines, mgmtMoveInBoundary, moveInSiblingLineHead, aboutSiblingsMarkInto, catalogExitGaps, withAboutSiblings,
} from "../aix-catalog-about-siblings";
import { CATALOG_DECIDED, SOURCE_BRANCH_LINE, SOURCE_BRANCH_KB, decidedTexts, oldMaterialReplyLines } from "../aix-catalog-decided";
import { checkSourceSchemaNote } from "../check-source";
import { screeningSensitiveSignal } from "../screening-sensitive";
import { moveInEstimateFromVacate } from "../vacate-move-in-estimate";
import { readSheetVacancy, vacateMonthDay } from "../sheet-vacancy";
import { resolveTwoStageOrDirect, type TwoStageInput } from "../two-stage";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

const ON = { AIX_MOVEIN_DOC_ROUTE: "on", AIX_MOVEIN_ABOUT_PICKER: "on" };
const ABOUT_ONLY = { AIX_MOVEIN_ABOUT_PICKER: "on" };
const NOW = Date.UTC(2027, 0, 10, 3, 0, 0); // 2027-01-10 12:00 JST（退去予定の逆算の「今」を固定）
const TARGET = { name: "作り物ハイツ", roomNo: "101" };
const SCENES = [null, "ack", "considering", "question", "conditions", "property_share", "cost", "viewing", "apply", "other"] as const;
/** 分かれ道ごとの作り物の資料の行（どれも readMoveInMaterial → moveInCaseOf でその番号になる） */
const SAMPLE: Record<MoveInCase, string[]> = {
  1: ["入居可能日: 即入居可"],
  2: ["現況: 空室", "入居可能日: 12月下旬"],
  3: ["入居時期: 2027年1月中旬"],
  4: ["現況: 空室"],
  5: ["現況: 退去予定（3/31）"],
  6: ["現況: 清掃中"],
  7: ["入居時期: 相談"],
};
/** 分かれ道の優先（同じ行に2つの記載）と境目の作り物 */
const EXTRA: Array<[string, string[], MoveInCase]> = [
  ["記載なし", [], 7],
  ["空室 / 相談（現況と時期の欄）", ["現況/入居時期: 空室 / 相談"], 7],
  ["クリーニング中＋時期 → 清掃中が先", ["現況: クリーニング中", "入居可能日: 12月下旬"], 6],
  ["居住中＋即入居可 → 退去予定・居住中が先", ["現況: 居住中", "入居可能日: 即入居可"], 5],
  ["退去予定日の欄", ["現況: 退去予定", "退去予定日: 2027年3月31日"], 5],
  ["空室＋即入居", ["現況: 空室", "入居可能日: 即入居可"], 1],
];
const caseOfLines = (lines: string[], moveOut = false) => { const m = readMoveInMaterial(lines); return moveInCaseOf({ lines: m.lines, kind: m.kind, moveOutInConversation: moveOut }); };
const docsOf = (c: MoveInCase | null) => [{ routes: c ? [{ topic: "move_in", moveInCase: c }] : [] }];
const routeOfCase = (c: MoveInCase): MoveInRoute => MOVEIN_CASE_ROUTE[c].route;

// ── ① スイッチと名簿 ──
ok("既定 off（env なし）", aixMoveInDocRouteOn({}) === false && moveInDocRouteActive({}) === false);
ok("=on で on・=off で off", aixMoveInDocRouteOn({ AIX_MOVEIN_DOC_ROUTE: "on" }) === true && aixMoveInDocRouteOn({ AIX_MOVEIN_DOC_ROUTE: "off" }) === false);
ok("効くのは出口が about_move_in を読む時だけ（AIX_MOVEIN_ABOUT_PICKER も on）", moveInDocRouteActive(ON) && !moveInDocRouteActive({ AIX_MOVEIN_DOC_ROUTE: "on" }) && !moveInDocRouteActive(ABOUT_ONLY));
ok("スイッチの名前に KEY・SECRET・TOKEN を使わない", !/KEY|SECRET|TOKEN/.test(AIX_MOVEIN_DOC_ROUTE_SWITCH));
{
  const reg = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  ok("名簿に既定 off で載っている（switch-stage）", /\{ name: "AIX_MOVEIN_DOC_ROUTE", defaultStage: \{ kind: "off" \} \}/.test(reg));
  const mk = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "exam-snapshot-need.ts"), "utf8");
  ok("試験の印の名簿に載っている（SWITCH_TARGET_MARK）", /AIX_MOVEIN_DOC_ROUTE: "movein_doc_route"/.test(mk) && MOVEIN_DOC_ROUTE_MARK === "movein_doc_route");
  const fp = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "flow-placement.ts"), "utf8");
  ok("流れの手に置いてある（flow-placement）", /AIX_MOVEIN_DOC_ROUTE: "act"/.test(fp));
}

// ── ② 表の形 ──
ok("表は 1〜7 の7行", MOVEIN_CASES.length === 7 && MOVEIN_CASES.every((c, i) => c === i + 1 && !!MOVEIN_CASE_ROUTE[c]));
ok("分かれ道は ①②の2つ（どちらの道にも行がある＝一列にしない）", MOVEIN_CASES.some((c) => routeOfCase(c) === "about") && MOVEIN_CASES.some((c) => routeOfCase(c) === "mgmt"));
ok("(4) 空室だけ は竹内さんの答え（12/31 22時台 選択式・6928c0ac → ア・KB 820275ca）で ①・どの行にも答え待ちは無い", MOVEIN_CASE_ROUTE[4].route === "about" && MOVEIN_CASE_ROUTE[4].kb.includes("820275ca") && MOVEIN_CASES.every((c) => !MOVEIN_CASE_ROUTE[c].pending));
ok("決めの id は8字の16進・7b576a28 はどの行にも", MOVEIN_CASES.every((c) => MOVEIN_CASE_ROUTE[c].kb.includes("7b576a28") && MOVEIN_CASE_ROUTE[c].kb.every((id) => /^[0-9a-f]{8}$/.test(id))));
ok("退役した 2331d3a4 を引かない（表・文）", !MOVEIN_DOC_ROUTE_KB.includes("2331d3a4") && !moveInDocRouteRuleText().includes("2331d3a4") && !aboutMoveInWhen().includes("2331d3a4") && !mgmtMoveInBoundary().includes("2331d3a4"));
ok("退去予定は 3b053f2f（確認の約束の返信が先）", MOVEIN_CASE_ROUTE[5].kb.includes("3b053f2f") && moveInDocRouteRuleText().includes("3b053f2f"));
ok("道ごとの手: ①＝物件について→入居日について（about_move_in）／②＝確認した→管理会社に確認した（mgmt_move_in）",
  MOVEIN_ROUTE_HAND.about.checkPattern === "about_move_in" && MOVEIN_ROUTE_HAND.mgmt.checkPattern === "mgmt_move_in"
  && /物件について→入居日について/.test(MOVEIN_ROUTE_HAND.about.path) && /確認した（条件・交渉）→管理会社に確認した/.test(MOVEIN_ROUTE_HAND.mgmt.path));
ok("出口の細目の表に両方の値がある（ボタンが違う）", propertyCheckKindFor("about_move_in")?.ui_button === "物件について" && propertyCheckKindFor("mgmt_move_in")?.ui_button === "確認した（条件・交渉）");

// ── ③ 資料の行 → 分かれ道 ──
for (const c of MOVEIN_CASES) ok(`作り物の資料 → (${c}) ${MOVEIN_CASE_ROUTE[c].label}`, caseOfLines(SAMPLE[c]) === c, `got ${caseOfLines(SAMPLE[c])}`);
for (const [name, lines, want] of EXTRA) ok(`境目: ${name} → (${want})`, caseOfLines(lines) === want, `got ${caseOfLines(lines)}`);
ok("会話で退去予定と分かる時は資料が即入居でも (5)", caseOfLines(SAMPLE[1], true) === 5 && caseOfLines(SAMPLE[2], true) === 5);

// ── ④ 4つの読み手が同じ表の道（期待は表の行から） ──
//   読み手の字・一覧は呼ぶたびに今の表から作り直す（⑥の自己点検で (4) の行だけ替えた時も同じ関数で見る＝試験は直さない）
const splitAt = (s: string, sep: string): [string, string] => { const i = s.indexOf(sep); return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i)]; };
const catalogLines = (env: Record<string, string>) => {
  const t = catalogBlockForBrain("question" as never, { env });
  return { text: t, about: t.split("\n").find((l) => l.includes(moveInSiblingLineHead())) ?? "", mgmt: t.split("\n").find((l) => l.includes("（mgmt_move_in）: ")) ?? "" };
};
const CP = (v: string) => `check_pattern=${v}`;
function readersAgree(c: MoveInCase, expect: MoveInRoute = routeOfCase(c)): string[] {
  const hand = MOVEIN_ROUTE_HAND[expect], other = MOVEIN_ROUTE_HAND[expect === "about" ? "mgmt" : "about"], label = MOVEIN_CASE_ROUTE[c].label, bad: string[] = [];
  // R3a 確認した系（procedure-question）
  const rc = routeConfirmTopic("move_in", SAMPLE[c], NOW, { moveInDocRoute: true });
  if (rc.moveInCase !== c) bad.push(`R3a case ${rc.moveInCase}`);
  if (rc.route !== (expect === "about" ? "material" : "confirm")) bad.push(`R3a route ${rc.route}`);
  const nc = buildConfirmTopicNote(TARGET, [rc], NOW);
  if (!nc.includes(hand.path) || !nc.includes(CP(hand.checkPattern)) || nc.includes(CP(other.checkPattern))) bad.push("R3a note");
  // R3b 契約条件（contract-terms-question）
  const rt = routeContractTerm("move_in", { lines: SAMPLE[c] }, { moveInDocRoute: true, nowMs: NOW });
  if (rt.moveInCase !== c || rt.route !== (expect === "about" ? "material" : "confirm")) bad.push(`R3b ${rt.moveInCase}/${rt.route}`);
  const nt = buildContractTermsNote(TARGET, [rt]);
  if (!nt.includes(hand.path) || !nt.includes(CP(hand.checkPattern)) || nt.includes(CP(other.checkPattern))) bad.push("R3b note");
  // R1 場面の証拠の注（資料を読む前に作られる＝①②の両方を表の字で渡す。この番の行の label が正しい側だけにある）
  const rule = moveInDocRouteRuleText();
  const [p1, p2] = splitAt(rule, "／②");
  if (!moveInAboutPromptNote("about_move_in", ON).includes(rule)) bad.push("R1 note");
  if (!(expect === "about" ? p1 : p2).includes(label) || (expect === "about" ? p2 : p1).includes(label)) bad.push("R1 side");
  // R2 AIX の一覧（物件について→入居日について の使う時／確認した→入居日について の②の境目）
  const when = aboutMoveInWhen(), lns = aboutMoveInLines(), bnd = mgmtMoveInBoundary();
  const [bMgmt, bAbout] = splitAt(bnd, "。資料が ");
  const sideOk = expect === "about"
    ? when.includes(label) && !lns.includes(label) && bAbout.includes(label) && !bMgmt.includes(label)
    : lns.includes(label) && !when.includes(label) && bMgmt.includes(label) && !bAbout.includes(label);
  const cat = catalogLines(ON);
  if (!sideOk) bad.push("R2 side");
  if (!cat.about.includes(when) || !cat.about.includes(lns) || !cat.mgmt.includes(bnd)) bad.push("R2 catalog");
  // R4 出口（2段の直接・ブレインの値より表の道）
  if (moveInAboutDirect({ moveInAbout: true, coreSource: "rule:two_stage_promise(check)", moveInCase: c }, ON) !== (expect === "about")) bad.push("R4 direct");
  for (const bv of [null, "mgmt_move_in", "about_move_in"]) {
    const k = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: bv, ruleKind: propertyCheckKindFor("about_move_in"), ruleDecided: false, env: ON, moveInDocs: docsOf(c) });
    if (k.kind?.check_pattern !== hand.checkPattern) bad.push(`R4 kind ${String(bv)}→${k.kind?.check_pattern}`);
  }
  if (moveInCaseForExit(docsOf(c), ON) !== c) bad.push("R4 docs");
  // 印
  if (moveInDocRouteMarks({ scene: "S2_move_in" }, docsOf(c), ON)[MOVEIN_DOC_ROUTE_MARK] !== c) bad.push("mark");
  return bad;
}
const catalogQ = catalogLines(ON);
ok("一覧（question・on）に 物件について→入居日について の行と 確認した→入居日について の②の線がある", !!catalogQ.about && catalogQ.mgmt.includes(mgmtMoveInBoundary()));
for (const c of MOVEIN_CASES) { const bad = readersAgree(c); ok(`4つの読み手が同じ道: (${c}) ${MOVEIN_CASE_ROUTE[c].label} → ${routeOfCase(c)}`, bad.length === 0, bad.join(" / ")); }
{
  // 2段（two-stage）の中で: 出口の読み（process.env）で、①の番は確認の約束にせず AIX 直接・②の番は約束のまま（作り物の問い）
  const saved = { a: process.env.AIX_MOVEIN_ABOUT_PICKER, d: process.env.AIX_MOVEIN_DOC_ROUTE };
  const restore = () => { for (const [k, v] of [["AIX_MOVEIN_ABOUT_PICKER", saved.a], ["AIX_MOVEIN_DOC_ROUTE", saved.d]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  try {
    process.env.AIX_MOVEIN_ABOUT_PICKER = "on";
    const ts: TwoStageInput = { finalAix: "property_check_result", decisionSource: "llm", pickupReady: false, postApply: false, customerText: "こちらのお部屋はいつ頃入居できますか？？", ackOnly: false, hourJst: 14, moveInAbout: true };
    const base = resolveTwoStageOrDirect(ts);
    ok("2段（前提）: 作り物の問いは確認の約束の出所で AIX 直接（12/11 の線）", base.direct === "property_check_result" && /two_stage_promise\(check/.test(base.coreSource ?? ""), `direct ${base.direct} src ${base.coreSource}`);
    const offSame = MOVEIN_CASES.every((c) => JSON.stringify(resolveTwoStageOrDirect({ ...ts, moveInDocs: docsOf(c) })) === JSON.stringify(base));
    ok("2段 off（AIX_MOVEIN_DOC_ROUTE なし）: 資料の分かれ道を渡しても答えは同じ", offSame);
    process.env.AIX_MOVEIN_DOC_ROUTE = "on";
    const bad = MOVEIN_CASES.filter((c) => {
      const r = resolveTwoStageOrDirect({ ...ts, moveInDocs: docsOf(c) });
      return routeOfCase(c) === "about" ? r.direct !== "property_check_result" : r.direct === "property_check_result" || !r.verdict;
    });
    ok("2段 on: ①の番は AIX 直接・②の番は確認の約束（直接にしない）", bad.length === 0, `外れ ${bad.join(",")}`);
    ok("2段 on: 資料を読めていない番は 12/11 の線のまま（直接）", resolveTwoStageOrDirect({ ...ts, moveInDocs: docsOf(null) }).direct === "property_check_result");
  } finally { restore(); }
}
{
  // 退去予定日の欄がある (5)：目安（10/15 の決め②の材料）は約束の返信の材料として行に残り、道は②（3b053f2f）
  const lines = ["現況: 退去予定", "退去予定日: 2027年3月31日"];
  const est = moveInEstimateFromVacate(vacateMonthDay(readSheetVacancy(lines.join("\n")).vacate), NOW);
  const rc = routeConfirmTopic("move_in", lines, NOW, { moveInDocRoute: true });
  const rt = routeContractTerm("move_in", { lines }, { moveInDocRoute: true, nowMs: NOW });
  ok("(5) 退去予定日あり: 目安が作れる作り物（前提）", !!est);
  ok("(5) 退去予定日あり: 道は②・目安の行は材料に残る（確認した系・契約条件の両方）", rc.route === "confirm" && rt.route === "confirm" && !!est && rc.lines.includes(est.fact) && rt.facts.includes(est.fact));
  const line = buildConfirmTopicNote(TARGET, [rc], NOW);
  ok("(5) 退去予定日あり: 材料の行は約束の返信の中の目安として添えてよい・確定は AIX", /確認の約束の返信の中で目安として添えてよい/.test(line) && /3b053f2f/.test(line));
  const off = routeConfirmTopic("move_in", lines, NOW);
  ok("(5) off は今まで通り（10/15 の目安を資料の答え＝material）", off.route === "material" && !("moveInCase" in off));
}
ok("会話で退去予定（決まり mgmt_move_in）の番は資料が①でもブレインの値・決まりのまま（退去予定が先）",
  resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: null, ruleKind: propertyCheckKindFor("mgmt_move_in"), ruleDecided: false, env: ON, moveInDocs: docsOf(1) }).kind?.check_pattern === "mgmt_move_in");
ok("②の番でもブレインが別の事（募集状況）を言った時はブレインのまま", keepMoveInMgmtOverBrain("about_move_in", "availability", ON, 5) === false);
ok("②の番は about_move_in を証拠で通さない", keepMoveInAboutOverBrain("about_move_in", null, ON, 6) === false && keepMoveInMgmtOverBrain("about_move_in", null, ON, 6) === true);
ok("印: 入居日の場面で資料を読めていない番は 9・場面の外は付けない・off は付けない",
  moveInDocRouteMarks({ scene: "S2_move_in" }, docsOf(null), ON)[MOVEIN_DOC_ROUTE_MARK] === 9 && Object.keys(moveInDocRouteMarks({ scene: "S9_cost_breakdown" }, docsOf(null), ON)).length === 0
  && Object.keys(moveInDocRouteMarks({ scene: "S2_move_in" }, docsOf(1), ABOUT_ONLY)).length === 0);
ok("印: moveInAboutMarks は docs を渡した時だけ足す（12/11 の movein_about は今まで通り）",
  JSON.stringify(moveInAboutMarks({ checkPattern: "about_move_in", scene: "S2_move_in" }, docsOf(2), ON)) === JSON.stringify({ movein_about: 1, movein_doc_route: 2 })
  && JSON.stringify(moveInAboutMarks({ checkPattern: "about_move_in" })) === JSON.stringify({ movein_about: 1 }));
ok("資料の道が複数（確認した系・契約条件）でも最初の入居の行の道", moveInCaseFromDocs([{ routes: [{ topic: "pet" }] }, { routes: [{ topic: "move_in", moveInCase: 6 }] }, null]) === 6 && moveInCaseFromDocs([null, undefined]) === null);
{
  const about = [{ topic: "move_in", moveInCase: 1 as MoveInCase }], mg = [{ topic: "move_in", moveInCase: 5 as MoveInCase }];
  ok("①の番は「資料に全部ある→返信」に数えない（DOC_FACT_AIX が off の時だけ・on は AIX【物件について】へ送るので止めない）",
    moveInAboutKeepsAix(about, false, ON) && !moveInAboutKeepsAix(about, true, ON) && !moveInAboutKeepsAix(mg, false, ON) && !moveInAboutKeepsAix(about, false, ABOUT_ONLY));
}
{
  const mvAbout = routeContractTerm("move_in", { lines: SAMPLE[1] }, { moveInDocRoute: true, nowMs: NOW });
  const key: ContractRoute = { topic: "key_money", route: "material", facts: ["礼金: なし"], why: "作り物" };
  ok("契約条件の材料: 入居①だけの番は「聞かれた項目だけ答える」の行を付けない・礼金と一緒なら付ける",
    !buildContractTermsNote(TARGET, [mvAbout]).includes("→ 聞かれた項目だけ答える") && buildContractTermsNote(TARGET, [key, mvAbout]).includes("→ 聞かれた項目だけ答える"));
  ok("材料の見出しに入居の行の道が先の一言（on の行がある時だけ）", buildContractTermsNote(TARGET, [mvAbout]).includes(moveInDocRouteHeadAdd([mvAbout]) ?? "∅") && moveInDocRouteHeadAdd([key]) === null);
}
ok("R3 の読みは1つ（確認した系と契約条件が同じ moveInDocRouteOf）", MOVEIN_CASES.every((c) => {
  const d = moveInDocRouteOf(readMoveInMaterial(SAMPLE[c]), NOW);
  const rt = routeContractTerm("move_in", { lines: SAMPLE[c] }, { moveInDocRoute: true, nowMs: NOW });
  return d.moveInCase === rt.moveInCase && d.route === rt.route && d.why === rt.why && JSON.stringify(d.lines) === JSON.stringify(rt.facts);
}));

// ── R2 の一覧の全部の場面 ──
{
  const saved = process.env.AIX_MOVEIN_ABOUT_PICKER;
  process.env.AIX_MOVEIN_ABOUT_PICKER = "on"; // 出口（normalizeBrainCheckPattern）は process.env を読む
  try {
    const bad: string[] = [];
    for (const s of SCENES) for (const unc of [false, true]) for (const dec of [false, true]) for (const map of [false, true]) {
      const env = { ...ON, ...(dec ? { AIX_CATALOG_DECIDED: "on" } : {}), ...(map ? { BRAIN_AIX_CATALOG_MAP: "on" } : {}) };
      const t = catalogBlockForBrain(s as never, { env, sceneUncertain: unc });
      const tag = `${s}${unc ? "?" : ""}${dec ? "+決め" : ""}${map ? "+地図" : ""}`;
      if (t.includes("（move_in_date）")) bad.push(`${tag}: 入居日確認した が出た`);
      const hasMgmt = t.includes("（mgmt_move_in）: "), hasAbout = t.includes(moveInSiblingLineHead());
      if (hasMgmt !== hasAbout) bad.push(`${tag}: 入居日の2行が片方だけ（mgmt ${hasMgmt}・about ${hasAbout}）`);
      if (hasMgmt) {
        const g = catalogExitGaps(t, (v) => normalizeBrainCheckPattern(v), ["about_move_in", "mgmt_move_in", "move_in_date"]);
        if (g.readNotShown.includes("about_move_in") || g.shownNotRead.some((v) => /move_in/.test(v))) bad.push(`${tag}: 入口と出口のずれ ${JSON.stringify(g)}`);
        const marks: Record<string, number> = {};
        aboutSiblingsMarkInto(marks, t);
        if (marks[MOVEIN_CATALOG_MARK] !== 2 || ABOUT_SIBLINGS_MARK in marks) bad.push(`${tag}: 印 ${JSON.stringify(marks)}`);
      }
      const old = oldMaterialReplyLines(t).filter((l) => /（(?:about_move_in|mgmt_move_in|move_in_date)）/.test(l));
      if (old.length) bad.push(`${tag}: 入居日の行が「資料にあれば返信」の型 ${old[0].slice(0, 60)}`);
    }
    ok("on: 全部の場面で 入居日確認した が消え、入居日の2行はそろって出て、入口と出口がずれず、古い型の行が無い", bad.length === 0, bad.slice(0, 4).join(" / "));
  } finally { if (saved === undefined) delete process.env.AIX_MOVEIN_ABOUT_PICKER; else process.env.AIX_MOVEIN_ABOUT_PICKER = saved; }
}
{
  const rows = AIX_CATALOG.filter((e) => e.brainSelectable);
  const out = withAboutSiblings(rows, ON);
  const at = out.findIndex((e) => e.key === ABOUT_MOVE_IN_KEY), row = out[at];
  const mg = rows.find((e) => e.key === "property_check_result/mgmt_move_in")!;
  ok("on: 足す行は1つ・物件について の組の最後の後ろ・場面とピッカーの欄は 確認した→入居日について から写す",
    out.filter((e) => e.key === ABOUT_MOVE_IN_KEY).length === 1 && row?.button === "物件について" && out[at - 1]?.button === "物件について"
    && row.scenes === mg.scenes && row.picker?.field === mg.picker?.field && row.picker?.value === "about_move_in" && row.staffOnly === ABOUT_MOVE_IN_STAFF_ONLY);
  ok("on: 2回通しても1つ", withAboutSiblings(out, ON).filter((e) => e.key === ABOUT_MOVE_IN_KEY).length === 1);
  ok("on: 一覧に 確認した→入居日について が無い（場面の外）時は足さない", !withAboutSiblings(rows.filter((e) => e.key !== mg.key), ON).some((e) => e.key === ABOUT_MOVE_IN_KEY));
  ok("on: 物件について の送る情報に入居の時期を足す", catalogQ.text.split("\n").some((l) => l.startsWith("- property_check_result【物件について】") && l.includes(ABOUT_MOVE_IN_INFO_TAIL)));
}

// ── ⑤ off は今まで通り ──
{
  const OLD_R1 = "／竹内さんの決定（12/11）: 退去予定でない物件の入居日の問いは、確認の約束の返信を挟まず AIX【物件確認した→物件について→入居日について】"
    + "（aix=property_check_result・check_pattern=about_move_in）から答える。資料に空室とあっても即入居でない物件はクリーニング中の事があるので、返信で入居日を言い切らない";
  ok("off: 場面の証拠の注は 12/11 の文のまま・mgmt_move_in は空", moveInAboutPromptNote("about_move_in", ABOUT_ONLY) === OLD_R1 && moveInAboutPromptNote("mgmt_move_in", ABOUT_ONLY) === ""
    && moveInAboutPromptNote("about_move_in", { AIX_MOVEIN_DOC_ROUTE: "on" }) === "");
  let same = true;
  for (const lines of [...MOVEIN_CASES.map((c) => SAMPLE[c]), ...EXTRA.map((x) => x[1])]) {
    const a = routeConfirmTopic("move_in", lines, NOW), b = routeConfirmTopic("move_in", lines, NOW, { moveInDocRoute: false });
    const ca = routeContractTerm("move_in", { lines }, { nowMs: NOW }), cb = routeContractTerm("move_in", { lines }, { nowMs: NOW, moveInDocRoute: false });
    if (JSON.stringify(a) !== JSON.stringify(b) || "moveInCase" in a || JSON.stringify(ca) !== JSON.stringify(cb) || "moveInCase" in ca) same = false;
    if (buildConfirmTopicNote(TARGET, [a], NOW).includes("7b576a28") || buildContractTermsNote(TARGET, [ca]).includes("7b576a28")) same = false;
  }
  ok("off: 資料の道（確認した系・契約条件）は分かれ道を付けず、材料の文に新しい字が出ない", same);
  let catSame = true;
  for (const s of SCENES) for (const unc of [false, true]) for (const extra of [{}, ABOUT_ONLY, { AIX_CATALOG_DECIDED: "on" }, { ...ABOUT_ONLY, AIX_CATALOG_DECIDED: "on" }]) {
    const base = catalogBlockForBrain(s as never, { env: extra, sceneUncertain: unc });
    if (base !== catalogBlockForBrain(s as never, { env: { ...extra, AIX_MOVEIN_DOC_ROUTE: "off" }, sceneUncertain: unc })) catSame = false;
    if (!("AIX_MOVEIN_ABOUT_PICKER" in extra) && base !== catalogBlockForBrain(s as never, { env: { ...extra, AIX_MOVEIN_DOC_ROUTE: "on" }, sceneUncertain: unc })) catSame = false;
    if (base.includes(moveInSiblingLineHead())) catSame = false;
  }
  ok("off: 一覧は変わらない（=off・出口が読まない時の =on も同じ・入居日について の兄弟は出ない）", catSame);
  ok("off: 2段の直接は分かれ道を見ない", moveInAboutDirect({ moveInAbout: true, coreSource: "rule:two_stage_promise(check)", moveInCase: 5 }, ABOUT_ONLY) === true);
  ok("off: 出口は資料の道を読まない（12/11 の線のまま）", moveInCaseForExit(docsOf(5), ABOUT_ONLY) === null
    && resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "mgmt_move_in", ruleKind: propertyCheckKindFor("about_move_in"), ruleDecided: false, env: ABOUT_ONLY, moveInDocs: docsOf(5) }).kind?.check_pattern === "about_move_in");
  ok("off: 出所で選ぶの1文（CHECK_SOURCE_AXIS）は今の字のまま・on は 7b576a28 の字",
    checkSourceSchemaNote({ CHECK_SOURCE_AXIS: "on" }).includes("退去予定・清掃中・即入居の記載なしの入居日 → mgmt_move_in（管理会社に交渉）")
    && checkSourceSchemaNote({ CHECK_SOURCE_AXIS: "on", ...ON }).includes("7b576a28") && !checkSourceSchemaNote({ CHECK_SOURCE_AXIS: "on", ...ON }).includes("即入居の記載なしの入居日"));
  ok("off: 材料の行・見出しの一言は分かれ道の無い行に付かない", moveInDocRouteLine({ lines: ["入居可能日: 即入居可"] }, "入居可能日") === null && moveInDocRouteHeadAdd([{ topic: "move_in" }]) === null);
}

// ── ⑥ 自己点検 ──
{
  // (4) の行だけ替えると、4つの読み手が一緒に動く（試験の期待も表から作るので直さない）＝竹内さんの答え 6928c0ac が ① の時の練習
  const row = MOVEIN_CASE_ROUTE[4] as { route: MoveInRoute };
  const before = row.route;
  row.route = before === "mgmt" ? "about" : "mgmt";
  try {
    const bad = readersAgree(4); // 期待は替えた表の行から（試験の文は直さない）
    ok("自己点検: (4) の行だけ替えると4つの読み手（R1〜R4）と印が一緒に動く", bad.length === 0, bad.join(" / "));
    const usesNew = aboutMoveInWhen().includes(MOVEIN_CASE_ROUTE[4].label) === (row.route === "about") && moveInDocRouteRuleText().includes(MOVEIN_CASE_ROUTE[4].label);
    ok("自己点検: (4) の行だけ替えると一覧の 入居日について の使う時・①②の文も動く", usesNew);
  } finally { row.route = before; }
  ok("自己点検: 戻すと元の道", moveInRouteOf(4) === before && readersAgree(4).length === 0);
  // 表が一列（全部 ②）だと分かれ道にならない＝②の点検が止める
  const saved = MOVEIN_CASES.map((c) => MOVEIN_CASE_ROUTE[c].route);
  try {
    for (const c of MOVEIN_CASES) (MOVEIN_CASE_ROUTE[c] as { route: MoveInRoute }).route = "mgmt";
    ok("自己点検: 全部 ② にすると「①②の2つ」の点検が落ちる", !(MOVEIN_CASES.some((c) => routeOfCase(c) === "about") && MOVEIN_CASES.some((c) => routeOfCase(c) === "mgmt")));
    ok("自己点検: 全部 ② にすると ① の行の字が空になる（文が分かれ道を表せない）", moveInRouteWhen("about") === "");
  } finally { MOVEIN_CASES.forEach((c, i) => { (MOVEIN_CASE_ROUTE[c] as { route: MoveInRoute }).route = saved[i]; }); }
  // 期待を逆の道にすると、どの行も読み手の点検が落ちる（点検が空振りしない）
  const vacuous = MOVEIN_CASES.filter((c) => readersAgree(c, routeOfCase(c) === "about" ? "mgmt" : "about").length === 0);
  ok("自己点検: 期待を逆の道にすると readersAgree が全部の行で落ちる（空振りしない）", vacuous.length === 0, `落ちない行 ${vacuous.join(",")}`);
}

// ── ⑦ 字の点検（AIX_CATALOG_DECIDED の付け替え・審査の網・古い型） ──
{
  const ruleText = moveInDocRouteRuleText();
  const dm = CATALOG_DECIDED["property_check_result/mgmt_move_in"];
  ok("決めの表の 確認した→入居日について は表の①②の文（7b576a28）・入居日確認した は 7b576a28 で外す",
    !!dm?.lines?.includes(ruleText) && dm.kb.includes("7b576a28") && !dm.kb.includes("2331d3a4") && !!CATALOG_DECIDED["property_check_result/move_in_date"]?.hide && !!CATALOG_DECIDED["property_check_result/move_in_date"]?.kb.includes("7b576a28"));
  // 出所で選ぶの1文（check-source）のうち、この直しで足した入居日の節だけ（文の残りは 12/16 の字のまま＝網の語「出所」を含むのは前から）
  const srcClause = `資料に入居日が分かる記載（${moveInRouteWhen("about")}）がある物件の入居日 → about_move_in／資料が ${moveInRouteWhen("mgmt")} の入居日 → mgmt_move_in（管理会社に交渉・竹内さん 12/31 7b576a28）／`;
  ok("出所で選ぶの1文（on）に入居日の節がそのまま入る", checkSourceSchemaNote({ CHECK_SOURCE_AXIS: "on", ...ON }).includes(srcClause));
  ok("決めの表・分かれ道に 2331d3a4 が残らない", decidedTexts().every((t) => !t.includes("2331d3a4")) && !SOURCE_BRANCH_LINE.includes("2331d3a4") && !(SOURCE_BRANCH_KB as readonly string[]).includes("2331d3a4")
    && Object.values(CATALOG_DECIDED).every((r) => !r.kb.includes("2331d3a4")));
  const hitsOf = (s: string) => { const out: string[] = []; let t = String(s ?? ""); for (let i = 0; i < 20; i++) { const h = screeningSensitiveSignal(t); if (!h) break; out.push(`${h.category}:${h.word}`); t = t.split(h.word).join(" "); } return out; };
  const texts: Array<[string, string]> = [
    ["①②の文", ruleText], ["使う時", aboutMoveInWhen()], ["線", aboutMoveInLines()], ["②の境目", mgmtMoveInBoundary()], ["送る情報", ABOUT_MOVE_IN_STAFF_ONLY + ABOUT_MOVE_IN_INFO_TAIL],
    ["場面の証拠の注 about", moveInAboutPromptNote("about_move_in", ON)], ["場面の証拠の注 mgmt", moveInAboutPromptNote("mgmt_move_in", ON)],
    ["出所で選ぶの入居日の節", srcClause], ["見出しの一言", moveInDocRouteHeadAdd([{ topic: "move_in", moveInCase: 1 }]) ?? ""],
    ...MOVEIN_CASES.map((c) => [`材料の行 (${c})`, moveInDocRouteLine(routeConfirmTopic("move_in", SAMPLE[c], NOW, { moveInDocRoute: true }), "入居可能日") ?? ""] as [string, string]),
  ];
  const bad = texts.map(([k, t]) => [k, hitsOf(t).join("・")]).filter(([, h]) => h);
  ok(`足す文（${texts.length}本）は審査の事情の網に当たらない`, bad.length === 0, bad.map(([k, h]) => `${k}: ${h}`).join(" / "));
  ok("足す文に「出所」の字を使わない（網の語）", texts.every(([, t]) => !t.includes("出所")));
}

console.log(`movein-doc-route: ${pass} pass / ${fail} fail`);
process.exitCode = fail ? 1 : 0;
