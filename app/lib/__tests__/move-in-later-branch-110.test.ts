// MOVE_IN_LATER_BRANCH_110（#737・2026-12-16 作業員W3）: farMoveIn の無い読み手の分かれ道 入居時期が先 を約110日の線で開く
// 実行: npx tsx app/lib/__tests__/move-in-later-branch-110.test.ts
import { moveInLaterBeyondLine, moveInDaysOf, moveInLaterBranch110On } from "../move-in-later-branch-110";
import { locateApplyRoute, resolveRouteBranch, type ApplyRouteSignals } from "../apply-route-map";
import { MOVE_IN_SEARCH_NOW_DAYS } from "../time-map";
export {};
let passed = 0, failed = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`, extra ?? ""); } };
const NOW = Date.parse("2026-10-23T03:00:00Z"); // JST 10/23 12:00
const ON = { MOVE_IN_LATER_BRANCH_110: "on" };
const withEnv = <T,>(env: Record<string, string>, f: () => T): T => { const prev: Record<string, string | undefined> = {}; for (const k of Object.keys(env)) { prev[k] = process.env[k]; process.env[k] = env[k]; } try { return f(); } finally { for (const k of Object.keys(env)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } } };
const sig = (text: string, o: Partial<ApplyRouteSignals> = {}): ApplyRouteSignals => ({ stage: "proposing", ledger: { propertiesSentCount: 0 } as never, customerTurnText: text, nowMs: NOW, ...o } as ApplyRouteSignals);

// 本番の 60日の通（12/16 夜に読んだ形・言い回しだけ借りる）
const NEAR = "（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒12月\n②【ご希望の家賃】⇒7万円";           // 約39日
const NEAR2 = "来年2月入居予定だと今探してもすぐ埋まってしまいますかね";                                   // 約100日
const FAR = "（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒2027年6月\n②【ご希望の家賃】⇒8万円";        // 200日超
const EARLY = "入居は2027年6月頃ですが、良い物件があれば早めに引っ越しても大丈夫です";
const DEADLINE = "①【ご入居の時期】⇒2027年3月まで（更新のため）";

t("既定 off", !moveInLaterBranch110On({}) && moveInLaterBranch110On(ON));
t("日数: 12月＝110日以内", (moveInDaysOf(NEAR, NOW) ?? 999) <= MOVE_IN_SEARCH_NOW_DAYS);
t("線: 12月（約40日）は開かない", !moveInLaterBeyondLine(NEAR, NOW));
t("線: 来年2月（約100日）は開かない", !moveInLaterBeyondLine(NEAR2, NOW));
t("線: 2027年6月は開く", moveInLaterBeyondLine(FAR, NOW), moveInDaysOf(FAR, NOW));
t("線: 早めでも可は先でも開かない（9e1690b14）", !moveInLaterBeyondLine(EARLY, NOW));
t("線: 〇月まで（期限）は開かない＝日が分からない扱い", !moveInLaterBeyondLine(DEADLINE, NOW), moveInDaysOf(DEADLINE, NOW));

// off は今まで通り（古い語の読みで開く）
t("off: 12月の条件のフォームは今まで通り分かれ道が開く", resolveRouteBranch(sig(NEAR)).branch === "move_in_later");
// on: farMoveIn の無い読み手（スタッフの画面）は線で決める
withEnv(ON, () => {
  t("on: 12月は開かない（本線のまま＝ピックアップしてお送り）", resolveRouteBranch(sig(NEAR)).branch !== "move_in_later" && locateApplyRoute(sig(NEAR)).branch !== "move_in_later");
  t("on: 来年2月（約100日）は開かない", resolveRouteBranch(sig(NEAR2)).branch !== "move_in_later");
  t("on: 2027年6月は開く（時期を伝えて約束）", resolveRouteBranch(sig(FAR)).branch === "move_in_later");
  t("on: 早めでも可は開かない", resolveRouteBranch(sig(EARLY)).branch !== "move_in_later");
  // ブレインの道（farMoveIn が boolean）は on でも変わらない
  t("on: farMoveIn=true はそのまま開く（ブレインの道は変えない）", resolveRouteBranch(sig(NEAR, { farMoveIn: true } as never)).branch === "move_in_later");
  t("on: farMoveIn=false はそのまま開かない", resolveRouteBranch(sig(FAR, { farMoveIn: false } as never)).branch !== "move_in_later");
});
// 構造: off と on で違うのは farMoveIn が無い時だけ（ブレインの入力は1字も変わらない）
{
  const texts = [NEAR, NEAR2, FAR, EARLY, DEADLINE, "よろしくお願いします"];
  let same = 0;
  for (const x of texts) for (const f of [true, false]) {
    const a = JSON.stringify(locateApplyRoute(sig(x, { farMoveIn: f } as never)));
    const b = withEnv(ON, () => JSON.stringify(locateApplyRoute(sig(x, { farMoveIn: f } as never))));
    if (a === b) same++;
  }
  t("構造: farMoveIn が boolean の時（ブレイン）は off/on で地図が同じ（12通り）", same === 12);
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
