// app/lib/__tests__/second-pref-child.test.ts — お客様が言った第二希望を別の行「○○（第二希望）」にする計画（SECOND_PREF_CHILD・2026-12-27 統括役）
//   合成データだけ（名前・駅・間取り・額は形だけ写して替えた）。竹内さんの決め: a4fa6861（言った時だけ）・05e032a2（独立した項目）・493462d9（第一と同じ項目を全部埋める）
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import {
  secondPrefChildOn, customerSecondTierOf, planSecondPrefChild, secondPrefMetaOf, syncSecondPrefChild, secondStateOf,
  parentTiersWithoutSecond, secondPrefNoteLine, SECOND_PREF_COLUMNS, AREA_LINKED_COLUMNS, type SecondPrefPlan, type SecondPrefParent,
  planThirdPrefChild, customerTierOf, prefLabelOfMeta, withoutPrefNoteLines, parentValueOf,
} from "../second-pref-child";
import { withTierAreas } from "../area-second-tier";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const ON = { SECOND_PREF_CUSTOMER_ONLY: "on", RENT_SECOND_TIER: "on" };
const OFF = { RENT_SECOND_TIER: "on" };
const NOW = "2026-12-27T03:00:00.000Z";
const LATER = "2026-12-28T03:00:00.000Z";
const isPlan = (x: unknown): x is SecondPrefPlan => !!x && typeof x === "object" && "fields" in (x as object);
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

// ── スイッチ
t("スイッチ: 既定 off", secondPrefChildOn({}) === false);
t("スイッチ: on", secondPrefChildOn({ SECOND_PREF_CHILD: "on" }) === true);

// ── 間取りだけ違う第二希望（「1DKが第1希望どこも無ければ1Kが第2希望」の形）
const parentA: SecondPrefParent = {
  id: "p-0001", customer_name: "山田", status: "hot", account: "acc-1", assignee: "担当A", parent_customer_id: null,
  desired_area: "西区", floor_plan: "1DK", rent_max: 70000, walk_minutes: 10, building_age: 20,
  area_mode: "ward", town_names: ["北堀江"], desired_area_note: "西区の北の方", pet: false, preferences: "収納広め",
};
const tA = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["収納は広めが希望。1DKが第1希望どこも無ければ1Kが第2希望でお願いします"], env: ON })!;
t("段: お客様が言った第二の段がある", customerSecondTierOf(tA)?.origin === "customer", tA.tiers);
const pA = planSecondPrefChild(parentA, tA, NOW);
t("間取り: 計画ができる", isPlan(pA), pA);
if (isPlan(pA)) {
  const f = pA.fields, it = pA.meta.items;
  t("間取り: 名前は「山田（第二希望）」", f.customer_name === "山田（第二希望）", f.customer_name);
  t("間取り: 印は第二希望・親は第一希望の行", f.profile_label === "第二希望" && f.parent_customer_id === "p-0001", f);
  t("間取り: 担当・アカウント・段は親と同じ", f.account === "acc-1" && f.assignee === "担当A" && f.status === "hot", f);
  t("間取り: 間取りはお客様の第二希望 1K（言った）", f.floor_plan === "1K" && it.floor_plan?.state === "stated" && !!it.floor_plan?.quote, it.floor_plan);
  t("間取り: 家賃は第一希望と同じ（言っていない）", f.rent_max === 70000 && it.rent_max?.state === "same_as_first", it.rent_max);
  t("間取り: エリアも第一希望と同じ", f.desired_area === "西区" && it.desired_area?.state === "same_as_first", it.desired_area);
  t("間取り: エリアを言っていないので町名・書き添え・探し方も写す", f.area_mode === "ward" && JSON.stringify(f.town_names) === JSON.stringify(["北堀江"]) && f.desired_area_note === "西区の北の方", f);
  t("間取り: 徒歩・築年数・ペット・こだわりも第一と同じで埋める", f.walk_minutes === 10 && f.building_age === 20 && f.pet === false && f.preferences === "収納広め", f);
  t("間取り: 第一と同じの根拠はお客様の第二希望の言葉", (it.rent_max?.quote ?? "").includes("お客様の第二希望の言葉") && (it.rent_max?.quote ?? "").includes("1K"), it.rent_max?.quote);
  t("間取り: 全部の列に印がある（第一と同じ項目を全部持つ）", SECOND_PREF_COLUMNS.every((c) => it[c] !== undefined), SECOND_PREF_COLUMNS.filter((c) => it[c] === undefined));
  t("間取り: 親の値が空の列は空のまま（勝手に埋めない）", f.floor_area_min === null && it.floor_area_min?.state === "same_as_first", it.floor_area_min);
  t("間取り: 探してよい（hold なし）", pA.meta.hold === null, pA.meta.hold);
  t("間取り: 書いた時刻と親", pA.meta.made_at === NOW && pA.meta.synced_at === NOW && pA.meta.parent_id === "p-0001" && pA.meta.v === 1 && pA.meta.src === "read", pA.meta);
}

