// scripts/lib/knowledge-phrase.ts — 句の出所の「書き手」を、その番の生成に入ったナレッジ（knowledge_apply_log の一番新しい束）で分ける（純関数・DB/LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1833 ①「どのナレッジ id」・竹内さん 12/26「かしこまりましたとか、なんか昔の入ってるルールとか…変に入ってしまってる
//   ところとかあるから、途中で変なもの入ってきたりとか、そういうところの根本的なところを見つけて」）:
//   ① 形: 番ごとに順に行う手（その番の生成に入ったナレッジの束を1つ選ぶ → 束の各ナレッジがその句を書いているか（言い分の向き付き）→ 句ごとに
//      「その句を書いたナレッジが入った番／入っていない番」で AI と竹内さんの句の有無を数える）。分かれ道は束が見つかった番／見つからない番の1つだけ
//      （見つからない番は句の数に入れず件数だけ）。
//   ② 前提: 束＝knowledge_apply_log（source=generate_reply）の同じ時刻の行（generate-reply の fetchKnowledge が1回の生成で1回 insert・14日で 13〜29行）。
//      その番の1つ前の返信の控えの行より後・その番の控えの時刻まで（最大24時間＝本番のナレッジの評価 save-reply-example の PRECISE_WINDOW_MS と同じ前提）の一番新しい束を、その番の下書きを作った生成とみなす
//      （書き手に見せたナレッジ id は控えに無い＝時刻で結ぶ近似・ずれは束の無い番と遅れの数で出す・控えに載せるのは台帳 #1836）。
//      ナレッジの本文は読むだけ（出力は id の頭8字・分類・数だけ）。
//   ③ 入れ物: 句は phrase-source の PHRASES と同じ語（開口語は本文の頭でなく語の有無・開口語の絵文字は数えない）。言い分の向き（pos 付ける／neg 付けない／mix）は
//      同じ文の後ろ（40字まで）の打ち消しの語と前の「×・NG・禁止」で決める近似。主の数は向きによらない「その句を書いている」で出し、向きは内訳だけ。
//      quality_daily の phrase_knowledge:*（列は足さない）。
//   ④ 言い直し（私の言い直し）: AI だけが書いた句の番に、その句を書いたナレッジが入っていたか。入っていた番と入っていない番で、AI と竹内さんの句の
//      付き方がどう違うか。古いナレッジ（昔の決まり）が書き手に句を入れているかを id ごとに数える。
// テスト: scripts/lib/__tests__/knowledge-phrase.test.ts
import { PHRASE_IDS, type PhraseId, type TurnPhraseReport } from "./phrase-source";

export type KPhraseId = Exclude<PhraseId, "op_emoji">;
export const K_PHRASE_IDS: readonly KPhraseId[] = PHRASE_IDS.filter((id): id is KPhraseId => id !== "op_emoji");
export type Stance = "pos" | "neg" | "mix";

