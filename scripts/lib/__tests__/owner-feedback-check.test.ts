// scripts/lib/__tests__/owner-feedback-check.test.ts — 指摘の型の点検の純関数（2026-11-21 作業員N）
//   実行: npx tsx scripts/lib/__tests__/owner-feedback-check.test.ts
import { multiMeaningKeys, gapOwnerOf, mergeCheckDetail, STAGE_OWNER } from "../../owner-feedback-check";
import { STAGE_TO_LIVE, LIVE_WORKERS } from "../live-owner";
import { weakLinksOf } from "../../check-linkage";
import { missOf } from "../../check-conductor";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

const mm = multiMeaningKeys([
  { id: "a", key: "property_pickups", readers: ["x"] }, { id: "b", key: "property_pickups", readers: ["y", "z"] },
  { id: "c", key: "meta.one", readers: ["p", "q", "r", "s"] }, { id: "d", key: "meta.two", readers: ["p"] },
]);
t("同じ欄を2行が使う", mm.some((m) => m.key === "property_pickups" && m.ids.length === 2));
t("読む側4つ以上", mm.some((m) => m.key === "meta.one"));
t("1行・読む側1つは出さない", !mm.some((m) => m.key === "meta.two"));

const wl = weakLinksOf(
  [{ id: "r1", status: "connected", why: "", fill: 0.9 }, { id: "r2", status: "parent_off", why: "off", fill: null }, { id: "r3", status: "unknown", why: "", fill: null }],
  [{ key: "f1", val: 10, writerOk: 2, inDraft: 1 }, { key: "f2", val: 10, writerOk: 9, inDraft: 1 }, { key: "f3", val: 0, writerOk: 0, inDraft: 0 }],
  () => "作業員L",
);
t("つながりの割合は測れた行だけ（親が off は分母から外す・#858）", wl.score === 100 && wl.measured === 1);
t("親が off の行は on 待ちの欄へ（#858）", wl.onWait.length === 1 && wl.onWait[0].id === "r2" && !wl.weak.some((w) => w.id === "r2"));
t("届いていない欄と使われていない欄", wl.weak.some((w) => w.id === "writer.f1" && w.kind === "not_delivered") && wl.weak.some((w) => w.id === "writer.f2" && w.kind === "delivered_unused"));
t("値の無い欄は出さない", !wl.weak.some((w) => w.id === "writer.f3"));
t("inDraftN の無い古い形は今まで通り届いた番で割る（1/9）", wl.weak.some((w) => w.id === "writer.f2" && w.why.includes("1/9")));
// 2026-12-31 統括役（台帳 #907 ②・型 T5＝分母の食い違い）: 下書きに入ったかの分母は下書きで数えた番 inDraftN（12/28〜12/30 の朝の1枚で near が3日続けて「入らない 0%」に出ていた）
const wl2 = weakLinksOf([], [
  { key: "near", val: 14, writerOk: 14, inDraft: 0, inDraftN: 0 },
  { key: "focus_sub", val: 10, writerOk: 10, inDraft: 4, inDraftN: 6 },
  { key: "asks", val: 10, writerOk: 9, inDraft: 1, inDraftN: 6 },
  { key: "late", val: 10, writerOk: 3, inDraft: 0, inDraftN: 0 },
], () => "作業員L");
t("下書きで数えない欄（inDraftN 0）は「使われていない」に出さない（#907 ②）", !wl2.weak.some((w) => w.id === "writer.near"));
t("数えた番の分母で見る（4/6＝66.7% は弱くない・前の届いた番の分母なら 4/10＝40% で出ていた）", !wl2.weak.some((w) => w.id === "writer.focus_sub"));
t("数えた番の分母でも弱い欄は出す・率と理由の分母も数えた番（1/6＝16.7%）", wl2.weak.some((w) => w.id === "writer.asks" && w.kind === "delivered_unused" && w.rate === 16.7 && w.why.includes("1/6")));
t("inDraftN 0 でも届いていない欄は今まで通り「届いていない」に出す", wl2.weak.some((w) => w.id === "writer.late" && w.kind === "not_delivered"));

t("ブレイン返信・竹内さん AIX＝AIX の番を返信", missOf("different", "auto_reply", null, { staff_aix: ["property_check_result"] })?.cause === "aix_turn_as_reply");
t("ブレイン AIX・竹内さん返信＝読み違い", missOf("different", "aix", "estimate_sheet", { staff_aix: [] })?.type === "aix_not_reply");
t("返信どうしで事実の食い違い＝材料", missOf("different", "auto_reply", null, { reason: "fact_conflict" })?.cause === "material");
t("一致は外れにしない", missOf("same", "aix", "x", {}) === null);

