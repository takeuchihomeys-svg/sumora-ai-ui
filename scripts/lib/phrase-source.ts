// scripts/lib/phrase-source.ts — 竹内さんの送った文と AI の下書きの違いを「句」ごとに見て、その句を入れた／消した出所を決める（純関数・DB なし・LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1833・竹内さん 12/26 15時台「絶対これ 70% ってのは根本的なところがあって固まってるから…かしこまりましたとか、
//   なんか昔の入ってるルールとかっていうのをちゃんと…変に入ってしまってるところとかあるから、途中で変なもの入ってきたりとか、
//   そういうところの根本的なところを見つけて、根本的に改善していかへんと一気に改善されへんのちゃうかな」・統括役の頼み ①）
//
// なぜ要るか（root-cause-diff との違い）:
//   root-cause-diff（12/10 作業員F）は差を部分（受け入れ・答え・次の一手…）と層（judge/read/material/override/gen/final/wording）に分ける。
//   ただし ①開口語・締め・何卒は数えない（CLOSE_RE で落とす・短い受け入れは wording の箱）②gen の層を出所に分けない
//   ＝途中で入った古い決まり（開口語の決め・締めの決め・何卒の決め・出口の書き換え）が gen と wording に埋もれる。
//   竹内さんの番を両側から読んだ6番（12/19〜20・abd833f0 769dd636 25e38538 1b7c97b4 ce4e60f7 6e4e8bdd）でも、違いの多くは書き手（LLM）でなく
//   コードの決め（greeting の開口語・closer の締めと何卒）と出口（enforceOpening・validateAndClean のゲート・wording_1002 の全スタッフの割合の決まり）から来ていた。
//
// 理解の書面（CLAUDE.md 8）:
//   ①形: 順に行う手。決め（開口語・締め・何卒・セル）→ 書き手の素の文（rawGen）→ 出口の列（exitEdits の順＝呼ばれた順）→ 下書き → 竹内さんの直し → 送った文。
//        分かれ道は1つ: 最終の点検の作り直し（final_check_regen）があると下書きの系統が gen 2 に切り替わり、gen 1 の出口の手は下書きに届かない
//        （ただし作り直しの書き手は gen 1 の下書きを見て書くので、gen 1 の出口が足した句を写すことがある＝viaRegen）。
//   ②前提: 句の出所は「下書きから後ろへ辿って最初に当たった手」。入口＝決めと書き手の素の文・出口＝下書き。
//        例外: 控えの無い番（7〜8月）→ no_trace／出口の控えが無い番（10/14 より前）→ 出口の名前は分からない（untraced_after_gen）／
//        下書きを使わなかった番（edit=rewrite）も数えるが edit の組で分けて見る。
//   ③入れ物: 控え（reply_context_snapshot）は開口語・締め・何卒の決めと出口の跡を持つが、書き手に見せた手本 id・ナレッジ id は持たない
//        → 手がかり（hints）は渡せる物（セルの手本の文 等）だけ。手本 id・ナレッジ id で数えるには、控えに載せる（記録だけ）のが先（台帳の子へ）。
//   ④言い直し（私の言い直し）: 竹内さんの送った文と AI の下書きの違いを句ごとに見て、その句を入れた（消した）のが どの決め・どの出口・書き手 なのかを
//        竹内さんの全部の番で数える。多い出所から、古い決まりの退役・届いていない決めを届ける・場面で分け直す。
//
// 出力は鍵・数・真偽だけ（本文・お客様の名前・下書きの文・出口の控えの文は持たない）。selfCheckPhraseReport が ASCII 以外の文字を止める。

import { contain, dice, partOf, sentences, type Part } from "../../app/lib/root-cause-diff";

// ─── 句の辞書 ─────────────────────────────────────────────
export const PHRASE_IDS = [
  "op_kashikomari", "op_hai", "op_thanks", "op_apology", "op_emoji",
  "nanisotsu", "zenryoku", "okigaru", "goyukkuri", "gosashu", "omachi", "ichido_shitsurei", "gozaimasu", "emoji",
] as const;
export type PhraseId = typeof PHRASE_IDS[number];
export type OpenerKey = "kashikomari" | "hai" | "thanks" | "apology" | "none";
export const OPENER_KEYS: readonly OpenerKey[] = ["kashikomari", "hai", "thanks", "apology", "none"];
/** 仕組み: exit＝出口が足した／消した・writer＝書き手の素の文にある・untraced_after_gen＝素の文に無いのに下書きにある（跡の無い後処理）・
 *  untraced_removed＝素の文にあったのに跡なく消えた・writer_missing＝書き手が書いていない・no_trace＝控えが無い */
export const MECHS = ["exit", "writer", "untraced_after_gen", "untraced_removed", "writer_missing", "no_trace"] as const;
export type Mech = typeof MECHS[number];
export type Dir = "ai_only" | "tk_only";
export type EditClass = "same" | "light" | "heavy" | "rewrite";
export type TraceLevel = "full" | "raw_only" | "exits_only" | "none";
export const REGEN_EXIT = "final_check_regen";

const nfkc = (s: string) => String(s ?? "").normalize("NFKC");
/** root-cause-diff の norm と同じ（記号・空白・絵文字を落とす） */
const norm = (s: string) => nfkc(s).replace(/[\s！!？?。、,.・「」『』（）()〜~ー…\u{1F000}-\u{1FFFF}☀-➿]/gu, "");
const longEnough = (s: string) => norm(s).length >= 4;
/** 物件名の印（🌟⭐）は絵文字に数えない */
const EMOJI_RE = /(?![🌟⭐])\p{Extended_Pictographic}/u;
const EMOJI_HEAD_RE = /^[\s‍️]*(?![🌟⭐])\p{Extended_Pictographic}/u;

