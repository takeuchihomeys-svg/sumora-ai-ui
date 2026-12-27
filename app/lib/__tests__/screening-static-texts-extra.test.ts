// 2026-12-12 作業員R3: 網に通す前に取り除く決まった文の足し分（SCREENING_STATIC_TEXTS_EXTRA・既定 off）。
//   ①足した文は今のコードの文と一字一句同じ（コードの文が変わったら落ちる＝静かに効かなくなるのを止める）
//   ②on で外れて網に当たらない・off は今まで通り当たる ③お客様の本当の事情は on でも当たる ④一字でも違えば外れない
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screeningSensitiveSignal } from "../screening-sensitive";
import { SCREENING_STATIC_TEXTS_EXTRA, stripScreeningStaticExtra, screeningStaticExtraOn } from "../screening-static-texts-extra";
import { buildContractTermsNote } from "../contract-terms-question";
import { GUARANTOR_TYPE_SCREENING_NOTE, GUARANTOR_TYPE_SENTENCE, GUARANTOR_CHECK_SENTENCE } from "../guarantor-companies";
import { AIX_PICKERS } from "../aix-pickers";
import { deskInputLabel } from "../aix-desk-cards-build";
import { stripScreeningStaticTexts } from "../screening-static-texts";
import { buildPhaseProhibitionNote } from "../line-reply-prompts";
import { GUIDE_WHY } from "../check-order-guide";
import { ANSWER_SOURCE_FORM } from "../compose-value-slots";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const src = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");

// 2026-12-15 作業員W4: 手で書いた7本＋本質の帯の出所の札（answer-source の7種類＋スタッフだけの3つ＝10本）
// 2026-12-24 W1: rt-main-1223 のログで残った決まりの文・資料の字 4本を末尾に（前の18本の並びは変えない）
// 2026-12-25 W1（統括役の決め・DB の文の例外）: そのうちナレッジ f73752d8 の1本を外した（お客様の文の写しを持つ行）＝21本
// 2026-12-28 作業員W1（台帳 #1972・案A）: 元の定義から取る2本（信用系の種類の説明・札の入力欄の国籍の欄）を末尾に＝23本（前の21本の並びは変えない）
ok(SCREENING_STATIC_TEXTS_EXTRA.length === 23, `23本（${SCREENING_STATIC_TEXTS_EXTRA.length}）`);
ok(SCREENING_STATIC_TEXTS_EXTRA.slice(7, 17).every((x) => x.startsWith("［出所: ") && x.endsWith("・")), "8本目から出所の札");
const [t2Missing, t8Why, allowNote, k1Line, deskCard, screeningPickerLabels, screeningTitle] = SCREENING_STATIC_TEXTS_EXTRA;

// ① 出どころの文と同じ
ok(src("check-order.ts").includes(`missing: ["${t2Missing}"]`), "check-order T2 の missing と同じ");
ok(GUIDE_WHY.T8_cost.why === t8Why, "check-order-guide T8 の why と同じ");
for (const ph of ["proposing", "viewing"]) ok(buildPhaseProhibitionNote(ph).includes(allowNote), `${ph} の禁止の注記に入っている`);
ok(src("line-reply-prompts.ts").includes(`（${allowNote}）`) || src("line-reply-prompts.ts").includes(`"${allowNote}"`), "allowNote は line-reply-prompts の文");
ok(src("line-reply-prompts.ts").includes(`→ ${k1Line}`), "パターンK1 の1行と同じ");
ok(deskCard.includes("72b25e63") === false && deskCard.startsWith("竹内さんの決定: 名義貸し"), "札の文（KB 72b25e63 の題の頭）");
// 2026-12-15 作業員W2: 札（mgmt_screening）の入力欄の行＝aix-pickers の screening_topic の選択肢の名前（保証人について の次が 外国籍について）
ok(/label: "保証人について", when: "" \},\s*\{ value: "nationality", label: "外国籍について"/.test(src("aix-pickers.ts")) && screeningPickerLabels === "保証人について／外国籍について", "aix-pickers の screening_topic の選択肢の並びと同じ");
// 題の行＝KB 2cefbfef の題の一節（DB の文・題を書き換えたら cron の DESK_CARD_SCREENING_WATCH と朝の1行が知らせる）
ok(screeningTitle.startsWith("中に審査内容の選択肢") && screeningTitle.includes("外国籍"), "札の題の一節（KB 2cefbfef）");

