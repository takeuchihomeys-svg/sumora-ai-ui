// app/lib/__tests__/second-pref-child-server.test.ts — 第二希望の行を作る・合わせる・API の印（DB は手元の作り物・SECOND_PREF_CHILD・2026-12-27 統括役）
//   合成データだけ（名前・駅・間取り・額は形だけ写して替えた）。本番の DB には繋がない。
//   竹内さんの決め: a4fa6861（言った時だけ）・05e032a2（独立した項目）・493462d9（第一と同じ項目を全部埋める）・0d3f4fd4（AIX（選択）／AIX（自動））
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import {
  routeSecondPrefAfterWrite, withSecondPrefFieldsFor, secondPrefTiersForApi, secondPrefForApi, secondPrefSentIdsFor, prefFieldsForApi,
} from "../second-pref-child-server";
import { secondPrefMetaOf } from "../second-pref-child";
import { loadConditionTiers } from "../condition-tiers-server";
import { listStoredTiersOf } from "../condition-tiers-store";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

type R = Record<string, unknown> & { id: string };
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
/** 手元の作り物の DB（property_customers 1つ）: select／eq／not is null／in／limit／maybeSingle／single／insert().select().single()／update().eq() */
function fakeDb(rows: R[]) {
  const calls: string[] = [];
  let seq = 0;
  const pathOf = (row: R, path: string): unknown => {
    const parts = path.split(/->>?/);
    let v: unknown = row[parts[0]];
    for (const k of parts.slice(1)) v = v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined;
    return v ?? null;
  };
  const project = (row: R, cols: string): R => {
    const out: R = clone(row);
    for (const spec of cols.split(",").map((s) => s.trim())) {
      const m = spec.match(/^(\w+):(.+)$/);
      if (m) out[m[1]] = pathOf(row, m[2]);
    }
    return out;
  };
  class Q {
    filters: Array<(r: R) => boolean> = [];
    lim: number | null = null;
    mode: "select" | "update" | "insert" = "select";
    cols = "*";
    patch: Record<string, unknown> | null = null;
    ins: Record<string, unknown> | null = null;
    select(c = "*") { this.cols = c; return this; }
    eq(k: string, v: unknown) { this.filters.push((r) => r[k] != null && String(r[k]) === String(v)); return this; }
    not(k: string, op: string, v: unknown) { if (op === "is" && v === null) this.filters.push((r) => r[k] != null); return this; }
    in(k: string, arr: unknown[]) { const s = new Set(arr.map(String)); this.filters.push((r) => s.has(String(r[k]))); return this; }
    limit(n: number) { this.lim = n; return this; }
    off = 0;
    order(_k: string) { return this; }
    range(from: number, to: number) { this.off = from; this.lim = to - from + 1; return this; }
    update(p: Record<string, unknown>) { this.mode = "update"; this.patch = p; return this; }
    insert(o: Record<string, unknown>) { this.mode = "insert"; this.ins = o; return this; }
    run(): { data: R[] | null; error: null } {
      if (this.mode === "insert") {
        const id = `c-${String(++seq).padStart(4, "0")}`;
        const r: R = { ...clone(this.ins ?? {}), id };
        rows.push(r);
        calls.push(`insert ${id}`);
        return { data: [project(r, this.cols)], error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.mode === "update") {
        for (const r of hit) Object.assign(r, clone(this.patch ?? {}));
        calls.push(`update ${hit.map((r) => r.id).join(",")} ${Object.keys(this.patch ?? {}).sort().join(",")}`);
        return { data: null, error: null };
      }
      calls.push(`select ${this.cols.slice(0, 24)}`);
      return { data: (this.lim != null ? hit.slice(this.off, this.off + this.lim) : hit.slice(this.off)).map((r) => project(r, this.cols)), error: null };
    }
    maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: null }); }
    single() { return this.maybeSingle(); }
    then<A, B>(res: (v: { data: R[] | null; error: null }) => A, rej?: (e: unknown) => B) { return Promise.resolve(this.run()).then(res, rej); }
  }
  return { db: { from: () => new Q() } as unknown as SupabaseClient, rows, calls };
}

