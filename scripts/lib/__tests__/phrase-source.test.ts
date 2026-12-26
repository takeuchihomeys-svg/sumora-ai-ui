// scripts/lib/__tests__/phrase-source.test.ts — 句の出所（#1833 ①）の構造の試験（作り物の文だけ・お客様の文は使わない）
//   見る物: 句の辞書の線・後ろから辿る順（足す→消す→足し直す）・作り直しの分かれ道（gen 1 の手は下書きに届かない／写した物は viaRegen）・
//   決めの当たり・控えの無い番・悪い入力（ASCII でない鍵・配列でない控え・空の文）を止める自己点検・束ねの数の揃い
import assert from "node:assert/strict";
import {
  PHRASE_IDS, aggregatePhraseReports, bodyOf, closerReasonKey, contentSentences, editClassOf, gateRuleKey, mechKeyOf, openerOf, openerReasonKey,
  phraseMetricRows, phraseSourceOf, selfCheckAggregate, selfCheckPhraseReport, whyKeyOf, type PhraseDiff, type PhraseTurnIn, type TurnPhraseReport,
} from "../phrase-source";

let ok = 0;
function t(name: string, fn: () => void): void { fn(); ok++; console.log(`ok ${ok} - ${name}`); }
const find = (r: TurnPhraseReport, phrase: string, dir?: string): PhraseDiff[] => r.diffs.filter((d) => d.phrase === phrase && (!dir || d.dir === dir));
const one = (r: TurnPhraseReport, phrase: string, dir?: string): PhraseDiff => { const a = find(r, phrase, dir); assert.equal(a.length, 1, `${phrase} ${dir ?? ""} ${JSON.stringify(r.diffs)}`); return a[0]; };
const clean = (r: TurnPhraseReport) => assert.deepEqual(selfCheckPhraseReport(r), [], JSON.stringify(r));

// 作り物の文
const NAME = "テストさん";
const BODY = "梅田周辺から9万以内の1LDKでお部屋お探しさせて頂きます！！";
const NEW_ARRIVAL = "新着のお部屋が出ましたらすぐにお送りさせて頂きます！！";
const NANI = "何卒よろしくお願い致します！！";
const draftK = `${NAME}\n\nかしこまりました😊！！\n\n${BODY}\n${NANI}`;
const sentH = `${NAME}\n\nはい😊！！\n\n${BODY}\n${NEW_ARRIVAL}`;
const GREET = { opener: "kashikomari", openerReason: "申込の案内の後の検討・迷い → 「かしこまりました」でお客様の気持ちを受け止める（竹内 みく事例）", openerStrict: true };
const CLOSER_NONE_NANI = { kind: "none", nanisotsu: true, reason: "直前で全力サポート済み→約束宣言＋何卒のみ（PRIOR_CLOSING_RE）" };

t("挨拶の行・名前の行を剥がしてから開口語を見る", () => {
  assert.equal(openerOf(`${NAME}\n\nかしこまりました😊！！\n本文です`).key, "kashikomari");
  assert.equal(openerOf(`${NAME}\nお世話になっております😊！！\nはい！！\n本文です`).key, "hai");
  assert.equal(openerOf(`${NAME}、お世話になっております！！ありがとうございます😊！！`).key, "thanks");
  assert.equal(openerOf(`${NAME}、承知致しました！！`).key, "kashikomari");
  assert.equal(openerOf("ご連絡ありがとうございます😊！！").emoji, true);
  assert.equal(openerOf("はい！！確認させて頂きます！！").emoji, false);
  assert.equal(openerOf("大変申し訳ございません！！").key, "apology");
  assert.equal(openerOf("梅田周辺でお探し致します").key, "none");
  assert.equal(openerOf("はいけんさせて頂きます").key, "none", "「はい」の後に文字が続く語は開口語でない");
  assert.equal(bodyOf(`${NAME}\n\nこんばんは！！\n\n本文`), "本文");
});

t("句の辞書の線（ございます は決まった語を数えない・🌟は絵文字に数えない）", () => {
  const r = phraseSourceOf({ draft: "ありがとうございます！！申し訳ございません。🌟物件A🌟", sent: "こちら空室でございます！！" });
  assert.equal(r.has.gozaimasu.ai, false);
  assert.equal(r.has.gozaimasu.tk, true);
  assert.equal(r.has.emoji.ai, false, "🌟 は物件名の印");
  clean(r);
});

