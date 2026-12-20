import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import {
  pendingSourceOrFilter, pickClaimable, deferForRealproNotReady, notForThisInstall,
} from "@/app/lib/automation-sources";
import { closeExpiredPending } from "@/app/lib/automation-expire";
import { claimExtVersion, claimInstallId, isMissingColumnError } from "@/app/lib/extension-snapshots";
import { extVersionGate, cancelPendingWhilePaused } from "@/app/lib/automation-pause-gate";
import { PENDING_PICK_COLS, shouldSweepNow, claimedCommandOut } from "@/app/lib/automation-pending-light";
import { stagedOn } from "@/app/lib/switch-stage";

// 2026-12-20 作業員W2（AUTOMATION_PENDING_LIGHT・既定 off）: 片付けを同じ実体の中で1分に1回にするための前回の時刻
let lastSweepMs: number | null = null;

export async function GET(req: NextRequest) {
  // 修正10: 共有シークレット認証（AUTOMATION_API_KEY 設定時のみ強制。未設定なら従来通り許可）
  const apiKey = process.env.AUTOMATION_API_KEY;
  if (apiKey && req.headers.get("x-automation-key") !== apiKey) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 障害修正: SUPABASE_SERVICE_ROLE_KEY 未設定でも空500クラッシュせず、
  // anon キーへフォールバック（automation_commands は RLS 無効のため機能同等）。
  // 両方欠落時は明示的な JSON エラーを返して障害を可視化する。
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json(
      { error: "server misconfigured: SUPABASE_SERVICE_ROLE_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY missing" },
      { status: 500 }
    );
  }
  const supabase = createClient(supabaseUrl, supabaseKey);

  // 2026-11-10 竹内さん「古い版をサーバーで断る＋16件は残す」: 拾いに来た拡張の版（x-ext-version）が最小の版
  //   （AUTOMATION_MIN_EXT_VERSION・既定 2.5.77＝GUIDE_ONLY の入った版・off で見ない）より古い・無い時は、何もせず指示を渡さない
  //   （pending のまま・取り消さない・30分の戻しもしない）。2.5.77 より前の拡張は止めの印を外すと昔の自動の動きで拾うため（app/lib/automation-pause-gate.ts）
  {
    const vg = extVersionGate(req.headers.get("x-ext-version"));
    if (!vg.ok) {
      console.log(JSON.stringify({ tag: "automation-pending:ext-refused", reason: vg.reason, got: vg.got, min: vg.min, install: claimInstallId(req.headers.get("x-ext-install"))?.slice(0, 8) ?? null }));
      return NextResponse.json({ command: null, refused: vg.reason, min_ext_version: vg.min, ext_version: vg.got, message: vg.message });
    }
  }

  // 2026-10-01 竹内「いっかい今はとめておく」: 拡張の自動の物件検索を一時停止（automation_settings.paused）。
  //   自動便・AIX・自動の広げて・Web の一括、どこから積まれた指示も拡張はここからしか受け取らない＝ここ1か所で全部止まる。
  //   再開は DB の1行（UPDATE automation_settings SET paused=false）。読めない時（表が無い）は止めない＝今まで通り
  {
    const { data: st } = await supabase.from("automation_settings").select("paused").eq("id", 1).maybeSingle();
    if ((st as { paused?: boolean } | null)?.paused) {
      // 2026-10-02 v2.5.69: 一時停止の間に積まれた指示（AIX の一括・Web の一括・広げて・見張り 等）は取り消す。
      //   残しておくと再開した瞬間に溜まった分がまとめて走る（10/02 夕方に一時停止中なのに3件たまっていた）。
      //   積む側（trigger・aix-action-items・screen-watch・widen-chain・cron）は何か所もあるので、受け取る口のここ1か所で片付ける
      // 2026-11-10 竹内さん「16件は残す」: 今は取り消さない（積む側が止めの印の間は積まない＝automation-pause-gate の mayEnqueueAutomation）。
      //   昔の動き（取り消す）は AUTOMATION_PAUSE_CANCEL_PENDING=on
      if (!cancelPendingWhilePaused()) return NextResponse.json({ command: null, paused: true, cancelled_while_paused: 0 });
      const { data: dropped } = await supabase.from("automation_commands")
        .update({ status: "cancelled" })
        .eq("status", "pending")
        .select("id");
      return NextResponse.json({ command: null, paused: true, cancelled_while_paused: (dropped ?? []).length });
    }
  }

  // 修正2: サーバー側ウォッチドッグ — running のまま30分以上放置されたコマンドを pending に戻す
  // （拡張SWクラッシュ等でコマンドが永久に running のまま止まるのを防ぐ）
  // 2026-09-30 picked_up_at は拡張の心拍（/api/automation/update の heartbeat・お客様ごとの進み）で新しくなる＝動いている長い命令は戻さない
  // 2026-12-20 作業員W2（AUTOMATION_PENDING_LIGHT・既定 off）: on の時は戻しと期限切れの片付けを1分に1回（automation-pending-light.ts）
  const light = stagedOn("AUTOMATION_PENDING_LIGHT");
  const sweep = !light || shouldSweepNow(lastSweepMs, Date.now());
  if (sweep) lastSweepMs = Date.now();
  if (sweep) {
    const staleBefore = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { error: staleErr } = await supabase
      .from("automation_commands")
      .update({ status: "pending", picked_up_at: null })
      .eq("status", "running")
      .lt("picked_up_at", staleBefore);
    if (staleErr) {
      console.warn("[automation/pending] stale-running reset error:", staleErr.message);
    }
  }

  // 2026-09-12 竹内方針「AIXモード」: AIX 由来（payload.source="aix"）の自動検索コマンドは、
  //   拡張の AIX ボタンを ON にしている PC（?aix=1）だけに渡す。OFF の PC には渡さない（pending のまま残る）。
  //   どの PC も AIX モードにしないまま 3時間経ったものは error で閉じる（古い指示で後から検索しない）。
  //   2026-09-19 竹内「拡張ツールAIXモードにしている場合、毎日11:00に…17:00に…」:
  //   時刻起動の自動検索（payload.source="auto_schedule"・/api/cron/auto-property-search が積む）も同じ扱いにする。
  //   AIX モードの PC だけが実行し、誰も AIX モードでなければ3時間で閉じる（古い指示で後から検索しない）。
  //   2026-09-25 竹内「チェックした物の一括検索。拡張ツールでブレインモードに選択していたら連動して検索。ブレインモードのみで連動」:
  //   ウェブの AIXツールの一括検索（payload.source="web_brain"）は、拡張のブレインが ON の PC（?brain=1・🧠×スタッフは付けない）だけに渡す。
  //   どの PC もブレインでないまま 3時間経ったものは error で閉じる。拾い手の決まりは app/lib/automation-sources.ts の1か所
  const aixMode = req.nextUrl.searchParams.get("aix") === "1";
  const brainMode = req.nextUrl.searchParams.get("brain") === "1";
  // v2.5.48: リアプロのタブが検索の画面でない PC（?rp=0）には、リアプロを含む手の命令を少しの間渡さない（deferForRealproNotReady）
  const rpReady = req.nextUrl.searchParams.get("rp") !== "0";
  const nowMs = Date.now();
  // 2026-09-27 竹内「開始時間を毎日ランダムに」: 3時間は payload.not_before（あれば）から数える（isPickerWaitExpired）。
  //   not_before は積んだ時刻より後なので、積んだ時刻が3時間より前の物だけを候補に取り、JS で決める
  // 2026-09-30 自動便は60人×1人1命令を1台が順に拾う（1人 約7〜9分）: 拾い手が動いている間は「前の人が終わってから」3時間を数える
  //   （同じ出どころの命令の最後の picked_up_at・completed_at。isPickerWaitExpired）。拾い手がいない時は今まで通り not_before から3時間で閉じる
  // 2026-12-05 閉じる決まり（3時間の AIX・自動便・web_brain／前の日の自動便）は app/lib/automation-expire.ts の1か所に移した。
  //   同じ決まりを cron（/api/cron/search-audit-sweep）からも回す（拾い手の PC が来ない間も pending を溜めない）。
  //   2026-11-14 竹内さん「日ごとにやるから前日にできていなくても持ち越さない」＝前の日の自動便はその場で閉じる（cancelled）も同じ関数の中
  if (sweep) await closeExpiredPending(supabase, { nowMs, rounds: 1, logTag: "automation-pending:expire" });

  let pendingQuery = supabase
    .from("automation_commands")
    .select("*")
    .eq("status", "pending");
  // 細い列は文字列の型で渡す（PostgREST の型の読み取りを固定の "*" のままにする＝行の型は今まで通り）
  if (light) pendingQuery = supabase.from("automation_commands").select((PENDING_PICK_COLS as string) as "*").eq("status", "pending");
  const sourceFilter = pendingSourceOrFilter({ aix: aixMode, brain: brainMode });
  if (sourceFilter) pendingQuery = pendingQuery.or(sourceFilter);
  // 2026-09-27: not_before（自動便の開始時刻）より前の物は渡さない。古い順に見て、今渡してよい最初の1件
  //   （自動便は1回に最大60件×午前と午後・時刻待ちの物の後ろに積まれた手動の検索が埋もれないよう多めに取る）
  const { data: commands, error: selErr } = await pendingQuery
    .order("created_at", { ascending: true })
    .limit(200);

  if (selErr) {
    return NextResponse.json({ error: selErr.message }, { status: 500 });
  }
  // 2026-09-30 今渡してよい物の中で自動便でない物（手の検索・AIX・広げての続き）を先に（自動便60人の後ろで何時間も待たせない・pickClaimable）
  // 2026-09-30 拾う PC を指定した命令（payload.target_install）は、その PC にだけ渡す（notForThisInstall）
  const askInstall = claimInstallId(req.headers.get("x-ext-install"));
  const cmd = pickClaimable((commands ?? []).filter((c) => !deferForRealproNotReady(c, { rpReady }, nowMs) && !notForThisInstall(c, askInstall)), nowMs);
  if (!cmd) {
    return NextResponse.json({ command: null });
  }

  // 修正3: 条件付きUPDATE + .select() で claim 成功を確認する。
  // 複数PCが同時にポーリングした場合、先に claim した方だけが実行権を得る。
  // 0行更新（= 他のPCが先に claim 済み）なら command: null を返して二重実行を防ぐ。
  // 2026-09-29 拾った拡張の版と PC（x-ext-version / x-ext-install・v2.5.40 から）を行に残す。
  //   9/29 16:32 の午後の便の見送りは v2.5.38 より前の拡張だったが、版の記録が search_audits にしか無く後から推すしかなかった。
  //   列（picked_ext_version / picked_install_id）がまだ無い DB でも claim を止めない（列が無いと言われたら版なしで claim し直す）
  const extVersion = claimExtVersion(req.headers.get("x-ext-version"));
  const extInstall = claimInstallId(req.headers.get("x-ext-install"));
  const claimUpdate: Record<string, unknown> = { status: "running", picked_up_at: new Date().toISOString() };
  if (extVersion) claimUpdate.picked_ext_version = extVersion;
  if (extInstall) claimUpdate.picked_install_id = extInstall;
  let { data: claimed, error: updErr } = await supabase
    .from("automation_commands")
    .update(claimUpdate)
    .eq("id", cmd.id)
    .eq("status", "pending")
    .select();
  if (updErr && (extVersion || extInstall) && isMissingColumnError(updErr)) {
    console.warn("[automation/pending] picked_ext_version の列が無い → 版なしで claim（migrate-schema を流すと残る）:", updErr.message);
    ({ data: claimed, error: updErr } = await supabase
      .from("automation_commands")
      .update({ status: "running", picked_up_at: claimUpdate.picked_up_at })
      .eq("id", cmd.id)
      .eq("status", "pending")
      .select());
  }

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }
  if (!claimed || claimed.length === 0) {
    return NextResponse.json({ command: null });
  }

  // 2026-12-20 作業員W2: 細い列で選んだ時は、拾った行（update().select() の全部の列）に重ねて返す＝拡張に届く中身は今まで通り
  if (light) return NextResponse.json({ command: claimedCommandOut(cmd as unknown as Record<string, unknown>, (claimed[0] ?? null) as Record<string, unknown> | null) });
  return NextResponse.json({ command: { ...cmd, status: "running" } });
}
