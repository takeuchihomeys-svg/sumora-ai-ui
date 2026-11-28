/**
 * 読み込みの帳簿を集計する（2.8.329・竹内さん「同じのが大量に入って固まっていないか」を数字で見る）。
 *
 * 見るもの（search_audits.steps の印）:
 *   dl:load       … 頁の読み込み1回（押した／読み直し／戻る・同じ住所を30秒内に再読込）
 *   dl:load_sum   … 客の完了ごとの読み込みの数（理由別）
 *   tab_reload    … 拡張が読み直した理由（トップへ移るか・同じ画面を読み直すか）
 *   dl:perf_nav   … 頁の読み込みの内訳（返事待ち・組み立て）
 *   dl:perf_loaf  … 画面が止まった長い描画（原因のファイル別）
 *
 * 使い方: npx tsx --env-file=.env.local scripts/load-report.ts [--days=7] [--limit=200]
 *   ※ 営業時間（JST 9〜22時）は小分け（既定 200 件）だけ読む。全件は読まない。
 *   ※ 点検の steps は1回120件で切られる。数は下限（実際はこれより多いことがある）。
 */
import { createClient } from "@supabase/supabase-js";

const arg = (k: string, d: string) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const days = Math.max(1, Number(arg("days", "7")) || 7);
const limit = Math.min(1000, Math.max(1, Number(arg("limit", "200")) || 200));

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
);

type Step = { k?: string; d?: string; at?: number };

const pickKind = (d: string) => {
  if (d.startsWith("押した")) return "押した";
  if (d.startsWith("読み直し")) return "読み直し";
  if (d.startsWith("戻る")) return "戻る";
  return "その他";
};

(async () => {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const { data, error } = await sb
    .from("search_audits")
    .select("id, created_at, steps")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("読めませんでした:", error.message);
    process.exit(1);
  }

  const totals = { runs: 0, runsWithLoad: 0, loads: 0, dup: 0, 押した: 0, 読み直し: 0, 戻る: 0, その他: 0, tabReloadTop: 0, tabReloadSame: 0, tabReloadOther: 0, perfNav: 0 };
  const perRun: string[] = [];
  const sums: string[] = [];
  const navLines: string[] = [];
  const loafLines: string[] = [];

  for (const r of (data ?? []) as Array<{ id: string; created_at: string; steps: unknown }>) {
    totals.runs++;
    const steps = Array.isArray(r.steps) ? (r.steps as Step[]) : [];
    let loads = 0, dup = 0;
    const kinds: Record<string, number> = { 押した: 0, 読み直し: 0, 戻る: 0, その他: 0 };
    for (const s of steps) {
      const k = String(s.k ?? "");
      const d = String(s.d ?? "");
      if (k === "dl:load") {
        loads++;
        kinds[pickKind(d)]++;
        if (d.includes("同じ住所を30秒内に再読込")) dup++;
      } else if (k === "dl:load_sum") {
        sums.push(`${r.created_at.slice(5, 16)} ${d}`);
      } else if (k === "tab_reload") {
        if (d.includes("main.php へ移る")) totals.tabReloadTop++;
        else if (d.includes("同じ検索画面を読み直し")) totals.tabReloadSame++;
        else totals.tabReloadOther++;
      } else if (k === "dl:perf_nav") {
        totals.perfNav++;
        if (navLines.length < 12) navLines.push(`${r.created_at.slice(5, 16)} ${d}`);
      } else if (k === "dl:perf_loaf" || k === "dl:perf_loaf_prev") {
        if (loafLines.length < 12) loafLines.push(`${r.created_at.slice(5, 16)} ${k} ${d}`);
      }
    }
    if (loads > 0) {
      totals.runsWithLoad++;
      totals.loads += loads;
      totals.dup += dup;
      totals.押した += kinds["押した"];
      totals.読み直し += kinds["読み直し"];
      totals.戻る += kinds["戻る"];
      totals.その他 += kinds["その他"];
      perRun.push(`${r.created_at.slice(5, 16)}  読込${loads}回（押した${kinds["押した"]} 読み直し${kinds["読み直し"]} 戻る${kinds["戻る"]} 同住所再読込${dup}）`);
    }
  }

  console.log(`■ 読み込みの帳簿（直近${days}日・最大${limit}件）`);
  console.log(`点検の回数 ${totals.runs}・読み込みの印がある回 ${totals.runsWithLoad}`);
  console.log(`読み込み合計 ${totals.loads}回（押した ${totals.押した} / 読み直し ${totals.読み直し} / 戻る ${totals.戻る} / その他 ${totals.その他}）`);
  console.log(`同じ住所を30秒以内に再読込 ${totals.dup}回（頁送りの誤判定もありうる）`);
  console.log(`拡張が読み直した回数: トップへ移る ${totals.tabReloadTop} / 同じ画面を読み直し ${totals.tabReloadSame} / その他 ${totals.tabReloadOther}`);
  console.log("");
  console.log("■ 回ごとの読み込み（新しい順）");
  console.log(perRun.slice(0, 30).join("\n") || "（読み込みの印なし）");
  console.log("");
  console.log("■ 客の完了ごとの数（dl:load_sum）");
  console.log(sums.slice(0, 30).join("\n") || "（まだ無し・2.8.329 のリリース後に出る）");
  console.log("");
  console.log("■ 頁の読み込みの内訳（dl:perf_nav・返事待ち）");
  console.log(navLines.join("\n") || "（無し）");
  console.log("");
  console.log("■ 止まりの原因（dl:perf_loaf・画面側のファイル別）");
  console.log(loafLines.join("\n") || "（無し）");
  console.log("");
  console.log("※ steps は1回120件で切られるため、数は下限。営業時間中は件数を絞って読む。");
})();
