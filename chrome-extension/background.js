"use strict";

// ── ローカル条件解決コア（popup.js と同一ロジック）─────────────────────────
// manifest の background.type が "module" のため importScripts() は使えない。
// 静的 import で読み込み、resolution-core.js が公開する globalThis.SUMORA_RESOLUTION
// 経由で resolveConditionsLocal 等を参照する（_resolveLocalFirst 参照）。
import "./area-token.js"; // v2.5.76 市・区の語は駅にしない（resolution-core の駅モードが読む）
import "./wide-rent.js"; // v2.5.79 家賃の上限が「必ず」なら広げても上げない（resolution-core が読む）
import "./resolution-core.js";
// 2026-09-18 竹内: 検索日の記録（サイト×モード）を popup.js と同じ1つの関数で行う（self.AxlxSearchHistory）
import "./search-history.js";
// 2026-09-18 竹内（一括検索の混線）: fill-done が誰の分かの判定（純関数・テストあり）
import "./fill-done-match.js";
// 2026-11-18 竹内「１人のお客さん完了してから次のお客さんに移るように」: 次客へ渡してよいか・一括を止める関所（self.AxlxCustomerHandoff）
import "./customer-handoff.js";
import "./customer-search-think.js";
// 2026-09-25 竹内「ブレインだけ別で、ほかはドロップダウン」: 動作モードの読み方・組み合わせの動き・バッジ（self.AxlxModeCore・popup.js と同じ1つ）
import "./mode-core.js";
// 2026-09-25 竹内「更新日も拡張ツールと連動」: 一括検索の更新日（手で決めた値 → 送った日と確認した日の新しい方）（self.AxlxRpUpdateDays・app/lib/rp-update-days.ts の写し）
import "./rp-update-days.js";
// 2026-09-25 竹内「ブレインモードで…検索がちゃんとされていなかったら原因を見つけられるようにする」: 検索の点検（self.AxlxSearchAudit）
import "./search-audit.js";
// 2026-09-27 竹内「メモ欄に条件を送ったら、それに連動して検索」: AIXツールのメモの検索の指示（web_brain の payload.search_override）をその回だけ重ねる（self.AxlxSearchOverride）
import "./search-override.js";
// 2026-09-27 竹内「拡張ツールは人間らしい動きをするために全て時間ランダムにする」: 待ち時間のばらつき（self.AxlxHumanWait・popup/content/ページの中と同じ1つ）
import "./human-wait.js";
// 2026-09-27 v2.5.32 竹内「重い順から治す」: 一括検索の前のタブの確かめ・地域が空なら検索しない・失敗の知らせ（self.AxlxBatchGuard・純関数）
import "./batch-guard.js";
// 2026-09-27 自動便（auto_schedule）の決まり: ITANDI も回す・タブが無ければ飛ばす・サイト／お客様の間・便の指定（self.AxlxAutoRun）
import "./auto-run.js";
// 2026-09-29 v2.5.39 通勤の到達時間で駅を選ぶ（直接入力の経路でも popup と同じ決め方）: self.AxlxOsakaTransit / self.AxlxCommuteReach
import "./osaka-transit.js";
import "./commute-reach.js";
// 2026-09-29 v2.5.40 竹内「なぜ固まっているのか」「画面開いているのも目で見ることができるのが理想」: 心拍・画面の写真・一括の見張り（self.AxlxSnapshotCore）
import "./snapshot-core.js";
// 2026-09-29 v2.5.41 竹内「一度送ったことがある物件はダウンロードもしないように」: 送付済みの部屋を一覧で選ばない（self.AxlxSentSkip）
import "./sent-skip.js";
// 2026-09-30 v2.5.42 竹内「ITANDI も一回での上限を作る。物件数で」「ITANDI で条件指定ちゃんとできていなければ…」: 条件が効いていない検索の見分け（self.AxlxItandiGuard）
import "./itandi-guard.js";
// 2026-09-30 v2.5.43 竹内「拡張ツールはリアプロと ITANDI を開いているので、同時に動かす形でも大丈夫ならそれで行う」: 同時に動かせるかの判定・2本の合流（self.AxlxParallelSites）
import "./parallel-sites.js";
// 2026-09-30 v2.5.43 竹内「更新順で検索していたら、その更新順以降は見なくて大丈夫」: 前回の検索の時刻の読み（self.AxlxUpdateOrderStop）
import "./update-order-stop.js";
import "./learn-refresh-gate.js"; // 2.8.183 束・手順書の強制取込判定（更新直後／欠落／needs_auto）
import "./bulk-panel-grasp.js"; // 2.8.217 一括パネル「誰・何件・次客・把握」
import "./condition-tiers-ext.js"; // 2.8.331 条件の段（第1／第2希望）の間取り・広さ差し替え
import "./api-wait-summary.js"; // 2.8.390 API の失敗・遅さを回の外でも数える（self.AxlxApiWaitSummary）
import "./search-next.js"; // 2.8.391 サーバーの次の手（/api/property-search-next・SEARCH_NEXT_STEP）の読み方（self.AxlxSearchNext）

// ── 2026-09-29 v2.5.40 SW のログの末尾（画面の写真に添える・最大80行） ──
//   console.log / warn / error をそのまま出したうえで、メモリの輪に貯める（storage.session へは15秒に1回まで）。
//   SW が作り直されても前の末尾を読み戻す（「止まる前に何をしていたか」が写真で分かるように）
var _extLogRing = [];
var _extLogSavedAt = 0;
(function () {
  try {
    var SC = self.AxlxSnapshotCore;
    if (!SC || self.__axlxLogWrapped) return;
    self.__axlxLogWrapped = true;
    ["log", "warn", "error"].forEach(function (lv) {
      var orig = console[lv].bind(console);
      console[lv] = function () {
        orig.apply(null, arguments);
        try {
          _extLogRing.push(SC.logLine(lv, arguments, Date.now()));
          if (_extLogRing.length > SC.LOG_MAX * 2) _extLogRing = SC.trimLog(_extLogRing, SC.LOG_MAX);
          if (Date.now() - _extLogSavedAt > 15000) {
            _extLogSavedAt = Date.now();
            chrome.storage.session.set({ extLogTail: SC.trimLog(_extLogRing, SC.LOG_MAX) }).catch(function () {});
          }
        } catch (_) {}
      };
    });
    chrome.storage.session.get("extLogTail").then(function (st) {
      if (st && Array.isArray(st.extLogTail) && st.extLogTail.length) {
        _extLogRing = SC.trimLog(st.extLogTail.concat([{ t: Date.now(), l: "log", m: "── SW が起動（ここから新しい SW）──" }], _extLogRing), SC.LOG_MAX);
      }
    }).catch(function () {});
  } catch (_) { /* ログの輪が作れなくても拡張は止めない */ }
})();

/**
 * 2026-12-05: 検索の見張り（心拍 lastSearch*／lastAudit*）。
 *   入っている時だけ x-snap-state に載せる。search-audit.js の post が __axlxNoteAuditWatch を呼ぶ。
 */
var _searchWatch = { lastSearchAt: null, lastSearchSite: null, lastAuditSentAt: null, lastAuditResult: null };
function _noteSearchWatch(site) {
  try {
    var A = self.AxlxSearchAudit;
    var key = A && A.siteKey ? A.siteKey(site) : String(site || "").toLowerCase();
    if (key === "realnetpro") key = "realpro";
    if (key !== "realpro" && key !== "itandi") key = key || null;
    _searchWatch.lastSearchAt = Date.now();
    if (key) _searchWatch.lastSearchSite = key;
  } catch (_) {}
}
function _noteAuditWatch(tag) {
  try {
    var t = String(tag || "ok").replace(/[^A-Za-z0-9_:.-]/g, "").slice(0, 40);
    if (!t) t = "ok";
    _searchWatch.lastAuditSentAt = Date.now();
    _searchWatch.lastAuditResult = t;
  } catch (_) {}
}
try { self.__axlxNoteAuditWatch = _noteAuditWatch; } catch (_) {}

// 待ち時間のばらつき（human-wait.js）。settle＝ページが落ち着くのを待つ固定の秒数（元より短くしない）／
//   poll＝条件を見る間隔（平均は元と同じ・回数で打ち切る待ちの長さは変えない）。読めない時は元の値。
function _settleMs(ms) { var H = self.AxlxHumanWait; return H ? H.settleDelay(ms) : ms; }
/** ★ 2.8.325: 枠の「待ち」行へ（id と秒数だけ送る。言葉は bulk-dl.js の WAIT_WORDS＝地図が正本）。残りは枠が数える */
/**
 * ★ 2.8.329 枠の待ち・押した行・リセットの位置は1回きりの知らせで、リセットの読み直しで枠ごと消えていた
 *   （#1677: 保険の86秒待ちの間、枠に残りの秒も押した結果も出ていなかった）。
 *   → 知らせと同時に session（axlx_box_live）にも書き、読み直した枠（bulk-dl.js）が起動時に戻す。
 */
var _boxLiveChain = Promise.resolve();
function _boxLiveSave(part, value) {
  // 続けて呼ばれても上書きし合わないよう1つずつ（読む→足す→書く）
  _boxLiveChain = _boxLiveChain.then(function () {
    return chrome.storage.session.get("axlx_box_live").then(function (st) {
      var cur = (st && st.axlx_box_live) || {};
      cur[part] = value;
      return chrome.storage.session.set({ axlx_box_live: cur });
    });
  }).catch(function () {});
}
/**
 * ★ 2.8.348: 止めてリセット後に枠だけ「リセット待ち／一覧N件」が残り、把握が空のまま入力が進むのを止める。
 *   session の待ち・押した・位置を消し、タブの待ち表示も下ろす。
 */
function _boxLiveClear(why) {
  _boxLiveChain = _boxLiveChain.then(function () {
    return chrome.storage.session.remove("axlx_box_live");
  }).catch(function () {});
  try {
    chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] }).then(function (tabs) {
      for (var i = 0; i < (tabs || []).length; i++) {
        try { chrome.tabs.sendMessage(tabs[i].id, { type: "axlx-bulk-wait", id: "", ms: 0 }).catch(function () {}); } catch (_) {}
        try { chrome.tabs.sendMessage(tabs[i].id, { type: "axlx-box-live-clear", why: String(why || "stop") }).catch(function () {}); } catch (_) {}
      }
    }).catch(function () {});
  } catch (_) {}
}
/** リセットがどの位置か（送付のあと＝次の客の条件へ／入れる前＝いまの客の条件へ）を枠へ */
function _bulkResetPosShow(phase) {
  var kind = phase === "pre_fill_reset" ? "pre_fill" : "post_send";
  var v = { kind: kind, at: Date.now() };
  _boxLiveSave("resetPos", v);
  try {
    chrome.tabs.query({ url: ["https://www.realnetpro.com/*"] }).then(function (tabs) {
      for (var i = 0; i < tabs.length; i++) {
        try { chrome.tabs.sendMessage(tabs[i].id, { type: "axlx-bulk-reset-pos", kind: kind }).catch(function () {}); } catch (_) {}
      }
    }).catch(function () {});
  } catch (_) {}
}
function _bulkWaitShow(id, ms) {
  _boxLiveSave("wait", { id: String(id || ""), until: Date.now() + Math.round(Number(ms) || 0) });
  try {
    chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] }).then(function (tabs) {
      for (var i = 0; i < tabs.length; i++) {
        try { chrome.tabs.sendMessage(tabs[i].id, { type: "axlx-bulk-wait", id: String(id || ""), ms: Math.round(Number(ms) || 0) }).catch(function () {}); } catch (_) {}
      }
    }).catch(function () {});
  } catch (_) {}
}
/**
 * ★ 2.8.326: 押した結果を枠の「押した」行へ（押した・押せず・遅れて押せた・空の確認）。言葉は bulk-dl.js の _setPressNote が作る
 * ★ 2.8.346: 検索後〜物件取得中に、遅れて来たリセット把握を載せない（0件／次へ不可→リセット処置の暴走）
 * ★ 2.8.359: 送付後リセット本線（phase=post_send_clear／待ち=reset_*／いま=リセット）は門を開けて載せる。
 *   取得中の紛れ込みは捨てず遅延配信（終了後に flush）。捨てると「押したのに把握できない→時間がたってから把握」になる。
 */
function _bulkPhaseLooksPostSearch(st) {
  try {
    var wait = st && st.axlx_box_live && st.axlx_box_live.wait;
    var wid = wait && Number(wait.until) > Date.now() ? String(wait.id || "") : "";
    // リセット本線の待ち中は「検索後」扱いにしない（送付後リセットの把握を通す）
    if (/^reset_/.test(wid) || wid === "api_reload") return false;
    // ★ 2.8.371: 読み直しで把握がまだ物件取得でも、リセット鍵が残っていれば押した／空確認の行を遅延しない
    var lk = st && st.axlx_reset_grasp_lock;
    if (lk && lk.on && Date.now() - Number(lk.at || 0) < 10 * 60000) return false;
    var ph = st && st.axlx_bulk_phase && String(st.axlx_bulk_phase.phase || "");
    if (/^(post_send_clear|pre_fill_reset|release_lock)$/.test(ph)) return false;
    var g = st && st.axlx_bulk_grasp;
    // ★ 2.8.370: タイムアウト／0件のあと waitingFor＝リセット・lastDone＝物件なしなら、いまが物件取得に戻っても押した把握を遅延しない
    if (g && String(g.waitingFor || "") === "リセット") return false;
    if (g && /検索結果0件|物件なし/.test(String(g.lastDone || ""))) return false;
    if (/^(search_to_sort|sort_lag|sort_resume_lag|acquire_after_search)$/.test(wid)) return true;
    var act = String((g && (g.currentAction || g.taskNow || g.nextMove)) || "");
    if (/検索結果0件|物件なしと把握|客完了→リセット/.test(act)) return false;
    if (/リセットを押す|リセット後|空を確か|空確認後|条件を読み直/.test(act)) return false;
    // ★ 2.8.359: 本番文言は「物件を取得している最中」（を入り）。旧「物件取得」だけだと門に当たらず取得中にリセット把握が交ざった
    // ★ 2.8.400: パネルの list 段の「いま」を「物件送付中」にした（竹内さん「物件送付中と分かるように」）。送付中も post-search に含める
    if (/検索後|結果表示を待|並べ替え|物件を?取得|取得している|物件送付|印刷用PDF|全部送付/.test(act)) return true;
    return false;
  } catch (_) { return false; }
}
/** ★ 2.8.370: この客の送付後リセットが空確認まで済んだか（裏が起き直しても session から戻す） */
/**
 * ★ 2.8.384: 一括の最中の客の印。session は1人分・20分で切れる。
 *   印が切れると、裏が起き直した再開が同じ客を第1希望からやり直す（本番 12/23 #1779→#1780 も、完了のあと古い一括が第1希望から始まっていた）。
 *   いまの一括（bornAt）が続く間だけ local に残し、止めてリセットで消す。個別検索は今まで通り session の20分。
 */
var BULK_TIER_KEEP_KEY = "axlx_bulk_tier_keep";
function _bulkTierKeepMem() {
  try { return self._axlxBulkTierKeep || null; } catch (_) { return null; }
}
function _bulkTierKeepSave(bag) {
  try { self._axlxBulkTierKeep = bag; } catch (_) {}
  try { chrome.storage.local.set({ axlx_bulk_tier_keep: bag }); } catch (_) {}
}
async function _bulkTierKeepLoad() {
  var bag = _bulkTierKeepMem();
  if (bag && bag.byCid) return bag;
  try {
    var st = await chrome.storage.local.get(BULK_TIER_KEEP_KEY);
    bag = st && st.axlx_bulk_tier_keep;
    if (bag) { try { self._axlxBulkTierKeep = bag; } catch (_) {} }
    return bag || null;
  } catch (_) { return null; }
}
async function _bulkTierKeepBornNow() {
  try {
    if (_bulkQueue && !_bulkQueue.done && Number(_bulkQueue.bornAt) > 0) return Number(_bulkQueue.bornAt);
  } catch (_) {}
  try {
    var st = await chrome.storage.session.get("axlx_bulk_queue");
    var q = st && st.axlx_bulk_queue;
    if (q && !q.done && Number(q.bornAt) > 0) return Number(q.bornAt);
  } catch (_) {}
  return 0;
}
function _bulkTierKeepPut(cid, field, rec) {
  if (!cid || !field || !rec) return;
  var born = 0;
  try { if (_bulkQueue && !_bulkQueue.done && Number(_bulkQueue.bornAt) > 0) born = Number(_bulkQueue.bornAt); } catch (_) { born = 0; }
  if (!born) return;
  var bag = _bulkTierKeepMem();
  if (!bag || Number(bag.bornAt) !== born) bag = { bornAt: born, byCid: {} };
  if (!bag.byCid) bag.byCid = {};
  var slot = bag.byCid[String(cid)] || {};
  slot[field] = rec;
  bag.byCid[String(cid)] = slot;
  _bulkTierKeepSave(bag);
}
async function _bulkTierKeepGet(cid, field) {
  if (!cid || !field) return null;
  var born = await _bulkTierKeepBornNow();
  if (!born) return null;
  var bag = await _bulkTierKeepLoad();
  if (!bag || Number(bag.bornAt) !== born || !bag.byCid) return null;
  var slot = bag.byCid[String(cid)];
  var rec = slot && slot[field];
  if (!rec || String(rec.cid) !== String(cid)) return null;
  return rec;
}
async function _bulkTierKeepBegin(bornAt, resume) {
  var born = Number(bornAt) || 0;
  if (!born) return;
  if (resume) {
    var bag = await _bulkTierKeepLoad();
    if (bag && Number(bag.bornAt) === born) return;
  }
  _bulkTierKeepSave({ bornAt: born, byCid: {} });
}
function _stampLastPsReset(cid, res) {
  // ★ 2.8.370: 成功は ok。reset 欄が無い成功（保険の戻り）も空確認済みとして残す。skipped は済みにしない
  var rec = { cid: String(cid || ""), ok: !!(res && res.ok && !res.skipped), at: Date.now() };
  try { self._axlxLastPsReset = rec; } catch (_) {}
  try { chrome.storage.session.set({ axlx_last_ps_reset: rec }); } catch (_) {}
  try { _bulkTierKeepPut(cid, "reset", rec); } catch (_) {}
}
async function _thisCidResetOk(cid) {
  if (!cid) return false;
  var lp = null;
  try { lp = self._axlxLastPsReset; } catch (_) { lp = null; }
  if (!lp) {
    try {
      var st = await chrome.storage.session.get("axlx_last_ps_reset");
      lp = st && st.axlx_last_ps_reset;
      if (lp) self._axlxLastPsReset = lp;
    } catch (_) { lp = null; }
  }
  if (!(lp && lp.ok && String(lp.cid) === String(cid) && Date.now() - Number(lp.at || 0) < 20 * 60 * 1000)) {
    try { lp = await _bulkTierKeepGet(cid, "reset"); } catch (_) { lp = null; }
  }
  if (!(lp && lp.ok && String(lp.cid) === String(cid))) return false;
  if (await _isBeforeOpenTier2(cid, lp.at)) return false;
  return true;
}
function _graspWantsResetNow(g) {
  if (!g) return false;
  if (String(g.waitingFor || "") === "リセット") return true;
  var blob = String(g.currentAction || "") + " " + String(g.taskNow || "") + " " + String(g.lastDone || "") + " " + String(g.nextMove || "");
  // 「条件を読み直」はリセット済みのあと。ここでリセット扱いにすると次客のAPI中にまた押す
  return /リセットを押す|リセット後|空を確か|空確認後|検索結果0件|物件なし|客完了→リセット/.test(blob);
}
/** ★ 2.8.370: 送付完了／0件スキップの合図が来た客。把握の書き込みより先に kick しても「仕事終わり」と見る */
function _stampCustomerDone(cid) {
  if (!cid) return;
  var rec = { cid: String(cid), at: Date.now() };
  try { self._axlxCustomerDone = rec; } catch (_) {}
  try { chrome.storage.session.set({ axlx_customer_done: rec }); } catch (_) {}
  try { _bulkTierKeepPut(cid, "done", rec); } catch (_) {}
}
async function _thisCidCustomerDone(cid) {
  if (!cid) return false;
  var rec = null;
  try { rec = self._axlxCustomerDone; } catch (_) { rec = null; }
  if (!rec) {
    try {
      var st = await chrome.storage.session.get("axlx_customer_done");
      rec = st && st.axlx_customer_done;
      if (rec) self._axlxCustomerDone = rec;
    } catch (_) { rec = null; }
  }
  if (!(rec && String(rec.cid) === String(cid) && Date.now() - Number(rec.at || 0) < 20 * 60 * 1000)) {
    try { rec = await _bulkTierKeepGet(cid, "done"); } catch (_) { rec = null; }
  }
  if (!(rec && String(rec.cid) === String(cid))) return false;
  if (await _isBeforeOpenTier2(cid, rec.at)) return false;
  return true;
}
/**
 * ★ 2.8.376: この客の第2希望を入れ始めた時刻。無ければ 0。
 *   第2希望の検索が済んだ後も返す（済んだ瞬間に第1希望の古い完了印が生き返り、送付中に「済んだ客」と見ないため）。
 */
async function _tier2StartedAt(cid) {
  try {
    var tp = await _tierProgressOf(cid);
    if (tp && Number(tp.rank) === 2 && Number(tp.t2At) > 0) return Number(tp.t2At);
  } catch (_) {}
  return 0;
}
/** ★ 2.8.376: 第2希望を入れ始めるより前の印（第1希望の完了・検索・リセット）か */
async function _isBeforeOpenTier2(cid, at) {
  var t2 = await _tier2StartedAt(cid);
  return !!(t2 && Number(at || 0) < t2);
}
/** ★ 2.8.373: この客の検索が終わった印。裏が死んでも、同じ客を第1希望からやり直さない */
function _stampLastSearchDone(cid, count, tierRank) {
  if (!cid) return;
  var rank = Number(tierRank) === 2 ? 2 : 1;
  // ★ 2.8.374: 同じ客の第2希望の印を、あとの第1希望の印で下げない（下げると第2希望をまた始める）
  try {
    var prev = self._axlxLastSearchDone;
    if (rank !== 2 && prev && String(prev.cid) === String(cid) && Number(prev.tierRank) === 2 && Date.now() - Number(prev.at || 0) < 20 * 60 * 1000) {
      rank = 2;
      if (count == null || count === "") count = prev.count;
    }
  } catch (_) {}
  try {
    var prog = self._axlxTierProgress;
    if (rank !== 2 && prog && String(prog.cid) === String(cid) && Number(prog.doneRank) === 2 && Date.now() - Number(prog.at || 0) < 20 * 60 * 1000) {
      rank = 2;
    }
  } catch (_) {}
  try {
    var keptProg = _bulkTierKeepMem();
    var keptSlot = keptProg && keptProg.byCid && keptProg.byCid[String(cid)];
    var keptP = keptSlot && keptSlot.progress;
    if (rank !== 2 && keptP && String(keptP.cid) === String(cid) && Number(keptP.doneRank) === 2) rank = 2;
    var keptL = keptSlot && keptSlot.last;
    if (rank !== 2 && keptL && String(keptL.cid) === String(cid) && Number(keptL.tierRank) === 2) {
      rank = 2;
      if (count == null || count === "") count = keptL.count;
    }
  } catch (_) {}
  var rec = {
    cid: String(cid),
    count: count == null || count === "" || !isFinite(Number(count)) ? null : Math.max(0, Math.floor(Number(count))),
    tierRank: rank,
    at: Date.now(),
  };
  try { self._axlxLastSearchDone = rec; } catch (_) {}
  try { chrome.storage.session.set({ axlx_last_search_done: rec }); } catch (_) {}
  try { _bulkTierKeepPut(cid, "last", rec); } catch (_) {}
  if (rank === 2) _stampTierProgress(cid, 2, 2);
}
/** ★ 2.8.374: この客の第2希望が始まったか・済んだか。裏が起き直しても第2希望を繰り返さない */
function _stampTierProgress(cid, rank, doneRank) {
  if (!cid) return;
  var prev = null;
  try { prev = self._axlxTierProgress; } catch (_) { prev = null; }
  var same = prev && String(prev.cid) === String(cid) && Date.now() - Number(prev.at || 0) < 20 * 60 * 1000;
  if (!same) {
    try {
      var keptBag = _bulkTierKeepMem();
      var keptSlot = keptBag && keptBag.byCid && keptBag.byCid[String(cid)];
      var keptPrev = keptSlot && keptSlot.progress;
      if (keptPrev && String(keptPrev.cid) === String(cid)) {
        prev = keptPrev;
        same = true;
      }
    } catch (_) {}
  }
  var rec = {
    cid: String(cid),
    rank: Number(rank) === 2 ? 2 : 1,
    doneRank: Math.max(same ? Number(prev.doneRank || 0) : 0, Number(doneRank) === 2 ? 2 : (Number(doneRank) === 1 ? 1 : 0)),
    at: Date.now(),
  };
  if (rec.rank === 2 && rec.doneRank < 1 && same) rec.doneRank = Number(prev.doneRank || 0);
  /**
   * ★ 2.8.376 本番 #1774→#1775: 第2希望の送付中に裏が起き直し、第1希望の「客完了・検索済み・リセット済み」の印を
   *   第2希望の物と見て、件数が少ない→また第2希望、と同じ客の第2希望を繰り返した（最後の客で終わらない）。
   *   第2希望を始めた時刻（t2At）より前の印は第1希望の物として、第2希望が開いている間は数えない。
   *   入れ始めた回数（t2Tries）も持ち、2回入れても終わりの印が来ない時は第2希望を済みと見る（3回目をしない）。
   */
  if (rec.rank === 2) {
    var _prevT2 = same && Number(prev.rank) === 2 ? prev : null;
    rec.t2At = _prevT2 && Number(_prevT2.t2At) > 0 ? Number(_prevT2.t2At) : rec.at;
    rec.t2Tries = (_prevT2 ? Number(_prevT2.t2Tries || 0) : 0) + (rec.doneRank === 2 ? 0 : 1);
    if (_prevT2 && rec.doneRank === 2) rec.t2Tries = Number(_prevT2.t2Tries || 0);
  }
  try { self._axlxTierProgress = rec; } catch (_) {}
  try { chrome.storage.session.set({ axlx_tier_progress: rec }); } catch (_) {}
  try { _bulkTierKeepPut(cid, "progress", rec); } catch (_) {}
}
async function _tierProgressOf(cid) {
  if (!cid) return null;
  var rec = null;
  try { rec = self._axlxTierProgress; } catch (_) { rec = null; }
  if (!rec || String(rec.cid) !== String(cid)) {
    try {
      var st = await chrome.storage.session.get("axlx_tier_progress");
      rec = st && st.axlx_tier_progress;
      if (rec) self._axlxTierProgress = rec;
    } catch (_) { rec = null; }
  }
  if (!rec || String(rec.cid) !== String(cid) || Date.now() - Number(rec.at || 0) >= 20 * 60 * 1000) {
    try { rec = await _bulkTierKeepGet(cid, "progress"); } catch (_) { rec = null; }
  }
  if (!rec || String(rec.cid) !== String(cid)) return null;
  return rec;
}
async function _lastSearchDoneOf(cid) {
  if (!cid) return null;
  var rec = null;
  try { rec = self._axlxLastSearchDone; } catch (_) { rec = null; }
  if (!rec || String(rec.cid) !== String(cid)) {
    try {
      var st = await chrome.storage.session.get("axlx_last_search_done");
      rec = st && st.axlx_last_search_done;
      if (rec) self._axlxLastSearchDone = rec;
    } catch (_) { rec = null; }
  }
  if (!rec || String(rec.cid) !== String(cid) || Date.now() - Number(rec.at || 0) >= 20 * 60 * 1000) {
    try { rec = await _bulkTierKeepGet(cid, "last"); } catch (_) { rec = null; }
  }
  if (!rec || String(rec.cid) !== String(cid)) return null;
  if (Number(rec.tierRank) !== 2 && await _isBeforeOpenTier2(cid, rec.at)) return null;
  return rec;
}
/** ★ 2.8.375: この客の検索のあと、送付がまだ終わっていない。再開で第1希望から入れ直さない
 *   本番 #1769→#1770: 検索終わりの印は送付の終わりにしか書いていなかった。2頁目の送付中に裏が起き直し、
 *   印が無いので同じ客を入れ直し、結果ページのまま入力前リセットが送付を割った。 */
async function _bulkSameCidSearchOpen(cid) {
  if (!cid) return false;
  var done = false;
  try { done = await _thisCidCustomerDone(cid); } catch (_) { done = false; }
  if (done) return false;
  try {
    var last = await _lastSearchDoneOf(cid);
    if (last) return true;
  } catch (_) {}
  var t2Open = await _tier2StartedAt(cid);
  try {
    var st = await chrome.storage.session.get(["axlx_pending_auto_send", "axlx_search_grasped"]);
    var pa = st && st.axlx_pending_auto_send;
    if (pa && String(pa.customerId || "") === String(cid)) {
      var age = Date.now() - Number(pa.ts || 0);
      // 送付は頁の上限まで10分を超える。印の10分切れだけで送付終わりと見ない
      if (age >= 0 && age < 30 * 60 * 1000 && !(t2Open && Number(pa.ts || 0) < t2Open)) return true;
    }
    // ★ 2.8.376: 第2希望で検索を押したあと（fill-done の印が届く前に裏が落ちた回）も、送付中として入れ直さない
    var sg = st && st.axlx_search_grasped;
    if (t2Open && sg && String(sg.customerId || "") === String(cid) && Number(sg.at || 0) >= t2Open && Date.now() - Number(sg.at || 0) < 30 * 60 * 1000) return true;
  } catch (_) {}
  /**
   * ★ 2.8.380 本番 #1776（竹内さん「並べ替えの次の物件取得を把握しておらず、保険のリセットがいまの次の動きになっている」）:
   *   検索→並べ替えの最中に裏が落ち、検索済みの印（search_done_hold）を書く前だった。起き直しは「検索前」と見て
   *   同じ客を入力前リセットからやり直し、並べ替えの窓に押すのを見送られて「押せなかった→リセット保険」がいまになった。
   *   地図（i_sw_restart）は「止まった段から続ける」＝並べ替えの次は物件取得。リセットは取得する物件が無い時・送付が終わった時だけ。
   *   → 裏が自分で開いた並べ替えの窓（axlx_quiet kind=sort・この客・期限内）と、戻した一括の回の fill_done(ok) も検索済みの証拠にする。
   */
  if (await _bulkSearchedEvidence(cid, t2Open)) return true;
  return false;
}
/** 検索が済んでいる証拠（並べ替えの窓・戻した回の fill_done）。どちらも無ければ "" */
async function _bulkSearchedEvidence(cid, t2Open) {
  if (!cid) return "";
  var now = Date.now();
  try {
    var sqSt = await chrome.storage.session.get(QUIET_KEY);
    var sq = sqSt && sqSt[QUIET_KEY];
    if (sq && sq.kind === "sort" && String(sq.cid || "") === String(cid) && Number(sq.until || 0) > now && !(t2Open && Number(sq.since || 0) < t2Open)) return "sort_window";
  } catch (_) {}
  try {
    await _auditRestoreP;
    var open = _auditTracker && _auditTracker.listOpen ? _auditTracker.listOpen() : [];
    for (var i = 0; i < open.length; i++) {
      var r = open[i];
      if (!r || r.trigger !== "bulk_manual" || String(r.property_customer_id || "") !== String(cid)) continue;
      var steps = Array.isArray(r.steps) ? r.steps : [];
      for (var j = steps.length - 1; j >= 0; j--) {
        var s = steps[j];
        if (!s || s.k !== "fill_done" || s.d !== "ok") continue;
        var at = Number(s.at || 0);
        if (now - at < 20 * 60 * 1000 && !(t2Open && at < t2Open)) return "run_fill_done";
      }
    }
  } catch (_) {}
  return "";
}
/** ★ 2.8.373: 第1希望が済んだ客を、再開で第1希望からやり直すか／第2希望か／次客か
 *   searched＝検索の件数印がある。finished＝送付完了か、検索のあとリセット空確認まで済んだ。
 *   検索終わりの印だけで次客へ進めると、送付の途中で裏が起き直した時に送付を割る。 */
async function _bulkFinishedPlan(cid) {
  var out = { searched: false, finished: false, needTier2: false, count: null, tierRank: 1 };
  if (!cid) return out;
  var last = await _lastSearchDoneOf(cid);
  var done = await _thisCidCustomerDone(cid);
  var resetOk = await _thisCidResetOk(cid);
  if (last) out.searched = true;
  if (!done && !(last && resetOk)) return out;
  out.finished = true;
  out.searched = true;
  out.count = last && last.count != null ? last.count : null;
  out.tierRank = last && Number(last.tierRank) === 2 ? 2 : 1;
  // ★ 2.8.374: 第2希望が済んだ印があれば、件数が線未満でも次のお客さんへ（第2希望を繰り返さない）
  try {
    var _tp = await _tierProgressOf(cid);
    if (_tp && Number(_tp.doneRank) === 2) out.tierRank = 2;
  } catch (_) {}
  // ★ 2.8.388: 送れた件数の印が空でも、枠が「この希望は完了・件数」と把握していれば、その件数で次を決める
  try {
    var _stDoneG = await chrome.storage.session.get("axlx_bulk_grasp");
    var _gDone = _stDoneG && _stDoneG.axlx_bulk_grasp;
    var _sameDoneG = !!(_gDone && (
      String(_gDone.currentId || "") === String(cid) ||
      (_gDone.lastSearch && String(_gDone.lastSearch.id || "") === String(cid))
    ));
    if (_sameDoneG && String(_gDone.doneTier || "") === "第2希望") {
      out.tierRank = 2;
      if (out.count == null && _gDone.doneCount != null && isFinite(Number(_gDone.doneCount))) {
        out.count = Math.max(0, Math.floor(Number(_gDone.doneCount)));
      }
    } else if (_sameDoneG && out.count == null) {
      if (_gDone.doneCount != null && isFinite(Number(_gDone.doneCount))) out.count = Math.max(0, Math.floor(Number(_gDone.doneCount)));
      else if (_gDone.lastSearch && String(_gDone.lastSearch.id || "") === String(cid) && _gDone.lastSearch.count != null && isFinite(Number(_gDone.lastSearch.count))) {
        out.count = Math.max(0, Math.floor(Number(_gDone.lastSearch.count)));
      }
    }
  } catch (_) {}
  if (out.tierRank === 2) return out;
  if (!self.AxlxConditionTiers || !self.AxlxConditionTiers.decideRetry) return out;
  try {
    var cust = await _fetchOneCustomerById(cid);
    var meta = cust && self.AxlxConditionTiers.apply ? self.AxlxConditionTiers.apply(cust, 1) : null;
    var _decFin = self.AxlxConditionTiers.decideRetry({
      rank: 1,
      hasRetry: !!(meta && meta.hasRetry),
      minResults: meta && meta.minResults,
      sentCount: out.count,
      searchCount: null,
      countUnknown: out.count == null,
      alreadyTier2: false,
    });
    out.needTier2 = !!_decFin.needTier2;
    out.tierDecide = _decFin;
  } catch (_) { out.needTier2 = false; }
  return out;
}
/** ★ 2.8.382: 第2希望の判断文。一括・再開・個別で同じ関数の結果を残す */
/** ★ 2.8.386 竹内さん「第二希望あればつぎは第二希望で第二希望の次が次のお客さん」
 *   客完了の枠が「次=次のお客さん」と先に書くと、第2希望がつぎに入らない。
 *   判断は decideRetry と同じ（送れた件数・線5・段2）。線と段の作り方は変えない。 */
async function _publishHandoffNextGrasp(cid, runId, sentCount) {
  var plan = { finished: false, needTier2: false, tierDecide: null };
  try { if (cid) plan = await _bulkFinishedPlan(String(cid)); } catch (_) {}
  /**
   * ★ 2.8.387: 第2希望を始めた／終えた客は、送れた件数が線未満でも、もう一度第2希望とは判断しない。
   *   第2希望が開くと第1希望の完了印は数えない。印がまだ第2希望になっていない隙に、
   *   送れた件数だけで第1希望として見直すと、第2希望のあと「つぎ＝第2希望」に戻る。
   */
  var _alreadyT2 = Number(plan && plan.tierRank) === 2;
  try {
    if (cid && !_alreadyT2) {
      var _progH = await _tierProgressOf(String(cid));
      var _lastH = await _lastSearchDoneOf(String(cid));
      if ((_progH && (Number(_progH.rank) === 2 || Number(_progH.doneRank) === 2))
        || (_lastH && Number(_lastH.tierRank) === 2)) _alreadyT2 = true;
    }
  } catch (_) {}
  if (_alreadyT2) {
    plan.needTier2 = false;
    plan.tierRank = 2;
    plan.finished = true;
  } else if (sentCount != null && isFinite(Number(sentCount)) && plan && Number(plan.tierRank) !== 2) {
    try {
      var custH = await _fetchOneCustomerById(String(cid));
      var metaH = custH && self.AxlxConditionTiers && self.AxlxConditionTiers.apply ? self.AxlxConditionTiers.apply(custH, 1) : null;
      var decH = _tier2DecideFromMeta(metaH, Number(sentCount), null, false, 1, false);
      plan.needTier2 = !!decH.needTier2;
      plan.tierDecide = decH;
      plan.count = Number(sentCount);
      plan.finished = true;
    } catch (_) {}
  }
  var need = !!(plan && plan.needTier2 && Number(plan.tierRank) !== 2);
  var _doneTierH = (Number(plan && plan.tierRank) === 2 || _alreadyT2) ? "第2希望" : "第1希望";
  var _doneCountH = plan && plan.count != null && isFinite(Number(plan.count))
    ? Math.max(0, Math.floor(Number(plan.count)))
    : (sentCount != null && isFinite(Number(sentCount)) ? Math.max(0, Math.floor(Number(sentCount))) : null);
  try {
    var stH = await chrome.storage.session.get("axlx_bulk_grasp");
    var gH = stH && stH.axlx_bulk_grasp;
    // ★ 2.8.389: 把握が空でも、この客の完了とつぎを枠へ載せる。個別扱いでも第2希望を落とさない
    if (!gH || !(Number(gH.total) > 0)) {
      var _nmH = "";
      try {
        var _cuH = cid ? await _fetchOneCustomerById(String(cid)) : null;
        _nmH = _cuH && (_cuH.customer_name || _cuH.name) ? String(_cuH.customer_name || _cuH.name) : "";
      } catch (_) { _nmH = ""; }
      gH = {
        total: 1, index: 1,
        currentName: _nmH, currentId: String(cid || ""),
        nextName: "", nextId: "", names: _nmH ? [_nmH] : [],
      };
    } else if (cid && String(gH.currentId || "") !== String(cid)) {
      // つぎを出す前に、いまの客が次のお客さんへ先に進んでいたら、完了した客へ戻す
      var _namesH = Array.isArray(gH.names) ? gH.names.slice() : [];
      var _idxH = -1;
      var _nmBack = "";
      try {
        var _cuBack = await _fetchOneCustomerById(String(cid));
        _nmBack = _cuBack && (_cuBack.customer_name || _cuBack.name) ? String(_cuBack.customer_name || _cuBack.name) : "";
      } catch (_) { _nmBack = ""; }
      if (_nmBack) {
        for (var _in = 0; _in < _namesH.length; _in++) {
          if (String(_namesH[_in] || "").replace(/\s+/g, "") === _nmBack.replace(/\s+/g, "")) { _idxH = _in; break; }
        }
        gH.currentName = _nmBack;
      }
      gH.currentId = String(cid);
      if (_idxH >= 0) {
        gH.index = _idxH + 1;
        gH.nextName = _namesH[_idxH + 1] || "";
        gH.nextId = "";
      }
    }
    if (gH && Number(gH.total) > 0) {
      gH.nextIsTier2 = need;
      gH.nextMove = need
        ? "空を確かめてから第2希望へ"
        : (gH.nextName ? "空を確かめてから次のお客さんへ" : "一括完了");
      if (!need) gH.nextIsTier2 = false;
      // ★ 2.8.388: どの希望が完了したかを残し、つぎの行動と結ぶ。完了が分からないと第1希望や第2希望を繰り返す
      gH.doneTier = _doneTierH;
      gH.doneCount = _doneCountH;
      gH.lastDone = _doneTierH + "が完了";
      gH.tierLabel = _doneTierH;
      gH.lastSearch = {
        name: String(gH.currentName || "").slice(0, 20),
        id: String(cid || gH.currentId || ""),
        tier: _doneTierH,
        summary: gH.lastSearch && gH.lastSearch.summary ? String(gH.lastSearch.summary).slice(0, 60) : "",
        count: _doneCountH,
      };
      await _publishBulkGrasp(gH);
    }
  } catch (_) {}
  try {
    if (runId) {
      if (plan && plan.tierDecide) _auditStep(runId, "tier_decide", _tier2DecideText(plan.tierDecide));
      var curH = "";
      var nxtH = "";
      try {
        var st2 = await chrome.storage.session.get("axlx_bulk_grasp");
        var g2 = st2 && st2.axlx_bulk_grasp;
        curH = g2 && g2.currentName ? String(g2.currentName).slice(0, 16) : "";
        nxtH = g2 && g2.nextName ? String(g2.nextName).slice(0, 16) : "";
      } catch (_) {}
      _auditStep(
        runId,
        "tier_done_grasp",
        (_doneTierH + "が完了 件数=" + (_doneCountH == null ? "?" : _doneCountH) + (need ? " つぎ=第2希望" : " つぎ=次のお客さん")).slice(0, 120),
      );
      _auditStep(
        runId,
        "handoff_next_grasp",
        (need
          ? ("つぎ=第2希望 いま=" + (curH || "-") + " 第2希望の次=" + (nxtH || "（末）"))
          : ("つぎ=次のお客さん いま=" + (curH || "-") + " 次=" + (nxtH || "（末）"))
        ).slice(0, 120),
      );
      _auditStep(
        runId,
        "loop_advance",
        (need
          ? ("客完了→第2希望 いま=" + (curH || "-") + " 第2希望の次=" + (nxtH || "（末）"))
          : ("客完了→次へ いま=" + (curH || "-") + " 次=" + (nxtH || "（末）"))
        ).slice(0, 120),
      );
    }
  } catch (_) {}
  return plan;
}
function _tier2DecideText(d) {
  try {
    if (self.AxlxConditionTiers && self.AxlxConditionTiers.decideRetryText) return self.AxlxConditionTiers.decideRetryText(d);
  } catch (_) {}
  return "枝=?";
}
function _tier2DecideFromMeta(meta, sentCount, searchCount, countUnknown, rank, alreadyTier2) {
  if (!self.AxlxConditionTiers || !self.AxlxConditionTiers.decideRetry) {
    return { needTier2: false, branch: "count_missing", count: null, countFrom: "none", minResults: 5 };
  }
  return self.AxlxConditionTiers.decideRetry({
    rank: rank == null ? 1 : rank,
    hasRetry: !!(meta && meta.hasRetry),
    minResults: meta && meta.minResults,
    sentCount: sentCount,
    searchCount: searchCount,
    countUnknown: !!countUnknown,
    alreadyTier2: !!alreadyTier2,
  });
}
/** ★ 2.8.359: リセット押す直前に把握を「リセットを押す最中」へ（物件取得のまま門が閉じる穴） */
function _announceResetGrasp(phase) {
  try {
    chrome.storage.session.get(["axlx_bulk_grasp", "axlx_box_live"]).then(function (st) {
      var g = st && st.axlx_bulk_grasp;
      if (!g || !(Number(g.total) > 0)) return;
      // ★ 2.8.371: 押したあと settle／空確認へ進んだ「いま」を、遅れて届いた announce で押す最中へ戻さない
      var wait = st && st.axlx_box_live && st.axlx_box_live.wait;
      var wid = wait && Number(wait.until) > Date.now() ? String(wait.id || "") : "";
      var act = String(g.currentAction || "");
      if (/^reset_(settle|empty_check|done_gap|insure)$/.test(wid) || /リセット後|空を確か|空確認後|落ち着|条件を読み直/.test(act)) {
        return;
      }
      g.currentAction = "リセットを押す最中";
      var _t2Ann = !!g.nextIsTier2;
      // ★ 2.8.401: 最終客（次客なし）は「次のお客さんへ」と書かず「一括完了」を残す。
      //   旧は nextName を見ずに「空を確かめてから次のお客さんへ」で上書きし、送付完了の合図が書いた
      //   「一括完了」を潰してパネルが「全員完了」にならなかった（自動2客の実測 2027-01-01）。
      g.nextMove = phase === "pre_fill_reset"
        ? (_t2Ann ? "空を確かめてから第2希望の条件を読み直して入れる" : "空を確かめてから条件を入れる")
        : (_t2Ann ? "空を確かめてから第2希望へ" : (g.nextName ? "空を確かめてから次のお客さんへ" : "一括完了"));
      g.waitingFor = "リセット";
      g.taskNow = "";
      try { _publishBulkGrasp(g); } catch (_) {}
    }).catch(function () {});
  } catch (_) {}
}
function _bulkPressShow(what, result, detail) {
  var w = String(what || "");
  var r = String(result || "");
  var d = String(detail || "");
  var at = Date.now();
  var deliver = function () {
    _boxLiveSave("press", { what: w, result: r, detail: d, at: at });
    try {
      chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] }).then(function (tabs) {
        for (var i = 0; i < tabs.length; i++) {
          try { chrome.tabs.sendMessage(tabs[i].id, { type: "axlx-bulk-press", what: w, result: r, detail: d }).catch(function () {}); } catch (_) {}
        }
      }).catch(function () {});
    } catch (_) {}
  };
  if (/^reset/.test(w)) {
    try {
      chrome.storage.session.get(["axlx_box_live", "axlx_bulk_grasp", "axlx_bulk_phase", "axlx_reset_grasp_lock"]).then(function (st) {
        if (_bulkPhaseLooksPostSearch(st)) {
          // ★ 2.8.359: 捨てない→遅延。取得が終わったら枠が flush する
          try {
            chrome.storage.session.set({
              axlx_pending_reset_press: { what: w, result: r, detail: d, at: at },
            });
          } catch (_) {}
          try {
            var rid = _bulkPhaseRunId || (_bulkAudit && _bulkAudit.runId) || null;
            if (rid) _auditStep(rid, "reset_press_defer_post_search", (w + ":" + r + "（取得中→遅延配信）").slice(0, 120));
          } catch (_) {}
          // 旧印も残す（監査・bn の追尾用。捨てたのではなく遅延）
          try {
            var rid2 = _bulkPhaseRunId || (_bulkAudit && _bulkAudit.runId) || null;
            if (rid2) _auditStep(rid2, "reset_press_skip_post_search", (w + ":" + r + "（defer）").slice(0, 120));
          } catch (_) {}
          return;
        }
        deliver();
      }).catch(function () { deliver(); });
      return;
    } catch (_) {}
  }
  deliver();
}
function _pollMs(ms) { var H = self.AxlxHumanWait; return H ? H.pollDelay(ms) : ms; }

const UNDERBAR_SITES = ["realnetpro.com", "system.reins.jp"];

// ── レインズ新タブ監視（window.openで開かれるタブからPDFを取得）────────────
// openerTabId → { senderTabId, timerId }
const reinsTabWatchers = new Map();

// ── itandi ダウンロード監視（JSフック失敗時のフォールバック）────────────────
// タブIDではなく時刻ベースで管理（window.openで開いた新タブのDLにも対応）
let itandiWatchExpiry     = 0; // epoch ms
let itandiWatchOriginalTab = 0; // 結果を返す元タブ

// ── レインズ一括PDFダウンロードをLINE送信に横取り ─────────────────────────────
// 図面一括取得 → 確認ダイアログOK → Chrome download bar
// JSフックでは捕捉できない場合（Content-Disposition: attachment の直DL）を chrome.downloads で補完
// ダウンロードはキャンセルしない（ユーザーのファイルはそのまま保存される）
chrome.downloads.onCreated.addListener((downloadItem) => {
  const url    = downloadItem.url || "";
  const dlTabId = downloadItem.tabId;

  // ── itandi PDF ダウンロードキャプチャ（時刻ベース・タブID不問）────────────
  // Bug fix: window.openで開いた新タブのdlTabIdは元タブと一致しないため時刻ベースで判定
  if (itandiWatchExpiry > 0 && Date.now() < itandiWatchExpiry) {
    const isMaybePdf =
      url.includes(".pdf") ||
      (downloadItem.mime || "").includes("pdf") ||
      (downloadItem.mime || "").includes("octet-stream");
    if (isMaybePdf) {
      const originalTabId = itandiWatchOriginalTab;
      itandiWatchExpiry     = 0;
      itandiWatchOriginalTab = 0;
      // LINEに送るだけなのでファイルを保存しない（Adobeが開くのを防ぐ）
      chrome.downloads.cancel(downloadItem.id).catch(() => {});
      console.log("[AXLX BG] itandi DL検知 url=" + url.slice(0, 80) + " → originalTab=" + originalTabId);

      // BGサービスワーカーからfetch（host_permissionsがあるitandibb.comはCORSなし）
      // S3/CDN URL はフォールバックで元タブのMAIN worldからfetch
      (async () => {
        let b64 = null;
        try {
          const r = await fetch(url, { credentials: "include" });
          const buf = await r.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const chunks = [];
          for (let i = 0; i < bytes.length; i += 8192) {
            chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
          }
          b64 = btoa(chunks.join(""));
          console.log("[AXLX BG] itandi DL BG-fetch成功 " + Math.round(b64.length / 1024) + "KB");
        } catch (e1) {
          console.warn("[AXLX BG] itandi DL BG-fetch失敗:", e1.message, "→ MAIN world fallback");
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: originalTabId },
              world: "MAIN",
              func: (pdfUrl) => {
                return fetch(pdfUrl, { credentials: "include" })
                  .then((r) => r.arrayBuffer())
                  .then((buf) => {
                    const bytes = new Uint8Array(buf);
                    const chunks = [];
                    for (let i = 0; i < bytes.length; i += 8192) {
                      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
                    }
                    return btoa(chunks.join(""));
                  })
                  .catch(() => null);
              },
              args: [url],
            });
            b64 = results?.[0]?.result || null;
            if (b64) console.log("[AXLX BG] itandi DL MAIN-fetch成功 " + Math.round(b64.length / 1024) + "KB");
          } catch (e2) {
            console.error("[AXLX BG] itandi DL MAIN-fetch失敗:", e2.message);
          }
        }
        if (b64) {
          chrome.tabs.sendMessage(originalTabId, { type: "axlx-itandi-pdf-by-download", b64, ts: Date.now() })
            .catch((e) => console.error("[AXLX BG] itandi sendMessage error:", e.message));
        } else {
          console.warn("[AXLX BG] itandi DL capture null（全fetchパス失敗）");
        }
      })();
    }
  }

  // ── レインズ PDF ダウンロードキャプチャ ──────────────────────────────────────
  if (reinsTabWatchers.size === 0) return; // 監視中でない

  // blob:URL はJSフック側で捕捉済みのため除外、reins.jp ドメインのみ対象
  if (url.startsWith("blob:") || !url.includes("reins.jp")) return;

  // senderTabId（レインズを開いているタブ）を取得
  let senderTabId = null;
  for (const [, entry] of reinsTabWatchers) {
    senderTabId = entry.senderTabId;
    break;
  }
  if (!senderTabId) return;

  // ダウンロードをキャンセルしてAdobeが開くのを防ぐ（内容はMAIN world fetchで取得）
  chrome.downloads.cancel(downloadItem.id).catch(() => {});
  console.log("[AXLX BG] 一括DL検知 → キャンセル & MAINworld再fetch:", url.slice(0, 80));

  // レインズタブのMAIN worldでURLをfetch（ページのセッションCookieが自動的に使われる）
  chrome.scripting.executeScript({
    target: { tabId: senderTabId },
    world: "MAIN",
    func: (pdfUrl) => {
      return fetch(pdfUrl)
        .then((r) => {
          const ct = r.headers.get("content-type") || "";
          if (!ct.includes("pdf") && !ct.includes("octet")) return null;
          return r.arrayBuffer();
        })
        .then((buf) => {
          if (!buf) return null;
          const bytes = new Uint8Array(buf);
          const chunks = [];
          for (let i = 0; i < bytes.length; i += 8192) {
            chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
          }
          return btoa(chunks.join(""));
        })
        .catch(() => null);
    },
    args: [url],
  }).then((results) => {
    const b64 = results?.[0]?.result;
    if (b64) {
      console.log("[AXLX BG] 一括PDF取得成功 → senderTab送信");
      chrome.tabs.sendMessage(senderTabId, {
        type: "axlx-reins-pdf-captured",
        b64,
        ts: Date.now(),
      }).catch((e) => console.error("[AXLX BG] sendMessage error:", e.message));
      // M8修正: 即時 clear() を廃止。複数PDF一括DLでは2件目以降がここに来るため
      // 既存の35秒タイマーで自然消化させる（全件完了後に watcher が自動削除される）
    } else {
      console.warn("[AXLX BG] 一括PDF fetch null（URLが期限切れ or 非PDF）");
    }
  }).catch((e) => {
    console.error("[AXLX BG] 一括PDF executeScript error:", e.message);
  });
});

chrome.tabs.onCreated.addListener((tab) => {
  const newTabId = tab.id;
  let senderTabId = null;
  let watcherKey  = null;

  if (tab.openerTabId && reinsTabWatchers.has(tab.openerTabId)) {
    // 正常パス: openerTabId が一致
    const entry = reinsTabWatchers.get(tab.openerTabId);
    senderTabId = entry.senderTabId;
    watcherKey  = tab.openerTabId;
  } else if (reinsTabWatchers.size > 0) {
    // フォールバック: 図面一括取得が window.open 以外の方法でタブを開く場合
    // ウォッチャーが有効なら最初のエントリを使う
    for (const [key, entry] of reinsTabWatchers) {
      senderTabId = entry.senderTabId;
      watcherKey  = key;
      break;
    }
  }

  if (!senderTabId) return;

  // タイマーをリセット（複数タブが連続で開く一括取得に対応）
  const existing = reinsTabWatchers.get(watcherKey);
  if (existing) clearTimeout(existing.timerId);
  const newTimer = setTimeout(() => reinsTabWatchers.delete(watcherKey), 35000);
  reinsTabWatchers.set(watcherKey, { senderTabId, timerId: newTimer });

  console.log("[AXLX BG] レインズ新タブ検知 id=" + newTabId + " openerTabId=" + tab.openerTabId + " senderTabId=" + senderTabId);

  // タブのロード完了後にPDFを取得して元のタブに送信する
  function captureFromTab(updatedTab) {
    const url = updatedTab.url || "";
    console.log("[AXLX BG] 新タブ完了:", url.slice(0, 80));

    // レインズ外のURLはスキップ（誤検知でユーザーのタブを閉じないため）
    if (url && !url.includes("system.reins.jp") && !url.startsWith("blob:") && url !== "about:blank") {
      console.log("[AXLX BG] レインズ外URL → スキップ（タブ維持）");
      return;
    }

    // MAIN worldにスクリプトを注入してfetch経由でPDFデータを取得
    chrome.scripting.executeScript({
      target: { tabId: newTabId },
      world: "MAIN",
      func: () => {
        return fetch(location.href)
          .then((r) => {
            const ct = r.headers.get("content-type") || "";
            if (!ct.includes("pdf") && !ct.includes("octet")) {
              return null; // PDFでない場合はスキップ
            }
            return r.arrayBuffer();
          })
          .then((buf) => {
            if (!buf) return null;
            const bytes = new Uint8Array(buf);
            const chunks = [];
            for (let i = 0; i < bytes.length; i += 8192) {
              chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
            }
            return btoa(chunks.join(""));
          })
          .catch(() => null);
      },
    }).then((results) => {
      const b64 = results?.[0]?.result;
      // 新タブを閉じる
      chrome.tabs.remove(newTabId).catch(() => {});
      if (b64) {
        console.log("[AXLX BG] 新タブPDF取得成功 → 元タブに送信");
        chrome.tabs.sendMessage(senderTabId, {
          type: "axlx-reins-pdf-captured",
          b64,
          ts: Date.now(),
        }).catch((e) => console.error("[AXLX BG] sendMessage error:", e.message));
      } else {
        console.warn("[AXLX BG] 新タブからPDF取得失敗（null）");
      }
    }).catch((e) => {
      console.error("[AXLX BG] 新タブ注入エラー:", e.message);
      chrome.tabs.remove(newTabId).catch(() => {});
    });
  }

  // タブ更新リスナー
  const onUpdated = (tabId, changeInfo, updatedTab) => {
    if (tabId !== newTabId || changeInfo.status !== "complete") return;
    chrome.tabs.onUpdated.removeListener(onUpdated);
    captureFromTab(updatedTab);
  };
  chrome.tabs.onUpdated.addListener(onUpdated);

  // タブが既にcomplete状態の場合のフォールバック
  setTimeout(() => {
    chrome.tabs.get(newTabId, (t) => {
      if (chrome.runtime.lastError) return;
      if (t?.status === "complete") {
        chrome.tabs.onUpdated.removeListener(onUpdated);
        captureFromTab(t);
      }
    });
  }, 500);
});

function isUnderbarSite(url) {
  return !!url && UNDERBAR_SITES.some((s) => url.includes(s));
}

function setupSidePanel() {
  try {
    if (chrome.sidePanel?.setPanelBehavior) {
      chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
  } catch (e) {
    // サービスワーカー起動クラッシュを防ぐ（sidePanel API の同期エラーを吸収）
    console.warn("[AXLX BG] setupSidePanel error:", e.message);
  }
}

function configureSidePanelForTab(tabId, url) {
  if (!chrome.sidePanel?.setOptions) return;
  chrome.sidePanel.setOptions({ tabId, enabled: !isUnderbarSite(url) }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(setupSidePanel);
chrome.runtime.onStartup.addListener(setupSidePanel);
setupSidePanel();

/**
 * ★ 2026-11-22 2.8.183 竹内さん「すぐ反映／ポップアップ無しでも」:
 *   拡張の再読込・更新の直後に束を強制取込（read_count を付ける）。
 *   ポップアップを開かなくても、chrome://extensions 再読込だけで新手順書へ寄せる。
 */
function _learnRefreshOnInstalled(details) {
  try {
    var reason = String((details && details.reason) || "");
    if (reason !== "install" && reason !== "update") return;
    chrome.storage.local.set({
      axlx_learn_after_update: true,
      axlx_learn_after_update_at: Date.now(),
      axlx_learn_after_update_reason: reason,
    }, function () {
      try {
        console.log("[learn] 拡張" + reason + " → 束を強制取り込みます（ポップアップ不要）");
      } catch (_) {}
      try {
        _refreshLearnedBundleQueued(true).then(function (r) {
          try {
            console.log(
              "[learn] 更新直後の取込:",
              (r && (r.skipped || (r.ok ? "ok" : "ng"))) || "?",
              "read=" + ((r && r.server_read_count != null) ? r.server_read_count : "?"),
              "needs_auto=" + !!(r && r.needs_auto),
            );
          } catch (_) {}
        }).catch(function () {});
      } catch (_) {}
    });
  } catch (_) {}
}
try { chrome.runtime.onInstalled.addListener(_learnRefreshOnInstalled); } catch (_) {}

// 2026-10-06 v2.5.77 竹内「常に自動モードではなくて、光って選択するモードとする」: 更新・起動のたびに、古い版の値
//   （AIX連動 aixMode=true・案内モード OFF guideMode=false）を「光って選択するモード」に書き直す（mode-core.js guideOnlyMigration）
// 2026-11-10: 自動モードを選べるようにしたので、**選んだ印（autoModeAt）が無い古い aixMode=true だけ**を落とす（選んだ自動は消さない）
function _migrateGuideOnly() {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.guideOnlyMigration) return;
    chrome.storage.local.get(["aixMode", "autoModeAt"], function (st) {
      var upd = core.guideOnlyMigration(st || {});
      if (upd) chrome.storage.local.set(upd);
    });
  } catch (_) {}
}
chrome.runtime.onInstalled.addListener(_migrateGuideOnly);
chrome.runtime.onStartup.addListener(_migrateGuideOnly);
/**
 * 2026-11-11 竹内さん「デフォルトが普通モードにして。選択で自動モードやAIXにこちらでしてから自動検索されるように」:
 *   ブラウザを起動した時は必ず通常モードから始める（前日の「自動」「AIX」「スタッフ」を引きずらない）。
 *   拡張の更新（onInstalled）では消さない（作業の途中で勝手に戻ると困る）。
 */
function _resetModeOnStartup() {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.startupReset) return;
    chrome.storage.local.set(core.startupReset(), function () {
      console.log("[mode] ブラウザの起動 → モードを通常に戻しました（自動で検索しません）");
    });
  } catch (_) {}
}
chrome.runtime.onStartup.addListener(_resetModeOnStartup);
_migrateGuideOnly();
/** 自動の物を始めてよいか。
 *  2026-10-06 v2.5.77: 「光って選択するモード」の間は常に false（自動の道を閉じる）。
 *  2026-11-10: 自動モード（mode-core の AUTO_MODE）を選んでいる時だけ開く。通常・スタッフは今まで通り閉じたまま。
 *  呼ぶ側は同期で判断したい所（一括検索の入口・Realtime・コマンドの入口）なので、storage を読まずに覚えている値（_autoModeChosen）を見る。
 *  値は起動時と storage の変化のたびに _refreshAutoModeChosen が書く。 */
var _autoModeChosen = false;
/**
 * ★ 2.8.186: スタッフも検索後に AD並び替え→PDF押しがある（mode-core effectiveBehavior.autoSend）。
 *   旧は `_autoModeChosen`（自動/AIXのみ）で fill-done 早期クローズを止めていたため、
 *   brain_staff（#1584）では human_search_done で閉じ、並べ替え印が監査に残らなかった。
 */
var _staffModeChosen = false;
async function _refreshAutoModeChosen() {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.GUIDE_ONLY) { _autoModeChosen = true; _staffModeChosen = false; return; }
    // 2026-11-11 竹内さん「もともとのAIXのようにチェックしたお客さんをリアプロとitandiで一括検索」:
    //   AIX（ai）も自動の道を開くモードなので、ここで一緒に見る（画面の一括検索の帯も自動・AIXの時に出す）
    var st = await chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode", "aiMode"]);
    var _m = core.effectiveState(st || {}, Date.now()).mode;
    _autoModeChosen = _m === core.AUTO_MODE || (!!core.AI_MODE && _m === core.AI_MODE);
    _staffModeChosen = _m === "staff";
  } catch (_) { _autoModeChosen = false; _staffModeChosen = false; }
}
/** 検索後も監査を開けたままにする（自動／AIX／スタッフ） */
function _keepAuditOpenAfterFill() {
  return !!(_autoModeChosen || _staffModeChosen);
}
/** 2026-12-28 AIX（選択）判定用: 今の実効モードを読む（"ai" なら第2の段へ進まない・■8） */
async function _readModeNow() {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.effectiveState) return null;
    var st = await chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode", "aiMode"]);
    return core.effectiveState(st || {}, Date.now()).mode;
  } catch (_) { return null; }
}
try {
  _refreshAutoModeChosen();
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area !== "local" || !ch) return;
    if (ch.aixMode || ch.autoModeAt || ch.staffMode || ch.staffModeAt || ch.aiMode) _refreshAutoModeChosen();
    /**
     * ★ 2.8.183: 自動／AIX を選んだ瞬間に束を強制取込（心拍待ち・ポップアップ不要）。
     */
    try {
      var Gate = self.AxlxLearnRefreshGate;
      if (!Gate || !Gate.modeOpenedForLearn) return;
      var keys = ["autoModeAt", "aixMode", "aiMode"];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (!ch[k]) continue;
        if (Gate.modeOpenedForLearn(k, ch[k].oldValue, ch[k].newValue)) {
          try { console.log("[learn] モード切替（" + k + "）→ 束を強制取り込みます"); } catch (_) {}
          _refreshLearnedBundleQueued(true).catch(function () {});
          break;
        }
      }
    } catch (_) {}
  });
} catch (_) {}
function _guideOnly() {
  var core = self.AxlxModeCore;
  if (!(core && core.GUIDE_ONLY)) return false;
  return !_autoModeChosen;
}

// content script から chrome.storage.session へのアクセスを許可
if (chrome.storage && chrome.storage.session && chrome.storage.session.setAccessLevel) {
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }).catch(function() {});
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
    chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab?.url) return;
    configureSidePanelForTab(tabId, tab.url);
    _learnSwitchSite(tab.url);
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || (changeInfo.status === "complete" ? tab.url : null);
  if (url) {
    configureSidePanelForTab(tabId, url);
    if (changeInfo.url) _learnSwitchSite(url);
  }
});

/**
 * 2026-11-14 竹内さん「リアプロ itandi それぞれちゃんと区別して学習。それぞれの性質を理解するためにも
 *   改善していくためにも必要」:
 *
 *   **タブを切り替えてサイトが変わったら、そのサイトの学びに入れ替える**。
 *   ⚠ 旧は全体（全部混ぜた束）を1回読むだけだったので、リアプロで学んだ順番が itandi でも使われていた。
 *   → サイトが変わった時だけ取り直す（同じサイトなら何もしない＝通信しない）。
 */
var _learnSiteNow = null;
async function _learnSwitchSite(url) {
  try {
    var u = String(url || "");
    var s = /itandibb\.com/.test(u) ? "itandi" : (/realnetpro\.com/.test(u) ? "realpro" : null);
    if (!s) return { ok: true, skipped: "not-target" };
    if (s === _learnSiteNow) return { ok: true, skipped: "same-site" };
    _learnSiteNow = s;
    /**
     * `axlx_learn_at` を 0 にして「取り直す」状態にする（5分の待ちを飛ばす）。
     * ⚠ 版が同じでも、**サイトが違えば入れ替える必要がある**（別の束だから）。
     */
    await chrome.storage.local.set({ axlx_learn_at: 0 });
    var r = await _refreshLearnedBundleQueued(true);
    console.log("[learn] " + s + " の学びに入れ替えました:", JSON.stringify(r));
    return r;
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// ── ヘルパー: リアプロの資料（印刷用PDF）を、そのリアプロのタブの中で取る ─────────────
// 2026-10-01 竹内「なんで今両方からログインされている形になっているのか」「それで改善行う」:
//   旧はリアプロのログイン情報（Cookie）を読んでサーバー（Vercel）に渡し、サーバーがデータセンターからリアプロに資料を取りに行っていた
//   （同じログインがオフィスの PC とサーバーの2か所から使われる・ログイン情報が PC の外に出る）。
//   今はスタッフが開いているリアプロのタブの中で取る（印刷用PDF を開くのと同じ場所・同じログイン）→ 一時置き場（Vercel Blob）に上げ、
//   サーバーには置き場の URL と元の資料の場所だけを渡す（ITANDI の axlx-send-pdf-data-to-line と同じ道）。ログイン情報はどこにも送らない。
//   並べて一度に取らず1件ずつ順に取る（サイトへのアクセスを一度に重ねない）。
async function _realproTabFor(sender) {
  if (sender && sender.tab && sender.tab.id != null && /realnetpro\.com/.test(sender.tab.url || "")) return sender.tab.id;
  const tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
  if (!tabs.length) throw new Error("リアプロのタブが開いていません。リアプロにログインしたタブを開いてから送ってください。");
  return tabs[0].id;
}

/** urls の資料をタブの中で1件ずつ取る。戻り値は urls と同じ並び（取れなかった物は error）。
 *  pressed（スタッフが「印刷用PDF」を押して開いた資料の URL）は、まず手元（ブラウザのキャッシュ）から読む＝リアプロにもう一度取りに行かない。
 *  手元に無かった時だけ今まで通り取りに行く（from: "cache" | "network"） */
async function fetchRealproPdfsInTab(tabId, urls, pressed) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    args: [urls, Array.isArray(pressed) ? pressed : []],
    func: async (list, pressedList) => {
      const toB64 = (buf) => {
        const bytes = new Uint8Array(buf);
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(s);
      };
      const out = [];
      for (const u of list) {
        if (pressedList.indexOf(u) !== -1) {
          try {
            const rc = await fetch(u, { cache: "only-if-cached", mode: "same-origin", credentials: "include" });
            const ctc = rc.headers.get("content-type") || "";
            if (rc.ok && !ctc.includes("text/html")) { out.push({ b64: toB64(await rc.arrayBuffer()), from: "cache" }); continue; }
          } catch (_) { /* 手元に無い → 下で取りに行く */ }
        }
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 30000);
          const r = await fetch(u, { credentials: "include", signal: ctl.signal });
          clearTimeout(timer);
          const ct = r.headers.get("content-type") || "";
          if (!r.ok) { out.push({ error: "HTTP " + r.status }); continue; }
          if (ct.includes("text/html")) { out.push({ error: "session", html: true }); continue; }
          out.push({ b64: toB64(await r.arrayBuffer()), from: "network" });
        } catch (e) {
          out.push({ error: (e && e.name === "AbortError") ? "timeout" : String((e && e.message) || e) });
        }
      }
      return out;
    },
  });
  return (res && res.result) || [];
}

/**
 * リアプロの資料を取り → 一時置き場に上げる。取れなかった物件は外し、外した番号を返す（説明文などを同じ組で落とすため）。
 * ログインが切れていた（HTML が返る）時は全体を止める（再ログインの案内）。全件取れない時も止める
 */
async function realproPdfsToBlobUrls(sender, urls, baseName, customerId) {
  const tabId = await _realproTabFor(sender);
  const pressed = await _getPressedPdfs();
  const got = await fetchRealproPdfsInTab(tabId, urls, pressed);
  const fromCache = got.filter((g) => g && g.b64 && g.from === "cache").length;
  console.log("[realpro-pdf] 押して開いた資料を手元から:", fromCache, "/", urls.length);
  if (got.some((g) => g && g.html)) throw new Error("リアプロのセッションが切れています（資料の代わりにログイン画面が返りました）。リアプロに再ログインしてください。");
  const blobUrls = [], keptIdx = [], dropped = [];
  for (let i = 0; i < urls.length; i++) {
    const g = got[i];
    if (!g || !g.b64) { dropped.push({ i, error: g ? g.error : "no_result" }); continue; }
    blobUrls.push(await uploadWithRetry(g.b64, `${baseName}_${i + 1}.pdf`));
    keptIdx.push(i);
    try { _notifyBatchProgress(customerId || null); } catch (_) {}
  }
  if (!blobUrls.length) throw new Error("リアプロの資料を1件も取れませんでした（" + dropped.map((d) => d.error).join("・") + "）");
  if (dropped.length) console.warn("[realpro-pdf] 取れなかった資料を外して送る:", dropped);
  return { blobUrls, keptIdx, dropped, fromCache };
}

// ── 押した「印刷用PDF」を送る物に入れる（v2.5.60）────────────────────────────
// 2026-10-01 竹内「印刷用PDF おしたら転送されれば理想」:
//   スタッフが一覧の「印刷用PDF」を押す → 資料のタブが開き終わる → 一覧のタブの中で「手元に残っている物だけ」で読めるか確かめる
//   （cache: "only-if-cached"＝リアプロには行かない）→ 読めたら「押した資料」に覚え、一覧のその行にチェックを入れる。
//   送る時（realproPdfsToBlobUrls）は押した資料を手元から読む＝リアプロに届くのはスタッフが押した1回だけ。
//   覚えておくのは3時間（資料の鮮度）。拡張は押さない・開かない（タブが開いたのを見ているだけ）
const _PRESSED_KEY = "axlx_pressed_pdfs";
const _PRESSED_TTL_MS = 3 * 60 * 60 * 1000;
const _FACTSHEET_RE = /^https:\/\/(www\.)?realnetpro\.com\/common\/factsheet\.php\?/;
async function _getPressedPdfs() {
  try {
    const r = await chrome.storage.session.get(_PRESSED_KEY);
    const m = (r && r[_PRESSED_KEY]) || {};
    const now = Date.now();
    return Object.keys(m).filter((u) => now - m[u] < _PRESSED_TTL_MS);
  } catch (_) { return []; }
}
async function _addPressedPdf(url) {
  try {
    const r = await chrome.storage.session.get(_PRESSED_KEY);
    const m = (r && r[_PRESSED_KEY]) || {};
    const now = Date.now();
    for (const u of Object.keys(m)) if (now - m[u] >= _PRESSED_TTL_MS) delete m[u];
    m[url] = now;
    await chrome.storage.session.set({ [_PRESSED_KEY]: m });
  } catch (_) {}
}
// v2.5.62 2026-10-01 竹内「印刷用PDF おしたらダウンロードされるので、そのまま AIX ツールに転送されるようにする」:
//   リアプロの「印刷用PDF」は開かずにダウンロードされる（実画面）→ ダウンロードの完了でも受け取る（タブで開いた時と同じ処理）。
//   ダウンロードは止めない・消さない（スタッフのファイルはそのまま）
chrome.downloads.onChanged.addListener((delta) => {
  if (!delta || !delta.state || delta.state.current !== "complete") return;
  chrome.downloads.search({ id: delta.id }, (items) => {
    const it = items && items[0];
    const u = it && ([it.url, it.finalUrl].find((x) => _FACTSHEET_RE.test(x || "")));
    if (u) _capturePressedPdf(u, null, null);
  });
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab || !_FACTSHEET_RE.test(tab.url || "")) return;
  _capturePressedPdf(tab.url, tabId, tab.openerTabId);
});
function _capturePressedPdf(url, tabId, openerTabId) {
  (async () => {
    // 一覧のタブ（開いた元のタブ → 無ければ資料でないリアプロのタブ）
    let listTabId = null;
    try {
      if (openerTabId != null) {
        const ot = await chrome.tabs.get(openerTabId);
        if (ot && /realnetpro\.com/.test(ot.url || "") && !_FACTSHEET_RE.test(ot.url || "")) listTabId = ot.id;
      }
      if (listTabId == null) {
        const tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
        const t = tabs.find((x) => x.id !== tabId && !_FACTSHEET_RE.test(x.url || ""));
        if (t) listTabId = t.id;
      }
    } catch (_) {}
    if (listTabId == null) return;
    let ok = false, bytes = 0;
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: listTabId },
        args: [url],
        func: async (u) => {
          try {
            if (new URL(u).origin !== location.origin) return { ok: false };
            const r = await fetch(u, { cache: "only-if-cached", mode: "same-origin", credentials: "include" });
            const ct = r.headers.get("content-type") || "";
            const buf = await r.arrayBuffer();
            return { ok: r.ok && !ct.includes("text/html"), bytes: buf.byteLength };
          } catch (_) { return { ok: false }; }
        },
      });
      ok = !!(res && res.result && res.result.ok);
      bytes = (res && res.result && res.result.bytes) || 0;
    } catch (_) {}
    if (ok) await _addPressedPdf(url);
    // 手元に残らなくても「押した」ことは知らせる（送る時は今まで通り取りに行く・竹内さんの判断でまとめて送るのは可）
    try { chrome.tabs.sendMessage(listTabId, { type: "axlx-pdf-captured", url, ok, bytes }); } catch (_) {}
  })();
}

// ── ヘルパー: PDF 1件をVercel Blobにアップロードして公開URLを返す ──────────
// base64→binary変換して送信（base64より33%軽量・413回避）
async function uploadPdfToBlob(b64, fileName) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  // タイムスタンプをファイル名に付与してCDNキャッシュを完全に回避
  // 同名ファイルをallowOverwrite:trueで上書きしてもCDNが古いキャッシュを返すため
  const uniqueName = fileName.replace(/\.pdf$/i, "") + `_${Date.now()}.pdf`;
  const url = `https://sumora-ai-ui.vercel.app/api/blob-upload?name=${encodeURIComponent(uniqueName)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: bytes,
    signal: AbortSignal.timeout(60000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Blobアップロード失敗 HTTP ${resp.status}: ${text.slice(0, 120)}`);
  }
  const data = await resp.json();
  if (!data.ok) throw new Error(data.error || "Blobアップロードエラー");
  return data.url;
}

// ── ヘルパー: uploadPdfToBlob の個別リトライラッパー（M9修正）──────────────
// 途中失敗で孤立 Blob が出ても LINE 送信を止めないよう最大3回リトライ
async function uploadWithRetry(b64, fileName) {
  for (let i = 0; i < 3; i++) {
    try { return await uploadPdfToBlob(b64, fileName); }
    catch (e) {
      if (i === 2) throw e;
      console.warn(`[uploadWithRetry] 試行 ${i + 1} 失敗、1秒後に再試行:`, e.message);
      await new Promise(r => setTimeout(r, 1000));
    }
  }
}

// ── ヘルパー: スタッフモードか（popup.js が chrome.storage.local に持つ・TTL 2時間）──
//
// 2026-09-21 竹内「スタッフモードで送るときはちゃんとLINEに共有できるように。これを省く（スタッフモード）の時」
//   サーバー（/api/merge-pdfs）は一度送った物件をマンションごとに外すが、
//   **スタッフが自分で選んで送る時は外さない**（意図して選んだ物が減ると困る）。
//   ⚠ 判定はここ1か所だけ。リアプロ・itandi・レインズの3つのファイルに書くと、
//     1つ足し忘れた経路だけ動きが違う（設計知見「出口の配線は経路ごとに確かめる」）。
//   TTL の 2時間は bulk-dl.js / itandi-bulk-dl.js と同じ（popup.js が staffModeAt を入れる）。
function isStaffModeOn() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(["staffMode", "staffModeAt"], (res) => {
        const on = !!(res && res.staffMode);
        const at = (res && res.staffModeAt) || 0;
        resolve(on && (!at || Date.now() - at <= 2 * 60 * 60 * 1000));
      });
    } catch (_) { resolve(false); }
  });
}

// ── ヘルパー: ブレインか（popup.js の 🧠 ブレインの切り替えが chrome.storage.local.brainMode に持つ・TTL なし）──
// 2026-09-23 竹内「物件検索の拡張ツールでもブレインモードつくる」
// 2026-09-25 竹内「ブレインだけ別で、ほかはドロップダウン。ブレインでもスタッフモードや AIX モード、通常モードを行う」:
//   旧は「aixMode と brainMode が両方 true」の時だけ ON（ブレイン＝AIX連動＋判定）。新は **brainMode 単独で ON**。
//   旧「ブレイン」の値 {aixMode:true, brainMode:true} は新でも ON（＝ブレイン×AIX）なので、再読み込みしても動きは変わらない。
//   自動便（11:00/17:00・AIX）・AIXツールの一括検索（web_brain）の claim は _pollAndRunBatch が AxlxModeCore.behavior から読むので、ここは判定の有無だけ。
function isBrainModeOn() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(["brainMode"], (res) => {
        resolve(!!(res && res.brainMode));
      });
    } catch (_) { resolve(false); }
  });
}

// 2026-09-27 竹内「案Aでおこなう」: AIXツールのメモの上書き（web_brain の payload.search_override）で検索している間、
//   そのお客様の merge-pdfs に search_command_id（コマンドの id）を付ける＝サーバーがその回の判定も上書きで行う（search-override-link.ts）。
//   中身は送らない（サーバーがコマンドの行から引き直す）。_runBatchSearch が置き、呼び出し元（_pollAndRunBatch）の finally で必ず消す
var _searchOverrideLink = null; // { commandId, customerIds: [..] } | null

/** merge-pdfs に付ける search_command_id（上書きの検索の最中・同じお客様の時だけ） */
function _searchCommandIdFor(propertyCustomerId) {
  var l = _searchOverrideLink;
  if (!l || !propertyCustomerId) return null;
  return l.customerIds.indexOf(String(propertyCustomerId)) >= 0 ? l.commandId : null;
}

// 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形。検索結果はピンポイント検索で行ったか広げて検索を行ったかも
//   ちゃんと分かるようにする（ブレインモードの場合）」: 検索を始めた時に {お客様×サイト → ピンポイント／広げて} を残し（AxlxModeCore の覚え書き）、
//   送信（callMergeApi）が merge-pdfs に search_mode を付ける。残すのは _batchAutofill（一括・AIXツールの一括・手動の一括）と popup の _auditTag（個別の検索）
async function _rememberSearchMode(customerId, site, isWide) {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.rememberSearchMode || customerId == null) return;
    var key = core.SEARCH_MODE_MEMO_KEY;
    var st = await chrome.storage.local.get([key]);
    var o = {};
    o[key] = core.rememberSearchMode(st && st[key], String(customerId), site, !!isWide, Date.now());
    await chrome.storage.local.set(o);
  } catch (e) { console.warn("[search-mode] 覚え書きを残せない（検索は続ける）:", e && e.message); }
}
async function _searchModeFor(customerId, site) {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.pickSearchMode || customerId == null) return null;
    var key = core.SEARCH_MODE_MEMO_KEY;
    var st = await chrome.storage.local.get([key]);
    return core.pickSearchMode(st && st[key], String(customerId), site, Date.now());
  } catch (_) { return null; }
}

// ── 2026-11-10 送信の直列の待ち行列（竹内さん「複数の物件の場合つまったりしないか」）────────
//   1件ずつ押して送る時、複数の送信が同時に来ても **1本ずつ順番に** 流す。
//   中のリアプロのタブ・アップロード・merge-pdfs（サーバー）を取り合わない＝詰まらない。
//   1件が失敗（throw・時間切れ）しても次は流れる（1件の失敗で後の物件が送れなくなるのを防ぐ）。
//   ⚠ 応答（sendResponse）は必ず1回だけ。待ち行列の中で finally で呼ぶ。
var _lineSendQueue = [];
var _lineSendRunning = false;
/** 順番に1件流す。job(done) の形で渡す（done は 1回だけ呼ぶ） */
function _enqueueLineSend(job) {
  _lineSendQueue.push(job);
  if (_lineSendRunning) { console.log("[send-queue] 待ちに追加（いま" + _lineSendQueue.length + "件待ち）"); return; }
  _drainLineSend();
}
function _drainLineSend() {
  if (_lineSendRunning) return;
  var job = _lineSendQueue.shift();
  if (!job) return;
  _lineSendRunning = true;
  var finished = false;
  var next = function () {
    if (finished) return;
    finished = true;
    _lineSendRunning = false;
    // 次の1件（少し置いてから＝サイト・サーバーに続けて当たらない）
    if (_lineSendQueue.length) setTimeout(_drainLineSend, 600 + Math.floor(Math.random() * 700));
    else console.log("[send-queue] 送信の待ちは空になりました");
  };
  var timer = setTimeout(function () {
    console.warn("[send-queue] 1件の送信が 300秒 を超えた → 次へ進む（後の物件を止めない）");
    next();
  }, 300000);
  Promise.resolve()
    .then(function () { return job(); })
    .catch(function (e) { console.warn("[send-queue] 1件の送信でエラー（次へ進む）:", e && e.message); })
    .then(function () { clearTimeout(timer); next(); });
}

// ── ヘルパー: /api/merge-pdfs を background から呼ぶ（CSP/CORS 完全回避）──
async function callMergeApi(payload) {
  // 送信の3経路（リアプロ・itandi・レインズ）は全部ここを通るので、スタッフモードの判定もここで付ける
  const staffMode = await isStaffModeOn();
  // brain_mode はサーバーの記録用（判定そのものは bulk-dl.js が送信前に /api/property-brain/judge で行う）＝ 売上サポ（property_pickups）に1回分を残す。
  // 2026-09-25 竹内「ブレインでもスタッフモードを行う」: 旧はスタッフモード中は false に倒していたが、ブレイン×スタッフでも記録する
  //   （AxlxModeCore.behavior の recordPickup。staff_mode=true で送付済みの除外はしないまま。
  //    ★物件出し★への送り方は brain_mode で決まる: ブレインONなら deferred＝AIX解析後／ブレインOFFなら検索のたび）。
  //   サーバー（merge-pdfs）の brain_mode は記録＋group_notice、staff_mode は除外しない、と独立に効く。
  const brainMode = await isBrainModeOn();
  const searchCommandId = _searchCommandIdFor(payload && payload.property_customer_id);
  // 2026-09-27 この送信がピンポイントの検索か広げての検索か（ブレインの時だけ・分からない時は付けない＝サーバーは加点しない）
  const searchMode = brainMode && payload && payload.property_customer_id ? await _searchModeFor(payload.property_customer_id, payload.site) : null;
  // v2.5.49 物件の付け先の見張り（batch-guard.js sendOwner）: 一括の回が走っている間は、送る相手が「今そのサイトで検索している回のお客様」か照らす。
  //   違えば送らない（点検の段 owner_mismatch に残る＝サーバーの札 OWNER_MISMATCH）。相手が空なら回のお客様で送る。
  //   サーバー（merge-pdfs）にも回のお客様（batch_owner）を渡し、同じ照らしをもう一度させる（名前と ID の食い違いもそこで見る）
  let _own = null;
  try { _own = self.AxlxBatchGuard && self.AxlxBatchGuard.sendOwner ? self.AxlxBatchGuard.sendOwner(_batchWatch, _batchLoopAlive, payload && payload.site, payload && payload.property_customer_id) : null; } catch (_) { _own = null; }
  if (_own && _own.prev) {
    _auditStep(_auditOpenRunId(payload.property_customer_id, null), "owner_prev_ok",
      "次客 " + String(_own.ownerId).slice(0, 8) + " の回が待っている間の前客の送付→前客のまま送る");
  }
  if (_own && _own.batch && !_own.ok) {
    const _why = "送る相手 " + String(payload.property_customer_id).slice(0, 8) + "（" + (payload.customer_name || "名前なし") + "）が、検索している回のお客様 " + _own.ownerId.slice(0, 8) + "（" + (_own.ownerName || "名前なし") + "）と違う";
    console.warn("[owner] 送らない: " + _why);
    _auditStep(_own.runId, "owner_mismatch", _why);
    throw new Error("AXLX_OWNER_MISMATCH: " + _why);
  }
  if (_own && _own.batch && _own.fill) {
    _auditStep(_own.runId, "owner_fill", "送る相手が空だったので検索している回のお客様で送る");
    payload = { ...payload, property_customer_id: _own.ownerId, customer_name: payload.customer_name || _own.ownerName || null };
  }
  // 相手の ID は合っているが見出しの名前が違う（名前ずれ）→ 回のお客様の名前で送り、点検の段に残す
  if (_own && _own.batch && _own.ok && !_own.fill && self.AxlxBatchGuard.nameDrift && self.AxlxBatchGuard.nameDrift(_own.ownerName, payload.customer_name)) {
    _auditStep(_own.runId, "owner_name_drift", "見出しの名前「" + String(payload.customer_name).slice(0, 30) + "」が回のお客様「" + String(_own.ownerName).slice(0, 30) + "」と違う → 回のお客様の名前で送る");
    payload = { ...payload, customer_name: _own.ownerName };
  }
  const batchOwner = _own && _own.batch ? { customer_id: _own.ownerId, customer_name: _own.ownerName, run_id: _own.runId, command_id: _own.commandId } : null;
  // 2026-10-06 v2.5.78（⑯）2つ目の探し物（子の行・ゆいと（物置））: 子は会話を持たない → 送る相手が今の子なら親の会話（linked_conversation）を付ける。
  //   property_customer_id は子のまま（売上サポ・送付の記録は子の探し物として残る）。サーバーも親の会話で補う（customer-family.ts）
  try {
    if (payload && payload.property_customer_id && !payload.conversation_id) {
      const _cc = await chrome.storage.local.get(["current_customer_id", "current_conversation_id"]);
      if (_cc && _cc.current_conversation_id && String(_cc.current_customer_id) === String(payload.property_customer_id)) payload = { ...payload, conversation_id: String(_cc.current_conversation_id) };
    }
  } catch (_) {}
  const resp = await fetch("https://sumora-ai-ui.vercel.app/api/merge-pdfs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, staff_mode: staffMode, brain_mode: brainMode, ...(searchCommandId ? { search_command_id: searchCommandId } : {}), ...(searchMode ? { search_mode: searchMode } : {}), ...(batchOwner ? { batch_owner: batchOwner } : {}) }),
    signal: AbortSignal.timeout(85000), // Vercel maxDuration=90s より5s短く設定（旧60sだと多PDF時にクライアント側が先にタイムアウト）
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`サーバーエラー HTTP ${resp.status}: ${text.slice(0, 120)}`);
  }
  const data = await resp.json();
  if (!data.ok) throw new Error(data.error || "APIエラー");
  // 2026-09-25 v2.5.23 売上サポに届いた（ブレイン ON）お客様は、最後の送信から10分半後にまとめを頼む（10分の自動まとめ・下の _schedulePickupIdle）
  if (brainMode && payload && payload.property_customer_id) _schedulePickupIdle(String(payload.property_customer_id), 0);
  // 2026-09-27 v2.5.33 資料が売上サポに届いた → 送る画像（元の資料の1ページ目そのまま）をこのパソコンで先に作る（下の _runPrerender）
  _schedulePrerender(PRERENDER_AFTER_MERGE_MS);
  return data;
}

// ── 売上サポ: お客様に送る物件の画像をこのパソコンで先に作る（2026-09-27・v2.5.33）────────────────
// 竹内「なぜ送れないのか？画像をそのままの蓮産業の画像で保存していたらそのまま使える。ここちゃんとできるようにする」
//   リアプロの資料は MS ゴシックを埋め込んでいないので、元の見た目の画像は MS ゴシックのある所（このパソコンの Chrome）でしか作れない
//   （サーバー・iPhone では作らない決まり＝commit 02747cfc）。スマホで AIX を押すと「画像にできない」で止まっていた。
//   → 資料が届いた後（送信の90秒後）と10分おきに、裏の画面（chrome.offscreen）でウェブアプリの /pickup-prerender を開き、
//     画像の無い行（7日以内・未送信）を描いて property_pickups.trim_image_url に置かせる。スマホはその画像をそのまま使う。
//   先に数だけ聞き（認証なし・数だけ）、0件なら裏の画面は開かない。書体の確認は画面（renderOriginalPageInBrowser）がする。
//   リアプロ・itandi のサイトには触れない（Vercel Blob の写しの PDF を読むだけ）。お客様・LINE には何も送らない
var PRERENDER_ALARM = "axlx-prerender";
var PRERENDER_SWEEP_ALARM = "axlx-prerender-sweep";
var PRERENDER_CLOSE_ALARM = "axlx-prerender-close";
var PRERENDER_AFTER_MERGE_MS = 90 * 1000;
var PRERENDER_PAGE_URL = "https://sumora-ai-ui.vercel.app/pickup-prerender";
var PRERENDER_COUNT_URL = "https://sumora-ai-ui.vercel.app/api/property-pickups/prerender?count=1";
function _schedulePrerender(delayMs) {
  try { chrome.alarms.create(PRERENDER_ALARM, { when: Date.now() + Math.max(delayMs || 0, 1000) }); }
  catch (e) { console.warn("[AX] 送る画像の予約ができない（10分おきの見回りで作る）:", e && e.message); }
}
chrome.alarms.get(PRERENDER_SWEEP_ALARM, function (existing) {
  if (!existing) chrome.alarms.create(PRERENDER_SWEEP_ALARM, { delayInMinutes: 1, periodInMinutes: 10 });
});
async function _closePrerenderDoc() {
  try { if (chrome.offscreen && chrome.offscreen.closeDocument) await chrome.offscreen.closeDocument(); } catch (_) { /* 開いていない */ }
  try { chrome.alarms.clear(PRERENDER_CLOSE_ALARM); } catch (_) {}
}
async function _runPrerender(trigger) {
  if (!chrome.offscreen || !chrome.offscreen.createDocument) return { skipped: "no_offscreen" };
  var count = 0;
  try {
    var r = await fetch(PRERENDER_COUNT_URL, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    var j = await r.json();
    count = j && j.ok ? Number(j.count) || 0 : 0;
  } catch (e) { return { skipped: "count_failed", error: e && e.message }; }
  if (count === 0) return { skipped: "none" };
  try {
    await chrome.offscreen.createDocument({
      url: "prerender-offscreen.html?src=" + encodeURIComponent(PRERENDER_PAGE_URL + "?via=ext&t=" + Date.now()),
      reasons: ["IFRAME_SCRIPTING"],
      justification: "物件資料（PDF）を MS ゴシックで描いて、お客様に送る画像を先に作る"
    });
  } catch (e) {
    // 1つしか開けない＝前の回がまだ動いている
    return { skipped: "busy", error: e && e.message };
  }
  // 終わりの知らせ（axlx-prerender-done）が来なくても4分で閉じる
  chrome.alarms.create(PRERENDER_CLOSE_ALARM, { when: Date.now() + 4 * 60 * 1000 });
  console.log("[AX] 送る画像を作り始めた:", trigger, count + "件");
  return { started: true, count: count };
}
chrome.alarms.onAlarm.addListener(function (alarm) {
  if (!alarm) return;
  if (alarm.name === PRERENDER_ALARM || alarm.name === PRERENDER_SWEEP_ALARM) {
    _runPrerender(alarm.name === PRERENDER_ALARM ? "after_merge" : "sweep").catch(function (e) { console.warn("[AX] 送る画像を作れない:", e && e.message); });
  } else if (alarm.name === PRERENDER_CLOSE_ALARM) {
    _closePrerenderDoc();
  }
});
chrome.runtime.onMessage.addListener(function (msg, sender) {
  if (!msg || msg.type !== "axlx-prerender-done") return;
  // 裏の画面（この拡張の中）からだけ受ける
  if (!sender || sender.id !== chrome.runtime.id) return;
  var res = msg.result || {};
  console.log("[AX] 送る画像を作った:", JSON.stringify(res));
  try { chrome.storage.local.set({ lastPrerender: { at: new Date().toISOString(), result: res } }); } catch (_) {}
  _closePrerenderDoc();
});

// ── 売上サポ: 10分の自動まとめ（2026-09-25・v2.5.23）──────────────────────────────
// 竹内「毎回完了おすよりも最後にスタッフモードで指定したお客さん（例 yuma さん物件完了後）10分たてば自動的に送られた物件まとめて、
//   ほかの一括検索や自動モードのときのようにまとめて判定する」
// 送信（callMergeApi・ブレイン ON）のたびに、そのお客様の alarm を「今から10分半後」に置き直す（同じ名前＝前の alarm は置き換わる＝最後の送信から数える）。
// 鳴ったら /api/property-pickups/complete に idle:true で頼む。10分を数えるのはサーバー（売上サポに届いた時刻 created_at から）で、
// まだなら not_due と due_at が返る → その時刻の30秒後に置き直す。
// ここは「PC が付いている間に早くまとめる」ための物で、本体はサーバーの Cron（/api/cron/pickup-auto-complete・2分おき）。
// PC が消えた・alarm が消えた・ブレインを OFF にした時も Cron がまとめる（同じまとめ ID で冪等＝二重にまとまらない）。
var PICKUP_IDLE_ALARM_PREFIX = "axlx-pickup-idle:";
var PICKUP_IDLE_DELAY_MS = 10.5 * 60 * 1000;
function _schedulePickupIdle(propertyCustomerId, whenMs) {
  try {
    var when = whenMs && whenMs > Date.now() + 30000 ? whenMs : Date.now() + PICKUP_IDLE_DELAY_MS;
    chrome.alarms.create(PICKUP_IDLE_ALARM_PREFIX + propertyCustomerId, { when: when });
  } catch (e) { console.warn("[AX] 売上サポの自動まとめを予約できない（サーバーの Cron がまとめる）:", e && e.message); }
}
chrome.alarms.onAlarm.addListener(async function(alarm) {
  if (!alarm || typeof alarm.name !== "string" || alarm.name.indexOf(PICKUP_IDLE_ALARM_PREFIX) !== 0) return;
  var pcid = alarm.name.slice(PICKUP_IDLE_ALARM_PREFIX.length);
  if (!pcid) return;
  try {
    var d = await callPickupsComplete(pcid, "idle", { idle: true });
    if (d && d.not_due && d.due_at) {
      var dueMs = Date.parse(d.due_at);
      _schedulePickupIdle(pcid, isFinite(dueMs) ? dueMs + 30000 : 0);
    }
  } catch (e) {
    console.warn("[AX] 売上サポの自動まとめに失敗（サーバーの Cron がまとめる）:", e && e.message);
  }
});

// ── 物件検索ブレインの判定（2026-09-23）──────────────────────────────────────
// bulk-dl.js（ブレインモード）が送信前に呼ぶ。content script からは CSP で直接 fetch できないので background 経由。
// 失敗・タイムアウトは { ok:false } を返し、呼び出し側は今までどおり全件送る（fail-open）。
async function callBrainJudgeApi(payload) {
  const resp = await _timedFetch("judge", "https://sumora-ai-ui.vercel.app/api/property-brain/judge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000), // 判定 API の maxDuration=30s（画像の読み取り込み）
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`ブレイン判定 HTTP ${resp.status}: ${text.slice(0, 120)}`);
  }
  const data = await resp.json();
  // ★ 2.8.378 ⑦-2: サーバーの中の時間（ms）を輪の judge に添える（拡張の待ちとサーバーの処理を分けて見る）
  try { if (data && data.ms != null) _apiWaitNoteServerMs("judge", data.ms); } catch (_) {}
  if (!data.ok) throw new Error(data.error || "ブレイン判定エラー");
  return data;
}

// ── 売上サポ: お客様の作業を終えた時に回をまとめる（2026-09-25・v2.5.22）──────────────
// 竹内「スタッフモードで送った時は、拡張ツールはお客さんのところ完了ボタン押したら、リアプロと itandi の全部分析されるようにする」
// popup.js（一覧の「確認」☑／リアプロの「✅ 送った」）→ ここ → /api/property-pickups/complete。
// 呼ぶかどうかは AxlxModeCore.behavior の completeGroup（＝ブレイン ON。スタッフ・通常・AIX のどれでも）。ブレイン OFF は呼ばない。
// サーバーはまとめ ID を付けたらすぐ返す（読み取り・順位・👑 は後ろ）。二重押し・2台の PC でもサーバーが冪等にする。
// opts.idle（v2.5.23）: 10分の自動まとめ。サーバーは最後に届いた行から10分経っていなければまとめず not_due・due_at を返す
async function callPickupsComplete(propertyCustomerId, trigger, opts) {
  const raw = await new Promise((resolve) => {
    try { chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "brainMode"], (res) => resolve(res || {})); } catch (_) { resolve({}); }
  });
  const core = self.AxlxModeCore;
  const st = core ? core.readState(raw, Date.now()) : { mode: "normal", brain: !!raw.brainMode };
  const bh = core ? core.behavior(st.mode, st.brain) : { completeGroup: !!raw.brainMode };
  if (!bh.completeGroup) return { ok: true, skipped: "brain_off", claimed: 0, toast: "" };
  const authHeader = await _getAutomationKeyHeader();
  const resp = await fetch("https://sumora-ai-ui.vercel.app/api/property-pickups/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader },
    body: JSON.stringify({ property_customer_id: propertyCustomerId, brain: true, mode: st.mode, trigger: trigger || "manual", idle: !!(opts && opts.idle) }),
    signal: AbortSignal.timeout(20000), // まとめ ID を付けるだけ（数百ms）。読み取りはサーバーの後ろ
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`売上サポのまとめ HTTP ${resp.status}: ${text.slice(0, 120)}`);
  }
  return await resp.json();
}

// ── メッセージハンドラ ─────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

  // ── 売上サポ: お客様の作業を終えた時に回をまとめる（popup.js → background → /api/property-pickups/complete）──
  if (msg.type === "axlx-pickups-complete") {
    (async () => {
      try {
        if (!msg.property_customer_id) { sendResponse({ ok: false, error: "お客様がありません" }); return; }
        const data = await callPickupsComplete(String(msg.property_customer_id), msg.trigger || null);
        sendResponse({ ok: true, data });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
      }
    })();
    return true;
  }

  // ── 物件検索ブレインの判定（bulk-dl.js → background → /api/property-brain/judge）──
  if (msg.type === "axlx-brain-judge") {
    (async () => {
      try {
        const staffMode = await isStaffModeOn();
        const data = await callBrainJudgeApi({
          property_customer_id: msg.property_customer_id || null,
          items: msg.items || [],
          site: msg.site || "realpro",
          staff_mode: staffMode, // スタッフモード中はサーバーが apply_drop=false（人が選んだ物は減らさない）
          // 2026-10-01 一覧の下見（bulk-dl brainPreview）: 記録も画像の読み取りもしない（judge の dry_run）
          ...(msg.dry_run === true ? { dry_run: true } : {}),
        });
        sendResponse({ ok: true, data });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
      }
    })();
    return true;
  }

  // ── レインズ新タブ監視開始 ───────────────────────────────────────────────
  if (msg.type === "axlx-reins-watch-tab") {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ ok: false }); return true; }
    // 既存watcherの旧タイマーを解除（逐次モードで旧タイマーが新watcherを削除するレース防止）
    const existing = reinsTabWatchers.get(tabId);
    if (existing) clearTimeout(existing.timerId);
    const timerId = setTimeout(() => reinsTabWatchers.delete(tabId), 35000);
    reinsTabWatchers.set(tabId, { senderTabId: tabId, timerId });
    console.log("[AXLX BG] 新タブ監視開始 tabId=" + tabId);
    sendResponse({ ok: true });
    return true;
  }

  // ── itandi: ダウンロード監視開始（JSフック失敗時フォールバック）────────────
  if (msg.type === "axlx-itandi-watch-download") {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ ok: false }); return true; }
    itandiWatchExpiry      = Date.now() + 30000;
    itandiWatchOriginalTab = tabId;
    console.log("[AXLX BG] itandi DL watch開始 originalTabId=" + tabId);
    sendResponse({ ok: true });
    return true;
  }

  // ── itandi CSP回避: MAIN worldにPDFキャプチャフックを注入 ─────────────────
  // <script>タグ注入はCSPでブロックされるため chrome.scripting.executeScript を使う
  if (msg.type === "axlx-inject-pdf-hook") {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ ok: false }); return true; }
    chrome.scripting.executeScript({
      target: { tabId, allFrames: true }, // ← iframe内も注入（レインズはiframe内でPDFを処理）
      world: "MAIN",
      func: () => {
        // v3: window.open抑制 + XHRフック追加（レインズ対応）
        // v2フックが入っていても v3は別フラグで追加注入する
        if (!window.__axlxItandiHookV2) {
          window.__axlxItandiHookV2 = true;
          window.__axlxCapturePending = false;

          // axlx-start-pdf-capture シグナルを受信してcapturePendingを再セット
          // 自分自身のwindowで常に受信（content scriptからのiframe直接broadcastに対応）
          window.addEventListener("message", function (e) {
            if (e.data && e.data.from === "axlx-start-pdf-capture") {
              window.__axlxCapturePending = true;
            }
          });
          // 同一オリジンのiframe: window.topのメッセージも受信（追加保護）
          try {
            if (window.top && window.top !== window) {
              window.top.addEventListener("message", function (e) {
                if (e.data && e.data.from === "axlx-start-pdf-capture") {
                  window.__axlxCapturePending = true;
                }
              });
            }
          } catch (_ce) {} // cross-origin: own window listener が機能する

          // Blob URL フック（createObjectURL でPDFを作る場合）
          const origCreate = URL.createObjectURL;
          URL.createObjectURL = function (blob) {
            const url = origCreate.call(URL, blob);
            const t = (blob && blob.type) || "";
            // 診断: capturePending時 or PDF/octetのblob作成を全てログ
            if (window.__axlxCapturePending || t.includes("pdf") || t.includes("octet-stream")) {
              console.log("[AXLX DIAG] createObjectURL:", t || "(empty)", Math.round(blob.size / 1024) + "KB", "pending:", window.__axlxCapturePending);
            }
            // PDF判定: 明示的なPDF/octetタイプ OR capturePending中の空タイプ大きめblob（≥30KB = itandi PDFの最小サイズ）
            const isPdfBlob = t.includes("pdf") || t.includes("octet-stream") || (!t && blob.size >= 30000);
            if (isPdfBlob && window.__axlxCapturePending) {
              window.__axlxCapturePending = false;
              window.__axlxLastBlobUrl = url; // window.open 抑制用に URL を保存
              console.log("[AXLX V2] PDF blob captured:", Math.round(blob.size / 1024) + "KB");
              const r = new FileReader();
              r.onload = (ev) => {
                const b64 = ev.target.result.split(",")[1];
                const ts  = Date.now();
                console.log("[AXLX V2] FileReader完了 → 送信 " + Math.round(b64.length / 1024) + "KB (iframe=" + (window !== window.top) + ")");
                const payload = { from: "axlx-itandi-pdf", b64, ts };
                // トップレベルwindowに送信（iframeからでも届く）
                const _top = window.top || window;
                _top.postMessage(payload, "*");
                // フォールバック: トップレベルdocumentにCustomEvent
                try {
                  const _doc = _top.document || document;
                  _doc.dispatchEvent(new CustomEvent("axlx-pdf-ready", { detail: payload, bubbles: false }));
                } catch (err) {
                  console.error("[AXLX V2] CustomEvent error:", err);
                }
              };
              r.onerror = (err) => console.error("[AXLX V2] FileReader エラー:", err);
              r.readAsDataURL(blob);
            }
            return url;
          };

          // fetch フック（application/pdf を直接返す場合）
          const origFetch = window.fetch;
          window.fetch = function (...args) {
            return origFetch.apply(this, args).then((resp) => {
              const ct = resp.headers.get("content-type") || "";
              if ((ct.includes("application/pdf") || ct.includes("application/octet-stream")) && window.__axlxCapturePending) {
                window.__axlxCapturePending = false;
                resp.clone().arrayBuffer().then((buf) => {
                  const bytes = new Uint8Array(buf);
                  const chunks = [];
                  for (let i = 0; i < bytes.length; i += 8192) {
                    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
                  }
                  (window.top || window).postMessage({ from: "axlx-itandi-pdf", b64: btoa(chunks.join("")), ts: Date.now() }, "*");
                });
              }
              return resp;
            });
          };
        }

        // v3: window.open フック（レインズがblobURLの新タブを開くのを抑制）
        // 新タブが開くと後続のクリックがフォーカスの問題で機能しなくなるため抑制
        if (!window.__axlxOpenHookV3) {
          window.__axlxOpenHookV3 = true;
          const origOpen = window.open;
          window.open = function (...args) {
            const url = String(args[0] || "");
            // 診断: 全window.open呼び出しをログ
            console.log("[AXLX DIAG] window.open:", url.slice(0, 80), "| target:", args[1], "| pending:", window.__axlxCapturePending);
            // ケース1: createObjectURLで既にキャプチャ済みのblob URL → 抑制のみ
            // createObjectURL後はcapturePending=falseになるため別フラグで判定する
            if (url && url === window.__axlxLastBlobUrl) {
              window.__axlxLastBlobUrl = null;
              console.log("[AXLX V3] window.open 抑制（キャプチャ済みblob）:", url.slice(0, 40));
              return null;
            }
            // ケース2: capturePending=true で blob: URL → 抑制 + blob fetchでキャプチャ
            if (window.__axlxCapturePending && url.startsWith("blob:")) {
              console.log("[AXLX V3] window.open 抑制 + blob fetch:", url.slice(0, 60));
              // blob:URLはそのままfetchで取得（同一オリジンのため可能）
              fetch(url).then(r => r.arrayBuffer()).then(buf => {
                if (!window.__axlxCapturePending) return; // createObjectURL側が先にキャプチャした場合はスキップ
                window.__axlxCapturePending = false;
                const bytes = new Uint8Array(buf);
                const chunks = [];
                for (let i = 0; i < bytes.length; i += 8192) {
                  chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
                }
                (window.top || window).postMessage({ from: "axlx-itandi-pdf", b64: btoa(chunks.join("")), ts: Date.now() }, "*");
              }).catch(e => console.error("[AXLX V3] blob fetch error:", e));
              return null;
            }
            // ケース3: capturePending=true でHTTPS URL → パススルー
            // background.jsのitandiWatchExpiry（時刻ベース）がchrome.downloads.onCreatedで捕捉する
            // 旧設計: MAIN worldからfetch＋window.open抑制 → CDN/S3 CORSで失敗しDLイベントも消えるバグあり
            if (window.__axlxCapturePending && (url.startsWith("https:") || url.startsWith("http:"))) {
              console.log("[AXLX V3] window.open HTTPS パススルー（DLウォッチャーに委譲）:", url.slice(0, 80));
              window.__axlxCapturePending = false; // 二重捕捉防止
              return origOpen.apply(this, args);   // ブラウザの自然なDLを発生させる
            }
            return origOpen.apply(this, args);
          };

          // XHR フック（fetchを使わずXHRでPDFを取得する場合）
          const origXHROpen = XMLHttpRequest.prototype.open;
          const origXHRSend = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.open = function (method, url) {
            this._axlxUrl = url;
            return origXHROpen.apply(this, arguments);
          };
          XMLHttpRequest.prototype.send = function () {
            if (window.__axlxCapturePending) {
              // ⚠️ responseType を変更しない: itandi の XHR が responseText を読めなくなり
              // InvalidStateError が発生してボタンが壊れるため（2026-06-04 根本原因特定）
              var _self = this;
              var _savedType = this.responseType;
              this.addEventListener("load", function () {
                if (!window.__axlxCapturePending) return;
                const ct = _self.getResponseHeader("content-type") || "";
                if (!ct.includes("pdf") && !ct.includes("octet")) return;
                window.__axlxCapturePending = false;
                const _sendPdf = (b64) => (window.top || window).postMessage({ from: "axlx-itandi-pdf", b64, ts: Date.now() }, "*");
                if (_savedType === "blob" && _self.response) {
                  const r = new FileReader();
                  r.onload = (e) => _sendPdf(e.target.result.split(",")[1]);
                  r.readAsDataURL(_self.response);
                  return;
                }
                if (_savedType === "arraybuffer" && _self.response) {
                  const bytes = new Uint8Array(_self.response);
                  const chunks = [];
                  for (let i = 0; i < bytes.length; i += 8192) {
                    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
                  }
                  _sendPdf(btoa(chunks.join("")));
                  return;
                }
                // responseType="" or "text" の場合: URL を再 fetch してバイナリ取得
                var _url = _self._axlxUrl;
                if (_url) {
                  fetch(_url).then(function(r) { return r.arrayBuffer(); }).then(function(buf) {
                    var bytes = new Uint8Array(buf);
                    var chunks = [];
                    for (var i = 0; i < bytes.length; i += 8192) {
                      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
                    }
                    _sendPdf(btoa(chunks.join("")));
                  }).catch(function(e) { console.error("[AXLX XHR] re-fetch error:", e); });
                }
              });
            }
            return origXHRSend.apply(this, arguments);
          };
        }

        // <a download> フック（URLを直接ダウンロードする場合をキャプチャ）
        // 2パターン対応:
        //   (A) DOM上のアンカー要素をクリック → document の capture-phase click で捕捉
        //   (B) detached anchor の .click() → HTMLAnchorElement.prototype.click を上書き
        if (!window.__axlxAnchorHookV1) {
          window.__axlxAnchorHookV1 = true;

          function _axlxFetchAndSend(href) {
            window.__axlxCapturePending = false;
            console.log("[AXLX] anchor captured:", href.slice(0, 60));
            fetch(href).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
              var bytes = new Uint8Array(buf);
              var chunks = [];
              for (var i = 0; i < bytes.length; i += 8192) {
                chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length))));
              }
              var b64 = btoa(chunks.join(""));
              var payload = { from: "axlx-itandi-pdf", b64: b64, ts: Date.now() };
              (window.top || window).postMessage(payload, "*");
              try {
                var _doc = (window.top || window).document || document;
                _doc.dispatchEvent(new CustomEvent("axlx-pdf-ready", { detail: payload }));
              } catch (e) { console.error("[AXLX] anchor CustomEvent:", e); }
            }).catch(function (e) { console.error("[AXLX] anchor fetch error:", e); });
          }

          // (A) DOM上のアンカークリック
          document.addEventListener("click", function (ev) {
            if (!window.__axlxCapturePending) return;
            var el = ev.target;
            while (el && el !== document && el.tagName !== "A") el = el.parentElement;
            if (!el || !el.getAttribute) return;
            if (el.getAttribute("download") === null) return;
            var href = el.href || "";
            if (!href || href.startsWith("javascript:")) return;
            ev.preventDefault();
            ev.stopPropagation();
            _axlxFetchAndSend(href);
          }, true);

          // (B) detached anchor の .click()（DOM外から呼ばれてもキャプチャ）
          // blob: URL も fetch で取得可能（同一オリジン）なので除外しない
          var _origAnchorClick = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = function () {
            if (window.__axlxCapturePending && this.getAttribute("download") !== null) {
              var href = this.href || "";
              if (href && !href.startsWith("javascript:")) {
                _axlxFetchAndSend(href);
                return; // ブラウザのダウンロードを抑制
              }
            }
            return _origAnchorClick.apply(this, arguments);
          };
        }

        // capturePending は axlx-start-pdf-capture メッセージで true にセット
        // 注入時の自動 ON は廃止: 常時 ON だと itandi の全 XHR に干渉してボタンを壊すため
        console.log("[AXLX] PDF hook ready. capturePending = false (waiting for axlx-start-pdf-capture)");
      },
    }).then(() => sendResponse({ ok: true })).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  // ── LINE送信: 全件を1つのPDFに結合してURLで送信 ──────────────────────────
  // 2026-11-10 竹内さん「複数の物件の場合つまったりしないか」:
  //   送信（資料の取得→アップロード→merge-pdfs→LINE）を **1本の直列の待ち行列** にした。
  //   複数の 1件送信が同時に来ても、中のリアプロのタブ・アップロード・サーバーが取り合いにならない（順番に流す）。
  //   前の1件が失敗しても次は流れる（1件の失敗で後の物件が送れなくなるのを防ぐ）。
  if (msg.type === "axlx-send-to-line") {
    _enqueueLineSend(async () => {
      try {
        const { urls, customer_name, property_summaries, customer_conditions, site, property_pool, customer_id } = msg;
        const today = new Date().toLocaleDateString("ja-JP").replace(/\//g, "-");
        // 2026-10-01 資料はリアプロのタブの中で取って一時置き場へ（ログイン情報をサーバーに渡さない・realproPdfsToBlobUrls）
        const _fUp = _swInflightStart("pdf_up");
        let up;
        try { up = await realproPdfsToBlobUrls(sender, urls, `物件まとめ_${today}`, customer_id); } finally { _swInflightEnd(_fUp); }
        const keepAt = (arr) => (Array.isArray(arr) && arr.length === urls.length ? up.keptIdx.map((i) => arr[i]) : arr);

        // fire-and-forget: 物件候補プールを学習ループ用APIに記録
        if (property_pool && property_pool.length > 0) {
          fetch("https://sumora-ai-ui.vercel.app/api/log-property-candidates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              property_customer_id: customer_id || null,
              customer_name: customer_name || null,
              site: site || "realpro",
              candidates: property_pool,
            }),
          }).catch(function() {});
        }

        const _fMg = _swInflightStart("merge_send");
        let data;
        try {
        data = await callMergeApi({
          // v2.5.81 この一覧を検索した時の条件（search-stamp.js・タブの印）→ 売上サポの回（property_pickups.search_conditions）に残す
          search_stamp: msg.search_stamp || null,
          pdf_urls: up.blobUrls,
          // 元のリアプロの資料の場所（送付済みの照合・売上サポの資料リンク用。サーバーは取りに行かない）
          source_pdf_urls: keepAt(urls),
          cookie_str: "",
          file_name: `物件まとめ_${today}.pdf`,
          send_to_line: true,
          customer_name: customer_name || null,
          property_summaries: keepAt(property_summaries) || null,
          customer_conditions: customer_conditions || null,
          site: site || null,
          // 2026-09-20 竹内「物件ピックアップから送る物件もテーブルかクエリで保管したら、
          //   どれが物件ピックアップで送った物件かも理解できる」:
          //   merge-pdfs は受け取った property_customer_id を sent_properties に入れるが、
          //   ここが渡していなかったため **直近180日の 14,129件（全体の91%）が「誰に送ったか」不明**で記録されていた
          //   （会話にも物件顧客にも紐付かず、ブレインも文生成も読めない）。customer_id は既にこの関数が
          //   受け取っていて log-property-candidates には渡していたので、同じ値をそのまま渡す。
          property_customer_id: customer_id || null,
          // 2026-09-29 v2.5.41 このページで送付済みの部屋として選ばなかった数（★物件出し★の本文に1行・ページの最初の束だけ）
          ext_sent_skipped: msg.sent_skipped || null,
        });
        } finally { _swInflightEnd(_fMg); }

        sendResponse({ ok: true, line_sent: !!data.line_sent, url: data.url, from_cache: up.fromCache || 0,
          // 2026-10-01 送付済みで外した件数と知らせ（merge-pdfs）・全部が送付済みだった回
          excluded_count: data.excluded_count || 0, excluded: data.excluded || "", all_already_sent: !!data.all_already_sent });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    });
    return true;
  }

  // ── itandi用: キャプチャ済みpdf_dataをBlobにアップ→URL取得→まとめてmerge ──
  // 旧: pdf_dataを全件まとめて送信 → 413エラー
  // 新: 1件ずつBlobアップ(binary送信)でURL取得 → URLだけmerge-pdfsに渡す → リアプロと同じ仕組み
  if (msg.type === "axlx-send-pdf-data-to-line") {
    (async () => {
      try {
        const today = new Date().toLocaleDateString("ja-JP").replace(/\//g, "-");
        const baseName = (msg.file_name || `物件まとめ_${today}`).replace(/\.pdf$/, "");

        // fire-and-forget: 物件候補プールを学習ループ用APIに記録
        // 2026-09-25 竹内「候補の記憶を太くする」: 資料の URL（Blob）も候補に残すため、アップロードの後に記録する。
        //   pdf_data と property_pool は同じ組（sendItems）から同じ順で作られている（itandi-bulk-dl.js）ので i 番目どうしが同じ物件。
        //   件数が合わない時は URL を付けない（位置でずらして別の物件の URL を付けない）。アップロードが途中で失敗しても記録は残す（URL なし）
        let _poolLogged = false;
        const logPool = (urls) => {
          if (_poolLogged || !msg.property_pool || !msg.property_pool.length) return;
          _poolLogged = true;
          const sameLen = Array.isArray(urls) && urls.length === msg.property_pool.length;
          const cands = msg.property_pool.map((c, i) => (sameLen && urls[i] && !c.pdf_url ? Object.assign({}, c, { pdf_url: urls[i] }) : c));
          fetch("https://sumora-ai-ui.vercel.app/api/log-property-candidates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              property_customer_id: msg.customer_id || null,
              customer_name: msg.customer_name || null,
              site: msg.site || "itandi",
              candidates: cands,
            }),
          }).catch(function() {});
        };

        // Step1: 1件ずつVercel BlobにアップロードしてURLを収集
        const blobUrls = [];
        try {
        for (let i = 0; i < msg.pdf_data.length; i++) {
          const name = `${baseName}_${i + 1}.pdf`;
          const url = await uploadWithRetry(msg.pdf_data[i], name);
          blobUrls.push(url);
          // 進捗ハートビート: itandi多物件のBlobアップは数分かかるため無進捗タイムアウトを延長
          try { _notifyBatchProgress(msg.customer_id || null); } catch (_) {}  // M10修正: null→customer_id で別顧客タイマーの誤延長を防ぐ
          // タブにアップロード進捗を通知（ボタンテキスト更新のため）
          if (sender.tab?.id) {
            chrome.tabs.sendMessage(sender.tab.id, {
              type: "axlx-blob-upload-progress",
              current: i + 1,
              total: msg.pdf_data.length,
            }).catch(() => {});
          }
        }
        } finally {
          // 全件上がれば URL 付き・途中で失敗すれば URL なしで記録（logPool の中で件数を見る）
          logPool(blobUrls);
        }

        // Step2: URLでまとめてmerge → LINE送信（リアプロと同じ仕組み）
        const data = await callMergeApi({
          search_stamp:        msg.search_stamp || null, // v2.5.81 この一覧を検索した時の条件（ITANDI）
          pdf_urls:            blobUrls,
          cookie_str:          "",   // 公開Blob URLはcookie不要
          file_name:           `${baseName}.pdf`,
          send_to_line:        true,
          customer_name:       msg.customer_name || null,
          property_summaries:  msg.property_summaries || null,
          customer_conditions: msg.customer_conditions || null,
          site:                msg.site || null,
          // 2026-09-20: リアプロ経路と同じ（上のコメント参照）。msg.customer_id は進捗通知で既に使っている値
          property_customer_id: msg.customer_id || null,
          // 2026-09-29 v2.5.41 このページで送付済みの部屋として選ばなかった数（★物件出し★の本文に1行）
          ext_sent_skipped: msg.sent_skipped || null,
        });
        sendResponse({ ok: true, line_sent: !!data.line_sent, url: data.url });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  // ── キャッシュ確認（v2.5.59）────────────────────────────────────────────────
  // 2026-10-01 竹内「人が『印刷用PDF』を押して画面で開いた時の動きにすれば問題ない可能性高い」「それで一度試す」:
  //   人が押して開いた資料は、その1回でブラウザが手元（HTTP キャッシュ）に取っておくことがある。
  //   cache: "only-if-cached" は手元に無ければリアプロに行かずに失敗する指定（＝この確認でリアプロには何も届かない）。
  //   手元に残るか（リアプロの Cache-Control 次第）を実物で確かめるための口。送信の道（realproPdfsToBlobUrls）はまだ変えない
  if (msg.type === "axlx-cache-probe") {
    (async () => {
      try {
        const tabId = await _realproTabFor(sender);
        const [res] = await chrome.scripting.executeScript({
          target: { tabId },
          args: [Array.isArray(msg.urls) ? msg.urls.slice(0, 200) : []],
          func: async (list) => {
            const out = [];
            for (const u of list) {
              let sameOrigin = false;
              try { sameOrigin = new URL(u, location.href).origin === location.origin; } catch (_) {}
              if (!sameOrigin) { out.push({ url: u, ok: false, error: "origin", note: "画面と資料のアドレスの場所が違う（" + location.origin + "）" }); continue; }
              try {
                const r = await fetch(u, { cache: "only-if-cached", mode: "same-origin", credentials: "include" });
                const ct = r.headers.get("content-type") || "";
                const buf = await r.arrayBuffer();
                out.push({ url: u, ok: r.ok && !ct.includes("text/html"), status: r.status, type: ct, bytes: buf.byteLength,
                  cacheControl: r.headers.get("cache-control") || "", expires: r.headers.get("expires") || "", pragma: r.headers.get("pragma") || "" });
              } catch (e) {
                out.push({ url: u, ok: false, error: "not_cached", note: String((e && e.message) || e) });
              }
            }
            return out;
          },
        });
        sendResponse({ ok: true, results: (res && res.result) || [] });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  // ── PDF結合ダウンロード ───────────────────────────────────────────────────
  // 2026-10-01 案内モード（realpro-guide.js）: 一覧で隠すため、そのお客様に送付済みの部屋を読む（サーバーの記録を読むだけ・サイトには触らない）。
  //   一括の _loadSentRooms と違い、スタッフモードでも読む（竹内「一度送ったことある物件などは出ないようにする。監視画面が判断する形で」）
  // 2026-10-01 竹内「建物ごとはずすってのはみたら分かる状態になっているのかな？」: 一覧の行を送ったらサーバーが送付済みとして外すかを聞く
  //   （判定は merge-pdfs と同じ関数・/api/automation/sent-check。サーバーの記録を読むだけ・サイトには触らない）
  if (msg.type === "axlx-guide-sent-check") {
    (async () => {
      try {
        const headers = Object.assign({ "Content-Type": "application/json" }, await _getAutomationKeyHeader());
        const res = await fetch(SUMORA_BATCH_API + "/api/automation/sent-check", {
          method: "POST", headers, signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ customer_id: String(msg.customerId || ""), rows: Array.isArray(msg.rows) ? msg.rows.slice(0, 300) : [] }),
        });
        const j = res.ok ? await res.json() : null;
        sendResponse({ ok: !!(j && j.ok), dropped: j && Array.isArray(j.dropped) ? j.dropped : [] });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message });
      }
    })();
    return true;
  }

  // 2026-10-06 v2.5.84 案内（光って選択）の駅の手順で「見つからない駅」（realpro-guide.js／v2.5.85 itandi-guide.js の reportStationMiss）。
  //   ①拡張の中に最新 50回（axlx_guide_station_miss_log・ブレインでない時もここだけは残る）
  //   ②ブレインの回（popup が run_id を作った回）は search_audits の filled.guide_stations に（案内モードは拡張が入力しない＝filled は他に使われない）
  //   集計は scripts/audit-guide-station-miss.ts
  //
  // 2026-11-10 案内モードの「実際に入った値」（realpro-guide.js／itandi-guide.js の reportFilledForm）。
  //   拡張の入力の中だけで audit.form を読んでいたため、案内モード（入力しない）では search_audits.filled.form が
  //   10/05 からほぼ0件だった。スタッフが検索を押した時に案内の側が読んで、ここへ来る。
  //   search_audits.filled に form・intended・guide_stations を入れる（phase=started の口を使い回す＝新しい表・列は要らない）。
  if (msg.type === "axlx-guide-filled") {
    (async () => {
      try {
        const _site = (msg.site === "itandi") ? "itandi" : "realpro";
        const runId = msg.runId ? String(msg.runId) : null;
        if (!runId) { sendResponse({ ok: false, error: "runId なし" }); return; }
        const filled = { v: 1, site: _site, form: msg.form || null };
        if (msg.guide_stations) filled.guide_stations = msg.guide_stations;
        // 2026-11-10 竹内「人間が動いているか確認もできるように」: 人の押した・打った・動かした数（点検の記録に残す）
        if (msg.human && typeof msg.human === "object") filled.human = msg.human;
    /**
     * ★ 2026-11-15 竹内さん「学んだ『押す位置』を自動モードが実際に使っているか未検証」:
     *   **学んだ位置を狙ったか（狙えなかった理由も）**を点検に残す。
     *   ⚠ これで「学習が効いているか」を数字で確かめられる。
     *   ⚠ 中身は欄の名前と座標だけ（入力した値は入れない）。
     */
    if (Array.isArray(msg.aim_used) && msg.aim_used.length) filled.aim_used = msg.aim_used.slice(-20);
        // 2026-11-10 竹内「人と自動の動きの差」: 人の操作の時刻（自動の ops と同じ形・人と自動を比べる材料）
        if (Array.isArray(msg.ops) && msg.ops.length) filled.ops = msg.ops.slice(-80);
        const body = { phase: "started", brain: true, run_id: runId, site: _site, filled: filled };
        // 2026-11-10 v2.6.19 竹内さん「ここ1ヶ月は実際にスタッフが動かしている」:
        //   人が動いた記録（filled.human / ops の by=human）は**ブレインでない回でも**残す。
        //   ブレインの回（点検・判定の対象）は今まで通り brain: true。人だけの記録は brain: false で送り、
        //   サーバーが「人の学習用の行」として受ける（点検の判定は走らせない）。
        const _humanOnly = msg.brain === false || msg.humanOnly === true;
        if (_humanOnly) body.brain = false;
        if (msg.trigger) body.trigger = msg.trigger;
        if (msg.customerId) body.property_customer_id = String(msg.customerId);
        if (msg.intended && typeof msg.intended === "object") body.intended = msg.intended;
        const posted = self.AxlxSearchAudit ? await self.AxlxSearchAudit.post(body) : null;
        // ★ 2026-11-18 F9/F18: 案内モードで人が検索を押した回（brain:true）は結果読込が無いためここで閉じて abandoned を防ぐ
        if (!_humanOnly && self.AxlxSearchAudit && posted && posted.ok) {
          try {
            await self.AxlxSearchAudit.post({
              phase: "finished",
              brain: true,
              run_id: runId,
              site: _site,
              steps: [{ k: "guide_search_click", d: "案内モードで人が検索を実行", at: Date.now() }],
            });
          } catch (_) {}
        }
        sendResponse({ ok: !!(posted && posted.ok), posted: posted });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message });
      }
    })();
    return true;
  }
  if (msg.type === "axlx-guide-station-miss") {
    (async () => {
      try {
        const rec = Object.assign({}, msg.record || {}, { customer_id: msg.customerId || null, run_id: msg.runId || null });
        await new Promise((res) => chrome.storage.local.get(["axlx_guide_station_miss_log"], (r) => {
          const log = Array.isArray(r && r.axlx_guide_station_miss_log) ? r.axlx_guide_station_miss_log : [];
          log.push(Object.assign({}, rec, { page_labels: undefined }));
          chrome.storage.local.set({ axlx_guide_station_miss_log: log.slice(-50) }, res);
        }));
        let posted = null;
        if (msg.runId && self.AxlxSearchAudit) {
          // v2.5.85 ITANDI も同じ形（record.site）
          const _site = (msg.record && msg.record.site === "itandi") ? "itandi" : "realpro";
          posted = await self.AxlxSearchAudit.post({ phase: "started", brain: true, run_id: String(msg.runId), site: _site, filled: { v: 1, site: _site, guide_stations: msg.record || null } });
        }
        if (msg.record && msg.record.missing && msg.record.missing.length) console.warn("[guide] 見つからない駅 " + msg.record.missing.length + ": " + msg.record.missing.slice(0, 10).join("・"));
        sendResponse({ ok: true, posted: posted });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message });
      }
    })();
    return true;
  }

  if (msg.type === "axlx-guide-sent-rooms") {
    (async () => {
      try {
        const headers = await _getAutomationKeyHeader();
        const res = await _timedFetch("sent_rooms", SUMORA_BATCH_API + "/api/automation/sent-rooms?customer_id=" + encodeURIComponent(String(msg.customerId || "")), { headers, signal: AbortSignal.timeout(8000) });
        const j = res.ok ? await res.json() : null;
        const rooms = j && Array.isArray(j.rooms) ? j.rooms.slice(0, 3000) : [];
        /**
         * ★ 2026-11-16: 通常（案内）が読んだ送付済みを、自動の選別（axlx_sent_rooms）にも置く。
         *   旧は案内だけが持っていて自動押下は storage を見ていなかった／バッチ以外では未読込だった。
         */
        try {
          const SK = self.AxlxSentSkip;
          if (SK && msg.customerId != null) {
            const rec = { customerId: String(msg.customerId), rooms: rooms, at: Date.now() };
            const o = {}; o[SK.STORAGE_KEY] = rec;
            await chrome.storage.session.set(o);
          }
        } catch (_) {}
        sendResponse({ ok: !!(j && Array.isArray(j.rooms)), rooms: rooms, customerRooms: j && Array.isArray(j.customer_rooms) ? j.customer_rooms.slice(0, 3000) : null });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message });
      }
    })();
    return true;
  }

  /**
   * ★ 2026-11-16: 自動押下の直前に送付済みを必ず読む（バッチ以外の自動でも同じ）。
   *   bulk-dl が押す前に呼び、`axlx_sent_rooms` を更新してから選別する。
   */
  if (msg.type === "axlx-load-sent-rooms") {
    (async () => {
      try {
        const cid = msg.customerId != null ? String(msg.customerId) : null;
        if (!cid) { sendResponse({ ok: false, error: "customerId なし" }); return; }
        await _loadSentRooms(cid, msg.site || null);
        const SK = self.AxlxSentSkip;
        const key = SK ? SK.STORAGE_KEY : "axlx_sent_rooms";
        const stored = await chrome.storage.session.get([key]);
        const rec = stored && stored[key];
        sendResponse({
          ok: true,
          count: rec && Array.isArray(rec.rooms) ? rec.rooms.length : 0,
          customerId: cid,
        });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message });
      }
    })();
    return true;
  }

  if (msg.type === "axlx-merge-pdf") {
    (async () => {
      try {
        // 2026-10-01 資料はリアプロのタブの中で取って一時置き場へ（ログイン情報をサーバーに渡さない）
        const up = await realproPdfsToBlobUrls(sender, msg.urls, String(msg.file_name || "物件まとめ").replace(/\.pdf$/, ""), null);
        const data = await callMergeApi({
          pdf_urls: up.blobUrls,
          cookie_str: "",
          file_name: msg.file_name,
          send_to_line: false,
          customer_name: msg.customer_name || null,
          property_summaries: null,
        });
        sendResponse({ ok: true, pdf: data.pdf, fileName: msg.file_name });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  // ── WebApp からの即時ポーリング要求（30秒アラーム待ちをスキップ）────────────
  if (msg.type === "axlx-poll-now") {
    (async () => {
      // スタッフモード中は即時ポーリングも行わない（別PCの30秒ポーリングに任せる）
      if (await _isStaffModeActive()) {
        sendResponse({ ok: false, reason: "staff-mode" });
        return;
      }
      var st = await chrome.storage.local.get("batchRunning");
      var lock = st.batchRunning;
      if (lock) {
        var startedAt = (typeof lock === "object" && lock) ? lock.startedAt : 0;
        if (startedAt && Date.now() - startedAt < BATCH_LOCK_TTL_MS) {
          sendResponse({ ok: false, reason: "locked" });
          return;
        }
      }
      if (_manualBulkAlive || _quietNow()) {
        _quietDefer("poll_now", _manualBulkAlive ? "manual_bulk" : "");
        sendResponse({ ok: false, reason: "bulk_busy" });
        return;
      }
      sendResponse({ ok: true });
      _pollAndRunBatch().catch(function(e) {
        console.warn("[poll-now] error:", e.message || e);
      });
    })();
    return true;
  }

  // ── WebApp（sumora-ai-ui）からの直接検索トリガー ──────────────────────────
  if (msg.type === "axlx-webapp-search") {
    const { site, conditions } = msg;
    console.log("[webapp-search] ▶ 受信 site=" + site + " customerId=" + (conditions && conditions.customerId));
    /**
     * 2026-11-11 竹内さん「普通モードにしているとき自動検索されないようにする。今勝手に自動検索が普通モードでもおきてしまったり」:
     *   ここには**モードの関所が無かった**。ウェブアプリ・スマホからの検索の指示は、
     *   モードが 通常／スタッフ でも届いて、勝手に検索が走っていた。
     *   → 自動の道を開いているモード（自動・AIX）を選んでいる時だけ受ける。
     *     それ以外は受け取らない（指示はサーバーに残る＝他の PC が拾える）。
     */
    if (_guideOnly()) {
      console.warn("[webapp-search] 通常／スタッフモードのため検索しない（自動モード・AIXを選ぶと動きます）");
      sendResponse({ ok: false, error: "guide_only" });
      return true;
    }
    /**
     * ★ 2.8.295 竹内さん「…のあいだで別の作業入って邪魔されないように」（コード調べ・高2）:
     *   一括の途中・邪魔しない窓の間にここが来ると、別のお客さんへの切り替え（axlx-switch-customer）・
     *   main.php への移動・pendingPopupCmd で、並べ替え・リセット・次客の入力を割っていた。→ 受けない（理由を返す）。
     */
    if (_manualBulkAlive || _quietNow()) {
      var _qw = _quietDefer("webapp_search", "cid=" + String((conditions && conditions.customerId) || "").slice(0, 8) + " site=" + String(site || ""));
      sendResponse({
        ok: false,
        error: "bulk_busy",
        message: "一括検索の途中（" + (_qw ? _qw.kind : "一括中") + "）なので、今は別のお客さんを入れません。一括が終わってから押し直してください。",
      });
      return true;
    }

    // ─── リアプロ: popup.js直接メッセージ経由（Dijkstra展開含む完全な条件組み立てを使う）──
    if (site === "realnetpro" || site === "realpro") {
      (async () => {
        try {
          var _cid      = conditions && conditions.customerId;
          var _custName = (conditions && conditions.customerName) || null;
          var _areaMode = (conditions && conditions.area_mode) || null;
          var _isWide   = !!(conditions && conditions.is_wide);

          if (!_cid) { sendResponse({ ok: false, error: "no customerId" }); return; }

          // underbar.js（content script）経由でpopup.js iframeに中継
          // chrome.tabs.sendMessage はContent Script経路で確実にデリバリされる（iframe frame登録ラグなし）
          var _allTabs = await chrome.tabs.query({});
          var _realTab = _allTabs.find(function(t) { return t.url && t.url.startsWith("https://www.realnetpro.com"); });
          console.log("[webapp-search] リアプロタブ:", _realTab ? _realTab.url : "見つからない");
          var _directOk = false;
          if (_realTab) {
            _directOk = await new Promise(function(resolve) {
              chrome.tabs.sendMessage(_realTab.id, {
                type:         "axlx-switch-customer",
                customerId:   String(_cid),
                customerName: _custName,
                site:         "realpro",
                areaMode:     _areaMode,
                is_wide:      _isWide,
                auto_send_all: !!(msg.auto_send_all),
              }, function(resp) {
                if (chrome.runtime.lastError) {
                  console.log("[webapp-search] tabs.sendMessage エラー:", chrome.runtime.lastError.message);
                  resolve(false); return;
                }
                console.log("[webapp-search] underbar.js応答:", JSON.stringify(resp));
                resolve(!!(resp && resp.ok));
              });
            });
          }
          if (_directOk) {
            console.log("[webapp-search] ✔ underbar.js中継メッセージ成功");
            sendResponse({ ok: true });
            return;
          }
          console.log("[webapp-search] ✗ popup未応答 → フォールバック: ページ更新経由");

          // フォールバック: main.phpへナビゲート + pendingPopupCmd
          //   _realTab は上で取得済み（null の場合は新規タブ作成）
          /**
           * 2026-11-11 竹内さん「画面検索中なぜかトップページに戻ったりして崩れてしまう」:
           *   すでに検索の画面なら main.php へ移らない（トップへ戻ると崩れる）。URL だけで判定する。
           */
          var _wu = _realTab ? String(_realTab.url || "") : "";
          var _wLooksSearch = /[?&]display=building/.test(_wu) || /[?&]method=estate/.test(_wu);
          if (_realTab && _wLooksSearch) {
            console.log("[webapp-search] すでに検索の画面 → main.php へ移らない");
          } else if (_realTab) {
            await chrome.tabs.update(_realTab.id, { url: "https://www.realnetpro.com/main.php", active: true });
            await _batchWaitForTabComplete(_realTab.id);
            await new Promise(function(r) { setTimeout(r, _settleMs(1500)); });
          } else {
            _realTab = await chrome.tabs.create({ url: "https://www.realnetpro.com/main.php", active: true });
            await _batchWaitForTabComplete(_realTab.id);
            await new Promise(function(r) { setTimeout(r, _settleMs(2000)); });
          }
          await chrome.storage.session.set({
            pendingPopupCmd: {
              customerId:   String(_cid),
              customerName: _custName,
              site:         "realpro",
              areaMode:     _areaMode,
              is_wide:      _isWide,
              auto_send_all: !!(msg.auto_send_all),
            }
          });
          sendResponse({ ok: true });
        } catch (e) {
          console.error("[webapp-search] realnetpro error:", e);
          sendResponse({ ok: false, error: String(e.message) });
        }
      })();
      return true;
    }

    // ─── itandi: switch-customer経由でunderbar.js→popup.js→自動入力（リアプロと同一仕組み）──
    if (site === "itandi") {
      (async () => {
        try {
          var _cid      = conditions && conditions.customerId;
          var _custName = (conditions && conditions.customerName) || null;
          var _areaMode = (conditions && conditions.area_mode) || null;
          var _isWide   = !!(conditions && conditions.is_wide);

          if (!_cid) { sendResponse({ ok: false, error: "no customerId" }); return; }

          // fill-done後にスクレイプ→LINE送信するため先に作成
          var _siteFillDone = _createFillDoneWaiter("itandi", String(_cid), _fillDoneTimeoutMs("itandi"));

          // itandiタブを探す（なければ新規作成）
          var _allTabs = await chrome.tabs.query({});
          var _itandiTab = _allTabs.find(function(t) { return t.url && t.url.startsWith("https://itandibb.com"); });
          if (!_itandiTab) {
            _itandiTab = await chrome.tabs.create({ url: "https://itandibb.com/rent_rooms/list", active: false });
            await _batchWaitForTabComplete(_itandiTab.id);
            await new Promise(function(r) { setTimeout(r, _settleMs(2000)); });
          }
          console.log("[webapp-search] itandiタブ:", _itandiTab.url);
          // itandi-content.js に現在の顧客IDを通知（fill-done relay に customerId を付与するため）
          try { await _withTimeout(chrome.tabs.sendMessage(_itandiTab.id, { type: "axlx-set-fill-customer", customerId: String(_cid), customerName: _custName }), 4000, "set_fill_customer"); } catch(_) {}

          // underbar.js → popup.js 経由でリアプロと同じ仕組みで自動入力
          var _directOk = await new Promise(function(resolve) {
            chrome.tabs.sendMessage(_itandiTab.id, {
              type:         "axlx-switch-customer",
              customerId:   String(_cid),
              customerName: _custName,
              site:         "itandi",
              areaMode:     _areaMode,
              is_wide:      _isWide,
              auto_send_all: !!(msg.auto_send_all),
            }, function(resp) {
              if (chrome.runtime.lastError) {
                console.log("[webapp-search] itandi tabs.sendMessage エラー:", chrome.runtime.lastError.message);
                resolve(false); return;
              }
              console.log("[webapp-search] itandi underbar.js応答:", JSON.stringify(resp));
              resolve(!!(resp && resp.ok));
            });
          });

          if (!_directOk) {
            // フォールバック: popup.js未応答 → _batchAutofill直接呼び出し
            console.warn("[webapp-search] itandi popup未応答 → _batchAutofill fallback");
            var _fetchRes = await _timedFetch("customer_id", "https://sumora-ai-ui.vercel.app/api/property-customers?id=" + encodeURIComponent(String(_cid)), { cache: "no-store" }); // v2.5.80 1人だけ取る（旧は全員 1.7MB を取って探していた）
            var _custList = await _fetchRes.json();
            var _customer = Array.isArray(_custList)
              ? _custList.find(function(x) { return String(x.id) === String(_cid); })
              : null;
            if (_customer) {
              if (_areaMode) _customer = Object.assign({}, _customer, { area_mode: _areaMode });
              await _batchAutofill(_customer, "itandi", _isWide);
            }
          }

          sendResponse({ ok: true });

          // fill完了後: リアプロと同様に fill-done + batch-customer-done 待機（itandi-bulk-dl.js 経由）
          _scrapeAndSendRealpro(
            _siteFillDone,
            String(_cid),
            _custName,
            conditions,
            "itandi"
          ).catch(function(e) {
            console.error("[webapp-search] itandi _scrapeAndSendRealpro error:", e.message || e);
          });
        } catch (e) {
          console.error("[webapp-search] itandi error:", e);
          sendResponse({ ok: false, error: String(e.message) });
        }
      })();
      return true;
    }

    // ─── reins: _batchAutofill直接呼び出し ──────────────────────────────────
    (async () => {
      try {
        var _cid      = conditions && conditions.customerId;
        var _isWide   = !!(conditions && conditions.is_wide);
        var _areaMode = (conditions && conditions.area_mode) || null;

        if (!_cid) { sendResponse({ ok: false, error: "no customerId" }); return; }

        var _fetchRes = await _timedFetch("customer_id", "https://sumora-ai-ui.vercel.app/api/property-customers?id=" + encodeURIComponent(String(_cid)), { cache: "no-store" }); // v2.5.80 1人だけ取る（旧は全員 1.7MB を取って探していた）
        var _custList = await _fetchRes.json();
        var _customer = Array.isArray(_custList)
          ? _custList.find(function(x) { return String(x.id) === String(_cid); })
          : null;
        if (!_customer) { sendResponse({ ok: false, error: "customer not found" }); return; }

        if (_areaMode) _customer = Object.assign({}, _customer, { area_mode: _areaMode });

        console.log("[webapp-search] ▶ " + site + " _batchAutofill直接呼び出し customerId=" + _cid);
        await _batchAutofill(_customer, site, _isWide);
        console.log("[webapp-search] ✔ " + site + " _batchAutofill完了");

        sendResponse({ ok: true });
      } catch (e) {
        console.error("[webapp-search] " + site + " error:", e);
        sendResponse({ ok: false, error: String(e.message) });
      }
    })();
    return true;
  }

  // ── CSP回避: content.jsに代わってproperty-customersをfetch ─────────────────
/**
 * ★ 2026-11-15 竹内さん「許可の記憶もごっちゃごちゃにならないように土台整えるのも強化していく」:
 *
 *   **このPCの名前を自動で決める**（一度決めたら変えない）。
 *   ⚠ 実測: `device_label` が全部空だったので、記録が**どのPCの物か分からなかった**。
 *     複数台で使うと「このPCは自動モードにしてよい」のような**許可の記憶が混ざる**。
 *
 *   ⚠ 名前は**人が読める短い物**にする（OS と画面の大きさから作る）。
 *     例: `Win-1920` / `Mac-1512`。⚠ 個人名・IP・シリアルは入れない。
 *   ⚠ 一度保存したら**変えない**（名前が変わると記録が別のPCに見える）。
 */
async function _ensureDeviceLabel() {
  try {
    const cur = await chrome.storage.local.get("deviceLabel");
    if (cur && cur.deviceLabel) return String(cur.deviceLabel);
    let os = "PC";
    try {
      const p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
      if (/win/i.test(String(p))) os = "Win";
      else if (/mac/i.test(String(p))) os = "Mac";
      else if (/linux/i.test(String(p))) os = "Linux";
      else if (/android/i.test(String(p))) os = "Android";
    } catch (_) {}
    let w = 0;
    try { w = (screen && screen.width) || 0; } catch (_) {}
    const label = os + "-" + (w || "?");
    try { await chrome.storage.local.set({ deviceLabel: label, deviceLabelAt: Date.now() }); } catch (_) {}
    console.log("[device] このPCの名前を決めました: " + label);
    return label;
  } catch (_) { return null; }
}

/**
 * 2026-11-11 竹内さん「データベース等にはいっているのか」:
   *   通常モードで覚えた人の動きを DB（human_motion_learn）に残す。
   *   ・画面側（human-learn-upload.js）は**鍵を持たない**ので、ここで付けて送る（認証情報をページに出さない）
   *   ・送るのは数と傾向だけ。入力した中身・名前・電話は送らない
   *   ・送れなくても学習は止めない（失敗は console だけ）
   */
  if (msg.type === "axlx-human-motion") {
    (async () => {
      try {
        const hdr = await _getAutomationKeyHeader();
        const body = {
          motion: msg.motion || null,
          site: msg.site || null,
          mode: msg.mode || null,
          shot_taken: !!msg.shot_taken,
          shot_key: msg.shot_key || null,
          shot_w: msg.shot_w || null,
          shot_h: msg.shot_h || null,
          install_id: await _snapInstallId(),
          /**
           * ★ 2026-11-15 竹内さん「許可の記憶もごっちゃごちゃにならないように土台整えるのも強化していく」:
           *   ⚠ 実測: 記録は**全部 `device_label` が空**だった（1台しか無いのに、どのPCか分からない）。
           *     これでは「このPCは自動モードにしてよい／このPCはスタッフ用」のような**許可の記憶**が
           *     混ざっても**区別できない**。
           *   → **端末名を自動で決めて保存**する（人は何もしなくてよい）。
           */
          device_label: await _ensureDeviceLabel(),
          ext_version: _extVersion(),
          at: Date.now(),
        };
        const res = await fetch(SUMORA_BATCH_API + "/api/human-motion", {
          method: "POST",
          headers: Object.assign({ "Content-Type": "application/json" }, hdr),
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) console.warn("[human-motion] 送れませんでした:", res.status);
        sendResponse({ ok: res.ok, status: res.status });
      } catch (e) {
        console.warn("[human-motion] 送信エラー:", (e && e.message) || e);
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }

/**
 * 2026-11-11 竹内さん「画面の動き方もちゃんと把握できているのかな録画のような形で」→「操作のたびに1枚」
 *
 *   **操作のたびに画面の写真を1枚**撮って Storage に置く（1検索で30〜80枚）。
 *   ・撮るのは**見えているタブだけ**（裏のタブは撮れない・撮ると画面が切り替わって邪魔になる）
 *   ・`<all_urls>` の許可が要る（無ければ撮らずに「撮れなかった」を返す＝止まらない）
 *   ・**間引く**: 最短 MIN_GAP_MS（350ms）はあける（連打で何十枚も撮らない）
 *   ・**まとまり（run）ごと**に番号を振る（`shot_run_id` + 連番）＝並べると操作の流れになる
 *   ・保存は最大 SHOT_TOTAL 枚（古い物から消す＝Storage を溢れさせない）
 *   ・写真の**中身は DB の表に入れない**（1行が数百KBになり集計が重くなる）。Storage に置き、名前だけ DB に送る
 *
 * 返す物: { ok, shot_key, run_id, seq, ms }（ms は撮るのにかかった時間）
 */
var _shotLastAt = 0;
var _shotRun = null;
/**
 * 2026-11-14 竹内さん「連続して画像をみたらアニメーションのように動き理解できる」
 *   → **撮影のまとまり（run_id）を1つに保つ**。
 *
 *   ⚠ 旧は変数だけで持っていたので:
 *     ・Service Worker が休むと消える（→ 再開時に新しいまとまり）
 *     ・押すたびに来る撮影要求が**同時に走ると、それぞれが新しいまとまり**を作った
 *       （実測: 1秒ごとに run_id が変わり、25まとまり全部1枚だった＝連続画像にならない）
 *   → `chrome.storage.local` に保存し、**最後に撮った時刻**で判定する（SWが休んでも続く）。
 *     ⚠ 10分あいたら新しいまとまり（1回の検索の流れ＝連続再生の単位）。
 */
var SHOT_RUN_GAP_MS = 10 * 60 * 1000;
var _shotRunLock = null;   // 同時に走っても1つにする（Promise を共有）

async function _shotRunFor(nowMs) {
  const t = typeof nowMs === "number" ? nowMs : Date.now();
  if (_shotRunLock) { await _shotRunLock.catch(function () {}); }
  // 既にメモリにあって、10分以内ならそのまま使う（一番多い道）
  if (_shotRun && _shotLastAt && t - _shotLastAt <= SHOT_RUN_GAP_MS) return _shotRun;
  // 保存されている物を見る（SW が休んでいた場合）
  let saved = null;
  try {
    const st = await chrome.storage.local.get(["axlx_shot_run", "axlx_shot_last_at"]);
    saved = { run: st && st.axlx_shot_run ? String(st.axlx_shot_run) : null, at: Number(st && st.axlx_shot_last_at) || 0 };
  } catch (_) { saved = null; }
  if (saved && saved.run && saved.at && t - saved.at <= SHOT_RUN_GAP_MS) {
    _shotRun = saved.run;
    _shotLastAt = saved.at;
    return _shotRun;
  }
  // 新しいまとまり（10分あいた・初回）
  _shotRun = t.toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  _shotSeq = 0;
  _shotLastAt = t;
  try { await chrome.storage.local.set({ axlx_shot_run: _shotRun, axlx_shot_last_at: t }); } catch (_) {}
  return _shotRun;
}

/** いまのまとまりを**明示的に閉じる**（検索を始めた時・人が「新しい録画」を押した時） */
async function _shotRunNew() {
  const t = Date.now();
  _shotRun = t.toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  _shotSeq = 0;
  _shotLastAt = t;
  try { await chrome.storage.local.set({ axlx_shot_run: _shotRun, axlx_shot_last_at: t }); } catch (_) {}
  return _shotRun;
}

/** 2026-11-14: 同じ画像が何枚続いたか（画面が変わっていない・別タブを撮っている疑い） */
var _shotSameRun = 0;
var _shotSeq = 0;
/**
 * 2026-11-11 竹内さん「まだ写真クラウドにおくれていないのか」:
 *   写真を**送る前に縮める**（長辺 maxSide px・JPEG quality）。
 *   service worker には DOM が無いので **OffscreenCanvas** を使う（Chrome の MV3 で使える）。
 *   使えない環境では null を返す（呼ぶ側は元の大きさで送る）。
 */
/**
 * 2026-11-15 竹内さん「録画のサイズ読めるサイズにする」:
 *   **写真の大きさを「読める」基準に上げた**（実測で決めた）。
 *
 *   ⚠ 今までの何が悪かったか（実測）:
 *     480px に**縮めてから**左34%を切り出すので、欄がある左側は**実質163px**しか無かった。
 *     拡大しても情報は戻らない（163px幅の文字は潰れている）。
 *   ⚠ 同じ画面で比べた結果:
 *     163px 相当（今）  … 「賃料」「フリーワード」は読めるが「14万」「1日以内」は読めない
 *     435px 相当（等倍）… 「1日以内」「14万円」「15年以内」「1LDK」「空室」まで読める
 *   ⚠ 容量（1280x650 の画面・左34%=435px を等倍で送る場合）:
 *     q60 → 37KB / q70 → 40KB / q80 → 42KB / q90 → 50KB
 *   → **等倍のまま（縮めない）・q70**を既定にする。1枚 40KB 前後。
 *
 *   ⚠ 「等倍」の意味: **撮った画面のまま送る**（縮小しない）。
 *     画面が1920px幅なら 1920px で送る＝もっと細かい（容量は 80〜120KB 目安）。
 *     上限だけ決めて、それを超える時だけ縮める（`SHOT_MAX_SIDE`）。
 */
var SHOT_MAX_SIDE = 1920;   // これを超える画面だけ縮める（通常のフルHD画面はそのまま）
var SHOT_SEND_Q = 0.70;     // 等倍で送る時の JPEG 品質（実測 40KB 前後）
/**
 * 小窓（プルダウン・地域選択）が開いた時は**さらに細かく**送る。
 *   小窓は文字が小さいので、品質を上げる（容量は 60〜90KB 目安）。
 */
var SHOT_BIG_SIDE = 1920;
var SHOT_BIG_Q = 0.82;

/**
 * この写真を**大きく撮るべきか**（純関数に近い・DOMは触らない）。
 *
 * 拡張の `content.js` が「小窓が開いた」を `msg.opened` に載せてくる。
 *   opened … "modal" | "options" | "form" | "result" | "none"
 * それに加えて、押した所（msg.what）が「プルダウン・小窓の中」なら大きく撮る。
 *
 * ⚠ 迷ったら**小さく撮る**（容量を守る）。大きく撮る条件を広げすぎない。
 */
function _shouldShotBig(msg) {
  try {
    if (!msg) return false;
    // ① 小窓・選択肢が開いた直後
    const opened = String(msg.opened || "").toLowerCase();
    if (opened === "modal" || opened === "options") return true;
    // ② 押した欄がプルダウン・小窓の中（名前で判断）
    const what = String(msg.what || "");
    if (/select|transportation|rental_cost|square_meter|structured_date|update_date|room_layout|city_code|town_code|station|路線|駅|区/.test(what)) return true;
    // ③ 拡張が「この写真は大きく」と言ってきた（将来の余地・サイト側の判断）
    if (msg.big === true) return true;
    return false;
  } catch (_) { return false; }
}

var SHOT_LOCAL_SIDE = 320;   // Chrome の中に残す時の長辺（上げられなかった時だけ）
var SHOT_LOCAL_Q = 0.15;
/**
 * Chrome に残す写真の上限（**枚数ではなく容量**で守る）。
 *   ⚠ 2026-11-12 `ResourceExceeded`（保存0枚）の原因は、フルサイズ画像を Chrome に貯めて 10MB を超えた事。
 *   → 画像を持つ物は**合計 1.5MB まで・15枚まで**に絞る（超えたら古い物から消す）。
 */
var SHOT_LOCAL_MAX_BYTES = 1.5 * 1000 * 1000;
var SHOT_LOCAL_MAX_COUNT = 15;
var SHOT_META_MAX_COUNT = 200;   // 目印だけの物（軽い）は多めに残す

/**
 * ★ 2.8.378 ③ 竹内さん「拡張ツールかなりおもい」: 旧 _trimShots は撮るたびに storage を丸ごと（get(null)・学びの束も含め数MB）読んでいた。
 *   写真のキーの索引 axlx_shot_index（[{k, at, bytes}]・最大 SHOT_INDEX_MAX 件）を持ち、片付けと一覧は索引だけを見る。
 *   片付けは撮るたびではなく「10枚に1回」か「30秒に1回」。索引が無い時（入れ直した直後）だけ1回丸ごと読んで作る。
 */
var SHOT_INDEX_KEY = "axlx_shot_index";
var SHOT_INDEX_MAX = 215;
var SHOT_TRIM_EVERY_N = 10;
var SHOT_TRIM_EVERY_MS = 30000;
var _shotIndexChain = Promise.resolve();
var _shotsSinceTrim = 0;
var _shotLastTrimAt = 0;
function _shotIndexUpdate(fn) {
  var p = _shotIndexChain.then(async function () {
    var st = await chrome.storage.local.get([SHOT_INDEX_KEY]);
    var idx = st && Array.isArray(st[SHOT_INDEX_KEY]) ? st[SHOT_INDEX_KEY] : null;
    var next = fn(idx);
    if (next) {
      var o = {};
      o[SHOT_INDEX_KEY] = next;
      await chrome.storage.local.set(o);
    }
    return next || idx;
  });
  _shotIndexChain = p.catch(function () {});
  return p;
}
function _shotIndexAdd(key, at, bytes) {
  return _shotIndexUpdate(function (idx) {
    var list = (idx || []).filter(function (e) { return e && e.k !== key; });
    list.push({ k: key, at: Number(at) || Date.now(), bytes: Number(bytes) || 0 });
    // 片付けが遅れても索引は膨らませない（古い目印から外す。画像つきは片付けで消す）
    if (list.length > SHOT_INDEX_MAX * 2) list = list.slice(list.length - SHOT_INDEX_MAX * 2);
    return list;
  }).catch(function () {});
}
/** 索引が無い時だけ: 丸ごと1回読んで作る（入れ直した直後の1回だけ） */
async function _shotIndexEnsure() {
  var st = await chrome.storage.local.get([SHOT_INDEX_KEY]);
  if (st && Array.isArray(st[SHOT_INDEX_KEY])) return st[SHOT_INDEX_KEY];
  var all = await chrome.storage.local.get(null);
  var list = [];
  for (var k of Object.keys(all)) {
    if (k.indexOf("shot_") !== 0) continue;
    var v = all[k] || {};
    list.push({ k: k, at: Number(v.at) || 0, bytes: (typeof v.data === "string" && v.data.length > 100) ? v.data.length : 0 });
  }
  return _shotIndexUpdate(function () { return list; });
}
/** 撮った後: 10枚に1回か30秒に1回だけ片付ける */
function _trimShotsSoon() {
  _shotsSinceTrim++;
  if (_shotsSinceTrim < SHOT_TRIM_EVERY_N && Date.now() - _shotLastTrimAt < SHOT_TRIM_EVERY_MS) return Promise.resolve(0);
  return _trimShots();
}

/** 写真の「目印だけ」を残す（画像は持たない・数十バイト） */
async function _keepShotMeta(key, meta) {
  try {
    const o = {};
    o[key] = Object.assign({}, meta, { cloud: true });
    await chrome.storage.local.set(o);
    await _shotIndexAdd(key, meta && meta.at, 0);
  } catch (e) {
    console.warn("[human-shot] 目印を残せません:", (e && e.message) || e);
  }
}
/** 上げられなかった時だけ、**小さくした画像**を Chrome に残す（無いよりまし・容量は _trimShots で守る） */
async function _keepShotLocal(key, meta, shrunkDataUrl) {
  try {
    let small = shrunkDataUrl;
    try {
      const s2 = await _shrinkShot(shrunkDataUrl, SHOT_LOCAL_SIDE, SHOT_LOCAL_Q);
      if (s2 && s2.dataUrl) small = s2.dataUrl;
    } catch (_) {}
    const o = {};
    o[key] = Object.assign({}, meta, { cloud: false, data: small });
    await chrome.storage.local.set(o);
    await _shotIndexAdd(key, meta && meta.at, typeof small === "string" && small.length > 100 ? small.length : 0);
  } catch (e) {
    // 容量が足りない時は目印だけにする（写真は Cloud に上がっている前提）
    console.warn("[human-shot] 画像を残せません（目印だけにします）:", (e && e.message) || e);
    try {
      const o = {}; o[key] = Object.assign({}, meta, { cloud: false }); await chrome.storage.local.set(o);
      await _shotIndexAdd(key, meta && meta.at, 0);
    } catch (_) {}
  }
}
/**
 * Chrome に残した写真を整理する（**容量**で守る）。
 *   ① 画像を持つ物（`data` あり）は合計 3MB・24枚まで。超えたら古い順に消す
 *   ② 目印だけの物は 200件まで
 *   ⚠ 消すのは Chrome の中だけ。Cloud（Storage）の写真は消さない。
 */
async function _trimShots() {
  try {
    _shotsSinceTrim = 0;
    _shotLastTrimAt = Date.now();
    // ★ 2.8.378 ③: 丸ごと読まず索引だけ（索引が無い時だけ1回作る）
    const idx = await _shotIndexEnsure();
    const withImg = [], metaOnly = [];
    for (const e of (idx || [])) {
      if (!e || typeof e.k !== "string" || e.k.indexOf("shot_") !== 0) continue;
      if ((Number(e.bytes) || 0) > 100) withImg.push({ k: e.k, at: Number(e.at) || 0, bytes: Number(e.bytes) || 0 });
      else metaOnly.push({ k: e.k, at: Number(e.at) || 0 });
    }
    const del = [];
    withImg.sort(function (a, b) { return b.at - a.at; }); // 新しい順
    let total = 0;
    for (let i = 0; i < withImg.length; i++) {
      total += withImg[i].bytes;
      if (i >= SHOT_LOCAL_MAX_COUNT || total > SHOT_LOCAL_MAX_BYTES) del.push(withImg[i].k);
    }
    metaOnly.sort(function (a, b) { return b.at - a.at; });
    for (let j = SHOT_META_MAX_COUNT; j < metaOnly.length; j++) del.push(metaOnly[j].k);
    if (del.length) {
      try { await chrome.storage.local.remove(del); } catch (_) {}
      const gone = new Set(del);
      await _shotIndexUpdate(function (cur) { return (cur || []).filter(function (e) { return e && !gone.has(e.k); }); });
      console.log("[human-shot] Chrome の中の写真を整理しました（消した " + del.length + "件・画像は合計 " + Math.round(total / 1024) + "KB）");
    }
    return del.length;
  } catch (_) { return 0; }
}

/**
 * 2026-11-13 竹内さん「今ちゃんと録画保存されていたか」（画面に
 *   `録画を停止しました: 保持 14件 - 失敗 11件 {capture_error: This request exceeds the
 *    MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota ...}`）
 *
 * ⚠ Chrome は `captureVisibleTab` を **1秒あたり数回まで**に制限している
 *   （`MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND`）。録画（1.5〜3.5秒ごと）と
 *   「人の操作のたびに撮る」が重なると、**この上限に当たって失敗が続き、録画が止まる**。
 * → 撮影を**1か所に直列化**し、前の撮影から**一定時間（既定 700ms）あける**。
 *   さらに「制限に当たった」時は**少し待って1回だけやり直す**（すぐ諦めない）。
 */
var _capChain = Promise.resolve();
var _capLastAt = 0;
/**
 * 2026-11-14 竹内さん「データベースで連続で写真保存できてたんやから、間隔は前の細かいの方が良い」:
 *   ⚠ 前回 700ms → 1100ms に広げたが、**それは誤りだった**。
 *     実際に `capture_error` が出ていた原因は**録画ループの多重化**（SW 復帰のたびに増殖）であって、
 *     間隔ではなかった。DB には 392枚が**連続して保存できていた**（間隔 700ms 時代の実績）。
 *   → **700ms に戻す**（細かい間隔の方が写真が多く残る＝学習の材料が増える）。
 *   ⚠ 多重化は `_recGen`（世代番号）で止めたので、700ms でも制限に当たり続けない。
 */
var CAP_MIN_GAP_MS = 700;
/**
 * 2026-11-14 実測: 写真に拡張の小窓が写ると、読む AI が**サイトの欄ではなく拡張のボタン**を読む。
 * ★ 2.8.141 竹内さん「白黒にフラッシュになってしまう」:
 *   旧 `_setShotHidden` は撮る瞬間だけ小窓を隠して戻していた → 自動の回（写真 中央値 400ms おき）で点滅。
 *   → 画面は変えず、窓の位置を content script に聞き（`axlx-shot-rects`）、撮った写真のその所を塗る。
 *   ⚠ 答えが無いタブ（content script が居ない）は塗らずにそのまま撮る。
 *   @returns { rects, vw, vh } または null
 */
async function _shotMaskInfo(tabId) {
  if (typeof tabId !== "number") return null;
  try {
    // ⚠ 上のフレームだけに聞く（サイト内の別フレームが先に「無し」と答えると塗られない）
    const r = await chrome.tabs.sendMessage(tabId, { type: "axlx-shot-rects" }, { frameId: 0 });
    if (!r || !Array.isArray(r.rects) || !r.rects.length || !(r.vw > 0) || !(r.vh > 0)) return null;
    return { rects: r.rects.slice(0, 12), vw: r.vw, vh: r.vh };
  } catch (_) {
    return null;
  }
}
/**
 * 撮った写真の拡張の窓の所を灰色一色で塗る（読む AI に「ここは拡張の窓」と分かる形）。
 *   ⚠ 写真は画面の CSS px × 拡大率なので、写真の幅 ÷ 画面の幅で合わせる。
 *   ⚠ 失敗したら塗らない写真を返す（撮影は止めない）。
 */
async function _maskShot(dataUrl, info) {
  try {
    if (!info || !info.rects || !info.rects.length) return dataUrl;
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return dataUrl;
    const comma = String(dataUrl).indexOf(",");
    if (comma < 0) return dataUrl;
    const bin = atob(String(dataUrl).slice(comma + 1));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([arr], { type: "image/jpeg" }));
    const W = bmp.width, H = bmp.height;
    const sx = W / info.vw, sy = H / info.vh;
    const cv = new OffscreenCanvas(W, H);
    const ctx = cv.getContext("2d");
    if (!ctx) { try { bmp.close && bmp.close(); } catch (_) {} return dataUrl; }
    ctx.drawImage(bmp, 0, 0);
    try { bmp.close && bmp.close(); } catch (_) {}
    ctx.fillStyle = "#808080";
    for (const r of info.rects) {
      ctx.fillRect(Math.floor(r.x * sx), Math.floor(r.y * sy), Math.ceil(r.w * sx), Math.ceil(r.h * sy));
    }
    const out = await cv.convertToBlob({ type: "image/jpeg", quality: 0.6 });
    const buf = new Uint8Array(await out.arrayBuffer());
    let s = "";
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return "data:image/jpeg;base64," + btoa(s);
  } catch (_) {
    return dataUrl;
  }
}
function _capturePaced(windowId) {
  var run = function () {
    return (async function () {
      var wait = CAP_MIN_GAP_MS - (Date.now() - _capLastAt);
      if (wait > 0) await new Promise(function (r) { setTimeout(r, wait); });
      try {
        return await chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 55 });
      } catch (e) {
        var msg = String((e && e.message) || e);
        if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(msg)) {
          /**
           * 2026-11-14 竹内さん「間隔は前の細かいの方が良い」:
           *   やり直しの待ちも 900ms に戻す（2.2秒は間隔を空けすぎ）。
           *   ⚠ 本当の原因（多重ループ）は `_recGen` で止めたので、これで足りる。
           */
          await new Promise(function (r) { setTimeout(r, 900) });
          return await chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 55 });
        }
        throw e;
      } finally {
        _capLastAt = Date.now();
      }
    })();
  };
  // 直列にする（同時に何枚も撮りに行かない）
  var p = _capChain.then(run, run);
  _capChain = p.then(function () {}, function () {});
  return p;
}
async function _shrinkShot(dataUrl, maxSide, quality) {
  try {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return null;
    // data:image/jpeg;base64,... → Blob
    const comma = String(dataUrl).indexOf(",");
    if (comma < 0) return null;
    const b64 = String(dataUrl).slice(comma + 1);
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const blob = new Blob([arr], { type: "image/jpeg" });
    const bmp = await createImageBitmap(blob);
    let w = bmp.width, h = bmp.height;
    const long = Math.max(w, h);
    /**
     * ★ 2026-11-15 竹内さん「録画のサイズ読めるサイズにする」:
     *   ⚠ 旧は**いつも再エンコード**していた。上限より小さい写真でも
     *     もう一度JPEGにし直すので、**画質が落ちるのに容量は増える**事があった
     *     （実測: 元 85KB → q70 で 98KB。しかも画質は元のまま以下）。
     *   → **上限に収まっているなら、そのまま送る**（縮めない・作り直さない）。
     *     これで「読める大きさ」を保ち、容量も最小になる。
     */
    if (long <= maxSide) {
      try { bmp.close && bmp.close(); } catch (_) {}
      return { dataUrl: dataUrl, w: w, h: h, passthrough: true };
    }
    const k = maxSide / long;
    w = Math.round(w * k); h = Math.round(h * k);
    const cv = new OffscreenCanvas(w, h);
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, w, h);
    const out = await cv.convertToBlob({ type: "image/jpeg", quality: quality || 0.45 });
    const buf = new Uint8Array(await out.arrayBuffer());
    let s = "";
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return { dataUrl: "data:image/jpeg;base64," + btoa(s), w: w, h: h };
  } catch (_) { return null; }
}

/**
 * 2026-11-12 竹内さん「画面録画モード押しているときは連続でさつえいされていればちゃんと記録される」:
 *   ⚠ `chrome.runtime.sendMessage` は**自分（background）には届かない**ので、録画の連続撮影からは
 *     メッセージを送らず、この関数を直接呼ぶ（撮影の中身は今までと同じ1本）。
 */
async function _takeShot(msg, done) {
  const sendResponse = typeof done === "function" ? done : function () {};
  (async () => {
    const t0 = Date.now();
    /**
     * 2026-11-11: 呼ばれた回数も残す（記録側の "tried" と一致するかで、どこで止まっているか分かる）
     */
    try {
      chrome.storage.local.get(["axlx_human_shot_bg"], function (r) {
        var b = (r && r.axlx_human_shot_bg) || { called: 0, ok: 0 };
        b.called = (Number(b.called) || 0) + 1;
        b.last_at = Date.now();
        try { chrome.storage.local.set({ axlx_human_shot_bg: b }); } catch (_) {}
      });
    } catch (_) {}
    /**
     * 2026-11-11 竹内さん「許可済みになっているはず」→ 学習は入るが写真が0枚だった。
     *   何で失敗したのか分からないと直せないので、**失敗の理由を残す**（コンソール＋最後の理由を storage に）。
     */
    const fail = function (error) {
      try {
        var o = { axlx_human_shot_error: { error: error, at: Date.now() } };
        chrome.storage.local.set(o);
      } catch (_) {}
      console.warn("[human-shot] 撮れません:", error);
      sendResponse({ ok: false, error: error, ms: Date.now() - t0 });
    };
    try {
      const SHOT_TOTAL = 600;      // 全体で残す枚数（1検索 30〜80枚 × 数回分）
      const MIN_GAP_MS = 350;      // これより短い間隔では撮らない（連打対策）
      // 間引き（最後に撮ってから短すぎる時は理由を返す＝呼ぶ側は諦める）
      if (_shotLastAt && t0 - _shotLastAt < MIN_GAP_MS) {
        sendResponse({ ok: false, error: "too_soon", ms: Date.now() - t0 });
        return;
      }
      const has = await chrome.permissions.contains({ origins: ["<all_urls>"] }).catch(function () { return false; });
      if (!has) { fail("no_permission"); return; }
      /**
       * 2026-11-11 竹内さん「許可済みになっているはず」:
       *   `active: true, currentWindow: true` は**サイドパネルが前面の時**に別の窓を指す事がある
       *   → ① まず今の窓のアクティブなタブ ② 無ければ**リアプロのタブ** ③ それも無ければ今のタブ
       */
      let tab = null;
      try {
        const act = await chrome.tabs.query({ active: true, currentWindow: true });
        tab = act && act[0] ? act[0] : null;
      } catch (_) { tab = null; }
      if (!tab) {
        try {
          const rp = (await chrome.tabs.query({})).filter(function (t) {
            return t.url && /realnetpro\.com|itandibb\.com|reins\.jp/.test(t.url);
          });
          tab = rp.length ? rp[0] : null;
        } catch (_) { tab = null; }
      }
      if (!tab || !tab.windowId) { fail("no_tab"); return; }
      /**
       * 2026-11-14 竹内さん「一番直近で録画したのから動き方学ぶ。連続して画像をみたら
       *   アニメーションのように動き理解できるので、それで押したところ学ぶ」
       *
       *   ⚠ **run_id が毎回変わっていて、連続画像になっていなかった**（実測・決定的）:
       *     20:06:06 run=mwgaus2e / 20:06:06 run=mwgau995 / 20:06:07 run=mwgau1of …
       *     → 1秒ごとに別のまとまり。1まとまり＝1枚だけ。**25個あって全部1枚**だった。
       *     だから「連続して見る」ができず、押した所も学べない。
       *
       *   原因: `_shotLastAt`（最後に撮った時刻）を**撮影が始まる前**に更新していたため、
       *     押すたびに来る撮影要求（同時に複数走る）が**それぞれ「10分あいた」と判断**していた。
       *     ⚠ さらに `_shotRun` は Service Worker が休むと消える（変数なので）。
       *
       *   → ① まとまりの印を **chrome.storage.local に保存**する（SWが休んでも続く）
       *     ② 「10分あいたら新しいまとまり」の判定は**保存した最後の撮影時刻**で行う
       *     ③ 同時に走っても**同じまとまり**になる（判定と保存を1か所で行う）
       *     ④ 検索を始めたら（axlx-rec-start 等）**明示的に新しいまとまり**にする
       */
      _shotRun = await _shotRunFor(t0);
      _shotSeq++;
      _shotLastAt = t0;
      try { await chrome.storage.local.set({ axlx_shot_last_at: t0, axlx_shot_run: _shotRun }); } catch (_) {}

      let dataUrl = null;
      /**
       * 2026-11-14 竹内さん「ここちゃんと学習できるように。弱い部分を統括判断して改善できるよう」
       *
       *   ⚠ 実測: **100枚の写真が全部同じ画像**だった（1分47秒の間、画面が一度も変わらない＝おかしい）。
       *     写真を見ると**リアプロではなく別のタブ**が写っていた。
       *     `captureVisibleTab(windowId)` は**その窓の「今アクティブなタブ」**を撮るので、
       *     リアプロがアクティブでないと**別のタブが撮れる**（＝学習に使えない写真が貯まる）。
       *
       *   旧は「**失敗した時だけ**」タブをアクティブにして撮り直していた。
       *   ⚠ 失敗しないので、**別のタブのまま撮れ続けていた**（誰も気づけない）。
       *   → **最初から**「リアプロのタブをアクティブにして撮り、**すぐ元に戻す**」。
       *     ⚠ 人が別のタブを見ている時間を奪わないよう、撮ったら必ず戻す。
       */
      try {
        const prev = await chrome.tabs.query({ active: true, windowId: tab.windowId }).catch(function () { return []; });
        const prevId = prev && prev[0] ? prev[0].id : null;
        const wasActive = (prevId === tab.id);
        // ★ 2.8.295 邪魔しない窓の間はタブ・窓を切り替えて撮らない（並べ替えの乗せ・リセットの読み直しを割らない）
        if (!wasActive && _quietNow()) {
          _quietDefer("shot_tab_switch", "");
          fail("quiet_window");
          return;
        }
        if (!wasActive) {
          try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (_) {}
          try { await chrome.tabs.update(tab.id, { active: true }); } catch (_) {}
          await new Promise(function (r) { setTimeout(r, 320); });
        }
        /**
         * 2026-11-14 竹内さん「1から順に進めていく」→ **実測で判明（写真から学べない一番の原因）**:
         *   ⚠ 写真の**中央に拡張自身の小窓**が写っていて、AI はそれを読んでいた（実測で確定）:
         *     実物: ピンポイント / 広げて検索 / リアプロで自動検索 / レインズでも探す / 全条件をコピー
         *     誤読: ビジポイント / 近い順で検索 / リアプロで看護師募集 / Banch何度も利用 / 全自動キーコピー
         *   ⚠ プロンプトで「小窓は読まない」と指示しても直らない（小窓が後ろの欄を**覆っている**）。
         *   → 撮った写真の小窓の所を灰色で塗る（2.8.141〜。画面は変えない＝点滅させない）。
         */
        const _mask = await _shotMaskInfo(tab.id);
        try {
          dataUrl = await _capturePaced(tab.windowId);
          if (dataUrl && _mask) dataUrl = await _maskShot(dataUrl, _mask);
        } finally {
          if (!wasActive && prevId != null) {
            try { await chrome.tabs.update(prevId, { active: true }); } catch (_) {}
          }
        }
      } catch (e) {        /**
         * 2026-11-11 竹内さん「写真撮ってるかな？」→ 0枚のまま。
         *   `captureVisibleTab` は**その窓のアクティブなタブ**しか撮れない。小窓を開いていると失敗する。
         *   → 一度そのタブをアクティブにして撮り、**すぐ元に戻す**（人の操作を邪魔しない）。
         */
        if (_quietNow()) {
          _quietDefer("shot_retry_focus", String((e && e.message) || e).slice(0, 30));
          fail("capture_error: " + String((e && e.message) || e) + " / retry: quiet_window");
          return;
        }
        try {
          /**
           * 2026-11-12 竹内さん「くれさん通常モードで検索したけどちゃんと画面録画はできるようになっているかな」:
           *   `captureVisibleTab` は**その窓が前に出ている（focused）**事も要る。
           *   拡張の小窓（ポップアップの別窓）を開いていると本体の窓が後ろに下がり、毎回失敗する。
           *   → 撮る前に**窓を前に出す**（人が見ている前提の軽い操作・タブは元に戻す）。
           */
          try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (_) {}
          const prev = await chrome.tabs.query({ active: true, windowId: tab.windowId }).catch(function () { return []; });
          const prevId = prev && prev[0] ? prev[0].id : null;
          await chrome.tabs.update(tab.id, { active: true });
          await new Promise(function (r) { setTimeout(r, 320); });   // 描画が変わるのを待つ（少し長め）
          // 1つ目の経路と同じく、撮った写真の小窓の所を塗る（画面は変えない）
          const _mask2 = await _shotMaskInfo(tab.id);
          dataUrl = await _capturePaced(tab.windowId);
          if (dataUrl && _mask2) dataUrl = await _maskShot(dataUrl, _mask2);
          if (prevId != null && prevId !== tab.id) {
            try { await chrome.tabs.update(prevId, { active: true }); } catch (_) {}
          }
        } catch (e2) {
          fail("capture_error: " + String((e && e.message) || e) + " / retry: " + String((e2 && e2.message) || e2));
          return;
        }
      }
      if (!dataUrl) { fail("no_image"); return; }

      /**
       * 2026-11-14 竹内さん「足りていない部分や弱い部分はきょうかするようにする」:
       *   ⚠ **同じ画像が延々と撮れている**事に誰も気づけなかった（実測100枚が同一）。
       *   → 撮った直後に**直前の写真と同じか**を見て、続いた枚数を数える。
       *     ⚠ 比べるのは**長さと先頭200文字**だけ（軽い・中身を読まない）。
       *     ⚠ `same_run` が大きい＝「画面が変わっていない」＝止まっている／別のタブを撮っている疑い。
       */
      try {
        var _sigNow = String(dataUrl.length) + ":" + String(dataUrl.slice(0, 200));
        if (window.__axLastShotSig && window.__axLastShotSig === _sigNow) {
          _shotSameRun = (_shotSameRun || 0) + 1;
        } else {
          _shotSameRun = 0;
          window.__axLastShotSig = _sigNow;
        }
      } catch (_) {}

      /**
       * 2026-11-11 竹内さん「まだ写真クラウドにおくれていないのか」:
       *   ⚠ フルHD画面のJPEG（quality 55）は **3MB を超える**ことがある。
       *     サーバーは 3MB 超の写真を**黙って捨てていた**（エラーも出さない）＝「送ったのに届かない」。
       *   → 送る前に**縮める**（長辺 1280px・JPEG 45%）。1枚あたり 200〜400KB になり確実に通る。
       */
      /**
       * 2026-11-11 竹内さん「画像もっと容量落としても大丈夫」:
       *   長辺 **800px・JPEG 32%**（40〜90KB 目安）。物件名・賃料・ボタンの位置は読める。
       *   1検索で 30〜80枚たまるので、1枚を小さくするのが効く。
       */
      let shotForUpload = dataUrl;
      let shotW = 0, shotH = 0;
      /**
       * 2026-11-15 竹内さん「録画のサイズ読めるサイズにする」:
       *   ⚠ 旧は **480px に縮めてから** 左34%を切り出すので、欄がある左側は実質 **163px** だった
       *     （拡大しても情報は戻らない）。
       *   → **等倍のまま送る**（縮めない）。画面が `SHOT_MAX_SIDE` を超える時だけ縮める。
       *     実測: 1280x650 の画面で 40KB 前後／q70。
       */
      const _big = _shouldShotBig(msg);
      try {
        const cap = _big ? SHOT_BIG_SIDE : SHOT_MAX_SIDE;
        const q = _big ? SHOT_BIG_Q : SHOT_SEND_Q;
        const shrunk = await _shrinkShot(dataUrl, cap, q);
        if (shrunk && shrunk.dataUrl) { shotForUpload = shrunk.dataUrl; shotW = shrunk.w; shotH = shrunk.h; }
      } catch (e) {
        console.warn("[human-shot] 縮められませんでした（元の大きさで送ります）:", (e && e.message) || e);
      }
      const shotBytes = Math.round(String(shotForUpload).length * 3 / 4);
      console.log("[human-shot] 撮りました: 元 " + Math.round(dataUrl.length * 3 / 4 / 1024) + "KB → 送る物 " + Math.round(shotBytes / 1024) + "KB（" + shotW + "x" + shotH + "）" + (_big ? "・大きく撮る（小窓/プルダウン）" : ""));

      // 名前を「まとまり＋連番」にする（並べ替えると操作の流れになる）
      const key = "shot_" + _shotRun + "_" + String(_shotSeq).padStart(4, "0");
      const meta = {
        at: t0, seq: _shotSeq, run_id: _shotRun,
        site: msg.site || null,
        kind: typeof msg.kind === "string" ? msg.kind.slice(0, 20) : null, // 何の操作の直後か（click/change/key/scroll）
        what: typeof msg.what === "string" ? msg.what.slice(0, 40) : null, // どの欄か
        x: typeof msg.x === "number" ? Math.round(msg.x) : null,           // 押した所（画面の座標）
        y: typeof msg.y === "number" ? Math.round(msg.y) : null,
        url: String(tab.url || "").slice(0, 300),
        /**
         * 2026-11-13 竹内さん「ほかに抜けている箇所はあるのか」:
         *   どのタブを撮ったか。写真と一緒に**その場の動きの癖**を送るために使う。
         */
        tab_id: typeof tab.id === "number" ? tab.id : null,
        /**
         * 2026-11-14 竹内さん「３にする」:
         *   この写真を**大きく撮ったか**を残す（後から「大きく撮れているか」を確かめられる）。
         */
        big: !!_big,
        opened: String(msg.opened || "").slice(0, 12) || null,
      };
      /**
       * 2026-11-12 竹内さん「いまちゃんとろくがされてたかな？」→ **保存0枚・失敗6回・ResourceExceeded**。
       *
       * ⚠ 本当の原因: Chrome の `storage.local` は **10MB まで**（`unlimitedStorage` 無し）。
       *   旧はここに **縮小前のフルサイズ画像（dataUrl・1枚 2〜3MB）** を入れていた。
       *   → 3〜4枚で 10MB を超え、**それ以降の保存が全部 `ResourceExceeded` で失敗**（＝1枚も保存されない）。
       *   ⚠ Cloud（Storage）には上げていたが、ここの `set` が先に例外になって
       *     送信まで届かない事もあった（`await chrome.storage.local.set(o)` の後ろで送っている）。
       *
       * → **画像は Chrome の中に貯めない**。Cloud に上げて、Chrome には**小さな目印だけ**残す。
       *   上げられなかった時だけ、**縮小した画像（40〜90KB）** を残す（無いよりまし・上限は下で掃除）。
       */
      const uploadOn = msg.upload !== false;
      const up = uploadOn ? _sendShotNow({
        data_url: shotForUpload, site: msg.site || null, what: msg.what || null,
        shot_w: shotW, shot_h: shotH,
        kind: msg.kind || null, x: msg.x, y: msg.y,
        // 2026-11-14 竹内さん「通常と自動のところで自動で強化必要な部分強化する」:
        //   ⚠ 旧は `mode: null` 固定だったので、どのモードの写真か分からなかった（DBのmodeが空）。
        //   → 今のモードを入れる（normal / staff / aix / brain…）。
        mode: await _modeLabelNow(), run_id: _shotRun, seq: _shotSeq,
        /**
         * 2026-11-14 竹内さん「ここちゃんと学習できるように」:
         *   ⚠ **同じ画像が延々と撮れている**事に誰も気づけなかった（実測100枚が同一）。
         *   → 直前の写真と同じなら `same_run` に**何枚続いたか**を入れて送る。
         *     統括が「画面が変わっていない＝止まっている／別のタブを撮っている」を判断できる。
         *   ⚠ 比べるのは**長さと先頭200文字**だけ（軽い・中身を読まない・個人情報を扱わない）。
         */
        same_run: (function () { try { return _shotSameRun || 0; } catch (_) { return 0; } })(),
        // 2026-11-13 竹内さん「写真から学習する」: この写真の直前までの操作の並び
        // ★ 2026-11-17: クリック撮影経路でも cs 欠落を埋める（録画→改善土台）
        ops: (function () {
          var raw = Array.isArray(msg.ops) ? msg.ops : null;
          if (!raw) return null;
          try {
            return raw.map(function (o) {
              if (!o || typeof o !== "object" || o.cs) return o;
              var w = String(o.w || ""), f = String(o.f || "");
              if (/checkbox|radio|button|select|link|label|click/.test(w)
                || /one_city|one_station|one_line|city_code|station|route|go_search|room_layout|絞り込み|検索/.test(f)) {
                return Object.assign({}, o, { cs: "pointer" });
              }
              return o;
            });
          } catch (_) { return raw; }
        })(),
        // 2026-11-13: どのタブか（その場の動きの癖を一緒に送るため）
        tab_id: typeof tab.id === "number" ? tab.id : null,
      }) : null;

      let ur = null;
      if (up) {
        if (msg.wait_upload) {
          try { ur = await up; } catch (e) { ur = { ok: false, error: String((e && e.message) || e) }; }
        } else {
          // 待たない時も、失敗したら小さく残す（あとで見られるように）
          up.then(function (r) { if (!r || !r.ok) _keepShotLocal(key, meta, shotForUpload); return r; })
            .catch(function (e) { void e; _keepShotLocal(key, meta, shotForUpload); });
        }
      }
      // Cloud に上がった（or 送らない設定）＝Chrome には**目印だけ**。上がらなかった時は縮小画像を残す
      if (!msg.wait_upload) {
        if (!uploadOn) await _keepShotLocal(key, meta, shotForUpload);
        else { /* 送信の結果で決める（上の then の中） */ }
      } else if (!(ur && ur.ok)) {
        await _keepShotLocal(key, meta, shotForUpload);
      } else {
        await _keepShotMeta(key, meta);
      }

      // 古い物から消す（全体の上限）。画像を持つ物は少なめに残す（容量を守る）。★ 2.8.378: 10枚に1回か30秒に1回
      await _trimShotsSoon();
      sendResponse({ ok: true, shot_key: key, run_id: _shotRun, seq: _shotSeq, upload: ur || null, ms: Date.now() - t0 });
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e), ms: Date.now() - t0 });
    }
  })();
}

if (msg.type === "axlx-human-shot") {
  _takeShot(msg, function (r) { try { sendResponse(r); } catch (_) {} });
  return true;
}

/**
 * 2026-11-13 竹内さん「つなぐ」（学んだ押す順番を自動モードに繋ぐ）:
 *   学習担当のブレインが毎晩まとめた「束」を取りに行き、**押す順番（next）と押す場所（points）**だけを
 *   chrome.storage.local に置く（ページ側 page-script が読む）。
 *
 *   ⚠ 取るのは**1日1回まで**（起動時と、前回から24時間たった時）。サーバーを叩きすぎない。
 *   ⚠ 失敗しても何もしない（今まで通りの動き・学習は「あれば使う」）。
 */
/**
 * 2026-11-13 竹内さん「ほかにちゃんと学習の面とかで連携できていない部分などあるか」:
 *   ⚠ 旧は `next`（押す順番）と `points`（押す場所）**だけ**を storage に置いていた。
 *     サーバーは `motion`（速さ・曲がり）・`gaps`（操作の間）・`weak`（次に学ぶ事）・
 *     `site_flow`（サイトごとの手順）まで計算して返しているのに、**拡張が捨てていた**
 *     （＝サーバーで学んだ事が現場に届いていない）。
 *   → 使える物も一緒に置く。ページ側は「あれば使う」（無ければ今まで通り）。
 */
/**
 * ★ 2.8.378 ② 竹内さん「拡張ツールかなりおもい」: 旧 axlx_learn_by_site（両サイトの束を丸ごと・数MB）は「束が手元にあるか」を見るだけだったのに、
 *   版を見るたびにこの表で丸ごと読み出していた。小さな印 axlx_learn_sites_have（{ site: 版 }）に替えた（丸ごとは書かない・前の分は消す）。
 */
var _LEARN_KEYS = ["axlx_learn_next", "axlx_learn_points", "axlx_learn_at", "axlx_learn_ver", "axlx_learn_sites_have", "axlx_learn_body_sig"];
/** 束の中身の印（長さ＋FNV-1a）。版の文字が同じでも中身が違えば別の印（取り直しの理由が「solid 増」等の時） */
function _learnBodySig(b) {
  try {
    var s = JSON.stringify(b || null);
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return s.length + ":" + h.toString(16);
  } catch (_) { return ""; }
}
/**
 * 2026-11-14 竹内さん「学習して改善したら自動モード強化されるように」:
 *   ⚠ 旧は**24時間に1回**しか取りに行かなかったので、学習しても**最大24時間反映されなかった**
 *     （「改善したのに自動モードが変わらない」の一因）。
 *   → ① **起動時と定期的**に軽く見に行く（`?touch=0` で「版」だけ確認・重くない）
 *     ② **学習の版（generated_at）が変わっていたら**すぐ取り直す
 *     ③ 版が同じなら何もしない（サーバーも拡張も無駄に動かない）
 *
 * 2026-11-14 竹内さん「最新の学びが反映されるようになっているのか」:
 *   ⚠ 旧は `_LEARN_CHECK_MS = 1時間` で、しかも **「前回取り込んでから1時間」経つまで版の確認すらしない**
 *     （`if (!force && last && Date.now() - last < _LEARN_CHECK_MS) return skipped`）。
 *     つまり **学んだ直後は最大1時間、新しい学びが自動検索に入らない**。
 *     実測でも「束は 6分前なのに、拡張はまだ前の版を持っている」状態だった。
 *   → 版の確認は **5分ごと**にする（`?touch=0` は軽い＝束を作り直さないので安全）。
 *     ⚠ 束の取り直し（重い方）は版が変わった時だけなので、5分ごとでも通信は増えない。
 */
var _LEARN_CHECK_MS = 5 * 60 * 1000;   // 版を見に行く間隔（5分。軽い確認だけ）
/** 自動モード中は短く見る（改善がすぐ届く・2026-11-15 ボトルネック改善） */
var _LEARN_CHECK_AUTO_MS = 60 * 1000;
/**
 * ★ 2026-11-15 竹内さん「学習の束の取り直しが重なって、DB が止まった件（急ぎ）」
 *
 *   ⚠ 実際に起きた事（実測・サーバーの記録）:
 *     01:40:30〜01:41:30 UTC（JST 10:40〜10:41）に、拡張から
 *     `GET /api/human-learn-profile` が**約1秒で約130回**重なって届いた（同じ事務所の端末から）。
 *     サーバーは1回ごとに束（1行 約40KB）を読み、同じ1行に読んだ印を書いていたため DB の手が埋まり、
 *     **約1分後に DB 全体が約1分半止まった**（1行読むだけの処理まで15秒）。
 *     ＝ 下書き・AIX・画面の読み込みが時間切れ。
 *
 *   ⚠ 原因（拡張の側）:
 *     ① `_refreshLearnedBundle` が**同時に何本も走れた**（起動・タブ読み込み・5分ごと・サイト切替が重なる）
 *     ② 失敗しても**すぐ次の呼び出しが来た**（間を空けていなかった）
 *     ③ 起動時に**全端末が同じ瞬間**に取りに行った（ずらしが無い）
 *     ④ 版が同じでも **scope ごとの取り直し（realpro / itandi / 全体）**をしていた
 *        → 1回の `?touch=0` で足りるのに、**3回の重い取得**が発生
 *
 *   → 下の4つで直す（サーバー側の対策と重ねて、呼ばない側でも守る）。
 */
var _learnInflight = null;       // 実行中の1本（これがあれば新しい実行はせず、この結果を待つ）
var _learnFailCount = 0;         // 続けて失敗した回数（間隔を延ばすのに使う）
var _learnNextTryAt = 0;         // 次に試してよい時刻（失敗の後はここまで待つ）
/**
 * ★ 2.8.310: 版の確認（touch=0）を最後に「同じ版・取り直し無し」で済ませた時刻（メモリのみ・SW 再起動で 0）。
 *   実測: 2.8.309 まで `_checkMs` は計算されるだけで**使われて**おらず、タスク切替のたびに版の確認が走っていた。
 *   → 確認間隔（自動中 60 秒・通常 5 分）の内は版の確認を飛ばす。版が変わっても次の確認（最大 60 秒〜5 分後）まで待つ。
 *     強制の経路（popup を開く・起動・needs_auto）は TTL を見ない＝すぐ確かめる。
 */
var _headCheckAt = 0;
var _headCheckAtBySite = { realpro: 0, itandi: 0 };
var _pendingRefreshTargetSite = null;
function _normLearnSite(s) {
  var v = String(s || "").toLowerCase();
  if (v === "itandi" || /itandibb/.test(v)) return "itandi";
  if (v === "realpro" || v === "realnetpro" || /realnetpro/.test(v)) return "realpro";
  return "";
}
/** 失敗した後の間: 1分 → 5分 → 15分（それ以上は15分のまま） */
function _learnBackoffMs(n) {
  if (n <= 0) return 0;
  if (n === 1) return 60 * 1000;
  if (n === 2) return 5 * 60 * 1000;
  return 15 * 60 * 1000;
}
/** 起動・タブ読み込みの時にずらす（端末ごとにばらばら・0〜30秒） */
function _learnStartJitterMs() {
  return Math.floor(Math.random() * 30000);
}

/**
 * 同時に1本だけ。実行中なら**新しく呼ばずに、実行中の結果を待って使う**。
 *   ⚠ `force` が来ても、実行中なら**その結果でよい**（同じ束を取りに行くだけなので）。
 *     ただし**サイトが違う**時（`force` かつ実行中の物と違う）は、終わってから1回だけ走らせる。
 *
 *   ⚠ 成否の後始末（間隔を延ばす・戻す）は**ここで1か所**でやる。
 *     `_refreshLearnedBundle` の中に散らすと、早期 return のどれかで記録し忘れて静かに壊れる。
 */
function _refreshLearnedBundleQueued(force, targetSite, _noChain) {
  if (typeof targetSite === "boolean") {
    _noChain = targetSite;
    targetSite = null;
  }
  var normSite = _normLearnSite(targetSite);
  if (_learnInflight) {
    /**
     * ★ 2026-11-19 タクヤ audit #1513（screen=0 のまま自動開始）:
     *   強制の取り直しが、実行中の通常確認（版が同じで何もしない）に吸収されて終わっていた。
     *   → 実行中の結果が「何もしなかった」なら、終わった後に1回だけ強制で取り直す（backoff 中は待つ）。
     */
    if (force && !_noChain) {
      return _learnInflight.then(function (r) {
        if (r && r.skipped && r.skipped !== "backoff") return _refreshLearnedBundleQueued(true, normSite || null, true);
        return r;
      });
    }
    // 実行中 → そのまま待つ（重ねて呼ばない）
    return _learnInflight;
  }
  _pendingRefreshTargetSite = normSite || null;
  var p = _refreshLearnedBundle(force).then(function (r) {
    _learnInflight = null;
    /**
     * 失敗したら間隔を延ばす（1分 → 5分 → 15分）。
     *   ⚠ `skipped` は失敗ではない（版が同じ・間隔内・backoff 中）＝**失敗回数を戻す**。
     *     「何もしなかった」を失敗に数えると、正常な時まで間隔が延びて学びが届かなくなる。
     */
    var hardFail = !r || r.ok === false;
    if (hardFail) {
      _learnFailCount = Math.min(9, (_learnFailCount || 0) + 1);
      _learnNextTryAt = Date.now() + _learnBackoffMs(_learnFailCount);
      console.warn("[learn] 取り直しに失敗（" + _learnFailCount + "回目）→ " + Math.round(_learnBackoffMs(_learnFailCount) / 1000) + "秒あけます");
    } else {
      _learnFailCount = 0;
      _learnNextTryAt = 0;
    }
    return r;
  }).catch(function (e) {
    _learnInflight = null;
    _learnFailCount = Math.min(9, (_learnFailCount || 0) + 1);
    _learnNextTryAt = Date.now() + _learnBackoffMs(_learnFailCount);
    console.warn("[learn] 取り直しで例外（" + _learnFailCount + "回目）→ 間隔をあけます:", (e && e.message) || e);
    return { ok: false, error: String((e && e.message) || e) };
  });
  _learnInflight = p;
  return p;
}

/**
 * ★ 2026-11-18: autofill（手動・一括・webapp）の直前に学習束を版確認／必要なら取り直す。
 *   ポップアップを開かない経路でも content script が storage 経由で最新束を使えるようにする。
 */
async function _learnRefreshForAutofill(targetSite) {
  try {
    var st = await chrome.storage.local.get([
      "axlx_learn_needs_auto",
      "axlx_learn_needs_auto__realpro",
      "axlx_learn_needs_auto__itandi",
      "axlx_learn_screen",
      "axlx_learn_screen__realpro",
      "axlx_learn_screen__itandi",
      "axlx_learn_ver",
      "axlx_learn_ver__realpro",
      "axlx_learn_ver__itandi",
      "axlx_learn_link",
      "axlx_learn_link__realpro",
      "axlx_learn_link__itandi",
      "axlx_learn_next",
      "axlx_learn_next__realpro",
      "axlx_learn_next__itandi",
      "axlx_learn_points",
      "axlx_learn_points__realpro",
      "axlx_learn_points__itandi",
      "axlx_learn_playbook",
      "axlx_learn_for_site",
      "axlx_learn_playbook__realpro",
      "axlx_learn_playbook__itandi",
      "axlx_learn_after_update",
    ]);
    var _afSite = _normLearnSite(targetSite) || _normLearnSite(st && st.axlx_learn_for_site) || "";
    if (!_normLearnSite(targetSite)) {
      try {
        var _tabsAf = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        var _uAf = String((_tabsAf && _tabsAf[0] && _tabsAf[0].url) || "");
        if (/itandibb\.com/.test(_uAf)) _afSite = "itandi";
        else if (/realnetpro\.com/.test(_uAf)) _afSite = "realpro";
      } catch (_) {}
    }
    var G = self.AxlxLearnRefreshGate;
    var _stForGate = (G && G.projectLearnStorageForSite && _afSite)
      ? G.projectLearnStorageForSite(st || {}, _afSite)
      : Object.assign({}, st || {});
    if (!_stForGate.axlx_learn_playbook && _afSite && st && st["axlx_learn_playbook__" + _afSite]) {
      _stForGate.axlx_learn_playbook = st["axlx_learn_playbook__" + _afSite];
    }
    /**
     * ★ 2026-11-22 2.8.183: 手順書欠落・更新直後も force（画面位置だけ揃って古い手順書のまま押し始めない）。
     */
    var _gate = (G && G.shouldForceLearnRefresh)
      ? G.shouldForceLearnRefresh(_stForGate, { site: _afSite || undefined })
      : { force: !!(_stForGate.axlx_learn_needs_auto || !_stForGate.axlx_learn_ver), reason: "fallback" };
    try {
      if (_gate.force) console.log("[learn] autofill前の取込(" + (_afSite || "?") + ") force=" + _gate.reason);
    } catch (_) {}
    return await _refreshLearnedBundleQueued(!!_gate.force, _afSite || null);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

async function _refreshLearnedBundle(force) {
  try {
    /**
     * ④ 失敗の後は間を空ける（1分 → 5分 → 15分）。
     *   ⚠ 旧は失敗しても次の呼び出しがすぐ来た（5分ごと・サイト切替・起動）。
     *     サーバーが重い時ほど**追い打ち**になっていた。
     */
    if (Date.now() < _learnNextTryAt) {
      return { ok: true, skipped: "backoff", retry_in_ms: _learnNextTryAt - Date.now() };
    }
    var st = await chrome.storage.local.get(_LEARN_KEYS.concat([
      "axlx_learn_link",
      "axlx_learn_link__realpro",
      "axlx_learn_link__itandi",
      "axlx_learn_needs_auto",
      "axlx_learn_needs_auto__realpro",
      "axlx_learn_needs_auto__itandi",
      "axlx_learn_auto_linked__realpro",
      "axlx_learn_auto_linked__itandi",
      "axlx_learn_screen",
      "axlx_learn_screen__realpro",
      "axlx_learn_screen__itandi",
      "axlx_learn_next__realpro",
      "axlx_learn_next__itandi",
      "axlx_learn_points__realpro",
      "axlx_learn_points__itandi",
      "axlx_learn_playbook",
      "axlx_learn_for_site",
      "axlx_learn_ver__realpro",
      "axlx_learn_ver__itandi",
      "axlx_learn_playbook__realpro",
      "axlx_learn_playbook__itandi",
      "axlx_learn_empty_refetch_at",
      "axlx_learn_empty_refetch_at__realpro",
      "axlx_learn_empty_refetch_at__itandi",
      "axlx_learn_other_head_at__realpro",
      "axlx_learn_other_head_at__itandi",
    ]));
    // 呼び出し元のサイト指定があればそれを最優先（裏タブ作業中の別サイト誤判定を防ぐ）
    var explicitSite = _normLearnSite(_pendingRefreshTargetSite);
    _pendingRefreshTargetSite = null;
    var curSite = explicitSite || _normLearnSite(st && st.axlx_learn_for_site) || "realpro";
    if (!explicitSite) {
      try {
        var tabsEarly = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        var uEarly = String((tabsEarly && tabsEarly[0] && tabsEarly[0].url) || "");
        if (/itandibb\.com/.test(uEarly)) curSite = "itandi";
        else if (/realnetpro\.com/.test(uEarly)) curSite = "realpro";
      } catch (_) {}
    }
    var _siteSwitched = !!(st && st.axlx_learn_for_site && st.axlx_learn_for_site !== curSite);
    var _G = self.AxlxLearnRefreshGate;
    var _curView = (_G && _G.projectLearnStorageForSite) ? _G.projectLearnStorageForSite(st, curSite) : st;
    var last = Number(st && st.axlx_learn_at) || 0;
    var lastVer = String((st && st["axlx_learn_ver__" + curSite]) || (!_siteSwitched && st && st.axlx_learn_ver) || "");
    var _headHintBySite = { realpro: null, itandi: null };
    /**
     * 強制でない時: 1時間たっていなければ「版だけ」確かめる（軽い）。
     *   ・版が変わっていなければ何もしない
     *   ・版が変わっていたら取り直す（＝学習が進んだ瞬間に反映される）
     */
    /**
     * ★ 2026-11-15「新しくなったら新しくしたのもちゃんと把握」:
     *   自動モード中は確認間隔を短くする（改善がすぐ版チェックに乗る）。
     */
    var _checkMs = _LEARN_CHECK_MS;
    try {
      if (_autoModeOn || _autoModeChosen) _checkMs = _LEARN_CHECK_AUTO_MS;
    } catch (_) {}
    /**
     * ★ 2026-11-16 連携ボトルネック除去（read_count=0が続く／新束が届かない）:
     *   旧は「前回取込から5分未満」だと **版確認すらせず return** していた。
     *   → photo_learn で束が新しくなっても、通常モードでは最大5分気づかない。
     *   → **版確認（touch=0）は毎回やる**。版が同じかつ新鮮な時だけ取得をスキップ。
     */
    _headCheckAt = Number(_headCheckAtBySite[curSite]) || 0;
    if (!force) {
      try {
        // ★ 2.8.310: 確認間隔の内は版を見に行かない（サイト切替時はスキップせず反映）
        var _headAge = Date.now() - _headCheckAt;
        if (!_siteSwitched && _headCheckAt > 0 && _headAge < _checkMs) {
          return { ok: true, skipped: "head_recent", head_age_ms: _headAge, site: curSite };
        }
        var head = await _timedFetch("learn_head", SUMORA_BATCH_API + "/api/human-learn-profile?touch=0&scope=" + encodeURIComponent(curSite), { cache: "no-store", signal: AbortSignal.timeout(25000) });
        if (head.ok) {
          var hj = await head.json();
          _headHintBySite[curSite] = hj;
          var hv = String((hj && hj.generated_at) || "");
          var _serverRead = (hj && typeof hj.read_count === "number") ? hj.read_count : 0;
          var _serverSolid = (hj && typeof hj.screen_solid === "number") ? hj.screen_solid : null;
          var _needsAuto = !!(hj && hj.needs_auto);
          /** ★ 2026-11-23: 手順書決まり版（サイト別手順書を参照・ローカル空の時も stale 検知） */
          var _serverRulesV = (hj && hj.playbook_rules_v != null) ? String(hj.playbook_rules_v) : "";
          var _localRulesV = "";
          try {
            var _lpb = (_curView && _curView.axlx_learn_playbook) || (st && st["axlx_learn_playbook__" + curSite]) || (st && !_siteSwitched ? st.axlx_learn_playbook : null);
            if (_lpb && typeof _lpb === "object") _localRulesV = String(_lpb.rules_v || "");
          } catch (_) {}
          try {
            var _extV = chrome.runtime.getManifest().version;
            var _srvUp = (hj && hj.server_rules_up_to) ? String(hj.server_rules_up_to) : "";
            var _pbUp = (hj && hj.playbook_rules_up_to) ? String(hj.playbook_rules_up_to) : "";
            var _srvBehind = !_srvUp || _cmpExtVer(_srvUp, _extV) < 0;
            var _pbBehind = !_pbUp || _cmpExtVer(_pbUp, _extV) < 0;
            var _extBehind = !!_srvUp && _cmpExtVer(_extV, _srvUp) < 0;
            if (_extBehind) { try { console.warn("[learn] ⚠ 拡張が古い（ext=" + _extV + " 本番の最新=" + _srvUp + "）→ git pull のあと chrome://extensions で再読み込み"); } catch (_) {} }
            await chrome.storage.local.set({ axlx_server_state: {
              behind: !!(_srvBehind || _pbBehind), server_behind: !!_srvBehind, playbook_behind: !!_pbBehind,
              server_up_to: _srvUp || null, playbook_up_to: _pbUp || null, ext: _extV, ext_behind: !!_extBehind, site: curSite, at: Date.now(),
            } });
            if (_srvBehind) { try { console.warn("[learn] ⚠ 本番のコードが古い（server=" + (_srvUp || "版なし") + " ext=" + _extV + "）→ 手順書は作り直しのたび古い版へ戻る。デプロイが必要"); } catch (_) {} }
            else if (_pbBehind) { try { console.warn("[learn] ⚠ 手順書が古い版で作られている（手順書=" + (_pbUp || "版なし") + " ext=" + _extV + "）→ attach-playbook が必要"); } catch (_) {} }
          } catch (_) {}
          var _rulesStale = !!(_serverRulesV && _serverRulesV !== _localRulesV);
          if (_rulesStale) {
            try { console.log("[learn] 手順書の決まり版が違う（" + curSite + " 手元" + _localRulesV.slice(0, 8) + "→サーバ" + _serverRulesV.slice(0, 8) + "）→取り直します"); } catch (_) {}
          }
          // ★ 2.8.310: 同じ版で取り直しも要らないと確かめた時だけ、次の確認までの時計を進める（サイト別＋互換変数）
          if (!_rulesStale && hv && hv === lastVer) {
            _headCheckAt = Date.now();
            _headCheckAtBySite[curSite] = _headCheckAt;
          }
          var _localSolid = null;
          try {
            var _lnk0 = _curView && _curView.axlx_learn_link;
            if (_lnk0 && typeof _lnk0.screen_solid === "number") _localSolid = _lnk0.screen_solid;
          } catch (_) {}
          if (!_rulesStale && hv && hv === lastVer) {
            var _localScreenN = 0;
            try {
              var _scr0 = _curView && _curView.axlx_learn_screen;
              if (_scr0 && typeof _scr0 === "object") _localScreenN = Object.keys(_scr0).length;
            } catch (_) {}
            var _emptyRefetchKey = "axlx_learn_empty_refetch_at__" + curSite;
            var _emptyRefetchAt = Number((st && st[_emptyRefetchKey]) || (st && st.axlx_learn_empty_refetch_at)) || 0;
            if (_serverRead <= 0) {
              try { console.log("[learn] 版同じだが未読(" + curSite + " read_count=0)→取り直して印を付けます"); } catch (_) {}
            } else if (_serverSolid != null && _localSolid != null && _serverSolid > _localSolid) {
              try { console.log("[learn] 版同じだが solid 増（" + curSite + " 手元" + _localSolid + "→サーバ" + _serverSolid + "）→取り直します"); } catch (_) {}
            } else if ((_localSolid === 0 || _localSolid == null || _localScreenN === 0) && _serverSolid != null && _serverSolid > 0) {
              try { console.log("[learn] 版同じだが手元screen空/solid0（" + curSite + " サーバ solid=" + _serverSolid + "）→取り直します"); } catch (_) {}
            } else if (_localScreenN === 0 && Date.now() - _emptyRefetchAt > 10 * 60 * 1000) {
              try { console.log("[learn] 版同じだが手元screen空（" + curSite + " サーバ solid 不明）→取り直します"); } catch (_) {}
              try {
                var _erPatch = { axlx_learn_empty_refetch_at: Date.now() };
                _erPatch[_emptyRefetchKey] = Date.now();
                await chrome.storage.local.set(_erPatch);
              } catch (_) {}
            } else {
              var _localNextN = 0;
              var _localPtsN = 0;
              try { _localNextN = Object.keys((_curView && _curView.axlx_learn_next) || {}).length; } catch (_) {}
              try { _localPtsN = Object.keys((_curView && _curView.axlx_learn_points) || {}).length; } catch (_) {}
              if (_needsAuto && (_localNextN === 0 || _localPtsN === 0 || _localScreenN === 0)) {
                try {
                  console.log("[learn] needs_autoだが手元の束が薄い（" + curSite + " next=" + _localNextN + " points=" + _localPtsN + " screen=" + _localScreenN + "）→取り直します");
                } catch (_) {}
              } else {
              // ★ 2026-11-27: 反対側サイト（curSite=realpro 時の itandi 等）の版・決まり版が古い時も抜けない
              var _otherSite = curSite === "itandi" ? "realpro" : "itandi";
              var _otherStale = false;
              try {
                var _otherAt = Number(st && st["axlx_learn_other_head_at__" + _otherSite]) || 0;
                var _otherPb = st && st["axlx_learn_playbook__" + _otherSite];
                var _otherLocalRv = (_otherPb && typeof _otherPb === "object") ? String(_otherPb.rules_v || "") : "";
                var _otherLastVer = String((st && st["axlx_learn_ver__" + _otherSite]) || "");
                if (!_otherLocalRv || (Date.now() - _otherAt) >= _checkMs) {
                  var _otherHead = await _timedFetch("learn_head", SUMORA_BATCH_API + "/api/human-learn-profile?touch=0&scope=" + encodeURIComponent(_otherSite), { cache: "no-store", signal: AbortSignal.timeout(15000) });
                  if (_otherHead && _otherHead.ok) {
                    var _ohj = await _otherHead.json();
                    _headHintBySite[_otherSite] = _ohj;
                    var _ohv = String((_ohj && _ohj.generated_at) || "");
                    var _orv = (_ohj && _ohj.playbook_rules_v != null) ? String(_ohj.playbook_rules_v) : "";
                    if ((_orv && _orv !== _otherLocalRv) || (_ohv && _ohv !== _otherLastVer)) {
                      _otherStale = true;
                      try { console.log("[learn] 反対側サイト(" + _otherSite + ")に更新あり → 両サイト取り直します"); } catch (_) {}
                    } else {
                      var _otherMark = {};
                      _otherMark["axlx_learn_other_head_at__" + _otherSite] = Date.now();
                      try { await chrome.storage.local.set(_otherMark); } catch (_) {}
                    }
                  }
                }
              } catch (_) {}
              if (_otherStale) {
                // 下の取り直しへ進む
              } else {
              try {
                var _naPatch = {
                  axlx_learn_needs_auto: _needsAuto,
                  axlx_learn_server_solid: _serverSolid,
                };
                _naPatch["axlx_learn_needs_auto__" + curSite] = _needsAuto;
                _naPatch["axlx_learn_server_solid__" + curSite] = _serverSolid;
                await chrome.storage.local.set(_naPatch);
              } catch (_) {}
              return {
                ok: true,
                skipped: "same_version",
                site: curSite,
                server_read_count: _serverRead,
                screen_solid: _serverSolid,
                needs_auto: _needsAuto,
                link: _needsAuto ? "needs_auto" : "same_version",
              };
              }
              }
            }
          }
          if (hv && !lastVer) {
            var bySiteNow = st && st.axlx_learn_sites_have;
            if (bySiteNow && typeof bySiteNow === "object" && Object.keys(bySiteNow).length && !_rulesStale) {
              var _verFirst = { axlx_learn_ver: hv };
              _verFirst["axlx_learn_ver__" + curSite] = hv;
              await chrome.storage.local.set(_verFirst);
              if (_serverRead <= 0) {
                try { console.log("[learn] 手元に束あり・サーバー未読(" + curSite + ")→取り直して印を付けます"); } catch (_) {}
              } else {
                return { ok: true, skipped: "same_version_first", site: curSite, server_read_count: _serverRead, needs_auto: _needsAuto };
              }
            }
          } else if (hv && hv !== lastVer) {
            console.log("[learn] 学習が新しくなりました（" + curSite + " " + lastVer + " → " + hv + "）→ 取り込みます");
          }
        }
      } catch (e) {
        try { console.log("[learn] 版を確かめられません（取りに行きます）:", (e && e.message) || e); } catch (_) {}
      }
    }
    var SITES = ["realpro", "itandi"];
    var perSite = {};
    var _bodySigNow = {};
    var _forceSalt = force ? ("force_" + Math.floor(Date.now() / 1000)) : "";
    for (var si = 0; si < SITES.length; si++) {
      var sc = SITES[si];
      try {
        var _scHint = _headHintBySite[sc];
        var _scUrl = (_G && _G.buildBundleFetchUrl)
          ? _G.buildBundleFetchUrl(SUMORA_BATCH_API, sc, _scHint || (_forceSalt ? { bundle_v: _forceSalt } : null))
          : (SUMORA_BATCH_API + "/api/human-learn-profile?scope=" + sc + (_forceSalt ? "&v=" + encodeURIComponent(_forceSalt) : ""));
        // ★ 2.8.378 ⑦-2: 束の本体（1〜2MB）は版の確認（learn_head）と分けて、本体を読み終えるまでの秒を残す
        var _sb = await _timedFetchJson("learn_body", _scUrl, { cache: "no-store", signal: AbortSignal.timeout(40000) });
        if (!_sb.res.ok) continue;
        var sjson = _sb.json;
        if (sjson && sjson.bundle && typeof sjson.bundle === "object") {
          perSite[sc] = sjson.bundle;
          // 読んだ回数（_server_read_count）を足す前の中身で印を取る（読むたびに印が変わらないように）
          _bodySigNow[sc] = _learnBodySig(sjson.bundle);
          try {
            if (typeof sjson.read_count === "number") perSite[sc]._server_read_count = sjson.read_count;
          } catch (_) {}
        }
      } catch (_) { /* 片方が取れなくても、もう片方は使う */ }
    }
    // 明示呼び出しでない場合だけアクティブタブで再確定（裏タブ作業のサイト上書きを防ぐ）
    if (!explicitSite) {
      try {
        var tabsNow = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        var uNow = String((tabsNow && tabsNow[0] && tabsNow[0].url) || "");
        if (/itandibb\.com/.test(uNow)) curSite = "itandi";
        else if (/realnetpro\.com/.test(uNow)) curSite = "realpro";
      } catch (_) {}
    }
    /**
     * ★ 2026-11-27 サイト横断汚染遮断:
     *   allBundle（混載束）は、対象サイトの束がまだ1件も無い（初回）時のフォールバックのみに限定する。
     *   perSite.realpro / perSite.itandi が取れている時は混載 allBundle の shots.learned / screen_flow 等で
     *   上書きしない（ITANDI 操作が all 経由で realpro へ逆流・混入するのを防ぐ）。
     */
    var allBundle = null;
    if (curSite !== "itandi" && !perSite.realpro) {
      try {
        var allUrl = SUMORA_BATCH_API + "/api/human-learn-profile" + (force ? ("?v=" + encodeURIComponent(_forceSalt)) : "");
        var _ab = await _timedFetchJson("learn_all", allUrl, { cache: "no-store", signal: AbortSignal.timeout(40000) });
        if (_ab.res.ok) {
          var allJson = _ab.json;
          if (allJson && allJson.bundle && typeof allJson.bundle === "object") {
            allBundle = allJson.bundle;
            try {
              if (typeof allJson.read_count === "number") allBundle._server_read_count = allJson.read_count;
            } catch (_) {}
          }
        }
      } catch (_) {}
    }
    var siteBundle = perSite[curSite] || null;
    var bundle = null;
    if (curSite === "itandi") {
      // ITANDI には allBundle（混載）を絶対に混ぜない
      bundle = siteBundle;
    } else {
      bundle = siteBundle || allBundle;
    }
    // perSite 台帳の補完も realpro が完全に空の初回のみ（既存 perSite.realpro は all で上書きしない）
    if (!perSite.realpro && curSite !== "itandi" && allBundle) perSite.realpro = allBundle;
    if (!bundle || typeof bundle !== "object") {
      // まだ束が無い（学習の記録が少ない・cron の前）→ 何もしない
      await chrome.storage.local.set({ axlx_learn_at: Date.now() });
      return { ok: true, empty: true };
    }
    var next = (bundle.next && typeof bundle.next === "object") ? bundle.next : {};
    var points = (bundle.points && typeof bundle.points === "object") ? bundle.points : {};
    // 2026-11-13: サーバーが計算した**動き・間・弱い所・サイトの手順**も一緒に置く（捨てない）
    var motion = (bundle.motion && typeof bundle.motion === "object") ? bundle.motion : {};
    var gaps = (bundle.gaps && typeof bundle.gaps === "object") ? bundle.gaps : {};
    var weak = Array.isArray(bundle.weak) ? bundle.weak.slice(0, 80) : [];
    var siteFlow = (bundle.site_flow && typeof bundle.site_flow === "object") ? bundle.site_flow : {};
    /**
     * 2026-11-13 竹内さん「録画した画像もみて押し方や仕組みなども学習おねがい
     *   抜けている部分徹底的に学習できるように」:
     *   **写真から学んだ画面ごとの手順**（地域の小窓・駅の小窓・条件の入力）も置く。
     *   ⚠ 旧は計算して返しているのに、拡張が受け取っていなかった（＝現場に届かない）。
     */
    var screenFlow = (bundle.screen_flow && typeof bundle.screen_flow === "object") ? bundle.screen_flow : {};
    /**
     * 2026-11-14 竹内さん「一連の動きの学習や強化、反映の為に抜けている部分がある可能性もある」:
     *   ⚠ **サーバーで計算したのに拡張が1つも読んでいなかった物**（実測 0箇所）:
     *     `by_mode`（モード別の学び）・`mode_plan`（統括の判断）・
     *     `sequence_flow`（一連の動きの型）・`learn_plan`（次にやる事）。
     *   → 現場（自動モード）で使えるように storage へ置く。
     *     ・`axlx_learn_seq` … 一連の動きの型（押す順番の鎖）
     *     ・`axlx_learn_by_mode` … モード別の押す順番
     *     ・`axlx_learn_plan` … 統括の判断（何が足りないか）
     */
    var seqFlow = (bundle.sequence_flow && typeof bundle.sequence_flow === "object") ? bundle.sequence_flow : {};
    var byMode = (bundle.by_mode && typeof bundle.by_mode === "object") ? bundle.by_mode : {};
    var plan = (bundle.learn_plan && typeof bundle.learn_plan === "object") ? bundle.learn_plan : {};
    /**
     * 2026-11-14 竹内さん「ボタンなのかプルダウンなのか、どこで展開されるのかも意識して学習して改善する」:
     *   **押したら何が開くか**（modal / options / form / result）も置く。
     *   ⚠ サーバーが計算して返しているのに拡張が読まなければ、現場では使われない（学習が届かない）。
     */
    var opens = (bundle.opens && typeof bundle.opens === "object") ? bundle.opens : {};
    /** ★ 2026-11-16: 通常録画で手が付いた欄（見えるカーソルの手の形学習） */
    var cursorHand = (bundle.cursor_hand && typeof bundle.cursor_hand === "object") ? bundle.cursor_hand : {};
    /** 今のモードの押す順番（あれば mode 別、無ければ全体） */
    var myMode = await _modeLabelNow();
    var modeNext = (myMode && byMode[myMode] && byMode[myMode].next) ? byMode[myMode].next : null;
    /**
     * ★ 2026-11-15 竹内さん「理論上この通常のように自動もできる」「実装する」:
     *   **画像から読んだ「画面のどこか」**を、押す位置とは**別の入れ物**に入れる。
     *   ⚠ 押す位置（`axlx_learn_points`）は**要素の中の割合**。画像の位置は**画面の割合**。
     *     意味が違うので混ぜない。
     * ★ 2026-11-17 統括Pro「押した位置35%→60%／aim無だらけ」:
     *   旧は n≥3 だけ → flashで読んだ弱い欄（n=1〜2）が storage に載らず aim無のまま。
     *   → **n≥1 も載せる**（thin）。連携完了の solid 数えは n≥3 のまま。
     */
    function _extractScreenAndSceneFromBundle(b, bSite) {
      var sAim = {};
      try {
        var lrn = (b && b.shots && b.shots.learned) ? b.shots.learned : null;
        if (lrn && typeof lrn === "object") {
          for (var _sck in lrn) {
            var lst = Array.isArray(lrn[_sck]) ? lrn[_sck] : [];
            for (var _idx = 0; _idx < lst.length; _idx++) {
              var ff = lst[_idx];
              if (!ff || typeof ff.name !== "string" || typeof ff.x !== "number" || typeof ff.y !== "number") continue;
              if ((Number(ff.n) || 0) < 1) continue;
              var kk = String(ff.name).slice(0, 40);
              if (!sAim[kk] || (Number(sAim[kk].n) || 0) < (Number(ff.n) || 0)) {
                sAim[kk] = {
                  x: Math.round(ff.x * 100) / 100,
                  y: Math.round(ff.y * 100) / 100,
                  n: Number(ff.n) || 0,
                  kind: ff.kind || null,
                  screen: _sck,
                  thin: (Number(ff.n) || 0) < 3,
                };
              }
            }
          }
        }
        var _pairs = bSite === "itandi"
          ? [
            ["所在地で絞り込み", "所在地で絞り込みを開く"],
            ["路線・駅で絞り込み", "路線・駅で絞り込みを開く"],
            ["更新日", "募集条件更新"],
            ["検索", "検索する", "この条件で検索"],
            ["敷金・礼金なし", "敷金礼金なし"],
          ]
          : [
            ["city_code[]", "所在地絞り込み", "所在地を絞り込み", "区を選ぶ"],
            ["route_id[]", "沿線を選ぶ", "沿線・駅絞り込み＋", "沿線・駅絞り込み", "路線"],
            ["station_id[]", "駅", "駅を選ぶ"],
            ["transportation_id", "駅からの移動手段", "移動手段"],
            ["required_time", "分数", "徒歩分数", "駅徒歩"],
            ["rental_cost1", "賃料下限", "下限賃料", "賃料"],
            ["rental_cost2", "賃料上限", "上限賃料"],
            ["update_date", "更新日"],
            ["structured_date", "築年数", "築年"],
            ["確定してリストへ", "確定してリストへ｜span", "確定"],
          ];
        for (var _ap = 0; _ap < _pairs.length; _ap++) {
          var _pair = _pairs[_ap];
          var _src = null;
          for (var _pj = 0; _pj < _pair.length; _pj++) {
            var _pv = sAim[_pair[_pj]];
            if (_pv && typeof _pv.x === "number" && typeof _pv.y === "number") {
              if (!_src || (Number(_pv.n) || 0) > (Number(_src.n) || 0)) _src = _pv;
            }
          }
          if (!_src) continue;
          for (var _pk = 0; _pk < _pair.length; _pk++) {
            var _nm = _pair[_pk];
            if (!sAim[_nm] || (Number(sAim[_nm].n) || 0) < (Number(_src.n) || 0)) {
              sAim[_nm] = { x: _src.x, y: _src.y, n: _src.n, kind: _src.kind || null, screen: _src.screen || null };
            }
          }
        }
      } catch (_) {}
      var scAim = {};
      try {
        var _ls = (b && b.shots && b.shots.learned_scene) ? b.shots.learned_scene : null;
        if (_ls && typeof _ls === "object") {
          for (var _sck2 in _ls) {
            var _sarr = _ls[_sck2];
            if (!Array.isArray(_sarr)) continue;
            var _sm = {};
            for (var _si2 = 0; _si2 < _sarr.length; _si2++) {
              var _sf = _sarr[_si2];
              if (!_sf || typeof _sf.name !== "string" || typeof _sf.x !== "number" || typeof _sf.y !== "number") continue;
              if ((Number(_sf.n) || 0) < 2) continue;
              var _sk = String(_sf.name).slice(0, 40);
              if (!_sm[_sk] || (Number(_sm[_sk].n) || 0) < (Number(_sf.n) || 0)) {
                _sm[_sk] = { x: Math.round(_sf.x * 100) / 100, y: Math.round(_sf.y * 100) / 100, n: Number(_sf.n) || 0, kind: _sf.kind || null };
              }
            }
            if (Object.keys(_sm).length) scAim[String(_sck2).slice(0, 12)] = _sm;
          }
        }
      } catch (_) { scAim = {}; }
      return { screenAim: sAim, sceneAim: scAim };
    }
    /**
     * ★ 2.8.378 ②: 取ってきた束の中身が手元と同じ（両サイトとも印が同じ・同じサイトのまま・強制でない）なら大きな書き込みをしない。
     *   Chrome は storage を書くたびに新旧の中身を全タブ・全小窓へ配るので、同じ物の書き直しが重さになっていた。
     */
    var _prevBodySig = (st && st.axlx_learn_body_sig && typeof st.axlx_learn_body_sig === "object") ? st.axlx_learn_body_sig : {};
    // モード別の順番（axlx_learn_next_mode）はモードで変わるので、印にモードも入れる
    for (var _bsk in _bodySigNow) { if (_bodySigNow[_bsk]) _bodySigNow[_bsk] += "|" + String(myMode || ""); }
    var _sigSites = Object.keys(perSite);
    var _learnSameBody = !force && !_siteSwitched && !allBundle && !!perSite[curSite] && _sigSites.length > 0
      && _sigSites.every(function (k) { return !!_bodySigNow[k] && _bodySigNow[k] === _prevBodySig[k]; })
      && !!(st && st["axlx_learn_next__" + curSite] && typeof st["axlx_learn_next__" + curSite] === "object")
      && (st && st.axlx_learn_for_site) === curSite;
    var _keep = {};
    try {
      var _keepSt = await chrome.storage.local.get(["axlx_learn_screen_keep"]);
      _keep = (_keepSt && _keepSt.axlx_learn_screen_keep && typeof _keepSt.axlx_learn_screen_keep === "object")
        ? _keepSt.axlx_learn_screen_keep : {};
    } catch (_) { _keep = {}; }
    var _sitePrepared = {};
    for (var _spSiteKey in perSite) {
      if (!Object.prototype.hasOwnProperty.call(perSite, _spSiteKey)) continue;
      var _spB = perSite[_spSiteKey];
      if (!_spB || typeof _spB !== "object") continue;
      var _ex = _extractScreenAndSceneFromBundle(_spB, _spSiteKey);
      var _keptTag = null;
      if (Object.keys(_ex.screenAim).length) {
        _keep[_spSiteKey] = { screen: _ex.screenAim, scene: _ex.sceneAim, ver: String(_spB.generated_at || ""), at: Date.now() };
      } else if (_keep[_spSiteKey] && _keep[_spSiteKey].screen && typeof _keep[_spSiteKey].screen === "object" && Object.keys(_keep[_spSiteKey].screen).length) {
        _ex.screenAim = _keep[_spSiteKey].screen;
        if (!Object.keys(_ex.sceneAim).length && _keep[_spSiteKey].scene && typeof _keep[_spSiteKey].scene === "object") _ex.sceneAim = _keep[_spSiteKey].scene;
        _keptTag = String(_keep[_spSiteKey].ver || "kept").slice(0, 19);
        try { console.log("[learn] 新しい束の画面位置が0 → " + _spSiteKey + " の控え（版 " + _keptTag + "）を使います"); } catch (_) {}
      }
      var _spAllKeys = Object.keys(_ex.screenAim).length;
      var _spSolid = 0;
      for (var _ssk0 in _ex.screenAim) {
        if ((Number(_ex.screenAim[_ssk0].n) || 0) >= 3) _spSolid++;
      }
      var _spAll = 0;
      try {
        var _lrnSp = (_spB.shots && _spB.shots.learned) ? _spB.shots.learned : null;
        if (_lrnSp && typeof _lrnSp === "object") {
          for (var _scSp in _lrnSp) {
            var _lstSp = Array.isArray(_lrnSp[_scSp]) ? _lrnSp[_scSp] : [];
            for (var _jSp = 0; _jSp < _lstSp.length; _jSp++) {
              if (_lstSp[_jSp] && typeof _lstSp[_jSp].x === "number" && typeof _lstSp[_jSp].y === "number") _spAll++;
            }
          }
        }
      } catch (_) {}
      _sitePrepared[_spSiteKey] = {
        screenAim: _ex.screenAim,
        sceneAim: _ex.sceneAim,
        screenKept: _keptTag,
        screenAllKeys: _spAllKeys,
        screenSolid: _spSolid,
        screenAll: _spAll,
      };
    }
    if (!_learnSameBody) { try { await chrome.storage.local.set({ axlx_learn_screen_keep: _keep }); } catch (_) {} }
    var _curPrep = _sitePrepared[curSite] || (function () {
      var _exCur = _extractScreenAndSceneFromBundle(bundle, curSite);
      var _scAll = Object.keys(_exCur.screenAim).length;
      var _scSol = 0;
      for (var _kSol in _exCur.screenAim) { if ((Number(_exCur.screenAim[_kSol].n) || 0) >= 3) _scSol++; }
      return { screenAim: _exCur.screenAim, sceneAim: _exCur.sceneAim, screenKept: null, screenAllKeys: _scAll, screenSolid: _scSol, screenAll: _scAll };
    })();
    var _screenAim = _curPrep.screenAim;
    var _sceneAim = _curPrep.sceneAim;
    var _screenKept = _curPrep.screenKept;
    var _screenAllKeys = _curPrep.screenAllKeys;
    var _screenSolid = _curPrep.screenSolid;
    var _screenAll = _curPrep.screenAll;
    var _newVer = String(bundle.generated_at || "");
    var _prevVer = lastVer || "";
    var _updated = !!(_newVer && _prevVer && _newVer !== _prevVer);
    var _linkComplete = _screenSolid >= 3 && Object.keys(next).length > 0 && Object.keys(points).length > 0;
    function _buildLinkObj(b, bSite, prep, prevVerStr) {
      var bNext = (b && b.next && typeof b.next === "object") ? b.next : {};
      var bPoints = (b && b.points && typeof b.points === "object") ? b.points : {};
      var bNewVer = String((b && b.generated_at) || "");
      var bUpdated = !!(bNewVer && prevVerStr && bNewVer !== prevVerStr);
      var bComplete = prep.screenSolid >= 3 && Object.keys(bNext).length > 0 && Object.keys(bPoints).length > 0;
      return {
        ver: bNewVer,
        prev_ver: prevVerStr || null,
        updated: bUpdated,
        at: new Date().toISOString(),
        site: bSite,
        next: Object.keys(bNext).length,
        points: Object.keys(bPoints).length,
        screen_solid: prep.screenSolid,
        screen_all: prep.screenAll,
        screen_keys: prep.screenAllKeys,
        screen_kept: prep.screenKept,
        complete: bComplete,
        server_read_count: (b && typeof b._server_read_count === "number") ? b._server_read_count : null,
        steps: [
          "1.サーバーの束を取得（read印つき）",
          "2.サイト別と全体で新しい方を採用",
          "3.画面位置 n≥1=" + prep.screenAllKeys + "欄（うち solid n≥3=" + prep.screenSolid + "）を axlx_learn_screen へ",
          "4.順番 " + Object.keys(bNext).length + "・場所 " + Object.keys(bPoints).length + " を配置",
          bComplete ? "5.連携完了（自動が使える状態）" : "5.まだ不足（画面位置か順番が薄い）",
          "6.自動1回で効果確認（F6/F31/F38・読んだだけでは改善済みにしない）",
        ],
        needs_auto: bComplete,
      };
    }
    var _link = _buildLinkObj(bundle, curSite, _curPrep, _prevVer);
    if (_link.server_read_count == null && perSite[curSite] && typeof perSite[curSite]._server_read_count === "number") {
      _link.server_read_count = perSite[curSite]._server_read_count;
    }
    if (_updated) {
      try { console.log("[learn] ★学びが新しくなりました(" + curSite + "): " + _prevVer.slice(0, 19) + " → " + _newVer.slice(0, 19) + "／画面位置 keys=" + _screenAllKeys + " solid=" + _screenSolid + "／連携" + (_linkComplete ? "完了" : "未完了")); } catch (_) {}
    } else {
      try { console.log("[learn] 学びを取り込みました（" + curSite + " 版 " + _newVer.slice(0, 19) + "）画面位置 keys=" + _screenAllKeys + " solid=" + _screenSolid + " 連携" + (_linkComplete ? "完了" : "未完了")); } catch (_) {}
    }
    if (_learnSameBody) {
      await chrome.storage.local.set({ axlx_learn_at: Date.now() });
      for (var _hsk in perSite) { if (Object.prototype.hasOwnProperty.call(perSite, _hsk)) _headCheckAtBySite[_hsk] = Date.now(); }
      _headCheckAt = Date.now();
      try { console.log("[learn] 束の中身は手元と同じ（" + curSite + "）→ 大きな書き込みはしない"); } catch (_) {}
    } else {
    await chrome.storage.local.set({
      axlx_learn_screen: _screenAim,
      axlx_learn_scene: _sceneAim,
      axlx_learn_link: _link,
      axlx_learn_next: next,
      axlx_learn_points: points,
      axlx_learn_motion: motion,
      axlx_learn_gaps: gaps,
      axlx_learn_weak: weak,
      axlx_learn_site_flow: siteFlow,
      axlx_learn_screen_flow: screenFlow,
      axlx_learn_sites_have: (function () {
        var o = {};
        for (var k in perSite) { if (Object.prototype.hasOwnProperty.call(perSite, k)) o[k] = String((perSite[k] && perSite[k].generated_at) || "1"); }
        return o;
      })(),
      axlx_learn_body_sig: Object.assign({}, _prevBodySig, _bodySigNow),
      axlx_learn_supervisor: (bundle.supervisor && typeof bundle.supervisor === "object") ? bundle.supervisor : null,
      axlx_learn_supervisor_by_site: (bundle.supervisor_by_site && typeof bundle.supervisor_by_site === "object") ? bundle.supervisor_by_site : null,
      axlx_learn_scene_flows: Array.isArray(bundle.scene_flows) ? bundle.scene_flows.slice(0, 12) : null,
      axlx_learn_stopped_scene: (typeof bundle.stopped_scene === "string" && bundle.stopped_scene) ? bundle.stopped_scene : null,
      axlx_learn_scene_missing: (typeof bundle.scene_missing === "number" && bundle.scene_missing > 0)
        ? { n: bundle.scene_missing, names: String(bundle.scene_missing_names || "") } : null,
      axlx_learn_playbook: (bundle.playbook && typeof bundle.playbook === "object") ? bundle.playbook : null,
      axlx_learn_for_site: curSite,
      axlx_learn_site_summary: (function () {
        var o = {};
        for (var k in perSite) {
          if (!Object.prototype.hasOwnProperty.call(perSite, k)) continue;
          var b = perSite[k] || {};
          o[k] = {
            rows: (b.source && b.source.rows) || 0,
            next: Object.keys(b.next || {}).length,
            points: Object.keys(b.points || {}).length,
            opens: Object.keys(b.opens || {}).length,
            screens: Object.keys(b.screen_flow || {}).length,
            mode: (b.mode_counts || null),
          };
        }
        return o;
      })(),
      axlx_learn_opens: opens,
      axlx_learn_cursor_hand: cursorHand,
      axlx_learn_shots: (bundle.shots && typeof bundle.shots === "object") ? bundle.shots : null,
      axlx_learn_seq: seqFlow,
      axlx_learn_by_mode: byMode,
      axlx_learn_plan: plan,
      ...(modeNext ? { axlx_learn_next_mode: modeNext, axlx_learn_next_mode_name: myMode } : {}),
      axlx_learn_at: Date.now(),
      axlx_learn_ver: String(bundle.generated_at || ""),
      axlx_learn_src: { rows: (bundle.source && bundle.source.rows) || 0, at: bundle.generated_at || null, dropped: bundle.dropped_cols || null },
      axlx_learn_needs_auto: _linkComplete,
      axlx_learn_server_solid: _screenSolid,
      axlx_learn_after_update: false,
      // ★ 2026-11-27 サイト分離: 両サイトの全学習キーをサイト専用キー(__realpro / __itandi)へ完全分離保存
      ...(function () {
        var extra = {};
        for (var _scKey in perSite) {
          if (!Object.prototype.hasOwnProperty.call(perSite, _scKey)) continue;
          var _sb = perSite[_scKey];
          if (!_sb || typeof _sb !== "object") continue;
          var _suf = "__" + _scKey;
          var _sp = _sitePrepared[_scKey] || { screenAim: {}, sceneAim: {}, screenKept: null, screenAllKeys: 0, screenSolid: 0, screenAll: 0 };
          var _prevScVer = String((st && st["axlx_learn_ver" + _suf]) || "");
          var _scLink = _buildLinkObj(_sb, _scKey, _sp, _prevScVer);
          var _scHint = _headHintBySite[_scKey];
          var _scNeedsAuto = (_scHint && typeof _scHint.needs_auto === "boolean")
            ? _scHint.needs_auto
            : (_scLink.complete && (_prevScVer !== _scLink.ver || !(st && st["axlx_learn_auto_linked" + _suf])));
          var _scByMode = (_sb.by_mode && typeof _sb.by_mode === "object") ? _sb.by_mode : {};
          var _scModeNext = (myMode && _scByMode[myMode] && _scByMode[myMode].next) ? _scByMode[myMode].next : null;
          extra["axlx_learn_playbook" + _suf] = (_sb.playbook && typeof _sb.playbook === "object") ? _sb.playbook : null;
          extra["axlx_learn_next" + _suf] = (_sb.next && typeof _sb.next === "object") ? _sb.next : {};
          extra["axlx_learn_points" + _suf] = (_sb.points && typeof _sb.points === "object") ? _sb.points : {};
          extra["axlx_learn_scene_flows" + _suf] = Array.isArray(_sb.scene_flows) ? _sb.scene_flows.slice(0, 12) : null;
          extra["axlx_learn_stopped_scene" + _suf] = (typeof _sb.stopped_scene === "string" && _sb.stopped_scene) ? _sb.stopped_scene : null;
          extra["axlx_learn_scene_missing" + _suf] = (typeof _sb.scene_missing === "number" && _sb.scene_missing > 0)
            ? { n: _sb.scene_missing, names: String(_sb.scene_missing_names || "") } : null;
          extra["axlx_learn_supervisor" + _suf] = (_sb.supervisor && typeof _sb.supervisor === "object") ? _sb.supervisor : null;
          extra["axlx_learn_ver" + _suf] = String(_sb.generated_at || "");
          extra["axlx_learn_screen" + _suf] = _sp.screenAim;
          extra["axlx_learn_scene" + _suf] = _sp.sceneAim;
          extra["axlx_learn_opens" + _suf] = (_sb.opens && typeof _sb.opens === "object") ? _sb.opens : {};
          extra["axlx_learn_gaps" + _suf] = (_sb.gaps && typeof _sb.gaps === "object") ? _sb.gaps : {};
          extra["axlx_learn_weak" + _suf] = Array.isArray(_sb.weak) ? _sb.weak.slice(0, 80) : [];
          extra["axlx_learn_site_flow" + _suf] = (_sb.site_flow && typeof _sb.site_flow === "object") ? _sb.site_flow : {};
          extra["axlx_learn_screen_flow" + _suf] = (_sb.screen_flow && typeof _sb.screen_flow === "object") ? _sb.screen_flow : {};
          extra["axlx_learn_seq" + _suf] = (_sb.sequence_flow && typeof _sb.sequence_flow === "object") ? _sb.sequence_flow : {};
          extra["axlx_learn_by_mode" + _suf] = _scByMode;
          extra["axlx_learn_plan" + _suf] = (_sb.learn_plan && typeof _sb.learn_plan === "object") ? _sb.learn_plan : {};
          extra["axlx_learn_motion" + _suf] = (_sb.motion && typeof _sb.motion === "object") ? _sb.motion : {};
          extra["axlx_learn_cursor_hand" + _suf] = (_sb.cursor_hand && typeof _sb.cursor_hand === "object") ? _sb.cursor_hand : {};
          if (_scModeNext) {
            extra["axlx_learn_next_mode" + _suf] = _scModeNext;
            extra["axlx_learn_next_mode_name" + _suf] = myMode;
          }
          extra["axlx_learn_link" + _suf] = _scLink;
          extra["axlx_learn_needs_auto" + _suf] = !!_scNeedsAuto;
          extra["axlx_learn_server_solid" + _suf] = _sp.screenSolid;
          if (_scKey === curSite) {
            extra.axlx_learn_needs_auto = !!_scNeedsAuto;
          }
          _headCheckAtBySite[_scKey] = Date.now();
        }
        _headCheckAt = Date.now();
        return extra;
      })(),
    });
    try { await chrome.storage.local.remove("axlx_learn_by_site"); } catch (_) {}
    }
    console.log("[learn] 学習の束を取り込みました: 順番 " + Object.keys(next).length + "通り・場所 " + Object.keys(points).length + "個・弱い所 " + weak.length + "件・画面 " + Object.keys(screenFlow).length + "種類・一連 " + ((seqFlow.sequence || []).length) + "手・展開先 " + Object.keys(opens).length + "個"
      + (modeNext ? "・モード別(" + myMode + ") " + Object.keys(modeNext).length + "通り" : "")
      + "・サイト " + Object.keys(perSite).join("/")
      + (_linkComplete ? "・⚠自動1回で効果確認" : ""));
    /**
     * 2026-11-14 竹内さん「学習の統括の部分判断できるようにちゃんと強化していく」:
     *   統括の判断を1行で出す（現場で「今の学びを使ってよいか」が分かる）。
     */
    try {
      var sup = bundle.supervisor;
      if (sup && sup.headline) {
        console.log("[learn] 統括: " + sup.headline + (sup.score ? "（材料 " + sup.score.coverage + "/100・弱い所 " + sup.score.weak + "件）" : ""));
        if (sup.block) console.warn("[learn] 統括の警告: " + sup.block);
        if (Array.isArray(sup.actions) && sup.actions.length) {
          console.log("[learn] 次にやる事: " + sup.actions.slice(0, 3).map(function (a) { return a.what; }).join(" / "));
        }
      }
    } catch (_) {}
    return {
      ok: true, next: Object.keys(next).length, points: Object.keys(points).length, weak: weak.length,
      opens: Object.keys(opens).length,
      screens: Object.keys(screenFlow).length, seq: ((seqFlow.sequence || []).length),
      mode: myMode, mode_next: modeNext ? Object.keys(modeNext).length : 0,
      screen_solid: _screenSolid, screen_all: _screenAll,
      updated: _updated, complete: _linkComplete, ver: _newVer, prev_ver: _prevVer || null,
      needs_auto: _linkComplete,
      link: _linkComplete ? "needs_auto" : "incomplete",
      server_read_count: _link.server_read_count,
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}
/**
 * 起動した時（前回から5分たっていれば版を確かめ、新しければ取りに行く）。
 *   ★ 2026-11-15 竹内さん「起動の時はずらす」（依頼1-3）
 *     ⚠ 旧は**全端末が同じ瞬間**に取りに行った（事務所の PC を同時に起動すると全部が重なる）。
 *     → **0〜30秒のずらし**を入れる（端末ごとにばらばら＝同時に来ない）。
 *     ⚠ ずらしても、起動直後に必要な物は storage に**前回の束**が残っているので動く。
 */
try {
  setTimeout(function () {
    _refreshLearnedBundleQueued(false).catch(function () {});
  }, _learnStartJitterMs());
} catch (_) {}
/**
 * 2026-11-14 竹内さん「学習して改善したら自動モード強化されるように」:
 *   **5分ごと**に版を確かめ、新しければ取り込む。
 *   ⚠ 版が同じなら通信は1回だけ（軽い）。
 *   ★ 2026-11-15: 実際に走るのは `Queued`（同時1本・失敗後は間隔をあける）。
 *     ⚠ 全端末が同じタイミングにならないよう、**開始を少しばらす**（0〜60秒）。
 */
/**
 * ★ 2026-11-15「新しくなったら把握して取り込む」:
 *   通常は5分・自動モード中は1分で版を見る（setInterval は短い方で回し、中で間隔を見る）。
 */
try {
  setTimeout(function () {
    setInterval(function () {
      _refreshLearnedBundleQueued(false).catch(function () {});
    }, _LEARN_CHECK_AUTO_MS);
  }, Math.floor(Math.random() * 60000));
} catch (_) {}
try {
  chrome.runtime.onMessage.addListener(function (msg, _s, sendResponse) {
    if (!msg) return;
    /**
     * ★ 2.8.309 旧「いつも強制」＝タスク切替の関所が毎回 重い束を取りに行く穴を塞ぐ（実測: 強制は版確認を飛ばし scope=realpro/itandi を各最大40秒で取る）。
     *   ・強制にするのは「ポップアップを開いた時（src=popup_open）と、ページ起動で束が空・古い時（src=boot_need）」だけ。
     *   ・それ以外（検索前・タスク切替の関所）は gate 判定（更新直後・手順書欠・needs_auto 等の時だけ強制。普段は版確認だけで「取らず」）。
     */
        if (msg.type === "axlx-reset-before-fill") {
      (async function () {
        try {
          // 案内モード中（normal）は絶対にリセットボタンを押さない
          var core = self.AxlxModeCore;
          var stKeys = (core && core.STORAGE_KEYS) || ["staffMode", "staffModeAt", "aixMode", "aiMode", "brainMode", "autoModeAt"];
          var st = await chrome.storage.local.get(stKeys);
          var stMode = core && (core.effectiveState || core.readState) ? (core.effectiveState || core.readState)(st || {}, Date.now()).mode : "normal";
          if (stMode === "normal") { sendResponse({ skipped: "guide_mode" }); return; }
          var prefTabId = _s && _s.tab && _s.tab.id ? _s.tab.id : null;
          // 一括が回っている間は入力前リセットを一括の流れが持つ（ここから押すと二重になる・#1666/#1671）
          if (_manualBulkAlive || _batchLoopAlive) {
            try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "reset_before_fill_dup_skip", ("一括の最中に別の入口から入力前リセットの頼み→押さない（一括が持つ）cid=" + String((msg.customer && msg.customer.id) || msg.customerId || "-").slice(0, 8)).slice(0, 120)); } catch (_) {}
            sendResponse({ skipped: "bulk_owns_reset", dispatched: false });
            return;
          }
          var rr = await _resetBeforeFill(msg.customer || { id: msg.customerId || null }, msg.runId || null, prefTabId);
          var dispatched = false;
          // ★ 2026-11-27 修正: ページ内 iframe（underbar）のポップアップはリセットのページ再読み込みで消えるため、
          //   autoFillAfter が付いていたらリロード完了後も生きている background から直接自動入力を送る。
          if (msg.autoFillAfter && msg.autoFillAfter.conditions) {
            try {
              var _af = msg.autoFillAfter;
              var _tabsAf = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*"] });
              var _tabAf = (prefTabId ? (_tabsAf || []).find(function (t) { return t && t.id === prefTabId; }) : null)
                || (_tabsAf || []).filter(function (t) { return t && t.id && t.active; })[0]
                || (_tabsAf || [])[0];
              if (_tabAf && _tabAf.id) {
                try { await _batchWaitForTabComplete(_tabAf.id, 15000); } catch (_) {}
                var _sentAf = false;
                for (var _att = 0; _att < 5 && !_sentAf; _att++) {
                  if (_att > 0) await new Promise(function (r) { setTimeout(r, 900 + Math.floor(Math.random() * 500)); });
                  try {
                    await new Promise(function (resolve) {
                      chrome.tabs.sendMessage(_tabAf.id, {
                        type: "axlx-set-fill-customer",
                        customerId: _af.customerId || null,
                      }, function () { void chrome.runtime.lastError; resolve(); });
                    });
                    _sentAf = await new Promise(function (resolve) {
                      chrome.tabs.sendMessage(_tabAf.id, {
                        type: "axlx-realnetpro-autofill",
                        customerId: _af.customerId || null,
                        conditions: _af.conditions,
                        source: _af.source || "manual",
                      }, function (resp) {
                        if (chrome.runtime.lastError || !resp || !resp.ok) { resolve(false); return; }
                        resolve(true);
                      });
                    });
                  } catch (_) {}
                }
                dispatched = _sentAf;
              }
            } catch (_) {}
          }
          sendResponse(Object.assign({}, rr || { ok: false, why: "no_result" }, { dispatched: dispatched }));
        } catch (e) {
          try { sendResponse({ ok: false, why: String((e && e.message) || e).slice(0, 60) }); } catch (_) {}
        }
      })();
      return true;
    }
    if (msg.type === "axlx-learn-refresh") {
      var _lrSite = _normLearnSite(msg.site) || _normLearnSite(_s && _s.tab && _s.tab.url) || null;
      var _lrP = (msg.force === true && (msg.src === "popup_open" || msg.src === "boot_need")) ? _refreshLearnedBundleQueued(true, _lrSite) : _learnRefreshForAutofill(_lrSite);
      var _lrT0 = Date.now();
      _lrP.then(function (r) {
        // ★ 2.8.378 ⑦-2: 頁の待ち（8秒）が切れた後でも、版の確認と束の本体の秒を分けて点検の回へ残す
        try { _learnRefreshTimingStep(_lrT0, r); } catch (_) {}
        try { sendResponse(r); } catch (_) {}
      });
      return true;
    }
    /**
     * ★ 2.8.238: 詰まり時にリアプロタブを前へ（画面照会で tab_hidden の最善次手）
     */
    if (msg.type === "axlx-stuck-focus-tab") {
      (async function () {
        try {
          var tabs = await chrome.tabs.query({ url: ["*://www.realnetpro.com/*", "*://*.realnetpro.com/*"] });
          var t = tabs && tabs[0];
          if (!t || t.id == null) { try { sendResponse({ ok: false, error: "no_tab" }); } catch (_) {} return; }
          try { await chrome.tabs.update(t.id, { active: true }); } catch (_) {}
          try { if (t.windowId != null) await chrome.windows.update(t.windowId, { focused: true }); } catch (_) {}
          try { sendResponse({ ok: true, tabId: t.id }); } catch (_) {}
        } catch (e) {
          try { sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 80) }); } catch (_) {}
        }
      })();
      return true;
    }
    /**
     * ★ 2026-11-17: page-script が learn_reflect_ok を出したら即連動完了印。
     *   fill-done 前に反映できた回も needs_auto を下ろせる。サイト別に分けて保存する。
     */
    if (msg.type === "axlx-learn-auto-linked") {
      try {
        var _lkSite = _normLearnSite(msg.site) || _normLearnSite(_s && _s.tab && _s.tab.url) || "";
        var _lkPatch = {};
        if (msg.ok) {
          if (_lkSite) {
            _lkPatch["axlx_learn_needs_auto__" + _lkSite] = false;
            _lkPatch["axlx_learn_auto_linked__" + _lkSite] = true;
            _lkPatch["axlx_learn_auto_linked_at__" + _lkSite] = Date.now();
            _lkPatch["axlx_learn_auto_linked_screen__" + _lkSite] = Number(msg.screen) || 0;
            _lkPatch["axlx_learn_flow_linked__" + _lkSite] = !!msg.flow;
          }
          chrome.storage.local.get(["axlx_learn_for_site"], function (cur) {
            try {
              var fs = _normLearnSite(cur && cur.axlx_learn_for_site);
              if (!_lkSite || !fs || fs === _lkSite) {
                _lkPatch.axlx_learn_needs_auto = false;
                _lkPatch.axlx_learn_auto_linked = true;
                _lkPatch.axlx_learn_auto_linked_at = Date.now();
                _lkPatch.axlx_learn_auto_linked_screen = Number(msg.screen) || 0;
                _lkPatch.axlx_learn_flow_linked = !!msg.flow;
              }
              chrome.storage.local.set(_lkPatch);
            } catch (_) {}
          });
        } else {
          /** ★ F46: 流れ反映不足なら needs_auto を残す（録画強化→自動反映を切らない） */
          if (_lkSite) {
            _lkPatch["axlx_learn_needs_auto__" + _lkSite] = true;
            _lkPatch["axlx_learn_auto_linked__" + _lkSite] = false;
            _lkPatch["axlx_learn_flow_linked__" + _lkSite] = !!msg.flow;
            _lkPatch["axlx_learn_auto_reflect_miss_at__" + _lkSite] = Date.now();
          }
          chrome.storage.local.get(["axlx_learn_for_site"], function (cur) {
            try {
              var fs = _normLearnSite(cur && cur.axlx_learn_for_site);
              if (!_lkSite || !fs || fs === _lkSite) {
                _lkPatch.axlx_learn_needs_auto = true;
                _lkPatch.axlx_learn_auto_linked = false;
                _lkPatch.axlx_learn_flow_linked = !!msg.flow;
                _lkPatch.axlx_learn_auto_reflect_miss_at = Date.now();
              }
              chrome.storage.local.set(_lkPatch);
            } catch (_) {}
          });
        }
      } catch (_) {}
      try { sendResponse({ ok: true }); } catch (_) {}
      return true;
    }
    if (msg.type !== "axlx-learn-status") return;
    var stKeys = _LEARN_KEYS.concat(["axlx_learn_src", "axlx_learn_link", "axlx_learn_screen", "axlx_learn_ver", "axlx_learn_for_site"]);
    var wantSt = (msg.site === "itandi" || msg.site === "realpro") ? msg.site : null;
    if (wantSt) {
      ["axlx_learn_at", "axlx_learn_src", "axlx_learn_link", "axlx_learn_screen", "axlx_learn_ver", "axlx_learn_next", "axlx_learn_points"].forEach(function (k) {
        stKeys.push(k + "__" + wantSt);
      });
    }
    chrome.storage.local.get(stKeys).then(function (r) {
      var pick = function (k) {
        if (!r) return null;
        if (wantSt) return r[k + "__" + wantSt] || (r.axlx_learn_for_site === wantSt ? r[k] : null) || null;
        return r[k] || null;
      };
      var nx = pick("axlx_learn_next") || {};
      var pt = pick("axlx_learn_points") || {};
      var link = pick("axlx_learn_link") || null;
      var scr = pick("axlx_learn_screen") || {};
      try {
        sendResponse({
          ok: true,
          site: wantSt || (r && r.axlx_learn_for_site) || null,
          at: pick("axlx_learn_at") || null,
          src: pick("axlx_learn_src") || null,
          ver: pick("axlx_learn_ver") || null,
          link: link,
          screen_solid: link && typeof link.screen_solid === "number" ? link.screen_solid : Object.keys(scr).length,
          complete: !!(link && link.complete),
          next_count: Object.keys(nx).length,
          points_count: Object.keys(pt).length,
          sample: Object.keys(nx).slice(0, 5).map(function (k) { return k + " → " + nx[k].next + "（" + nx[k].n + "/" + nx[k].total + "）"; }),
        });
      } catch (_) {}
    });
    return true;
  });
} catch (_) {}

/**
 * 2026-11-12 竹内さん「画面録画モード等のボタンをつけることができればさらに簡単にできるようになる。
 *   画面録画モード押しているときは連続でさつえいされていればちゃんと記録されるので、
 *   それで動かすことができればさらに質が高くなる」
 *
 *   押している間、**1.5〜3.5秒ごと（平均2.5秒）に続けて撮る**（操作の時だけ撮るのでは、画面の移り変わりが残らない）。
 *   ・撮る中身は今までと同じ道（`_takeShot`）＝縮小・Storage 送信・上限の掃除も同じ
 *   ・間隔は毎回ばらつかせる（等間隔で撮ると機械らしい）
 *   ・**最大 7分**（竹内さん「最大時間も7分とかでくひりいれといた方が良い」）。
 *     7分 × 平均2.5秒 ＝ およそ **170枚**。1検索（30秒〜3分）は十分収まる。
 *   ・枚数の上限（400枚）も残す（二重の歯止め）
 *   ・止める: もう一度ボタンを押す／7分たつ／400枚たまる／`axlx_rec_mode` が消える
 *   ⚠ Service Worker は30秒で眠る事があるので、**chrome.alarms**（1分より短くは作れない）ではなく
 *     storage の値を見張る＋短い setTimeout の連鎖で回す（動いている間は眠らない）。
 */
var _recTimer = null;
/**
 * 2026-11-14 竹内さん「通常と自動のところで自動で強化必要な部分強化する」:
 *   今のモードを1語で返す（写真と記録の `mode` 列に入れる）。
 *   ⚠ これが無いと「自動の時に何が起きたか」「通常の時に何を学んだか」を分けられない。
 *   ⚠ 読めない時は null（推測で埋めない）。
 */
async function _modeLabelNow() {
  try {
    var core = self.AxlxModeCore;
    if (!core || !core.readState) return null;
    var keys = core.STORAGE_KEYS || ["staffMode", "staffModeAt", "aixMode", "aiMode", "brainMode", "autoModeAt"];
    var raw = await chrome.storage.local.get(keys);
    var st = core.readState(raw || {}, Date.now());
    var m = st && st.mode ? String(st.mode) : null;
    return m ? m.slice(0, 20) : null;
  } catch (_) { return null; }
}
/**
 * 2026-11-14 竹内さん「なんで自動モードまだかいぜんされていないのか」:
 *   ⚠ **録画ループが多重に走っていた**（実測: 2分間で392枚・間隔 2ms/17ms。
 *     1.5〜3.5秒間隔なら最大80枚のはず）。
 *   ⚠ 原因: `_recIsOn()` が `!!_recTimer` だけを見ていた。Chrome は Service Worker を
 *     数十秒で止めるので、**起き直すたびに `_recTimer` が null に戻る** →
 *     復帰処理が「録画中」と知りながら**新しいループを追加**していた。
 *     → ループが2本3本になり、`captureVisibleTab` の制限（2回/秒）に当たり続けて
 *       **全部 `capture_error` で失敗**（写真0枚・ops も空）。
 *   → **世代番号で1本だけにする**。古いループは自分の世代でなくなったら黙って止まる。
 */
var _recGen = 0;
var _recCount = 0;
var _recSaved = 0;
var _recFailed = 0;
var _recLastErr = null;
var _recStartedAt = 0;
var _REC_MAX_SHOTS = 400;
/**
 * 2026-11-12 竹内さん「最大時間も7分とかでくひりいれといた方が良い」: 60分 → **7分**。
 *   7分を過ぎたら自動で止める（撮りっぱなしで容量とStorageを圧迫しない）。
 */
var _REC_MAX_MS = 7 * 60 * 1000;
/** 撮る間隔（ミリ秒）。1.5〜3.5秒＝平均2.5秒。7分で約170枚 */
var _REC_GAP_MIN = 1500;
var _REC_GAP_MAX = 3500;
function _recRemainMs() {
  return Math.max(0, _REC_MAX_MS - (Date.now() - _recStartedAt));
}
function _recIsOn() {
  /**
   * 2026-11-14 修正: **世代番号**で判定する（`_recTimer` は Service Worker が止まると消えるので
   *   それだけを見ると「録画していない」と誤判定し、復帰のたびにループが増えていた）。
   */
  return _recGen > 0;
}
async function _recTick(gen) {
  /**
   * 2026-11-14: **自分の世代でなければ黙って止まる**（古いループが生き残らないように）。
   *   ⚠ これが無いと、復帰のたびに増えたループが全部撮りに行き、制限に当たり続ける。
   */
  if (gen != null && gen !== _recGen) return;
  if (!_recIsOn()) return;
  if (_recCount >= _REC_MAX_SHOTS || Date.now() - _recStartedAt > _REC_MAX_MS) {
    await _recStop(_recCount >= _REC_MAX_SHOTS ? "上限" : "7分");
    return;
  }
  // 途中で止められたか（別の窓で止めた時も効く）
  try {
    var st = await chrome.storage.local.get(["axlx_rec_mode"]);
    if (!(st && st.axlx_rec_mode && st.axlx_rec_mode.on)) { await _recStop("解除"); return; }
  } catch (_) {}
  _recCount++;
  /**
   * ⚠ 2026-11-14: ここでもう一度世代を確かめる（`await` の間に止められたかもしれない）。
   *   止められていたら**この1枚は数えない**（二重に数えない）。
   */
  if (gen != null && gen !== _recGen) { _recCount--; return; }
  /**
   * 2026-11-12 竹内さん「ちゃんと撮影されてたかな？」:
   *   ⚠ 旧は「撮った回数」を数えていたので、**クラウドに1枚も入っていなくても「22枚」と出た**。
   *   → **本当に保存できた枚数**（`_recSaved`）と、失敗した回数・理由（`_recFailed` / `_recLastErr`）を別に持つ。
   */
  var r = null;
  try { r = await _recordOneShot(); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
  if (r && r.ok) {
    _recSaved++;
  } else {
    _recFailed++;
    _recLastErr = String((r && (r.error || (r.upload && r.upload.error))) || "理由なし").slice(0, 120);
    console.warn("[rec] 保存できませんでした:", _recLastErr);
  }
  try {
    await chrome.storage.local.set({
      axlx_rec_stat: {
        on: true, tried: _recCount, saved: _recSaved, failed: _recFailed,
        last_error: _recLastErr || null,
        started_at: _recStartedAt, last_at: Date.now(),
      },
    });
  } catch (_) {}
  // 1.5〜3.5秒（毎回ちがう・機械的に見せない）。7分の残りが少なければそこで止める
  var gap = _REC_GAP_MIN + Math.floor(Math.random() * (_REC_GAP_MAX - _REC_GAP_MIN));
  /**
   * 2026-11-13 竹内さん「まだ自動モードで地域などの部分おせていない、ここ録画しているので
   *   その点も含めて学習して改善する」（画面に「失敗5」と出て写真が1枚も残らなかった）:
   *   ⚠ 旧は `MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota` だけを見て間隔を延ばしていた。
   *     実際の失敗はそれだけではない（権限・窓が前に出ていない・タブが見つからない 等）。
   *   → **失敗の種類ごとに手を打つ**（次の1回で直るように）。
   *     ⚠ 録画は止めない（7分を使い切る）。
   */
  var _kind = _recErrKind(_recLastErr);
  if (_kind === "quota") {
    // 撮りすぎの制限 → 間隔を延ばす（1秒あたり2回まで）
    gap += 800 + Math.floor(Math.random() * 900);
  } else if (_kind === "permission") {
    // 権限が無い → 帯で知らせる（押せば許可できる）。間隔はそのまま
    try { await _recMarkNeedsPermission(); } catch (_) {}
  } else if (_kind === "not_focus") {
    // 窓が前に出ていない → 次は窓を前に出してから撮る（_takeShot 側で実施）
    gap += 200;
  } else if (_kind === "no_tab") {
    // 対象のタブが無い → 少し待つ（人がリアプロを開くのを待つ）
    gap += 1500;
  }
  var left = _recRemainMs();
  if (left > 0 && gap > left) gap = left;
  // 2026-11-14: **自分の世代でだけ**次の1枚を予約する（古いループは予約しない＝増殖しない）
  if (gen == null || gen === _recGen) {
    _recTimer = setTimeout(function () { _recTick(gen).catch(function () {}); }, Math.max(200, gap));
  }
  }
  /**
   * 2026-11-13: 失敗の理由を**種類に分ける**（次の手を決めるため）。
   *   quota … 撮りすぎの制限／permission … 許可が無い／not_focus … 窓が後ろ／no_tab … タブが無い
   */
  function _recErrKind(msg) {
    var s = String(msg || "");
    if (!s) return "unknown";
    if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(s)) return "quota";
    if (/no_permission|permission|許可/i.test(s)) return "permission";
    if (/no_tab|no_tab_found|タブ/i.test(s)) return "no_tab";
    if (/focused|active|activeTab|not.?focus|window/i.test(s)) return "not_focus";
    return "unknown";
  }
  /** 許可が要る事を帯に出す（押せば許可できる・録画は止めない） */
  async function _recMarkNeedsPermission() {
    try {
      await chrome.storage.local.set({
        axlx_rec_need_perm: { at: Date.now(), why: "photo" },
      });
    } catch (_) {}
  }
/**
 * 2026-11-13 竹内さん「録画から学習できるのか」:
 *   録画モードで撮った写真にも**直前までの操作（押す順番の材料）**を付ける。
 *   ⚠ 旧は録画からは `ops` を送っていなかったので、**録画しても押す順番を学べなかった**
 *     （記録の `ops` が 0・`shot_ops` が空）。
 *   → 録画の時も page-script（人と同じ見張り）が持っている直近の操作を読んで送る。
 *     読めない時は null（今まで通り・写真だけ）。
 */
async function _recordOneShot() {
    var ops = null;
    /** 2026-11-14: なぜ操作が取れなかったかを残す印（診断用） */
    var _lastOpsWhy = null;
  var siteName = null;
  try {
    // 録画しているタブに「直近の操作をください」と聞く（page-script が答える）
    var tabs = await chrome.tabs.query({});
    var rp = tabs.filter(function (t) { return t.url && /realnetpro\.com|itandibb\.com|reins\.jp/.test(t.url); });
    if (rp.length) {
      /**
       * 2026-11-14 竹内さん「地域押さなかったのでこっちでおした画面確認して録画した画面」:
       *   ⚠ 実測で **写真200枚すべて ops が空**だった。`rp[0]` は**タブの並び順の先頭**で、
       *     録画している画面（前に出ているタブ）とは限らない。
       *     さらに `sendMessage` は**そのタブの中の content script** にしか届かない。
       *   → **前に出ているタブを最優先**（`active`）→ 無ければリアプロのタブ。
       *     それでも空なら、**リアプロの全タブに聞いて回る**（1つでも答えたら使う）。
       */
      var activeTab = null;
      try {
        var act = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        activeTab = act && act[0] ? act[0] : null;
      } catch (_) { activeTab = null; }
      var order = [];
      if (activeTab && /realnetpro\.com|itandibb\.com|reins\.jp/.test(String(activeTab.url || ""))) order.push(activeTab);
      rp.forEach(function (t) { if (!order.some(function (x) { return x.id === t.id; })) order.push(t); });

      for (var ti = 0; ti < order.length && (!ops || !ops.length); ti++) {
        var tab = order[ti];
        siteName = siteName || (/realnetpro\.com/.test(tab.url) ? "realpro" : (/itandibb\.com/.test(tab.url) ? "itandi" : "reins"));
        /**
         * 2026-11-14 竹内さん「これ録画したの見たら学習できるのでは」→ **学習できていなかった**。
         *
         *   ⚠ 実測: 2.7.41 の 195枚すべて `shot_ops` が `k:"diag"` の1件だけ、理由は
         *     **`no_answer:tab…`（49回）** ＝ **タブが答えていない**。
         *     `human-learn-record.js` は manifest の `document_idle`（読み込み完了後）で入るのに、
         *     録画は `content.js`（`document_start`）の時点で始まる。
         *     → **ページが読み込み中の時は、記録側がまだ居ない**ので答えられない。
         *
         *   → ① 答えが無ければ**少し待ってからもう一度**聞く（ページが落ち着いてから）。
         *     ② それでも駄目なら、**注入してから聞く**（`chrome.scripting.executeScript` が使える時）。
         *     ③ 最後まで駄目なら理由を残す（今まで通り）。
         */
        var resp = await chrome.tabs.sendMessage(tab.id, { type: "axlx-recent-ops" }).catch(function () { return null; });
        if (!resp) {
          // ① ページが落ち着くのを待って、もう一度だけ聞く（人が開いてから操作するまでの間）
          await new Promise(function (r) { setTimeout(r, 900); });
          resp = await chrome.tabs.sendMessage(tab.id, { type: "axlx-recent-ops" }).catch(function () { return null; });
        }
        if (!resp) {
          /**
           * ② 記録側がまだ入っていない → **注入してから聞く**。
           *   ⚠ 失敗しても止めない（権限や状態で入らない事がある）。
           */
          try {
            if (chrome.scripting && chrome.scripting.executeScript) {
              await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ["human-learn.js", "human-learn-record.js"],
              }).catch(function () { return null; });
              await new Promise(function (r) { setTimeout(r, 400); });
              resp = await chrome.tabs.sendMessage(tab.id, { type: "axlx-recent-ops" }).catch(function () { return null; });
            }
          } catch (_) {}
        }
        /**
         * 2026-11-14 竹内さん「データベースの写真から学習する」:
         *   どこで落ちているか（タブに届いていない／輪が空／拾えていない）を**DBに残す**。
         */
        if (!resp) {
          _lastOpsWhy = "no_answer:tab" + tab.id;
        } else if (!Array.isArray(resp.ops)) {
          _lastOpsWhy = "ops_not_array:tab" + tab.id;
        } else if (!resp.ops.length) {
          _lastOpsWhy = "ring_empty:tab" + tab.id + (resp.diag ? ":ring" + resp.diag.ring + ":seen" + resp.diag.seen + ":watch" + resp.diag.watching : "");
        }
        if (resp && Array.isArray(resp.ops) && resp.ops.length) {
          ops = resp.ops;
          _lastOpsWhy = "ok:tab" + tab.id + ":" + resp.ops.length + "件";
          siteName = /realnetpro\.com/.test(tab.url) ? "realpro" : (/itandibb\.com/.test(tab.url) ? "itandi" : "reins");
        }
      }
      /** どのタブから何件取れたか・なぜ取れなかったかを残す（次に空だった時の手がかり） */
      try {
        var d = {}; d.axlx_rec_ops = { at: Date.now(), tabs: order.length, got: ops ? ops.length : 0, site: siteName, why: _lastOpsWhy || null };
        chrome.storage.local.set(d);
      } catch (_) {}
    }
  } catch (_) {}
  return new Promise(function (resolve) {
    try {
      // 2026-11-12: 録画は**送り終わるまで待つ**（「撮れた」と「保存できた」を同じにする）
      /**
       * 2026-11-14 竹内さん「取り組む」（材料つき記録が 7% しかない）:
       *   ⚠ なぜ操作が取れないのか、Chrome の中（`axlx_rec_ops`）にしか無くて**私が見て直せない**。
       *   → **理由を `ops` に混ぜてDBへ送る**（`k:"diag"` の1件として載せる）。
       *     ⚠ 載せるのは**数と理由の言葉だけ**（操作した中身は入れない）。
       *     ⚠ `ops` が空でも、この1件があるので「なぜ空か」がDBに残る。
       *     学習側は `k:"diag"` を**欄の名前として扱わない**ようにする（`f` が無いので自動的に外れる）。
       */
      var _opsForSend = ops;
      if ((!ops || !ops.length) && _lastOpsWhy) {
        _opsForSend = [{ t: Date.now(), k: "diag", f: null, w: null, why: String(_lastOpsWhy).slice(0, 60) }];
      }
      /**
       * ★ 2026-11-17 録画→改善土台: 送信直前に cs 欠落を埋める。
       *   content が古くても / API が補完する前でも、押す系は pointer を落とさない。
       */
      try {
        if (Array.isArray(_opsForSend)) {
          _opsForSend = _opsForSend.map(function (o) {
            if (!o || typeof o !== "object") return o;
            if (o.cs) return o;
            var w = String(o.w || "");
            var f = String(o.f || "");
            if (/checkbox|radio|button|select|link|label|click/.test(w)
              || /one_city|one_station|one_line|city_code|station|route|go_search|room_layout|絞り込み|検索/.test(f)) {
              return Object.assign({}, o, { cs: "pointer" });
            }
            return o;
          });
        }
      } catch (_) {}
      /**
       * 2026-11-14 竹内さん「足りていない部分や弱い部分はきょうかするようにする」:
       *   ⚠ **同じ画像が延々と撮れている**事に誰も気づけなかった（実測100枚が同一）。
       *   → 新しい列を作らず、**`shot_ops` に `k:"same"` の1件**として「何枚続いたか」を載せる
       *     （DBの変更なし・統括が読める）。
       *   ⚠ 2枚以上続いた時だけ入れる（1枚目は入れない）。
       */
      try {
        if (Number(_shotSameRun) >= 2 && Array.isArray(_opsForSend)) {
          _opsForSend = _opsForSend.concat([{ t: Date.now(), k: "same", f: null, w: null, same: Number(_shotSameRun) }]);
        }
      } catch (_) {}
      _takeShot({ type: "axlx-human-shot", site: siteName || "record", kind: "rec", wait_upload: true, ops: _opsForSend }, function (res) { resolve(res || null); });
    } catch (_) { resolve(null); }
  });
}
async function _recStart() {
  if (_recIsOn()) return { ok: true, already: true, count: _recCount, saved: _recSaved };
  _recCount = 0; _recSaved = 0; _recFailed = 0; _recLastErr = null;
  _recStartedAt = Date.now();
  /**
   * 2026-11-14: **世代を新しくする**（古いループは自分の世代でなくなるので止まる）。
   *   ⚠ 旧は `_recIsOn()` が `_recTimer` だけを見ていたので、Service Worker が起き直すと
   *     「録画していない」と誤判定して**もう1本ループを増やしていた**。
   */
  _recGen = (_recGen || 0) + 1;
  var gen = _recGen;
  try {
    await chrome.storage.local.set({
      axlx_rec_mode: { on: true, started_at: _recStartedAt, gen: gen },
      axlx_rec_stat: { on: true, tried: 0, saved: 0, failed: 0, last_error: null, started_at: _recStartedAt, last_at: null },
    });
  } catch (_) {}
  console.log("[rec] 画面録画モード: 開始（1.5〜3.5秒ごとに撮ります・最長7分・世代" + gen + "）");
  _recTimer = setTimeout(function () { _recTick(gen).catch(function () {}); }, 300);
  return { ok: true, count: 0, saved: 0, max_ms: _REC_MAX_MS };
}
async function _recStop(why) {
  // 2026-11-14: 世代を0に戻す（走っているループは自分の世代でなくなるので止まる）
  _recGen = 0;
  if (_recTimer) { clearTimeout(_recTimer); _recTimer = null; }
  try { await chrome.storage.local.set({ axlx_rec_mode: { on: false, stopped_at: Date.now(), tried: _recCount, saved: _recSaved, failed: _recFailed, why: why || null } }); } catch (_) {}
  try {
    var st = await chrome.storage.local.get(["axlx_rec_stat"]);
    var s = (st && st.axlx_rec_stat) || {};
    await chrome.storage.local.set({
      axlx_rec_stat: {
        on: false, tried: _recCount, saved: _recSaved, failed: _recFailed,
        last_error: _recLastErr || s.last_error || null,
        started_at: s.started_at || _recStartedAt, last_at: Date.now(), why: why || null,
      },
    });
  } catch (_) {}
  console.log("[rec] 画面録画モード: 停止（" + (why || "") + "・試した " + _recCount + "回・保存 " + _recSaved + "枚・失敗 " + _recFailed + "回" + (_recLastErr ? "・理由: " + _recLastErr : "") + "）");
  return { ok: true, count: _recCount, saved: _recSaved, failed: _recFailed, last_error: _recLastErr || null, why: why || null };
}
try {
  chrome.runtime.onMessage.addListener(function (msg, _s, sendResponse) {
    if (!msg) return;
    if (msg.type === "axlx-rec-start") { _recStart().then(function (r) { try { sendResponse(r); } catch (_) {} }); return true; }
    if (msg.type === "axlx-rec-stop") { _recStop("手で止めた").then(function (r) { try { sendResponse(r); } catch (_) {} }); return true; }
    /**
     * 2026-11-12 竹内さん「いまちゃんとろくがされてたかな？」→ ResourceExceeded で保存0枚:
     *   溜まった写真を今すぐ片付ける口（小窓の「写真を片付ける」から呼ぶ）。
     *   ⚠ 消すのは **Chrome の中だけ**。Cloud（Storage）の写真は消さない。
     */
    if (msg.type === "axlx-shot-trim") {
      _trimShots().then(function (n) { try { sendResponse({ ok: true, removed: n }); } catch (_) {} });
      return true;
    }
    if (msg.type !== "axlx-rec-status") return;
    (async function () {
      var st = await chrome.storage.local.get(["axlx_rec_stat", "axlx_rec_mode"]);
      try {
        sendResponse({
          on: _recIsOn(),
          count: _recSaved,
          tried: _recCount,
          saved: _recSaved,
          failed: _recFailed,
          last_error: _recLastErr || null,
          started_at: _recStartedAt,
          max_ms: _REC_MAX_MS,
          remain_ms: _recIsOn() ? _recRemainMs() : 0,
          gap_ms: [_REC_GAP_MIN, _REC_GAP_MAX],
          max_shots: _REC_MAX_SHOTS,
          stat: (st && st.axlx_rec_stat) || null,
          mode: (st && st.axlx_rec_mode) || null,
        });
      } catch (_) {}
    })();
    return true;
  });
} catch (_) {}
// SW が起き直した時: 録画中だったら続ける（止まったまま残らない）
try {
  chrome.storage.local.get(["axlx_rec_mode"]).then(function (st) {
    var m = st && st.axlx_rec_mode;
    if (!m || !m.on) return;
    if (Date.now() - Number(m.started_at || 0) > _REC_MAX_MS) { _recStop("7分"); return; }
    /**
     * 2026-11-14 修正（**これが多重化の原因だった**）:
     *   ⚠ 旧は毎回 `_recTick` の新しいループを起こしていた。
     *     Service Worker は数十秒で止まるので、**起き直すたびに1本増えていた**
     *     （実測: 2分間で392枚・間隔 2ms/17ms・全部 capture_error）。
     *   → **すでに走っている世代があれば何もしない**（`gen` を保存して見分ける）。
     *     走っていなければ（＝本当に止まっていた）**同じ世代を引き継いで**1本だけ起こす。
     */
    var gen = Number(m.gen) || 0;
    if (_recGen > 0) return;                 // すでにこの SW で走っている → 増やさない
    _recGen = gen || ((_recGen || 0) + 1);
    _recStartedAt = Number(m.started_at) || Date.now();
    console.log("[rec] 画面録画モード: SW の起き直し → 続けます（世代" + _recGen + "）");
    _recTimer = setTimeout(function () { _recTick(_recGen).catch(function () {}); }, 500);
  }).catch(function () {});
} catch (_) {}

/**
 * 2026-11-12 竹内さん「いまちゃんとろくがされてたかな？」→ ResourceExceeded（保存0枚）:
 *   起動した時に**溜まりすぎた写真を掃除する**（旧版がフルサイズで貯めた物が 10MB を埋めている）。
 *   これをしないと、直した版でも**空きが無いまま**で保存が失敗し続ける。
 */
try {
  _trimShots().then(function (n) {
    if (n) console.log("[human-shot] 起動時: 古い写真を " + n + "件 整理しました");
  }).catch(function () {});
} catch (_) {}
/**
 * 2026-11-11: 撮った写真の一覧（何枚・どのまとまり・どの操作の後か）。中身（画像）は含めない＝軽い。
 *   ?run_id= で1つのまとまりだけ。?with_data=1 で画像も返す（確認用・重い）。
 */
/**
 * 2026-11-11 竹内さん「画面画像みればわかるのでは」:
 *   撮った写真を **Supabase Storage に上げる**（Chrome の中だけだと外から見られない）。
 *   `/api/human-motion` に画像を付けて送る → サーバーが Storage に置き、表には名前だけ残す。
 *   ・上げるのは1枚ずつ・直列（サーバーを叩きすぎない・順番が崩れない）
 *   ・失敗しても止めない（写真は Chrome の中に残る）
 */
/**
 * 2026-11-11 竹内さん「写真もまだとれていない真の原因をちゃんとみつける。写真の容量も小さく」
 *
 * ⚠ 0枚が続いた本当の理由:
 *   ① 写真は「学習」の中から撮っていた → 自動・AIX では学習しないので**撮られもしない**
 *   ② 送信は**キュー**（`_shotUploadQueue`）を通していた → 大きな `if (msg.type === ...)` の
 *      中に置いてあり、**メッセージのたびに作り直される**。積んだ物が消える事があった
 *   ③ 送る前に縮めていなかった → フルHD の JPEG は 3MB を超え、サーバーが**黙って捨てた**
 *
 * → **キューをやめて、撮ったらその場で縮めて送る**（1本の関数・共有の変数に頼らない）。
 *   縮める: **長辺 1000px・JPEG 40%**（100〜250KB 目安）。
 *   失敗したら**理由を必ず残す**（`axlx_human_shot_upload`）。
 */
var _shotSending = 0;
async function _sendShotNow(job) {
  if (!job || !job.data_url) return { ok: false, error: "no_data" };
  if (_shotSending >= 3) {
    try { chrome.storage.local.set({ axlx_human_shot_upload: { ok: false, error: "busy", at: Date.now() } }); } catch (_) {}
    return { ok: false, error: "busy" };
  }
  _shotSending++;
  try { chrome.storage.local.set({ axlx_human_shot_upload: { ok: null, phase: "sending", at: Date.now() } }); } catch (_) {}
  try {
    const hdr = await _getAutomationKeyHeader();
    let devLabel = null;
    try { devLabel = await _ensureDeviceLabel(); } catch (_) {}
    /**
     * 2026-11-13 竹内さん「ほかに抜けている箇所はあるのか。原因見つけて改善する」:
     *   ⚠ 旧は `motion` を**全部ゼロ**（n:0・kinds:{}・scrolls:{n:0}…）で送っていた。
     *     写真は録画中に数秒ごとに撮る＝**記録の大半がこの形**なので、
     *     写真つきの行には速さ・押す位置・スクロールが**1つも入っていなかった**
     *     （実測: 2944行中 scrolls が 0・scroll_dy が null）。
     *   → **同じタブでその直前に貯まった「動きの癖」を一緒に送る**（写真と動きが結びつく）。
     *   ⚠ `executeScript` を数秒ごとに走らせると重い（録画の間隔を圧迫する）ので、
     *     記録側（page）が持っている**まとめを `axlx-recent-motion` で1回だけ聞く**。
     *     読めない時は今まで通りゼロ（写真だけ）。
     */
    let motion = null;
    try {
      if (typeof job.tab_id === "number") {
        const got = await chrome.tabs.sendMessage(job.tab_id, { type: "axlx-recent-motion" })
          .catch(function () { return null; });
        if (got && got.ok && got.motion && typeof got.motion === "object") motion = got.motion;
      }
    } catch (_) { motion = null; }
    const body = {
      shot_b64: job.data_url,
      motion: motion || { n: 0, kinds: {}, gaps: [], gap_ms: null, fields: [], order: [],
                moves: { n: 0 }, points: { n: 0 }, scrolls: { n: 0 } },
      site: job.site || null,
      mode: job.mode || null,
      shot_taken: true,
      shot_key: null,
      shot_w: job.shot_w || null,
      shot_h: job.shot_h || null,
      install_id: await _snapInstallId(),
      device_label: devLabel,
      ext_version: _extVersion(),
      at: Date.now(),
      shot_meta: { what: job.what, kind: job.kind, x: job.x, y: job.y, run_id: job.run_id, seq: job.seq },
      /**
       * 2026-11-13 竹内さん「写真から学習する。押す場所や押す順番などもりかいできるから」
       *   「おしかたのボタンの仕様の理解の為にも」「自動モードでは実際に人間がおしたようにおすことができる」:
       *   ⚠ 旧は `shot_meta` を送っていたが**サーバーが捨てていた**ので、写真と「どの操作だったか」が
       *     結びついていなかった（＝写真から学習できない）。
       *   → `ops`（押した物の並び・時刻・どの欄か）も一緒に送る。
       *     サーバーは表の `shot_ops` に残し、後で「この画面で次に何を押すか」を写真と突き合わせられる。
       *   ⚠ 送るのは**欄の名前と操作の種類・時刻だけ**（入力した中身・文字は送らない）。
       */
      shot_ops: Array.isArray(job.ops) ? job.ops.slice(0, 80) : null,
    };
    const res = await fetch(SUMORA_BATCH_API + "/api/human-motion", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, hdr),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    let txt = "";
    try { txt = await res.text(); } catch (_) {}
    if (!res.ok) {
      console.warn("[human-shot] 上げられませんでした:", res.status, String(txt).slice(0, 200));
      try { chrome.storage.local.set({ axlx_human_shot_upload: { ok: false, status: res.status, error: String(txt).slice(0, 200), at: Date.now() } }); } catch (_) {}
      return { ok: false, status: res.status, error: String(txt).slice(0, 200) };
    }
    console.log("[human-shot] クラウドに上がりました:", String(txt).slice(0, 120));
    try { chrome.storage.local.set({ axlx_human_shot_upload: { ok: true, status: 200, at: Date.now() } }); } catch (_) {}
    return { ok: true, status: 200 };
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 200);
    console.warn("[human-shot] 上げる時のエラー:", msg);
    try { chrome.storage.local.set({ axlx_human_shot_upload: { ok: false, error: msg, at: Date.now() } }); } catch (_) {}
    return { ok: false, error: msg };
  } finally {
    _shotSending = Math.max(0, _shotSending - 1);
  }
}
function _pumpShotUpload() {
  /* 旧のキュー方式は廃止（_sendShotNow を直接呼ぶ）。互換のため空で残す */
}
if (msg.type === "axlx-human-shot-upload") {
  // 2026-11-11: キューをやめて**その場で送る**（共有の変数に頼らない）
  _sendShotNow({
    data_url: msg.data_url, site: msg.site, what: msg.what, kind: msg.kind,
    x: msg.x, y: msg.y, run_id: msg.run_id, seq: msg.seq,
  }).then(function (r) {
    try { sendResponse({ ok: !!(r && r.ok), error: r && r.error }); } catch (_) {}
  });
  return true;
}

if (msg.type === "axlx-human-shots-list") {  (async () => {
    try {
      // ★ 2.8.378 ③: 丸ごと読まず、索引にある写真のキーだけ読む
      const idx = await _shotIndexEnsure();
      const keys = (idx || []).map(function (e) { return e && e.k; }).filter(function (k) { return typeof k === "string" && k.indexOf("shot_") === 0; }).sort();
      const all = keys.length ? await chrome.storage.local.get(keys) : {};
      const wantRun = typeof msg.run_id === "string" ? msg.run_id : null;
      const list = [];
      for (const k of keys) {
        const v = all[k];
        if (!v) continue;
        if (wantRun && v.run_id !== wantRun) continue;
        const item = { key: k, at: v.at, seq: v.seq, run_id: v.run_id, site: v.site, kind: v.kind, what: v.what, x: v.x, y: v.y, w: v.w, h: v.h };
        if (msg.with_data) item.data = v.data;
        list.push(item);
      }
      // まとまりごとの要約
      const runs = {};
      list.forEach(function (it) {
        const r = it.run_id || "?";
        runs[r] = runs[r] || { run_id: r, n: 0, from: it.at, to: it.at, kinds: {} };
        runs[r].n++;
        runs[r].from = Math.min(runs[r].from, it.at);
        runs[r].to = Math.max(runs[r].to, it.at);
        if (it.kind) runs[r].kinds[it.kind] = (runs[r].kinds[it.kind] || 0) + 1;
      });
      sendResponse({ ok: true, total: list.length, runs: Object.keys(runs).map(function (k) { return runs[k]; }), shots: msg.with_data ? list : list.slice(0, 200) });
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  })();
  return true;
}

  if (msg.type === "axlx-fetch-customer") {    (async () => {
      try {
        // 2.8.377 1人だけ取る（旧は全員 454人・2.55MB を取って探していた。一覧が絞られても見失わない）
        const res = await _timedFetch("customer_id", "https://sumora-ai-ui.vercel.app/api/property-customers?id=" + encodeURIComponent(String(msg.customerId)), { cache: "no-store" });
        const list = await res.json();
        const customer = Array.isArray(list)
          ? list.find(function (x) { return String(x.id) === String(msg.customerId); })
          : null;
        sendResponse({ customer: customer || null });
      } catch (e) {
        console.warn("[bg] axlx-fetch-customer error:", e);
        sendResponse({ customer: null });
      }
    })();
    return true;
  }

  // ── 手動一括検索: popup.jsのチェックボックスで選択した顧客を連続処理 ──────
  // popup.jsはリアプロページリロードで消えるため、ループをbackground.jsに委ねる
  if (msg.type === "axlx-manual-bulk-search") {
    // v2.5.77: 一括検索（拡張がお客様を順に開いて検索・送る）は「光って選択するモード」の間は始めない
    if (_guideOnly()) { console.warn("[manual-bulk-search] 光って選択するモードのため一括検索は始めない"); sendResponse({ ok: false, error: "guide_only" }); return true; }
    var _bulkSite = msg.site;
    var _bulkIds  = Array.isArray(msg.customerIds) ? msg.customerIds : [];
    // 2026-09-18 竹内「一括検索も条件広げて検索でできるようにする」:
    //   _batchAutofill は元から isWide を受ける作りだったのに、ここが常に false を渡していた
    var _bulkIsWide = !!msg.isWide;
    // ★ 2026-11-20: キューの一括・Realtime・手動の一括が同じタブで同時に動くと、お客さんが混ざる → 動いている間は始めない
    if (_batchLoopAlive) {
      console.warn("[manual-bulk-search] 別の一括（キュー）が動いている → 始めない");
      sendResponse({ ok: false, error: "batch_running", kind: "queue" });
      return true;
    }
    // ★ 2.8.274: 前の手の一括が「動いている」ままでも、止められた／固まった／画面で「終わらせて最初から」を選んだ時は引き継いで最初から始める
    (async function () {
      try {
        if (_manualBulkAlive) {
          var _stopReq = !!_batchShouldStop;
          try { var _ss = await chrome.storage.local.get("batchStopRequested"); _stopReq = _stopReq || !!(_ss && _ss.batchStopRequested); } catch (_) {}
          await _bulkQueueLoad();
          var _tw = _bulkTakeoverWhy(msg.force === true, _stopReq);
          if (!_tw) {
            var _p0 = _bulkPhase;
            console.warn("[manual-bulk-search] 別の一括が動いている → 始めない（画面で確かめる）");
            sendResponse({
              ok: false, error: "batch_running", kind: "manual",
              phaseJa: _p0 ? (BULK_PHASE_JA[_p0.phase] || _p0.phase) : "",
              index: _p0 && _p0.index != null ? _p0.index : null, total: _p0 && _p0.total != null ? _p0.total : null,
            });
            return;
          }
          console.warn("[manual-bulk-search] 前の一括を終わらせて最初から始める: " + _tw);
          await _bulkTakeOver(_tw);
        }
        sendResponse({ ok: true, started: true });
        _manualBulkRun({ site: _bulkSite, ids: _bulkIds, isWide: _bulkIsWide, startIndex: 0, resume: false, why: "popup" });
      } catch (_te) {
        try { sendResponse({ ok: false, error: String((_te && _te.message) || _te).slice(0, 80) }); } catch (_) {}
      }
    })();
    return true;
  }

  // ── 見積書自動モード: 開いている物件詳細タブをスクレイプ ─────────────────
  if (msg.type === "axlx-estimate-auto") {
    var _site = msg.site || "unknown";
    (async function() {
      try {
        var allTabs = await chrome.tabs.query({});
        var realproDetailTabs = allTabs.filter(function(t) {
          return t.url && t.url.includes("realnetpro.com") &&
            (t.url.includes("room_detail") || t.url.includes("/detail"));
        });
        var itandiDetailTabs = allTabs.filter(function(t) {
          return t.url && t.url.includes("itandibb.com") && t.url.includes("rent_rooms");
        });
        var targetTabs = [];
        if (_site === "realnetpro") {
          targetTabs = realproDetailTabs.length > 0 ? realproDetailTabs :
            allTabs.filter(function(t) { return t.url && t.url.includes("realnetpro.com"); });
        } else if (_site === "itandi") {
          targetTabs = itandiDetailTabs.length > 0 ? itandiDetailTabs :
            allTabs.filter(function(t) { return t.url && t.url.includes("itandibb.com"); });
        } else {
          targetTabs = realproDetailTabs.concat(itandiDetailTabs);
          if (targetTabs.length === 0) {
            targetTabs = allTabs.filter(function(t) {
              return t.url && (t.url.includes("realnetpro.com") || t.url.includes("itandibb.com"));
            });
          }
        }
        if (targetTabs.length === 0) {
          sendResponse({ ok: false, error: "リアプロ/itandiの物件詳細ページが見つかりません。物件詳細ページを開いてからお試しください。" });
          return;
        }
        var targetTab = targetTabs.sort(function(a, b) {
          return ((b.lastAccessed || 0) - (a.lastAccessed || 0));
        })[0];
        var isRealpro = !!(targetTab.url && targetTab.url.includes("realnetpro.com"));
        var estimateTabId = targetTab.id;
        if (!estimateTabId) { sendResponse({ ok: false, error: "タブIDが取得できません" }); return; }
        var scrapeResults = await chrome.scripting.executeScript({
          target: { tabId: estimateTabId },
          world: "MAIN",
          func: function() {
            var lines = [];
            var titleEl = document.querySelector("h1, h2, .property-name, .room-name, .building-name");
            if (titleEl) lines.push("物件名: " + titleEl.innerText.trim());
            document.querySelectorAll("table").forEach(function(table) {
              table.querySelectorAll("tr").forEach(function(row) {
                var ths = Array.from(row.querySelectorAll("th"));
                var tds = Array.from(row.querySelectorAll("td"));
                if (ths.length > 0 && tds.length > 0) {
                  ths.forEach(function(th, i) {
                    var val = tds[i] ? tds[i].innerText.trim() : "";
                    var label = th.innerText.trim();
                    if (label && val && val.length < 300) lines.push(label + ": " + val);
                  });
                } else if (tds.length >= 2 && ths.length === 0) {
                  for (var i = 0; i < tds.length - 1; i += 2) {
                    var l = tds[i].innerText.trim();
                    var v = tds[i + 1].innerText.trim();
                    if (l && v && v.length < 300) lines.push(l + ": " + v);
                  }
                }
              });
            });
            document.querySelectorAll("dl").forEach(function(dl) {
              var dts = Array.from(dl.querySelectorAll("dt"));
              var dds = Array.from(dl.querySelectorAll("dd"));
              dts.forEach(function(dt, i) {
                if (dds[i]) {
                  var l = dt.innerText.trim();
                  var v = dds[i].innerText.trim();
                  if (l && v && v.length < 300) lines.push(l + ": " + v);
                }
              });
            });
            return lines.filter(function(x) { return x.trim().length > 0; }).join("\n");
          }
        });
        var pageText = (scrapeResults && scrapeResults[0] && scrapeResults[0].result) || "";
        var page2Text = "";
        if (isRealpro) {
          try {
            var currentUrl = targetTab.url || "";
            var page2Url = currentUrl.includes("page=") ?
              currentUrl.replace(/page=\d+/, "page=2") :
              currentUrl + (currentUrl.includes("?") ? "&" : "?") + "page=2";
            var page2Results = await chrome.scripting.executeScript({
              target: { tabId: estimateTabId },
              world: "MAIN",
              func: function(url) {
                return fetch(url, { credentials: "include" })
                  .then(function(r) { return r.text(); })
                  .then(function(html) {
                    var parser = new DOMParser();
                    var doc = parser.parseFromString(html, "text/html");
                    var lines = [];
                    doc.querySelectorAll("table tr").forEach(function(row) {
                      var ths = Array.from(row.querySelectorAll("th"));
                      var tds = Array.from(row.querySelectorAll("td"));
                      if (ths.length > 0 && tds.length > 0) {
                        ths.forEach(function(th, i) {
                          var val = tds[i] ? tds[i].innerText.trim() : "";
                          var label = th.innerText.trim();
                          if (label && val && val.length < 300) lines.push(label + ": " + val);
                        });
                      }
                    });
                    return lines.join("\n");
                  })
                  .catch(function() { return ""; });
              },
              args: [page2Url]
            });
            page2Text = (page2Results && page2Results[0] && page2Results[0].result) || "";
          } catch (_) { /* page2取得失敗は無視 */ }
        }
        var siteName = isRealpro ? "リアプロ" : "itandi";
        var fullText = "【" + siteName + " 物件詳細】\n" + pageText;
        if (page2Text) fullText += "\n\n【" + siteName + " 次ページ詳細】\n" + page2Text;
        if (!pageText) {
          sendResponse({ ok: false, error: "ページから情報を取得できませんでした。詳細ページを開いているか確認してください。" });
          return;
        }
        sendResponse({ ok: true, text: fullText });
      } catch (e) {
        console.error("[axlx-estimate-auto] error:", e);
        sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
      }
    })();
    return true;
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // axlx-estimate-realpro-search
  // リアプロ main.php でフリーワード検索 → 号室マッチ行のhref取得 → 詳細タブ開いて
  // 「客付業者様へ」セクションを抽出 → 補足情報フィールドに注入
  // ──────────────────────────────────────────────────────────────────────────────
  if (msg.type === "axlx-estimate-realpro-search") {
    var _epPropName = (msg.propertyName || "").trim();
    var _epRoomNum  = (msg.roomNumber   || "").trim();

    if (!_epPropName) {
      sendResponse({ ok: false, error: "物件名が指定されていません" });
      return true;
    }

    (async function() {
      try {
        // 2026-09-25（webapp-bridge の文法の誤りを直して見積書の画面からもここへ来るようになった）:
        //   この後 main.php のタブでフリーワード検索を押す。キューの一括（batchRunning のロック中）が同じタブで
        //   検索している最中に押すと、そのお客様の検索条件が壊れる → ロック中は断る（ポップアップからの時も同じ）
        var _epLockSt = await chrome.storage.local.get("batchRunning");
        var _epLock = _epLockSt.batchRunning;
        var _epLockAt = (typeof _epLock === "object" && _epLock) ? _epLock.startedAt : 0;
        if (_epLockAt && Date.now() - _epLockAt < BATCH_LOCK_TTL_MS) {
          sendResponse({ ok: false, error: "物件の一括検索の実行中です。終わってからもう一度お試しください。" });
          return;
        }
        var MAIN_PHP_URL = "https://www.realnetpro.com/main.php";

        // ── Step 1: リアプロ main.php タブを探す or 作成 ───────────────────────
        var _epAllTabs = await chrome.tabs.query({});

        // main.php 上のタブを優先（page-script.js が注入されているため）
        var _epMainTab = _epAllTabs
          .filter(function(t) { return t.url && t.url.startsWith(MAIN_PHP_URL); })
          .sort(function(a, b) { return (b.lastAccessed || 0) - (a.lastAccessed || 0); })[0];

        if (!_epMainTab) {
          // main.php 以外の realnetpro タブがあればそこへナビゲート
          var _epAnyReal = _epAllTabs.find(function(t) {
            return t.url && t.url.includes("realnetpro.com") && !t.url.includes("room_detail");
          });
          if (_epAnyReal) {
            await chrome.tabs.update(_epAnyReal.id, { url: MAIN_PHP_URL, active: false });
            _epMainTab = { id: _epAnyReal.id };
          } else {
            _epMainTab = await chrome.tabs.create({ url: MAIN_PHP_URL, active: false });
          }
          await _batchWaitForTabComplete(_epMainTab.id);
          // page-script.js が document_start → document_idle で注入されるまで待機
          await new Promise(function(r) { setTimeout(r, _settleMs(2500)); });
        }

        var _epListTabId = _epMainTab.id;

        // ── Step 2: page-script.js へ window.postMessage でフリーワード検索を指示 ──
        await chrome.scripting.executeScript({
          target: { tabId: _epListTabId },
          world: "MAIN",
          func: function(propName, roomNum) {
            window.__axlxEstimateSearchResult = undefined;
            window.postMessage({
              from: "axlx-realpro-freeword-search",
              propertyName: propName,
              roomNumber: roomNum,
            }, "*");
          },
          args: [_epPropName, _epRoomNum],
        });

        // ── Step 3: page-script.js が検索ボタンをクリックしたか確認（triggered フラグ, 最大6秒）
        var _epTriggered = false;
        for (var _ep1 = 0; _ep1 < 12; _ep1++) {
          await new Promise(function(r) { setTimeout(r, _pollMs(500)); });
          try {
            var _epTrigPoll = await chrome.scripting.executeScript({
              target: { tabId: _epListTabId },
              world: "MAIN",
              func: function() { return window.__axlxEstimateSearchResult; },
            });
            var _epTrigRes = _epTrigPoll && _epTrigPoll[0] && _epTrigPoll[0].result;
            if (_epTrigRes && _epTrigRes.triggered) { _epTriggered = true; break; }
            if (_epTrigRes && _epTrigRes.ok === false) {
              // page-script.js がエラーを設定した（フリーワード欄や検索ボタンが見つからない等）
              sendResponse({ ok: false, error: _epTrigRes.error || "フリーワード検索の起動に失敗しました" });
              return;
            }
          } catch (_) { /* ページ遷移中に executeScript が一時的に失敗することがある */ }
        }
        if (!_epTriggered) {
          sendResponse({ ok: false, error: "フリーワード検索が開始されませんでした（page-script.jsが応答しません。リアプロ main.php が開かれているか確認してください）" });
          return;
        }

        // ── Step 4: room_detail タブ監視 + 号室行の「詳細」ボタンクリック ─────────
        // DevTools確認済み（2026-08-11）:
        // 詳細ボタンは <a class="hide_text hide_detail" href="#" target="_blank">詳細</a>
        // → target="_blank" でブラウザが room_detail.php?id=...&gr=... を新タブで開く
        // → window.open は呼ばれないため URL は取得不可。chrome.tabs.onUpdated で捕捉する。
        var _epDetailTabId = null;
        var _epTabFound = false;
        var _epRoomNumEsc = _epRoomNum.replace(/号室?$/, "").trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        var _epTabUpdatedL = function(tabId, changeInfo, tab) {
          if (_epTabFound) return;
          var url = (tab && tab.url) || (changeInfo && changeInfo.url) || "";
          if (url.includes("room_detail.php") && changeInfo.status === "complete") {
            _epTabFound = true;
            _epDetailTabId = tabId;
          }
        };
        chrome.tabs.onUpdated.addListener(_epTabUpdatedL);

        // ── Step 5: 号室に一致する行の「詳細」ボタンをクリック（最大25秒ポーリング）
        var _epClicked = false;
        for (var _ep2 = 0; _ep2 < 50 && !_epClicked; _ep2++) {
          await new Promise(function(r) { setTimeout(r, _pollMs(500)); });
          try {
            var _epClickRes = await chrome.scripting.executeScript({
              target: { tabId: _epListTabId },
              world: "MAIN",
              func: function(roomReStr) {
                var roomRe = new RegExp(roomReStr);
                var ROW_SELS = [
                  "table.result-list tbody tr",
                  "table.list tbody tr",
                  ".room-list tr",
                  "tbody tr",
                ];
                for (var sel of ROW_SELS) {
                  var rows = Array.from(document.querySelectorAll(sel));
                  for (var row of rows) {
                    if (!roomRe.test(row.innerText || row.textContent || "")) continue;
                    // class="hide_text hide_detail" target="_blank" のリンクをクリック
                    var detailLink = Array.from(row.querySelectorAll("a")).find(function(a) {
                      return (a.innerText || "").trim() === "詳細";
                    });
                    if (detailLink) {
                      detailLink.click();
                      return true;
                    }
                  }
                }
                return false;
              },
              args: ["(?<![0-9])" + _epRoomNumEsc + "(?![0-9])"],
            });
            _epClicked = !!(_epClickRes && _epClickRes[0] && _epClickRes[0].result);
          } catch (_) { /* ページ遷移中の一時エラーは無視 */ }
        }

        if (!_epClicked) {
          chrome.tabs.onUpdated.removeListener(_epTabUpdatedL);
          sendResponse({ ok: false, error: "号室「" + _epRoomNum + "」が検索結果に見つかりませんでした（物件名: " + _epPropName + "）" });
          return;
        }

        // room_detail タブが開いてロード完了するまで待つ（最大20秒）
        for (var _ep3 = 0; _ep3 < 40 && !_epDetailTabId; _ep3++) {
          await new Promise(function(r) { setTimeout(r, _pollMs(500)); });
        }
        chrome.tabs.onUpdated.removeListener(_epTabUpdatedL);

        if (!_epDetailTabId) {
          sendResponse({ ok: false, error: "詳細ページ（room_detail.php）が開きませんでした。リアプロにログインしているか確認してください。" });
          return;
        }
        await new Promise(function(r) { setTimeout(r, _settleMs(500)); });

        // ── Step 6: 「客付業者様へ」セクションの innerText を抽出 ────────────────
        // リアプロ詳細ページは page=1 と page=2 に分割されている場合がある。
        // まず現在のページ（page=1 相当）でセクションを探し、
        // 見つからなければ page=2 を fetch して探す。
        var _epExtract = await chrome.scripting.executeScript({
          target: { tabId: _epDetailTabId },
          world: "MAIN",
          func: function() {
            function extractBrokerSection(doc) {
              // 戦略1: 「客付業者」を含む見出し要素 → その親コンテナ
              var headings = Array.from(doc.querySelectorAll("h1,h2,h3,h4,th,dt,strong,b,td"));
              for (var h of headings) {
                var ht = (h.innerText || h.textContent || "").trim();
                if (!ht.includes("客付")) continue;
                var container = h.closest("section,article,table,dl,.block,.section,.card") || h.parentElement;
                if (!container) continue;
                var text = (container.innerText || "")
                  .replace(/[ \t]+/g, " ")
                  .replace(/\n{3,}/g, "\n\n")
                  .trim();
                if (text && text.length > 5) return text;
              }
              // 戦略2: 「客付業者」を含むテキストノードを持つ末端要素を収集
              var blocks = Array.from(doc.querySelectorAll("p,li,dd,span,div")).filter(function(el) {
                return el.children.length === 0 && (el.innerText || "").includes("客付");
              });
              if (blocks.length > 0) {
                return blocks.map(function(b) { return b.innerText.trim(); }).join("\n");
              }
              return null;
            }

            var text = extractBrokerSection(document);
            if (text) return { text: "【客付業者様へ】\n" + text, page2Url: null };

            // page=2 が必要な場合: URLを構築して返す（fetchはMAIN worldで実施）
            var currentUrl = location.href;
            var page2Url = currentUrl.includes("page=")
              ? currentUrl.replace(/page=\d+/, "page=2")
              : currentUrl + (currentUrl.includes("?") ? "&" : "?") + "page=2";
            return { text: null, page2Url: page2Url };
          },
        });

        var _epExtractRes = _epExtract && _epExtract[0] && _epExtract[0].result;
        var _epBrokerText = _epExtractRes && _epExtractRes.text;

        // page=1 で見つからなければ page=2 を fetch
        if (!_epBrokerText && _epExtractRes && _epExtractRes.page2Url) {
          var _epPage2 = await chrome.scripting.executeScript({
            target: { tabId: _epDetailTabId },
            world: "MAIN",
            func: function(url) {
              return fetch(url, { credentials: "include" }).then(function(r) { return r.text(); }).then(function(html) {
                var doc = new DOMParser().parseFromString(html, "text/html");
                var headings = Array.from(doc.querySelectorAll("h1,h2,h3,h4,th,dt,strong,b,td"));
                for (var h of headings) {
                  var ht = (h.innerText || h.textContent || "").trim();
                  if (!ht.includes("客付")) continue;
                  var container = h.closest("section,article,table,dl,.block,.section") || h.parentElement;
                  if (!container) continue;
                  var text = (container.innerText || "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
                  if (text && text.length > 5) return text;
                }
                return null;
              }).catch(function() { return null; });
            },
            args: [_epExtractRes.page2Url],
          });
          var _epPage2Text = _epPage2 && _epPage2[0] && _epPage2[0].result;
          if (_epPage2Text) {
            _epBrokerText = "【客付業者様へ（詳細2ページ目）】\n" + _epPage2Text;
          }
        }

        // ── Step 7: 詳細タブを閉じる ─────────────────────────────────────────────
        // _epListTabId と同じタブになっていた場合（target="_blank"が効かなかった等）は閉じない
        if (_epDetailTabId !== _epListTabId) {
          await chrome.tabs.remove(_epDetailTabId).catch(function() {});
        }

        if (!_epBrokerText) {
          sendResponse({ ok: false, error: "詳細ページ（room_detail.php）に「客付業者様へ」セクションが見つかりませんでした。" });
          return;
        }

        // fromPopup の場合: supplementaryText を storage に保存し、見積書ページを開く
        if (msg.fromPopup) {
          await chrome.storage.local.set({ axlx_pending_supplementary: _epBrokerText, axlx_pending_supplementary_at: Date.now() });
          await chrome.tabs.create({ url: "https://sumora-ai-ui.vercel.app/estimate?pendingSupp=1", active: true });
        }

        sendResponse({ ok: true, text: _epBrokerText });
      } catch (err) {
        sendResponse({ ok: false, error: "エラー: " + String(err) });
      }
    })();
    return true; // async sendResponse
  }

  // ── ポップアップ経由で保存された supplementaryText を返す ────────────────
  if (msg.type === "axlx-get-pending-supplementary") {
    // 2026-09-25: webapp-bridge が6週間 SyntaxError で、ここは1回も呼ばれていなかった＝保存した補足情報が読まれずに残っている。
    //   直した後の最初の見積書の画面に何週間も前の物件の「客付業者様へ」が入らないよう、保存から10分以内の物だけ渡す
    //   （時刻の無い古い形も渡さない）。渡さなかった物も、渡した物も、ここで消す。
    chrome.storage.local.get(["axlx_pending_supplementary", "axlx_pending_supplementary_at"], function(result) {
      var text = result.axlx_pending_supplementary || null;
      var at = result.axlx_pending_supplementary_at || 0;
      var fresh = !!(text && at && Date.now() - at < 10 * 60 * 1000);
      if (text || at) chrome.storage.local.remove(["axlx_pending_supplementary", "axlx_pending_supplementary_at"]);
      sendResponse({ ok: fresh, text: fresh ? text : null });
    });
    return true; // async sendResponse
  }

  // ── WebApp から直接スクレイプ+比較トリガー ──────────────────────────────
  // WebApp の UI から「物件を比較」ボタンを押すと送られるメッセージ。
  // 既存の _webappAutofill でリアプロを検索条件付きで開いた後、
  // 全ページをスクレイプして /api/compare-properties に POST する。
  if (msg.type === "axlx-scrape-and-compare") {
    const { customerId, conditions } = msg;
    // ★ 2.8.328: axlx-webapp-search と同じ関所。一括の途中・邪魔しない窓の間は、別のお客さんへの切り替え・main.php への移動をしない
    if (_manualBulkAlive || _quietNow()) {
      var _qwc = _quietDefer("webapp_compare", "cid=" + String(customerId || "").slice(0, 8));
      sendResponse({
        ok: false,
        error: "bulk_busy",
        message: "一括検索の途中（" + (_qwc ? _qwc.kind : "一括中") + "）なので、今は物件の比較をしません。一括が終わってから押し直してください。",
      });
      return true;
    }
    (async () => {
      try {
        var scrapedCount = await _runScrapeAndCompare(customerId, conditions);
        sendResponse({ ok: true, count: scrapedCount });
      } catch (e) {
        console.error("[axlx-scrape-and-compare] error:", e);
        sendResponse({ ok: false, error: String(e.message) });
      }
    })();
    return true;
  }

  return false;
});

// ===== 自動化バッチ検索 =====
const SUMORA_BATCH_API = "https://sumora-ai-ui.vercel.app";

/**
 * ★ 2.8.378 ⑦-2 竹内さん「詰まることも結構ある」: 詰まった時に「どの API を何秒待ったか」を残す。
 *   拡張が呼ぶ API（判定・送付済み・pending・学びの束・お客様）の名前・秒・結果（ok／http_xxx／timeout／error）を輪（最新30件）に持つ。
 *   心拍（1分）ごとに、開いている点検の回へ「2秒以上かかった物・失敗した物」を1行（dl:api_wait）で足す（止まった回にも残る）。
 *   _timedFetch は返りのヘッダーまでの秒。本体が大きい物（学びの束）は _timedFetchJson で本体を読み終えるまでの秒。
 */
var API_WAIT_RING_MAX = 30;
var API_WAIT_SLOW_MS = 2000;
var _apiWaitRing = [];
var _apiWaitWrittenAt = 0;
/**
 * ★ 2.8.379 本番の止まり 12/13〜20（24回）: 多くは裏（SW）が落ちて一括ループが消えた回。落ちると上の輪も消え、
 *   「何を待っている最中に落ちたか」が残らなかった。
 *   → 3秒を超えて続いている待ち（API・資料の取り込み・送付）だけ chrome.storage.session に置き、
 *     起き直した時に開いている回へ1行（sw_lost_inflight）。短い待ちは書かない（軽さを保つ）。
 */
var SW_INFLIGHT_KEY = "axlx_sw_inflight";
var SW_INFLIGHT_PERSIST_MS = 3000;
var _swInflight = new Map();
var _swInflightSeq = 0;
var _swInflightWritten = false;
var _swInflightT = null;
function _swInflightPersist() {
  try {
    var now = Date.now();
    var list = [];
    var soonest = null;
    _swInflight.forEach(function (v) {
      var age = now - v.at;
      if (age >= SW_INFLIGHT_PERSIST_MS) list.push({ n: v.n, at: v.at });
      else if (soonest == null || SW_INFLIGHT_PERSIST_MS - age < soonest) soonest = SW_INFLIGHT_PERSIST_MS - age;
    });
    if (soonest != null && !_swInflightT) _swInflightT = setTimeout(function () { _swInflightT = null; _swInflightPersist(); }, soonest + 50);
    if (!list.length) {
      if (_swInflightWritten) { _swInflightWritten = false; chrome.storage.session.remove(SW_INFLIGHT_KEY); }
      return;
    }
    _swInflightWritten = true;
    var o = {};
    o[SW_INFLIGHT_KEY] = { at: now, list: list.slice(0, 8) };
    chrome.storage.session.set(o);
  } catch (_) {}
}
function _swInflightStart(name) {
  var id = ++_swInflightSeq;
  try {
    _swInflight.set(id, { n: String(name || "?").slice(0, 16), at: Date.now() });
    if (!_swInflightT) _swInflightT = setTimeout(function () { _swInflightT = null; _swInflightPersist(); }, SW_INFLIGHT_PERSIST_MS + 50);
  } catch (_) {}
  return id;
}
function _swInflightEnd(id) {
  try {
    _swInflight.delete(id);
    if (_swInflightWritten) _swInflightPersist();
  } catch (_) {}
}
/** 起き直した時の1行: 前の裏の最後の心拍・待っていた物・段・版（無ければ ""） */
function _swLostNote(inflight, beatAt, phase, prevVer, curVer) {
  var now = Date.now();
  var parts = [];
  if (beatAt) parts.push("最後の心拍 " + Math.round((now - Number(beatAt)) / 1000) + "秒前");
  var list = inflight && Array.isArray(inflight.list) ? inflight.list : [];
  if (list.length) {
    var w = list.map(function (e) {
      var held = Math.round(((Number(inflight.at) || now) - Number(e.at)) / 1000);
      return String(e.n) + " " + held + "s以上";
    });
    parts.push("待っていた物 " + w.join(","));
  } else if (beatAt) parts.push("3秒を超える待ちは無し");
  if (phase) parts.push("段=" + String(phase).slice(0, 24));
  if (prevVer && curVer && prevVer !== curVer) parts.push("版 " + prevVer + "→" + curVer + "（再読み込み）");
  return parts.join("・").slice(0, 160);
}
function _apiWaitPush(name, ms, result, srvMs) {
  try {
    _apiWaitRing.push({ name: String(name || "?").slice(0, 16), ms: Math.max(0, Math.round(Number(ms) || 0)), r: String(result || "?").slice(0, 16), srv: srvMs != null && Number.isFinite(Number(srvMs)) ? Math.round(Number(srvMs)) : null, at: Date.now() });
    if (_apiWaitRing.length > API_WAIT_RING_MAX) _apiWaitRing.splice(0, _apiWaitRing.length - API_WAIT_RING_MAX);
  } catch (_) {}
  try { _apiStatNote(name, ms, result); } catch (_) {}
}
function _apiWaitResultOf(e) {
  var n = e && e.name;
  return (n === "TimeoutError" || n === "AbortError") ? "timeout" : "error";
}
async function _timedFetch(name, url, opts) {
  var t0 = Date.now();
  var fid = _swInflightStart(name);
  try {
    var res = await fetch(url, opts);
    _apiWaitPush(name, Date.now() - t0, res && res.ok ? "ok" : "http_" + (res ? res.status : "?"));
    return res;
  } catch (e) {
    _apiWaitPush(name, Date.now() - t0, _apiWaitResultOf(e));
    throw e;
  } finally {
    _swInflightEnd(fid);
  }
}
/** 本体まで読む（束など大きい物）。返りは { res, json }（json は読めなければ null） */
async function _timedFetchJson(name, url, opts) {
  var t0 = Date.now();
  var res = null;
  var fid = _swInflightStart(name);
  try {
    res = await fetch(url, opts);
    if (!res.ok) { _apiWaitPush(name, Date.now() - t0, "http_" + res.status); return { res: res, json: null }; }
    var json = await res.json();
    _apiWaitPush(name, Date.now() - t0, "ok");
    return { res: res, json: json };
  } catch (e) {
    _apiWaitPush(name, Date.now() - t0, _apiWaitResultOf(e));
    throw e;
  } finally {
    _swInflightEnd(fid);
  }
}
/** 判定の返りのサーバーの中の時間（ms）を、直前の judge の行に添える */
function _apiWaitNoteServerMs(name, srvMs) {
  try {
    for (var i = _apiWaitRing.length - 1; i >= 0; i--) {
      if (_apiWaitRing[i].name === name) { _apiWaitRing[i].srv = Number.isFinite(Number(srvMs)) ? Math.round(Number(srvMs)) : null; return; }
    }
  } catch (_) {}
}
/** 学びの束の読み直し1回: 版の確認（learn_head）と本体（learn_body／learn_all）の秒を分けて、2秒以上なら開いている回へ1行 */
function _learnRefreshTimingStep(t0, r) {
  var total = Date.now() - t0;
  var headMs = 0, bodyMs = 0, bad = [];
  for (var i = _apiWaitRing.length - 1; i >= 0; i--) {
    var e = _apiWaitRing[i];
    if (e.at < t0) break;
    if (e.name === "learn_head") headMs += e.ms;
    else if (e.name === "learn_body" || e.name === "learn_all") bodyMs += e.ms;
    else continue;
    if (e.r !== "ok") bad.push(e.name + ":" + e.r);
  }
  if (total < API_WAIT_SLOW_MS && !bad.length) return;
  var res = !r ? "結果なし" : r.ok === false ? "失敗" : r.skipped ? "取らず " + String(r.skipped).slice(0, 20) : "取込";
  var line = "全" + (total / 1000).toFixed(1) + "s 版" + (headMs / 1000).toFixed(1) + "s 本体" + (bodyMs / 1000).toFixed(1) + "s " + res + (bad.length ? " " + bad.join(",") : "");
  try {
    if (!_auditTracker || !_auditTracker.listOpen) return;
    (_auditTracker.listOpen() || []).forEach(function (run) {
      var rid = run && (run.run_id || run.runId);
      if (rid) _auditStep(rid, "dl:learn_refresh_ms", line.slice(0, 160));
    });
  } catch (_) {}
}
/** 「2秒以上かかった物・失敗した物」を新しい順に1行（sinceAt より後だけ）。無ければ "" */
function _apiWaitLine(sinceAt) {
  var since = Number(sinceAt) || 0;
  var out = [];
  for (var i = _apiWaitRing.length - 1; i >= 0; i--) {
    var e = _apiWaitRing[i];
    if (e.at <= since) break;
    if (e.ms < API_WAIT_SLOW_MS && e.r === "ok") continue;
    out.push(e.name + " " + (e.ms / 1000).toFixed(1) + "s " + e.r + (e.srv != null ? " srv" + (e.srv / 1000).toFixed(1) + "s" : ""));
  }
  return out.join(" | ").slice(0, 160);
}
/** 心拍から: 開いている点検の回へ dl:api_wait を1行（前に書いた後の物だけ・無ければ書かない） */
function _apiWaitFlushToOpenRuns() {
  try {
    var line = _apiWaitLine(_apiWaitWrittenAt);
    if (!line) return false;
    if (!_auditTracker || !_auditTracker.listOpen) return false;
    var runs = _auditTracker.listOpen() || [];
    if (!runs.length) return false;
    runs.forEach(function (r) {
      var rid = r && (r.run_id || r.runId);
      if (rid) _auditStep(rid, "dl:api_wait", line);
    });
    _apiWaitWrittenAt = Date.now();
    return true;
  } catch (_) { return false; }
}

/**
 * ★ 2.8.390: 自動の点検の回が無い時も、API の失敗・遅さを10分に1行残す。
 *   輪（最新30件）とは別に名前ごとの数を持ち、遅い物も失敗も無い10分は送らない。
 *   送るのは API の名前・回数・ms・http の番号・版だけ。
 */
var API_STAT_EVERY_MS = 10 * 60 * 1000;
var _apiStat = null;
var _apiStatPostedAt = 0;
function _apiStatState() {
  var S = self.AxlxApiWaitSummary;
  if (!_apiStat && S) _apiStat = S.emptyState();
  return _apiStat;
}
function _apiStatNote(name, ms, result) {
  var S = self.AxlxApiWaitSummary;
  var st = _apiStatState();
  if (S && st) S.noteApi(st, name, ms, result);
}
function _apiStatNoteError(text) {
  var S = self.AxlxApiWaitSummary;
  var st = _apiStatState();
  if (S && st) S.noteError(st, text);
}
function _apiStatSite() {
  var s = String((_searchWatch && _searchWatch.lastSearchSite) || "");
  if (s === "realnetpro") s = "realpro";
  if (s === "realpro" || s === "itandi" || s === "reins") return s;
  return "";
}
async function _apiStatMaybePost() {
  var S = self.AxlxApiWaitSummary;
  var st = _apiStatState();
  if (!S || !st) return false;
  var now = Date.now();
  if (_apiStatPostedAt && now - _apiStatPostedAt < API_STAT_EVERY_MS) return false;
  var line = S.buildLine(st, { ver: _extVersion(), site: _apiStatSite(), windowMin: 10 });
  if (!line) return false;
  _apiStatPostedAt = now;
  _apiStat = S.emptyState();
  try {
    var body = { category: "other", content: String(line).slice(0, 800) };
    var site = _apiStatSite();
    if (site) body.site = site;
    await fetch(SUMORA_BATCH_API + "/api/chrome-extension-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch (_) {}
  return true;
}
try {
  var _apiSumBoot = self.AxlxApiWaitSummary && self.AxlxApiWaitSummary.selfCheck();
  if (_apiSumBoot && !_apiSumBoot.ok) console.warn("[api] summary self-check failed");
} catch (_) {}
try {
  self.addEventListener("error", function (ev) {
    try { _apiStatNoteError(ev && (ev.message || (ev.error && ev.error.message))); } catch (_) {}
  });
  self.addEventListener("unhandledrejection", function (ev) {
    try {
      var r = ev && ev.reason;
      _apiStatNoteError(r && r.message ? r.message : String(r || ""));
    } catch (_) {}
  });
} catch (_) {}

// ── Supabase Realtime WebSocket（スマホ→拡張 リアルタイムコマンド配信）─────────────────
// スマホからボタンを押したとき、30秒ポーリングを待たずに即座に拡張に届けるための双方向チャンネル
var _SB_WS_URL       = "wss://wfwsmwxakhyxobytszoq.supabase.co/realtime/v1/websocket?apikey=sb_publishable_0MBDxmVGZHFnjWX79QzKlw_x6sT1w4N&vsn=1.0.0";
var _SB_CMD_CHANNEL  = "realtime:ext-commands";  // スマホ → 拡張（コマンド受信）
var _SB_RES_CHANNEL  = "realtime:ext-results";   // 拡張 → スマホ（結果配信）
var _sbWs            = null;
var _sbWsRef         = 0;
var _sbHbTimer       = null;
var _sbCmdJoined     = false;
var _sbResJoined     = false;

function _sbSend(obj) {
  if (_sbWs && _sbWs.readyState === WebSocket.OPEN) {
    try { _sbWs.send(JSON.stringify(obj)); } catch(_) { /* ignore */ }
  }
}

function _sbConnect() {
  if (_sbWs && (_sbWs.readyState === WebSocket.OPEN || _sbWs.readyState === WebSocket.CONNECTING)) return;
  _sbCmdJoined = false; _sbResJoined = false;
  try {
    _sbWs = new WebSocket(_SB_WS_URL);
    _sbWs.onopen = function() {
      console.log("[SB-RT] Supabase Realtime 接続");
      // ext-commands（受信）と ext-results（送信）の両チャンネルに参加
      _sbSend({ topic: _SB_CMD_CHANNEL, event: "phx_join", payload: { config: { broadcast: { ack: false, self: false } } }, ref: String(++_sbWsRef), join_ref: "cmd" });
      _sbSend({ topic: _SB_RES_CHANNEL, event: "phx_join", payload: { config: { broadcast: { ack: false, self: false } } }, ref: String(++_sbWsRef), join_ref: "res" });
      // ハートビート 25秒ごと（Supabase の 30秒タイムアウト前に送る + SW を起こし続ける）
      if (_sbHbTimer) clearInterval(_sbHbTimer);
      _sbHbTimer = setInterval(function() {
        _sbSend({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++_sbWsRef) });
      }, 25000);
    };
    _sbWs.onmessage = function(ev) {
      try {
        var msg = JSON.parse(ev.data);
        // チャンネル参加確認
        if (msg.event === "phx_reply" && msg.payload && msg.payload.status === "ok") {
          if (msg.topic === _SB_CMD_CHANNEL) { _sbCmdJoined = true; console.log("[SB-RT] ext-commands 参加完了"); }
          if (msg.topic === _SB_RES_CHANNEL) { _sbResJoined = true; console.log("[SB-RT] ext-results 参加完了"); }
        }
        // スマホからのコマンドを受信 → 即時実行
        if (msg.topic === _SB_CMD_CHANNEL && msg.event === "broadcast" && msg.payload && msg.payload.event === "scrape_command") {
          _sbHandleCommand(msg.payload.payload || {});
        }
        // スマホのストップボタンからのストップ信号 → バッチループを中断するフラグをセット
        if (msg.topic === _SB_CMD_CHANNEL && msg.event === "broadcast" && msg.payload && msg.payload.event === "stop_command") {
          console.log("[SB-RT] stop_command 受信 → _batchShouldStop = true");
          _batchShouldStop = true; // Fix 2: 同期フラグを即時セット
          chrome.storage.local.set({ batchStopRequested: true });
          _bulkOnStop("stop_command"); // ★ 2.8.274 手の一括の記録・世代・「動いている」の印も終わらせる
        }
      } catch(_) { /* ignore */ }
    };
    _sbWs.onclose = function() {
      console.log("[SB-RT] 切断 → 8秒後に再接続");
      _sbCmdJoined = false; _sbResJoined = false;
      if (_sbHbTimer) { clearInterval(_sbHbTimer); _sbHbTimer = null; }
      _sbWs = null;
      setTimeout(_sbConnect, 8000);
    };
    _sbWs.onerror = function() {};
  } catch(e) {
    console.warn("[SB-RT] 接続失敗:", e.message);
    setTimeout(_sbConnect, 15000);
  }
}

// ── popup.js 経由の完全フロー共通実装（PC ボタン・スマホ WebSocket 両方から呼ぶ）──────
// underbar.js → popup.js → page-script.js というルートを通る。
// バッチパス（_webappAutofill → page-script.js 直接）とは異なり、
// Dijkstra 路線展開・エリアAPI自動判定・駅/区モード切替が popup.js 内で正しく動く。
async function _runScrapeAndCompare(customerId, conditions) {
  var _scIsWide   = !!(conditions.isWide || conditions.is_wide);
  var _scAreaMode = (conditions && conditions.area_mode) || null;
  var _scCustName = (conditions && conditions.customerName) || null;

  /**
   * 2026-11-11 竹内さん「普通モードにしているとき自動検索されないようにする。今勝手に自動検索が普通モードでもおきてしまったり」:
   *   ここにもモードの関所が無く、通常モードでも main.php へ飛ばして検索を始めていた
   *   （＝「なぜかトップページに戻る」の原因の1つ）。
   *   自動の道を開いているモード（自動・AIX）の時だけ動く。
   */
  if (_guideOnly()) {
    console.warn("[scrape-compare] 通常／スタッフモードのため検索しない（自動モードかAIXを選ぶと動きます）");
    return { ok: false, error: "guide_only" };
  }

  var fillDonePromise = _createFillDoneWaiter("realnetpro", customerId, _fillDoneTimeoutMs("realnetpro"));

  var _scAllTabs = await chrome.tabs.query({});
  var _scRealTab = _scAllTabs.find(function(t) { return t.url && t.url.startsWith("https://www.realnetpro.com"); });

  var _directOk = false;
  if (_scRealTab && customerId) {
    try {
      await chrome.tabs.update(_scRealTab.id, { active: true });
      // content.js に現在の顧客IDを通知（fill-done relay に customerId を付与するため）
      try { await _withTimeout(chrome.tabs.sendMessage(_scRealTab.id, { type: "axlx-set-fill-customer", customerId: String(customerId) }), 4000, "set_fill_customer"); } catch(_) {}
      var _directResp = await new Promise(function(resolve) {
        chrome.tabs.sendMessage(_scRealTab.id, {
          type:         "axlx-switch-customer",
          customerId:   String(customerId),
          customerName: _scCustName,
          site:         "realpro",
          areaMode:     _scAreaMode,
          is_wide:      _scIsWide,
        }, function(r) {
          void chrome.runtime.lastError;
          resolve(r || { ok: false });
        });
      });
      _directOk = !!_directResp.ok;
      console.log("[scrape-compare] underbar直接通信:", JSON.stringify(_directResp));
    } catch(e) {
      console.log("[scrape-compare] underbar直接通信エラー:", e);
    }
  }

  if (!_directOk) {
    if (_scRealTab) {
      /**
       * 2026-11-11 竹内さん「画面検索中なぜかトップページに戻ったりして崩れてしまう」:
       *   旧は **必ず main.php（ホーム）へ飛ばして**から pendingPopupCmd で検索し直していた。
       *   検索の画面（method=estate）を開いている最中にこれが走ると、トップへ戻って崩れる。
       *   → すでに検索の画面らしいタブなら **移らない**（そのタブのまま pendingPopupCmd に任せる）。
       *   判定は URL だけで見る（サイトは触らない・読み込みもしない）。
       */
      var _u = String(_scRealTab.url || "");
      var _looksSearch = /[?&]display=building/.test(_u) || /[?&]method=estate/.test(_u);
      if (_looksSearch) {
        console.log("[scrape-compare] すでに検索の画面 → main.php へ移らない（そのまま引き継ぐ）");
      } else {
        console.log("[scrape-compare] フォールバック → main.phpへ:", _scRealTab.id);
        await chrome.tabs.update(_scRealTab.id, { url: "https://www.realnetpro.com/main.php", active: true });
        await _batchWaitForTabComplete(_scRealTab.id);
        await new Promise(function(r) { setTimeout(r, _settleMs(1500)); });
      }
    } else {
      console.log("[scrape-compare] リアプロタブなし → 新規作成");
      _scRealTab = await chrome.tabs.create({ url: "https://www.realnetpro.com/main.php", active: true });
      await _batchWaitForTabComplete(_scRealTab.id);
      await new Promise(function(r) { setTimeout(r, _settleMs(2000)); });
    }
    if (customerId) {
      await chrome.storage.session.set({
        pendingPopupCmd: {
          customerId:   String(customerId),
          customerName: _scCustName,
          site:         "realpro",
          areaMode:     _scAreaMode,
          is_wide:      _scIsWide,
        }
      });
      console.log("[scrape-compare] ✔ pendingPopupCmd設定 → underbarが引き継ぎ");
    }
  } else {
    console.log("[scrape-compare] ✔ underbar直接通信成功 → ページ更新なし");
  }

  return await _scrapeAndSendRealpro(fillDonePromise, customerId, _scCustName, conditions, null, false, null);
}

async function _sbHandleCommand(payload) {
  var customerId   = String(payload.customerId   || payload.customer_id   || "");
  var customerName = String(payload.customerName || payload.customer_name || "");
  var conditions   = payload.conditions || {};
  var commandId    = payload.commandId  || null;
  if (!customerId) return;

  // v2.5.77: 光って選択するモードの間は Realtime の検索コマンドも動かさない
  if (_guideOnly()) { console.log("[SB-RT] 光って選択するモードのため scrape_command を無視 (customerId=" + customerId + ")"); return; }
  // スタッフモード中は Realtime コマンドを無視（claimしないので別PC or DBポーリングが処理する）
  if (await _isStaffModeActive()) {
    console.log("[SB-RT] スタッフモード中 → scrape_command を無視 (customerId=" + customerId + ")");
    return;
  }

  // ★ 2026-11-20: この SW で一括が動いている間は、ロックの時刻が古くても受けない（二重に走らせない・止めた印を消さない）
  if (_batchLoopAlive || _manualBulkAlive) {
    console.log("[SB-RT] 一括が動いている → スキップ (customerId=" + customerId + ")");
    return;
  }
  // ★ 2.8.265: 手の一括の続きを待っている間（裏が立ち上がり直した直後）も受けない
  try {
    var _rtBq = await _bulkQueueLoad();
    if (_rtBq && !_rtBq.done && _rtBq.beatAt && Date.now() - _rtBq.beatAt < 20 * 60000) {
      console.log("[SB-RT] 手の一括の続きを待っている → スキップ (customerId=" + customerId + ")");
      return;
    }
  } catch (_) {}
  // batchRunning ロックチェック（二重実行防止）
  var stLock = await chrome.storage.local.get("batchRunning");
  var lock = stLock.batchRunning;
  if (lock) {
    var startedAt = (typeof lock === "object" && lock) ? lock.startedAt : 0;
    if (startedAt && Date.now() - startedAt < BATCH_LOCK_TTL_MS) {
      console.log("[SB-RT] batchRunning 中 → スキップ (customerId=" + customerId + ")");
      return;
    }
  }

  console.log("[SB-RT] scrape_command 受信 → popup.js完全フローで実行 customerId=" + customerId);
  // 前回ストップで残留したフラグをクリア（_runBatchSearch 経路と同様）
  _batchShouldStop = false;
  await chrome.storage.local.set({ batchStopRequested: false });
  await chrome.storage.local.set({ batchRunning: { running: true, startedAt: Date.now() }, batchCommandId: commandId });
  if (commandId) _updateBatchCommand(commandId, { status: "running" }).catch(function() {});
  // 2026-09-29 v2.5.40 見張り: この経路もロックを取るので「この SW で回が動いている」印を立てる（無いと止まりの見張りが「ロックだけ残っている」と誤る）
  _batchLoopAlive = true;
  _watchSet({ commandId: commandId ? String(commandId) : "realtime", batchStartedAt: Date.now(), customerId: customerId ? String(customerId) : null, customerName: customerName || null, site: "realnetpro", pass: null, waitingFor: "Realtime の検索（popup の流れ）" });

  try {
    // customerName を conditions に含める（_runScrapeAndCompare は conditions.customerName を参照）
    var mergedConditions = Object.assign({}, conditions, { customerName: customerName });
    await _runScrapeAndCompare(customerId, mergedConditions);
    if (commandId) _updateBatchCommand(commandId, { status: "done", completed_at: new Date().toISOString() }).catch(function() {});
    _sbBroadcastResult({ customerId: customerId, ok: true });
  } catch(e) {
    if (commandId) _updateBatchCommand(commandId, { status: "error", error_message: String(e) }).catch(function() {});
    _sbBroadcastResult({ customerId: customerId, ok: false, error: String(e).slice(0, 300) });
  } finally {
    _batchLoopAlive = false;
    _watchClear();
    await chrome.storage.local.set({ batchRunning: null, batchCommandId: null });
  }
}

function _sbBroadcastResult(result) {
  _sbSend({
    topic: _SB_RES_CHANNEL,
    event: "broadcast",
    payload: { type: "broadcast", event: "scrape_result", payload: result },
    ref: String(++_sbWsRef),
  });
  console.log("[SB-RT] 結果配信:", JSON.stringify(result));
}

// 起動時に Supabase Realtime へ接続
_sbConnect();

// ── 学習済みマップのキャッシュ付き取得（resolveConditionsLocal の learned パラメータ用）──
// popup.js の fetchLearnedMaps と同じ3エンドポイントを読む。失敗時は {}（静的マップのみで解決）。
var _learnedMapsCache = null;   // { wards, stations, lineOrder } または { __failed: true }
var _learnedMapsCacheAt = 0;    // epoch ms
var _LEARNED_MAPS_TTL_OK = 6 * 60 * 60 * 1000; // 成功キャッシュ: 6時間
var _LEARNED_MAPS_TTL_NG = 10 * 60 * 1000;     // 失敗キャッシュ: 10分（連続バッチで毎回タイムアウト待ちしない）

async function _getLearnedMapsCached() {
  var now = Date.now();
  if (_learnedMapsCache) {
    var ttl = _learnedMapsCache.__failed ? _LEARNED_MAPS_TTL_NG : _LEARNED_MAPS_TTL_OK;
    if (now - _learnedMapsCacheAt < ttl) {
      return _learnedMapsCache.__failed ? {} : _learnedMapsCache;
    }
  }
  try {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 6000);
    var results;
    try {
      results = await Promise.all([
        fetch(SUMORA_BATCH_API + "/api/region-map",    { cache: "no-store", signal: ctrl.signal }),
        fetch(SUMORA_BATCH_API + "/api/station-map",   { cache: "no-store", signal: ctrl.signal }),
        fetch(SUMORA_BATCH_API + "/api/line-stations", { cache: "no-store", signal: ctrl.signal }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    var wards = {}, stations = {}, lineOrder = {}, aliases = [];
    if (results[0].ok) {
      var rd = await results[0].json();
      (rd.regions || []).forEach(function (r) { wards[r.token] = r.ward; });
    }
    if (results[1].ok) {
      var sd = await results[1].json();
      (sd.stations || []).forEach(function (s) {
        stations[s.token] = {
          ward: s.ward,
          realpro_lines: s.realpro_lines || [],
          itandi_lines: s.itandi_lines || [],
          reins_line: s.reins_line || null,
        };
      });
      // 2026-12-28 申し送り■17①: サイトの駅の札の読み替えの表（site_station_aliases）。無い・空の時は今まで通り（空のまま）
      if (Array.isArray(sd.aliases)) {
        aliases = sd.aliases.filter(function (a) { return a && a.site && a.name && a.label; });
      }
    }
    if (results[2].ok) {
      var ld = await results[2].json();
      lineOrder = ld.lines || {};
    }
    _learnedMapsCache = { wards: wards, stations: stations, lineOrder: lineOrder, aliases: aliases };
    _learnedMapsCacheAt = now;
    return _learnedMapsCache;
  } catch (e) {
    console.warn("[bg] 学習済みマップ取得失敗（静的マップのみでローカル解決）:", (e && e.message) || e);
    _learnedMapsCache = { __failed: true };
    _learnedMapsCacheAt = now;
    return {};
  }
}

// 2026-12-28 申し送り■17①: サイトの駅の札の読み替え（site_station_aliases）を、popup を通らない直接入力の経路でも条件に載せる
//   （popup を通る経路は popup.js が fetchLearnedMaps で同じ aliases を載せる。無い・空の時は何もしない）
function _axAttachStationAliases(conds) {
  try {
    if (!conds || conds._station_aliases) return;
    if (_learnedMapsCache && Array.isArray(_learnedMapsCache.aliases) && _learnedMapsCache.aliases.length) {
      conds._station_aliases = _learnedMapsCache.aliases;
    }
  } catch (_) {}
}

// ── ローカル解決結果にAPI結果をマージ（配列はローカル優先の和集合・順序保持）──
function _mergeResolved(local, api) {
  api = api || {};
  function union(a, b) {
    var out = (a || []).slice();
    (b || []).forEach(function (v) { if (out.indexOf(v) === -1) out.push(v); });
    return out;
  }
  return {
    city_codes:        union(local.city_codes,        api.city_codes),
    route_ids:         union(local.route_ids,         api.route_ids),
    station_names:     union(local.station_names,     api.station_names),
    ward_names:        union(local.ward_names,        api.ward_names),
    itandi_line_names: union(local.itandi_line_names, api.itandi_line_names),
    reins_line_names:  union(local.reins_line_names,  api.reins_line_names),
    detail_ward: local.detail_ward || api.detail_ward || null,
    detail_area: local.detail_area || api.detail_area || null,
    // ローカルの unknown_tokens はAPIへの入力そのもの。残すと二重報告になるためAPIの最終判定を採用
    unknown_tokens: api.unknown_tokens || [],
    // 家賃・築年数は決定的な算術（wide時 +5000/+10000・+5年）。API側の再適用を無視して二重加算を防ぐ
    rent_max_resolved:     local.rent_max_resolved,
    building_age_resolved: local.building_age_resolved,
  };
}

// ── エリア条件解決のローカルファースト化 ─────────────────────────────────────
// Phase 1a: resolution-core.js の resolveConditionsLocal（popup.js と同一ロジック）で
//           ネットワークなしで解決。静的マップにあるトークン（大多数）はここで完結する。
// Phase 1b: 未解決トークンが残った場合のみ resolve-search-conditions API（DeepSeek）に
//           フォールバック。未解決分だけを投げるため、APIの応答がローカル解決分を潰さない。
// API 呼び出し条件: unknown_tokens あり、または エリア入力があるのにローカル結果が完全空。
// API 失敗時はローカル結果のまま続行（部分解決でも有効な条件）。
// 戻り値は resolve-search-conditions API と同形（呼び出し側のマージコードは変更不要）。
async function _resolveLocalFirst(baseConditions, isWide) {
  baseConditions = baseConditions || {};

  var desiredAreaFull = String(
    baseConditions.desired_area ||
    (baseConditions.areas && baseConditions.areas.length ? baseConditions.areas.join("・") : "") ||
    ""
  ).trim();
  var hasAreaInput = !!(
    desiredAreaFull ||
    (baseConditions.lines && baseConditions.lines.length) ||
    (baseConditions.stations && baseConditions.stations.length)
  );

  // Phase 1a: ローカル解決
  var local = null;
  try {
    var R = globalThis.SUMORA_RESOLUTION;
    if (R && typeof R.resolveConditionsLocal === "function") {
      var learned = await _getLearnedMapsCached(); // 失敗時 {}
      local = R.resolveConditionsLocal(baseConditions, { isWide: !!isWide, learned: learned }) || null;
      if (local) {
        console.log("[resolveLocalFirst] ローカル解決:", JSON.stringify({
          city_codes: local.city_codes,
          route_ids: local.route_ids,
          station_names: local.station_names,
          unknown_tokens: local.unknown_tokens,
        }));
      }
    }
  } catch (e) {
    console.warn("[resolveLocalFirst] ローカル解決エラー（APIフォールバックへ）:", e);
    local = null;
  }

  // resolution-core 未ロード等でローカル解決不能 → 従来どおりフルスコープでAPI
  if (!local) {
    if (!hasAreaInput) return {};
    try {
      var respFull = await fetch(SUMORA_BATCH_API + "/api/resolve-search-conditions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          desired_area: desiredAreaFull,
          lines: baseConditions.lines || [],
          stations: baseConditions.stations || [],
          is_wide: !!isWide,
          rent_max: baseConditions.rent_max || null,
          building_age: baseConditions.building_age || null,
        }),
        signal: AbortSignal.timeout(30000), // DeepSeekが最大20秒かかるため30秒
      });
      if (respFull.ok) return await respFull.json();
    } catch (e) {
      console.warn("[resolveLocalFirst] resolve-search-conditions 失敗（従来条件で続行）:", e);
    }
    return {};
  }

  // Phase 1b: APIフォールバック判定
  var unknownTokens = local.unknown_tokens || [];
  var localEmpty =
    !(local.city_codes && local.city_codes.length) &&
    !(local.route_ids && local.route_ids.length) &&
    !(local.station_names && local.station_names.length) &&
    !local.detail_ward;
  var needApi = unknownTokens.length > 0 || (hasAreaInput && localEmpty);
  if (!needApi) return local; // ハッピーパス: ネットワーク不要

  var resolved = local;
  try {
    var resolveResp = await fetch(SUMORA_BATCH_API + "/api/resolve-search-conditions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // 未解決トークンだけをAPIに投げる（全部未解決なら desired_area 全体）
        desired_area: unknownTokens.length ? unknownTokens.join("・") : desiredAreaFull,
        lines: [], stations: [], // 明示 lines/stations はローカルで処理済み
        is_wide: !!isWide,
        rent_max: baseConditions.rent_max || null,
        building_age: baseConditions.building_age || null,
      }),
      signal: AbortSignal.timeout(30000), // DeepSeekが最大20秒かかるため30秒
    });
    if (resolveResp.ok) resolved = _mergeResolved(local, await resolveResp.json());
  } catch (e) {
    console.warn("[resolveLocalFirst] APIフォールバック失敗（ローカル解決結果で続行）:", (e && e.message) || e);
  }
  return resolved;
}

// ── 修正10: automation API 共有シークレット ──────────────────────────────────
// chrome.storage.local の automationApiKey に設定した値を x-automation-key として送る。
// （拡張にはハードコード禁止のため、サービスワーカーコンソールで
//   chrome.storage.local.set({automationApiKey: "..."}) を一度実行して設定する）
async function _getAutomationKeyHeader() {
  try {
    var st = await chrome.storage.local.get("automationApiKey");
    return st.automationApiKey ? { "x-automation-key": st.automationApiKey } : {};
  } catch (e) {
    return {};
  }
}

// ── サーバーの次の手（/api/property-search-next・SEARCH_NEXT_STEP・■8・■9〜■12） ──────────
// 拡張は第二・第三希望を自分で足さない・第一の値を写さない・広げるかを自分で決めない。
// enabled:false・404・失敗の時は今までの 2.8.390 の動きのまま（印も書かない）。
// 返った手を1つ回したら、客完了 → リセット → また聞く（新しい動きは作らない）。
async function _askSearchNext(o) {
  var N = self.AxlxSearchNext;
  if (!N || !N.fetchNextStep) return { ok: false, error: "no_module" };
  var headers = await _getAutomationKeyHeader();
  var res = await N.fetchNextStep({
    apiBase: SUMORA_BATCH_API,
    headers: headers,
    customerId: o.customerId,
    cycle: o.cycle,
    mode: o.mode,
    sites: o.sites,
    commandId: o.commandId,
    press: o.press,
  });
  if (!res || !res.ok) return { ok: false, notFound: !!(res && res.notFound), status: res && res.status };
  var body = (res.body && typeof res.body === "object") ? res.body : {};
  if (body.enabled !== true) return { ok: true, enabled: false };
  var step = String(body.step || "");
  var kind = N.kindOf(step);
  var side = N.sideOf ? N.sideOf(step, body) : null;
  // 点検に残す段（search-audit.js の KEEP_STEP に next_step_ で残る・地図の印と一致）
  var marker =
    kind === "narrow" ? (side === "second" ? "next_step_second" : side === "third" ? "next_step_third" : "next_step_narrow")
    : kind === "widen" ? "next_step_widen"
    : kind === "wait" ? "next_step_wait"
    : kind === "done" ? "next_step_done"
    : kind === "hold" ? "next_step_hold"
    : "next_step_unknown";
  return {
    ok: true, enabled: true, step: step, kind: kind, side: side,
    targetId: body.target_id != null ? String(body.target_id) : null,
    targetLabel: body.target_label != null ? String(body.target_label) : null,
    sites: Array.isArray(body.sites) ? body.sites : [],
    isWide: !!body.is_wide,
    widenBySite: (body.widen_by_site && typeof body.widen_by_site === "object") ? body.widen_by_site : {},
    reasonCode: String(body.reason_code || ""), reason: String(body.reason || ""),
    nowLabel: String(body.now_label || ""), nextLabel: String(body.next_label || ""),
    retryAfterSec: body.retry_after_sec != null ? body.retry_after_sec : null,
    waitLeftSec: body.wait_left_sec != null ? body.wait_left_sec : null,
    needsCheck: Array.isArray(body.needs_check) ? body.needs_check : [],
    write: (body.write && typeof body.write === "object") ? body.write : null,
    marker: marker,
  };
}

// AIX（選択）の入口: 選んだ項目だけを確かめる（未選択は探さない・hold と止まった行は飛ばす・同じ人の第2の段へ進まない）
//   skip が null なら探してよい。文字列なら飛ばす理由（点検の段 next_select_check に残す）。
//   実効の状態が動いている（検索してよい）状態は popup.js と同じ1つ（new_inquiry／hot／property_search）。
var _NEXT_SELECT_CHECK_STEP = "next_select_check";
var _ACTIVE_SEARCH_STATUSES = new Set(["new_inquiry", "hot", "property_search"]);
function _selectCheckSkipReason(c) {
  if (!c || c.id == null) return "行が無い（取得できなかった）";
  // 第二・第三希望の行だけ（物置ほか、ほかの子の行と普通のお客さんには当てない＝popup の選べないと同じ線）
  var isPref = !!(c.parent_customer_id && (c.profile_label === "第二希望" || c.profile_label === "第三希望"));
  if (!isPref) return null;
  if (c.second_pref_hold) return "第二希望 要確認（" + String(c.second_pref_hold).slice(0, 40) + "）";
  var st = String(c.status || "");
  if (st && !_ACTIVE_SEARCH_STATUSES.has(st)) return "申込中など（実効の状態が止まっている・" + st + "）";
  return null;
}

// ── 検索の点検（2026-09-25 竹内「ブレインモードで物件自動検索や一括検索した際に、検索がちゃんとされていなかったら原因を見つけられるようにする」）──
// 1回の検索（お客様×サイト×パス）ごとに run_id を作り、/api/search-audits に started → finished を送る（search-audit.js の tracker）。
//   ・ブレインの時だけ（AxlxModeCore.behavior の searchAudit）。送信は5秒で切り、失敗しても検索は止めない
//   ・run_id は axlx-switch-customer で popup.js に渡し、popup が page-script に渡す conditions._audit_run_id に載る
//     → page-script が fill-done に audit（押せた・押せなかった駅・検索直前のフォームの読み戻し）を載せて返す → content.js が中継 → ここで足す
//   ・結果（ページ数・読んだ行数・送れる行数・0件の理由・件数表示の生の文字）は bulk-dl.js / itandi-bulk-dl.js の axlx-batch-customer-done で届く
//   ・一括検索は呼び出し元が _auditFinish を呼ぶ。個別の検索（popup が run_id を作った回）は結果が届いた時／レインズは fill-done の時に閉じる
var _auditTracker = (self.AxlxSearchAudit && self.AxlxSearchAudit.createTracker({
  extVersion: (function () { try { return chrome.runtime.getManifest().version; } catch (_) { return null; } })(),
})) || null;
/**
 * ★ 2.8.293 竹内さん「並べ替えの部分がなぜかデータかき消されて抜けていた可能性が高い」:
 *   DB #1651（2026-11-25 18:05 一括・てんさん）は開始の5段で止まり started のまま。取得は 18:18 まで続いた。
 *   回はこの裏のメモリにだけあり、裏（Service Worker）が起き直すと消え、後の段（並べ替え・取得）が全部捨てられていた。
 *   → 中身が変わるたびに開いている回を chrome.storage.session に書き、起き直したら戻す（戻した印 sw_restart_restored）。
 */
var AUDIT_OPEN_RUNS_KEY = "axlx_audit_open_runs";
var AUDIT_PERSIST_DEBOUNCE_MS = 800;
var _auditPersistT = null;
function _auditPersistNow() {
  try {
    if (!_auditTracker || !_auditTracker.exportOpen) return;
    if (_auditPersistT) { clearTimeout(_auditPersistT); _auditPersistT = null; }
    var o = {};
    var _openOut = _auditTracker.exportOpen();
    o[AUDIT_OPEN_RUNS_KEY] = { at: Date.now(), runs: _openOut };
    chrome.storage.session.set(o);
    _auditBulkIndexSync(_openOut);
  } catch (_) {}
}
/**
 * ★ 2.8.379: 拡張の再読み込み・Chrome の再起動では session が消え、開いていた一括の回は戻せず見回り75分で abandoned になっていた。
 *   → 開いている一括の回の番号だけ（段は持たない）を storage.local に置き、起き直して戻せなかった回は loop_lost として閉じる。
 *   書くのは番号の並びが変わった時だけ。起き直しの読み取りが済むまでは書かない（読む前に消さない）。
 */
var AUDIT_BULK_INDEX_KEY = "axlx_audit_bulk_open";
var SW_BOOT_KEY = "axlx_sw_boot";
var _auditBulkIndexReady = false;
var _auditBulkIndexSig = null;
function _auditBulkIndexSync(openRuns) {
  try {
    if (!_auditBulkIndexReady) return;
    var list = (Array.isArray(openRuns) ? openRuns : []).filter(function (r) { return r && r.trigger === "bulk_manual" && r.run_id; }).map(function (r) {
      return { run_id: String(r.run_id), site: r.site || null, pid: r.property_customer_id != null ? String(r.property_customer_id) : null, pass: r.pass || null, started_at: Number(r.started_at) || 0 };
    });
    var sig = list.map(function (e) { return e.run_id; }).join(",");
    if (sig === _auditBulkIndexSig) return;
    _auditBulkIndexSig = sig;
    var o = {};
    o[AUDIT_BULK_INDEX_KEY] = { at: Date.now(), runs: list.slice(-20) };
    chrome.storage.local.set(o);
  } catch (_) {}
}
var AUDIT_ORPHAN_CLOSE_MAX_MS = 3 * 3600 * 1000;
/** 戻せなかった一括の回を閉じる（段は送らない＝DB に残っている段を消さない） */
function _auditCloseOrphanBulkRun(e, why) {
  try {
    var A = self.AxlxSearchAudit;
    if (!A || !A.post || !e || !e.run_id) return;
    A.post({
      phase: "finished", brain: true, run_id: e.run_id, site: e.site || undefined, trigger: "bulk_manual",
      error: ("loop_lost: " + why).slice(0, 500), error_kind: "loop_lost",
    });
  } catch (_) {}
}
function _auditPersistSoon(immediate) {
  try {
    if (!_auditTracker || !_auditTracker.exportOpen) return;
    if (immediate) { _auditPersistNow(); return; }
    if (_auditPersistT) return;
    _auditPersistT = setTimeout(function () {
      _auditPersistT = null;
      _auditPersistNow();
    }, AUDIT_PERSIST_DEBOUNCE_MS);
  } catch (_) {}
}
(function _auditWrapForPersist() {
  if (!_auditTracker || !_auditTracker.exportOpen) return;
  ["begin", "step", "attachFill", "attachProgress", "attachResult", "finish"].forEach(function (name) {
    var orig = _auditTracker[name];
    if (typeof orig !== "function") return;
    var immediate = (name === "begin" || name === "attachFill" || name === "attachResult" || name === "finish");
    _auditTracker[name] = function () {
      var out = orig.apply(_auditTracker, arguments);
      _auditPersistSoon(immediate);
      return out;
    };
  });
})();
var _auditRestoreP = new Promise(function (resolve) {
  try {
    if (!_auditTracker || !_auditTracker.adopt || !chrome.storage || !chrome.storage.session) { resolve(0); return; }
    chrome.storage.session.get([AUDIT_OPEN_RUNS_KEY, SW_INFLIGHT_KEY, "axlx_bulk_queue", "axlx_bulk_phase"], function (st) {
      chrome.storage.local.get([AUDIT_BULK_INDEX_KEY, SW_BOOT_KEY], function (lo) {
      var n = 0;
      var curVer = null;
      try { curVer = chrome.runtime.getManifest().version; } catch (_) {}
      try {
        var prevBoot = lo && lo[SW_BOOT_KEY];
        var prevVer = prevBoot && prevBoot.ver ? String(prevBoot.ver) : null;
        var q0 = st && st.axlx_bulk_queue;
        var ph0 = st && st.axlx_bulk_phase;
        var lostNote = _swLostNote(st && st[SW_INFLIGHT_KEY], q0 && !q0.done ? q0.beatAt : null, ph0 && ph0.phase, prevVer, curVer);
        var v = st && st[AUDIT_OPEN_RUNS_KEY];
        var savedIds = {};
        (v && Array.isArray(v.runs) ? v.runs : []).forEach(function (saved) {
          if (saved && saved.run_id) savedIds[String(saved.run_id)] = 1;
          var run = _auditTracker.adopt(saved);
          if (!run) return;
          n++;
          _auditTracker.step(run.run_id, "sw_restart_restored", "裏が起き直した→開いていた回を戻した（この前の段は消えずに残る）");
          if (lostNote && run.trigger === "bulk_manual") _auditTracker.step(run.run_id, "sw_lost_inflight", lostNote);
          if (_auditTracker.flushSoon) _auditTracker.flushSoon(run.run_id, 1500);
        });
        var idx = lo && lo[AUDIT_BULK_INDEX_KEY];
        (idx && Array.isArray(idx.runs) ? idx.runs : []).forEach(function (e) {
          if (!e || !e.run_id || _auditTracker.get(e.run_id)) return;
          var age = Date.now() - (Number(e.started_at) || 0);
          if (!(Number(e.started_at) > 0) || age > AUDIT_ORPHAN_CLOSE_MAX_MS) return;
          var why = savedIds[String(e.run_id)]
            ? "裏が起き直した時、始めて1時間を過ぎていて回を戻さなかった"
            : "拡張の再読み込みか Chrome の再起動で裏が作り直され、一括ループが消えた";
          _auditCloseOrphanBulkRun(e, why + (lostNote ? "（" + lostNote + "）" : (prevVer && curVer ? "（版 " + prevVer + "→" + curVer + "）" : "")));
        });
      } catch (_) {}
      try {
        var bo = {};
        bo[SW_BOOT_KEY] = { ver: curVer, at: Date.now() };
        chrome.storage.local.set(bo);
        chrome.storage.session.remove(SW_INFLIGHT_KEY);
      } catch (_) {}
      _auditBulkIndexReady = true;
      try { _auditPersistNow(); } catch (_) {}
      resolve(n);
      });
    });
  } catch (_) { resolve(0); }
});
// 個別の検索の閉じ忘れ（結果が届かない）を6分で閉じる
var AUDIT_SINGLE_CLOSE_MS = 6 * 60 * 1000;
var _auditSingleTimers = new Map();
/**
 * ★ 2026-11-19 悠馬さん「自動で止まっていないか／統括が正しく把握」:
 *   6分の閉じ処理は、終わりの合図（fill-done）も結果（batch-customer-done）も届かない時に動く。
 *   旧は error:null で閉じ、「ok（完走）」として統括に入っていた（平田さん 15:25 の回は送付 0 件なのに ok）。
 *   → 「合図が届かず閉じた」と分かる印（error_kind:idle_close）を付けて閉じる。
 */
function AUDIT_IDLE_CLOSE_EXTRA() {
  return { error: "idle_close: 終わりの合図（fill-done）が6分届かず閉じた", error_kind: "idle_close" };
}

// 今のモード → { enabled, mode }（mode は brain_normal / brain_staff / brain_aix）
function _auditState() {
  return new Promise(function (resolve) {
    try {
      var core = self.AxlxModeCore;
      var keys = (core && core.STORAGE_KEYS) || ["staffMode", "staffModeAt", "aixMode", "brainMode"];
      chrome.storage.local.get(keys, function (raw) {
        if (!core || !_auditTracker) { resolve({ enabled: false, mode: null }); return; }
        var st = core.readState(raw || {}, Date.now());
        var b = core.behavior(st.mode, st.brain);
        resolve({ enabled: !!b.searchAudit, mode: self.AxlxSearchAudit.modeLabel(st) });
      });
    } catch (_) { resolve({ enabled: false, mode: null }); }
  });
}

// 一括検索の1回を始める（ブレインでなければ null＝何も送らない）
async function _auditBegin(ctx) {
  try {
    var st = await _auditState();
    if (!st.enabled) return null;
    var run = _auditTracker.begin(Object.assign({}, ctx, { mode: st.mode }));
    if (run) {
      _auditCloseHumanSearchRuns(run.site, run.run_id);
      if (run.trigger === "bulk_manual") _auditCloseSameCustomerBulkRuns(run);
      try { _noteSearchWatch(run.site || (ctx && ctx.site)); } catch (_) {}
      // ★ 2.8.376: 始めた直後に段を送る。started だけ届いて steps が空のまま止まると、後から原因が追えない（#1772）
      try { if (_auditTracker.flushSoon) _auditTracker.flushSoon(run.run_id, 800); } catch (_) {}
    }
    return run ? { runId: run.run_id, trigger: run.trigger, commandId: run.command_id } : null;
  } catch (e) {
    console.warn("[search-audit] begin 失敗（検索は続ける）:", e && e.message);
    return null;
  }
}

// その回に「入れようとした条件」を足す（popup を通らない経路＝executeScript の代わり・レインズ）
function _auditPostIntended(auditRun, site, conds) {
  if (!auditRun || !self.AxlxSearchAudit) return;
  var A = self.AxlxSearchAudit;
  var run = _auditTracker.get(auditRun.runId);
  A.post({ phase: "started", brain: true, run_id: auditRun.runId, site: A.siteKey(site), mode: run && run.mode, trigger: auditRun.trigger, intended: A.pickIntended(conds) });
}

function _auditStep(runId, k, d) {
  try {
    if (_auditTracker && runId) {
      _auditTracker.step(runId, k, d);
      if (_auditTracker.flushSoon) _auditTracker.flushSoon(runId, 3000);
    }
  } catch (_) {}
}

/**
 * ★ 2.8.376 本番 #1773→#1774→#1775: 同じ客の一括の回を裏の起き直しで始め直すたび、前の回が started のまま残った（ゴミの回）。
 *   同じ客・同じサイトの一括の回が新しく始まったら、前の回は区切りとして閉じる（別の客の回には触らない）。
 */
function _auditCloseSameCustomerBulkRuns(run) {
  try {
    if (!_auditTracker || !_auditTracker.listOpen || !run || run.property_customer_id == null) return;
    _auditTracker.listOpen().forEach(function (r) {
      if (!r || r.run_id === run.run_id || r.trigger !== "bulk_manual") return;
      if (String(r.property_customer_id) !== String(run.property_customer_id)) return;
      if (run.site && r.site && r.site !== run.site) return;
      // 第1希望の回を開いたまま第2希望を始める道（レインズ）があるので、同じ希望の回どうしだけ閉じる
      if (String(r.pass || "") !== String(run.pass || "")) return;
      _auditStep(r.run_id, "bulk_superseded", "同じ客の一括の回を始め直した → 前の回を区切りとして閉じる");
      _auditFinish(r.run_id, { error: "superseded_by_new_bulk" });
    });
  } catch (_) {}
}

/**
 * ★ 2.8.379 本番 12/13〜20 の止まり24回: 多くは裏（SW）が落ちて一括ループが消え、その客の回に終わりの合図が出ないまま
 *   見張り（sw_restart／batch_done_sw_watchdog／batch_done_no_loop）が次の客から続けていた → 見回り75分で abandoned。
 *   本当に止まった回と区別できなかった。
 *   → 一括を続ける・終える時に、開いたままの一括の回（別の客も）を「ループが消えた」（error_kind: loop_lost）として閉じる。
 *   最後の動き（再開の印を除いた最後の段）から何分空いたかを段に残す。
 */
var BULK_RESUME_MARK_STEP = /^(sw_restart_restored|sw_lost_inflight|sw_wd_wait|bulk_kick|kick_|bulk_loop_lost|dl:api_wait|dl:learn_refresh_ms)/;
function _auditCloseLostBulkRuns(why, site) {
  var n = 0;
  try {
    if (!_auditTracker || !_auditTracker.listOpen) return 0;
    var A = self.AxlxSearchAudit;
    var sk = site && A && A.siteKey ? A.siteKey(site) : null;
    _auditTracker.listOpen().forEach(function (r) {
      if (!r || r.trigger !== "bulk_manual" || !r.run_id) return;
      if (sk && r.site && r.site !== sk) return;
      var last = null;
      var steps = Array.isArray(r.steps) ? r.steps : [];
      for (var i = steps.length - 1; i >= 0; i--) {
        if (steps[i] && !BULK_RESUME_MARK_STEP.test(String(steps[i].k || ""))) { last = steps[i]; break; }
      }
      var lastAt = last ? Number(last.to || last.at || 0) : 0;
      var gap = lastAt ? ((Date.now() - lastAt) / 60000).toFixed(1) + "分" : "?";
      // ★ 2.8.385: 送付の結果がもう付いている回は、ループが途切れても送付は済んでいる。loop_lost にしない
      // ★ 2.8.399 竹内さん「送付したってことを把握できてない・すごく完了してた方」:
      //   ensureResultCounts が sent_count を必ず数値化（0 以上）するため、旧の `sent_count != null` は送付0件でも常に true。
      //   送付0件なのに「送付済み」と誤判定し、SW（裏）が送付の途中で落ちた止まり（loop_lost）を検知できなかった。
      //   → 送付完了の合図（axlx-batch-customer-done）を受け取った印 `batch_done` だけを正本にする。
      var sentDone = !!(r.result && r.result.batch_done);
      if (sentDone) {
        _auditStep(r.run_id, "kick_advance_finished", ("送付済みのあと一括ループが途切れていた→" + String(why).slice(0, 40) + "・結果は残して回を閉じる").slice(0, 160));
        _auditFinish(r.run_id, {});
      } else {
        _auditStep(r.run_id, "bulk_loop_lost", ("一括ループが途切れていた→" + why + "・最後の動き " + (last ? String(last.k).slice(0, 32) : "none") + " から" + gap).slice(0, 160));
        _auditFinish(r.run_id, { error: "loop_lost: 一括ループが消え、この客の終わりの合図が出なかった（" + String(why).slice(0, 60) + "）", error_kind: "loop_lost" });
      }
      n++;
    });
  } catch (_) {}
  return n;
}

/** 次の回が始まったら、同じサイトで開いたままの「人が押した検索」の回を区切りとして閉じる（6分の idle_close を待たない） */
function _auditCloseHumanSearchRuns(site, exceptRid) {
  try {
    if (!_auditTracker || !_auditTracker.openHumanSearchRuns) return;
    _auditTracker.openHumanSearchRuns(site, exceptRid).forEach(function (rid) {
      _auditStep(rid, "human_search_superseded", "次の回が始まった → 人が押した検索の回を区切りとして閉じる");
      _auditFinish(rid, {});
    });
  } catch (_) {}
}

/** 開いている人の回（single/local）。site を渡すとそのサイトだけ（"realpro"/"itandi"）。無ければ null */
function _openHumanRun(site) {
  var hit = null;
  try {
    if (!_auditTracker || !_auditTracker._runs) return null;
    _auditTracker._runs.forEach(function (r) {
      if (!r || r.finished) return;
      if (r.trigger !== "single" && r.trigger !== "local") return;
      if (site && r.site && r.site !== site) return;
      if (!hit || r.started_at > hit.started_at) hit = r;
    });
  } catch (_) {}
  return hit;
}

/**
 * ★ 2026-11-19 (2.8.128) 竹内さん「連続検索として抜けている所を徹底的に」:
 *   個別（single/local）の点検は、最後の fill 進捗から6分で idle_close に閉じる。
 *   しかし PDF の送付は1件約21秒（20件で7分）かかり、送付中は fill 進捗が出ない → **健全に送付中でも6分で idle_close に閉じ**、
 *   後から届く結果（件数・ページ）の行き先が無くなって統括に「止まった」と見えていた。
 *   → 一覧側の送付の進み（axlx-batch-progress）が来るたびに、そのお客さんの閉じ待ちを張り直す（元から閉じ待ちが無い回には触らない）。
 */
function _auditTouchIdleTimer(customerId, msgSite) {
  try {
    if (!_auditTracker || !customerId) return;
    var run = _auditTracker.findOpen(String(customerId), msgSite === "itandi" ? "itandi" : "realpro");
    if (!run || !(run.trigger === "single" || run.trigger === "local")) return;
    var rid = run.run_id;
    var prev = _auditSingleTimers.get(rid);
    if (!prev) return;
    clearTimeout(prev);
    _auditSingleTimers.set(rid, setTimeout(function () { _auditSingleTimers.delete(rid); _auditFinish(rid, AUDIT_IDLE_CLOSE_EXTRA()); }, AUDIT_SINGLE_CLOSE_MS));
  } catch (_) {}
}

function _auditFinish(runId, extra) {
  try {
    if (!_auditTracker || !runId) return;
    var t = _auditSingleTimers.get(runId);
    if (t) { clearTimeout(t); _auditSingleTimers.delete(runId); }
    var x = extra || {};
    try {
      var _A0 = self.AxlxSearchAudit;
      if (_A0 && _A0.softenIdleClose) {
        var _sf = _A0.softenIdleClose(_auditTracker.get(runId), x);
        if (_sf.soft) { _auditTracker.step(runId, "human_search_idle", _sf.note); x = _sf.extra; }
      }
    } catch (_) {}
    if (x.error && x.error.message) x = Object.assign({}, x, { error: x.error.message });
    if (x.error && String(x.error) === "__BATCH_STOPPED__") x = Object.assign({}, x, { error_kind: "stopped" });
    // 2.8.125 前客の条件を外し切れず中止した回（page-script の fill-done error 頭 "leftover_stuck:"）は種類を付けて点検で数えられるように
    if (x.error && !x.error_kind && /leftover_stuck:/.test(String(x.error))) x = Object.assign({}, x, { error_kind: "leftover_stuck" });
    _auditTracker.finish(runId, x);
  } catch (e) { console.warn("[search-audit] finish 失敗:", e && e.message); }
}

/**
 * ★ 2026-11-16 統括Pro「stepsが届いていない」:
 *   fill-done 前の途中段を open run に足す（止まっても none を減らす）。
 */
async function _auditOnFillProgress(msg) {
  try {
    if (!_auditTracker || !msg) return;
    var st = await _auditState();
    if (!st.enabled) return;
    var _rid = msg.runId || null;
    var run = _rid ? _auditTracker.get(_rid) : null;
    if (!run && !_rid) {
      run = _auditTracker.findOpen(msg.customerId || null, msg.site || "realpro");
      if (run) _rid = run.run_id;
    }
    /**
     * ★ 2.8.265 DB 実測: 一括の回（bulk_manual）が steps 0 のまま started で残っていた（#1629 ほか 2.8.253 以降の全件）。
     *   画面が裏の知らない番号を付けてくると、別の local の回を作って段がそちらへ流れ、DB の行には1段も届かなかった。
     *   → 番号が知らない物でも、同じお客さん・サイトで開いている一括の回があればそこへ足す。
     */
    if (!run && _rid && msg.customerId != null) {
      var _openBulk = _auditTracker.findOpen(msg.customerId, msg.site || "realpro");
      if (_openBulk && _openBulk.trigger && _openBulk.trigger !== "single" && _openBulk.trigger !== "local") {
        run = _openBulk;
        _rid = _openBulk.run_id;
      }
    }
    if (!run) {
      var _hadPopupRunId = !!_rid;
      if (!_rid) _rid = "local_" + Date.now().toString(36);
      run = _auditTracker.begin({
        run_id: _rid, site: msg.site || "realpro", customer_id: msg.customerId,
        trigger: _hadPopupRunId ? "single" : "local", mode: st.mode, post_started: false,
      });
    }
    // ★ 2026-11-18 F18: popup single 等が途中で止まった場合に progress ごとに idle クローズタイマーを張り直す
    if (run && (run.trigger === "single" || run.trigger === "local")) {
      try {
        var _prevSt = _auditSingleTimers.get(_rid);
        if (_prevSt) clearTimeout(_prevSt);
        var _tProg = setTimeout(function () { _auditSingleTimers.delete(_rid); _auditFinish(_rid, AUDIT_IDLE_CLOSE_EXTRA()); }, AUDIT_SINGLE_CLOSE_MS);
        _auditSingleTimers.set(_rid, _tProg);
      } catch (_) {}
    }
    if (run && !run.human_search) _auditCloseHumanSearchRuns(run.site, _rid);
    if (_auditTracker.attachProgress) _auditTracker.attachProgress(_rid, msg.steps || []);
  } catch (e) {
    try { console.warn("[search-audit] fill-progress 失敗:", e && e.message); } catch (_) {}
  }
}

// fill-done に載ってきた audit を足す。知らない run_id（popup の個別の検索が作った回）はここで記録を作る
async function _auditOnFillDone(msg, sender) {
  try {
    if (!_auditTracker || !msg) return;
    /**
     * 2026-11-13 竹内さん「まだ自動モードで地域などの部分おせていない」:
     *   ⚠ 旧は `if (!msg.runId) return;` で、**run_id が無い回は段を1つも記録しなかった**
     *     （実測 7日で259回が「最後の段: none」）。
     *   → page-script が `local_` の番号を付けてくるので、**その番号でも記録する**。
     *     run_id は「点検の行を1つに束ねる」ための物なので、無ければ**その場の番号**で代用する。
     */
    var _rid = msg.runId || (msg.audit && msg.audit.run_id) || ("local_" + Date.now().toString(36));
    var run = _auditTracker.get(_rid);
    // ★ 2.8.265: 知らない番号でも、同じお客さん・サイトで開いている一括の回があればそこへ足す（_auditOnFillProgress と同じ）
    if (!run && msg.customerId != null) {
      var _openBulkD = _auditTracker.findOpen(msg.customerId, msg.site || "realpro");
      if (_openBulkD && _openBulkD.trigger && _openBulkD.trigger !== "single" && _openBulkD.trigger !== "local") {
        run = _openBulkD;
        _rid = _openBulkD.run_id;
      }
    }
    if (!run) {
      var st = await _auditState();
      if (!st.enabled) return;
      // popup が started を送り済み（post_started:false）
      // 2026-09-27: 広げてかどうかは popup の started が正（is_wide を入れている）。ここで既定の false を持つと finished が
      //   is_wide=false で上書きし、広げての個別の検索が「ピンポイント」と記録されていた（自動で広げる連鎖が誤って動く）
      //   → 覚え書き（popup の _auditTag が残す）から読み、分からなければ null（finished で送らない＝started の値のまま）
      var _sm = await _searchModeFor(msg.customerId, msg.site);
      run = _auditTracker.begin({
        run_id: _rid, site: msg.site, customer_id: msg.customerId,
        trigger: msg.runId ? "single" : "local", mode: st.mode, post_started: false,
        is_wide: _sm ? _sm === "widen" : null,
      });
      var timer = setTimeout(function () { _auditSingleTimers.delete(_rid); _auditFinish(_rid, AUDIT_IDLE_CLOSE_EXTRA()); }, AUDIT_SINGLE_CLOSE_MS);
      _auditSingleTimers.set(_rid, timer);
    }
    var _pageErr = msg.pageError || msg.error || null;
    _auditTracker.attachFill(_rid, { audit: msg.audit || null, error: _pageErr });
    if (!run.human_search) _auditCloseHumanSearchRuns(run.site, _rid);
    // 2026-09-29 見張り（C1・C2）: ここまで来た回はブレインモード（点検の記録がある回）だけ。待たない
    _watchAfterFill(msg, run, sender);
    /**
     * ★ 2026-11-15 **実測で見つけた「完走率が低い」本当の原因**:
     *
     *   ⚠ `brain_normal / single` が **完走20回・止まり385回**（止まった回にも人の操作が 1016手 入っている）。
     *     `brain_staff / single` も 完走11・止まり188。
     *     統括はこれを見て「完走率8%・検索が押せていない」と判断していたが、
     *     **実際は人が最後まで操作して検索を押していた**（`filled.ops` が35〜53手）。
     *
     *   なぜ閉じないか: `finished` を送るのは
     *     ① 一括の結果が届いた時（`_auditOnBatchDone`・`trigger === "single"`）
     *     ② 失敗した時（`_pageErr`）
     *     ③ レインズ（結果の取り込みが無い）
     *   の3つだけ。**通常/スタッフモードの人の検索は①②③のどれにも当たらない**ので、
     *   `started` のまま20分残り、見回り（`sweepSearchAudits`）に `abandoned` にされていた。
     *   → **止まっていないのに止まったと記録されていた**（統括の判断が狂う最大の原因）。
     *
     *   → 人の検索（`brain_normal` / `brain_staff`）は**結果の取り込みが無い**ので、
     *     `fill-done` が届いた時点で閉じる（理由も段に残す）。
     *     ⚠ 自動（`brain_aix`）は今まで通り結果を待つ（勝手に閉じない）。
     */
    /**
     * ★ 2026-11-22 2.8.185 audit#1584 実測 → ★ 2.8.186 修正:
     *   brain_staff は **スタッフ選択だけ**でも検索後に AD並び替え→PDF押しがある
     *   （mode-core: staff → autoSend）。旧は `_autoModeChosen`（自動/AIXのみ）で
     *   早期クローズを止めていたため、スタッフ単独では human_search_done で閉じ、
     *   並べ替え印（dl:sort_* / search_to_sort / list_flow）が監査に残らなかった。
     *   → 自動／AIX／スタッフのときは閉じない（結果・並び替えを待つ）。
     */
    var _humanRun = run.mode === "brain_normal" || run.mode === "brain_staff";
    if (_humanRun && _keepAuditOpenAfterFill()) _humanRun = false;
    if (!_pageErr && _humanRun && (run.trigger === "single" || run.trigger === "local")) {
      _auditStep(_rid, "human_search_done", "人が押した検索（結果の取り込みは無い）→ ここで閉じる");
      _auditFinish(_rid, {});
      return;
    }
    var _hasFillW = false;
    try {
      var _cidFill = run.property_customer_id != null ? String(run.property_customer_id) : "";
      _hasFillW = _fillDoneWaiters.some(function (w) {
        return _waiterSiteMatch(w, run.site) && (!w.customerId || !_cidFill || String(w.customerId) === _cidFill);
      });
    } catch (_) { _hasFillW = false; }
    // レインズは結果の読み取り（一括送信）が無いので fill-done で閉じる。個別の検索、または SW再起動で復元／待ち手消滅後に失敗が来た時は即閉じる
    if (run.site === "reins" || (_pageErr && (run.trigger === "single" || run.trigger === "local" || run.restored || (!_manualBulkAlive && !_batchLoopAlive && !_hasFillW)))) {
      _auditFinish(_rid, _pageErr ? { error: _pageErr } : {});
    }
  } catch (e) { console.warn("[search-audit] fill-done の記録に失敗:", e && e.message); }
}

// bulk-dl.js / itandi-bulk-dl.js の結果を、そのお客様のまだ閉じていない回に足す
function _auditOnBatchDone(customerId, propertyCount, audit, opt) {
  try {
    if (!_auditTracker) return;
    var site = audit && audit.site ? audit.site : null;
    var run = _auditTracker.findOpen(customerId != null ? String(customerId) : null, site);
    if (!run) return;
    var res = Object.assign({}, audit || {});
    delete res.site;
    // ★ 2.8.399 竹内さん「送付したってことを把握できてない・すごく完了してた方」:
    //   送付完了の合図（axlx-batch-customer-done）を受け取った印。送付0件でも「送付済み」と誤判定しないための正本。
    res.batch_done = true;
    if (propertyCount != null) res.property_count = propertyCount;
    // 2026-12-09 H: batch-done 時点でも件数欄を必ず数にする（あとで finish でも再正規化）
    try {
      var _Ae = self.AxlxSearchAudit;
      if (_Ae && _Ae.ensureResultCounts) res = _Ae.ensureResultCounts(res);
    } catch (_) {}
    _auditTracker.attachResult(run.run_id, res);
    var _hasBatchW = false;
    try {
      var _cidB = customerId != null ? String(customerId) : "";
      _hasBatchW = _batchCustomerDoneWaiters.some(function (w) {
        return _waiterSiteMatch(w, site || run.site) && (!w.customerId || !_cidB || String(w.customerId) === _cidB);
      });
    } catch (_) { _hasBatchW = false; }
    // ★ 2.8.382: 個別検索は、第2希望の判断を書いてから閉じる
    if (opt && opt.deferFinish) return;
    // ★ 2.8.385 本番 #1781: 送付の途中で裏が落ち、戻した一括の回を送付完了の直後に閉じた。
    //   そのあとリセットの段が残らず、第2希望の検索も始まらなかった。一括はリセットと第2希望の判断が終わるまで閉じない。
    if (run.trigger === "bulk_manual") return;
    if (run.trigger === "single" || run.restored || (!_manualBulkAlive && !_batchLoopAlive && !_hasBatchW)) {
      _auditFinish(run.run_id, {});
    }
  } catch (e) { console.warn("[search-audit] 結果の記録に失敗:", e && e.message); }
}

// そのお客様のまだ閉じていない回の run_id（_scrapeAndSendRealpro から印を付ける時）
function _auditOpenRunId(customerId, site) {
  try {
    var run = _auditTracker && _auditTracker.findOpen(customerId != null ? String(customerId) : null, site || null);
    return run ? run.run_id : null;
  } catch (_) { return null; }
}

// ── 修正4: 検索完了シグナル（fill-done）待機インフラ ─────────────────────────
// page-script.js / itandi-page-script.js が検索実行後に postMessage する
// 'aixlinx-fill-done' を content script が axlx-fill-done として中継してくる。
// スクレイプ側は autofill 発火「前」に _createFillDoneWaiter() で Promise を
// 作成しておき、シグナル受信（true）またはタイムアウト（false）を待つ。
var _fillDoneWaiters = [];

// Fix 2: モジュールレベルの同期ストップフラグ。
// chrome.storage.local.get の非同期ラグなしに即座に参照できる。
// stop_command (Realtime WebSocket) と axlx-force-stop-batch (window.postMessage 経由)
// の両方で true にセットする。バッチ開始時に false へリセットする。
var _batchShouldStop = false;
// 2.8.128 busy_other_customer で断られて最後にやり直し済みのお客さん（一括ごとに作り直す）
var _busyRetried = new Set();
var _resultRetried = new Set(); // 2.8.278 結果の見出しが希望と違った客の入れ直し済み

// resolve 値は { timedOut: boolean, error: string|null } に統一。
// error は page-script.js が fill-done に載せたエラー内容（フォールバック検索は実行済み）。
// 2026-09-18 竹内（一括検索で違うお客さんの条件が送られるバグ）:
//   タイムアウトで捨てた待ちの顧客 ID を覚えておき、**遅れて届いたシグナル**を無視する。
//   これが無いと「顧客Aの待ちがタイムアウト → 次へ → 顧客Aの fill-done が遅れて到着 →
//   顧客Bの待ちを解決 → まだ検索中の画面を顧客Bとしてスクレイプ」が起きる
var _abandonedFillDoneIds = new Map(); // customerId -> 捨てた時刻(ms)
var ABANDONED_FILL_DONE_TTL_MS = 10 * 60 * 1000;

function _sweepAbandonedFillDoneIds() {
  var now = Date.now();
  _abandonedFillDoneIds.forEach(function (at, id) {
    if (now - at > ABANDONED_FILL_DONE_TTL_MS) _abandonedFillDoneIds.delete(id);
  });
}

// 2026-09-30 v2.5.43 同時の回（同じお客様のリアプロと ITANDI が並んで走る）: 捨てた記録はお客様×サイト（鍵 "id|site"）。
//   旧はお客様だけだったので、ITANDI の待ちを捨てるとリアプロの fill-done まで「遅れて届いた」と無視された
function _abandonKey(customerId, site) { return String(customerId) + "|" + (site || ""); }
function _markFillDoneAbandoned(customerId, site) {
  if (!customerId) return;
  _abandonedFillDoneIds.set(_abandonKey(customerId, site), Date.now());
  _sweepAbandonedFillDoneIds(); // 無限に溜めない
}

/**
 * 捨てた記録を消す（その顧客をもう一度検索し直す時に、遅延シグナル扱いのまま詰まらないように）。
 * 一括検索は1人につき1回 _createFillDoneWaiter を作るので、作る時に必ず消す。
 */
function _clearFillDoneAbandoned(customerId, site) {
  if (customerId) _abandonedFillDoneIds.delete(_abandonKey(customerId, site));
}

// その合図のサイトで捨てたお客様の ID（サイトの分からない記録・合図は両方に効かせる＝取り違えない側）
function _abandonedIdsFor(site) {
  var out = new Set();
  _abandonedFillDoneIds.forEach(function (_at, key) {
    var i = key.lastIndexOf("|");
    var id = i >= 0 ? key.slice(0, i) : key, s = i >= 0 ? key.slice(i + 1) : "";
    if (!site || !s || s === site) out.add(id);
  });
  return out;
}

function _notifyFillDone(site, customerId, error) {
  _sweepAbandonedFillDoneIds(); // 期限切れの記録を落としてから判定に渡す
  // 誰の分かの判定（捨てた顧客の遅延シグナルの無視も含む）は fill-done-match.js（純関数・テストあり）に1本化
  var sel = self.AxlxFillDoneMatch.selectWaiters(
    _fillDoneWaiters,
    { site: site || null, customerId: customerId || null },
    _abandonedIdsFor(site || null)
  );
  if (!sel.resolve.length) {
    console.warn("[fill-done] 解決しない（" + sel.reason + "） customerId=" + customerId + " site=" + site
      + " 待ち=" + _fillDoneWaiters.map(function (w) { return w.customerId || "(id無)"; }).join(","));
    return;
  }
  sel.resolve.forEach(function (w) {
    clearTimeout(w.timer);
    try { if (w.stopInterval) clearInterval(w.stopInterval); } catch (_) {}
    w.resolve({ timedOut: false, error: error || null });
  });
  _fillDoneWaiters = _fillDoneWaiters.filter(function (w) { return sel.resolve.indexOf(w) < 0; });
}

// fill-done（自動入力完了の合図）を待つ上限。page-script 側のウォッチドッグより5秒長くする
// itandi は路線ごとに駅リストが切り替わり、「電車1本」の沿線全駅選択（13路線）で時間がかかるため150秒＋5秒（2026-09-12 竹内）
// 2026-09-14 竹内「時間かかっても大丈夫」: page-script のウォッチドッグ 240秒＋5秒
// 2026-11-10 v2.5.96 竹内さん「駅も一気に選択してしまう・上下の時間もはやすぎる」: 駅は1つ 320〜900ms にしたので、
//   沿線の全駅（40〜120駅）を選ぶと 40〜110秒かかる。リアプロも 90秒では足りないため 240秒にする（itandi と同値）
// 2026-11-10 v2.6.14 竹内さん「人間のように」で全操作を人の速度にした結果、245秒でも足りなくなった
//   （条件を1つずつ選ぶ・カーソルを動かす・迷う・たまに手が止まる）。**人が作業する時間**に合わせて 15分にする。
//   ⚠ 止まったまま15分待つのは長いので、page-script 側の見張り（無進捗の検出）で先に止める（下の _stallWatch）
// ★ 2026-11-18 竹内さん「タイムアウトがボトルネック／かなり長い時間・15分など」:
//   旧 905秒≈15分でも9区＋間取りリトライで足りない → 両サイト 30分。進捗で更に延長。
var FILL_DONE_TIMEOUT_MS = { itandi: 1800000, realnetpro: 1800000 };
/** 応答するタブが無いまま進みが無い時に待ちを閉じるまで（画面が生きていれば止まり見張りが先に次客へ進める） */
var FILL_NO_RESPONSE_CLOSE_MS = 5 * 60 * 1000;
function _fillDoneTimeoutMs(site) {
  return FILL_DONE_TIMEOUT_MS[site] || 900000; // 既定も15分（旧90秒は短すぎ）
}

function _createFillDoneWaiter(site, customerId, timeoutMs) {
  // 2026-09-18: この顧客を新しく待ち始める＝前回「捨てた」記録は用済み（再検索が詰まらないように消す）
  _clearFillDoneAbandoned(customerId, site);
  try { _clearEarlyBatchDone(customerId, site === "itandi" ? "itandi" : "realnetpro"); } catch (_) {} // 新しい回の始まり＝前の回の「先に届いた完了」は用済み
  return new Promise(function (resolve) {
    var entry = { site: site || null, customerId: customerId || null, resolve: resolve, timer: null };
    // Fix 3: _batchShouldStop を 500ms ごとにポーリングし、true になったら即解決する。
    // これにより 90秒ブロッキングが最大 500ms 遅延に短縮される。
    var stopInterval = setInterval(function () {
      if (!_batchShouldStop) return;
      clearInterval(stopInterval);
      clearTimeout(entry.timer);
      var idx = _fillDoneWaiters.indexOf(entry);
      if (idx >= 0) _fillDoneWaiters.splice(idx, 1);
      console.log("[fill-done-waiter] _batchShouldStop 検知 → stopped:true で解決");
      resolve({ timedOut: false, stopped: true, error: null });
    }, 500);
    entry.stopInterval = stopInterval; // 合図で解く時にも止める（残ると後のお客さんの「止める」で空の解決を呼ぶ）
    var onTimeout = function (extra) {
      clearInterval(stopInterval);
      clearTimeout(entry.timer);
      var idx = _fillDoneWaiters.indexOf(entry);
      if (idx >= 0) _fillDoneWaiters.splice(idx, 1);
      // 2026-09-18: 捨てたことを覚えておく。後から届くこの顧客の fill-done で
      //   次の顧客の待ちが解決される（＝違うお客さんの条件で送られる）のを防ぐ
      _markFillDoneAbandoned(entry.customerId, entry.site);
      console.warn("[fill-done-waiter] タイムアウト customerId=" + entry.customerId + " site=" + entry.site + (extra ? "（" + extra + "）" : ""));
      // 2026-09-29 v2.5.40 本当の時間切れの時だけ画面を撮る（検索しないと決めて閉じた時＝extra ありは撮らない）
      if (!extra) _snapOnEvent("fill_timeout", "検索の完了の合図（fill-done）が来ない customer=" + entry.customerId + " site=" + entry.site);
      /**
       * ★ 2026-11-17 連携: fill-done 無しで捨てる前に、開いている点検を finish する。
       *   旧は catch 任せ → _batchAudit が無い／拡張落ちで started のまま → sweep が
       *   abandoned + steps空（stalled:realpro:none）にしていた。
       */
      try {
        var _toRun = _auditTracker && _auditTracker.findOpen
          ? _auditTracker.findOpen(entry.customerId, entry.site || "realpro")
          : null;
        if (_toRun && _toRun.run_id) {
          _auditTracker.step(_toRun.run_id, "fill_timeout", extra ? String(extra).slice(0, 80) : "fill-done未着");
          _auditFinish(_toRun.run_id, {
            error: extra ? String(extra) : "fill-done timeout",
            error_kind: extra ? "cancelled" : "fill_timeout",
          });
        }
      } catch (_) {}
      resolve({ timedOut: true, error: null, cancelled: !!extra });
    };
    entry.timer = setTimeout(onTimeout, timeoutMs || FILL_DONE_TIMEOUT_MS.realnetpro || 900000);
    /**
     * ★ 2026-11-19 竹内さん「タイムアウトでボトルネックとなっている部分を取り除いていく」（audit #1493）:
     *   入力の初めに1回だけ「前に出す」を試し、それでも見えない（最小化・別のデスクトップ・画面ロック）と
     *   ページのタイマーが止められて入力が進まないまま 30分の待ち切れまで待っていた（1864秒・fill_timeout）。
     *   → 進捗が2分無い間だけ1分ごとにタブが見えているかを確かめ、見えなければウィンドウを戻す。
     *     4回続けて見えないままなら、理由を付けて待ちを閉じる（約6分・進捗がある間は何もしない）。
     */
    var _hidLastProg = Date.now(), _hidN = 0, _hidBusy = false, _deadN = 0;
    var _hidWatch = setInterval(function () {
      if (_fillDoneWaiters.indexOf(entry) < 0) { clearInterval(_hidWatch); return; }
      if (_hidBusy || Date.now() - _hidLastProg < 120000) return;
      _hidBusy = true;
      _fillTabHiddenCheck(entry).then(function (r) {
        _hidBusy = false;
        if (_fillDoneWaiters.indexOf(entry) < 0) { clearInterval(_hidWatch); return; }
        // 応答するタブが1つも無いまま進みが5分無い＝画面が固まった。生きている画面の30分は待たず、2回続けば閉じて次客へ
        if (!r) {
          var _deadSec = Math.round((Date.now() - _hidLastProg) / 1000);
          if (_deadSec * 1000 < FILL_NO_RESPONSE_CLOSE_MS) return;
          _deadN++;
          try {
            var _deadRun = _auditTracker && _auditTracker.findOpen
              ? _auditTracker.findOpen(entry.customerId, entry.site === "itandi" ? "itandi" : "realpro")
              : null;
            _auditStep(_deadRun && _deadRun.run_id, "tab_no_response_stall", _deadN + "回目: タブが応答しないまま進捗" + _deadSec + "秒無し");
          } catch (_) {}
          if (_deadN >= 2) {
            clearInterval(_hidWatch);
            onTimeout("AXLX_TAB_NO_RESPONSE: 画面が応答しないまま入力が" + _deadSec + "秒進みません → 次のお客さんへ");
          }
          return;
        }
        _deadN = 0;
        if (!r.hidden) { _hidN = 0; return; }
        _hidN++;
        var _hidRun = null;
        try {
          _hidRun = _auditTracker && _auditTracker.findOpen
            ? _auditTracker.findOpen(entry.customerId, entry.site === "itandi" ? "itandi" : "realpro")
            : null;
        } catch (_) { _hidRun = null; }
        var _hidRid = _hidRun && _hidRun.run_id;
        var _hidSec = Math.round((Date.now() - _hidLastProg) / 1000);
        _auditStep(_hidRid, "tab_hidden_stall", _hidN + "回目: タブが見えないまま進捗" + _hidSec + "秒無し→ウィンドウを戻す");
        _restoreWindowForTab(r.tabId, _hidRid, entry.site === "itandi" ? "ITANDI: " : "リアプロ: ").catch(function () {});
        if (_hidN >= 4) {
          clearInterval(_hidWatch);
          onTimeout("AXLX_TAB_HIDDEN: ウィンドウが隠れていて入力が進みません（最小化・別のデスクトップ・画面ロック）。画面を前に出してからもう一度");
        }
      }, function () { _hidBusy = false; });
    }, 60000);
    // 2026-09-27 v2.5.32: タブを読み直して1回やり直す時は待ちを始めから数え直す（_restartFillDoneWaiter）／
    //   検索しないと決めた時（タブが応答しない・地域が決まらない）は待たずに閉じる（_endFillDoneWaiter）
    entry.restart = function () {
      clearTimeout(entry.timer);
      entry.timer = setTimeout(onTimeout, timeoutMs || FILL_DONE_TIMEOUT_MS.realnetpro || 900000);
      _hidLastProg = Date.now();
      _hidN = 0;
      _deadN = 0;
    };
    entry.end = function (why) { onTimeout(why || "検索しない"); };
    _fillDoneWaiters.push(entry);
  });
}
/** 待っているお客さんのタブ（無ければそのサイトの応答するタブ）が全部 hidden か。{ hidden, tabId } or null */
async function _fillTabHiddenCheck(entry) {
  var isIt = entry && entry.site === "itandi";
  var tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: isIt ? ["*://itandibb.com/*", "*://*.itandibb.com/*"] : ["*://realnetpro.com/*", "*://*.realnetpro.com/*"] });
  } catch (_) { tabs = []; }
  if (!tabs || !tabs.length) return null;
  var probes = [];
  for (var i = 0; i < tabs.length && i < 4; i++) {
    var p = null;
    try { p = isIt ? await _probeItandiTab(tabs[i].id) : await _probeRealproTab(tabs[i].id); } catch (_) { p = null; }
    if (p && p.pong) probes.push({ tabId: tabs[i].id, p: p });
  }
  var mine = probes.filter(function (x) { return x.p.fillCustomerId && String(x.p.fillCustomerId) === String(entry.customerId); });
  var cand = mine.length ? mine : probes;
  if (!cand.length) return null;
  return { hidden: cand.every(function (x) { return x.p.vis === "hidden"; }), tabId: cand[0].tabId };
}
function _findFillDoneWaiter(site, customerId) {
  for (var i = 0; i < _fillDoneWaiters.length; i++) {
    var w = _fillDoneWaiters[i];
    if (String(w.customerId) === String(customerId) && (!site || !w.site || w.site === site)) return w;
  }
  return null;
}
function _restartFillDoneWaiter(site, customerId) { var w = _findFillDoneWaiter(site, customerId); if (w && w.restart) w.restart(); }
function _endFillDoneWaiter(site, customerId, why) { var w = _findFillDoneWaiter(site, customerId); if (w && w.end) w.end(why); }

// ── 全ページ送信完了（axlx-batch-customer-done）待機インフラ ─────────────────────────
// bulk-dl.js が tryNext→全ページ完了時に chrome.runtime.sendMessage で通知する。
// _scrapeAndSendRealpro はこの Promise が解決するまで次顧客への移行を待つ。
var _batchCustomerDoneWaiters = [];
/**
 * 送付途中の hold（axlx_pipeline_send_hold）の番号。15分を過ぎた物・時刻の無い旧形式（文字だけ）は無いものとする。
 *   ★ 2026-11-20: 旧は storage.local に期限無しで残り、ブラウザを開き直しても後のお客さんが全員 SEND_HOLD で飛ばされ得た。
 *   anyAge=true は「完了合図で落とす」時用（古くても番号が合えば落とす）。
 */
function _sendHoldCid(v, anyAge) {
  try {
    if (!v) return null;
    if (typeof v === "string") return anyAge ? v : null;
    if (!v.cid) return null;
    if (!anyAge && (!v.at || Date.now() - Number(v.at) > 15 * 60 * 1000)) return null;
    return String(v.cid);
  } catch (_) { return null; }
}
// 待ちが解けた／切れたお客さんの番号（遅れて届く前のお客さんの合図を、次の人の待ちに当てないため・1時間）
var _finishedCids = new Map();
function _markFinishedCid(cid) {
  if (!cid) return;
  try {
    var now = Date.now();
    _finishedCids.set(String(cid), now);
    _finishedCids.forEach(function (at, k) { if (now - at > 3600000) _finishedCids.delete(k); });
  } catch (_) {}
}
function _isRecentlyFinishedCid(cid) {
  try {
    if (!cid) return false;
    var at = _finishedCids.get(String(cid));
    if (!at || Date.now() - at > 3600000) return false;
    for (var i = 0; i < _batchCustomerDoneWaiters.length; i++) {
      if (_batchCustomerDoneWaiters[i].customerId && String(_batchCustomerDoneWaiters[i].customerId) === String(cid)) return false;
    }
    return true;
  } catch (_) { return false; }
}

// 2026-09-30 v2.5.43 同時の回（リアプロと ITANDI が同じお客様で並んで走る）: 待ち手はサイトも持ち、合図の送り主のタブの URL（site）で当てる。
//   site が分からない合図（旧の経路）は今までどおりお客様 ID だけで当てる（待ちが1本の時）
function _waiterSiteMatch(w, site) { return !site || !w.site || String(w.site) === String(site); }
function _notifyBatchCustomerDone(customerId, propertyCount, audit, site, skippedRun) {
  var target = null;
  // 厳密一致優先
  if (customerId) {
    for (var _bdi = 0; _bdi < _batchCustomerDoneWaiters.length; _bdi++) {
      var _bdw = _batchCustomerDoneWaiters[_bdi];
      if (_bdw.customerId && String(_bdw.customerId) === String(customerId) && _waiterSiteMatch(_bdw, site)) { target = _bdw; break; }
    }
  } else {
    for (var _bdi2 = 0; _bdi2 < _batchCustomerDoneWaiters.length; _bdi2++) {
      var _bdw2 = _batchCustomerDoneWaiters[_bdi2];
      if (!_bdw2.customerId) { target = _bdw2; break; }
    }
  }
  if (!target) {
    /**
     * ★ 2026-11-19 (2.8.127) 竹内さん「次のお客さんに移る場面のところで固まってしまった」:
     *   番号が合わない（押している間に画面側でお客さんが選び直された・番号が取れなかった）時、
     *   旧は何もせず、待ちが20分（送付が進んだ後は45分）切れるまで次へ進まなかった。
     *   → そのサイトで待っている回が**1本だけ**なら、それが終わった回なので解く（番号のずれは記録に残す）。
     *   2本以上ある時は取り違えを避けて今まで通り何もしない。
     */
    var _only = [];
    for (var _oi = 0; _oi < _batchCustomerDoneWaiters.length; _oi++) {
      if (_waiterSiteMatch(_batchCustomerDoneWaiters[_oi], site)) _only.push(_batchCustomerDoneWaiters[_oi]);
    }
    /**
     * ★ 2026-11-20 竹内さん「前のお客さんと今検索しているお客さんの把握」:
     *   待ちが切れて次へ進んだ前のお客さんの遅れた合図が、次のお客さんの待ちを解いていた（次の人は送らずに完了扱い）。
     *   → 合図の番号が「もう終わった／待ちが切れたお客さん」なら、1本だけでも解かない。
     */
    if (_only.length === 1 && customerId && (skippedRun || _isRecentlyFinishedCid(customerId))) {
      console.warn('[AX] _notifyBatchCustomerDone: 終わった前のお客さんの遅れた合図 → 次のお客さんの待ちは解かない 合図=' + customerId + ' 待ち=' + _only[0].customerId);
      try { _snapOnEvent("batch_done_late_prev", "前のお客さん " + customerId + " の遅れた完了合図を、待ち " + _only[0].customerId + " に当てなかった"); } catch (_) {}
      return;
    }
    if (_only.length === 1) {
      target = _only[0];
      console.warn('[AX] _notifyBatchCustomerDone: 番号が合わないが待ちが1本だけ → 解く 合図=' + customerId + ' 待ち=' + target.customerId + ' ' + (site || ""));
      try { _snapOnEvent("batch_done_cid_mismatch", "完了合図の番号 " + customerId + " が待ち " + target.customerId + " と違うが、待ちが1本なので解いた"); } catch (_) {}
    }
  }
  if (!target) {
    console.warn('[AX] _notifyBatchCustomerDone: no waiter matched for', customerId, site || "");
    try { _snapOnEvent("batch_done_no_waiter", "完了合図 " + customerId + " に合う待ちが無い（待ち " + _batchCustomerDoneWaiters.length + "本）"); } catch (_) {}
    // 待ち手がまだ無い（fill-done 待ち→送付待ちの切替の隙間）なら覚えておき、後から作る待ち手がすぐ受け取る（2.8.128）
    // 「押さずに終わった」合図（skipped）は覚えない＝同じお客さんの次の回（駅のパス等）を先回りで終わらせない（2026-11-20）
    try { if (customerId && !skippedRun && _batchCustomerDoneWaiters.length === 0) _rememberEarlyBatchDone(customerId, site, propertyCount, audit); } catch (_) {}
    return;  // resolve しない・タイムアウト自然消化
  }
  clearInterval(target.stopInterval);
  clearTimeout(target.timer);
  var _bdIdx = _batchCustomerDoneWaiters.indexOf(target);
  if (_bdIdx >= 0) _batchCustomerDoneWaiters.splice(_bdIdx, 1);
  _markFinishedCid(target.customerId);
  // 2026-09-30 v2.5.42 ITANDI の「条件が効いていない形で止めた」（audit.guard）を待ち手に渡す（_scrapeAndSendRealpro → 1回だけ入れ直す）
  target.resolve({ ok: true, propertyCount: propertyCount != null ? propertyCount : null, guard: (audit && audit.guard_stopped && audit.guard) ? audit.guard : null, resultMismatch: (audit && audit.result_mismatch) ? audit.result_mismatch : null });
}

/**
 * ★ 2026-11-16 竹内さん「完了してから次のお客さんに移ることができるように」:
 *   一連ロック（axlx_pipeline_job）を storage＋popup メモリの両方から外す。
 *   完了直後に次客 switch が来る競合・fill/batch 失敗でロックが残る抜けを止める。
 *   customerId を渡すと「その客のロックだけ」外す（次客が既に始まっていたら触らない）。
 */
function _releasePipelineLock(reason, customerId) {
  return new Promise(function (resolve) {
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      resolve();
    };
    var _cid = customerId != null ? String(customerId) : null;
    var _notify = function () {
      console.log("[AX] 一連ロック解除(bg): " + (reason || "") + (_cid ? " cid=" + _cid : ""));
      var payload = { type: "axlx-pipeline-clear", reason: reason || "release", customerId: _cid };
      try {
        chrome.runtime.sendMessage(payload, function () { void chrome.runtime.lastError; });
      } catch (_) {}
      try {
        chrome.tabs.query({}, function (tabs) {
          var left = 1;
          var tick = function () { if (--left <= 0) finish(); };
          (tabs || []).forEach(function (t) {
            if (!t || !t.id || !t.url) return;
            if (!/realnetpro\.com|itandibb\.com|system\.reins\.jp/.test(String(t.url))) return;
            left++;
            try {
              chrome.tabs.sendMessage(t.id, payload, function () {
                void chrome.runtime.lastError;
                tick();
              });
            } catch (_) { tick(); }
          });
          tick();
        });
      } catch (_) { finish(); }
    };
    try {
      chrome.storage.local.get("axlx_pipeline_job", function (st) {
        void chrome.runtime.lastError;
        var job = st && st.axlx_pipeline_job;
        var shouldRemove = !job || !_cid || String(job.customerId) === _cid;
        if (shouldRemove) {
          chrome.storage.local.remove("axlx_pipeline_job", function () {
            void chrome.runtime.lastError;
            _notify();
          });
        } else {
          console.log("[AX] 一連ロック storage 解除スキップ（別客進行中）: 進行=" + (job.name || job.customerId) + " / 対象=" + _cid);
          _notify();
        }
      });
    } catch (_) { finish(); }
    // storage コールバックが来ない時の保険
    setTimeout(finish, 800);
  });
}

/**
 * ★ 2026-11-18 平田・search_audits 1482: batch_timeout（5分無進捗）が送付途中の一連を壊した。
 *   竹内さん「タイムアウトも完成度高ければする必要ない／1人のお客さんは物件送るまで」。
 *   → 無進捗の定義だけにするが、**進捗の合図が一度でも来た後**は待ち上限を延ばす（送付中の誤切り上げ防止）。
 */
// ★ 2026-11-18 竹内さん「タイムアウトがボトルネック／かなり長い・15分など」: 初回20分／進捗後45分無進捗のみ。
var BATCH_IDLE_MS = 1200000; // 初回・合図前の無進捗上限（20分）
var BATCH_IDLE_ACTIVE_MS = 2700000; // 送付・ページ送り中（ハートビート後）の無進捗上限（45分）

function _extendFillDoneWaitersOnProgress(customerId, site, why) {
  var siteKey = site === "itandi" ? "itandi" : site === "reins" ? "reins" : "realnetpro";
  for (var i = 0; i < _fillDoneWaiters.length; i++) {
    var w = _fillDoneWaiters[i];
    if (customerId && w.customerId && String(w.customerId) !== String(customerId)) continue;
    if (site && w.site && w.site !== siteKey && w.site !== site) continue;
    if (w.restart) w.restart();
  }
  _watchProgress(why || "fill途中", siteKey);
}

/**
 * ★ 2026-11-19 (2.8.128) 竹内さん「ちゃんと改善されたのか／徹底的に」:
 *   実測（search_audits 1530・1535・1538）: 検索ボタンを押した後に fill-done の合図が届かず idle_close になっても、
 *   リアプロの一覧では PDF の送付（axlx-batch-progress）は普通に始まっていた。
 *   旧は「fill-done が来ない」だけで最大30分（既定）待ち → 次のお客さんへ進めない／進んでも「検索完了シグナルが届きません」で失敗扱い。
 *   ・一覧側から「この客の送付が進んでいる／終わった」合図が来た＝検索は終わっている → 待っている fill-done を解く（_impliedFillDone）
 *   ・完了の合図が、待ち手が出来る前に来た時（fill-done 待ち → 送付待ちの切替の隙間）は覚えておき、後から作る待ち手がすぐ受け取る
 */
var _earlyBatchDone = []; // { customerId, site, propertyCount, guard, at }
var EARLY_BATCH_DONE_TTL_MS = 3 * 60 * 1000;
function _rememberEarlyBatchDone(customerId, site, propertyCount, audit) {
  var now = Date.now();
  _earlyBatchDone = _earlyBatchDone.filter(function (e) { return now - e.at < EARLY_BATCH_DONE_TTL_MS; });
  _earlyBatchDone.push({ customerId: customerId ? String(customerId) : null, site: site || null, propertyCount: propertyCount != null ? propertyCount : null, guard: (audit && audit.guard_stopped && audit.guard) ? audit.guard : null, resultMismatch: (audit && audit.result_mismatch) ? audit.result_mismatch : null, at: now });
}
function _takeEarlyBatchDone(customerId, site) {
  var now = Date.now();
  for (var i = 0; i < _earlyBatchDone.length; i++) {
    var e = _earlyBatchDone[i];
    if (now - e.at >= EARLY_BATCH_DONE_TTL_MS) continue;
    if (!customerId || !e.customerId || String(e.customerId) !== String(customerId)) continue;
    if (site && e.site && String(e.site) !== String(site)) continue;
    _earlyBatchDone.splice(i, 1);
    return e;
  }
  return null;
}
function _clearEarlyBatchDone(customerId, site) {
  if (!customerId) return;
  _earlyBatchDone = _earlyBatchDone.filter(function (e) {
    return !(e.customerId && String(e.customerId) === String(customerId) && (!site || !e.site || String(e.site) === String(site)));
  });
}
/** 一覧側の送付の合図から、待っている fill-done を解く。番号が合う待ち、または番号が無い時に待ちがそのサイトで1本だけの時に限る（取り違えない） */
function _impliedFillDone(customerId, site, why) {
  try {
    var siteKey = site === "itandi" ? "itandi" : site === "reins" ? "reins" : "realnetpro";
    var cands = _fillDoneWaiters.filter(function (w) { return !w.site || w.site === siteKey || w.site === site; });
    var hit = null;
    if (customerId) {
      hit = cands.filter(function (w) { return w.customerId && String(w.customerId) === String(customerId); })[0] || null;
      // 番号が違う待ちしか無い時は何もしない（前のお客さんの遅れた合図で次のお客さんを解かない）
    } else if (cands.length === 1) {
      hit = cands[0];
    }
    if (!hit) return false;
    clearTimeout(hit.timer);
    try { _notifyFillDone(hit.site || siteKey, hit.customerId, null); } catch (_) { return false; }
    try {
      var rid = _auditOpenRunId(String(hit.customerId), hit.site === "itandi" ? "itandi" : "realpro");
      if (rid) _auditStep(rid, "fill_done_implied", String(why || "送付の合図").slice(0, 80) + "（fill-doneは届かなかったが一覧で送付が進んでいるので完了とみなす）");
    } catch (_) {}
    console.warn("[fill-done] 届かなかったが一覧で送付が進んでいる → 完了とみなす customer=" + hit.customerId + " " + (why || ""));
    return true;
  } catch (_) { return false; }
}

function _createBatchCustomerDoneWaiter(customerId, timeoutMs, site) {
  var _early = _takeEarlyBatchDone(customerId, site);
  if (_early) {
    try { _snapOnEvent("batch_done_early_taken", "完了の合図が待ち手より先に届いていた customer=" + customerId); } catch (_) {}
    return Promise.resolve({ ok: true, propertyCount: _early.propertyCount, guard: _early.guard, resultMismatch: _early.resultMismatch || null });
  }
  return new Promise(function(resolve) {
    var baseMs = timeoutMs || BATCH_IDLE_MS;
    var entry = { customerId: customerId || null, site: site || null, resolve: resolve, timer: null, stopInterval: null, timeoutMs: baseMs, sawProgress: false };
    var _idleMs = function() {
      return entry.sawProgress ? Math.max(baseMs, BATCH_IDLE_ACTIVE_MS) : baseMs;
    };
    var _expire = function() {
      clearInterval(entry.stopInterval);
      var idx = _batchCustomerDoneWaiters.indexOf(entry);
      if (idx >= 0) _batchCustomerDoneWaiters.splice(idx, 1);
      _markFinishedCid(entry.customerId);
      var lim = Math.round(_idleMs() / 1000);
      console.warn("[batch-done-waiter] " + lim + "秒（無進捗）タイムアウト customer=" + entry.customerId + (entry.site ? " site=" + entry.site : "") + (entry.sawProgress ? "（送付進捗あり）" : ""));
      _snapOnEvent("waiter_timeout", "全ページの送信の終わりの合図が " + lim + "秒来ない customer=" + entry.customerId + (entry.site ? " site=" + entry.site : ""));
      // ★ 2026-11-18: timedOut でも sawProgress を渡し、呼び出し元が「送付途中切り上げ」と「起動前停止」を分ける
      resolve({ timedOut: true, sawProgress: !!entry.sawProgress, idleMs: _idleMs(), sentCount: entry.sentCount || 0 });
    };
    // 「固定5分」→「無進捗5分」に変更:
    // 多ページの全ページ送信は5分を超えることがあり、固定タイムアウトのままだと
    // 送信中に次顧客の autofill が始まり検索リロードで送信が破壊されていた
    // （1顧客だけなら誰もページを触らないため完走する＝複数顧客のみ失敗する根本原因）。
    // bulk-dl.js / itandi-bulk-dl.js が送る axlx-batch-progress を受けるたびに延長する。
    entry.resetTimer = function(markProgress) {
      if (markProgress) entry.sawProgress = true;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(_expire, _idleMs());
    };
    entry.stopInterval = setInterval(function() {
      if (!_batchShouldStop) return;
      clearInterval(entry.stopInterval);
      clearTimeout(entry.timer);
      var idx = _batchCustomerDoneWaiters.indexOf(entry);
      if (idx >= 0) _batchCustomerDoneWaiters.splice(idx, 1);
      console.log("[batch-done-waiter] _batchShouldStop 検知 → stopped:true で解決");
      resolve({ stopped: true });
    }, 500);
    entry.resetTimer();
    _batchCustomerDoneWaiters.push(entry);
  });
}

// ── 全ページ送信の進捗ハートビート受信 → 該当waiterのタイムアウトを延長 ──
function _notifyBatchProgress(customerId, site, sentCount) {
  var targets = [];
  if (customerId) {
    for (var _bpi = 0; _bpi < _batchCustomerDoneWaiters.length; _bpi++) {
      var _bpw = _batchCustomerDoneWaiters[_bpi];
      if (_bpw.customerId && String(_bpw.customerId) === String(customerId) && _waiterSiteMatch(_bpw, site)) targets.push(_bpw);
    }
  }
  // customerId null / 不一致でも最古のwaiterにフォールバック（顧客は直列処理のため安全）
  //   2026-09-30 v2.5.43 同時の回で site が分からない時は両方を延ばす（違う方を切らせない側）
  if (!targets.length && _batchCustomerDoneWaiters.length) targets = _batchCustomerDoneWaiters.length === 1 ? [_batchCustomerDoneWaiters[0]] : _batchCustomerDoneWaiters.slice();
  targets.forEach(function (t) {
    // ★ 2026-11-18: 送付済み件数を控える（batch_timeout 時に「0件」と言わず部分送付として扱うため）
    if (sentCount > 0 && sentCount > (t.sentCount || 0)) t.sentCount = sentCount;
    if (t.resetTimer) t.resetTimer(true);
  });
  _watchProgress("送信の進み", site || (targets[0] && targets[0].site) || null);
}

// ── 2026-09-29 v2.5.40 一括の見張り・心拍・画面の写真 ─────────────────────────────
// 竹内「ブレインのAIX検索モードが隼斗さんで止まってしまっている。なぜ固まっているのか」
//   「拡張ツールでひらいているページの画面をみて判断できる事もできるのか？ …画面開いているのも目で見ることができるのが理想」
// ・見張り（_batchWatch）: 一括の回の今（誰・どのサイト・何を待っているか・最後の合図・最後に進んだ時刻）。
//   進むたびに（入力を始めた・fill-done・送信の進み・送信の終わり）時刻を新しくし、ロック（batchRunning）も1分に1回延ばす
//   （1人の送信が15分を超えてもロックの TTL で別の回が並んで走らないように。止まった時は延ばさない＝上限は1回の検索の見張り）
// ・1回の検索の上限（_startPassGuard・snapshot-core PASS_DEADLINE_MS）: 過ぎたら理由を付けて投げ、次のお客様へ進む
// ・心拍と頼まれた写真: アラーム sumora-snap-poll（1分）→ /api/extension-snapshots?poll=1（版・モード・実行中の回・許可の有無）
//   ※ pending（sumora-batch-poll）はロック中は最初で止まり、モードでも絞られる＝止まっている時ほど届かないので別にした
// ・止まりの写真: 一括が動いていて6分進みが無い／fill-done・送信の終わりの待ちの時間切れ／1回の検索の上限 → 撮る（上限: 1日20回・同じきっかけ3分に1回）
// ・撮る物: ページの文字（件数・ページ・モーダル・帯・フォームの値）＋拡張の状態＋ログの末尾80行＋（許可があれば）画面の写真
//   サイトへのアクセスは増えない（読み込み直し・クリックはしない）
var _batchLoopAlive = false;
// 手動の一括（axlx-manual-bulk-search）が動いている間 true（Realtime・アラームが二重に始めない）
var _manualBulkAlive = false;

/**
 * ★ 2.8.265 竹内さん「ここでとまった／なぜ次のお客さんのところに移らないのか／止まったら次に移る部分の把握」:
 *   旧は一括のループがメッセージの受け手の中の使い捨ての関数で、メモリにしか無かった。
 *   Chrome が裏（service worker）を止める／途中の await が返らないと、ループごと消えて次のお客さんへ進めなかった。
 *   → ループを関数にして、どこまで進んだか（axlx_bulk_queue）を storage.session に残し、
 *     止まった時は「済んだ客の次」から同じ関数でやり直せる形にした（_bulkKick・SW 起動時の再開・画面からの見張り）。
 *   o: { site, ids, isWide, startIndex, resume, why }
 */
async function _manualBulkRun(o) {
  var _bulkSite = o.site;
  var _bulkIds = Array.isArray(o.ids) ? o.ids : [];
  var _bulkIsWide = !!o.isWide;
  var _startIndex = Math.max(0, Number(o.startIndex) || 0);
  var _resume = !!o.resume;
  // ★ 2026-12-28 ■8: AIX（選択）の回は第2の段へ進まない（mode を1回読んで覚える・off/失敗でも守る）
  var _bulkMode = null;
  try { _bulkMode = await _readModeNow(); } catch (_) { _bulkMode = null; }
  var _myGen = ++_manualBulkGen;
  _manualBulkAlive = true;
  /** ★ 2.8.364: 詰まり／API失敗で「次客へ飛ばさず同じ客をやり直す」時は finally で全件完了にしない */
  var _bulkLeaveForRetry = false;
  /** ★ 2.8.373: 検索は済・送付かリセットがまだ。入れ直さず、全件完了にもしない */
  var _bulkHoldForSend = false;
  try {
    if (_resume) {
      try { await _bulkQueueLoad(); } catch (_) {}
      // ★ 2.8.376: 止めてリセットで記録が消えた一括は、遅れて来た再開でも始め直さない
      if (!_bulkQueue) { console.warn("[manual-bulk-search] 再開しない（一括の記録が無い＝止めてリセット済み）why=" + String(o.why || "")); return; }
    }
    if (!_resume) {
      // 前回バッチのストップ残留をクリア（即解決を防ぐ）
      _batchShouldStop = false;
      try { await chrome.storage.local.set({ batchStopRequested: false }); } catch(_) {}
      // 同一ブラウザ内に残っていた前の放置 run（やり直しで孤立した bulk_manual）を先に掃除する（abandoned 防止）
      try {
        if (_auditTracker && _auditTracker.listOpen) {
          var _oldBulkRuns = _auditTracker.listOpen();
          for (var _obi = 0; _obi < _oldBulkRuns.length; _obi++) {
            var _or = _oldBulkRuns[_obi];
            if (_or && _or.trigger === "bulk_manual" && _or.run_id) {
              _auditStep(_or.run_id, "bulk_superseded", "新しい一括開始により前回の残りを閉じる");
              _auditFinish(_or.run_id, { error: "superseded_by_new_bulk" });
            }
          }
        }
      } catch (_) {}
    } else {
      try {
        var _stopSt = await chrome.storage.local.get("batchStopRequested");
        if (_stopSt && _stopSt.batchStopRequested) { console.log("[manual-bulk-search] 再開しない（ストップ指示あり）"); _bulkQueueSave({ done: true, why: "stop_before_resume" }); return; }
      } catch (_) {}
      // ★ 2.8.379: 続ける前に、途切れたループの開いたままの回を閉じる（新しいループは客ごとに回を始め直す）
      try { await _auditRestoreP; _auditCloseLostBulkRuns(String(o.why || "resume"), _bulkSite); } catch (_) {}
    }
    // 2026-09-29 見張り: 前の回の「止める」は持ち越さない
    _watchStop = null;
    _watchSkipped = [];
    _busyRetried = new Set(); // 2.8.128 busy_other_customer のやり直し済みは一括ごとに作り直す
    _resultRetried = new Set(); // 2.8.278 結果の見出しが希望と違った客の入れ直し済み（1客1回・一括ごとに作り直す）
    /** ★ 2.8.214: 古い page-script のまま自動しない（再読込して版を合わせる）＋束も強制取込 */
    if (!_resume) try {
      var _pf = await _ensureRealproPageFresh("manual_bulk");
      console.log("[manual-bulk-search] page-fresh", _pf);
    } catch (_) {}
    try { await _refreshLearnedBundleQueued(true); } catch (_) {}
    var _bulkRes = await _fetchCustomerListWithRetry("https://sumora-ai-ui.vercel.app/api/property-customers", "manual-bulk");
    if (!_bulkRes.ok) throw new Error("顧客データ取得失敗");
    var _bulkAll = await _bulkRes.json();
    /**
     * ★ 2.8.364: 一覧に一瞬居ない客を filter で落とすと番号がずれ、第一希望の客が監査なしで飛ぶ。
     *   ids の順を保ち、欠ける客は ?id= で1人取得。取れなければ欠落印だけ残して位置は崩さない。
     */
    var _bulkTargets = [];
    for (var _ti = 0; _ti < _bulkIds.length; _ti++) {
      var _tid = String(_bulkIds[_ti]);
      var _tc = (_bulkAll || []).find(function (c) { return c && String(c.id) === _tid; }) || null;
      if (!_tc) {
        try { _tc = await _fetchOneCustomerById(_tid); } catch (_) { _tc = null; }
      }
      if (_tc) {
        _bulkTargets.push(_tc);
      } else {
        console.warn("[manual-bulk-search] 一覧にも ?id= にも居ない → 欠落印で位置を保つ id=" + _tid.slice(0, 8));
        _bulkTargets.push({ id: _tid, customer_name: "(取得失敗)", _axlxMissing: true });
      }
    }
    // 再開でも ids の長さ・順を崩さない（短く書き換えて index が別人を指す型を止める）
    var _bornNow = (_resume && _bulkQueue && Number(_bulkQueue.bornAt) > 0) ? Number(_bulkQueue.bornAt) : Date.now();
    _bulkQueueSave({ site: _bulkSite, ids: _bulkIds.map(String), names: _bulkTargets.map(function (c) { return String((c && c.customer_name) || "?"); }), isWide: _bulkIsWide, index: _startIndex, stage: "pre", done: false, startedAt: Date.now(), bornAt: _bornNow, sentCids: _resume && _bulkQueue && Array.isArray(_bulkQueue.sentCids) ? _bulkQueue.sentCids : [], handledCids: _resume && _bulkQueue && Array.isArray(_bulkQueue.handledCids) ? _bulkQueue.handledCids : [], apiFailByCid: (_resume && _bulkQueue && _bulkQueue.apiFailByCid) ? _bulkQueue.apiFailByCid : {}, retrySameByCid: (_resume && _bulkQueue && _bulkQueue.retrySameByCid) ? _bulkQueue.retrySameByCid : {} });
    try { await _bulkTierKeepBegin(_bornNow, _resume); } catch (_) {}
    console.log("[manual-bulk-search] ▶ " + (_resume ? "再開(" + (o.why || "") + ") " + (_startIndex + 1) + "人目から " : "") + "site=" + _bulkSite + " mode=" + (_bulkIsWide ? "wide" : "pinpoint") + " 対象=" + _bulkTargets.length + "人");
    /** ★ 2.8.217: 一括の誰・何件・次客を枠へ（把握） */
    var _bulkNames = _bulkTargets.map(function (c) { return String((c && c.customer_name) || "?"); });
    if (!_resume) try {
      // ★ 2.8.348: 開始直後から1人目の名前を把握に載せる（空のまま入力が進むと「誰か不明」になる）
      await _withTimeout(_publishBulkGrasp({
        total: _bulkTargets.length,
        index: 1,
        currentName: _bulkNames[0] || "",
        currentId: _bulkTargets[0] && _bulkTargets[0].id != null ? String(_bulkTargets[0].id) : "",
        nextName: _bulkNames[1] || "",
        nextId: _bulkTargets[1] && _bulkTargets[1].id != null ? String(_bulkTargets[1].id) : "",
        names: _bulkNames,
        waitingFor: null,
        nextMove: "条件を1つずつ入れる",
        currentAction: "1人目の条件を準備している最中",
        lastSearch: null,
      }), 8000, "publish_start");
    } catch (_) {}
    /**
     * 2026-11-11 竹内さん「また時間はランダム性をちゃんと徹底する人間のうごきを」:
     *   一括検索でお客様から次のお客様へ移る間。**長さの決まりは auto-run.js の1か所**（bulkCustomerGapMs）に寄せた
     *   （background 側で一様乱数を書かない＝そろわない・2か所で別々に持たない）。8〜25秒・6回に1回ほど40〜95秒の一息。
     */
    var _bulkGapMs = function () {
      try {
        if (self.AxlxAutoRun && self.AxlxAutoRun.bulkCustomerGapMs) return self.AxlxAutoRun.bulkCustomerGapMs();
      } catch (_) {}
      var H = self.AxlxHumanWait;
      return H && H.logNormalDelay ? H.logNormalDelay(14000, 0.45) : 14000;
    };
    for (var _bi = _startIndex; _bi < _bulkTargets.length; _bi++) {
      var _bc = _bulkTargets[_bi];
      if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 新しいループに引き継いだ → 古いループは抜ける gen=" + _myGen); return; }
      /** ★ 2.8.373: 済んだ客はやり直さない。第1希望が済んで件数が足りていれば次客へ */
      try {
        var _cidSkip = _bc && _bc.id != null ? String(_bc.id) : "";
        var _handledNow = (_bulkQueue && Array.isArray(_bulkQueue.handledCids)) ? _bulkQueue.handledCids : [];
        if (_cidSkip && _handledNow.indexOf(_cidSkip) >= 0) {
          console.warn("[manual-bulk-search] 済んだ客を飛ばす cid=" + _cidSkip.slice(0, 8));
          continue;
        }
        if (_resume && _cidSkip) {
          var _finSkip = await _bulkFinishedPlan(_cidSkip);
          var _resetSkip = _bulkSite === "realnetpro" ? await _thisCidResetOk(_cidSkip) : true;
          if (_finSkip.finished && !_finSkip.needTier2 && _resetSkip) {
            _bulkQueueSave({ index: _bi, cid: _cidSkip, stage: "done", handledCids: _bulkHandledCidsWith(_cidSkip) });
            try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_advance_finished", ("済んだ客→次へ cid=" + _cidSkip.slice(0, 8)).slice(0, 80)); } catch (_) {}
            continue;
          }
          /**
           * ★ 2.8.376: 第2希望の送付まで済んだのにリセットの印が無い（最後の客で裏が落ちた回）。
           *   待ち続けると誰も起こさず、再開のたびに第2希望を入れ直していた。ここでリセットしてこの客を完了にする。
           */
          if (_finSkip.finished && !_finSkip.needTier2 && !_resetSkip && Number(_finSkip.tierRank) === 2 && _bulkSite === "realnetpro") {
            var _ridT2Fin = _auditOpenRunId(_cidSkip, "realpro") || _bulkPhaseRunId;
            try { if (_ridT2Fin) _auditStep(_ridT2Fin, "tier2_done", "第2希望の送付済み・リセット未確認→リセットしてこの客を完了"); } catch (_) {}
            var _rrT2Fin = null;
            try { _rrT2Fin = await _postSendClearOrReset(_cidSkip, _ridT2Fin); } catch (_) { _rrT2Fin = { ok: false, why: "tier2_fin_reset_exception" }; }
            _stampLastPsReset(_cidSkip, _rrT2Fin);
            if (_myGen !== _manualBulkGen) return;
            if (_rrT2Fin && _rrT2Fin.ok) {
              _bulkQueueSave({ index: _bi, cid: _cidSkip, stage: "done", handledCids: _bulkHandledCidsWith(_cidSkip) });
              continue;
            }
          }
          var _sendOpenSkip = false;
          try { _sendOpenSkip = await _bulkSameCidSearchOpen(_cidSkip); } catch (_) { _sendOpenSkip = false; }
          if ((_finSkip.searched && !_finSkip.finished) || (_sendOpenSkip && !_finSkip.finished) || (_finSkip.finished && !_finSkip.needTier2 && !_resetSkip)) {
            console.warn("[manual-bulk-search] 検索済み・送付かリセット待ち → 第1希望から入れ直さない cid=" + _cidSkip.slice(0, 8));
            try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_advance_finished", ("検索済・送付待ち→入れ直さない cid=" + _cidSkip.slice(0, 8)).slice(0, 80)); } catch (_) {}
            _bulkHoldForSend = true;
            return;
          }
        }
      } catch (_) {}
      _bulkQueueSave({ ids: _bulkTargets.map(function (c) { return String(c.id); }), index: _bi, cid: String(_bc && _bc.id), stage: "pre" });
      _bulkPhaseSet("publish_pre", 15000, { index: _bi, total: _bulkTargets.length, cid: String(_bc && _bc.id), name: String((_bc && _bc.customer_name) || ""), nextName: _bulkNames[_bi + 1] || "" });
      try {
        var _g0 = (self.AxlxBulkPanelGrasp && self.AxlxBulkPanelGrasp.bulkGraspFromQueue)
          ? self.AxlxBulkPanelGrasp.bulkGraspFromQueue(_bulkNames, _bi)
          : { total: _bulkTargets.length, index: _bi + 1, currentName: _bulkNames[_bi], nextName: _bulkNames[_bi + 1] || "" };
        _g0.currentId = _bc && _bc.id != null ? String(_bc.id) : "";
        _g0.nextId = _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "";
        _g0.names = _bulkNames;
        /**
         * ★ 2.8.222: 一括の各客開始時に「次の動き」を明示（1人目=入れ／2人目以降=外してから入れ）
         * ★ 2.8.352: 2人目以降は API 読み直しへ繋ぐ（前客の「空確認後・読み直す待ち」を残さない）
         * ★ 2.8.364: 客間の待ち中は「API読み直し最中」と偽らない（待ちのあいだ詰まったように見える型を止める）。
         *   実APIは休憩・客間の後、_refreshCustomerBeforeSearch の直前でいま＝APIにする。
         */
        if (_bi > 0) {
          _g0.currentAction = "次のお客さんまでの間";
          _g0.nextMove = "条件をAPIから読み直して入れる";
          _g0.waitingFor = "客間の待ち";
        } else {
          _g0.currentAction = "1人目の条件を準備している最中";
          _g0.nextMove = "条件を1つずつ入れる";
          _g0.waitingFor = null;
        }
        await _withTimeout(_publishBulkGrasp(_g0), 8000, "publish_pre");
      } catch (_) {}
      // 2.8.125 案B: 最後のお客さんは送付後の外しを待たずに戻す（_scrapeAndSendRealpro が見る）
      try { self._axlxLastCustomerId = (_bi === _bulkTargets.length - 1 && _bc && _bc.id != null) ? String(_bc.id) : null; } catch (_) {}
      /**
       * 2026-11-11 竹内さん「休憩の間もちゃんといれる。90分働いたら休憩があるのが普通なので休憩の間もいれるように。人間がおこなっているから」:
       *   一括検索でも、働き続けたら休む（自動モードと同じ決まり）。
       *   ・短い休憩 12〜30秒（作業20分以上で 8%）
       *   ・長い休憩 60〜180秒（作業120分以上で 18%）
       *   ・**90分続けて動いたら必ず休む**（この時は 60〜180秒・人と同じ「一区切り」）
       *   休憩の後は数え直す。
       */
      if (self.AxlxHumanWait) {
        var _worked = _manualBulkWorkedSince || Date.now();
        if (!_manualBulkWorkedSince) _manualBulkWorkedSince = _worked;
        var _restMs = 0, _restKind = null;
        try {
          if (self.AxlxAutoRun && self.AxlxAutoRun.continuousRestDue && self.AxlxAutoRun.continuousRestDue(_worked, Date.now())) {
            _restMs = 60000 + Math.floor(Math.random() * 120000); // 90分続いた → 1〜3分
            _restKind = "90分の一区切り";
          } else if (self.AxlxHumanWait.restDue) {
            var _rd = self.AxlxHumanWait.restDue(_worked, Date.now());
            if (_rd.rest) { _restMs = _rd.ms; _restKind = _rd.kind === "long" ? "長め" : "短め"; }
          }
        } catch (_) {}
        if (_restMs > 0) {
          console.log("[manual-bulk-search] 休憩（" + _restKind + " " + Math.round(_restMs / 1000) + "秒）をはさみます");
          /**
           * 2026-11-11 竹内さん「AIXの部分に休憩時間等もちゃんと書いといて。人間が動いているように見たらわかるように」:
           *   休憩の間は、リアプロ／ITANDI の画面の枠に「☕ 休憩中（あとN秒）」と出す（黙って止まらない）。
           */
          try {
            var _tabsForNote = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] });
            _tabsForNote.forEach(function (t) {
              try { chrome.tabs.sendMessage(t.id, { type: "axlx-work-note", text: "☕ 休憩中（" + _restKind + "）", untilMs: Date.now() + _restMs }, function () { void chrome.runtime.lastError; }); } catch (_) {}
            });
          } catch (_) {}
          _bulkPhaseSet("rest", _restMs, {});
          await new Promise(function (r) { setTimeout(r, _restMs); });
          _manualBulkWorkedSince = Date.now(); // 休んだら数え直す
          try {
            var _tabsEnd = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] });
            _tabsEnd.forEach(function (t) { try { chrome.tabs.sendMessage(t.id, { type: "axlx-work-note-clear" }, function () { void chrome.runtime.lastError; }); } catch (_) {} });
          } catch (_) {}
          if (_batchShouldStop) { console.log("[manual-bulk-search] ストップ要求（休憩の後） → 中断"); break; }
        }
      }
      // 2人目からは「前のお客様の結果を見てから次を開く」間を置く
      if (_bi > 0) {
        var _gap = _bulkGapMs(_bi);
        /**
         * 2026-11-11 竹内さん「昼休みなら昼休みと人間のようにするかたちで」:
         *   昼（JST 12:00〜13:00）に当たったら、その間は動かずに「🍱 昼休み（13:00まで）」と枠に出す。
         *   昼休みの後は、次のお客様までの間も改めて取る。
         */
        var _lunchMs = 0;
        try {
          var _j = new Date(Date.now() + 9 * 3600 * 1000);
          var _mins = _j.getUTCHours() * 60 + _j.getUTCMinutes();
          if (_mins >= 12 * 60 && _mins < 13 * 60) _lunchMs = (13 * 60 - _mins) * 60 * 1000 - _j.getUTCSeconds() * 1000;
        } catch (_) {}
        if (_lunchMs > 0) {
          console.log("[manual-bulk-search] 🍱 昼休み（13:00まで " + Math.round(_lunchMs / 60000) + "分）");
          try {
            var _tabsLunch = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] });
            _tabsLunch.forEach(function (t) { try { chrome.tabs.sendMessage(t.id, { type: "axlx-work-note", text: "🍱 昼休み（13:00まで）", untilMs: Date.now() + _lunchMs }, function () { void chrome.runtime.lastError; }); } catch (_) {} });
          } catch (_) {}
          _bulkPhaseSet("lunch", _lunchMs, {});
          await new Promise(function (r) { setTimeout(r, _lunchMs); });
          _manualBulkWorkedSince = Date.now();
          try {
            var _tabsLunchEnd = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] });
            _tabsLunchEnd.forEach(function (t) { try { chrome.tabs.sendMessage(t.id, { type: "axlx-work-note-clear" }, function () { void chrome.runtime.lastError; }); } catch (_) {} });
          } catch (_) {}
          if (_batchShouldStop) { console.log("[manual-bulk-search] ストップ要求（昼休みの後） → 中断"); break; }
        }
        console.log("[manual-bulk-search] 次のお客様まで " + Math.round(_gap / 1000) + "秒（人の間）");
        try {
          var _tabsGap = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] });
          _tabsGap.forEach(function (t) { try { chrome.tabs.sendMessage(t.id, { type: "axlx-work-note", text: "⏳ 次のお客様まで", untilMs: Date.now() + _gap }, function () { void chrome.runtime.lastError; }); } catch (_) {} });
        } catch (_) {}
        _bulkPhaseSet("gap", _gap, {});
        _quietSet("gap", _gap + 30000, { cid: String(_bc.id) });
        await new Promise(function (r) { setTimeout(r, _gap); });
        if (_myGen !== _manualBulkGen) return;
        if (_batchShouldStop) { console.log("[manual-bulk-search] ストップ要求（間の間） → 中断"); break; }
      }
      // 2026-09-29 見張り: ログイン切れ・サイトのエラーで見張りが止めたら、次のお客様から見送る（知らせはサーバーの1通だけ）
      // 見送る客は「片付いた」扱い（2.8.283・続ける位置の上限 handledCids）。見送りの判定は副作用の無い関数で先に見る
      if (self.AxlxSnapshotCore && self.AxlxSnapshotCore.watchStopApplies(_watchStop, _bulkSite, Date.now())) _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)) });
      if (_watchSkipSite(_bc, _bulkSite)) continue;
      console.log("[manual-bulk-search] (" + (_bi+1) + "/" + _bulkTargets.length + ") " + _bc.customer_name);
      /**
       * ★ 2026-12-28 ■8: AIX（選択）の回は、hold（要確認）と実効の状態が止まっている第二・第三希望の行を飛ばす。
       *   理由を点検の段（next_select_check）に残して、次の項目へ。API の off・失敗でも守る（2f6fa4bb）。
       */
      if (_bulkMode === "ai") {
        try {
          var _selSkip = _selectCheckSkipReason(_bc);
          if (_selSkip) {
            var _selAudit = await _auditBegin({
              site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
              is_wide: _bulkIsWide, area_mode: null,
            });
            if (_selAudit) {
              _auditStep(_selAudit.runId, _NEXT_SELECT_CHECK_STEP, ("選択の回・飛ばす: " + _selSkip).slice(0, 120));
              _auditFinish(_selAudit.runId, { error: "select_skip", error_kind: "hold_or_inactive", skipped: true });
            }
            _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)) });
            continue;
          }
        } catch (_) {}
      }
      /**
       * ★ 2.8.364: 一覧欠落の客は監査を残して次へ（位置ずれで別人を検索しない）。
       */
      if (_bc && _bc._axlxMissing) {
        try {
          var _missAudit = await _auditBegin({
            site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
            is_wide: _bulkIsWide, area_mode: null,
          });
          if (_missAudit) {
            _auditStep(_missAudit.runId, "bulk_skip_missing", ("一覧/?id=で条件が取れない→飛ばす id=" + String(_bc.id).slice(0, 8)).slice(0, 120));
            _auditFinish(_missAudit.runId, { error: "missing_customer", error_kind: "api_reload", skipped: true });
          }
        } catch (_) {}
        _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)) });
        continue;
      }
      /**
       * ★ 2026-12-28 ■8-2: AIX（選択）の回は、項目ごとに新しい cycle を作り、mode=select・press で
       *   サーバーの次の手（/api/property-search-next）に聞く。返る手は1つだけ:
       *   press=pinpoint → narrow → done／press=wide → widen → done。
       *   done/hold が返ったら、この項目は飛ばして次の項目へ。off・404・失敗・narrow/widen は今までの検索のまま。
       */
      if (_bulkMode === "ai") {
        var _selNextSkip = null;
        try {
          var _selCycleId = (self.AxlxSearchNext && self.AxlxSearchNext.makeSelectCycleId) ? self.AxlxSearchNext.makeSelectCycleId() : ("sel-" + Date.now());
          var _selNextStep = await _askSearchNext({
            customerId: String(_bc.id),
            cycle: _selCycleId,
            mode: "select",
            sites: [_bulkSite],
            commandId: null,
            press: _bulkIsWide ? "wide" : "pinpoint",
          });
          if (_selNextStep && _selNextStep.ok && _selNextStep.enabled === true) {
            var _snk = _selNextStep.kind;
            if (_snk === "done" || _snk === "hold") {
              _selNextSkip = (_snk === "hold" ? "hold:" : "done:") + (_selNextStep.reason || _selNextStep.step || "");
            }
            // narrow / widen → その項目を検索する手。選択では is_wide は押したモード（press）と一致するのでそのまま回す。
            // wait / narrow_running / widen_running / その他 → 押したモードのまま回す（選択では judging は返らない）。
          }
        } catch (_) { _selNextSkip = null; }
        if (_selNextSkip) {
          var _selNextAudit = await _auditBegin({
            site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
            is_wide: _bulkIsWide, area_mode: null,
          });
          if (_selNextAudit) {
            _auditStep(_selNextAudit.runId, _NEXT_SELECT_CHECK_STEP, ("選択の回・次の手が飛ばす: " + _selNextSkip).slice(0, 120));
            _auditFinish(_selNextAudit.runId, { error: "select_skip", error_kind: "next_step_done_or_hold", skipped: true });
          }
          _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)) });
          continue;
        }
      }
      // 2026-12-05/06: condition_tiers は ?id= の1人取得にしか付かない（一覧には無い）。段の判断の前に読み直す。
      //   第1希望の間取り・広さは _batchAutofill 内（読み直しの直後）でもう一度載せ、API 列で上書きされないようにする。
      var _bcRaw = _bc;
      /**
       * ★ 2.8.368 竹内さん「入れる前に前のところでリセットおされていない／なぜリセットを把握できていなかったのか」:
       *   地図と KB 265a1cca は リセット→空確認→API。2.8.364 以降は API を先に「いま」へ出していた。
       *   本番 2026-12-16: おーわき 3/10 の画面が method=estate 505件のまま「条件をAPIから読み直している最中」。
       *   結果ページが残る／前客リセット未確認なら、API より先にリセットして把握もリセットにする。
       *   1人目（再開でない）は今まで通りリセットしない。前客リセット済みかつ結果ページでない時だけ API へ進む。
       */
      var _resetDoneBeforeApi = false;
      if (_bulkSite === "realnetpro") {
        var _firstCustReset = (_bi === _startIndex && !_resume);
        var _prevResetOk = false;
        var _thisResetOkPre = false;
        try { if (_bc && _bc.id != null) _thisResetOkPre = await _thisCidResetOk(String(_bc.id)); } catch (_) { _thisResetOkPre = false; }
        try {
          var _prevTPre = _bi > 0 ? _bulkTargets[_bi - 1] : null;
          if (_prevTPre && _prevTPre.id != null) _prevResetOk = await _thisCidResetOk(String(_prevTPre.id));
        } catch (_) { _prevResetOk = false; }
        // ★ 2.8.385: 1人目の再開は前客がいない。この客の送付後リセットが済んでいれば、入れる前のリセットを繰り返さない
        if (_thisResetOkPre) _prevResetOk = true;
        // ★ 2.8.392 竹内さん「押したら押したってことをちゃんと把握する」: URL（method=estate）は空フォームと結果ページで
        //   同じ文字列。前客のリセットが「押して空を確認済み（_prevResetOk）」ならページは確実に空。URL／フォームで
        //   「結果が残る」と再判定せず、押した把握（イベントの印）を正本にして API へ進む（松山→金太郎の再リセットの原因）。
        var _dirtyBeforeApi = false;
        if (!_prevResetOk) {
          try { _dirtyBeforeApi = await _realproResultsStillOnPage(); } catch (_) { _dirtyBeforeApi = false; }
        }
        var _sendOpenApi = false;
        try { _sendOpenApi = _bc && _bc.id != null ? await _bulkSameCidSearchOpen(String(_bc.id)) : false; } catch (_) { _sendOpenApi = false; }
        if (_sendOpenApi) {
          console.warn("[manual-bulk-search] 検索後の送付がまだ → リセットも入れ直しもしない（" + (_bc.customer_name || "") + "）");
          try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_hold_running", ("検索後の送付中→リセットも入れ直しもしない cid=" + String(_bc.id).slice(0, 8)).slice(0, 80)); } catch (_) {}
          _bulkHoldForSend = true;
          return;
        }
        if (!_firstCustReset && (_dirtyBeforeApi || !_prevResetOk)) {
          console.log("[manual-bulk-search] APIより先にリセット（結果残り=" + (_dirtyBeforeApi ? "1" : "0") + " 前客リセットOK=" + (_prevResetOk ? "1" : "0") + "）（" + (_bc.customer_name || "") + "）");
          await _publishResetBeforeApiGrasp(_bc, _bi + 1, _bulkTargets.length, _bulkNames[_bi + 1] || "", _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "", _bulkNames);
          try {
            // ★ 2.8.376: この客の監査はまだ始まっていない。印は前客の開いている回へ残す
            var _ridOwn = _auditOpenRunId(String(_bc.id), "realpro");
            var _rbf0 = _ridOwn
              ? await _resetBeforeFill(_bc, _auditOpenRunId(String(_bc.id), "realpro"))
              : await _resetBeforeFill(_bc, (_bi > 0 && _bulkTargets[_bi - 1] && _bulkTargets[_bi - 1].id != null)
                ? _auditOpenRunId(String(_bulkTargets[_bi - 1].id), "realpro")
                : null);
            if (_rbf0 && _rbf0.ok) _resetDoneBeforeApi = true;
            if (_rbf0 && (_rbf0.stop || (!_rbf0.ok && !_rbf0.skipped))) { _batchShouldStop = true; _resetStopNotify(_bc.customer_name || "", "リアプロ", !!_rbf0.hiddenStuck); }
          } catch (_) {}
          if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] API前リセットの間に新しいループへ → 古いループは抜ける gen=" + _myGen); return; }
          if (_batchShouldStop) { console.log("[manual-bulk-search] ストップ要求（API前のリセット） → 中断"); break; }
        } else if (_thisResetOkPre && !_dirtyBeforeApi) {
          _resetDoneBeforeApi = true;
        }
        // ★ 2.8.376: リセットのあとまだ結果ページなら、API にも入れにも進まない
        // ★ 2.8.392: 押した把握（_prevResetOk）があればページは確実に空。URLで「まだ結果」と再判定しない
        if (!_firstCustReset && !_prevResetOk) {
          var _dirtyAfterReset = false;
          try { _dirtyAfterReset = await _realproResultsStillOnPage(); } catch (_) { _dirtyAfterReset = true; }
          if (_dirtyAfterReset) {
            console.warn("[manual-bulk-search] 結果ページが残ったまま → APIへ進まずリセットをやり直す（" + (_bc.customer_name || "") + "）");
            try {
              var _ridRetry = _auditOpenRunId(String(_bc.id), "realpro")
                || ((_bi > 0 && _bulkTargets[_bi - 1] && _bulkTargets[_bi - 1].id != null) ? _auditOpenRunId(String(_bulkTargets[_bi - 1].id), "realpro") : null);
              var _rbfRetry = await _resetBeforeFill(_bc, _ridRetry);
              if (_rbfRetry && _rbfRetry.ok) _resetDoneBeforeApi = true;
            } catch (_) {}
            try { _dirtyAfterReset = await _realproResultsStillOnPage(); } catch (_) { _dirtyAfterReset = true; }
            if (_dirtyAfterReset) {
              _batchShouldStop = true;
              _resetStopNotify(_bc.customer_name || "", "リアプロ", false);
              console.log("[manual-bulk-search] 結果ページが残ったまま → この客のAPI読み直しに入らない");
              break;
            }
          }
        }
      }
      try {
        // ★ 2.8.364: 実APIの直前でいま＝読み直し（客間待ちと混ぜない）
        // ★ 2.8.368: 結果ページが残っている間は API を「いま」にしない（リセット未把握の穴）
        try {
          var _dirtyApiPub = false;
          // ★ 2.8.392: 前客のリセットが押して空を確認済み（_prevResetOk）ならページは確実に空。
          //   URL／フォームで「結果が残る」と再判定せず、押した把握（イベントの印）を正本にして API 読み直しへ進む。
          if (!_prevResetOk) {
            try { if (_bulkSite === "realnetpro") _dirtyApiPub = await _realproResultsStillOnPage(); } catch (_) { _dirtyApiPub = false; }
          }
          if (_dirtyApiPub && !(_bi === _startIndex && !_resume)) {
            await _publishResetBeforeApiGrasp(_bc, _bi + 1, _bulkTargets.length, _bulkNames[_bi + 1] || "", _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "", _bulkNames);
          } else {
            await _withTimeout(_publishBulkGrasp({
              total: _bulkTargets.length, index: _bi + 1,
              currentName: _bc.customer_name || "", currentId: _bc && _bc.id != null ? String(_bc.id) : "",
              nextName: _bulkNames[_bi + 1] || "",
              nextId: _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "",
              names: _bulkNames,
              currentAction: "条件をAPIから読み直している最中",
              nextMove: "条件を1つずつ入れる",
              waitingFor: "API読み直し",
            }), 8000, "publish_api_reload");
            try { _bulkWaitShow("api_reload", 20000); } catch (_) {}
          }
      } catch (_) {}
      // ★ 2.8.376: 2人目以降で結果ページが残っている間は API を読まない（いまだけリセットにして読みに行く穴）
      // ★ 2.8.392: 前客のリセットが押して空を確認済み（_prevResetOk）ならページは確実に空。ここで再判定して止めない
      if (_bulkSite === "realnetpro" && !(_bi === _startIndex && !_resume) && !_prevResetOk) {
        var _dirtyBeforeFetch = false;
        try { _dirtyBeforeFetch = await _realproResultsStillOnPage(); } catch (_) { _dirtyBeforeFetch = true; }
        if (_dirtyBeforeFetch) {
          console.warn("[manual-bulk-search] 結果ページ残り → API読み直しの前に止める（" + (_bc.customer_name || "") + "）");
          _batchShouldStop = true;
          _resetStopNotify(_bc.customer_name || "", "リアプロ", false);
          break;
        }
      }
      _bc = await _refreshCustomerBeforeSearch(_bc, _bulkSite);
        var _rlEarly = _lastCustomerReload;
        if (_rlEarly && !_rlEarly.ok && _bc && _bc.id != null && String(_rlEarly.cid) === String(_bc.id)) {
          /**
           * ★ 2.8.364 竹内さん「第一希望がとばされた／詰まると連鎖でとぶ／APIが入っていない」:
           *   旧は監査なしで done+continue → DBに痕跡が無く次客へ連鎖。
           *   → 監査を残し、2回までは同じ客をやり直す（3回目だけ意図的スキップ）。
           */
          var _cidRl = String(_bc.id);
          var _failMap = (_bulkQueue && _bulkQueue.apiFailByCid && typeof _bulkQueue.apiFailByCid === "object") ? Object.assign({}, _bulkQueue.apiFailByCid) : {};
          var _failN = Number(_failMap[_cidRl] || 0) + 1;
          _failMap[_cidRl] = _failN;
          console.warn("[manual-bulk-search] 条件の読み直し失敗 " + _failN + "回目: " + (_bc.customer_name || "") + " why=" + String(_rlEarly.why || "-"));
          try {
            var _apiFailAudit = await _auditBegin({
              site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
              is_wide: _bulkIsWide, area_mode: _bc.area_mode || null,
            });
            if (_apiFailAudit) {
              _auditStep(_apiFailAudit.runId, "bulk_skip_api_reload", ("API読み直し失敗 " + _failN + "回・" + String(_rlEarly.why || "-").slice(0, 40) + (_failN < 3 ? "→同じ客をやり直す" : "→この客は飛ばす")).slice(0, 120));
              _auditStep(_apiFailAudit.runId, "customer_api_reload", ("API読み直し失敗→" + (_failN < 3 ? "再試行" : "飛ばす") + "（" + String(_rlEarly.why || "-").slice(0, 40) + "・" + (_rlEarly.tries || 0) + "回）").slice(0, 120));
              _auditFinish(_apiFailAudit.runId, { error: "api_reload_failed", error_kind: "api_reload", skipped: _failN >= 3, will_retry: _failN < 3 });
            }
          } catch (_) {}
          if (_failN < 3) {
            _bulkQueueSave({ index: _bi, cid: _cidRl, stage: "pre", apiFailByCid: _failMap });
            _bulkLeaveForRetry = true;
            console.warn("[manual-bulk-search] API失敗→次客へ飛ばさず同じ客をやり直す: " + (_bc.customer_name || ""));
            break;
          }
          _bulkQueueSave({ index: _bi, cid: _cidRl, stage: "done", handledCids: _bulkHandledCidsWith(_cidRl), apiFailByCid: _failMap });
          continue;
        }
        _bcRaw = _bc;
      } catch (_) { _bcRaw = _bc; }
      var _startRank = 1;
      try {
        if (_resume && _bcRaw && _bcRaw.id != null) {
          var _finRank = await _bulkFinishedPlan(String(_bcRaw.id));
          if (_finRank.finished && _finRank.needTier2) _startRank = 2;
          // ★ 2.8.374: 第2希望の途中で裏が落ちても、第1希望へ戻さず第2希望から続ける
          try {
            var _tpResume = await _tierProgressOf(String(_bcRaw.id));
            if (_tpResume && Number(_tpResume.rank) === 2 && Number(_tpResume.doneRank) !== 2) _startRank = 2;
            // ★ 2.8.376: 第2希望を2回入れても終わりの印が来ない → 3回目はしない。第2希望で完了として次（最後の客なら一括完了）へ
            if (_startRank === 2 && _tpResume && Number(_tpResume.t2Tries || 0) >= 2) {
              var _cidCap = String(_bcRaw.id);
              console.warn("[manual-bulk-search] 第2希望を2回入れた → 3回目はしない。第2希望で完了: cid=" + _cidCap.slice(0, 8));
              _stampTierProgress(_cidCap, 2, 2);
              _stampCustomerDone(_cidCap);
              try {
                var _ridCap = _auditOpenRunId(_cidCap, "realpro") || _bulkPhaseRunId;
                if (_ridCap) _auditStep(_ridCap, "tier2_done", ("第2希望を" + Number(_tpResume.t2Tries) + "回入れた→3回目はしない・第2希望で完了→次へ").slice(0, 120));
              } catch (_) {}
              _bulkQueueSave({ index: _bi, cid: _cidCap, stage: "done", handledCids: _bulkHandledCidsWith(_cidCap) });
              continue;
            }
          } catch (_) {}
        }
      } catch (_) { _startRank = 1; }
      var _tierMeta = null;
      try {
        if (self.AxlxConditionTiers) {
          _tierMeta = self.AxlxConditionTiers.apply(_bcRaw, _startRank);
          _bc = _tierMeta.customer || _bcRaw;
        }
      } catch (_) { _tierMeta = null; _bc = _bcRaw; }
      /**
       * ★ 2.8.354: 地域・駅が無い客（例: Riki・desired_areaが「入居時期・急ぎ」だけ）は一括では飛ばす。
       *   場所なし全件／未登録地名で止まらないように、入力前に次のお客さんへ。
       */
      if (!_bulkCustomerHasSearchablePlace(_bc)) {
        console.warn("[manual-bulk-search] 地域・駅の指定なし → この客は飛ばして次へ: " + (_bc.customer_name || ""));
        _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)) });
        try {
          var _npAudit = await _auditBegin({
            site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
            is_wide: _bulkIsWide, area_mode: _bc.area_mode || null,
          });
          if (_npAudit) {
            _auditStep(_npAudit.runId, "bulk_skip_no_place", ("地域・駅なし→一括では飛ばす desired=" + String(_bc.desired_area || "").slice(0, 40)).slice(0, 120));
            _auditFinish(_npAudit.runId, { error: "no_place_skip", error_kind: "no_place", skipped: true });
          }
        } catch (_) {}
        try {
          await _withTimeout(_publishBulkGrasp({
            total: _bulkTargets.length, index: _bi + 1,
            currentName: _bc.customer_name || "", currentId: _bc && _bc.id != null ? String(_bc.id) : "",
            nextName: _bulkNames[_bi + 1] || "",
            nextId: _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "",
            names: _bulkNames,
            currentAction: "地域・駅なし→次のお客さんへ",
            nextMove: _bulkNames[_bi + 1] ? "次のお客さんの条件を入れる" : "一括完了",
            waitingFor: "場所なし見送り",
            lastDone: (_bc.customer_name || "") + "（場所なし）",
          }), 8000, "publish_skip_no_place");
        } catch (_) {}
        continue;
      }
      // 検索の点検: この1人の記録を始める（ブレインの時だけ）
      _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "running" });
      var _bulkAudit = await _auditBegin({
        site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
        is_wide: _bulkIsWide, area_mode: _bc.area_mode || null,
        pass: (_tierMeta && _tierMeta.pass) || null,
      });
      /** ★ 2.8.283: 1人ごとの「位置」を記録の段に残す（飛びが起きても DB から追える・何人目／前客／処理済み数／起点） */
      try {
        if (_bulkAudit) {
          var _prevT = _bulkTargets[_bi - 1];
          var _hN = (_bulkQueue && Array.isArray(_bulkQueue.handledCids)) ? _bulkQueue.handledCids.length : 0;
          _auditStep(_bulkAudit.runId, "bulk_pos", ((_bi + 1) + "/" + _bulkTargets.length + " cid=" + String(_bc.id).slice(0, 8) + " 前=" + (_prevT ? String(_prevT.id).slice(0, 8) : "-") + " 済=" + _hN + " 起点=" + (_startIndex + 1) + (_resume ? " 再開:" + String(o.why || "").slice(0, 16) : "")).slice(0, 110));
          // ★ 2.8.376: ループ先頭の読み直し結果を、入れる前に監査へ残す
          try {
            var _rlBegin = _lastCustomerReload;
            if (_rlBegin && _bc && _bc.id != null && String(_rlBegin.cid) === String(_bc.id)) {
              _auditStep(_bulkAudit.runId, "customer_api_reload", (_rlBegin.ok ? ("API読み直しOK " + (_rlBegin.tries || 1) + "回目" + (_rlBegin.changed ? "・条件が更新されていた" : "・更新なし")) : ("API読み直し失敗（" + String(_rlBegin.why || "-").slice(0, 40) + "・" + (_rlBegin.tries || 0) + "回）")).slice(0, 120));
            }
          } catch (_) {}
          try { if (_auditTracker && _auditTracker.flush) _auditTracker.flush(_bulkAudit.runId); } catch (_) {}
        }
      } catch (_) {}
      /** ★ 2.8.297 本番のコード／手順書が拡張より古い印があれば、この客の記録に1段だけ残す（反映されない原因を DB から名指しできる） */
      try {
        if (_bulkAudit) {
          var _ssw = await chrome.storage.local.get("axlx_server_state");
          var _ssv = _ssw && _ssw.axlx_server_state;
          if (_ssv && _ssv.ext_behind) { _auditStep(_bulkAudit.runId, "ext_behind", ("拡張が古い ext=" + (_ssv.ext || "-") + " 最新=" + (_ssv.server_up_to || "-")).slice(0, 110)); } if (_ssv && _ssv.behind) {
            _auditStep(_bulkAudit.runId, "server_behind", ((_ssv.server_behind ? "本番コード古い" : "手順書古い") + " server=" + (_ssv.server_up_to || "なし") + " pb=" + (_ssv.playbook_up_to || "なし") + " ext=" + (_ssv.ext || "-")).slice(0, 110));
          }
        }
      } catch (_) {}
      await _waitAfterHumanReset(_bulkAudit ? _bulkAudit.runId : null);
      if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 人のリセット待ちの間に新しいループへ → 古いループは抜ける gen=" + _myGen); return; }
      if (_bulkSite === "realnetpro") {
        await _waitInheritedReset(_bulkAudit ? _bulkAudit.runId : null);
        if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 前の回のリセット待ちの間に新しいループへ → 古いループは抜ける gen=" + _myGen); return; }
        /**
         * ★ 2.8.296 竹内さん「何で次のお客さんの条件入れる前にリセットおしていないのか」:
         *   実測（監査 #1654・#1656 2026-11-25 21:00）: リセットは「送付が終わった客の後」だけで、
         *   前客が 0件・時間切れで終わる／一括の最初の客／裏が起き直した回は、リセットの段が1つも無く、
         *   ページ側の古い「1つずつ外す」（58秒・やり直し2回）で入力に入っていた。画面には前客の賃料が残ったままだった。
         *   → 条件を入れる前に必ず「ページが空か」を読み、空でなければリセットを押して空を確かめる（人の順番）。
         *     押せない・空にならない時だけ従来の外し（ページ側）に任せる。
         */
        /**
         * ★ 2.8.317 竹内さん「検索始めの1番最初のお客さんはリセットしなくて大丈夫」「リセットしたら必ず空になっているので、
         *   そのままお客さんの条件を拡張ツールからいれるようにする」:
         *   ・この一括の最初の客（再開ではない回の頭）は入力前にリセットしない。
         *   ・前の客のリセットが済んでいる（_axlxLastPsReset が前客の物で成功）なら、入力前の「空か読む→空でなければリセット」もしない。
         *   ・印が無い回（前客が途中で終わった・裏が起き直した・再開）だけ従来どおり入力前に空を読む。
         *   ⚠ ページ側の「外す」安全網（leftover 判定）は残る。ここは「リセットを押す回数を減らす」だけ。
         */
        var _skipPreFill = "";
        var _skipPreFillResetOk = false; // ★ 2.8.395: 押した把握（リセット空確認済み）で見送る印。URL の display=building で取消さない
        try {
          if (_bi === _startIndex && !_resume) {
            _skipPreFill = "この一括の最初の客はリセットしない";
          } else {
            var _prevT0 = _bi > 0 ? _bulkTargets[_bi - 1] : null;
            var _prevOkFill = false;
            try { if (_prevT0 && _prevT0.id != null) _prevOkFill = await _thisCidResetOk(String(_prevT0.id)); } catch (_) { _prevOkFill = false; }
            if (_prevOkFill) {
              // ★ 2.8.397 竹内さん「リセット押したら全部消える。リセット押したこと把握できて大丈夫」:
              //   前客のリセット済みだけでは見送れない。最後のリセットより後に条件を入れた（検索した）印があれば、
              //   その条件がフォームに残っている（＝リセットを押していない）ので見送らず、リセットを押して空にする。
              var _lastResetAt397 = 0, _lastSearchAt397 = 0;
              try { if (self._axlxLastPsReset) _lastResetAt397 = Number(self._axlxLastPsReset.at || 0); } catch (_) {}
              try { if (self._axlxLastSearchDone) _lastSearchAt397 = Number(self._axlxLastSearchDone.at || 0); } catch (_) {}
              if (_lastSearchAt397 > _lastResetAt397) {
                _skipPreFill = "";
                try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "reset_before_fill", "リセット後に検索した印→見送らずリセットで空にする"); } catch (_) {}
              } else {
                _skipPreFill = "前客のリセットが空と確かめ済み（そのまま入れる）";
                _skipPreFillResetOk = true;
              }
            }
          }
          if (!_skipPreFill && _bc && _bc.id != null) {
            var _thisOkFill = false;
            try { _thisOkFill = await _thisCidResetOk(String(_bc.id)); } catch (_) { _thisOkFill = false; }
            if (_thisOkFill) { _skipPreFill = "この客のリセットが空と確かめ済み（第2希望もそのまま入れる）"; _skipPreFillResetOk = true; }
          }
        } catch (_) { _skipPreFill = ""; }
        // ★ 2.8.337→2.8.392: 前客リセット済みの「押した把握」を正本にする。URL（method=estate）は空フォームと結果ページで
        //   同じ文字列なので、method=estate だけで「見送り取消（リセット必須）」にしない。建物詳細（display=building）だけ
        //   検索フォームに戻す必要があるので取消す（松山→金太郎で空フォームをまたリセットした原因）。
        // ★ 2.8.395: ただし display=building はリセットで空にした後も URL に残る（stale）。押した把握（リセット空確認済み）で
        //   見送る時は、URL の display=building で取消さない（優海の再リセット・「リセット2回」の原因）。
        //   「この一括の最初の客はリセットしない」だけは、前回の残り（建物詳細のまま）を直す必要があるので従来どおり取消す。
        if (_skipPreFill && !_skipPreFillResetOk) {
          try {
            var _tabsForce = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
            var _tabForce = _pickRealproResetTab(_tabsForce, null);
            var _urlForce = String((_tabForce && _tabForce.url) || "");
            if (/display=building/i.test(_urlForce)) {
              try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "reset_before_fill", ("見送り取消=建物詳細のまま→リセット必須 " + _skipPreFill + " " + _urlForce.slice(0, 40)).slice(0, 120)); } catch (_) {}
              _skipPreFill = "";
            }
          } catch (_) {}
        }
        if (_resetDoneBeforeApi) {
          console.log("[manual-bulk-search] 入力前のリセットはAPIより前に済ませた（" + (_bc.customer_name || "") + "）");
          try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "reset_before_fill", "APIより前にリセット済み（結果ページ残り／前客未確認）"); } catch (_) {}
        } else if (_skipPreFill) {
          console.log("[manual-bulk-search] 入力前のリセットは見送り: " + _skipPreFill + "（" + (_bc.customer_name || "") + "）");
          try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "reset_before_fill", ("見送り=" + _skipPreFill).slice(0, 120)); } catch (_) {}
        } else {
          try {
            var _rbf = await _resetBeforeFill(_bc, _bulkAudit ? _bulkAudit.runId : null);
            // ★ 2026-11-27 空を確かめられず止めた→この客へ入れず一括を止める（残りを持ち越さない）
            if (_rbf && (_rbf.stop || (!_rbf.ok && !_rbf.skipped))) { _batchShouldStop = true; _resetStopNotify(_bc.customer_name || "", _bulkSite === "itandi" ? "ITANDI" : "リアプロ", !!_rbf.hiddenStuck); }
          } catch (_) {}
        }
        if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 入力前のリセットの間に新しいループへ → 古いループは抜ける gen=" + _myGen); return; }
        if (_batchShouldStop) { console.log("[manual-bulk-search] ストップ要求（入力前のリセット） → 中断"); break; }
      }
      try {
        // fill-done ウェイターを autofill 発火「前」に生成（先着シグナルを取りこぼさないため）
        var _bulkFillDone = (_bulkSite === "realnetpro" || _bulkSite === "itandi")
          ? _createFillDoneWaiter(_bulkSite, String(_bc.id), _fillDoneTimeoutMs(_bulkSite))
          : null;
        // 2026-09-25 竹内「更新日も拡張ツールと連動」: 一括検索も更新日で絞る（旧は渡しておらず、すべて表示で検索していた）。
        //   決まりは個別検索（preloadAdjForm）と同じ: 手で決めた値 → 送った日と確認した日の新しい方から 1/3/7/14（初めては絞らない）
        var _bulkRpDays = self.AxlxRpUpdateDays ? self.AxlxRpUpdateDays.effectiveRpUpdateDays(_bc, Date.now()) : null;
        // 2026-11-10 手の一括でも ITANDI は ITANDI の手の指定（itandi_update_days）→ 無ければリアプロと同じ線で数える。
        //   旧は ITANDI の回にもリアプロの手の指定をそのまま渡していた（DB_STRUCTURE.md の「混ざっている所 2」）
        var _bulkItDays = null;
        try {
          if (self.AxlxRpUpdateDays && self.AxlxRpUpdateDays.effectiveRpUpdateDays) {
            _bulkItDays = self.AxlxRpUpdateDays.effectiveRpUpdateDays(Object.assign({}, _bc, { rp_update_days: _bc.itandi_update_days }), Date.now());
          }
        } catch (_) { _bulkItDays = null; }
        console.log("[manual-bulk-search] 更新日=" + (_bulkRpDays ? _bulkRpDays + "日以内" : "指定なし") + (String(_bulkSite) === "itandi" ? "／ITANDI=" + (_bulkItDays ? _bulkItDays + "日以内" : "指定なし") : "") + " (" + _bc.customer_name + ")");
        _bulkPhaseRunId = _bulkAudit ? _bulkAudit.runId : null;
        _bulkPhaseSet("autofill", 300000, { runId: _bulkPhaseRunId });
        _quietSet("refill", 300000, { cid: String(_bc.id), runId: _bulkPhaseRunId });
        try {
          if (_tierMeta && _tierMeta.label) {
            await _withTimeout(_publishBulkGrasp({
              total: _bulkTargets.length, index: _bi + 1,
              currentName: _bc.customer_name || "", currentId: _bc && _bc.id != null ? String(_bc.id) : "",
              nextName: _bulkNames[_bi + 1] || "",
              nextId: _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "",
              names: _bulkNames, tierLabel: _tierMeta.label,
              nextMove: "条件を1つずつ入れる", waitingFor: _tierMeta.label + "で検索",
            }), 8000, "publish_tier1");
          }
        } catch (_) {}
        var _bulkConds = await _batchAutofill(_bc, _bulkSite, _bulkIsWide, { rp_update_days: _bulkRpDays, itandi_update_days: _bulkItDays, tierRank: _startRank }, _bulkAudit);
        // 2026-09-18 竹内「一括検索したお客さんも項目のところに日付と一括検索した日にちをいれる」:
        //   個別検索（popup.js）は search_history を書いていたが、一括検索は1行も書いていなかった。
        //   同じ関数（search-history.js）で記録し、顧客リストの RP/IT/RE グリッドが一括の分も埋まるようにする
        // fill-done → axlx-batch-customer-done を待ってから次顧客へ（混線防止）
        // reins は bulk-dl.js 自動送信なし → ウェイターなしでスキップ
        var _bulkPropN = 0;
        if (_bulkFillDone) {
          var _bulkNextNm = _bulkNames[_bi + 1] || "";
          _bulkPropN = await _scrapeAndSendRealpro(
            _bulkFillDone,
            String(_bc.id),
            _bc.customer_name || null,
            _bulkConds || {},
            _bulkSite === "itandi" ? "itandi" : "リアプロ",
            false,
            _bulkAudit ? _bulkAudit.runId : null,
            {
              currentName: _bc.customer_name || "",
              nextName: _bulkNextNm,
              index: _bi + 1,
              total: _bulkTargets.length,
            }
          );
          // ★ 2.8.376: 止めてリセットで待ちが解かれた古いループは、ここで抜ける（件数0と見て第2希望へ進まない）
          if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 止めた／引き継いだあとの古いループ → 第2希望へ進まず抜ける gen=" + _myGen); return; }
          /**
           * ★ 2.8.278 竹内さん「外せていなければやり直す」:
           *   結果の見出しが希望と違い、bulk-dl.js が資料を取らずに止めた回（前客の条件が残った疑い）。
           *   この客の分で、まだやり直していなければ、場所を全部外して1回だけ入れ直す。
           */
          try {
            var _rm1 = _lastResultMismatch;
            if (_bulkSite === "realnetpro" && _rm1 && String(_rm1.cid) === String(_bc.id)) {
              if (!_resultRetried.has(String(_bc.id))) {
                _resultRetried.add(String(_bc.id));
                await _resultMismatchRedo({
                  customer: _bc, isWide: _bulkIsWide, payload: { rp_update_days: _bulkRpDays, itandi_update_days: _bulkItDays }, audit: _bulkAudit, first: _rm1,
                  loopMeta: { currentName: _bc.customer_name || "", nextName: _bulkNextNm, index: _bi + 1, total: _bulkTargets.length },
                });
              } else if (_bulkAudit) {
                _auditStep(_bulkAudit.runId, "result_mismatch_skip", "もう1回やり直し済み → 物件は送らずこの客を飛ばす");
              }
            }
          } catch (_rme) {
            if (_rme && _rme.message === "__BATCH_STOPPED__") throw _rme;
            console.warn("[manual-bulk-search] 結果の入れ直しでエラー:", _rme && _rme.message);
          }
          /**
           * 2026-12-05: 第1希望の結果が retry.minResults 未満なら、お客様を替えずに第2希望でもう1回
           *   （形は今の検索と同じ＝リセット→条件→検索→結果。広げて検索の is_wide は変えない）
           */
          try { _stampLastSearchDone(String(_bc.id), _bulkPropN, _startRank === 2 ? 2 : 1); } catch (_) {}
          try {
            var _out1 = _scrapeOutcomeFor(_bulkSite === "itandi" ? "itandi" : "realnetpro");
            var _unkBulk = !!(!_out1 || _out1.countUnknown);
            // 送れた件数が分かっている時は、件数不明で第2希望を止めない（判断は送れた件数を先に使う）
            if (_unkBulk && isFinite(Number(_bulkPropN)) && Number(_bulkPropN) > 0) _unkBulk = false;
            var _decBulk = _tier2DecideFromMeta(
              _tierMeta,
              _bulkPropN,
              _out1 && _out1.countNumber != null ? _out1.countNumber : null,
              _unkBulk,
              _startRank,
              _startRank === 2
            );
            try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "tier_decide", _tier2DecideText(_decBulk)); } catch (_) {}
            var _needT2 = !!_decBulk.needTier2;
            // ★ 2026-12-28 ■8: AIX（選択）の回は同じ人の第2の段へ進まない（off/失敗でも守る）
            if (_needT2 && _bulkMode === "ai") {
              _needT2 = false;
              try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "tier_decide", "選択の回なので第2の段へ進まない（mode=ai）"); } catch (_) {}
            }
            try { await _publishHandoffNextGrasp(String(_bc.id), _bulkAudit && _bulkAudit.runId, isFinite(Number(_bulkPropN)) ? Number(_bulkPropN) : null); } catch (_) {}
            if (_needT2) {
              console.log("[manual-bulk-search] 第1希望 " + _bulkPropN + "件 < " + _tierMeta.minResults + " → 第2希望で検索し直し (" + (_bc.customer_name || "") + ")");
              try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "tier_retry", ("第1希望" + _bulkPropN + "件→第2希望へ（次客と同じリセット→読み直し→入れ） " + _tier2DecideText(_decBulk)).slice(0, 120)); } catch (_) {}
              try { if (_bulkAudit && _bulkSite !== "reins") _auditFinish(_bulkAudit.runId, {}); } catch (_) {}
              var _t2 = self.AxlxConditionTiers.apply(_bcRaw, 2);
              _bc = _t2.customer || _bcRaw;
              _tierMeta = _t2;
              /**
               * 地図 b_tier2: 客完了のあとのリセット→読み直し→入れは、次のお客さんへ移る時と全く同じ。
               *   第1希望の送付後リセットが空と確かめ済みなら、次客と同じく入れ前リセットは見送り。
               *   済んでいなければ（0件・途中切れ等）入れ前にリセットしてから第2希望を入れる。
               */
              var _skipT2Pre = "";
              try {
                var _t2ResetOk = false;
                try { _t2ResetOk = await _thisCidResetOk(String(_bc.id)); } catch (_) { _t2ResetOk = false; }
                if (_t2ResetOk) {
                  _skipT2Pre = "第1希望の送付後リセットが空と確かめ済み（次客と同じ・そのまま第2希望を入れる）";
                }
              } catch (_) { _skipT2Pre = ""; }
              try {
                await _withTimeout(_publishBulkGrasp({
                  total: _bulkTargets.length, index: _bi + 1,
                  currentName: _bc.customer_name || "", currentId: _bc && _bc.id != null ? String(_bc.id) : "",
                  nextName: _bulkNextNm, names: _bulkNames, tierLabel: "第2希望",
                  nextIsTier2: false,
                  doneTier: "第1希望",
                  doneCount: _bulkPropN,
                  lastDone: "第1希望が完了",
                  nextMove: _skipT2Pre ? "第2希望の条件をAPIから読み直して入れる" : "リセットで空にして第2希望の条件を入れる",
                  waitingFor: "第2希望で検索し直し",
                }), 8000, "publish_tier2");
              } catch (_) {}
              if (_bulkSite === "realnetpro") {
                if (_skipT2Pre) {
                  console.log("[manual-bulk-search] 第2希望の入れ前リセットは見送り: " + _skipT2Pre);
                } else {
                  try {
                    var _rbf2 = await _resetBeforeFill(_bc, null);
                    if (_rbf2 && (_rbf2.stop || (!_rbf2.ok && !_rbf2.skipped))) { _batchShouldStop = true; _resetStopNotify(_bc.customer_name || "", "リアプロ", !!_rbf2.hiddenStuck); }
                  } catch (_) {}
                }
                if (_batchShouldStop) throw new Error("__BATCH_STOPPED__");
              }
              if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 第2希望の入れ前に止めた／引き継いだ → 古いループは抜ける gen=" + _myGen); return; }
              _bulkAudit = await _auditBegin({
                site: _bulkSite, customer_id: _bc.id, customer: _bc, trigger: "bulk_manual",
                is_wide: _bulkIsWide, area_mode: _bc.area_mode || null, pass: "tier2",
              });
              try {
                if (_bulkAudit) {
                  _auditStep(_bulkAudit.runId, "tier_retry", (_skipT2Pre ? ("見送り=" + _skipT2Pre) : "入れ前リセット→第2希望").slice(0, 120));
                }
              } catch (_) {}
              _bulkPhaseRunId = _bulkAudit ? _bulkAudit.runId : null;
              _bulkPhaseSet("autofill", 300000, { runId: _bulkPhaseRunId });
              _quietSet("refill", 300000, { cid: String(_bc.id), runId: _bulkPhaseRunId });
              var _bulkFillDone2 = (_bulkSite === "realnetpro" || _bulkSite === "itandi")
                ? _createFillDoneWaiter(_bulkSite, String(_bc.id), _fillDoneTimeoutMs(_bulkSite))
                : null;
              var _bulkConds2 = await _batchAutofill(_bc, _bulkSite, _bulkIsWide, { rp_update_days: _bulkRpDays, itandi_update_days: _bulkItDays, tierRank: 2 }, _bulkAudit);
              if (_bulkFillDone2) {
                _bulkPropN = await _scrapeAndSendRealpro(
                  _bulkFillDone2, String(_bc.id), _bc.customer_name || null, _bulkConds2 || {},
                  _bulkSite === "itandi" ? "itandi" : "リアプロ", false,
                  _bulkAudit ? _bulkAudit.runId : null,
                  { currentName: _bc.customer_name || "", nextName: _bulkNextNm, index: _bi + 1, total: _bulkTargets.length }
                );
              }
              // 止めてリセットのあとに、消した印（検索済み・第2希望済み）を書き戻さない
              if (_myGen !== _manualBulkGen) { console.warn("[manual-bulk-search] 第2希望の送付待ちの間に止めた／引き継いだ → 印を書かずに抜ける gen=" + _myGen); return; }
              try { _stampLastSearchDone(String(_bc.id), _bulkPropN, 2); } catch (_) {}
              try { _stampTierProgress(String(_bc.id), 2, 2); } catch (_) {}
              try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "tier2_done", "第2希望が終わった→次のお客さんへ"); } catch (_) {}
              try { await _publishHandoffNextGrasp(String(_bc.id), _bulkAudit && _bulkAudit.runId, isFinite(Number(_bulkPropN)) ? Number(_bulkPropN) : null); } catch (_) {}
            }
          } catch (_t2e) {
            if (_t2e && _t2e.message === "__BATCH_STOPPED__") throw _t2e;
            console.warn("[manual-bulk-search] 第2希望の検索し直しでエラー:", _t2e && _t2e.message);
          }
          /** ★ 2.8.283: 世代の確かめを**書き込みの前**に（旧は後＝引き継がれた古いループが遅れて index/stage を書き戻し、続ける位置が狂った） */
          if (_myGen !== _manualBulkGen) { try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "stale_done_skip", "引き継がれた古いループの完了書き込みを捨てた（位置を戻さない）"); } catch (_) {} return; }
          _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", sentCids: _bulkSentCidsWith(String(_bc.id)), handledCids: _bulkHandledCidsWith(String(_bc.id)) });
          _bulkPhaseSet("publish_done", 15000, {});
          /** ★ 2.8.395: 完了直後にパネル把握を更新。リセット済みなら次客を「いま」へ昇格（API読み直し最中）、まだなら「次は外す」 */
          try {
            var _psResetOkD = false;
            try {
              var _lpD = self._axlxLastPsReset;
              _psResetOkD = !!(_lpD && _lpD.ok && String(_lpD.cid) === String(_bc.id) && Date.now() - _lpD.at < 180000);
            } catch (_) { _psResetOkD = false; }
            var _doneTierD = (_startRank === 2 || (_tierMeta && Number(_tierMeta.rank) === 2)) ? "第2希望" : "第1希望";
            var _gD = {
              total: _bulkTargets.length,
              index: _bi + 1,
              currentName: _bc.customer_name || "",
              currentId: _bc && _bc.id != null ? String(_bc.id) : "",
              nextName: _bulkNextNm,
              nextId: _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "",
              names: _bulkNames,
              nextIsTier2: false,
              doneTier: _doneTierD,
              doneCount: _bulkPropN,
              lastDone: _doneTierD + "が完了",
              nextMove: _bulkNextNm ? "リセットで空にして次のお客さんへ" : "一括完了",
              waitingFor: _bulkNextNm ? "次客へ渡す" : "一括完了",
            };
            // ★ 2.8.395 竹内さん「リセットしたら次のお客さんの名前をちゃんと入れる」:
            //   この客のリセットが空と確かめ済みなら、完了は把握のまま次客を「いま」へ昇格してAPI読み直しへ直結。
            //   旧はここで currentName=完了客 に巻き戻し、次客を「リセットで空にして次のお客さんへ」と古い段に見せていた（連携が弱い正体）。
            if (_psResetOkD && _bulkNextNm) {
              _gD.index = _bi + 2;
              _gD.currentName = _bulkNextNm;
              _gD.currentId = _bulkTargets[_bi + 1] && _bulkTargets[_bi + 1].id != null ? String(_bulkTargets[_bi + 1].id) : "";
              _gD.nextName = _bulkNames[_bi + 2] || "";
              _gD.nextId = _bulkTargets[_bi + 2] && _bulkTargets[_bi + 2].id != null ? String(_bulkTargets[_bi + 2].id) : "";
              _gD.currentAction = "条件をAPIから読み直している最中";
              _gD.nextMove = "条件を1つずつ入れる";
              _gD.waitingFor = "API読み直し";
            }
            await _withTimeout(_publishBulkGrasp(_gD), 8000, "publish_done");
          } catch (_) {}
          /**
           * 2026-11-11 竹内さん「ちゃんと自動検索のときのように人間の動き徹底されるか確認おねがい」→「（資料を見る間も）いれる」:
           *   自動モード（bulk-dl.js の _lookAtDocThenGo）は送った後に 👀 資料を見る間（中央値3.5秒・1.8〜13秒・たまに長く）を置く。
           *   一括検索（この経路）は送ったらすぐ次のお客様へ移っていたので、同じ間をここにも入れる（送った資料を人が見る形）。
           */
          var _lookMs = 3500;
          try {
            if (self.AxlxAutoRun && self.AxlxAutoRun.lookAtDocMs) _lookMs = self.AxlxAutoRun.lookAtDocMs();
            else {
              var _H = self.AxlxHumanWait;
              if (_H && _H.logNormalDelay) _lookMs = _H.logNormalDelay(3500, 0.4);
            }
          } catch (_) { _lookMs = 3500; }
          if (_lookMs < 1800) _lookMs = 1800;
          if (_lookMs > 13000) _lookMs = 13000;
          /**
           * ★ 2.8.307 竹内さん「5（資料を見る間）はいるのか」→ リセットが成功した客は省く（reset_success_skips_look）:
           *   リセット後の待ち30秒以上＋空の確認＋撮影までの間が、もう人の間になっている。リセットが使えなかった客だけ今まで通り置く。
           */
          var _skipLook = false;
          try {
            var _lp = self._axlxLastPsReset;
            _skipLook = !!(_lp && _lp.ok && String(_lp.cid) === String(_bc.id) && Date.now() - _lp.at < 180000);
          } catch (_) { _skipLook = false; }
          if (_skipLook) {
            console.log("[manual-bulk-search] 👀 資料を見る間は省く（リセットで人の間は済んでいる）（" + (_bc.customer_name || "") + "）");
            try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "look_skip", "リセット成功のため資料を見る間は省く"); } catch (_) {}
          } else {
            console.log("[manual-bulk-search] 👀 資料を見る間 " + Math.round(_lookMs / 1000) + "秒（" + (_bc.customer_name || "") + "）");
            _bulkPhaseSet("look", _lookMs, {});
            await new Promise(function (r) { setTimeout(r, _lookMs); });
          }
          if (_batchShouldStop) { console.log("[manual-bulk-search] ストップ要求（資料を見る間） → 中断"); break; }
        }
        // 2026-09-27 v2.5.32: 記録は検索を押せた後（失敗して投げた回は記録しない）
        _recordBulkSearch(_bc, _bulkSite, _bulkIsWide);
        // レインズは fill-done で閉じる（_auditOnFillDone）
        if (_bulkAudit && _bulkSite !== "reins") _auditFinish(_bulkAudit.runId, {});
      } catch (_be) {
        // ★ 2.8.128 busy_other_customer（前のお客さんの入力中で断られた）: 一括は止めず、最後にもう1回だけやり直す（2回目も断られたらこの客だけ飛ばす）
        var _bulkBd = null;
        try {
          _bulkBd = self.AxlxCustomerHandoff ? self.AxlxCustomerHandoff.busyRetryDecision(_be && _be.message, _bc && _bc.id, _busyRetried) : null;
          if (_bulkBd === "retry") {
            _bulkTargets.push(_bc);
            if (_bulkAudit) _auditStep(_bulkAudit.runId, "busy_retry_queued", "前客の入力中で断られた→一括の最後にもう1回だけやり直す");
          } else if (_bulkBd === "give_up") {
            if (_bulkAudit) _auditStep(_bulkAudit.runId, "busy_give_up", "2回目も前客の入力中で断られた→このお客さんだけ飛ばす");
          }
        } catch (_) { _bulkBd = null; }
        var _beMsg = String((_be && _be.message) || _be || "");
        var _intentionalSkip = /AXLX_NO_PLACE|AXLX_API_RELOAD_FAILED/.test(_beMsg);
        var _stoppedBulk = _beMsg === "__BATCH_STOPPED__";
        /**
         * ★ 2.8.364: 一時エラーで done+handled にして次客へ進むと、詰まったあと連鎖でとぶ。
         *   意図的スキップ／停止／busy諦めだけ片付いた扱い。それ以外は同じ客をやり直す。
         */
        if (_bulkBd === "retry") {
          // 最後にもう1回：done にしない
        } else if (_intentionalSkip || _stoppedBulk || _bulkBd === "give_up") {
          if (_myGen === _manualBulkGen) _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)) });
        } else {
          /**
           * ★ 2.8.376 bulk-loop-sim S15: 同じ一時エラーが続くと同じ客を3.5秒ごとに無限にやり直していた（10分で約140回）。
           *   API読み直し失敗と同じく、同じ客のやり直しは3回目で諦めてこの客だけ飛ばす（「検索できなかった」を1通出す）。
           */
          var _rsMap = {};
          try { _rsMap = Object.assign({}, (_bulkQueue && _bulkQueue.retrySameByCid && typeof _bulkQueue.retrySameByCid === "object") ? _bulkQueue.retrySameByCid : {}); } catch (_) { _rsMap = {}; }
          var _rsN = (Number(_rsMap[String(_bc.id)]) || 0) + 1;
          _rsMap[String(_bc.id)] = _rsN;
          if (_rsN < 3) {
            if (_myGen === _manualBulkGen) {
              _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "pre", retrySameByCid: _rsMap });
              _bulkLeaveForRetry = true;
            }
            try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "bulk_retry_same", ("一時エラー→次客へ飛ばさず同じ客をやり直す（" + _rsN + "回目）: " + _beMsg.slice(0, 60)).slice(0, 120)); } catch (_) {}
            if (_bulkAudit) _auditFinish(_bulkAudit.runId, { error: _be, will_retry: true });
            console.warn("[manual-bulk-search] 一時エラー→同じ客をやり直す:", _bc.customer_name, _beMsg.slice(0, 80));
            break;
          }
          if (_myGen === _manualBulkGen) _bulkQueueSave({ index: _bi, cid: String(_bc.id), stage: "done", handledCids: _bulkHandledCidsWith(String(_bc.id)), retrySameByCid: _rsMap });
          try { if (_bulkAudit) _auditStep(_bulkAudit.runId, "bulk_retry_give_up", ("同じ一時エラーが" + _rsN + "回→この客は飛ばす: " + _beMsg.slice(0, 60)).slice(0, 120)); } catch (_) {}
          console.warn("[manual-bulk-search] 同じ客の一時エラーが続いた→この客は飛ばす:", _bc.customer_name, _beMsg.slice(0, 80));
        }
        if (_bulkAudit) _auditFinish(_bulkAudit.runId, { error: _be });
        if (_stoppedBulk) {
          console.log("[manual-bulk-search] ストップ要求 → 中断");
          break;
        }
        console.error("[manual-bulk-search] 顧客エラー:", _bc.customer_name, _be.message || _be);
        if (_bulkAudit) await _watchOnPassError(_bulkSite, _bc.id, null, _bulkAudit.runId, _be);
        if (self.AxlxSnapshotCore && self.AxlxSnapshotCore.watchStopApplies(_watchStop, _bulkSite, Date.now())) continue; // 知らせは見張りの1通だけ
        // 例外スキップ時も必ず1件アナウンス（4人検索→4人分アナウンス要件）
        // 2026-09-25 竹内（検索の点検）: 例外は「0件」ではない（検索できていない）→「⚠ 検索できなかった」に分ける
        // ★ 2.8.354: 場所なし見送りは意図的スキップ（「検索できなかった」を出さない）
        if (_bc.customer_name && _bulkBd !== "retry" && !_intentionalSkip) {
          var _bulkSiteLabel = _bulkSite === "itandi" ? "itandi" : _bulkSite === "reins" ? "レインズ" : "リアプロ";
          fetch(SUMORA_BATCH_API + "/api/notify-group", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: (self.AxlxBatchGuard && self.AxlxBatchGuard.failureNotice({ customerName: _bc.customer_name, siteLabel: _bulkSiteLabel, error: _be })) || ("⚠【検索できなかった】" + _bc.customer_name + "さんの" + _bulkSiteLabel + "検索ができませんでした（0件とは限りません）"), group_key: "pickup_group_id" })
          }).catch(function() {});
        }
      }
      if (_bi < _bulkTargets.length - 1) {
        // 完了確認後のインターバル（6〜12秒）
        var _ivMs = 6000 + Math.floor(Math.random() * 6000);
        _bulkPhaseSet("interval", _ivMs, {});
        await new Promise(function(r) { setTimeout(r, _ivMs); });
      }
    }
      if (!_bulkLeaveForRetry && !_bulkHoldForSend) console.log("[manual-bulk-search] ✔ 完了");
    /**
     * ★ 2.8.283 竹内さん「全顧客の終了判定（ループの出口）: 全件完了の通知を出してループを正常終了する」:
     *   最後の客が済んだら「全件完了」を1通だけ知らせ、記録（audit）にも残して正常に終わる（止めた回・引き継がれた回は出さない）。
     * ★ 2.8.364: 同じ客のやり直し待ちでは全件完了を出さない。
     */
    try {
      if (!_bulkLeaveForRetry && !_bulkHoldForSend && !_batchShouldStop && _myGen === _manualBulkGen && _bulkTargets.length > 0) {
        var _doneN = (_bulkQueue && Array.isArray(_bulkQueue.handledCids)) ? _bulkQueue.handledCids.length : _bulkTargets.length;
        var _allText = "✅【一括検索 全件完了】" + (_bulkSite === "itandi" ? "itandi" : _bulkSite === "reins" ? "レインズ" : "リアプロ") + " " + _bulkTargets.length + "人分の検索が終わりました（処理済み " + _doneN + "人）";
        if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "bulk_all_done", _allText.slice(0, 80));
        fetch(SUMORA_BATCH_API + "/api/notify-group", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: _allText, group_key: "pickup_group_id" }),
        }).catch(function () {});
      }
    } catch (_) {}
  } catch (_be2) {
    console.error("[manual-bulk-search] エラー:", _be2.message || _be2);
  } finally {
    if (_myGen === _manualBulkGen) {
      _manualBulkAlive = false;
      _bulkPhase = null;
      if (_bulkLeaveForRetry) {
        // 同じ客を数秒後にやり直す（キューは終わらせない）
        _quietClear(null, "bulk_retry_same");
        _bulkQueueSave({ done: false, stage: "pre" });
        console.warn("[manual-bulk-search] 同じ客をやり直すキックを予約");
        try {
          setTimeout(function () {
            _bulkKick("stuck_retry_same", { retrySame: true }).catch(function () {});
          }, 3500);
        } catch (_) {}
      } else if (_bulkHoldForSend) {
        _bulkQueueSave({ done: false, stage: "running" });
        console.warn("[manual-bulk-search] 検索済みの送付待ち → 一括は終わらせない");
      } else {
        _quietClear(null, "bulk_end");
        _bulkQueueSave({ done: true });
        try { await _withTimeout(_publishBulkGrasp(null), 8000, "publish_end"); } catch (_) {}
      }
    }
  }
}

/**
 * ★ 2.8.265: 一括の「いまどの段か」と「どこまで済んだか」。
 *   _bulkPhase … 段（publish_pre／rest／lunch／gap／autofill／wait_fill_done／wait_batch_done／post_send_clear／
 *                release_lock／publish_done／look／interval）と、その段の上限（until）
 *   axlx_bulk_queue（storage.session）… 対象の番号・いま何人目・その客の段（pre／running／done）。SW が止められても残る
 */
var _manualBulkGen = 0;
var _bulkPhase = null;
var _bulkPhaseRunId = null;
var _bulkQueue = null;
var _bulkKickAt = 0;
var _bulkKickBusy = false;
var BULK_PHASE_GRACE_MS = 60000;
// 上限を過ぎたら次へ進めてよい段（入力・送付の最中ではない段）。入力・送付の待ちは各自の時間切れ（20〜45分）に任せる
var BULK_KICKABLE_PHASES = { publish_pre: 1, rest: 1, lunch: 1, gap: 1, publish_done: 1, look: 1, interval: 1, post_send_clear: 1, release_lock: 1 };
var BULK_PHASE_JA = {
  publish_pre: "次のお客さんの準備", rest: "休憩", lunch: "昼休み", gap: "次のお客さんまでの間",
  autofill: "条件を入れる", wait_fill_done: "検索完了を待つ", wait_batch_done: "物件の送付を待つ",
  post_send_clear: "送付後に前客の選択を外す", release_lock: "次客へ渡す", publish_done: "次客へ渡す",
  look: "資料を見る間", interval: "次のお客さんまでの間",
  human_reset_wait: "人のリセットの後の待ち", autofill_wait_prev: "前客が終わるのを待ってから条件を入れる",
  pre_fill_reset: "条件を入れる前にリセットを押す",
};

/**
 * ★ 2.8.295 竹内さん「並べ替えやリセット、そして新しいお客さんの条件を拡張ツールのAPIから入れなおすところのあいだで
 *   別の作業入って邪魔されないように」→ 邪魔しない窓（1つの印）。
 *   chrome.storage.session の axlx_quiet = { kind, cid, since, until, owner, runId }（裏の起き直しでも残る）。
 *   kind: sort（検索確認→30〜36秒→並べ替え→読み直し→押し始め）／reset（送付後のリセット→待機→空の確認）／
 *         gap（次のお客さんまでの間）／refill（次客の条件入力→fill-done）
 *   割り込む側（ウェブからの検索・すぐ拾う・写真のタブ切替・検索条件を表示の押し直し 等）は窓の間は見送り、
 *   点検に quiet_defer（誰が・どの窓・残り秒）を残す＝割り込みが DB で数えられる。
 *   ⚠ 窓は上限（until）で必ず切れる（窓が残って全部が止まる事を作らない）。
 */
var QUIET_KEY = "axlx_quiet";
var _SW_BOOT = Date.now().toString(36);
var _quiet = null;
var _quietDeferAt = {};
function _quietOwner() { return _SW_BOOT + ":" + _manualBulkGen; }
function _quietRunId() { return _bulkPhaseRunId || (_quiet && _quiet.runId) || null; }
function _quietSet(kind, ms, extra) {
  try {
    var now = Date.now();
    var q = Object.assign({}, extra || {}, {
      kind: String(kind),
      since: now,
      until: now + Math.max(5000, Number(ms) || 60000),
      owner: _quietOwner(),
      runId: (extra && extra.runId) || _bulkPhaseRunId || null,
    });
    if (q.cid != null) q.cid = String(q.cid);
    _quiet = q;
    try { chrome.storage.session.set({ axlx_quiet: q }).catch(function () {}); } catch (_) {}
    var rid = q.runId;
    if (rid) _auditStep(rid, "quiet_on", (q.kind + " 上限" + Math.round((q.until - now) / 1000) + "秒" + (q.cid ? " cid=" + q.cid.slice(0, 8) : "")).slice(0, 80));
    return q;
  } catch (_) { return null; }
}
function _quietClear(kind, why) {
  try {
    if (!_quiet) return false;
    if (kind && _quiet.kind !== kind) return false;
    var q = _quiet;
    _quiet = null;
    try { chrome.storage.session.remove(QUIET_KEY).catch(function () {}); } catch (_) {}
    var rid = q.runId || _bulkPhaseRunId;
    if (rid) _auditStep(rid, "quiet_off", (q.kind + " " + Math.round((Date.now() - q.since) / 1000) + "秒 " + String(why || "")).slice(0, 80));
    return true;
  } catch (_) { return false; }
}
function _quietNow() {
  var q = _quiet;
  if (q && q.until && Date.now() < q.until) return q;
  return null;
}
/** 割り込みを見送った印（同じ相手は15秒に1回まで）。戻り値は今の窓（無ければ null） */
function _quietDefer(who, detail) {
  var q = _quietNow();
  try {
    var k = String(who || "other");
    var now = Date.now();
    if (_quietDeferAt[k] && now - _quietDeferAt[k] < 15000) return q;
    _quietDeferAt[k] = now;
    var w = q ? (q.kind + " 残り" + Math.max(0, Math.round((q.until - now) / 1000)) + "秒") : (_manualBulkAlive ? "一括中" : "-");
    console.log("[quiet] 見送り " + k + "（" + w + "）" + (detail ? " " + detail : ""));
    var rid = _quietRunId();
    if (rid) _auditStep(rid, "quiet_defer", (k + " 窓=" + w + (detail ? " " + detail : "")).slice(0, 80));
  } catch (_) {}
  return q;
}
try {
  chrome.storage.session.get(QUIET_KEY).then(function (r) {
    if (!_quiet && r && r[QUIET_KEY] && typeof r[QUIET_KEY] === "object") _quiet = r[QUIET_KEY];
  }).catch(function () {});
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area !== "session" || !ch || !ch[QUIET_KEY]) return;
    var nv = ch[QUIET_KEY].newValue;
    _quiet = (nv && typeof nv === "object") ? nv : null;
  });
} catch (_) {}
/**
 * ★ 2.8.295 実測で無かった穴（コード調べ）: 裏が起き直す／古いループが別の世代に替わると、
 *   リセット→待機→空の確認の途中で次の客へ進め得た（_bulkKick は idx+1 から始める・待ちと確かめが消える）。
 *   → 窓が「別の持ち主の reset」のまま残っていたら、リセットから 30秒＋読み直しの分を待ち、
 *     ページに「次の入力の前に前客の選択を外す」印を渡してから条件を入れる。
 */
async function _waitInheritedReset(runId) {
  try {
    var q = _quietNow();
    if (!q) {
      var st = await chrome.storage.session.get(QUIET_KEY);
      var sq = st && st[QUIET_KEY];
      if (sq && sq.until && Date.now() < sq.until) q = sq;
    }
    if (!q || q.kind !== "reset" || q.owner === _quietOwner()) return 0;
    var el = Date.now() - (Number(q.since) || 0);
    var need = Math.max(0, RESET_SETTLE_MIN_MS + 8000 - el);
    if (need > 0) need += Math.floor(Math.random() * RESET_SETTLE_JITTER_MS);
    if (runId) _auditStep(runId, "quiet_inherit", ("前の回のリセットが途中（" + Math.round(el / 1000) + "秒前）→ あと" + Math.round(need / 1000) + "秒待ち・前客の選択を外してから入れる").slice(0, 80));
    try {
      var tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*"] });
      var tab = _pickRealproResetTab(tabs, null);
      if (tab && tab.id) {
        await _withTimeout(chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: function () {
            try { window.__axlxForceClearAllPlace = true; } catch (_) {}
            try { window.__axlxPostSendClearGap = true; } catch (_) {}
          },
        }), 10000, "quiet_inherit_flag");
      }
    } catch (_) {}
    if (need > 0) {
      if (_manualBulkAlive) _bulkPhaseSet("human_reset_wait", need + 15000, {});
      await new Promise(function (r) { setTimeout(r, need); });
    }
    _quietSet("gap", 60000, { cid: q.cid || null });
    return need;
  } catch (_) { return 0; }
}

function _withTimeout(p, ms, label) {
  return Promise.race([
    Promise.resolve(p),
    new Promise(function (resolve) {
      setTimeout(function () {
        console.warn("[bulk] 待ちの上限で先へ進む: " + (label || "") + " " + ms + "ms");
        resolve({ __timeout: true, label: label || null });
      }, ms);
    }),
  ]);
}

/**
 * ★ 2.8.376 竹内さん「止めてリセット押した際ちゃんとリセットできずに続く／ゴミデータがのこらないように」:
 *   止めた時刻を storage.local に残す（裏が起き直しても消えない）。これより前に始まった一括（bornAt が古い）は
 *   書き戻さない・再開しない。待ちの途中にいた古いループや遅れた見張りが、消した記録を書き戻して続けるのを止める。
 */
var BULK_STOP_EPOCH_KEY = "axlx_bulk_stop_epoch";
var _bulkStopEpoch = 0;
function _markBulkStopEpoch(why) {
  _bulkStopEpoch = Date.now();
  try {
    var o = {};
    o[BULK_STOP_EPOCH_KEY] = { at: _bulkStopEpoch, why: String(why || "").slice(0, 40) };
    chrome.storage.local.set(o);
  } catch (_) {}
}
async function _loadBulkStopEpoch() {
  try {
    var st = await chrome.storage.local.get(BULK_STOP_EPOCH_KEY);
    var v = st && st[BULK_STOP_EPOCH_KEY];
    if (v && Number(v.at) > _bulkStopEpoch) _bulkStopEpoch = Number(v.at);
  } catch (_) {}
  return _bulkStopEpoch;
}
function _bulkBornBeforeStop(q) {
  return !!(_bulkStopEpoch && q && !(Number(q.bornAt || 0) > _bulkStopEpoch));
}
try { _loadBulkStopEpoch(); } catch (_) {}
function _bulkQueueSave(patch) {
  try {
    var next = Object.assign({}, _bulkQueue || {}, patch || {}, { beatAt: Date.now() });
    if (_bulkBornBeforeStop(next)) {
      console.warn("[manual-bulk-search] 止めたあとの古い一括の書き戻しを捨てた stage=" + String(next.stage || "-"));
      return;
    }
    _bulkQueue = next;
    chrome.storage.session.set({ axlx_bulk_queue: _bulkQueue }).catch(function () {});
  } catch (_) {}
}
/**
 * ★ 2.8.266 竹内さん「ちゃんと外すして新しいお客さんの条件入れることができるようになっているか」:
 *   裏は送付完了の後に一連の鍵（axlx_pipeline_job）を消すが、パネルの延長（_axPipelineTouch）が前客の鍵を丸ごと書き戻すと、
 *   次の客は「前のお客さんの一連が進行中」と見て最大10分待ち、見送られていた（AXLX_OTHER_FILL_RUNNING）。
 *   → この一括で送付完了まで済んだお客さん（sentCids）の鍵は古い鍵として外す。送付途中で切れた回は sentCids に入れない（上書きしない決まりは残す）。
 */
function _bulkSentCidsWith(cid) {
  var a = (_bulkQueue && Array.isArray(_bulkQueue.sentCids)) ? _bulkQueue.sentCids.slice() : [];
  if (cid && a.indexOf(String(cid)) < 0) a.push(String(cid));
  return a.slice(-100);
}
/**
 * ★ 2.8.283 竹内さん「1人目が終わると3人目に飛ぶ」: 進み具合を**番号（何人目）だけ**で持つと、遅れて届いた書き込み・二重の続きで1人飛ぶ。
 *   → 「片付いた客の id」（送った／見送った／エラーで飛ばした）を別に持ち、続ける位置は**まだ片付いていない最初の客**より先へ行かせない。
 *   ⚠ 片付いていない客を飛ばさないための上限。済んだ客を戻すものではない（二重送付は sentCids と送付済み把握が止める）。
 */
function _bulkHandledCidsWith(cid) {
  var a = (_bulkQueue && Array.isArray(_bulkQueue.handledCids)) ? _bulkQueue.handledCids.slice() : [];
  if (cid && a.indexOf(String(cid)) < 0) a.push(String(cid));
  return a.slice(-200);
}
/** ids のうち、まだ片付いていない最初の位置（全部片付いていれば ids.length）。start がそれを超えていたら引き戻す */
function _bulkClampStart(ids, handled, start) {
  var h = Array.isArray(handled) ? handled : [];
  var first = ids.length;
  for (var i = 0; i < ids.length; i++) {
    if (h.indexOf(String(ids[i])) < 0) { first = i; break; }
  }
  return start > first ? first : start;
}
/** 残っている鍵が、この一括で送付完了まで済んだ別のお客さんの物なら、その番号（外してよい）。違えば null */
function _bulkStaleLockCid(lockJob, nextCid) {
  try {
    if (!lockJob || lockJob.customerId == null) return null;
    var lc = String(lockJob.customerId);
    if (nextCid != null && lc === String(nextCid)) return null;
    var q = _bulkQueue;
    if (!q || q.done || !Array.isArray(q.sentCids)) return null;
    return q.sentCids.indexOf(lc) >= 0 ? lc : null;
  } catch (_) { return null; }
}
async function _bulkQueueLoad() {
  if (_bulkQueue) return _bulkQueue;
  try {
      var st = await chrome.storage.session.get(["axlx_bulk_queue", "axlx_last_ps_reset", "axlx_customer_done", "axlx_last_search_done", "axlx_tier_progress"]);
    _bulkQueue = (st && st.axlx_bulk_queue) || null;
    if (!self._axlxLastPsReset && st && st.axlx_last_ps_reset) self._axlxLastPsReset = st.axlx_last_ps_reset;
    if (!self._axlxCustomerDone && st && st.axlx_customer_done) self._axlxCustomerDone = st.axlx_customer_done;
    if (!self._axlxTierProgress && st && st.axlx_tier_progress) self._axlxTierProgress = st.axlx_tier_progress;
    if (!self._axlxLastSearchDone && st && st.axlx_last_search_done) self._axlxLastSearchDone = st.axlx_last_search_done;
  } catch (_) { _bulkQueue = null; }
  try {
    await _loadBulkStopEpoch();
    if (_bulkBornBeforeStop(_bulkQueue)) {
      console.warn("[manual-bulk-search] 止めたあとに残っていた古い一括の記録を捨てた（再開しない）");
      _bulkQueue = null;
      try { await chrome.storage.session.remove("axlx_bulk_queue"); } catch (_) {}
    }
  } catch (_) {}
  return _bulkQueue;
}

/**
 * ★ 2.8.274 竹内さん「前のやつ強制的に終わらせたのにまだ残っている／変な設定入れてないか／画面消したらちゃんと最初からできるように」:
 *   旧は「止める」が停止フラグを立てるだけで、一括の記録（axlx_bulk_queue）・世代・「動いている」の印（_manualBulkAlive）は残った。
 *   ループが待ちの途中で固まると印が戻らず、新しく始める入口が batch_running で断る（popup は返事を読まず・画面は無反応）→「最初から」できなかった。
 *   → 止めた時・引き継ぐ時に、この関数で一括の状態を丸ごと終わらせる（世代を進める＝古いループは次の世代の確かめで抜ける）。
 *   ⚠ キュー型の一括（_batchLoopAlive）には触らない（手の一括だけ）。
 */
/**
 * ★ 2.8.356 竹内さん「前のお客さんの残ったままとまっている／止めてリセットで残りを消して新しく」:
 *   旧は「動いている印がある時だけ」終わらせていた。SWが死んだあと・abandoned あとでも
 *   キュー／一連ロック／quiet／把握／送付待ちが残り、新しい一括が始まらなかった
 *   （DB実測: 止めてリセットの印0・2人目送付中 abandoned）。
 *   → 止める／引き継ぐ／止めてリセットは**必ず**前客の残りを全部消す。
 */
function _abandonAllBulkWaiters(why) {
  var fills = _fillDoneWaiters.slice();
  _fillDoneWaiters.length = 0;
  fills.forEach(function (entry) {
    try { if (entry && entry.timer) clearTimeout(entry.timer); } catch (_) {}
    try { if (entry && entry.stopInterval) clearInterval(entry.stopInterval); } catch (_) {}
    try { if (entry && entry.resolve) entry.resolve({ stopped: true, timedOut: false, wiped: true, why: why }); } catch (_) {}
  });
  var bats = _batchCustomerDoneWaiters.slice();
  _batchCustomerDoneWaiters.length = 0;
  bats.forEach(function (entry) {
    try { if (entry && entry.timer) clearTimeout(entry.timer); } catch (_) {}
    try { if (entry && entry.stopInterval) clearInterval(entry.stopInterval); } catch (_) {}
    try {
      if (entry && entry.resolve) {
        entry.resolve({ stopped: true, timedOut: false, wiped: true, propertyCount: 0, why: why });
      }
    } catch (_) {}
  });
}

/** ★ 2.8.376: 止めてリセットで消す一括の印（session）。消したあとの「空か」の確かめもこの表で見る */
var BULK_WIPE_SESSION_KEYS = [
  "axlx_bulk_queue",
  "axlx_bulk_phase",
  "axlx_bulk_grasp",
  "axlx_box_live",
  "axlx_quiet",
  "axlx_search_grasped",
  "axlx_auto_next_page",
  "axlx_pending_auto_send",
  "axlx_last_ps_reset",
  "axlx_customer_done",
  "axlx_last_search_done",
  "axlx_tier_progress",
];
var BULK_WIPE_LOCAL_KEYS = ["axlx_pipeline_job", "axlx_pipeline_send_hold", "axlx_bulk_tier_keep"];

/** keepWaiters: 待ちを解くのは監査を閉じたあと（先に解くと古いループが別の理由で回を閉じ、止めた印が残らない） */
async function _bulkClearState(w, keepWaiters) {
  _manualBulkGen++;
  _manualBulkAlive = false;
  _bulkPhase = null;
  _bulkPhaseRunId = null;
  _bulkKickAt = 0;
  try { _quietClear(null, "wipe:" + w); } catch (_) {}
  _bulkQueue = null;
  try { await chrome.storage.session.remove(BULK_WIPE_SESSION_KEYS); } catch (_) {}
  try { self._axlxLastSearchDone = null; } catch (_) {}
  try { self._axlxTierProgress = null; } catch (_) {}
  try { self._axlxLastPsReset = null; } catch (_) {}
  try { self._axlxCustomerDone = null; } catch (_) {}
  try { self._axlxBulkTierKeep = null; } catch (_) {}
  // 一連ロック・送付 hold は客ID照合なしで必ず外す（止めてリセット専用）
  try { await chrome.storage.local.remove(BULK_WIPE_LOCAL_KEYS); } catch (_) {}
  try {
    chrome.runtime.sendMessage(
      { type: "axlx-pipeline-clear", reason: "wipe:" + w, customerId: null },
      function () { void chrome.runtime.lastError; }
    );
  } catch (_) {}
  if (!keepWaiters) { try { _abandonAllBulkWaiters(w); } catch (_) {} }
  try {
    _batchWatch = null;
    _persistWatch(true);
    _setRunState(false);
  } catch (_) {}
}

/** ★ 2.8.376: 消したあとに残っている物（空なら []）。メモリ・待ち・session・local を全部見る */
async function _bulkLeftoversNow(skipWaiters) {
  var left = [];
  if (_manualBulkAlive) left.push("動いている印");
  if (_bulkQueue) left.push("一括の記録");
  if (_bulkPhase) left.push("一括の段");
  if (!skipWaiters && _fillDoneWaiters.length) left.push("入力の終わり待ち" + _fillDoneWaiters.length);
  if (!skipWaiters && _batchCustomerDoneWaiters.length) left.push("送付の終わり待ち" + _batchCustomerDoneWaiters.length);
  try {
    if (self._axlxLastPsReset || self._axlxCustomerDone || self._axlxLastSearchDone || self._axlxTierProgress || self._axlxBulkTierKeep) left.push("客の印(メモリ)");
  } catch (_) {}
  try {
    var ss = await chrome.storage.session.get(BULK_WIPE_SESSION_KEYS);
    BULK_WIPE_SESSION_KEYS.forEach(function (k) { if (ss && ss[k] != null) left.push(k); });
  } catch (_) {}
  try {
    var ls = await chrome.storage.local.get(BULK_WIPE_LOCAL_KEYS);
    BULK_WIPE_LOCAL_KEYS.forEach(function (k) { if (ls && ls[k] != null) left.push(k); });
  } catch (_) {}
  return left;
}

async function _bulkWipeLeftovers(why, opt) {
  var w = String(why || "wipe").slice(0, 40);
  // ★ 2.8.383: 止めてリセットだけ、開いている回を trigger に関わらず閉じる（個別検索の回も）
  var _closeAll = !!(opt && opt.closeAll);
  _markBulkStopEpoch(w);
  // 裏が起き直した直後は、開いていた回を戻す前に消すと started のまま残る → 戻し終わりを待つ
  try { await _withTimeout(_auditRestoreP, 3000, "audit_restore_wait"); } catch (_) {}
  var _closeIds = [];
  try { if (_bulkPhaseRunId) _closeIds.push(String(_bulkPhaseRunId)); } catch (_) {}
  try {
    if (_auditTracker && _auditTracker.listOpen) {
      var _opens = _auditTracker.listOpen();
      for (var _oi = 0; _oi < _opens.length; _oi++) {
        var _or = _opens[_oi];
        if (!_or || !_or.run_id) continue;
        if (!_closeAll && _or.trigger !== "bulk_manual") continue;
        if (_closeIds.indexOf(String(_or.run_id)) < 0) _closeIds.push(String(_or.run_id));
      }
    }
  } catch (_) {}
  _closeIds.forEach(function (rid) {
    try { _auditStep(rid, "bulk_wipe_leftovers", w); } catch (_) {}
    try { _auditStep(rid, "bulk_end_now", w); } catch (_) {}
  });
  await _bulkClearState(w, true);
  try { await _withTimeout(_publishBulkGrasp(null), 8000, "publish_wipe"); } catch (_) {}
  try { _boxLiveClear("wipe:" + w); } catch (_) {}
  try { await _withTimeout(_boxLiveChain, 3000, "box_live_clear_wait"); } catch (_) {}
  // ★ 2.8.376: 消したあと本当に空かを確かめる。残っていればもう1回消す（待ちの途中の古いループが書き戻した分）
  var left = [];
  try { left = await _bulkLeftoversNow(true); } catch (_) { left = ["確かめ失敗"]; }
  if (left.length) {
    console.warn("[bulk-wipe] 消したあとに残り → もう1回消す: " + left.join(","));
    await _bulkClearState(w + ":again", true);
    try { await chrome.storage.session.remove(["axlx_bulk_grasp", "axlx_box_live"]); } catch (_) {}
    try { left = await _bulkLeftoversNow(true); } catch (_) { left = ["確かめ失敗"]; }
  }
  var _waitN = _fillDoneWaiters.length + _batchCustomerDoneWaiters.length;
  var _verifyText = left.length
    ? ("消したあとも残り: " + left.join(","))
    : ("消したあと空を確かめた（一括の記録・段・客の印・ロック 0）・残りの待ち " + _waitN + " はこのあと解く");
  /**
   * ★ 2.8.283 DB 実測: 止める・引き継ぐ回が finished を送らず abandoned になっていた
   *   → その場で「止めた」として閉じる（stopped＝スタッフが止めた・問題札は付かない）。
   */
  _closeIds.forEach(function (rid) {
    try { _auditStep(rid, "bulk_wipe_verified", _verifyText.slice(0, 120)); } catch (_) {}
    try { _auditFinish(rid, { error: "bulk_ended: " + w, error_kind: "stopped" }); } catch (_) {}
  });
  try { _auditPersistSoon(true); } catch (_) {}
  // 回を閉じてから待ちを解く（古いループは世代の確かめで抜ける）
  try { _abandonAllBulkWaiters(w); } catch (_) {}
  var _final = [];
  try { _final = await _bulkLeftoversNow(); } catch (_) { _final = ["確かめ失敗"]; }
  return { clean: !_final.length, left: _final, closed: _closeIds.length };
}

async function _bulkEndNow(why) {
  await _bulkWipeLeftovers(why || "end_now");
}

/** 止める操作の後始末。動いていなくても前客の残りを消す（2.8.356） */
async function _bulkOnStop(why) {
  try {
    await _bulkWipeLeftovers(why || "on_stop");
  } catch (_) {}
}

/**
 * 前の一括が「動いている」ままの時、新しく始めてよい理由（始めてはいけない＝null）。
 *   force（画面で「終わらせて最初から」を選んだ）／止める指示が出ている／記録が終わっている／段が上限＋1分を過ぎている。
 *   ⚠ 元気に動いている一括を、確かめ無しに奪わない（2か所から二重に始まって客が混ざるのを防ぐ決まりは残す）。
 */
function _bulkTakeoverWhy(force, stopRequested) {
  if (force) return "force";
  if (stopRequested) return "stop_requested";
  var q = _bulkQueue;
  if (!q || q.done) return "queue_done";
  var p = _bulkPhase;
  if (p && p.until && Date.now() > p.until + BULK_PHASE_GRACE_MS) return "phase_over";
  return null;
}

/** 前の一括を終わらせて新しく始める準備: 残りを全部消す・待ちを解く */
async function _bulkTakeOver(why) {
  _batchShouldStop = true;
  await _bulkWipeLeftovers("takeover:" + why);
  // 古い待ち（fill-done／送付完了）は 500ms ごとに停止の合図を見る → 一度気づかせてから、新しい回が合図を下ろす
  await new Promise(function (r) { setTimeout(r, 800); });
  _batchShouldStop = false;
}

/**
 * ★ 2.8.275 竹内さん「ストップボタンを付け、押したらそこでストップしてリセットされるように」:
 * ★ 2.8.356 前客の残り（キュー・ロック・quiet・把握・送付待ち）も必ず消して新規一括できるようにする。
 *   枠の「⏹ 止めてリセット」から呼ばれる。ページの読み直しは画面側（bulk-dl）が返事の後に行う。
 */
/**
 * ★ 2.8.381 竹内さん「止めてリセットおしても条件が残って検索される／入れている条件もリセット」
 *   「リアプロのリセットは押さなくてよい。今入っているお客さんや町の条件たくさんをリセットして空にする」:
 *   リアプロのリセットボタンは押さない。今の入力を止め、拡張が持っているお客さんと条件を空にする。
 */
var STOP_RESET_CUSTOMER_KEYS = ["current_customer_id", "current_customer_name", "current_customer_conditions", "current_conversation_id"];
async function _stopResetHaltPages() {
  var tabs = [];
  try { tabs = await chrome.tabs.query({}); } catch (_) { tabs = []; }
  for (var i = 0; i < (tabs || []).length; i++) {
    var t = tabs[i];
    if (!t || !t.id) continue;
    var u = String(t.url || "");
    if (!/realnetpro\.com|itandibb\.com/.test(u)) continue;
    try { await chrome.tabs.sendMessage(t.id, { type: "axlx-force-fill-clear", reason: "stop_reset", customerId: null }); } catch (_) {}
    try { await chrome.tabs.sendMessage(t.id, { type: "axlx-pipeline-clear", reason: "wipe:stop_reset", customerId: null }); } catch (_) {}
    try { await chrome.tabs.sendMessage(t.id, { type: "axlx-local-bulk-wipe", why: "stop_reset" }); } catch (_) {}
  }
}
async function _stopResetClearEntered(runId) {
  try { await chrome.storage.local.remove(STOP_RESET_CUSTOMER_KEYS); } catch (_) {}
  try { chrome.runtime.sendMessage({ type: "axlx-stop-reset-clear-customer" }, function () { void chrome.runtime.lastError; }); } catch (_) {}
  var left = [];
  try {
    var st = await chrome.storage.local.get(STOP_RESET_CUSTOMER_KEYS);
    STOP_RESET_CUSTOMER_KEYS.forEach(function (k) { if (st && st[k] != null && st[k] !== "") left.push(k); });
  } catch (_) { left = ["確かめ失敗"]; }
  try {
    if (runId) _auditStep(runId, "stop_reset_form", left.length ? ("止めてリセット→条件が空ではない " + left.join(",")) : "止めてリセット→入力を止め、入れていたお客さんと条件を空にした");
  } catch (_) {}
  return { empty: !left.length, left: left };
}
async function _bulkResetAll(why) {
  var w = String(why || "user_reset").slice(0, 40);
  _batchShouldStop = true;
  try { await chrome.storage.local.set({ batchStopRequested: true }); } catch (_) {}
  var _runBefore = null;
  try { _runBefore = _bulkPhaseRunId || null; } catch (_) { _runBefore = null; }
  try { await _stopResetHaltPages(); } catch (_) {}
  // 先に一括を止めて回を閉じる。個別検索の回も stopped で閉じる
  var _rep = await _bulkWipeLeftovers(w, { closeAll: true });
  var _form = null;
  try { _form = await _stopResetClearEntered(_runBefore); } catch (e) { _form = { empty: false, left: ["exception"] }; }
  try {
    chrome.tabs.query({}, function (tabs) {
      (tabs || []).forEach(function (t) {
        if (!t || !t.id) return;
        var u = String(t.url || "");
        if (!/realnetpro\.com|itandibb\.com/.test(u)) return;
        try {
          chrome.tabs.sendMessage(t.id, { type: "axlx-pipeline-clear", reason: "wipe:" + w, customerId: null }, function () { void chrome.runtime.lastError; });
        } catch (_) {}
        try {
          chrome.tabs.sendMessage(t.id, { type: "axlx-local-bulk-wipe", why: w }, function () { void chrome.runtime.lastError; });
        } catch (_) {}
      });
    });
  } catch (_) {}
  // 古い待ちは 500ms ごとに停止の合図を見る → 一度気づかせてから下ろす
  await new Promise(function (r) { setTimeout(r, 1200); });
  /**
   * ★ 2.8.376: 合図を下ろす前にもう一度「空か」を見る。待ちの途中にいた古いループがこの1.2秒で書き戻した分も消す。
   *   止めた時刻（axlx_bulk_stop_epoch）は残すので、合図を下ろしても止めた一括の再開・書き戻しは通らない。
   */
  try {
    var _left2 = await _bulkLeftoversNow();
    if (_left2.length) {
      console.warn("[reset-all] 合図を下ろす前に残り → 消す: " + _left2.join(","));
      await _bulkClearState(w + ":late");
      _left2 = await _bulkLeftoversNow();
    }
    try { _form = await _stopResetClearEntered(null); } catch (_) {}
    var _condLeft = (_form && !_form.empty) ? ["入れていた条件"] : [];
    _rep = { clean: !_left2.length && !_condLeft.length, left: _left2.concat(_condLeft), closed: _rep ? _rep.closed : 0, formEmpty: !!(_form && _form.empty) };
  } catch (_) {}
  _batchShouldStop = false;
  try { await chrome.storage.local.set({ batchStopRequested: false }); } catch (_) {}
  try { await chrome.storage.local.set({ axlx_reset_report: { at: Date.now(), why: w, clean: !!(_rep && _rep.clean), left: (_rep && _rep.left) || [], closed: (_rep && _rep.closed) || 0 } }); } catch (_) {}
  // ★ 2.8.383: 押したことを毎回 search_audits に残す（回が開いていなくても）
  try { await _recordStopResetPress(w, _rep); } catch (_) {}
  return _rep;
}

/**
 * ★ 2.8.383: 止めてリセットを押した記録。
 *   回が無くても1行残す。中身は押した時刻・画面・消した物・残った物・閉じた回の数。
 *   名前と条件の中身は入れない。
 *   ⚠ 表の trigger の CHECK と受け口の名簿に reset はまだ無い。列に reset を書くと行ごと落ちるので、
 *     受け口が落とす前提で trigger は reset と送り、見分けは error=stop_reset と段 stop_reset_press で付ける。
 *     CHECK に reset を足すのは竹内さんの OK のあと。
 */
async function _recordStopResetPress(why, rep) {
  var A = self.AxlxSearchAudit;
  if (!A || typeof A.post !== "function" || typeof A.newRunId !== "function") return;
  var at = Date.now();
  var screen = "unknown";
  try {
    var tabs = await chrome.tabs.query({});
    for (var i = 0; i < (tabs || []).length; i++) {
      var u = String((tabs[i] && tabs[i].url) || "");
      if (/realnetpro\.com/.test(u)) { screen = "realpro"; break; }
      if (/itandibb\.com/.test(u)) { screen = "itandi"; break; }
    }
  } catch (_) {}
  var left = (rep && Array.isArray(rep.left)) ? rep.left.map(function (x) { return String(x).slice(0, 40); }).slice(0, 8) : [];
  var closed = (rep && rep.closed) || 0;
  var clean = !!(rep && rep.clean);
  var cleared = ["current_customer", "current_customer_conditions", "bulk_leftovers"];
  var detail = ("at=" + at + " screen=" + screen + " why=" + String(why || "").slice(0, 20)
    + " closed=" + closed + " clean=" + (clean ? "1" : "0")
    + " left=" + (left.length ? left.join(",") : "none")
    + " cleared=" + cleared.join(",")).slice(0, 180);
  var id = A.newRunId(at);
  var site = screen === "itandi" ? "itandi" : (screen === "realpro" ? "realpro" : null);
  var ver = null;
  try { ver = chrome.runtime.getManifest().version; } catch (_) { ver = null; }
  await A.post({
    phase: "finished",
    brain: true,
    run_id: id,
    trigger: "reset",
    site: site,
    error: "stop_reset",
    error_kind: "stopped",
    ext_version: ver,
    steps: [
      { k: "begin", d: "reset", at: at },
      { k: "stop_reset_press", d: detail, at: at },
      { k: "finish", d: "stopped", at: at },
    ],
    filled: { v: 1, stop_reset: { at: at, screen: screen, why: String(why || "").slice(0, 40), cleared: cleared, left: left, closed: closed, clean: clean } },
    result: { sent_count: 0, read_rows: 0, property_count: 0 },
  });
}

function _bulkPhaseSet(phase, maxMs, extra) {
  // ★ 2.8.376: 止めてリセットのあと（動いている一括も記録も無い）に、古いループが段を書き戻さない
  if (!_manualBulkAlive && !_batchLoopAlive && !_bulkQueue) return;
  try {
    var prev = _bulkPhase || {};
    var p = Object.assign({
      index: prev.index, total: prev.total, cid: prev.cid, name: prev.name, nextName: prev.nextName,
    }, extra || {}, {
      phase: String(phase),
      at: Date.now(),
      maxMs: Math.max(1000, Number(maxMs) || 60000),
      gen: _manualBulkGen,
      owner: _manualBulkAlive ? "manual" : (_batchLoopAlive ? "queue" : "other"),
    });
    p.until = p.at + p.maxMs;
    delete p.runId;
    _bulkPhase = p;
    try { chrome.storage.session.set({ axlx_bulk_phase: p }).catch(function () {}); } catch (_) {}
    if (_bulkQueue && !_bulkQueue.done) _bulkQueueSave({});
    var rid = (extra && extra.runId) || _bulkPhaseRunId;
    if (rid) {
      _auditStep(rid, "bulk_phase", (String(phase) + " 上限" + Math.round(p.maxMs / 1000) + "秒 " + (p.index != null ? (p.index + 1) + "/" + (p.total || "?") : "")).slice(0, 80));
      try { if (_auditTracker && _auditTracker.flush) _auditTracker.flush(rid); } catch (_) {}
    }
  } catch (_) {}
}

/** 段が上限＋1分を過ぎているか（入力・送付の最中は数えない） */
function _bulkPhaseStuck(p) {
  if (!p || !p.until) return false;
  if (!BULK_KICKABLE_PHASES[p.phase]) return false;
  return Date.now() - p.until > BULK_PHASE_GRACE_MS;
}

/**
 * ★ 2.8.282 実測 #1640（2026-11-25 13:14〜13:55・v2.8.281・41分止まった）:
 *   段が `autofill`（上限300秒）のまま動かず、**finished も error も付かず started で残った**。
 *   ⚠ なぜ見回りで拾えなかったか: `BULK_KICKABLE_PHASES` に autofill を入れていない（入力の最中を割らないため）。
 *     だが「入力を**まだ始めていない**」autofill は待つ相手がもう居ない＝進めてよい。
 *     20秒ごとの励まし（getPlatformInfo）が裏を生かし続けるので、止まっても誰も気づかない。
 *   → 上限を1分過ぎた autofill で、**ページが fillRunning でない**時だけ「この客をもう一度」回す。
 *     ⚠ 入力が本当に走っている時は触らない（割らない）。
 */
async function _bulkAutofillDeadKick() {
  var p = _bulkPhase;
  if (!_manualBulkAlive || !p || p.phase !== "autofill" || !p.until) return { ok: false, reason: "not_autofill" };
  if (Date.now() - p.until < BULK_PHASE_GRACE_MS) return { ok: false, reason: "within_grace" };
  var q = await _bulkQueueLoad();
  if (!q || q.done) return { ok: false, reason: "no_queue" };
  var cid = String(p.cid || q.cid || "");
  if (!cid) return { ok: false, reason: "no_cid" };
  var site = String(q.site || "realnetpro");
  // 入力を始めているかをページに聞く（始めていれば触らない）
  var probe = null;
  try {
    var tabs = await chrome.tabs.query({});
    var pref = site === "itandi" ? "https://itandibb.com" : "https://www.realnetpro.com";
    var tab = (tabs || []).find(function (t) { return t && t.url && t.url.indexOf(pref) === 0; });
    if (tab && tab.id) probe = site === "itandi" ? await _probeItandiTab(tab.id) : await _probeRealproTab(tab.id);
  } catch (_) { probe = null; }
  if (probe && probe.pong && probe.fillRunning) return { ok: false, reason: "filling" };
  var msg = "条件を入れる段が上限を過ぎて進まない（ページも入力を始めていない・" + Math.round((Date.now() - p.until) / 1000) + "秒超過）→ この客をもう一度";
  try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "autofill_dead_kick", msg.slice(0, 80)); } catch (_) {}
  console.warn("[bulk] " + msg);
  return _bulkKick("autofill_dead", { retrySame: true });
}

/**
 * 止まった一括を「済んだ客の次」から続ける（同じ関数を新しい世代で回す・古いループは世代で抜ける）。
 *   stage=done → 次の客から／pre（まだ入力を始めていない）→ その客から／running → 画面が送付完了を知らせた時だけ次の客から
 * ★ 2.8.370: 0件／タイムアウトのあとは、この客のリセットを押して把握してから次へ。wait_batch_done を済み扱いで飛ばさない。
 */
var _individualTier2Busy = null;
/**
 * ★ 2.8.382: 個別検索の第1希望が終わったあと。
 *   判断は一括と同じ decideRetry。第2希望へ進む時は、次客と同じリセット→読み直し→入れ。
 *   古い一括の列は再開しない（個別の完了で同じ客を第1希望からやり直さない）。
 */
async function _afterIndividualSearchDone(o) {
  var cid = o && o.cid ? String(o.cid) : "";
  if (!cid) return;
  var site = o.site === "itandi" ? "itandi" : "realnetpro";
  var runId = o.runId || null;
  try {
    if (_manualBulkAlive || _batchLoopAlive) {
      if (runId) _auditStep(runId, "tier_decide", "枝=一括の最中→個別では第2希望を始めない");
      return;
    }
    try {
      var stopSt = await chrome.storage.local.get(["batchStopRequested"]);
      if (_batchShouldStop || (stopSt && stopSt.batchStopRequested)) {
        if (runId) _auditStep(runId, "tier_decide", "枝=止めたあと→第2希望へ進まない");
        return;
      }
    } catch (_) {}
    var rankNow = 1;
    try {
      var prog = await _tierProgressOf(cid);
      var last = await _lastSearchDoneOf(cid);
      if ((prog && (Number(prog.rank) === 2 || Number(prog.doneRank) === 2)) || (last && Number(last.tierRank) === 2) || o.pass === "tier2") rankNow = 2;
    } catch (_) { rankNow = o.pass === "tier2" ? 2 : 1; }
    var cust = null;
    try { cust = await _fetchOneCustomerById(cid); } catch (_) { cust = null; }
    var meta = null;
    try { meta = cust && self.AxlxConditionTiers ? self.AxlxConditionTiers.apply(cust, 1) : null; } catch (_) { meta = null; }
    var dec = _tier2DecideFromMeta(meta, o.sentCount, o.searchCount, !!o.countUnknown, rankNow, rankNow === 2);
    if (runId) _auditStep(runId, "tier_decide", _tier2DecideText(dec));
    if (!dec.needTier2) return;
    // ★ 2026-12-28 ■8: AIX（選択）の回は同じ人の第2の段（b_tier2）へ進まない（API の off・失敗でも守る）
    try {
      if (await _readModeNow() === "ai") {
        if (runId) _auditStep(runId, "tier_decide", "選択の回なので第2の段へ進まない（mode=ai）");
        return null;
      }
    } catch (_) {}
    if (_individualTier2Busy && _individualTier2Busy.cid === cid && Date.now() - _individualTier2Busy.at < 20 * 60 * 1000) {
      if (runId) _auditStep(runId, "tier_decide", "枝=tier2 すでに第2希望を始めている");
      return;
    }
    _individualTier2Busy = { cid: cid, at: Date.now() };
    if (runId) _auditStep(runId, "tier_retry", ("個別の第1希望→第2希望へ " + _tier2DecideText(dec)).slice(0, 120));
    return { go: true, customer: cust || { id: cid }, site: site, trigger: o.trigger || "single", dec: dec };
  } catch (e) {
    try { if (runId) _auditStep(runId, "tier_decide", ("枝=判断できず " + String((e && e.message) || e).slice(0, 60)).slice(0, 120)); } catch (_) {}
    return null;
  }
}
/** ★ 2.8.389: 開いている一括の回を、同じ客の新しい個別の回より先に見る */
function _findOpenDoneRun(cid, site) {
  var bulk = null;
  var any = null;
  try {
    var opens = _auditTracker && _auditTracker.listOpen ? _auditTracker.listOpen() : [];
    for (var i = 0; i < opens.length; i++) {
      var r = opens[i];
      if (!r || r.finished) continue;
      if (cid != null && String(r.property_customer_id || "") !== String(cid)) continue;
      if (site && r.site && r.site !== site && !(site === "realpro" && r.site === "realnetpro") && !(site === "realnetpro" && r.site === "realpro")) continue;
      if (!any || Number(r.started_at || 0) > Number(any.started_at || 0)) any = r;
      if (r.trigger === "bulk_manual" && (!bulk || Number(r.started_at || 0) > Number(bulk.started_at || 0))) bulk = r;
    }
  } catch (_) { bulk = null; any = null; }
  return bulk || any;
}
/** ★ 2.8.389: 第2希望の入れを始めたら、いま＝第2希望、つぎ＝次のお客さん */
async function _publishTier2StartGrasp(cid, customer, runId, doneCount) {
  try {
    var st = await chrome.storage.session.get("axlx_bulk_grasp");
    var g = st && st.axlx_bulk_grasp;
    var name = customer && (customer.customer_name || customer.name) ? String(customer.customer_name || customer.name) : "";
    if (!g || !(Number(g.total) > 0)) {
      g = { total: 1, index: 1, currentName: name, currentId: String(cid || ""), nextName: "", nextId: "", names: name ? [name] : [] };
    }
    g.currentId = String(cid || g.currentId || "");
    if (name) g.currentName = name;
    g.tierLabel = "第2希望";
    g.nextIsTier2 = false;
    g.doneTier = "第1希望";
    if (doneCount != null && isFinite(Number(doneCount))) g.doneCount = Math.max(0, Math.floor(Number(doneCount)));
    g.lastDone = "第1希望が完了";
    g.nextMove = "第2希望の条件をAPIから読み直して入れる";
    g.waitingFor = "第2希望で検索し直し";
    g.currentAction = "条件を入れている最中";
    await _publishBulkGrasp(g);
    try { if (runId) _auditStep(runId, "handoff_next_grasp", ("つぎ=次のお客さん いま=" + String(g.currentName || "-").slice(0, 16) + " 第2希望を入れ開始").slice(0, 120)); } catch (_) {}
  } catch (_) {}
}
async function _continueIndividualTier2(customer, site, trigger, dec) {
  var cid = customer && customer.id != null ? String(customer.id) : "";
  if (!cid) { _individualTier2Busy = null; return; }
  var siteKey = site === "itandi" ? "itandi" : "realnetpro";
  try {
  if (siteKey === "realnetpro") {
    var resetOk = false;
    var stillResults = true;
    for (var i = 0; i < 90; i++) {
      try { resetOk = await _thisCidResetOk(cid); } catch (_) { resetOk = false; }
      try { stillResults = await _realproResultsStillOnPage(); } catch (_) { stillResults = true; }
      if (resetOk || !stillResults) break;
      try {
        var stHalt = await chrome.storage.local.get(["batchStopRequested"]);
        if (_batchShouldStop || (stHalt && stHalt.batchStopRequested)) { _individualTier2Busy = null; return; }
      } catch (_) {}
      await new Promise(function (r) { setTimeout(r, 2000); });
    }
    if (!resetOk && stillResults) {
      try {
        var rr = await _resetBeforeFill(customer, null);
        if (rr && (rr.stop || (!rr.ok && !rr.skipped))) { _individualTier2Busy = null; return; }
      } catch (_) { _individualTier2Busy = null; return; }
    }
  }
  var fresh = customer;
  try { fresh = await _refreshCustomerBeforeSearch(customer, siteKey); } catch (_) { fresh = customer; }
  var raw = fresh || customer;
  var applied = raw;
  try {
    if (self.AxlxConditionTiers) {
      var t2 = self.AxlxConditionTiers.apply(raw, 2);
      applied = (t2 && t2.customer) || raw;
    }
  } catch (_) { applied = raw; }
  try { _stampTierProgress(cid, 2, 1); } catch (_) {}
  var audit = await _auditBegin({
    site: siteKey, customer_id: cid, customer: applied, trigger: trigger === "aix_customer" ? "aix_customer" : "single",
    is_wide: !!applied.is_wide, area_mode: applied.area_mode || null, pass: "tier2",
  });
  try { if (audit) _auditStep(audit.runId, "tier_retry", ("個別の第2希望 " + _tier2DecideText(dec)).slice(0, 120)); } catch (_) {}
  try { if (audit) _auditStep(audit.runId, "tier_decide", _tier2DecideText(dec)); } catch (_) {}
  try { await _publishTier2StartGrasp(cid, applied, audit && audit.runId, dec && dec.count); } catch (_) {}
  var fillDone = (siteKey === "realnetpro" || siteKey === "itandi")
    ? _createFillDoneWaiter(siteKey, cid, _fillDoneTimeoutMs(siteKey))
    : null;
  var conds = await _batchAutofill(applied, siteKey, !!applied.is_wide, { tierRank: 2 }, audit);
  if (!fillDone) { _individualTier2Busy = null; return; }
  var n = await _scrapeAndSendRealpro(
    fillDone, cid, applied.customer_name || null, conds || {},
    siteKey === "itandi" ? "itandi" : "リアプロ", false,
    audit ? audit.runId : null, null
  );
  try { _stampLastSearchDone(cid, n, 2); } catch (_) {}
  try { _stampTierProgress(cid, 2, 2); } catch (_) {}
  try { if (audit) _auditStep(audit.runId, "tier2_done", "個別の第2希望が終わった"); } catch (_) {}
  try { await _publishHandoffNextGrasp(cid, audit && audit.runId, isFinite(Number(n)) ? Number(n) : null); } catch (_) {}
  try { if (audit) _auditFinish(audit.runId, {}); } catch (_) {}
  } catch (e) {
    console.warn("[individual-tier2] 第2希望で止まった:", e && e.message);
  } finally {
    _individualTier2Busy = null;
  }
}

async function _bulkKick(why, opt) {
  var o = opt || {};
  try {
    var _stopKick0 = await chrome.storage.local.get("batchStopRequested");
    if (_batchShouldStop || (_stopKick0 && _stopKick0.batchStopRequested)) return { ok: false, reason: "stopped" };
  } catch (_) {}
  if (_bulkKickBusy) return { ok: false, reason: "kick_busy" };
  // ★ 2.8.364: 同じ客のやり直しは recent_kick で落とさない（API失敗直後の3.5秒再試行を通す）
  if (Date.now() - _bulkKickAt < 20000 && !(o.retrySame && String(why || "") === "stuck_retry_same")) {
    return { ok: false, reason: "recent_kick" };
  }
  _bulkKickBusy = true;
  try {
  var q = await _bulkQueueLoad();
  if (!q || q.done || !Array.isArray(q.ids) || !q.ids.length) return { ok: false, reason: "no_queue" };
  var idx = Number(q.index) || 0;
  var start;
  var _needResetThenNext = false;
  var _isRpKick = String(q.site || "realnetpro") !== "itandi";
  try {
    var _stKick = await chrome.storage.session.get(["axlx_bulk_phase", "axlx_bulk_grasp", "axlx_last_ps_reset", "axlx_customer_done"]);
    if (!_bulkPhase && _stKick && _stKick.axlx_bulk_phase) _bulkPhase = _stKick.axlx_bulk_phase;
    if (!self._axlxLastPsReset && _stKick && _stKick.axlx_last_ps_reset) self._axlxLastPsReset = _stKick.axlx_last_ps_reset;
    if (!self._axlxCustomerDone && _stKick && _stKick.axlx_customer_done) self._axlxCustomerDone = _stKick.axlx_customer_done;
    var _gKick = _stKick && _stKick.axlx_bulk_grasp;
  } catch (_) { var _gKick = null; }
  var _resetOkThis = _isRpKick ? await _thisCidResetOk(q.cid) : true;
  var _custDoneThis = _isRpKick ? await _thisCidCustomerDone(q.cid) : false;
  var _finPlan = { searched: false, finished: false, needTier2: false, count: null, tierRank: 1 };
  try { if (q.cid) _finPlan = await _bulkFinishedPlan(q.cid); } catch (_) { _finPlan = { searched: false, finished: false, needTier2: false, count: null, tierRank: 1 }; }
  var _sendOpenKick = false;
  try { if (!_finPlan.finished && q.cid) _sendOpenKick = await _bulkSameCidSearchOpen(q.cid); } catch (_) { _sendOpenKick = false; }
  var _phKick = _bulkPhase && _bulkPhase.phase;
  // wait_batch_done は送付中も含む。0件／客完了の把握、または完了合図の印がある時だけ「仕事終わり」と見る
  var _customerWorkDone = !!(_phKick && /^(post_send_clear|release_lock)$/.test(String(_phKick)))
    || _graspWantsResetNow(_gKick)
    || _custDoneThis
    || !!_finPlan.finished;
  /**
   * ★ 2.8.282: retrySame＝いまの客の入力をまだ始めていなかった（autofill の段で死んだ）時は**同じ客**をやり直す。
   *   送付まで進んだ客を二重に送らないため、呼ぶ側が「その客はまだ何も送っていない」と確かめた時だけ使う。
   * ★ 2.8.373: 検索が済んだ客は stage=pre でも第1希望からやり直さない。件数が足りれば次客。足りなければ第2希望。
   */
  if (_finPlan.finished && !_finPlan.needTier2) {
    if (_isRpKick && q.cid && !_resetOkThis) {
      start = idx;
      _needResetThenNext = true;
    } else start = idx + 1;
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_advance_finished", ("済んだ客→次へ cid=" + String(q.cid || "").slice(0, 8) + " 件数=" + (_finPlan.count == null ? "?" : _finPlan.count)).slice(0, 80)); } catch (_) {}
  }
  else if (_finPlan.finished && _finPlan.needTier2) {
    start = idx;
    if (_isRpKick && q.cid && !_resetOkThis) _needResetThenNext = true;
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "tier_decide", _tier2DecideText(_finPlan.tierDecide)); } catch (_) {}
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_advance_finished", ("第1希望済・件数少→第2希望 cid=" + String(q.cid || "").slice(0, 8)).slice(0, 80)); } catch (_) {}
  }
  else if (_finPlan.searched && !_finPlan.finished) {
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_hold_running", ("検索済・送付かリセット待ち→入れ直さない cid=" + String(q.cid || "").slice(0, 8)).slice(0, 80)); } catch (_) {}
    return { ok: false, reason: "search_done_wait", stage: q.stage, cid: q.cid || null };
  }
  else if (_sendOpenKick) {
    // ★ 2.8.375: 印が無くても、送付の印が残る同じ客は入れ直さない
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_hold_running", ("検索後の送付中→入れ直さない cid=" + String(q.cid).slice(0, 8)).slice(0, 80)); } catch (_) {}
    return { ok: false, reason: "search_done_wait", stage: q.stage, cid: q.cid || null };
  }
  else if (o.retrySame) start = idx;
  else if (q.stage === "pre") start = idx;
  else if (_isRpKick && q.cid && !_resetOkThis && (q.stage === "done" || _customerWorkDone)) {
    /**
     * ★ 2.8.370 竹内さん「件数少ない場合はタイムアウトで対応」「タイムアウトでリセット押した場合もちゃんとリセット押したということを把握」:
     *   本番 #1752: 取得タイムアウト→0件把握のあと kick が wait_batch_done を済みと見て startIndex 5。reset_press は残っていない。
     *   客の仕事が終わっている（0件合図・送付後リセット中・把握がリセット）のにリセット未確認なら、先にリセットしてから次へ。
     */
    start = idx;
    _needResetThenNext = true;
  }
  else if (q.stage === "done") start = idx + 1;
  else if (o.doneCid && q.cid && String(o.doneCid) === String(q.cid)) {
    /**
     * ★ 2.8.369: 検索・取得の途中は同じ客。doneCid は画面見張りも付けるので、それだけでは済みにしない。
     * ★ 2.8.370: この客のリセットが空確認済みなら次へ。未確認で客完了の把握がある時は上の枝でリセットする。
     */
    if (_resetOkThis) start = idx + 1;
    else {
      start = idx;
      try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_hold_running", ("0件・一覧の途中→同じ客を続ける cid=" + String(q.cid).slice(0, 8)).slice(0, 80)); } catch (_) {}
    }
  }
  // 送付後の外し・ロック解除の段＝その客の送付は済んでいる。リセット未確認なら飛ばさない
  else if (_bulkPhase && (_bulkPhase.phase === "post_send_clear" || _bulkPhase.phase === "release_lock") && q.cid && _bulkPhase.cid && String(_bulkPhase.cid) === String(q.cid)) {
    if (_isRpKick && !_resetOkThis) { start = idx; _needResetThenNext = true; }
    else start = idx + 1;
  }
  else if (q.stage === "running" && q.cid && !_finPlan.searched && !_sendOpenKick) {
    /**
     * ★ 2.8.376 本番 #1772: 監査は始まったが検索前（API読み直し）で止まり、再開は running を送付中と見て待ち続けた。
     *   まだ検索していない客は、送付完了を待たず同じ客の読み直しからやり直す。
     */
    start = idx;
    o.retrySame = true;
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_retry_before_search", ("検索前で止まっていた→同じ客のAPI読み直しからやり直す cid=" + String(q.cid).slice(0, 8)).slice(0, 80)); } catch (_) {}
  }
  else return { ok: false, reason: "running_not_done", stage: q.stage, cid: q.cid || null };

  if (_needResetThenNext && q.cid) {
    _bulkKickAt = Date.now();
    try { _announceResetGrasp("post_send_clear"); } catch (_) {}
    // 裏が起き直した直後でも段を残す（押した把握の門が wait_batch_done のまま閉じない）
    try { _bulkPhaseSet("post_send_clear", 330000, { cid: String(q.cid) }); } catch (_) {}
    var _ridKick = _bulkPhaseRunId || _auditOpenRunId(String(q.cid), "realpro");
    try { if (_ridKick) _auditStep(_ridKick, "kick_reset_then_next", ("タイムアウト・0件のあとリセット未確認→先にリセット cid=" + String(q.cid).slice(0, 8)).slice(0, 80)); } catch (_) {}
    var _rrKick = null;
    try { _rrKick = await _postSendClearOrReset(String(q.cid), _ridKick); } catch (_) { _rrKick = { ok: false, why: "kick_reset_exception" }; }
    _stampLastPsReset(q.cid, _rrKick);
    if (!(_rrKick && _rrKick.ok)) {
      _bulkQueueSave({ stage: "running" });
      try { if (_ridKick) _auditStep(_ridKick, "kick_reset_then_next", ("リセット未完了→次客へ進まない " + String((_rrKick && (_rrKick.why || _rrKick.skipped)) || "")).slice(0, 80)); } catch (_) {}
      return { ok: false, reason: "reset_not_done", startIndex: idx };
    }
    start = (_finPlan.finished && _finPlan.needTier2) ? idx : (idx + 1);
    _resetOkThis = true;
  }

  /**
   * ★ 2.8.283: まだ片付いていない客を飛ばさない（番号だけで進めると1人目→3人目になる）。
   * ★ 2.8.286: handledCids が無い古いキューは sentCids を「片付いた客」として同じ上限を掛ける（旧データの番号だけを信じない）。
   */
  var _startRaw = start;
  var _hk = Array.isArray(q.handledCids) ? q.handledCids.slice() : (Array.isArray(q.sentCids) ? q.sentCids.map(function (x) { return String(x); }) : []);
  /** いまの客を「済み」と見て進める経路（done／doneCid 一致／送付後の外し）は、その客を片付いた扱いにしてから上限を見る（送付済みの客をやり直して二重送付しない） */
  if (start > idx && q.cid && _hk.indexOf(String(q.cid)) < 0) _hk.push(String(q.cid));
  var _clamped = _bulkClampStart(q.ids, _hk, start);
  // retrySame は「この客はまだ送っていないので同じ客」。前の客が記録に無くても、この客より前へ戻さない
  if (o.retrySame && _clamped < idx) _clamped = idx;
  start = _clamped;
  if (!Array.isArray(q.handledCids) || start > idx) _bulkQueueSave({ handledCids: _hk.slice(-200) });
  if (start !== _startRaw) {
    try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "kick_clamp", ("続ける位置 " + (_startRaw + 1) + "人目→" + (start + 1) + "人目に戻した（未処理の客を飛ばさない）").slice(0, 80)); } catch (_) {}
  }
  _bulkKickAt = Date.now();
  var msg = "一括が止まっていた（" + why + "・段=" + ((_bulkPhase && _bulkPhase.phase) || q.stage) + "）→ " + (start + 1) + "人目から続ける";
  console.warn("[bulk] " + msg);
  try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "bulk_kick", msg.slice(0, 80)); } catch (_) {}
  if (start >= q.ids.length) {
    if (_isRpKick && q.cid && !_resetOkThis) {
      try { _announceResetGrasp("post_send_clear"); } catch (_) {}
      try { _bulkPhaseSet("post_send_clear", 330000, { cid: String(q.cid) }); } catch (_) {}
      var _ridLast = _bulkPhaseRunId || _auditOpenRunId(String(q.cid), "realpro");
      var _rrLast = null;
      try { _rrLast = await _postSendClearOrReset(String(q.cid), _ridLast); } catch (_) { _rrLast = { ok: false }; }
      _stampLastPsReset(q.cid, _rrLast);
      if (!(_rrLast && _rrLast.ok)) {
        _bulkQueueSave({ stage: "running" });
        return { ok: false, reason: "reset_not_done", startIndex: idx };
      }
    }
    _bulkQueueSave({ done: true, why: "kick_end" });
    try { _auditCloseLostBulkRuns("kick_end:" + String(why || ""), q.site); } catch (_) {}
    _manualBulkGen++;
    _manualBulkAlive = false;
    _bulkPhase = null;
    _quietClear(null, "kick_end");
    try { await _withTimeout(_publishBulkGrasp(null), 8000, "publish_kick_end"); } catch (_) {}
    return { ok: true, ended: true };
  }
  // ★ 2.8.370: 同じ客を続ける時は stage を done にしない（done だと次の kick が次客へ飛ばす）
  if (start === idx) _bulkQueueSave({ stage: "running" });
  else if (q.stage !== "done") _bulkQueueSave({ stage: "done" });
  _manualBulkRun({ site: q.site, ids: q.ids, isWide: q.isWide, startIndex: start, resume: true, why: why });
  return { ok: true, startIndex: start, total: q.ids.length };
  } finally {
    _bulkKickBusy = false;
  }
}

/**
 * ★ 2.8.265: 一括が動いている間は 20秒ごとに拡張の API を呼んで裏（service worker）を止めさせない。
 *   旧は「次のお客様まで」の間（8〜95秒）・休憩（最大3分）に出来事が無く、Chrome が裏を止めるとループごと消えていた。
 *   同じ見回りで「段が上限を過ぎて動かない」を見つけたら次へ進める。
 */
try {
  setInterval(function () {
    try {
      if (!(_manualBulkAlive || _batchLoopAlive)) return;
      try { chrome.runtime.getPlatformInfo(function () { void chrome.runtime.lastError; }); } catch (_) {}
      if (_manualBulkAlive && _bulkQueue && !_bulkQueue.done) _bulkQueueSave({});
      var p = _bulkPhase;
      if (_manualBulkAlive && p && p.owner === "manual" && _bulkPhaseStuck(p)) {
        _bulkKick("stuck:" + p.phase).catch(function () {});
      }
      // ★ 2.8.282: 入力を始めていない autofill は起こす（実測 #1640 の41分を塞ぐ・入力中は割らない）
      if (_manualBulkAlive && p && p.owner === "manual" && p.phase === "autofill") _bulkAutofillDeadKick().catch(function () {});
    } catch (_) {}
  }, 20000);
} catch (_) {}

/**
 * ★ 2.8.265: 裏が止められて立ち上がり直した時、一括の続きがあれば続ける。
 *   入力・送付の最中（running）に止められた時は、画面の送付完了の知らせ（batch-done／axlx-bulk-kick）を待ってから次の客へ。
 */
try {
  setTimeout(function () {
    (async function () {
      try {
        if (_manualBulkAlive || _batchLoopAlive) return;
        var q = await _bulkQueueLoad();
        if (!q || q.done) return;
        if (!q.beatAt || Date.now() - q.beatAt > 20 * 60000) {
          _bulkQueueSave({ done: true, why: "stale_on_start" });
          try { await _auditRestoreP; _auditCloseLostBulkRuns("stale_on_start", q.site); } catch (_) {}
          return;
        }
        /** ★ 2.8.373: 検索とリセットが済んだ客は、入力中扱いで待たず次へ（同じ客のやり直しを止める） */
        var _searchedSw = false;
        try {
          if (q.cid) {
            var _finSw = await _bulkFinishedPlan(q.cid);
            if (_finSw.finished) {
              await _bulkKick("sw_restart");
              return;
            }
            _searchedSw = !!_finSw.searched;
            if (!_searchedSw) {
              try { _searchedSw = await _bulkSameCidSearchOpen(String(q.cid)); } catch (_) { _searchedSw = false; }
            }
            if (_searchedSw) {
              console.warn("[bulk] 裏が立ち上がり直した（検索済み・送付かリセット待ち）→ 第1希望から入れ直さない");
              _bulkQueueSave({ stage: "running" });
              try {
                var _evSw = await _bulkSearchedEvidence(String(q.cid), 0);
                var _ridSw = _auditOpenRunId(String(q.cid), q.site || "realpro");
                if (_ridSw) _auditStep(_ridSw, "sw_restart_keep_list", "裏が起き直した→検索済み（" + (_evSw || (_finSw.searched ? "search_done" : "send_open")) + "）→並べ替えの次の物件取得を続ける・入力前リセットからやり直さない");
              } catch (_) {}
            }
          }
        } catch (_) {}
        if ((q.stage === "running" || _searchedSw) && !_searchedSw) {
          // ★ 2.8.376: 検索前（API読み直し）で裏が落ちた回は、送付完了を待たず同じ客から続ける
          console.warn("[bulk] 裏が立ち上がり直した（検索前）→ 同じ客のAPI読み直しから続ける");
          await _bulkKick("sw_restart_before_search", { retrySame: true });
          return;
        }
        if (q.stage === "running" || _searchedSw) {
          console.warn("[bulk] 裏が立ち上がり直した（" + (Number(q.index) + 1) + "人目の入力・送付中）→ 画面の送付完了を待って続ける（90秒反応なければ自動確認）");
          var _swWdRun = function (_swTry) {
            (async function () {
              try {
                if (_manualBulkAlive || _batchLoopAlive) return;
                var q2 = await _bulkQueueLoad();
                if (!q2 || q2.done || q2.stage !== "running") return;
                if (Date.now() - (Number(q2.beatAt) || 0) < 90000) {
                  if (_swTry < 40) setTimeout(function () { _swWdRun(_swTry + 1); }, 30000);
                  return;
                }
                /**
                 * ★ 2.8.315 実測 #1659→#1661（2026-11-27）: 入力（fillRunning）は終わっていても、検索後の
                 *   「並べ替え→一覧→PDF」は画面側（bulk-dl）が続けている。旧はそこを見ず「放置」と決めて
                 *   次客を始め、並べ替えが終わった5秒後に次客の「リセット」が前客の物件取得を割った
                 *   （次客は前客の鍵で最大10分待ち → 条件が入らない）。
                 *   → 前客の一連の鍵（axlx_pipeline_job）か検索後の印（axlx_pending_auto_send）が生きている間は
                 *     次へ進めず、60秒ごとに見直す（鍵は無進捗12分・開始30分で切れるので永久には待たない）。
                 */
                try {
                  var _wdLk = await chrome.storage.local.get("axlx_pipeline_job");
                  var _wdJob = _wdLk && _wdLk.axlx_pipeline_job;
                  var _wdSs = await chrome.storage.session.get("axlx_pending_auto_send");
                  var _wdPa = _wdSs && _wdSs.axlx_pending_auto_send;
                  var _wdCid = String(q2.cid || "");
                  var _wdJobLive = !!(_wdJob && String(_wdJob.customerId || "") === _wdCid && _pipelineJobLive(_wdJob));
                  var _wdPaLive = !!(_wdPa && String(_wdPa.customerId || "") === _wdCid && Date.now() - Number(_wdPa.ts || 0) < 10 * 60 * 1000);
                  var _wdOpen = false;
                  try { _wdOpen = _wdCid ? await _bulkSameCidSearchOpen(_wdCid) : false; } catch (_) { _wdOpen = false; }
                  if ((_wdJobLive || _wdPaLive || _wdOpen) && _swTry < 40) {
                    console.warn("[bulk] SW再起動後の見張り: 前客は検索後の一覧・PDFの途中（鍵=" + _wdJobLive + " 印=" + _wdPaLive + " 送付中=" + _wdOpen + "）→ 次へ進めず待つ " + (_swTry + 1));
                    /** ★ 2.8.379: 本番では起き直しから次の客まで8〜19分空いていた。どの印で待っているかを回に残す（1回目と5回ごと） */
                    if (_swTry === 0 || _swTry % 5 === 4) {
                      try {
                        var _wdRid = _auditOpenRunId(_wdCid, String(q2.site || "") === "itandi" ? "itandi" : "realpro");
                        var _wdJobLast = _wdJob ? Math.max(Number(_wdJob.startedAt || 0), Number(_wdJob.touchedAt || 0)) : 0;
                        var _wdJobAge = _wdJobLast ? ((Date.now() - _wdJobLast) / 60000).toFixed(1) + "分前" : "?";
                        if (_wdRid) _auditStep(_wdRid, "sw_wd_wait", ("起き直し後の見張り " + (_swTry + 1) + "回目: 鍵=" + (_wdJobLive ? "生(進み" + _wdJobAge + ")" : "無") + " 送付の印=" + (_wdPaLive ? "生" : "無") + " 送付中=" + (_wdOpen ? "生" : "無") + " → 次へ進めず60秒待つ").slice(0, 160));
                      } catch (_) {}
                    }
                    // beatAt は更新しない（更新すると次の見直しが「まだ新しい」で抜けて見張りが消える）
                    var _swWdGapMs = 60000;
                    setTimeout(function () { _swWdRun(_swTry + 1); }, _swWdGapMs);
                    return;
                  }
                } catch (_) {}
                // 画面タブが生きているか／実はもう終わっていないか確認し、止まったままなら次へ進める
                var tabsR = await chrome.tabs.query({ url: ["https://www.realnetpro.com/main.php*", "https://realnetpro.com/main.php*", "https://itandibb.com/*"] });
                var aliveFilling = false;
                for (var ti = 0; ti < (tabsR || []).length; ti++) {
                  var tb = tabsR[ti];
                  if (!tb || !tb.id) continue;
                  var isIt = /^https:\/\/itandibb\.com/.test(String(tb.url || ""));
                  var pr = isIt ? await _probeItandiTab(tb.id) : await _probeRealproTab(tb.id);
                  if (pr && pr.fillRunning) { aliveFilling = true; break; }
                }
                if (!aliveFilling && q2.cid) {
                  console.warn("[bulk] SW再起動後の見張り: 入力中ではなく放置状態 → batch_done_sw_watchdog で再開");
                  await _bulkKick("batch_done_sw_watchdog", { doneCid: String(q2.cid) });
                }
              } catch (_) {}
            })();
          };
          setTimeout(function () { _swWdRun(0); }, 90000);
          return;
        }
        await _bulkKick("sw_restart");
      } catch (e) { console.warn("[bulk] 再開の確かめ失敗", e && e.message); }
    })();
  }, 3000);
} catch (_) {}

// ★ 2.8.386: 客完了の直後、ページが「つぎは第2希望か」を裏に聞く
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || msg.type !== "axlx-handoff-next-grasp") return false;
  (async function () {
    try {
      var cidAsk = msg.customerId != null ? String(msg.customerId) : "";
      var ridAsk = _auditOpenRunId(cidAsk, "realpro") || _bulkPhaseRunId || null;
      var planAsk = await _publishHandoffNextGrasp(cidAsk, ridAsk, msg.sentCount != null ? msg.sentCount : null);
      sendResponse({ ok: true, nextIsTier2: !!(planAsk && planAsk.needTier2 && Number(planAsk.tierRank) !== 2) });
    } catch (eAsk) {
      try { sendResponse({ ok: false, error: String((eAsk && eAsk.message) || eAsk).slice(0, 80) }); } catch (_) {}
    }
  })();
  return true;
});

// 画面（bulk-dl の送付後の見張り）からの問い合わせ: いまどの段か／止まっていたら進める
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || (msg.type !== "axlx-bulk-status" && msg.type !== "axlx-bulk-kick")) return false;
  (async function () {
    try {
      var q = await _bulkQueueLoad();
      var p = _bulkPhase;
      // ★ 2.8.385: 裏が起き直すと段の記憶が空。session の段を見ないと、リセット中でも見張りがまた起こす
      if (!p) {
        try {
          var _stPh = await chrome.storage.session.get("axlx_bulk_phase");
          p = _stPh && _stPh.axlx_bulk_phase;
          if (p) _bulkPhase = p;
        } catch (_) { p = _bulkPhase; }
      }
      if (msg.type === "axlx-bulk-status") {
        sendResponse({
          ok: true,
          alive: !!_manualBulkAlive,
          queue: q ? { done: !!q.done, index: q.index, total: Array.isArray(q.ids) ? q.ids.length : 0, cid: q.cid || null, stage: q.stage || null, beatAt: q.beatAt || 0 } : null,
          phase: p ? { phase: p.phase, ja: BULK_PHASE_JA[p.phase] || p.phase, at: p.at, until: p.until, cid: p.cid || null, index: p.index, total: p.total, nextName: p.nextName || "" } : null,
          stuck: !!(p && _bulkPhaseStuck(p)),
          now: Date.now(),
        });
        return;
      }
      // axlx-bulk-kick
      var doneCid = msg.cid != null ? String(msg.cid) : null;
      if (_manualBulkAlive && p && !_bulkPhaseStuck(p)) {
        // 送付完了を待っている段で、その客の完了を画面が知らせ済み → 合図が届いていない。番号が合う待ちだけ解く
        if (p.phase === "wait_batch_done" && doneCid && p.cid && String(p.cid) === doneCid) {
          var hasWaiter = _batchCustomerDoneWaiters.some(function (w) { return w.customerId && String(w.customerId) === doneCid; });
          if (hasWaiter) {
            console.warn("[bulk] 画面は送付完了済み・裏はまだ待っていた → 待ちを解く cid=" + doneCid);
            try { if (_bulkPhaseRunId) _auditStep(_bulkPhaseRunId, "bulk_done_resend", "画面の送付完了が裏に届いていなかった→待ちを解いた"); } catch (_) {}
            _notifyBatchCustomerDone(doneCid, msg.propertyCount != null ? msg.propertyCount : null, null, "realnetpro", false);
            sendResponse({ ok: true, resent: true });
            return;
          }
        }
        /**
         * ★ 2.8.362: 空確認後→次客APIの kick は why=api_handoff 一本。
         *   post_send_clear 中でも、空確認済みなら25秒門で通す（裏が止まって枠だけ進む型を止める）。
         *   旧 why（done_gap_hard_200／empty_ok_early）も同じ門で受ける（互換）。
         */
        var whyKick = String(msg.why || "");
        var _isApiHandoffKick = whyKick === "api_handoff" || whyKick === "done_gap_hard_200" || whyKick === "empty_ok_early";
        if (_isApiHandoffKick && (p.phase === "post_send_clear" || p.phase === "release_lock")) {
          var phaseAge = Date.now() - Number(p.at || 0);
          var emptyConfirmed = false;
          try {
            var stKick = await chrome.storage.session.get("axlx_box_live");
            var press = stKick && stKick.axlx_box_live && stKick.axlx_box_live.press;
            var pr = String((press && press.result) || "");
            var pw = String((press && press.what) || "");
            emptyConfirmed = (pw === "reset_check" && (pr === "empty" || pr === "empty_by_press"));
          } catch (_) { emptyConfirmed = false; }
          // ★ 2.8.368: api_handoff でも box_live の空確認が無い kick は通さない（結果ページ残りで次客APIへ進む穴）
          var needAge = emptyConfirmed ? 25000 : 60000;
          if (phaseAge >= needAge) {
            var kickCid = doneCid || (p.cid != null ? String(p.cid) : null);
            console.warn("[bulk] api_handoff→post_send中でも次客APIへ age=" + Math.round(phaseAge / 1000) + "s empty=" + (emptyConfirmed ? 1 : 0) + " cid=" + (kickCid || "-"));
            try {
              if (_bulkPhaseRunId) {
                _auditStep(_bulkPhaseRunId, "done_gap_hard_kick", ("post_send中・次客APIへ age=" + Math.round(phaseAge / 1000) + "s " + whyKick).slice(0, 80));
                _auditStep(_bulkPhaseRunId, "api_handoff_kick", ("post_send中・次客APIへ age=" + Math.round(phaseAge / 1000) + "s " + whyKick).slice(0, 80));
              }
            } catch (_) {}
            var rHard = await _bulkKick(whyKick.slice(0, 40), { doneCid: kickCid });
            sendResponse(rHard);
            return;
          }
          sendResponse({ ok: false, reason: "alive_wait", phase: p.phase, phaseAge: phaseAge, retryAfterMs: Math.max(0, needAge - phaseAge) });
          return;
        }
        sendResponse({ ok: false, reason: "alive", phase: p.phase });
        return;
      }
      /**
       * ★ 2.8.376: 送付完了の合図が落ち、裏も止められた（bulk-loop-sim S11）。
       *   画面の見張り（_armHandoffWatch）は送付が終わってから立つ。裏が同じ客の送付完了を待っていた時の page_watch の kick は
       *   「遅れて届いた送付完了」として、送付完了の合図と同じ印（客完了・検索済み）を付ける。
       *   付けないと検索済みの印だけが残り、kick が「送付中」と見て待ち続ける（2.8.373 の門）。
       */
      if (!_manualBulkAlive && doneCid && /^page_watch:/.test(String(msg.why || "")) && q && !q.done && q.cid && String(q.cid) === doneCid) {
        try {
          var pLost = p;
          if (!pLost) { var stLost = await chrome.storage.session.get("axlx_bulk_phase"); pLost = stLost && stLost.axlx_bulk_phase; }
          if (pLost && pLost.phase === "wait_batch_done" && pLost.cid && String(pLost.cid) === doneCid) {
            var lastLost = await _lastSearchDoneOf(doneCid);
            var progLost = await _tierProgressOf(doneCid);
            var rankLost = ((lastLost && Number(lastLost.tierRank) === 2) || (progLost && (Number(progLost.rank) === 2 || Number(progLost.doneRank) === 2))) ? 2 : 1;
            _stampCustomerDone(doneCid);
            _stampLastSearchDone(doneCid, msg.propertyCount != null ? msg.propertyCount : null, rankLost);
            if (rankLost === 2) { try { _stampTierProgress(doneCid, 2, 2); } catch (_) {} }
            var ridLost = _bulkPhaseRunId || _auditOpenRunId(doneCid, "realpro");
            if (ridLost) _auditStep(ridLost, "bulk_done_resend", "裏が止まり送付完了が届いていなかった→画面の見張りの合図で送付完了として進める");
          }
        } catch (_) {}
      }
      var r = await _bulkKick(String(msg.why || "page_watch").slice(0, 40), { doneCid: doneCid });
      sendResponse(r);
    } catch (e) {
      try { sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 80) }); } catch (_) {}
    }
  })();
  return true;
});
var _batchWatch = null;
var _watchSavedAt = 0;
var _lockRefreshedAt = 0;
var _heartbeatAt = 0; // 2026-09-30 v2.5.44 命令の心拍（_watchProgress）
var _runStateAt = 0;
var _passGuardSeq = 0;
var _snapBusy = false;
var _snapStallKeys = [];
var _snapInstallIdCache = null;

function _extVersion() {
  try { return chrome.runtime.getManifest().version; } catch (_) { return null; }
}

/**
 * ★ 2.8.214: 自動が古い page-script のまま動く穴（拡張再読込してもタブが古い MAIN）を塞ぐ。
 *   リアプロタブの __axlxPageVer と manifest 版が違う／無い → タブを1回読み直して合わせる。
 */
async function _ensureRealproPageFresh(why) {
  var want = _extVersion();
  try {
    var tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
    var tab = (tabs || []).filter(function (t) { return t && t.id && t.active; })[0] || (tabs || [])[0];
    if (!tab || !tab.id) {
      console.warn("[page-fresh] リアプロタブなし（" + String(why || "") + "）");
      return { ok: false, reason: "no_tab", want: want };
    }
    var readVer = async function () {
      try {
        var r = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: function () {
            try { return window.__axlxPageVer || null; } catch (_) { return null; }
          },
        });
        return (r && r[0] && r[0].result) || null;
      } catch (_) { return null; }
    };
    var got = await readVer();
    if (want && got && String(got) === String(want)) {
      return { ok: true, got: got, want: want, reloaded: false };
    }
    console.warn("[page-fresh] 版ずれ page=" + got + " ext=" + want + " → タブ再読込（" + String(why || "") + "）");
    try { await chrome.tabs.reload(tab.id); } catch (_) {}
    await new Promise(function (r) { setTimeout(r, 2800); });
    got = await readVer();
    var ok = !!(want && got && String(got) === String(want));
    return { ok: ok, got: got, want: want, reloaded: true, reason: ok ? "reloaded_ok" : "still_stale" };
  } catch (e) {
    return { ok: false, reason: "error:" + String(e && e.message || e).slice(0, 40), want: want };
  }
}

async function _snapInstallId() {
  if (_snapInstallIdCache) return _snapInstallIdCache;
  try {
    var st = await chrome.storage.local.get("snapInstallId");
    if (st && st.snapInstallId) { _snapInstallIdCache = st.snapInstallId; return _snapInstallIdCache; }
    var id = (self.crypto && self.crypto.randomUUID) ? self.crypto.randomUUID() : ("ext-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10));
    await chrome.storage.local.set({ snapInstallId: id });
    _snapInstallIdCache = id;
    return id;
  } catch (_) { return null; }
}

function _setRunState(running) {
  _runStateAt = Date.now();
  var w = _batchWatch || {};
  try {
    chrome.storage.session.set({
      axlx_run_state: running
        ? { running: true, at: _runStateAt, customerName: w.customerName || null, site: w.site || null }
        : { running: false, at: _runStateAt },
    }).catch(function () {});
  } catch (_) {}
}

function _persistWatch(force) {
  var now = Date.now();
  if (!force && now - _watchSavedAt < 20000) return;
  _watchSavedAt = now;
  try { chrome.storage.session.set({ batchWatch: _batchWatch }).catch(function () {}); } catch (_) {}
}

// 2026-09-30 v2.5.43 同時の回（リアプロと ITANDI が同じお客様で並んで走る）: 見張りは本（サイト）ごとに _batchWatch.lanes[site] に持つ。
//   site を渡した更新は、その本があればその本だけを直し、上の段は2本のまとめ（parallel-sites.js summarizeLanes: 待っている物は2本分・
//   最後に進んだ時刻は終わっていない本の一番古い物＝片方が進んでも止まっている方を隠さない）。本が無い（順の回）時は今まで通り上の段を直す
function _watchLane(site) {
  return (site && _batchWatch && _batchWatch.lanes && _batchWatch.lanes[site]) || null;
}
function _watchSummarize(now) {
  var P = self.AxlxParallelSites;
  if (P && _batchWatch && _batchWatch.lanes) P.summarizeLanes(_batchWatch, now);
}
function _watchSet(patch, site) {
  var lane = _watchLane(site);
  if (lane) {
    var nowL = Date.now();
    Object.assign(lane, patch || {});
    lane.lastProgressAt = nowL;
    _watchSummarize(nowL);
    _persistWatch(true);
    return;
  }
  var prev = _batchWatch || {};
  var next = Object.assign({}, prev, patch || {});
  next.lastProgressAt = Date.now();
  _batchWatch = next;
  _watchSummarize(next.lastProgressAt);
  _persistWatch(true);
  if (prev.customerId !== next.customerId || prev.site !== next.site || !prev.commandId) _setRunState(true);
}

function _watchProgress(what, site) {
  if (!_batchWatch || !_batchLoopAlive) return;
  var now = Date.now();
  var lane = _watchLane(site);
  if (lane) {
    lane.lastProgressAt = now;
    if (what) lane.lastEvent = what;
  } else {
    _batchWatch.lastProgressAt = now;
  }
  _watchSummarize(now);
  if (what) _batchWatch.lastEvent = what + (lane ? "（" + site + "）" : "");
  _persistWatch(false);
  if (now - _lockRefreshedAt > 60000) {
    _lockRefreshedAt = now;
    try { chrome.storage.local.set({ batchRunning: { running: true, startedAt: now } }).catch(function () {}); } catch (_) {}
  }
  // 2026-09-30 v2.5.44 心拍: 動いている命令の picked_up_at をサーバーで新しくする（10分おき）。/api/automation/pending の
  //   「running のまま30分で pending に戻す」見張りに、動いている長い命令（1人で ITANDI 2パス等）を戻させない（別の PC の二重の検索を防ぐ）。
  //   サーバーへの1通だけ・サイトへのアクセスは増えない
  if (_batchWatch.commandId && now - _heartbeatAt > 10 * 60000) {
    _heartbeatAt = now;
    try { _updateBatchCommand(_batchWatch.commandId, { heartbeat: true }); } catch (_) {}
  }
  if (now - _runStateAt > 5 * 60000) _setRunState(true); // 帯の「一括検索中」が15分で古く見えないように
}

function _watchClear() {
  _batchWatch = null;
  _persistWatch(true);
  _setRunState(false);
  try { _publishBulkGrasp(null); } catch (_) {}
}

/**
 * ★ 2.8.348: 条件入力の直前に、枠の把握が「いまの客」になっているか確かめて足りなければ載せる。
 *   止めてリセット後は session の把握が空のまま page 入力だけ進み、いま＝一覧件数・把握＝未把握になる。
 */
async function _ensureGraspBeforeFill(customer, auditRun) {
  var name = String((customer && customer.customer_name) || "").trim();
  var cid = customer && customer.id != null ? String(customer.id) : "";
  if (!name && !cid) return false;
  var st = null;
  try { st = await chrome.storage.session.get("axlx_bulk_grasp"); } catch (_) { st = null; }
  var cur = st && st.axlx_bulk_grasp;
  var same =
    cur && Number(cur.total) > 0 &&
    ((cid && String(cur.currentId || "") === cid) ||
      (name && String(cur.currentName || "").replace(/\s+/g, "") === name.replace(/\s+/g, "")));
  if (same) {
    try {
      var _keepFill = Object.assign({}, cur, {
        currentName: name || cur.currentName,
        currentId: cid || cur.currentId,
        currentAction: cur.currentAction || "条件を入れている最中",
        nextMove: cur.nextMove || "検索を押す",
        waitingFor: null,
      });
      try {
        var _tpFill = cid ? await _tierProgressOf(cid) : null;
        if ((_tpFill && Number(_tpFill.rank) === 2) || (auditRun && auditRun.pass === "tier2")) {
          _keepFill.tierLabel = "第2希望";
          _keepFill.nextIsTier2 = false;
          if (!_keepFill.doneTier) _keepFill.doneTier = "第1希望";
        }
      } catch (_) {}
      await _publishBulkGrasp(_keepFill);
    } catch (_) {}
    try { if (auditRun && auditRun.runId) _auditStep(auditRun.runId, "grasp_ensure_fill", ("把握維持 " + (name || cid).slice(0, 20)).slice(0, 80)); } catch (_) {}
    return true;
  }
  var names = (cur && Array.isArray(cur.names) && cur.names.length) ? cur.names.slice() : [];
  var idx = -1;
  if (name) {
    for (var i = 0; i < names.length; i++) {
      if (String(names[i] || "").replace(/\s+/g, "") === name.replace(/\s+/g, "")) { idx = i; break; }
    }
  }
  if (idx < 0) {
    names = name ? [name] : (cid ? ["?"] : []);
    idx = 0;
  }
  var payload = {
    total: Math.max(1, names.length || Number((cur && cur.total) || 1)),
    index: idx + 1,
    currentName: name || names[idx] || "?",
    currentId: cid,
    nextName: names[idx + 1] || (cur && cur.nextName) || "",
    nextId: (cur && cur.nextId) || "",
    names: names,
    nextMove: "条件を1つずつ入れる",
    currentAction: "条件を入れている最中",
    waitingFor: null,
  };
  try {
    var _tpRest = cid ? await _tierProgressOf(cid) : null;
    if ((_tpRest && Number(_tpRest.rank) === 2) || (auditRun && auditRun.pass === "tier2")) {
      payload.tierLabel = "第2希望";
      payload.nextIsTier2 = false;
      payload.doneTier = "第1希望";
      payload.lastDone = "第1希望が完了";
    } else if (cur && cur.tierLabel && String(cur.currentId || "") === cid) {
      payload.tierLabel = cur.tierLabel;
    }
  } catch (_) {}
  try { await _publishBulkGrasp(payload); } catch (_) {}
  try { if (auditRun && auditRun.runId) _auditStep(auditRun.runId, "grasp_ensure_fill", ("把握復旧 " + payload.currentName.slice(0, 16) + " " + payload.index + "/" + payload.total).slice(0, 80)); } catch (_) {}
  return true;
}

/**
 * ★ 2.8.217 竹内さん「誰を一括で検索するのか／合計何件／次のお客さん／把握できているか」を枠に出す:
 *   session + タブへ配信。null で消す。
 */
/** ★ 2.8.372: 直前の検索の要約（枠の「直前の検索」用） */
function _lastSearchSummary(conditions) {
  var c = conditions && typeof conditions === "object" ? conditions : {};
  var bits = [];
  if (c.is_wide || c.isWide) bits.push("広げて");
  var plan = String(c.floor_plan || c.layout || "").trim();
  if (plan) bits.push(plan.slice(0, 16));
  var rmin = c.rent_min != null ? Number(c.rent_min) : NaN;
  var rmax = c.rent_max != null ? Number(c.rent_max) : NaN;
  if (Number.isFinite(rmin) || Number.isFinite(rmax)) {
    bits.push("家賃" + (Number.isFinite(rmin) ? Math.round(rmin / 1000) / 10 + "万" : "") + "〜" + (Number.isFinite(rmax) ? Math.round(rmax / 1000) / 10 + "万" : ""));
  }
  if (c.walk_minutes != null && Number(c.walk_minutes) > 0) bits.push("徒歩" + Number(c.walk_minutes) + "分");
  var st = Array.isArray(c.station_names) ? c.station_names : (Array.isArray(c.stations) ? c.stations : []);
  if (st.length) bits.push(String(st[0] || "") + (st.length > 1 ? "ほか" + st.length + "駅" : ""));
  else if (c.desired_area) bits.push(String(c.desired_area).slice(0, 16));
  return bits.join("・").slice(0, 60);
}
function _clipLastSearch(ls) {
  if (ls === null) return null;
  if (!ls || typeof ls !== "object") return undefined;
  var count = ls.count;
  return {
    name: String(ls.name || "").slice(0, 20),
    id: ls.id != null ? String(ls.id).slice(0, 40) : "",
    tier: String(ls.tier || "").slice(0, 8),
    summary: String(ls.summary || "").slice(0, 60),
    count: count == null || count === "" || !isFinite(Number(count)) ? null : Math.max(0, Math.floor(Number(count))),
  };
}
/** ★ 2.8.372: 検索が終わったら直前の検索を把握へ残す（第1／第2と条件・件数） */
async function _rememberLastSearch(customerId, customerName, conditions, count, runId) {
  try {
    var _rankStamp = 1;
    try { if (conditions && Number(conditions.tierRank) === 2) _rankStamp = 2; } catch (_) { _rankStamp = 1; }
    try {
      var _tpRem = await _tierProgressOf(customerId);
      if (_tpRem && Number(_tpRem.doneRank) === 2) _rankStamp = 2;
    } catch (_) {}
    try { _stampLastSearchDone(customerId, count, _rankStamp); } catch (_) {}
    var st = await chrome.storage.session.get("axlx_bulk_grasp");
    var g = st && st.axlx_bulk_grasp;
    if (!g || !(Number(g.total) > 0)) return;
    var tier = "";
    try {
      if (conditions && Number(conditions.tierRank) === 2) tier = "第2希望";
      else if (conditions && Number(conditions.tierRank) === 1) tier = "第1希望";
      else if (g.tierLabel) tier = String(g.tierLabel);
      else if (conditions && conditions.condition_tiers && conditions.condition_tiers.tiers && conditions.condition_tiers.tiers.length > 1) tier = "第1希望";
      else tier = "第1希望";
    } catch (_) { tier = g.tierLabel ? String(g.tierLabel) : ""; }
    g.lastSearch = {
      name: String(customerName || g.currentName || "").slice(0, 20),
      id: customerId != null ? String(customerId) : "",
      tier: tier,
      summary: _lastSearchSummary(conditions),
      count: count,
    };
    if (tier) g.tierLabel = tier;
    // 前回の検索を枠へ。直前の検索
    await _publishBulkGrasp(g);
    try {
      var rid = runId || _auditOpenRunId(String(customerId || ""), "realpro");
      if (rid) _auditStep(rid, "last_search_grasp", ("直前の検索 " + String(customerName || "").slice(0, 12) + " " + (tier || "希望段なし") + " " + (count == null ? "件数不明" : count + "件")).slice(0, 80));
    } catch (_) {}
  } catch (_) {}
}
async function _publishBulkGrasp(g) {
  var payload = null;
  var prev = null;
  try {
    var _stPrevG = await chrome.storage.session.get("axlx_bulk_grasp");
    prev = _stPrevG && _stPrevG.axlx_bulk_grasp;
  } catch (_) { prev = null; }
  if (g && Number(g.total) > 0) {
    var sameCust = !!(prev && (
      (g.currentId && prev.currentId && String(g.currentId) === String(prev.currentId)) ||
      (g.currentName && prev.currentName && String(g.currentName) === String(prev.currentName))
    ));
    var tierKeep = g.tierLabel ? String(g.tierLabel).slice(0, 8) : (sameCust && prev && prev.tierLabel ? String(prev.tierLabel).slice(0, 8) : null);
    var lsKeep;
    if (g.lastSearch === null) lsKeep = null;
    else if (g.lastSearch) lsKeep = _clipLastSearch(g.lastSearch);
    else lsKeep = prev && prev.lastSearch ? _clipLastSearch(prev.lastSearch) : null;
    payload = {
      at: Date.now(),
      total: Math.floor(Number(g.total)),
      index: Math.max(0, Math.floor(Number(g.index) || 0)),
      currentName: String(g.currentName || ""),
      currentId: g.currentId != null ? String(g.currentId) : "",
      nextName: String(g.nextName || ""),
      nextId: g.nextId != null ? String(g.nextId) : "",
      names: Array.isArray(g.names) ? g.names.slice(0, 40).map(function (n) { return String(n || ""); }) : [],
      waitingFor: g.waitingFor ? String(g.waitingFor).slice(0, 40) : null,
      nextMove: g.nextMove ? String(g.nextMove).slice(0, 40) : (g.waitingFor ? String(g.waitingFor).slice(0, 40) : null),
      // ★ 2.8.348: いま／行動も配信する（落とすと枠が「一覧N件」に落ちて誰か分からなくなる）
      currentAction: g.currentAction ? String(g.currentAction).slice(0, 28) : null,
      taskNow: g.taskNow ? String(g.taskNow).slice(0, 28) : null,
      // ★ 2.8.372: 同じ客のあいだは第1／第2希望を落とさない。直前の検索も残す
      tierLabel: tierKeep,
      lastSearch: lsKeep,
      lastDone: g.lastDone ? String(g.lastDone).slice(0, 28) : (sameCust && prev && prev.lastDone ? String(prev.lastDone).slice(0, 28) : null),
      doneTier: g.doneTier ? String(g.doneTier).slice(0, 8) : (sameCust && prev && prev.doneTier ? String(prev.doneTier).slice(0, 8) : null),
      doneCount: g.doneCount != null && isFinite(Number(g.doneCount))
        ? Math.max(0, Math.floor(Number(g.doneCount)))
        : (sameCust && prev && prev.doneCount != null && isFinite(Number(prev.doneCount)) ? Math.max(0, Math.floor(Number(prev.doneCount))) : null),
      // ★ 2.8.386: 同じ客のあいだは「つぎ＝第2希望」を落とさない。第2希望の入れを始めたら外す
      nextIsTier2: (g.nextIsTier2 === true || g.nextIsTier2 === false)
        ? !!g.nextIsTier2
        : !!(sameCust && prev && prev.nextIsTier2),
      graspOk: !!(g.currentName || Number(g.index) === 0) && Number(g.total) > 0,
    };
  }
  try {
    if (payload) await chrome.storage.session.set({ axlx_bulk_grasp: payload });
    else await chrome.storage.session.remove("axlx_bulk_grasp");
  } catch (_) {}
  try {
    var tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://itandibb.com/*"] });
    for (var ti = 0; ti < tabs.length; ti++) {
      try {
        await chrome.tabs.sendMessage(tabs[ti].id, { type: "axlx-bulk-grasp", grasp: payload });
      } catch (_) {}
    }
  } catch (_) {}
}

// 送信の終わりの待ちを置き去りにする（見張りの時間切れの時だけ）。stopped で解く＝遅れて動いても知らせ・件数を書かない
function _abandonBatchCustomerDoneWaiter(customerId, site) {
  for (var i = 0; i < _batchCustomerDoneWaiters.length; i++) {
    var w = _batchCustomerDoneWaiters[i];
    if (w.customerId && String(w.customerId) === String(customerId) && _waiterSiteMatch(w, site)) {
      clearInterval(w.stopInterval);
      clearTimeout(w.timer);
      _batchCustomerDoneWaiters.splice(i, 1);
      w.resolve({ stopped: true, abandoned: true });
      return true;
    }
  }
  return false;
}

// 1回の検索（お客様×サイト×パス）の見張り。race(p) は上限を過ぎたら「見張りの時間切れ: …」で投げる
// 2026-09-30 v2.5.43 ctx.lane=true（同時の回）: この回の見張りは _batchWatch.lanes[ctx.site] に置き、時間切れもその本だけを見る（もう片方の本は止めない）
function _startPassGuard(ctx) {
  var SC = self.AxlxSnapshotCore;
  var id = ++_passGuardSeq;
  var limit = SC ? SC.passDeadlineMs(ctx.site) : 20 * 60 * 1000;
  var laneSite = ctx.lane ? ctx.site : null;
  var base = Object.assign({}, ctx, { guardId: id, passStartedAt: Date.now(), waitingFor: "条件の入力（タブの確かめ・popup）", lastEvent: null });
  delete base.lane;
  if (laneSite && _batchWatch) {
    _batchWatch.lanes = _batchWatch.lanes || {};
    _batchWatch.lanes[laneSite] = Object.assign({}, base, { lastProgressAt: Date.now(), done: false });
    _watchSet({}, laneSite);
  } else {
    laneSite = null;
    _watchSet(base);
  }
  var done = false;
  var fired = false;
  var rejectFn = null;
  var expired = new Promise(function (_resolve, reject) { rejectFn = reject; });
  expired.catch(function () {}); // race が拾わなかった時に「未処理の失敗」を出さない
  // この回の見張り（同時の回はその本を上に重ねた物）。別の回に替わっていれば null
  function _mine() {
    if (!_batchWatch) return null;
    if (laneSite) {
      var l = _watchLane(laneSite);
      return l && l.guardId === id ? self.AxlxParallelSites.laneView(_batchWatch, laneSite) : null;
    }
    return _batchWatch.guardId === id ? _batchWatch : null;
  }
  function fire(phaseNote) {
    var mine = _mine();
    if (done || fired || !mine) return;
    fired = true;
    var why = (SC ? SC.describeStall(mine, Date.now(), "pass_deadline") : "見張りの時間切れ") + (phaseNote ? "・" + phaseNote : "");
    console.error("[batch-watch] " + why + " → この回を閉じて次のお客様へ");
    _snapOnEvent("pass_deadline", why);
    // 置き去りの待ちを解く（遅れて届く合図で次のお客様の待ちが解けない・古い回が知らせを送らないように）
    try { _endFillDoneWaiter(ctx.site, ctx.customerId, "見張りの時間切れ"); } catch (_) {}
    try { _abandonBatchCustomerDoneWaiter(ctx.customerId, ctx.site); } catch (_) {}
    var err = new Error(why);
    err.passDeadline = true;
    rejectFn(err);
  }
  // ★ 2026-11-18 竹内さん「完成度高ければタイムアウト不要」: 上限に達しても**直近10分以内に進みの合図がある**間は切らず5分ずつ延ばす
  //   （送付中・ページ送り中を一律の上限で壊さない）。ただし無限には延ばさない（硬上限＝上限の2倍・止まっていれば従来通り切る）。
  var PASS_PROGRESS_FRESH_MS = 10 * 60 * 1000;
  var PASS_EXTEND_STEP_MS = 5 * 60 * 1000;
  var passStartedAt = Date.now();
  function _armPassTimer(ms) {
    return setTimeout(function () {
      var mine = _mine();
      var now = Date.now();
      var lp = mine && mine.lastProgressAt ? mine.lastProgressAt : 0;
      if (mine && !done && lp && now - lp < PASS_PROGRESS_FRESH_MS && now - passStartedAt < limit * 2) {
        console.warn("[batch-watch] 上限到達だが進捗あり（" + Math.round((now - lp) / 1000) + "秒前）→ " + (PASS_EXTEND_STEP_MS / 60000) + "分延長 customer=" + ctx.customerId + " site=" + ctx.site);
        timer = _armPassTimer(PASS_EXTEND_STEP_MS);
        return;
      }
      fire(null);
    }, ms);
  }
  var timer = _armPassTimer(limit);
  return {
    // phaseMs: その段だけの上限（条件の入力の段は進みの合図が無くロックが延びないので、ロックの15分より短く切る）
    race: function (p, phaseMs) {
      if (!phaseMs) return Promise.race([p, expired]);
      // ★ 2026-11-18 竹内さん「進捗ありは切らない」: 段の上限に達しても直近3分以内に進みの合図（入力の心拍など）があれば1分ずつ延ばす
      //   （硬上限＝この回の上限 limit。合図が無い＝本当に止まっている時だけ従来どおり切る）
      var pt = null;
      var _armPhase = function (ms) {
        pt = setTimeout(function () {
          var m = _mine();
          var lp = m && m.lastProgressAt ? m.lastProgressAt : 0;
          if (m && !done && !fired && lp && Date.now() - lp < 3 * 60 * 1000 && Date.now() - passStartedAt < limit) {
            console.warn("[batch-watch] 条件の入力の段の上限だが進捗あり（" + Math.round((Date.now() - lp) / 1000) + "秒前）→ 1分延長 customer=" + ctx.customerId + " site=" + ctx.site);
            _armPhase(60 * 1000);
            return;
          }
          fire("条件の入力の段が" + Math.round(phaseMs / 60000) + "分を超えた");
        }, ms);
      };
      _armPhase(phaseMs);
      var clear = function () { clearTimeout(pt); };
      Promise.resolve(p).then(clear, clear);
      return Promise.race([p, expired]);
    },
    done: function () {
      done = true; clearTimeout(timer);
      var l = laneSite ? _watchLane(laneSite) : null;
      if (l && l.guardId === id) { l.done = true; _watchSummarize(Date.now()); _persistWatch(false); }
    },
  };
}
// 条件の入力の段（_batchAutofill: タブの確かめ・popup への受け渡し・入力を始めた合図）の上限。ふだんは1〜2分
// ★ 2026-11-18: 入力段の8分はボトルネック → 20分（進捗延長と併用）
var PASS_AUTOFILL_PHASE_MS = 20 * 60 * 1000;

// 撮影の許可（<all_urls>・optional_host_permissions）があるか
async function _snapCanCapture() {
  try { return await chrome.permissions.contains({ origins: ["<all_urls>"] }); } catch (_) { return false; }
}

async function _snapModeKey() {
  try {
    var core = self.AxlxModeCore;
    var raw = await chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode"]);
    var st = core ? (core.effectiveState || core.readState)(raw, Date.now()) : { mode: "normal", brain: !!raw.brainMode };
    return self.AxlxSnapshotCore ? self.AxlxSnapshotCore.modeKey(st) : st.mode;
  } catch (_) { return null; }
}

async function _snapHeaders() {
  return Object.assign({ "Content-Type": "application/json" }, await _getAutomationKeyHeader());
}

// きっかけの時に撮る（待たない・失敗しても何も止めない）
function _snapOnEvent(trigger, why) {
  try {
    _takeSnapshot(trigger, { why: why || null }).catch(function (e) { console.warn("[snap] 撮れなかった:", e && e.message); });
  } catch (_) {}
}

// ── 見張り（2026-09-29 竹内「拡張ツールでひらいているページの画面をみて判断できる事もできるのか？」・サーバー app/lib/screen-watch*.ts）──
// 要所: C1 条件を入れた後（fill-done・ブレインモードの時だけ）／C2 検索結果（C1 の約4秒後にそのタブのページの文字）／1回の検索が失敗した時（ページの文字＋失敗の文）。
//   C3 回の終わり・C4 止まりの写真はサーバーだけ（拡張は何も足さない）。
// ・待たない（C1・C2）／失敗しても検索は止めない／サイトへのアクセスは増えない（content script の文字を読むだけ・読み込み直し・クリックなし）
// ・サーバーの答えが stop_site（ログイン切れ・サイトのエラー＝決定論の硬い判定）の時だけ _watchStop を立て、
//   一括の繰り返しは次のお客様の境目でそのサイトの残りを見送る（1人ずつの失敗の知らせは出さない・知らせはサーバーの1通だけ）
var WATCH_RESULTS_DELAY_MS = 4000;
var _watchStop = null;
var _watchSkipped = [];

async function _watchCheckpoint(checkpoint, ctx) {
  try {
    var SC = self.AxlxSnapshotCore;
    if (!SC || !ctx || !ctx.runId) return null;
    var dom = null, domErr = null;
    if (ctx.tabId != null) { var d = await _snapDom(ctx.tabId); dom = d.dom; domErr = d.error; }
    var A = self.AxlxSearchAudit;
    var body = SC.watchBody(checkpoint, {
      runId: ctx.runId, commandId: ctx.commandId, customerId: ctx.customerId, site: ctx.site, installId: await _snapInstallId(), extVersion: _extVersion(),
      domError: domErr, filled: ctx.filled && A ? A.clampAudit(ctx.filled) : null, error: ctx.error ? ((ctx.error && ctx.error.message) || String(ctx.error)) : null,
    }, dom);
    var res = await fetch(SUMORA_BATCH_API + "/api/screen-watch", {
      method: "POST", headers: await _snapHeaders(), body: JSON.stringify(body), signal: AbortSignal.timeout(ctx.timeoutMs || 8000),
    });
    var json = await res.json().catch(function () { return null; });
    if (!json || !json.ok) return null;
    if (json.label && json.label !== "normal") console.warn("[watch] " + checkpoint + " " + (ctx.site || "") + ": " + json.label + "（" + (json.reason || "") + "）→ " + json.action);
    var stop = SC.watchStopFrom(json, Date.now());
    if (stop) {
      _watchStop = stop;
      console.error("[watch] 見張りが止めた: " + stop.site + " の残りの回は次のお客様の境目で見送る（" + stop.reason + "）");
    }
    return json;
  } catch (e) {
    console.warn("[watch] 見張りに送れなかった（検索は続ける）:", e && e.message);
    return null;
  }
}

// fill-done の後（C1 はすぐ・C2 は約4秒後にそのタブの文字）。待たない
function _watchAfterFill(msg, run, sender) {
  try {
    var tabId = sender && sender.tab ? sender.tab.id : null;
    var base = { runId: msg.runId, site: run.site, customerId: run.property_customer_id, commandId: run.command_id };
    var err = msg.pageError || msg.error || null;
    _watchCheckpoint("filled", Object.assign({}, base, { filled: msg.audit || null, error: err }));
    if (tabId != null && !err) setTimeout(function () { _watchCheckpoint("results", Object.assign({}, base, { tabId: tabId })); }, WATCH_RESULTS_DELAY_MS);
  } catch (_) {}
}

// 1回の検索が失敗した時（一括の catch）: そのサイトのタブの文字と失敗の文で見張りに聞く（最長8秒待つ＝次のお客様の前に止める印が立つように）
async function _watchOnPassError(site, customerId, commandId, runId, err) {
  try {
    var SC = self.AxlxSnapshotCore;
    if (!SC || !runId) return null;
    var picked = SC.pickTabs(await chrome.tabs.query({}));
    var want = SC.siteOfUrl(site === "realnetpro" ? "https://www.realnetpro.com/" : site === "itandi" ? "https://itandibb.com/" : "https://system.reins.jp/");
    var hit = picked.filter(function (p) { return p.site === want; })[0];
    return await _watchCheckpoint("results", { runId: runId, site: site, customerId: customerId, commandId: commandId, tabId: hit ? hit.tab.id : null, error: err, timeoutMs: 8000 });
  } catch (_) { return null; }
}

// 次のお客様の境目: 見張りが止めたサイトなら見送る（true）
function _watchSkipSite(customer, site) {
  var SC = self.AxlxSnapshotCore;
  if (!SC || !SC.watchStopApplies(_watchStop, site, Date.now())) return false;
  _watchSkipped.push((customer && (customer.customer_name || customer.id)) + "/" + site);
  console.warn("[watch] 見送り: " + ((customer && customer.customer_name) || "?") + "さん・" + site + "（" + (_watchStop && _watchStop.reason) + "）");
  return true;
}

/**
 * ★ 2.8.354 竹内さん「Rikiさんのように地域や駅が指定していないお客さんは一括では省いて次へ」:
 *   場所が無い客で一括すると場所なし全件／未登録地名（入居時期など）で止まる・誤検索になる。
 *   地名ではない語（入居時期・急ぎ・間取り等）だけ desired_area にある場合も「場所なし」とみなす。
 *   ⚠ 個別検索（人が押す）は触らない。一括・バッチだけ飛ばす。
 */
function _tokenLooksLikeNonPlace(tok) {
  var t = String(tok || "").trim();
  if (!t) return true;
  if (/入居|即入|急ぎ|相談|連絡|希望|予算|円|万円|更新|初回|徒歩|分以内|築|ペット|敷金|礼金|敷礼|礼なし|敷なし|WEB|Web|web|空室|内見|内覧|LDK|DK|ワンルーム|メゾネット|階以上|階希望|管理費|駐車場|こだわり/.test(t)) return true;
  if (/^\d+$/.test(t)) return true;
  return false;
}
function _bulkCustomerHasSearchablePlace(c) {
  if (!c) return false;
  var hasArr = function (a, filterNonPlace) {
    if (!Array.isArray(a) || !a.length) return false;
    for (var i = 0; i < a.length; i++) {
      var s = String(a[i] == null ? "" : a[i]).trim();
      if (!s) continue;
      if (filterNonPlace && _tokenLooksLikeNonPlace(s)) continue;
      return true;
    }
    return false;
  };
  if (hasArr(c.stations, false)) return true;
  if (hasArr(c.station_names, false)) return true;
  if (hasArr(c.lines, false)) return true;
  if (hasArr(c.route_ids, false)) return true;
  if (hasArr(c.city_codes, false)) return true;
  if (hasArr(c.ward_names, true)) return true;
  if (hasArr(c.itandi_lines, false)) return true;
  if (hasArr(c.areas, true)) return true;
  if (c.detail_ward && String(c.detail_ward).trim() && !_tokenLooksLikeNonPlace(c.detail_ward)) return true;
  if (c.commute_station && String(c.commute_station).trim()) return true;
  try {
    var ap = c.area_plan;
    if (ap && typeof ap === "object") {
      if (hasArr(ap.stations, false) || hasArr(ap.station_names, false) || hasArr(ap.wards, true)) return true;
    }
  } catch (_) {}
  var da = String(c.desired_area || "").trim();
  if (da) {
    var toks = da.split(/[・、,／\/\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    for (var ti = 0; ti < toks.length; ti++) {
      if (!_tokenLooksLikeNonPlace(toks[ti])) return true;
    }
  }
  return false;
}

async function _snapDom(tabId) {
  try {
    var r = await Promise.race([
      chrome.tabs.sendMessage(tabId, { type: "axlx-snap-dom" }, { frameId: 0 }),
      new Promise(function (res) { setTimeout(function () { res({ ok: false, error: "3秒で応答なし" }); }, 3000); }),
    ]);
    return r && r.ok ? { dom: r.dom, error: null } : { dom: null, error: (r && r.error) || "応答なし" };
  } catch (e) {
    return { dom: null, error: String((e && e.message) || e).slice(0, 200) };
  }
}

// 撮った PNG/JPEG の dataURL → 幅1280以下の JPEG（base64）。大きすぎる時は画質・幅を下げて1回やり直す
// 2026-09-29 見張り: 拡張の要素（帯・一括DLの帯・点数の札＝お客様の名前が出る所・dom.mask_rects）を塗ってから JPEG にする（保存する写真も同じ物・帯の文は band_text に文字で残る）
async function _snapShrink(dataUrl, dom) {
  var SC = self.AxlxSnapshotCore;
  var blob = await (await fetch(dataUrl)).blob();
  var bmp = await createImageBitmap(blob);
  var tries = [{ w: SC.IMAGE_MAX_WIDTH, q: 0.6 }, { w: 960, q: 0.45 }];
  for (var i = 0; i < tries.length; i++) {
    var sz = SC.scaledSize(bmp.width, bmp.height, tries[i].w);
    var cv = new OffscreenCanvas(sz.w, sz.h);
    var ctx2d = cv.getContext("2d");
    ctx2d.drawImage(bmp, 0, 0, sz.w, sz.h);
    var masks = SC.maskRectsScaled(dom && dom.mask_rects, dom && dom.viewport, sz.w, sz.h);
    if (masks.length) { ctx2d.fillStyle = "#222"; for (var mi = 0; mi < masks.length; mi++) ctx2d.fillRect(masks[mi].x, masks[mi].y, masks[mi].w, masks[mi].h); }
    var out = await cv.convertToBlob({ type: "image/jpeg", quality: tries[i].q });
    if (out.size <= SC.IMAGE_MAX_BYTES || i === tries.length - 1) {
      var u8 = new Uint8Array(await out.arrayBuffer());
      if (u8.length > SC.IMAGE_MAX_BYTES) return { b64: null, error: "縮めても大きすぎる（" + u8.length + "B）" };
      return { b64: SC.bytesToBase64(u8), error: null, w: sz.w, h: sz.h };
    }
  }
  return { b64: null, error: "縮められない" };
}

async function _takeSnapshot(trigger, ctx) {
  var SC = self.AxlxSnapshotCore;
  if (!SC) return { ok: false, reason: "no_core" };
  if (_snapBusy) return { ok: false, reason: "busy" };
  _snapBusy = true;
  try {
    var now = Date.now();
    var hist = await chrome.storage.local.get(["snapRateHist", "snapAllowActivate", "deviceLabel"]);
    var gate = SC.rateGate(hist.snapRateHist, trigger, now);
    if (!gate.ok) { console.log("[snap] 撮らない（" + gate.reason + "） trigger=" + trigger); return { ok: false, reason: gate.reason }; }
    await chrome.storage.local.set({ snapRateHist: gate.hist });
    var canCapture = await _snapCanCapture();
    var staff = await _isStaffModeActive();
    var picked = SC.pickTabs(await chrome.tabs.query({}));
    var w = _batchWatch ? Object.assign({}, _batchWatch) : null;
    // 1) ページの文字（タブを動かす前に・裏のタブでも取れる）
    var tabsOut = [];
    for (var i = 0; i < picked.length; i++) {
      var t = picked[i].tab;
      var d = await _snapDom(t.id);
      var win = null;
      try { win = await chrome.windows.get(t.windowId); } catch (_) {}
      tabsOut.push({
        site: picked[i].site, tab_id: t.id, url: String(t.url || "").slice(0, 500), title: String(t.title || "").slice(0, 120),
        active: !!t.active, visibility: d.dom ? d.dom.visibility : null, window_state: win ? win.state : null,
        activated_for_capture: false, image_index: null, image_error: null, dom: d.dom, dom_error: d.error,
        _win: win,
      });
    }
    // 2) 画面の写真（許可がある時だけ・1枚ずつ 0.6秒あける）
    var images = [];
    var imageBytes = 0;
    for (var j = 0; j < tabsOut.length; j++) {
      var to = tabsOut[j];
      var plan = SC.capturePlan({ active: to.active }, to._win, { canCapture: canCapture, staffMode: staff, allowActivate: hist.snapAllowActivate !== false });
      delete to._win;
      if (plan.how === "none") { to.image_error = plan.reason; continue; }
      // 2.8.295 邪魔しない窓: 並べ替え・リセット・次客の入力の間はタブを切り替えて撮らない（リアプロが裏に回る）
      if (plan.how === "activate" && _quietNow()) { to.image_error = "quiet_window"; _quietDefer("snap_activate", trigger); continue; }
      var prevActive = null;
      try {
        if (plan.how === "activate") {
          var act = await chrome.tabs.query({ active: true, windowId: picked[j].tab.windowId });
          prevActive = act && act[0] ? act[0].id : null;
          await chrome.tabs.update(to.tab_id, { active: true });
          to.activated_for_capture = true;
          await new Promise(function (r) { setTimeout(r, SC.CAPTURE_SETTLE_MS); });
        }
        // ★ 録画（_capturePaced 直列700ms）と競合しないよう見張り写真も同じ直列化経路へ
        var dataUrl = await _capturePaced(picked[j].tab.windowId);
        var sh = await _snapShrink(dataUrl, to.dom);
        // 塗る位置が読めた写真だけ「塗った」（ページの文字が取れずに位置が分からない写真は見張りの DeepSeek に渡さない）
        to.mask_applied = !!(to.dom && Array.isArray(to.dom.mask_rects) && to.dom.viewport);
        var shBytes = sh.b64 ? Math.floor(sh.b64.length * 3 / 4) : 0;
        if (sh.b64 && imageBytes + shBytes > SC.TOTAL_IMAGE_MAX_BYTES) to.image_error = "写真の合計の上限（" + SC.TOTAL_IMAGE_MAX_BYTES + "B）";
        else if (sh.b64) { imageBytes += shBytes; to.image_index = images.length; images.push({ site: to.site, content_type: "image/jpeg", b64: sh.b64 }); }
        else to.image_error = sh.error;
      } catch (e) {
        to.image_error = String((e && e.message) || e).slice(0, 200);
      } finally {
        if (prevActive != null && prevActive !== to.tab_id) { try { await chrome.tabs.update(prevActive, { active: true }); } catch (_) {} }
      }
      if (j < tabsOut.length - 1) await new Promise(function (r) { setTimeout(r, SC.CAPTURE_GAP_MS); });
    }
    // 塗る位置・画面の大きさはサーバーに送らない（写真の中で使い終わった・タブの文字の上限 6000 字に収める）
    for (var mr = 0; mr < tabsOut.length; mr++) if (tabsOut[mr].dom) { delete tabsOut[mr].dom.mask_rects; delete tabsOut[mr].dom.viewport; }
    var band = null;
    for (var b = 0; b < tabsOut.length; b++) if (tabsOut[b].dom && tabsOut[b].dom.band_text) { band = tabsOut[b].dom.band_text; break; }
    var lockSt = await chrome.storage.local.get(["batchRunning", "batchCommandId"]);
    var body = {
      action: "result",
      install_id: await _snapInstallId(),
      device_label: hist.deviceLabel || null,
      ext_version: _extVersion(),
      mode: await _snapModeKey(),
      trigger: trigger,
      request_id: (ctx && ctx.requestId) || null,
      batch_command_id: (w && w.commandId) || lockSt.batchCommandId || null,
      audit_run_id: (w && w.runId) || null,
      property_customer_id: (w && w.customerId) || null,
      band_text: band,
      can_capture: canCapture,
      tabs: tabsOut,
      images: images,
      stall: {
        why: (ctx && ctx.why) || null,
        watch: w,
        batch_running: lockSt.batchRunning || null,
        loop_alive: _batchLoopAlive,
        staff_mode: staff,
      },
      log_tail: SC.trimLog(_extLogRing, SC.LOG_MAX),
    };
    var res = await fetch(SUMORA_BATCH_API + "/api/extension-snapshots", {
      method: "POST", headers: await _snapHeaders(), body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
    });
    var json = null;
    try { json = await res.json(); } catch (_) {}
    if (!res.ok || !json || !json.ok) {
      console.warn("[snap] 送れなかった HTTP " + res.status + " " + (json && json.error ? json.error : ""));
      return { ok: false, reason: "http_" + res.status };
    }
    console.log("[snap] 画面を送った trigger=" + trigger + " id=" + json.id + " 写真 " + images.length + "枚・タブ " + tabsOut.length);
    return { ok: true, id: json.id };
  } finally {
    _snapBusy = false;
  }
}

/**
 * ★ 2.8.378 ⑤ 竹内さん「拡張ツールかなりおもい」: storage が何で大きくなっているかを心拍で見る。
 *   合計（getBytesInUse(null)）は毎回。キーごとの上位5つは10分に1回（全部を読まない＝get(null) は使わない・キー名と bytes だけ）。
 */
var STORAGE_TOP_EVERY_MS = 10 * 60 * 1000;
var _storageTopCache = { at: 0, top: null };
async function _storageSizeForHeartbeat() {
  var out = { bytes: null, top: null };
  try { out.bytes = await chrome.storage.local.getBytesInUse(null); } catch (_) {}
  try {
    var now = Date.now();
    if (now - _storageTopCache.at >= STORAGE_TOP_EVERY_MS && typeof chrome.storage.local.getKeys === "function") {
      _storageTopCache.at = now;
      var keys = await chrome.storage.local.getKeys();
      var sizes = [];
      for (var i = 0; i < keys.length; i++) {
        var b = await chrome.storage.local.getBytesInUse(keys[i]);
        sizes.push({ k: String(keys[i]).slice(0, 48), bytes: Number(b) || 0 });
      }
      sizes.sort(function (a, c) { return c.bytes - a.bytes; });
      _storageTopCache.top = sizes.slice(0, 5);
    }
  } catch (_) {}
  out.top = _storageTopCache.top;
  return out;
}

// 1分ごと: 止まりの見張り → 心拍と頼まれた写真
async function _snapPollTick() {
  var SC = self.AxlxSnapshotCore;
  if (!SC) return;
  var now = Date.now();
  var lockSt = await chrome.storage.local.get(["batchRunning", "batchCommandId"]);
  var lock = lockSt.batchRunning;
  var lockFresh = !!(lock && typeof lock === "object" && lock.startedAt && now - lock.startedAt < BATCH_LOCK_TTL_MS);
  // 止まりの見張り（ロックの判定・pending の取りに行きとは別。ロックがあっても見る）
  if (lockFresh) {
    var w = _batchWatch;
    if (!_batchLoopAlive) {
      // この SW では一括が動いていないのにロックだけ新しい＝SW が作り直されて回が消えた（ロックは TTL で外れる）
      var sw = await chrome.storage.session.get("batchWatch");
      w = w || (sw && sw.batchWatch) || null;
      var orphanKey = "orphan|" + (lockSt.batchCommandId || "-");
      if (_snapStallKeys.indexOf(orphanKey) < 0) {
        _snapStallKeys.push(orphanKey);
        console.warn("[batch-watch] ロックだけ残っている（この SW に一括の回が無い）command=" + (lockSt.batchCommandId || "?") + " ・" + SC.describeStall(w, now, "stall"));
        _snapOnEvent("stall", "ロックだけ残っている（SW の作り直し等で一括の回が消えた）: " + SC.describeStall(w, now, "stall"));
      }
    } else if (w) {
      // 2026-09-30 v2.5.43 同時の回は本（サイト）ごとに見る（片方が進んでいても止まっている方を撮る）。順の回は [w] のまま
      var _views = self.AxlxParallelSites ? self.AxlxParallelSites.activeLaneViews(w) : [w];
      for (var _vi = 0; _vi < _views.length; _vi++) {
        var wv = _views[_vi];
        var key = SC.stallKey(wv);
        var dec = SC.shouldSnapStall({ running: true, lastProgressAt: wv.lastProgressAt, key: key, snappedKeys: _snapStallKeys }, now);
        if (dec.snap) {
          _snapStallKeys.push(key);
          var why = SC.describeStall(wv, now, "stall");
          console.warn("[batch-watch] " + why);
          _snapOnEvent("stall", why);
          break; // 撮るのは1回（写真は両方のタブを撮る）
        }
      }
    }
    if (_snapStallKeys.length > 20) _snapStallKeys = _snapStallKeys.slice(-20);
  }
  // 心拍（版・モード・実行中の回）と、頼まれた写真
  var installId = await _snapInstallId();
  if (!installId) return;
  var misc = await chrome.storage.local.get(["deviceLabel"]);
  // popup 側の search-audit が session に残した見張りを取り込む
  try {
    var _swSess = await chrome.storage.session.get(["axlx_search_watch_audit", "axlx_search_watch_search"]);
    var _swA = _swSess && _swSess.axlx_search_watch_audit;
    if (_swA && _swA.at && (!_searchWatch.lastAuditSentAt || _swA.at >= _searchWatch.lastAuditSentAt)) {
      _searchWatch.lastAuditSentAt = _swA.at;
      if (_swA.result) _searchWatch.lastAuditResult = String(_swA.result).replace(/[^A-Za-z0-9_:.-]/g, "").slice(0, 40);
    }
    var _swB = _swSess && _swSess.axlx_search_watch_search;
    if (_swB && _swB.at && (!_searchWatch.lastSearchAt || _swB.at >= _searchWatch.lastSearchAt)) {
      _searchWatch.lastSearchAt = _swB.at;
      if (_swB.site) _searchWatch.lastSearchSite = _swB.site;
    }
  } catch (_) {}
  var ww = _batchWatch || {};
  var hb = SC.heartbeatState({
    extVersion: _extVersion(), mode: await _snapModeKey(), deviceLabel: misc.deviceLabel || null,
    batchRunning: lockFresh, batchCommandId: lockSt.batchCommandId || null, batchStartedAt: ww.batchStartedAt || null,
    lastProgressAt: ww.lastProgressAt || null, customerId: ww.customerId || null, site: ww.site || null, waitingFor: ww.waitingFor || null,
    canCapture: await _snapCanCapture(), staffMode: await _isStaffModeActive(),
    lastSearchAt: _searchWatch.lastSearchAt, lastSearchSite: _searchWatch.lastSearchSite,
    lastAuditSentAt: _searchWatch.lastAuditSentAt, lastAuditResult: _searchWatch.lastAuditResult,
  });
  // ★ 2.8.378 ⑤: storage の大きさ（合計と大きいキーの上位5つ）。受ける側は x-snap-state の storage_bytes・storage_top
  try {
    var _stz = await _storageSizeForHeartbeat();
    if (_stz.bytes != null) hb.storage_bytes = _stz.bytes;
    if (_stz.top) hb.storage_top = _stz.top;
  } catch (_) {}
  // ★ 2.8.378 ⑦-2: 開いている点検の回へ「遅かった・失敗した API」を1行（止まった回にも残る）
  try { _apiWaitFlushToOpenRuns(); } catch (_) {}
  // ★ 2.8.390: 回の外でも、遅い物・失敗があれば10分に1行
  try { void _apiStatMaybePost(); } catch (_) {}
  if (_snapBackoffUntil && Date.now() < _snapBackoffUntil) return;
  var res;
  try {
    res = await _timedFetch("snap", SUMORA_BATCH_API + "/api/extension-snapshots?poll=1&install_id=" + encodeURIComponent(installId), {
      cache: "no-store",
      headers: Object.assign({ "x-snap-state": encodeURIComponent(JSON.stringify(hb)) }, await _getAutomationKeyHeader()),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    _snapOnPollFail(e);
    return;
  }
  if (!res.ok) {
    _snapOnPollFail({ name: "HttpError", message: "http_" + res.status });
    return;
  }
  _snapOnPollOk();
  var json = await res.json().catch(function () { return null; });
  var reqs = json && Array.isArray(json.requests) ? json.requests : [];
  if (reqs.length && reqs[0] && reqs[0].id != null) {
    console.log("[snap] 画面の写真を頼まれた request=" + reqs[0].id);
    await _takeSnapshot("request", { requestId: reqs[0].id, why: "AIXツールから頼まれた" });
  }
}

var _snapFailStreak = 0;
var _snapBackoffUntil = 0;
var _snapConsoleAt = 0;
function _snapSetPeriod(min) {
  try { chrome.alarms.create("sumora-snap-poll", { periodInMinutes: min }); } catch (_) {}
}
function _snapOnPollFail(e) {
  _snapFailStreak += 1;
  if (_snapFailStreak >= 3) {
    _snapBackoffUntil = Date.now() + 5 * 60 * 1000;
    _snapSetPeriod(5);
  }
  var now = Date.now();
  if (!_snapConsoleAt || now - _snapConsoleAt >= API_STAT_EVERY_MS) {
    _snapConsoleAt = now;
    console.warn("[snap] poll fail ×" + _snapFailStreak + "（10分に1行） " + String((e && e.message) || e || "").slice(0, 80));
  }
}
function _snapOnPollOk() {
  var wasBackoff = _snapFailStreak >= 3 || (_snapBackoffUntil && Date.now() < _snapBackoffUntil);
  _snapFailStreak = 0;
  _snapBackoffUntil = 0;
  if (wasBackoff) _snapSetPeriod(1);
}

chrome.alarms.get("sumora-snap-poll", function (existing) {
  if (!existing) chrome.alarms.create("sumora-snap-poll", { periodInMinutes: 1 });
});
chrome.alarms.get("sumora-api-stat", function (existing) {
  if (!existing) chrome.alarms.create("sumora-api-stat", { periodInMinutes: 10 });
});
chrome.alarms.onAlarm.addListener(function (alarm) {
  if (alarm.name === "sumora-api-stat") {
    _apiStatMaybePost().catch(function () {});
    return;
  }
  if (alarm.name !== "sumora-snap-poll") return;
  _snapPollTick().catch(function (e) { _snapOnPollFail(e); });
});

// 帯（score-overlay）の「最終の条件 hh:mm」: popup が条件（axlx_score_data）を書いた時刻を別の鍵に残す（popup の4か所を触らない）
chrome.storage.onChanged.addListener(function (changes, area) {
  if (area !== "session" || !changes.axlx_score_data || !changes.axlx_score_data.newValue) return;
  try {
    var v = changes.axlx_score_data.newValue;
    chrome.storage.session.set({ axlx_score_meta: { at: Date.now(), customer_id: v.property_customer_id || null } }).catch(function () {});
  } catch (_) {}
});

// content script からの fill-done 中継を受信
// Fix 5: underbar.js が中継する Web アプリのストップボタン信号を受信する
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (msg && msg.type === "axlx-force-stop-batch") {
    console.log("[batch] axlx-force-stop-batch 受信 → _batchShouldStop = true");
    _batchShouldStop = true; // Fix 2: 同期フラグを即時セット
    chrome.storage.local.set({ batchStopRequested: true });
    _bulkOnStop("force_stop_batch"); // ★ 2.8.274
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

// ★ 2.8.275 枠の「⏹ 止めてリセット」: 止めて、一括の状態・ロック・入力中を全部戻す（返事の後に画面が読み直す）
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || msg.type !== "axlx-reset-all") return false;
  console.warn("[reset-all] 止めてリセット: " + String(msg.why || "").slice(0, 30));
  _bulkResetAll(String(msg.why || "user_reset")).then(function (rep) {
    try { sendResponse({ ok: true, clean: !!(rep && rep.clean), left: (rep && rep.left) || [], closed: (rep && rep.closed) || 0, formEmpty: !!(rep && rep.formEmpty) }); } catch (_) {}
  }, function (e) {
    try { sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 80) }); } catch (_) {}
  });
  return true;
});

// 2026-09-27 v2.5.32 page-script が条件の入力を始めた合図（content.js が中継）。一括検索の _batchAutofill が待つ
var _fillStartWaiters = [];
function _createFillStartWaiter(customerId, timeoutMs) {
  var entry = { customerId: customerId ? String(customerId) : null, resolve: null, timer: null };
  var p = new Promise(function (resolve) {
    entry.resolve = resolve;
    entry.timer = setTimeout(function () {
      var i = _fillStartWaiters.indexOf(entry);
      if (i >= 0) _fillStartWaiters.splice(i, 1);
      resolve(false);
    }, timeoutMs || 25000);
  });
  _fillStartWaiters.push(entry);
  return p;
}
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || msg.type !== "axlx-fill-started") return false;
  var cid = msg.customerId ? String(msg.customerId) : null;
  // ID の付いていない合図（手動の入力等）は、待ちが1つだけの時にだけ当てる（取り違えない）
  var hit = _fillStartWaiters.filter(function (w) { return cid ? w.customerId === cid : _fillStartWaiters.length === 1; });
  hit.forEach(function (w) {
    clearTimeout(w.timer);
    var i = _fillStartWaiters.indexOf(w);
    if (i >= 0) _fillStartWaiters.splice(i, 1);
    w.resolve(true);
  });
  _watchProgress("入力を始めた", msg.site === "itandi" ? "itandi" : "realnetpro");
  sendResponse({ ok: true });
  return true;
});

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (msg && msg.type === "axlx-fill-done") {
    if (msg.error) {
      console.warn("[fill-done] 受信 site=" + (msg.site || "unknown") + " error=" + msg.error);
    } else {
      console.log("[fill-done] 受信 site=" + (msg.site || "unknown"));
    }
    _watchProgress("fill-done" + (msg.error ? "（エラー）" : ""), msg.site === "itandi" ? "itandi" : msg.site === "reins" ? "reins" : "realnetpro");
    /**
     * ★ 2026-11-18 竹内さん「お客さん検索中や選択中上書きしないように ちゃんと１人のお客さん完了してから次のお客さんに移るように」:
     *   旧は関所の止まり（gate）を全部「このお客様は飛ばして次へ」にしていた。
     *   ⚠ 人が引き取った（human_takeover）／別のお客さんの入力中に来た（busy_other_customer）時に次へ進むと、
     *     人が操作している画面・入力途中の画面を次のお客さんで上書きする（平田→大村 audit 1488→1489）。
     *   → この2つは一括を止める（次のお客さんへ進まない）。再開は人が一括をもう一度始める。
     */
    if (msg.gateKind && self.AxlxCustomerHandoff && self.AxlxCustomerHandoff.gateHoldsBatch(msg.gateKind)) {
      console.warn("[batch] 一括を止める（次のお客さんへ進まない）: " + msg.gateKind + " customerId=" + (msg.customerId || ""));
      _batchShouldStop = true;
      _watchProgress("一括を止めた（" + msg.gateKind + "・次のお客さんへ進まない）", msg.site === "itandi" ? "itandi" : "realnetpro");
    }
    // 検索の点検: page-script の audit（押せた・押せなかった駅・検索直前のフォームの読み戻し）をその回に足す（ブレインの時だけ）
    /**
     * 2026-11-13 竹内さん「まだ自動モードで地域などの部分おせていない、ここ録画しているので」:
     *   ⚠ 旧は `if (msg.runId)` だったので、**run_id が無い回は段（steps）を1つも記録しなかった**。
     *     実測: 7日で **259回が `stalled:realpro:none`（最後の段: none）**。
     *     ＝「どこで止まったか」が一切分からず、地域が押せていない事も見えなかった。
     *   → run_id が無くても**記録する**（page-script が `local_` の番号を付けてくる）。
     */
    if (msg.audit || msg.runId) _auditOnFillDone(msg, _sender);
    // レインズは待ち（_createFillDoneWaiter）を作らないので解決しない（点検の記録だけ）
    if (msg.site !== "reins") _notifyFillDone(msg.site || null, msg.customerId || null, msg.error || null);
    /**
     * ★ 2026-11-17: 自動で入力が終わっても、learn_reflect_ok が無いなら needs_auto を残す。
     *   旧は fill-done だけで下ろし → aim無・screen=0 のまま「改善済み」扱いになる抜け。
     */
    try {
      if (!msg.error && _autoModeOn) {
        var _refOk = false;
        var _flowReady = false;
        try {
          var _ast = (msg.audit && Array.isArray(msg.audit.steps)) ? msg.audit.steps : [];
          for (var _ai = 0; _ai < _ast.length; _ai++) {
            var _ak = typeof _ast[_ai] === "string" ? _ast[_ai] : String((_ast[_ai] && _ast[_ai].k) || "");
            var _ad = typeof _ast[_ai] === "object" && _ast[_ai] ? String(_ast[_ai].d || "") : "";
            if (/learn_reflect_ok/.test(_ak) || /束反映OK/.test(_ad)) { _refOk = true; }
            if (/learn_flow_reflect_ok/.test(_ak) || /流れ反映OK/.test(_ad)) { _refOk = true; }
            if (/flow_done_ready_next/.test(_ak) || /ready_next=Y/.test(_ad) || /次客へ渡してよい/.test(_ad)) {
              _flowReady = true;
            }
          }
        } catch (_) {}
        /**
         * ★ 2026-11-17 F45: 一連完了→次客へ渡してよい印を bg でも把握する。
         *   page の完了台帳と揃えて、handoff 材料に series_done を残す。
         */
        try {
          var _flowRid = msg.runId
            || (msg.audit && (msg.audit.run_id || msg.audit.local_run_id))
            || null;
          if (_flowReady && _flowRid) {
            _auditStep(_flowRid, "series_done", "一連完了→次客へ渡してよい");
            _auditStep(_flowRid, "flow_handoff_ok", "完了理解台帳 ready_next");
            /**
             * ★ 2.8.235 竹内さん「一連と次客へ連続で／把握弱い所を改善」:
             *   DB実測: series_done=4 なのに loop_advance=1。fill-done経路が series_done だけ残し、
             *   いま客・次客・次の動き・ループ完了→次へ が欠ける抜けを塞ぐ。
             */
            try {
              var _fn = String(msg.customerName || msg.customer_name || "").slice(0, 20);
              var _fc = String(msg.customerId || "").slice(0, 8);
              _auditStep(
                _flowRid,
                "loop_advance",
                ("fill一連完了→次へ いま=" + (_fn || _fc || "-")).slice(0, 120),
              );
              _auditStep(
                _flowRid,
                "loop_who_grasp",
                "いま客=" + (_fn || _fc || "-") + " 次客=（一括から取得） fill一連",
              );
              _auditStep(
                _flowRid,
                "next_customer_grasp",
                "いま=" + (_fn || _fc || "-") + " fill一連→次客把握",
              );
              _auditStep(
                _flowRid,
                "next_move_grasp",
                "次の動き=リセットで空にして次のお客さんへ（または物件取得続き） fill一連",
              );
            } catch (_) {}
          } else if (!msg.error && _flowRid) {
            _auditStep(_flowRid, "flow_handoff_gap", "fill-done成功だが ready_next 無し");
          }
        } catch (_) {}
        if (_refOk) {
          var _lkAutoSite = _normLearnSite(_msgSite) || "realpro";
          var _refPatchOk = {};
          _refPatchOk["axlx_learn_needs_auto__" + _lkAutoSite] = false;
          _refPatchOk["axlx_learn_auto_confirmed_at__" + _lkAutoSite] = Date.now();
          _refPatchOk["axlx_learn_auto_linked__" + _lkAutoSite] = true;
          chrome.storage.local.get(["axlx_learn_for_site"], function (cur) {
            try {
              var fs = _normLearnSite(cur && cur.axlx_learn_for_site);
              if (!fs || fs === _lkAutoSite) {
                _refPatchOk.axlx_learn_needs_auto = false;
                _refPatchOk.axlx_learn_auto_confirmed_at = Date.now();
                _refPatchOk.axlx_learn_auto_linked = true;
              }
              chrome.storage.local.set(_refPatchOk);
            } catch (_) {}
          });
        } else {
          var _lkMissSite = _normLearnSite(_msgSite) || "realpro";
          var _refPatchNg = {};
          _refPatchNg["axlx_learn_needs_auto__" + _lkMissSite] = true;
          _refPatchNg["axlx_learn_auto_reflect_miss_at__" + _lkMissSite] = Date.now();
          _refPatchNg["axlx_learn_auto_linked__" + _lkMissSite] = false;
          chrome.storage.local.get(["axlx_learn_for_site"], function (cur) {
            try {
              var fs = _normLearnSite(cur && cur.axlx_learn_for_site);
              if (!fs || fs === _lkMissSite) {
                _refPatchNg.axlx_learn_needs_auto = true;
                _refPatchNg.axlx_learn_auto_reflect_miss_at = Date.now();
                _refPatchNg.axlx_learn_auto_linked = false;
              }
              chrome.storage.local.set(_refPatchNg);
            } catch (_) {}
          });
          try { console.warn("[learn] 自動完了だが learn_reflect_ok 無し(" + _lkMissSite + ") → needs_auto 維持（連動未完了）"); } catch (_) {}
        }
      }
    } catch (_) {}
    sendResponse({ ok: true });
    return true;
  }
  /** ★ 2026-11-16 統括Pro: fill途中の段 → steps到達 */
  if (msg && msg.type === "axlx-fill-progress") {
    try { _auditOnFillProgress(msg); } catch (_) {}
    var _fpSite = _siteOfSender(_sender, msg) || (msg.site === "itandi" ? "itandi" : "realnetpro");
    try {
      var _why = "fill途中";
      if (msg.conditionsReady) _why = "fill途中（条件完了寄り）";
      else if (msg.opsCount != null && msg.opsCount > 0) _why = "fill途中（ops=" + msg.opsCount + "）";
      _extendFillDoneWaitersOnProgress(msg.customerId || null, _fpSite, _why);
    } catch (_) {}
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  // 2026-09-30 v2.5.43 合図の送り主のタブ（realnetpro／itandi）＝どの待ち手・どの見張りの1本か（同時の回で取り違えない）
  var _msgSite = _siteOfSender(_sender, msg);
  if (msg && msg.type === "axlx-batch-customer-done") {
    // 送付途中タイムアウトで残した hold は完了合図で必ず落とす
    try {
      chrome.storage.local.get("axlx_pipeline_send_hold", function (st) {
        var h = _sendHoldCid(st && st.axlx_pipeline_send_hold, true);
        if (h && msg.customerId != null && String(h) === String(msg.customerId)) {
          chrome.storage.local.remove("axlx_pipeline_send_hold");
        }
      });
    } catch (_) {}
    // _scrapeAndSendRealpro の待機を解除して次顧客へ進む（propertyCount: 0 なら0件確定）
    // 検索の点検: ページ数・読んだ行数・送れる行数・0件の理由・件数表示の生の文字をその回に足す（待ちを解く前に＝閉じる前に届くように）
    var _doneTrig = null;
    var _doneRunId = null;
    var _donePass = null;
    try {
      var _openDone = _findOpenDoneRun(msg.customerId != null ? String(msg.customerId) : null, _msgSite === "itandi" ? "itandi" : "realpro");
      if (!_openDone) _openDone = _auditTracker && _auditTracker.findOpen(msg.customerId != null ? String(msg.customerId) : null, null);
      if (_openDone) {
        _doneTrig = _openDone.trigger || null;
        _doneRunId = _openDone.run_id || null;
        _donePass = _openDone.pass || null;
      }
    } catch (_) { _doneTrig = null; _doneRunId = null; _donePass = null; }
    // ★ 2.8.389: 一括の最中と、開いている一括の回は、個別の完了にしない。個別にすると枠のつぎが第2希望にならず、一括も次へ進まない
    var _individualDone = (_doneTrig === "single" || _doneTrig === "aix_customer")
      && !_manualBulkAlive && !_batchLoopAlive;
    _auditOnBatchDone(msg.customerId || null, msg.propertyCount != null ? msg.propertyCount : null, msg.audit || null, _individualDone ? { deferFinish: true } : null);
    // 2026-09-29 v2.5.41 送付済みで飛ばした数（0件の知らせを「新しい物件なし」に言い分ける）
    if (msg.customerId != null) _lastSentSkipped[_sentSkipKey(msg.customerId, _msgSite)] = (msg.audit && msg.audit.sent_skipped) || 0;
    try { _impliedFillDone(msg.customerId || null, _msgSite, "全ページ送信の完了合図"); } catch (_) {}
    _notifyBatchCustomerDone(msg.customerId || null, msg.propertyCount != null ? msg.propertyCount : null, msg.audit || null, _msgSite, !!msg.skipped);
    // ★ 2.8.370: 完了合図＝この客の仕事終わり。把握がまだ session に無くても kick がリセットしてから次へ進める
    try { if (msg.customerId != null) _stampCustomerDone(msg.customerId); } catch (_) {}
    var _stampDoneP = Promise.resolve();
    try {
      if (msg.customerId != null) {
        _stampDoneP = (async function () {
          var _rankDone = 1;
          try {
            var _prevDone = await _lastSearchDoneOf(msg.customerId);
            var _progDone = await _tierProgressOf(msg.customerId);
            // 一括は1人ずつ。第2希望の入れを始めたあとの送付完了は、第2希望の終わりとして残す
          if ((_prevDone && Number(_prevDone.tierRank) === 2) || (_progDone && (Number(_progDone.rank) === 2 || Number(_progDone.doneRank) === 2))) _rankDone = 2;
          } catch (_) { _rankDone = 1; }
          _stampLastSearchDone(msg.customerId, msg.propertyCount != null ? msg.propertyCount : null, _rankDone);
          try { if (_rankDone === 2) _stampTierProgress(msg.customerId, 2, 2); } catch (_) {}
        })();
      }
    } catch (_) { _stampDoneP = Promise.resolve(); }
    _watchProgress("送信の終わり", _msgSite);
    // ★ 2026-11-16: 一連ロック解除（popup が次客を入れてよい合図）
    //   ⚠ fire-and-forget だと次客 switch より解除が遅れる → await は呼び出し側（_scrapeAndSendRealpro）でも行う
    try { _releasePipelineLock("batch-customer-done", msg.customerId || null); } catch (_) {}
    // ★ 2.8.386: 送付完了の直後に、つぎが第2希望か次のお客さんかを枠へ出す（ページの「次客」固定を上書き）
    // ★ 2.8.389: 個別の完了でも同じ判断を枠へ出す。出さないと、いま＝第1希望・つぎ＝次のお客さんのまま第2希望が消える
    try {
      if (msg.customerId != null) {
        var _cidHandoffG = String(msg.customerId);
        var _sentHandoffG = msg.propertyCount != null ? msg.propertyCount : null;
        var _ridHandoffG = _doneRunId;
        _stampDoneP.then(function () {
          return _publishHandoffNextGrasp(_cidHandoffG, _ridHandoffG, _sentHandoffG);
        }).catch(function () {});
      }
    } catch (_) {}
    /**
     * ★ 2.8.265: 送付完了の合図が来た時、一括のループが裏で消えていた（SW が止められた）なら、
     *   その客が控えの「いまの客」と同じ時だけ、次の客から続ける。
     * ★ 2.8.374: 第2希望の印を書いてから kick する（書く前だと第1希望の件数でまた第2希望へ戻る）
     */
    try {
      if (msg.customerId != null && _individualDone) {
        var _doneCidOne = String(msg.customerId);
        var _sentOne = msg.propertyCount != null ? msg.propertyCount : null;
        var _searchOne = msg.audit && msg.audit.count_number != null ? msg.audit.count_number : null;
        var _unknownOne = _sentOne == null && _searchOne == null;
        var _siteOne = _msgSite === "itandi" ? "itandi" : "realnetpro";
        var _trigOne = _doneTrig;
        var _runOne = _doneRunId;
        var _passOne = _donePass;
        _stampDoneP.then(async function () {
          // 回の種類が個別でも、控えのいま客が一括で、同じ客の一括の回がまだ開いていれば、一括の完了として続ける
          try {
            var _bulkStill = _findOpenDoneRun(_doneCidOne, _siteOne === "itandi" ? "itandi" : "realpro");
            var _stopQ = await chrome.storage.local.get(["batchStopRequested"]);
            var _qOwn = await _bulkQueueLoad();
            var _stoppedQ = _batchShouldStop || (_stopQ && _stopQ.batchStopRequested);
            if (!_stoppedQ && _bulkStill && _bulkStill.trigger === "bulk_manual"
              && _qOwn && !_qOwn.done && String(_qOwn.cid || "") === _doneCidOne) {
              if (!_manualBulkAlive && !_batchLoopAlive) _bulkKick("batch_done_no_loop", { doneCid: _doneCidOne }).catch(function () {});
              return null;
            }
          } catch (_) {}
          return _afterIndividualSearchDone({
            cid: _doneCidOne, site: _siteOne, trigger: _trigOne, runId: _runOne, pass: _passOne,
            sentCount: _sentOne, searchCount: _searchOne, countUnknown: _unknownOne,
          });
        }).then(function (go) {
          if (!go) return;
          try { if (_runOne) _auditFinish(_runOne, {}); } catch (_) {}
          if (go && go.go) return _continueIndividualTier2(go.customer, go.site, go.trigger, go.dec);
        }).catch(function () {
          try { if (_runOne) _auditFinish(_runOne, {}); } catch (_) {}
        });
      } else if (!_manualBulkAlive && !_batchLoopAlive && msg.customerId != null
        && (_doneTrig === "bulk_manual" || !_doneTrig)) {
        var _doneCidKick = String(msg.customerId);
        var _needQueueKick = !_doneTrig;
        _stampDoneP.then(async function () {
          if (_needQueueKick) {
            try {
              var _stopK = await chrome.storage.local.get(["batchStopRequested"]);
              var _qK = await _bulkQueueLoad();
              if (_batchShouldStop || (_stopK && _stopK.batchStopRequested)) return;
              if (!_qK || _qK.done || String(_qK.cid || "") !== _doneCidKick) return;
            } catch (_) { return; }
          }
          _bulkKick("batch_done_no_loop", { doneCid: _doneCidKick }).catch(function () {});
        }).catch(function () {
          if (!_needQueueKick) _bulkKick("batch_done_no_loop", { doneCid: _doneCidKick }).catch(function () {});
        });
      }
    } catch (_) {}
    // Webアプリへの進捗通知は _runBatchSearch の顧客ループ完了後に一元化（リアプロ/itandi/レインズ全サイト対応）
  }
  if (msg && msg.type === "axlx-batch-progress") {
    // 全ページ送信の進捗ハートビート → 無進捗タイムアウトをリセット（次顧客への早すぎる移行を防ぐ）
    try { _impliedFillDone(msg.customerId || null, _msgSite, "送付の進み"); } catch (_) {}
    try { _auditTouchIdleTimer(msg.customerId || null, _msgSite); } catch (_) {}
    _notifyBatchProgress(msg.customerId || null, _msgSite, msg.sentCount > 0 ? msg.sentCount : 0);
  }
  /**
   * ★ 2.8.186: bulk-dl の並べ替え／一覧照会印を、batch-done を待たず監査へ即載せ。
   *   旧は sessionStorage timings → axlx-batch-customer-done だけ。途中で止まると印0。
   *   window._axlxAuditStep は定義されておらず死んでいた。
   */
  /**
   * ★ 2.8.279 竹内さん「拡張ツールひらいているとき重すぎる」: 一覧のページの重さ（bulk-dl.js が1分ごとに数え、
   *   重い時だけ10分に1回まで）を既存の表 chrome_extension_feedback へ。自動の回が無い時も残る（search_audits は回の中だけ）。
   */
  if (msg && msg.type === "axlx-perf-report") {
    try {
      var _pt = String(msg.text || "").slice(0, 400);
      if (_pt) {
        fetch(SUMORA_BATCH_API + "/api/chrome-extension-feedback", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ category: "other", site: "realpro", content: _pt }),
        }).catch(function () {});
      }
    } catch (_) {}
    return false;
  }
  if (msg && msg.type === "axlx-human-reset") {
    try {
      var _hrAt = Number(msg.at) || Date.now();
      _humanResetAt = _hrAt;
      try { chrome.storage.session.set({ axlx_human_reset_at: _hrAt }); } catch (_) {}
      var _hrRid = _bulkPhaseRunId || null;
      if (!_hrRid && msg.customerId != null && _auditTracker && _auditTracker.findOpen) {
        var _hrRun = _auditTracker.findOpen(String(msg.customerId), "realpro");
        if (_hrRun) _hrRid = _hrRun.run_id;
      }
      if (!_hrRid) { var _hrH = _openHumanRun("realpro"); if (_hrH) _hrRid = _hrH.run_id; }
      if (_hrRid) {
        _auditStep(_hrRid, "human_reset_press", ((msg.pressing ? "送付中に" : "") + "人がリセット via=" + String(msg.via || "-")
          + " 段=" + ((_bulkPhase && _bulkPhase.phase) || "-") + " 一括=" + (_manualBulkAlive ? "動" : "止")).slice(0, 100));
      }
      console.log("[human-reset] 人がリセットを押した → 次の条件入力はここから" + Math.round(RESET_SETTLE_MIN_MS / 1000) + "秒以上あける");
    } catch (_) {}
    return false;
  }
  if (msg && msg.type === "axlx-audit-live-step") {
    try {
      var _liveK = String(msg.k || "").slice(0, 48);
      if (!_liveK) return false;
      // ★ 2026-11-22: page: は page-script の即flush印。dl: 以外だけ dl: を付ける
      if (!/^(dl:|page:)/.test(_liveK)) _liveK = "dl:" + _liveK;
      var _liveRid = null;
      if (msg.customerId != null && _auditTracker && _auditTracker.findOpen) {
        var _liveRun = _auditTracker.findOpen(String(msg.customerId), _msgSite === "realnetpro" ? "realpro" : _msgSite);
        if (_liveRun) _liveRid = _liveRun.run_id || _liveRun.runId || null;
      }
      if (!_liveRid) {
        var _openH = _openHumanRun(_msgSite === "realnetpro" ? "realpro" : _msgSite);
        if (_openH) _liveRid = _openH.run_id || _openH.runId || null;
      }
      if (_liveRid) _auditStep(_liveRid, _liveK, msg.d == null ? null : String(msg.d).slice(0, 160));
    } catch (_) {}
    return false;
  }
  // 2026-12-09 H: 一覧到着時の件数を finish 前に result へ残す
  if (msg && msg.type === "axlx-audit-list-count") {
    try {
      if (!_auditTracker || !msg.result) return false;
      var _cntSite = _msgSite === "realnetpro" ? "realpro" : _msgSite;
      var _cntRun = null;
      if (msg.customerId != null) _cntRun = _auditTracker.findOpen(String(msg.customerId), _cntSite);
      if (!_cntRun) _cntRun = _openHumanRun(_cntSite);
      if (_cntRun) {
        _auditTracker.attachResult(_cntRun.run_id || _cntRun.runId, msg.result);
        try { _auditStep(_cntRun.run_id || _cntRun.runId, "dl:list_count", String(msg.why || "").slice(0, 40) + (msg.result.count_number != null ? " n=" + msg.result.count_number : (msg.result.count_unread ? " unread" : ""))); } catch (_) {}
      }
    } catch (_) {}
    return false;
  }
  return false;
});
// 合図の送り主のタブの URL → realnetpro／itandi／reins（無ければ audit.site（realpro→realnetpro）→ null）
function _siteOfSender(sender, msg) {
  var P = self.AxlxParallelSites;
  var s = P && sender && sender.tab ? P.siteOfSenderUrl(sender.tab.url) : null;
  if (s) return s;
  var a = msg && msg.audit && msg.audit.site ? String(msg.audit.site) : (msg && msg.site ? String(msg.site) : null);
  if (a === "realpro" || a === "realnetpro") return "realnetpro";
  if (a === "itandi") return "itandi";
  if (a === "reins") return "reins";
  return null;
}
// 送付済みで飛ばした数の鍵（お客様×サイト。サイトが分からない時はお客様だけ）
function _sentSkipKey(customerId, site) { return String(customerId) + (site ? "|" + site : ""); }

// ── 2026-09-30 v2.5.42 ITANDI: 資料を開く前の見分け（itandi-bulk-dl → ここ → 止める／進む）──
// 竹内「ITANDI で条件指定ちゃんとできていなければ件数多すぎるバグ（3000件以上の表示など）される可能性ある…」:
//   一括の回（_runBatchSearch が今の ITANDI のお客様の条件を _itandiGuardCtx に置く）だけ判定する。手動の検索・別のお客様の合図は進む
var _itandiGuardCtx = null; // { customerId, cond: {rent_max, floor_plan, desired_area, area_mode}, isWide, attempt, runId }
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || msg.type !== "axlx-itandi-precheck") return false;
  var G = self.AxlxItandiGuard;
  var ctx = _itandiGuardCtx;
  if (!G || !ctx || msg.customerId == null || String(ctx.customerId) !== String(msg.customerId)) {
    sendResponse({ action: "proceed", why: !ctx ? "no_batch" : "other_customer" });
    return false;
  }
  var ev = G.evaluate({ rows: msg.rows || [], count: msg.count || null, cond: ctx.cond, isWide: ctx.isWide });
  var guard = { suspect: ev.suspect, reasons: ev.reasons, judged: ev.judged, outside: ev.outside, count: ev.count, count_text: msg.count && msg.count.text ? String(msg.count.text).slice(0, 80) : null, rows_total: msg.rows_total || null, samples: ev.samples, attempt: ctx.attempt };
  ctx.last = guard;
  if (ctx.runId) _auditStep(ctx.runId, "itandi_precheck", (ev.suspect ? "条件が効いていない形: " + G.reasonsJa(ev.reasons) : "問題なし") + "（読めた行 " + ev.judged + "・外 " + ev.outside.any + (ev.count != null ? "・件数 " + ev.count : "") + "・" + (ctx.attempt + 1) + "回目）");
  console.log("[batch] ITANDI の見分け（" + (ctx.attempt + 1) + "回目）: " + (ev.suspect ? "止める " + G.reasonsJa(ev.reasons) : "進む") + " 行=" + ev.judged + " 外=" + ev.outside.any + " 件数=" + ev.count);
  sendResponse({ action: ev.suspect ? "stop" : "proceed", guard: guard });
  return false;
});

// リアプロ PDF 手動一括DL: btn.click() の代わりにメッセージ経由でDL → Adobe自動起動／factsheet直開きを防ぐ
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (msg && msg.type === "axlx-download-realpro-pdf" && msg.url) {
    /**
     * ★ 2.8.365: www 無し URL は Cookie が乗らず「正しくないアクセス」HTML が返る。
     *   ダウンロード前に www へ揃える（一覧は www.realnetpro.com）。
     */
    var dlUrl = String(msg.url || "").replace(/^https?:\/\/realnetpro\.com(?=\/|$)/i, "https://www.realnetpro.com");
    if (!/^https:\/\/(?:www\.)?realnetpro\.com\/common\/factsheet\.php\?/i.test(dlUrl)) {
      sendResponse({ ok: false, error: "not_factsheet" });
      return false;
    }
    chrome.downloads.download({
      url: dlUrl,
      conflictAction: "uniquify",
      saveAs: false,
    }).catch(function (e) { console.warn("[AXLX BG] リアプロPDF手動DL失敗:", e.message); });
    sendResponse({ ok: true });
  }
  return false;
});

// ── 修正1: リアプロ物件データを compare-properties API の形式へ変換 ──────────
// bulk-dl.js のスクレイパは name/access/move_in/detail_url で返すが、
// API は building_name/station_info/available_date/url を期待する。
// この不一致のままだとAIプロンプトが「【undefined】」・LINE文面が賃料/間取り欠落になる。
// （itandi 経路は元から正しい形式のため変換不要）
function _normalizeRealproProperties(properties) {
  return (properties || []).map(function (p) {
    return {
      building_name:  p.building_name || p.name || "",
      room_number:    p.room_number || p.room || undefined,
      rent:           p.rent !== undefined ? p.rent : null,
      management_fee: p.management_fee || undefined,
      floor_plan:     p.floor_plan || undefined,
      area:           p.area || undefined,
      address:        p.address || undefined,
      station_info:   p.station_info || p.access || undefined,
      available_date: p.available_date || p.move_in || undefined,
      url:            p.url || p.detail_url || p.pdf_url || undefined,
    };
  });
}

// alarmが既に存在する場合は再作成しない（Service Worker再起動時の重複防止）
chrome.alarms.get("sumora-batch-poll", function(existing) {
  if (!existing) {
    chrome.alarms.create("sumora-batch-poll", { periodInMinutes: 0.5 });
  }
});

// 修正2: SW再起動・拡張更新時に batchRunning ロックを必ずリセット
// （SWクラッシュでロックが残ると全自動化が無音で永久停止するため）
function _resetBatchLock() {
  try {
    chrome.storage.local.set({ batchRunning: null, batchCommandId: null });
  } catch (e) { /* ignore */ }
}
chrome.runtime.onStartup.addListener(_resetBatchLock);
chrome.runtime.onInstalled.addListener(_resetBatchLock);

/**
 * ★ 2.8.294 竹内さん「新しく改善された動きちゃんと把握して／昔ののこっているのとりのぞくようにする」:
 *   拡張を読み直しても、開いているリアプロ・ITANDI のタブには古い中身が残り（裏と話せない・古い枠と古い版のまま）、
 *   DB #1653 は再開の直後に「拡張の中身が応答しない」で止まった。
 *   → 読み直し・入れ直しの時だけ、答えないタブ（＝古い中身）を読み直して新しい中身に入れ替える。答えるタブは触らない。
 *   ⚠ Chrome の更新（chrome_update）・裏の起き直しでは中身は古くならないので何もしない。
 */
async function _reloadOrphanTabsOnInstall(details) {
  try {
    var reason = details && details.reason;
    if (reason !== "update" && reason !== "install") return;
    await new Promise(function (r) { setTimeout(r, 1500); });
    var ver = "";
    try { ver = chrome.runtime.getManifest().version; } catch (_) {}
    var tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/main.php*", "https://realnetpro.com/main.php*", "https://itandibb.com/*"] });
    var reloaded = 0;
    for (var i = 0; i < (tabs || []).length; i++) {
      var t = tabs[i];
      if (!t || !t.id || t.discarded) continue;
      var isItandi = /^https:\/\/itandibb\.com/.test(String(t.url || ""));
      var p = isItandi ? await _probeItandiTab(t.id) : await _probeRealproTab(t.id);
      if (!p || p.pong || p.gone) {
        // pong ありでも、もし応答内の extVer が現在の版と違う（旧版スクリプトが残存・かつ入力中でない）なら更新する
        if (p && p.pong && !p.gone && ver && p.extVer && p.extVer !== ver && !p.fillRunning) {
          try { await chrome.tabs.reload(t.id); reloaded++; } catch (_) {}
        }
        continue;
      }
      try { await chrome.tabs.reload(t.id); reloaded++; } catch (_) {}
    }
    try { await chrome.storage.session.set({ axlx_orphan_reload: { at: Date.now(), n: reloaded, ver: ver, reason: reason } }); } catch (_) {}
    console.log("[orphan] 拡張 v" + ver + "（" + reason + "）→ 古い中身のタブを " + reloaded + " 個読み直しました");
  } catch (e) { console.warn("[orphan] タブの入れ替え失敗:", e && e.message); }
}
chrome.runtime.onInstalled.addListener(_reloadOrphanTabsOnInstall);

var BATCH_LOCK_TTL_MS = 15 * 60 * 1000; // 修正2: ロックTTL 15分

// ── スタッフモード ─────────────────────────────────────────────────────────
// スタッフが手動で拡張を使う間、自動化コマンドを無視するモード（PCごと・chrome.storage.local）。
// _pollAndRunBatch の fetch 前（= claim 前）でチェックするため、コマンドは pending のまま残り、
// 30秒以内に別PC（自動化PC）が自動的に拾う。自動化全体は止まらない。
// 消し忘れ防止のため2時間で自動OFF（TTL方式・batchRunning と同型）。
var STAFF_MODE_TTL_MS = 2 * 60 * 60 * 1000; // 2時間で自動解除

async function _isStaffModeActive() {
  try {
    var st = await chrome.storage.local.get(["staffMode", "staffModeAt"]);
    if (!st.staffMode) return false;
    var at = st.staffModeAt || 0;
    if (at && Date.now() - at > STAFF_MODE_TTL_MS) {
      // TTL失効 → 自動OFF（storage.onChanged 経由でバッジ・popup UIも同期される）
      await chrome.storage.local.set({ staffMode: false, staffModeAt: null });
      return false;
    }
    return true;
  } catch (e) {
    return false; // 読み取り失敗時は通常モード扱い（自動化を止めない）
  }
}

// ── AIXモード（2026-09-12 竹内方針）──────────────────────────────────────
// ONの間このPCは、AIXで「物件ピックアップした／物件オススメ／物件を探す」の指示が出たお客さんの
// 自動検索コマンド（automation_commands.payload.source="aix"）も claim する（pending API に ?aix=1）。
// OFFのPCは AIX 由来コマンドを claim しない＝AIXモードのPCだけが AIX に連動して動く。スタッフモードとは排他（popup 側で制御）。
async function _isAixModeActive() {
  try {
    var st = await chrome.storage.local.get(["aixMode"]);
    return !!st.aixMode;
  } catch (e) {
    return false;
  }
}

// バッジ（2026-09-25: 組み合わせは AxlxModeCore.badge の1か所。スタッフ「手動」／ブレイン×スタッフ「手脳」／AIX「AIX」／
//   ブレイン×AIX「脳」（旧「ブレイン」と同じ）／ブレイン×通常「脳通」／通常 なし）。on はスタッフが有効か（TTL 込み）
function _updateStaffModeBadge(on) {
  try {
    chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode"]).then(function(st) {
      var core = self.AxlxModeCore;
      // 2026-11-10 自動モード: 選んだ印（autoModeAt）があり、aix と読める時だけ「自動」のバッジ（v2.5.77 の「出さない」をやめる）
      var readMode = core ? core.effectiveState(st || {}, Date.now()).mode : ((st && st.aixMode) ? "aix" : "normal");
      var mode = on ? "staff" : readMode;
      var b = core ? core.badge(mode, !!(st && st.brainMode)) : { text: on ? "手動" : "", color: "#16a34a" };
      chrome.action.setBadgeText({ text: b.text });
      if (b.text) chrome.action.setBadgeBackgroundColor({ color: b.color });
    }).catch(function() { /* ignore */ });
  } catch (e) { /* ignore */ }
}

// popup のトグル操作・TTL自動解除をバッジに即時反映
chrome.storage.onChanged.addListener(function(changes, area) {
  if (area === "local" && (changes.staffMode || changes.aixMode || changes.autoModeAt || changes.brainMode)) {
    _isStaffModeActive().then(_updateStaffModeBadge);
    /**
     * ★ 2026-11-15: 自動モードに切り替えた瞬間も最新の学びを取り込む。
     *   ⚠ 指示を拾う前に切り替えただけの時も、束が古いと動き方が古いままになる。
     */
    try {
      var core = self.AxlxModeCore;
      if (!core) return;
      chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode"]).then(function (st) {
        var m = (core.effectiveState || core.readState)(st || {}, Date.now()).mode;
        if (m === core.AUTO_MODE || (!!core.AI_MODE && m === core.AI_MODE)) {
          _refreshLearnedBundleQueued(true).catch(function () {});
        }
      });
    } catch (_) {}
  }
});

// SW起動時にバッジを復元（TTL失効チェック込み）
_isStaffModeActive().then(_updateStaffModeBadge);

chrome.alarms.onAlarm.addListener(async function(alarm) {
  if (alarm.name !== "sumora-batch-poll") return;
  /**
   * ★ 2026-11-20: ロックの時刻は進み（_watchProgress）でしか延びない。引き継ぎ待ち・裏のタブ・長い休憩の間に 15分を過ぎると、
   *   旧はアラームが「古いロック」と見て2本目の一括を始め、共有の印（止める・やり直し済み）を初期化していた。
   *   → この SW で一括が生きている間はロックを延ばして終わる（SW が死んだ後の取り残しだけ上書きする）。
   */
  if (_manualBulkAlive) return;
  // ★ 2.8.265: 裏が立ち上がり直した直後（手の一括の控えがまだ新しい＝続きを待っている）は、定時の一括を割り込ませない
  try {
    var _bq = await _bulkQueueLoad();
    if (_bq && !_bq.done && _bq.beatAt && Date.now() - _bq.beatAt < 20 * 60000) return;
  } catch (_) {}
  // 1時間まったく進んでいない一括は「生きている」と見なさない（待ちが全部切れても戻らない時の最後の逃げ道）
  var _loopStale = false;
  try { _loopStale = !!(_batchWatch && _batchWatch.lastProgressAt && Date.now() - _batchWatch.lastProgressAt > 60 * 60000); } catch (_) {}
  if (_batchLoopAlive && !_loopStale) {
    try { await chrome.storage.local.set({ batchRunning: { running: true, startedAt: Date.now() } }); } catch (_) {}
    return;
  }
  var st = await chrome.storage.local.get("batchRunning");
  var lock = st.batchRunning;
  if (lock) {
    // 修正2: TTL方式 — {running:true, startedAt} 形式で15分未満なら実行中とみなす。
    // 旧boolean形式（startedAt無し）や15分超過は古いロックとして上書き実行する。
    var startedAt = (typeof lock === "object" && lock) ? lock.startedAt : 0;
    if (startedAt && Date.now() - startedAt < BATCH_LOCK_TTL_MS) return;
    console.warn("[batch] 古い batchRunning ロックを検出 → 上書き実行:", JSON.stringify(lock));
  }
  await _pollAndRunBatch();
});

// 2026-09-25: webapp-bridge の文法の誤りを直して、ウェブアプリの poll-now（キューに入れた直後の「すぐ拾って」）が
//   6週間ぶりに届くようになった。アラーム・poll-now はどちらも「ロックが無い」を見てから pending を取りに行き、
//   ロックは取った後で書くので、同じ PC で間を置かずに2回呼ばれると別々のコマンドを2本同時に走らせうる
//   （例: itandi とレインズのボタンを続けて押す）。拾っている最中（ロックを書くまで）は2本目を始めない。
var _pollClaimInFlight = false;
// 2026-11-10 自動モードの回の間隔（対数正規・12操作ごとに休憩）。1つの回の中で持ち回る
var _autoPacer = null;
// 自動モードで回している時の「続けて動き始めた時刻」（90分で小休憩）。0＝回していない
var _autoWorkedSince = 0;
// 2026-11-11 竹内さん「90分働いたら休憩があるのが普通」: 手の一括検索（AIXモードの帯）で働き続けた時間（休憩で数え直す）
var _manualBulkWorkedSince = 0;
var _autoModeOn = false;

/**
 * 2026-11-10 自動モードの勤務時間のゲート（auto-run.js の workGate）。
 *   JST 9:00〜21:00 の間だけ・12:00〜13:00 は休憩・土日は動かない・90分続いたら小休憩。
 *   自動モードで拾った時に1回見る（開いていなければ指示を拾わない＝サーバーの pending は残る）。
 *   戻り値: { open, reason, resumeAt }
 */
function _autoWorkGate() {
  var A = self.AxlxAutoRun;
  if (!A || !A.workGate) return { open: true, reason: null, resumeAt: null };
  var g = A.workGate(Date.now());
  if (!g.open) return g;
  // 90分続けて動いていたら小休憩（休憩の後は数え直し）
  if (_autoWorkedSince && A.continuousRestDue(_autoWorkedSince, Date.now())) {
    var t = Date.now() + (A.WORK_REST_MS || 600000);
    console.log("[batch] 自動モード: 90分続いたので小休憩（" + new Date(t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) + " まで）");
    _autoWorkedSince = 0;
    return { open: false, reason: "continuous_rest", resumeAt: t };
  }
  if (!_autoWorkedSince) _autoWorkedSince = Date.now();
  return { open: true, reason: null, resumeAt: null };
}

async function _pollAndRunBatch() {
  /**
   * ★ 2.8.295 コード調べ（割り込み経路の洗い出し・高1）: アラームは _manualBulkAlive で止めていたが、
   *   ウェブアプリの「すぐ拾って」（axlx-poll-now）はここへ直に来て、一括の途中（並べ替え・リセット・次客の入力）に
   *   別の指示を拾い、ページの読み直し・別客の入力まで始め得た。→ 一括中・邪魔しない窓の間は拾わない（指示はサーバーに残る）。
   */
  if (_manualBulkAlive || _quietNow()) {
    _quietDefer("poll_batch", _manualBulkAlive ? "manual_bulk" : "");
    return;
  }
  if (_pollClaimInFlight) {
    console.log("[batch] 別の呼び出しが pending を拾っている最中 → 今回は見送り（次のアラームで拾う）");
    return;
  }
  _pollClaimInFlight = true;
  try {
    // スタッフモード中は pending をclaimしない（fetch前に離脱）。
    // コマンドは pending のまま残り、次の30秒ポーリングで別PCが拾うため自動化は継続する。
    if (await _isStaffModeActive()) {
      return;
    }
    // 修正9: pending ポーリングに10秒タイムアウト / 修正10: 共有シークレットヘッダー
    // 2026-09-25: どの出どころを拾うかは AxlxModeCore.behavior の1か所から読む（claimCommands / claimAix / claimBrainCommands）。
    //   AIXモードのPCだけが AIX 由来（source=aix・auto_schedule）を受け取る（?aix=1）。
    //   竹内「チェックした物の一括検索。拡張ツールでブレインモードに選択していたら連動して検索。ブレインモードのみで連動」:
    //   ブレインが ON の PC（スタッフ以外）だけがウェブの AIXツールの一括検索（source=web_brain）を受け取る（?brain=1）
    // 2026-11-10 v2.5.94: autoModeAt（自動モードを選んだ印）も読む。
    //   旧はここで読んでおらず、effectiveState が「選んだ印が無い」と見て mode=normal に落とし、
    //   自動モードを選んでいても claimCommands=false で指示を一切拾えなかった（＝自動が来ない原因）
    var _modeRaw = await chrome.storage.local.get(["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode"]);
    var _core = self.AxlxModeCore;
    // v2.5.77: 光って選択するモード（GUIDE_ONLY）の間は effectiveBehavior が受け取りを全部 false にする＝サーバーに取りに行かない
    var _modeSt = _core ? (_core.effectiveState || _core.readState)(_modeRaw, Date.now()) : { mode: "normal", brain: !!_modeRaw.brainMode };
    var _bh = _core ? (_core.effectiveBehavior || _core.behavior)(_modeSt.mode, _modeSt.brain) : { claimCommands: false, claimAix: false, claimBrainCommands: false };
    if (!_bh.claimCommands) return;
    // 2026-11-10 自動モードの勤務時間のゲート（JST 9〜21時・12〜13時は休憩・土日なし・90分で小休憩）。
    //   開いていない時は指示を拾わない（pending のまま残る＝時間内に別の PC か次の見回りが拾う）。サイトへのアクセスは増えない
    _autoModeOn = (_modeSt.mode === (_core && _core.AUTO_MODE ? _core.AUTO_MODE : "aix"));
    if (_autoModeOn) {
      var _wg = _autoWorkGate();
      if (!_wg.open) {
        try { await chrome.storage.local.set({ autoWorkGate: { open: false, reason: _wg.reason, resumeAt: _wg.resumeAt, at: Date.now() } }); } catch (_) {}
        console.log("[batch] 自動モードの勤務時間の外（" + _wg.reason + "）→ 今回は拾わない");
        return;
      }
      try { await chrome.storage.local.set({ autoWorkGate: { open: true, reason: null, resumeAt: null, at: Date.now() } }); } catch (_) {}
      /**
       * ★ 2026-11-15 竹内さん「録画から画像学習したのを自動に動き方を学ばせるだけなのになぜ止まる」:
       *   ⚠ 実測: 束に画面位置 n≥3 が33欄あっても `read_count=0`（拡張が取っていない）。
       *     学習→束までは動くのに、**自動が指示を拾う直前に最新の学びを取り直していなかった**
       *     （5分ポーリング任せ＝手が止まる原因）。
       *   → **自動が指示を拾う前に必ず最新の束を取り込む**（force）。
       *     失敗しても検索は止めない（古い束のまま動く方が、何もしないよりマシ）。
       */
      /**
       * ★ 2026-11-17 統括Pro「学習しても自動が強化されない」:
       *   旧は指示拾いのたびに force 取込 → read_count が水増し（実測120）し、
       *   「読んだ」だけで改善済みに見えた。改善→自動の切れ目が測れなくなる。
       *   → needs_auto／screen空／版不明の時だけ force。それ以外は軽い版確認。
       */
      try {
        await _learnRefreshForAutofill();
      } catch (_) { /* 学びが取れなくても指示は拾う */ }
    }
    var _qs = [];
    if (_bh.claimAix) _qs.push("aix=1");
    if (_bh.claimBrainCommands) _qs.push("brain=1");
    // v2.5.48: リアプロのタブがログインの画面等（main.php が1つも無い）なら rp=0 → サーバーがリアプロを含む手の命令を少しの間ほかの PC に譲る
    //   （2026-09-30 YUMA の手の命令が2回ともログイン切れの PC に渡って AXLX_TAB_DEAD）。タブを読むだけ・サイトには触らない
    /**
     * 2026-11-12 竹内さん「今リアプロスタンバイしていない時も勝手に自動検索おこなわれていないか？」:
     *   調べたら**動いていた**（26時間で121件・その120件が `AXLX_NO_TAB: realnetpro のタブが開いていません`
     *   で約60秒おきに失敗し続けていた）。
     *   原因は2つ: ① 拡張の `realproReady` が「タブが無い」時 **null** を返していて、呼ぶ側は
     *   `=== false` の時だけ rp=0 を付けるので**何も付かなかった**（＝リアプロを使えない PC が拾っていた）。
     *   ② サーバー側の `deferForRealproNotReady` は **web_brain だけ**を見ていて、
     *   **自動便（auto_schedule）は rp=0 でも渡していた**。
     *   → ①は batch-guard.js で false に（修正済み）。②はここで **リアプロを含む命令は rp=0 の PC に渡さない**
     *     ようにサーバーを直した（app/lib/automation-sources.ts）。
     *   この PC でリアプロを使えない時は、そもそも自動の回を**拾わない**ようにもする（二重の歯止め）。
     */
    var _tabsNow = [];
    try { _tabsNow = await chrome.tabs.query({}); } catch (_) {}
    var _rpReady = null;
    try {
      if (self.AxlxBatchGuard && self.AxlxBatchGuard.realproReady) _rpReady = self.AxlxBatchGuard.realproReady(_tabsNow);
    } catch (_) {}
    if (_rpReady === false) {
      _qs.push("rp=0");
      /**
       * 2026-11-12: リアプロを使えない PC は、**リアプロを含む自動便は拾わない**。
       *   ⚠ 拾わないだけで命令は消さない（pending のまま＝リアプロを開いている別の PC が拾う）。
       *   ITANDI だけの命令は今まで通り拾う。
       */
      if (_autoModeOn) {
        console.log("[batch] 自動モードだがリアプロのタブが無い → リアプロを含む指示は拾わない（pending のまま・別の PC が拾う）");
        try { await chrome.storage.local.set({ autoWorkGate: { open: false, reason: "no_realpro_tab", resumeAt: null, at: Date.now() } }); } catch (_) {}
        return;
      }
    }
    // 2026-09-30 v2.5.42 竹内「お客さん毎に…次のお客さんに移る等の動きで。また動き方もロボットみたいじゃなくて人間のように」:
    //   1人1コマンド（AIXツールの一括検索・午前の便）は、前の人を終えてから人がお客様を開き直す間（auto-run.js nextCommandGapMs）を置いてから拾う。
    //   ⚠ /pending は取った時点で running にする（claim）ので、間は取りに行く**前**に見る（コマンドは pending のまま＝他の PC が拾ってもよい）。
    //   10分より先の値（時計のずれ・古い値）は信じない。サイトへのアクセスは増えない
    var _gapSt = await chrome.storage.local.get(["batchNextNotBefore"]);
    var _nb = Number(_gapSt && _gapSt.batchNextNotBefore) || 0;
    if (_nb > Date.now() && _nb - Date.now() < 10 * 60 * 1000) {
      console.log("[batch] 前のお客様からの間（あと " + Math.round((_nb - Date.now()) / 1000) + "秒）→ 次の見回りで拾う");
      return;
    }
    /**
     * ★ 2.8.141 実測（search_audits 1545/1546）: 人が始めた自動検索の7秒後に自動便を拾い、同じタブで2本が重なって両方止まった。
     *   → 人の回が開いている間・ページで入力が進んでいる間は拾わない（pending のまま次の見回りで拾う）。
     */
    if (self.AxlxBatchGuard && self.AxlxBatchGuard.claimBlockedByHumanRun) {
      var _humanRun = _openHumanRun(null);
      var _rpProbe = null;
      if (!_humanRun) {
        try {
          var _rpTab = self.AxlxBatchGuard.pickRealproTab(_tabsNow);
          if (_rpTab && _rpTab.id != null) _rpProbe = await _probeRealproTab(_rpTab.id);
        } catch (_) { _rpProbe = null; }
      }
      var _claimBlock = self.AxlxBatchGuard.claimBlockedByHumanRun(_humanRun, _rpProbe);
      if (_claimBlock) {
        console.log("[batch] " + self.AxlxBatchGuard.reasonJa(_claimBlock) + " → 今は指示を拾わない（pending のまま）"
          + (_humanRun ? " customer=" + String(_humanRun.property_customer_id || "-").slice(0, 8) : ""));
        return;
      }
    }
    // 2026-09-29 v2.5.40: 拾った拡張の版と PC を渡す（サーバーが claim した行に残す＝「どの版が拾った・見送ったか」を DB で見分ける。
    //   9/29 16:32 の午後の便の見送りは v2.5.38 より前の拡張だったが、版の記録が search_audits にしか無く後から推すしかなかった）
    var res = await _timedFetch("pending", SUMORA_BATCH_API + "/api/automation/pending" + (_qs.length ? "?" + _qs.join("&") : ""), {
      cache: "no-store",
      headers: Object.assign({ "x-ext-version": _extVersion() || "", "x-ext-install": (await _snapInstallId()) || "" }, await _getAutomationKeyHeader()),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      // 修正: pending API のHTTPエラーを無音スキップせず可視化する
      // （SUPABASE_SERVICE_ROLE_KEY 未設定による全500がデバッグ不能だった）
      console.warn("[batch] pending API HTTP " + res.status);
      try {
        await chrome.storage.local.set({ lastPollError: { status: res.status, at: Date.now() } });
      } catch (e2) { /* ignore */ }
      return;
    }
    try { await chrome.storage.local.set({ lastPollError: null }); } catch (e2) { /* ignore */ }
    var json = await res.json();
    // 2026-10-02 v2.5.69: サーバーの一時停止（automation_settings.paused）を覚える＝popup の帯に「⏸ 自動の物件検索は一時停止中」を出す（新しい口は作らない）
    try { await chrome.storage.local.set({ autoSearchPaused: !!(json && json.paused), autoSearchPausedAt: Date.now() }); } catch (e3) { /* ignore */ }
    if (!json.command) return;
    var cmd = json.command;
    // 2026-09-24 竹内「ブレインモードにしているのに 11:00 の自動モードが連動していた。ブレインモードならブレインモードのままで、
    //   AIX モード（自動便）は連動されない」: ブレインモード中は時刻起動の自動便（auto_schedule）を実行しない。
    //   pending のまま残すと後でモードを戻した時に古い便が走るので、見送りとして閉じる（画面の履歴に理由が残る）
    // 2026-09-25: ブレインが独立の切り替えになった後も同じ（AxlxModeCore.behavior の runAutoSchedule = AIX かつ ブレインOFF）。
    //   自動便は ?aix=1 の PC（AIX連動）にしか届かないので、ここに来るのは ブレイン×AIX の時だけ（旧「ブレイン」と同じ動き）。
    // 2026-09-29 竹内「ブレインの AIX モードで午前11時頃と午後17時頃の一括検索が行われていない」: 9/28・9/29 の午前の便（38・39人）が全部ここで見送りになっていた。
    //   今は runAutoSchedule（mode-core）が false の時だけ見送る＝ブレイン×AIX でも走る
    if (cmd.command_type !== "stop_all" && cmd.payload && cmd.payload.source === "auto_schedule" && _bh.runAutoSchedule === false) {
      console.log("[batch] ブレインモード中 → 自動便を見送り: " + cmd.id);
      // 2026-09-29 v2.5.40: 見送った拡張の版も書く（今の版ではここに来ない＝この文が出たら古い版が動いている）
      await _updateBatchCommand(cmd.id, { status: "cancelled", error_message: "ブレインモード中のため自動便（AIX連動）は実行しない（拡張 v" + (_extVersion() || "?") + "）", completed_at: new Date().toISOString() });
      return;
    }
    // Fix 6: stop_all は batchRunning ロック中でも即時にフラグをセットする。
    // 既存の _runBatchSearch 冒頭でも処理されるが、ここで先行してフラグを立てることで
    // 実行中バッチへのシグナル到達を早める。
    if (cmd.command_type === "stop_all") {
      console.log("[batch] Fix6: stop_all を pending から検出 → _batchShouldStop = true");
      _batchShouldStop = true;
      await chrome.storage.local.set({ batchStopRequested: true });
      await _bulkOnStop("stop_all_pending"); // ★ 2.8.274
      // ロック中の場合はコマンドを完了扱いにして終了（_runBatchSearch を呼ばない）
      var lockSt = await chrome.storage.local.get("batchRunning");
      if (lockSt.batchRunning) {
        await _updateBatchCommand(cmd.id, { status: "done", completed_at: new Date().toISOString() });
        return;
      }
    }
    // 修正④b: コマンド受信時にポップアップを開き、スタッフに実行中を通知する。
    // chrome.action.openPopup() は Chrome 127 未満またはユーザージェスチャなし環境で失敗するため
    // try/catch でラップし、失敗時は赤バッジ '!' を 10秒表示してアイコンクリックを促す。
    // popup.js が chrome.storage.session で読むため session に書く。
    // customerId は customer_ids の先頭要素（ポップアップで顧客を自動選択するため）。
    try {
      await chrome.storage.session.set({
        pendingPopupCmd: {
          id: cmd.id,
          command_type: cmd.command_type,
          customerId: (cmd.customer_ids && cmd.customer_ids.length > 0) ? cmd.customer_ids[0] : null,
        }
      });
    } catch (_sessionErr) { /* session storage 非対応環境では無視 */ }
    try {
      await chrome.action.openPopup();
    } catch (_openPopupErr) {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#e74c3c' });
      setTimeout(function() { chrome.action.setBadgeText({ text: '' }); }, 10000);
    }
    // 修正2: ロックを {running, startedAt} 形式で保存（TTL判定用）
    await chrome.storage.local.set({
      batchRunning: { running: true, startedAt: Date.now() },
      batchCommandId: cmd.id,
    });
    // ロックを書いたので、ここから先の2本目はロックで止まる（_pollClaimInFlight は拾う間だけ）
    _pollClaimInFlight = false;
    // 2026-09-29 v2.5.40 見張り: この SW で一括の回が動いている印（止まりの写真・ロックの延長・帯の「一括検索中」）
    _batchLoopAlive = true;
    _watchSet({ commandId: String(cmd.id), batchStartedAt: Date.now(), customerId: null, customerName: null, site: null, pass: null, waitingFor: "お客様の読み込み" });
    try {
      await _runBatchSearch(cmd);
    } catch (e) {
      await _updateBatchCommand(cmd.id, { status: "error", error_message: String(e) });
    } finally {
      _searchOverrideLink = null; // 2026-09-27 上書きの回の印はこのコマンドの間だけ（止めた・失敗した時も消す）
      _batchLoopAlive = false;
      _watchClear(); // 2026-09-29 v2.5.40 見張りを消す＝帯は「待機中」・止まりの写真も撮らない
      // 2026-09-27 自動便の指定（午後の便の1ページ・更新順等）もこのコマンドの間だけ（後の手動の検索に残さない）
      try { if (self.AxlxAutoRun) await chrome.storage.local.remove(self.AxlxAutoRun.STORAGE_KEY); } catch (_) {}
      // 2026-09-30 v2.5.42 1人1コマンドの回（AIXツールの一括検索・午前の便）の後は、次のお客様を拾うまで人の間を置く（上の _gapSt）
      var _nextGap = null;
      try {
        var _src = cmd.payload && cmd.payload.source;
        if (cmd.command_type !== "stop_all" && (_src === "web_brain" || _src === "auto_schedule") && (cmd.customer_ids || []).length === 1 && self.AxlxAutoRun && self.AxlxAutoRun.nextCommandGapMs) {
          _nextGap = self.AxlxAutoRun.nextCommandGapMs();
          console.log("[batch] 次のお客様まで " + Math.round(_nextGap / 1000) + "秒の間");
        }
      } catch (_) {}
      await chrome.storage.local.set({ batchRunning: null, batchCommandId: null, batchNextNotBefore: _nextGap ? Date.now() + _nextGap : 0 });
    }
  } catch (e) {
    // MV3 Service Worker起動直後の一時的なfetch失敗は無視（次の30秒ポーリングで自動回復）
    console.warn("[batch] poll error (transient):", e.message || e);
  } finally {
    _pollClaimInFlight = false;
  }
}

async function _runBatchSearch(command) {
  // v2.5.77: 光って選択するモードの間は一括検索のコマンドを動かさない（受け取りも止めている・二重の歯止め）。止めるコマンドだけ通す
  if (_guideOnly() && command && command.command_type !== "stop_all") {
    console.warn("[batch] 光って選択するモードのため一括検索のコマンドを動かさない id=" + command.id);
    try { await _updateBatchCommand(command.id, { status: "cancelled", error_message: "guide_only（拡張は光って選択するモード）", completed_at: new Date().toISOString() }); } catch (_) {}
    return;
  }
  // ── stop_all: スマホのストップボタンから DB 経由で届いたストップコマンド ──
  if (command.command_type === "stop_all") {
    console.log("[batch] stop_all コマンド受信 → バッチを中断");
    _batchShouldStop = true; // Fix 2: 同期フラグも立てる
    await chrome.storage.local.set({ batchStopRequested: true });
    await _bulkOnStop("stop_all"); // ★ 2.8.274
    await _updateBatchCommand(command.id, { status: "done", completed_at: new Date().toISOString() });
    return;
  }

  // バッチ開始時にストップフラグをクリア（前回の残留を防ぐ）
  _batchShouldStop = false; // Fix 2: 同期フラグもリセット
  await chrome.storage.local.set({ batchStopRequested: false });
  // 2026-09-29 見張り: 前の回の「止める」は持ち越さない（まだログインが切れていれば、この回の最初の検索でまた見張りが止める）
  _watchStop = null;
  _watchSkipped = [];
  /** ★ 2.8.214: AIX／自動便も古い page-script のまま動かさない */
  try {
    var _pfB = await _ensureRealproPageFresh("batch_cmd");
    console.log("[batch] page-fresh", _pfB);
  } catch (_) {}
  try { await _refreshLearnedBundleQueued(true); } catch (_) {}

  // ── scrape_and_compare: WebApp（リアプロボタン）からのスクレイプ比較依頼 ────
  if (command.command_type === "scrape_and_compare") {
    await _updateBatchCommand(command.id, { status: "running" });
    try {
      var payload = command.payload || {};
      await _scrapeAndCompareForCustomer({
        customer_id: payload.customer_id,
        customer_name: payload.customer_name,
        is_wide: payload.is_wide || false,
        conditions: payload.conditions || {},
      });
      await _updateBatchCommand(command.id, { status: "done", completed_at: new Date().toISOString() });
    } catch (scrapeErr) {
      await _updateBatchCommand(command.id, { status: "error", error_message: String(scrapeErr) });
    }
    return;
  }

  // ── property_scrape: 指定顧客の物件をスクレイプして比較API に渡す ──────────
  if (command.command_type === "property_scrape") {
    await _updateBatchCommand(command.id, { status: "running" });
    try {
      var scrapeCustomersRes = await _fetchCustomerListWithRetry(SUMORA_BATCH_API + "/api/property-customers", "scrape");
      if (!scrapeCustomersRes.ok) throw new Error("顧客データ取得失敗");
      var scrapeAllCustomers = await scrapeCustomersRes.json();
      var scrapeCustomer = Array.isArray(scrapeAllCustomers) && command.customer_ids && command.customer_ids.length > 0
        ? scrapeAllCustomers.find(function (c) { return command.customer_ids.indexOf(String(c.id)) !== -1; })
        : null;
      if (!scrapeCustomer) throw new Error("対象顧客が見つかりません (customer_ids=" + (command.customer_ids || []).join(",") + ")");
      await _scrapeAndCompareForCustomer(scrapeCustomer);
      await _updateBatchCommand(command.id, { status: "done", completed_at: new Date().toISOString() });
    } catch (scrapeErr) {
      await _updateBatchCommand(command.id, { status: "error", error_message: String(scrapeErr) });
    }
    return;
  }

  // ── 通常バッチ検索（既存処理）────────────────────────────────────────────
  var customersRes = await _fetchCustomerListWithRetry(SUMORA_BATCH_API + "/api/property-customers", "batch");
  if (!customersRes.ok) throw new Error("顧客データ取得失敗");
  var allCustomers = await customersRes.json();

  var targets;
  if (command.customer_ids && command.customer_ids.length > 0) {
    targets = allCustomers.filter(function(c) {
      return command.customer_ids.indexOf(String(c.id)) !== -1;
    });
  } else {
    var threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    var now = Date.now();
    targets = allCustomers.filter(function(c) {
      if (c.status === "new_inquiry") return true;
      if (c.status === "hot") return true;
      if (c.status === "property_search") {
        if (!c.last_property_sent_at) return true;
        return now - new Date(c.last_property_sent_at).getTime() > threeDaysMs;
      }
      return false;
    });
  }

  // 2026-09-30 v2.5.42 竹内「リアプロと itandi、お客さんそれぞれ同時に完了するようにする。YUMA ならリアプロと itandi 完了して、次のお客さんに移る」:
  //   1コマンドに両サイトがある時（自動便・AIXツールの一括検索の「リアプロ＋itandi」）は、お客様1人ずつ リアプロ → ITANDI の順に終えてから次のお客様へ
  //   （下の二重ループ＝お客様 → サイト。サイトごとに全員を回さない）。並びはここ1か所（auto-run.js orderSites）
  var sites = (self.AxlxAutoRun && self.AxlxAutoRun.orderSites) ? self.AxlxAutoRun.orderSites(command.sites || ["reins"]) : (command.sites || ["reins"]);
  // 修正5: is_wide をキュー経路（trigger API → payload.is_wide）から伝搬
  var batchIsWide = !!(command.is_wide || (command.payload && command.payload.is_wide));
  // 2026-12-28 ■9〜■12: サーバーの次の手（SEARCH_NEXT_STEP）。enabled:true の時だけサーバー駆動に切り替える（下のお客様ループの直前で確認）。
  var _nextStepEnabled = false;
  // 2026-09-19 竹内「毎日11:00に…／17:00に今日出た新規物件を…（更新順・1ページだけ）」:
  //   時刻起動の自動便（/api/cron/auto-property-search が積む payload.source="auto_schedule"）だけ、
  //   更新日・並び順・ページ数を payload の指定で上書きする。手動の一括検索は今までどおり。
  var autoSched = (command.payload && command.payload.source === "auto_schedule") ? command.payload : null;
  if (autoSched) {
    console.log("[batch] 自動便 mode=" + autoSched.mode + " 更新日=" + autoSched.rp_update_days + " 並び=" + autoSched.sort + " ページ上限=" + autoSched.max_pages + " サイト=" + sites.join(","));
  }
  // 2026-09-27 竹内「ITANDI もおねがい」: 自動便の指定（popup・bulk-dl・itandi-bulk-dl へ storage で渡す）とサイトの飛ばし・間（auto-run.js）
  var _AR = self.AxlxAutoRun || null;
  var _autoOpts = (_AR && autoSched) ? _AR.optsFromPayload(autoSched) : null;
  try { if (_AR) await chrome.storage.local.remove(_AR.STORAGE_KEY); } catch (_) {}
  var _arMem = null; // 2026-09-30 v2.5.43 自動便の指定・止める線の写し（同時の回はサイトごとに by_site へ）
  var _autoSkipped = []; // ITANDI のタブが無くて飛ばしたお客様
  var _siteAttempts = 0; // 実際に回したお客様×サイトの数（全部失敗の判定に使う）
  // 2026-09-25 竹内「更新日も拡張ツールと連動」: payload の rp_update_days は出どころを問わず使う（_buildBatchConditions）。
  //   AIXツールの一括検索（web_brain）はサーバーが1人ごとに計算して積む（rp-update-days.ts）。並び順・ページ数は自動便だけ
  var cmdPayload = command.payload || null;
  var isWebBrain = !!(cmdPayload && cmdPayload.source === "web_brain");
  if (isWebBrain) {
    console.log("[batch] AIXツールの一括検索（ブレイン）: 更新日=" + (cmdPayload.rp_update_days || "指定なし") + " 広げて=" + batchIsWide);
    // 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する」: サーバー（search-widen-chain）が積んだ「自動で広げて」の回
    if (cmdPayload.chain) console.log("[batch] 🔎 ピンポイントで通す物件が " + cmdPayload.chain.pass_count + " 件（" + (cmdPayload.chain.kind === "new" ? "新規は" + cmdPayload.chain.threshold + "件未満" : "新着・追加は0件") + "）→ 自動で広げて検索（1回だけ）");
  }
  // 2026-09-27 竹内「『大正駅で検索する』なら駅は大正駅だけで検索…拡張ツールの一時調整の部分で合わせる形」:
  //   AIXツールのメモ欄の検索の指示（payload.search_override）は web_brain の回だけ・この回だけお客様の写しに重ねる
  //   （お客様の登録の条件・拡張に保存した一時調整は書き換えない。popup には axlx-switch-customer の searchOverride で渡す＝_batchAutofill）
  //   v2.5.37: AIX の検索（source=aix）にも重ねる＝ブレインが「今回だけ」と決めたお客様の言い直し（登録の条件は直さない回）
  var searchOverride = (cmdPayload && self.AxlxSearchOverride && self.AxlxSearchOverride.sourceAllows(cmdPayload.source)) ? self.AxlxSearchOverride.sanitize(cmdPayload.search_override) : null;
  if (searchOverride) console.log("[batch] AIXツールのメモの一時調整（この回だけ）: " + self.AxlxSearchOverride.describe(searchOverride));
  // 2026-09-27 案A: この回の merge-pdfs に search_command_id を付ける（判定も上書きで）。上書きの無いコマンドは付けない
  _searchOverrideLink = searchOverride ? { commandId: String(command.id), customerIds: targets.map(function (c) { return String(c.id); }) } : null;
  await _updateBatchCommand(command.id, {
    status: "running",
    total_customers: targets.length,
    processed_customers: 0
  });
  /** ★ 2.8.217: キュー一括の誰・何件・次客を枠へ */
  var _qNames = targets.map(function (c) { return String((c && c.customer_name) || "?"); });
  try {
    // ★ 2.8.348: 開始直後から1人目を把握（止めてリセット後の「まだ把握していない」を防ぐ）
    await _publishBulkGrasp({
      total: targets.length,
      index: 1,
      currentName: _qNames[0] || "",
      currentId: targets[0] && targets[0].id != null ? String(targets[0].id) : "",
      nextName: _qNames[1] || "",
      nextId: targets[1] && targets[1].id != null ? String(targets[1].id) : "",
      names: _qNames,
      waitingFor: null,
      nextMove: "条件を1つずつ入れる",
      currentAction: "1人目の条件を準備している最中",
    });
  } catch (_) {}

  var batchErrors = []; // 修正12: サイト別の失敗を集約してサーバーへ可視化する
  _busyRetried = new Set(); // 2.8.128 busy_other_customer で断られたお客さんを最後に1回だけやり直す（一括ごと）

  // 2026-09-30 v2.5.43 1人×1サイトの回（地域→駅の2パスを含む）。順の回も同時の回もここを通る（var はこの関数の中だけ＝2本が並んでも混ざらない）。
  //   laneMode=true の時は見張り（_batchWatch.lanes[site]）・待ち手・時間切れがこのサイトだけで閉じる（片方の失敗がもう片方を止めない）
  //   返り: { cancelled }（止める要求＝呼び出し元が命令を cancelled にする）／{ skipped }（見張りが止めたサイト）
  async function _runSiteLane(customer, batchSite, laneMode, laneNote, laneWide) {
    // 2026-12-28 ■11: サーバーの次の手（is_wide）をこの1人×1サイトに反映する。指定が無ければ命令の広げてのまま
    var _laneWide = (laneWide == null) ? batchIsWide : !!laneWide;
    // 2026-09-29 見張り: ログイン切れ・サイトのエラーで見張りが止めたサイトは、次のお客様の境目から見送る（1人ずつの失敗の知らせは出さない）
    if (_watchSkipSite(customer, batchSite)) return { skipped: true };
    // ★ 2.8.354: 地域・駅なしは一括バッチでも飛ばす（場所なし全件を防ぐ）
    if (!_bulkCustomerHasSearchablePlace(customer)) {
      console.warn("[batch] 地域・駅の指定なし → 飛ばす: " + ((customer && customer.customer_name) || "?") + " / " + batchSite);
      try {
        if (typeof laneNote === "function") laneNote("bulk_skip_no_place");
      } catch (_) {}
      return { skipped: true, why: "no_place" };
    }
    _siteAttempts++;
    // area_mode='both': 地域（ward）と駅（station）を別々に2回検索・送信
    var areaModePasses = (customer.area_mode === 'both') ? ['ward', 'station'] : [null];
    // B3修正: both顧客は各パスの0件通知を抑制し、ループ後に合計0件なら1回だけ通知する
    var _isMultiPass = areaModePasses.length > 1;
    var _totalPassCount = 0;
    var _passFailed = 0; // 2026-09-25: 失敗・5分の待ち切れのパスの数（全部だめなら「0件」ではなく「検索できなかった」と送る）
    var _passCountUnknown = 0; // 2026-09-27 v2.5.30: 件数の分からない完了（送信エラー等）のパスの数
    var _searchRecorded = false; // 2026-09-27 v2.5.32: 検索日の記録は検索を押せた回だけ（お客様×サイトで1回）
    // 2026-12-05/06: 条件の段。condition_tiers は ?id= にしか付かないので、段の判断の前に読み直す。
    //   間取り・広さの載せ直しは _batchAutofill 内（tierRank）で行う（読み直しで上書きされないように）。
    var _laneCustRaw = customer;
    var _laneTier = null;
    try {
      _laneCustRaw = await _refreshCustomerBeforeSearch(customer, batchSite);
      var _laneRl = _lastCustomerReload;
      if (_laneRl && !_laneRl.ok && customer && customer.id != null && String(_laneRl.cid) === String(customer.id)) {
        throw new Error("AXLX_API_RELOAD_FAILED: 条件を最新に読み直せませんでした（" + String(_laneRl.why || "-").slice(0, 40) + "）→古い条件では検索せず飛ばしました");
      }
      customer = _laneCustRaw;
      if (self.AxlxConditionTiers) {
        _laneTier = self.AxlxConditionTiers.apply(_laneCustRaw, 1);
        customer = _laneTier.customer || _laneCustRaw;
      }
    } catch (e) {
      if (e && /AXLX_API_RELOAD_FAILED/.test(String(e.message || e))) throw e;
      _laneTier = null; customer = _laneCustRaw;
    }
    var _ranksQueue = [1];
    for (var _ri = 0; _ri < _ranksQueue.length; _ri++) {
      if (_ri === 1) {
        try {
          if (!(self.AxlxConditionTiers && _laneTier && _laneTier.hasRetry)) break;
          console.log("[batch] 第1希望 " + _totalPassCount + "件 < " + _laneTier.minResults + " → 第2希望で検索し直し（次客と同じリセット→読み直し→入れ） customer=" + (_laneCustRaw && _laneCustRaw.id));
          _laneTier = self.AxlxConditionTiers.apply(_laneCustRaw, 2);
          customer = _laneTier.customer || _laneCustRaw;
          // 地図 b_tier2: 次のお客さんへ移る時と同じ。送付後リセット済みなら入れ前は見送り、未了ならリセットしてから入れる
          if (batchSite === "realnetpro") {
            var _skipLaneT2 = "";
            try {
              var _lpLane = self._axlxLastPsReset;
              if (_lpLane && _lpLane.ok && String(_lpLane.cid) === String(customer.id) && Date.now() - Number(_lpLane.at || 0) < 20 * 60 * 1000) {
                _skipLaneT2 = "第1希望の送付後リセット済み";
              }
            } catch (_) { _skipLaneT2 = ""; }
            if (!_skipLaneT2) {
              try {
                var _rbfLane = await _resetBeforeFill(customer, null);
                if (_rbfLane && (_rbfLane.stop || (!_rbfLane.ok && !_rbfLane.skipped))) {
                  console.warn("[batch] 第2希望の入れ前リセットで止めた customer=" + (customer && customer.id));
                  return { cancelled: true };
                }
              } catch (_) {}
            } else {
              console.log("[batch] 第2希望の入れ前リセット見送り: " + _skipLaneT2);
            }
          }
          try {
            var _qlmT2 = self._axlxQueueLoopMeta || null;
            if (_qlmT2) {
              await _publishBulkGrasp({
                total: _qlmT2.total, index: _qlmT2.index,
                currentName: _qlmT2.currentName || customer.customer_name || "",
                nextName: _qlmT2.nextName || "", names: _qNames,
                tierLabel: "第2希望",
                nextIsTier2: false,
                nextMove: "第2希望の条件をAPIから読み直して入れる",
                waitingFor: "第2希望で検索し直し",
              });
            }
          } catch (_) {}
        } catch (_) { break; }
      }
    for (var k = 0; k < areaModePasses.length; k++) {
      if (k > 0) {
        // 地域→駅の切り替えインターバル（5〜10秒）
        var _betweenModeDelay = 5000 + Math.floor(Math.random() * 5000);
        console.log("[batch] both顧客: 地域→駅 切り替え待機 " + _betweenModeDelay + "ms");
        await new Promise(function(r) { setTimeout(r, _betweenModeDelay); });
      }
      var effectiveCustomer = areaModePasses[k]
        ? Object.assign({}, customer, { area_mode: areaModePasses[k] })
        : customer;
      // 2026-09-29 v2.5.41 更新日の計画（payload.update_days_plan・前回の検索から空いた時間を覆う所まで広げた値）をこのお客様の分に写す。
      //   計画の無い命令は元の payload のまま（今までどおり）
      var _custPayload = (_AR && _AR.payloadForCustomer) ? _AR.payloadForCustomer(cmdPayload, effectiveCustomer.id) : cmdPayload;
      if (_custPayload && _custPayload._update_days) console.log("[batch] 更新日の計画: " + (_custPayload._update_days.days ? _custPayload._update_days.days + "日以内" : "指定なし") + (_custPayload._update_days.widened ? "（前回の検索から" + _custPayload._update_days.gap_hours + "時間・広げた）" : "") + " customer=" + effectiveCustomer.id);
      // 2026-09-29 v2.5.41 竹内「一度送ったことがある物件はダウンロードもしないように」: このお客様の送付済みの部屋を読んでおく（スタッフモードは読まない＝選ばない物を作らない）
      await _loadSentRooms(effectiveCustomer.id, batchSite);
      // 2026-09-30 v2.5.44 お客様ごとの計画（plan_by_customer[id]: 状態・並び・止める線・ページ）
      if (_custPayload && _custPayload._plan) console.log("[batch] 計画: " + (_custPayload._plan.state || "-") + " 並び=" + (_custPayload._plan.sort || "-") + " 止める線=" + _custPayload._plan.stop_at_last + " ページ=" + (_custPayload._plan.max_pages || "-") + " customer=" + effectiveCustomer.id);
      // 検索の点検: この1回（お客様×サイト×パス）の記録を始める（ブレインの時だけ・それ以外は null）
      // 2026-12-05: 段がある時は pass=tier1/tier2（地域→駅の both より段の印を優先＝毎日の数え用）
      var _batchAudit = await _auditBegin({
        site: batchSite, customer_id: effectiveCustomer.id, customer: effectiveCustomer,
        trigger: isWebBrain ? "web_brain" : "bulk_queue", command_id: command.id,
        is_wide: _laneWide, area_mode: effectiveCustomer.area_mode || null,
        pass: (_laneTier && _laneTier.pass) || areaModePasses[k] || null,
        search_override: searchOverride, // 2026-09-27 どの上書きで検索したか（点検に残す）
      });
      // 2026-09-30 v2.5.43 同時か順か（その理由）を点検の段に残す
      if (_batchAudit && laneNote) _auditStep(_batchAudit.runId, "lane_mode", laneNote);
      // 2026-09-29 v2.5.40 見張り: この1回（お客様×サイト×パス）の上限（AxlxSnapshotCore.PASS_DEADLINE_MS）を過ぎたら
      //   「見張りの時間切れ」で投げて下の catch に入れ（点検・命令の error_message・★物件出し★の失敗の知らせに理由が残る）、次のお客様へ進む
      var _passGuard = _startPassGuard({
        lane: laneMode, commandId: String(command.id), customerId: String(effectiveCustomer.id), customerName: effectiveCustomer.customer_name || null,
        site: batchSite, pass: areaModePasses[k] || null, runId: _batchAudit ? _batchAudit.runId : null,
      });
      try {
        // 修正4: fill-done ウェイターを autofill 発火「前」に作成しておく
        // モーダル操作/ページロードで60秒を超えることがあるため リアプロ90秒・itandi245秒（FILL_DONE_TIMEOUT_MS）
        // customerId を渡して他顧客の遅延 fill-done が誤解決しないよう保護する
        // 自動便の指定をこのお客様×サイトに付けて置く（popup の経路でも bulk-dl・itandi-bulk-dl がページ数・並びを守る）
        // 2026-09-30 v2.5.43 更新日順の一覧で「前回の検索より古い行」で止める線（このお客様×サイトの前回の検索・サーバーの update_days_plan.last_by_site）も載せる。
        //   自動便でない回（web_brain）でも線がある時は置く（ページ数・並びの指定は無い＝bulk-dl は今まで通り）。広げての回・一時調整の回は線を置かない（前回と条件が違う）
        //   同時の回は2本が同じ鍵に書くので、サイトごとに by_site へ並べる（_arMem＝この SW の中の写し・読み直して書く間に片方を消さない）
        //   2026-09-30 v2.5.44 計画が stop_at_last:false の人（新規・条件の言い直し）は last_by_site があっても線を置かない（auto-run.js stopLineAllowed）
        var _uoLast = (!_laneWide && !searchOverride && self.AxlxUpdateOrderStop && cmdPayload && cmdPayload.update_days_plan && cmdPayload.update_days_plan.by_customer
          && (!_AR || !_AR.stopLineAllowed || _AR.stopLineAllowed(_custPayload)))
          ? self.AxlxUpdateOrderStop.lastSearchFor(cmdPayload.update_days_plan.by_customer[String(effectiveCustomer.id)], batchSite) : null;
        var _arOptsNow = _AR ? (_AR.optsFromPayload(_custPayload) || _autoOpts || (_uoLast ? {} : null)) : null;
        if (_AR && _arOptsNow) {
          _arMem = _AR.withSite(_arMem, _AR.record(effectiveCustomer.id, batchSite, _arOptsNow, Date.now(), { last_search_at: _uoLast }));
          var _arSet = {}; _arSet[_AR.STORAGE_KEY] = _arMem;
          try { await chrome.storage.local.set(_arSet); } catch (_) {}
          if (_uoLast) console.log("[batch] 更新日順なら前回の検索（" + String(_uoLast).slice(0, 16).replace("T", " ") + "）より古い行で止める customer=" + effectiveCustomer.id + " site=" + batchSite);
        }
        var fillDoneP = (batchSite === "itandi" || batchSite === "realnetpro")
          ? _createFillDoneWaiter(batchSite, String(effectiveCustomer.id), _fillDoneTimeoutMs(batchSite))
          : null;
        // _batchAutofill は解決済み条件（itandi_lines 等を含む）を返す
        var _laneFillOpts = Object.assign({}, _custPayload || {}, { tierRank: _ranksQueue[_ri] || 1 });
        var resolvedBatchConds = await _passGuard.race(_batchAutofill(effectiveCustomer, batchSite, _laneWide, _laneFillOpts, _batchAudit), PASS_AUTOFILL_PHASE_MS);
        _watchSet({ waitingFor: batchSite === "reins" ? "レインズの入力" : "検索の完了（fill-done）と全ページの送信" }, batchSite);
        // AIXツールの一括検索も検索日を記録する（拡張の手動の一括と同じ・顧客リストの RP/IT/RE のグリッドが埋まる）
        // 2026-09-27 v2.5.32 竹内「重い順から治す」④: 記録は検索が終わってから（下・失敗した回は記録しない。旧はここで記録し、90秒の時間切れでも「検索した日」が付いた）
        var _passCount = 0;
        if (batchSite === "itandi") {
          // itandi の場合: リアプロと同じく fill-done + batch-customer-done を待つ形に統一
          // itandi-bulk-dl.js の autoSendAllPages が axlx-batch-customer-done シグナルを送信する
          // 2026-09-30 v2.5.42 資料を開く前の見分け（itandi-guard.js）に、このお客様の条件を渡す（一括の回だけ）
          _itandiGuardCtx = {
            customerId: String(effectiveCustomer.id), isWide: _laneWide, attempt: 0, runId: _batchAudit ? _batchAudit.runId : null,
            cond: { rent_max: effectiveCustomer.rent_max, floor_plan: effectiveCustomer.floor_plan, desired_area: effectiveCustomer.desired_area, area_mode: effectiveCustomer.area_mode },
          };
          _passCount = await _passGuard.race(_scrapeAndSendRealpro(
            fillDoneP,
            String(effectiveCustomer.id),
            effectiveCustomer.customer_name || null,
            resolvedBatchConds || _buildBatchConditions(effectiveCustomer, _laneWide, _custPayload),
            "itandi",
            _isMultiPass,  // suppressZeroNotify: both顧客は呼び出し元が集計して1回通知
            _batchAudit ? _batchAudit.runId : null,
            self._axlxQueueLoopMeta || null
          ));
          /** ★ 2.8.222: ITANDI 完了直後もパネル把握を「次は外す」へ */
          try {
            var _qlmIt = self._axlxQueueLoopMeta || null;
            if (_qlmIt) {
              await _publishBulkGrasp({
                total: _qlmIt.total,
                index: _qlmIt.index,
                currentName: _qlmIt.currentName || "",
                nextName: _qlmIt.nextName || "",
                names: _qNames,
                nextMove: _qlmIt.nextName ? "リセットで空にして次のお客さんへ" : "一括完了",
                waitingFor: _qlmIt.nextName ? "次客へ渡す" : "一括完了",
              });
            }
          } catch (_) {}
          // 2026-09-30 v2.5.42 竹内「ITANDI 検索ちゃんとできていなければ、そこ修正するか、修正効かなければ…」:
          //   条件が効いていない形で止めた（資料は1件も開いていない）→ 人が結果を見直す間を置いて、1回だけ条件を入れ直す（連続の再試行はしない）。
          //   直ればそのまま続ける・直らなければこのお客様の ITANDI は見送り＋★物件出し★に1行。原因の分け方はサーバーの点検（itandi_guard:<原因>:<直った/直らない>）
          if (_scrapeOutcomeFor("itandi").guard && _scrapeOutcomeFor("itandi").guard.suspect) {
            _passCount = await _passGuard.race(_itandiGuardRetry({
              customer: effectiveCustomer, isWide: _laneWide, payload: _custPayload, audit: _batchAudit, first: _scrapeOutcomeFor("itandi").guard, suppressZero: _isMultiPass,
            }));
          }
          _itandiGuardCtx = null;
        } else if (batchSite === "realnetpro") {
          // 修正7: 通常バッチのリアプロ分岐にもスクレイプ→AI比較→LINE送信を追加
          // （従来は autofill + 3秒 sleep のみで結果がどこにも届かなかった）
          _passCount = await _passGuard.race(_scrapeAndSendRealpro(
            fillDoneP,
            String(effectiveCustomer.id),
            effectiveCustomer.customer_name || null,
            resolvedBatchConds || _buildBatchConditions(effectiveCustomer, _laneWide, _custPayload),
            null,         // siteLabel → "リアプロ" (default)
            _isMultiPass,  // suppressZeroNotify: both顧客は呼び出し元が集計して1回通知
            _batchAudit ? _batchAudit.runId : null,
            self._axlxQueueLoopMeta || null
          ));
          /** ★ 2.8.222: キュー完了直後もパネル把握を「次は外す」へ */
          try {
            var _qlm = self._axlxQueueLoopMeta || null;
            if (_qlm) {
              await _publishBulkGrasp({
                total: _qlm.total,
                index: _qlm.index,
                currentName: _qlm.currentName || "",
                nextName: _qlm.nextName || "",
                names: _qNames,
                nextMove: _qlm.nextName ? "リセットで空にして次のお客さんへ" : "一括完了",
                waitingFor: _qlm.nextName ? "次客へ渡す" : "一括完了",
              });
            }
          } catch (_) {}
        } else {
          await new Promise(function(r) { setTimeout(r, 2000 + Math.floor(Math.random() * 2000)); });
        }
        _totalPassCount += (_passCount || 0);
        // ここまで来た＝検索を押せた（fill-done を受け取った）。お客様×サイトで1回だけ記録（地域→駅の2パスは先に成功した方で）
        if (isWebBrain && !_searchRecorded) { _searchRecorded = true; _recordBulkSearch(customer, batchSite, _laneWide); }
        if ((batchSite === "itandi" || batchSite === "realnetpro") && _scrapeOutcomeFor(batchSite).timedOut) _passFailed++;
        // 2026-09-27 v2.5.30: 件数の分からない完了（送信エラー等）は「0件」の集計に入れない
        if ((batchSite === "itandi" || batchSite === "realnetpro") && _scrapeOutcomeFor(batchSite).countUnknown) _passCountUnknown++;
        // レインズは fill-done で閉じる（_auditOnFillDone）。ここで閉じるのはリアプロ・itandi
        if (_batchAudit && batchSite !== "reins") _auditFinish(_batchAudit.runId, {});
        _passGuard.done();
      } catch (e) {
        _passGuard.done();
        _itandiGuardCtx = null; // 2026-09-30 v2.5.42 見分けの条件はこの回だけ（失敗した回の後の手の検索に残さない）
        // ★ 失敗パスでも一連ロックを外す（次客へ移れるように。scrape 内で外済みなら二重で無害）
        try { await _releasePipelineLock("pass_error", effectiveCustomer && effectiveCustomer.id); } catch (_) {}
        _passFailed++;
        // ★ 2.8.128 busy_other_customer（前のお客さんの入力中で断られた）: 一括は止めず、そのお客さんを最後にもう1回だけやり直す
        //   （始める前に前のお客さんの入力が終わるまで待つ＝上限10分）。2回目も断られたら、そのお客さんだけ飛ばして点検に残す。「検索できなかった」の知らせは最終的に諦める時だけ。
        var _bd = null;
        try {
          _bd = self.AxlxCustomerHandoff ? self.AxlxCustomerHandoff.busyRetryDecision(e && e.message, effectiveCustomer.id, _busyRetried) : null;
          if (_bd === "retry") {
            var _again = targets.filter(function (t) { return String(t.id) === String(effectiveCustomer.id); })[0];
            if (_again) targets.push(_again);
            if (_batchAudit) _auditStep(_batchAudit.runId, "busy_retry_queued", "前客の入力中で断られた→一括の最後にもう1回だけやり直す");
          } else if (_bd === "give_up") {
            if (_batchAudit) _auditStep(_batchAudit.runId, "busy_give_up", "2回目も前客の入力中で断られた→このお客さんだけ飛ばす");
          }
        } catch (_) { _bd = null; }
        if (_batchAudit) _auditFinish(_batchAudit.runId, (e && e.passDeadline) ? { error: e, error_kind: "pass_deadline" } : { error: e });
        // Fix 3/4: __BATCH_STOPPED__ は正常なキャンセルなので re-throw して全ループを抜ける
        if (e && e.message === "__BATCH_STOPPED__") {
          console.log("[batch] __BATCH_STOPPED__ 受信 → バッチ中断（" + batchSite + "）");
          return { cancelled: true };
        }
        console.error("[batch] error:", effectiveCustomer.id, batchSite, areaModePasses[k] || "auto", e);
        // 2026-09-29 見張り: 失敗した時の画面（ログインの画面・メンテナンス等）を見張りに聞く（最長8秒）。止める答えなら知らせはサーバーの1通だけ
        if (_batchAudit) await _watchOnPassError(batchSite, effectiveCustomer.id, command.id, _batchAudit.runId, e);
        var _watchStopped = !!(self.AxlxSnapshotCore && self.AxlxSnapshotCore.watchStopApplies(_watchStop, batchSite, Date.now()));
        // 2026-09-27 v2.5.32 竹内「重い順から治す」④: 1パスの回の失敗（fill-done の時間切れ・タブが応答しない・地域が決まらない・例外）を
        //   ピックアップ用グループに1回知らせる（旧は何も送らず、命令が error で閉じるだけ）。地域→駅の2パスは下の集計が1回知らせる。
        //   5分の待ち切れは _scrapeAndSendRealpro が知らせる（投げないのでここには来ない＝2回言わない）
        if (!_isMultiPass && self.AxlxBatchGuard && !_watchStopped && _bd !== "retry") {
          var _failText = self.AxlxBatchGuard.failureNotice({
            customerName: customer.customer_name,
            siteLabel: batchSite === "itandi" ? "itandi" : batchSite === "reins" ? "レインズ" : "リアプロ",
            error: e,
          });
          if (_failText) {
            fetch(SUMORA_BATCH_API + "/api/notify-group", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: _failText, group_key: "pickup_group_id" })
            }).catch(function() {});
          }
        }
        batchErrors.push(effectiveCustomer.id + "/" + batchSite + "/" + (areaModePasses[k] || "auto") + ": " + ((e && e.message) || e));
      }
    }
      // 2026-12-05: 第1希望の合計が足りなければ第2希望をもう1巡（お客様は替えない）
      try {
        if (_ri === 0 && self.AxlxConditionTiers) {
          var _laneUnk = _passCountUnknown > 0 && !(Number(_totalPassCount) > 0);
          var _decLane = _tier2DecideFromMeta(_laneTier, _totalPassCount, null, _laneUnk, 1, false);
          try { if (_batchAudit) _auditStep(_batchAudit.runId, "tier_decide", _tier2DecideText(_decLane)); } catch (_) {}
          // 2026-12-28 ■9-5: サーバーの次の手（SEARCH_NEXT_STEP）が enabled の間は、拡張が同じ人の第2希望を自分で足さない
          if (_decLane.needTier2 && !_nextStepEnabled) _ranksQueue.push(2);
        }
      } catch (_) {}
    } // _ranksQueue
    // B3修正: area_mode='both' で全パス合計0件の場合のみ1回だけ通知（重複送信防止）
    if (_isMultiPass && _totalPassCount === 0 && _passCountUnknown === 0 && customer.customer_name) {
      var _bothSiteLabel = batchSite === "itandi" ? "itandi" : "リアプロ";
      // 2026-09-25: 全パスが失敗・待ち切れなら「0件」ではなく「検索できなかった」（0件とは限らない）
      var _bothText = _passFailed >= areaModePasses.length
        ? "⚠【検索できなかった】" + customer.customer_name + "さんの" + _bothSiteLabel + "検索が途中で止まりました（0件とは限りません）"
        : "🔍【物件0件】" + customer.customer_name + "さんの" + _bothSiteLabel + "検索が0件でした";
      fetch(SUMORA_BATCH_API + "/api/notify-group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: _bothText, group_key: "pickup_group_id" })
      }).catch(function() {});
    }
    return { cancelled: false };
  }

  // 2026-12-28 ■9〜■12: サーバーの次の手（SEARCH_NEXT_STEP）が enabled:true の時に、返った手を1つずつ回すループ。
  //   拡張は第二・第三希望を自分で足さない・第一の値を写さない・広げるかを自分で決めない。cycle＝命令の id。
  async function _runNextStepLoop(cmd, baseSites) {
    var cycle = String(cmd.id);
    var _guard = 0;
    var _startedAt = Date.now();
    var _lastKey = null;
    while (true) {
      if (_batchShouldStop) { await _updateBatchCommand(cmd.id, { status: "cancelled", completed_at: new Date().toISOString() }); return; }
      var _stopSt = await chrome.storage.local.get("batchStopRequested");
      if (_stopSt.batchStopRequested) { await _updateBatchCommand(cmd.id, { status: "cancelled", completed_at: new Date().toISOString() }); return; }
      _guard++;
      if (_guard > 80 || (Date.now() - _startedAt) > 2 * 60 * 60 * 1000) {
        console.warn("[batch] サーバーの次の手: 上限（80回/2時間）を超えた → 要確認で次のお客さんへ");
        batchErrors.push("next_step_limit");
        break;
      }
      var step = null;
      var _retry = 3;
      while (_retry > 0) {
        try {
          step = await _askSearchNext({ customerId: null, cycle: cycle, mode: "auto", sites: baseSites, commandId: cmd.id, press: null });
          if (step && step.ok) break;
        } catch (_) {}
        _retry--;
        if (_retry > 0) await new Promise(function (r) { setTimeout(r, 30000); });
      }
      if (!step || !step.ok || step.enabled !== true) {
        // 途中失敗（30秒×3回でもだめ）→ 要確認で次のお客さんへ。今までの動きと混ぜない（■12）。
        console.warn("[batch] サーバーの次の手: 途中で失敗 → 要確認で次のお客さんへ");
        batchErrors.push("next_step_api_fail");
        break;
      }
      var kind = step.kind;
      if (kind === "done" || kind === "hold") {
        try {
          await _publishBulkGrasp({
            total: 1, index: 1,
            currentName: step.nowLabel || step.targetLabel || "",
            nextName: step.nextLabel || "",
            names: (step.targetLabel ? [step.targetLabel] : []),
            nextMove: step.nextLabel || "リセットで空にして次のお客さんへ",
            waitingFor: kind === "hold" ? "要確認（" + (step.reason || "") + "）" : "完了",
          });
        } catch (_) {}
        break;
      }
      if (kind === "wait") {
        try {
          await _publishBulkGrasp({
            total: 1, index: 1,
            currentName: step.nowLabel || step.targetLabel || "",
            nextName: step.nextLabel || "",
            names: (step.targetLabel ? [step.targetLabel] : []),
            nextMove: step.nextLabel || "",
            waitingFor: "判定待ち（" + (step.reason || "") + "）",
          });
        } catch (_) {}
        var _waitMs = Math.min(30000, Math.max(0, Number(step.retryAfterSec || 0)) * 1000);
        if (_waitMs > 0) await new Promise(function (r) { setTimeout(r, _waitMs); });
        continue;
      }
      if (kind !== "narrow" && kind !== "widen") { break; }
      var key = step.step + "|" + (step.targetId || "") + "|" + (Array.isArray(step.sites) ? step.sites.join(",") : "");
      if (key === _lastKey) {
        // 同じ手が直後 → 印（INTENDED_FIELDS の next_step）が届いていない。繰り返さず要確認で次のお客さんへ。
        console.warn("[batch] サーバーの次の手: 同じ手が直後 → 要確認で次のお客さんへ: " + key);
        batchErrors.push("next_step_repeat");
        break;
      }
      _lastKey = key;
      var target = null;
      if (step.targetId) {
        try {
          target = allCustomers.find(function (c) { return String(c.id) === String(step.targetId); }) || null;
        } catch (_) { target = null; }
      }
      if (!target) {
        console.warn("[batch] サーバーの次の手: target の行が一覧に無い → 要確認で次のお客さんへ: " + (step.targetId || ""));
        batchErrors.push("next_step_target_missing");
        break;
      }
      target = searchOverride ? self.AxlxSearchOverride.applyToCustomer(target, searchOverride) : target;
      try {
        self._axlxQueueLoopMeta = { currentName: target.customer_name || "", nextName: step.nextLabel || "", index: 1, total: 1 };
        await _publishBulkGrasp({
          total: 1, index: 1,
          currentName: target.customer_name || "",
          nextName: step.nextLabel || "",
          names: [target.customer_name || ""],
          nextMove: step.nextLabel || "サーバーの次の手",
          waitingFor: kind === "widen" ? "広げて検索" : "絞り込み検索",
        });
      } catch (_) {}
      var _stepSites = (Array.isArray(step.sites) && step.sites.length) ? step.sites : baseSites;
      for (var _si = 0; _si < _stepSites.length; _si++) {
        var _ss = _stepSites[_si];
        var _res = await _runSiteLane(target, _ss, false, null, !!step.isWide);
        if (_res && _res.cancelled) {
          await _updateBatchCommand(cmd.id, { status: "cancelled", completed_at: new Date().toISOString() });
          return;
        }
      }
      // 客完了 → リセット（送付側が担う）→ ループ先頭で次の手を聞き直す
    }
    // 命令を閉じる
    var _done = { status: "done", completed_at: new Date().toISOString() };
    if (batchErrors.length > 0) _done.error_message = "一部失敗: " + batchErrors.join(" | ").slice(0, 1800);
    await _updateBatchCommand(cmd.id, _done);
  }

  // サーバーの次の手が enabled:true か、その人の最初の問いで確認する（■12: 最初の問いで失敗→今まで通り）
  try {
    var _probeNext = await _askSearchNext({
      customerId: null,
      cycle: String(command.id || ("cmd-" + Date.now())),
      mode: "auto",
      sites: sites,
      commandId: command.id,
      press: null,
    });
    _nextStepEnabled = !!(_probeNext && _probeNext.ok && _probeNext.enabled === true);
  } catch (_) { _nextStepEnabled = false; }

  if (_nextStepEnabled) {
    await _runNextStepLoop(command, sites);
    // サーバー駆動の回は既存のお客様ループを通らない（_runNextStepLoop が命令を閉じる）
    return;
  }

  for (var i = 0; i < targets.length; i++) {
    // ストップフラグをチェック（同期フラグを優先、フォールバックで storage も確認）
    if (_batchShouldStop) {
      console.log("[batch] ストップ要求を検知（同期）→ バッチ中断 (処理済み:", i, "/ 全体:", targets.length, ")");
      await _updateBatchCommand(command.id, { status: "cancelled", completed_at: new Date().toISOString() });
      return;
    }
    var _stopSt = await chrome.storage.local.get("batchStopRequested");
    if (_stopSt.batchStopRequested) {
      console.log("[batch] ストップ要求を検知（storage）→ バッチ中断 (処理済み:", i, "/ 全体:", targets.length, ")");
      await _updateBatchCommand(command.id, { status: "cancelled", completed_at: new Date().toISOString() });
      return;
    }
    var customer = searchOverride ? self.AxlxSearchOverride.applyToCustomer(targets[i], searchOverride) : targets[i];
    try {
      var _qg = (self.AxlxBulkPanelGrasp && self.AxlxBulkPanelGrasp.bulkGraspFromQueue)
        ? self.AxlxBulkPanelGrasp.bulkGraspFromQueue(_qNames, i)
        : { total: targets.length, index: i + 1, currentName: _qNames[i], nextName: _qNames[i + 1] || "" };
      _qg.currentId = customer && customer.id != null ? String(customer.id) : "";
      _qg.nextId = targets[i + 1] && targets[i + 1].id != null ? String(targets[i + 1].id) : "";
      _qg.names = _qNames;
      /** ★ 2.8.222: キュー一括も「次の動き」を明示（1人目=入れ／2人目以降=外してから入れ） */
      _qg.nextMove = i === 0 ? "条件を1つずつ入れる" : "前客を外してから入れる";
      _qg.waitingFor = null;
      await _publishBulkGrasp(_qg);
    } catch (_) {}
    /** ★ 2.8.222: _runSiteLane 内 scrape が series_done 後に loop_advance できるよう次客を載せる */
    try {
      self._axlxQueueLoopMeta = {
        currentName: customer.customer_name || "",
        nextName: _qNames[i + 1] || "",
        index: i + 1,
        total: targets.length,
      };
    } catch (_) { try { self._axlxQueueLoopMeta = null; } catch (__) {} }
    // 2.8.125 案B: 最後のお客さんは送付後の外しを待たずに戻す（_scrapeAndSendRealpro が見る）
    try { self._axlxLastCustomerId = (i === targets.length - 1 && customer && customer.id != null) ? String(customer.id) : null; } catch (_) {}
    // 長い一括（午後の便で何人も・リアプロ＋ITANDI）でロックの15分を超えて別のコマンドが並んで走らないよう、お客様ごとに印を新しくする
    try { await chrome.storage.local.set({ batchRunning: { running: true, startedAt: Date.now() } }); } catch (_) {}
    // 自動便: ITANDI のタブが開いていない PC は ITANDI を飛ばす（タブを新しく開かない・失敗と数えない）。お客様ごとに見直す（途中で閉じた・開いた）
    var custSites = sites;
    if (autoSched && _AR) {
      var _sitePlan = _AR.planSites(sites, { isAuto: true, hasItandiTab: _AR.hasItandiTab(await chrome.tabs.query({})) });
      custSites = _sitePlan.sites;
      if (_sitePlan.skipped.length) {
        _autoSkipped.push(String(customer.id));
        console.log("[batch] 自動便: ITANDI のタブが開いていない → ITANDI を飛ばす customer=" + customer.id);
      }
    }
    // 2026-09-30 v2.5.43 竹内「拡張ツールはリアプロと ITANDI を開いているので、同時に動かす形でも大丈夫ならそれで行う」:
    //   このお客様にリアプロと ITANDI の両方がある時、同時に動かせるかを拡張が確かめる（parallel-sites.js decideParallel:
    //   2つのタブが別々の窓・どちらも前面・窓が最小化でない・見えている（visibilityState）・1秒のタイマーが1.5秒以内に戻る）。
    //   満たす時だけ2本（リアプロ・数秒〜十数秒ずらして ITANDI）を並べて走らせ、両方終わる（時間切れ・見送りも）のを待ってから次のお客様へ。
    //   満たさない時は v2.5.42 の順（リアプロ → 人の間 → ITANDI）。理由はログと点検の段（lane_mode）に残す。サイトへのアクセスの数は同じ
    var _lanePlan = await _decideLanes(custSites);
    var _laneNote = self.AxlxParallelSites ? self.AxlxParallelSites.describeDecision(_lanePlan) : null;
    if (_lanePlan.reason !== "single_site") console.log("[batch] " + (_laneNote || _lanePlan.reason) + " customer=" + customer.id);
    if (_lanePlan.parallel) {
      // 上の段は「誰の回か」だけ（帯・心拍）。本ごとの見張りは _startPassGuard（lane）が lanes[site] に置く
      _watchSet({ customerId: String(customer.id), customerName: customer.customer_name || null, site: "realnetpro", pass: null, runId: null, guardId: null, waitingFor: "リアプロ・ITANDI を同時に" });
      _batchWatch.lanes = {};
    } else if (_batchWatch) {
      delete _batchWatch.lanes;
    }
    if (_lanePlan.parallel) {
      var _laneRes = await _runLanesParallel(customer, _runSiteLane, _laneNote);
      if (_laneRes.cancelled || _batchShouldStop) {
        await _updateBatchCommand(command.id, { status: "cancelled", completed_at: new Date().toISOString() });
        return;
      }
      _laneRes.errors.forEach(function (x) { batchErrors.push(x); });
      if (_batchWatch) delete _batchWatch.lanes;
    } else {
      for (var j = 0; j < custSites.length; j++) {
        // Fix 4: サイト間でも同期フラグを確認し、ストップ要求があれば即中断する
        if (_batchShouldStop) {
          console.log("[batch] Fix4: _batchShouldStop 検知 (j=" + j + ") → バッチ中断");
          await _updateBatchCommand(command.id, { status: "cancelled", completed_at: new Date().toISOString() });
          return;
        }
        var batchSite = custSites[j];
        var _stopApplies = !!(self.AxlxSnapshotCore && self.AxlxSnapshotCore.watchStopApplies(_watchStop, batchSite, Date.now()));
        // 2026-09-27 竹内「同じお客様のリアプロと ITANDI は続けて走る…間を人の動きのようにばらつかせる」
        // 2026-09-30 v2.5.42 自動便だけでなく AIXツールの一括検索（1人にリアプロ＋itandi）も同じ間（人が次のサイトのタブに移って見る間・毎回ちがう）
        //   見張りが止めたサイト（見送り）の前には間を置かない（旧と同じ）
        if (j > 0 && _AR && !_stopApplies) {
          var _siteGap = _AR.siteGapMs();
          console.log("[batch] 同じお客様の次のサイト（" + batchSite + "）まで " + _siteGap + "ms");
          await new Promise(function(r) { setTimeout(r, _siteGap); });
          if (_batchShouldStop) {
            await _updateBatchCommand(command.id, { status: "cancelled", completed_at: new Date().toISOString() });
            return;
          }
        }
        var _seqRes = await _runSiteLane(customer, batchSite, false, custSites.length > 1 ? _laneNote : null);
        if (_seqRes && _seqRes.cancelled) {
          await _updateBatchCommand(command.id, { status: "cancelled", completed_at: new Date().toISOString() });
          return;
        }
      }
    }
    await _updateBatchCommand(command.id, { processed_customers: i + 1 });
    // Webアプリタブに顧客完了を通知（リアプロ/itandi/レインズ全サイト対応・バッチ進捗カウンター更新）
    try {
      var _webTabs = await chrome.tabs.query({ url: ["https://sumora-ai-ui.vercel.app/*", "http://localhost:3000/*"] });
      for (var _wi = 0; _wi < _webTabs.length; _wi++) {
        try { await chrome.tabs.sendMessage(_webTabs[_wi].id, { type: "axlx-batch-customer-done" }); } catch (_ignore) {}
      }
    } catch (_ignore) {}
    // 次顧客がいる場合のみ: 人間らしい間隔（3〜8秒ランダム）を挿入
    if (i < targets.length - 1) {
      // 自動便（午後の便は1コマンドで何人も）は人が次のお客様に移る間（多くは15〜60秒・時々一息）。手動の一括は今までどおり
      // 2026-11-10: 自動モードの回は対数正規のペーサー（human-wait.js の createPacer・12操作ごとに休憩）を混ぜる＝等間隔にしない
      var _interCustomerDelay = (autoSched && _AR) ? _AR.customerGapMs() : 3000 + Math.floor(Math.random() * 5000);
      if (_autoModeOn && self.AxlxHumanWait && self.AxlxHumanWait.createPacer) {
        var _pc = _autoPacer || (_autoPacer = self.AxlxHumanWait.createPacer({ baseMs: 900, breakEvery: 12, breakMs: 8000 }));
        var _pcr = _pc.next();
        _interCustomerDelay = Math.max(_interCustomerDelay, _pcr.ms) + (_pcr.isBreak ? _pcr.ms : 0);
        if (_pcr.isBreak) console.log("[batch] 自動モード: 12操作ごとの小休憩をはさむ");
      }
      // 2026-11-10 v2.5.98 竹内さん「人間なので休憩するときもある」:
      //   お客様の区切りで、作業の続き具合から**抽選**して休む（決まった回数ごとではない）。
      //   短い休憩 12〜30秒（20分以上の作業で 8%）／長い休憩 60〜180秒（120分以上で 18%）。
      //   休憩の後は数え直す（人と同じで、休んだらまた最初から）。
      if (_autoModeOn && self.AxlxHumanWait && self.AxlxHumanWait.restDue) {
        var _rest = self.AxlxHumanWait.restDue(_autoWorkedSince || 0, Date.now());
        if (_rest.rest) {
          _interCustomerDelay += _rest.ms;
          _autoWorkedSince = Date.now() + _rest.ms; // 休憩が終わった時点から数え直す
          console.log("[batch] 自動モード: 人の休憩（" + (_rest.kind === "long" ? "長め" : "短め") + " " + Math.round(_rest.ms / 1000) + "秒）をはさむ");
          _watchSet({ waitingFor: "休憩中（" + Math.round(_rest.ms / 1000) + "秒）" });
        }
      }
      console.log("[batch] 次顧客まで待機 " + _interCustomerDelay + "ms");
      _watchSet({ waitingFor: "次のお客様までの間（" + Math.round(_interCustomerDelay / 1000) + "秒）" });
      await new Promise(function(r) { setTimeout(r, _interCustomerDelay); });
    }
  }

  // 修正12: 全件失敗なら status:'error'、一部失敗でも error_message に記録して可視化
  var totalAttempts = _siteAttempts;
  if (batchErrors.length > 0 && batchErrors.length >= totalAttempts && totalAttempts > 0) {
    await _updateBatchCommand(command.id, {
      status: "error",
      error_message: batchErrors.join(" | ").slice(0, 1900),
      completed_at: new Date().toISOString()
    });
    return;
  }
  var doneUpdates = {
    status: "done",
    completed_at: new Date().toISOString()
  };
  if (batchErrors.length > 0) {
    doneUpdates.error_message = "一部失敗: " + batchErrors.join(" | ").slice(0, 1800);
  }
  // 自動便で ITANDI を飛ばした時は記録に残す（失敗ではない）
  var _skipNote = _AR ? _AR.skippedNote(_autoSkipped) : null;
  if (_skipNote) doneUpdates.error_message = (doneUpdates.error_message ? doneUpdates.error_message + " / " : "") + _skipNote;
  // 見張りが止めたサイトで見送ったお客様（失敗ではない・知らせはサーバーの1通）
  if (_watchSkipped.length) doneUpdates.error_message = ((doneUpdates.error_message ? doneUpdates.error_message + " / " : "") + "見張りで見送り（" + (_watchStop ? _watchStop.reason : "") + "）: " + _watchSkipped.join("・")).slice(0, 1900);
  await _updateBatchCommand(command.id, doneUpdates);
}

/**
 * 2026-09-29 v2.5.41 竹内「一度送ったことがある物件はダウンロードもしないようにすれば更に問題なく物件検索できる。人間の動きのように」:
 *   一括検索の1人ごとに、そのお客様に送付済みの部屋（建物名＋号室）を読んで chrome.storage.session に置く。
 *   bulk-dl.js・itandi-bulk-dl.js が一覧で同じ部屋を選ばない（＝資料をダウンロードしない）。
 *   スタッフモードの時は空（スタッフが選んで送る時は1件も減らさない・merge-pdfs と同じ）。読めない時も空＝今まで通り全部選ぶ（検索は止めない）
 */
var _lastSentSkipped = {};
// 2026-09-30 v2.5.43 site を渡すとそのサイトの飛ばした数だけ数え直す（同時の回でもう片方の数を消さない）
async function _loadSentRooms(customerId, site) {
  if (customerId != null) { _lastSentSkipped[String(customerId)] = 0; if (site) _lastSentSkipped[_sentSkipKey(customerId, site)] = 0; }
  var SK = self.AxlxSentSkip;
  if (!SK || customerId == null) return;
  var rec = { customerId: String(customerId), rooms: [], at: Date.now() };
  try {
    if (await isStaffModeOn()) { rec.staff = true; }
    else {
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 6000) : null;
      var headers = await _getAutomationKeyHeader();
      var res = await _timedFetch("sent_rooms", SUMORA_BATCH_API + "/api/automation/sent-rooms?customer_id=" + encodeURIComponent(String(customerId)), { headers: headers, signal: ctrl ? ctrl.signal : undefined });
      if (timer) clearTimeout(timer);
      var j = res.ok ? await res.json() : null;
      if (j && Array.isArray(j.rooms)) rec.rooms = j.rooms.slice(0, 3000);
      console.log("[batch] 送付済みの部屋: " + rec.rooms.length + "件（一覧で選ばない・号室の無い送付 " + ((j && j.without_room) || 0) + "件は飛ばさない） customer=" + customerId);
    }
  } catch (e) {
    console.warn("[batch] 送付済みの部屋を読めない（全部選ぶ＝今まで通り）:", e && e.message);
  }
  try { var o = {}; o[SK.STORAGE_KEY] = rec; await chrome.storage.session.set(o); } catch (_) {}
}

/**
 * 2026-09-18 竹内「一括検索したお客さんも項目のところに日付と一括検索した日にちをいれる」:
 *   一括検索でも検索日を記録する（個別検索と同じ search-history.js を使う＝四者同名）。
 *   検索そのものは止めない（記録の失敗はログだけ）。
 */
function _recordBulkSearch(customer, site, isWide) {
  var H = self.AxlxSearchHistory;
  if (!H || !customer || customer.id == null) return;
  H.recordSearch({ customer: customer, site: site, isWide: !!isWide })
    .then(function (r) {
      if (r && r.ok) {
        console.log("[manual-bulk-search] 検索日を記録: " + customer.customer_name + " " + H.historyKey(site, isWide));
      } else {
        console.warn("[manual-bulk-search] 検索日の記録に失敗:", r && r.reason);
      }
    }, function (e) { console.warn("[manual-bulk-search] 検索日の記録に失敗:", e && e.message); });
}

async function _batchAutofill(customer, site, isWide, opts, auditRun) { // opts: コマンドの payload か手動の一括の { rp_update_days }（_buildBatchConditions）
  try { await _learnRefreshForAutofill(); } catch (_) { /* 束が取れなくても入力は続ける */ }
  // auditRun: 検索の点検の { runId, trigger, commandId }（ブレインの時だけ・無ければ null）。popup に渡し、popup を通らない経路では conditions に載せる
  // 2026-11-10 ITANDI の検索は ITANDI の更新日（payload.itandi_update_days）を使う。
  //   読む側（itandi-page-script.js・itandi-guide-plan.js・itandi-update-days.js）は今まで通り cond.rp_update_days を読むので、
  //   ここで ITANDI の値の位置に写す（リアプロ・レインズと混ざらない・キーが無い命令は今まで通りリアプロの値に落ちる）
  if (site === "itandi" && self.AxlxAutoRun && self.AxlxAutoRun.optsForSite) {
    opts = self.AxlxAutoRun.optsForSite(opts, site);
  }
  var siteUrlPrefixes = {
    reins: "https://system.reins.jp",
    itandi: "https://itandibb.com",
    realnetpro: "https://www.realnetpro.com"
  };
  var siteUrls = {
    reins: "https://system.reins.jp/main/PF08/SA08I010.aspx",
    itandi: "https://itandibb.com/rent_rooms/list",
    realnetpro: "https://www.realnetpro.com/main.php"
  };
  var prefix = siteUrlPrefixes[site];
  if (!prefix) return;
  // 2026-09-27 この回がピンポイントか広げてか（送信の callMergeApi が merge-pdfs の search_mode に付ける）
  await _rememberSearchMode(customer && customer.id, site, isWide);

  var allTabs = await chrome.tabs.query({});
  // 2026-09-27 v2.5.32: リアプロは main.php のタブを先に選ぶ（content.js・page-script.js が入るのは main.php だけ。
  //   旧は URL の前方一致の最初のタブ＝ログインの画面や別のページのタブを掴むと、popup は答えてもページが動かず90秒で時間切れ）
  // v2.5.45: ITANDI は検索の一覧（/rent_rooms/list）のタブを先に選ぶ（旧は最初の itandibb.com のタブ＝物件の詳細の画面でも使っていた）
  var existing = (site === "realnetpro" && self.AxlxBatchGuard)
    ? self.AxlxBatchGuard.pickRealproTab(allTabs)
    : (site === "itandi" && self.AxlxBatchGuard && self.AxlxBatchGuard.pickItandiTab)
      ? self.AxlxBatchGuard.pickItandiTab(allTabs)
      : allTabs.find(function(t) { return t.url && t.url.startsWith(prefix); });
  var tab = existing;
  if (!tab) {
    // 2026-11-10 v2.6.23 竹内さん「リアプロやITANDIを勝手に開くのではなくて、開いている状態のところを確認してそこから行う」:
    //   旧はタブが無ければ **勝手に新しいタブを開いて検索**していた。
    //   新は開かない＝このサイトは飛ばす（理由を点検に残す）。人が開いているタブの中でだけ動く。
    console.warn("[batchAutofill] " + site + " のタブが開いていない → 勝手に開かない（このサイトは飛ばす）");
    _auditStep(auditRun && auditRun.runId, "no_tab", site + " のタブが開いていないため開かずに飛ばした（人が開いてから再実行）");
    throw new Error("AXLX_NO_TAB: " + site + " のタブが開いていません（勝手に開かない決まり・人が開いてから実行してください）");
  }
  // 2026-09-27 v2.5.32 竹内「重い順から治す」①: 拡張の読み直し・ログインのし直しの後の動かないタブをそのまま使わない（だめなら開き直す・それでもだめなら検索しない）
  if (site === "realnetpro") tab = await _ensureRealproTab(tab, auditRun, null, customer && customer.id);
  // v2.5.45 ITANDI も同じ: 一覧の画面でない・拡張の読み直しの後で中身が答えないタブは一覧を1回開き直す。それでもだめならこのサイトを飛ばす（理由を残す）
  if (site === "itandi") tab = await _ensureItandiTab(tab, auditRun, customer && customer.id);

  /**
   * ★ 2026-11-15 竹内さん「物件探しの条件を、検索の直前に読み直す件」（依頼2-1・2-2）
   *
   *   ⚠ 背景: 会話からお客様の最新の条件を判断して `property_customers` を更新する流れを Claude が作った。
   *     だが拡張が**古い条件のまま検索**すると、更新が物件出しに効かない。
   *   → **自動検索・AIX モードは、お客様ごとに検索を始める直前に `/api/property-customers` から読み直す**。
   *     ⚠ キャッシュした条件で回さない（`cache: "no-store"`）。
   *   → `updated_at` が**前の検索より新しければ**「条件が変わった」印を画面に出す。
   *
   *   ⚠ 2.8.318 読めなかった時は**古い条件では検索せず、そのお客さんを飛ばす**（理由を残す・次のお客さんへ進む）。
   *   ⚠ 手動の一括検索でも同じ（人が押した時こそ最新の条件で動くべき）。
   */
  customer = await _refreshCustomerBeforeSearch(customer, site);
  // ★ 2.8.374: この回の希望段を残す。popup へ渡す段と、第2希望済みの判定に使う
  try {
    var _rankNow = opts && Number(opts.tierRank) === 2 ? 2 : 1;
    if (customer && customer.id != null) _stampTierProgress(customer.id, _rankNow, _rankNow === 2 ? 1 : 0);
  } catch (_) {}
  // ★ 2.8.318 竹内さん「読み直しが失敗したら、古い条件では検索せず、そのお客さんを飛ばして理由を残す」:
  //   3回とも読めなかった（または API の一覧に居ない）時は、手元の古い条件で検索しない。入力の前に止めて飛ばす
  //   （呼び出し元は「検索できなかった」として理由を残し、次のお客さんへ進む）。
  var _rlFail = _lastCustomerReload;
  var _rlFailed = !!(_rlFail && !_rlFail.ok && customer && customer.id != null && String(_rlFail.cid) === String(customer.id));
  // ★ 2026-11-27 竹内さん「作業ごとに完了してから20秒あける」: 読み直しが済んだら、20秒あけてから入れる（api_reload_gap）
  // ★ 2.8.377: 直前の reset_done_gap（20秒）にまとめられる時は重ねない（_apiGapMergedIntoDoneGap）
  if (!_rlFailed) {
    if (site === "realnetpro" && _apiGapMergedIntoDoneGap()) {
      try {
        var _ridMg = (auditRun && auditRun.runId) || _auditOpenRunId(String(customer && customer.id), "realpro");
        if (_ridMg) _auditStep(_ridMg, "api_reload_gap", "空確認後の20秒（reset_done_gap）にまとめた→待たずに入れる（" + Math.round((Date.now() - _doneGapEndedAt) / 1000) + "秒前に済み）");
      } catch (_) {}
      try { _bulkWaitShow("api_reload_gap", 0); } catch (_) {}
    } else {
      await _gapBeforeNext(customer && customer.id, null, "api_reload_gap", 20000);
    }
    // 1回の done_gap は次の入力1回分だけ（入力が画面を触るので、次の客で使い回さない）
    _doneGapEndedAt = 0;
  }
  if (_rlFailed) {
    try {
      if (auditRun && auditRun.runId) _auditStep(auditRun.runId, "customer_api_reload", ("API読み直し失敗→このお客さんは飛ばす（古い条件では検索しない・" + String(_rlFail.why || "-").slice(0, 40) + "・" + _rlFail.tries + "回）").slice(0, 120));
    } catch (_) {}
    throw new Error("AXLX_API_RELOAD_FAILED: 条件を最新に読み直せませんでした（" + String(_rlFail.why || "-").slice(0, 40) + "・" + _rlFail.tries + "回）→古い条件では検索せず飛ばしました");
  }
  // ★ 2.8.348: 入力前に「いま誰か」を枠へ再配信（止めてリセット後に把握が空のまま駅選定が進むのを止める）
  try {
    await _ensureGraspBeforeFill(customer, auditRun);
  } catch (_) {}
  // 2026-12-06: condition_tiers は読み直し後に載る。間取り・広さの差し替えはここで行う（その後の条件組み立てに効かせる）
  try {
    var _trFill = opts && Number(opts.tierRank);
    if (_trFill > 0 && self.AxlxConditionTiers) {
      var _tmFill = self.AxlxConditionTiers.apply(customer, _trFill);
      if (_tmFill && _tmFill.customer) customer = _tmFill.customer;
    }
  } catch (_) {}
  var conds = _buildBatchConditions(customer, isWide, opts);
  // ★ 2.8.317 毎回のAPI読み直しの結果を監査に残す（読めたか・条件が更新されていたか・失敗の理由。竹内さん「かなり重要」）
  try {
    var _rl = _lastCustomerReload;
    if (auditRun && auditRun.runId && _rl && String(_rl.cid) === String(customer && customer.id)) {
      _auditStep(auditRun.runId, "customer_api_reload", (_rl.ok ? ("API読み直しOK " + _rl.tries + "回目" + (_rl.changed ? "・条件が更新されていた" : "・更新なし")) : ("API読み直し失敗→このお客さんは飛ばす（古い条件では検索しない・" + String(_rl.why || "-").slice(0, 40) + "・" + _rl.tries + "回）")).slice(0, 120));
    }
  } catch (_) {}
  // ★ 2.8.354: 一括中は場所なし客を入力に入れない（安全網・ループ側の判定と二重）
  if ((_manualBulkAlive || _batchLoopAlive) && !_bulkCustomerHasSearchablePlace(Object.assign({}, customer || {}, conds || {}))) {
    try {
      if (auditRun && auditRun.runId) _auditStep(auditRun.runId, "bulk_skip_no_place", "入力直前・地域・駅なし→飛ばす");
    } catch (_) {}
    throw new Error("AXLX_NO_PLACE: 地域・駅の指定なし→一括では飛ばしました");
  }
  // 2026-12-08 A: area_plan があれば駅名・路線をそのまま条件に載せる（言い換え・isKnownStation で絞らない）
  try {
    var _plan = customer && customer.area_plan;
    var _Rplan = globalThis.SUMORA_RESOLUTION;
    if (_plan && _Rplan && typeof _Rplan.conditionsFromAreaPlan === "function") {
      var _siteKey = site === "itandi" ? "itandi" : "realpro";
      var _fp = _Rplan.conditionsFromAreaPlan(_plan, _siteKey);
      if (_fp && _fp.ok) {
        var _miss = (_fp.missing && (_fp.missing[_siteKey] || _fp.missing.itandi || _fp.missing.reins)) || [];
        var _missSet = {};
        for (var _mi = 0; _mi < _miss.length; _mi++) _missSet[String(_miss[_mi])] = true;
        var _stKeep = (_fp.station_names || []).filter(function (s) { return !_missSet[s]; });
        if (_stKeep.length) { conds.station_names = _stKeep; conds._station_via = "area_plan"; }
        if (_siteKey === "itandi" && (_fp.itandi_lines || []).length) {
          conds.itandi_lines = _fp.itandi_lines.slice();
          conds.ward_names = null;
        }
        if (_siteKey === "realpro") {
          if ((_fp.route_ids || []).length) conds.route_ids = _fp.route_ids.slice();
          if ((_fp.realpro_lines || []).length) conds.realpro_lines = _fp.realpro_lines.slice();
        }
        if (conds.area_mode !== "ward" && _stKeep.length) conds.area_mode = "station";
        try {
          if (auditRun && auditRun.runId) {
            _auditStep(auditRun.runId, "area_plan_apply", ("area_planそのまま 駅" + _stKeep.length + "・missing" + _miss.length).slice(0, 80));
          }
        } catch (_) {}
      }
    }
  } catch (_) {}
  // 2026-09-27 AIXツールのメモの検索の指示（web_brain の回だけ）。customer は呼び出し元で重ね済み（_runBatchSearch）、
  //   popup はお客様の登録の条件から欄を作り直すので、同じ上書きを searchOverride で渡して一時調整の欄に入れさせる（pass は area_mode）
  var _searchOverride = (opts && self.AxlxSearchOverride && self.AxlxSearchOverride.sourceAllows(opts.source)) ? self.AxlxSearchOverride.sanitize(opts.search_override) : null;
  // 検索の点検: page-script が fill-done に audit を載せて返す印（popup を通らない経路でも同じ run に届くように）
  if (auditRun) conds._audit_run_id = auditRun.runId;
  // 2026-09-27 自動便の指定を popup にも渡す（旧は popup の経路に届かず、午後の便でも更新日＝人ごと・AD 順・3ページだった）
  var _autoRunMsg = (self.AxlxAutoRun && opts) ? self.AxlxAutoRun.optsFromPayload(opts) : null;

  // ── itandi 専用: 路線名・エリア名を itandi-page-script.js が使うキー形式に変換 ──
  // itandi-page-script.js は cond.itandi_lines と cond.ward_names を参照する。
  // _buildBatchConditions は cond.lines（リアプロ形式）と cond.areas を返すため変換が必要。
  // 修正: areas に駅名が入る場合（desired_area="鶴橋"など）、ward_names として使うのではなく
  //       _resolveLocalFirst で itandi_lines に変換する必要があるため、常に解決を試みる。
  if (site === "itandi") {
    var hasItandiAreaInput = (conds.areas && conds.areas.length) || (conds.lines && conds.lines.length) || (conds.stations && conds.stations.length);
    if (hasItandiAreaInput) {
      try {
        var resolvedItandi = await _resolveLocalFirst(conds, isWide);
        if (resolvedItandi.itandi_line_names && resolvedItandi.itandi_line_names.length) {
          // 路線解決成功 → 路線・駅モード優先（ward_namesは使わない）
          conds.itandi_lines = resolvedItandi.itandi_line_names;
          if (resolvedItandi.station_names && resolvedItandi.station_names.length) {
            conds.station_names = resolvedItandi.station_names;
          }
          conds.ward_names = null; // 路線モード時は所在地フィルターを無効化
        } else {
          // 路線未解決 → 所在地モード（区・市区町村ベース）
          if (resolvedItandi.ward_names && resolvedItandi.ward_names.length) {
            conds.ward_names = resolvedItandi.ward_names;
          } else if (conds.areas && conds.areas.length) {
            conds.ward_names = conds.areas;
          }
          if (resolvedItandi.detail_ward && (!conds.ward_names || !conds.ward_names.length)) {
            conds.ward_names = [resolvedItandi.detail_ward];
          }
        }
      } catch (e) {
        console.warn("[batchAutofill] itandi resolve失敗（デフォルト条件で続行）:", e.message || e);
        // フォールバック: areas をそのまま ward_names として使用
        if (conds.areas && conds.areas.length) {
          conds.ward_names = conds.areas;
        }
      }
    } else if (conds.areas && conds.areas.length) {
      conds.ward_names = conds.areas;
    }
    // 2026-09-29 v2.5.39 通勤の到達時間で駅を選ぶ（駅＋路線を足し、所在地は使わない）
    if (conds.area_mode !== "ward") _applyCommuteReach(conds, "itandi");
  }

  if (site === "realnetpro") {
    // popup.js 経由で完全条件構築（Dijkstra路線展開・API判定含む）を実行する
    // 個別検索（axlx-webapp-search）と同一フロー: chrome.tabs.sendMessage → underbar.js → popup.js → page-script.js
    // ★ switch-customer を先に送り、resolveLocalFirst はその後実行（フォーム入力を即時開始させるため）
    // 2026-09-27 v2.5.32 竹内「重い順から治す」:
    //   ① 入力を始めた合図（page-script の fill-started）が来ない・switch-customer が届かない時は、タブを読み直して1回だけやり直す
    //      （旧は合図を見ず、ページが動かないまま90秒の fill-done 待ちで時間切れ＝点検 24・26）
    //   ② 代わりの直接入力は、先に地域を決め、地域が空なら検索しない（旧は地域を決める前に条件を渡していた＝区のお客様は場所なしの全件検索の恐れ）
    var _G = self.AxlxBatchGuard;
    var _cidStr = String(customer.id);
    var _runId = auditRun && auditRun.runId;
    /**
     * ★ 2.8.282 実測 #1640（2026-11-25 13:14・v2.8.281）:
     *   begin → bulk_phase(autofill) → customer_think → dl:send_bar_show の4段のまま **41分以上** 進まず、
     *   finished も error も付かずに `started` で残った。
     *   ⚠ 原因: `chrome.tabs.sendMessage(axlx-switch-customer)` の返事は underbar.js が
     *     `return true`（非同期の返事）で受けるが、iframe が未作成の時の `startFrame` は
     *     **load の出来事を待つだけで時間切れが無い**。load が来なければ sendResponse が一度も呼ばれず、
     *     `lastError` も出ない → この Promise は**永久に解決しない**（Chrome 側にも待ちの上限が無い）。
     *     一括ループはここで止まり、段は autofill（見回りの進める対象外）なので誰も起こさず、
     *     20秒ごとの励ましが裏を生かし続けるので「止まった」ことにすら気づけない。
     *   → 送る側で**上限を付ける**（下の `_SWITCH_SEND_TIMEOUT_MS`）。時間切れは今までの
     *     「応答が無い」と同じ扱い（1回やり直し → だめなら地域を決めて直接入力）に流す。
     *   ⚠ 上限は underbar の返事の上限（20秒）より長くする（正直な理由を潰さない）。
     */
    var _SWITCH_SEND_TIMEOUT_MS = 30000;
    var _sendSwitch = function () {
      return _withTimeout(new Promise(function(resolve) {
        chrome.tabs.sendMessage(tab.id, {
          type:         "axlx-switch-customer",
          customerId:   _cidStr,
          customerName: customer.customer_name || null,
          site:         "realpro",
          areaMode:     customer.area_mode || null,
          is_wide:      isWide,
          auto_send_all: false,
          // 検索の点検（ブレインの時だけ）: popup が同じ run_id で started（入れようとした条件）を送り、page-script に渡す
          auditRunId:   auditRun ? auditRun.runId : null,
          trigger:      auditRun ? auditRun.trigger : null,
          commandId:    auditRun ? auditRun.commandId : null,
          searchOverride: _searchOverride, // 2026-09-27 その回だけの一時調整（無ければ null）
          autoRun:      _autoRunMsg,     // 2026-09-27 自動便の指定（午後の便の更新日・更新順・ページ数。自動便でなければ null）
          tierRank:     opts && Number(opts.tierRank) === 2 ? 2 : 1, // ★ 2.8.374: popup が第2希望の条件で入れる
        }, function(resp) {
          if (chrome.runtime.lastError) {
            console.warn("[batchAutofill] realnetpro axlx-switch-customer error:", chrome.runtime.lastError.message);
            resolve({ ok: false, why: String(chrome.runtime.lastError.message || "lastError").slice(0, 120), busyCustomerId: null }); return;
          }
          resolve({
            ok: !!(resp && resp.ok),
            why: resp && resp.ok ? null : ("popup: " + ((resp && resp.reason) || "ok=false")),
            busyCustomerId: resp && resp.busyCustomerId ? String(resp.busyCustomerId) : null,
          });
        });
      }), _SWITCH_SEND_TIMEOUT_MS, "realpro_switch");
    };
    /**
     * ★ 2026-11-18 竹内さん「お客さん検索中や選択中上書きしないように ちゃんと１人のお客さん完了してから次のお客さんに移るように」:
     *   旧は読み直しの前だけ fillRunning を見ていた（最初の1回目は見ずに次のお客さんを送っていた）。
     *   → 送る前に必ずタブを見て、別のお客さんの入力が進んでいる間は待つ。待ちきれなければ見送る（上書きしない）。
     */
    var _H = self.AxlxCustomerHandoff;
    var _waitT0 = Date.now();
    var _waitNoted = false;
    var _prevSendNoted = false;
    for (;;) {
      var _pv = await _probeRealproTab(tab.id);
      var _hd = _H ? _H.tabHandoffDecision(_pv, _cidStr, Date.now() - _waitT0) : "go";
      /**
       * ★ 2026-11-18 竹内さん「ほかのお客さんの情報が上書きされたりしてしまう」（17:39 平田さんの単発の入力中に Tatsuki さんの一括が入った）:
       *   入力が終わっていても、別のお客さんの一連（検索〜送付）のロックが残っている間は待つ（送付の途中を上書きしない）。
       */
      if (_hd === "go") {
        var _lockJob = null;
        try {
          var _lk = await chrome.storage.local.get("axlx_pipeline_job");
          _lockJob = _lk && _lk.axlx_pipeline_job;
        } catch (_) { _lockJob = null; }
        var _lockOther = !!(_lockJob && _lockJob.customerId && String(_lockJob.customerId) !== String(_cidStr)
          && _pipelineJobLive(_lockJob));
        var _staleLockCid = _lockOther ? _bulkStaleLockCid(_lockJob, _cidStr) : null;
        if (_staleLockCid) {
          _auditStep(_runId, "stale_prev_lock_dropped", "前客 " + _staleLockCid.slice(0, 8) + " は送付完了済み→残っていた鍵を外して進む");
          try { await _withTimeout(_releasePipelineLock("bulk_stale_prev_lock", _staleLockCid), 3000, "stale_prev_lock"); } catch (_) {}
          _lockOther = false;
        }
        if (_lockOther) {
          _hd = (Date.now() - _waitT0) < (_H ? _H.OTHER_FILL_WAIT_MS : 10 * 60 * 1000) ? "wait" : "give_up";
          _pv = Object.assign({}, _pv, { fillCustomerId: _lockJob.customerId });
        }
      }
      /**
       * ★ 2026-11-19 #1530/#1531 竹内さん「連続でお客さん検索する際に…止まらないようにする」:
       *   前客の「入力」が終わっても、検索を押した後の一覧の取得・送付がまだ（前客の点検の回が開いている）なら待つ。
       *   旧は入力が終わった所で次客へ進み、前客の送付は次客の回と照らされて断られていた（owner_mismatch×2→前客は6分で idle_close）。
       */
      if (_hd === "go") {
        try {
          var _ps = await chrome.storage.session.get("axlx_pending_auto_send");
          var _pa = _ps && _ps.axlx_pending_auto_send;
          var _paCid = _pa && _pa.customerId ? String(_pa.customerId) : null;
          if (_paCid && _paCid !== _cidStr && Date.now() - Number(_pa.ts || 0) < 10 * 60 * 1000
            && _auditTracker && _auditTracker.findOpen && _auditTracker.findOpen(_paCid, "realpro")) {
            _hd = (Date.now() - _waitT0) < (_H ? _H.OTHER_FILL_WAIT_MS : 10 * 60 * 1000) ? "wait" : "go";
            _pv = Object.assign({}, _pv, { fillCustomerId: _paCid });
            if (_hd === "wait" && !_prevSendNoted) {
              _prevSendNoted = true;
              _auditStep(_runId, "wait_prev_send", "前客 " + _paCid.slice(0, 8) + " の検索後の取得・送付が終わるまで待つ");
            }
          }
        } catch (_) {}
      }
      if (_pv && _pv.fillCustomerId && String(_pv.fillCustomerId) !== _cidStr) {
        try { _watchSet({ prevCustomerId: String(_pv.fillCustomerId) }, "realnetpro"); } catch (_) {}
      }
      if (_hd === "go") {
        if (_waitNoted) _auditStep(_runId, "wait_prev_customer_done", Math.round((Date.now() - _waitT0) / 1000) + "秒待って前客の入力が終わった");
        try { _watchSet({ prevCustomerId: null }, "realnetpro"); } catch (_) {}
        if (_waitNoted && _manualBulkAlive && _bulkPhase && _bulkPhase.phase === "autofill_wait_prev") _bulkPhaseSet("autofill", 300000, {});
        break;
      }
      if (_hd === "give_up") {
        try { _watchSet({ prevCustomerId: null }, "realnetpro"); } catch (_) {}
        _auditStep(_runId, "wait_prev_customer_give_up", "前客の入力が終わらない cid=" + String(_pv.fillCustomerId || "").slice(0, 8));
        _endFillDoneWaiter("realnetpro", _cidStr, "別客の入力が進行中");
        throw new Error("AXLX_OTHER_FILL_RUNNING: 前のお客さんの条件入力が終わらないため、上書きせず見送ります");
      }
      if (_batchShouldStop) throw new Error("__BATCH_STOPPED__");
      if (!_waitNoted) {
        _waitNoted = true;
        _auditStep(_runId, "wait_prev_customer", "前客の入力中→終わるまで待つ cid=" + String(_pv.fillCustomerId || "").slice(0, 8));
        _watchSet({ waitingFor: "前のお客さんの入力が終わるのを待っています" }, "realnetpro");
        /**
         * ★ 2.8.295（コード調べ・高3）: 段が autofill（上限300秒）のままここで最大10分待つと、
         *   見回りの _bulkAutofillDeadKick が「入力を始めていない」と見て同じ客をもう1本回し、二重に入力し得た。
         *   → 待っている間は別の段（autofill_wait_prev・見回りは触らない）にし、待ち終えたら autofill に戻す。
         */
        if (_manualBulkAlive && _bulkPhase && _bulkPhase.phase === "autofill") {
          _bulkPhaseSet("autofill_wait_prev", (_H ? _H.OTHER_FILL_WAIT_MS : 10 * 60 * 1000) + 60000, {});
        }
      }
      await new Promise(function (r) { setTimeout(r, 2000); });
    }
    // 前に残った「検索した印」を捨て、このお客さんの入力が始まった印を先に置く（入力が始まるまでの間に前の一覧を押させない）
    try {
      await chrome.storage.session.remove(["axlx_pending_auto_send", "axlx_auto_next_page"]);
      await chrome.storage.session.set({ axlx_fill_busy: { at: Date.now(), customerId: _cidStr, why: "batch_customer_start" } });
    } catch (_) {}
    var _startTimeout = _G ? _G.FILL_START_TIMEOUT_MS : 25000;
    var _started = false;
    var _lastKnownRealproUrl = "";
    try {
      var _t0 = await chrome.tabs.get(tab.id);
      _lastKnownRealproUrl = String((_t0 && (_t0.url || _t0.pendingUrl)) || "");
    } catch (_) { _lastKnownRealproUrl = ""; }
    for (var _attempt = 0; _attempt < 2 && !_started; _attempt++) {
      if (_attempt > 0) {
        /**
         * ★ 2026-11-17 次客バグ根本: no_fill_start のたびに tab_reload すると、
         *   別客の fill 中／同客の fill が既に走っているのにページを壊す（DB実測多数）。
         *   → 先に fillRunning を見て、同客なら reload せず続行／別客なら更新しない。
         */
        var _probeBeforeReload = await _probeRealproTab(tab.id);
        if (_probeBeforeReload && _probeBeforeReload.url) _lastKnownRealproUrl = _probeBeforeReload.url;
        if (_probeBeforeReload.fillRunning) {
          if (_probeBeforeReload.fillCustomerId && String(_probeBeforeReload.fillCustomerId) === String(_cidStr)) {
            _auditStep(_runId, "fill_started_inferred", "同客fillRunning→読み直さず続行");
            _started = true;
            break;
          }
          if (_probeBeforeReload.fillCustomerId && String(_probeBeforeReload.fillCustomerId) !== String(_cidStr)) {
            _auditStep(_runId, "reload_skip_other_fill", "別客fill中→強制更新しない cid=" + String(_probeBeforeReload.fillCustomerId).slice(0, 8));
            _endFillDoneWaiter("realnetpro", _cidStr, "別客の入力が進行中");
            throw new Error("AXLX_OTHER_FILL_RUNNING: 別のお客さんの条件入力中のため、ページを更新せず見送ります");
          }
          /**
           * ★ 2026-11-19 (2.8.126) audit 1533→1535（画面更新されて止まった）:
           *   入力中だが**誰の入力か分からない**（番号なし＝人の手動の単発）。旧は上の2つに当たらず読み直しへ進み、
           *   人の入力を壊した。自分の入力は番号付きで始まるので、番号なしの入力中は別の入力＝読み直さず見送る。
           */
          if (!_probeBeforeReload.fillCustomerId) {
            _auditStep(_runId, "reload_skip_unknown_fill", "番号なしのfill中（人の単発など）→強制更新しない");
            _endFillDoneWaiter("realnetpro", _cidStr, "別の入力が進行中");
            throw new Error("AXLX_OTHER_FILL_RUNNING: 別の入力（お客さん不明）が進行中のため、ページを更新せず見送ります");
          }
        }
        /**
         * ★ 2.8.252 audit#1616: message channel closed の直後に page_script_dead 扱いで
         *   裸 main.php へ飛ばすと検索結果も入力中も消える。通路切れは再送が先。
         */
        if (_G && _G.isSwitchChannelError && _G.isSwitchChannelError(_lastWhy)) {
          _auditStep(_runId, "switch_channel_retry", "通路切れ→ページ壊さず再送 " + String(_lastWhy || "").slice(0, 40));
          await new Promise(function (r) { setTimeout(r, 900); });
          _restartFillDoneWaiter("realnetpro", _cidStr);
        } else {
          // 1回だけやり直す: タブを開き直し・fill-done の待ちを数え直してから
          tab = await _ensureRealproTab(
            tab,
            auditRun,
            _lastWhy && /^popup|Receiving end|Could not establish|message channel|asynchronous response/i.test(_lastWhy)
              ? "content_script_dead"
              : "page_script_dead",
            _cidStr,
            _lastKnownRealproUrl,
          );
          _restartFillDoneWaiter("realnetpro", _cidStr);
        }
      }
      // content.js に現在の顧客IDを事前通知（fill-done relay に customerId を付与するため）
      try { await _withTimeout(chrome.tabs.sendMessage(tab.id, { type: "axlx-set-fill-customer", customerId: _cidStr }), 4000, "set_fill_customer"); } catch(_) {}
      /**
       * ★ 2026-11-17: 新客の検索開始時に送る相手（storage）もその客へ揃える。
       *   popup が一連ロック中に次客を選んでいた／未開の時でも、物件保存が前客のままになる抜けを止める。
       */
      try {
        await chrome.storage.local.set({
          current_customer_id: _cidStr,
          current_customer_name: (customer && customer.customer_name) || null,
        });
      } catch (_) {}
      // ★ 2.8.202: 客ごとの思考（決定論）→ 動き計画
      try { await _refreshCustomerThink(customer, auditRun); } catch (_) {}
      // ★ 2.8.126: このラン（お客さん）のマウスの動き計画をAPIから（失敗・遅い時は何もしない）
      try { await _refreshMotionPlan(); } catch (_) {}
      var _startP = _createFillStartWaiter(_cidStr, _startTimeout);
      var _sw = await _sendSwitch();
      /**
       * ★ 2.8.282: 上限（30秒）で打ち切った時は理由をはっきり残す（#1640 はここで永久に待っていた）。
       *   扱いは「応答が無い」と同じ（1回だけ読み直してやり直す → だめなら直接入力）。
       */
      if (_sw && _sw.__timeout) {
        _sw = { ok: false, why: "switch-no-answer-timeout", busyCustomerId: null };
        _auditStep(_runId, "switch_timeout", "axlx-switch-customer の返事が " + Math.round(_SWITCH_SEND_TIMEOUT_MS / 1000) + "秒来ない→応答なしとして扱う（" + (_attempt + 1) + "回目）");
      }
      // ★ 前客完了直後の競合: popup が pipeline_busy で拒否したら強制解除して1回だけ再送
      //   ⚠ 前客が送付途中（axlx_pipeline_send_hold）の時は強制解除しない＝bulk を壊さない
      if (!_sw.ok && /pipeline_busy/.test(String(_sw.why || ""))) {
        var _sendHold = null;
        try {
          var _hSt = await chrome.storage.local.get("axlx_pipeline_send_hold");
          _sendHold = _sendHoldCid(_hSt && _hSt.axlx_pipeline_send_hold);
        } catch (_) {}
        if (_sendHold) {
          _auditStep(_runId, "pipeline_busy_send_hold", "前客送付途中 cid=" + String(_sendHold).slice(0, 8));
          throw new Error("AXLX_PIPELINE_SEND_HOLD: 前のお客さんの送付が完了していません（batch_timeout・進捗あり）");
        }
        /**
         * ★ 2026-11-18 竹内さん「ほかのお客さんの情報が上書きされたりしてしまう」:
         *   旧はここで別のお客さんのロックを強制解除して再送していた（人が押した単発の入力・送付を上書きした）。
         *   → storage にまだ別のお客さんのロックがあれば解除しない（見送る）。無い時（popup のメモリだけ残り）だけ再送。
         */
        var _busyJob = null;
        try {
          var _bj = await chrome.storage.local.get("axlx_pipeline_job");
          _busyJob = _bj && _bj.axlx_pipeline_job;
        } catch (_) { _busyJob = null; }
        if (_busyJob && _busyJob.customerId && String(_busyJob.customerId) !== String(_cidStr)
            && _pipelineJobLive(_busyJob)) {
          _auditStep(_runId, "pipeline_busy_other", "別客の一連が進行中→上書きせず見送り cid=" + String(_busyJob.customerId).slice(0, 8));
          _endFillDoneWaiter("realnetpro", _cidStr, "別客の一連が進行中");
          throw new Error("AXLX_OTHER_FILL_RUNNING: 別のお客さんの検索〜送付が進行中のため、上書きせず見送ります");
        }
        console.warn("[batchAutofill] realnetpro: pipeline_busy（storage は空）→ 再送（" + (_attempt + 1) + "回目）");
        await new Promise(function (r) { setTimeout(r, 250); });
        _sw = await _sendSwitch();
      }
      var _lastWhy = _sw.why;
      if (_sw.ok) {
        _started = await _startP;
        if (!_started) {
          // fill-started を取りこぼしても、ページ上で同客 fill が走っていれば開始扱い
          try {
            var _probeMiss = await _probeRealproTab(tab.id);
            if (_probeMiss.fillRunning && _probeMiss.fillCustomerId && String(_probeMiss.fillCustomerId) === String(_cidStr)) {
              _auditStep(_runId, "fill_started_inferred", "fill-started未着だが同客fillRunning");
              _started = true;
            }
          } catch (_) {}
        }
        if (!_started) {
          _lastWhy = "fill-started が " + Math.round(_startTimeout / 1000) + "秒来ない";
          console.warn("[batchAutofill] realnetpro: popup は応答したがページが入力を始めない（" + (_attempt + 1) + "回目）");
          _auditStep(_runId, "no_fill_start", (_attempt + 1) + "回目: " + _lastWhy);
        }
      } else {
        _auditStep(_runId, "switch_fail", (_attempt + 1) + "回目: " + (_sw.why || "未応答"));
      }
    }
    if (!_started && _sw && _sw.ok) {
      // popup には届くのにページが2回とも入力を始めない → 検索しない（90秒待たない）
      _endFillDoneWaiter("realnetpro", _cidStr, "入力が始まらない");
      throw new Error("AXLX_NO_FILL_START: リアプロのページが条件の入力を始めませんでした（読み直して1回やり直しても）");
    }
    if (!_started) {
      // フォールバック: underbar.js / popup.js 未応答（読み直した後も）→ 先に地域を決めてから直接 fill
      console.warn("[batchAutofill] realnetpro: axlx-switch-customer 未応答 → 地域を決めてから直接入力");
      _auditStep(_runId, "popup_fallback", "switch-customer 未応答 → 直接入力（" + (_lastWhy || "未応答") + "）");
      await _applyRealproResolved(conds, isWide);
      var _gate = _G ? _G.locationGate(conds) : { ok: true, mode: "unknown" };
      _auditPostIntended(auditRun, site, conds);
      if (!_gate.ok) {
        _auditStep(_runId, "no_location", "希望エリア「" + (customer.desired_area || "") + "」から地域を決められない → 検索しない");
        _endFillDoneWaiter("realnetpro", _cidStr, "地域なし");
        throw new Error("AXLX_NO_LOCATION: 希望エリアから地域を決められないため検索しません（全件検索の防止）");
      }
      var _fbStartP = _createFillStartWaiter(_cidStr, _startTimeout);
      _axAttachStationAliases(conds);
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        // ★ 2026-11-20: お客さんの番号を付けて渡す（番号無しだと完了の合図が誰の物か分からず、前客の断りも効かない）。
        //   「入力を始めた」合図は page-script が断るかを決めた後に番号付きで出す
        func: function(c, cid) {
          window.postMessage({ from: "aixlinx-fill", conditions: c, customerId: cid || null }, "*");
        },
        args: [conds, _cidStr || null]
      });
      if (!(await _fbStartP)) {
        _endFillDoneWaiter("realnetpro", _cidStr, "直接入力も始まらない");
        throw new Error("AXLX_NO_FILL_START: リアプロのページが条件の入力を始めませんでした（直接入力でも）");
      }
    } else {
      // switch-customer 送信後に _resolveLocalFirst を実行（_scrapeAndSendRealpro 用の条件補完）
      // フォーム入力はすでに popup.js 側で開始済みのため、ここでのAPI呼び出しが遅延しても問題なし
      await _applyRealproResolved(conds, isWide);
    }
  } else if (site === "itandi") {
    // popup.js 経由で完全条件構築（ITANDI_LINE_MAP_FILL・Dijkstra路線展開含む）を実行する
    // リアプロと同一フロー: chrome.tabs.sendMessage → underbar.js → popup.js → itandi-page-script.js
    // itandi-content.js に現在の顧客IDを事前通知（fill-done relay に customerId を付与するため）
    // v2.5.48: itandi-bulk-dl.js もこの合図を受け、自動の送信は「この入力を始めさせたお客様」で送る（popup の今の選択を後から読まない・名前も渡す）
    try { await _withTimeout(chrome.tabs.sendMessage(tab.id, { type: "axlx-set-fill-customer", customerId: String(customer.id), customerName: customer.customer_name || null }), 4000, "set_fill_customer"); } catch(_) {}
    // ★ 2026-11-17: 新客開始時に送る相手 storage を揃える（リアプロと同じ・物件が前客に付く抜け防止）
    try {
      await chrome.storage.local.set({
        current_customer_id: String(customer.id),
        current_customer_name: customer.customer_name || null,
      });
    } catch (_) {}
    /**
     * ★ 2.8.282: リアプロと同じ穴（返事の上限が無い）を塞ぐ。
     *   underbar.js の非同期の返事が来ないとこの Promise は永久に解決しない（実測 #1640 と同じ型）。
     */
    var _sendItandiSwitch = function () {
      return _withTimeout(new Promise(function(resolve) {
        chrome.tabs.sendMessage(tab.id, {
          type:          "axlx-switch-customer",
          customerId:    String(customer.id),
          customerName:  customer.customer_name || null,
          site:          "itandi",
          areaMode:      customer.area_mode || null,
          is_wide:       isWide,
          auto_send_all: false,
          auditRunId:    auditRun ? auditRun.runId : null,
          trigger:       auditRun ? auditRun.trigger : null,
          commandId:     auditRun ? auditRun.commandId : null,
          searchOverride: _searchOverride, // 2026-09-27 その回だけの一時調整（無ければ null）
          autoRun:       _autoRunMsg,     // 2026-09-27 自動便の指定（自動便でなければ null）
          tierRank:      opts && Number(opts.tierRank) === 2 ? 2 : 1, // ★ 2.8.374: popup が第2希望の条件で入れる
        }, function(resp) {
          if (chrome.runtime.lastError) {
            console.warn("[batchAutofill] itandi axlx-switch-customer error:", chrome.runtime.lastError.message);
            resolve({ ok: false, why: String(chrome.runtime.lastError.message || "lastError").slice(0, 120), busyCustomerId: null }); return;
          }
          resolve({
            ok: !!(resp && resp.ok),
            why: resp && resp.ok ? null : ("popup: " + ((resp && resp.reason) || "ok=false")),
            busyCustomerId: resp && resp.busyCustomerId ? String(resp.busyCustomerId) : null,
          });
        });
      }), 30000, "itandi_switch");
    };
    var _itSw = await _sendItandiSwitch();
    if (_itSw && _itSw.__timeout) {
      _itSw = { ok: false, why: "switch-no-answer-timeout", busyCustomerId: null };
      _auditStep(auditRun && auditRun.runId, "switch_timeout", "itandi の axlx-switch-customer の返事が30秒来ない→応答なしとして扱う");
    }
    if (!_itSw.ok && /pipeline_busy/.test(String(_itSw.why || ""))) {
      var _itSendHold = null;
      try {
        var _itHSt = await chrome.storage.local.get("axlx_pipeline_send_hold");
        _itSendHold = _sendHoldCid(_itHSt && _itHSt.axlx_pipeline_send_hold);
      } catch (_) {}
      if (_itSendHold) {
        throw new Error("AXLX_PIPELINE_SEND_HOLD: 前のお客さんの送付が完了していません（batch_timeout・進捗あり）");
      }
      // ★ 2026-11-18: リアプロと同じく、別のお客さんのロックが残っている間は強制解除しない（上書きしない）
      var _itBusyJob = null;
      try {
        var _itBj = await chrome.storage.local.get("axlx_pipeline_job");
        _itBusyJob = _itBj && _itBj.axlx_pipeline_job;
      } catch (_) { _itBusyJob = null; }
      if (_itBusyJob && _itBusyJob.customerId && String(_itBusyJob.customerId) !== String(customer && customer.id)
          && _pipelineJobLive(_itBusyJob)) {
        throw new Error("AXLX_OTHER_FILL_RUNNING: 別のお客さんの検索〜送付が進行中のため、上書きせず見送ります");
      }
      console.warn("[batchAutofill] itandi: pipeline_busy（storage は空）→ 再送");
      await new Promise(function (r) { setTimeout(r, 250); });
      _itSw = await _sendItandiSwitch();
    }
    var batchItandiSwitched = !!(_itSw && _itSw.ok);
    if (!batchItandiSwitched) {
      // フォールバック: underbar.js / popup.js 未応答 → 解決済み条件で直接 fill
      console.warn("[batchAutofill] itandi: axlx-switch-customer 未応答 → direct fallback");
      _auditStep(auditRun && auditRun.runId, "popup_fallback", "switch-customer 未応答 → 直接入力");
      _auditPostIntended(auditRun, site, conds);
      _axAttachStationAliases(conds);
      if (auditRun && auditRun.runId && !conds._audit_run_id) conds._audit_run_id = auditRun.runId;
      var itandiFbSent = await new Promise(function(resolve) {
        chrome.tabs.sendMessage(tab.id, { type: "axlx-itandi-autofill", conditions: conds, customerId: String(customer.id) }, function(resp) {
          resolve(!chrome.runtime.lastError && !!(resp && resp.ok));
        });
      });
      if (!itandiFbSent) {
        console.warn("[batchAutofill] itandi sendMessage未確認, executeScript fallback");
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: function(c, cid) {
            window.postMessage({ from: "axlx-itandi-autofill-initiated", customerId: cid || null }, "*");
            window.postMessage({ from: "axlx-itandi-fill-exec", conditions: c, customerId: cid || null }, "*");
          },
          args: [conds, String(customer.id)]
        });
      }
    }
  } else {
    // reins
    _auditPostIntended(auditRun, site, conds);
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: function(c) { window.dispatchEvent(new CustomEvent("axlx-reins-fill", { detail: c })); },
      args: [conds]
    });
  }
  // 解決済み条件を返す（呼び出し元でスクレイプ+比較に再利用できるようにする）
  return conds;
}

// リアプロの場所（区のコード・路線・駅・詳細の区）を決めて conds に入れる（旧は _batchAutofill の中にあった物を1つに）。
//   2026-09-27 v2.5.32: 直接入力の経路はこれを「条件をページへ渡す前」に呼ぶ（地域が空なら locationGate で検索しない）
async function _applyRealproResolved(conds, isWide) {
  if (!((conds.areas && conds.areas.length) || (conds.lines && conds.lines.length) || (conds.stations && conds.stations.length))) return conds;
  try {
    var r = await _resolveLocalFirst(conds, isWide);
    if (r.city_codes && r.city_codes.length) conds.city_codes = r.city_codes;
    if (r.route_ids && r.route_ids.length) conds.route_ids = r.route_ids;
    if (r.station_names && r.station_names.length) conds.station_names = r.station_names;
    if (r.detail_ward) conds.detail_ward = r.detail_ward;
  } catch (e) {
    console.warn("[batchAutofill] realnetpro resolve失敗（デフォルト条件で続行）:", e.message || e);
  }
  _applyCommuteReach(conds, "realpro");
  return conds;
}

// 2026-09-29 v2.5.39 直接入力の経路（popup が応答しない時の代わり）でも通勤の到達時間で駅を選ぶ（popup.js planCommuteReachFor と同じ決め方）。
//   通勤の列（commute_station・commute_minutes）と希望エリアの文から、目的の駅に N 分以内（乗り換え1回まで）で着く駅を拡張の辞書の駅名で足し、
//   リアプロは駅の沿線（route_ids）・itandi は路線（itandi_lines）も足す。手で駅を指定した条件（stations）は広げない。読めない時は何もしない
function _applyCommuteReach(conds, site) {
  try {
    var T = self.AxlxOsakaTransit, Rc = self.AxlxCommuteReach, R = globalThis.SUMORA_RESOLUTION;
    if (!T || !Rc || !R || !conds) return null;
    if (conds.stations && conds.stations.length) return null;
    var plan = Rc.planCommuteReach(
      { commute_station: conds.commute_station || null, commute_minutes: conds.commute_minutes || null, desired_area: conds.desired_area || (conds.areas || []).join("・") },
      T,
      { extLinesOf: function (w) { return R.STATION_LINE_MAP[w] || null; }, lineOrderOf: function (l) { return R.LINE_STATION_ORDER[l] || []; } }
    );
    if (!plan) return null;
    conds.commute = Rc.reachAudit(plan);
    if (!plan.extStations.length) { console.log("[bg] 通勤の条件はあるが駅は広げない(" + site + "): " + Rc.reachSummary(plan)); return plan; }
    var st = (conds.station_names || []).slice();
    plan.extStations.forEach(function (s) { if (st.indexOf(s) < 0) st.push(s); });
    conds.station_names = st;
    if (site === "realpro") {
      var rid = (conds.route_ids || []).slice();
      plan.lines.forEach(function (l) { var r = R.lineNameToRouteId(l); if (r && rid.indexOf(r) < 0) rid.push(r); });
      conds.route_ids = rid;
    } else if (site === "itandi") {
      var il = (conds.itandi_lines || []).slice();
      plan.lines.forEach(function (l) {
        var v = R.ITANDI_LINE_MAP_FILL[l];
        (Array.isArray(v) ? v : (v ? [v] : [])).forEach(function (m) { if (il.indexOf(m) < 0) il.push(m); });
      });
      conds.itandi_lines = il;
      conds.ward_names = null; // 路線・駅で検索（所在地は使わない）
    }
    console.log("[bg] 通勤の到達時間で駅を選択(" + site + "): " + Rc.reachSummary(plan));
    return plan;
  } catch (e) {
    console.warn("[bg] 通勤の到達時間の読み取りに失敗（続行）:", (e && e.message) || e);
    return null;
  }
}

// 3つ目の引数 opts はコマンドの payload（または手動の一括検索の { rp_update_days }）。
//   rp_update_days … 出どころを問わず使う（2026-09-25 竹内「更新日も拡張ツールと連動」・web_brain／手動の一括／自動便）
//   sort / max_pages … 自動便（source="auto_schedule"）だけ（手動の一括検索は今までどおり）
//   2026-09-30 v2.5.44 sort / max_pages は auto-run.js optsFromPayload の1か所から（お客様ごとの計画 plan_by_customer[id]・広げての続きの上の sort・max_pages も）。
//     手動の一括検索・AIXツールの一括検索（sort も max_pages も無い）は今まで通り null
/**
 * ★ 2026-11-16 録画: 自動で「敷金・礼金なし」が外れていた。
 *   `_buildBatchConditions` が shikirei_free を送っていなかった（popup の adj 経路だけ付いていた）。
 *   → 顧客メモ／要望文から希望を拾って条件に載せる。
 */
function _detectShikireiFlag(c) {
  try {
    if (!c) return false;
    if (c.shikirei_free === true || c.shikirei_free === "true" || c.shikirei_free === 1) return true;
    if (c.prefer_no_shikirei === true || c.prefer_no_shikirei === "true") return true;
    var text = [
      c.preferences, c.ng_points, c.other_requests, c.property_memo, c.notes,
      c.additional_conditions, c.raw_format_text, c.condition_summary,
    ].filter(Boolean).join(" ");
    return /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0|初期費用.*抑/.test(text);
  } catch (_) { return false; }
}

/**
 * 2026-12-08 D: search_mode（needs_check=false の時だけ place で所在地／駅を選ぶ。無ければ今まで通り area_mode）
 *   place/mode "location" → ward、"station" → station。tiered は段の順で扱う（area_mode は触らない）。
 */
function _areaModeFromSearchMode(c) {
  try {
    var sm = c && c.search_mode;
    if (!sm || typeof sm !== "object") return null;
    if (sm.needs_check === true) return null;
    if (sm.needs_check !== false) return null;
    var mode = String(sm.mode || "");
    if (mode === "tiered") return null;
    var place = sm.place != null ? String(sm.place) : mode;
    if (place === "location") return "ward";
    if (place === "station") return "station";
    return null;
  } catch (_) { return null; }
}

function _buildBatchConditions(c, isWide, opts) {
  var _arOpts = (self.AxlxAutoRun && opts) ? self.AxlxAutoRun.optsFromPayload(opts) : null;
  var _rpDays = opts && opts.rp_update_days != null ? (Number(opts.rp_update_days) || null) : null;
  // desired_area (文字列) → areas (配列) 変換
  var areaArr = [];
  if (c.areas && c.areas.length) {
    areaArr = c.areas;
  } else if (c.desired_area) {
    areaArr = c.desired_area.split(/[・、,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  }
  // D: search_mode が決まっていれば area_mode より先に見る
  var _smArea = _areaModeFromSearchMode(c);
  /**
   * ★ 2026-11-15 竹内さん「物件探しの条件を、検索の直前に読み直す件」（依頼2-3）
   *   「検索の条件に、次の2つも並べる: その他の要望（other_requests を「・」で区切った1つずつ）／必須・できれば（requirement_strength）」
   *
   *   ⚠ `other_requests` は**文字列**（例:「ペット可・2階以上・角部屋」）で来る事も、
   *     **配列**で来る事もある（サーバーの形が1つに決まっていない）。
   *   → どちらでも**1つずつの配列**にする（`・` `、` `,` で区切る・空は捨てる・上限12個）。
   *     ⚠ 検索の欄（page-script）はこの配列を「その他の要望」として使う。
   *       ⚠ 使えるかは page-script 側の対応次第（未対応でも**捨てない**＝`other_requests_list` として残す）。
   */
  var otherList = (function () {
    try {
      var v = c.other_requests;
      if (v == null) return [];
      var arr = Array.isArray(v) ? v : String(v).split(/[・、,／\/]+/);
      return arr.map(function (x) { return String(x == null ? "" : x).trim(); })
        .filter(function (x) { return !!x; })
        .filter(function (x, i, a) { return a.indexOf(x) === i; })   // 重複を消す
        .slice(0, 12);
    } catch (_) { return []; }
  })();
  return {
    is_wide: !!isWide, // 修正5: page-script 側の広ロジック（間取り拡張等）に伝搬
    // ★ 2.8.372: 検索終わりの「直前の検索」が第1／第2希望を言えるように、入れた段を条件へ残す
    tierRank: opts && Number(opts.tierRank) > 0 ? Number(opts.tierRank) : null,
    // 2026-09-29 v2.5.39 通勤の到達時間で駅を選ぶ材料（_applyCommuteReach が読む。page-script は使わない）
    commute_station: c.commute_station || null,
    commute_minutes: c.commute_minutes || null,
    desired_area: c.desired_area || null,
    area_mode: _smArea || ((c.area_mode === 'both') ? null : (c.area_mode || null)), // search_mode 優先／'both'はnull
    area_plan: c.area_plan || null,
    search_mode: c.search_mode || null,
    rent_max: c.rent_max || null,
    requirement_strength: c.requirement_strength || null, // v2.5.79 広げて検索でも家賃の上限を上げない「必ず」の印（resolution-core）
    /**
     * ★ 2026-11-15 依頼2-3: その他の要望を**1つずつの配列**で渡す（検索の条件に並べる）。
     *   ⚠ `other_requests`（元の文字列）も残す（page-script が今まで通り読めるように）。
     */
    other_requests: c.other_requests || null,
    other_requests_list: otherList,
    rent_min: c.rent_min_search || c.rent_min || null, // 2026-10-02 ⑫ 書いた下限・無ければ上限から出したおおよその下限（サーバーの rent_min_search）
    walk_minutes: c.walk_minutes || null,
    building_age: c.building_age || null,
    floor_plan: c.floor_plan || null,
    // ★ 2.8.351 竹内さん 2026-12-11: 一括でも広さをリアプロ／ITANDI の欄へ（一人ずつは content が area_min に読み替え済み・一括だけ欠落していた）
    //   読む側: page-script square_meter_l／itandi floor_area_amount:gteq は cond.area_min。レインズは入れない（reins-page-script で見送る）。
    area_min: c.floor_area_min || c.area_min || c.min_area || null,
    area_max: c.floor_area_max || c.area_max || c.max_area || null,
    areas: areaArr,
    lines: c.lines || [],
    stations: c.stations || [],
    prefecture: c.prefecture || null,
    city: c.city || null,
    // 2026-09-19 竹内: 自動便だけ更新日・並び順・ページ数を指定する（手動の一括検索は null＝今までどおり）
    //   更新日は page-script.js が select[name="update_date"] に入れる（個別検索と同じ欄）
    //   v2.5.34: ITANDI の直接入力の経路でも同じ値を itandi-page-script.js が「募集条件更新 N日以内」の欄に打つ（null＝空のまま）
    rp_update_days: _rpDays,
    sort_order: _arOpts ? (_arOpts.sort || null) : null,
    max_pages: _arOpts ? (_arOpts.max_pages || null) : null,
    /**
     * ★ 2026-11-16: 自動バッチでも敷礼なしを載せる（旧は欠落 → 画面で未チェック）。
     */
    shikirei_free: _detectShikireiFlag(c),
    prefer_no_shikirei: _detectShikireiFlag(c),
    pet_ok: !!(c.pet === true || c.pet === "true" || c.pet === 1),
    structure_types: (function () {
      try {
        if (Array.isArray(c.structure_types)) return c.structure_types;
        if (typeof c.structure_types === "string" && c.structure_types.trim()) {
          return c.structure_types.split(/[,、・\/\.\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        }
      } catch (_) {}
      return [];
    })(),
  };
}

/**
 * ★ 2026-11-15 竹内さん「物件探しの条件を、検索の直前に読み直す件」（依頼2）
 *
 *   ⚠ 背景: 会話からお客様の最新の条件を判断して `property_customers` を更新する流れを Claude が作った。
 *     だが拡張が**古い条件のまま検索**すると、更新が物件出しに効かない。
 *   → 検索を始める直前に、その人の行だけ読み直す（`?id=<id>` が使えるならそれ・無ければ一覧から拾う）。
 *
 *   何をするか:
 *     ① `cache: "no-store"` で読み直す（キャッシュを使わない）
 *     ② `updated_at` が**前の検索より新しければ**「条件が変わった」印を画面に出す
 *        （`_nudge` があればそこに・無ければ console）
 *     ③ 読めなければ**古い条件では検索せず、そのお客さんを飛ばす**（2.8.318・理由を残す）
 *
 *   ⚠ 返すのは**顧客オブジェクト**（読めなければ元の物をそのまま返す）。
 *   ⚠ 条件の中身（賃料・エリア等）はサーバーが作った物をそのまま使う（拡張で作り直さない）。
 *
 * @param {object|null} c いま使っている顧客
 * @param {string} site サイト名（印を出す時の文言用）
 * @returns {Promise<object|null>} 読み直した顧客（失敗時は元の物）
 */
/**
 * ★ 2026-11-20 竹内さん「連続でお客さんちゃんと検索できるように」:
 *   顧客一覧（/api/property-customers）は1回失敗すると一括・バッチ全体が「顧客データ取得失敗」で止まっていた
 *   （Vercel の起き上がり・DB が一瞬重い時）。→ 最大3回・間を空けて取り直す。待ちは1回 25 秒まで。
 *   ⚠ 4xx（要求の誤り）は取り直さない。
 */
/** 一連ロック（axlx_pipeline_job）が生きているか。popup.js の _axPipelineExpired と同じ決まり（最後の進みから12分・開始から30分で必ず切れる） */
function _pipelineJobLive(job) {
  if (!job) return false;
  var st = Number(job.startedAt || 0);
  var last = Math.max(st, Number(job.touchedAt || 0));
  var now = Date.now();
  return now - last < 12 * 60 * 1000 && now - st < 30 * 60 * 1000;
}

async function _fetchCustomerListWithRetry(url, tag) {
  var lastErr = null;
  for (var _t = 1; _t <= 3; _t++) {
    try {
      var _opt = { cache: "no-store" };
      try { if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) _opt.signal = AbortSignal.timeout(25000); } catch (_) {}
      var r = await _timedFetch("customers", url, _opt);
      if (r.ok) {
        if (_t > 1) console.log("[customers] " + (tag || "") + " " + _t + "回目で取れました");
        return r;
      }
      lastErr = new Error("顧客データ取得失敗（HTTP " + r.status + "）");
      if (r.status >= 400 && r.status < 500) break;
    } catch (e) {
      lastErr = e;
    }
    console.warn("[customers] " + (tag || "") + " 顧客一覧の取得 " + _t + "回目失敗 → " + (_t < 3 ? "取り直します" : "あきらめます"), String(lastErr && lastErr.message || lastErr));
    if (_t < 3) await new Promise(function (res) { setTimeout(res, _t === 1 ? 2500 : 6000); });
  }
  throw (lastErr instanceof Error) ? lastErr : new Error("顧客データ取得失敗");
}

/**
 * ★ 2.8.364: 一括の ids に居るのに一覧レスポンスから欠けた客を ?id= で取り直す（番号ずれ防止）。
 */
async function _fetchOneCustomerById(id) {
  var sid = String(id || "");
  if (!sid) return null;
  var url = "https://sumora-ai-ui.vercel.app/api/property-customers?id=" + encodeURIComponent(sid) + "&fresh=" + Date.now();
  var res = await _timedFetch("customer_id", url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!res.ok) return null;
  var j = await res.json();
  var fresh = null;
  if (Array.isArray(j)) fresh = j.find(function (x) { return x && String(x.id) === sid; }) || null;
  else if (j && Array.isArray(j.customers)) fresh = j.customers.find(function (x) { return x && String(x.id) === sid; }) || null;
  else if (j && j.customer && String(j.customer.id) === sid) fresh = j.customer;
  else if (j && String(j.id) === sid) fresh = j;
  return fresh || null;
}

/**
 * ★ 2.8.317 竹内さん「次のお客さんの条件を拡張ツールからAPIで読み込んでいれなおすってところかなり重要。これを毎回することでループが安定性もつ」:
 *   毎回（1人目も・2人目以降も）リセットの後・条件を入れる直前に API から読み直す。結果（成功・更新あり/なし・失敗の理由・何回目か）は
 *   _lastCustomerReload に残し、_batchAutofill が監査の段 customer_api_reload に書く（読めたか後から DB で確かめられる）。
 *   ・失敗（通信エラー・5xx・時間切れ）は最大3回までやり直す（間 2秒→4秒）。4xx・「その客が居ない」はやり直さない。
 *   ・3回とも読めない時は今までの条件で検索しない。このお客さんを飛ばして理由を残す（2.8.318）。
 */
var _lastCustomerReload = null;
async function _refreshCustomerBeforeSearch(c, site) {
  var _note = { cid: (c && c.id != null) ? String(c.id) : "", ok: false, tries: 0, changed: false, why: "", at: Date.now(), site: String(site || ""), customer: null };
  try {
    // ★ 2.8.336: 把握の「条件を読み直す待ち」から実際のAPI読込へ「いま」を進める（画面が待ちのまま固まらない）
    // ★ 2.8.352: 既存把握にこの客の「いま＝API読み直し」を載せて出し直す（total無しで消さない）
    try { _bulkWaitShow("api_reload", 15000); } catch (_) {}
    try {
      if (c && _manualBulkAlive) {
        var _gCur = null;
        try {
          var _stG = await chrome.storage.session.get("axlx_bulk_grasp");
          _gCur = _stG && _stG.axlx_bulk_grasp;
        } catch (_) { _gCur = null; }
        if (_gCur && Number(_gCur.total) > 0) {
          var _dirtyRl = false;
          try { if (String(site || "") !== "itandi") _dirtyRl = await _realproResultsStillOnPage(); } catch (_) { _dirtyRl = false; }
          if (_dirtyRl) {
            // 結果ページ残りでは API をいまにしない。1人目の「リセットしない」もここで潰さない
          } else {
          await _publishBulkGrasp(Object.assign({}, _gCur, {
            currentName: String(c.customer_name || _gCur.currentName || "").slice(0, 20),
            currentId: c.id != null ? String(c.id) : (_gCur.currentId || ""),
            currentAction: "条件をAPIから読み直している最中",
            nextMove: "条件を1つずつ入れる",
            waitingFor: "API読み直し",
          }));
          }
        }
      }
    } catch (_) {}
    if (!c || c.id == null) { _note.why = "no_customer"; _lastCustomerReload = _note; return c; }
    var id = String(c.id);
    /**
     * 2026-12-06: 直前に ?id= で読んだ同じ客は再利用（condition_tiers は一覧に無く 1人取得だけに付く）。
     *   呼び出し元が既に第1／第2希望を載せた客を渡している時は、その写しを優先して間取りが API の列で上書きされないようにする。
     */
    try {
      var _prevRl = _lastCustomerReload;
      if (
        _prevRl && _prevRl.ok && String(_prevRl.cid) === id &&
        (Date.now() - Number(_prevRl.at || 0)) < 90000
      ) {
        _note.ok = true;
        _note.why = "recent";
        _note.tries = _prevRl.tries || 1;
        _note.customer = c;
        _lastCustomerReload = _note;
        return c;
      }
    } catch (_) {}
    _lastCustomerReload = _note;
    var fresh = null;
    for (var _t = 1; _t <= 3 && !fresh; _t++) {
      _note.tries = _t;
      var retryable = true;
      try {
        var url = "https://sumora-ai-ui.vercel.app/api/property-customers?id=" + encodeURIComponent(id) + "&fresh=" + Date.now();
        var res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
        if (!res.ok) {
          _note.why = "HTTP " + res.status;
          if (res.status >= 400 && res.status < 500) retryable = false;
          console.warn("[customer] 条件を読み直せませんでした（HTTP " + res.status + "・" + _t + "回目）");
        } else {
          var j = await res.json();
          /**
           * ⚠ API の返す形が「配列」「{customer}」「1件そのもの」のどれでも動くようにする。
           */
          if (Array.isArray(j)) fresh = j.find(function (x) { return x && String(x.id) === id; }) || null;
          else if (j && Array.isArray(j.customers)) fresh = j.customers.find(function (x) { return x && String(x.id) === id; }) || null;
          else if (j && j.customer && String(j.customer.id) === id) fresh = j.customer;
          else if (j && String(j.id) === id) fresh = j;
          if (!fresh) {
            _note.why = "not_in_response";
            retryable = false;
            console.warn("[customer] 読み直した中にこのお客様が居ません → このお客さんは飛ばします（古い条件では検索しない）");
          }
        }
      } catch (e) {
        _note.why = "error:" + String((e && e.message) || e).slice(0, 40);
        console.warn("[customer] 条件の読み直しで例外（" + _t + "回目）:", (e && e.message) || e);
      }
      if (!fresh && retryable && _t < 3) await new Promise(function (r) { setTimeout(r, _t === 1 ? 2000 : 4000); });
      else if (!fresh && !retryable) break;
    }
    if (!fresh) {
      // ★ 2.8.318: 古い条件では検索しない。ここでは印（_lastCustomerReload.ok=false）を残し、_batchAutofill が飛ばす
      console.warn("[customer] 条件を読み直せませんでした（" + _note.why + "・" + _note.tries + "回）→ このお客さんは飛ばします（古い条件では検索しない）");
      return c;
    }
    _note.ok = true;
    _note.why = "";

    /**
     * ② `updated_at` が前より新しければ「条件が変わった」印を出す。
     *   ⚠ 時刻の形が複数ある（ISO・数値）ので `Date.parse` で寄せる。読めなければ印を出さない（誤報しない）。
     */
    var before = Date.parse(String(c.updated_at || "")) || 0;
    var after = Date.parse(String(fresh.updated_at || "")) || 0;
    if (after && before && after > before) {
      _note.changed = true;
      var msg = "🔔 条件が変わりました（" + (c.name || fresh.name || "このお客様") + "）→ 新しい条件で検索します";
      console.log("[customer] " + msg + "（" + String(c.updated_at) + " → " + String(fresh.updated_at) + "）");
      try { if (typeof _nudge === "function") _nudge(msg); } catch (_) {}
      /**
       * 点検にも残す（後から「その時 条件が変わっていたか」を確かめられる）。
       *   ⚠ 前後の時刻だけ（条件の中身は入れない）。
       */
      try {
        if (typeof _axlxWorkNote === "function") _axlxWorkNote(msg, Date.now() + 8000);
      } catch (_) {}
    }

    // ③ 新しい条件を返す（読めなかった項目は元の値で埋める＝急に条件が消えないように）
    var merged = {};
    var k;
    for (k in c) { if (Object.prototype.hasOwnProperty.call(c, k)) merged[k] = c[k]; }
    for (k in fresh) { if (Object.prototype.hasOwnProperty.call(fresh, k) && fresh[k] != null) merged[k] = fresh[k]; }
    _note.customer = merged;
    return merged;
  } catch (e) {
    console.warn("[customer] 条件の読み直しで例外 → このお客さんは飛ばします（古い条件では検索しない）:", (e && e.message) || e);
    _lastCustomerReload = _note;
    return c;
  }
}

function _batchWaitForTabComplete(tabId) {  return new Promise(function(resolve) {
    var resolved = false;
    var listener = function(id, info) {
      if (id === tabId && info.status === "complete" && !resolved) {
        resolved = true;
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(function() {
      if (!resolved) {
        resolved = true;
        chrome.tabs.onUpdated.removeListener(listener); // リスナーリーク防止
        resolve();
      }
    }, 15000);
  });
}

// content script 生存確認 ping。応答があれば true、受け手不在・タイムアウト時は false。
// orphaned content.js（拡張リロード後に切断された古い content script）は応答できないため、
// これが「ナビゲーション省略しても安全か」の判定シグナルになる。
async function _pingTab(tabId, timeoutMs) {
  timeoutMs = timeoutMs || 800;
  return new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; resolve(false); } }, timeoutMs);
    try {
      chrome.tabs.sendMessage(tabId, { type: "axlx-ping" }, function (resp) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (chrome.runtime.lastError) { resolve(false); return; }
        // 2026-09-27 v2.5.32: リアプロの content.js は ok しか返していなかった（pong だけ見ていて、いつも「応答なし」だった）
        resolve(!!(resp && (resp.pong || resp.ok)));
      });
    } catch (e) {
      if (!done) { done = true; clearTimeout(timer); resolve(false); }
    }
  });
}

// 2026-09-27 v2.5.32 竹内「重い順から治す」: 一括検索の前にリアプロのタブが動くかを確かめる（batch-guard.js realproTabPlan に渡す形）。
//   url: タブの場所／pong: content.js が答えたか／page: page-script.js が答えたか（古い content.js は page を返さない＝null）
async function _probeRealproTab(tabId) {
  var url = "";
  try { var t = await chrome.tabs.get(tabId); url = (t && (t.url || t.pendingUrl)) || ""; } catch (_) { return { url: "", pong: false, page: null, gone: true }; }
  var resp = await new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 1500);
    try {
      chrome.tabs.sendMessage(tabId, { type: "axlx-ping" }, function (r) {
        if (done) return;
        done = true; clearTimeout(timer);
        if (chrome.runtime.lastError) { resolve({ err: chrome.runtime.lastError.message || "lastError" }); return; }
        resolve(r || null);
      });
    } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve({ err: (e && e.message) || String(e) }); } }
  });
  var pong = !!(resp && !resp.err && (resp.pong || resp.ok));
  return {
    url: url,
    pong: pong,
    page: pong && typeof resp.page === "boolean" ? resp.page : null,
    vis: pong && typeof resp.vis === "string" ? resp.vis : null,
    extVer: pong && resp.extVer ? String(resp.extVer) : null,
    fillRunning: pong && !!resp.fillRunning,
    fillCustomerId: pong && resp.fillCustomerId ? String(resp.fillCustomerId) : null,
    err: resp && resp.err ? String(resp.err).slice(0, 120) : null,
  };
}

// 背面（hidden）のリアプロのタブを、そのウィンドウの中で前に出す（ウィンドウの前後・最小化は触らない）。
//   2026-09-27 点検 26: 背面のタブは入力に約10分かかり、fill-done の90秒を過ぎてから物件が届いた
// 2026-11-10 v2.5.95 竹内さん「検索できなかったと出た」: ウィンドウが最小化・隠れていると、ページの側のタイマーが
//   止められて入力が進まず、90秒で fill-done が来ない（search_audits cause=error:realpro:fill_timeout / steps=tab_hidden）。
//   前に出しても見えていない時だけ、そのウィンドウを「元の大きさに戻して前に出す」（人が窓を開くのと同じ）。
//   元に戻せなければ今まで通り理由を点検に残して先へ進む（検索はしない・止まらない）
async function _restoreWindowForTab(tabId, runId, siteLabel) {
  try {
    var t = await chrome.tabs.get(tabId);
    if (!t || t.windowId == null) return false;
    var w = await chrome.windows.get(t.windowId);
    if (w && w.state === "minimized") {
      await chrome.windows.update(t.windowId, { state: "normal" });
      _auditStep(runId, "window_restore", (siteLabel || "") + "最小化されていたウィンドウを元に戻した");
    }
    await chrome.windows.update(t.windowId, { focused: true });
    await new Promise(function (r) { setTimeout(r, _settleMs(700)); });
    return true;
  } catch (e) {
    console.warn("[batchAutofill] ウィンドウを戻せない:", e && e.message);
    _auditStep(runId, "window_restore_fail", (siteLabel || "") + String((e && e.message) || e).slice(0, 120));
    return false;
  }
}

async function _bringRealproTabFront(tab, runId, vis) {
  try {
    await chrome.tabs.update(tab.id, { active: true });
    _auditStep(runId, "tab_front", "背面のタブ（" + vis + "）を前に出した");
    await new Promise(function (r) { setTimeout(r, _settleMs(600)); });
    var p = await _probeRealproTab(tab.id);
    if (p.vis === "hidden") {
      _auditStep(runId, "tab_hidden", "前に出しても見えていない（ウィンドウが最小化・隠れている可能性）");
      await _restoreWindowForTab(tab.id, runId, "リアプロ: ");
      var p2 = await _probeRealproTab(tab.id);
      if (p2.vis && p2.vis !== "hidden") _auditStep(runId, "tab_front", "ウィンドウを戻して見えるようになった（" + p2.vis + "）");
    }
  } catch (e) { console.warn("[batchAutofill] タブを前に出せない:", e && e.message); }
}

/**
 * ★ 2.8.328 リセットで押すタブを入力と同じ選び方に揃える（指定のタブ → main.php の前面 → main.php → 前面 → 最初）。
 *   旧は「前面のリアプロ、無ければ最初」で、詳細のタブが前面だとリセットのボタンが無く保険→止めるになり得た。
 */
function _pickRealproResetTab(tabs, preferredTabId) {
  var list = (tabs || []).filter(function (t) { return t && t.id; });
  var isMain = function (t) { return /realnetpro\.com\/main\.php/.test(String(t.url || t.pendingUrl || "")); };
  return (preferredTabId ? list.find(function (t) { return t.id === preferredTabId; }) : null)
    || list.filter(function (t) { return t.active && isMain(t); })[0]
    || list.filter(isMain)[0]
    || list.filter(function (t) { return t.active; })[0]
    || list[0]
    || null;
}
/**
 * ★ 2.8.368: 検索結果ページ（method=estate / display=building）が残っているか。
 *   残っているのに「いま＝API読み直し」にすると、リセット未押しを把握できない（おーわき 3/10）。
 */
var _resultsStillCache = { at: 0, tabId: 0, url: "", val: false };
async function _realproResultsStillOnPage() {
  try {
    // ★ 2.8.376: www 無しのタブも見る。www だけだと結果ページを見落とし、いま＝API のまま残る
    var _tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
    var _tab = _pickRealproResetTab(_tabs, null);
    if (!_tab) return false;
    var _url = String((_tab && (_tab.url || _tab.pendingUrl)) || "");
    if (!/method=estate|display=building/i.test(_url)) return false;
    // ★ 2.8.392: method=estate は「空フォーム（リセット後）」と「結果ページ」の両方。URL だけでは区別できない。
    //   リセット済みの空フォームでまたリセットを押し「空を確かめられず止めた」になるのを止めるため、
    //   建物詳細（display=building）以外は実際にフォームを読んで、空なら「結果が残っていない」と返す。
    var _tabId = Number(_tab.id || 0);
    if (_resultsStillCache && _resultsStillCache.tabId === _tabId && _resultsStillCache.url === _url && Date.now() - _resultsStillCache.at < 3000) {
      return _resultsStillCache.val;
    }
    var _val = true;
    if (!/display=building/i.test(_url)) {
      try {
        var _pv = await _withTimeout(chrome.scripting.executeScript({
          target: { tabId: _tab.id },
          world: "MAIN",
          func: function () {
            try {
              if (document.hidden) return { ok: false, empty: false, why: "hidden" };
              if (typeof window.__axlxResetVerifyP === "function") return window.__axlxResetVerifyP({ maxMs: 2500, cid: "" });
            } catch (_) {}
            return { ok: false, empty: false, why: "no_fn" };
          },
        }), 6000, "results_still_probe");
        var _v = (_pv && !_pv.__timeout && _pv[0] && _pv[0].result) || null;
        if (_v && _v.ok && _v.empty) _val = false;
      } catch (_) { /* 読めない時は従来どおり URL で「残りあり」と見る */ }
    }
    _resultsStillCache = { at: Date.now(), tabId: _tabId, url: _url, val: _val };
    return _val;
  } catch (_) { return false; }
}
async function _publishResetBeforeApiGrasp(customer, index1, total, nextName, nextId, names) {
  var _tierReset = "";
  try {
    var _cidResetG = customer && customer.id != null ? String(customer.id) : "";
    if (_cidResetG) {
      var _finResetG = await _bulkFinishedPlan(_cidResetG);
      if (_finResetG && (_finResetG.needTier2 || Number(_finResetG.tierRank) === 2)) _tierReset = "第2希望";
      var _nextT2Reset = !!(_finResetG && _finResetG.needTier2 && Number(_finResetG.tierRank) !== 2);
    }
  } catch (_) { _tierReset = ""; var _nextT2Reset = false; }
  try {
    await _withTimeout(_publishBulkGrasp({
      total: total, index: index1,
      currentName: (customer && customer.customer_name) || "",
      currentId: customer && customer.id != null ? String(customer.id) : "",
      nextName: nextName || "",
      nextId: nextId || "",
      names: names || [],
      tierLabel: _tierReset || undefined,
      nextIsTier2: !!_nextT2Reset,
      currentAction: "リセットを押す最中",
      nextMove: _nextT2Reset ? "空を確かめてから第2希望の条件を読み直して入れる" : "空を確かめてから条件をAPIから読み直して入れる",
      waitingFor: "リセット",
    }), 8000, "publish_reset_before_api");
  } catch (_) {}
  try { _announceResetGrasp("pre_fill_reset"); } catch (_) {}
}
// 使える状態のリアプロのタブを返す（だめなら読み直して1回だけ確かめ直す）。それでもだめなら投げる（検索しない）
async function _ensureRealproTab(tab, auditRun, why, customerId, lastKnownUrl) {
  var G = self.AxlxBatchGuard;
  var runId = auditRun && auditRun.runId;
  var probe = await _probeRealproTab(tab.id);
  // ★ 2.8.252: probe.url 空のときは直前の main.php URL を引き継ぐ（#1616 no_url→裸遷移を止める）
  if ((!probe.url || !/^https:\/\/(?:www\.)?realnetpro\.com\/main\.php/.test(probe.url)) && lastKnownUrl) {
    probe.lastKnownUrl = String(lastKnownUrl);
  }
  var plan = G ? G.realproTabPlan(probe) : { action: probe.pong ? "use" : "reload", reason: probe.pong ? "alive" : "content_script_dead" };
  /**
   * ★ 2.8.328（#1675）: 1.5秒で返事が無いだけ（Chrome の「受け手がいない」エラー無し）は、ページが重くて答えられないだけ。
   *   旧はすぐ「拡張の中身が応答しない」と読み直した（リセットの読み直しの76秒後・隠れたタブ → 読み直し → 客を見送り）。
   *   → エラー無しの無返事は確かめ直す（邪魔しない窓の中は約15秒・外は約6秒）。エラー付き（本当に居ない）は今まで通りすぐ読み直す。
   */
  if (!why && !probe.pong && !probe.err && !probe.gone && /realnetpro\.com/.test(String(probe.url || ""))) {
    var _slowMax = _quietNow() ? 6 : 3;
    _auditStep(runId, "tab_check", "返事なし（エラー無し＝重いだけの事が多い）→ 確かめ直し最大" + _slowMax + "回");
    for (var _sl = 0; _sl < _slowMax; _sl++) {
      await new Promise(function (r) { setTimeout(r, 2500); });
      var _ps = await _probeRealproTab(tab.id);
      probe = _ps;
      plan = G ? G.realproTabPlan(_ps) : { action: _ps.pong ? "use" : "reload", reason: _ps.pong ? "alive" : "content_script_dead" };
      if (_ps.pong || _ps.err || _ps.gone) break;
    }
    if (probe.pong) _auditStep(runId, "tab_check", "返事が遅かっただけ（読み直さない）");
  }
  if (plan.action === "use" && !why) {
    if (plan.front) await _bringRealproTabFront(tab, runId, probe.vis);
    return tab;
  }
  /**
   * ★ 2.8.141（search_audits 1545）: content.js は答えたのにページが 0.7秒で答えない時は、入力中で忙しいだけのことがある。
   *   旧はすぐ読み直した＝人の自動検索の入力中の画面ごと消し得た。→ 2回まで確かめ直し、それでも答えず人の回が進行中なら読み直さずに見送る。
   */
  if (!why && plan.reason === "page_script_dead" && probe.pong) {
    /**
     * ★ 2.8.295: 邪魔しない窓（リセットの読み直しの直後・次客の入力の頭）はページの組み立てが遅いだけの事が多い
     *   → 確かめ直しを 2回→5回（約6秒）に増やしてから読み直す（読み直しで入力の頭を消さない）。
     */
    var _rpMax = _quietNow() ? 5 : 2;
    if (_rpMax > 2) _quietDefer("tab_reload_check", "page_script_dead→確かめ直し" + _rpMax + "回");
    for (var _rp = 0; _rp < _rpMax; _rp++) {
      await new Promise(function (r) { setTimeout(r, 1200); });
      var _pr = await _probeRealproTab(tab.id);
      var _pl = G ? G.realproTabPlan(_pr) : { action: _pr.pong ? "use" : "reload" };
      if (_pl.action === "use") {
        _auditStep(runId, "tab_check", "ページの答えが遅かっただけ（読み直さない）");
        if (_pl.front) await _bringRealproTabFront(tab, runId, _pr.vis);
        return tab;
      }
      probe = _pr;
    }
    if (G && G.holdReloadForBusyPage && G.holdReloadForBusyPage(probe, _openHumanRun("realpro"))) {
      _auditStep(runId, "tab_reload_hold", "人の自動検索が進行中でページが忙しい → 読み直さずに見送る");
      if (customerId != null) { try { _endFillDoneWaiter("realnetpro", String(customerId), "人の自動検索が進行中"); } catch (_) {} }
      throw new Error("AXLX_OTHER_FILL_RUNNING: 人が始めた自動検索が進行中のため、ページを読み直さず見送ります");
    }
  }
  var reason = why || plan.reason;
  /**
   * 2026-11-16 竹内さん「自動モード途中でページ更新されてトップページに戻ってしまう」:
   *   旧は常に裸の main.php へ `tabs.update` → 検索中でもホーム（トピックス）へ戻って崩れた。
   *   DB実測 05:19 UTC: no_fill_start → tab_reload「ページの入力の仕組みが応答しない」→ トップ。
   *   → main.php* なら **同じ URL を reload**（method=estate 等を残す）。ログイン切れ等だけ裸へ。
   * ★ 2.8.252 #1616: url空でも navigate せず reload（lastKnown優先）。
   */
  if ((!probe.url || !probe.url.length) && lastKnownUrl) probe.lastKnownUrl = String(lastKnownUrl);
  var recover = G && G.realproRecoverNav
    ? G.realproRecoverNav(probe)
    : { method: "reload", url: lastKnownUrl || "https://www.realnetpro.com/main.php", keepSearch: false };
  var howJa = recover.method === "reload"
    ? (recover.keepSearch
      ? "同じ検索画面を読み直し（トップへ戻さない）"
      : (recover.soft ? "URL不明→main.phpを読み直し（裸ナビしない）" : "同じ main.php を読み直し（トップへ飛ばさない）"))
    : "main.php へ移る";
  console.warn("[batchAutofill] リアプロのタブを読み直します: " + reason + "／" + howJa + (probe.err ? "（" + probe.err + "）" : "") + " url=" + String(probe.url || recover.url || "").slice(0, 80));
  _auditStep(runId, "tab_reload", (G ? G.reasonJa(reason) : reason) + "／" + howJa + (probe.err ? " / " + probe.err : ""));
  _realproTabReloadedAt = Date.now();
  if (probe.gone) {
    tab = await chrome.tabs.create({ url: recover.url || "https://www.realnetpro.com/main.php", active: false });
  } else if (recover.method === "reload") {
    try {
      if (recover.soft && recover.url && (!probe.url || !/^https:\/\/(?:www\.)?realnetpro\.com\/main\.php/.test(probe.url))) {
        await chrome.tabs.update(tab.id, { url: recover.url });
      } else {
        await chrome.tabs.reload(tab.id);
      }
    } catch (e) {
      console.warn("[batchAutofill] tabs.reload 失敗 → URL維持で update:", e && e.message);
      await chrome.tabs.update(tab.id, { url: recover.url || String(probe.url) || "https://www.realnetpro.com/main.php" });
    }
  } else {
    await chrome.tabs.update(tab.id, { url: recover.url || "https://www.realnetpro.com/main.php" });
  }
  await _batchWaitForTabComplete(tab.id);
  await new Promise(function (r) { setTimeout(r, _settleMs(1800)); });
  var probe2 = await _probeRealproTab(tab.id);
  var plan2 = G ? G.realproTabPlan(probe2) : { action: probe2.pong ? "use" : "reload", reason: "content_script_dead" };
  _auditStep(runId, "tab_check", plan2.action === "use" ? "読み直して応答あり" : "読み直しても " + (G ? G.reasonJa(plan2.reason) : plan2.reason) + " url=" + String(probe2.url).slice(0, 60));
  if (plan2.action !== "use") {
    // ログインが切れていると main.php がログインの画面等に移る（url が main.php でない）
    // v2.5.48: 待ち手（fill-done）を今閉じる（ITANDI と同じ）。旧は飛ばした約90秒後に「fill-done-waiter タイムアウト」が出て
    //   画面の写真を撮り、そのたびにタブを切り替えていた（2026-09-30 YUMA・ログイン切れの PC）
    if (customerId != null) { try { _endFillDoneWaiter("realnetpro", String(customerId), "リアプロのタブが検索の画面でない"); } catch (_) {} }
    throw new Error("AXLX_TAB_DEAD: リアプロのタブが応答しません（読み直しても・" + (G ? G.reasonJa(plan2.reason) : plan2.reason) + "）");
  }
  if (plan2.front) await _bringRealproTabFront(tab, runId, probe2.vis);
  return tab;
}

// v2.5.45 ITANDI のタブを確かめる（itandi-content.js の axlx-ping）。{ url, pong, list, err, gone }
async function _probeItandiTab(tabId) {
  var url = "";
  try { var t = await chrome.tabs.get(tabId); url = (t && (t.url || t.pendingUrl)) || ""; } catch (e) { return { url: "", pong: false, list: null, err: "tab_gone", gone: true }; }
  var resp = await new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 1500);
    try {
      chrome.tabs.sendMessage(tabId, { type: "axlx-ping" }, function (r) {
        if (done) return;
        done = true; clearTimeout(timer);
        if (chrome.runtime.lastError) { resolve({ err: chrome.runtime.lastError.message || "lastError" }); return; }
        resolve(r || null);
      });
    } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve({ err: (e && e.message) || String(e) }); } }
  });
  var pong = !!(resp && !resp.err && resp.pong);
  return { url: url, pong: pong, list: pong && typeof resp.list === "boolean" ? resp.list : null, vis: pong && typeof resp.vis === "string" ? resp.vis : null, extVer: pong && resp.extVer ? String(resp.extVer) : null, fillRunning: pong && !!resp.fillRunning, err: resp && resp.err ? String(resp.err).slice(0, 120) : null };
}

// v2.5.48 背面（hidden）の ITANDI のタブを、そのウィンドウの中で前に出す（ウィンドウの前後・最小化は触らない・リアプロの _bringRealproTabFront と同じ）。
//   2026-09-30 YUMA（順の回・lane_mode「タブが無い（itandi）」）: 背面のまま資料を3件取った所で「物件資料出力」の窓が開いたまま止まり、5分無進捗で終わった。
//   同時の回は2つの窓でどちらも前面の時だけ（parallel-sites.js）なので、ここで前に出すのは順の回（リアプロは終わっている）
async function _bringItandiTabFront(tab, runId, vis) {
  try {
    await chrome.tabs.update(tab.id, { active: true });
    _auditStep(runId, "tab_front", "ITANDI: 背面のタブ（" + vis + "）を前に出した");
    await new Promise(function (r) { setTimeout(r, _settleMs(600)); });
    var p = await _probeItandiTab(tab.id);
    if (p.vis === "hidden") {
      _auditStep(runId, "tab_hidden", "ITANDI: 前に出しても見えていない（ウィンドウが最小化・隠れている可能性）");
      // 2026-11-10 v2.5.95: 最小化なら元に戻して前に出す（リアプロと同じ）
      await _restoreWindowForTab(tab.id, runId, "ITANDI: ");
      var p2 = await _probeItandiTab(tab.id);
      if (p2.vis && p2.vis !== "hidden") _auditStep(runId, "tab_front", "ITANDI: ウィンドウを戻して見えるようになった（" + p2.vis + "）");
    }
  } catch (e) { console.warn("[batchAutofill] ITANDI のタブを前に出せない:", e && e.message); }
}

// 使える状態の ITANDI のタブを返す。だめなら一覧（/rent_rooms/list）を1回だけ開き直す（人がブックマークから一覧を開く形・読み直しを連打しない）。
//   それでもだめ（ログインの画面に移る等）なら投げる → このお客様の ITANDI だけ飛ばし、失敗の知らせと点検に理由が残る
async function _ensureItandiTab(tab, auditRun, customerId) {
  var G = self.AxlxBatchGuard;
  if (!G || !G.itandiTabPlan) return tab;
  var runId = auditRun && auditRun.runId;
  var probe = await _probeItandiTab(tab.id);
  var plan = G.itandiTabPlan(probe);
  if (plan.action === "use") {
    if (plan.front) await _bringItandiTabFront(tab, runId, probe.vis);
    return tab;
  }
  console.warn("[batchAutofill] ITANDI のタブを一覧に戻します: " + G.reasonJa(plan.reason) + (probe.err ? "（" + probe.err + "）" : "") + " url=" + String(probe.url).slice(0, 80));
  _auditStep(runId, "tab_reload", "ITANDI: " + G.reasonJa(plan.reason) + (probe.err ? " / " + probe.err : ""));
  if (probe.gone) {
    tab = await chrome.tabs.create({ url: "https://itandibb.com/rent_rooms/list", active: false });
  } else {
    await chrome.tabs.update(tab.id, { url: "https://itandibb.com/rent_rooms/list" });
  }
  await _batchWaitForTabComplete(tab.id);
  await new Promise(function (r) { setTimeout(r, _settleMs(2200)); });
  var probe2 = await _probeItandiTab(tab.id);
  var plan2 = G.itandiTabPlan(probe2);
  _auditStep(runId, "tab_check", plan2.action === "use" ? "ITANDI: 一覧を開き直して応答あり" : "ITANDI: 開き直しても " + G.reasonJa(plan2.reason) + " url=" + String(probe2.url).slice(0, 60));
  if (plan2.action !== "use") {
    // 待ち手（fill-done）を今閉じる（245秒の時間切れ・その写真を出さない）
    if (customerId != null) { try { _endFillDoneWaiter("itandi", String(customerId), "ITANDI のタブが検索の画面でない"); } catch (_) {} }
    throw new Error("AXLX_TAB_DEAD: ITANDI のタブが検索の画面になりません（開き直しても・" + G.reasonJa(plan2.reason) + "）");
  }
  if (plan2.front) await _bringItandiTabFront(tab, runId, probe2.vis);
  return tab;
}

async function _webappAutofill(site, conditions) {
  console.log("[webapp-autofill] ▶ 開始 site=" + site);
  try { await _learnRefreshForAutofill(); } catch (_) {}
  var siteUrlPrefixes = {
    realnetpro: "https://www.realnetpro.com",
    itandi:     "https://itandibb.com",
    reins:      "https://system.reins.jp"
  };
  var siteUrls = {
    realnetpro: "https://www.realnetpro.com/main.php",
    itandi:     "https://itandibb.com/rent_rooms/list",
    reins:      "https://system.reins.jp/main/PF08/SA08I010.aspx"
  };
  var prefix = siteUrlPrefixes[site];
  if (!prefix) { console.warn("[webapp-autofill] 不明なsite:", site); return; }

  var allTabs = await chrome.tabs.query({});
  var existing = allTabs.find(function(t) { return t.url && t.url.startsWith(prefix); });
  // 修正: リアプロは content.js/page-script.js が main.php* にしか注入されない。
  // ログイン画面等 main.php 以外のタブを掴むと条件送信が無音消失するため、
  // main.php タブを優先し、無ければ既存タブを main.php へナビゲートしてから使う。
  if (site === "realnetpro") {
    var mainTab = allTabs.find(function(t) { return t.url && t.url.includes("realnetpro.com/main.php"); });
    var targetRealTab = mainTab || existing;
    if (targetRealTab) {
      /**
       * 2026-11-16 竹内さん「自動途中でトップに戻る」:
       *   旧は**毎回**裸の main.php へ飛ばしていた → 検索中にホームへ戻って崩れた。
       *   → すでに検索の画面（estate/building）なら **同じ URL を reload**（トップへ戻さない）。
       *     フォーム折りたたみは page-script 側の「検索条件を表示」で展開する。
       *   main.php 以外だけ裸の main.php へ移る。
       */
      var _tu = String(targetRealTab.url || "");
      var _onMain = /realnetpro\.com\/main\.php/.test(_tu);
      var _onSearch = /[?&](?:method=estate|display=building)/.test(_tu);
      if (_onMain && _onSearch) {
        console.log("[webapp-autofill] 検索画面のまま読み直し（トップへ戻さない）", targetRealTab.id, _tu.slice(0, 80));
        try { await chrome.tabs.reload(targetRealTab.id); } catch (_) {
          await chrome.tabs.update(targetRealTab.id, { url: _tu, active: true });
        }
        await chrome.tabs.update(targetRealTab.id, { active: true });
        await _batchWaitForTabComplete(targetRealTab.id);
        await new Promise(function(r) { setTimeout(r, 1800 + Math.floor(Math.random() * 900)); });
      } else if (_onMain) {
        // ホーム（裸 main.php）でもフォームクリーンのために同じ URL を reload（クエリを捨てない）
        console.log("[webapp-autofill] main.php を読み直し（裸へ飛ばさない）", targetRealTab.id);
        try { await chrome.tabs.reload(targetRealTab.id); } catch (_) {
          await chrome.tabs.update(targetRealTab.id, { url: _tu || siteUrls.realnetpro, active: true });
        }
        await chrome.tabs.update(targetRealTab.id, { active: true });
        await _batchWaitForTabComplete(targetRealTab.id);
        await new Promise(function(r) { setTimeout(r, 1800 + Math.floor(Math.random() * 900)); });
      } else {
        console.log("[webapp-autofill] → main.php にナビゲート（main.php以外から）", targetRealTab.id);
        await chrome.tabs.update(targetRealTab.id, { url: siteUrls.realnetpro, active: true });
        await _batchWaitForTabComplete(targetRealTab.id);
        await new Promise(function(r) { setTimeout(r, 1800 + Math.floor(Math.random() * 900)); });
      }
      existing = targetRealTab;
    }
  }
  var tab = existing;
  if (!tab) {
    // タブが存在しない: 新規作成してフォアグラウンドで開く
    tab = await chrome.tabs.create({ url: siteUrls[site], active: true });
    await _batchWaitForTabComplete(tab.id);
    await new Promise(function(r) { setTimeout(r, 1800 + Math.floor(Math.random() * 900)); });
  } else if (site !== "realnetpro") {
    // タブが存在する: フォアグラウンドに切り替え（realnetpro は上でナビゲート・待機済み）
    // ping が通れば content script は生きているので待機を 1500ms → 300ms に短縮
    await chrome.tabs.update(tab.id, { active: true });
    var alive2 = await _pingTab(tab.id, 800);
    await new Promise(function(r) { setTimeout(r, _settleMs(alive2 ? 300 : 1500)); });
  }

  // 修正: タブ準備後にURLを再取得して検証する。
  // リアプロは未ログインだと main.php がログイン画面（別URL）へリダイレクトされ、
  // content.js（main.php* 限定注入）も page-script.js も不在になり、
  // sendMessage / executeScript とも無音失敗して「条件が反映されない」原因になっていた。
  try {
    tab = await chrome.tabs.get(tab.id);
  } catch (tabErr) {
    throw new Error("autofill failed (" + site + "): タブが閉じられました");
  }
  if (site === "realnetpro" && !(tab.url && tab.url.includes("realnetpro.com/main.php"))) {
    throw new Error(
      "リアプロが未ログインです（main.php 以外へリダイレクト）。実行PCのChromeでリアプロにログインしてから再実行してください (現URL: " +
      (tab.url || "不明") + ")"
    );
  }

  // sendMessage 優先（executeScript の world:"MAIN" はホスト権限エラーが出やすいため）
  console.log("[webapp-autofill] ▶ tab確定 id=" + tab.id + " url=" + tab.url);
  var msgType = site === "realnetpro" ? "axlx-realnetpro-autofill"
              : site === "reins"      ? "axlx-reins-autofill"
              :                        "axlx-itandi-autofill";
  // 修正: リダイレクト直後は content script のリスナー登録が間に合わないことがあるため
  // 1回で諦めず 1.5秒間隔で最大3回リトライする
  var sent = false;
  for (var sendAttempt = 0; sendAttempt < 3 && !sent; sendAttempt++) {
    if (sendAttempt > 0) {
      await new Promise(function(r) { setTimeout(r, 1200 + Math.floor(Math.random() * 800)); });
      console.warn("[webapp-autofill] sendMessage retry " + sendAttempt + " for " + site);
    }
    sent = await new Promise(function(resolve) {
      chrome.tabs.sendMessage(tab.id, { type: msgType, conditions: conditions }, function(resp) {
        if (chrome.runtime.lastError) {
          console.warn("[webapp-autofill] attempt" + sendAttempt + " lastError:", chrome.runtime.lastError.message);
          resolve(false); return;
        }
        console.log("[webapp-autofill] ✔ sendMessage成功 attempt=" + sendAttempt);
        resolve(true);
      });
    });
  }

  if (!sent) {
    // 修正: リアプロは page-script.js を content.js が注入する構造のため、
    // content.js 不在タブへの executeScript(postMessage) は受け手ゼロで無音消失する。
    // フォールバックせず原因が分かるメッセージで throw する。
    if (site === "realnetpro") {
      throw new Error(
        "autofill failed (realnetpro): content.js が3回とも応答しませんでした。" +
        "リアプロタブの再読み込み、または拡張の再読み込みを試してください (URL: " + (tab.url || "不明") + ")"
      );
    }
    // itandi / reins は従来どおり executeScript にフォールバック
    // 修正: ITANDI は CustomEvent("axlx-itandi-fill") ではなく window.postMessage("axlx-itandi-fill-exec") を待つ
    console.warn("[webapp-autofill] sendMessage failed, fallback to executeScript for", site);
    try {
      if (site === "reins") {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: function(c) { window.dispatchEvent(new CustomEvent("axlx-reins-fill", { detail: c })); },
          args: [conditions]
        });
      } else {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: function(c) {
            window.postMessage({ from: "axlx-itandi-autofill-initiated", customerId: (c && c.customer_id) || null }, "*");
            window.postMessage({ from: "axlx-itandi-fill-exec", conditions: c, customerId: (c && c.customer_id) || null }, "*");
          },
          args: [conditions]
        });
      }
    } catch (fallbackErr) {
      throw new Error("autofill failed (" + site + "): sendMessage失敗 + executeScriptフォールバック失敗: " +
        ((fallbackErr && fallbackErr.message) || fallbackErr));
    }
  }
}

async function _updateBatchCommand(id, updates) {
  try {
    // 修正9: 10秒タイムアウト / 修正10: 共有シークレットヘッダー
    var keyHeader = await _getAutomationKeyHeader();
    var resp = await fetch(SUMORA_BATCH_API + "/api/automation/update", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, keyHeader),
      body: JSON.stringify(Object.assign({ id: id }, updates)),
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) {
      var txt = "";
      try { txt = await resp.text(); } catch (_) {}
      console.error("[batch] update HTTP error", resp.status, txt);
    }
  } catch (e) {
    console.error("[batch] update error:", e);
  }
}

// ===== スクレイピング支援関数 =====

// リアプロのタブに axlx-scrape-realpro メッセージを送り、物件配列を受け取る
// 修正12: 応答不能（content script不在・拡張リロード等）は {error: message} を返し、
// 「0件」と「スクレイプ失敗」を区別できるようにする
async function _scrapeRealproPage(tabId) {
  return new Promise(function (resolve) {
    chrome.tabs.sendMessage(tabId, { type: "axlx-scrape-realpro" }, function (resp) {
      if (chrome.runtime.lastError || !resp) {
        var errMsg = (chrome.runtime.lastError && chrome.runtime.lastError.message) || "no response";
        console.warn("[scrape] _scrapeRealproPage: no response from tab " + tabId + " (" + errMsg + ")");
        resolve({ error: errMsg });
        return;
      }
      resolve(resp.properties || []);
    });
  });
}

// 「次へ」ボタンをクリック。クリックできた場合は true を返す
async function _clickNextPage(tabId) {
  return new Promise(function (resolve) {
    chrome.tabs.sendMessage(tabId, { type: "axlx-click-next-page" }, function (resp) {
      if (chrome.runtime.lastError || !resp) { resolve(false); return; }
      resolve(resp.clicked === true);
    });
  });
}

// 最大 maxPages ページを巡回してすべての物件データを収集する
async function _scrapeAllRealproPages(tabId) {
  var allProperties = [];
  var maxPages = 10; // リアプロは通常 1〜3 ページ。安全マージンで 10 ページ上限
  for (var page = 0; page < maxPages; page++) {
    var props = await _scrapeRealproPage(tabId);
    // 修正12: スクレイプ失敗（error オブジェクト）と0件を区別する
    if (props && props.error) {
      if (page === 0) {
        throw new Error("リアプロスクレイプ失敗: " + props.error);
      }
      console.warn("[scrape] page " + (page + 1) + " scrape error: " + props.error + " → 打ち切り");
      break;
    }
    console.log("[scrape] page " + (page + 1) + ": " + props.length + "件");
    if (props.length === 0) break; // ページに物件がない = 終了
    allProperties = allProperties.concat(props);
    var hasNext = await _clickNextPage(tabId);
    if (!hasNext) break;
    // 次ページ読み込みを待つ
    await new Promise(function (r) { setTimeout(r, _settleMs(2000)); });
  }
  return allProperties;
}

// スクレイプ結果を /api/compare-properties に POST する
async function _sendPropertiesToBackend(properties, customerId, conditions, customerName, site) {
  var body = { properties: properties, customerId: customerId, conditions: conditions };
  if (customerName) body.customerName = customerName;
  if (site) body.site = site;
  // 修正9: サーバー側 maxDuration=120 と整合させ120秒に延長（途中Abort→再送によるLINE二重送信リスクを減らす）
  var resp = await fetch(SUMORA_BATCH_API + "/api/compare-properties", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000)
  });
  if (!resp.ok) {
    var errText = await resp.text().catch(function () { return ""; });
    throw new Error("compare-properties API error HTTP " + resp.status + ": " + errText.slice(0, 120));
  }
  return resp.json();
}

// 1顧客分のスクレイプ+比較を実行する（scrape_and_compare / property_scrape 共用）
// 両形式に対応:
//   新形式: { customer_id, customer_name, is_wide, conditions }  ← scrape_and_compare
//   旧形式: フル顧客オブジェクト { id, rent_max, ... }           ← property_scrape
async function _scrapeAndCompareForCustomer(customer) {
  var customerId = customer.customer_id || customer.id;
  var customerName = customer.customer_name;
  var isWide = customer.is_wide || false;

  // conditions: 新形式は customer.conditions、旧形式は _buildBatchConditions で構築
  var baseConditions = customer.conditions
    ? customer.conditions
    : _buildBatchConditions(customer);

  // Phase 1: エリア→駅名・路線・区コードの解決（ローカルファースト）
  // 1a: resolveConditionsLocal（popup.jsと同一ロジック・ネットワーク不要）で解決し、
  // 1b: 未解決トークンが残った場合のみ resolve-search-conditions API にフォールバックする。
  // 静的マップで解決できる大多数のケースでは 30秒の DeepSeek 往復が丸ごと消える。
  var resolved = await _resolveLocalFirst(baseConditions, isWide);

  // Phase 2: 解決済み条件をマージしてリアプロを開き条件入力・検索
  // resolve結果が空配列の場合も従来条件を残す（length チェック）
  var mergedStations  = (resolved.station_names && resolved.station_names.length) ? resolved.station_names : (baseConditions.station_names || []);
  var mergedRoutes    = (resolved.route_ids && resolved.route_ids.length)         ? resolved.route_ids     : (baseConditions.route_ids     || []);
  var mergedCityCodes = (resolved.city_codes && resolved.city_codes.length)       ? resolved.city_codes    : (baseConditions.city_codes    || []);
  // 複数区顧客の暫定策: detail_ward は最初の1区しか返らないため、
  // city_codes が2つ以上ある場合は null にして従来の直接チェックボックス法を使う
  var mergedDetailWard = (mergedCityCodes.length >= 2) ? null : (resolved.detail_ward || null);
  var mergedConditions = Object.assign({}, baseConditions, {
    station_names: mergedStations,
    route_ids:     mergedRoutes,
    city_codes:    mergedCityCodes,
    detail_ward:   mergedDetailWard,                  // 所在地モーダル法で必要（例: "大阪市西淀川区"）
    detail_area:   resolved.detail_area || baseConditions.detail_area || null, // 町字ピンポイント選択用
    // itandi / レインズ用路線名もマージ（payload事前解決 or 拡張側resolveのどちらでも揃うように）
    itandi_line_names: (resolved.itandi_line_names && resolved.itandi_line_names.length)
      ? resolved.itandi_line_names : (baseConditions.itandi_line_names || []),
    reins_line_names:  (resolved.reins_line_names && resolved.reins_line_names.length)
      ? resolved.reins_line_names  : (baseConditions.reins_line_names  || []),
    unknown_tokens: (resolved.unknown_tokens && resolved.unknown_tokens.length)
      ? resolved.unknown_tokens : (baseConditions.unknown_tokens || []),
    is_wide:       isWide,
    rent_max:      resolved.rent_max_resolved     || baseConditions.rent_max     || null,
    building_age:  resolved.building_age_resolved || baseConditions.building_age || null,
  });

  // 修正: サイレント全件検索の防止。
  // エリア入力（desired_area / lines / stations）があるのに、resolve後も
  // 駅・路線・区コード・区名がすべて空 = 条件解決失敗。このまま検索すると
  // エリア条件ゼロの全件検索が黙って実行され、無関係物件がAI比較→LINE送信される。
  // 誤送信を防ぐため error として明示的に終了する。
  var hasAreaInput = !!(
    (baseConditions.desired_area && String(baseConditions.desired_area).trim()) ||
    (baseConditions.lines && baseConditions.lines.length) ||
    (baseConditions.stations && baseConditions.stations.length)
  );
  // page-script.js の area_mode suppression と同じロジックでチェックする（guard が suppression後の実態を見るため）
  // 'both' は _buildBatchConditions で null に変換済みのため ここには届かないが念のため null と同等扱い
  var _am = mergedConditions.area_mode;
  var hasAreaResolved = (_am === "ward")
    ? (mergedCityCodes.length > 0 || !!mergedDetailWard)
    : (_am === "station")
      ? (mergedStations.length > 0 || mergedRoutes.length > 0)
      : (mergedStations.length > 0 || mergedRoutes.length > 0 ||
         mergedCityCodes.length > 0 || !!mergedDetailWard); // null/auto/'both'は両方チェック
  if (hasAreaInput && !hasAreaResolved) {
    var utList = (mergedConditions.unknown_tokens || []).join(", ");
    // 検索の点検: 場所が作れず検索をやめた回も記録する（AREA_UNRESOLVED の材料）
    var _naAudit = await _auditBegin({ site: "realnetpro", customer_id: customerId, customer: customer.conditions ? null : customer, trigger: "scrape_compare", is_wide: isWide, area_mode: _am || null, intended: mergedConditions });
    if (_naAudit) _auditFinish(_naAudit.runId, { error: "エリア条件を解決できませんでした（条件なし全件検索を防ぐため中止）", error_kind: "no_area" });
    throw new Error(
      "エリア条件を解決できませんでした（条件なし全件検索を防ぐため中止）。" +
      "desired_area=\"" + (baseConditions.desired_area || "") + "\"" +
      (utList ? " / unknown_tokens: " + utList : " / resolve-search-conditions が空応答")
    );
  }

  // Phase 3〜6: fill-done 待機 → スクレイプ → AI比較+LINE送信
  // 修正4: 固定8秒待ちを廃止。ウェイターは autofill 発火「前」に作成する
  // 検索の点検（ブレインの時だけ）: popup を通らない経路なので、入れようとした条件はここで送り、run_id を conditions に載せる
  var _scAudit = await _auditBegin({
    site: "realnetpro", customer_id: customerId, customer: customer.conditions ? null : customer, trigger: "scrape_compare",
    is_wide: isWide, area_mode: mergedConditions.area_mode || null,
  });
  if (_scAudit) { mergedConditions._audit_run_id = _scAudit.runId; _auditPostIntended(_scAudit, "realnetpro", mergedConditions); }
  var fillDonePromise = _createFillDoneWaiter("realnetpro", customerId, _fillDoneTimeoutMs("realnetpro"));
  try {
    await _webappAutofill("realnetpro", mergedConditions);
    await _scrapeAndSendRealpro(fillDonePromise, customerId, customerName, mergedConditions, null, false, _scAudit ? _scAudit.runId : null);
    if (_scAudit) _auditFinish(_scAudit.runId, {});
  } catch (e) {
    if (_scAudit) _auditFinish(_scAudit.runId, { error: e });
    throw e;
  }
}

// ── リアプロの fill-done 待機 → bulk-dl.js 全ページ送信完了待機 ──
// bulk-dl.js の autoSendAllPages が全ページ送信後に axlx-batch-customer-done を送る。
// background.js はその完了を待ってから次顧客へ移る（ページ競合を防ぐ）。
// suppressZeroNotify=true のとき 0件 LINE通知をスキップし、呼び出し元が集計して1回だけ通知する
// （area_mode='both' の2パス重複通知防止用）
// 2026-09-25: 直前の1回が「5分の待ち切れ」だったか（both の集計で「0件」と「検索できなかった」を分けるため）
/**
 * ★ 2026-11-19 (2.8.126) 竹内さん「動き方もAPIで決めていたら良いのでは」「APIこっちからも作れるように」:
 *   お客さん（ラン）の入力を始める直前に `GET /api/motion-plan` を取り、`axlx_motion_plan` に置く。
 *   → content.js が MAIN world の window.__axlxMotionPlan へ中継 → pointer-ui.js が persona を作り直す（plan_id が変われば新しい個性）。
 *   ・fail-open: 取れない／遅い（1.5秒）／plan:null／止め印 `axlx_motion_plan_off=true` なら何もしない（ローカルの seed で同等に動く）。
 *   ・入力開始を待たせない（最大1.5秒）。DB は使わない軽い API。
 */
async function _refreshMotionPlan() {
  try {
    var _off = await chrome.storage.local.get("axlx_motion_plan_off");
    if (_off && _off.axlx_motion_plan_off === true) return null;
    var _res = await fetch(SUMORA_BATCH_API + "/api/motion-plan", { cache: "no-store", signal: AbortSignal.timeout(1500) });
    if (!_res || !_res.ok) return null;
    var _j = await _res.json();
    var _plan = _j && _j.plan;
    if (!_plan || _plan.v !== 1 || !_plan.plan_id || !_plan.expires_at) return null;
    await chrome.storage.local.set({ axlx_motion_plan: _plan });
    return _plan;
  } catch (_) {
    return null;
  }
}
/**
 * ★ 2.8.202 統括Pro: 新規客ごとの思考（決定論・費用0）。
 *   LLMの統括Proは客ごとにはまだ呼ばない（1客で効果測定してから）。
 *   ここでは場所モード・前客の外し・手順書版ずれを客ごとに決めて監査に残す。
 *   fail-open: API失敗時は拡張内の写しで決める。
 */
async function _refreshCustomerThink(customer, auditRun) {
  var think = null;
  var prevCid = "";
  var prevWant = "";
  var seenRv = "";
  var codeRv = "";
  try {
    var st = await chrome.storage.local.get([
      "axlx_last_filled_cid_mirror",
      "axlx_last_want_mode",
      "axlx_playbook_seen_rv",
      "axlx_playbook_code_rv",
    ]);
    prevCid = String((st && st.axlx_last_filled_cid_mirror) || "");
    prevWant = String((st && st.axlx_last_want_mode) || "");
    seenRv = String((st && st.axlx_playbook_seen_rv) || "");
    codeRv = String((st && st.axlx_playbook_code_rv) || "");
  } catch (_) {}
  var body = {
    customer_id: customer && customer.id,
    area_mode: customer && customer.area_mode,
    desired_area: customer && customer.desired_area,
    prev_cid: prevCid || null,
    prev_want_mode: prevWant || null,
    playbook_seen_rv: seenRv || null,
    code_playbook_rv: codeRv || null,
  };
  try {
    var res = await fetch(SUMORA_BATCH_API + "/api/customer-search-think", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000),
    });
    if (res && res.ok) {
      var j = await res.json();
      if (j && j.ok && j.think) think = j.think;
    }
  } catch (_) {}
  if (!think && self.AxlxCustomerSearchThink && self.AxlxCustomerSearchThink.thinkCustomerSearch) {
    try {
      think = self.AxlxCustomerSearchThink.thinkCustomerSearch({
        customerId: body.customer_id,
        areaMode: body.area_mode,
        desiredArea: body.desired_area,
        prevCid: body.prev_cid,
        prevWantMode: body.prev_want_mode,
        playbookSeenRv: body.playbook_seen_rv,
        codePlaybookRv: body.code_playbook_rv,
      });
    } catch (_) { think = null; }
  }
  /** ★ 2.8.205: 失敗でも必ず印（DBで customer_think=0 の穴＝呼び忘れ／失敗で stamp 無し） */
  if (!think) {
    try {
      var rid0 = auditRun && auditRun.runId;
      if (rid0) _auditStep(rid0, "customer_think", "見送り=思考なし（API/写し失敗）→次はlocal写しを確認");
    } catch (_) {}
    return null;
  }
  try {
    await chrome.storage.local.set({ axlx_customer_think: { at: Date.now(), think: think, cid: body.customer_id } });
  } catch (_) {}
  try {
    var rid = auditRun && auditRun.runId;
    if (rid) _auditStep(rid, "customer_think", String(think.summary || "").slice(0, 180));
  } catch (_) {}
  return think;
}
/**
 * ★ 2.8.284 竹内さん「条件はずしはかなりむずかしくバグやエラーが多い。人間のようにリセットボタンに切り替える。
 *   リセットおして→待機→画面照会（スクショ）→空になったと確認してから、新しいお客さんの拡張ツール API を動かす」:
 *   送付が終わった直後（次客の switch より前・一連ロックを外す前）に、そのタブで
 *     ① 完了の小窓を閉じてリセットを押す（page-script _resetPress）
 *     ② ページが読み直されるのを待つ（読み直されなくても進む）
 *     ③ 30〜34秒落ち着かせる（reset_settle・人の間・ラグ対策。3回に分ける）
 *     ④ 20〜30秒かけて空を確かめる（reset_empty_check・2.8.332）。空と読めたら完了（reset_settled）。「空とみなして次へ」は使わない
 *   ⚠ 2.8.107 で戻した理由は「入力中の自動がリセットで消えた」こと。ここは送付完了の後の1点だけ（入力中は page 側が断る）。
 *   ⚠ 2.8.328: 空にならない／押せない／タブが無い時は、従来の1つずつ外しへは戻らず、保険→止める（_resetWithInsurance）。
 *   投げない。{ ok, left, reset:true, reloaded, why? } か { skipped } を返す。
 */
// ★ 2.8.315: ページ側が最大120秒まで押すのを待つ（page-script _RESET_PRESS_HARD_MS）。裏はそれより長く待つ（旧25秒は15秒で「押せず」→実は押されていた #1661）。2.8.316 竹内さん「止まって120秒以上にする」
var RESET_PRESS_TIMEOUT_MS = 130000;
/** ページ側 _RESET_PRESS_HARD_MS と同じ（枠の reset_press_wait に出す上限） */
var RESET_PRESS_HARD_MS_BG = 120000;
/** ★ 2.8.329 返事が無い・時間切れの時、読み直しが済むまで押した印を確かめ直す長さと間隔 */
var RESET_LATE_TRY_MS = 25000;
var RESET_LATE_POLL_MS = 1500;
// 2.8.285 押した後の待機は10秒以上（ラグ・人の間）。写真の前も人の間を置く
// 2.8.292 竹内さん「リセットの後の物件表示されるまで処理があるから30秒以上あけてやると詰まらずにできていく」
//   → 下限を30秒に（録画で確かめた人の間は約100秒。次のお客さんの条件入力はこの待ちの後）
var RESET_SETTLE_MIN_MS = 30000;
var RESET_SETTLE_JITTER_MS = 4000;
/**
 * ★ 2.8.294 竹内さん「リセット押すのも拡張りかいしていない」:
 *   人がリアプロの「リセット」を押した時刻（bulk-dl の axlx-human-reset）。拡張が押した時と同じく、
 *   次のお客さんの条件入力はリセットから30秒以上あける（物件の表示まで処理がある・2.8.292 の決まり）。
 *   裏が起き直しても分かるように storage.session にも置く。
 */
var _humanResetAt = 0;
async function _waitAfterHumanReset(runId) {
  try {
    var at = _humanResetAt;
    if (!at) {
      var st = await chrome.storage.session.get("axlx_human_reset_at");
      at = Number(st && st.axlx_human_reset_at) || 0;
    }
    if (!at) return 0;
    var el = Date.now() - at;
    if (el < 0 || el >= RESET_SETTLE_MIN_MS) return 0;
    var need = RESET_SETTLE_MIN_MS - el + Math.floor(Math.random() * RESET_SETTLE_JITTER_MS);
    if (runId) _auditStep(runId, "human_reset_wait", "人のリセットから" + Math.round(el / 1000) + "秒 → あと" + Math.round(need / 1000) + "秒待って条件を入れる");
    if (_manualBulkAlive) _bulkPhaseSet("human_reset_wait", need + 15000, {});
    await new Promise(function (r) { setTimeout(r, need); });
    return need;
  } catch (_) { return 0; }
}
/** ★ 2.8.317〜332: リセット後の写真・猶予のループは廃止。空確認は settle のあとに reset_empty_check（20〜30秒）で1回。写真（_resetShot）は保険でだけ使う */
async function _resetShot(shotTab, runId, customerId, whatLabel) {
  try {
    if (typeof _capturePaced !== "function" || typeof _sendShotNow !== "function") return "no_capture_fn";
    if (typeof chrome.permissions === "undefined" || !chrome.permissions.contains) return "no_permissions_api";
    var has = await chrome.permissions.contains({ origins: ["<all_urls>"] }).catch(function () { return false; });
    if (!has) return "no_permission";
    var prev = await chrome.tabs.query({ active: true, windowId: shotTab.windowId }).catch(function () { return []; });
    var prevId = prev && prev[0] ? prev[0].id : null;
    var wasActive = prevId === shotTab.id;
    if (!wasActive) {
      try { await chrome.windows.update(shotTab.windowId, { focused: true }); } catch (_) {}
      try { await chrome.tabs.update(shotTab.id, { active: true }); } catch (_) {}
      await new Promise(function (r) { setTimeout(r, 320); });
    }
    var dataUrl = null;
    try {
      var mask = await _shotMaskInfo(shotTab.id);
      dataUrl = await _capturePaced(shotTab.windowId);
      if (dataUrl && mask) dataUrl = await _maskShot(dataUrl, mask);
    } finally {
      if (!wasActive && prevId != null) { try { await chrome.tabs.update(prevId, { active: true }); } catch (_) {} }
    }
    if (!dataUrl) return "no_image";
    var up = dataUrl, w = 0, h = 0;
    try {
      var sh = await _shrinkShot(dataUrl, SHOT_MAX_SIDE, SHOT_SEND_Q);
      if (sh && sh.dataUrl) { up = sh.dataUrl; w = sh.w; h = sh.h; }
    } catch (_) {}
    var mode = null;
    try { mode = await _modeLabelNow(); } catch (_) {}
    var res = await _sendShotNow({
      data_url: up, site: "realnetpro", what: whatLabel || "reset_verified", kind: "reset_check",
      shot_w: w, shot_h: h, mode: mode, run_id: runId || null, seq: 0, tab_id: shotTab.id,
    });
    return res && res.ok ? ("ok " + Math.round(String(up).length * 3 / 4 / 1024) + "KB") : ("upload_ng " + String((res && res.error) || "").slice(0, 40));
  } catch (e) {
    return "error:" + String((e && e.message) || e).slice(0, 50);
  }
}
/**
 * ★ 2026-11-27 竹内さん「リセットの完了を確実に確かめる。1で完了／2は保険（通知が来ない時だけ・60〜90秒後・スクショ→確かめ→押し直し1回）／残りがあるまま次の客へ進まない／『空とみなして次へ』は無くす」
 *   1. 押す→30〜34秒落ち着かせ→20〜30秒かけて空を読む（_postSendResetRealpro）。空なら完了→次へ。
 *   2. 完了が来ない（空と読めない・押せず）→ さらに60〜90秒後に画面を撮って読む。空なら完了（reset_stuck_recovered）。
 *   3. まだ残っていれば押し直しを**1回だけ**（確かめた後だけ）→30〜34秒待って読む。空なら完了。
 *   4. それでも空を確かめられなければ**止める**（reset_stop・stop:true）。次のお客さんへ進まない・従来の1つずつ外しへも行かない（画面は残す）。
 *   skipped（off／入力の最中）・ストップ要求は何もしない。投げない。
 */
async function _resetWithInsurance(customerId, runId, phase) {
  try { _bulkResetPosShow(phase); } catch (_) {}
  // ★ 2.8.359: 押す前に「いま＝リセット」へ（物件取得のまま reset 把握が門に弾かれる穴）
  try { _announceResetGrasp(phase); } catch (_) {}
  var rr = null;
  try { rr = await _postSendResetRealpro(customerId, runId); } catch (e) { rr = { ok: false, why: "reset_exception" }; }
  if (!rr || rr.ok || rr.skipped) return rr;
  if (_batchShouldStop) return rr;
  // 見えないまま10分たった（押していない）→保険で押し直さずに止める（見えないタブでは押せないため）
  if (rr.hiddenStuck) return { ok: false, why: "reset_stop", stop: true, hiddenStuck: true };
  var _stamp = function (k, note) {
    try {
      var _rid = runId || _auditOpenRunId(String(customerId), "realpro");
      if (_rid) _auditStep(_rid, k, String(note || "").slice(0, 120));
    } catch (_) {}
  };
  try {
    var _tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
    var _tab = _pickRealproResetTab(_tabs, null);
    // ★ 2026-11-27 タブが無ければ空を確かめられない → 止める（従来の外しへ落とさない・残りを次へ持ち越さない）
    if (!_tab || !_tab.id) { _stamp("reset_stop", "リセットのタブが無く空を確かめられず→止める"); return { ok: false, why: "reset_stop", stop: true }; }
    // ① 完了の通知が来なかった → さらに60〜90秒後に画面を確かめる（押し直すのは確かめた後だけ）
    var _insureMs = 60000 + Math.floor(Math.random() * 30000);
    _stamp("reset_insure_wait", "完了の通知が来ない（" + String(rr.why || "-").slice(0, 50) + "）→さらに" + Math.round(_insureMs / 1000) + "秒待ってから画面を確かめる（保険）");
    _bulkWaitShow("reset_insure", _insureMs);
    if (_manualBulkAlive && phase) _bulkPhaseSet(phase, 330000, { cid: String(customerId) });
    _quietSet("reset", 330000, { cid: String(customerId), runId: runId || null });
    await new Promise(function (r) { setTimeout(r, _insureMs); });
    _stamp("reset_stuck_shot", "保険：画面を1枚撮って読む");
    var _shotNote = await _withTimeout(_resetShot(_tab, runId || _auditOpenRunId(String(customerId), "realpro"), customerId, "reset_stuck"), 25000, "reset_stuck_shot");
    _stamp("reset_stuck_shot", "撮影 " + ((_shotNote && _shotNote.__timeout) ? "時間切れ" : String(_shotNote)));
    var _g = null;
    try {
      var _gr = await _withTimeout(chrome.scripting.executeScript({
        target: { tabId: _tab.id },
        world: "MAIN",
        func: function (c) {
          try {
            if (typeof window.__axlxResetVerifyP === "function") return window.__axlxResetVerifyP({ maxMs: 2500, cid: c });
          } catch (e) { return { ok: false, why: "exception:" + String(e && e.message || e).slice(0, 60) }; }
          return { ok: false, why: "no_page_fn" };
        },
        args: [String(customerId || "")],
      }), 15000, "reset_stuck_grasp");
      _g = (_gr && !_gr.__timeout && _gr[0] && _gr[0].result) || null;
    } catch (_) { _g = null; }
    _stamp("reset_stuck_grasp", _g ? ("ready=" + (_g.ready ? 1 : 0) + " 空=" + (_g.empty ? 1 : 0) + " 残=" + (_g.left != null ? _g.left : "?") + " " + String(_g.detail || _g.why || "").slice(0, 50)) : "読めず");
    if (_g && _g.ok && _g.empty) {
      _stamp("reset_stuck_recovered", "画面は空だった（通知が遅れただけ）→完了");
      return { ok: true, left: 0, reset: true, recovered: true };
    }
    if (_batchShouldStop) return rr;
    // ② まだ残っている → 押し直しを1回だけ（押した後の空の確かめまで同じ）
    _stamp("reset_retry", "残りが見える→リセットをもう1回押す（1回だけ）");
    var rr2 = null;
    try { rr2 = await _postSendResetRealpro(customerId, runId); } catch (e) { rr2 = { ok: false, why: "reset_exception" }; }
    if (rr2 && rr2.ok) {
      _stamp("reset_retry", "2回目で空を確認→完了");
      return rr2;
    }
    // ③ 空を確かめられない → 止める（次のお客さんへ進まない・従来の外しへ行かない・画面は残す）
    _stamp("reset_stop", "押し直しても空を確かめられず→止める（次のお客さんへ進まない・画面は残す）（1回目=" + String(rr.why || "-").slice(0, 40) + "／2回目=" + String((rr2 && (rr2.why || rr2.skipped)) || "-").slice(0, 40) + "）");
    return { ok: false, why: "reset_stop", stop: true };
  } catch (e) {
    _stamp("reset_stop", "保険でエラー→止める:" + String((e && e.message) || e).slice(0, 50));
    return { ok: false, why: "reset_stop", stop: true };
  }
}
/** ★ 2026-11-27 リセットを確かめられず止めた時、一括を止めて知らせる（次のお客さんへ進まない）。枠・グループへ */
function _resetStopNotify(customerName, siteLabel, hiddenStuck) {
  // ★ 2.8.385: リセットを確かめられず止めたあと、画面の見張りが同じ客のリセットをまた始めない
  try { chrome.storage.local.set({ batchStopRequested: true }); } catch (_) {}
  try { _bulkPressShow("reset", hiddenStuck ? "hidden_stopped" : "stopped", ""); } catch (_) {}
  // ★ 2.8.358: 停止なのに枠が「API読み直し」のまま残ると、止まっているのに次へ進むように見える
  try {
    chrome.storage.session.get("axlx_bulk_grasp").then(function (st) {
      var g = st && st.axlx_bulk_grasp;
      if (!g || !(Number(g.total) > 0)) return;
      g.currentAction = hiddenStuck ? "リセット不可（タブ非表示）で停止" : "リセット確認できず停止";
      g.nextMove = "画面を確かめて一括をやり直す";
      g.waitingFor = "停止";
      try { _publishBulkGrasp(g); } catch (_) {}
    }).catch(function () {});
  } catch (_) {}
  try {
    fetch(SUMORA_BATCH_API + "/api/notify-group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: hiddenStuck
          ? "⚠【リアプロの画面が隠れていて止めました】" + (customerName ? customerName + "さんの前に" : "") + "リセットを押せませんでした（Chrome の窓が10分見えないまま）。Chrome を前に出してから一括をもう一度始めてください"
          : "⚠【リセットを確かめられず止めました】" + (customerName ? customerName + "さんの" : "") + (siteLabel || "") + "検索は、前のお客さんの条件が残っているかもしれないため次へ進みません（画面を確かめてください）",
        group_key: "pickup_group_id",
      }),
    }).catch(function () {});
  } catch (_) {}
}
/**
 * ★ 2.8.328 竹内さん「ちゃんとリセットがでるようにして」→ 選択「見えるまで待って知らせる」（設計知見 67da6f24）:
 *   前に出してもリアプロのタブが見えない（Chrome の窓が他のアプリに隠れている）時は、リセットを押さずに待つ。
 *   見えないタブでは Chrome が待ちの時計を遅くし、人の動きのクリックが120秒たっても押されなかった（#1661・#1666・#1671）。
 *   ・Windows の通知（押すと Chrome の窓を前に出す）と枠（⏳・押した結果の行）で知らせる。強制的に前に出さない
 *   ・待つ間は段と窓（quiet reset）の上限を1分ごとに伸ばす（見張りが固着と見て割り込まない）
 *   ・見えたら { ok:true }、ストップ要求・タブが無い・10分見えない（tab_hidden_stuck）は { ok:false, why }
 */
var RESET_HIDDEN_WAIT_MAX_MS = 600000;
var RESET_HIDDEN_POLL_MS = 5000;
var RESET_HIDDEN_NOTIFY_ID = "axlx-reset-hidden";
var _resetHiddenWinId = null;
var _RESET_HIDDEN_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
function _resetHiddenNotify(on) {
  try {
    if (!chrome.notifications) return;
    if (!on) { chrome.notifications.clear(RESET_HIDDEN_NOTIFY_ID, function () { void chrome.runtime.lastError; }); return; }
    chrome.notifications.create(RESET_HIDDEN_NOTIFY_ID, {
      type: "basic",
      iconUrl: _RESET_HIDDEN_ICON,
      title: "リアプロの画面が隠れています",
      message: "リセットを押せないので待っています。ここを押すか、Chrome を前に出してください（10分見えなければ止めます）",
      requireInteraction: true,
      priority: 2,
    }, function () { void chrome.runtime.lastError; });
  } catch (_) {}
}
try {
  if (chrome.notifications && chrome.notifications.onClicked) {
    chrome.notifications.onClicked.addListener(function (id) {
      if (id !== RESET_HIDDEN_NOTIFY_ID || _resetHiddenWinId == null) return;
      try { chrome.windows.update(_resetHiddenWinId, { focused: true, drawAttention: true }).catch(function () {}); } catch (_) {}
    });
  }
} catch (_) {}
async function _waitRealproVisible(tab, customerId, runId, stamp) {
  var t0 = Date.now();
  var lastExtend = 0;
  var _sleepH = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  try { _resetHiddenWinId = tab && tab.windowId != null ? tab.windowId : null; } catch (_) { _resetHiddenWinId = null; }
  stamp("reset_hidden_wait", "前に出しても見えない→リセットは押さずに見えるまで待つ（最大" + Math.round(RESET_HIDDEN_WAIT_MAX_MS / 1000) + "秒・通知と枠で知らせる）");
  _bulkWaitShow("reset_hidden", RESET_HIDDEN_WAIT_MAX_MS);
  _bulkPressShow("reset", "hidden_wait", "");
  _resetHiddenNotify(true);
  try {
    while (Date.now() - t0 < RESET_HIDDEN_WAIT_MAX_MS) {
      if (_batchShouldStop) { stamp("reset_hidden_wait", "ストップ要求→待ちをやめる"); return { ok: false, why: "stop_requested" }; }
      if (Date.now() - lastExtend >= 60000) {
        lastExtend = Date.now();
        try { if (_manualBulkAlive && _bulkPhase && _bulkPhase.phase) _bulkPhaseSet(_bulkPhase.phase, 330000, { cid: String(customerId) }); } catch (_) {}
        try { _quietSet("reset", 330000, { cid: String(customerId), runId: runId || null }); } catch (_) {}
      }
      await _sleepH(RESET_HIDDEN_POLL_MS);
      var p = null;
      try { p = await _probeRealproTab(tab.id); } catch (_) { p = null; }
      if (p && p.gone) { stamp("reset_hidden_wait", "待っている間にタブが無くなった→止める判断へ"); return { ok: false, why: "no_tab" }; }
      if (p && p.vis && p.vis !== "hidden") {
        stamp("reset_hidden_visible", "見えた（" + p.vis + "）→" + Math.round((Date.now() - t0) / 1000) + "秒待ってリセットを押す");
        _bulkWaitShow("reset_hidden", 0);
        return { ok: true };
      }
    }
    stamp("reset_hidden_stuck", Math.round((Date.now() - t0) / 1000) + "秒見えないまま→リセットは押さずに止める（次のお客さんへ進まない）");
    return { ok: false, why: "tab_hidden_stuck" };
  } finally {
    _resetHiddenNotify(false);
    _resetHiddenWinId = null;
  }
}
/**
 * ★ 2.8.317〜332（reset_empty_is_enough）:
 *   ①完了の小窓を閉じる ②リセットを押す（最大130秒待つ）③読み直しを待ち、30〜34秒（3回に分けて）落ち着かせる（reset_settle）
 *   ④さらに20〜30秒かけて空を確かめる（reset_empty_check）。空と読めたら完了（reset_settled）。「空とみなして次へ」は使わない
 *   押せなかった・例外の時は呼び元（_resetWithInsurance）が保険へ（押し直し後も空を確かめられなければ止める・2026-11-27）。
 */
async function _postSendResetRealpro(customerId, auditRunId) {
  var _t0 = Date.now();
  var _stamp = function (k, note) {
    try {
      var _rid = auditRunId || _auditOpenRunId(String(customerId), "realpro");
      if (_rid) _auditStep(_rid, k, String(note || "").slice(0, 120));
    } catch (_) {}
  };
  var _sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  try {
    var _tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
    var _tab = _pickRealproResetTab(_tabs, null);
    if (!_tab || !_tab.id) { _stamp("reset_press", "見送り=no_tab"); return { skipped: "no_tab" }; }
    /**
     * ★ 2.8.295: リセットの読み直しの後に、送り終えた客の「検索後の続き」の印（Case C／Case E）が残っていると、
     *   空になった一覧を前客の続きとして押し始め得た（人のリセットは 2.8.294 で消していたが、拡張が押すリセットは消していなかった）。
     *   → 押す前に裏とページ（sessionStorage）の続きの印を消す。
     */
    try {
      await chrome.storage.session.remove(["axlx_pending_auto_send", "axlx_auto_next_page", "axlx_search_grasped", "axlx_ad_sort_pending"]);
      _stamp("reset_clear_marks", "リセット前に前客の続きの印を消した");
    } catch (_) {}
    // ★ 2.8.320 押す前にリアプロのタブの見え方を確かめ、背面（hidden）なら前に出す。
    //   実測（#1666・#1661）: リセットの押す処理は人の動きの列（setTimeout）で動く。背面のタブではブラウザがタイマーを遅らせ、
    //   120秒経っても押されなかった（ページ側の15秒の印も残らず＝タイマーが動いていなかった）。入力前の tab_front と同じやり方で前に出す。
    //   見え方の印（reset_vis／reset_front）を残す。見えなくても止まらない（そのまま押す・結果は印で確かめる）。
    var _ridFront = auditRunId || _auditOpenRunId(String(customerId), "realpro");
    try {
      var _pv0 = await _probeRealproTab(_tab.id);
      var _vis0 = (_pv0 && _pv0.vis) || "不明";
      _stamp("reset_vis", "押す前の見え方=" + _vis0 + (_pv0 && _pv0.pong ? "" : "（返事なし）"));
      if (_vis0 === "hidden") {
        await _bringRealproTabFront(_tab, _ridFront, "hidden");
        var _pv1 = await _probeRealproTab(_tab.id);
        _stamp("reset_front", "背面だったので前に出した→見え方=" + ((_pv1 && _pv1.vis) || "不明"));
        if (_pv1 && _pv1.vis === "hidden") {
          var _hw = await _waitRealproVisible(_tab, customerId, _ridFront, _stamp);
          if (!_hw.ok) {
            if (_hw.why === "tab_hidden_stuck") return { ok: false, why: "tab_hidden_stuck", notPressed: true, hiddenStuck: true };
            return { ok: false, why: _hw.why, notPressed: true };
          }
        }
      }
    } catch (_) {}
    // ① 完了の小窓を閉じて、リセットを押す（読み直しで切れても押した扱い→③④で確かめる）
    // ★ 2.8.333: 押す待ちも枠に出す（経過だけ「リセットを押す」で止まる／タイムアウト後の把握ずれを防ぐ）
    var _press = null;
    var _pressT0 = Date.now();
    try { _bulkWaitShow("reset_press_wait", RESET_PRESS_HARD_MS_BG); } catch (_) {}
    try {
      var _pr = await _withTimeout(chrome.scripting.executeScript({
        target: { tabId: _tab.id },
        world: "MAIN",
        func: function () {
          try {
            // axlx_sort_pressed_sync: 並べ替えを押した印（3分有効）。残るとリセットの読み直し後の全件一覧を「並べ替え済み」と見て物件取得を始め得る
            // axlx_reset_fired: 前のリセットの押した印。残ると今回押していないのに「押せた」と見る
            ["axlx_pending_auto_send_sync", "axlx_search_grasped_sync", "axlx_auto_send", "axlx_sort_pressed_sync", "axlx_reset_fired"].forEach(function (k) {
              try { sessionStorage.removeItem(k); } catch (_) {}
            });
          } catch (_) {}
          try {
            if (typeof window.__axlxResetPressP === "function") return window.__axlxResetPressP();
          } catch (e) { return { ok: false, why: "exception:" + String(e && e.message || e).slice(0, 60) }; }
          return { ok: false, why: "no_page_fn" };
        },
      }), RESET_PRESS_TIMEOUT_MS, "reset_press");
      if (_pr && _pr.__timeout) _press = { ok: false, why: "press_timeout" };
      else _press = (_pr && _pr[0] && _pr[0].result) || null;
    } catch (e) {
      _press = { ok: true, pressed: true, cut: true, why: "page_reloaded:" + String((e && e.message) || e).slice(0, 40) };
    }
    try { _bulkWaitShow("reset_press_wait", 0); } catch (_) {}
    /**
     * ★ 2.8.315 実測 #1661: 返事が「押せず（時間切れ・返事なし）」でも、実は押されて画面が読み直された事がある
     *   （人の動きのクリックはキューに残って後で実行される。タブが背面だと遅い）。押した印（axlx_reset_pressed の bootAt）が
     *   いまのページの起動と違う＝読み直された、なら「押した（遅れて）」として先へ進む（もう1回押さない・従来の外しへ行かない）。
     */
    // ★ 2.8.320 ページ側の押す処理の途中の印を、背景側の点検へ移す（ページの点検は次の入力で捨てられるため）
    try { if (_press && Array.isArray(_press.steps)) _press.steps.forEach(function (s) { _stamp("page:" + String((s && s.k) || "").slice(0, 40), String((s && s.d) || "")); }); } catch (_) {}
    /**
     * ★ 2.8.329 実測 #1677（タブが見えていた）: すぐ押せてページが読み直され、押す処理の返事ごと消えた（no_answer）。
     *   旧はここで1回だけ確かめ、読み直しの最中の失敗を黙って捨てて「押せず」→保険の86秒待ちに入っていた（画面は空だった）。
     *   → 読み直しが済むまで数回（最大 RESET_LATE_TRY_MS）確かめ直す。ページの関数に頼らず、押した瞬間の印
     *     （sessionStorage の axlx_reset_fired）と、いまのページの起動時刻（performance.timeOrigin）を直接読む。
     *     印の時刻より後に起動したページ＝押した後に読み直された＝押せた。毎回の結果を1行にまとめて点検に残す。
     */
    /**
     * ★ 2.8.342: タイムアウト／返事なし／キュー未発火でも、遅れて押された印を確かめる。
     *   旧は press_timeout だけ遅延確かめ→ no_answer／queue_idle_not_fired は即「押せず」で把握が欠けた。
     */
    var _pressWhy0 = String((_press && _press.why) || "");
    var _needLate =
      !_press ||
      (_press.ok === false &&
        !_press.skipped &&
        (/^press_timeout|^no_answer|queue_idle_not_fired|no_page_fn/.test(_pressWhy0) || !_press.pressed));
    if (_needLate && !(_press && _press.pressed)) {
      var _lateWhy = String((_press && _press.why) || "no_answer");
      var _lateT0 = Date.now();
      var _tries = [];
      var _lateHit = null;
      while (Date.now() - _lateT0 < RESET_LATE_TRY_MS) {
        var _st = "?";
        try { var _tInfo = await chrome.tabs.get(_tab.id); _st = (_tInfo && _tInfo.status) || "?"; } catch (_) { _st = "no_tab"; }
        if (_st === "no_tab") { _tries.push("no_tab"); break; }
        if (_st === "loading") { _tries.push("loading"); await _sleep(RESET_LATE_POLL_MS); continue; }
        var _lr = null;
        try {
          var _lv = await _withTimeout(chrome.scripting.executeScript({
            target: { tabId: _tab.id },
            world: "MAIN",
            func: function () {
              var f = null;
              try { f = JSON.parse(window.sessionStorage.getItem("axlx_reset_fired") || "null"); } catch (_) { f = null; }
              var origin = 0;
              try { origin = Math.round(performance.timeOrigin || 0); } catch (_) { origin = 0; }
              return { fired: f, origin: origin, ready: document.readyState };
            },
          }), 4000, "reset_late_press_probe");
          if (_lv && _lv.__timeout) _tries.push("timeout");
          else _lr = (_lv && _lv[0] && _lv[0].result) || null;
          if (!_lr && !(_lv && _lv.__timeout)) _tries.push("no_result");
        } catch (e) {
          _tries.push("err:" + String((e && e.message) || e).slice(0, 24));
        }
        if (_lr) {
          var _fa = _lr.fired && Number(_lr.fired.at) || 0;
          if (_fa && _fa < _pressT0 - 2000) _fa = 0;
          if (_fa && _lr.origin && _lr.origin > _fa) { _lateHit = _lr; _tries.push("fired+reloaded"); break; }
          _tries.push(_fa ? "fired_same_page" : "no_mark");
          // 押した印があって同じページのまま＝まだ読み直し前→確かめを続ける。
          // 返事が消えた（no_answer）のに読み終えたページで印が3回続けて無い＝押していない→待たずに保険へ（時間切れの時は遅れて押し得るので続ける）
          if (!_fa && _lateWhy === "no_answer" && _lr.ready === "complete" && _tries.slice(-3).join(",") === "no_mark,no_mark,no_mark") break;
        }
        await _sleep(RESET_LATE_POLL_MS);
      }
      var _tryLine = _tries.slice(-8).join(",");
      _stamp("reset_press_late_check", "返事=" + _lateWhy + " 確かめ" + _tries.length + "回 " + Math.round((Date.now() - _lateT0) / 1000) + "秒 結果=" + (_lateHit ? "押せた" : "未確認") + " [" + _tryLine + "]");
      if (_lateHit) {
        _stamp("reset_press", "押した（遅れて・返事は" + _lateWhy + "だったが、押した後にページが読み直されていた）→先へ進む");
        _bulkPressShow("reset", "pressed_late", String(_lateWhy).slice(0, 30));
        _press = { ok: true, pressed: true, cut: true, late: true, via: "late", aim: "late", why: "late_press:" + _lateWhy };
      }
    }
    if (!_press || _press.ok === false || !_press.pressed) {
      var _why = (_press && (_press.why || _press.skipped)) || "no_answer";
      _stamp("reset_press", "押せず→保険（確かめて押し直し）へ: " + _why + (_press && _press.closed ? " 小窓閉じ=" + _press.closed : ""));
      _bulkPressShow("reset", "not_pressed", String(_why).slice(0, 30));
      return { ok: false, why: "reset_not_pressed:" + _why, notPressed: true };
    }
    _stamp("reset_press", "押した" + (_press.cut ? "（読み直しで返事が切れた）" : "") + (_press.late ? "（遅延確かめ）" : "") + " 押した先=" + String(_press.via || (_press.late ? "late" : "-")) + " 位置=" + String(_press.aim || "-") + " 小窓閉じ=" + (_press.closed || 0) + " 押す前の残=" + String(_press.before || "-").slice(0, 50));
    // 遅延確かめで pressed_late を出したあとは上書きしない（タイムアウト把握が消えない）
    if (!_press.late) _bulkPressShow("reset", "pressed", String(_press.via || "-").slice(0, 30));
    // ② 読み直しを待つ（loading を見たら complete まで・8秒見ても無ければ読み直し無しとして進む）
    var _sawLoading = false, _tw = Date.now();
    while (Date.now() - _tw < 8000) {
      var _ti = null;
      try { _ti = await chrome.tabs.get(_tab.id); } catch (_) { _ti = null; }
      var _stt = _ti && _ti.status;
      if (_stt === "loading") _sawLoading = true;
      if (_sawLoading && _stt === "complete") break;
      if (!_sawLoading && Date.now() - _tw > 2500 && _stt !== "loading") break;
      await _sleep(300);
    }
    // ③ 待機（人の間・ラグ対策）: 読み直しの後も画面がまだ追いつかないので **10秒以上** 見て待つ（2.8.285 竹内さん「リセット押してからは10秒以上間をみたほうがよい。ラグがあるので・人間のように」）
    //   人は押した後に画面が落ち着くのをぼんやり見る → 3回に分けて待つ（毎回の長さは揺らす・合計 RESET_SETTLE_MIN_MS〜+4秒）
    var _settleMs = RESET_SETTLE_MIN_MS + Math.floor(Math.random() * RESET_SETTLE_JITTER_MS);
    _stamp("reset_wait", "押した後の待機 " + Math.round(_settleMs / 1000) + "秒（ラグ対策・人の間）");
    var _w1 = Math.floor(_settleMs * (0.35 + Math.random() * 0.1));
    var _w2 = Math.floor(_settleMs * (0.3 + Math.random() * 0.1));
    _bulkWaitShow("reset_settle", _settleMs);
    await _sleep(_w1);
    await _sleep(_w2);
    await _sleep(Math.max(1000, _settleMs - _w1 - _w2));
    /**
     * ★ 2.8.317 竹内さん「前客のリセットのところ多すぎてバグる可能性ある。30〜34秒のところだけでリセットすればより改善される」
     *   押す→読み直しを待つ→30〜34秒待つ→空を読む。
     * ★ 2.8.332 竹内さん「時間で短くラグで把握できなかった可能性／一定以上あけて1つずつ」
     *   「もっと20から30まつのはどうかな？」:
     *   旧は空の読みが **1.5秒だけ** →「読めず」→保険へ。一度12秒にしたあと、さらに **20〜30秒** 空を読む。
     *   読む前にタブ complete を最大10秒待つ。押した把握と空確認を分けて1つずつ。
     */
    var _readyWaitT0 = Date.now();
    var _readySt = "?";
    while (Date.now() - _readyWaitT0 < 10000) {
      var _sti = null;
      try { _sti = await chrome.tabs.get(_tab.id); } catch (_) { _sti = null; }
      _readySt = _sti ? String(_sti.status || "?") : "no_tab";
      if (_readySt === "complete" || _readySt === "no_tab") break;
      await _sleep(400);
    }
    _stamp("reset_ready_wait", "空を読む前にタブ完了待ち " + Math.round((Date.now() - _readyWaitT0) / 1000) + "秒 status=" + _readySt);
    var _verifyMs = 20000 + Math.floor(Math.random() * 10000); // 20〜30秒
    _bulkWaitShow("reset_empty_check", _verifyMs);
    _stamp("reset_empty_check", "空を最大" + Math.round(_verifyMs / 1000) + "秒かけて読む（ラグ対策）");
    var _ver = null;
    try {
      var _vr = await _withTimeout(chrome.scripting.executeScript({
        target: { tabId: _tab.id },
        world: "MAIN",
        func: function (cid, maxMs) {
          try {
            if (typeof window.__axlxResetVerifyP === "function") return window.__axlxResetVerifyP({ maxMs: maxMs, cid: cid });
          } catch (e) { return { ok: false, why: "exception:" + String(e && e.message || e).slice(0, 60) }; }
          return { ok: false, why: "no_page_fn" };
        },
        args: [String(customerId || ""), _verifyMs],
      }), _verifyMs + 8000, "reset_settle_mark");
      _ver = (_vr && !_vr.__timeout && _vr[0] && _vr[0].result) || null;
    } catch (_) { _ver = null; }
    _bulkPressShow("reset_check", _ver ? (_ver.empty ? "empty" : "not_empty") : "unknown", _ver && !_ver.empty ? String(_ver.left != null ? _ver.left : "?") : "");
    var _reloaded = !!(_ver && _ver.reloaded) || _sawLoading || !!(_press && (_press.cut || _press.late));
    // ★ 2026-11-27 完了は「押した後に空と読めた」ことで決める。空と読めなければ空とみなさない（保険へ）
    var _confirmed = !!(_ver && _ver.ok && _ver.empty);
    /**
     * ★ 2.8.332 竹内さん「リセット押したの把握をやることに反映／ラグで把握できなかった可能性」:
     *   押した把握はあるのに、空の読みが短すぎて「読めず」→保険へ落ち、やることに繋がらなかった。
     *   空の読みは上で20〜30秒かけたうえで、それでも読めず・残りが見えない時は押した＋読み直しで完了→api_reload。
     *     残りが数字で見える時だけ保険へ（地図 b_reset_insure の when と揃える）。
     */
    /**
     * ★ 2.8.342: 押した＋読み直しで空確認を補う。
     *   旧は empty===false でも left が数字で読めないと空扱いにし、残りがあるのに完了扱い→いま／押した行がずれた。
     *   → フォームに残りがある（empty===false）時は補完しない。読めず（_ver無し）の時だけ押した把握で完了。
     */
    if (!_confirmed && _press && _press.pressed && _reloaded) {
      if (!(_ver && _ver.empty === false)) {
        _confirmed = true;
        _bulkPressShow("reset_check", "empty_by_press", "pressed+reloaded");
      }
    }
    _stamp("reset_settled", (_confirmed ? "押して" : "押して") + Math.round(_settleMs / 1000) + "秒待った→" + (_confirmed ? "空を確認（完了）" : "空を確かめられず（" + (_ver ? ("残=" + (_ver.left != null ? _ver.left : "?")) : "読めず") + "）→保険へ") + "・読み直し=" + (_reloaded ? "あり" : "なし") + (_confirmed && !(_ver && _ver.empty) ? "・押した把握で次へ" : "") + " 計" + Math.round((Date.now() - _t0) / 1000) + "秒");
    if (_confirmed) return { ok: true, left: 0, reset: true, reloaded: _reloaded, confirmed: true };
    return { ok: false, why: "not_confirmed:" + (_ver ? ("残=" + (_ver.left != null ? _ver.left : "?")) : "読めず"), unconfirmed: true, reloaded: _reloaded };
  } catch (e) {
    console.warn("[reset-press] 失敗（非致命・保険へ）:", e && e.message ? e.message : e);
    _stamp("reset_press", "error→保険へ（止める判断へ）:" + String(e && e.message || e).slice(0, 50));
    return { ok: false, why: "error", notPressed: true };
  }
}
/** ★ 2.8.297 版の比べ（"2.8.296" 形・数で桁ごと）。a が新しければ正・同じ 0・古ければ負。空・不正は 0 扱い */
function _cmpExtVer(a, b) {
  var x = String(a || "").split(".").map(function (n) { return Number(n) || 0; });
  var y = String(b || "").split(".").map(function (n) { return Number(n) || 0; });
  for (var i = 0; i < Math.max(x.length, y.length); i++) {
    var d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
/**
 * 送付後の「前客の条件はずし」（2026-11-27 竹内さん「完了の20秒以降にリセットする」「従来の1つずつ外しを完全に消す」）:
 *   ① 送付の完了の合図のあと20秒あける（reset_gap）→ ② リセットを押して空を確かめる（_resetWithInsurance）
 *   ③ 空を確かめたら20秒あけてから次のお客さんへ（reset_done_gap）
 *   空を確かめられなければ止める（reset_stop・次のお客さんへ進まない）。従来の1つずつ外しは使わない（2.8.328）。
 */
async function _postSendClearOrReset(customerId, auditRunId) {
  await _gapBeforeNext(customerId, auditRunId, "reset_gap", 20000);
  var rr = null;
  try { rr = await _resetWithInsurance(customerId, auditRunId, "post_send_clear"); } catch (_) { rr = { ok: false, why: "reset_exception" }; }
  if (rr && rr.ok) {
    await _gapBeforeNext(customerId, auditRunId, "reset_done_gap", 20000);
    _doneGapEndedAt = Date.now();
  }
  return rr;
}
/**
 * ★ 2.8.377 竹内さん（2026-12-20「APIを動かす時が重い」→「20秒の待ちを1つにまとめてよい」）:
 *   API読み直しは画面を触らない。空確認後の20秒（reset_done_gap）が直前に済み、その後タブを読み直していなければ、
 *   読み直し後の20秒（api_reload_gap）は重ねない（画面の操作の間は reset_done_gap の20秒で満たしている）。
 *   最初のお客さん・タブを読み直した後・done_gap から90秒を過ぎた時（再開・やり直し）は今まで通り20秒あける。
 *   裏が起き直すと 0 に戻る＝20秒あける側へ倒れる。
 */
var _doneGapEndedAt = 0;
var _realproTabReloadedAt = 0;
var API_GAP_MERGE_WITHIN_MS = 90000;
function _apiGapMergedIntoDoneGap(now) {
  var t = Number(now) || Date.now();
  if (!_doneGapEndedAt) return false;
  if (t - _doneGapEndedAt > API_GAP_MERGE_WITHIN_MS) return false;
  if (_realproTabReloadedAt && _realproTabReloadedAt >= _doneGapEndedAt) return false;
  return true;
}
/**
 * ★ 2026-11-27 竹内さん「作業ごとに完了してから時間をあける（手順書完了から時間をあけないと止まりやすい）」:
 *   完了の合図のあと、次の作業へ行く前に ms ミリ秒あける。枠には何を待っているかを出す（WAIT_WORDS の id）。
 */
function _gapBeforeNext(customerId, auditRunId, waitId, ms) {
  return new Promise(function (resolve) {
    try {
      var _rid = auditRunId || _auditOpenRunId(String(customerId), "realpro");
      if (_rid) _auditStep(_rid, waitId, "完了から" + Math.round(ms / 1000) + "秒あけて次へ");
    } catch (_) {}
    try { _bulkWaitShow(waitId, ms); } catch (_) {}
    // ★ 2.8.395: 待ちの間も裏（service worker）を止めさせない。
    //   旧は 20秒ごとの見回り（getPlatformInfo）だけに頼っていたが、getPlatformInfo は SW のアイドル時間を確実に延ばさず、
    //   タブ通信が無い api_reload_gap（2人目以降の条件読み直し後の 20秒）で SW が死に、次客の投入が約3分止まっていた（#1812→#1813 sw_restart）。
    //   storage.session の読み（確実に SW を生かす）を短い間隔で叩き、待ちの最中に死なせない。
    var _kaGap = setInterval(function () {
      try { chrome.storage.session.get("axlx_bulk_keepalive").catch(function () {}); } catch (_) {}
    }, 10000);
    setTimeout(function () {
      try { clearInterval(_kaGap); } catch (_) {}
      // ★ 2.8.336: 待ち秒が終わったら枠の⏳を消し、done_gap なら「いま」を次（API／一括完了）へ進める
      try { _bulkWaitShow(waitId, 0); } catch (_) {}
      resolve();
    }, ms);
  });
}
/**
 * ★ 2.8.296 条件を入れる前の1点: ページが空でなければリセットを押して空を確かめる（人の順番）。
 *   - すでに空（前客のリセットで確認済み・新しいページ）→ 押さない（二重に押さない・待たない）
 *   - 入力の最中（_axFillRunning）→ 押さない（入力が消える。2.8.105→107 の戻した理由）
 *   - 空でない → 邪魔しない窓 reset を張ってリセット→待機30秒以上→空の確認（_postSendResetRealpro と同じ手順）
 *   - 押せない・空にならない → 止める（_resetWithInsurance の結果で一括を止める。従来の1つずつ外しは使わない・2.8.328）
 *   監査の段: reset_before_fill（結果）。リアプロ以外・タブ無しは何もしない。投げない。
 */
/**
 * 入力前リセットは同時に1本だけ（2.8.328・#1666 29回／#1671 58回の重なり）。
 *   走っている間に来た頼みは押さずに、走っている1本の結果を受け取る（reset_before_fill_join を残す）。
 *   ⚠ 上限 6分（_resetWithInsurance の最長＋余裕）を過ぎた1本は待たない（固まりで次が永久に止まらないように）。
 */
var _resetBeforeFillInFlight = null; // { p, at, cid }
var RESET_BEFORE_FILL_JOIN_MAX_MS = 360000;
async function _resetBeforeFill(customer, runId, preferredTabId) {
  var cid = customer && customer.id != null ? String(customer.id) : "";
  var cur = _resetBeforeFillInFlight;
  if (cur && Date.now() - cur.at < RESET_BEFORE_FILL_JOIN_MAX_MS) {
    var note = "入力前リセットが走っている最中→押さずにその結果を待つ（走っている客=" + String(cur.cid || "-").slice(0, 8) + "・" + Math.round((Date.now() - cur.at) / 1000) + "秒目）";
    try { var _jr = runId || _bulkPhaseRunId; if (_jr) _auditStep(_jr, "reset_before_fill_join", note.slice(0, 120)); } catch (_) {}
    var shared = null;
    try { shared = await cur.p; } catch (_) { shared = null; }
    return Object.assign({}, shared || { ok: false, why: "no_result" }, { joined: true });
  }
  var p = _resetBeforeFillOnce(customer, runId, preferredTabId);
  var mine = { p: p, at: Date.now(), cid: cid };
  _resetBeforeFillInFlight = mine;
  try { return await p; } finally { if (_resetBeforeFillInFlight === mine) _resetBeforeFillInFlight = null; }
}
async function _resetBeforeFillOnce(customer, runId, preferredTabId) {
  var _stamp = function (note) { try { if (runId) _auditStep(runId, "reset_before_fill", String(note || "").slice(0, 120)); } catch (_) {} };
  var cid = customer && customer.id != null ? String(customer.id) : "";
  var _t0 = Date.now();
  try {
    var _tabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
    var _tab = _pickRealproResetTab(_tabs, preferredTabId);
    if (!_tab || !_tab.id) { _stamp("見送り=no_tab"); return { skipped: "no_tab" }; }
    // ★ 2.8.333: 空判定の前にタブを前へ（見えない／建物ページのまま「空」と誤ると押さない→手順書のリセットとずれる・#1690）
    var _ridPre = runId || _auditOpenRunId(cid, "realpro");
    try {
      var _pvPre = await _probeRealproTab(_tab.id);
      var _visPre = (_pvPre && _pvPre.vis) || "不明";
      _stamp("押す前の見え方=" + _visPre + " url=" + String((_tab && _tab.url) || "").slice(0, 50));
      if (_visPre === "hidden") {
        await _bringRealproTabFront(_tab, _ridPre, "hidden");
        var _pvPre2 = await _probeRealproTab(_tab.id);
        if (_pvPre2 && _pvPre2.vis === "hidden") {
          var _hwPre = await _waitRealproVisible(_tab, cid, _ridPre, function (k, n) {
            try { if (_ridPre) _auditStep(_ridPre, k, String(n || "").slice(0, 120)); } catch (_) {}
          });
          if (!_hwPre.ok) {
            if (_hwPre.why === "tab_hidden_stuck") return { ok: false, why: "tab_hidden_stuck", notPressed: true, hiddenStuck: true, stop: true };
            return { ok: false, why: _hwPre.why, notPressed: true };
          }
        }
      }
    } catch (_) {}
    var _urlPre = String((_tab && _tab.url) || "");
    // ★ 2.8.392: method=estate は空フォーム（リセット後）と結果ページの両方。建物詳細（display=building）だけ
    //   空判定を飛ばして押し、method=estate は実際にフォームを読んで空なら押さない（リセット済みをまた押して
    //   「空を確かめられず止めた」になるのを防ぐ）。
    if (/display=building/i.test(_urlPre)) {
      _stamp("建物詳細のまま→空とみなさずリセットを押す url=" + _urlPre.slice(0, 60));
      // 空判定を飛ばして押す（検索フォームに戻すため）
    } else {
    // ① いま空か（フォームの読み戻し）。空なら押さない
    var _probe = null;
    try {
      var _pr = await _withTimeout(chrome.scripting.executeScript({
        target: { tabId: _tab.id },
        world: "MAIN",
        func: function (c) {
          try {
            if (window._axFillRunning) return { ok: false, busy: true, why: "fill_running" };
            // 見えない／検索フォームが無い時は「空」と決めない（誤スキップでリセット把握がずれる）
            if (document.hidden) return { ok: false, empty: false, why: "tab_hidden", left: -1 };
            var hasSearch = !!(document.querySelector('select[name="rental_cost1"], div.go_search, div.go_search_submit'));
            if (!hasSearch) return { ok: false, empty: false, why: "not_search_form", left: -1 };
            if (typeof window.__axlxResetVerifyP === "function") return window.__axlxResetVerifyP({ maxMs: 2500, cid: c });
          } catch (e) { return { ok: false, why: "exception:" + String(e && e.message || e).slice(0, 60) }; }
          return { ok: false, why: "no_page_fn" };
        },
        args: [cid],
      }), 10000, "reset_before_fill_probe");
      _probe = (_pr && !_pr.__timeout && _pr[0] && _pr[0].result) || null;
    } catch (_) { _probe = null; }
    if (_probe && _probe.busy) { _stamp("見送り=前の入力の最中（押すと消える）"); return { skipped: "fill_running" }; }
    if (_probe && _probe.ok && _probe.empty) { _stamp("すでに空→押さない 確認" + Math.round((Date.now() - _t0) / 1000) + "秒"); return { ok: true, clean: true }; }
    } // else: not estate page
    // ② 空でない → 窓を張ってリセット（人の間・空の確認まで）
    var _left = _probe && _probe.left != null ? _probe.left : "?";
    _stamp("空でない（残=" + _left + " " + String((_probe && _probe.detail) || "").slice(0, 40) + "）→リセットを押す");
    if (_manualBulkAlive) _bulkPhaseSet("pre_fill_reset", 330000, { cid: cid });
    _quietSet("reset", 330000, { cid: cid, runId: runId || null });
    var rr = null;
    try { rr = await _resetWithInsurance(cid, runId, "pre_fill_reset"); } catch (e) { rr = { ok: false, why: "reset_exception" }; }
    _quietClear("reset", "pre_fill_done");
    if (rr && rr.ok) _stamp("リセットを押して空を確認 " + Math.round((Date.now() - _t0) / 1000) + "秒");
    else if (rr && rr.skipped) _stamp("見送り=" + String(rr.skipped));
    else _stamp("空にできず→入力の前に止める（理由=" + String((rr && (rr.why || rr.skipped)) || "-").slice(0, 60) + "・次のお客さんへ入れない）");
    return rr || { ok: false, why: "no_result" };
  } catch (e) {
    try { _quietClear("reset", "pre_fill_error"); } catch (_) {}
    _stamp("error→止める判断へ:" + String((e && e.message) || e).slice(0, 60));
    return { ok: false, why: "error" };
  }
}
var _scrapeLastOutcome = { timedOut: false };
// 2026-09-30 v2.5.43 同時の回: 直前の1回の結果はサイトごと（realnetpro／itandi）。_scrapeLastOutcome は最後に終わった物（旧の読み手のため残す）
var _scrapeOutcomeBySite = {};
function _scrapeOutcomeFor(site) { return _scrapeOutcomeBySite[site] || _scrapeLastOutcome; }
/**
 * ★ 2.8.278 竹内さん「外せていなければやり直す」: 結果ページの見出しが希望と違った回（bulk-dl.js の result_mismatch）。
 *   { cid, why, brief, verdict }。_scrapeAndSendRealpro が回の頭で空にし、受け取ったら入れる（前の客の物を持ち越さない）。
 *   一括ループ（_manualBulkRun）が「その客の分か」を番号で確かめて、1回だけ入れ直す（_resultMismatchRedo）。
 */
var _lastResultMismatch = null;
async function _scrapeAndSendRealpro(fillDonePromise, customerId, customerName, conditions, siteLabel, suppressZeroNotify, auditRunId, loopMeta) {
  var _site = siteLabel || "リアプロ";
  var _siteKey = siteLabel === "itandi" ? "itandi" : "realnetpro";
  var _runId = auditRunId || null;
  _lastResultMismatch = null;
  if (_manualBulkAlive) _bulkPhaseSet("wait_fill_done", _fillDoneTimeoutMs(_siteKey) + 60000, { cid: String(customerId) });
  // fill-done を待つ（検索実行完了シグナル）
  var fillDone = fillDonePromise ? await fillDonePromise : null;
  // 段階1（2026-11-27）: 前客の条件が残って中止した回（page-script の leftover_stuck）は、次の客へ進まず一括を止める
  if (fillDone && fillDone.error && /leftover_stuck:/.test(String(fillDone.error))) {
    _batchShouldStop = true;
    try { _resetStopNotify(customerName, siteLabel || ""); } catch (_) {}
    throw new Error("__BATCH_STOPPED__");
  }
  // ★ 2.8.295 邪魔しない窓: 条件入力が済んだら「検索確認→並べ替え→押し始め」の窓へ（押し始めでページが外す・上限で必ず切れる）
  if (_siteKey === "realnetpro") {
    if (fillDone && !fillDone.stopped && !fillDone.timedOut) _quietSet("sort", 150000, { cid: String(customerId), runId: _runId });
    else _quietClear("refill", fillDone && fillDone.stopped ? "stopped" : "fill_not_done");
  }
  if (fillDone && fillDone.stopped) {
    try { await _releasePipelineLock("batch_stopped", customerId); } catch (_) {}
    throw new Error("__BATCH_STOPPED__");
  }
  if (!fillDone || fillDone.timedOut) {
    // ★ 失敗でもロックを外さないと次客 switch が pipeline_busy で止まる
    try { await _releasePipelineLock("fill_timeout", customerId); } catch (_) {}
    /**
     * ★ 2026-11-16 連続客: fill-done が来ない時、ページ側の _axFillRunning が true のまま残ると
     *   次客の fill が「重複」で無視される → さらに timeout。タブへ強制クリアを送る。
     */
    try {
      var _ftTabs = await chrome.tabs.query({ url: _siteKey === "itandi" ? ["https://itandibb.com/*"] : ["https://www.realnetpro.com/*"] });
      (_ftTabs || []).forEach(function (t) {
        if (!t || !t.id) return;
        try {
          chrome.tabs.sendMessage(t.id, { type: "axlx-force-fill-clear", reason: "fill_timeout", customerId: customerId }, function () { void chrome.runtime.lastError; });
        } catch (_) {}
      });
    } catch (_) {}
    try {
      if (_runId) _auditStep(_runId, "handoff_loop", "欠=検索・送付・送付後外し／fill-done未着→次客のleftoverに任せる");
    } catch (_) {}
    throw new Error(_site + " 検索完了シグナル（fill-done）が" + Math.round(_fillDoneTimeoutMs(siteLabel === "itandi" ? "itandi" : "realnetpro") / 1000) + "秒以内に届きませんでした。");
  }
  if (fillDone.error) {
    try { await _releasePipelineLock("fill_error", customerId); } catch (_) {}
    try {
      if (_runId) {
        _auditStep(_runId, "handoff_loop", "欠=検索以降／fill_error=" + String(fillDone.error).slice(0, 80) + "→次客のleftoverに任せる");
      }
    } catch (_) {}
    // superseded は次客へ進むための正常な切替（失敗扱いのロック解除は上で済）
    throw new Error("page-script側エラー（スキップ）: " + fillDone.error);
  }
  // ★ 2.8.375: 検索が終わった時点で印を残す。送付の終わりまで待つと、送付中の再開が同じ客を第1希望から入れ直す
  // ★ 2.8.380 本番 #1776: 印の前の storage 読み取りを待つ間に裏が落ち、印が残らなかった → 待たずに手元の値だけで書く
  try {
    var _rankFillDone = (conditions && Number(conditions.tierRank) === 2) ? 2 : 1;
    var _prevFillDone = self._axlxLastSearchDone && String(self._axlxLastSearchDone.cid) === String(customerId) ? self._axlxLastSearchDone : null;
    var _keepFillCount = (_prevFillDone && _prevFillDone.count != null) ? _prevFillDone.count : null;
    _stampLastSearchDone(customerId, _keepFillCount, _rankFillDone);
    if (_runId) _auditStep(_runId, "search_done_hold", "検索が終わった→送付が終わるまで同じ客を入れ直さない");
  } catch (_) {}

  // fill-done 受信後、bulk-dl.js が axlx-autofill-initiated → autoSendAllPages → 全ページPDF送信
  // axlx-batch-customer-done で完走を待つ（初期10分＋進捗後は無進捗15分まで延長。固定5分切り上げは廃止）
  // これにより次顧客のautofillがページを書き換える前に現顧客の送信が確実に完了する
  console.log("[scrapeAndCompare] fill-done 受信 → 全ページ送信完了を待機 customer=" + customerId);
  /**
   * ★ 2.8.355: 検索完了→物件取得の長い待ちの入口で把握を再配信する。
   *   結果ページへの遷移で枠のメモリ把握が消え、session が空／届いていないと
   *   「一覧N件（一括の客は未把握）」のままピックアップが進む（画面実測）。
   *   入力前の `_ensureGraspBeforeFill` だけでは検索後フェーズをカバーできない。
   */
  try {
    if (_manualBulkAlive || _batchLoopAlive) {
      var _lmAcq = loopMeta && typeof loopMeta === "object" ? loopMeta : null;
      var _stAcq = null;
      try { _stAcq = await chrome.storage.session.get("axlx_bulk_grasp"); } catch (_) { _stAcq = null; }
      var _curAcq = _stAcq && _stAcq.axlx_bulk_grasp;
      var _namesAcq = (_curAcq && Array.isArray(_curAcq.names) && _curAcq.names.length)
        ? _curAcq.names.slice()
        : (customerName ? [String(customerName)] : []);
      var _idxAcq = (_lmAcq && Number(_lmAcq.index) > 0)
        ? Math.floor(Number(_lmAcq.index))
        : (_curAcq && Number(_curAcq.index) > 0 ? Math.floor(Number(_curAcq.index)) : 1);
      var _totAcq = Math.max(
        Number((_lmAcq && _lmAcq.total) || 0),
        Number((_curAcq && _curAcq.total) || 0),
        _namesAcq.length || 1,
        1
      );
      await _withTimeout(_publishBulkGrasp({
        total: _totAcq,
        index: _idxAcq,
        currentName: String((_lmAcq && _lmAcq.currentName) || customerName || (_curAcq && _curAcq.currentName) || ""),
        currentId: String(customerId || (_curAcq && _curAcq.currentId) || ""),
        nextName: String((_lmAcq && _lmAcq.nextName) || (_curAcq && _curAcq.nextName) || ""),
        nextId: String((_lmAcq && _lmAcq.nextId) || (_curAcq && _curAcq.nextId) || ""),
        names: _namesAcq,
        currentAction: "物件を取得している最中",
        nextMove: "印刷用PDFを順に送る",
        waitingFor: "物件取得",
        tierLabel: (_curAcq && _curAcq.tierLabel) || null,
      }), 8000, "publish_after_fill");
      try { if (_runId) _auditStep(_runId, "grasp_after_fill", ("物件取得把握 " + String(customerName || customerId || "").slice(0, 20) + " " + _idxAcq + "/" + _totAcq).slice(0, 80)); } catch (_) {}
    }
  } catch (_) {}
  // ★ 2026-11-18 平田: 検索完了後は送付完走まで待つ。初期待ちは10分（bulk 起動・一覧待ち）。以降はハートビートでリセット。
  // ★ 2026-11-18: 送付待ち初期も最低20分（旧10分）
  var _batchWaitMs = fillDone && !fillDone.error ? Math.max(1200000, BATCH_IDLE_MS) : BATCH_IDLE_MS;
  if (_manualBulkAlive) _bulkPhaseSet("wait_batch_done", _batchWaitMs, { cid: String(customerId) });
  var batchDone = await _createBatchCustomerDoneWaiter(customerId, _batchWaitMs, _siteKey);
  if (batchDone && batchDone.stopped) {
    try { await _releasePipelineLock("batch_stopped", customerId); } catch (_) {}
    throw new Error("__BATCH_STOPPED__");
  }
  var _propCount = 0;
  var _out = { timedOut: false, sawProgress: !!(batchDone && batchDone.sawProgress) };
  _scrapeLastOutcome = _out;
  _scrapeOutcomeBySite[_siteKey] = _out;
  if (batchDone && batchDone.timedOut) {
    var _idleSec = Math.round((batchDone.idleMs || _batchWaitMs || BATCH_IDLE_MS) / 1000);
    var _saw = !!batchDone.sawProgress;
    console.warn("[scrapeAndCompare] 全ページ送信完了シグナルが" + _idleSec + "秒（無進捗）以内に届きませんでした" + (_saw ? "（送付進捗あり・件数不明）" : "") + " customer=" + customerId);
    // 2026-09-25 竹内（検索の点検）: 待ち切れは「0件」と限らない → LINE では「⚠ 検索できなかった」に分ける。
    // ★ 2026-11-18: 進捗ありなら「0件」扱いを避け、countUnknown にして次客破壊を抑える
    _out.timedOut = true;
    _out.sawProgress = _saw;
    var _sentPartial = batchDone.sentCount > 0 ? batchDone.sentCount : 0;
    _out.sentPartial = _sentPartial;
    if (_saw) _out.countUnknown = true;
    // ★ 2026-11-18: 送付進捗ありの無進捗切り上げ — 一連ロックは batch-customer-done まで維持（次客 autofill で壊さない）
    if (_saw) {
      try { await chrome.storage.local.set({ axlx_pipeline_send_hold: { cid: String(customerId), at: Date.now() } }); } catch (_) {}
    }
    // ★ 2026-11-18: 部分送付済みなら「失敗パス」に数えない（0件扱い・次客への破壊的な切替の根拠にしない）
    if (_sentPartial > 0) _out.timedOut = false;
    var _toRun = _auditOpenRunId(customerId, siteLabel === "itandi" ? "itandi" : "realpro");
    if (_toRun) {
      _auditTracker.attachResult(_toRun, { batch_timed_out: true, saw_progress: _saw, idle_sec: _idleSec, sent_partial: _sentPartial });
      _auditStep(_toRun, "batch_timeout", (_saw ? "送付進捗あり・" : "") + (_sentPartial ? "送付済み" + _sentPartial + "件・" : "") + _idleSec + "秒無進捗");
    }
    if (!suppressZeroNotify && customerName) {
      fetch(SUMORA_BATCH_API + "/api/notify-group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: _saw
            ? "⚠【送付途中】" + customerName + "さんの" + _site + "検索は送付が進んでいましたが完了合図が届きませんでした（" + (_sentPartial ? "送付済み" + _sentPartial + "件・" : "") + _idleSec + "秒無進捗・0件とは限りません）"
            : "⚠【検索できなかった】" + customerName + "さんの" + _site + "検索が途中で止まりました（結果を読み終わる合図が" + _idleSec + "秒届かず・0件とは限りません）",
          group_key: "pickup_group_id"
        })
      }).catch(function() {});
    }
    _propCount = _sentPartial; // 部分送付済みはその件数を数える（0件扱いにしない）
  } else {
    console.log("[scrapeAndCompare] 全ページ送信完了 customer=" + customerId);
    // 2026-09-27 v2.5.30: 件数の無い完了（bulk-dl の送信エラー・次ページへ進めない＝「送信済みがあるので0件と言わない」の合図）を
    //   0件と数えていた → YUMA の実検索で34件送れていたのに「🔍【物件0件】」がグループに出た。件数が分からない時は0件と言わない
    _out.countUnknown = !(batchDone && batchDone.propertyCount != null);
    _propCount = (batchDone && batchDone.propertyCount) ? batchDone.propertyCount : 0;
    // 2026-09-30 v2.5.42 ITANDI: 条件が効いていない形で資料を取りに行かずに止めた（呼び出し元が1回だけ入れ直す・0件とは言わない）
    _out.guard = (batchDone && batchDone.guard) || null;
    // 2.8.278 結果ページの見出しが希望と違い、資料を取らずに止めた（前客の条件が残った疑い）。0件とは言わない
    if (batchDone && batchDone.resultMismatch) {
      _out.resultMismatch = batchDone.resultMismatch;
      _out.countUnknown = true;
      _propCount = 0;
      _lastResultMismatch = { cid: String(customerId || ""), why: String(batchDone.resultMismatch.why || "").slice(0, 120), brief: String(batchDone.resultMismatch.brief || "").slice(0, 80), verdict: String(batchDone.resultMismatch.verdict || "") };
      try { if (_runId) _auditStep(_runId, "result_mismatch", (_lastResultMismatch.verdict || "") + " " + _lastResultMismatch.why + " ／ " + _lastResultMismatch.brief); } catch (_) {}
      /** 一括ループ以外（1件ずつの検索）は入れ直す所が無い → 黙って飛ばさず知らせる */
      if (!_manualBulkAlive && !suppressZeroNotify && customerName) {
        fetch(SUMORA_BATCH_API + "/api/notify-group", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "⚠【検索できなかった】" + customerName + "さんの" + _site + "検索は、結果が希望の条件と違う（" + _lastResultMismatch.why.slice(0, 50) + "）ため物件を送っていません", group_key: "pickup_group_id" })
        }).catch(function () {});
      }
    }
  }
  // 0件時 → LINEグループへアナウンス（timedOut 分岐で既に通知済みの場合は重複しない）
  //   2026-09-29 v2.5.41: 送付済みの部屋だけだった（全部飛ばした）時は「0件」と言わず「新しい物件なし・N件は送付済み」
  var _skippedHere = _lastSentSkipped[_sentSkipKey(customerId, _siteKey)] || _lastSentSkipped[String(customerId)] || 0;
  if (_propCount === 0 && !_out.countUnknown && !(batchDone && batchDone.timedOut) && !suppressZeroNotify && customerName) {
    fetch(SUMORA_BATCH_API + "/api/notify-group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: _skippedHere > 0
        ? "🔍【新しい物件なし】" + customerName + "さんの" + _site + "検索は送付済みの部屋だけでした（" + _skippedHere + "件は飛ばしました・資料もダウンロードしていません）"
        : "🔍【物件0件】" + customerName + "さんの" + _site + "検索が0件でした", group_key: "pickup_group_id" })
    }).catch(function() {});
  }
  /**
   * ★ 2026-11-19 竹内さん「入れたのを覚えていたら外せるので、完了したらちゃんと外すようにすれば問題ない。順番に行えば」→ 統括Pro 案B:
   *   リアプロの送付が終わった直後（次客の switch／fill より前・一連ロックを外す前）に、そのタブへ「送付後の外し」を頼み、
   *   最大330秒まで待つ（リセットのあと10秒以上の間を含む。非致命・失敗は握りつぶしてログ）。次客開始時のきれい確認（page-script の _cleanStartGate）は安全網として残る。
   *   ・ITANDI には入れない（リアプロの連続のみ）／送付が途中のまま切り上げた回（送付進捗あり）は触らない
   *   ・最後のお客さん（_axlxLastCustomerId）は待たずに戻す（ページを汚れたまま残さないが、完了を待たせない）
   *   ・chrome.storage.local の axlx_post_send_clear_off が true なら実行しない（切り替えフラグ）
   */
  var _psRes = null;
  var _psIsLast = false;
  if (_siteKey === "realnetpro") {
    try {
      if (!(batchDone && batchDone.timedOut && batchDone.sawProgress)) {
        _psIsLast = !!(self._axlxLastCustomerId && String(self._axlxLastCustomerId) === String(customerId));
        // ★ 2.8.284: リセット（最大約2分）＋保険（20秒＋60〜90秒＋押し直し）を入れるため上限を 140→330秒に（従来の外しは2.8.328で廃止）
        if (_manualBulkAlive && !_psIsLast) _bulkPhaseSet("post_send_clear", 330000, { cid: String(customerId) });
        _quietSet("reset", 330000, { cid: String(customerId), runId: _runId });
        var _psP = _postSendClearOrReset(customerId, _runId);
        if (_psIsLast) {
          // ★ 2.8.336: 最終客の裏リセットが終わったら「いま＝条件を読み直す待ち」を一括完了へ（次客なしなのにAPI待ちのまま経過が伸びる型）
          _psP.catch(function () { return null; }).then(function (rr) {
            try { _stampLastPsReset(customerId, rr); } catch (_) {}
            try { _quietClear("reset", "last_customer_done"); } catch (_) {}
            try { _bulkWaitShow("reset_done_gap", 0); } catch (_) {}
            try { _bulkWaitShow("bulk_done", 0); } catch (_) {}
            try {
              if (_runId) {
                _auditStep(
                  _runId,
                  "last_customer_reset_done",
                  (rr && rr.ok ? "最終客リセット空確認OK→一括完了" : "最終客リセット終了→一括完了") + " " + String((rr && (rr.why || rr.skipped)) || "").slice(0, 40),
                );
              }
            } catch (_) {}
          });
          _psRes = { skipped: "last_customer_async" };
        } else {
          _psRes = await _psP;
          if (_psRes && _psRes.stop) { _batchShouldStop = true; _resetStopNotify(customerName, _site, !!_psRes.hiddenStuck); }
          // ★ 2.8.307 リセットが成功したか（一括ループが「資料を見る間」を省く判断に使う・reset_success_skips_look）
          try { _stampLastPsReset(customerId, _psRes); } catch (_) {}
          // リセット→待機→空の確認が済んだ＝ここから次の客までの間（別の持ち主のまま残る reset は次の回が引き継いで待つ）
          if (_manualBulkAlive) _quietSet("gap", 180000, { cid: String(customerId), runId: _runId });
          else _quietClear("reset", "single_done");
        }
      } else {
        try {
          if (_runId) _auditStep(_runId, "post_send_clear", "見送り=送付進捗ありtimeout（ロック維持）");
        } catch (_) {}
        _psRes = { skipped: "send_timeout_hold" };
      }
    } catch (_) { /* 次客を止めない */ _psRes = { ok: false, why: "post_send_exception" }; }
  }
  try {
    if (_runId) {
      /** ★ 2.8.204: 連続客細原子を1つずつ残す（統括・F62が弱い所を名指しできるように） */
      /** ★ 2.8.214: 外し未完了なのに「stamp済」「渡してよい」と偽らない */
      /** ★ 2.8.223: skipped（last_async/no_tab/off/fill_running等）を外しOKと偽らない。未完了なら次客で強制外す */
      var _psOk = true;
      if (_siteKey === "realnetpro") {
        if (!_psRes) _psOk = false;
        else if (_psRes.skipped) _psOk = false;
        else if (_psRes.ok === false || (_psRes.left != null && Number(_psRes.left) > 0)) _psOk = false;
        else if (_psRes.why && String(_psRes.why).indexOf("ledger_place") >= 0) _psOk = false;
      }
      _auditStep(_runId, "handoff_atom_send", "送付prop=" + _propCount);
      _auditStep(
        _runId,
        "handoff_atom_post_send",
        _psOk
          ? "送付後外しOK"
          : ("送付後外し未完了 left=" + (_psRes && _psRes.left != null ? _psRes.left : "?") + " " + String((_psRes && (_psRes.why || _psRes.skipped)) || "").slice(0, 40)),
      );
      var _needT2Early = false;
      try {
        if (_manualBulkAlive) {
          try { await _rememberLastSearch(customerId, customerName, conditions, _out && _out.countUnknown ? null : _propCount, _runId); } catch (_) {}
          var _sentEarly = (_out && _out.countUnknown) ? null : _propCount;
          var _planEarly = await _publishHandoffNextGrasp(customerId, _runId, _sentEarly);
          _needT2Early = !!(_planEarly && _planEarly.needTier2 && Number(_planEarly.tierRank) !== 2);
        }
      } catch (_) { _needT2Early = false; }
      _auditStep(_runId, "handoff_atom_ready", _needT2Early
        ? (_psOk ? "第2希望へ渡してよい" : "第2希望へ渡す（外し残りは次の入れ開始時に再外し）")
        : (_psOk ? "次客へ渡してよい" : "次客へ渡す（外し残りは次客開始時に再外し）"));
      _auditStep(
        _runId,
        "handoff_loop",
        (_psOk ? "送付後外しまで完了" : "送付後外しギャップあり") + " prop=" + _propCount + (_needT2Early ? "→第2希望" : "→次客へ"),
      );
      _auditStep(_runId, "series_done", _needT2Early
        ? (_psOk ? "一連完了→第2希望へ渡してよい" : "一連完了→第2希望（外しギャップあり）")
        : (_psOk ? "一連完了→次客へ渡してよい" : "一連完了→次客（外しギャップあり）"));
      /**
       * ★ 2.8.222: ループ完了→次客を明示把握（いま誰が終わった／次は誰／次の動き=外す）
       * ★ 2.8.223: 外し未完了なら「次=外す」を明示＋ページに強制外しを渡す（把握と実行を揃える）
       */
      try {
        var _lm = loopMeta && typeof loopMeta === "object" ? loopMeta : null;
        var _curNm = String(customerName || (_lm && _lm.currentName) || "").slice(0, 20);
        var _nxtNm = String((_lm && _lm.nextName) || "").slice(0, 20);
        var _idx = _lm && _lm.index != null ? Number(_lm.index) : 0;
        var _tot = _lm && _lm.total != null ? Number(_lm.total) : 0;
        var _pos = _idx > 0 && _tot > 0 ? "（" + _idx + "/" + _tot + "）" : "";
        var _needT2Handoff = !!_needT2Early;
        var _adv = _needT2Handoff
          ? ("客完了→第2希望" + _pos + " いま=" + (_curNm || "-") + " 第2希望の次=" + (_nxtNm || "（末）"))
          : (_nxtNm
            ? ("客完了→次へ" + _pos + " いま=" + (_curNm || "-") + " 次=" + _nxtNm)
            : ("客完了・一括末" + _pos + " いま=" + (_curNm || "-")));
        _auditStep(_runId, "loop_advance", _adv.slice(0, 120));
        _auditStep(
          _runId,
          "loop_who_grasp",
          _needT2Handoff
            ? ("いま客=" + (_curNm || String(customerId || "-").slice(0, 8)) + " つぎ=第2希望 第2希望の次=" + (_nxtNm || "（末）"))
            : ("いま客=" + (_curNm || String(customerId || "-").slice(0, 8)) + " 次客=" + (_nxtNm || "（末）")),
        );
        _auditStep(
          _runId,
          "next_customer_grasp",
          _needT2Handoff
            ? ("いま=" + (_curNm || "-") + " つぎ=第2希望 第2希望の次=" + (_nxtNm || "（末）") + " series_done")
            : ("いま=" + (_curNm || "-") + " 次客=" + (_nxtNm || "（末）") + " series_done"),
        );
        var _resetCleared = !!(_psRes && _psRes.reset === true && _psRes.ok === true && Number(_psRes.left) === 0);
        // ★ 2.8.336: 最終客は非同期リセット（skipped）でも「次の客のAPI」と言わない（一括完了が正）
        var _moveName = !_nxtNm
          ? "一括完了"
          : (_resetCleared ? "リセットで空を確認済み→次客の条件を入れる" : "リセットで空にして次のお客さんへ");
        if (_needT2Handoff) _moveName = _resetCleared ? "リセットで空を確認済み→第2希望の条件を入れる" : "リセットで空にして第2希望へ";
        _auditStep(
          _runId,
          "next_move_grasp",
          "次の動き=" + _moveName + (_psOk ? " 送付後外し済" : (_nxtNm ? " 送付後未完→次客で外す" : " 最終客・裏でリセット")) + " series_done",
        );
        /**
         * ★ 2.8.352: 送付後外し完了→次客を「いま」へ昇格し API読み直しと出す（ループの publish_pre まで古い done_gap が残る穴）
         */
        if (_manualBulkAlive && _needT2Handoff && _psOk && _tot > 0) {
          try {
            await _publishHandoffNextGrasp(customerId, _runId, _propCount);
          } catch (_) {}
        } else if (_manualBulkAlive && _nxtNm && _psOk && _tot > 0) {
          try {
            var _nextIdx = _idx > 0 ? _idx + 1 : 1;
            var _gPrev = null;
            try {
              var _stPrev = await chrome.storage.session.get("axlx_bulk_grasp");
              _gPrev = _stPrev && _stPrev.axlx_bulk_grasp;
            } catch (_) { _gPrev = null; }
            var _namesPrev = (_gPrev && Array.isArray(_gPrev.names) && _gPrev.names.length) ? _gPrev.names : [];
            var _nextNext = (_namesPrev[_nextIdx] || "").slice(0, 20);
            var _dirtyHandoff = false;
            // ★ 2.8.394 竹内さん「リセット押したら把握して、次はもう次のお客さんのAPIを入れる」:
            //   この客のリセットが押して空を確認済み（_resetCleared）ならページは確実に空。
            //   URL／フォームで「結果が残る」と再判定せず、押した把握（イベントの印）を正本にして次客を「条件をAPIから読み直している最中」へ直結する。
            //   （旧はリセット済みでも再判定し、次客の把握を「リセットを押す最中」に戻して再リセットに見せていた＝連携が弱い正体）
            if (!_resetCleared) {
              try { _dirtyHandoff = await _realproResultsStillOnPage(); } catch (_) { _dirtyHandoff = false; }
            }
            if (_dirtyHandoff) {
              await _publishBulkGrasp({
                total: _tot,
                index: _nextIdx,
                currentName: _nxtNm,
                currentId: (_gPrev && _gPrev.nextId) || "",
                nextName: _nextNext,
                nextId: "",
                names: _namesPrev,
                currentAction: "リセットを押す最中",
                nextMove: "空を確かめてから条件をAPIから読み直して入れる",
                waitingFor: "リセット",
                lastDone: _curNm || "",
              });
              _auditStep(_runId, "next_customer_reset_grasp", ("次客=" + _nxtNm + " 結果ページ残り→いま=リセット").slice(0, 80));
            } else {
            await _publishBulkGrasp({
              total: _tot,
              index: _nextIdx,
              currentName: _nxtNm,
              currentId: (_gPrev && _gPrev.nextId) || "",
              nextName: _nextNext,
              nextId: "",
              names: _namesPrev,
              currentAction: "条件をAPIから読み直している最中",
              nextMove: "条件を1つずつ入れる",
              waitingFor: "API読み直し",
              lastDone: _curNm || "",
            });
            try { _bulkWaitShow("api_reload", 25000); } catch (_) {}
            _auditStep(_runId, "next_customer_api_grasp", ("次客=" + _nxtNm + " いま=API読み直し").slice(0, 80));
            }
          } catch (_) {}
        }
        if (!_psOk) {
          _auditStep(
            _runId,
            "post_send_clear_gap",
            "送付後外し未完→次客開始で強制外す " + String((_psRes && (_psRes.skipped || _psRes.why)) || "gap").slice(0, 50),
          );
          try {
            await chrome.storage.local.set({
              axlx_force_clear_next: {
                at: Date.now(),
                why: String((_psRes && (_psRes.skipped || _psRes.why)) || "post_send_gap").slice(0, 60),
                fromCid: String(customerId || ""),
              },
            });
          } catch (_) {}
          try {
            var _gapTabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*"] });
            var _gapTab = (_gapTabs || []).filter(function (t) { return t && t.id && t.active; })[0] || (_gapTabs || [])[0];
            if (_gapTab && _gapTab.id) {
              // ★ 2.8.265: タブが固まっていると executeScript が返らず次客へ進めなかった → 10秒で先へ
              await _withTimeout(chrome.scripting.executeScript({
                target: { tabId: _gapTab.id },
                world: "MAIN",
                func: function () {
                  try { window.__axlxForceClearAllPlace = true; } catch (_) {}
                  try { window.__axlxPostSendClearGap = true; } catch (_) {}
                },
              }), 10000, "force_clear_gap_flag");
            }
          } catch (_) {}
        }
      } catch (_) {}
    }
  } catch (_) {}
  // ★ 次客へ移る前に一連ロックを外す。送付進捗ありの batch_timeout は batch-customer-done まで維持
  try {
    var _holdSend = !!(batchDone && batchDone.timedOut && batchDone.sawProgress);
    if (_holdSend) {
      console.warn("[scrapeAndCompare] 送付進捗あり batch_timeout → pipeline 維持（合図待ち）customer=" + customerId);
    } else {
      if (_manualBulkAlive) _bulkPhaseSet("release_lock", 30000, { cid: String(customerId) });
      await _withTimeout(_releasePipelineLock(batchDone && batchDone.timedOut ? "batch_timeout" : "scrape_done", customerId), 15000, "release_lock");
    }
  } catch (_) {}
  // ★ 2.8.372: この検索が終わった内容を枠の「直前の検索」へ残す
  try { await _rememberLastSearch(customerId, customerName, conditions, _out && _out.countUnknown ? null : _propCount, _runId); } catch (_) {}
  try {
    var _rankScrape = conditions && Number(conditions.tierRank) === 2 ? 2 : 1;
    if (_rankScrape !== 2) {
      try {
        var _tpScrape = await _tierProgressOf(customerId);
        if (_tpScrape && (Number(_tpScrape.rank) === 2 || Number(_tpScrape.doneRank) === 2)) _rankScrape = 2;
      } catch (_) {}
    }
    _stampLastSearchDone(customerId, (_out && _out.countUnknown && !(Number(_propCount) > 0)) ? null : _propCount, _rankScrape);
  } catch (_) {}
  return _propCount;
}

/**
 * 2026-09-30 v2.5.42 ITANDI の「条件が効いていない形」を1回だけ入れ直す（_runBatchSearch の ITANDI の回から）。
 *   ・1回目の読み戻し（入れようとした値が欄に入ったか）を先に控える（入れ直すと上書きされる）＝原因の分け方（拡張側か ITANDI 側か）の材料
 *   ・人が結果を見直して条件の画面に戻る間（9〜22秒・itandi-guard.js retryGapMs）→ いつもと同じ入力の流れ（popup・人の間）でもう一度
 *   ・直らなければこのお客様の ITANDI は見送り（資料は開いていない）＋★物件出し★に1行（pickup_group_id）
 *   連続の再試行はしない（1回だけ・サイトへのアクセスを増やしすぎない）
 */
function _compactFill(f) {
  if (!f || typeof f !== "object") return null;
  var names = function (a) { return Array.isArray(a) ? a.slice(0, 10).map(function (x) { return x && x.name ? String(x.name).slice(0, 30) : String(x).slice(0, 30); }) : []; };
  return {
    search_clicked: f.search_clicked != null ? !!f.search_clicked : null,
    form: f.form || null,
    click_fails: Array.isArray(f.click_fails) ? f.click_fails.slice(0, 5).map(function (c) { return { what: c && c.what ? String(c.what).slice(0, 40) : null, text: c && c.text ? String(c.text).slice(0, 40) : null }; }) : [],
    stations_missing: names(f.stations_missing), lines_missing: names(f.lines_missing),
    reset_fail: f.reset_fail ? String(f.reset_fail).slice(0, 120) : null,
    // v2.5.46 前の条件を外した結果（外した欄・残った欄の名前だけ）
    reset: f.reset ? { cleared: Array.isArray(f.reset.cleared) ? f.reset.cleared.slice(0, 12) : [], leftover: Array.isArray(f.reset.leftover) ? f.reset.leftover.slice(0, 12) : [] } : null,
    update_days: f.update_days && f.update_days.status ? { status: f.update_days.status } : null,
    area_path: f.area_path || null, fallback: f.fallback || null,
  };
}
async function _itandiGuardRetry(o) {
  var G = self.AxlxItandiGuard;
  var cid = String(o.customer.id);
  var name = o.customer.customer_name || null;
  var runId = o.audit ? o.audit.runId : null;
  var run = runId && _auditTracker ? _auditTracker.get(runId) : null;
  var firstFill = _compactFill(run && run.filled);
  var gap = G ? G.retryGapMs() : 15000;
  var why = G ? G.reasonsJa(o.first.reasons) : String(o.first.reasons || "");
  console.warn("[batch] ITANDI の検索に条件が効いていない形（" + why + "）→ " + Math.round(gap / 1000) + "秒おいて1回だけ入れ直す customer=" + cid);
  _auditStep(runId, "itandi_guard_retry", why + " → " + Math.round(gap / 1000) + "秒おいて入れ直す");
  _watchSet({ waitingFor: "ITANDI の条件の入れ直しまでの間（" + Math.round(gap / 1000) + "秒）" }, "itandi");
  await new Promise(function (r) { setTimeout(r, gap); });
  if (_batchShouldStop) throw new Error("__BATCH_STOPPED__");
  if (_itandiGuardCtx && String(_itandiGuardCtx.customerId) === cid) _itandiGuardCtx.attempt = 1;
  var fillDoneP2 = _createFillDoneWaiter("itandi", cid, _fillDoneTimeoutMs("itandi"));
  var conds2 = await _batchAutofill(o.customer, "itandi", o.isWide, o.payload, o.audit);
  var n = await _scrapeAndSendRealpro(fillDoneP2, cid, name, conds2 || _buildBatchConditions(o.customer, o.isWide, o.payload), "itandi", !!o.suppressZero, runId);
  var second = _scrapeOutcomeFor("itandi").guard;
  var fixed = !(second && second.suspect);
  var rec = {
    suspect: true, reasons: o.first.reasons || [],
    first: { reasons: o.first.reasons || [], judged: o.first.judged, outside: o.first.outside, count: o.first.count, count_text: o.first.count_text || null, samples: (o.first.samples || []).slice(0, 5) },
    first_fill: firstFill,
    retry: { tried: true, fixed: fixed, reasons: second ? (second.reasons || []) : [], judged: second ? second.judged : null, outside: second ? second.outside : null, count: second ? second.count : null, gap_ms: gap },
  };
  try { if (runId && _auditTracker) _auditTracker.attachResult(runId, { guard: rec, guard_stopped: !fixed }); } catch (_) {}
  if (fixed) {
    console.log("[batch] ITANDI: 入れ直したら条件が効いた → そのまま続けた（" + (n || 0) + "件）customer=" + cid);
    _auditStep(runId, "itandi_guard_fixed", "入れ直しで直った");
  } else {
    _scrapeOutcomeFor("itandi").guardSkipped = true;
    _auditStep(runId, "itandi_guard_skip", "入れ直しても直らない → このお客様の ITANDI は見送り");
    var text = G ? G.skipNotice(name, (second && second.reasons && second.reasons.length) ? second.reasons : o.first.reasons) : null;
    if (text) {
      fetch(SUMORA_BATCH_API + "/api/notify-group", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text, group_key: "pickup_group_id" })
      }).catch(function () {});
    }
  }
  return n;
}

/**
 * ★ 2.8.278 竹内さん「外せていなければやり直す」（リアプロの一括・1客につき1回だけ）
 *   結果ページの見出し（効いている条件の文字・棟戸数）が、検索を押した時の希望と違った回
 *   （前の客の駅・家賃・徒歩などが残ったまま検索された疑い・bulk-dl.js が資料を取らずに止めた）。
 *   ・場所（駅・区）を全部強制で外す旗（__axlxForceClearAllPlace）を立てる
 *   ・人が結果を見直す間（9〜22秒）をおいて、いつもと同じ入力の流れでもう一度入れる
 *   ・直ればそのまま続ける／直らなければ**物件は送らず**この客を飛ばし、★物件出し★に1行
 *   連続の再試行はしない（1回だけ・サイトへのアクセスを増やしすぎない）
 */
async function _resultMismatchRedo(o) {
  var cid = String(o.customer.id);
  var name = o.customer.customer_name || null;
  var runId = o.audit ? o.audit.runId : null;
  var first = o.first || {};
  var gap = 9000 + Math.floor(Math.random() * 13000);
  console.warn("[batch] リアプロの結果が希望と違う（" + (first.why || "") + "）→ 前の条件を外して " + Math.round(gap / 1000) + "秒おいて1回だけ入れ直す customer=" + cid);
  try { if (runId) _auditStep(runId, "result_mismatch_retry", String(first.why || "").slice(0, 60) + " → 場所を全部外して " + Math.round(gap / 1000) + "秒おいて入れ直す"); } catch (_) {}
  try {
    var _rmTabs = await chrome.tabs.query({ url: ["https://www.realnetpro.com/*", "https://realnetpro.com/*"] });
    var _rmTab = (_rmTabs || []).filter(function (t) { return t && t.id && t.active; })[0] || (_rmTabs || [])[0];
    if (_rmTab && _rmTab.id) {
      await _withTimeout(chrome.scripting.executeScript({
        target: { tabId: _rmTab.id },
        world: "MAIN",
        func: function () {
          try { window.__axlxForceClearAllPlace = true; } catch (_) {}
          try { window.__axlxForceClearStations = true; } catch (_) {}
          try { window.__axlxForceClearWards = true; } catch (_) {}
        },
      }), 10000, "result_mismatch_force_clear");
    }
  } catch (_) {}
  _bulkPhaseSet("gap", gap, { cid: cid });
  _quietSet("gap", gap + 30000, { cid: cid, runId: runId });
  await new Promise(function (r) { setTimeout(r, gap); });
  if (_batchShouldStop) throw new Error("__BATCH_STOPPED__");
  await _waitAfterHumanReset(runId);
  if (_batchShouldStop) throw new Error("__BATCH_STOPPED__");
  var fillDoneP2 = _createFillDoneWaiter("realnetpro", cid, _fillDoneTimeoutMs("realnetpro"));
  _bulkPhaseSet("autofill", 300000, { runId: runId });
  _quietSet("refill", 300000, { cid: cid, runId: runId });
  var conds2 = await _batchAutofill(o.customer, "realnetpro", o.isWide, o.payload, o.audit);
  var n = await _scrapeAndSendRealpro(fillDoneP2, cid, name, conds2 || _buildBatchConditions(o.customer, o.isWide, o.payload), "リアプロ", false, runId, o.loopMeta);
  var second = (_lastResultMismatch && _lastResultMismatch.cid === cid) ? _lastResultMismatch : null;
  if (!second) {
    try { if (runId) _auditStep(runId, "result_mismatch_fixed", "入れ直しで直った（結果の見出しが希望と合った）"); } catch (_) {}
    console.log("[batch] 入れ直したら結果が希望と合った → そのまま続けた customer=" + cid);
    return n;
  }
  try { if (runId) _auditStep(runId, "result_mismatch_skip", "入れ直しても直らない → 物件は送らずこの客を飛ばす: " + String(second.why || "").slice(0, 60)); } catch (_) {}
  if (name) {
    fetch(SUMORA_BATCH_API + "/api/notify-group", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "⚠【検索できなかった】" + name + "さんのリアプロ検索は、前のお客さんの条件が外れず結果が希望と違うため物件を送っていません（" + String(second.why || "").slice(0, 50) + "）", group_key: "pickup_group_id" })
    }).catch(function () {});
  }
  return n;
}

// ── 2026-09-30 v2.5.43 リアプロと ITANDI を同時に動かす（parallel-sites.js）─────────────────────
// 竹内「拡張ツールはリアプロと ITANDI を開いているので、同時に動かす形でも大丈夫ならそれで行う」
//   v2.5.42 が順にした理由（背面のタブは Chrome がタイマーを間引く・見張りと待ち手が1本）を、判定と本ごとの見張り・待ち手で外した。
//   判定を満たさない PC・お客様は v2.5.42 の順のまま（理由はログと点検の段 lane_mode）

// そのタブの見え方と1秒のタイマーの遅れを content script（snapshot-core.js の受け口 axlx-lane-probe）に聞く。答えが無ければ ok:false
async function _laneProbe(tabId) {
  var P = self.AxlxParallelSites;
  if (tabId == null || !P) return { ok: false, error: "no_tab" };
  try {
    return await Promise.race([
      chrome.tabs.sendMessage(tabId, { type: "axlx-lane-probe" }, { frameId: 0 }),
      new Promise(function (r) { setTimeout(function () { r({ ok: false, error: "no_answer" }); }, P.PROBE_WAIT_MS); }),
    ]) || { ok: false, error: "empty" };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
}

// このお客様のサイトを同時に動かしてよいか（タブ・窓の形を先に見て、満たす時だけ実測する＝満たさない時はタブに何も送らない）
async function _decideLanes(sites) {
  var P = self.AxlxParallelSites;
  var list = Array.isArray(sites) ? sites : [];
  if (!P) return { parallel: false, reason: list.indexOf("itandi") >= 0 && list.indexOf("realnetpro") >= 0 ? "no_module" : "single_site", lanes: [] };
  try {
    var flagSt = await chrome.storage.local.get(P.STORAGE_FLAG);
    var flag = flagSt ? flagSt[P.STORAGE_FLAG] : undefined;
    var tabs = await chrome.tabs.query({});
    var wins = [];
    try { wins = await chrome.windows.getAll({}); } catch (_) { wins = []; }
    var okProbe = { ok: true, visibilityState: "visible", lagMs: 0 };
    var pre = P.decideParallel({ sites: list, tabs: tabs, windows: wins, probes: { realnetpro: okProbe, itandi: okProbe }, flag: flag });
    if (!pre.parallel) return pre;
    var probes = {};
    var got = await Promise.all([_laneProbe(pre.tabs.realnetpro), _laneProbe(pre.tabs.itandi)]);
    probes.realnetpro = got[0]; probes.itandi = got[1];
    var d = P.decideParallel({ sites: list, tabs: tabs, windows: wins, probes: probes, flag: flag });
    d.probes = { realnetpro: got[0], itandi: got[1] };
    return d;
  } catch (e) {
    return { parallel: false, reason: "probe_failed", lanes: [], error: String((e && e.message) || e).slice(0, 120) };
  }
}

/**
 * 1人のお客様のリアプロと ITANDI を2本で走らせ、両方が終わる（時間切れ・見送りも）のを待つ。
 *   ・リアプロを先に始め、ITANDI は laneStartOffsetMs（3〜15秒）ずらす（ずらす間も止める要求を見る）
 *   ・各本は自分の見張り（_startPassGuard lane・リアプロ20分・ITANDI 25分）で閉じる。合流の上限（joinBudgetMs）はその保険
 *   ・合流の上限を過ぎた本は、待ちを解いて（fill-done は end・送信の終わりは stopped）置き去りにする＝遅れて動いても知らせ・件数を書かない
 * @returns {{ cancelled: boolean, errors: string[], timedOut: boolean, pending: string[] }}
 */
async function _runLanesParallel(customer, runLane, laneNote) {
  var P = self.AxlxParallelSites, SC = self.AxlxSnapshotCore;
  var cid = String(customer.id);
  var offset = P.laneStartOffsetMs();
  var passes = customer.area_mode === "both" ? 2 : 1;
  var budget = P.joinBudgetMs(["realnetpro", "itandi"], function (s) { return SC ? SC.passDeadlineMs(s) : 20 * 60 * 1000; }, passes, offset);
  console.log("[batch] 同時: リアプロを始め、ITANDI は " + offset + "ms 後に始める（両方が終わるまで最長 " + Math.round(budget / 60000) + "分）customer=" + cid);
  var t0 = Date.now();
  var pRp = runLane(customer, "realnetpro", true, laneNote);
  var pIt = (async function () {
    var until = Date.now() + offset;
    while (Date.now() < until) {
      if (_batchShouldStop) return { cancelled: true };
      await new Promise(function (r) { setTimeout(r, Math.min(500, Math.max(0, until - Date.now()))); });
    }
    if (_batchShouldStop) return { cancelled: true };
    return runLane(customer, "itandi", true, laneNote);
  })();
  var joined = await P.joinLanes([{ site: "realnetpro", promise: pRp }, { site: "itandi", promise: pIt }], budget);
  var out = { cancelled: false, errors: [], timedOut: !!joined.timedOut, pending: joined.pending || [] };
  ["realnetpro", "itandi"].forEach(function (s) {
    var r = joined.results[s];
    if (!r) return;
    if (r.ok && r.value && r.value.cancelled) out.cancelled = true;
    if (!r.ok) {
      // 本の中の失敗は1パスずつ拾っている（ここに来るのは想定外の失敗だけ）。もう片方は止めない
      var msg = (r.error && r.error.message) || String(r.error);
      if (msg === "__BATCH_STOPPED__") out.cancelled = true;
      else { console.error("[batch] 同時の本（" + s + "）が想定外の失敗:", r.error); out.errors.push(cid + "/" + s + "/lane: " + msg); }
    }
  });
  if (joined.timedOut) {
    var why = "両方が終わるのを待つ上限（" + Math.round(budget / 60000) + "分）を過ぎた: " + (customer.customer_name || cid) + "さん・待っていた本=" + out.pending.join("・");
    console.error("[batch-watch] " + why + " → 置き去りにして次のお客様へ");
    _snapOnEvent("pass_deadline", why);
    out.pending.forEach(function (s) {
      try { _endFillDoneWaiter(s, cid, "合流の時間切れ"); } catch (_) {}
      try { _abandonBatchCustomerDoneWaiter(cid, s); } catch (_) {}
      out.errors.push(cid + "/" + s + "/lane: " + why);
    });
  }
  console.log("[batch] 同時: " + (customer.customer_name || cid) + "さんのリアプロ・ITANDI が終わった（" + Math.round((Date.now() - t0) / 1000) + "秒"
    + (joined.results.realnetpro ? "・リアプロ " + Math.round(joined.results.realnetpro.ms / 1000) + "秒" : "")
    + (joined.results.itandi ? "・ITANDI " + Math.round(joined.results.itandi.ms / 1000) + "秒" : "") + "）");
  return out;
}

// ===== END: 自動化バッチ検索 =====

// ===== 会話画面の「🔍 物件検索」→ このお客様を拡張の一番上へ（v2.5.86・2026-10-06 竹内）=====
// 竹内「ここ（会話の上の状態の帯）広げたところに物件検索ボタンを出す。そうすると拡張ツール繰り上げられるようにする」
//   「スマホで押しても連携して拡張ツールのお客さんの一番上に繰り上がるようにする」
// 印そのものはサーバー（property_search_focus）に残る＝スマホで押しても、どの PC の拡張でも一番上に出る（search-focus.js・popup の一覧）。
// ここは「同じ PC の Chrome で押した時」の近道だけ:
//   axlx-search-focus       … 手元の印（axlx_search_focus_open）を置く＝開いている popup／横のパネルが一番上に出す。
//                              リアプロ／ITANDI のタブがあれば一番最近見ていたタブを前に出し、下のバー（underbar）を広げてそのお客様を開く。
//                              検索は押さない（案内モード＝人が ▶案内 を押す・自動の検索は止めている）。一括の回（batchRunning）の最中はタブを動かさない
//   axlx-search-focus-panel … リアプロ／ITANDI のタブが無い時、押したタブの横に拡張のパネル（side panel）を開く。
//                              Chrome は「人の操作の直後」でないと開かせない → ここでは await より前に sidePanel.open を呼ぶ（断られたら理由を返す）
var SEARCH_FOCUS_TAB_URLS = ["https://www.realnetpro.com/*", "https://realnetpro.com/*", "https://itandibb.com/*"];
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || (msg.type !== "axlx-search-focus" && msg.type !== "axlx-search-focus-panel")) return false;
  if (!msg.customerId) { sendResponse({ ok: false, reason: "no-customer" }); return false; }

  if (msg.type === "axlx-search-focus-panel") {
    var tabId = sender && sender.tab && sender.tab.id;
    if (!chrome.sidePanel || !chrome.sidePanel.open || tabId == null) { sendResponse({ ok: false, reason: "no-side-panel" }); return false; }
    try {
      chrome.sidePanel.open({ tabId: tabId }).then(
        function () { sendResponse({ ok: true, via: "panel" }); },
        function (e) { sendResponse({ ok: false, reason: "panel-refused", error: String((e && e.message) || e).slice(0, 160) }); }
      );
    } catch (e) {
      sendResponse({ ok: false, reason: "panel-refused", error: String((e && e.message) || e).slice(0, 160) });
      return false;
    }
    return true;
  }

  (async function () {
    var nowIso = new Date().toISOString();
    var item = { customerId: String(msg.customerId), customerName: msg.customerName || "", at: msg.at || nowIso, ts: Date.now() };
    try { await chrome.storage.local.set({ axlx_search_focus_open: item }); } catch (_) {}
    try {
      var st = await chrome.storage.local.get("batchRunning");
      var lock = st && st.batchRunning;
      var lockAt = (lock && typeof lock === "object") ? lock.startedAt : 0;
      if (lock && lockAt && Date.now() - lockAt < BATCH_LOCK_TTL_MS) {
        sendResponse({ ok: true, via: "none", reason: "batch-running" });
        return;
      }
      var tabs = await chrome.tabs.query({ url: SEARCH_FOCUS_TAB_URLS });
      if (!tabs || !tabs.length) { sendResponse({ ok: true, via: "none", reason: "no-site-tab" }); return; }
      tabs.sort(function (a, b) { return (b.lastAccessed || 0) - (a.lastAccessed || 0); });
      var t = tabs[0];
      var site = /itandibb\.com/.test(t.url || "") ? "itandi" : "realpro";
      await chrome.tabs.update(t.id, { active: true });
      try { await chrome.windows.update(t.windowId, { focused: true }); } catch (_) {}
      chrome.tabs.sendMessage(t.id, { type: "axlx-search-focus-open", customerId: item.customerId, customerName: item.customerName, at: item.at }, function (r) {
        void chrome.runtime.lastError;
        sendResponse({ ok: true, via: "tab", site: site, opened: !!(r && r.ok), reason: (r && r.reason) || null });
      });
    } catch (e) {
      sendResponse({ ok: false, reason: "error", error: String((e && e.message) || e).slice(0, 160) });
    }
  })();
  return true;
});