const nfkc = (s: string) => String(s ?? "").normalize("NFKC");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CAT_RE = /^[a-z_]{1,24}$/;
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** ナレッジの本文でその句を書いているとみなす語（phrase-source の PHRASES と同じ語・開口語は本文の頭を見ない） */
export const MENTION_RE: Readonly<Record<KPhraseId, RegExp>> = {
  op_kashikomari: /かしこまりました|承知(?:いた|致)?しました|了解(?:いた|致)?しました|承りました/u,
  op_hai: /(?:^|[「『\n])はい(?=[\s、,!！。😊😌☺」』]|$)/u,
  op_thanks: /ありがとうございます|有難うございます|ありがとうございました/u,
  op_apology: /申し訳(?:ございません|ありません)|失礼(?:致|いた)しました|お待たせ(?:致|いた)?しました/u,
  nanisotsu: /何卒/u,
  zenryoku: /全力で(?:サポート|お部屋探し|お探し|探さ)/u,
  okigaru: /お気軽に/u,
  goyukkuri: /ごゆっくり/u,
  gosashu: /ご査収/u,
  omachi: /お待ちしております/u,
  ichido_shitsurei: /一度失礼(?:致|いた)します/u,
  gozaimasu: /(?<!ありがとう|有難う|おはよう|おめでとう|申し訳)ござい(?:ます|ません|ました)/u,
  emoji: /(?![🌟⭐])\p{Extended_Pictographic}/u,
};
/** 句の後ろ（同じ文＝「。」か改行まで・40字まで）の打ち消し（近似）: 句の直後か、句を囲む鉤括弧の直後の「ではなく・より」と、動詞の打ち消し
 *  （付けない・使わない・始めず・書きません 等）・禁止・避け 等。文の切れ目に「!」「?」を使わない（「何卒よろしくお願い致します!!」ではなく… の「!」で切れていた）。
 *  12/26 の目の点検（76本）: 「受け止め」の「止め」と「問題ない」の「ない」で付ける側を付けない側に数えていた→動詞を決めた打ち消しだけにした／
 *  鉤括弧の後の「ではなく」と「で始めず」を見落としていた→足した／読点の後の別の事の「避け」を数えていた→動詞の打ち消しは読点まで（ただし「その文を削除」のように
 *  句を指し直す語の後は読点を越えて見る） */