// ── エリアだけ違う第二希望（フォームの欄に「第一希望 A 第二希望 B 第三希望 C」）
const parentB: SecondPrefParent = {
  id: "p-0002", customer_name: "佐藤", status: "hot", account: null, assignee: null,
  desired_area: "江坂駅〜緑地公園駅", floor_plan: "1LDK", rent_max: 80000, area_mode: "station", town_names: ["垂水町"], area_normalized: "江坂・緑地公園", desired_area_note: "江坂の近く",
};
const tB = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅〜緑地公園駅 第二希望 千里中央駅、桃山台駅 第三希望 豊中駅周辺" }, env: ON })!;
const pB = planSecondPrefChild(parentB, tB, NOW);
t("エリア: 計画ができる", isPlan(pB), pB);
if (isPlan(pB)) {
  const f = pB.fields, it = pB.meta.items;
  t("エリア: 第二希望のエリアはお客様の言葉", f.desired_area === "千里中央駅、桃山台駅" && it.desired_area?.state === "stated" && it.desired_area?.quote === "千里中央駅、桃山台駅", it.desired_area);
  t("エリア: 第一希望の場所の書き添え・町名・探し方は写さない", AREA_LINKED_COLUMNS.every((c) => f[c] === null && it[c]?.state === "stated"), AREA_LINKED_COLUMNS.map((c) => [c, f[c]]));
  t("エリア: 間取り・家賃は第一希望と同じ（+1万しない）", f.floor_plan === "1LDK" && f.rent_max === 80000 && it.rent_max?.state === "same_as_first", f);
  t("エリア: 名前に元の（…）が付いていても重ねない", (() => { const q = planSecondPrefChild({ ...parentB, customer_name: "佐藤（第一希望）" }, tB, NOW); return isPlan(q) && q.fields.customer_name === "佐藤（第二希望）"; })());
  t("エリア: 第三希望は第二の行に入れない", !String(f.desired_area).includes("豊中"), f.desired_area);
}
// 第二希望の場所が駅・区の表で読めない時（withAreaSecondTier が付ける hold）
{
  const th = clone(tB) as ConditionTiers; const t2 = th.tiers.find((x) => x.rank === 2)!; t2.hold = "第二希望の場所が読めない（要確認・第一の場所で代わりに探さない）";
  const ph = planSecondPrefChild(parentB, th, NOW);
  t("読めない: 計画はできる（行は作る・探さない）", isPlan(ph), ph);
  if (isPlan(ph)) {
    t("読めない: エリアは unknown・値はお客様の言葉のまま", ph.meta.items.desired_area?.state === "unknown" && ph.fields.desired_area === "千里中央駅、桃山台駅", ph.meta.items.desired_area);
    t("読めない: hold に理由", (ph.meta.hold ?? "").includes("第二希望の場所が読めない"), ph.meta.hold);
    t("読めない: 第一希望の場所で代わりに埋めない", ph.fields.desired_area !== parentB.desired_area && ph.fields.area_mode === null, ph.fields);
  }
}

// ── 家賃・徒歩の第二希望
{
  const parent: SecondPrefParent = { id: "p-0003", customer_name: "鈴木", status: "hot", account: null, assignee: null, desired_area: "江坂駅", floor_plan: "1LDK", rent_max: 70000, walk_minutes: 5 };
  const r = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "第一希望 7万 第二希望 8万", area: "江坂駅" }, env: ON })!;
  const p = planSecondPrefChild(parent, r, NOW);
  t("家賃: 第二希望の家賃 8万（言った）", isPlan(p) && p.fields.rent_max === 80000 && p.meta.items.rent_max?.state === "stated", isPlan(p) ? p.meta.items.rent_max : p);
  t("家賃: エリア・間取りは第一希望と同じ", isPlan(p) && p.fields.desired_area === "江坂駅" && p.fields.floor_plan === "1LDK", isPlan(p) ? p.fields : p);
  const w = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "7万", area: "江坂駅", walk: "第一希望 徒歩5分 第二希望 徒歩10分" }, env: ON })!;
  const pw = planSecondPrefChild(parent, w, NOW);
  t("徒歩: 第二希望の徒歩 10分（段で値を持たない項目も言った値で）", isPlan(pw) && pw.fields.walk_minutes === 10 && pw.meta.items.walk_minutes?.state === "stated" && pw.meta.items.walk_minutes?.quote === "徒歩10分", isPlan(pw) ? pw.meta.items.walk_minutes : pw);
  t("徒歩: 家賃は第一希望と同じ", isPlan(pw) && pw.fields.rent_max === 70000 && pw.meta.items.rent_max?.state === "same_as_first", isPlan(pw) ? pw.fields.rent_max : pw);
}