// 挨拶の行・名前だけの行（先頭から剥がしてから開口語を見る＝本番の enforceOpening と同じ順）
const GREET_HEAD_RE = /^(?:[^\s。！!？?、,\n]{1,16}(?:さん|様|さま)[、,\s]*)?(?:お世話になっております|お世話になります|お疲れ様です|こんにちは|こんばんは|おはようございます|はじめまして|初めまして|夜分(?:遅く)?に?(?:失礼(?:致|いた)します|すみません|申し訳ございません)|ご無沙汰しております|お久しぶりです)[^。！!？?\n]*[。！!？?😊😌☺️️]*/u;
const NAME_LINE_RE = /^[^\s。！!？?、,\n]{1,16}(?:さん|様|さま)[😊😌☺️️]*[！!。]*[ \t　]*(?:\n|$)/u;
const NAME_PREFIX_RE = /^[^\s。！!？?、,\n]{1,16}(?:さん|様|さま)[、,][ \t　]*/u;
/** 先頭の挨拶の行・名前の行を剥がした本文 */
export function bodyOf(text: string): string {
  let t = nfkc(text).replace(/\r\n?/g, "\n");
  for (let i = 0; i < 6; i++) {
    const s = t.replace(/^[\s　]+/, "");
    const m = GREET_HEAD_RE.exec(s) ?? NAME_LINE_RE.exec(s) ?? NAME_PREFIX_RE.exec(s);
    if (!m || !m[0].length) { t = s; break; }
    t = s.slice(m[0].length);
  }
  return t.replace(/^[\s　]+/, "");
}

// greeting.ts OPENER_HEAD_RE と同じ語（承知・了解・承りました は本番の出口が かしこまりました に揃える）＋ お礼・お詫びの始まり
const OPENER_RES: Array<[Exclude<OpenerKey, "none">, RegExp]> = [
  ["kashikomari", /^(?:かしこまりました|承知(?:いた|致)?しました|了解(?:いた|致)?しました|承りました)/],
  ["hai", /^はい(?=[\s😊😌☺️！!。、,]|$)/u],
  ["thanks", /^[^。！!？?\n]{0,24}?(?:ありがとうございます|有難うございます|ありがとうございました)/],
  ["apology", /^(?:大変)?(?:申し訳(?:ございません|ありません)|失礼(?:致|いた)しました|お待たせ(?:致|いた)?しました)/],
];
/** 本文の頭の開口語（挨拶・名前の行の後）と、開口語の直後の絵文字 */
export function openerOf(text: string): { key: OpenerKey; emoji: boolean } {
  const b = bodyOf(text);
  for (const [k, re] of OPENER_RES) {
    const m = re.exec(b);
    if (m) return { key: k, emoji: EMOJI_HEAD_RE.test(b.slice(m[0].length)) };
  }
  return { key: "none", emoji: false };
}

type PhraseDef = { id: PhraseId; text: (t: string) => boolean; sent: (s: string) => boolean };
const reDef = (id: PhraseId, re: RegExp): PhraseDef => ({ id, text: (t) => re.test(nfkc(t)), sent: (s) => re.test(nfkc(s)) });
const openerDef = (id: PhraseId, k: OpenerKey): PhraseDef => ({ id, text: (t) => openerOf(t).key === k, sent: (s) => openerOf(s).key === k });
export const PHRASES: readonly PhraseDef[] = [
  openerDef("op_kashikomari", "kashikomari"),
  openerDef("op_hai", "hai"),
  openerDef("op_thanks", "thanks"),
  openerDef("op_apology", "apology"),
  { id: "op_emoji", text: (t) => openerOf(t).emoji, sent: (s) => openerOf(s).emoji },
  reDef("nanisotsu", /何卒/),
  reDef("zenryoku", /全力で(?:サポート|お部屋探し|お探し|探さ)/),
  reDef("okigaru", /お気軽に/),
  reDef("goyukkuri", /ごゆっくり/),
  reDef("gosashu", /ご査収/),
  reDef("omachi", /お待ちしております/),
  reDef("ichido_shitsurei", /一度失礼(?:致|いた)します/),
  // 「ございます」の言い回し（ありがとう・おはよう・申し訳 等の決まった語は数えない）
  reDef("gozaimasu", /(?<!ありがとう|有難う|おはよう|おめでとう|申し訳)ござい(?:ます|ません|ました)/),
  reDef("emoji", EMOJI_RE),
];
const PHRASE_OF = new Map<PhraseId, PhraseDef>(PHRASES.map((p) => [p.id, p]));
const OPENER_PHRASES = new Set<PhraseId>(["op_kashikomari", "op_hai", "op_thanks", "op_apology", "op_emoji"]);
/** 締めの決め（closer.kind）が入れる句（reply-context CLOSER_TEXT の文） */
export const CLOSER_PHRASE_KINDS: Readonly<Partial<Record<PhraseId, readonly string[]>>> = {
  zenryoku: ["commit_until_found"], gosashu: ["receive_check"], okigaru: ["open_door", "wait_softly"], goyukkuri: ["wait_softly"], omachi: ["await_contact"],
};

