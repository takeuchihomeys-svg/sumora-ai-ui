(function () {
  "use strict";

  // ── 物件リストから情報を収集（スクレイプ支援） ───────────────────────────────
  function _scrapeItandiPropertiesFromPage() {
    var results = [];
    var seen = new Set();

    // 「物件資料」ボタンを持つ物件カードを特定（itandi-bulk-dl.js と同じアプローチ）
    var materialBtns = Array.from(document.querySelectorAll("button")).filter(function (btn) {
      return btn.textContent.trim() === "物件資料";
    });

    materialBtns.forEach(function (btn) {
      // 物件URLから物件IDを取得
      var el = btn;
      var propUrl = null;
      var propId = null;
      for (var i = 0; i < 15 && el; i++) {
        var links = Array.from(el.querySelectorAll("a[href]"));
        for (var j = 0; j < links.length; j++) {
          var m = (links[j].getAttribute("href") || "").match(/\/rent_rooms\/(\d+)/);
          if (m) { propId = m[1]; propUrl = links[j].href; break; }
        }
        if (propId) break;
        el = el.parentElement;
      }

      if (!propId || seen.has(propId)) return;
      seen.add(propId);

      // 物件カードのルート要素まで遡る（十分に広い範囲を取得）
      var container = btn;
      for (var i = 0; i < 15 && container.parentElement; i++) {
        container = container.parentElement;
      }

      var text = container.textContent || "";

      // 建物名
      var name = "";
      var nameEl = container.querySelector("h1,h2,h3,h4,h5,[class*='name'],[class*='title'],[class*='building'],[class*='property-name']");
      if (nameEl) name = nameEl.textContent.trim().slice(0, 50);

      // 家賃（万円→円変換）
      var rent = null;
      var manMatch = text.match(/([\d.]+)\s*万円/);
      if (manMatch) rent = Math.round(parseFloat(manMatch[1]) * 10000);

      // 管理費
      var managementFee = null;
      var mgmtMatch = text.match(/管理費\s*([\d,，]+)\s*円/);
      if (mgmtMatch) managementFee = parseInt(mgmtMatch[1].replace(/[,，]/g, ""), 10);
      if (!managementFee) {
        var mgmtManMatch = text.match(/管理費\s*([\d.]+)\s*万円/);
        if (mgmtManMatch) managementFee = Math.round(parseFloat(mgmtManMatch[1]) * 10000);
      }

      // 間取り
      var floorPlan = null;
      var fpMatch = text.match(/\b(ワンルーム|[1-9][RKDL]{1,4}K?)\b/);
      if (fpMatch) floorPlan = fpMatch[1];

      // 面積
      var area = null;
      var areaMatch = text.match(/([\d.]+)\s*(?:m²|㎡|m2)/);
      if (areaMatch) area = parseFloat(areaMatch[1]);

      // 駅情報
      var stationInfo = null;
      var stMatch = text.match(/([^\s]{2,}線)\s+([^\s]+駅)\s+徒歩(\d+)分/);
      if (!stMatch) stMatch = text.match(/([^\s]+線)\s*([^\s]+駅)\s*徒歩(\d+)分/);
      if (stMatch) stationInfo = stMatch[1] + " " + stMatch[2] + " 徒歩" + stMatch[3] + "分";

      // 築年数（itandiは「（築7年）」または「築7年」形式で表示）
      var buildingAge = null;
      var ageMatch = text.match(/（築(\d+)年）/);
      if (ageMatch) {
        buildingAge = parseInt(ageMatch[1], 10);
      } else {
        // フォールバック: 「2019年4月」形式の建築年から計算
        var constructMatch = text.match(/(\d{4})年\d{1,2}月[\s\/（]/);
        if (constructMatch) {
          var constructYear = parseInt(constructMatch[1], 10);
          var nowYear = new Date().getFullYear();
          if (constructYear >= 1970 && constructYear <= nowYear) {
            buildingAge = nowYear - constructYear;
          }
        }
      }

      results.push({
        building_name: name || ("物件" + propId),
        rent: rent,
        management_fee: managementFee,
        floor_plan: floorPlan,
        area: area,
        station_info: stationInfo,
        building_age: buildingAge,
        url: propUrl || ("https://itandibb.com/rent_rooms/" + propId),
      });
    });

    console.log("[itandi-content] scrape: " + results.length + "件 (物件資料ボタン=" + materialBtns.length + "件)");
    return results;
  }

  // 次ページボタンをクリック（クリックできた場合は true を返す）
  function _clickItandiNextPage() {
    var btns = Array.from(document.querySelectorAll("button,a[href]"));
    var nextBtn = btns.find(function (b) {
      if (b.tagName === "BUTTON" && b.disabled) return false;
      var t = b.textContent.trim();
      return t === "次へ" || t === "次のページ" || t === ">" || t === "›" || t === "→";
    });
    if (!nextBtn) {
      // aria-label で探す
      nextBtn = Array.from(document.querySelectorAll("[aria-label]")).find(function (el) {
        var label = el.getAttribute("aria-label") || "";
        return label.includes("次") || label.toLowerCase().includes("next");
      }) || null;
    }
    if (nextBtn && !nextBtn.disabled) {
      var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
      var fire = function () { try { nextBtn.click(); } catch (_) {} };
      try {
        if (P && typeof P.humanPress === "function") P.humanPress(nextBtn, fire);
        else if (P && P.moveToEl) {
          try { if (P.ensure) P.ensure(); } catch (_) {}
          P.moveToEl(nextBtn).then(function () { try { if (P.tap) P.tap(); } catch (_) {} fire(); }, fire);
        } else fire();
      } catch (_) { fire(); }
      return true;
    }
    return false;
  }

  var _pendingFillCustomerId = null; // axlx-set-fill-customer で設定される現在処理中の顧客ID
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
      // ── itandi スクレイプ ─────────────────────────────────────────────────
      // v2.5.45 タブの確かめ（background の _ensureItandiTab）: 中身が生きているか・検索の一覧（/rent_rooms/list）か
      if (msg.type === "axlx-ping") {
        var extVer = null;
        try { extVer = chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : null; } catch (_) {}
        var itBusy = false;
        try { itBusy = document.documentElement.getAttribute("data-axlx-it-fill-running") === "1"; } catch (_) {}
        sendResponse({ pong: true, list: /^\/rent_rooms\/list/.test(location.pathname), vis: document.visibilityState, extVer: extVer, fillRunning: itBusy });
        return true;
      }
      if (msg.type === "axlx-scrape-itandi") {
        var props = _scrapeItandiPropertiesFromPage();
        sendResponse({ properties: props });
        return true;
      }
      // ── itandi 次ページ ───────────────────────────────────────────────────
      if (msg.type === "axlx-click-next-page-itandi") {
        var clicked = _clickItandiNextPage();
        sendResponse({ clicked: clicked });
        return true;
      }
      // fill-done relay に customerId を付与するため、autofill 前に顧客IDをセットしておく
      if (msg.type === "axlx-set-fill-customer") {
        _pendingFillCustomerId = msg.customerId || null;
        sendResponse({ ok: true });
        return true;
      }
      // ── autofill ─────────────────────────────────────────────────────────
      if (msg.type !== "axlx-itandi-autofill") return;
      // itandi-bulk-dl.js に現在の物件ボタンをスナップショットさせる（自動送信アーム準備）
      // サイドパネルモード時はunderbar.jsを経由しないためここで直接発火する
      window.postMessage({ from: "axlx-itandi-autofill-initiated" }, "*");
      // itandi-page-script.js（world:MAIN）へpostMessageで転送（CustomEventよりも確実なクロスワールド通信）
      // 2026-09-18 竹内（一括検索の混線）: 「誰の自動入力か」を依頼と一緒に渡し、fill-done でそのまま返させる
      window.postMessage({
        from: "axlx-itandi-fill-exec",
        conditions: msg.conditions,
        customerId: msg.customerId || _pendingFillCustomerId || null,
      }, "*");
      sendResponse({ ok: true });
      return true;
    });
  }

  // 修正4+CRITICAL1: itandi-page-script.js の検索実行完了シグナルを background.js へ中継する
  // customerId を含めることで、別顧客のウェイターを誤解決するバグを防止する
  window.addEventListener("message", function (e) {
    if (e.source !== window || !e.data || e.data.from !== "aixlinx-fill-done") return;
    try {
      chrome.runtime.sendMessage({
        type: "axlx-fill-done",
        site: "itandi",
        // 2026-09-18: シグナルに載っている ID（その入力を始めた時の顧客）を最優先
        customerId: e.data.customerId || _pendingFillCustomerId || null,
        // 2026-09-25 検索の点検（ブレインの時だけ page-script が載せる）: その回の run_id と audit をそのまま中継
        runId: e.data.runId || null,
        audit: e.data.audit || null,
        // ⚠ error ではなく pageError（点検の記録だけに使う）。error で渡すと _notifyFillDone が検索を止める動きに変わる（今まで中継していなかった＝動きは変えない）
        pageError: e.data.error || null,
        // v2.5.45: page-script が「検索を押す前に止まった」（skip）時だけ error で渡す → background はこのサイトを飛ばして次へ
        //   （旧: 押していない検索の結果を5分待ち「5分無進捗」になっていた。9/30 の ITANDI の batch_timeout・watchdog）
        error: e.data.skip && e.data.error ? String(e.data.error) : null,
      }, function () {
        void chrome.runtime.lastError;
      });
    } catch (err) {
      // 拡張リロード等で context が失われた場合は無視
    }
  });

  // underbar.js経由のpostMessageも受け取る（iframe内でchrome.tabsが使えないため）
  // itandi-page-script.js（world:MAIN）へpostMessageで転送
  window.addEventListener("message", function (e) {
    if (!e.data || e.data.from !== "aixlinx-itandi-fill") return;
    if (e.data.customerId) _pendingFillCustomerId = e.data.customerId;
    window.postMessage({
      from: "axlx-itandi-fill-exec",
      conditions: e.data.conditions,
      customerId: e.data.customerId || _pendingFillCustomerId || null,
    }, "*");
  });

  // ★ 2026-11-27: ITANDI でも page:* の点検段をリアルタイム送信（タイムアウト時も途中の段を DB に残す）
  window.addEventListener("message", function (e) {
    if (e.source !== window || !e.data || e.data.from !== "axlx-guide-live-flush") return;
    try {
      var steps = Array.isArray(e.data.steps) ? e.data.steps : [];
      for (var i = 0; i < steps.length; i++) {
        var st = steps[i] || {};
        if (!st.k) continue;
        chrome.runtime.sendMessage({
          type: "axlx-audit-live-step",
          k: "page:" + String(st.k || "").slice(0, 40),
          d: st.d == null ? null : String(st.d).slice(0, 120),
          customerId: e.data.customerId != null ? String(e.data.customerId) : (_pendingFillCustomerId || null),
          site: "itandi",
        }, function () { void chrome.runtime.lastError; });
      }
    } catch (_) {}
  });

  // URLパラメータ検知：?sumora_cid=<ID> でページを開いたとき自動入力をトリガー
  (function () {
    var _cid = new URLSearchParams(window.location.search).get("sumora_cid");
    if (!_cid) return;

    function _detectShikireiFlag(c) {
      try {
        if (!c) return false;
        if (c.shikirei_free === true || c.shikirei_free === "true" || c.shikirei_free === 1) return true;
        var text = [c.preferences, c.ng_points, c.other_requests, c.property_memo, c.notes, c.additional_conditions, c.raw_format_text]
          .filter(Boolean).join(" ");
        return /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0|初期費用.*抑/.test(text);
      } catch (_) { return false; }
    }
    function _buildConditions(c) {
      var _shiki = _detectShikireiFlag(c);
      return {
        rent_max:       c.rent_max || c.max_rent || null,
        rent_min:       c.rent_min_search || c.rent_min || null, // 2026-10-02 ⑫ おおよその下限（サーバーの rent_min_search）
        walk_minutes:   c.walk_minutes || null,
        building_age:   c.building_age || null,
        floor_plan:     c.floor_plan || c.layout || null,
        is_wide:        false,
        area_min:       c.floor_area_min || c.area_min || c.min_area || null,
        area_max:       c.floor_area_max || c.area_max || c.max_area || null,
        structure_types: (c.building_structure || c.structure || "")
          .split(/[,、・\/\.\s]+/).map(function (s) { return s.trim(); }).filter(Boolean),
        pet_ok:         !!(c.pet),
        preferences:    c.preferences || c.notes || null,
        ward_name:      c.desired_area || c.area || null,
        ward_names:     null,
        ward_town_map:  null,
        town_area:      null,
        itandi_lines:   c.itandi_lines   || [],
        station_names:  c.station_names  || (c.station ? [c.station] : []),
        unknown_tokens: null,
        // ★ 2026-11-16: ITANDI の cid 経路でも敷礼なしを落とさない
        shikirei_free: _shiki,
        prefer_no_shikirei: _shiki,
      };
    }

    function _run() {
      // 2.8.377 1人だけ取る（旧は全員 454人・2.55MB を取って探していた。一覧が絞られても見失わない）
      fetch("https://sumora-ai-ui.vercel.app/api/property-customers?id=" + encodeURIComponent(String(_cid)), { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (list) {
          var c = Array.isArray(list)
            ? list.find(function (x) { return String(x.id) === String(_cid); })
            : null;
          if (!c) {
            console.warn("[itandi-content] sumora_cid not found:", _cid);
            return;
          }
          _pendingFillCustomerId = _cid;
          window.postMessage({ from: "axlx-itandi-fill-exec", conditions: _buildConditions(c), customerId: _cid }, "*");
        })
        .catch(function (e) {
          console.warn("[itandi-content] URLパラメータ自動入力エラー:", e);
        });
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", _run);
    } else {
      setTimeout(_run, 300);
    }
  })();

  // ★ 2026-11-27 サイト横断汚染防止: ITANDI専用の学習・位置・手順書キーを MAIN world へ中継＋裏取込・反映通知をリアプロと対等に実装
  (function () {
    var ITANDI_PUSH_KEYS = [
      "axlx_human_profile__itandi",
      "axlx_human_learn__itandi",
      "axlx_human_points__itandi",
      "axlx_learn_for_site",
      "axlx_learn_playbook__itandi",
      "axlx_learn_next__itandi",
      "axlx_learn_points__itandi",
      "axlx_learn_screen__itandi",
      "axlx_learn_scene__itandi",
      "axlx_learn_scene_flows__itandi",
      "axlx_learn_supervisor__itandi",
      "axlx_learn_opens__itandi",
      "axlx_learn_site_flow__itandi",
      "axlx_learn_screen_flow__itandi",
      "axlx_learn_seq__itandi",
      "axlx_learn_next_mode__itandi",
      "axlx_learn_plan__itandi",
      "axlx_learn_motion__itandi",
      "axlx_learn_cursor_hand__itandi",
      "axlx_learn_gaps__itandi",
      "axlx_learn_needs_auto__itandi",
      "axlx_learn_stopped_scene__itandi",
      "axlx_learn_scene_missing__itandi",
      "axlx_learn_motion",
      "axlx_motion_plan",
    ];
    var _IT_BASE_KEYS = [
      "axlx_learn_playbook", "axlx_learn_next", "axlx_learn_points",
      "axlx_learn_screen", "axlx_learn_scene", "axlx_learn_scene_flows", "axlx_learn_supervisor",
      "axlx_learn_opens", "axlx_learn_site_flow", "axlx_learn_screen_flow",
      "axlx_learn_seq", "axlx_learn_next_mode", "axlx_learn_plan",
      "axlx_learn_motion", "axlx_learn_cursor_hand", "axlx_learn_gaps",
      "axlx_learn_needs_auto", "axlx_learn_stopped_scene", "axlx_learn_scene_missing",
    ];
    function _itandiLearnView(raw) {
      var out = Object.assign({}, raw || {});
      var isForeign = out.axlx_learn_for_site && out.axlx_learn_for_site !== "itandi";
      for (var i = 0; i < _IT_BASE_KEYS.length; i++) {
        var bk = _IT_BASE_KEYS[i];
        var ik = bk + "__itandi";
        if (Object.prototype.hasOwnProperty.call(out, ik) && out[ik] !== undefined) {
          out[bk] = out[ik];
        } else if (isForeign) {
          delete out[bk];
        }
      }
      return out;
    }
    function pushAll() {
      try {
        if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
        chrome.storage.local.get(ITANDI_PUSH_KEYS, function (r) {
          try {
            if (chrome.runtime && chrome.runtime.lastError) return;
            if (r && typeof r === "object" && Object.keys(r).length) {
              window.postMessage({ from: "axlx-page-learn-push", data: _itandiLearnView(r) }, "*");
            }
          } catch (_) {}
        });
      } catch (_) {}
    }
    window.addEventListener("message", function (e) {
      if (e.source !== window || !e.data || typeof e.data !== "object") return;
      if (e.data.from === "axlx-page-storage-get") {
        var id = e.data.id;
        var keys = Array.isArray(e.data.keys) ? e.data.keys : ITANDI_PUSH_KEYS;
        var extraKeys = keys.slice();
        for (var ki = 0; ki < keys.length; ki++) {
          if (_IT_BASE_KEYS.indexOf(keys[ki]) >= 0) {
            var itk = keys[ki] + "__itandi";
            if (extraKeys.indexOf(itk) < 0) extraKeys.push(itk);
          }
        }
        if (extraKeys.indexOf("axlx_learn_for_site") < 0) extraKeys.push("axlx_learn_for_site");
        try {
          chrome.storage.local.get(extraKeys, function (r) {
            var payload = (chrome.runtime && chrome.runtime.lastError) ? {} : _itandiLearnView(r || {});
            try { window.postMessage({ from: "axlx-page-storage-result", id: id, data: payload }, "*"); } catch (_) {}
          });
        } catch (_) {
          try { window.postMessage({ from: "axlx-page-storage-result", id: id, data: {} }, "*"); } catch (__) {}
        }
      } else if (e.data.from === "axlx-page-learn-refresh") {
        var rid = e.data.id;
        try {
          chrome.runtime.sendMessage({ type: "axlx-learn-refresh", force: !!e.data.force, site: "itandi" }, function (res) {
            void chrome.runtime.lastError;
            pushAll();
            var slim = null;
            try {
              if (res && typeof res === "object") {
                slim = {
                  ok: res.ok !== false, skipped: res.skipped || null, empty: !!res.empty,
                  error: res.error ? String(res.error).slice(0, 80) : null,
                  screen_solid: typeof res.screen_solid === "number" ? res.screen_solid : null,
                  screen_all: typeof res.screen_all === "number" ? res.screen_all : null,
                  retry_in_ms: typeof res.retry_in_ms === "number" ? res.retry_in_ms : null,
                  ver: res.ver ? String(res.ver).slice(0, 19) : null,
                };
              }
            } catch (_) { slim = null; }
            try { window.postMessage({ from: "axlx-page-learn-refresh-done", id: rid, res: slim }, "*"); } catch (_) {}
          });
        } catch (_) {
          try { window.postMessage({ from: "axlx-page-learn-refresh-done", id: rid }, "*"); } catch (__) {}
        }
      } else if (e.data.from === "axlx-page-learn-auto-linked") {
        try {
          chrome.runtime.sendMessage({
            type: "axlx-learn-auto-linked",
            site: "itandi",
            ok: !!e.data.ok,
            screen: Number(e.data.screen) || 0,
            scenes: Number(e.data.scenes) || 0,
            flow: !!e.data.flow,
          }, function () { void chrome.runtime.lastError; });
        } catch (_) {}
      }
    });
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener(function (changes, area) {
          if (area !== "local" || !changes) return;
          var out = {};
          var has = false;
          var hasItSpecific = false;
          for (var i = 0; i < ITANDI_PUSH_KEYS.length; i++) {
            var k = ITANDI_PUSH_KEYS[i];
            if (changes[k]) {
              out[k] = changes[k].newValue;
              has = true;
              if (k.indexOf("__itandi") >= 0) hasItSpecific = true;
            }
          }
          if (has) {
            var emitIt = function (baseObj) {
              try {
                var mapped = _itandiLearnView(baseObj);
                if (Object.keys(mapped).length) {
                  window.postMessage({ from: "axlx-page-learn-push", data: mapped }, "*");
                }
              } catch (_) {}
            };
            if (hasItSpecific) {
              emitIt(out);
            } else {
              try {
                chrome.storage.local.get(["axlx_learn_for_site"], function (fs) {
                  if (chrome.runtime && chrome.runtime.lastError) return;
                  if (fs && fs.axlx_learn_for_site && fs.axlx_learn_for_site !== "itandi") return;
                  emitIt(Object.assign({ axlx_learn_for_site: (fs && fs.axlx_learn_for_site) || "itandi" }, out));
                });
              } catch (_) {}
            }
          }
        });
      }
    } catch (_) {}
    setTimeout(pushAll, 300);
    setTimeout(pushAll, 1500);
    /** ITANDI ページを開いただけで未取込／手順書欠なら裏で ITANDI 束を取り込む（3分に1回まで） */
    (function bootLearnIfNeeded() {
      var BOOT_KEY = "axlx_learn_boot_refresh_at__itandi";
      var BOOT_GAP_MS = 3 * 60 * 1000;
      function maybe() {
        try {
          if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
          chrome.storage.local.get([
            "axlx_learn_needs_auto", "axlx_learn_needs_auto__itandi",
            "axlx_learn_ver", "axlx_learn_ver__itandi",
            "axlx_learn_screen", "axlx_learn_screen__itandi",
            "axlx_learn_link", "axlx_learn_link__itandi",
            "axlx_learn_next", "axlx_learn_next__itandi",
            "axlx_learn_points", "axlx_learn_points__itandi",
            "axlx_learn_playbook", "axlx_learn_playbook__itandi",
            "axlx_learn_for_site", "axlx_learn_after_update",
            BOOT_KEY,
          ], function (st) {
            try {
              if (chrome.runtime && chrome.runtime.lastError) return;
              st = st || {};
              var last = Number(st[BOOT_KEY]) || 0;
              if (Date.now() - last < BOOT_GAP_MS) return;
              var pbIt = st.axlx_learn_playbook__itandi || (st.axlx_learn_for_site === "itandi" ? st.axlx_learn_playbook : null);
              var naIt = Object.prototype.hasOwnProperty.call(st, "axlx_learn_needs_auto__itandi")
                ? !!st.axlx_learn_needs_auto__itandi
                : (st.axlx_learn_for_site === "itandi" && !!st.axlx_learn_needs_auto);
              var need = !!(st.axlx_learn_after_update || naIt || !pbIt);
              if (!need && pbIt && typeof pbIt === "object") {
                var bv = Number(pbIt.build_v) || 0;
                var fs = pbIt.flow_series;
                var curV = "";
                try { curV = (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || ""; } catch (_) {}
                var pbUp = String(pbIt.rules_up_to || "");
                var cmpV = function (a, b) {
                  var pa = String(a || "").split(".").map(function (n) { return parseInt(n, 10) || 0; });
                  var pb = String(b || "").split(".").map(function (n) { return parseInt(n, 10) || 0; });
                  for (var k = 0; k < 4; k++) { var d = (pa[k] || 0) - (pb[k] || 0); if (d !== 0) return d; }
                  return 0;
                };
                if (!Array.isArray(pbIt.rules) || pbIt.rules.length < 1) need = true;
                else if (bv >= 7 && (!Array.isArray(fs) || fs.length < 5)) need = true;
                else if (bv > 0 && bv < 19) need = true;
                else if (curV && (!pbUp || cmpV(pbUp, curV) < 0)) need = true;
              }
              if (!need) return;
              var patch = {};
              patch[BOOT_KEY] = Date.now();
              chrome.storage.local.set(patch, function () {
                try {
                  chrome.runtime.sendMessage({ type: "axlx-learn-refresh", force: true, src: "boot_need", site: "itandi" }, function (res) {
                    void chrome.runtime.lastError;
                    pushAll();
                    try {
                      if (res && res.ok) {
                        console.log("[itandi-content] 起動で学習束を取込:", res.skipped || "ok", "needs_auto=" + !!res.needs_auto);
                      }
                    } catch (_) {}
                  });
                } catch (_) {}
              });
            } catch (_) {}
          });
        } catch (_) {}
      }
      setTimeout(maybe, 1200);
    })();
  })();
})();
