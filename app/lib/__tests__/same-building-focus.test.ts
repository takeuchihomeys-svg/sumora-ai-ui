// 建物の名前だけの言及を今話しているお部屋に絞る（same-building-focus.ts・2026-12-10 作業員F・はたけ 54f412ce の実物の形）
// 実行: npx tsx app/lib/__tests__/same-building-focus.test.ts
import { narrowSameBuilding } from "../same-building-focus";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const r902 = { key: "east#902", ref: { buildingKey: "スプランディッド大阪EAST", room: "902" }, events: [
  { kind: "sent", at: "2026-11-15T07:47:00Z" }, { kind: "recommended", at: "2026-11-15T07:53:00Z" }, { kind: "viewing_set", at: "2026-11-16T06:40:00Z" },
  { kind: "customer_ask", at: "2026-12-09T09:54:00Z", by: "named" }] };
const r202 = { key: "east#202", ref: { buildingKey: "スプランディッド大阪EAST", room: "202" }, events: [{ kind: "sent", at: "2026-12-07T08:49:00Z" }] };
const other = { key: "vii#1102", ref: { buildingKey: "スプランディッド新大阪VII", room: "1102" }, events: [{ kind: "check_available", at: "2026-12-09T06:00:00Z" }] };
const AT = "2026-12-10T05:32:00Z";
const STAFF = "〇〇さんお世話になっております！！\nスプランディッド大阪EAST最短のご入居日について管理会社に確認しましたところ\n最短で12月下旬にご入居出来る予定となります！！";
t("54f412ce: 号室なしの建物の名前 → 話している 902 だけ（資料を送っただけの 202 は外す）", narrowSameBuilding([r902, r202], STAFF, AT).map((r) => r.key).join() === "east#902");
t("号室が文にあればその号室（話していない方でも）", narrowSameBuilding([r902, r202], "スプランディッド大阪EAST 202号室の資料をお送りします", AT).map((r) => r.key).join() === "east#202");
t("号室は頭の0を外して比べる", narrowSameBuilding([{ ...r202, ref: { ...r202.ref, room: "0202" } }, r902], "202号室", AT).map((r) => r.key).join() === "east#202");
const r202live = { ...r202, events: [...r202.events, { kind: "customer_ask", at: "2026-12-08T01:00:00Z", by: "named" }] };
t("守り: 両方とも話している → 絞らない（推測で1つにしない）", narrowSameBuilding([r902, r202live], STAFF, AT).length === 2);
t("守り: 別の建物が混じる → そのまま", narrowSameBuilding([r902, other], STAFF, AT).length === 2);
t("守り: 1件ならそのまま・0件もそのまま", narrowSameBuilding([r202], STAFF, AT).length === 1 && narrowSameBuilding([], STAFF, AT).length === 0);
t("守り: 推定の出来事・14日より前・言及の後の出来事は数えない", narrowSameBuilding([{ ...r902, events: [{ kind: "customer_ask", at: "2026-11-01T00:00:00Z", by: "named" }, { kind: "customer_ask", at: "2026-12-10T06:00:00Z", by: "named" }] }, { ...r202, events: [{ kind: "recommended", at: "2026-12-09T00:00:00Z", by: "inferred" }] }], STAFF, AT).length === 2);
t("守り: どちらも話していない → そのまま", narrowSameBuilding([{ ...r902, events: [{ kind: "sent", at: "2026-12-01T00:00:00Z" }] }, r202], STAFF, AT).length === 2);
console.log(`same-building-focus: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
