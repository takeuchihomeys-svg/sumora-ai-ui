// app/lib/line-watch-materials.ts
// 見張り（line_watch_turns）に「その番に渡った材料の要約」と「出さなかった下書き」を残すための純関数（DB に触らない）。
//
// 2026-10-08 竹内「大丈夫」（返信の質 8巡目・記録）:
//   見張りは「AI の案 × スタッフの送信」を比べるが、外れた時に「材料が届いていなかったのか」（絶対的な考え方の外れの原因①）を
//   後から確かめる手掛かりが行に無かった（Vercel のログは数日で消える）。ブレイン（brain:blocks・brain:rag）と
//   返信（gen:scene・step2-spec・返信の材料の大きさ）がすでにログに出している JSON から、小さな要約（材料名→件数/文字数・
//   エラー・時間切れ）を作って行の materials 列に残す。
//   下書きの欄: 画面の印 __SHOWN__ は 10/07 にトリガーで控えなくなった（本番で確認: 10/07 以降 0行）。
//   残る「下書きが行に無い」経路は、生成したが出さなかった下書き（直前に送った文とほぼ同じ＝__SHOWN__ で保存・返信でない文＝保存しない）
//   → materials.suppressed に本文（2,000字まで）と理由を残す。
// 戻す: LINE_WATCH_MATERIALS=off

export type WatchSource = "brain" | "reply" | "suppressed";
export type QueryStat = { n?: number | null; chars?: number | null; err?: string | null; timeout?: boolean };
export type MaterialSummary = Record<string, unknown>;

export function lineWatchMaterialsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.LINE_WATCH_MATERIALS ?? "").toLowerCase() !== "off";
}

/** エラーの文が時間切れか（Postgres の statement timeout・fetch の中断・自前の時間切れ） */
export function isTimeoutError(msg: string | null | undefined): boolean {
  return /time\s*out|timed\s*out|timeout|canceling statement|aborted|AbortError|ETIMEDOUT|57014/i.test(String(msg ?? ""));
}

const short = (s: unknown, n = 120): string | null => (s == null ? null : String(s).slice(0, n));

function queryStat(v: unknown): QueryStat | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const err = short(o.err ?? o.error, 120);
  const st: QueryStat = {};
  if (typeof o.n === "number") st.n = o.n;
  if (err) { st.err = err; if (isTimeoutError(err)) st.timeout = true; }
  return st;
}

/** 0でない文字数だけ（どの材料が届いたか）と、空だった材料の名前 */
function nonZero(chars: unknown): { chars: Record<string, number>; empty: string[] } {
  const out: Record<string, number> = {}; const empty: string[] = [];
  if (chars && typeof chars === "object") {
    for (const [k, v] of Object.entries(chars as Record<string, unknown>)) {
      if (typeof v !== "number") continue;
      if (v > 0) out[k] = v; else empty.push(k);
    }
  }
  return { chars: out, empty };
}

/**
 * ログの JSON（tag 付き）→ 見張りに残す要約。知らない tag は null（残さない）。
 * 返り値の key は materials.<source>.<key> に入る。
 */
