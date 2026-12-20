"use strict";
// score-overlay.js v1.0.0
// 物件検索結果にお客さん条件マッチ度スコアを表示するコンテンツスクリプト
// リアプロ / itandi BB / REINS の3サイト対応
// chrome.storage.session 経由で条件を受け取り、物件カードにバッジを注入する

(function () {
  /** ★ 2.8.378 ⑦-3: 重さの A/B 用。ページの localStorage に axlx_ab_overlays_off="1" がある時だけ点数を出さない（既定は出す） */
  try { if (localStorage.getItem("axlx_ab_overlays_off") === "1") return; } catch (_) {}
  const BADGE_CLASS = "axlx-score-badge";
  const BAR_ID      = "axlx-score-bar";

  let storedConditions   = null;
  let scoreTimer         = null;
  let observing          = false;
  let sentPropertiesList = null;  // null=未取得, Array=取得済み
  let sentFetching       = false; // 重複フェッチ防止フラグ
  let evalCache          = {};    // AI評価キャッシュ（キー: 顧客ID|物件名|号室|家賃 → 結果 or Promise）
                                  // MutationObserver 再実行での重複APIコールを防ぐ。顧客切替時にリセット
  let patternHints       = [];    // 類似顧客の勝ちパターン（property_selection_patterns由来）。顧客切替でリセット
  let bandMeta           = null;  // 2026-09-29 v2.5.40 { at }: 条件（axlx_score_data）を書いた時刻（background が書く）
  let bandRun            = null;  // 2026-09-29 v2.5.40 { running, at, customerName, site }: 一括の回の始まり・終わり（background が書く）

  // ── HTML エスケープ ─────────────────────────────────────────────
  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  // ── サイト判定 ────────────────────────────────────────────────
  function getSite() {
    var h = location.hostname;
    if (h.includes("realnetpro")) return "realpro";
    if (h.includes("itandibb"))   return "itandi";
    if (h.includes("reins.jp"))   return "reins";
    return null;
  }

  // ── 物件カード要素を探す（サイト別） ─────────────────────────
  function findPropertyContainers() {
    var site = getSite();

    // ── リアプロ: "印刷用PDF" テキストから親カードを探す ────────
    if (site === "realpro") {
      var cards = new Set();
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (!node.textContent.includes("印刷用PDF")) continue;
        var el = node.parentElement;
        for (var i = 0; i < 12 && el && el !== document.body; i++, el = el.parentElement) {
          // 十分な高さ・幅を持つコンテナを物件カードとみなす
          if (el.offsetHeight > 120 && el.offsetWidth > 200) {
            cards.add(el);
            break;
          }
        }
      }
      return Array.from(cards);
    }

    // ── itandi BB: "物件資料" ボタンから /properties/ID を含む親行を探す ─
    if (site === "itandi") {
      var cards = new Set();
      Array.from(document.querySelectorAll("button")).forEach(function (btn) {
        if (btn.textContent.trim() !== "物件資料") return;
        var el = btn.parentElement;
        for (var i = 0; i < 14 && el && el !== document.body; i++, el = el.parentElement) {
          var links = el.querySelectorAll("a[href]");
          for (var j = 0; j < links.length; j++) {
            if (/\/properties\/\w+/.test(links[j].getAttribute("href") || "")) {
              cards.add(el);
              return;
            }
          }
        }
      });
      // フォールバック: 家賃っぽいテキストを持つ大きめのカード系要素
      if (cards.size === 0) {
        var fallbacks = document.querySelectorAll(
          "[class*='property-card'],[class*='PropertyCard'],[class*='bukken'],[class*='room-list-item'],[class*='list-item']"
        );
        Array.from(fallbacks).forEach(function (el) {
          if (el.offsetHeight > 60 && el.offsetWidth > 200) cards.add(el);
        });
      }
      return Array.from(cards);
    }

    // ── REINS: .p-table-body-row（reins-bulk-dl.jsと同じ探索ロジック） ─
    if (site === "reins") {
      var rows = Array.from(document.querySelectorAll(".p-table-body-row"));
      if (rows.length === 0) {
        rows = Array.from(document.querySelectorAll(
          "[class*='table-body-row'],[class*='datatable-row'],[class*='p-row-odd'],[class*='p-row-even']"
        ));
      }
      if (rows.length === 0) {
        rows = Array.from(document.querySelectorAll("[data-p-index]")).filter(function (el) {
          var r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
      }
      if (rows.length === 0) {
        rows = Array.from(document.querySelectorAll("[aria-rowindex]")).filter(function (el) {
          var r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
      }
      return rows;
    }

    return [];
  }

  // ── スコア計算（テキストパース・API不要・ゼロコスト） ────────
  function scoreFromText(text, c) {
    var score = 0;
    var t = text.replace(/\s+/g, " ");

    // 家賃を先にパース（初期費用計算でも再利用）
    var rentMatch = t.match(/([0-9]+(?:\.[0-9]+)?)\s*万/);
    var rent = rentMatch ? parseFloat(rentMatch[1]) * 10000 : 0;

    // 管理費・共益費を抽出して家賃に加算（予算比較は管理費込みで行う）
    var adminFeeMatch = t.match(/(?:管理費|共益費)[^0-9]*([0-9,]+)\s*円/);
    var adminFee = adminFeeMatch ? parseInt(adminFeeMatch[1].replace(/,/g, ''), 10) : 0;
    var effectiveRent = rent + adminFee;

    // ── 家賃チェック (30点・割合採点) ─────────────────────────
    // 上限に対する割合でグラデーション → ADの価値が2000円差より大きくなるよう設計
    if (c.rent_max) {
      if (effectiveRent) {
        var ratio = effectiveRent / c.rent_max;
        if      (ratio <= 0.85) score += 30; // 15%以上余裕 → 満点
        else if (ratio <= 0.90) score += 28; // 10〜15%余裕
        else if (ratio <= 0.95) score += 26; // 5〜10%余裕
        else if (ratio <= 1.00) score += 24; // 上限ぴったり〜5%余裕
        else if (ratio <= 1.05) score += 15; // 5%以内オーバー → 半点
        else if (ratio <= 1.10) score += 7;  // 10%以内オーバー → 低点
        // 10%超オーバー → 0点（加点なし）
      } else {
        score += 15; // 家賃情報なし → 中間点
      }
    } else {
      score += 30; // 条件なし → 満点
    }

    // ── 駅徒歩チェック (25点) ─────────────────────────────────
    if (c.walk_minutes) {
      var m2 = t.match(/徒歩\s*([0-9]+)\s*分/);
      if (m2) {
        var walk = parseInt(m2[1]);
        if (walk <= c.walk_minutes) score += 25;
        else if (walk <= c.walk_minutes + 3) score += 12;
      } else {
        score += 12; // 徒歩情報なし → 中間点
      }
    } else {
      score += 25;
    }

    // ── 間取りチェック (20点) ─────────────────────────────────
    if (c.floor_plan) {
      var isAtLeast = c.floor_plan.includes('以上');
      var fpBaseNum = parseInt((c.floor_plan.match(/^([0-9]+)/) || [])[1] || '0', 10);
      var tFpMatch = t.match(/([0-9]+)\s*(?:SLDK|SDK|LDK|DK|K|R)/i);
      var tFpNum = tFpMatch ? parseInt(tFpMatch[1], 10) : 0;
      if (t.includes(c.floor_plan)) {
        score += 20; // 完全一致
      } else if (isAtLeast && fpBaseNum > 0 && tFpNum >= fpBaseNum) {
        score += 18; // 「以上」条件を満たす（例: 「1LDK以上」に2DKが該当）
      } else if (!isAtLeast && fpBaseNum > 0 && tFpNum === fpBaseNum) {
        score += 10; // 部屋数一致（タイプ違い）
      } else {
        score += 5;
      }
    } else {
      score += 20;
    }

    // ── 築年数チェック (15点・割合採点) ─────────────────────────
    // 希望内なら新しい方が少し高い。スプレッド3点のみ → ADが築年数差を上回る
    if (c.building_age) {
      if (t.includes("新築")) {
        score += 15;
      } else {
        var m3 = t.match(/築([0-9]+)年/);
        if (m3) {
          var age = parseInt(m3[1]);
          if      (age <= 3)                     score += 15; // 3年以内 → 満点
          else if (age <= c.building_age * 0.50) score += 14; // 上限の半分以下
          else if (age <= c.building_age * 0.75) score += 13; // 上限の3/4以下
          else if (age <= c.building_age)        score += 12; // 上限ぴったり
          else if (age <= c.building_age + 3)    score +=  6; // 3年オーバー
          // 3年超オーバー → 0点（加点なし）
        } else {
          score += 8; // 築年数情報なし → 中間点
        }
      }
    } else {
      score += 15;
    }

    // ── 広さチェック (10点) ───────────────────────────────────
    if (c.area_min) {
      var m4 = t.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:㎡|m²|平米)/);
      if (m4) {
        var area = parseFloat(m4[1]);
        if (area >= c.area_min) score += 10;
        else if (area >= c.area_min * 0.9) score += 5;
      } else {
        score += 5; // 広さ情報なし → 中間点
      }
    } else {
      score += 10;
    }

    // ── AD（広告料）ボーナス (+最大15点) ────────────────────────
    // AD高い = 報酬増 + 初期費用割引原資 → 家賃差・築年数差より優先
    var adPct = -1;
    var adMo = t.match(/\bAD\s*([0-9]+(?:\.[0-9]+)?)\s*(?:ヶ月|ヵ月|カ月|か月|ケ月)/i);
    var adPctM = t.match(/\bAD\s*([0-9]+(?:\.[0-9]+)?)\s*%/i);
    if (adMo)   adPct = parseFloat(adMo[1]) * 100;
    else if (adPctM) adPct = parseFloat(adPctM[1]);
    // 2026-09-24 竹内「AD の価値をもっと上げる。AD は報酬なので重要。2ヶ月以上（200%以上）なら追加で点数を上げる」
    if      (adPct >= 300) score += 30;
    else if (adPct >= 200) score += 25;
    else if (adPct >= 150) score += 15;
    else if (adPct >= 100) score += 10;
    else if (adPct >=  50) score +=  5;

    // ── 敷金礼金・初期費用チェック ───────────────────────────────
    // 礼金月数をパース
    var mReiMo   = t.match(/礼[金]?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:ヶ月|ヵ月|カ月|か月|ケ月)/);
    var reiZeroT = /礼[金]?\s*(?:なし|0\s*万?|0\.0\s*万?)/.test(t);
    var reiMonths = mReiMo ? parseFloat(mReiMo[1]) : (reiZeroT ? 0 : null);
    // 敷金月数をパース
    var mShikiMo   = t.match(/敷[金]?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:ヶ月|ヵ月|カ月|か月|ケ月)/);
    var shikiZeroT = /敷[金]?\s*(?:なし|0\s*万?|0\.0\s*万?)/.test(t);
    var shikiMonths = mShikiMo ? parseFloat(mShikiMo[1]) : (shikiZeroT ? 0 : null);

    var shikiZero = shikiMonths === 0;
    var reiZero   = reiMonths === 0;

    // 敷礼ゼロボーナス（prefer_no_shikirei = 初期費用抑えたいお客さんはより高点）
    if (c.prefer_no_shikirei) {
      if (shikiZero && reiZero) score += 10; // 敷礼両方0 → +10点
      else if (reiZero)         score +=  4; // 礼金のみ0 → +4点
    } else {
      if (shikiZero && reiZero) score +=  5; // 敷礼両方0 → +5点
      else if (reiZero)         score +=  2; // 礼金のみ0 → +2点
    }

    // 初期費用オーバーペナルティ（initial_cost_limit がある場合）
    // 概算: 家賃×(敷金+礼金+仲介手数料1)+固定費3万 が上限超えたらマイナス
    if (c.initial_cost_limit && rent) {
      var ri = reiMonths !== null ? reiMonths : 1;     // 不明→1ヶ月と仮定
      var si = shikiMonths !== null ? shikiMonths : 1;  // 不明→1ヶ月と仮定
      var estimatedInitial = rent * (si + ri + 1.0) + 30000;
      if (estimatedInitial > c.initial_cost_limit) {
        score -= 15; // 初期費用オーバー → 大幅ペナルティ
      }
    }

    // ng_points ペナルティ
    if (c && c.ng_points) {
      var ngWords = c.ng_points.split(/[\s、。,，]+/).filter(function(w){ return w.length > 0; });
      for (var i = 0; i < ngWords.length; i++) {
        if (text.includes(ngWords[i])) score = Math.max(0, score - 10);
      }
    }

    return score;
  }

  // ── スコアに対応する色とラベル ───────────────────────────────
  function scoreStyle(s) {
    if (s >= 105) return { bg: "#6a1b9a", label: "★" }; // 紫: 105点超（AD+敷礼0 超おすすめ）
    if (s >= 85)  return { bg: "#2e7d32", label: "◎" }; // 緑: 85点以上
    if (s >= 70)  return { bg: "#1565c0", label: "○" }; // 青: 70点以上
    if (s >= 55)  return { bg: "#e65100", label: "△" }; // 橙: 55点以上
    return        { bg: "#b71c1c", label: "×" };         // 赤: 55点未満
  }

  // ── バッジを物件カードに注入 ─────────────────────────────────
  function injectBadge(el, score) {
    var st = scoreStyle(score);
    // 2026-10-06 v2.5.72: 同じ札が1つだけ付いていれば何もしない（旧は毎回外して付け直し＝自分の見張りが反応して 900ms ごとに回り続けた）
    var olds = el.querySelectorAll("." + BADGE_CLASS);
    if (olds.length === 1 && olds[0].textContent === st.label + " " + score + "点") return;
    // 既存バッジを削除（重複防止）
    olds.forEach(function (b) { b.remove(); });

    var badge = document.createElement("span");
    badge.className = BADGE_CLASS;
    badge.style.cssText = [
      "background:" + st.bg + ";color:#fff;",
      "font-size:12px;font-weight:700;",
      "padding:2px 10px;border-radius:10px;",
      "display:inline-block;margin:3px 4px 3px 0;",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;",
      "box-shadow:0 1px 4px rgba(0,0,0,0.25);",
      "white-space:nowrap;vertical-align:middle;",
      "position:relative;z-index:10;flex-shrink:0;",
    ].join("");
    badge.textContent = st.label + " " + score + "点";
    badge.title = "おすすめ度: " + score + "点\n(家賃30 + 徒歩25 + 間取20 + 築年15 + 広さ10)\n(AD2ヶ月+=15, AD1.5+=12, AD1ヶ月+=10, AD0.5+=5)\n(敷礼0=+10/+5, 礼金0=+4/+2)\n(初期費用オーバー=-15)";

    if (el.firstChild) {
      el.insertBefore(badge, el.firstChild);
    } else {
      el.appendChild(badge);
    }
  }

  // ── 送済みバッジを物件カードに注入 ──────────────────────────
  var DUP_BADGE_CLASS = "axlx-dup-badge";

  // kind: "pickup"（ピックアップで送信）| "recommend"（オススメで送信）| "sent"（送信）| "shared"（グループに共有のみ）
  //   位置・形・大きさは今のまま。色と文言だけ種類で変える（2026-09-24・v2.5.14）
  var DUP_BADGE_STYLE = {
    pickup:    { bg: "#2e7d32", text: "🟢ピックアップ送信 ", how: "ピックアップで送信" },
    recommend: { bg: "#1565c0", text: "🔵オススメ送信 ",     how: "オススメで送信" },
    sent:      { bg: "#c62828", text: "送済み ",             how: "送信" },
    shared:    { bg: "#757575", text: "⚪共有のみ ",         how: "グループに共有のみ・お客様には未送付" },
  };
  function injectDupBadge(el, sentAt, kind) {
    var d   = new Date(sentAt);
    var lbl = (d.getMonth() + 1) + "月" + d.getDate() + "日";
    var st  = DUP_BADGE_STYLE[kind] || DUP_BADGE_STYLE.sent;
    // v2.5.72: 同じ札があれば付け直さない（見張りの回り続けを止める）
    var olds = el.querySelectorAll("." + DUP_BADGE_CLASS);
    if (olds.length === 1 && olds[0].textContent === st.text + lbl) return;
    olds.forEach(function (b) { b.remove(); });

    var badge = document.createElement("span");
    badge.className = DUP_BADGE_CLASS;
    badge.style.cssText = [
      "background:" + st.bg + ";color:#fff;",
      "font-size:11px;font-weight:700;",
      "padding:2px 8px;border-radius:10px;",
      "display:inline-block;margin:3px 4px 3px 0;",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;",
      "box-shadow:0 1px 4px rgba(0,0,0,0.3);",
      "white-space:nowrap;vertical-align:middle;",
      "position:relative;z-index:11;flex-shrink:0;",
    ].join("");
    badge.textContent = st.text + lbl;
    badge.title       = "この物件は " + lbl + " に" + st.how;

    // スコアバッジの直後に挿入（なければ先頭）
    var scoreBadge = el.querySelector("." + BADGE_CLASS);
    if (scoreBadge && scoreBadge.nextSibling) {
      el.insertBefore(badge, scoreBadge.nextSibling);
    } else if (scoreBadge) {
      el.appendChild(badge);
    } else if (el.firstChild) {
      el.insertBefore(badge, el.firstChild);
    } else {
      el.appendChild(badge);
    }
  }

  // ── 号室番号をカードテキストから抽出 ──────────────────────
  function extractRoomNo(text) {
    // "101号室", "B202号室", "1-201号室" など
    var m = text.match(/([A-Za-z0-9\-]{1,6})\s*号室/);
    if (m) return m[1] + "号室";
    // 4桁数字 (e.g. "0101") — REINS 等で号室表記なしの場合
    var m2 = text.match(/\b(0[1-9]\d{2}|\d{3,4})\b/);
    return m2 ? m2[1] : null;
  }

  // ── 送済みリストをAPIから1回だけ取得 ─────────────────────
  function fetchSentProperties(propertyCustomerId) {
    if (sentFetching || !propertyCustomerId) return;
    sentFetching       = true;
    sentPropertiesList = null;

    var url = "https://sumora-ai-ui.vercel.app/api/check-property-duplicate" +
              "?property_customer_id=" + encodeURIComponent(String(propertyCustomerId));
    fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        sentPropertiesList = Array.isArray(data.list) ? data.list : [];
        sentFetching       = false;
        if (sentPropertiesList.length > 0) runDupCheck();
      })
      .catch(function () {
        sentPropertiesList = [];
        sentFetching       = false;
      });
  }

  // ── 検索フォームにお客さんの条件を自動入力（リアプロ・itandi・REINS対応） ─
  function autoFillSearchForm(conditions) {
    if (!conditions) return;
    var site = getSite();
    if (!site) return;

    var filled = false;

    // 家賃上限
    if (conditions.rent_max) {
      var rentInput = document.querySelector(
        'input[name*="rent_max"], input[name*="賃料上限"], input[placeholder*="賃料上限"], input[id*="rent_max"]'
      );
      if (rentInput) {
        rentInput.value = Math.floor(conditions.rent_max / 1000).toString();
        rentInput.dispatchEvent(new Event("change", { bubbles: true }));
        filled = true;
      }
    }
    // エリア（テキスト入力）
    if (conditions.area) {
      var areaInput = document.querySelector(
        'input[name*="area"], input[name*="エリア"], input[placeholder*="エリア"]'
      );
      if (areaInput) {
        areaInput.value = conditions.area;
        areaInput.dispatchEvent(new Event("input", { bubbles: true }));
        filled = true;
      }
    }
    // 駅徒歩（条件以下で最大の選択肢を選ぶ）
    if (conditions.walk_minutes) {
      var walkSelect = document.querySelector('select[name*="walk"], select[name*="徒歩"]');
      if (walkSelect) {
        var opts = Array.from(walkSelect.options).filter(function (o) {
          var v = parseInt(o.value, 10);
          return !isNaN(v) && v <= conditions.walk_minutes;
        });
        var best = opts.length > 0 ? opts[opts.length - 1] : null;
        if (best) {
          walkSelect.value = best.value;
          walkSelect.dispatchEvent(new Event("change", { bubbles: true }));
          filled = true;
        }
      }
    }

    if (filled) {
      console.log("[score-overlay] 検索条件を自動入力しました:", conditions);
    }
  }

  // ── 物件をAIスコアで評価する（evaluate-property API呼び出し） ───────
  async function evaluateProperty(propertyCustomerId, propertyInfo) {
    try {
      var res = await fetch("https://sumora-ai-ui.vercel.app/api/evaluate-property", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ property_customer_id: propertyCustomerId, property: propertyInfo }),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  // ── カードテキストから evaluate-property 用の物件情報を抽出 ──────────
  function extractPropertyInfo(card) {
    var text = (card.innerText || "").trim();
    var t = text.replace(/\s+/g, " ");

    // 物件名: カードテキストの先頭行（自前バッジの文言は除外）
    var lines = text.split("\n").map(function (s) { return s.trim(); }).filter(function (s) {
      return s &&
        !/^[◎○△×]\s*[0-9]+点/.test(s) &&  // スコアバッジ
        !/^(送済み|🟢|🔵|⚪)/.test(s) &&     // 送済みバッジ（経路別・v2.5.14）
        !/^★/.test(s);                     // AI評価バッジ
    });
    var cardName = (lines[0] || "").slice(0, 60);

    var cardRoomNo = extractRoomNo(text) || "";

    var mRent = t.match(/([0-9]+(?:\.[0-9]+)?)\s*万/);
    var cardRent = mRent ? Math.round(parseFloat(mRent[1]) * 10000) : null;

    var mFp = t.match(/([0-9]+\s*(?:SLDK|SDK|LDK|DK|K|R))(?![A-Za-z])/i) || t.match(/(ワンルーム)/);
    var cardFloorPlan = mFp ? mFp[1].replace(/\s/g, "") : null;

    var mWalk = t.match(/徒歩\s*([0-9]+)\s*分/);
    var cardWalkMins = mWalk ? parseInt(mWalk[1], 10) : null;

    var mAreaSqm = t.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:㎡|m²|平米)/);
    var cardAreaSqm = mAreaSqm ? parseFloat(mAreaSqm[1]) : null;

    // AD（広告料）: "AD1ヶ月" / "AD100%" 等
    var cardAdMonths = null;
    var mAd = t.match(/AD\s*[:：]?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:ヶ月|ヵ月|カ月|か月|ケ月)/i);
    var mAdPct = t.match(/AD\s*[:：]?\s*([0-9]+(?:\.[0-9]+)?)\s*[%％]/i);
    if (mAd) cardAdMonths = parseFloat(mAd[1]);
    else if (mAdPct) cardAdMonths = parseFloat(mAdPct[1]) / 100;

    return {
      name: cardName,
      room_no: cardRoomNo,
      rent: cardRent,
      floor_plan: cardFloorPlan,
      walk_minutes: cardWalkMins,
      area_sqm: cardAreaSqm,
      ad_months: cardAdMonths,
    };
  }

  // ── AI評価バッジを物件カードに注入 ──────────────────────────
  var EVAL_BADGE_CLASS = "sumora-score-badge";

  function injectEvalBadge(card, result) {
    var existingBadge = card.querySelector("." + EVAL_BADGE_CLASS);
    // v2.5.72: 同じ点の札があれば付け直さない（card.style.position の書き直しも content.js の見張りを起こしていた）
    var wantText = "★" + result.score + (result.is_duplicate ? " 送済" : "");
    if (existingBadge && existingBadge.textContent === wantText) return;
    if (existingBadge) existingBadge.remove();

    var badge = document.createElement("div");
    badge.className = EVAL_BADGE_CLASS;
    var scoreColor = result.score >= 70 ? "#22c55e" : result.score >= 40 ? "#f59e0b" : "#ef4444";
    badge.style.cssText =
      "position:absolute;top:4px;left:4px;background:" + scoreColor + ";color:#fff;" +
      "font-size:11px;font-weight:bold;padding:2px 6px;border-radius:4px;z-index:9999;line-height:1.4;";
    badge.textContent = "★" + result.score;
    if (result.is_duplicate) badge.textContent += " 送済";
    var ngFlags = result.ng_flags || [];
    var hints   = result.pattern_hints || [];
    var titleParts = [];
    if (ngFlags.length > 0) {
      badge.style.textDecoration = "line-through";
      titleParts.push("NG: " + ngFlags.join(", "));
    }
    if (hints.length > 0) titleParts.push("刺さるポイント: " + hints.join(" · "));
    if (titleParts.length > 0) badge.title = titleParts.join("\n");
    if (card.style.position !== "relative") card.style.position = "relative";
    card.appendChild(badge);
  }

  // ── 全カードにAI評価スコアを適用（evaluate-property API） ────────
  function runAiEvaluation() {
    if (!storedConditions || !storedConditions.property_customer_id) return;
    // 2026-10-06 v2.5.72 竹内「スタッフが押して検索しているのに、自動検索のときと同じくらい重い…最近の仕様にあわせる」:
    //   案内モード（既定 ON・自動の検索は一時停止中）では行ごとの AI 評価（/api/evaluate-property＝1行ごとに DeepSeek）を呼ばない。
    //   今の判定は bulk-dl のブレインの下見（🧠 点・通す/保留/外す・送る時と同じ判定）で、印刷用PDF の光もそれを見る。
    //   案内モードを OFF（今まで通り拡張が入力）にした時だけ今まで通り呼ぶ
    if (guideModeOn()) return;
    var pcid = storedConditions.property_customer_id;
    var cards = findPropertyContainers();

    cards.forEach(function (card) {
      var text = (card.innerText || "").trim();
      if (text.length < 20) return;

      var info = extractPropertyInfo(card);
      if (info.rent == null) return; // rent は API 必須項目（無いと400）

      var key = pcid + "|" + info.name + "|" + info.room_no + "|" + info.rent;
      var cached = evalCache[key];
      if (cached && typeof cached.then === "function") return; // フェッチ中
      if (cached && cached.failed) return;                     // 失敗済み → 再試行しない
      if (cached) { injectEvalBadge(card, cached); return; }   // キャッシュ → バッジ再注入のみ

      evalCache[key] = evaluateProperty(pcid, {
        name: info.name,
        room_no: info.room_no,
        rent: info.rent,
        floor_plan: info.floor_plan || undefined,
        walk_minutes: info.walk_minutes || undefined,
        area_sqm: info.area_sqm || undefined,
        ad_months: info.ad_months || undefined,
      }).then(function (result) {
        if (!result || typeof result.score !== "number") {
          evalCache[key] = { failed: true };
          return;
        }
        evalCache[key] = result;
        injectEvalBadge(card, result);
        // 初回のみ: 類似顧客の勝ちパターンをキャプチャして条件バーを更新
        if (patternHints.length === 0 && result.pattern_hints && result.pattern_hints.length > 0) {
          patternHints = result.pattern_hints;
          showConditionBar();
        }
      });
    });
  }

  // ── 全カードに送済みバッジを適用 ─────────────────────────
  // 2026-09-24 竹内「ここと拡張ツールも連携されてかなり効率の良いサイクルとなる」（v2.5.14）:
  //   旧は号室だけで照合していた（101号室はどの建物にもある＝別の建物に「送済み」が出る・DB の号室は 0.1% しか無く殆ど出ない）。
  //   → API が返す name_key（物件名の鍵）でカードの行・セルの先頭を照合し（v2.5.15）、号室が両方ある時だけ号室でも絞る。
  //   ⚠ nameKey は app/lib/sent-delivery.ts の badgeNameKey と同じ3行（片方だけ変えない）。
  //     照合（nameStartsToken）は同じ決まり（NFKC・小文字・空白と「・･」を飛ばす）で1文字ずつ比べる。nameKey 自体は鍵の作り方の控え
  function nameKey(s) {
    var k = String(s || "").normalize("NFKC").toLowerCase().replace(/[\s・･]/g, "");
    return k.length >= 3 ? k : "";
  }
  // 号室を「数字だけ・先頭の0を除く」に揃える（サーバーの normalizeRoomNo と同じ形。"0101"・"101号室"・"B101号室" → "101"）
  function roomKey(s) {
    var m = String(s || "").normalize("NFKC").match(/([0-9]{1,5})\s*(?:号室)?\s*$/);
    return m ? m[1].replace(/^0+(?=\d)/, "") : "";
  }
  // カードの本文を行・セルに切る（NFKC・小文字。空白は残す＝名前の終わりの目印に使う）
  function cardTokens(text) {
    return String(text || "").normalize("NFKC").toLowerCase().split(/[\n\t]+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s && s.length <= 120; });
  }
  // token の先頭から key（空白と「・･」を除いた名前の鍵）が始まり、その直後で名前が終わっているか。
  //   名前の終わり = 行末・空白・号室らしい数字（3〜5桁）・記号や括弧。英字・かな・漢字・短い数字が続けば別の名前（vi→viii・グランツ→グランツ上新庄）
  function nameStartsToken(token, key) {
    var i = 0, j = 0;
    while (i < token.length && j < key.length) {
      var c = token.charAt(i);
      if (/[\s・･]/.test(c)) { i++; continue; }
      if (c !== key.charAt(j)) return false;
      i++; j++;
    }
    if (j < key.length) return false;
    var rest = token.slice(i);
    if (!rest || /^\s/.test(rest)) return true;
    rest = rest.replace(/^[・･]+/, "");
    if (/^[0-9]{3,5}(?![0-9])/.test(rest)) return true;
    return /^[^0-9a-z぀-ヿ㐀-鿿ｦ-ﾟ々〆]/.test(rest);
  }
  // 当たった行が複数ある時の1件（sent-delivery.ts の pickBadge と同じ決まり: オススメ＞ピックアップ＞送付＞共有のみ・同じ種類なら新しい方）
  var BADGE_PRIORITY = { recommend: 4, pickup: 3, sent: 2, shared: 1 };
  function pickBadgeRow(rows) {
    var best = null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var k = r.kind || "sent";
      if (!best) { best = r; continue; }
      var bk = best.kind || "sent";
      var pd = (BADGE_PRIORITY[k] || 0) - (BADGE_PRIORITY[bk] || 0);
      if (pd > 0 || (pd === 0 && Date.parse(r.sent_at || "") > Date.parse(best.sent_at || ""))) best = r;
    }
    return best;
  }

  function runDupCheck() {
    if (!sentPropertiesList || sentPropertiesList.length === 0) return;
    // 古い API の応答（name_key が無い）なら、今までの号室だけの照合に戻す（後方互換）
    var hasNameKey = sentPropertiesList.some(function (r) { return typeof r.name_key === "string"; });
    var cards = findPropertyContainers();
    cards.forEach(function (card) {
      var text   = (card.innerText || "").trim();
      var roomNo = extractRoomNo(text);
      if (!hasNameKey) {
        if (!roomNo) return;
        var rn = roomNo.trim().toLowerCase();
        for (var i = 0; i < sentPropertiesList.length; i++) {
          var row = sentPropertiesList[i];
          if (row.room_no && row.room_no.trim().toLowerCase() === rn) { injectDupBadge(card, row.sent_at, "sent"); return; }
        }
        return;
      }
      var cardRoom = roomNo ? roomKey(roomNo) : "";
      // v2.5.15（反証）: 本文全体への部分一致だと「スプランディッド新大阪vi」が「…viii」のカードに、
      //   「グランツ」が「エスリード弁天町グランツ」「グランツ上新庄」に当たっていた（60日の名前キーで195種類・435組）。
      //   → カードの本文を行・セル（改行・タブ）に切り、その**先頭から**名前が始まり、名前の直後で名前が終わっている時だけ当てる
      var tokens = cardTokens(text);
      var hits = sentPropertiesList.filter(function (r) {
        if (!r.name_key || r.name_key.length < 3) return false;
        var nameHit = false;
        for (var ti = 0; ti < tokens.length; ti++) { if (nameStartsToken(tokens[ti], r.name_key)) { nameHit = true; break; } }
        if (!nameHit) return false;
        if (r.room_key && cardRoom) return r.room_key === cardRoom;   // 両方ある時だけ号室で絞る（片方しか無ければ建物単位）
        return true;
      });
      // 当たった名前が別の当たった名前に含まれる時は長い方だけを採る（vi と viii の両方を送った時に viii のカードで vi を採らない）
      hits = hits.filter(function (r) {
        return !hits.some(function (o) { return o.name_key.length > r.name_key.length && o.name_key.indexOf(r.name_key) !== -1; });
      });
      if (hits.length === 0) return;
      var best = pickBadgeRow(hits);
      if (best) injectDupBadge(card, best.sent_at, best.kind || "sent");
    });
  }

  // ── リアプロのDOM構造からAD列の値を取得 ────────────────────
  // 問題: card.innerText では「AD」ヘッダー(th)と「3ヶ月」セル(td)が離れており
  //        /\bAD\s*3ヶ月/ 正規表現がマッチしない。DOM構造から直接取得する。
  function extractAdMonthsFromRealproDom(cardEl) {
    // AD列ヘッダー(th)を探してその列インデックスを特定
    var adTh = null;
    var ths = cardEl.querySelectorAll("th");
    for (var i = 0; i < ths.length; i++) {
      if (ths[i].textContent.replace(/\s+/g, "").toUpperCase() === "AD") {
        adTh = ths[i]; break;
      }
    }
    if (!adTh) return null;

    var adThRow = adTh.parentElement;
    var adThIdx = Array.from(adThRow.children).indexOf(adTh);
    var table = adThRow.closest("table");
    if (!table) return null;

    // データ行からAD値を取得（複数部屋があれば最高値を返す）
    var best = null;
    var rows = table.querySelectorAll("tr");
    for (var ri = 0; ri < rows.length; ri++) {
      var tds = rows[ri].querySelectorAll("td");
      if (tds.length <= adThIdx) continue;
      var txt = tds[adThIdx].textContent.trim();
      var mMo = txt.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:ヶ月|ヵ月|カ月|か月|ケ月)/);
      if (mMo) { var v = parseFloat(mMo[1]); if (best === null || v > best) best = v; }
      var mPct = txt.match(/([0-9]+(?:\.[0-9]+)?)\s*[%％]/);
      if (mPct) { var v = parseFloat(mPct[1]) / 100; if (best === null || v > best) best = v; }
    }
    return best;
  }

  // ── 全物件カードにスコアを一括適用 ──────────────────────────
  function runScoring() {
    if (!storedConditions) return;
    var cards = findPropertyContainers();
    if (cards.length === 0) return;

    var site = getSite();
    var scored = 0;
    cards.forEach(function (card) {
      var text = (card.innerText || "").trim();
      if (text.length < 20) return;
      // リアプロ: DOM構造からAD値を取得してテキストに付加（innerTextではADヘッダーと値が離れるため正規表現不一致）
      if (site === "realpro") {
        var domAd = extractAdMonthsFromRealproDom(card);
        if (domAd !== null) text += " AD" + domAd + "ヶ月";
      }
      var score = scoreFromText(text, storedConditions);
      injectBadge(card, score);
      scored++;
    });

    if (scored > 0) {
      console.log("[AX-SCORE] " + scored + "件にスコアを表示");
    }
    // 送済みバッジも合わせて適用（フェッチ済みの場合のみ）
    runDupCheck();
    // AI評価スコアも合わせて適用（キャッシュ付き・重複APIコールなし）
    runAiEvaluation();
  }

  // ── 条件バー（ページ上部固定・お客さん名+条件一覧を表示） ───
  function showConditionBar() {
    if (!storedConditions) return;
    var c = storedConditions;

    var existing = document.getElementById(BAR_ID);
    if (existing) existing.remove();

    var conds = [];
    if (c.rent_max)     conds.push("家賃〜" + (c.rent_max / 10000) + "万");
    if (c.walk_minutes) conds.push("徒歩" + c.walk_minutes + "分");
    if (c.floor_plan)   conds.push(c.floor_plan);
    if (c.building_age) conds.push("築" + c.building_age + "年");
    if (c.area_min)     conds.push(c.area_min + "㎡〜");
    // 2026-09-24 竹内「ブレインモードも更新日ちゃんと分かるように」: 検索に効いている更新日の絞りと前回出した日
    if (c.rp_update_days) conds.push("更新" + c.rp_update_days + "日内" + (c.last_touch_date ? "(前回" + String(c.last_touch_date).slice(5).replace("-", "/") + ")" : ""));
    else if (c.last_touch_date) conds.push("更新日:絞らず");
    else if ("last_touch_date" in c) conds.push("初回(更新日なし)");

    // 2026-09-29 v2.5.40 竹内「ブレインのAIX検索モードが隼斗さんで止まってしまっている」: 実は 10:57 に検索は終わっていて、
    //   この帯（axlx_score_data）が消されずに、後で開いたリアプロ・ITANDI のどのページにも出ていた（固まって見えた）。
    //   → 帯に「▶ 一括検索中（誰・どこ）」か「待機中・最終の条件 hh:mm」を出し、待機中は薄い色にする（今のページの検索とは関係ない印）。
    //   状態は background が chrome.storage.session に書く（axlx_run_state＝一括の回の始まり・終わり／axlx_score_meta＝条件を書いた時刻）
    var SC = (typeof self !== "undefined" && self.AxlxSnapshotCore) || null;
    var st = SC ? SC.bandStatus(bandMeta, bandRun, Date.now()) : { state: "idle", label: "" };
    var idle = st.state !== "running";

    var bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.setAttribute("data-state", st.state);
    bar.style.cssText = [
      "position:fixed;top:0;left:50%;transform:translateX(-50%);",
      "z-index:2147483640;",
      idle ? "background:rgba(71,85,105,0.82);color:#f1f5f9;" : "background:rgba(13,27,62,0.94);color:#fff;",
      "padding:5px 14px;border-radius:0 0 10px 10px;",
      "font-size:12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;",
      "display:flex;align-items:center;gap:8px;flex-wrap:nowrap;",
      "box-shadow:0 2px 10px rgba(0,0,0,0.4);",
      "max-width:800px;",
    ].join("");

    var hintsHtml = patternHints.length > 0
      ? "<span style='font-size:10px;color:#ffd54f;background:rgba(255,213,79,0.15);padding:1px 8px;border-radius:10px;flex-shrink:0;white-space:nowrap;'>&#128161;&nbsp;" +
        patternHints.slice(0, 3).map(esc).join("&nbsp;&#183;&nbsp;") + "</span>"
      : "";

    var stateHtml = st.label
      ? "<span id='axlx-score-state' style='flex-shrink:0;font-size:10px;font-weight:700;padding:1px 7px;border-radius:10px;white-space:nowrap;" +
        (idle ? "background:rgba(255,255,255,0.18);color:#e2e8f0;" : "background:#16a34a;color:#fff;") + "'>" + esc(st.label) + "</span>"
      : "";

    bar.innerHTML =
      stateHtml +
      "<span style='font-weight:700;color:" + (idle ? "#cbd5e1" : "#64b5f6") + ";flex-shrink:0;'>&#128100; " + esc(c.customer_name || "") + ":</span>" +
      "<span style='color:#e0e0e0;'>" + conds.map(esc).join("&nbsp;/&nbsp;") + "</span>" +
      hintsHtml +
      "<span style='margin-left:6px;display:flex;gap:3px;flex-shrink:0;'>" +
        "<span style='background:#2e7d32;color:#fff;font-size:10px;padding:1px 5px;border-radius:4px;'>&#9675;85+</span>" +
        "<span style='background:#1565c0;color:#fff;font-size:10px;padding:1px 5px;border-radius:4px;'>&#9675;70+</span>" +
        "<span style='background:#e65100;color:#fff;font-size:10px;padding:1px 5px;border-radius:4px;'>&#9651;55+</span>" +
        "<span style='background:#b71c1c;color:#fff;font-size:10px;padding:1px 5px;border-radius:4px;'>&#215;-54</span>" +
      "</span>" +
      "<button id='axlx-score-close' style='margin-left:8px;background:none;border:none;color:#aaa;cursor:pointer;font-size:15px;padding:0 3px;line-height:1;flex-shrink:0;' title='閉じる'>&#10005;</button>";

    document.body.appendChild(bar);

    document.getElementById("axlx-score-close").addEventListener("click", function () {
      bar.remove();
    });
  }

  // ── chrome.storage.session から条件を読み込んでスコア実行 ───
  function loadAndScore() {
    if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.session) return;
    try {
      chrome.storage.session.get(["axlx_score_data", "axlx_score_meta", "axlx_run_state"], function (data) {
        if (!data || !data.axlx_score_data) return;
        storedConditions = data.axlx_score_data;
        bandMeta = data.axlx_score_meta || null;
        bandRun = data.axlx_run_state || null;
        // 顧客が変わった場合は送済みリスト・AI評価キャッシュをリセットしてフェッチ
        if (storedConditions.property_customer_id) {
          sentPropertiesList = null;
          sentFetching       = false;
          evalCache          = {};
          patternHints       = [];
          fetchSentProperties(storedConditions.property_customer_id);
          autoFillSearchForm(storedConditions);
        }
        showConditionBar();
        runScoring();
        startObserver();
      });
    } catch (e) {
      // ストレージ未対応環境は無視
    }
  }

  // ── MutationObserver: 検索結果が更新されたら自動でスコア再表示 ─
  /** 案内モード（realpro-guide.js が <html data-axlx-guide> に印・"0" の時だけ OFF） */
  function guideModeOn() {
    try { return document.documentElement.getAttribute("data-axlx-guide") !== "0"; } catch (_) { return true; }
  }
  var _scorePendingHidden = false;
  function scheduleScoring() {
    if (scoreTimer) clearTimeout(scoreTimer);
    scoreTimer = setTimeout(function () {
      scoreTimer = null;
      // 見えていないタブでは回さない（見えたら1回）
      if (document.hidden) { _scorePendingHidden = true; return; }
      runScoring();
    }, 900);
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && _scorePendingHidden) { _scorePendingHidden = false; runScoring(); } });
  function startObserver() {
    if (observing || !document.body) return;
    observing = true;
    var OM = (typeof self !== "undefined" ? self : window).AxlxOwnMut;
    var obs = new MutationObserver(function (muts) {
      if (!storedConditions) return;
      // 2026-10-06 v2.5.72: 拡張が書いた札・光・枠だけの変化には反応しない（旧は自分の札の付け直しに反応して回り続けた）
      if (OM && OM.onlyOwn(muts)) return;
      scheduleScoring();
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  // ── chrome.storage.onChanged: 顧客切り替え時に即反映 ────────
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== "session") return;
        // 2026-09-29 v2.5.40 一括の回の始まり・終わり／条件を書いた時刻 → 帯の状態の札だけ描き直す（出ている時だけ）
        if (changes.axlx_score_meta || changes.axlx_run_state) {
          if (changes.axlx_score_meta) bandMeta = changes.axlx_score_meta.newValue || null;
          if (changes.axlx_run_state) bandRun = changes.axlx_run_state.newValue || null;
          if (!changes.axlx_score_data && storedConditions && document.getElementById(BAR_ID)) showConditionBar();
        }
        if (!changes.axlx_score_data) return;
        storedConditions = changes.axlx_score_data.newValue;
        if (!storedConditions) return;
        // 顧客切り替えを検出したら送済みリスト・AI評価キャッシュをリセット・再フェッチ
        if (storedConditions.property_customer_id) {
          sentPropertiesList = null;
          sentFetching       = false;
          evalCache          = {};
          patternHints       = [];
          fetchSentProperties(storedConditions.property_customer_id);
          autoFillSearchForm(storedConditions);
        }
        showConditionBar();
        setTimeout(runScoring, 500);
        startObserver();
      });
    } catch (e) {
      // Extension context invalidated 等ではスキップ
    }
  }

  // ── chrome.runtime.onMessage: popup.js からの直接トリガー ───
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg) {
      if (msg.type !== "axlx-score-results") return;
      if (!msg.conditions) return;
      storedConditions = msg.conditions;
      try {
        if (chrome.storage && chrome.storage.session) {
          chrome.storage.session.set({ axlx_score_data: storedConditions });
        }
      } catch (e) { /* ignore */ }
      showConditionBar();
      setTimeout(runScoring, 300);
      startObserver();
    });
  }

  // ── 初期化 ───────────────────────────────────────────────────
  function init() {
    startObserver(); // 先にObserverを起動（ページロード中に条件が揃う前に結果が来る場合に備える）
    loadAndScore();  // ストレージから条件を非同期で読み込んでスコア実行
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
