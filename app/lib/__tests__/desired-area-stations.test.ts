// app/lib/__tests__/desired-area-stations.test.ts — desired_area を駅の表（station_map）の token の列挙に（作業員D・2026-12-08）
import { storeDesiredAreaStations, desiredAreaStationsOf, withAreaOriginalNote, AREA_ORIGINAL_NOTE_HEAD } from "../desired-area-stations";
import { areaTownPendingWords, AREA_TOWN_PENDING_HEAD } from "../area-town-words";
import { buildStationTokenIndex, stationTokenOf, stationTokenMerges, type StationMapRow } from "../station-token-index";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const ON = { DESIRED_AREA_STATIONS_STORE: "on" };
const L = ["x線"];
// 作り物の駅の表（本番の型: token・confidence・source・realpro_lines）。なんば(80)と難波(100)の2行・確かでない行・路線の無い行
const sure = ["梅田", "大阪", "西梅田", "北新地", "中津", "淀屋橋", "本町", "西中島南方", "新大阪", "心斎橋", "東三国", "大国町", "江坂", "動物園前", "緑地公園", "天王寺", "弁天町", "森ノ宮", "大阪梅田", "大阪上本町", "京橋", "JR難波"];
const rows: StationMapRow[] = [
  ...sure.map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: L })),
  { token: "難波", confidence: 100, source: "hardcoded", realpro_lines: L },
  { token: "なんば", confidence: 80, source: "resolve-area-nl", realpro_lines: L },
  { token: "谷町4丁目", confidence: 80, source: "web_search", realpro_lines: L },
  { token: "上本町", confidence: 80, source: "deepseek_nearby", realpro_lines: [] },
  { token: "御堂筋沿線（中津〜本町）", confidence: 80, source: "unknown", realpro_lines: [] },
];
const idx = buildStationTokenIndex(rows);
const EX = "大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）";

// 寄せ方
t("寄せ: なんば(80)と難波(100)は難波に", stationTokenOf("なんば", idx) === "難波" && stationTokenOf("難波駅", idx) === "難波");
t("寄せ: 表の token と完全一致の語はそのまま（大阪梅田を梅田にしない）", stationTokenOf("大阪梅田", idx) === "大阪梅田");
t("寄せ: 確かでない行（80・路線なし）は使わない", stationTokenOf("谷町4丁目", idx) === null && stationTokenOf("上本町", idx) === "大阪上本町");
{ const m = stationTokenMerges(rows); t("寄せの一覧: なんばの鍵は難波を採る", m.some((x) => x.chosen === "難波" && x.others.includes("なんば")), m); }

// 実例（🎀の文）
{ const r = desiredAreaStationsOf(EX, idx); const st = r?.area.split("・") ?? [];
  t("実例: 通勤型 → 17駅（なんばは難波に）", r?.kind === "plan" && st.length === 17 && st.includes("中津") && st.includes("本町") && st.includes("難波") && !st.includes("なんば"), r);
  t("実例: 大阪狭山市・大阪上本町は入らない", !st.includes("大阪狭山市") && !st.includes("大阪上本町") && !st.some((x) => x.includes("狭山")), st);
  t("実例: 分の短い順（梅田が先頭・天王寺が最後）", st[0] === "梅田" && st[st.length - 1] === "天王寺", st);
  t("実例: 読めなかった駅なし", r?.unread.length === 0, r?.unread); }

// 具体の駅だけ
{ const r = desiredAreaStationsOf("弁天町駅、森ノ宮駅", idx); t("具体駅: 弁天町駅、森ノ宮駅 → 弁天町・森ノ宮（広げない）", r?.kind === "concrete" && r.area === "弁天町・森ノ宮", r); }
t("具体駅: もう token の列挙なら同じ物＝二度処理しない", (() => { const s = storeDesiredAreaStations({ desired_area: "弁天町・森ノ宮" }, null, idx, ON); return !s.changed; })());
t("具体駅: 区だけは書き換えない", desiredAreaStationsOf("東淀川区", idx) === null);
t("具体駅: 路線や地名が混ざる物は今は触らない", desiredAreaStationsOf("御堂筋線沿い、本町", idx) === null && desiredAreaStationsOf("堀江、本町", idx) === null);
{ const r = desiredAreaStationsOf("本町、谷町四丁目", idx); t("具体駅: 表に確かな行が無い駅は desired_area に入れず読めなかった駅へ", r?.area === "本町" && r.unread.includes("谷町四丁目"), r); }
t("駅と区が混ざる言い方（京橋行きやすい＋東淀川）は書き換えない（所在地か駅のどちらか一方でしか探せない）", desiredAreaStationsOf("京橋行きやすいエリア、東淀川なども", idx) === null);
t("町の語（堀江・新町・周辺）は書き換えない（要確認・竹内さんの決め待ち）", desiredAreaStationsOf("堀江", idx) === null && desiredAreaStationsOf("堀江周辺", idx) === null && desiredAreaStationsOf("新町、本町", idx) === null);
// 全件監査（12/08・実物）で黙って狭めていた書き方は書き換えない
for (const raw of ["梅田、新大阪まで車で10分ほどで行ける距離", "大阪駅まで乗り換え一回", "江坂、江坂まで20分くらいの駅", "JR難波・桜川・本町・なんば", "中崎町～恵比須町", "大阪堺市宿院駅", "なんば周辺", "梅田の方か桜川や大国町ら辺", "梅田・阪神尼崎", "住之江、本町"]) {
  t(`監査: 「${raw}」は書き換えない`, desiredAreaStationsOf(raw, idx) === null, desiredAreaStationsOf(raw, idx));
}
t("監査: 区切りが全部駅なら書く（十三 梅田の全角空白・駅の重複）", desiredAreaStationsOf("梅田　本町", idx)?.area === "梅田・本町" && desiredAreaStationsOf("本町駅、本町駅", idx)?.area === "本町");
// 沿線区間（line_stations の並び・12/08）
{ const idxL = { ...idx, lineOrder: { "大阪市高速軌道御堂筋線": ["江坂", "東三国", "新大阪", "西中島南方", "中津", "梅田", "淀屋橋", "本町", "心斎橋", "なんば"] } };
  for (const raw of ["御堂筋線（中津〜本町）", "御堂筋沿線（中津〜本町）", "御堂筋線の中津から本町", "御堂筋線 本町〜中津"]) {
    t(`区間: 「${raw}」→ 中津・梅田・淀屋橋・本町`, desiredAreaStationsOf(raw, idxL)?.area === "中津・梅田・淀屋橋・本町", desiredAreaStationsOf(raw, idxL));
  }
  t("区間: 両端が同じ路線に無ければ書かない", desiredAreaStationsOf("御堂筋線 中津〜京橋", idxL) === null);
  t("区間: 路線の並びが無い時は書かない", desiredAreaStationsOf("御堂筋線（中津〜本町）", idx) === null);
  t("区間: 沿いだけ（両端なし）は書かない", desiredAreaStationsOf("御堂筋線沿い", idxL) === null); }
