// app/lib/__tests__/staged-switches-1210.test.ts
// 2026-12-10 作業員D（統括役の決め 12/10・built_off の (a) のうち名簿に無かった6本）: env だけで読んでいた6本を段階で読む形に。
//   env の =on／未設定の答えは今と同じ・会話の入れ物の中では表の段が効く。読み口は globalThis.__switchStagedOn（画面からも読まれ得る形）。
import { relativeDatesEnabled, withRelativeDatesRule } from "../relative-dates";
import { timeFactsEnabled } from "../time-facts";
import { pickupWhyPendingMatchOn } from "../pickup-link-stages";
import { promiseReadUnifiedOn } from "../promise-read";
import { viewingSameDayAddOnOn } from "../viewing-flow";
import { sentLikeEnabled } from "../sent-like-fit";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let passed = 0, failed = 0;
function t(name: string, ok: boolean) { if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name); } }

type Env = Record<string, string | undefined>;
const READERS: Array<[string, (env: Env) => boolean]> = [
  ["BRAIN_RELATIVE_DATES", (e) => relativeDatesEnabled(e)],
  ["TIME_FACTS", (e) => timeFactsEnabled(e)],
  ["PICKUP_WHY_PENDING_MATCH", (e) => pickupWhyPendingMatchOn(e)],
  ["PROMISE_READ_UNIFIED", (e) => promiseReadUnifiedOn(e)],
  ["VIEWING_SAME_DAY_ADD_ON", (e) => viewingSameDayAddOnOn(e)],
  ["STAR_SENT_LIKE", (e) => sentLikeEnabled(e)],
];
const ctx = (conversationId: string, name: string, stage: string | null) => ({ conversationId, overrides: stage ? [{ switch_name: name, stage }] : [], loadedAt: 0, fellBack: false });
const other = "00000000-0000-0000-0000-000000000001";

for (const [name, read] of READERS) {
  console.log("■ " + name);
  const row = STAGED_SWITCHES.find((s) => s.name === name);
  t("名簿に既定 off で入る・loadTimeOnly の印は無い", !!row && row.defaultStage.kind === "off" && row.loadTimeOnly === undefined);
  t("入れ物の外: env 無しは off・=on は on・=off は off（今と同じ）", !read({}) && read({ [name]: "on" }) && !read({ [name]: "off" }));
  t("表の yuma: YUMA の会話だけ on", runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, name, "yuma"), () => read({})) && !runWithSwitchStage(ctx(other, name, "yuma"), () => read({})));
  t("表の all: どの会話でも on・表の off は env の =on より先", runWithSwitchStage(ctx(other, name, "all"), () => read({})) && !runWithSwitchStage(ctx(other, name, "off"), () => read({ [name]: "on" })));
  t("表に行が無い: 既定 off（env の =on は効く）", !runWithSwitchStage(ctx(other, name, null), () => read({})) && runWithSwitchStage(ctx(other, name, null), () => read({ [name]: "on" })));
}

console.log("■ BRAIN_RELATIVE_DATES の静的な前置きは段で決まる（off は同じ文字列）");
t("off は同じ文字列", withRelativeDatesRule("X", {}) === "X");
t("表の all は読み方を足す", runWithSwitchStage(ctx(other, "BRAIN_RELATIVE_DATES", "all"), () => withRelativeDatesRule("X", {})) !== "X");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
