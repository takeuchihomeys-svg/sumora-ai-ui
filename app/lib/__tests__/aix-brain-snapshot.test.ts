// AIX の文の番の送った例に残すブレインの控え（tpo-debug-fallback.pickAixBrainSnapshot・2026-12-10 作業員F・記録だけ）
// 実行: npx tsx app/lib/__tests__/aix-brain-snapshot.test.ts
import { pickAixBrainSnapshot, aixExampleBrainSnapshotEnabled } from "../tpo-debug-fallback";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const s1 = pickAixBrainSnapshot({ reply_direction: "物件の募集状況を確認する約束", suggested_action: "property_check", suggested_reply_mode: "aix", analyzed_msg_ts: "2026-12-10T07:00:00Z", customer_questions: ["x"] }, { reply_direction: "古い" });
t("今の判断を先に・要る欄だけ", s1?.source === "suggested_aix_meta" && s1.reply_direction === "物件の募集状況を確認する約束" && s1.suggested_action === "property_check" && s1.reply_mode === "aix" && !("customer_questions" in (s1 as object)), s1);
const s2 = pickAixBrainSnapshot(null, { reply_direction: "内覧の日程を伺う", suggested_action: null });
t("表示で消えた時は last_brain_meta", s2?.source === "last_brain_meta" && s2.reply_direction === "内覧の日程を伺う" && s2.suggested_action === null, s2);
t("どちらにも方向も AIX も無ければ残さない", pickAixBrainSnapshot({ reply_direction: "  " }, {}) === null && pickAixBrainSnapshot([], "x") === null);
t("長い方向は 400 字で切る", (pickAixBrainSnapshot({ reply_direction: "あ".repeat(900) }, null)?.reply_direction ?? "").length === 400);
t("戻す口", aixExampleBrainSnapshotEnabled({}) && !aixExampleBrainSnapshotEnabled({ AIX_EXAMPLE_BRAIN_SNAPSHOT: "off" }));
console.log(`aix-brain-snapshot: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
