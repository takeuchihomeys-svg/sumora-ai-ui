// scripts/lib/__tests__/image-read-fill.test.ts — 画像の読みの欄ごとの空き率の比べ（2026-12-09 作業員D・IMAGE_READ_ROOMS の見張り）
import { filled, fillRates, compareFill, isBackfillRow } from "../image-read-fill";

let ok = 0, ng = 0;
const t = (name: string, c: boolean) => { if (c) { ok++; console.log("  ✓ " + name); } else { ng++; console.log("  ✗ " + name); } };

t("0 は入っている（なしと読めた）・null と空の文字・空の配列は空き", filled(0) && !filled(null) && !filled("  ") && !filled([]) && filled(["梅田"]));
const row = (f: Record<string, unknown>) => ({ facts: f });
const full = { rent: 70000, admin_fee_yen: 5000, room_no: "101", floor: 1, deposit_months: 0, key_money_months: 1, area_sqm: 25, station: "梅田", walk_minutes: 5, floor_plan: "1K", built_ym: "2015-03", status: "空室" };
const a = fillRates([row(full), row({ ...full, station: null }), { facts: null }]);
t("facts の無い行は数えない", a.n === 2);
t("駅は 1/2・家賃は 2/2", a.rate.station === 0.5 && a.rate.rent === 1);
t("rooms は比べる欄に入れず件数だけ", fillRates([row({ ...full, rooms: [{ name: "LDK", jo: 10 }] })]).rooms === 1 && !("rooms" in a.rate));

const many = (f: Record<string, unknown>, n: number) => Array.from({ length: n }, () => row(f));
const before = fillRates(many(full, 40));
const sameAfter = fillRates(many(full, 40));
t("変わらない時は印なし", compareFill(before, sameAfter).flagged.length === 0 && compareFill(before, sameAfter).judged);
const dropped = fillRates([...many(full, 30), ...many({ ...full, station: null, walk_minutes: null }, 10)]);
const r = compareFill(before, dropped);
t("駅・徒歩が 25pt 下がると印", r.flagged.includes("station") && r.flagged.includes("walk_minutes") && !r.flagged.includes("rent"));
t("少ない窓は判定しない", !compareFill(fillRates(many(full, 5)), dropped).judged && compareFill(fillRates(many(full, 5)), dropped).flagged.length === 0);
t("上がりは印にしない", compareFill(dropped, before).flagged.length === 0);

// 2026-12-10 作業員D: 読み直しの行は外す
t("source が aix_log: の行は読み直し", isBackfillRow({ facts: { rent: 1 }, source: "aix_log:property_check_result" }));
t("facts.backfill がある行は読み直し", isBackfillRow({ facts: { rent: 1, backfill: "1210" }, source: "x" }));
t("本番の読み（aix:property_send・vision・staff_image）は外さない", !isBackfillRow({ facts: { rent: 1 }, source: "aix:property_send" }) && !isBackfillRow({ facts: { rent: 1 }, source: "vision" }) && !isBackfillRow({ facts: null, source: "staff_image" }));
t("backfill が null は外さない", !isBackfillRow({ facts: { rent: 1, backfill: null }, source: "aix:property_send" }));

console.log(`\nimage-read-fill ok ${ok} ng ${ng}`);
process.exit(ng ? 1 : 0);