const ON = { SECOND_PREF_CHILD: "on", SECOND_PREF_CUSTOMER_ONLY: "on", RENT_SECOND_TIER: "on" };
const ONLY_CUSTOMER = { SECOND_PREF_CUSTOMER_ONLY: "on", RENT_SECOND_TIER: "on" };
const SAY = "収納は広めが希望。1DKが第1希望どこも無ければ1Kが第2希望でお願いします";
const tiersOf = (cols: Record<string, unknown>, env: Record<string, string> = ON): ConditionTiers =>
  buildConditionTiers({ columns: { floor_plan: cols.floor_plan, rent_max: cols.rent_max, desired_area: cols.desired_area, walk_minutes: cols.walk_minutes } as never, texts: [SAY], env })!;
const parentRow = (): R => ({
  id: "p-0001", customer_name: "山田", status: "hot", account: "acc-1", assignee: "担当A", parent_customer_id: null, profile_label: null,
  additional_conditions: "[12/20 10:00|staff] 角部屋が良い", desired_area: "西区", floor_plan: "1DK", rent_max: 70000, walk_minutes: 10, building_age: 20,
  area_mode: "ward", town_names: ["北堀江"], desired_area_note: "西区の北の方", pet: false, preferences: "収納広め", condition_tiers: null,
});

