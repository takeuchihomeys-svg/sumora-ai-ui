// npx tsx app/lib/__tests__/condition-tiers.test.ts
// 2026-12-02 作業員D: 物件出しの条件の段（竹内さんの決め 12/02 昼: 第一 1DK／第二 1K で洋室5帖以上・京橋に行きやすい＝電車15分・東淀川なども＝和集合・
//   家賃・築・徒歩の小さな差は広げて検索で拾う＝段に分けない）
import { buildConditionTiers, clausesOf, strengthOf, readFloorPlan, readRent, readOther, tiersOf, wideAddedPlans, conditionTiersLine } from "../condition-tiers";
import { analyzeSumoraForm } from "../condition-format";
import { customerAreaPlan, additiveConcrete, parseAreaWant } from "../area-want";
import { readAreaPhrases } from "../area-phrases";

let ok = 0, ng = 0;
const t = (name: string, cond: boolean, detail?: unknown) => { if (cond) { ok++; console.log(`  OK  ${name}`); } else { ng++; console.log(`  NG  ${name}`, detail ?? ""); } };
const ON = { PROPERTY_CONDITION_TIERS: "on" };

console.log("■ 実例（ギガ賃貸のお客様・名前は伏せる・12/02 竹内さんのスクショ）");
const FORM = [
  "①【ご入居の時期】⇒12月下旬〜1月1週目",
  "②【ご希望の家賃（◯万円〜◯万円）】⇒6万円台前半",
  "③【希望の広さ・間取り】⇒1dkあれば嬉しいが1k5など、8畳あれば助かる",
  "④【希望築年数】⇒15年未満",
  "⑤【ご希望のエリア・駅名】⇒京橋行きやすいエリア、東淀川なども",
  "⑥【ご希望の駅徒歩分数】⇒特になし",
  "⑦【初期費用の限度額】⇒14万くらい",
  "⑧【その他ご要望あれば】⇒風呂トイレ別・和室NG・2階以上",
].join("\n");
const form = analyzeSumoraForm(FORM);
t("フォームの答えを項目ごとに読む（間取り・エリアが元の言葉のまま）", form.values.floor_plan === "1dkあれば嬉しいが1k5など、8畳あれば助かる" && form.values.area === "京橋行きやすいエリア、東淀川なども", form.values);
const ct = buildConditionTiers({ form: form.values, env: ON })!;
t("段は2つ", ct.tiers.length === 2, ct.tiers);
t("第一の段: 1DK", JSON.stringify(ct.tiers[0].floor_plans) === JSON.stringify(["1DK"]), ct.tiers[0]);
t("第一の段の広さは下限にしない（「8畳あれば助かる」はあれば良い）", ct.tiers[0].room_jo_min === null, ct.tiers[0]);
t("第二の段: 1K・洋室5帖以上（竹内さんの決め）", JSON.stringify(ct.tiers[1].floor_plans) === JSON.stringify(["1K"]) && ct.tiers[1].room_jo_min === 5, ct.tiers[1]);
t("第二の段で替えたのは間取りと広さだけ", JSON.stringify(ct.tiers[1].changed) === JSON.stringify(["floor_plan", "floor_area"]), ct.tiers[1].changed);
t("家賃は段で変えない（6万円台前半＝〜6.3万・広げて検索で拾う）", ct.tiers[0].rent_max === 63000 && ct.tiers[1].rent_max === 63000, ct.tiers);
t("エリア: 京橋に電車15分・乗り換えなし＋東淀川区（和集合）", !!ct.area?.plan && ct.area.plan.rule.minutes === 15 && ct.area.plan.rule.maxTransfers === 0 && (ct.area.plan.extra?.wards ?? []).includes("大阪市東淀川区"), ct.area?.plan?.summary);
t("エリアの駅に京橋の駅と東淀川区の駅（淡路・上新庄）が入る", !!ct.area?.plan && ["京橋", "大阪城公園", "淡路", "上新庄"].every((s) => ct.area!.plan!.stations.some((x) => x.station === s)), ct.area?.plan?.stations.map((s) => s.station));
t("東淀川は第一と並び（parallel）", ct.parts.some((p) => p.item === "area" && p.parallel && p.strength === "first"));
t("和室NG は NG・2階以上は階の下限", ct.parts.some((p) => p.item === "equipment" && p.strength === "ng" && /和室/.test(p.text)) && ct.parts.some((p) => p.item === "floor_level" && p.norm?.floorMin === 2));
t("初期費用 14万・築15年", ct.parts.some((p) => p.item === "initial_cost" && p.norm?.yenMax === 140000) && ct.parts.some((p) => p.item === "building_age" && p.norm?.years === 15));
t("検索し直しの線は5件", ct.retry.minResults === 5);
t("1行（ブレイン・画面）", /第一: 1DK.*第二: 1K・洋室5帖以上/.test(conditionTiersLine(ct)), conditionTiersLine(ct));
t("スイッチ off ではエリアの和集合を作らない（今まで通り）", buildConditionTiers({ form: form.values, env: {} })!.area?.plan === null);

