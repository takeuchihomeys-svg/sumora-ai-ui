// scripts/test-mindset-fresh-read.ts — 気持ちの読み直し（app/lib/mindset-fresh-read.ts・MINDSET_FRESH_READ 既定 off）のテスト（LLM/DB なし・費用0）
// 実行: npx tsx scripts/test-mindset-fresh-read.ts
// 実物: 台帳 mindset-carryover-ack の型（お礼・了承の番を前の気持ちで「安くしたい」「審査の不安」と読む）を、竹内さんの番の形（名前は伏せ）で再現する。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mindsetFreshReadEnabled, readAnxietyFine, isAckLikeTurn, leadsOfPrevBurst, openSpokenAnxieties, buildFreshMoodNote, FINE_TOPICS, SCREENING_DETAILS, TAKEN_DETAILS, type FreshMsg } from "../mindset-fresh-read";
import { buildMoodFlowNote } from "../customer-mood-flow";
import { MOOD_OBJECTS } from "../turn-read";
import { ANXIETY_TARGETS } from "../customer-mindset";
import { INFO_KINDS_16 } from "../aix-catalog-map";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const C = (text: string): FreshMsg => ({ sender: "customer", text });
const S = (text: string, isAix = false): FreshMsg => ({ sender: "staff", text, isAix });
const BAD = /迷ったら|次の一手|押す|申込へ進|背中|AIX にする|返信にする/;

t("既定 off（on だけで有効）", () => {
  assert.equal(mindsetFreshReadEnabled({}), false);
  assert.equal(mindsetFreshReadEnabled({ MINDSET_FRESH_READ: "log" }), false);
  assert.equal(mindsetFreshReadEnabled({ MINDSET_FRESH_READ: " ON " }), true);
});

t("off では customer-memo-server の注記が今まで通り（freshMood が空なら元の式に落ちる・元の式はそのまま残る）", () => {
  const src = readFileSync(join(__dirname, "..", "customer-memo-server.ts"), "utf8");
  assert.ok(src.includes('b.freshMood ? b.freshMood.trim() : moodFlowEnabled() ? buildMoodFlowNote(b.mood, { prevEmotions: b.prevEmotions, ackOnly: ackNoCarry }).trim() : ""'));
  assert.ok(src.includes('b.freshMood ? b.freshMood.trim() : moodFlowEnabled() ? buildMoodFlowNote(b.mood, { prevEmotions: b.prevEmotions }).trim() : ""'));
  assert.ok(src.includes('const freshMood = mindsetFreshReadEnabled() ? buildFreshMoodNote('));
  // on でない時の freshMood は "" （三項の偽側）
  assert.ok(src.includes('lastCustomerTurn }) : "";'));
});

// ─ お礼・了承の番（台帳 mindset-carryover-ack の型） ─
t("実物: 御見積書を送った後の『ありがとうございます』（前回は安くしたい）→ 了承の型・前回の気持ちを持ち越さない・見積の誘導を直前の送信から言う", () => {
  const msgs = [C("初期費用をもう少し安く出来ませんか？"), S("最大限割引した御見積書です！！ご確認くださいませ😌"), C("ありがとうございます")];
  const note = buildFreshMoodNote({ flow: null, msgs, lastCustomerTurn: "ありがとうございます" });
  assert.match(note, /お礼・了承だけ/);
  assert.match(note, /普通の依頼（了承・お礼）/);
  assert.match(note, /持ち越さない/);
  assert.match(note, /見積/);
  assert.doesNotMatch(note, /前回までの気持ち（ブレインの判断/);
});
t("実物: 内覧の候補日を出した後の『よろしくお願いします🙇』（前回は審査の不安）→ 了承の型・内覧への了承", () => {
  const msgs = [C("個人事業主なんですが審査通りますか？"), S("全力でサポートさせて頂きます！！審査も無事に通過出来るよう進めますね"), S("内覧のご都合よろしいお日にちはございますか？"), C("よろしくお願いします🙇")];
  const note = buildFreshMoodNote({ flow: null, msgs, lastCustomerTurn: "よろしくお願いします🙇" });
  assert.match(note, /内覧/);
  assert.doesNotMatch(note, /口にした不安でまだ答えていない物/); // 審査の不安は答え済み（全力でサポート・審査）＝持ち越さない
});
t("実物: 確認の約束の後の『お願いします』→ 了承の型・開いている約束＝確認の約束を持ち越す", () => {
  const msgs = [C("ここまだ空いてますか？"), S("募集状況を確認させて頂きます！！"), C("お願いします")];
  const note = buildFreshMoodNote({ flow: null, msgs, lastCustomerTurn: "お願いします" });
  assert.match(note, /開いている約束.*確認の約束/);
});
t("実物: スタンプだけの番も了承の型", () => {
  assert.ok(isAckLikeTurn("[スタンプ]"));
  assert.ok(isAckLikeTurn("ありがとうございます😊"));
  assert.ok(!isAckLikeTurn("ありがとうございます。ところで審査は通りますか？"));
});
t("口にした不安がまだ答えられていない時は、お礼・了承の番でも持ち越す（審査の不安）", () => {
  const msgs = [C("保証人がいないのですが大丈夫でしょうか…"), S("お写真ありがとうございます！！"), C("ありがとうございます")];
  const a = openSpokenAnxieties(msgs);
  assert.equal(a[0]?.detail, "保証人・保証会社");
  const note = buildFreshMoodNote({ flow: null, msgs, lastCustomerTurn: "ありがとうございます" });
  assert.match(note, /口にした不安でまだ答えていない物.*審査／保証人・保証会社/);
});

