/**
 * 条件の段（condition_tiers）— 拡張側の純関数。
 * 2026-12-05: サーバーが desired_area に駅名を書き、condition_tiers に第一／第二の間取り・広さを返す。
 * 2026-12-08: 段に area / rent_max があればエリア・家賃上限も差し替える（欄が無ければ触らない）。
 * 拡張は「行きやすい」等を読まず、段がある時だけ差し替えて検索し直す。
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

  /** area 欄から desired_area 文字列と wards を作る（無ければ null） */
  function areaPatchFromTier(area) {
    if (!area || typeof area !== "object") return null;
    var stations = Array.isArray(area.stations) ? area.stations.map(function (x) { return String(x || "").trim(); }).filter(Boolean) : [];
    var wards = Array.isArray(area.wards) ? area.wards.map(function (x) { return String(x || "").trim(); }).filter(Boolean) : [];
    var added = area.added && typeof area.added === "object" ? area.added : null;
    if (added) {
      (Array.isArray(added.stations) ? added.stations : []).forEach(function (x) {
        x = String(x || "").trim();
        if (x && stations.indexOf(x) < 0) stations.push(x);
      });
      (Array.isArray(added.wards) ? added.wards : []).forEach(function (x) {
        x = String(x || "").trim();
        if (x && wards.indexOf(x) < 0) wards.push(x);
      });
    }
    if (!stations.length && !wards.length) return null;
    var desired = stations.length ? stations.join("・") : wards.join("・");
    return {
      desired_area: desired,
      stations: stations,
      wards: wards,
      from: area.from || null,
      why: area.why || null,
      sites: area.sites || null,
    };
  }

  /**
   * お客様の写しに、指定 rank の間取り・広さ・（あれば）家賃上限・エリアを載せる。
   * 欄が無い／段が無い時は元のお客様をそのまま返す。
   */
  function apply(customer, rank) {
    var pack = tiersOf(customer);
    if (!pack) {
      return { customer: customer, pass: null, label: null, minResults: null, hasRetry: false, rank: 1, areaApplied: false, rentApplied: false };
    }
    var t = tierByRank(pack.tiers, rank);
    if (!t) {
      return { customer: customer, pass: null, label: null, minResults: minResultsOf(pack), hasRetry: hasRank2(pack.tiers), rank: Number(rank) || 1, areaApplied: false, rentApplied: false };
    }
    var next = Object.assign({}, customer);
    var areaApplied = false;
    var rentApplied = false;

    if (Array.isArray(t.floor_plans) && t.floor_plans.length) {
      next.floor_plan = t.floor_plans.map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(",");
    }
    if (t.floor_area_min != null && Number(t.floor_area_min) > 0) {
      var _sqm = Number(t.floor_area_min);
      // ★ 2.8.351: 読む側（page-script／itandi／_buildBatchConditions）は area_min。DB・段の欄名は floor_area_min
      next.floor_area_min = _sqm;
      next.area_min = _sqm;
    }
    // 帖の下限は広さの一部。欄が無い時だけ other_requests に足す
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

    // C: その段の rent_max が数の時だけ家賃上限を替える（null なら触らない）
    if (t.rent_max != null && Number(t.rent_max) > 0) {
      next.rent_max = Number(t.rent_max);
      rentApplied = true;
    }

    // B: 段に area があればその駅・区で探し直す（無ければエリアは触らない）
    var ap = areaPatchFromTier(t.area);
    if (ap) {
      next.desired_area = ap.desired_area;
      if (ap.stations.length) next.stations = ap.stations.slice();
      if (ap.wards.length) {
        next.areas = ap.wards.slice();
        if (!ap.stations.length) next.area_mode = "ward";
      } else if (ap.stations.length) {
        next.area_mode = "station";
      }
      // サイトごとの表があれば area_plan に載せて検索側がそのまま使う
      if (ap.sites && typeof ap.sites === "object") {
        next.area_plan = Object.assign({}, next.area_plan || {}, {
          mode: ap.stations.length ? "station" : "location",
          stations: (ap.stations || []).map(function (st) {
            var siteRow = (ap.sites.stations && ap.sites.stations[st]) || {};
            return {
              station: st,
              realpro_lines: siteRow.realpro_lines || (ap.sites.realpro_lines || []),
              itandi_lines: siteRow.itandi_lines || (ap.sites.itandi_lines || []),
              reins_line: siteRow.reins_line || null,
            };
          }),
          realpro_lines: ap.sites.realpro_lines || [],
          itandi_lines: ap.sites.itandi_lines || [],
          missing: ap.sites.missing || {},
          from_tier: ap.from || null,
        });
      } else if (ap.stations.length) {
        next.area_plan = Object.assign({}, next.area_plan || {}, {
          mode: "station",
          stations: ap.stations.map(function (st) { return { station: st, realpro_lines: [], itandi_lines: [], reins_line: null }; }),
          from_tier: ap.from || null,
        });
      }
      areaApplied = true;
    }

    var r = Number(rank) || 1;
    return {
      customer: next,
      pass: passOf(pack, r),
      label: hasRank2(pack.tiers) ? labelOf(r) : null,
      minResults: minResultsOf(pack),
      hasRetry: hasRank2(pack.tiers),
      rank: r,
      areaApplied: areaApplied,
      rentApplied: rentApplied,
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

  function _finiteCount(v) {
    if (v == null || v === "") return null;
    var n = Number(v);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.floor(n);
  }

  /**
   * ★ 2.8.382 竹内さん（12/23「進めてよい。それで大丈夫やで」）:
   *   一括・再開・個別検索で第2希望へ進むかを、この1つの関数だけで決める。
   *   件数は「送れた件数」を先に使い、送れた件数が無い時だけ検索の件数を使う。
   *   線（既定5）と段の作り方は変えない。
   *   branch: tier2 / enough / no_tier2 / already_tier2 / count_unknown / count_missing
   */
  function decideRetry(input) {
    var o = input || {};
    var min = Number(o.minResults);
    if (!(Number.isFinite(min) && min > 0)) min = 5;
    var sent = _finiteCount(o.sentCount);
    var search = _finiteCount(o.searchCount);
    var count = null;
    var countFrom = "none";
    if (sent != null) { count = sent; countFrom = "sent"; }
    else if (search != null) { count = search; countFrom = "search"; }
    var branch = "enough";
    if (o.alreadyTier2 || Number(o.rank) === 2) branch = "already_tier2";
    else if (!o.hasRetry) branch = "no_tier2";
    else if (o.countUnknown) branch = "count_unknown";
    else if (count == null) branch = "count_missing";
    else if (shouldRetry(min, count, false)) branch = "tier2";
    else branch = "enough";
    return {
      needTier2: branch === "tier2",
      branch: branch,
      count: count,
      countFrom: countFrom,
      sentCount: sent,
      searchCount: search,
      minResults: min,
    };
  }

  function decideRetryText(d) {
    var x = d || {};
    var src = x.countFrom === "sent" ? "送った件数" : (x.countFrom === "search" ? "検索の件数" : "件数なし");
    return ("枝=" + String(x.branch || "-")
      + " 件数=" + (x.count == null ? "?" : x.count)
      + " 出所=" + src
      + " 線=" + (x.minResults == null ? 5 : x.minResults)
      + (x.searchCount == null ? "" : " 検索=" + x.searchCount)
      + (x.sentCount == null ? "" : " 送付=" + x.sentCount)).slice(0, 120);
  }

  var api = {
    tiersOf: tiersOf,
    apply: apply,
    shouldRetry: shouldRetry,
    decideRetry: decideRetry,
    decideRetryText: decideRetryText,
    labelOf: labelOf,
    passOf: passOf,
    minResultsOf: minResultsOf,
    hasRank2: hasRank2,
    areaPatchFromTier: areaPatchFromTier,
  };
  if (typeof g !== "undefined") g.AxlxConditionTiers = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