t("書き手が書いた開口語（素の文にある）＝ writer・決めの鍵が付く・決めは竹内さんと外れ", () => {
  const r = phraseSourceOf({ draft: draftK, sent: sentH, rawGen: [draftK], exitEdits: [], greeting: GREET, closer: CLOSER_NONE_NANI });
  const k = one(r, "op_kashikomari", "ai_only");
  assert.equal(k.mech, "writer");
  assert.equal(k.decision, "opener.kashikomari@apply_guide_thinking.strict");
  const h = one(r, "op_hai", "tk_only");
  assert.equal(h.mech, "writer_missing");
  assert.equal(r.decisions.find((d) => d.name === "opener")?.agrees, false);
  assert.equal(one(r, "nanisotsu", "ai_only").decision, "nanisotsu.true@prior_commit");
  assert.equal(r.decisions.find((d) => d.name === "nanisotsu")?.agrees, false);
  // 竹内さんだけの中身の文（新着のお送り）は書き手が書いていない
  const s = one(r, "sentence", "tk_only");
  assert.equal(s.mech, "writer_missing");
  assert.equal(s.part, "next");
  assert.equal(r.opener.ai, "kashikomari"); assert.equal(r.opener.tk, "hai");
  clean(r);
});

t("出口が開口語を入れ替えた（enforceOpening）＝ exit・理由は ASCII の鍵（下書きの欠片を持たない）", () => {
  const raw = `${NAME}\n\nはい😊！！\n\n${BODY}`;
  const draft = `${NAME}\n\nかしこまりました😊！！\n\n${BODY}`;
  const r = phraseSourceOf({
    draft, sent: sentH, rawGen: [raw], greeting: GREET,
    exitEdits: [{ gen: 1, exit: "enforceOpening", removed: ["はい😊！！"], added: ["かしこまりました😊！！"], why: ["開口語「はい😊！！」→「かしこまりました😊！！」（decision.opener=kashikomari）"] }],
  });
  const k = one(r, "op_kashikomari", "ai_only");
  assert.equal(k.mech, "exit"); assert.equal(k.exit, "enforceOpening");
  assert.deepEqual(k.why, ["opener_to_decision.kashikomari"]);
  const h = one(r, "op_hai", "tk_only");
  assert.equal(h.mech, "exit"); assert.equal(h.exit, "enforceOpening");
  clean(r);
});

t("後ろから辿る順: 足す→消す→足し直す は最後に足した手・書き直し（足しも消しもした）は飛ばす", () => {
  const draft = `${BODY}\n${NANI}`;
  const sent = BODY;
  const r = phraseSourceOf({
    draft, sent, rawGen: [BODY],
    exitEdits: [
      { gen: 1, exit: "nanisotsuByEndRole", removed: [], added: [NANI] },
      { gen: 1, exit: "stripRepeatedFullSupport", removed: [NANI], added: [] },
      { gen: 0, exit: "applyLedgerAutoFix", removed: [], added: [NANI] },
      { gen: 0, exit: "tidy", removed: [NANI], added: ["何卒よろしくお願い致します😊！！"] },
    ],
  });
  const n = one(r, "nanisotsu", "ai_only");
  assert.equal(n.exit, "applyLedgerAutoFix");
  assert.equal(n.gen, 0);
  clean(r);
});

t("作り直しの分かれ道: gen 1 の出口の手は下書きに届かない・gen 2 の書き手が書いた物は writer", () => {
  const g1 = `${BODY}\n${NANI}`;
  const g2 = `${BODY}\n${NANI}`;
  const r = phraseSourceOf({
    draft: g2, sent: BODY, rawGen: [`${BODY}\n${NANI}`, g2],
    exitEdits: [
      { gen: 1, exit: "nanisotsuByEndRole", removed: [], added: [NANI] },
      { gen: 2, exit: "final_check_regen", removed: [], added: [NANI] },
    ],
  });
  assert.equal(r.lineage, 2);
  assert.equal(one(r, "nanisotsu", "ai_only").mech, "writer", "gen 1 の生の文にも何卒がある＝書き手");
  void g1;
  clean(r);
});