// ─ 読み直し（お礼でない番） ─
t("お礼でない番: 前回までの気持ちを材料にしない・不安が無ければ『読まない』と言う（審査の不安を作らない）", () => {
  const msgs = [C("この部屋の家賃は管理費込みですか？")];
  const note = buildFreshMoodNote({ flow: null, msgs, lastCustomerTurn: "この部屋の家賃は管理費込みですか？" });
  assert.match(note, /前回の判断（emotion の並び）は材料にしない/);
  assert.match(note, /審査の不安・先に取られる不安は、お客様の言葉に無ければ読まない/);
});
t("気持ちの流れ（決まった計算）の変化・言葉の行は残り、前回までの気持ちの行だけ除く", () => {
  const flow = { now: {} as never, base: {} as never, changes: ["返事が遅くなった"], signals: { anxiety: "心配" }, reaction: null, hint: "x" as never, downward: 1 };
  const note = buildFreshMoodNote({ flow: flow as never, msgs: [C("ちょっと心配です")], lastCustomerTurn: "ちょっと心配です" });
  assert.match(note, /いつもとの違い: 返事が遅くなった/);
  assert.doesNotMatch(note, /前回までの気持ち（ブレインの判断/);
  // 元の注記は prevEmotions があると並べる（直す前の形）
  const old = buildMoodFlowNote(flow as never, { prevEmotions: ["刺さっている", "安くしたい"] });
  assert.match(old, /前回までの気持ち（ブレインの判断・古い→新しい）: 刺さっている→安くしたい/);
});

// ─ 不安の種類（細かく） ─
t("審査: 『審査は何日くらいかかりますか』は審査の不安でなく手続きの質問（会社の事実 K8）", () => {
  const a = readAnxietyFine("審査は何日くらいかかりますか？");
  assert.equal(a[0].target, "手続き"); assert.equal(a[0].form, "質問"); assert.equal(a[0].infoKind, "K8"); assert.equal(INFO_KINDS_16.K8.staffOnly, false);
});
t("審査: 細目5つ（職業・収入／勤続・転職／保証人・保証会社／過去の滞納・信用／年齢・その他）を言葉から読み分ける", () => {
  assert.equal(readAnxietyFine("フリーランスなので審査が不安です")[0].detail, "職業・収入");
  assert.equal(readAnxietyFine("先月転職したばかりで審査大丈夫でしょうか")[0].detail, "勤続・転職");
  assert.equal(readAnxietyFine("保証人になってくれる人がいなくて心配です")[0].detail, "保証人・保証会社");
  assert.equal(readAnxietyFine("過去に滞納があって審査通るか心配です")[0].detail, "過去の滞納・信用");
  assert.equal(readAnxietyFine("外国籍ですが審査は大丈夫ですか")[0].detail, "年齢・その他");
  const r = readAnxietyFine("無職なんですけど審査通りますか"); assert.equal(r[0].infoKind, "K2"); assert.equal(INFO_KINDS_16.K2.staffOnly, true);
});
t("先に取られる不安: 3つの細目（人気の物件／入居日が先／迷っている間）", () => {
  assert.equal(readAnxietyFine("他の方に先に申込入ったら嫌なので心配です")[0].target, "先に取られる");
  assert.equal(readAnxietyFine("考えている間に埋まってしまいますか")[0].detail, "迷っている間");
});
t("物件の中身・立地・費用: 主題（brain-vocab の key）と群（物件の性質／お金・手続き・事情）が付く", () => {
  const f = readAnxietyFine("2階だと虫が入ってこないか心配です")[0]; assert.equal(f.topic, "floor"); assert.equal(FINE_TOPICS[f.topic!], "property");
  const c = readAnxietyFine("初期費用が高くて払えるか不安です")[0]; assert.equal(c.topic, "cost"); assert.equal(c.infoKind, "K5"); assert.equal(FINE_TOPICS.cost, "money_procedure");
  const p = readAnxietyFine("猫を飼っているのですが大丈夫ですか")[0]; assert.equal(p.topic, "pet_parking"); assert.equal(p.infoKind, "K2");
});
t("読めない・不安の語が無い文は空（作らない）", () => {
  assert.deepEqual(readAnxietyFine("明日の14時でお願いします"), []);
  assert.deepEqual(readAnxietyFine("ありがとうございます"), []);
  assert.deepEqual(readAnxietyFine("①【ご入居の時期】3月 ②家賃7万円 ③エリア本町 審査"), []); // 条件のフォームはお客様の言葉でない
});

