// 拡張が押せなかった駅・直せなかった言葉の根の分け（app/lib/station-miss-learn.ts）
// 実行: npx tsx app/lib/__tests__/station-miss-learn.test.ts（全 PASS で exit 0）
// 材料は本番の search_audit_causes の実物（2026-12-23 に読んだ 162種）と station_map の行の印（source）
import {
  parseCauseKey, isNotPlaceWord, isLineWord, linesDisjoint, lineIn, oneCharSwap, rootOf, stationMapServable, stationMapRowsToServe, closeByLaterPress,
  aliasCandidatesOf, summarizeRoots, versionCmp, OUT_OF_AREA_RE, MISS_ROOT_DECISIONS, MISS_ROOT_LABEL, kanjiTypoSwap, type MissFeatures, type ClassifiedCause,
} from "../station-miss-learn";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const F = (o: Partial<MissFeatures>): MissFeatures => ({
  kind: "station_missing", site: "realpro", name: "x", line: null, isStation: true, canonical: "x", ourLines: ["L"], graphLines: ["L"],
  townWord: false, readsNow: false, typo: false, outOfArea: false, ...o,
});

// ── 鍵の分け ──
{
  const a = parseCauseKey("station_missing:itandi:高速電気軌道第1号線(大阪メトロ御堂筋線):我孫子");
  ok("ITANDI の駅の鍵は路線と駅に分かれる", a.kind === "station_missing" && a.site === "itandi" && a.line === "高速電気軌道第1号線(大阪メトロ御堂筋線)" && a.name === "我孫子", a);
  const b = parseCauseKey("station_missing:realpro:-:公園東口");
  ok("リアプロの駅の鍵は路線なし（-）", b.line === null && b.name === "公園東口" && b.site === "realpro", b);
  const c = parseCauseKey("area_unresolved:realpro:特に決めてません");
  ok("言葉の鍵", c.kind === "area_unresolved" && c.name === "特に決めてません", c);
  ok("路線の鍵", parseCauseKey("route_missing:itandi:JR大阪環状線").name === "JR大阪環状線");
  ok("知らない鍵は kind=null", parseCauseKey("stalled:realpro:x").kind === null);
}

// ── 言葉の形（本番で落ちた実物） ──
for (const w of ["特に決めてません", "入居時期", "急ぎ", "商店街", "チカであれば問わない", "Googleマップで示した地図の左側", "梅田まで電車でで行ける距離", "本町から3以内", "なんば自転車で", "ら近い方", "ら1", "すい所", "すい", "梅田に出", "ら車で30分ぐらいの距離ならどこでも", "メゾンボヌール"]) {
  ok(`場所でない言葉: ${w}`, isNotPlaceWord(w));
}
for (const w of ["堀江", "本庄西", "柏里", "公園東口", "谷町九丁目", "東灘区", "御堂筋線沿い", "ミナミ", "谷九", "もず", "本町辺り", "大阪市内難波より"]) {
  ok(`場所の言葉（場所でないにしない）: ${w}`, !isNotPlaceWord(w));
}
ok("路線の名前", isLineWord("御堂筋線沿い") && isLineWord("南海高野線") && isLineWord("大阪メトロ中央線") && isLineWord("御堂筋線の") && !isLineWord("御堂筋") && !isLineWord("天満"));
ok("対象の地域の外（名古屋）", OUT_OF_AREA_RE.test("名古屋市天白区") && OUT_OF_AREA_RE.test("守山区") && OUT_OF_AREA_RE.test("長久手市") && !OUT_OF_AREA_RE.test("北区") && !OUT_OF_AREA_RE.test("東灘区"));

// ── 路線の比べ ──
ok("公園東口: 自分の表（モノレール本線）と路線図（彩都線）が重ならない", linesDisjoint(["大阪モノレール本線"], ["大阪モノレール彩都線"]));
ok("小路: 今里筋線と千日前線は重ならない", linesDisjoint(["大阪市高速軌道今里筋線"], ["大阪市高速軌道千日前線"]));
ok("塚本: JR神戸線＝東海道本線（愛称を寄せる）", !linesDisjoint(["東海道本線"], ["JR神戸線"]));
ok("自分の表が空は重ならない（東寝屋川）", linesDisjoint([], ["片町線"]));
ok("路線図に無い駅は判断しない", !linesDisjoint(["X"], []));
ok("lineIn は愛称を寄せる", lineIn("JR宝塚線", ["福知山線"]) && !lineIn("近鉄大阪線", ["おおさか東線"]));
ok("1字違い: 鴨野⇔鴫野・香花園⇔香櫨園", oneCharSwap("鴨野", "鴫野") && oneCharSwap("香花園", "香櫨園"));
ok("1字違いにしない: 略称・ひらがな・同じ", !oneCharSwap("天六", "天神橋筋六丁目") && !oneCharSwap("あびこ", "我孫子") && !oneCharSwap("十三", "十三"));

