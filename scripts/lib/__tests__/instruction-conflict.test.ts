// scripts/lib/__tests__/instruction-conflict.test.ts — 同じ番の指示どうし／指示と出口が逆を言う番（#1833・統括役の頼み）の構造の試験（作り物の文だけ）
//   見る物: 出所ごとの言い分（⏰ 挨拶・🔚 締め・🙏 何卒の注記・🤝 了承の注記・🔁 セルの型・出口）・逆の組の鍵・竹内さんと下書きがどちら側か・
//   言い分にしない物（書いていない事・外れたかもしれない全力・作り直し）・悪い入力・束ねの数の揃いの自己点検・鍵が ASCII
import assert from "node:assert/strict";
import {
  CONFLICT_FAMILIES, aggregateConflicts, conflictMetricRows, conflictSummaryLine, instructionConflictOf, nanisotsuNoteLean, selfCheckConflicts, shownCellExample, topConflictKeys,
  type CellExampleRule, type ConflictTurn, type ConflictTurnIn,
} from "../instruction-conflict";
import { nanisotsuNote } from "../../../app/lib/takeuchi-reply-form-r13";
import type { ReplyScene } from "../../../app/lib/reply-scene";

let ok = 0;
function t(name: string, fn: () => void): void { fn(); ok++; console.log(`ok ${ok} - ${name}`); }

const NAME = "テストさん";
const NANI = "何卒よろしくお願い致します！！";
const ZEN = "ご満足頂くお部屋が見つかるまでお部屋探し全力でサポートさせて頂きます😌！！";
const BODY = "梅田周辺でお部屋お探しさせて頂きます！！";
const K = `${NAME}\n\nかしこまりました😊！！\n\n`;
const H = `${NAME}\n\nはい😊！！\n\n`;
const base = (o: Partial<ConflictTurnIn>): ConflictTurn => instructionConflictOf({ draft: `${K}${BODY}`, sent: `${K}${BODY}`, ...o });
const keys = (r: ConflictTurn) => r.hits.map((h) => h.key);
const hit = (r: ConflictTurn, key: string) => { const h = r.hits.find((x) => x.key === key); assert.ok(h, `${key} が無い: ${JSON.stringify(r.hits)}`); return h; };
const asciiOnly = (x: unknown) => /^[\x20-\x7e]*$/.test(JSON.stringify(x));

t("何卒: 🔚 は付けない（締めの文に何卒なし）・🙏 は付ける側 → 指示どうしが逆（竹内さんと下書きは付ける側）", () => {
  const r = base({ draft: `${K}${BODY}\n${ZEN}\n${NANI}`, sent: `${K}${BODY}\n${ZEN}\n${NANI}`, closer: { kind: "commit_until_found", nanisotsu: false }, noteLean: true });
  const h = hit(r, "nanisotsu.note_true~closer_false");
  assert.deepEqual([h.kind, h.tk, h.draft], ["inst", "a", "a"]);
  assert.ok(asciiOnly(r), JSON.stringify(r));
});

t("何卒: 🔁 型に何卒がある・🔚 は付けない → 逆（型の言い分は書いてある時だけ）", () => {
  const r = base({ closer: { kind: "commit_until_found", nanisotsu: false }, example: `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}\n${NANI}` });
  assert.ok(keys(r).includes("nanisotsu.example_true~closer_false"));
  // 型に何卒が無いのは言い分にしない（🔚 が付けると言っても逆にならない）
  const r2 = base({ closer: { kind: "none", nanisotsu: true }, example: `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}` });
  assert.ok(!keys(r2).some((k) => k.startsWith("nanisotsu.")), JSON.stringify(r2.hits));
});

t("開口語: ⏰ が許さない「はい」を 🤝 了承の注記が言う → 逆（竹内さんがどちら側かは開口語の値で見る）", () => {
  const r = base({ draft: `${K}${BODY}`, sent: `${H}${BODY}`, greeting: { opener: "kashikomari", openerAllowed: ["kashikomari"] }, ackNote: true });
  const h = hit(r, "opener.greet_kashikomari~ack_hai");
  assert.deepEqual([h.tk, h.draft], ["b", "a"]);
  // ⏰ が はい も許すなら逆ではない
  const r2 = base({ greeting: { opener: "kashikomari", openerAllowed: ["kashikomari", "hai"] }, ackNote: true });
  assert.deepEqual(r2.hits.filter((x) => x.family === "opener"), []);
});