// ── 欄に入れられない第二希望の言葉（設備など）＝探さない（要確認）
{
  const tf = clone(tA) as ConditionTiers; const t2 = tf.tiers.find((x) => x.rank === 2)!;
  t2.said = [{ item: "equipment", text: "宅配ボックス" }]; t2.changed = []; t2.floor_plans = [...tf.tiers[0].floor_plans];
  const p = planSecondPrefChild(parentA, tf, NOW);
  t("設備: 計画はできる（行は作る）", isPlan(p), p);
  t("設備: hold に「欄に入れられない（要確認）」", isPlan(p) && (p.meta.hold ?? "").includes("第二希望の設備「宅配ボックス」は欄に入れられない"), isPlan(p) ? p.meta.hold : p);
  t("設備: こだわりの欄は unknown", isPlan(p) && p.meta.items.preferences?.state === "unknown", isPlan(p) ? p.meta.items.preferences : p);
}

// ── 作らない時（第二希望の無い人に第二希望を作らない）
t("作らない: 親でない行（第二希望の行・物置の行）", (planSecondPrefChild({ ...parentA, parent_customer_id: "p-9999" }, tA, NOW) as { skip?: string }).skip === "not_parent");
t("作らない: 段が無い", (planSecondPrefChild(parentA, null, NOW) as { skip?: string }).skip === "no_rule");
{
  const off = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["1DKが第1希望どこも無ければ1Kが第2希望でお願いします"], env: OFF })!;
  t("作らない: スイッチ off の段（推測の第二＝+1万）からは作らない", (planSecondPrefChild(parentA, off, NOW) as { skip?: string }).skip === "no_rule", off.tiers);
  const none = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅" }, env: ON })!;
  t("作らない: 第二希望を言っていない人", (planSecondPrefChild(parentA, none, NOW) as { skip?: string }).skip === "no_second", none.tiers);
  const relax = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅", other: "それ以外でも良い物件があれば探してください" }, env: ON })!;
  t("作らない: 「それ以外でも探して」だけ（具体の値が無い＝広げて検索で補う）", ["relax_only", "not_stated"].includes(String((planSecondPrefChild(parentA, relax, NOW) as { skip?: string }).skip)), relax.tiers);
  const said0 = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["第二希望は特にないです"], env: ON })!;
  t("作らない: 「第二希望は特にない」", (planSecondPrefChild(parentA, said0, NOW) as { skip?: string }).skip === "no_second", said0);
  t("段: 推測の第二は customerSecondTierOf に出ない", customerSecondTierOf(off) === null && customerSecondTierOf(none) === null);
}

// ── 子の行の印（condition_tiers.second_pref）
if (isPlan(pA)) {
  t("印: 読める", secondPrefMetaOf({ v: 1, second_pref: pA.meta }) === pA.meta);
  t("印: 無い・形が違うと null", secondPrefMetaOf({}) === null && secondPrefMetaOf(null) === null && secondPrefMetaOf({ second_pref: { v: 2, items: {} } }) === null);
}

