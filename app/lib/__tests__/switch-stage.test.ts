// app/lib/__tests__/switch-stage.test.ts — 段階で読む読み口（#813 の続き・2026-11-27 作業員A）
//   実行: npx tsx app/lib/__tests__/switch-stage.test.ts
import { stagedOn, runWithSwitchStage, loadOverridesSafe, loadSwitchStageCtx, enterSwitchStage, currentSwitchStage, STAGE_ALL, STAGE_OFF, STAGED_SWITCHES, type SwitchStageCtx } from "../switch-stage";
import { watchedSwitches, allSinceMs } from "../rollout-watch";
import { brainRagStateFilterOn } from "../brain-rag-state-filter";
import { brainDigestSituationOn } from "../brain-decision-ledger";
import { closedThanksNoReplyOn, farOtherFirstOn, layoutAskTemporaryOn } from "../decisions-1103";
import { brainSevenOn } from "../brain-seven-fields";
import { infoFillMapOn } from "../info-fill-map";
import { situationTimelineWideOn } from "../situation-timeline";
import { screeningNoRewriteEnabled } from "../two-stage";
import { promiseCheckNoSentCloseOn, promiseCallViewFulfilOn } from "../promise-drop-watch";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

// ① 今の読み手と同じ答え（表が空・_STAGE 無し）: env の組すべて
const VALUES: Array<string | undefined> = [undefined, "", "on", "off", "ON", "Off", " on ", " off ", "true", "1", "foo", "pct:10"];
const oldDefaultOn = (v: string | undefined) => (v ?? "").trim().toLowerCase() !== "off";
const oldDefaultOff = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "on";
// "pct:10" は _STAGE でない本体の値なので今の読み手と同じ扱い（本体の値は on/off 以外は既定）
t("既定 on の読み手（!== \"off\"）と全部同じ（defaultStage=all）", VALUES.every((v) => stagedOn("X", { X: v }, STAGE_ALL) === oldDefaultOn(v)));
t("既定 off の読み手（=== \"on\"）と全部同じ（defaultStage=off）", VALUES.every((v) => stagedOn("X", { X: v }, STAGE_OFF) === oldDefaultOff(v)));
t("入れ物があっても表が空なら同じ", runWithSwitchStage({ conversationId: "c1", overrides: [], loadedAt: 0, fellBack: false }, () => VALUES.every((v) => stagedOn("X", { X: v }, STAGE_ALL) === oldDefaultOn(v) && stagedOn("X", { X: v }, STAGE_OFF) === oldDefaultOff(v))));

// ② 戻す仕組みが効く: 表に1段下があれば env より優先
const ctxDown: SwitchStageCtx = { conversationId: "conv-xyz", overrides: [{ switch_name: "X", stage: "off" }], loadedAt: 0, fellBack: false };
t("表に off があれば env=on でも off（夜の見張りが戻した時）", runWithSwitchStage(ctxDown, () => stagedOn("X", { X: "on" }, STAGE_ALL)) === false);
t("テスト用の会話（YUMA）は yuma の段でも on", runWithSwitchStage({ conversationId: "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7", overrides: [{ switch_name: "X", stage: "yuma" }], loadedAt: 0, fellBack: false }, () => stagedOn("X", { X: "on" })) === true);
t("入れ物の外では表は読まない（env だけ）", stagedOn("X", { X: "on" }, STAGE_ALL) === true);

