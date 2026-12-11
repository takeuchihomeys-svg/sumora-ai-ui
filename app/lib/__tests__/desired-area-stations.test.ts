// app/lib/__tests__/desired-area-stations.test.ts — desired_area を駅の表（station_map）の token の列挙に（作業員D・2026-12-08）
import { storeDesiredAreaStations, desiredAreaStationsOf, withAreaOriginalNote, AREA_ORIGINAL_NOTE_HEAD, stationAroundStations, stationAroundText } from "../desired-area-stations";
import { areaTownPendingWords, unknownTownWords, AREA_TOWN_PENDING_HEAD, townWordStations, AREA_TOWN_STATIONS } from "../area-town-words";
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
t("具体駅: もう token の列挙なら同じ物＝二度処理しない", (() => { const s = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "弁天町・森ノ宮" }, null, idx, ON); return !s.changed; })());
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
{ const s = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: EX, rent_max: 80000 }, { other_requests: "南向き" }, idx, ON);
  t("書く: desired_area は列挙・other_requests の先頭に元の言い方・後ろに今の行", s.changed && s.to?.split("・").length === 17 && String(s.updates.other_requests).split("\n")[0] === `${AREA_ORIGINAL_NOTE_HEAD}${EX}` && String(s.updates.other_requests).endsWith("南向き"), s.updates);
  t("書く: 駅だけなら area_mode=station・ほかの欄はそのまま", s.updates.area_mode === "station" && s.updates.rent_max === 80000);
  const s2 = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: s.to! }, { other_requests: s.updates.other_requests }, idx, ON);
  t("二度処理しない: 列挙をもう一度通しても変わらない", !s2.changed, s2);
  const n2 = withAreaOriginalNote(String(s.updates.other_requests), EX);
  t("other_requests の1行が二重にならない", n2 === s.updates.other_requests && n2.split("\n").filter((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD)).length === 1); }
{ const s = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: EX, other_requests: "1階不可" }, { other_requests: "古い" }, idx, ON);
  t("書く: updates に other_requests があればそちらを土台に", String(s.updates.other_requests) === `${AREA_ORIGINAL_NOTE_HEAD}${EX}\n1階不可`, s.updates.other_requests); }
{ const s = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "本町、谷町四丁目" }, null, idx, ON);
  t("書く: 読めなかった駅は元の言い方の次の行", String(s.updates.other_requests).split("\n")[1] === "読めなかった駅: 谷町四丁目", s.updates.other_requests); }
// 町か駅か決め待ちの語（12/08 統括役の頼み）: desired_area は書き換えず、other_requests に要確認の1行
{ const s = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "堀江周辺・大国町・桜川" }, { other_requests: "2階以上" }, idx, ON);
  t("町の語: desired_area はそのまま・要確認の1行を足す", s.changed && s.kind === "town_pending" && s.updates.desired_area === "堀江周辺・大国町・桜川" && String(s.updates.other_requests) === `2階以上\n${AREA_TOWN_PENDING_HEAD}堀江` && !("area_mode" in s.updates), s);
  const s2 = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "堀江周辺・大国町・桜川" }, { other_requests: s.updates.other_requests }, idx, ON);
  t("町の語: 二度目は足さない", !s2.changed, s2); }