const NEG_AFTER_RE = /^[」』"']?(?:は|を|で|の)?(?:ではなく|じゃなく|でなく|よりも?)|^[^。\n「『]{0,40}?[」』][)）]?(?:は|を|で|の)?(?:ではなく|じゃなく|でなく|よりも?)|^[^。\n、,]{0,40}?(?:(?:付け|つけ|使わ|書か|入れ|言わ|用い|含め|添え|足さ|加え|続け|繰り返さ|載せ|置か|始め|出さ|送ら|返さ|入ら|し)(?:ない|ず)|(?:付け|つけ|使い|書き|入れ|言い|用い|含め|添え|足し|加え|続け|載せ|置き|始め|出し|送り|返し|入り|し)ません|禁止|避け|NG|不要|控え|やめ|削除|外す|外し|省く|省略|不自然|過剰|多用|しすぎ|し過ぎ|使い過ぎ|乱用|×|いけない|ダメ|だめ)|^[^。\n]{0,60}?(?:その|この|同じ)(?:文|一文|表現|句|言葉|フレーズ|定型句|締め)[^。\n、,]{0,12}?(?:削除|外し|外す|消し|消す|避け|使わ|付けな|書かな|不要|NG)/u;
/** 句の前（同じ文・60字まで）で一番後ろの印が NG の側（NG・×・悪い例・禁止・避けるべき・使わない）なら付けない側（OK・良い例 が後ろなら付ける側） */
const NG_MARK_RE = /NG|×|悪い例|禁止|避けるべき|使わない/gu;
const OK_MARK_RE = /OK|良い例/gu;
function negBefore(t: string, start: number): boolean {
  let seg = t.slice(Math.max(0, start - 60), start);
  const cut = Math.max(seg.lastIndexOf("。"), seg.lastIndexOf("\n"));
  if (cut >= 0) seg = seg.slice(cut + 1);
  const last = (re: RegExp) => { let i = -1; for (const m of seg.matchAll(re)) i = m.index ?? i; return i; };
  const ng = last(NG_MARK_RE);
  return ng >= 0 && ng > last(OK_MARK_RE);
}

/** ナレッジの本文が書いている句と、その向き（同じ句が何度出ても1つ・付ける文と付けない文が両方あれば mix） */
export function mentionsOf(content: unknown): Partial<Record<KPhraseId, Stance>> {
  const out: Partial<Record<KPhraseId, Stance>> = {};
  if (typeof content !== "string" || !content.trim()) return out;
  const t = nfkc(content).replace(/\r\n?/g, "\n");
  for (const id of K_PHRASE_IDS) {
    const src = MENTION_RE[id];
    const re = new RegExp(src.source, src.flags.includes("g") ? src.flags : `${src.flags}g`);
    let pos = 0, neg = 0;
    for (const m of t.matchAll(re)) {
      const start = m.index ?? 0, end = start + m[0].length;
      const tail = t.slice(end, end + 41);
      const cut = tail.search(/[。\n]/u);
      const after = cut >= 0 ? tail.slice(0, cut + 1) : tail;
      if (NEG_AFTER_RE.test(after) || negBefore(t, start)) neg++; else pos++;
      if (pos + neg >= 20) break;
    }
    if (pos + neg) out[id] = neg === 0 ? "pos" : pos === 0 ? "neg" : "mix";
  }
  return out;
}

// ─── その番の束を選ぶ ─────────────────────────────────────
/** 束を探す窓の長さ（その番の控えから最大24時間前まで・本番の save-reply-example PRECISE_WINDOW_MS と同じ。それより前の束は別の番の生成の恐れが大きい＝束の無い番に数える） */
export const BATCH_LOOKBACK_MS = 24 * 3_600_000;
/** 同じ束とみなす時刻の幅（1回の insert は同じ時刻・念のため3秒） */
export const BATCH_SAME_MS = 3_000;
/** その番の束を探す時刻の窓: 1つ前の返信の控えの行より後・その番の控えの時刻まで（最大24時間）。時刻が読めない番は null */
export function batchWindowOf(prevRowAtMs: number | null | undefined, atMs: number): { lo: number; hi: number } | null {
  if (typeof atMs !== "number" || !Number.isFinite(atMs)) return null;
  const floor = atMs - BATCH_LOOKBACK_MS;
  const prevOk = typeof prevRowAtMs === "number" && Number.isFinite(prevRowAtMs) && prevRowAtMs < atMs;
  return { lo: prevOk ? Math.max(prevRowAtMs as number, floor) : floor, hi: atMs };
}

export type ApplyLogRow = { knowledge_id?: unknown; applied_at?: unknown };
export type PickedBatch = { ids: string[]; at: number | null; stamps: number; bad: number; maybeCut: boolean };
/** 窓（lo より後・hi まで）の行から一番新しい束（一番新しい時刻から3秒以内）を選ぶ。行の並びは問わない。
 *  limit 行で切った読みで、読めた行が全部その束なら maybeCut（束が切れたかもしれない） */
export function latestBatchOf(rows: ReadonlyArray<ApplyLogRow> | null | undefined, opt: { lo?: number; hi?: number; limit?: number } = {}): PickedBatch {
  let bad = 0;
  const ok: Array<{ id: string; at: number }> = [];
  for (const r of rows ?? []) {
    const id = r && typeof r.knowledge_id === "string" ? r.knowledge_id.toLowerCase() : "";
    const at = r && typeof r.applied_at === "string" ? Date.parse(r.applied_at) : NaN;
    if (!UUID_RE.test(id) || !Number.isFinite(at)) { bad++; continue; }
    if ((opt.lo !== undefined && at <= opt.lo) || (opt.hi !== undefined && at > opt.hi)) continue;
    ok.push({ id, at });
  }
  if (!ok.length) return { ids: [], at: null, stamps: 0, bad, maybeCut: false };
  let top = -Infinity;
  for (const x of ok) if (x.at > top) top = x.at;
  const inBatch = ok.filter((x) => top - x.at <= BATCH_SAME_MS);
  const ids = [...new Set(inBatch.map((x) => x.id))].sort();
  const stamps = new Set(inBatch.map((x) => x.at)).size;
  const maybeCut = typeof opt.limit === "number" && (rows?.length ?? 0) >= opt.limit && inBatch.length === ok.length;
  return { ids, at: top, stamps, bad, maybeCut };
}

// ─── 束ね ─────────────────────────────────────────────
/** 束の中のナレッジ1本（本文は読むだけ）。status＝今の hypothesis_status（rejected は今は引かれない）・createdAt＝作った時刻 */
export type KnowledgeItemIn = { id: unknown; category?: unknown; content?: unknown; status?: unknown; createdAt?: unknown };
/** 番ごとの入力: 句の報告（phrase-source）と、その番の束のナレッジ（束が見つからない番は null か []） */
export type KnowledgeTurnIn = { report: TurnPhraseReport | null | undefined; applied: ReadonlyArray<KnowledgeItemIn> | null | undefined };
export type KnowledgeBucket = { n: number; ai: number; tk: number; both: number; aiOnly: number; tkOnly: number; writerAiOnly: number; noTraceAiOnly: number };
/** status＝今の状態（rejected／hypothesis／confirmed／to_be_verified／none／other）・month＝作った月（YYYY-MM・読めなければ none） */
export type KnowledgeItemStat = { cat: string; stance: Stance; status: string; month: string; applied: number; aiOnly: number; tkOnly: number; both: number; writerAiOnly: number };
export type KnowledgePhraseStat = {
  /** その句を書いたナレッジが入った番／入っていない番（束のある番だけ） */
  mention: KnowledgeBucket; noMention: KnowledgeBucket;
  /** 付ける向き（pos・mix）のナレッジが入った番・付けない向き（neg・mix）のナレッジが入った番 */
  posTurns: number; negTurns: number;
  /** 付ける向きのナレッジが入った番で、書き手が書き竹内さんは書かなかった */
  writerAiOnlyPos: number;
  /** 付けない向きのナレッジが入った番で、AI だけが書いた（決まりが効いていない）／竹内さんだけが書いた */
  aiOnlyNeg: number; tkOnlyNeg: number;
  /** 付ける向きのナレッジのうち今も引かれる（rejected でない）物が入った番・その番で書き手が書き竹内さんは書かなかった（今も直しが要る側） */
  posActiveTurns: number; writerAiOnlyPosActive: number;
  /** ナレッジ id（全部の字）→ 数（出力は頭8字だけ） */
  items: Record<string, KnowledgeItemStat>;
};
export type KnowledgeAggregate = {
  turns: number; skipped: Record<string, number>;
  withBatch: number; noBatch: number;
  /** 束の中のナレッジの数（番ごとに重ねない）・本文が無い（消えた）ナレッジの数 */
  appliedRows: number; missingContent: number;
  distinctItems: number; mentionItems: number;
  phrases: Record<KPhraseId, KnowledgePhraseStat>;
  problems: Record<string, number>;
};
const STATUS_RE = /^[a-z_]{1,24}$/;
const statusOf = (v: unknown) => (typeof v === "string" && v ? (STATUS_RE.test(v) ? v : "other") : "none");
const monthOf = (v: unknown) => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 7) : "none"; };
const bucket0 = (): KnowledgeBucket => ({ n: 0, ai: 0, tk: 0, both: 0, aiOnly: 0, tkOnly: 0, writerAiOnly: 0, noTraceAiOnly: 0 });

