// 2026-12-21 W2（SENT_IMAGE_SHEET_URLS）: 物件確認した の AIX の資料の画像が sent_image_properties にだけ結ばれた実物（54f412ce@12-09・物件名は伏せた）
// 実行: npx tsx app/lib/__tests__/sent-image-sheet-urls.test.ts
import assert from "node:assert/strict";
import { buildSentProps, attachSheetVacancy, sentImagePropsSelect, buildSentPropsText } from "../sent-props-text";
let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// sent_properties: 305 は見積書の画像（読みに現況なし）・1102 は画像なし
const customerRows = [
  { property_name: "テスト館VI", room_no: "305", sent_at: "2026-12-09T03:46:05Z", source: "aix:property_check_result", channel: "check", image_url: "est_mnrko.png" },
  { property_name: "テスト館VII", room_no: "1102", sent_at: "2026-12-09T03:46:09Z", source: "aix:property_check_result", channel: "check", image_url: null },
];
// sent_image_properties: 資料の画像（読みに入居可能日）
const imageRows = [
  { property_name: "テスト館VI", room_no: "305", created_at: "2026-12-09T03:46:05Z", source: "aix:property_check_result", channel: "check", image_url: "sheet_yrt86.png" },
  { property_name: "テスト館VII", room_no: "1102", created_at: "2026-12-09T03:46:09Z", source: "vision", channel: "check", image_url: "sheet_we1kk.png" },
  { property_name: "テスト館VI", room_no: "305", created_at: "2026-12-09T03:46:05Z", source: "staff_image", channel: "staff_image", image_url: "est_mnrko.png" },
];
const lines = new Map<string, unknown>([
  ["est_mnrko.png", ["初期費用合計: 300,000円"]],
  ["sheet_yrt86.png", ["物件名: テスト館VI", "入居可能日: 即入居可", "入居条件: 二人入居可"]],
  ["sheet_we1kk.png", ["物件名: テスト館VII", "入居可能日: 2026/12下旬"]],
]);

// off（今まで）: select に image_url が無い＝画像だけの行は URL を持たない
const offRows = imageRows.map(({ image_url: _u, ...r }) => r); // eslint-disable-line @typescript-eslint/no-unused-vars
const off = buildSentProps({ customerRows, imageRows: offRows, sharedRows: [] });
t("off: 現況は付かない（305 は見積書の画像だけ・1102 は画像なし）", attachSheetVacancy(off, lines) === 0);
// on: 資料の画像の URL も同じ物件にまとまり、入居可能日が付く
const on = buildSentProps({ customerRows, imageRows, sharedRows: [] });
t("on: 2件とも付く", attachSheetVacancy(on, lines) === 2);
t("on: 305 は即入居可（見積書の画像の後ろの資料の画像から）", on.find((p) => p.room_no === "305")?.sheet_vacancy === "入居可能日 即入居可");
t("on: 1102 は 2026/12下旬", on.find((p) => p.room_no === "1102")?.sheet_vacancy === "入居可能日 2026/12下旬");
t("on: 同じ物件を2行にしない", on.length === 2);
t("on: 材料の文に入居可能日が出る", /入居可能日 2026\/12下旬/.test(buildSentPropsText(on)));

// select の列
const prev = process.env.SENT_IMAGE_SHEET_URLS;
delete process.env.SENT_IMAGE_SHEET_URLS;
t("select off: 今と同じ列", sentImagePropsSelect(true) === "property_name, room_no, created_at, source, channel, facts" && sentImagePropsSelect(false) === "property_name, room_no, created_at, source, channel");
process.env.SENT_IMAGE_SHEET_URLS = "on";
t("select on: image_url を足す", sentImagePropsSelect(true) === "property_name, room_no, created_at, source, channel, facts, image_url");
t("select on でも BRAIN_SENT_SHEET_VACANCY=off なら足さない", sentImagePropsSelect(false, { SENT_IMAGE_SHEET_URLS: "on", BRAIN_SENT_SHEET_VACANCY: "off" }) === "property_name, room_no, created_at, source, channel");
if (prev === undefined) delete process.env.SENT_IMAGE_SHEET_URLS; else process.env.SENT_IMAGE_SHEET_URLS = prev;

console.log(`sent-image-sheet-urls: ${n} 通り ok`);
