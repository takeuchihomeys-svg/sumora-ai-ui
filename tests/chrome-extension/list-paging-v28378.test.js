// 実行: node tests/chrome-extension/list-paging-v28378.test.js
// 2026-12-20 2.8.378 ① 竹内さん「通常５０人でそこから押すごとにてんかいされていく」:
//   一覧は最新50人だけ読み、一番下の「さらに見る（＋50人）」で次の50人を下に足す。
//   新しいサーバー（{ rows, total, has_more, next_offset }）でも、古いサーバー（配列）でも動くことを popup.js の実物で確かめる。
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const dir = path.join(__dirname, "..", "..", "chrome-extension");
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
let pass = 0, fail = 0;
function ok(name, cond, detail) { cond ? pass++ : fail++; console.log((cond ? "  ✓ " : "  ✗ ") + name + (cond || detail === undefined ? "" : "\n      " + JSON.stringify(detail).slice(0, 300))); }

function makeCustomers(n, from) {
  const out = [];
  for (let i = from || 0; i < (from || 0) + n; i++) out.push({ id: "c" + i, customer_name: "お客様" + i, status: "property_search", desired_area: "大阪市北区", rent_max: 80000, floor_plan: "1K", is_linked: true, linked_conversation: { id: "v" + i, status: "active" }, list_view: true });
  return out;
}

function loadPopup(server) {
  function stub() { const f = function () { return stub(); }; return new Proxy(f, { get(t, k) { if (k === Symbol.toPrimitive) return () => ""; if (k === "then") return undefined; if (k === "length") return 0; if (k === "value") return ""; return stub(); }, set() { return true; }, apply() { return stub(); } }); }
  function mkEl(id) {
    const el = { id, style: {}, value: "", scrollTop: 0, dataset: {}, isConnected: true, textContent: "", className: "", kids: [], _html: "",
      classList: { add() {}, remove() {}, toggle() {} }, querySelectorAll() { return []; }, addEventListener() {},
      appendChild(c) { this.kids.push(c); c.isConnected = true; }, insertBefore(c) { this.kids.push(c); c.isConnected = true; },
      remove() { this.isConnected = false; } };
    // 本物と同じく innerHTML を入れ直すと前の子は外れる
    Object.defineProperty(el, "innerHTML", { get() { return this._html; }, set(v) { this.kids.forEach((k) => { k.isConnected = false; }); this.kids = []; this._html = v; } });
    return el;
  }
  const els = {};
  const document = { getElementById(id) { return els[id] || (els[id] = mkEl(id)); }, querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {}, createElement() { return mkEl("x"); }, body: stub(), visibilityState: "visible" };
  const saved = {};
  const writes = [];
  const storage = { get(k, cb) { const o = {}; (Array.isArray(k) ? k : [k]).forEach((x) => { if (x in saved) o[x] = saved[x]; }); cb && cb(o); return Promise.resolve(o); }, set(o) { writes.push(Object.keys(o)); Object.assign(saved, o); }, remove() {}, onChanged: { addListener() {} } };
  const chrome = { storage: { local: storage, session: storage, sync: storage, onChanged: { addListener() {} } }, runtime: { sendMessage() {}, onMessage: { addListener() {} }, getURL: (x) => x, id: "x", getManifest: () => ({ version: "2.8.378" }) }, tabs: stub() };
  const urls = [];
  const fetch = async (url) => {
    const u = String(url);
    if (!/property-customers/.test(u)) return new Promise(() => {});
    urls.push(u.replace(/^.*property-customers/, ""));
    return { ok: true, status: 200, json: async () => server(u) };
  };
  const ctx = { console: { log() {}, warn() {}, error() {} }, document, chrome, setTimeout: (f, ms) => { if ((Number(ms) || 0) <= 1000 && typeof f === "function") setImmediate(f); return 1; }, clearTimeout() {}, setInterval() {}, fetch, AbortController,
    sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {} }, navigator: { userAgent: "x" }, location: { href: "" }, URL, Date, Math, JSON, Promise, Map, Set };
  ctx.window = ctx; ctx.self = ctx; ctx.top = ctx; ctx.parent = ctx; ctx.addEventListener = () => {}; ctx.postMessage = () => {};
  vm.createContext(ctx);
  const html = read("popup.html");
  for (const s of [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1])) {
    if (s === "snapshot-popup.js") continue;
    vm.runInContext(read(s), ctx, { filename: s });
  }
  urls.length = 0; writes.length = 0;
  return { ctx, els, urls, writes, saved, run: (code) => vm.runInContext(code, ctx) };
}

const ALL = makeCustomers(130);
function newServer(u) {
  const m = /offset=(\d+)/.exec(u);
  const off = m ? Number(m[1]) : 0;
  if (/limit=/.test(u)) {
    const rows = ALL.slice(off, off + 50);
    return { rows, total: ALL.length, offset: off, limit: 50, next_offset: off + rows.length, has_more: off + rows.length < ALL.length, order: "last_activity" };
  }
  return ALL;
}
function oldServer(u) {
  if (/limit=(\d+)/.test(u)) return ALL.slice(0, Number(/limit=(\d+)/.exec(u)[1]));
  return ALL;
}
const ids = (p) => p.run("allCustomers.map(function (c) { return c.id; })");
// 41人目からは後から足す（_appendListTail）ので、足し終わってから全体を見る
async function listHtml(p) {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  const list = p.ctx.document.getElementById("customer-list");
  return list.innerHTML + list.kids.filter((k) => k.isConnected && k.className === "axlx-rows-chunk").map((k) => k.innerHTML).join("");
}

