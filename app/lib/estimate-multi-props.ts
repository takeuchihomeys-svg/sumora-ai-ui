// app/lib/estimate-multi-props.ts — 複数の物件の見積を頼まれた番に、今の番の物件を複数で持つ（純関数・LLM/DB なし）
//   2026-12-02 作業員A（統括役の頼み・C の estimate-mixup-1202.md の A 型・竹内さんの確認⑤「2件とも御見積書・1件だけは×」）:
//     本番の見積書の取り違え9件のうち A 型5件は、複数の物件の見積を頼まれた番なのに、ブレインの今の番の物件が1件だった。
//     ad97cd40（10/12）は「この3つ全部初期費用知りたい」で、3件の名前は送った資料の読みで届いていたのに、3件の外の前の物件を指した（本当の取り違え）。
//   ここで決まった計算で「頼まれた物件のまとまり」を出し、current_properties の先頭に並べる（見積書の AIX の物件の選びが上に出す）。ブレインの current_property は変えない。
//     ① 指し示し（この3つ・こちらの2件・全部・両方）＋見積の問い → 直前に送ったまとまり（今の通の前 60分以内に送った物件・送った順）
//     ② 今の通に送った物件の名前が2件以上 → その物件（043502cc「AとBの見積」）
//     ③ こちらが2件以上の見積を約束していてまだ送っていない（行動台帳 estimate_declared の estimateFor） → その物件（615499ba）
//   スイッチ ESTIMATE_MULTI_PROPS（既定 off・段階で読む）・印 material_marks.estimate_multi_props（件数）
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const estimateMultiPropsOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("ESTIMATE_MULTI_PROPS", env, STAGE_OFF);

const ESTIMATE_ASK_RE = /見積|初期費用|費用|いくら|おいくら|金額/;
/** 複数を指す言い方（この3つ・こちらの2件・全部・両方・どちらも・それぞれ） */
const MULTI_DEIXIS_RE = /(?:この|こちらの|これらの?|それらの?|その)\s*(?:[2-9２-９]|二|三|四|五)\s*(?:つ|件|部屋|室|物件)|(?:[2-9２-９]|二|三|四|五)\s*(?:つ|件|部屋)\s*(?:とも|全部|すべて|全て)|全部|すべて|全て|両方|どちらも|どれも|それぞれ/;
const KANJI_N: Record<string, number> = { 二: 2, 三: 3, 四: 4, 五: 5 };
/** 「この3つ」の数（無ければ null） */
export function deixisCount(t: string): number | null {
  const m = String(t ?? "").normalize("NFKC").match(/(?:この|こちらの|これらの?|それらの?|その)\s*([2-9]|二|三|四|五)\s*(?:つ|件|部屋|室|物件)/);
  if (!m) return null;
  return KANJI_N[m[1]] ?? Number(m[1]);
}
const coreOf = (n: string) => String(n ?? "").normalize("NFKC").replace(/\s+/g, "").replace(/[0-9]{1,4}(?:号室?)?$/, "").toLowerCase();
const label = (p: { property_name: string; room_no?: string | null }) => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`.trim();

export type MultiPropsInput = {
  turnText: string;
  turnAtMs: number;
  /** 送った物件（sent_props の行・お客様に送った物・共有だけは除いてから渡す） */
  sent: ReadonlyArray<{ property_name: string; room_no?: string | null; sent_at: string }>;
  /** まだ送っていない見積の約束の物件（estimate_declared の estimateFor） */
  estimateDeclaredFor?: ReadonlyArray<string> | null;
};
export type MultiProps = { names: string[]; why: "deixis" | "named" | "declared" } | null;

/** 頼まれた物件のまとまり（2件以上の時だけ・無ければ null） */
export function estimateMultiPropsOf(i: MultiPropsInput): MultiProps {
  const t = String(i.turnText ?? "").normalize("NFKC");
  const isEst = ESTIMATE_ASK_RE.test(t);
  // ② 名前で2件以上
  if (isEst) {
    const tc = t.replace(/\s+/g, "").toLowerCase();
    const named: string[] = [];
    for (const p of i.sent) { const c = coreOf(p.property_name); if (c.length >= 3 && tc.includes(c) && !named.some((x) => coreOf(x) === c)) named.push(label(p)); }
    if (named.length >= 2) return { names: named.slice(0, 5), why: "named" };
  }
  // ① 指し示し → 直前のまとまり（60分以内・送った順）
  if (isEst && MULTI_DEIXIS_RE.test(t)) {
    const batch = [...i.sent].filter((p) => { const ms = Date.parse(p.sent_at); return Number.isFinite(ms) && ms <= i.turnAtMs && ms >= i.turnAtMs - 60 * 60_000; })
      .sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at));
    const uniq: string[] = [];
    for (const p of batch) { const l = label(p); if (!uniq.some((x) => coreOf(x) === coreOf(l) && x === l)) uniq.push(l); }
    const n = deixisCount(t);
    const pick = n && uniq.length >= n ? uniq.slice(-n) : uniq;
    if (pick.length >= 2) return { names: pick.slice(0, 5), why: "deixis" };
  }
  // ③ 2件以上の見積の約束がまだ果たされていない
  const dec = (i.estimateDeclaredFor ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
  if (dec.length >= 2) return { names: [...new Set(dec)].slice(0, 5), why: "declared" };
  return null;
}

/** まとまりを current_properties の先頭に（同じ物件は1つ・最大5） */
export function mergeMultiFirst(multi: ReadonlyArray<string>, base: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  for (const n of [...multi, ...base]) { const c = coreOf(n); if (!n.trim() || out.some((x) => x === n || (coreOf(x) === c && c.length >= 3 && x.replace(/\D/g, "") === n.replace(/\D/g, "")))) continue; out.push(n.slice(0, 40)); }
  return out.slice(0, 5);
}

/** brain-core から呼ぶ1つの口（2026-12-02: brain-core の大きな関数の上限）。off・お客様の番でない・まとまりが無い時は base のまま。並べた時は印 estimate_multi_props */
export function currentPropertiesWithMulti(base: string[], i: { isCustomerTurn: boolean; turnText: string; turnAtIso: string | null | undefined; sent: ReadonlyArray<{ property_name: string; room_no?: string | null; sent_at: string; shared_only?: boolean }>; ledgerEntries: ReadonlyArray<{ kind: string; status: string; fulfilledBy?: number | null; estimateFor?: string[] }> }, marks: Record<string, number> | ((k: string, n: number) => void), conversationId?: string | null, env?: Env): string[] {
  try {
    if (!estimateMultiPropsOn(env) || !i.isCustomerTurn) return base;
    const mp = estimateMultiPropsOf({ turnText: i.turnText, turnAtMs: Date.parse(String(i.turnAtIso ?? "")), sent: i.sent.filter((p) => !p.shared_only), estimateDeclaredFor: i.ledgerEntries.filter((e) => e.kind === "estimate_declared" && e.status === "promised" && e.fulfilledBy == null).flatMap((e) => e.estimateFor ?? []) });
    if (!mp) return base;
    const put = typeof marks === "function" ? marks : (k: string, n: number) => { marks[k] = n; };
    put("estimate_multi_props", mp.names.length);
    console.log(JSON.stringify({ tag: "brain:estimate-multi-props", conversationId: conversationId ?? null, why: mp.why, n: mp.names.length }));
    return mergeMultiFirst(mp.names, base);
  } catch { return base; }
}
