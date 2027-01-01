// scripts/lib/root-keys.ts — 台帳の行の「根の鍵」（その行の根が説明する竹内さんとの一致の外れの根）を書く側と数える側で1つにする（#2235 問1・純関数・DB 0・LLM 0）
//
// 2027-01-01 作業員W1（統括役の問1 の答え・竹内さんの DDL の答え待ち）:
//   見立て係（backlog-st2）の並べは「柱の列の点＋その行の根が説明する外れの件数」。今は外れの根の鍵（quality_daily root_layer の型・検出器の鍵 B21 等）と
//   弱い所の表（brain_weaknesses の key）が台帳の id を持たず、台帳の行は題の語で当てるしかない（止まった 141行のうち当たり 0＝穴3）。
//   行に根の鍵の欄（work_items.root_keys TEXT[]）を持たせ、行を作る道具と外れの根の数えがここの関数で書き、数える側も同じ鍵で数える。
//   列が入るまでは題の語で当てる（rootKeysFromText・今までと同じ当て方）。列が入ったら列を先に読む（missOfRow）。
// 理解の書面（絶対ルール 8）:
//   ① 形: 行1本 → 鍵の集合（順は決まった並び・重ねない・上限つき）。流れの分かれ道ではない。数える時は鍵ごとの件数を足す
//   ② 前提: 入口＝行を作る道具（found-gap-ledger・weakness-bridge-run・audit-brain-direction-loss 等）が持っている根の名・外れの根の数え（root-cause-diff の型の鍵）。
//      出口＝行の root_keys（書く）と外れの件数（数える）。例外: 層の合計（root_layer:<層>）と進み（root_layer:progress）と直った型（root_layer_fixed・past）は鍵にしない
//   ③ 入れ物: 鍵は3種の頭つきの文字: root:<層>:<型>（型の鍵そのまま）／det:<検出器>（B21・X02 等・層をまたいで1つ）／weak:<弱い所の key>。
//      検出器の型（root_layer:override:B21 と root_layer:read:B21）は det:B21 に寄せる（同じ直しで両方が減る＝二重に数えない）
//   ④ 言い直し: 行が「どの外れの根を直すか」を列で持てば、題の書き方に頼らず外れの件数で並べられる。書く側と数える側が同じ関数なので鍵の形が割れない

/** 1行に持つ鍵の上限（束の行でも 12 で十分・長い配列は読む側の費用になる） */
export const ROOT_KEYS_MAX = 12;
export const ROOT_KEY_KINDS = ["det", "root", "weak"] as const;
export type RootKeyKind = (typeof ROOT_KEY_KINDS)[number];

const DET_RE = /^[A-Z][A-Z0-9]{1,5}$/;
const ROOT_TYPE_RE = /^[a-z_]+(?::[A-Za-z0-9_\-]+)+$/;
/** 弱い所の key（本番は 18〜80字・ほとんどが英数と記号）。空白と改行は入れない */
const WEAK_RE = /^[^\s]{6,80}$/;
const nfkc = (s: string) => s.normalize("NFKC").trim();

/** 鍵を1つそろえる（頭つき・形が合わない物は null＝書かない） */
export function rootKeyNorm(k: string | null | undefined): string | null {
  if (!k) return null;
  const s = nfkc(k);
  const m = s.match(/^(det|root|weak):(.+)$/);
  if (!m) return null;
  const [, kind, rest] = m;
  if (kind === "det") return DET_RE.test(rest) ? `det:${rest}` : null;
  if (kind === "weak") return WEAK_RE.test(rest) ? `weak:${rest}` : null;
  // root:<層>:<型>: 型が検出器の鍵なら det へ寄せる（層をまたいで1つ）
  if (!ROOT_TYPE_RE.test(rest)) return null;
  const parts = rest.split(":");
  const last = parts[parts.length - 1];
  if (parts.length === 2 && DET_RE.test(last)) return `det:${last}`;
  return `root:${rest}`;
}

const kindRank = (k: string) => ROOT_KEY_KINDS.indexOf(k.split(":")[0] as RootKeyKind);
/** 鍵を足す（今の鍵＋足す鍵・そろえる・重ねない・決まった並び＝種→字の順・上限）。書く側はこれを通す */
export function rootKeysMerge(existing: ReadonlyArray<string> | null | undefined, add: ReadonlyArray<string | null | undefined> = []): string[] {
  const out = new Set<string>();
  for (const k of [...(existing ?? []), ...add]) {
    const n = rootKeyNorm(k);
    if (n) out.add(n);
  }
  return [...out].sort((a, b) => kindRank(a) - kindRank(b) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, ROOT_KEYS_MAX);
}

