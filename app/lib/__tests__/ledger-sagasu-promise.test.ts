// 2026-12-23 作業員W2（統括役の頼み C・竹内さんの決め fb9b0e79・台帳 #1488）: 台帳の LEDGER_SAGASU_PROMISE（既定 off）
//   スタッフの「（お部屋）探させて頂きます」も探す約束（pickup_declared）として台帳に開く。条件の文（〜いただけましたら探させて頂きます）は除く。
//   実物の本文（お名前は〇〇に伏せた）: 60日の全件監査 scripts/audit-ledger-sagasu-promise.ts で off/on が変わったのは 13通・全部本当の探す約束・off の行が消えた通 0
// 実行: npx tsx app/lib/__tests__/ledger-sagasu-promise.test.ts
import { classifyStaffTextFacts, findSagasuPromiseSentence, ledgerSagasuPromiseOn, sagasuPromiseMarkInto, sagasuPromiseOnlyText } from "../action-ledger";
import { promiseEventRows } from "../promise-calendar";

let n = 0, ng = 0;
const t = (name: string, ok: boolean) => { n++; if (!ok) { ng++; console.log(`✗ ${name}`); } };
const at = "2026-12-04T06:37:00Z";
const kinds = (text: string, on: boolean) => { process.env.LEDGER_SAGASU_PROMISE = on ? "on" : "off"; return classifyStaffTextFacts(text, at); };
const ks = (text: string, on: boolean) => kinds(text, on).map((e) => `${e.kind}/${e.status}`).sort().join(",");

// 既定 off
t("既定 off", ledgerSagasuPromiseOn({}) === false && ledgerSagasuPromiseOn({ LEDGER_SAGASU_PROMISE: "on" }) === true);

// ① 網（STAFF_PICKUP_DECL_RE）に当たらない探す約束（q633 の実送信・#19992）
const kohama = "粉浜駅周辺全域から家賃6.5万円以内・1LDK以上・駅徒歩15分以内・バストイレ別・エレベーター付きで〇〇さんにオススメできるお部屋探させていただきます😊！";
t("off: 今まで通り約束にならない", ks(kohama, false) === "");
t("on: 探す約束が開く", ks(kohama, true) === "pickup_declared/promised");
{
  const e = kinds(kohama, true)[0];
  t("on: 証拠は「探させていただきます」・約束の文は粉浜の文", e?.evidence === "探させていただきます" && String(e?.detail.sentence ?? "").includes("粉浜駅周辺全域"));
}
// #19208 の実送信（51bdf318）・短い文も
for (const s of ["ポリアフに似た間取りのお部屋探させていただきます！", "収納が狭いとのこと、広めのお部屋を探させて頂きます😊！", "1年ごとに更新可能なお部屋探させて頂きます！", "同性のご友人同士でルームシェア可能な犬1匹飼育できる吉田駅・荒本駅周辺全域から探させていただきます！"]) {
  t(`on: 探す約束 ${s.slice(0, 12)}`, ks(s, true) === "pickup_declared/promised" && ks(s, false) === "");
}

// ② 条件の文（お客様の行動が先）は約束にしない（統括役「条件つきの〜いただけましたら探させて頂きますは除く」）
for (const s of [
  "福岡県の都市ガスのエリアにつきましては、知見がございませんので〇〇さんご希望のエリア追加いただけましたらその地域での都市ガスのお部屋探させていただきます😊！",
  "こちらのお部屋探しフォームお送りいただけましたら私の方でも〇〇〇〇〇〇〇さんにオススメできるお部屋探させていただきます！",
  "ご希望でしたら隣の駅も含めて探させていただきます！",
]) {
  t(`条件の文は約束にしない（文）: ${s.slice(0, 14)}`, findSagasuPromiseSentence([s]) === null);
  t(`条件の文は約束にしない（台帳）: ${s.slice(0, 14)}`, !kinds(s, true).some((e) => e.kind === "pickup_declared"));
}

// ③ 過去形・続けている形は約束にしない
for (const s of [
  "大阪市全域から3.5万円以内の駐車場ありのお部屋探させていただきました！",
  "都度、十三エリアより35㎡以上のお部屋探させて頂いておりますが新着でオススメできるお部屋が募集に出てきていない状況となります！",
  "妙法寺、名谷駅周辺でお部屋探させていただきましたが8万円ほどの家賃帯で初期費用抑えられる1lDK以上のお部屋は募集に出ておりませんでした。",
]) t(`過去形は約束にしない: ${s.slice(0, 14)}`, !kinds(s, true).some((e) => e.kind === "pickup_declared") && ks(s, true) === ks(s, false));

