// itandi BB 物件資料一括PDF取得 → LINE送信 v2.3.0
// 改善: チェックボックス状態保持 / モーダル操作強化 / AD抽出 / LINE物件サマリー付き / 全ページ自動送信
(function () {
  "use strict";

  // ── 状態管理 ────────────────────────────────────────────────────────────
  var tracked     = [];
  var checkedKeys = new Set(); // re-inject時にchecked状態を復元するキー集合
  /**
   * ★ 2.8.367: ITANDI 一覧の押しを人が押す形に（カーソル→ためらい→tap→click）。
   *   リアプロの _humanPressEl と同じ順。pointer-ui が無い時だけ直押し。
   */
  function _itHumanPress(el) {
    return new Promise(function (resolve) {
      if (!el) { resolve(false); return; }
      var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
      var fire = function () {
        try { if (el.isConnected !== false) el.click(); } catch (_) {}
        resolve(true);
      };
      try {
        if (P && typeof P.humanPress === "function") {
          P.humanPress(el, fire);
          return;
        }
        if (P && P.moveToEl) {
          try { if (P.ensure) P.ensure(); } catch (_) {}
          P.moveToEl(el).then(function () { try { if (P.tap) P.tap(); } catch (_) {} fire(); }, fire);
          return;
        }
      } catch (_) {}
      fire();
    });
  }
  var injectTimer = null;
  var pdfHookInjected = false;

  // ── 全ページ自動送信の状態 ─────────────────────────────────────────────
  var _autoSendArmed = false;
  var _autofillInitiated = false;
  var _preAutofillBtns = new Set();
  var _pendingAutoSendDispatched = false;
  var _autoSendInProgress = false;
  var _itPerf = { obs: 0, obsOwn: 0, scan: 0, inject: 0, injectSkip: 0 }; // v2.5.73 重さの数え（axlx_perf=1 の時だけ出す）
  var _zeroDetectTimer = null; // 0件確定ポーリング（15秒）タイマー

  // ── スタッフモードキャッシュ（bulk-dl.js と同じ TTL=2時間ロジック）──
  var _staffModeOn = false;
  try {
    chrome.storage.local.get(["staffMode", "staffModeAt"], function(res) {
      var on = !!(res && res.staffMode);
      var at = (res && res.staffModeAt) || 0;
      _staffModeOn = on && (!at || Date.now() - at <= 2 * 60 * 60 * 1000);
    });
    chrome.storage.local.onChanged.addListener(function(changes) {
      if ("staffMode" in changes) {
        _staffModeOn = !!changes.staffMode.newValue;
        if (_staffModeOn) {
          _autoSendArmed = false;
          _pendingAutoSendDispatched = false;
        }
      }
    });
  } catch (_) { /* ignore */ }

  // ── 2026-10-01 竹内「ITANDIも画面表示光らせるようにする。検索の画面の入力は手動でそれ以外は今まで通りに、画像もそのままチェックして売上番長に送って解析させる流れ」──
  //   案内モード（storage.local guideMode・既定オン＝itandi-guide.js）の間は、自動の送信・ページ送り（全ページ自動送信）を始めない（bulk-dl.js と同じ）。
  //   チェックを付ける・「売上番長に送る」（スタッフが押す・このページのチェックした物）は今まで通り。
  //   読み込みが間に合わない時も「案内モード」として止める（明示の OFF＝false の時だけ動く＝安全側）
  // 2026-11-10 v2.5.94 自動モード（aixMode ＋ autoModeAt）を選んでいる時だけ自動送信を開く（bulk-dl.js と同じ線）
  var _guideOff = false;
  var _autoModeOn = false;
  try {
    // v2.5.77 竹内「常に自動モードではなくて、光って選択するモードとする」: 案内モードは常に ON（古い OFF の値でも自動を始めない・mode-core.js GUIDE_ONLY）
    var _GUIDE_ONLY = true;
    var _AUTO_STAFF_TTL = 2 * 60 * 60 * 1000;
    function _readAutoMode(st) {
      var s = st || {};
      var at = s.staffModeAt || 0;
      var staffOn = !!s.staffMode && (!at || Date.now() - at <= _AUTO_STAFF_TTL);
      // 2026-11-11: AIX（aiMode）でも自動送信を開く
      // ★ 2026-11-22: スタッフも選んだ客の検索〜送付まで自動（AIX相当・一括は claim しない）
      if (staffOn) return true;
      var chosen = Number(s.autoModeAt) > 0;
      return chosen && (!!s.aixMode || !!s.aiMode);
    }
    function _applyAutoMode(st) {
      _autoModeOn = _readAutoMode(st);
      _guideOff = !_GUIDE_ONLY || _autoModeOn;
    }
    chrome.storage.local.get(["guideMode", "staffMode", "staffModeAt", "aixMode", "autoModeAt", "aiMode"], function (r) { _applyAutoMode(r); });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== "local" || !ch) return;
      if (!("staffMode" in ch) && !("aixMode" in ch) && !("autoModeAt" in ch) && !("aiMode" in ch)) return;
      chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "aiMode"], function (r2) { _applyAutoMode(r2); });
    });
  } catch (_) {}
  function _guideBlocksAuto(where) {
    if (_autoModeOn) return false; // 自動モードは昔のように拡張が送る・ページをめくる
    if (_guideOff) return false;
    console.warn("[AXLX itandi] 案内モードのため自動の送信・ページ送りをしない（" + where + "）");
    _autoSendArmed = false;
    _autofillInitiated = false;
    _autoSendInProgress = false;
    if (_zeroDetectTimer) { clearInterval(_zeroDetectTimer); _zeroDetectTimer = null; }
    return true;
  }

  function ensurePdfHook() {
    if (pdfHookInjected) return;
    pdfHookInjected = true;
    chrome.runtime.sendMessage({ type: "axlx-inject-pdf-hook" });
  }

  // ── 物件資料ボタンを探す ─────────────────────────────────────────────
  function findMaterialBtns() {
    var seen = new Set();
    var results = [];
    Array.from(document.querySelectorAll("button")).forEach(function (btn) {
      var t = btn.textContent.trim();
      if (t !== "物件資料") return;
      if (seen.has(btn)) return;
      // offsetParent=null でも getBoundingClientRect で存在確認（モーダルの backdrop 対策）
      var r = btn.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      seen.add(btn);
      results.push(btn);
    });
    return results;
  }

  // ── 行のユニークキー生成（re-inject後の状態復元に使用） ─────────────
  function makeRowKey(btn) {
    var el = btn;
    for (var i = 0; i < 12 && el && el !== document.body; i++) {
      el = el.parentElement;
      // itandi BB の物件URL: /rent_rooms/123, /building_rooms/123, /properties/123 等
      var links = el.querySelectorAll("a[href]");
      for (var j = 0; j < links.length; j++) {
        var href = links[j].getAttribute("href") || "";
        var m = href.match(/\/(?:rent_rooms|building_rooms|properties|dwellings?|rooms?)\/([A-Za-z0-9_-]+)/);
        if (m) return "pid_" + m[1];
      }
      // data属性フォールバック（React が data-id 等を持つ場合）
      var dataId = el.getAttribute("data-room-id") || el.getAttribute("data-property-id") || el.getAttribute("data-id");
      if (dataId) return "did_" + dataId;
    }
    // 位置フォールバック: テキスト先頭60文字は全行で同一になるバグがあるため使用しない
    return "pos_" + btn.getBoundingClientRect().top.toFixed(0);
  }

  // ── 物件の事実（物件名・号室・賃料・管理費・間取り・㎡・交通・AD）の抽出 ──────────
  // 2026-09-24 竹内「賃料と間取りも㎡数取り入れるようにする」「駅名や徒歩数も読み取れているのか」
  //   旧: class 名（h3・[class*='name'] 等）で物件名を探したが itandi の class は css-xxxx の自動生成で当たらず全件「物件」。
  //       賃料・間取り・㎡・駅・徒歩は読まず、AD は12段上（一覧全体）から最初の「AD/広告費」を拾うので別の物件の AD を拾い得た。
  //   新: itandi-row-parse.js（部屋の段＝「円」と「㎡」が入る所、建物の段＝「徒歩」が入る所の文字の並びから読む）
  function extractPropertyInfo(btn) {
    var info = null;
    try { info = self.AxlxItandiRowParse ? self.AxlxItandiRowParse.readFromButton(btn) : null; } catch (e) { info = null; }
    info = info || {};
    if (!info.name) info.name = "物件";
    return info;
  }

  // ── 住所から市区を抽出（bulk-dl.js と同じロジック） ──────────────────
  function trimToCity(addr) {
    var m = addr.match(/([^都道府県\s　、]{1,6}市)/);
    if (m) return m[1];
    var m2 = addr.match(/([^都道府県\s　、]{1,6}[区郡])/);
    return m2 ? m2[1] : "";
  }

  // ── itandi 物件カードから住所（市区）を抽出 ─────────────────────────
  function extractCityFromCard(btn) {
    var el = btn;
    for (var i = 0; i < 12 && el && el !== document.body; i++) {
      el = el.parentElement;
      var fullText = (el.textContent || "").replace(/\s+/g, " ");
      // 「所在地：○○市△△」形式を優先
      var m = fullText.match(/所在地[：:]\s*([^\n\r]{2,40})/);
      if (m) return trimToCity(m[1]);
      // 住所ラベルも試す
      var m2 = fullText.match(/住所[：:]\s*([^\n\r]{2,40})/);
      if (m2) return trimToCity(m2[1]);
    }
    return "";
  }

  // ── SUUMO 検索ボタン注入 ──────────────────────────────────────────────
  function injectSuumoButtons() {
    // 全削除→再注入はしない（削除行は行DOMごとReactが消すため掃除不要。
    // 下の parentNode.querySelector チェックが重複注入を防ぐ。
    // 毎cycle全削除するとDOM churnでチェックボックスのclickが確率的に死ぬ）
    findMaterialBtns().forEach(function (btn) {
      // 既に注入済みなら skip
      var container = btn;
      for (var i = 0; i < 5 && container.parentElement && container.parentElement !== document.body; i++) {
        if (container.parentElement.classList &&
            container.parentElement.classList.contains("CommonButton")) {
          container = container.parentElement;
          break;
        }
        container = container.parentElement;
      }
      if (container.parentNode.querySelector(".axlx-itandi-suumo-btn")) return;

      var info = extractPropertyInfo(btn);
      var city = extractCityFromCard(btn);
      var _n = info.name;
      var _a = city;

      var suumoBtn = document.createElement("button");
      suumoBtn.className = "axlx-itandi-suumo-btn";
      suumoBtn.textContent = "🔍 SUUMO";
      suumoBtn.title = (_n || "物件名") + (_a ? " " + _a : "") + " SUUMO でGoogle検索";
      suumoBtn.style.cssText = [
        "display:inline-flex;align-items:center;gap:3px;",
        "padding:4px 10px;margin:2px 4px;",
        "background:#00a55b;color:#fff;",
        "border:none;border-radius:6px;",
        "font-size:12px;font-weight:700;cursor:pointer;",
        "box-shadow:0 1px 4px rgba(0,0,0,0.18);",
        "white-space:nowrap;vertical-align:middle;",
      ].join("");
      suumoBtn.addEventListener("mouseover", function () { this.style.background = "#007a44"; });
      suumoBtn.addEventListener("mouseout",  function () { this.style.background = "#00a55b"; });
      suumoBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        var q = [_n, _a, "SUUMO"].filter(Boolean).join(" ");
        window.open("https://www.google.com/search?q=" + encodeURIComponent(q), "_blank");
      });

      container.parentNode.insertBefore(suumoBtn, container.nextSibling);
    });
  }

  // ── チェックボックス注入（re-inject時にchecked状態を保持） ───────────
  function inject() {
    _itPerf.inject++;
    // Step1: 現在の checked 状態を rowKey で保存
    tracked.forEach(function (t) {
      if (t.cb.checked) checkedKeys.add(t.rowKey);
      else              checkedKeys.delete(t.rowKey);
    });

    // 2026-10-06 v2.5.73（竹内「これitandiでもなおしたかな？」）: 物件資料のボタンが前と同じで、チェックボックスも付いたままなら
    //   外して付け直さない（旧は呼ばれるたびに全部外して付け直し＝見張りどうしが反応し合う元・チェックの押し損じの元）
    var btnsNow = findMaterialBtns();
    if (tracked.length && btnsNow.length === tracked.length && btnsNow.every(function (b, i) { return tracked[i].btn === b && tracked[i].cb && tracked[i].cb.isConnected; })) {
      _itPerf.injectSkip++;
      afterInject();
      return;
    }

    // Step2: 既存チェックボックス・SUUMOボタンを削除
    document.querySelectorAll(".axlx-itandi-cb").forEach(function (el) { el.remove(); });
    tracked = [];

    // Step3: 再注入 + checked状態を復元
    btnsNow.forEach(function (btn) {
      var container = btn;
      for (var i = 0; i < 5 && container.parentElement && container.parentElement !== document.body; i++) {
        if (container.parentElement.classList &&
            container.parentElement.classList.contains("CommonButton")) {
          container = container.parentElement;
          break;
        }
        container = container.parentElement;
      }

      var cb = document.createElement("input");
      cb.type      = "checkbox";
      cb.className = "axlx-itandi-cb";
      cb.style.cssText = [
        "width:18px;height:18px;margin-right:6px;cursor:pointer;",
        "accent-color:#1565C0;vertical-align:middle;flex-shrink:0;",
      ].join("");
      cb.addEventListener("click",  function (e) { e.stopPropagation(); });
      cb.addEventListener("change", function (e) { e.stopPropagation(); updateBar(); });

      var rowKey = makeRowKey(btn);
      cb.checked = checkedKeys.has(rowKey); // ← 状態復元

      container.parentNode.insertBefore(cb, container);
      tracked.push({ cb: cb, btn: btn, rowKey: rowKey });
    });
    updateBar();
    injectSuumoButtons();
    afterInject();
  }

  // inject の後の確かめ（付け直しを飛ばした時も通る）
  function afterInject() {
    // 全ページ自動送信: autofill後に新しいボタンが出現したら自動発火
    if (_autoSendArmed && tracked.length > 0 && !_pendingAutoSendDispatched && !_autoSendInProgress) {
      var _hasNewBtn = tracked.some(function(item) { return !_preAutofillBtns.has(item.btn); });
      if (_hasNewBtn) {
        _autoSendArmed = false;
        _pendingAutoSendDispatched = true;
        if (_staffModeOn) {
          console.log("[AXLX itandi] スタッフモード中 → 自動送信スキップ（検索結果のみ表示）");
        } else {
          console.log("[AXLX itandi] 新結果検出 → 全ページ自動送信開始");
          setTimeout(autoSendAllPages, 500 + Math.floor(Math.random() * 700));
        }
      }
    }
  }

  // ── フローティングバー ──────────────────────────────────────────────
  function ensureBar() {
    if (document.getElementById("axlx-itandi-bar")) return;
    var bar = document.createElement("div");
    bar.id = "axlx-itandi-bar";
    bar.style.cssText = [
      "position:fixed;bottom:24px;right:24px;z-index:2147483646;",
      "background:linear-gradient(135deg,#0d1b3e,#1565C0);",
      "color:white;border-radius:14px;padding:12px 16px;",
      "font-size:13px;font-weight:700;display:none;",
      "flex-direction:column;gap:8px;min-width:200px;",
      "box-shadow:0 4px 20px rgba(0,0,0,0.4);",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;",
    ].join("");
    bar.innerHTML = [
      '<div style="display:flex;align-items:center;gap:6px;">',
      '  <span id="axlx-itandi-count">0件</span>を選択中',
      // 2026-10-06 v2.5.74: 1行に畳める（ITANDI の画面を広く使う・畳んだかはこの PC に覚える）
      '  <button id="axlx-itandi-fold-btn" title="畳む・開く" style="margin-left:auto;padding:0 6px;background:rgba(255,255,255,0.18);border:none;border-radius:6px;color:white;font-size:11px;cursor:pointer;">▾</button>',
      "</div>",
      '<div id="axlx-itandi-bar-body" style="display:flex;gap:6px;">',
      '  <button id="axlx-itandi-all-btn" style="flex:1;padding:6px 4px;background:rgba(255,255,255,0.18);border:none;border-radius:8px;color:white;font-size:11px;font-weight:700;cursor:pointer;">全選択</button>',
      '  <button id="axlx-itandi-line-btn" style="flex:2;padding:6px 8px;background:#06c755;border:none;border-radius:8px;color:white;font-size:12px;font-weight:700;cursor:pointer;">📤 売上番長に送る</button>',
      '  <button id="axlx-itandi-all-pages-btn" style="flex:2;padding:6px 8px;background:#1565C0;border:none;border-radius:8px;color:white;font-size:12px;font-weight:700;cursor:pointer;">🔄 全ページ送る</button>',
      "</div>",
    ].join("");
    document.body.appendChild(bar);
    document.getElementById("axlx-itandi-fold-btn").addEventListener("click", function () {
      var folded = !_itBarFolded();
      try { localStorage.setItem("axlx_itandi_bar_folded", folded ? "1" : "0"); } catch (_) {}
      applyFold();
      dockItBar();
    });
    applyFold();
    document.getElementById("axlx-itandi-all-btn").addEventListener("click", toggleAll);
    document.getElementById("axlx-itandi-line-btn").addEventListener("click", onSendToLine);
    document.getElementById("axlx-itandi-all-pages-btn").addEventListener("click", function() { autoSendAllPages(true); }); // 手動=スタッフモードでも許可
    // v2.5.77: 全ページ送る（拡張がページをめくって送る）は光って選択するモードの間は出さない
    try { document.getElementById("axlx-itandi-all-pages-btn").style.display = "none"; } catch (_) {}
  }

  // ── 2026-10-06 v2.5.74 竹内「itandiの本来あるまとめて図面取得が押せない 拡張ツールが原因してるのかな？」──
  //   原因: この枠は右下に固定（z-index 最大）で、ITANDI が行にチェックした時に下に出す帯（すべて選択・まとめて図面取得）の
  //   右側のボタンの上に重なっていた。→ 枠の下に ITANDI の固定のボタンがあれば、枠をその上へ上げる（bar-dock.js）。
  //   ITANDI のチェックが変わる・帯が出る（画面の変化）・画面の大きさが変わる時に見直す。1行に畳むこともできる
  var IT_BAR_BOTTOM = 24;
  function _itBarFolded() { try { return localStorage.getItem("axlx_itandi_bar_folded") === "1"; } catch (_) { return false; } }
  function applyFold() {
    var body = document.getElementById("axlx-itandi-bar-body"), fb = document.getElementById("axlx-itandi-fold-btn");
    if (!body) return;
    var folded = _itBarFolded();
    body.style.display = folded ? "none" : "flex";
    if (fb) fb.textContent = folded ? "▸" : "▾";
  }
  var _itDockTimer = null;
  function dockItBar() {
    var D = (typeof self !== "undefined" ? self : window).AxlxBarDock;
    var bar = document.getElementById("axlx-itandi-bar");
    if (!D || !bar || bar.style.display === "none") return;
    D.applyBottom(bar, IT_BAR_BOTTOM, 10);
  }
  function dockItBarSoon() {
    if (_itDockTimer) return;
    _itDockTimer = setTimeout(function () { _itDockTimer = null; if (!document.hidden) dockItBar(); }, 250);
  }
  window.addEventListener("resize", dockItBarSoon);
  // ITANDI の行のチェックを押した後に帯が出る → 押した後に見直す（押した要素を読むだけ）
  document.addEventListener("click", function () { dockItBarSoon(); }, true);

  function updateBar() {
    ensureBar();
    var bar     = document.getElementById("axlx-itandi-bar");
    var checked = tracked.filter(function (t) { return t.cb.checked; });
    bar.style.display = tracked.length > 0 ? "flex" : "none";
    dockItBarSoon();
    var countEl = document.getElementById("axlx-itandi-count");
    if (countEl) countEl.textContent = checked.length + "件";
    var allBtn = document.getElementById("axlx-itandi-all-btn");
    if (allBtn) allBtn.textContent =
      (checked.length === tracked.length && tracked.length > 0) ? "全解除" : "全選択";
  }

  function toggleAll() {
    var checked = tracked.filter(function (t) { return t.cb.checked; });
    var s = checked.length < tracked.length;
    tracked.forEach(function (t) {
      t.cb.checked = s;
      if (s) checkedKeys.add(t.rowKey); else checkedKeys.delete(t.rowKey);
    });
    updateBar();
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // 2026-09-27 竹内「全て時間ランダムに」: 条件を見る間隔（±15%・平均は元と同じ）。human-wait.js は manifest で先に読む。読めない時は元の値
  function _pd(ms) { var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait; return H ? H.pollDelay(ms) : ms; }

  // ── 進捗バー更新（captureOnePdf 内から現在ステップを表示） ─────────────
  function setStatusBar(text) {
    var btn = document.getElementById("axlx-itandi-line-btn");
    if (btn) btn.textContent = text; // disabled 中でも更新（進捗表示のため）
  }

  // ── モーダルの要素を可視・不可視問わず取得（itandi は transition中でrect=0になる） ─
  function findInModal(selector) {
    return Array.from(document.querySelectorAll(selector)).filter(function (el) {
      // 完全に hidden でなければOK（transitioning中は rect=0 だが parentElement!=nullで判定）
      return el.parentElement !== null && el.closest("body") !== null;
    });
  }

  function findBtnByText(text) {
    return Array.from(document.querySelectorAll("button")).filter(function (b) {
      return b.textContent.trim().includes(text) && b.parentElement !== null;
    });
  }

  // ── Reactのradioinputを確実に変更する ────────────────────────────────
  function setReactRadio(el) {
    // ネイティブclickだけでは React の state が更新されないことがあるため
    // nativeInputValueSetter + change event で強制更新
    try {
      var nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, "checked"
      ).set;
      nativeSetter.call(el, true);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    } catch (_) {
      el.click();
    }
  }

  // ── モーダルを3段階フォールバックで検索 ────────────────────────────
  function findOpenModal() {
    return (
      document.querySelector('.itandi-bb-ui__Modalv2[role="dialog"]') ||
      document.querySelector('[class*="itandi-bb-ui__Modal"][role="dialog"]') ||
      document.querySelector('[class*="itandi"][role="dialog"]') ||
      document.querySelector('[role="dialog"]')
    );
  }

  // ── 1件のPDFをキャプチャ ─────────────────────────────────────────────
  function captureOnePdf(btn) {
    return new Promise(function (resolve, reject) {
      var pdfTimer;
      var modalObs = null;
      var pollTimer = null;
      var pdfHandler = null; // クリック直前に生成してタイムスタンプ以降のみ受付

      function cleanup() {
        clearTimeout(pdfTimer);
        clearInterval(pollTimer);
        if (pdfHandler) window.removeEventListener("message", pdfHandler);
        if (modalObs) { modalObs.disconnect(); modalObs = null; }
      }

      pdfTimer = setTimeout(function () {
        cleanup();
        reject(new Error("タイムアウト（60秒）: PDFが生成されませんでした"));
      }, 60000);

      // モーダル内で「12枚」ラジオ選択 → PDFを出力クリック
      function interactWithModal() {
        // ガード: 所在地選択モーダル（regionName ラジオあり）はitandi-page-script.jsが処理するのでスキップ
        if (document.querySelector('input[name="regionName"]') || document.querySelector('input[name="prefectureId"]')) {
          console.log("[AXLX] 所在地選択モーダル検出 → interactWithModal スキップ");
          return;
        }

        // ── 「間取り図＋写真12枚」ラジオ選択 ────────────────────────────
        // 黄金ルール#1: MUI hidden radioはlabel.click()が正解（inp.click()は無効）
        function clickRadioLabel(inputEl) {
          var lbl = inputEl.closest ? inputEl.closest("label") : null;
          if (!lbl && inputEl.labels && inputEl.labels[0]) lbl = inputEl.labels[0];
          if (lbl) { return _itHumanPress(lbl).then(function () { return true; }); }
          setReactRadio(inputEl); // labelが見つからない場合のフォールバック
          return Promise.resolve(false);
        }

        // ── ラジオ選択（5段階フォールバック） ─────────────────────────────
        var modal = findOpenModal();
        var modalEl = modal || document;

        // フォールバック1: 旧セレクタ（name=layoutType, value=detailed）
        var radio12 = document.querySelector('input[name="layoutType"][value="detailed"]');

        // フォールバック2: モーダル内全ラジオ（name/value問わず）からラベルテキストで検索
        if (!radio12) {
          var allModalInputRadios = Array.from(modalEl.querySelectorAll('input[type="radio"]'));
          // 診断: モーダル内の全ラジオ情報をログ（name/value/labelが判明する）
          console.warn("[AXLX] layoutType=detailed 未発見。モーダル内ラジオ全件:",
            allModalInputRadios.map(function(r) {
              var lbl = (r.labels && r.labels[0]) ? r.labels[0].textContent.trim() : "?";
              return "name=" + (r.name || "?") + " value=" + (r.value || "?") + " label=" + lbl;
            }).join(" | ") || "（ラジオなし）"
          );
          radio12 = allModalInputRadios.find(function(r) {
            // labels[0] → closest("label") → aria-label の優先順で取得
            var labelEl = (r.labels && r.labels[0]) || (r.closest ? r.closest("label") : null);
            var lbl = labelEl ? labelEl.textContent : (r.getAttribute("aria-label") || "");
            return lbl.includes("12枚") || lbl.includes("間取り図");
          }) || null;
          if (radio12) {
            console.log("[AXLX] ラジオ発見 (label=12枚/間取り図):", radio12.name, "=", radio12.value);
          } else if (allModalInputRadios.length > 0) {
            // フォールバック2b: 最後の input[type=radio]（最も詳細な選択肢が末尾の可能性）
            radio12 = allModalInputRadios[allModalInputRadios.length - 1];
            console.warn("[AXLX] 12枚ラベルなし。最後のラジオを選択:", radio12.name, "=", radio12.value);
          }
        }

        // フォールバック3: role="radio" 要素（MUI や Headless UI のカスタムラジオ）
        if (!radio12) {
          var ariaRadios = Array.from(modalEl.querySelectorAll('[role="radio"]'));
          console.warn("[AXLX] input[type=radio]なし。role=radio件数:", ariaRadios.length,
            ariaRadios.map(function(el){ return '"' + el.textContent.trim().slice(0, 20) + '"'; }).join(", ")
          );
          var ar12 = ariaRadios.find(function(el) {
            var t = el.textContent.trim();
            return t.includes("12枚") || t.includes("間取り図");
          });
          if (ar12) {
            radio12 = ar12;
            console.log("[AXLX] role=radio クリック:", ar12.textContent.trim().slice(0,20));
            setStatusBar("ラジオ選択(role=radio)・PDFボタン待ち...");
          } else if (ariaRadios.length > 0) {
            // フォールバック4: 最後のrole=radioを選択（最も詳細な選択肢が末尾の場合）
            radio12 = ariaRadios[ariaRadios.length - 1];
            console.log("[AXLX] role=radio 最後の選択肢クリック:", radio12.textContent.trim().slice(0,20));
            setStatusBar("ラジオ(最終選択肢)・PDFボタン待ち...");
          } else {
            // モーダル内の全input要素もログ（何があるか把握）
            var allInputs = Array.from(modalEl.querySelectorAll("input,select"));
            console.warn("[AXLX] ラジオ系要素ゼロ。モーダル内input全件:", allInputs.map(function(el){ return el.tagName + " type=" + el.type + " name=" + el.name; }).join(", "));
            setStatusBar("ラジオ未発見・PDFボタン探索中...");
          }
        }

        var _afterRadio = function () {
        if (radio12) {
          setStatusBar("ラジオ選択(12枚)・PDFボタン待ち...");
        }

        // ラジオ変更がReact stateに反映されるまで500ms待機してからPDFボタンを探す
        // PDFボタンが未描画の場合は250msごとにポーリング（最大3秒）
        var pdfPollTries = 0;
        var maxPdfPollTries = 12; // 12 × 250ms = 3秒

        function findAndClickPdf() {
          pdfPollTries++;
          var modal = findOpenModal();
          // disabled ボタンは除外（ラジオ変更前に描画されたグレーアウトボタンを誤クリック防止）
          function isClickable(b) { return b && b.parentElement && !b.disabled; }
          var pdfBtn =
            (modal && Array.from(modal.querySelectorAll('[class*="ModalFooter"] button,[class*="Footer"] button')).filter(isClickable).pop()) ||
            (function(b){ return isClickable(b) ? b : null; })(document.querySelector('.itandi-bb-ui__ModalFooter__Right button')) ||
            (function(b){ return isClickable(b) ? b : null; })(document.querySelector('button.itandi-bb-ui__Button__Variant--primary[type="submit"]')) ||
            Array.from(document.querySelectorAll("button")).find(function (b) {
              if (!isClickable(b)) return false;
              var t = b.textContent.trim();
              return t.includes("PDFを出力") || t.includes("PDF出力") || t === "出力" || t.includes("ダウンロード");
            }) ||
            // モーダル内の最後の有効ボタン（最終フォールバック）
            (modal && Array.from(modal.querySelectorAll('button[type="submit"],button')).filter(isClickable).pop()) || null;

          if (!pdfBtn) {
            if (pdfPollTries < maxPdfPollTries) {
              console.log("[AXLX] PDFボタン待機中... (" + pdfPollTries + "/" + maxPdfPollTries + ")");
              setStatusBar("PDFボタン探索中 (" + pdfPollTries + "/" + maxPdfPollTries + ")...");
              setTimeout(findAndClickPdf, _pd(250));
              return;
            }
            var dlgBtns = Array.from(document.querySelectorAll('[role="dialog"] button'));
            console.error("[AXLX] PDFを出力ボタンが見つかりません（ポーリング終了）。モーダル内ボタン一覧:",
              dlgBtns.map(function(b){ return '"' + b.textContent.trim().slice(0,20) + '"' + (b.disabled ? "(disabled)" : ""); })
            );
            setStatusBar("❌ PDFボタン未発見（コンソールで確認）");
            cleanup();
            reject(new Error("「PDFを出力」ボタンが見つかりません"));
            return;
          }

          var pdfBtnText = pdfBtn.textContent.trim().slice(0, 15);
          console.log("[AXLX] PDFボタン発見:", pdfBtnText, "(試行" + pdfPollTries + "回目)");
          setStatusBar("PDFボタン[" + pdfBtnText + "]クリック!");
          // クリック直前にタイムスタンプを記録し、それ以降のblobのみ受け付ける
          var captureStart = Date.now();
          pdfHandler = function (e) {
            if (!e.data || e.data.from !== "axlx-itandi-pdf") return;
            // ts が付いている場合はクリック前のものを除外
            if (typeof e.data.ts === "number" && e.data.ts < captureStart) {
              console.log("[AXLX] 古いblobをスキップ (ts=" + e.data.ts + " < start=" + captureStart + ")");
              return;
            }
            cleanup();
            // itandiが生成した <a download="物件名.pdf"> からファイル名を取得
            var b64captured = e.data.b64;
            setTimeout(function () {
              var dlName = null;
              var dlLink = document.querySelector('a[download$=".pdf"]') ||
                           document.querySelector('[role="dialog"] a[download]') ||
                           document.querySelector('.itandi-bb-ui__Modalv2 a[download]');
              if (dlLink) {
                var fname = dlLink.getAttribute("download") || "";
                dlName = fname.replace(/\.pdf$/i, "").trim() || null;
                console.log("[AXLX] 物件名(download属性):", dlName);
              }
              resolve({ b64: b64captured, name: dlName });
            }, 150 + Math.floor(Math.random() * 250));
          };
          window.addEventListener("message", pdfHandler);
          // JSフック失敗時フォールバック：background.jsにダウンロード監視を依頼
          chrome.runtime.sendMessage({ type: "axlx-itandi-watch-download" });
          // axlx-start-pdf-capture を送ってから 60ms 待機してクリック
          window.postMessage({ from: "axlx-start-pdf-capture" }, "*");
          // cross-origin iframeにも同シグナルを送信（PDF生成がiframe内の場合に対応）
          document.querySelectorAll("iframe").forEach(function(fr) {
            try { fr.contentWindow.postMessage({ from: "axlx-start-pdf-capture" }, "*"); } catch(e) {}
          });
          console.log("[AXLX] PDFを出力クリック (captureStart=" + captureStart + ")");
          _itHumanPress(pdfBtn).then(function () {
            setStatusBar("PDFキャプチャ待機中...(最大60秒)");
          });
        }

        // ラジオ選択後500ms待機してからPDFボタン探索開始
        setTimeout(findAndClickPdf, 300 + Math.floor(Math.random() * 450));
        };
        if (radio12) {
          var _radioP = (radio12.getAttribute && radio12.getAttribute("role") === "radio")
            ? _itHumanPress(radio12)
            : Promise.resolve(clickRadioLabel(radio12));
          Promise.resolve(_radioP).then(function () {
            console.log("[AXLX] 12枚ラジオ選択完了");
            _afterRadio();
          }, function () { _afterRadio(); });
        } else {
          _afterRadio();
        }
      }

      // 物件資料ボタンをクリック（画面外の場合はスクロールして確実にクリックできる状態にする）
      console.log("[AXLX] 物件資料ボタンをクリック");
      setStatusBar("物件資料クリック...");
      // 2026-11-10 人間的な動き: 一瞬で飛ばさず、少しずつ動かす（人が資料のボタンまで目で追う形）
      try { btn.scrollIntoView({ behavior: "smooth", block: "center" }); } catch(e) { try { btn.scrollIntoView(); } catch (__) {} }
      // 2026-11-10 v2.6.0: 見えるカーソルで資料のボタンまで動いてから押す
      _itHumanPress(btn);

      // MutationObserver でモーダルの出現を監視（3段階フォールバック）
      var appeared = false;
      function tryDetectModal() {
        if (appeared) return;
        var modal = findOpenModal();
        if (!modal) return;
        appeared = true;
        if (modalObs) { modalObs.disconnect(); modalObs = null; }
        clearInterval(pollTimer);
        console.log("[AXLX] モーダル検出 (class=" + modal.className.slice(0, 60) + ")");
        setStatusBar("モーダル検出・2秒待機...");
        // 黄金ルール#4: itandiモーダルは1000msでは描画未完了→2000ms待機
        setTimeout(interactWithModal, 1400 + Math.floor(Math.random() * 1400));
      }

      modalObs = new MutationObserver(tryDetectModal);
      modalObs.observe(document.body, { childList: true, subtree: true });

      // MutationObserverが検知できない場合のポーリングバックアップ（500ms毎・最大15秒）
      pollTimer = setInterval(tryDetectModal, 500);
      setTimeout(function() {
        clearInterval(pollTimer);
        // モーダルが15秒以内に現れなければ即時リジェクト（60秒タイムアウトを待たない）
        if (!appeared) {
          cleanup();
          reject(new Error("モーダルが15秒以内に表示されませんでした（ボタンクリック失敗の可能性）"));
        }
      }, 15000);
    });
  }

  // ── PDF取得リトライラッパー（最大1回リトライ・失敗時フック再注入） ──
  async function captureOnePdfWithRetry(btn) {
    try {
      return await captureOnePdf(btn);
    } catch (e) {
      console.warn("[AXLX] PDF取得失敗（1回目）→ リトライ:", e.message);
      closeModal();
      pdfHookInjected = false;
      ensurePdfHook();
      await sleep(700 + Math.floor(Math.random() * 1200));
      return captureOnePdf(btn);
    }
  }

  // ── モーダルを閉じる ─────────────────────────────────────────────────
  /**
   * 2026-11-11 竹内さん「ほかに機械的な部分あるか？」:
   *   旧は「キャンセル」「閉じる」の**見えているボタンを一斉に**押していた（forEach で即 click）。
   *   人は1つ押して閉じたら終わり。→ 見えている最初の1つだけ押す（1回で閉じる）。
   */
  function closeModal() {
    var closeBtn = document.querySelector("button[aria-label='閉じる']");
    if (closeBtn) { _itHumanPress(closeBtn); return; }
    var cands = findBtnByText("キャンセル").concat(findBtnByText("閉じる"));
    for (var i = 0; i < cands.length; i++) {
      var r = cands[i].getBoundingClientRect();
      if (r.width > 0) { _itHumanPress(cands[i]); return; } // 見えている最初の1つだけ
    }
  }

  // ── popup.js からお客さん名＋IDを取得 ────────────────────────────────
  // popup未応答・未選択時は chrome.storage.local の最終選択顧客（名前・ID・条件）に
  // フォールバックする（bulk-dl.js と同一挙動。条件が無いと LINE の
  // 「🌟 一番オススメ」AIランキングが顧客条件なしで実行されてしまう）
  function getCustomerFromPopup(callback) {
    var timer;
    var storageFallback = function (liveId, liveConditions) {
      try {
        chrome.storage.local.get(["current_customer_name", "current_customer_id", "current_customer_conditions"], function (data) {
          data = data || {};
          callback(data.current_customer_name || null, liveId || data.current_customer_id || null, liveConditions || data.current_customer_conditions || null);
        });
      } catch (_) {
        callback(null, liveId || null, liveConditions || null);
      }
    };
    var handler = function (e) {
      if (!e.data || e.data.from !== "axlx-customer-response") return;
      clearTimeout(timer);
      window.removeEventListener("message", handler);
      if (e.data.name) {
        callback(e.data.name, e.data.id || null, e.data.conditions || null);
      } else {
        storageFallback(e.data.id || null, e.data.conditions || null);
      }
    };
    window.addEventListener("message", handler);
    window.postMessage({ from: "axlx-get-customer" }, "*");
    timer = setTimeout(function () {
      window.removeEventListener("message", handler);
      storageFallback(null, null);
    }, 800);
  }

  // ── v2.5.48 自動の送信の相手は「この入力を始めさせた一括の回のお客様」（itandi-guard.js bindFillCustomer / sendCustomer）──
  // 2026-09-30 本番: 🐥 さん・yasuki さんの ITANDI の一覧が ℳ さんに、YUMA の一覧が yasuki さんに付いた（property_pickups）。
  //   旧は送る直前に popup／storage へ「今のお客様は？」と聞くだけ＝別の所の状態を後から読む形で、前の人が返っても気付けなかった。
  //   background は入力の直前に axlx-set-fill-customer（誰の入力か）を必ず送る → 入力を始めた合図の時に結び（_itBound）、
  //   検索の完了（fill-done）で送信の相手として確定（_itRunBound）。手の送信（ボタン）・手の検索は今まで通り popup に聞く。
  var _itFillCtx = null;   // { id, name, at } 直近の axlx-set-fill-customer
  var _itBound = null;     // 入力を始めた合図の時に結んだお客様 { id, name }
  var _itRunBound = null;  // 検索の完了で確定した、この自動の送信の相手
  var _itCustomerFix = null; // 取り違えを直した回（点検の result に残す）
  try {
    chrome.runtime.onMessage.addListener(function (msg) {
      // 2026-11-11 竹内さん「AIXの部分に休憩時間等もちゃんと書いといて」: 休憩・昼休み・次のお客様までの間を枠に出す
      if (msg && msg.type === "axlx-work-note") {
        var _el = document.getElementById("axlx-itandi-count");
        if (_el) {
          var _t = String(msg.text || "");
          var _u = Number(msg.untilMs) || 0;
          var _paint = function () {
            var left = _u ? Math.max(0, Math.round((_u - Date.now()) / 1000)) : 0;
            _el.textContent = _t + (left > 0 ? "（あと" + left + "秒）" : "");
            if (_u && Date.now() >= _u) { clearInterval(_iv); _el.textContent = "0件"; }
          };
          var _iv = setInterval(_paint, 1000); _paint();
        }
        return;
      }
      if (msg && msg.type === "axlx-work-note-clear") {
        var _el2 = document.getElementById("axlx-itandi-count");
        if (_el2) _el2.textContent = "0件";
        return;
      }
      if (!msg || msg.type !== "axlx-set-fill-customer") return;
      _itFillCtx = msg.customerId ? { id: String(msg.customerId), name: msg.customerName || null, at: Date.now() } : null;
      // 答えは itandi-content.js が返す（ここは受けるだけ）
    });
  } catch (_) {}
  function _getSendCustomer(manual, cb) {
    getCustomerFromPopup(function (name, id, conditions) {
      var G = _G();
      if (manual || !G || !G.sendCustomer) { cb(name, id, conditions); return; }
      var who = G.sendCustomer({ name: name, id: id, conditions: conditions }, _itRunBound);
      if (who.mismatch) {
        console.warn("[AXLX itandi] ⚠ popup の答えたお客様（" + String(who.mismatch).slice(0, 8) + "）は、この入力を始めたお客様（" + String(who.id).slice(0, 8) + "）と違う → 入力を始めたお客様で送る");
        _itCustomerFix = { from: String(who.mismatch).slice(0, 36), to: String(who.id).slice(0, 36) };
      }
      cb(who.name, who.id, who.conditions);
    });
  }

  // ── LINE送信メイン ────────────────────────────────────────────────────
  function onSendToLine() {
    var targets = tracked.filter(function (t) { return t.cb.checked; });
    if (!targets.length) { alert("物件を選択してください"); return; }

    var lineBtn  = document.getElementById("axlx-itandi-line-btn");
    var lineOrig = lineBtn.textContent;
    lineBtn.disabled  = true;
    lineBtn.textContent = "準備中...";

    getCustomerFromPopup(function (customerName, customerId, customerConditions) {
      // v2.5.80 竹内「違うお客さんの物件がまぎれている」: この一覧を検索したお客様と今のお客様を照らす（search-stamp.js）
      var SS = (typeof self !== "undefined" ? self : window).AxlxSearchStamp;
      if (SS) {
        var r = SS.check({ stamp: SS.read(), cur: { cid: customerId, name: customerName }, now: Date.now(), selected: [] });
        if (!r.ok && !window.confirm(r.message)) { lineBtn.disabled = false; lineBtn.textContent = lineOrig; return; }
      }
      startSend(targets, customerName, customerId, lineBtn, lineOrig, null, customerConditions);
    });
  }

  // rowKey でフレッシュなボタンを取得（DOM更新後も正しいボタンをクリックできる）
  function findFreshBtn(rowKey) {
    var btns = findMaterialBtns();
    for (var i = 0; i < btns.length; i++) {
      if (makeRowKey(btns[i]) === rowKey) return btns[i];
    }
    return null;
  }

  function startSend(targets, customerName, customerId, lineBtn, lineOrig, onComplete, customerConditions) {
    // AD情報は事前に収集（物件名はPDFキャプチャ時に取得するのでフォールバック用）
    var propertyInfos = targets.map(function (t) {
      return extractPropertyInfo(t.btn);
    });

    lineBtn.textContent = "PDF取得中... (0/" + targets.length + ")";
    // 2026-09-18 竹内「違う物件のPDFが出てくる」:
    //   旧は PDF だけを pdfBase64List に push し、名前・AD は propertyInfos[j]（＝成功分の位置）で
    //   引いていたため、途中で1件でも取得に失敗すると、それ以降の PDF に前の物件の名前・AD が付いた。
    //   直し: 取れた PDF に「その行の情報」を組にして持たせる（誰の PDF かを取った側が持つ）。
    var captured        = []; // [{ pdf, name, info }] ← 必ず組で push する（並行配列を作らない）

    // 送信中はMutationObserverを停止（DOM更新でtargetsのボタン参照が無効化されるのを防ぐ）
    mutObs.disconnect();

    function finalizeSend() {
      mutObs.observe(document.body, { childList: true, subtree: true });
    }

    // ── 1件ずつキャプチャして全件集める → background.jsがBlobアップ→merge→LINE ──
    function processNext(i) {
      if (i >= targets.length) {
        // 全件キャプチャ完了 → background.jsに渡す（Blobアップ→merge→LINE送信）
        if (!captured.length) {
          finalizeSend();
          // ★ 2026-11-20: 自動の回（onComplete あり）は alert を出さない。alert は人が OK を押すまでページを止め、次のお客さんへ進めなくなる
          if (onComplete) console.warn("[AXLX itandi] PDFが1件も取得できませんでした → 0件として次へ");
          else alert("PDFが1件も取得できませんでした");
          lineBtn.disabled    = false;
          lineBtn.textContent = lineOrig;
          if (onComplete) onComplete(false, 0); // バッチハング防止: axlx-batch-customer-done を確実に送る
          return;
        }

        // 取れた組だけを残し、番号を 1 から詰め直す（PDF と説明文は必ず同じ組から作る）
        var sendItems = AxlxSendPairing.prepareItems(captured).items;
        var propertySummaries = sendItems.map(function (it) {
          // download属性の物件名 → extractPropertyInfo の名前 → "物件N" の優先順
          // 2026-09-24: 賃料・管理費・間取り・㎡・号室・交通（駅・徒歩）・AD を一覧の行から入れる（リアプロの説明文と同じ並び）
          var fi = it.info || {};
          var pdfName = it.name && it.name !== "物件" ? it.name : null;
          var infoForSummary = Object.assign({}, fi, { name: fi.name && fi.name !== "物件" ? fi.name : null });
          if (self.AxlxItandiRowParse) return self.AxlxItandiRowParse.buildSummary(it.rank, pdfName, infoForSummary);
          return "【" + it.rank + "】" + (pdfName || infoForSummary.name || ("物件" + it.rank));
        });

        lineBtn.textContent = "Blobアップ中... (1/" + sendItems.length + ")";
        var today = new Date().toLocaleDateString("ja-JP").replace(/\//g, "-");
        // itandi: propertyInfos から構造化候補データを生成（学習ループ用）
        var propertyPool = sendItems.map(function (it) {
          var fi = it.info || {};
          // 2026-09-25 竹内「候補の記憶を太くする」: 家賃・管理費・敷礼・間取り・㎡・号室・所在地・交通・築年月・階建・AD を全部残す
          //   （旧は rank・name・ad_months だけ）。資料の URL は background が Blob に上げた後に足す（pdf_url）
          if (self.AxlxItandiRowParse && self.AxlxItandiRowParse.toPoolData) {
            var pdfName0 = it.name && it.name !== "物件" ? it.name : null;
            return self.AxlxItandiRowParse.toPoolData(it.rank, pdfName0, fi, null);
          }
          // 2026-09-24: 旧は「AD 100%」を 100ヶ月と数えていた → 読んだ月数（100% = 1ヶ月）をそのまま使う
          return { rank: it.rank, name: it.name || fi.name || ("物件" + it.rank), ad_months: fi.adMonths != null ? fi.adMonths : null };
        });
        chrome.runtime.sendMessage({
          type:                "axlx-send-pdf-data-to-line",
          // 説明文と同じ組から取り出す（pdfBase64List を直接渡すと、また位置で対応づけることになる）
          pdf_data:            AxlxSendPairing.pluck(sendItems, "pdf"),
          file_name:           "物件まとめ_" + today + ".pdf",
          customer_name:       customerName || null,
          customer_id:         customerId || null,
          property_summaries:  propertySummaries,
          property_pool:       propertyPool,
          customer_conditions: customerConditions || null,
          site:                "itandi",
          // v2.5.81 この一覧を検索した時の条件（今のお客様の印の時だけ）→ 売上サポの回（property_pickups.search_conditions）
          search_stamp:        (function () { var SS = (typeof self !== "undefined" ? self : window).AxlxSearchStamp; return SS ? SS.forSend(SS.read(), customerId, Date.now()) : null; })(),
          sent_skipped:        _itPageSkipped || 0, // 2026-09-29 v2.5.41 このページで送付済みの部屋として選ばなかった数
        }, function (resp) {
          finalizeSend();
          lineBtn.disabled    = false;
          if (chrome.runtime.lastError || !resp || !resp.ok) {
            var errMsg = resp ? resp.error : (chrome.runtime.lastError ? chrome.runtime.lastError.message : "不明");
            if (onComplete) console.warn("[AXLX itandi] LINE送信エラー → 次へ: " + errMsg);
            else alert("LINE送信エラー:\n" + errMsg);
            lineBtn.textContent = lineOrig;
            if (onComplete) onComplete(false, 0);
            return;
          }
          // 選択をリセット
          targets.forEach(function (t) {
            t.cb.checked = false;
            checkedKeys.delete(t.rowKey);
          });
          updateBar();
          lineBtn.textContent = "✅ " + sendItems.length + "件 LINE送信完了！";
          setTimeout(function () { lineBtn.textContent = lineOrig; }, 5000);
          // 物件送った日付を自動更新（fire-and-forget）
          if (customerId) {
            fetch("https://sumora-ai-ui.vercel.app/api/property-tasks", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ customer_id: customerId }),
            }).catch(function () {});
          }
          /**
           * 2026-11-11 竹内さん「リアプロとitandiちゃんと人間の動きになっているか最終確認」:
           *   リアプロ（bulk-dl.js の _lookAtDocThenGo）は送った後に👀資料を見る間（3.5秒ほど・たまに長く）を置くが、
           *   ITANDI は送ったらすぐ次へ行っていた。**同じ間を ITANDI にも入れる**。
           *   長さは auto-run.js の lookAtDocMs（1か所）＝1.8〜13秒・5%で＋3〜6秒。
           */
          var _lookMs = 3500;
          try {
            if (self.AxlxAutoRun && self.AxlxAutoRun.lookAtDocMs) _lookMs = self.AxlxAutoRun.lookAtDocMs();
          } catch (_) { _lookMs = 3500; }
          if (_lookMs < 1800) _lookMs = 1800;
          if (_lookMs > 13000) _lookMs = 13000;
          console.log("[AXLX itandi] 👀 資料を見る間 " + Math.round(_lookMs / 1000) + "秒");
          try {
            var _cnt = document.getElementById("axlx-itandi-count");
            if (_cnt) _cnt.textContent = "👀 資料を見る（あと" + Math.round(_lookMs / 1000) + "秒）";
          } catch (_) {}
          setTimeout(function () { if (onComplete) onComplete(true, sendItems.length); }, _lookMs);
        });
        return;
      }

      lineBtn.textContent = "PDF取得中... (" + (i + 1) + "/" + targets.length + ")";
      // 進捗ハートビート: background の全ページ送信完了待機（無進捗5分）をリセット。
      // itandi の PDF キャプチャは1件数秒×多物件で5分を超えることがあり、
      // 固定タイムアウトのままだと送信中に次顧客の autofill が走って混線していた。
      try { chrome.runtime.sendMessage({ type: "axlx-batch-progress", customerId: customerId || null }, function () { void chrome.runtime.lastError; }); } catch (_) {}
      // DOM更新後もボタンを正しく取得
      // mutObs.disconnect()済みのため、DOM内に存在するなら元の参照を直接使う（rowKeyが全行同一になるバグ回避）
      var freshBtn;
      if (targets[i].btn && document.body.contains(targets[i].btn)) {
        freshBtn = targets[i].btn;
      } else {
        freshBtn = findFreshBtn(targets[i].rowKey) || targets[i].btn;
        if (freshBtn !== targets[i].btn) {
          console.warn("[AXLX] rowKey=" + targets[i].rowKey + " の物件資料ボタンが見つからず → findFreshBtn使用");
        }
      }
      captureOnePdfWithRetry(freshBtn)
        .then(function (result) {
          var b64  = result.b64;
          var name = result.name;
          console.log("[AXLX] PDF取得成功 " + (i + 1) + "件目 (" + Math.round(b64.length / 1024) + "KB) 物件名:" + (name || "不明"));
          // PDF・物件名・その行の情報を「組」で持つ（位置で後から突き合わせない）
          captured.push({ pdf: b64, name: name, info: propertyInfos[i] || null });
          closeModal();
          return sleep(500 + Math.floor(Math.random() * 1200)); // モーダルが完全に閉じるのを待つ（500ms→1000ms）
        })
        .then(function () { processNext(i + 1); })
        .catch(function (e) {
          console.warn("[AXLX] PDF取得失敗（リトライ後も失敗） " + (i + 1) + "件目:", e.message);
          closeModal();
          sleep(600 + Math.floor(Math.random() * 1600)).then(function () { processNext(i + 1); });
        });
    }

    processNext(0);
  }

  // ── 次ページボタンがあるか（押さない）: 上限ちょうどで選び終えた時、次のページがある時だけ「上限で打ち切った」と記録する ──
  function clickNextPageAvailable() {
    var btn = Array.from(document.querySelectorAll("button,a[href]")).find(function (b) {
      if (b.tagName === "BUTTON" && b.disabled) return false;
      var t = b.textContent.trim();
      return t === "次へ" || t === "次のページ" || t === ">" || t === "›" || t === "→";
    });
    return !!btn;
  }

  // ── 次ページボタンをクリック ─────────────────────────────────────────────
  function clickNextPage() {
    var btns = Array.from(document.querySelectorAll("button,a[href]"));
    var nextBtn = btns.find(function(b) {
      if (b.tagName === "BUTTON" && b.disabled) return false;
      var t = b.textContent.trim();
      return t === "次へ" || t === "次のページ" || t === ">" || t === "›" || t === "→";
    });
    if (!nextBtn) {
      nextBtn = Array.from(document.querySelectorAll("[aria-label]")).find(function(el) {
        var label = el.getAttribute("aria-label") || "";
        return label.includes("次") || label.toLowerCase().includes("next");
      });
    }
    if (nextBtn && !nextBtn.disabled) {
      // 2026-11-10 人間的な動き: 押す前に、ボタンが画面に入るまで少しずつ動かす（人が一覧の下まで目で追う形）
      try { nextBtn.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) { try { nextBtn.scrollIntoView(); } catch (__) {} }
      _itHumanPress(nextBtn);
      return true;
    }
    return false;
  }

  // ── 検索の点検（2026-09-25 竹内「0件だった場合ちゃんと検索されていない可能性がある」）──
  // axlx-batch-customer-done に「ページ数・読んだ行数・送った数・0件と決めた理由・件数表示の生の文字・URL」を載せる。
  // background は、ブレインの時だけその回の記録に足す。件数表示の場所は確かめていないので、画面の文字から「N件」の形を探して生のまま残す
  var _itAuditRes = null;
  var _itPageSkipped = 0;
  function _itLiveStep(customerId, k, d) {
    try {
      chrome.runtime.sendMessage(
        { type: "axlx-audit-live-step", customerId: customerId != null ? String(customerId) : null, k: k, d: d == null ? null : String(d).slice(0, 120) },
        function () { void chrome.runtime.lastError; }
      );
    } catch (_) {}
  }
  function _itAuditResult(extra) {
    var base = _itAuditRes || { pages: 0, read_rows: 0, sent_count: 0 };
    var pages = Number(base.pages) || 0;
    var readRows = Number(base.read_rows) || 0;
    var sent = Number(base.sent_count) || 0;
    var r = {
      site: "itandi",
      pages: pages,
      read_rows: readRows,
      sendable_rows: 0,
      sent_count: sent,
      property_count: readRows > 0 ? readRows : sent,
      zero_reason: null,
      url: String(location.href || "").slice(0, 300),
    };
    if (base.sent_skipped) r.sent_skipped = base.sent_skipped; // 2026-09-29 v2.5.41 送付済みの部屋として選ばなかった数
    // 2026-09-30 v2.5.42 選んだ部屋（見張りが送付済みの部屋を選んでいないか確かめる）
    if (base.picked_rooms && base.picked_rooms.length) r.picked_rooms = base.picked_rooms.slice(0, 150);
    // 2026-09-30 v2.5.43 更新日順で前回の検索より古い行で止めた（点検の result・見張りの C3）
    if (_itUpdateStop) r.stopped_at_last_search = _itUpdateStop;
    try {
      var A = self.AxlxSearchAudit;
      if (A && document.body) {
        var ct = A.readCountText(String(document.body.innerText || "").slice(0, 30000));
        r.count_text = ct.text;
        r.count_number = ct.number;
        if (ct.text == null && ct.number == null) r.count_unread = true;
        if (ct.number === 0) r.zero_reason = "count_zero";
        if (r.property_count === 0 && ct.number != null) r.property_count = ct.number;
      } else {
        r.count_text = null; r.count_number = null; r.count_unread = true;
      }
    } catch (_) {
      r.count_text = null; r.count_number = null; r.count_unread = true;
    }
    if (r.read_rows === 0 && !r.zero_reason) r.zero_reason = "no_rows";
    var merged = Object.assign(r, extra || {});
    try {
      var A2 = self.AxlxSearchAudit;
      if (A2 && A2.ensureResultCounts) merged = A2.ensureResultCounts(merged);
    } catch (_) {}
    return merged;
  }

  // ── 2026-09-27 自動便（auto_schedule）の指定（background が storage に置く・chrome-extension/auto-run.js）──
  // 竹内「ITANDI もおねがい」: 午後の便＝1ページ・更新順／午前の便＝3ページ。お客様（とサイト）が合う時だけ使う（手動の検索は今までどおり）
  var _autoRunStored = null;
  function _AR() { return (typeof self !== "undefined" ? self : window).AxlxAutoRun || null; }
  try {
    var _arKey = _AR() ? _AR().STORAGE_KEY : "axlx_auto_run";
    chrome.storage.local.get([_arKey], function (r) { _autoRunStored = (r && r[_arKey]) || null; });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === "local" && ch[_arKey]) _autoRunStored = ch[_arKey].newValue || null;
    });
  } catch (_) {}
  function _autoRunFor(customerId) {
    var A = _AR();
    return A ? A.forCustomer(_autoRunStored, customerId, "itandi", Date.now()) : null;
  }

  // ── 全ページ自動送信 ─────────────────────────────────────────────────────
  // _manual=true で呼ぶとスタッフモードチェックをスキップ（手動ボタン押下用）
  function autoSendAllPages(_manual) {
    if (_guideBlocksAuto("autoSendAllPages")) return; // 案内モードの間はページをめくって送らない（スタッフがチェックして「売上番長に送る」）
    if (_autoSendInProgress) return;
    // ★ 2026-11-22: スタッフでも選んだ客の自動送信は開く（_autoModeOn が関所・手動ボタンも可）
    if (!_manual && _staffModeOn && !_autoModeOn) {
      console.log("[AXLX itandi] スタッフモード中（自動押しOFF）→ autoSendAllPages をスキップ");
      return;
    }
    _autoSendInProgress = true;
    _itManualRun = !!_manual;
    _itPicked = 0;
    _itRowCut = false;
    _itUpdateCarry = null; // 2026-09-30 v2.5.43 更新順の止め（この回の持ち越し）
    _itUpdateStop = null;
    var _totalSentCount = 0; // 全ページ合計送信件数（axlx-batch-customer-done に渡す）
    _itAuditRes = { pages: 0, read_rows: 0, sent_count: 0 };
    _itCustomerFix = null;
    _getSendCustomer(_manual, function(customerName, customerId, customerConditions) {
      if (_itCustomerFix && _itAuditRes) _itAuditRes.customer_fix = _itCustomerFix;
      // 2026-09-30 v2.5.42 竹内「ITANDI で条件指定ちゃんとできていなければ件数多すぎるバグ…」:
      //   1ページ目の資料を1件も開く前に、行（家賃・間取り・所在地）と件数の文字を background に見せる（itandi-guard.js）。
      //   一括の回で「条件が効いていない形」なら資料を取りに行かずに止め、background が1回だけ入れ直す（手動の送信は見ない）
      _itPrecheck(customerId, _manual, function (pre) {
        if (pre && pre.action === "stop") {
          _autoSendInProgress = false;
          _pendingAutoSendDispatched = false;
          tracked.forEach(function (t) { t.cb.checked = false; });
          checkedKeys.clear();
          updateBar();
          _itAuditRes = { pages: 1, read_rows: tracked.length, sent_count: 0 };
          console.warn("[AXLX itandi] 条件が効いていない形 → 資料をダウンロードせずに止める: " + ((pre.guard && pre.guard.reasons) || []).join("・"));
          _itLiveStep(customerId, "dl:it_handoff", "guard_stopped");
          try {
            chrome.runtime.sendMessage(
              { type: "axlx-batch-customer-done", customerId: customerId, propertyCount: null, audit: _itAuditResult({ guard: pre.guard || null, guard_stopped: true }) },
              function () { void chrome.runtime.lastError; }
            );
          } catch (_) {}
          return;
        }
        _runAllPages(customerName, customerId, customerConditions);
      });
    });
    function _runAllPages(customerName, customerId, customerConditions) {
      _autoSendOnePage(customerName, customerId, customerConditions, function done(ok, count) {
        if (ok && count) _totalSentCount += count;
        if (_itAuditRes) _itAuditRes.sent_count = _totalSentCount;
        // 2026-09-30 v2.5.42 竹内「ITANDI も一回での上限を作る。物件数で」: 1回で選ぶ物件の数の上限（itandi-guard.js MAX_ROWS）。手動の送信は今までどおり
        if (!_manual && (_itRowCut || (_G() && _itPicked >= _G().MAX_ROWS && clickNextPageAvailable()))) {
          _autoSendInProgress = false;
          _pendingAutoSendDispatched = false;
          var _rowMax = _G() ? _G().MAX_ROWS : null;
          console.log("[AXLX itandi] 1回の物件数の上限（" + _rowMax + "件）→ 次へ totalSent=" + _totalSentCount);
          _itLiveStep(customerId, "dl:it_handoff", "row_limit=" + _totalSentCount);
          try {
            chrome.runtime.sendMessage(
              { type: "axlx-batch-customer-done", customerId: customerId, propertyCount: _totalSentCount, audit: _itAuditResult({ row_limit: _rowMax }) },
              function () { void chrome.runtime.lastError; }
            );
          } catch (_) {}
          return;
        }
        // 2026-09-30 v2.5.43 更新日順の一覧で前回の検索より古い行まで来た → 次のページは開かない（update-order-stop.js）
        if (!_manual && _itUpdateStop && clickNextPageAvailable()) {
          _autoSendInProgress = false;
          _pendingAutoSendDispatched = false;
          console.log("[AXLX itandi] 前回の検索より古い行まで来た → 次のページは開かない totalSent=" + _totalSentCount);
          _itLiveStep(customerId, "dl:it_handoff", "update_stop=" + _totalSentCount);
          try {
            chrome.runtime.sendMessage(
              { type: "axlx-batch-customer-done", customerId: customerId, propertyCount: _totalSentCount, audit: _itAuditResult() },
              function () { void chrome.runtime.lastError; }
            );
          } catch (_) {}
          return;
        }
        // 2026-09-27 竹内「ITANDI もおねがい」: 自動便はページ数に上限（午後の便 1・午前の便 3＝リアプロと同じ）。手動・他の一括は今までどおり全ページ
        // 2026-11-16 竹内「最大3／新着は5」: resolveMaxPages（指定→新着5→既定3）
        var _itOpts = _autoRunFor(customerId);
        var _itLimit = _AR()
          ? (_AR().resolveMaxPages ? _AR().resolveMaxPages(_itOpts, null) : _AR().pageLimit(_itOpts, _AR().DEFAULT_MAX_PAGES || null))
          : null;
        if (_itLimit && _itAuditRes && _itAuditRes.pages >= _itLimit && !_manual) {
          _autoSendInProgress = false;
          _pendingAutoSendDispatched = false;
          console.log("[AXLX itandi] 自動便の " + _itLimit + "ページ上限 → 次へ totalSent=" + _totalSentCount);
          _itLiveStep(customerId, "dl:it_handoff", "page_limit=" + _totalSentCount);
          try {
            chrome.runtime.sendMessage(
              { type: "axlx-batch-customer-done", customerId: customerId, propertyCount: _totalSentCount, audit: _itAuditResult({ page_limit: _itLimit }) },
              function () { void chrome.runtime.lastError; }
            );
          } catch (_) {}
          return;
        }
        var clicked = clickNextPage();
        if (!clicked) {
          _autoSendInProgress = false;
          _pendingAutoSendDispatched = false;
          console.log("[AXLX itandi] 全ページ送信完了 totalSent=" + _totalSentCount);
          _itLiveStep(customerId, "dl:it_handoff", "all_pages=" + _totalSentCount);
          // リアプロ(bulk-dl.js)と同様に background.js へ完了シグナルを送る
          try {
            chrome.runtime.sendMessage(
              { type: "axlx-batch-customer-done", customerId: customerId, propertyCount: _totalSentCount, audit: _itAuditResult() },
              function () { void chrome.runtime.lastError; }
            );
          } catch (_) {}
          return;
        }
        _itLiveStep(customerId, "dl:it_next", "page=" + ((_itAuditRes && _itAuditRes.pages) || 0));
        // 次ページのDOM更新を待ってから再送
        setTimeout(function() {
          inject();
          setTimeout(function() {
            if (tracked.length > 0) {
              _autoSendOnePage(customerName, customerId, customerConditions, done);
            } else {
              _autoSendInProgress = false;
              _pendingAutoSendDispatched = false;
              _itLiveStep(customerId, "dl:it_handoff", "next_empty=" + _totalSentCount);
              // 次ページに物件がなかった（ページ移動後0件）→ 完了シグナル
              try {
                chrome.runtime.sendMessage(
                  { type: "axlx-batch-customer-done", customerId: customerId, propertyCount: _totalSentCount, audit: _itAuditResult({ next_page_empty: true }) },
                  function () { void chrome.runtime.lastError; }
                );
              } catch (_) {}
            }
          }, 1200 + Math.floor(Math.random() * 1600));
        }, 600 + Math.floor(Math.random() * 1000));
      });
    }
  }

  // ── 2026-09-30 v2.5.42 ITANDI の1回の上限（物件数）・条件が効いていない検索の見分け（chrome-extension/itandi-guard.js）──
  function _G() { return (typeof self !== "undefined" ? self : window).AxlxItandiGuard || null; }
  var _itManualRun = false;
  var _itPicked = 0;      // この回で選んだ（資料を取りに行った）物件の数
  var _itRowCut = false;  // 上限で選ばなかった行があった
  var _IT_PRECHECK_WAIT_MS = 4000; // background の答えの期限（来なければ今まで通り進む）
  /** 1ページ目の行と件数を background に見せ、止めるか聞く。手動の送信・一括でない回・答えが無い時は進む */
  function _itPrecheck(customerId, manual, cb) {
    var G = _G();
    if (manual || !G || !tracked.length) { cb({ action: "proceed" }); return; }
    var rows = [];
    try {
      tracked.slice(0, 40).forEach(function (t) {
        var info = extractPropertyInfo(t.btn) || {};
        rows.push({ rentYen: info.rentYen != null ? info.rentYen : null, layout: info.layout || null, address: info.address || null, name: info.name || null, room: info.room || null });
      });
    } catch (_) {}
    var count = null;
    try { count = G.readCount(String((document.body && document.body.innerText) || "").slice(0, 30000)); } catch (_) {}
    var answered = false;
    var timer = setTimeout(function () { if (answered) return; answered = true; cb({ action: "proceed", why: "no_answer" }); }, _IT_PRECHECK_WAIT_MS);
    try {
      chrome.runtime.sendMessage({ type: "axlx-itandi-precheck", customerId: customerId || null, rows: rows, count: count, rows_total: tracked.length }, function (resp) {
        void chrome.runtime.lastError;
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        cb(resp && resp.action ? resp : { action: "proceed" });
      });
    } catch (_) {
      if (!answered) { answered = true; clearTimeout(timer); cb({ action: "proceed" }); }
    }
  }
  /** 選んだ部屋（建物名＋号室）を点検に残す（見張りが送付済みの部屋を選んでいないか確かめる・150件まで） */
  function _itRememberPicked(targets) {
    if (!_itAuditRes) return;
    var list = _itAuditRes.picked_rooms || (_itAuditRes.picked_rooms = []);
    targets.forEach(function (t) {
      if (list.length >= 150) return;
      var info = extractPropertyInfo(t.btn) || {};
      if (info.name && info.name !== "物件") list.push({ n: String(info.name).slice(0, 60), r: info.room ? String(info.room).slice(0, 12) : null });
    });
  }

  // ── 2026-09-29 v2.5.41 送付済みの部屋（background が一括の1人ごとに storage.session に置く・chrome-extension/sent-skip.js）──
  // 竹内「一度送ったことがある物件はダウンロードもしないようにすれば更に問題なく物件検索できる。人間の動きのように」:
  //   建物名＋号室（itandi-row-parse の一覧の行の読み）が送付済みの部屋と同じ行は選ばない＝資料の PDF を開かない（モーダルも開かない）。
  //   号室が無い・名前が読めない行は選ぶ（迷ったら飛ばさない）。スタッフモードは飛ばさない
  var _sentRoomsStored = null;
  function _SK() { return (typeof self !== "undefined" ? self : window).AxlxSentSkip || null; }
  try {
    var _skKey = _SK() ? _SK().STORAGE_KEY : "axlx_sent_rooms";
    chrome.storage.session.get([_skKey], function (r) { _sentRoomsStored = (r && r[_skKey]) || null; });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === "session" && ch[_skKey]) _sentRoomsStored = ch[_skKey].newValue || null;
    });
  } catch (_) {}
  function _applySentSkipIt(customerId) {
    var SK = _SK();
    var idx = SK && !_staffModeOn ? SK.indexFor(_sentRoomsStored, customerId, Date.now()) : null;
    if (!idx) return 0;
    var n = 0, names = [], _toUncheck = [];
    tracked.forEach(function (t) {
      if (!t.cb.checked) return;
      var info = extractPropertyInfo(t.btn);
      if (info && info.room && SK.isSentRoom(idx, info.name, info.room)) {
        _toUncheck.push(t); n++;
        if (names.length < 5) names.push(info.name + " " + info.room);
      }
    });
    // 2026-11-10: 「チェックを入れる」は1件ずつ（人の間）だが、ここは「送付済みを外す」選別。
    //   外し漏れると送付済みの資料を取りに行ってしまうので、**待たずにその場で外す**（見た目の一斉チェックではない・押した後に外れる）
    _toUncheck.forEach(function (t) { try { t.cb.checked = false; } catch (_) {} checkedKeys.delete(t.rowKey); });
    if (n) console.log("[AXLX itandi] 送付済みの部屋 " + n + "件は選ばない（資料を開かない）: " + names.join("・"));
    return n;
  }

  // ── 2026-09-30 v2.5.43 竹内「更新順で検索していたら、その更新順以降は見なくて大丈夫」（chrome-extension/update-order-stop.js）──
  //   ITANDI の一覧の並びは実物で確かめていないので「並びが分からない」扱い: 行の「更新」の語の近くの日付（「更新日 2026/09/29」「3日前に更新」等）が
  //   読めて、10行以上そろって新しい→古いの時だけ更新日順とみなし、前回の検索（このお客様×ITANDI・last_search_at）より古い行から先は選ばず次のページも開かない。
  //   ⚠ 止めるのは「前回の検索より古い行」であって「送付済みの行」ではない（送付済みでも新しく更新された部屋は見る。送付済みの飛ばしは _applySentSkipIt のまま）。
  //   読めない・前回が分からない・並びが更新日順でない時は今まで通り（ページの上限まで）。手動の送信・スタッフモードは見ない
  var _itUpdateCarry = null;
  var _itUpdateStop = null;
  function _UO() { return (typeof self !== "undefined" ? self : window).AxlxUpdateOrderStop || null; }
  function _itRowTextOf(btn) {
    var el = btn;
    for (var i = 0; i < 14 && el && !(/円/.test(el.innerText || "") && /㎡/.test(el.innerText || "")); i++) el = el.parentElement;
    return el ? String(el.innerText || "").replace(/\s+/g, " ").slice(0, 400) : "";
  }
  function _applyUpdateOrderStopIt(customerId) {
    var U = _UO();
    if (!U || _itManualRun || _staffModeOn || _itUpdateStop || !tracked.length) return null;
    var opts = _autoRunFor(customerId);
    var lastIso = opts && opts.last_search_at ? String(opts.last_search_at) : null;
    if (!lastIso) return null;
    var now = Date.now();
    var rows = tracked.map(function (t) {
      var txt = "";
      try { txt = _itRowTextOf(t.btn); } catch (_) {}
      return { newest: txt ? U.newestPossibleMs(txt, now, { requireLabel: true }) : null, text: txt.slice(0, 60) };
    });
    var dec = U.decideStop({ rows: rows, lastSearchMs: Date.parse(lastIso), nowMs: now, order: "unknown", carry: _itUpdateCarry });
    _itUpdateCarry = dec.carry;
    if (dec.stopIndex < 0) return null;
    _itUpdateStop = U.stopRecord(dec.carry, _itAuditRes ? (_itAuditRes.pages || 0) + 1 : null, lastIso, "itandi");
    var n = 0;
    // 2026-11-10: ここも「選別で外す」処理なので待たずに外す（送付済みの時と同じ理由＝取りこぼすと古い物件を選ぶ）
    tracked.slice(dec.stopIndex).forEach(function (t) { if (t.cb.checked) { try { t.cb.checked = false; } catch (_) {} checkedKeys.delete(t.rowKey); n++; } });
    console.log("[AXLX itandi] " + (U.describeStop(_itUpdateStop) || "前回の検索より古い行で止めた") + " → この行から先の " + n + "件は選ばず、次のページも開かない");
    return _itUpdateStop;
  }

  // ── 2026-11-10 竹内「itandi も今一気に☑して送るになってるけど、リアプロのように1つずつにする。
  //  まとめてチェックではなくて1つずつ行う」──
  //   旧: tracked.forEach(function(t){ t.cb.checked = true; }) で全部を一瞬で選択（代入なので見た目が一斉に変わる＝機械らしい）。
  //   新: 1件ずつ、人の間（120〜320ms・たまに一息）を空けて押していく。押すのは cb.click()（change が飛ぶ＝updateBar も動く）。
  //   next(done) は全部押し終わってから1回呼ぶ（押し終わる前に資料を取りに行かない）。
  /**
   * 2026-11-11 竹内さん「itandi側ほかの部分リアプロと比べて人間の動きとして弱い部分見つけて改善する」:
   *   押す順を人のように散らす（リアプロ bulk-dl.js の _humanPickOrder と同じ考え）。
   *   最初の1〜3件は上から → 近く（±1〜3）／少し飛ぶ（±4〜10）／大きく飛ぶ／10%で1〜2つ前へ戻る。全部1回ずつ。
   */
  function _itHumanPickOrder(list) {
    var n = list.length;
    if (n <= 1) return list.slice();
    var picked = {}, out = [];
    var startCount = Math.min(n, 1 + Math.floor(Math.random() * 3));
    for (var i = 0; i < startCount; i++) { picked[i] = 1; out.push(list[i]); }
    var guard = 0;
    while (out.length < n && guard++ < n * 60) {
      var cur = out.length - 1;
      var r = Math.random();
      var nxt = -1;
      if (r < 0.10 && out.length >= 3) {
        var idx = out.length - 1 - (1 + Math.floor(Math.random() * Math.min(2, out.length - 1)));
        var bk = out[idx];
        var bki = list.indexOf(bk);
        if (bki >= 0 && !picked[bki]) nxt = bki;
      }
      if (nxt < 0 && n >= 4 && r < 0.60) {
        var far = cur + 2 + Math.floor(Math.random() * Math.min(5, n - 2));
        if (far < n && !picked[far]) nxt = far;
        else if (cur - 2 >= 0 && !picked[cur - 2]) nxt = cur - 2;
      }
      if (nxt < 0) {
        if (r < 0.55) nxt = cur + (1 + Math.floor(Math.random() * 3)) * (Math.random() < 0.82 ? 1 : -1);
        else if (r < 0.85) nxt = cur + (4 + Math.floor(Math.random() * 7)) * (Math.random() < 0.6 ? 1 : -1);
        else nxt = Math.floor(Math.random() * n);
      }
      if (!(nxt >= 0 && nxt < n) || picked[nxt]) nxt = -1;
      if (nxt < 0) {
        for (var k = 1; k <= n && nxt < 0; k++) {
          if (cur + k < n && !picked[cur + k]) nxt = cur + k;
          else if (cur - k >= 0 && !picked[cur - k]) nxt = cur - k;
        }
      }
      if (nxt < 0) { for (var j = 0; j < n; j++) if (!picked[j]) { nxt = j; break; } }
      if (nxt < 0) break;
      picked[nxt] = 1; out.push(list[nxt]);
    }
    // 取りこぼしがあれば足す（必ず全件1回ずつ）
    for (var m = 0; m < n; m++) if (!picked[m]) out.push(list[m]);
    return out;
  }

  function _humanCheckAll(cbs, next) {
    var list = (cbs || []).filter(function (cb) { return cb && !cb.checked; });
    if (!list.length) { if (next) next(0); return; }
    /**
     * 2026-11-11 竹内さん「itandi側ほかの部分リアプロと比べて人間の動きとして弱い部分見つけて改善する」:
     *   旧は上から1件ずつ＝機械的。リアプロ（bulk-dl.js の _humanPickOrder）と同じ考えで**人が見て回る順**にする。
     *   最初の1〜3件は上から → 近く／少し飛ぶ／大きく飛ぶ／たまに戻って見直す。全部1回ずつ（重複なし）。
     */
    list = _itHumanPickOrder(list);
    var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
    var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
    var i = 0;
    function step() {
      if (i >= list.length) { if (next) next(list.length); return; }
      var cb = list[i++];
      try {
        if (!cb.isConnected || cb.checked) { step(); return; }
        // 人が目で探して押す形: 画面に入れてから押す（一瞬で飛ばさない）
        try { cb.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {}
        // 2026-11-10 v2.6.0 竹内さん「ちゃんとマウス動かしてクリックまでつながるようにする」: 見えるカーソルで動いてから押す
        _itHumanPress(cb).then(function () { afterPress(); }, function () { afterPress(); });
        return;
      } catch (_) {}
      afterPress();
      function afterPress() {
      // 押す間 120〜320ms（対数正規・右に裾）。8%ほどで「一覧を目で追う」500〜1100ms をはさむ
      // 2026-11-10 v2.5.99 竹内さん「ボタン選択する際人間ならたまにまよう」: 送る部屋を選ぶ所は 15% で迷う（3段）
      var wait = H && H.logNormalDelay ? H.logNormalDelay(200, 0.32) : (120 + Math.floor(Math.random() * 200));
      if (Math.random() < 0.15 * (0.75 + Math.random() * 0.5)) {
        var _hr = Math.random();
        wait += _hr < 0.65 ? 250 + Math.floor(Math.random() * 350)
              : _hr < 0.95 ? 700 + Math.floor(Math.random() * 900)
              : 1800 + Math.floor(Math.random() * 2700);
      } else if (Math.random() < 0.08) {
        wait += 400 + Math.floor(Math.random() * 600);
      }
      setTimeout(step, wait);
      }
    }
    step();
  }

  function _autoSendOnePage(customerName, customerId, customerConditions, onComplete) {
    if (_guideBlocksAuto("_autoSendOnePage")) return; // 終わりの知らせ（onComplete）は返さない＝次のページへ進まない
    _itLiveStep(customerId, "dl:it_list", "rows=" + tracked.length);
    // BUG-B修正: 顧客切り替え時に前顧客のrowKeyを必ずリセット（混入バグ対策）
    checkedKeys.clear();
    // 全選択（2026-11-10: 1件ずつ人の間を空けて押す。押し終わってから下の選別へ）
    _humanCheckAll(tracked.map(function (t) { return t.cb; }), function () {
      tracked.forEach(function (t) { if (t.cb.checked) checkedKeys.add(t.rowKey); else checkedKeys.delete(t.rowKey); });
      _afterHumanCheck(customerName, customerId, customerConditions, onComplete);
    });
  }

  function _afterHumanCheck(customerName, customerId, customerConditions, onComplete) {
    // 2026-09-29 v2.5.41 送付済みの部屋は選ばない
    var _pageSkipped = _applySentSkipIt(customerId);
    if (_itAuditRes) _itAuditRes.sent_skipped = (_itAuditRes.sent_skipped || 0) + _pageSkipped;
    _itPageSkipped = _pageSkipped;
    // 2026-09-30 v2.5.43 更新日順なら前回の検索より古い行から先は選ばない（送付済みの飛ばしの後・物件数の上限の前）
    _applyUpdateOrderStopIt(customerId);
    // 2026-09-30 v2.5.42 1回の物件数の上限（手動の送信は見ない）: 上限を超えた行は選ばない（資料を開かない）
    var G = _G();
    if (G && !_itManualRun) {
      var _checkedNow = tracked.filter(function (t) { return t.cb.checked; });
      var _allow = G.capForPage(_itPicked, _checkedNow.length, G.MAX_ROWS);
      if (_allow < _checkedNow.length) {
        _checkedNow.slice(_allow).forEach(function (t) { t.cb.checked = false; checkedKeys.delete(t.rowKey); });
        _itRowCut = true;
        console.log("[AXLX itandi] 1回の物件数の上限 " + G.MAX_ROWS + "件 → このページは " + _allow + "件だけ選ぶ（" + (_checkedNow.length - _allow) + "件は選ばない）");
      }
    }
    updateBar();
    var targets = tracked.filter(function(t) { return t.cb.checked; });
    _itPicked += targets.length;
    _itRememberPicked(targets);
    if (_itAuditRes) { _itAuditRes.pages += 1; _itAuditRes.read_rows += targets.length; } // 検索の点検: ページ数・読んだ行数
    if (!targets.length) { onComplete(true); return; }
    var lineBtn = document.getElementById("axlx-itandi-line-btn");
    if (!lineBtn) { onComplete(false); return; }
    var lineOrig = lineBtn.textContent;
    lineBtn.disabled = true;
    startSend(targets, customerName, customerId, lineBtn, lineOrig, onComplete, customerConditions);
  }

  // ── 自動送信アームリスナー ────────────────────────────────────────────────
  // Step1: underbar.js が autofill-initiated を送ったらボタンスナップショット
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.from !== "axlx-itandi-autofill-initiated") return;
    _autofillInitiated = true;
    // v2.5.48: この入力を始めさせたお客様を結ぶ（一括の回だけ・手の検索は null＝popup に聞く）
    _itBound = _G() && _G().bindFillCustomer ? _G().bindFillCustomer(_itFillCtx, Date.now()) : null;
    _preAutofillBtns = new Set(findMaterialBtns());
    _pendingAutoSendDispatched = false;
    // 前顧客の0件検出タイマーが残っていたら停止（次顧客のコンテキストで誤発火しないよう）
    if (_zeroDetectTimer) { clearInterval(_zeroDetectTimer); _zeroDetectTimer = null; }
    console.log("[AXLX itandi] autofill initiated, snapshot=" + _preAutofillBtns.size + "btn");
  });

  // Step2: 検索完了シグナル → 自動送信をアーム + inject()で新ボタン確認
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.from !== "aixlinx-fill-done") return;
    if (!_autofillInitiated) return;
    // v2.5.45: 検索を押す前に止まった回（skip）は一覧が前のお客様の結果のまま → 送らない（background はこのサイトを飛ばす）
    if (e.data.skip) { _autofillInitiated = false; console.log("[AXLX itandi] 検索を押していない回（" + String(e.data.error || "").slice(0, 60) + "）→ 送信を始めない"); return; }
    _autoSendArmed = true;
    _autofillInitiated = false;
    _itRunBound = _itBound; // v2.5.48 この検索の結果を送る相手（一括の回のお客様・手の検索は null）
    console.log("[AXLX itandi] fill-done 受信 → 全ページ自動送信 armed" + (_itRunBound ? "（送る相手 " + String(_itRunBound.id).slice(0, 8) + "）" : ""));
    // DOMがまだ更新中の場合がある → 1.5秒後に明示的にinject()を呼んで新ボタンを検出
    setTimeout(function() { inject(); }, 900 + Math.floor(Math.random() * 1300));
    // 0件確定ポーリング: 15秒以内に物件資料ボタンが出現しなければ0件確定
    // → axlx-batch-customer-done を送信して background.js のタイムアウト待機（5分）を解除する
    if (_zeroDetectTimer) { clearInterval(_zeroDetectTimer); _zeroDetectTimer = null; }
    var _zeroDeadline = Date.now() + 15000;
    _zeroDetectTimer = setInterval(function() {
      if (!_autoSendArmed) { clearInterval(_zeroDetectTimer); _zeroDetectTimer = null; return; }
      if (tracked.length > 0) { clearInterval(_zeroDetectTimer); _zeroDetectTimer = null; return; }
      if (Date.now() < _zeroDeadline) return;
      // 15秒経過しても物件なし → 0件確定
      clearInterval(_zeroDetectTimer); _zeroDetectTimer = null;
      _autoSendArmed = false;
      _pendingAutoSendDispatched = true;
      console.log("[AXLX itandi] 15秒経過・物件なし確定 → 0件としてaxlx-batch-customer-done送信");
      _getSendCustomer(false, function(_n, customerId) {
        _itLiveStep(customerId, "dl:it_handoff", "no_rows_15s");
        try {
          chrome.runtime.sendMessage(
            { type: "axlx-batch-customer-done", customerId: customerId || null, propertyCount: 0, audit: (function () { _itAuditRes = null; return _itAuditResult({ zero_reason: "no_rows_15s" }); })() },
            function() { void chrome.runtime.lastError; }
          );
        } catch (_) {}
      });
    }, 1000);
  });

  // ── MutationObserver（チェックボックスの再注入） ──────────────────────
  // 2026-10-06 v2.5.73: 拡張が書いた物（チェックボックス・札・光・枠）だけの変化では物件資料のボタンを探し直さない（own-mutation.js）。
  //   見えていないタブでは探さない（見えた時に1回）。数え: localStorage axlx_perf=1 で 10秒ごとにコンソールへ
  var _itOM = (typeof self !== "undefined" ? self : window).AxlxOwnMut;
  var _itScanPendingHidden = false;
  try {
    if (localStorage.getItem("axlx_perf") === "1") setInterval(function () {
      console.log("[AXLX itandi-bulk perf 10s] 見張り " + _itPerf.obs + "回（拡張の書き込みだけで飛ばした " + _itPerf.obsOwn + "）・ボタン探し " + _itPerf.scan + "回・付け直し " + _itPerf.inject + "回（同じで飛ばした " + _itPerf.injectSkip + "）");
      _itPerf = { obs: 0, obsOwn: 0, scan: 0, inject: 0, injectSkip: 0 };
    }, 10000);
  } catch (_) {}
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && _itScanPendingHidden) { _itScanPendingHidden = false; if (!injectTimer) injectTimer = setTimeout(function () { inject(); injectTimer = null; }, 300); }
  });
  var mutObs = new MutationObserver(function (muts) {
    _itPerf.obs++;
    var _own = !!(_itOM && _itOM.onlyOwn(muts));
    if (!_own) dockItBarSoon(); // v2.5.74: ITANDI の帯が出た・消えた → 枠の位置を見直す
    if (injectTimer) return;
    if (_own) { _itPerf.obsOwn++; return; }
    if (document.hidden) { _itScanPendingHidden = true; return; }
    _itPerf.scan++;
    // 物件資料ボタンにチェックボックスが付いていないものがあれば再注入
    var btns   = findMaterialBtns();
    var uninj  = btns.filter(function (b) {
      var prev = b;
      for (var i = 0; i < 6 && prev.parentElement; i++) {
        prev = prev.parentElement;
        if (prev.querySelector(".axlx-itandi-cb")) return false; // 既存あり
        if (prev.classList && prev.classList.contains("CommonButton")) {
          // cb は CommonButton の「兄弟」に注入される → 親要素で存在判定してから確定
          // （サブツリー内だけ見て break すると常に「未注入」と誤判定し
          //   inject() が250〜600msごとに永久再実行される）
          return !(prev.parentElement &&
                   prev.parentElement.querySelector(".axlx-itandi-cb"));
        }
      }
      return true; // チェックボックスなし
    });
    if (uninj.length > 0) {
      injectTimer = setTimeout(function () { inject(); injectTimer = null; }, 250 + Math.floor(Math.random() * 350));
    }
  });

  // background.jsからのメッセージ受信
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg) {
      // Blobアップロード進捗更新
      if (msg.type === "axlx-blob-upload-progress") {
        var lineBtn = document.getElementById("axlx-itandi-line-btn");
        if (lineBtn) {
          lineBtn.textContent = "Blobアップ中... (" + msg.current + "/" + msg.total + ")";
        }
      }
      // ダウンロード経由でキャプチャしたPDF（JSフック失敗時フォールバック）
      if (msg.type === "axlx-itandi-pdf-by-download") {
        console.log("[AXLX] DLフォールバック: PDF取得成功 " + Math.round((msg.b64 || "").length / 1024) + "KB");
        window.postMessage({ from: "axlx-itandi-pdf", b64: msg.b64, ts: msg.ts }, "*");
      }
    });
  }

  function start() {
    ensureBar();
    ensurePdfHook();
    setTimeout(inject, 900 + Math.floor(Math.random() * 1300));
    mutObs.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
  window.addEventListener("load", function () { setTimeout(inject, 1800 + Math.floor(Math.random() * 1400)); });
})();
