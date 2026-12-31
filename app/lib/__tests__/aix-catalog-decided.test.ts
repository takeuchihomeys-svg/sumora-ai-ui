// ブレインの AIX の一覧を竹内さんの今の決めに揃える表（app/lib/aix-catalog-decided.ts・AIX_CATALOG_DECIDED・台帳 #1943）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/aix-catalog-decided.test.ts（全 PASS で exit 0）
// 見る物: ①off は一覧が変わらない（分かれ道も表の文も無く、古い線は今まで通り）②表の形（鍵が一覧にある・KB の id が8字で退役していない・文の中の id と kb が揃う）
//   ③分かれ道の形（①出所→②約束を挟むか→③合流の順・3つの出所の順）④on は全部の場面で「資料にあれば返信」の行が 0・使わないピッカーが消える
//   ⑤自己点検が悪い入力で止まる（古い型の行・表の行を抜くと古い線が戻る）⑥印 ⑦LINE の1行（check-source）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CATALOG_DECIDED, RESULT_ROW_KEY, SOURCE_BRANCH_LINE, SOURCE_BRANCH_HEAD, SOURCE_BRANCH_KB, DECISION_ORDER_KB, DECIDED_WHO_HIDE,
  catalogDecidedOn, decisionOrderDecided, oldMaterialReplyLines, decidedTexts, catalogDecidedMarkInto, OLD_MATERIAL_REPLY_RE, type DecidedRow,
} from "../aix-catalog-decided";
import { AIX_CATALOG, AIX_DECISION_ORDER, catalogBlockForBrain } from "../aix-catalog";
import { catalogMapMarkInto } from "../aix-catalog-map";
import { HIDDEN_KOSHO_WHO } from "../aix-picker-move-1219";
import { CHECK_RESULT_LINE_NOTE_BY_SOURCE } from "../check-source";
import { STATIC_FIXES, RULE_FIXES, PRINCIPLE_AFTER, DECIDED_TOPIC_MATERIAL_WHY, decidedConfirmTopicLine, decidedConfirmTopicHeadAdd } from "../aix-catalog-decided";
import { screeningSensitiveSignal } from "../screening-sensitive";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

const SCENES = [null, "ack", "considering", "question", "conditions", "property_share", "cost", "viewing", "apply", "other"] as const;
const ON = { AIX_CATALOG_DECIDED: "on" };
const blocks = (extra: Record<string, string>, map: boolean) => SCENES.flatMap((s) => [false, true].map((unc) =>
  ({ s, unc, text: catalogBlockForBrain(s as never, { env: { ...extra, ...(map ? { BRAIN_AIX_CATALOG_MAP: "on" } : {}) }, sceneUncertain: unc }) })));
/** 竹内さんの決めで退役した行（12/28 までに）。表から引いてはいけない（12/28: 答えの4つで退役した 5e4800fe・7efb178b・8d571448・938a9094 と 5aa28356 を足した） */
const RETIRED_KB = ["95a09d19", "79d3d6ca", "187445ce", "3b455d67", "9c749549", "7e13c776", "76212115", "2845c395", "a0c5ecf0", "789c161c", "0796cefa",
  "f6304045", "4b744a33", "87456221", "028554fd", "aa5280ce", "1f100556", "d61ca4e9", "e4f08880", "89c7f282",
  "5e4800fe", "7efb178b", "8d571448", "938a9094", "5aa28356",
  "2331d3a4"]; // 2026-12-31 作業員W1（#2168）: 入居日の分け方 2331d3a4 は 12/31 に 7b576a28 へ（竹内さんの選択）
const ID8 = /\b[0-9a-f]{8}\b/g;
const textsOf = (r: DecidedRow) => [r.when, r.lines, r.result, r.low].filter((x): x is string => !!x);