// ── 合わせる（第一希望が変わった・スタッフが直した・お客様が言い直した）
if (isPlan(pA)) {
  const child0 = clone(pA.fields) as Record<string, unknown>;
  t("合わせる: 何も変わらなければ null", syncSecondPrefChild(child0, pA.meta, parentA, pA, LATER) === null);
  // 第一希望の家賃が 7万→7.5万（第二希望は家賃を言っていない＝合わせる）
  const s1 = syncSecondPrefChild(child0, pA.meta, { ...parentA, rent_max: 75000 }, null, LATER);
  t("合わせる: 第一と同じの欄は第一に合わせる", s1?.update.rent_max === 75000 && s1?.meta.items.rent_max?.value === 75000 && s1?.meta.items.rent_max?.state === "same_as_first", s1);
  t("合わせる: お客様が言った欄（間取り）は第一に合わせない", s1 != null && !("floor_plan" in s1.update), s1?.update);
  t("合わせる: 合わせた時刻", s1?.meta.synced_at === LATER && s1?.meta.made_at === NOW, s1?.meta);
  // スタッフが第二希望の行の徒歩を 10→7 に直した
  const child1 = { ...child0, walk_minutes: 7 };
  const s2 = syncSecondPrefChild(child1, pA.meta, parentA, null, LATER);
  t("直し: スタッフが直した欄は manual の言った値に", s2?.meta.items.walk_minutes?.src === "manual" && s2?.meta.items.walk_minutes?.state === "stated" && s2?.meta.items.walk_minutes?.value === 7, s2?.meta.items.walk_minutes);
  t("直し: 直した欄は書き戻さない", s2 != null && !("walk_minutes" in s2.update), s2?.update);
  const s3 = s2 && syncSecondPrefChild(child1, s2.meta, { ...parentA, walk_minutes: 15 }, null, LATER);
  t("直し: 後で第一希望が変わっても、スタッフが直した欄は合わせない", s3 === null || !("walk_minutes" in (s3?.update ?? {})), s3);
  // お客様が第二希望を言い直した（1K→1R）
  const plan2 = clone(pA); plan2.fields.floor_plan = "1R"; plan2.meta.items.floor_plan = { state: "stated", quote: "1R", src: "read", value: "1R" };
  const s4 = syncSecondPrefChild(child0, pA.meta, parentA, plan2, LATER);
  t("言い直し: お客様の新しい第二希望の値に替える", s4?.update.floor_plan === "1R" && s4?.meta.items.floor_plan?.value === "1R", s4);
  const s5 = s2 && syncSecondPrefChild({ ...child1, floor_plan: "1LDK" }, s2.meta, parentA, plan2, LATER);
  t("言い直し: スタッフが直した欄は読みで上書きしない", s5 != null && !("floor_plan" in s5.update) && s5.meta.items.floor_plan?.src === "manual" && s5.meta.items.floor_plan?.value === "1LDK", s5);
  // 言い直しで間取りの第二希望が無くなった（第一と同じになった）
  const plan3 = clone(pA); plan3.meta.items.floor_plan = { state: "same_as_first", quote: "x", src: "read", value: "1DK" };
  const s6 = syncSecondPrefChild(child0, pA.meta, parentA, plan3, LATER);
  t("言い直し: 言った欄が第一と同じに戻れば第一の値に", s6?.update.floor_plan === "1DK" && s6?.meta.items.floor_plan?.state === "same_as_first", s6);
  // 第一希望の読みから第二希望が消えた（plan null）＝子は消さない・印も替えない
  t("消えた: 何も変えない（消すのは竹内さんの判断）", syncSecondPrefChild(child0, pA.meta, parentA, null, LATER) === null);
  // hold が付いた
  const plan4 = clone(pA); plan4.meta.hold = "第二希望の場所が読めない";
  const s7 = syncSecondPrefChild(child0, pA.meta, parentA, plan4, LATER);
  t("hold: 新しい読みの hold を付ける", s7?.meta.hold === "第二希望の場所が読めない", s7?.meta.hold);
}

// ── 第二希望の状態（API が返す）
{
  const none = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅" }, env: ON })!;
  const said0 = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["第二希望は特にないです"], env: ON })!;
  const off = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅" }, env: OFF })!;
  const th = clone(tB) as ConditionTiers; th.tiers.find((x) => x.rank === 2)!.hold = "読めない";
  t("状態: スイッチ off は null（今まで通り何も足さない）", secondStateOf(tA, { on: false }) === null && secondStateOf(tA) === null);
  t("状態: 子の行がある＝child", secondStateOf(tA, { on: true, childId: "c-1" }) === "child");
  t("状態: お客様の第二希望がある＝has", secondStateOf(tA, { on: true }) === "has");
  t("状態: 読めない第二希望＝hold", secondStateOf(th, { on: true }) === "hold");
  t("状態: 「第二希望は特にない」＝none", secondStateOf(said0, { on: true }) === "none");
  t("状態: 言っていない＝empty（無いと決めない）", secondStateOf(none, { on: true }) === "empty");
  t("状態: 古い作り方の段＝unknown", secondStateOf(off, { on: true }) === "unknown");
  t("状態: 保存の段が古い＝unknown", secondStateOf({ ...tA, second_state: "unknown" }, { on: true }) === "unknown");
  t("状態: 段が無い＝unknown", secondStateOf(null, { on: true }) === "unknown");
}

// ── 子の行がある時の親の段（同じ人の中で第二へ進まない）
{
  const before = tA.tiers.length;
  const r = parentTiersWithoutSecond(tA, "c-0001");
  t("親の段: 第二の段を外す", Array.isArray(r.tiers) && r.tiers.length === 1 && r.tiers[0].rank === 1, r.tiers);
  t("親の段: 子の行の id と状態を付ける", r.second_state === "child" && r.second_pref_child_id === "c-0001");
  t("親の段: 元の段は書き換えない", tA.tiers.length === before && before === 2, tA.tiers.length);
}