// ④ 報告の文＋約束の文の通（「募集はございませんでした」は報告に数えない＝主な行為の枝で探す約束）
{
  const s = "マンション、アパート、ハイツ、戸建て全てから探させていただきましたが家賃3.5万円では平屋、戸建ての募集はございませんでした！\n引き続き〇〇さん達にオススメできるお部屋探させていただきます！";
  const on = kinds(s, true), off = kinds(s, false);
  t("報告＋約束: off の行は残る（足すだけ）", off.every((e) => on.some((x) => x.kind === e.kind && x.status === e.status)));
  const p = on.find((e) => e.kind === "pickup_declared");
  t("報告＋約束: on で探す約束が足される・文は「引き続き」の文", !!p && p.status === "promised" && String(p.detail.sentence ?? "").startsWith("引き続き") && !off.some((e) => e.kind === "pickup_declared"));
}
{
  // 確認の結果の報告が主な行為になる通（主な行為は confirmation_reported のまま・2つ目の行として探す約束を足す）
  const s = "確認させて頂きましたところ、こちらのお部屋お申込みが入ってしまったとのことです！\n引き続き〇〇さんにオススメできるお部屋探させていただきます！";
  const on = kinds(s, true), off = kinds(s, false);
  t("報告が主な行為: off は報告だけ", ks(s, false) === "confirmation_reported/done");
  t("報告が主な行為: on は報告が先頭のまま＋探す約束", on[0]?.kind === "confirmation_reported" && on.length === 2 && on[1]?.kind === "pickup_declared" && on[1]?.status === "promised" && off.length === 1);
}

// ⑤ 網と同じ所で止める: 物件を送った通・条件を聞いた通には足さない
{
  const sent = "🌟セレニテ阿波座ミラク 0403号室 お送りさせていただきました！\n引き続きオススメできるお部屋探させていただきます！";
  t("物件を送った通は今まで通り（送付だけ）", ks(sent, true) === ks(sent, false) && !kinds(sent, true).some((e) => e.kind === "pickup_declared"));
  const ask = "ご希望の条件お聞かせいただけますでしょうか？\nご条件に合ったお部屋探させていただきます！";
  t("条件を聞いた通は今まで通り", ks(ask, true) === ks(ask, false) && !kinds(ask, true).some((e) => e.kind === "pickup_declared"));
}

// ⑥ 網に当たる通は on でも今まで通り（同じ1行・証拠も同じ）
{
  const s = "ご条件に合ったお部屋ピックアップさせていただきます！\nお部屋探させていただきます！";
  const off = kinds(s, false), on = kinds(s, true);
  t("網に当たる通は on/off 同じ", ks(s, true) === ks(s, false) && on.filter((e) => e.kind === "pickup_declared").length === 1 && on[0]?.evidence === off[0]?.evidence);
  t("印の数え: 網に当たる通は数えない", sagasuPromiseOnlyText(s) === false);
}
t("印の数え: 網に当たらない約束の通だけ", sagasuPromiseOnlyText(kohama) === true && sagasuPromiseOnlyText("お部屋探させていただきました！") === false && sagasuPromiseOnlyText(null) === false);

// ⑦ カレンダー・やることの【必ず】に出る（決め fb9b0e79 の目当て）・新着の約束は【新着待ち】
{
  process.env.LEDGER_SAGASU_PROMISE = "on";
  const rows = promiseEventRows(kinds(kohama, true), { customerName: "〇〇", conversationId: "00000000-0000-0000-0000-000000000000", sentAt: at });
  t("on: カレンダーに物件ピックアップ送付の【必ず】が1行", rows.length === 1 && rows[0].event_type === "property_send" && rows[0].notes.includes("【必ず】"));
  const cont = "引き続き〇〇さんにオススメできるお部屋探させていただきます！";
  const r2 = promiseEventRows(kinds(cont, true), { customerName: "〇〇", conversationId: "00000000-0000-0000-0000-000000000000", sentAt: at });
  t("on: 「引き続き」の約束は【新着待ち】の行", r2.length === 1 && r2[0].title.includes("新着が出たら物件送付") && r2[0].notes.startsWith("【必ず】新着が出たら物件送付【新着待ち】"));
  t("off: カレンダーの行は作らない", promiseEventRows(kinds(kohama, false), { customerName: "〇〇", conversationId: "00000000-0000-0000-0000-000000000000", sentAt: at }).length === 0);
}
delete process.env.LEDGER_SAGASU_PROMISE;

// ⑧ 試験の印（brain-core は呼び出しの1行だけ・スイッチの読みと数えは部品の中＝KB ac338e01）
{
  const win = [
    { sender: "customer", text: "粉浜駅付近とかはないですか！？" },
    { sender: "staff", text: kohama },
    { sender: "staff", text: "ご条件に合ったお部屋ピックアップさせていただきます！" },
    { sender: "staff", text: "お部屋探させていただきました！" },
    { sender: "customer", text: "お部屋探させていただきます" },
  ];
  const off: Record<string, number> = { other: 1 };
  sagasuPromiseMarkInto(off, win, {});
  t("印: off は何も足さない", JSON.stringify(off) === JSON.stringify({ other: 1 }));
  const on: Record<string, number> = { other: 1 };
  sagasuPromiseMarkInto(on, win, { LEDGER_SAGASU_PROMISE: "on" });
  t("印: on は網に当たらない約束のスタッフの通だけ数える（お客様の通・網に当たる通・過去形は数えない）", on.sagasu_promise === 1 && on.other === 1);
  const none: Record<string, number> = {};
  sagasuPromiseMarkInto(none, win.slice(2), { LEDGER_SAGASU_PROMISE: "on" });
  t("印: 0 の時は欄を作らない", !("sagasu_promise" in none));
}

if (ng) { console.log(`ledger-sagasu-promise NG ${ng}/${n}`); process.exit(1); }
console.log(`ledger-sagasu-promise ok ${n}`);
