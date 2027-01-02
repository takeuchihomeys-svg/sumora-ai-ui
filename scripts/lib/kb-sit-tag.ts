// scripts/lib/kb-sit-tag.ts — 札の無い決めに、毎晩 状況の札を付ける（純関数。台本は scripts/kb-sit-tag.ts）
//
// 2027-01-02 統括役（台帳 #2304・竹内さん 01/02「できる限り自動で自立してできるように」「外れてる部分をちゃんと原因見つけて強化するように」）。
//   なぜ: 竹内さんの決めがブレインの番に届く道は「コード」と「状況の表」の2つだけで、表は人が手で回した時にしか増えなかった（返信の決め 約1,350行のうち 約570行に札が無い）。
//   理解の書面: ①形＝毎晩の順の手（札の無い決めを選ぶ → 札を付ける → 関所 → 貯める → 数を出す）と、昼の束で表へ入れる合流。分かれ道＝関所を通らない札（見直し）・読めない答え（次の晩・3回で見直し）。
//     ②前提＝入口は現行の返信の決め（isReplyP1Decision）と表と引き継ぎ（inheritSituations）・出口は貯めた札（exam-cache/kb-sit/overlay.json）と quality_daily kb_sit:*。例外＝LLM が止まる晩（数だけ出す）・伏せ残りのある行（送らない）。
//     ③入れ物＝貯めた札に items（使う）・review（使わない・訳つき）・tries（読めなかった回数）の3つ。④言い直し:「新しい決めは、次の晩に札が付き、次の昼に番へ届く。届かない決めの数は毎朝見える」。
//   札の置き場は今は表（app/lib/kb-situations.json）＝本番へは昼の束で出る。設計知見の表に札の列ができたら（竹内さんの OK の後）、貯める先をその列に替える。
import { normalizeKbSituation, type KbSituation } from "../../app/lib/brain-kb-situation";
import { sitPct, type SitScore } from "./kb-sit-score";

export const KB_SIT_METRICS = { reach: "kb_sit:reach", fit: "kb_sit:fit", untagged: "kb_sit:untagged" } as const;
/** 札付けを流し始めた日（これより前の決めの「待ち日数」はこの日から数える＝貯まっていた分で初日から赤にしない） */
export const KB_SIT_FROM_DAY = "2027-01-02";
/** 読めない答えが続いたら見直しへ回す回数 */
export const KB_SIT_TRY_MAX = 3;

export type SitTagged = KbSituation & { at: string };
export type SitOverlay = { note: string; updatedAt: string; items: SitTagged[]; review: Array<{ id: string; why: string; at: string; sit?: KbSituation }>; tries: Record<string, number>; /** 関所の2段とも前より悪かった＝表に入れない（次の晩にもう一度見る） */ hold?: boolean };
export const emptyOverlay = (): SitOverlay => ({ note: "夜の札付け（scripts/kb-sit-tag.ts）が貯めた札。昼の束で --fold すると app/lib/kb-situations.json に入る", updatedAt: "", items: [], review: [], tries: {} });
/** 貯めた札の読み（壊れた字・知らない語彙は落とす） */
export function readOverlay(raw: unknown): SitOverlay {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<SitOverlay>, out = emptyOverlay();
  for (const x of Array.isArray(o.items) ? o.items : []) { const s = normalizeKbSituation(String(x?.id ?? ""), x); if (s && s.id) out.items.push({ ...s, at: String(x.at ?? "") }); }
  for (const x of Array.isArray(o.review) ? o.review : []) if (x?.id) out.review.push({ id: String(x.id), why: String(x.why ?? ""), at: String(x.at ?? ""), ...(x.sit ? { sit: x.sit } : {}) });
  for (const [k, v] of Object.entries(o.tries ?? {})) if (Number(v) > 0) out.tries[k] = Number(v);
  out.updatedAt = String(o.updatedAt ?? ""); if (o.hold === true) out.hold = true;
  return out;
}