(async () => {
  console.log("── ① 新しいサーバー: 最初は50人・さらに見るで＋50人");
  {
    const p = loadPopup(newServer);
    await p.run("loadCustomers(true)");
    ok("最初の取得は ?view=list&limit=50&offset=0 の1本だけ（全員は読まない）", p.urls.length === 1 && p.urls[0] === "?view=list&limit=50&offset=0", p.urls);
    ok("表示中は50人", ids(p).length === 50);
    const list = p.ctx.document.getElementById("customer-list");
    ok("一番下に「さらに見る（＋50人）・残り80人」", /さらに見る（＋50人）・残り80人/.test(await listHtml(p)));
    ok("一覧を storage に書いた（印 axlx_customer_list_at も）", p.writes.some((k) => k.includes("axlx_customer_list_v1") && k.includes("axlx_customer_list_at")));
    await p.run("_loadMoreCustomers()");
    ok("次は offset=50 を頼む", p.urls[1] === "?view=list&limit=50&offset=50", p.urls);
    ok("下に足して100人・並びは保つ・重ねない", ids(p).length === 100 && ids(p)[50] === "c50" && new Set(ids(p)).size === 100);
    await p.run("_loadMoreCustomers()");
    ok("最後の30人を足すとボタンは消える", ids(p).length === 130 && !/さらに見る/.test(await listHtml(p)) && p.run("_listPaging.hasMore") === false);

    p.writes.length = 0;
    await p.run("loadCustomers(true)");
    ok("取り直しても「さらに見る」で足した人は消さない", ids(p).length === 130);
    await p.run("loadCustomers(true)");
    ok("中身が変わらない取り直しでは storage に書かない", !p.writes.some((k) => k.includes("axlx_customer_list_v1")), p.writes);
  }

  console.log("── ② 古いサーバー（配列）でも動く");
  {
    const p = loadPopup(oldServer);
    await p.run("loadCustomers(true)");
    ok("最初は50人（配列の50人）", ids(p).length === 50 && p.run("_listPaging.legacy") === true);
    const list = p.ctx.document.getElementById("customer-list");
    ok("ボタンは「全員を読む」", /さらに見る（全員を読む）/.test(await listHtml(p)));
    await p.run("_loadMoreCustomers()");
    ok("押すと全員（?view=list）を1回読む", p.urls[1] === "?view=list" && ids(p).length === 130 && !/さらに見る/.test(await listHtml(p)), p.urls);
  }

  console.log("── ③ 名前で探す時は表示中に居ない人も出す（全員を1回だけ読む）");
  {
    const p = loadPopup(newServer);
    await p.run("loadCustomers(true)");
    p.ctx.document.getElementById("search-input").value = "お客様120";
    p.run('filterCustomers("お客様120")');
    await p.run("_ensureSearchPool()");
    await new Promise((r) => setImmediate(r));
    ok("全員を1回だけ読んだ", p.urls.filter((u) => u === "?view=list").length === 1, p.urls);
    ok("検索の結果に表示中に居ない人が出る", p.run('getFilteredCustomers("お客様120").map(function (c) { return c.id; })').includes("c120"));
    ok("検索用の全員は storage に入れない（表示中の50人のまま）", (p.saved.axlx_customer_list_v1 && p.saved.axlx_customer_list_v1.data.length) === 50);
    ok("押した時に探せて一覧に足す", p.run('_adoptCustomer(_findCustomer("c120")) && allCustomers.some(function (c) { return c.id === "c120"; })') === true);
  }

  console.log("── ④ 形の読み方（_parseCustomerPage）");
  {
    const p = loadPopup(newServer);
    p.ctx.__a = makeCustomers(50);
    ok("配列50人 → legacy・続きあり", JSON.stringify(p.run("(function(){var r=_parseCustomerPage(__a,0);return [r.legacy,r.hasMore,r.nextOffset];})()")) === JSON.stringify([true, true, 50]));
    ok("配列49人 → 続き無し", p.run("_parseCustomerPage(__a.slice(0,49),0).hasMore") === false);
    ok("新しい形の has_more・total・next_offset を使う", JSON.stringify(p.run("(function(){var r=_parseCustomerPage({rows:__a,total:70,next_offset:50,has_more:true},0);return [r.legacy,r.hasMore,r.total,r.nextOffset];})()")) === JSON.stringify([false, true, 70, 50]));
    ok("壊れた返り（rows 無し）は0人・続き無し", JSON.stringify(p.run("(function(){var r=_parseCustomerPage({},0);return [r.rows.length,r.hasMore];})()")) === JSON.stringify([0, false]));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
