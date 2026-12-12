// app/lib/__tests__/area-range-from-to.test.ts — 「AからBまで」「A〜B」の範囲を駅に読む（作業員S・2026-12-12・竹内さんの答え 案A）
// npx tsx app/lib/__tests__/area-range-from-to.test.ts
// 実物: b375bb14 12/11 20:15（ラベル無しの1行1項目・「入居時期　急ぎ」がエリアに入り「梅田から堀江ぐらいまで」が捨てられた）
import { readAreaFromTo, readAreaRanges, readAreaWardRange, rangeEndOf, transferOneRoute, parallelSections } from "../area-range-from-to";
import { readAreaPhrases } from "../area-phrases";
import { readConditionAnswer, conditionAnswerFields } from "../condition-answer-read";
import { desiredAreaStationsOf, storeDesiredAreaStations } from "../desired-area-stations";
import { narrowsOrRemoves, evidenceMentionsItem } from "../pref-map-write-arbiter";
import { buildStationTokenIndex, type StationMapRow } from "../station-token-index";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const has = (xs: readonly string[] | undefined, ...ys: string[]) => !!xs && ys.every((y) => xs.includes(y));
const none = (xs: readonly string[] | undefined, ...ys: string[]) => !xs || ys.every((y) => !xs.includes(y));

const REAL_B375 = "入居時期　急ぎ\n家賃は15万ぐらい\n1LDK\n築浅\n梅田から堀江ぐらいまでならどこでも\n10分以内\nできるだけ初期費用は安くしたい\n現在、任意整理中なんですがいけますか？";

// ── スイッチ off: 今と同じ（実物は「入居時期・急ぎ」のまま＝直す前の再現）
process.env.AREA_RANGE_FROM_TO = "off";
{
  const a = readConditionAnswer(REAL_B375);
  t("off: 直す前の再現（エリアに入居時期・急ぎ）", a?.desired_area === "入居時期・急ぎ", a);
}

process.env.AREA_RANGE_FROM_TO = "on";
// ── 1. 実物 b375bb14（竹内さんの答え 案A: 御堂筋 梅田〜心斎橋／四つ橋 西梅田〜四ツ橋／堀江の町の表／梅田のまとまり）
{
  const h = readAreaFromTo("梅田から堀江ぐらいまでならどこでも");
  t("実物: 範囲が読める", !!h, h);
  // 竹内さんの答え 12/12「並走する線は両方」: 会話から線が決まらなくても、並んで走る御堂筋と四つ橋は両方（肥後橋も入る）
  t("実物: 案A の駅（御堂筋＋四つ橋＋梅田のまとまり＋堀江の町の表）", has(h?.stations, "梅田", "大阪", "西梅田", "北新地", "淀屋橋", "本町", "心斎橋", "肥後橋", "四ツ橋", "西長堀", "桜川", "西大橋") && h?.sections.length === 2 && h?.lineChoice === "shortest", [h?.stations, h?.sections.map((x) => x.line)]);
  t("実物: 間に無い駅は入れない", none(h?.stations, "なんば", "天王寺", "中津", "京橋", "福島"), h?.stations);
  const a = readConditionAnswer(REAL_B375);
  const f = a ? conditionAnswerFields(a) : null;
  t("実物: 入居時期＝急ぎ", f?.move_in_time === "急ぎ", f);
  t("実物: エリアは範囲の行（入居時期が入らない）", String(f?.desired_area ?? "").startsWith("梅田から堀江") && !/入居|急ぎ/.test(String(f?.desired_area)), f);
  t("実物: 家賃・間取り・徒歩は今のまま", f?.rent_max === 150000 && f?.floor_plan === "1LDK" && f?.walk_minutes === 10, f);
  t("実物: 範囲の行は other に回らない", !/梅田から堀江/.test(String(f?.other_requests ?? "")), f);
}
// ── 2. 作った例（北⇔南・東⇔西・同じ線・違う線・町と駅・遠すぎる・読まない形）
{
  const h = readAreaFromTo("江坂〜本町");
  t("同じ線（北→南）: 御堂筋 江坂〜本町", has(h?.stations, "江坂", "東三国", "新大阪", "西中島南方", "中津", "梅田", "淀屋橋", "本町") && none(h?.stations, "心斎橋", "緑地公園"), h?.stations);
}
{
  const h = readAreaFromTo("京橋から鶴橋あたりまで");
  t("東側（環状線の短い向き）: 京橋〜鶴橋", has(h?.stations, "京橋", "大阪城公園", "森ノ宮", "玉造", "鶴橋") && none(h?.stations, "天満", "福島"), h?.stations);
}
{
  const h = readAreaFromTo("難波から梅田まで");
  t("南→北: 難波〜梅田 は御堂筋の間", has(h?.stations, "なんば", "心斎橋", "本町", "淀屋橋", "梅田"), h?.stations);
}
{
  const h = readAreaFromTo("天満橋から堀江まで");
  t("違う線（乗り換え1回）: 天満橋〜堀江 が読める", !!h && h.sections.length === 2, h?.sections);
  t("違う線: 両端を含む", has(h?.stations, "天満橋") && (h?.stations ?? []).some((s) => ["西長堀", "桜川", "西大橋", "四ツ橋", "心斎橋"].includes(s)), h?.stations);
}
{
  const r = transferOneRoute(["天満橋"], ["桜川"]);
  t("乗り換え1回: 最短の経路を1つ", r.length === 2 && r[0].stations[0] === "天満橋" && r[1].stations[r[1].stations.length - 1] === "桜川", r);
}
{
  const h = readAreaFromTo("新町〜心斎橋");
  t("町と駅: 新町（町の表）〜心斎橋", !!h && h.from.kind === "town" && has(h.stations, "心斎橋", "西長堀"), h);
}
t("遠すぎる範囲（大阪から京都まで）は書かない", readAreaFromTo("大阪から京都まで") === null);
t("区と区（北区から中央区まで）は推測しない", readAreaFromTo("北区から中央区まで") === null);
t("区の端は読まない", rangeEndOf("北区") === null && rangeEndOf("大阪市") === null);
t("通勤の言い方（梅田まで30分）は範囲でない", readAreaFromTo("梅田まで30分") === null);
t("通勤の言い方（本町から電車で20分まで）は範囲でない", readAreaFromTo("本町から電車で20分まで") === null);
t("家から梅田まで20分 は範囲でない", readAreaFromTo("家から梅田まで20分") === null);
t("梅田から近い所 は範囲でない（まで が無い）", readAreaFromTo("梅田から近い所") === null);
t("間取りの範囲 1LDK〜2LDK は読まない", readAreaFromTo("1LDK〜2LDK") === null);
t("家賃の範囲 7万〜9万 は読まない", readAreaFromTo("7万〜9万") === null);
t("本町から3駅以内 は ⑧ の言い方（ここでは読まない）", readAreaFromTo("本町から3駅以内") === null);
t("入居時期 急ぎ は範囲でない", readAreaFromTo("入居時期　急ぎ") === null);
t("同じ語の両端は読まない", readAreaFromTo("梅田〜梅田") === null);

