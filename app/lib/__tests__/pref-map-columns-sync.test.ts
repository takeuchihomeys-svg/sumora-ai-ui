// npx tsx app/lib/__tests__/pref-map-columns-sync.test.ts
// 2026-12-15 作業員W3: こだわりの地図の src=columns の項目を、条件を書いた後に今の列で付け直す（PREF_MAP_COLUMNS_SYNC・既定 off）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prefMapColumnsSync, columnsRuleOf, prefMapColumnsSyncOn, SYNC_COLUMNS, type SyncRow } from "../pref-map-columns-sync";
import { saveConditionTiersAfterWrite } from "../condition-tiers-store";
import { readPrefMap, type PrefItem, type PrefMap } from "../pref-map";

let pass = 0, fail = 0;
const t = async (name: string, f: () => void | Promise<void>) => {
  try { await f(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n  ${e instanceof Error ? e.message : e}`); }
};
const AT0 = "2026-12-09T13:00:21.931Z", AT = "2026-12-15T03:00:00.000Z";
const COLS = { desired_area: "梅田・難波", floor_plan: "1K・1DK", rent_max: 70000, building_age: 20, walk_minutes: 10, preferences: null as string | null, ng_points: null as string | null };
const mapOf = (items: PrefItem[], extra: Partial<PrefMap> = {}): PrefMap => ({ v: 1, at: AT0, conv: "backfill", items, disagree: [], ...extra });
const colItem = (item: PrefItem["item"], strength: PrefItem["strength"], quote: string): PrefItem => ({ item, strength, emphasis: false, relax_rank: null, quote, src: "columns", at: AT0 });
const rowOf = (cols: Record<string, unknown>, map: PrefMap | null, extra: Record<string, unknown> = {}): SyncRow => ({ status: "active", ...cols, condition_tiers: map ? { v: 1, tiers: [], pref_map: map } : null, ...extra });
/** 今の列の読みどおりの地図（埋め戻しと同じ形） */
const fromCols = (cols: Record<string, unknown>) => mapOf(columnsRuleOf(rowOf(cols, null))!.rule.map((r) => colItem(r.item, r.strength, (r.texts[0] ?? "").slice(0, 30))));

(async () => {
  await t("地図なし → 列から作る（全部 src=columns・強く言った=false・ゆるめる順なし）", () => {
    const r = prefMapColumnsSync(rowOf(COLS, null), AT);
    assert.equal(r.why, "地図なし・列から作る");
    assert.ok(r.next && r.next.items.length >= 4);
    for (const x of r.next!.items) { assert.equal(x.src, "columns"); assert.equal(x.emphasis, false); assert.equal(x.relax_rank, null); }
    assert.ok(r.changes.every((c) => c.kind === "add"));
  });

  await t("地図が今の列と同じ → 書かない", () => {
    const r = prefMapColumnsSync(rowOf(COLS, fromCols(COLS)), AT);
    assert.equal(r.next, null); assert.equal(r.why, "地図あり・同じ");
  });

  await t("列を空にした項目は src=columns だけ外す・列で強さが変わった項目は付け直す", () => {
    const now = { ...COLS, building_age: null, preferences: "バストイレ別必須" };
    const r = prefMapColumnsSync(rowOf(now, fromCols(COLS)), AT);
    assert.ok(r.next);
    const pm = r.next!;
    assert.equal(pm.items.some((x) => x.item === "building_age"), false, "築年数は列が空＝外す");
    assert.ok(r.changes.some((c) => c.item === "building_age" && c.kind === "remove"));
    const eq = pm.items.find((x) => x.item === "equipment");
    assert.ok(eq && eq.strength === "must" && eq.src === "columns" && eq.at === AT, "設備の必須を足す");
  });

  await t("ブレイン・発言の項目と要確認の項目は列と違っても触らない（ブレインの答えが勝つ）", () => {
    const brainAge: PrefItem = { item: "building_age", strength: "second", emphasis: true, relax_rank: 1, quote: "築年数は気にしない", src: "message", src_at: "12-10 10:00", at: "2026-12-10T01:00:00.000Z" };
    const unsureRent: PrefItem = { ...colItem("rent", "unsure", "7万くらい"), needs_check: true };
    const prev = mapOf([...fromCols(COLS).items.filter((x) => x.item !== "building_age" && x.item !== "rent"), brainAge, unsureRent]);
    const r = prefMapColumnsSync(rowOf(COLS, prev), AT);
    const pm = r.next ?? prev;
    assert.deepEqual(pm.items.find((x) => x.item === "building_age"), brainAge);
    assert.deepEqual(pm.items.find((x) => x.item === "rent"), unsureRent);
    assert.equal(r.changes.some((c) => c.item === "building_age" || c.item === "rent"), false);
  });

  await t("字の選び方が違うだけ（同じ強さの節の字）なら書き換えない・どの節にも無い字は付け直す", () => {
    const now = { ...COLS, preferences: "バストイレ別必須", ng_points: "1階" };
    const base = fromCols(now);
    // 設備は NG（1階）が代表。字を同じ NG の節「1階」のままにすると同じ
    assert.equal(prefMapColumnsSync(rowOf(now, base), AT).next, null);
    const wrong = mapOf(base.items.map((x) => (x.item === "equipment" ? { ...x, quote: "バストイレ別必須" } : x)));
    const r = prefMapColumnsSync(rowOf(now, wrong), AT);
    assert.ok(r.changes.some((c) => c.item === "equipment" && c.kind === "quote" && c.to === "1階"));
  });

  await t("merged の行・列が全部空の行は触らない", () => {
    assert.equal(prefMapColumnsSync(rowOf(COLS, null, { status: "merged" }), AT).next, null);
    const empty = Object.fromEntries(SYNC_COLUMNS.map((k) => [k, null]));
    assert.equal(prefMapColumnsSync(rowOf(empty, null), AT).next, null);
  });

  await t("列を全部空にしても、ブレインの項目は残る・食い違いの記録（disagree）も残る", () => {
    const brainArea: PrefItem = { item: "area", strength: "must", emphasis: true, relax_rank: null, quote: "梅田から出たくない", src: "message", at: "2026-12-10T01:00:00.000Z" };
    const dis = [{ item: "area" as const, brain: "must" as const, rule: "first" as const, why: "x", at: AT0, conv: "abcd1234" }];
    const prev = mapOf([...fromCols(COLS).items.filter((x) => x.item !== "area"), brainArea], { disagree: dis });
    const empty = Object.fromEntries(SYNC_COLUMNS.map((k) => [k, null]));
    const r = prefMapColumnsSync(rowOf(empty, prev), AT);
    assert.ok(r.next);
    assert.deepEqual(r.next!.items, [brainArea]);
    assert.deepEqual(r.next!.disagree, dis);
  });

  // 構造の点検: 付け直しは埋め戻し（scripts/pref-map-backfill.ts・統括役 12/09 に --apply 済み）と同じ列を読む＝二つの作り手がずれない
  await t("読む列が埋め戻しの列と同じ", () => {
    const src = readFileSync(join(__dirname, "../../../scripts/pref-map-backfill.ts"), "utf8");
    const m = src.match(/const COLS = "([^"]+)"/);
    assert.ok(m, "埋め戻しの COLS が見つからない");
    const backfill = m![1].split(",").filter((c) => !["id", "status", "condition_tiers"].includes(c)).sort();
    assert.deepEqual([...SYNC_COLUMNS].sort(), backfill);
  });

  // 構造の点検: 付け直しは「条件を書いた後の段の作り直し」に合流する（分かれ道ではない）＝ saveConditionTiersAfterWrite の中だけで呼ぶ
  await t("呼ぶ所は condition-tiers-store の1か所だけ", () => {
    const store = readFileSync(join(__dirname, "../condition-tiers-store.ts"), "utf8");
    assert.match(store, /prefMapColumnsSync\(/);
    assert.match(store, /prefMapColumnsSyncOn\(env\)/);
  });

  // ── 配線（saveConditionTiersAfterWrite）: 偽の DB で off と on を比べる ──
  type Upd = Record<string, unknown>;
  const fakeDb = (row: Record<string, unknown>) => {
    const seen: { select: string[]; updates: Upd[] } = { select: [], updates: [] };
    const db = {
      from: () => ({
        select: (cols: string) => { seen.select.push(cols); return { eq: () => ({ maybeSingle: async () => ({ data: row }) }) }; },
        update: (u: Upd) => { seen.updates.push(u); return { eq: async () => ({ error: null }) }; },
      }),
    };
    return { db: db as never, seen };
  };
  const stored = { v: 1, at: AT0, source: "columns", tiers: [{ rank: 1, floor_plans: ["1K"], floor_area_min: null, room_jo_min: null, rent_max: null, changed: [], line: "x" }], retry: { minResults: 5 }, renovated_first: false, unsure: [], search_mode: { mode: "station" } };
  const baseRow = { id: "11111111-aaaa", parent_customer_id: null, status: "active", ...COLS, building_age: null, condition_tiers: { ...stored, pref_map: fromCols(COLS) } };

  await t("off: 今まで通り（status を読まない・地図を書かない）", async () => {
    const { db, seen } = fakeDb(baseRow);
    const env = { CONDITION_TIERS_STORE: "on", PROPERTY_CONDITION_TIERS: "off" };
    assert.equal(prefMapColumnsSyncOn(env), false);
    const r = await saveConditionTiersAfterWrite(db, "11111111-aaaa", env);
    assert.equal(r.saved, false);
    assert.equal(seen.updates.length, 0);
    assert.equal(seen.select[0].includes("status"), false);
  });

  await t("on: 段は今のまま・地図だけ付け直す（段・search_mode は残る）", async () => {
    const { db, seen } = fakeDb(baseRow);
    const env = { CONDITION_TIERS_STORE: "on", PROPERTY_CONDITION_TIERS: "off", PREF_MAP_COLUMNS_SYNC: "on" };
    const r = await saveConditionTiersAfterWrite(db, "11111111-aaaa", env);
    assert.equal(r.why, "地図だけ付け直した");
    assert.equal(seen.updates.length, 1);
    const ct = seen.updates[0].condition_tiers as Record<string, unknown>;
    assert.deepEqual(ct.tiers, stored.tiers);
    assert.deepEqual(ct.search_mode, stored.search_mode);
    const pm = readPrefMap({ condition_tiers: ct });
    assert.ok(pm && !pm.items.some((x) => x.item === "building_age"), "列を空にした築年数が外れる");
  });

  await t("on: 地図が今の列と同じなら書かない", async () => {
    const row = { ...baseRow, building_age: 20 };
    const { db, seen } = fakeDb(row);
    const r = await saveConditionTiersAfterWrite(db, "11111111-aaaa", { CONDITION_TIERS_STORE: "on", PROPERTY_CONDITION_TIERS: "off", PREF_MAP_COLUMNS_SYNC: "on" });
    assert.equal(r.saved, false); assert.equal(seen.updates.length, 0);
  });

  // 自己点検: 悪い入力（ブレインの項目を列で上書きする実装）なら止まる事を、点検の関数で確かめる
  await t("自己点検: ブレインの項目が列で書き換わったら点検が止める", () => {
    const brainOverwritten = (prev: PrefMap, next: PrefMap) => prev.items.filter((x) => x.src !== "columns").some((x) => JSON.stringify(next.items.find((y) => y.item === x.item)) !== JSON.stringify(x));
    const brainAge: PrefItem = { item: "building_age", strength: "second", emphasis: false, relax_rank: 1, quote: "気にしない", src: "message", at: AT0 };
    const prev = mapOf([brainAge]);
    const bad = mapOf([colItem("building_age", "first", "築20年")]);
    assert.equal(brainOverwritten(prev, bad), true);
    const good = prefMapColumnsSync(rowOf(COLS, prev), AT).next!;
    assert.equal(brainOverwritten(prev, good), false);
  });

  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