export function summarizeMaterialLog(obj: unknown): { source: WatchSource; key: string; summary: MaterialSummary } | null {
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  switch (o.tag) {
    case "brain:blocks": {
      const { chars, empty } = nonZero(o.chars);
      return { source: "brain", key: "blocks", summary: { mode: short(o.mode, 30), layer: short(o.layer, 20), userTotal: typeof o.userTotal === "number" ? o.userTotal : null, chars, empty, customerStage: short(o.customerStage, 40), brainScene: short(o.brainScene, 40), ...(typeof o.applyLevel === "string" ? { applyLevel: short(o.applyLevel, 8) } : {}) } }; // 2026-12-09 作業員D（#678・APPLY_READINESS_LEVEL_MARK の時だけ log に有る）: 申込の近さの段＝地図の分母
    }
    case "brain:rag": {
      if (o.error) return { source: "brain", key: "rag", summary: { err: short(o.error), timeout: isTimeoutError(String(o.error)) } };
      return { source: "brain", key: "rag", summary: { knowledge: queryStat(o.knowledge), winning: queryStat(o.winning), templates: queryStat(o.templates) } };
    }
    // 2026-10-28 E: 材料に渡した知見の行 id（ナレッジの RAG で実際に入った物・優先順位の段で引いた設計知見）
    case "brain:kn-used":
      return { source: "brain", key: "knIds", summary: { ids: Array.isArray(o.ids) ? (o.ids as unknown[]).slice(0, 12).map((x) => String(x).slice(0, 8)) : [] } };
    case "brain:priority-pulled":
      return { source: "brain", key: "kb", summary: { ids: Array.isArray(o.kb) ? (o.kb as unknown[]).slice(0, 12).map((x) => String(x).slice(0, 8)) : [], scene: short(o.scene, 40), ...(o.err ? { err: short(o.err) } : {}) } };
    // 2026-12-01 作業員A（D の見つけ）: 竹内さんの考え方の本で引いたカードの id（ログだけで要約に残っていなかった）
    case "brain:owner-book":
      return { source: "brain", key: "ownerBook", summary: { ids: Array.isArray(o.cards) ? (o.cards as unknown[]).slice(0, 5).map((x) => String(x).slice(0, 8)) : [], scene: short(o.scene, 40), timeout: o.timeout === true, ...(o.err ? { err: short(o.err) } : {}) } };
    case "brain:parallel-search":
      return { source: "brain", key: "parallel", summary: { scene: short(o.scene, 40), on: o.on ?? null } };
    // 2026-11-13 作業員9（統括役 S9・FC_BLUEPRINT_MARK）: 最終チェックの4つ目の段＝設計図の行に当たらない文の印（印だけ）
    case "fc:blueprint-unmatched":
      return { source: "reply", key: "blueprint", summary: { rows: typeof o.rows === "number" ? o.rows : null, n: typeof o.n === "number" ? o.n : null,
        kinds: Array.isArray(o.kinds) ? (o.kinds as unknown[]).slice(0, 8).map((x) => short(x, 20)) : [], heads: Array.isArray(o.heads) ? (o.heads as unknown[]).slice(0, 4).map((x) => short(x, 30)) : [],
        // 2026-11-13 作業員10: 信頼の添えが下書きに出たか（ログに無い時は null）
        embeds: typeof o.embeds === "number" ? o.embeds : null, embeds_shown: typeof o.embeds_shown === "number" ? o.embeds_shown : null,
        embeds_missing: Array.isArray(o.embeds_missing) ? (o.embeds_missing as unknown[]).slice(0, 3).map((x) => short(x, 24)) : [] } };
    // 2026-11-13 作業員5（やり直しの輪・FC_BLUEPRINT_REDO=shadow）: 印を統括に戻して1回だけ書き直した前と後（下書きは変えない）
    case "fc:blueprint-redo":
      return { source: "reply", key: "blueprintRedo", summary: { steps: Array.isArray(o.steps) ? (o.steps as unknown[]).slice(0, 4).map((x) => short(x, 20)) : [],
        n_before: typeof o.n_before === "number" ? o.n_before : null, n_after: typeof o.n_after === "number" ? o.n_after : null, revised: o.revised === true,
        len_before: typeof o.len_before === "number" ? o.len_before : null, len_after: typeof o.len_after === "number" ? o.len_after : null, head_after: short(o.head_after, 80) } };
    case "gen:scene":
      return { source: "reply", key: "scene", summary: { scene: short(o.scene, 40), materials: short(o.materials, 10) } };
    case "step2-spec": {
      const s = (o.spec ?? {}) as Record<string, unknown>;
      return { source: "reply", key: "spec", summary: { tier: short(o.tier, 10), knowledgeLimit: typeof s.knowledgeLimit === "number" ? s.knowledgeLimit : null, filterTopics: Array.isArray(s.filterTopics) ? (s.filterTopics as unknown[]).slice(0, 8).map((x) => short(x, 30)) : null } };
    }
    default:
      return null;
  }
}

/**
 * 返信の材料（取ってきた物）の大きさ: 文字列は文字数・配列は件数・それ以外は null。空だった材料の名前も返す。
 * 取得の失敗は各 fetch が "" を返す作りなので「空」として見える（エラーの文は残らない）。
 */
export function replyMaterialSizes(inputs: Record<string, unknown>, meta: Record<string, unknown> = {}): MaterialSummary {
  const sizes: Record<string, number> = {}; const empty: string[] = [];
  for (const [k, v] of Object.entries(inputs)) {
    const n = typeof v === "string" ? v.length : Array.isArray(v) ? v.length : typeof v === "number" ? v : null;
    if (n == null) continue;
    if (n > 0) sizes[k] = n; else empty.push(k);
  }
  return { ...meta, sizes, empty };
}