export function aggregateKnowledge(turns: ReadonlyArray<KnowledgeTurnIn>): KnowledgeAggregate {
  const phrases = {} as Record<KPhraseId, KnowledgePhraseStat>;
  for (const id of K_PHRASE_IDS) phrases[id] = { mention: bucket0(), noMention: bucket0(), posTurns: 0, negTurns: 0, writerAiOnlyPos: 0, aiOnlyNeg: 0, tkOnlyNeg: 0, posActiveTurns: 0, writerAiOnlyPosActive: 0, items: {} };
  const a: KnowledgeAggregate = { turns: 0, skipped: {}, withBatch: 0, noBatch: 0, appliedRows: 0, missingContent: 0, distinctItems: 0, mentionItems: 0, phrases, problems: {} };
  const cache = new Map<string, { cat: string; status: string; month: string; m: Partial<Record<KPhraseId, Stance>>; missing: boolean }>();
  const seen = new Set<string>();
  const mentionSeen = new Set<string>();
  for (const t of turns) {
    const r = t?.report;
    if (!r || typeof r !== "object") { bump(a.problems, "report_missing"); continue; }
    if (!r.ok) { bump(a.skipped, r.skip && /^[a-z_]{1,30}$/.test(r.skip) ? r.skip : "other"); continue; }
    a.turns++;
    if (t.applied != null && !Array.isArray(t.applied)) bump(a.problems, "applied_not_array");
    const applied = Array.isArray(t.applied) ? t.applied : [];
    const items: Array<{ id: string; cat: string; status: string; month: string; m: Partial<Record<KPhraseId, Stance>> }> = [];
    const turnIds = new Set<string>();
    for (const k of applied) {
      const id = k && typeof k.id === "string" ? k.id.toLowerCase() : "";
      if (!UUID_RE.test(id)) { bump(a.problems, "item_id_bad"); continue; }
      if (turnIds.has(id)) continue;
      turnIds.add(id);
      let c = cache.get(id);
      if (!c) {
        const missing = typeof k.content !== "string" || !k.content.trim();
        const catRaw = typeof k.category === "string" ? k.category : "";
        const cat = CAT_RE.test(catRaw) ? catRaw : catRaw ? "other" : "none";
        if (cat === "other") bump(a.problems, "category_not_ascii");
        const status = statusOf(k.status);
        if (status === "other") bump(a.problems, "status_not_ascii");
        c = { cat, status, month: monthOf(k.createdAt), m: missing ? {} : mentionsOf(k.content), missing };
        cache.set(id, c);
      }
      a.appliedRows++;
      if (c.missing) a.missingContent++;
      seen.add(id);
      items.push({ id, cat: c.cat, status: c.status, month: c.month, m: c.m });
    }
    if (!items.length) { a.noBatch++; continue; }
    a.withBatch++;
    for (const p of K_PHRASE_IDS) {
      const hRaw = r.has && typeof r.has === "object" ? r.has[p] : undefined;
      if (!hRaw) bump(a.problems, `has_missing:${p}`);
      const h = { ai: !!hRaw?.ai, tk: !!hRaw?.tk };
      const ment = items.filter((x) => x.m[p]);
      const st = a.phrases[p];
      const b = ment.length ? st.mention : st.noMention;
      const d = Array.isArray(r.diffs) ? r.diffs.find((x) => x.phrase === p) : undefined;
      const aiOnly = h.ai && !h.tk, tkOnly = !h.ai && h.tk, both = h.ai && h.tk;
      const writerAo = aiOnly && d?.dir === "ai_only" && d.mech === "writer";
      const noTraceAo = aiOnly && d?.dir === "ai_only" && d.mech === "no_trace";
      b.n++;
      if (h.ai) b.ai++;
      if (h.tk) b.tk++;
      if (both) b.both++;
      if (aiOnly) b.aiOnly++;
      if (tkOnly) b.tkOnly++;
      if (writerAo) b.writerAiOnly++;
      if (noTraceAo) b.noTraceAiOnly++;
      if (!ment.length) continue;
      const anyPos = ment.some((x) => x.m[p] !== "neg"), anyNeg = ment.some((x) => x.m[p] !== "pos");
      if (anyPos) { st.posTurns++; if (writerAo) st.writerAiOnlyPos++; }
      if (ment.some((x) => x.m[p] !== "neg" && x.status !== "rejected")) { st.posActiveTurns++; if (writerAo) st.writerAiOnlyPosActive++; }
      if (anyNeg) { st.negTurns++; if (aiOnly) st.aiOnlyNeg++; if (tkOnly) st.tkOnlyNeg++; }
      for (const x of ment) {
        mentionSeen.add(x.id);
        const s = st.items[x.id] ?? (st.items[x.id] = { cat: x.cat, stance: x.m[p] as Stance, status: x.status, month: x.month, applied: 0, aiOnly: 0, tkOnly: 0, both: 0, writerAiOnly: 0 });
        s.applied++;
        if (aiOnly) s.aiOnly++;
        if (tkOnly) s.tkOnly++;
        if (both) s.both++;
        if (writerAo) s.writerAiOnly++;
      }
    }
  }
  a.distinctItems = seen.size;
  a.mentionItems = mentionSeen.size;
  return a;
}

