// app/lib/__tests__/area-listed-with-phrases.test.ts — 言い方がある時も同じ欄に並べた駅を area.stations に（作業員D・2026-12-08 夕・C の比べ 4d51caa5・dd2dab8f）
import { buildConditionTiers } from "../condition-tiers";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const env = { AREA_PLAN_MORE_FORMS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on" };
Object.assign(process.env, env);
const st = (a: string, e: Record<string, string> = env) => buildConditionTiers({ columns: { desired_area: a }, env: e })?.area?.stations ?? [];
{ const s = st("本町・堺筋本町駅・四ツ橋駅(四ツ橋駅から徒歩5分圏内も候補に追加)"); t("4d51caa5: 本町・堺筋本町も入る", ["本町", "堺筋本町", "四ツ橋"].every((x) => s.includes(x)), s); }
{ const s = st("鶴橋駅・玉造駅・今里駅・布施駅・今里駅周辺"); t("dd2dab8f: 布施・玉造も入る", ["今里", "鶴橋", "玉造", "布施"].every((x) => s.includes(x)), s); }
{ const s = st("梅田、新大阪まで車で10分ほどで行ける距離"); t("488ffa72: 行き先の直前の駅（梅田）は足さない", !s.includes("梅田"), s); }
{ const s = st("桜川(湊町側)・日本橋・心斎橋(ミナミ徒歩圏内)"); t("括弧の前の駅（桜川）も足す", s.includes("桜川") && s.includes("日本橋"), s); }
{ const off = { ...env, AREA_LISTED_WITH_PHRASES: "off" }; process.env.AREA_LISTED_WITH_PHRASES = "off";
  const s = st("本町・堺筋本町駅・四ツ橋駅(四ツ橋駅から徒歩5分圏内も候補に追加)", off); t("off は前の形（言い方の駅だけ）", !s.includes("本町"), s); delete process.env.AREA_LISTED_WITH_PHRASES; }
t("言い方が無い時は今までどおり（stations は空）", st("本町、心斎橋").length === 0, st("本町、心斎橋"));
console.log(`area-listed-with-phrases: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
