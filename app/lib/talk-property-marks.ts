// app/lib/talk-property-marks.ts — AIX ツールのトークの欄で、トークの中の物件名に印を付ける（純関数・画面だけ・DB も LLM も使わない）
//
// 2026-12-16 竹内さん「ここ一番左側にそのお客さんとのラインのトークの部分でるようにして…今の状態だとAIXツールとラインてらしあわせるひつようがあるので
//   かなりつかいにくい」（統括役経由）。AIX ツールの詳細（ピックアップの物件）とトークを照らし合わせやすくする:
//   ① トークの文の中の物件名（この画面の物件・送った物件）に印 ② どの物件がトークに出たか（カードの「💬 トークで話題」）
//   名前の比べ方: NFKC・空白を無視・大文字小文字を無視。3字未満の名前は印を付けない（「レオ」等が普通の文に当たる）。
/** brought＝お客様が送ってきた・聞いてきた物件でまだ確認の結果を返していない（/api/aix/brought-properties・2026-12-16 W4 KB ad4efacc 案1） */
export type TalkName = { name: string; sent: boolean; brought?: boolean };
export type TalkSeg = { text: string; key?: string; sent?: boolean; brought?: boolean };
export type TalkPattern = { key: string; name: string; sent: boolean; brought?: boolean; re: RegExp };

const nfkc = (s: string) => s.normalize("NFKC");
/** 物件名の鍵（NFKC・空白なし・小文字）。カードとトークの両方で同じ鍵を使う */
export function talkNameKey(name: string | null | undefined): string {
  return nfkc(String(name ?? "")).replace(/[\s　]+/g, "").toLowerCase();
}
const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 名前の一覧から印の型を作る（鍵で1つに・送った印はどれか1つが送っていれば送った・長い名前を先に＝「〇〇II」を「〇〇」より先に当てる） */
export function talkPatterns(names: ReadonlyArray<TalkName>): TalkPattern[] {
  const by = new Map<string, TalkName & { key: string }>();
  for (const n of names) {
    const key = talkNameKey(n.name);
    if (Array.from(key).length < 3) continue;
    const prev = by.get(key);
    by.set(key, { name: prev?.name ?? n.name, sent: !!prev?.sent || n.sent, brought: !!prev?.brought || !!n.brought, key });
  }
  return [...by.values()]
    .sort((a, b) => b.key.length - a.key.length)
    .map((n) => ({ key: n.key, name: n.name, sent: n.sent, brought: n.brought, re: new RegExp(Array.from(n.key).map(esc).join("[\\s\\u3000]*"), "gi") }));
}

/**
 * 文を印の付いた区切りに分ける。NFKC で当てて元の文の字で返す（全角・半角の違いを越える）。
 *   正規化で長さが変わる字（半角カナの濁点・㎡・Ⅰ）は塊ごとに元の位置へ戻す。重なった時は先（長い名前）を採る
 */
export function splitTalkMarks(text: string | null | undefined, pats: ReadonlyArray<TalkPattern>): TalkSeg[] {
  const src = String(text ?? "");
  if (!src || !pats.length) return src ? [{ text: src }] : [];
  // 元の文を「字＋後ろの半角の濁点・半濁点」の塊ごとに NFKC し、正規化した字ごとに元の位置（塊の始め・終わり）を持つ
  let hay = "";
  const from: number[] = [], to: number[] = [];
  const cps = Array.from(src);
  for (let i = 0, pos = 0; i < cps.length; ) {
    let j = i + 1;
    while (j < cps.length && /[ﾞﾟ゙゚]/.test(cps[j])) j++;
    const chunk = cps.slice(i, j).join("");
    const n = nfkc(chunk).toLowerCase();
    for (let k = 0; k < n.length; k++) { from.push(pos); to.push(pos + chunk.length); }
    hay += n;
    pos += chunk.length;
    i = j;
  }
  const hits: Array<{ s: number; e: number; p: TalkPattern }> = [];
  for (const p of pats) {
    p.re.lastIndex = 0;
    for (let m = p.re.exec(hay); m; m = p.re.exec(hay)) {
      if (!m[0].length) { p.re.lastIndex++; continue; }
      const s = from[m.index], e = to[m.index + m[0].length - 1];
      if (!hits.some((h) => s < h.e && h.s < e)) hits.push({ s, e, p });
    }
  }
  if (!hits.length) return [{ text: src }];
  hits.sort((a, b) => a.s - b.s);
  const out: TalkSeg[] = [];
  let at = 0;
  for (const h of hits) {
    if (h.s > at) out.push({ text: src.slice(at, h.s) });
    out.push({ text: src.slice(h.s, h.e), key: h.p.key, sent: h.p.sent, brought: h.p.brought });
    at = h.e;
  }
  if (at < src.length) out.push({ text: src.slice(at) });
  return out;
}

/** トークに出た物件の鍵 → 最後に出た通の番号（並びの中の位置） */
export function talkMentions(texts: ReadonlyArray<string | null | undefined>, pats: ReadonlyArray<TalkPattern>): Map<string, number> {
  const out = new Map<string, number>();
  texts.forEach((t, i) => { for (const seg of splitTalkMarks(t, pats)) if (seg.key) out.set(seg.key, i); });
  return out;
}

/** 通の種類（画像・スタンプ・ファイル・その他の決まった1行）。webhook が残す「[画像]」「[スタンプ]」「[ファイル]」「[動画]」等 */
export function talkKindOf(text: string | null | undefined, imageUrl?: string | null, fileUrl?: string | null): "image" | "sticker" | "file" | "other" | "text" {
  const t = String(text ?? "").trim();
  if (imageUrl || t.startsWith("[画像]")) return "image";
  if (t === "[スタンプ]") return "sticker";
  if (fileUrl || t.startsWith("[ファイル]")) return "file";
  if (/^\[(?:動画|音声|位置情報|その他)[^\]]*\]/.test(t)) return "other";
  return "text";
}
