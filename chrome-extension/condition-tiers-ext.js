/**
 * 条件の段（condition_tiers）— 拡張側の純関数。
 * 2026-12-05: サーバーが desired_area に駅名を書き、condition_tiers に第一／第二の間取り・広さを返す。
 * 拡張は「行きやすい」等を読まず、段がある時だけ間取り・広さを差し替えて検索し直す。
 */
(function (g) {
  "use strict";

  function tiersOf(customer) {
    var ct = customer && customer.condition_tiers;
    if (!ct || typeof ct !== "object") return null;
    var tiers = Array.isArray(ct.tiers) ? ct.tiers : null;
    if (!tiers || !tiers.length) return null;
    return { tiers: tiers, retry: ct.retry && typeof ct.retry === "object" ? ct.retry : null };
  }

  function tierByRank(tiers, rank) {
    var want = Number(rank) || 1;
    for (var i = 0; i < tiers.length; i++) {
      if (Number(tiers[i] && tiers[i].rank) === want) return tiers[i];
    }
    return want === 1 ? tiers[0] : null;
  }

  function hasRank2(tiers) {
    return !!tierByRank(tiers, 2);
  }

  function minResultsOf(pack) {
    var n = pack && pack.retry && pack.retry.minResults;
    n = Number(n);
    return Number.isFinite(n) && n > 0 ? n : 5;
  }

  function labelOf(rank) {
    return Number(rank) === 2 ? "第2希望" : "第1希望";
  }

  function passOf(pack, rank) {
    if (!pack || !hasRank2(pack.tiers)) return null;
    return Number(rank) === 2 ? "tier2" : "tier1";
  }

  /**
   * お客様の写しに、指定 rank の間取り・広さだけを載せる（家賃・エリアは触らない）。
   * 欄が無い／段が無い時は元のお客様をそのまま返す。
   */
  function apply(customer, rank) {
    var pack = tiersOf(customer);
    if (!pack) {
      return { customer: customer, pass: null, label: null, minResults: null, hasRetry: false, rank: 1 };
    }
    var t = tierByRank(pack.tiers, rank);
    if (!t) {
      return { customer: customer, pass: null, label: null, minResults: minResultsOf(pack), hasRetry: hasRank2(pack.tiers), rank: Number(rank) || 1 };
    }
    var next = Object.assign({}, customer);
    if (Array.isArray(t.floor_plans) && t.floor_plans.length) {
      next.floor_plan = t.floor_plans.map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(",");
    }
    if (t.floor_area_min != null && Number(t.floor_area_min) > 0) {
      next.floor_area_min = Number(t.floor_area_min);
    }
    // 帖の下限は広さの一部。欄が無い時だけ other_requests に足す（家賃・エリアは変えない）
    if (t.room_jo_min != null && Number(t.room_jo_min) > 0) {
      var jo = "洋室" + Number(t.room_jo_min) + "帖以上";
      var or = next.other_requests;
      if (Array.isArray(or)) {
        if (or.indexOf(jo) < 0) next.other_requests = or.concat([jo]);
      } else {
        var s = or == null ? "" : String(or);
        if (s.indexOf(jo) < 0) next.other_requests = s ? (s + "・" + jo) : jo;
      }
    }
    var r = Number(rank) || 1;
    return {
      customer: next,
      pass: passOf(pack, r),
      label: hasRank2(pack.tiers) ? labelOf(r) : null,
      minResults: minResultsOf(pack),
      hasRetry: hasRank2(pack.tiers),
      rank: r,
    };
  }

  /** 第1希望の結果件数が minResults 未満なら第2希望で検索し直す（件数不明の時はしない） */
  function shouldRetry(minResults, propertyCount, countUnknown) {
    if (countUnknown) return false;
    var min = Number(minResults);
    if (!(Number.isFinite(min) && min > 0)) min = 5;
    var n = propertyCount == null ? 0 : Number(propertyCount);
    if (!Number.isFinite(n) || n < 0) n = 0;
    return n < min;
  }

  var api = { tiersOf: tiersOf, apply: apply, shouldRetry: shouldRetry, labelOf: labelOf, passOf: passOf, minResultsOf: minResultsOf, hasRank2: hasRank2 };
  if (typeof g !== "undefined") g.AxlxConditionTiers = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
