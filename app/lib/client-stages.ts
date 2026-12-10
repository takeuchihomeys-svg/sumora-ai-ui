// app/lib/client-stages.ts — 画面（ブラウザ）で読まれる段のスイッチを、サーバーの段（rollout_overrides）に揃える口（画面から import してよい・node の物は入れない）
//
// 2026-12-10 作業員L2（統括役 19:11「初期費用ゼロが検索の条件と AIX の欄の両方に届いているかの道の点検（静かに切れている所が無いか）」）:
//   ZERO_INITIAL_COST_COND は段 all。サーバー（ブレインの採点・拡張の popup の want_items・AIX の route）は段で on。
//   ところが画面の要望の札（WantChips・売上サポの「🔎 お客様の条件」・AIXツールのお客様の一覧）は itemizeWants を **ブラウザで** 回す。
//   ブラウザには globalThis.__switchStagedOn（switch-stage がサーバーで置く口）が無く、process.env のその名前も無い（NEXT_PUBLIC_ でない）
//   → 段 all でも画面だけ off（「初期費用ゼロ＝敷金礼金なし・AD2ヶ月以上」の札が出ず、古い「初期費用を抑えたい」の札のまま）。静かに切れていた。
//   直し: 名簿（CLIENT_STAGE_SWITCHES）の名前だけ、サーバーの /api/client-stages が会話なしの段（all→on・off→off・yuma/pct→off）を返し、
//   画面の口を置く。名簿の外の名前は今まで通り env の =on だけ（答えは変わらない）。/api/client-stages は CLIENT_STAGE_MIRROR（段・既定 off）が on の時だけ値を返す。
type Env = Record<string, string | undefined>;

/** 画面で段を揃える名前（増やす時は1行。画面で読まれる段のスイッチだけ） */
export const CLIENT_STAGE_SWITCHES: ReadonlyArray<string> = ["ZERO_INITIAL_COST_COND", "AIX_CHOICE_SENDBACK_MARK", "AIX_CHOICE_SENDBACK_PRESELECT", "CHECK_RESULT_AIX_OFFER", "STAFF_RESULT_TYPED_NUDGE"];

type StagedFn = (name: string, env: Env, d: { kind: "off" }) => boolean;

/** 受け取った段（名前→on/off）で画面の口を置く。サーバー（口が既にある所）では何もしない。置いたら true */
export function installClientStages(map: Readonly<Record<string, boolean>>, g: { __switchStagedOn?: StagedFn; __clientStages?: Record<string, boolean> } = globalThis as never): boolean {
  if (g.__switchStagedOn && !g.__clientStages) return false; // サーバーの本物の口は触らない
  const names = Object.keys(map).filter((k) => CLIENT_STAGE_SWITCHES.includes(k));
  if (names.length === 0) return false;
  const store: Record<string, boolean> = { ...(g.__clientStages ?? {}) };
  for (const k of names) store[k] = !!map[k];
  g.__clientStages = store;
  g.__switchStagedOn = (name, env) => (name in store ? store[name] : (env[name] ?? "").trim().toLowerCase() === "on");
  return true;
}

let loading: Promise<boolean> | null = null;
/** 1回だけ /api/client-stages を読んで口を置く（失敗は false＝今まで通り）。ブラウザ以外では読まない */
export function loadClientStagesOnce(fetchFn: typeof fetch = (typeof fetch !== "undefined" ? fetch : (undefined as never))): Promise<boolean> {
  if (typeof window === "undefined" || !fetchFn) return Promise.resolve(false);
  if (!loading) {
    loading = fetchFn("/api/client-stages", { headers: { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}` }, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { stages?: Record<string, boolean> } | null) => installClientStages(j?.stages ?? {}))
      .catch(() => false);
  }
  return loading;
}