console.log("■ 希望の強さの言葉の表");
t("逆接で節を分ける", JSON.stringify(clausesOf("1dkあれば嬉しいが1k5など、8畳あれば助かる")) === JSON.stringify(["1dkあれば嬉しい", "1k5など", "8畳あれば助かる"]), clausesOf("1dkあれば嬉しいが1k5など、8畳あれば助かる"));
t("「あれば嬉しい」は第一", strengthOf("1dkあれば嬉しい")?.strength === "first");
t("「〜など」「でも可」「妥協」「最悪」は第二", ["1k5など", "1Kでも可", "妥協して1K", "最悪1K"].every((c) => strengthOf(c)?.strength === "second"));
t("「絶対」「必須」は必須", ["オートロック絶対", "バストイレ別必須"].every((c) => strengthOf(c)?.strength === "must"));
t("「NG」「嫌」「避けたい」は NG", ["和室NG", "1階は嫌", "線路沿いは避けたい"].every((c) => strengthOf(c)?.strength === "ng"));
t("決めつけられない言い方は要確認", ["1Kかも", "どちらでも", "相談したい"].every((c) => strengthOf(c)?.strength === "unsure"));
t("強さの言葉が無ければ null（呼ぶ側で第一）", strengthOf("1LDK") === null);

console.log("■ 間取り・広さ");
const fp = readFloorPlan("1LDK希望、2DKでも可");
t("1LDK 第一・2DK 第二", fp.parts.some((p) => p.norm?.plans?.[0] === "1LDK" && p.strength === "first") && fp.parts.some((p) => p.norm?.plans?.[0] === "2DK" && p.strength === "second"), fp.parts);
t("1LDK 第一・1DK 第二は広げて検索が足す（段に分けない）", tiersOf(readFloorPlan("1LDKが理想、1DKでも可").parts).length === 1 && JSON.stringify(wideAddedPlans(["1LDK"])) === JSON.stringify(["1DK"]));
t("1LDK 第一・1K 第二は段に分ける", tiersOf(readFloorPlan("1LDKが理想、1Kでも可").parts).length === 2);
t("広さだけの第二（「1K、狭くても18㎡なら可」）も段にする", (() => { const ts = tiersOf(readFloorPlan("1K、狭くても18㎡なら可").parts); return ts.length === 2 && ts[1].floor_area_min === 18; })());

console.log("■ 家賃（広げて検索で拾う）");
const rr = buildConditionTiers({ form: { rent: "6万前半、6.5万まででも可", floor_plan: "1K" } })!;
t("家賃の第二は第一に寄せる（広げて検索で拾う）・段は1つ", rr.tiers.length === 1 && rr.parts.filter((p) => p.item === "rent").every((p) => p.strength === "first") && rr.parts.some((p) => p.item === "rent" && /6\.5万/.test(p.text) && /広げて検索で拾う/.test(p.why)), rr.parts);
t("6万円台前半 → 6万〜6.3万", (() => { const r = readRent("6万円台前半").parts[0]; return r?.norm?.yenMin === 60000 && r?.norm?.yenMax === 63000; })());

console.log("■ エリア（area-want の和集合・10/02 の「広げない」の線は逆向きで守る）");
t("「〜なども」は足す言い方", !!additiveConcrete(parseAreaWant("京橋行きやすいエリア、東淀川なども")));
t("「〜や〜も」も足す", !!customerAreaPlan("京橋行きやすいエリア、東淀川や淡路も", null, ON)?.extra);
t("「区も」も足す", !!customerAreaPlan("京橋行きやすいエリア、東淀川区も", null, ON)?.extra);
t("足す言い方が無い（「・東淀川」）は今まで通り作らない", customerAreaPlan("京橋行きやすいエリア・東淀川", null, ON) === null);
t("住む駅が先にある人（凛さん）は今まで通り作らない", customerAreaPlan("弁天町駅、森ノ宮駅、大国町駅（本町駅と京都に行きやすいところ）", null, ON) === null);
t("みくさん（「梅田まで電車1本・大阪市都島区・大阪市福島区」）は今まで通り作らない", customerAreaPlan("梅田まで電車1本・大阪市都島区・大阪市福島区", null, ON) === null);
t("スイッチ off は今まで通り（作らない）", customerAreaPlan("京橋行きやすいエリア、東淀川なども", null, {}) === null);

