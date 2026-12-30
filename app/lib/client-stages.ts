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
/** 2026-12-30 統括役（台帳 #2112・KB d23853c4）: 名簿のうち、画面が会話なしに読む名（stagedOnGlobal）。画面の会話なしの段は yuma・pct が off＝
 *  段の表で yuma・pct にすると画面では全員 off（画面の部品の on と off の比べも同じ物どうし）。段は off と all だけ（段上げの関所 stageUpHold が断る）。
 *  ZERO_INITIAL_COST_COND はサーバーでも会話の段で読む（customer-wants・property-brain・pref-map-arbiter-paths）＝yuma・pct ではサーバーだけ会話で分かれ、
 *  on の組は画面の要望の札（WantChips 等）とサーバーの条件が食い違う。
 *  会話つきの口（clientStagedOnFor）に移したらここから外す（試験 client-stages-read-kind が画面のコードの読み口とこの名簿を突き合わせる） */
export const CLIENT_GLOBAL_ONLY_SWITCHES: ReadonlyArray<string> = ["ZERO_INITIAL_COST_COND", "AIX_CHOICE_SENDBACK_MARK", "AIX_CHOICE_SENDBACK_PRESELECT", "AIX_PICKER_MOVE_1219"];
/** 段上げの関所の理由（会話なしに読む名だけ・それ以外は null） */
export function clientGlobalOnlyStageRefusal(name: string): string | null {
  return CLIENT_GLOBAL_ONLY_SWITCHES.includes(name) ? "画面が会話なしに読む（stagedOnGlobal）＝yuma・pct は画面で全員 off（段は off と all だけ・上げるなら all へ）" : null;
}
import { stageOn, stageOf, stageText, parseStage, bucketNameOf, type RolloutOverride, type Stage } from "./rollout";
import { validBucketKey } from "./rollout-bundle";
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
      .then((j: { stages?: Record<string, boolean>; levels?: Record<string, string>; buckets?: Record<string, string> } | null) => {
        installClientStageLevels(j?.levels ?? {});
        installClientStageBuckets(j?.buckets ?? {});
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

// 2026-12-26 作業員W2（台帳 #1640 ③・竹内さんの決め 7baf1335「まとめて上げる」・列の答え 333879a3）: 束で上げた名は振り分けの名（rollout_overrides.bucket_key）で
//   会話の組を決める（同じ会話で束の中が全部 on）。画面も同じ組にするため、/api/client-stages は名前の鍵と違う名だけ buckets で返し、ここに控える。
//   控えが無い名・形の違う値は名前のまま（今と同じ）。import は rollout と rollout-bundle だけ（switch-stage・node: を入れない＝画面の束ね）。
type BucketsG = { __clientStageBuckets?: Record<string, string> };

/** サーバー（/api/client-stages）が返す振り分けの名（名簿の名で、名前と違う鍵の物だけ）。順と行の選び方は stageOn と同じ（bucketNameOf） */
export function clientStageBuckets(names: ReadonlyArray<string>, env: Env, overrides: ReadonlyArray<RolloutOverride>): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, bucketNameOf(n, env, overrides)] as const).filter(([n, k]) => k !== n));
}

/** 受け取った振り分けの名（名簿の名・形の合う鍵だけ）を控える。置いたら true。サーバーの本物の口がある所では置かない（installClientStageLevels と同じ） */
export function installClientStageBuckets(buckets: Readonly<Record<string, string>>, g: BucketsG & { __switchStagedOn?: StagedFn; __clientStages?: Record<string, boolean> } = globalThis as never): boolean {
  if (g.__switchStagedOn && !g.__clientStages) return false;
  const names = Object.keys(buckets).filter((k) => CLIENT_STAGE_SWITCHES.includes(k) && typeof buckets[k] === "string" && validBucketKey(buckets[k]));
  if (names.length === 0) return false;
  const store: Record<string, string> = { ...(g.__clientStageBuckets ?? {}) };
  for (const k of names) store[k] = buckets[k];
  g.__clientStageBuckets = store;
  return true;
}

/** 画面で会話つきに段を読む。控えた段の文字があればサーバーと同じ stageOn（yuma＝YUMA 等だけ・振り分けの名も同じ）、無ければ今まで通り stagedOnGlobal */
export function clientStagedOnFor(name: string, conversationId: string | null | undefined, env?: Env, g: LevelsG & BucketsG = globalThis as never): boolean {
  const lv = g.__clientStageLevels?.[name];
  if (lv && parseStage(lv)) return stageOn(name, conversationId ?? null, {}, [{ switch_name: name, stage: lv, bucket_key: g.__clientStageBuckets?.[name] ?? null }], { kind: "off" });
  return stagedOnGlobal(name, env);
}
