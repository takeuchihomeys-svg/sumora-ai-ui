// 2026-12-09 作業員D: 日付の過ぎた内覧の予定を、実施の手がかりがあれば done にする（viewing-lapse-done.ts）
// 実行: npx tsx app/lib/__tests__/viewing-lapse-done.test.ts（自己完結ハーネス。全 PASS で exit 0）
// お礼の文は実送信の形（名前は伏せた）。日がずれた例は 12/09 の軽い読みの実物（翌日に別の行がある＝日をずらした内覧）
import { decideLapsedOrDone, thankedViewingYmd, isAfterGreetingLog } from "../viewing-lapse-done";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function expect<T>(actual: T) {
  return { toBe(exp: T) { if (JSON.stringify(actual) !== JSON.stringify(exp)) throw new Error(`expected ${JSON.stringify(exp)} but got ${JSON.stringify(actual)}`); } };
}

const THANKS = "〇〇さん\n本日はお時間頂きありがとうございました！！\nお部屋の方いかがでしたでしょうか？";
const THANKS_INLINE = "〇〇さん本日お時間頂きありがとうございました！！";
const THANKS_YESTERDAY = "〇〇さん\n昨日はお時間頂きありがとうございました！！";

it("当日の「本日は」のお礼は送った日の内覧", () => {
  expect(thankedViewingYmd(THANKS, "2026-12-05T09:30:00Z")).toBe("2026-12-05");
});
it("JST の夜（UTC では前日）でも JST の日で読む", () => {
  expect(thankedViewingYmd(THANKS_INLINE, "2026-12-05T13:10:00Z")).toBe("2026-12-05");
});
it("翌日の「昨日は」のお礼は前の日の内覧", () => {
  expect(thankedViewingYmd(THANKS_YESTERDAY, "2026-12-06T02:00:00Z")).toBe("2026-12-05");
});
it("お礼でない文は null（内覧前の案内）", () => {
  expect(thankedViewingYmd("〇〇さん\n明日お会い出来るのを楽しみにしております！！", "2026-12-05T09:30:00Z")).toBe(null);
});

it("予定日にお礼 → done", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], [{ conversation_id: "c1", text: THANKS, created_at: "2026-12-05T09:30:00Z" }]);
  expect(r.map((x) => [x.to, x.why])).toBe([["done", "staff_thanks"]]);
});
it("翌日の「昨日は」 → 予定日の行が done", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], [{ conversation_id: "c1", text: THANKS_YESTERDAY, created_at: "2026-12-06T02:00:00Z" }]);
  expect(r[0].to).toBe("done");
});
it("日をずらした内覧: 10/06 の予定に 10/07 の「本日は」→ 10/06 は lapsed・10/07 の行だけ done", () => {
  const r = decideLapsedOrDone([
    { id: "old", conversation_id: "c1", scheduled_date: "2026-10-06" },
    { id: "new", conversation_id: "c1", scheduled_date: "2026-10-07" },
  ], [{ conversation_id: "c1", text: THANKS_INLINE, created_at: "2026-10-07T06:09:22Z" }]);
  expect(r.map((x) => [x.id, x.to])).toBe([["old", "lapsed"], ["new", "done"]]);
});
it("別の会話のお礼では done にしない", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], [{ conversation_id: "c2", text: THANKS, created_at: "2026-12-05T09:30:00Z" }]);
  expect(r[0].to).toBe("lapsed");
});
it("手がかり無し → lapsed（今まで通り）", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], []);
  expect(r.map((x) => [x.to, x.why])).toBe([["lapsed", "no_sign"]]);
});
it("AIX 内覧後の挨拶を予定日に送った → done", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], [],
    [{ conversation_id: "c1", aix_type: "greeting_viewing", app_sub_mode: "after", created_at: "2026-12-05T08:00:00Z" }]);
  expect(r.map((x) => [x.to, x.why])).toBe([["done", "aix_after_greeting"]]);
});
it("AIX 内覧前の挨拶では done にしない", () => {
  expect(isAfterGreetingLog({ aix_type: "greeting_viewing", app_sub_mode: "before" })).toBe(false);
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], [],
    [{ conversation_id: "c1", aix_type: "greeting_viewing", app_sub_mode: "before", created_at: "2026-12-05T01:00:00Z" }]);
  expect(r[0].to).toBe("lapsed");
});
it("AIX 内覧後の挨拶が翌日 → done にしない（日を当てる）", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-05" }], [],
    [{ conversation_id: "c1", aix_type: "greeting_viewing", app_sub_mode: "after:x", created_at: "2026-12-06T08:00:00Z" }]);
  expect(r[0].to).toBe("lapsed");
});

// 目読み 12/09（統括役の頼み）で見つけた取り違え: その日の内覧はあったが、この行の部屋は申込が入って見られなかった
const SWAP_LINE = "〇〇さん\nお世話になっております！！\nハイラインⅢ1104号室がお申込みが入ってしまい、お部屋のご案内が出来ない状況となります。\n本日13:00よりアーバン長瀬のご案内させて頂きます！！";
const SWAP_LIST = "〇〇さん\nお送り頂きました物件の中で\n・日生ロイヤルマンション十三 405号室\n・大幸ロイヤルA4 801号室\nこちら2件現在募集中となります！！\nエスフィールドお申込みが入りご内覧ストップしているお部屋となります！！";
it("この行の部屋が「申込が入って案内が出来ない」→ お礼があっても lapsed のまま（2efe46d5 の形・Ⅲ は NFKC で III）", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-08", property_name: "ハイラインIII 1104号室", created_at: "2026-12-04T03:15:00Z" }],
    [{ conversation_id: "c1", text: SWAP_LINE, created_at: "2026-12-08T01:43:00Z" }, { conversation_id: "c1", text: THANKS, created_at: "2026-12-08T05:07:00Z" }]);
  expect(r.map((x) => [x.to, x.why])).toBe([["lapsed", "property_unavailable"]]);
});
it("同じ日の物件名の無い行は done（その日の内覧はあった）", () => {
  const r = decideLapsedOrDone([{ id: "b", conversation_id: "c1", scheduled_date: "2026-12-08", property_name: null }],
    [{ conversation_id: "c1", text: SWAP_LINE, created_at: "2026-12-08T01:43:00Z" }, { conversation_id: "c1", text: THANKS, created_at: "2026-12-08T05:07:00Z" }]);
  expect(r[0].to).toBe("done");
});
it("箇条書きの別の部屋の申込（同じ文の別の行）では外さない（37586702 の形）", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-10-17", property_name: "日生ロイヤルマンション十三 0901号室", created_at: "2026-10-13T00:00:00Z" }],
    [{ conversation_id: "c1", text: SWAP_LIST, created_at: "2026-10-13T03:52:00Z" }, { conversation_id: "c1", text: THANKS, created_at: "2026-10-17T05:44:00Z" }]);
  expect(r[0].to).toBe("done");
});
it("行を作る前の「申込が入った」は見ない", () => {
  const r = decideLapsedOrDone([{ id: "a", conversation_id: "c1", scheduled_date: "2026-12-08", property_name: "ハイラインIII 1104号室", created_at: "2026-12-08T02:00:00Z" }],
    [{ conversation_id: "c1", text: SWAP_LINE, created_at: "2026-12-08T01:43:00Z" }, { conversation_id: "c1", text: THANKS, created_at: "2026-12-08T05:07:00Z" }]);
  expect(r[0].to).toBe("done");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.join("\n")); process.exit(1); }
