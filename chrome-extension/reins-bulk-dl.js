(function () {
  "use strict";

  var tracked     = [];
  var injectTimer = null;
  var isSending   = false;

  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  // 2026-09-27 竹内「拡張ツールは人間らしい動きをするために全て時間ランダムにする」: human-wait.js（manifest で先に読む）。読めない時は元の値
  //   _hd＝人の操作の間（0.8〜1.5倍）／_sd＝画面が落ち着くのを待つ固定の秒数（元より短くしない）
  function _hd(ms) { var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait; return H ? H.humanDelay(ms) : ms; }
  function _sd(ms) { var H = (typeof self !== "undefined" ? self : window).AxlxHumanWait; return H ? H.settleDelay(ms) : ms; }
  function _reinsHumanPress(el) {
    return new Promise(function (resolve) {
      if (!el) { resolve(false); return; }
      var P = (typeof self !== "undefined" ? self : window).AxlxPointerUi;
      var fire = function () { try { el.click(); } catch (_) {} resolve(true); };
      try {
        if (P && typeof P.humanPress === "function") { P.humanPress(el, fire); return; }
        if (P && P.moveToEl) {
          try { if (P.ensure) P.ensure(); } catch (_) {}
          P.moveToEl(el).then(function () { try { if (P.tap) P.tap(); } catch (_) {} fire(); }, fire);
          return;
        }
      } catch (_) {}
      fire();
    });
  }

  // ── 物件行を取得（クラス名非依存・CB逆引き方式）──────────────────────
  // 設計方針: CSSクラス名はREINSのUI更新で変わるため信頼しない。
  // チェックボックス要素を起点に「行コンテナ」を逆引きし、
  // 同一親に2件以上あるグループ = 物件リスト行と判定する。
  function findResultRows() {
    // 非結果ページ（検索フォーム・物件詳細・登録系）は物件行なし → 早期リターン
    var NON_RESULT_PAGES = ["GBK001310"];
    if (NON_RESULT_PAGES.some(function(p) { return location.pathname.indexOf(p) !== -1; })) return [];

    function isVisible(el) {
      if (el.offsetParent !== null) return true;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }
    function dedup(arr) {
      return arr.filter(function(el) {
        return !arr.some(function(o) { return o !== el && el.contains(o); });
      });
    }

    // ── 高速パス1: PrimeVue v3クラス ─────────────────────────────────
    var rows = Array.from(document.querySelectorAll(".p-table-body-row")).filter(isVisible);
    if (rows.length > 0) {
      console.log("[AX-REINS] 行検出[v3クラス]:", rows.length + "件");
      return rows;
    }

    // ── 高速パス2: PrimeVue v4+クラス部分一致 ────────────────────────
    rows = Array.from(document.querySelectorAll(
      "[class*='table-body-row'],[class*='datatable-row'],[class*='p-datatable-row'],[class*='p-row-odd'],[class*='p-row-even'],[class*='datatable-row']"
    )).filter(isVisible);
    if (rows.length > 0) {
      console.log("[AX-REINS] 行検出[v4クラス]:", rows.length + "件");
      return rows;
    }

    // ── 高速パス3: PrimeVue v4 data属性 ──────────────────────────────
    // data-p-index: DataTable の行インデックス（v4 固有）
    rows = Array.from(document.querySelectorAll("[data-p-index]")).filter(function(el) {
      return isVisible(el) && !!el.querySelector('input[type="checkbox"]');
    });
    if (rows.length > 0) {
      console.log("[AX-REINS] 行検出[data-p-index]:", rows.length + "件");
      return rows;
    }

    // ── 高速パス4: aria-rowindex（仮想スクロール対応）────────────────
    rows = Array.from(document.querySelectorAll("[aria-rowindex]")).filter(function(el) {
      return isVisible(el) && !!el.querySelector('input[type="checkbox"]');
    });
    if (rows.length > 0) {
      console.log("[AX-REINS] 行検出[aria-rowindex]:", rows.length + "件");
      return rows;
    }

    // ── 高速パス5: WAI-ARIA role="row" + CB ──────────────────────────
    rows = Array.from(document.querySelectorAll("[role='row']")).filter(function(el) {
      return isVisible(el) && !!el.querySelector('input[type="checkbox"]');
    });
    if (rows.length > 0) {
      console.log("[AX-REINS] 行検出[role=row]:", rows.length + "件");
      return rows;
    }

    // ── 高速パス6: thead除外 tr + CB ─────────────────────────────────
    rows = Array.from(document.querySelectorAll("tr")).filter(function(el) {
      return isVisible(el) && !el.closest("thead") && !!el.querySelector('input[type="checkbox"]');
    });
    if (rows.length > 0) {
      var d6 = dedup(rows);
      console.log("[AX-REINS] 行検出[tr]:", d6.length + "件");
      return d6;
    }

    // ── 最終フォールバック: CB逆引き（クラス名・フレームワーク完全非依存）─
    // 戦略: CBから上に辿り「同じ親に CB を持つ兄弟が1件以上いる要素」= 行コンテナ
    // PrimeVue v4 の [role="checkbox"] / data-pc-section にも対応
    var CB_SEL = 'input[type="checkbox"], [role="checkbox"], [data-pc-section="checkbox"]';
    var allCbs = Array.from(document.querySelectorAll(CB_SEL)).filter(function(cb) {
      return isVisible(cb) && !cb.classList.contains("axlx-reins-cb");
    });

    console.log("[AX-REINS] CB逆引きモード: 可視CB数 =", allCbs.length);
    if (allCbs.length < 2) return [];

    // CB → 行コンテナを逆引き
    // 「このノードの兄弟ノードの中にCBを含むものが1件以上ある」要素が行コンテナ
    function findRowEl(cb) {
      var el = cb.parentElement;
      for (var i = 0; i < 12 && el && el !== document.body; i++, el = el.parentElement) {
        if (el.tagName === "TR" || el.getAttribute("role") === "row") return el;
        if (el.getAttribute("data-pc-section") === "bodyrow") return el;
        var parent = el.parentElement;
        if (parent) {
          var cbSiblings = Array.from(parent.children).filter(function(s) {
            return s !== el && !!(s.querySelector(CB_SEL));
          });
          if (cbSiblings.length >= 1) return el; // 兄弟にCBあり → ここが行レベル
        }
      }
      return cb.parentElement;
    }

    var seen = [];
    var result = [];
    allCbs.forEach(function(cb) {
      var rowEl = findRowEl(cb);
      if (!rowEl || !isVisible(rowEl)) return;
      if (seen.indexOf(rowEl) !== -1) return;
      // ① form 要素内（HTMLフォーム）はスキップ
      if (rowEl.closest("form")) return;
      // ② Bootstrap グリッド .row はレイアウト用クラスであり物件行ではない
      //    ただし table/grid コンテキスト内の .row はデータ行の可能性がある
      if (rowEl.classList && rowEl.classList.contains("row") &&
          !rowEl.closest("table") && !rowEl.closest("[role='grid']") && !rowEl.closest("[role='table']")) return;
      // ③ テキストが短すぎる要素は物件行でない
      var txt = rowEl.textContent.replace(/\s+/g, "").length;
      if (txt < 15) return;
      seen.push(rowEl);
      result.push(rowEl);
    });

    // 同一親に2件以上ある行グループのみ残す
    var parentCount = new Map();
    result.forEach(function(r) {
      var p = r.parentElement;
      parentCount.set(p, (parentCount.get(p) || 0) + 1);
    });
    result = result.filter(function(r) { return (parentCount.get(r.parentElement) || 0) >= 2; });

    if (result.length > 0) {
      var sample = result[0];
      console.log("[AX-REINS] 行検出[CB逆引き]:", result.length + "件",
        "| 最初の行 <" + sample.tagName + " class='" + (sample.className || "").toString().slice(0, 60) + "'>");
    } else {
      console.log("[AX-REINS] 行を検出できませんでした。" +
        "CB数=" + allCbs.length + " ページURL=" + location.pathname);
    }
    return result;
  }

  // ── 行テキストから物件情報を抽出 ──────────────────────────────────────
  function extractInfo(row) {
    var text = row.textContent.replace(/\s+/g, " ").trim();
    var buildingM = text.match(/([ァ-ヶー一-龯A-Za-zA-Za-z0-9][ァ-ヶー一-龯A-Za-zA-Za-z0-9・ー\s]{1,20}?)\s+\d+階/);
    var building  = buildingM ? buildingM[1].trim() : null;
    var rentM     = text.match(/(\d+\.?\d*万円)/);
    var rent      = rentM ? rentM[1] : null;
    var madoriM   = text.match(/([1-9](?:R|K|DK|LDK|SLDK|SDK|LK|SLK))/);
    var madori    = madoriM ? madoriM[0] : null;
    return { building: building, rent: rent, madori: madori };
  }

  function makeRowKey(row) {
    return row.textContent.replace(/\s+/g, " ").trim().slice(0, 60);
  }

  // ── ネイティブCBをトラッキング（カスタムCB注入なし・レインズ左端CBを直接使用）──
  function inject() {
    tracked = [];
    var rows = findResultRows();
    var noCbCount = 0;
    rows.forEach(function (row) {
      var nativeCb = findNativeCheckbox(row);
      if (!nativeCb) { noCbCount++; return; }
      var zumenBtn = Array.from(row.querySelectorAll("button")).find(function (b) {
        return b.textContent.trim() === "図面";
      });
      tracked.push({ cb: nativeCb, row: row, zumenBtn: zumenBtn, rowKey: makeRowKey(row) });
    });
    if (rows.length > 0)
      console.log("[AX-REINS] inject: 行=" + rows.length + " 有効=" + tracked.length + " CB不明=" + noCbCount);
    updateBar();
  }

  // ── フローティングバー ────────────────────────────────────────────────
  function ensureBar() {
    if (document.getElementById("axlx-reins-bar")) return;
    // 非結果ページではバー非表示
    var NON_RESULT_PAGES = ["GBK001310"];
    if (NON_RESULT_PAGES.some(function(p) { return location.pathname.indexOf(p) !== -1; })) return;
    var bar = document.createElement("div");
    bar.id = "axlx-reins-bar";
    bar.style.cssText = [
      "position:fixed;bottom:24px;right:24px;z-index:2147483646;",
      "background:linear-gradient(135deg,#0d1b3e,#1565C0);",
      "color:white;border-radius:14px;padding:12px 16px;",
      "font-size:13px;font-weight:700;display:flex;",
      "flex-direction:column;gap:8px;min-width:200px;",
      "box-shadow:0 4px 20px rgba(0,0,0,0.4);",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;",
    ].join("");
    bar.innerHTML = [
      '<div style="display:flex;align-items:center;gap:6px;">',
      '  <span id="axlx-reins-count">0件</span>を選択中',
      "</div>",
      '<div style="display:flex;gap:6px;">',
      '  <button id="axlx-reins-all-btn" style="flex:1;padding:6px 4px;background:rgba(255,255,255,0.18);border:none;border-radius:8px;color:white;font-size:11px;font-weight:700;cursor:pointer;">全選択</button>',
      '  <button id="axlx-reins-line-btn" style="flex:2;padding:6px 8px;background:#06c755;border:none;border-radius:8px;color:white;font-size:12px;font-weight:700;cursor:pointer;">📤 売上番長に送る</button>',
      "</div>",
    ].join("");
    document.body.appendChild(bar);
    document.getElementById("axlx-reins-all-btn").addEventListener("click",  toggleAll);
    document.getElementById("axlx-reins-line-btn").addEventListener("click", onSendToLine);
  }

  function updateBar() {
    ensureBar();
    var bar = document.getElementById("axlx-reins-bar");
    if (!bar) return; // GBK001310ではバーなし
    var checked = tracked.filter(function (t) { return t.cb.checked; });
    bar.style.display = "flex";
    var countEl = document.getElementById("axlx-reins-count");
    if (countEl) countEl.textContent = checked.length + "件";
    var allBtn  = document.getElementById("axlx-reins-all-btn");
    var lineBtn = document.getElementById("axlx-reins-line-btn");
    var hasRows = tracked.length > 0;
    if (allBtn) {
      allBtn.disabled    = !hasRows;
      allBtn.style.opacity = hasRows ? "1" : "0.45";
      allBtn.textContent = (checked.length === tracked.length && hasRows) ? "全解除" : "全選択";
    }
    if (lineBtn) {
      lineBtn.disabled    = !hasRows;
      lineBtn.style.opacity = hasRows ? "1" : "0.45";
    }
  }

  // ── React対応チェックボックス操作（レインズはReact製のため直接代入では反映されない）──
  function clickNativeCb(cb, newState) {
    if (cb.checked === newState) return;
    try {
      var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "checked").set;
      setter.call(cb, newState);
      cb.dispatchEvent(new Event("change", { bubbles: true }));
      cb.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    } catch (_) { _reinsHumanPress(cb); }
  }

  function toggleAll() {
    var checked  = tracked.filter(function (t) { return t.cb.checked; });
    var newState = checked.length < tracked.length;
    tracked.forEach(function (t) { clickNativeCb(t.cb, newState); });
    setTimeout(function () { updateBar(); }, 100);
  }

  // ── popup.jsからお客さん名取得 ──────────────────────────────────────
  function getCustomerFromPopup(callback) {
    var timer;
    var handler = function (e) {
      if (!e.data || e.data.from !== "axlx-customer-response") return;
      clearTimeout(timer);
      window.removeEventListener("message", handler);
      if (e.data.id) {
        callback(e.data.name || null, e.data.id);
      } else {
        chrome.storage.local.get(["current_customer_name", "current_customer_id"], function(data) {
          callback(e.data.name || data.current_customer_name || null, data.current_customer_id || null);
        });
      }
    };
    window.addEventListener("message", handler);
    window.postMessage({ from: "axlx-get-customer" }, "*");
    timer = setTimeout(function () {
      window.removeEventListener("message", handler);
      chrome.storage.local.get(["current_customer_name", "current_customer_id"], function(data) {
        callback(data.current_customer_name || null, data.current_customer_id || null);
      });
    }, 800);
  }

  // ── LINE送信エントリ ─────────────────────────────────────────────────
  function onSendToLine() {
    if (isSending) return;
    var targets = tracked.filter(function (t) { return t.cb.checked; });
    if (!targets.length) { alert("物件を選択してください"); return; }

    var lineBtn  = document.getElementById("axlx-reins-line-btn");
    var lineOrig = lineBtn.textContent;
    lineBtn.disabled    = true;
    lineBtn.textContent = "準備中...";
    getCustomerFromPopup(function (customerName, customerId) {
      startSend(targets, customerName, customerId, lineBtn, lineOrig);
    });
  }

  // ── ネイティブチェックボックスを取得（PrimeVue v3/v4 + 汎用対応）───────
  var CB_ANY = 'input[type="checkbox"], [role="checkbox"], [data-pc-section="checkbox"]';
  function findNativeCheckbox(row) {
    // 1. PrimeVue v3/v4/標準テーブル の先頭セルを探す
    var firstCell = row.querySelector(
      ".p-table-body-item, .p-datatable-td, [data-pc-section='cell'], td, [role='cell']"
    );
    if (firstCell) {
      var cb = firstCell.querySelector(CB_ANY);
      if (cb) return cb;
    }
    // 2. 行全体からCBを探す
    return Array.from(row.querySelectorAll(CB_ANY)).find(function(c) {
      return !c.classList.contains("axlx-reins-cb");
    }) || null;
  }

  // ── 図面一括取得ボタンを取得 ─────────────────────────────────────────
  function findBatchBtn() {
    return Array.from(document.querySelectorAll("button,input[type='button']")).find(function (b) {
      // offsetParent チェック除外（ページ下部で非表示扱いになる場合があるため）
      return (b.textContent || b.value || "").trim().includes("図面一括取得");
    }) || null;
  }

  // ── LINE送信共通ロジック ─────────────────────────────────────────────
  function sendAllToLine(pdfBase64List, targets, customerName, customerId, propertySummaries, propertyPool, lineBtn, lineOrig) {
    if (!pdfBase64List.length) {
      alert("PDFが1件も取得できませんでした");
      lineBtn.disabled    = false;
      lineBtn.textContent = lineOrig;
      isSending           = false;
      return;
    }
    lineBtn.textContent = "Blobアップ中... (1/" + pdfBase64List.length + ")";
    var today = new Date().toLocaleDateString("ja-JP").replace(/\//g, "-");
    chrome.runtime.sendMessage({
      type:               "axlx-send-pdf-data-to-line",
      pdf_data:           pdfBase64List,
      file_name:          "物件まとめ_" + today + ".pdf",
      customer_name:      customerName || null,
      customer_id:        customerId || null,
      property_summaries: propertySummaries,
      property_pool:      propertyPool || null,
      site:               "reins",
    }, function (resp) {
      lineBtn.disabled = false;
      isSending        = false;
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        var err = resp ? resp.error : (chrome.runtime.lastError ? chrome.runtime.lastError.message : "不明");
        alert("LINE送信エラー:\n" + err);
        lineBtn.textContent = lineOrig;
        return;
      }
      updateBar(); // ネイティブCBはそのまま（ユーザーが手動で解除）
      lineBtn.textContent = "✅ " + pdfBase64List.length + "件 LINE送信完了！";
      setTimeout(function () { lineBtn.textContent = lineOrig; }, 5000);
    });
  }

  // ── 一括取得モード（図面一括取得ボタン → 確認ダイアログ自動クリック → 1枚のマージ済みPDF）──
  // レインズは「4件選択 → 1つのPDFにまとめてダウンロード」の設計。
  // 個別タブは開かず、JSフック(createObjectURL / fetch / XHR / <a download>)でPDFを横取りする。
  function startBatchSend(targets, customerName, customerId, lineBtn, lineOrig, propertySummaries, propertyPool, batchBtnEl) {
    var expectedCount  = targets.length;
    var pdfReceived    = false;
    var batchHandler   = null;
    var batchTimer     = null;
    var fallbackTimer  = null;

    function finish(mergedPdf) {
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      if (batchTimer)    { clearTimeout(batchTimer);    batchTimer    = null; }
      window.removeEventListener("message", batchHandler);
      if (!mergedPdf) {
        // PDF取得失敗 → 逐次モードへ
        console.warn("[AX-REINS] 一括PDF取得失敗 → 逐次モードへ");
        lineBtn.textContent = "図面取得中... (0/" + expectedCount + ")";
        startSequentialSend(targets, customerName, customerId, lineBtn, lineOrig);
        return;
      }
      // レインズが結合した1枚のPDFをそのままLINE送信（merge-pdfs APIはスキップ）
      sendAllToLine([mergedPdf], targets, customerName, customerId, propertySummaries, propertyPool, lineBtn, lineOrig);
    }

    // PDFフックからのメッセージを受け取る（1件のマージ済みPDF）
    batchHandler = function (e) {
      if (!e.data || e.data.from !== "axlx-itandi-pdf") return;
      if (pdfReceived) return; // 重複防止
      pdfReceived = true;
      console.log("[AX-REINS] 一括: マージ済みPDF取得 " + Math.round(e.data.b64.length / 1024) + "KB");
      lineBtn.textContent = "LINE送信中...";
      finish(e.data.b64);
    };
    window.addEventListener("message", batchHandler);

    // タイムアウト（60秒）
    batchTimer = setTimeout(function () {
      console.warn("[AX-REINS] 一括タイムアウト（60s） → 逐次モードへ");
      finish(null);
    }, 60000);

    // 15秒で未取得なら逐次へ（ダイアログ未表示・フック失敗時の早期離脱）
    fallbackTimer = setTimeout(function () {
      if (!pdfReceived) {
        clearTimeout(batchTimer); batchTimer = null;
        window.removeEventListener("message", batchHandler);
        console.warn("[AX-REINS] 一括0件（15s）→ 逐次モードへ切替");
        lineBtn.textContent = "図面取得中... (0/" + expectedCount + ")";
        startSequentialSend(targets, customerName, customerId, lineBtn, lineOrig);
      }
    }, 15000);

    // Step1: 念のり未チェックのものだけONに
    var confirmed = 0;
    targets.forEach(function (t) { clickNativeCb(t.cb, true); confirmed++; });
    console.log("[AX-REINS] ネイティブCB確認: " + confirmed + "/" + expectedCount + " 件");

    sleep(_hd(400)).then(function () {
      // Step2: JSフック注入（createObjectURL / fetch / XHR / <a download> を全て捕捉）
      chrome.runtime.sendMessage({ type: "axlx-inject-pdf-hook" }, function () {
        chrome.runtime.sendMessage({ type: "axlx-reins-watch-tab" }, function () {
          if (!batchBtnEl || !batchBtnEl.isConnected) {
            console.warn("[AX-REINS] 図面一括取得ボタンが消えた → 逐次モードへ");
            clearTimeout(batchTimer);
            if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
            window.removeEventListener("message", batchHandler);
            startSequentialSend(targets, customerName, customerId, lineBtn, lineOrig);
            return;
          }
          lineBtn.textContent = "PDF取得中...";
          console.log("[AX-REINS] 図面一括取得クリック");
          _reinsHumanPress(batchBtnEl);

          // Step3: 確認ダイアログ「一括取得」を800ms後に自動クリック
          // offsetParent は position:fixed のモーダルで null になるため getBoundingClientRect で可視判定
          sleep(_hd(800)).then(function () {
            var ikkatsuBtn = Array.from(document.querySelectorAll("button")).find(function (b) {
              if (b.textContent.trim() !== "一括取得") return false;
              var r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });
            if (ikkatsuBtn) {
              console.log("[AX-REINS] 確認ダイアログ「一括取得」自動クリック");
              _reinsHumanPress(ikkatsuBtn);
            } else {
              console.warn("[AX-REINS] 確認ダイアログが見つかりません（既に閉じた？）");
            }
          });
        });
      });
    });
  }

  // ── 1件分の説明文・学習用データ（一括モードと逐次モードで同じ関数を使う）──
  function buildReinsSummary(t, rank) {
    var info  = extractInfo(t.row);
    var lines = ["【" + rank + "】" + (info.building || "物件" + rank)];
    if (info.rent)   lines.push("賃料: " + info.rent);
    if (info.madori) lines.push("間取: " + info.madori);
    return lines.join("\n");
  }

  function buildReinsData(t, rank) {
    var info = extractInfo(t.row);
    var data = { rank: rank, name: info.building || ("物件" + rank) };
    if (info.rent) {
      var rm = info.rent.replace(/[,，]/g, "").match(/(\d+\.?\d*)万/);
      data.rent = rm ? Math.round(parseFloat(rm[1]) * 10000) : null;
    }
    if (info.madori) data.floor_plan = info.madori;
    // 2026-09-25 竹内「候補の記憶を太くする」: 行の文字をそのまま残す（駅・徒歩・所在地・築年・敷礼・㎡・階は
    //   サーバーの candidate-facts.ts が読む。レインズの行の並びは実機で確かめていないので、ここで決め打ちしない）
    try {
      var rt = (t.row && (t.row.innerText || t.row.textContent) || "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
      if (rt) data.row_text = rt.slice(0, 600);
    } catch (_) {}
    return data;
  }

  // ── 逐次取得モード（フォールバック：図面ボタンを1件ずつクリック）────────
  // 2026-09-18 竹内「違う物件のPDFが出てくる」:
  //   旧は説明文が targets 全件・PDF は取得できた分だけで、件数すら食い違っていた。
  //   1件でも取得に失敗すると、それ以降の図面に前の物件の説明文が付く。
  //   直し: 取れた図面に「その行」を組にして持たせ、説明文は組から作り直す。
  function startSequentialSend(targets, customerName, customerId, lineBtn, lineOrig) {
    chrome.runtime.sendMessage({ type: "axlx-inject-pdf-hook" }, function () {
      lineBtn.textContent = "図面取得中... (0/" + targets.length + ")";
      var captured = []; // [{ pdf, target }] ← 必ず組で push する

      function processNext(i) {
        if (i >= targets.length) {
          var sendItems = AxlxSendPairing.prepareItems(captured).items;
          if (sendItems.length !== targets.length) {
            console.warn("[AX-REINS] 図面が取れなかった " + (targets.length - sendItems.length) + "件は送信から外しました");
          }
          sendAllToLine(
            AxlxSendPairing.pluck(sendItems, "pdf"),
            targets, customerName, customerId,
            sendItems.map(function (it) { return buildReinsSummary(it.target, it.rank); }),
            sendItems.map(function (it) { return buildReinsData(it.target, it.rank); }),
            lineBtn, lineOrig
          );
          return;
        }
        lineBtn.textContent = "図面取得中... (" + (i + 1) + "/" + targets.length + ")";
        (function (target) {
          captureOnePdf(target).then(function (b64) {
            console.log("[AX-REINS] 図面取得成功 " + (i + 1) + "件目 (" + Math.round(b64.length / 1024) + "KB)");
            captured.push({ pdf: b64, target: target });
            return sleep(_hd(1500)) /* 1件ずつ資料を取る間隔（毎回ばらつかせる） */;
          }).then(function () {
            processNext(i + 1);
          }).catch(function (e) {
            console.error("[AX-REINS] 図面取得失敗 " + (i + 1) + "件目:", e.message);
            sleep(_hd(800)).then(function () { processNext(i + 1); });
          });
        })(targets[i]);
      }

      processNext(0);
    });
  }

  // ── 送信メイン（一括 or 逐次を自動選択）────────────────────────────────
  function startSend(targets, customerName, customerId, lineBtn, lineOrig) {
    isSending = true;

    var propertySummaries = targets.map(function (t, i) { return buildReinsSummary(t, i + 1); });
    var propertyPool = targets.map(function (t, i) { return buildReinsData(t, i + 1); });

    // 図面一括取得ボタンがあれば一括モード（高速・並列）
    var batchBtnEl = findBatchBtn();
    console.log("[AX-REINS] 図面一括取得ボタン:", batchBtnEl ? "発見 → 一括モード" : "なし → 逐次モード");
    if (batchBtnEl) {
      startBatchSend(targets, customerName, customerId, lineBtn, lineOrig, propertySummaries, propertyPool, batchBtnEl);
    } else {
      startSequentialSend(targets, customerName, customerId, lineBtn, lineOrig);
    }
  }

  // ── 開いているビューワー（モーダル・ダイアログ等）を閉じる ──────────────
  // 注意: Escape を無条件に送るとレインズのページナビゲーションが起きるため
  // 明示的な閉じるボタン OR role=dialog が検出された場合のみ Escape を送る
  function closeViewer() {
    var closeBtn = Array.from(document.querySelectorAll("button")).find(function (b) {
      return /^[×✕✗]$|^閉じる$|^close$|^Close$/i.test(b.textContent.trim()) && b.offsetParent;
    });
    if (closeBtn) { _reinsHumanPress(closeBtn); return; }
    var ariaClose = document.querySelector(
      "[aria-label='閉じる'],[aria-label='close'],[aria-label='Close']"
    );
    if (ariaClose) { _reinsHumanPress(ariaClose); return; }
    // モーダルが確認できた場合のみ Escape（無条件dispatch禁止 = ページ遷移防止）
    if (document.querySelector('[role="dialog"],[aria-modal="true"]')) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent("keyup",   { key: "Escape", bubbles: true }));
    }
  }

  // ── 結果行が見えるようになるまで待つ（最大maxMs ms）───────────────────
  function waitForRows(callback, maxMs) {
    var start    = Date.now();
    var interval = setInterval(function () {
      if (findResultRows().length > 0 || Date.now() - start > maxMs) {
        clearInterval(interval);
        setTimeout(callback, _sd(300));
      }
    }, 200);
  }

  // ── 1件の図面PDF取得 ─────────────────────────────────────────────────
  // 流れ: ①ビューワーを閉じて行が見えるのを確認 → ②フック再注入（SPA遷移対策） →
  //       ③postMessage送信 → ④少し待ってからクリック（MAINワールドの処理待ち） →
  //       ⑤Blobキャプチャ → ⑥ビューワーを閉じて次の行が見える状態に戻す
  function captureOnePdf(target) {
    return new Promise(function (resolve, reject) {
      // まず前回のビューワーを閉じ、行が復活するのを待ってからクリック
      closeViewer();

      waitForRows(function () {
        // 毎件フックを再注入（レインズがSPA遷移でMAINワールド状態をリセットする場合に対応）
        console.log("[AX-REINS] フック注入開始:", target.rowKey.slice(0, 25));
        chrome.runtime.sendMessage({ type: "axlx-inject-pdf-hook" }, function (resp) {
          if (chrome.runtime.lastError || !resp || !resp.ok) {
            console.error("[AX-REINS] フック注入失敗:", chrome.runtime.lastError?.message || resp?.error);
            reject(new Error("フック注入失敗"));
            return;
          }
          console.log("[AX-REINS] フック注入OK");
          var captureStart   = Date.now();
          var pdfHandler     = null;
          var customEvtHdlr  = null;
          var doneCalled     = false; // 二重呼び出し防止
          var reinjTimer     = null;  // 動的iframe対応の定期再注入タイマー

          var timer = setTimeout(function () {
            window.removeEventListener("message", pdfHandler);
            document.removeEventListener("axlx-pdf-ready", customEvtHdlr);
            if (reinjTimer) { clearInterval(reinjTimer); reinjTimer = null; }
            closeViewer();
            reject(new Error("タイムアウト（30秒）"));
          }, 30000);

          function done(b64) {
            if (doneCalled) return; // 両チャネルから同時に受信した場合の重複防止
            doneCalled = true;
            clearTimeout(timer);
            if (reinjTimer) { clearInterval(reinjTimer); reinjTimer = null; }
            window.removeEventListener("message", pdfHandler);
            document.removeEventListener("axlx-pdf-ready", customEvtHdlr);
            closeViewer();
            // レインズのDOM安定化を待ってから行の確認（新タブ閉鎖後のSPA再描画を考慮）
            sleep(_sd(600)).then(function () {
              waitForRows(function () { resolve(b64); }, 3000);
            });
          }

          // 方法1: window.postMessage（itandiと同じ）
          pdfHandler = function (e) {
            if (!e.data || e.data.from !== "axlx-itandi-pdf") return;
            if (typeof e.data.ts === "number" && e.data.ts < captureStart) return;
            console.log("[AX-REINS] window.message受信 → done()");
            done(e.data.b64);
          };
          window.addEventListener("message", pdfHandler);

          // 方法2: document CustomEvent（window messageが止められる場合のフォールバック）
          customEvtHdlr = function (e) {
            if (!e.detail || e.detail.from !== "axlx-itandi-pdf") return;
            if (typeof e.detail.ts === "number" && e.detail.ts < captureStart) return;
            console.log("[AX-REINS] CustomEvent受信 → done()");
            done(e.detail.b64);
          };
          document.addEventListener("axlx-pdf-ready", customEvtHdlr);

          // postMessage送信 → MAINワールドが処理するまで少し待ってからクリック
          // （同期的にクリックするとcapturePendingがfalseのままfetchが走る場合がある）
          window.postMessage({ from: "axlx-start-pdf-capture" }, "*");

          setTimeout(function () {
            // findResultRows()でrowを逆引き（クラス名依存を排除）
            var freshRow = findResultRows().find(function (r) { return makeRowKey(r) === target.rowKey; });
            var freshBtn = freshRow
              ? Array.from(freshRow.querySelectorAll("button")).find(function (b) {
                  return b.textContent.trim() === "図面";
                })
              : target.zumenBtn;

            if (!freshBtn) {
              clearTimeout(timer);
              if (reinjTimer) { clearInterval(reinjTimer); reinjTimer = null; }
              window.removeEventListener("message", pdfHandler);
              document.removeEventListener("axlx-pdf-ready", customEvtHdlr);
              reject(new Error("図面ボタンが見つかりません: " + target.rowKey.slice(0, 20)));
              return;
            }

            // 新タブ監視を開始してからボタンクリック
            // （レインズがwindow.openで開く新タブをbackground.jsが捕捉してPDFを取得）
            chrome.runtime.sendMessage({ type: "axlx-reins-watch-tab" }, function () {
              console.log("[AX-REINS] 図面クリック:", target.rowKey.slice(0, 25));
              _reinsHumanPress(freshBtn);

              // 動的iframe対応: クリック後に300msごと最大6回再注入
              // レインズはボタンクリック後にPDF viewer iframeを生成する場合があり
              // 生成後に即座にフックを入れて capturePending=true を確保する
              var reinjCount = 0;
              reinjTimer = setInterval(function () {
                if (doneCalled || ++reinjCount > 6) {
                  clearInterval(reinjTimer);
                  reinjTimer = null;
                  return;
                }
                console.log("[AX-REINS] 動的iframe対応 再注入(" + reinjCount + "/6)");
                chrome.runtime.sendMessage({ type: "axlx-inject-pdf-hook" });
              }, 300);
            });
          }, _sd(200)); // MAINワールドのaxlx-start-pdf-capture処理を待つ
        });
      }, 4000); // 前回のビューワーが閉じるのを最大4秒待つ
    });
  }

  // ── background.jsからの通知を受信 ───────────────────────────────────
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg) {
      if (msg.type === "axlx-blob-upload-progress") {
        var lineBtn = document.getElementById("axlx-reins-line-btn");
        if (lineBtn && isSending) {
          lineBtn.textContent = "Blobアップ中... (" + msg.current + "/" + msg.total + ")";
        }
        return;
      }
      // 新タブからキャプチャされたPDFをpdfHandlerに転送
      if (msg.type === "axlx-reins-pdf-captured" && msg.b64) {
        console.log("[AX-REINS] 新タブPDF受信 → pdfHandlerに転送");
        window.postMessage({ from: "axlx-itandi-pdf", b64: msg.b64, ts: msg.ts || Date.now() }, "*");
      }
    });
  }

  // ── MutationObserver で結果ページ更新時に再スキャン ──────────────────
  var mutObs = new MutationObserver(function () {
    if (injectTimer || isSending) return;
    // 非結果ページでは再スキャンしない（不要な警告ログ防止）
    var NON_RESULT_PAGES = ["GBK001310"];
    if (NON_RESULT_PAGES.some(function(p) { return location.pathname.indexOf(p) !== -1; })) return;
    injectTimer = setTimeout(function () {
      injectTimer = null;
      var rows = findResultRows();
      if (rows.length > 0 && rows.length !== tracked.length) inject();
    }, 800);
  });
  mutObs.observe(document.body, { childList: true, subtree: true });

  // ── ネイティブCBクリックでバーを更新（レインズのチェック操作を検知）─────
  document.addEventListener("click", function (e) {
    if (e.target.type === "checkbox" && !isSending) {
      setTimeout(function () { updateBar(); }, 50);
    }
  }, true);

  // ── 🔍 診断ボタン（テスト部隊）─────────────────────────────────────
  // 常にREINSページ右下に表示。クリックで拡張機能の認識状況をその場で確認できる。
  function addDiagButton() {
    if (document.getElementById("axlx-reins-diag")) return;
    var btn = document.createElement("button");
    btn.id = "axlx-reins-diag";
    btn.textContent = "🔍AXLX";
    btn.title = "AXLX診断（クリックで詳細表示）";
    btn.style.cssText = [
      "position:fixed;bottom:4px;right:4px;z-index:2147483647;",
      "background:rgba(30,30,30,0.75);color:#aef;border:none;",
      "border-radius:6px;padding:3px 7px;font-size:10px;cursor:pointer;",
    ].join("");
    btn.addEventListener("click", function() {
      var cbAll = Array.from(document.querySelectorAll(CB_ANY)).length;
      var cbInForm = Array.from(document.querySelectorAll("form " + CB_ANY)).length;
      var rows  = findResultRows();
      var valid = rows.filter(function(r) { return !!findNativeCheckbox(r); }).length;
      var sample = rows.length > 0
        ? "\n行0タグ: " + rows[0].tagName +
          "\n行0クラス: " + (rows[0].className || "(なし)").toString().slice(0, 80)
        : "";
      var isResultPage = !document.querySelector("form input[name], form select");
      alert(
        "【AXLX REINS診断】\n" +
        "URL: " + location.pathname + "\n" +
        "CB数(全): " + cbAll + "  うちform内: " + cbInForm + "\n" +
        "検出行数: " + rows.length + "\n" +
        "有効行数: " + valid + "\n" +
        "tracked: " + tracked.length +
        sample + "\n\n" +
        (rows.length > 0
          ? "✅ 行を検出中 → ツールバーが表示されるはずです"
          : "⚠ 行が検出できません\n→ 検索ボタンを押して【結果ページ】で再度押してください\n→ 結果ページのURLを教えてもらえると修正できます")
      );
    });
    document.body.appendChild(btn);
  }

  // 初回スキャン + 動的ページ対応リトライ（REINSは遅延描画 / ページ遷移後に再描画）
  console.log("[AX-REINS] 起動 URL=" + location.pathname);
  ensureBar();  // 検索結果ページのみバーを表示（GBK001310では非表示）
  addDiagButton();
  inject();
  var retryCount  = 0;
  var lastPath    = location.pathname;
  var retryTimer = setInterval(function () {
    // SPA遷移検出: URLが変わったらリトライカウントをリセットして即inject
    if (location.pathname !== lastPath) {
      lastPath   = location.pathname;
      retryCount = 0;
      inject();
      return;
    }
    // 非結果ページは物件行なし → 正常。エラーにしない・カウントしない
    var NON_RESULT_PAGES = ["GBK001310"];
    if (NON_RESULT_PAGES.some(function(p) { return location.pathname.indexOf(p) !== -1; })) return;
    if (tracked.length > 0 || ++retryCount > 30) { // 最大60秒（30回×2秒）
      clearInterval(retryTimer);
      if (retryCount > 30) console.warn("[AX-REINS] リトライ上限到達: 行が見つかりませんでした");
      return;
    }
    if (retryCount % 5 === 0) console.log("[AX-REINS] リトライ中... (" + retryCount + "/30)");
    inject();
  }, 2000);
})();
