// 2026-12-23 W2（台帳 #1481・LIST_PAGE_PARALLEL）: 一覧の1ページの読みを同時にしても、off と同じ中身を返すか（偽の DB で順番と結果を見る）
//   統括役の点検（12/23）: 同じお客様に会話が2本以上ある時、route の convMap は後の行が勝ち、toAccountsMap は読んだ順に並べる＝会話の行の並びまで off と同じでないといけない。
//   偽の DB は3つ: 表の順（物理の順）／渡した id の順に並べる／問いの id の数で同じお客様の会話の並びが逆になる（本物の DB で計画が変わる形）。どれでも on と off の会話の行が並びまで同じか見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadListPage, convIdsOfRows, sameIdList, type ListPageDb, type ListPageLoaded, type ActivityRow } from "../customer-list-page";

type Cust = { id: string; updated_at: string | null; parent_customer_id: string | null; name: string };
type Conv = { id: string; property_customer_id: string | null; updated_at: string; account: string };
type Focus = { property_customer_id: string; requested_at: string };
type World = { idx: Cust[]; full: Cust[]; conv: Conv[]; focus: Focus[]; idxError?: string; fullError?: string };
type Call = { name: string; ids?: string[]; doneAtStart: number };
type Order = "table" | "ids" | "plan";
const ORDERS: Order[] = ["table", "ids", "plan"];

/** 会話の問いの答えの並び（偽の DB の3つの形） */
function convAnswer(all: Conv[], ids: string[], order: Order): Conv[] {
  const hit = all.filter((c) => !!c.property_customer_id && ids.includes(c.property_customer_id));
  if (order === "table") return hit;
  if (order === "ids") return ids.flatMap((id) => hit.filter((c) => c.property_customer_id === id));
  // plan: 問いの id の数が奇数なら、同じお客様の会話の並びを逆にする（お客様の並びは表の順のまま）
  if (ids.length % 2 === 0) return hit;
  const byKey = new Map<string, Conv[]>();
  for (const c of hit) byKey.set(String(c.property_customer_id), [...(byKey.get(String(c.property_customer_id)) ?? []), c]);
  const used = new Map<string, number>();
  return hit.map((c) => { const k = String(c.property_customer_id); const arr = byKey.get(k)!; const i = used.get(k) ?? 0; used.set(k, i + 1); return arr[arr.length - 1 - i]; });
}

/** 偽の DB: 1回ごとに次のタスクで返す・始めた時に「もう終わった数」を記録する（同時に始めた物は同じ数になる） */
function fakeDb(w: World, order: Order = "table") {
  const calls: Call[] = [];
  let done = 0;
  const later = <T>(name: string, v: () => T, ids?: string[]): Promise<T> => {
    calls.push({ name, ids: ids ? [...ids] : undefined, doneAtStart: done });
    return new Promise<T>((res) => setTimeout(() => { done++; res(v()); }, 1));
  };
  const db: ListPageDb<Cust, Conv, Focus> = {
    focus: () => later("focus", () => w.focus),
    index: () => later("index", () => w.idxError ? { data: null, error: { message: w.idxError } } : { data: w.idx.map((c) => ({ id: c.id, updated_at: c.updated_at, parent_customer_id: c.parent_customer_id })) as ActivityRow[], error: null }),
    convIndex: () => later("convIndex", () => ({ data: w.conv.map((c) => ({ property_customer_id: c.property_customer_id, updated_at: c.updated_at })) })),
    columns: () => later("columns", () => "id,updated_at,parent_customer_id,name"),
    full: (_cols, ids) => later("full", () => w.fullError ? { data: null, error: { message: w.fullError } } : { data: w.full.filter((c) => ids.includes(c.id)), error: null }, ids),
    conv: (ids) => later("conv", () => ({ data: convAnswer(w.conv, ids, order) }), ids),
  };
  return { db, calls };
}

/** 返す一覧で効く形（route の toListRow と同じ読み方: 会話は後勝ち・アカウントは読んだ順に重ねず並べる） */
function shape(r: ListPageLoaded<Cust, Conv, Focus> | { ok: false; error: string }) {
  if (!r.ok) return { error: r.error };
  const convMap = new Map(r.convData.map((c) => [c.property_customer_id, c] as const));
  const acct = new Map<string, string[]>();
  for (const c of r.convData) { if (!c.property_customer_id) continue; const a = acct.get(c.property_customer_id) ?? []; if (!a.includes(c.account)) a.push(c.account); acct.set(c.property_customer_id, a); }
  return {
    cut: r.cut,
    convAt: [...r.convAt].sort(), focusAt: [...r.focusAt].sort(),
    rows: r.rows.map((c) => ({
      ...c,
      linked: (convMap.get(c.id) ?? (c.parent_customer_id ? convMap.get(c.parent_customer_id) : undefined))?.id ?? null,
      accounts: acct.get(c.id) ?? (c.parent_customer_id ? acct.get(c.parent_customer_id) ?? [] : []),
    })),
  };
}