/** 束ねの数の食い違い（空なら良い） */
export function selfCheckKnowledge(a: KnowledgeAggregate): string[] {
  const bad: string[] = [];
  if (a.turns !== a.withBatch + a.noBatch) bad.push("turns_sum");
  if (a.missingContent > a.appliedRows) bad.push("missing_over");
  if (a.mentionItems > a.distinctItems) bad.push("mention_items_over");
  for (const p of K_PHRASE_IDS) {
    const s = a.phrases[p];
    if (s.mention.n + s.noMention.n !== a.withBatch) bad.push(`n_sum:${p}`);
    for (const [nm, b] of [["mention", s.mention], ["noMention", s.noMention]] as const) {
      if (b.ai !== b.both + b.aiOnly) bad.push(`ai_sum:${nm}:${p}`);
      if (b.tk !== b.both + b.tkOnly) bad.push(`tk_sum:${nm}:${p}`);
      if (b.writerAiOnly + b.noTraceAiOnly > b.aiOnly) bad.push(`mech_over:${nm}:${p}`);
      if (b.ai > b.n || b.tk > b.n) bad.push(`over_n:${nm}:${p}`);
    }
    if (s.posTurns > s.mention.n || s.negTurns > s.mention.n) bad.push(`stance_over:${p}`);
    if (s.posTurns + s.negTurns < s.mention.n) bad.push(`stance_under:${p}`);
    if (s.writerAiOnlyPos > s.mention.writerAiOnly) bad.push(`pos_over:${p}`);
    if (s.aiOnlyNeg > s.mention.aiOnly || s.tkOnlyNeg > s.mention.tkOnly) bad.push(`neg_over:${p}`);
    if (s.posActiveTurns > s.posTurns || s.writerAiOnlyPosActive > s.writerAiOnlyPos) bad.push(`active_over:${p}`);
    let applied = 0;
    for (const it of Object.values(s.items)) {
      if (it.aiOnly + it.tkOnly + it.both > it.applied) bad.push(`item_sum:${p}`);
      if (it.writerAiOnly > it.aiOnly) bad.push(`item_writer_over:${p}`);
      if (it.applied > s.mention.n) bad.push(`item_applied_over:${p}`);
      applied += it.applied;
    }
    if (applied < s.mention.n) bad.push(`item_applied_under:${p}`);
    if (s.mention.n === 0 && Object.keys(s.items).length) bad.push(`items_without_mention:${p}`);
  }
  return [...new Set(bad)];
}

