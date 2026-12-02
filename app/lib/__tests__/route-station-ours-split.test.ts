// app/lib/__tests__/route-station-ours-split.test.ts — 駅×こちらの前の通の種類（v4）の分けの記録の1行（2026-12-01 作業員A・STATION_OURS_SPLIT_LINE 既定 off）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stationOursSplitLineOn, stationOursSplitOf, stationOursSplitLine, stationOursDraftMd, STATION_OURS_SPLITS, type StationOursSplit } from "../route-station-ours-split";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

t("既定 off", stationOursSplitLineOn({}) === false);
t("表は今夜の数の後＝今は空（off でなくても何も出ない）", STATION_OURS_SPLITS.length === 0 && stationOursSplitOf("hearing", null, "物件をピックアップしてお送りさせて頂きます") === null);
const tbl: StationOursSplit[] = [{ node: "estimate", ours: "確認の結果", act: "AIX:viewing_invite", actJa: "内覧に誘う", n: 8, share: 0.75, source: "試験" }];
const hit = stationOursSplitOf("estimate", null, "確認しましたところ、まだ募集中とのことでした", tbl);
t("駅と前の通の種類が合えば当たる", hit?.act === "AIX:viewing_invite", hit);
t("分かれ道が開いている番は出さない", stationOursSplitOf("estimate", "brought_property", "確認しましたところ、まだ募集中とのことでした", tbl) === null);
t("駅が違えば出さない", stationOursSplitOf("hearing", null, "確認しましたところ、まだ募集中とのことでした", tbl) === null);
const ln = stationOursSplitLine(hit);
t("1行は記録・決めるのはあなた", ln.includes("記録・決まりではない") && ln.includes("75%") && ln.includes("決めるのは今の番を読んだあなた"), ln);
t("無ければ空", stationOursSplitLine(null) === "");
const md = stationOursDraftMd([
  { station: "hearing", ours: "なし", n: 6, top: "2段:pickup", share: 1, decided: true, split: "2段:pickup 6", source: "試験" },
  { station: "estimate", ours: "確認の結果", n: 5, top: "AIX:viewing_invite", share: 0.4, decided: false, split: "AIX:viewing_invite 2・返信 3", source: "試験" },
  { station: "estimate", ours: "物件を送った", n: 3, top: "返信", share: 0.67, decided: false, split: "返信 2", source: "試験" },
], { builtAt: "2026-12-01T00:00:00Z", src: "試験" });
t("下書き: 表の案・質問・数が足りない組", md.includes('{ node: "hearing", ours: "なし", act: "2段:pickup"') && md.includes("駅「estimate」でこちらの前の通が「確認の結果」") && md.includes("estimate×物件を送った（3番"), md);
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: on の時だけ・地図の駅と分かれ道を渡す・印", /if \(so\.stationOursSplitLineOn\(\)\) \{[^\n]*so\.stationOursSplitOf\(ar\.loc\?\.node \?\? null, ar\.loc\?\.branch \?\? null,[^\n]*materialMarks\.station_ours_split = ln\.length/.test(bc));
console.log(`route-station-ours-split: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
