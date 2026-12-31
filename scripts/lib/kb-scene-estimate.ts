// scripts/lib/kb-scene-estimate.ts — 設計知見の返信・AIX の決まり（P0/P1）の場面の札「場面:〇〇」を決まった表で推定する（純関数・DB/LLM なし）
//
// 2026-12-25 作業員W1（台帳 #506・統括役 12/25 08:00「①入口の根（どの入口から札なしが入るか数える・入口で推定して付ける）②171行の埋め
//   （決定論の語の表→残りは OpenAI か手・DeepSeek 不可）③P0 は案だけ・P1 は --plan で下見→当てる ④流れの点検か朝の1行に数（増えたら赤）⑤試験」）。
//   本番の数（12/25 19時・LLM 0）: 現行の P0/P1 1,642行・返信・AIX の決まり 694行のうち場面の札なし 179行。そのうち題の型（KB_SCENES.titleRe）でも
//   どの場面にも入らない 165行（P0 1・P1 164）。直近30日に入った返信・AIX の決まり 203行のうち 84行（41%）が札なし＝入口の穴が根。
//   入口は2つ: scripts/kb-insert.ts（札なし 170行・直近7日の36行は全部ここ・33行が題【決定】）は題の型だけで札を足していた（AIX の名・機能の札は見ない）。
//   scripts/owner-questions.ts（答えの決め・札「質問の台帳」10行）は札を1つも足していなかった。
// 札なしの行が届かない所（コードの読み・12/25）: ① 週の整理の「同じ場面の P0/P1 の食い違い」の組（design-knowledge-curation-server の shareScene）に入らない
//   ＝決めどうしの上書き・食い違いが近さ 0.80 未満だと見つからない ② 第2の竹内の記録の場面（second-takeuchi-records の kbSceneOf）が空
//   ③ kb.ts --scene（作業員の場面の RAG） ④ 竹内さんの考えの本（owner-thinking-book）は札なしの行の近さの下限が高い（本番は off）。
//   本番のブレインの P1 の取り寄せ（BRAIN_PRIORITY_KB_P1・BRAIN_PRIORITY_KB_SITUATION）は本番で off＝今の返信の本番には効かない。
// 表は3つの層（確かさの順）: ①題の型（今までの sceneTagsToAdd と同じ）②題の AIX の名（画面のボタンの名前・aix-button-view の BRAIN_AIX_LABELS と
//   metric-map の sceneOfWatchKey の寄せ方に合わせた）③機能の札（CLAUDE.md「タグの書き方」の概念の札）。どれにも当たらない行は「分からない」で数える
//   （推測で埋めない）。原則の軸の札（汎用・点検表 等）だけの行は「場面:その他」の候補（人が確かめてから当てる＝札を付けると題の型が効かなくなるため）。
// テスト: scripts/lib/__tests__/kb-scene-estimate.test.ts
import { KB_SCENES, rowInScene, type KbScene } from "../../app/lib/design-knowledge-rag";

export type SceneRow = { title: string; tags: ReadonlyArray<string> | null; priority?: number | null };
export const SCENE_TAG_PREFIX = "場面:";
/** 場面の鍵（その他を除く・KB_SCENES の並び） */
export const SCENE_KEYS: ReadonlyArray<Exclude<KbScene, "other">> = (Object.keys(KB_SCENES) as KbScene[]).filter((k): k is Exclude<KbScene, "other"> => k !== "other");
/** 入口で足す場面の札の上限（kb-scene-tag の DeepSeek の問いと同じ「最大3」・1行の札は8個まで＝CLAUDE.md） */
export const ENTRY_SCENE_MAX = 3;

/** 場面で分かれるべき決まりか（P0/P1・返信・AIX の札か題の語・拡張の行は除く）。owner-feedback-check の数え（芯② 細分化）と同じ定義をここに1つ */
export function isSceneRuleTarget(r: SceneRow): boolean {
  if ((r.priority ?? 9) > 1) return false;
  const tags = r.tags ?? [];
  if (tags.includes("Chrome拡張")) return false;
  return tags.some((t) => /^(?:AIX|line-reply|generate-reply|返信|内覧|見積書|申込|TPO)$/.test(t)) || /返信|AIX|内覧|見積|申込/.test(r.title);
}
export const hasSceneTag = (r: Pick<SceneRow, "tags">): boolean => (r.tags ?? []).some((t) => t.startsWith(SCENE_TAG_PREFIX));