// ── ① スイッチと off ──
ok("既定 off（env なし）", catalogDecidedOn({}) === false);
ok("env の =on で on", catalogDecidedOn(ON) === true);
ok("=off は off", catalogDecidedOn({ AIX_CATALOG_DECIDED: "off" }) === false);
{
  const reg = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  ok("名簿に既定 off で載っている", /\{ name: "AIX_CATALOG_DECIDED", defaultStage: \{ kind: "off" \} \}/.test(reg));
  const mk = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "exam-snapshot-need.ts"), "utf8");
  ok("試験の印の名簿に載っている（SWITCH_TARGET_MARK）", /AIX_CATALOG_DECIDED: "aix_catalog_decided"/.test(mk));
}
const offAll = [...blocks({}, false), ...blocks({}, true), ...blocks({ AIX_CATALOG_DECIDED: "off" }, false)];
const dt = decidedTexts();
ok("off: 分かれ道の1段は出ない（40 通り＋=off）", offAll.every((b) => !b.text.includes(SOURCE_BRANCH_HEAD)));
ok("off: 表の文は1つも出ない", offAll.every((b) => dt.every((t) => !b.text.includes(t))));
ok("off: 判断の順番は今まで通り", offAll.every((b) => b.text.startsWith(AIX_DECISION_ORDER)));
ok("off: 古い線は今まで通り残る（自己点検が拾う）", oldMaterialReplyLines(catalogBlockForBrain(null, { env: {} })).length > 0);
ok("off: 入居日確認した は今まで通り見える", catalogBlockForBrain(null, { env: {} }).includes("（move_in_date）"));
ok("off: env {} と =off は同じ文", catalogBlockForBrain("question", { env: {} }) === catalogBlockForBrain("question", { env: { AIX_CATALOG_DECIDED: "off" } }));

// ── ② 表の形 ──
const catalogKeys = new Set(AIX_CATALOG.map((e) => e.key));
const allKb = new Set<string>();
for (const [k, r] of Object.entries(CATALOG_DECIDED)) {
  // 12/28: ピッカーのあるボタンの鍵（cost_explain）は「押されない注」（low）だけが届く（when・lines はピッカーの無いボタンの時だけ使う）
  const buttonOnly = !catalogKeys.has(k) && AIX_CATALOG.some((e) => e.aixType === k);
  ok(`鍵が一覧にある: ${k}`, k === RESULT_ROW_KEY || catalogKeys.has(k) || buttonOnly);
  if (buttonOnly) ok(`ピッカーのあるボタンの鍵は low だけ: ${k}`, !!r.low && !r.when && !r.lines && !r.result && !r.hide);
  ok(`中身がある: ${k}`, !!(r.hide || textsOf(r).length));
  ok(`KB の id がある: ${k}`, r.kb.length > 0);
  for (const id of r.kb) { allKb.add(id); ok(`KB の id は8字の16進: ${k} ${id}`, /^[0-9a-f]{8}$/.test(id)); ok(`退役した id を引かない: ${k} ${id}`, !RETIRED_KB.includes(id)); }
  const inText = new Set(textsOf(r).flatMap((t) => t.match(ID8) ?? []));
  ok(`文の中の id は kb にある: ${k}`, [...inText].every((id) => r.kb.includes(id)), [...inText].filter((id) => !r.kb.includes(id)).join(","));
  if (!r.hide) ok(`kb の id は文の中にある: ${k}`, r.kb.every((id) => inText.has(id)), r.kb.filter((id) => !inText.has(id)).join(","));
  if (r.result) ok(`result は結果の行の鍵だけ: ${k}`, k === RESULT_ROW_KEY);
  for (const t of textsOf(r)) ok(`新しい文は「資料にあれば返信」の型で書かない: ${k}`, !OLD_MATERIAL_REPLY_RE.test(t), t.slice(0, 60));
}
for (const id of [...SOURCE_BRANCH_KB, ...DECISION_ORDER_KB]) ok(`分かれ道・判断の順番の id も退役していない: ${id}`, /^[0-9a-f]{8}$/.test(id) && !RETIRED_KB.includes(id));
ok("分かれ道の文の中の id は SOURCE_BRANCH_KB と揃う", [...new Set(SOURCE_BRANCH_LINE.match(ID8) ?? [])].sort().join(",") === [...new Set(SOURCE_BRANCH_KB)].sort().join(","));
ok("使わないピッカーは2つ（入居日確認した・募集状況）", Object.entries(CATALOG_DECIDED).filter(([, r]) => r.hide).map(([k]) => k).sort().join(",") === "property_check_result/mgmt_availability,property_check_result/move_in_date");
ok("誰に確認したか から外すのは画面の HIDDEN_KOSHO_WHO と同じ", [...DECIDED_WHO_HIDE].sort().join(",") === [...HIDDEN_KOSHO_WHO].sort().join(","));
ok("要確認の3行（周辺の様子・家賃の交渉・内覧前）は触らない", !CATALOG_DECIDED["property_check_result/mgmt_surroundings"] && !CATALOG_DECIDED["property_check_result/mgmt_rent_negotiation"] && !CATALOG_DECIDED["greeting_viewing/before"]);
// 12/28: 答え待ちだった4つは答えの KB で表に入った（推測で埋めていない＝答えの KB の id が付いている）
ok("答えの出た所は答えの KB で表にある（ペット 0a644df5・保証会社 35d1f954・審査の不安 340593e9・初期費用 ac8af1c6）",
  !!CATALOG_DECIDED["property_check_result/mgmt_pet"]?.kb.includes("0a644df5") && !!CATALOG_DECIDED["property_check_result/mgmt_parking"]?.kb.includes("0a644df5")
  && !!CATALOG_DECIDED["property_check_result/mgmt_guarantor"]?.kb.includes("35d1f954") && !!CATALOG_DECIDED.guarantor_info?.kb.includes("340593e9")
  && !!CATALOG_DECIDED.cost_breakdown?.kb.includes("ac8af1c6") && !!CATALOG_DECIDED.cost_explain?.kb.includes("ac8af1c6") && !!CATALOG_DECIDED["estimate_sheet/single"]?.kb.includes("ac8af1c6"));
