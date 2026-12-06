// お客様の材料待ちの確認の約束（2026-12-06 作業員C・台帳 #976・LEDGER_AWAIT_CUSTOMER_PROMISE・既定 off）
// 実行: npx tsx app/lib/__tests__/await-customer-promise.test.ts
import { findAwaitCustomerConfirm, customerMaterialArrived, materialArrivedAt, ledgerAwaitCustomerPromiseOn } from "../await-customer-promise";
import { classifyStaffTextForLedger, buildActionLedger, buildLedgerLinesForBrain } from "../action-ledger";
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
} finally { if (prev === undefined) delete process.env.LEDGER_AWAIT_CUSTOMER_PROMISE; else process.env.LEDGER_AWAIT_CUSTOMER_PROMISE = prev; }

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