/** ② 題の AIX の名 → 場面（物件確認した は お客様が送ってきた番と送った物件を聞かれた番の両方） */
export const AIX_LABEL_SCENES: ReadonlyArray<{ label: string; re: RegExp; scenes: ReadonlyArray<Exclude<KbScene, "other">> }> = [
  { label: "物件確認した・物件について", re: /物件確認した|物件について|募集号室/, scenes: ["property_share", "question"] },
  { label: "確認した（条件・交渉）・管理会社に確認した・確認します", re: /管理会社に確認した|確認した[（(]条件|【確認した】|AIX ?確認した|確認します/, scenes: ["question"] },
  { label: "見積書・初期費用", re: /見積書|初期費用を説明|初期費用について/, scenes: ["cost"] },
  { label: "内覧日調整・待ち合わせ・内覧挨拶", re: /内覧日調整|待ち合わせ|内覧挨拶/, scenes: ["viewing"] },
  { label: "申込へ・保証会社について・審査について", re: /申込へ|保証会社について|審査について/, scenes: ["apply"] },
  { label: "物件ピックアップ・物件オススメ・全力サポート・物件を探す", re: /物件ピックアップ|物件オススメ|全力サポート|物件を探す/, scenes: ["property_send"] },
  { label: "条件ヒアリング", re: /条件ヒアリング/, scenes: ["conditions"] },
];
/** ③ 機能の札 → 場面（概念の札・CLAUDE.md「タグの書き方」） */
export const TAG_SCENES: Readonly<Record<string, ReadonlyArray<Exclude<KbScene, "other">>>> = {
  内覧: ["viewing"], 見積書: ["cost"], 初期費用: ["cost"], 申込: ["apply"], 審査: ["apply"],
  物件確認: ["property_share", "question"], "2通目": ["property_send"], 物件出し: ["property_send"],
  条件: ["conditions"], 検討中: ["considering"], 質問: ["question"], お礼: ["ack"],
};
/** 原則の軸の札（場面に分けない考え方・回し方）。これだけの行は「場面:その他」の候補（人が確かめてから） */
export const CROSS_TAGS: ReadonlySet<string> = new Set(["汎用", "点検表", "分析強化の原則", "ブレイン診断", "静かに壊れる", "統括の芯", "試験", "細分化", "連携", "監査"]);

export type SceneClass = "tagged" | "strong" | "cross" | "unknown";
export type SceneEstimate = { scenes: Array<Exclude<KbScene, "other">>; by: { title: KbScene[]; aix: KbScene[]; tag: KbScene[] }; cls: SceneClass };
const uniq = <T>(xs: Iterable<T>): T[] => [...new Set(xs)];

/** 3つの層で場面を推定する（札があってもなくても層ごとの当たりを返す・cls は札の有無と当たりで決める） */
export function estimateKbScenes(r: SceneRow): SceneEstimate {
  const title = SCENE_KEYS.filter((s) => rowInScene({ title: r.title, tags: [] } as unknown as Parameters<typeof rowInScene>[0], s));
  const aix = uniq(AIX_LABEL_SCENES.filter((x) => x.re.test(r.title)).flatMap((x) => x.scenes));
  const tag = uniq((r.tags ?? []).flatMap((t) => TAG_SCENES[t] ?? []));
  const scenes = uniq([...title, ...aix, ...tag]);
  const cls: SceneClass = hasSceneTag(r) ? "tagged" : scenes.length ? "strong" : (r.tags ?? []).some((t) => CROSS_TAGS.has(t)) ? "cross" : "unknown";
  return { scenes, by: { title, aix, tag }, cls };
}

/**
 * 入口（kb-insert・owner-questions）で足す札。札が1つでもある行は触らない。
 *   場面で分かれる決まり（isSceneRuleTarget）は3つの層の当たりを上限 ENTRY_SCENE_MAX まで（題→AIX の名→機能の札の順）・当たらなければ warn。
 *   それ以外の行は題の型だけ（今までの sceneTagsToAdd と同じ＝P2/P3 の実装の行に機能の札で場面を付けない）
 */
export function entrySceneTags(r: SceneRow): { add: string[]; warn: boolean } {
  if (hasSceneTag(r)) return { add: [], warn: false };
  const e = estimateKbScenes(r);
  if (!isSceneRuleTarget(r)) return { add: e.by.title.map((s) => KB_SCENES[s].tag), warn: false };
  return { add: e.scenes.slice(0, ENTRY_SCENE_MAX).map((s) => KB_SCENES[s].tag), warn: !e.scenes.length };
}
/** ⚠ の文に出す場面の名（場面:〇〇 の〇〇） */
export const SCENE_NAMES_JA = SCENE_KEYS.map((s) => KB_SCENES[s].tag.replace(SCENE_TAG_PREFIX, "")).join("・");

/**
 * ④ 見張りの1行: 場面で分かれる決まりのうち札なしの数と、直近 days 日に入った札なし（入口の漏れ）。入口の漏れが1つでもあれば赤。
 *   読む所（流れの点検・朝の1枚）は統括役の物＝ここは行を作るだけ
 */
export function kbSceneUntaggedLine(rows: ReadonlyArray<SceneRow & { created_at: string }>, nowMs: number, days = 7): { key: "kb_scene_untagged"; red: boolean; total: number; entry: number; byCls: Record<Exclude<SceneClass, "tagged">, number>; line: string } {
  const un = rows.filter((r) => isSceneRuleTarget(r) && !hasSceneTag(r));
  const entry = un.filter((r) => nowMs - Date.parse(r.created_at) < days * 86_400_000).length;
  const byCls = { strong: 0, cross: 0, unknown: 0 } as Record<Exclude<SceneClass, "tagged">, number>;
  for (const r of un) byCls[estimateKbScenes(r).cls as Exclude<SceneClass, "tagged">]++;
  const line = `設計知見の場面の札なし（返信・AIX の P0/P1）${un.length}行・直近${days}日の入口 ${entry}行（表で埋まる ${byCls.strong}・その他の候補 ${byCls.cross}・分からない ${byCls.unknown}）`;
  return { key: "kb_scene_untagged", red: entry > 0, total: un.length, entry, byCls, line };
}