t("開口語: 🔁 型の開口語が ⏰ の許す開口語に無い → 逆・⏰ 以外の2つ（🤝 と 🔁）が違う値でも逆", () => {
  const r = base({ greeting: { opener: "none", openerAllowed: ["none"] }, example: `{name}お世話になっております！！\nはい😊！！\n${BODY}` });
  assert.ok(keys(r).includes("opener.greet_none~example_hai"));
  const r2 = base({ ackNote: true, example: `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}` });
  assert.ok(keys(r2).includes("opener.ack_hai~example_kashikomari"), JSON.stringify(r2.hits));
  // 型の頭が開口語そのもの・{name} が文の中（PAIR_MATRIX の形）でも開口語を読む／{name} の後が開口語でない型は開口語の言い分にしない
  const r4 = base({ greeting: { opener: "kashikomari", openerAllowed: ["kashikomari"] }, example: "はい😊！！\n{name}にオススメ出来るお部屋ピックアップ出来次第お送りさせて頂きます！！" });
  assert.ok(keys(r4).includes("opener.greet_kashikomari~example_hai"), JSON.stringify(r4.hits));
  const r5 = base({ greeting: { opener: "none", openerAllowed: ["none"] }, example: "{name}気になるお部屋ございましたらいつでもお送りください！！" });
  assert.deepEqual(r5.hits.filter((x) => x.family === "opener"), []);
  // 許す開口語が無い（空）は全部許す＝逆にしない
  const r3 = base({ greeting: { opener: "hai", openerAllowed: [] }, example: `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}` });
  assert.deepEqual(r3.hits.filter((x) => x.family === "opener"), []);
});

t("締め: 🔚 が空（none・何卒なし＝「全力でサポート」を足さない）・🔁 型に全力サポート → 逆／外れたかもしれない型は言い分にしない", () => {
  const ex = `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}\n${ZEN}`;
  const r = base({ closer: { kind: "none", nanisotsu: false }, example: ex });
  assert.ok(keys(r).includes("zenryoku.example_true~closer_false"), JSON.stringify(r.hits));
  const r2 = base({ closer: { kind: "none", nanisotsu: false }, example: ex, exampleCommitMaybeStripped: true });
  assert.ok(!keys(r2).some((k) => k.startsWith("zenryoku.")));
  assert.ok(r2.unknown.includes("example_zenryoku_maybe_stripped"));
  // 🔚 の種類が別の締め（お気軽に）でも、全力サポートを足すなとは書いていない＝逆にしない
  const r3 = base({ closer: { kind: "open_door", nanisotsu: false }, example: ex });
  assert.ok(!keys(r3).some((k) => k.startsWith("zenryoku.")));
});

t("絵文字: 🔚 の締めの文に絵文字・出口が絵文字を外した → 指示と出口が逆", () => {
  const r = base({
    closer: { kind: "open_door", nanisotsu: false },
    exitEdits: [{ gen: 0, exit: "wording_1002", removed: ["気になる点出てきましたらいつでもお気軽にご連絡ください😌！！"], added: ["気になる点出てきましたらいつでもお気軽にご連絡ください！！"], why: ["x"] }],
  });
  const h = hit(r, "emoji.closer_true~exit.wording_1002_false");
  assert.equal(h.kind, "exit");
  // お気軽にの文は外した側にも足した側にもある＝出口の言い分にならない
  assert.ok(!keys(r).some((k) => k.startsWith("okigaru.")));
});

t("出口が 🔚 の何卒を外す → 指示と出口が逆／作り直しは全文の置き換えなので数えない／名前が ASCII でない出口は点検の問題", () => {
  const r = base({
    closer: { kind: "none", nanisotsu: true },
    exitEdits: [
      { gen: 0, exit: "stripSomething", removed: [NANI], added: [] },
      { gen: 2, exit: "final_check_regen", removed: [`${BODY}\n${NANI}`], added: [BODY] },
      { gen: 0, exit: "出口", removed: [NANI], added: [] },
    ],
  });
  assert.ok(keys(r).includes("nanisotsu.closer_true~exit.stripSomething_false"));
  assert.ok(!keys(r).some((k) => k.includes("final_check_regen")));
  assert.ok(r.problems.includes("exit_name_not_ascii"));
});