/** 札の無い決め（新しい順）: 表・引き継ぎ・貯めた札・見直しのどれにも無い物 */
export function untaggedOf<R extends { id: string; created_at?: string | null }>(rows: readonly R[], ...has: ReadonlyArray<{ has(id: string): boolean }>): R[] {
  return rows.filter((r) => !has.some((h) => h.has(r.id))).sort((a, b) => (String(a.created_at ?? "") < String(b.created_at ?? "") ? 1 : -1));
}

/** 札付けの前置きに足す所（合図の語・中身の種類）。wide は付けさせない（きっかけの多い決めを広く当てるのは、人が読んで確かめた札だけ） */
export const KB_SIT_TAG_EXTRA = (topics: readonly string[]): string => `
次の2つも各行に足す（迷ったら []）:
cue（合図の語・0〜6個）: 決めが特定の言葉・話題にだけ効く時、その番のお客様の文に出てくる語。例「引越し業者の紹介はしていない」→ ["引越し業者","引っ越し業者","引越業者"]・「インターネットの契約は」→ ["ネット","Wi-Fi","インターネット"]。きっかけの語だけで足りる決めは []
topics（triggers に property_fact がある時だけ）: 問いの中身の種類。次の中から: ${topics.join(" / ")}。種類を問わない決めは []`;

/** 答え（JSON の配列）→ 札。知らない id は捨て、返ってこなかった行は missing。配列が読めなければ null（呼ぶ側が読み直す） */
export function parseSitAnswer(text: string, batch: ReadonlyArray<{ id: string }>): { items: KbSituation[]; missing: string[] } | null {
  const a = text.indexOf("["), b = text.lastIndexOf("]"); if (a < 0 || b <= a) return null;
  let arr: unknown; try { arr = JSON.parse(text.slice(a, b + 1)); } catch { return null; }
  if (!Array.isArray(arr)) return null;
  const got = new Map<string, KbSituation>();
  for (const x of arr as Array<Record<string, unknown>>) {
    const id = String(x?.id ?? ""), r = id.length >= 8 ? batch.find((z) => z.id === id || z.id.startsWith(id)) : undefined; if (!r || got.has(r.id)) continue;
    const { wide: _w, topics, cue, ...rest } = x; void _w; // 広く当てる印は LLM に付けさせない
    const s = normalizeKbSituation(r.id, { ...rest, ...(Array.isArray(topics) && topics.length ? { topics } : {}), ...(Array.isArray(cue) && cue.length ? { cue } : {}) });
    if (s) got.set(r.id, s);
  }
  return { items: [...got.values()], missing: batch.filter((z) => !got.has(z.id)).map((z) => z.id) };
}

/** 関所の2段（出た数・合う割合）: ゆるい方から。1段目で前より悪くなければそこで止める */
export const SIT_GATE_STEPS: ReadonlyArray<{ n: number; rate: number }> = [{ n: 5, rate: 0.3 }, { n: 3, rate: 0.5 }];
/** 前（貯めた札なし）より悪くないか: 合う割合は 1ポイントまでの下がりを許す・届く数と合う決めのある番は減らさない */
export const sitNotWorse = (base: SitScore, cur: SitScore): boolean => cur.reach >= base.reach && cur.helped >= base.helped && sitPct(cur.fits, cur.pulled) >= sitPct(base.fits, base.pulled) - 1;
/**
 * 関所（純関数）: 新しい札だけを見て、試験の番で向きが合わない札を外す。1つ外すと空いた席に別の札が出るので、出なくなるまで見直す。
 *   2段とも前より悪い時は hold＝その晩の札は全部使わない（訳つきで見直しへ）
 */