// ── 親の追加条件の帯の1行
if (isPlan(pA) && isPlan(pB)) {
  const a = secondPrefNoteLine("12/27 03:00", "山田（第二希望）", pA.meta);
  t("帯: 分けた事と言った値", a.startsWith("[12/27 03:00|auto] 第二希望を「山田（第二希望）」として分けました") && a.includes("間取り 1K"), a);
  t("帯: 第一と同じの欄は並べない", !a.includes("家賃") && !a.includes("エリア"), a);
  const b = secondPrefNoteLine("12/27 03:00", "佐藤（第二希望）", pB.meta);
  t("帯: エリアの第二希望", b.includes("エリア 千里中央駅、桃山台駅"), b);
  const m = clone(pB.meta); m.items.area_mode = { state: "stated", quote: "x", src: "read", value: "station" };
  t("帯: 場所に付いた列（探し方等）は値があっても並べない", !secondPrefNoteLine("12/27 03:00", "佐藤（第二希望）", m).includes("station"), secondPrefNoteLine("12/27 03:00", "佐藤（第二希望）", m));
  const h = clone(pB.meta); h.hold = "第二希望の場所が読めない";
  t("帯: hold は要確認として出す", secondPrefNoteLine("12/27 03:00", "佐藤（第二希望）", h).endsWith("・要確認: 第二希望の場所が読めない"));
}

