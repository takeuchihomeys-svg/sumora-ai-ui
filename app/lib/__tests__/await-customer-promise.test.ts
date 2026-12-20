// お客様の材料待ちの確認の約束（2026-12-06 作業員C・台帳 #976・LEDGER_AWAIT_CUSTOMER_PROMISE・既定 off）
// 実行: npx tsx app/lib/__tests__/await-customer-promise.test.ts
import { findAwaitCustomerConfirm, customerMaterialArrived, materialArrivedAt, ledgerAwaitCustomerPromiseOn } from "../await-customer-promise";
import { classifyStaffTextForLedger, buildActionLedger, buildLedgerLinesForBrain } from "../action-ledger";
import { promiseEventRows, planPromiseCompletion, planAwaitCustomerRelease } from "../promise-calendar";
import { isWaitPromiseNotes } from "../promise-timing";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra: unknown = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra); } };
const sp = (s: string) => s.split(/\n|(?<=[。！!？?])/).map((x) => x.trim()).filter(Boolean);

// 実物（試験 q550＝見張り 12785）
const q550 = "ご査収いただきありがとうございます！！\n物件名ご教授いただけましたら室内イメージ等お調べさせて頂きます！！\n\nお手すきの際に物件名お送りの程よろしくお願いいたします！！";
t("既定 off", !ledgerAwaitCustomerPromiseOn({}) && ledgerAwaitCustomerPromiseOn({ LEDGER_AWAIT_CUSTOMER_PROMISE: "on" }));
t("q550 の文を材料待ちの約束と読む（材料=物件名）", findAwaitCustomerConfirm(sp(q550))?.what === "物件名");
t("URL お送り頂き次第確認", !!findAwaitCustomerConfirm(sp("お部屋のURLお送り頂き次第、募集状況確認させて頂きます！！")));
// 材料でない条件は約束にしない（今まで通り）
for (const s of [
  "ご不明点ございましたらお気軽にお問い合わせください！！",
  "お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！",
  "気になるお部屋ございましたら募集状況確認させて頂きます！！",
  "物件名ご教授いただけましたら幸いです！！",
  "お写真ありがとうございます！！募集状況確認させて頂きます！！",
]) t(`材料待ちにしない: ${s.slice(0, 24)}`, findAwaitCustomerConfirm(sp(s)) === null);

t("材料が届いた: URL・号室・建物の名前", customerMaterialArrived("https://suumo.jp/chintai/bc_1/") && customerMaterialArrived("ドエル市岡 401号室です") && customerMaterialArrived("[画像]"));
t("材料ではない: お礼・了承", !customerMaterialArrived("はい！お願いいたします") && !customerMaterialArrived("ありがとうございます"));
const msgs = [
  { sender: "staff", text: q550, createdAt: "2026-11-09T03:56:00Z" },
  { sender: "customer", text: "はい！お願いいたします", createdAt: "2026-11-09T07:52:48Z" },
];
t("材料の時刻: 了承だけなら null（期日はまだ始まらない）", materialArrivedAt("2026-11-09T03:56:00Z", msgs) === null);
t("材料の時刻: 後で URL を送ったらその時刻", materialArrivedAt("2026-11-09T03:56:00Z", [...msgs, { sender: "customer", text: "https://suumo.jp/chintai/bc_2/", createdAt: "2026-11-09T09:00:00Z" }]) === "2026-11-09T09:00:00Z");

