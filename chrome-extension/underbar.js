"use strict";

// リアプロページにAIXLINX フローティングパネルを注入
// 展開状態・位置・サイズをlocalStorageで保持（全タブ共有・ブラウザ再起動後も保持）
(function () {
  /**
   * ★ 2.8.365: factsheet 直開き（正しくないアクセス）から一覧へ戻す。
   *   機械的 click で一覧タブが資料ページへ遷移したときの安全網。人手で資料を開いた場合は触らない
   *   （本文に「正しくないアクセス」がある時だけ戻す＝正規の PDF 表示は別経路）。
   */
  (function _bounceBadFactsheet() {
    try {
      var u = String(location.href || "");
      if (!/\/common\/factsheet\.php/i.test(u)) return;
      var bounce = function () {
        try {
          var body = String((document.body && document.body.innerText) || "").slice(0, 400);
          if (!/正しくないアクセス/.test(body)) return;
          console.warn("[AXLX] factsheet 正しくないアクセス → 一覧へ戻す");
          try {
            chrome.runtime.sendMessage({ type: "axlx-audit-step", k: "factsheet_bad_access_bounce", d: u.slice(0, 80) }, function () { void chrome.runtime.lastError; });
          } catch (_) {}
          if (history.length > 1) history.back();
          else location.href = "https://www.realnetpro.com/main.php";
        } catch (_) {}
      };
      if (document.body) setTimeout(bounce, 400);
      else document.addEventListener("DOMContentLoaded", function () { setTimeout(bounce, 400); });
    } catch (_) {}
  })();
  /**
   * ★ 2.8.254: 既に wrap があるのに display:none（並べ替え tuck の残骸等）なら戻して終了。
   *   旧は early return だけで、消えたまま永久に復活しなかった。
   */
  (function _healExistingWrap() {
    try {
      var w = document.getElementById("aixlinx-float-wrap");
      if (!w) return;
      if (w.getAttribute("data-axlx-sort-prev-display") != null) {
        var prev = w.getAttribute("data-axlx-sort-prev-display");
        w.style.setProperty("display", prev === "none" || prev === "" ? "flex" : (prev || "flex"), "important");
        w.removeAttribute("data-axlx-sort-prev-display");
      }
      var cs = window.getComputedStyle ? window.getComputedStyle(w) : null;
      var hidden = (w.style.display === "none") || (cs && cs.display === "none");
      if (hidden && w.getAttribute("data-axlx-user-mini") !== "1") {
        w.style.setProperty("display", "flex", "important");
      }
      /**
       * ★ 2.8.258: 既存 wrap でも右ドックから離れていたら右へ戻す。
       *   旧は early return で位置スナップが一度しか走らず、中央に残ったまま
       *   「右ドックが消えた／物件送るが隠れる」状態が続いた。
       */
      if (!window.location.hostname.includes("reins.jp") && w.getAttribute("data-axlx-user-mini") !== "1") {
        var ww = window.innerWidth || 1200;
        var dockX = Math.max(10, ww - Math.max(420, parseInt(w.style.width, 10) || 660) - 20);
        var curX = parseInt(w.style.left, 10);
        if (!Number.isFinite(curX)) curX = w.getBoundingClientRect().left;
        if (Math.abs(curX - dockX) > 120 || curX < ww * 0.35) {
          w.style.setProperty("left", dockX + "px", "important");
        }
        // ★ 2.8.260: 既存 wrap の z-index も下げて物件送る枠を上に（旧 MAX のまま残る衝突）
        try {
          var zs = window.getComputedStyle ? window.getComputedStyle(w).zIndex : "";
          if (String(zs) === "2147483647" || String(w.style.zIndex) === "2147483647") {
            w.style.setProperty("z-index", "2147483645", "important");
          }
        } catch (_) {}
      }
    } catch (_) {}
  })();
  if (document.getElementById("aixlinx-float-wrap")) return;
  /** ★ 2.8.378 ⑦-3: 重さの A/B 用。ページの localStorage に axlx_ab_overlays_off="1" がある時だけ帯を出さない（既定は出す） */
  try { if (localStorage.getItem("axlx_ab_overlays_off") === "1") return; } catch (_) {}

  // 2026-09-27 竹内「全て時間ランダムに」: 画面が落ち着くのを待つ固定の秒数（元より短くしない）。human-wait.js は manifest で先に読む。読めない時は元の値
  function _sd(ms) { var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait; return H ? H.settleDelay(ms) : ms; }

  const MINI    = 100;
  const DRAG_H  = 28;
  /**
   * 2026-11-12 竹内さん「拡張ツールたまにちいさくなって中の画面がかなり小さくなり、お客さんリスト確認できない時がある」:
   *   ⚠ 旧の最小は **300×340**。区切りのドラッグでここまで小さくでき、しかも**幅が保存されて**
   *     次のページでも小さいまま開いていた（＝お客さんリストが読めない）。
   *   → **お客さんリストが読める大きさ**を下限にする（幅 420・高さ 480）。
   *     画面が小さい PC でも入るよう、下限は画面の高さからも計算する（下の clampHeight）。
   */
  const MIN_W   = 420;
  const MIN_H   = 480;
  const INIT_W  = 660;
  const BOTTOM_GAP = 60; // 展開時に画面下端から確保する余白（リサイズハンドルが触れる）
  const SK      = "aixlinx_state";
  // localStorageを使って全タブ・ページ遷移・ブラウザ再起動をまたいで状態を保持
  // sessionStorageは新しいタブごとにリセットされるため毎回ミニ表示になってしまう
  const STORE = (() => { try { return localStorage; } catch { return sessionStorage; } })();

  const isReins = window.location.hostname.includes("reins.jp");

  // ── 前回状態を復元 ────────────────────────────────────────────────
  let saved = {};
  try { saved = JSON.parse(STORE.getItem(SK) || "{}"); } catch {}

  // デフォルト初期位置：レインズは中央寄り / リアプロは右寄り
  function _defaultDockX(w) {
    var ww = Number(w) || window.innerWidth || 1200;
    return isReins
      ? Math.max(10, Math.round((ww - INIT_W) / 2))
      : Math.max(10, ww - INIT_W - 20);
  }
  const DEFAULT_X = _defaultDockX(window.innerWidth);
  const DEFAULT_Y = 80;
  let posX   = saved.posX   ?? DEFAULT_X;
  let posY   = saved.posY   ?? DEFAULT_Y;
  /**
   * ★ 2.8.251 竹内さん「右側にあった拡張ツールの画面が消えている」:
   *   保存位置が左へ寄りすぎ／画面外だと、右ドックが消えたように見える（一覧を覆う小窓だけ残る）。
   *   リアプロは右端ドックが正本。左半分に居る・右端が見切れている保存値は右へ戻す。
   */
  (function _snapDockRightIfLost() {
    if (isReins) return;
    try {
      var ww = window.innerWidth || 1200;
      var dock = _defaultDockX(ww);
      var tooLeft = Number(posX) < Math.round(ww * 0.35);
      // ★ 2.8.254: 右端ドックから 120px 以上離れていれば「消えた／中央に被さった」とみなして戻す
      var farFromDock = Math.abs(Number(posX) - dock) > 120;
      var offRight = Number(posX) + Math.max(MIN_W, Number(saved.panelW) || INIT_W) > ww + 40;
      var offScreen = Number(posX) < -20 || Number(posX) > ww - 80;
      if (tooLeft || farFromDock || offRight || offScreen || saved.posX == null) {
        posX = dock;
        if (Number(posY) < 0 || Number(posY) > (window.innerHeight || 800)) posY = DEFAULT_Y;
      }
    } catch (_) {
      posX = DEFAULT_X;
    }
  })();
  /**
   * 2026-11-12 竹内さん「たまにちいさくなって中の画面がかなり小さくなり、お客さんリスト確認できない時がある」:
   *   ⚠ 旧は保存された幅を**そのまま**使っていた。前回ドラッグで小さくした幅（300px など）が
   *     次のページ・次の日でも復元され、**お客さんリストが読めないまま**開いていた。
   *   → 保存値が小さすぎる時は**読める幅（MIN_W）に戻す**。大きすぎる時も画面に収める。
   */
  let panelW = Math.max(MIN_W, Math.min(Number(saved.panelW) || INIT_W, Math.round(window.innerWidth * 0.9)));
  // 初期高さ：毎回ビューポートから算出（保存値は使わない）
  const INIT_H = Math.min(680, window.innerHeight - posY - BOTTOM_GAP - DRAG_H);
  let panelH = INIT_H;
  let expanded = false; // 視覚的サイズは後でiframe.loadで確定

  /**
   * 2026-11-13 竹内さん「拡張ツールひらいたら開きっぱなしで大丈夫」:
   *   人が決めた状態（`saved.expanded`）を**そのまま復元**する。
   *   記録が無い時だけ開く。⚠ 旧は「常に開く」だったので、縮めても次の読み直しで開いてしまっていた
   *   （＝開いたり閉じたりして「勝手に閉じる」ように見えた原因の1つ）。
   */
  const wasExpanded = (typeof saved.expanded === "boolean") ? saved.expanded : true;

  function persist() {
    try {
      STORE.setItem(SK, JSON.stringify({
        expanded,
        posX:   parseInt(wrap.style.left) || posX,
        posY:   parseInt(wrap.style.top)  || posY,
        // 2026-11-12 竹内さん「たまにちいさくなってお客さんリストが見えない」:
        //   小さすぎる幅は**保存しない**（次のページで小さいまま開くのを防ぐ）
        panelW: Math.max(MIN_W, panelW),
        // panelH は保存しない：小窓化で縮小した値が固定化されるのを防ぐ
        // 毎回 INIT_H（画面サイズ基準）で開く
      }));
    } catch {}
  }

  // ── wrap ─────────────────────────────────────────────────────────
  const wrap = document.createElement("div");
  wrap.id = "aixlinx-float-wrap";
  Object.assign(wrap.style, {
    boxShadow:     "0 4px 28px rgba(0,0,0,0.32)",
    borderRadius:  "14px",
    overflow:      "hidden",
    display:       "flex",
    flexDirection: "column",
    transition:    "width 0.22s ease, height 0.22s ease",
    background:    "#fff",
  });
  // ページCSSに上書きされないよう !important で固定
  wrap.style.setProperty("position", "fixed", "important");
  wrap.style.setProperty("top",      posY + "px", "important");
  wrap.style.setProperty("left",     posX + "px", "important");
  wrap.style.setProperty("width",    MINI + "px", "important");
  wrap.style.setProperty("height",   MINI + "px", "important");
  /**
   * ★ 2.8.260: お客様パネルは 2147483645。物件送る枠(#axlx-bar)を上(…647)に出し、
   *   右ドックに完全に隠れないようにする（旧は wrap が MAX で bar が常に下）。
   */
  wrap.style.setProperty("z-index",  "2147483645", "important");

  // ── ドラッグバー（展開時）─────────────────────────────────────────
  const dragBar = document.createElement("div");
  Object.assign(dragBar.style, {
    width:          "100%",
    height:         DRAG_H + "px",
    flexShrink:     "0",
    background:     "linear-gradient(135deg, #0a1628, #1565C0)",
    cursor:         "grab",
    display:        "none",
    alignItems:     "center",
    justifyContent: "center",
    userSelect:     "none",
  });
  dragBar.title = "ドラッグして移動 / ダブルクリックでサイズリセット";
  dragBar.innerHTML = `<svg width="36" height="10" viewBox="0 0 36 10">
    <circle cx="6"  cy="3" r="2.2" fill="rgba(255,255,255,0.38)"/>
    <circle cx="18" cy="3" r="2.2" fill="rgba(255,255,255,0.38)"/>
    <circle cx="30" cy="3" r="2.2" fill="rgba(255,255,255,0.38)"/>
    <circle cx="6"  cy="7" r="2.2" fill="rgba(255,255,255,0.38)"/>
    <circle cx="18" cy="7" r="2.2" fill="rgba(255,255,255,0.38)"/>
    <circle cx="30" cy="7" r="2.2" fill="rgba(255,255,255,0.38)"/>
  </svg>`;

  // ── iframe（遅延作成）─────────────────────────────────────────────
  // 多数のタブが開かれてもメモリを圧迫しないよう、初めて展開するまでiframeを作らない
  let iframe = null;
  let pendingExpand = false;
  /**
   * 2026-11-13: 展開待ちの期限（タイマー）。**先に宣言**しておく
   *   （末尾の `_decideOnStart()` が初期化より先に走ると「未初期化」で落ちるため）。
   */
  let _pendingTimer = null;

  function _showReloadBanner(why) {
    try {
      if (document.getElementById("axlx-reload-banner")) return;
      var b = document.createElement("div");
      b.id = "axlx-reload-banner";
      b.style.cssText = "position:fixed;top:10px;right:12px;z-index:2147483647;background:#b91c1c;color:#fff;padding:10px 14px;border-radius:8px;font-size:12px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.35);display:flex;align-items:center;gap:10px;cursor:pointer;font-family:sans-serif;";
      b.innerHTML = '<span>🔄 拡張機能が更新されました。最新を反映するにはこのページを再読み込みしてください' + (why ? ' (' + String(why).slice(0, 24) + ')' : '') + '</span><button type="button" style="background:#fff;color:#b91c1c;border:none;border-radius:5px;padding:4px 10px;font-weight:700;cursor:pointer;">再読み込み</button>';
      b.addEventListener("click", function () { try { location.reload(); } catch (_) {} });
      if (document.body) document.body.appendChild(b);
    } catch (_) {}
  }

  function ensureIframe() {
    if (iframe) return iframe;
    // 拡張コンテキスト無効（extension reload後）のとき getURL が throw する → null 返却＋目立つ再読み込みバナー表示
    let popupUrl;
    try { popupUrl = chrome.runtime.getURL("popup.html"); } catch (_e) {
      wrap.title = "🔄 ページをリロードしてパネルを復活";
      _showReloadBanner("拡張更新検知");
      return null;
    }
    /**
     * 2026-11-22: 旧は起動時に「次の collapse を1回無視」していた。
     *   popup は起動時に collapse を送らなくなったのに、人が ∨ を押した**1回目**だけ無視されていた
     *   （「押しても折りたたまれない」）。起動時の無視は不要なので付けない。
     */
    iframe = document.createElement("iframe");
    iframe.src = popupUrl;
    Object.assign(iframe.style, {
      flex:       "1",
      width:      "100%",
      border:     "none",
      display:    "block",
      minHeight:  "0",
      visibility: "hidden", // setSize(true)で表示。ミニ時にcompositing layerが突き抜けるのを防止
    });
    iframe.addEventListener("load", () => {
      /**
       * 2026-11-13: 読み込みが終わったら、待っていたら必ず開く。
       *   ⚠ 旧は `setSize(true)` と postMessage をここで直接していた。今は `_openNow` に1本化
       *     （サイズ・見える状態・中身への合図を、どこから呼んでも同じにする）。
       */
      if (pendingExpand) {
        setTimeout(() => {
          try { _openNow(iframe); } catch (_) {}
        }, 80);
      }
    });
    // resizeHandleの前に挿入
    wrap.insertBefore(iframe, resizeHandle);
    return iframe;
  }

  /**
   * 2026-11-13 竹内さん「ボタンを開いた状態から閉じた状態にするときに白くなるバグが起きるし、
   *   展開することができなくなる」
   *
   * ⚠ 原因: 旧は「iframe がまだ loading なら `pendingExpand = true` にして return」していた。
   *   → `load` イベントは**もう来ない**（とっくに読み込み済み）ので、**待ち続けて永久に白いまま**。
   *     さらに `pendingExpand` が立ったままだと、次の展開も「load 待ち」で同じ所で止まる。
   *   → ① `pendingExpand` に**期限**を付け、待ちすぎたら**その場で開く**（もう待たない）
   *     ② 展開する時は必ず `setSize(true)` を呼ぶ（サイズが戻らない＝白い箱のままにしない）
   *     ③ iframe を `visibility: hidden` のまま放置しない（visibility は setSize が必ず戻す）
   */
  function doExpand() {
    const existed = !!iframe;
    const fr = ensureIframe();
    if (!fr) return; // コンテキスト無効（ページリロードで回復）
    // 作ったばかりの iframe は load 後に開く（load ハンドラが setSize＋expand を送る）
    if (!existed) { pendingExpand = true; _armPendingTimeout(); return; }
    /**
     * 読み込み中でも**待ち続けない**。少しだけ待ち、それでも終わらなければ開く
     * （`contentDocument` はクロスオリジンだと null＝「分からない」なので、分からない時は開く）。
     */
    const loading = (function () {
      try { return !!(fr.contentDocument && fr.contentDocument.readyState !== "complete"); } catch (_) { return false; }
    })();
    if (loading) { pendingExpand = true; _armPendingTimeout(); return; }
    _openNow(fr);
  }

  /** 待ち続けて永久に白くならないよう、期限を付ける（過ぎたらその場で開く） */
  function _armPendingTimeout() {
    if (_pendingTimer) clearTimeout(_pendingTimer);
    _pendingTimer = setTimeout(function () {
      _pendingTimer = null;
      if (!pendingExpand) return;
      pendingExpand = false;
      console.warn("[underbar] iframe の読み込みが終わらない → そのまま開きます（白いままにしない）");
      try { _openNow(iframe); } catch (_) {}
    }, 1200);
  }

  /** 実際に開く（サイズを戻す＋中身に合図を送る）。⚠ 何度呼んでも安全 */
  function _openNow(fr) {
    pendingExpand = false;
    if (_pendingTimer) { clearTimeout(_pendingTimer); _pendingTimer = null; }
    setSize(true);
    if (fr) {
      try { fr.style.visibility = "visible"; } catch (_) {}
      /**
       * 2026-11-13 竹内さん「閉じた状態から開くと白くなり、展開できない」:
       *   ⚠ 閉じる時に wrap を `display:none` にすると、iframe の中の popup は
       *     **サイズ0のまま描画を止める**事がある。開いても中身が描き直されず**白い箱**になる。
       *   → 開く時に **2回**合図を送る:
       *     ① `expand-from-parent`（今まで通り・popup の見た目を「開いた」にする）
       *     ② `repaint`（新規・**中身を描き直させる**。高さが0だった時の保険）
       *   少し遅らせてもう1回送る（描画の準備ができてから効くように）。
       */
      const send = function (action) {
        try { fr.contentWindow.postMessage({ from: "underbar-parent", action: action }, "*"); } catch (_) {}
      };
      send("expand-from-parent");
      send("repaint");
      setTimeout(function () { send("repaint"); }, 250);
      setTimeout(function () { send("expand-from-parent"); }, 600);
    }
  }

  // ── リサイズハンドル（右下）──────────────────────────────────────
  const resizeHandle = document.createElement("div");
  Object.assign(resizeHandle.style, {
    position: "absolute",
    bottom:   "0",
    right:    "0",
    width:    "20px",
    height:   "20px",
    cursor:   "se-resize",
    zIndex:   "4",
    display:  "none",
  });
  resizeHandle.title = "ドラッグでパネルを延ばす（右下）";
  resizeHandle.innerHTML = `<svg width="20" height="20" viewBox="0 0 20 20">
    <path d="M20 8L20 20L8 20Z" fill="rgba(21,101,192,0.18)"/>
    <line x1="8"  y1="20" x2="20" y2="8"  stroke="rgba(21,101,192,0.45)" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="13" y1="20" x2="20" y2="13" stroke="rgba(21,101,192,0.45)" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;

  /**
   * 2026-11-22 竹内さん「中の部分見れなくなるときあるから右上にカーソル合わせて拡張ツール延ばせるようする」
   *   統括Pro: F53詰まり『中央に拡張小窓が重なり一覧の一部が見えない（5回）』→ 右上コーナーで延ばす。
   *   右下は既にある。右上は上方向にも広げられる（下端固定・top を動かす）。
   */
  const resizeNeHandle = document.createElement("div");
  resizeNeHandle.id = "axlx-resize-ne";
  Object.assign(resizeNeHandle.style, {
    position: "absolute",
    top:      "0",
    right:    "0",
    width:    "28px",
    height:   "28px",
    cursor:   "ne-resize",
    zIndex:   "5",
    display:  "none",
  });
  resizeNeHandle.title = "ドラッグでパネルを延ばす（右上）";
  resizeNeHandle.innerHTML = `<svg width="28" height="28" viewBox="0 0 28 28">
    <path d="M28 0L28 12L16 0Z" fill="rgba(255,255,255,0.22)"/>
    <line x1="10" y1="2" x2="26" y2="2" stroke="rgba(255,255,255,0.7)" stroke-width="2" stroke-linecap="round"/>
    <line x1="26" y1="2" x2="26" y2="18" stroke="rgba(255,255,255,0.7)" stroke-width="2" stroke-linecap="round"/>
    <line x1="14" y1="4" x2="24" y2="4" stroke="rgba(255,255,255,0.45)" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="24" y1="4" x2="24" y2="14" stroke="rgba(255,255,255,0.45)" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;

  // ── ミニ用オーバーレイ（常にAIXLINXアイコンを表示してiframe未ロードでも白くならない）──
  const miniOverlay = document.createElement("div");
  Object.assign(miniOverlay.style, {
    position:        "absolute",
    inset:           "0",
    zIndex:          "3",
    cursor:          "grab",
    pointerEvents:   "auto",
    background:      "linear-gradient(135deg,#0a1628,#1565C0)",
    display:         "flex",
    alignItems:      "center",
    justifyContent:  "center",
  });
  miniOverlay.innerHTML = '<span style="color:white;font-size:9px;font-weight:800;text-align:center;line-height:1.3;letter-spacing:0.5px;pointer-events:none;">AIX<br>LINX</span>';

  wrap.appendChild(dragBar);
  // iframeはここでは追加しない（ensureIframe()で遅延追加）
  wrap.appendChild(resizeHandle);
  wrap.appendChild(resizeNeHandle);
  wrap.appendChild(miniOverlay);
  document.body.appendChild(wrap);

  // ── 独立ミニボタン（ミニ化時にwrapをdisplay:noneにして代替表示）────────
  // wrap のCSS上書き問題を完全回避。wrap とは完全に独立した別要素。
  const miniBtnEl = document.createElement("div");
  miniBtnEl.id = "aixlinx-mini-btn";
  Object.assign(miniBtnEl.style, {
    background:     "linear-gradient(135deg,#0a1628,#1565C0)",
    borderRadius:   "14px",
    boxShadow:      "0 4px 28px rgba(0,0,0,0.32)",
    display:        "none",
    alignItems:     "center",
    justifyContent: "center",
    userSelect:     "none",
    cursor:         "grab",
  });
  miniBtnEl.style.setProperty("position", "fixed",          "important");
  miniBtnEl.style.setProperty("width",    MINI + "px",      "important");
  miniBtnEl.style.setProperty("height",   MINI + "px",      "important");
  miniBtnEl.style.setProperty("z-index",  "2147483647",     "important");
  miniBtnEl.innerHTML = '<span style="color:white;font-size:9px;font-weight:800;text-align:center;line-height:1.3;letter-spacing:0.5px;pointer-events:none;">AIX<br>LINX</span>';
  document.body.appendChild(miniBtnEl);

  // ── 展開状態で起動（iframeを即座に作成・コンテキスト無効時は1.5秒後リトライ）──
  function startExpanded() {
    pendingExpand = true;
    if (!ensureIframe()) {
      pendingExpand = false;
      // 拡張再読み込み直後の一時的なコンテキスト無効 → 1.5秒後にリトライ
      setTimeout(function() {
        if (!iframe) {
          pendingExpand = true;
          if (!ensureIframe()) pendingExpand = false;
        }
      }, 1500);
    }
  }
  // v2.5.90 2026-10-27 竹内「お客さんで検索中は勝手に開かないように。おしたら開くようにする」:
  //   案内の記録（リアプロ axlx_guide_session・ITANDI axlx_itandi_guide_session・2時間以内）がある＝お客様の検索中は、
  //   ページを開くたびに広げずミニボタンで起動する（押せば doExpand）。検索中でない時は今まで通り展開で起動（2026-06-07 の要望）。
  //   会話画面の「🔍 物件検索」（axlx-search-focus-open）は押した操作なので今まで通り広げる。記録が読めない時は今まで通り展開
  const GUIDE_KEYS = ["axlx_guide_session", "axlx_itandi_guide_session"];
  const GUIDE_TTL_MS = 2 * 3600 * 1000;
  /**
   * 2026-11-13 竹内さん「拡張ツールが都度閉じてしまうこともある。そのようなことの原因みつけて改善する。
   *   拡張ツールひらいたら開きっぱなしで大丈夫」
   *
   * ⚠ 原因: 旧は**ページを開く（読み直す）たびに**「検索中なら縮める」を決め直していた。
   *   リアプロは検索のたびにページが読み直されるので、**検索のたびに小窓が閉じて（100pxに縮んで）いた**。
   *   さらに popup 側の初期化でも `setMiniMode(true)` を送っていた（こちらは別途直した）。
   *
   * → **人が開いたら開いたまま**にする。
   *   ・保存されている「開いていたか」を優先（`aixlinx_state.expanded`）
   *   ・初めて（記録が無い）時だけ、検索中なら縮めて起動（今までの配慮を残す）
   *   ・一度でも人が開いたら、次からは**必ず開いたまま**
   */
  /**
   * 2026-11-13: 起動時の処理（旧はここで「検索中なら縮める」を毎回決め直していた）。
   *   今は**人の状態（wasExpanded）に従うだけ**。検索中かどうかで勝手に縮めない。
   *   ⚠ 記録が一度も無い（初回）時だけ、検索中なら縮める（今までの配慮を残す）。
   */
  function _decideOnStart() {
    try {
      if (typeof saved.expanded === "boolean") {
        // 人が決めた状態をそのまま復元（開く／縮む のどちらも）
        if (saved.expanded) startExpanded();
        else setSize(false);
        return;
      }
      // 初回だけ: 検索中なら縮めて起動（今まで通り）
      chrome.storage.session.get(GUIDE_KEYS, function (r) {
        var now = Date.now();
        var searching = !chrome.runtime.lastError && GUIDE_KEYS.some(function (k) {
          var s = r && r[k];
          return !!(s && s.at && now - s.at <= GUIDE_TTL_MS);
        });
        if (searching) setSize(false); else startExpanded();
      });
    } catch (_e) { startExpanded(); }
  }
  function persist() {
    try {
      STORE.setItem(SK, JSON.stringify({
        expanded,
        posX:   parseInt(wrap.style.left) || posX,
        posY:   parseInt(wrap.style.top)  || posY,
        // 2026-11-12 竹内さん「たまにちいさくなってお客さんリストが見えない」:
        //   小さすぎる幅は**保存しない**（次のページで小さいまま開くのを防ぐ）
        panelW: Math.max(MIN_W, panelW),
        // panelH は保存しない：小窓化で縮小した値が固定化されるのを防ぐ
        // 毎回 INIT_H（画面サイズ基準）で開く
      }));
    } catch {}
  }

  // ── サイズ切り替え ────────────────────────────────────────────────
  function clampHeight() {
    // 現在の top 位置から下端まで BOTTOM_GAP を確保できる最大高さに制限
    const curTop = parseInt(wrap.style.top) || posY;
    const maxH = window.innerHeight - curTop - BOTTOM_GAP - DRAG_H;
    /**
     * 2026-11-12 竹内さん「中の画面がかなり小さくなり、お客さんリスト確認できない時がある」:
     *   ⚠ 旧は `Math.max(MIN_H, maxH)` だったので、**画面が小さいと maxH が小さくても MIN_H を強行**し、
     *     逆に top が下にあると計算上とても小さくなって**中身が潰れて**いた。
     *   → ① 画面に入る高さを優先しつつ、**読める高さ（MIN_H_READ）はできるだけ守る**
     *     ② 守れない時は**上に寄せる**（top を上げて高さを確保する＝潰さない）
     */
    const MIN_H_READ = Math.min(MIN_H, Math.max(240, window.innerHeight - BOTTOM_GAP - DRAG_H - 10));
    if (maxH < MIN_H_READ) {
      // 高さを確保するため、上に寄せる（画面の外には出さない）
      const wantTop = Math.max(0, window.innerHeight - BOTTOM_GAP - DRAG_H - MIN_H_READ);
      const newTop = Math.min(curTop, wantTop);
      try { wrap.style.setProperty("top", newTop + "px", "important"); posY = newTop; } catch (_) {}
      panelH = Math.max(200, window.innerHeight - newTop - BOTTOM_GAP - DRAG_H);
    } else if (panelH > maxH) {
      panelH = Math.max(MIN_H_READ, maxH);
    }
    // 幅も画面に収める（横にはみ出して中身が見えないのを防ぐ）
    const maxW = Math.max(MIN_W, window.innerWidth - 20);
    if (panelW > maxW) panelW = maxW;
    if (panelW < MIN_W) panelW = MIN_W;
  }

  function setSize(exp) {
    expanded = exp;
    if (exp) {
      // ミニボタンを隠し、wrapをflexで復元
      miniBtnEl.style.display = "none";
      try { wrap.removeAttribute("data-axlx-user-mini"); } catch (_) {}
      wrap.style.setProperty("display", "flex", "important");
      clampHeight(); // 展開時に画面外にはみ出ないよう高さを調整
      wrap.style.setProperty("width",  panelW + "px", "important");
      wrap.style.setProperty("height", (panelH + DRAG_H) + "px", "important");
      dragBar.style.display        = "flex";
      resizeHandle.style.display   = "block";
      resizeNeHandle.style.display = "block";
      miniOverlay.style.display    = "none";
      /**
       * 2026-11-13 竹内さん「閉じた状態から展開することができなくなる」:
       *   ⚠ 旧は `visibility` を戻すだけで、**display を戻していなかった**。
       *     さらに `pendingExpand` が立ったままだと doExpand が待ち続けて開かなかった。
       *   → ここで**必ず**「見える・押せる」状態に戻す（何度呼ばれても同じ）。
       */
      if (iframe) {
        try {
          iframe.style.visibility = "visible";
          iframe.style.display = "block";
          iframe.style.pointerEvents = "";
        } catch (_) {}
      }
      wrap.style.visibility = "visible";
      wrap.style.pointerEvents = "";
    } else {
      // wrapをdisplay:none !importantで完全に隠す（itandi CSS上書き問題を完全回避）
      wrap.style.setProperty("display", "none", "important");
      try { wrap.setAttribute("data-axlx-user-mini", "1"); } catch (_) {}
      // ミニボタンをwrapの現在位置に表示
      const curLeft = parseInt(wrap.style.left) || posX;
      const curTop  = parseInt(wrap.style.top)  || posY;
      miniBtnEl.style.setProperty("left", curLeft + "px", "important");
      miniBtnEl.style.setProperty("top",  curTop  + "px", "important");
      miniBtnEl.style.display = "flex";
      // iframeをvisibility:hiddenに（display:noneだと状態が失われる）
      if (iframe) iframe.style.visibility = "hidden";
      /**
       * 2026-11-13: 閉じた時に**待ちを必ず捨てる**。
       *   捨てないと、次に開く時に「前の待ち」が残って開けない事があった。
       */
      pendingExpand = false;
      if (_pendingTimer) { clearTimeout(_pendingTimer); _pendingTimer = null; }
    }
    persist();
  }

  // ── ドラッグ & リサイズ（一元管理）──────────────────────────────
  let dragAction = null; // "move" | "resize" | "resize-ne"
  let startCX = 0, startCY = 0;
  let startWX = 0, startWY = 0;
  let startPW = panelW, startPH = panelH;

  function onDragStart(e, type) {
    if (e.button !== 0) return;
    dragAction = type;
    startCX = e.clientX;
    startCY = e.clientY;
    startWX = parseInt(wrap.style.left) || posX;
    startWY = parseInt(wrap.style.top)  || posY;
    startPW = panelW;
    startPH = panelH;
    if (iframe) iframe.style.pointerEvents = "none";
    wrap.style.transition      = "none";
    e.preventDefault();
    e.stopPropagation();
  }

  miniOverlay.addEventListener("mousedown",  (e) => onDragStart(e, "move"));
  dragBar.addEventListener("mousedown",      (e) => {
    // 右上ハンドル上は移動ではなくリサイズ（ドラッグバーと重なるため）
    if (e.target === resizeNeHandle || (resizeNeHandle && resizeNeHandle.contains(e.target))) return;
    onDragStart(e, "move");
  });
  resizeHandle.addEventListener("mousedown", (e) => onDragStart(e, "resize"));
  resizeNeHandle.addEventListener("mousedown", (e) => onDragStart(e, "resize-ne"));

  // ダブルクリックでサイズ＋位置を右ドックへリセット
  dragBar.addEventListener("dblclick", () => {
    panelW = INIT_W;
    panelH = 680;
    posX = _defaultDockX(window.innerWidth);
    posY = DEFAULT_Y;
    wrap.style.setProperty("left", posX + "px", "important");
    wrap.style.setProperty("top",  posY + "px", "important");
    clampHeight();
    wrap.style.setProperty("width",  panelW + "px", "important");
    wrap.style.setProperty("height", (panelH + DRAG_H) + "px", "important");
    persist();
  });

  document.addEventListener("mousemove", (e) => {
    if (!dragAction) return;
    // ウィンドウ外でmouseupした場合にボタン未押下でdragActionが残り
    // iframe.pointerEvents="none" が永続する問題を防ぐ
    if (e.buttons === 0) {
      dragAction = null;
      if (iframe) iframe.style.pointerEvents = "";
      dragBar.style.cursor = "grab";
      miniOverlay.style.cursor = "grab";
      wrap.style.transition = "width 0.22s ease, height 0.22s ease";
      persist();
      return;
    }
    const dx = e.clientX - startCX;
    const dy = e.clientY - startCY;
    if (dragAction === "move") {
      wrap.style.setProperty("left", Math.max(0, startWX + dx) + "px", "important");
      wrap.style.setProperty("top",  Math.max(0, startWY + dy) + "px", "important");
    } else if (dragAction === "resize-ne") {
      /**
       * 右上: 右へ幅・上へ高さ（下端固定）。中身が見えるように延ばせる。
       */
      const minHRead = Math.min(MIN_H, Math.max(240, window.innerHeight - BOTTOM_GAP - DRAG_H - 10));
      const maxW = Math.max(MIN_W, window.innerWidth - 20);
      panelW = Math.min(Math.max(MIN_W, startPW + dx), maxW);
      const bottomEdge = startWY + startPH + DRAG_H;
      let newH = startPH - dy;
      let newTop = bottomEdge - newH - DRAG_H;
      if (newTop < 0) {
        newTop = 0;
        newH = Math.max(minHRead, bottomEdge - DRAG_H);
      }
      const maxH = window.innerHeight - newTop - BOTTOM_GAP - DRAG_H;
      panelH = Math.min(Math.max(minHRead, newH), Math.max(minHRead, maxH));
      newTop = Math.max(0, bottomEdge - panelH - DRAG_H);
      wrap.style.setProperty("top", newTop + "px", "important");
      wrap.style.setProperty("width",  panelW + "px", "important");
      wrap.style.setProperty("height", (panelH + DRAG_H) + "px", "important");
      posY = newTop;
    } else {
      const curTop = parseInt(wrap.style.top) || posY;
      const maxH = window.innerHeight - curTop - BOTTOM_GAP - DRAG_H;
      /**
       * 2026-11-12 竹内さん「たまにちいさくなって中の画面がかなり小さくなる」:
       *   ⚠ 旧は `Math.min(Math.max(MIN_H, ...), maxH)` で、**maxH が MIN_H より小さいと maxH が勝ち**、
       *     中身が潰れる高さになっていた（お客さんリストが読めない）。
       *   → 下限は「読める高さ」と「画面に入る高さ」の小さい方。両方を守る。
       */
      const minHRead = Math.min(MIN_H, Math.max(240, window.innerHeight - BOTTOM_GAP - DRAG_H - 10));
      const maxW = Math.max(MIN_W, window.innerWidth - 20);
      panelW = Math.min(Math.max(MIN_W, startPW + dx), maxW);
      panelH = Math.min(Math.max(minHRead, startPH + dy), Math.max(minHRead, maxH));
      wrap.style.setProperty("width",  panelW + "px", "important");
      wrap.style.setProperty("height", (panelH + DRAG_H) + "px", "important");
    }
  });

  document.addEventListener("mouseup", (e) => {
    if (!dragAction) return;
    const wasMini = !expanded;
    const wasMove = dragAction === "move";
    const dx = Math.abs(e.clientX - startCX);
    const dy = Math.abs(e.clientY - startCY);

    dragAction = null;
    if (iframe) iframe.style.pointerEvents = "";
    dragBar.style.cursor       = "grab";
    miniOverlay.style.cursor   = "grab";
    setTimeout(() => {
      wrap.style.transition = "width 0.22s ease, height 0.22s ease";
    }, 50);

    persist(); // 位置・サイズを保存

    // ミニモードでほぼ動かなかった → クリック → 展開
    if (wasMini && wasMove && dx < 5 && dy < 5) {
      doExpand();
    }
  });

  // ── popup.htmlからのメッセージ ────────────────────────────────────
  /**
   * 2026-11-12 竹内さん「たまにちいさくなって中の画面がかなり小さくなり、お客さんリスト確認できない時がある」:
   *   画面（ブラウザの窓）を小さくしたり、ディスプレイを変えたりすると、
   *   前の大きさのまま**画面の外・はみ出し**て中身が読めなくなっていた。
   *   → 窓の大きさが変わったら**画面に収まるように置き直す**（＋読める幅・高さを確保）。
   */
  window.addEventListener("resize", function () {
    if (!expanded) return;
    try {
      const curLeft = parseInt(wrap.style.left) || posX;
      const curTop = parseInt(wrap.style.top) || posY;
      const maxW = Math.max(MIN_W, window.innerWidth - 20);
      if (panelW > maxW) panelW = maxW;
      const left = Math.min(curLeft, Math.max(0, window.innerWidth - panelW - 10));
      wrap.style.setProperty("width", panelW + "px", "important");
      wrap.style.setProperty("left", Math.max(0, left) + "px", "important");
      clampHeight();
      wrap.style.setProperty("height", (panelH + DRAG_H) + "px", "important");
      persist();
    } catch (_) {}
  });
  window.addEventListener("message", function (e) {
    if (!e.data || e.data.from !== "aixlinx-underbar") return;
    const a = e.data.action;
    if (a === "collapse") {
      // 人が ∨ を押した折りたたみ（親が wrap を隠してミニボタンにする）
      setSize(false);
    }
    if (a === "expand") doExpand();
    if (a === "toggle") { expanded ? setSize(false) : doExpand(); }
    if (a === "autofill") {
      // page-script.jsのリスナーに転送（ページのJS文脈で動かす）
      // 「入力を始めた」合図（axlx-autofill-initiated）は page-script.js が、前のお客さんの入力中で断るかを決めた後に
      // お客さんの番号付きで出す。ここで番号無しに先に出すと、断られた時でも前のお客さんの送付を止めていた（2026-11-20）
      window.postMessage({ from: "aixlinx-fill", conditions: e.data.conditions, customerId: e.data.customerId || null }, "*");
    }
    if (a === "itandi-autofill") {
      // itandi-content.jsに転送（chrome.tabsがiframe内で使えないためpostMessage経由）
      // バッチ・手動どちらも itandi-bulk-dl.js の全ページ自動送信フローを起動する
      window.postMessage({ from: "axlx-itandi-autofill-initiated", customerId: e.data.customerId || null }, "*");
      window.postMessage({ from: "aixlinx-itandi-fill", conditions: e.data.conditions, customerId: e.data.customerId || null }, "*");
    }
    if (a === "copy" && typeof e.data.text === "string") {
      // Clipboard APIは一切使わずexecCommandのみでコピー
      // （navigator.clipboard.writeTextもPermissions-Policy違反ログの原因になるため使用禁止）
      const ta = document.createElement("textarea");
      ta.value = e.data.text;
      ta.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { document.execCommand("copy"); } catch {}
      ta.remove();
    }
  });

  // ── ミニボタンのドラッグ & クリック ─────────────────────────────────────
  let miniBtnDrag = false;
  let miniBtnSX = 0, miniBtnSY = 0, miniBtnSLeft = 0, miniBtnSTop = 0;

  miniBtnEl.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    miniBtnDrag  = true;
    miniBtnSX    = e.clientX;
    miniBtnSY    = e.clientY;
    miniBtnSLeft = parseInt(miniBtnEl.style.left) || posX;
    miniBtnSTop  = parseInt(miniBtnEl.style.top)  || posY;
    e.preventDefault();
    e.stopPropagation();
  });

  document.addEventListener("mousemove", (e) => {
    if (!miniBtnDrag) return;
    // ウィンドウ外・iframe上でmouseupしてもドラッグ状態が残らないよう復帰
    // （5ecee612 で wrap 側に入れたガードと同じ。ミニボタン側の直し漏れ。
    //   残留するとミニボタンがカーソルに貼り付き全クリックを横取りする）
    if (e.buttons === 0) {
      miniBtnDrag = false;
      posX = parseInt(miniBtnEl.style.left) || posX;
      posY = parseInt(miniBtnEl.style.top)  || posY;
      persist();
      return;
    }
    const dx = e.clientX - miniBtnSX;
    const dy = e.clientY - miniBtnSY;
    miniBtnEl.style.setProperty("left", Math.max(0, miniBtnSLeft + dx) + "px", "important");
    miniBtnEl.style.setProperty("top",  Math.max(0, miniBtnSTop  + dy) + "px", "important");
  });

  document.addEventListener("mouseup", (e) => {
    if (!miniBtnDrag) return;
    miniBtnDrag = false;
    const dx = Math.abs(e.clientX - miniBtnSX);
    const dy = Math.abs(e.clientY - miniBtnSY);
    if (dx < 5 && dy < 5) {
      // クリック → 展開（wrapの位置をミニボタン位置に合わせてから展開）
      posX = parseInt(miniBtnEl.style.left) || posX;
      posY = parseInt(miniBtnEl.style.top)  || posY;
      wrap.style.setProperty("left", posX + "px", "important");
      wrap.style.setProperty("top",  posY + "px", "important");
      doExpand();
    } else {
      // ドラッグ完了 → 位置を保存
      posX = parseInt(miniBtnEl.style.left) || posX;
      posY = parseInt(miniBtnEl.style.top)  || posY;
      persist();
    }
  });

  // ── SPA対策: itandiのReact遷移でbodyが書き換えられてもwrapを復元 ────────
  // itandi BBはSPA。ページ遷移時にReactがdocument.bodyの子要素を入れ替えると
  // wrapがDOMから消えて白画面になる。MutationObserverで消えたら即再追加する。
  const _bodyObs = new MutationObserver(function () {
    if (wrap.parentNode !== document.body) {
      document.body.appendChild(wrap);
    }
    if (miniBtnEl.parentNode !== document.body) {
      document.body.appendChild(miniBtnEl);
    }
  });
  _bodyObs.observe(document.body, { childList: true });

  /**
   * 2026-11-13 竹内さん「拡張ツールひらいたら開きっぱなしで大丈夫」:
   *   起動時の状態を決める（人の状態を復元・初回だけ検索中なら縮める）。
   *   ⚠ ここで呼ぶ（wrap・setSize・startExpanded がそろっている所）。
   *     末尾に置くと「中継の部分だけを切り出して動かすテスト」が道連れになるので、ここに置く。
   */
  _decideOnStart();

  // ── page-script.js からの完了通知を popup.js に中継 ──────────────────
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.from !== "aixlinx-fill-done") return;
    if (iframe) iframe.contentWindow.postMessage({ from: "aixlinx-fill-done" }, "*");
  });

  // ── bulk-dl.js ↔ popup.js 顧客名の双方向中継 ───────────────────────
  // bulk-dl.js → underbar.js → popup.js（要求）
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.from !== "axlx-get-customer") return;
    if (iframe) iframe.contentWindow.postMessage({ from: "axlx-get-customer" }, "*");
  });
  // popup.js → underbar.js → bulk-dl.js（応答）
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.from !== "axlx-customer-response") return;
    window.postMessage({ from: "axlx-customer-response", name: e.data.name, id: e.data.id ?? null, conditions: e.data.conditions ?? null }, "*");
  });

  // ── Fix 1: Web アプリのストップボタン → 拡張への即時停止信号中継 ────────────
  // stopAllSearch()（customers/page.tsx）が postMessage({ from:'aixlinx-stop-batch' }) を送る。
  // underbar.js がそれを受け取り chrome.runtime.sendMessage で background.js に転送する。
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.from !== "aixlinx-stop-batch") return;
    console.log("[underbar] aixlinx-stop-batch 受信 → axlx-force-stop-batch を background.js へ送信");
    chrome.runtime.sendMessage({ type: "axlx-force-stop-batch" });
  });

  // ※ switch-customer の受け口より先に登録する（tests/chrome-extension/switch-once.test.js が最後の受け口を switch として読む）
  // ── v2.5.86 会話画面の「🔍 物件検索」（同じ PC の Chrome で押した時）→ バーを広げてそのお客様を開く ─────────
  //   background の axlx-search-focus がこのタブを前に出してから送ってくる。検索は押さない（popup の _focusCustomerFromApp が開くだけ）
  chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse) {
    if (!msg || msg.type !== "axlx-search-focus-open") return false;
    var forwardFocus = function() {
      if (!iframe || !iframe.contentWindow) { sendResponse({ ok: false, reason: "iframe-lost" }); return; }
      doExpand();
      var reqId = "sf_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
      var done = false;
      var onResult = function (ev) {
        var r = ev && ev.data;
        if (!r || r.from !== "axlx-focus-result" || r.reqId !== reqId) return;
        if (!iframe || ev.source !== iframe.contentWindow || done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener("message", onResult);
        sendResponse({ ok: !!r.ok, reason: r.reason || null });
      };
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        window.removeEventListener("message", onResult);
        sendResponse({ ok: false, reason: "popup-no-answer" });
      }, 12000);
      window.addEventListener("message", onResult);
      iframe.contentWindow.postMessage({ from: "underbar-parent", action: "focus-customer", reqId: reqId, customerId: msg.customerId, customerName: msg.customerName || "", at: msg.at || null }, "*");
    };
    return startForward(forwardFocus, sendResponse);
  });

  // ★ 2026-11-16: background の一連ロック強制解除 → popup iframe のメモリを即空に
  chrome.runtime.onMessage.addListener(function(msg) {
    if (!msg || msg.type !== "axlx-pipeline-clear") return false;
    try {
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage({
          from: "underbar-parent",
          action: "pipeline-clear",
          reason: msg.reason || "bg-clear",
          customerId: msg.customerId || null,
        }, "*");
      }
    } catch (_) {}
    return false;
  });

  // ── background.js からの顧客切替指示を popup.js iframe に中継 ────────────────
  // chrome.runtime.sendMessage でiframe直接に届けると frame登録ラグで失敗するため
  // chrome.tabs.sendMessage(content script経路) → postMessage(iframe) の2段中継を使う
  var SWITCH_REPLY_TIMEOUT_MS = 20000; // popup の上限（お客様の一覧 5秒＋読み直し 6秒＋人の間 1.2秒）より長く・popup の「遅すぎるので押さない」16秒より長く
  chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse) {
    if (msg.type !== "axlx-switch-customer") return false;

    console.log("[underbar] axlx-switch-customer 受信 iframe=", !!iframe, "customerId=", msg.customerId);

    var doForward = function() {
      if (!iframe || !iframe.contentWindow) {
        console.log("[underbar] doForward: iframe消失");
        sendResponse({ ok: false, reason: "iframe-lost" });
        return;
      }
      console.log("[underbar] postMessage → popup.js送信");
      // v2.5.48 返事を正直に: 旧は渡しただけで ok を返していた（popup が「顧客なし」で何もしなくても ok＝background は入力が始まったと思って待ち続けた）。
      //   popup が自動入力のボタンを押した／押せなかったの答え（axlx-switch-result・reqId で対応）を待って返す。
      //   SWITCH_REPLY_TIMEOUT_MS 答えが無ければ ok:false（background が代わりの入力をする。popup は 16秒より遅れたら押さない＝二重に入れない）
      var reqId = "sw_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
      var answered = false;
      var onResult = function (ev) {
        var r = ev && ev.data;
        if (!r || r.from !== "axlx-switch-result" || r.reqId !== reqId) return;
        if (!iframe || ev.source !== iframe.contentWindow) return;
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        window.removeEventListener("message", onResult);
        console.log("[underbar] popup.js の答え ok=", !!r.ok, r.reason || "", r.dup ? "(dup)" : "");
        sendResponse({ ok: !!r.ok, reason: r.reason || null, dup: !!r.dup, busyCustomerId: r.busyCustomerId || null });
      };
      var timer = setTimeout(function () {
        if (answered) return;
        answered = true;
        window.removeEventListener("message", onResult);
        console.warn("[underbar] popup.js が " + SWITCH_REPLY_TIMEOUT_MS + "ms 答えない");
        sendResponse({ ok: false, reason: "popup-no-answer" });
      }, SWITCH_REPLY_TIMEOUT_MS);
      window.addEventListener("message", onResult);
      iframe.contentWindow.postMessage({
        from:         "underbar-parent",
        action:       "switch-customer",
        reqId:        reqId,
        customerId:   msg.customerId,
        customerName: msg.customerName,
        site:         msg.site,
        areaMode:     msg.areaMode,
        is_wide:      msg.is_wide,
        auto_send_all: msg.auto_send_all,
        // 2026-09-25 検索の点検: background が作った run_id・起動の種類・コマンド ID（popup が started を送り page-script に渡す）
        auditRunId:   msg.auditRunId || null,
        trigger:      msg.trigger || null,
        commandId:    msg.commandId || null,
        // 2026-09-27 AIXツールのメモの検索の指示（その回だけの一時調整・無ければ null）
        searchOverride: msg.searchOverride || null,
        // 2026-09-27 自動便の指定（午後の便の更新日・更新順・ページ数。自動便でなければ null）
        autoRun: msg.autoRun || null,
        // ★ 2.8.374: 一括の第2希望は popup も同じ段で入れる（渡さないと第1希望の条件のまま検索する）
        tierRank: msg.tierRank || null,
      }, "*");
    };

    return startForward(doForward, sendResponse);
  });

  // iframe が無ければ作って load を待ってから渡す（switch-customer と search-focus の共通・v2.5.86 で関数に）
  // 2026-11-27: load イベントが来ない／既に complete のケースで永久無応答にならないよう 8秒フォールバックを付与
  function startForward(fn, sendResponse) {
    if (!iframe) {
      // iframeが未作成（遅延初期化）→ 今すぐ作成してload後に転送
      console.log("[underbar] iframe未作成 → ensureIframe()で作成");
      ensureIframe();
      if (!iframe) {
        console.log("[underbar] iframe作成失敗（拡張コンテキスト無効？）");
        sendResponse({ ok: false, reason: "iframe-create-failed" });
        return true;
      }
      console.log("[underbar] iframe作成完了 → loadイベント待機中");
      var fired = false;
      var fireOnce = function (why) {
        if (fired) return;
        fired = true;
        try { clearTimeout(fbTimer); } catch (_) {}
        try { iframe.removeEventListener("load", _onLoad); } catch (_) {}
        console.log("[underbar] iframe ready (" + why + ") → 1秒後に転送");
        setTimeout(fn, _sd(1000));
      };
      var _onLoad = function () { fireOnce("load"); };
      var fbTimer = setTimeout(function () { fireOnce("load-timeout-8s"); }, 8000);
      iframe.addEventListener("load", _onLoad);
    } else {
      fn();
    }
    return true;
  }
})();