console.log("■ 列だけの時（フォームが無い）");
const col = buildConditionTiers({ columns: { floor_plan: "1DK希望（1Kでも8畳あれば可）", desired_area: "京橋行きやすいエリア・東淀川", rent_max: 63000 }, env: ON })!;
t("列から: 第一 1DK・第二 1K", col.source === "columns" && col.tiers.length === 2 && col.tiers[1].floor_plans[0] === "1K", col.tiers);

console.log("■ 竹内さんの決め 12/02 昼（memory 29〜31）");
t("④「最大で1LDK」は 1K〜1LDK（第一の並び）", JSON.stringify(buildConditionTiers({ form: { floor_plan: "最大で1LDK" } })!.tiers[0].floor_plans) === JSON.stringify(["1K", "1DK", "1LDK"]));
t("並べた間取り（「1LDK、2DK」）は両方第一（逆接ではない）", JSON.stringify(buildConditionTiers({ form: { floor_plan: "1LDK、2DK" } })!.tiers[0].floor_plans) === JSON.stringify(["1LDK", "2DK"]));
{
  const bike = buildConditionTiers({ form: { area: "天満橋から自転車で15分" } })!;
  const h = bike.area?.phrases[0];
  t("⑥「自転車で15分」は約3km の内の駅", !!h && h.kind === "bike" && /約3km/.test(h.why) && h.stations.includes("天満橋") && h.stations.includes("北浜") && !h.stations.includes("天王寺") && !h.stations.includes("新大阪"), h);
  const car = buildConditionTiers({ form: { area: "梅田から車で30〜40分圏内" } })!;
  const hc = car.area?.phrases[0];
  t("⑦「車で30〜40分圏内」は区・市の一覧（40分×0.4km）", !!hc && hc.kind === "car" && hc.wards.includes("大阪市北区") && hc.wards.includes("豊中市") && !hc.wards.includes("岸和田市"), hc?.wards);
}
t("⑨ エリアの指定なしは要確認", ["指定なし", "駅チカなら問わない", "特になし"].every((a) => buildConditionTiers({ form: { area: a } })!.unsure.some((u) => u.item === "area")));
{
  const kentou = buildConditionTiers({ form: { area: "阪急京都線沿い、大阪市内も検討可", floor_plan: "1K" } })!;
  t("⑩「〜も検討可」はエリアの第二（段2で足す）", kentou.tiers.length === 2 && (kentou.tiers[1].area_add ?? []).some((a) => /大阪市内/.test(a)) && kentou.tiers[1].changed.includes("area"), kentou.tiers);
}
{
  const old = buildConditionTiers({ form: { building_age: "古すぎなければ", floor_plan: "1K" } })!;
  t("⑪「古すぎなければ」は築を問わない（数を持たない）・リノベ優先の印", old.renovated_first && !old.parts.some((p) => p.item === "building_age" && p.norm?.years != null), old.parts);
}
{
  const rx = buildConditionTiers({ form: { floor_plan: "1LDK", other: "どれか1つ条件を変えた物件も見たいです" } })!;
  t("⑫「どれか1つ条件を変えた物件も」は第二希望として別に探す", rx.relax.length === 1 && rx.tiers.length === 2 && rx.tiers[1].relax === true, rx.tiers);
}
console.log("■ 物差しの読み漏れの直し（12/02 夕）");
{
  const ph = (s: string) => readAreaPhrases(s);
  const a = ph("七道駅まで電車で15分程度で行ける範囲を希望しています。");
  t("「七道駅まで電車で15分程度」は乗り換え無しで15分の駅（浅香山・住吉大社）", a.length === 1 && a[0].kind === "ride_minutes" && ["七道", "堺", "住ノ江"].every((s) => a[0].stations.includes(s)), a);
  t("「電車」の「車」を車の圏内と読まない", !ph("梅田まで電車で30分").some((h) => h.kind === "car"));
  const b = ph("地下鉄天満橋駅まで、アクセス20分圏内");
  t("「地下鉄天満橋駅まで、アクセス20分圏内」は起点が天満橋", b.some((h) => h.base.includes("天満橋")), b);
  const c = ph("忍ヶ丘駅周辺、車で30~40分圏内");
  t("「忍ヶ丘駅周辺、車で30~40分」は前の節の忍ケ丘を起点に区・市の一覧（ヶ／ケを寄せる）", c.some((h) => h.kind === "car" && h.base.includes("忍ケ丘") && h.wards.length > 0), c);
  t("「なんば自転車で15分以内」（から無し）も読む", ph("なんば自転車で15分以内エリア").some((h) => h.kind === "bike" && h.base.includes("なんば")));
  t("「特になし。」（句点つき）も要確認", buildConditionTiers({ form: { area: "特になし。" } })!.unsure.some((u) => u.item === "area"));
  t("フォームでない発言の「〇〇まで電車でN分」もエリアに足す", (buildConditionTiers({ columns: { desired_area: "七道駅" }, texts: ["七道駅まで電車で15分程度で行ける範囲を希望しています。"] })!.area?.stations ?? []).includes("堺"));
}
{
  const amb1 = buildConditionTiers({ form: { area: "新加美〜難波路線、寺田町、桃谷、今里、鶴橋、芦原橋" } })!;
  t("どの線か読めない「〜路線」は要確認", amb1.unsure.some((u) => u.item === "area"), amb1.parts.filter((p) => p.item === "area"));
  const amb2 = buildConditionTiers({ form: { area: "浪速区、中央区(堀江、桜川、大国町)" } })!;
  t("「中央区(桜川、大国町)」の括弧の駅が別の区なら要確認", amb2.unsure.some((u) => u.item === "area"), amb2.parts.filter((p) => p.item === "area"));
  const k = buildConditionTiers({ columns: { desired_area: "阪急京都線沿線", floor_plan: "1K" }, texts: ["エリアについてなのですが、大阪市内・京都市内も検討可能ですが、希望としては阪急京都線沿線で探していただきたいです。"] })!;
  t("発言の「大阪市内・京都市内も検討可能ですが」はエリアの第二", (k.tiers[1]?.area_add ?? []).some((x) => /京都市内/.test(x)), k.tiers);
}
{
  const w = readAreaPhrases("天王寺区又はその周辺");
  t("「天王寺区又はその周辺」は区の代表駅（天王寺）を起点に、区と前後1駅（寺田町も入る）", w.some((h) => h.kind === "ward_near" && h.base[0] === "天王寺" && h.stations.includes("寺田町") && h.wards.includes("大阪市天王寺区")), w);
  t("駅名の揺れは L2 の stationKeyOf で寄せる（忍ヶ丘＝忍ケ丘）", readAreaPhrases("忍ヶ丘駅周辺").some((h) => h.base.includes("忍ケ丘")));
}
{
  const F8 = ["①【ご入居の時期】⇒1月", "③【希望の広さ・間取り】⇒2LDK", "⑤【ご希望のエリア・駅名】⇒ 天王寺区又はその周辺", "⑧【その他ご要望あれば】", "初期費用の安さ最優先です。", "子供の保育園が、寺田町辺りなので、自転車送迎可能な範囲希望です。"].join("\n");
  const v = analyzeSumoraForm(F8).values;
  t("⑧の見出しの後に何行も書いた答えも読む（フォームの見分けは今のまま）", /寺田町辺り/.test(v.other ?? ""), v);
  const ct8 = buildConditionTiers({ form: v, env: ON })!;
  t("⑧のエリアの言い方（寺田町辺り・自転車送迎）は⑤（天王寺区の周辺）と和集合", ct8.area!.phrases.some((h) => h.kind === "ward_near") && ct8.area!.phrases.some((h) => h.kind === "bike" && h.base.includes("寺田町")) && ct8.area!.stations.includes("寺田町"), ct8.area!.phrases.map((h) => h.kind + ":" + h.base));
  t("⑧の設備の文（初期費用の安さ最優先）はエリアにしない", !ct8.area!.phrases.some((h) => /初期費用/.test(h.phrase)));
}
console.log("■ 設備・階・入居時期・間取りの並べ方（12/02 夕）");
{
  const plans = (x: string) => buildConditionTiers({ form: { floor_plan: x } })!.tiers[0].floor_plans.join("/");
  t("「1k 1dk」は 1K と 1DK（2つ目の数を帖と読まない）", plans("1k 1dk") === "1K/1DK", plans("1k 1dk"));
  t("「1〜2LDK」は 1LDK と 2LDK", plans("1〜2LDK") === "1LDK/2LDK", plans("1〜2LDK"));
  t("「1k5など」の 5 は帖のまま", buildConditionTiers({ form: { floor_plan: "1dkあれば嬉しいが1k5など" } })!.tiers[1]?.room_jo_min === 5);
  const o = (x: string) => buildConditionTiers({ form: { other: x } })!.parts;
  t("「全室洋室（和室なし）」の和室は NG", o("全室洋室（和室なし）").some((p) => p.strength === "ng" && /和室/.test(p.text)));
  t("「階段なしでお願いします」は階の NG", o("階段なしでお願いします").some((p) => p.item === "floor_level" && p.strength === "ng"));
  t("「2階以上はエレベーター必須」は階の必須ではない（条件つき）", o("2階以上はエレベーター必須").some((p) => p.item === "floor_level" && p.strength === "first"));
  t("竹内さん 12/02: 「2階以上はエレベーター必須」は階の下限にしない・エレベーターは2階以上の部屋だけ必須", (() => { const ps = o("2階以上はエレベーター必須"); return !ps.some((p) => p.item === "floor_level" && p.norm?.floorMin != null) && ps.some((p) => p.item === "equipment" && p.strength === "must" && p.norm?.floorMin === 2); })());
  t("竹内さん 12/02: 「1階NG」は2階以上と同じ（下限2・第一）", o("1階NG").some((p) => p.item === "floor_level" && p.strength === "first" && p.norm?.floorMin === 2));
  t("竹内さん 12/02: 「最上階希望」はあれば良い（第一・下限にしない）", o("最上階希望").some((p) => p.item === "floor_level" && p.strength === "first" && p.norm?.floorMin == null));
  t("「3階以下」は階の上限", o("3階以下").some((p) => p.item === "floor_level" && p.norm?.floorMax === 3));
  t("「最上階希望」は階の希望", o("最上階希望").some((p) => p.item === "floor_level"));
  t("「ペット相談可」は要確認にしない", !o("ペット相談可").some((p) => p.item === "equipment" && p.strength === "unsure"));
  t("「事故物件❌」は NG", o("事故物件❌").some((p) => p.strength === "ng"));
  const mv = buildConditionTiers({ form: { move_in: "時期未定だが、条件が合えば早めがいい" } })!.parts.find((p) => p.item === "move_in");
  t("入居時期「未定だが早め」は第一", mv?.strength === "first", mv);
  const F = ["①【ご入居の時期】⇒早め", "③【希望の広さ・間取り】⇒1LDK", "⑤【ご希望のエリア・駅名】⇒本町", "⑧【その他ご要望あれば】⇒小型犬わんちゃん有", "オートロック", "2階以上", "木造以外", "________________________", "※ 審査に不安な事がある方お気軽に"].join("\n");
  const v8 = analyzeSumoraForm(F).values.other ?? "";
  t("⑧の矢印の後の値に続く行（オートロック・2階以上・木造以外）も読む・区切り線と※で止める", /オートロック/.test(v8) && /木造以外/.test(v8) && !/審査/.test(v8), v8);
}
console.log("■ L2 の station-direct でつないだ言い方（①②③⑤⑧・キタ）");
{
  const st = (area: string) => buildConditionTiers({ form: { area } })!.area!;
  const near = st("天満橋周辺");
  t("②「天満橋周辺」は天満橋と前後1駅（北浜・谷町四丁目）", ["天満橋", "北浜", "谷町四丁目"].every((s) => near.stations.includes(s)) && !near.stations.includes("梅田"), near.stations);
  const minami = st("ミナミ周辺");
  t("⑤「ミナミ周辺」はなんば・心斎橋の両方から前後1駅", ["なんば", "心斎橋", "長堀橋"].every((s) => minami.stations.includes(s)), minami.stations.slice(0, 20));
  const kita = st("キタ");
  t("キタ＝梅田（竹内さん 12/02）", kita.stations.includes("梅田"), kita.stations);
  const stops = st("天王寺から3駅以内");
  t("⑧「天王寺から3駅以内」は乗り換え無しで前後3駅（環状線の寺田町・桃谷・鶴橋）", ["寺田町", "桃谷", "鶴橋", "新今宮"].every((s) => stops.stations.includes(s)) && !stops.stations.includes("京橋"), stops.stations.slice(0, 30));
  const line = st("御堂筋線沿い");
  t("③「御堂筋線沿い」は府内のその線の全駅", ["江坂", "梅田", "なんば", "天王寺", "なかもず"].every((s) => line.stations.includes(s)), line.stations.length);
  const one = st("本町まで電車1本");
  t("①「本町まで電車1本」は乗り換え無しなら時間は問わない（中央線の遠い駅も入る）", one.stations.includes("本町") && one.stations.length > 30, one.stations.length);
}