export function gateSitTags(o: { base: SitScore; newIds: readonly string[]; scoreWithout: (drop: ReadonlySet<string>) => SitScore }): { drop: Map<string, string>; after: SitScore; hold: boolean } {
  const isNew = new Set(o.newIds), drop = new Map<string, string>(); let cur = o.scoreWithout(new Set());
  for (const st of SIT_GATE_STEPS) {
    for (let k = 0; k < 8; k++) {
      const bad = cur.use.filter((u) => isNew.has(u.id) && !drop.has(u.id) && u.n >= st.n && u.ok / u.n < st.rate); if (!bad.length) break;
      for (const b of bad) drop.set(b.id, `試験の番に ${b.n}回出て、向きが合うのは ${b.ok}回`);
      cur = o.scoreWithout(new Set(drop.keys()));
    }
    if (sitNotWorse(o.base, cur)) return { drop, after: cur, hold: false };
  }
  return { drop, after: cur, hold: true };
}

const day = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** 札待ちの一番古い日数（作った日か流し始めた日の遅い方から） */
export function oldestWaitDays(rows: ReadonlyArray<{ created_at?: string | null }>, nowMs: number): number | null {
  const from = Date.parse(`${KB_SIT_FROM_DAY}T00:00:00+09:00`), at = rows.map((r) => Date.parse(String(r.created_at ?? ""))).filter(Number.isFinite).map((t) => Math.max(t, from));
  return at.length ? Math.max(0, Math.floor((nowMs - Math.min(...at)) / 86_400_000)) : null;
}
export type KbSitDetail = { decisions: number; untagged: number; waiting: number; review: number; oldestDays: number | null; tagged: number; usd: number; withOverlay: { reach: number; fit: number } | null; worst: Array<{ id8: string; n: number; ok: number }>; hold: boolean };
/** quality_daily の3行（晩の鍵の日・scope all）。値は本番が今引く形（表＋引き継ぎ）の数・貯めた札を入れた時の数は detail */
export function kbSitQdRows(d: string, s: SitScore, x: KbSitDetail): Array<{ day: string; metric: string; scope: "all"; value: number; n: number; detail: KbSitDetail }> {
  return [
    { day: d, metric: KB_SIT_METRICS.reach, scope: "all", value: sitPct(s.reach, s.made), n: s.made, detail: x },
    { day: d, metric: KB_SIT_METRICS.fit, scope: "all", value: sitPct(s.fits, s.pulled), n: s.pulled, detail: x },
    { day: d, metric: KB_SIT_METRICS.untagged, scope: "all", value: x.untagged, n: x.decisions, detail: x },
  ];
}
/** 晩の鍵（正午より前は前の日） */
export const kbSitNight = (nowMs: number): string => day(nowMs - 12 * 3_600_000);

/** 貯めた札を表へ（昼の束の --fold）: 表に無い id だけ足す・見直しの物は入れない・止め（hold）の間は何も入れない。入れた物は貯めた札から外す */
export function foldOverlay(table: ReadonlyArray<KbSituation>, ov: SitOverlay): { items: KbSituation[]; added: string[]; left: SitOverlay } {
  if (ov.hold) return { items: [...table], added: [], left: ov };
  const have = new Set(table.map((s) => s.id)), no = new Set(ov.review.map((r) => r.id));
  const add = ov.items.filter((s) => !have.has(s.id) && !no.has(s.id)).map(({ at: _at, ...s }) => { void _at; return s as KbSituation; });
  return { items: [...table, ...add].sort((a, b) => (a.id < b.id ? -1 : 1)), added: add.map((s) => s.id), left: { ...ov, items: [] } };
}

/** 台本の門（純関数・JST の時）: 札付け（DeepSeek）は 22〜8時だけ・書くのと DB の全行の読みは 22〜9時だけ。断る時は訳 */
export function kbSitRefuse(hour: number, o: { llm: boolean; write: boolean; db: boolean }): string | null {
  const day9 = hour >= 9 && hour < 22, day8 = hour >= 8 && hour < 22;
  if (o.llm && day8) return `札付け（DeepSeek）は 22〜8時だけ（今 ${hour}時）`;
  if ((o.write || o.db) && day9) return `${o.write ? "--write" : "DB の全行の読み"} は 22〜9時だけ（今 ${hour}時・昼は --kb=<写し> で数だけ）`;
  return null;
}
