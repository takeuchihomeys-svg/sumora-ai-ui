"use strict";

// ── サーバーの次の手（/api/property-search-next・SEARCH_NEXT_STEP）の読み方 ──────────────
// 2026-12-28 連携指示（第6版 ■8・■9〜■12）:
//   拡張は第二・第三希望を自分で足さない・第一の値を写さない・広げるかを自分で決めない。
//   サーバーの返り（app/lib/search-next-step.ts の NextResult）をそのまま回すだけ。
//   enabled:false・404 の時は今までの 2.8.390 の動きのまま（印も書かない）。
// 純関数＋fetch。background.js が self.AxlxSearchNext を読む。
(function () {
  var API_PATH = "/api/property-search-next";

  // 選択の回の cycle id（英数字と _ . : - で6〜80字・例 sel-1766800000000-k3f9）
  function makeSelectCycleId(now) {
    var t = Number(now) || Date.now();
    var r = "";
    try { r = Math.random().toString(36).slice(2, 6) || ""; } catch (_) {}
    if (!r) r = "0000";
    var id = "sel-" + t + "-" + r;
    return id.length > 80 ? id.slice(0, 80) : id;
  }

  /** fetch して 応答を返す（認証は今の /api/search-audits と同じ Authorization か x-automation-key）。読むだけ */
  async function fetchNextStep(o) {
    var opts = o || {};
    var url = (opts.apiBase || "") + API_PATH;
    var qs = [];
    if (opts.customerId != null) qs.push("customer_id=" + encodeURIComponent(String(opts.customerId)));
    if (opts.cycle != null) qs.push("cycle=" + encodeURIComponent(String(opts.cycle)));
    if (opts.mode) qs.push("mode=" + encodeURIComponent(String(opts.mode)));
    if (opts.sites) qs.push("sites=" + encodeURIComponent(String(opts.sites)));
    if (opts.commandId != null) qs.push("command_id=" + encodeURIComponent(String(opts.commandId)));
    if (opts.press) qs.push("press=" + encodeURIComponent(String(opts.press)));
    if (qs.length) url += "?" + qs.join("&");
    var opt = { method: "GET", headers: Object.assign({}, opts.headers || {}) };
    try { if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) opt.signal = AbortSignal.timeout(15000); } catch (_) {}
    var resp = await fetch(url, opt);
    if (!resp.ok) return { ok: false, status: resp.status, notFound: resp.status === 404 };
    var body = null;
    try { body = await resp.json(); } catch (_) { body = null; }
    return { ok: true, status: resp.status, body: body };
  }

  /** enabled:true か（enabled:false・404・失敗は全部「今まで通り」側） */
  function isEnabled(res) {
    return !!(res && res.ok && res.body && res.body.enabled === true);
  }

  /**
   * step（first_narrow / second_narrow / third_narrow / first_widen / second_widen / third_widen / wait / done / hold）
   *   → 回す道の種類。返る手が1つだけでも、次の道を分ける所（b_next_ask の行き先）で使う。
   */
  function kindOf(step) {
    var s = String(step || "");
    if (s === "wait") return "wait";
    if (s === "done") return "done";
    if (s === "hold") return "hold";
    if (/^(first|second|third)_widen$/.test(s)) return "widen";
    if (/^(first|second|third)_narrow$/.test(s)) return "narrow";
    return null;
  }

  /** narrow の対象（first/second/third）。widen にも side があるが、narrow は行の切り替え（第二・第三）の判定に使う */
  function sideOf(step, body) {
    if (body && (body.side === "first" || body.side === "second" || body.side === "third")) return body.side;
    var m = /^(first|second|third)_/.exec(String(step || ""));
    return m ? m[1] : null;
  }

  self.AxlxSearchNext = {
    API_PATH: API_PATH,
    makeSelectCycleId: makeSelectCycleId,
    fetchNextStep: fetchNextStep,
    isEnabled: isEnabled,
    kindOf: kindOf,
    sideOf: sideOf,
  };
})();
