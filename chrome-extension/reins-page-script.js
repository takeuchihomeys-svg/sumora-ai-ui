(function () {
  "use strict";

  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  // 2026-09-27 竹内「拡張ツールは人間らしい動きをするために全て時間ランダムにする」: human-wait.js（self.AxlxHumanWait）は
  //   reins-content.js が先にページへ入れる。読めない時は元の値で動く。
  //   _hd＝人の操作の間（0.8〜1.5倍）／_sd＝選択肢の読み込みなど画面が落ち着くのを待つ固定の秒数（元より短くしない）
  function _hd(ms) { var H = window.AxlxHumanWait; return H ? H.humanDelay(ms) : ms; }
  function _sd(ms) { var H = window.AxlxHumanWait; return H ? H.settleDelay(ms) : ms; }
  /** ★ 2.8.367: レインズの押しもカーソル→ためらい→click */
  function _reinsPress(el) {
    return new Promise(function (resolve) {
      if (!el) { resolve(false); return; }
      var P = window.AxlxPointerUi;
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

  // Vue対応 value setter（select/inputどちらも対応）
  function setVal(el, val) {
    if (!el) return;
    var proto = el.tagName === "SELECT"
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, String(val));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // インデックスでフォーム要素取得（input[text/number] + select）
  function getField(idx) {
    return document.querySelectorAll(
      'input[type="text"], input[type="number"], select'
    )[idx];
  }

  // selectをテキストで選択（Vueに通知）
  function selectByText(el, text) {
    if (!el || el.tagName !== "SELECT") return false;
    for (var i = 0; i < el.options.length; i++) {
      if (el.options[i].text.trim() === text) {
        setVal(el, el.options[i].value);
        return true;
      }
    }
    return false;
  }

  // チェックボックス（ラベル名で探す）
  function checkByLabel(text) {
    var labels = [].slice.call(document.querySelectorAll("label"));
    var found = labels.find(function (l) {
      return l.textContent.trim() === text;
    });
    if (!found) return false;
    var inp = found.querySelector('input[type="checkbox"]');
    if (!inp && found.htmlFor) inp = document.getElementById(found.htmlFor);
    if (inp && !inp.checked) return _reinsPress(found.htmlFor ? found : (inp.id && document.querySelector('label[for="' + inp.id + '"]')) || found);
    return true;
  }

  // 間取タイプ ラベルマッピング（半角→REINS表記の候補リスト・半角/全角両対応）
  var MADORI_LABELS = {
    "1R":   ["ワンルーム"],
    "R":    ["ワンルーム"],
    "K":    ["K", "Ｋ"],
    "1K":   ["K", "Ｋ"],
    "DK":   ["DK", "ＤＫ"],
    "1DK":  ["DK", "ＤＫ"],
    "LK":   ["LK", "ＬＫ"],
    "1LK":  ["LK", "ＬＫ"],
    "LDK":  ["LDK", "ＬＤＫ"],
    "1LDK": ["LDK", "ＬＤＫ"],
    "SK":   ["SK", "ＳＫ"],
    "SDK":  ["SDK", "ＳＤＫ"],
    "SLK":  ["SLK", "ＳＬＫ"],
    "SLDK": ["SLDK", "ＳＬＤＫ"],
  };

  // ── 検索の点検（2026-09-25 竹内「検索がちゃんとされていなかったら原因を見つけられるようにする」）──
  // popup が conditions._audit_run_id を載せた時（＝ブレインの時）だけ、検索ボタンを押す直前の入力欄（このファイルが値を入れる番号の欄）を
  // 読み戻し、fill-done の audit に載せる（reins-content.js が background に中継）。レインズは結果の自動送信が無いので件数は無い
  function _reReadForm() {
    var f = {};
    try {
      var val = function (idx) { var el = getField(idx); if (!el) return undefined; if (el.tagName === "SELECT") { var o = el.options[el.selectedIndex]; return o ? o.text : el.value; } return el.value; };
      var r = val(76); if (r !== undefined) f.rent_max = r;
      var rm = val(75); if (rm !== undefined) f.rent_min = rm;
      f.lines = [47, 54, 61].map(val).filter(function (x) { return x; }).slice(0, 3);
      f.stations = [48, 55, 62].map(val).filter(function (x) { return x; }).slice(0, 3);
      f.wards = [30, 36, 42].map(val).filter(function (x) { return x; }).slice(0, 3);
    } catch (e) { f.read_error = String((e && e.message) || e).slice(0, 100); }
    return f;
  }

  async function fill(cond) {
    var _doneSent = false;
    var _runId = cond && cond._audit_run_id ? cond._audit_run_id : null;
    var _audit = _runId ? { v: 1, site: "reins", search_clicked: null, form: null, stations_ok: [], stations_missing: [], lines_missing: [], click_fails: [], reset_fail: null, area_path: null, fallback: null, steps: [] } : null;
    var _sendDone = function(ok, reason) {
      if (_doneSent) return;
      _doneSent = true;
      var msg = { from: "aixlinx-fill-done" };
      if (!ok && reason) msg.error = String(reason).slice(0, 300);
      if (_runId) { msg.runId = _runId; msg.audit = _audit; }
      window.postMessage(msg, "*");
    };
    var watchdog = setTimeout(function() {
      console.warn("[AX] watchdog: 90s timeout — fill-done強制送信");
      _sendDone(false, "watchdog timeout");
    }, 90000);
    try {
    // 連続検索対応: 前回の条件をリセット
    var _resetBtn = [].slice.call(document.querySelectorAll("button, input[type='reset']")).find(function(b) {
      var t = (b.textContent || b.value || "").trim();
      var r = b.getBoundingClientRect();
      return ["条件全削除","条件クリア","全クリア","クリア"].indexOf(t) >= 0 && (r.width > 0 || r.height > 0);
    });
    if (_resetBtn) { await _reinsPress(_resetBtn); console.log("[AX] 条件リセット実行"); await sleep(_sd(600)); }

    // ── area_mode: webappトグル/ポップアップの明示指定が絶対ルール（自動判定より優先）──
    // "ward"    → 所在地入力のみ使用。沿線・駅の軸を完全に消す
    // "station" → 沿線・駅入力のみ使用。所在地の軸を完全に消す
    // "auto" / undefined → 何も消さない（従来動作）
    if (cond.area_mode === "ward") {
      cond.reins_station_pairs = [];
      cond.reins_line   = null;
      cond.station_name = null;
    } else if (cond.area_mode === "station") {
      cond.ward_name  = null;
      cond.ward_names = [];
    }
    if (_audit) _audit.area_path = (cond.ward_names && cond.ward_names.length) || cond.ward_name ? "area" : cond.reins_line ? "station" : "none";
    console.log("[AX] 場所モード判定(reins)", {
      area_mode: cond.area_mode, wards: cond.ward_names || cond.ward_name,
      line: cond.reins_line, pairs: cond.reins_station_pairs, station: cond.station_name });

    // 遅延レンダリング対策：最上部にスクロールして全フィールドを確実にレンダリング
    window.scrollTo(0, 0);
    await sleep(_sd(800));

    // ① 物件種別1 = 賃貸マンション (select index 5)
    // 入力ガイド（ペット相談等）はこの選択が完了していないと動かないため必ずwaitする
    selectByText(getField(5), "賃貸マンション");
    await sleep(_sd(600));

    // ② 所在地（ward_names）または 沿線名（reins_line）
    // 診断結果: 都道府県名[23,26,29] + 所在地名1[24,27,30] の3行構造
    // 行1=[23,24] / 行2=[26,27] / 行3=[29,30]
    if (cond.ward_names && cond.ward_names.length > 0) {
      // 複数区モード: 所在地1/2/3 に1区ずつ入力
      // 診断確定: 所在地1=[29,30] / 所在地2=[35,36] / 所在地3=[41,42]
      // 各セクション6要素(text×4 + SELECT×2)ずつ
      var rowBases = [29, 35, 41];
      for (var wi = 0; wi < cond.ward_names.length && wi < 3; wi++) {
        // 都道府県名（SELECTまたはtext）
        var kenEl = getField(rowBases[wi]);
        if (!selectByText(kenEl, "大阪府")) setVal(kenEl, "大阪府");
        await sleep(_sd(800)); // 所在地名1のSELECTオプションが読み込まれるまで待つ
        // 所在地名1（SELECT）- selectByTextで選択、マッチしなければスキップ（不正値を入れない）
        var chiikiEl = getField(rowBases[wi] + 1);
        var wardVal = cond.ward_names[wi];
        if (!selectByText(chiikiEl, wardVal)) {
          // SELECTでなければ直接入力（text inputの場合）
          if (chiikiEl && chiikiEl.tagName !== "SELECT") setVal(chiikiEl, wardVal);
        }
      }
    } else if (cond.ward_name) {
      // フォールバック: 旧方式の生テキスト → 所在地1に入れる
      var kenEl0 = getField(29);
      if (!selectByText(kenEl0, "大阪府")) setVal(kenEl0, "大阪府");
      await sleep(_sd(800));
      var chiikiEl0 = getField(30);
      if (!selectByText(chiikiEl0, cond.ward_name)) {
        if (chiikiEl0 && chiikiEl0.tagName !== "SELECT") setVal(chiikiEl0, cond.ward_name);
      }
    } else if (cond.reins_line) {
      // 沿線モード: 駅ごとに正しい沿線を対応させて入力（最大3駅）
      var sensenIdxs = [47, 54, 61];
      if (cond.reins_station_pairs && cond.reins_station_pairs.length) {
        // 新方式: 駅-沿線ペアを使用（各駅に正しい沿線を入力）
        for (var li = 0; li < cond.reins_station_pairs.length && li < 3; li++) {
          var pair = cond.reins_station_pairs[li];
          var baseIdx = sensenIdxs[li];
          setVal(getField(baseIdx), pair.line);
          await sleep(_sd(800)); // SELECTのオプション読み込みを待つ
          var stName = (pair.station || "").replace(/駅$/, "").trim();
          // 2026-09-29 v2.5.39 通勤の到達時間: 沿線の中の「◯駅〜◯駅」の範囲（station_to）。無ければ今まで通り同じ駅
          var stToName = (pair.station_to || pair.station || "").replace(/駅$/, "").trim();
          if (stName) {
            var stFromEl = getField(baseIdx + 1);
            var stToEl   = getField(baseIdx + 2);
            // SELECTならselectByText（表示テキストで選択）、失敗時はsetValでフォールバック
            if (!selectByText(stFromEl, stName)) setVal(stFromEl, stName);
            if (!selectByText(stToEl,   stToName)) setVal(stToEl,   stToName);
          }
        }
      } else {
        // 旧方式フォールバック（reins_station_pairsがない場合）
        var lines = cond.reins_lines && cond.reins_lines.length ? cond.reins_lines : [cond.reins_line];
        var stName = (cond.station_name || "").replace(/駅$/, "").trim();
        for (var li = 0; li < lines.length && li < 3; li++) {
          var baseIdx = sensenIdxs[li];
          setVal(getField(baseIdx), lines[li]);
          await sleep(_sd(800));
          if (stName) {
            var stFromEl2 = getField(baseIdx + 1);
            var stToEl2   = getField(baseIdx + 2);
            if (!selectByText(stFromEl2, stName)) setVal(stFromEl2, stName);
            if (!selectByText(stToEl2,   stName)) setVal(stToEl2,   stName);
          }
        }
      }
    }

    // ③ 賃料上限 (index 76、万円単位)
    if (cond.rent_max) {
      var rentVal = cond.rent_max > 1000
        ? Math.ceil(cond.rent_max / 10000)
        : cond.rent_max;
      setVal(getField(76), rentVal);
    }
    // ③' 賃料下限（一時調整 v2.5.6）: FROM は TO(76) の隣の idx 75 のはず（面積 87/88 と同じ並び）。
    //     実機未確認のため「76 と同じ賃料の行にある入力欄」と確かめてから入れる（違えば入れない）
    if (cond.rent_min) {
      var rentFromEl = getField(75), rentToEl = getField(76);
      var rentRowOk = false;
      if (rentFromEl && rentToEl && rentFromEl.tagName === "INPUT") {
        var rp = rentToEl.parentElement;
        for (var ri = 0; rp && ri < 5; ri++, rp = rp.parentElement) {
          if (rp.contains(rentFromEl)) {
            rentRowOk = (rp.textContent || "").indexOf("賃料") >= 0 &&
              rp.querySelectorAll('input[type="text"], input[type="number"], select').length <= 4;
            break;
          }
        }
      }
      if (rentRowOk) {
        setVal(rentFromEl, cond.rent_min > 1000 ? Math.floor(cond.rent_min / 10000) : cond.rent_min);
        console.log("[AX] 賃料下限 FROM(idx75):", rentFromEl.value);
      } else {
        console.warn("[AX] 賃料下限: idx75 が賃料FROM欄と確認できないため入力しません");
      }
    }

    // ④ 建物使用部分面積 FROM (index 87, TO index 88)
    // ★ 2.8.351 竹内さん 2026-12-11 決定: 広さはリアプロ／ITANDI だけ。レインズの検索欄には入れない
    //   （一括の鍵に area_min が乗ってもここは見送る。間取り文言の「〇平米」からの推定も入れない）
    if (cond.area_min || cond.area_max) {
      console.log("[AX] 建物使用部分面積: レインズには入れない決まりのため見送り（area_min=" + (cond.area_min || "-") + "）");
    }

    // ⑤ 間取部屋数 FROM/TO (index 89, 90)
    // ※ 平米表記（30平米以上 等）は間取り条件ではないので除外する
    // 短縮表記を正規化: "1L以上" → "1LDK以上"（L の後に\wが続かない場合のみ）
    if (cond.floor_plan) cond.floor_plan = cond.floor_plan.replace(/(\d)L(?!\w)/g, '$1LDK');
    if (cond.floor_plan) {
      var hasIjou = /以上/.test(cond.floor_plan); // 「1LDK以上」などの「以上」フラグ
      var plans = cond.floor_plan.split(/[・,、\/\.\s]+/).filter(function (p) {
        return !/平米|㎡|m2|m²/i.test(p);
      });
      var roomNums = plans.map(function (p) {
        p = p.trim().toUpperCase().replace(/以上$/, ""); // 「1LDK以上」→「1LDK」
        if (!p) return null;
        var m = p.match(/^(\d+)/);
        if (m) return parseInt(m[1]);
        if (/^(R|K|DK|LK|LDK|SK|SDK|SLK|SLDK|ワンルーム)/.test(p)) return 1;
        return null;
      }).filter(function (n) { return n !== null; });
      if (roomNums.length) {
        setVal(getField(89), Math.min.apply(null, roomNums));
        // 「以上」ありの場合はTO(90)を空にして「1室以上」扱いにする
        if (!hasIjou) setVal(getField(90), Math.max.apply(null, roomNums));
      }
    }

    // ⑥ 間取タイプ チェックボックス（平米表記を除外）
    if (cond.floor_plan) {
      var _plans = cond.floor_plan.split(/[・,、\/\.\s]+/)
        .filter(function (p) { return !/平米|㎡|m2|m²/i.test(p); });
      for (var _pi = 0; _pi < _plans.length; _pi++) {
          var p = String(_plans[_pi] || "").trim().toUpperCase().replace(/以上$/, ""); // 「1LDK以上」→「1LDK」
          var key = p.replace(/^\d+/, "") || p;
          var candidates = MADORI_LABELS[p] || MADORI_LABELS[key];
          if (!candidates) continue;
          for (var _ci = 0; _ci < candidates.length; _ci++) {
            var _hit = await checkByLabel(candidates[_ci]);
            if (_hit) break;
          }
      }
      // 広げて検索：LDK指定時にDKも追加
      if (cond.is_wide && /LDK/i.test(cond.floor_plan)) {
        var _dk = MADORI_LABELS["DK"] || [];
        for (var _di = 0; _di < _dk.length; _di++) {
          if (await checkByLabel(_dk[_di])) break;
        }
      }
    }

    // ⑥ 築年月FROM（「築N年以内」→「YYYY年（和暦）」selectを自動選択）
    if (cond.building_age) {
      var fromYear = new Date().getFullYear() - parseInt(cond.building_age);
      var yearStr = String(fromYear) + "年";
      var _curYear = new Date().getFullYear();
      var yearSels = [].slice.call(document.querySelectorAll("select")).filter(function (s) {
        return [].slice.call(s.options).some(function (o) {
          var y = parseInt(o.text, 10);
          return !isNaN(y) && y >= _curYear + 1;
        });
      });
      if (yearSels.length) {
        var opt = [].slice.call(yearSels[0].options).find(function (o) { return o.text.startsWith(yearStr); });
        if (opt) setVal(yearSels[0], opt.value);
      }
    }

    // ⑦ ペット相談（オプション入力ガイドモーダル経由）
    if (cond.pet_ok) {
      // 設備・条件の「入力ガイド」ボタン = textareaの隣にあるもの
      var allGuideBtns = [].slice.call(document.querySelectorAll("button"))
        .filter(function (b) { return b.textContent.trim() === "入力ガイド"; });
      // 最後の入力ガイドボタンが設備・条件欄のもの（診断結果: index 9）
      var optGuideBtn = allGuideBtns[allGuideBtns.length - 1];
      if (optGuideBtn) {
        await _reinsPress(optGuideBtn);
        await sleep(_sd(800));
        await checkByLabel("ペット相談");
        await sleep(_hd(300));
        var ketteBtn = [].slice.call(document.querySelectorAll("button")).find(function (b) {
          return b.textContent.trim() === "決定";
        });
        if (ketteBtn) await _reinsPress(ketteBtn);
        await sleep(_sd(500));
      }
    }

    // ⑧ 登録年月日（radio button）- REINSラベルは全角数字のため変換
    if (cond.reins_reg_date) {
      var regDateLabel = cond.reins_reg_date.replace(/1/g, "１").replace(/3/g, "３");
      var regLabels = [].slice.call(document.querySelectorAll("label"));
      var regFound = regLabels.find(function (l) {
        return l.textContent.trim() === regDateLabel;
      });
      if (regFound) {
        var radio = regFound.querySelector('input[type="radio"]');
        if (!radio && regFound.htmlFor) radio = document.getElementById(regFound.htmlFor);
        if (radio && !radio.checked) await _reinsPress(regFound);
      }
    }

    // ⑨ 検索ボタン自動クリック
    await sleep(_hd(600));
    var searchBtn = [].slice.call(document.querySelectorAll("button")).find(function (b) {
      return b.textContent.trim() === "検索";
    });
    if (_audit) {
      _audit.form = _reReadForm();
      _audit.search_clicked = !!searchBtn;
      if (!searchBtn) _audit.click_fails.push({ what: "search", text: "検索" });
    }
    if (searchBtn) await _reinsPress(searchBtn);
    _sendDone(true, '');
    } catch(e) {
      console.error('[REINS fill error]', e);
      _sendDone(false, String(e));
    } finally {
      clearTimeout(watchdog);
    }
  }

  window.addEventListener("axlx-reins-fill", function (e) {
    fill(e.detail).catch(function(err) {
      console.error('[REINS fill uncaught]', err);
    });
  });
})();