// ② off は今まで通り当たる・on で外れる（試験のログに出た行の形そのまま）
const lines = [
  `- 足りない情報（確かめる事）: ${t2Missing}。（型は場面と記録から）`,
  `T8 費用を聞かれた番。なぜ: ${t8Why}。足りない情報（確かめる事）: 対象の物件が決まっているか`,
  `・審査面・保証会社への自発的言及（挨拶テンプレと重複・物件未確定で保証会社は決まらない）（${allowNote}） → 削除（お客様が審査不安を口にした時のみ回答）`,
  `→ ${k1Line}`,
  `・申請の約束の後のお礼は AIX【確認した→初期費用について】／72b25e63 ${deskCard}進め方を打ち合わせる`,
  `入力欄・確認事項: 誰に確認したか（確認した（条件・交渉））（管理会社に確認した／代表に確認した）／審査内容（AIX【審査について】）（審査の結果について／職業・収入について／名義について／${screeningPickerLabels}）／契約者の名義（ご本人／ご家族・パートナー）`,
  `竹内さんの決定: 84519320 【決定】AIX【確認した→管理会社に確認した】に新しいピッカー『審査について（ご相談）』を作る — 名義・保証人の有無・職／2cefbfef 【決定】AIX に新しく【審査について】のボタンを作る — ${screeningTitle}を／a0c5ecf0 `,
];
for (const l of lines) {
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, false)) !== null, `off は当たる: ${l.slice(0, 30)}`);
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, true)) === null, `on で外れる: ${l.slice(0, 30)}`);
}
// 本番の口（stripScreeningStaticTexts）は既定 off＝今まで通り
ok(screeningSensitiveSignal(stripScreeningStaticTexts(lines[0])) !== null, "既定 off の本番の口は変わらない");

// ③ 同じ通にお客様の本当の事情があれば on でも当たる
ok(screeningSensitiveSignal(stripScreeningStaticExtra(`${lines[0]}\nお客様: 去年出所しました`, true))?.category === "前科", "お客様の出所は当たる");
ok(screeningSensitiveSignal(stripScreeningStaticExtra(`${lines[2]}\nお客様: カードの滞納があって不安です`, true))?.category === "借金・滞納・信用", "お客様の滞納は当たる");
ok(screeningSensitiveSignal(stripScreeningStaticExtra(`${lines[3]}\nお客様: 夜職なのですが大丈夫ですか`, true)) !== null, "お客様の夜職は当たる");
ok(screeningSensitiveSignal(stripScreeningStaticExtra(`${lines[4]}\nお客様: 彼氏の名義で借りたい`, true))?.category === "他人の名義", "お客様の名義は当たる");

// ④ 一字でも違えば外れない
ok(screeningSensitiveSignal(stripScreeningStaticExtra(t2Missing.replace("会話", "かいわ"), true)) !== null, "一字違いは残る");
ok(screeningSensitiveSignal(stripScreeningStaticExtra(allowNote.slice(1), true)) !== null, "頭が欠けると残る");

// ⑤ 確かめる順番の材料（check-order-guide の型ごとの「なぜ＋足りない情報」）は、12型とも on で網に当たらない（T2・T8 が「出所」で止めていた＝試験の null の主因）
import { TYPE_INTENT } from "../check-order";
for (const [id, g] of Object.entries(GUIDE_WHY)) {
  const t = `【確かめる順番（材料・竹内さんの型「${g.label}」）】なぜ: ${g.why}${TYPE_INTENT[id]?.missing.length ? `。足りない情報（確かめる事）: ${TYPE_INTENT[id].missing.join("／")}` : ""}`;
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(t, true)) === null, `${id} は on で当たらない`);
}
ok(screeningSensitiveSignal(`なぜ: ${GUIDE_WHY.T2_question_fact.why}。足りない情報（確かめる事）: ${TYPE_INTENT.T2_question_fact.missing.join("／")}`) !== null, "T2 は off で当たる（今の止まり）");