/** 書く側の入口: 検出器の鍵・外れの根の型・弱い所の key から鍵を作る（行を作る道具が持っている名をそのまま渡す） */
export const detKeyOf = (code: string) => rootKeyNorm(`det:${code}`);
export const weakKeyOf = (key: string) => rootKeyNorm(`weak:${key}`);
/** quality_daily の metric（root_layer:<層>:<型>）から鍵。層の合計・進み・直った型・過去の型は鍵にしない（今の外れでない） */
export function rootKeyOfLayerMetric(metric: string | null | undefined): string | null {
  const m = (metric ?? "").match(/^root_layer:([a-z_]+):(.+)$/);
  if (!m) return null;
  return rootKeyNorm(`root:${m[1]}:${m[2]}`);
}

export type RootLayerRow = { metric: string; value: number | string | null; detail?: { ledger?: string | null } | null };
export type WeakRow = { key: string | null; occurrences: number | null };
/**
 * 鍵ごとの外れの件数（数える側）。quality_daily は同じ日の scope=all の root_layer の行だけを渡す（takeuchi の行を混ぜると二重になる）。
 * 検出器の型は det:<鍵> に寄せて足す（detail.ledger があればそれを先に使う）。弱い所は出た回数
 */
export function rootCountsOf(layerRows: ReadonlyArray<RootLayerRow>, weak: ReadonlyArray<WeakRow> = []): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string | null, v: number) => { if (k && Number.isFinite(v) && v > 0) out.set(k, (out.get(k) ?? 0) + v); };
  for (const r of layerRows) {
    const led = r.detail?.ledger;
    add(led && DET_RE.test(led) ? `det:${led}` : rootKeyOfLayerMetric(r.metric), Number(r.value ?? 0));
  }
  for (const w of weak) if (w.key) add(weakKeyOf(w.key), Number(w.occurrences ?? 0));
  return out;
}

/**
 * 列が無い行の当て方（今までの題の語の当て方と同じ・列が入った後は埋め戻しの案に使う）:
 *   検出器の鍵は語として出た時だけ（B21 が AB210 に当たらない）・弱い所の key は 6字以上がそのまま出た時・型の鍵は「<層>:<型>」の末尾の2つが出た時
 */
export function rootKeysFromText(text: string | null | undefined, counts: ReadonlyMap<string, number>): string[] {
  const s = nfkc(text ?? "");
  if (!s) return [];
  const hits: string[] = [];
  for (const k of counts.keys()) {
    const [kind, ...restParts] = k.split(":");
    const rest = restParts.join(":");
    if (kind === "det") { if (new RegExp(`(^|[^A-Za-z0-9])${rest}([^A-Za-z0-9]|$)`).test(s)) hits.push(k); }
    else if (kind === "weak") { if (rest.length >= 6 && s.includes(rest)) hits.push(k); }
    else if (kind === "root") {
      const tail = restParts.slice(-2).join(":");
      // 型の名が短い・ありふれた物（wording:- 等）は当てない
      if (/[a-z]{3,}_[a-z]/.test(tail) && s.includes(tail)) hits.push(k);
    }
  }
  return rootKeysMerge(hits);
}

export type RootKeyRow = { root_keys?: ReadonlyArray<string> | null; title?: string | null; next_step?: string | null };
/** 行の外れの件数（数える側の1つ）: 列があれば列で・無ければ題と次の一手の語で。出所も返す（列か語か） */
export function missOfRow(r: RootKeyRow, counts: ReadonlyMap<string, number>): { n: number; refs: string[]; keys: string[]; source: "column" | "text" | "none" } {
  const col = rootKeysMerge(r.root_keys ?? []);
  const keys = col.length ? col : rootKeysFromText(`${r.title ?? ""} ${r.next_step ?? ""}`, counts);
  const refs: string[] = [];
  let n = 0;
  for (const k of keys) {
    const v = counts.get(k) ?? 0;
    if (v > 0) { n += v; refs.push(k.length > 48 ? `${k.slice(0, 48)}…` : k); }
  }
  return { n, refs, keys, source: col.length ? "column" : keys.length ? "text" : "none" };
}
