// scripts/lib/red-owner-ask.ts — 見張りの赤を竹内さんの手につなぐ型（台帳 #2199・2027-01-01 作業員W2）
//
// 統括役 01/01 7時台:「🔴 が出た日に、竹内さんへの確認事項（owner_questions）に「DeepSeek の入金」の1行を作る。1日1行まで・残高と1日の減りを付ける。
//   見張りの赤を持ち主の手につなぐ所までを、1つの型にする」。12/31 00:28 の費用の見張りの🔴（減り ÷ 記録 8.93）は朝の頁の1行に出ただけで誰の手にもつながらず、
//   01/01 06:21 JST に DeepSeek の残高が尽きた（rt-on-1231 が32分すべて失敗）。
//   型: 見張り（watch の名）が赤を出した日に、確認事項へ1行（dedupe_key＝<watch>-<JST の日付>＝1日1行まで・同じ日は表の一意の鍵で重ならない）。
//     同じ見張りの前の日の行がまだ開いていれば足さない（答えを待つ間に毎日積まない）。中身は数と時刻だけ（会話・名前・本文は入れない）。
//     問いの形は今の確認事項の形（選択肢「ア）…」・オススメは仕組みと作業の問いだけ付ける〔12/28 の決め〕・聞く前の予想を ai_verdict に）。
//   書くのは呼ぶ側の台本（この中の writeRedOwnerAsk に表の口を渡す・試験は偽の口＝本番の DB に試しで書かない）。
//   使う所: scripts/cost-record-watch.ts（DeepSeek の残高の線・watch＝ds-topup）。ほかの見張りも同じ型で足す（watch の名に _ と % を使わない＝前の日の行を like で探す）

export type RedOwnerAskRow = {
  kind: "question"; topic: string; question: string; options: string[]; recommended: string; why: string;
  source_kind: string; source_ref: string; priority: number; dedupe_key: string; ai_verdict: string;
};
export type RedOwnerAskIn = {
  /** 見張りの名（dedupe_key の頭・英小文字と数と - だけ） */ watch: string;
  nowMs: number; topic: string; question: string;
  /** 選択肢（頭に「ア）」「イ）」… を付けて出す） */ options: string[];
  /** オススメの選択肢の番号（0 から・仕組みと作業の問いだけ・付けない時 null） */ recommendedIndex: number | null;
  why: string;
  /** 聞く前の予想（選択肢の番号と軸） */ predict: { index: number; axis: string };
  /** 台帳の行（source_ref） */ ledger: number | null;
  priority?: number;
};
const KANA = ["ア", "イ", "ウ", "エ", "オ", "カ"];

/** JST の日付（YYYY-MM-DD） */
export function jstDayOf(nowMs: number): string { return new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10); }
/** 1日1行の鍵 */
export function redOwnerAskKeyOf(watch: string, nowMs: number): string { return `${watch}-${jstDayOf(nowMs)}`; }
/** 見張りの名の形（前の日の行を like で探すので _ と % を使わない） */
export function redOwnerAskWatchOk(watch: string): boolean { return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(watch); }

/** 確認事項の1行（純） */
export function redOwnerAskRowOf(i: RedOwnerAskIn): RedOwnerAskRow {
  if (!redOwnerAskWatchOk(i.watch)) throw new Error(`見張りの名の形が違う: ${i.watch}`);
  const options = i.options.map((o, k) => `${KANA[k] ?? String(k + 1)}）${o}`);
  const rec = i.recommendedIndex != null && options[i.recommendedIndex] ? options[i.recommendedIndex] : "";
  const pk = i.options[i.predict.index] != null ? (KANA[i.predict.index] ?? String(i.predict.index + 1)) : "?";
  const pt = String(i.options[i.predict.index] ?? "").split(/[（:：]/)[0].trim();
  return {
    kind: "question", topic: i.topic, question: i.question, options, recommended: rec, why: i.why,
    source_kind: "watch_red", source_ref: i.ledger != null ? String(i.ledger) : i.watch, priority: i.priority ?? 1,
    dedupe_key: redOwnerAskKeyOf(i.watch, i.nowMs),
    ai_verdict: `予想: ${pk}（${pt}）｜軸: ${i.predict.axis}`,
  };
}

export type RedOwnerAskPrior = { dedupe_key: string | null; status: string | null; created_at?: string | null };
export type RedOwnerAskDecision = { write: boolean; state: "add" | "today_exists" | "open_before"; why: string };
/** 足すか（純）: 同じ日の行がある＝足さない・同じ見張りの前の日の行がまだ開いている＝足さない（重ねない）・ほかは足す */
export function redOwnerAskDecisionOf(row: Pick<RedOwnerAskRow, "dedupe_key">, watch: string, prior: ReadonlyArray<RedOwnerAskPrior>): RedOwnerAskDecision {
  const same = prior.filter((p) => typeof p.dedupe_key === "string" && p.dedupe_key.startsWith(`${watch}-`));
  if (same.some((p) => p.dedupe_key === row.dedupe_key)) return { write: false, state: "today_exists", why: `今日の行がある（${row.dedupe_key}）` };
  const open = same.filter((p) => p.status === "open").map((p) => String(p.dedupe_key));
  if (open.length) return { write: false, state: "open_before", why: `前の日の行がまだ開いている（${open.slice(0, 2).join("・")}）＝重ねない` };
  return { write: true, state: "add", why: `足す（${row.dedupe_key}）` };
}

/** 表の口（@supabase/supabase-js の SupabaseClient の使う所だけ・試験は偽の口） */
export type RedOwnerAskDb = {
  from(t: "owner_questions"): {
    select(cols: string): { like(col: string, pat: string): { order(col: string, o: { ascending: boolean }): { limit(n: number): PromiseLike<{ data: RedOwnerAskPrior[] | null; error: { message: string } | null }> } } };
    upsert(rows: RedOwnerAskRow[], o: { onConflict: string; ignoreDuplicates: boolean }): { select(cols: string): PromiseLike<{ data: Array<{ id: string }> | null; error: { message: string } | null }> };
  };
};
/** 赤の日の1行を足す（足すかは redOwnerAskDecisionOf・同じ日は一意の鍵でも重ならない）。読めない・書けない時は state error（見張りは止めない） */
export async function writeRedOwnerAsk(sb: RedOwnerAskDb, row: RedOwnerAskRow, watch: string): Promise<{ state: RedOwnerAskDecision["state"] | "error"; why: string }> {
  try {
    const pr = await sb.from("owner_questions").select("dedupe_key, status, created_at").like("dedupe_key", `${watch}-%`).order("created_at", { ascending: false }).limit(10);
    if (pr.error) return { state: "error", why: `確認事項を読めない: ${pr.error.message.slice(0, 80)}` };
    const d = redOwnerAskDecisionOf(row, watch, pr.data ?? []);
    if (!d.write) return { state: d.state, why: d.why };
    const up = await sb.from("owner_questions").upsert([row], { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
    if (up.error) return { state: "error", why: `確認事項に書けない: ${up.error.message.slice(0, 80)}` };
    return (up.data ?? []).length ? { state: "add", why: d.why } : { state: "today_exists", why: `今日の行がある（${row.dedupe_key}・一意の鍵で重ならない）` };
  } catch (e) { return { state: "error", why: `確認事項の口の失敗: ${String(e instanceof Error ? e.message : e).slice(0, 80)}` }; }
}
