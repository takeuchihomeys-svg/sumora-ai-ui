(function () {
  "use strict";

  // 2026-09-27 竹内「拡張ツールは人間らしい動きをするために全て時間ランダムにする」: 固定の数字の待ちを共通の関数で散らす。
  //   human-wait.js（self.AxlxHumanWait）は manifest の同じ world:MAIN の段で先に読む。読めない時は元の値で動く。
  //   _hd＝人の操作の間（0.8〜1.5倍）／_sd＝画面が落ち着くのを待つ固定の秒数（元より短くしない）／_pd＝条件を見る間隔（±15%）
  function _hw() { return (typeof self !== "undefined" ? self : window).AxlxHumanWait; }
  function _hd(ms) { var H = _hw(); return H ? H.humanDelay(ms) : ms; }
  function _sd(ms) { var H = _hw(); return H ? H.settleDelay(ms) : ms; }
  function _pd(ms) { var H = _hw(); return H ? H.pollDelay(ms) : ms; }

  // v2.5.45 ITANDI のフォームの決まり（itandi-form-guard.js・同じ world:MAIN の段で先に読む）。読めない時は旧の動き
  function _itFG() { return (typeof self !== "undefined" ? self : window).AxlxItandiFormGuard; }

  // ★ 2026-11-27 ITANDI 専用手順書（app/lib/auto-itandi-rules.ts と id 一覧・版を揃える）
  var _AXLX_ITANDI_PAGE_VER = "2.8.395";
  try { window.__axlxItandiPageVer = _AXLX_ITANDI_PAGE_VER; } catch (_) {}
  var _AXLX_ITANDI_RULES_DONE = [
    "it_reset_before_fill",
    "it_reset_mixed_note",
    "it_area_before_cond",
    "it_station_miss_recorded",
    "it_update_days_first",
    "it_one_tick_then_wait",
    "it_search_ready_check",
    "it_search_blocked_no_press",
    "it_guide_no_search",
    "it_breath_before_search",
    "it_watchdog_stop",
    "it_dup_fill_ignored",
    "it_list_next_handoff",
    "it_list_no_rows_stop",
    "it_learn_reflect_gate",
    "it_learn_aim_pointer",
    "it_serial_numeric_input",
  ];
  var _itLearnDataAt = 0;
  var _itLearnReflectOkAt = 0;
  var _itLearnReflectInflight = null;
  function _itApplyLearnData(d) {
    if (!d || typeof d !== "object") return;
    try {
      if (d.axlx_learn_playbook && typeof d.axlx_learn_playbook === "object") window.__axlxLearnPlaybook = d.axlx_learn_playbook;
      if (d.axlx_learn_screen && typeof d.axlx_learn_screen === "object") window.__axlxLearnScreen = d.axlx_learn_screen;
      if (d.axlx_learn_points && typeof d.axlx_learn_points === "object") window.__axlxLearnPoints = d.axlx_learn_points;
      if (d.axlx_learn_next && typeof d.axlx_learn_next === "object") window.__axlxLearnNext = d.axlx_learn_next;
      if (d.axlx_learn_scene_flows && Array.isArray(d.axlx_learn_scene_flows)) window.__axlxLearnSceneFlows = d.axlx_learn_scene_flows;
      if (Object.prototype.hasOwnProperty.call(d, "axlx_learn_needs_auto")) window.__axlxItandiNeedsAuto = !!d.axlx_learn_needs_auto;
      _itLearnDataAt = Date.now();
    } catch (_) {}
  }
  var _itLearnReqSeq = 0;
  function _itRequestLearnStorage(timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      var rid = "it_" + (++_itLearnReqSeq) + "_" + Date.now();
      var fin = function (d) {
        if (done) return;
        done = true;
        try { window.removeEventListener("message", onRes); } catch (_) {}
        resolve(d || null);
      };
      var onRes = function (e) {
        if (e.source !== window || !e.data || typeof e.data !== "object") return;
        if (e.data.from === "axlx-page-storage-result" && e.data.id === rid) {
          _itApplyLearnData(e.data.data);
          fin(e.data.data);
        }
      };
      window.addEventListener("message", onRes);
      try {
        window.postMessage({
          from: "axlx-page-storage-get",
          id: rid,
          keys: [
            "axlx_learn_playbook",
            "axlx_learn_screen",
            "axlx_learn_points",
            "axlx_learn_next",
            "axlx_learn_scene_flows",
            "axlx_learn_needs_auto",
          ],
        }, "*");
      } catch (_) {}
      setTimeout(function () { fin(null); }, timeoutMs || 1800);
    });
  }
  function _itRequestLearnRefresh(force, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      var rid = "itlr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      var fin = function (res) {
        if (done) return;
        done = true;
        try { window.removeEventListener("message", onDone); } catch (_) {}
        resolve(res === undefined ? null : res);
      };
      var onDone = function (e) {
        if (e.source !== window || !e.data || typeof e.data !== "object") return;
        if (e.data.from === "axlx-page-learn-refresh-done" && e.data.id === rid) fin(e.data.res || null);
      };
      window.addEventListener("message", onDone);
      try { window.postMessage({ from: "axlx-page-learn-refresh", id: rid, force: !!force, site: "itandi" }, "*"); } catch (_) {}
      setTimeout(function () { fin("timeout"); }, timeoutMs || 4500);
    });
  }
  function _itEnsureLearnReflectedForFill(opts) {
    if (_itLearnReflectInflight) return _itLearnReflectInflight;
    var forceFresh = !!(opts && opts.force);
    var maxWait = (opts && Number(opts.maxWaitMs)) || 4500;
    var p = new Promise(function (resolve) {
      var hasPb = !!(window.__axlxLearnPlaybook && typeof window.__axlxLearnPlaybook === "object" && Array.isArray(window.__axlxLearnPlaybook.scenes));
      var fastOk = !forceFresh && _itLearnReflectOkAt > 0 && (Date.now() - _itLearnReflectOkAt < 45000) && hasPb && !window.__axlxItandiNeedsAuto;
      var afterStorage = function (refreshRes) {
        try {
          if (_itAudit) {
            var rd = refreshRes === "timeout" ? "timeout"
              : !refreshRes ? "no_res"
              : (refreshRes.skipped ? ("skip:" + refreshRes.skipped) : (refreshRes.ok ? ("ok:" + String(refreshRes.ver || "")) : ("err:" + String(refreshRes.error || ""))));
            _itStep("learn_refresh_res", rd.slice(0, 80));
          }
          var pb = window.__axlxLearnPlaybook;
          var scr = window.__axlxLearnScreen;
          var sf = window.__axlxLearnSceneFlows;
          var sk = (scr && typeof scr === "object") ? Object.keys(scr).length : 0;
          var sfn = Array.isArray(sf) ? sf.length : 0;
          var hasRules = !!(pb && Array.isArray(pb.rules) && pb.rules.length > 0 && Array.isArray(pb.scenes) && pb.scenes.length > 0);
          var linkedOk = !!(hasRules && (sk > 0 || sfn > 0));
          if (linkedOk) _itLearnReflectOkAt = Date.now();
          window.__axlxItandiNeedsAuto = !linkedOk;
          try {
            window.postMessage({ from: "axlx-page-learn-auto-linked", site: "itandi", ok: linkedOk, screen: sk, scenes: sfn, flow: sfn > 0 }, "*");
          } catch (_) {}
          if (_itAudit) _itStep(linkedOk ? "learn_reflect_ok" : "learn_reflect_gap", "pb=" + (hasRules ? 1 : 0) + " screen=" + sk + " scenes=" + sfn);
        } catch (_) {}
        resolve(true);
      };
      if (fastOk) {
        _itRequestLearnStorage(1200).then(function () { afterStorage({ ok: true, skipped: "fast_cached_45s" }); }, function () { afterStorage({ ok: true, skipped: "fast_cached_45s" }); });
        return;
      }
      _itRequestLearnRefresh(true, maxWait).then(function (r) {
        return _itRequestLearnStorage(1800).then(function () { afterStorage(r); }, function () { afterStorage(r); });
      }, function () {
        _itRequestLearnStorage(1500).then(function () { afterStorage(null); }, function () { afterStorage(null); });
      });
    });
    _itLearnReflectInflight = p;
    var clr = function () { if (_itLearnReflectInflight === p) _itLearnReflectInflight = null; };
    p.then(clr, clr);
    return p;
  }
  window.addEventListener("message", function (e) {
    if (e.source !== window || !e.data || typeof e.data !== "object") return;
    if (e.data.from === "axlx-page-learn-push" && e.data.data) _itApplyLearnData(e.data.data);
    if (e.data.from === "axlx-page-storage-result" && String(e.data.id || "").indexOf("it_") === 0 && e.data.data) {
      _itApplyLearnData(e.data.data);
    }
  });
  _itRequestLearnStorage();
  function _itLearnPosOf(names) {
    var list = Array.isArray(names) ? names : [names];
    var clean = function (s) { return String(s || "").replace(/^(左の|右の|上の|下の|中央の)/, "").replace(/｜[^｜]*$/, "").trim(); };
    try {
      var pts = window.__axlxLearnPoints;
      if (pts && typeof pts === "object") {
        var ptKeys = Object.keys(pts);
        for (var p0 = 0; p0 < list.length; p0++) {
          var tp = clean(list[p0]);
          if (!tp) continue;
          for (var k0 = 0; k0 < ptKeys.length; k0++) {
            var pk = ptKeys[k0];
            if (clean(pk) === tp) {
              var pv = pts[pk];
              if (pv && typeof pv.x === "number" && typeof pv.y === "number") {
                return { x: pv.x, y: pv.y, n: Number(pv.n) || 0, source: "points", isScreen: false };
              }
            }
          }
        }
      }
      var pb = window.__axlxLearnPlaybook;
      if (pb && Array.isArray(pb.positions)) {
        // ① 要素内割合（field / alias / mismatch）を画面割合（screen）より優先
        for (var i = 0; i < list.length; i++) {
          var target = clean(list[i]);
          if (!target) continue;
          for (var j = 0; j < pb.positions.length; j++) {
            var p = pb.positions[j];
            if (p && p.source !== "screen" && clean(p.field) === target && typeof p.x === "number" && typeof p.y === "number") {
              return { x: p.x, y: p.y, n: p.n || 0, source: p.source || "playbook", isScreen: false };
            }
          }
        }
        // ② 画面全体割合（source === "screen"）は変換必須の目印付きで返す
        for (var iS = 0; iS < list.length; iS++) {
          var tS = clean(list[iS]);
          if (!tS) continue;
          for (var jS = 0; jS < pb.positions.length; jS++) {
            var pS = pb.positions[jS];
            if (pS && pS.source === "screen" && clean(pS.field) === tS && typeof pS.x === "number" && typeof pS.y === "number") {
              return { x: pS.x, y: pS.y, n: pS.n || 0, source: "screen", isScreen: true };
            }
          }
        }
      }
      var scr = window.__axlxLearnScreen;
      if (scr && typeof scr === "object") {
        var screens = ["form", "modal", "result"];
        for (var s = 0; s < screens.length; s++) {
          var arr = scr[screens[s]];
          if (!Array.isArray(arr)) continue;
          for (var i2 = 0; i2 < list.length; i2++) {
            var t2 = clean(list[i2]);
            if (!t2) continue;
            for (var k = 0; k < arr.length; k++) {
              var it = arr[k];
              if (it && clean(it.name) === t2 && typeof it.x === "number" && typeof it.y === "number") {
                return { x: it.x, y: it.y, n: it.n || 0, source: "screen:" + screens[s], isScreen: true };
              }
            }
          }
        }
      }
    } catch (_) {}
    return null;
  }
  function _itScreenPosToElAim(el, lp) {
    if (!lp || typeof lp.x !== "number" || typeof lp.y !== "number") return null;
    if (!lp.isScreen) return { x: lp.x, y: lp.y };
    try {
      var vw = window.innerWidth || 0;
      var vh = window.innerHeight || 0;
      var r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!(vw > 0 && vh > 0 && r && r.width > 2 && r.height > 2)) return null;
      var px = lp.x * vw;
      var py = lp.y * vh;
      var fx = (px - r.left) / r.width;
      var fy = (py - r.top) / r.height;
      // 画面位置がこの要素の矩形上に実際に重なっている時だけ要素内割合へ変換（スクロールずれ時の端誤爆を防ぐ）
      if (fx >= -0.1 && fx <= 1.1 && fy >= -0.1 && fy <= 1.1) {
        return {
          x: Math.max(0.12, Math.min(0.88, fx)),
          y: Math.max(0.12, Math.min(0.88, fy)),
        };
      }
    } catch (_) {}
    return null;
  }

  // 2026-11-10 人間的な動き: 値を一瞬で入れると「貼り付けた」動きになる。短い欄は1文字ずつ打つ（打鍵の間 60〜220ms・たまに止まる）。
  //   長い文字列（40字超）は一気に入れる。最後は input/change を出して React の state を更新する（今までと同じ）。
  var _TYPE_MAX_CHARS = 40;
  /**
   * 2026-11-11 竹内さん「この＋一息の考え方かなり重要」:
   *   lo〜hi の間を対数正規で返す（リアプロ page-script の humanRand と同じ考え）。
   *   同じ範囲でも毎回ちがい、たまに上に伸びる（人が「少し間を置く」形）。
   */
  function _itHumanRand(lo, hi) {
    var a = Number(lo), b = Number(hi);
    if (!(isFinite(a) && isFinite(b)) || b <= a) return a || 0;
    var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
    if (H && H.logNormalDelay) {
      var v = H.logNormalDelay((a + b) / 2, 0.32);
      return Math.round(Math.min(b * 1.6, Math.max(a * 0.55, v)) * 10) / 10;
    }
    return a + Math.floor(Math.random() * (b - a + 1));
  }
  function setReactValAsync(el, val) {
    var s = String(val);
    var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
    if (!el || s.length > _TYPE_MAX_CHARS || !H || !H.logNormalDelay) return null;
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    return new Promise(function (resolve) {
      var i = 0;
      var step = function () {
        i++;
        setter.call(el, s.slice(0, i));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        if (i >= s.length) {
          el.dispatchEvent(new Event("change", { bubbles: true }));
          resolve(true);
          return;
        }
        var wait = H.logNormalDelay(110, 0.3);
        if (Math.random() < 0.05) wait += 300 + Math.floor(Math.random() * 300);
        setTimeout(step, wait);
      };
      if (el.focus) { try { el.focus(); } catch (_) {} }
      step();
    });
  }
  function setReactVal(el, val) {
    var p = setReactValAsync(el, val);
    if (p) return p; // 1文字ずつ（短い欄）
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, String(val));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // v2.5.45 人が欄を打ち終えて離れた形（focusout）。ITANDI の入力の確かめ（「5桁以内」等の赤い文）は欄を離れた時に出し直す
  function _itLeave(el) { try { el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); el.dispatchEvent(new FocusEvent("blur")); } catch (e) {} }

  /**
   * 2026-11-10 v2.6.9 竹内さん「ここの部分リアプロもITANDIもちゃんとできるように徹底していく」:
   *   ITANDI の入力欄も「カーソルが動く → 少し見る → 押す → 1文字ずつ打つ → 離れる」の順にする。
   *   setReactVal をそのまま呼ぶ所（賃料・面積・築年数）の置き換え用。値の作り方は変えない。
   */
  function _itTypeIntoHuman(el, val) {
    var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
    var H = _hw();
    var look = H && H.logNormalDelay ? H.logNormalDelay(700, 0.4) : 500;
    return new Promise(function (resolve) {
      var settled = false;
      var done = function () {
        if (settled) return;
        settled = true;
        resolve(true);
      };
      var guard = setTimeout(done, 12000);
      var type = function () {
        try {
          // 欄を押す（人が入力を始める形）
          ["mousedown", "mouseup", "click"].forEach(function (t) {
            try { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); } catch (_) {}
          });
          if (el.focus) { try { el.focus(); } catch (_) {} }
        } catch (_) {}
        var p = setReactVal(el, val);
        var finish = function () {
          clearTimeout(guard);
          _itLeave(el);
          done();
        };
        if (p && typeof p.then === "function") { p.then(finish, finish); } else { setTimeout(finish, _hd(280)); }
      };
      // 押す前に「その欄が本当に画面に出ているか」を確かめる（最大6秒）
      var waitVisible = function (attempt, next) {
        var ok = true;
        try {
          var r = el.getBoundingClientRect();
          ok = !!(r && (r.width > 0 || r.height > 0));
          if (ok && typeof isVis === "function") ok = isVis(el);
        } catch (_) { ok = true; }
        if (ok || attempt >= 12) { next(); return; }
        setTimeout(function () { waitVisible(attempt + 1, next); }, H && H.pollDelay ? H.pollDelay(500) : 500);
      };
      var afterLook = function () {
        if (P && P.moveToEl) {
          try { P.ensure(); } catch (_) {}
          P.moveToEl(el).then(function () {
            if (P.tap) { try { P.tap(); } catch (_) {} }
            var withDrift = function (next) {
              if (P && P.drift && Math.random() < 0.12) {
                P.drift(400 + Math.floor(Math.random() * 900), { radius: 8 + Math.random() * 14 }).then(next, next);
              } else next();
            };
            withDrift(function () { waitVisible(0, function () { setTimeout(type, look); }); });
          }, function () { waitVisible(0, function () { setTimeout(type, look); }); });
          return;
        }
        waitVisible(0, function () { setTimeout(type, look); });
      };
      afterLook();
    });
  }
  // 2026-11-27: 複数数値入力（家賃上限・下限・面積・徒歩・築年数）が同時に走ってカーソル・フォーカスを取り合わないよう直列化する
  var _itTypeQueueP = Promise.resolve();
  var _itTypeQueuePending = 0;
  function _itSerialType(fn) {
    _itTypeQueuePending++;
    var run = function () {
      try { return Promise.resolve(fn()); }
      catch (_) { return Promise.resolve(false); }
    };
    var p = (_itTypeQueuePending === 1) ? run() : _itTypeQueueP.then(run, run);
    _itTypeQueueP = p.then(function () {
      _itTypeQueuePending = Math.max(0, _itTypeQueuePending - 1);
    }, function () {
      _itTypeQueuePending = Math.max(0, _itTypeQueuePending - 1);
    });
    return p;
  }

  // 2026-11-10 竹内「まとめてチェックではなくて1つずつおこなう」:
  //   検索条件のチェック（間取り・構造・ペット・バストイレ別・敷金礼金なし）を一瞬でまとめて入れない。
  //   1件ずつ、人の間（120〜320ms・たまに一息）を空けて押す。押し終わるのを待ちたい所は _whenTickIdle で待つ。
  //   ただし「検索を押す」前には必ず全部済んでいること（_tickBusy が 0 になるまで検索を押さない）。
  var _tickBusy = 0;
  // 2026-11-11 竹内さん「最初人間ならここちょっと考える時間あったりする」: このページで最初の入力かどうか
  var _itFillSessionSeen = false;
  // 2026-11-11: 路線の一覧を最初に目で探す間（このページで1回だけ）
  var _itLineLookSeen = false;
  // 2026-11-11: 駅の一覧を最初に目で探す間（このページで1回だけ）
  var _itStationLookSeen = false;
  function _whenTickIdle(cb) {
    if (_tickBusy <= 0) { cb(); return; }
    setTimeout(function () { _whenTickIdle(cb); }, _pd(120)); // 条件を見る間隔（±15%）
  }
  /** 2026-11-10 v2.6.6 配列を毎回ちがう順に（Fisher-Yates）。選ぶ集合は変えない */
  function _shuffle(arr) {
    var a = (arr || []).slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  /** 2026-11-10 v2.6.0 見えるカーソル（pointer-ui.js・見た目だけ）。読み込めなければ何もしない */
  function _pointerMoveTo(el, opts) {
    var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
    if (!P || !P.moveToEl) return Promise.resolve(false);
    try { P.ensure(); } catch (_) {}
    return P.moveToEl(el, opts);
  }
  /**
   * 押す時はカーソルが着いてから（動きながら押さない）
   * 2026-11-11 竹内さん「itandi側ほかの部分リアプロと比べて人間の動きとして弱い部分見つけて改善する」:
   *   旧は着いた瞬間にクリック（0ms）。リアプロ（bulk-dl.js の _pressPrintPdf）と同じく
   *   **狙いを定める間 90〜350ms → 押す → 反応を見る 70〜200ms** を入れる。
   *   さらに 12% で「狙いを外して戻る」（人が押し間違えそうになって戻る形）。
   */
  function _tapAndClick(el) {
    var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
    var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
    var doClick = function () {
      var aim = 90 + Math.floor(Math.random() * 260);
      setTimeout(function () {
        try { if (P && P.tap) P.tap(); } catch (_) {}
        setTimeout(function () {
          try { if (el.isConnected && el.checked !== true) el.click(); } catch (_) {}
        }, 70 + Math.floor(Math.random() * 130));
      }, aim);
    };
    var click = function () {
      if (P && P.wander && Math.random() < 0.12) {
        P.wander(el, 300 + Math.floor(Math.random() * 500)).then(doClick, doClick);
      } else doClick();
    };
    if (!P || !P.moveToEl) { click(); return Promise.resolve(false); }
    return _pointerMoveTo(el).then(function () { click(); return true; }, function () { click(); return true; });
  }
  /**
   * 2026-11-10 v2.6.2 竹内さん「ここの部分も実際の人間が動かすようにしていく徹底的に」:
   *   ITANDI の **すべてのクリック**をこの1本に通す。カーソルが要素まで動き、着いてから押す。
   *   種類で「間」を変える（選ぶ系は迷う・決定系は速い）。押す中身は今まで通り el.click() 1回。
   *   force=true … 未チェックの時だけ押す（チェックボックスの解除事故防止）。既定はそのまま押す。
   */
  function _humanClick(el, opts) {
    var o = opts || {};
    if (!el) return Promise.resolve(false);
    var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
    var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
    var tag = String(el.tagName || "").toUpperCase();
    var type = String((el.getAttribute && el.getAttribute("type")) || "").toLowerCase();
    var kind = (tag === "SELECT" || tag === "LABEL" || (tag === "INPUT" && (type === "checkbox" || type === "radio"))) ? "choose"
             : (tag === "BUTTON" || type === "submit" || type === "button" || tag === "A") ? "decide" : "other";
    var click = function () {
      /**
       * 2026-11-11 竹内さん「マウスの動かし方とクリックの部分もちゃんとできるように」:
       *   見えるカーソルが居る位置でマウスの出来事を出す（カーソルの先と押す点を一致させる）。
       *   ずれていると「カーソルはAを指しているのにBが押される」＝人が見て不自然。
       *   ⚠ 実際の押下は今まで通り el.click()（React のハンドラを確実に呼ぶ）。座標は見た目と `isTrusted` の材料だけ。
       */
      var cx, cy;
      try {
        var _P0 = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
        var _ps = _P0 && _P0.visiblePosition ? _P0.visiblePosition() : null;
        var _r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (_ps && _r && _ps.x >= _r.left - 4 && _ps.x <= _r.right + 4 && _ps.y >= _r.top - 4 && _ps.y <= _r.bottom + 4) {
          cx = Math.round(_ps.x); cy = Math.round(_ps.y);
        } else if (_r) {
          cx = Math.round(_r.left + _r.width * (0.30 + Math.random() * 0.40));
          cy = Math.round(_r.top + _r.height * (0.30 + Math.random() * 0.40));
        }
      } catch (_) {}
      try { if (P && P.tap) P.tap(); } catch (_) {}
      try {
        if (o.forceUnchecked) { if (el.isConnected && !el.checked) el.click(); }
        else if (el.isConnected !== false) el.click();
      } catch (_) {}
    };
    /**
     * 2026-11-10 v2.6.13 竹内さん「マウスが動いてそこから押す。この人間の流れをちゃんとおこなう」:
     *   呼び出し側が「押し終わるまで待てる」よう、**押した後に解決する Promise** を返す（カーソルが着いて押すまで）。
     *   旧は迷いの間だけ待たずに解決していたので、呼び出し側が「もう押した」と誤解して次の駅に進み、
     *   カーソルが動く前に選択されることがあった。
     */
    var clicked = new Promise(function (resolve) {
      var doneClick = function () { if (P && P.tap) { try { P.tap(); } catch (_) {} } try { click(); } catch (_) {} resolve(true); };
      if (!P || !P.moveToEl) { doneClick(); return; }
      try { P.ensure(); } catch (_) {}
      var moveOpts = null;
      try {
        if (o.aim && typeof o.aim.x === "number" && typeof o.aim.y === "number") {
          moveOpts = { aim: o.aim };
        } else {
          var names = Array.isArray(o.learnNames) && o.learnNames.length ? o.learnNames : null;
          if (!names && (kind === "decide" || kind === "other")) {
            var elTxt = String(el.textContent || "").replace(/\s+/g, "").trim();
            if (elTxt && elTxt.length >= 2 && elTxt.length <= 24) names = [elTxt];
          }
          if (names) {
            var lp = _itLearnPosOf(names);
            var aimConverted = _itScreenPosToElAim(el, lp);
            if (aimConverted) {
              moveOpts = { aim: aimConverted };
            }
          }
        }
      } catch (_) {}
      _pointerMoveTo(el, moveOpts).then(function () {
        var p = kind === "choose" ? 0.15 : (kind === "decide" ? 0.03 : 0.08);
        if (Math.random() >= p * (0.8 + Math.random() * 0.45)) { doneClick(); return; }
        var r = Math.random();
        var extra = r < 0.65 ? 250 + Math.floor(Math.random() * 350)
                  : r < 0.95 ? 700 + Math.floor(Math.random() * 900)
                  : 1800 + Math.floor(Math.random() * 2700);
        if (P.wander && Math.random() < 0.35) { P.wander(el, extra).then(doneClick, doneClick); }
        else if (P.drift) { P.drift(extra).then(doneClick, doneClick); }
        else { setTimeout(doneClick, extra); }
      }, doneClick);
    });
    return clicked;
  }
  function tick(el) {
    if (!el || el.checked) return;
    var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
    /**
     * 2026-11-11 竹内さん「ボタン押して次のボタンおすところも。ここの部分はボタンすぐに押せるところや、
     *   この部分は少し考えながら押すから時間必要など」:
     *   ITANDI も**ボタンの意味で間を変える**。リアプロ（_afterClickGapMs）と同じ考え。
     *     入力欄 0.5〜1.2秒 ／ チェック 0.35〜1.0秒（選んだ結果を見る）／ 次へ 0.8〜2.0秒 ／ 決定 1.2〜3.2秒
     */
    var _kind = "choose", _r = [350, 1000];
    try {
      var _tag = String(el.tagName || "").toUpperCase();
      var _type = String((el.getAttribute && el.getAttribute("type")) || "").toLowerCase();
      var _txt = String((el.textContent || "").replace(/\s+/g, "")).slice(0, 12);
      if (_tag === "INPUT" && !/checkbox|radio|button|submit/.test(_type)) { _kind = "input"; _r = [500, 1200]; }
      else if (/^(次へ|次|続き|もっと見る)/.test(_txt)) { _kind = "next"; _r = [800, 2000]; }
      else if (_tag === "BUTTON" || /submit|button/.test(_type) || /^(検索|送信|決定|実行|保存|登録)/.test(_txt)) { _kind = "decide"; _r = [1200, 3200]; }
    } catch (_) {}
    var wait = H && H.logNormalDelay ? H.logNormalDelay((_r[0] + _r[1]) / 2, 0.32) : ((_r[0] + _r[1]) / 2);
    // 2026-11-11: 押す前の迷い（リアプロと同じ3段・チェックを入れる所は15%）
    if (Math.random() < 0.15 * (0.75 + Math.random() * 0.5)) {
      var _hr = Math.random();
      wait += _hr < 0.65 ? 250 + Math.floor(Math.random() * 350)
            : _hr < 0.95 ? 700 + Math.floor(Math.random() * 900)
            : 1800 + Math.floor(Math.random() * 2700);
    }
    if (_kind === "decide" && Math.random() < 0.12) wait += 600 + Math.floor(Math.random() * 1200);
    else if (Math.random() < 0.08) wait += 300 + Math.floor(Math.random() * 600);
    _tickBusy++;
    // 押す直前に、画面に入れてから押す（人が目で探す形）
    // 2026-11-10 v2.5.96 竹内さん「画面無駄に上下しまくりすぎている・時間もはやすぎる」:
    //   真ん中へ毎回寄せない。画面の外の時だけ最小の移動で見せ、動かした時はその終わりを待ってから押す
    var _vw = _ensureInViewSoft(el);
    setTimeout(function () {
      // 2026-11-10 v2.6.0: 見えるカーソルで移動 → 着いてから押す → 終わってから次へ
      _tapAndClick(el).then(function () { _tickBusy--; }, function () { _tickBusy--; });
    }, wait + _vw);
  }

  // 画面の外の時だけ、最小の移動で見える位置へ（真ん中へは寄せない）＋連続で動かさない。
  // 返すのは「動きが終わるまで待つ時間」（動かさなかったら 0）。リアプロの _ensureInView と同じ考え
  var _lastScrollAt = 0;
  function _ensureInViewSoft(el) {
    try {
      if (!el || !el.getBoundingClientRect) return 0;
      var r = el.getBoundingClientRect();
      var vh = window.innerHeight || 800;
      var margin = 60;
      if (r.top >= margin && r.bottom <= vh - margin) return 0;
      var now = Date.now();
      if (_lastScrollAt && now - _lastScrollAt < 900) return 350 + Math.floor(Math.random() * 450);
      _lastScrollAt = now;
      el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
      var dist = r.top < margin ? -(r.top - margin) : (r.bottom - (vh - margin));
      /**
       * 2026-11-11 竹内さん「ほかに機械的な部分あるか？」:
       *   旧は `距離×1.2` を 250〜700ms に丸めるだけ＝**同じ距離なら必ず同じ待ち**（決定的）。
       *   リアプロ（page-script.js の _ensureInView）と同じく、距離の比例を下限にして**人の揺らぎ**を足す。
       */
      var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
      var base = Math.min(700, Math.max(250, Math.round(Math.abs(dist) * 1.2)));
      var w;
      if (H && H.logNormalDelay) {
        w = H.logNormalDelay(base, 0.3);
        if (Math.abs(dist) > 200 && Math.random() < 0.3) w += 200 + Math.floor(Math.random() * 500);
        if (Math.random() < 0.06) w += 400 + Math.floor(Math.random() * 900);
      } else {
        w = base * (0.8 + Math.random() * 0.8);
      }
      return Math.min(2200, Math.max(180, Math.round(w)));
    } catch (_) { return 0; }
  }

  // 2026-11-10 人間的な動き: 画面を「見に行く」時のスクロールを、一瞬で飛ばす（instant）のではなく
  //   少しずつ動かす（人が一覧を目で追う形）。要素を画面の中に入れるだけで、押す・選ぶは今まで通り。
  // 2026-11-10 v2.5.96: 真ん中へ寄せない（最小の移動＝block:"nearest"）
  function smoothScrollTo(el) {
    try {
      if (!el || !el.scrollIntoView) return;
      el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    } catch (_) {
      try { el.scrollIntoView(); } catch (__) {}
    }
  }

  function norm(s) {    return String(s)
      .replace(/（/g, "(").replace(/）/g, ")")
      .replace(/〜/g, "~").replace(/～/g, "~")
      .replace(/　/g, " ")
      .trim();
  }

  // itandi BB での駅名表記ゆれ対応（漢字↔ひらがな・別称）
  var ITANDI_STATION_ALIAS_MAP = {
    "難波":       ["難波", "なんば"],
    "なんば":     ["なんば", "難波"],
    "北浜":       ["北浜", "大阪北浜"],
    "大阪北浜":   ["大阪北浜", "北浜"],
  };
  function stationKeyIt(n) {
    var t = String(n == null ? "" : n);
    if (t.normalize) t = t.normalize("NFKC");
    return t.replace(/[\s　]+/g, "")
      .replace(/[（(][^）)]*[）)]/g, "")
      .replace(/駅$/, "")
      .replace(/[ヶヵ]/g, "ケ")
      .replace(/(\d)(?=丁目)/g, function (d) { return "〇一二三四五六七八九".charAt(Number(d)); });
  }
  function getStationAliases(name) {
    return ITANDI_STATION_ALIAS_MAP[name] || [name];
  }

  // 2026-12-28 申し送り■17①: DB の駅の読み替えの表（site_station_aliases）から配られた aliases を重ねる（同じ札は表の方）。
  //   name＝サーバーの駅の名・label＝サイトの札。両向きに入れる（getStationAliases は自己を含む [name, ...別名] の形）。
  function _axAliasPutIt(m, key, val) {
    if (!key || !val || key === val) return;
    var cur = m[key] || [key];
    if (cur.indexOf(val) === -1) cur.push(val);
    m[key] = cur;
  }
  function _axApplyStationAliasesIt(aliases) {
    if (!Array.isArray(aliases) || !aliases.length) return;
    var maps = [ITANDI_STATION_ALIAS_MAP];
    try {
      var G = window.AxlxItandiGuidePlan;
      if (G && G.ITANDI_STATION_ALIAS_MAP) maps.push(G.ITANDI_STATION_ALIAS_MAP);
    } catch (_) {}
    for (var i = 0; i < aliases.length; i++) {
      var a = aliases[i];
      if (!a || a.site !== "itandi" || !a.name || !a.label) continue;
      for (var j = 0; j < maps.length; j++) {
        _axAliasPutIt(maps[j], a.name, a.label);
        _axAliasPutIt(maps[j], a.label, a.name);
      }
    }
  }

  function isTargetStation(lblText, stNames) {
    var t = lblText.replace(/駅$/, "").trim();
    return stNames.some(function(sn) {
      return getStationAliases(sn).some(function(alias) {
        return norm(alias) === norm(t);
      });
    });
  }

  function isVis(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  function textMatch(elText, search) {
    var t = norm(elText);
    var n = norm(search);
    if (!n) return false;
    if (t === n || t.includes(n)) return true;
    // 2026-11-10 v2.6.22 竹内さん「ちゃんと読み取れるか」:
    //   ITANDI の路線名は「高速電気軌道第6号線(大阪メトロ堺筋線)」のように長い。カッコの中だけ・外だけでも比べる。
    //   例: 「大阪メトロ堺筋線」で探しても「高速電気軌道第6号線(大阪メトロ堺筋線)」に当たる。
    var strip = function (s) {
      return s.replace(/\([^)]*\)/g, "").replace(/\s+/g, "");
    };
    var inner = function (s) {
      var m = s.match(/\(([^)]*)\)/g);
      return m ? m.map(function (x) { return x.replace(/[()]/g, ""); }).join("") : "";
    };
    var nStrip = strip(n), nInner = inner(n);
    var tStrip = strip(t), tInner = inner(t);
    if (nStrip && (tStrip === nStrip || tStrip.includes(nStrip) || nStrip.includes(tStrip))) return true;
    if (nInner && (tInner.includes(nInner) || t.includes(nInner))) return true;
    // 「堺筋」のような短い検索語で長い路線名に当たる（3文字以上）
    if (n.length >= 3 && t.includes(n)) return true;
    return false;
  }

  // label内のcheckboxを優先（React対応）
  // container: 検索スコープ（省略時はdocument全体。ダイアログ内操作時は必ず渡す）
  function clickLabel(text, container) {
    var root = container || document;
    var all = [].slice.call(root.querySelectorAll("label")).filter(isVis);
    var lbl = all.find(function (l) { return textMatch(l.textContent, text); });
    // 2026-11-10 v2.6.22: 見つからない時は、路線名の「特徴的な部分」（堺筋・御堂筋など）で探し直す。
    //   表記ゆれ（カッコの位置・「大阪メトロ」の有無・号線の番号）で落ちるのを減らす。
    if (!lbl) {
      var key = norm(String(text || "")).replace(/\([^)]*\)/g, "").replace(/高速電気軌道第\d+号線/g, "").replace(/大阪メトロ|大阪市高速軌道|高速電気軌道/g, "").trim();
      if (key.length >= 2) {
        lbl = all.find(function (l) { return norm(l.textContent).replace(/\([^)]*\)/g, "").includes(key) || norm(l.textContent).includes(key); });
      }
    }
    if (!lbl) return false;
    var inp = lbl.querySelector("input[type='checkbox']");
    if (!inp && lbl.htmlFor) inp = document.getElementById(lbl.htmlFor);
    if (inp) {
      if (!inp.checked) _humanClick(inp, { forceUnchecked: true });
    } else {
      _humanClick(lbl);
    }
    return true;
  }

  // ── 検索の点検（2026-09-25 竹内「検索がちゃんとされていなかったら原因を見つけられるようにする」）──
  // popup が conditions._audit_run_id を載せた時（＝ブレインの時）だけ、押せなかった路線・駅（最後に試した路線・ラベル数・見本）・
  // 部品・リセットの失敗と、検索ボタンを押す直前のフォームの読み戻し（このファイルが値を入れている name だけ）を fill-done の audit に載せる。
  // 駅は「路線ごとに全駅名を試す」ので、1路線で見つからないのは普通 → 最後まで1度も押せなかった駅だけを「押せなかった」にする
  var _itAudit = null;
  var _itRunId = null;
  var _itLiveCid = null;
  var _itDiag = {}; // 正規化した駅名 → 最後に見つからなかった時の { line, label_count, sample }
  var _IT_PIN_RE = /^(?:page_ver|playbook_|fill_start|reset_start|reset$|reset_fail|location|lines_done|update_days|search_press|search_blocked|guide_mode|done_error|watchdog)/;
  var _IT_LIVE_RE = /^(?:page_ver|playbook_|fill_start|reset_start|reset$|reset_fail|reset_mixed|location|lines_done|line_miss|update_days|search_press|search_blocked|guide_mode|done_error|watchdog|dup_fill)/;
  function _itFlushLiveSteps(steps, cid) {
    try {
      var list = Array.isArray(steps) ? steps : [];
      if (!list.length) return;
      window.postMessage({
        from: "axlx-guide-live-flush",
        steps: list,
        customerId: cid || _itLiveCid || _pendingFillCid || null,
      }, "*");
    } catch (_) {}
  }
  function _itAuditReset(runId, cid) {
    var noRunId = !runId;
    _itRunId = runId || ("local_it_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6));
    _itLiveCid = cid || _pendingFillCid || null;
    _itDiag = {};
    _itAudit = {
      v: 1, site: "itandi", no_run_id: noRunId,
      search_clicked: null, form: null, stations_ok: [], stations_missing: [], lines_missing: [],
      click_fails: [], reset_fail: null, reset: null, area_path: null, fallback: null, steps: [],
    };
  }
  function _itStep(k, d) {
    var kk = String(k).slice(0, 30);
    var dd = d == null ? null : String(d).slice(0, 120);
    if (_itAudit) {
      _itAudit.steps.push({ at: Date.now(), k: kk, d: dd });
      if (_itAudit.steps.length > 120) {
        var drop = -1;
        for (var i = 0; i < _itAudit.steps.length; i++) {
          if (!_IT_PIN_RE.test(String((_itAudit.steps[i] && _itAudit.steps[i].k) || ""))) { drop = i; break; }
        }
        _itAudit.steps.splice(drop >= 0 ? drop : 0, 1);
      }
    }
    if (_IT_LIVE_RE.test(kk)) _itFlushLiveSteps([{ k: kk, d: dd }], _itLiveCid);
  }
  function _itAuditPlaybookSeen() {
    if (!_itAudit) return;
    var pb = window.__axlxLearnPlaybook;
    if (!pb || typeof pb !== "object" || !Array.isArray(pb.scenes)) {
      _itStep("playbook_none", "ITANDI手順書が届いていない page=" + _AXLX_ITANDI_PAGE_VER);
      return;
    }
    var ids = Array.isArray(pb.rules) ? pb.rules.map(function (x) { return String((x && x.id) || ""); }).filter(Boolean) : [];
    var have = 0, lack = [], extra = [];
    for (var i = 0; i < ids.length; i++) {
      if (_AXLX_ITANDI_RULES_DONE.indexOf(ids[i]) >= 0) have++; else lack.push(ids[i]);
    }
    for (var j = 0; j < _AXLX_ITANDI_RULES_DONE.length; j++) {
      if (ids.indexOf(_AXLX_ITANDI_RULES_DONE[j]) < 0) extra.push(_AXLX_ITANDI_RULES_DONE[j]);
    }
    var hands = 0;
    for (var s = 0; s < pb.scenes.length; s++) {
      var sc = pb.scenes[s] || {};
      hands += Array.isArray(sc.detail) ? sc.detail.length : (Array.isArray(sc.steps) ? sc.steps.length : 0);
    }
    var posN = Array.isArray(pb.positions) ? pb.positions.length : 0;
    var flowN = Array.isArray(pb.itandi_flow) ? pb.itandi_flow.length : 0;
    var _short = function (a) { return a.length ? (a.slice(0, 2).join(",") + (a.length > 2 ? ",+" + (a.length - 2) : "")) : "-"; };
    _itStep(
      "playbook_seen",
      "site=itandi v=" + String(pb.version || "-").slice(0, 8) +
        " rv=" + String(pb.rules_v || "-").slice(0, 8) +
        " 決まり=" + have + "/" + ids.length +
        " 無い=" + _short(lack) +
        " 手順書に無い=" + _short(extra) +
        " 場面=" + pb.scenes.length + " 手=" + hands + " 位置=" + posN + " it_flow=" + flowN,
    );
    try {
      var _upTo = pb.rules_up_to ? String(pb.rules_up_to) : "";
      var _ver2 = function (v) { return String(v || "").split(".").map(function (x) { return Number(x) || 0; }); };
      var _older = function (a, b) {
        var x = _ver2(a), y = _ver2(b);
        for (var q = 0; q < Math.max(x.length, y.length); q++) { var dd = (x[q] || 0) - (y[q] || 0); if (dd) return dd < 0; }
        return false;
      };
      var _pbOld = extra.length > 0 || (_upTo ? _older(_upTo, _AXLX_ITANDI_PAGE_VER) : true);
      var _extOld = lack.length > 0 || (_upTo ? _older(_AXLX_ITANDI_PAGE_VER, _upTo) : false);
      if (_pbOld || _extOld) {
        _itStep(
          "playbook_behind",
          "side=" + (_extOld ? "拡張が古い" : "手順書が古い") +
            " up=" + (_upTo || "なし") + " ext=" + _AXLX_ITANDI_PAGE_VER +
            " 手順書に無い=" + _short(extra) + " 拡張に無い=" + _short(lack),
        );
      }
    } catch (_) {}
  }
  function _itReadForm() {
    var f = {};
    try {
      var v = function (name) { var el = document.querySelector('input[name="' + name + '"]'); return el ? el.value : undefined; };
      var r = v("rent:lteq"); if (r !== undefined) f.rent_max = r;
      var rm = v("rent:gteq"); if (rm !== undefined) f.rent_min = rm;
      var w = v("station_walk_minutes:lteq"); if (w !== undefined) f.walk = w;
      var a = v("building_age:lteq"); if (a !== undefined) f.age = a;
      f.layouts = [].slice.call(document.querySelectorAll("input[name='room_layout:in']:checked")).map(function (x) { return String(x.id || x.value || ""); }).slice(0, 20);
      // v2.5.34: 「募集条件更新 N日以内」の欄に見えている文字（""＝なし）。欄が見つからない時は入れない（サーバーは比べない）
      //   名前だけで見つけた欄（how="name"）は打っていないので読まない（別の欄の値を更新日と取り違えない）
      var ud = _itFindUpdateDaysField();
      if (ud && ud.how === "label") f.update_days = String(ud.el.value == null ? "" : ud.el.value).slice(0, 20);
    } catch (e) { f.read_error = String((e && e.message) || e).slice(0, 100); }
    return f;
  }

  // ── 募集条件更新 N日以内（v2.5.34・itandi-update-days.js）──
  // 2026-09-27 竹内「リアプロはボタンで選択やけど ITANDI は入力となる（更新日）」: リアプロと同じ日数（cond.rp_update_days）を欄に打つ。
  //   日数が無い時は空のまま（前の値が残っていたら空にする）。入った値を読み直してから検索を押す（ずれたまま押さない）
  function _itUD() { return (typeof self !== "undefined" ? self : window).AxlxItandiUpdateDays; }
  function _itFindUpdateDaysField() {
    var UD = _itUD();
    if (!UD) return null;
    // 探す範囲は検索フォーム（一覧の表まで textContent を読まない）。フォームが分からない時は body
    var rentEl = document.querySelector('input[name="rent:lteq"]');
    var formEl = rentEl && rentEl.closest ? rentEl.closest("form") : null;
    return UD.findField(formEl || document.body);
  }
  function _itUpdateDaysEnv() {
    return {
      later: function (fn, ms) { setTimeout(fn, ms); },
      hd: _hd, sd: _sd,
      setVal: function (el, v) {
        var proto = String(el.tagName).toUpperCase() === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, String(v));
        el.dispatchEvent(new Event("input", { bubbles: true }));
      },
      fire: function (el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); },
      // 人が欄を押した形（mousedown → focus → mouseup → click）。一覧（MUI の Autocomplete）は mousedown で開く
      press: function (el) {
        /** ★ 2.8.367: 更新日の欄もカーソルを動かしてから押す */
        return _humanClick(el).then(function () {
          try { if (el && el.focus) el.focus(); } catch (_) {}
          return true;
        });
      },
      click: function (el) { return _humanClick(el); },
      // ⚠ Escape で閉じない（178行目）。欄を離れて閉じる
      blur: function (el) { if (el.blur) el.blur(); },
      options: function (el) {
        var lbId = el.getAttribute && (el.getAttribute("aria-controls") || el.getAttribute("aria-owns"));
        var lb = lbId ? document.getElementById(lbId) : null;
        return [].slice.call((lb || document).querySelectorAll('[role="option"]')).filter(isVis);
      },
    };
  }
  // next(ok, errMsg): ok=false の時だけ検索を押さない（前の値が残って空にもできない）
  function _itFillUpdateDays(cond, next) {
    var UD = _itUD();
    var want = UD ? UD.normDays(cond && cond.rp_update_days) : null;
    var rec = function (o) { if (_itAudit) _itAudit.update_days = o; _itStep("update_days", o.status + (o.want != null ? ":" + o.want : "")); };
    if (!UD) { rec({ status: "module_missing", want: null }); next(true); return; }
    var found = null;
    try { found = _itFindUpdateDaysField(); } catch (e) { found = null; }
    // v2.5.34 反証の検証: 名前だけで見つけた欄（how="name"）には打たない（別の欄に日数を打つおそれ）。name だけ記録して、欄が無い扱い
    if (!found || found.how !== "label") {
      if (want !== null) console.warn("[AX] itandi 募集条件更新の欄が見つかりません（" + want + "日以内を入れずに検索）" + (found ? " 名前の候補=" + found.name : ""));
      rec({ status: want === null ? "no_field" : "field_missing", want: want, how: found ? found.how : null, name: found ? found.name : null });
      next(true); return;
    }
    // 途中で例外が出ても検索は止めない（点検に error を残して次へ）。next は1回だけ呼ぶ
    var settled = false;
    var env = _itUpdateDaysEnv();
    var onErr = function (e) {
      if (settled) return; settled = true;
      console.warn("[AX] itandi 募集条件更新の入力で例外:", e);
      rec({ status: "error", want: want, how: found.how, error: String((e && e.message) || e).slice(0, 100) });
      next(true);
    };
    env.later = function (fn, ms) { setTimeout(function () { if (settled) return; try { fn(); } catch (e) { onErr(e); } }, ms); };
    try { UD.run(found.el, want, env, function (r) {
      if (settled) return; settled = true;
      r.how = found.how; r.name = found.name;
      rec(r);
      console.log("[AX] itandi 募集条件更新:", want === null ? "なし" : want + "日以内", "→", r.status, "（欄=" + (r.got || "空") + "）");
      if (r.status === "stuck") next(false, "itandi 募集条件更新の欄に前の値（" + r.got + "）が残り空にできない");
      else next(true);
    }); } catch (e) { onErr(e); }
  }
  // ── 2026-11-10 竹内「この画面の見張りの部分もちゃんと人間が動いているか確認もできるように」──
  //   拡張が出す操作（isTrusted=false）と、人が本当に押した操作（isTrusted=true）を区別して数える（human-trace.js の共通部品）。
  var _itHT = (function () {
    try {
      var HT = (typeof self !== "undefined" ? self : window).AxlxHumanTrace;
      if (!HT) return null;
      var tr = HT.create({});
      tr.attach(document, window);
      return tr;
    } catch (_) { return null; }
  })();
  function _itHumanSnapshot() { return _itHT ? _itHT.snapshot() : null; }
  // 2026-11-10 案内モード（itandi-guide.js）から読めるように外に出す（案内は押さないので人の操作だけが数えられる）
  try { window.__axlxItandiHumanSnapshot = _itHumanSnapshot; } catch (_) {}  function _itPack() {
    if (!_itAudit) return null;
    try {
      _itAudit.human = _itHumanSnapshot(); // 2026-11-10 人が動いたか（拡張の操作と区別）
      var a = _itAudit;
      if (JSON.stringify(a).length > 8000) {
        a = JSON.parse(JSON.stringify(a));
        ["stations_missing", "lines_missing", "click_fails"].forEach(function (k) { a[k] = (a[k] || []).slice(0, 6).map(function (m) { if (m && m.sample) m.sample = m.sample.slice(0, 3); return m; }); });
        a.stations_ok = (a.stations_ok || []).slice(0, 20);
        a.steps = (a.steps || []).slice(-8);
        if (a.reset && a.reset.after) { a.reset.after.stations = (a.reset.after.stations || []).slice(0, 15); a.reset.after.unmatched_stations = (a.reset.after.unmatched_stations || []).slice(0, 5); }
        a.truncated = true;
      }
      return a;
    } catch (e) { return { v: 1, site: "itandi", pack_error: true }; }
  }
  function _itLabelSample(root, n) {
    try {
      return [].slice.call((root || document).querySelectorAll("label")).filter(function (l) { return l.querySelector("input[type='checkbox']"); })
        .map(function (l) { return l.textContent.replace(/\s+/g, "").slice(0, 20); }).slice(0, n || 6);
    } catch (e) { return []; }
  }
  function _itLabelCount(root) {
    try { return [].slice.call((root || document).querySelectorAll("label")).filter(function (l) { return l.querySelector("input[type='checkbox']"); }).length; } catch (e) { return null; }
  }

  // buttonのみ。完全一致 → 部分一致フォールバック
  /**
   * 2026-11-11 竹内さん「押した後ボタンにマウス移動させて押していなかった」:
   *   旧はカーソル移動（_pointerMoveTo）→ もう一度 _humanClick（中でもう一度カーソル移動）と
   *   **二重に動かしていた**うえ、押し終わる前に関数を抜けていた（呼ぶ側が「押した」と誤解する）。
   *   いまは3つに分ける（`||` で繋ぐ所は真偽が要り、押し終わりを待つ所は Promise が要るため）:
   *     ・_findBtn(text)     … ボタンを探すだけ（見つからなければ null）
   *     ・clickBtn(text)     … 探して押す・見つかったか（true/false）を**すぐ**返す（今まで通り）
   *     ・clickBtnThen(text) … 探して押し、**押し終わってから**解決する Promise を返す
   */
  function _findBtn(text) {
    var n = norm(text);
    var btns = [].slice.call(document.querySelectorAll("button")).filter(isVis);
    var found = btns.find(function (b) { return norm(b.textContent) === n; });
    if (found) return found;
    // 部分一致フォールバック（ボタンテキストに検索語が含まれる）
    found = btns.find(function (b) { return norm(b.textContent).includes(n); });
    if (found) {
      console.log("[AXLX] clickBtn partial match: '" + text + "' → '" + found.textContent.trim() + "'");
      return found;
    }
    // デバッグ: 表示中の全ボタンテキストを出力
    console.log("[AXLX] clickBtn not found: '" + text + "'. Visible buttons:", btns.map(function(b){ return "'" + b.textContent.trim().slice(0,40) + "'"; }).join(", "));
    return null;
  }
  function clickBtn(text) {
    var el = _findBtn(text);
    if (!el) return false;
    _humanClick(el);
    return true;
  }
  function clickBtnThen(text) {
    var el = _findBtn(text);
    if (!el) return Promise.resolve(false);
    return _humanClick(el);
  }

  // ナビタブ（li/button/a/span/label）。完全一致 → 部分一致フォールバック
  // itandiの地域・都道府県タブはLABELタグ（診断で確認済み）
  function clickNav(text) {
    var n = norm(text);
    var els = [].slice.call(document.querySelectorAll("li, button, a, span, label, div[role='button']")).filter(isVis);
    // 完全一致
    var found = els.find(function (el) { return norm(el.textContent) === n; });
    if (found) { _humanClick(found); return true; }
    // 部分一致フォールバック
    found = els.find(function (el) { return norm(el.textContent).includes(n); });
    if (found) {
      console.log("[AXLX] clickNav partial match: '" + text + "' → '" + found.textContent.trim() + "'");
      _humanClick(found); return true;
    }
    return false;
  }

  // ── 所在地モーダル ───────────────────────────────────────────────────────
  // itandi診断済みDOM: LABEL.itandi-bb-ui__InputRadio + input[type=radio]
  //   近畿: name=regionName / 大阪府: name=prefectureId / 区市: name=''
  // 戻り値: boolean（モーダルを開けたか）
  // 市区町村ラジオはname=""の同一グループ → 1区1モーダルで順番に開いてチップを積み上げる方式
  // wardTownMap: { "大阪市城東区": ["稲田本町","稲田新町"], "東大阪市": ["川保本町"] } または null
  // 確定クリック → 1500ms後もモーダルが残っていたら閉じるボタンをクリック
  // ⚠️ Escapeキーは絶対に使わない: itandiのグローバルkeydownがReact状態を壊すため
  function safeConfirm(afterClose) {
    clickBtn("確定");
    setTimeout(function () {
      // dialog内にregionNameが残っている = モーダルが本当に閉じていない
      var dialog = document.querySelector('[role="dialog"]');
      var stuck  = dialog && dialog.querySelector('input[name="regionName"]');
      if (stuck) {
        console.log("[AX] safeConfirm: モーダルが閉じていない → 閉じるボタンをクリック");
        var closeBtn = (dialog.querySelector('button[aria-label="閉じる"]'))
                    || (dialog.querySelector('button[aria-label="close"]'))
                    || (dialog.querySelector('button[aria-label="Close"]'))
                    || document.querySelector('button[aria-label="閉じる"]');
        if (closeBtn) {
          _humanClick(closeBtn);
          console.log("[AX] safeConfirm: 閉じるボタンをクリック");
        } else {
          console.warn("[AX] safeConfirm: 閉じるボタン未発見 → 確定を再試行");
          clickBtn("確定");
        }
      }
      // モーダル消失を最大3秒ポーリング（固定1000ms待機の競合を回避）
      var _m12elapsed = 0;
      var _m12poll = setInterval(function() {
        _m12elapsed += 100;
        var dlg = document.querySelector('[role="dialog"]');
        if (!dlg || !dlg.offsetParent) {
          clearInterval(_m12poll);
          afterClose();
        } else if (_m12elapsed >= 3000) {
          clearInterval(_m12poll);
          afterClose(); // タイムアウトでも進める
        }
      }, 100);
    }, _sd(1500));
  }

  function selectItandiArea(wardNamesInput, wardTownMap, townAreaFallback, onDone) {
    var wardNames = Array.isArray(wardNamesInput) ? wardNamesInput : (wardNamesInput ? [wardNamesInput] : []);
    if (!wardNames.length) return false;

    // 同一市の全区が対象かつ町域指定なし → 1回のモーダルで全区を一括チェック
    function getCityPrefix(w) {
      var m = w.match(/^([^\s　]+?[市])/);
      return m ? m[1] : null;
    }
    var batchCity = (function() {
      // ★ 修正(Bug1): batchモードは「明示的な市全域指定（1件）」のみで発火させる。
      // 旧実装は「同一市の区が2件以上・町域なし」でも市全域バッチを発火させており、
      // 例: ["大阪市西区","大阪市西淀川区","大阪市淀川区"] → batchCity="大阪市" となり
      // openBatchCityModal が「大阪市」で始まる全24区を無差別クリックして
      // 指定外の区まで選択されるバグがあった。複数区は1区ずつモード（openNextWardModal）で処理する。
      if (wardNames.length === 1) {
        var single = wardNames[0];
        // 「〇〇市内」パターン（popup.jsが展開できなかった市全域指定）
        var mInner = single.match(/^([^\s　]+?[市])(内)$/);
        if (mInner) return mInner[1];
        // 「〇〇市」（区・町・村を含まない純粋な市名）
        if (/^[^\s　]+[市]$/.test(single) && !/[区町村]/.test(single)) return single;
      }
      return null;
    })();

    // 市全域バッチ選択: 1回のモーダルで全区チェックボックスをまとめて選択
    function openBatchCityModal() {
      var opened = clickBtn("所在地で絞り込む") || clickBtn("所在地を絞り込む")
                || clickBtn("所在地で絞り込み") || clickBtn("エリアで絞り込む")
                || clickBtn("エリアを絞り込む") || clickBtn("エリアで絞り込み")
                || clickBtn("地域で絞り込む") || clickBtn("地域を絞り込む")
                || clickBtn("地域で絞り込み");
      if (!opened) {
        console.log("[AX] batchCity: modal button not found, fallback to one-by-one");
        openNextWardModal(); return;
      }
      setTimeout(function() {
        clickItandiRadio("近畿");
        setTimeout(function() {
          clickItandiRadio("大阪府") || clickItandiRadio("大阪");
          // 大阪府クリック後、区リストのレンダリングをポーリングで待つ
          var npfx = norm(batchCity);
          var pollTries = 0;
          function pollForWardLabels() {

            // 標準label検索（name=""の区radioも含む）
            var labels = [].slice.call(document.querySelectorAll("label")).filter(function(l) {
              var inp = l.querySelector("input[type='radio'], input[type='checkbox']");
              if (!inp) return false;
              var ltxt = norm(l.textContent.trim());
              return ltxt.startsWith(npfx) && !ltxt.startsWith(norm("大阪府")) && !ltxt.startsWith(norm("近畿"));
            });
            // フォールバック: input[name=""]（ITANDI区radio固有構造）で再検索
            if (labels.length === 0) {
              [].slice.call(document.querySelectorAll('input[type="radio"][name=""]')).forEach(function(inp) {
                var pl = inp.closest ? inp.closest("label") : inp.parentElement;
                if (pl && norm(pl.textContent.trim()).startsWith(npfx)) {
                  if (labels.indexOf(pl) === -1) labels.push(pl);
                }
              });
            }
            console.log("[AX] batchCity poll" + (pollTries + 1) + ": " + batchCity + " → " + labels.length + "件");
            if (labels.length > 0) {
              // 各区を500-900ms間隔（ランダム）でクリック（ITANDIのJS処理を待つため）
              var clickIdx = 0;
              function clickNextWardLabel() {
                if (clickIdx >= labels.length) {
                  console.log("[AX] batchCity: 全" + labels.length + "区クリック完了 → 確定");
                  setTimeout(function() {
                    safeConfirm(function() { onDone(); });
                  }, 700 + Math.floor(Math.random() * 400));
                  return;
                }
                var l = labels[clickIdx++];
                smoothScrollTo(l);
                _humanClick(l);
                console.log("[AX] batchCity: クリック " + clickIdx + "/" + labels.length + ": " + l.textContent.trim());
                // 2026-11-10 人間的な動き: 区のクリックの間を一様乱数 → 対数正規（中央値寄り・たまに伸びる）。
                //   範囲は今までと同じ（500〜900ms・8%ほどで 800〜1500ms の一息）
                var _HW = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
                var _wardDelay = (Math.random() < 0.08)
                  ? (_HW && _HW.logNormalDelay ? _HW.logNormalDelay(1100, 0.3) : (800 + Math.floor(Math.random() * 700)))
                  : (_HW && _HW.logNormalDelay ? _HW.logNormalDelay(700, 0.25) : (500 + Math.floor(Math.random() * 400)));
                setTimeout(clickNextWardLabel, _wardDelay);
              }
              clickNextWardLabel();
            } else if (pollTries++ < 15) {
              setTimeout(pollForWardLabels, _pd(400)); // 400ms×15回=最大6秒待機（平均は同じ）
            } else {
              console.warn("[AX] batchCity: 6秒タイムアウト → 1件ずつに切り替え");
              safeConfirm(function() { openNextWardModal(); });
            }
          }
          setTimeout(pollForWardLabels, _hd(500));
        }, 700 + Math.floor(Math.random() * 400)); // 近畿クリック後 700-1100ms
      }, 1800 + Math.floor(Math.random() * 600)); // モーダル展開後 1800-2400ms
    }

    function clickItandiRadio(text) {
      var n = norm(text);
      var labels = [].slice.call(document.querySelectorAll("label"));
      var found = null;
      for (var i = 0; i < labels.length; i++) {
        if (norm(labels[i].textContent) === n && isVis(labels[i])) { found = labels[i]; break; }
      }
      // ★ 修正(Bug1): 括弧書き（件数等の付加テキスト）を除去して完全一致を再試行
      if (!found) {
        for (var i = 0; i < labels.length; i++) {
          var lt = norm(labels[i].textContent).replace(/[（(].*$/, "");
          if (lt === n && isVis(labels[i])) { found = labels[i]; break; }
        }
      }
      if (!found) {
        // ★ 修正(Bug1): includes判定だと「淀川区」が「西淀川区」「東淀川区」に誤マッチするため、
        // 区町村名で終わる検索語は前方一致（startsWith）のみ許可する
        var isWardTerm = /[区町村]$/.test(n);
        for (var i = 0; i < labels.length; i++) {
          var lt2 = norm(labels[i].textContent);
          var hit = isWardTerm ? lt2.startsWith(n) : lt2.includes(n);
          if (hit && isVis(labels[i])) { found = labels[i]; break; }
        }
      }
      if (!found) return false;
      var inp = found.querySelector("input[type='radio']");
      if (inp && inp.checked) return true;
      _humanClick(found);
      return true;
    }

    function getShortName(wName) {
      var s = wName.replace(/^.+?([^\s　市区郡]+[区町村])$/, "$1");
      return s === wName ? null : s;
    }

    var wardIdx = 0;

    // 1区ずつモーダルを開いて確定 → チップが積み上がる方式（ラジオname=""制約の回避）
    function openNextWardModal() {
      if (wardIdx >= wardNames.length) {
        onDone();
        return;
      }
      var wName = wardNames[wardIdx];
      var isLast = wardIdx === wardNames.length - 1;
      // ward_town_map優先。なければtownAreaFallback（後方互換）を最後の区のみ適用
      var townsForWard = null;
      if (wardTownMap && wardTownMap[wName] && wardTownMap[wName].length) {
        townsForWard = wardTownMap[wName];
      } else if (isLast && townAreaFallback) {
        townsForWard = [townAreaFallback];
      }
      wardIdx++;

      var opened = clickBtn("所在地で絞り込む") || clickBtn("所在地を絞り込む")
                || clickBtn("所在地で絞り込み") || clickBtn("エリアで絞り込む")
                || clickBtn("エリアを絞り込む") || clickBtn("エリアで絞り込み")
                || clickBtn("地域で絞り込む") || clickBtn("地域を絞り込む")
                || clickBtn("地域で絞り込み");
      if (!opened) {
        console.log("[AX] selectItandiArea: modal button not found for " + wName);
        setTimeout(openNextWardModal, 800 + Math.floor(Math.random() * 400));
        return;
      }

      setTimeout(function () {
        var regionInp = document.querySelector("input[type='radio'][name='regionName']");
        if (!regionInp || !regionInp.checked) clickItandiRadio("近畿");

        setTimeout(function () {
          var prefInp = document.querySelector("input[type='radio'][name='prefectureId']");
          if (!prefInp || !prefInp.checked) clickItandiRadio("大阪府") || clickItandiRadio("大阪");

          setTimeout(function () {
            var shortName = getShortName(wName);
            var clicked = clickItandiRadio(wName) || (shortName ? clickItandiRadio(shortName) : false);

            function afterWardSelected() {
              if (townsForWard && townsForWard.length) {
                // 全域チェックを外してから個別町域を選択（全域時は個別選択が無効になる）
                setTimeout(function () {
                  var zenLbl = [].slice.call(document.querySelectorAll("label")).find(function (l) {
                    return l.textContent.trim() === "全域" && l.querySelector("input[type='checkbox']") && isVis(l);
                  });
                  var zenInp = zenLbl && zenLbl.querySelector("input");
                  if (zenInp && zenInp.checked) {
                    _humanClick(zenLbl);
                    console.log("[AX] 全域チェックを解除");
                  }
                  setTimeout(function () {
                    // 町域checkboxラベルを全取得（スクロール外含む・visibilityチェックなし）
                    var allCbLabels = [].slice.call(document.querySelectorAll("label")).filter(function (l) {
                      return l.querySelector("input[type='checkbox']");
                    });
                    // 2026-11-10 v2.6.13 竹内さん「マウスが動く前に選択されてしまう場合がある。マウスが動いてそこから押す」:
                    //   旧は町域を一斉に _humanClick で積み、800ms 後に確定していた＝カーソルが動く前に確定してしまう。
                    //   新は**1つずつ「カーソルが着いて押す」のを待って**から次へ行き、全部済んでから確定する。
                    var _townClicks = [];
                    townsForWard.forEach(function (town) {
                      var tn = norm(town);
                      // スマートマッチ: 完全一致 → 前方一致（〇〇1丁目等）→ 部分一致
                      var matches = allCbLabels.filter(function (l) { return norm(l.textContent.trim()) === tn; });
                      if (!matches.length) {
                        matches = allCbLabels.filter(function (l) { return norm(l.textContent.trim()).startsWith(tn); });
                      }
                      if (!matches.length) {
                        matches = allCbLabels.filter(function (l) { return norm(l.textContent.trim()).includes(tn); });
                      }
                      matches.forEach(function (l) {
                        var inp = l.querySelector("input");
                        if (!inp || !inp.checked) { _townClicks.push(l); totalSelected++; }
                      });
                      console.log("[AX] 町域選択: " + town + " → " + matches.length + "件");
                    });
                    console.log("[AX] 町域合計: " + totalSelected + "件選択");
                    // 1つずつ、人の間を空けて押す（カーソルが着いてから押す）
                    var _tIdx = 0;
                    function _clickTownNext() {
                      if (_tIdx >= _townClicks.length) {
                        console.log("[AX] 町域の選択が全部済み → 確定");
                        setTimeout(function () {
                          safeConfirm(function () { setTimeout(openNextWardModal, 700 + Math.floor(Math.random() * 400)); });
                        }, 600 + Math.floor(Math.random() * 500));
                        return;
                      }
                      var lbl2 = _townClicks[_tIdx++];
                      var p2 = _humanClick(lbl2);
                      var _fin = function () {
                        var g = _hd(500);
                        if (Math.random() < 0.1) g += 500 + Math.floor(Math.random() * 900);
                        setTimeout(_clickTownNext, g);
                      };
                      if (p2 && typeof p2.then === "function") { p2.then(_fin, _fin); } else { _fin(); }
                    }
                    _clickTownNext();
                  }, 700 + Math.floor(Math.random() * 400)); // 全域解除後 → 町域チェック開始まで
                }, 700 + Math.floor(Math.random() * 400)); // 区ラジオ選択後 → 全域チェック解除まで
              } else {
                setTimeout(function () {
                  safeConfirm(function () { setTimeout(openNextWardModal, 700 + Math.floor(Math.random() * 400)); });
                }, 700 + Math.floor(Math.random() * 400));
              }
            }

            if (!clicked) {
              console.log("[AX] selectItandiArea: ward not found, retry: " + wName);
              setTimeout(function () {
                var retryResult = clickItandiRadio(wName) || (shortName ? clickItandiRadio(shortName) : false);
                if (!retryResult) {
                  console.warn('[itandi] openNextWardModal: retry failed, aborting');
                  return;
                }
                setTimeout(afterWardSelected, 400 + Math.floor(Math.random() * 300));
              }, 800 + Math.floor(Math.random() * 400));
            } else {
              setTimeout(afterWardSelected, 400 + Math.floor(Math.random() * 300));
            }
          }, 800 + Math.floor(Math.random() * 400)); // 大阪府クリック後 → 区ラジオ選択まで
        }, 700 + Math.floor(Math.random() * 400)); // 近畿クリック後 → 大阪府クリックまで
      }, 1800 + Math.floor(Math.random() * 600)); // モーダル展開後 1800-2400ms
    }

    if (batchCity) {
      openBatchCityModal();
    } else {
      openNextWardModal();
    }
    return true;
  }

  // ── 路線・駅モーダル ─────────────────────────────────────────────────────
  // 戻り値: boolean（モーダルを開けたか）
  // onError: 路線選択失敗時のコールバック（省略時はonDoneにフォールバック）
  // selectAllStations: 「梅田まで電車1本」（popup.js resolveDirectCommute）→ 各路線の駅リストに出た駅をすべて選択する
  function selectItandiLines(lineNames, stationNames, onDone, onError, selectAllStations) {
    if (!lineNames || !lineNames.length) return false;
    var opened = clickBtn("路線・駅で絞り込む") || clickBtn("路線・駅を絞り込む")
              || clickBtn("路線・駅で絞り込み") || clickBtn("路線で絞り込む")
              || clickBtn("路線で絞り込み") || clickBtn("沿線・駅で絞り込む")
              || clickBtn("沿線・駅で絞り込み") || clickBtn("沿線・駅を絞り込む");
    if (!opened) {
      var hintLinePos = _itLearnPosOf(["路線・駅で絞り込み", "路線・駅で絞り込みを開く"]);
      if (hintLinePos && _itAudit) _itStep("line_btn_hint", "screen=(" + hintLinePos.x + "," + hintLinePos.y + ") n=" + hintLinePos.n);
      return false;
    }

    var stNames = (stationNames || []).map(function (s) { return s.replace(/駅$/, "").trim(); }).filter(Boolean);
    var _abort = typeof onError === "function" ? onError : onDone;

    // ── ポーリングで近畿→大阪府→路線リスト描画を待つ（固定遅延→ポーリングに置換）──
    var _kinkiPolls = 0;
    function pollKinki() {
      if (clickNav("近畿")) { setTimeout(pollOsaka, _hd(100)); return; }
      if (++_kinkiPolls >= 25) {
        console.warn("[AX] selectItandiLines: 近畿タブ5s未発見 → 中断");
        if (_itAudit) _itAudit.click_fails.push({ what: "line_modal", text: "近畿" });
        _abort(); return;
      }
      setTimeout(pollKinki, _pd(200));
    }
    function pollOsaka() {
      var _p = 0;
      function _poll() {
        if (clickNav("大阪府")) { setTimeout(pollLineList, _hd(100)); return; }
        if (++_p >= 25) {
          console.warn("[AX] selectItandiLines: 大阪府タブ5s未発見 → 中断");
          if (_itAudit) _itAudit.click_fails.push({ what: "line_modal", text: "大阪府" });
          _abort(); return;
        }
        setTimeout(_poll, _pd(200));
      }
      _poll();
    }
    function pollLineList() {
      var _p = 0;
      function _poll() {
        // ダイアログ内のチェックボックスのみ対象（メインフォームの間取り等に誤反応しないため）
        var _dlg = document.querySelector('[role="dialog"]')
                || document.querySelector('[class*="Modal"]')
                || document.querySelector('[class*="modal"]');
        var root = _dlg || document;
        var hasLineLabels = [].slice.call(root.querySelectorAll("label")).some(function(l) {
          return l.querySelector("input[type='checkbox']") && isVis(l);
        });
        if (hasLineLabels && _dlg) {
          /**
           * 2026-11-11 竹内さん「itandi側ほかの部分リアプロと比べて人間の動きとして弱い部分見つけて改善する」:
           *   路線の一覧が出た直後に**目で探す間**を置く（人がどの路線か探す・最初だけ長め）。
           *   リアプロの駅の「最初に目で探す間（1.2〜3.4秒）」と同じ考え。
           */
          var H0 = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
          var firstLook = !_itLineLookSeen;
          _itLineLookSeen = true;
          var look = H0 && H0.logNormalDelay ? H0.logNormalDelay(firstLook ? 1900 : 900, 0.35) : 1900;
          var lo0 = firstLook ? 1200 : 500, hi0 = firstLook ? 3400 : 1600;
          if (look < lo0) look = lo0;
          if (look > hi0) look = hi0;
          console.log("[AX] ITANDI: 路線の一覧を目で探す間 " + Math.round(look) + "ms（" + (firstLook ? "最初" : "2回目以降") + "）");
          setTimeout(function () { startClickLines(_dlg); }, look);
          return;
        }
        if (hasLineLabels && !_dlg) {
          console.warn('[itandi] pollLineList: dialog not found, aborting');
          _abort(); return;
        }
        if (++_p >= 25) {
          console.warn("[AX] selectItandiLines: 路線リスト5s未描画 → 中断");
          if (_itAudit) _itAudit.click_fails.push({ what: "line_modal", text: "路線リスト" });
          _abort(); return;
        }
        setTimeout(_poll, _pd(200));
      }
      _poll();
    }
    // 駅ラベル検索（路線名への誤ヒット防止のため完全一致優先）
    // エイリアス全候補を試す（難波↔なんば 等の表記ゆれ対応）
    function tryClickStation(name, modalRoot) {
      var root = modalRoot
        || document.querySelector('[role="dialog"]')
        || document.querySelector('[class*="Modal"]')
        || document.querySelector('[class*="modal"]');
      if (!root) return false;
      var aliases = getStationAliases(name);
      for (var ai = 0; ai < aliases.length; ai++) {
        var nk = stationKeyIt(aliases[ai]);
        var lbl = [].slice.call(root.querySelectorAll("label")).find(function (l) {
          if (!l.querySelector("input[type='checkbox']") || !isVis(l)) return false;
          return stationKeyIt(l.textContent.trim()) === nk;
        });
        if (lbl) {
          smoothScrollTo(lbl);
          var inp = lbl.querySelector("input[type='checkbox']");
          if (!inp && lbl.htmlFor) inp = document.getElementById(lbl.htmlFor);
          // 2026-11-10 v2.6.0: 見えるカーソルで駅まで動いてから押す（人の目で追う形）
          _pointerMoveTo(inp || lbl).then(function () {
            var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
            if (P && P.tap) { try { P.tap(); } catch (_) {} }
            if (inp) { if (!inp.checked) _humanClick(inp, { forceUnchecked: true }); } else { _humanClick(lbl); }
          }, function () {
            if (inp) { if (!inp.checked) _humanClick(inp, { forceUnchecked: true }); } else { _humanClick(lbl); }
          });
          console.log("[AX] 駅クリック: " + name + (aliases[ai] !== name ? " (alias→" + aliases[ai] + ")" : ""));
          return true;
        }
      }
      return false;
    }

    function startClickLines(dlg) {
      var lineIdx = 0;
      var anyLineClicked = false;
      // ★ 修正: itandi BBは路線ごとに駅リストを切り替えるため、
      // 全路線クリック後まとめて選択しても最後の路線の駅しか選択できないバグを修正。
      // 路線ごとにクリック→1500ms待機→その路線の駅を選択 の順に処理する。
      var _selectedSt = new Set(); // 選択完了した駅の正規化名（重複クリック防止）
      // 駅リストと路線リストはどちらも checkbox 付き label。路線一覧が出た時点のラベル文言を路線として覚え、
      // 駅の全選択ではそれ以外（＝路線クリック後に出た駅）だけを押す。React の再描画でノードが替わっても文言で判定できる
      var _lineLabelTexts = {};
      [].slice.call(dlg.querySelectorAll("label")).forEach(function(l) {
        if (l.querySelector("input[type='checkbox']")) _lineLabelTexts[norm(l.textContent.replace(/\s+/g, ""))] = true;
      });
      var _allSelectedCount = 0;
      function selectAllStationsOfLine(done) {
        var root = document.querySelector('[role="dialog"]') || dlg;
        function stationLabels() {
          return [].slice.call(root.querySelectorAll("label")).filter(function(l) {
            if (!l.querySelector("input[type='checkbox']") || !isVis(l)) return false;
            var t = norm(l.textContent.replace(/\s+/g, ""));
            return t && !_lineLabelTexts[t] && !/線|電鉄|鉄道|モノレール/.test(t);
          });
        }
        var labels = stationLabels();
        if (!labels.length) { console.log("[AX] 電車1本: 駅リストなし（路線のみ選択）"); done(); return; }
        /**
         * 2026-11-11 竹内さん「2つともそろえる」:
         *   駅の一覧が出た直後に**最初だけ目で探す間**を置く（リアプロの 1.2〜3.4秒と同じ）。
         *   2本目以降の路線は要領が分かっているので短い（0.5〜1.6秒）。
         */
        var _HL = (typeof self !== "undefined" ? self : window).AxlxHumanWait;
        var _firstStLook = !_itStationLookSeen;
        _itStationLookSeen = true;
        var _stLook = _HL && _HL.logNormalDelay ? _HL.logNormalDelay(_firstStLook ? 1900 : 900, 0.35) : 1900;
        var _lo1 = _firstStLook ? 1200 : 500, _hi1 = _firstStLook ? 3400 : 1600;
        if (_stLook < _lo1) _stLook = _lo1;
        if (_stLook > _hi1) _stLook = _hi1;
        console.log("[AX] ITANDI: 駅の一覧を目で探す間 " + Math.round(_stLook) + "ms（" + (_firstStLook ? "最初" : "2本目以降") + "）");
        setTimeout(function () {
        // 「すべて選択」系があれば先に押し、残った未選択だけを1件ずつ押す（全選択後に個別を押してトグル解除しない）
        var allLbl = labels.find(function(l) { return /^(?:全て|すべて|全駅)(?:選択)?$|全選択/.test(norm(l.textContent.replace(/\s+/g, ""))); });
        var i = 0, list = [];
        function clickNext() {
          if (i >= list.length) {
            var checked = stationLabels().filter(function(l) { var inp = l.querySelector("input[type='checkbox']"); return inp && inp.checked; }).length;
            _allSelectedCount += checked;
            console.log("[AX] 電車1本: " + lineNames[lineIdx - 1] + " の駅 " + checked + "/" + stationLabels().length + " 選択");
            done(); return;
          }
          var inp = list[i++].querySelector("input[type='checkbox']");
          // 2026-11-10 v2.6.13 竹内さん「マウスが動く前に選択されてしまう場合がある。マウスが動いてそこから押す」:
          //   旧は 40〜100ms で次々押していた＝カーソルが着く前にチェックが入る（画面では一斉に付く）。
          //   新は **1駅ずつ「カーソルが着いて押す」のを待ち**、その後に人の間（420〜1100ms・たまに一息）を置く。
          var p = _humanClick(inp, { forceUnchecked: true });
          /**
           * 2026-11-11 竹内さん「この＋一息の考え方かなり重要。人間はその発想があるから。ほかでもちゃんと確認おねがい。リアプロもitandiも」:
           *   リアプロ（page-script の _stationBreath）と同じ2段にする:
           *   ・毎回 10% で「一覧を目で追う」一息 900〜2600ms（何駅目かは決めない＝等間隔にしない）
           *   ・さらに 3% で「少し手が止まる」2.6〜5.5秒（疲れ・考え込み）
           *   駅数が増えても一息の位置が偏らない。
           */
          var _nextGap = _itHumanRand(420, _itHumanRand(760, 1100));
          if (Math.random() < 0.10) _nextGap += 900 + Math.floor(Math.random() * 1700);
          if (Math.random() < 0.03) _nextGap += 2600 + Math.floor(Math.random() * 2900);
          var _fin = function () { setTimeout(clickNext, _nextGap); };
          if (p && typeof p.then === "function") { p.then(_fin, _fin); } else { _fin(); }
        }
        function collectAndClick() {
          list = stationLabels().filter(function(l) {
            var inp = l.querySelector("input[type='checkbox']");
            return l !== allLbl && inp && !inp.checked;
          });
          clickNext();
        }
        var allInp = allLbl && allLbl.querySelector("input[type='checkbox']");
        if (allInp && !allInp.checked) {
          // 2026-11-10 v2.6.13 竹内さん「マウスが動く前に選択されてしまう場合がある。マウスが動いてそこから押す」:
          //   「全域」を押した後 400ms で次の駅を押し始めていた＝カーソルが動いている途中でクリックしていた。
          //   ① カーソルが着いて押すまで**待つ**（_humanClick の Promise）② 実際にチェックが入るまで待つ（最大6秒）
          //   ③ その後に少し見る間を置いてから次の駅へ。
          var _pAll = _humanClick(allInp, { forceUnchecked: true });
          var _afterAll = function () {
            var _waitChecked = function (n) {
              // 2026-11-11 竹内さん「＋一息の考え方かなり重要」: 全選択が入った後も一息（人が「全部入ったか」を見る）
              if (allInp.checked || n >= 12) {
                var _breath = Math.random() < 0.10 ? 900 + Math.floor(Math.random() * 1700) : 0;
                setTimeout(collectAndClick, _hd(700) + _breath);
                return;
              }
              setTimeout(function () { _waitChecked(n + 1); }, _pd(500));
            };
            _waitChecked(0);
          };
          if (_pAll && typeof _pAll.then === "function") { _pAll.then(_afterAll, _afterAll); }
          else { _afterAll(); }
        }
        else collectAndClick();
        }, _stLook); // 駅の一覧を目で探す間
      }
      function clickNextLine() {
        if (lineIdx >= lineNames.length) {
          if (!anyLineClicked) {
            console.warn("[AX] selectItandiLines: 路線が1本も選択できなかった → 中断");
            _abort(); return;
          }
          // 全路線・駅の選択完了 → 確定
          var _missing = selectAllStations ? [] : stNames.filter(function(s) { return !_selectedSt.has(norm(s)); });
          if (selectAllStations) console.log("[AX] 電車1本: 沿線の駅を計" + _allSelectedCount + "駅選択");
          if (_missing.length) console.log("[AX] 選択できなかった駅: " + _missing.join(", "));
          // 検索の点検: 押せた駅・最後まで押せなかった駅（最後に試した路線・ラベル数・見本）
          if (_itAudit) {
            _itAudit.stations_ok = stNames.filter(function (s) { return _selectedSt.has(norm(s)); }).slice(0, 60);
            _missing.slice(0, 20).forEach(function (s) {
              var d = _itDiag[norm(s)] || {};
              _itAudit.stations_missing.push({ name: s, line: d.line || null, label_count: d.label_count != null ? d.label_count : null, sample: d.sample || [] });
            });
            _itStep("lines_done", "路線" + lineNames.length + "・駅 " + _itAudit.stations_ok.length + "/" + stNames.length);
          }
          setTimeout(function () {
            /**
             * 2026-11-11 竹内さん「押した後ボタンにマウス移動させて押していなかった」:
             *   旧は clickBtn("確定") を呼んで **1500ms 後に onDone**（＝押し終わるのを待っていない）。
             *   カーソルが着く前に次へ進むと、確定の画面で止まったまま次段が動く。
             *   新は押し終わるのを待ってから onDone（_humanClick の Promise を使う）。
             */
            var _c = clickBtnThen("確定");
            var _afterOk = function () { setTimeout(onDone, _sd(1500)); };
            if (_c && typeof _c.then === "function") { _c.then(_afterOk, _afterOk); }
            else { _afterOk(); }
          }, 600 + Math.floor(Math.random() * 300));
          return;
        }
        var clicked = clickLabel(lineNames[lineIdx], dlg);
        if (clicked) anyLineClicked = true;
        else {
          // 2026-11-10 v2.6.22 竹内さん「ここの部分ちゃんと読み取れるかちゃんと表示できるようにすればこんなミス起きなくなる」:
          //   路線が見つからなかった時は、**どんなラベルが画面にあったか**を必ず残す（点検が無い回でも console に出す）。
          //   これで「検索欄に『堺筋』と入れたのに押せない」のような時に、実際のラベルの文字が分かる。
          var _samples = _itLabelSample(dlg, 12);
          var _cnt = _itLabelCount(dlg);
          console.warn('[AX] 路線が見つからない: "' + lineNames[lineIdx] + '" / ラベル ' + _cnt + '個 / 見本: ' + (_samples || []).join(' | '));
          if (_itAudit) {
            _itAudit.lines_missing.push({ name: lineNames[lineIdx], label_count: _cnt, sample: _samples });
            _itStep("line_miss", String(lineNames[lineIdx]).slice(0, 30) + " / ラベル" + _cnt);
          }
        }
        lineIdx++;

        if (selectAllStations) {
          // 路線が見つからなかった時は駅リストが前の路線のままなので押さない
          if (!clicked) { setTimeout(clickNextLine, _hd(300)); return; }
          setTimeout(function() {
            selectAllStationsOfLine(function() { setTimeout(clickNextLine, 400 + Math.floor(Math.random() * 400)); });
          }, 900 + Math.floor(Math.random() * 600));
          return;
        }

        if (!stNames.length) {
          // 駅指定なし → 路線だけ選択して次へ
          setTimeout(clickNextLine, 600 + Math.floor(Math.random() * 400));
          return;
        }

        // 路線クリック後、人間らしいランダム待機（900〜2200ms）してから駅を選択
        setTimeout(function() {
          // 駅を1件ずつランダム遅延でクリック（一気押し防止）
          var _stIdx = 0;
          var _lineKey = lineNames[lineIdx - 1];
          function _stationCheckedOnLine(sn) {
            var root = document.querySelector('[role="dialog"]') || dlg;
            if (!root) return false;
            var wantKeys = getStationAliases(sn).map(function (a) { return stationKeyIt(a); });
            return [].slice.call(root.querySelectorAll("label")).some(function (l) {
              var inp = l.querySelector("input[type='checkbox']");
              if (!inp || !inp.checked || !isVis(l)) return false;
              return wantKeys.indexOf(stationKeyIt(l.textContent.trim())) >= 0;
            });
          }
          function clickNextStation() {
            if (_stIdx >= stNames.length) {
              setTimeout(clickNextLine, 500 + Math.floor(Math.random() * 700));
              return;
            }
            var sn = stNames[_stIdx++];
            var _clickedNow = false;
            if (_stationCheckedOnLine(sn)) {
              _selectedSt.add(norm(sn));
            } else if (tryClickStation(sn, dlg)) {
              _selectedSt.add(norm(sn));
              _clickedNow = true;
            } else {
              var _diagDlg = document.querySelector('[role="dialog"]') || dlg;
              var _diagLbls = [].slice.call(_diagDlg.querySelectorAll("label")).filter(function(l) { return l.querySelector("input[type='checkbox']"); });
              console.log("[AX] 駅未発見: " + sn + " | route=" + _lineKey + " | label数=" + _diagLbls.length + " | サンプル:", _diagLbls.slice(0,6).map(function(l){return '"'+l.textContent.replace(/\s+/g,'').slice(0,20)+'"';}).join(', '));
              _itDiag[norm(sn)] = { line: _lineKey, label_count: _diagLbls.length, sample: _diagLbls.slice(0, 6).map(function (l) { return l.textContent.replace(/\s+/g, "").slice(0, 20); }) };
            }
            // 実際に駅を押した時だけ 300〜800ms ランダム待機（人間らしい操作）。
            // 2026-09-14 竹内（SATOKO♪ 事例）「途中で止まって、また動き出す」: 旧は選択済みの駅・この路線に無い駅でも毎回 300〜800ms 待ち、
            //   路線ごとに全駅名を回すため「路線数×駅数×0.55秒」の空回り（何も押さない数十秒）で止まって見え、多い時は 150秒の見張りに掛かっていた。
            //   押していない時は待たずに次へ押す操作の間隔は変えない）
            // 2026-11-10 v2.5.97 竹内さん「20駅ごとにというかランダムに人間のように」:
            //   等間隔にしない。1駅ごとの間は 300〜800ms のまま、**毎回 10%** で「一覧を目で追う」一息 900〜2600ms・
            //   **3%** で「少し手が止まる」2.6〜5.5秒を足す（何駅目かは決めない）
            var _stWait = 0;
            if (_clickedNow) {
              _stWait = 300 + Math.floor(Math.random() * 500);
              if (Math.random() < 0.10) _stWait += 900 + Math.floor(Math.random() * 1700);
              if (Math.random() < 0.03) _stWait += 2600 + Math.floor(Math.random() * 2900);
            }
            setTimeout(clickNextStation, _stWait);
          }
          clickNextStation();
        }, 900 + Math.floor(Math.random() * 1300));
      }
      clickNextLine();
    }
    pollKinki();
    return true;
  }

  var STRUCTURE_MAP = {
    "木造": "wooden", "木造一部RC造": "wooden",
    "鉄骨造": "steel", "S造": "steel", "重量鉄骨造": "steel",
    "軽量鉄骨造": "lightweight_steel",
    "鉄筋コンクリート造": "rc", "RC": "rc", "RC造": "rc",
    "鉄骨鉄筋コンクリート造": "src", "SRC": "src", "SRC造": "src",
    "ブロック": "block",
    "鉄筋ブロック": "reinforcing_block",
    "PC": "pc", "PC造": "pc",
    "HPC": "hpc", "HPC造": "hpc",
    "ALC": "alc", "ALC造": "alc",
    "CFT": "cft", "CFT造": "cft",
  };
  // DBキー → itandi BB サイドバーのラベルテキスト（IDセレクタ失敗時のフォールバック用）
  var STRUCTURE_LABEL_MAP = {
    "鉄骨鉄筋コンクリート造": "SRC",
    "鉄筋コンクリート造": "RC",
    "鉄骨造": "鉄骨造",
    "軽量鉄骨造": "軽量鉄骨造",
    "木造": "木造",
    "ブロック": "ブロック",
    "鉄筋ブロック": "鉄筋ブロック",
    "PC": "PC", "PC造": "PC",
    "HPC": "HPC", "HPC造": "HPC",
    "ALC": "ALC", "ALC造": "ALC",
    "CFT": "CFT", "CFT造": "CFT",
    "S造": "鉄骨造", "重量鉄骨造": "鉄骨造",
    "SRC": "SRC", "SRC造": "SRC",
    "RC": "RC", "RC造": "RC",
  };

  var VALID_LAYOUTS = ["1R","1K","1DK","1LDK","2K","2DK","2LDK","3K","3DK","3LDK","4K","4DK","4LDK","5K_OVER"];

  // モーダル完了後に入力する条件（専有面積・築年数・間取り・構造・ペット・駅徒歩）
  function fillRemainingFields(cond) {
    var _typePromises = [];
    var _q = (typeof _itSerialType === "function") ? _itSerialType : function (f) { return f(); };
    // 専有面積（フィールド名はfloor_area_amount:gteq / lteq）
    if (cond.area_min) {
      var areaMinEl = document.querySelector('input[name="floor_area_amount:gteq"]');
      if (areaMinEl) _typePromises.push(_q(function () { return _itTypeIntoHuman(areaMinEl, cond.area_min); }));
    }
    if (cond.area_max) {
      var areaMaxEl = document.querySelector('input[name="floor_area_amount:lteq"]');
      if (areaMaxEl) _typePromises.push(_q(function () { return _itTypeIntoHuman(areaMaxEl, cond.area_max); }));
    }
    if (cond.walk_minutes) {
      var walkEl = document.querySelector('input[name="station_walk_minutes:lteq"]');
      if (walkEl) _typePromises.push(_q(function () { return _itTypeIntoHuman(walkEl, cond.walk_minutes); }));
    }
    if (cond.building_age) {
      var ageEl = document.querySelector('input[name="building_age:lteq"]');
      if (ageEl) _typePromises.push(_q(function () { return _itTypeIntoHuman(ageEl, cond.building_age); }));
    }
    if (cond.floor_plan) {
      var FLOOR_RANK_IT = ["1R","1K","1DK","1LDK","2K","2DK","2LDK","3K","3DK","3LDK","4K","4DK","4LDK","5K_OVER"];
      var FLOOR_TEXT_IT = {
        "1R":"1R","ワンルーム":"1R","1K":"1K","1DK":"1DK","1LDK":"1LDK",
        "2K":"2K","2DK":"2DK","2LDK":"2LDK",
        "3K":"3K","3DK":"3DK","3LDK":"3LDK",
        "4K":"4K","4DK":"4DK","4LDK":"4LDK",
        "5K以上":"5K_OVER","5K":"5K_OVER","5K_OVER":"5K_OVER"
      };
      // SLDKはitandiに存在しないため代替間取りIDへ展開
      // 1SLDK → 1LDK + 2DK + 2LDK
      var SLDK_SUBSTITUTE_IT = {
        "1SLDK":["1LDK","2DK","2LDK"],
        "2SLDK":["2LDK","3DK","3LDK"],
        "3SLDK":["3LDK","4DK","4LDK"]
      };
      var SLDK_UPPER_IT = {
        "1SLDK":"2LDK","2SLDK":"3LDK","3SLDK":"4LDK"
      };
      // ID直接選択が失敗した場合（itandi BBがDOM更新でIDを変えた等）にラベルテキストで探すフォールバック
      function tickFloor(id) {
        var el = document.querySelector('input[name="room_layout:in"][id="' + id + '"]');
        if (!el) {
          var labelText = id === "5K_OVER" ? "5K以上" : id;
          var lbl = [].slice.call(document.querySelectorAll("label")).find(function(l) {
            var t = l.textContent.trim().replace(/\s+/g, "");
            return (t === labelText || t === id) && isVis(l);
          });
          if (lbl) {
            el = lbl.querySelector("input[type='checkbox']");
            if (!el && lbl.htmlFor) el = document.getElementById(lbl.htmlFor);
          }
          if (!el) { console.warn("[AX] 間取りCB未発見: " + id); return; }
          console.log("[AX] 間取りCB labelフォールバック成功: " + id);
        }
        tick(el);
      }
      // 短縮表記を正規化: "1L以上" → "1LDK以上"、"2L〜3L" → "2LDK〜3LDK"
      var fpStr = cond.floor_plan.trim().replace(/(\d)L(?!\w)/g, '$1LDK');
      var ijouMatch  = fpStr.match(/^(.+?)以上$/);
      var rangeMatch = fpStr.match(/^(.+?)[～〜](.+?)$/);
      if (ijouMatch) {
        var baseKey = FLOOR_TEXT_IT[ijouMatch[1].trim()] || ijouMatch[1].trim();
        var baseIdx = FLOOR_RANK_IT.indexOf(baseKey);
        // v2.5.82 竹内「1LDK以上…1LDKから2LDKで調べる」: 一つ上の大きさまで（floor-ijou.js・manifest の MAIN の段で先に読む）
        var _FI = (typeof AxlxFloorIjou !== "undefined" ? AxlxFloorIjou : null);
        var _rg = _FI ? _FI.ijouRange(FLOOR_RANK_IT, ijouMatch[1].trim(), function (k) { return FLOOR_TEXT_IT[k] || null; }) : null;
        if (baseIdx >= 0) {
          // 2026-11-10 v2.6.6 竹内さん「ほかの部分もちゃんとランダムで選択できるように」:
          //   間取りを小さい方から順に必ず同じ順で入れていた → **毎回シャッフル**（選ぶ集合は変えない）
          var _ids = [];
          for (var ri = baseIdx; ri < (_rg ? _rg[1] + 1 : FLOOR_RANK_IT.length); ri++) _ids.push(FLOOR_RANK_IT[ri]);
          _shuffle(_ids).forEach(function (k) { tickFloor(k); });
        }
      } else if (rangeMatch) {
        // 「1DK～1LDK」→ 1DKから1LDKまでの範囲を全選択
        var fromRaw = rangeMatch[1].trim();
        var toRaw   = rangeMatch[2].trim();
        if (SLDK_SUBSTITUTE_IT[fromRaw]) {
          // 1SLDK〜2LDK → 1LDK + 2DK + 2LDK（順番は毎回ちがう）
          var _subs = SLDK_SUBSTITUTE_IT[fromRaw].slice();
          _subs.sort(function () { return 0.5 - Math.random(); });
          _subs.forEach(function (id) { tickFloor(id); });
          // toFloorが展開上限より上なら残り範囲も追加
          var upperKey = SLDK_UPPER_IT[fromRaw];
          var upperIdx = FLOOR_RANK_IT.indexOf(upperKey);
          var toIdx = FLOOR_RANK_IT.indexOf(FLOOR_TEXT_IT[toRaw] || toRaw);
          if (upperIdx >= 0 && toIdx > upperIdx) {
            var _rest = [];
            for (var ri = upperIdx + 1; ri <= toIdx; ri++) _rest.push(FLOOR_RANK_IT[ri]);
            _rest.sort(function () { return 0.5 - Math.random(); });
            _rest.forEach(function (k) { tickFloor(k); });
          }
        } else {
          var fromKey = FLOOR_TEXT_IT[fromRaw] || fromRaw;
          var toKey   = FLOOR_TEXT_IT[toRaw]   || toRaw;
          var fromIdx = FLOOR_RANK_IT.indexOf(fromKey);
          var toIdx   = FLOOR_RANK_IT.indexOf(toKey);
          if (fromIdx < 0 || toIdx < 0) {
            console.warn("[AX] itandi rangeMatch: unknown floor plan, skipping", fromKey, toKey);
          } else {
            if (fromIdx > toIdx) { var tmp = fromIdx; fromIdx = toIdx; toIdx = tmp; }
            /**
             * 2026-11-11 竹内さん「ほかに機械的な部分あるか？」:
             *   旧は必ず「1K→1DK→1LDK」の上から順。人が選ぶ時は気になった所から。
             *   選ぶ集合は変えず**順番だけ**毎回ちがう（リアプロの _toggleCheckboxes と同じ考え）。
             */
            var _range = [];
            for (var ri = fromIdx; ri <= toIdx; ri++) _range.push(FLOOR_RANK_IT[ri]);
            _range.sort(function (a, b) { return (0.5 - Math.random()); });
            _range.forEach(function (k) { tickFloor(k); });
          }
        }
      } else {
        // もしくは・または等の接続詞でも分割し、修飾語付き文字列からも間取りを抽出
        var itFloorKeys = Object.keys(FLOOR_TEXT_IT).sort(function(a,b){ return b.length - a.length; });
        function extractFloorIT(token) {
          if (SLDK_SUBSTITUTE_IT[token]) {
            SLDK_SUBSTITUTE_IT[token].forEach(function(id) { tickFloor(id); });
            return null;
          }
          if (FLOOR_TEXT_IT[token]) return FLOOR_TEXT_IT[token];
          for (var ki = 0; ki < itFloorKeys.length; ki++) {
            if (token.indexOf(itFloorKeys[ki]) >= 0) return FLOOR_TEXT_IT[itFloorKeys[ki]];
          }
          return null;
        }
        fpStr.split(/[・,、\/\.\s]+|もしくは|または|もしくわ|あるいは/).forEach(function (plan) {
          plan = plan.trim();
          var id = extractFloorIT(plan);
          if (id && VALID_LAYOUTS.indexOf(id) !== -1) {
            tickFloor(id);
          }
        });
      }
    }
    // 広げて検索：LDK選択済みの場合、同室数DKも追加チェック
    if (cond.is_wide) {
      ["1LDK","2LDK","3LDK","4LDK"].forEach(function(ldk) {
        var ldkEl = document.querySelector('input[name="room_layout:in"][id="' + ldk + '"]');
        if (ldkEl && ldkEl.checked) {
          var dk = ldk.replace("LDK", "DK");
          var dkEl = document.querySelector('input[name="room_layout:in"][id="' + dk + '"]');
          if (dkEl && !dkEl.checked) tick(dkEl);
        }
      });
    }
    if (cond.structure_types && cond.structure_types.length) {
      cond.structure_types.forEach(function (s) {
        var v = STRUCTURE_MAP[s];
        // ① IDセレクタで直接チェック（最安定）
        var el = v ? document.querySelector('input[name="structure_type:in"][id="' + v + '"]') : null;
        if (el) { tick(el); return; }
        // ② ラベルテキストでフォールバック（itandi BB サイドバー上の表示名で探す）
        var labelText = STRUCTURE_LABEL_MAP[s] || s;
        if (clickLabel(labelText)) {
          console.log("[AX] 構造チェック(label):", labelText);
          return;
        }
        // ③ 元のキー名でも試す
        if (labelText !== s) clickLabel(s);
      });
    }
    if (cond.pet_ok) {
      var petEl = document.querySelector('input[name="option_id:all_in"][id="22010"]');
      function tryTickPet() {
        if (petEl) { tick(petEl); return true; }
        // isVis不要で直接探す（セクション折り畳み中でも対応）
        var lbl = [].slice.call(document.querySelectorAll("label")).find(function(l) {
          return l.textContent.trim() === "ペット相談";
        });
        if (!lbl) return false;
        var inp = lbl.querySelector("input[type='checkbox']");
        if (inp) { if (!inp.checked) _humanClick(inp, { forceUnchecked: true }); } else _humanClick(lbl);
        console.log("[AX] ペット相談チェック完了");
        return true;
      }
      if (!tryTickPet()) {
        // セクションが折り畳まれている → 「入居条件（その他）」を展開して再試行
        var sectionToggle = [].slice.call(document.querySelectorAll("button,[role='button'],div,li")).find(function(el) {
          return el.textContent.includes("入居条件") && el.textContent.includes("その他") && isVis(el);
        });
        if (sectionToggle) {
          _humanClick(sectionToggle);
          setTimeout(function() {
            petEl = document.querySelector('input[name="option_id:all_in"][id="22010"]');
            if (!tryTickPet()) clickLabel("ペット相談");
          }, _sd(700)); // 0.70〜0.95秒。検索を押す待ち（1.0〜1.35秒）より必ず先に終わる（前後が入れ替わらない）
        } else {
          clickLabel("ペット相談");
        }
      }
    }
    if (cond.preferences && /バス.*トイレ別|トイレ別|バストイレ別/i.test(cond.preferences)) {
      var bathEl = document.querySelector('input[name="option_id:all_in"][id="11010"]');
      if (bathEl) tick(bathEl); else clickLabel("バス・トイレ別");
    }
    // 敷金・礼金なし
    if (cond.shikirei_free || cond.prefer_no_shikirei) {
      var skiLabel = [].slice.call(document.querySelectorAll('label')).find(function(l) {
        var t = l.textContent.replace(/[\s　]/g, '');
        return t === '敷金・礼金なし' || t === '敷金礼金なし' || t === '敷礼なし';
      });
      if (skiLabel) {
        var skiInp = skiLabel.querySelector('input[type="checkbox"]');
        if (skiInp && !skiInp.checked) _humanClick(skiInp, { forceUnchecked: true });
        else if (!skiInp) _humanClick(skiLabel);
        console.log('[AX] 敷金・礼金なし チェック完了(itandi)');
      }
    }
    return _typePromises.length ? Promise.all(_typePromises) : Promise.resolve([]);
  }

  // v2.5.45「条件削除」を押す。確かめの窓（window.confirm）が出る作りでもページが止まらないように、押す間だけ「はい」で答える。
  //   画面の中の確かめ（role=dialog に 削除する/OK/はい）が出たら人と同じくそれを押す（出なければ何もしない）
  function _itClickReset(btn) {
    var _oc = window.confirm;
    try { window.confirm = function () { _itStep("reset_confirm", "confirm"); return true; }; _humanClick(btn); }
    finally { window.confirm = _oc; }
    setTimeout(function () {
      try {
        var dlg = document.querySelector("[role=\"dialog\"]");
        if (!dlg || !isVis(dlg) || dlg.querySelector("input[name=\"regionName\"]")) return;
        var ok = [].slice.call(dlg.querySelectorAll("button")).filter(isVis).find(function (b) { return /^(削除する|削除|OK|はい|実行)$/.test(norm(b.textContent)); });
        if (ok) { _humanClick(ok); _itStep("reset_confirm", norm(ok.textContent).slice(0, 10)); }
      } catch (e) {}
    }, _hd(350));
  }

  // v2.5.45 検索のボタンを押してよいか（件数の数え直しを待つ）。done(null)＝押してよい／done({code, ja})＝押さない
  function _itSearchBtn() {
    var n = norm("検索");
    var btns = [].slice.call(document.querySelectorAll("button")).filter(isVis);
    return btns.find(function (b) { return norm(b.textContent) === n; }) || btns.find(function (b) { return norm(b.textContent).includes(n) && !/条件|保存/.test(b.textContent); }) || null;
  }
  function _itBlockTexts() {
    // 画面の赤い文（検索のボタンの近くの「正しく入力されていない…」「賃料（上限）は5桁以内…」「該当物件数が多すぎます…」）
    var out = [];
    try {
      [].slice.call(document.querySelectorAll("p, span, div, li")).forEach(function (el) {
        if (out.length >= 8 || el.children.length > 2) return;
        var t = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (!t || t.length > 120) return;
        if (/正しく入力されていない|で入力して下さい|で入力してください|桁以内|該当物件数が多すぎ|件以内になるように/.test(t) && isVis(el) && out.indexOf(t) < 0) out.push(t);
      });
    } catch (e) {}
    return out;
  }
  function _itSearchState() {
    var b = _itSearchBtn();
    return { found: !!b, disabled: !!(b && (b.disabled || b.getAttribute("aria-disabled") === "true")), texts: _itBlockTexts(), btn: b };
  }
  function _itWaitSearchReady(done) {
    var FG = _itFG();
    if (!FG) { done(null, _itSearchBtn()); return; }
    var until = Date.now() + FG.SEARCH_READY_WAIT_MS;
    (function look() {
      var st = _itSearchState();
      var why = FG.searchBlock(st);
      if (!why) { done(null, st.btn); return; }
      if (Date.now() >= until) { done(why, st.btn, st.texts); return; }
      setTimeout(look, _pd(700));
    })();
  }

  // ── v2.5.46 前のお客様の条件を1つずつ外す（ボタンに頼らない）──
  // 2026-09-30 竹内「（ITANDI に）消去ボタンは無いので、リアプロのように、一度入っているのを全部抜いて、新しいお客さんに切り替わるたびにお客さんの条件入れたら出来る」
  //   v2.5.45 は「条件削除」のボタンを探して押す形だった（無ければ前の所在地・駅のチップが積み上がる）。
  //   ここでは ①所在地・路線/駅のチップ（見出しと「〜で絞り込み」のボタンの間）を1つずつ×で外す ②打つ欄（家賃・面積・駅徒歩・築年数ほか）を空に
  //   ③間取り・構造・設備・敷金/礼金なしのチェックを外す → 読み戻して空になったことを確かめてから入れる。空にならない欄があれば
  //   その欄の名前を付けて失敗（AXLX_RESET_FAILED）＝このお客様の ITANDI は飛ばす（前の条件が混ざった検索をしない）。
  //   チップの DOM は画面の文字（extension_snapshots）でしか確かめられていない → 外せなかった時は部品の形（tag・class）を点検の reset.hint に残す
  function _itFormRoot() {
    var r = document.querySelector('input[name="rent:lteq"]');
    return (r && r.closest && r.closest("form")) || null;
  }
  function _itInDialog(el) { return !!(el && el.closest && el.closest('[role="dialog"]')); }
  function _itVisAny(el) { try { var r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0; } catch (e) { return false; } }
  function _itFilterBtn(rowDef) {
    var names = rowDef.buttons.map(norm);
    return [].slice.call(document.querySelectorAll("button, [role='button']")).filter(function (b) { return isVis(b) && !_itInDialog(b); })
      .find(function (b) { return names.indexOf(norm(b.textContent)) >= 0; }) || null;
  }
  // 「所在地」「路線・駅」の行: ボタンから上へ、見出しの文字で始まる一番近い入れ物（他の行の絞り込みボタン・家賃の欄を含む所まで上がらない）
  function _itFilterRow(rowDef) {
    var FG = _itFG();
    var btn = _itFilterBtn(rowDef);
    if (!btn) return null;
    var others = FG.FILTER_ROWS.filter(function (r) { return r.key !== rowDef.key; });
    var sq = function (x) { return String(x || "").replace(/[\s　]+/g, ""); };
    var lab = sq(rowDef.label), bt = sq(btn.textContent);
    var el = btn.parentElement;
    for (var i = 0; el && i < 8; i++, el = el.parentElement) {
      if (el.querySelector('input[name="rent:lteq"]')) break;
      var hasOther = others.some(function (o) { var ob = _itFilterBtn(o); return ob && el.contains(ob); });
      if (hasOther) break;
      // 見出しで始まり、ボタンの前に何かある（ボタンだけの入れ物「所在地で絞り込み」も「所在地」で始まるので、それは行にしない）
      var tx = sq(el.textContent);
      if (tx.indexOf(lab) === 0 && tx.indexOf(bt) > 0) return { row: el, btn: btn };
    }
    // 行が決まらない時は読めない扱い（上の大きな入れ物を行にすると、他の欄の見出しをチップと取り違えて毎回「消せない」になる）
    return null;
  }
  // 行の中のチップの文字（ボタンの中の文字は除く）。返り値 [{ name, node }]
  function _itChipNodes(rowDef, found) {
    var FG = _itFG();
    var f = found || _itFilterRow(rowDef);
    if (!f) return null;
    var nodes = [];
    try {
      var w = document.createTreeWalker(f.row, NodeFilter.SHOW_TEXT, null);
      var n;
      while ((n = w.nextNode())) {
        if (f.btn.contains(n)) continue;
        var t = (n.nodeValue || "").trim();
        if (!t) continue;
        var pe = n.parentElement;
        if (pe && !_itVisAny(pe)) continue;
        nodes.push({ text: t, node: n });
      }
    } catch (e) { return null; }
    var names = FG.chipNames(nodes.map(function (x) { return x.text; }), rowDef.key);
    return names.map(function (nm) {
      var hit = nodes.find(function (x) { return x.text.replace(/[\s　]+/g, "").normalize("NFKC") === nm; });
      return { name: nm, node: hit ? hit.node : null };
    });
  }
  // 1つのチップの「外す」部品（×・削除のアイコン）。チップの入れ物は名前を1つだけ含む所まで
  function _itChipDeleteCtl(chip, row, filterBtn) {
    var FG = _itFG();
    if (!chip.node || !chip.node.parentElement) return null;
    var el = chip.node.parentElement;
    for (var up = 0; el && el !== row && up < 4; up++, el = el.parentElement) {
      if (el.contains(filterBtn)) break;
      var cands = [].slice.call(el.querySelectorAll("button, [role='button'], svg, [aria-label], [title], [class*='elete'], [class*='emove'], [class*='lose'], [class*='lear'], [class*='ancel']"));
      var ctl = cands.find(function (d) {
        if (d.contains(chip.node) || d === filterBtn || d.contains(filterBtn) || !_itVisAny(d)) return false;
        return FG.isDeleteControl({ tag: d.tagName, text: d.textContent, aria: d.getAttribute("aria-label"), title: d.getAttribute("title"), cls: String(d.getAttribute("class") || ""), role: d.getAttribute("role") });
      });
      if (ctl) return ctl;
    }
    // 外す部品が無い時: チップそのものがボタン（押すと外れる作り）ならそれ
    var b = chip.node.parentElement.closest ? chip.node.parentElement.closest("button, [role='button']") : null;
    if (b && b !== filterBtn && row.contains(b) && !b.contains(filterBtn)) return b;
    return null;
  }
  // 部品の形（外せなかった時の手掛かり・名前は入れない）
  function _itDomHint(chip) {
    var out = [];
    try {
      var el = chip && chip.node ? chip.node.parentElement : null;
      for (var i = 0; el && i < 4; i++, el = el.parentElement) {
        out.push(String(el.tagName).toLowerCase() + (el.getAttribute("class") ? "." + String(el.getAttribute("class")).trim().split(/\s+/).slice(0, 3).join(".") : "") + (el.getAttribute("role") ? "[role=" + el.getAttribute("role") + "]" : "") + "(" + el.children.length + ")");
      }
    } catch (e) {}
    return out.join(" < ").slice(0, 240);
  }
  // 人が押した形（svg は click() が無い＝ MouseEvent を送る）
  function _itPress(el) {
    ["mousedown", "mouseup", "click"].forEach(function (t) {
      try { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); } catch (e) {}
    });
  }
  // 押した後に確かめの窓（削除しますか）が出たら「はい」側・絞り込みの窓が開いたら閉じる（Escape は使わない）
  function _itAfterPress() {
    try {
      var dlg = document.querySelector('[role="dialog"]');
      if (!dlg || !isVis(dlg)) return;
      var ok = [].slice.call(dlg.querySelectorAll("button")).filter(isVis).find(function (b) { return /^(削除する|削除|OK|はい|実行)$/.test(norm(b.textContent)); });
      if (ok) { _humanClick(ok); return; }
      var cl = dlg.querySelector('button[aria-label="閉じる"], button[aria-label="close"], button[aria-label="Close"]');
      if (cl) _humanClick(cl);
    } catch (e) {}
  }
  // 読み戻し（純関数 leftovers に渡す形）
  function _itReadResetState() {
    var FG = _itFG();
    var root = _itFormRoot();
    var st = { chips: {}, texts: [], checks: [], unreadable: [] };
    FG.FILTER_ROWS.forEach(function (r) {
      var cs = _itChipNodes(r);
      if (cs === null) { st.unreadable.push(r.key); st.chips[r.key] = []; }
      else st.chips[r.key] = cs.map(function (c) { return c.name; });
    });
    var seen = [];
    FG.CLEAR_TEXT_FIELDS.forEach(function (d) {
      var el = (root || document).querySelector('input[name="' + d.name + '"]');
      if (el) { seen.push(el); st.texts.push({ name: d.name, value: el.value }); }
    });
    // フォームの中のその他の打つ欄（物件名・部屋番号・管理会社など・並びと更新日は除く）
    if (root) {
      [].slice.call(root.querySelectorAll("input[name]")).forEach(function (el) {
        var ty = String(el.type || "text").toLowerCase();
        if (["text", "search", "number", "tel", ""].indexOf(ty) < 0 || seen.indexOf(el) >= 0 || _itInDialog(el)) return;
        if (FG.keepTextName(el.name)) return;
        st.texts.push({ name: el.name, value: el.value });
      });
    }
    FG.CLEAR_CHECK_NAMES.forEach(function (d) {
      [].slice.call((root || document).querySelectorAll('input[type="checkbox"][name="' + d.name + '"]:checked')).forEach(function (inp) {
        if (_itInDialog(inp)) return;
        var lbl = inp.closest ? inp.closest("label") : null;
        st.checks.push({ name: d.name, label: lbl ? lbl.textContent.replace(/\s+/g, "").slice(0, 20) : String(inp.id || inp.value || ""), el: inp });
      });
    });
    [].slice.call((root || document).querySelectorAll("label")).forEach(function (l) {
      var t = (l.textContent || "").replace(/[\s　]/g, "");
      if (FG.CLEAR_CHECK_LABELS.indexOf(t) < 0 || _itInDialog(l)) return;
      var inp = l.querySelector('input[type="checkbox"]') || (l.htmlFor ? document.getElementById(l.htmlFor) : null);
      if (inp && inp.checked) st.checks.push({ name: "", label: t, el: inp });
    });
    return st;
  }
  function _itPlainState(st) {
    return { chips: st.chips, texts: st.texts.map(function (t) { return { name: t.name, value: t.value }; }), checks: st.checks.map(function (c) { return { name: c.name, label: c.label }; }) };
  }
  // 1つずつ外す（人の間を空けて順に）。done() は全部の操作が終わった後に1回
  function _itClearOnce(done, ops) {
    var FG = _itFG();
    var root = _itFormRoot();
    var queue = [];
    var st = _itReadResetState();
    // ① 打つ欄を空に
    st.texts.forEach(function (t) {
      if (FG.isEmptyValue(t.value) || FG.keepTextName(t.name)) return;
      queue.push(function () {
        var el = (root || document).querySelector('input[name="' + t.name + '"]');
        if (el && !FG.isEmptyValue(el.value)) { setReactVal(el, ""); _itLeave(el); ops.push("text:" + t.name); }
      });
    });
    // ② チェックを外す（label の中の input を押す＝React に届く）
    st.checks.forEach(function (c) {
      queue.push(function () { if (c.el && c.el.checked) { _humanClick(c.el); ops.push("check:" + (c.name || c.label)); } });
    });
    // ③ チップを1つずつ外す（外すたびに並びが変わるので、押す時に読み直して先頭を外す）
    FG.FILTER_ROWS.forEach(function (r) {
      var n = (st.chips[r.key] || []).length;
      for (var i = 0; i < n; i++) {
        queue.push(function () {
          var f = _itFilterRow(r);
          var cs = f ? _itChipNodes(r, f) : null;
          if (!cs || !cs.length) return;
          for (var k = 0; k < cs.length; k++) {
            var ctl = _itChipDeleteCtl(cs[k], f.row, f.btn);
            if (ctl) { _itPress(ctl); ops.push("chip:" + r.key); setTimeout(_itAfterPress, _hd(250)); return; }
          }
          ops.push("chip_no_ctl:" + r.key);
        });
      }
    });
    var i = 0;
    (function next() {
      if (i >= queue.length) { done(queue.length); return; }
      try { queue[i++](); } catch (e) { ops.push("err:" + String((e && e.message) || e).slice(0, 40)); }
      setTimeout(next, _hd(FG.RESET_STEP_MS));
    })();
  }
  // done({ ok, summary, hint, error })
  function _itResetForm(done) {
    var FG = _itFG();
    if (!FG || !FG.leftovers) { done({ ok: true, summary: null, skipped: "module_missing" }); return; }
    var ops = [];
    var before;
    try { before = _itPlainState(_itReadResetState()); }
    catch (e0) { done({ ok: false, summary: null, error: "読み戻しで例外: " + String((e0 && e0.message) || e0).slice(0, 80) }); return; }
    var t0 = Date.now();
    // 「条件削除」等のボタンがあれば先に押す（無い画面が普通・押しても下の手順で必ず確かめる）
    var startDelay = 0;
    var rb = [].slice.call(document.querySelectorAll("button")).find(function (b) { return FG.isResetLabel(b.textContent) && isVis(b) && !_itInDialog(b); });
    if (rb) { _itClickReset(rb); ops.push("reset_btn:" + rb.textContent.trim().slice(0, 10)); startDelay = _sd(900); if (_itAudit) _itAudit.reset_btn = rb.textContent.trim().slice(0, 20); }
    var pass = 0;
    function verify() { try {
      var afterSt = _itReadResetState();
      var after = _itPlainState(afterSt);
      var summary = FG.resetSummary(before, after);
      var left = summary.leftover;
      if (left.length && pass < 2) { run(); return; } // もう1回だけ（外すと並びが変わる・遅れて描き直す画面）
      summary.ops = ops.length;
      summary.ms = Date.now() - t0;
      if (afterSt.unreadable.length) summary.unreadable = afterSt.unreadable;
      var hint = null;
      if (left.length) {
        hint = {};
        FG.FILTER_ROWS.forEach(function (r) { var cs = _itChipNodes(r); if (cs && cs.length) hint[r.key] = _itDomHint(cs[0]); });
        hint.ops = ops.slice(-12);
      }
      done({ ok: !left.length, summary: summary, hint: hint });
    } catch (e) { done({ ok: false, summary: null, error: "外した後の読み戻しで例外: " + String((e && e.message) || e).slice(0, 80) }); } }
    function run() {
      pass++;
      try { _itClearOnce(function (n) { setTimeout(verify, n ? _sd(600) : 0); }, ops); }
      catch (e1) { done({ ok: false, summary: null, error: "外す途中で例外: " + String((e1 && e1.message) || e1).slice(0, 80) }); }
    }
    setTimeout(function () { try { run(); } catch (e) { done({ ok: false, summary: null, error: String((e && e.message) || e).slice(0, 100) }); } }, startDelay);
  }
  // 入れた後のチップ（このお客様の条件だけか）
  function _itAfterFillChips(cond, hasArea, hasLines, wardNames) {
    var FG = _itFG();
    if (!FG || !FG.foreignChips) return null;
    var st = _itReadResetState();
    var stations = [];
    (cond.station_names || []).forEach(function (s) { getStationAliases(String(s).replace(/駅$/, "")).forEach(function (a) { stations.push(a); }); });
    var chk = FG.foreignChips(st.chips, { mode: hasArea ? "area" : hasLines ? "station" : "none", wards: wardNames, stations: stations, selectAll: !!cond.select_all_line_stations });
    return { wards: (st.chips.wards || []).slice(0, 30), stations: (st.chips.stations || []).slice(0, 60), foreign: chk.foreign, unmatched_stations: chk.unmatched_stations };
  }

  // 2026-10-01 案内モード（<html data-axlx-guide> が "0" 以外）の間は拡張が入力も検索もしない（page-script.js の _guideOn と同じ）
  function _guideOn() { return document.documentElement.getAttribute("data-axlx-guide") !== "0"; }

  // 2026-09-18 竹内（一括検索の混線）: 直前に受け取った「誰の自動入力か」。fill が開始時に取り込む
  var _pendingFillCid = null;
  var _lastFillReq = null; // v2.5.45 直前の自動入力の依頼 { key, at }（同じ依頼の2回目を動かさない）

  function fill(cond) {
    // ウォッチドッグ: フリーズ/例外時にbackground.jsを解放
    // ★ 2026-11-18: background.js の FILL_DONE_TIMEOUT_MS.itandi（1800000=30分）に合わせ、旧240秒(4分)で自爆しないようにする。
    // 2026-09-18 竹内（一括検索の混線）: この入力を始めた時の顧客 ID を fill-done にそのまま載せて返す
    var _fillCid = _pendingFillCid;
    // 検索の点検: popup が載せた run_id（無ければ local_it_* を振って点検段を残す）
    _itAuditReset(cond && cond._audit_run_id, _fillCid);
    var _myRunId = _itRunId;
    _itStep("page_ver", _AXLX_ITANDI_PAGE_VER);
    _itStep("fill_start", cond && cond.area_mode);
    try { document.documentElement.setAttribute("data-axlx-it-fill-running", "1"); } catch (_) {}
    // v2.5.45: 時間切れ・失敗で返した後は、この回の続き（遅れて動くタイマー）が検索を押さない（次のお客様の入力と重ねない）
    var _dead = false;
    var _watchdog = setTimeout(function () {
      console.warn("[AX] watchdog: 1800s timeout — fill-done強制送信");
      _dead = true;
      try { document.documentElement.removeAttribute("data-axlx-it-fill-running"); } catch (_) {}
      // skip: 検索を押していない → background はこのサイトを飛ばす（押していない検索の結果を待たない）
      var wmsg = { from: "aixlinx-fill-done", error: "watchdog-timeout", skip: true };
      if (_fillCid) wmsg.customerId = _fillCid;
      if (_myRunId && _myRunId === _itRunId) { wmsg.runId = _myRunId; _itStep("watchdog", "1800秒"); wmsg.audit = _itPack(); }
      window.postMessage(wmsg, "*");
    }, 1800000);
    function _safeDone(errMsg) {
      if (_dead) return; // 時間切れで返した後・もう返した後は2回目を送らない
      _dead = true;
      clearTimeout(_watchdog);
      try { document.documentElement.removeAttribute("data-axlx-it-fill-running"); } catch (_) {}
      var msg = { from: "aixlinx-fill-done" };
      if (_fillCid) msg.customerId = _fillCid;
      // v2.5.45: ここで返す失敗はどれも検索を押す前（所在地・路線・更新日・例外・押せない検索）→ skip（そのサイトを飛ばす）
      if (errMsg) { msg.error = errMsg; msg.skip = true; }
      if (_myRunId && _myRunId === _itRunId) { msg.runId = _myRunId; if (errMsg) _itStep("done_error", errMsg); msg.audit = _itPack(); }
      window.postMessage(msg, "*");
    }

    // 非ブロッキング警告トースト（alert()はJS実行を止めるため自動モードで使用禁止）
    function showItandiWarnToast(msg) {
      console.log('[AX] ' + msg);
      var t = document.createElement('div');
      t.textContent = '[AX] ' + msg;
      t.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;'
        + 'background:#c0392b;color:#fff;padding:10px 18px;border-radius:6px;font-size:13px;'
        + 'max-width:80vw;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.4);';
      document.body.appendChild(t);
      setTimeout(function() { if (t.parentNode) t.parentNode.removeChild(t); }, 5000);
    }

    // ★ 2026-11-27: ITANDI でも入力開始前に最新手順書・位置の反映関所を完了させてから前客クリア→入力に進む
    function _startItandiResetAndFill() {
      if (_dead) return;
      _itAuditPlaybookSeen();
      _itStep("reset_start", null);
      _itResetForm(function (res) {
        if (_dead) return;
        if (_itAudit) {
          _itAudit.reset = res && res.summary ? { cleared: res.summary.cleared, leftover: res.summary.leftover, ops: res.summary.ops, ms: res.summary.ms } : null;
          if (_itAudit.reset && res.summary.unreadable) _itAudit.reset.unreadable = res.summary.unreadable;
          if (_itAudit.reset && res.summary.leftover_other && res.summary.leftover_other.length) _itAudit.reset.leftover_other = res.summary.leftover_other;
          if (_itAudit.reset && res.hint) _itAudit.reset.hint = res.hint;
        }
        if (!res || !res.ok) {
          var _rf = (res && res.summary && _itFG().resetFailText(res.summary)) || ("前の条件を消せない: " + ((res && res.error) || "理由不明"));
          if (_itAudit) _itAudit.reset_fail = _rf;
          _itStep("reset_fail", (res && res.summary ? res.summary.leftover.join(",") : (res && res.error) || "").slice(0, 100));
          console.warn("[AX] itandi " + _rf + "（このお客様の ITANDI は検索しない）", res && res.hint);
          showItandiWarnToast(_rf);
          _safeDone("AXLX_RESET_FAILED: " + _rf.replace(/^前の条件を消せない: /, ""));
          return;
        }
        _itStep("reset", res.summary ? "外した " + res.summary.cleared.length + "欄・" + res.summary.ops + "操作" : "module_missing");
        console.log("[AX] itandi 前の条件を外した", res.summary ? res.summary.cleared : "(form-guard なし)");
        setTimeout(_afterReset, _hd(300));
      });
    }
    _itEnsureLearnReflectedForFill().then(_startItandiResetAndFill, _startItandiResetAndFill);

    function _afterReset() { try {

    // 未登録地名の警告（NEIGHBORHOOD_WARD_MAPに未登録のトークンをコンソールに表示）
    if (cond.unknown_tokens && cond.unknown_tokens.length) {
      console.log("[AX] ⚠️ 未登録地名（スキップ）: " + cond.unknown_tokens.join(", "));
      console.log("[AX] → popup.js の NEIGHBORHOOD_WARD_MAP に追加が必要です");
    }

    // ── area_mode: webappトグル/ポップアップの明示指定が絶対ルール（自動判定より優先）──
    if (cond.area_mode === "ward") {
      cond.itandi_lines  = [];
      cond.station_names = null;
    } else if (cond.area_mode === "station") {
      cond.ward_name     = null;
      cond.ward_names    = null;
      cond.ward_town_map = null;
    }
    console.log("[AX] 場所モード判定(itandi)", {
      area_mode: cond.area_mode, wards: cond.ward_names || cond.ward_name,
      lines: cond.itandi_lines, stations: cond.station_names });

    // reclassifyLineTokens: station_namesに路線名が混入している場合はitandi_linesへ移動
    (function reclassifyLineTokens() {
      if (!cond.station_names || !cond.station_names.length) return;
      var remaining = [];
      cond.station_names.forEach(function(tok) {
        if (tok.length >= 3 && /線$/.test(tok)) {
          if (!cond.itandi_lines) cond.itandi_lines = [];
          if (cond.itandi_lines.indexOf(tok) === -1) {
            cond.itandi_lines.push(tok);
            console.log('[AX] reclassify: station_names → itandi_lines:', tok);
          }
        } else {
          remaining.push(tok);
        }
      });
      cond.station_names = remaining;
    })();

    /**
     * 2026-11-11 竹内さん「地域や駅の部分最初だけ間隔かかるなど。人間ならどこに間隔あいてどこはすぐに決めれるか。そのバランスもちゃんと考える」:
     *   ITANDI も同じく、**空のフォームの前に座った人はまず全体を見て、どこから手を付けるか決める**。
     *   最初の1回だけ 1.8〜5.5秒（中央値2.8秒）待ってから入力を始める。2人目以降は 0.7〜2.2秒。
     *   ⚠ リアプロ（page-script.js の _waitThinkThenFill）と同じ考え・同じ形。
     */
    (function _waitThinkThenFill(next) {
      var H = self.AxlxHumanWait;
      var first = !_itFillSessionSeen;
      _itFillSessionSeen = true;
      var ms = H && H.logNormalDelay ? H.logNormalDelay(first ? 2800 : 1300, 0.35) : 2800;
      var lo = first ? 1800 : 700, hi = first ? 5500 : 2200;
      if (ms < lo) ms = lo;
      if (ms > hi) ms = hi;
      if (Math.random() < 0.08) ms += 700 + Math.floor(Math.random() * 1300);
      console.log("[AX] ITANDI: どこから手を付けるか考える間 " + (ms / 1000).toFixed(1) + "秒（" + (first ? "最初" : "2回目以降") + "）");
      setTimeout(next, ms);
    })(function () {

    // ── STEP 1: 賃料（最初に入力・直列入力でフォーカス衝突防止）────────────────
    var _rentTypePs = [];
    var _rq = (typeof _itSerialType === "function") ? _itSerialType : function (f) { return f(); };
    if (cond.rent_max) {
      var rentVal = cond.rent_max > 1000 ? cond.rent_max / 10000 : cond.rent_max;
      // v2.5.45: ITANDI は「5桁以内」。84,999円→「8.4999」は弾かれて検索のボタンが押せなくなる → 5文字以内（8.499）に切り下げ
      if (_itFG()) { var _rt = _itFG().rentText(cond.rent_max, "max"); if (_rt) rentVal = _rt; }
      var rentEl = document.querySelector('input[name="rent:lteq"]');
      if (rentEl) _rentTypePs.push(_rq(function () { return _itTypeIntoHuman(rentEl, rentVal); }));
    }
    // 賃料下限（一時調整 v2.5.6）: 面積と同じ命名規則 name:gteq。欄が無ければ何もしない
    if (cond.rent_min) {
      var rentMinVal = cond.rent_min > 1000 ? cond.rent_min / 10000 : cond.rent_min;
      if (_itFG()) { var _rtm = _itFG().rentText(cond.rent_min, "min"); if (_rtm) rentMinVal = _rtm; }
      var rentMinEl = document.querySelector('input[name="rent:gteq"]');
      if (rentMinEl) { _rentTypePs.push(_rq(function () { return _itTypeIntoHuman(rentMinEl, rentMinVal); })); console.log('[AX] itandi 賃料下限:', rentMinVal + '万'); }
      else console.warn('[AX] itandi 賃料下限の欄(rent:gteq)が見つかりません');
    }
    tick(document.querySelector('input[name="totalRentCheck"]'));

    // ── STEP 2 & 3: 所在地 or 路線・駅モーダル → 完了後に残り条件 → 検索 ──
    var wardNames = cond.ward_names && cond.ward_names.length ? cond.ward_names : (cond.ward_name ? [cond.ward_name] : []);
    var hasArea  = wardNames.length > 0;
    var hasLines = !!(cond.itandi_lines && cond.itandi_lines.length);
    if (_itAudit) { _itAudit.area_path = hasArea ? "area" : hasLines ? "station" : "none"; _itStep("location", _itAudit.area_path); }

    var _waitRentDone = _rentTypePs.length ? Promise.all(_rentTypePs) : Promise.resolve([]);
    _waitRentDone.then(function () { if (_dead) return; setTimeout(function () {
      if (_dead) return;

      function afterModal() {
        // 間取り input が現れるまで最大3秒ポーリング（固定500ms待機ではReact再レンダリングが保証されない）
        var _afterModalPolled = 0;
        var _afterModalPoll = setInterval(function() {
          _afterModalPolled += 100;
          var layoutInput = document.querySelector("input[name='room_layout:in']") ||
                            document.querySelector("input[name*='layout']");
          if (layoutInput || _afterModalPolled >= 3000) {
            clearInterval(_afterModalPoll);
            if (_dead) return;
            _itFillUpdateDays(cond, function (udOk, udErr) {
            if (_dead) return;
            if (!udOk) { showItandiWarnToast(udErr); _safeDone(udErr); return; }
            var _remFieldsP = Promise.resolve([]);
            try { _remFieldsP = Promise.resolve(fillRemainingFields(cond) || []); }
            catch (errR) { console.error("[AX] 残りの条件の入力で例外", errR); _safeDone("fill-exception(remaining): " + String((errR && errR.message) || errR).slice(0, 100)); return; }
            _remFieldsP.then(function () {
            if (_dead) return;
            setTimeout(function () { try {
              if (_dead) return;
              // 2026-11-10: 検索条件のチェックは1件ずつ（人の間）入れるので、押し終わるのを待ってから検索を押す
              _whenTickIdle(function () { try {
              // v2.5.45: 押す前にボタンと画面の赤い文を見る（押せない disabled のボタンを click() しても「押せた」になり、一覧は前のお客様の結果のまま5分待っていた）
              _itWaitSearchReady(function (why, btn, texts) { try {
                if (_dead) return;
                // 検索の点検: 押す直前のフォームを読み戻す・検索ボタンが押せたか
                if (_itAudit) _itAudit.form = _itReadForm();
                // v2.5.46 入れた後のチップ（このお客様の条件だけか・前の区・駅が混ざっていないか）を点検に残す。
                //   外した後に空を確かめているので、混ざるのは入れる途中の誤り（別の区を押した等）だけ → 検索は止めず札（reset_fail）にする
                if (_itAudit) { try {
                  var _ac = _itAfterFillChips(cond, hasArea, hasLines, wardNames);
                  if (_ac) {
                    _itAudit.reset = _itAudit.reset || {};
                    _itAudit.reset.after = _ac;
                    if (_ac.foreign.length) { _itAudit.reset_fail = ("入れた後に前の条件が混ざっている: " + _ac.foreign.slice(0, 6).join("・")).slice(0, 160); _itStep("reset_mixed", _ac.foreign.slice(0, 4).join(",")); }
                  }
                } catch (eAc) {} }
                if (why) {
                  if (_itAudit) { _itAudit.search_clicked = false; _itAudit.search_blocked = { code: why.code, texts: (texts || []).slice(0, 4) }; }
                  _itStep("search_blocked", why.code);
                  console.warn("[AX] itandi 検索を押さない: " + why.ja, texts || []);
                  _safeDone("AXLX_SEARCH_BLOCKED: " + why.ja);
                  return;
                }
                // 2026-10-01 入力の途中で案内モードに切り替わった時も、検索は押さない（押すのはスタッフ）
                if (_guideOn()) { _itStep("guide_mode", "検索はスタッフ"); _safeDone("AXLX_SEARCH_BLOCKED: guide-mode: 検索はスタッフが押す"); return; }
                var _searched = false;
                /**
                 * 2026-11-11 竹内さん「一連のうごきからちゃんと一息の部分入るようになっているか」:
                 *   検索を押す前に、人が最後に条件を見直す間を入れる（10%で900〜2600ms・3%で2.6〜5.5秒）。
                 *   押すのは今まで通り（人のクリックの形）。
                 */
                var _preSearchBreath = 0;
                if (Math.random() < 0.10) _preSearchBreath = 900 + Math.floor(Math.random() * 1700);
                else if (Math.random() < 0.03) _preSearchBreath = 2600 + Math.floor(Math.random() * 2900);
                if (_preSearchBreath > 0) console.log("[AX] ITANDI: 検索の前に一息 " + Math.round(_preSearchBreath / 1000) + "秒");
                setTimeout(function () {
                  if (_dead) return;
                  /**
                   * 2026-11-11 竹内さん「押した後検索ボタンにマウス移動させて押していなかった」:
                   *   旧は _humanClick(btn) を呼んだ **500ms 後に完了**としていた。
                   *   _humanClick は「カーソルが着いてから押す」ので、移動に 400ms〜1秒かかると
                   *   **押す前に完了の合図が出る**（画面では検索ボタンに触れていないのに終わる）。
                   *   新はカーソルが着いて押し終わるまで待つ（_humanClick の Promise を返す）。
                   */
                  var _pressP;
                  if (btn) { _pressP = _humanClick(btn, { learnNames: ["検索", "検索する", "この条件で検索"] }); _searched = true; }
                  else {
                    var _sBtn = _findBtn("検索");
                    if (_sBtn) { _pressP = _humanClick(_sBtn, { learnNames: ["検索", "検索する", "この条件で検索"] }); _searched = true; }
                    else { _searched = false; _pressP = Promise.resolve(false); }
                  }
                  if (_itAudit) {
                    _itAudit.search_clicked = !!_searched;
                    if (_searched) _itStep("search_press", "検索");
                    if (!_searched) _itAudit.click_fails.push({ what: "search", text: "検索", sample: [].slice.call(document.querySelectorAll("button")).filter(isVis).map(function (b) { return b.textContent.trim().slice(0, 20); }).slice(0, 8) });
                  }
                  if (!_searched) { _safeDone("AXLX_SEARCH_BLOCKED: 検索のボタンが見つからない"); return; }
                  var _afterPress = function () {
                    setTimeout(function () { _safeDone(); }, 500);
                  };
                  if (_pressP && typeof _pressP.then === "function") { _pressP.then(_afterPress, _afterPress); }
                  else { _afterPress(); }
                }, _preSearchBreath);
              } catch (errS) { _safeDone("fill-exception(search): " + String((errS && errS.message) || errS).slice(0, 100)); } });
              } catch (errW) { _safeDone("fill-exception(search): " + String((errW && errW.message) || errW).slice(0, 100)); } }); // _whenTickIdle
            } catch (errT) { _safeDone("fill-exception(search): " + String((errT && errT.message) || errT).slice(0, 100)); } }, _sd(1000)); // 検索ボタンを押すまで: 1.0〜1.35秒（ペットの欄を開く待ち 0.70〜0.95秒より必ず後）
            }); // _remFieldsP
            }); // _itFillUpdateDays
          }
        }, 100);
      }

      if (hasArea) {
        var opened = selectItandiArea(wardNames, cond.ward_town_map || null, cond.town_area || null, afterModal);
        if (!opened) {
          var _hintA = _itLearnPosOf(["所在地で絞り込み", "所在地で絞り込みを開く"]);
          if (_hintA) _itStep("area_btn_hint", "screen=(" + _hintA.x + "," + _hintA.y + ") n=" + _hintA.n);
          var _errA = '所在地で絞り込みボタンが見つかりませんでした';
          console.warn('[AX] ' + _errA);
          showItandiWarnToast(_errA);
          _safeDone(_errA);
        }

      } else if (hasLines) {
        var stNames = cond.station_names || (cond.station_name ? [cond.station_name] : []);
        var opened = selectItandiLines(cond.itandi_lines, stNames, afterModal, function() {
          console.warn('[AX] 路線選択失敗 → fill-done(error)');
          _safeDone('itandi路線選択失敗');
        }, !!cond.select_all_line_stations);
        if (!opened) {
          var _errL = '路線・駅で絞り込みボタンが見つかりませんでした';
          console.warn('[AX] ' + _errL);
          showItandiWarnToast(_errL);
          _safeDone(_errL);
        }

      } else {
        var _errE = '所在地または路線・駅の情報がありません';
        console.warn('[AX] ' + _errE);
        showItandiWarnToast(_errE);
        _safeDone(_errE);
      }

    }, _hd(800)); }); // _waitRentDone end
    }); // 考える間（_waitThinkThenFill）end

    } catch(err) {
      console.error('[AX] fill exception', err);
      _safeDone('fill-exception: ' + String(err));
    }
    } // _afterReset（v2.5.46: 前の条件を外して確かめた後）
  }

  window.addEventListener("message", function (e) {
    if (!e.data || e.data.from !== "axlx-itandi-fill-exec") return;
    // v2.5.45: 同じ依頼が2回届く（popup の iframe が background の tabs.sendMessage と underbar の中継の両方で switch-customer を受け、
    //   自動入力を2回押す）→ 同じフォームを2本の入力が同時に触っていた（点検の段 location・lines_done・update_days が毎回2つ・fill-done も2回）。
    //   同じ条件が8秒以内にもう一度来たら2回目は動かさない（誰の分かの ID だけ受け取る）
    var FG = _itFG();
    var _key = FG ? FG.fillKey(e.data.conditions) : null;
    var _now = Date.now();
    if (FG && FG.isDuplicateFill(_lastFillReq, _key, _now)) {
      if (!_pendingFillCid && e.data.customerId) _pendingFillCid = e.data.customerId;
      console.log("[AX] itandi 同じ自動入力の2回目は動かさない（" + (_now - _lastFillReq.at) + "ms 後）");
      _itStep("dup_fill", (_now - _lastFillReq.at) + "ms");
      return;
    }
    _lastFillReq = { key: _key, at: _now };
    // 2026-12-28 申し送り■17①: DB の読み替えの表を重ねる（案内・自動の両方で同じ表を使う）
    try { _axApplyStationAliasesIt(e.data.conditions && e.data.conditions._station_aliases); } catch (_) {}
    // 2026-09-18: 誰の入力かを覚えてから実行する（fill が fill-done に載せて返す）
    _pendingFillCid = e.data.customerId || null;
    // 2026-10-01 竹内「ITANDIも画面表示光らせるようにする。検索の画面の入力は手動でそれ以外は今まで通りに」:
    //   案内モード（itandi-guide.js が <html data-axlx-guide="1"> を付ける・既定オン）の時は入力しない・押さない・前の条件も外さない。
    //   案内（光らせてスタッフが入れる）に条件を渡し、待っている側には「検索を押していない」（skip）で完了を返す
    //   （一括の流れが5分待たない・itandi-bulk-dl が自動の送信を始めない＝skip の回は armed にしない）。
    //   既定は案内（印が付く前に依頼が届いても自動で入れない＝安全側）。OFF の印（"0"）が付いている時だけ今まで通り入力する
    if (_guideOn()) {
      var _gCid = e.data.customerId || null;
      var _gCond = e.data.conditions || {};
      _itAuditReset(_gCond._audit_run_id, _gCid);
      _itStep("page_ver", _AXLX_ITANDI_PAGE_VER);
      _itEnsureLearnReflectedForFill({ maxWaitMs: 2500 }).then(function () {
        _itAuditPlaybookSeen();
        _itStep("guide_mode", "案内モード（手動入力）");
        window.postMessage({ from: "axlx-itandi-guide-start", conditions: _gCond, customerId: _gCid }, "*");
        var _gDone = { from: "aixlinx-fill-done", error: "guide-mode: 案内モードのため拡張は入力していません（スタッフが入力して検索）", skip: true };
        if (_gCid) _gDone.customerId = _gCid;
        if (_itRunId) { _gDone.runId = _itRunId; _gDone.audit = _itPack(); }
        window.postMessage(_gDone, "*");
      }, function () {
        _itAuditPlaybookSeen();
        _itStep("guide_mode", "案内モード（手動入力）");
        window.postMessage({ from: "axlx-itandi-guide-start", conditions: _gCond, customerId: _gCid }, "*");
        var _gDone = { from: "aixlinx-fill-done", error: "guide-mode: 案内モードのため拡張は入力していません（スタッフが入力して検索）", skip: true };
        if (_gCid) _gDone.customerId = _gCid;
        if (_itRunId) { _gDone.runId = _itRunId; _gDone.audit = _itPack(); }
        window.postMessage(_gDone, "*");
      });
      return;
    }
    fill(e.data.conditions);
  });
})();