// ── 2026-12-27 統括役は「〜も検討可」「〜でも大丈夫」だけの人の行を作らなかった（not_stated）→
//   2026-12-28 作業員W1（#2024 ②・竹内さん 12/28 KB 442c1650・493462d9）: 印 customer_only の第二の段は全部行にする。値は段の値・替えていない項目は第一と同じ・根拠はお客様の幅の言葉のまま
{
  const tW = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["西区が希望です。北区も検討可です"], env: ON })!;
  const w2 = tW.tiers.find((x) => x.rank === 2);
  t("幅の言葉: 第二希望と書いていない（said が無い）", !(w2?.said ?? []).length, w2);
  const pW = planSecondPrefChild(parentA, tW, NOW);
  t("幅の言葉: 「〜も検討可」だけの人も行を作る", isPlan(pW), pW);
  if (isPlan(pW)) {
    t("幅の言葉: エリアは段の値（北区）・根拠はお客様の言葉のまま", pW.fields.desired_area === "北区" && pW.meta.items.desired_area?.state === "stated" && pW.meta.items.desired_area?.quote === "北区も検討可です", pW.meta.items.desired_area);
    t("幅の言葉: 段が替えていない間取り・家賃は第一と同じ", pW.fields.floor_plan === "1DK" && pW.meta.items.floor_plan?.state === "same_as_first" && pW.fields.rent_max === 70000 && pW.meta.items.rent_max?.state === "same_as_first", { fp: pW.meta.items.floor_plan, rent: pW.meta.items.rent_max });
    t("幅の言葉: 根拠に幅の言葉", pW.meta.evidence.includes("北区も検討可です"), pW.meta.evidence);
    t("幅の言葉: 名前は「山田（第二希望）」・印 rank は付けない（第二希望＝12/27 の形）", pW.fields.customer_name === "山田（第二希望）" && pW.meta.rank === undefined, pW.meta.rank);
  }
  // 発言だけの家賃の「〜も検討可」は段を作らない（家賃の2つの額はフォームの欄の言葉だけ）＝行も作らない
  const tR = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["家賃は7万までで、8万程も検討可です"], env: ON })!;
  const pR = planSecondPrefChild(parentA, tR, NOW);
  t("幅の言葉: 発言だけの家賃の言葉は段が無い＝行も作らない", !isPlan(pR) && !tR.tiers.some((x) => x.rank === 2), { tiers: tR.tiers, pR });
  // 2つの額（フォームの家賃の欄「5.6万程希望(8万程も検討可)」）＝第二の家賃は上限の額
  const t2a = buildConditionTiers({ form: { floor_plan: "1DK", rent: "5.6万程希望(8万程も検討可)", area: "西区" }, env: ON })!;
  const p2a = planSecondPrefChild(parentA, t2a, NOW);
  t("2つの額: 行を作る・家賃は上限の額 8万（言った）", isPlan(p2a) && p2a.fields.rent_max === 80000 && p2a.meta.items.rent_max?.state === "stated" && /8万/.test(String(p2a.meta.items.rent_max?.quote ?? "")), isPlan(p2a) ? p2a.meta.items.rent_max : p2a);
}
{
  // 「第2希望」と書いた間取り＋同じ人の幅の言葉（エリア）: 段の値（間取り 1K・エリア 北区）をどちらも行に・家賃は第一と同じ
  const tM = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["1DKが第1希望どこも無ければ1Kが第2希望でお願いします。北区も検討可です"], env: ON })!;
  const pM = planSecondPrefChild(parentA, tM, NOW);
  t("混ざり: 計画ができる（書いた間取りがある）", isPlan(pM), pM);
  if (isPlan(pM)) {
    t("混ざり: 間取りは書いた 1K", pM.fields.floor_plan === "1K" && pM.meta.items.floor_plan?.state === "stated", pM.meta.items.floor_plan);
    t("混ざり: エリアも段の値（北区も検討可＝第二の段のエリア）", pM.fields.desired_area === "北区" && pM.meta.items.desired_area?.state === "stated", pM.meta.items.desired_area);
    t("混ざり: 家賃は第一と同じ", pM.fields.rent_max === 70000 && pM.meta.items.rent_max?.state === "same_as_first", pM.meta.items.rent_max);
    t("混ざり: 根拠に「第2希望」の言葉と幅の言葉の両方", pM.meta.evidence.some((x) => /第2希望|1K/.test(x)) && pM.meta.evidence.includes("北区も検討可です"), pM.meta.evidence);
  }
}
// ── 2026-12-28 #2024 ①②: 沿線の駅（12/09）の第二の段も行にする（値は沿線の駅・根拠はお客様がエリアに書いた言葉）
{
  const tL = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "御堂筋線の江坂駅" }, env: ON })!;
  const w = withTierAreas(tL, { stations: ["東三国", "新大阪"], wards: [], from: "line", why: "駅と沿線で書いた希望（試験）" });
  t("沿線: 段は第一＋第二（origin customer）", customerSecondTierOf(w)?.area?.from === "line", w.tiers.map((x) => ({ rank: x.rank, origin: x.origin })));
  const pL = planSecondPrefChild(parentA, w, NOW);
  t("沿線: 行を作る・エリアは沿線の駅", isPlan(pL) && pL.fields.desired_area === "東三国・新大阪" && pL.meta.items.desired_area?.state === "stated", isPlan(pL) ? pL.meta.items.desired_area : pL);
  t("沿線: 根拠はお客様がエリアに書いた言葉", isPlan(pL) && pL.meta.evidence.includes("御堂筋線の江坂駅"), isPlan(pL) ? pL.meta.evidence : pL);
  t("沿線: エリアを替えた＝第一の町名・書き添えは写さない", isPlan(pL) && pL.fields.area_mode === null && pL.fields.town_names === null, isPlan(pL) ? pL.fields : pL);
}
// ── 2026-12-28 #2024 ③: 第三希望の行（お客様が「第三希望」と書いた段3）
{
  const t3 = buildConditionTiers({ form: { floor_plan: "第一希望 1DK 第二希望 1K 第三希望 2K", rent: "7万", area: "西区" }, env: ON })!;
  t("第三: 段3がある（origin customer）", customerTierOf(t3, 3)?.origin === "customer", t3.tiers.map((x) => x.rank));
  const p2 = planSecondPrefChild(parentA, t3, NOW), p3 = planThirdPrefChild(parentA, t3, NOW);
  t("第三: 第二希望の行は 1K（第三の 2K を混ぜない）", isPlan(p2) && p2.fields.floor_plan === "1K", isPlan(p2) ? p2.fields.floor_plan : p2);
  t("第三: 第三希望の行ができる・名前「山田（第三希望）」・印 第三希望", isPlan(p3) && p3.fields.customer_name === "山田（第三希望）" && p3.fields.profile_label === "第三希望" && p3.fields.parent_customer_id === "p-0001", isPlan(p3) ? p3.fields : p3);
  t("第三: 間取りは第三希望 2K・家賃とエリアは第一と同じ（第二の値は写さない）", isPlan(p3) && p3.fields.floor_plan === "2K" && p3.meta.items.floor_plan?.state === "stated" && p3.fields.rent_max === 70000 && p3.meta.items.rent_max?.state === "same_as_first" && p3.fields.desired_area === "西区", isPlan(p3) ? p3.meta.items : p3);
  t("第三: 印 meta.rank 3・帯の1行は「第三希望を…」", isPlan(p3) && p3.meta.rank === 3 && prefLabelOfMeta(p3.meta) === "第三希望" && secondPrefNoteLine("12/28 15:00", "山田（第三希望）", p3.meta).includes("第三希望を「山田（第三希望）」として分けました"), isPlan(p3) ? p3.meta.rank : p3);
  t("第三: 根拠の言い方も第三希望", isPlan(p3) && String(p3.meta.items.rent_max?.quote ?? "").includes("お客様の第三希望の言葉"), isPlan(p3) ? p3.meta.items.rent_max?.quote : p3);
  // 悪い入力: 段3の無い人は第三希望の行を作らない・親でない行・印 customer_only の無い段
  t("第三（悪い入力）: 段3の無い人は作らない", (planThirdPrefChild(parentA, tA, NOW) as { skip?: string }).skip === "no_second");
  t("第三（悪い入力）: 子の行（親でない）は作らない", (planThirdPrefChild({ ...parentA, parent_customer_id: "p-9" }, t3, NOW) as { skip?: string }).skip === "not_parent");
  const off3 = buildConditionTiers({ form: { floor_plan: "第一希望 1DK 第二希望 1K 第三希望 2K", rent: "7万", area: "西区" }, env: OFF })!;
  t("第三（悪い入力）: off の段（印なし）からは作らない", (planThirdPrefChild(parentA, off3, NOW) as { skip?: string }).skip === "no_rule");
  // 親の段: 第二・第三の段を外して third_pref_child_id
  const pt = parentTiersWithoutSecond({ tiers: t3.tiers }, "c-2", "c-3") as { tiers: Array<{ rank: number }>; second_pref_child_id: string | null; third_pref_child_id?: string };
  t("第三: 親の段は第一だけ・second_pref_child_id と third_pref_child_id", JSON.stringify(pt.tiers.map((x) => x.rank)) === "[1]" && pt.second_pref_child_id === "c-2" && pt.third_pref_child_id === "c-3", pt);
  const pt3 = parentTiersWithoutSecond({ tiers: t3.tiers }, null, "c-3") as { second_pref_child_id: string | null; third_pref_child_id?: string };
  t("第三だけ: second_pref_child_id は null・third_pref_child_id", pt3.second_pref_child_id === null && pt3.third_pref_child_id === "c-3", pt3);
  t("第三: 第二だけの人は third_pref_child_id を付けない（今の形）", !("third_pref_child_id" in parentTiersWithoutSecond({ tiers: t3.tiers }, "c-2")), parentTiersWithoutSecond({ tiers: t3.tiers }, "c-2"));
}