const prev = process.env.LEDGER_AWAIT_CUSTOMER_PROMISE;
try {
  delete process.env.LEDGER_AWAIT_CUSTOMER_PROMISE;
  t("台帳: off は今まで通り約束にしない", classifyStaffTextForLedger(q550, "2026-11-09T03:56:00Z") === null);
  process.env.LEDGER_AWAIT_CUSTOMER_PROMISE = "on";
  const e = classifyStaffTextForLedger(q550, "2026-11-09T03:56:00Z");
  t("台帳: on は確認の約束（材料待ち）", e?.kind === "confirmation_promised" && e.status === "promised" && e.detail.awaitingCustomer === "物件名", e);
  const L = buildActionLedger({ messages: msgs, now: Date.parse("2026-11-09T07:53:00Z") });
  const row = L.entries.find((x) => x.detail?.awaitingCustomer);
  t("台帳を組む: 材料待ちの行・まだ届いていない", !!row && row.detail.materialAt === null && row.status === "promised", L.entries);
  const lines = buildLedgerLinesForBrain(L);
  t("ブレインの行: まだ履行していない・材料待ちと書く", lines.includes("まだ履行していない") && lines.includes("お客様の材料（物件名）待ちの約束・まだ届いていない"), lines);
  // 材料と無関係のいつもの確認の約束は今まで通り（材料待ちを付けない）
  const plain = classifyStaffTextForLedger("Nicher'a 加美の募集状況確認させていただきます！！", "2026-11-09T03:56:00Z");
  t("いつもの確認の約束は材料待ちにしない", plain?.kind === "confirmation_promised" && !plain.detail.awaitingCustomer, plain);
  // 2026-12-10 統括役の決め（#976 の続き）: 材料が届くまでカレンダーの行は【お客様待ち】（赤帯・やることリストの「遅れ」にしない）
  const o = { customerName: "A", conversationId: "c", sentAt: "2026-11-09T03:56:00Z" };
  const wait = promiseEventRows([{ ...e!, detail: { ...e!.detail, materialAt: null } }], o);
  t("カレンダー: 材料前は【お客様待ち】・今日中なし・待ちの行", wait.length === 1 && wait[0].notes.split("\n")[0].endsWith("【お客様待ち】") && !wait[0].title.includes("今日中") && isWaitPromiseNotes(wait[0].notes) && wait[0].start_at === o.sentAt, wait);
  const got = promiseEventRows([{ ...e!, detail: { ...e!.detail, materialAt: "2026-11-09T09:00:00Z" } }], o);
  t("カレンダー: 材料が届いた後は待ちでない・届いた時刻から", got.length === 1 && !isWaitPromiseNotes(got[0].notes) && got[0].start_at === "2026-11-09T09:00:00Z", got);
  const plainRows = promiseEventRows([plain!], o);
  t("カレンダー: いつもの確認の約束は今まで通り（待ちにしない）", plainRows.length === 1 && !isWaitPromiseNotes(plainRows[0].notes), plainRows);
  const done = planPromiseCompletion([{ kind: "confirmation_reported", object: null }], [{ id: 1, event_type: wait[0].event_type, notes: wait[0].notes, is_done: false }]);
  t("待ちの行も確認した AIX で完了にできる", done.includes(1), done);
  // 材料が届いたら待ちを外して届いた時刻へ（cron の calendar-auto-complete）
  const wrow = { id: 7, notes: wait[0].notes, start_at: wait[0].start_at, created_at: o.sentAt, is_done: false };
  t("待ちの解き: 了承だけでは解かない", planAwaitCustomerRelease([wrow], [{ text: "はい！お願いいたします", created_at: "2026-11-09T07:52:48Z" }], customerMaterialArrived).length === 0);
  const rel = planAwaitCustomerRelease([wrow], [{ text: "はい！お願いいたします", created_at: "2026-11-09T07:52:48Z" }, { text: "https://suumo.jp/chintai/bc_2/", created_at: "2026-11-09T09:00:00Z" }], customerMaterialArrived);
  t("待ちの解き: URL が届いたら印を外し届いた時刻へ", rel.length === 1 && rel[0].id === 7 && !isWaitPromiseNotes(rel[0].notes) && rel[0].notes.split("\n").length === wrow.notes.split("\n").length && rel[0].start_at === "2026-11-09T09:00:00.000Z", rel);
  t("待ちの解き: 約束の前の材料は数えない", planAwaitCustomerRelease([wrow], [{ text: "https://suumo.jp/x", created_at: "2026-11-09T03:00:00Z" }], customerMaterialArrived).length === 0);
  t("待ちの解き: 待ちでない行は触らない", planAwaitCustomerRelease([{ ...wrow, notes: got[0].notes }], [{ text: "https://suumo.jp/x", created_at: "2026-11-09T09:00:00Z" }], customerMaterialArrived).length === 0);
} finally { if (prev === undefined) delete process.env.LEDGER_AWAIT_CUSTOMER_PROMISE; else process.env.LEDGER_AWAIT_CUSTOMER_PROMISE = prev; }

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
