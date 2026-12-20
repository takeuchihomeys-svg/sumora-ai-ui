// 2段の約束がブレインの AIX を書き換える番を名簿の種類だけ材料に下げる（two-stage-keep-brain-aix.ts・2026-12-11 作業員F）
// 実行: npx tsx app/lib/__tests__/two-stage-keep-brain-aix.test.ts
import { twoStageUnlessBrainAix, twoStageKindOf, keepBrainAixKinds, noCustomerTurnSinceOurs } from "../two-stage-keep-brain-aix";
import type { DemotedOverride } from "../override-demote";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const ON = { TWO_STAGE_KEEP_BRAIN_AIX: "on" };
const V = (kind: string) => ({ kind: "check", source: `rule:two_stage_promise(${kind})`, direction: "d", keyTopic: "k" });
const base = (kind: string, extra: Record<string, unknown> = {}) => { const demoted: DemotedOverride[] = []; const marks: Record<string, number> = {}; return { demoted, marks, args: { twoStage: V(kind), llmOwnAix: "property_send", finalAix: "property_send", decisionSource: "llm", demoted, marks, env: ON, ...extra } }; };

t("出所の種類", twoStageKindOf("no_aix:rule:two_stage_promise(pickup_unless_ack)") === "pickup_unless_ack" && twoStageKindOf("llm") === null);
t("既定の名簿は悪くなる番0の種類だけ（12/12 R1: check_question は手打ちの返信2で外した）", keepBrainAixKinds({}).join() === "pickup");
{ const b = base("check_question"); t("守り: check_question は既定の名簿の外（110b3053 型「わかりました😢」に返信）", twoStageUnlessBrainAix(b.args) !== null && b.demoted.length === 0); }
t("名簿は env で広げられる", keepBrainAixKinds({ TWO_STAGE_KEEP_BRAIN_AIX_KINDS: "pickup, brought_estimate" }).join() === "pickup,brought_estimate");
{ const b = base("pickup"); const r = twoStageUnlessBrainAix(b.args);
  t("on × 名簿の種類 × ブレインの AIX ＝最終 → 約束にしない（null）・材料に下げた記録・印", r === null && b.demoted.length === 1 && b.demoted[0].src.endsWith("(brain_aix)") && b.demoted[0].brain === "property_send" && b.marks.two_stage_keep_brain_aix === 1, { r, d: b.demoted }); }
{ const b = base("pickup", { env: {} }); t("既定 off は今まで通り約束", twoStageUnlessBrainAix(b.args) !== null && b.demoted.length === 0); }
{ const b = base("pickup_unless_ack"); t("守り: 名簿の外（pickup_unless_ack は 30日 直る34・悪くなる34）", twoStageUnlessBrainAix(b.args) !== null && b.demoted.length === 0); }
{ const b = base("brought_both"); t("守り: 名簿の外（brought_both 25・16）", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { llmOwnAix: null }); t("守り: ブレイン自身は AIX を選んでいない", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { llmOwnAix: "property_check_result" }); t("守り: ブレインの AIX と最終の AIX が違う（他の決まりが変えた）", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { decisionSource: "guard:first_contact" }); t("守り: 初回の挨拶の番（B22）", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { postApply: true }); t("守り: 申込の後", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("brought_estimate", { env: { ...ON, TWO_STAGE_KEEP_BRAIN_AIX_KINDS: "brought_estimate" } }); t("名簿を広げた種類は下げる", twoStageUnlessBrainAix(b.args) === null); }
// 「約束が最後」（TWO_STAGE_KEEP_AIX_AFTER_PROMISE・12/11 目読み）: 実物の文（伏せ字）
const NOW = Date.parse("2026-11-15T03:09:00Z");
const PROMISE = { sender: "staff", text: "〇〇さん お世話になっております！！ かしこまりました！！ 南堀江・新町・桜川・西長堀周辺全域から家賃・共益費込みのお部屋ピックアップしてお送りさせて頂きます！！", created_at: "2026-11-15T03:06:00Z", is_aix_generated: false };
const CUST_BEFORE = { sender: "customer", text: "事前に内覧させて頂ける物件何点か送って頂ければと思います", created_at: "2026-11-15T03:00:00Z" };
const CUST_AFTER = { sender: "customer", text: "条件少し変更してもいいですか？ 桜川駅周辺の、ペット飼育可を追加でお願いします", created_at: "2026-11-15T03:08:00Z" };
const AP = { TWO_STAGE_KEEP_AIX_AFTER_PROMISE: "on" };
const ap = (msgs: unknown[], extra: Record<string, unknown> = {}) => base("pickup_unless_ack", { env: AP, messagesNewestFirst: msgs, nowMs: NOW, ...extra });
{ const b = ap([PROMISE, CUST_BEFORE]); t("約束が最後（2cb0feb7 型）は物件の AIX のまま", twoStageUnlessBrainAix(b.args as never) === null && b.marks.two_stage_keep_aix_after_promise === 1 && /after_promise/.test(b.demoted[0]?.src ?? ""), b.demoted); }
{ const b = ap([{ sender: "staff", text: "[画像]", created_at: "2026-11-15T03:07:00Z" }, PROMISE, CUST_BEFORE]); t("約束の後の画像は飛ばす", twoStageUnlessBrainAix(b.args as never) === null); }
{ const b = ap([CUST_AFTER, PROMISE]); t("守り: 約束の後にお客様が条件を変えた（3623ee42 型）は約束が先", twoStageUnlessBrainAix(b.args as never) !== null && b.demoted.length === 0); }
{ const b = ap([PROMISE, CUST_BEFORE], { nowMs: NOW + 7 * 3600_000 }); t("守り: 約束から6時間を超えた", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = ap([{ ...PROMISE, is_aix_generated: true }, CUST_BEFORE]); t("守り: 最後が AIX の文", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = ap([{ ...PROMISE, text: "かしこまりました！！ 11/26（木）ご案内させて頂きます！！" }, CUST_BEFORE]); t("守り: 最後のこちらの文が約束でない", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = base("brought_both", { env: AP, messagesNewestFirst: [PROMISE, CUST_BEFORE], nowMs: NOW }); t("守り: brought_both は約束が最後でも下げない（30日で0件）", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = ap([PROMISE, CUST_BEFORE], { env: {} }); t("既定 off は約束が最後でも約束", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = ap(undefined as never); t("会話を渡さない時は見ない", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = ap([PROMISE, CUST_BEFORE], { decisionSource: "guard:first_contact" }); t("守り: 初回の挨拶の番", twoStageUnlessBrainAix(b.args as never) !== null); }

// 「お客様の新しい発言なし」（TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN・12/12 R1・30日 すぐAIX 5・約束 0）: 実物の文（伏せ字）
const NC = { TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN: "on" };
const OURS_ANSWER = { sender: "staff", text: "かしこまりました！！ 11/21(土)13:00〜17:00にてお部屋のご案内可能です！！", created_at: "2026-11-18T01:20:00Z", is_aix_generated: false };
const AIX_CARD = { sender: "staff", text: "🌟セレニテ桜川駅前プリエ 0812 家賃管理費込100,200円の1DKで、〇〇さんにかなりオススメ出来るお部屋となります！！", created_at: "2026-12-03T08:08:00Z", is_aix_generated: true };
const CUST_ACK = { sender: "customer", text: "お願いします🙇🏻‍♀️", created_at: "2026-11-18T01:10:00Z" };
const CUST_IMG = { sender: "customer", text: "[画像] 【物件の画面（ポータル）】 シャーメゾン山本 LDK12帖", created_at: "2026-11-18T01:21:00Z" };
t("線: 最後がこちらの文", noCustomerTurnSinceOurs([OURS_ANSWER, CUST_ACK]) === true);
t("線: 最後が AIX の文もこちら", noCustomerTurnSinceOurs([AIX_CARD, CUST_ACK]) === true);
t("線: 最後がお客様の画像（物件の画面）はお客様の発言", noCustomerTurnSinceOurs([CUST_IMG, OURS_ANSWER]) === false);
t("線: 空の文は飛ばす", noCustomerTurnSinceOurs([{ sender: "customer", text: " " }, OURS_ANSWER]) === true);
t("線: 会話が無い時は false", noCustomerTurnSinceOurs([]) === false && noCustomerTurnSinceOurs(null) === false);
const nc = (kind: string, msgs: unknown[], extra: Record<string, unknown> = {}) => base(kind, { env: NC, messagesNewestFirst: msgs, ...extra });
{ const b = nc("check_question", [OURS_ANSWER, CUST_ACK], { llmOwnAix: "viewing_invite", finalAix: "viewing_invite" }); t("お客様の新しい発言なし（043502cc 型）は名簿の外でも AIX のまま・印", twoStageUnlessBrainAix(b.args as never) === null && b.marks.two_stage_keep_aix_no_customer_turn === 1 && /no_customer_turn/.test(b.demoted[0]?.src ?? ""), b.demoted); }
{ const b = nc("pickup_unless_ack", [AIX_CARD, CUST_ACK]); t("最後が AIX の文の後の見直しも AIX のまま", twoStageUnlessBrainAix(b.args as never) === null); }
{ const b = nc("pickup_unless_ack", [CUST_AFTER, PROMISE]); t("守り: お客様が条件を足した番（3623ee42 型）は約束", twoStageUnlessBrainAix(b.args as never) !== null && b.demoted.length === 0); }
{ const b = nc("brought_both", [CUST_IMG, OURS_ANSWER]); t("守り: お客様が物件を送ってきた番は約束", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = nc("pickup_unless_ack", [OURS_ANSWER, CUST_ACK], { env: {} }); t("既定 off は今まで通り約束", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = nc("pickup_unless_ack", undefined as never); t("会話を渡さない時は見ない", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = nc("pickup_unless_ack", [OURS_ANSWER, CUST_ACK], { decisionSource: "guard:first_contact" }); t("守り: 初回の挨拶の番", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = nc("pickup_unless_ack", [OURS_ANSWER, CUST_ACK], { postApply: true }); t("守り: 申込の後", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = nc("pickup_unless_ack", [OURS_ANSWER, CUST_ACK], { llmOwnAix: "property_check_result" }); t("守り: ブレインの AIX と最終が違う", twoStageUnlessBrainAix(b.args as never) !== null); }
{ const b = base("pickup_unless_ack", { env: { ...NC, TWO_STAGE_KEEP_AIX_AFTER_PROMISE: "on" }, messagesNewestFirst: [PROMISE, CUST_BEFORE], nowMs: NOW }); t("両方 on で約束が最後は after_promise の印（重ねない）", twoStageUnlessBrainAix(b.args as never) === null && b.demoted.length === 1 && b.marks.two_stage_keep_aix_after_promise === 1 && !b.marks.two_stage_keep_aix_no_customer_turn); }
console.log(`two-stage-keep-brain-aix: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
