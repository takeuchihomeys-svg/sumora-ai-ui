// app/lib/__tests__/search-morning-counts.test.ts — 物件検索の毎朝の3つの数（作業員D・2026-12-08 夜）
//   物件名は本番の拡張の物件・送った物件の実物の書き方（英字名(読み・括弧の閉じ無し・全角の空白）をそのまま使う
import { STAFF_AREA_WIDEN_RE, abandonedOf, auditCount, fewResultsOf, staffAreaWidenOf, auditAreaWidenPairsOf, sentOverlapOf, nameKeys, searchMorningRows, searchMorningLine, type AuditRow, type SentRow, type PickupRow } from "../search-morning-counts";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

const au = (id: number, at: string, count: unknown, o: Partial<AuditRow> = {}): AuditRow => ({ id, created_at: at, status: "finished", trigger: "auto", property_customer_id: "c1", is_wide: false, intended: { station_names: ["本町"] }, result: { property_count: count }, ...o });

// ① 件数
t("件数 数値", auditCount(au(1, "2026-12-07T01:00:00Z", 3)) === 3);
t("件数 文字", auditCount(au(1, "2026-12-07T01:00:00Z", "12")) === 12);
t("件数 count_number に戻る", auditCount({ ...au(1, "x", null), result: { count_number: 0 } }) === 0);
t("件数 読めない", auditCount(au(1, "x", null)) === null);
const f = fewResultsOf([au(1, "a", 0), au(2, "a", 4), au(3, "a", 5), au(4, "a", null), au(5, "a", 0, { status: "failed" })]);
t("終わった検索だけ", f.finished === 4, f);
t("件数の読めた数", f.known === 3, f);
t("5件未満", f.under === 2, f);
t("0件", f.zero === 1 && f.zeroIds[0] === 1, f);
t("件数の字が無い0", f.zeroUnverified === 1, f);
t("字のある0は確か", fewResultsOf([{ ...au(1, "a", 0), result: { property_count: 0, count_text: "0件" } }]).zeroUnverified === 0);
t("result が null", fewResultsOf([{ ...au(1, "a", 0), result: null }]).noResult === 1);

// ② スタッフの文
const w = staffAreaWidenOf([
  { conversation_id: "aaaaaaaa-1", text: "ご希望のエリアでは募集が少ない状況のため、エリアを少し広げてお探し致しました。" },
  { conversation_id: "aaaaaaaa-1", text: "隣接駅まで広げてお探しします" },
  { conversation_id: "bbbbbbbb-2", text: "沿線上でエリアを広げて探しました" },
  { conversation_id: "cccccccc-3", text: "本町駅周辺でお探し致します" },
]);
for (const [x, ok] of [["ご条件エリア俊徳道、長瀬まで広げさせていただき、オススメ出来る", true], ["九条駅周辺にてエリア広げさせていただきました！！", true], ["須磨区全域に広げさせていただき初期費用控えめな", true], ["JR片町線沿線内でエリア広げさせていただきました", true], ["ご条件エリア広げること可能でしたら追加でお部屋", false], ["他沿線も条件に加えるなどの条件を広げていただけましたら", false], ["築10年以内まで広げて、堀江周辺全域からペット飼育", false]] as const) t(`広げの文 ${x.slice(0, 12)}`, STAFF_AREA_WIDEN_RE.test(x) === ok, x);
t("広げた会話の数", w.conversations === 2 && w.messages === 3, w);
// 検索の続き
const pairs = auditAreaWidenPairsOf([
  au(10, "2026-12-07T01:00:00Z", 2, { intended: { station_names: ["本町"] } }),
  au(11, "2026-12-07T02:00:00Z", 30, { trigger: "single", intended: { station_names: ["本町", "堺筋本町"] } }),
  au(12, "2026-12-07T01:00:00Z", 1, { property_customer_id: "c2" }),
  au(13, "2026-12-08T03:00:00Z", 20, { property_customer_id: "c2", is_wide: true }), // 24時間を超える
  au(14, "2026-12-07T01:00:00Z", 8, { property_customer_id: "c3" }),
  au(15, "2026-12-07T02:00:00Z", 20, { property_customer_id: "c3", intended: { station_names: ["本町", "心斎橋"] } }), // 前が5件以上
  au(16, "2026-12-07T01:00:00Z", 0, { property_customer_id: "c4", intended: { station_names: ["本町"] } }),
  au(17, "2026-12-07T01:30:00Z", 0, { property_customer_id: "c4", intended: { station_names: ["梅田"] } }), // 入れ替え（広げではない）
]);
t("続きで広げた組", pairs.pairs === 1 && pairs.ids[0] === 11 && pairs.staff === 1, pairs);

