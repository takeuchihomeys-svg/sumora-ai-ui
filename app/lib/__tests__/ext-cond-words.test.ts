// npx tsx app/lib/__tests__/ext-cond-words.test.ts
// 2026-12-10 作業員L2: 拡張の網に当たらない言い方を寄せる（EXT_COND_WORDS_FILL）。文は 60日の実物の言い方（名前なし）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shikireiVariant, bathVariant, petWant, extCondFill, withExtCondFill, extCondWordsFillOn, EXT_SHIKIREI_RE, EXT_BATH_RE } from "../ext-cond-words";
import { addedText } from "../cond-text-numeric";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
// 拡張の網の写しのずれの見張り（読むだけ）
const bg = readFileSync(join(__dirname, "..", "..", "..", "chrome-extension", "background.js"), "utf8");
ok(bg.includes(EXT_SHIKIREI_RE.source), "敷礼なしの網は background.js と同じ");
const it = readFileSync(join(__dirname, "..", "..", "..", "chrome-extension", "itandi-page-script.js"), "utf8");
ok(it.includes(EXT_BATH_RE.source), "バス・トイレ別の網は itandi-page-script.js と同じ");

// 敷礼
for (const s of ["敷金礼金無し", "敷金礼金ゼロ", "敷金礼金無料", "敷礼無し", "敷金・礼金0円", "ゼロゼロ物件", "敷金礼金無しのみ提案"]) ok(shikireiVariant(s), `敷礼: ${s}`);
for (const s of ["敷金礼金なし", "敷礼0", "敷礼ゼロだと嬉しい", "礼金なし", "敷金なし", "できれば敷金礼金無し"]) ok(!shikireiVariant(s), `敷礼でない・網に当たる・できれば: ${s}`);
// バス・トイレ別
for (const s of ["トイレ風呂別", "風呂トイレ別", "トイレとお風呂が別", "トイレお風呂洗面別", "お風呂トイレ別", "トイレバス別", "トイレ・バス別", "バストイレ別"]) ok(bathVariant(s), `BT: ${s}`);
for (const s of ["トイレ風呂別じゃなくてもいい", "バストイレ別だと嬉しい", "独立洗面台"]) ok(!bathVariant(s), `BT でない: ${s}`);
// ペット
for (const s of ["ペット可", "ペット可能", "猫可", "小型犬1匹飼育可能物件希望", "ペット(猫)可", "犬1匹あり", "猫OKの物件希望", "ペット相談可"]) ok(petWant(s), `ペット: ${s}`);
for (const s of ["ペット不可", "ペット無", "ペット飼育なし", "動物園前", "ペット可だと嬉しい", "将来的にペット可希望", "ペット可NG", "ペットなし対応可能", "小型犬飼育可(飼ってはいないがいずれ)"]) ok(!petWant(s), `ペットでない: ${s}`);

// 書き込みから
const cur = { preferences: "南向き", other_requests: null, pet: false };
const r = extCondFill({ other_requests: "敷金礼金無し・トイレ風呂別・ペット可（猫）" }, cur, addedText);
ok(r.updates.preferences === "南向き・敷金礼金なし・バストイレ別" && r.updates.pet === true, JSON.stringify(r));
ok(EXT_SHIKIREI_RE.test(String(r.updates.preferences)) && EXT_BATH_RE.test(String(r.updates.preferences)), "足した文は網に当たる");
ok(!extCondFill({ other_requests: "トイレ風呂別" }, { preferences: "バストイレ別", other_requests: null }, addedText).kinds.length, "既に網の語がある");
ok(!extCondFill({ other_requests: "ペット可" }, { preferences: null, other_requests: null, pet: true }, addedText).kinds.length, "列 pet が既に true");
ok(!extCondFill({ other_requests: "ペット可", pet: false }, cur, addedText).kinds.includes("pet"), "書き込み自体が pet を持つ時は上書きしない");
ok(!extCondFill({ other_requests: "ペット可" }, { preferences: null, other_requests: "ペット可", pet: false }, addedText).kinds.length, "新しく足された文字でなければ寄せない");
ok(!extCondFill({ other_requests: "敷金礼金無し" }, { preferences: "敷礼0", other_requests: null }, addedText).kinds.includes("shikirei"), "行に網の語があれば足さない");
// スイッチ
const conds = { other_requests: "トイレ風呂別" };
ok(withExtCondFill(conds, cur, addedText, { env: {} }) === conds, "off は何もしない");
ok((withExtCondFill(conds, cur, addedText, { env: { EXT_COND_WORDS_FILL: "on" } }) as { preferences?: string }).preferences === "南向き・バストイレ別", "on で足す");
ok(!extCondWordsFillOn({}), "既定 off");
console.log(`ext-cond-words: ${n} OK`);