let n = 0;
const t = async (name: string, f: () => Promise<void>) => { try { await f(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };

const base = (): World => {
  const cust: Cust[] = [
    { id: "A", updated_at: "2026-12-20T00:00:00Z", parent_customer_id: null, name: "a" },
    { id: "B", updated_at: "2026-12-19T00:00:00Z", parent_customer_id: "P", name: "b" },
    { id: "C", updated_at: "2026-12-18T00:00:00Z", parent_customer_id: null, name: "c" },
    { id: "P", updated_at: "2026-01-01T00:00:00Z", parent_customer_id: null, name: "p" },
    { id: "Q", updated_at: "2026-01-02T00:00:00Z", parent_customer_id: null, name: "q" },
    { id: "D", updated_at: "2026-12-01T00:00:00Z", parent_customer_id: null, name: "d" },
  ];
  return {
    idx: cust, full: cust,
    // 1人に会話が2つ（A・P はアカウント違い）・子 B は親 P の会話・Q は別の親
    conv: [
      { id: "cQ", property_customer_id: "Q", updated_at: "2026-12-10T00:00:00Z", account: "ギガ賃貸" },
      { id: "cA1", property_customer_id: "A", updated_at: "2026-12-05T00:00:00Z", account: "スモラ" },
      { id: "cP1", property_customer_id: "P", updated_at: "2026-12-03T00:00:00Z", account: "イエヤス" },
      { id: "cA2", property_customer_id: "A", updated_at: "2026-12-06T00:00:00Z", account: "イエヤス" },
      { id: "cP2", property_customer_id: "P", updated_at: "2026-12-02T00:00:00Z", account: "スモラ" },
      { id: "cC", property_customer_id: "C", updated_at: "2026-12-02T00:00:00Z", account: "スモラ" },
    ],
    focus: [{ property_customer_id: "D", requested_at: "2026-12-22T00:00:00Z" }],
  };
};

async function both(w: World, page = { offset: 0, limit: 3 }, order: Order = "table") {
  const off = fakeDb(w, order), on = fakeDb(w, order);
  const rOff = await loadListPage(off.db, page, false);
  const rOn = await loadListPage(on.db, page, true);
  return { off, on, rOff, rOn };
}
/** on と off の会話の行が並びまで同じ・返す形も同じ・会話の問いの最後の1回は off と同じ id の並び */
function sameAsOff(x: Awaited<ReturnType<typeof both>>, why: string) {
  assert.deepEqual(shape(x.rOn), shape(x.rOff), `${why}: 返す形`);
  if (x.rOn.ok && x.rOff.ok) assert.deepEqual(x.rOn.convData.map((c) => c.id), x.rOff.convData.map((c) => c.id), `${why}: 会話の行の並び`);
  const lastOn = x.on.calls.filter((c) => c.name === "conv").pop()?.ids, lastOff = x.off.calls.filter((c) => c.name === "conv").pop()?.ids;
  if (lastOff) assert.deepEqual(lastOn, lastOff, `${why}: 使った会話の問いが off と同じ id の並び`);
}

const scenarios: Array<{ name: string; make: () => World; reread: 0 | 1 }> = [
  { name: "いつもの形", make: base, reread: 0 },
  { name: "親が変わった（P→Q）", make: () => { const w = base(); w.full = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: "Q" } : c)); return w; }, reread: 1 },
  { name: "親が付いた（null→P）", make: () => { const w = base(); w.idx = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: null } : c)); return w; }, reread: 1 },
  { name: "親が外れた（P→null）", make: () => { const w = base(); w.full = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: null } : c)); return w; }, reread: 1 },
  { name: "並びの後に消えた行（A）", make: () => { const w = base(); w.full = w.idx.filter((c) => c.id !== "A"); return w; }, reread: 1 },
];