// ── 根（実物の形） ──
const R = (o: Partial<MissFeatures>) => rootOf(F(o));
ok("all は場所が1つも入っていない", R({ kind: "area_unresolved", name: "all" }).root === "no_place");
ok("特に決めてません は場所でない", R({ kind: "area_unresolved", name: "特に決めてません", isStation: false }).root === "not_place");
ok("リアプロで押そうとした「すい所」も場所でない", R({ name: "すい所", isStation: false, ourLines: [], graphLines: [] }).root === "not_place");
ok("路線名が今の表に無い＝古い名前（直っている）", R({ kind: "route_missing", name: "JR大阪環状線", lineNameGone: true }).root === "reads_now");
ok("今も出す路線名が無かった＝開き方（迷う）", (() => { const v = R({ kind: "route_missing", name: "JR東西線", lineNameGone: false }); return v.root === "route_open" && !v.sure; })());
ok("自分の表の誤字（鴨野）", R({ name: "鴨野", canonical: "鴫野", typo: true }).root === "our_typo");
ok("略称（天六）は誤字にしない・今の表で直せるが迷う", (() => { const v = R({ kind: "area_unresolved", name: "天六", resolvesNow: true }); return v.root === "reads_now" && !v.sure; })());
ok("略称で直せない（ミナミ）は場所の言葉", R({ kind: "area_unresolved", name: "ミナミ", isStation: false, resolvesNow: false }).root === "place_word");
ok("町の名前（堀江）は場所の言葉", R({ name: "堀江", isStation: false, townWord: true, ourLines: [], graphLines: [] }).root === "place_word");
ok("路線の名前（南海高野線）は場所の言葉", R({ kind: "area_unresolved", name: "南海高野線", isStation: false }).root === "place_word");
ok("向きの言葉（大阪市内難波より）は場所の言葉", R({ kind: "area_unresolved", name: "大阪市内難波より", isStation: false }).root === "place_word");
ok("名古屋の区は対象外", R({ kind: "area_unresolved", name: "守山区", isStation: false, outOfArea: true }).root === "off_area");
ok("名古屋の区は今の表に行があっても対象外（昭和区→御堂筋線の学んだ行は誤り）", R({ kind: "area_unresolved", name: "昭和区", isStation: false, outOfArea: true, resolvesNow: true }).root === "off_area");
ok("表に無い区（東灘区）は迷う場所の言葉", (() => { const v = R({ kind: "area_unresolved", name: "東灘区", isStation: false }); return v.root === "place_word" && !v.sure; })());
ok("区の略（生野）は場所の言葉", R({ kind: "area_unresolved", name: "生野", isStation: false, wardShort: true }).root === "place_word");
ok("路線図に無い駅らしい名前（円町）は迷う対象外", (() => { const v = R({ name: "円町", isStation: false, ourLines: [], graphLines: [] }); return v.root === "off_area" && !v.sure; })());
// 2026-12-26 W2（#1445・竹内さんの決め 12/26 KB a56c86d6・問い 461b7e11）: 大阪の外と読めた語（特徴 outsideOsaka）は確かな対象外（毎朝 ignored）
ok("大阪の外と読めた語（東灘区・円町・京都市内）は確かな対象外", ["東灘区", "円町", "京都市内"].every((name) => { const v = R({ kind: "area_unresolved", name, isStation: false, outsideOsaka: "読み" }); return v.root === "off_area" && v.sure && v.why.includes("a56c86d6"); }));
ok("大阪の外の読みがあっても路線の名前は場所の言葉（JR京都線）", R({ kind: "area_unresolved", name: "JR京都線", isStation: false, outsideOsaka: "誤った読み" }).root === "place_word");
ok("大阪の外の読みがあっても場所でない言葉が先（京都まで電車で）", R({ kind: "area_unresolved", name: "京都まで電車で", isStation: false, outsideOsaka: "誤った読み" }).root === "not_place");
ok("言葉が今の表で直せる（蒲生4丁目）は直っている", R({ kind: "area_unresolved", name: "蒲生4丁目", resolvesNow: true }).root === "reads_now");
ok("駅の言葉で自分の表に路線が無い（東寝屋川）", R({ kind: "area_unresolved", name: "東寝屋川", resolvesNow: false, ourLines: [], graphLines: ["片町線"] }).root === "line_master");
ok("言葉の別名（恵比須町）は読みの側の読み替え", R({ kind: "area_unresolved", name: "恵比須町", isStation: false, readingAlias: true }).root === "alias_needed");
ok("公園東口: 自分の表の路線が違う", R({ name: "公園東口", ourLines: ["大阪モノレール本線"], graphLines: ["大阪モノレール彩都線"] }).root === "line_master");
ok("ITANDI 寺田町を南港ポートタウン線で＝古い版の選び方（今の表は環状線で合っている）",
  R({ site: "itandi", name: "寺田町", line: "南港ポートタウン線", ourLines: ["大阪環状線"], graphLines: ["大阪環状線"] }).root === "reads_now");
