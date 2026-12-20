// 2026-12-10 作業員C（統括役の決め・見張りの札）: 「こちらの資料の送り返し」の番の札。
//   こちらが送った物件の資料（画像）をお客様が送り返してきた番を数える（記録だけ・既定 off・SENDBACK_WATCH_MARK）。
//   入れ物: line_watch_turns.materials.reply.sendback = { n, interest }（新しい列は作らない）
//   n＝送り返された資料のうち、こちらが送った物件名に当たる件数／interest＝同じ番のお客様の文に関心の言葉があるか
//   例 effba46a 12/10: 送った10件のうち1件の資料が送り返され、ブレインは見積書を選んだ（正解は返信で内覧へ・q585）
//   送った物件名は台帳（aix_usage_logs.property_names 等）で「名前 号室」の形が多い → 号室の数字を落として名前で当てる

const MIN_NAME_LEN = 4;

/** 物件名の比べ用: NFKC・空白と記号を落とす・小文字・Ⅱ等は NFKC で II になる */
export function normSendbackName(s: string): string {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s　・･\-－ー‐_()（）「」『』【】]/g, "")
    .trim();
}

/** 送った物件名から号室を落とす（「スプランディッド難波SOUTH 809号室」→「スプランディッド難波SOUTH」） */
export function stripRoomSuffix(name: string): string {
  return String(name ?? "")
    .replace(/[\s　]*\d{2,5}\s*号室?\s*$/u, "")
    .replace(/[\s　]+\d{2,5}\s*$/u, "")
    .trim();
}

/** お客様の文（画像の読みを含む）から【物件の資料】の物件名と号室を取り出す（1通に資料が複数あってよい） */
export function sendbackItemsOf(text: string): { name: string; room: string | null }[] {
  const t = String(text ?? "");
  if (!/【物件の資料】/.test(t)) return [];
  const out: { name: string; room: string | null }[] = [];
  const re = /物件名[：:][ 　]*([^\n：:]+)(?:\n[ 　]*号室名[：:][ 　]*(\d{2,5}))?/gu;
  for (const m of t.matchAll(re)) {
    const name = m[1].replace(/[ 　]?(号室名|所在地|物件種目|賃料|間取り|専有面積).*$/u, "").trim();
    if (name) out.push({ name, room: m[2] ? String(Number(m[2])) : null });
  }
  return out;
}

/** 文字の2つ組の重なり（Dice）。画像の読みの誤り（「難波」→「雑賀」）を許すため */
export function nameDice(a: string, b: string): number {
  if (a === b) return 1;
  const bi = (s: string) => { const r: string[] = []; const c = [...s]; for (let i = 0; i + 1 < c.length; i++) r.push(c[i] + c[i + 1]); return r; };
  const x = bi(a), y = bi(b);
  if (!x.length || !y.length) return 0;
  const pool = new Map<string, number>();
  for (const g of y) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of x) { const k = pool.get(g) ?? 0; if (k > 0) { hit++; pool.set(g, k - 1); } }
  return (2 * hit) / (x.length + y.length);
}

export const SENDBACK_INTEREST_RE = /気にな|興味|見てみたい|見たい|いいな|良さそう|よさそう|行ってみたい|内覧|内見|見学/u;

export type SendbackMark = { n: number; interest: boolean };

const NAME_DICE_MIN = 0.7; // 名前だけで当てる線（セレクト／クチュールの取り違え 0.57 は落ちる・雑賀／難波 0.75 は当たる）
const ROOM_DICE_MIN = 0.5; // 号室の数字が同じ時の線

/** 送り返しの札。当たりが0件なら null（札を付けない）。n＝当たった送った物件の数 */
export function sendbackOf(input: { customerTexts: string[]; sentNames: string[] }): SendbackMark | null {
  const sent = (input.sentNames ?? []).map((raw) => {
    const room = String(raw ?? "").match(/(\d{2,5})\s*(?:号室?)?\s*$/u)?.[1];
    return { key: normSendbackName(stripRoomSuffix(raw)), room: room ? String(Number(room)) : null };
  }).filter((s) => s.key.length >= MIN_NAME_LEN);
  if (!sent.length) return null;
  const texts = (input.customerTexts ?? []).map((t) => String(t ?? ""));
  const hit = new Set<string>();
  for (const t of texts) {
    for (const it of sendbackItemsOf(t)) {
      const nm = normSendbackName(it.name);
      if (nm.length < MIN_NAME_LEN) continue;
      let best: { key: string; d: number } | null = null;
      for (const s of sent) {
        const d = s.key === nm || s.key.includes(nm) || nm.includes(s.key) ? 1 : nameDice(s.key, nm);
        const ok = d >= NAME_DICE_MIN || (it.room != null && s.room === it.room && d >= ROOM_DICE_MIN);
        if (ok && (!best || d > best.d)) best = { key: s.key, d };
      }
      if (best) hit.add(best.key);
    }
  }
  if (!hit.size) return null;
  // 関心の言葉は資料の読みの部分を除いたお客様自身の文で見る（資料の中の「内覧」等の字で当てない）
  const own = texts.map((t) => {
    if (!/【物件の資料】/.test(t)) return t;
    const cut = t.indexOf("[画像]");
    return t.slice(0, cut >= 0 ? cut : t.indexOf("【物件の資料】"));
  }).join("\n");
  return { n: hit.size, interest: SENDBACK_INTEREST_RE.test(own) };
}