(async () => {
  for (const order of ORDERS) for (const s of scenarios) {
    await t(`${order}・${s.name}`, async () => {
      const x = await both(s.make(), { offset: 0, limit: 3 }, order);
      sameAsOff(x, `${order}・${s.name}`);
      assert.ok(x.rOn.ok && x.rOff.ok);
      if (!x.rOn.ok || !x.rOff.ok) return;
      assert.equal(x.rOff.rounds, 5, "off は順番に5回");
      assert.equal(x.rOn.reread, s.reread);
      assert.equal(x.rOn.rounds, 2 + s.reread, "on は同時に2回（組が変わった時だけ3回）");
    });
  }

  await t("いつもの形: 読む順番（off は1本ずつ・on は2段）と会話の問いの id", async () => {
    const { off, on, rOff } = await both(base());
    assert.ok(rOff.ok);
    if (!rOff.ok) return;
    assert.deepEqual(rOff.cut.ids, ["D", "A", "B"], "物件検索の印 → 行の更新の新しい順");
    assert.deepEqual(off.calls.map((c) => `${c.name}@${c.doneAtStart}`), ["focus@0", "index@1", "convIndex@1", "columns@3", "full@4", "conv@5"]);
    assert.deepEqual(on.calls.map((c) => `${c.name}@${c.doneAtStart}`), ["focus@0", "index@0", "convIndex@0", "columns@0", "full@4", "conv@4"]);
    assert.deepEqual(on.calls.find((c) => c.name === "conv")?.ids, ["D", "A", "B", "P"]);
  });

  await t("会話が2本の人（A: スモラ・イエヤス）: どの DB の並びでも on の選ぶ会話とアカウントの並びは off と同じ", async () => {
    for (const order of ORDERS) {
      const x = await both(base(), { offset: 0, limit: 3 }, order);
      const a = (shape(x.rOn) as { rows: Array<{ id: string; linked: string | null; accounts: string[] }> }).rows.find((r) => r.id === "A");
      const b = (shape(x.rOff) as { rows: Array<{ id: string; linked: string | null; accounts: string[] }> }).rows.find((r) => r.id === "A");
      assert.deepEqual(a, b, order);
    }
  });

  await t("親が変わった時は off と同じ id の並びで読み直す（足りない分だけを後ろに足さない）", async () => {
    const w = base();
    w.idx = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: null } : c));
    const { on } = await both(w, { offset: 0, limit: 3 }, "plan");
    assert.deepEqual(on.calls.filter((c) => c.name === "conv").map((c) => c.ids), [["D", "A", "B"], ["D", "A", "B", "P"]]);
  });

  await t("全員のページを順に（offset 0・3・6）: どのページも同じ・空のページは全列も会話も読まない", async () => {
    for (const order of ORDERS) for (const offset of [0, 3, 6]) sameAsOff(await both(base(), { offset, limit: 3 }, order), `${order}・offset=${offset}`);
    const { off, on, rOff } = await both(base(), { offset: 6, limit: 3 });
    assert.ok(rOff.ok && rOff.rows.length === 0 && rOff.cut.total === 6 && !rOff.cut.has_more);
    assert.ok(!off.calls.some((c) => c.name === "full" || c.name === "conv"), "off");
    assert.ok(!on.calls.some((c) => c.name === "full" || c.name === "conv"), "on");
  });

  await t("並びの読みの失敗・全列の読みの失敗は同じ文で返す", async () => {
    const w1 = base(); w1.idxError = "idx boom";
    const a = await both(w1);
    assert.deepEqual(a.rOn, a.rOff); assert.deepEqual(a.rOff, { ok: false, error: "idx boom" });
    assert.ok(!a.off.calls.some((c) => c.name === "full"), "off は並びの失敗で止まる");
    const w2 = base(); w2.fullError = "full boom";
    const b = await both(w2);
    assert.deepEqual(b.rOn, b.rOff); assert.deepEqual(b.rOff, { ok: false, error: "full boom" });
  });

  await t("convIdsOfRows・sameIdList", async () => {
    assert.deepEqual(convIdsOfRows([{ id: "A", parent_customer_id: "P" }, { id: "B", parent_customer_id: "P" }, { id: "P" }, { id: "C", parent_customer_id: null }]), ["A", "P", "B", "C"]);
    assert.equal(sameIdList(["A", "B"], ["A", "B"]), true);
    assert.equal(sameIdList(["A", "B"], ["B", "A"]), false, "順が違えば違う問い");
    assert.equal(sameIdList(["A"], ["A", "B"]), false);
  });

  // 2026-12-23 W2（台帳 #1481・統括役「入れ物の外で読んでいる」・station-map bdeab349c と同じ型）: 一覧の口は段の表を読んで入れ物に入ってから LIST_PAGE_PARALLEL を読む
  await t("配線: listPage は段の表を読んで入れ物に入ってから段を読む（一番目の読みは表を待つ前に始める）", async () => {
    const route = readFileSync(join(__dirname, "..", "..", "api", "property-customers", "route.ts"), "utf8");
    const body = route.slice(route.indexOf("async function listPage("), route.indexOf("export async function GET"));
    const focusAt = body.indexOf("const focusP = loadFocusRows(null)");
    const enterAt = body.indexOf("enterSwitchStage(await loadSwitchStageCtx(null));");
    const readAt = body.indexOf('stagedOn("LIST_PAGE_PARALLEL")');
    const condAt = body.indexOf('stagedOn("COND_CHANGE_UPDATE_14")');
    assert.ok(focusAt >= 0 && enterAt > focusAt, `一番目の読みを先に始めてから表を待つ（focus ${focusAt}・表 ${enterAt}）`);
    assert.ok(readAt > enterAt && condAt > enterAt, `入れ物に入ってから段を読む（入る ${enterAt}・並べ ${readAt}・条件 ${condAt}）`);
    assert.equal(body.split("stagedOn(").length - 1, 2, "この口の段の読みは2か所（並べ・条件）で、どちらも入れ物の後");
    assert.ok(body.includes("focus: () => focusP,"), "一番目の読みは始めた物をそのまま渡す（2回読まない）");
    assert.ok(!body.includes("loadSwitchStageCtx(null, "), "会話 id は渡さない＝入れ物の外の表の読みと同じ答え");
  });

  console.log(`customer-list-page-parallel: ${n} 通り OK`);
})().catch((e) => { console.error(e); process.exit(1); });
