// 実行: npx tsx app/lib/__tests__/commute-column-place.test.ts
// 2026-12-08 作業員C: 通勤の欄が駅の名前でない時（地名・店の名前）の読み（COMMUTE_COLUMN_PLACE・既定 off）。値は直近30日の実物の欄の書き方（名前は伏せた形）
import assert from "node:assert/strict";
import { parseCommuteWants, matchCommute, commuteColumnPlaceOn } from "../area-want";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const withEnv = <T>(v: string | undefined, fn: () => T): T => { const prev = process.env.COMMUTE_COLUMN_PLACE; if (v == null) delete process.env.COMMUTE_COLUMN_PLACE; else process.env.COMMUTE_COLUMN_PLACE = v; try { return fn(); } finally { if (prev == null) delete process.env.COMMUTE_COLUMN_PLACE; else process.env.COMMUTE_COLUMN_PLACE = prev; } };

t("既定 off: 今のまま（駅で読めない欄は希望なし）", () => withEnv(undefined, () => {
  assert.equal(commuteColumnPlaceOn(), false);
  assert.deepEqual(parseCommuteWants({ commute_station: "ミナミ", commute_minutes: 20 }), []);
  assert.deepEqual(parseCommuteWants({ commute_station: "ガーブモナーク（店舗名）" }), []);
}));
t("on: 地名は D の表（townWordStations）の駅で読む（竹内さんの決定 12/08）・表に無い語は要確認", () => withEnv("on", () => {
  assert.deepEqual(parseCommuteWants({ commute_station: "ミナミ", commute_minutes: 20 }).map((w) => [w.target, w.minutes, w.place ?? null]), [["なんば", 20, null], ["難波", 20, null], ["心斎橋", 20, null]]);
  assert.deepEqual(parseCommuteWants({ commute_station: "市内", commute_minutes: 20 }).map((w) => [w.target, w.place ?? null]), [["市内", true]]); // 広すぎる＝要確認のまま
  const m = matchCommute(parseCommuteWants({ commute_station: "ミナミ", commute_minutes: 20 }), { stations: [{ station: "日本橋", walk: 5, known: true }] } as never);
  assert.notEqual(m[0].code, "COMMUTE_UNKNOWN", JSON.stringify(m[0]));
  assert.deepEqual(parseCommuteWants({ commute_station: "ミナミ", commute_minutes: 20 }, { placeStation: (w) => (w === "ミナミ" ? "なんば" : null) }).map((w) => [w.target, w.place ?? null]), [["なんば", null]]);
  assert.deepEqual(parseCommuteWants({ commute_station: "ガーブモナーク（店舗名）" }, { placeStation: () => null }).map((w) => w.place ?? null), [true]);
}));
t("on: 店の名前は駅にしない・要確認の札", () => withEnv("on", () => {
  const ws = parseCommuteWants({ commute_station: "ガーブモナーク（店舗名）" });
  assert.equal(ws.length, 1); assert.equal(ws[0].place, true);
  const m = matchCommute(ws, { stations: [{ station: "天満橋", walk: 5, known: true }] } as never);
  assert.equal(m[0].code, "COMMUTE_UNKNOWN"); assert.match(m[0].why, /駅で読めない/);
}));
t("on: 駅が読める欄は今と同じ（誤りの変化0）", () => {
  for (const s of ["梅田駅、難波駅", "天満橋駅"]) {
    const off = withEnv(undefined, () => parseCommuteWants({ commute_station: s, commute_minutes: 20 }));
    const on = withEnv("on", () => parseCommuteWants({ commute_station: s, commute_minutes: 20 }));
    assert.deepEqual(on, off, s);
  }
});
console.log(`commute-column-place ok ${ok}`);