t("作り直しの書き手が gen 1 の出口の足した句を写した＝ viaRegen", () => {
  const r = phraseSourceOf({
    draft: `${BODY}\n${NANI}`, sent: BODY, rawGen: [BODY, `${BODY}\n${NANI}`],
    exitEdits: [
      { gen: 1, exit: "nanisotsuByEndRole", removed: [], added: [NANI], why: ["何卒を足す"] },
      { gen: 2, exit: "final_check_regen", removed: [], added: [], why: ["PAIR_ELEMENT_MISSING:warn"] },
    ],
  });
  const n = one(r, "nanisotsu", "ai_only");
  assert.equal(n.mech, "exit"); assert.equal(n.exit, "nanisotsuByEndRole"); assert.equal(n.viaRegen, true); assert.equal(n.gen, 1);
  assert.equal(mechKeyOf(n), "exit.nanisotsuByEndRole.via_regen");
  clean(r);
});

t("作り直しで竹内さんの句が落ちた＝ exit.final_check_regen（消した側は全部の系統を辿る）", () => {
  const BYE = "一度失礼致します！！";
  const r = phraseSourceOf({
    draft: BODY, sent: `${BODY}\n${BYE}`, rawGen: [`${BODY}\n${BYE}`, BODY],
    exitEdits: [{ gen: 2, exit: "final_check_regen", removed: [BYE], added: [], why: ["TONE_MISMATCH:warn"] }],
  });
  const b = one(r, "ichido_shitsurei", "tk_only");
  assert.equal(b.mech, "exit"); assert.equal(b.exit, "final_check_regen"); assert.deepEqual(b.why, ["TONE_MISMATCH.warn"]);
  clean(r);
});

t("文: ゲートが入れた確認の文＝ exit.validateAndClean・ゲートの名前の鍵が付く", () => {
  const ASSERT = "入居日は管理会社に確認させて頂きます！！";
  const r = phraseSourceOf({
    draft: `${BODY}\n${ASSERT}`, sent: `${BODY}\n${NEW_ARRIVAL}`, rawGen: [`${BODY}\n来月から入居頂けます！！`],
    exitEdits: [{ gen: 1, exit: "validateAndClean", removed: ["来月から入居頂けます！！"], added: [ASSERT], why: ["AIXゲート違反(置換済): 断言禁止:MOVEIN_DATE_ASSERTION"] }],
    gateEdits: [{ rule: "断言禁止:MOVEIN_DATE_ASSERTION", before: "来月から入居頂けます！！", after: ASSERT }],
  });
  const s = one(r, "sentence", "ai_only");
  assert.equal(s.mech, "exit"); assert.equal(s.exit, "validateAndClean");
  assert.deepEqual(s.why, ["gate.assert_ban.MOVEIN_DATE_ASSERTION", "aix_gate.assert_ban.MOVEIN_DATE_ASSERTION"]);
  clean(r);
});

t("近い文の言い回しだけの違いは文の差にせず、句の差（お気軽に）として出口に付く", () => {
  const TK = "内覧のご案内も可能ですのでお気軽にお申し付けください！！";
  const AI = "内覧のご案内も可能となっておりますのでお申し付けください！！";
  const r = phraseSourceOf({
    draft: `${BODY}\n${AI}`, sent: `${BODY}\n${TK}`, rawGen: [`${BODY}\n${TK}`],
    exitEdits: [{ gen: 0, exit: "wording_1002", removed: [TK], added: [AI], why: ["書き方をお客様に合わせる x"] }],
  });
  assert.equal(find(r, "sentence").length, 0, "中身が近い（0.5 以上）文は文の差にしない＝root-cause-diff と同じ線");
  const o = one(r, "okigaru", "tk_only");
  assert.equal(o.mech, "exit"); assert.equal(o.exit, "wording_1002"); assert.deepEqual(o.why, ["mirror_notation"]);
  clean(r);
});

