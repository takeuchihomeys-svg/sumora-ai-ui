// app/lib/__tests__/appeal-effect-stuck.test.ts — 打った手と効き → 書き手の訴求の事実の1行（#878 ④・APPEAL_EFFECT_STUCK_LINE 既定 off）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { effectStuckOf, appealEffectStuckLine, appealEffectStuckLineOn } from "../appeal-effect-stuck";
import { withWriterMarks, writerMarksNow } from "../writer-mark-server";
import type { LedgerEntry } from "../action-ledger";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const at = (h: number) => new Date(Date.UTC(2026, 10, 1, h)).toISOString();
const e = (kind: string, h: number, react: string | null): LedgerEntry => ({ kind, status: "done", at: at(h), customerReactionAfter: react } as unknown as LedgerEntry);
const c = (h: number) => ({ sender: "customer", createdAt: at(h) });
const ON = { APPEAL_EFFECT_STUCK_LINE: "on" };

t("既定 off", appealEffectStuckLineOn({}) === false && appealEffectStuckLineOn(ON) === true);
// 物件を送った → 止まった → 物件を送った → 返事なし（間にお客様の通がある＝2回の送り）
const stuck = { entries: [e("properties_sent", 1, "concern"), e("properties_sent", 5, "none")], msgs: [c(2), c(3)] };
const s = effectStuckOf(stuck);
t("2回続けて進まない", s?.kind === "properties_sent" && s.run === 2 && s.stopped === 1 && s.silent === 1, s);
t("1回だけなら出さない", effectStuckOf({ entries: [e("properties_sent", 1, "concern")], msgs: [c(2)] }) === null);
t("直近が進んだら出さない", effectStuckOf({ entries: [e("properties_sent", 1, "concern"), e("properties_sent", 5, "positive")], msgs: [c(2), c(6)] }) === null);
t("前に進んだ回があっても直近2回が進まなければ出す", effectStuckOf({ entries: [e("properties_sent", 1, "positive"), e("properties_sent", 4, "none"), e("properties_sent", 8, "decline")], msgs: [c(2), c(5), c(9)] })?.run === 2);
t("間にお客様の通が無い同じ手は1回の送り", effectStuckOf({ entries: [e("properties_sent", 1, "none"), e("properties_sent", 2, "concern")], msgs: [c(3)] }) === null);
t("一番新しい手の種類で見る（別の種類が新しい時はその種類）", effectStuckOf({ entries: [e("properties_sent", 1, "concern"), e("properties_sent", 4, "none"), e("estimate_sent", 7, "positive")], msgs: [c(2), c(5), c(8)] }) === null);
t("手が無ければ出さない", effectStuckOf({ entries: [], msgs: [] }) === null);
// 2026-12-26 作業員W2（#878 ④・統括役の決め②・正本 relation-meters.actionSendsOf）: 台帳 ⑦ が none（お客様の通の前にスタッフの別の通）でも
//   お客様が返していた手は、手の後の最初のお客様の通で分け直す。本番の形: 物件を送った → 同じ AIX の続きの通が4分後 → 5分後にお客様の問い（文は作った物）。
//   前は h5 の手が返事なし＝「直近2回続けて進んでいない」と出ていた
const hm = (h: number, mi: number) => new Date(Date.UTC(2026, 10, 1, h, mi)).toISOString();
const burstMsgs = [
  { sender: "customer", text: "うーん、少し高いですね", createdAt: at(2) },
  { sender: "staff", text: "こちらもご確認ください", createdAt: hm(5, 4) },
  { sender: "customer", text: "2件目は内覧できますか？", createdAt: hm(5, 5) },
];
const burstEntries = [e("properties_sent", 1, "concern"), e("properties_sent", 5, "none")];
t("台帳 ⑦ の返事なしでもお客様が問いで返した手は進んだ＝止まり続けにしない", effectStuckOf({ entries: burstEntries, msgs: burstMsgs }) === null, effectStuckOf({ entries: burstEntries, msgs: burstMsgs }));
t("お客様の通がまだ無い手は返事なしのまま", effectStuckOf({ entries: burstEntries, msgs: burstMsgs.slice(0, 2) })?.silent === 1, effectStuckOf({ entries: burstEntries, msgs: burstMsgs.slice(0, 2) }));

(async () => {
  const off = await withWriterMarks(async () => ({ l: appealEffectStuckLine({ ...stuck, env: {} }), m: writerMarksNow() }));
  t("off は空・印なし", off.l === "" && off.m === null, off);
  const on = await withWriterMarks(async () => ({ l: appealEffectStuckLine({ ...stuck, env: ON }), m: writerMarksNow() }));
  t("on は事実の1行・印", on.l.startsWith("【打った手と効き（事実だけ）】") && on.l.includes("物件を送った") && on.l.includes("止まった1・返事なし1") && on.m?.appeal_effect_stuck === 1, on);
  t("何をせよとは書かない", !/してください|すべき|別の|切り替え|次は|提案/.test(on.l), on.l);
  t("申込以降は出さない", appealEffectStuckLine({ ...stuck, env: ON, postApply: true }) === "");
  const route = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  t("書き手の訴求の材料（申込の材料の欄）に並ぶ", /appealReplyNote, appealEffectNote, holdSoftNote/.test(route));
  t("台帳が働く時だけ・申込以降は外す", /if \(isTemplateOptimize \|\| !ledgerActive\) return ""; try \{ return appealEffectStuckLine\(\{ entries: ledger\.entries/.test(route) && /postApply: !!state && DRAFT_SKIP_STATUSES\.has\(state\)/.test(route));
  // 2026-12-26: 分け直しには通の本文が要る＝呼ぶ所が本文を渡す（渡さないと台帳の返事なしの誤りが残る）
  t("呼ぶ所が通の本文を渡す", /appealEffectStuckLine\(\{ entries: ledger\.entries, msgs: recentMessages\.map\(\(m\) => \(\{ sender: m\.sender, text: m\.text \?\? null, createdAt/.test(route));
  console.log(`appeal-effect-stuck: ${pass} 通過 / ${fail} 失敗`);
  if (fail) process.exit(1);
})();