// ── 3. 書く口（desired-area-stations）: 範囲の言い方を駅の token に・元の言い方を desired_area_note にも
{
  const sure = ["梅田", "大阪", "西梅田", "北新地", "淀屋橋", "本町", "心斎橋", "肥後橋", "四ツ橋", "西長堀", "桜川", "西大橋"];
  const rows: StationMapRow[] = sure.map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: ["x線"] }));
  const idx = buildStationTokenIndex(rows);
  const env = { DESIRED_AREA_STATIONS_STORE: "on", AREA_RANGE_FROM_TO: "on" };
  const r = desiredAreaStationsOf("梅田から堀江ぐらいまでならどこでも", idx, env);
  t("書く口: 駅の token の列挙", !!r && has(r.stations, ...sure) && r.wards.length === 0, r);
  const r2 = desiredAreaStationsOf("梅田〜堀江エリア", idx, env);
  t("書く口: LLM の「梅田〜堀江エリア」も同じ駅", !!r2 && r2.stations.length === r?.stations.length, r2);
  const s = storeDesiredAreaStations({ desired_area: "梅田から堀江ぐらいまでならどこでも" } as Record<string, unknown>, null, idx, env);
  t("書く口: desired_area_note に元の言い方・area_mode=station", s.changed && s.updates.desired_area_note === "梅田から堀江ぐらいまでならどこでも" && s.updates.area_mode === "station", s.updates);
  const off = desiredAreaStationsOf("梅田から堀江ぐらいまでならどこでも", idx, { DESIRED_AREA_STATIONS_STORE: "on", AREA_RANGE_FROM_TO: "off" });
  t("書く口 off: 今と同じ（書き換えない）", off === null, off);
}

// ── 4. 関所（pref-map-write-arbiter）: 「梅田〜堀江エリア」の根拠「梅田から堀江ぐらいまで」を当てる・別の欄の語は守らない
{
  t("関所: 範囲の語が根拠の文に当たる", evidenceMentionsItem("desired_area", "梅田〜堀江エリア", REAL_B375));
  const nr = narrowsOrRemoves("desired_area", "入居時期・急ぎ", "梅田〜堀江エリア");
  t("関所: 誤って入った「入居時期・急ぎ」は狭めの相手にしない", nr === null || !nr.narrows, nr);
  const nr2 = narrowsOrRemoves("desired_area", "梅田・難波", "梅田");
  t("関所: 本当のエリアの狭めは今まで通り", !!nr2?.narrows && nr2.lost.includes("難波"), nr2);
}