t("言い分がそろっている番は食い違い 0", () => {
  const r = base({
    greeting: { opener: "kashikomari", openerAllowed: ["kashikomari", "hai"] }, closer: { kind: "commit_until_found", nanisotsu: true }, noteLean: true,
    example: `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}\n${ZEN}\n${NANI}`,
  });
  assert.deepEqual(r.hits, []);
  assert.ok(r.ok);
});

t("悪い入力は ok にしない・点検の問題にする（文でない・空・控えの形が崩れている）", () => {
  const a = instructionConflictOf({ draft: 1, sent: `${K}${BODY}` });
  assert.ok(!a.ok && a.problems.includes("draft_not_string"));
  const b = instructionConflictOf({ draft: " ", sent: `${K}${BODY}` });
  assert.ok(!b.ok && b.problems.includes("draft_empty"));
  const c = base({ exitEdits: "x", closer: { kind: "commit_until_found", nanisotsu: "false" }, noteLean: "yes", ackNote: 1, example: 3, greeting: { opener: "maybe" } });
  for (const p of ["exitEdits_not_array", "closer_nanisotsu_not_boolean", "note_lean_not_boolean", "ack_note_not_boolean", "example_not_string", "greeting_opener_unknown"]) assert.ok(c.problems.includes(p), `${p}: ${JSON.stringify(c.problems)}`);
  const d = base({ exitEdits: [null, 5, { exit: "okExit", removed: "not-array" }] });
  assert.equal(d.problems.filter((p) => p === "exitEdit_bad_row").length, 2);
});

const ALL: ConflictTurn[] = [
  base({ draft: `${K}${BODY}\n${ZEN}\n${NANI}`, sent: `${K}${BODY}\n${ZEN}\n${NANI}`, closer: { kind: "commit_until_found", nanisotsu: false }, noteLean: true }),
  base({ draft: `${K}${BODY}`, sent: `${H}${BODY}`, greeting: { opener: "kashikomari", openerAllowed: ["kashikomari"] }, ackNote: true }),
  base({ closer: { kind: "none", nanisotsu: false }, example: `{name}お世話になっております！！\nかしこまりました😊！！\n${BODY}\n${ZEN}` }),
  base({ closer: { kind: "open_door", nanisotsu: false }, exitEdits: [{ exit: "wording_1002", removed: ["ご連絡ください😌！！"], added: ["ご連絡ください！！"] }] }),
  base({ closer: { kind: "commit_until_found", nanisotsu: true }, noteLean: true }),
  instructionConflictOf({ draft: "", sent: `${K}${BODY}` }),
];

t("束ねの数が揃う（句ごとの番・締めの句のどれか・どれかの句・鍵の両側の和）", () => {
  const a = aggregateConflicts(ALL);
  assert.deepEqual(selfCheckConflicts(a), [], JSON.stringify(a));
  assert.deepEqual([a.turns, a.bad], [5, 1]);
  assert.deepEqual([a.inst.nanisotsu, a.inst.opener, a.inst.zenryoku, a.exit.emoji], [1, 1, 1, 1]);
  assert.deepEqual([a.closerInst, a.anyInst, a.anyExit], [1, 3, 1]);
  const top = topConflictKeys(a, "inst");
  assert.equal(top.length, 3);
  for (const f of CONFLICT_FAMILIES) assert.ok(a.inst[f] <= a.turns && a.exit[f] <= a.turns);
  assert.ok(asciiOnly(a));
});

t("壊れた束ねを自己点検が止める（番の数と鍵の数・鍵の種類・開口語の出口・ASCII）", () => {
  const a = aggregateConflicts(ALL);
  const b1 = JSON.parse(JSON.stringify(a)) as typeof a;
  b1.inst.omachi = 1;
  assert.ok(selfCheckConflicts(b1).includes("inst_keys:omachi"));
  const b2 = JSON.parse(JSON.stringify(a)) as typeof a;
  const k = Object.keys(b2.keys).find((x) => x.startsWith("emoji."));
  assert.ok(k);
  const s = b2.keys[k];
  assert.ok(s);
  s.kind = "inst";
  assert.ok(selfCheckConflicts(b2).some((x) => x.startsWith("key_kind:")));
  const b3 = JSON.parse(JSON.stringify(a)) as typeof a;
  b3.exit.opener = 1;
  assert.ok(selfCheckConflicts(b3).includes("opener_exit"));
  const b4 = JSON.parse(JSON.stringify(a)) as typeof a;
  b4.problems["点検"] = 1;
  assert.ok(selfCheckConflicts(b4).some((x) => x.startsWith("key_not_ascii_or_long:")));
  const b5 = JSON.parse(JSON.stringify(a)) as typeof a;
  const s5 = Object.values(b5.keys)[0];
  assert.ok(s5);
  s5.tkA += 1;
  assert.ok(selfCheckConflicts(b5).some((x) => x.startsWith("key_sides:")));
});