// ─── 決め・出口の理由を ASCII の鍵に（本文の欠片を持ち出さない） ──────────────────
const SAFE_KEY_RE = /^[A-Za-z0-9_.@-]{1,60}$/;
const safeKey = (s: string | null | undefined, dflt = "other") => (SAFE_KEY_RE.test(String(s ?? "")) ? String(s) : dflt);
// greeting.resolveOpener の理由の頭（版が変わった古い理由は other）
const OPENER_REASON_KEYS: Array<[RegExp, string]> = [
  [/^(?:first|late_apology)[:：]/, "greet_line"],
  [/^結果報告/, "deliverable"],
  [/^お客様が条件フォーム/, "condition_form"],
  [/^申込の案内の後/, "apply_guide_thinking"],
  [/^了承＋こちらが既に言った/, "ack_push"],
  [/^依頼・条件・断りの引き受け/, "accept_request"],
  [/^依頼形の質問/, "question_request"],
  [/^情報質問/, "question_info"],
  [/^了承＋行動要求/, "ack_action"],
  [/^了承・感想・保留/, "ack_only"],
  [/^懸念/, "concern"],
  [/^我々の質問への回答/, "answer"],
  [/^行動要求あり/, "action_default"],
  [/^分類不能/, "unclassified"],
  [/^復元/, "restored"],
];
export function openerReasonKey(reason: string | null | undefined): string {
  const r = String(reason ?? "").trim();
  if (!r) return "none";
  for (const [re, k] of OPENER_REASON_KEYS) if (re.test(r)) return k;
  return "other";
}
// reply-context.resolveCloser の理由の頭
const CLOSER_REASON_KEYS: Array<[RegExp, string]> = [
  [/^断り→/, "decline"],
  [/^持込予告→/, "will_send_later"],
  [/^成果物添付→/, "deliverable"],
  [/^日程確定/, "schedule_fixed"],
  [/^申込誘導の後の検討/, "apply_thinking"],
  [/^検討中→/, "thinking"],
  [/^質問回答で終える/, "question"],
  [/^節目だが初回でない/, "milestone_not_first"],
  [/^直前で全力サポート済み/, "prior_commit"],
  [/^具体宣言を伴う節目/, "milestone_commit"],
  [/^節目だが具体宣言が無い/, "milestone_no_decl"],
  [/^顧客への依頼/, "customer_task"],
  [/^進行中の事務往復/, "admin_ack"],
  [/^既定/, "default"],
];
export function closerReasonKey(reason: string | null | undefined, kind?: string | null): string {
  const r = String(reason ?? "").trim();
  const cell = /^PAIR_MATRIX\s+([A-Z][A-Z0-9_]{1,40})/.exec(r);
  if (cell) return `cell.${cell[1]}`;
  if (!r) return "none";
  for (const [re, k] of CLOSER_REASON_KEYS) if (re.test(r)) return k;
  // お客様の連絡予告（resolveAwaitContact の理由は文が場面ごとに違う）
  return kind === "await_contact" ? "await_contact" : "other";
}
// 出口が自分で返した理由（applySurfaceFixes の applied・最終の点検のコード・開口語の直し・wording_1002 の決まり）
const WHY_LABEL_KEYS: Array<[RegExp, string]> = [
  [/^開口語「[^」]*」→「[^」]*」（decision\.opener=([a-z]+)）/, "opener_to_decision"],
  [/^開口語「[^」]*」を除去（decision\.opener=none）/, "opener_removed_decision"],
  [/^開口語「[^」]*」→「はい/, "opener_to_hai_body"],
  [/^開口語「[^」]*」を除去（確かめの質問/, "opener_removed_confirm_q"],
  [/^開口語「[^」]*」を「[^」]*」に正規化/, "opener_normalize"],
  [/^冒頭を「/, "opening_line_fixed"],
  [/^LLM生成の冒頭挨拶を除去/, "greeting_removed"],
  [/^時刻の挨拶/, "time_greeting_removed"],
  [/^禁止語「お待たせ/, "omatase_removed"],
  [/^条件フォームへの感謝/, "condition_form_thanks"],
  [/^本文の頭の呼びかけ/, "call_removed"],
  [/^絵文字を外す/, "emoji_off"],
  [/^何時でも\/いつでも/, "itsudemo"],
  [/^さん達→さん/, "santachi"],
  [/^家族と相談/, "family_support"],
  [/^送っていない番のご査収/, "unsent_review_ack"],
  [/^約束だけの番のご査収/, "kasa_promise_only"],
  [/^書き方をお客様に合わせる/, "mirror_notation"],
  [/^顧客名修正/, "customer_name_fix"],
  [/^禁止ワード/, "banned_word"],
  [/^表層修正/, "surface_fix"],
  [/^surface[:：]/, "surface_fix"],
  [/^マークダウン/, "markdown"],
  [/^プレースホルダー/, "placeholder"],
];
// validate-reply のゲートの名前（GateEdit.rule・AIX_GATE_RULES の name）
const GATE_RULE_KEYS: Array<[RegExp, string]> = [
  [/^初期費用の中身の説明/, "initial_cost_detail"],
  [/^内覧候補日時/, "viewing_slots"],
  [/^見積金額内訳/, "estimate_breakdown"],
  [/^物件固有金額/, "property_amount"],
  [/^見積書カバー文/, "estimate_cover"],
  [/^待ち合わせ確定/, "meeting_fixed"],
  [/^見積作成宣言の繰り返し/, "estimate_redeclare"],
  [/^空室確認の再宣言/, "vacancy_redeclare"],
  [/^ピックアップ再宣言/, "pickup_redeclare"],
];
export function gateRuleKey(rule: string | null | undefined): string {
  const r = String(rule ?? "").trim();
  const ban = /^断言禁止[:：]\s*([A-Z][A-Z0-9_]{2,40})/.exec(r);
  if (ban) return `assert_ban.${ban[1]}`;
  for (const [re, k] of GATE_RULE_KEYS) if (re.test(r)) return k;
  return "other";
}
export function whyKeyOf(w: string | null | undefined): string {
  const s = String(w ?? "").trim();
  if (!s) return "other";
  // 文全体がコード（PAIR_ELEMENT_MISSING:warn・NAME_SLOT_FILLED）
  const whole = /^([A-Z][A-Z0-9_]{2,40})(?::([a-z_]{1,12}))?$/.exec(s);
  if (whole) return whole[2] ? `${whole[1]}.${whole[2]}` : whole[1];
  const aix = /^AIXゲート違反\(置換済\)[:：]\s*(.*)$/.exec(s);
  if (aix) return `aix_gate.${gateRuleKey(aix[1])}`;
  for (const [re, k] of WHY_LABEL_KEYS) {
    const m = re.exec(s);
    if (m) return k === "opener_to_decision" && m[1] ? `${k}.${m[1]}` : k;
  }
  // 文の中のコード（下線を含む大文字の語だけ＝AIX・LLM 等の略語は拾わない）
  const inner = /[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+/.exec(s);
  if (inner) return inner[0].slice(0, 40);
  return "other";
}
/** 出口の理由が本文の欠片（物件名・お客様の名前）になる出口は、決まった鍵だけにする */
const FIXED_WHY_BY_EXIT: Readonly<Record<string, string>> = { guardPropertyNames: "property_name", enforceCustomerName: "customer_name" };

// ─── 入力 ─────────────────────────────────────────────
export type ExitEditIn = { gen?: number | null; exit: string; removed?: string[] | null; added?: string[] | null; why?: string[] | null };
export type GateEditIn = { rule?: string | null; before?: string | null; after?: string | null };
export type PhraseTurnIn = {
  /** スタッフに見せた最後の下書き（ai_reply_examples.ai_draft） */
  draft: string;
  /** 送った文（ai_reply_examples.sent_reply） */
  sent: string;
  /** 書き手の素の文の版（postprocess.rawGen・古い順）。控えが無ければ null */
  rawGen?: string[] | null;
  /** 出口の控え（postprocess.exitEdits・呼ばれた順）。鍵が無い（10/14 より前）なら undefined・控えはあるが何も変えていないなら null か [] */
  exitEdits?: ExitEditIn[] | null;
  /** validate-reply のゲートの控え（postprocess.gateEdits・最後の生成の分） */
  gateEdits?: GateEditIn[] | null;
  greeting?: { opener?: string | null; openerReason?: string | null; openerStrict?: boolean | null } | null;
  closer?: { kind?: string | null; nanisotsu?: boolean | null; reason?: string | null } | null;
  /** 往復のセル（turnPair.ruleId） */
  cell?: string | null;
  /** 書き手に見せた文（鍵は ASCII・例 cell_example.PD_ACK）。その句を含む物の鍵を差に付ける */
  hints?: Array<{ key: string; text: string }> | null;
};

// ─── 出力 ─────────────────────────────────────────────
export type PhraseDiff = {
  phrase: PhraseId | "sentence";
  dir: Dir;
  /** 文の差だけ（root-cause-diff の部分） */
  part?: Part;
  mech: Mech;
  exit?: string;
  gen?: number;
  why?: string[];
  /** gen 1 の出口が足した句を、作り直しの書き手が写した */
  viaRegen?: boolean;
  /** その句を決めた決まり（opener.<kind>@<理由>・nanisotsu.<真偽>@<理由>・closer.<kind>@<理由>） */
  decision?: string;
  hints?: string[];
};
export type TurnDecision = { name: string; key: string; agrees: boolean | null };
export type TurnPhraseReport = {
  ok: boolean;
  skip?: string;
  /** 入力の悪い所（鍵の形・型）。直した上で読んだ物 */
  problems: string[];
  edit: EditClass;
  trace: TraceLevel;
  lineage: 1 | 2;
  opener: { ai: OpenerKey; tk: OpenerKey; aiEmoji: boolean; tkEmoji: boolean; decided: string | null };
  has: Record<PhraseId, { ai: boolean; tk: boolean }>;
  diffs: PhraseDiff[];
  decisions: TurnDecision[];
  cell: string | null;
};

const SENT_SAME = 0.5;     // root-cause-diff diffParts の「中身が近い」線
const EXIT_SAME = 0.8;     // 出口の控えの文（先頭 60 字）が同じ文
const COSMETIC_SAME = 0.9; // 消えた文と足した文がほぼ同じ（空白・絵文字だけの直し）
const REWRITE_SAME = 0.4;  // 出口が書き直した元の文（消えた文と足した文の Dice）
const RAW_SAME = 0.6;      // 書き手の素の文（rawGen の版）にある
const sim2 = (a: string, b: string) => Math.max(contain(a, b), contain(b, a));
const genOf = (e: ExitEditIn) => (typeof e.gen === "number" && Number.isFinite(e.gen) ? e.gen : 1);
const strs = (a: unknown): string[] => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []);