// ── 5. 60日の物差しで見つけた実物（audit-area-read）
{
  // cd0503c7（11/04）: 区間を並べた書き方。保存は「梅田・難波」だけだった
  const t1 = "江坂〜西田辺 野田阪神〜小路 玉出〜西梅田 田辺〜野江内代 九条〜深江橋 大正〜京橋 動物園前〜天神橋筋六丁目";
  const rs = readAreaRanges(t1);
  t("実物 cd0503c7: 区間を7つとも読む", rs.length === 7, rs.map((r) => r.phrase));
  t("実物 cd0503c7: 御堂筋 江坂〜西田辺 の間（15駅）", has(rs[0]?.stations, "江坂", "中津", "なんば", "天王寺", "昭和町", "西田辺"), rs[0]?.stations);
  // 4ff6fc21（11/08）: 「難波〜本町辺り」。保存は「御堂筋線沿線」（線の全駅）だった
  const r2 = readAreaFromTo("難波〜本町辺り");
  t("実物 4ff6fc21: 難波〜本町 は1本の線の間（Q1）", has(r2?.stations, "なんば", "心斎橋", "本町") && none(r2?.stations, "梅田", "天王寺"), r2?.stations);
  t("遠すぎる: なんばから泉佐野まで（33km）は書かない", readAreaFromTo("なんばから泉佐野まで") === null);
  t("北摂: 梅田から千里中央まで（11.6km）は書く", !!readAreaFromTo("梅田から千里中央まで"));
}
// ── 6. 書く口: 範囲と別の駅が並ぶ文・読めない語が残る文
{
  const sure = ["梅田", "大阪", "西梅田", "北新地", "淀屋橋", "本町", "心斎橋", "肥後橋", "四ツ橋", "西長堀", "桜川", "西大橋", "天王寺", "京橋"];
  const idx = buildStationTokenIndex(sure.map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: ["x線"] })));
  const env = { DESIRED_AREA_STATIONS_STORE: "on", AREA_RANGE_FROM_TO: "on" };
  const r = desiredAreaStationsOf("梅田から堀江まで、天王寺", idx, env);
  t("書く口: 範囲＋別の駅は両方", !!r && has(r.stations, "梅田", "心斎橋", "西長堀", "天王寺"), r);
  const r2 = desiredAreaStationsOf("梅田から堀江まで、ほにゃらら", idx, env);
  t("書く口: 読めない語が残る時は書かない（今までどおり）", r2 === null, r2);
}
// ── 7. 線を前に書いた区間（実物 79f97cea「御堂筋線梅田~大国町までの間」）はその線だけ
{
  const rs = readAreaRanges("御堂筋線梅田~大国町までの間（御堂筋線沿線であれば他の駅でも可）");
  t("線の区間: 御堂筋線だけ（四つ橋線を足さない）", rs.length === 1 && rs[0].sections.length === 1 && /御堂筋/.test(rs[0].sections[0].line) && none(rs[0].stations, "肥後橋", "四ツ橋"), rs.map((r) => [r.phrase, r.sections]));
  t("線の区間: 間の駅", has(rs[0]?.stations, "梅田", "淀屋橋", "本町", "心斎橋", "なんば", "大国町"), rs[0]?.stations);
  t("線の区間: 句に線の名を含める", rs[0]?.phrase.startsWith("御堂筋線梅田"), rs[0]?.phrase);
  t("線の区間: その線に両端が無ければ読まない（谷町線 梅田〜心斎橋）", readAreaRanges("谷町線 梅田〜心斎橋").length === 0);
}