ok("資料に無い条件は「確認させて頂きます」を挟まない（ペット・駐車場の行に 0a644df5 の線）",
  ["property_check_result/mgmt_pet", "property_check_result/mgmt_parking"].every((k) => /間に「管理会社に確認します」の返信を入れない/.test(textsOf(CATALOG_DECIDED[k]).join(""))));

// ── ③ 分かれ道の形 ──
{
  const L = SOURCE_BRANCH_LINE.split("\n");
  ok("分かれ道は 頭＋①②③ の4行", L.length === 4 && L[0] === SOURCE_BRANCH_HEAD && L[1].startsWith("① ") && L[2].startsWith("② ") && L[3].startsWith("③ "));
  const a = L[1];
  const i1 = a.indexOf("AIX【物件確認した】"), i2 = a.indexOf("AIX【物件について】"), i3 = a.indexOf("AIX【確認した（条件・交渉）→管理会社に確認した】");
  ok("① は3つの出所（空き→物件確認した／資料→物件について／管理会社・交渉→確認した）をこの順に", i1 >= 0 && i2 > i1 && i3 > i2, `${i1} ${i2} ${i3}`);
  ok("① に使わないピッカー", /使わないピッカー: 物件確認した→入居日確認した/.test(a) && /確認した→募集状況/.test(a));
  ok("② は約束を挟むか（既定と例外）", /約束を挟まず/.test(L[2]) && /例外:/.test(L[2]) && /明日確認/.test(L[2]));
  ok("③ は合流", /合流/.test(L[3]) && /AIX で送る/.test(L[3]));
}

// ── ④ on ──
const onAll = blocks(ON, false);
const onOcc = blocks({ ...ON, AIX_OCCUPANT_PICKER: "on" }, false);
ok("on: 全部の場面で「資料にあれば返信」の行が 0（地図 off）", [...onAll, ...onOcc].every((b) => oldMaterialReplyLines(b.text).length === 0),
  [...onAll, ...onOcc].map((b) => oldMaterialReplyLines(b.text)[0]).filter(Boolean)[0] ?? "");
