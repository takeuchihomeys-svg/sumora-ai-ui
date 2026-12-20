// app/lib/__tests__/cond-change-update-days.test.ts
// COND_CHANGE_UPDATE_14（KB 300dd028・既定 off）: 条件が変わった後の最初の検索（次に物件を送る・確認するまで）は更新日 14。
// 実行: npx tsx app/lib/__tests__/cond-change-update-days.test.ts
//
// 2026-12-20 竹内さん「条件変わったお客さんも更新日一日以内で検索してしまうようになっており　条件変わったら14日以内の物件で新条件で検索できるようにする」
//   実物 a985726c: 12/20 10:46 送付 → 17:08 家賃の上限 60000→70000（property_condition_history rent_max）→ 17:59 の一括（bulk_manual・realpro）が「1日以内」
import {
  effectiveRpUpdateDays, effectiveItandiUpdateDays, effectiveRpUpdateDaysWithCondChange, effectiveItandiUpdateDaysWithCondChange,
  condChangeBaseDays, conditionChangedSinceTouch, isSearchConditionField, COND_CHANGE_UPDATE_DAYS,
} from "../rp-update-days";
import { planPayload } from "../search-update-days";
import { planUpdateDaysFor, itandiBaseAfterCondChange, lastSearchConditionChanges } from "../search-update-days-server";
import { STAGED_SWITCHES } from "../switch-stage";
import type { SupabaseClient } from "@supabase/supabase-js";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, extra?: unknown) {
  if (ok) { passed++; console.log(`  OK  ${name}`); } else { failed++; console.log(`  NG  ${name}${extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 600)}` : ""}`); }
}

// 実物 a985726c の形（時刻は本番 DB の値・名前なし）
const ID = "a985726c-0000-0000-0000-000000000000";
const SENT = "2026-12-20T01:46:46.849Z";      // 10:46 JST 送付（17:59 の一括の写しの last_property_sent_at）
const CHANGED = "2026-12-20T08:08:19.446Z";   // 17:08 JST rent_max 変更
const MORNING_SEARCH = "2026-12-20T01:34:03.510Z"; // 10:34 JST の一括（realpro・終わった回）
const NOW = Date.parse("2026-12-20T08:59:59Z"); // 17:59 JST（午後）
const row = { rp_update_days: null, itandi_update_days: null, last_property_sent_at: SENT, property_viewed_at: null };

// ── 偽の DB（select→in/gte/eq/lt/order/limit を受けて最後に {data,error}） ──
type Tables = Record<string, Array<Record<string, unknown>>>;
function fakeSb(tables: Tables, fail: Record<string, boolean> = {}): SupabaseClient {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q: Record<string, unknown> = {
        select() { return q; },
        in(col: string, vals: string[]) { rows = rows.filter((r) => vals.includes(String(r[col]))); return q; },
        eq(col: string, v: unknown) { rows = rows.filter((r) => r[col] === v); return q; },
        gte(col: string, v: string) { rows = rows.filter((r) => String(r[col]) >= v); return q; },
        lt(col: string, v: string) { rows = rows.filter((r) => String(r[col]) < v); return q; },
        order() { return q; },
        limit() { return q; },
        then(res: (x: unknown) => unknown) { return Promise.resolve(fail[table] ? { data: null, error: { message: "boom" } } : { data: rows, error: null }).then(res); },
      };
      return q;
    },
  } as unknown as SupabaseClient;
}
const audits = [{ property_customer_id: ID, site: "realpro", created_at: MORNING_SEARCH, error: null, error_kind: null, result: {}, trigger: "bulk_manual", command_id: null, status: "finished" }];
const history = [
  { property_customer_id: ID, changed_field: "rent_max", created_at: CHANGED },
  { property_customer_id: ID, changed_field: "status", created_at: "2026-12-20T08:30:00Z" },
];

(async () => {
  console.log("\n■ 純関数（rp-update-days）");
  t("今までの effectiveRpUpdateDays は変えない（17:59 は 1）", effectiveRpUpdateDays(row, NOW) === 1, effectiveRpUpdateDays(row, NOW));
  t("今までの effectiveItandiUpdateDays も変えない（1）", effectiveItandiUpdateDays(row, NOW) === 1);
  t("a985726c: 17:08 の変更 > 10:46 の送付 → 変わった", conditionChangedSinceTouch(row, CHANGED));
  t("a985726c: 新しい関数は 14", effectiveRpUpdateDaysWithCondChange({ ...row, condition_changed_at: CHANGED }, NOW) === COND_CHANGE_UPDATE_DAYS);
  t("a985726c: ITANDI も 14", effectiveItandiUpdateDaysWithCondChange({ ...row, condition_changed_at: CHANGED }, NOW) === 14);
  t("condition_changed_at が無い行は今まで通り 1", effectiveRpUpdateDaysWithCondChange(row, NOW) === 1);
  const after = { ...row, last_property_sent_at: "2026-12-20T09:12:28.858Z", condition_changed_at: CHANGED };
  t("次に送った（18:12）後は今までの決まりに戻る（1）", effectiveRpUpdateDaysWithCondChange(after, Date.parse("2026-12-20T09:30:00Z")) === 1);
  t("確認（property_viewed_at）が変更より後でも戻る", effectiveRpUpdateDaysWithCondChange({ ...row, property_viewed_at: "2026-12-20T08:40:00Z", condition_changed_at: CHANGED }, NOW) === 1);
  t("手で決めた値（3）が先", effectiveRpUpdateDaysWithCondChange({ ...row, rp_update_days: 3, condition_changed_at: CHANGED }, NOW) === 3);
  t("ITANDI の手の値（7）が先・リアプロの手の値は ITANDI に使わない", effectiveItandiUpdateDaysWithCondChange({ ...row, rp_update_days: 3, itandi_update_days: 7, condition_changed_at: CHANGED }, NOW) === 7
    && effectiveItandiUpdateDaysWithCondChange({ ...row, rp_update_days: 3, condition_changed_at: CHANGED }, NOW) === 14);
  const reset = { rp_update_days: null, itandi_update_days: null, last_property_sent_at: null, property_viewed_at: null, condition_changed_at: CHANGED };
  t("RESET_ON_CONDITION_CHANGE で送付日を消した人（今まで 指定なし）も 14", effectiveRpUpdateDays(reset, NOW) === null && effectiveRpUpdateDaysWithCondChange(reset, NOW) === 14);
  t("同じ時刻の変更は「後」にしない（送った時に一緒に書いた行）", !conditionChangedSinceTouch(row, SENT));
  t("読めない時刻は変わっていない扱い", !conditionChangedSinceTouch(row, "x") && !conditionChangedSinceTouch(row, null));
  t("午後の便の 1: 条件が変わっていなければ 1 のまま（手の値があっても元の値）", condChangeBaseDays({ baseDays: 1, manualDays: 3, customer: row, conditionChangedAt: null }).days === 1);
  t("午後の便の 1: 条件が変わった → 14（applied）", JSON.stringify(condChangeBaseDays({ baseDays: 1, manualDays: null, customer: row, conditionChangedAt: CHANGED })) === JSON.stringify({ days: 14, applied: true }));
  t("午後の便の 1: 条件が変わった＋手の値 3 → 3（applied でない）", JSON.stringify(condChangeBaseDays({ baseDays: 1, manualDays: 3, customer: row, conditionChangedAt: CHANGED })) === JSON.stringify({ days: 3, applied: false }));
  t("数える欄: rent_max・desired_area・other_requests・preferences", ["rent_max", "desired_area", "other_requests", "preferences", "pet", "floor_plan"].every(isSearchConditionField));
  t("数えない欄: status・move_in_time・initial_cost_limit", !["status", "move_in_time", "initial_cost_limit"].some(isSearchConditionField));
  t("ITANDI の元の値: 変わった→手の値→無ければ 14／変わっていない→元のまま",
    itandiBaseAfterCondChange(true, 1, null) === 14 && itandiBaseAfterCondChange(true, 1, 7) === 7 && itandiBaseAfterCondChange(false, 1, 7) === 1 && itandiBaseAfterCondChange(undefined, null, null) === null);

  console.log("\n■ 計画（planUpdateDaysFor・a985726c の午後の形）");
  const sb = fakeSb({ search_audits: audits, property_condition_history: history });
  const entry = { id: ID, baseDays: 1, cond: { customer: row, manualDays: null } };
  const off = await planUpdateDaysFor(sb, [entry], ["realnetpro", "itandi"], NOW);
  t("スイッチ off: 今まで通り 1（10:34 の検索から約7時間）", off[0].plan.days === 1 && !off[0].plan.cond_change_14 && !off[0].condChanged, off[0]);
  const on = await planUpdateDaysFor(sb, [entry], ["realnetpro", "itandi"], NOW, { condChange14: true });
  t("スイッチ on: 14・印 cond_change_14・condChanged", on[0].plan.days === 14 && on[0].plan.base_days === 14 && on[0].plan.cond_change_14 === true && on[0].condChanged === true, on[0]);
  t("理由に「条件が変わった後」", /条件が変わった後/.test(on[0].plan.reason), on[0].plan.reason);
  t("止める線は作らない", on[0].plan.last_by_site == null, on[0].plan.last_by_site);
  const p = planPayload([{ id: ID, plan: on[0].plan }]);
  t("payload の by_customer に cond_change_14", p.by_customer[ID].cond_change_14 === true && p.by_customer[ID].days === 14);
  t("off の payload には付けない", planPayload([{ id: ID, plan: off[0].plan }]).by_customer[ID].cond_change_14 === undefined);

  // 変更の後に検索（17:30・新しい条件で 1日以内）→ まだ送っていない 17:59 の回: 止める線（17:30）で止めると漏れる
  const audits2 = [...audits, { ...audits[0], created_at: "2026-12-20T08:30:00Z" }];
  const sb2 = fakeSb({ search_audits: audits2, property_condition_history: [history[0]] });
  const off2 = await planUpdateDaysFor(sb2, [entry], ["realnetpro"], NOW);
  const on2 = await planUpdateDaysFor(sb2, [entry], ["realnetpro"], NOW, { condChange14: true });
  t("変更の後に1度検索していても（off は 17:30 で止める線）、on は送るまで 14・線なし",
    off2[0].plan.last_by_site?.realpro === "2026-12-20T08:30:00Z" && on2[0].plan.days === 14 && on2[0].plan.last_by_site == null, { off: off2[0].plan, on: on2[0].plan });
  const onManual = await planUpdateDaysFor(sb, [{ ...entry, cond: { customer: row, manualDays: 3 } }], ["realnetpro"], NOW, { condChange14: true });
  t("手の値 3: 3（14 にしない）・condChanged は true（ITANDI の元の値に使う）", onManual[0].plan.days === 3 && !onManual[0].plan.cond_change_14 && onManual[0].condChanged === true, onManual[0]);
  const onSent = await planUpdateDaysFor(sb, [{ ...entry, cond: { customer: { last_property_sent_at: "2026-12-20T09:12:28Z", property_viewed_at: null }, manualDays: null } }], ["realnetpro"], Date.parse("2026-12-20T09:30:00Z"), { condChange14: true });
  t("送った後は今までの決まり（1）", onSent[0].plan.days === 1 && !onSent[0].condChanged, onSent[0]);
  const onNoCond = await planUpdateDaysFor(sb, [{ id: ID, baseDays: 1 }], ["realnetpro"], NOW, { condChange14: true });
  t("cond を渡さない呼び手は今まで通り", onNoCond[0].plan.days === 1 && !onNoCond[0].plan.cond_change_14);
  const statusOnly = fakeSb({ search_audits: audits, property_condition_history: [history[1]] });
  const onStatus = await planUpdateDaysFor(statusOnly, [entry], ["realnetpro"], NOW, { condChange14: true });
  t("status だけの変更は数えない（1）", onStatus[0].plan.days === 1 && !onStatus[0].condChanged, onStatus[0]);
  const broken = fakeSb({ search_audits: audits, property_condition_history: history }, { property_condition_history: true });
  const onBroken = await planUpdateDaysFor(broken, [entry], ["realnetpro"], NOW, { condChange14: true });
  t("履歴が読めない時は今までの決まり（1）", onBroken[0].plan.days === 1 && !onBroken[0].condChanged, onBroken[0]);
  const longGap = fakeSb({ search_audits: [{ ...audits[0], created_at: "2026-12-01T00:00:00Z" }], property_condition_history: history });
  const onLong = await planUpdateDaysFor(longGap, [entry], ["realnetpro"], NOW, { condChange14: true });
  t("前回の検索が19日前なら 14 からさらに広げて指定なし（狭めない）", onLong[0].plan.days === null && onLong[0].plan.cond_change_14 === true, onLong[0].plan);

  console.log("\n■ 一覧の condition_changed_at の材料（lastSearchConditionChanges）");
  const all = await lastSearchConditionChanges(sb, null, NOW);
  t("全員分（null）: rent_max の時刻（status の 08:30 は数えない）", all.get(ID) === CHANGED, [...all]);
  const one = await lastSearchConditionChanges(sb, [ID], NOW);
  t("1人分: 同じ", one.get(ID) === CHANGED);
  const old = await lastSearchConditionChanges(sb, [ID], Date.parse("2027-02-01T00:00:00Z"));
  t("30日より前の変更は無し", !old.has(ID));

  console.log("\n■ スイッチ");
  const sw = STAGED_SWITCHES.find((s) => s.name === "COND_CHANGE_UPDATE_14");
  t("STAGED_SWITCHES に COND_CHANGE_UPDATE_14・既定 off", !!sw && sw.defaultStage.kind === "off", sw);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
