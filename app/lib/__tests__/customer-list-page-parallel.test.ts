// 2026-12-23 W2（台帳 #1481・LIST_PAGE_PARALLEL）: 一覧の1ページの読みを同時にしても、off と同じ中身を返すか（偽の DB で順番と結果を見る）
import assert from "node:assert/strict";
import { loadListPage, convIdsOfRows, type ListPageDb, type ListPageLoaded, type ActivityRow } from "../customer-list-page";

type Cust = { id: string; updated_at: string | null; parent_customer_id: string | null; name: string };
type Conv = { id: string; property_customer_id: string | null; updated_at: string; account: string };
type Focus = { property_customer_id: string; requested_at: string };
type World = { idx: Cust[]; full: Cust[]; conv: Conv[]; focus: Focus[]; idxError?: string; fullError?: string };
type Call = { name: string; ids?: string[]; doneAtStart: number };

/** 偽の DB: 1回ごとに次のタスクで返す・始めた時に「もう終わった数」を記録する（同時に始めた物は同じ数になる） */
function fakeDb(w: World) {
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
    // 表の並び（物理の順）のまま、IN で絞る＝本物の DB と同じく「渡した id の順」では並べ替えない
    full: (_cols, ids) => later("full", () => w.fullError ? { data: null, error: { message: w.fullError } } : { data: w.full.filter((c) => ids.includes(c.id)), error: null }, ids),
    conv: (ids) => later("conv", () => ({ data: w.conv.filter((c) => !!c.property_customer_id && ids.includes(c.property_customer_id)) }), ids),
  };
  return { db, calls };
}

/** 返す一覧で効く形（route の toListRow と同じ読み方: 会話は後勝ち・アカウントは読んだ順に重ねず並べる） */
function shape(r: ListPageLoaded<Cust, Conv, Focus> | { ok: false; error: string }) {
  if (!r.ok) return { error: r.error };
  const convMap = new Map(r.convData.map((c) => [c.property_customer_id, c] as const));
  const acct = new Map<string, string[]>();
  for (const c of r.convData) { if (!c.property_customer_id) continue; const a = acct.get(c.property_customer_id) ?? []; if (!a.includes(c.account)) a.push(c.account); acct.set(c.property_customer_id, a); }
  const perKey = new Map<string, string[]>();
  for (const c of r.convData) { const k = String(c.property_customer_id); perKey.set(k, [...(perKey.get(k) ?? []), c.id]); }
  return {
    cut: r.cut,
    convAt: [...r.convAt].sort(), focusAt: [...r.focusAt].sort(),
    rows: r.rows.map((c) => ({
      ...c,
      linked: (convMap.get(c.id) ?? (c.parent_customer_id ? convMap.get(c.parent_customer_id) : undefined))?.id ?? null,
      accounts: acct.get(c.id) ?? (c.parent_customer_id ? acct.get(c.parent_customer_id) ?? [] : []),
    })),
    // 同じお客様の会話の並び（後勝ちとアカウントの並びはこれだけで決まる）
    perKey: [...perKey].sort(([a], [b]) => (a < b ? -1 : 1)),
  };
}

let n = 0;
const t = async (name: string, f: () => Promise<void>) => { await f(); n++; void name; };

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
    // 1人に会話が2つ（A・アカウント違い）・子 B は親 P の会話・Q は別の親
    conv: [
      { id: "cQ", property_customer_id: "Q", updated_at: "2026-12-10T00:00:00Z", account: "ギガ賃貸" },
      { id: "cA1", property_customer_id: "A", updated_at: "2026-12-05T00:00:00Z", account: "スモラ" },
      { id: "cP", property_customer_id: "P", updated_at: "2026-12-03T00:00:00Z", account: "イエヤス" },
      { id: "cA2", property_customer_id: "A", updated_at: "2026-12-06T00:00:00Z", account: "イエヤス" },
      { id: "cC", property_customer_id: "C", updated_at: "2026-12-02T00:00:00Z", account: "スモラ" },
    ],
    focus: [{ property_customer_id: "D", requested_at: "2026-12-22T00:00:00Z" }],
  };
};

async function both(w: World, page = { offset: 0, limit: 3 }) {
  const off = fakeDb(w), on = fakeDb(w);
  const rOff = await loadListPage(off.db, page, false);
  const rOn = await loadListPage(on.db, page, true);
  return { off, on, rOff, rOn };
}