t("文: 出口が竹内さんと同じ文を書き直して外した＝その出口が元／元から違う文の書き直しはもっと前へ／長く足した書き直しも書き直し", () => {
  const TK = "来週の土日でしたら内覧のご案内が可能です！！";
  const AI = "来週の土日でしたら内覧のご案内は現在お休みを頂戴しておりまして大変恐縮です！！";
  const r = phraseSourceOf({
    draft: AI, sent: TK, rawGen: [TK],
    exitEdits: [{ gen: 0, exit: "wording_1002", removed: [TK], added: [AI], why: ["書き方をお客様に合わせる x"] }],
  });
  const s = one(r, "sentence", "ai_only");
  assert.equal(s.mech, "exit"); assert.equal(s.exit, "wording_1002"); assert.deepEqual(s.why, ["mirror_notation"]);
  assert.equal(s.part, "viewing");
  // 元の文も竹内さんの文と違う時は、書き直しの手を元にしない（もっと前＝書き手）
  const OLD = "来週の土日でしたら内覧のご案内は難しい状況です！！";
  const r2 = phraseSourceOf({
    draft: AI, sent: NEW_ARRIVAL, rawGen: [OLD],
    exitEdits: [{ gen: 0, exit: "wording_1002", removed: [OLD], added: [AI] }],
  });
  assert.equal(one(r2, "sentence", "ai_only").mech, "writer");
  // 消えた文と足した文がほぼ同じ（絵文字だけ）なら、その手は飛ばす
  const r3 = phraseSourceOf({
    draft: `${AI}😊`, sent: NEW_ARRIVAL, rawGen: [AI],
    exitEdits: [{ gen: 0, exit: "dedupeRepeatedEmoji", removed: [AI], added: [`${AI}😊`] }],
  });
  assert.equal(one(r3, "sentence", "ai_only").mech, "writer");
  clean(r); clean(r2); clean(r3);
});

t("控えが無い番（7〜8月）＝ no_trace だけ・句と開口語の比べはできる", () => {
  const r = phraseSourceOf({ draft: draftK, sent: sentH });
  assert.equal(r.trace, "none");
  assert.ok(r.diffs.length > 0);
  assert.ok(r.diffs.every((d) => d.mech === "no_trace"));
  assert.equal(r.opener.ai, "kashikomari");
  clean(r);
});

t("出口の控えが無い番（rawGen だけ）＝ 素の文に無い句は untraced_after_gen", () => {
  const r = phraseSourceOf({ draft: `${BODY}\n${NANI}`, sent: BODY, rawGen: [BODY] });
  assert.equal(r.trace, "raw_only");
  assert.equal(one(r, "nanisotsu", "ai_only").mech, "untraced_after_gen");
  const r2 = phraseSourceOf({ draft: BODY, sent: `${BODY}\n${NANI}`, rawGen: [`${BODY}\n${NANI}`] });
  assert.equal(one(r2, "nanisotsu", "tk_only").mech, "untraced_removed");
  clean(r); clean(r2);
});

t("締めの決めの当たり（句ごと）・セルの理由の鍵", () => {
  const ZEN = "お部屋見つかるまで全力でサポートさせて頂きます😌！！";
  const r = phraseSourceOf({
    draft: `${BODY}\n${ZEN}`, sent: `${BODY}\n${ZEN}`, rawGen: [`${BODY}\n${ZEN}`], exitEdits: null,
    closer: { kind: "commit_until_found", nanisotsu: false, reason: "具体宣言を伴う節目→見つかるまで伴走宣言（hearing86/proposing84/first_reply13）" },
  });
  const z = r.decisions.find((d) => d.name === "closer_zenryoku");
  assert.equal(z?.key, "closer.commit_until_found@milestone_commit");
  assert.equal(z?.agrees, true);
  assert.equal(r.decisions.find((d) => d.name === "closer_gosashu")?.agrees, true, "ご査収の決めでも書いてもいない＝合う");
  assert.equal(closerReasonKey("PAIR_MATRIX PD_ACK の closer 指定", "none"), "cell.PD_ACK");
  assert.equal(closerReasonKey("お客様が「また連絡します」と予告", "await_contact"), "await_contact");
  assert.equal(openerReasonKey("了承・感想・保留の受け止め（正解 了承のみ→はい37／かしこまりました 2）"), "ack_only");
  assert.equal(openerReasonKey("まだ無い理由"), "other");
  clean(r);
});