// ─ 突き合わせ ─
t("細目の名前は customer-mindset／turn-read の MOOD_OBJECTS と同じ・target は ANXIETY_TARGETS の中", () => {
  for (const d of SCREENING_DETAILS) assert.ok(MOOD_OBJECTS["審査の不安"].includes(d), d);
  for (const d of TAKEN_DETAILS) assert.ok(MOOD_OBJECTS["先に取られる不安"].includes(d), d);
  for (const w of ["審査が不安です", "他の方に先に申込入ったら心配", "初期費用が高くて不安", "2階の虫が心配", "日当たりが気になります"]) for (const a of readAnxietyFine(w)) assert.ok((ANXIETY_TARGETS as readonly string[]).includes(a.target), a.target);
});
t("brain-vocab.ts（作業員17・basis-align-1112）が手元にあれば、主題 key と群が一致する", () => {
  const p = join(__dirname, "..", "..", "..", "..", "basis-align-1112", "app", "lib", "brain-vocab.ts");
  if (!existsSync(p)) { console.log("  （brain-vocab.ts なし＝この確認は飛ばす）"); return; }
  const src = readFileSync(p, "utf8");
  for (const [k, g] of Object.entries(FINE_TOPICS)) assert.ok(new RegExp(`key: "${k}", group: "${g}"`).test(src), `${k}:${g}`);
});
t("情報の種類の表の K 番号が実在する", () => {
  for (const w of ["審査が不安です", "他の方に先に申込入ったら心配", "初期費用が高くて不安", "2階の虫が心配", "猫を飼っているのですが大丈夫ですか", "審査は何日かかりますか"]) for (const a of readAnxietyFine(w)) assert.ok(!a.infoKind || INFO_KINDS_16[a.infoKind], a.infoKind ?? "");
});
t("注記に道を引っぱる言葉（迷ったら・次の一手・押す・申込へ進む）を入れない", () => {
  const notes = [
    buildFreshMoodNote({ flow: null, msgs: [C("ありがとうございます")], lastCustomerTurn: "ありがとうございます" }),
    buildFreshMoodNote({ flow: null, msgs: [C("審査が不安です")], lastCustomerTurn: "審査が不安です" }),
  ];
  for (const x of notes) assert.doesNotMatch(x, BAD);
});
t("直前の送信の束だけを見る（今の番の後に作る下書きや、前の束の誘導は混ぜない）", () => {
  const msgs = [C("見積お願いします"), S("御見積書です"), C("ありがとうございます"), S("内覧のご都合よろしいお日にちは？"), C("はい")];
  const leads = leadsOfPrevBurst(msgs as never);
  assert.deepEqual(leads.map((l) => l.kind), ["内覧"]);
});

t("プロファイルの温度感（前回の気持ち）の行も MINDSET_FRESH_READ=on の時だけ外す・off は元の式のまま", () => {
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
  // 2026-12-01 作業員A（今の main の上に作り直した形）: on の時は温度感を足さず印 mindset_fresh・off は元の if (emotion) のまま
  assert.ok(src.includes("if (emotion && (await import(\"@/app/lib/mindset-fresh-read\")).mindsetFreshReadEnabled()) mindsetFreshMark = 1;\n    else if (emotion) profileLines.push(`- 温度感: ${emotion}（${emotionChoicesText()}）`);"));
  assert.equal(src.split("mindsetFreshReadEnabled()").length - 1, 1); // 条件の1か所だけ
  assert.equal(mindsetFreshReadEnabled({}), false); // off の時は !false＝元の if (emotion) と同じ
});

console.log(`\n${n} 件 OK`);