export function editClassOf(draft: string, sent: string): EditClass {
  if (norm(draft) === norm(sent)) return "same";
  const d = dice(draft, sent);
  return d >= 0.97 ? "same" : d >= 0.8 ? "light" : d >= 0.4 ? "heavy" : "rewrite";
}

type Cause = { exit: string; gen: number; why: string[]; viaRegen?: boolean };
type Ctx = { edits: ExitEditIn[] | null; raw: string[]; lineage: 1 | 2; level: TraceLevel; gates: GateEditIn[] };

function whyOf(e: ExitEditIn, extra: string[] = []): string[] {
  const fixed = FIXED_WHY_BY_EXIT[e.exit];
  const own = fixed ? (strs(e.why).length ? [fixed] : []) : strs(e.why).map(whyKeyOf);
  return [...new Set([...extra, ...own])].slice(0, 4);
}
function gateWhy(e: ExitEditIn, gates: GateEditIn[], pick: (g: GateEditIn) => boolean): string[] {
  if (e.exit !== "validateAndClean") return [];
  return gates.filter(pick).map((g) => `gate.${gateRuleKey(g.rule)}`);
}

/** 下書きにある句を、後ろから辿って最初に足した出口（足しも消しもした＝書き直しは飛ばす） */
function traceAdd(has: (s: string) => boolean, c: Ctx): Cause | null {
  if (!c.edits) return null;
  for (let i = c.edits.length - 1; i >= 0; i--) {
    const e = c.edits[i];
    if (e.exit === REGEN_EXIT) continue; // 系統の切り替え（足した元は gen 2 の書き手か gen 2 の出口）
    if (c.lineage === 2 && genOf(e) === 1) break; // gen 1 の出口の手は下書きに届かない
    if (strs(e.added).some(has) && !strs(e.removed).some(has)) {
      return { exit: e.exit, gen: genOf(e), why: whyOf(e, gateWhy(e, c.gates, (g) => !!g.after && has(g.after))) };
    }
  }
  if (c.lineage === 2 && c.raw.length && !has(c.raw[0])) {
    // 作り直しの書き手が gen 1 の下書き（gen 1 の出口が足した句を含む）を写した
    for (let i = c.edits.length - 1; i >= 0; i--) {
      const e = c.edits[i];
      if (genOf(e) !== 1 || e.exit === REGEN_EXIT) continue;
      if (strs(e.added).some(has) && !strs(e.removed).some(has)) return { exit: e.exit, gen: 1, why: whyOf(e), viaRegen: true };
    }
  }
  return null;
}
/** 送った文にあって下書きに無い句を、後ろから辿って最初に消した出口（作り直しで落ちた物も含む・全部の系統） */
function traceRemove(has: (s: string) => boolean, c: Ctx): Cause | null {
  if (!c.edits) return null;
  for (let i = c.edits.length - 1; i >= 0; i--) {
    const e = c.edits[i];
    if (strs(e.removed).some(has) && !strs(e.added).some(has)) {
      return { exit: e.exit, gen: genOf(e), why: whyOf(e, gateWhy(e, c.gates, (g) => !!g.before && has(g.before) && !(g.after && has(g.after)))) };
    }
  }
  return null;
}
/** 下書きにだけある文を、後ろから辿って作った出口（書き直しの元が竹内さんの文と合っていたなら、その書き直しが元） */
function traceSentenceAdd(s: string, sentText: string, c: Ctx): { cause: Cause | null; cur: string } {
  let cur = s;
  if (!c.edits) return { cause: null, cur };
  for (let i = c.edits.length - 1; i >= 0; i--) {
    const e = c.edits[i];
    if (e.exit === REGEN_EXIT) continue;
    if (c.lineage === 2 && genOf(e) === 1) break;
    // 足した文（先頭 60 字）が今の文か: 頭だけの控えなので含みのどちら向きでも見る
    let a0 = "", aSim = 0;
    for (const a of strs(e.added).filter(longEnough)) { const v = sim2(a, cur); if (v > aSim) { aSim = v; a0 = a; } }
    if (aSim < EXIT_SAME) continue;
    // 消えた文がその書き直しの元か: 控えの頭どうしを向きの無い重なり（Dice）で比べる
    //   （含みで比べると、文を長く足した書き直しまで「空白・絵文字だけの直し」に見えてしまう）
    let best = "", bestSim = 0;
    for (const r of strs(e.removed).filter(longEnough)) { const v = dice(r, a0); if (v > bestSim) { bestSim = v; best = r; } }
    if (bestSim >= COSMETIC_SAME) { cur = best; continue; } // 空白・絵文字だけの直し
    const pickG = (g: GateEditIn) => !!g.after && sim2(g.after, cur) >= SENT_SAME;
    if (bestSim >= REWRITE_SAME) {
      if (contain(best, sentText) >= SENT_SAME) return { cause: { exit: e.exit, gen: genOf(e), why: whyOf(e, gateWhy(e, c.gates, pickG)) }, cur };
      cur = best; // 元の文も竹内さんの文と違っていた＝もっと前へ
      continue;
    }
    return { cause: { exit: e.exit, gen: genOf(e), why: whyOf(e, gateWhy(e, c.gates, pickG)) }, cur };
  }
  return { cause: null, cur };
}
function traceSentenceRemove(t: string, c: Ctx): Cause | null {
  if (!c.edits) return null;
  for (let i = c.edits.length - 1; i >= 0; i--) {
    const e = c.edits[i];
    if (!strs(e.removed).filter(longEnough).some((r) => sim2(r, t) >= SENT_SAME)) continue;
    if (strs(e.added).filter(longEnough).some((a) => sim2(a, t) >= SENT_SAME)) continue; // 同じ中身を別の形で残した
    return { exit: e.exit, gen: genOf(e), why: whyOf(e, gateWhy(e, c.gates, (g) => !!g.before && sim2(g.before, t) >= SENT_SAME)) };
  }
  return null;
}

