/**
 * 一括検索パネル把握文（app/lib/bulk-panel-grasp.ts の写し・MAIN/SW 共用）
 * 2026-11-23 竹内さん「誰を一括で／何件／次の客／把握できているか」を枠に出す
 * ★ 2.8.227: いまの行動（リセットで空を確かめている最中）を now に出す
 * ★ 2.8.228: task_now（間取外:2LDK 等）があれば now に優先
 */
(function (root) {
  function nm(s) {
    var t = String(s || "").replace(/\s+/g, "").trim();
    if (!t) return "";
    return /さん$/.test(t) ? t : t + "さん";
  }
  /**
   * ★ 2.8.319 手順書と同じ言葉。★ 2.8.323: 正本は流れの地図（app/lib/loop-flow-map.ts の各手の panel）。
   * 下の BEGIN〜END は scripts/gen-panel-words.ts が作る。手で直さない（直すと試験 panel-from-flow-map が止める）。
   */
  /* PANEL_WORDS:BEGIN */
  var PANEL_PHASE_WORDS = {
    reset: { now: "リセットを押す最中", next: "{after}の条件をAPIから読み直して入れる" },
    fill: { now: "条件を入れている最中", next: "検索を押す" },
    search: { now: "検索を押す最中", next: "並べ替え（検索確認から40〜50秒後）" },
    sort: { now: "並べ替え最中", next: "物件送付（全部送付済みなら次ページへ）" },
    list: { now: "物件送付中", next: "全部送付済みなら次ページへ・無ければ客完了" },
    all_sent: { now: "全部送付済み→次ページへ", next: "次ページ（無ければ客完了→リセット）" },
    next_page: { now: "次ページへ移動中", next: "物件送付（送付済み以外の行）" },
    done: { now: "客完了→リセットへ", next: "リセットを押して30〜34秒落ち着かせ→20〜30秒空を確かめる（第1希望で送れた件数が5未満で第2希望があれば同じ客でもう1回／それ以外は次のお客さん）" }
  };
  /* PANEL_WORDS:END */
  // ★ 2.8.329 英字だけの内部の段名（handoff 等）は日本語にするか出さない（app/lib/bulk-panel-grasp.ts と同じ）
  var RAW_PHASE_JA = {
    handoff: "客完了→次のお客さんへ",
    ready_next: "客完了→次のお客さんへ",
    list_done: "物件送付完了",
    clear: PANEL_PHASE_WORDS.reset.now,
    next_clear: PANEL_PHASE_WORDS.reset.now,
    fill: PANEL_PHASE_WORDS.fill.now,
    search: PANEL_PHASE_WORDS.search.now,
    sort: PANEL_PHASE_WORDS.sort.now,
    list: PANEL_PHASE_WORDS.list.now
  };
  /** ★ 2.8.329 リセットの「つぎ」は誰の条件か（入れる前＝いまの客・送付のあと＝次の客） */
  function resetAfterName(cur, nxt, resetPos, nextIsTier2) {
    if (nextIsTier2) return (cur || "このお客さん") + "の第2希望";
    if (resetPos === "pre_fill") return cur || "このお客さん";
    return nxt || "次のお客さん";
  }
  function fillAfter(text, afterName) {
    return String(text || "").split("{after}").join(afterName || "次のお客さん");
  }
  /** ★ 2.8.372: 直前の検索を枠に出す（第1希望／第2希望と、その前に何を検索したか） */
  function lastSearchLine(ls) {
    if (!ls || typeof ls !== "object") return "";
    var name = nm(ls.name);
    var tier = String(ls.tier || "").trim().slice(0, 8);
    var summary = String(ls.summary || "").trim().slice(0, 60);
    var bits = ["直前の検索:" + (name || "不明")];
    bits.push(tier || "希望段なし");
    if (summary) bits.push(summary);
    if (ls.count != null && isFinite(Number(ls.count))) bits.push(String(Math.max(0, Math.floor(Number(ls.count)))) + "件");
    return bits.join("／");
  }
  function sameCustomerWhy(cur, tier, resetPos, ls) {
    if (resetPos !== "pre_fill" || !cur || !ls) return "";
    if (nm(ls.name) !== cur) return "";
    if (tier === "第2希望") return "同じお客さんの第2希望";
    var prevTier = String(ls.tier || "").trim();
    if (prevTier === "第1希望" || prevTier === "第2希望") {
      return "前回と同じお客さんの" + prevTier + "の入れ直し（第2希望の切り替えではない）";
    }
    return "前回と同じお客さんの入れ直し";
  }
  function playbookAction(a) {
    var t = String(a || "");
    if (/^[a-z][a-z_]*$/.test(t)) return RAW_PHASE_JA[t] || "";
    // ★ 2.8.335: 「空を確かめている最中」を『押す最中』に潰さない（正本 TS と同じ・潰すと把握といまが再ずれ）
    if (/外している最中|外し中/.test(t)) return PANEL_PHASE_WORDS.reset.now;
    if (/新しい条件を入れている最中/.test(t)) return PANEL_PHASE_WORDS.fill.now;
    return t;
  }
  function playbookMove(m) {
    var t = String(m || "");
    if (/次ページ|送付済み|客完了|リセット|API/.test(t)) return t;
    if (/外す|外して|物件取得完了/.test(t)) return PANEL_PHASE_WORDS.done.next;
    if (/新しいお客さんの条件|条件を1つ/.test(t)) return PANEL_PHASE_WORDS.reset.next;
    return t;
  }
  /**
   * ★ 2.8.402: 最終客（nextName なし・第2希望でない）へ「次のお客さんへ／次へ／次客へ／新しいお客さん」
   *   のつぎ文言が遅れて届いたら「一括完了」に読み替える（動きは変えず、表示だけ全員完了へ揃える）。
   */
  function guardBulkNextMove(nm, nextName, nextIsTier2) {
    var n = String(nm || "");
    if (!n) return n;
    if (/一括完了|第2希望|希望が完了/.test(n)) return n;
    if (nextIsTier2) return n;
    if (nextName) return n;
    if (/次のお客さん|次客|客切替|新しいお客さん|次へ|リセットで空にして次/.test(n)) return "一括完了";
    return n;
  }
  function actionFromMove(move) {
    var m = String(move || "");
    // ★ 2.8.335: 押したあとの文（settle／空確認）を『押す最中』にしない
    //   「APIから読み直して入れる」は下の /入れ/ で fill.now にする（読み直し単体は null にしない）
    if (/リセットを押して|落ち着|空を確か|空確認/.test(m)) return null;
    if (/リセット/.test(m)) return PANEL_PHASE_WORDS.reset.now;
    if (/次ページ|送付済み/.test(m)) return PANEL_PHASE_WORDS.all_sent.now;
    if (/外す/.test(m)) return PANEL_PHASE_WORDS.reset.now;
    if (/入れ|条件を1つ/.test(m)) return PANEL_PHASE_WORDS.fill.now;
    if (/並べ替え/.test(m)) return PANEL_PHASE_WORDS.sort.now;
    if (/検索を押/.test(m)) return PANEL_PHASE_WORDS.search.now;
    if (/物件|取得/.test(m)) return PANEL_PHASE_WORDS.list.now;
    return null;
  }
  function formatBulkPanelGrasp(g) {
    if (!g || !(Number(g.total) > 0)) return null;
    var total = Math.floor(Number(g.total));
    var index = Math.max(0, Math.floor(Number(g.index) || 0));
    var cur = nm(g.currentName);
    var nxt = nm(g.nextName);
    var tier = String(g.tierLabel || "").trim().slice(0, 8);
    var graspOk = !!(cur || index === 0) && total > 0;
    // 2.8.333: settle＋empty_check のつぎ文が40字を超える（切りすぎると地図の言葉が出ず試験が赤）
    var move = playbookMove(String(g.nextMove || "").trim().slice(0, 80)).slice(0, 80);
    var taskNow = playbookAction(String(g.taskNow || "").trim().slice(0, 28)).slice(0, 28);
    var act =
      taskNow ||
      playbookAction(String(g.currentAction || "").trim().slice(0, 28)).slice(0, 28) ||
      actionFromMove(move) ||
      (g.waitingFor ? String(g.waitingFor).slice(0, 28) : "");
    var now = "";
    if (index <= 0) now = "一括" + total + "人を把握（開始前）";
    else if (act) now = (cur ? cur + "／" : "") + (tier ? tier + "／" : "") + act + "（" + index + "/" + total + "）";
    else if (cur) now = cur + (tier ? "／" + tier : "") + "を検索中（" + index + "/" + total + "）";
    else now = "一括 " + index + "/" + total + "（客名未把握）";
    // ★ 2.8.335: 落ち着き／空確認の「いま」もリセット中（つぎ＝条件読み直し）として扱う
    var resetting = /外して/.test(act) || /外す/.test(act) || /外:/.test(act) || /間取外/.test(act) || /リセットを押/.test(act) || /リセット後/.test(act) || /空確認後/.test(act);
    var nextIsTier2 = !!g.nextIsTier2;
    var doneTier = String(g.doneTier || "").trim().slice(0, 8);
    var doneKnown = doneTier === "第1希望" || doneTier === "第2希望";
    // 送付完了の合図が裏に届く前に、頁だけが「いま＝リセット」と書く。希望の完了が無いリセットは、次客の読み直しにしない
    var resetPhaseAwait = /リセットを押/.test(act) || /リセット後/.test(act) || /空確認後/.test(act);
    var resetAwaitingDone = resetPhaseAwait && !doneKnown && !nextIsTier2 && g.resetPos !== "pre_fill";
    if (resetAwaitingDone) {
      act = "送付完了の合図を待っている";
      if (index > 0) now = (cur ? cur + "／" : "") + (tier ? tier + "／" : "") + act + "（" + index + "/" + total + "）";
    }
    var afterName = resetAfterName(cur, nxt, g.resetPos, nextIsTier2);
    var next = "";
    if (nextIsTier2) {
      next = "次は 第2希望";
      if (nxt) next += "／第2希望の次は " + nxt;
      if (resetting) {
        next += "／次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, afterName);
      } else if (move) {
        next += "／次の動き:" + fillAfter(move, afterName);
      }
    } else if (resetAwaitingDone) {
      next = "送付完了の合図のあと、第2希望か次へ進むかを判断する";
    } else if (resetting && g.resetPos === "pre_fill") {
      next = "次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, afterName) + (nxt ? "／その次の客は " + nxt : "");
    } else {
      if (nxt) next = "次は " + nxt;
      else if (index >= total && index > 0) next = "一括の最後（次の客なし）";
      else if (index <= 0) next = "最初の客へ";
      else next = "次の客を把握中…";
      if (move || resetting) {
        if (resetting) {
          next += (next ? "／" : "") + "次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, afterName);
        } else {
          next += (next ? "／" : "") + "次の動き:" + fillAfter(move, afterName);
        }
      }
    }
    // ★ 2.8.388: 完了した希望を、つぎの行動の前に言う
    if (doneTier === "第1希望" || doneTier === "第2希望") {
      var doneBit = doneTier + "が完了" + (g.doneCount != null && isFinite(Number(g.doneCount)) ? "・" + Math.max(0, Math.floor(Number(g.doneCount))) + "件" : "");
      next = doneBit + (next ? "／" + next : "");
    }
    // ★ 2.8.372: つかみに直前の検索と、同じ客が続く理由（第2希望／入れ直し）を残す
    var prevLine = lastSearchLine(g.lastSearch);
    var whySame = (resetting && !resetAwaitingDone) ? sameCustomerWhy(cur, tier, g.resetPos, g.lastSearch) : "";
    if (whySame) next += (next ? "／" : "") + whySame;
    if (prevLine) next += (next ? "／" : "") + prevLine;
    else if (resetting && !resetAwaitingDone) next += (next ? "／" : "") + "直前の検索:未把握";
    // ★ 2.8.397 竹内さん「全部のお客さん完了したらちゃんと完了したってことを分かるように」:
    //   最終客で、つぎが第2希望でない（＝全希望が完了）なら「いま／つぎ」を完了にする。
    // ★ 2.8.398 竹内さん「1人目完了→2人目昇格で『全員完了』と誤表示」:
    //   index=total は「いま最後の客を処理中」でも成り立ち、doneTier は「直前に完了した希望（別の客の物）」が残る。
    //   → 最後の客の全希望が完了した印（nextMove=一括完了）がある時だけ「全員完了」にする。
    if (index >= total && index > 0 && (doneTier === "第1希望" || doneTier === "第2希望") && !nextIsTier2 && /一括完了/.test(move)) {
      now = "一括" + total + "人 全員完了";
      next = "完了";
    }
    var lsName = g.lastSearch && typeof g.lastSearch === "object" ? nm(g.lastSearch.name) : "";
    var lsTier = g.lastSearch && typeof g.lastSearch === "object" ? String(g.lastSearch.tier || "").trim().slice(0, 8) : "";
    var grasp =
      "一括" + total + "人" + (graspOk ? " ✓把握" : " ✗未把握") +
      (cur ? "／いま" + cur.replace(/さん$/, "") : "") +
      (act ? "／行" + act.slice(0, 10) : "") +
      (nextIsTier2 ? "／次 第2希望" + (nxt ? "／その次" + nxt.replace(/さん$/, "") : "") : nxt ? "／次" + nxt.replace(/さん$/, "") : index >= total && index > 0 ? "／次なし" : "") +
      (move ? "／動" + fillAfter(move, afterName).slice(0, 12) : "") +
      (doneTier ? "／完了" + doneTier : "") +
      (lsName ? "／直前" + lsName.replace(/さん$/, "") + (lsTier || "") : "");
    return { now: now, next: next, grasp: grasp, graspOk: graspOk };
  }
  function bulkGraspFromQueue(names, index0, waitingFor, nextMove, currentAction, taskNow) {
    names = names || [];
    var total = names.length;
    var i = Math.max(0, Math.min(Number(index0) || 0, Math.max(0, total - 1)));
    if (total === 0) {
      return {
        total: 0, index: 0, currentName: "", nextName: "",
        waitingFor: waitingFor || null, nextMove: nextMove || null,
        currentAction: currentAction || null, taskNow: taskNow || null,
      };
    }
    return {
      total: total,
      index: i + 1,
      currentName: names[i] || "",
      nextName: i + 1 < total ? names[i + 1] || "" : "",
      waitingFor: waitingFor || null,
      nextMove: nextMove || null,
      currentAction: currentAction || null,
      taskNow: taskNow || null,
    };
  }
  var api = { formatBulkPanelGrasp: formatBulkPanelGrasp, bulkGraspFromQueue: bulkGraspFromQueue, PANEL_PHASE_WORDS: PANEL_PHASE_WORDS, resetAfterName: resetAfterName, fillAfter: fillAfter, lastSearchLine: lastSearchLine, guardBulkNextMove: guardBulkNextMove };
  if (typeof self !== "undefined") self.AxlxBulkPanelGrasp = api;
  if (typeof window !== "undefined") window.AxlxBulkPanelGrasp = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