// ③ 重なり
t("鍵 英字(読み 閉じ無し", nameKeys("BENIR MINAMIHORIE(ベニール南堀江").includes(nameKeys("ベニール南堀江")[0]));
t("鍵 全角の空白", nameKeys("CITY　SPIRE幸町")[0] === nameKeys("CITY SPIRE幸町")[0]);
t("鍵 括弧の中", nameKeys("ESTONE HIGASHIOSAKA(エストワン ヒガシオオサカ)").includes(nameKeys("ESTONE HIGASHIOSAKA")[0]));
const sent = (o: Partial<SentRow>): SentRow => ({ property_customer_id: "c1", property_name: null, room_no: null, sent_at: "2026-12-07T05:00:00Z", pickup_id: null, channel: "pickup", delivery: "customer", source: "vision", ...o });
const pk = (o: Partial<PickupRow>): PickupRow => ({ id: 1, property_customer_id: "c1", property_name: null, room_no: null, created_at: "2026-12-06T05:00:00Z", ...o });
const ov = sentOverlapOf([
  sent({ pickup_id: 9, source: "aix:property_send", property_name: "何でも" }),
  sent({ property_name: "ベニール南堀江", room_no: "603" }),
  sent({ property_name: "アルデールトモ北堀江", room_no: "304" }), // 号室違い
  sent({ property_name: "トモ南堀江", room_no: "502" }), // 拡張に無い
  sent({ property_name: "セレニテ難波西アリエ", room_no: "204" }), // 拡張は 0204
  sent({ property_name: "エトワールフィラント", room_no: "107", sent_at: "2026-12-30T05:00:00Z" }), // 14日を超える
  sent({ property_name: "ベニール南堀江", delivery: "staff" }), // 数えない
], [
  pk({ property_name: "BENIR MINAMIHORIE(ベニール南堀江", room_no: "603" }),
  pk({ property_name: "アルデールトモ北堀江", room_no: "303" }),
  pk({ property_name: "セレニテ難波西アリエ", room_no: "0204" }),
  pk({ property_name: "エトワールフィラント", room_no: "0107" }),
  pk({ property_name: "トモ南堀江", room_no: "502", created_at: "2026-12-08T05:00:00Z" }), // 送った後
]);
t("重なり 送った数", ov.sent === 6, ov);
t("重なり 当たり", ov.matched === 3 && ov.byPickupId === 1 && ov.byName === 2, ov);
t("重なり 割合", ov.rate === 0.5, ov);
t("重なり 出所別", ov.bySource["aix:property_send"]?.matched === 1 && ov.bySource.vision?.sent === 5 && ov.bySource.vision?.matched === 2, ov.bySource);
t("重なり 空", sentOverlapOf([], []).rate === null);

// 行と1行
const rows = searchMorningRows({ few: f, widen: w, pairs, overlap: ov });
t("行は4つ・頭は morning_search:（search_% に当たらない）", rows.length === 4 && rows.every((r) => r.metric.startsWith("morning_search:") && !/^search./.test(r.metric)), rows.map((r) => r.metric));
const line = searchMorningLine("2026-12-07", rows) ?? "";
t("1行 5件未満", line.includes("5件未満で終わった検索 2/3（0件 1・うち件数の字が無い0 1・件数の読めない検索 1）"), line);
t("1行 広げ", line.includes("探し直した会話 2（検索の続きで広げた組 1）"), line);
t("1行 重なり", line.includes("拡張が出した物 50%（3/6・画像から読んだ 2/5・AIX で送った 1/1）"), line);
t("1行 行が無い", searchMorningLine("2026-12-07", []) === null);

// ④ 終わらなかった検索（12/09 未明・stalled:realpro:none で steps も filled も空＝入れる前に止まった）
{ const ab = abandonedOf([
    { ...au(20, "a", null), status: "abandoned", cause_key: "stalled:realpro:none", steps: null, filled: null },
    { ...au(21, "a", null), status: "abandoned", cause_key: "stalled:realpro:none", steps: [], filled: {} },
    { ...au(22, "a", null), status: "abandoned", cause_key: "stalled:realpro:fill_progress", steps: [{ s: 1 }], filled: { rent: 1 } },
    au(23, "a", 10),
  ]);
  t("終わらなかった: 割合・数", ab.total === 4 && ab.abandoned === 3 && ab.rate === 0.75, ab);
  t("終わらなかった: 入れる前に止まった", ab.emptyStart === 2, ab);
  t("終わらなかった: 多い順", ab.top[0].cause === "stalled:realpro:none" && ab.top[0].n === 2, ab.top);
  const line2 = searchMorningLine("2026-12-08", searchMorningRows({ few: f, widen: w, pairs, overlap: ov, abandoned: ab })) ?? "";
  t("1行 終わらなかった", line2.includes("終わらなかった検索 75%（3/4・入れる前に止まった 2・多い順 realpro:none 2・realpro:fill_progress 1）"), line2);
  t("行 morning_search:abandoned", searchMorningRows({ few: f, widen: w, pairs, overlap: ov, abandoned: ab })[0].metric === "morning_search:abandoned");
}
console.log(`search-morning-counts: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