ok("on: 分かれ道の1段はちょうど1回", onAll.every((b) => b.text.split(SOURCE_BRANCH_HEAD).length === 2));
ok("on: 分かれ道は一覧の頭の後・ボタンの行の前", onAll.every((b) => { const i = b.text.indexOf(SOURCE_BRANCH_HEAD); return i > b.text.indexOf("【AIX のボタン×ピッカー（") && i < b.text.indexOf("\n- "); }));
ok("on: 使わないピッカーが消える", onAll.every((b) => !b.text.includes("（move_in_date）") && !b.text.includes("（mgmt_availability）")));
{
  const q = catalogBlockForBrain(null, { env: ON });
  const who = q.split("\n").find((l) => l.includes("・誰に確認したか:")) ?? "";
  ok("on: 誰に確認したか から 近隣の月極駐車場 が消え、管理会社・代表・オーナーは残る", !!who && !who.includes("近隣の月極駐車場") && /管理会社に確認した/.test(who) && /代表に確認した/.test(who) && /オーナーに確認した/.test(who), who);
  const order = q.split("\n").slice(0, 7);
  ok("on: 判断の順番の②に資料の事実の例外（その場に）", (order.find((l) => l.startsWith("② ")) ?? "").includes("ただし、送った物件の資料に書いてある事実を聞かれた番は返信にせず AIX【物件について】"));
  ok("on: ⑤に 物件について", (order.find((l) => l.startsWith("⑤ ")) ?? "").includes("AIX【物件について】"));
  ok("on: ①④の行は今まで通り", ["① ", "④ "].every((p) => order.find((l) => l.startsWith(p)) === AIX_DECISION_ORDER.split("\n").find((l) => l.startsWith(p))));
  {
    const o3 = AIX_DECISION_ORDER.split("\n").find((l) => l.startsWith("③ ")) ?? "", n3 = order.find((l) => l.startsWith("③ ")) ?? "";
    ok("on: ③は元の文のまま、資料に無い条件の例外を後ろに足す（12/28 0a644df5・cd550b96・35d1f954・1a149e22）",
      !!o3 && n3.startsWith(o3) && n3.length > o3.length && ["0a644df5", "cd550b96", "35d1f954", "1a149e22"].every((id) => n3.slice(o3.length).includes(id)), n3.slice(o3.length, o3.length + 80));
  }
  ok("on: 要確認の 周辺の様子 は今まで通り", q.includes("（mgmt_surroundings）: 日当たり・音・周辺の様子を現地で見た／管理会社に聞いた結果｜資料の説明文だけで答えられる時は返信"));
  ok("on: 結果のピッカーの行は表の文", q.includes(`）: ${CATALOG_DECIDED[RESULT_ROW_KEY].result}`));
}
{
  const seen = [...onAll, ...onOcc].map((b) => b.text).join("\n");
  for (const t of dt) ok(`on: 表の文はどこかの場面の一覧に届く: ${t.slice(0, 30)}`, seen.includes(t));
}
ok("decisionOrderDecided: ②③⑤ の頭の無い文は変えない", decisionOrderDecided("① あ\n③ い") === "① あ\n③ い");
ok("decisionOrderDecided: 変わるのは②③⑤の3行だけ", decisionOrderDecided(AIX_DECISION_ORDER).split("\n").filter((l, i) => l !== AIX_DECISION_ORDER.split("\n")[i]).length === 3);
{
  // 判断の順番に足した文の id は DECISION_ORDER_KB と揃う（変わった行の id から元の文にある id を引く）
  const base = AIX_DECISION_ORDER.split("\n"), dec = decisionOrderDecided(AIX_DECISION_ORDER).split("\n");
  const baseIds = new Set(base.join("\n").match(ID8) ?? []);
  const fresh = [...new Set(dec.filter((l, i) => l !== base[i]).join("\n").match(ID8) ?? [])].filter((id) => !baseIds.has(id)).sort().join(",");
  ok("判断の順番に足した文の id は DECISION_ORDER_KB と揃う", fresh === [...new Set(DECISION_ORDER_KB)].filter((id) => !baseIds.has(id)).sort().join(","), `${fresh} / ${[...DECISION_ORDER_KB].join(",")}`);
}

