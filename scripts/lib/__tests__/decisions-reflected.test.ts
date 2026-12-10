// 竹内さんの決めが本番に入っているかの分け方（2026-12-06 作業員C）
// 実行: npx tsx scripts/lib/__tests__/decisions-reflected.test.ts
import { classifyDecision, switchesIn, maskNames, quotedPhrases, defaultOnInCode, worthOrder, type Ctx, type Decision, keyTerms, termsCoOccur, switchesByComment, switchStageEntries, daysSince, partialOkHint, classifyEnvSwitch, isDecisionRow, switchesNear, type SwitchState } from "../decisions-reflected";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra: unknown = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra); } };
const base = (over: Partial<Ctx> = {}): Ctx => ({ switchState: () => "absent", ledgerOf: () => [], kbIdCitedInCode: () => false, fileExists: () => false, phraseInCode: () => false, ...over });
const d = (o: Partial<Decision>): Decision => ({ key: "kb:x", src: "kb", title: "", text: "", priority: 1, tags: ["竹内さんの決定"], kbId: "abcdef12-0000-0000-0000-000000000000", ...o });

t("スイッチの名前を拾う（環境の名前の語は外す）", switchesIn("BRAIN_RULE6_OPEN_PROMISE=on で入る・LLM_TEST_MODE・AIX").join() === "BRAIN_RULE6_OPEN_PROMISE");
t("スイッチが on → 入っている", classifyDecision(d({ text: "TSUNAGI_ONE_PLACE で" }), base({ switchState: () => "on" })).status === "in");
t("スイッチが全部 off → 止めたまま", classifyDecision(d({ text: "VIEWING_SAME_DAY_ADD_ON（既定 off）" }), base({ switchState: () => "off" })).status === "built_off");
t("コードに無いスイッチ名は見ない", classifyDecision(d({ title: "新しい決め", text: "FOO_BAR_BAZ を作る予定" }), base()).status === "not_built");
t("台帳が done → 入っている", classifyDecision(d({ title: "決め" }), base({ ledgerOf: () => [{ id: 1, title: "", stage: "done", switch_name: null, kb_ids: null }] })).status === "in");
t("台帳が built_off → 止めたまま", classifyDecision(d({ title: "決め" }), base({ ledgerOf: () => [{ id: 2, title: "", stage: "built_off", switch_name: null, kb_ids: null }] })).status === "built_off");
t("台帳が todo → 台帳にあるが作りかけ", classifyDecision(d({ title: "決め" }), base({ ledgerOf: () => [{ id: 3, title: "", stage: "todo", switch_name: null, kb_ids: null }] })).status === "in_ledger");
t("コードが KB の id を引いている → 入っている", classifyDecision(d({ title: "決め" }), base({ kbIdCitedInCode: (x) => x === "abcdef12" })).status === "in");
t("applied_to のファイルがある → 入っている", classifyDecision(d({ appliedTo: "app/lib/foo.ts" }), base({ fileExists: (p) => p === "app/lib/foo.ts" })).status === "in");
t("言い回しがコードにある → 入っている", classifyDecision(d({ text: "「お申込みいただければ押さえられます」と返す" }), base({ phraseInCode: (p) => p.startsWith("お申込みいただければ") })).status === "in");
t("P0 は考え方", classifyDecision(d({ priority: 0, title: "AIX と返信の分け方" }), base()).status === "principle");
t("指示文の決め → 迷う", classifyDecision(d({ title: "返信の決め", text: "ブレインの決まりに足す" }), base()).status === "unsure");
t("何も無い → 作っていない", classifyDecision(d({ title: "店舗・事務所は仲介しない", text: "断りは短く丁寧に" }), base()).status === "not_built");
t("名前を伏せる（竹内さん・お客様は残す）", maskNames("慶次事例・未桜さん・竹内さんの決定・お客様") === "〇〇事例・〇〇さん・竹内さんの決定・お客様", maskNames("慶次事例・未桜さん・竹内さんの決定・お客様"));
t("「」の言い回し（8字以上・名前を含む物は外す）", quotedPhrases("「お申込みいただければ押さえられます」「短い」「未桜さんの件について」").join() === "お申込みいただければ押さえられます");
t("既定 on の形", defaultOnInCode("FOO_BAR", '(env.FOO_BAR ?? "").trim().toLowerCase() !== "off"') && !defaultOnInCode("FOO_BAR", '(env.FOO_BAR ?? "").trim().toLowerCase() === "on"'));
t("値打ちの順: P0→P1→新しい順", [d({ key: "a", priority: 1, createdAt: "2026-10-01" }), d({ key: "b", priority: 0 }), d({ key: "c", priority: 1, createdAt: "2026-12-01" })].sort(worthOrder).map((x) => x.key).join() === "b,c,a");
// 12/06 夜の初回の実物で混ざった3つ
t("入れないの決め＋スイッチ off → 入っている（決めどおり）", classifyDecision(d({ title: "【決定】内覧前の挨拶に物件名と待ち合わせ場所の1行は入れない（決定 No.18 を取りやめ）", text: "VIEWING_BEFORE_DETAIL" }), base({ switchState: () => "off" })).status === "in");
t("入れないの決め＋スイッチ on → 迷う（食い違いかも）", classifyDecision(d({ title: "【決定】〇〇は入れない", text: "VIEWING_BEFORE_DETAIL" }), base({ switchState: () => "on" })).status === "unsure");
t("今は作らないの決め・何も無い → 入っている", classifyDecision(d({ title: "【決定】難しい番だけ Claude が道具で調べる形は今は作らない" }), base()).status === "in");
t("条件付きの「入れない時」は作らないの決めにしない", classifyDecision(d({ title: "物件名を入れない時は確かめる", text: "FOO_BAR_X" }), base({ switchState: () => "off" })).status === "built_off");
t("試験の回し方の決め → 考え方・運用", classifyDecision(d({ src: "memory", title: "feedback-exam-waste-cut（12/05 竹内さん「試験の仕組みなおして、むだな費用削減する」" }), base()).status === "principle");
t("試験の正解の答え → 迷う", classifyDecision(d({ src: "question", title: "正解: 試験 q158（お礼・了承だけ）の正解はどれ？" }), base()).status === "unsure");
t("題の中身の語（ありふれた語を外す・金額を拾う）", keyTerms("【決定】仲介手数料 2,980円はスモラの決まり").join() === "仲介手数料,2,980円,スモラ", keyTerms("【決定】仲介手数料 2,980円はスモラの決まり").join());
t("語が1つのファイルにそろう → 迷う", classifyDecision(d({ title: "【決定】引越し業者は会社として紹介していない" }), base({ termsInCode: (w) => termsCoOccur(w, ["app/lib/company-facts.ts\n引越し業者は会社として紹介していません"]) })).status === "unsure");
t("語がばらばらのファイル → 作っていない", classifyDecision(d({ title: "【決定】火災保険は管理会社で確かめる" }), base({ termsInCode: (w) => termsCoOccur(w, ["a\n火災保険", "b\n管理会社"]) })).status === "not_built");
{
  const src = `  { name: "PROMISE_ESTIMATE_KEEP_ALT", defaultStage: { kind: "off" } }, // #69 募集終了で見積の約束を閉じず別のお部屋として残す\n  { name: "OTHER_X", defaultStage: { kind: "off" } }, // 内覧の挨拶`;
  const ent = switchStageEntries(src);
  t("switch-stage の登録の行を読む", ent.length === 2 && ent[0].name === "PROMISE_ESTIMATE_KEEP_ALT");
  t("決めの題の語が登録の説明にそろう → そのスイッチ", switchesByComment(keyTerms("【決定】見積書を約束した後に募集が終わっていた→募集終了を伝え、別の部屋の見積として約束を残す（自動で閉じない）"), ent).join() === "PROMISE_ESTIMATE_KEEP_ALT");
  t("語が少ししか合わない → つながない", switchesByComment(keyTerms("【決定】内覧の日程は返信で聞く"), ent).length === 0);
}
{
  const title = "【決定】見積書を約束した後に募集終了なら見積の約束を残す";
  t("登録の説明でつなぐ: 他の証拠が無い → 止めたまま", classifyDecision(d({ title }), base({ switchesByTerms: () => ["PROMISE_ESTIMATE_KEEP_ALT"], switchState: () => "off" })).status === "built_off");
  t("登録の説明でつなぐ: 言い回しがコードにある → 入っている（つなぎより先）", classifyDecision(d({ title, text: "「御見積書を別のお部屋でお送りします」" }), base({ switchesByTerms: () => ["PROMISE_ESTIMATE_KEEP_ALT"], switchState: () => "off", phraseInCode: () => true })).status === "in");
}
t("既定 on の形（三項で off だけ止める）", defaultOnInCode("CHECK_ORDER_TABLE", 'const v = String(process.env.CHECK_ORDER_TABLE ?? "").trim().toLowerCase();\n  // 既定 on\n  return v === "shadow" ? "shadow" : v === "off" ? "off" : "on";') && !defaultOnInCode("FOO_X", 'const v = String(env.FOO_X ?? "").trim(); return v === "on" ? "on" : "off";'));
// 12/11 作業員D（統括役の頼み a・b）: pct は一部だけ・日数・★（決めの向きが off かも）・一部でよい の印
{
  const st = (m: Record<string, SwitchState>) => (n: string): SwitchState => m[n] ?? "absent";
  t("pct だけ → 一部だけ（pct:N を理由に）", (() => { const v = classifyDecision(d({ text: "FOO_ONE_X と FOO_TWO_X" }), base({ switchState: st({ FOO_ONE_X: "partial", FOO_TWO_X: "off" }), stageLabel: () => "pct:50" })); return v.status === "partial" && /FOO_ONE_X=pct:50/.test(v.why) && !v.partialOk; })());
  t("all と pct が混ざる → 入っている", classifyDecision(d({ text: "FOO_ONE_X と FOO_TWO_X" }), base({ switchState: st({ FOO_ONE_X: "partial", FOO_TWO_X: "on" }) })).status === "in");
  t("入れないの決め＋pct → 迷う（食い違いかも）", classifyDecision(d({ title: "【決定】〇〇は入れない", text: "FOO_ONE_X" }), base({ switchState: st({ FOO_ONE_X: "partial" }) })).status === "unsure");
  t("「一部でよい」の決め → 印 partialOk", classifyDecision(d({ text: "FOO_ONE_X は一部の会話のままでよいと決めた" }), base({ switchState: st({ FOO_ONE_X: "partial" }) })).partialOk === true);
  t("「既定 off」の作りの状態だけなら一部でよいにしない", !partialOkHint("FOO_ONE_X（既定 off）を pct:50 から all へ上げる"));
  t("登録の説明でつないだスイッチが pct → 一部だけ", classifyDecision(d({ title: "【決定】見積書を約束した後に募集終了なら見積の約束を残す" }), base({ switchesByTerms: () => ["PROMISE_ESTIMATE_KEEP_ALT"], switchState: st({ PROMISE_ESTIMATE_KEEP_ALT: "partial" }) })).status === "partial");
  t("止めたまま＋近くに「off のままでよいと決めた」→ ★", classifyDecision(d({ text: "FOO_ONE_X は off のままでよいと決めた" }), base({ switchState: st({ FOO_ONE_X: "off" }) })).offHint === true);
  t("止めたまま＋「既定 off」だけ → ★にしない", classifyDecision(d({ text: "FOO_ONE_X（既定 off）で作った" }), base({ switchState: st({ FOO_ONE_X: "off" }) })).offHint === false);
  t("止めたまま＋名簿の外のスイッチが全部 B → ★", classifyDecision(d({ text: "FOO_ONE_X で作った" }), base({ switchState: st({ FOO_ONE_X: "off" }), envClass: () => "B" })).offHint === true);
  t("日数: JST の日付の差", daysSince("2026-11-30T15:30:00Z", Date.parse("2026-12-11T00:00:00Z")) === 10 && daysSince(null) === null && daysSince("2026-12-11T00:00:00Z", Date.parse("2026-12-10T00:00:00Z")) === 0);
  t("名簿の外の分け: 既定 off＋戻す注記 → B／注記なし → C／既定 on → A", classifyEnvSwitch("FOO_ONE_X", ['if (process.env.FOO_ONE_X === "on") {', "// 戻す: FOO_ONE_X=on"]) === "B" && classifyEnvSwitch("FOO_ONE_X", ['if (process.env.FOO_ONE_X === "on") {']) === "C" && classifyEnvSwitch("FOO_ONE_X", ['(process.env.FOO_ONE_X ?? "") !== "off"']) === "A");
  t("決めの行: 【決定】・竹内さんの承認", isDecisionRow({ title: "【決定】x" }) && isDecisionRow({ title: "x", insight: "竹内さんが承認" }) && !isDecisionRow({ title: "x", insight: "実装の知見" }));
  t("近くの★は同じ文の中だけ", (() => { const r = switchesNear("FOO_ONE_X を足した。別の物は止めると決めた"); return r.length === 1 && r[0].offHint === false; })());
}
console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);

