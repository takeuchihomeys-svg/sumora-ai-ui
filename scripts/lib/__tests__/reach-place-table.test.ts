// scripts/lib/__tests__/reach-place-table.test.ts — AIX の書き手・出口の印の場所の表（作業員D・2026-12-07）
import { REACH_PLACES, reachPlaceGaps, noPlaceByOwner, reachPlaceOf } from "../reach-place-table";
import { MARK_EXEMPT } from "../../audit-switch-marks";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
t("抜け: MARK_EXEMPT の AIX／出口の理由の直しは全部表にある", reachPlaceGaps(MARK_EXEMPT).length === 0, reachPlaceGaps(MARK_EXEMPT));
t("重なり: 同じスイッチは1行", new Set(REACH_PLACES.map((r) => r.sw)).size === REACH_PLACES.length);
t("足す場所: none と log には案がある・db は要らない", REACH_PLACES.every((r) => r.kind === "db" || !!r.addAt), REACH_PLACES.filter((r) => r.kind !== "db" && !r.addAt).map((r) => r.sw));
t("場所の字: 印の場所に中身がある", REACH_PLACES.every((r) => r.place.length > 4));
const np = noPlaceByOwner();
t("印が無い: 持ち主ごと（A 5・L 1・D 2）", np.get("作業員A")?.length === 5 && np.get("作業員L")?.length === 1 && np.get("作業員D")?.length === 2, [...np].map(([k, v]) => [k, v.length]));
t("効く所: 出口3種が入っている", ["final_check", "auto_gate", "reply_exit"].every((w) => REACH_PLACES.some((r) => r.where === w)));
t("引き: reachPlaceOf", reachPlaceOf("AIX_CHECK_TIERS")?.kind === "db" && reachPlaceOf("NO_X") === null);
t("抜けの数え方: 頭が AIX でなくても中に字があれば拾う（前の数え方の穴）", reachPlaceGaps({ X_NEW: "場面の行（AIX の推し）" }, [], {}).includes("X_NEW"));
t("抜けの数え方: 表の行が MARK_EXEMPT に無ければ抜け", reachPlaceGaps({}, [{ sw: "Y", where: "aix_writer", kind: "none", place: "無し…", addAt: "a", owner: "作業員A" }], {}).some((x) => x.startsWith("Y")));
t("数: db 22・log 0・none 8（全 30・12/10 作業員C #1074〜1076 でログだけの12本を DB の入れ物へ）", REACH_PLACES.length === 30 && REACH_PLACES.filter((r) => r.kind === "db").length === 22 && REACH_PLACES.filter((r) => r.kind === "log").length === 0);
console.log(`reach-place-table: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