t("手がかり: セルの手本の文にその句があれば鍵が付く", () => {
  const r = phraseSourceOf({
    draft: draftK, sent: sentH, rawGen: [draftK], exitEdits: [], greeting: GREET,
    hints: [{ key: "cell_example.PD_CONDITION_CHANGE", text: "かしこまりました😊！！\n\n大阪市内に絞らせて頂き…" }, { key: "cell_example.PD_ACK", text: "はい😊！！\n出来次第お送りさせて頂きます！！" }],
  });
  assert.deepEqual(one(r, "op_kashikomari", "ai_only").hints, ["cell_example.PD_CONDITION_CHANGE"]);
  assert.deepEqual(one(r, "op_hai", "tk_only").hints, ["cell_example.PD_ACK"]);
  clean(r);
});

t("悪い入力を止める: ASCII でない鍵・配列でない控え・ASCII でない出口の名前・空の文", () => {
  const bad = phraseSourceOf({
    draft: `${BODY}\n${NANI}`, sent: BODY, rawGen: [BODY],
    exitEdits: { exit: "x" } as unknown as PhraseTurnIn["exitEdits"],
    hints: [{ key: "手本の鍵", text: NANI }], cell: "セル",
  });
  assert.ok(bad.problems.includes("exitEdits_not_array"));
  assert.ok(bad.problems.includes("hint_key_not_ascii"));
  assert.ok(bad.problems.includes("cell_not_ascii"));
  assert.equal(bad.trace, "raw_only", "配列でない控えは控えが無い扱い");
  assert.equal(one(bad, "nanisotsu", "ai_only").hints, undefined, "ASCII でない鍵の手がかりは使わない");
  clean(bad);
  const bad2 = phraseSourceOf({ draft: `${BODY}\n${NANI}`, sent: BODY, rawGen: [BODY], exitEdits: [{ gen: 1, exit: "出口", removed: [], added: [NANI] }] });
  assert.ok(bad2.problems.includes("exit_name_not_ascii"));
  assert.equal(one(bad2, "nanisotsu", "ai_only").exit, "unknown_exit");
  clean(bad2);
  // 物件名・お客様の名前を理由に持つ出口は決まった鍵だけ
  const pn = phraseSourceOf({ draft: BODY, sent: `${BODY}\nこちらのお部屋もございます！！`, rawGen: [`${BODY}\nこちらのお部屋もございます！！`],
    exitEdits: [{ gen: 1, exit: "guardPropertyNames", removed: ["こちらのお部屋もございます！！"], added: [], why: ["物件Aハイツ"] }] });
  assert.deepEqual(one(pn, "gozaimasu", "tk_only").why, ["property_name"]);
  clean(pn);
  assert.equal(phraseSourceOf({ draft: " ", sent: BODY }).skip, "empty_draft");
  assert.equal(phraseSourceOf({ draft: BODY, sent: "" }).skip, "empty_sent");
});

t("自己点検が壊れた報告を止める（本文の欠片・抜けた差・重なった差・控えの無いのに出口）", () => {
  const r = phraseSourceOf({ draft: draftK, sent: sentH, rawGen: [draftK], exitEdits: [], greeting: GREET });
  clean(r);
  const leak: TurnPhraseReport = JSON.parse(JSON.stringify(r));
  leak.diffs[0].why = ["梅田周辺"];
  assert.ok(selfCheckPhraseReport(leak).some((x) => x.startsWith("not_ascii_or_long:")));
  const lost: TurnPhraseReport = JSON.parse(JSON.stringify(r));
  lost.diffs = lost.diffs.filter((d) => d.phrase !== "op_hai");
  assert.ok(selfCheckPhraseReport(lost).includes("missing_diff:op_hai"));
  const dup: TurnPhraseReport = JSON.parse(JSON.stringify(r));
  dup.diffs.push({ ...one(r, "op_hai") });
  assert.ok(selfCheckPhraseReport(dup).includes("extra_diff:op_hai"));
  const noTrace = phraseSourceOf({ draft: draftK, sent: sentH });
  const forged: TurnPhraseReport = JSON.parse(JSON.stringify(noTrace));
  forged.diffs[0].mech = "exit"; forged.diffs[0].exit = "tidy";
  assert.ok(selfCheckPhraseReport(forged).some((x) => x.startsWith("traced_without_trace:")));
  const wrongDir: TurnPhraseReport = JSON.parse(JSON.stringify(r));
  const i = wrongDir.diffs.findIndex((d) => d.phrase === "op_hai");
  wrongDir.diffs[i].dir = "ai_only";
  assert.ok(selfCheckPhraseReport(wrongDir).includes("dir_mismatch:op_hai"));
});