// ── ⑤ 自己点検が悪い入力で止まる ──
ok("悪い入力: 古い型の行を拾う", oldMaterialReplyLines("    ・駐車場について（mgmt_parking）: 有無｜資料に駐車場の空き・料金がある時は返信（8巡目）").length === 1);
ok("悪い入力: 打ち消し（返信にせず）は拾わない", oldMaterialReplyLines("    ・x（y）: 送った資料に書いてある時は返信にせず AIX【物件について】").length === 0);
ok("悪い入力: 除外は 周辺の様子 の行だけ（同じ文でも別のピッカーなら拾う）",
  oldMaterialReplyLines("    ・周辺の様子について（mgmt_surroundings）: 日当たり｜資料の説明文だけで答えられる時は返信").length === 0
  && oldMaterialReplyLines("    ・設備について（mgmt_equipment）: 有無｜資料の説明文だけで答えられる時は返信").length === 1);
{
  // 表の行を1つ抜くと古い線が戻り、自己点検が止める（mutant）
  const T = CATALOG_DECIDED as Record<string, DecidedRow>;
  const saved = T["property_check_result/mgmt_guarantor"];
  delete T["property_check_result/mgmt_guarantor"];
  try {
    const m = catalogBlockForBrain(null, { env: ON });
    ok("mutant: 表の行を抜くと古い線が戻る", m.includes("資料に保証会社が書いてある時は返信（8巡目）"));
    ok("mutant: 自己点検がその行を拾う", oldMaterialReplyLines(m).some((l) => l.includes("（mgmt_guarantor）")));
  } finally { T["property_check_result/mgmt_guarantor"] = saved; }
  ok("mutant の後は戻る", oldMaterialReplyLines(catalogBlockForBrain(null, { env: ON })).length === 0);
  // 新しい行を古い型で書いた時も止まる
  const saved2 = T["property_check_result/vacate_date"];
  T["property_check_result/vacate_date"] = { lines: "資料に退去予定日がある時は返信", kb: ["7aef7138"] };
  try { ok("mutant: 新しい行を古い型で書くと自己点検が拾う", oldMaterialReplyLines(catalogBlockForBrain(null, { env: ON })).length === 1); }
  finally { T["property_check_result/vacate_date"] = saved2; }
}

// ── ⑥ 印 ──
{
  const on = catalogBlockForBrain(null, { env: ON }), off = catalogBlockForBrain(null, { env: {} });
  const mOff: Record<string, number> = {}; catalogMapMarkInto(mOff, off);
  ok("印: off は立たない", mOff.aix_catalog_decided === undefined);
  const mOn: Record<string, number> = { other: 2 }; catalogMapMarkInto(mOn, on);
  ok("印: on は届いた文の数＋1（2以上）・ほかの印は消さない", (mOn.aix_catalog_decided ?? 0) >= 2 && mOn.other === 2, JSON.stringify(mOn));
  const m2: Record<string, number> = {}; catalogDecidedMarkInto(m2, SOURCE_BRANCH_LINE);
  ok("印: 分かれ道だけなら 1", m2.aix_catalog_decided === 1);
  const e: Record<string, number> = {}; catalogDecidedMarkInto(e, ""); catalogDecidedMarkInto(e, undefined as unknown as string);
  ok("印: 空の文でも落ちない", e.aix_catalog_decided === undefined);
}

// ── ⑦ LINE の1行（check-source・CHECK_SOURCE_AXIS が on の時だけ出る） ──
ok("LINE の1行: 資料に書いてある事→返信 は無い（12/16 の決め）", !CHECK_RESULT_LINE_NOTE_BY_SOURCE.includes("資料に書いてある事→返信"));
ok("LINE の1行: 資料→物件について・出所で選ぶ", /出所で選ぶ/.test(CHECK_RESULT_LINE_NOTE_BY_SOURCE) && CHECK_RESULT_LINE_NOTE_BY_SOURCE.includes("送った資料に書いてある事→AIX【物件確認した→物件について】"));
{
  const cs = readFileSync(join(__dirname, "..", "check-source.ts"), "utf8");
  ok("check-source の頭の注釈も 12/16 の決め", !/送った資料に書いてある事を聞かれたら → 返信\r?\n/.test(cs));
}

