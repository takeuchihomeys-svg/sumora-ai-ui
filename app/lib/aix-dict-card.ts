// app/lib/aix-dict-card.ts — AIX の種類ごとの札（使う時・前提・隣の AIX との境目・竹内さんの手本）を1か所で引く（台帳 #688・竹内さん 11/25「ここ大切に」・純関数・DB/LLM なし）
//
// 2026-12-15 作業員W1（統括役の頼み・19:11）: ブレインが AIX を細かく分かるための辞書。
//   中身はもう4か所に分かれてある（ここで書き直さない＝同じ文を2か所に書かない）:
//     使う時（when）・似たボタンとの線（lines）… aix-catalog の BUTTON_KNOW
//     前提（premise）・竹内さん本人の手本（examples）… aix-dictionary（AIX_DICTIONARY・AIX_DICTIONARY_FULL_ONLY）
//     返信／隣の AIX との境目の行（when → take・出所の KB id）… aix-boundary（AIX_BOUNDARIES）
//     一覧に足す境目の1行 … aix-catalog-boundary-notes（AIX_CATALOG_BOUNDARY_NOTES）
//   足りなかった物: ① ブレインの材料の辞書の1行（aix-dictionary）は「境目は別の行」で、境目の行（aix-boundary）は場面が当たった時だけ＝
//     次の一手の候補の AIX について、その AIX の境目を全部まとめて見る道が無い ② 種類ごとに4つのどれが欠けているかを数える物差しが無い
//     ③ 分からない境目を「竹内さんに聞く問い」として持つ場所が無い。
//   ここでは①〜③だけを作る。推測で埋めない: 隣の AIX は「線（lines）・境目の行・一覧の1行」の文字にボタン名が出てくる物だけ（決まった読み）。
//
// ■ スイッチ AIX_DICT_CARD（段で読む・既定 off）。off の時 aixDictCardLine は "" ＝今と1文字も変わらない。
// ■ 読み手につなぐ所の案（まだつないでいない・brain-core に行は足さない）:
//   brain-core の「aix-dictionary」の既存の1行（ad.aixDictionaryLineFor(ar.loc.next.aix) を呼ぶ所・控えの行 aix_dictionary）で、
//   呼ぶ関数を aixDictCardLineOr(ar.loc.next.aix, ad.aixDictionaryLineFor) に替える（引数の差し替えだけ・行は増えない）。
//   同じ行の門 ad.aixDictionaryAnyOn() にも ||（await import("@/app/lib/aix-dict-card")).aixDictCardOn() を足す（同じ行の中・辞書のスイッチが off でも札が出せる）。
//   on の時はこの札（境目つき）、off の時は今の辞書の1行。控えの行のキーは aix_dictionary のまま（材料の並び・印は変わらない）。
//   ⚠ on にするとブレインの材料の文が変わる＝試験（off/on）が要る。印は flowMarks.dct（今の辞書の印）をそのまま使える。
//
// テスト: app/lib/__tests__/aix-dict-card.test.ts
import { AIX_CATALOG } from "./aix-catalog";
import { AIX_DICTIONARY, AIX_DICTIONARY_FULL_ONLY, aixWhenOf, type DictEntry } from "./aix-dictionary";
import { AIX_BOUNDARIES, prevAixBoundaryV2On, type Boundary } from "./aix-boundary";
import { AIX_CATALOG_BOUNDARY_NOTES } from "./aix-catalog-boundary-notes";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;

export const aixDictCardOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("AIX_DICT_CARD", env, STAGE_OFF);

/** ボタン名の読み（画面のボタン名 aix-pickers／aix-catalog の button の字から。隣の AIX を文字から拾う時だけ使う） */
export const AIX_NAME_IN_TEXT: Readonly<Record<string, readonly string[]>> = {
  property_check_result: ["物件確認した"],
  property_send: ["物件ピックアップ"],
  property_recommendation: ["物件オススメ", "1件特にオススメ"],
  estimate_sheet: ["見積書送る"],
  viewing_invite: ["内覧日調整"],
  meeting_place: ["待ち合わせ"],
  application_push: ["申込へ"],
  followup_revive: ["追客する"],
  acknowledge_check: ["確認します"],
  condition_hearing: ["条件ヒアリング"],
  cost_explain: ["初期費用を説明"],
  cost_breakdown: ["初期費用について"],
  guarantor_info: ["保証会社について"],
  phone_call: ["電話をかける"],
  zenryoku_support: ["全力サポート"],
};
export const REPLY = "返信";

