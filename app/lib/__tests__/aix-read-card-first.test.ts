// app/lib/__tests__/aix-read-card-first.test.ts — #827 札を AIX【物件確認した】の1通目にも渡す（AIX_READ_CARD_FIRST・既定 off）
import assert from "node:assert/strict";
import { aixReadCardFirstNote, aixReadCardFirstOn, aixBrainReadCard, isAixCardMetaStale } from "../aix-brain-read-card";
import { readFileSync } from "node:fs";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";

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

// 2026-12-15 作業員W1（#827 足りない物 a・b）: 古い判断の門と印
const fresh = { ...meta, analyzed_msg_ts: "2026-12-15T03:00:00.000Z" };
t("古い判断（読んだ後にお客様の発言）＝空", () => { assert.equal(aixReadCardFirstNote(fresh, "property_check_result", ON, { lastCustomerAt: "2026-12-15T03:05:00.000Z" }), ""); });
t("読んだ発言が最後＝札を渡す", () => { assert.equal(aixReadCardFirstNote(fresh, "property_check_result", ON, { lastCustomerAt: "2026-12-15T03:00:00.000Z" }), aixBrainReadCard(fresh).trim()); });
t("読んだ後の発言でも早い時刻＝札を渡す", () => { assert.notEqual(aixReadCardFirstNote(fresh, "property_check_result", ON, { lastCustomerAt: "2026-12-15T02:00:00.000Z" }), ""); });
t("時刻が無い・読めない時は古さで落とさない（2通目と同じ）", () => {
  assert.equal(isAixCardMetaStale(meta, "2026-12-15T03:05:00.000Z"), false);
  assert.equal(isAixCardMetaStale(fresh, null), false);
  assert.equal(isAixCardMetaStale(fresh, "nope"), false);
  assert.equal(isAixCardMetaStale({ analyzed_msg_ts: "x" }, "2026-12-15T03:05:00.000Z"), false);
  assert.equal(isAixCardMetaStale(null, "2026-12-15T03:05:00.000Z"), false);
});
t("off なら古くなくても空", () => { assert.equal(aixReadCardFirstNote(fresh, "property_check_result", {}, { lastCustomerAt: "2026-12-15T03:00:00.000Z" }), ""); });
t("aix/action は最後のお客様の時刻を渡し・届いた番に印", () => {
  const src = readFileSync("app/api/aix/action/route.ts", "utf8");
  assert.match(src, /aixReadCardFirstNote\(aixBrainMeta, String\(action \?\? ""\), process\.env, \{ lastCustomerAt: lastCustomerMsg\?\.rawCreatedAt \?\? null \}\)/);
  assert.match(src, /if \(aixReadCardFirst\) noteWriterMark\("aix_read_card_first"\)/);
});
t("印の表に AIX_READ_CARD_FIRST（#827・aix）", () => { assert.deepEqual(SWITCH_WRITER_MARK.AIX_READ_CARD_FIRST, { mark: "aix_read_card_first", path: "aix", ledger: 827 }); });

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