{
  // 作業員A の 12/03 昼の YUMA 場面1（12/02 夜）: 間取りの直後のかっこ＋「でも可」・台なしの「6万前半」
  const fp = readFloorPlan("1DK、1K（洋室5帖以上）でも可").parts;
  t("場面1「1K（洋室5帖以上）でも可」の 1K は第二", fp.some((p) => p.item === "floor_plan" && p.strength === "second" && p.norm?.plans?.[0] === "1K"), fp);
  t("場面1 の 1DK は第一", fp.some((p) => p.item === "floor_plan" && p.strength === "first" && p.norm?.plans?.[0] === "1DK"), fp);
  t("場面1 の洋室5帖は 1K と同じ第二", fp.some((p) => p.item === "floor_area" && p.strength === "second" && p.norm?.jo === 5), fp);
  const r = readRent("6万前半").parts;
  t("「6万前半」は 6万〜6.3万", r[0]?.norm?.yenMin === 60000 && r[0]?.norm?.yenMax === 63000, r);
  const a = analyzeSumoraForm("（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒1月\n②【ご希望の家賃（◯万円〜◯万円）】⇒6万前半\n③【希望の広さ・間取り】⇒1DK、1K（洋室5帖以上）でも可\n⑤【ご希望のエリア・駅名】⇒京橋に行きやすい所、東淀川なども");
  const ts = buildConditionTiers({ form: a.values, env: ON })?.tiers ?? [];
  t("場面1 は2段（第一 1DK／第二 1K 洋室5帖以上）", ts.length === 2 && ts[0].floor_plans.join() === "1DK" && ts[1].floor_plans.join() === "1K" && ts[1].room_jo_min === 5, ts);
}
{
  // cr002（L2 のカルテの照らし 12/02 夜）: 避けたい場所はエリアの NG（設備にしない）
  const o = readOther("西成区、玉出など治安面で避けたいエリアは除外・木造NG").parts;
  t("「〜など治安面で避けたいエリアは除外」はエリアの NG", o.some((p) => p.item === "area" && p.strength === "ng" && p.text.includes("玉出")), o);
  t("「木造NG」は設備の NG のまま", o.some((p) => p.item === "equipment" && p.strength === "ng" && p.text.includes("木造")), o);
  const ct = buildConditionTiers({ columns: { desired_area: "七道駅", ng_points: "西成区、天下茶屋、木造" }, env: ON });
  t("NG の欄の区・駅はエリアの NG", ["西成区", "天下茶屋"].every((w) => ct?.parts.some((p) => p.item === "area" && p.strength === "ng" && p.text.includes(w))), ct?.parts);
  t("NG の欄の木造は設備の NG", !!ct?.parts.some((p) => p.item === "equipment" && p.strength === "ng" && p.text === "木造"), ct?.parts);
}
{
  // L2 の見つけ 12/03（YUMA の列）: 「難波駅・梅田駅まで電車で30分以内」の前の駅が落ちていた＝並べた駅は全部起点（和集合）
  const h = readAreaPhrases("難波駅・梅田駅まで電車で30分以内で行ける距離").find((x) => x.kind === "ride_minutes");
  t("「A駅・B駅まで電車でN分」は A も B も起点", !!h && h.base.length === 2 && h.phrase.startsWith("難波"), h);
  const h2 = readAreaPhrases("バス・トイレ別、梅田まで電車で20分").find((x) => x.kind === "ride_minutes");
  t("駅でない語の並び（バス・トイレ）は起点にしない", !!h2 && h2.base.length === 1, h2);
}
{
  // C の読み直しの穴（12/03・実物の字）: 単位の無い数を欄の単位で読む（CONDITION_TIERS_BARE_UNITS）
  const ONB = { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_BARE_UNITS: "on" };
  const r = readRent("15〜17", { bareUnits: true }).parts;
  t("dbe2cf9c 家賃「15〜17」は 15万〜17万", r[0]?.norm?.yenMin === 150000 && r[0]?.norm?.yenMax === 170000, r);
  t("スイッチ off の家賃「15〜17」は今まで通り読まない", readRent("15〜17").parts.length === 0);
  t("家賃「~10万円以内(諸々込みで)」は変えない", readRent("~10万円以内", { bareUnits: true }).parts[0]?.norm?.yenMax === 100000);
  t("家賃「80000」は変えない（4桁以上は円）", readRent("80000", { bareUnits: true }).parts[0]?.norm?.yenMax === 80000);
  const fp = readFloorPlan("45以上　1LDK以上", { bareUnits: true }).parts;
  t("dbe2cf9c 広さ「45以上　1LDK以上」は 45㎡以上と 1LDK", fp.some((p) => p.item === "floor_area" && p.norm?.sqm === 45) && fp.some((p) => p.item === "floor_plan" && p.norm?.plans?.[0] === "1LDK"), fp);
  t("スイッチ off の「45以上」は今まで通り広さにしない", !readFloorPlan("45以上　1LDK以上").parts.some((p) => p.item === "floor_area"));
  t("4af14d77「寝るだけなので広さにこだわりなし」は読めない字にしない", readFloorPlan("寝るだけなので広さにこだわりなし").unread.length === 0);
  const f1 = analyzeSumoraForm("（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒1月\n②【ご希望の家賃（◯万円〜◯万円）】⇒15〜17\n③【希望の広さ・間取り】⇒45以上　1LDK以上\n⑤【ご希望のエリア・駅名】⇒梅田\n⑦【初期費用の限度額】⇒10〜20");
  const c1 = buildConditionTiers({ form: f1.values, env: ONB });
  const ic = c1?.parts.find((p) => p.item === "initial_cost");
  t("dbe2cf9c 初期費用「10〜20」は 10万〜20万", ic?.norm?.yenMin === 100000 && ic?.norm?.yenMax === 200000, ic);
  t("dbe2cf9c の段の家賃の上限は 17万（広さ 45㎡ は第一の希望の部品＝段の下限にはしない・今の決まりのまま）", c1?.tiers[0]?.rent_max === 170000 && !!c1?.parts.some((p) => p.item === "floor_area" && p.norm?.sqm === 45), c1?.tiers);
  const c0 = buildConditionTiers({ form: f1.values, env: ON });
  t("スイッチ off は初期費用の数を作らない（今まで通り）", !c0?.parts.find((p) => p.item === "initial_cost")?.norm?.yenMax);
  const f2 = analyzeSumoraForm("（ご希望のお部屋探しご条件）\n②【ご希望の家賃（◯万円〜◯万円）】⇒~10万円以内(諸々込みで)\n③【希望の広さ・間取り】⇒1DK / 1LDK\n⑤【ご希望のエリア・駅名】⇒梅田\n⑦【初期費用の限度額】⇒20~24");
  const ic2 = buildConditionTiers({ form: f2.values, env: ONB })?.parts.find((p) => p.item === "initial_cost");
  t("3623ee42 初期費用「20~24」は 20万〜24万", ic2?.norm?.yenMin === 200000 && ic2?.norm?.yenMax === 240000, ic2);
}
{
  // C の読み直し 12/03 夜（埋まる→空 83件の実物の字・CONDITION_TIERS_BARE_UNITS）
  const R = (s: string) => readRent(s, { bareUnits: true }).parts[0]?.norm ?? null;
  t("「120,000円」は 12万（桁の , で割れない）", R("120,000円")?.yenMax === 120000, R("120,000円"));
  t("スイッチ off の「120,000円」は今まで通り（120 と 000円 に割れる）", readRent("120,000円").parts[0]?.norm?.yenMax !== 120000);
  t("「5万〜6.5位」は 5万〜6.5万", R("5万〜6.5位")?.yenMin === 50000 && R("5万〜6.5位")?.yenMax === 65000, R("5万〜6.5位"));
  t("「0〜9マン」は上限 9万・下限なし", R("0〜9マン")?.yenMax === 90000 && R("0〜9マン")?.yenMin == null, R("0〜9マン"));
  t("「8万から11万」は 8万〜11万", R("8万から11万")?.yenMin === 80000 && R("8万から11万")?.yenMax === 110000, R("8万から11万"));
  t("「45000~50000」は円の幅", R("45000~50000")?.yenMin === 45000 && R("45000~50000")?.yenMax === 50000, R("45000~50000"));
  t("「13万円〜◯万円」は下限 13万だけ", R("13万円〜◯万円")?.yenMin === 130000 && R("13万円〜◯万円")?.yenMax == null, R("13万円〜◯万円"));
  const fp = readFloorPlan("2LDKまたは50m2以上の1LDK", { bareUnits: true }).parts;
  t("「2LDKまたは50m2以上の1LDK」は 50㎡ の部品も出す", fp.some((p) => p.item === "floor_area" && p.norm?.sqm === 50), fp);
  t("「1L」は広さにしない", !readFloorPlan("1L", { bareUnits: true }).parts.some((p) => p.item === "floor_area"));
  const f3 = analyzeSumoraForm("（ご希望のお部屋探しご条件）\n②【ご希望の家賃（◯万円〜◯万円）】⇒7万\n④【希望築年数】⇒0〜35\n⑤【ご希望のエリア・駅名】⇒梅田\n⑥【ご希望の駅徒歩分数】⇒15以内");
  const c3 = buildConditionTiers({ form: f3.values, env: { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_BARE_UNITS: "on" } });
  t("築年数「0〜35」は 35年", c3?.parts.some((p) => p.item === "building_age" && p.norm?.years === 35) ?? false, c3?.parts);
  t("徒歩「15以内」は 15分", c3?.parts.some((p) => p.item === "walk" && p.norm?.minutes === 15) ?? false, c3?.parts);
  const c3off = buildConditionTiers({ form: f3.values, env: ON });
  t("スイッチ off の築年数「0〜35」・徒歩「15以内」は数を作らない（今まで通り）", !c3off?.parts.some((p) => (p.item === "building_age" || p.item === "walk") && p.norm && Object.keys(p.norm).length));
}

