// app/lib/__tests__/staged-switches-1206.test.ts
// 2026-12-06 作業員D（統括役の頼み）: env だけで読んでいた7本を段階で読む形に。env の =on／未設定の答えは今と同じ・会話の入れ物の中では yuma の段が効く
import { staleDayDraftClearEnabled } from "../stale-day-draft";
import { ledgerApplyFormLabelOn } from "../action-ledger";
import { sentImageFactOn } from "../sent-image-fact";
import { unsendLogOn } from "../unsend-log";
import { lineWebhookGapsOn } from "../line-webhook-gaps";
import { sharedRefGuard1121On } from "../shared-property-ref";
import { customerImageDeepReadOn } from "../customer-image-deep-read";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let passed = 0, failed = 0;
function t(name: string, ok: boolean) { if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name); } }

type Env = Record<string, string | undefined>;
const READERS: Array<[string, (env: Env) => boolean]> = [
  ["STALE_DAY_DRAFT_CLEAR", (e) => staleDayDraftClearEnabled(e)],
  ["LEDGER_APPLY_FORM_LABEL", (e) => ledgerApplyFormLabelOn(e)],
  ["SENT_IMAGE_FACT", (e) => sentImageFactOn(e)],
  ["UNSEND_LOG", (e) => unsendLogOn(e, "00000000-0000-0000-0000-000000000001")],
  ["LINE_WEBHOOK_GAPS", (e) => lineWebhookGapsOn(e)],
  ["SHARED_REF_GUARD_1121", (e) => sharedRefGuard1121On(e)],
  ["CUSTOMER_IMAGE_DEEP_READ", (e) => customerImageDeepReadOn(e)],
];
const ctx = (conversationId: string, name: string, stage: string | null) => ({ conversationId, overrides: stage ? [{ switch_name: name, stage }] : [], loadedAt: 0, fellBack: false });
const other = "00000000-0000-0000-0000-000000000001";

for (const [name, read] of READERS) {
  console.log("■ " + name);
  t("名簿に既定 off で入る", STAGED_SWITCHES.some((s) => s.name === name && s.defaultStage.kind === "off"));
  t("入れ物の外: env 無しは off・=on は on・=off は off（今と同じ）", !read({}) && read({ [name]: "on" }) && !read({ [name]: "off" }));
  t("表の yuma: YUMA の会話だけ on", runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, name, "yuma"), () => name === "UNSEND_LOG" ? unsendLogOn({}, YUMA_CONVERSATION_ID) : read({}))
    && !runWithSwitchStage(ctx(other, name, "yuma"), () => read({})));
  t("表の all: どの会話でも on・表の off は env の =on より先", runWithSwitchStage(ctx(other, name, "all"), () => read({})) && (name === "UNSEND_LOG" || !runWithSwitchStage(ctx(other, name, "off"), () => read({ [name]: "on" }))));
  // UNSEND_LOG は env の =on／=yuma を今まで通り先に読む（env に値がある時は表を見ない）
}
console.log("■ UNSEND_LOG の env の値は今と同じ");
t("=yuma は YUMA の会話だけ", unsendLogOn({ UNSEND_LOG: "yuma" }, YUMA_CONVERSATION_ID) && !unsendLogOn({ UNSEND_LOG: "yuma" }, other));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
