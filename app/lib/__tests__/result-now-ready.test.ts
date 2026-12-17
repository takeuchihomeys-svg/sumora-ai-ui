// 今すぐ結果を出せるか（app/lib/result-now-ready.ts・RESULT_NOW_READY_LINE）
// 実行: npx tsx app/lib/__tests__/result-now-ready.test.ts（自己完結ハーネス。全 PASS で exit 0）
import { resultNowReadyOn, resultNowReadyLine, mgmtHoursFact, summarizeDocs, READY_ASK_RE } from "../result-now-ready";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${(e as Error).message}`); console.log(`  ✗ ${name}: ${(e as Error).message}`); }
}
function eq<T>(a: T, b: T, m = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); }
function ok(c: unknown, m = "") { if (!c) throw new Error(m || "not ok"); }

// 2026-12-16（水）JST の時刻
const wed = (h: number) => Date.parse(`2026-12-16T${String(h).padStart(2, "0")}:30:00+09:00`);
const sat = (h: number) => Date.parse(`2026-12-19T${String(h).padStart(2, "0")}:30:00+09:00`);

it("既定は off", () => eq(resultNowReadyOn({}), false));
it("平日 10時は両方の線の内", () => { const f = mgmtHoursFact({ nowMs: wed(10) }); eq(f.mgmtOpen, true); eq(f.listingOpen, true); });
it("8時・18時は管理会社の線の外（9時前も外＝1ceffebb）", () => { eq(mgmtHoursFact({ nowMs: wed(8) }).mgmtOpen, false); eq(mgmtHoursFact({ nowMs: wed(18) }).mgmtOpen, false); });
it("T1: 19時は空きの確かめの線の内・管理会社の線の外", () => { const f = mgmtHoursFact({ nowMs: wed(19) }); eq(f.listingOpen, true); eq(f.mgmtOpen, false); ok(/21時の線の内/.test(f.text)); });
it("T1: 21時は空きの確かめも線の外", () => eq(mgmtHoursFact({ nowMs: wed(21) }).listingOpen, false));
it("T2: 土曜でも曜日で休みと決め打たない（会社ごと）", () => { const f = mgmtHoursFact({ nowMs: sat(11) }); eq(f.mgmtOpen, true); ok(/会社ごと/.test(f.text)); ok(!/休みの扱い|土日祝は休み/.test(f.text)); });
it("資料の空きを数える", () => {
  eq(summarizeDocs([]), "この会話で読んだ物件の資料: なし");
  eq(summarizeDocs([{ status: "空室", moveInTiming: "即入居可" }, { status: "空室", moveInTiming: "即入居可" }, { status: null, moveInTiming: null }]), "この会話で読んだ物件の資料 3枚: 空室・即入居可 2／空きの記載を読めない 1");
});
it("問いの無い番（お礼だけ）は出さない", () => eq(resultNowReadyLine({ customerText: "ありがとうございます！", nowMs: wed(10), candidates: 3, docs: [] }), ""));
it("確かめる問い・探す依頼は出す", () => { ok(READY_ASK_RE.test("まだ空いてますか")); ok(READY_ASK_RE.test("他にも探してください")); });
it("1行の中身（営業時間・候補・資料）", () => {
  const l = resultNowReadyLine({ customerText: "他の物件もありますか", nowMs: wed(10), candidates: 2, docs: [{ status: "退去予定", moveInTiming: "1月下旬頃" }] });
  ok(/9〜18時の内/.test(l)); ok(/台帳の候補（7日以内・未送付）: 2件/.test(l)); ok(/退去予定・1月下旬頃 1/.test(l)); ok(/決めるのはあなた/.test(l));
});
it("読めない時は「読めない」と書く（0件と書かない）", () => {
  const l = resultNowReadyLine({ customerText: "空いてますか", nowMs: wed(20), candidates: null, docs: null });
  ok(/台帳の候補: 読めない/.test(l)); ok(/物件の資料: 読めない/.test(l)); ok(/9〜18時の外/.test(l)); ok(/21時の線の内/.test(l));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log(" - " + f); process.exit(1); }