t("町の語: 大阪市の堀江・新町・島之内を拾い、天満・阿倍野・新町を含む別の語は拾わない", JSON.stringify(areaTownPendingWords("大阪市の堀江・難波・新町あたり、島之内エリア")) === JSON.stringify(["堀江", "新町", "島之内"]) && areaTownPendingWords("天満・阿倍野・今宮新町").length === 0);
t("町の語: 通勤型・駅だけの書き方には付けない", storeDesiredAreaStations<Record<string, unknown>>({ desired_area: EX }, null, idx, ON).kind === "plan" && !storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "なんば周辺" }, null, idx, ON).changed);
// 竹内さんの決め（12/08 午後）: 町の語は近くの駅で探す（AREA_TOWN_STATIONS）・「難波」は南海の難波と地下鉄のなんばの両方
{
  const townSure = ["西長堀", "桜川", "ドーム前千代崎", "西大橋", "四ツ橋", "阿波座", "本町", "長堀橋", "松屋町", "日本橋", "谷町九丁目", "天神橋筋六丁目", "中崎町", "中津"];
  const rows2: StationMapRow[] = [...rows.filter((r) => r.token !== "なんば"), ...townSure.filter((x) => !sure.includes(x)).map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: L })), { token: "なんば", confidence: 90, source: "drift_fix:1208", realpro_lines: L }];
  const idx2 = buildStationTokenIndex(rows2);
  const ON2 = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on" };
  const r = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "南堀江・新町・桜川・西長堀" }, { other_requests: `2階以上\n${AREA_TOWN_PENDING_HEAD}南堀江・新町` }, idx2, ON2);
  t("町→駅: 南堀江・新町を近くの駅に・重ならない・元の言い方は先頭・要確認の1行は外す・駅で探す",
    r.changed && r.updates.desired_area === "桜川・西長堀・西大橋・ドーム前千代崎・四ツ橋・阿波座・本町" && String(r.updates.other_requests) === `${AREA_ORIGINAL_NOTE_HEAD}南堀江・新町・桜川・西長堀\n2階以上` && r.updates.area_mode === "station", r);
  const again = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: String(r.updates.desired_area) }, { other_requests: r.updates.other_requests }, idx2, ON2);
  t("町→駅: 二度処理しない", !again.changed, again);
  t("町→駅: 「本庄西周辺・天六・中津」は周辺の町も駅に", desiredAreaStationsOf("本庄西周辺・天六・中津", idx2, ON2)?.area === "天神橋筋六丁目・中崎町・中津", desiredAreaStationsOf("本庄西周辺・天六・中津", idx2, ON2));
  // 竹内さん 12/09「それでよい」: 瓦屋町（実物 95d81930「瓦屋町周辺」）は 松屋町・長堀橋・谷町九丁目・日本橋（谷町六丁目は入れない）
  { const w = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "瓦屋町周辺" }, { other_requests: "できるだけ綺麗な築年数が浅い物件" }, idx2, ON2); t("町→駅: 瓦屋町周辺は4駅・谷町六丁目は入れない", w.kind === "concrete" && w.updates.desired_area === "松屋町・長堀橋・谷町九丁目・日本橋" && !String(w.updates.desired_area).includes("谷町六丁目"), w.updates); }
  t("町→駅: 区が混ざる時は書かない（要確認のまま）", storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "西区・新町" }, null, idx2, ON2).kind === "town_pending");
  t("町→駅: スイッチ off は今までどおり要確認", storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "南堀江・新町・桜川・西長堀" }, null, idx2, ON).kind === "town_pending");
  t("町→駅: 表の駅が確かでない（表に無い）時は読めなかった駅に出して落とさない", (() => { const x = desiredAreaStationsOf("江戸堀", idx2, ON2); return !!x && x.stations.includes("阿波座") && x.unread.includes("肥後橋"); })(), desiredAreaStationsOf("江戸堀", idx2, ON2));
  t("難波: なんばが確かな行なら両方入れる", desiredAreaStationsOf("難波、日本橋", idx2, ON)?.area === "なんば・難波・日本橋" && desiredAreaStationsOf("なんば", idx2, ON)?.area === "なんば・難波", desiredAreaStationsOf("難波、日本橋", idx2, ON));
  t("難波: なんばが確かでない表では今までどおり難波だけ", desiredAreaStationsOf("なんば、日本橋", buildStationTokenIndex([...rows, { token: "日本橋", confidence: 100, source: "hardcoded", realpro_lines: L }]), ON)?.area === "難波・日本橋");
}
t("townWordStations: 大阪市の堀江・本庄西周辺・ミナミ は駅・表に無い語は null・写しを返す", JSON.stringify(townWordStations("大阪市の堀江")) === JSON.stringify(AREA_TOWN_STATIONS["堀江"].stations) && townWordStations("本庄西周辺")?.[0] === "天神橋筋六丁目" && townWordStations("ミナミ")?.includes("なんば") === true && townWordStations("池田市渋谷") === null && townWordStations("") === null && (() => { const a = townWordStations("堀江")!; a.push("x"); return !AREA_TOWN_STATIONS["堀江"].stations.includes("x"); })());
t("AREA_TOWN_STATIONS: どの町も2〜5駅・根拠あり", Object.values(AREA_TOWN_STATIONS).every((v) => v.stations.length >= 2 && v.stations.length <= 5 && v.why.length > 0));
{ // 12/08 午後: 難波・淡路に印（drift_hold／drift_fix）が付いた途端に「なんば」が JR難波・「淡路」が JR淡路 に寄った → 会社の前置きの無い token を先に
  const r3: StationMapRow[] = [{ token: "難波", confidence: 100, source: "drift_hold:1208", realpro_lines: L }, { token: "JR難波", confidence: 100, source: "hardcoded", realpro_lines: L }, { token: "なんば", confidence: 80, source: "resolve-area-nl", realpro_lines: L },
    { token: "淡路", confidence: 100, source: "drift_fix:1208", realpro_lines: L }, { token: "JR淡路", confidence: 100, source: "hardcoded", realpro_lines: L }];
  const i3 = buildStationTokenIndex(r3);
  t("寄せ: 印の付いた難波・淡路は JR難波・JR淡路 に負けない", stationTokenOf("なんば", i3) === "難波" && stationTokenOf("淡路", i3) === "淡路" && stationTokenOf("JR難波", i3) === "JR難波", [stationTokenOf("なんば", i3), stationTokenOf("淡路", i3)]);
}

