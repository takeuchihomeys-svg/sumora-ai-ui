// scripts/lib/__tests__/route-progress-hand-invite.test.ts — AIX の後の手打ちの誘いを一手に入れる（2026-12-09 作業員L2・KB 2a829fc2・数え方 v3）
//   実行: npx tsx scripts/lib/__tests__/route-progress-hand-invite.test.ts（文は作った物＝竹内さんの型の言い換え）
import { routeAgreement, actDirection } from "../route-progress";
import { handInviteOf, guideTurnsOf, closeKindOf, type GMsg, type GAix } from "../guide-measure";
import { replyCloseKindOf } from "../../../app/lib/reply-direction";
import { CLOSE_TEXT_RE } from "../../../app/lib/closing-chance";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const loc = (aix: string[]) => ({ next: { label: "x", aix }, branch: null }) as never;
const V = "お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！";
const A = "こちら1部屋のみ募集となりますのでお気に召されましたらお申込しお部屋抑えさせて頂きます！！";
t("手打ちの内覧の誘い", handInviteOf(["資料です", V]) === "invite_viewing");
// 12/10 v5: A は添えの締め（お気に召されましたら…）＝申込の誘いにしない。答えの本体で勧める B は誘い
const B = "よろしければお申込しお部屋を抑えさせて頂きます！！";
t("手打ちの申込の誘い（v5: 添えの締めは数えない）", handInviteOf([A]) === undefined && handInviteOf([B]) === "invite_apply");
t("退去予定のお知らせは誘いでない", handInviteOf(["10月中退去予定のため、11月中以降ご内覧可能となります！！"]) === undefined);
t("候補が内覧の AIX・物件の AIX＋手打ちの内覧の誘い → 合う側", routeAgreement(loc(["viewing_invite"]), "aix:property_send", "invite_viewing") === "reply_invite");
t("手打ちの誘いが無ければ今と同じ（違う AIX）", routeAgreement(loc(["viewing_invite"]), "aix:property_send") === "other_aix");
t("候補が申込なのに内覧の誘い → 違う AIX のまま", routeAgreement(loc(["application_push"]), "aix:property_send", "invite_viewing") === "other_aix");
t("候補と同じ AIX はそのまま aix_match", routeAgreement(loc(["property_send"]), "aix:property_send", "invite_viewing") === "aix_match");
t("向き: ピックアップの駅で物件の AIX＋内覧の誘い → 前へ", actDirection("pickup", "aix:property_send", "invite_viewing") === "forward");
t("向き: 手打ちの誘いが無ければ今と同じ", actDirection("pickup", "aix:property_send") === actDirection("pickup", "aix:property_send", null));
{
  const T0 = "2026-10-20T02:00:00.000Z", at = (min: number) => new Date(Date.parse(T0) + min * 60e3).toISOString();
  const ms = [
    { sender: "customer", text: "よろしくお願いします", created_at: at(-10), staff_writer: null, is_aix_generated: false },
    { sender: "staff", text: "[画像]", created_at: at(0), staff_writer: "takeuchi", is_aix_generated: false },
    { sender: "staff", text: "ご条件に合ったお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😌！！", created_at: at(0), staff_writer: "takeuchi", is_aix_generated: true },
    { sender: "staff", text: V, created_at: at(4), staff_writer: "takeuchi", is_aix_generated: false },
    { sender: "customer", text: "ありがとうございます", created_at: at(60), staff_writer: null, is_aix_generated: false },
  ] as unknown as GMsg[];
  const aix = [{ aix_type: "property_send", sent_at: at(0), created_at: at(0) }] as unknown as GAix[];
  const on = guideTurnsOf("c", ms, aix, [], 48, { handInviteWithAix: true });
  const off = guideTurnsOf("c", ms, aix, [], 48, {});
  // 12/10 v6（統括役の決め）: AIX の後10分以内・同じ書き手の添えの条件付き（V）は狙いの一言が受け持つ＝一手に入れない。v5 は GUIDE_HAND_VIEW_ADDON_OLD=on
  t("guideTurnsOf: v6 で AIX の後10分以内の添えの条件付きの誘いは入れない", on.length === 1 && on[0].act === "aix:property_send" && on[0].handInvite === undefined);
  process.env.GUIDE_HAND_VIEW_ADDON_OLD = "on";
  const old5 = guideTurnsOf("c", ms, aix, [], 48, { handInviteWithAix: true });
  delete process.env.GUIDE_HAND_VIEW_ADDON_OLD;
  t("guideTurnsOf: v5（OLD=on）では入る", old5[0]?.handInvite === "invite_viewing");
  t("guideTurnsOf: 既定は今と同じ（handInvite なし）", off.length === 1 && off[0].handInvite === undefined);
  // 条件の無い誘い・10分より後・別の書き手は数える
  const W = "ご都合よろしいお日にちにお部屋ご案内させて頂きます！！";
  const withMsg = (text: string, min: number, writer: string) => ms.map((x, j) => (j === 3 ? { ...x, text, created_at: at(min), staff_writer: writer } : x)) as unknown as GMsg[];
  t("guideTurnsOf: 条件の無い誘いは AIX の後10分以内でも入る", guideTurnsOf("c", withMsg(W, 4, "takeuchi"), aix, [], 48, { handInviteWithAix: true })[0]?.handInvite === "invite_viewing");
  t("guideTurnsOf: 添えの条件付きでも AIX の後15分なら入る", guideTurnsOf("c", withMsg(V, 15, "takeuchi"), aix, [], 48, { handInviteWithAix: true })[0]?.handInvite === "invite_viewing");
  t("guideTurnsOf: 添えの条件付きでも別の書き手なら入る", guideTurnsOf("c", withMsg(V, 4, "employee"), aix, [], 48, { handInviteWithAix: true })[0]?.handInvite === "invite_viewing");
  t("handInviteOf: 問いの文は添えでも誘い", handInviteOf([{ text: "お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂けますでしょうか？", afterAix10: true }]) === "invite_viewing");
}
// 12/09 closeKindOf の穴: 竹内さんの申込の型「お申込しお部屋抑え」
t("closeKindOf: お申込しお部屋抑え → 申込の誘い（v5: 添えの締めの A は除く・v4 は拾う）", closeKindOf(B) === "invite_apply" && closeKindOf(A) !== "invite_apply" && closeKindOf("お申込みでお部屋抑えさせて頂きます") === "invite_apply" && (() => { process.env.GUIDE_CLOSE_ADDON_OLD = "on"; const k = closeKindOf(A); delete process.env.GUIDE_CLOSE_ADDON_OLD; return k === "invite_apply"; })());
t("closeKindOf: お申込し早くて1週間でご入居（答え）は誘いでない", closeKindOf("お申込し早くて1週間〜2週間でご入居可能となります！！") !== "invite_apply");
t("replyCloseKindOf も同じ網", replyCloseKindOf(B) === "invite_apply" && replyCloseKindOf(A) !== "invite_apply");
t("route:closing の手打ちの印も拾う", CLOSE_TEXT_RE.test(A) && !CLOSE_TEXT_RE.test("お申込し早くて1週間〜2週間でご入居可能となります！！"));
console.log(`route-progress-hand-invite: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