/** 文字に出てくる隣（自分は除く・"返信" も拾う） */
export function neighborsInText(text: string, self: string): string[] {
  const t = String(text ?? "");
  const out: string[] = [];
  for (const [k, names] of Object.entries(AIX_NAME_IN_TEXT)) if (k !== self && names.some((n) => t.includes(n))) out.push(k);
  if (/返信/.test(t)) out.push(REPLY);
  return out;
}

/** V2 の行がどの旧行に替わるか（aix-boundary の boundariesFor と同じ組。表には両方並ぶ） */
export const BOUNDARY_V2_REPLACES: Readonly<Record<string, string>> = {
  estimate_vs_check_v2_origin: "estimate_vs_check_prev_none",
  estimate_vs_check_v2_promise: "estimate_vs_check_prev_check",
  pickup_ack_v2_conditions: "pickup_ack_not_ready",
};
/** 今効いている側の境目の行（V2 が on なら V2・off なら旧行） */
export function currentBoundaries(v2On: boolean): Boundary[] {
  const replaced = new Set(Object.values(BOUNDARY_V2_REPLACES));
  return AIX_BOUNDARIES.filter((b) => (v2On ? !replaced.has(b.id) : !(b.id in BOUNDARY_V2_REPLACES)));
}

/** 設計知見にあってカタログの線（lines）に無かった境目（竹内さんの生の言葉・KB id 付き）。カタログを書き換えず、札にだけ足す */
export const KB_BOUNDARIES: readonly Boundary[] = [
  // 2026-12-15 竹内さんの答え（#688 の問い・統括役経由）を反映: d144af29（0796cefa の題の取り違えを置き換え）・56d334a6（d9d6ba29 退役）・a95995dd・7ea3753e
  { id: "kb_why_cheap", aix: "cost_explain", vs: "cost_breakdown", when: "『なぜ安い』と安さの理由を聞かれた", take: "【初期費用を説明】の説明の部分（竹内さん 10/21 C3「AIXの初期費用を説明の部分」）", source: "d144af29・2845c395" },
  { id: "kb_competitor_cheaper", aix: "estimate_sheet", vs: "cost_breakdown", when: "他社の見積書を見せて『ここより安くなりますか』と聞かれた", take: "【見積書送る】から割引した見積を送る（竹内さん 12/15「AIXの見積書からおくる」）。【初期費用について】はこの番では使わない", source: "56d334a6" },
  { id: "kb_recommend_then_own_room", aix: "property_check_result", vs: "estimate_sheet", when: "直前の AIX が物件オススメで、その後にお客様が自分で見つけた部屋（こちらが送っていない部屋）の見積を頼んだ", take: "先に【物件確認した】（空きを確かめる）・見積書はその後（送った部屋の見積は今まで通り見積書送る）", source: "a95995dd" },
  { id: "kb_followup_split", aix: "followup_revive", vs: "property_send", when: "返事が止まったお客様への追客", take: "物件（探す・送った物件・新しい物件）に関わる追客はいつも【物件ピックアップした】か【物件オススメ】で物件を送る。申込など物件以外の段取りの追客は【追客する】（竹内さん 12/15「物件関連の追客はいつも物件の方　申込などはAIXの追客する」）", source: "7ea3753e" },
  { id: "kb_phone_after", aix: REPLY, vs: "phone_call", when: "電話が終わった後のお礼・返事、または電話のボタンを送った直後の時刻の相談", take: "【電話をかける】は出さない（本番でスタッフが押し直したのは 0・手打ちの返信）", source: "ed35b9b4・2d78f8ab" },
];

export type DictCard = {
  aix: string;
  button: string;
  when: string;
  lines: string;
  premise: string;
  example: DictEntry["examples"][number] | null;
  boundaries: Boundary[];
  note: string;
  /** 片側だけの線を閉じる: 他の種類の線・一覧の1行のうち、この種類のボタン名が出てくる物（向こう側の言葉のまま） */
  mirror: Array<{ from: string; text: string }>;
  neighbors: string[];
  /** 欠けている物（使う時／前提／境目／手本） */
  gaps: Array<"使う時" | "前提" | "境目" | "手本">;
};

const catalogOf = (t: string) => AIX_CATALOG.find((c) => c.aixType === t && !c.picker) ?? AIX_CATALOG.find((c) => c.aixType === t);