const MAX_JSON = 6000;
const MAX_DRAFT = 2000;

/**
 * 2026-10-28 作業員1（見張りの物差しの穴）: 保存した下書きを materials.reply.generated にも控える（既定 off・LINE_WATCH_GEN_NOTE=on）。
 *   見張りの下書きの列は conversations のトリガー（ai_draft が変わった時・行ロックの待ちは 200ms まで・番が開いている時だけ）で控えるので、
 *   ロックの待ちで諦めた時・保存と同時にスタッフが送った時は「生成したのに見張りに下書きが無い」になる（10/13〜10/19 に生成ありで控えなしの番 4）。
 *   トリガーとは別の道（会話ごとにまとめて書く materials）でも控え、どれだけ抜けているかを数えられるようにする（判定は変えない・数えるのは scripts/line-watch-gen-note-check.ts）
 */
export function lineWatchGenNoteOn(env: Record<string, string | undefined> = process.env): boolean {
  // 2026-11-29 作業員L（統括役の決め・竹内さんの決まり「記録だけは試験しない」11/04〜07・built_off の仕分け 1）: 記録・数えだけ＝既定 on（=off で止まる）
  return (env.LINE_WATCH_GEN_NOTE ?? "").trim().toLowerCase() !== "off";
}
/** 保存した下書きの控え（本文・字数・どこからの生成か） */
export function generatedDraftSummary(text: string, caller: string | null | undefined): MaterialSummary {
  return { text: String(text ?? "").slice(0, MAX_DRAFT), chars: String(text ?? "").length, caller: short(caller, 30) };
}

/** 出さなかった下書き（本文と理由） */
export function suppressedDraftSummary(text: string, reason: string): MaterialSummary {
  return { reason: short(reason, 60), text: String(text ?? "").slice(0, MAX_DRAFT), chars: String(text ?? "").length };
}

/** 前の materials に source.key を足す（同じ key は新しい物で置き換え・at を付ける）。大きすぎる時は古い key から落とす */
export function mergeWatchMaterials(prev: unknown, add: ReadonlyArray<{ source: WatchSource; key: string; summary: MaterialSummary; at: string }>): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  if (prev && typeof prev === "object" && !Array.isArray(prev)) {
    for (const [s, v] of Object.entries(prev as Record<string, unknown>)) if (v && typeof v === "object" && !Array.isArray(v)) out[s] = { ...(v as Record<string, unknown>) };
  }
  for (const a of add) {
    out[a.source] ??= {};
    out[a.source][a.key] = { ...a.summary, at: a.at };
  }
  // 大きさの上限（トリガーの控えと同じく小さく）: 超えたら下書き本文を縮め、それでも超えたら chars の細目を落とす
  let json = JSON.stringify(out);
  if (json.length > MAX_JSON && out.suppressed) {
    for (const v of Object.values(out.suppressed)) if (v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string") (v as { text: string }).text = (v as { text: string }).text.slice(0, 600);
    json = JSON.stringify(out);
  }
  if (json.length > MAX_JSON && out.reply?.generated && typeof (out.reply.generated as { text?: unknown }).text === "string") {
    (out.reply.generated as { text: string }).text = (out.reply.generated as { text: string }).text.slice(0, 600);
    json = JSON.stringify(out);
  }
  if (json.length > MAX_JSON && out.brain?.blocks && typeof out.brain.blocks === "object") {
    delete (out.brain.blocks as Record<string, unknown>).chars;
  }
  return out;
}

/**
 * 今開いている番の鍵（トリガー capture_line_watch_turn と同じ決め方）:
 *   最後のスタッフ（customer 以外）の発言より後のお客様の発言のうち一番古い物の時刻。無ければ null（番が開いていない）
 */
export function openTurnKey(msgs: ReadonlyArray<{ sender: string; created_at: string }>): string | null {
  let lastStaff = -Infinity;
  for (const m of msgs) if (m.sender !== "customer") lastStaff = Math.max(lastStaff, Date.parse(m.created_at));
  let first: { t: number; iso: string } | null = null;
  for (const m of msgs) {
    if (m.sender !== "customer") continue;
    const t = Date.parse(m.created_at);
    if (!(t > lastStaff)) continue;
    if (!first || t < first.t) first = { t, iso: m.created_at };
  }
  return first?.iso ?? null;
}
