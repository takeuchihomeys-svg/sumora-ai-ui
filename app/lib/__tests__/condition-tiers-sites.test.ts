// 2026-12-05 作業員L 2代目（統括役の頼み・物件検索の優先）: 条件の段のエリアにサイトごとの駅・区の表記（CONDITION_TIERS_SITES・既定 off）
// 実行: npx tsx app/lib/__tests__/condition-tiers-sites.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tiersSitesOf, conditionTiersSitesOn, withTiersSites, stationVariants } from "../condition-tiers-sites";
import { WARD_CODE_MAP } from "../ward-codes";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const maps = {
  routeMap: { "Osaka Metro御堂筋線": "R1", "JR大阪環状線": "R2", "近鉄南大阪線": "R3" },
  itandiMap: { "Osaka Metro御堂筋線": ["大阪メトロ御堂筋線"], "JR大阪環状線": ["JR大阪環状線"], "近鉄南大阪線": ["近鉄南大阪線"] },
};
const rows = [
  { token: "天王寺", realpro_lines: ["Osaka Metro御堂筋線", "JR大阪環状線"], itandi_lines: [] },
  { token: "昭和町", realpro_lines: ["Osaka Metro御堂筋線"], itandi_lines: ["大阪メトロ御堂筋線（独自）"] },
  { token: "四天王寺前夕陽ヶ丘", realpro_lines: ["Osaka Metro谷町線"], itandi_lines: [] },
  { token: "空の駅", realpro_lines: [], itandi_lines: [] },
];

t("既定 off・名簿に off", !conditionTiersSitesOn({}) && conditionTiersSitesOn({ CONDITION_TIERS_SITES: "on" }) && STAGED_SWITCHES.some((s) => s.name === "CONDITION_TIERS_SITES" && s.defaultStage.kind === "off"));
const s = tiersSitesOf({ stations: ["天王寺", "昭和町", "四天王寺前夕陽ケ丘", "空の駅", "無い駅", "天王寺"], wards: ["大阪市阿倍野区", "大阪市住吉区", "どこか区"] }, rows, maps);
t("リアプロの駅は station_map の token・順は条件の段のまま・重なりは1つ", JSON.stringify(s.realpro.station_names) === JSON.stringify(["天王寺", "昭和町", "四天王寺前夕陽ヶ丘"]));
t("リアプロの路線は line_meta の route id（無い線は入れない）", JSON.stringify(s.realpro.route_ids) === JSON.stringify(["R1", "R2"]));
t("ITANDI の路線: itandi_lines が空なら line_meta の itandi_names・あればそのまま", JSON.stringify(s.itandi.line_names) === JSON.stringify(["大阪メトロ御堂筋線", "JR大阪環状線", "大阪メトロ御堂筋線（独自）"]));
t("ITANDI の駅", JSON.stringify(s.itandi.station_names) === JSON.stringify(s.realpro.station_names));
t("ケ／ヶ の揺れは両方で引く", stationVariants("四天王寺前夕陽ケ丘").includes("四天王寺前夕陽ヶ丘") && s.realpro.station_names.includes("四天王寺前夕陽ヶ丘"));
t("区: リアプロは市区コード・ITANDI は区の名前", JSON.stringify(s.realpro.city_codes) === JSON.stringify(["27119", "27120"]) && JSON.stringify(s.itandi.ward_names) === JSON.stringify(["大阪市阿倍野区", "大阪市住吉区"]));
t("直せなかった駅・区は missing に（リアプロの線が無い駅も）", JSON.stringify(s.missing) === JSON.stringify({ stations: ["空の駅", "無い駅"], wards: ["どこか区"] }));
// resolve-area の WARD_CODE_MAP と同じ中身（写しのずれを止める）
const routeSrc = readFileSync(join(__dirname, "..", "..", "api", "resolve-area", "route.ts"), "utf8");
const m = routeSrc.match(/const WARD_CODE_MAP: Record<string, string> = \{([\s\S]*?)\n\};/);
const routeMap = Object.fromEntries([...(m?.[1] ?? "").matchAll(/"([^"]+)":"(\d+)"/g)].map((x) => [x[1], x[2]]));
t("区のコードは resolve-area と同じ", Object.keys(routeMap).length > 50 && JSON.stringify(routeMap) === JSON.stringify(WARD_CODE_MAP));

(async () => {
  // off・エリア無しは読まずに元のまま（DB に触らない）
  const boom = { from: () => { throw new Error("読んではいけない"); } } as never;
  const tiers = { area: { raw: "天王寺", plan: null, phrases: [], stations: ["天王寺"], wards: [] } } as never;
  t("off は元のまま（同じ物）", (await withTiersSites(boom, tiers, {})) === tiers);
  t("null は null", (await withTiersSites(boom, null, { CONDITION_TIERS_SITES: "on" })) === null);
  const noArea = { area: { raw: "", plan: null, phrases: [], stations: [], wards: [] } } as never;
  t("駅も区も無ければ読まない", (await withTiersSites(boom, noArea, { CONDITION_TIERS_SITES: "on" })) === noArea);
  t("読めない時は sites を付けずに元のまま", (await withTiersSites(boom, tiers, { CONDITION_TIERS_SITES: "on" })) === tiers);
  // on: 偽の DB で付く・今のキーはそのまま
  const fake = {
    from: (tbl: string) => {
      const data = tbl === "line_meta" ? Object.keys(maps.routeMap).map((k) => ({ internal_name: k, realpro_route_id: (maps.routeMap as Record<string, string>)[k], itandi_names: (maps.itandiMap as Record<string, string[]>)[k] })) : rows;
      const q = { select: () => q, in: () => q, neq: () => Promise.resolve({ data }), then: (r: (v: unknown) => unknown) => Promise.resolve({ data }).then(r) };
      return q;
    },
  } as never;
  const on = await withTiersSites(fake, tiers, { CONDITION_TIERS_SITES: "on" }) as { area: { stations: string[]; raw: string; sites?: { realpro: { station_names: string[] } } } };
  t("on: area.sites が付く・今のキー（raw・stations）は変えない", on.area.sites?.realpro.station_names.join() === "天王寺" && on.area.raw === "天王寺" && on.area.stations.join() === "天王寺");
  // 配線: 2つの API の出口で付ける
  const pc = readFileSync(join(__dirname, "..", "..", "api", "property-customers", "route.ts"), "utf8");
  const sp = readFileSync(join(__dirname, "..", "..", "api", "property-brain", "search-params", "route.ts"), "utf8");
  // 2026-12-08 作業員L 2代目: 出口は保存した段（CONDITION_TIERS_STORE）と重ねるため一度 liveTiers に受ける形になった（付ける所は同じ）
  t("property-customers ?id= の出口で付ける", /await \(await import\("@\/app\/lib\/condition-tiers-sites"\)\)\.withTiersSites\(/.test(pc) && /\.condition_tiers = outTiers/.test(pc));
  t("search-params の出口で付ける", /withTiersSites\(supabase, await loadConditionTiers\(supabase, row\)\)/.test(sp));
  console.log(`condition-tiers-sites ok ${n}`);
})().catch((e) => { console.error(e); process.exit(1); });