ok("ITANDI 押そうとした路線も今の表も違う＝表の路線", R({ site: "itandi", name: "公園東口", line: "大阪モノレール本線", ourLines: ["大阪モノレール本線"], graphLines: ["大阪モノレール彩都線"] }).root === "line_master");
ok("字の形の違い（谷町9丁目）は直っている", R({ name: "谷町9丁目", readsNow: true, notation: true }).root === "reads_now");
ok("同じ回に3駅以上（12/16 の北浜・十三…）は路線の開き方", R({ name: "十三", batchMiss: 8 }).root === "route_open" && R({ name: "十三", batchMiss: 8 }).sure);
ok("字の形の違いは同じ回でも読み替えの根（JR淡路）", R({ name: "JR淡路", readsNow: true, notation: true, batchMiss: 9 }).root === "reads_now");
ok("別名の表だけで当たる駅も同じ回なら開き方（ITANDI 北浜）", R({ site: "itandi", name: "北浜", readsNow: true, notation: false, batchMiss: 8, line: "堺筋線", ourLines: ["堺筋線"], graphLines: ["堺筋線"] }).root === "route_open");
ok("別の字がありうる駅（ITANDI 我孫子→あびこ）は迷う読み替え", (() => { const v = R({ site: "itandi", name: "我孫子", altNames: ["あびこ"], line: "御堂筋線", ourLines: ["御堂筋線"], graphLines: ["御堂筋線"] }); return v.root === "alias_needed" && !v.sure; })());
ok("画面の駅並びが別の路線＝開き方（確か）", (() => { const v = R({ name: "今宮戎", otherListShown: true }); return v.root === "route_open" && v.sure; })());
ok("何も分からない駅は開き方（迷う）", (() => { const v = R({ name: "今宮戎" }); return v.root === "route_open" && !v.sure; })());

// ── 配る口の守り ──
ok("否定の控え・町・誤字・駅でない語は配らない",
  !stationMapServable({ source: "unknown" }) && !stationMapServable({ source: "town:大阪市西区" }) && !stationMapServable({ source: "typo:鴫野" }) && !stationMapServable({ source: "not_station" }));
ok("駅の行は配る（hardcoded・manual・line_stations:1208・drift_fix:1208・web_search・source なし）",
  ["hardcoded", "manual", "line_stations:1208", "drift_fix:1208", "web_search", "deepseek_nearby", null].every((s) => stationMapServable({ source: s })));

// ── 後で押せたら閉じる ──
{
  const key = (n: string) => n.replace(/9/g, "九").replace(/^JR/, "");
  const presses = [
    { at: "2026-12-22T23:41:00Z", site: "realpro", ext_version: "2.8.380", run_id: "sa_a", pressed: ["阿波座", "谷町九丁目"] },
    { at: "2026-12-16T13:24:00Z", site: "realpro", ext_version: "2.8.371", run_id: "sa_b", pressed: ["四ツ橋"] },
    { at: "2026-12-20T00:00:00Z", site: "itandi", ext_version: "2.8.379", run_id: "sa_c", pressed: ["北浜"] },
  ];
  const c1 = closeByLaterPress({ cause_key: "station_missing:realpro:-:谷町9丁目", last_seen: "2026-10-15T00:00:00Z", status: "open" }, presses, key);
  ok("後で押せた駅は閉じる（版は押せた回の版）", c1?.fixed_in_version === "2.8.380" && c1?.run_id === "sa_a", c1);
  ok("最後に出た後でないと閉じない", closeByLaterPress({ cause_key: "station_missing:realpro:-:四ツ橋", last_seen: "2026-12-16T13:30:00Z", status: "open" }, presses, key) === null);
  ok("別のサイトで押せても閉じない", closeByLaterPress({ cause_key: "station_missing:realpro:-:北浜", last_seen: "2026-12-01T00:00:00Z", status: "open" }, presses, key) === null);
  ok("閉じた行・言葉の行は触らない", closeByLaterPress({ cause_key: "station_missing:realpro:-:阿波座", last_seen: "2026-12-01T00:00:00Z", status: "fixed" }, presses, key) === null
    && closeByLaterPress({ cause_key: "area_unresolved:realpro:阿波座", last_seen: "2026-12-01T00:00:00Z", status: "open" }, presses, key) === null);
  ok("今の読み替え（別名）でも閉じる", closeByLaterPress({ cause_key: "station_missing:realpro:-:恵比須町", last_seen: "2026-09-30T00:00:00Z", status: "open" },
    [{ at: "2026-12-01T00:00:00Z", site: "realpro", ext_version: "2.8.340", run_id: "sa_d", pressed: ["恵美須町"] }], (n) => n, () => ["恵美須町"])?.run_id === "sa_d");
}

