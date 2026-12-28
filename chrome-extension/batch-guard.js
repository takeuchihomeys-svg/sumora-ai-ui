// chrome-extension/batch-guard.js（self.AxlxBatchGuard・純関数・chrome.* を使わない）
// 一括検索（AIXツールの一括検索 web_brain・自動便・手動の一括）で「検索していないのに検索したことにする」を防ぐ決まり。
//
// 2026-09-27 竹内「リアプロログインした／重い順から治す」（YUMA のテスト顧客・点検 24／26）:
//   ① 拡張を読み直した後・ログインし直した後、開いていたリアプロのタブの中身（content.js・page-script.js）が動かないまま使われ、
//      90秒の fill-done 待ちで時間切れになっていた（点検 24 は switch-customer が即失敗／点検 26 は popup は応答したがページが一度も動かない）。
//      → 使う前にタブを確かめ（main.php か・content.js が応答するか・page-script が応答するか）、だめなら main.php を開き直す。
//        入力を始めた合図（fill-started）が来ない時もタブを読み直して1回だけやり直す
//   ② 代わりの入力の経路（popup に届かない時の直接入力）が地域を決める前に条件をページへ渡していた（page-script は区のお客様で
//      city_codes が無いと場所なし＝全件検索になる）→ 先に地域を決め、地域が空なら検索しない（locationGate）
//   ④ 失敗した回はピックアップ用グループに1回知らせる（failureNotice・0件と言わない）
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AxlxBatchGuard = api;
})(typeof self !== "undefined" ? self : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  var REALPRO_MAIN_RE = /^https:\/\/(?:www\.)?realnetpro\.com\/main\.php/;
  var REALPRO_ANY_RE = /^https:\/\/(?:www\.)?realnetpro\.com\//;

  /** リアプロのタブのうち使う物: main.php（content.js・page-script.js が入るのはここだけ）を先に。無ければ他のリアプロのページ */
  function pickRealproTab(tabs) {
    var list = Array.isArray(tabs) ? tabs : [];
    var main = null, any = null;
    for (var i = 0; i < list.length; i++) {
      var u = list[i] && typeof list[i].url === "string" ? list[i].url : "";
      if (!main && REALPRO_MAIN_RE.test(u)) main = list[i];
      if (!any && REALPRO_ANY_RE.test(u)) any = list[i];
    }
    return main || any || null;
  }

  /**
   * v2.5.48 命令を拾いに行く前に: リアプロのタブが検索の画面（main.php）か。
   *   true＝main.php のタブがある／false＝リアプロを使えない（タブが無い・ログインの画面等）／null＝分からない（今まで通り）
   *
   * 2026-11-12 竹内さん「今リアプロスタンバイしていない時も勝手に自動検索おこなわれていないか？」
   *   調べたら**動いていた**（DB の automation_commands に 26時間で 121件、そのうち **120件が
   *   `AXLX_NO_TAB: realnetpro のタブが開いていません`** で失敗・約60秒おきに拾い続けていた）。
   *
   *   原因: 旧は「リアプロのタブが1つも無い」時 **null** を返していた（＝分からない＝今まで通り）。
   *     呼ぶ側は `=== false` の時だけ `rp=0` を付けるので、**開いていない PC は何も付けずに命令を拾い**、
   *     拾った後で「タブが無い」と分かって失敗する。サーバーは pending を1件ずつ渡すので、
   *     その PC が**自動便の行列を1件ずつ順番に潰していく**（他の PC に回らない）。
   *   → **開いていない（タブが1つも無い）も false**（＝この PC はリアプロを使えない）にした。
   *     サーバーは rp=0 の PC にリアプロを含む手の命令を渡さない（ほかの PC が拾う）。
   *     ⚠ 分からない時（URL を読めない等）は今まで通り null（安全側に倒して渡す）。
   */
  function realproReady(tabs) {
    var list = Array.isArray(tabs) ? tabs : [];
    for (var i = 0; i < list.length; i++) {
      var u = list[i] && typeof list[i].url === "string" ? list[i].url : "";
      if (REALPRO_MAIN_RE.test(u)) return true; // main.php がある＝使える
    }
    // main.php が1つも無い＝使えない（タブが無い場合も含む・2026-11-12）
    return false;
  }

  /**
   * そのタブをそのまま使うか・開き直すか。probe = { url, pong, page }
   *   pong: content.js が axlx-ping に答えたか（拡張を読み直した後の古いタブは答えない）
   *   page: page-script.js が答えたか（true/false・古い content.js は page を返さない＝null は「分からない」で使う）
   */
  function realproTabPlan(probe) {
    var p = probe || {};
    var url = typeof p.url === "string" ? p.url : "";
    if (!REALPRO_MAIN_RE.test(url)) return { action: "reload", reason: url ? "not_main_php" : "no_url" };
    if (!p.pong) return { action: "reload", reason: "content_script_dead" };
    if (p.page === false) return { action: "reload", reason: "page_script_dead" };
    // 2026-09-27 点検 26: 生きていても背面のタブ（hidden）は Chrome がタイマーを間引き、入力に約10分かかった（fill-done の90秒に間に合わない）
    //   → そのタブを前に出してから入力させる（front）。vis が分からない古い content.js は前に出さない
    return { action: "use", reason: "alive", front: p.vis === "hidden" };
  }

  /**
   * 2026-11-16 竹内さん「自動モード途中でページ更新されてトップページに戻ってしまう」:
   *   旧 `_ensureRealproTab` は応答なしのとき **必ず裸の main.php** へ `tabs.update` していた。
   *   検索中（method=estate / display=building）でもクエリを捨ててホーム（お知らせ・トピックス）へ戻し、
   *   画面が崩れていた（search_audits: no_fill_start → tab_reload「ページの入力の仕組みが応答しない」）。
   *
   *   → すでに main.php* なら **同じ URL を reload**（検索のクエリを残す）。
   *     main.php 以外（ログイン等）だけ裸の main.php へナビゲートする。
   * @returns {{ method: "reload"|"navigate", url: string, keepSearch: boolean }}
   */
  function realproRecoverNav(probe) {
    var p = probe || {};
    var url = typeof p.url === "string" ? p.url : "";
    var MAIN = "https://www.realnetpro.com/main.php";
    /**
     * ★ 2.8.252 audit#1616: probe.url 空で常に裸 main.php へ navigate
     *   → 検索結果（estate）も入力中もトップへ飛ばして「検索の画面でない」で止まった。
     *   lastKnownUrl / fallbackUrl があればそれを優先。空でも navigate せず reload 待ちを返す。
     */
    if (!url) {
      var alt = "";
      try {
        alt = String(p.lastKnownUrl || p.fallbackUrl || "").trim();
      } catch (_) { alt = ""; }
      if (alt && REALPRO_MAIN_RE.test(alt)) {
        url = alt;
      } else {
        // URL空でも裸navigateしない（#1616）。main.php を update で開く soft reload
        return { method: "reload", url: MAIN, keepSearch: false, soft: true, reason: "no_url_soft" };
      }
    }
    // ★ 2.8.365: factsheet／正しくないアクセスページも main 以外 → 裸 main へ（資料URLを reload しない）
    if (!REALPRO_MAIN_RE.test(url)) {
      return { method: "navigate", url: MAIN, keepSearch: false, reason: /factsheet\.php/i.test(url) ? "factsheet_nav" : "not_main_php" };
    }
    var keepSearch = /[?&](?:method=estate|display=building)(?:&|=|$)/.test(url)
      || /[?&]method=estate/.test(url)
      || /[?&]display=building/.test(url);
    return { method: "reload", url: url, keepSearch: !!keepSearch };
  }
  /** switch 失敗が「通路切れ」系か（拡張再読込・SW休眠）。即ページ破壊せず再送が先 */
  function isSwitchChannelError(why) {
    var w = String(why || "");
    return /message channel closed|Receiving end does not exist|Could not establish|The message port closed|Extension context invalidated|asynchronous response/i.test(w);
  }

  // ── v2.5.45 ITANDI のタブ（旧は itandibb.com の最初のタブをそのまま使っていた＝物件の詳細・ログインの画面でも入力を始めた）──
  var ITANDI_LIST_RE = /^https:\/\/itandibb\.com\/rent_rooms\/list(?:[?#/]|$)/;
  var ITANDI_ANY_RE = /^https:\/\/itandibb\.com\//;
  /** ITANDI のタブのうち使う物: 検索の一覧（/rent_rooms/list）を先に。無ければ他の ITANDI のページ */
  function pickItandiTab(tabs) {
    var list = Array.isArray(tabs) ? tabs : [];
    var hit = null, any = null;
    for (var i = 0; i < list.length; i++) {
      var u = list[i] && typeof list[i].url === "string" ? list[i].url : "";
      if (!hit && ITANDI_LIST_RE.test(u)) hit = list[i];
      if (!any && ITANDI_ANY_RE.test(u)) any = list[i];
    }
    return hit || any || null;
  }
  /**
   * ITANDI のタブをそのまま使うか・一覧を開き直すか。probe = { url, pong, list }
   *   pong: itandi-content.js が axlx-ping に答えたか（拡張を読み直した後の古いタブは答えない）
   *   list: 答えた中身が一覧の場所か（無い＝古い版は url だけで見る）
   */
  function itandiTabPlan(probe) {
    var p = probe || {};
    var url = typeof p.url === "string" ? p.url : "";
    if (!url) return { action: "reload", reason: "no_url" };
    if (!ITANDI_LIST_RE.test(url)) return { action: "reload", reason: "not_itandi_list" };
    if (!p.pong) return { action: "reload", reason: "content_script_dead" };
    if (p.list === false) return { action: "reload", reason: "not_itandi_list" };
    // v2.5.48: 背面のタブ（hidden）は Chrome がタイマーを間引く → 前に出してから入力させる（リアプロの front と同じ・vis が無い古い中身は出さない）
    //   2026-09-30 YUMA（順の回）: 背面のまま資料を3件取った所で「物件資料出力」の窓が開いたまま止まり、5分無進捗
    return { action: "use", reason: "alive", front: p.vis === "hidden" };
  }

  /**
   * ★ 2.8.141 竹内さん「画面録画してい ここからも原因見つけて改善する」（run mwoppjwh_y6ev・search_audits 1545/1546）:
   *   人が始めた自動検索（平田さん・trigger=single・08:24:28）の **7秒後**に 16時の自動便（auto_schedule）を拾い、
   *   同じリアプロのタブで2本目が始まった。1本目は所在地を開いた所（08:24:42）で止まり6分後に idle_close、
   *   2本目は記録0のまま running で残った。拾う側は人の自動検索を見ておらず、
   *   一括側の「別のお客さんの入力中は待つ」より前に `_ensureRealproTab` が 0.7秒で答えないページを読み直す。
   *
   * 命令を拾ってよいか。openHumanRun＝開いている人の回（search_audits の single/local）／probe＝リアプロのタブの答え。
   *   返り: 拾わない理由（文字）か null（拾ってよい）。⚠ 拾わないだけで命令は消さない（pending のまま次の見回りで拾う）。
   */
  var HUMAN_RUN_HOLD_MS = 20 * 60 * 1000;
  function _humanRunLive(r, now) {
    if (!r || r.finished || (r.trigger !== "single" && r.trigger !== "local")) return false;
    var t = typeof now === "number" ? now : Date.now();
    var s = Number(r.started_at) || 0;
    // ⚠ 閉じ忘れの回で自動便が止まり続けないよう、始まって20分を過ぎた回は数えない
    return !s || t - s < HUMAN_RUN_HOLD_MS;
  }
  function claimBlockedByHumanRun(openHumanRun, probe, now) {
    if (_humanRunLive(openHumanRun, now)) return "human_run_open";
    var p = probe || {};
    if (p.pong && p.fillRunning) return "page_fill_running";
    return null;
  }

  /**
   * 「ページの入力の仕組みが応答しない」（page_script_dead）で読み直す前に、入力中の可能性を見る。
   *   content.js は答えた（pong）のにページが 0.7秒で答えない＝ページが忙しいだけのことがある。
   *   人の回が開いている間は読み直さない（読み直すと入力中の画面ごと消える）。
   */
  function holdReloadForBusyPage(probe, openHumanRun, now) {
    var p = probe || {};
    if (!p.pong || p.page !== false) return false;
    return _humanRunLive(openHumanRun, now);
  }

  var REASON_JA = {
    human_run_open: "人が始めた自動検索が進行中",
    page_fill_running: "ページで条件の入力が進行中",
    not_itandi_list: "ITANDI の検索の画面（賃貸の部屋の一覧）ではない（物件の詳細・ログインの画面等）",
    not_main_php: "検索の画面（main.php）ではない",
    no_url: "タブの場所が分からない",
    content_script_dead: "拡張の中身が応答しない（拡張の読み直しの後にページを読み直していない等）",
    page_script_dead: "ページの入力の仕組みが応答しない",
    alive: "応答あり",
  };
  function reasonJa(reason) { return REASON_JA[reason] || String(reason || ""); }

  /**
   * 地域が決まっているか（page-script.js の decideLocationMode と同じ決まり）。
   *   ward（地域）: city_codes か detail_ward／station（駅）: station_names か route_ids／指定なし: どれか1つ
   *   none ＝ 場所なし＝リアプロでは大阪府の全件検索になる → 検索しない
   */
  /**
   * 2026-11-11 竹内さん「場所あるのに場所ないと誤解している場合おおいのでは。
   *   所在地か沿線駅のどちらかで選択していれば場所は指定している。そこの部分誤解されていないか」
   *
   * ⚠ 旧: `area_mode === "ward"` の時、区が無ければ**他の軸を見ずに "none"**（＝検索しない）にしていた。
   *   area_mode は「どちらを使うか」の**希望**であって、実際に駅・沿線で入っている事がある。
   *   → **どちらか1つでも条件があれば場所あり**。
   *     両方とも空の時だけ "none"（大阪府の全件検索を防ぐ）。
   *   ※ page-script.js の decideLocationMode と同じ決まり（tests/chrome-extension/location-gate-parity.test.js が固定）
   */
  function locationGate(c) {
    c = c || {};
    var nonEmpty = function (a) { return Array.isArray(a) && a.length > 0; };
    var hasArea = nonEmpty(c.city_codes) || !!c.detail_ward;
    var hasStation = nonEmpty(c.station_names), hasRoute = nonEmpty(c.route_ids);
    var mode;
    if (c.area_mode === "ward") {
      mode = hasArea ? "area" : hasStation ? "station" : hasRoute ? "route" : "none";
    } else if (c.area_mode === "station") {
      mode = hasStation ? "station" : hasRoute ? "route" : hasArea ? "area" : "none";
    } else {
      mode = hasStation ? "station" : hasRoute ? "route" : hasArea ? "area" : "none";
    }
    return { ok: mode !== "none", mode: mode };
  }

  /**
   * 失敗した回の知らせ（ピックアップ用グループ・1回だけ）。止めた回（__BATCH_STOPPED__）は知らせない（null）。
   *   「0件」とは言わない（検索できていない）。理由は短い日本語に（内部のメッセージは載せない）
   */
  function failureNotice(input) {
    var i = input || {};
    var msg = String((i.error && i.error.message) || i.error || "");
    if (msg === "__BATCH_STOPPED__") return null;
    var name = String(i.customerName || "").trim();
    if (!name) return null;
    var site = i.siteLabel || "リアプロ";
    var why;
    // 2026-09-29 v2.5.40 見張り（1回の検索の上限）で閉じて次のお客様へ進んだ回。
    //   見張りの文は「待っていた物=検索の完了（fill-done）…・最後の合図=fill-done」を含むので、fill-done の判定より先に見る
    if (/__PASS_DEADLINE__|見張りの時間切れ/.test(msg)) why = "1回の検索が上限の時間を過ぎたので次のお客様へ進みました（画面の写真を AIXツールの「🔍 検索の点検」→「📷 拡張の画面」に残しています）";
    else if (/AXLX_TAB_DEAD|タブが応答しません/.test(msg)) why = /ITANDI/.test(msg) ? "ITANDI のタブが検索の画面になりません（一覧を開き直してもだめでした・ログイン切れの可能性）" : "リアプロのタブが応答しません（読み直してもだめでした）";
    // v2.5.45 ITANDI の検索のボタンが押せなかった（入力の誤り・3,000件超）。理由は page-script の日本語のまま
    // v2.5.46 ITANDI の前のお客様の条件を外せなかった（欄の名前は page-script の日本語のまま）→ 混ざった条件で検索しないで飛ばした
    // 2.8.318 次のお客さんの条件を API から読み直せなかった（3回）→古い条件では検索せず飛ばした
    else if (/AXLX_API_RELOAD_FAILED/.test(msg)) why = "お客様の最新の条件を拡張ツールのAPIから読み直せませんでした（3回やり直してもだめ）→古い条件では検索せず、このお客様は飛ばしました（理由は点検の customer_api_reload）";
    else if (/AXLX_RESET_FAILED/.test(msg)) why = "前のお客様の条件を画面から外せませんでした（" + (msg.split("AXLX_RESET_FAILED:")[1] || "").trim().slice(0, 70) + "）";
    else if (/AXLX_SEARCH_BLOCKED/.test(msg)) why = "検索のボタンが押せませんでした（" + (msg.split("AXLX_SEARCH_BLOCKED:")[1] || "").trim().slice(0, 60) + "）";
    // v2.5.50 検索を押す前の関所: 入れるはずの間取りが画面に入らなかった → 条件の合わない物件を取らないよう検索していない
    else if (/AXLX_FILL_INCOMPLETE/.test(msg)) why = "条件が画面に入り切りませんでした（" + (msg.split("AXLX_FILL_INCOMPLETE:")[1] || "").trim().slice(0, 70) + "・条件の合わない物件を取らないよう検索していません）";
    else if (/AXLX_NO_FILL_START|入力を始めませんでした/.test(msg)) why = "ページが条件の入力を始めませんでした（読み直して1回やり直してもだめでした）";
    else if (/AXLX_NO_LOCATION|地域を決められない/.test(msg)) why = "希望エリアから地域を決められませんでした（全件検索を防ぐため検索していません）";
    else if (/fill-done/.test(msg)) why = "条件の入力が時間内に終わりませんでした。ページが遅れて検索を続け、後から物件が届くことがあります";
    else if (/watchdog|85秒/.test(msg)) why = "条件の入力が途中で止まりました";
    else if (/Cannot access contents of the page/.test(msg)) why = "リアプロのページに触れませんでした（ログイン切れ・エラーのページの可能性）";
    else why = "途中で止まりました";
    return "⚠【検索できなかった】" + name + "さんの" + site + "検索ができませんでした（" + why + "・0件とは限りません）";
  }

  // ── v2.5.49 物件の付け先（送る相手）の見張り ──
  // 2026-09-30 竹内「監視のところでちゃんと入り込まんように対策する／お客さんの名前ずれてないか監視する」:
  //   v2.5.47 までは ITANDI の物件が「検索したお客様」でなく前のお客様に付いた（16:39〜19:02 の 161件・未送信のうちに外した）。
  //   v2.5.48 で送る側（itandi-bulk-dl）は一括の回のお客様で送るようにしたが、それは同じ所の中の直し＝また別の経路でずれても気づけない。
  //   ここは送信の出口（background の callMergeApi・3サイト共通）で、別の材料＝「今この PC がそのサイトで検索している回のお客様」
  //   （_batchWatch・同時の回は lanes[site]）と照らす。一括の回が走っていない時（手の検索・スタッフの送信）は何も見ない。
  function siteKey(s) {
    var v = String(s || "").toLowerCase();
    if (/itandi/.test(v)) return "itandi";
    if (/real/.test(v)) return "realnetpro";
    if (/reins/.test(v)) return "reins";
    return v || null;
  }
  /**
   * @param watch  background の _batchWatch（{ customerId, customerName, site, runId, commandId, lanes? }）
   * @param alive  一括の回が走っているか（_batchLoopAlive）
   * @param site   送ろうとしている物のサイト
   * @param customerId 送ろうとしている相手
   * @returns { batch:false } ＝見ない ／ { batch:true, ok, fill, ownerId, ownerName, runId, commandId, reason }
   *   ok:false（mismatch）＝送らない。fill:true ＝相手が空だったので回のお客様で送る
   */
  function normName(s) {
    var v = String(s == null ? "" : s);
    // 2026-12-28 申し送り■16: 第二・第三希望の行の名前（「○○（第二希望）」等）は末尾の（…）を外して比べる（server の baseNameOf と同じ）。
    //   ⚠ NFKC より先に外す（NFKC は全角括弧（）を半角()に変えるため、NFKC の後に全角の正規表現では外れない）。
    v = v.replace(/（[^）]*）$/, "");
    try { v = v.normalize("NFKC"); } catch (_) {}
    return v.replace(/(さん|様)\s*$/, "").replace(/[\s　]+/g, "");
  }
  /** 相手の ID は同じだが、見出しに載せる名前が回のお客様の名前と違う（名前ずれ）。どちらかが空なら見ない */
  function nameDrift(ownerName, sendName) {
    var a = normName(ownerName), b = normName(sendName);
    return !!a && !!b && a !== b;
  }
  function sendOwner(watch, alive, site, customerId) {
    if (!alive || !watch) return { batch: false, ok: true };
    var k = siteKey(site);
    if (!k) return { batch: false, ok: true };
    var w = null;
    if (watch.lanes) {
      for (var key in watch.lanes) {
        if (Object.prototype.hasOwnProperty.call(watch.lanes, key) && siteKey(key) === k && watch.lanes[key] && !watch.lanes[key].done) w = watch.lanes[key];
      }
    }
    if (!w && siteKey(watch.site) === k) w = watch;
    if (!w || !w.customerId) return { batch: false, ok: true };
    var base = { batch: true, ownerId: String(w.customerId), ownerName: w.customerName || null, runId: w.runId || null, commandId: w.commandId || null };
    if (!customerId) return Object.assign(base, { ok: true, fill: true, reason: "no_customer" });
    var same = String(customerId) === base.ownerId;
    /**
     * ★ 2026-11-19 #1530/#1531: 次のお客様の回が「前客の入力・送付が終わるのを待っている」間（prevCustomerId）は、
     *   前客あての送付は前客の物として通す（旧は次客を回のお客様として前客の送付を断り、前客の回が6分で閉じられていた）。
     *   batch:false ＝回のお客様との照らし・名前の付け替えをしない。
     */
    if (!same && w.prevCustomerId && String(customerId) === String(w.prevCustomerId)) {
      return { batch: false, ok: true, prev: true, ownerId: base.ownerId, ownerName: base.ownerName, runId: base.runId, reason: "prev_in_flight" };
    }
    return Object.assign(base, { ok: same, fill: false, reason: same ? null : "mismatch" });
  }

  return {
    siteKey: siteKey,
    sendOwner: sendOwner,
    nameDrift: nameDrift,
    pickRealproTab: pickRealproTab,
    pickItandiTab: pickItandiTab,
    itandiTabPlan: itandiTabPlan,
    realproTabPlan: realproTabPlan,
    realproRecoverNav: realproRecoverNav,
    isSwitchChannelError: isSwitchChannelError,
    realproReady: realproReady,
    claimBlockedByHumanRun: claimBlockedByHumanRun,
    holdReloadForBusyPage: holdReloadForBusyPage,
    HUMAN_RUN_HOLD_MS: HUMAN_RUN_HOLD_MS,
    reasonJa: reasonJa,
    locationGate: locationGate,
    failureNotice: failureNotice,
    /**
     * 入力を始めた合図（fill-started）を待つ長さ。
     * 2026-11-16: ホーム→住居検索の移りに時間がかかることがあるので 40秒（旧25秒だと
     *   fill-started 前に tab_reload が走りトップへ戻す競争になっていた）。
     */
    FILL_START_TIMEOUT_MS: 40000,
  };
});
