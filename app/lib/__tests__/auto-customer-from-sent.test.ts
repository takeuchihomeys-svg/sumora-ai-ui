// app/lib/__tests__/auto-customer-from-sent.test.ts — 書式の無い会話で物件を送った時のお客様の行（AUTO_CUSTOMER_FROM_SENT・作業員D・2026-12-09）
import { autoCustomerFromSentOn, minimalCustomerFields, pickSameLineCustomer, autoRowFormatFill, ensureCustomerForSent } from "../auto-customer-from-sent";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

(async () => {
  t("既定 off", !autoCustomerFromSentOn({}));
  t("on で入る", autoCustomerFromSentOn({ AUTO_CUSTOMER_FROM_SENT: "on" }));

  // off の時は DB に触らない（db を渡しても呼ばれない）
  const prev = process.env.AUTO_CUSTOMER_FROM_SENT;
  delete process.env.AUTO_CUSTOMER_FROM_SENT;
  let touched = false;
  const r = await ensureCustomerForSent({ from: () => { touched = true; throw new Error("x"); } } as never, "c1");
  t("off は何もしない", r.action === "none" && r.reason === "off" && !touched, r);
  if (prev !== undefined) process.env.AUTO_CUSTOMER_FROM_SENT = prev;

  // 発言の読み（読めた欄だけ・推測で埋めない）
  const f = minimalCustomerFields(["こんにちは", "1LDKで家賃8万円以内で探しています", "4月に入居したいです"]);
  t("間取り・家賃・入居が読める", f.floor_plan === "1LDK" && f.rent_max === 80000 && !!f.move_in_time, f);
  t("読めない時は空", Object.keys(minimalCustomerFields(["よろしくお願いします", "[画像]"])).length === 0);
  t("特定のお部屋の話は条件にしない", !minimalCustomerFields(["〇〇というマンションの空きは4月に入居することは可能ですか"]).move_in_time);

  // 同じ LINE の人の行
  t("無ければ作る（null）", pickSameLineCustomer([], "sumora") === null);
  t("同じアカウントの行に結ぶ", JSON.stringify(pickSameLineCustomer([{ id: "p1", account: "sumora", created_at: "2026-11-01", linkedAccounts: ["sumora"] }], "sumora")) === '{"id":"p1"}');
  t("account が空でも結ばれた会話が同じアカウントなら結ぶ", JSON.stringify(pickSameLineCustomer([{ id: "p1", account: null, created_at: "2026-11-01", linkedAccounts: [] }], "sumora")) === '{"id":"p1"}');
  // 実物 3ec3e8a4 の形: ieyasu の会話・同じ LINE の行は account 空で sumora の会話に結ばれている → (C) なので結ばない・作らない
  t("アカウントまたぎは結ばない・作らない", pickSameLineCustomer([{ id: "a0f42b05", account: null, created_at: "2026-11-01", linkedAccounts: ["sumora"] }], "ieyasu") === "cross_account");
  t("別のアカウントの行は結ばない", pickSameLineCustomer([{ id: "p2", account: "ieyasu", created_at: "2026-11-01", linkedAccounts: [] }], "sumora") === "cross_account");
  t("2つあれば古い方", JSON.stringify(pickSameLineCustomer([
    { id: "new", account: "sumora", created_at: "2026-11-10", linkedAccounts: [] },
    { id: "old", account: "sumora", created_at: "2026-11-01", linkedAccounts: [] },
  ], "sumora")) === '{"id":"old"}');

  // 書式が届いた時: 空欄だけ埋める
  const fill = autoRowFormatFill({ floor_plan: "1LDK", rent_max: null, desired_area: "" }, { floor_plan: "2LDK", rent_max: 90000, desired_area: "本町", walk_minutes: null });
  t("空欄だけ埋める・上書きしない", JSON.stringify(fill) === '{"desired_area":"本町","rent_max":90000}', fill);
  t("書式が読めなければ何もしない", Object.keys(autoRowFormatFill({}, null)).length === 0);

  console.log(`auto-customer-from-sent: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