// ── 8. 竹内さんの答え 12/12 Q1: 線が複数の時は全部の和にしない（書いた線 → 会話の線 → 駅の少ない1本）
{
  const r = readAreaFromTo("梅田から天王寺まで");
  t("Q1 既定: 駅の少ない1本", r?.sections.length === 1 && r?.lineChoice === "shortest" && (r?.otherLines?.length ?? 0) >= 1, [r?.sections.map((x) => x.line), r?.otherLines]);
  t("Q1 既定: 27駅にならない", (r?.stations.length ?? 99) <= 13, r?.stations);
  const w = readAreaFromTo("谷町線で梅田から天王寺まで");
  t("Q1 書いた線: 谷町線だけ", w?.sections.length === 1 && /谷町線/.test(w.sections[0].line) && w.lineChoice === "written", w?.sections.map((x) => x.line));
  const c = readAreaFromTo("梅田から天王寺まで", { contextLines: ["JR西日本大阪環状線", "大阪環状線"] });
  t("Q1 会話の線: 通勤先の環状線", c?.lineChoice === "context" && c.sections.every((x) => /環状/.test(x.line)), c?.sections.map((x) => x.line));
  const both = readAreaFromTo("御堂筋線か谷町線で梅田から天王寺まで");
  t("Q1 他の線も範囲と分かる時は足す（御堂筋・谷町）", both?.sections.length === 2 && both.lineChoice === "written", both?.sections.map((x) => x.line));
}
// ── 9. 竹内さんの答え 12/12 Q2: 「AとBの間」も両端を含む間の駅
{
  const r = readAreaFromTo("梅田となんばの間");
  t("Q2 梅田となんばの間＝御堂筋の間の駅", has(r?.stations, "梅田", "淀屋橋", "本町", "心斎橋", "なんば"), r?.stations);
  t("Q2 「梅田となんば」（間が無い）は範囲にしない", readAreaFromTo("梅田となんばで探しています") === null);
  const prev = process.env.AREA_RANGE_FROM_TO; process.env.AREA_RANGE_FROM_TO = "on";
  const plan = readAreaPhrases("北新地と難波の間").find((h) => h.kind === "between");
  if (prev === undefined) delete process.env.AREA_RANGE_FROM_TO; else process.env.AREA_RANGE_FROM_TO = prev;
  const ps = plan?.stations ?? [];
  t("Q2 area-phrases の⑯も間の駅に（on の時）", ps.includes("心斎橋") && ps.includes("本町"), ps);
}
// ── 10. 竹内さんの答え 12/12 Q3: 区が端の範囲は地域（区）で探す
{
  const w = readAreaWardRange("北区から中央区まで");
  t("Q3 北区から中央区まで＝両区", JSON.stringify(w?.display) === JSON.stringify(["北区", "中央区"]), w);
  t("Q3 区は駅の範囲にしない", readAreaFromTo("北区から中央区まで") === null);
  t("Q3 北区〜中央区 も", !!readAreaWardRange("北区〜中央区あたり"));
  t("Q3 区と区の間", !!readAreaWardRange("北区と中央区の間"));
  t("Q3 駅と区が混ざる範囲は読まない（梅田から中央区まで）", readAreaWardRange("梅田から中央区まで") === null && readAreaFromTo("梅田から中央区まで") === null);
  t("Q3 「北区から近い」は範囲にしない", readAreaWardRange("北区から近い所") === null);
  const idx = buildStationTokenIndex(["梅田"].map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: ["x線"] })));
  const s = storeDesiredAreaStations({ desired_area: "北区から中央区までならどこでも" } as Record<string, unknown>, null, idx, { DESIRED_AREA_STATIONS_STORE: "on", AREA_RANGE_FROM_TO: "on" });
  t("Q3 書く口: 北区・中央区・area_mode＝ward・元の言い方は note", s.updates.desired_area === "北区・中央区" && s.updates.area_mode === "ward" && s.updates.desired_area_note === "北区から中央区までならどこでも", s.updates);
  const off = storeDesiredAreaStations({ desired_area: "北区から中央区まで" } as Record<string, unknown>, null, idx, { DESIRED_AREA_STATIONS_STORE: "on", AREA_RANGE_FROM_TO: "off" });
  t("Q3 off は今まで通り（書き換えない）", off.updates.desired_area === "北区から中央区まで", off.updates);
}

// ── 11. 竹内さんの答え 12/12「並走する線は両方」（決定論・駅どうし PARALLEL_KM 以内）
{
  t("並走: 御堂筋 梅田〜心斎橋 と 四つ橋 西梅田〜四ツ橋", parallelSections(["梅田", "淀屋橋", "本町", "心斎橋"], ["西梅田", "肥後橋", "本町", "四ツ橋"]));
  t("並走でない: 御堂筋 と 谷町（梅田〜天王寺）", !parallelSections(["梅田", "淀屋橋", "本町", "心斎橋", "なんば", "大国町", "動物園前", "天王寺"], ["東梅田", "南森町", "天満橋", "谷町四丁目", "谷町六丁目", "谷町九丁目", "四天王寺前夕陽ケ丘", "天王寺"]));
  const u = readAreaFromTo("梅田から天王寺まで");
  t("梅田〜天王寺は1本のまま", u?.sections.length === 1, u?.sections.map((x) => x.line));
  const n = readAreaFromTo("難波〜本町辺り");
  t("難波〜本町: 御堂筋と四つ橋が並走なら両方（四ツ橋も）", n?.sections.length === 2 && has(n?.stations, "なんば", "心斎橋", "本町", "四ツ橋"), [n?.sections.map((x) => x.line), n?.stations]);
  const w = readAreaFromTo("四つ橋線で梅田から本町まで");
  t("書いた線がある時は並走を足さない", w?.sections.length === 1 && /四つ橋/.test(w.sections[0].line), w?.sections.map((x) => x.line));
}

console.log(`area-range-from-to: ${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