// ── ⑧ 審査の事情の網（2026-12-28 作業員W1・#1943）: スイッチが足す文は、網（screening-sensitive の RULES）に当たる語を持たない ──
//   12/28 の DeepSeek の小さな束（cat1943b-on）で、表の文の「名義貸し」（電話をかける の行）が網に当たり、on 側のブレインの呼び出しが全部止まった（22回・比べられた問題 0）。
//   網は緩めない（お客様の事情を守る）。こちらの決まりの文の語を言い換えた（名義の貸し借り・支払いの遅れ・出どころ）。
//   取り除く表（SCREENING_STATIC_TEXTS_EXTRA）に足す道は取らない: 本番では既定 off＝足しても本番は on の時だけ呼び先が変わる。言い換えなら本番と試験で同じ。
{
  const hitsOf = (s: string) => { const out: string[] = []; let t = String(s ?? ""); for (let i = 0; i < 20; i++) { const h = screeningSensitiveSignal(t); if (!h) break; out.push(`${h.category}:${h.word}`); t = t.split(h.word).join(" "); } return out; };
  const texts: Array<[string, string]> = [
    ...decidedTexts().map((t, i) => [`表の文${i}`, t] as [string, string]),
    ["分かれ道", SOURCE_BRANCH_LINE],
    ...STATIC_FIXES.flatMap((f, i) => [f.replace, f.add].filter((x): x is string => !!x).map((t) => [`静的な文の書き換え${i}`, t] as [string, string])),
    ...RULE_FIXES.flatMap((f, i) => [f.replace, f.add].filter((x): x is string => !!x).map((t) => [`DB の行の書き換え${i}`, t] as [string, string])),
    ...PRINCIPLE_AFTER.map((p) => [`原則の後の行 ${p.id8}`, p.content] as [string, string]),
    ["資料の答えの理由", DECIDED_TOPIC_MATERIAL_WHY],
  ];
  const ONB = { AIX_CATALOG_DECIDED: "on", DOC_FACT_AIX: "on" };
  const at = (h: number) => Date.UTC(2026, 11, 28, h - 9, 0, 0);
  for (const topic of ["pet", "parking"]) for (const route of ["material", "confirm"] as const) for (const h of [10, 20]) {
    const line = decidedConfirmTopicLine({ topic, route, lines: ["相談"], why: "資料に記載なし" }, topic === "pet" ? "ペット" : "駐車場", at(h), ONB);
    if (line) texts.push([`ペット・駐車場の行 ${topic}/${route}/${h}時`, line]);
  }
  const head = decidedConfirmTopicHeadAdd([{ topic: "pet", route: "confirm", lines: [], why: "" }], ONB);
  if (head) texts.push(["ペット・駐車場の見出しの一言", head]);
  const bad = texts.map(([k, t]) => [k, hitsOf(t).join("・")]).filter(([, h]) => h);
  ok(`スイッチが足す文（${texts.length}本）は審査の事情の網に当たらない`, texts.length >= 60 && bad.length === 0, bad.map(([k, h]) => `${k}: ${h}`).join(" / "));
  // on の一覧の塊（全部の場面・地図あり／なし）が、off より網の当たりを増やさない
  const more = SCENES.flatMap((s) => [false, true].flatMap((unc) => [false, true].flatMap((map) => {
    const e = map ? { BRAIN_AIX_CATALOG_MAP: "on" } : {};
    const off = catalogBlockForBrain(s as never, { env: e, sceneUncertain: unc }), on = catalogBlockForBrain(s as never, { env: { ...e, ...ONB }, sceneUncertain: unc });
    const a = new Set(hitsOf(off)); return hitsOf(on).filter((x) => !a.has(x)).map((x) => `${s}/${unc}/${map}: ${x}`);
  })));
  ok("on の一覧の塊は off より網の当たりを増やさない（全部の場面）", more.length === 0, more.slice(0, 5).join(" / "));
  // 自己点検: 網の点検そのものが空振りしない（言い換える前の語は当たる）
  ok("自己点検: 言い換える前の語（名義貸し・滞納・出所）は当たる", hitsOf("名義貸しなど審査面で怪しい話の番").length > 0 && hitsOf("自分の事情（職業・滞納など）").length > 0 && hitsOf("① 出所で分かれる").length > 0);
}

