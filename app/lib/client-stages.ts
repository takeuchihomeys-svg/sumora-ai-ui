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
export const CLIENT_STAGE_SWITCHES: ReadonlyArray<string> = ["ZERO_INITIAL_COST_COND", "AIX_CHOICE_SENDBACK_MARK", "AIX_CHOICE_SENDBACK_PRESELECT", "CHECK_RESULT_AIX_OFFER", "STAFF_RESULT_TYPED_NUDGE", "CHECK_RESULT_PICK_FROM_RESULT", "AIX_PICKER_MOVE_1219", "PICKER_SUGGEST_PROMISE"];
import { stageOn, stageOf, stageText, parseStage, type RolloutOverride, type Stage } from "./rollout";
import { stagedOnGlobal } from "./staged-global";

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
      .then((j: { stages?: Record<string, boolean>; levels?: Record<string, string> } | null) => {
        installClientStageLevels(j?.levels ?? {});
        return installClientStages(j?.stages ?? {});
      })
      .catch(() => false);
  }
  return loading;
}

// 2026-12-11 作業員D（統括役・竹内さんの決め 12/11「どちらもそれでよい」: 確かめた結果を AIX で送るボタン2つは YUMA の会話だけで出して画面で確かめる）:
//   上の stages は会話なしの答え（yuma・pct は off）なので、表を yuma にしても画面では出なかった。
//   /api/client-stages は段の文字（all/off/yuma/pct:N）も levels で返し、ここに控える。会話のある画面の部品は clientStagedOnFor(名前, 今の会話 id) で読む
//   ＝サーバーと同じ rollout.stageOn（yuma＝テスト用の会話〔YUMA 等・test-conversations の一覧〕だけ on・pct＝会話の指紋）。levels に無い名前は今まで通り（stagedOnGlobal）。
type LevelsG = { __clientStageLevels?: Record<string, string> };

/** 受け取った段の文字（名簿の名前だけ）を控える。置いたら true。サーバーの本物の口がある所では置かない（installClientStages と同じ） */
export function installClientStageLevels(levels: Readonly<Record<string, string>>, g: LevelsG & { __switchStagedOn?: StagedFn; __clientStages?: Record<string, boolean> } = globalThis as never): boolean {
  if (g.__switchStagedOn && !g.__clientStages) return false;
  const names = Object.keys(levels).filter((k) => CLIENT_STAGE_SWITCHES.includes(k) && typeof levels[k] === "string" && parseStage(levels[k]));
  if (names.length === 0) return false;
  const store: Record<string, string> = { ...(g.__clientStageLevels ?? {}) };
  for (const k of names) store[k] = levels[k];
  g.__clientStageLevels = store;
  return true;
}

/** サーバー（/api/client-stages）が返す段の文字。順は stagedOn と同じ（表 → <NAME>_STAGE → env の =on/off → コードの既定） */
export function clientStageLevels(names: ReadonlyArray<string>, env: Env, overrides: ReadonlyArray<RolloutOverride>, defaultOf: (name: string) => Stage | undefined = () => undefined): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, stageText(stageOf(n, env, overrides, defaultOf(n) ?? { kind: "off" }))]));
}

/** 画面で会話つきに段を読む。控えた段の文字があればサーバーと同じ stageOn（yuma＝YUMA 等だけ）、無ければ今まで通り stagedOnGlobal */
export function clientStagedOnFor(name: string, conversationId: string | null | undefined, env?: Env, g: LevelsG = globalThis as never): boolean {
  const lv = g.__clientStageLevels?.[name];
  if (lv && parseStage(lv)) return stageOn(name, conversationId ?? null, {}, [{ switch_name: name, stage: lv }], { kind: "off" });
  return stagedOnGlobal(name, env);
}