// 2026-12-09 作業員D（CONDITION_KINDS_MORE 既定 off・竹内さんの決め 12/09: 築浅＝築10年以内・駅近＝徒歩10分以内・広めは数を決めつけない・新築は印）
{
  const MORE = { CONDITION_KINDS_MORE: "on" };
  const F = { floor_plan: "広めの1LDK", building_age: "築浅", walk: "駅近め", rent: "10万以内" };
  const off = buildConditionTiers({ form: F, env: {} })!;
  const on = buildConditionTiers({ form: F, env: MORE })!;
  const part = (c: typeof on, item: string) => c.parts.find((p) => p.item === item);
  t("more off（既定）: 築浅・駅近は数なし・広めは部品なし（今まで通り）", part(off, "building_age")?.norm == null && part(off, "walk")?.norm == null && !part(off, "floor_area"), off.parts);
  t("more on: 築浅 → years 10（竹内さんの決め）", part(on, "building_age")?.norm?.years === 10, part(on, "building_age"));
  t("more on: 駅近め → minutes 10・near の印", part(on, "walk")?.norm?.minutes === 10 && part(on, "walk")?.norm?.near === true, part(on, "walk"));
  t("more on: 広め → 広さの部品（norm なし＝検索の値にしない）・段の広さは空のまま", part(on, "floor_area") != null && part(on, "floor_area")?.norm == null && on.tiers[0].floor_area_min == null && on.tiers[0].room_jo_min == null, on.tiers[0]);
  t("more on: 新築 → years 10・newBuild の印", buildConditionTiers({ form: { building_age: "新築希望", rent: "8万" }, env: MORE })!.parts.find((p) => p.item === "building_age")?.norm?.newBuild === true);
  t("more on: 数のある答えは数のまま（築15年以内・徒歩7分）", buildConditionTiers({ form: { building_age: "築浅 15年以内", walk: "徒歩7分", rent: "8万" }, env: MORE })!.parts.filter((p) => p.item === "building_age" || p.item === "walk").map((p) => p.norm?.years ?? p.norm?.minutes).join(",") === "15,7");
  t("more on: こだわらない言い方は数を作らない（新築じゃなくても・駅近じゃなくても）", buildConditionTiers({ form: { building_age: "新築じゃなくても大丈夫", walk: "駅近じゃなくても", rent: "8万" }, env: MORE })!.parts.filter((p) => p.item === "building_age" || p.item === "walk").every((p) => p.norm == null));
  t("more on: 広めが第二でも段を増やさない", buildConditionTiers({ form: { floor_plan: "1LDK、できれば広めでも可", rent: "8万" }, env: MORE })!.tiers.length === buildConditionTiers({ form: { floor_plan: "1LDK、できれば広めでも可", rent: "8万" }, env: {} })!.tiers.length);
}

console.log(`\n結果: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