t("理由の鍵: コード・ラベル・中のコード・知らない文は other（文の欠片を出さない）", () => {
  assert.equal(whyKeyOf("PAIR_ELEMENT_MISSING:warn"), "PAIR_ELEMENT_MISSING.warn");
  assert.equal(whyKeyOf("NAME_SLOT_FILLED"), "NAME_SLOT_FILLED");
  assert.equal(whyKeyOf("絵文字を外す（スタッフの 51% が絵文字なし）"), "emoji_off");
  assert.equal(whyKeyOf("顧客名修正: テスト→テスト様"), "customer_name_fix");
  assert.equal(whyKeyOf("理由は FOO_BAR の線"), "FOO_BAR");
  assert.equal(whyKeyOf("AIX の線で直した"), "other", "下線の無い略語は拾わない");
  assert.equal(gateRuleKey("ピックアップ再宣言"), "pickup_redeclare");
  assert.equal(gateRuleKey("知らないゲート"), "other");
});

t("中身の文は挨拶・名前・開口語だけの文・締めの決まり文句を除く", () => {
  const cs = contentSentences(`${NAME}\n\nかしこまりました😊！！\n\n${BODY}\n${NANI}`);
  assert.equal(cs.length, 1);
  assert.equal(cs[0].part, "next");
  assert.equal(editClassOf(BODY, BODY), "same");
  assert.equal(editClassOf(BODY, "全く別の文章になっていてほぼ重なりがありません"), "rewrite");
});

t("束ね: 句ごとの数と仕組みの数が揃う・quality_daily の名前は ASCII で重ならない・報告に ASCII 以外が無い", () => {
  const inputs: PhraseTurnIn[] = [
    { draft: draftK, sent: sentH, rawGen: [draftK], exitEdits: [], greeting: GREET, closer: CLOSER_NONE_NANI },
    { draft: draftK, sent: sentH },
    { draft: `${BODY}\n${NANI}`, sent: BODY, rawGen: [BODY], exitEdits: [{ gen: 0, exit: "applyLedgerAutoFix", removed: [], added: [NANI] }] },
    { draft: BODY, sent: BODY, rawGen: [BODY], exitEdits: null },
    { draft: "", sent: BODY },
  ];
  const reps = inputs.map(phraseSourceOf);
  for (const r of reps) { clean(r); assert.ok(/^[\x20-\x7E]*$/.test(JSON.stringify(r)), "報告に本文の欠片が無い"); }
  const a = aggregatePhraseReports(reps);
  assert.equal(a.turns, 4); assert.equal(a.skipped.empty_draft, 1);
  assert.deepEqual(selfCheckAggregate(a), []);
  assert.equal(a.phrases.op_kashikomari.ai_only, 2);
  assert.equal(a.src["ai_only|nanisotsu|exit.applyLedgerAutoFix"], 1);
  assert.equal(a.src["ai_only|op_kashikomari|no_trace"], 1);
  assert.equal(a.decisions["opener|opener.kashikomari@apply_guide_thinking.strict"].n, 1);
  assert.equal(a.decisions["opener|opener.kashikomari@apply_guide_thinking.strict"].agree, 0);
  const rows = phraseMetricRows(a);
  const names = rows.map((x) => x.metric);
  assert.equal(new Set(names).size, names.length, "名前が重ならない");
  for (const m of names) assert.ok(/^[a-z_]+:[A-Za-z0-9_.:@-]+$/.test(m) && m.length <= 120, m);
  assert.equal(rows.filter((x) => x.metric.startsWith("phrase_has:")).length, PHRASE_IDS.length);
  // 壊れた束ねを止める
  const broken = JSON.parse(JSON.stringify(a)) as typeof a;
  broken.src["ai_only|nanisotsu|exit.applyLedgerAutoFix"] = 5;
  assert.ok(selfCheckAggregate(broken).includes("src_sum:ai_only:nanisotsu"));
});

console.log(`\n${ok} ok`);