t("quality_daily の行: 名は phrase_conflict: で始まる ASCII・重ならない・句ごとの行がそろう", () => {
  const rows = conflictMetricRows(aggregateConflicts(ALL));
  const names = rows.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length);
  for (const r of rows) assert.ok(/^phrase_conflict:[\x21-\x7e]{1,110}$/.test(r.metric) && Number.isFinite(r.value), r.metric);
  for (const f of CONFLICT_FAMILIES) assert.ok(names.includes(`phrase_conflict:${f}.inst`) && names.includes(`phrase_conflict:${f}.exit`), f);
  assert.ok(asciiOnly(rows));
  assert.ok(conflictMetricRows(aggregateConflicts([])).every((r) => Number.isFinite(r.value)));
});

t("報告の1行に 句ごとの番の数（指示どうし・指示と出口）が入る", () => {
  const a = aggregateConflicts(ALL);
  const line = conflictSummaryLine(a);
  assert.ok(line.includes(`何卒 ${a.inst.nanisotsu}`) && line.includes(`開口語 ${a.inst.opener}`) && line.includes(`締め ${a.closerInst}`) && line.includes(`絵文字 ${a.exit.emoji}`), line);
  assert.ok(line.includes(`（番 ${a.turns}）`), line);
});

t("🙏 の注記の向き: 今のコードの注記の文で読む（全力で締める番は全力の一文が先・初回は続ける／それ以外は続けない）", () => {
  const note = (scene: ReplyScene, isFirstContact: boolean, ackOnly = false, env: Record<string, string | undefined> = {}) => nanisotsuNote({ scene, isFirstContact, ackOnly }, env);
  assert.equal(nanisotsuNoteLean(note("question", true), "commit_until_found"), true);   // 初回の全力の一文（続ける）が質問の向きより先
  assert.equal(nanisotsuNoteLean(note("ack", false), "commit_until_found"), false);      // 2回目以降は全力で締める時は続けない（付ける側より先）
  assert.equal(nanisotsuNoteLean(note("ack", false), "none"), true);
  assert.equal(nanisotsuNoteLean(note("conditions", false, true), null), true);          // 了承だけは付ける側
  assert.equal(nanisotsuNoteLean(note("question", false), "open_door"), false);
  assert.equal(nanisotsuNoteLean(note("conditions", false), "open_door"), null);         // どちらでもよい
  assert.equal(nanisotsuNoteLean(note("question", false, false, { TAKEUCHI_FORM_R13: "off" }), null), null); // 注記なし
  assert.equal(nanisotsuNoteLean(3, null), null);
  assert.equal(nanisotsuNoteLean("", "commit_until_found"), null);
});

t("見せたセルの型: 送った件数で分ける型・前提の語がある型（無ければ代わりの型・代わりも無ければ元の型）", () => {
  const bySent: CellExampleRule = { example: "元", exampleBySent: { none: "まだ", sent: "送った後" } };
  assert.equal(shownCellExample(bySent, { propertiesSentCount: 0, customerNorm: "" }), "まだ");
  assert.equal(shownCellExample(bySent, { propertiesSentCount: 3, customerNorm: "" }), "送った後");
  assert.equal(shownCellExample(bySent, { propertiesSentCount: "3", customerNorm: "" }), "まだ"); // 数でない件数は 0 と読む
  const req: CellExampleRule = { example: "前提あり", exampleRequires: /検討/, exampleFallback: "代わり" };
  assert.equal(shownCellExample(req, { propertiesSentCount: null, customerNorm: "検討します" }), "前提あり");
  assert.equal(shownCellExample(req, { propertiesSentCount: null, customerNorm: "了解です" }), "代わり");
  assert.equal(shownCellExample({ example: "前提あり", exampleRequires: /検討/ }, { propertiesSentCount: null, customerNorm: "了解です" }), "前提あり");
  assert.equal(shownCellExample(null, { propertiesSentCount: 0, customerNorm: "" }), null);
  assert.equal(shownCellExample({ example: 5 }, { propertiesSentCount: 0, customerNorm: "" }), null);
});

console.log(`\n${ok} ok`);
