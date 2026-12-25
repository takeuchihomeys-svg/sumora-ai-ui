// chrome-extension/api-wait-summary.js
// 2.8.390: API の失敗・遅さを、自動の点検の回の外でも数えて1行にする（純関数）。
// 送るのは API の名前・回数・ms・http の番号・版だけ。お客様の名前・住所・検索の URL は入れない。

(function (root) {
  "use strict";

  var MAX_LEN = 800;
  var SLOW_MS = 2000;
  var SAMPLE_MAX = 64;
  var ERR_HEAD = 40;
  var API_NAME_RE = /^[a-z][a-z0-9_]{0,23}$/;

  function emptyState() {
    return { apis: {}, errors: {} };
  }

  function safeApiName(name) {
    var s = String(name || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
    return API_NAME_RE.test(s) ? s : "other";
  }

  function safeResult(result) {
    var r = String(result || "");
    if (r === "ok" || r === "timeout" || r === "error") return r;
    if (/^http_[0-9]{3}$/.test(r)) return r;
    return "error";
  }

  function safeErrHead(text) {
    var s = String(text || "").replace(/\s+/g, " ").trim().slice(0, ERR_HEAD);
    if (!s) return "unknown";
    if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(s)) return "sw_error";
    if (/https?:/i.test(s) || s.indexOf("?") >= 0 || s.indexOf("@") >= 0 || s.indexOf("/") >= 0) return "sw_error";
    s = s.replace(/[^\x20-\x7e]/g, "");
    if (!s) return "sw_error";
    return s.slice(0, ERR_HEAD);
  }

  function bucket(state, name) {
    var key = safeApiName(name);
    if (!state.apis[key]) {
      state.apis[key] = { calls: 0, slow: 0, fail: {}, samples: [], max: 0 };
    }
    return state.apis[key];
  }

  function noteApi(state, name, ms, result) {
    if (!state || !state.apis) return;
    var b = bucket(state, name);
    var n = Math.max(0, Math.round(Number(ms) || 0));
    var r = safeResult(result);
    b.calls += 1;
    if (n >= SLOW_MS) b.slow += 1;
    if (n > b.max) b.max = n;
    b.samples.push(n);
    if (b.samples.length > SAMPLE_MAX) b.samples.shift();
    if (r !== "ok") b.fail[r] = (b.fail[r] || 0) + 1;
  }

  function noteError(state, text) {
    if (!state || !state.errors) return;
    var head = safeErrHead(text);
    state.errors[head] = (state.errors[head] || 0) + 1;
  }

  function medianOf(samples) {
    if (!samples || !samples.length) return 0;
    var a = samples.slice().sort(function (x, y) { return x - y; });
    var mid = Math.floor(a.length / 2);
    if (a.length % 2) return a[mid];
    return Math.round((a[mid - 1] + a[mid]) / 2);
  }

  function failCount(fail) {
    var n = 0;
    Object.keys(fail || {}).forEach(function (k) { n += fail[k] || 0; });
    return n;
  }

  function shouldSend(state) {
    if (!state) return false;
    var names = Object.keys(state.apis || {});
    for (var i = 0; i < names.length; i++) {
      var b = state.apis[names[i]];
      if (b && (b.slow > 0 || failCount(b.fail) > 0)) return true;
    }
    return Object.keys(state.errors || {}).length > 0;
  }

  function failText(fail) {
    var keys = Object.keys(fail || {}).sort();
    var bits = [];
    for (var i = 0; i < keys.length; i++) {
      bits.push(keys[i] + "×" + fail[keys[i]]);
    }
    return bits.join(" ");
  }

  function apiPart(name, b) {
    var bits = [name, "呼び" + b.calls];
    if (b.slow > 0) bits.push("遅い" + b.slow);
    var fc = failCount(b.fail);
    if (fc > 0) bits.push("失敗 " + failText(b.fail));
    bits.push("最大" + b.max + "ms");
    bits.push("中央" + medianOf(b.samples) + "ms");
    return bits.join(" ");
  }

  function errPart(errors) {
    var keys = Object.keys(errors || {}).sort();
    if (!keys.length) return "";
    var bits = [];
    for (var i = 0; i < keys.length; i++) {
      bits.push('"' + keys[i] + '"×' + errors[keys[i]]);
    }
    return "誤り " + bits.join(" ");
  }

  function leakReason(line) {
    var s = String(line || "");
    if (/https?:/i.test(s) || s.indexOf("?") >= 0) return "url";
    var rest = s
      .replace(/\[api\]/g, " ")
      .replace(/v[0-9.]+/g, " ")
      .replace(/\b(realpro|itandi|reins)\b/g, " ")
      .replace(/[0-9]+分/g, " ")
      .replace(/呼び[0-9]+/g, " ")
      .replace(/遅い[0-9]+/g, " ")
      .replace(/失敗/g, " ")
      .replace(/最大[0-9]+ms/g, " ")
      .replace(/中央[0-9]+ms/g, " ")
      .replace(/誤り/g, " ")
      .replace(/http_[0-9]{3}×[0-9]+/g, " ")
      .replace(/(timeout|error)×[0-9]+/g, " ")
      .replace(/"[ -~]*"×[0-9]+/g, " ")
      .replace(/[a-z][a-z0-9_]*/g, " ")
      .replace(/[｜|\s]/g, "");
    if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(rest)) return "cjk";
    if (rest.replace(/[0-9×x._-]/g, "")) return "extra";
    return "";
  }

  function buildLine(state, opt) {
    if (!shouldSend(state)) return null;
    var o = opt || {};
    var ver = String(o.ver || "").replace(/[^0-9.]/g, "").slice(0, 16) || "0";
    var site = String(o.site || "");
    if (site !== "realpro" && site !== "itandi" && site !== "reins") site = "";
    var win = Math.max(1, Math.round(Number(o.windowMin) || 10));
    var head = ["[api]", "v" + ver];
    if (site) head.push(site);
    head.push(win + "分");
    var names = Object.keys(state.apis || {}).sort(function (a, b) {
      var fa = failCount(state.apis[a].fail) + state.apis[a].slow;
      var fb = failCount(state.apis[b].fail) + state.apis[b].slow;
      if (fb !== fa) return fb - fa;
      return a < b ? -1 : 1;
    });
    var parts = [];
    for (var i = 0; i < names.length; i++) {
      var b = state.apis[names[i]];
      if (!b || (b.slow <= 0 && failCount(b.fail) <= 0)) continue;
      parts.push(apiPart(names[i], b));
    }
    var ep = errPart(state.errors);
    if (ep) parts.push(ep);
    var line = head.join(" ") + (parts.length ? " " + parts.join("｜") : "");
    while (line.length > MAX_LEN && parts.length) {
      parts.pop();
      line = head.join(" ") + (parts.length ? " " + parts.join("｜") : "");
    }
    if (line.length > MAX_LEN) line = line.slice(0, MAX_LEN);
    if (leakReason(line)) return null;
    return line;
  }

  function selfCheck() {
    var empty = emptyState();
    if (buildLine(empty, { ver: "2.8.390" }) != null) return { ok: false, why: "empty" };
    var okOnly = emptyState();
    noteApi(okOnly, "customers", 180, "ok");
    noteApi(okOnly, "pending", 400, "ok");
    if (buildLine(okOnly, { ver: "2.8.390", site: "realpro" }) != null) return { ok: false, why: "all-ok" };
    var bad = emptyState();
    noteApi(bad, "山田太郎", 3000, "timeout");
    noteApi(bad, "customers", 8012, "http_504");
    noteError(bad, "お客様 山田太郎 の検索が失敗");
    noteError(bad, "Failed to fetch https://example.test/main.php?q=大阪市北区");
    noteError(bad, "LINE 本文 住所は大阪市北区梅田");
    var line = buildLine(bad, { ver: "2.8.390", site: "realpro", windowMin: 10 });
    if (!line) return { ok: false, why: "bad-empty" };
    if (line.indexOf("山田") >= 0 || line.indexOf("大阪") >= 0 || line.indexOf("梅田") >= 0) return { ok: false, why: "name" };
    if (/https?:/i.test(line) || line.indexOf("?") >= 0) return { ok: false, why: "url" };
    if (line.length > MAX_LEN) return { ok: false, why: "len" };
    if (line.indexOf("[api]") !== 0) return { ok: false, why: "head" };
    return { ok: true, line: line };
  }

  var api = {
    MAX_LEN: MAX_LEN,
    SLOW_MS: SLOW_MS,
    emptyState: emptyState,
    safeApiName: safeApiName,
    safeErrHead: safeErrHead,
    noteApi: noteApi,
    noteError: noteError,
    medianOf: medianOf,
    shouldSend: shouldSend,
    buildLine: buildLine,
    leakReason: leakReason,
    selfCheck: selfCheck,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AxlxApiWaitSummary = api;
})(typeof self !== "undefined" ? self : globalThis);