/** 1種類の札（純関数）。カタログに無い種類は null */
export function aixDictCard(aixType: string, o: { v2On?: boolean } = {}): DictCard | null {
  const t = String(aixType ?? "").split("/")[0];
  const c = catalogOf(t);
  if (!c) return null;
  const d: DictEntry | undefined = AIX_DICTIONARY[t] ?? AIX_DICTIONARY_FULL_ONLY[t];
  const bs = [...currentBoundaries(o.v2On ?? prevAixBoundaryV2On()), ...KB_BOUNDARIES].filter((b) => b.aix === t || b.vs === t);
  const note = AIX_CATALOG_BOUNDARY_NOTES[t] ?? "";
  const lines = String(c.lines ?? "");
  const nb = new Set<string>([...neighborsInText(lines, t), ...neighborsInText(note, t)]);
  for (const b of bs) nb.add(b.aix === t ? b.vs : b.aix);
  const mirror: Array<{ from: string; text: string }> = [];
  for (const k of [...new Set(AIX_CATALOG.map((x) => x.aixType))]) {
    if (k === t) continue;
    const other = catalogOf(k);
    for (const txt of [String(other?.lines ?? ""), AIX_CATALOG_BOUNDARY_NOTES[k] ?? ""]) if (txt && neighborsInText(txt, k).includes(t)) { mirror.push({ from: k, text: txt }); nb.add(k); }
  }
  nb.delete(t);
  const card: DictCard = {
    aix: t, button: c.button, when: String(c.when ?? ""), lines,
    premise: d?.premise ?? "", example: d?.examples?.[0] ?? null,
    boundaries: bs, note, mirror, neighbors: [...nb], gaps: [],
  };
  if (!card.when.trim()) card.gaps.push("使う時");
  if (!card.premise.trim()) card.gaps.push("前提");
  if (!card.lines.trim() && !bs.length && !note && !mirror.length) card.gaps.push("境目");
  if (!card.example) card.gaps.push("手本");
  return card;
}

/** ブレインが選べる種類（カタログの brainSelectable）の一覧 */
export function brainSelectableTypes(): string[] {
  return [...new Set(AIX_CATALOG.filter((c) => c.brainSelectable).map((c) => c.aixType))];
}

/** 種類ごとの欠け（物差し・純関数）。片側だけ＝A の側に B との線があるのに、B の側に A が出てこない組 */
/** 種類ごとの欠け（物差し・純関数）。
 *  oneSided＝自分の側（線・一覧の1行・境目の行）に隣が出るのに、相手の自分の側に出てこない組（文字の上の片側）。
 *  open＝その中で、札の mirror（向こう側の線を持ってくる）でも閉じていない組（今は 0 のはず） */
export function aixDictCoverage(o: { v2On?: boolean } = {}): { cards: DictCard[]; oneSided: Array<{ aix: string; vs: string }>; open: Array<{ aix: string; vs: string }> } {
  const cards = brainSelectableTypes().map((t) => aixDictCard(t, o)).filter((c): c is DictCard => !!c);
  const own = new Map(cards.map((c) => {
    const ns = new Set<string>([...neighborsInText(c.lines, c.aix), ...neighborsInText(c.note, c.aix)]);
    for (const b of c.boundaries) ns.add(b.aix === c.aix ? b.vs : b.aix);
    return [c.aix, ns] as const;
  }));
  const by = new Map(cards.map((c) => [c.aix, c]));
  const oneSided: Array<{ aix: string; vs: string }> = [], open: Array<{ aix: string; vs: string }> = [];
  for (const c of cards) for (const n of own.get(c.aix) ?? []) {
    const other = by.get(n);
    if (!other || own.get(n)?.has(c.aix)) continue;
    oneSided.push({ aix: c.aix, vs: n });
    if (!other.mirror.some((m) => m.from === c.aix) && !other.neighbors.includes(c.aix)) open.push({ aix: c.aix, vs: n });
  }
  return { cards, oneSided, open };
}