// ── ⑧ 12/30 統括役の頼み1（#1943・#1771 ④ の答え 852ab37e・3e5abad5）: 条件広げまとめ の使う時・別の部屋について確認した の重なり ──
{
  const lineOf = (t: string, v: string) => t.split("\n").find((l) => l.includes(`（${v}）: `)) ?? "";
  const whenOf = (l: string) => (l.includes("）: ") ? l.slice(l.indexOf("）: ") + 3).split("｜")[0] : "");
  const OLD_WIDEN = "希望どおりが無く条件を広げて探した・お客様が条件を広げた";
  const OLD_OTHER = "同じ建物の別の部屋・別の間取りを聞かれた（ある／ない）";
  let seenW = 0, seenO = 0;
  for (const s of SCENES) for (const unc of [false, true]) {
    const on = catalogBlockForBrain(s as never, { env: ON, sceneUncertain: unc }), off = catalogBlockForBrain(s as never, { env: {}, sceneUncertain: unc });
    const wOn = lineOf(on, "widen"), wOff = lineOf(off, "widen"), oOn = lineOf(on, "other_room_check"), oOff = lineOf(off, "other_room_check");
    ok(`⑧ on と off で2つの行の出る場面は同じ（${s}/${unc}）`, !!wOn === !!wOff && !!oOn === !!oOff);
    if (wOff) {
      seenW++;
      ok(`⑧ off: 条件広げまとめ の使う時は今のまま（${s}/${unc}）`, whenOf(wOff) === OLD_WIDEN, wOff.slice(0, 120));
      ok(`⑧ on: 条件広げまとめ の使う時から「お客様が条件を広げた」を外し、自分で広げた後は 初回／新着（${s}/${unc}）`,
        !whenOf(wOn).includes("・お客様が条件を広げた") && whenOf(wOn).startsWith("希望どおりが無く、こちらが条件を広げて探した束。") && whenOf(wOn).includes("お客様が自分で条件を広げた")
        && whenOf(wOn).includes("初回まとめ／新着まとめ") && whenOf(wOn).includes("条件広げまとめにしない") && whenOf(wOn).includes("852ab37e"), wOn.slice(0, 160));
      ok(`⑧ on: 名指した 初回まとめ・新着まとめ は同じ一覧のピッカー（${s}/${unc}）`, /・初回まとめ[^（\n]*（normal）: /.test(on) && /・新着まとめ（new_arrival）: /.test(on));
    }
    if (oOff) {
      seenO++;
      ok(`⑧ off: 別の部屋について確認した の使う時は今のまま（${s}/${unc}）`, whenOf(oOff) === OLD_OTHER, oOff.slice(0, 120));
      const w = whenOf(oOn), iNo = w.indexOf("重ならずに"), iOver = w.indexOf("満室"), iUse = w.indexOf("こちらを使わず");
      ok(`⑧ on: 別の部屋について確認した は重ならない時だけ・満室と重なれば結果のピッカー（${s}/${unc}）`,
        iNo >= 0 && iOver > iNo && iUse > iOver && w.includes("別の部屋が募集してた") && w.includes("物件なかった") && w.includes("3e5abad5") && w.includes("e2b9458c"), oOn.slice(0, 160));
      ok(`⑧ on: 名指した 別の部屋が募集してた・物件なかった は同じ一覧の結果のピッカー（${s}/${unc}）`, /結果のピッカー（[^）\n]*別の部屋が募集してた[^）\n]*物件なかった[^）\n]*）/.test(on));
    }
  }
  ok(`⑧ 2つの行が出る場面がある（空振りしない・条件広げまとめ ${seenW}・別の部屋 ${seenO}）`, seenW >= 2 && seenO >= 2);
  // 悪い入力: 表から2行を抜くと古い文に戻る（点検が拾う）
  const T = CATALOG_DECIDED as Record<string, DecidedRow>;
  const sw = T["property_send/widen"], so = T["property_check_result/other_room_check"];
  delete T["property_send/widen"]; delete T["property_check_result/other_room_check"];
  try {
    const m = catalogBlockForBrain(null, { env: ON });
    ok("⑧ mutant: 2行を抜くと古い文に戻り、点検が拾う", whenOf(lineOf(m, "widen")) === OLD_WIDEN && whenOf(lineOf(m, "other_room_check")) === OLD_OTHER);
  } finally { T["property_send/widen"] = sw; T["property_check_result/other_room_check"] = so; }
  ok("⑧ mutant の後は戻る", whenOf(lineOf(catalogBlockForBrain(null, { env: ON }), "widen")) !== OLD_WIDEN && whenOf(lineOf(catalogBlockForBrain(null, { env: ON }), "other_room_check")) !== OLD_OTHER);
}

console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