/** 上位の1本: k＝id の頭8字・hs＝今の状態・m＝作った月・w＝出所の例を送った人（takeuchi／staff／unknown／none＝例が無い・呼ぶ側が渡した時だけ） */
export type KnowledgeTopItem = { k: string; cat: string; st: Stance; hs: string; m: string; w?: string; a: number; ao: number; wao: number; to: number; b: number };
const WRITER_KEYS = new Set(["takeuchi", "staff", "unknown", "none"]);
/** 句ごとのナレッジの並び（AI だけの番の多い順 → 竹内さんがその句を使った番の少ない順 → 入った番の多い順 → id） */
const rankItems = (s: KnowledgePhraseStat): Array<[string, KnowledgeItemStat]> => Object.entries(s.items)
  .sort((x, y) => y[1].aiOnly - x[1].aiOnly || (x[1].both + x[1].tkOnly) - (y[1].both + y[1].tkOnly) || y[1].applied - x[1].applied || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
/** 句ごとの上位のナレッジ（並びは rankItems・id は頭8字）。writerOf を渡すと出所の例を送った人（w）も付ける */
export function topKnowledgeItems(s: KnowledgePhraseStat, top = 5, writerOf?: (id: string) => string | undefined): KnowledgeTopItem[] {
  return rankItems(s).slice(0, Math.max(0, top)).map(([id, v]) => {
    const w = writerOf?.(id);
    return { k: id.slice(0, 8), cat: v.cat, st: v.stance, hs: v.status, m: v.month, ...(w !== undefined ? { w: WRITER_KEYS.has(w) ? w : "unknown" } : {}), a: v.applied, ao: v.aiOnly, wao: v.writerAiOnly, to: v.tkOnly, b: v.both };
  });
}
/** 句ごとの上位 perPhrase 本の id（全部の字・重ならない・出所の例を読む呼ぶ側に渡す） */
export function topKnowledgeIds(a: KnowledgeAggregate, perPhrase = 10): string[] {
  const out = new Set<string>();
  for (const p of K_PHRASE_IDS) for (const [id] of rankItems(a.phrases[p]).slice(0, Math.max(0, perPhrase))) out.add(id);
  return [...out].sort();
}

/** quality_daily の行（metric と数・detail は鍵と数だけ）。extra は数だけを渡す */
export type KnowledgeMetricRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
export function knowledgeMetricRows(a: KnowledgeAggregate, extra: Record<string, number> = {}, writerOf?: (id: string) => string | undefined): KnowledgeMetricRow[] {
  const rows: KnowledgeMetricRow[] = [];
  rows.push({
    metric: "phrase_knowledge:turns", value: a.withBatch, n: a.turns,
    detail: { noBatch: a.noBatch, appliedRows: a.appliedRows, missingContent: a.missingContent, distinctItems: a.distinctItems, mentionItems: a.mentionItems, skipped: a.skipped, problems: a.problems, ...extra },
  });
  for (const p of K_PHRASE_IDS) {
    const s = a.phrases[p];
    rows.push({
      metric: `phrase_knowledge:${p}`, value: s.mention.aiOnly, n: s.mention.n,
      detail: { mention: s.mention, noMention: s.noMention, posTurns: s.posTurns, negTurns: s.negTurns, writerAiOnlyPos: s.writerAiOnlyPos, posActiveTurns: s.posActiveTurns, writerAiOnlyPosActive: s.writerAiOnlyPosActive, aiOnlyNeg: s.aiOnlyNeg, tkOnlyNeg: s.tkOnlyNeg, items: Object.keys(s.items).length, top: topKnowledgeItems(s, 5, writerOf) },
    });
  }
  return rows;
}

/** 画面の1行（全体） */
export function knowledgeSummaryLine(a: KnowledgeAggregate): string {
  return `ナレッジ（その番の生成に入った束）: 束のある番 ${a.withBatch}/${a.turns}・束の中のナレッジ ${a.appliedRows}（本文の無い id ${a.missingContent}）・違うナレッジ ${a.distinctItems} 本のうち句を書いている ${a.mentionItems} 本`;
}
/** 画面の1行（句ごと） */
export function knowledgePhraseLine(a: KnowledgeAggregate, p: KPhraseId, top = 5, writerOf?: (id: string) => string | undefined): string {
  const s = a.phrases[p];
  const bl = (b: KnowledgeBucket) => `${b.n}番: AI だけ ${b.aiOnly}〔書き手 ${b.writerAiOnly}・控え無し ${b.noTraceAiOnly}〕・竹内さんだけ ${b.tkOnly}・両方 ${b.both}`;
  const tops = topKnowledgeItems(s, top, writerOf).map((x) => `${x.k}(${x.cat},${x.st},${x.hs},${x.m}${x.w ? `,${x.w}` : ""}) AIだけ${x.ao}/入った${x.a}・竹内さん${x.b + x.to}`).join("・");
  return `${p}: 書いたナレッジが入った ${bl(s.mention)}／入っていない ${bl(s.noMention)}｜付ける向き ${s.posTurns}番（書き手が書き竹内さんは書かない ${s.writerAiOnlyPos}・うち今も引かれるナレッジ ${s.writerAiOnlyPosActive}）・付けない向き ${s.negTurns}番（それでも AI だけ ${s.aiOnlyNeg}・竹内さんだけ ${s.tkOnlyNeg}）${tops ? `｜上位 ${tops}` : ""}`;
}
