// app/lib/__tests__/aix-read-card-first.test.ts — #827 札を AIX【物件確認した】の1通目にも渡す（AIX_READ_CARD_FIRST・既定 off）
import assert from "node:assert/strict";
import { aixReadCardFirstNote, aixReadCardFirstOn, aixBrainReadCard } from "../aix-brain-read-card";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const meta = { turn_aims_after: { turnAim: "空きの結果を伝える", midAim: "内覧の日程へ", plant: "1部屋のみ・申込で抑えてから内覧も可" }, main_point: "空きと初期費用" };
const ON = { AIX_READ_CARD_FIRST: "on" };

t("既定 off＝空", () => { assert.equal(aixReadCardFirstOn({}), false); assert.equal(aixReadCardFirstNote(meta, "property_check_result", {}), ""); });
t("on で物件確認した＝2通目と同じ札", () => {
  const c = aixReadCardFirstNote(meta, "property_check_result", ON);
  assert.equal(c, aixBrainReadCard(meta).trim());
  assert.match(c, /この番の目的: 空きの結果を伝える/);
  assert.match(c, /次の2〜3番の狙い: 内覧の日程へ/);
});
t("on でも他の AIX には渡さない", () => {
  for (const a of ["property_send", "property_recommendation", "viewing_invite", "estimate_sheet", "greeting_viewing", ""]) assert.equal(aixReadCardFirstNote(meta, a, ON), "");
});
t("meta が無い時は空", () => { assert.equal(aixReadCardFirstNote(null, "property_check_result", ON), ""); assert.equal(aixReadCardFirstNote(undefined, "property_check_result", ON), ""); });
t("確認・約束の仕込みは札に出ない（結果・確認は入力のまま）", () => {
  const c = aixReadCardFirstNote({ turn_aims_after: { turnAim: "入居日を答える", plant: "最速入居日は管理会社に確認してすぐ連絡する" } }, "property_check_result", ON);
  assert.doesNotMatch(c, /管理会社に確認/);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
