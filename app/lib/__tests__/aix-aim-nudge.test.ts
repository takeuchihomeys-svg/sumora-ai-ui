// 実行: npx tsx app/lib/__tests__/aix-aim-nudge.test.ts（決定論・LLM/DB なし・文は作った物＝竹内さんの型の言い換え）
// 2026-12-09 作業員L2（台帳 #796・87e7dba6）: AIX の2通目に内覧か申込への一言を1つ（AIX_BRAIN_AIM_NUDGE・既定 off）
import { resolveAimNudgeKind, applyAimNudge, prevSecondInviteOf, prevSecondInviteFromMessages, inviteKindOfText, AIM_NUDGE_SKIP_ACTIONS, AIM_NUDGE_LINE, aixBrainAimNudgeOn } from "../aix-aim-nudge";
import { STAGED_SWITCHES } from "../switch-stage";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const BODY = "ご条件に近いお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😌！！";
const PREV_V = ["前にお送りしたお部屋です！！\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！"];
const PREV_N = ["前にお送りしたお部屋です！！\nお手隙の際にご査収ください😌！！"];

t("段の表に既定 off", STAGED_SWITCHES.some((s) => s.name === "AIX_BRAIN_AIM_NUDGE" && s.defaultStage.kind === "off"));
t("env 無しは off", !aixBrainAimNudgeOn({}));
t("ピックアップ → この先の内覧の石＝内覧", resolveAimNudgeKind({ node: "pickup" }).kind === "viewing");
t("提案中 → 内覧", resolveAimNudgeKind({ node: "proposing" }).kind === "viewing");
t("見積の駅（次が内覧）→ 内覧", resolveAimNudgeKind({ node: "estimate" }).kind === "viewing");
t("ヒアリング（次が見積）→ 添えない（見積の型が無い）", resolveAimNudgeKind({ node: "hearing" }).reason === "aim_estimate");
t("内覧済み → 申込", resolveAimNudgeKind({ node: "viewed" }).kind === "apply");
t("内覧の日時が決まっている → 添えない", resolveAimNudgeKind({ node: "viewing_scheduled" }).kind === null && resolveAimNudgeKind({ node: "pickup", viewingScheduled: true }).kind === null);
t("申込以降 → 添えない", ["applying", "won", "apply_prep"].every((n) => resolveAimNudgeKind({ node: n }).reason === "post_apply"));
t("駅が無い → 添えない", resolveAimNudgeKind({ node: null }).reason === "no_aim");
t("分かれ道が断り・保留・検討 → 添えない", ["declined", "postponed", "considering"].every((b) => resolveAimNudgeKind({ node: "proposing", branch: b }).kind === null));
t("お客様が検討する・見送る → 添えない", resolveAimNudgeKind({ node: "proposing", customerTurnText: "一旦家族と検討します" }).reason === "customer_decline_or_hold"
  && resolveAimNudgeKind({ node: "proposing", customerTurnText: "今回は見送ります" }).kind === null);
