// app/lib/__tests__/portal-read-store.test.ts — 送ってきたポータルの URL の読みを残す（案1-b・2026-12-08 作業員A）の純関数
// 実行: npx tsx app/lib/__tests__/portal-read-store.test.ts
import { portalReadRow, pageFromReadRow, storeTargets, portalReadStoreOn, STORE_MAX_PER_MESSAGE } from "../portal-read-store";
import type { PortalPage } from "../portal-page-read";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

const page: PortalPage = { url: "https://suumo.jp/chintai/jnc_000000000001/", site: "suumo", status: "ok", name: null, floor: 8, rentYen: 85000, adminYen: 5000, madori: "1LDK", areaSqm: 35.2, station: "大国町", walk: 4, address: "大阪府大阪市浪速区〇〇" };
const row = portalReadRow(page, "conv-1", "msg-1");
t("行: 会話・通・駅・徒歩・家賃", row.conversation_id === "conv-1" && row.message_id === "msg-1" && row.station === "大国町" && row.walk_min === 4 && row.rent_yen === 85000, row);
t("行に所在地は入れない", !("address" in row));
const back = pageFromReadRow(row);
t("行 → ページの形（customer-sent-property の pages にそのまま入る）", back.station === "大国町" && back.walk === 4 && back.madori === "1LDK" && back.status === "ok" && back.address === null, back);
t("知らない status は failed 扱い", pageFromReadRow({ ...row, status: "x" }).status === "failed");

const text = "これどうですか\nhttps://suumo.jp/chintai/jnc_000000000001/\nhttps://suumo.jp/chintai/jnc_000000000001/\nhttps://www.homes.co.jp/chintai/room/abc/\nhttps://suumo.jp/chintai/bc_000000000002/";
const ts = storeTargets(text);
t("SUUMO の1件のページだけ・重ねない", ts.length === 2 && ts.every((u) => u.includes("suumo.jp")), ts);
const many = Array.from({ length: 6 }, (_, i) => `https://suumo.jp/chintai/jnc_00000000000${i}/`).join("\n");
t(`1通は最大 ${STORE_MAX_PER_MESSAGE} 件`, storeTargets(many).length === STORE_MAX_PER_MESSAGE);
t("URL の無い通は空", storeTargets("ありがとうございます").length === 0 && storeTargets(null).length === 0);
t("スイッチは既定 off・on で on", !portalReadStoreOn({}) && portalReadStoreOn({ PORTAL_READ_STORE: "on" }));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