// 8字未満は置かない
ok(SCREENING_STATIC_TEXTS_EXTRA.every((s) => s.length >= 8), "全部 8字以上");
// 2026-12-15 作業員W4: 本質の帯の出所の札（turn-contract の srcOf の形そのまま）は on で外れ、お客様の「出所」は残る
ok(src("turn-contract.ts").includes("［出所: ${answerSourceLabel(p.source)}・"), "turn-contract の srcOf の形と同じ");
for (const l of ["→ 返信で答える：築年数を確認して伝える［出所: 資料の値・確認が要る］", "→ 約束する：管理会社に確認［出所: スタッフだけ（管理会社）・確認が要る］", "［出所: 会話で分かっている事・言い切れる］"]) {
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, false)) !== null, `off は当たる: ${l.slice(-20)}`);
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, true)) === null, `on で外れる: ${l.slice(-20)}`);
}
ok(screeningSensitiveSignal(stripScreeningStaticExtra("［出所: 資料の値・確認が要る］\nお客様: 去年出所しました", true))?.category === "前科", "お客様の出所は残る");
// 2026-12-16 作業員W4: 書き手の値の札の「- 答えの書き方（出所 <kind>）: <form>」は7種類とも on で外れ、off は当たる・お客様の出所は残る
ok(SCREENING_STATIC_TEXTS_EXTRA[17] === "答えの書き方（出所 ", "18本目は答えの書き方の頭");
ok(src("compose-value-slots.ts").includes("`- 答えの書き方（出所 ${ANSWER_SOURCE_FORM[p.source].kind}）: "), "compose-value-slots の行の形と同じ");
for (const [k, f] of Object.entries(ANSWER_SOURCE_FORM)) {
  const l = `- 答えの書き方（出所 ${f.kind}）: ${f.form}`;
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, false)) !== null, `off は当たる: ${k}`);
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, true)) === null, `on で外れる: ${k}`);
}
ok(screeningSensitiveSignal(stripScreeningStaticExtra("- 答えの書き方（出所 K9 資料）: 資料の値\nお客様: 去年出所しました", true))?.category === "前科", "お客様の出所は残る（答えの書き方）");
// ─── 2026-12-24 W1（統括役の頼み・12/23 rt-main-1223.out.log の当たり205件で今の表と足し分で取り除けず残った物のうち、こちらの決まりの文・資料の字だけ）───
{
  const [echoNote, knowC4, condTags] = SCREENING_STATIC_TEXTS_EXTRA.slice(18);
  ok(src("template-echo-note.ts").includes(`（この場面の実送信 0/31。${echoNote}）`), "フォームの貼り返しの注（template-echo-note:43）と同じ字");
  // ログに出た行の窓そのまま（前50・後30 字）
  const logLines: Array<[string, string]> = [
    ["文の設計図の行", `（「審査面も柔軟にサポート」等）は足さない（この場面の実送信 0/31。${echoNote}）`],
    ["ナレッジ c4c9a0f3（番号つき）", `1. ${knowC4}手段や通過実績を断言せず`],
    ["ナレッジ c4c9a0f3（3.）", `3. ${knowC4}手段や通過実績を断言せず`],
    ["物件の資料の【条件】", `${condTags}可能・事務所利用可能`],
  ];
  for (const [k, l] of logLines) {
    ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, false)) !== null, `off は当たる（壊す: 足し分が消えると止まる）: ${k}`);
    ok(screeningSensitiveSignal(stripScreeningStaticExtra(l, true)) === null, `on で外れる: ${k}`);
  }
  // 12/25 に外したナレッジ f73752d8（お客様の文の写しを持つ行）は on でも当たったまま・足し分にその字が無い
  const f7Line = "と言った場合。AIは審査実績・書類代替・条件復唱・初期費用割引まで長文で書いたが、正しくは冒頭挨拶と夜職等の不安への安心表明、保証人不要の提案だけに絞る";
  ok(screeningSensitiveSignal(stripScreeningStaticExtra(f7Line, true)) !== null, "外したナレッジ f73752d8 は on でも当たる");
  ok(!SCREENING_STATIC_TEXTS_EXTRA.some((s) => f7Line.includes(s)), "外したナレッジ f73752d8 の字は足し分に無い");
  // お客様の文・この会話の事情は当たったまま（作った例・本物のお客様の文は試験に写さない。形はログの当たりと同じ: 顧客の行・条件の欄・聞き方）
  const custLines = [
    "[顧客 1/1 10:00] 前に家賃の滞納がありまして審査が心配です",
    "信用情報に傷があるかもしれないのですが大丈夫でしょうか",
    "その他要望: 夜職なので審査に通りやすい物件を希望",
    "外国人受け付け可能なお部屋ありますか？",
    "夜職なのですが審査に不安があります",
  ];
  for (const l of custLines) ok(screeningSensitiveSignal(stripScreeningStaticTexts(stripScreeningStaticExtra(l, true))) !== null, `お客様の文は残る: ${l.slice(0, 24)}`);
  ok(condTags.length >= 30 && echoNote.length >= 8 && knowC4.length >= 8, "どれも8字以上（お客様の文と重ならない長さ）");
}
// ─── 2026-12-28 作業員W1（台帳 #1972・統括役 12/28 の決め 案A: 写しでなく元の定義から取る・どちらの定義も変えない・網の RULES は緩めない・本番の文は1字も変えない）───
//   ① 元とずれたら落ちる: 22本目＝guarantor-companies の信用系の種類の説明（末の！を外した物）・23本目＝aix-pickers の国籍の欄を札の入力欄の形（deskInputLabel）でつないだ物
//   ② 試験（deepseek-all）で表が on なら、札の竹内さんの番・送った文・契約条件の型・札の入力欄の同じ字は網に当たらない。表を off にする・その1本だけ抜くと当たる。本番（段 off）は今まで通り当たる
//   ③ 元に無い文・言い回しの違う同じ種類の文・お客様の滞納や外国籍は当たったまま（作り文だけ・お客様の文は写さない）
{
  const [shinyouNote, nationalityInput] = SCREENING_STATIC_TEXTS_EXTRA.slice(21);
  // ① 元の定義と同じ字（元が変われば足し分も変わる・札の行の形が変われば落ちる）
  ok(shinyouNote === GUARANTOR_TYPE_SCREENING_NOTE.shinyou.replace(/[！!]+$/u, "") && GUARANTOR_TYPE_SCREENING_NOTE.shinyou.startsWith(shinyouNote) && shinyouNote.length >= 30, "① 22本目は guarantor-companies の信用系の種類の説明（末の！を外した物）");
  ok(screeningSensitiveSignal(shinyouNote)?.category === "借金・滞納・信用", "① 22本目は網に当たる字（外す訳がある）");
  const natPickers = Object.values(AIX_PICKERS).flatMap((x) => x.pickers).filter((x) => x.key === "screening_nationality");
  ok(natPickers.length === 1 && nationalityInput === deskInputLabel(natPickers[0]), "① 23本目は国籍の欄を札の入力欄の形（aix-desk-cards-build の deskInputLabel）でつないだ物");
  ok(screeningSensitiveSignal(nationalityInput)?.category === "国籍・在留", "① 23本目は網に当たる字（外す訳がある）");
  ok(src("aix-desk-cards-build.ts").includes(".map((p) => deskInputLabel(p))"), "① 札の入力欄の行は deskInputLabel で作る（形は1か所）");
  const extraSrc = src("screening-static-texts-extra.ts");
  ok(!extraSrc.includes(shinyouNote) && !extraSrc.includes(nationalityInput) && !extraSrc.includes("信用系「"), "① 足し分のファイルに元の字の写しが無い（import で取る・前の写しの1本も無い）");
  // ② 試験の口（llm-alt-provider の網と同じ式: 全部の通をつないで stripScreeningStaticTexts してから screeningSensitiveSignal）
  ok(src("llm-alt-provider.ts").includes('screeningSensitiveSignal(stripScreeningStaticTexts((body.messages ?? []).map((m) => flattenContent(m.content) ?? "").join("\\n")))'), "② llm-alt-provider の網の式が同じ");
  const gate = (msgs: string[], env: Record<string, string>) => {
    const keys = ["LLM_TEST_MODE", "SCREENING_STATIC_TEXTS_EXTRA"] as const;
    const saved = keys.map((k) => process.env[k]);
    for (const k of keys) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
    try { return screeningSensitiveSignal(stripScreeningStaticTexts(msgs.join("\n"))); }
    finally { keys.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; }); }
  };
  const exam = { LLM_TEST_MODE: "deepseek-all" };
  const contractNote = buildContractTermsNote({ name: "テスト館", roomNo: "101" }, [{ topic: "guarantor_company", route: "material", facts: ["全保連（信用系）"], why: "資料に記載" }]);
  ok(contractNote.includes(shinyouNote), "② 契約条件の材料（保証会社・資料に記載あり）に同じ1文がある");
  // 札の行の形（竹内さんの番は 160字で切れる＝末の！が落ちる形も）・送った文・入力欄の行（作り文）
  const calls: Array<[string, string[]]> = [
    ["札の竹内さんの番", ["【候補の担当の札】", `竹内さんの番: 客「保証会社はどこですか？」→「・テスト館${GUARANTOR_TYPE_SENTENCE.shinyou("テスト保証")}」`]],
    ["札の竹内さんの番（末で切れた形）", ["【候補の担当の札】", `竹内さんの番: 客「保証会社は？」→「テスト館の保証会社はテスト保証と${shinyouNote}」`]],
    ["会話の送った文", ["[スタッフ 12/01 10:00] ご確認ありがとうございます！", `[スタッフ 12/01 10:01] テスト館${GUARANTOR_TYPE_SENTENCE.shinyou("テスト保証")}`]],
    ["契約条件の型", ["材料:", contractNote]],
    ["札の入力欄の行", [`入力欄・確認事項: 保証人（保証人あり／保証人なし（保証会社のみ））／${nationalityInput}／審査の見込み（審査に出せる（前向き））`]],
  ];
  ok(screeningStaticExtraOn(exam), "② deepseek-all の試験では表が on");
  for (const [k, c] of calls) {
    ok(gate(c, exam) === null, `② 表 on（deepseek-all）なら止まらない: ${k}`);
    ok(gate(c, { ...exam, SCREENING_STATIC_TEXTS_EXTRA: "off" }) !== null, `② 表を off にすると止まる: ${k}`);
    ok(gate(c, {}) !== null, `② 本番（LLM_TEST_MODE なし・段 off）は今まで通り当たる: ${k}`);
  }
  for (const drop of [shinyouNote, nationalityInput]) {
    const c = calls.find(([k]) => (drop === shinyouNote ? k === "札の竹内さんの番" : k === "札の入力欄の行"))![1];
    let t = c.join("\n"); for (const x of SCREENING_STATIC_TEXTS_EXTRA.filter((y) => y !== drop)) t = t.split(x).join(" ");
    ok(screeningSensitiveSignal(stripScreeningStaticExtra(t, false)) !== null, `② 表からその1本だけ抜くと止まる（壊す: 足し分が消えると戻る）: ${drop.slice(0, 8)}`);
  }
  // ③ 当たったままの物（作り文）
  ok(gate([`テスト館${GUARANTOR_CHECK_SENTENCE.shinyou("テスト保証")}`], exam)?.category === "借金・滞納・信用", "③ 言い回しの違う同じ種類の文（物件確認した の型）は外れない＝一字どおり");
  ok(gate(["テスト系の保証会社となり、信用情報を見る審査ではありません"], exam)?.category === "借金・滞納・信用", "③ 元に無い種類の説明（作り文）は当たったまま");
  ok(gate([...calls[0][1], "お客様: 前に家賃の滞納があって審査が不安です"], exam)?.category === "借金・滞納・信用", "③ 同じ呼び出しのお客様の滞納は当たる");
  ok(gate([...calls[4][1], "お客様: 私は外国籍なのですが借りられますか"], exam)?.category === "国籍・在留", "③ 同じ呼び出しのお客様の外国籍は当たる");
  ok(gate([`お客様: 「${shinyouNote}」とのことですが、私は前に滞納があります`], exam)?.category === "借金・滞納・信用", "③ お客様が同じ1文を引いても、お客様の滞納は当たる");
}
console.log(`screening-static-texts-extra ok ${n}`);
