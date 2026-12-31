// chrome-extension/mode-core.js
// 動作モードの「storage の値 → 今のモード → 何が起きるか」を1か所で持つ純関数（popup.js・background.js・テストが同じ物を使う）。
//
// 2026-09-25 竹内「スタッフモード等はこのブレインの横に付ける。ブレインだけ別で、ほかはドロップダウン方式で行う。
//   ブレインでもスタッフモードや AIX モード、通常モードを行うため」
//   旧（v2.5.9〜2.5.19）: 1つの select で 通常／スタッフ／AIX連動／ブレイン の4択（ブレイン＝AIX連動＋判定・排他）
//   新（v2.5.20〜）   : 「🧠 ブレイン」の切り替え（ON/OFF）＋ 横に「モード」のドロップダウン（通常／スタッフ／AIX連動）。
//                       ブレインは3つのどれとも組み合わせられる（ブレイン×通常・ブレイン×スタッフ・ブレイン×AIX）。
//
// storage のキーは今まで通り（変えると background・bulk-dl・itandi-bulk-dl の読み取りが全部ずれる）:
//   staffMode / staffModeAt … スタッフモード（2時間の TTL・background._isStaffModeActive が切れたら staffMode:false を書く）
//   aixMode                 … AIX連動（pending?aix=1 で AIX 由来・11:00/17:00 の自動便も claim）
//   brainMode               … ブレイン。**意味だけ変わる**: 旧は aixMode と両方 true の時だけ ON、新は brainMode 単独で ON。
// 前の値からの移し替え（書き込みは要らない）:
//   旧「ブレイン」{aixMode:true, brainMode:true} → 新 ブレイン×AIX（同じ動き）
//   旧「AIX連動」{aixMode:true, brainMode:false} → 新 AIX（同じ）／旧「スタッフ」→ スタッフ（brainMode は旧 _applyMode が false を書いている）
//   旧「通常」→ 通常。旧 _applyMode は brainMode:true を必ず aixMode:true と一緒に書いていたので、{aixMode:false, brainMode:true} は旧版には無い
//   （＝意味が変わって動きが変わる PC は無い）。
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (root) { root.AxlxModeCore = api; }
})(typeof self !== "undefined" ? self : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  var STAFF_MODE_TTL_MS = 2 * 60 * 60 * 1000; // 2時間で自動OFF（background.js・bulk-dl.js・itandi-bulk-dl.js と同じ）
  var MODES = ["normal", "staff", "aix", "ai"];
  var STORAGE_KEYS = ["staffMode", "staffModeAt", "aixMode", "autoModeAt", "brainMode", "aiMode", "aiModeAt"];

  // storage の生の値 → { mode, brain, staffExpired }
  //   スタッフとAIXが両方 true（旧版の書き込み途中など）はスタッフを優先（旧 _modeFromFlags と同じ・自動化を止める側に倒す）。
  //   スタッフの TTL が切れていたら staffExpired=true・mode はスタッフ以外で読む（書き戻しは background が行う）。
  function readState(raw, now) {
    var st = raw || {};
    var t = typeof now === "number" ? now : Date.now();
    var at = st.staffModeAt || 0;
    var staffExpired = !!st.staffMode && !!at && t - at > STAFF_MODE_TTL_MS;
    var staff = !!st.staffMode && !staffExpired;
    // 2026-11-11 竹内さん「4つ目にAIXをつけて、AIXの場合選択したお客さんが自動検索できるようにする」:
    //   ai（AIX）は「選んだお客さんを自動で検索して送る」モード。スタッフ > ai > aix（自動）> 通常 の優先で読む
    var ai = !!st.aiMode;
    var mode = staff ? "staff" : (ai ? "ai" : (st.aixMode ? "aix" : "normal"));
    return { mode: mode, brain: !!st.brainMode, staffExpired: staffExpired };
  }

  // ドロップダウンでモードを選んだ時に書く値（brainMode には触らない＝ブレインは独立）
  //   2026-11-10: 自動モード（aix）を選んだ印（autoModeAt）も一緒に書く。ガイドだけの間はこの印が無いと自動の道を開かない
  //     （古い版が書き残した aixMode=true で勝手に自動にならないため）。スタッフ・通常にしたら印は消す
  function storageUpdateForMode(mode, now) {
    var t = typeof now === "number" ? now : Date.now();
    if (mode === "staff") return { staffMode: true, staffModeAt: t, aixMode: false, autoModeAt: null, aiMode: false };
    if (mode === "aix") return { staffMode: false, staffModeAt: null, aixMode: true, autoModeAt: t, aiMode: false };
    // 2026-11-11: AIX（選んだお客さんを自動で検索）. 自動（aix）と同じく autoModeAt の印も入れる（古い書き残しと区別する）
    if (mode === "ai") return { staffMode: false, staffModeAt: null, aixMode: false, autoModeAt: t, aiMode: true };
    return { staffMode: false, staffModeAt: null, aixMode: false, autoModeAt: null, aiMode: false };
  }

  // ブレインの切り替えで書く値（モードには触らない）
  function storageUpdateForBrain(on) {
    return { brainMode: !!on };
  }

  // 組み合わせ → 何が起きるか（ここが仕様の表。tests/chrome-extension/mode-core.test.js で固定）
  //   claimCommands   … 自動化コマンド（一括検索・Realtime）を claim するか（スタッフは claim しない＝別PCが拾う）
  //   claimAix        … AIX 由来・11:00/17:00 の自動便を受け取るか（pending?aix=1）
  //   autoSend        … 検索結果の自動送信（手動ボタンは別で、どのモードでも送れる）
  //   excludeSent     … merge-pdfs で一度送った建物を外すか（スタッフは外さない＝人が選んだ物は減らさない）
  //   brainJudge      … 送信前に /api/property-brain/judge で判定するか（リアプロの一括DL・自動送信）
  //   brainDrop       … 判定の drop を実際に外してよいか（サーバーの PROPERTY_BRAIN_DROP=on の時だけ効く。スタッフは常に外さない）
  //   brainNote       … LINE（売上番長グループ）の説明文の末尾に「🧠 ブレイン判定 …」の1ブロックを付けるか
  //   recordPickup    … merge-pdfs に brain_mode=true を送る＝売上サポ（property_pickups）に1回分を記録（画像化・DeepSeek の費用あり）
  //   runAutoSchedule … 11:00/17:00 の自動便（auto_schedule）を実行するか（2026-09-29 からブレイン中も走らせる。旧 9/24「ブレインモードなら見送り」は廃止）
  //   claimBrainCommands … ウェブの AIXツールの一括検索（web_brain）を受け取るか（pending?brain=1・ブレインかつスタッフでない）
  function behavior(mode, brain) {
    var m = MODES.indexOf(mode) >= 0 ? mode : "normal";
    var b = !!brain;
    var staff = m === "staff";
    // 2026-11-11 竹内さん「AIXの場合選択したお客さんが自動検索できるようにする。新着で条件きたりしたらそれもAIXで対応できる形とする」:
    //   ai（AIX）＝選んだお客さんを自動で検索して1件ずつ送る。/ 新着・条件の言い直し（aix・web_brain）も受け取る
    var aiMode = m === "ai";
    return {
      mode: m,
      brain: b,
      claimCommands: !staff,
      claimAix: m === "aix" || aiMode,
      autoSend: !staff,
      excludeSent: !staff,
      brainJudge: b,
      // スタッフ × ブレイン: 判定は記録と印のためだけ。拡張でも外さない（サーバーも staff_mode=true で apply_drop=false・二重の歯止め）
      brainDrop: b && !staff,
      // 2026-09-25 竹内「共有しておく」: スタッフ × ブレインでも売上番長グループの説明文の末尾に「🧠 ブレイン判定 …」の1ブロックを付ける
      //   （スタッフは外さないので、まとめは「外す候補」の言い方＝サーバーの apply_drop=false のまま）。お客様に届く文ではない
      brainNote: b,
      recordPickup: b,
      // 2026-09-25 竹内「スタッフモードで送った時は、お客さんのところ完了ボタン押したら、リアプロと itandi の全部分析されるようにする」:
      //   お客様の作業を終えた時（一覧の「確認」☑／リアプロの「✅ 送った」）に /api/property-pickups/complete を呼び、
      //   売上サポの回（リアプロ・itandi・レインズ・自動送信の回も）を1つにまとめて読み・順位・👑 を付け直す。
      //   ブレイン×スタッフは必ず・ブレイン×通常／AIX も押した時はまとめる。ブレイン OFF は売上サポに届いていないので呼ばない
      // 2026-09-25 v2.5.23 10分の自動まとめ（background._schedulePickupIdle）も同じ completeGroup で呼ぶ（送信から10分半後・idle:true）。
      //   「完了」はすぐまとめたい時用に残す。PC が消えていてもサーバーの Cron（2分おき）がまとめる
      completeGroup: b,
      // 自動便は AIX の PC にしか届かない（pending?aix=1）。ブレイン×AIX は旧「ブレイン」と同じく見送り
      //   → 竹内さんに確認: ブレイン×AIX を選んだ時は自動便も走らせるか（今は旧「ブレイン」と同じ＝見送り）
      // 2026-09-29 竹内「ブレインの AIX モードで午前11時頃と午後17時頃の一括検索が行われていない」→ ブレイン×AIX でも自動便を走らせる（9/24 の「ブレイン中は見送り」をやめる）。
      //   ブレインの回として売上サポに記録し、★物件出し★へは解析後に1回アナウンス（pickup-group-announce）
      runAutoSchedule: m === "aix" || aiMode,
      // 2026-09-25 竹内「チェックした物の一括検索。拡張ツールでブレインモードに選択していたら連動して検索。ブレインモードのみで連動」:
      //   ウェブの AIXツールの一括検索（automation_commands.payload.source="web_brain"）を受け取るか（pending?brain=1）。
      //   ブレインの PC だけ。🧠×スタッフは受け取らない（スタッフは自動化を無視する＝claimCommands と同じ線・別のブレインの PC が拾う）
      claimBrainCommands: b && !staff,
      // 2026-11-11: AIX（選んだお客さんを自動で検索）はブレイン OFF でも動かす
      // ★ 2026-11-22: スタッフも「選んだお客さんだけ」検索〜送付を完走（一括・自動便は claim* で閉じたまま）
      aiCustomerSearch: aiMode || staff,
      // 2026-09-25 竹内「ブレインモードで物件自動検索や一括検索した際に、検索がちゃんとされていなかったら原因を見つけられるようにする」:
      //   検索の1回ごとに「入れようとした条件・実際に入った値・結果」を /api/search-audits に送るか（search-audit.js）。
      //   ブレインの時だけ（スタッフ×ブレインの手の検索も含む）。ブレイン OFF は送らない（サーバーも brain!==true なら何もしない）
      // 2026-11-11 竹内さん「AIXモードだとピンポイントで検索して物件なかったら広げて検索にするようになっているか」:
      //   サーバーの「広げて検索」の判定（search-widen-chain の decideWiden）は **search_audits にピンポイントの回が残っている**ことが前提。
      //   AIX（選んだお客さんを自動で検索）はブレイン OFF でも動かすので、**AIX の時も点検を送る**（ブレイン OFF でも広げてが効くように）。
      //   ⚠ サーバーは brain!==true を捨てない（search-audits は brain の印を記録に残すだけ）。
      searchAudit: b || aiMode,
    };
  }

  // 拡張アイコンのバッジ（優先: スタッフ > AIX > 通常。ブレインは「脳」を足す）
  //   旧「ブレイン」＝ブレイン×AIX は旧と同じ「脳」、ブレイン×通常は「脳通」、ブレイン×スタッフは「手脳」
  function badge(mode, brain) {
    var b = !!brain;
    if (mode === "staff") return { text: b ? "手脳" : "手動", color: "#16a34a" };
    if (mode === "ai") return b ? { text: "顧客脳", color: "#0ea5e9" } : { text: "顧客", color: "#db2777" };
    if (mode === "aix") return b ? { text: "脳", color: "#0ea5e9" } : { text: "AIX", color: "#7c3aed" };
    return b ? { text: "脳通", color: "#0ea5e9" } : { text: "", color: "#7c3aed" };
  }

  // ヘッダー直下の帯（組み合わせで文言を変える）。null = 帯を出さない（通常・ブレインOFF）
  // 2026-10-02 v2.5.69 竹内「ブレインで一般モードしてたらもう自動検索されないでね？」: サーバーが一時停止（/api/automation/pending の paused:true）の間は、
  //   「一括検索も受け取ります」「自動便も実行します」と書かない（何も自動で走らない）。paused は background が見回りの応答から覚えた値
  var PAUSED_TEXT = "⏸ 自動の物件検索は一時停止中（手で押した検索だけ動きます）";
  function banner(mode, brain, paused) {
    var base = bannerBase(mode, brain);
    if (!paused || mode === "staff") return base;
    var b = !!brain;
    return { cls: base ? base.cls : "aix", text: PAUSED_TEXT + (b ? "。手で押した検索で送る物件はブレインが判定してから売上番長グループへ送り、AIXツールに記録します" : "") };
  }
  function bannerBase(mode, brain) {
    var b = !!brain;
    if (mode === "staff") {
      return b
        ? { cls: "brain-staff", text: "🧠 ブレイン × スタッフ — 選んだお客さんを自動で検索〜記録まで完走します（2時間で自動OFF）。★物件出し★へはAIXツール解析後に1回知らせます（他の自動と同じ）。一括・自動便・他PCの指示は拾いません。物件は外しません" }
        : { cls: "staff", text: "スタッフモード — 選んだお客さんだけ自動で検索〜物件送付まで完走します（2時間で自動OFF）。一括・自動便は受け取りません" };
    }
    if (mode === "ai") {
      return b
        ? { cls: "brain", text: "🧠 AIX × ブレイン — 選んだお客さんを自動で検索し、判定してから売上番長グループへ1件ずつ送ります。新着・条件の言い直し（AIXツールの指示）も受け取ります" }
        : { cls: "aix", text: "AIXモード — 選んだお客さんを自動で検索して、売上番長グループへ1件ずつ送ります。新着・条件の言い直し（AIXツールの指示）も受け取ります" };
    }
    if (mode === "aix") {
      return b
        // 2026-09-29 v2.5.40: v2.5.38 で自動便を走らせるようにした時に、この文だけ「（11:00／17:00 の自動便は見送り）」のまま残っていた
        //   （テストも古い文を正にしていた）→ 今の動き（runAutoSchedule = AIX なら true）に合わせる
        ? { cls: "brain", text: "🧠 ブレイン × AIX連動 — AIXの指示に連動して自動検索し、お客様の条件・過去の物件出し・利益（AD−割引）で判定してから売上番長グループへ送ります。AIXツールの一括検索も受け取ります。11:00／17:00 頃の自動便も実行します（ブレインの回として記録）" }
        : { cls: "aix", text: "AIXモード中 — AIXの指示（物件ピックアップ・物件オススメ）に連動して自動で物件検索し、売上番長グループへ送ります" };
    }
    return b
      ? { cls: "brain", text: "🧠 ブレイン × 通常 — 送る物件をお客様の条件・過去の物件出し・利益（AD−割引）で判定してから売上番長グループへ送り、AIXツールに記録します。AIXツールの一括検索も受け取ります" }
      : null;
  }

  // ── 検索の種類の覚え書き（2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形。
  //   検索結果はピンポイント検索で行ったか広げて検索を行ったかもちゃんと分かるようにする（ブレインモードの場合）」）──
  // 検索を始めた所（background の _batchAutofill＝一括・AIXツールの一括・手動の一括／popup の _auditTag＝個別の検索）で
  //   {お客様×サイト → ピンポイントか広げてか・時刻} を chrome.storage.local に残し、送信（background の callMergeApi）が
  //   同じお客様×サイトの値を merge-pdfs の search_mode に付ける（サーバーが property_pickups.search_mode に残す・ピンポイントに加点）。
  //   リアプロ・itandi・レインズの送信の3経路は全部 callMergeApi を通るので、付けるのはそこ1か所（送る側の content script は検索の種類を知らない）。
  //   storage にしたのは、検索から送信までの間に service worker が止まっても消えないように（変数だと止まった時に消える）。
  //   古い値（SEARCH_MODE_TTL_MS を過ぎた物）は使わない＝分からない時は付けない（サーバーは「分からない」として加点しない）
  var SEARCH_MODE_MEMO_KEY = "searchModeMemo";
  var SEARCH_MODE_TTL_MS = 60 * 60 * 1000; // 1回の検索と送信（複数ページ・画像の取り込み）が収まる長さ
  var SEARCH_MODE_MEMO_MAX = 200;

  // サイトの呼び名を1つに（realnetpro／realpro／リアプロ → realpro）。search-audit.js の siteKey と同じ線
  function searchSiteKey(site) {
    var s = String(site || "").toLowerCase();
    if (s === "realnetpro" || s === "realpro" || s === "リアプロ") return "realpro";
    if (s === "itandi") return "itandi";
    if (s === "reins" || s === "レインズ") return "reins";
    return s || "";
  }

  // 広げてかどうか → サーバーに送る名前（pinpoint | widen）
  function searchModeOf(isWide) {
    return isWide ? "widen" : "pinpoint";
  }

  function memoEntryOk(v, t) {
    return !!v && typeof v.at === "number" && t - v.at <= SEARCH_MODE_TTL_MS && t - v.at >= -60000 && (v.mode === "pinpoint" || v.mode === "widen");
  }

  // 覚え書きに1件足した新しい物を返す（元は変えない）。切れた物は捨て、多すぎる時は古い物から捨てる
  function rememberSearchMode(memo, customerId, site, isWide, now) {
    var t = typeof now === "number" ? now : Date.now();
    var out = {};
    var src = memo && typeof memo === "object" ? memo : {};
    Object.keys(src).forEach(function (k) { if (memoEntryOk(src[k], t)) out[k] = src[k]; });
    if (customerId == null || customerId === "") return out;
    out[String(customerId) + "|" + searchSiteKey(site)] = { mode: searchModeOf(!!isWide), at: t };
    var keys = Object.keys(out);
    if (keys.length > SEARCH_MODE_MEMO_MAX) {
      keys.sort(function (a, b) { return out[a].at - out[b].at; });
      keys.slice(0, keys.length - SEARCH_MODE_MEMO_MAX).forEach(function (k) { delete out[k]; });
    }
    return out;
  }

  // 送信の時に使う値: 同じお客様×サイトの値（切れていない物）。サイトが分からない送信は、そのお客様の一番新しい値。無ければ null
  function pickSearchMode(memo, customerId, site, now) {
    var t = typeof now === "number" ? now : Date.now();
    if (!memo || typeof memo !== "object" || customerId == null || customerId === "") return null;
    var sk = searchSiteKey(site);
    if (sk) {
      var hit = memo[String(customerId) + "|" + sk];
      return memoEntryOk(hit, t) ? hit.mode : null;
    }
    var best = null;
    Object.keys(memo).forEach(function (k) {
      if (k.indexOf(String(customerId) + "|") !== 0) return;
      var v = memo[k];
      if (memoEntryOk(v, t) && (!best || v.at > best.at)) best = v;
    });
    return best ? best.mode : null;
  }

  // ── 2026-10-06 v2.5.77 竹内「今自動モードでてしまうこともあるから 常に自動モードではなくて、光って選択するモードとする」──
  //   今は「光って選択するモード」（案内モード）だけ。スタッフが押して選び、拡張は光らせるだけ。
  //   GUIDE_ONLY の間は、どのモード・ブレインの組み合わせでも自動の物を一切始めない:
  //     claimCommands（一括検索・Realtime・AIXツールの一括・自動便の受け取り）／claimAix／autoSend（検索結果の自動送信）
  //     ／runAutoSchedule（11:00/17:00 の自動便）／claimBrainCommands（web_brain）＝ false
  //   ブレインの判定・記録・まとめ（brainJudge・recordPickup・completeGroup・searchAudit）は、スタッフが押して送った物に今まで通り効く。
  //   behavior()／readState() は仕様の表のまま残し（テストで固定）、呼び出す側は effectiveBehavior／effectiveState を使う。
  //   サーバーの一時停止（automation_settings.paused・/api/automation/trigger の 409）は2つ目の歯止めとして残す
  //
  // 2026-11-10 竹内「拡張に3つのモードを並べる: 通常／スタッフ（今の人が押す案内）／自動（もともとの自動検索）。
  //   今は GUIDE_ONLY=true で自動が止まっているので、モードで切り替わる形にし、自動モードを完成させる」
  //   → 自動（mode "aix"）を**選んだ時だけ**自動の道を開く。通常・スタッフは今まで通り全部止めたまま。
  //     つまり GUIDE_ONLY は「自動モード以外は自動の道を開かない」の意味に変わった（名前と値は残す＝古い版の分岐が壊れない）。
  //     どのモードでも案内（光らせる）は今まで通り出す（AUTO_MODE_ONLY_GUIDE は false＝自動モードでも案内は使える）。
  var GUIDE_ONLY = true;
  /** 自動の道を開くモード（このモードを選んだ時だけ claim・自動送信・自動便を許す） */
  var AUTO_MODE = "aix";
  /** 2026-11-11 竹内さん「4つ目にAIXをつけて、AIXの場合選択したお客さんが自動検索できるようにする」: AIX も自動の道を開く */
  var AI_MODE = "ai";
  /** モードの表示名（竹内さんの呼び方に合わせる）。2026-12-28 申し送り■7: 画面の名前だけ AIX（自動）／AIX（選択）に変える（中の値 ai・aix は不変） */
  var MODE_LABELS = { normal: "通常", staff: "スタッフ", aix: "AIX（自動）", ai: "AIX（選択）" };
  /** 自動の物（AIX連動）は今のモードにしない: 自動以外の値が残っていても読む形はそのまま（aix だけ通す） */
  function effectiveState(raw, now) {
    var s = readState(raw, now);
    if (GUIDE_ONLY && (s.mode === "aix" || s.mode === "ai")) {
      // GUIDE_ONLY の間でも自動モード・AIXモードを選んでいればそのまま（自動の道を開く）。
      // ただし「古い版が書き残した aixMode=true」で勝手に自動にならないよう、明示の選択の印（autoModeAt）が要る
      var st = raw || {};
      var chosen = Number(st.autoModeAt) > 0;
      if (!chosen) s = { mode: "normal", brain: s.brain, staffExpired: s.staffExpired };
    }
    return s;
  }
  /** 今の動き（自動モード・AIXモード以外は自動の物が全部 false） */
  function effectiveBehavior(mode, brain) {
    var b = behavior(mode, brain);
    if (!GUIDE_ONLY) return b;
    // 自動モード（aix）・AIXモード（ai）を選んでいる時だけ一括・自動便まで開く
    if (mode === AUTO_MODE || mode === AI_MODE) return b;
    /**
     * ★ 2026-11-22 竹内さん「スタッフモードは選択したお客さんをAIXのように検索して物件ダウンロードまで完了」:
     *   スタッフは **選んだお客さんだけ** aiCustomerSearch＋autoSend を開く。
     *   一括・自動便・web_brain は閉じたまま（他のお客さんが勝手に動かない）。
     */
    if (mode === "staff") {
      var s = {};
      for (var ks in b) s[ks] = b[ks];
      s.claimCommands = false; s.claimAix = false; s.runAutoSchedule = false; s.claimBrainCommands = false;
      s.aiCustomerSearch = true;
      s.autoSend = true;
      s.guideOnly = false;
      return s;
    }
    var o = {};
    for (var k in b) o[k] = b[k];
    o.claimCommands = false; o.claimAix = false; o.autoSend = false; o.runAutoSchedule = false; o.claimBrainCommands = false;
    o.aiCustomerSearch = false;
    o.guideOnly = true;
    return o;
  }
  /**
   * 拡張の更新・起動の時に書き直す値。
   *   2026-10-06: 古い版の「AIX連動」「案内モード OFF」を「光って選択するモード」に書き直す（aixMode=false・guideMode=true）。
   *   2026-11-10: 自動モードを選べるようにしたので、**明示の選択の印（autoModeAt）が無い古い aixMode=true だけ**を落とす
   *     （選んだ自動モードは起動のたびに消さない）。案内モード（guideMode）は今まで通り ON に直す。
   */
  function guideOnlyMigration(raw) {
    if (!GUIDE_ONLY) return null;
    var st = raw && typeof raw === "object" ? raw : null;
    var chosen = !!(st && Number(st.autoModeAt) > 0);
    return chosen ? { guideMode: true } : { aixMode: false, guideMode: true };
  }

  /** 自動モードを選んだ時の印（aixMode と一緒に書く。スタッフ・通常にしたら消す） */
  function autoModeStamp(mode, now) {
    var t = typeof now === "number" ? now : Date.now();
    return mode === AUTO_MODE ? { autoModeAt: t } : { autoModeAt: null };
  }

  /** モードの表示名（通常／スタッフ／自動） */
  function modeLabel(mode) { return MODE_LABELS[mode] || MODE_LABELS.normal; }

  /**
   * 2026-11-11 竹内さん「デフォルトが普通モードにして。選択で自動モードやAIXにこちらでしてから自動検索されるように」:
   *   ブラウザを起動した時に、前の日の「自動」「AIX」「スタッフ」を引きずらない（必ず標準＝通常から始める）。
   *   拡張の入れ直し・更新では消さない（作業の途中で勝手に戻ると困る）＝呼ぶのは起動時（onStartup）だけ。
   *   ブレイン（brainMode）は触らない（判定の好みは残す）。
   */
  function startupReset() {
    return { staffMode: false, staffModeAt: null, aixMode: false, autoModeAt: null, aiMode: false };
  }

  return {
    GUIDE_ONLY: GUIDE_ONLY,
    AUTO_MODE: AUTO_MODE,
    AI_MODE: AI_MODE,
    MODE_LABELS: MODE_LABELS,
    modeLabel: modeLabel,
    autoModeStamp: autoModeStamp,
    startupReset: startupReset,
    effectiveState: effectiveState,
    effectiveBehavior: effectiveBehavior,
    guideOnlyMigration: guideOnlyMigration,
    SEARCH_MODE_MEMO_KEY: SEARCH_MODE_MEMO_KEY,
    SEARCH_MODE_TTL_MS: SEARCH_MODE_TTL_MS,
    searchSiteKey: searchSiteKey,
    searchModeOf: searchModeOf,
    rememberSearchMode: rememberSearchMode,
    pickSearchMode: pickSearchMode,
    STAFF_MODE_TTL_MS: STAFF_MODE_TTL_MS,
    MODES: MODES,
    STORAGE_KEYS: STORAGE_KEYS,
    readState: readState,
    storageUpdateForMode: storageUpdateForMode,
    storageUpdateForBrain: storageUpdateForBrain,
    behavior: behavior,
    badge: badge,
    banner: banner,
  };
});