// ── 読み替えの候補 ──
{
  const canon = (n: string) => ({ 香花園: "香櫨園", 香櫨園: "香櫨園", 塚本: "塚本", 塚口: "塚口" } as Record<string, string>)[n] ?? "";
  const a = aliasCandidatesOf("香花園", ["香櫨園", "打出", "芦屋"], (n) => n, canon);
  ok("正式名が同じ札が1つだけなら確か", a.sure === "香櫨園", a);
  const b = aliasCandidatesOf("塚本", ["塚口", "岡本", "山本"], (n) => n, canon);
  ok("1字違いでも正式名が違う札は確かにしない（塚本→塚口）", b.sure === null && b.candidates.includes("塚口"), b);
}

// ── まとめ・版 ──
{
  const rows: ClassifiedCause[] = [
    { cause_key: "a", count_total: 5, count_7d: 1, parsed: { kind: "station_missing", site: "realpro", line: null, name: "今宮戎" }, verdict: { root: "route_open", why: "", sure: true } },
    { cause_key: "b", count_total: 2, count_7d: 0, parsed: { kind: "station_missing", site: "realpro", line: null, name: "十三" }, verdict: { root: "route_open", why: "", sure: false } },
    { cause_key: "c", count_total: 19, count_7d: 6, parsed: { kind: "area_unresolved", site: "realpro", line: null, name: "all" }, verdict: { root: "no_place", why: "", sure: true } },
  ];
  const s = summarizeRoots(rows);
  ok("根×サイトの数（回数の多い順・迷う数）", s[0].root === "no_place" && s[1].kinds === 2 && s[1].times === 7 && s[1].times7d === 1 && s[1].unsure === 1, s);
  ok("版の大小", versionCmp("2.8.380", "2.8.99") > 0 && versionCmp("2.5.93", "2.8.1") < 0 && versionCmp("2.8.3", "2.8.3") === 0);
}

