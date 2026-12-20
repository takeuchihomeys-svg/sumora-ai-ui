// 出所で選ぶ（app/lib/check-source.ts・CHECK_SOURCE_AXIS）
// 実行: npx tsx app/lib/__tests__/check-source.test.ts（自己完結ハーネス。全 PASS で exit 0）
import { docFactAixOn, aboutKindFor, checkSourceAxisOn, pickerSourceOf, checkPathLabel, undecidedPickers, checkSourceSchemaNote, sourceAxisDecision, relabelCheckMoves, PICKER_SOURCES } from "../check-source";
import { resolveCheckKindWithBrain, brainCheckPatternSchemaField } from "../brain-check-pattern";
import { propertyCheckKindFor, buildAixLineNote, availabilityFirstKind } from "../aix-taxonomy";
import { judgeExamplesBrainText, type JudgeExample } from "../brain-judge-examples";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${(e as Error).message}`); console.log(`  ✗ ${name}: ${(e as Error).message}`); }
}
function eq<T>(a: T, b: T, m = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); }
function ok(c: unknown, m = "") { if (!c) throw new Error(m || "not ok"); }

const ON = { CHECK_SOURCE_AXIS: "on" };
const OFF = {};
function withEnv<T>(env: Record<string, string>, fn: () => T): T {
  const prev = process.env.CHECK_SOURCE_AXIS;
  if (env.CHECK_SOURCE_AXIS) process.env.CHECK_SOURCE_AXIS = env.CHECK_SOURCE_AXIS; else delete process.env.CHECK_SOURCE_AXIS;
  try { return fn(); } finally { if (prev === undefined) delete process.env.CHECK_SOURCE_AXIS; else process.env.CHECK_SOURCE_AXIS = prev; }
}

console.log("■ 表");
it("既定は off", () => eq(checkSourceAxisOn(OFF), false));
it("on で読む", () => eq(checkSourceAxisOn(ON), true));
it("空きの有無は 物件確認した（listing）", () => { eq(pickerSourceOf("available")?.source, "listing"); eq(pickerSourceOf("unavailable")?.source, "listing"); });
it("入居日: 資料に空室→物件について（document）／記載なし→管理会社（mgmt）", () => {
  eq(pickerSourceOf("about_move_in")?.source, "document");
  ok(/物件について→入居日について/.test(checkPathLabel("about_move_in") ?? ""));
  eq(pickerSourceOf("mgmt_move_in")?.source, "mgmt");
  ok(/^確認した（条件・交渉）→管理会社に確認した/.test(checkPathLabel("mgmt_move_in") ?? ""));
});
it("同じ細目でも 物件について から開くと出所が変わる", () => {
  eq(pickerSourceOf("mgmt_pet")?.source, "mgmt");
  eq(pickerSourceOf("mgmt_pet", "about")?.source, "document");
  eq(pickerSourceOf("sent_equipment")?.source, "document");
  eq(pickerSourceOf("mgmt_availability")?.source, "unused");
  eq(pickerSourceOf("mgmt_company")?.source, "mgmt");
  eq(pickerSourceOf("mgmt_initial_cost", "about")?.path, "物件確認した→物件について→初期費用について");
});
it("mgmt_* の名前は全部 確認した（条件・交渉）か 審査について（物件確認した で呼ばない）", () => {
  for (const [k, v] of Object.entries(PICKER_SOURCES)) if (/^mgmt_/.test(k)) ok(!/^物件確認した/.test(v.path), k);
});
it("決まらないピッカーは無い（12/18 竹内さん S1b「使わない」で 入居日確認した も決まった）", () => {
  const u = undecidedPickers();
  eq(u.map((x) => x.key), []);
  eq(PICKER_SOURCES.move_in_date.source, "unused");
  for (const x of u) ok(/問い S\d/.test(x.basis), x.key);
});
it("ブレインの欄の1文は on の時だけ（off はプロンプトが1文字も変わらない）", () => {
  eq(checkSourceSchemaNote(OFF), "");
  ok(/null にしない/.test(checkSourceSchemaNote(ON)));
  const off = withEnv(OFF, () => brainCheckPatternSchemaField({}));
  const on = withEnv(ON, () => brainCheckPatternSchemaField(ON));
  ok(!/出所で選ぶ/.test(off)); ok(/出所で選ぶ/.test(on));
  ok(on.startsWith(off.slice(0, off.length - 3)), "on は off の後ろに足すだけ");
});

console.log("■ 決め方");
it("ブレイン availability・決まりが条件・空きを聞いていない → 条件（管理会社）", () =>
  eq(sourceAxisDecision({ brainSaysAvailability: true, brainEmpty: false, ruleIsCondition: true, ruleEmpty: false, customerAsksAvailability: false, decisionSource: "llm" }), "condition_over_availability"));
it("空きも聞いている → 募集状況のまま", () =>
  eq(sourceAxisDecision({ brainSaysAvailability: true, brainEmpty: false, ruleIsCondition: true, ruleEmpty: false, customerAsksAvailability: true, decisionSource: "llm" }), "keep"));
it("両方空・answerable_direct(check) → availability", () =>
  eq(sourceAxisDecision({ brainSaysAvailability: false, brainEmpty: true, ruleIsCondition: false, ruleEmpty: true, customerAsksAvailability: false, decisionSource: "rule:answerable_direct(check)" }), "availability_from_check"));
it("両方空・promise:check → availability", () =>
  eq(sourceAxisDecision({ brainSaysAvailability: false, brainEmpty: true, ruleIsCondition: false, ruleEmpty: true, customerAsksAvailability: false, decisionSource: "promise:check" }), "availability_from_check"));
it("両方空・answerable_direct(check_question) → 決まらない", () =>
  eq(sourceAxisDecision({ brainSaysAvailability: false, brainEmpty: true, ruleIsCondition: false, ruleEmpty: true, customerAsksAvailability: false, decisionSource: "rule:answerable_direct(check_question)" }), "undecided"));

console.log("■ resolveCheckKindWithBrain");
const parking = propertyCheckKindFor("mgmt_parking");
it("off は今まで通り（条件の話題を募集状況に寄せる）", () => withEnv(OFF, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "availability", ruleKind: parking, ruleDecided: false, env: OFF, decisionSource: "llm", customerText: "駐車場ありますか" });
  eq(r.kind?.ui_button, "物件確認した（募集状況）"); eq(r.source, "brain");
}));
it("on: 駐車場だけ聞かれた → 確認した（条件・交渉）の mgmt_parking", () => withEnv(ON, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "availability", ruleKind: parking, ruleDecided: false, env: ON, decisionSource: "llm", customerText: "駐車場ありますか" });
  eq(r.kind?.check_pattern, "mgmt_parking"); eq(r.source, "axis");
}));
it("on: 空きと駐車場を聞かれた → 募集状況（話題つき）のまま", () => withEnv(ON, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "availability", ruleKind: parking, ruleDecided: false, env: ON, decisionSource: "llm", customerText: "まだ空いてますか？駐車場ありますか" });
  eq(r.kind?.ui_button, availabilityFirstKind("x").ui_button); eq(r.source, "brain");
}));
it("on: answerable_direct(check) で両方空 → 物件確認した（募集状況）", () => withEnv(ON, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: null, ruleKind: null, ruleDecided: false, env: ON, decisionSource: "rule:answerable_direct(check)", customerText: "こちらどうですか" });
  eq(r.kind?.ui_button, "物件確認した（募集状況）"); eq(r.source, "axis");
}));
it("on: 出所が決まらない番は空のまま印 axis_undecided", () => withEnv(ON, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: null, ruleKind: null, ruleDecided: false, env: ON, decisionSource: "rule:answerable_direct(check_question)", customerText: "敷礼0ですか" });
  eq(r.kind, null); eq(r.source, "axis_undecided");
}));
it("on: 決まりが AIX を決めた番は今まで通り", () => withEnv(ON, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "availability", ruleKind: parking, ruleDecided: true, env: ON, decisionSource: "signal:scene_S3", customerText: "駐車場" });
  eq(r.source, "rule");
}));
it("on: 他の AIX は触らない", () => withEnv(ON, () => {
  const r = resolveCheckKindWithBrain({ finalAix: "estimate_sheet", brainValue: null, ruleKind: null, ruleDecided: false, env: ON, decisionSource: "rule:answerable_direct(check)" });
  eq(r.kind, null); eq(r.source, "rule");
}));

console.log("■ 名前（LINE の1行・判断の手本）");
it("off: 細目が空の LINE の1行は今まで通り", () => withEnv(OFF, () => eq(buildAixLineNote("property_check_result", null), "回答を AIX【物件確認した（募集状況）】で送る")));
it("on: 細目が空なら1つの名前で呼ばない", () => withEnv(ON, () => ok(/出所で選ぶ/.test(buildAixLineNote("property_check_result", null)))));
it("on: available は 物件確認した→物件あった（今までは 確認した（条件・交渉）と書いていた）", () => withEnv(ON, () => eq(buildAixLineNote("property_check_result", "available"), "回答を AIX【物件確認した→物件あった】で送る")));
it("off: available の今までの書き方（取り違えの実物）", () => withEnv(OFF, () => ok(/確認した（条件・交渉）/.test(buildAixLineNote("property_check_result", "available")))));
it("手本の書き方: mgmt_equipment は 確認した（条件・交渉）", () =>
  eq(relabelCheckMoves("AIX【物件確認した（property_check_result）／mgmt_equipment】"), "AIX【確認した（条件・交渉）→管理会社に確認した→設備（mgmt_equipment）】"));
it("手本の書き方: available は 物件確認した→物件あった", () =>
  eq(relabelCheckMoves("AIX【物件確認した（property_check_result）／available】＋AIX【見積書送る（estimate_sheet）】"), "AIX【物件確認した→物件あった（available）】＋AIX【見積書送る（estimate_sheet）】"));
it("手本の書き方: ブレイン側の形・表に無い値は変えない", () => {
  eq(relabelCheckMoves("AIX【物件確認した／mgmt_move_in】"), "AIX【確認した（条件・交渉）→管理会社に確認した→入居可能日（mgmt_move_in）】");
  eq(relabelCheckMoves("AIX【物件確認した／zzz】"), "AIX【物件確認した／zzz】");
  eq(relabelCheckMoves("AIX【物件確認した】"), "AIX【物件確認した】");
});
const ex: JudgeExample = { scene: "property_question", customer: "駐車場ありますか", state: "-", brain: "AIX【物件確認した／availability】", actual: "AIX【物件確認した（property_check_result）／mgmt_parking】" } as unknown as JudgeExample;
it("判断の手本の文: off は今まで通り・on は出所の名前", () => {
  const off = withEnv(OFF, () => judgeExamplesBrainText([ex]));
  const on = withEnv(ON, () => judgeExamplesBrainText([ex]));
  ok(/物件確認した（property_check_result）／mgmt_parking/.test(off));
  ok(/確認した（条件・交渉）→管理会社に確認した→駐車場（mgmt_parking）/.test(on));
});

console.log("■ 資料の事実は全部 AIX（DOC_FACT_AIX）");
it("既定は off", () => eq(docFactAixOn({}), false));
it("駐車場は 物件について→その他物件の事", () => { const k = aboutKindFor("mgmt_parking", "駐車場"); eq(k.ui_button, "物件について"); ok(/物件について→その他物件の事/.test(k.note)); });
it("入居日・設備は専用のピッカー", () => { eq(aboutKindFor("mgmt_move_in").check_pattern, "about_move_in"); eq(aboutKindFor("mgmt_equipment").check_pattern, "sent_equipment"); });
it("印 +doc_fact_aix の番は on で 物件について・off は今まで通り", () => {
  const prev = process.env.DOC_FACT_AIX;
  const a = { finalAix: "property_check_result", brainValue: null, ruleKind: parking, ruleDecided: false, decisionSource: "rule:contract_terms_in_material+doc_fact_aix", customerText: "駐車場ありますか" };
  delete process.env.DOC_FACT_AIX; const off = resolveCheckKindWithBrain({ ...a, env: {} });
  process.env.DOC_FACT_AIX = "on"; const on = resolveCheckKindWithBrain({ ...a, env: { DOC_FACT_AIX: "on" } });
  if (prev === undefined) delete process.env.DOC_FACT_AIX; else process.env.DOC_FACT_AIX = prev;
  eq(off.kind?.ui_button, "確認した（条件・交渉）"); eq(on.kind?.ui_button, "物件について");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log(" - " + f); process.exit(1); }