(async () => {
  await t("いつもの形: 同じ中身・off は順番に5回・on は同時に2回", async () => {
    const { off, on, rOff, rOn } = await both(base());
    assert.deepEqual(shape(rOn), shape(rOff), "on と off の中身が同じ");
    assert.ok(rOff.ok && rOn.ok);
    if (!rOff.ok || !rOn.ok) return;
    assert.deepEqual(rOn.convData, rOff.convData, "親が変わらない時は会話の行も並びまで同じ");
    assert.equal(rOff.rounds, 5); assert.equal(rOn.rounds, 2); assert.equal(rOn.reread, 0);
    assert.deepEqual(rOff.cut.ids, ["D", "A", "B"], "物件検索の印 → 行の更新の新しい順");
    // off の順番: focus(0) → index・convIndex(1) → columns(3) → full(4) → conv(5)
    assert.deepEqual(off.calls.map((c) => `${c.name}@${c.doneAtStart}`), ["focus@0", "index@1", "convIndex@1", "columns@3", "full@4", "conv@5"]);
    // on の順番: 4つを同時（0）→ full と conv を同時（4）
    assert.deepEqual(on.calls.map((c) => `${c.name}@${c.doneAtStart}`), ["focus@0", "index@0", "convIndex@0", "columns@0", "full@4", "conv@4"]);
    assert.deepEqual(on.calls.find((c) => c.name === "conv")?.ids, off.calls.find((c) => c.name === "conv")?.ids, "会話を読む id の組と順が同じ");
  });

  await t("並びを読んだ後に親が変わった（P→Q）: 足りない Q の会話だけもう1回読み、中身は off と同じ", async () => {
    const w = base();
    w.full = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: "Q" } : c));
    const { on, rOff, rOn } = await both(w);
    assert.deepEqual(shape(rOn), shape(rOff));
    assert.ok(rOn.ok && rOff.ok);
    if (!rOn.ok || !rOff.ok) return;
    assert.equal(rOn.rounds, 3); assert.equal(rOn.reread, 1);
    const convCalls = on.calls.filter((c) => c.name === "conv");
    assert.deepEqual(convCalls.map((c) => c.ids), [["D", "A", "B", "P"], ["Q"]], "1回目は並びの親 P・2回目は足りない Q だけ");
    assert.ok(!rOn.convData.some((c) => c.property_customer_id === "P"), "もう結ばれていない P の会話は外す（off は読まない）");
    const b = (shape(rOn) as { rows: Array<{ id: string; linked: string | null; accounts: string[] }> }).rows.find((r) => r.id === "B");
    assert.equal(b?.linked, "cQ"); assert.deepEqual(b?.accounts, ["ギガ賃貸"]);
  });

  await t("親が無かった行に親が付いた（null→P）も読み直す", async () => {
    const w = base();
    w.idx = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: null } : c));
    const { rOff, rOn } = await both(w);
    assert.deepEqual(shape(rOn), shape(rOff));
    assert.ok(rOn.ok && rOn.reread === 1 && rOn.rounds === 3);
  });

  await t("親が外れた（P→null）: 読み直さず、P の会話は外す", async () => {
    const w = base();
    w.full = w.idx.map((c) => (c.id === "B" ? { ...c, parent_customer_id: null } : c));
    const { rOff, rOn } = await both(w);
    assert.deepEqual(shape(rOn), shape(rOff));
    assert.ok(rOn.ok && rOff.ok && rOn.reread === 0 && rOn.rounds === 2);
    if (rOn.ok && rOff.ok) assert.deepEqual(rOn.convData, rOff.convData);
  });

  await t("並びの後に消えた行（全列に無い）: off と同じく外し、その会話も外す", async () => {
    const w = base();
    w.full = w.idx.filter((c) => c.id !== "A");
    const { rOff, rOn } = await both(w);
    assert.deepEqual(shape(rOn), shape(rOff));
    if (rOn.ok && rOff.ok) { assert.deepEqual(rOn.rows.map((r) => r.id), ["D", "B"], "A が消えて D・B だけ"); assert.deepEqual(rOn.convData, rOff.convData); }
  });

  await t("全員のページを順に（offset 0・3・6）: どのページも同じ", async () => {
    for (const offset of [0, 3, 6]) {
      const { rOff, rOn } = await both(base(), { offset, limit: 3 });
      assert.deepEqual(shape(rOn), shape(rOff), `offset=${offset}`);
    }
    const { off, on, rOff } = await both(base(), { offset: 6, limit: 3 });
    assert.ok(rOff.ok && rOff.rows.length === 0 && rOff.cut.total === 6 && !rOff.cut.has_more);
    assert.ok(!off.calls.some((c) => c.name === "full" || c.name === "conv"), "空のページは off も全列・会話を読まない");
    assert.ok(!on.calls.some((c) => c.name === "full" || c.name === "conv"), "on も読まない");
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

  await t("convIdsOfRows: 自分→親の順・重ねない（route の今の作りと同じ）", async () => {
    assert.deepEqual(convIdsOfRows([{ id: "A", parent_customer_id: "P" }, { id: "B", parent_customer_id: "P" }, { id: "P" }, { id: "C", parent_customer_id: null }]), ["A", "P", "B", "C"]);
  });

  console.log(`customer-list-page-parallel: ${n} 通り OK`);
})().catch((e) => { console.error(e); process.exit(1); });