t("表が無い時は書き換えない", desiredAreaStationsOf(EX, null) === null && desiredAreaStationsOf(EX, buildStationTokenIndex([])) === null);

// 書く口の形（other_requests・二度処理・スイッチ）
{ const s = storeDesiredAreaStations({ desired_area: EX, rent_max: 80000 }, { other_requests: "南向き" }, idx, ON);
  t("書く: desired_area は列挙・other_requests の先頭に元の言い方・後ろに今の行", s.changed && s.to?.split("・").length === 17 && String(s.updates.other_requests).split("\n")[0] === `${AREA_ORIGINAL_NOTE_HEAD}${EX}` && String(s.updates.other_requests).endsWith("南向き"), s.updates);
  t("書く: 駅だけなら area_mode=station・ほかの欄はそのまま", s.updates.area_mode === "station" && s.updates.rent_max === 80000);
  const s2 = storeDesiredAreaStations({ desired_area: s.to! }, { other_requests: s.updates.other_requests }, idx, ON);
  t("二度処理しない: 列挙をもう一度通しても変わらない", !s2.changed, s2);
  const n2 = withAreaOriginalNote(String(s.updates.other_requests), EX);
  t("other_requests の1行が二重にならない", n2 === s.updates.other_requests && n2.split("\n").filter((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD)).length === 1); }
{ const s = storeDesiredAreaStations({ desired_area: EX, other_requests: "1階不可" }, { other_requests: "古い" }, idx, ON);
  t("書く: updates に other_requests があればそちらを土台に", String(s.updates.other_requests) === `${AREA_ORIGINAL_NOTE_HEAD}${EX}\n1階不可`, s.updates.other_requests); }
{ const s = storeDesiredAreaStations({ desired_area: "本町、谷町四丁目" }, null, idx, ON);
  t("書く: 読めなかった駅は元の言い方の次の行", String(s.updates.other_requests).split("\n")[1] === "読めなかった駅: 谷町四丁目", s.updates.other_requests); }
// 町か駅か決め待ちの語（12/08 統括役の頼み）: desired_area は書き換えず、other_requests に要確認の1行
{ const s = storeDesiredAreaStations({ desired_area: "堀江周辺・大国町・桜川" }, { other_requests: "2階以上" }, idx, ON);
  t("町の語: desired_area はそのまま・要確認の1行を足す", s.changed && s.kind === "town_pending" && s.updates.desired_area === "堀江周辺・大国町・桜川" && String(s.updates.other_requests) === `2階以上\n${AREA_TOWN_PENDING_HEAD}堀江` && !("area_mode" in s.updates), s);
  const s2 = storeDesiredAreaStations({ desired_area: "堀江周辺・大国町・桜川" }, { other_requests: s.updates.other_requests }, idx, ON);
  t("町の語: 二度目は足さない", !s2.changed, s2); }
t("町の語: 大阪市の堀江・新町・島之内を拾い、天満・阿倍野・新町を含む別の語は拾わない", JSON.stringify(areaTownPendingWords("大阪市の堀江・難波・新町あたり、島之内エリア")) === JSON.stringify(["堀江", "新町", "島之内"]) && areaTownPendingWords("天満・阿倍野・今宮新町").length === 0);
t("町の語: 通勤型・駅だけの書き方には付けない", storeDesiredAreaStations({ desired_area: EX }, null, idx, ON).kind === "plan" && !storeDesiredAreaStations({ desired_area: "なんば周辺" }, null, idx, ON).changed);
t("スイッチ off は何もしない", !storeDesiredAreaStations({ desired_area: EX }, null, idx, {}).changed);
t("desired_area が無い updates は何もしない", !storeDesiredAreaStations({ rent_max: 1 }, null, idx, ON).changed);

console.log(`desired-area-stations: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