/** 竹内さんに聞く問い（記録どうしが食い違う・境目が決まっていない所だけ。出所の生の言葉を持つ。推測で答えを書かない） */
export type OwnerQuestion = { id: string; aix: string; vs: string; question: string; evidence: string; /** 竹内さんの答え（生の言葉）と記録した KB。無い時は答え待ち */ answer?: { words: string; kb: string; boundary: string } };
/** 答え待ちの問い */
export const openOwnerQuestions = (): OwnerQuestion[] => AIX_DICT_OWNER_QUESTIONS.filter((q) => !q.answer);
export const AIX_DICT_OWNER_QUESTIONS: readonly OwnerQuestion[] = [
  {
    id: "competitor_estimate_cheaper",
    aix: "cost_breakdown", vs: REPLY,
    question: "お客様が他社の見積書を送って「ここより安くなりますか」と聞いた番は、こちらの御見積書をまだ送っていなければ返信（他社より抑えた見積の約束）、送った後なら AIX【初期費用について】、という分け方で合っていますか",
    answer: { words: "AIXの見積書からおくる", kb: "56d334a6", boundary: "kb_competitor_cheaper" },
    evidence: "2845c395（10/21）C2「AIXの初期費用についてからおくる」（他社の見積が安い）／87ff68e1（10/20）「相見積もりの依頼 — 他社より抑えた見積の約束と申込への背中押しで受ける」／12/13 統括役経由の答え「返信」（PREVAIX 型D）。どちらの記録にも『こちらの見積を送った後か』の言葉は無い",
  },
  {
    id: "estimate_after_recommend",
    aix: "estimate_sheet", vs: "property_check_result",
    question: "直前に送った AIX が 物件オススメ でも、その後にお客様が自分で見つけた部屋の見積を頼んだ番は、物件確認した（募集状況の確認）が先ですか",
    answer: { words: "物件確認したを先に", kb: "a95995dd", boundary: "kb_recommend_then_own_room" },
    evidence: "aix-boundary estimate_vs_check_prev_recommend「直前に送った AIX が 物件オススメ → 見積書送る」／9de893ed「費用を聞かれたら先に募集状況の確認はお客様が持ち込んだお部屋だけ（こちらが送った部屋は見積書送る 52件中47）」。部屋の出所で分ける V2 の行が prev_recommend には無い（12/13 作業員W1 の案・統括役の判断待ち）",
  },
  {
    id: "followup_vs_new_property",
    aix: "followup_revive", vs: "property_send",
    question: "お返事が止まったお客様への一手は、AIX【追客する】と、新しい物件を【物件ピックアップした】【物件オススメ】で送るのと、止まった日数や送れる物件の有無で、どう分けますか",
    answer: { words: "物件関連の追客はいつも物件の方　申込などはAIXの追客する", kb: "7ea3753e", boundary: "kb_followup_split" },
    evidence: "aix-catalog 追客する「お客様の返信が止まった（3日以上）・申込の書類が届かない」／d76e886d（10/08）竹内さん「追客は AIX の物件ピックアップ または 物件オススメ」（hot から外す数え方の決め）。2つの間の線は記録に無い",
  },
];

/** 竹内さんの答え待ちの問いと重なる境目の行（材料の1行には出さない・答えが出たら外す） */
export const OPEN_BOUNDARY_IDS: ReadonlySet<string> = new Set<string>(); // 12/15 3つとも答え済み（kb_competitor_cheaper は 56d334a6 で決まった）

/** 材料の1行（次の一手の候補の AIX・2つまで・off の時は ""）。境目は take と出所の KB id だけ（文を短く） */
export function aixDictCardLine(aixTypes: readonly string[], env?: Env, o: { v2On?: boolean } = {}): string {
  if (!aixDictCardOn(env)) return "";
  const cards = [...new Set(aixTypes.map((t) => String(t).split("/")[0]))].map((t) => aixDictCard(t, o)).filter((c): c is DictCard => !!c).slice(0, 2);
  if (!cards.length) return "";
  return `【AIX の辞書の札（使う時・前提・隣との境目・竹内さん本人の手本・材料・決めるのはあなた）】${cards.map((c) => {
    const parts: string[] = [];
    const w = aixWhenOf(c.aix);
    if (w) parts.push(`使う時＝${w}`);
    if (c.premise) parts.push(`前提＝${c.premise}`);
    if (c.lines) parts.push(`隣との線＝${c.lines}`);
    for (const b of [...c.boundaries.filter((x) => x.id.startsWith("kb_")), ...c.boundaries.filter((x) => !x.id.startsWith("kb_"))].filter((x) => !OPEN_BOUNDARY_IDS.has(x.id)).slice(0, 4)) parts.push(`境目＝${b.when} → ${b.take}（${b.source}）`);
    if (c.note) parts.push(`境目＝${c.note}`);
    for (const m of c.mirror.slice(0, 2)) parts.push(`${m.from} の側の線＝${m.text}`);
    if (c.example) parts.push(`手本＝お客様「${c.example.customer}」→ ${c.example.takeuchi}`);
    return `${c.aix}（${c.button}）: ${parts.join("／")}`;
  }).join("｜")}`;
}

/** つなぐ所の案の口: on ならこの札・off（か札が作れない）なら今の辞書の1行 */
export function aixDictCardLineOr(aixTypes: readonly string[], fallback: (t: readonly string[]) => string, env?: Env): string {
  return aixDictCardLine(aixTypes, env) || fallback(aixTypes);
}