// ③ 表が読めない時は env だけ（遅らせない）
(async () => {
  const slow = await loadOverridesSafe(() => new Promise((res) => setTimeout(() => res([{ switch_name: "X", stage: "off" }]), 2000)), 50);
  t("時間切れは空＝env だけ（fellBack）", slow.rows.length === 0 && slow.fellBack);
  const bad = await loadOverridesSafe(() => Promise.reject(new Error("db down")), 50);
  t("DB の失敗は空＝env だけ（fellBack）", bad.rows.length === 0 && bad.fellBack);
  const ok = await loadOverridesSafe(async () => [{ switch_name: "X", stage: "pct:10" }], 50);
  t("読めた時は表の行", ok.rows.length === 1 && !ok.fellBack);
  // 1番につき1回: 同じ会話の2回目は読まない
  let calls = 0;
  const load = async () => { calls++; return []; };
  await runWithSwitchStage({ conversationId: null, overrides: [], loadedAt: 0, fellBack: false }, async () => {
    enterSwitchStage(await loadSwitchStageCtx("conv-1", load)); enterSwitchStage(await loadSwitchStageCtx("conv-1", load));
    t("入れ物に入れた後の await の先でも stagedOn が表を読む", await (async () => { enterSwitchStage({ conversationId: "c9", overrides: [{ switch_name: "Y", stage: "off" }], loadedAt: 0, fellBack: false }); await new Promise((r) => setTimeout(r, 5)); return stagedOn("Y", { Y: "on" }) === false; })());
    calls = calls; enterSwitchStage({ conversationId: "conv-1", overrides: [], loadedAt: 0, fellBack: false });
    t("1番につき1回だけ読む", calls === 1 && currentSwitchStage()?.conversationId === "conv-1");
  });

  // ④ rollout-watch の名簿と all に上がった日
  t("名簿が空なら見張る名前は前と同じ", watchedSwitches({ A_STAGE: "pct:10", B_STAGE: "yuma", C_STAGE: "all", D: "on", E_STAGE: "off" }).join(",") === "A,C" && watchedSwitches({ A_STAGE: "pct:10", D: "on" }, []).join(",") === "A");
  t("名簿の物は =on（all）・コードの既定 all も見る・off は見ない", watchedSwitches({ D: "on", F: "off" }, [{ name: "D", defaultStage: STAGE_OFF }, { name: "F", defaultStage: STAGE_ALL }, { name: "G", defaultStage: STAGE_ALL }]).join(",") === "D,G");
  const vers = [{ switches: "A=off", first_seen_at: "2026-11-03T05:40:00Z" }, { switches: "A=on", first_seen_at: "2026-11-15T03:35:00Z" }];
  t("all に上がった時: 版の記録の変わり目（前の cron の計算と同じ）", allSinceMs("A", vers) === Date.parse("2026-11-15T03:35:00Z"));
  t("ずっと on の版だけ＝null（前と同じ）", allSinceMs("A", [{ switches: "A=on", first_seen_at: "2026-11-03T00:00:00Z" }], "2026-11-20") === null);
  t("版に1度も出ない物はコードの既定が入った日（JST の0時）", allSinceMs("Z", vers, "2026-11-20") === Date.parse("2026-11-20T00:00:00+09:00"));
  // 移した1・2本目: 今の読み手（!== "off"）と env の組すべてで同じ（入れ物の外・空の入れ物の中）
  for (const [name, fn] of [["BRAIN_RAG_STATE_FILTER", brainRagStateFilterOn], ["BRAIN_DIGEST_SITUATION", brainDigestSituationOn]] as const) {
    t(`移した ${name}: 入れ物の外で今の読み手と同じ（12通り）`, VALUES.every((v) => fn({ [name]: v }) === oldDefaultOn(v)));
    t(`移した ${name}: 空の入れ物の中でも同じ`, runWithSwitchStage({ conversationId: "c2", overrides: [], loadedAt: 0, fellBack: false }, () => VALUES.every((v) => fn({ [name]: v }) === oldDefaultOn(v))));
    t(`移した ${name}: 夜の見張りが off を書けば戻る`, runWithSwitchStage({ conversationId: "c3", overrides: [{ switch_name: name, stage: "off" }], loadedAt: 0, fellBack: false }, () => fn({ [name]: "on" })) === false);
  }
  // 2026-11-29 作業員A（#870）: 名簿は足していく物＝頭の8本の並びと、3本目から後が全部既定 off（足した物も既定 off）で見る（旧は名簿の全部の並びを1字ずつ見ていて、11/28 からの足しで外れていた）
  // 2026-12-05 作業員L 2代目（物件検索の束）: 本番の安全のために最初から all の物（作業員D の DB の読みの時間切れ）は既定 off の決まりの外
  // 2026-12-05 作業員D: resolve-area の名簿の駅を LLM の前に（RESOLVE_AREA_KNOWN_FIRST・駅を58個以上並べた列で realpro が0個になる穴の直し）も同じ
  // 2026-12-23 作業員W1（統括役の決め C）: SEARCH_MODE_BRAIN はコードの既定 all（表は 12/09 から all＝決まった段に揃えただけ）
  const SAFETY_ALL = new Set(["SEARCH_MODE_BRAIN", "CONDITION_TIERS_TIMEOUT", "RESOLVE_AREA_KNOWN_FIRST", "SEED_MAPS_KEEP_MARKS", "AREA_SPLIT_NAME_BOTH", "AREA_LISTED_WITH_PHRASES", "MEMO_LLM_STAFF_MASK", "AREA_BIKE_MINUTES_FIRST", "COMMUTE_MODE_GUARD", "AIX_EXAMPLE_BRAIN_SNAPSHOT", /* 12/16 W1: env だけで読んでいた既定 on（記録だけ・府外の網）を名簿へ＝動きは変えない */ "COMPANY_FACT_AREA_ALL_PREFS", "DESK_CARD_SCREENING_MORNING", "FC_RULE_CITE_RECORD", "LEDGER_LAG_WATCH", "LINE_WATCH_EVAL_V2", "OVERRIDE_WATCH_MORNING", "STAGE_UP_CANDIDATES_WATCH", "WRITER_PART_MARKS", /* 12/23 W2（統括役の頼み）: 毎朝の1枚の記録だけの1行（決めたのに届いていない数・LLM なし・動きは変えない）＝既定 all */ "KB_REACH_GAP_MORNING", /* 12/23 統括役: 毎朝の改善の共有（売上番長グループ・記録と知らせだけ・既定 all） */ "DAILY_IMPROVE_SHARE", /* 12/24 W1: cron の回の trigger を書く（記録だけ・既定 all・stage-coverage の落ち） */ "CRON_LOG_TRIGGER", /* 12/24 W2: 拡張の心拍の DB の締め切り 6秒（拡張は 8秒で切る＝見える事は同じ・返信の材料に触らない・既定 all） */ "EXT_SNAP_POLL_ABORT", /* 12/24 W1（統括役の頼み・414dc9d4 の線）: DeepSeek に出る本文の生年月日の伏せ・入口の統括の比べの名前の伏せ（個人情報の歯止め・既定 all） */ "ALT_BIRTHDATE_MASK", "CONDUCTOR_INTAKE_DS_MASK", /* 12/24 W1 午後（統括役・KB 31314d83 ②）: 返信の一致の物差し（記録だけ・ブレインの判断も文も変えない）＝既定 all */ "REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT", /* 12/24 W1（統括役の決め 12/24 15:42）: 第2の竹内の取り込みと問いの予想（記録だけ・LLM なし・返信と AIX は読まない）＝既定 all */ "SECOND_TAKEUCHI_IMPORT", "SECOND_TAKEUCHI_PREDICT", "SECOND_TAKEUCHI_POINTER_KEEP", /* 12/24 W1 晩（台帳 #1591・統括役の決め 1）: 夜の見張りの下げる線（記録だけ・段に書くのは ROLLOUT_WATCH=on の時だけ）＝既定 all */ "ROLLOUT_WATCH_SE_LINE", /* 01/01 統括役（#2236・KB ea6e70ef 竹内さん 11/27 の決め）: 夜の見張りの戻しの門を段の表で読む（見張りの戻しだけ・ブレインの材料と文は変えない）＝既定 all */ "ROLLOUT_WATCH_APPLY", /* 01/01 統括役（#2242・KB 47a264e1）: 竹内さんが答えた問いが指す行を柱の床の帯へ（台帳の並べだけ・ブレインの材料と文は変えない）＝既定 all */ "IMPORTANCE_FLOOR", /* 12/24 W1 晩（#1591・決め 3）: 見込みの物差しを見張りの番に（記録だけ）＝既定 all */ "FORECAST_WATCH_TURNS", /* 12/25 W1（#1662 の 3・提案タブ d29406b8 承認済み）: 持ち込みが無い時は ▶ のこちらの物件を【物件確認した】の物件名の先入れに＝本番の記録（画面の型＝物件あった／なかった）で当たり +2・新しく外れる 0・空で送った通に入る 0（10/28 の決めと統括役の承認どおり既定 all・件数は動かさない） */ "AIX_BROUGHT_OURS_EMPTY",
    /* 12/25 W2（#1682 決め2・統括役「はい」）: 第2の竹内の取り込みで押した AIX の1回＝1行（記録だけ・返信と AIX は読まない）＝既定 all */ "SECOND_TAKEUCHI_PRESS_ONCE",
    /* 12/25 W2（#992・統括役の決め 12/25）: 連携の地図の見張りが読む判断の記録の元を last_brain_meta に（見張りの数え方だけ・返信と AIX は読まない）＝既定 all */ "LINKAGE_META_FROM_LAST",
    /* 12/25 W2（統括役の決め (a)）: 統括の判断書 v1（記録だけ・返信と AIX は読まない）＝既定 all */ "CONDUCTOR_DECISION_RECORD",
    /* 12/27 W1（#1491・10/28 の決まり「悪化0を確かめた直しは既定を on」・統括役の頼み）: 試験 epf1227n 悪化0・良化3 で既定 all（読み込み時の定数＝表の行では戻らない・戻すのは本番 env の =off＋出し直し） */ "ESTIMATE_PROMISE_FIRST",
    /* 12/27 W1（#1793・10/28 の決まり・統括役の頼み）: 試験 nlc1227 p1〜p3＋取り直し nlc1227r 悪化0 で既定 all（段で読む＝表の行 off で戻る） */ "NEAR_OPINION_LINE_TO_COMPOSE",
    /* 12/28 統括役（#1711）: 申込までの地図の監査の番を全部の記録の番に（記録だけ・旧と新を4晩並べた後・返信と AIX は読まない）＝既定 all */ "ROUTE_PROGRESS_FULL_TURNS",
    /* 12/29 W2（#2025 の済みの線「既定 on」・10/28 の決まり）: 判断の記録の digest に aat・cmb（記録だけ・ブレインの材料・返信・AIX は読まない・本番は表で 12/28 19時台から all）＝既定 all */ "BRAIN_DIGEST_AFTER_AIX_TEMPLATE",
    /* 12/31 4時台 W1（台帳 #2003 L2 の3段目の戻すスイッチ・統括役 12/30 20時台の頼み・21時台の決め「既定は on」）: 地図の段の列を later・turn_at つきで読む今の形（68b6d3940）が既定＝off で前の URL に戻す口（置き場に置くのは既定 off の BRAIN_ROUTE_FIT の番だけ）＝既定 all */ "NEAR_MAP_COLS_LATER_READ"]); // 12/11 C: 竹内さんの決め（自転車の語順・通勤の欄の出口）と F の記録だけの控えは既定 on のまま段で読む // 12/08 SEED_MAPS_KEEP_MARKS は駅の表の印を守る安全の物（既定 all）／12/08 夕 AREA_SPLIT_NAME_BOTH・AREA_LISTED_WITH_PHRASES は統括役の決め「決定論の直し・乗った後は既定 on」（off で前の形に戻す口）／12/10 MEMO_LLM_STAFF_MASK は DeepSeek に渡す前に伏せる安全の物（既定 all）
  t("名簿: 移した2本（既定 all）＋足した物は全部既定 off・名前の重なり無し", STAGED_SWITCHES.map((r) => r.name).slice(0, 8).join() === "BRAIN_RAG_STATE_FILTER,BRAIN_DIGEST_SITUATION,AFTER_DECISION_RECORDS,PICKUP_SPEC_SHARED,SEARCH_CONDITION_VIEW,SHADOW_REACH,CHECK_NOW_POSSIBLE_LINE,PICKUP_FIT_NOW_LINE" && STAGED_SWITCHES.slice(0, 2).every((r) => r.defaultStage.kind === "all") && STAGED_SWITCHES.slice(2).every((r) => r.defaultStage.kind === "off" || SAFETY_ALL.has(r.name)) && new Set(STAGED_SWITCHES.map((r) => r.name)).size === STAGED_SWITCHES.length);
  t("見張りの名簿に入る（本番の env=on）", watchedSwitches({ BRAIN_RAG_STATE_FILTER: "on", BRAIN_DIGEST_SITUATION: "on" }, STAGED_SWITCHES).filter((n) => !SAFETY_ALL.has(n)).join() === "BRAIN_DIGEST_SITUATION,BRAIN_RAG_STATE_FILTER");
  // 2026-11-29 作業員L（#870）: 移した L の7本（既定 off）: 今の読み手（=== "on"）と env の組すべてで同じ・夜の見張りが off を書けば戻る・名簿に既定 off で入る
  for (const [name, fn] of [["BRAIN_CLOSED_THANKS_NO_REPLY", closedThanksNoReplyOn], ["BRAIN_FAR_OTHER_FIRST", farOtherFirstOn], ["BRAIN_LAYOUT_ASK_TEMPORARY", layoutAskTemporaryOn], ["BRAIN_SEVEN_FIELDS", brainSevenOn], ["INFO_FILL_MAP", infoFillMapOn], ["SITUATION_TIMELINE_WIDE", situationTimelineWideOn], ["TWO_STAGE_SCREENING_NO_REWRITE", screeningNoRewriteEnabled], ["PROMISE_CHECK_NO_SENT_CLOSE", promiseCheckNoSentCloseOn], ["PROMISE_CALL_VIEW_FULFIL", promiseCallViewFulfilOn]] as const) {
    t(`移した ${name}: 入れ物の外で今の読み手と同じ（12通り）`, VALUES.every((v) => fn({ [name]: v }) === oldDefaultOff(v)));
    t(`移した ${name}: 空の入れ物の中でも同じ`, runWithSwitchStage({ conversationId: "c2", overrides: [], loadedAt: 0, fellBack: false }, () => VALUES.every((v) => fn({ [name]: v }) === oldDefaultOff(v))));
    // 2026-12-23 作業員W1（統括役の決め C）: 読み込み時の定数（loadTimeOnly・BRAIN_SEVEN_FIELDS）は表を見ない＝表の off は効かない（戻すのは env）。夜の見張りも表に書かない（rollout-watch の loadTimeOnlyRefusal）
    if (STAGED_SWITCHES.find((r) => r.name === name)?.loadTimeOnly) t(`移した ${name}: 読み込み時の定数＝表の off は効かない（戻すのは env）`, runWithSwitchStage({ conversationId: "c3", overrides: [{ switch_name: name, stage: "off" }], loadedAt: 0, fellBack: false }, () => fn({ [name]: "on" })) === true);
    else t(`移した ${name}: 夜の見張りが off を書けば戻る`, runWithSwitchStage({ conversationId: "c3", overrides: [{ switch_name: name, stage: "off" }], loadedAt: 0, fellBack: false }, () => fn({ [name]: "on" })) === false);
    t(`移した ${name}: 名簿に既定 off で入る`, STAGED_SWITCHES.some((r) => r.name === name && r.defaultStage.kind === "off"));
  }
  console.log(`switch-stage: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
