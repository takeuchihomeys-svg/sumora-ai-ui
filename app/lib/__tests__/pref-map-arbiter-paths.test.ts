// app/lib/__tests__/pref-map-arbiter-paths.test.ts — 関所を通らなかった道（format・p4・path_c）を同じ判定に通す（作業員C・2026-12-09）
// 実行: npx tsx app/lib/__tests__/pref-map-arbiter-paths.test.ts（全 PASS で exit 0）
import { readFileSync } from "fs";
import { join } from "path";
import { prefMapArbiterPathsOn, withCompanionsDropped, withoutDropped, gatePrefMapPath, PREF_MAP_ARBITER_PATH_WRITERS } from "../pref-map-arbiter-paths";
import { filterByPrefMap } from "../pref-map-write-arbiter-server";
import { PREF_MAP_ARBITER_AUTO_WRITERS } from "../pref-map-write-arbiter";
import { STAGED_SWITCHES } from "../switch-stage";
import type { SupabaseClient } from "@supabase/supabase-js";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); } };
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

(async () => {
  console.log("■ スイッチ");
  t("既定 off", prefMapArbiterPathsOn({}) === false);
  t("env=on で on", prefMapArbiterPathsOn({ PREF_MAP_ARBITER_PATHS: "on" }) === true);
  t("段の表に名前がある", STAGED_SWITCHES.some((s) => s.name === "PREF_MAP_ARBITER_PATHS" && s.defaultStage.kind === "off"));
  t("3つの書き手は地図の決まりの自動の書き手", PREF_MAP_ARBITER_PATH_WRITERS.every((w) => PREF_MAP_ARBITER_AUTO_WRITERS.has(w)));

  console.log("■ off の時は今の動きのまま（DB に触らない）");
  {
    const db = new Proxy({}, { get() { throw new Error("DB に触った"); } }) as unknown as SupabaseClient;
    const conds = { floor_plan: "1DK", desired_area: "布施" };
    const prev = process.env.PREF_MAP_ARBITER_PATHS; delete process.env.PREF_MAP_ARBITER_PATHS;
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_URL; // 段の表は読めない＝env だけ
    const out = await gatePrefMapPath(db, { customerId: "pc1", writer: "p4", messageId: null, current: { floor_plan: "1DK〜1LDK" }, conds, convId: null });
    t("同じ物を返す", out === conds);
    eq("お客様が無い時もそのまま", await gatePrefMapPath(db, { customerId: null, writer: "format", current: null, conds }), conds);
    if (prev !== undefined) process.env.PREF_MAP_ARBITER_PATHS = prev;
    if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
  }

  console.log("■ 同じ判定（filterByPrefMap）に書き手 format・p4・path_c で通る");
  for (const writer of PREF_MAP_ARBITER_PATH_WRITERS) {
    // e8154cab と同じ形: 根拠の発言に間取りの言葉が無いのに 1DK〜1LDK→1DK と狭める → 止める。名前・帯の欄はそのまま
    const r = filterByPrefMap({
      writer, current: { floor_plan: "1DK〜1LDK" }, updates: { floor_plan: "1DK", customer_name: "x", format_received: true },
      customer: null, messageAt: "2026-12-03T05:42:29Z", evidenceText: "この物件はないですか？",
    });
    eq(`${writer}: 根拠の無い狭めは止める`, Object.keys(r.updates).sort(), ["customer_name", "format_received"]);
    // 足す書き込みは書く
    const add = filterByPrefMap({
      writer, current: { desired_area: "布施・河内永和" }, updates: { desired_area: "布施・河内永和・八戸ノ里" },
      customer: null, messageAt: "2026-11-17T00:00:00Z", evidenceText: "八戸ノ里まで広げると出ますかね",
    });
    eq(`${writer}: 足すのは書く`, Object.keys(add.updates), ["desired_area"]);
  }
  {
    // 地図の項目が根拠の発言より新しい（src=say）→ 止める。src=columns は数えない
    const ct = (src: string) => ({ condition_tiers: { pref_map: { v: 1, at: "2026-12-05T10:00:00Z", conv: "c", disagree: [], items: [{ item: "area", strength: "must", emphasis: false, relax_rank: null, quote: "梅田まで一本", src, at: "2026-12-05T10:00:00Z" }] } } });
    const r1 = filterByPrefMap({ writer: "path_c", current: { desired_area: "梅田" }, updates: { desired_area: "難波" }, customer: ct("message"), messageAt: "2026-12-01T00:00:00Z", evidenceText: "難波で" });
    const r2 = filterByPrefMap({ writer: "path_c", current: { desired_area: "梅田" }, updates: { desired_area: "難波" }, customer: ct("columns"), messageAt: "2026-12-01T00:00:00Z", evidenceText: "難波で" });
    eq("path_c: 地図が根拠の発言より新しい時は止める", r1.skipped.map((x) => x.field), ["desired_area"]);
    eq("path_c: 登録の列から作った項目は数えない", r2.skipped.length, 0);
  }

  console.log("■ 連れ添う列");
  eq("希望エリアを止めたら注記・型も外す", withCompanionsDropped(
    { desired_area: "a", desired_area_note: "n", area_mode: "station", rent_max: 1 }, { desired_area_note: "n", area_mode: "station", rent_max: 1 }), { rent_max: 1 });
  eq("希望エリアを書く時はそのまま", withCompanionsDropped({ desired_area: "a", desired_area_note: "n" }, { desired_area: "a", desired_area_note: "n" }), { desired_area: "a", desired_area_note: "n" });
  eq("希望エリアが無い書き込みは触らない", withCompanionsDropped({ area_mode: "ward" }, { area_mode: "ward" }), { area_mode: "ward" });
  eq("withoutDropped: 止めた欄だけ外す", withoutDropped({ a: 1, b: 2, name: "x" }, { a: 1, b: 2 }, { a: 1 }), { row: { a: 1, name: "x" }, dropped: ["b"] });

  console.log("■ 配線（関所を通らない道が残っていない）");
  const src = readFileSync(join(__dirname, "../line-webhook-text.ts"), "utf8");
  const hh = readFileSync(join(__dirname, "../household-change-server.ts"), "utf8");
  const n = (s: string, re: RegExp) => (s.match(re) ?? []).length;
  eq("line-webhook-text の format の関所 4か所（正式・カジュアル・紐付けの正式・紐付けのカジュアル）", n(src, /gatePrefMapPath\(db, \{[^}]*writer: "format"/g), 4);
  eq("line-webhook-text の p4 の関所 1か所", n(src, /gatePrefMapPath\(db, \{[^}]*writer: "p4"/g), 1);
  eq("line-webhook-text の path_c の関所 1か所", n(src, /gatePrefMapPath\(db, \{[^}]*writer: "path_c"/g), 1);
  t("household-change は関所の後の値で書く", /gatePrefMapPath\(db, \{[^}]*writer: "p4"/.test(hh) && /planHouseholdConditions\(cur as never, change, smaller\);\s*\n\s*if \(!plan0\.banner\)/.test(hh));
  // 履歴の書き手の数と関所の数が合う（format 3・p4 1・path_c 1。紐付けの正式は履歴を書かない旧の形）
  eq("履歴の format 3・p4 1・path_c 1 は変わらない", [n(src, /conditionSourceTag\("format"/g), n(src, /conditionSourceTag\("p4"/g), n(src, /conditionSourceTag\("path_c"/g)], [3, 1, 1]);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