function isOpenerOnly(s: string): boolean {
  const b = bodyOf(s);
  for (const [, re] of OPENER_RES) { const m = re.exec(b); if (m) return norm(b.slice(m[0].length)).length < 4; }
  return false;
}
/** 中身の文（挨拶・名前の行・開口語だけの文・締めの決まり文句は除く＝句の辞書で数える） */
export function contentSentences(text: string): Array<{ s: string; part: Part }> {
  const out: Array<{ s: string; part: Part }> = [];
  for (const s of sentences(bodyOf(text))) {
    if (isOpenerOnly(s)) continue;
    const p = partOf(s);
    if (p) out.push({ s, part: p });
  }
  return out;
}

function emptyHas(): Record<PhraseId, { ai: boolean; tk: boolean }> {
  const o = {} as Record<PhraseId, { ai: boolean; tk: boolean }>;
  for (const id of PHRASE_IDS) o[id] = { ai: false, tk: false };
  return o;
}

/** 1番の句の出所（純関数） */
export function phraseSourceOf(input: PhraseTurnIn): TurnPhraseReport {
  const problems: string[] = [];
  const draft = typeof input?.draft === "string" ? input.draft : "";
  const sent = typeof input?.sent === "string" ? input.sent : "";
  const base: TurnPhraseReport = {
    ok: false, problems, edit: "rewrite", trace: "none", lineage: 1,
    opener: { ai: "none", tk: "none", aiEmoji: false, tkEmoji: false, decided: null },
    has: emptyHas(), diffs: [], decisions: [], cell: null,
  };
  if (!norm(draft)) return { ...base, skip: "empty_draft" };
  if (!norm(sent)) return { ...base, skip: "empty_sent" };

  // 入力の形を確かめる（悪い入力は直して読む・problems に残す）
  const raw = strs(input.rawGen).filter((v) => norm(v).length > 0);
  if (input.rawGen != null && !Array.isArray(input.rawGen)) problems.push("rawGen_not_array");
  let edits: ExitEditIn[] | null = null;
  if (input.exitEdits === undefined) edits = null;
  else if (input.exitEdits === null) edits = [];
  else if (!Array.isArray(input.exitEdits)) { problems.push("exitEdits_not_array"); edits = null; }
  else {
    edits = [];
    for (const e of input.exitEdits as unknown[]) {
      if (!e || typeof e !== "object" || typeof (e as ExitEditIn).exit !== "string") { problems.push("exitEdit_bad_row"); continue; }
      const x = e as ExitEditIn;
      const name = /^[A-Za-z0-9_]{1,40}$/.test(x.exit) ? x.exit : "unknown_exit";
      if (name !== x.exit) problems.push("exit_name_not_ascii");
      edits.push({ gen: x.gen, exit: name, removed: strs(x.removed), added: strs(x.added), why: strs(x.why) });
    }
  }
  const gates: GateEditIn[] = Array.isArray(input.gateEdits) ? input.gateEdits.filter((g): g is GateEditIn => !!g && typeof g === "object") : [];
  const hints: Array<{ key: string; text: string }> = [];
  for (const h of Array.isArray(input.hints) ? input.hints : []) {
    if (!h || typeof h.text !== "string" || typeof h.key !== "string") { problems.push("hint_bad_row"); continue; }
    if (!SAFE_KEY_RE.test(h.key)) { problems.push("hint_key_not_ascii"); continue; }
    hints.push(h);
  }
  const level: TraceLevel = raw.length ? (edits ? "full" : "raw_only") : (edits ? "exits_only" : "none");
  const lineage: 1 | 2 = edits?.some((e) => e.exit === REGEN_EXIT) ? 2 : 1;
  const ctx: Ctx = { edits, raw, lineage, level, gates };
  const cell = input.cell && /^[A-Z][A-Z0-9_]{1,40}$/.test(input.cell) ? input.cell : null;
  if (input.cell && !cell) problems.push("cell_not_ascii");

  const oa = openerOf(draft), ot = openerOf(sent);
  const g = input.greeting && typeof input.greeting.opener === "string" ? input.greeting : null;
  const decidedOpener = g ? safeKey(g.opener, "other") : null;
  const openerDecision = g ? `opener.${decidedOpener}@${openerReasonKey(g.openerReason)}${g.openerStrict ? ".strict" : ""}` : undefined;
  const cl = input.closer && typeof input.closer === "object" ? input.closer : null;
  const cReason = cl ? closerReasonKey(cl.reason, cl.kind) : "none";
  const nanisotsuDecision = cl && typeof cl.nanisotsu === "boolean" ? `nanisotsu.${cl.nanisotsu}@${cReason}` : undefined;
  const closerDecision = cl && typeof cl.kind === "string" ? `closer.${safeKey(cl.kind)}@${cReason}` : undefined;
  const decisionOf = (id: PhraseId): string | undefined =>
    OPENER_PHRASES.has(id) ? openerDecision : id === "nanisotsu" ? nanisotsuDecision : CLOSER_PHRASE_KINDS[id] ? closerDecision : undefined;

  const has = emptyHas();
  const diffs: PhraseDiff[] = [];
  for (const p of PHRASES) {
    const ai = p.text(draft), tk = p.text(sent);
    has[p.id] = { ai, tk };
    if (ai === tk) continue;
    const dir: Dir = ai ? "ai_only" : "tk_only";
    let mech: Mech; let cause: Cause | null = null;
    if (level === "none") mech = "no_trace";
    else if (dir === "ai_only") {
      cause = traceAdd(p.sent, ctx);
      mech = cause ? "exit" : raw.length ? (raw.some((v) => p.text(v)) ? "writer" : "untraced_after_gen") : "no_trace";
    } else {
      cause = traceRemove(p.sent, ctx);
      mech = cause ? "exit" : raw.length ? (raw.some((v) => p.text(v)) ? "untraced_removed" : "writer_missing") : "no_trace";
    }
    const d: PhraseDiff = { phrase: p.id, dir, mech };
    if (cause) { d.exit = cause.exit; d.gen = cause.gen; if (cause.why.length) d.why = cause.why; if (cause.viaRegen) d.viaRegen = true; }
    const dec = decisionOf(p.id); if (dec) d.decision = dec;
    const hk = hints.filter((h) => p.text(h.text)).map((h) => h.key); if (hk.length) d.hints = hk;
    diffs.push(d);
  }

  // 中身の文（どちらかにだけある文）
  const draftBody = bodyOf(draft), sentBody = bodyOf(sent);
  for (const { s, part } of contentSentences(draft)) {
    if (contain(s, sentBody) >= SENT_SAME) continue;
    let mech: Mech; let cause: Cause | null = null;
    if (level === "none") mech = "no_trace";
    else {
      const r = traceSentenceAdd(s, sentBody, ctx);
      cause = r.cause;
      mech = cause ? "exit" : raw.length ? (raw.some((v) => contain(r.cur, v) >= RAW_SAME) ? "writer" : "untraced_after_gen") : "no_trace";
    }
    const d: PhraseDiff = { phrase: "sentence", dir: "ai_only", part, mech };
    if (cause) { d.exit = cause.exit; d.gen = cause.gen; if (cause.why.length) d.why = cause.why; }
    const hk = hints.filter((h) => contain(s, h.text) >= RAW_SAME).map((h) => h.key); if (hk.length) d.hints = hk;
    diffs.push(d);
  }
  for (const { s, part } of contentSentences(sent)) {
    if (contain(s, draftBody) >= SENT_SAME) continue;
    let mech: Mech; let cause: Cause | null = null;
    if (level === "none") mech = "no_trace";
    else {
      cause = traceSentenceRemove(s, ctx);
      mech = cause ? "exit" : raw.length ? (raw.some((v) => contain(s, v) >= SENT_SAME) ? "untraced_removed" : "writer_missing") : "no_trace";
    }
    const d: PhraseDiff = { phrase: "sentence", dir: "tk_only", part, mech };
    if (cause) { d.exit = cause.exit; d.gen = cause.gen; if (cause.why.length) d.why = cause.why; }
    const hk = hints.filter((h) => contain(s, h.text) >= RAW_SAME).map((h) => h.key); if (hk.length) d.hints = hk;
    diffs.push(d);
  }

  // 決めが竹内さんの文と合っていたか（番ごとに1回）
  const decisions: TurnDecision[] = [];
  if (openerDecision && decidedOpener) {
    const tkKind = ot.key === "kashikomari" || ot.key === "hai" ? ot.key : "none";
    decisions.push({ name: "opener", key: openerDecision, agrees: decidedOpener === "other" ? null : decidedOpener === tkKind });
  }
  if (nanisotsuDecision && cl) decisions.push({ name: "nanisotsu", key: nanisotsuDecision, agrees: cl.nanisotsu === has.nanisotsu.tk });
  if (closerDecision && cl) {
    for (const [id, kinds] of Object.entries(CLOSER_PHRASE_KINDS) as Array<[PhraseId, readonly string[]]>) {
      decisions.push({ name: `closer_${id}`, key: closerDecision, agrees: kinds.includes(String(cl.kind)) === has[id].tk });
    }
  }

  return {
    ok: true, problems, edit: editClassOf(draft, sent), trace: level, lineage,
    opener: { ai: oa.key, tk: ot.key, aiEmoji: oa.emoji, tkEmoji: ot.emoji, decided: decidedOpener },
    has, diffs, decisions, cell,
  };
}