t("前の2通目の誘いを読む", prevSecondInviteOf(PREV_V) === "viewing" && prevSecondInviteOf(PREV_N) === "none" && prevSecondInviteOf(["資料だけ"]) === null);
{
  const r = applyAimNudge({ node: "pickup", body: BODY, prevInvite: prevSecondInviteOf(PREV_V) });
  t("前に同じ誘い → 締めの行の前に足す", r.added === "viewing" && r.text === `ご条件に近いお部屋ピックアップさせて頂きました！！\n${AIM_NUDGE_LINE.viewing}\nお手隙の際にご査収ください😌！！`);
}
// 12/09 統括役の決め: 初めての2通目は内覧の一言だけ・深夜（JST 22〜8時）と府外は外す・申込は添えない
t("初めての2通目（昼）→ 内覧の一言", applyAimNudge({ node: "pickup", body: BODY, prevInvite: null, nowMs: Date.UTC(2026, 9, 20, 5, 0) }).added === "viewing");
t("初めての2通目（JST 23時）→ 足さない", applyAimNudge({ node: "pickup", body: BODY, prevInvite: null, nowMs: Date.UTC(2026, 9, 20, 14, 0) }).reason === "first_late_night");
t("初めての2通目（府外）→ 足さない", applyAimNudge({ node: "pickup", body: BODY, prevInvite: null, nowMs: Date.UTC(2026, 9, 20, 5, 0), outOfArea: true }).reason === "first_out_of_area");
t("初めての2通目で狙いが申込（内覧済み）→ 足さない", applyAimNudge({ node: "viewed", body: BODY, prevInvite: null, nowMs: Date.UTC(2026, 9, 20, 5, 0) }).reason === "first_not_viewing");
t("初めての2通目でも既に誘いがある → 足さない", applyAimNudge({ node: "pickup", body: PREV_V[0], prevInvite: null, nowMs: Date.UTC(2026, 9, 20, 5, 0) }).reason === "already_has_invite");
t("前の2通目に誘いが無い → 足さない", applyAimNudge({ node: "pickup", body: BODY, prevInvite: "none" }).reason === "prev_style:none");
t("前は内覧・今の狙いは申込 → 足さない（向きが違う）", applyAimNudge({ node: "viewed", body: BODY, prevInvite: "viewing" }).added === null);
t("本文に既に内覧の案内 → 足さない", applyAimNudge({ node: "pickup", body: "こちらご案内可能です！！\nお手隙の際にご査収ください😌！！", prevInvite: "viewing" }).reason === "already_has_invite");
t("本文に既に申込で抑える → 足さない", applyAimNudge({ node: "viewed", body: "お気に召されましたらお申込しお部屋抑えさせて頂きます！！\nお気軽にお申し付けください！！", prevInvite: "apply" }).reason === "already_has_invite");
t("締めの行が無い → 足さない", applyAimNudge({ node: "pickup", body: "・駅徒歩5分\n・オートロック", prevInvite: "viewing" }).reason === "no_closing_line");
t("内覧済み＋前に申込 → 申込の一言", applyAimNudge({ node: "viewed", body: "ご内覧ありがとうございました！！\nお気軽にお申し付けください！！".replace("ご内覧ありがとうございました", "本日はありがとうございました"), prevInvite: "apply" }).added === "apply");
t("見積の一言は無い（型は内覧と申込の2つだけ）", Object.keys(AIM_NUDGE_LINE).sort().join(",") === "apply,viewing");
// 手打ちの誘い（AIX の2通目の後・お客様の発言の前・30分以内）も前の誘いに数える（12/09 読み直し）
{
  const T = 1_000_000_000_000, M = 60e3;
  const aixNo = { sender: "staff", isAix: true, text: PREV_N[0], atMs: T };
  const hand = (text: string, min: number) => ({ sender: "staff", isAix: false, text, atMs: T + min * M });
  const cust = (min: number) => ({ sender: "customer", text: "こちら駐車場ありますか", atMs: T + min * M });
  t("手打ちの内覧の誘い（4分後）→ viewing", prevSecondInviteFromMessages([aixNo, hand("お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！", 4)]) === "viewing");
  t("手打ちの申込の誘い → apply", prevSecondInviteFromMessages([aixNo, hand("こちら1部屋のみ募集となりますのでお気に召されましたらお申込しお部屋抑えさせて頂きます！！", 2)]) === "apply");
  t("間にお客様の発言 → 数えない", prevSecondInviteFromMessages([aixNo, cust(1), hand("お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！", 3)]) === "none");
  t("間がお客様のお礼だけ（dfca2838 の形）→ 数える", prevSecondInviteFromMessages([aixNo, { sender: "customer", text: "ありがとうございます🙇", atMs: T + 1 * M }, hand("はい😊！！ お気に召されたお部屋ございましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😌！！", 2)]) === "viewing");
  t("間がお客様の質問 → 数えない", prevSecondInviteFromMessages([aixNo, { sender: "customer", text: "最短入居日どのくらいですか", atMs: T + 1 * M }, hand("お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！", 3)]) === "none");
  t("30分より後 → 数えない", prevSecondInviteFromMessages([aixNo, hand("お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！", 40)]) === "none");
  t("退去予定のお知らせは誘いでない", prevSecondInviteFromMessages([aixNo, hand("10月中退去予定のため、11月中以降ご内覧可能となります！！", 5)]) === "none");
  t("AIX の2通目の中の誘いはそのまま", prevSecondInviteFromMessages([{ ...aixNo, text: PREV_V[0] }]) === "viewing");
  t("前の2通目が無い → null", prevSecondInviteFromMessages([hand("お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！", 0)]) === null);
  t("今送る文は前に数えない", prevSecondInviteFromMessages([{ ...aixNo, text: PREV_V[0] }], { excludeText: PREV_V[0] }) === null);
  t("文1つの種類（行の門なし）", inviteKindOfText(PREV_V[0]) === "viewing" && inviteKindOfText("資料です") === null);
}
t("数えた範囲の外の型（見積書 等）は添えない名簿", ["estimate_sheet", "condition_hearing", "application_push", "meeting_place"].every((a) => AIM_NUDGE_SKIP_ACTIONS.has(a)) && !AIM_NUDGE_SKIP_ACTIONS.has("property_send"));
console.log(`aix-aim-nudge: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
