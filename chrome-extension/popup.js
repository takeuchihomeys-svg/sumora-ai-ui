"use strict";

const API_BASE = "https://sumora-ai-ui.vercel.app";

// 2026-09-27 竹内「拡張ツールは人間らしい動きをするために全て時間ランダムにする」: 待ち時間のばらつき（human-wait.js・popup.html で先に読む）。
//   読めない時は元の値。_popupSd＝画面が落ち着くのを待つ固定の秒数（元より短くしない）／_popupPd＝条件を見る間隔（±15%）
function _popupSd(ms) { var H = self.AxlxHumanWait; return H ? H.settleDelay(ms) : ms; }
function _popupPd(ms) { var H = self.AxlxHumanWait; return H ? H.pollDelay(ms) : ms; }

// ── 自動学習マップ（Supabase から起動時に取得・未知トークンは Web検索で自動解決）──
const LEARNED_WARD_MAP    = {};  // 地名 → 市区
const LEARNED_STATION_MAP = {};  // 駅名 → { ward, realpro_lines[], itandi_lines[], reins_line }
const LEARNED_LINE_ORDER  = {};  // 路線名 → 駅配列（順序付き）- DBのline_stationsから起動時にロード
const LEARNED_OVERRIDE_MAP = {}; // 2026-09-24 従業員の手直し（priority 100）: 語 → "station" | "area"。仕分けで何より先に効く
// 2026-12-28 申し送り■17①: サイトの駅の札の読み替えの表（site_station_aliases）から配られた aliases（[{site,name,label,line}]）。
//   page-script（リアプロ）・itandi-page-script（ITANDI）へ条件に載せて渡す（無い・空の時は空のまま＝今まで通り）
let _learnedStationAliases = [];

// ── 駅名エイリアス（ひらがな・略称 → 正式駅名）──────────────────────────────
// お客様が口語・ひらがな・略称で入力する場合に正式名に変換する。
// resolveStation の先頭で参照される。
const STATION_ALIASES = {
  // ひらがな
  "なんば":         "難波",
  "うめだ":         "梅田",
  "てんのうじ":     "天王寺",
  "しんさいばし":   "心斎橋",
  "ほんまち":       "本町",
  "しんおおさか":   "新大阪",
  "なかもず":       "中百舌鳥",
  "なんばえき":     "難波",
  "てんま":         "天満",
  "ふくしま":       "福島",
  "にしくじょう":   "西九条",
  "もりのみや":     "森ノ宮",
  "きたはまえき":   "北浜",
  "きたはま":       "北浜",
  "たにまち":       "谷町四丁目",
  "ながほりばし":   "長堀橋",
  "はなてん":       "放出",
  "にしむこう":     "西向日",
  // 略称
  "天六":           "天神橋筋六丁目",
  "てんろく":       "天神橋筋六丁目",
  "天四":           "天神橋筋四丁目",
  "天三":           "天神橋筋三丁目",
  "天二":           "天神橋筋二丁目",
  "谷四":           "谷町四丁目",
  "谷六":           "谷町六丁目",
  "谷九":           "谷町九丁目",
  "今里筋":         "今里",
};

// DB由来の駅→路線マップ（/api/station-route-cache から取得・24時間ローカルキャッシュ）
// null のあいだは getHubLines が既存の STATION_LINE_MAP / LEARNED_STATION_MAP にフォールバックする
let _dbStationRouteMap = null;

// 起動時: DBの駅→路線キャッシュをロード（chrome.storage.local に24時間キャッシュ）
async function fetchStationRouteCache() {
  // ★ 修正(Bug2): v2に版数UP。旧キャッシュには重複キーバグ（新大阪の御堂筋線消失）で
  // 汚染されたデータが24時間TTLで固定化されていたため、キー変更で強制再取得させる
  const CACHE_KEY = "stationRouteCache_v2";
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24時間
  try {
    // 1) ローカルキャッシュ確認（24時間以内ならAPIを叩かず使用）
    const stored = await new Promise((resolve) => {
      try {
        chrome.storage.local.get([CACHE_KEY], (res) => resolve(res || {}));
      } catch (_) { resolve({}); }
    });
    const cached = stored[CACHE_KEY];
    if (cached && cached.data && typeof cached.ts === "number" && (Date.now() - cached.ts) < CACHE_TTL_MS) {
      _dbStationRouteMap = cached.data;
      return _dbStationRouteMap;
    }
    // 2) キャッシュなし/期限切れ → APIから取得（10秒タイムアウト）
    const res = await fetch(`${API_BASE}/api/station-route-cache`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = (json && typeof json === "object")
      ? (json.data || json.stations || json)
      : null;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid payload");
    _dbStationRouteMap = data;
    // 3) 取得結果を {data, ts} 形式で保存
    try {
      chrome.storage.local.set({ [CACHE_KEY]: { data, ts: Date.now() } });
    } catch (_) {}
    return _dbStationRouteMap;
  } catch (e) {
    console.warn("[AX] station-route-cache 取得失敗（hardcodedマップにフォールバック）:", e);
    return null;
  }
}

// ハードコードマップとSupabase DBを差分sync（DBにないtokenだけupsert）
// 2026-10-06 v2.5.80: 旧は開くたびに region-map・station-map をここで1回、fetchLearnedMaps でもう1回取っていた（同じ表を2回・計 約360KB）。
//   → 取った表（rd・sd）を受け取り、差分の同期は1日1回だけ（loadLearnedMapsCached が呼ぶ）
async function seedMapsIfEmpty(rd, sd) {
  try {
    if (!rd || !sd) {
      const [rRes, sRes] = await Promise.all([
        fetch(`${API_BASE}/api/region-map`),
        fetch(`${API_BASE}/api/station-map`),
      ]);
      [rd, sd] = await Promise.all([rRes.json(), sRes.json()]);
    }

    const dbRegionTokens  = new Set((rd.regions  || []).map(r => r.token));
    const dbStationTokens = new Set((sd.stations || []).map(s => s.token));

    // DBにないtokenだけ抽出
    const regions = Object.entries(NEIGHBORHOOD_WARD_MAP)
      .filter(([token]) => !dbRegionTokens.has(token))
      .map(([token, ward]) => ({ token, ward, source: "hardcoded", confidence: 100 }));

    const stations = Object.entries(STATION_LINE_MAP)
      .filter(([token]) => !dbStationTokens.has(token))
      .map(([token, rpLines]) => {
        const ward = STATION_WARD_MAP[token] || null;
        const itandiLines = rpLines.flatMap(l => {
          const v = ITANDI_LINE_MAP_FILL[l];
          return v ? (Array.isArray(v) ? v : [v]) : [];
        });
        const reinsLine = REINS_LINE_MAP[rpLines[0]] || null;
        return { token, ward, realpro_lines: rpLines, itandi_lines: itandiLines, reins_line: reinsLine, source: "hardcoded", confidence: 100 };
      });

    if (regions.length === 0 && stations.length === 0) return;

    console.log("[AX] 差分sync: 地名", regions.length, "件 / 駅", stations.length, "件 を追加");
    const res = await fetch(`${API_BASE}/api/seed-maps`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regions, stations }),
    });
    const result = await res.json();
    console.log("[AX] 差分sync完了:", result);
  } catch {
    // ネットワーク一時失敗は無視（次回ロード時に再試行される）
  }
}

// 2026-10-06 v2.5.80: 学習済みマップは前回の物（chrome.storage.local）を先に使い、30分より古ければ裏で取り直す（開くたびに 約190KB を待たない）
const LEARNED_MAPS_STORE_KEY = "axlx_learned_maps_v1";
const LEARNED_MAPS_FRESH_MS = 30 * 60 * 1000;
const SEED_MAPS_EVERY_MS = 24 * 60 * 60 * 1000;
function _applyLearnedMaps(d) {
  if (!d) return;
  for (const r of (d.regions || [])) {
    LEARNED_WARD_MAP[r.token] = r.ward;
    if ((r.priority || 0) >= 100) LEARNED_OVERRIDE_MAP[r.token] = "area";
  }
  for (const r of (d.stations || [])) {
    LEARNED_STATION_MAP[r.token] = { ward: r.ward, realpro_lines: r.realpro_lines || [], itandi_lines: r.itandi_lines || [], reins_line: r.reins_line || null };
    if ((r.priority || 0) >= 100) LEARNED_OVERRIDE_MAP[r.token] = "station";
  }
  Object.assign(LEARNED_LINE_ORDER, d.lines || {});
  // 2026-12-28 申し送り■17①: サイトの駅の札の読み替え（site_station_aliases）。無い・空の時は空のまま
  if (Array.isArray(d.aliases) && d.aliases.length) {
    _learnedStationAliases = d.aliases.filter((a) => a && a.site && a.name && a.label);
  }
  // v2.5.87 表が変わった → 一覧の「駅／地域」の札の覚えを捨てる（computeAreaModeBadgeHtml）
  if (typeof _areaBadgeMemo !== "undefined") _areaBadgeMemo.clear();
}
// v2.5.87 一覧の「駅／地域」の札の覚え（_areaBadgeMemoSig）が、どの表で作った物かを見分ける時刻。前回の表を当てた時に決まる（_learnedCachedReady）
var _learnedMapsTs = 0;
var _learnedCachedReadyResolve = null;
var _learnedCachedReady = new Promise((r) => { _learnedCachedReadyResolve = r; });
async function loadLearnedMapsCached() {
  let stored = null;
  try { stored = await new Promise((res) => chrome.storage.local.get([LEARNED_MAPS_STORE_KEY, "axlx_seed_maps_at"], (r) => res(r || {}))); } catch (_) { stored = {}; }
  const cached = stored && stored[LEARNED_MAPS_STORE_KEY];
  if (cached && cached.data) { _applyLearnedMaps(cached.data); _learnedMapsTs = Number(cached.ts) || 0; }
  if (_learnedCachedReadyResolve) _learnedCachedReadyResolve();
  if (cached && cached.ts && Date.now() - cached.ts < LEARNED_MAPS_FRESH_MS) return;
  const ok = await fetchLearnedMaps();
  if (ok && ok.data) {
    const _ts = Date.now();
    _learnedMapsTs = _ts;
    try { chrome.storage.local.set({ [LEARNED_MAPS_STORE_KEY]: { ts: _ts, data: ok.data } }); } catch (_) {}
    // ハードコードマップとの差分の同期は1日1回だけ（取った表を渡す＝取り直さない）
    const lastSeed = Number(stored && stored.axlx_seed_maps_at) || 0;
    if (Date.now() - lastSeed > SEED_MAPS_EVERY_MS) {
      try { chrome.storage.local.set({ axlx_seed_maps_at: Date.now() }); } catch (_) {}
      void seedMapsIfEmpty({ regions: ok.data.regions }, { stations: ok.data.stations });
    }
  }
}

// 起動時: 地名・駅マップを一括ロード（タイムアウト付き・失敗時サイレントリトライ）
async function fetchLearnedMaps() {
  const tryFetch = async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const [regionRes, stationRes, lineRes] = await Promise.all([
        fetch(`${API_BASE}/api/region-map`,    { cache: "no-store", signal: ctrl.signal }),
        fetch(`${API_BASE}/api/station-map`,   { cache: "no-store", signal: ctrl.signal }),
        fetch(`${API_BASE}/api/line-stations`, { cache: "no-store", signal: ctrl.signal }),
      ]);
      clearTimeout(timer);
      // 2026-09-24 従業員の手直し（priority 100）は仕分けでハードコードの駅名より先に効く（_applyLearnedMaps）
      const _stationJson = stationRes.ok ? await stationRes.json() : {};
      const data = {
        regions: regionRes.ok ? ((await regionRes.json()).regions || []) : [],
        stations: _stationJson.stations || [],
        lines: lineRes.ok ? ((await lineRes.json()).lines || {}) : {},
        // 2026-12-28 申し送り■17①: サイトの駅の札の読み替え（site_station_aliases）。無い・空の時は空配列
        aliases: Array.isArray(_stationJson.aliases) ? _stationJson.aliases : [],
      };
      _applyLearnedMaps(data);
      console.log("[AX] 学習済みロード: 地名", Object.keys(LEARNED_WARD_MAP).length,
        "件 / 駅", Object.keys(LEARNED_STATION_MAP).length,
        "件 / 路線", Object.keys(LEARNED_LINE_ORDER).length, "本");
      return regionRes.ok && stationRes.ok ? { data } : true;
    } catch {
      clearTimeout(timer);
      return false;
    }
  };

  // 1回目試行、失敗したら3秒後に1回リトライ（エラーはサイレント）
  const r1 = await tryFetch();
  if (r1) return r1;
  await new Promise(r => setTimeout(r, 3000));
  return await tryFetch();
}

// 間違えて学習したエントリをDBから削除してローカルマップからも除去
async function deleteLearnedToken(token, type) {
  try {
    const endpoint = type === "station" ? "station-map" : "region-map";
    await fetch(`${API_BASE}/api/${endpoint}?token=${encodeURIComponent(token)}`, { method: "DELETE" });
    if (type === "station") { delete LEARNED_STATION_MAP[token]; }
    else                    { delete LEARNED_WARD_MAP[token]; }
    console.log("[AX] 削除完了:", token, "→ 次回またWeb検索で再解決");
    // 削除後に再描画して再解決を促す
    if (selectedCustomer && selectedSite) {
      const _stV = document.getElementById("adj-area-station")?.value || "";
      const _wdV = document.getElementById("adj-area-ward")?.value || "";
      const areaVal = [_stV, _wdV].filter(Boolean).join("・") || (selectedCustomer.desired_area || selectedCustomer.area || "");
      showUnknownWarn(computeUnknownTokens(areaVal));
      renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
    }
  } catch (e) {
    console.warn("[AX] 削除失敗:", e.message);
  }
}

// 「✗ 間違い」→正しい市区名が入力された場合: 正解として region_map にupsert（ブロック解除も込み）
async function correctLearnedToken(token, ward) {
  try {
    const res = await fetch(`${API_BASE}/api/region-map`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, ward }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // ローカルマップも即時更新（誤learned駅エントリは除去して地名として上書き）
    delete LEARNED_STATION_MAP[token];
    LEARNED_WARD_MAP[token] = ward;
    console.log("[AX] 正解学習:", token, "→", ward, "（次回からDB完全一致で解決）");
    if (selectedCustomer && selectedSite) {
      const _stV2 = document.getElementById("adj-area-station")?.value || "";
      const _wdV2 = document.getElementById("adj-area-ward")?.value || "";
      const areaVal = [_stV2, _wdV2].filter(Boolean).join("・") || (selectedCustomer.desired_area || selectedCustomer.area || "");
      showUnknownWarn(computeUnknownTokens(areaVal));
      renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
    }
    return true;
  } catch (e) {
    console.warn("[AX] 正解学習失敗:", e.message);
    return false;
  }
}

// 「🚉 駅として登録」: 従業員の手直しを station_map に残す（priority 100・次回から仕分けで最優先）
async function registerStationToken(token) {
  try {
    const res = await fetch(`${API_BASE}/api/station-map`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    delete LEARNED_WARD_MAP[token];
    LEARNED_OVERRIDE_MAP[token] = "station";
    if (!LEARNED_STATION_MAP[token]) LEARNED_STATION_MAP[token] = { ward: null, realpro_lines: [], itandi_lines: [], reins_line: null };
    console.log("[AX] 手直し学習（駅）:", token);
    if (selectedCustomer && selectedSite) {
      const _stV3 = document.getElementById("adj-area-station")?.value || "";
      const _wdV3 = document.getElementById("adj-area-ward")?.value || "";
      const areaVal = [_stV3, _wdV3].filter(Boolean).join("・") || (selectedCustomer.desired_area || selectedCustomer.area || "");
      showUnknownWarn(computeUnknownTokens(areaVal));
      renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
    }
    return true;
  } catch (e) {
    console.warn("[AX] 手直し学習（駅）失敗:", e.message);
    return false;
  }
}

// 「✗ 間違い」押下時: 正しい市区名の入力フォームをインライン表示
// 入力→保存: 正解をDBに学習（correctLearnedToken）/ わからない: 従来どおり削除＋永久ブロック
function showCorrectionForm(container, token, type) {
  const old = container.querySelector(".token-correct-form");
  if (old) old.remove();
  const div = document.createElement("div");
  div.className = "token-correct-form";
  div.style.cssText = "margin-top:5px;padding:4px;background:#fff3e0;border-radius:4px";
  div.innerHTML = `「${esc(token)}」の正しい市区名: `
    + `<input type="text" class="tc-input" placeholder="例: 富田林市" style="width:110px;font-size:11px;padding:2px 4px;border:1px solid #ccc;border-radius:3px">`
    + ` <button class="tc-save" style="font-size:10px;padding:2px 7px;background:#1a73e8;color:#fff;border:none;border-radius:3px;cursor:pointer">✓ 保存して学習</button>`
    + ` <button class="tc-station" title="この語は駅として扱う（次回から仕分けで最優先）" style="font-size:10px;padding:2px 7px;background:#6a1b9a;color:#fff;border:none;border-radius:3px;cursor:pointer">🚉 駅として登録</button>`
    + ` <button class="tc-block" style="font-size:10px;padding:2px 7px;background:#9e9e9e;color:#fff;border:none;border-radius:3px;cursor:pointer">わからない（今後解決しない）</button>`;
  container.appendChild(div);
  // 2026-09-24: 駅として登録（station_map に手直しとして残す・priority 100）
  div.querySelector(".tc-station").addEventListener("click", async () => {
    const b = div.querySelector(".tc-station");
    b.disabled = true; b.textContent = "登録中...";
    const ok = await registerStationToken(token);
    if (!ok) { b.disabled = false; b.textContent = "登録失敗（再試行）"; }
  });
  const input = div.querySelector(".tc-input");
  input.focus();
  const save = async () => {
    const ward = input.value.trim();
    // 「〇〇市」「大阪市〇〇区」「〇〇郡〇〇町」形式のみ受け付ける
    if (!ward || !/[市区郡]/.test(ward)) {
      input.style.borderColor = "#f44336";
      input.placeholder = "市/区/郡を含めて入力";
      return;
    }
    const btn = div.querySelector(".tc-save");
    btn.disabled = true;
    btn.textContent = "保存中...";
    const ok = await correctLearnedToken(token, ward);
    if (!ok) { btn.disabled = false; btn.textContent = "保存失敗（再試行）"; }
  };
  div.querySelector(".tc-save").addEventListener("click", save);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  div.querySelector(".tc-block").addEventListener("click", () => deleteLearnedToken(token, type));
}

// 未知トークンをWeb検索部隊（/api/token-resolve）で解決→LEARNED_MAPに追加→再描画
async function resolveUnknownTokensWithAI(tokens, onResolved) {
  if (!tokens || tokens.length === 0) return;
  try {
    const res = await fetch(`${API_BASE}/api/token-resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tokens }),
    });
    if (!res.ok) return;
    const data = await res.json();
    let anyNew = false;
    for (const [token, info] of Object.entries(data.result || {})) {
      const r = info;
      if (r.type === "region" && r.ward && !LEARNED_WARD_MAP[token]) {
        LEARNED_WARD_MAP[token] = r.ward;
        anyNew = true;
        console.log("[AX] 地名学習:", token, "→", r.ward, `(${r.source})`);
      } else if (r.type === "station" && !LEARNED_STATION_MAP[token]) {
        // 誤学習ガード: 「〜線」で終わるトークン（例: 御堂筋線・学研都市線）がAIに"station"判定されても
        // 駅マップには入れない。実在駅で「線」で終わる駅名は無いため一律スキップで安全。
        // （LEARNED_STATION_MAP汚染 → 線名ガードすり抜け → リアプロで駅選択失敗、の再発防止）
        if (token.endsWith("線")) {
          console.warn("[AX] 「〜線」トークンのため駅学習をスキップ:", token);
          continue;
        }
        LEARNED_STATION_MAP[token] = {
          ward: r.ward, realpro_lines: r.realpro_lines || [],
          itandi_lines: r.itandi_lines || [], reins_line: r.reins_line || null,
        };
        anyNew = true;
        console.log("[AX] 駅学習:", token, "→", r.ward, r.realpro_lines, `(${r.source})`);
      }
    }
    if (anyNew && onResolved) onResolved();
  } catch (e) {
    console.warn("[AX] token-resolve 失敗:", e.message);
  }
}

// ── resolve-area API: 路線名・未登録地名を全サイト用コードに変換 ────────────
// 呼び出し条件（background.js の needApi と同一ロジック）:
//   ① 路線名トークン（STATION_LINE_MAPにないもの）がある
//   ② computeUnknownTokens > 0（未登録地名がある）
//   ③ エリア入力はあるのにローカル解決結果が空
//      ＝「マップ上は既知だがコード化できない」トークン（例: NEIGHBORHOOD_WARD_MAP に
//        あるが WARD_CODE_MAP に無い区、路線も所在区も引けない駅）。
//        ①②では検出できず、無条件検索が黙って走っていた。
const _resolveAreaCache = new Map(); // key: `${area}|${mode}`, value: { data, ts }
let _fillDoneWatchdog = null; // fill-done 25秒タイムアウト監視タイマー
// ── 検索の点検（2026-09-25 竹内「ブレインモードで物件自動検索や一括検索した際に、検索がちゃんとされていなかったら原因を見つけられるようにする」）──
// background の一括検索は axlx-switch-customer で run_id・起動の種類・コマンド ID を渡してくる（v2.5.48: 押すボタンに直接持たせる・_clickAuditCtx）。
// 自動入力を page-script に渡す直前（_auditTag）に、ブレインの時だけ started（入れようとした条件・お客様の条件の写し）を送り、
// conditions._audit_run_id を載せる → page-script が fill-done に audit を載せて返す。個別の検索は run_id をここで作る（trigger=single）
// v2.5.48 同じ「お客様の切り替え」の2回目を受けない（search-audit.js isDuplicateSwitch）。
//   この iframe は background の tabs.sendMessage を ①chrome.runtime.onMessage ②underbar.js の中継（postMessage）の両方で受け、自動入力を2回押していた
//   （2026-09-30 ITANDI の一括の回すべてに trigger=single の行・区のお客様は2本が所在地の窓でぶつかり 240秒の watchdog）
//   根本の直しは「受け口を underbar の中継の1本にする」（_runSwitchCustomer）。これは保険で、鍵の記録は実際にボタンを押す直前だけ
//   （先に着いた側が「顧客なし」等で何もせず終わった時に、もう片方まで捨てない）
var _lastSwitchSeen = null; // { key, at }
function _isDupSwitch(d) {
  try {
    var A = self.AxlxSearchAudit;
    if (!A || !A.isDuplicateSwitch) return false;
    var key = A.switchKey(d), now = Date.now();
    if (A.isDuplicateSwitch(_lastSwitchSeen, key, now)) {
      console.log("[popup] 同じ切り替えの2回目は受けない（" + (now - _lastSwitchSeen.at) + "ms 後） customerId=" + (d && d.customerId) + " site=" + (d && d.site));
      return true;
    }
    _lastSwitchSeen = { key: key, at: now };
  } catch (_) {}
  return false;
}
// v2.5.48 点検の文脈（run_id・起動の種類・コマンド ID）は「1回使い切りの置き場」に置かず、押すボタンに直接持たせる。
//   旧は _pendingAuditCtx（60秒・1回読んだら消す）で、同じ指示で2回押されると2本目は文脈なし＝trigger=single の幽霊の行になっていた。
//   onclick は最初（await の前）に _clickAuditCtx で受け取り、_auditTag に渡す。手で押した時は null（single）
function _clickAuditCtx(btn) {
  var c = (btn && btn._axlxAuditCtx) || null;
  if (btn) btn._axlxAuditCtx = null;
  return c;
}
function _auditTagWith(ctx, site, customer, conditions) { return _auditTag(site, customer, conditions, ctx); }
/** ★ 2.8.374: 一括が渡した希望段を、読み直したお客様へ載せる。第2希望の駅・家賃を第1希望のままにしない */
function _applyBulkTierToSelected() {
  try {
    if (Number(self._axlxBulkTierRank) !== 2 || !selectedCustomer || !self.AxlxConditionTiers) return;
    var meta = self.AxlxConditionTiers.apply(selectedCustomer, 2);
    if (meta && meta.customer) {
      selectedCustomer = meta.customer;
      var idx = (allCustomers || []).findIndex(function (x) { return String(x.id) === String(selectedCustomer.id); });
      if (idx >= 0) allCustomers[idx] = selectedCustomer;
    }
  } catch (_) {}
}
function _tierAreaPlan(apiPlan) {
  try {
    if (Number(self._axlxBulkTierRank) !== 2) return apiPlan;
    var plan = selectedCustomer && selectedCustomer.area_plan;
    if (plan && Array.isArray(plan.stations) && plan.stations.length) return plan;
    // 段の area_plan が空でも、載せた駅名があれば第1希望の駅へ戻さない
    var sts = [];
    if (selectedCustomer && Array.isArray(selectedCustomer.stations)) {
      sts = selectedCustomer.stations.map(function (x) { return String(x || "").trim(); }).filter(Boolean);
    }
    if (!sts.length && selectedCustomer && selectedCustomer.desired_area) {
      sts = String(selectedCustomer.desired_area).split(/[・、,]/).map(function (x) { return String(x || "").trim(); }).filter(Boolean);
    }
    if (sts.length) {
      return {
        mode: "station",
        stations: sts.map(function (st) { return { station: st, realpro_lines: [], itandi_lines: [], reins_line: null }; }),
        from_tier: "rank2",
      };
    }
  } catch (_) {}
  return apiPlan;
}
/** ★ 2.8.374: 第2希望の回は、欄に第1希望の駅・家賃が残っていても段の条件で入れる */
function _bulkTier2Fill() {
  try { return Number(self._axlxBulkTierRank) === 2; } catch (_) { return false; }
}
/** ★ 2.8.374: 押す直前に第2希望を載せ直す。読み直しが第1希望で上書きしても、欄を第2希望へ戻す */
async function _ensureBulkTierReady() {
  try {
    if (Number(self._axlxBulkTierRank) !== 2 || !selectedCustomer) return;
    var hasTiers = !!(selectedCustomer.condition_tiers && Array.isArray(selectedCustomer.condition_tiers.tiers) && selectedCustomer.condition_tiers.tiers.length);
    if (!hasTiers && typeof fetchFreshCustomer === "function" && selectedCustomer.id != null) {
      var fresh = await fetchFreshCustomer(selectedCustomer.id);
      if (fresh && typeof syncFreshToCache === "function") syncFreshToCache(fresh);
    }
    if (typeof _applyBulkTierToSelected === "function") _applyBulkTierToSelected();
    if (typeof preloadAdjForm === "function" && selectedCustomer) preloadAdjForm(selectedCustomer);
  } catch (_) {}
}
/**
 * ★ 2026-11-19 タクヤ audit #1513/#1514: 同じお客様・同じサイトの開始が4秒差で2回来て、
 *   2本目（#1514）は page が受けず（実行中）steps 0 のまま started で残った。
 *   → 15秒以内の同じお客様・サイトの開始は、前の run_id を使い回して started を送らない。
 */
var _lastAuditTag = null; // { key, runId, at }
function _auditTag(site, customer, conditions, ctx) {
  try {
    var A = self.AxlxSearchAudit, core = self.AxlxModeCore;
    if (!A || !core || !conditions) return conditions;
    var st = _modeState();
    if (!core.behavior(st.mode, st.brain).searchAudit) return conditions;
    var _tagKey = String(A.siteKey(site)) + "|" + (customer && customer.id != null ? String(customer.id) : "") + "|" + (conditions.is_wide ? "w" : "p");
    var _nowTag = Date.now();
    if (!(ctx && ctx.runId) && _lastAuditTag && _lastAuditTag.key === _tagKey && customer && customer.id != null &&
        _nowTag - _lastAuditTag.at < 15000) {
      conditions._audit_run_id = _lastAuditTag.runId;
      console.log("[search-audit] 同じお客様の開始が " + (_nowTag - _lastAuditTag.at) + "ms 後にもう1回 → 同じ run_id を使う");
      return conditions;
    }
    var runId = (ctx && ctx.runId) || A.newRunId();
    _lastAuditTag = { key: _tagKey, runId: runId, at: _nowTag };
    conditions._audit_run_id = runId;
    var ver = null;
    try { ver = chrome.runtime.getManifest().version; } catch (_) {}
    /**
     * 2026-11-11 竹内さん「AIXモードだと検索して自動で検索されるようになっているか。
     *   ピンポイントで検索して物件なかったら広げて検索にするようになっているか」:
     *   自動（AIXモードでお客さんを選ぶと自動で押す）の検索は、`ctx` が無いので `"single"`（人が押した）になっていた。
     *   サーバーの「広げて検索」の判定（search-widen-chain の decideWiden）は trigger を見るので、
     *   **AIXモードの自動の検索は `"aix_customer"`** として記録する（ピンポイント→足りなければ広げて が効く）。
     *   ⚠ `"scrape_compare"`（比較）だけは広げない決まりなので、それにはしない。
     */
    // 2026-11-11: AIXモードかどうかは storage の生の値（_modeState）から見る（_aiCustomerModeOn は後の行で定義されるため）
    var _trigger = (ctx && ctx.trigger) || (st.mode === "ai" ? "aix_customer" : "single");
    // 2026-12-05: 条件の段がある時は pass=tier1／tier2。第2希望のし直しは一括が tierRank を渡す（2.8.374）
    var _tierPass = null;
    try {
      var _CT = self.AxlxConditionTiers;
      var _tierRankNow = (ctx && Number(ctx.tierRank) === 2) || Number(self._axlxBulkTierRank) === 2 ? 2 : 1;
      if (_CT && customer) {
        var _ta = _CT.apply(customer, _tierRankNow);
        if (_ta && _ta.pass) {
          _tierPass = _ta.pass;
          if (_ta.customer) {
            if (_ta.customer.floor_plan) conditions.floor_plan = _ta.customer.floor_plan;
            if (_ta.customer.floor_area_min != null) conditions.area_min = _ta.customer.floor_area_min;
            if (_tierRankNow === 2 && _ta.customer.rent_max != null) conditions.rent_max = _ta.customer.rent_max;
            if (_tierRankNow === 2 && _ta.customer.desired_area) conditions.desired_area = _ta.customer.desired_area;
          }
        }
      }
    } catch (_) { _tierPass = null; }
    A.post({
      phase: "started", brain: true, run_id: runId, site: A.siteKey(site), mode: A.modeLabel(st),
      trigger: _trigger, command_id: (ctx && ctx.commandId) || null,
      property_customer_id: customer && customer.id != null ? String(customer.id) : null,
      is_wide: !!conditions.is_wide, area_mode: conditions.area_mode || null, pass: _tierPass,
      ext_version: ver,
      customer_snapshot: A.snapshotCustomer(customer), intended: A.pickIntended(conditions),
    });
    try {
      chrome.storage.session.set({
        axlx_search_watch_search: { at: Date.now(), site: A.siteKey(site) },
      });
    } catch (_) {}
    // 2026-09-27 竹内「ピンポイント検索で行ったか広げて検索を行ったかもちゃんと分かるようにする（ブレインモードの場合）」:
    //   この回の種類を覚え書きに残す（送信の background.callMergeApi が merge-pdfs の search_mode に付ける・AxlxModeCore）
    if (customer && customer.id != null && core.rememberSearchMode) {
      var _mk = core.SEARCH_MODE_MEMO_KEY, _cid = String(customer.id), _wide = !!conditions.is_wide;
      chrome.storage.local.get([_mk], function (r) {
        try {
          var o = {};
          o[_mk] = core.rememberSearchMode(r && r[_mk], _cid, site, _wide, Date.now());
          chrome.storage.local.set(o);
        } catch (_) { /* 覚え書きが残せなくても検索は続ける（サーバーは加点しないだけ） */ }
      });
    }
  } catch (e) { console.warn("[search-audit] started を送れない（検索は続ける）:", e && e.message); }
  return conditions;
}
const _RESOLVE_AREA_CACHE_MAX = 50;
const _RESOLVE_AREA_CACHE_TTL = 10 * 60 * 1000; // 10分
async function resolveAreaWithAPI(rawArea, areaMode, customerId) {
  if (!rawArea) return null;

  // キャッシュ判定はガードより先。API結果で LEARNED_*_MAP が埋まると
  // hasUnknown / localEmpty が反転し、2回目以降が null を返して
  // 取得済みデータを捨てる（かつ再フェッチを繰り返す）ため。
  const _cacheKey = `${rawArea}|${areaMode}`;
  const _cached = _resolveAreaCache.get(_cacheKey);
  if (_cached && Date.now() - _cached.ts < _RESOLVE_AREA_CACHE_TTL) {
    return _cached.data;
  }

  const toks = parseAreaTokens(rawArea);
  const hasRoute   = toks.some(t => t.endsWith("線") && !STATION_LINE_MAP[t] && !lineNameToRouteId(t));
  const hasUnknown = computeUnknownTokens(rawArea).length > 0;
  // "auto" は最も広く解決するモード → auto で空なら ward/station でも必ず空
  const _local = buildAreaRouteCodes({ desired_area: rawArea }, "auto");
  const localEmpty = !_local.city_codes.length && !_local.route_ids.length;
  // 数字始まり・1文字トークンしかない場合はAPIを無駄打ちしない
  const hasMeaningfulToken = toks.some(t => t.length >= 2 && !/^[0-9０-９]/.test(t));

  // 「梅田から20分以内」「梅田まで電車20分」等の電車通勤時間制約パターンでAPIを呼ぶ
  // 「梅田まで徒歩20分」（徒歩モード）はtransitReで対象駅のみ追加するので API不要
  // 「15分前後まで」「（15分圏内）」も（まで/から/へ が分の後に来る形）
  const hasCommutePattern = /(?:まで|から|へ)(?:電車|バス)?\d+分|\d+\s*分\s*(?:前後|以内|圏内|くらい|ぐらい|程度|まで)/.test(rawArea);
  // 乗り換えなし・直通は parseAreaTokens が路線展開するが制約情報は失われるためAPI必須
  const hasTransferNone = /乗り?換え?(?:なし|無し|不要)|乗換(?:なし|無し)|乗り継ぎ|直通|[1１一]本/.test(rawArea); // 2026-10-02 v2.5.67 「1本」「乗り継ぎ」も（サーバーが決定論の area_plan）
  // 通いやすい・アクセスしやすい系は自然言語解析（Haiku）でないと意図が取れない
  const hasCommuteExpression = /通いやすい|アクセスしやすい|通勤しやすい|便利|出やす|行きやす|アクセス(?:が|の)?(?:良|いい|よい|重視|良好)/.test(rawArea); // 2026-10-02 v2.5.66 「なんば・梅田に出やすい」も（サーバーが決定論の area_plan を返す）
  // LEARNED_STATION_MAP にあるが realpro_lines が空（壊れたレコード）→ 再解決が必要
  const hasIncompleteLearnedStation = toks.some(t => {
    const entry = LEARNED_STATION_MAP[t];
    return entry && entry.realpro_lines && entry.realpro_lines.length === 0;
  });
  // LEARNED_STATION_MAP に路線名はあるが lineNameToRouteId で全て解決できない
  // （例: "Osaka Metro御堂筋線" 等の非標準表記が混入 → buildAreaRouteCodes が route_id を取れない）
  const hasUnresolvableLearnedStation = toks.some(t => {
    const entry = LEARNED_STATION_MAP[t];
    if (!entry?.realpro_lines?.length) return false;
    return entry.realpro_lines.every(l => !lineNameToRouteId(l));
  });
  // 「鶴見区槇塚」のような 区+地名 複合トークン: resolveWardLoose では区として解決できるが
  // WARD_CODE_MAP/NEIGHBORHOOD_WARD_MAP に直接登録されておらず buildAreaRouteCodes が区コードを落とす
  const hasWardCompoundToken = toks.some(t => {
    if (WARD_CODE_MAP[t] || NEIGHBORHOOD_WARD_MAP[t]) return false;
    return !!resolveWardLoose(t);
  });
  const needApi = hasRoute || hasUnknown || hasCommutePattern || hasTransferNone || hasCommuteExpression || hasIncompleteLearnedStation || hasUnresolvableLearnedStation || hasWardCompoundToken || (localEmpty && hasMeaningfulToken);
  if (!needApi) return null;
  const _triggerReason = hasRoute ? "路線名未解決" : hasUnknown ? "未知トークン" : hasCommutePattern ? "通勤時間制約" : hasTransferNone ? "乗り換えなし/直通" : hasCommuteExpression ? "通勤便利系表現" : hasIncompleteLearnedStation ? "LEARNED駅データ不完全" : hasUnresolvableLearnedStation ? "LEARNED路線名解決不能" : hasWardCompoundToken ? "区+地名複合トークン" : "ローカル解決が空";
  console.log("[AX] resolve-area 呼び出し:", _triggerReason, rawArea);
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 10000);
    // タイムアウト短縮: 10s でタイムアウトして既知情報のみで検索（固まり防止）
    // 通常: Claude NL抽出(~3s) + DeepSeek fallback(~9s) → 初回未知トークンは null 返却で ok
    const res = await fetch(`${API_BASE}/api/resolve-area`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ desired_area: rawArea, area_mode: areaMode }),
      signal: ctrl.signal,
    });
    clearTimeout(tid);
    if (!res.ok) return null;
    const data = await res.json();
    // 新規学習をローカルキャッシュに反映
    (data.new_stations || []).forEach(({ token, ward, realpro_lines, itandi_lines, reins_line }) => {
      if (!LEARNED_STATION_MAP[token]) {
        LEARNED_STATION_MAP[token] = { ward, realpro_lines: realpro_lines || [], itandi_lines: itandi_lines || [], reins_line: reins_line || null };
        console.log("[AX] resolve-area 駅学習:", token, "→", ward);
      }
    });
    (data.new_regions || []).forEach(({ token, ward }) => {
      if (!LEARNED_WARD_MAP[token]) {
        LEARNED_WARD_MAP[token] = ward;
        console.log("[AX] resolve-area 地名学習:", token, "→", ward);
      }
    });
    // LRU: 上限超過時は最古エントリを削除
    if (_resolveAreaCache.size >= _RESOLVE_AREA_CACHE_MAX) {
      const _oldestKey = [..._resolveAreaCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0][0];
      _resolveAreaCache.delete(_oldestKey);
    }
    _resolveAreaCache.set(_cacheKey, { data, ts: Date.now() });
    // area_normalized をDBに書き戻し（fire-and-forget: ネットワーク失敗は無視）
    if (customerId && data?.normalized_area) {
      fetch(`${API_BASE}/api/property-customers`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: customerId, area_normalized: data.normalized_area }),
      }).catch(() => {});
      console.log("[AX] area_normalized 書き戻し:", data.normalized_area, "→ customer", customerId);
    }
    return data;
  } catch (e) {
    console.warn("[AX] resolve-area 失敗:", e.message);
    return null;
  }
}

// ── 物件検索ブレイン: RAG統合エンドポイント ──────────────────────────────────
// resolve-area + 顧客条件 + 送付履歴 を1本にまとめて返す。
// レスポンスは resolve-area と同一キー構造のため apiData として既存コードがそのまま動く。
// 追加フィールド: exclude_property_keys / sent_summary / recommendation / nearby_stations
const _brainParamsCache = new Map(); // customerId_area → {data, ts}
const _BRAIN_PARAMS_CACHE_TTL = 5 * 60 * 1000; // 5分

async function fetchBrainSearchParams(customerId, rawArea) {
  if (!customerId) return null;
  const _key = `${customerId}|${rawArea || ""}`;
  const _cached = _brainParamsCache.get(_key);
  if (_cached && Date.now() - _cached.ts < _BRAIN_PARAMS_CACHE_TTL) return _cached.data;

  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 15000);
    const params = new URLSearchParams({ customerId });
    if (rawArea) params.set("area", rawArea);
    const res = await fetch(`${API_BASE}/api/property-brain/search-params?${params}`, {
      signal: ctrl.signal,
    });
    clearTimeout(tid);
    if (!res.ok) return null;
    const data = await res.json();

    // resolve-area と同じ学習キャッシュ更新（コード再利用）
    (data.new_stations || []).forEach(({ token, ward, realpro_lines, itandi_lines, reins_line }) => {
      if (!LEARNED_STATION_MAP[token]) {
        LEARNED_STATION_MAP[token] = { ward, realpro_lines: realpro_lines || [], itandi_lines: itandi_lines || [], reins_line: reins_line || null };
        console.log("[BRAIN] 駅学習:", token, "→", ward);
      }
    });
    (data.new_regions || []).forEach(({ token, ward }) => {
      if (!LEARNED_WARD_MAP[token]) {
        LEARNED_WARD_MAP[token] = ward;
        console.log("[BRAIN] 地名学習:", token, "→", ward);
      }
    });

    // hold 警告（連続未返信2件以上で催促リスク）
    if (data.recommendation === "hold") {
      console.warn(`[BRAIN] ⚠️ ${data.property_send_count}件連続未返信。物件検索を保留推奨。`);
    }
    if (data.exclude_property_keys?.length > 0) {
      console.log(`[BRAIN] 除外リスト ${data.exclude_property_keys.length}件:`, data.exclude_property_keys.slice(0, 5));
    }

    _brainParamsCache.set(_key, { data, ts: Date.now() });
    return data;
  } catch (e) {
    console.warn("[BRAIN] fetchBrainSearchParams 失敗:", e.message);
    return null;
  }
}

// 地名 → 市区の解決（NEIGHBORHOOD_WARD_MAP → LEARNED_WARD_MAP → 市サフィックス補完 の順に参照）
function resolveWard(token) {
  if (NEIGHBORHOOD_WARD_MAP[token]) return NEIGHBORHOOD_WARD_MAP[token];
  if (LEARNED_WARD_MAP[token]) return LEARNED_WARD_MAP[token];
  // 市サフィックス補完: 「富田林」→「富田林市」「羽曳野」→「羽曳野市」
  // WARD_CODE_MAP に実在する市名のみ（AI・fuzzy検索に頼らずコスト0で正解できる）
  if (WARD_CODE_MAP[token + "市"]) return token + "市";
  return null;
}

// 「鶴見区横堤」→「鶴見区」→「大阪市鶴見区」のように先頭の市区郡部分で部分一致解決
function resolveWardLoose(token) {
  const direct = resolveWard(token);
  if (direct) return direct;
  if (WARD_CODE_MAP[token]) return token;
  // 先頭の「〜市/区/郡」部分を切り出して再解決（「鶴見区横堤」→「鶴見区」）
  const m = token.match(/^(.+?[市区郡])/);
  if (m) {
    const partial = m[1];
    const r = resolveWard(partial) || (WARD_CODE_MAP[partial] ? partial : null);
    if (r) return r;
  }
  return null;
}


// 漢数字・全角数字 → 半角算用数字に正規化（「五丁目」→「5丁目」など）
function normalizeNumerals(s) {
  return s
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/一丁目/g, "1丁目").replace(/二丁目/g, "2丁目").replace(/三丁目/g, "3丁目")
    .replace(/四丁目/g, "4丁目").replace(/五丁目/g, "5丁目").replace(/六丁目/g, "6丁目")
    .replace(/七丁目/g, "7丁目").replace(/八丁目/g, "8丁目").replace(/九丁目/g, "9丁目")
    .replace(/十丁目/g, "10丁目");
}

// セパレーターなしで連結された複数駅名を分解（例: "寝屋川萱島大和田古川橋門真" → ["寝屋川市","萱島","大和田","古川橋","門真市"]）
// 区名連結にも対応（例: "西区北区都島区中央区" → ["大阪市西区","大阪市北区","大阪市都島区","大阪市中央区"]）
function decomposeToken(token) {
  if (token.length < 4) return null;
  const keys = Object.keys(STATION_LINE_MAP);
  // 候補: 完全一致 + "市/区"なしバリアント（寝屋川→寝屋川市 など）
  const candidates = [];
  for (const k of keys) {
    candidates.push({ match: k, result: k });
    if (k.endsWith("市") || k.endsWith("区")) {
      candidates.push({ match: k.slice(0, -1), result: k });
    }
  }
  candidates.sort((a, b) => b.match.length - a.match.length);
  const n = token.length;
  const dp = new Array(n + 1).fill(null);
  dp[0] = [];
  for (let i = 1; i <= n; i++) {
    for (const { match, result } of candidates) {
      const len = match.length;
      if (i >= len && token.slice(i - len, i) === match && dp[i - len] !== null) {
        dp[i] = [...dp[i - len], result];
        break;
      }
    }
  }
  if (dp[n] !== null && dp[n].length >= 2) return dp[n];
  // 第2フォールバック: NEIGHBORHOOD_WARD_MAP + WARD_CODE_MAP で連結区名を分解
  const wardCands = [];
  for (const [k, v] of Object.entries(NEIGHBORHOOD_WARD_MAP)) {
    wardCands.push({ match: k, result: v });
  }
  for (const k of Object.keys(WARD_CODE_MAP)) {
    if (!wardCands.find(c => c.match === k)) wardCands.push({ match: k, result: k });
  }
  wardCands.sort((a, b) => b.match.length - a.match.length);
  const dp2 = new Array(n + 1).fill(null);
  dp2[0] = [];
  for (let i = 1; i <= n; i++) {
    for (const { match, result } of wardCands) {
      const len = match.length;
      if (i >= len && token.slice(i - len, i) === match && dp2[i - len] !== null) {
        dp2[i] = [...dp2[i - len], result];
        break;
      }
    }
  }
  if (dp2[n] !== null && dp2[n].length >= 2) return dp2[n];
  // 第3フォールバック: 区/市名+駅名のハイブリッド分解（例: "鶴見区横堤" → ["大阪市鶴見区", "横堤"]）
  // 駅名が末尾に付いた「地名+駅名」連結パターン（"鶴見区横堤"など）を検出する
  const stKeys = Object.keys(STATION_LINE_MAP).sort((a, b) => b.length - a.length);
  for (const stk of stKeys) {
    if (token.endsWith(stk) && stk.length < token.length) {
      const wardPart = token.slice(0, token.length - stk.length);
      if (wardPart.length >= 1) {
        const ward = resolveWard(wardPart) || (WARD_CODE_MAP[wardPart] ? wardPart : null);
        if (ward) return [ward, stk];
      }
    }
  }
  // 第4フォールバック: 路線名+駅名の連結分解（例: "谷町線駒川中野" → ["駒川中野"]）
  // 路線名部分は返さない: 返すと autofill で「路線名→全線展開」ルートに入り谷町線全駅が選択されてしまうため
  // 駅名だけ返せば STATION_LINE_MAP から路線が自動判定される
  for (const stk of stKeys) {
    if (token.endsWith(stk) && stk.length < token.length) {
      const linePart = token.slice(0, token.length - stk.length);
      if (linePart.endsWith("線") && linePart.length >= 2) {
        return [stk];
      }
    }
  }
  return null;
}

// 「第一希望:枚方市」「大阪府以外:奈良」などのラベルプレフィックスと方向サフィックスを除去してエリアトークンを分解
function parseAreaTokens(rawArea) {
  if (!rawArea) return [];
  // 「大阪市内（環状線エリア）」「梅田（御堂筋線エリア）」→ 路線名トークンに変換（ward展開より先に処理）
  rawArea = rawArea.replace(
    /[^\s,、・\/（(]*[（(]([^)）]*?線)(?:エリア)?[）)]/g,
    (_, lineName) => lineName.trim()
  );
  // 「大阪市内(北区、都島区)」→「大阪市北区,大阪市都島区」に展開（括弧除去より先に処理）
  rawArea = rawArea.replace(
    /([^\s,、・\/（(]{1,8}市)内?[（(]([^)）]+)[）)]/g,
    (_, city, wardList) =>
      wardList
        .split(/[,、・\/\s]+/)
        .map(w => w.trim())
        .filter(w => w.length > 0)
        .map(w => (w.startsWith(city) ? w : city + w))
        .join(",")
  );
  // 「枚方周辺（高槻、茨木、吹田、摂津、守口、門真、鶴見区等）」→「枚方,高槻,茨木,...」に展開
  // 括弧内に区名・市名・地名が列挙されている場合、中心地名＋括弧内全地名をトークン化する
  rawArea = rawArea.replace(
    /([^\s,、・\/（(]{1,10})(?:周辺|近辺|付近|あたり|エリア)[（(]([^)）]{2,})[）)]/g,
    function(_, center, subList) {
      var items = subList.replace(/等$|など$|その他$/, "").split(/[,、・\/\s]+/).map(function(s){ return s.trim(); }).filter(Boolean);
      return [center].concat(items).join(",");
    }
  );
  // 「路線名（駅A〜駅B）」→ 区間内の駅リストに展開（例: おおさか東線（野江〜放出）→ JR野江,鴫野,放出）
  // ★ 2.8.329: 「御堂筋沿線（中津〜本町）」「御堂筋（中津〜本町）」も同じ（括弧を消す前に区間の駅へ）
  rawArea = rawArea.replace(_LINE_RANGE_RE, function(match, baseName, suffix, fromStr, toStr) {
    const lineName = baseName + (suffix || "");
    const key = lineRangeKey(lineName);
    const rangeStations = key ? expandLineRange(key, fromStr.trim(), toStr.trim()) : null;
    if (rangeStations && rangeStations.length > 0) return rangeStations.join(",");
    if (suffix) return key || lineName.replace(/沿線$/, "線"); // 解決できない場合は路線名のみ（全線動作）
    return match;
  });
  // 括弧内の補足説明を除去（「西中島南方（〜じゃなくても可、大阪市内）」→「西中島南方」）
  rawArea = rawArea.replace(/（[^）]*）/g, "").replace(/\([^)]*\)/g, "").trim();
  // 「野田阪神駅・住之江駅へ乗り換え1回で行けるところ」→ 1乗り換え到達路線に展開
  rawArea = rawArea.replace(
    /([^\s,、\/（(]{1,40})(?:から|へ|に)?乗り換え[1一]回(?:で行けるところ|以内)?/g,
    (_, stationsStr) => {
      const hubs = stationsStr
        .split(/[・,、\/]/)
        .map(s => s.replace(/駅$/, "").trim())
        .filter(s => s.length > 0);
      const expanded = getOneTransferLines(hubs);
      return expanded.length > 0 ? expanded.join(",") : stationsStr;
    }
  );
  // 「大阪市内の御堂筋線」→「大阪市内,御堂筋線」に分割（市内/府内 + 線名の複合表現）
  rawArea = rawArea.replace(/([^\s,、・\/（(]*(?:市内|府内))の([^\s,、・\/（(]+線)/g, "$1,$2");
  // 「江坂まで20分くらいの」→「江坂」（時間ベースエリア表現から目的駅名を抽出）
  // 数字+分 が続く「まで」「から」は場所指定用。AからBまで展開より先に処理する。
  rawArea = rawArea.replace(/([^\s,、・\/（(]{1,8})駅?まで(?:徒歩|電車|バス|歩いて)?\d+分[^,、・\/]*/g, "$1");
  rawArea = rawArea.replace(/([^\s,、・\/（(]{1,8})駅?から(?:徒歩|電車|バス|歩いて)?\d+分[^,、・\/]*/g, "$1");
  // 2026-12-05: 「行きやすい／出やすい／通いやすい」を「AかB」「AやB」で分ける前に消す
  //   （「京橋行きやすいエリア」の「や」で切れて「京橋行き」「すい」になるのを止める。範囲の読みはサーバー）
  rawArea = rawArea.replace(/(に|へ)?(行き|出|通い)やすい(エリア|所|ところ|場所)?/g, "");
  // 「AあたりからBあたりまで」「AからBまで」「A〜B」「A～B」→ 両端点をカンマで展開
  const expanded = rawArea
    .replace(/([^\s,、・\/～〜]+?)あたりから([^\s,、・\/～〜]+?)あたりまで/g, "$1,$2")
    .replace(/([^\s,、・\/～〜]+?)から([^\s,、・\/～〜]+?)まで/g, "$1,$2")
    .replace(/([^\s,、・\/]+?)[〜～]([^\s,、・\/]+)/g, function(match, from, to) {
      const fromClean = from.replace(/駅$|あたり$/g, "").trim();
      const toClean   = to.replace(/駅$|あたり$/g, "").trim();
      const intermediate = expandStationRange(fromClean, toClean);
      // 中間駅があれば「布施,河内永和,河内小阪,八戸ノ里」のように両端+中間を展開
      if (intermediate && intermediate.length > 0) {
        return [fromClean, ...intermediate, toClean].join(",");
      }
      return fromClean + "," + toClean;
    })
    // 「Aか B」「AやB」「AまたはB」→ カンマ区切りに変換（例:「豊崎か北区」→「豊崎,北区」）
    .replace(/([^\s,、・\/～〜]{1,10})\s*[かや]\s*([^\s,、・\/～〜]{1,10})/g, "$1,$2");
  const raw = expanded
    .split(/[,、・\/\s]+|又は|もしくは|など/)
    .map(t => t.replace(/^[^:]+:/, "")             // 「第一希望:」「第二希望:」「大阪府以外:」などを除去
                .replace(/以南$|以北$|以西$|以東$/, "") // 方向サフィックスを除去
                .replace(/の[南北東西](の方)?$|の方$/, "") // 「八尾の南の方」→「八尾」「東淀川の方」→「東淀川」
                .replace(/通勤\d+分圏内|通勤\d+分以内|\d+分圏内/g, "") // 「通勤20分圏内」などを除去
                .replace(/(?:徒歩|電車|バス|歩いて)?\d+分(?:以内|圏内)/g, "") // 「徒歩20分以内」などを除去
                .replace(/駅|周辺|付近|近く|近辺|沿線|エリア|あたり/g, "")
                .replace(/[かやも]$/, "")  // 「〜駅か／も」→駅除去後に残る末尾助詞を除去（2026-12-05「も」を足した）
                .trim())
    .map(t => (STATION_LINE_MAP[t] ? t : normalizeNumerals(t)))
    // 1文字の助詞だけの語は捨てる（駅名の名簿に完全一致する語は残す）
    .filter(t => t.length >= 1 && (STATION_LINE_MAP[t] || !/^[もやのかとへにで]$/.test(t)));
  // 連結駅名を自動分解（例: "寝屋川萱島大和田古川橋門真"）
  const result = [];
  for (const t of raw) {
    const decomposed = decomposeToken(t);
    if (decomposed) result.push(...decomposed);
    else result.push(t);
  }
  return result;
}

function findStationWard(areaText) {
  const normalized = areaText.replace(/駅|周辺|付近|近く|沿線/g, "").trim();
  // STATION_WARD_MAP → LEARNED_STATION_MAP の順で市区を解決
  return STATION_WARD_MAP[normalized] || STATION_WARD_MAP[areaText]
    || LEARNED_STATION_MAP[normalized]?.ward || LEARNED_STATION_MAP[areaText]?.ward || null;
}

// 駅名あいまい解決：完全一致→前方一致→部分一致の順で STATION_LINE_MAP → LEARNED_STATION_MAP を検索
function resolveStation(rawInput) {
  const clean = rawInput.replace(/駅|周辺|付近|近く|沿線/g, "").trim();
  if (!clean) return null;
  // ひらがな・略称エイリアス解決（例: "なんば" → "難波", "天六" → "天神橋筋六丁目"）
  const _aliased = STATION_ALIASES[clean];
  if (_aliased && (STATION_LINE_MAP[_aliased] || LEARNED_STATION_MAP[_aliased])) return _aliased;
  if (STATION_LINE_MAP[clean]) return clean;                                 // 完全一致（ハードコード）
  if (LEARNED_STATION_MAP[clean]) return clean;                             // 完全一致（学習済み）
  // の/ノ・ヶ/ケ 表記ゆれ正規化（「八戸の里」→「八戸ノ里」）
  const normKana = clean.replace(/の/g, "ノ").replace(/ヶ/g, "ケ");
  if (normKana !== clean) {
    if (STATION_LINE_MAP[normKana]) return normKana;
    if (LEARNED_STATION_MAP[normKana]) return normKana;
  }
  // 地域名ガード: 市・区・郡・市内・通り・丁目・地区などで終わるトークンは駅名のあいまい一致に回さない
  // （例: "大阪市内" → "大阪" 駅、"京橋通り" → "京橋" 駅 への誤変換を防止。
  //   摂津市駅・堺市駅など実在の「〜市」駅は上の完全一致で既に解決済みなのでここには来ない）
  if (/(?:市内|府内|県内|都内|[市区郡都府県]|通り|丁目|地区)$/.test(clean)) return null;
  // 「茨木市など北摂」のように市区郡を含むが STATION_LINE_MAP に完全一致しない複合トークンは地域名と判断
  if (/[市区郡]/.test(clean) && !STATION_LINE_MAP[clean]) return null;
  const keys = Object.keys(STATION_LINE_MAP);
  const sw = keys.find(k => k.startsWith(clean) && clean.length >= 2);
  if (sw) return sw;
  // WARD_CODE_MAP に登録済みの市名（茨木市・摂津市等）が複合トークン内で駅と誤判定されるのを防ぐ
  const ci = keys.find(k => clean.includes(k) && k.length >= 2 && !WARD_CODE_MAP[k]);
  if (ci) return ci;
  const ki = keys.find(k => k.includes(clean) && clean.length >= 2);
  if (ki) return ki;
  // 学習済みマップでも検索
  const lKeys = Object.keys(LEARNED_STATION_MAP);
  const lk = lKeys.find(k => k === clean || k.includes(clean) || clean.includes(k));
  if (lk) return lk;
  return null;
}

// 既知駅マップに存在するかチェック（APIレスポンス検証・地域名の混入防止）
// STATION_LINE_MAP（ハードコード）/ _dbStationRouteMap（DB）/ LEARNED_STATION_MAP（学習済み）の順に照合
function isKnownStation(name) {
  const clean = (name || '').replace(/駅$/, '').trim();
  if (!clean || clean.length < 2) return false;
  if (STATION_LINE_MAP[clean]) return true;
  if (_dbStationRouteMap && _dbStationRouteMap[clean]) return true;
  if (typeof LEARNED_STATION_MAP !== 'undefined' && LEARNED_STATION_MAP[clean]) return true;
  return false;
}

// 学習済み駅の路線情報を取得（buildAreaRouteCodes で使用）
function getLearnedStationLines(token) {
  const info = LEARNED_STATION_MAP[token];
  return info ? info.realpro_lines || [] : [];
}

// 「JR高槻」「阪急梅田」のような「路線プレフィックス+駅名」形式を解決する
// 戻り値: { resolved: "高槻", type: "station" } or { resolved: "〇〇区", type: "ward" } or null
const LINE_PREFIXES_TO_STRIP = ["JR", "近鉄", "阪急", "阪神", "京阪", "南海", "大阪メトロ", "地下鉄"];
function resolveWithLinePrefixes(token) {
  for (const prefix of LINE_PREFIXES_TO_STRIP) {
    if (token.startsWith(prefix) && token.length > prefix.length) {
      const stripped = token.slice(prefix.length).trim();
      // STATION_LINE_MAP完全一致
      if (STATION_LINE_MAP[stripped]) return { resolved: stripped, type: "station" };
      // resolveStation（前方・部分一致）
      const via = resolveStation(stripped);
      if (via) return { resolved: via, type: "station" };
      // WARD_CODE_MAP（市区郡名）
      if (WARD_CODE_MAP[stripped]) return { resolved: stripped, type: "ward" };
      // NEIGHBORHOOD_WARD_MAP + LEARNED_WARD_MAP（地名）
      if (resolveWard(stripped)) return { resolved: stripped, type: "ward" };
    }
  }
  return null;
}


function findStationLines(areaText) {
  const normalized = areaText.replace(/駅|周辺|付近|近く/g, "").trim();
  return STATION_LINE_MAP[normalized] || STATION_LINE_MAP[areaText] || null;
}


// 「路線名（駅A〜駅B）」の区間内駅リストを LINE_STATION_ORDER から取得
// 駅名のJR・阪急等のプレフィックスを正規化して曖昧一致（野江→JR野江）
/**
 * ★ 2.8.329 tomiさん「御堂筋沿線（中津〜本町）」: 「沿線」付き・「線」無し・短い名前でも駅の並びの表のキーへ直す。
 *   旧は「御堂筋沿線」をそのまま表で引いて外れ、区間が消えて「御堂筋」が駅として送られた（#1678）。
 */
function lineRangeKey(lineName) {
  const name = String(lineName || "").trim();
  if (!name) return null;
  const learned = (typeof LEARNED_LINE_ORDER !== 'undefined' && LEARNED_LINE_ORDER) || {};
  const has = k => !!(k && ((LINE_STATION_ORDER[k] && LINE_STATION_ORDER[k].length) || (learned[k] && learned[k].length)));
  const base = name.replace(/沿線$/, "").replace(/線$/, "");
  const cands = [name, base + "線", name.replace(/沿線$/, "線")];
  for (const c of cands) {
    if (has(c)) return c;
    const internal = typeof lineNameToInternalName === "function" ? lineNameToInternalName(c) : null;
    if (has(internal)) return internal;
  }
  if (base.length >= 2) {
    const hit = Object.keys(LINE_STATION_ORDER).find(k => k.endsWith(base + "線"));
    if (hit) return hit;
  }
  return null;
}

const _LINE_RANGE_RE = /([^\s,、・\/（(]+?)(沿線|線)?[（(]([^)）〜～]+)[〜～]([^)）]+)[）)]/g;

/** 希望エリアの「〇〇沿線（A〜B）」「〇〇線（A〜B）」「〇〇（A〜B）」を [{key, route_id, stations}] に（線が分かる物だけ） */
function lineRangeSpecs(rawArea) {
  const out = [];
  const s = String(rawArea || "");
  let m;
  _LINE_RANGE_RE.lastIndex = 0;
  while ((m = _LINE_RANGE_RE.exec(s)) !== null) {
    const key = lineRangeKey(m[1] + (m[2] || ""));
    if (!key) continue;
    const st = expandLineRange(key, m[3].trim(), m[4].trim());
    if (!st || !st.length) continue;
    out.push({ key, route_id: lineNameToRouteId(key), stations: st });
  }
  return out;
}

/**
 * 区間の駅は区間の線だけで選ぶ（梅田・本町の他の線まで広げない）。
 *   区間に入らない駅の線・keep（通勤の線など）は残す。
 */
function restrictRangeRoutes(routeIds, stationNames, specs, routesOfStation, keep) {
  if (!specs || !specs.length) return (routeIds || []).slice();
  const inRange = new Set();
  const specRoutes = [];
  specs.forEach(sp => {
    sp.stations.forEach(x => inRange.add(x));
    if (sp.route_id && !specRoutes.includes(sp.route_id)) specRoutes.push(sp.route_id);
  });
  const justified = new Set(specRoutes);
  (keep || []).forEach(r => justified.add(r));
  (stationNames || []).forEach(st => {
    if (inRange.has(st)) return;
    (routesOfStation(st) || []).forEach(r => justified.add(r));
  });
  const out = specRoutes.slice();
  (routeIds || []).forEach(r => { if (justified.has(r) && !out.includes(r)) out.push(r); });
  return out;
}

function expandLineRange(lineName, fromStation, toStation) {
  const _key = lineRangeKey(lineName) || lineName;
  const order = LINE_STATION_ORDER[_key] || (typeof LEARNED_LINE_ORDER !== 'undefined' && LEARNED_LINE_ORDER[_key]) || [];
  if (!order.length) return null;
  const stripPfx = s => s.replace(/^(?:JR|近鉄|阪急|阪神|南海|京阪|地下鉄)\s*/, '').trim();
  const fromNorm = stripPfx(fromStation), toNorm = stripPfx(toStation);
  const fromIdx = order.findIndex(s => s === fromStation || stripPfx(s) === fromNorm);
  const toIdx   = order.findIndex(s => s === toStation   || stripPfx(s) === toNorm);
  if (fromIdx < 0 || toIdx < 0) return null;
  const lo = Math.min(fromIdx, toIdx), hi = Math.max(fromIdx, toIdx);
  return order.slice(lo, hi + 1);
}

// 同一事業者の複数路線は最初の1路線に絞る
// 例: 十三 = ["阪急電鉄神戸線","阪急電鉄宝塚線","阪急電鉄京都線"] → ["阪急電鉄神戸線"]
// 異事業者混在（大阪市高速軌道 + 阪急電鉄等）はそのまま全路線返す
function deduplicateSameOperatorLines(lines) {
  if (!lines || lines.length <= 1) return lines;
  let prefix = lines[0];
  for (let i = 1; i < lines.length; i++) {
    let j = 0;
    while (j < prefix.length && j < lines[i].length && prefix[j] === lines[i][j]) j++;
    prefix = prefix.slice(0, j);
  }
  return prefix.length >= 2 ? [lines[0]] : lines;
}


// 当駅が属する路線上の前後各1駅を返す（重複なし）
// LINE_STATION_ORDER（ハードコード）→ LEARNED_LINE_ORDER（DB）の順で参照
function getAdjacentStations(stationName, lines) {
  const adj = new Set();
  for (const line of (lines || [])) {
    const order = LINE_STATION_ORDER[line] || LEARNED_LINE_ORDER[line] || [];
    if (!order.length) continue;
    const idx = order.indexOf(stationName);
    if (idx < 0) continue;
    // 2026-12-05: 大阪環状線は輪（端の「大阪」の前後＝福島と天満の両方）
    const loop = line === "大阪環状線";
    const prev = idx > 0 ? order[idx - 1] : (loop ? order[order.length - 1] : null);
    const next = idx < order.length - 1 ? order[idx + 1] : (loop ? order[0] : null);
    if (prev) adj.add(prev);
    if (next) adj.add(next);
  }
  return [...adj];
}

// BFS: startStation から maxTransfers 回乗換以内で到達できる全駅を返す
// TRANSIT_GRAPH (transit_graph.js) を参照。未ロード時は startStation のみ返す
function getStationsWithinTransfers(startStation, maxTransfers) {
  if (typeof TRANSIT_GRAPH === 'undefined' || !TRANSIT_GRAPH[startStation]) return [startStation];

  const results = new Set([startStation]);
  // BFS: state = { station, line, transfers }
  const queue = [{ station: startStation, line: null, transfers: 0 }];
  const visited = new Map(); // "station|line" → min transfers used

  while (queue.length) {
    const { station, line, transfers } = queue.shift();
    const node = TRANSIT_GRAPH[station];
    if (!node) continue;

    // 隣接駅（同一路線・乗換なし or 路線変更で+1）
    for (const edge of Object.values(node.adj || {})) {
      const neighbor = edge[0] ?? edge.to;
      const edgeLine = edge[1] ?? edge.line;
      const cost = (line && line !== edgeLine) ? 1 : 0;
      const newT = transfers + cost;
      const key = neighbor + '|' + edgeLine;
      if (newT <= maxTransfers && (!visited.has(key) || visited.get(key) > newT)) {
        visited.set(key, newT);
        results.add(neighbor);
        queue.push({ station: neighbor, line: edgeLine, transfers: newT });
      }
    }

    // 名称乗換（物理的な徒歩接続、例: 梅田↔大阪）
    if (transfers < maxTransfers) {
      for (const xfer of (node.transfers || [])) {
        if (!results.has(xfer)) {
          results.add(xfer);
          queue.push({ station: xfer, line: null, transfers: transfers + 1 });
        }
      }
    }
  }

  results.delete(startStation);
  return [...results];
}

// Dijkstra: startStation から maxMinutes 分以内で到達できる全駅を返す
// 戻り値: [{ station, minutes }, ...] （到達時間昇順、出発駅を除く）
function getStationsWithinMinutes(startStation, maxMinutes) {
  if (typeof TRANSIT_GRAPH === 'undefined' || !TRANSIT_GRAPH[startStation]) return [];

  const minTime = {};
  minTime[startStation + '|'] = 0;
  const queue = [{ station: startStation, line: null, minutes: 0 }];

  while (queue.length) {
    queue.sort((a, b) => a.minutes - b.minutes);
    const { station, line, minutes } = queue.shift();

    const stateKey = station + '|' + (line || '');
    if (minutes > (minTime[stateKey] ?? Infinity) + 0.1) continue;

    const node = TRANSIT_GRAPH[station];
    if (!node) continue;

    for (const edge of Object.values(node.adj || {})) {
      const neighbor = edge[0] ?? edge.to;
      const edgeLine  = edge[1] ?? edge.line;
      const edgeTime  = edge[2] ?? edge.time ?? 3;

      // 路線切り替えペナルティ（transfer エッジ自体にはペナルティ不要、transfer経由後の最初の路線もスキップ）
      const penalty = (line && line !== 'transfer' && line !== edgeLine && edgeLine !== "transfer") ? 3 : 0;
      const total   = minutes + edgeTime + penalty;

      const neighborKey = neighbor + '|' + (edgeLine || '');
      if (total <= maxMinutes && (minTime[neighborKey] === undefined || minTime[neighborKey] > total)) {
        minTime[neighborKey] = total;
        queue.push({ station: neighbor, line: edgeLine, minutes: total });
      }
    }
  }

  // station|line キーから駅ごとの最短時間を集約（マルチ路線ハブの重複を除去）
  const stationMin = {};
  for (const [key, t] of Object.entries(minTime)) {
    const [s] = key.split('|');
    if (s !== startStation && (stationMin[s] === undefined || stationMin[s] > t)) {
      stationMin[s] = t;
    }
  }

  return Object.entries(stationMin)
    .sort((a, b) => a[1] - b[1])
    .map(([s, t]) => ({ station: s, minutes: Math.round(t) }));
}

function getStationNamesWithinMinutes(startStation, maxMinutes) {
  return getStationsWithinMinutes(startStation, maxMinutes).map(r => r.station);
}

let currentSearchMode = 'transfer';
function setSearchMode(mode) {
  currentSearchMode = mode;
  document.getElementById('transferCountDiv').style.display = mode === 'transfer' ? 'flex' : 'none';
  document.getElementById('travelTimeDiv').style.display = mode === 'time' ? 'flex' : 'none';
  document.getElementById('modeTransfer').classList.toggle('active-mode', mode === 'transfer');
  document.getElementById('modeTime').classList.toggle('active-mode', mode === 'time');
  updateTransferCountLabel();
  if (selectedSite) renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
}
// 2026-11-10 v2.6.20 竹内さん「まだエラーある」: popup.html のインライン onclick は CSP でブロックされるため、
//   ここでイベントを繋ぐ（popup.html に on* 属性を書かない決まり）。
function _initSearchModeButtons() {
  try {
    var bt = document.getElementById('modeTransfer');
    var bm = document.getElementById('modeTime');
    if (bt) bt.addEventListener('click', function () { setSearchMode('transfer'); });
    if (bm) bm.addEventListener('click', function () { setSearchMode('time'); });
  } catch (_) {}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _initSearchModeButtons);
else setTimeout(_initSearchModeButtons, 0);

// ── エリア条件テキスト自動パース ─────────────────────────────────────

const AREA_STATION_ALIASES = {
  "大阪梅田": "梅田",
  "てんのうじ": "天王寺",
  "テンノウジ": "天王寺",
  "おおさか": "大阪",
  "うめだ": "梅田",
};

/**
 * parseAreaCondition(text)
 * DB の desired_area / area フィールドをパースしてオブジェクトを返す
 * mode: "time"     → { station, mode, minutes }
 * mode: "transfer" → { station, mode, transfers }
 * mode: "vicinity" → { station, mode }
 * 複数条件 → Array  /  認識不能 → null
 */
function parseAreaCondition(text) {
  if (!text || typeof text !== "string") return null;

  function kanjiToNum(s) {
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    const T = { 零:0, 〇:0, 一:1, 二:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9, 十:10, 百:100 };
    let r = 0, cur = 0;
    for (const ch of s) {
      const n = T[ch];
      if (n == null) continue;
      if (n >= 10) { r += (cur || 1) * n; cur = 0; } else cur = n;
    }
    return r + cur;
  }

  function normalizeStation(raw) {
    const name = raw.replace(/(?:駅|から|まで|へ|で)$/, "").trim();
    if (!name || /^[零〇一二三四五六七八九十百\d]+$/.test(name)) return null;
    return AREA_STATION_ALIASES[name] || name;
  }

  const NUM = `(?:\\d+|[零〇一二三四五六七八九十百]+)`;

  function parseSingle(t) {
    t = t.trim();
    if (!t) return null;
    let m;
    // 直通
    m = t.match(/^(.+?)(?:駅)?直通$/);
    if (m) { const s = normalizeStation(m[1]); if (s) return { station: s, mode: "transfer", transfers: 0 }; }
    // 電車1本（「梅田まで電車1本」「梅田に一本で行ける」）＝乗り換えなし
    m = t.match(/^(.+?)(?:駅)?(?:まで|から|へ|に)?(?:電車|地下鉄)?で?[1１一]本/);
    if (m) { const s = normalizeStation(m[1]); if (s) return { station: s, mode: "transfer", transfers: 0 }; }
    // 所要時間
    m = t.match(new RegExp(`^(.+?)(?:駅)?(?:から|まで|へ)?(?:(?:電車|徒歩)で?)?(${NUM})分(?:以内|くらい|程度|圏内)?$`));
    if (m) { const s = normalizeStation(m[1]); if (s) return { station: s, mode: "time", minutes: kanjiToNum(m[2]) }; }
    // 乗り換え
    m = t.match(new RegExp(`^(.+?)(?:駅)?(?:から|まで|で)?乗り換え(?:(なし|ゼロ)|(${NUM})回?(?:以内|まで)?)$`));
    if (m) { const s = normalizeStation(m[1]); if (s) return { station: s, mode: "transfer", transfers: m[2] ? 0 : kanjiToNum(m[3]) }; }
    // 周辺
    m = t.match(/^(.+?)(?:駅)?(?:周辺|付近|エリア|近く|近辺|界隈)$/);
    if (m) { const s = normalizeStation(m[1]); if (s) return { station: s, mode: "vicinity" }; }
    return null;
  }

  const parts = text.split(/[、，,・\/]/);
  if (parts.length > 1) {
    const results = parts.map(parseSingle).filter(Boolean);
    if (results.length === 0) return null;
    return results.length === 1 ? results[0] : results;
  }
  return parseSingle(text);
}

/**
 * applyParsedCondition(parsed)
 * parseAreaCondition の結果を Transfer UI に反映し、自動認識バナーを表示する
 */
function applyParsedCondition(parsed) {
  if (!parsed) return;

  // 不明な駅名はバナーを出さずサイレントスキップ（misleading UX防止）
  const stationExists = parsed.station && (
    (typeof STATION_LINE_MAP !== 'undefined' && STATION_LINE_MAP[parsed.station]) ||
    (typeof TRANSIT_GRAPH !== 'undefined' && TRANSIT_GRAPH[parsed.station])
  );
  if (!stationExists) {
    console.warn('[applyParsedCondition] 未知の駅名のためスキップ:', parsed.station);
    return;
  }

  // View 3 がアクティブでない場合はバナーもUI変更も行わない
  // （#transfer-search-row はDOM上で常に存在するため element の有無ではなく active クラスで判定）
  if (!document.getElementById('view-instructions')?.classList.contains('active')) return;
  const row = document.getElementById('transfer-search-row');
  if (!row) return;

  // バナー表示（クリックで即消し・4秒で自動消滅）
  let banner = document.getElementById('auto-parse-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'auto-parse-banner';
    banner.style.cssText = [
      'position:fixed', 'bottom:68px', 'left:50%', 'transform:translateX(-50%)',
      'background:#1565C0', 'color:#fff', 'padding:5px 14px', 'border-radius:20px',
      'font-size:12px', 'cursor:pointer', 'z-index:9999',
      'box-shadow:0 2px 8px rgba(0,0,0,.3)', 'white-space:nowrap', 'transition:opacity .3s',
    ].join(';');
    banner.onclick = () => banner.remove();
    document.body.appendChild(banner);
  }

  if (parsed.mode === 'vicinity') {
    banner.textContent = `🤖 ${parsed.station} 周辺を自動認識`;
    setTimeout(() => banner?.remove(), 3000);
    return;
  }

  // チェックボックスON・オプション表示
  const cb = document.getElementById('enableTransfer');
  if (cb && !cb.checked) {
    cb.checked = true;
    const opts = document.getElementById('transfer-options');
    if (opts) opts.style.display = 'flex';
  }

  if (parsed.mode === 'time') {
    setSearchMode('time');
    const sel = document.getElementById('maxMinutes');
    if (sel) {
      const MINUTE_OPTIONS = [15, 20, 30, 45, 60];
      const snappedMinutes = MINUTE_OPTIONS.reduce((best, opt) =>
        Math.abs(opt - (parsed.minutes || 30)) < Math.abs(best - (parsed.minutes || 30)) ? opt : best
      );
      sel.value = String(snappedMinutes);
    }
    banner.textContent = `🤖 自動設定済み: ${parsed.station} から ${parsed.minutes}分以内`;
  } else {
    setSearchMode('transfer');
    const sel = document.getElementById('maxTransfers');
    if (sel) sel.value = String(parsed.transfers ?? 1);
    const transferLabel = parsed.transfers === 0 ? '直通' : `乗り換え${parsed.transfers}回以内`;
    banner.textContent = `🤖 自動設定済み: ${parsed.station} ${transferLabel}`;
  }

  updateTransferCountLabel();
  setTimeout(() => banner?.remove(), 4000);
}

function getExpandedStations(startStation) {
  const enabled = document.getElementById('enableTransfer')?.checked;
  if (!enabled) return [startStation];
  if (currentSearchMode === 'time') {
    const maxMin = parseInt(document.getElementById('maxMinutes')?.value || '30');
    return [startStation, ...getStationNamesWithinMinutes(startStation, maxMin)];
  } else {
    const maxT = parseInt(document.getElementById('maxTransfers')?.value || '1');
    return [startStation, ...getStationsWithinTransfers(startStation, maxT)];
  }
}

// 「AからBまで」範囲指定の中間駅を展開する（両端は含まない）
// - 駅名を正規化（あたり/駅 除去・の→ノ・ヶ→ケ・鉄道会社プレフィックス除去）してマッチング
// ① 同一路線上に両駅がある → その間の全駅を返す
// ② ない場合 → 1ホップ探索（A路線の駅 X が B路線にも属する → X〜Bの中間駅を返す）
function expandStationRange(stationA, stationB) {
  const norm = s => s
    .replace(/駅$|あたり$/g, "")
    .replace(/の/g, "ノ").replace(/ヶ/g, "ケ")
    .replace(/^(?:JR|近鉄|阪急|阪神|南海|京阪|大阪メトロ|地下鉄)\s*/, "")
    .trim();
  const normA = norm(stationA), normB = norm(stationB);
  if (!normA || !normB || normA === normB) return [];
  // 正規化後の名前で STATION_LINE_MAP のキーを逆引き
  const findKey = (n) => STATION_LINE_MAP[n]
    ? n
    : (Object.keys(STATION_LINE_MAP).find(k => norm(k) === n) || null);
  const keyA = findKey(normA) || stationA;
  const keyB = findKey(normB) || stationB;
  const linesA = STATION_LINE_MAP[keyA] || LEARNED_STATION_MAP[stationA]?.realpro_lines || [];
  const linesB = STATION_LINE_MAP[keyB] || LEARNED_STATION_MAP[stationB]?.realpro_lines || [];
  const getOrder = (line) => LINE_STATION_ORDER[line] || LEARNED_LINE_ORDER[line] || [];
  // 路線配列上のインデックスを正規化マッチで検索
  const findIdx = (order, n) => order.findIndex(s => norm(s) === n);
  const result = [];

  // ① 直接共通路線
  for (const line of linesA) {
    if (!linesB.includes(line)) continue;
    const order = getOrder(line);
    const idxA = findIdx(order, normA), idxB = findIdx(order, normB);
    if (idxA === -1 || idxB === -1) continue;
    const from = Math.min(idxA, idxB), to = Math.max(idxA, idxB);
    for (let i = from + 1; i < to; i++) {
      if (!result.includes(order[i])) result.push(order[i]);
    }
    return result; // 直接共通があれば終了
  }

  // ② 1ホップ探索: A側の各路線を走査して B側の路線につながる中間駅を探す
  for (const lineA of linesA) {
    const orderA = getOrder(lineA);
    const idxA = findIdx(orderA, normA);
    if (idxA === -1) continue;
    for (const mid of orderA) {
      if (norm(mid) === normA) continue;
      const linesMid = STATION_LINE_MAP[mid] || LEARNED_STATION_MAP[mid]?.realpro_lines || [];
      for (const lineMid of linesMid) {
        if (!linesB.includes(lineMid)) continue;
        const orderMid = getOrder(lineMid);
        const idxMid = findIdx(orderMid, norm(mid)), idxB = findIdx(orderMid, normB);
        if (idxMid === -1 || idxB === -1) continue;
        if (!result.includes(mid)) result.push(mid);
        const from = Math.min(idxMid, idxB), to = Math.max(idxMid, idxB);
        for (let i = from + 1; i < to; i++) {
          if (!result.includes(orderMid[i])) result.push(orderMid[i]);
        }
        return result;
      }
    }
  }
  return result;
}


// desired_area → city_codes & route_ids
// mode: "station" → 駅マップのみ / "ward" → 地域マップのみ / "auto" → 従来の自動判定
// 難波・心斎橋エリア = 中央区・浪速区・西区 の広げて検索クラスター
const NAMBA_CLUSTER_CODES = ["27128", "27111", "27106"]; // 中央区・浪速区・西区
const NAMBA_CLUSTER_WARDS = ["大阪市中央区", "大阪市浪速区", "大阪市西区"];

// 乗換時間込みで到達可能駅を返す（METRO_GRAPH + Dijkstra使用）
function getTransitStations(targetStation, maxMin) {
  if (typeof getReachableStations === 'undefined') return [];
  return getReachableStations(targetStation, maxMin);
}

// 地域モード+広げて検索で難波クラスター内のコードがあれば3区全部追加
function expandNambaCodes(city_codes) {
  if (!NAMBA_CLUSTER_CODES.some(code => city_codes.includes(code))) return city_codes;
  const expanded = [...city_codes];
  NAMBA_CLUSTER_CODES.forEach(code => { if (!expanded.includes(code)) expanded.push(code); });
  return expanded;
}

function expandNambaWards(ward_names) {
  if (!NAMBA_CLUSTER_WARDS.some(w => ward_names.includes(w))) return ward_names;
  const expanded = [...ward_names];
  NAMBA_CLUSTER_WARDS.forEach(w => { if (!expanded.includes(w)) expanded.push(w); });
  return expanded;
}

// 路線名 → route_id 解決（表記ゆれ吸収）
// 「御堂筋線」(短縮名) / 「大阪市高速軌道御堂筋線」(リアプロ内部名) / 「大阪市高速電気軌道御堂筋線」(大阪メトロ現名称・学習データに混入しがち)
// のいずれでも route_id を返す。解決できなければ null。
function lineNameToRouteId(name) {
  if (!name) return null;
  if (LINE_ROUTE_MAP[name]) return LINE_ROUTE_MAP[name];
  const alias = (typeof LINE_ALIAS_MAP !== 'undefined' && LINE_ALIAS_MAP[name]) || null;
  if (alias && LINE_ROUTE_MAP[alias]) return LINE_ROUTE_MAP[alias];
  // 表記ゆれ正規化: 「大阪市高速電気軌道」「大阪メトロ」「地下鉄」→ リアプロ内部名「大阪市高速軌道」
  // route.ts の resolveLineInternal と同じ変換規則を適用（APIとローカルで統一）
  const normalized = name
    .replace("大阪市高速電気軌道", "大阪市高速軌道")
    .replace(/^大阪メトロ/, "大阪市高速軌道")
    .replace(/^地下鉄/, "大阪市高速軌道");
  if (LINE_ROUTE_MAP[normalized]) return LINE_ROUTE_MAP[normalized];
  // サフィックス一致（例: 学習データの「Osaka Metro御堂筋線」等 → 「大阪市高速軌道御堂筋線」）
  const hit = Object.keys(LINE_ROUTE_MAP).find(k => k.endsWith(name) || name.endsWith(k));
  return hit ? LINE_ROUTE_MAP[hit] : null;
}

// 路線名 → LINE_ROUTE_MAP 内部キー（STATION_LINE_MAP の値と同形式）を返す
function lineNameToInternalName(name) {
  if (!name) return null;
  if (LINE_ROUTE_MAP[name]) return name;
  const alias = (typeof LINE_ALIAS_MAP !== 'undefined' && LINE_ALIAS_MAP[name]) || null;
  if (alias && LINE_ROUTE_MAP[alias]) return alias;
  const normalized = name.replace("大阪市高速電気軌道", "大阪市高速軌道").replace(/^大阪メトロ/, "大阪市高速軌道");
  if (LINE_ROUTE_MAP[normalized]) return normalized;
  const hit = Object.keys(LINE_ROUTE_MAP).find(k => k.endsWith(name) || name.endsWith(k));
  return hit || null;
}

// 路線名 → その路線に属する全駅名リスト（LEARNED_LINE_ORDER 優先、なければ STATION_LINE_MAP 反転）
function getStationsForLine(name) {
  const internalName = lineNameToInternalName(name);
  if (!internalName) return [];
  const ordered = LEARNED_LINE_ORDER[internalName];
  if (ordered && ordered.length > 0) return ordered;
  return Object.keys(STATION_LINE_MAP).filter(s => (STATION_LINE_MAP[s] || []).includes(internalName));
}

// ハブ駅展開: 「梅田」→ 梅田・東梅田・西梅田・大阪梅田・大阪 の全路線をまとめて返す
// ハブでない場合は単一駅の路線リストをそのまま返す
function getHubLines(stationKey) {
  const hubStations = (typeof STATION_HUB_MAP !== "undefined" && STATION_HUB_MAP[stationKey])
    ? STATION_HUB_MAP[stationKey]
    : [stationKey];
  const lines = [];
  for (const st of hubStations) {
    // DBキャッシュ（_dbStationRouteMap）を最優先。値は配列 or {realpro_lines:[...]} の両形式に対応
    let dbLines = null;
    if (_dbStationRouteMap) {
      const v = _dbStationRouteMap[st];
      if (Array.isArray(v)) dbLines = v;
      else if (v && Array.isArray(v.realpro_lines)) dbLines = v.realpro_lines;
    }
    // ★ 修正(Bug2): DBキャッシュ単独優先 → ローカルマップとの和集合に変更。
    // seedMapsIfEmpty は既存DB行を修復しないため、重複キーバグ時代に汚染された
    // DB行（新大阪=東海道本線・おおさか東線のみ等）が残っていても、
    // ローカルマップの正しい路線（御堂筋線）が欠落しないようにする
    const localLines = STATION_LINE_MAP[st] || LEARNED_STATION_MAP[st]?.realpro_lines || [];
    const stLines = (dbLines && dbLines.length > 0)
      ? dbLines.concat(localLines.filter(l => !dbLines.includes(l)))
      : localLines;
    for (const l of stLines) {
      if (!lines.includes(l)) lines.push(l);
    }
  }
  return lines;
}

// 指定駅から乗り換え1回で到達できる全路線名を返す（STATION_LINE_MAP を逆引き）
function getOneTransferLines(hubStations) {
  const lines = new Set();
  for (const rawSt of hubStations) {
    const candidates = (typeof STATION_HUB_MAP !== "undefined" && STATION_HUB_MAP[rawSt])
      ? STATION_HUB_MAP[rawSt]
      : [rawSt];
    for (const st of candidates) {
      const directLines = STATION_LINE_MAP[st] || LEARNED_STATION_MAP[st]?.realpro_lines || [];
      for (const line of directLines) lines.add(line);
      // 直通路線に属する全駅のSTATION_LINE_MAPエントリから乗り換え路線を収集
      for (const line of directLines) {
        for (const stLines of Object.values(STATION_LINE_MAP)) {
          if (stLines.includes(line)) {
            for (const tl of stLines) lines.add(tl);
          }
        }
      }
    }
  }
  return [...lines];
}

// ── 「梅田まで電車1本」＝目的駅に乗り換えなしで着く沿線の駅すべて（2026-09-12 竹内）──
// 「梅田まで電車1本」「梅田まで乗り換えなし」「梅田直通」→ 梅田・東梅田・西梅田・大阪梅田・大阪（STATION_HUB_MAP）の
// 全路線を沿線に選び、その沿線の駅をリアプロの駅ページですべて選択する（page-script の select_all_line_stations）。
// 駅一覧は LINE_STATION_ORDER が部分的（阪急神戸線は武庫之荘まで等）なため、リアプロの駅ページ（全駅が出る）を正とする。
const DIRECT_COMMUTE_RE = /^(.{1,12}?)駅?(?:まで|から|へ|に)?(?:電車|地下鉄|JR)?で?(?:[1１一]本|(?:乗り?換え?|のりかえ)(?:なし|無し|不要|ゼロ|[0０]回)|直通)/;
/** 2026-12-07: 「御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」→ 目的駅ハブの乗り換えなし沿線 */
const LINE_HUB_PAREN_COMMUTE_RE = /^(.{1,16}?線)\s*[（(]\s*(.{1,12}?)\s*(?:駅)?\s*(?:(?:乗り?換え?|のりかえ)(?:なし|無し|不要)|直通)\s*[）)]/;
// 乗り換えなしで直通運転している路線（その路線の駅から目的駅まで1本）
const DIRECT_THROUGH_LINES = {
  "大阪市高速軌道御堂筋線": ["北大阪急行南北線"], // 御堂筋線は江坂から北急へ直通（千里中央・箕面萱野まで1本）
  "北大阪急行南北線": ["大阪市高速軌道御堂筋線"],
  "JR東西線": ["福知山線", "片町線"],              // JR宝塚線・学研都市線と直通
};
const DIRECT_THROUGH_BY_STATION = {
  "大阪": ["福知山線"], // JR宝塚線は大阪始発（尼崎から先も乗り換えなし）
};
function resolveDirectCommute(rawArea) {
  if (!rawArea) return null;
  const targets = [], hubStations = [], lines = [];
  const push = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
  for (const part of rawArea.split(/[、，,・\/\s]+/)) {
    // 「御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」→ 目的は梅田ハブ（線は直通制限に使う）
    const pm = part.match(LINE_HUB_PAREN_COMMUTE_RE);
    let m = part.match(DIRECT_COMMUTE_RE);
    let forceLines = null;
    if (pm) {
      let tgt0 = String(pm[2] || "").replace(/駅$/, "").trim();
      tgt0 = AREA_STATION_ALIASES[tgt0] || STATION_ALIASES[tgt0] || tgt0;
      m = tgt0 ? [part, tgt0] : null;
      const canon = lineNameToCanonical(pm[1]) || pm[1];
      if (canon) forceLines = [canon].concat(DIRECT_THROUGH_LINES[canon] || []);
    }
    if (!m) continue;
    for (let tgt of m[1].split(/または|もしくは|[かや]/)) {
      tgt = tgt.replace(/駅$/, "").trim();
      for (const _pfx of LINE_PREFIXES_TO_STRIP) {
        if (tgt.startsWith(_pfx) && tgt.length > _pfx.length) { tgt = tgt.slice(_pfx.length).trim(); break; }
      }
      tgt = AREA_STATION_ALIASES[tgt] || STATION_ALIASES[tgt] || tgt;
      // 「梅田までバス1本」等の取り違え防止: 目的駅はハブ or 既知駅の完全一致のみ（あいまい一致は使わない）
      if (!tgt || /まで|から|バス|徒歩|自転車/.test(tgt)) continue;
      const hub = (typeof STATION_HUB_MAP !== "undefined" && STATION_HUB_MAP[tgt])
        || ((STATION_LINE_MAP[tgt] || LEARNED_STATION_MAP[tgt]?.realpro_lines?.length) ? [tgt] : null);
      if (!hub) continue;
      push(targets, tgt);
      for (const st of hub) {
        push(hubStations, st);
        const stLines = forceLines && forceLines.length
          ? forceLines
          : (STATION_LINE_MAP[st] || getLearnedStationLines(st) || []);
        for (const l of stLines) {
          push(lines, l);
          if (!forceLines) (DIRECT_THROUGH_LINES[l] || []).forEach(tl => push(lines, tl));
        }
        if (!forceLines) (DIRECT_THROUGH_BY_STATION[st] || []).forEach(tl => push(lines, tl));
      }
    }
  }
  if (!targets.length) return null;
  const route_ids = [];
  lines.forEach(l => push(route_ids, lineNameToRouteId(l)));
  if (!route_ids.length) return null;
  return { targets, hub_stations: hubStations, lines, route_ids };
}

function buildAreaRouteCodes(c, mode = "auto") {
  const rawArea = (c.desired_area || c.area || "").trim();
  const city_codes = [], route_ids = [];
  if (!rawArea) return { city_codes, route_ids };

  // 「大阪市」「大阪市内」 → 全区
  if (/^大阪市(内)?$/.test(rawArea)) {
    Object.values(WARD_CODE_MAP).filter((_, i) => Object.keys(WARD_CODE_MAP)[i].startsWith("大阪市")).forEach(v => city_codes.push(v));
    return { city_codes, route_ids };
  }

  const parts = parseAreaTokens(rawArea);
  const _stationRoutePairs = []; // 駅モード用: greedy covering set 計算に使用
  for (const part of parts) {
    // 広域地名マップ（北摂・河内等: 1トークン→複数市区）を最優先でチェック
    // ★ 2026-11-19 「堺市」は駅名（JR阪和線 堺市駅）でもある。駅モードの明示・「堺市駅」と書いた時だけ駅に回す
    const _multiAsStation = !!STATION_LINE_MAP[part] && (mode === "station" || rawArea.includes(part + "駅"));
    if (MULTI_WARD_MAP[part] && !_multiAsStation) {
      MULTI_WARD_MAP[part].forEach(ward => {
        if (WARD_CODE_MAP[ward] && !city_codes.includes(WARD_CODE_MAP[ward]))
          city_codes.push(WARD_CODE_MAP[ward]);
      });
      continue;
    }
    if (mode === "ward") {
      // 地域モード: WARD_CODE_MAP → NEIGHBORHOOD_WARD_MAP のみ。路線IDは追加しない
      // resolveWardLoose を使い「鶴見区横堤」→「鶴見区」のような区名+駅名連結トークンも正しく解決する
      if (WARD_CODE_MAP[part]) {
        if (!city_codes.includes(WARD_CODE_MAP[part])) city_codes.push(WARD_CODE_MAP[part]);
      } else {
        const neighWard = resolveWardLoose(part);
        if (neighWard && WARD_CODE_MAP[neighWard] && !city_codes.includes(WARD_CODE_MAP[neighWard]))
          city_codes.push(WARD_CODE_MAP[neighWard]);
      }
      continue;
    }
    if (mode === "station") {
      // 駅モード: 線名トークン（例: 御堂筋線）→ lineNameToRouteId で路線ID直指定
      // （「〜線」で終わる実在駅は除外。路線として解決できない場合は従来通り駅解決にフォールスルー）
      // ※ LEARNED_STATION_MAP は判定に使わない: 「御堂筋線」が駅として誤学習される事故（2026-06-24 web_search由来）で
      //   ガードがすり抜け、駅名として送信→リアプロで死ぬバグがあった。路線として解決できるなら学習データより優先する。
      // 都市名・府県名トークンを駅として解決しない（「大阪・難波」の「大阪」が大阪環状線になるのを防ぐ）
      const AREA_PREFIX_SKIP = new Set(["大阪", "大阪府", "東京", "京都", "神戸", "兵庫", "奈良", "大阪市"]);
      if (AREA_PREFIX_SKIP.has(part)) continue;
      if (part.endsWith('線') && !STATION_LINE_MAP[part]) {
        const lineId = lineNameToRouteId(part);
        if (lineId) {
          if (!route_ids.includes(lineId)) route_ids.push(lineId);
          continue;
        }
      }
      // 駅モード: 路線IDのみ追加（city_codesは追加しない → 所在地フィールドに入らないようにする）
      let station = resolveStation(part);
      // 「阪急茨木市」「JR高槻」等: 市サフィックスガードでnull→resolveWithLinePrefixesで再解決
      if (!station) {
        const _pfxR = resolveWithLinePrefixes(part);
        if (_pfxR?.type === "station") station = _pfxR.resolved;
      }
      const stationKey = station || part;
      const lines = getHubLines(stationKey);
      const _stIds = [];
      lines.forEach(l => { const id = lineNameToRouteId(l); if (id && !_stIds.includes(id)) _stIds.push(id); });
      _stationRoutePairs.push({ stationKey, routeIds: _stIds });
      continue;
    }
    // auto: 従来の自動判定
    if (WARD_CODE_MAP[part]) {
      if (!city_codes.includes(WARD_CODE_MAP[part])) city_codes.push(WARD_CODE_MAP[part]);
      continue;
    }
    // 「大阪市内」トークン → 大阪市全区コード
    if (part === '大阪市内') {
      Object.entries(WARD_CODE_MAP)
        .filter(([k]) => k.startsWith('大阪市'))
        .forEach(([, v]) => { if (!city_codes.includes(v)) city_codes.push(v); });
      continue;
    }
    // 短縮線名（例: 御堂筋線）→ LINE_ALIAS_MAP → LINE_ROUTE_MAP
    if (part.endsWith('線') && typeof LINE_ALIAS_MAP !== 'undefined') {
      const fullLineName = LINE_ALIAS_MAP[part] || part;
      const lineId = LINE_ROUTE_MAP[fullLineName];
      if (lineId && !route_ids.includes(lineId)) route_ids.push(lineId);
      continue;
    }
    const neighWard = resolveWard(part);
    // LEARNED_STATION_MAPに収録済みの駅は地域ガードを通過させない（学習済み駅が地域扱いされるバグ修正）
    const _isLearnedSt = LEARNED_STATION_MAP[part]?.realpro_lines?.length > 0;
    // 「高槻」→「高槻市」のように市サフィックス補完で解決できた場合は市区として優先する
    // （STATION_LINE_MAPに駅名として登録されていても、〇〇市として解決できれば市区扱い）
    const _resolvedByMunicipality = !!(WARD_CODE_MAP[part + "市"] || WARD_CODE_MAP["大阪市" + part] || WARD_CODE_MAP["堺市" + part]);
    if (neighWard && (!STATION_LINE_MAP[part] || _resolvedByMunicipality) && !_isLearnedSt) {
      if (WARD_CODE_MAP[neighWard] && !city_codes.includes(WARD_CODE_MAP[neighWard]))
        city_codes.push(WARD_CODE_MAP[neighWard]);
      continue;
    }
    let station = resolveStation(part);
    // 「阪急茨木市」「JR高槻」等: 市サフィックスガードでnull→resolveWithLinePrefixesで再解決
    if (!station) {
      const _pfxR = resolveWithLinePrefixes(part);
      if (_pfxR?.type === "station") station = _pfxR.resolved;
    }
    const stationKey = station || part;
    const ward = STATION_WARD_MAP[stationKey] || findStationWard(part);
    if (ward && WARD_CODE_MAP[ward] && !city_codes.includes(WARD_CODE_MAP[ward])) city_codes.push(WARD_CODE_MAP[ward]);
    const lines = getHubLines(stationKey); // ハブ駅展開
    // LINE_ROUTE_MAP[l] 直参照ではなく lineNameToRouteId() 経由で表記ゆれ吸収
    // 学習データの「Osaka Metro〇〇線」等も正しく route_id に変換できる
    lines.forEach(l => { const id = lineNameToRouteId(l); if (id && !route_ids.includes(id)) route_ids.push(id); });
  }
  // 駅モード: 各駅の全沿線IDをそのまま追加（駅に紐づく全路線を対象にする）
  if (mode === "station" && _stationRoutePairs.length > 0) {
    _stationRoutePairs.forEach(p => {
      p.routeIds.forEach(rid => { if (!route_ids.includes(rid)) route_ids.push(rid); });
    });
  }
  return { city_codes, route_ids };
}



// ── 各サイトの検索手順定義（ここを調整して使う） ──────────────────
const SITE_CONFIG = {
  realpro: {
    name: "リアプロ",
    icon: "🏠",
    steps: (c, mode = "pinpoint", areaMode = null) => {
      const d = buildCondData(c, mode);

      // 明示的な地域/駅フィールドがある場合はそちらを優先（UI 2フィールド化対応）
      const _explWard = (c.area_ward    || "").trim();
      const _explSt   = (c.area_station || "").trim();
      if (_explWard && !_explSt)  areaMode = "ward";
      if (_explSt)                areaMode = "station"; // 駅があれば駅優先

      // areaText は「駅フィールド > 地域フィールド > d.area」の順で使う
      const areaText = _explSt || _explWard || d.area || "";
      const areaClean = normalizeNumerals(areaText.replace(/周辺|付近|近く|エリア/g, "").trim());
      const _resolvedWard = resolveWard(areaClean);
      const neighborhoodWard = (_resolvedWard && !STATION_LINE_MAP[areaClean]) ? _resolvedWard : null;

      // ボタン押下 or 明示フィールドが絶対ルール。未選択時のみ自動判定
      let isLocation, isStation;
      if (areaMode === "ward") {
        isLocation = true; isStation = false;
      } else if (areaMode === "station") {
        isLocation = false; isStation = true;
      } else {
        isStation  = /駅|線/.test(areaText);
        isLocation = !!(neighborhoodWard) || /市|区|府|県|都|郡/.test(areaText);
      }
      const steps = [];
      let n = 1;

      // 地域・駅の両フィールドが埋まっている場合: 地域ステップを先に追加
      if (_explWard && _explSt) {
        const _wToks = parseAreaTokens(_explWard);
        const _multiWard = _wToks.length >= 2 && _wToks.every(t => !!WARD_CODE_MAP[t]) ? _wToks.join("　") : null;
        steps.push({
          num: n++,
          field: "【所在地】絞り込み",
          value: _multiWard || _explWard,
          hint: "左メニュー「所在地絞り込み ＋」をクリック → 都道府県を選択 → 市区郡を選択 → 右側「詳細な地域の設定へ進む ›」→ 地域を選択 → 「確定してリストへ」",
        });
        // 駅ステップは既存ロジックで続けて追加（areaMode = "station" 設定済み）
      }

      // ── STEP: エリア絞り込み ──
      if (areaText) {
        if (isLocation && !isStation) {
          // 市・区・府・県など → 所在地
          // 連結区名（例:「西区北区都島区中央区」）→「大阪市西区　大阪市北区　...」に展開
          let multiWardLabel = null;
          if (!neighborhoodWard) {
            const wardToks = parseAreaTokens(areaClean);
            if (wardToks.length >= 2 && wardToks.every(t => !!WARD_CODE_MAP[t])) {
              multiWardLabel = wardToks.join("　");
            }
          }
          const locationValue = multiWardLabel
            ? multiWardLabel
            : neighborhoodWard
              ? neighborhoodWard + "（" + areaClean + "）"
              : areaText;
          steps.push({
            num: n++,
            field: "【所在地】絞り込み",
            value: locationValue,
            note: d.isWide ? "広げて：大阪市内なら同じ区内も対象 / 隣接エリアも視野に" : null,
            hint: "左メニュー「所在地絞り込み ＋」をクリック → 都道府県を選択 → 市区郡を選択 → 右側「詳細な地域の設定へ進む ›」→ 地域を選択 → 「確定してリストへ」",
          });
        } else {
          // 駅名・沿線名 → 沿線・駅
          // トークン単位で「駅名」か「路線名（全線）」かを判別して個別ステップ表示
          const toks = parseAreaTokens(areaText);
          const _routeCandidates = toks.filter(t => t.endsWith("線") && !STATION_LINE_MAP[t] && !STATION_LINE_MAP[t.replace(/[町村]$/, "")]);
          const _stCandidates = toks.filter(t => !_routeCandidates.includes(t));
          const lineToks = _routeCandidates.filter(routeTok => {
            const routeInternal = lineNameToInternalName(routeTok) || routeTok;
            const isContextRoute = _stCandidates.some(stTok => {
              const stLines = findStationLines(stTok) ||
                              (LEARNED_STATION_MAP[stTok] && LEARNED_STATION_MAP[stTok].realpro_lines) || [];
              return stLines.some(sl => sl === routeInternal || sl === routeTok);
            });
            return !isContextRoute;
          });
          const stToks = _stCandidates;  // 路線候補トークンを完全に除外した残り

          // 駅名ステップ
          if (stToks.length > 0) {
            const stFirst = stToks[0];
            // STATION_LINE_MAP → LEARNED_STATION_MAP の順でフォールバック（学習済み駅でも隣接駅を表示）
            const lines = findStationLines(stFirst)
              || (LEARNED_STATION_MAP[stFirst]?.realpro_lines?.length ? LEARNED_STATION_MAP[stFirst].realpro_lines : null)
              || findStationLines(areaText);
            const linesText = lines ? lines.join(" / ") : null;
            let wideStationNote = null;
            if (d.isWide) {
              // linesがnullでも「隣の駅も選択する」ガイドは常に表示
              const adj = lines ? getAdjacentStations(stFirst, lines) : [];
              wideStationNote = adj.length > 0
                ? "広げて：" + stFirst + " ＋ 前後の駅「" + adj.join("・") + "」も追加で選択する"
                : "広げて：この駅 ＋ 隣の駅も追加で選択する（「駅名から絞り込み」で隣駅を検索）";
            }
            steps.push({
              num: n++,
              field: "【沿線・駅】絞り込み",
              value: stToks.join("・"),
              linesNote: linesText ? "選択する沿線: " + linesText : null,
              note: wideStationNote,
              hint: "左メニュー「沿線・駅絞り込み ＋」→「駅名から絞り込み」に駅名を入力 → 上記の沿線を選択 → 右側「駅の設定へ進む ›」→ 駅を選択 → 「確定してリストへ」",
            });
            if (d.isWide) {
              const ward = findStationWard(stFirst);
              steps.push({
                num: n++,
                field: "【所在地でも検索】広げてオプション",
                value: ward ? ward : stFirst + " 周辺の市区",
                note: ward ? stFirst + " がある市区 → 所在地でも検索して候補を広げる" : "この駅がある市区を所在地で検索して候補を広げる",
                hint: "左メニュー「所在地絞り込み ＋」→ 都道府県 → 市区郡（上記の市区）→ 詳細地域 → 「確定してリストへ」",
              });
            }
          }

          // 路線名ステップ（全線）
          lineToks.forEach(ln => {
            // 短縮線名（例: 御堂筋線）→ 正式名（大阪市高速軌道御堂筋線）を併記
            const fullLn = (typeof LINE_ALIAS_MAP !== 'undefined' && LINE_ALIAS_MAP[ln]) || ln;
            steps.push({
              num: n++,
              field: "【沿線・駅】絞り込み（全線）",
              value: (fullLn !== ln ? ln + "（" + fullLn + "）" : ln) + "：全線",
              hint: "左メニュー「沿線・駅絞り込み ＋」→「沿線から絞り込み」に路線名を入力 → 路線を選択 → 「全駅を選択」→ 「確定してリストへ」",
            });
          });

          // どちらも空（parseAreaTokens が機能しなかった場合）→ 元のareaTextで表示
          if (stToks.length === 0 && lineToks.length === 0) {
            const lines = findStationLines(areaText);
            steps.push({
              num: n++,
              field: "【沿線・駅】絞り込み",
              value: areaText,
              linesNote: lines ? "選択する沿線: " + lines.join(" / ") : null,
              hint: "左メニュー「沿線・駅絞り込み ＋」→「駅名から絞り込み」に駅名を入力 → 上記の沿線を選択 → 右側「駅の設定へ進む ›」→ 駅を選択 → 「確定してリストへ」",
            });
          }
        }
      }

      // ── STEP 2: 駅からの移動手段（徒歩） ──
      if (d.walkMin) {
        steps.push({
          num: n++,
          field: "駅からの徒歩",
          value: d.walkMin,
          hint: "左メニュー「駅からの移動手段」の分数入力欄に入力",
          copyRaw: c.walk_minutes ? String(c.walk_minutes) : null,
        });
      }

      // ── STEP 2b: 電車での通勤距離（Dijkstra展開済み）──
      // 「○○駅まで電車で△分」「○○まで乗り換えX回で△分」形式。徒歩・bare パターンは対象外
      if (d.commuteByTrain) {
        steps.push({
          num: n++,
          field: "電車での通勤距離",
          value: d.commuteByTrain.station + "まで電車で" + d.commuteByTrain.minutes + "分以内",
          hint: "Dijkstra展開で到達可能な駅を自動選択済み。絞り込み欄への追加入力は不要",
        });
      }

      // ── STEP 2c: 乗り換え回数（お客さんが明示した場合のみ）──
      if (d.transferCount) {
        steps.push({
          num: n++,
          field: "乗り換え回数",
          value: d.transferCount.text,
          hint: "通勤ルートの乗り換え回数制限（自動展開時の Dijkstra 探索条件）",
        });
      }

      // ── STEP 3: 賃料 ──
      if (d.rentMax) {
        steps.push({
          num: n++,
          field: d.isWide ? "賃料（広げて上限）" : "賃料（上限）",
          value: d.rentMax,
          note: d.rentWideNote,
          hint: "右側の詳細条件エリアで賃料上限を入力（管理費込みで考慮推奨）",
          copyRaw: d.rentMaxNum ? String(d.rentMaxNum) : null,
        });
      }

      // ── STEP 4: 間取り ──
      if (d.floorPlan) {
        steps.push({
          num: n++,
          field: "間取り",
          value: d.floorPlan,
          hint: "間取りのチェックボックスで該当を選択",
        });
      }

      // ── STEP 5: 築年数 ──
      if (d.buildingAge) {
        steps.push({
          num: n++,
          field: "築年数",
          value: d.buildingAge,
          hint: "「築〇年以内」で絞り込み",
        });
      }

      // ── STEP 6: 入居時期 ──
      if (d.moveInTime) {
        steps.push({
          num: n++,
          field: "入居時期",
          value: d.moveInTime,
          hint: "入居可能日・時期の条件で設定",
        });
      }

      // ── STEP 7: こだわり・設備 ──
      if (d.preferences) {
        steps.push({
          num: n++,
          field: "こだわり・設備",
          value: d.preferences,
          hint: "詳細検索の設備・条件から該当を選択",
        });
      }

      // ── STEP: 敷金礼金なし ──
      if (document.getElementById("adj-shikirei-free")?.checked || detectShikireiFlag(c)) {
        steps.push({
          num: n++,
          field: "敷金・礼金なし",
          value: "チェックあり（自動入力済み）",
          hint: "詳細検索「初期費用」→「敷金・礼金なし」にチェックを入れる",
        });
      }

      // ── STEP 8: NG条件（確認用） ──
      if (d.ngPoints) {
        steps.push({
          num: n++,
          field: "NG・除外条件（確認用）",
          value: d.ngPoints,
          hint: "この条件が当てはまる物件は除外して候補を絞る",
        });
      }

      // ── 広げて：広さの許容ルール（常に表示） ──
      if (d.isWide) {
        steps.push({
          num: n++,
          field: "広さの許容ルール",
          value: "面積下限を自動で −5㎡ 引き下げ（例: 25㎡以上 → 20㎡以上）",
          hint: "専有面積がお客さんの希望より少し小さい物件も候補に含めて確認する",
        });
      }

      return steps;
    },
  },

  itandi: {
    name: "itandi BB",
    icon: "📋",
    steps: (c, mode = "pinpoint") => {
      const d = buildCondData(c, mode);
      const rawArea = (c.desired_area || c.area || "").trim();

      // 大阪メトロの路線名変換（itandiは「高速電気軌道第N号線」表記）
      // ITANDI_LINE_MAP_FILL（popup-maps.js）と内容を統一。手順書ステップ表示に使用。
      // ※ カッコは ITANDI UI に合わせて半角。配列値は最初の項目を使用（近鉄難波・奈良線・東海道本線）
      const ITANDI_LINE_MAP = {
        "大阪市高速軌道御堂筋線":           "高速電気軌道第1号線(大阪メトロ御堂筋線)",
        "大阪市高速軌道谷町線":             "高速電気軌道第2号線(大阪メトロ谷町線)",
        "大阪市高速軌道四つ橋線":           "高速電気軌道第3号線(大阪メトロ四つ橋線)",
        "大阪市高速軌道中央線":             "高速電気軌道第4号線(大阪メトロ中央線)",
        "大阪市高速軌道千日前線":           "高速電気軌道第5号線(大阪メトロ千日前線)",
        "大阪市高速軌道堺筋線":             "高速電気軌道第6号線(大阪メトロ堺筋線)",
        "大阪市高速軌道長堀鶴見緑地線":     "高速電気軌道第7号線(大阪メトロ長堀鶴見緑地線)",
        "大阪市高速軌道今里筋線":           "高速電気軌道第8号線(大阪メトロ今里筋線)",
        "大阪市高速軌道南港ポートタウン線": "大阪市高速電気軌道南港ポートタウン線(大阪メトロ南港ポートタウン線)",
        "北大阪急行南北線":                 "北大阪急行電鉄",
        "阪急電鉄神戸線":                   "阪急神戸本線",
        "阪急電鉄宝塚線":                   "阪急宝塚本線",
        "阪急電鉄京都線":                   "阪急京都本線",
        "阪急電鉄千里線":                   "阪急千里線",
        "阪急電鉄箕面線":                   "阪急箕面線",
        "阪神電鉄本線":                     "阪神本線",
        "阪神電鉄阪神なんば線":             "阪神なんば線",
        "南海電鉄南海本線":                 "南海本線",
        "南海電鉄高野線":                   "南海高野線",
        "南海電鉄泉北線":                   "南海泉北線(泉北線)",
        "南海電鉄空港線":                   "南海空港線",
        "南海電鉄汐見橋線":                 "南海汐見橋線",
        "南海電鉄多奈川線":                 "南海多奈川線",
        "南海電鉄高師浜線":                 "南海高師浜線",
        "京阪電気鉄道京阪線":               "京阪本線",
        "京阪電気鉄道中之島線":             "京阪中之島線",
        "京阪電気鉄道交野線":               "京阪交野線",
        "大阪環状線":                       "大阪環状線",
        "JR東西線":                         "JR東西線",
        "片町線":                           "JR片町線(学研都市線)",
        "桜島線":                           "JR桜島線(JRゆめ咲線)",
        "阪和線":                           "阪和線(天王寺～和歌山)",
        "福知山線":                         "JR福知山線(新大阪～篠山口)(JR宝塚線)",
        "東海道本線":                       ["JR東海道本線(京都～大阪)(JR京都線)", "JR東海道本線(大阪～神戸)(JR神戸線(大阪～神戸))"],
        "おおさか東線":                     "おおさか東線",
        "関西本線":                         "JR関西本線(加茂～ＪＲ難波)(大和路線)",
        "近鉄難波・奈良線":                 ["近鉄難波線", "近鉄奈良線"],
        "近鉄南大阪線":                     "近鉄南大阪線",
        "近鉄大阪線":                       "近鉄大阪線",
        "近鉄長野線":                       "近鉄長野線",
        "近鉄道明寺線":                     "近鉄道明寺線",
        "近鉄けいはんな線":                 "近鉄けいはんな線",
        "阪堺電気軌道阪堺線":               "阪堺電軌阪堺線",
        "阪堺電気軌道上町線":               "阪堺電軌上町線",
        "大阪モノレール本線":               "大阪モノレール線",
        "大阪モノレール彩都線":             "国際文化公園都市線(大阪モノレール彩都線)",
        "能勢電鉄":                         "能勢電鉄妙見線",
        "能勢電鉄妙見線":                   "能勢電鉄妙見線",
        "能勢電鉄日生線":                   "能勢電鉄日生線",
        "近鉄信貴線":                       "近鉄信貴線",
        "近鉄西信貴ケーブル線":             "近鉄西信貴鋼索線(西信貴ケーブル)",
        "水間鉄道水間線":                   "水間鉄道水間線",
        "関西空港線":                       "JR関西空港線",
      };

      // 駅に対応するitandi路線名を取得（STATION_LINE_MAP → LEARNED_STATION_MAP の順）
      const _itandiToks = parseAreaTokens(rawArea);
      const _itandiStTok = _itandiToks.find(t =>
        STATION_LINE_MAP[t] ||
        (LEARNED_STATION_MAP[t] && LEARNED_STATION_MAP[t].itandi_lines && LEARNED_STATION_MAP[t].itandi_lines.length > 0)
      );
      const stationKey_i = _itandiStTok || (rawArea ? rawArea.replace(/駅|周辺|付近|近く/g, "").trim() : "");
      const stationLines_i = getHubLines(stationKey_i); // ハブ駅展開（梅田→御堂筋+谷町+四つ橋+阪急3線+阪神等）
      let itandiLines;
      if (stationLines_i.length > 0) {
        itandiLines = stationLines_i.map(l => ITANDI_LINE_MAP[l] || l);
      } else if (LEARNED_STATION_MAP[stationKey_i]?.itandi_lines?.length > 0) {
        itandiLines = LEARNED_STATION_MAP[stationKey_i].itandi_lines;
      } else {
        itandiLines = [];
      }
      const linesNote = itandiLines.length ? itandiLines.join(" / ") : null;

      // ペット条件の検出（動物種名も含む）
      const petNote = c.pet === true || /ペット|pet|犬|猫|ねこ|豆柴|マメ柴|柴犬|小型犬|中型犬|大型犬|動物飼育|動物可/i.test([c.preferences, c.notes, c.other_requests, c.additional_conditions].filter(Boolean).join(" ")) ? "ページ最下部「入居条件（その他）」→「ペット相談」にチェック" : null;
      // 敷金礼金なし条件の検出
      const shikireiNote = !!(document.getElementById("adj-shikirei-free")?.checked) || detectShikireiFlag(c);

      return [
        {
          num: 1,
          field: "エリア絞り込み",
          value: d.area,
          hint: "「所在地で絞り込み」→ 大阪府 → 市区選択 → 確定\nまたは「路線・駅で絞り込み」→ 大阪府 → 路線 → 駅 → 確定",
          linesNote: linesNote ? `itandiの路線名：${linesNote}` : null,
        },
        {
          num: 2,
          field: "賃料（上限）",
          value: d.rentMax,
          hint: "賃料の上限欄に入力（万円単位）。「管理費・共益費込み」にもチェックを忘れずに",
          copyRaw: d.rentMaxNum ? String(d.rentMaxNum) : null,
        },
        {
          num: 3,
          field: "駅徒歩",
          value: d.walkMin,
          hint: "「駅徒歩」欄に分数を入力",
        },
        // _o: 電車通勤・乗り換え回数で追加されるステップ数（num の基底に加算）
        ...(function() {
          const _o = (d.commuteByTrain ? 1 : 0) + (d.transferCount ? 1 : 0);
          return [
            d.commuteByTrain ? {
              num: 4,
              field: "電車での通勤距離",
              value: d.commuteByTrain.station + "まで電車で" + d.commuteByTrain.minutes + "分以内",
              hint: "Dijkstra展開で到達可能な駅を自動選択済み。絞り込み欄への追加入力は不要",
            } : null,
            d.transferCount ? {
              num: 4 + (d.commuteByTrain ? 1 : 0),
              field: "乗り換え回数",
              value: d.transferCount.text,
              hint: "通勤ルートの乗り換え回数制限（自動展開時の探索条件）",
            } : null,
            {
              num: 4 + _o,
              field: "間取り",
              value: d.floorPlan,
              hint: "「間取り」セクションのチェックボックスから選択（1R〜5K以上）",
            },
            {
              num: 5 + _o,
              field: "築年数",
              value: d.buildingAge,
              hint: "「築年数」欄に数字を入力（例：15 → 15年以内）",
            },
            {
              num: 6 + _o,
              field: "特記設備",
              value: d.preferences,
              hint: "バス・トイレ別はサイドバー「バス・トイレ」→「バス・トイレ別」をチェック",
            },
            {
              num: 7 + _o,
              field: "NG条件（確認用）",
              value: d.ngPoints,
              hint: "この条件に当てはまる物件は候補から除外",
            },
            petNote ? {
              num: 8 + _o,
              field: "ペット相談",
              value: "チェックあり",
              hint: petNote,
            } : null,
            shikireiNote ? {
              num: 9 + _o,
              field: "敷金・礼金なし",
              value: "チェックあり（自動入力済み）",
              hint: "「初期費用・敷金礼金」→「敷金・礼金なし」にチェック",
            } : null,
          ];
        })(),
      ].filter(Boolean).filter((s) => s.value);
    },
  },

  reins: {
    name: "レインズ",
    icon: "🔍",
    steps: (c, mode = "pinpoint") => {
      const d = buildCondData(c, mode);
      const rawArea = (c.desired_area || c.area || "").trim();
      const steps = [];
      let n = 1;

      // 物件種別（必須・固定）
      steps.push({
        num: n++,
        field: "物件種別",
        value: "賃貸マンション",
        hint: "「物件種別1」プルダウン →「賃貸マンション」を選択（必須）",
      });

      // エリア絞り込み（沿線・駅 or 所在地）
      const _reinsToks = parseAreaTokens(rawArea);
      const _reinsStTok = _reinsToks.find(t =>
        STATION_LINE_MAP[t] ||
        (LEARNED_STATION_MAP[t] && LEARNED_STATION_MAP[t].reins_line)
      );
      const stationKey = _reinsStTok || rawArea.replace(/駅|周辺|付近|近く/g, "").trim();
      const stationLines = stationKey ? getHubLines(stationKey) : []; // ハブ駅展開
      if (stationLines.length) {
        // 沿線モード — 内部名をREINS表記に変換
        const reinsLines = stationLines.map(l => REINS_LINE_MAP[l] || l);
        const wideNote = mode === "wide" ? "。広げて検索の場合は沿線2・3に複数路線を追加可" : "";
        steps.push({
          num: n++,
          field: "沿線名",
          value: reinsLines.join(" / "),
          hint: `「沿線1」の「入力ガイド」→ 近畿圏 → 大阪府 → 次へ → 路線選択${wideNote}`,
        });
        steps.push({
          num: n++,
          field: "駅名",
          value: stationKey,
          hint: "「駅名」欄に直接入力（「駅」不要）",
        });
      } else if (rawArea) {
        // 所在地モード（広げて検索の場合は所在地2・3に隣接エリアを追加）
        const wideNote = mode === "wide" ? "。広げて検索の場合は所在地2・3に隣接区も追加可" : "";
        steps.push({
          num: n++,
          field: "所在地（市・区）",
          value: rawArea,
          hint: `「所在地範囲選択1」の「入力ガイド」ボタン → 大阪府 → 市・区を選択${wideNote}`,
        });
      }

      // 駅から徒歩
      if (d.walkMin) {
        steps.push({
          num: n++,
          field: "駅から徒歩",
          value: d.walkMin,
          hint: "「駅から徒歩」欄に数字のみ入力（例：10）",
          copyRaw: c.walk_minutes ? String(c.walk_minutes) : null,
        });
      }

      // 電車での通勤距離（Dijkstra展開済み）
      if (d.commuteByTrain) {
        steps.push({
          num: n++,
          field: "電車での通勤距離",
          value: d.commuteByTrain.station + "まで電車で" + d.commuteByTrain.minutes + "分以内",
          hint: "Dijkstra展開で到達可能な駅を自動選択済み。絞り込み欄への追加入力は不要",
        });
      }

      // 乗り換え回数（お客さんが明示した場合のみ）
      if (d.transferCount) {
        steps.push({
          num: n++,
          field: "乗り換え回数",
          value: d.transferCount.text,
          hint: "通勤ルートの乗り換え回数制限（自動展開時の探索条件）",
        });
      }

      // 賃料（万円）
      if (d.rentMax) {
        const rentMaxMan = d.rentMaxNum ? Math.ceil(d.rentMaxNum / 10000) : null;
        steps.push({
          num: n++,
          field: "賃料（上限）",
          value: d.rentMax,
          hint: "賃料の「上限」欄に万円単位で入力",
          copyRaw: rentMaxMan ? String(rentMaxMan) : null,
        });
      }

      // 建物使用部分面積（平米指定がある場合）
      if (d.areaMin) {
        steps.push({
          num: n++,
          field: "建物使用部分面積",
          value: `${d.areaMin}㎡以上`,
          hint: `「建物使用部分面積」の左欄（FROM）に「${d.areaMin}」を入力（マンション専用欄）`,
          copyRaw: String(d.areaMin),
        });
      }

      // 間取部屋数・間取タイプ（平米表記を除外してから処理）
      if (d.floorPlan) {
        const typeSet = new Set();
        const roomNums = [];
        d.floorPlan.split(/[・,、\/\.\s]+/).forEach(p => {
          p = p.trim();
          // 平米・㎡・m2 を含むトークンは面積条件なので間取り処理をスキップ
          if (/平米|㎡|m2|m²/i.test(p)) return;
          const pu = p.toUpperCase();
          // 間取部屋数の抽出
          const m = pu.match(/^(\d+)/);
          if (m) roomNums.push(parseInt(m[1]));
          else if (/^(R|K|DK|LK|LDK|SK|SDK|SLK|SLDK|ワンルーム)/.test(pu)) roomNums.push(1);
          // 間取タイプの抽出
          if (pu === "1R" || pu === "R") typeSet.add("ワンルーム");
          else if (/^\d*SLDK$/.test(pu)) typeSet.add("SLDK");
          else if (/^\d*SLK$/.test(pu)) typeSet.add("SLK");
          else if (/^\d*SDK$/.test(pu)) typeSet.add("SDK");
          else if (/^\d*SK$/.test(pu)) typeSet.add("SK");
          else if (/^\d*LDK$/.test(pu)) { typeSet.add("LDK"); if (mode === "wide") typeSet.add("DK"); }
          else if (/^\d*LK$/.test(pu)) typeSet.add("LK");
          else if (/^\d*DK$/.test(pu)) typeSet.add("DK");
          else if (/^\d*K$/.test(pu)) typeSet.add("K");
        });

        if (roomNums.length) {
          steps.push({
            num: n++,
            field: "間取部屋数",
            value: `${Math.min(...roomNums)}室 〜 ${Math.max(...roomNums)}室`,
            hint: "「間取部屋数」の FROM/TO 欄に室数を入力",
            copyRaw: String(Math.min(...roomNums)),
          });
        }
        if (typeSet.size) {
          steps.push({
            num: n++,
            field: "間取タイプ",
            value: Array.from(typeSet).join(" / "),
            hint: "「間取タイプ」のチェックボックスから選択（ワンルーム／K／DK／LK／LDK など）",
          });
        }
      }

      // 築年月（築N年以内 → YYYY年以降に変換）
      if (c.building_age) {
        const fromYear = new Date().getFullYear() - parseInt(c.building_age);
        steps.push({
          num: n++,
          field: "築年月（FROM）",
          value: `${fromYear}年以降（築${c.building_age}年以内）`,
          hint: `「築年月」の「FROM」ドロップダウンで「${fromYear}年」を選択`,
          copyRaw: String(fromYear),
        });
      }

      // 設備・条件・住宅性能等（テキストエリア）
      if (d.preferences) {
        steps.push({
          num: n++,
          field: "設備・条件",
          value: d.preferences,
          hint: "「設備・条件・住宅性能等」テキストエリアに入力。「入力ガイド」ボタンから選択肢を追加も可（ペット相談・駐車場など）",
        });
      }

      // NG条件（確認用）
      if (d.ngPoints) {
        steps.push({
          num: n++,
          field: "NG条件（確認用）",
          value: d.ngPoints,
          hint: "この条件に当てはまる物件は候補から外す",
        });
      }

      return steps.filter(s => s.value);
    },
  },
};

// ── 条件データの整形 ──────────────────────────────────────────────
function buildCondData(c, mode = "pinpoint") {
  const rentMaxRaw = c.rent_max || c.max_rent || null;
  const rentMin    = c.rent_min || null;

  // 広げて検索：家賃上限を自動拡張
  let effectiveRentMax = rentMaxRaw;
  let rentWideNote = null;
  // v2.5.79: 家賃の上限が「必ず」のお客様は広げても上げない（wide-rent.js）
  const _rentMust = self.AxlxWideRent ? self.AxlxWideRent.rentMust(c) : false;
  if (mode === "wide" && rentMaxRaw && !_rentMust) {
    const buffer = rentMaxRaw <= 100000 ? 5000 : 10000;
    effectiveRentMax = rentMaxRaw + buffer;
    rentWideNote = `元の上限 ${formatYen(rentMaxRaw)} ＋${buffer.toLocaleString()}円まで許容`;
  } else if (mode === "wide" && rentMaxRaw && _rentMust) {
    rentWideNote = "家賃の上限は必ず（広げても上げない）";
  }

  return {
    area:         c.desired_area || c.area || null,
    rentMax:      effectiveRentMax ? formatYen(effectiveRentMax) : null,
    rentMaxNum:   effectiveRentMax,
    rentWideNote: rentWideNote,
    rentMin:      rentMin ? formatYen(rentMin) : null,
    rentRange:    buildRentRange(rentMin, effectiveRentMax),
    floorPlan:    c.floor_plan || c.layout || null,
    areaMin:      (function() {
      const raw = c.floor_area_min || parseAreaMin(c.floor_plan) || parseAreaMin(c.preferences) || parseAreaMin(c.other_requests) || null;
      if (!raw || mode !== "wide") return raw;
      return Math.max(0, raw - 5); // 広げて検索: 面積下限を -5㎡ 自動引き下げ
    })(),
    areaMax:      c.floor_area_max || null,
    petOk:        c.pet === true,
    walkMin:      c.walk_minutes ? c.walk_minutes + "分以内" : null,
    commuteByTrain: (function() {
      const rawText = c.desired_area || c.area || "";
      // ① 電車/バス 明示パターン「○○まで電車で45分」
      let m = rawText.match(/([^\s、。,　]{1,10}?)駅?(?:まで|から)(?:電車|バス)で?(\d+)分/);
      // ② 乗り換えX回+分数パターン「○○まで乗り換え1回で30分」（電車省略でも乗り換え指定なら電車確定）
      if (!m) m = rawText.match(/([^\s、。,　]{1,10}?)駅?(?:まで|から)乗り換え\d+回[^\d]*(\d+)分/);
      if (!m) return null;
      const station = m[1].replace(/^(?:JR|阪急|阪神|南海|近鉄|京阪|大阪メトロ|地下鉄)\s*/, "").trim();
      const mins = parseInt(m[2], 10);
      return (station && mins > 0) ? { station: station, minutes: mins } : null;
    })(),
    transferCount: (function() {
      const allText = [c.desired_area, c.area, c.preferences, c.other_requests].filter(Boolean).join(" ");
      // 直通・乗り換えなし
      if (/乗り換えなし|乗換なし|直通/.test(allText)) return { transfers: 0, text: "なし（直通）" };
      // 乗り換えX回 / X回乗り換え（各種表記）
      const m = allText.match(/(?:乗り換え|乗換え?)(\d+)回|(\d+)回(?:乗り換え|乗換え?)/);
      if (!m) return null;
      const n = parseInt(m[1] || m[2], 10);
      return { transfers: n, text: n + "回以内" };
    })(),
    buildingAge:  c.building_age ? c.building_age + "年以内" : null,
    initialCost:  c.initial_cost_limit ? formatYen(c.initial_cost_limit) : null,
    moveInTime:   c.move_in_time || null,
    preferences:  c.preferences || null,
    ngPoints:     c.ng_points || null,
    otherReqs:    c.other_requests || null,
    // 2026-09-29 v2.5.39 要望の項目（サーバーの /api/property-customers が customer-wants.itemizeWants で作る。検索には入れない・見えるだけ）
    wantItems:    Array.isArray(c.want_items) ? c.want_items : null,
    isWide:       mode === "wide",
  };
}

// 2026-09-29 v2.5.39 竹内「1つ1つ分かりやすく（カウンターキッチン等）。設備系は設備・NG は NG・その他はその他」:
//   要望の項目を札で見せる（設備＝緑・NG＝赤・その他＝灰。「採点外」＝採点の札が無い要望・🔎＝検索の入力に入る物）。
//   拡張は項目を作らない（サーバーの want_items を表示するだけ＝読み取りの決まりは1か所）
function _wantChipsHtml(items) {
  if (!Array.isArray(items) || !items.length) return "";
  const k = (w) => (w.kind === "設備" ? "k-equip" : w.kind === "NG" ? "k-ng" : "k-other");
  return `<div class="want-items">${items.map((w) =>
    `<span class="want-chip ${k(w)}${w.note ? " note" : ""}" title="${esc(`${w.kind}｜出所: ${w.source || ""}｜採点: ${w.scoring || "効いていない"}`)}"><b>${esc(w.kind)}</b>${esc(w.label || "")}${w.strong ? "[必須]" : ""}${w.soft ? "（できれば）" : ""}${!w.scoring && !w.note ? "<i>採点外</i>" : ""}${w.search ? "<i>🔎</i>" : ""}</span>`
  ).join("")}</div>`;
}

// preferencesテキストから面積下限を抽出（例: "25平米以上" → 25）
function parseAreaMin(prefs) {
  if (!prefs) return null;
  const m = prefs.match(/(\d+)\s*(?:平米|㎡|m2|m²)\s*以上/i);
  return m ? Number(m[1]) : null;
}

// 敷金礼金なし希望の検出（ng_points / preferences / other_requests から）
function detectShikireiFlag(c) {
  if (!c) return false;
  /**
   * ★ 2026-11-16 録画: 敷金・礼金なしがチェックされなかった。
   *   ① DB の真偽欄（shikirei_free / prefer_no_shikirei）
   *   ② 顧客メモ文（中黒「・」付き表記も含む）
   */
  if (c.shikirei_free === true || c.shikirei_free === "true" || c.shikirei_free === 1) return true;
  if (c.prefer_no_shikirei === true || c.prefer_no_shikirei === "true") return true;
  const text = [
    c.preferences, c.ng_points, c.other_requests, c.property_memo, c.notes,
    c.additional_conditions, c.raw_format_text, c.condition_summary,
  ].filter(Boolean).join(" ");
  return /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0|初期費用.*抑/.test(text);
}

function formatYen(n) {
  if (!n) return null;
  if (n >= 10000) return (n / 10000).toFixed(1) + "万円";
  return n.toLocaleString() + "円";
}

function buildRentRange(min, max) {
  if (!min && !max) return null;
  if (!min) return "〜" + formatYen(max);
  if (!max) return formatYen(min) + "〜";
  return formatYen(min) + "〜" + formatYen(max);
}

function hasConditions(c) {
  return !!(
    c.desired_area || c.area ||
    c.rent_max || c.max_rent || c.rent_min ||
    c.floor_plan || c.layout ||
    c.walk_minutes || c.building_age
  );
}

// ── HTML helper ───────────────────────────────────────────────────
function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── State ─────────────────────────────────────────────────────────
let allCustomers = [];
let selectedCustomer = null;
let selectedSite = null;
let searchMode = "pinpoint"; // "pinpoint" | "wide"
let currentAreaMode = "ward"; // "station" | "ward" — ボタン押下が絶対ルール（自動判定より優先）
let _areaModeSource = "auto"; // "auto"=静的/API自動判定, "user"=手動クリック — "user"のときAPIによる上書きを禁止
// currentAreaMode を「駅で選択／地域で選択」ボタンに反映する
// （2026-09-12: 未定義のまま3箇所で呼ばれ、自動で駅モードへ昇格する時に ReferenceError で自動入力が止まっていた）
function updateAreaModeUI() {
  document.getElementById("btn-mode-station")?.classList.toggle("active", currentAreaMode === "station");
  document.getElementById("btn-mode-ward")?.classList.toggle("active", currentAreaMode === "ward");
}
let currentAccount = ""; // "" = すべて / "sumora" / "ieyasu" / "giga" / "hasu"
let currentAreaTypeFilter = ""; // "" = all / "station" = 駅 / "ward" = 地域
let linkedOnly = true;   // 紐付け済みのみ表示（デフォルトON・初期表示を軽くする）
let todayOnly  = false;  // 今日対応のみ表示
const selectedCustomerIds = new Set(); // 一括検索: チェック中の顧客IDセット（文字列）

// アプリの「要対応」「あついお客さん」両方を含む: is_flagged または is_hot が true かつ申込後ステータス除外
var _POST_APPLY_STATUSES = new Set(["applying", "screening", "contract", "closed_won", "closed_lost"]);
function needsActionToday(c) {
  var conv = c.linked_conversation;
  if (!conv) return false;
  if (!conv.is_flagged && !conv.is_hot) return false;
  return !_POST_APPLY_STATUSES.has(conv.status);
}

function isCompletedToday(c) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return !!(
    (c.last_property_sent_at  && new Date(c.last_property_sent_at)  >= today) ||
    (c.property_viewed_at     && new Date(c.property_viewed_at)     >= today)
  );
}

function isViewedToday(c) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return !!(c.property_viewed_at && new Date(c.property_viewed_at) >= today);
}

function updateTodayBanner() {
  const banner = document.getElementById("today-banner");
  if (!banner) return;
  // v2.5.87 最新の人たちだけを仮に出している間は人数を出さない（全員が届いてから）
  if (typeof _customerListPartial !== "undefined" && _customerListPartial) { banner.style.display = "none"; return; }
  // ★ 2.8.378 ①: 全員をまだ読んでいない時は表示中の人の中の数（押すと全員から絞る）
  const _partialCount = _listPaging.hasMore && !_listSearchPool;
  const count = (_listSearchPool ? _mergeCustomerRows(allCustomers, _listSearchPool) : allCustomers).filter(needsActionToday).length;
  // v2.5.75: 押す物（今日対応の絞り込み）だけ・小さな灰色の1行。完了の時は押す物が無いので出さない
  if (count > 0) {
    banner.style.display = "block";
    banner.textContent = `今日対応 ${count}名${_partialCount ? "（表示中の" + allCustomers.length + "人のうち）" : ""}（押すと絞り込み）`;
    banner.title = "今日対応が必要なお客様だけに絞り込みます（もう一度押すと戻ります）";
  } else {
    banner.style.display = "none";
  }
}

// ── アンダーバーモード検出 ─────────────────────────────────────────
// リアプロページに iframe として埋め込まれているときは true
const isUnderbar = window.self !== window.top;

function notifyParent(action) {
  if (!isUnderbar) return;
  window.parent.postMessage({ from: "aixlinx-underbar", action }, "*");
}

// ── View switching ─────────────────────────────────────────────────
function setMiniMode(mini) {
  document.body.classList.toggle("mini-mode", mini);
}

function showView(id) {
  // ビュー切替時に残留バナーを即時削除（View 2 でサイトボタンの上に被らないように）
  document.getElementById('auto-parse-banner')?.remove();
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.getElementById(id).classList.add("active");
  if (isUnderbar) {
    /**
     * 2026-11-12 竹内さん「拡張ツールたまにちいさくなって中の画面がかなり小さくなり、
     *   お客さんリスト確認できない時がある」
     * 2026-11-13 竹内さん「お客さんの詳細おしたらこのようになってしまう」「リアプロのボタンを押したらこうなる」
     *   （どちらも**真っ白な画面**）
     *
     * ⚠ ここで画面を縮めると、CSS の `body.mini-mode .view` で**中身が消えて真っ白**になる。
     *   ・v2.7.9 で `id !== "view-list"` にした → 詳細（view-site）が真っ白
     *   ・v2.7.13 で `["view-instructions"]` にした → **リアプロのボタン（手順）が真っ白**
     *   → **どの画面でも自動では縮めない**。縮むのは**人が「たたむ」を押した時だけ**。
     *     画面を移る時は必ず「開いた状態」に戻す（＝真っ白を起こさない）。
     */
    setMiniMode(false);
    notifyParent("expand");
  }
}

// iframe内（リアプロ/itandi）はページのPermissions-Policyによりclipboard操作が完全ブロックされる
// → underbar.js（コンテンツスクリプト）にpostMessageでコピーを委託する
// サイドパネルモードは execCommand で直接コピー
function copyText(text) {
  if (isUnderbar) {
    window.parent.postMessage({ from: "aixlinx-underbar", action: "copy", text }, "*");
    return Promise.resolve();
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try { document.execCommand("copy"); } catch {}
  ta.remove();
  return Promise.resolve();
}

// ── View 1: Customer list ──────────────────────────────────────────
const CUSTOMER_CACHE_KEY = "aixlinx_customers";
const CUSTOMER_CACHE_TTL = 90 * 1000; // 90秒（フラグ変更が最大5分遅れるバグを修正）

function getCachedCustomers() {
  try {
    const raw = sessionStorage.getItem(CUSTOMER_CACHE_KEY);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CUSTOMER_CACHE_TTL) return null;
    return data;
  } catch { return null; }
}

function setCachedCustomers(data) {
  try {
    sessionStorage.setItem(CUSTOMER_CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch {}
}

// 2026-10-06 v2.5.80 竹内「物件検索する際の拡張ツールを開く際も重すぎる」:
//   旧: 開くたびに /api/property-customers（本番 325人で 1.69MB・br 324KB・約3秒）を待ってから一覧を出していた
//       （キャッシュは sessionStorage の90秒＝popup を開き直すと毎回消える）。
//   新: ①前回の一覧（chrome.storage.local・開き直しても残る）をすぐ出す ②裏で軽い形（?view=list・要約・人物像・申込の原文・
//       要望の項目の計算・会話の最後の発言を外した 537KB・br 約95KB）を取り直し、変わっていれば描き直す（検索の文字と見ていた場所はそのまま）。
//   お客様を開いた時は今まで通り ?id= で全部を取り直す（fetchFreshCustomer）。強制更新（↻）は待って描く
const CUSTOMER_LIST_STORE_KEY = "axlx_customer_list_v1";
function _readStoredCustomerList() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([CUSTOMER_LIST_STORE_KEY, AREA_BADGE_MEMO_KEY], (r) => {
        // v2.5.87 一覧の「駅／地域」の札の覚えも一緒に戻す（前回の表と同じ時だけ）
        _restoreAreaBadgeMemo(r && r[AREA_BADGE_MEMO_KEY]);
        resolve((r && r[CUSTOMER_LIST_STORE_KEY]) || null);
      });
    } catch (_) { resolve(null); }
  });
}
/**
 * ★ 2.8.378 ②: 中身が変わった時だけ書く（呼び出し元が sig を比べる）。入れるのは表示中の分だけ（検索用の全員は入れない）。
 *   ④ 小さな印 axlx_customer_list_at を一緒に書く（見張る側は大きな中身ではなく印だけを onChanged で見る）。
 */
function _storeCustomerList(data) {
  try {
    const o = {};
    o[CUSTOMER_LIST_STORE_KEY] = { ts: Date.now(), data, paging: _listPaging };
    o.axlx_customer_list_at = Date.now();
    chrome.storage.local.set(o);
  } catch (_) {}
}
function _renderCustomersKeepScroll() {
  const list = document.getElementById("customer-list");
  const top = list ? list.scrollTop : 0;
  // ★ 2.8.349: 描画例外でバナーだけ更新・一覧が「読み込み中」のまま残るのを止める
  try {
    updateTodayBanner();
    filterCustomers(document.getElementById("search-input")?.value || "");
  } catch (e) {
    console.warn("[popup] 一覧の描画に失敗:", e);
    try {
      if (list && (!list.children.length || /読み込み中/.test(String(list.textContent || "")))) {
        list.innerHTML = `<div class="state-msg">⚠️ 一覧の表示に失敗<br><small>${esc(String((e && e.message) || e))}</small></div>`;
      }
    } catch (_) {}
  }
  if (list) list.scrollTop = top;
}
/**
 * ★ 2.8.349: 一覧の「変わったか」印。全件 JSON.stringify（1MB超）はメインスレッドを固めて
 *   「読み込み中」のまま見えることがある → 件数＋端の id＋updated_at だけで比べる。
 */
function _listSig(data) {
  if (!Array.isArray(data) || !data.length) return "0";
  var n = data.length;
  var a = data[0] && data[0].id != null ? String(data[0].id) : "";
  var b = data[n - 1] && data[n - 1].id != null ? String(data[n - 1].id) : "";
  var maxU = "";
  var step = Math.max(1, Math.floor(n / 40));
  for (var i = 0; i < n; i += step) {
    var u = data[i] && data[i].updated_at != null ? String(data[i].updated_at) : "";
    if (u > maxU) maxU = u;
  }
  return n + "|" + a + "|" + b + "|" + maxU;
}
async function _fetchCustomerList(headN) {
  // ★ 2.8.349: 時間切れ無しだと「読み込み中...」のまま固まる（side panel で↻・focus 取り直し）
  const ctrl = new AbortController();
  const ms = headN ? LIST_HEAD_TIMEOUT_MS : LIST_FETCH_TIMEOUT_MS;
  const timer = setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, ms);
  try {
    const res = await fetch(`${API_BASE}/api/property-customers?view=list` + (headN ? "&limit=" + headN : ""), { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("一覧の取得が時間切れ（" + Math.round(ms / 1000) + "秒）");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
const LIST_MAPS_WAIT_MS = 300;
/**
 * ★ 2.8.378 ① 竹内さん「通常５０人でそこから押すごとにてんかいされていく」:
 *   一覧は最新（最後に動きのあった順）の 50人だけ読む。一番下の「さらに見る（＋50人）」で次の 50人を下に足す（同じ id は重ねない）。
 *   新しいサーバーは { rows, total, offset, limit, next_offset, has_more } を返す。古いサーバー（配列＝最新N人）でも動く:
 *   その時は offset が効かないので「さらに見る」で全員（?view=list）を1回読む。
 *   名前の検索・今日対応の絞り込みで表示中に居ない人を探す時だけ、全員を1回読んで検索用に持つ（_listSearchPool・storage には入れない）。
 *   番号で探すお客様（会話から押された・自動入力）が居ない時は ?id= で1人だけ取って足す（_ensureCustomerLoaded）。
 */
const LIST_PAGE_SIZE = 50;
var _listPaging = { total: null, nextOffset: 0, hasMore: false, legacy: false };
var _listMoreIds = new Set();
var _listMoreBusy = false;
var _listSearchPool = null;
var _listSearchPoolP = null;
function _parseCustomerPage(j, offset) {
  var off = Math.max(0, Math.floor(Number(offset) || 0));
  if (Array.isArray(j)) {
    return { rows: j, total: null, nextOffset: off + j.length, hasMore: j.length >= LIST_PAGE_SIZE, legacy: true };
  }
  var rows = j && Array.isArray(j.rows) ? j.rows : [];
  var total = j && j.total != null && Number.isFinite(Number(j.total)) ? Number(j.total) : null;
  var next = j && j.next_offset != null && Number.isFinite(Number(j.next_offset)) ? Number(j.next_offset) : off + rows.length;
  return { rows: rows, total: total, nextOffset: next, hasMore: !!(j && j.has_more), legacy: false };
}
async function _fetchCustomerPage(offset) {
  var off = Math.max(0, Math.floor(Number(offset) || 0));
  const ctrl = new AbortController();
  const timer = setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, LIST_HEAD_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/api/property-customers?view=list&limit=${LIST_PAGE_SIZE}&offset=${off}`, { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return _parseCustomerPage(await res.json(), off);
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("一覧の取得が時間切れ（" + Math.round(LIST_HEAD_TIMEOUT_MS / 1000) + "秒）");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
/** 並びを保って重ねない（先に来た方を残す） */
function _mergeCustomerRows(a, b) {
  var seen = new Set();
  var out = [];
  [a || [], b || []].forEach(function (arr) {
    arr.forEach(function (c) {
      if (!c || c.id == null) return;
      var k = String(c.id);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(c);
    });
  });
  return out;
}
function _findCustomer(id) {
  var k = String(id);
  return (allCustomers || []).find(function (x) { return String(x.id) === k; })
    || (_listSearchPool || []).find(function (x) { return String(x.id) === k; })
    || null;
}
/** 表示中に居ない人を一覧に入れる（開いた後の書き戻し・取り直しで同じ物を指すように） */
function _adoptCustomer(c) {
  if (!c || c.id == null) return c;
  var k = String(c.id);
  var hit = (allCustomers || []).find(function (x) { return String(x.id) === k; });
  if (hit) return hit;
  if (!Array.isArray(allCustomers)) allCustomers = [];
  allCustomers.push(c);
  _listMoreIds.add(k);
  return c;
}
/** 番号で探す。表示中・検索用に居なければ ?id= で1人だけ取る（全員は読まない） */
async function _ensureCustomerLoaded(id) {
  if (!id) return null;
  var c = _findCustomer(id);
  if (c) return _adoptCustomer(c);
  var fresh = await fetchFreshCustomer(id);
  if (!fresh || fresh.id == null || String(fresh.id) !== String(id)) return null;
  return _adoptCustomer(fresh);
}
/** 名前の検索・今日対応で使う全員（1回だけ読む・storage には入れない）。全員が表示中なら読まない */
function _ensureSearchPool() {
  if (_listSearchPool) return Promise.resolve(_listSearchPool);
  if (!_listPaging.hasMore) return Promise.resolve(null);
  if (!_listSearchPoolP) {
    _listSearchPoolP = _fetchCustomerList()
      .then(function (all) { _listSearchPool = Array.isArray(all) ? all : null; return _listSearchPool; })
      .catch(function (e) { console.warn("[popup] 検索用の全員の取得に失敗:", (e && e.message) || e); return null; })
      .finally(function () { _listSearchPoolP = null; });
  }
  return _listSearchPoolP;
}
async function _loadMoreCustomers() {
  if (_listMoreBusy) return;
  _listMoreBusy = true;
  var btn = document.getElementById("axlx-list-more-btn");
  if (btn) { btn.disabled = true; btn.textContent = "読み込み中…"; }
  try {
    if (_listPaging.legacy) {
      const all = await _fetchCustomerList();
      if (Array.isArray(all)) {
        all.forEach(function (c) { if (c && c.id != null) _listMoreIds.add(String(c.id)); });
        allCustomers = _mergeCustomerRows(allCustomers, all);
        _listPaging = { total: allCustomers.length, nextOffset: allCustomers.length, hasMore: false, legacy: true };
      }
    } else {
      const page = await _fetchCustomerPage(_listPaging.nextOffset);
      page.rows.forEach(function (c) { if (c && c.id != null) _listMoreIds.add(String(c.id)); });
      allCustomers = _mergeCustomerRows(allCustomers, page.rows);
      _listPaging = { total: page.total != null ? page.total : _listPaging.total, nextOffset: page.nextOffset, hasMore: page.hasMore, legacy: false };
    }
    const sig = _listSig(allCustomers);
    if (sig !== _customerListSig) {
      _customerListSig = sig;
      _storeCustomerList(allCustomers);
    }
    _renderCustomersKeepScroll();
  } catch (e) {
    console.warn("[popup] さらに見るの取得に失敗:", (e && e.message) || e);
    if (btn) { btn.disabled = false; btn.textContent = "⚠ 取れませんでした（もう一度押す）"; }
  } finally {
    _listMoreBusy = false;
  }
}
function _listMoreButtonHtml() {
  if (!_listPaging.hasMore) return "";
  var shown = (allCustomers || []).length;
  var left = _listPaging.total != null ? Math.max(0, _listPaging.total - shown) : null;
  var label = _listPaging.legacy
    ? "さらに見る（全員を読む）"
    : "さらに見る（＋" + LIST_PAGE_SIZE + "人）" + (left != null ? "・残り" + left + "人" : "");
  return `<div style="padding:8px 12px"><button type="button" id="axlx-list-more-btn" class="axlx-list-more-btn" style="width:100%;padding:6px;font-size:12px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;color:#334155;cursor:pointer">${esc(label)}</button></div>`;
}
try {
  document.addEventListener("click", function (e) {
    var t = e && e.target;
    if (t && t.id === "axlx-list-more-btn") { e.preventDefault(); _loadMoreCustomers(); }
  });
} catch (_) {}
/**
 * ★ 2.8.349: 一覧取得の上限（無限待ち禁止＝読み込み中のまま固まるのを止める）。
 * ★ 2.8.350: 25秒／10秒は冷えた API・遅い回線で切れて取り直し失敗→客が見つからない等に波及するので余裕を持たせる。
 *   平常は数秒で届く。切れた時だけ手元の前回一覧を残す／出す。
 */
const LIST_FETCH_TIMEOUT_MS = 90000;
const LIST_HEAD_TIMEOUT_MS = 30000;
var _customerListPartial = false;
let _customerListSig = "";
var _loadCustomersGen = 0;
async function loadCustomers(forceRefresh = false) {
  const list = document.getElementById("customer-list");
  if (!list) return;
  const myGen = ++_loadCustomersGen;
  let shown = false;
  const hadCustomers = !!(allCustomers && allCustomers.length);

  // v2.5.87 前回の地名・駅の表を当ててから描く（札の覚えがどの表の物か決まる・待つのは手元の読み出しだけ・最大 0.3秒）
  try { await Promise.race([_learnedCachedReady, new Promise((r) => setTimeout(r, LIST_MAPS_WAIT_MS))]); } catch (_) {}
  if (myGen !== _loadCustomersGen) return;

  // 前回の一覧をすぐ出す（強制更新でない時）
  if (!forceRefresh) {
    const stored = await _readStoredCustomerList();
    if (myGen !== _loadCustomersGen) return;
    if (stored && Array.isArray(stored.data) && stored.data.length) {
      allCustomers = stored.data;
      if (stored.paging && typeof stored.paging === "object") _listPaging = Object.assign({}, _listPaging, stored.paging);
      _customerListSig = _listSig(stored.data);
      _renderCustomersKeepScroll();
      shown = true;
    }
  } else if (hadCustomers) {
    // ★ 2.8.349: ↻／focus の強制更新でも既存一覧を「読み込み中」で消さない（固まる型）
    shown = true;
  }
  // 手元に何も無い時だけ「読み込み中」（既存がある時・強制更新時は消さない）
  if (!shown && !(allCustomers && allCustomers.length)) {
    list.innerHTML = `<div class="state-msg">読み込み中...</div>`;
  }

  const headShown = false;
  if (forceRefresh) _listSearchPool = null;

  const refresh = (async () => {
    try {
      // ★ 2.8.378 ①: 最初の50人だけ読む。この画面で「さらに見る」で足した人・番号で取った人は残す（取り直しで50人へ戻さない）
      const page = await _fetchCustomerPage(0);
      if (myGen !== _loadCustomersGen) return;
      _customerListPartial = false;
      const _kept = (allCustomers || []).filter((x) => x && x.id != null && _listMoreIds.has(String(x.id)));
      const data = _mergeCustomerRows(page.rows, _kept);
      const _pgBefore = JSON.stringify(_listPaging);
      if (_kept.length) {
        _listPaging = { total: page.total != null ? page.total : _listPaging.total, nextOffset: Math.max(page.nextOffset, _listPaging.nextOffset || 0), hasMore: _listPaging.hasMore || page.hasMore, legacy: page.legacy };
      } else {
        _listPaging = { total: page.total, nextOffset: page.nextOffset, hasMore: page.hasMore, legacy: page.legacy };
      }
      const _pagingChanged = JSON.stringify(_listPaging) !== _pgBefore;
      // 開いているお客様が最初の50人に居なくても一覧から消さない
      if (selectedCustomer && selectedCustomer.id != null && !data.some((x) => String(x.id) === String(selectedCustomer.id))) {
        data.push(selectedCustomer);
        _listMoreIds.add(String(selectedCustomer.id));
      }
      const sig = _listSig(data);
      if (sig !== _customerListSig || _pagingChanged) _storeCustomerList(data);
      if (sig !== _customerListSig || forceRefresh || _pagingChanged) {
        _customerListSig = sig;
        // 開いているお客様は取り直した全部の値（fetchFreshCustomer）の物を残す（一覧の軽い形で上書きしない）
        if (selectedCustomer && selectedCustomer.id) {
          const i = data.findIndex((x) => String(x.id) === String(selectedCustomer.id));
          // v2.5.86「一番上へ」の印（search_focus）は、取り直した物と手元の物の新しい方（開いているお客様の古い印で消さない）
          const _sfNew = i >= 0 ? (data[i].search_focus || null) : null;
          if (i >= 0) data[i] = Object.assign({}, data[i], selectedCustomer);
          if (i >= 0) {
            const _sfOld = selectedCustomer.search_focus || null;
            data[i].search_focus = (_sfOld && (!_sfNew || Date.parse(_sfOld.at) > Date.parse(_sfNew.at))) ? _sfOld : _sfNew;
          }
        }
        allCustomers = data;
        _renderCustomersKeepScroll();
      }
    } catch (e) {
      if (myGen !== _loadCustomersGen) return;
      _customerListPartial = false;
      const msg = String((e && e.message) || e || "取得失敗");
      if (allCustomers && allCustomers.length) {
        console.warn("[popup] お客様の一覧の取り直しに失敗（前回の一覧のまま）:", msg);
        return;
      }
      // ★ 2.8.349: 取得失敗時は chrome.storage の前回一覧へ戻す（読み込み中のままにしない）
      try {
        const stored = await _readStoredCustomerList();
        if (stored && Array.isArray(stored.data) && stored.data.length) {
          allCustomers = stored.data;
          if (stored.paging && typeof stored.paging === "object") _listPaging = Object.assign({}, _listPaging, stored.paging);
          _customerListSig = _listSig(stored.data);
          _renderCustomersKeepScroll();
          console.warn("[popup] 一覧取得失敗→手元の前回一覧を表示:", msg);
          return;
        }
      } catch (_) {}
      if (!headShown) list.innerHTML = `<div class="state-msg">⚠️ データ取得失敗<br><small>${esc(msg)}</small></div>`;
      else console.warn("[popup] お客様の一覧の取り直しに失敗（仮一覧のまま）:", msg);
    }
  })();
  // 前回の一覧を出した時／強制更新でも手元がある時は待たない（裏で取り直す）＝画面が固まらない
  // 手元が空の時だけ取り直しを待つ（時間切れ付き）
  if (!(allCustomers && allCustomers.length)) await refresh;
}

// v2.5.87 折りたたみ（申込中・検討中）の中の行は開いた時に描く（閉じたままの 49人分を毎回描かない）
var _collapsedRows = {};
function renderCollapsibleSection(sectionId, title, customers) {
  _collapsedRows[sectionId] = customers;
  return `<div class="collapsible-section">
    <div class="collapsible-header" data-target="${sectionId}">
      <span class="collapsible-arrow">▶</span>${title}<span class="collapsible-count">${customers.length}人</span>
    </div>
    <div class="collapsible-body" id="${sectionId}" style="display:none" data-lazy="1"></div></div>`;
}

// 2026-10-07 v2.5.87 竹内「拡張ツールのお客さん一覧が表示されるときかなり重い　…うえから最新○件読むなど」:
//   一覧は全員（紐付け済み 235人・約50万字の HTML）を1回で描いていた＝描き終わるまで画面が固まる。
//   → 上から LIST_FIRST_ROWS 人（📌 会話から物件検索の人は数に入れず必ず全員）を先に描き、残りは LIST_CHUNK_ROWS 人ずつ間を空けて後ろに足す
//     （並び・区切り・人数の表示は今まで通り・止まらずに下まで全部出る）。見ていた場所を戻す描き直し（取り直し・印）は全部を1回で描く。
//   描き直しが始まったら前の続きは捨てる（_listRenderGen）
const LIST_FIRST_ROWS = 40;
const LIST_CHUNK_ROWS = 40;
const LIST_CHUNK_GAP_MS = 0;
var _listRenderGen = 0;
function _bindCustomerRows(root) {
  root.querySelectorAll(".collapsible-header").forEach((header) => {
    header.addEventListener("click", () => {
      const body = document.getElementById(header.dataset.target);
      if (!body) return;
      const open = body.style.display !== "none";
      if (!open && body.dataset.lazy === "1") {
        body.dataset.lazy = "";
        body.innerHTML = (_collapsedRows[header.dataset.target] || []).map((c) => renderCustomerRow(c, false)).join("");
        _bindCustomerRows(body);
      }
      body.style.display = open ? "none" : "block";
      header.classList.toggle("open", !open);
    });
  });

  root.querySelectorAll(".customer-item").forEach((el) => {
    el.addEventListener("click", () => {
      const c = _adoptCustomer(_findCustomer(el.dataset.id));
      if (c) openSiteView(c);
    });
  });

  // 一括検索チェックボックス — stopPropagation で行クリックと分離
  root.querySelectorAll(".bulk-check-wrap").forEach((wrap) => {
    wrap.addEventListener("click", (e) => e.stopPropagation());
  });
  root.querySelectorAll(".bulk-check").forEach((cb) => {
    const id = cb.dataset.id;
    if (selectedCustomerIds.has(id)) cb.checked = true; // フィルタ再描画後も選択状態を復元
    cb.addEventListener("change", () => {
      if (cb.checked) selectedCustomerIds.add(id);
      else selectedCustomerIds.delete(id);
      updateBulkToolbar();
    });
  });

  // 2026-10-01 一覧から案内を始める（▶案内＝次の検索を規則で選ぶ／P・広＝そのサイト・その検索）
  root.querySelectorAll(".guide-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const c = _adoptCustomer(_findCustomer(btn.dataset.id));
      if (!c) return;
      const g = decideGuideNext(c.search_history);
      startGuideFor(c, g.site, g.mode);
    });
  });
  root.querySelectorAll(".ssh-guide").forEach((sp) => {
    sp.style.cursor = "pointer";
    sp.addEventListener("click", (e) => {
      e.stopPropagation();
      const row = sp.closest(".customer-item");
      const c = row ? _adoptCustomer(_findCustomer(row.dataset.id)) : null;
      startGuideFor(c, sp.dataset.guideSite, sp.dataset.guideMode);
    });
  });

  root.querySelectorAll(".viewed-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      // ☑（今日もう確認済み）をもう一度押した時は、確認の記録は書き直さず、売上サポのまとめだけ行う
      //   （☑ の後に送った回もまとめられるように。ブレイン OFF なら何もしない・サーバーは冪等）
      if (btn.classList.contains("viewed-done")) { completePickupsForCustomer(btn.dataset.id, "viewed"); return; }
      await markPropertyViewed(btn.dataset.id);
    });
  });
}

/** 描く物の並び（区切り・行・折りたたみ）を、上から先に描く分と後ろに足す分に分ける（純・行の数だけで分ける） */
function _splitListParts(parts, firstRows) {
  let rows = 0, i = 0;
  for (; i < parts.length; i++) {
    if (parts[i].row && !parts[i].pin) { if (rows >= firstRows) break; rows++; }
  }
  return { head: parts.slice(0, i), tail: parts.slice(i) };
}

function _appendListTail(list, tail, gen) {
  const total = tail.filter((p) => p.row).length;
  if (!tail.length) return;
  const more = document.createElement("div");
  more.className = "state-msg axlx-list-more";
  more.style.cssText = "padding:8px;font-size:11px;color:#94a3b8";
  more.textContent = `残り ${total}人を表示中…`;
  list.appendChild(more);
  let pos = 0;
  const step = () => {
    if (gen !== _listRenderGen || !more.isConnected) return;
    const chunk = _splitListParts(tail.slice(pos), LIST_CHUNK_ROWS).head;
    // 区切りだけが残った時も進める
    const take = chunk.length || 1;
    const box = document.createElement("div");
    box.className = "axlx-rows-chunk";
    box.innerHTML = tail.slice(pos, pos + take).map(_listPartHtml).join("");
    pos += take;
    list.insertBefore(box, more);
    _bindCustomerRows(box);
    if (pos < tail.length) {
      more.textContent = `残り ${tail.slice(pos).filter((p) => p.row).length}人を表示中…`;
      setTimeout(step, LIST_CHUNK_GAP_MS);
    } else {
      more.remove();
      _saveAreaBadgeMemoSoon();
    }
  };
  setTimeout(step, LIST_CHUNK_GAP_MS);
}

function renderList(customers) {
  const list = document.getElementById("customer-list");
  const gen = ++_listRenderGen;
  // 見ていた場所を戻す描き直し（スクロールしている時）は全部を1回で描く（途中までしか無いと場所が戻らない）
  const renderAll = !!(list && list.scrollTop > 0);

  // v2.5.86 会話画面の「🔍 物件検索」で押されたお客様（search-focus.js・サーバーの印）は、絞り込み（紐付け・アカウント・今日対応・駅/地域）に
  //   関係なく一番上に出す（新しく押された順）。名前で探している時（検索欄に文字）は普通の結果だけ。下の一覧には重ねて出さない
  const _SF = (typeof self !== "undefined" ? self : window).AxlxSearchFocus;
  const _q = (document.getElementById("search-input")?.value || "").trim();
  const pinned = (_SF && !_q) ? _SF.pinnedCustomers(allCustomers) : [];
  if (pinned.length) {
    const _pinIds = new Set(pinned.map((c) => String(c.id)));
    customers = customers.filter((c) => !_pinIds.has(String(c.id)));
    // v2.5.88 決め手の条件を先に読んでおく（▶案内 で開いた瞬間に欄へ入れられるように・_applyFocusClosing）
    try { _prefetchFocusClosing(pinned); } catch (_) {}
  }

  if (!customers.length && !pinned.length) {
    // ★ 2.8.378 ①: 表示中の50人に居なくても、続きを読めるようにボタンは出す
    const _moreEmpty = (!_q && !todayOnly && currentAccount !== "__needs_action__") ? _listMoreButtonHtml() : "";
    list.innerHTML = `<div class="state-msg">${linkedOnly ? "🔗 紐付け済みのお客さんがいません" : "お客さんがいません"}</div>` + _moreEmpty;
    return;
  }

  // 申込中・検討中は折りたたみセクションに分離（検索不要のため）
  const _FOLD = new Set(["applying", "pending"]);
  const mainList    = customers.filter((c) => !_FOLD.has(c.status));
  const applyingList = customers.filter((c) => c.status === "applying");
  const pendingList  = customers.filter((c) => c.status === "pending");

  // 紐付け済み・条件あり・条件なし の3グループに分類（メイン顧客のみ）
  const linked   = mainList.filter((c) => c.is_linked);
  const unlinked = mainList.filter((c) => !c.is_linked);
  const withCond = unlinked.filter(hasConditions);
  const noCond   = unlinked.filter((c) => !hasConditions(c));
  const showSections = linked.length > 0 && (withCond.length > 0 || noCond.length > 0);

  // 描く物の並び（row=お客様の行・pin=📌 の行＝先に描く数に入れない）。行の HTML は描く時に作る（後ろの分の札の計算を先にしない）
  const parts = [];
  const D = (html) => parts.push({ html });
  const R = (c, dimmed, pin) => parts.push({ row: true, pin: !!pin, c, dimmed: !!dimmed });

  if (pinned.length) {
    D(`<div class="section-divider" style="background:#fff7ed;color:#c2410c;font-weight:700">📌 会話から物件検索 (${pinned.length}人)</div>`);
    pinned.forEach((c) => {
      D(`<div style="padding:2px 12px 0;font-size:10px;color:#c2410c">${esc(_SF.label(c.search_focus))} に押されました</div>`);
      R(c, false, true);
    });
  }

  if (linked.length) {
    D(`<div class="section-divider linked-divider">🔗 紐付け済み (${linked.length}人)</div>`);
    linked.forEach((c) => R(c, false));
  }

  if (withCond.length) {
    if (showSections || noCond.length) {
      D(`<div class="section-divider">条件登録済み (${withCond.length}人)</div>`);
    }
    withCond.forEach((c) => R(c, false));
  }

  if (noCond.length) {
    D(`<div class="section-divider">条件未登録 (${noCond.length}人)</div>`);
    noCond.forEach((c) => R(c, true));
  }

  // 折りたたみセクション（申込中・検討中）— 中の行は開いた時に描く
  _collapsedRows = {};
  if (applyingList.length) D(renderCollapsibleSection("coll-applying", "申込中", applyingList));
  if (pendingList.length)  D(renderCollapsibleSection("coll-pending",  "検討中", pendingList));
  // ★ 2.8.378 ①: 名前で探していない時だけ「さらに見る（＋50人）」（検索の結果は全員から出している）
  if (!_q && !todayOnly && currentAccount !== "__needs_action__") {
    const _moreHtml = _listMoreButtonHtml();
    if (_moreHtml) D(_moreHtml);
  }

  const split = renderAll ? { head: parts, tail: [] } : _splitListParts(parts, LIST_FIRST_ROWS);
  list.innerHTML = split.head.map(_listPartHtml).join("");
  _bindCustomerRows(list);
  if (split.tail.length) _appendListTail(list, split.tail, gen);
  else _saveAreaBadgeMemoSoon();
}
function _listPartHtml(p) { return p.row ? renderCustomerRow(p.c, p.dimmed) : p.html; }

/** 2026-10-06 v2.5.76: 希望エリアの語を駅として扱ってよいか（area-token.js・市・区で終わる語は地域） */
function _axStationOk(t, rawText) {
  const A = (typeof self !== "undefined" ? self : window).AxlxAreaToken;
  if (!A) return true;
  return A.stationEligible(t, rawText, typeof LEARNED_OVERRIDE_MAP !== "undefined" ? LEARNED_OVERRIDE_MAP : null);
}

// 2026-10-07 v2.5.87 竹内「拡張ツールのお客さん一覧が表示されるときかなり重い」: 一覧の1行ごとの「駅／地域」の札が
//   parseAreaTokens（地名・駅の表を何度も並べ直す）を毎回回していた＝326人で 約0.8〜0.9秒（一覧を描くたび・検索欄の1文字ごと・取り直しのたび）。
//   同じ希望エリアの文字なら答えは同じ → 文字ごとに覚える（地名・駅の学習済みの表が変わった時＝_applyLearnedMaps で捨てる）
var _areaBadgeMemo = new Map();
function computeAreaModeBadgeHtml(areaText) {
  if (!areaText) return '';
  const hit = _areaBadgeMemo.get(areaText);
  if (hit !== undefined) return hit;
  const html = _computeAreaModeBadgeHtmlRaw(areaText);
  if (_areaBadgeMemo.size > 3000) _areaBadgeMemo.clear();
  _areaBadgeMemo.set(areaText, html);
  return html;
}
// 覚えは開き直しても使う（chrome.storage.local）。拡張の版と学習済みの表の取った時刻が同じ時だけ読む（どちらかが変われば捨てる）
const AREA_BADGE_MEMO_KEY = "axlx_area_badge_memo_v1";
var _areaBadgeMemoSavedSize = -1;
function _areaBadgeMemoSig() {
  let ver = "";
  try { ver = chrome.runtime.getManifest().version; } catch (_) {}
  return ver + "|" + (typeof _learnedMapsTs !== "undefined" ? _learnedMapsTs : 0);
}
function _restoreAreaBadgeMemo(stored) {
  try {
    if (!stored || stored.sig !== _areaBadgeMemoSig() || !Array.isArray(stored.entries)) return 0;
    for (const e of stored.entries) if (Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string" && !_areaBadgeMemo.has(e[0])) _areaBadgeMemo.set(e[0], e[1]);
    _areaBadgeMemoSavedSize = _areaBadgeMemo.size;
    return stored.entries.length;
  } catch (_) { return 0; }
}
function _saveAreaBadgeMemoSoon() {
  if (_areaBadgeMemo.size === _areaBadgeMemoSavedSize || !_areaBadgeMemo.size) return;
  _areaBadgeMemoSavedSize = _areaBadgeMemo.size;
  try { const o = {}; o[AREA_BADGE_MEMO_KEY] = { sig: _areaBadgeMemoSig(), entries: Array.from(_areaBadgeMemo.entries()) }; chrome.storage.local.set(o); } catch (_) {}
}
function _computeAreaModeBadgeHtmlRaw(areaText) {
  const toks = parseAreaTokens(areaText);
  // 駅判定: setupAreaModeSelector の hasStationToken と同一基準
  // ・WARD_CODE_MAP収録トークン（守口市・摂津市など市名と衝突する駅名）は駅扱いしない
  // ・LEARNED_STATION_MAP は realpro_lines 必須（路線名誤学習レコードの混入防止・2026-06-24事故対策）
  const _cpRe = /^(?:阪急|阪神|南海|近鉄|JR|京阪|大阪メトロ|地下鉄)/;
  const isStationToken = (t) => {
    if (WARD_CODE_MAP[t]) return false;
    const vs = [t, t.replace(/[町村]$/, ""), t.replace(_cpRe, ""), t.replace(_cpRe, "").replace(/[町村]$/, "")];
    return vs.some(v => STATION_LINE_MAP[v] || (LEARNED_STATION_MAP[v]?.realpro_lines?.length > 0)) ||
      Object.values(REINS_LINE_MAP).some(v => v === t || v.endsWith(t));
  };
  const hasStation = /駅|線/.test(areaText) || toks.some(isStationToken);
  // 地域判定: 市区郡府県サフィックス or WARD_CODE_MAP or resolveWardLoose
  // ・resolveWardLoose = NEIGHBORHOOD_WARD_MAP → LEARNED_WARD_MAP → 市サフィックス補完 → 区+地名複合分解
  // ・NEIGHBORHOOD_WARD_MAP 等には駅名（天神橋筋六丁目・天王寺等）も収録されているため駅トークンは除外
  // ・「堺市」のように駅名と市名が同一のトークンはサフィックス判定で両バッジ表示
  const hasWard = toks.some(t =>
    !t.endsWith("線") && (
      WARD_CODE_MAP[t] ||
      /[市区郡府県]$|(?:市|府|県|都)内$/.test(t) ||
      (!isStationToken(t) && !!resolveWardLoose(t))
    )
  );

  let html = '';
  if (hasStation) html += '<span class="area-mode-badge badge-area-station">駅</span>';
  if (hasWard)    html += '<span class="area-mode-badge badge-area-ward">地域</span>';
  return html;
}

async function markPropertyViewed(id) {
  try {
    const now = new Date().toISOString();
    const res = await fetch(`${API_BASE}/api/property-customers`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, property_viewed_at: now, property_send_count: 0 }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const idx = allCustomers.findIndex((c) => String(c.id) === String(id));
    if (idx >= 0) {
      allCustomers[idx] = { ...allCustomers[idx], property_viewed_at: now, property_send_count: 0 };
      setCachedCustomers(allCustomers); _storeCustomerList(allCustomers); // v2.5.80 次に開いた時の一覧にも
      filterCustomers(document.getElementById("search-input")?.value || "");
    }
    // このお客様の作業を終えた＝売上サポの回（リアプロ・itandi…）を1つにまとめる（ブレイン ON の時だけ・待たない）
    completePickupsForCustomer(id, "viewed");
  } catch (e) {
    console.error("[AX] markPropertyViewed failed:", e);
  }
}

// ── 売上サポ: お客様の作業を終えた時に回をまとめる（2026-09-25・v2.5.22）──────────────
// 竹内「スタッフモードで送った時は、拡張ツールはお客さんのところ完了ボタン押したら、リアプロと itandi の全部分析されるようにする」
// 呼ぶ所: お客様一覧の「確認」（☑）／リアプロの「✅ 送った」。background（axlx-pickups-complete）→ /api/property-pickups/complete。
// 呼ぶかどうかは background が AxlxModeCore.behavior の completeGroup（＝ブレイン ON・スタッフ／通常／AIX のどれでも）で決める。
// 二重押し: 同じお客様は結果が返るまで・返ってから10秒は呼ばない（サーバーも冪等＝同じまとめ ID・後の呼び出しは0件）。
// ⚠ 失敗しても「確認」「送った」の記録は変えない（まとめは後からもう一度押せばよい）。
var _pickupCompleteBusy = {}; // お客様 id → 押した時刻（ms）
function completePickupsForCustomer(customerId, trigger) {
  try {
    var key = String(customerId || "");
    if (!key) return;
    var last = _pickupCompleteBusy[key] || 0;
    if (Date.now() - last < 10000) return;
    _pickupCompleteBusy[key] = Date.now();
    chrome.runtime.sendMessage({ type: "axlx-pickups-complete", property_customer_id: key, trigger: trigger || "manual" }, function (res) {
      var err = chrome.runtime.lastError; // 受け取り側が無い時の警告を消す
      // 2026-09-25 竹内「売上サポの名前は AIXツールに変更」
      if (err || !res) { _pickupCompleteToast("AIXツールのまとめに失敗しました（もう一度「確認」を押し直せます）", "error"); delete _pickupCompleteBusy[key]; return; }
      if (!res.ok) { console.warn("[AX] AIXツールのまとめ失敗:", res.error); _pickupCompleteToast("AIXツールのまとめに失敗しました: " + String(res.error || "").slice(0, 60), "error"); delete _pickupCompleteBusy[key]; return; }
      var d = res.data || {};
      if (d.skipped === "brain_off") return; // ブレイン OFF: 売上サポに届いていないので何もしない（トーストも出さない）
      if (d.toast) _pickupCompleteToast(d.toast, d.claimed > 0 ? "ok" : "info");
      _pickupCompleteBusy[key] = Date.now();
    });
  } catch (e) {
    console.warn("[AX] completePickupsForCustomer:", e);
  }
}

function _pickupCompleteToast(text, kind) {
  try {
    var old = document.getElementById("pickup-complete-toast");
    if (old) old.remove();
    var el = document.createElement("div");
    el.id = "pickup-complete-toast";
    el.setAttribute("role", "status");
    el.textContent = text;
    var bg = kind === "error" ? "#c62828" : kind === "ok" ? "#00796B" : "#455a64";
    el.style.cssText = "position:fixed;left:8px;right:8px;bottom:10px;z-index:2147483000;padding:9px 12px;border-radius:10px;" +
      "background:" + bg + ";color:#fff;font-size:12px;line-height:1.5;box-shadow:0 4px 14px rgba(0,0,0,.25);pointer-events:none;";
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, kind === "error" ? 7000 : 5000);
  } catch (_) { /* ignore */ }
}

function buildSshGrid(sh) {
  var d = sh || {};
  var sites = [
    { key: "realpro", label: "RP", cls: "ssh-rp", tip: "リアプロ" },
    { key: "itandi",  label: "IT", cls: "ssh-it", tip: "itandi" },
    { key: "reins",   label: "RE", cls: "ssh-re", tip: "レインズ" },
  ];
  return '<div class="ssh-grid">' + sites.map(function(s) {
    var p = d[s.key + "_p"], w = d[s.key + "_w"];
    var pTip = p ? (s.tip + " ピンポイント: " + daysAgoText(p)) : (s.tip + " ピンポイント: 未検索");
    var wTip = w ? (s.tip + " 広げて: " + daysAgoText(w)) : (s.tip + " 広げて: 未検索");
    return '<div class="ssh-col">' +
      '<span class="ssh-site-label ' + s.cls + '">' + s.label + '</span>' +
      // 2026-10-01 竹内「ここの一覧にリアプロ・ITANDI のボタン作って押したら反映されるように」: P／広 を押すとその検索の案内を始める（リアプロ・ITANDI）
      '<span class="ssh-m ' + (p ? "ssh-hit" : "ssh-miss") + (s.key !== "reins" ? " ssh-guide" : "") + '"' + (s.key !== "reins" ? ' data-guide-site="' + s.key + '" data-guide-mode="pinpoint"' : "") + ' title="' + pTip + (s.key !== "reins" ? "（押すと案内を始める）" : "") + '">' + (p ? "✓" : "P") + '</span>' +
      '<span class="ssh-m ' + (w ? "ssh-hit" : "ssh-miss") + (s.key !== "reins" ? " ssh-guide" : "") + '"' + (s.key !== "reins" ? ' data-guide-site="' + s.key + '" data-guide-mode="wide"' : "") + ' title="' + wTip + (s.key !== "reins" ? "（押すと案内を始める）" : "") + '">' + (w ? "✓" : "広") + '</span>' +
      '</div>';
  }).join('') + '</div>';
}

/**
 * 2026-10-01 竹内「ボタン押したら、監視画面がリアプロって判断出来たらそのままリアプロ、ITANDI と判断したら ITANDI で」:
 *   次にする検索（サイト×ピンポイント／広げて）を決まった規則で1つ選ぶ（今日の検索の記録 search_history から）。
 *   順: リアプロのピンポイント → ITANDI のピンポイント → リアプロの広げて → ITANDI の広げて（memory feedback_search_per_customer_both_sites）。
 *   ⚠ 広げては「通すが目安に足りない時」に要る。今はトークの物件カード・見張りの「あと N件」を見て押す（件数はここでは見ていない）
 */
function decideGuideNext(sh) {
  var d = sh || {};
  var today = function (iso) { return daysAgoText(iso) === "今日"; };
  var order = [["realpro", "pinpoint", "リアプロのピンポイント"], ["itandi", "pinpoint", "ITANDI のピンポイント"], ["realpro", "wide", "リアプロの広げて"], ["itandi", "wide", "ITANDI の広げて"]];
  for (var i = 0; i < order.length; i++) {
    var key = order[i][0] + (order[i][1] === "pinpoint" ? "_p" : "_w");
    if (!today(d[key])) return { site: order[i][0], mode: order[i][1], why: order[i][2] + "がまだ（今日）" };
  }
  return { site: null, mode: null, why: "今日は両サイトともピンポイント・広げて済み" };
}

/** そのお客様の案内を始める（拡張の画面のボタンを押すだけ・サイトは触らない＝その先は page-script の案内モード） */
function startGuideFor(c, site, mode) {
  if (!c) return;
  // 2026-10-01 竹内「ITANDIも画面表示光らせるようにする」: ITANDI もリアプロと同じく、その検索の条件で案内を始める
  //   （ITANDI のタブで押す。条件は「🔍 itandiで自動検索」と同じ組み立て → itandi-page-script.js が案内モードなら入力せずに itandi-guide.js へ）
  if (site !== "realpro" && site !== "itandi") { _pickupCompleteToast("今日は両サイトとも検索済みです", "info"); return; }
  /**
   * 2026-11-11 竹内さん「普通モードにしているとき自動検索されないようにする。今勝手に自動検索が普通モードでもおきてしまったり」:
   *   自動の道を開いているモード（自動・AIX）の時だけ押す。通常・スタッフは押さない（何もしない）。
   */
  if (!_isAutoModeAllowed()) {
    console.warn("[popup] 通常／スタッフモードのため自動の検索をしません（startGuideFor・自動モードかAIXを選ぶと動きます）");
    _pickupCompleteToast("通常モードのため自動検索しません（モードを「自動」か「AIX」にすると動きます）", "info");
    return;
  }
  openSiteView(c);
  searchMode = mode === "wide" ? "wide" : "pinpoint";
  syncModeButtons();
  openInstructions(site);
  var b = document.getElementById("autofill-btn");
  if (b) b.click();
}

function daysAgoText(isoStr) {
  if (!isoStr) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(isoStr); d.setHours(0, 0, 0, 0);
  const diff = Math.round((today - d) / 86400000);
  if (diff <= 0) return "今日";
  if (diff === 1) return "昨日";
  return diff + "日前";
}

// v2.5.89 2026-10-20 竹内さんの決定 B（設計知見 209b9a92）: 同じ名前のお客様カードが2枚ある時、選ぶ所にアカウント（スモラ・イエヤス・ギガ賃貸）を出して
//   選び間違いに気づけるようにする。アカウントはカードの account 列ではなく結んだ会話のアカウント（サーバーの linked_accounts・
//   カードの列は空や会話と違う物が多い）。同じ名前のカードがある時は札を橙にする（カードを1枚にまとめるのは後で）
var ACCT_LABELS = { sumora: "スモラ", ieyasu: "イエヤス", giga: "ギガ賃貸", hasu: "蓮産業" };
var _dupNameMemo = { src: null, names: null };
function _dupCustomerNames() {
  if (_dupNameMemo.src === allCustomers && _dupNameMemo.names) return _dupNameMemo.names;
  const cnt = new Map();
  for (const x of allCustomers || []) {
    const n = String((x && x.customer_name) || "").trim();
    if (n) cnt.set(n, (cnt.get(n) || 0) + 1);
  }
  const names = new Set();
  cnt.forEach((v, k) => { if (v >= 2) names.add(k); });
  _dupNameMemo = { src: allCustomers, names };
  return names;
}
function customerAccountChipHtml(c) {
  const accts = Array.isArray(c.linked_accounts) && c.linked_accounts.length
    ? c.linked_accounts
    : (c.linked_conversation && c.linked_conversation.account ? [c.linked_conversation.account] : []);
  if (!accts.length) return "";
  const dup = _dupCustomerNames().has(String(c.customer_name || "").trim());
  const label = accts.map((a) => ACCT_LABELS[a] || a).join("・");
  return '<span class="acct-chip' + (dup ? " acct-dup" : "") + '" title="' + esc(dup ? "同じ名前のお客様カードがあります（会話のアカウント: " + label + "）" : "会話のアカウント: " + label) + '">' + esc(label) + "</span>";
}

function renderCustomerRow(c, dimmed) {
  const d = buildCondData(c);
  const metaParts = [];
  if (d.area)        metaParts.push("📍" + d.area);
  if (d.rentRange)   metaParts.push(d.rentRange);
  if (d.floorPlan)   metaParts.push(d.floorPlan);
  if (d.walkMin)     metaParts.push("徒歩" + d.walkMin);

  const meta = metaParts.join("  ");
  const label = STATUS_LABELS[c.status] || c.status;

  const doneClass = isCompletedToday(c) ? " done-today" : "";
  /**
   * ★ 2026-11-15 依頼2-4: **重複してできた行（`_axIsAutoDuplicate`）は一括検索の対象から外す**。
   *   ⚠ 行は一覧に出す（人が見て気づける）が、**チェックボックスを出さない**＝自動検索に選べない。
   *     選べると同じお客様を2回検索して同じ物件を2回送る。
   *   ⚠ 代わりに「重複」の印を出す（人が「これは重複」と分かる・手で消せる）。
   */
  const dup = !!c._axIsAutoDuplicate;
  /**
   * ★ 2026-12-28 申し送り■6: 第二・第三希望の行は重複にしない（チェックを出す）。
   *   ⚠ second_pref_hold がある行・実効の status が止まっている行（new_inquiry/hot/property_search 以外）は選べない。
   */
  const prefLabel = _prefChildLabel(c);
  const checkHtml = (function () {
    if (dup) return '<label class="bulk-check-wrap" title="重複してできた行のため自動検索の対象外です"><span style="font-size:11px;opacity:.55;">重複</span></label>';
    if (prefLabel && c.second_pref_hold) return '<label class="bulk-check-wrap pref-hold" title="' + esc(String(c.second_pref_hold || "")) + '"><span style="font-size:11px;opacity:.55;color:#c2410c;">' + esc(prefLabel) + ' 要確認</span></label>';
    if (prefLabel && !_ACTIVE_SEARCH_STATUSES.has(c.status)) { const st = STATUS_LABELS[c.status] || c.status; return '<label class="bulk-check-wrap pref-hold" title="' + esc(prefLabel + "（" + st + "）のため選べません") + '"><span style="font-size:11px;opacity:.55;">' + esc(st) + '</span></label>'; }
    return '<label class="bulk-check-wrap"><input type="checkbox" class="bulk-check" data-id="' + esc(String(c.id)) + '"></label>';
  })();
  const holdNote = (prefLabel && c.second_pref_hold) ? '<div class="c-meta" style="color:#c2410c;">' + esc(String(c.second_pref_hold)) + '</div>' : "";
  return `
    <div class="customer-item${dimmed ? " dimmed" : ""}${doneClass}" data-id="${esc(String(c.id))}">
      ${checkHtml}
      <div class="c-dot dot-${esc(c.status)}"></div>
      <div class="c-body">
        <div class="c-name">${c.is_linked ? '<span class="link-chip">🔗</span>' : ""}${esc(c.display_name || c.customer_name)}${customerAccountChipHtml(c)}${computeAreaModeBadgeHtml(d.area)}</div>
        ${holdNote}
        ${meta ? `<div class="c-meta">${esc(meta)}</div>` : ""}
        ${(function() {
          const chips = [];
          const sent = daysAgoText(c.last_property_sent_at);
          const viewed = daysAgoText(c.property_viewed_at);
          if (sent)   chips.push('<span class="date-chip dc-sent">送:' + sent + '</span>');
          if (viewed) chips.push('<span class="date-chip dc-viewed">確:' + viewed + '</span>');
          return chips.length ? '<div class="c-dates">' + chips.join('') + '</div>' : '';
        })()}
      </div>
      <span class="s-badge badge-${esc(c.status)}">${esc(label)}</span>
      ${buildSshGrid(c.search_history)}
      ${(function () { const g = decideGuideNext(c.search_history); return '<button class="guide-btn" data-id="' + esc(String(c.id)) + '" title="' + esc(g.why) + '" style="font-size:10px;padding:2px 6px;border-radius:8px;border:1px solid #ff8f00;background:#fff3e0;color:#e65100;cursor:pointer;white-space:nowrap">▶案内' + (g.site === "realpro" ? "RP" : g.site === "itandi" ? "IT" : "") + (g.mode === "wide" ? "広" : "") + '</button>'; })()}
      <button class="viewed-btn${isViewedToday(c) ? " viewed-done" : ""}" data-id="${esc(String(c.id))}">${isViewedToday(c) ? "☑" : "確認"}</button>
      <svg class="c-arrow" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
    </div>`;
}

// ── AIランキング用：顧客の希望条件を1行文字列に変換 ─────────────────────
// LINE送信時の「🌟 一番オススメ」判定（/api/merge-pdfs の rankAndAnnotateSummaries）に渡す。
// 単発検索（popup応答）と一括検索（storageフォールバック）の両方で同じ文字列を使う。
function buildCustomerConditionsString(c) {
  if (!c) return null;
  var parts = [];
  var rentMax = c.rent_max || c.max_rent;
  if (rentMax) {
    var rentDisplay = rentMax >= 10000 ? (Math.round(rentMax / 10000)) + "万円" : rentMax + "円";
    parts.push("予算" + rentDisplay + "以内");
  }
  var layout = c.floor_plan || c.layout;
  if (layout) parts.push(layout + "希望");
  if (c.walk_minutes) parts.push("徒歩" + c.walk_minutes + "分以内");
  if (c.building_age) parts.push("築" + c.building_age + "年以内");
  var areaMin = c.floor_area_min || c.area_min || c.min_area;
  if (areaMin) parts.push(areaMin + "㎡以上");
  if (c.pet === true) parts.push("ペット可");
  else if (c.pet === false) parts.push("ペット不可");
  var area = c.desired_area || c.area;
  if (area) parts.push("エリア:" + area);
  return parts.length > 0 ? parts.join("・") : null;
}

// ── View 2: Site selection ─────────────────────────────────────────
/** 一連ロック中に選んだ次客（解除後に送る相手＝storage へ反映する） */
var _pendingShareCustomer = null;
function _writeCurrentCustomerStorage(customer, why) {
  if (!customer || !customer.customer_name) return;
  try {
    chrome.storage.local.set({
      current_customer_name: customer.customer_name,
      current_customer_id: customer.id || null,
      // 2026-10-06 v2.5.78（⑯）2つ目の探し物（子の行: parent_customer_id あり）は自分の会話を持たない → 送る時は親の会話（linked_conversation）に結ぶ。
      //   current_customer_id は子のまま（売上サポ・送付の記録・送付済みの見分けは子の id・サーバーが親の分も合わせて見る）
      current_conversation_id: (customer.parent_customer_id && customer.linked_conversation && customer.linked_conversation.id) ? String(customer.linked_conversation.id) : null,
      current_customer_conditions: buildCustomerConditionsString(customer)
    });
    console.log("[AX] 送る相手を storage に反映: " + (customer.customer_name || customer.id) + (why ? "（" + why + "）" : ""));
  } catch (_) {}
}
/**
 * ★ 2026-11-17: 一連解除後、UI で選んでいる新客を送る相手として共有する。
 *   ロック中は storage を前客のまま残す（owner_mismatch 防止）。
 *   解除後に反映しないと、物件保存・送付が前客のままになる抜けがあった。
 */
function _flushPendingShareCustomer(why) {
  var c = _pendingShareCustomer || selectedCustomer;
  _pendingShareCustomer = null;
  if (!c || !c.id) return;
  if (_axPipelineBlocks(c.id)) return;
  _writeCurrentCustomerStorage(c, why || "pipeline-clear");
  try {
    var _uw3 = document.getElementById("unknown-warn");
    if (_uw3 && /送る相手は切り替えません/.test(String(_uw3.textContent || ""))) {
      _uw3.style.display = "block";
      _uw3.textContent = "✅ 送る相手を「" + (c.customer_name || "") + "」に切り替えました（新しいお客さんとして共有）";
    }
  } catch (_) {}
}
function openSiteView(customer) {
  /**
   * ★ 2026-11-16 勇気さん実測（owner_mismatch）:
   *   り さんの検索〜送付中に UI で勇気を選ぶと `current_customer_id` が上書きされ、
   *   送る相手が勇気・検索の回はり → owner_mismatch で止まり「前客から切替できない」に見える。
   *   → 一連ロック中は **別客の storage 上書きをしない**（画面は開ける・送る相手は進行中の客のまま）。
   * ★ 2026-11-17: ロック中に選んだ客は `_pendingShareCustomer` に残し、解除後に新客として共有する。
   */
  var _pipeBusy = null;
  try { _pipeBusy = (customer && customer.id && _axPipelineBlocks(customer.id)) ? _axPipelineActive() : null; } catch (_) { _pipeBusy = null; }
  if (_pipeBusy) {
    _pendingShareCustomer = customer;
    console.warn("[AX] 一連ロック中のため送る相手の切替を保留: 進行中=" + (_pipeBusy.name || _pipeBusy.customerId) + " / 選んだ=" + (customer.customer_name || customer.id));
    try {
      var _uw2 = document.getElementById("unknown-warn");
      if (_uw2) {
        _uw2.style.display = "block";
        _uw2.textContent = "⏳ " + ((_pipeBusy.name) || "前のお客さん") + " の検索〜送付が終わるまで、送る相手は切り替えません（選んだ: " + (customer.customer_name || "") + "）";
      }
    } catch (_) {}
  } else {
    _pendingShareCustomer = null;
  }
  selectedCustomer = customer;
  // ★ 顧客選択時に名前・ID・条件文字列をstorageに保存
  //   （全ページ送る時のLINEヘッダー名 ＋ 一番オススメAIランキングのフォールバック用。
  //    リアプロは検索実行でページがリロードされ popup iframe ごと消えるため、
  //    一括検索の Case C 起動時は必ずこの storage フォールバックが使われる）
  if (customer.customer_name && !_pipeBusy) {
    _writeCurrentCustomerStorage(customer, "openSiteView");
  }
  document.getElementById("site-customer-name").textContent = customer.customer_name;

  // スコアオーバーレイ用にお客さん条件をセッションに保存
  try {
    chrome.storage.session.set({ axlx_score_data: {
      rent_max:             customer.rent_max || customer.max_rent || null,
      walk_minutes:         customer.walk_minutes || null,
      floor_plan:           customer.floor_plan || customer.layout || null,
      building_age:         customer.building_age || null,
      area_min:             customer.floor_area_min || customer.area_min || customer.min_area || parseAreaMin(customer.preferences) || parseAreaMin(customer.other_requests) || null,
      customer_name:        customer.customer_name,
      property_customer_id: customer.id || null,
      initial_cost_limit:   customer.initial_cost_limit || null,
      prefer_no_shikirei:   detectShikireiFlag(customer),
      ng_points:            customer.ng_points || null,
      pet_ok:               customer.pet === true || customer.pet === 'true' || /ペット|pet|犬|猫|ねこ|豆柴|マメ柴|柴犬|小型犬|中型犬|大型犬|動物飼育|動物可/i.test([customer.preferences, customer.notes, customer.other_requests, customer.additional_conditions].filter(Boolean).join(" ")),
      admin_fee_max:        customer.admin_fee_max || null,
      rp_update_days:       customer.rp_update_days || (Number(calcUpdateDays(lastPropertyTouchDateJst(customer), customer.status)) || null),
      last_touch_date:      lastPropertyTouchDateJst(customer) || null,
    }});
  } catch (_) { /* ignore（非extension環境での実行対策）*/ }

  const d = buildCondData(customer);

  // 面積・構造
  const _areaMinStr = d.areaMin ? d.areaMin + "㎡以上" : null;
  const _areaMaxStr = d.areaMax ? d.areaMax + "㎡以下" : null;
  const _areaSizeStr = [_areaMinStr, _areaMaxStr].filter(Boolean).join("〜") || null;
  const _structure = customer.structure_types || null;
  // エリアラベル（DB area_mode 優先 → computeAreaModeBadgeHtml と同一ロジック）
  const _areaLabel = (() => {
    const _dbMode = customer.area_mode;
    if (_dbMode === "station") return "駅";
    if (_dbMode === "ward")    return "地域";
    if (!d.area) return "エリア";
    const _badge = computeAreaModeBadgeHtml(d.area);
    if (_badge.includes("badge-area-station")) return "駅";
    if (_badge.includes("badge-area-ward"))   return "地域";
    return "エリア";
  })();

  // 条件グリッド（拡張ツールステップと同じ全項目）
  // full:true → 横幅100%  / 省略 → 2カラム
  const _condRows = [
    d.area           && { label: _areaLabel,   value: d.area,          full: true },
    d.commuteByTrain && { label: "電車通勤",   value: d.commuteByTrain.station + "まで電車" + d.commuteByTrain.minutes + "分以内", full: true },
    d.transferCount  && { label: "乗り換え",   value: d.transferCount.text },
    d.rentRange      && { label: "家賃",        value: d.rentRange },
    d.floorPlan      && { label: "間取り",      value: d.floorPlan },
    d.walkMin        && { label: "駅徒歩",      value: d.walkMin },
    d.buildingAge    && { label: "築年数",      value: d.buildingAge },
    d.moveInTime     && { label: "入居",        value: d.moveInTime },
    _areaSizeStr     && { label: "面積",        value: _areaSizeStr },
    d.initialCost    && { label: "初期費用",    value: d.initialCost },
    _structure       && { label: "構造",        value: _structure },
    d.petOk          && { label: "ペット",      value: "相談可" },
    d.preferences    && { label: "希望",        value: d.preferences.length > 80 ? d.preferences.slice(0, 80) + "…" : d.preferences, full: true },
    d.ngPoints       && { label: "NG",          value: d.ngPoints.length > 60 ? d.ngPoints.slice(0, 60) + "…" : d.ngPoints, full: true },
    d.otherReqs      && { label: "その他",      value: d.otherReqs.length > 60 ? d.otherReqs.slice(0, 60) + "…" : d.otherReqs, full: true },
  ].filter(Boolean);

  const summaryEl = document.getElementById("conditions-summary");
  const _modeBadge = d.area ? computeAreaModeBadgeHtml(d.area) : "";
  summaryEl.innerHTML = _condRows.length
    ? `${_modeBadge ? `<div class="cond-mode-bar">${_modeBadge}</div>` : ""}<div class="cond-grid">${_condRows.map(r =>
        `<div class="cond-row${r.full ? " full" : ""}"><span class="cond-label">${esc(r.label)}</span><span class="cond-val">${esc(r.value)}</span></div>`
      ).join("")}</div>${_wantChipsHtml(d.wantItems)}`
    : `<div class="cond-empty">物件条件が未登録です。先に物件条件ページで登録してください。</div>`;

  // 追加条件の表示・最新条件ボタン
  const addWrap = document.getElementById("additional-cond-wrap");
  const addText = document.getElementById("additional-cond-text");
  const mergeBtn = document.getElementById("merge-cond-btn");
  if (customer.additional_conditions) {
    addText.textContent = "追加条件: " + customer.additional_conditions.slice(0, 100) + (customer.additional_conditions.length > 100 ? "…" : "");
    addWrap.style.display = "block";
    mergeBtn.onclick = async () => {
      mergeBtn.textContent = "AIが統合中...";
      mergeBtn.disabled = true;
      try {
        const res = await fetch(API_BASE + "/api/merge-conditions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customer }),
        });
        if (res.ok) {
          const data = await res.json();
          const merged = data.merged;
          // selectedCustomer を merged の値で上書き
          selectedCustomer = { ...customer, ...merged };
          // adj フォームも更新
          if (document.getElementById("adj-area")) {
            preloadAdjForm(selectedCustomer);
            wireAdjSaveBtn(selectedCustomer); // merged後の新オブジェクトに配線し直す
          }
        }
      } catch (e) {
        console.error("[AX] merge-conditions error:", e);
      }
      mergeBtn.textContent = "最新条件で検索";
      mergeBtn.disabled = false;
    };
  } else {
    addWrap.style.display = "none";
  }

  showView("view-site");
}

// ── View 3: Instructions ───────────────────────────────────────────

// 乗り換え検索UIの表示制御（駅が選択されているときのみ表示）
function updateTransferUI() {
  const row = document.getElementById('transfer-search-row');
  if (!row) return;
  const area = document.getElementById('adj-area-station')?.value.trim()
    || document.getElementById('adj-area')?.value.trim()
    || (selectedCustomer && (selectedCustomer.desired_area || selectedCustomer.area || ''));
  const toks = area ? parseAreaTokens(area) : [];
  const hasStation = toks.some(t => STATION_LINE_MAP[t] || STATION_LINE_MAP[t.replace(/[町村]$/, '')] || LEARNED_STATION_MAP[t]);
  row.style.display = hasStation ? 'block' : 'none';
  if (!hasStation) {
    const cb = document.getElementById('enableTransfer');
    if (cb) cb.checked = false;
    const opts = document.getElementById('transfer-options');
    if (opts) opts.style.display = 'none';
  }
}

function updateTransferCountLabel() {
  const label = document.getElementById('transfer-count-label');
  if (!label) return;
  const enabled = document.getElementById('enableTransfer')?.checked;
  if (!enabled) { label.textContent = ''; return; }
  const area = document.getElementById('adj-area-station')?.value.trim()
    || document.getElementById('adj-area')?.value.trim()
    || (selectedCustomer && (selectedCustomer.desired_area || selectedCustomer.area || ''));
  const toks = area ? parseAreaTokens(area) : [];
  const stations = toks.filter(t => STATION_LINE_MAP[t] || STATION_LINE_MAP[t.replace(/[町村]$/, '')] || LEARNED_STATION_MAP[t]);
  if (!stations.length) { label.textContent = ''; return; }
  let total = 0;
  if (currentSearchMode === 'time') {
    const maxMin = parseInt(document.getElementById('maxMinutes')?.value || '30', 10);
    for (const st of stations) {
      total += getStationNamesWithinMinutes(st, maxMin).length;
    }
    label.textContent = `+${total}駅が対象（${maxMin}分以内）`;
  } else {
    const maxT = parseInt(document.getElementById('maxTransfers')?.value || '1', 10);
    for (const st of stations) {
      total += getStationsWithinTransfers(st, maxT).length;
    }
    label.textContent = `+${total}駅が対象`;
  }
}

function syncModeButtons() {
  const modeDescs = { pinpoint: "条件ぴったりで検索", wide: "エリア・家賃・広さを少し広げて検索" };
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.classList.remove("active", "pinpoint", "wide");
    if (b.dataset.mode === searchMode) b.classList.add("active", searchMode);
  });
  document.getElementById("mode-desc").textContent = modeDescs[searchMode];
  refreshWideGlow();
}

// 2026-10-02 v2.5.69 竹内「ピンポイント検索完了したあとはひろげて検索押せるように光らせる。ピンポイントしたら広げて検索をしてみつける 本来の形に」:
//   案内モード（realpro-guide.js／itandi-guide.js）がスタッフが「検索」を押した時に {お客様|サイト → pinpointAt／wideAt} を axlx_pinpoint_memo に残す。
//   このお客様×サイトでピンポイントが済み、まだ広げて検索をしていない時だけ「🔎 広げて検索」を光らせる（押さない・見た目だけ）
function refreshWideGlow() {
  try {
    var wb = document.querySelector('.mode-btn[data-mode="wide"]');
    if (!wb) return;
    if (!document.getElementById("axlx-wide-glow-style")) {
      var st = document.createElement("style");
      st.id = "axlx-wide-glow-style";
      st.textContent = "@keyframes axlxWideGlow{0%,100%{box-shadow:0 0 0 2px rgba(255,179,0,.95),0 0 10px 4px rgba(255,179,0,.5)}50%{box-shadow:0 0 0 2px rgba(255,179,0,.95),0 0 18px 8px rgba(255,179,0,.2)}}.mode-btn.axlx-wide-glow{animation:axlxWideGlow 1.2s ease-in-out infinite}";
      document.head.appendChild(st);
    }
    var cid = selectedCustomer && selectedCustomer.id ? String(selectedCustomer.id) : null;
    var site = selectedSite === "realnetpro" ? "realpro" : selectedSite;
    if (!cid || !site) { wb.classList.remove("axlx-wide-glow"); wb.title = ""; return; }
    chrome.storage.local.get(["axlx_pinpoint_memo"], function (r) {
      var m = (r && r.axlx_pinpoint_memo) || {};
      var v = m[cid + "|" + site];
      var on = !!(v && v.pinpointAt && !(v.wideAt && v.wideAt >= v.pinpointAt) && Date.now() - v.pinpointAt < 24 * 3600 * 1000);
      wb.classList.toggle("axlx-wide-glow", on && searchMode !== "wide");
      wb.title = on ? "ピンポイント検索が済みました。次は「広げて検索」" : "";
    });
  } catch (_) {}
}
try { chrome.storage.onChanged.addListener(function (ch, area) { if (area === "local" && ch.axlx_pinpoint_memo) refreshWideGlow(); }); } catch (_) {}

function renderInstrSteps(siteKey, cOverride) {
  const cfg = SITE_CONFIG[siteKey];
  const c = cOverride || selectedCustomer;
  const steps = cfg.steps(c, searchMode, currentAreaMode);

  const modeLabel = searchMode === "wide"
    ? `<div class="wide-banner" title="家賃・エリア・広さを少し緩めて検索します">広げて検索（家賃・エリア・広さを少し緩める）</div>`
    : "";

  document.getElementById("instr-customer-card").innerHTML = `
    ${modeLabel}
    <div class="instr-for">${esc(selectedCustomer.customer_name)} の検索条件</div>
    <div class="instr-site">${esc(cfg.name)} で以下の条件を入力してください</div>
  `;

  const stepsEl = document.getElementById("instr-steps");
  if (!steps.length) {
    stepsEl.innerHTML = `<div class="state-msg">条件が登録されていません。<br>物件条件ページで登録してください。</div>`;
  } else {
    stepsEl.innerHTML = steps.map((s) => {
      const copyAttr = s.copyRaw ? esc(s.copyRaw) : esc(s.value);
      return `
        <div class="step-card">
          <div class="step-top">
            <span class="step-num">${s.num}</span>
            <span class="step-field">${esc(s.field)}</span>
          </div>
          <div class="step-value-row">
            <span class="step-val">${esc(s.value)}</span>
            <button class="copy-btn" data-copy="${copyAttr}">コピー</button>
          </div>
          ${s.linesNote ? `<div class="step-lines-note">🚇 ${esc(s.linesNote)}</div>` : ""}
          ${s.note ? `<div class="step-note">▲ ${esc(s.note)}</div>` : ""}
          <div class="step-hint">${esc(s.hint)}</div>
        </div>`;
    }).join("");

    stepsEl.querySelectorAll(".copy-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = btn.dataset.copy;
        copyText(text).then(() => {
          btn.textContent = "✓ 済";
          btn.classList.add("copied");
          setTimeout(() => {
            btn.textContent = "コピー";
            btn.classList.remove("copied");
          }, 1800);
        });
      });
    });
  }

  // コピーオールのテキスト
  const allText = buildCopyAll(cfg.name, steps, c);
  document.getElementById("copy-all-btn").onclick = () => {
    copyText(allText).then(() => {
      const btn = document.getElementById("copy-all-btn");
      btn.textContent = "✓ コピーしました！";
      setTimeout(() => { btn.textContent = "📋 全条件をコピー"; }, 2000);
    });
  };
}

/**
 * トークンリストを「駅」「地域」に分類して返す（コンテキスト補正付き）。
 * 各トークンを複数シグナルで独立分類し、曖昧なものは周囲の明確トークンの多数決で解決する。
 *
 * 分類シグナル（優先順）:
 *   ① 〜線で終わる → 路線（駅系）
 *   ② JR/阪急 等プレフィックス → 駅（明確）
 *   ③ 市区郡サフィックス → 地域（明確）
 *   ④ STATION_LINE_MAP にあり WARD_CODE_MAP にない → 駅
 *   ⑤ WARD_CODE_MAP にあり STATION_LINE_MAP にない → 地域
 *   ⑥ 両方 or どちらにもない → ambiguous → 周囲の多数決で解決（同数は駅優先）
 */
function classifyAreaTokens(tokens) {
  const _lineRe = /^(?:阪急|阪神|南海|近鉄|JR|京阪|大阪メトロ|地下鉄)/;
  const classified = tokens.map(function(t) {
    // 2026-09-24 竹内「従業員が手直ししたところは学習されているのか」: 手直し（priority 100）は何より先に効く。
    //   今まではハードコードの STATION_LINE_MAP にある語（十三 等）を「地域」と覚えさせる経路が無かった
    if (LEARNED_OVERRIDE_MAP[t]) return { t: t, type: LEARNED_OVERRIDE_MAP[t], reason: "staff_override" };
    if (t.endsWith("線")) return { t: t, type: "station", reason: "route_suffix" };
    if (_lineRe.test(t))  return { t: t, type: "station", reason: "line_prefix" };
    // computeAreaModeBadgeHtml の hasWard 判定と統一（地域バッジ=地域検索）
    if (/[市区郡府県]$|(?:市|府|県|都)内$/.test(t)) return { t: t, type: "area", reason: "area_suffix" };
    var tBase = t.replace(/[町村]$/, "");
    var inStation = !!(STATION_LINE_MAP[t] || STATION_LINE_MAP[tBase] ||
      (LEARNED_STATION_MAP[t] && LEARNED_STATION_MAP[t].realpro_lines && LEARNED_STATION_MAP[t].realpro_lines.length > 0));
    // WARD_CODE_MAP = 実際の区コード（大阪市淀川区 等）→ 強い地名シグナル
    // NEIGHBORHOOD_WARD_MAP = 地名→区の対応（十三→淀川区 等）→ 弱い地名シグナル（駅名に負ける）
    var inStrictWard = !!WARD_CODE_MAP[t];
    var inWard = !!(WARD_CODE_MAP[t] || NEIGHBORHOOD_WARD_MAP[t] || LEARNED_WARD_MAP[t] || MULTI_WARD_MAP[t]);
    // STATION_LINE_MAP にある → 駅。ただし WARD_CODE_MAP に完全一致する純粋な市区名は地域優先
    if (inStation && !inStrictWard) return { t: t, type: "station",   reason: "station_map" };
    if (inStation && inStrictWard)  return { t: t, type: "ambiguous", reason: "both_maps" };
    if (!inStation && inWard)       return { t: t, type: "area",      reason: "ward_map" };
    return { t: t, type: "unknown", reason: "not_found" };
  });
  var stationCount = classified.filter(function(c) { return c.type === "station"; }).length;
  var areaCount    = classified.filter(function(c) { return c.type === "area"; }).length;
  var stationTokens = [], areaTokens = [];
  for (var _i = 0; _i < classified.length; _i++) {
    var _c = classified[_i];
    if (_c.type === "station") {
      stationTokens.push(_c.t);
    } else if (_c.type === "area") {
      areaTokens.push(_c.t);
    } else {
      // ambiguous / unknown → 多数決（同数は駅優先: 駅はより具体的な条件）
      if (stationCount >= areaCount) stationTokens.push(_c.t);
      else areaTokens.push(_c.t);
    }
  }
  console.log("[AX] 仕分け:", classified.map(function(c) { return c.t + "→" + c.type + "(" + c.reason + ")"; }).join(", "));
  return {
    stationTokens: stationTokens,
    areaTokens:    areaTokens,
    hasStation:    stationTokens.length > 0,
    hasArea:       areaTokens.length > 0,
    details:       classified,
  };
}

function setupAreaModeSelector(c, siteKey) {
  const rawA = (c.desired_area || c.area || "").trim();
  const toks = parseAreaTokens(rawA);

  // classifyAreaTokens で駅・地域トークンを分類（コンテキスト補正付き）
  const _cl = classifyAreaTokens(toks);
  // 路線名として解決可能なトークンがあるか（route_ids 設定用）
  const hasResolvableRoute = _cl.stationTokens.some(t => t.endsWith("線") && lineNameToRouteId(t));
  // 区レベルの明確な地域トークン（市レベルは含まない）
  // 市レベル + 駅 → 駅優先 / 区レベル + 駅 → 区優先（具体的な区指定を従来通り優先）
  const hasSpecificWardToken = _cl.areaTokens.some(t =>
    /[区郡]$/.test(t) || WARD_CODE_MAP[t] || NEIGHBORHOOD_WARD_MAP[t]);
  // resolveWardLoose で解決できる区+地名複合トークン（「鶴見区槇塚」等）
  const hasWardCompoundToken = _cl.areaTokens.some(t =>
    !WARD_CODE_MAP[t] && !NEIGHBORHOOD_WARD_MAP[t] && resolveWardLoose(t));
  // 2026-12-08 D: search_mode（needs_check=false）の place を area_mode より先に見る
  //   location→ward / station→station。needs_check=true・欄無し・tiered は今まで通り area_mode
  let _smMode = null;
  try {
    const sm = c.search_mode;
    if (sm && typeof sm === "object" && sm.needs_check === false && String(sm.mode || "") !== "tiered") {
      const place = sm.place != null ? String(sm.place) : String(sm.mode || "");
      if (place === "location") _smMode = "ward";
      else if (place === "station") _smMode = "station";
    }
  } catch (_) {}
  // DBのarea_modeが明示設定されている場合は分類結果より優先
  // ただし area_mode=station でもテキストが明確な地域（旧バグ誤保存）なら auto 扱いに降格
  const _isClearlyArea = _cl.hasArea && !_cl.hasStation;
  const _dbMode = (c.area_mode === 'station' && _isClearlyArea) ? null
    : (c.area_mode === 'station' || c.area_mode === 'ward') ? c.area_mode
    : null;
  const defaultMode = _smMode || _dbMode ||
    ((_cl.hasStation || hasResolvableRoute)
      ? ((hasSpecificWardToken || hasWardCompoundToken) ? "ward" : "station")
      : "ward");

  // DOM がない状態（underbarモード等）でも currentAreaMode だけはセットしておく
  // DBに area_mode が明示設定されている場合は "db" にして自動補正（③/③-pre）をスキップ
  _areaModeSource = _smMode ? "search_mode" : (_dbMode ? "db" : "auto");
  currentAreaMode = defaultMode;

  const selectorEl = document.getElementById("area-mode-selector");
  const noticeEl   = document.getElementById("area-mixed-notice");
  const btnStation = document.getElementById("btn-mode-station");
  const btnWard    = document.getElementById("btn-mode-ward");

  // DOM 要素が存在しない場合は UI 更新のみスキップ（currentAreaMode は上でセット済み）
  if (!selectorEl || !noticeEl || !btnStation || !btnWard) return;
  if (!rawA) { selectorEl.style.display = "none"; return; }
  selectorEl.style.display = "block";
  noticeEl.style.display   = "none";

  // ボタン押下が絶対ルール: currentAreaMode を更新 → ステップ表示も即更新
  function setMode(mode) {
    currentAreaMode = mode;
    btnStation.classList.toggle("active", mode === "station");
    btnWard.classList.toggle("active", mode === "ward");
    renderInstrSteps(siteKey, buildAdjCustomer(c));
  }

  setMode(defaultMode);
  btnStation.onclick = () => { _areaModeSource = "user"; setMode("station"); };
  btnWard.onclick    = () => {
    // 通勤時間パターン（「梅田から20分以内」等）は駅モードでのみ有効。地域モードへの切替をブロック
    const _rawCurrent = (document.getElementById("adj-area-ward")?.value || "").trim();
    if (/(?:まで|から|へ)(?:電車|バス|徒歩|歩いて)?\d+分/.test(_rawCurrent)) {
      showToast && showToast("「〇〇から△分以内」は駅タブで処理されます", "info");
      return;
    }
    _areaModeSource = "user"; setMode("ward");
  };

  // 自動判定が曖昧（静的マップで判定できなかった）場合 → APIで補完
  // resolveAreaWithAPI はキャッシュがあれば即返る。未知トークンがなければ null を返してスキップ。
  // hasWardCompoundToken: 区+地名複合でローカル解決が不完全な場合も API を呼んで補完
  if ((!_cl.hasArea && !_cl.hasStation) || hasWardCompoundToken) {
    resolveAreaWithAPI(rawA, "auto").then(function(apiData) {
      if (!apiData || _areaModeSource !== "auto") return; // ユーザーが手動クリック済みなら無視
      var hasApiSt = (apiData.realpro?.station_names?.length > 0) || (apiData.realpro?.route_ids?.length > 0);
      var hasApiWd = (apiData.realpro?.city_codes?.length > 0);
      if (hasApiSt && !hasApiWd) { console.log("[AX] setupAreaMode API→station"); setMode("station"); }
      else if (hasApiWd && !hasApiSt) { console.log("[AX] setupAreaMode API→ward"); setMode("ward"); }
    }).catch(function() {});
  }
}

// ── 2026-11-11 竹内さん「4つ目にAIXをつけて、AIXの場合選択したお客さんが自動検索できるようにする」──
// ★ 2026-11-22 竹内さん「ここでボタン押してから検索するようにする。このページに移行した瞬間に途中で検索はじまってしまう」:
//   条件画面（ピンポイント／広げて＋🔍ボタン）を開いただけでは検索しない。
//   **🔍 ボタンを人が押してから**検索する（自動便・一括の `dataset.automated` クリックは別道・そのまま）。
//   AIXモードの「選んだお客さん」は、押したあとの送付（印刷用PDFの自動押し）までを担う。
var AIX_RESEARCH_GAP_MS = 10 * 60 * 1000;
var _aiAutoSearchMemo = {};   // "customerId|site" → 押した時刻（二重開始の見張り用・自動クリックはしない）
/**
 * ★ 2026-11-16 竹内さん「お客さん検索中物件おくって完了するまで一連が完了するまで新しいお客さんがはいらず1つずつ」:
 *   検索開始〜物件送付完了まで **今のお客さんだけ**。次客の自動検索・切替検索は拒否する。
 */
var AX_PIPELINE_TTL_MS = 12 * 60 * 1000;
/**
 * ★ 2026-11-20 竹内さん「連続でお客さんちゃんと検索できるように」:
 *   旧は開始から 12 分で必ず切れ、ページの多い客の送付中に次客が割り込めた。
 *   → 進んでいる印（検索が終わって送付へ）が来たら時計を延ばす。ただし開始から 30 分で必ず切れる（止まったままを残さない）。
 */
var AX_PIPELINE_HARD_MS = 30 * 60 * 1000;
var _axPipelineJob = null; // { customerId, name, startedAt, site, touchedAt? }
function _axPipelineExpired(job) {
  if (!job) return true;
  var st = Number(job.startedAt || 0);
  var last = Math.max(st, Number(job.touchedAt || 0));
  var now = Date.now();
  return (now - last > AX_PIPELINE_TTL_MS) || (now - st > AX_PIPELINE_HARD_MS);
}
function _axPipelineTouch(reason) {
  if (!_axPipelineJob) return;
  _axPipelineJob.touchedAt = Date.now();
  try { chrome.storage.local.set({ axlx_pipeline_job: _axPipelineJob }); } catch (_) {}
  console.log("[AX] 一連ロック延長（" + (reason || "progress") + "）: " + (_axPipelineJob.name || _axPipelineJob.customerId));
}
function _axPipelineActive() {
  if (!_axPipelineJob) return null;
  if (_axPipelineExpired(_axPipelineJob)) {
    console.warn("[AX] 一連ロック TTL切れ → 解除（" + (_axPipelineJob.name || _axPipelineJob.customerId) + "）");
    _axPipelineJob = null;
    try { chrome.storage.local.remove("axlx_pipeline_job"); } catch (_) {}
    try { _flushPendingShareCustomer("ttl"); } catch (_) {}
    return null;
  }
  return _axPipelineJob;
}
function _axPipelineStart(customer, site) {
  if (!customer || !customer.id) return;
  _axPipelineJob = {
    customerId: String(customer.id),
    name: customer.customer_name || "",
    startedAt: Date.now(),
    site: site || "realpro",
  };
  try { chrome.storage.local.set({ axlx_pipeline_job: _axPipelineJob }); } catch (_) {}
  console.log("[AX] 一連ロック開始: " + (_axPipelineJob.name || _axPipelineJob.customerId) + "（" + _axPipelineJob.site + "）");
}
function _axPipelineClear(reason, onlyCustomerId) {
  // onlyCustomerId がある時は、その客のロックだけ外す（次客が既に始まっていたら触らない）
  if (onlyCustomerId && _axPipelineJob && String(_axPipelineJob.customerId) !== String(onlyCustomerId)) {
    console.log("[AX] 一連ロック解除スキップ（別客進行中）: 進行=" + (_axPipelineJob.name || _axPipelineJob.customerId) + " / 対象=" + onlyCustomerId);
    return;
  }
  // メモリが空でも storage は消す（完了直後の競合・復元ずれで storage だけ残るのを防ぐ）
  // ただし onlyCustomerId 指定時は storage も一致する時だけ消す
  var had = _axPipelineJob;
  var removeStorage = true;
  if (onlyCustomerId) {
    // storage は非同期で確認すると遅いので、メモリ一致時のみ消す（bg 側が storage を担当）
    removeStorage = !!(had && String(had.customerId) === String(onlyCustomerId));
  }
  _axPipelineJob = null;
  if (removeStorage) {
    try { chrome.storage.local.remove("axlx_pipeline_job"); } catch (_) {}
  }
  if (had) {
    console.log("[AX] 一連ロック解除: " + (had.name || had.customerId) + "（" + (reason || "") + "）");
  } else if (reason) {
    console.log("[AX] 一連ロック解除（メモリ無し）: " + reason);
  }
  // ★ 2026-11-17: 解除後に UI で選んでいる新客を送る相手として共有（物件保存が前客のままになる抜けを止める）
  try { _flushPendingShareCustomer(reason || "pipeline-clear"); } catch (_) {}
}
function _axPipelineBlocks(customerId) {
  var j = _axPipelineActive();
  if (!j) return false;
  return String(customerId || "") !== String(j.customerId);
}
/** storage を正としてメモリを揃える（次客 switch 直前の競合保険） */
function _axPipelineSyncFromStorage() {
  return new Promise(function (resolve) {
    try {
      chrome.storage.local.get("axlx_pipeline_job", function (st) {
        var job = st && st.axlx_pipeline_job;
        if (!job || !job.customerId) {
          _axPipelineJob = null;
          resolve(null);
          return;
        }
        if (_axPipelineExpired(job)) {
          _axPipelineJob = null;
          try { chrome.storage.local.remove("axlx_pipeline_job"); } catch (_) {}
          resolve(null);
          return;
        }
        _axPipelineJob = job;
        resolve(job);
      });
    } catch (_) {
      resolve(_axPipelineJob || null);
    }
  });
}
/**
 * ★ 2026-11-22（2.8.159 竹内さん「スタッフモードの部分も…ボタン押さなくても自動で…検索はじまってしまう。ここまちゃんとボタン押して検索はじまるようにする」）:
 *   ・AIX／スタッフとも条件画面は**ボタン待ち**（開いただけ・選んだだけでは検索しない）
 *   ・人が🔍を押したあと: スタッフは選んだ客だけ入力〜物件送付まで自動（autoSend）。AIX も従来どおり
 *   ・自動便・一括の dataset.automated は別道（ここでは触らない）
 */
function _maybeAiCustomerAutoSearch(btn, customer, site) {
  try {
    var _waitBtn = !!_aiCustomerModeOn || !!_staffModeOn;
    if (!_waitBtn) return false;
    if (!btn || !customer || !customer.id) return false;
    if (btn.style.display === "none") return false;
    if (btn.dataset.automated) return false;
    if (_axPipelineBlocks(customer.id)) {
      var _busy = _axPipelineActive();
      console.warn("[AX] 一連未完了のため次客の検索を拒否: 進行中=" + (_busy && (_busy.name || _busy.customerId)) + " / 次=" + (customer.customer_name || customer.id));
      try {
        var _uwBusy = document.getElementById("unknown-warn");
        if (_uwBusy) {
          _uwBusy.style.display = "block";
          _uwBusy.textContent = "⏳ " + ((_busy && _busy.name) || "前のお客さん") + " の検索〜送付が終わるまで次のお客さんに進みません";
        }
      } catch (_) {}
      return false;
    }
    var _modeJa = _staffModeOn ? "スタッフ" : "AIX";
    console.log("[AX] " + _modeJa + "モード: 条件画面を開きました（" + (customer.customer_name || customer.id) + " / " + (site || "realpro") + "）。🔍ボタンを押してから検索します");
    try {
      var _uw = document.getElementById("unknown-warn");
      if (_uw && (!_uw.textContent || _uw.style.display === "none" || /ボタンを押して/.test(_uw.textContent))) {
        _uw.style.display = "block";
        _uw.textContent = "🔍 条件を確認したら「自動検索」ボタンを押してください（開いただけでは検索しません）";
      }
    } catch (_) {}
    return false;
  } catch (e) {
    console.warn("[AX] 選んだ客の自動検索案内に失敗:", e && e.message);
    return false;
  }
}

function preloadAdjForm(c) {
  const _rawArea  = c.desired_area || c.area || "";
  const _areaMode = c.area_mode || "auto";
  let _wardStr = "", _stStr = "";
  if (_areaMode === "ward") {
    _wardStr = _rawArea;
  } else if (_areaMode === "station") {
    // DB に station が保存されていても、テキストが明確な地域なら旧バグ誤保存として補正
    const _toks2 = _rawArea ? parseAreaTokens(_rawArea) : [];
    const _cl2   = classifyAreaTokens(_toks2);
    if (_cl2.hasArea && !_cl2.hasStation) {
      _wardStr = _rawArea;
      console.log("[AX] preloadAdjForm: area_mode=station→ward 補正（旧誤保存）:", _rawArea);
    } else {
      _stStr = _rawArea;
    }
  } else {
    // auto: classifyAreaTokens で統一（setupAreaModeSelector と同一ロジック）
    const _toks = _rawArea ? parseAreaTokens(_rawArea) : [];
    const _cl = classifyAreaTokens(_toks);
    _stStr   = _cl.stationTokens.join("・");
    _wardStr = _cl.areaTokens.join("・") || (_cl.stationTokens.length === 0 ? _rawArea : "");
  }
  document.getElementById("adj-area-station").value = _stStr;
  document.getElementById("adj-area-ward").value    = _wardStr;
  document.getElementById("adj-area").value          = _rawArea; // hidden: 内部互換用
  document.getElementById("adj-rent-min").value  = c.rent_min || c.min_rent || "";
  document.getElementById("adj-rent-max").value  = c.rent_max || c.max_rent || "";
  document.getElementById("adj-area-min").value  = c.floor_area_min || c.area_min || c.min_area || parseAreaMin(c.floor_plan || c.layout) || parseAreaMin(c.preferences) || parseAreaMin(c.other_requests) || "";
  document.getElementById("adj-area-max").value  = c.floor_area_max || c.area_max || c.max_area || "";
  document.getElementById("adj-walk").value      = c.walk_minutes || "";
  document.getElementById("adj-age").value       = c.building_age || "";
  document.getElementById("adj-floor").value     = c.floor_plan || c.layout || "";
  document.getElementById("adj-structure").value   = c.structure_types || "";
  document.getElementById("adj-move-in").value     = c.move_in_time || c.move_in || "";
  document.getElementById("adj-initial-cost").value = c.initial_cost_limit || "";

  // ペット飼育: DBのpetフィールドを優先、未設定ならテキスト検出フォールバック
  if (c.pet === true) {
    document.getElementById("adj-pet").checked = true;
  } else if (c.pet === false) {
    document.getElementById("adj-pet").checked = false;
  } else {
    const petFields = [c.preferences, c.notes, c.other_requests, c.additional_conditions].filter(Boolean).join(" ");
    document.getElementById("adj-pet").checked = /ペット|pet|犬|猫|ねこ|豆柴|マメ柴|柴犬|小型犬|中型犬|大型犬|動物飼育|動物可/i.test(petFields);
  }

  // 敷金礼金なし: フリーテキスト検出で初期値セット（手動で変更可）
  const shikireiEl = document.getElementById("adj-shikirei-free");
  if (shikireiEl) shikireiEl.checked = detectShikireiFlag(c);

  // お客様名表示
  const labelEl = document.getElementById("adj-customer-label");
  if (labelEl) labelEl.textContent = c.customer_name ? c.customer_name + "様" : "";

  // 2026-09-25 竹内: 「◯◯まで一本／◯分以内／通勤」の候補の駅（押した時だけ駅欄に入れる・自動の検索は変えない）
  renderCommuteCandidates(c);

  // 最終送信日：last_property_sent_at から初期値セット
  const lastSentEl = document.getElementById("adj-last-sent-date");
  if (lastSentEl) {
    // JSTの日付で表示する（UTCのsplit("T")[0]だと早朝送信時に1日ズレる）。送った日と確認した日の新しい方
    const initDate = lastPropertyTouchDateJst(c);
    lastSentEl.value = initDate;
    lastSentEl.oninput = () => {
      const el = document.getElementById("adj-update-days");
      if (el) el.value = calcUpdateDays(lastSentEl.value, c.status);
    };
  }

  // 更新日：アプリで上書き済みなら優先、なければ日付から自動計算
  // 2026-10-06 v2.5.76 竹内「itandi・リアプロそれぞれの更新日にする」: 手の指定はサイトごと（リアプロ＝rp_update_days／ITANDI＝itandi_update_days・site-update-days.js）
  const updateDaysEl = document.getElementById("adj-update-days");
  if (updateDaysEl) {
    const _SUD = (typeof self !== "undefined" ? self : window).AxlxSiteUpdateDays;
    const _udSite = selectedSite === "itandi" ? "itandi" : "realpro";
    const _udManual = _SUD ? _SUD.manualFor(c, _udSite) : (c.rp_update_days || null);
    if (_udManual) {
      updateDaysEl.value = String(_udManual);
    } else {
      updateDaysEl.value = calcUpdateDays(lastPropertyTouchDateJst(c), c.status);
    }
    console.log("[popup] 更新日(" + _udSite + "):", updateDaysEl.value ? updateDaysEl.value + "日以内" : "指定なし",
      "(前回=" + (lastPropertyTouchDateJst(c) || "なし") + (_udManual ? "・アプリ指定" : "") + ")");
    // 2026-09-25 竹内「更新日も拡張ツールと連動」: 手で選び直したらお客様の rp_update_days に書く（ウェブの更新日の切替・AIXツールの一括検索と同じ値になる）。
    //   「指定なし」は null＝自動（前回物件を出した日から計算）に戻す（ウェブの切替の「auto」と同じ意味）。
    //   onchange は代入（開くたびに置き換え＝前のお客様の分が残らない）。値を入れるだけの所（上・前回の日付の欄）は change を起こさない
    updateDaysEl.onchange = () => { void saveRpUpdateDays(c, updateDaysEl.value, _udSite); };
  }

  // レインズ登録日：初めての物件出しは絞り込まない
  const regDateEl = document.getElementById("adj-reg-date");
  if (regDateEl && !c.last_property_sent_at) {
    regDateEl.value = "";
  }

  // エリア条件を自動パースしてTransfer UIに反映
  const _rawAreaForParse = c.desired_area || c.area || '';
  if (_rawAreaForParse) {
    const _parsed = parseAreaCondition(_rawAreaForParse);
    const _first = Array.isArray(_parsed) ? _parsed[0] : _parsed;
    if (_first) {
      applyParsedCondition(_first);
      // 複数条件がある場合はlabelのtitleにヒントを追加
      if (Array.isArray(_parsed) && _parsed.length > 1) {
        const label = document.getElementById('transfer-count-label');
        if (label) label.title = '他にも: ' + _parsed.slice(1).map(p => p.station + (p.minutes ? ` ${p.minutes}分以内` : '')).join('、');
      }
    }
  }

  // 一時調整履歴の復元（顧客別 localStorage）+ チップ描画 + インジケーター更新
  restoreTempAdj(c);
}

// ── 一時調整 → 本条件反映（DB保存）───────────────────────────────
// 保存ボタンの表示制御＋クリック配線。顧客未選択（id無し）なら非表示。
function wireAdjSaveBtn(c) {
  const row = document.getElementById("adj-save-row");
  const btn = document.getElementById("adj-save-btn");
  if (!row || !btn) return;
  if (!c || !c.id) { row.style.display = "none"; return; }
  row.style.display = "flex";
  btn.onclick = () => applyAdjToCustomer(c);
}

// 一時調整フォームの入力値を property_customers に PATCH で上書き保存する。
// 空欄のフィールドはボディに含めない（DBを空文字で上書きしない）。
async function applyAdjToCustomer(c) {
  if (!c || !c.id) return;
  const btn      = document.getElementById("adj-save-btn");
  const statusEl = document.getElementById("adj-save-status");
  const val = (id) => document.getElementById(id)?.value.trim() || "";
  const numVal = (id) => {
    const v = val(id);
    return v !== "" && !isNaN(Number(v)) ? Number(v) : null;
  };

  const body = { id: c.id };

  // 地域・駅 → desired_area / area_mode
  const ward    = val("adj-area-ward");
  const station = val("adj-area-station");
  if (ward && station) {
    body.desired_area = ward + "・" + station;
    body.area_mode = "auto";
  } else if (ward) {
    body.desired_area = ward;
    body.area_mode = "ward";
  } else if (station) {
    body.desired_area = station;
    body.area_mode = "station";
  }
  // どちらも空 → エリアは更新しない

  const rentMin     = numVal("adj-rent-min");     if (rentMin !== null)     body.rent_min = rentMin;
  const rentMax     = numVal("adj-rent-max");     if (rentMax !== null)     body.rent_max = rentMax;
  const areaMin     = numVal("adj-area-min");     if (areaMin !== null)     body.floor_area_min = areaMin;
  const areaMax     = numVal("adj-area-max");     if (areaMax !== null)     body.floor_area_max = areaMax;
  const walk        = numVal("adj-walk");         if (walk !== null)        body.walk_minutes = walk;
  const age         = numVal("adj-age");          if (age !== null)         body.building_age = age;
  const floor       = val("adj-floor");           if (floor)                body.floor_plan = floor;
  const structure   = val("adj-structure");       if (structure)            body.structure_types = structure;
  const initialCost = numVal("adj-initial-cost"); if (initialCost !== null) body.initial_cost_limit = initialCost;
  const moveIn      = val("adj-move-in");         if (moveIn)               body.move_in_time = moveIn;
  body.pet = !!document.getElementById("adj-pet")?.checked;
  // ※ last_property_sent_at は含めない（API側のステータス自動昇降格ロジックが発火するため）

  if (statusEl) { statusEl.textContent = "保存中..."; statusEl.className = "adj-save-status saving"; }
  if (btn) btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/api/property-customers`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);

    // メモリ上の顧客オブジェクト・一覧・キャッシュを同期（フォームは再preloadしない）
    const { id: _saveId, ...savedFields } = body;
    Object.assign(c, savedFields);
    if (selectedCustomer && selectedCustomer.id === c.id) Object.assign(selectedCustomer, savedFields);
    const idx = allCustomers.findIndex((x) => x.id === c.id);
    if (idx >= 0) allCustomers[idx] = { ...allCustomers[idx], ...savedFields };
    sessionStorage.removeItem(CUSTOMER_CACHE_KEY);

    if (statusEl) {
      statusEl.textContent = "✅ 反映しました";
      statusEl.className = "adj-save-status ok";
      setTimeout(() => {
        if (statusEl.textContent === "✅ 反映しました") {
          statusEl.textContent = "";
          statusEl.className = "adj-save-status";
        }
      }, 3000);
    }
  } catch (e) {
    console.warn("[AX] applyAdjToCustomer failed:", e);
    if (statusEl) { statusEl.textContent = "❌ エラー"; statusEl.className = "adj-save-status err"; }
  }
  if (btn) btn.disabled = false;
}

// 「前回そのお客様に物件を出した日」＝ 送った日（last_property_sent_at）と確認した日（property_viewed_at）の**新しい方**を JST の日付で返す。
// 2026-09-19 竹内「物件出ししたお客さんは送信じゃなくて確認したお客さんも含む」・自動便（auto-search-schedule の lastPropertyTouchAt）と同じ線。
// 2026-09-24 竹内「更新日が抜けているので、ちゃんと設定されるようにする」: 送った日だけ見ていたので、確認だけの人・
//   リアプロ送信で日付が入っていなかった人は空（＝すべて表示）になっていた。
function lastPropertyTouchDateJst(c) {
  if (!c) return "";
  var ts = [c.last_property_sent_at, c.property_viewed_at]
    .filter(Boolean).map(function (s) { return new Date(s).getTime(); }).filter(function (n) { return !isNaN(n); });
  if (!ts.length) return "";
  return new Date(Math.max.apply(null, ts) + 9 * 3600 * 1000).toISOString().split("T")[0];
}

// 更新日の select を手で変えた時に DB（property_customers.rp_update_days）へ書く。失敗しても検索は止めない（その回は欄の値で検索する）
// v2.5.76: site（"realpro"|"itandi"）の列だけに書く（ITANDI で選んだ値がリアプロに入らない・site-update-days.js）
async function saveRpUpdateDays(c, value, site) {
  if (!c || !c.id) return;
  var SUD = (typeof self !== "undefined" ? self : window).AxlxSiteUpdateDays;
  var p = SUD ? SUD.patchFor(c, site || "realpro", value) : null;
  var key = p ? p.key : "rp_update_days";
  var n = Number(value);
  var next = p ? p.next : (value && isFinite(n) && n > 0 ? n : null);
  if (p ? !p.changed : (c.rp_update_days || null) === next) return;
  try {
    var res = await fetch(API_BASE + "/api/property-customers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p ? p.body : { id: c.id, rp_update_days: next }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    c[key] = next;
    var idx = (allCustomers || []).findIndex(function (x) { return x.id === c.id; });
    if (idx >= 0) allCustomers[idx][key] = next;
    try { sessionStorage.removeItem(CUSTOMER_CACHE_KEY); } catch (_) { /* ignore */ }
    console.log("[popup] 更新日を保存:", next ? next + "日以内" : "自動（指定なし）");
  } catch (e) {
    console.warn("[popup] 更新日の保存に失敗（今回は欄の値で検索します）:", e && e.message);
  }
}

function calcUpdateDays(dateStr, status) {
  if (!dateStr) {
    return ""; // 初めての物件出し → 絞り込まない
  }
  // new Date("YYYY-MM-DD") はUTC深夜0時として解釈されJSTと9時間ズレる。
  // +09:00 を明示してJST深夜0時基準で日数を計算する。
  const jstMidnight = new Date(dateStr + "T00:00:00+09:00");
  const daysSince = Math.floor((Date.now() - jstMidnight.getTime()) / 86400000);
  if (daysSince <= 1) return "1";
  if (daysSince <= 3) return "3";
  if (daysSince <= 7) return "7";
  return "14";
}

// アプリ側で条件変更があった場合でも最新値をフォームに反映するため、
// adj フォームを開くたびに1件だけ最新データをAPIから取得する。
async function fetchFreshCustomer(id) {
  if (!id) return null;
  try {
    const res = await fetch(`${API_BASE}/api/property-customers?id=${encodeURIComponent(id)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? (data[0] ?? null) : (data ?? null);
  } catch { return null; }
}

// fetchFreshCustomer の結果でallCustomers・selectedCustomerのキャッシュを更新する
function syncFreshToCache(fresh) {
  if (!fresh?.id) return;
  const idx = (allCustomers || []).findIndex(x => x.id === fresh.id);
  if (idx >= 0) Object.assign(allCustomers[idx], fresh);
  if (selectedCustomer?.id === fresh.id) Object.assign(selectedCustomer, fresh);
  // ★ 2.8.374: 読み直しは第1希望の行。第2希望の回は載せ直さないと駅・家賃が第1希望へ戻る
  try { if (typeof _applyBulkTierToSelected === "function") _applyBulkTierToSelected(); } catch (_) {}
}

// 一時調整の賃料下限（円）。preloadAdjForm が DB の rent_min を入れるので欄の値が正（空欄=下限なし）。
// 上限以上の下限は検索が0件になるだけなので送らない。
function readAdjRentMin(c, rentMax) {
  const el = document.getElementById("adj-rent-min");
  const v = el ? Number(el.value) : Number(c?.rent_min || c?.min_rent || 0);
  if (!(v > 0)) return null;
  if (rentMax && v >= Number(rentMax)) {
    console.warn("[AX] 賃料下限が上限以上のため下限は使いません:", v, ">=", rentMax);
    return null;
  }
  return v;
}

function buildAdjCustomer(c) {
  const adjWard    = document.getElementById("adj-area-ward")?.value.trim()    || "";
  const adjStation = document.getElementById("adj-area-station")?.value.trim() || "";
  // 地域・駅フィールドを合わせて area を構築（hidden adj-area はフォールバック）
  let adjArea = [adjStation, adjWard].filter(Boolean).join("・")
             || document.getElementById("adj-area")?.value.trim() || "";
  // area_mode の自動導出（明示フィールドで確定）
  const _derivedMode = (adjWard && !adjStation) ? "ward"
    : (adjStation && !adjWard) ? "station"
    : (adjWard && adjStation)  ? "both"
    : (c.area_mode || "auto");
  const adjRentMax     = document.getElementById("adj-rent-max").value;
  const adjRentMin     = readAdjRentMin(c, adjRentMax ? Number(adjRentMax) : (c.rent_max || c.max_rent || null));
  const adjWalk        = document.getElementById("adj-walk").value;
  const adjAge         = document.getElementById("adj-age").value;
  const adjFloor       = document.getElementById("adj-floor").value.trim();
  const adjMoveIn      = document.getElementById("adj-move-in")?.value.trim() || "";
  const adjInitialCost = document.getElementById("adj-initial-cost")?.value || "";

  // 乗り換え検索が有効なら隣接駅をエリア文字列に追加
  const transferEnabled = document.getElementById("enableTransfer")?.checked;
  if (transferEnabled) {
    const baseArea = adjArea || c.desired_area || c.area || "";
    const toks = parseAreaTokens(baseArea);
    const extra = new Set();
    const isTimeMode = currentSearchMode === "time";
    if (isTimeMode) {
      const maxMins = parseInt(document.getElementById("maxMinutes")?.value || "30", 10);
      for (const st of toks) {
        if (STATION_LINE_MAP[st] || STATION_LINE_MAP[st.replace(/[町村]$/, "")] || LEARNED_STATION_MAP[st]) {
          getStationNamesWithinMinutes(st, maxMins).forEach(s => extra.add(s));
        }
      }
    } else {
      const maxT = parseInt(document.getElementById("maxTransfers")?.value || "1", 10);
      for (const st of toks) {
        if (STATION_LINE_MAP[st] || STATION_LINE_MAP[st.replace(/[町村]$/, "")] || LEARNED_STATION_MAP[st]) {
          getStationsWithinTransfers(st, maxT).forEach(s => extra.add(s));
        }
      }
    }
    if (extra.size > 0) {
      adjArea = [baseArea, ...[...extra]].join("・");
    }
  }

  return {
    ...c,
    desired_area:  adjArea    || c.desired_area || c.area || null,
    area:          adjArea    || c.desired_area || c.area || null,
    area_ward:     adjWard    || null,
    area_station:  adjStation || null,
    area_mode:     _derivedMode,
    rent_min:     adjRentMin,
    min_rent:     adjRentMin,
    rent_max:     adjRentMax ? Number(adjRentMax) : (c.rent_max || c.max_rent || null),
    max_rent:     adjRentMax ? Number(adjRentMax) : (c.rent_max || c.max_rent || null),
    walk_minutes: adjWalk   ? Number(adjWalk)    : (c.walk_minutes || null),
    building_age: adjAge     ? Number(adjAge)     : (c.building_age || null),
    floor_plan:         adjFloor       || c.floor_plan || c.layout || null,
    layout:             adjFloor       || c.floor_plan || c.layout || null,
    move_in_time:       adjMoveIn      || c.move_in_time || c.move_in || null,
    initial_cost_limit: adjInitialCost ? Number(adjInitialCost) : (c.initial_cost_limit || null),
  };
}

// ── 一時調整: 優先モード判定・顧客別履歴（localStorage）・インジケーター ──────
// Feature 1: 地域/駅欄への手動入力は顧客DB条件より優先して検索軸を確定する
// Feature 2: 顧客別に直近3件の一時調整をlocalStorageへ保存し、顧客選択時に復元
// Feature 3: 一時調整が検索軸を上書きしている時にインジケーターを表示
let _adjLastEditedField  = null;  // "ward" | "station" | null — 最後に手動編集された地域/駅欄
let _adjDirty            = false; // 一時調整5フィールド（地域/駅/賃料/面積min/max）に編集があったか
let _adjDraftCustomerId  = null;  // このセッションで履歴保存済みの顧客ID（連続編集は先頭エントリを更新）
let _adjSaveTimer        = null;  // oninput → localStorage 保存のデバウンスタイマー
let _itandiFillRunningAt = 0; // v2.5.48 ITANDI の自動入力の実行中の印（始めた時刻・0＝走っていない）
let _adjRestoreSuppressed = false; // 自動バッチ（pendingPopupCmd）中は履歴の自動復元をしない

// ── 2026-09-27 自動の検索（一括・ブレイン・AIX・17時便）は、押す前に登録の条件の読み直しを待つ（v2.5.30）──
// YUMA の実検索（点検 22）で、アプリで条件を変えた直後のブレインの検索が「古い条件」で入力された
//   （登録＝浪速区・天王寺区・〜8万・1K/1DK/1LDK・築20年 → 入れた値＝西区・大正区・天王寺区・浪速区・7.5万・1K/1DK・築30年）。
//   原因: 画面を開いた時に読んだお客様の一覧（allCustomers）で欄を作り、読み直し（fetchFreshCustomer）は非同期のまま
//   0.8〜1.2秒後に自動で押していた（読み直しが間に合わないと古い値で検索。区だけはサーバーの search-params が新しい区を足して混ざる）。
//   → openInstructions の読み直しを約束（_freshPreloadPromise）で持ち、自動で押す経路は押す前に待つ（最長6秒・読めなければ今まで通り）。
//   読み直しの後の欄の作り直しでも、開いた時の「一時調整を復元しない」（メモの上書きの回）をそのまま守る（旧は戻した後に復元していた）。
let _freshPreloadPromise = null;
function _withRestoreSuppressed(sup, fn) {
  const prev = _adjRestoreSuppressed;
  if (sup) _adjRestoreSuppressed = true;
  try { fn(); } finally { _adjRestoreSuppressed = prev; }
}
async function _awaitFreshPreload(maxMs) {
  const p = _freshPreloadPromise;
  if (!p) return false;
  return Promise.race([
    p.then(() => true, () => false),
    new Promise((res) => setTimeout(() => res(false), maxMs)),
  ]);
}

// ── ウェブアプリの自動入力（pendingPopupCmd）の2経路（開いた時／開いている時）を1つに（v2.5.31）──
// 2026-09-27 v2.5.30 は background の切替・underbar の中継の2経路だけ「読み直しを待ってから押す」にし、
//   こちらの2経路（リアプロのページ更新の予備・scrape-compare の予備）は 0.8〜1.2秒後に古い欄のまま押す競争が残っていた。
//   → 同じ考え方: 開く → 登録の条件の読み直し（_freshPreloadPromise）を待つ（最長6秒・読めなければ今まで通り）
//     → 地域/駅の軸を押す（読み直しの作り直しで軸が戻らないよう待った後）→ 人の間 → 押す。
//   押す時の軸は待った後の currentAreaMode で固定する（API の非同期の補正で変わらないように・旧と同じ）。
// ==AXLX-SWITCH-CORE-BEGIN==
// v2.5.48 「お客様を開く → サイトの手順を開く → 登録の条件の読み直しを待つ → 軸 → 人の間 → 自動入力のボタンを押す」の1本。
//   旧は同じ流れの写しが3つ（ウェブアプリの pendingPopupCmd・underbar の中継・chrome.runtime.onMessage）あり、
//   background の tabs.sendMessage 1回を 中継 と onMessage の両方が受けて、自動入力のボタンを2回押していた
//   （リアプロは onclick が disabled にするので偶然止まり、ITANDI は歯止めが無く2本が同じフォームを触った＝区のお客様は 240秒の watchdog・
//    点検に trigger=single の幽霊の行）。受け口は underbar の中継の1本だけにし、答え（押したか）を正直に返す。
//   返り値 { ok, reason?, dup? }: ok は「ボタンを押した」時だけ（dup は同じ指示の2回目で、1回目が押している）
var SWITCH_CLICK_DEADLINE_MS = 16000; // これより遅れたら押さない（underbar は 20秒で「答えなし」を返し、background が代わりの入力をする＝二重に入れない）
async function _openAndClickAutofill(d, o) {
  o = o || {};
  var t0 = Date.now();
  try {
    if (o.waitCustomersMs) {
      // allCustomers ロード完了待ち（初回ロード時の非同期フェッチ完了前に届く場合を吸収）
      var deadline = t0 + o.waitCustomersMs;
      while ((!allCustomers || !allCustomers.length) && Date.now() < deadline) {
        await new Promise(function(r) { setTimeout(r, _popupPd(100)); });
      }
    }
    var c = (allCustomers || []).find(function(x) { return String(x.id) === String(d.customerId); });
    // v2.5.50 手元の一覧（キャッシュ）に居ないお客様（登録したばかり等）は、一覧を取り直してもう1回探す。
    //   2026-09-30 c さん: ここで「顧客が見つからない」→ background の代わりの直接入力になり、間取りが入らないまま検索した
    // ★ 2.8.378 ①: 一覧は最新50人だけなので、居ない人は ?id= で1人だけ取る（全員を読み直さない）
    if (!c && d.customerId) {
      try { c = await _ensureCustomerLoaded(d.customerId); } catch (_) { c = null; }
      if (c) console.log("[popup] " + (o.via || "switch") + ": 1人だけ取って見つかった id=", d.customerId);
    }
    if (!c) {
      console.warn("[popup] " + (o.via || "switch") + ": 顧客が見つかりません id=", d.customerId);
      return { ok: false, reason: "customer-not-found" };
    }
    /**
     * ★ 2026-11-18 竹内さん「ほかのお客さんの情報が上書きされたりしてしまう」:
     *   旧は画面（openSiteView）を次のお客さんに切り替えてから関所を見ていた／pendingPopupCmd は関所が無かった。
     *   → 画面を切り替える前に、別のお客さんの一連（検索〜送付）が残っていれば何も触らずに断る。
     */
    if (typeof _axPipelineSyncFromStorage === "function") {
      var _job = await _axPipelineSyncFromStorage();
      if (_job && String(_job.customerId) !== String(c.id)) {
        console.warn("[popup] " + (o.via || "switch") + ": 一連未完了のため画面を切り替えません 進行中=" + (_job.name || _job.customerId) + " / 次=" + c.id);
        return { ok: false, reason: "pipeline_busy", busyCustomerId: String(_job.customerId) };
      }
    }
    openSiteView(c);
    if (!d.site) return { ok: false, reason: "no-site" };
    // 顧客切替のたびに searchMode を明示的にセット（前顧客の wide 状態が引き継がれるバグを防止）
    var modeEl = document.querySelector(d.is_wide ? '.mode-btn[data-mode="wide"]' : '.mode-btn[data-mode="pinpoint"]');
    if (modeEl) modeEl.click();
    // 2026-09-27 AIXツールのメモの一時調整がある回は、保存済みの一時調整を復元しない（書かれていない条件は登録のまま）。
    //   ウェブアプリの自動入力（suppressRestore）は常に復元しない（検索条件を確定的に保つ）
    var ov = (!o.noOverride && d.searchOverride && self.AxlxSearchOverride) ? self.AxlxSearchOverride.sanitize(d.searchOverride) : null;
    if (o.suppressRestore || ov) _adjRestoreSuppressed = true;
    try { openInstructions(d.site); } finally { _adjRestoreSuppressed = false; }
    // 登録の条件の読み直しが欄に入ってから押す（間に合わないと古い条件で検索していた・v2.5.30／31）
    if (!(await _awaitFreshPreload(6000))) console.warn("[popup] 登録の条件を読み直せないまま自動入力します（手元の値・" + (o.via || "switch") + "）");
    if (typeof _ensureBulkTierReady === "function") await _ensureBulkTierReady();
    else {
      if (typeof _applyBulkTierToSelected === "function") _applyBulkTierToSelected();
      if (typeof preloadAdjForm === "function" && selectedCustomer) preloadAdjForm(selectedCustomer);
    }
    // 'both'（ウェブアプリ）: 1回目は ward として実行（2回目の station は webapp が 10秒後に発火）
    var am = (d.areaMode === 'both' && o.allowBoth) ? 'ward' : d.areaMode;
    if (am === 'station' || am === 'ward') {
      var mBtn = document.getElementById(am === 'station' ? 'btn-mode-station' : 'btn-mode-ward');
      if (mBtn) {
        mBtn.click(); // UI更新（active class 切り替え）
        // 一括検索（DB設定の area_mode）は "db"＝自動補正しない（旧は onMessage の側だけが付けていた）
        if (o.areaSource) _areaModeSource = o.areaSource;
      }
    }
    var lockedAreaMode = currentAreaMode; // 顧客切替・API非同期コールバックによる上書きを防ぐ
    await new Promise(function(r) { setTimeout(r, 800 + Math.floor(Math.random() * 400)); }); // 800-1200ms
    var aBtn = document.getElementById('autofill-btn');
    if (!aBtn || (o.requireVisible && aBtn.style.display === 'none')) return { ok: false, reason: "no-autofill-btn" };
    if (o.deadlineMs && Date.now() - t0 > o.deadlineMs) {
      console.warn("[popup] " + (o.via || "switch") + ": 遅すぎるので押さない（" + (Date.now() - t0) + "ms）");
      return { ok: false, reason: "too-late" };
    }
    // 同じ指示の2回目は押さない。鍵の記録は「実際に押す直前」（先に着いた側が顧客なし等で何もせず終わっても、もう片方を捨てない）
    if (o.dedupe && _isDupSwitch(d)) return { ok: true, dup: true };
    var ovApplied = ov ? _applySearchOverrideToForm(ov, d.areaMode, c) : false;
    var arUndo = o.autoRun ? _applyAutoRunToForm(aBtn, d.autoRun) : null;
    // 点検の文脈は押すボタンに直接持たせる（onclick が最初に受け取る・_clickAuditCtx）
    aBtn._axlxAuditCtx = (d.auditRunId || d.trigger || Number(d.tierRank) === 2) ? { runId: d.auditRunId || null, trigger: d.trigger || null, commandId: d.commandId || null } : null;
    if (aBtn._axlxAuditCtx && Number(d.tierRank) === 2) aBtn._axlxAuditCtx.tierRank = 2;
    aBtn.dataset.automated = "1"; // 自動であることを onclick ハンドラに伝える
    aBtn.dataset.auto_send_all = d.auto_send_all ? "1" : "";
    if (o.lockAreaMode) aBtn.dataset.area_mode_locked = lockedAreaMode;
    try {
      aBtn.click(); // display:noneでもonclickは発火する
    } finally {
      delete aBtn.dataset.automated;
      delete aBtn.dataset.auto_send_all;
      delete aBtn.dataset.area_mode_locked;
      aBtn._axlxAuditCtx = null;
    }
    if (o.autoRun) _restoreAutoRun(arUndo);
    if (ovApplied) _afterSearchOverrideClick(ov);
    return { ok: true };
  } catch (e) {
    console.error("[popup] " + (o.via || "switch") + " error:", e);
    return { ok: false, reason: "exception: " + String((e && e.message) || e).slice(0, 80) };
  }
}
// ウェブアプリの自動入力（pendingPopupCmd・開いた時／開いている時）
/**
 * 2026-11-11 竹内さん「普通モードにしているとき自動検索されないようにする。今勝手に自動検索が普通モードでもおきてしまったり」:
 *   pendingPopupCmd（ウェブアプリ・スマホ・一括の指示）は **モードを見ずに押していた**。
 *   → 自動の道を開いているモード（自動・AIX）の時だけ開く。通常・スタッフは何もしない（指示は捨てない・理由を返す）。
 */
function _runPendingPopupCmd(cmd, via) {
  if (!_isAutoModeAllowed()) {
    console.warn("[popup] 通常／スタッフモードのため自動の検索をしません（pendingPopupCmd/" + via + "・自動モードかAIXを選ぶと動きます）");
    return Promise.resolve({ ok: false, reason: "guide_only" });
  }
  return _openAndClickAutofill(cmd, { via: "pendingPopupCmd/" + via, suppressRestore: true, noOverride: true, allowBoth: true, requireVisible: true, lockAreaMode: true });
}
/** 自動の道を開いているモードか（自動・AIX）。通常・スタッフは false */
function _isAutoModeAllowed() {
  var core = self.AxlxModeCore;
  if (!core) return false;
  var m = _modeState().mode;
  return m === core.AUTO_MODE || (!!core.AI_MODE && m === core.AI_MODE);
}
// background の一括検索・個別の検索（axlx-switch-customer → underbar の中継）。受け口はここ1本
/**
 * 2026-11-11 竹内さん「普通モードにしているとき自動検索されないようにする」:
 *   ここも**モードを見ていなかった**（background の関所を抜けて届くと押してしまう）。
 *   受け口でも同じ関所を見る（二重の歯止め・片方の抜けで勝手に検索しない）。
 */
function _runSwitchCustomer(d) {
  // ★ 2.8.374: 一括の希望段。2 の時だけ第2希望の条件で入れる
  try { self._axlxBulkTierRank = d && Number(d.tierRank) === 2 ? 2 : 1; } catch (_) {}
  if (!_isAutoModeAllowed()) {
    console.warn("[popup] 通常／スタッフモードのため自動の検索をしません（switch-customer・自動モードかAIXを選ぶと動きます）");
    return Promise.resolve({ ok: false, reason: "guide_only" });
  }
  var _proceedSwitch = function () {
    return _openAndClickAutofill(d, { via: "switch-customer", waitCustomersMs: 5000, areaSource: "db", autoRun: true, dedupe: true, deadlineMs: SWITCH_CLICK_DEADLINE_MS });
  };
  // ★ 一連ロック: 今のお客さんの検索〜送付が終わるまで次客の自動切替検索を入れない
  //   ⚠ 完了直後の競合: background が storage を消した直後に次客 switch が来ると、
  //     メモリの _axPipelineJob だけ残って pipeline_busy になり次客に移れない（勇気さん実測）。
  //     → storage を正として再判定。空なら解除して続行。
  //   （switch-once 試験は芯だけ抜き出すため、一連ロック関数が無い時は関所を通す）
  var _blocks = (typeof _axPipelineBlocks === "function") ? _axPipelineBlocks : function () { return false; };
  if (!(d && d.customerId && _blocks(d.customerId))) {
    return _proceedSwitch();
  }
  var _sync = (typeof _axPipelineSyncFromStorage === "function")
    ? _axPipelineSyncFromStorage
    : function () { return Promise.resolve(null); };
  return _sync().then(function (job) {
    if (!job || String(job.customerId) === String(d.customerId)) {
      if (!job) console.log("[AX] 一連ロック: storage空のため解除 → 次客 switch 続行 id=" + d.customerId);
      return _proceedSwitch();
    }
    console.warn("[popup] 一連未完了のため switch-customer を拒否: 進行中=" + (job.name || job.customerId) + " / 次=" + d.customerId);
    return { ok: false, reason: "pipeline_busy", busyCustomerId: String(job.customerId) };
  });
}
// ==AXLX-SWITCH-CORE-END==

// ==AXLX-FOCUS-CORE-BEGIN==
// v2.5.86 2026-10-06 竹内「（会話の上の状態の帯を）広げたところに物件検索ボタンを出す。そうすると拡張ツール繰り上げられるようにする」
//   「スマホで押しても連携して拡張ツールのお客さんの一番上に繰り上がるようにする」
//   ・印（property_search_focus）は一覧の search_focus に乗って来る → renderList が一番上の「📌 会話から物件検索」に出す（search-focus.js）
//   ・スマホで押された印は、開いている popup が軽い取り直し（/api/property-search-focus・45秒ごと・見えている時だけ）で拾う
//   ・同じ PC で押した時: background が手元の印（axlx_search_focus_open）を置き、リアプロ／ITANDI のバーには focus-customer を送る
//     → ここでそのお客様を開く（検索は押さない＝案内モードのまま。▶案内 は人が押す）。言い直しの条件は LINE の受信で登録の条件に
//       入っている（P4・ブレイン）ので、開く前に1件を取り直して最新の条件で開く
var _focusLastKey = "";
var _focusMarksSig = "";
var FOCUS_SELECT_FRESH_MS = 15000; // 横のパネルが手元の印でお客様を開くのは、押してからこの時間の内だけ（古い印で勝手に開かない）
function _focusFind(id) {
  return (allCustomers || []).find(function (x) { return String(x.id) === String(id); }) || null;
}
/** 手元の印（サーバーの書き込みを待たずに一番上へ）。前より新しい時だけ置く。置いたら true */
function _applyLocalFocusMark(customerId, at) {
  if (!customerId || !at) return false;
  var c = _focusFind(customerId);
  if (!c) return false;
  var cur = c.search_focus ? Date.parse(c.search_focus.at) : NaN;
  if (Number.isFinite(cur) && cur >= Date.parse(at)) return false;
  c.search_focus = { at: at, by: (c.search_focus && c.search_focus.by) || null, device: "pc" };
  return true;
}
/** 会話画面から押されたお客様を開く（返り値 { ok, reason?, dup? }・検索は押さない） */
async function _focusCustomerFromApp(d) {
  d = d || {};
  if (!d.customerId) return { ok: false, reason: "no-customer" };
  var key = String(d.customerId) + "@" + String(d.at || "");
  if (key === _focusLastKey) return { ok: true, dup: true };
  var t0 = Date.now();
  while ((!allCustomers || !allCustomers.length || (typeof _customerListPartial !== "undefined" && _customerListPartial)) && Date.now() - t0 < 5000) {
    await new Promise(function (r) { setTimeout(r, 100); });
  }
  var c = _focusFind(d.customerId);
  if (!c) {
    try { c = await _ensureCustomerLoaded(d.customerId); } catch (_) { c = null; }
  }
  if (!c) return { ok: false, reason: "customer-not-found" };
  _focusLastKey = key;
  _applyLocalFocusMark(c.id, d.at);
  var keep = c.search_focus || null;
  var fresh = await fetchFreshCustomer(c.id);
  if (fresh) {
    syncFreshToCache(fresh);
    var got = c.search_focus ? Date.parse(c.search_focus.at) : NaN;
    if (keep && !(Number.isFinite(got) && got >= Date.parse(keep.at))) c.search_focus = keep;
  }
  openSiteView(c);
  try { filterCustomers(document.getElementById("search-input")?.value || ""); } catch (_) {}
  return { ok: true };
}
var _focusMissingTried = new Set();
/** スマホ・別の PC で押された印を拾う（軽い取り直し・変わった時だけ描き直す） */
async function _pollSearchFocus() {
  var SF = (typeof self !== "undefined" ? self : window).AxlxSearchFocus;
  if (!SF || !allCustomers || !allCustomers.length) return;
  if (typeof _customerListPartial !== "undefined" && _customerListPartial) return; // v2.5.87 仮の表示の間は全員を待つ
  try {
    var res = await fetch(API_BASE + "/api/property-search-focus", { cache: "no-store" });
    if (!res.ok) return;
    var j = await res.json();
    if (!j || !j.ok || !Array.isArray(j.marks)) return;
    var sig = SF.marksSig(j.marks);
    if (sig === _focusMarksSig) return;
    _focusMarksSig = sig;
    var m = SF.mergeMarks(allCustomers, j.marks);
    allCustomers = m.customers;
    if (selectedCustomer) {
      var s = _focusFind(selectedCustomer.id);
      if (s && s !== selectedCustomer) selectedCustomer.search_focus = s.search_focus || null;
    }
    // ★ 2.8.378 ①: 📌 の人が表示中の50人に居ない時は ?id= で取って足す（1回に5人まで・同じ人は2度取らない）
    if (m.missing.length) {
      var _todo = m.missing.filter(function (id) { return !_focusMissingTried.has(String(id)); }).slice(0, 5);
      for (var _i = 0; _i < _todo.length; _i++) {
        _focusMissingTried.add(String(_todo[_i]));
        try { await _ensureCustomerLoaded(_todo[_i]); } catch (_) {}
      }
      if (_todo.length) {
        var m2 = SF.mergeMarks(allCustomers, j.marks);
        allCustomers = m2.customers;
      }
    }
    _renderCustomersKeepScroll();
  } catch (_) { /* 取れない時は次の回 */ }
}
// ==AXLX-FOCUS-CORE-END==

// ==AXLX-FOCUS-CLOSING-BEGIN==
// v2.5.88 2026-10-07 竹内「それにする　設計知見と協力しておこなう」（AIX【物件を探す】→ 📌 会話から物件検索）:
//   印のお客様を開いた時、決め手の条件（closing-target・気に入った部屋＋「あと一つ」から作る次の物件の像）を
//   /api/property-search-focus?customer_id= で読み、一時調整の欄に「この回だけ」入れる（_applySearchOverrideToForm と同じ入れ方＝
//   input の出来事を出さない・履歴 tempAdj_{id} に保存しない・登録の条件は変えない）。設備は欄に無いので帯に出すだけ。
//   ・一覧に 📌 が出た時に先に読んでおく（▶案内 は openInstructions の直後に検索のボタンを押す＝その時に欄に入っている必要がある）
//   ・リアプロで検索すると印は効かなくなる（searched）が、同じお客様を続けて ITANDI で探す間（FOCUS_CLOSING_KEEP_MS）は同じ像を入れる
//   ・ウェブアプリの自動入力・AIXツールのメモの上書きの回（_adjRestoreSuppressed）は入れない（そちらの指示が優先・混ぜない）
var _focusClosingMemo = {}; // cid → { key, t, closing } | { key, pending }
var FOCUS_CLOSING_MEMO_MS = 10 * 60 * 1000;   // 同じ印の像を読み直さない間
var FOCUS_CLOSING_KEEP_MS = 3 * 60 * 60 * 1000; // 印が外れた後も同じお客様に像を入れる間（両サイトを続けて探す）
function _fetchFocusClosing(c) {
  var SF = (typeof self !== "undefined" ? self : window).AxlxSearchFocus;
  var key = SF && c ? SF.closingKey(c) : null;
  if (!key) return Promise.resolve(null);
  var cid = String(c.id);
  var m = _focusClosingMemo[cid];
  if (m && m.key === key && m.pending) return m.pending;
  if (m && m.key === key && !m.pending && Date.now() - m.t < FOCUS_CLOSING_MEMO_MS) return Promise.resolve(m.closing);
  var p = fetch(API_BASE + "/api/property-search-focus?customer_id=" + encodeURIComponent(cid), { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      var cl = (j && j.ok && j.closing) || null;
      _focusClosingMemo[cid] = { key: key, t: Date.now(), closing: cl };
      return cl;
    })
    .catch(function () { delete _focusClosingMemo[cid]; return null; });
  _focusClosingMemo[cid] = { key: key, pending: p };
  return p;
}
/** 一覧に 📌 が出た時に先に読む（多くても5人） */
function _prefetchFocusClosing(list) {
  (list || []).slice(0, 5).forEach(function (c) { try { _fetchFocusClosing(c); } catch (_) {} });
}
function _focusClosingNoteEl() {
  var el = document.getElementById("focus-closing-note");
  if (el) return el;
  var anchor = document.getElementById("adj-mode-indicator");
  if (!anchor || !anchor.parentNode) return null;
  el = document.createElement("div");
  el.id = "focus-closing-note";
  el.style.cssText = "display:none;margin:4px 0;padding:4px 8px;border-radius:6px;background:#fff7ed;color:#c2410c;font-size:11px;font-weight:600;line-height:1.4";
  anchor.parentNode.insertBefore(el, anchor.nextSibling);
  return el;
}
/** openInstructions の最後に呼ぶ。印（か直前の印）のお客様なら決め手の条件を欄に入れて帯に出す */
function _applyFocusClosing(siteKey) {
  var SF = (typeof self !== "undefined" ? self : window).AxlxSearchFocus;
  var SO = (typeof self !== "undefined" ? self : window).AxlxSearchOverride;
  var noteEl = _focusClosingNoteEl();
  if (noteEl) { noteEl.style.display = "none"; noteEl.textContent = ""; }
  var c = selectedCustomer;
  if (!SF || !SO || !c || _adjRestoreSuppressed) return;
  if (siteKey !== "realpro" && siteKey !== "itandi") return;
  var cid = String(c.id);
  var apply = function (cl) {
    if (!cl || !selectedCustomer || String(selectedCustomer.id) !== cid || selectedSite !== siteKey || _adjRestoreSuppressed) return;
    var ov = cl.search_override ? SO.sanitize(cl.search_override) : null;
    if (ov) _applySearchOverrideToForm(ov, null, selectedCustomer);
    var note = SF.closingNote(cl, SO.describe);
    var el = _focusClosingNoteEl();
    if (el && note) { el.textContent = note; el.style.display = "block"; }
    console.log("[AX] 📌 決め手の条件（この回だけ・保存しない）:", note || "-");
  };
  var m = _focusClosingMemo[cid];
  if (SF.closingKey(c)) {
    if (m && m.key === SF.closingKey(c) && !m.pending) { apply(m.closing); return; } // 先に読めていれば同期で入れる（▶案内 の押下に間に合う）
    _fetchFocusClosing(c).then(apply);
    return;
  }
  // 印は外れた（この後リアプロで検索した等）が、続けて別のサイトで探す間は同じ像
  if (m && !m.pending && m.closing && Date.now() - m.t < FOCUS_CLOSING_KEEP_MS) apply(m.closing);
}
// ==AXLX-FOCUS-CLOSING-END==

// 一時調整の上書きモードを判定: "ward" | "station" | null（null=顧客デフォルトで検索）
function computeTempAdjOverride() {
  const w = document.getElementById("adj-area-ward")?.value.trim()    || "";
  const s = document.getElementById("adj-area-station")?.value.trim() || "";
  if (!_adjLastEditedField) return null; // 手動編集なし → 従来どおり顧客条件
  if (_adjLastEditedField === "ward"    && w) return "ward";
  if (_adjLastEditedField === "station" && s) return "station";
  // 最後に編集した欄が空にされた → 値が残っている方を採用
  if (w && !s) return "ward";
  if (s && !w) return "station";
  return null;
}

// Feature 3: 「🏙️ 地域で検索中」(青) / 「🚉 駅で検索中」(緑) インジケーター更新
function updateAdjModeIndicator() {
  const el = document.getElementById("adj-mode-indicator");
  if (!el) return;
  const mode = computeTempAdjOverride();
  if (mode === "ward") {
    el.className = "adj-mode-indicator mode-ward";
    el.textContent = "🏙️ 地域で検索中（一時調整優先）";
    el.style.display = "inline-block";
  } else if (mode === "station") {
    el.className = "adj-mode-indicator mode-station";
    el.textContent = "🚉 駅で検索中（一時調整優先）";
    el.style.display = "inline-block";
  } else {
    el.style.display = "none"; // 一時調整が空 → 顧客デフォルト（表示なし）
  }
}

// 顧客別の一時調整履歴を localStorage から読む（キー: tempAdj_{customerId}）
function loadTempAdjHistory(cid) {
  if (!cid) return [];
  try {
    const raw = localStorage.getItem("tempAdj_" + cid);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) { return []; }
}

// 現在のフォーム値をスナップショットして履歴先頭に保存（最大3件・同一内容は重複排除）
function saveTempAdjSnapshot(cid) {
  if (!cid) return;
  const entry = {
    area:      document.getElementById("adj-area-ward")?.value.trim()    || "",
    station:   document.getElementById("adj-area-station")?.value.trim() || "",
    rent_min:  document.getElementById("adj-rent-min")?.value || "",
    rent_max:  document.getElementById("adj-rent-max")?.value || "",
    area_min:  document.getElementById("adj-area-min")?.value || "",
    area_max:  document.getElementById("adj-area-max")?.value || "",
    edited:    _adjLastEditedField,
    last_used: new Date().toISOString(),
    // v2.5.36: その時の登録の条件の鍵（登録の条件が変わったら、開いた時にこの調整を戻さない。temp-adj-base.js）
    base:      (self.AxlxTempAdjBase && selectedCustomer && String(selectedCustomer.id) === String(cid)) ? self.AxlxTempAdjBase.baseKey(selectedCustomer) : "",
  };
  const _same = (h) => h.area === entry.area && h.station === entry.station &&
    String(h.rent_min || "") === String(entry.rent_min) &&
    String(h.rent_max) === String(entry.rent_max) &&
    String(h.area_min) === String(entry.area_min) &&
    String(h.area_max) === String(entry.area_max);
  let hist = loadTempAdjHistory(cid);
  if (String(_adjDraftCustomerId) === String(cid) && hist.length > 0) {
    // 同一編集セッション内の連続入力 → 先頭エントリを更新（履歴を汚さない）
    hist = [entry].concat(hist.slice(1).filter((h) => !_same(h)));
  } else {
    hist = [entry].concat(hist.filter((h) => !_same(h)));
  }
  hist = hist.slice(0, 3);
  try { localStorage.setItem("tempAdj_" + cid, JSON.stringify(hist)); } catch (_) {}
  try { _pruneTempAdjKeys(); } catch (_) {}
  _adjDraftCustomerId = cid;
  renderTempAdjChips(cid);
}

/**
 * ★ 2.8.378 ⑥: tempAdj_<お客様id> は消える時が無く増え続けていた。100人分を超えたら、最後に使った（先頭の last_used）が古い順に消す。
 */
const TEMP_ADJ_MAX_KEYS = 100;
function _pruneTempAdjKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("tempAdj_") === 0) keys.push(k);
  }
  if (keys.length <= TEMP_ADJ_MAX_KEYS) return 0;
  const rows = keys.map((k) => {
    let at = 0;
    try {
      const arr = JSON.parse(localStorage.getItem(k) || "[]");
      const t = Array.isArray(arr) && arr[0] ? Date.parse(arr[0].last_used) : NaN;
      at = Number.isFinite(t) ? t : 0;
    } catch (_) {}
    return { k, at };
  });
  rows.sort((a, b) => a.at - b.at);
  const drop = rows.slice(0, rows.length - TEMP_ADJ_MAX_KEYS);
  drop.forEach((r) => { try { localStorage.removeItem(r.k); } catch (_) {} });
  return drop.length;
}

// ── 通勤の候補の駅（2026-09-25 竹内「梅田駅まで電車で一本の場合…沿線を全て理解…何分以内で通える駅かも分かる」）──
// 路線のつながり: osaka-transit.js（self.AxlxOsakaTransit・サーバーと同じデータと関数の自動生成）
// 候補の組み立てと画面: commute-candidates.js（self.AxlxCommuteCandidates）
// 押した時だけ「駅」欄に入れて input の出来事を出す（手で入れた時と同じ＝一時調整優先・履歴の保存）。
// サイトごとの駅名・路線名は、ここから先の既存の対応表（STATION_LINE_MAP → 各サイトの表）がする。
function renderCommuteCandidates(c) {
  const box = document.getElementById("commute-candidates");
  if (!box) return;
  const T = (typeof self !== "undefined" && self.AxlxOsakaTransit) || null;
  const CC = (typeof self !== "undefined" && self.AxlxCommuteCandidates) || null;
  if (!T || !CC || !c) { box.style.display = "none"; box.innerHTML = ""; return; }
  try {
    const extLinesOf = (w) => {
      if (STATION_LINE_MAP[w]) return STATION_LINE_MAP[w];
      const learned = LEARNED_STATION_MAP[w]?.realpro_lines;
      if (learned && learned.length) return learned;
      if (_dbStationRouteMap && _dbStationRouteMap[w]) {
        const v = _dbStationRouteMap[w];
        return Array.isArray(v) ? v : (v.realpro_lines || []);
      }
      return null;
    };
    const res = CC.render(box, T, c, {
      extLinesOf,
      onAdd: (names, label) => {
        const stEl = document.getElementById("adj-area-station");
        if (!stEl) return;
        const before = stEl.value;
        stEl.value = CC.mergeStationField(before, names);
        stEl.dispatchEvent(new Event("input", { bubbles: true }));
        const n = stEl.value.split("・").filter(Boolean).length;
        const note = box.querySelector(".cc-note");
        if (note) note.textContent = `🚉 ${label} の駅を入れました（駅欄は ${n}駅）。この後「自動入力」で検索します。`;
        console.log("[AX] 通勤の候補の駅を駅欄に追加:", label, names.length, "駅", names);
      },
    });
    if (res && res.blocks.length) console.log("[AX] 通勤の候補:", res.blocks.map(b => b.title + " " + b.extCount + "駅").join(" / "));
  } catch (e) {
    console.warn("[AX] 通勤の候補の表示に失敗（検索には影響なし）:", e);
    box.style.display = "none";
  }
}

// ── 通勤の到達時間で駅を選ぶ（2026-09-29 v2.5.39 竹内「梅田まで電車で30分等の時、梅田駅の沿線は選択されるが、梅田駅に30分の駅が選択される場面が抜かれてしまっている」）──
// 決め方: commute-reach.js（self.AxlxCommuteReach・app/lib/commute-reach-core.ts の変換）。路線のつながりは osaka-transit.js。
//   通勤の列（commute_station・commute_minutes）と希望エリアの文（「梅田まで電車で30分」）から、目的の駅に N 分以内（乗り換え1回まで）で着く駅を
//   拡張の辞書の駅名で出す → リアプロ（駅＋その駅の沿線）・itandi（駅＋路線）・レインズ（沿線×駅の範囲）の既存の入力に渡す。サイトの表記はここで作らない。
//   手で駅を入れた時（一時調整の駅欄）はスタッフの指定を優先して広げない。到達時間が読めない時は null（旧の transitRe の展開が今まで通り動く）。
function _extLinesOfForReach(w) {
  if (STATION_LINE_MAP[w]) return STATION_LINE_MAP[w];
  const learned = LEARNED_STATION_MAP[w]?.realpro_lines;
  if (learned && learned.length) return learned;
  if (_dbStationRouteMap && _dbStationRouteMap[w]) {
    const v = _dbStationRouteMap[w];
    return Array.isArray(v) ? v : (v.realpro_lines || []);
  }
  return null;
}
function planCommuteReachFor(c, areaText, manualStation) {
  const T = (typeof self !== "undefined" && self.AxlxOsakaTransit) || null;
  const R = (typeof self !== "undefined" && self.AxlxCommuteReach) || null;
  if (!T || !R || !c || manualStation) return null;
  try {
    const plan = R.planCommuteReach(
      { commute_station: c.commute_station || null, commute_minutes: c.commute_minutes || null, desired_area: areaText || "" },
      T,
      { extLinesOf: _extLinesOfForReach, lineOrderOf: (l) => LINE_STATION_ORDER[l] || LEARNED_LINE_ORDER[l] || [] },
    );
    if (!plan) return null;
    return { plan, audit: R.reachAudit(plan), summary: R.reachSummary(plan) };
  } catch (e) {
    console.warn("[AX] 通勤の到達時間の読み取りに失敗（旧の展開で続行）:", e);
    return null;
  }
}

// 履歴チップ（直近3件）を地域/駅フィールド下に描画。クリックで再適用
function renderTempAdjChips(cid) {
  const box = document.getElementById("adj-history-chips");
  if (!box) return;
  const hist = cid ? loadTempAdjHistory(cid) : [];
  if (hist.length === 0) { box.style.display = "none"; box.innerHTML = ""; return; }
  box.innerHTML = hist.map((e, i) => {
    const parts = [];
    if (e.area)     parts.push("🏙️" + e.area);
    if (e.station)  parts.push("🚉" + e.station);
    // 賃料は「6万〜11万」/「6万〜」/「11万」（下限なしは従来どおり上限のみ）
    const _man = (v) => (Math.round(Number(v) / 1000) / 10) + "万";
    if (e.rent_min || e.rent_max) parts.push((e.rent_min ? _man(e.rent_min) + "〜" : "") + (e.rent_max ? _man(e.rent_max) : ""));
    if (e.area_min) parts.push(e.area_min + "㎡~");
    if (e.area_max) parts.push("~" + e.area_max + "㎡");
    const label = parts.join(" ") || "(空)";
    const dateStr = e.last_used ? e.last_used.split("T")[0].slice(5).replace("-", "/") : "";
    return '<button type="button" class="adj-history-chip" data-idx="' + i + '" title="' + esc(label) + '">' +
      esc(label.length > 24 ? label.slice(0, 24) + "…" : label) +
      (dateStr ? ' <span class="adj-chip-date">' + dateStr + "</span>" : "") +
      "</button>";
  }).join("");
  box.style.display = "flex";
  box.querySelectorAll(".adj-history-chip").forEach((btn) => {
    btn.onclick = () => {
      const e = hist[Number(btn.dataset.idx)];
      if (e) { applyTempAdjEntry(e); }
    };
  });
}

// 履歴エントリをフォームに適用（チップクリック・顧客選択時の復元で使用）
function applyTempAdjEntry(e) {
  const wardEl = document.getElementById("adj-area-ward");
  const stEl   = document.getElementById("adj-area-station");
  if (wardEl) wardEl.value = e.area || "";
  if (stEl)   stEl.value   = e.station || "";
  const hid = document.getElementById("adj-area");
  if (hid && (e.area || e.station)) hid.value = [e.station, e.area].filter(Boolean).join("・");
  // 下限導入前（v2.5.5以前）の履歴は rent_min を持たない → 触らず DB 値のまま
  const rentMinEl = document.getElementById("adj-rent-min");
  if (rentMinEl && e.rent_min !== undefined) rentMinEl.value = e.rent_min;
  const rentEl = document.getElementById("adj-rent-max");
  if (rentEl && e.rent_max !== undefined) rentEl.value = e.rent_max;
  const minEl = document.getElementById("adj-area-min");
  if (minEl && e.area_min !== undefined) minEl.value = e.area_min;
  const maxEl = document.getElementById("adj-area-max");
  if (maxEl && e.area_max !== undefined) maxEl.value = e.area_max;
  _adjLastEditedField = e.edited ||
    (e.area && !e.station ? "ward" : e.station && !e.area ? "station" : null);
  _adjDirty = true;
  updateAdjModeIndicator();
}

// 顧客選択時: 前回の一時調整を復元 + チップ描画 + インジケーター更新
// preloadAdjForm（DB値セット）の後に呼ぶこと
function restoreTempAdj(c) {
  _adjLastEditedField = null;
  _adjDirty = false;
  const cid = c && c.id;
  const hist = cid ? loadTempAdjHistory(cid) : [];
  // v2.5.36 2026-09-27 竹内（未桜さん: 登録の条件を大国町に直したのに前の一時調整〈九条・大正・8万〉で検索していた）
  //   「一時調整じゃなくて、そもそもの条件を修正する」: 登録の条件が一時調整を保存した時から変わっていたら戻さない（チップは残る）。
  //   base の無い古い履歴も戻さない（いつの条件の上の調整か分からない）。自動の一括（AIX・自動便）もこの判定を通る
  const _TAB = (typeof self !== "undefined" && self.AxlxTempAdjBase) || null;
  const _canRestore = hist.length > 0 && (_TAB ? _TAB.shouldRestore(hist[0], c) : true);
  if (hist.length > 0 && !_adjRestoreSuppressed && !_canRestore) {
    console.log("[AX] 保存した一時調整は戻しません（登録の条件が変わった・または古い履歴）。登録の条件で検索します。チップを押せば使えます:", cid);
  }
  if (_canRestore && !_adjRestoreSuppressed) {
    applyTempAdjEntry(hist[0]);
    _adjDirty = false; // 復元直後は未編集扱い（検索実行時の再保存はチップ再適用/手動編集時のみ）
  }
  renderTempAdjChips(cid);
  updateAdjModeIndicator();
}

// 一時調整フィールドの oninput ハンドラ登録（起動時に1回だけ実行）
function initTempAdjHandlers() {
  function scheduleSave() {
    _adjDirty = true;
    clearTimeout(_adjSaveTimer);
    _adjSaveTimer = setTimeout(() => {
      if (selectedCustomer && selectedCustomer.id) saveTempAdjSnapshot(selectedCustomer.id);
    }, 800);
  }
  const wardEl = document.getElementById("adj-area-ward");
  const stEl   = document.getElementById("adj-area-station");
  if (wardEl) wardEl.addEventListener("input", () => {
    _adjLastEditedField = "ward";
    updateAdjModeIndicator();
    scheduleSave();
  });
  if (stEl) stEl.addEventListener("input", () => {
    _adjLastEditedField = "station";
    updateAdjModeIndicator();
    scheduleSave();
  });
  ["adj-rent-min", "adj-rent-max", "adj-area-min", "adj-area-max"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", scheduleSave);
  });
}
initTempAdjHandlers();

// ── 2026-09-27 AIXツールのメモの検索の指示（web_brain の payload.search_override）をその回だけ一時調整の欄に入れる ──
// 竹内「『大正駅で検索する』なら駅は大正駅だけで検索、『1LDKで検索する』なら1LDKで検索。これは拡張ツールの一時調整の部分で合わせる形」
// 決まり（拡張の5大バグの型を避ける）:
//   ・欄には値を入れるだけ（input の出来事を出さない＝履歴 tempAdj_{id} に保存しない・_adjDirty も立てない・保存待ちのタイマーも消す）
//   ・保存済みの一時調整の復元（restoreTempAdj）はこの回だけ止める＝書かれていない条件はお客様の登録の条件のまま
//   ・駅／地域の軸はボタンの click（トグル）を重ねず、currentAreaMode と _adjLastEditedField に直接入れる
//   ・欄の値は自動入力のボタンを押した瞬間（onclick の同期の所）に読まれる → 押した後、2分で登録の条件へ戻す（同じお客様を開いている時だけ）。
//     戻すまでの間は fetchFreshCustomer の読み直しで欄と軸を戻さない（検索の途中で軸が変わらないように）
let _searchOverrideHold = null; // { cid, until, timer }

// ── 2026-09-27 自動便（auto_schedule）の指定をこの回だけ欄とボタンに載せる（chrome-extension/auto-run.js optsFromPayload）──
// 竹内「ITANDI もおねがい」（午後の便＝本日の更新日付・更新順・1ページ を ITANDI にも）。
//   ・更新日は午後の便だけ上書き（rp_update_days）。欄に値を入れるだけ（change を出さない＝お客様の rp_update_days に書かない）。
//     押した瞬間（onclick の同期の所）に読まれるので、押した直後に元の値へ戻す（_restoreAutoRun）
//   ・並び・ページ数はボタンの dataset で onclick に渡す（押した直後に消す）
function _applyAutoRunToForm(btn, ar) {
  if (!btn || !ar || typeof ar !== "object") return null;
  const undo = { btn, prevDays: null, daysEl: null };
  // 2026-09-29 v2.5.41 更新日の計画（前回の検索から空いた時間を覆う所まで広げた値）は自動便でも web_brain でも入れる。
  //   rp_update_days_none＝14日でも覆えない→「指定なし」（広い側・漏れない）
  if (ar.rp_update_days || ar.rp_update_days_none) {
    const el = document.getElementById("adj-update-days");
    if (el) { undo.daysEl = el; undo.prevDays = el.value; el.value = ar.rp_update_days ? String(ar.rp_update_days) : ""; }
  }
  if (ar.sort) btn.dataset.auto_sort = String(ar.sort);
  if (ar.max_pages) btn.dataset.auto_max_pages = String(ar.max_pages);
  console.log("[AX] 自動便の指定（この回だけ）: 更新日=" + (ar.rp_update_days || "お客様の値") + " 並び=" + (ar.sort || "-") + " ページ=" + (ar.max_pages || "-"));
  return undo;
}
function _restoreAutoRun(undo) {
  if (!undo) return;
  delete undo.btn.dataset.auto_sort;
  delete undo.btn.dataset.auto_max_pages;
  if (undo.daysEl) undo.daysEl.value = undo.prevDays;
}
function _searchOverrideHeld(cid) {
  return !!(_searchOverrideHold && cid != null && String(_searchOverrideHold.cid) === String(cid) && Date.now() < _searchOverrideHold.until);
}
function _applySearchOverrideToForm(ov, pass, c) {
  const SO = (typeof self !== "undefined" && self.AxlxSearchOverride) || null;
  if (!SO || !ov || !c) return false;
  const val = (id) => document.getElementById(id)?.value || "";
  const v = SO.formValues(ov, { station: val("adj-area-station"), ward: val("adj-area-ward") }, (pass === "ward" || pass === "station") ? pass : null);
  const set = (id, x) => { const el = document.getElementById(id); if (el && x !== undefined) el.value = x; };
  clearTimeout(_adjSaveTimer);
  _adjDirty = false;
  set("adj-area-station", v.station);
  set("adj-area-ward", v.ward);
  if (v.station !== undefined || v.ward !== undefined) set("adj-area", [v.station, v.ward].filter(Boolean).join("・"));
  set("adj-floor", v.floor);
  set("adj-rent-max", v.rent_max);
  set("adj-rent-min", v.rent_min);
  set("adj-walk", v.walk);
  set("adj-age", v.age);
  set("adj-area-min", v.area_min);
  set("adj-area-max", v.area_max);
  if (v.pet) { const pe = document.getElementById("adj-pet"); if (pe) pe.checked = true; }
  if (v.edited === "station" || v.edited === "ward") {
    _adjLastEditedField = v.edited;
    currentAreaMode = v.edited;
    _areaModeSource = "user"; // 自動の補正（③/③-pre/⑤）をしない＝指示どおりの軸
    document.getElementById("btn-mode-station")?.classList.toggle("active", v.edited === "station");
    document.getElementById("btn-mode-ward")?.classList.toggle("active", v.edited === "ward");
  } else if (v.station !== undefined || v.ward !== undefined) {
    _adjLastEditedField = null; // 駅と地域の両方（登録の軸に任せる）
  }
  if (_searchOverrideHold && _searchOverrideHold.timer) clearTimeout(_searchOverrideHold.timer);
  _searchOverrideHold = { cid: c.id, until: Date.now() + 120000, timer: null };
  console.log("[AX] AIXツールのメモの一時調整（この回だけ・保存しない）:", SO.describe(ov), "pass=", pass || "-");
  return true;
}
function _afterSearchOverrideClick(ov) {
  const SO = (typeof self !== "undefined" && self.AxlxSearchOverride) || null;
  const el = document.getElementById("adj-mode-indicator");
  if (el && SO) {
    el.className = "adj-mode-indicator mode-station";
    el.textContent = "🔍 AIXツールの指示（この回だけ）: " + SO.describe(ov);
    el.style.display = "inline-block";
  }
  if (!_searchOverrideHold) return;
  const hold = _searchOverrideHold;
  hold.timer = setTimeout(function () { _restoreAdjAfterSearchOverride(hold.cid); }, Math.max(0, hold.until - Date.now()));
}
function _restoreAdjAfterSearchOverride(cid) {
  if (!_searchOverrideHold || String(_searchOverrideHold.cid) !== String(cid)) return;
  _searchOverrideHold = null;
  if (!selectedCustomer || String(selectedCustomer.id) !== String(cid)) return; // 別のお客様を開いている＝開いた時に作り直し済み
  preloadAdjForm(selectedCustomer);
  restoreTempAdj(selectedCustomer);
  if (selectedSite) setupAreaModeSelector(selectedCustomer, selectedSite);
  console.log("[AX] 一時調整の欄をお客様の条件に戻しました（AIXツールの指示の回が終わった）");
}

// ── 未登録地名ヘルパー（博士連携: 駅でも地名マップにもないトークンを検出） ──────
// ※ トップレベル定義必須: deleteLearnedToken / correctLearnedToken（トップレベル関数）から
//    呼ばれるため、openInstructions 内に置くと strict mode で ReferenceError になる
function computeUnknownTokens(areaStr) {
  if (!areaStr) return [];
  return parseAreaTokens(areaStr)
    .filter(t => t.length >= 2 && !/^[0-9０-９]/.test(t))
    .filter(t =>
      !STATION_LINE_MAP[t] &&
      !STATION_LINE_MAP[t.replace(/[町村]$/, "")] &&
      !NEIGHBORHOOD_WARD_MAP[t] &&
      !MULTI_WARD_MAP[t] &&          // 広域地名（北摂等）はAI解決不要
      !LEARNED_WARD_MAP[t] &&        // AI学習済みマップも参照
      !WARD_CODE_MAP[t] &&
      !WARD_CODE_MAP[t + "市"] &&    // 市サフィックス補完（「富田林」→富田林市）はAI解決不要
      !(t.endsWith("線") && lineNameToRouteId(t)) &&  // 既知路線名はAI解決不要（「御堂筋線」が駅として誤学習される汚染ループの遮断）
      !resolveWardLoose(t) &&  // resolveWardLooseで解決できる区名+駅名連結（「鶴見区横堤」等）はAI不要
      !resolveStation(t)
    );
}
function showUnknownWarn(tokens) {
  const el = document.getElementById("unknown-warn");
  if (!el) return;
  if (!tokens || !tokens.length) { el.style.display = "none"; return; }

  // 路線プレフィックス解決を試みる（例: JR高槻 → 高槻）
  const analyzed = tokens.map(t => ({ original: t, suggestion: resolveWithLinePrefixes(t) }));
  const hasResolvable = analyzed.some(r => r.suggestion);

  let html = "⚠️ 未登録地名: <b>" + tokens.map(t => esc(t)).join("・") + "</b>";
  if (hasResolvable) {
    const hints = analyzed.filter(r => r.suggestion)
      .map(r => esc(r.original) + "→<b>" + esc(r.suggestion.resolved) + "</b>("
        + (r.suggestion.type === "station" ? "駅" : "地域") + ")");
    html += "<br>🔄 解決候補: " + hints.join("、")
      + ' <button id="unknown-resolve-btn" style="margin-left:6px;padding:2px 8px;'
      + 'font-size:11px;background:#1a73e8;color:white;border:none;border-radius:4px;cursor:pointer">✓ 反映する</button>';
  } else {
    html += '<br>🤖 Web検索で自動解決中... <span id="ai-resolve-status"></span>';
  }
  el.style.display = "block";
  el.innerHTML = html;

  // 解決候補がない場合はAI+Web検索で自動解決を依頼
  if (!hasResolvable) {
    const unresolvedTokens = analyzed.filter(r => !r.suggestion).map(r => r.original);
    resolveUnknownTokensWithAI(unresolvedTokens, () => {
      // 解決後: 結果をチェックして「間違い？」ボタンを表示
      if (selectedCustomer && selectedSite) {
        const adjAreaEl = document.getElementById("adj-area-station") || document.getElementById("adj-area");
        const areaVal = adjAreaEl ? adjAreaEl.value : (selectedCustomer.desired_area || selectedCustomer.area || "");
        const stillUnknown = computeUnknownTokens(areaVal);
        if (stillUnknown.length === 0) {
          // 全解決 → 解決結果と「間違い？」ボタンを表示
          const resolved = unresolvedTokens.map(t => {
            const w = LEARNED_WARD_MAP[t] || LEARNED_STATION_MAP[t]?.ward;
            const type = LEARNED_STATION_MAP[t] ? "駅" : "地名";
            return w ? `<span style="color:#1a73e8;font-weight:bold">${esc(t)}→${esc(w)}(${type})</span>
              <button class="learned-token-del" data-token="${esc(t)}" data-type="${LEARNED_STATION_MAP[t] ? 'station' : 'region'}"
                style="margin-left:4px;font-size:10px;padding:1px 5px;background:#f44336;color:white;border:none;border-radius:3px;cursor:pointer">✗ 間違い</button>` : esc(t);
          }).join("　");
          el.innerHTML = `✅ 自動解決: ${resolved}`;
          el.querySelectorAll(".learned-token-del").forEach(btn => {
            // ✗押下 → 即削除ではなく正解入力フォームを表示（正解をDBに学習させる）
            btn.addEventListener("click", () => showCorrectionForm(el, btn.dataset.token, btn.dataset.type));
          });
        } else {
          showUnknownWarn(stillUnknown);
        }
        renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
      }
    });
  }

  if (hasResolvable) {
    const btn = document.getElementById("unknown-resolve-btn");
    if (btn) {
      btn.onclick = () => {
        const adjAreaEl = document.getElementById("adj-area-station") || document.getElementById("adj-area");
        let areaVal = adjAreaEl.value;
        analyzed.forEach(r => {
          if (r.suggestion) {
            // 元トークンを解決済み名で置換
            areaVal = areaVal.replace(
              new RegExp(r.original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
              r.suggestion.resolved
            );
          }
        });
        adjAreaEl.value = areaVal;
        showUnknownWarn(computeUnknownTokens(areaVal));
        renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
      };
    }
  }
}

function openInstructions(siteKey) {
  // webappからは "realnetpro" で来るが SITE_CONFIG のキーは "realpro"
  if (siteKey === "realnetpro") siteKey = "realpro";
  selectedSite = siteKey;
  _freshPreloadPromise = null; // 前に開いた時の読み直しを待たない（下の3サイトの所で置き直す）
  try { refreshWideGlow(); } catch (_) {}
  const cfg = SITE_CONFIG[siteKey];

  document.getElementById("instr-title").textContent = cfg.icon + " " + cfg.name;
  syncModeButtons();
  renderInstrSteps(siteKey);
  updateTransferUI();

  // 他サイトへのクロスサイトボタン
  const crossBar = document.getElementById("cross-site-bar");
  if (crossBar) {
    const others = Object.entries(SITE_CONFIG).filter(([k]) => k !== siteKey);
    crossBar.innerHTML = others.map(([k, c]) =>
      `<button class="copy-all-btn" data-site="${k}" style="flex:1;background:#f5f5f5;color:#555;font-size:11px;padding:6px 4px">${c.icon} ${c.name}でも探す</button>`
    ).join("");
    crossBar.style.display = "flex";
    crossBar.querySelectorAll("button[data-site]").forEach(btn => {
      btn.addEventListener("click", () => openInstructions(btn.dataset.site));
    });
  }

  // 自動入力ボタン＋一時調整フォーム（リアプロ＋アンダーバーモードのみ）
  const autofillBtn = document.getElementById("autofill-btn");
  const adjForm     = document.getElementById("adj-form");

  if (siteKey === "itandi") {
    adjForm.style.display = "block";
    // v2.5.34: 更新日の欄を ITANDI でも見せる（ここの日数を「募集条件更新 N日以内」に入れる・手で変えるとリアプロと同じく DB に書く）
    const updateDaysRowIt = document.getElementById("adj-update-days-row");
    if (updateDaysRowIt) updateDaysRowIt.style.display = "flex";
    preloadAdjForm(selectedCustomer);
    wireAdjSaveBtn(selectedCustomer);
    setupAreaModeSelector(selectedCustomer, "itandi");
    const _supAtOpen_it = _adjRestoreSuppressed;
    _freshPreloadPromise = fetchFreshCustomer(selectedCustomer?.id).then(fresh => {
      if (!fresh) return;
      syncFreshToCache(fresh);
      _applyBulkTierToSelected();
      if (_searchOverrideHeld(fresh.id)) return; // AIXツールの指示の回（欄と軸を戻さない）
      _withRestoreSuppressed(_supAtOpen_it, () => {
        preloadAdjForm(selectedCustomer);
        wireAdjSaveBtn(selectedCustomer);
        setupAreaModeSelector(selectedCustomer, "itandi");
        // AIX／スタッフとも条件画面はボタン待ち案内（押してから検索）
        const _itBtn = document.getElementById("autofill-btn");
        if ((_aiCustomerModeOn || _staffModeOn) && _itBtn) _maybeAiCustomerAutoSearch(_itBtn, selectedCustomer, "itandi");
      });
    });
    autofillBtn.style.display = "block";
    autofillBtn.textContent = "🔍 itandiで自動検索";
    autofillBtn.className = "autofill-btn";
    // ボタン表示と同時に未登録地名チェック（クリック前に気づける）
    showUnknownWarn(computeUnknownTokens(selectedCustomer.desired_area || selectedCustomer.area || ""));

    // v2.5.48 実行中の印: 走っている間の2回目は受けない（リアプロは disabled で止まるが ITANDI には歯止めが無かった）。
    //   終わり・例外で必ず外す（finally）。万一戻らない時のため 60秒より古い印は無効
    autofillBtn.onclick = async () => {
      if (_itandiFillRunningAt && Date.now() - _itandiFillRunningAt < 60000) {
        console.log("[popup] itandi の自動入力は実行中 → 2回目は受けない");
        _clickAuditCtx(autofillBtn);
        return;
      }
      // ⚠ 押す側は click() から戻った直後に印・点検の文脈・更新日の欄を戻す → 最初の await より前に写し取る
      const _auditCtx_it = _clickAuditCtx(autofillBtn);
      try {
        if (_auditCtx_it && Number(_auditCtx_it.tierRank) === 2) self._axlxBulkTierRank = 2;
        else if (!autofillBtn.dataset.automated) self._axlxBulkTierRank = 1;
      } catch (_) {}
      const _btnSnap_it = {
        automated: !!autofillBtn.dataset.automated,
        auto_send_all: !!autofillBtn.dataset.auto_send_all,
        area_mode_locked: autofillBtn.dataset.area_mode_locked || null,
        auto_sort: autofillBtn.dataset.auto_sort || null,
        auto_max_pages: Number(autofillBtn.dataset.auto_max_pages) || null,
        update_days: document.getElementById("adj-update-days")?.value || "",
      };
      _itandiFillRunningAt = Date.now();
      try {
        await new Promise(function (r) { _axLearnRefreshBeforeAutofill(r); });
        await _itandiAutofillRun(_auditCtx_it, _btnSnap_it);
      } finally { _itandiFillRunningAt = 0; }
    };
    const _itandiAutofillRun = async (_auditCtx_it, _btnSnap_it) => {
      // 2026-10-01 竹内「ITANDIも画面表示光らせるようにする。検索の画面の入力は手動でそれ以外は今まで通りに」:
      //   案内モード（guideMode・既定オン）の間も条件は今まで通りここで組み立てて送る（広げての家賃・築年数＋5年・隣の駅も同じ）。
      //   受け取った itandi-page-script.js が案内モードなら入力せずに案内（itandi-guide.js）へ渡す＝入力と検索はスタッフ
      const _gmIt = await new Promise((res) => { try { chrome.storage.local.get(["guideMode"], (r) => res(r && r.guideMode)); } catch (_) { res(undefined); } });
      // v2.5.77 竹内「常に自動モードではなくて、光って選択するモードとする」: 案内モードは常に ON（古い OFF の値は使わない）
      // 2026-11-10 v2.5.94: 自動モード（通常／スタッフ／自動 の「自動」）を選んでいる時は案内を OFF にして拡張が入力する（昔の自動と同じ）
      const _guideIt = _isAutoModeNow() ? false : ((self.AxlxModeCore && self.AxlxModeCore.GUIDE_ONLY) ? true : _gmIt !== false);
      const _snapIt = _btnSnap_it || {};
      const isAutomated_itandi = !!_snapIt.automated;
      const isAutoSendAll_itandi = !!_snapIt.auto_send_all;
      const _lockedMode_itandi = _snapIt.area_mode_locked || null;
      // 2026-09-27 自動便の指定（background → switch-customer の autoRun → _applyAutoRunToForm）。押した時に写し取った値
      const _autoSort_it = _snapIt.auto_sort || null;
      if (typeof _ensureBulkTierReady === "function") await _ensureBulkTierReady();
      let c = selectedCustomer;
      // 2026-11-16 竹内「最大3／新着は5」: 自動便の指定が無ければ未送付＝新着→5
      const _autoMaxPages_it = (function () {
        var fromBtn = Number(_snapIt.auto_max_pages) || null;
        if (fromBtn) return fromBtn;
        var AR = (typeof self !== "undefined" && self.AxlxAutoRun) || null;
        if (AR && AR.resolveMaxPages && c) {
          return AR.resolveMaxPages(null, { knownCustomer: true, last_property_sent_at: c.last_property_sent_at || null });
        }
        return null;
      })();
      const _adjWard_it    = document.getElementById("adj-area-ward")?.value.trim()    || "";
      const _adjStation_it = document.getElementById("adj-area-station")?.value.trim() || "";
      const adjArea      = [_adjStation_it, _adjWard_it].filter(Boolean).join("・")
                        || document.getElementById("adj-area")?.value.trim() || "";
      const adjRentMax   = document.getElementById("adj-rent-max").value;
      const adjAreaMin   = document.getElementById("adj-area-min").value;
      const adjAreaMax   = document.getElementById("adj-area-max").value;
      const adjWalk      = document.getElementById("adj-walk").value;
      const adjAge       = document.getElementById("adj-age").value;
      const adjFloor     = document.getElementById("adj-floor").value.trim();
      const adjStructure = document.getElementById("adj-structure").value.trim();
      const adjPet       = document.getElementById("adj-pet").checked;
      // v2.5.34 竹内「リアプロはボタンで選択やけど ITANDI は入力となる（更新日）」: リアプロと同じ更新日の欄（preloadAdjForm が入れる）の日数を
      //   ITANDI の「募集条件更新 N日以内」に打つ（itandi-page-script.js）。「指定なし」は null＝欄を空のまま
      const adjUpdateDaysIt = _btnSnap_it ? String(_snapIt.update_days || "") : (document.getElementById("adj-update-days")?.value || "");
      const rawArea = (adjArea || c.desired_area || c.area || "").trim();

      // ブレイン経由: resolve-area + 送付履歴 + 除外リストを1本で取得
      const apiData = c.id
        ? await fetchBrainSearchParams(c.id, rawArea)
        : await resolveAreaWithAPI(rawArea, "auto", c.id);
      if (apiData?.suggested_walk_minutes && !c.walk_minutes) {
        c = { ...c, walk_minutes: apiData.suggested_walk_minutes };
      }

      // 自動判定モードの場合のみ: API結果でモードを補正（手動クリック済みは無視）
      if (_areaModeSource === "auto" && apiData?.realpro) {
        const _hasApiSt = (apiData.realpro.station_names?.length > 0) || (apiData.realpro.route_ids?.length > 0);
        const _hasApiWd = (apiData.realpro.city_codes?.length > 0);
        if (_hasApiSt && !_hasApiWd && currentAreaMode !== "station") {
          currentAreaMode = "station";
          document.getElementById("btn-mode-station")?.classList.add("active");
          document.getElementById("btn-mode-ward")?.classList.remove("active");
        } else if (_hasApiWd && !_hasApiSt && currentAreaMode !== "ward") {
          currentAreaMode = "ward";
          document.getElementById("btn-mode-ward")?.classList.add("active");
          document.getElementById("btn-mode-station")?.classList.remove("active");
        }
      }
      // ローカル補正: STATION_LINE_MAPに一致する既知駅があれば駅モードへ自動切替
      // （既知駅はAPIを呼ばないためAPIによるモード補正が動かない問題を解消する）
      // v2.5.76: 市・区で終わる語（守口市・吹田市…）は駅名と同じでも地域（area-token.js）＝この補正に使わない
      if (_areaModeSource === "auto" && currentAreaMode !== "station") {
        const _localToks = parseAreaTokens(rawArea).filter(t => _axStationOk(t, rawArea));
        const _hasKnownStation = _localToks.some(t => {
          const s = t.replace(/[町村]$/, "");
          return !!(STATION_LINE_MAP[t] || STATION_LINE_MAP[s] ||
                    LEARNED_STATION_MAP[t]?.realpro_lines?.length > 0);
        });
        if (_hasKnownStation) {
          currentAreaMode = "station";
          document.getElementById("btn-mode-station")?.classList.add("active");
          document.getElementById("btn-mode-ward")?.classList.remove("active");
        }
      }

      // 複数駅・複数地域対応（「第一希望:〇〇」「第二希望:〇〇」などのプレフィックスも除去）
      const tokens = parseAreaTokens(rawArea);

      const matchedStations = [];  // STATION_LINE_MAPにマッチした駅名
      const allRpLines = [];       // リアプロ内部路線名（重複なし）

      // ボタン押下が絶対ルール: 駅モードなら全トークンを駅マッチ / 地域モードならスキップ
      if (currentAreaMode === "station") {
        tokens.forEach(token => {
          if (!_axStationOk(token, rawArea)) return; // v2.5.76: 市・区の語は駅にしない（「〇〇駅」・路線名つき・手直しは駅）
          let lines = STATION_LINE_MAP[token];
          let key = token;
          if (!lines) {
            const stripped = token.replace(/[町村]$/, "");
            if (stripped !== token && STATION_LINE_MAP[stripped]) {
              lines = STATION_LINE_MAP[stripped]; key = stripped;
            }
          }
          // 路線プレフィックス解決（「JR高槻」→「高槻」など）
          if (!lines) {
            const prefixResult = resolveWithLinePrefixes(token);
            if (prefixResult && prefixResult.type === "station" && STATION_LINE_MAP[prefixResult.resolved]) {
              lines = STATION_LINE_MAP[prefixResult.resolved]; key = prefixResult.resolved;
            }
          }
          // LEARNED_STATION_MAPフォールバック（Web検索で学習した駅）
          if (!lines && LEARNED_STATION_MAP[token]?.realpro_lines?.length > 0) {
            lines = LEARNED_STATION_MAP[token].realpro_lines; key = token;
          }
          if (lines && lines.length) {
            if (!matchedStations.includes(key)) matchedStations.push(key);
            lines.forEach(l => { if (!allRpLines.includes(l)) allRpLines.push(l); });
          }
        });
      }

      const stationClean = tokens[0] || rawArea.replace(/駅|周辺|付近|近く/g, "").trim();

      // 地域トークン収集: NEIGHBORHOOD_WARD_MAP → LEARNED_WARD_MAP の順（守口市等も対象）
      // resolveWardLoose で「鶴見区横堤」→「大阪市鶴見区」のような部分一致も解決
      // 「大阪市内」「大阪市」は ITANDI の batchCity（全区一括選択）を正しく動かすため、
      // WARD_CODE_MAP 内の全 大阪市XX区 に展開してから neighborhoodTokens を構築する
      const wardExpandedTokens = [];
      for (const t of tokens) {
        if (/^大阪市(内)?$/.test(t)) {
          Object.keys(WARD_CODE_MAP)
            .filter(k => k.startsWith("大阪市"))
            .forEach(k => { if (!wardExpandedTokens.includes(k)) wardExpandedTokens.push(k); });
        } else if (MULTI_WARD_MAP[t]) {
          // 広域地名（北摂等）→ 構成市をすべて展開してitandi選択に渡す
          MULTI_WARD_MAP[t].forEach(ward => {
            if (!wardExpandedTokens.includes(ward)) wardExpandedTokens.push(ward);
          });
        } else {
          wardExpandedTokens.push(t);
        }
      }
      const neighborhoodTokens = currentAreaMode === "ward"
        ? wardExpandedTokens.filter(t => resolveWardLoose(t) || WARD_CODE_MAP[t])
        : wardExpandedTokens.filter(t => resolveWardLoose(t) && !STATION_LINE_MAP[t]);
      const neighborhoodWard = neighborhoodTokens.length > 0
        ? (resolveWardLoose(neighborhoodTokens[0]) || neighborhoodTokens[0])
        : null;
      const allNeighborhoodWards = [...new Set(neighborhoodTokens.map(t => resolveWardLoose(t) || t))];

      // ボタン押下が絶対ルール（let: 臨機応変フォールバックで更新する可能性あり）
      let isWardArea_itandi = currentAreaMode === "ward";

      // 未登録トークン検出: 駅でも地名マップにもない → page-scriptで警告ログ
      const unknownTokens = tokens.filter(t =>
        t.length >= 2 &&
        !/^[0-9０-９]/.test(t) &&
        !matchedStations.includes(t) &&
        !STATION_LINE_MAP[t] &&
        !STATION_LINE_MAP[t.replace(/[町村]$/,"")] &&
        !NEIGHBORHOOD_WARD_MAP[t] &&
        !MULTI_WARD_MAP[t] &&                        // 広域地名（北摂等）は既知
        !WARD_CODE_MAP[t] &&                         // WARD_CODE_MAP収録済みも除外
        !/[都道府県市区郡]/.test(t)
      );

      // DB優先でitandi路線名を構築（LEARNED_STATION_MAP = station_map全件キャッシュ）
      const itandiLines = [];
      const _itandiUnknown = [];
      tokens.forEach(function(tok) {
        // 「阪急十三」「JR高槻」等の路線プレフィックスを除去してから検索
        var resolved = tok;
        if (!STATION_HUB_MAP[tok] && !STATION_LINE_MAP[tok]) {
          var pfxR = resolveWithLinePrefixes(tok);
          if (pfxR && pfxR.type === "station") resolved = pfxR.resolved;
        }
        // ハブ駅展開: 梅田→[梅田,東梅田,西梅田,大阪梅田,大阪]等、全ハブ駅の路線を集約
        var hubList = (STATION_HUB_MAP && STATION_HUB_MAP[resolved]) ? STATION_HUB_MAP[resolved] : [resolved];
        hubList.forEach(function(hubTok) {
          var dbEntry = LEARNED_STATION_MAP[hubTok];
          if (dbEntry && dbEntry.itandi_lines && dbEntry.itandi_lines.length > 0) {
            dbEntry.itandi_lines.forEach(function(l) { if (!itandiLines.includes(l)) itandiLines.push(l); });
          } else {
            // DBにない → 静的マップフォールバック
            var rpLines = STATION_LINE_MAP[hubTok] || [];
            if (!rpLines.length && dbEntry && dbEntry.realpro_lines && dbEntry.realpro_lines.length) {
              rpLines = dbEntry.realpro_lines;
            }
            rpLines.forEach(function(l) {
              var v = ITANDI_LINE_MAP_FILL[l];
              (Array.isArray(v) ? v : (v ? [v] : [])).forEach(function(m) {
                if (!itandiLines.includes(m)) itandiLines.push(m);
              });
            });
          }
        });
        // 未知（DBにitandi_linesが無い）はAPIで解決
        var origEntry = LEARNED_STATION_MAP[tok];
        if (!origEntry || !origEntry.itandi_lines || !origEntry.itandi_lines.length) {
          _itandiUnknown.push(tok);
        }
      });
      // API補完（resolve-area の結果も追加）
      if (apiData?.itandi?.line_names) {
        apiData.itandi.line_names.forEach(function(n) { if (!itandiLines.includes(n)) itandiLines.push(n); });
      }
      // itandi ward_names API補完（リアプロのcity_codes補完と同等）
      if (apiData && Array.isArray(apiData.itandi?.ward_names)) {
        apiData.itandi.ward_names.forEach(function(wn) {
          if (!allNeighborhoodWards.includes(wn)) allNeighborhoodWards.push(wn);
        });
      }
      // 未知トークンを非同期でDB解決（次回以降のLEARNED_STATION_MAP更新）
      if (_itandiUnknown.length > 0) {
        fetch(API_BASE + "/api/itandi-resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tokens: _itandiUnknown }),
          signal: AbortSignal.timeout(10000),
        }).then(function(r) { return r.ok ? r.json() : null; }).then(function(data) {
          if (!data || !data.resolved) return;
          Object.entries(data.resolved).forEach(function([tok, info]) {
            if (info.itandi_lines && info.itandi_lines.length > 0) {
              LEARNED_STATION_MAP[tok] = Object.assign({}, LEARNED_STATION_MAP[tok], info);
            }
          });
        }).catch(function() {});
      }

      const adjC = buildAdjCustomer(c);
      // 臨機応変フォールバック(itandi): station モードで itandiLines 空かつ ward データある → ward に降格
      if (_areaModeSource === "auto" && !isWardArea_itandi && itandiLines.length === 0 && (neighborhoodWard || (apiData?.itandi?.ward_names?.length > 0))) {
        console.log("[AX] 臨機応変(itandi): station→ward 降格（itandiLines 空, ward データあり）");
        currentAreaMode = "ward";
        isWardArea_itandi = true;
        document.getElementById("btn-mode-ward")?.classList.add("active");
        document.getElementById("btn-mode-station")?.classList.remove("active");
        renderInstrSteps("itandi", adjC);
      } else if (_areaModeSource === "auto" && isWardArea_itandi && itandiLines.length > 0 && !neighborhoodWard && !(apiData?.itandi?.ward_names?.length > 0)) {
        // ward モードで ward データ取れず station データある → station に昇格
        console.log("[AX] 臨機応変(itandi): ward→station 昇格（ward データ空, itandiLines あり）");
        currentAreaMode = "station";
        isWardArea_itandi = false;
        document.getElementById("btn-mode-station")?.classList.add("active");
        document.getElementById("btn-mode-ward")?.classList.remove("active");
        renderInstrSteps("itandi", adjC);
      }

      // 所在地名: NEIGHBORHOOD_WARD_MAP → 市区郡テキスト → STATION_WARD_MAP の優先順
      const wardName = isWardArea_itandi
        ? (neighborhoodWard || stationClean)
        : (STATION_WARD_MAP[stationClean] || null);

      // 駅名リスト（広げて検索：各マッチ駅＋前後駅、ピンポイント：マッチ駅のみ）
      let stationNames = null;
      // 2026-12-28 申し送り■17③: 駅の出どころ（area_plan かローカルの読みか）を記録
      let _stationVia_it = null;
      if (!isWardArea_itandi && matchedStations.length > 0) {
        stationNames = [...matchedStations];
        // ハブ駅展開: 梅田→東梅田/西梅田/大阪梅田 等、各路線モーダルで駅クリックが効くよう全ハブ駅名を追加
        matchedStations.forEach(function(st) {
          if (STATION_HUB_MAP && STATION_HUB_MAP[st]) {
            STATION_HUB_MAP[st].forEach(function(hubSt) {
              if (!stationNames.includes(hubSt)) stationNames.push(hubSt);
            });
          }
        });
        if (searchMode === "wide") {
          matchedStations.forEach(st => {
            const stLines = STATION_LINE_MAP[st] || [];
            // 4路線以上かつ同一事業者の場合のみ「広域ハブ」として隣接駅を省略
            // 旧実装は >1 で抑制していたため、本町（3路線）等も隣接駅が追加されないバグがあった
            const _isSameOpHub = stLines.length > 3 && deduplicateSameOperatorLines(stLines).length === 1;
            if (!_isSameOpHub) {
              const adj = getAdjacentStations(st, stLines);
              adj.forEach(a => { if (!stationNames.includes(a)) stationNames.push(a); });
            }
          });
        }
      }
      // API補完: 路線→駅一覧を station_names に追加（路線指定の場合 matchedStations は空）
      // isKnownStation で検証: 地域名・町字名がAIにより駅と誤分類されても混入しない
      if (!isWardArea_itandi && apiData?.itandi?.station_names?.length > 0) {
        if (!stationNames) stationNames = [];
        apiData.itandi.station_names.forEach(s => {
          if (stationNames.includes(s)) return;
          if (isKnownStation(s)) {
            stationNames.push(s);
          } else {
            console.log('[AX] itandi API補完: 非駅トークンを除外:', s);
          }
        });
      }

      // 2026-09-29 v2.5.39 通勤の到達時間で駅を選ぶ（リアプロと同じ決め方・itandi は駅＋その駅の路線）
      let _commuteAudit_it = null;
      const _reachIt = planCommuteReachFor(c, rawArea, computeTempAdjOverride() === "station");
      if (_reachIt) {
        _commuteAudit_it = _reachIt.audit;
        if (_reachIt.plan.extStations.length > 0 && _lockedMode_itandi !== "ward" && !(_areaModeSource === "user" && isWardArea_itandi)) {
          _reachIt.plan.lines.forEach(l => {
            const v = ITANDI_LINE_MAP_FILL[l];
            (Array.isArray(v) ? v : (v ? [v] : [])).forEach(m => { if (!itandiLines.includes(m)) itandiLines.push(m); });
          });
          stationNames = [...new Set([...(stationNames || []), ..._reachIt.plan.extStations])];
          if (isWardArea_itandi) {
            isWardArea_itandi = false;
            currentAreaMode = "station";
            updateAreaModeUI();
          }
          console.log("[AX] itandi 通勤の到達時間で駅を選択: " + _reachIt.summary + " → 路線 " + itandiLines.length);
        } else {
          console.log("[AX] itandi 通勤の条件はあるが駅は広げない: " + _reachIt.summary);
        }
      }

      // 「梅田まで電車1本」: リアプロと同じ判定で乗り換えなしの沿線を選び、itandi でも各路線の駅をすべて選択する
      let _selectAllLineStations_it = false;
      const _direct_it = resolveDirectCommute(rawArea);
      if (_direct_it && !_adjStation_it && _lockedMode_itandi !== "ward" && !(_areaModeSource === "user" && isWardArea_itandi)) {
        _direct_it.lines.forEach(l => {
          const v = ITANDI_LINE_MAP_FILL[l];
          (Array.isArray(v) ? v : (v ? [v] : [])).forEach(m => { if (!itandiLines.includes(m)) itandiLines.push(m); });
        });
        stationNames = [...new Set([...(stationNames || []), ..._direct_it.hub_stations])];
        if (isWardArea_itandi) {
          isWardArea_itandi = false;
          currentAreaMode = "station";
          updateAreaModeUI();
        }
        _selectAllLineStations_it = true;
        console.log("[AX] itandi 電車1本: " + _direct_it.targets.join("・") + " に乗り換えなしの沿線 → 駅をすべて選択", itandiLines);
      }

      // 2026-12-08: サーバー area_plan の駅名・itandi_lines をそのまま使う（言い換え・isKnownStation で絞らない）。
      //   missing.itandi の駅だけ従来どおり拡張で直す。手で駅／所在地を選んだ回はスタッフ指定を優先。
      if (_tierAreaPlan(apiData && apiData.area_plan) && (!_adjStation_it || _bulkTier2Fill()) && _lockedMode_itandi !== "ward" && !(_areaModeSource === "user" && isWardArea_itandi)) {
        const _Rit = (typeof SUMORA_RESOLUTION !== "undefined" && SUMORA_RESOLUTION) || null;
        const _planItUse = _tierAreaPlan(apiData && apiData.area_plan);
        const _fromPlanIt = _Rit && _Rit.conditionsFromAreaPlan
          ? _Rit.conditionsFromAreaPlan(_planItUse, "itandi")
          : null;
        if (_fromPlanIt && _fromPlanIt.ok) {
          const _missIt = new Set((_fromPlanIt.missing && _fromPlanIt.missing.itandi) || []);
          const _planSt_it = (_fromPlanIt.station_names || []).filter((s) => !_missIt.has(s));
          const _planLines_it = _fromPlanIt.itandi_lines || [];
          const _linesMode_it = _planItUse && _planItUse.mode === "lines";
          if (_planLines_it.length > 0 || _planSt_it.length > 0) {
            itandiLines.length = 0;
            _planLines_it.forEach((n) => { if (!itandiLines.includes(n)) itandiLines.push(n); });
            stationNames = [...new Set(_planSt_it)];
            _stationVia_it = "area_plan";
            _selectAllLineStations_it = _linesMode_it;
            if (isWardArea_itandi) {
              isWardArea_itandi = false;
              currentAreaMode = "station";
              updateAreaModeUI();
            }
            console.log("[AX] itandi area_plan そのまま: 路線 " + itandiLines.length + "・駅 " + stationNames.length + (_missIt.size ? "・missing " + [..._missIt].join("・") : ""));
          }
        }
      }

      // 広げて検索：賃料上限を自動拡張
      // preloadAdjFormで初期値が入るためadjRentMaxは常にtruthy。
      // お客さんのデフォルト値と異なる場合のみ手動変更とみなす。
      const rawRentMax = c.rent_max || c.max_rent || null;
      const itandiRentManualChanged = adjRentMax && rawRentMax && Number(adjRentMax) !== rawRentMax;
      const itandiEffectiveRentMax = (() => {
        if (itandiRentManualChanged) return Number(adjRentMax);
        if (!rawRentMax) return null;
        // v2.5.79: 家賃の上限が「必ず」のお客様は広げても上げない（wide-rent.js）
        if (searchMode === "wide" && !(self.AxlxWideRent && self.AxlxWideRent.rentMust(c))) {
          const buffer = rawRentMax <= 100000 ? 5000 : 10000;
          return rawRentMax + buffer;
        }
        return rawRentMax;
      })();

      const conditions = {
        tierRank:        _bulkTier2Fill() ? 2 : 1,
        rent_max:        itandiEffectiveRentMax,
        rent_min:        readAdjRentMin(c, itandiEffectiveRentMax),
        area_mode:       _lockedMode_itandi || currentAreaMode,
        shikirei_free:   !!(document.getElementById("adj-shikirei-free")?.checked) || detectShikireiFlag(c),
        prefer_no_shikirei: detectShikireiFlag(c),
        walk_minutes:    adjWalk    ? Number(adjWalk)    : (c.walk_minutes || null),
        // v2.5.51 竹内「ITANDI 築年数広げる」: 広げて検索の時はリアプロと同じく築年数を＋5年（旧は家賃だけ広げて築年数は登録のまま＝
        //   点検の「築年数が登録より狭い」が 9/30 だけで 27回）。ピンポイントは今まで通り
        building_age:    (() => {
          const baseAge = adjAge ? Number(adjAge) : (c.building_age ? Number(c.building_age) : null);
          if (!baseAge) return null;
          return searchMode === "wide" ? baseAge + 5 : baseAge;
        })(),
        floor_plan:      adjFloor   || c.floor_plan || c.layout || null,
        is_wide:         searchMode === "wide",
        area_min:        adjAreaMin ? Number(adjAreaMin) : (c.floor_area_min || c.area_min || c.min_area || parseAreaMin(c.floor_plan || c.layout) || parseAreaMin(c.preferences) || parseAreaMin(c.other_requests) || null),
        area_max:        adjAreaMax ? Number(adjAreaMax) : (c.floor_area_max || null),
        structure_types: (adjStructure || c.structure_types || "")
          .split(/[,、・\/\.\s]+/).map(s => s.trim()).filter(Boolean),
        pet_ok:      adjPet,
        preferences: c.preferences || c.notes || null,
        ward_name:   isWardArea_itandi ? wardName : null,
        ward_names:  isWardArea_itandi && allNeighborhoodWards.length > 0 ? allNeighborhoodWards : null,
        // 2026-09-29 v2.5.39 通勤の到達時間で選んだ駅（数だけ・点検の記録用）
        commute:     _commuteAudit_it,
        // 区ごとの町域トークンマップ: { "大阪市城東区": ["稲田本町","稲田新町"], "東大阪市": ["川保本町"] }
        ward_town_map: (() => {
          if (!isWardArea_itandi || searchMode === "wide" || neighborhoodTokens.length === 0) return null;
          const m = {};
          neighborhoodTokens.forEach(t => {
            const w = NEIGHBORHOOD_WARD_MAP[t] || resolveWardLoose(t);
            if (!w) return;
            if (/[区市郡府県都]$/.test(t)) return; // 区名略称（生野区・浪速区等）は町域ではない
            if (!m[w]) m[w] = [];
            if (!m[w].includes(t)) m[w].push(t);
          });
          return Object.keys(m).length ? m : null;
        })(),
        town_area:   null, // ward_town_mapで代替（後方互換用として残す）
        itandi_lines: !isWardArea_itandi ? itandiLines : [],
        station_names: stationNames,
        _station_via: _stationVia_it,
        _station_aliases: _learnedStationAliases,
        select_all_line_stations: _selectAllLineStations_it,
        rp_update_days: adjUpdateDaysIt ? Number(adjUpdateDaysIt) : null, // 募集条件更新 N日以内（v2.5.34）
        // 2026-09-27 自動便だけ（手動は null）。ITANDI は並び替えを持たない（itandi-page-script は見ない・点検に残す）・ページ数は itandi-bulk-dl が storage で守る
        sort_order: _autoSort_it,
        max_pages: _autoMaxPages_it,
        unknown_tokens: unknownTokens.length > 0 ? unknownTokens : null,
        // 2026-10-01 案内モード（itandi-guide.js）が誰の検索かを枠に出す（itandi-page-script の入力は使わない欄）
        customer_id:   c.id || null,
        customer_name: c.customer_name || null,
      };
      // スコアオーバーレイ用に有効条件（adj後）で上書き保存
      try {
        chrome.storage.session.set({ axlx_score_data: {
          rent_max:             conditions.rent_max,
          walk_minutes:         conditions.walk_minutes || null,
          floor_plan:           conditions.floor_plan || null,
          building_age:         conditions.building_age || null,
          area_min:             conditions.area_min || null,
          customer_name:        selectedCustomer.customer_name,
          property_customer_id: selectedCustomer.id || null,
          initial_cost_limit:   selectedCustomer.initial_cost_limit || null,
          prefer_no_shikirei:   detectShikireiFlag(selectedCustomer),
          ng_points:            selectedCustomer.ng_points || null,
          pet_ok:               selectedCustomer.pet === true || selectedCustomer.pet === 'true' || false,
          admin_fee_max:        selectedCustomer.admin_fee_max || null,
        }});
      } catch (_) { /* ignore */ }
      console.log('[AX] itandi autofill送信:', {
        area_mode:       conditions.area_mode,
        station_names:   conditions.station_names,
        ward_name:       conditions.ward_name,
        area_min:        conditions.area_min,
        area_max:        conditions.area_max,
        structure_types: conditions.structure_types,
        building_age:    conditions.building_age,
        floor_plan:      conditions.floor_plan,
        update_days:     conditions.rp_update_days ? conditions.rp_update_days + "日以内" : "指定なし",
      });
      // 2026-09-25 検索の点検: ブレインの時だけ started を送り run_id を載せる
      _auditTag("itandi", selectedCustomer, conditions, _auditCtx_it);
      // underbar（iframe）モード: postMessage経由 / サイドパネルモード: chrome.tabs.sendMessage経由
      const _itCid = selectedCustomer && selectedCustomer.id != null ? String(selectedCustomer.id) : null;
      if (isUnderbar) {
        window.parent.postMessage({ from: "aixlinx-underbar", action: "itandi-autofill", conditions, customerId: _itCid, source: isAutoSendAll_itandi ? "flagged_batch" : (isAutomated_itandi ? "automated" : "manual") }, "*");
      } else {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: "axlx-itandi-autofill", conditions, customerId: _itCid }, () => {
            if (chrome.runtime.lastError) {
              console.warn("[popup] sendMessage failed:", chrome.runtime.lastError.message);
              autofillBtn.textContent = "⚠ itandiのタブで開いてください";
              autofillBtn.classList.remove("done");
              return;
            }
          });
        });
      }
      // 検索日時をサイト別に記録（fire-and-forget）。2026-09-18: 一括検索と同じ関数に寄せた
      recordSearchForSelected("itandi");
      autofillBtn.textContent = _guideIt ? "🔦 案内中（光った所を入力して検索）" : "✓ 自動検索中...";
      autofillBtn.classList.add("done");
      // ★ 一連ロック: itandi も検索開始〜送付完了までこのお客さんだけ
      try { _axPipelineStart(c, "itandi"); } catch (_) {}
      setTimeout(() => {
        autofillBtn.textContent = "🔍 itandiで自動検索";
        autofillBtn.classList.remove("done");
      }, 8000);
    };
  } else if (isUnderbar && siteKey === "realpro") {
    autofillBtn.style.display = "block";
    autofillBtn.textContent = "🔍 リアプロで自動検索";
    autofillBtn.className = "autofill-btn";
    autofillBtn.disabled = false; // 前顧客のfill-done未着で残ったdisabledをリセット
    // ボタン表示と同時に未登録地名チェック
    showUnknownWarn(computeUnknownTokens(selectedCustomer.desired_area || selectedCustomer.area || ""));

    // 最終送信日・更新日フィールドを表示
    const lastSentRow = document.getElementById("adj-last-sent-row");
    if (lastSentRow) lastSentRow.style.display = "flex";
    const updateDaysRow = document.getElementById("adj-update-days-row");
    if (updateDaysRow) updateDaysRow.style.display = "flex";

    // 「送った」ボタン：今日の日付でDBを更新し日付欄・更新日を即反映
    const markSentBtn = document.getElementById("adj-mark-sent-btn");
    if (markSentBtn) {
      markSentBtn.onclick = async () => {
        const today = new Date().toISOString().split("T")[0];
        markSentBtn.textContent = "更新中...";
        markSentBtn.disabled = true;
        try {
          await fetch(`${API_BASE}/api/property-tasks`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ customer_id: selectedCustomer.id }),
          });
          // 日付欄を今日に更新
          const lastSentEl = document.getElementById("adj-last-sent-date");
          if (lastSentEl) lastSentEl.value = today;
          // 更新日を再計算
          const updateDaysEl = document.getElementById("adj-update-days");
          if (updateDaysEl) updateDaysEl.value = calcUpdateDays(today, selectedCustomer.status);
          // selectedCustomer と allCustomers を更新してバナーも再計算
          const now = new Date().toISOString();
          selectedCustomer = { ...selectedCustomer, last_property_sent_at: now };
          allCustomers = allCustomers.map(c => c.id === selectedCustomer.id ? { ...c, last_property_sent_at: now } : c);
          updateTodayBanner();
          markSentBtn.textContent = "✅ 送った";
          // このお客様の作業を終えた＝売上サポの回（リアプロ・itandi…）を1つにまとめる（ブレイン ON の時だけ・待たない）
          completePickupsForCustomer(selectedCustomer.id, "sent");
        } catch {
          markSentBtn.textContent = "✅ 送った";
        }
        markSentBtn.disabled = false;
      };
    }

    adjForm.style.display = "block";
    const c0 = selectedCustomer;
    preloadAdjForm(c0);
    wireAdjSaveBtn(c0);

    // ── 駅/地域 切替ボタン（混在条件の検出） ──────────────────────────
    setupAreaModeSelector(c0, "realpro");
    const _supAtOpen_rp = _adjRestoreSuppressed;
    _freshPreloadPromise = fetchFreshCustomer(c0?.id).then(fresh => {
      if (!fresh) return;
      syncFreshToCache(fresh);
      _applyBulkTierToSelected();
      if (_searchOverrideHeld(fresh.id)) return; // AIXツールの指示の回（欄と軸を戻さない）
      _withRestoreSuppressed(_supAtOpen_rp, () => {
        preloadAdjForm(selectedCustomer);
        wireAdjSaveBtn(selectedCustomer);
        setupAreaModeSelector(selectedCustomer, "realpro");
        // AIX／スタッフとも条件画面はボタン待ち（押したあとスタッフは送付まで自動）
        if (_aiCustomerModeOn || _staffModeOn) _maybeAiCustomerAutoSearch(autofillBtn, c0, "realpro");
      });
    });

    autofillBtn.onclick = async () => {
      /**
       * ⚠ 押す側（_switchAndClick）は click() から戻った直後に、自動の印（dataset.automated 等）・点検の文脈・
       *   自動便の更新日の欄を元に戻す。だから印とフォームの値は**最初の await より前**に全部読む。
       *   2.8.112〜2.8.328 は先頭で学びの取り直しを await していたため、自動の押しを手押しと読み違え、
       *   番号なしの入力前リセットを何度も頼んでいた（#1666 で29回・#1671 で58回）。学びの取り直しは読み終えた後で待つ。
       */
      const _auditCtx_rp = _clickAuditCtx(autofillBtn);
      // pendingPopupCmd（自動バッチ）経由の click か手動クリックかを区別
      const isAutomated = !!autofillBtn.dataset.automated;
      try {
        if (_auditCtx_rp && Number(_auditCtx_rp.tierRank) === 2) self._axlxBulkTierRank = 2;
        else if (!isAutomated) self._axlxBulkTierRank = 1;
      } catch (_) {}
      // AIX: 条件画面はボタン押しで開始（開いただけでは動かない）。点検用の印
      if (_aiCustomerModeOn && !isAutomated) {
        try { autofillBtn.dataset.ai_customer = "1"; } catch (_) {}
      }
      try {
        var _uwClr = document.getElementById("unknown-warn");
        if (_uwClr && /ボタンを押して/.test(String(_uwClr.textContent || ""))) {
          _uwClr.style.display = "none";
          _uwClr.textContent = "";
        }
      } catch (_) {}
      const isAutoSendAll = !!autofillBtn.dataset.auto_send_all;
      const _lockedMode = autofillBtn.dataset.area_mode_locked || null; // await前に取得（非同期後は dataset が削除済み）
      // 2026-09-27 自動便の指定（午後の便＝更新順・1ページ）。await 前に取得（旧は popup の経路で page-script に届かなかった）
      const _autoSort = autofillBtn.dataset.auto_sort || null;
      // 2026-11-16 竹内「最大3／新着は5」: 自動便の指定が無ければ resolveMaxPages（未送付＝新着→5）
      const _autoMaxPages = (function () {
        var fromBtn = Number(autofillBtn.dataset.auto_max_pages) || null;
        if (fromBtn) return fromBtn;
        var AR = (typeof self !== "undefined" && self.AxlxAutoRun) || null;
        if (AR && AR.resolveMaxPages) {
          return AR.resolveMaxPages(null, { knownCustomer: true, last_property_sent_at: c0.last_property_sent_at || null });
        }
        return null;
      })();
      // 更新日の欄は押した直後に戻されるので、最初の await より前に読む（2.8.328）
      const adjUpdateDays = document.getElementById("adj-update-days")?.value || "";
      // ★ 2.8.374: 駅・家賃の欄を読む前に第2希望を載せる。先に読むと第1希望のまま検索する
      if (typeof _ensureBulkTierReady === "function") await _ensureBulkTierReady();
      const c = selectedCustomer || c0;
      // 調整フォームの値を優先して使う
      const _adjWard_rp    = document.getElementById("adj-area-ward")?.value.trim()    || "";
      const _adjStation_rp = document.getElementById("adj-area-station")?.value.trim() || "";
      // ★ 一時調整優先ルール: 地域/駅欄への手動入力は顧客DB条件より優先して検索軸を確定する
      //   （自動バッチの area_mode_locked がある場合はバッチ指定を尊重して無効化）
      const _tempAdjOverride = _lockedMode ? null : computeTempAdjOverride();
      if (_tempAdjOverride) {
        currentAreaMode = _tempAdjOverride;
        _areaModeSource = "user"; // 以後の自動補正（③/③-pre/⑤）を全てスキップ
        document.getElementById("btn-mode-station")?.classList.toggle("active", _tempAdjOverride === "station");
        document.getElementById("btn-mode-ward")?.classList.toggle("active", _tempAdjOverride === "ward");
        updateAdjModeIndicator();
        console.log("[AX] 一時調整優先: " + _tempAdjOverride + " モードで検索（顧客デフォルトを上書き）");
      }
      // 上書きモード時は該当欄のテキストのみを検索エリアに使う（もう一方の軸の条件は使わない）
      const adjArea = _tempAdjOverride === "ward"    ? _adjWard_rp
                    : _tempAdjOverride === "station" ? _adjStation_rp
                    : ([_adjStation_rp, _adjWard_rp].filter(Boolean).join("・")
                       || document.getElementById("adj-area")?.value.trim() || "");
      const adjRentMax  = document.getElementById("adj-rent-max").value;
      const adjAreaMin    = document.getElementById("adj-area-min").value;
      const adjAreaMax    = document.getElementById("adj-area-max").value;
      const adjWalk       = document.getElementById("adj-walk").value;
      const adjAge        = document.getElementById("adj-age").value;
      const adjFloor      = document.getElementById("adj-floor").value.trim();
      const adjStructure  = document.getElementById("adj-structure").value.trim();
      const adjPet        = document.getElementById("adj-pet").checked;
      // 一時調整履歴: 手動編集 or チップ再適用があった場合は検索実行時点の内容を保存
      if (c.id && _adjDirty) {
        clearTimeout(_adjSaveTimer); // デバウンス待ちの重複保存を防止
        saveTempAdjSnapshot(c.id);
      }
      const adjC = {
        desired_area: adjArea     || c.desired_area || c.area  || null,
        area:         adjArea     || c.desired_area || c.area  || null,
        area_ward:    _adjWard_rp    || null,
        area_station: _adjStation_rp || null,
        rent_max:     adjRentMax  ? Number(adjRentMax)  : (c.rent_max || c.max_rent || null),
        rent_min:     readAdjRentMin(c, adjRentMax ? Number(adjRentMax) : (c.rent_max || c.max_rent || null)),
        walk_minutes: adjWalk     ? Number(adjWalk)     : (c.walk_minutes || null),
        building_age: adjAge      ? Number(adjAge)      : (c.building_age || null),
        floor_plan:   adjFloor    || c.floor_plan || c.layout || null,
        structure_types: (adjStructure || c.structure_types || "")
          .split(/[,、・\/\.\s]+/).map(s => s.trim()).filter(Boolean),
      };
      const adjAreaClean = (adjC.desired_area || adjC.area || "").trim();
      await new Promise(function (r) { _axLearnRefreshBeforeAutofill(r); });

      // ① API呼び出しを先に実施（モード判定 + 補完データ取得を兼ねる）
      // キャッシュがあれば即返る。未知トークンがなければ null。
      // ── ボタンを即座にローディング表示（APIを待たせても固まって見えないように）──
      autofillBtn.textContent = "⏳ エリア解決中...";
      autofillBtn.disabled = true;
      /**
       * ★ 2026-11-17 実愛さん画面: 「エリア解決中...」のまま地域・賃料・徒歩が前客のまま。
       *   旧: API待ちで例外／固まり → 検索に進まずフォーム未更新。ウォッチドッグはボタンだけ戻す。
       *   → API失敗でも**必ずローカル条件で fill へ進む**（finally でウォッチドッグ解除）。
       */
      var _areaResolveWatchdog = setTimeout(function() {
        console.warn("[AX] エリア解決中 15s超過: ローカル条件で続行を促す（ボタンは fill 開始まで維持）");
      }, 15000);
      // ブレイン経由: resolve-area + 送付履歴 + 除外リストを1本で取得
      // フォールバック: c.id がない場合（旧顧客）は既存 resolveAreaWithAPI を使う
      let apiData = null;
      try {
        apiData = c.id
          ? await fetchBrainSearchParams(c.id, adjAreaClean)
          : await resolveAreaWithAPI(adjAreaClean, "auto", adjC.id);
      } catch (_areaErr) {
        console.warn("[AX] エリア解決失敗 → ローカル条件で続行:", (_areaErr && _areaErr.message) || _areaErr);
        apiData = null;
      } finally {
        clearTimeout(_areaResolveWatchdog);
      }

      // ② ブレインAPI結果を地域・駅フィールドに反映（明示分離）
      // ユーザーが一時調整で手動入力した値がある場合はAPIで上書きしない（バグ修正）
      if (apiData) {
        const _apiStNames = apiData.realpro?.station_names || [];
        const _apiWdNames = apiData.itandi?.ward_names || apiData.reins?.ward_names || [];
        // 駅フィールド: ユーザーが手動入力していない場合のみAPIで補完
        if (_apiStNames.length > 0 && currentAreaMode !== "ward" && !_adjStation_rp) {
          document.getElementById("adj-area-station").value = _apiStNames.join("・");
          document.getElementById("adj-area").value = _apiStNames.join("・"); // hidden sync
        }
        // 地域フィールド: ユーザーが手動入力していない場合のみAPIで補完
        if (_apiWdNames.length > 0 && currentAreaMode !== "station" && !_adjWard_rp) {
          document.getElementById("adj-area-ward").value = _apiWdNames.join("・");
        }
      }

      // ③ 自動判定モードの場合のみ: API結果でモードを補正（手動クリック済みは無視）
      if (_areaModeSource === "auto" && apiData?.realpro) {
        const _hasApiSt = (apiData.realpro.station_names?.length > 0) || (apiData.realpro.route_ids?.length > 0);
        const _hasApiWd = (apiData.realpro.city_codes?.length > 0);
        if (_hasApiSt && !_hasApiWd && currentAreaMode !== "station") {
          console.log("[AX] autofill: API補正 ward→station");
          currentAreaMode = "station";
          document.getElementById("btn-mode-station")?.classList.add("active");
          document.getElementById("btn-mode-ward")?.classList.remove("active");
          renderInstrSteps("realpro", adjC);
        } else if (_hasApiWd && !_hasApiSt && currentAreaMode !== "ward") {
          console.log("[AX] autofill: API補正 station→ward");
          currentAreaMode = "ward";
          document.getElementById("btn-mode-ward")?.classList.add("active");
          document.getElementById("btn-mode-station")?.classList.remove("active");
          renderInstrSteps("realpro", adjC);
        }
      }

      // ③-pre ローカル補正: APIが不要（学習済み駅はneedApi=false→API null返却）でも
      //   LEARNED_STATION_MAPにrealpro_linesがある駅は駅モードへ自動切替
      //   ※ 同ロジックがitandiハンドラ(2546)にも存在。リアプロ側は2926以前に置くこと
      if (_areaModeSource === "auto" && currentAreaMode !== "station") {
        // v2.5.76 竹内「地域なのに駅としてなぜか扱っている」（けんじじさん: 東淀川区・旭区・吹田市・守口市）: 市・区の語は駅の辞書にあっても地域
        const _localToks = parseAreaTokens(adjAreaClean).filter(t => _axStationOk(t, adjAreaClean));
        const _hasKnownStation = _localToks.some(t => {
          const s = t.replace(/[町村]$/, "");
          return !!(STATION_LINE_MAP[t] || STATION_LINE_MAP[s] ||
                    LEARNED_STATION_MAP[t]?.realpro_lines?.length > 0);
        });
        if (_hasKnownStation) {
          console.log("[AX] autofill(realpro): ローカル補正 ward→station(LEARNED)");
          currentAreaMode = "station";
          document.getElementById("btn-mode-station")?.classList.add("active");
          document.getElementById("btn-mode-ward")?.classList.remove("active");
          renderInstrSteps("realpro", adjC);
        }
      }

      // ③ ボタン押下が絶対ルール: currentAreaMode を buildAreaRouteCodes に渡す
      let { city_codes, route_ids } = buildAreaRouteCodes(adjC, currentAreaMode);
      // 地域モード+広げて検索: 難波/心斎橋エリアは中央区・浪速区・西区を全域追加
      if (currentAreaMode === "ward" && searchMode === "wide") {
        city_codes = expandNambaCodes(city_codes);
      }

      // ④ APIデータを route_ids / city_codes に追記
      // 地域モード(ward)のときは route_ids を追記しない（駅検索を混ぜない）
      // 駅モード(station)のときは city_codes を追記しない（地域検索を混ぜない）
      if (apiData?.realpro) {
        if (currentAreaMode !== "ward") {
          (apiData.realpro.route_ids || []).forEach(r => { if (!route_ids.includes(r)) route_ids.push(r); });
        }
        // ※ パラメータ名は cc: 外側の const c = selectedCustomer をシャドウしないため
        if (currentAreaMode !== "station") {
          (apiData.realpro.city_codes || []).forEach(cc => { if (!city_codes.includes(cc)) city_codes.push(cc); });
        }
      }

      // ⑤ 臨機応変フォールバック: 解決結果とモードが食い違う場合に自動補正
      // （手動クリック "user" は尊重。"auto"/"bulk" は結果優先）
      if (_areaModeSource === "auto") {
        if (currentAreaMode === "station" && route_ids.length === 0 && city_codes.length > 0) {
          // 駅モードなのに route_ids が取れず city_codes だけある → 地域で検索に降格
          console.log("[AX] 臨機応変(realpro): station→ward 降格（route_ids 空, city_codes あり）");
          currentAreaMode = "ward";
          document.getElementById("btn-mode-ward")?.classList.add("active");
          document.getElementById("btn-mode-station")?.classList.remove("active");
          renderInstrSteps("realpro", adjC);
        } else if (currentAreaMode === "ward" && city_codes.length === 0 && route_ids.length > 0) {
          // 地域モードなのに city_codes が取れず route_ids だけある → 駅で検索に昇格
          console.log("[AX] 臨機応変(realpro): ward→station 昇格（city_codes 空, route_ids あり）");
          currentAreaMode = "station";
          document.getElementById("btn-mode-station")?.classList.add("active");
          document.getElementById("btn-mode-ward")?.classList.remove("active");
          renderInstrSteps("realpro", adjC);
        }
      }

      const areaParts = parseAreaTokens(adjAreaClean);
      const realpro_station_names = [];
      // 2026-12-28 申し送り■17③: 駅の出どころ（area_plan かローカルの読みか）を記録（押せなかった駅の via に添える）
      let _stationVia = null;
      /**
       * ★ 2026-11-16 tomoさん「天満橋駅指定なのに光らなかった」:
       *   通勤圏展開前の**指定駅**（希望エリア＋通勤の目的駅）。案内はこれを先に光らせる。
       */
      const primary_stations = [];
      const _pushPrimary = (raw) => {
        if (!raw) return;
        let part = String(raw).replace(/駅$/, "").trim();
        if (!part) return;
        let st = resolveStation(part);
        if (!st) {
          const _pfx = resolveWithLinePrefixes(part);
          if (_pfx?.type === "station") st = _pfx.resolved;
        }
        if (st && !primary_stations.includes(st)) primary_stations.push(st);
      };
      if (currentAreaMode === "station") {
        const resolvedStations = [];
        // 駅名ページのDOM表記エイリアス（難波=漢字→南海、なんば=ひらがな→大阪メトロ）
        const _STATION_DOM_ALIASES = { "難波": "なんば", "なんば": "難波" };
        for (const part of areaParts) {
          // v2.5.76: 市・区で終わる語（守口市・吹田市・茨木市…）は地域＝駅名にしない（「〇〇駅」・路線名つき・手直しは駅）
          if (!_axStationOk(part, adjAreaClean)) continue;
          // 都市名・府県名トークンは駅名として station_names に追加しない
          const _SNAME_SKIP = new Set(["大阪", "大阪府", "東京", "京都", "神戸", "兵庫", "奈良", "大阪市"]);
          if (_SNAME_SKIP.has(part)) continue;
          // 路線名トークン（例: 阪急千里線・御堂筋線）→ その路線の全駅を展開してstation_namesに追加
          // ※ 沿線モーダル（label.one_line）は不安定なため、駅個別選択方式で代替する
          // ※ LEARNED_STATION_MAP で路線名が誤学習されても station_names には混入させない
          if (part.endsWith("線") && !STATION_LINE_MAP[part]) {
            const lineStations = getStationsForLine(part);
            if (lineStations.length > 0) {
              lineStations.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
              continue;
            }
            if (lineNameToRouteId(part)) continue; // 駅一覧が取れない場合もスキップ（station_map汚染防止）
          }
          let station = resolveStation(part);
          if (!station) {
            // 「阪急茨木市」「JR高槻」等: resolveStation は "市" サフィックスガードで null を返すため
            // resolveWithLinePrefixes でプレフィックス除去後に再解決する
            const _pfxR = resolveWithLinePrefixes(part);
            if (_pfxR?.type === "station") station = _pfxR.resolved;
          }
          if (station) {
            resolvedStations.push(station);
            if (!realpro_station_names.includes(station)) realpro_station_names.push(station);
            if (!primary_stations.includes(station)) primary_stations.push(station);
            // 漢字↔ひらがなエイリアスも追加（難波→なんば でOsaka MetroのDOM、なんば→難波 で南海のDOM）
            const _stAlias = _STATION_DOM_ALIASES[station];
            if (_stAlias && !realpro_station_names.includes(_stAlias)) realpro_station_names.push(_stAlias);
            if (searchMode === "wide") {
              // STATION_LINE_MAP → LEARNED_STATION_MAP の順でその駅の路線を取得
              const stLines = STATION_LINE_MAP[station] || getLearnedStationLines(station) || [];
              // 4路線以上かつ同一事業者の場合のみ「広域ハブ」として隣接駅を省略
              // >1では本町(3路線)・堺筋本町(2路線)等も隣接駅が追加されないバグがあった（指示生成側と同じ>3に統一）
              const _isSameOpHub = stLines.length > 3 && deduplicateSameOperatorLines(stLines).length === 1;
              if (!_isSameOpHub) {
                const adj = getAdjacentStations(station, stLines);
                // itandi側と同じシンプルな実装: getAdjacentStationsは常に1駅隣のみ返すため
                // 旧クロスライン汚染チェック（every）は 十三→大阪梅田（京都線で1駅隣だが
                // 神戸・宝塚では2駅）等の正当な隣接駅を誤除外するバグがあった → 削除
                adj.forEach(s => {
                  if (!realpro_station_names.includes(s)) realpro_station_names.push(s);
                });
              }
            }
          }
        }
        // 2駅ペア間の中間駅を展開（「本町〜南森町」のような範囲指定に対応）
        // ガード: 〜/～/から〜までのような範囲記号がある場合のみ展開する
        // カンマ区切りの独立した駅リスト（例: 十三、野田阪神、福島）では展開しない
        const hasRangeSyntax = /[〜～]|から.{0,5}まで/.test(adjAreaClean);
        if (hasRangeSyntax) {
          for (let i = 0; i < resolvedStations.length - 1; i++) {
            const intermediate = expandStationRange(resolvedStations[i], resolvedStations[i + 1]);
            intermediate.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
          }
        }
      }
      // 2026-09-29 v2.5.39 通勤の到達時間で駅を選ぶ（列＋希望エリアの文・乗り換え1回まで）。駅とその沿線を入れ、駅モードに昇格
      //   旧: 下の transitRe（「まで電車で30分」の「で」を読めず・通勤の列を読まない・古い路線図）。到達時間が読めない時だけ旧のまま
      let _commuteAudit = null;
      // 通勤の目的駅も指定駅（展開の前に残す）
      _pushPrimary(c.commute_station);
      // 手で駅欄を編集した回（一時調整優先＝computeTempAdjOverride が station）はスタッフの指定を優先して広げない（欄の中身は preload で登録の条件が入るので「欄が空でない」では判定しない）
      const _reach = planCommuteReachFor(c, adjAreaClean, _tempAdjOverride === "station");
      if (_reach) {
        _commuteAudit = _reach.audit;
        if (_reach.plan.extStations.length > 0) {
          _reach.plan.extStations.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
          _reach.plan.lines.forEach(l => { const r = lineNameToRouteId(l); if (r && !route_ids.includes(r)) route_ids.push(r); });
          if (currentAreaMode !== 'station') {
            currentAreaMode = 'station';
            updateAreaModeUI && updateAreaModeUI();
          }
          console.log("[AX] 通勤の到達時間で駅を選択: " + _reach.summary);
        } else {
          console.log("[AX] 通勤の条件はあるが駅は広げない: " + _reach.summary);
        }
      }
      // ★ station/ward モードに関わらず常に実行: 通勤時間パターン（「梅田から20分以内」等）のDijkstra展開
      // ward モードに切り替わっても Dijkstra で駅を展開し、強制的に station モードに昇格させる
      if (!_reach) {
        const transitRe = /([^\s、。,　]{1,10}?)駅?(?:まで|から)(徒歩|電車|バス|歩いて)?(\d+)分/g;
        let _tm;
        while ((_tm = transitRe.exec(adjAreaClean)) !== null) {
          let tgt = _tm[1].replace(/駅$/, '').trim();
          const modeStr = _tm[2] || '';
          const maxMin  = parseInt(_tm[3], 10);
          for (const _pfx of LINE_PREFIXES_TO_STRIP) {
            if (tgt.startsWith(_pfx) && tgt.length > _pfx.length) { tgt = tgt.slice(_pfx.length).trim(); break; }
          }
          if (!tgt || !(maxMin > 0) || maxMin > 90) continue;
          const isWalkMode = modeStr === '徒歩' || modeStr === '歩いて';
          if (isWalkMode) {
            const hubSt = (STATION_HUB_MAP && STATION_HUB_MAP[tgt]) ? STATION_HUB_MAP[tgt] : [tgt];
            hubSt.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
          } else {
            if (typeof getStationNamesWithinMinutes === 'function') {
              // 梅田・難波等のハブ駅は複数の物理駅(阪急・JR・地下鉄等)を含む→全hub駅からDijkstraしてマージ
              const _hubStations = (STATION_HUB_MAP && STATION_HUB_MAP[tgt]) ? STATION_HUB_MAP[tgt] : [tgt];
              const _reachedSet = new Set();
              _hubStations.forEach(function(hubSt) {
                getStationNamesWithinMinutes(hubSt, maxMin).forEach(function(s) { _reachedSet.add(s); });
              });
              const _reached = Array.from(_reachedSet);
              _reached.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
              // 駅が見つかった場合は ward モードでも station モードに強制昇格
              if (_reached.length > 0 && currentAreaMode !== 'station') {
                currentAreaMode = 'station';
                updateAreaModeUI && updateAreaModeUI();
              }
            }
          }
        }
      }

      // API補完: 路線名→駅一覧を station_names に追加（currentAreaMode に関わらず実行）
      // isKnownStation で検証: 地域名・町字名がAIにより駅と誤分類されても混入しない（堀江等の防止）
      // ※ currentAreaMode === "station" 条件を削除: route_idsのみ返りstation_namesが空の場合に
      //   APIが駅名を補完していても除外されてしまうBug2-root-2を修正
      // 手動で駅を指定している場合はAPIの駅名を追記しない（指定外の駅が混入するバグ修正）
      if (apiData?.realpro?.station_names?.length > 0 && !_adjStation_rp) {
        apiData.realpro.station_names.forEach(s => {
          if (realpro_station_names.includes(s)) return;
          if (isKnownStation(s)) {
            realpro_station_names.push(s);
          } else {
            console.log('[AX] リアプロ API補完: 非駅トークンを除外:', s);
          }
        });
        // 駅が追加された場合: city_codes がない場合のみ station モードに昇格
        // city_codes がある（大阪市内など地域指定）場合は badge の地域判定を尊重してフリップしない
        if (realpro_station_names.length > 0 && currentAreaMode !== 'station'
            && (apiData?.realpro?.city_codes ?? []).length === 0) {
          currentAreaMode = 'station';
          updateAreaModeUI && updateAreaModeUI();
          console.log('[AX] リアプロ API補完: 駅発見 → station モードに昇格');
        }
      }

      // 「梅田まで電車1本」: 梅田・大阪梅田等に乗り換えなしで着く全沿線を選び、その沿線の駅をすべて選択する
      // （旧: 「梅田」1駅だけが駅指定され、沿線の他の駅が検索対象から漏れていた）
      // 手動で駅を入力した場合・地域モードを手動で選んだ場合はスタッフの指定を優先する
      let _selectAllLineStations = false;
      const _direct = resolveDirectCommute(adjAreaClean);
      if (_direct && !_adjStation_rp && _lockedMode !== "ward" && !(_areaModeSource === "user" && currentAreaMode === "ward")) {
        _selectAllLineStations = true;
        _direct.route_ids.forEach(r => { if (!route_ids.includes(r)) route_ids.push(r); });
        _direct.hub_stations.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
        if (currentAreaMode !== "station") {
          currentAreaMode = "station";
          updateAreaModeUI && updateAreaModeUI();
        }
        console.log("[AX] 電車1本: " + _direct.targets.join("・") + " に乗り換えなしの沿線 → 駅をすべて選択", _direct.lines);
      }

      // 2026-12-08: サーバー area_plan の駅名・realpro_lines をそのまま使う（言い換え・isKnownStation で絞らない）。
      //   missing の駅だけ従来どおり拡張で直す。手で駅／所在地を選んだ回はスタッフ指定を優先。
      if (_tierAreaPlan(apiData && apiData.area_plan) && (!_adjStation_rp || _bulkTier2Fill()) && _lockedMode !== "ward" && !(_areaModeSource === "user" && currentAreaMode === "ward")) {
        const _Rrp = (typeof SUMORA_RESOLUTION !== "undefined" && SUMORA_RESOLUTION) || null;
        const _planRpUse = _tierAreaPlan(apiData && apiData.area_plan);
        const _fromPlan = _Rrp && _Rrp.conditionsFromAreaPlan
          ? _Rrp.conditionsFromAreaPlan(_planRpUse, "realpro")
          : null;
        if (_fromPlan && _fromPlan.ok) {
          const _missRp = new Set((_fromPlan.missing && (_fromPlan.missing.realpro || _fromPlan.missing.reins)) || []);
          const _planSt = (_fromPlan.station_names || []).filter((s) => !_missRp.has(s));
          const _planRoutes = _fromPlan.route_ids || [];
          const _linesMode = _planRpUse && _planRpUse.mode === "lines";
          if (_planSt.length > 0 || (_linesMode && _planRoutes.length > 0) || (_fromPlan.realpro_lines || []).length) {
            realpro_station_names.length = 0;
            _planSt.forEach((s) => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); });
            route_ids.length = 0;
            _planRoutes.forEach((r) => { if (!route_ids.includes(r)) route_ids.push(r); });
            _stationVia = "area_plan";
            city_codes.length = 0;
            _selectAllLineStations = _linesMode;
            if (currentAreaMode !== "station") {
              currentAreaMode = "station";
              updateAreaModeUI && updateAreaModeUI();
            }
            console.log("[AX] area_plan そのまま: 駅 " + realpro_station_names.length + "・路線 " + route_ids.length);
          }
        }
      }

      // 地名マップから町字レベルのトークンを検索（駅モード時はスキップ：所在地フィールドに入らないようにする）
      const neighPart = currentAreaMode === "station" ? null : (areaParts.find(p =>
        NEIGHBORHOOD_WARD_MAP[p] && !STATION_LINE_MAP[p] &&
        !p.endsWith("区") && !p.endsWith("市")  // 区名・市名はcity_codesで処理するためスキップ
      ) || null);
      // detail_area: 町字名はピンポイントのみ（例:「喜連西」）
      const detailNeighborhood = (searchMode === "pinpoint" && neighPart) ? neighPart : null;
      // detail_ward: detail_areaがある時だけモーダルを使う
      // 区名だけの場合はcity_codesの直接チェックで複数区を同時選択（例:北区+福島区）
      const detailWard = detailNeighborhood ? resolveWard(neighPart) : null;

      // town_names (Supabase property_customers.town_names): 複数町字指定
      // TOWN_CODE_MAP 逆引きで ward を特定 → detail_ward を上書き設定してモーダルを開く
      const customerTownNames = (c.town_names && c.town_names.length > 0) ? c.town_names : null;
      let townNamesDetailWard = null;
      if (customerTownNames) {
        const firstTown = customerTownNames[0];
        for (const ward of Object.keys(TOWN_CODE_MAP || {})) {
          if (TOWN_CODE_MAP[ward][firstTown]) { townNamesDetailWard = ward; break; }
        }
      }
      const effectiveDetailWard = townNamesDetailWard || detailWard;
      // town_names 使用時は detail_area 不要（STEP5 で townNamesForStep5 を全てクリック）
      const effectiveDetailArea = customerTownNames ? null : detailNeighborhood;

      // 広げて検索：賃料上限を自動拡張
      // preloadAdjFormで初期値が入るためadjRentMaxは常にtruthy。
      // お客さんのデフォルト値と異なる場合のみ手動変更とみなす。
      const rpRentDefault = c.rent_max || c.max_rent || null;
      const rpRentManualChanged = adjRentMax && rpRentDefault && Number(adjRentMax) !== rpRentDefault;
      const rpEffectiveRentMax = (() => {
        if (!adjC.rent_max) return null;
        if (rpRentManualChanged) return Number(adjRentMax);
        // v2.5.79: 家賃の上限が「必ず」のお客様は広げても上げない（wide-rent.js）
        if (searchMode === "wide" && !(self.AxlxWideRent && self.AxlxWideRent.rentMust(c))) {
          const buffer = adjC.rent_max <= 100000 ? 5000 : 10000;
          return adjC.rent_max + buffer;
        }
        return adjC.rent_max;
      })();

      const rpUnknownTokens = computeUnknownTokens(adjAreaClean);
      showUnknownWarn(rpUnknownTokens); // クリック後も最新状態で更新

      // adjacent_ok: 顧客の主エリアに隣接する市区コードを city_codes に追加
      if (c.adjacent_ok && typeof ADJACENT_AREA_MAP !== 'undefined') {
        const mainWards = new Set();
        // town_names から主エリアを特定
        if (customerTownNames) {
          for (const ward of Object.keys(TOWN_CODE_MAP || {})) {
            if (customerTownNames.some(t => TOWN_CODE_MAP[ward][t])) mainWards.add(ward);
          }
        }
        // city_codes に含まれるエリアも考慮
        for (const [wardName, code] of Object.entries(WARD_CODE_MAP || {})) {
          if (city_codes.includes(code)) mainWards.add(wardName);
        }
        // 隣接エリアのコードを追加
        for (const ward of mainWards) {
          for (const adj of (ADJACENT_AREA_MAP[ward] || [])) {
            const adjCode = WARD_CODE_MAP[adj];
            if (adjCode && !city_codes.includes(adjCode)) city_codes.push(adjCode);
          }
        }
      }

      // 指定駅の路線ID（案内が先に光らせる路線）
      const primary_route_ids = [];
      primary_stations.forEach((st) => {
        (getHubLines(st) || []).forEach((l) => {
          const id = lineNameToRouteId(l);
          if (id && !primary_route_ids.includes(id)) primary_route_ids.push(id);
        });
      });
      // 指定駅を station_names 先頭・指定路線を route_ids 先頭へ
      if (primary_stations.length) {
        const _ps = new Set(primary_stations);
        realpro_station_names.splice(
          0,
          realpro_station_names.length,
          ...primary_stations,
          ...realpro_station_names.filter((s) => !_ps.has(s)),
        );
      }
      if (primary_route_ids.length) {
        const _pr = new Set(primary_route_ids);
        route_ids.splice(
          0,
          route_ids.length,
          ...primary_route_ids,
          ...route_ids.filter((r) => !_pr.has(r)),
        );
      }
      // ★ 2026-11-22: 駅名はあるのに route_ids 空で送ると page-script が station_no_route で止まる
      //   （area_plan が路線を空で上書きする等）。駅→沿線地図で補完する。
      if ((_lockedMode || currentAreaMode) === "station" && realpro_station_names.length && route_ids.length === 0) {
        realpro_station_names.forEach((st) => {
          (getHubLines(st) || []).forEach((l) => {
            const id = lineNameToRouteId(l);
            if (id && !route_ids.includes(id)) route_ids.push(id);
          });
        });
        console.log("[AX] 駅名から沿線を補完:", route_ids.length + "本", route_ids.slice(0, 12));
      }
      // ★ 2.8.329 #1678: 線の名前の切れ端（「御堂筋」）を駅として送らない（駅の画面で「御堂筋線」の字を押しに行って迷った）
      try {
        const _lineFrag = realpro_station_names.filter(s => !STATION_LINE_MAP[s] && !(LEARNED_STATION_MAP[s]?.realpro_lines?.length) && lineRangeKey(s));
        if (_lineFrag.length) {
          const _lf = new Set(_lineFrag);
          realpro_station_names.splice(0, realpro_station_names.length, ...realpro_station_names.filter(s => !_lf.has(s)));
          primary_stations.splice(0, primary_stations.length, ...primary_stations.filter(s => !_lf.has(s)));
          console.log("[AX] 線の名前の切れ端を駅から外した:", _lineFrag);
        }
      } catch (_) {}
      // ★ 2.8.329 「御堂筋沿線（中津〜本町）」: 沿線は区間の線だけ・駅は区間の全部（端も含む）
      try {
        let _rangeSpecs = lineRangeSpecs(adjAreaClean);
        if (!_rangeSpecs.length) {
          // 欄には区間を展開した駅（中津・梅田…）が入っている事がある → 登録の希望エリアから区間を読む（駅が揃っている時だけ）
          _rangeSpecs = lineRangeSpecs(c.desired_area || c.area || "")
            .filter(sp => sp.stations.every(s => realpro_station_names.includes(s)));
        }
        if (_rangeSpecs.length && (_lockedMode || currentAreaMode) === "station") {
          _rangeSpecs.forEach(sp => sp.stations.forEach(s => { if (!realpro_station_names.includes(s)) realpro_station_names.push(s); }));
          const _routesOf = (st) => (getHubLines(st) || []).map(l => lineNameToRouteId(l)).filter(Boolean);
          const _keepR = _reach && _reach.plan ? (_reach.plan.lines || []).map(l => lineNameToRouteId(l)).filter(Boolean) : [];
          const _rr = restrictRangeRoutes(route_ids, realpro_station_names, _rangeSpecs, _routesOf, _keepR);
          route_ids.splice(0, route_ids.length, ..._rr);
          const _pr2 = restrictRangeRoutes(primary_route_ids, realpro_station_names, _rangeSpecs, _routesOf, _keepR)
            .filter(r => route_ids.includes(r));
          primary_route_ids.splice(0, primary_route_ids.length, ..._pr2);
          console.log("[AX] 沿線の区間: " + _rangeSpecs.map(sp => sp.key + "（" + sp.stations.join("・") + "）").join(" / ") + " → 路線 " + route_ids.join(","));
        }
      } catch (_e) { console.warn("[AX] 沿線の区間の処理で失敗:", _e); }
      console.log('[AX] autofill送信:', {
        area_mode:       _lockedMode || currentAreaMode,
        primary_stations: primary_stations.slice(),
        station_names:   realpro_station_names.slice(0, 20),
        station_n:       realpro_station_names.length,
        route_ids:       route_ids.slice(0, 12),
        city_codes:      city_codes.slice(),
        area:            adjAreaClean.slice(0, 40),
        area_min:        adjAreaMin ? Number(adjAreaMin) : (c.floor_area_min || c.area_min || null),
        area_max:        adjAreaMax ? Number(adjAreaMax) : (c.floor_area_max || null),
        structure_types: adjC.structure_types || null,
        building_age:    adjC.building_age || null,
        floor_plan:      adjC.floor_plan || null,
      });
      const _rpConditions = _auditTagWith(_auditCtx_rp, "realpro", selectedCustomer || c, {
          tierRank:      _bulkTier2Fill() ? 2 : 1,
          area_mode:     _lockedMode || currentAreaMode,
          rent_min:      readAdjRentMin(c, rpEffectiveRentMax),
          rent_max:      rpEffectiveRentMax,
          walk_minutes:  adjC.walk_minutes || apiData?.suggested_walk_minutes || null,
          floor_plan:    adjC.floor_plan,
          is_wide:       searchMode === "wide",
          building_age:  adjC.building_age
            ? (searchMode === "wide" ? adjC.building_age + 5 : adjC.building_age)
            : null,
          city_codes,
          route_ids,
          station_names: realpro_station_names,
          _station_via: _stationVia,
          _station_aliases: _learnedStationAliases,
          primary_stations: primary_stations.slice(),
          primary_route_ids: primary_route_ids.slice(),
          select_all_line_stations: _selectAllLineStations,
          // 2026-09-29 v2.5.39 通勤の到達時間で選んだ駅（数だけ・点検の記録用。page-script は多数の駅の押し方・止まった時の進め方に使う）
          commute:       _commuteAudit,
          detail_area:   effectiveDetailArea,
          detail_ward:   effectiveDetailWard,
          town_names:    customerTownNames,
          area_min:        adjAreaMin ? Number(adjAreaMin) : (c.floor_area_min || c.area_min || c.min_area || parseAreaMin(c.floor_plan || c.layout) || parseAreaMin(c.preferences) || parseAreaMin(c.other_requests) || null),
          area_max:        adjAreaMax ? Number(adjAreaMax) : (c.floor_area_max || null),
          structure_types: adjC.structure_types,
          pet_ok: adjPet,
          /**
           * ★ 2026-11-16: adj 未チェックでも顧客希望（detectShikireiFlag）があれば true。
           *   旧は adj だけ → 自動で敷礼なしが画面に入らなかった。
           */
          shikirei_free: !!(document.getElementById("adj-shikirei-free")?.checked) || detectShikireiFlag(c),
          prefer_no_shikirei: detectShikireiFlag(c),
          rp_update_days: adjUpdateDays ? Number(adjUpdateDays) : null,
          // 2026-09-27 自動便だけ（手動は null＝今までどおり）: sort_order="updated" で page-script が並び替えを既定（更新順）へ戻す
          sort_order: _autoSort,
          max_pages: _autoMaxPages,
          unknown_tokens: rpUnknownTokens.length > 0 ? rpUnknownTokens : null,
          // 2026-10-01 竹内「何でお客さん名が分かっていないのか」: 中継役（underbar.js）は条件だけを page-script に渡すので、
          //   案内モード（realpro-guide.js）が誰の検索か分からず送付済みの部屋を隠せなかった → 条件にお客様を載せる（page-script の入力は使わない欄）
          customer_id:   c.id || null,
          customer_name: c.customer_name || null,
      });
      // ページリロード後も自動送信が再開できるよう、リセット前にフラグ・スコア・記録を確定させる（underbar iframe はリセットのページ再読み込みで消えるため）
      try {
        chrome.storage.local.get(["guideMode"], function (_gm) {
          if (_isAutoModeNow()) { /* 自動モードは置く */ }
          else if (!_gm || _gm.guideMode !== false || (self.AxlxModeCore && self.AxlxModeCore.GUIDE_ONLY)) { try { chrome.storage.session.remove("axlx_pending_auto_send"); } catch (_) {} return; }
          chrome.storage.session.set({ axlx_pending_auto_send: {
            customerId:   c.id || null,
            customerName: c.customer_name || null,
            conditions:   buildCustomerConditionsString(c),
            ts:           Date.now(),
          } });
        });
      } catch (_) {}
      try {
        chrome.storage.session.set({ axlx_score_data: {
          rent_max:             rpEffectiveRentMax,
          walk_minutes:         adjC.walk_minutes || apiData?.suggested_walk_minutes || null,
          floor_plan:           adjC.floor_plan || null,
          building_age:         adjC.building_age || null,
          area_min:             adjAreaMin ? Number(adjAreaMin) : (c.floor_area_min || c.area_min || c.min_area || parseAreaMin(c.preferences) || parseAreaMin(c.other_requests) || null),
          customer_name:        c.customer_name,
          property_customer_id: c.id || null,
          initial_cost_limit:   c.initial_cost_limit || null,
          prefer_no_shikirei:   detectShikireiFlag(c),
          ng_points:            c.ng_points || null,
          pet_ok:               c.pet === true || c.pet === 'true' || false,
          admin_fee_max:        c.admin_fee_max || null,
          rp_update_days:       adjUpdateDays ? Number(adjUpdateDays) : null,
          last_touch_date:      lastPropertyTouchDateJst(c) || null,
        }});
      } catch (_) { /* ignore */ }
      try { _axPipelineStart(c, "realpro"); } catch (_) {}
      recordSearchForSelected("realpro");

      autofillBtn.textContent = "⏳ 検索中...";
      autofillBtn.classList.remove("done");
      autofillBtn.classList.add("searching");
      autofillBtn.disabled = true;

      // ★ 手動単発の自動検索でも、一括と同じく条件投入前にリセットボタンで空を確認する（リロードで iframe が消えても background が autoFillAfter で自動入力を引き継ぐ）
      let _dispatchedByBg = false;
      if (!isAutomated && _isAutoModeNow()) {
        try {
          autofillBtn.textContent = "⏳ 前の条件を確認中...";
          const _rr = await new Promise((resolve) => {
            let _done = false;
            const _tmo = setTimeout(() => { if (!_done) { _done = true; resolve(null); } }, 45000);
            try {
              chrome.runtime.sendMessage({
                type: "axlx-reset-before-fill",
                customer: { id: c.id || null },
                runId: (_rpConditions && _rpConditions._audit_run_id) || null,
                autoFillAfter: {
                  customerId: (c && c.id) ? String(c.id) : null,
                  conditions: _rpConditions,
                  source: isAutoSendAll ? "flagged_batch" : "manual",
                },
              }, (res) => {
                void chrome.runtime.lastError;
                if (!_done) { _done = true; clearTimeout(_tmo); resolve(res || null); }
              });
            } catch (_) {
              if (!_done) { _done = true; clearTimeout(_tmo); resolve(null); }
            }
          });
          _dispatchedByBg = !!(_rr && _rr.dispatched);
        } catch (_) {}
      }
      autofillBtn.textContent = "⏳ 検索中...";
      if (!_dispatchedByBg) {
        window.parent.postMessage({
          from: "aixlinx-underbar",
          action: "autofill",
          source: isAutoSendAll ? "flagged_batch" : (isAutomated ? "automated" : "manual"),
          // ★ 2026-11-19 (2.8.126) audit 1535: 手動の単発は誰の入力か（番号）をページへ渡していなかった（now_customer cid=-）。
          //   → 別の一括が「番号の無い入力中」を見て上書き・タブ読み直しをしてしまった。番号を載せる。
          customerId: (c && c.id) ? String(c.id) : null,
          // 2026-09-25 検索の点検: ブレインの時だけ started を送り run_id を載せる（_auditTag）
          conditions: _rpConditions,
        }, "*");
      }
      clearTimeout(_fillDoneWatchdog);
      _fillDoneWatchdog = setTimeout(() => {
        const _b = document.getElementById("autofill-btn");
        if (_b && _b.classList.contains("searching")) {
          _b.textContent = "🔍 リアプロで自動検索";
          _b.classList.remove("searching", "done");
          _b.disabled = false;
          console.warn("[AX] fill-done UIタイムアウト: 180秒以内に完了通知なし（fill本体は継続し得る）");
        }
      }, 180000);
    };
  } else if (siteKey === "reins") {
    adjForm.style.display = "block";
    const c0 = selectedCustomer;
    preloadAdjForm(c0);
    wireAdjSaveBtn(c0);
    setupAreaModeSelector(c0, "reins");
    const _supAtOpen_rn = _adjRestoreSuppressed;
    _freshPreloadPromise = fetchFreshCustomer(c0?.id).then(fresh => {
      if (!fresh) return;
      syncFreshToCache(fresh);
      if (_searchOverrideHeld(fresh.id)) return; // AIXツールの指示の回（欄と軸を戻さない）
      _withRestoreSuppressed(_supAtOpen_rn, () => {
        preloadAdjForm(c0);
        wireAdjSaveBtn(c0);
        setupAreaModeSelector(c0, "reins");
      });
    });
    autofillBtn.style.display = "block";
    autofillBtn.textContent = "⚡ REINSに自動入力";
    autofillBtn.className = "autofill-btn";
    autofillBtn.onclick = async () => {
      const _auditCtx_re = _clickAuditCtx(autofillBtn); // v2.5.48 await 前に取得
      const adjC = buildAdjCustomer(c0);
      renderInstrSteps("reins", adjC);

      // ボタン押下が絶対ルール: currentAreaMode で駅 or 地域を決定
      const rawArea = (adjC.desired_area || adjC.area || "").trim();
      // ブレイン経由: resolve-area + 送付履歴 + 除外リストを1本で取得
      const apiData = adjC.id
        ? await fetchBrainSearchParams(adjC.id, rawArea)
        : await resolveAreaWithAPI(rawArea, "auto", adjC.id);

      // 自動判定モードの場合のみ: API結果でモードを補正（手動クリック済みは無視）
      if (_areaModeSource === "auto" && apiData?.realpro) {
        const _hasApiSt = (apiData.realpro.station_names?.length > 0) || (apiData.realpro.route_ids?.length > 0);
        const _hasApiWd = (apiData.realpro.city_codes?.length > 0);
        if (_hasApiSt && !_hasApiWd && currentAreaMode !== "station") {
          currentAreaMode = "station";
          document.getElementById("btn-mode-station")?.classList.add("active");
          document.getElementById("btn-mode-ward")?.classList.remove("active");
        } else if (_hasApiWd && !_hasApiSt && currentAreaMode !== "ward") {
          currentAreaMode = "ward";
          document.getElementById("btn-mode-ward")?.classList.add("active");
          document.getElementById("btn-mode-station")?.classList.remove("active");
        }
      }

      // 臨機応変フォールバック(reins): API補正後に現在モードでローカル解決できるかを確認
      // （API未呼出ケース / needApi=false でAPIモード補正がスキップされた場合をカバー）
      if (_areaModeSource === "auto") {
        const _rLocal = buildAreaRouteCodes({ desired_area: rawArea }, currentAreaMode);
        const _rEmpty = currentAreaMode === "station" ? _rLocal.route_ids.length === 0 : _rLocal.city_codes.length === 0;
        if (_rEmpty) {
          const _altMode = currentAreaMode === "station" ? "ward" : "station";
          const _rAlt = buildAreaRouteCodes({ desired_area: rawArea }, _altMode);
          const _rAltHas = _altMode === "station" ? _rAlt.route_ids.length > 0 : _rAlt.city_codes.length > 0;
          if (_rAltHas) {
            console.log(`[AX] 臨機応変(reins): ${currentAreaMode}→${_altMode} 補正`);
            currentAreaMode = _altMode;
            document.getElementById("btn-mode-station")?.classList.toggle("active", _altMode === "station");
            document.getElementById("btn-mode-ward")?.classList.toggle("active", _altMode === "ward");
          }
        }
      }

      const areaToks = parseAreaTokens(rawArea);
      const isStationMode = currentAreaMode === "station";

      // 駅モードのみ: 駅ごとに沿線を対応させたペア配列を構築（最大3駅）
      const reinsStationPairs = [];
      const _reinsLineCpRe = /^(?:阪急|阪神|南海|近鉄|JR|京阪|大阪メトロ|地下鉄)/;
      if (isStationMode) {
        for (const tok of areaToks) {
          // lookup: そのまま → [町村]除去 → 会社名プレフィックス除去 → 両方除去
          const _vs = [tok, tok.replace(/[町村]$/, ""), tok.replace(_reinsLineCpRe, ""), tok.replace(_reinsLineCpRe, "").replace(/[町村]$/, "")];
          const key = _vs.find(v => STATION_LINE_MAP[v]) || null;
          const lines = key ? (STATION_LINE_MAP[key] || []) : [];
          let reinsLine = null;
          if (lines.length > 0) {
            reinsLine = REINS_LINE_MAP[lines[0]] || lines[0];
          } else if (LEARNED_STATION_MAP[key]?.reins_line) {
            // 学習済みマップからReins路線名を取得
            reinsLine = LEARNED_STATION_MAP[key].reins_line;
          } else if (LEARNED_STATION_MAP[tok]?.reins_line) {
            reinsLine = LEARNED_STATION_MAP[tok].reins_line;
          } else {
            // 路線名として直接マッチング（「堺筋線」→「大阪メトロ堺筋線」等）
            reinsLine = Object.values(REINS_LINE_MAP).find(v => v === tok || v.endsWith(tok)) || null;
          }
          if (reinsLine && !reinsStationPairs.some(p => p.line === reinsLine)) {
            // key が確定している場合のみ実際の駅名として使用
            const isRealStation = !!key;
            reinsStationPairs.push({ line: reinsLine, station: isRealStation ? key : null });
          }
          if (reinsStationPairs.length >= 3) break;
        }
      }
      // 2026-09-29 v2.5.39 通勤の到達時間: 駅モードなら沿線×「◯駅〜◯駅」の範囲（駅の多い沿線から3つ）で置き換える
      //   旧は目的の駅そのもの（「梅田」1駅）だけ入れていた。手で駅を入れた時は今まで通り
      let _commuteAudit_rn = null;
      const _reachRn = isStationMode ? planCommuteReachFor(c0, rawArea, computeTempAdjOverride() === "station") : null;
      if (_reachRn) {
        _commuteAudit_rn = _reachRn.audit;
        const _segs = _reachRn.plan.segments.filter(sg => sg.from && sg.to).slice(0, 3);
        if (_segs.length) {
          reinsStationPairs.length = 0;
          _segs.forEach(sg => reinsStationPairs.push({ line: REINS_LINE_MAP[sg.line] || sg.line, station: sg.from, station_to: sg.to }));
          console.log("[AX] reins 通勤の到達時間で沿線×駅の範囲: " + _reachRn.summary, reinsStationPairs);
        }
      }
      // API補完: 路線名トークン由来の REINS 路線名ペアを追加（上記ループで見逃した路線）
      if (isStationMode && apiData?.reins?.station_pairs) {
        apiData.reins.station_pairs.forEach(p => {
          if (reinsStationPairs.length < 3 && !reinsStationPairs.some(x => x.line === p.line)) {
            reinsStationPairs.push(p);
          }
        });
      }
      const reinsLine = reinsStationPairs[0]?.line || null;

      const adjPet     = document.getElementById("adj-pet")?.checked ?? false;
      const adjAreaMax = document.getElementById("adj-area-max")?.value || "";
      const adjAreaMin = document.getElementById("adj-area-min")?.value || "";
      const adjRegDate = document.getElementById("adj-reg-date")?.value || "";
      const conditions = {
        rent_max:       adjC.rent_max || null,
        rent_min:       adjC.rent_min || null,
        walk_minutes:   adjC.walk_minutes || apiData?.suggested_walk_minutes || null,
        floor_plan:     adjC.floor_plan || null,
        building_age:   adjC.building_age || null,
        is_wide:        searchMode === "wide",
        area_min:       adjAreaMin ? Number(adjAreaMin) : (adjC.floor_area_min || parseAreaMin(adjC.floor_plan) || parseAreaMin(adjC.preferences) || parseAreaMin(adjC.other_requests) || null),
        area_max:       adjAreaMax ? Number(adjAreaMax) : (adjC.floor_area_max || null),
        reins_station_pairs: isStationMode ? reinsStationPairs : [],
        reins_line:     isStationMode ? reinsLine : null,
        // 2026-09-29 v2.5.39 通勤の到達時間で選んだ駅（数だけ・点検の記録用）
        commute:        _commuteAudit_rn,
        station_name:   isStationMode ? (reinsStationPairs[0]?.station || null) : null,
        ward_name:      !isStationMode ? rawArea : null,
        // 区ごとに1行ずつ入れるため、解決済みフル区名の配列を渡す（最大3件）
        ward_names:     !isStationMode ? (() => {
          let wards = areaToks.map(tok => {
            const r = resolveWard(tok);
            if (r) return r;
            if (WARD_CODE_MAP[tok]) return tok;
            return null;
          }).filter(Boolean);
          // API補完: 概念エリア名・ベクトル検索で解決した区名を追加（未読だったフィールドを反映）
          if (apiData?.reins?.ward_names) {
            apiData.reins.ward_names.forEach(w => { if (!wards.includes(w)) wards.push(w); });
          }
          // 地域モード+広げて検索: 難波/心斎橋エリアは中央区・浪速区・西区を全域追加
          if (searchMode === "wide") wards = expandNambaWards(wards);
          return wards.slice(0, 3);
        })() : [],
        pet_ok:         adjPet,
        reins_reg_date: adjRegDate || null,
      };

      // スコアオーバーレイ用に有効条件（adj後）で上書き保存
      try {
        chrome.storage.session.set({ axlx_score_data: {
          rent_max:             conditions.rent_max,
          walk_minutes:         conditions.walk_minutes || null,
          floor_plan:           conditions.floor_plan || null,
          building_age:         conditions.building_age || null,
          area_min:             conditions.area_min || null,
          customer_name:        c0.customer_name,
          property_customer_id: c0.id || null,
          initial_cost_limit:   c0.initial_cost_limit || null,
          prefer_no_shikirei:   detectShikireiFlag(c0),
          ng_points:            c0.ng_points || null,
          pet_ok:               c0.pet === true || c0.pet === 'true' || false,
          admin_fee_max:        c0.admin_fee_max || null,
        }});
      } catch (_) { /* ignore */ }
      console.log('[AX] reins autofill送信:', {
        station_pairs: conditions.reins_station_pairs,
        ward_names:    conditions.ward_names,
        area_min:      conditions.area_min,
        area_max:      conditions.area_max,
        building_age:  conditions.building_age,
        floor_plan:    conditions.floor_plan,
      });
      // 2026-09-25 検索の点検: ブレインの時だけ started を送り run_id を載せる
      _auditTag("reins", c0, conditions, _auditCtx_re);
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]) return;
        chrome.tabs.sendMessage(tabs[0].id, {
          type: "axlx-reins-autofill",
          conditions,
        }, () => {
          if (chrome.runtime.lastError) {
            console.warn("[popup] sendMessage failed:", chrome.runtime.lastError.message);
            autofillBtn.textContent = "⚠ REINSのタブで開いてください";
            autofillBtn.classList.remove("done");
            return;
          }
        });
      });

      // 検索日時をサイト別に記録（fire-and-forget）
      if (selectedCustomer?.id) {
        const _mode = searchMode === "wide" ? "w" : "p";
        const _sh = Object.assign({}, selectedCustomer.search_history || {});
        _sh["reins_" + _mode] = new Date().toISOString();
        const _srchField = searchMode === "wide" ? "last_wide_search_at" : "last_pinpoint_search_at";
        const _now = new Date().toISOString();
        fetch(API_BASE + "/api/property-customers", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: selectedCustomer.id, search_history: _sh, [_srchField]: _now }),
        }).then(() => {
          const idx = allCustomers.findIndex((x) => x.id === selectedCustomer.id);
          if (idx >= 0) {
            allCustomers[idx].search_history = _sh; allCustomers[idx][_srchField] = _now;
            selectedCustomer.search_history = _sh; selectedCustomer[_srchField] = _now;
          }
          sessionStorage.removeItem(CUSTOMER_CACHE_KEY);
        }).catch(() => {});
      }
      autofillBtn.textContent = "✓ 入力しました！";
      autofillBtn.classList.add("done");
      setTimeout(() => {
        autofillBtn.textContent = "⚡ REINSに自動入力";
        autofillBtn.classList.remove("done");
      }, 3000);
    };
  } else {
    autofillBtn.style.display = "none";
    adjForm.style.display = "none";
    document.getElementById("area-mode-selector").style.display = "none";
  }

  // v2.5.88 📌 会話から物件検索（AIX【物件を探す】・🔍）のお客様: 決め手の条件をこの回だけ欄に入れる（_applyFocusClosing）
  try { _applyFocusClosing(siteKey); } catch (e) { console.warn("[AX] 決め手の条件を入れられない（登録の条件のまま）:", e); }

  showView("view-instructions");
}

function buildCopyAll(siteName, steps, c) {
  const lines = [
    `【${siteName} 検索条件】`,
    `お客さん: ${c.customer_name}`,
    "",
    ...steps.map((s) => `${s.field}: ${s.value}`),
  ];
  if (c.other_requests) lines.push(`その他要望: ${c.other_requests}`);
  return lines.join("\n");
}

// ── エリアタイプ判定（駅/地域フィルター用）─────────────────────────────
// DB の area_mode を優先。auto / 未設定時はテキストを classifyAreaTokens で判定。
// 混在（地域も駅も含む）お客さんは station も ward も true になる。
function customerMatchesAreaTypeFilter(c, filterMode) {
  const areaMode = c.area_mode || "auto";
  if (filterMode === "station") {
    if (areaMode === "station") return true;
    if (areaMode === "ward")    return false;
  } else if (filterMode === "ward") {
    if (areaMode === "ward")    return true;
    if (areaMode === "station") return false;
  }
  // auto / 不明 → computeAreaModeBadgeHtml で判定（バッジ表示と完全一致）
  const rawArea = (c.desired_area || c.area || "").trim();
  if (!rawArea) return false;
  const _badge = computeAreaModeBadgeHtml(rawArea);
  return filterMode === "station"
    ? _badge.includes("badge-area-station")
    : _badge.includes("badge-area-ward");
}

// ── 第二・第三希望の子の行（申し送り■6・2026-12-28）───────────────
/**
 * 第二希望・第三希望の行は、`profile_label` が「第二希望」「第三希望」で `parent_customer_id`（第一希望の行）を持つ。
 *   物置ほか、ほかの子の行とは別物なので、重複にはしない（独立した行としてチェックを出す）。
 *   並び・重複判定・名前はサーバーの純関数 groupSecondPrefRows（app/lib/second-pref-view.ts）と同じ形を JS で再現する。
 */
/** 第二・第三希望の行か（profile_label が「第二希望」「第三希望」で親の行がある） */
function _isPrefChildRow(c) {
  return !!c && !!c.parent_customer_id && (c.profile_label === "第二希望" || c.profile_label === "第三希望");
}
/** 子の行の段（第二希望=2・第三希望=3） */
function _prefChildRank(c) { return (c.profile_label === "第三希望") ? 3 : 2; }
/** 子の行の名札（第二希望／第三希望・子でなければ null） */
function _prefChildLabel(c) {
  if (!_isPrefChildRow(c)) return null;
  return c.profile_label === "第三希望" ? "第三希望" : "第二希望";
}
/** 物件出しで動いている状態（新規問い合わせ・毎日物件出し・物件出し）。これ以外（申込・成約・失注等）は止まっている */
var _ACTIVE_SEARCH_STATUSES = new Set(["new_inquiry", "hot", "property_search"]);
/**
 * 子の行を第一希望の行のすぐ後ろへ（第一→第二→第三・ほかの並びは変えない）。
 *   第一希望の行がこの一覧に無い子の行は、今の場所のまま（隠さない）。
 */
function _groupPrefChildRows(rows) {
  if (!Array.isArray(rows)) return rows;
  var ids = new Set(rows.map(function (r) { return String(r.id); }));
  var kids = new Map();
  rows.forEach(function (r) {
    if (!_isPrefChildRow(r) || !ids.has(String(r.parent_customer_id))) return;
    var k = String(r.parent_customer_id);
    var arr = kids.get(k) || [];
    arr.push(r);
    kids.set(k, arr);
  });
  var out = [];
  rows.forEach(function (r) {
    // 親が一覧に居る子は親の後ろに出すので、ここでは出さない
    if (_isPrefChildRow(r) && ids.has(String(r.parent_customer_id))) return;
    out.push(r);
    var cs = kids.get(String(r.id)) || [];
    cs.slice().sort(function (a, b) { return _prefChildRank(a) - _prefChildRank(b); }).forEach(function (c) { out.push(c); });
  });
  return out;
}

// ── Search + Account + AreaType + Linked filter ────────────────────
/**
 * ★ 2026-11-15 竹内さん「会話に結ばれていない new_inquiry の行（重複してできた行）は、
 *   顧客の一覧で自動検索の対象から外す」（依頼2-4）
 *
 *   ⚠ 重複してできた行＝ `parent_customer_id` を持つ子の行（会話が親に結ばれている）。
 *     これを一覧に出すと**同じお客様を2回検索**して、同じ物件を2回送る。
 *   → 一覧からは**隠さない**（人が見て気づけるように）が、**自動検索の対象からは外す**。
 *     ⚠ `_axIsAutoDuplicate` を付ける（一覧の描画と、一括検索の対象作りがこれを見る）。
 *   ⚠ `status === "new_inquiry"` でも `parent_customer_id` が無ければ**本物の新規**（対象にする）。
 */
function _axMarkAutoDuplicate(list) {
  try {
    var arr = Array.isArray(list) ? list : [];
    var byId = {};
    arr.forEach(function (c) { if (c && c.id != null) byId[String(c.id)] = c; });
    arr.forEach(function (c) {
      if (!c) return;
      var isDup = false;
      try {
        // 2026-12-28 申し送り■6: 第二・第三希望の行は重複にしない（独立した項目・チェックを出す）
        if (_isPrefChildRow(c)) {
          isDup = false;
        } else {
          var pid = c.parent_customer_id;
          // 親が一覧に居る＝この行は重複してできた子
          if (pid != null && byId[String(pid)]) isDup = true;
          // ⚠ 親が一覧に居なくても、parent があるなら重複（除外は一覧の外に居るだけ）
          else if (pid != null && String(pid) !== "") isDup = true;
        }
      } catch (_) {}
      c._axIsAutoDuplicate = isDup;
    });
    return arr;
  } catch (_) { return list; }
}

/** ★ 2.8.378 ①: 名前で探す・今日対応の時は、表示中に居ない人も探す（全員を1回読んだ物と合わせる） */
function _wantsSearchPool(q) {
  return !!((q && String(q).trim()) || todayOnly || currentAccount === "__needs_action__");
}
function getFilteredCustomers(q) {
  const _base = (_wantsSearchPool(q) && _listSearchPool) ? _mergeCustomerRows(allCustomers, _listSearchPool) : allCustomers;
  let result = _axMarkAutoDuplicate(_base);
  /**
   * ⚠ 自動検索の対象から重複を外す（依頼2-4）。
   *   ・一覧には**出す**（人が見て「これは重複」と気づける・手で消せる）
   *   ・一括検索の選択（`_axBulkTargets`）と自動便の対象からは**外す**
   *   ⚠ `todayOnly` / `needs_action` は「今日やること」なので、重複も**出さない**（やる事が二重になる）。
   */
  if (currentAccount === "__needs_action__" || todayOnly) {
    result = result.filter(function (c) { return !c._axIsAutoDuplicate; });
  }
  if (currentAccount === "__needs_action__") {
    result = result.filter(needsActionToday);
  } else {
    if (currentAccount) result = result.filter((c) => (c.account || "") === currentAccount);
    if (linkedOnly) result = result.filter((c) => c.is_linked);
  }
  if (todayOnly) result = result.filter(needsActionToday);
  // 駅/地域フィルター（混在お客さんは両方に表示）
  if (currentAreaTypeFilter) {
    result = result.filter((c) => customerMatchesAreaTypeFilter(c, currentAreaTypeFilter));
  }
  if (q && q.trim()) {
    const kw = q.trim().toLowerCase();
    result = result.filter((c) =>
      String(c.customer_name || "").toLowerCase().includes(kw) ||
      String(c.display_name || "").toLowerCase().includes(kw) ||
      (c.desired_area || "").toLowerCase().includes(kw) ||
      (c.area || "").toLowerCase().includes(kw)
    );
  }
  // 2026-12-28 申し送り■6: 第一 → 第二 → 第三 の順に、第一のすぐ後ろへ（子の行が親の後ろに並ぶ）
  return _groupPrefChildRows(result);
}

function filterCustomers(q) {
  renderList(getFilteredCustomers(q));
  if (_wantsSearchPool(q) && !_listSearchPool && _listPaging.hasMore) {
    _ensureSearchPool().then(function (pool) {
      if (!pool) return;
      try { updateTodayBanner(); } catch (_) {}
      renderList(getFilteredCustomers(document.getElementById("search-input")?.value || ""));
    });
  }
}

// ── 一括検索ツールバー ──────────────────────────────────────────────
function updateBulkToolbar() {
  const toolbar = document.getElementById("bulk-toolbar");
  const label   = document.getElementById("bulk-count-label");
  if (!toolbar) return;
  const n = selectedCustomerIds.size;
  if (n === 0) {
    toolbar.style.display = "none";
  } else {
    toolbar.style.display = "flex";
    if (label) label.textContent = n + "人選択中";
  }
  _paintAutoRunNotePopup();
}

/**
 * 2026-11-11 竹内さん「自動検索日によって何時にスタートされるかもUIに表示されていたらわかりやすい」:
 *   一括検索の帯の近くに「次回の自動便は 16:23 ごろ（午後の便）」を出す。
 *   計算は autorun-note.js（サーバーの auto-search-schedule.ts と同じ式・照合済み）。
 */
function _paintAutoRunNotePopup() {
  var el = document.getElementById("bulk-autorun-note");
  if (!el) return;
  var N = (typeof self !== "undefined" && self.AxlxAutoRunNote) || null;
  if (!N || !N.noteLine) { el.textContent = ""; return; }
  try { el.textContent = N.noteLine(Date.now()); } catch (_) { el.textContent = ""; }
}
try {
  // 1分ごとに描き直す（時刻が進むため）・画面が開いた時にも1回
  setInterval(_paintAutoRunNotePopup, 60000);
  _paintAutoRunNotePopup();
} catch (_) {}

/**
 * 2026-09-18 竹内: 個別検索の検索日の記録。一括検索（background.js）と**同じ関数**（search-history.js）を使う。
 *   旧: itandi / リアプロで同じコードが別々に書かれていて、キー（itandi_p / realpro_w）も手で組み立てていた
 */
function recordSearchForSelected(site) {
  const H = window.AxlxSearchHistory;
  if (!H || !selectedCustomer?.id) return;
  H.recordSearch({
    apiBase: API_BASE,
    customer: selectedCustomer,
    site,
    isWide: searchMode === "wide",
    onSaved(history, field, nowIso) {
      const idx = allCustomers.findIndex((x) => x.id === selectedCustomer.id);
      if (idx >= 0) { allCustomers[idx].search_history = history; allCustomers[idx][field] = nowIso; }
      selectedCustomer.search_history = history; selectedCustomer[field] = nowIso;
      sessionStorage.removeItem(CUSTOMER_CACHE_KEY);
    },
  }).catch(() => {});
}

// 2026-09-18 竹内「一括検索も条件広げて検索でできるようにする」: 一括検索のモード（個別検索と同じ2択）
let bulkSearchMode = "pinpoint"; // "pinpoint" | "wide"

function setBulkSearchMode(mode) {
  bulkSearchMode = mode === "wide" ? "wide" : "pinpoint";
  document.querySelectorAll(".bulk-mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.bulkMode === bulkSearchMode);
  });
}

function executeBulkSearch(site) {
  /**
   * ★ 2026-11-15 依頼2-4: **重複してできた行は自動検索の対象から外す**（2重の守り）。
   *   ⚠ チェックボックスを出さないので普通は選べないが、**前に選んだまま残っている**事がある
   *     （フィルタを変えた・再描画の前）。ここでも外す。
   *   ⚠ 外した数を出す（黙って減らさない＝人が「あれ？」と思わない）。
   */
  const ids = Array.from(selectedCustomerIds).filter(function (id) {
    var c = (allCustomers || []).find(function (x) { return String(x.id) === String(id); });
    return !(c && c._axIsAutoDuplicate);
  });
  const dropped = Array.from(selectedCustomerIds).length - ids.length;
  if (dropped > 0) {
    try { alert("重複してできた行を " + dropped + "件 外しました（自動検索の対象外）"); } catch (_) {}
  }
  if (!ids.length) return;

  // ループをbackground.jsに委ねる（popup.jsはリアプロページリロードで消えるため）
  /**
   * ★ 2.8.274 竹内さん「前のやつ強制的に終わらせたのにまだ残っている／画面消したらちゃんと最初からできるように」:
   *   旧は返事を読まず、前の一括が残っていると開始を押しても何も起きなかった。
   *   → 断られたら「終わらせて最初から始めますか？」と聞き、OK なら force で引き継いで最初から始める。
   */
  const sendBulkStart = (force) => {
    chrome.runtime.sendMessage({
      type: "axlx-manual-bulk-search",
      customerIds: ids,
      site, // "realnetpro" / "itandi" / "reins" そのまま渡す
      isWide: bulkSearchMode === "wide", // 2026-09-18: 広げて検索でも一括できるようにする
      force: !!force,
    }, (res) => {
      void chrome.runtime.lastError;
      if (!res || res.ok !== false) return;
      if (res.error === "batch_running" && res.kind === "manual" && !force) {
        let go = false;
        const where = res.phaseJa ? "（いま: " + res.phaseJa + (res.total ? "・" + (Number(res.index) + 1) + "/" + res.total + "人目" : "") + "）" : "";
        try { go = confirm("前の一括が残っています" + where + "。\n終わらせて、選んだお客さんを最初から始めますか？"); } catch (_) {}
        if (go) sendBulkStart(true);
      } else if (res.error === "batch_running") {
        try { alert("別の自動（キュー）が動いているため始められません。止めてからもう一度どうぞ。"); } catch (_) {}
      }
    });
  };
  sendBulkStart(false);

  // 即座にチェックをクリア（backgroundが連続処理する）
  selectedCustomerIds.clear();
  updateBulkToolbar();
  document.querySelectorAll(".bulk-check").forEach((cb) => { cb.checked = false; });
}

// ── 動作モード（🧠 ブレインの切り替え ＋ モードのドロップダウン 通常／スタッフ／AIX連動）──────────
// 2026-09-25 竹内「スタッフモード等はこのブレインの横に付ける。ブレインだけ別で、ほかはドロップダウン方式で行う。
//   ブレインでもスタッフモードや AIX モード、通常モードを行うため」
//   旧（v2.5.9〜2.5.19）: <select> 1つで 通常／スタッフ／AIX連動／ブレイン の4択（ブレイン＝AIX連動＋判定・排他）。
//   新（v2.5.20〜）   : #brain-toggle（brainMode だけを書く）＋ #mode-select（staffMode/staffModeAt/aixMode だけを書く）。
//
// storage のキーは**今まで通り**（background.js・bulk-dl.js・itandi-bulk-dl.js が読んでいるので変えない）:
//   staffMode / staffModeAt … スタッフ。ONの間このPCは自動化コマンドを無視（background._isStaffModeActive・2時間TTL）
//   aixMode                … AIX連動。AIX の指示・11:00/17:00 の自動便を claim（background._isAixModeActive）
//   brainMode              … ブレイン。**単独で ON**（旧は aixMode と両方 true の時だけ）。旧「ブレイン」の値はそのまま ブレイン×AIX になる
// 読み方・組み合わせの動き・帯・バッジは mode-core.js（AxlxModeCore）の1か所。ここは「読む・描く・書く」だけ。
// ⚠ モードとブレインは別々に書く（片方の操作でもう片方を消さない）。書き込みは _applyMode / _applyBrain の2か所だけ。
var _modeRaw = {};          // storage の生の値（staffMode / staffModeAt / aixMode / brainMode）
var _staffModeOn = false;   // 以下3つは読み取り専用の写し（バッジ等で使う）
var _aixModeOn = false;
// 2026-11-11 竹内さん「4つ目にAIXをつけて、AIXの場合選択したお客さんが自動検索できるようにする」: AIXモード（選んだお客さんを自動検索）
var _aiCustomerModeOn = false;
var _brainModeOn = false;
var _brainToggleLastAt = 0; // ブレインの切り替えの二重押し（ダブルクリック）で ON→OFF に戻らないように

function _modeState() {
  var core = self.AxlxModeCore;
  // v2.5.77: 光って選択するモードの間は AIX連動の値が残っていても「通常」で読む（effectiveState）
  return core ? (core.effectiveState || core.readState)(_modeRaw, Date.now()) : { mode: "normal", brain: false, staffExpired: false };
}

/**
 * 2026-11-10 v2.5.94: 案内を OFF にして拡張が動く側か。
 * ★ 2026-11-22: 自動・AIX・スタッフ（選んだ客の自動検索〜送付）も true（再開印・案内OFF）。
 */
function _isAutoModeNow() {
  var core = self.AxlxModeCore;
  if (!core) return false;
  var m = _modeState().mode;
  return m === core.AUTO_MODE || m === core.AI_MODE || m === "staff";
}

function _modeBadge() {
  var core = self.AxlxModeCore;
  var s = _modeState();
  return core ? core.badge(s.mode, s.brain) : { text: "", color: "#7c3aed" };
}

function _setModeBadge() {
  try {
    var b = _modeBadge();
    chrome.action.setBadgeText({ text: b.text });
    if (b.text) chrome.action.setBadgeBackgroundColor({ color: b.color });
  } catch (_) { /* ignore */ }
}

function _renderModeUI() {
  var core = self.AxlxModeCore;
  var s = _modeState();
  _staffModeOn = s.mode === "staff";
  _aixModeOn = s.mode === "aix";
  // 2026-11-11 竹内さん「AIXの場合選択したお客さんが自動検索できるようにする」: AIXモード（ai）は別の印で持つ
  _aiCustomerModeOn = s.mode === "ai";
  _brainModeOn = s.brain;
  var sel = document.getElementById("mode-select");
  if (sel) {
    // 表示は storage から導くだけ（value を比べてから入れる＝change イベントを自分で起こさない）
    if (sel.value !== s.mode) sel.value = s.mode;
    sel.classList.toggle("on-staff", s.mode === "staff");
    sel.classList.toggle("on-aix", s.mode === "aix");
  }
  // 2026-11-11: モードを body のクラスに写す（CSS が「自動・AIXモードの時だけ一括検索の帯を出す」のに使う）
  try {
    var _b = document.body;
    if (_b) {
      _b.classList.remove("mode-normal", "mode-staff", "mode-aix", "mode-ai");
      _b.classList.add("mode-" + s.mode);
    }
  } catch (_) { /* ignore */ }
  var bt = document.getElementById("brain-toggle");
  if (bt) {
    bt.classList.toggle("on", s.brain);
    bt.setAttribute("aria-pressed", s.brain ? "true" : "false");
  }
  // 2026-10-06 v2.5.75 竹内「拡張ツールのここのアナウンス不要 目に悪いのと、情報量多くて紛らわしいため」:
  //   モードの帯（青・緑・紫の帯）は出さない。今の動きの説明はヘッダーの小さな灰色の印（#mode-dot）にマウスを乗せた時だけ。
  //   一時停止中は「⏸」、それ以外で説明がある組み合わせは「ⓘ」。説明の文は mode-core.js banner のまま（1か所）
  var dot = document.getElementById("mode-dot");
  if (dot) {
    var paused = !!(_modeRaw && _modeRaw.autoSearchPaused);
    var bn = core ? core.banner(s.mode, s.brain, paused) : null;
    if (bn) {
      dot.textContent = paused ? "⏸" : "ⓘ";
      dot.title = bn.text;
      dot.setAttribute("aria-label", bn.text);
      dot.style.display = "inline-block";
    } else {
      dot.style.display = "none";
      dot.title = "";
    }
  }
}

// モードの書き込みはここ1か所（ブレイン brainMode には触らない）
function _applyMode(mode) {
  var core = self.AxlxModeCore;
  if (!core || core.MODES.indexOf(mode) < 0) mode = "normal";
  // 2026-11-10 竹内「3つのモードを並べる: 通常／スタッフ／自動」: 自動（aix）も選べる。
  //   自動の道が開くのは「自動モードを選んだ時だけ」（mode-core.effectiveBehavior がモードで決める・GUIDE_ONLY は残す）
  var upd = core ? core.storageUpdateForMode(mode, Date.now())
                 : { staffMode: false, staffModeAt: null, aixMode: false, autoModeAt: null };
  Object.assign(_modeRaw, upd);
  _renderModeUI(); // 即時反映（storage.onChanged でも同期される）
  try { chrome.storage.local.set(upd); } catch (_) { /* ignore */ }
  // スタッフモードON → 要対応へ自動切替（旧ボタンと同じ挙動）
  if (mode === "staff") {
    currentAccount = "__needs_action__";
    var _acctSel1 = document.getElementById("acct-select");
    if (_acctSel1) _acctSel1.value = "__needs_action__";
    filterCustomers(document.getElementById("search-input").value);
  }
}

// ブレインの書き込みはここ1か所（モードには触らない）。on は「押した時点の反対」を呼び出し側で決めずここで決める
function _applyBrain(on) {
  var core = self.AxlxModeCore;
  var upd = core ? core.storageUpdateForBrain(on) : { brainMode: !!on };
  Object.assign(_modeRaw, upd);
  _renderModeUI();
  try { chrome.storage.local.set(upd); } catch (_) { /* ignore */ }
}

function _initModeSelect() {
  // 2026-10-02 v2.5.69: autoSearchPaused（background が /api/automation/pending の paused から覚える）も読んで帯に出す
  var keys = ((self.AxlxModeCore && self.AxlxModeCore.STORAGE_KEYS) || ["staffMode", "staffModeAt", "aixMode", "brainMode"]).concat(["autoSearchPaused"]);
  try {
    chrome.storage.local.get(keys, function(res) {
      _modeRaw = Object.assign({}, res || {});
      _renderModeUI();
      // ポップアップ起動時にスタッフモードONなら要対応をデフォルトに（TTL 切れは除く）
      if (_staffModeOn) {
        currentAccount = "__needs_action__";
        var _acctSel0 = document.getElementById("acct-select");
        if (_acctSel0) _acctSel0.value = "__needs_action__";
      }
    });
    // 他のpopupインスタンス（サイドパネル/各タブのアンダーバー）での切替・TTL自動OFF（background が staffMode:false を書く）を同期
    chrome.storage.local.onChanged.addListener(function(changes) {
      var hit = false;
      keys.forEach(function(k) {
        if (changes[k]) { _modeRaw[k] = changes[k].newValue; hit = true; }
      });
      if (hit) _renderModeUI();
    });
  } catch (_) { /* ignore */ }
  var sel = document.getElementById("mode-select");
  if (sel) {
    sel.addEventListener("change", function() { _applyMode(sel.value); });
  }
  var bt = document.getElementById("brain-toggle");
  if (bt) {
    bt.addEventListener("click", function() {
      var now = Date.now();
      if (now - _brainToggleLastAt < 400) return; // 二重押しは1回として扱う
      _brainToggleLastAt = now;
      // 次の値は「今 storage から読んで描いている状態」の反対（ボタンの見た目では決めない）
      _applyBrain(!_modeState().brain);
    });
  }
}

/** ★ 2026-11-18: 検索（autofill）の直前に background で学習束を版確認／取り込み（ポップアップだけに依存しない） */
function _axLearnRefreshBeforeAutofill(cb) {
  try {
    chrome.runtime.sendMessage({ type: "axlx-learn-refresh" }, function () {
      if (typeof cb === "function") cb();
    });
  } catch (_) {
    if (typeof cb === "function") cb();
  }
}

// ── Init ───────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  _initModeSelect();
  /**
   * ★ 2026-11-16 連携ボトルネック除去:
   *   ポップアップを開いたら学習束を強制再取得（通常モードでも read_count が付く／新束がすぐ届く）。
   *   コンソールに「連携完了」が出れば段階4まで進んだ印。
   */
  try {
    // ★ 学習→反映: 開いたら必ず強制再取得（版スキップなし）。反映状態を画面にも出す。
    chrome.runtime.sendMessage({ type: "axlx-learn-refresh", force: true, src: "popup_open" }, function (r) {
      if (chrome.runtime.lastError) return;
      try {
        if (r && r.ok && !r.empty) console.log("[AX] 学習束を再取得:", r.skipped || "ok", r.link || "", "read=" + (r.server_read_count != null ? r.server_read_count : "?"), "needs_auto=" + !!r.needs_auto);
        var el = document.getElementById("unknown-warn");
        if (el && r && r.ok) {
          var rd = (r.server_read_count != null) ? r.server_read_count : "?";
          var sol = (r.screen_solid != null) ? r.screen_solid : "?";
          el.style.display = "block";
          if (r.empty) {
            el.textContent = "⚠ 学習束が空です";
          } else if (r.needs_auto) {
            el.textContent = "⚠ 学習は届いたが自動未確認（solid " + sol + "・read " + rd + "）→ 自動モードで1回検索して反映確認";
          } else {
            el.textContent = "✅ 学習反映: 束を読みました（solid " + sol + "・read " + rd + "・" + (r.skipped || "取得") + "）";
          }
          // ★ 2.8.183: 更新直後の強制取込も同じ帯で分かるようにする
          try {
            if (r && r.ok && r.link === "needs_auto") {
              el.textContent = "⚠ 新束取込済・自動未確認（solid " + sol + "・read " + rd + "）→ 自動1回で反映完了";
            }
          } catch (_) {}
        }
      } catch (_) {}
    });
  } catch (_) {}
  // DBが空なら既存ハードコードデータをシード → 学習済みマップをロード
  // v2.5.80: 前回の学習済みマップを先に使い、古ければ裏で取り直す（差分の同期は1日1回・同じ表を2回取らない）
  loadLearnedMapsCached();
  // DBの駅→路線キャッシュをロード（24hローカルキャッシュ・失敗時はhardcodedマップで動作継続）
  fetchStationRouteCache();
  // loadCustomers 完了後に pendingPopupCmd を確認して顧客を自動選択
  // 修正④b: 読み取り成功後にバッジをクリア（openPopup失敗時の赤バッジ '!' を消す）
  loadCustomers().then(function() {
    chrome.storage.session.get(["pendingPopupCmd"], function(res) {
      var cmd = res.pendingPopupCmd;
      if (!cmd) return;
      chrome.storage.session.remove("pendingPopupCmd");
      // openPopup() 失敗時に background.js が立てた赤バッジを消す（スタッフモード中はバッジ「手動」を維持）
      _setModeBadge();
      _runPendingPopupCmd(cmd, "load");
    });
  });
  // popup already open のとき DOMContentLoaded は再発火しないため
  // storage.onChanged で pendingPopupCmd をリアルタイム検知して自動選択を補完する
  chrome.storage.session.onChanged.addListener(function(changes) {
    if (!changes.pendingPopupCmd || !changes.pendingPopupCmd.newValue) return;
    var cmd = changes.pendingPopupCmd.newValue;
    // allCustomers 未ロードなら DOMContentLoaded の then() 側で処理されるので無視
    if (!allCustomers || allCustomers.length === 0) return;
    chrome.storage.session.remove("pendingPopupCmd");
    _setModeBadge();
    _runPendingPopupCmd(cmd, "changed");
  });

  // v2.5.86 会話画面の「🔍 物件検索」（AXLX-FOCUS-CORE）: 一番上へ・同じ PC で押した時は開く
  (async function () {
    // 一覧が出るのを待ってから（loadCustomers は上で始まっている）
    var t0 = Date.now();
    while ((!allCustomers || !allCustomers.length || _customerListPartial) && Date.now() - t0 < 8000) await new Promise(function (r) { setTimeout(r, 150); });
    try {
      var st = await chrome.storage.local.get("axlx_search_focus_open");
      var it = st && st.axlx_search_focus_open;
      if (it && it.customerId) {
        if (_applyLocalFocusMark(it.customerId, it.at)) _renderCustomersKeepScroll();
        // 横のパネルが「押した直後に開かれた」時だけ、そのお客様を開く（バーの中は focus-customer の知らせで開く）
        if (!isUnderbar && Date.now() - (it.ts || 0) < FOCUS_SELECT_FRESH_MS) _focusCustomerFromApp(it);
      }
    } catch (_) {}
    _pollSearchFocus();
  })();
  /**
   * 2026-11-11 竹内さん「普通モードでのマウスの動かし方やボタンのどこ押すかもちゃんとたまるんかな。画面のうごかしかたも」
   *   通常モードで覚えた物を**押すと見られる**ようにする（貯まっているか確かめられる）。
   *   ヘッダーの小さな「👀 学習 N」を押すと、マウスの速さ・曲がり・押した所・スクロールの傾向を出す。
   */
  (function initLearnReport() {
    var btn = document.getElementById("learn-report-btn");
    if (!btn) return;
    var L = self.AxlxHumanLearn;
    function paint() {
      try {
        chrome.storage.local.get(["axlx_human_learn__realpro", "axlx_human_learn__itandi", "axlx_human_learn"], function (r) {
          var rp = r && r.axlx_human_learn__realpro;
          var it = r && r.axlx_human_learn__itandi;
          var leg = r && r.axlx_human_learn;
          var nRp = (rp && rp.n) ? Number(rp.n) : 0;
          var nIt = (it && it.n) ? Number(it.n) : 0;
          var n = (nRp + nIt) > 0 ? (nRp + nIt) : ((leg && leg.n) ? Number(leg.n) : 0);
          btn.style.display = n > 0 ? "inline-block" : "none";
          btn.textContent = "👀 学習 " + n;
          btn._axlxAgg = (nRp >= nIt ? (rp || it) : (it || rp)) || leg || null;
          btn._axlxAggBySite = { realpro: rp || null, itandi: it || null };
        });
      } catch (_) {}
    }
    paint();
    try {
      chrome.storage.onChanged.addListener(function (ch, area) {
        if (area === "local" && (ch.axlx_human_learn__realpro || ch.axlx_human_learn__itandi || ch.axlx_human_learn)) paint();
      });
    } catch (_) {}
    btn.addEventListener("click", function () {
      var agg = btn._axlxAgg;
      var lines = (L && L.describe) ? L.describe(agg) : ["覚えた物を読めませんでした"];
      // 2026-11-11 竹内さん「データたまって理解するたび反映」: 実際に自動モードの動きに使っている値を出す
      try {
        var prof = (L && L.profileFrom) ? L.profileFrom(agg) : null;
        if (prof && L.learnedLines) {
          lines = lines.concat([""], ["▼ この値が自動モードの動きに使われます"], L.learnedLines(prof));
        }
        /**
         * 2026-11-13 竹内さん「site_flow と weak を実際に使う」:
         *   **サーバー（学習担当のブレイン）が学んだ事**も出す。
         *   ⚠ 旧は storage に置くだけで、画面には一度も出していなかった。
         *   storage は同期で読めないので、読めた時に**描き直す**。
         */
        if (L && L.serverLearnLines) {
          try {
            var _readSrvKeys = function (sitePref) {
              var baseKeys = ["axlx_learn_next", "axlx_learn_weak", "axlx_learn_site_flow", "axlx_learn_gaps", "axlx_learn_screen_flow", "axlx_learn_shots", "axlx_learn_opens", "axlx_learn_supervisor"];
              var allKeys = ["axlx_learn_for_site"].concat(baseKeys);
              baseKeys.forEach(function (k) { allKeys.push(k + "__realpro", k + "__itandi"); });
              chrome.storage.local.get(allKeys, function (r) {
                try {
                  var pick = function (k) {
                    if (!r) return null;
                    if (sitePref === "itandi" || sitePref === "realpro") {
                      return r[k + "__" + sitePref] || (r.axlx_learn_for_site === sitePref ? r[k] : null) || null;
                    }
                    var fs = r.axlx_learn_for_site;
                    if (fs === "itandi" || fs === "realpro") return r[k + "__" + fs] || r[k] || null;
                    return r[k + "__realpro"] || r[k] || r[k + "__itandi"] || null;
                  };
                  var srv = {
                    next: pick("axlx_learn_next"),
                    weak: pick("axlx_learn_weak"),
                    site_flow: pick("axlx_learn_site_flow"),
                    gaps: pick("axlx_learn_gaps"),
                    screen_flow: pick("axlx_learn_screen_flow"),
                    shots: pick("axlx_learn_shots"),
                    /** 2026-11-14: 押したら何が開くか（学んでいるのに見せていなかった） */
                    opens: pick("axlx_learn_opens"),
                    /** 2026-11-14: 統括の判断（結論・次にやる事） */
                    supervisor: pick("axlx_learn_supervisor"),
                  };
                  if (!srv.next && !srv.weak && !srv.site_flow && !srv.screen_flow && !srv.opens) return; // まだ無ければ何もしない
                  var srvLines = L.serverLearnLines(srv);
                  if (!srvLines || !srvLines.length) return;
                  // 一度だけ足す（ボタンを何度押しても増えない）
                  if (window.__axlxSrvLearnShown) return;
                  window.__axlxSrvLearnShown = true;
                  var host = document.getElementById("learn-report-lines");
                  if (!host) return;
                  var box = document.createElement("div");
                  box.style.cssText = "margin-top:8px;padding-top:8px;border-top:1px dashed #86efac";
                  srvLines.forEach(function (t) {
                    var p = document.createElement("div");
                    p.textContent = t;
                    box.appendChild(p);
                  });
                  host.appendChild(box);
                  try { host.scrollTop = host.scrollHeight; } catch (_) {}
                } catch (_) {}
              });
            };
            if (chrome.tabs && chrome.tabs.query) {
              chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
                var u = (tabs && tabs[0] && tabs[0].url) ? String(tabs[0].url) : "";
                var sp = /itandi/i.test(u) ? "itandi" : (/realnetpro/i.test(u) ? "realpro" : null);
                _readSrvKeys(sp);
              });
            } else {
              _readSrvKeys(null);
            }
          } catch (_) {}
        }
        // 2026-11-11 竹内さん「ボタン物件検索でおすばしょ理解できたかな」: どのボタンをどこで押したかを出す
        if (L && L.buttonReport) lines = lines.concat([""], L.buttonReport(agg));
      } catch (_) {}
      // 見やすい小窓（閉じるボタン付き・サイトは触らない）
      try {
        var old = document.getElementById("learn-report-card");
        if (old) { old.remove(); return; } // 2回目で閉じる
        var card = document.createElement("div");
        card.id = "learn-report-card";
        card.style.cssText = "position:fixed;left:8px;right:8px;bottom:44px;z-index:2147483001;background:#fff;border:1px solid #bbf7d0;"
          + "border-radius:12px;padding:10px 12px;font-size:11px;line-height:1.6;color:#14532d;box-shadow:0 6px 22px rgba(0,0,0,.18);max-height:46vh;overflow:auto";
        var title = document.createElement("div");
        title.style.cssText = "font-weight:800;font-size:12px;margin-bottom:4px";
        title.textContent = "👀 通常モードで覚えた人の動き";
        card.appendChild(title);
        /**
         * 2026-11-13 竹内さん「site_flow と weak を実際に使う」:
         *   サーバーで学んだ事（押す順番・サイトの手順・次に学ぶ事）を**後から足せる**ように、
         *   行の入れ物を分けておく（storage は非同期で返るため）。
         */
        var linesHost = document.createElement("div");
        linesHost.id = "learn-report-lines";
        card.appendChild(linesHost);
        lines.forEach(function (t) {
          var p = document.createElement("div");
          p.textContent = t;
          linesHost.appendChild(p);
        });
        var note = document.createElement("div");
        note.style.cssText = "margin-top:6px;color:#64748b;font-size:10px";
        note.textContent = "※ 入力した中身（文字・数字）は覚えていません。欄の名前・動き方・間だけです。押すと閉じます。";
        card.appendChild(note);
        card.addEventListener("click", function () { card.remove(); try { window.__axlxSrvLearnShown = false; } catch (_) {} });
        document.body.appendChild(card);
      } catch (_) {}
    });
  })();
  setInterval(function () { if (document.visibilityState === "visible") _pollSearchFocus(); }, 45000);
  try {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== "local" || !ch.axlx_search_focus_open || !ch.axlx_search_focus_open.newValue) return;
      var it = ch.axlx_search_focus_open.newValue;
      if (_applyLocalFocusMark(it.customerId, it.at)) _renderCustomersKeepScroll();
      if (!isUnderbar && Date.now() - (it.ts || 0) < FOCUS_SELECT_FRESH_MS) _focusCustomerFromApp(it);
    });
  } catch (_) {}
  window.addEventListener("message", function (e) {
    if (!isUnderbar || e.source !== window.parent) return;
    if (!e.data || e.data.from !== "underbar-parent" || e.data.action !== "focus-customer") return;
    _focusCustomerFromApp(e.data).then(function (r) {
      try { window.parent.postMessage({ from: "axlx-focus-result", reqId: e.data.reqId || null, ok: !!(r && r.ok), reason: (r && r.reason) || null }, "*"); } catch (_) {}
    });
  });

  // 初期状態で「紐付け済み」ボタンをONに見せる
  document.getElementById("linked-filter-btn").classList.add("active");

  // フローティングミニモードの初期化
  if (isUnderbar) {
    /**
     * 2026-11-13 竹内さん「拡張ツールが都度閉じてしまうこともある。拡張ツールひらいたら開きっぱなしで大丈夫」:
     *
     * ⚠ 旧は起動のたびに `setMiniMode(true)` ＋ `notifyParent("collapse")` を送っていた。
     *   リアプロは検索のたびにページが読み直されるので、**検索のたびに小窓が 100px に縮んで閉じて見えた**。
     * さらに `view-list` を開いた時も縮める指示を出していた（v2.7.9 で修正済み）。
     *
     * → **こちらから縮めない**。開くか縮むかは underbar 側の「人が決めた状態」に任せる
     *   （underbar は iframe を作る時に expand を送る）。
     *   ⚠ setMiniMode(true) は**画面の中の見た目だけ**を変える（body に mini-mode を付ける）ので、
     *     これをやると中身（お客さん一覧）が消える。起動時は必ず「開いた見た目」にしておく。
     */
    setMiniMode(false);

    // 親ページのドラッグオーバーレイがクリックを検出して展開指示を送ってくる
    window.addEventListener("message", (e) => {
      if (e.data?.from === "underbar-parent" && e.data?.action === "expand-from-parent") {
        setMiniMode(false);
      }
      /**
       * 2026-11-13 竹内さん「閉じた状態から開くと白くなり、展開できない」:
       *   閉じる時に親が wrap を `display:none` にするので、この popup は
       *   **サイズ0のまま描画を止める**事がある。開いても中身が白いまま残る。
       *   → 「描き直せ」の合図を受けたら、**実際に描き直させる**
       *     （mini-mode を外す → レイアウトを強制 → 開いている画面を出し直す）。
       */
      if (e.data?.from === "underbar-parent" && e.data?.action === "repaint") {
        try {
          setMiniMode(false);
          // 強制的にレイアウトを計算させる（これで「描画を止めたまま」が解ける）
          void document.body.offsetHeight;
          const active = document.querySelector(".view.active");
          if (!active) {
            // 開いている画面が無い（何かの拍子に外れた）→ 一覧を出す
            showView("view-list");
          } else {
            // 同じ画面を出し直す（白いままを解く）
            const id = active.id;
            active.classList.remove("active");
            void active.offsetHeight;
            active.classList.add("active");
            if (id === "view-list") { try { updateTodayBanner && updateTodayBanner(); } catch (_) {} }
          }
          window.dispatchEvent(new Event("resize"));
        } catch (err) { console.warn("[AX] repaint に失敗:", err); }
      }
      if (e.data?.from === "aixlinx-fill-done") {
        clearTimeout(_fillDoneWatchdog); // 正常完了 → タイムアウト監視をキャンセル
        const btn = document.getElementById("autofill-btn");
        if (btn) {
          const _resetLabel = selectedSite === "itandi" ? "🔍 itandiで自動検索"
            : selectedSite === "reins" ? "⚡ REINSに自動入力"
            : "🔍 リアプロで自動検索";
          // 送付中は「送付中」表示（一連ロックは customer-done まで残す）
          if (e.data.error) {
            btn.textContent = _resetLabel;
            btn.classList.remove("searching", "done");
            btn.disabled = false;
            try { _axPipelineClear("fill-done error"); } catch (_) {}
          } else if (_axPipelineActive()) {
            try { _axPipelineTouch("search-done→送付"); } catch (_) {}
            btn.textContent = "📬 物件送付中...";
            btn.classList.add("searching");
            btn.disabled = true;
          } else {
            btn.textContent = _resetLabel;
            btn.classList.remove("searching", "done");
            btn.disabled = false;
          }
        }
      }
      // ★ 一連完了（全ページ送付終わり）→ 次客を入れてよい
      if (e.data?.from === "axlx-batch-customer-done" || e.data?.type === "axlx-batch-customer-done") {
        try { _axPipelineClear("batch-customer-done"); } catch (_) {}
        const btnDone = document.getElementById("autofill-btn");
        if (btnDone) {
          const _rl = selectedSite === "itandi" ? "🔍 itandiで自動検索"
            : selectedSite === "reins" ? "⚡ REINSに自動入力"
            : "🔍 リアプロで自動検索";
          btnDone.textContent = _rl;
          btnDone.classList.remove("searching", "done");
          btnDone.disabled = false;
        }
      }
      // bulk-dl.jsからの顧客名要求（売上番長に送る時に自動反映）
      if (e.data?.from === "axlx-get-customer") {
        window.parent.postMessage({
          from: "axlx-customer-response",
          name: selectedCustomer?.customer_name ?? "",
          id: selectedCustomer?.id ?? null,
          conditions: buildCustomerConditionsString(selectedCustomer),
        }, "*");
      }
      // ── underbar.js経由の顧客切替指示（Approach D: tabs.sendMessage → postMessage 2段中継）──
      // chrome.runtime.sendMessage のiframe frame登録ラグを回避するため
      // background.js → tabs.sendMessage → underbar.js → postMessage → ここ の経路を使う
      if (e.data?.from === "underbar-parent" && e.data?.action === "pipeline-clear") {
        try { _axPipelineClear(e.data.reason || "underbar-clear", e.data.customerId || null); } catch (_) {}
      }
      if (e.data?.from === "underbar-parent" && e.data?.action === "switch-customer") {
        // v2.5.48 受け口はここ1本（chrome.runtime.onMessage の側は消した）。押したかどうかを underbar に正直に返す（reqId）
        _runSwitchCustomer(e.data).then(function (r) {
          try {
            window.parent.postMessage({
              from: "axlx-switch-result",
              reqId: e.data.reqId || null,
              ok: !!(r && r.ok),
              reason: (r && r.reason) || null,
              dup: !!(r && r.dup),
              busyCustomerId: (r && r.busyCustomerId) || null,
            }, "*");
          } catch (_) {}
        });
      }
    });
  }

  /**
   * 2026-11-22 竹内さん「ここおしたらちゃんと折りたたまれるように 構造考えておりたたまれるようにする」
   *   （画面: ヘッダー右の ∨。リアプロの上に浮かぶ小窓＝underbar）
   *
   * ★ 構造（役割を分ける・白い箱を再発させない）:
   *   ・**親（underbar）**が窓の大きさの正本 → collapse で wrap を隠し、ミニボタン（AIX LINX）を出す
   *   ・**子（この popup）**は中身を消さない → setMiniMode(true) は呼ばない（旧の白い箱の原因）
   *   ・開き直しはミニボタン → 親が doExpand → repaint で中身を描き直す（既存）
   *
   * ⚠ 2026-11-13 の一時しのぎ「一覧に戻るだけ・縮めない」は、∨ の見た目と合わず・小窓がリアプロを塞ぎ続けた。
   *   白い箱の本当の原因は「縮める＋中身を mini-mode で消す」の同時実行。縮めるのは親だけにする。
   *
   *   ・underbar（ページに浮かぶ）: ∨ → 折りたたむ（親へ collapse）
   *   ・サイドパネル: ∨ → お客さん一覧に戻る（親が無いので折りたたみはできない）
   */
  document.getElementById("collapse-btn").addEventListener("click", () => {
    try {
      if (isUnderbar) {
        setMiniMode(false);
        notifyParent("collapse");
      } else {
        showView("view-list");
      }
    } catch (e) {
      console.warn("[AX] 折りたたみ／一覧に戻れません:", e);
      try { if (!isUnderbar) showView("view-list"); } catch (_) {}
    }
  });

  document.getElementById("refresh-btn").addEventListener("click", () => {
    showView("view-list");
    loadCustomers(true);
  });

  // 🔗 紐付け済みフィルター
  document.getElementById("linked-filter-btn").addEventListener("click", () => {
    linkedOnly = !linkedOnly;
    document.getElementById("linked-filter-btn").classList.toggle("active", linkedOnly);
    filterCustomers(document.getElementById("search-input").value);
  });

  // 🔥 今日対応バナー（クリックでフィルター）
  document.getElementById("today-banner").addEventListener("click", () => {
    todayOnly = !todayOnly;
    const banner = document.getElementById("today-banner");
    // v2.5.75: 絞り込み中は薄い灰色の地と太字だけ（明るい色の地にしない）
    banner.style.background = todayOnly ? "#f1f5f9" : "";
    banner.style.color = todayOnly ? "#1e293b" : "#475569";
    banner.style.fontWeight = todayOnly ? "700" : "";
    filterCustomers(document.getElementById("search-input").value);
  });

  // 検索モード切替
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      searchMode = btn.dataset.mode;
      syncModeButtons();
      if (selectedSite && document.getElementById("view-instructions").classList.contains("active")) {
        renderInstrSteps(selectedSite);
      }
    });
  });
  syncModeButtons();

  // 乗り換え検索チェックボックス
  document.getElementById("enableTransfer")?.addEventListener("change", function() {
    const opts = document.getElementById("transfer-options");
    if (opts) opts.style.display = this.checked ? "flex" : "none";
    updateTransferCountLabel();
    if (selectedSite) renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
  });
  document.getElementById("maxTransfers")?.addEventListener("change", () => {
    updateTransferCountLabel();
    if (selectedSite) renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
  });
  document.getElementById("maxMinutes")?.addEventListener("change", () => {
    updateTransferCountLabel();
    if (selectedSite) renderInstrSteps(selectedSite, buildAdjCustomer(selectedCustomer));
  });

  document.getElementById("search-input").addEventListener("input", (e) => {
    filterCustomers(e.target.value);
  });

  document.getElementById("acct-select")?.addEventListener("change", (e) => {
    currentAccount = e.target.value;
    filterCustomers(document.getElementById("search-input").value);
  });

  // ── 駅/地域フィルターボタン（トグル式・排他選択）──────────────────────────
  ["filter-station-btn", "filter-ward-btn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", () => {
      const mode = id === "filter-station-btn" ? "station" : "ward";
      if (currentAreaTypeFilter === mode) {
        // 同じボタンを再クリック → 解除（すべて表示）
        currentAreaTypeFilter = "";
        document.getElementById(id).classList.remove("active");
      } else {
        currentAreaTypeFilter = mode;
        document.getElementById("filter-station-btn").classList.toggle("active", mode === "station");
        document.getElementById("filter-ward-btn").classList.toggle("active", mode === "ward");
      }
      filterCustomers(document.getElementById("search-input").value);
    });
  });

  document.getElementById("back-to-list").addEventListener("click", () => {
    showView("view-list");
  });

  document.getElementById("back-to-site").addEventListener("click", () => {
    showView("view-site");
  });

  document.querySelectorAll(".site-btn").forEach((btn) => {
    if (!btn.dataset.site) return; // estimate-btn 等 data-site なしのボタンはスキップ
    btn.addEventListener("click", () => {
      openInstructions(btn.dataset.site);
    });
  });

  // ── 見積書クイックボタン（View 1・紐付け済みタブ右）──────────────────────────
  document.getElementById("estimate-quick-btn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: `${API_BASE}/estimate` });
  });

  // ── 見積書ボタン（View 2） ──────────────────────────────────────────
  document.getElementById("estimate-btn")?.addEventListener("click", () => {
    if (!selectedCustomer) {
      alert("お客さんを選択してください");
      return;
    }
    const rent = selectedCustomer.rent_max || selectedCustomer.max_rent || 0;
    const customerName = encodeURIComponent(selectedCustomer.customer_name || "");
    const account = encodeURIComponent(selectedCustomer.account || "");

    // 既存の見積書タブ & リアプロタブを探す
    chrome.tabs.query({}, function (tabs) {
      var estimateTab = null;
      var realproTab = null;
      for (var i = 0; i < tabs.length; i++) {
        if (tabs[i].url && tabs[i].url.includes(API_BASE + "/estimate")) {
          estimateTab = tabs[i];
        }
        if (!realproTab && tabs[i].url && tabs[i].url.includes("realnetpro.com")) {
          realproTab = tabs[i];
        }
      }

      if (estimateTab && estimateTab.id) {
        // 既存タブがあれば前面に出して自動モードをトリガー
        var tabId = estimateTab.id;
        chrome.tabs.update(tabId, { active: true }, function () {
          setTimeout(function () {
            chrome.scripting.executeScript({
              target: { tabId: tabId },
              world: "MAIN",
              func: function () {
                if (typeof window.__axlxRunEstimateAuto === "function") {
                  window.__axlxRunEstimateAuto();
                  return true;
                }
                return false;
              },
            }, function (results) {
              var triggered = results && results[0] && results[0].result;
              if (!triggered) {
                alert("見積書ページが準備できていません。\n画像をアップロードしてから再度お試しください。");
              }
            });
          }, _popupSd(300)); // タブを前に出してから（毎回ばらつかせる・元より短くしない）
        });
      } else if (realproTab && realproTab.id) {
        // リアプロタブがあればフリーワードを読んで直接検索
        var rpTabId = realproTab.id;
        chrome.scripting.executeScript({
          target: { tabId: rpTabId },
          world: "MAIN",
          func: function() {
            var sels = [
              'input[name="keyword"]',
              'input[type="search"]',
              'input[name="free_word"]',
              'input[name="freeword"]',
              'input[name="building_name"]',
              'input[placeholder*="フリーワード"]',
              'input[placeholder*="物件名"]',
            ];
            for (var i = 0; i < sels.length; i++) {
              var el = document.querySelector(sels[i]);
              if (el && el.value && el.value.trim()) return el.value.trim();
            }
            return "";
          }
        }, function(results) {
          var fwValue = (results && results[0] && results[0].result) || "";
          if (fwValue) {
            // フリーワードに値あり → リアプロ自動検索（background.jsが見積書ページを開く）
            chrome.runtime.sendMessage({
              type: "axlx-estimate-realpro-search",
              propertyName: fwValue,
              roomNumber: "",
              fromPopup: true
            }, function(resp) {
              void chrome.runtime.lastError;
              if (!resp || !resp.ok) {
                alert("リアプロ検索エラー: " + ((resp && resp.error) || "不明なエラー"));
              }
            });
          } else {
            // フリーワード空 → 見積書ページを開く
            chrome.tabs.create({ url: `${API_BASE}/estimate` });
          }
        });
      } else {
        // リアプロタブも見つからなければ見積書ページを開く
        chrome.tabs.create({
          url: `${API_BASE}/estimate`,
        });
      }
    });
  });
});

// ── フィードバック（駅/地域は選択式・別仕組み）2026-11-17 統括Pro ──
(function() {
  var fbBtn = document.getElementById('feedback-btn');
  var fbOverlay = document.getElementById('feedback-overlay');
  var fbCancel = document.getElementById('feedback-cancel-btn');
  var fbSubmit = document.getElementById('feedback-submit-btn');
  var fbStatus = document.getElementById('feedback-status');
  var fbCat = document.getElementById('feedback-category');
  var fbPlace = document.getElementById('fb-place-panel');
  var fbKind = null;
  var fbExpect = null;
  var KIND_JA = {
    mixed_both: '駅と地域が両方入った',
    station_as_area: '駅なのに地域でも検索された',
    area_as_station: '地域なのに駅でも検索された',
    station_not_press: '駅が押せなかった',
    area_not_reg: '地域が登録できなかった',
    clear_miss: '前の場所の外し忘れ',
  };

  if (!fbBtn || !fbOverlay) return;

  function refreshPlacePanel() {
    var isPlace = fbCat && fbCat.value === 'station_area_mismatch';
    if (fbPlace) fbPlace.style.display = isPlace ? 'flex' : 'none';
    var ctx = document.getElementById('fb-auto-context');
    if (ctx) {
      var areaRaw = (typeof selectedCustomer !== 'undefined' && selectedCustomer)
        ? (selectedCustomer.desired_area || selectedCustomer.area || '') : '';
      var mode = (typeof selectedCustomer !== 'undefined' && selectedCustomer && selectedCustomer.area_mode)
        ? String(selectedCustomer.area_mode) : '';
      var siteKey = (typeof selectedSite !== 'undefined' ? selectedSite : '') || '';
      var name = (typeof selectedCustomer !== 'undefined' && selectedCustomer)
        ? (selectedCustomer.name || selectedCustomer.customer_name || '') : '';
      ctx.textContent = '自動添付: 客=' + (name || '未選択')
        + '／希望=' + (String(areaRaw).slice(0, 40) || 'なし')
        + '／mode=' + (mode || '?')
        + '／site=' + (siteKey || '?');
    }
  }

  function paintChips() {
    document.querySelectorAll('.fb-kind').forEach(function (b) {
      var on = b.getAttribute('data-kind') === fbKind;
      b.style.background = on ? '#eef2ff' : '#fff';
      b.style.borderColor = on ? '#6366f1' : '#ddd';
    });
    document.querySelectorAll('.fb-expect').forEach(function (b) {
      var on = b.getAttribute('data-expect') === fbExpect;
      b.style.background = on ? '#ecfdf5' : '#fff';
      b.style.borderColor = on ? '#059669' : '#ddd';
    });
  }

  fbBtn.addEventListener('click', function() {
    fbOverlay.style.display = 'flex';
    fbStatus.textContent = '';
    fbStatus.style.color = '#6B7280';
    fbKind = 'mixed_both';
    fbExpect = null;
    paintChips();
    refreshPlacePanel();
  });
  fbCancel.addEventListener('click', function() {
    fbOverlay.style.display = 'none';
  });
  fbOverlay.addEventListener('click', function(e) {
    if (e.target === fbOverlay) fbOverlay.style.display = 'none';
  });
  if (fbCat) fbCat.addEventListener('change', refreshPlacePanel);
  document.querySelectorAll('.fb-kind').forEach(function (b) {
    b.addEventListener('click', function () {
      fbKind = b.getAttribute('data-kind');
      paintChips();
    });
  });
  document.querySelectorAll('.fb-expect').forEach(function (b) {
    b.addEventListener('click', function () {
      fbExpect = b.getAttribute('data-expect');
      paintChips();
    });
  });

  fbSubmit.addEventListener('click', async function() {
    var category = fbCat ? fbCat.value : 'other';
    var note = (document.getElementById('feedback-text') || {}).value || '';
    note = String(note).trim();
    var token = (document.getElementById('feedback-token') || {}).value || '';
    token = String(token).trim();
    var isPlace = category === 'station_area_mismatch';
    if (isPlace) {
      if (!fbKind) {
        fbStatus.style.color = '#b91c1c';
        fbStatus.textContent = '「何が起きたか」を1つ選んでください';
        return;
      }
      if (!fbExpect) {
        fbStatus.style.color = '#b91c1c';
        fbStatus.textContent = '「あるべき入れ方」（駅か地域）を選んでください';
        return;
      }
      if (!token && !note) {
        fbStatus.style.color = '#b91c1c';
        fbStatus.textContent = '問題の語（例: 日本橋）を入れてください';
        return;
      }
    } else if (!note) {
      fbStatus.style.color = '#b91c1c';
      fbStatus.textContent = '内容を短く書いてください（プレースホルダは送れません）';
      return;
    }

    var areaRaw = (typeof selectedCustomer !== 'undefined' && selectedCustomer)
      ? (selectedCustomer.desired_area || selectedCustomer.area || '') : '';
    var mode = (typeof selectedCustomer !== 'undefined' && selectedCustomer && selectedCustomer.area_mode)
      ? String(selectedCustomer.area_mode) : '';
    var siteKey = (typeof selectedSite !== 'undefined' ? selectedSite : '') || '';
    var content = isPlace
      ? [
          '【種別】' + (KIND_JA[fbKind] || fbKind),
          '【あるべき】' + (fbExpect === 'ward' ? '地域（区・町）' : '駅・沿線'),
          token ? ('【語】' + token) : '',
          mode ? ('【客area_mode】' + mode) : '',
          note ? ('【補足】' + note) : '',
        ].filter(Boolean).join('\n')
      : note;

    fbSubmit.disabled = true;
    fbStatus.style.color = '#6B7280';
    fbStatus.textContent = '送信中…';
    try {
      var res = await fetch(API_BASE + '/api/chrome-extension-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: category,
          content: content,
          area_raw: areaRaw,
          token: token || null,
          site: siteKey,
        }),
      });
      var json = await res.json();
      if (json.ok) {
        fbStatus.style.color = '#047857';
        fbStatus.textContent = '送信しました。統括の改善材料に残ります';
        if (document.getElementById('feedback-text')) document.getElementById('feedback-text').value = '';
        if (document.getElementById('feedback-token')) document.getElementById('feedback-token').value = '';
        setTimeout(function() { fbOverlay.style.display = 'none'; }, 1100);
      } else {
        fbStatus.style.color = '#b91c1c';
        fbStatus.textContent = '送信失敗: ' + (json.error || '不明');
      }
    } catch (e) {
      fbStatus.style.color = '#b91c1c';
      fbStatus.textContent = '通信エラー: ' + e.message;
    }
    fbSubmit.disabled = false;
  });
})();

// ── axlx-switch-customer ──
// v2.5.48: ここにあった chrome.runtime.onMessage の受け口は消した。background の tabs.sendMessage 1回を
//   underbar.js の中継（postMessage → 上の "underbar-parent"）とここの両方が受け、自動入力のボタンを2回押していたため。
//   受け口は underbar の中継の1本だけ（_runSwitchCustomer）。このファイルに switch-customer の onMessage を足さないこと
//   （tests/chrome-extension/switch-once.test.js が固定）
// ★ 2026-11-16: switch-customer 以外の runtime 合図だけ受ける（一連ロック解除）
(function () {
  try {
    chrome.storage.local.get("axlx_pipeline_job", function (st) {
      if (st && st.axlx_pipeline_job && st.axlx_pipeline_job.customerId) {
        _axPipelineJob = st.axlx_pipeline_job;
        console.log("[AX] 一連ロック復元: " + (_axPipelineJob.name || _axPipelineJob.customerId));
      }
    });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local" || !changes.axlx_pipeline_job) return;
      if (!changes.axlx_pipeline_job.newValue) {
        try { _axPipelineClear("storage cleared"); } catch (_) {}
        var btn = document.getElementById("autofill-btn");
        if (btn && btn.classList.contains("searching")) {
          btn.textContent = selectedSite === "itandi" ? "🔍 itandiで自動検索"
            : selectedSite === "reins" ? "⚡ REINSに自動入力"
            : "🔍 リアプロで自動検索";
          btn.classList.remove("searching", "done");
          btn.disabled = false;
        }
      }
    });
    chrome.runtime.onMessage.addListener(function (msg) {
      // switch-customer は underbar 中継のみ（二重押し禁止・この受け口では扱わない）
      // ※ 文字列 "type === \"axlx-switch-customer\"" を書かない（switch-once 試験が二重受け口検知に使う）
      if (!msg) return false;
      if (String(msg.type || "") === "axlx-switch-customer") return false;
      if (msg.type === "axlx-batch-customer-done") {
        try { window.postMessage({ from: "axlx-batch-customer-done", customerId: msg.customerId || null }, "*"); } catch (_) {}
      }
      // ★ 2026-11-16: background が完了／失敗／busy再送の直前に送る強制解除（メモリを即空にする）
      // ★ 2.8.381: 止めてリセット → 今選んでいるお客さんと条件を空にする（リアプロのリセットは押さない）
      if (msg.type === "axlx-stop-reset-clear-customer") {
        try { selectedCustomer = null; } catch (_) {}
        try { selectedCustomerIds.clear(); } catch (_) {}
        try { _pendingShareCustomer = null; } catch (_) {}
        try {
          chrome.storage.local.remove(["current_customer_id", "current_customer_name", "current_customer_conditions", "current_conversation_id"]);
        } catch (_) {}
        try {
          var _nm = document.getElementById("site-customer-name");
          if (_nm) _nm.textContent = "";
        } catch (_) {}
        return false;
      }
      if (msg.type === "axlx-pipeline-clear") {
        var _clrBefore = _axPipelineJob;
        try { _axPipelineClear(msg.reason || "bg-clear", msg.customerId || null); } catch (_) {}
        // 実際に解除した時だけボタンを戻す（別客ロックを誤って触っていない）
        if (_clrBefore && !_axPipelineJob) {
          var btnClr = document.getElementById("autofill-btn");
          if (btnClr && btnClr.classList.contains("searching")) {
            btnClr.textContent = selectedSite === "itandi" ? "🔍 itandiで自動検索"
              : selectedSite === "reins" ? "⚡ REINSに自動入力"
              : "🔍 リアプロで自動検索";
            btnClr.classList.remove("searching", "done");
            btnClr.disabled = false;
          }
        }
      }
      return false;
    });
  } catch (_) {}
})();

// ── 一括検索ツールバーボタン ──────────────────────────────────────
(function() {
  // 2026-09-18 竹内: モードの2択（ピンポイント／広げて）。サイトのボタンを押す前に選ぶ
  document.querySelectorAll(".bulk-mode-btn").forEach(function(btn) {
    btn.addEventListener("click", function() {
      setBulkSearchMode(btn.dataset.bulkMode);
    });
  });
  document.querySelectorAll(".bulk-site-btn").forEach(function(btn) {
    btn.addEventListener("click", function() {
      executeBulkSearch(btn.dataset.bulkSite);
    });
  });
  var cancelBtn = document.getElementById("bulk-cancel-btn");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", function() {
      selectedCustomerIds.clear();
      updateBulkToolbar();
      document.querySelectorAll(".bulk-check").forEach(function(cb) { cb.checked = false; });
    });
  }
})();

/** ★ 2.8.304 拡張が本番の最新版より古い時だけ、ポップアップの上に案内を出す（再読み込みの忘れを見える化・自動では再読み込みしない）
 *  background.js が学習の版確認のたびに axlx_server_state.ext_behind を書く。再読み込みの直後は状態が前の版のものなので、今の版と違う状態は出さない。 */
(function () {
  function showExtStale(st) {
    try {
      var el = document.getElementById("ext-stale-warn");
      if (!el) return;
      var cur = chrome.runtime.getManifest().version;
      if (st && st.ext_behind && String(st.ext || "") === cur) {
        el.textContent = "⚠ 拡張が古いです（いま " + cur + "／最新 " + (st.server_up_to || "?") + "）。git pull → chrome://extensions で再読み込み → このページを開き直してください（旧タブのままでは最新が効きません）";
        el.style.display = "block";
      } else {
        el.style.display = "none";
      }
    } catch (_) {}
  }
  try {
    chrome.storage.local.get("axlx_server_state", function (r) { showExtStale(r && r.axlx_server_state); });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === "local" && ch && ch.axlx_server_state) showExtStale(ch.axlx_server_state.newValue);
    });
  } catch (_) {}
})();