// 「〇〇駅周辺」→その駅と隣の駅（竹内さんの決め 12/08 夕・STATION_AROUND_ADJ 既定 off）
{
  const M = "大阪市高速軌道御堂筋線", S = "大阪市高速軌道千日前線", N = "南海電鉄南海本線", K = "近鉄難波・奈良線", J = "関西本線";
  const aRows: StationMapRow[] = [
    { token: "本町", confidence: 100, source: "hardcoded", realpro_lines: [M] },
    { token: "淀屋橋", confidence: 100, source: "hardcoded", realpro_lines: [M] },
    { token: "心斎橋", confidence: 100, source: "hardcoded", realpro_lines: [M] },
    { token: "なんば", confidence: 90, source: "drift_fix:1208", realpro_lines: [M, S] },
    { token: "難波", confidence: 100, source: "hardcoded", realpro_lines: [N] },
    { token: "大国町", confidence: 100, source: "hardcoded", realpro_lines: [M] },
    { token: "桜川", confidence: 100, source: "hardcoded", realpro_lines: [S] },
    { token: "今宮戎", confidence: 100, source: "hardcoded", realpro_lines: [N] },
    { token: "JR難波", confidence: 100, source: "hardcoded", realpro_lines: [J] },
    { token: "今宮", confidence: 100, source: "hardcoded", realpro_lines: ["大阪環状線"] },
    { token: "今里", confidence: 100, source: "hardcoded", realpro_lines: [S] },
    { token: "布施", confidence: 100, source: "hardcoded", realpro_lines: [K] },
    { token: "鶴橋", confidence: 100, source: "hardcoded", realpro_lines: [S, K] },
    { token: "堺市", confidence: 100, source: "hardcoded", realpro_lines: ["阪和線"] },
  ];
  const ai = { ...buildStationTokenIndex(aRows), lineOrder: {
    [M]: ["淀屋橋", "本町", "心斎橋", "なんば", "大国町"], [S]: ["桜川", "なんば", "日本橋", "鶴橋", "今里"], [N]: ["難波", "今宮戎"],
    [K]: ["大阪難波", "鶴橋", "今里", "布施"], [J]: ["JR難波", "今宮"], ["阪和線"]: ["堺市", "三国ヶ丘"],
  } };
  const AON = { DESIRED_AREA_STATIONS_STORE: "on", STATION_AROUND_ADJ: "on" };
  t("周辺: 本町駅付近 → 本町と御堂筋の前後", JSON.stringify(stationAroundStations("本町駅付近", ai)) === JSON.stringify(["本町", "淀屋橋", "心斎橋"]), stationAroundStations("本町駅付近", ai));
  { const r = desiredAreaStationsOf("難波周辺", ai, AON); t("周辺: 難波周辺 → 南海と地下鉄の両方の前後（JR難波の隣の今宮は入れない）", !!r && ["なんば", "難波", "心斎橋", "大国町", "桜川", "日本橋", "今宮戎"].every((x) => r.stations.includes(x) || x === "日本橋") && !r.stations.includes("今宮"), r); }
  { const r = desiredAreaStationsOf("布施周辺", ai, AON); t("周辺: 同じ名前の駅は両方の路線（布施周辺に近鉄の今里＝表の今里）", !!r && r.stations.includes("今里"), r); }
  { const r = desiredAreaStationsOf("今里駅周辺", ai, AON); t("周辺: 今里駅周辺は地下鉄と近鉄の両方の隣（布施も・dd2dab8f）", !!r && ["今里", "鶴橋", "布施"].every((x) => r.stations.includes(x)), r); }
  t("周辺: 堺市周辺（市）は駅にしない", stationAroundStations("堺市周辺", ai) === null);
  t("周辺: 路線の周辺は駅にしない", stationAroundText("御堂筋線付近", ai) === null);
  t("周辺: 駅に当たらない周辺が1つでもあれば書き換えない", stationAroundText("本町付近、ドゥーエ周辺", ai) === null);
  t("周辺: 周辺の無い文は触らない", stationAroundText("本町、心斎橋", ai) === null);
  t("周辺: スイッチ off は今までどおり書き換えない", desiredAreaStationsOf("本町駅付近", ai, ON) === null);
  { const s1 = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "本町駅付近" }, null, ai, AON); const s2 = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: s1.to ?? "" }, { other_requests: s1.updates.other_requests }, ai, AON);
    t("周辺: 書いた後もう一度通しても同じ（元の言い方は other_requests）", s1.changed && s1.to === "本町・淀屋橋・心斎橋" && !s2.changed && String(s1.updates.other_requests).includes("本町駅付近"), { s1, s2 }); }
}

