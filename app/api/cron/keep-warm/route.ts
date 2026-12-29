import { NextRequest, NextResponse } from "next/server";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { supabase } from "@/app/lib/supabase-server";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";
import { createGenerationModel, REPLY_GENERATION_MODEL } from "@/app/lib/reply-generation-model";
import { LLM_ACTION_HEADER } from "@/app/lib/llm-usage-recorder";
import { selectWarmTargets, KEEP_WARM_DEFAULTS, KEEP_WARM_TAIL_TEXT, KEEP_WARM_BUSY, isBusyHourJst, countSameJstHour, type WarmBlock, type WarmPrefixRow } from "@/app/lib/reply-warm-prefix";
import { stagedOn, STAGE_OFF, loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage";
import { claudePriceOf } from "@/app/lib/llm-price";
import { overLineWarmSkipNow } from "@/app/lib/llm-budget-route-server";

// ── keep-warm: 返信生成のプロンプトキャッシュを温め続ける（10分毎）──────────────────
// 2026-09-17 竹内（返信生成の keep-warm）: /api/generate-reply の本体（Sonnet 5・system 2＋human 2 の cache_control 1h）は hit 93% だが、
//   直前の呼び出しから 62〜643 分空くと TTL が切れて全書き直し（≈115k×2.0 ≈ $0.7）になる（7日実測: 3日で14回・週 ≈$22）。
//   Anthropic のキャッシュは読むたびに TTL が延びるので、generate-reply が実際に送った prefix（llm_warm_prefixes・app/lib/reply-warm-prefix.ts）を
//   同じ ChatAnthropic の設定（app/lib/reply-generation-model.ts）で読み直す（1回 read ≈105k ≈ $0.03・全書き直しの 1/20）。
//   費用の暴走は型で防ぐ: 直近5時間に実際に使われ・2回以上使われた変種のうち最近の上位3変種だけ・1 prefix あたり40〜55分に1回・1回で最大4件・JST 7〜24時以外は何もしない。
//   読み直し自体は「使われた」と数えない（use_count / last_used_at は generate-reply の実リクエストだけが進める）。
//   効いたかは llm_usage_logs（action = 'keep-warm' の行: cache_read ≈105k・cache_write 0／その後の generate-reply の cache_read）で見る。
//
// 2026-09-19 竹内「KEEP_WARM とめるようにおねがい」→ **既定オフ**にした（開くのは KEEP_WARM=on の一語だけ）。
//   止めた理由は「返信文が DeepSeek に移ったから」ではない（自動返信・申込以降は Claude のままなので対象は残っている。
//   9/19 実測で Claude 23件／DeepSeek 15件）。実測で割に合わなくなったため:
//   ・払う額: 10分毎の読み直しで cache_read ≈11万/日 ＝ **$0.74/日（月$22相当）**。呼び出し件数に関係なく固定でかかる
//   ・取り戻す額: 全書き直し（cache_write≥50k）の費用は 前2日 $0.0355/回 → 後3日 $0.0277/回 ＝ **$0.44/日**
//   ・差し引きマイナス。さらに DeepSeek へ移すほど Claude の呼び出しが減り、固定費だけが残って不利になる
//   ※ 上の「週≈$22 の節約」は導入時の見込みで、実測では出ていない。平均のキャッシュ一致率では測れない
//     （一致率は keep-warm の前後で 73.8→72.4% と変わらない。測るのは全書き直しの件数と額の方）
//   戻す時は環境変数 KEEP_WARM=on。時間帯は KEEP_WARM_HOURS_JST（既定 "7-24"）
//   llm_warm_prefixes への記録（generate-reply 側）は止めていないので、on にすればその場で効く
//   反証で見つかった穴の直し（同日）:
//   - claim を先にする: last_warmed_at / warm_count を invoke の前に書き（前回の値と一致した時だけ）、書けなければ読まない。
//     invoke の後に update すると、update の失敗・maxDuration 超過で同じ行が10分毎に due になり続ける（費用ゼロ側に倒す）
//   - maxRetries 0・経過 40s で打ち切り: 45s timeout × 再試行 × 直列4件が maxDuration 60s を超えて finishCronLog に届かないのを防ぐ
//   - 丸ごと冷えていた（cache_read 0・cache_write >0）行は retired_at を書いて候補から外し、以降の行も止める（他の行も冷えている可能性が高く、書き込みは次の実リクエストに任せる方が安い）

export const maxDuration = 60;

/** 1回の cron で読み直す最大件数（費用の上限 ≈ 4 × $0.03）。selectWarmTargets の maxPerRun と同じ物 */
const MAX_WARM_PER_RUN = KEEP_WARM_DEFAULTS.maxPerRun;
/** DB から候補を引く件数（selectWarmTargets が 40分ルール・件数で絞る） */
const CANDIDATE_LIMIT = 20;
/** 読み直しの返事は「.」だけでよい（max_tokens はキャッシュの鍵に入らない） */
const WARM_MAX_TOKENS = 4;
/** ループの経過時間の上限（maxDuration 60s の内側で finishCronLog を確実に呼ぶ） */
const RUN_BUDGET_MS = 40_000;
/** これ以上の cache_write は「丸ごと冷えていた」（system 36k＋human 25k の全書き込み ≈115k。human 側だけの部分書き込みは ≈25k） */
const COLD_WRITE_TOKENS = 50_000;

type WarmRow = WarmPrefixRow & { model: string; system_blocks: WarmBlock[]; human_blocks: WarmBlock[]; chars: number | null; warm_count: number | null };

/** 応答の usage（LangChain は API の usage を response_metadata.usage にそのまま残す。無ければ usage_metadata.input_token_details） */
function readUsage(res: unknown): { cache_read: number; cache_write: number; input: number } {
  const r = res as { response_metadata?: { usage?: Record<string, unknown> }; usage_metadata?: { input_tokens?: number; input_token_details?: { cache_read?: number; cache_creation?: number } } } | null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const meta = r?.response_metadata?.usage;
  if (meta) return { cache_read: n(meta.cache_read_input_tokens), cache_write: n(meta.cache_creation_input_tokens), input: n(meta.input_tokens) };
  const d = r?.usage_metadata?.input_token_details;
  return { cache_read: n(d?.cache_read), cache_write: n(d?.cache_creation), input: n(r?.usage_metadata?.input_tokens) };
}

/**
 * 読み直す前に last_warmed_at / warm_count を進める（claim）。前回の last_warmed_at と一致した行だけ更新するので、
 * 重なった cron が同じ行を2回読まない。1行も更新できなければ false（読まない）
 */
async function claimWarm(row: WarmRow, nowIso: string): Promise<boolean> {
  let q = supabase.from("llm_warm_prefixes")
    .update({ last_warmed_at: nowIso, warm_count: (row.warm_count ?? 0) + 1 })
    .eq("hash", row.hash);
  q = row.last_warmed_at ? q.eq("last_warmed_at", row.last_warmed_at) : q.is("last_warmed_at", null);
  const { data, error } = await q.select("hash");
  if (error) { console.warn("[keep-warm] claim failed:", row.hash, error.message); return false; }
  return Array.isArray(data) && data.length > 0;
}

/**
 * 今の JST の時が込むか（KEEP_WARM_BUSY）。書き手＝返信の生成（route /api/generate-reply・Sonnet 5 系）の直近7日の呼び出しの時刻だけを読む（1日 数十件・軽い読み）。
 *   読めない時は決まった表（KEEP_WARM_BUSY.tableJst）
 */
async function busyNow(nowMs: number): Promise<{ busy: boolean; perDay: number | null; source: "count" | "table" }> {
  const from = new Date(nowMs - KEEP_WARM_BUSY.days * 86_400_000).toISOString();
  const { data, error } = await supabase.from("llm_usage_logs").select("created_at")
    .gte("created_at", from).eq("route", "/api/generate-reply").like("model", "claude-sonnet-5%").limit(5000);
  if (error) { console.warn("[keep-warm] busy count failed:", error.message); return isBusyHourJst(nowMs, null); }
  return isBusyHourJst(nowMs, countSameJstHour((data ?? []).map((r: { created_at: string }) => r.created_at), nowMs));
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  // 既定オフ。開くのは "on" の一語だけ（true / 1 では開かない＝他のフラグのコピペで意図せず動かない）
  // 2026-12-05 作業員D（竹内さんの決め 12/05 朝・KB d6391352）: KEEP_WARM_BUSY（段階で読む・既定 off）は、書き手の呼び出しが
  //   1時間に1回以上ある込む時間帯だけ温める（直近7日の同じ JST の時の数・読めない時は表 9〜19時）。KEEP_WARM=on は今まで通り時間帯の全部
  // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）:
  //   10分ごとの cron は控え（5分）より間が空く＝KEEP_WARM_BUSY が入れ物の外で表を読めず env だけだった（本番ログ 12/23: 6/約16回）。表を読んで入れ物に入ってから段を読む
  enterSwitchStage(await loadSwitchStageCtx(null));
  const envOn = (process.env.KEEP_WARM ?? "").trim() === "on";
  const busyOn = !envOn && stagedOn("KEEP_WARM_BUSY", process.env, STAGE_OFF);
  if (!envOn && !busyOn) {
    return NextResponse.json({ ok: true, warmed: [], skipped: 0, reason: "disabled(既定オフ・KEEP_WARM=on か KEEP_WARM_BUSY で開く)" });
  }
  const nowMs = Date.now();
  // 2026-12-29 統括役（台帳 #2086・流れの点検 ⑧ の赤「止まっている 1（keep-warm 最後 12-29 19:20・いつもは10分ごと）」）:
  //   込まない時間の見送り（not_busy）も、記録を始めてから返す（ok・理由つき）。12/27 は「not_busy は前から決まった見送りなので
  //   記録の前のまま（stall-detectors の同じ時刻の見方が扱う）」としたが、込む時間は直近7日の書き手（Sonnet）の呼び出しの数で決まり、
  //   12/27 に本番の書き手が OpenAI に替わってから日ごとに狭くなる（本番の cron_run_logs: 12/28 は 20時台まで・12/29 は 19:20 まで）。
  //   前の日の同じ時刻と比べる見方では「止まった」に見える＝見送りも記録すれば、10分ごとに動いている事が残る。
  //   disabled（KEEP_WARM と KEEP_WARM_BUSY の両方 off＝ずっと止めた物）だけは記録の前のまま（stale-runs の既定オフの名簿が扱う）。
  //   試験 app/lib/__tests__/cron-over-line-logged.test.ts（込まない時の見送りも記録の後）
  const runLogId = await startCronLog("keep-warm");
  if (busyOn) {
    const busy = await busyNow(nowMs);
    console.log(JSON.stringify({ tag: "keep-warm:busy", hour_jst: new Date(nowMs + 9 * 3_600_000).getUTCHours(), per_day: busy.perDay, source: busy.source, busy: busy.busy }));
    if (!busy.busy) {
      await finishCronLog(runLogId, true, { warmed: 0, skipped: 0, reason: "not_busy", per_day: busy.perDay, source: busy.source });
      return NextResponse.json({ ok: true, warmed: [], skipped: 0, reason: `not_busy(${busy.perDay ?? "表"}回/時)` });
    }
  }

  // 2026-12-25 作業員W1（台帳 #1679）: Claude の線を越えて本物の書き手が OpenAI に回っている間は Claude の前置きを読み直さない（読まれない）
  // 2026-12-27 統括役（#1888 止まりの型・見張りの誤った赤）: 線を越えた見送りは記録を始めてから返す（ok・理由つき）。
  //   前は記録の前に返していたので、12/27 12:50 に Claude の今月の使用が線を越えた後、10分ごとに動いているのに cron_run_logs が
  //   空になり、流れの点検が「止まっている（keep-warm 最後 12:50）」と赤にした。disabled・not_busy は前から決まった見送り
  //   （stale-runs の既定オフ・stall-detectors の同じ時刻の見方が扱う）なので記録の前のまま。途中でお金の線が変わって黙る道だけを記録する。
  //   → 12/29 に not_busy も記録の後へ移した（上の 12/29 の注）。記録は上で始めている。
  //   試験 app/lib/__tests__/cron-over-line-logged.test.ts（線で見送る道は記録の後）
  const ol = await overLineWarmSkipNow(supabase, nowMs).catch(() => ({ skip: false, why: "error" }));
  if (ol.skip) {
    await finishCronLog(runLogId, true, { warmed: 0, skipped: 0, reason: "over_line_openai", why: ol.why });
    return NextResponse.json({ ok: true, warmed: [], skipped: 0, reason: "over_line_openai" });
  }
  const hoursJst = process.env.KEEP_WARM_HOURS_JST || KEEP_WARM_DEFAULTS.hoursJst;

  try {
    const recentCutoff = new Date(nowMs - KEEP_WARM_DEFAULTS.recentHours * 3_600_000).toISOString();
    const { data, error } = await supabase
      .from("llm_warm_prefixes")
      .select("hash, model, system_blocks, human_blocks, chars, use_count, last_used_at, last_warmed_at, warm_count, retired_at, sys0_hash")
      // モデルを変えたら古い prefix は鍵が合わない（別のキャッシュを温めるだけ）ので今のモデルの行だけ
      .eq("model", REPLY_GENERATION_MODEL)
      // 2026-09-24: ブレインの温め（brain-sweep）が claim 用に同じ表へ 'brain:'+sys_key_full の行を置く（model も同じ "claude-sonnet-5"）。
      //   use_count 0 で minUseCount に落ちるが、型でも混ぜない（use_count の既定が変わっても返信生成の温めがブレインの行を拾わない）
      .not("hash", "like", "brain:%")
      // 2026-09-29: 最終チェック・お客様の要約・次の一手の温め（prefix-warm-server）の claim 行（'warm:'+名札+鍵）も型で混ぜない
      .not("hash", "like", "warm:%")
      // 2026-10-02: お客様ごとの温め（cache-warm-switch-server）の行（'convwarm:'+会話id・ブレインの前置き）も混ぜない
      .not("hash", "like", "convwarm:%")
      .gte("last_used_at", recentCutoff)
      .gte("use_count", KEEP_WARM_DEFAULTS.minUseCount)
      .order("last_used_at", { ascending: false })
      .limit(CANDIDATE_LIMIT);
    if (error) {
      await finishCronLog(runLogId, false, undefined, error.message);
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    const rows = (data ?? []) as WarmRow[];
    // retired（丸ごと冷えていた）・sys0_hash 違い（デプロイで死んだ行）・上位3変種・40〜55分の窓 は selectWarmTargets（純関数）が絞る
    const { targets, reason } = selectWarmTargets(rows, nowMs, { hoursJst, maxPerRun: MAX_WARM_PER_RUN });
    const skipped = rows.length - targets.length;
    if (targets.length === 0) {
      await finishCronLog(runLogId, true, { warmed: 0, skipped, reason });
      return NextResponse.json({ ok: true, warmed: [], skipped, reason });
    }

    // 同じ設定の ChatAnthropic（鍵＝model・thinking・ブロック配列）。max_tokens だけ絞り・再試行なし・印（action=keep-warm）を fetch に付ける
    const model = createGenerationModel({ maxTokens: WARM_MAX_TOKENS, maxRetries: 0, defaultHeaders: { [LLM_ACTION_HEADER]: "keep-warm" } });
    const warmed: Array<{ hash: string; cache_read: number; cache_write: number; error?: string }> = [];
    let stoppedReason: string | null = null;
    // 直列（同じ prefix を同時に書かない・1件 ≈ 5〜10s × 最大4件 < RUN_BUDGET_MS 40s < maxDuration 60s）
    for (const t of targets) {
      if (Date.now() - nowMs > RUN_BUDGET_MS) { stoppedReason = "time_budget"; break; }
      const row = rows.find((r) => r.hash === t.hash);
      if (!row || !Array.isArray(row.system_blocks) || !Array.isArray(row.human_blocks)) continue;
      // claim できなければ読まない（重なった cron・DB の一時エラー → 費用ゼロ側に倒す）
      if (!(await claimWarm(row, new Date().toISOString()))) { warmed.push({ hash: row.hash, cache_read: 0, cache_write: 0, error: "claim_failed" }); continue; }
      const messages = [
        new SystemMessage({ content: row.system_blocks }),
        new HumanMessage({ content: [...row.human_blocks, { type: "text", text: KEEP_WARM_TAIL_TEXT }] }),
      ];
      try {
        const res = await model.invoke(messages);
        const u = readUsage(res);
        warmed.push({ hash: row.hash, cache_read: u.cache_read, cache_write: u.cache_write });
        if (u.cache_write > 0) {
          // 書き直しになった＝40〜55分の窓が破れている印（cron の遅延で 1h 超・鍵がずれた・プロンプトが変わって死んだ行 等）
          console.warn(JSON.stringify({ tag: "keep-warm:cache-write", hash: row.hash, cache_write: u.cache_write, cache_read: u.cache_read, last_used_at: row.last_used_at, last_warmed_at: row.last_warmed_at }));
        }
        if ((u.cache_read === 0 && u.cache_write > 0) || u.cache_write > COLD_WRITE_TOKENS) {
          // 丸ごと冷えていた → 実リクエストが来る（last_used_at > retired_at）まで候補から外し、以降の行も止める
          const { error: rtErr } = await supabase.from("llm_warm_prefixes").update({ retired_at: new Date().toISOString() }).eq("hash", row.hash);
          if (rtErr) console.warn("[keep-warm] retire failed:", row.hash, rtErr.message);
          stoppedReason = "cold_prefix";
          break;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.warn("[keep-warm] invoke failed:", row.hash, msg);
        warmed.push({ hash: row.hash, cache_read: 0, cache_write: 0, error: msg.slice(0, 200) });
      }
    }

    // 2026-12-05: 温めの回数と費用をログで数える（mode＝env の全部／busy の込む時間帯だけ・usd＝読み×0.1倍＋1h 書き×2倍の入力単価）
    const pr = claudePriceOf(REPLY_GENERATION_MODEL);
    const rk = warmed.reduce((n, w) => n + w.cache_read, 0), wk = warmed.reduce((n, w) => n + w.cache_write, 0);
    const usd = pr ? +((rk * pr.read + wk * pr.write1h) / 1_000_000).toFixed(4) : null;
    console.log(JSON.stringify({ tag: "keep-warm:done", mode: envOn ? "env" : "busy", warmed: warmed.length, skipped, stopped: stoppedReason, cache_read: rk, cache_write: wk, usd }));
    const result = { warmed, skipped, reason: stoppedReason };
    await finishCronLog(runLogId, true, { warmed: warmed.length, skipped, stopped: stoppedReason, errors: warmed.filter((w) => w.error).length, cache_write_total: warmed.reduce((n, w) => n + w.cache_write, 0) });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await finishCronLog(runLogId, false, undefined, msg);
    return NextResponse.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}