// 2026-12-25 作業員W2: 持ち主は読み替えの表 live-owner の1か所を通す（前は 11/21 の名前 K2・L・H・M・G をそのまま台帳に書いていた＝12/01 から 作業員G の行 2）。
//   段は live-owner の段の持ち場（今は統括役の決め待ち＝統括役）・型の名前は今いる作業員へ（もういない名前は統括役）
t("段から持ち主（live-owner の段の持ち場）", gapOwnerOf({ kind: "not_subdivided", title: "連携の地図の段 tool_rank: 値の来る所が決まっていない行 1" }) === STAGE_TO_LIVE.tool_rank && gapOwnerOf({ kind: "not_subdivided", title: "連携の地図の段 read: 値の来る所が決まっていない行 15" }) === STAGE_TO_LIVE.read);
t("check・staff も段の持ち場（11/21 の H・M はもういない）", gapOwnerOf({ kind: "not_subdivided", title: "連携の地図の段 check: 値の来る所が決まっていない行 1" }) === STAGE_TO_LIVE.check && gapOwnerOf({ kind: "not_subdivided", title: "連携の地図の段 staff: 値の来る所が決まっていない行 3" }) === STAGE_TO_LIVE.staff);
t("決まらない段は統括役", gapOwnerOf({ kind: "not_subdivided", title: "連携の地図の段 zzz: 値の来る所が決まっていない行 1" }) === "統括役");
t("型から持ち主（もういない G は統括役）", gapOwnerOf({ kind: "unread", title: "読めていない" }) === "統括役" && gapOwnerOf({ kind: "other", title: "x" }) === "統括役");
t("段の鍵は live-owner と同じ13（片方だけに足すと段の持ち場が読めない）", Object.keys(STAGE_OWNER).sort().join(",") === Object.keys(STAGE_TO_LIVE).sort().join(","));
t("台帳に書く持ち主はいつも今いる作業員か統括役（全部の段と型）", [...Object.keys(STAGE_OWNER).map((st) => ({ kind: "not_subdivided" as const, title: `連携の地図の段 ${st}: x` })), ...(["unread", "left_off", "no_measure", "exam", "link_broken", "other"] as const).map((kind) => ({ kind, title: "x" }))].every((g) => { const w = gapOwnerOf(g); return w === "統括役" || LIVE_WORKERS.includes(w); }));

// 2026-12-23 作業員W1: 型が複数ある行の点検の記録（前は最後の型で上書き・P515 は穴 7＋1 なのに 0）
const m1 = mergeCheckDetail(null, [{ kind: "not_subdivided", ran: "地図", gaps: Array.from({ length: 7 }, (_, i) => ({ title: "g" + i })) }, { kind: "no_measure", ran: "台本", gaps: [{ title: "m" }] }, { kind: "exam", ran: "係", gaps: [] }], "2026-12-23T05:00:00Z");
t("点検の記録: 型ごとに残し、穴の数は合計（7＋1＋0）", m1.gaps === 8 && Object.keys(m1.detail.by_kind).length === 3 && m1.detail.by_kind.not_subdivided.gaps.length === 7);
const m2 = mergeCheckDetail(m1.detail, [{ kind: "no_measure", ran: "台本", gaps: [] }], "2026-12-24T05:00:00Z");
t("点検の記録: 次の回はその型だけ差し替え、前の型は残す", m2.gaps === 7 && m2.detail.by_kind.no_measure.at === "2026-12-24T05:00:00Z" && m2.detail.by_kind.not_subdivided.at === "2026-12-23T05:00:00Z");
t("点検の記録: 前の形（{ran,gaps,note}）は捨てて by_kind から", mergeCheckDetail({ ran: "x", gaps: ["a", "b"], note: null }, [{ kind: "unread", ran: "読み", gaps: [{ title: "u" }] }], "t").gaps === 1);

const m3 = mergeCheckDetail({ example_turns: [23303, 24140], same_type: { key: "x", n: 5 }, by_kind: { unread: { ran: "r", gaps: ["u"], note: null, at: "t0" } } }, [{ kind: "no_measure", ran: "台本", gaps: [{ title: "m" }] }], "t1");
t("点検の記録: 例の番 example_turns・同じ型の数え same_type は書き直しても残す（統括役の決め 12/23）", JSON.stringify((m3.detail as Record<string, unknown>).example_turns) === "[23303,24140]" && ((m3.detail as Record<string, unknown>).same_type as { n: number }).n === 5 && m3.gaps === 2);

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
