// 実行: npx tsx app/lib/__tests__/pickup-card-warn.test.ts
// 2026-12-16 作業員W4: AIX ツールの物件カードの「送付済み」「NG: 理由」の札と、1件を物件オススメで送る前の確かめ（KB ad4efacc）
import { pickupCardWarn, singleRecommendConfirm } from "../pickup-card-warn";
let pass = 0, fail = 0;
const t = (name: string, c: boolean) => { if (c) pass++; else { fail++; console.log(`  ✗ ${name}`); } };

t("送信済みの行は送付済み", pickupCardWarn({ id: 1, status: "sent", reason_codes: [] }, new Set()).sent);
t("別の回で同じ部屋を送った行も送付済み", pickupCardWarn({ id: 2, status: "pending", reason_codes: [] }, new Set([2])).sent);
t("ほかの行は送付済みでない", !pickupCardWarn({ id: 3, status: "pending", reason_codes: [] }, new Set([2])).sent);
t("AD の低さだけは NG に出さない", pickupCardWarn({ id: 4, status: "pending", reason_codes: ["AD_UNDER_1M", "AD_NONE"] }, new Set()).ng.length === 0);
const w = pickupCardWarn({ id: 6, status: "pending", reason_codes: ["RENT_OVER_130", "WALK_OVER", "BUILDING_AGE_OVER"] }, new Set());
t("NG は日本語で2つまで・残りは数", w.ng.length === 2 && w.ngMore === 1 && !w.ng.includes("RENT_OVER_130"));
const z = pickupCardWarn({ id: 5, status: "pending", reason_codes: null }, new Set());
t("理由が無ければ NG なし", !z.sent && z.ng.length === 0 && z.ngMore === 0);
const s = singleRecommendConfirm("テスト荘 101", { sent: true, ng: ["駅から遠い"], ngMore: 1 });
t("確かめの文に名前・送付済み・NG", s.includes("テスト荘 101") && s.includes("送付済み") && s.includes("駅から遠い ほか1件"));
t("何も無い時は警告なし", !singleRecommendConfirm("A", { sent: false, ng: [], ngMore: 0 }).includes("⚠"));
console.log(`pickup-card-warn: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