(async () => {
  // ── off: 何もしない
  {
    const f = fakeDb([parentRow()]);
    const r = await routeSecondPrefAfterWrite(f.db, { id: "p-0001", parent_customer_id: null }, tiersOf(parentRow()), {});
    t("off: 呼ぶ側の保存を続ける・何もしない", r.handled === false && r.action === "off" && f.calls.length === 0, { r, calls: f.calls });
  }

  // ── 作る → 同じ → 第一希望に合わせる → スタッフの直し → 直しは上書きしない
  const f = fakeDb([parentRow()]);
  const r1 = await routeSecondPrefAfterWrite(f.db, { id: "p-0001", parent_customer_id: null }, tiersOf(parentRow()), ON);
  const kid = () => f.rows.find((x) => x.profile_label === "第二希望")!;
  t("作る: 呼ぶ側は第一希望の段の保存を続ける（handled false）", r1.handled === false && r1.action === "created" && !!r1.childId, r1);
  t("作る: 1行だけ足した", f.rows.length === 2 && f.calls.filter((c) => c.startsWith("insert")).length === 1, f.calls);
  {
    const c = kid();
    t("作る: 名前・印・親", c.customer_name === "山田（第二希望）" && c.parent_customer_id === "p-0001" && c.status === "hot" && c.account === "acc-1", c);
    t("作る: 間取りはお客様の第二希望 1K・ほかは第一と同じ", c.floor_plan === "1K" && c.rent_max === 70000 && c.desired_area === "西区" && c.walk_minutes === 10 && c.building_age === 20 && c.preferences === "収納広め", c);
    const ct = c.condition_tiers as Record<string, unknown>;
    const tiers = (ct?.tiers ?? []) as Array<{ rank: number }>;
    t("作る: 保存した段は第一だけ（第二希望の行の中で第二へ進まない）・言った第二希望だけの作り方の印", tiers.length > 0 && tiers.every((x) => x.rank === 1) && ct.second_rule === "customer_only" && !!ct.at, ct);
    const m = secondPrefMetaOf(ct);
    t("作る: 印 second_pref（言った・第一と同じ・探してよい）", !!m && m.items.floor_plan?.state === "stated" && m.items.rent_max?.state === "same_as_first" && m.hold === null, m);
  }
  {
    const p = f.rows.find((x) => x.id === "p-0001")!;
    const note = String(p.additional_conditions);
    t("作る: 親の追加条件に1行（前の行は残す）", note.startsWith("[12/20 10:00|staff] 角部屋が良い\n") && note.includes("第二希望を「山田（第二希望）」として分けました") && note.includes("間取り 1K"), note);
  }
  const r2 = await routeSecondPrefAfterWrite(f.db, { id: "p-0001", parent_customer_id: null }, tiersOf(parentRow()), ON);
  t("同じ: もう1度書いても作らない・書かない", r2.action === "same" && f.rows.length === 2 && f.calls.filter((c) => c.startsWith("insert")).length === 1, { r2, calls: f.calls });
  t("同じ: 親の1行は増えない", (String(f.rows.find((x) => x.id === "p-0001")!.additional_conditions).match(/として分けました/g) ?? []).length === 1);

  // 第一希望の家賃が変わった → 第二希望の行も合わせる（言っていない項目は第一と同じ）
  Object.assign(f.rows.find((x) => x.id === "p-0001")!, { rent_max: 75000 });
  const r3 = await routeSecondPrefAfterWrite(f.db, { id: "p-0001", parent_customer_id: null }, tiersOf({ ...parentRow(), rent_max: 75000 }), ON);
  t("合わせる: 家賃は第一希望に合わせる", r3.action === "synced" && kid().rent_max === 75000 && kid().floor_plan === "1K", { r3, kid: kid() });
  t("合わせる: 印の値も新しい額", secondPrefMetaOf(kid().condition_tiers)?.items.rent_max?.value === 75000, secondPrefMetaOf(kid().condition_tiers)?.items.rent_max);

  // スタッフが第二希望の行の徒歩を直した → 第二希望の行の書いた後の口
  Object.assign(kid(), { walk_minutes: 5 });
  const r4 = await routeSecondPrefAfterWrite(f.db, { id: kid().id, parent_customer_id: "p-0001", profile_label: "第二希望" }, null, ON);
  t("直し: 第二希望の行は呼ぶ側の保存を止める（handled true）", r4.handled === true && r4.saved === true, r4);
  t("直し: 印は manual（スタッフが直した）・値は 5", secondPrefMetaOf(kid().condition_tiers)?.items.walk_minutes?.src === "manual" && kid().walk_minutes === 5, secondPrefMetaOf(kid().condition_tiers)?.items.walk_minutes);
  const r4b = await routeSecondPrefAfterWrite(f.db, { id: kid().id, parent_customer_id: "p-0001", profile_label: "第二希望" }, null, ON);
  t("直し: もう1度は書かない（同じ）", r4b.handled === true && r4b.action === "same" && r4b.saved === false, r4b);

  // 第一希望の徒歩が変わっても、スタッフが直した第二希望の徒歩は上書きしない
  Object.assign(f.rows.find((x) => x.id === "p-0001")!, { walk_minutes: 15 });
  await routeSecondPrefAfterWrite(f.db, { id: "p-0001", parent_customer_id: null }, tiersOf({ ...parentRow(), rent_max: 75000, walk_minutes: 15 }), ON);
  t("直し: 第一希望が変わってもスタッフの直しは残す", kid().walk_minutes === 5, kid());

  // 第一希望の読みから第二希望が消えても、第二希望の行は消さない
  const r5 = await routeSecondPrefAfterWrite(f.db, { id: "p-0001", parent_customer_id: null }, buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 75000 } as never, texts: ["1DKでお願いします"], env: ON }), ON);
  t("消さない: 第二希望が読めなくなっても行は残す", f.rows.length === 2 && !!kid() && r5.action !== "error", { r5, n: f.rows.length });

  // ── 物置の行（第二希望でない子）は触らない
  {
    const g = fakeDb([parentRow(), { id: "s-0001", customer_name: "山田（物置）", parent_customer_id: "p-0001", profile_label: "物置", status: "hot" }]);
    const r = await routeSecondPrefAfterWrite(g.db, { id: "s-0001", parent_customer_id: "p-0001", profile_label: "物置" }, null, ON);
    t("物置: 触らない（呼ぶ側の保存を続ける）", r.handled === false && r.action === "skip" && g.calls.length === 0, { r, calls: g.calls });
  }
  // ── 手で作った第二希望の行（印 second_pref が無い）は触らない
  {
    const g = fakeDb([parentRow(), { id: "h-0001", customer_name: "山田（第二希望）", parent_customer_id: "p-0001", profile_label: "第二希望", status: "hot", floor_plan: "1R", condition_tiers: null }]);
    const r = await routeSecondPrefAfterWrite(g.db, { id: "p-0001", parent_customer_id: null }, tiersOf(parentRow()), ON);
    t("手で作った行: 触らない・作り足さない", r.action === "skip" && g.rows.length === 2 && g.rows[1].floor_plan === "1R" && !g.calls.some((c) => c.startsWith("update") || c.startsWith("insert")), { r, calls: g.calls });
  }
  // ── 第二希望を言っていない人には作らない（推測の第二＝家賃+1万 だけの人）
  {
    const g = fakeDb([{ ...parentRow(), id: "p-0004" }]);
    const t4 = buildConditionTiers({ columns: { floor_plan: "1K", rent_max: 60000, desired_area: "北区" } as never, texts: ["1Kで6万までです"], env: { RENT_SECOND_TIER: "on" } });
    const r = await routeSecondPrefAfterWrite(g.db, { id: "p-0004", parent_customer_id: null }, t4, ON);
    t("言っていない人: 作らない", r.action === "skip" && g.rows.length === 1 && !g.calls.some((c) => c.startsWith("insert")), { r, calls: g.calls });
  }

  // ── 一覧の印（pref_label・display_name）と第二希望の行の状態
  {
    const rows = [
      { id: "p-0001", customer_name: "山田", status: "applying", parent_customer_id: null, profile_label: null },
      { id: kid().id, customer_name: "山田（第二希望）", status: "hot", parent_customer_id: "p-0001", profile_label: "第二希望" },
      { id: "o-0001", customer_name: "鈴木", status: "hot", parent_customer_id: null, profile_label: null },
    ];
    const out = await withSecondPrefFieldsFor(f.db, rows, ON) as Array<Record<string, unknown>>;
    t("一覧: 第一希望の行は「山田（第一希望）」・第二希望の行の id", out[0].pref_label === "第一希望" && out[0].display_name === "山田（第一希望）" && out[0].second_pref_child_id === kid().id, out[0]);
    t("一覧: 第二希望の行は「山田（第二希望）」・第一希望の行の id", out[1].pref_label === "第二希望" && out[1].display_name === "山田（第二希望）" && out[1].second_pref_parent_id === "p-0001", out[1]);
    t("一覧: 第一希望が申込中なら第二希望の行も申込中（探さない）", out[1].status === "applying" && out[1].second_pref_parent_status === "applying", out[1]);
    t("一覧: 第二希望の無い人はそのまま（第二希望があると見せない）", out[2].pref_label === null && out[2].display_name === "鈴木" && out[2].second_pref_child_id === null, out[2]);
    const only = await withSecondPrefFieldsFor(f.db, [rows[1]], ON) as Array<Record<string, unknown>>;
    t("一覧: 第一希望の行が一覧に無い時は状態を読みに行く", only[0].second_pref_parent_status === "hot" && only[0].status === "hot", only[0]);
    const off = await withSecondPrefFieldsFor(f.db, rows, {});
    t("一覧: off は行をそのまま返す", off === rows && !("pref_label" in rows[0]), off);
    // 一覧の行の保存した段（列 condition_tiers）も、第二希望の行がある人は第二の段を外す（?id= と同じ）
    const stored2 = { v: 1, at: "x", source: "form", tiers: [{ rank: 1, floor_plans: ["1DK"], line: "第一: 1DK" }, { rank: 2, floor_plans: ["1K"], line: "第二: 1K", origin: "customer" }], retry: { minResults: 5 } };
    const withCt = await withSecondPrefFieldsFor(f.db, [{ ...rows[0], condition_tiers: stored2 }, { ...rows[2], condition_tiers: stored2 }], ON) as Array<Record<string, unknown>>;
    const ct0 = withCt[0].condition_tiers as { tiers: Array<{ rank: number }>; second_state?: string };
    const ct2 = withCt[1].condition_tiers as { tiers: Array<{ rank: number }> };
    t("一覧: 第一希望の行の段から第二を外す（second_state child）", ct0.tiers.every((x) => x.rank === 1) && ct0.second_state === "child", ct0);
    t("一覧: 第二希望の行が無い人の段はそのまま（ここでは触らない）", ct2.tiers.some((x) => x.rank === 2) && stored2.tiers.length === 2, ct2);
  }

  // ── 一覧の行の保存した段（SECOND_PREF_CUSTOMER_ONLY）: 古い作り方の第二は見せない
  {
    const old = { v: 1, at: "x", source: "columns", tiers: [{ rank: 1, floor_plans: ["1K"], line: "第一: 1K・家賃〜6万" }, { rank: 2, floor_plans: ["1K"], line: "第二: 1K・家賃〜7万", changed: ["rent_max"] }], retry: { minResults: 5 } };
    const neu = { ...old, second_rule: "customer_only" };
    const a = listStoredTiersOf(old, true) as { tiers: Array<{ rank: number }>; stored_stale?: string; second_state?: string };
    t("一覧の段: on で古い作り方の第二を外す・分からないと印", a.tiers.length === 1 && a.tiers[0].rank === 1 && a.stored_stale === "second_rule" && a.second_state === "unknown", a);
    t("一覧の段: off はそのまま", listStoredTiersOf(old, false) === old);
    t("一覧の段: 新しい作り方（言った第二だけ）はそのまま", listStoredTiersOf(neu, true) === neu);
    t("一覧の段: 段でない値・空はそのまま", listStoredTiersOf(null, true) === null && listStoredTiersOf({ pref_map: {} }, true) !== null);
    const one = { ...old, tiers: [old.tiers[0]] };
    t("一覧の段: 第二の無い古い段はそのまま", listStoredTiersOf(one, true) === one);
  }

  // ── API の1人の段
  {
    const pt = tiersOf(parentRow()) as unknown as Record<string, unknown>;
    const asParent = await secondPrefTiersForApi(f.db, { id: "p-0001", parent_customer_id: null }, pt, ON) as Record<string, unknown>;
    const pTiers = asParent.tiers as Array<{ rank: number }>;
    t("段: 第二希望の行がある第一希望は第二の段を外す", pTiers.every((x) => x.rank === 1) && asParent.second_state === "child" && asParent.second_pref_child_id === kid().id, asParent);
    t("段: 元の段は書き換えない", (pt.tiers as Array<{ rank: number }>).some((x) => x.rank === 2));
    const asChild = await secondPrefTiersForApi(f.db, { id: kid().id, parent_customer_id: "p-0001", profile_label: "第二希望" }, pt, ON) as Record<string, unknown>;
    t("段: 第二希望の行は self・第二の段なし", asChild.second_state === "self" && asChild.second_of === "p-0001" && (asChild.tiers as Array<{ rank: number }>).every((x) => x.rank === 1), asChild);
    const g = fakeDb([{ ...parentRow(), id: "p-0009" }]);
    const noKid = await secondPrefTiersForApi(g.db, { id: "p-0009", parent_customer_id: null }, pt, ONLY_CUSTOMER) as Record<string, unknown>;
    t("段: 子の行を作らない間（CUSTOMER_ONLY だけ）は second_state has", noKid.second_state === "has", noKid.second_state);
    const derived = buildConditionTiers({ columns: { floor_plan: "1K", rent_max: 60000 } as never, texts: ["1Kで6万までです"], env: ONLY_CUSTOMER }) as unknown as Record<string, unknown>;
    const d2 = await secondPrefTiersForApi(g.db, { id: "p-0009", parent_customer_id: null }, derived, ONLY_CUSTOMER) as Record<string, unknown>;
    t("段: 言っていない人は第二の段なし・empty（第二希望があると見せない）", d2.second_state === "empty" && !(d2.tiers as Array<{ rank: number }>).some((x) => x.rank === 2), d2);
    const offT = await secondPrefTiersForApi(g.db, { id: "p-0009", parent_customer_id: null }, pt, {});
    t("段: off は段をそのまま返す", offT === pt, offT);
  }

  // ── 第二希望の行の印（API の second_pref）
  {
    const sp = secondPrefForApi(kid().condition_tiers);
    t("印: 項目ごとの状態・根拠・出どころ", !!sp && sp.items.floor_plan?.state === "stated" && sp.items.walk_minutes?.src === "manual" && sp.items.rent_max?.state === "same_as_first" && Array.isArray(sp.evidence), sp);
    t("印: 印の無い段は null", secondPrefForApi({ tiers: [] }) === null && secondPrefForApi(null) === null);
  }

  // ── 送付済みを見る行（第一希望と第二希望は同じ人＝両方で外す）
  {
    const g = fakeDb([...f.rows.map(clone), { id: "s-0001", customer_name: "山田（物置）", parent_customer_id: "p-0001", profile_label: "物置" }]);
    const k = kid().id;
    t("送付済み: 第二希望の行は自分＋第一希望", JSON.stringify(await secondPrefSentIdsFor(g.db, k, ON)) === JSON.stringify([k, "p-0001"]));
    t("送付済み: 第一希望の行は自分＋第二希望（物置は入れない）", JSON.stringify(await secondPrefSentIdsFor(g.db, "p-0001", ON)) === JSON.stringify(["p-0001", k]));
    t("送付済み: 物置の行は自分だけ（今まで通り）", JSON.stringify(await secondPrefSentIdsFor(g.db, "s-0001", ON)) === JSON.stringify(["s-0001"]));
    // 2026-12-28 #2024 ③: 子の行は兄弟の行（第三希望）も読む＝on の3回で読みは 5回（自分3回＋第二の行の兄弟1回＋第一の行の子1回）・off は増やさない
    t("送付済み: off は自分だけ・読まない", JSON.stringify(await secondPrefSentIdsFor(g.db, k, {})) === JSON.stringify([k]) && g.calls.filter((c) => c.startsWith("select")).length === 5, g.calls);
  }

  // ── 2026-12-28 #2024 ③（統括役 12/28 15時台の足し）: 第三希望の行は言っていない欄を第一希望の今の値で持つ（第二希望の行の値ではない）・追加条件も写す
  {
    const first = {
      id: "p-0003", customer_name: "鈴木", status: "hot", account: "acc-3", assignee: null, parent_customer_id: null, profile_label: null,
      additional_conditions: "[12/20 10:00|staff] 角部屋が良い", desired_area: "江坂駅", floor_plan: "1LDK", rent_max: 70000, walk_minutes: 10, condition_tiers: null,
    };
    const h = fakeDb([first]);
    const tC = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "第一希望 7万 第二希望 8万", area: "第一希望 江坂駅 第二希望 千里中央駅 第三希望 豊中駅" }, env: ON })!;
    const r = await routeSecondPrefAfterWrite(h.db, { id: "p-0003", parent_customer_id: null }, tC, ON);
    const k2 = () => h.rows.find((x) => x.profile_label === "第二希望");
    const k3 = () => h.rows.find((x) => x.profile_label === "第三希望");
    t("第三（作る）: 第二・第三の行を1つずつ作る", r.action === "created" && h.rows.length === 3 && !!k2() && !!k3() && h.calls.filter((c) => c.startsWith("insert")).length === 2, { r, calls: h.calls });
    t("第三（作る）: 第三希望の行は地域だけ言った→家賃・間取りは第一（第二の 8万 でない）",
      k3()?.desired_area === "豊中駅" && k3()?.rent_max === 70000 && k3()?.floor_plan === "1LDK" && k2()?.rent_max === 80000 && k3()?.parent_customer_id === "p-0003" && k3()?.customer_name === "鈴木（第三希望）", { k2: k2()?.rent_max, k3: k3() });
    t("第三（作る）: 追加条件は第一の物（分けた書き添えの行は写さない・第二の行の書き添えも第三へ写さない）",
      k2()?.additional_conditions === "[12/20 10:00|staff] 角部屋が良い" && k3()?.additional_conditions === "[12/20 10:00|staff] 角部屋が良い", { k2: k2()?.additional_conditions, k3: k3()?.additional_conditions });
    const note = String(h.rows.find((x) => x.id === "p-0003")!.additional_conditions);
    t("第三（作る）: 親の追加条件に第二・第三の書き添えが1行ずつ", note.includes("第二希望を「鈴木（第二希望）」として分けました") && note.includes("第三希望を「鈴木（第三希望）」として分けました") && note.startsWith("[12/20 10:00|staff] 角部屋が良い\n"), note);
    const again = await routeSecondPrefAfterWrite(h.db, { id: "p-0003", parent_customer_id: null }, tC, ON);
    t("第三（同じ）: もう1度書いても作らない・書き添えで合わせ直さない", again.action === "same" && h.rows.length === 3, again);
    // 第一の家賃が変わる → 第三も合わせる（第二の言った 8万 に引っぱられない）・第二の 8万 はそのまま
    Object.assign(h.rows.find((x) => x.id === "p-0003")!, { rent_max: 75000 });
    const moved = await routeSecondPrefAfterWrite(h.db, { id: "p-0003", parent_customer_id: null }, tC, ON);
    t("第三（合わせる）: 第一の家賃が変わる→第三も 7.5万・第二は 8万 のまま", moved.action === "synced" && k3()?.rent_max === 75000 && k2()?.rent_max === 80000, { moved, k2: k2()?.rent_max, k3: k3()?.rent_max });
    // 第一の追加条件が増える → 子の行も合わせる（書き添えの行は外したまま）
    const p3 = h.rows.find((x) => x.id === "p-0003")!;
    Object.assign(p3, { additional_conditions: `${String(p3.additional_conditions)}\n[12/28 16:00|staff] 南向き` });
    await routeSecondPrefAfterWrite(h.db, { id: "p-0003", parent_customer_id: null }, tC, ON);
    t("第三（合わせる）: 追加条件の新しい行も第二・第三へ（書き添えは外す）",
      k3()?.additional_conditions === "[12/20 10:00|staff] 角部屋が良い\n[12/28 16:00|staff] 南向き" && k2()?.additional_conditions === "[12/20 10:00|staff] 角部屋が良い\n[12/28 16:00|staff] 南向き", { k2: k2()?.additional_conditions, k3: k3()?.additional_conditions });
    // 送付済み: 第三希望の行は自分＋第一＋第二（同じ人）・名前と引数は今のまま
    const sent3 = await secondPrefSentIdsFor(h.db, String(k3()!.id), ON);
    t("送付済み: 第三希望の行は自分＋第一＋第二", JSON.stringify(sent3) === JSON.stringify([String(k3()!.id), "p-0003", String(k2()!.id)]), sent3);
    const sent1 = await secondPrefSentIdsFor(h.db, "p-0003", ON);
    t("送付済み: 第一の行は自分＋第二＋第三", sent1.length === 3 && sent1[0] === "p-0003" && sent1.includes(String(k2()!.id)) && sent1.includes(String(k3()!.id)), sent1);
    // search-params の印（第6版 ■5: 一覧・?id= と同じ名前・off は null＝欄を出さない）
    const pf3 = await prefFieldsForApi(h.db, { id: String(k3()!.id), customer_name: String(k3()!.customer_name), profile_label: "第三希望", parent_customer_id: "p-0003", status: "hot" }, ON);
    t("search-params の印: 第三希望の行は pref_rank 3・名前・親・要確認なし・第一の状態", !!pf3 && pf3.pref_rank === 3 && pf3.pref_label === "第三希望" && pf3.display_name === "鈴木（第三希望）" && pf3.second_pref_parent_id === "p-0003" && pf3.second_pref_hold === null && pf3.second_pref_parent_status === "hot", pf3);
    const pf1 = await prefFieldsForApi(h.db, { id: "p-0003", customer_name: "鈴木", profile_label: null, parent_customer_id: null, status: "hot" }, ON);
    t("search-params の印: 第一の行は pref_rank 1・second_pref_child_id と third_pref_child_id", !!pf1 && pf1.pref_rank === 1 && pf1.second_pref_child_id === String(k2()!.id) && pf1.third_pref_child_id === String(k3()!.id) && pf1.display_name === "鈴木（第一希望）", pf1);
    const before = h.calls.length;
    t("search-params の印: off は null・読まない", (await prefFieldsForApi(h.db, { id: "p-0003", customer_name: "鈴木", profile_label: null, parent_customer_id: null }, {})) === null && h.calls.length === before);
    const fsx = await import("node:fs");
    const sp = fsx.readFileSync(`${__dirname}/../../api/property-brain/search-params/route.ts`, "utf8");
    t("配線: search-params は印を一覧と同じ作り方で出す（customer_name と status も読む）", sp.includes("prefOut = await spSrv.prefFieldsForApi(supabase, row as never)") && sp.includes("...(prefOut ?? {})") && sp.includes('.select("id, customer_name, status, parent_customer_id, profile_label,'));
  }

  // ── 段を作る1か所: 第二希望の行は自分の欄だけ（親の会話のフォームを読まない）
  {
    const g = fakeDb([...f.rows.map(clone)]);
    const c = clone(kid());
    const env = { ...ON, PROPERTY_CONDITION_TIERS: "on" };
    const lt = await loadConditionTiers(g.db, c as never, env) as unknown as Record<string, unknown> | null;
    t("段の1か所: 第二希望の行は欄だけで作る（会話を読まない）・self", !!lt && lt.second_state === "self" && lt.second_of === "p-0001" && !g.calls.length, { lt: lt && { s: lt.second_state }, calls: g.calls });
    const noLabel = { ...c } as Record<string, unknown>;
    delete noLabel.profile_label;
    const lt2 = await loadConditionTiers(g.db, noLabel as never, env) as unknown as Record<string, unknown> | null;
    t("段の1か所: 印を選んでいない呼び方は印を1回読む", !!lt2 && lt2.second_state === "self" && g.calls.length === 1, g.calls);
  }

  console.log(`second-pref-child-server: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