t("スイッチ off は何もしない", !storeDesiredAreaStations<Record<string, unknown>>({ desired_area: EX }, null, idx, {}).changed);
t("desired_area が無い updates は何もしない", !storeDesiredAreaStations<Record<string, unknown>>({ rent_max: 1 }, null, idx, ON).changed);

// 町の表に無い「〇〇町（周辺）」（12/08 夜 統括役の頼み・実物 95d81930「瓦屋町周辺」・AREA_TOWN_UNKNOWN_PENDING 既定 off）
{ const UN = { ...ON, AREA_TOWN_UNKNOWN_PENDING: "on" };
  const s = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "内平野町周辺" }, { other_requests: "できるだけ綺麗な築年数が浅い物件" }, idx, UN);
  t("表に無い町: 要確認の1行を足す・desired_area はそのまま", s.changed && s.kind === "town_pending" && s.updates.desired_area === "内平野町周辺" && String(s.updates.other_requests) === `できるだけ綺麗な築年数が浅い物件\n${AREA_TOWN_PENDING_HEAD}内平野町`, s.updates);
  t("表に無い町: スイッチ off は今までどおり何もしない", !storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "内平野町周辺" }, null, idx, ON).changed);
  t("表に無い町: 駅の町（大国町・弁天町）は拾わない", JSON.stringify(unknownTownWords("大国町・弁天町周辺・内平野町", (w) => !!stationTokenOf(w, idx))) === JSON.stringify(["内平野町"]));
  t("表に無い町: 表にある町（新町）は二重にしない", JSON.stringify(unknownTownWords("新町・内平野町", (w) => !!stationTokenOf(w, idx))) === JSON.stringify(["内平野町"]));
  { const r = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "堀江周辺・内平野町" }, null, idx, UN); t("表に無い町: 表の町と一緒は1行にまとめる", String(r.updates.other_requests) === `${AREA_TOWN_PENDING_HEAD}堀江・内平野町`, r.updates); }
  t("表に無い町: 区・市の語は拾わない", unknownTownWords("中央区・堺市・堺市堺区北瓦町", () => false).length === 0);
  t("表に無い町: 駅だけの列挙は今までどおり書く", storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "本町・心斎橋" }, null, idx, UN).kind === "concrete" || !storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "本町・心斎橋" }, null, idx, UN).changed);
  t("表に無い町: 同じ1行があれば変えない", !storeDesiredAreaStations<Record<string, unknown>>({ desired_area: "内平野町周辺" }, { other_requests: `${AREA_TOWN_PENDING_HEAD}内平野町` }, idx, UN).changed);
}

console.log(`desired-area-stations: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