// ─── 自己点検（悪い入力・壊れた出力を止める） ────────────────────────
const ASCII_RE = /^[\x20-\x7E]*$/;
function walkStrings(v: unknown, path: string, out: Array<{ path: string; s: string }>): void {
  if (typeof v === "string") out.push({ path, s: v });
  else if (Array.isArray(v)) v.forEach((x, i) => walkStrings(x, `${path}[${i}]`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push({ path: `${path}.<key>`, s: k }); walkStrings(x, `${path}.${k}`, out); }
}
/** 1番の報告の形を確かめる（問題の一覧・空なら良い）。本文の欠片（ASCII 以外）・辞書に無い句・数の食い違いを止める */
export function selfCheckPhraseReport(r: TurnPhraseReport): string[] {
  const bad: string[] = [];
  const all: Array<{ path: string; s: string }> = [];
  walkStrings(r, "r", all);
  for (const x of all) if (!ASCII_RE.test(x.s) || x.s.length > 80) bad.push(`not_ascii_or_long:${x.path}`);
  if (!r.ok) { if (r.diffs.length) bad.push("skipped_with_diffs"); return bad; }
  const seen = new Map<string, number>();
  for (const d of r.diffs) {
    if (d.phrase !== "sentence" && !PHRASE_OF.has(d.phrase)) bad.push(`unknown_phrase:${String(d.phrase)}`);
    if (!(MECHS as readonly string[]).includes(d.mech)) bad.push(`unknown_mech:${String(d.mech)}`);
    if ((d.mech === "exit") !== !!d.exit) bad.push(`exit_mismatch:${d.phrase}`);
    if (r.trace === "none" && d.mech !== "no_trace") bad.push(`traced_without_trace:${d.phrase}`);
    if (d.phrase === "sentence") { if (!d.part) bad.push("sentence_without_part"); continue; }
    const h = r.has[d.phrase];
    if (!h || (d.dir === "ai_only" ? !(h.ai && !h.tk) : !(!h.ai && h.tk))) bad.push(`dir_mismatch:${d.phrase}`);
    seen.set(d.phrase, (seen.get(d.phrase) ?? 0) + 1);
  }
  for (const id of PHRASE_IDS) {
    const h = r.has[id];
    if (!h) { bad.push(`has_missing:${id}`); continue; }
    const want = h.ai !== h.tk ? 1 : 0;
    const got = seen.get(id) ?? 0;
    if (got !== want) bad.push(`${got < want ? "missing" : "extra"}_diff:${id}`);
  }
  return bad;
}

// ─── 束ね（全部の番の数） ────────────────────────────────
export type PhraseAggregate = {
  turns: number;
  skipped: Record<string, number>;
  trace: Record<TraceLevel, number>;
  edit: Record<EditClass, number>;
  phrases: Record<PhraseId, { ai: number; tk: number; both: number; ai_only: number; tk_only: number }>;
  /** `${dir}|${phrase}|${仕組みの鍵}`（仕組みの鍵＝mech・出口なら exit.<名前>・作り直しを写したら .via_regen） */
  src: Record<string, number>;
  /** `${dir}|${phrase}|exit.<名前>|${理由の鍵}` */
  srcWhy: Record<string, number>;
  /** `${dir}|${phrase}|${決めの鍵}` */
  srcDecision: Record<string, number>;
  /** `${name}|${決めの鍵}` → 番の数と竹内さんの文と合った数 */
  decisions: Record<string, { n: number; agree: number }>;
  /** `${決めた開口語}|${AI}|${竹内さん}` */
  opener: Record<string, number>;
  /** `${dir}|${part}|${仕組みの鍵}` */
  sentences: Record<string, number>;
  /** `${dir}|${phrase}|${手がかりの鍵}` */
  hints: Record<string, number>;
};
export function mechKeyOf(d: Pick<PhraseDiff, "mech" | "exit" | "viaRegen">): string {
  return d.mech === "exit" ? `exit.${d.exit ?? "unknown_exit"}${d.viaRegen ? ".via_regen" : ""}` : d.mech;
}
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
export function aggregatePhraseReports(reports: ReadonlyArray<TurnPhraseReport>): PhraseAggregate {
  const phrases = {} as PhraseAggregate["phrases"];
  for (const id of PHRASE_IDS) phrases[id] = { ai: 0, tk: 0, both: 0, ai_only: 0, tk_only: 0 };
  const a: PhraseAggregate = {
    turns: 0, skipped: {}, trace: { full: 0, raw_only: 0, exits_only: 0, none: 0 }, edit: { same: 0, light: 0, heavy: 0, rewrite: 0 },
    phrases, src: {}, srcWhy: {}, srcDecision: {}, decisions: {}, opener: {}, sentences: {}, hints: {},
  };
  for (const r of reports) {
    if (!r.ok) { bump(a.skipped, r.skip ?? "other"); continue; }
    a.turns++; a.trace[r.trace]++; a.edit[r.edit]++;
    for (const id of PHRASE_IDS) {
      const h = r.has[id]; const p = a.phrases[id];
      if (h.ai) p.ai++; if (h.tk) p.tk++; if (h.ai && h.tk) p.both++;
      if (h.ai && !h.tk) p.ai_only++; if (!h.ai && h.tk) p.tk_only++;
    }
    for (const d of r.diffs) {
      const mk = mechKeyOf(d);
      if (d.phrase === "sentence") { bump(a.sentences, `${d.dir}|${d.part ?? "answer"}|${mk}`); continue; }
      bump(a.src, `${d.dir}|${d.phrase}|${mk}`);
      if (d.mech === "exit") for (const w of d.why?.length ? d.why : ["none"]) bump(a.srcWhy, `${d.dir}|${d.phrase}|exit.${d.exit}|${w}`);
      if (d.decision) bump(a.srcDecision, `${d.dir}|${d.phrase}|${d.decision}`);
      for (const k of d.hints ?? []) bump(a.hints, `${d.dir}|${d.phrase}|${k}`);
    }
    for (const x of r.decisions) {
      const k = `${x.name}|${x.key}`; const c = a.decisions[k] ?? { n: 0, agree: 0 };
      if (x.agrees !== null) { c.n++; if (x.agrees) c.agree++; }
      a.decisions[k] = c;
    }
    bump(a.opener, `${r.opener.decided ?? "unknown"}|${r.opener.ai}|${r.opener.tk}`);
  }
  return a;
}
/** 束ねの数の食い違い（空なら良い）: 句ごとの数と仕組みの数が揃うか */
export function selfCheckAggregate(a: PhraseAggregate): string[] {
  const bad: string[] = [];
  for (const id of PHRASE_IDS) {
    const p = a.phrases[id];
    if (p.ai !== p.both + p.ai_only) bad.push(`ai_sum:${id}`);
    if (p.tk !== p.both + p.tk_only) bad.push(`tk_sum:${id}`);
    for (const dir of ["ai_only", "tk_only"] as const) {
      const s = Object.entries(a.src).filter(([k]) => k.startsWith(`${dir}|${id}|`)).reduce((t, [, v]) => t + v, 0);
      if (s !== p[dir]) bad.push(`src_sum:${dir}:${id}`);
    }
  }
  const op = Object.values(a.opener).reduce((t, v) => t + v, 0);
  if (op !== a.turns) bad.push("opener_sum");
  return bad;
}

/** quality_daily の行（metric と数・detail は鍵だけ）。名前は ASCII・重ならない */
export type PhraseMetricRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
export function phraseMetricRows(a: PhraseAggregate): PhraseMetricRow[] {
  const rows: PhraseMetricRow[] = [];
  const n = a.turns;
  rows.push({ metric: "phrase_src:turns", value: n, n, detail: { skipped: a.skipped, trace: a.trace, edit: a.edit } });
  for (const id of PHRASE_IDS) {
    const p = a.phrases[id];
    rows.push({ metric: `phrase_has:${id}`, value: p.ai_only + p.tk_only, n, detail: { ...p } });
  }
  const put = (prefix: string, o: Record<string, number>) => {
    for (const [k, v] of Object.entries(o)) rows.push({ metric: `${prefix}:${k.split("|").join(":")}`, value: v, n, detail: {} });
  };
  put("phrase_src", a.src);
  put("phrase_src_why", a.srcWhy);
  put("phrase_src_decision", a.srcDecision);
  put("phrase_opener", a.opener);
  put("phrase_sentence", a.sentences);
  put("phrase_hint", a.hints);
  for (const [k, v] of Object.entries(a.decisions)) {
    rows.push({ metric: `phrase_decision_fit:${k.split("|").join(":")}`, value: v.n ? +(v.agree / v.n).toFixed(4) : 0, n: v.n, detail: { agree: v.agree } });
  }
  return rows;
}
