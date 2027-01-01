// 竹内さんの決めが本番に入っているかの分け方（2026-12-06 作業員C）
// 実行: npx tsx scripts/lib/__tests__/decisions-reflected.test.ts
import { readAsEnvSwitch } from "../decisions-reflected"; // 2027-01-02 統括役・別の1行
import { classifyDecision, switchesIn, maskNames, quotedPhrases, defaultOnInCode, worthOrder, type Ctx, type Decision, keyTerms, termsCoOccur, switchesByComment, switchStageEntries, switchesCitingKbOf, KB_SUPERSEDED_AFTER_RE, daysSince, partialOkHint, classifyEnvSwitch, isDecisionRow, switchesNear, type SwitchState, type LedgerRow } from "../decisions-reflected";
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
// 2026-12-31 統括役（台帳 #1923）: 名簿の注記が決めの id を引くスイッチを本文のスイッチと同じに扱う（前は「コードが id を引く」で入っているに数えた）
{
  // 実物の形（app/lib/switch-stage.ts の2行・12/31）。2行目は「4ea97ead を上書き」＝上書きされる側の id
  const src = `  { name: "REPLY_BREAKS_BY_LENGTH", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB ad98546a）: 返信の段落の空行を通の長さで整える\n  { name: "GREETING_OVERNIGHT_CONTINUATION", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d・4ea97ead を上書き）: 続きの番でも一晩空いて返す時は\n  { name: "HEX_NEIGHBOR_X", defaultStage: { kind: "off" } }, // 1ad98546a2 の様な長い16進の一部は別の id`;
  const ent = switchStageEntries(src);
  t("名簿の注記がその id を引くスイッチ", switchesCitingKbOf(ent, "ad98546a").join() === "REPLY_BREAKS_BY_LENGTH", switchesCitingKbOf(ent, "ad98546a"));
  t("頭8字だけで引く（36字の id でも）", switchesCitingKbOf(ent, "c6b63c7d-0000-0000-0000-000000000000").join() === "GREETING_OVERNIGHT_CONTINUATION");
  t("「<id> を上書き」の id はつながない", switchesCitingKbOf(ent, "4ea97ead").length === 0 && KB_SUPERSEDED_AFTER_RE.test(" を上書き）") && !KB_SUPERSEDED_AFTER_RE.test("）: 返信の"));
  t("前後が16進の字なら別の id の一部", switchesCitingKbOf(ent, "ad98546a").includes("HEX_NEIGHBOR_X") === false && switchesCitingKbOf(ent, "zz").length === 0 && switchesCitingKbOf(ent, "kb").length === 0 && switchesCitingKbOf(ent, "").length === 0);
  t("8字の16進でない id はつながない（w1・kb・空）", switchesCitingKbOf(ent, "w1").length === 0 && switchesCitingKbOf(ent, "kb").length === 0 && switchesCitingKbOf(ent, "").length === 0);
  t("注記の大文字の id も引く", switchesCitingKbOf(switchStageEntries("  { name: \"UPPER_X\", defaultStage: { kind: \"off\" } }, // KB 9E0EF8E5 の決め"), "9e0ef8e5").join() === "UPPER_X");
  const st = (m: Record<string, "on" | "off" | "partial" | "absent">) => (n: string) => m[n] ?? "absent";
  const kbD = d({ title: "【決定】返信の段落の空行は通の長さで", kbId: "ad98546a-1111-2222-3333-444444444444" });
  const reg = (id8: string) => switchesCitingKbOf(ent, id8);
  // 前の答え（名簿のつながりの口が無い＝今までの数え）は「コードが id を引く」で入っている
  t("前: 口が無いと KB の引用で入っている（12/31 に 16本がこれで隠れていた）", classifyDecision(kbD, base({ kbIdCitedInCode: () => true, switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }) })).status === "in");
  const off = classifyDecision(kbD, base({ kbIdCitedInCode: () => true, switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg }));
  t("名簿の注記のスイッチが全部 off → 止めたまま（KB の引用より先）", off.status === "built_off" && off.switches.join() === "REPLY_BREAKS_BY_LENGTH" && /REPLY_BREAKS_BY_LENGTH/.test(off.why), off);
  t("名簿の注記のスイッチが on → 入っている", classifyDecision(kbD, base({ switchState: st({ REPLY_BREAKS_BY_LENGTH: "on" }), switchesCitingKb: reg })).status === "in");
  t("名簿の注記のスイッチが pct → 一部だけ", classifyDecision(kbD, base({ switchState: st({ REPLY_BREAKS_BY_LENGTH: "partial" }), switchesCitingKb: reg })).status === "partial");
  t("名簿のスイッチがコードに無い（absent）なら つながない＝今までどおり", classifyDecision(kbD, base({ kbIdCitedInCode: () => true, switchState: () => "absent", switchesCitingKb: reg })).status === "in");
  t("本文のスイッチが on なら名簿の off が増えても入っている", classifyDecision({ ...kbD, text: "TSUNAGI_ONE_PLACE で" }, base({ switchState: st({ TSUNAGI_ONE_PLACE: "on", REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg })).status === "in");
  const over = classifyDecision(d({ title: "【決定】続きの番の挨拶（古い決め）", kbId: "4ea97ead-0000-0000-0000-000000000000" }), base({ kbIdCitedInCode: () => true, switchState: st({ GREETING_OVERNIGHT_CONTINUATION: "off" }), switchesCitingKb: reg }));
  t("上書きされる側の決めは、上書きするスイッチが off でも止めたままにしない（今の本番は古い決めのまま）", over.status === "in" && over.switches.length === 0, over);
  t("台本が名簿の口を ctx に渡し、決めごとの訳も json に出す", (() => { const src = require("node:fs").readFileSync("scripts/check-decisions-reflected.ts", "utf8"); return /switchesCitingKb:\s*\(id8: string\) => switchesCitingKbOf\(stageEntries, id8\)/.test(src) && /status: v\.status, why: v\.why/.test(src); })());
  t("名簿が off のスイッチの台帳の行も引く（ledgerOf に名簿のスイッチが渡る）", (() => { const calls: string[] = []; classifyDecision(kbD, base({ switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg, ledgerOf: (_x, sw) => { calls.push(sw.join()); return []; } })); return calls.includes("REPLY_BREAKS_BY_LENGTH"); })());
  // 12/31 同じ夜: 直す前と後で分けが変わった28件を目で読み、注記のつなぎを使わない時を3つ足した（P0・作らない／入れない・決め自身の台帳の on）
  const row = (id: number, stage: string): LedgerRow => ({ id, title: "", stage, switch_name: null, kb_ids: null });
  const p0 = classifyDecision(d({ title: "絶対ルール: 判断はすべてブレイン基準", kbId: "ad98546a-1111-2222-3333-444444444444", priority: 0 }), base({ kbIdCitedInCode: () => true, switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg }));
  t("P0 は注記のスイッチが off でも止めたままにしない（拠り所として引かれるだけ・9eb6aa9c）", p0.status === "in" && p0.switches.length === 0, p0);
  t("札「絶対・最優先」も同じ", classifyDecision(d({ title: "判断はブレイン基準", kbId: "ad98546a-1111-2222-3333-444444444444", tags: ["絶対・最優先"] }), base({ kbIdCitedInCode: () => true, switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg })).status === "in");
  const neg = classifyDecision(d({ title: "【決定】前向きな返事の返信に内覧のお誘いを必ずには入れない", kbId: "ad98546a-1111-2222-3333-444444444444" }), base({ switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg, ledgerOf: () => [row(2008, "testing")] }));
  t("作らない・入れないの決めは注記の off を「決めどおり」と読まない（0a30aab7＝実らせるスイッチが off）", neg.status === "built_off" && /#2008 が testing/.test(neg.why) && neg.switches.length === 0, neg);
  const onRow = classifyDecision(kbD, base({ switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg, ledgerOf: () => [row(1435, "on")] }));
  t("注記のスイッチが全部 off でも決めの台帳の行が on なら入っている（9e0ef8e5＝毎朝の点検 #1435）", onRow.status === "in" && /#1435 が on/.test(onRow.why) && onRow.switches.length === 0, onRow);
  const doneRow = classifyDecision(kbD, base({ switchState: st({ REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg, ledgerOf: () => [row(1750, "done")] }));
  t("台帳の行が done だけなら止めたまま（試験の正解の見直しの行もある・c51dda3e）", doneRow.status === "built_off" && /#1750 は done/.test(doneRow.why), doneRow);
  const bodyOff = classifyDecision({ ...kbD, text: "TSUNAGI_ONE_PLACE で" }, base({ switchState: st({ TSUNAGI_ONE_PLACE: "off", REPLY_BREAKS_BY_LENGTH: "off" }), switchesCitingKb: reg, ledgerOf: () => [row(1435, "on")] }));
  t("本文のスイッチが off なら台帳が on でも今までどおり止めたまま（食い違いを出す）", bodyOff.status === "built_off" && /TSUNAGI_ONE_PLACE/.test(bodyOff.why) && /食い違う/.test(bodyOff.why), bodyOff);
  t("本文の off＋注記の on なら入っている（d6391352＝KEEP_WARM は off・KEEP_WARM_BUSY が on）", classifyDecision({ ...kbD, text: "TSUNAGI_ONE_PLACE で" }, base({ switchState: st({ TSUNAGI_ONE_PLACE: "off", REPLY_BREAKS_BY_LENGTH: "on" }), switchesCitingKb: reg })).status === "in");
}
// 2027-01-02 統括役（台帳の行の無い決め 137本のうち、定数の名前をスイッチと数えた 54本）: 環境のスイッチとして読む形だけをスイッチにする
{
  const code = [
    'const keepRe = readRegexVar(files.searchAudit, "KEEP_STEP");',
    'if (j.reasonCodes.includes("AD_HIGH")) score -= 3;',
    'code: "SENSITIVE_CASE", pass: "meta"',
    'const key = process.env.SCREENING_ADMIN_SUPABASE_SERVICE_ROLE_KEY;',
    'if (process.env.BRAIN_OWNER_BOOK === "on") cards = book();',
    'const on = stagedOn("WRITER_OWNER_BOOK", convId);',
    'const x = ss.stagedOn(\'REPLY_BREAKS_BY_LENGTH\', id);',
    'if (await stageOnNow("BRAIN_DEMOTE_CLOSED_ACK")) {}',
    'const v = env["EXAM_NIGHT_FOO"];',
  ].join("\n");
  t("env.X の読み → スイッチ", readAsEnvSwitch("BRAIN_OWNER_BOOK", code));
  t("段の読み stagedOn・ss.stagedOn・stageOnNow・env[\"X\"] → スイッチ", ["WRITER_OWNER_BOOK", "REPLY_BREAKS_BY_LENGTH", "BRAIN_DEMOTE_CLOSED_ACK", "EXAM_NIGHT_FOO"].every((n) => readAsEnvSwitch(n, code)));
  t("定数の名前を文字で渡すだけ（readRegexVar・理由の札・最終の点検の札）→ スイッチでない", ["KEEP_STEP", "AD_HIGH", "SENSITIVE_CASE"].every((n) => !readAsEnvSwitch(n, code)));
  t("鍵の名前は env で読まれてもスイッチでない", !readAsEnvSwitch("SCREENING_ADMIN_SUPABASE_SERVICE_ROLE_KEY", code) && !readAsEnvSwitch("BLOB_READ_WRITE_TOKEN", "process.env.BLOB_READ_WRITE_TOKEN"));
  t("名前の形でない物は見ない", !readAsEnvSwitch("brainOwnerBook", "env.brainOwnerBook") && !readAsEnvSwitch("KEEP", "env.KEEP"));
}
console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);

