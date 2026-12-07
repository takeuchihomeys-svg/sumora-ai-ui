// 2026-12-04 作業員L 2代目（統括役の頼み）: --not-before の時刻の読み（短い書き方は JST・読めない字は断る）
// 実行: npx tsx scripts/lib/__tests__/exam-not-before.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseNotBefore } from "../exam-conductor-core";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const iso = (s: string) => { const r = parseNotBefore(s); return "iso" in r ? r.iso : null; };
const err = (s: string) => { const r = parseNotBefore(s); return "error" in r ? r.error : null; };
t("短い書き方 T22 は JST の22時", iso("2026-12-04T22") === "2026-12-04T13:00:00.000Z");
t("短い書き方 T22:30・空白区切り・秒つき", iso("2026-12-04T22:30") === "2026-12-04T13:30:00.000Z" && iso("2026-12-04 22:30") === "2026-12-04T13:30:00.000Z" && iso("2026-12-04T22:30:15") === "2026-12-04T13:30:15.000Z");
t("日付だけは JST の0時", iso("2026-12-05") === "2026-12-04T15:00:00.000Z");
t("1桁の時", iso("2026-12-04T7") === "2026-12-03T22:00:00.000Z");
t("+09:00 付きはそのまま", iso("2026-12-04T22:00:00+09:00") === "2026-12-04T13:00:00.000Z");
t("Z 付きはそのまま", iso("2026-12-04T13:00:00Z") === "2026-12-04T13:00:00.000Z" && iso("2026-12-04T13:00:00.000Z") === "2026-12-04T13:00:00.000Z");
t("読めない字は断る（例つき）", !!err("今夜")?.includes("書き方の例") && err("22時") !== null && err("") !== null);
t("ありえない日時は断る", err("2026-02-30T10") !== null && err("2026-12-04T25") !== null && err("2026-13-01") !== null && err("2026-12-04T22:61") !== null);
t("時差なしの長い形も JST（Date.parse の手元の時差に任せない）", iso("2026-12-04T22:00:00") === "2026-12-04T13:00:00.000Z");
t("時差の書き方が変な物は断る", err("2026-12-04T22:00+9") !== null);
// 積む所が黙って捨てずに断る（Date.parse の直書きが残っていない）
const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("積む所は parseNotBefore を通して断る", src.includes("parseNotBefore(nbArg)") && src.includes("throw new Error(nb.error)") && !/arg\("not-before"\) && Number\.isFinite\(Date\.parse/.test(src));
console.log(`exam-not-before ok ${n}`);
