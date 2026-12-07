// 2026-11-29 作業員L（連携の穴・朝の1枚の「答えに使う事実の出所 0/4」「近い番の意見 0/1」）: 届き方の表の配線が COMPOSE_DECIDED（11/15 から既定 on）に合わせて変わる
// 実行: npx tsx app/lib/__tests__/delivery-live-wiring.test.ts
import { deliveryOfTurn } from "../delivery-check";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const meta: Record<string, unknown> = { near_opinion: "似た番では先に空室の確認を約束した", turn_contract: { asks: [{ quote: "駐車場はありますか", route: "promise", answer: "確認します", basis: "material" }] } };
delete process.env.COMPOSE_DECIDED;
const on = deliveryOfTurn(meta);
ok("既定 on: 近い番の意見は書き手に届く（静的の d で数えない）", on.near.writer === "ok", on.near);
ok("既定 on: 事実の出所も書き手に届く（［出所: 資料の値…］）", on.fact_source.writer === "ok", on.fact_source);
process.env.COMPOSE_DECIDED = "off";
const off = deliveryOfTurn(meta);
ok("=off: 近い番の意見はスイッチ off（d）", off.near.writer === "d", off.near);
ok("=off: 事実の出所もスイッチ off（d）", off.fact_source.writer === "d", off.fact_source);
delete process.env.COMPOSE_DECIDED;
console.log(`delivery-live-wiring: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