// 配る口（GET /api/station-map）: 既定 off は今まで通り全部・on で配らない行を外して数を出す・配線（route が段で読む）
{
  const rows = [
    { token: "梅田", source: "hardcoded" }, { token: "特に決めてません", source: "unknown" }, { token: "堀江", source: "town:大阪市西区" },
    { token: "鴨野", source: "typo:鴫野" }, { token: "茨城", source: "not_station" }, { token: "小路", source: "line_stations:1208" }, { token: "新駅", source: null },
  ];
  const offR = stationMapRowsToServe(rows, false);
  ok("配る口 off: 全部そのまま・held_back なし（今まで通り）", offR.stations.length === 7 && offR.stations === rows && offR.held_back === undefined);
  const onR = stationMapRowsToServe(rows, true);
  ok("配る口 on: 否定の控え・町・誤字・駅でない語を外す", onR.stations.map((r) => r.token).join() === "梅田,小路,新駅" && onR.held_back === 4, onR);
  ok("配る口 on: 空の表でも落ちない", stationMapRowsToServe([], true).stations.length === 0 && stationMapRowsToServe([], true).held_back === 0);
  const route = readFileSync(join(__dirname, "../../api/station-map/route.ts"), "utf8");
  ok("配線: GET が stationMapRowsToServe を段のスイッチで呼ぶ", route.includes("stationMapRowsToServe(data ?? [], stagedOn(\"STATION_MAP_SERVE_STATIONS_ONLY\"))"));
  // 2026-12-23 統括役（W1 の見つけ）: 入れ物の外で読むと冷えた実体では表の all が効かない→段の表を読んで入れ物に入ってから段を読む
  const getBody = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  const enterAt = getBody.indexOf("enterSwitchStage(ctx)"), readAt = getBody.indexOf("stagedOn(\"STATION_MAP_SERVE_STATIONS_ONLY\")");
  ok("配線: GET は段の表を読んで入れ物に入ってから段を読む", getBody.includes("loadSwitchStageCtx(null)") && enterAt >= 0 && readAt > enterAt, { enterAt, readAt });
  const reg = readFileSync(join(__dirname, "../switch-stage.ts"), "utf8");
  ok("名簿: STATION_MAP_SERVE_STATIONS_ONLY は既定 off で1本だけ", (reg.match(/name: "STATION_MAP_SERVE_STATIONS_ONLY", defaultStage: \{ kind: "off" \}/g) ?? []).length === 1);
}
// 根ごとの竹内さんの決め（W1 の指摘の帳面の検索・地図の行と突き合わせ）: 全部の根に枠がある・id の形・P0 の場所の決めが「場所なし」に付く
{
  const roots = Object.keys(MISS_ROOT_LABEL);
  ok("決め: 根の数だけ枠がある", roots.every((r) => Array.isArray((MISS_ROOT_DECISIONS as Record<string, unknown>)[r])) && Object.keys(MISS_ROOT_DECISIONS).length === roots.length);
  const all = Object.values(MISS_ROOT_DECISIONS).flat();
  ok("決め: KB は頭8字の16進・帳面の id は正の数・決めの文がある", all.length > 0 && all.every((d) => /^[0-9a-f]{8}$/.test(d.kb) && Number.isInteger(d.pointer) && d.pointer > 0 && d.rule.length > 4));
  ok("決め: 場所なしの根に P0 8f9ced5b（地域か駅を入れてから検索）・場所でない言葉に 86b931a5（非地名だけは飛ばす）",
    MISS_ROOT_DECISIONS.no_place.some((d) => d.kb === "8f9ced5b") && MISS_ROOT_DECISIONS.not_place.some((d) => d.kb === "86b931a5"));
}
// 2026-12-26 W2（#1445・KB b7a0c71e）: 漢字1字違いだけを誤字にする（12/26 の dry で 中埠頭→中ふ頭・八戸の里→八戸ノ里 が誤字に入った）
{
  ok("誤字: 漢字1字違い（鴨野→鴫野・香花園→香櫨園）", kanjiTypoSwap("鴨野", "鴫野") && kanjiTypoSwap("香花園", "香櫨園"));
  ok("誤字でない: 漢字とかな（中埠頭→中ふ頭）・の/ノ（八戸の里→八戸ノ里）", !kanjiTypoSwap("中埠頭", "中ふ頭") && !kanjiTypoSwap("八戸の里", "八戸ノ里"));
  ok("誤字でない: 旧字・異体字（四條畷→四条畷・﨑→崎）", !kanjiTypoSwap("四條畷", "四条畷") && !kanjiTypoSwap("尼﨑", "尼崎"));
  ok("誤字でない: 同じ字・長さが違う", !kanjiTypoSwap("鴫野", "鴫野") && !kanjiTypoSwap("鴫野", "鴫野駅"));
}
// 拡張の組み込みの表の路線が路線図と重ならない駅（小路・公園東口＝12/23 の頼み書き 14章⑥）は line_master（DB を直しても area_plan の無い回に効かない）
{
  const v = rootOf(F({ name: "小路", canonical: "小路", ourLines: ["大阪市高速軌道千日前線"], graphLines: ["大阪市高速軌道千日前線"], codeLines: ["大阪市高速軌道今里筋線"] }));
  ok("拡張の表が古い駅は line_master（確か）", v.root === "line_master" && v.sure === true && /組み込みの表/.test(v.why), v);
  const same = rootOf(F({ name: "梅田", canonical: "梅田", ourLines: ["L"], graphLines: ["L"], codeLines: ["L"] }));
  ok("拡張の表が路線図と重なる駅は line_master にしない", same.root !== "line_master" || !/組み込みの表/.test(same.why), same);
  const alias = rootOf(F({ name: "天六", canonical: "天神橋筋六丁目", ourLines: ["L"], graphLines: ["L"], codeLines: ["X"] }));
  ok("読みの寄せ（字が違う駅）は拡張の表の根にしない", !/組み込みの表/.test(alias.why), alias);
}

console.log(`station-miss-learn: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
