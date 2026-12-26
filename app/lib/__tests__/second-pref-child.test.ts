// app/lib/__tests__/second-pref-child.test.ts — お客様が言った第二希望を別の行「○○（第二希望）」にする計画（SECOND_PREF_CHILD・2026-12-27 統括役）
//   合成データだけ（名前・駅・間取り・額は形だけ写して替えた）。竹内さんの決め: a4fa6861（言った時だけ）・05e032a2（独立した項目）・493462d9（第一と同じ項目を全部埋める）
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import {
  secondPrefChildOn, customerSecondTierOf, planSecondPrefChild, secondPrefMetaOf, syncSecondPrefChild, secondStateOf,
  parentTiersWithoutSecond, secondPrefNoteLine, SECOND_PREF_COLUMNS, AREA_LINKED_COLUMNS, type SecondPrefPlan, type SecondPrefParent,
} from "../second-pref-child";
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

// ── 2026-12-27 統括役（本番の読みだけの数え: 作る候補 12人のうち「第二希望」と書いたのは 2人・残り 10人は幅の言葉）:
//   「〜も検討可」「〜でも大丈夫」だけの人は第二希望の行を作らない（広げて検索で補う・誤解させない KB a4fa6861）
{
  const tW = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["西区が希望です。北区も検討可です"], env: ON })!;
  const w2 = tW.tiers.find((x) => x.rank === 2);
  t("幅の言葉: 第二希望と書いていない（said が無い）", !(w2?.said ?? []).length, w2);
  const pW = planSecondPrefChild(parentA, tW, NOW);
  t("幅の言葉: 「〜も検討可」だけの人は作らない（not_stated か no_second）", !isPlan(pW) && ["not_stated", "no_second"].includes(String((pW as { skip?: string }).skip)), pW);
  const tR = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["家賃は7万までで、8万程も検討可です"], env: ON })!;
  const pR = planSecondPrefChild(parentA, tR, NOW);
  t("幅の言葉: 家賃の「〜も検討可」だけの人も作らない", !isPlan(pR), { tiers: tR.tiers, pR });
}
{
  // 「第2希望」と書いた間取り＋同じ人の幅の言葉（エリア）: 値にするのは書いた間取りだけ・エリアは第一と同じ
  const tM = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["1DKが第1希望どこも無ければ1Kが第2希望でお願いします。北区も検討可です"], env: ON })!;
  const pM = planSecondPrefChild(parentA, tM, NOW);
  t("混ざり: 計画ができる（書いた間取りがある）", isPlan(pM), pM);
  if (isPlan(pM)) {
    t("混ざり: 間取りは書いた 1K だけ", pM.fields.floor_plan === "1K" && pM.meta.items.floor_plan?.state === "stated", pM.meta.items.floor_plan);
    t("混ざり: エリアは幅の言葉を混ぜず第一と同じ", pM.fields.desired_area === "西区" && pM.meta.items.desired_area?.state === "same_as_first", pM.meta.items.desired_area);
    t("混ざり: 家賃も第一と同じ", pM.fields.rent_max === 70000 && pM.meta.items.rent_max?.state === "same_as_first", pM.meta.items.rent_max);
    t("混ざり: 根拠に幅の言葉（北区も検討可）を入れない", !pM.meta.evidence.some((x) => x.includes("北区")) && !String(pM.meta.items.rent_max?.quote ?? "").includes("北区"), pM.meta.evidence);
  }
}

console.log(`second-pref-child: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