// ── 2026-12-28 #2024（統括役 12/28 15時台の足し・竹内さんの問い（私の要約: 第二・第三希望で言っていない家賃や間取りは第一希望と同じで登録されるか）の裏づけ）:
//   (1) 第三希望の行も、言っていない欄は第一希望の今の値（same_as_first・第二希望の行の値ではない）・第一が変われば合わせる・スタッフの直しは manual で止める
//   (2) 追加条件も第一と同じで写す・親に書き添えた「第二希望（第三希望）を「…」として分けました」の行は写さない
{
  const NOTE2 = "[12/28 15:00|auto] 第二希望を「鈴木（第二希望）」として分けました（家賃の上限 80000）";
  const parentC: SecondPrefParent = {
    id: "p-0003", customer_name: "鈴木", status: "hot", account: null, assignee: null, parent_customer_id: null,
    desired_area: "江坂駅", floor_plan: "1LDK", rent_max: 70000, walk_minutes: 10,
    additional_conditions: `[12/20 10:00|staff] 角部屋が良い\n${NOTE2}`,
  };
  const tC = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "第一希望 7万 第二希望 8万", area: "第一希望 江坂駅 第二希望 千里中央駅 第三希望 豊中駅" }, env: ON })!;
  t("第三（地域だけ）: 段 1・2・3 がそろう", JSON.stringify(tC.tiers.map((x) => x.rank)) === "[1,2,3]", tC.tiers.map((x) => [x.rank, x.changed]));
  const c2 = planSecondPrefChild(parentC, tC, NOW), c3 = planThirdPrefChild(parentC, tC, NOW);
  t("第三（地域だけ）: 第二希望の行は家賃 8万・千里中央駅（言った値）", isPlan(c2) && c2.fields.rent_max === 80000 && c2.meta.items.rent_max?.state === "stated" && c2.fields.desired_area === "千里中央駅", isPlan(c2) ? c2.fields : c2);
  t("第三で地域だけ言った→家賃・間取りは第一の値（第二の 8万 でない）・same_as_first",
    isPlan(c3) && c3.fields.desired_area === "豊中駅" && c3.meta.items.desired_area?.state === "stated" &&
    c3.fields.rent_max === 70000 && c3.meta.items.rent_max?.state === "same_as_first" && c3.fields.floor_plan === "1LDK" && c3.meta.items.floor_plan?.state === "same_as_first" && c3.fields.walk_minutes === 10,
    isPlan(c3) ? { f: c3.fields, rent: c3.meta.items.rent_max } : c3);
  if (isPlan(c2) && isPlan(c3)) {
    const child2 = clone(c2.fields) as Record<string, unknown>, child3 = clone(c3.fields) as Record<string, unknown>;
    const moved = { ...parentC, rent_max: 75000 };
    const s3 = syncSecondPrefChild(child3, c3.meta, moved, c3, LATER);
    t("第一の家賃が変わる→第三も合わせる（第二の値に引っぱられない）", !!s3 && s3.update.rent_max === 75000 && s3.meta.items.rent_max?.value === 75000 && s3.meta.rank === 3, s3?.update);
    const s2 = syncSecondPrefChild(child2, c2.meta, moved, c2, LATER);
    t("第一の家賃が変わる→第二の言った 8万 はそのまま", !s2 || !("rent_max" in s2.update), s2?.update);
    // スタッフが第三希望の行の家賃を直した → manual で止める（第一が変わっても上書きしない）
    const s3m = syncSecondPrefChild({ ...child3, rent_max: 72000 }, c3.meta, parentC, c3, LATER);
    t("第三: スタッフの直しは manual", !!s3m && s3m.meta.items.rent_max?.src === "manual" && !("rent_max" in s3m.update), s3m?.meta.items.rent_max);
    const s3m2 = s3m && syncSecondPrefChild({ ...child3, rent_max: 72000 }, s3m.meta, moved, c3, LATER);
    t("第三: 直した欄は第一が変わっても上書きしない", !s3m2 || !("rent_max" in s3m2.update), s3m2?.update);
    // (2) 追加条件: 第一と同じで写す・分けた書き添えの行は外す（第二・第三とも）
    t("追加条件: 第二希望の行は第一の追加条件（分けた書き添えの行は外す）", child2.additional_conditions === "[12/20 10:00|staff] 角部屋が良い" && c2.meta.items.additional_conditions?.state === "same_as_first", child2.additional_conditions);
    t("追加条件: 第三希望の行も同じ（第二の書き添えを写さない）", child3.additional_conditions === "[12/20 10:00|staff] 角部屋が良い" && c3.meta.items.additional_conditions?.state === "same_as_first", child3.additional_conditions);
    const withThirdNote = { ...parentC, additional_conditions: `${parentC.additional_conditions}\n[12/28 15:01|auto] 第三希望を「鈴木（第三希望）」として分けました` };
    t("追加条件: 親に第三の書き添えが足されても合わせ直さない（同じ）", syncSecondPrefChild(child3, c3.meta, withThirdNote, c3, LATER) === null);
    const staffMore = { ...withThirdNote, additional_conditions: `${withThirdNote.additional_conditions}\n[12/28 16:00|staff] 南向き` };
    const sA = syncSecondPrefChild(child2, c2.meta, staffMore, c2, LATER);
    t("追加条件: 第一の追加条件が増えたら合わせる（書き添えの行は外したまま）", !!sA && sA.update.additional_conditions === "[12/20 10:00|staff] 角部屋が良い\n[12/28 16:00|staff] 南向き", sA?.update);
    const sB = syncSecondPrefChild({ ...child2, additional_conditions: "子の行だけのメモ" }, c2.meta, staffMore, c2, LATER);
    t("追加条件: 子の行で直した追加条件は manual（上書きしない）", !!sB && sB.meta.items.additional_conditions?.src === "manual" && !("additional_conditions" in sB.update), sB?.update);
  }
  // withoutPrefNoteLines（悪い入力も）
  t("書き添えを外す: 書き添えだけ→null", withoutPrefNoteLines(NOTE2) === null);
  t("書き添えを外す: 書き添えの無い文はそのまま（同じ文字）", withoutPrefNoteLines("角部屋\n\n南向き ") === "角部屋\n\n南向き ");
  t("書き添えを外す: CRLF でも外す", withoutPrefNoteLines(`角部屋\r\n${NOTE2}\r\n南向き`) === "角部屋\n南向き");
  t("書き添えを外す（悪い入力）: スタッフの行・物置の書き添え・文の途中の言葉は外さない",
    withoutPrefNoteLines("[12/28 15:00|staff] 第二希望を「x」として分けました") === "[12/28 15:00|staff] 第二希望を「x」として分けました" &&
    withoutPrefNoteLines("[12/28 15:00|auto] 物置を「x（物置）」として分けました") === "[12/28 15:00|auto] 物置を「x（物置）」として分けました" &&
    withoutPrefNoteLines("メモ: [12/28 15:00|auto] 第二希望を「x」として分けました") === "メモ: [12/28 15:00|auto] 第二希望を「x」として分けました");
  t("書き添えを外す: secondPrefNoteLine の形そのものを外す（第二・第三）", isPlan(c3) && isPlan(c2) &&
    withoutPrefNoteLines(`a\n${secondPrefNoteLine("12/28 15:00", "鈴木（第三希望）", c3.meta)}\n${secondPrefNoteLine("12/28 15:00", "鈴木（第二希望）", c2.meta)}`) === "a");
  t("写す値: 追加条件の無い親は null・ほかの列はそのまま", parentValueOf({ ...parentC, additional_conditions: null }, "additional_conditions") === null && parentValueOf(parentC, "rent_max") === 70000 && parentValueOf(null, "rent_max") === null);
  t("列: 追加条件が写す列に入った", (SECOND_PREF_COLUMNS as ReadonlyArray<string>).includes("additional_conditions") && !AREA_LINKED_COLUMNS.includes("additional_conditions"));
}

console.log(`second-pref-child: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
