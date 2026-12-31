// app/lib/now-button.ts — 竹内さんの番を「今のボタンで読むと」で読む（台帳 #1826・KB 4b2ab4bd・純関数・DB/LLM なし）
//
// 2026-12-26 作業員W2（竹内さん 12/26 11時「AIX のボタンのところに関しては、その時まだ作ってないのとかもあるから、そこも踏まえて、ちゃんと使えれるようにしなあかへん」・
//   統括役 12/26 11時台の頼み）: 竹内さんの番に印を4つ付ける。
//     ア 押した（AIX の押下）
//     イ ボタンがあったのに手で打った（c932b191 の H7 と同じ型・一致の数え方は変えない＝外れのまま）
//     ウ ボタン（かピッカー）がまだ無かった頃の手打ち＝今ならこのボタン×ピッカー
//     エ どのボタンにも当たらない＝返信
//   読みが割れた物は「迷う」（夜に伏せた文で DeepSeek に聞く・ここでは決めない）。
// 読みは新しく作らない（統括役「REPLY_MATCH_AIX_BY_TEXT_KINDS の AIX の種類の読み（aix-by-text-turn）を入口に」）:
//   ① aix-should-be.shouldBeAixOf（手打ちの文 → 本来のボタン×ピッカー・見張りの same_via_mapping の元＝aix-by-text-turn の watch_reason の中身）
//   ② aix-by-text-turn の種類の読み（申込の受け・保証会社・費用の内訳・内覧の時刻の変更・待ち合わせ・見積書を送った文）
//   ②だけで決めてよいのは、文の形でボタンが1つに決まる物（見積書を送った過去形・待ち合わせ・時刻の変更・申込を入れる）だけ。
//   保証会社・費用の内訳・内覧の予定の一般の形は、資料や会話で答えられる返信にも当たる（②は「AI がその AIX を選んだ番」の中で作った網）＝①と合わない時は迷う。
// ボタンの生まれた日（BUTTON_BIRTHS）: 画面に足した commit の日（app/components/AixModal.tsx・git log で確かめた）を正にし、最初に押された日（aix_usage_logs）を添える。
//   押した記録は 6/26 から・AIX の通の印（messages.is_aix_generated）は 7/02 から＝それより前は「押したのに記録が無い」がありうる（印に beforeRecord を付ける）。
//   内覧挨拶は 7/02 に足したが、押した記録は 10/07 から（06256986a「内覧挨拶の記録」の直し）＝最初に押した日を生まれた日にしない。
// 使う所: scripts/now-button-label.ts（夜に印を付ける・押した番で当たりを測る）・#1682 の正解（今のボタン）・takeuchi_records.axis_values.now_button
// テスト: npx tsx app/lib/__tests__/now-button.test.ts（作った文だけ）

import { shouldBeAixOf, shouldBeButtons, type ShouldBeAix } from "./aix-should-be";
import { aixContentByText, aixEstimateSentByText, viewingScheduleByText } from "./aix-by-text-turn";
// ③ 竹内さんの決め H3（手打ちの管理会社の答えは AIX が正解）の読み handTypedAixTopic と、④ 文の話題（contentTopicsOf）→ 近い鍵（suggestKeyFor・EXPECTED_TOPICS）。
//   ④は決めない＝迷う の候補を作るだけ（夜の DeepSeek が候補か返信かを選ぶ）
import { contentTopicsOf, suggestKeyFor, handTypedAixTopic, EXPECTED_TOPICS, type ContentTopic } from "./aix-meaning-learn";

/** 印の版（読み方・表を変えたら上げる。takeuchi_records.axis_values.now_button.v と出力の行に残る） */
export const NOW_BUTTON_VERSION = "now-button@1";

/** 記録の始まり（JST の日）: AIX の押下の記録・AIX の通の印・ピッカーの記録（見積書・内覧・条件ヒアリング 等） */
export const RECORD_FROM = { aixLog: "2026-06-26", aixMessageFlag: "2026-07-02", pickerLog: "2026-09-27" } as const;

export type ButtonBirth = {
  aix: string;
  /** 画面のボタン名（aix-taxonomy の AIX_BUTTON_LABELS と同じ） */
  label: string;
  /** 画面に足した日（JST）と commit（AixModal.tsx） */
  codeFrom: string;
  codeSha: string;
  codeNote: string;
  /** aix_usage_logs で最初に押された日（テストの会話を除く・JST）。押された記録が無い物は null */
  firstPress: string | null;
  /** その日から使えた（＝codeFrom。最初に押した日より遅い時は最初に押した日） */
  availableFrom: string;
};

const birth = (aix: string, label: string, codeFrom: string, codeSha: string, codeNote: string, firstPress: string | null): ButtonBirth => ({
  aix, label, codeFrom, codeSha, codeNote, firstPress, availableFrom: firstPress && firstPress < codeFrom ? firstPress : codeFrom,
});

/**
 * ボタンの生まれた日（2026-12-26 W2 が確かめた: git log -G で AixModal.tsx に型の名前が最初に入った commit・題で「ボタン追加」を確かめた／
 *   aix_usage_logs の型ごとの最初の行・テストの会話（YUMA・YUMA2〜7）を除く）。並びは生まれた順
 */
export const BUTTON_BIRTHS: readonly ButtonBirth[] = [
  birth("property_recommendation", "物件オススメ", "2026-03-26", "cedf933c4", "AIXモーダル実装（最初の4つ）", "2026-06-26"),
  birth("estimate_sheet", "見積書送る", "2026-03-26", "cedf933c4", "AIXモーダル実装（最初の4つ）", "2026-06-27"),
  birth("viewing_invite", "内覧日調整", "2026-03-26", "cedf933c4", "AIXモーダル実装（最初の4つ）", "2026-06-28"),
  birth("application_push", "申込へ！", "2026-03-26", "cedf933c4", "AIXモーダル実装（最初の4つ）・最初に押された記録は 7/08", "2026-07-08"),
  birth("property_check_result", "物件確認した（募集状況）", "2026-06-12", "a0b16f81b", "物件確認したボタン追加（物件あった/別の部屋/なかった）", "2026-06-27"),
  birth("property_send", "物件ピックアップした", "2026-06-14", "bab3c8c31", "「物件送る」ボタン追加", "2026-06-26"),
  birth("meeting_place", "待ち合わせ", "2026-06-21", "35322d42b", "待ち合わせボタン追加", "2026-06-28"),
  birth("condition_hearing", "条件ヒアリング", "2026-06-28", "15b60bbdd", "ヒアリングボタン追加（条件フォーム①〜⑧）", "2026-06-28"),
  birth("greeting_viewing", "内覧挨拶", "2026-07-02", "e79db780b", "挨拶（内覧前・内覧後）ボタン追加・押した記録は 10/07 の直し（06256986a）から", "2026-10-07"),
  birth("acknowledge_check", "確認します", "2026-07-04", "1b00a9cdb", "新AIXボタン5件追加（確認します・追客…）", "2026-07-09"),
  birth("followup_revive", "追客する", "2026-07-04", "1b00a9cdb", "新AIXボタン5件追加（確認します・追客…）", "2026-08-08"),
  birth("property_search", "物件を探す", "2026-08-14", "c93d87ff8", "モーダルに型を追加・押された記録なし", null),
  birth("zenryoku_support", "全力サポート", "2026-08-17", "6df9b2f59", "AIXメニューに全力サポートボタンを追加", "2026-08-17"),
  birth("cost_explain", "初期費用を説明", "2026-09-12", "9709d4a13", "AIX【初期費用を説明】を追加", "2026-09-19"),
  birth("cost_breakdown", "初期費用について", "2026-09-15", "9d9164f44", "AIX【初期費用について】を追加", "2026-09-15"),
  birth("phone_call", "電話をかける", "2026-09-15", "3dd65f520", "AIX【電話する】電話をかける（9/15 の最初の押下はテストの会話・本番は 9/17）", "2026-09-17"),
  birth("phone_followup", "電話終了後", "2026-09-15", "3dd65f520", "AIX【電話する】電話終了後・押された記録なし", null),
  birth("guarantor_info", "保証会社について", "2026-09-15", "0b64af69e", "AIX【保証会社について】を追加・最初に押された記録は 10/16", "2026-10-16"),
];

/**
 * 物件確認した（property_check_result）のピッカー（check_pattern）の生まれた日（AixModal.tsx に値が最初に入った commit の日・JST）。
 *   ここに無いピッカーとほかのボタンのピッカーは生まれた日が分からない＝ボタンの日だけで見る
 */
export const CHECK_PICKER_BIRTHS: Readonly<Record<string, string>> = {
  available: "2026-06-12", alternative: "2026-06-12", unavailable: "2026-06-12",
  move_in_date: "2026-06-20", interior_photo: "2026-07-01",
  mgmt_move_in: "2026-07-02", vacate_date: "2026-07-02", mgmt_initial_cost: "2026-07-02",
  mgmt_guarantor: "2026-07-08", exclusive: "2026-07-11", mgmt_parking: "2026-07-11", mgmt_pet: "2026-07-11", nearby_parking: "2026-07-11",
  mgmt_equipment: "2026-07-24", mgmt_availability: "2026-07-25", other_room_check: "2026-07-26", owner_other: "2026-08-08",
  mgmt_proxy: "2026-09-16", mgmt_company: "2026-09-30", mgmt_lifeline: "2026-10-18", mgmt_two_person: "2026-10-18",
  mgmt_screening: "2026-10-20", mgmt_application_status: "2026-10-20", mgmt_contract_terms: "2026-10-20", mgmt_rent_negotiation: "2026-10-20",
  mgmt_surroundings: "2026-10-20", room_vacancies: "2026-10-20", mgmt_occupant: "2026-10-23", mgmt_room_hold: "2026-10-28", mgmt_floor_color: "2026-10-28",
  sent_equipment: "2026-12-08",
};

const BIRTH_OF = new Map(BUTTON_BIRTHS.map((b) => [b.aix, b]));
export const buttonBirthOf = (aix: string | null | undefined): ButtonBirth | null => BIRTH_OF.get(String(aix ?? "")) ?? null;

/** ISO の時刻 → JST の日（YYYY-MM-DD）。読めない時は null */
export function jstDayOf(iso: string | null | undefined): string | null {
  const ms = Date.parse(String(iso ?? ""));
  return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10) : null;
}

export type Existed = { existed: boolean | null; by: "button" | "picker" | "unknown"; from: string | null };
/** ボタン×ピッカー（key＝"ボタン" か "ボタン/ピッカー"）がその時刻に画面にあったか。ボタンが表に無い・時刻が読めない時は existed=null */
export function existedAt(key: string, atIso: string | null | undefined): Existed {
  const [button, picker] = String(key ?? "").split("/");
  const b = buttonBirthOf(button);
  const day = jstDayOf(atIso);
  if (!b || !day) return { existed: null, by: "unknown", from: b?.availableFrom ?? null };
  if (day < b.availableFrom) return { existed: false, by: "button", from: b.availableFrom };
  const pb = button === "property_check_result" && picker ? CHECK_PICKER_BIRTHS[picker] : undefined;
  if (pb && day < pb) return { existed: false, by: "picker", from: pb };
  return { existed: true, by: pb ? "picker" : "button", from: pb ?? b.availableFrom };
}

// ─── 手打ちの文を読む ─────────────────────────────────────────────────────────────────────

export type NowLabel = "ア" | "イ" | "ウ" | "エ" | "迷う";
export const NOW_LABELS: readonly NowLabel[] = ["ア", "イ", "ウ", "エ", "迷う"];
export type ReadVia = "pressed" | "pressed_text" | "should_be" | "should_be+kind" | "kind" | "topics" | "llm" | "none";
export type KindHit = { button: string; key: string; kind: string; sure: boolean };

/**
 * aix-by-text-turn の種類の読み（1通）。sure＝文の形でボタンが1つに決まる物（見積書を送った過去形・待ち合わせ・時刻の変更・申込を入れる）。
 *   保証会社・費用の内訳・内覧の予定の一般の形は sure にしない（返信で答えられる文にも当たる）
 */
export function kindHitsOf(text: string): KindHit[] {
  const t = [text];
  const out: KindHit[] = [];
  if (aixEstimateSentByText("estimate_sheet", t)) out.push({ button: "estimate_sheet", key: "estimate_sheet", kind: "estimate_sent", sure: true });
  if (aixContentByText("meeting_place", t)) out.push({ button: "meeting_place", key: "meeting_place", kind: "meet_at", sure: true });
  if (aixContentByText("viewing_invite", t)) out.push({ button: "viewing_invite", key: "viewing_invite/日程変更", kind: "schedule_change", sure: true });
  if (aixContentByText("application_push", t)) out.push({ button: "application_push", key: "application_push/confirm", kind: "apply_accept", sure: true });
  if (aixContentByText("guarantor_info", t)) out.push({ button: "guarantor_info", key: "guarantor_info", kind: "guarantor", sure: false });
  if (aixContentByText("cost_breakdown", t)) out.push({ button: "cost_breakdown", key: "cost_breakdown", kind: "cost_breakdown", sure: false });
  if (!out.some((h) => h.button === "meeting_place" || h.button === "viewing_invite") && viewingScheduleByText(text)) {
    out.push({ button: "viewing_invite", key: "viewing_invite", kind: "viewing_schedule", sure: false });
  }
  // 竹内さんの決め H3（aix-meaning-learn.handTypedAixTopic・はっきりした物だけ＝申込フォーマット・御見積書の金額・内覧の待ち合わせ・管理会社の答え）
  const h3 = handTypedAixTopic(text);
  if (h3 && !out.some((h) => h.key === h3)) out.push({ button: h3.split("/")[0], key: h3, kind: "h3", sure: true });
  return out;
}

/**
 * 話題だけで候補にしない語（どの返信にも出る: 金額・申込の語・約束）。内訳（breakdown）も入れる: aix-meaning-learn の網「込み(?:の|で|となり)」が
 *   「お申込みの際は」に当たる（12/26 W2 が作った文で確かめた・網は直していない＝柱6 の子の候補）。費用の内訳の中身は aix-by-text-turn の COST の読みが拾う
 */
const GENERIC_TOPICS: ReadonlySet<ContentTopic> = new Set<ContentTopic>(["amount", "apply", "promise", "breakdown"]);
/** 迷う の候補の数の上限 */
export const TOPIC_CAND_MAX = 5;
/**
 * 文の話題（aix-meaning-learn）→ 迷う の候補の鍵（決めない）。近い鍵（suggestKeyFor）を先に、次に話題ごとに1つ（その話題を持つ EXPECTED_TOPICS の最初の鍵・
 *   話題の出た順）、残りを話題の重なりの多い順に。どの返信にも出る話題（金額・申込の語・約束・内訳）だけの文は候補を作らない
 *   2026-12-26 W2: 重なりの多い順だけでは、募集の話題の鍵（物件確認したの4つ）が上限を埋め、同じ文の「1件の推し」（物件オススメ）が落ちた（見本の3会話で
 *   押した番の迷うの候補に正解が入ったのは 55%）＝話題ごとに1つを先に入れる
 */
export function topicCandidatesOf(text: string): string[] {
  const topics = contentTopicsOf(text);
  const strong = topics.filter((x) => !GENERIC_TOPICS.has(x));
  if (!strong.length) return [];
  const out: string[] = [];
  const add = (k: string | null | undefined) => { if (k && !out.includes(k) && out.length < TOPIC_CAND_MAX && buttonBirthOf(k.split("/")[0])) out.push(k); };
  add(suggestKeyFor(topics));
  const entries = Object.entries(EXPECTED_TOPICS);
  for (const tp of strong) add(entries.find(([k, exp]) => exp.includes(tp) && !out.includes(k))?.[0]);
  entries
    .map(([k, exp]) => ({ k, s: exp.filter((x) => strong.includes(x)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .forEach((x) => add(x.k));
  return out;
}

/** 同じ中身の別のボタン（読みの食い違いに数えない組）: 内覧の2つ・費用の2つ・保証会社（一般の説明と物件の確認の結果） */
const SAME_FAMILY: ReadonlyArray<ReadonlySet<string>> = [
  new Set(["viewing_invite", "meeting_place"]),
  new Set(["cost_breakdown", "cost_explain", "estimate_sheet"]),
  new Set(["guarantor_info", "property_check_result"]),
];
const sameFamily = (a: string, b: string) => a === b || SAME_FAMILY.some((f) => f.has(a) && f.has(b));
/**
 * 定型の中に別のボタンの中身を含むボタン（strong の本来の AIX の中にこの種類が出ても食い違いに数えない）:
 *   物件オススメの定型（🌟 の頭・（オススメポイント））は御見積書の同封・節約の文を含む（aix-should-be「1件の推し（御見積書の同封・節約の文を含むので費用より先）」・
 *   その読みは推しの形の時に見積書を当てない＝読みの中ですでに決めてある）。
 *   2026-12-26 W2: 見本の3会話で押した番の 物件オススメ 8番が全部「本来の AIX と見積書を送った・費用の内訳の種類が食い違う」で迷うになった＝束ねる側で決めを開け直していた
 */
const TEMPLATE_CONTAINS: Readonly<Record<string, ReadonlySet<string>>> = {
  property_recommendation: new Set(["estimate_sheet", "cost_breakdown", "cost_explain"]),
};
const containedBy = (sButton: string, kindButton: string) => !!TEMPLATE_CONTAINS[sButton]?.has(kindButton);

export type TypedRead = {
  /** イ／ウ／エ／迷う（ア は押した番だけ） */
  label: Exclude<NowLabel, "ア">;
  key: string | null; button: string | null; picker: string | null;
  strength: "strong" | "weak" | "kind" | null;
  via: ReadVia;
  why: string;
  /** 迷う時の候補（鍵）・決まった時は同じ文の他の中身 */
  alts: string[];
  existed: Existed | null;
};

const none = (why: string): TypedRead => ({ label: "エ", key: null, button: null, picker: null, strength: null, via: "none", why, alts: [], existed: null });
const split = (key: string): { button: string; picker: string | null } => { const [b, p] = key.split("/"); return { button: b, picker: p ?? null }; };

/** 決まった鍵に、その時刻にボタン（ピッカー）があったかで イ／ウ を付ける */
function decided(key: string, strength: TypedRead["strength"], via: ReadVia, why: string, alts: string[], atIso: string | null | undefined): TypedRead {
  const ex = existedAt(key, atIso);
  const { button, picker } = split(key);
  return { label: ex.existed === false ? "ウ" : "イ", key, button, picker, strength, via, why, alts, existed: ex };
}
function torn(keys: string[], why: string): TypedRead {
  const alts = [...new Set(keys)];
  return { label: "迷う", key: null, button: null, picker: null, strength: null, via: "none", why, alts, existed: null };
}

/**
 * 手打ちの1通 → 印（イ／ウ／エ／迷う）。atIso＝送った時刻（ボタンがあったかを見る）。
 *   ① shouldBe が strong・種類の読みがその中身と食い違わない → 決まり（should_be）
 *   ② shouldBe が weak・種類の読みが同じボタン（同じ中身の組）→ 決まり（should_be+kind）
 *   ③ shouldBe が無い・種類の読みが sure の1つだけ → 決まり（kind）
 *   ④ 読みが割れた・weak だけ・sure でない種類だけ → 迷う（候補を alts に）
 *   ⑤ どれも当たらない → エ
 */
export function readTypedText(text: string | null | undefined, atIso: string | null | undefined, env?: Record<string, string | undefined>): TypedRead {
  const t = String(text ?? "").normalize("NFKC").trim();
  if (!t) return none("文が空");
  const s: ShouldBeAix | null = shouldBeAixOf(t, { mode: "hand", env });
  const kinds = kindHitsOf(t);
  const sButtons = s ? shouldBeButtons(s) : [];
  if (s && s.strength === "strong") {
    const off = kinds.filter((k) => !sButtons.some((b) => sameFamily(b, k.button) || containedBy(b, k.button)));
    if (!off.length) return decided(s.key, "strong", kinds.length ? "should_be+kind" : "should_be", s.why, s.also, atIso);
    return torn([s.key, ...off.map((k) => k.key)], `本来の AIX（${s.key}）と種類の読み（${off.map((k) => k.kind).join("・")}）が食い違う`);
  }
  if (s) {
    const agree = kinds.find((k) => sameFamily(k.button, s.button));
    if (agree) return decided(s.key, "weak", "should_be+kind", `${s.why}＋${agree.kind}`, s.also, atIso);
    return torn([s.key, ...s.also, ...kinds.map((k) => k.key)], `本来の AIX が weak（${s.why}）`);
  }
  const sure = kinds.filter((k) => k.sure);
  const fams = new Set(kinds.map((k) => k.button));
  if (sure.length && [...fams].every((b) => sameFamily(b, sure[0].button))) return decided(sure[0].key, "kind", "kind", `種類の読み: ${sure.map((k) => k.kind).join("・")}`, [], atIso);
  if (kinds.length) return torn(kinds.map((k) => k.key), `種類の読みだけ（${kinds.map((k) => k.kind).join("・")}）`);
  // ④ 話題だけ当たる文（ボタンの中身らしいが決まりの読みでは決まらない）＝迷う（候補は話題から・決めない）
  const tc = topicCandidatesOf(t);
  if (tc.length) return { ...torn(tc, `話題だけ（${contentTopicsOf(t).filter((x) => !GENERIC_TOPICS.has(x)).join("・")}）`), via: "topics" };
  return none("どのボタンの中身にも当たらない");
}

// ─── 番の印 ───────────────────────────────────────────────────────────────────────────────

export type TurnRead = {
  label: NowLabel;
  key: string | null; button: string | null; picker: string | null;
  strength: TypedRead["strength"];
  via: ReadVia;
  why: string;
  alts: string[];
  existed: Existed | null;
  /** 記録の始まる前（AIX の通の印 7/02 より前）の手打ちで、イ と読んだ＝押したのに記録が無いかもしれない */
  beforeRecord: boolean;
  /** 手打ちの通の数・読めた通の数 */
  typedN: number;
};

export type TurnInput = {
  at: string;
  /** 押した AIX（番の最初の押下）。無ければ null。aixType が "unknown" の時は文から読む */
  pressed?: { aixType: string | null; checkPattern?: string | null; text?: string | null } | null;
  /** 手打ちの通（古い順・伏せた文でよい） */
  typed: ReadonlyArray<{ text: string | null; at: string }>;
};

const LABEL_RANK: Readonly<Record<Exclude<NowLabel, "ア">, number>> = { ウ: 0, イ: 1, 迷う: 2, エ: 3 };

/** 番 → 印。押した番は ア（押したボタン）。手打ちだけの番は通ごとに読み、決まった物（ウ を先に・次に イ）→ 迷う → エ の順に1つ */
export function readTurn(i: TurnInput, env?: Record<string, string | undefined>): TurnRead {
  const typedN = i.typed.length;
  if (i.pressed) {
    const ty = String(i.pressed.aixType ?? "").trim();
    if (ty && ty !== "unknown") {
      const cp = String(i.pressed.checkPattern ?? "").trim();
      const key = cp ? `${ty}/${cp}` : ty;
      return { label: "ア", key, button: ty, picker: cp || null, strength: null, via: "pressed", why: "押した AIX", alts: [], existed: existedAt(key, i.at), beforeRecord: false, typedN };
    }
    const s = shouldBeAixOf(i.pressed.text ?? "", { mode: "aix", env });
    return {
      label: "ア", key: s?.key ?? null, button: s?.button ?? null, picker: s?.picker ?? null, strength: s?.strength ?? null,
      via: s ? "pressed_text" : "pressed", why: s ? `押した AIX（種類の記録なし・文から ${s.why}）` : "押した AIX（種類の記録なし・文からも読めない）", alts: s?.also ?? [], existed: s ? existedAt(s.key, i.at) : null, beforeRecord: false, typedN,
    };
  }
  const reads = i.typed.map((m) => readTypedText(m.text, m.at, env));
  if (!reads.length) return { ...none("手打ちの通が無い"), beforeRecord: false, typedN };
  const best = [...reads].sort((a, b) => LABEL_RANK[a.label] - LABEL_RANK[b.label])[0];
  // 決まった通が2つ以上で、ボタンが同じ中身の組でない＝番として割れている（どちらも候補に）
  const decidedReads = reads.filter((r) => r.label === "イ" || r.label === "ウ");
  if (decidedReads.length >= 2 && decidedReads.some((r) => !sameFamily(String(r.button), String(decidedReads[0].button)))) {
    const alts = [...new Set(decidedReads.map((r) => String(r.key)))];
    return { label: "迷う", key: null, button: null, picker: null, strength: null, via: "none", why: `通ごとに別のボタン（${alts.join("・")}）`, alts, existed: null, beforeRecord: false, typedN };
  }
  // 迷う同士は候補を合わせる（最初の通の候補だけにしない）。2026-12-26 W2: 押した番の 物件オススメ で、短い「室内写真」の通の候補（室内写真）だけが残り、
  //   後ろの推しの通の候補（物件オススメ）が落ちていた＝夜の DeepSeek は候補の中からしか選べない
  if (best.label === "迷う") {
    const tornReads = reads.filter((r) => r.label === "迷う");
    const alts = [...new Set(tornReads.flatMap((r) => r.alts))];
    const why = [...new Set(tornReads.map((r) => r.why))].join("／");
    return { ...best, alts, why, via: tornReads.every((r) => r.via === "topics") ? "topics" : "none", beforeRecord: false, typedN };
  }
  const day = jstDayOf(i.at);
  return { ...best, beforeRecord: best.label === "イ" && !!day && day < RECORD_FROM.aixMessageFlag, typedN };
}

/** 返信を選ぶ時の答えの値（夜の DeepSeek の答え） */
export const PICK_REPLY = "reply";
/**
 * 迷う番を夜の答え（候補の鍵1つ か "reply"）で決める。候補に無い答え・迷うでない番は変えない（答えは候補の中からしか採らない）
 *   reply → エ（返信）／候補の鍵 → その時にボタン（ピッカー）があったかで イ／ウ
 */
export type Resolvable = Pick<TurnRead, "label" | "key" | "button" | "picker" | "strength" | "via" | "why" | "alts" | "existed">;
export function resolveTornByPick(r: Resolvable, pick: string | null | undefined, atIso: string | null | undefined): Resolvable {
  const base: Resolvable = { label: r.label, key: r.key, button: r.button, picker: r.picker, strength: r.strength, via: r.via, why: r.why, alts: r.alts, existed: r.existed };
  if (r.label !== "迷う") return base;
  const p = String(pick ?? "").trim();
  if (p === PICK_REPLY) return { ...base, label: "エ", key: null, button: null, picker: null, strength: null, via: "llm", why: "夜の答え: 返信" };
  if (!p || !r.alts.includes(p)) return base;
  const ex = existedAt(p, atIso);
  const { button, picker } = split(p);
  return { ...base, label: ex.existed === false ? "ウ" : "イ", key: p, button, picker, strength: null, via: "llm", why: `夜の答え: ${p}`, existed: ex };
}

/** 今のボタンの正解の一手（#1682 の正解・バックデータ）: ア・イ・ウ は "aix:<ボタン>"、エ は元の一手のまま、迷う は元の一手のまま（決まっていない） */
export function nowButtonActOf(origAct: string, r: Pick<TurnRead, "label" | "button">): string {
  if ((r.label === "ア" || r.label === "イ" || r.label === "ウ") && r.button) return `aix:${r.button}`;
  return origAct;
}

// ─── 押した番での当たり（印が合っているか・統括役「竹内さんが実際に押した番で測る」） ──────────────

/**
 * 押した番1つ: 押したボタン（aixType）と、その番の AIX の通の文（1通なら文字列・番の通を並べるなら配列＝手打ちの番と同じく readTurn で読む）。
 *   2026-12-26 W2: takeuchi_records の押下の行（aix:<id>）の文は多くが画像の通（[画像]）＝文の通は同じ送信の別の行。番の AIX の通を並べて読む
 */
export type PressCheckRow = { aixType: string; text: string | readonly string[]; at: string };
export type PressCheck = {
  n: number;
  /** 手打ちとして読んで決まった（イ／ウ）数・その中でボタンが押した物と同じ（同じ中身の組を含む）数 */
  decided: number; same: number; sameStrict: number;
  /** 迷うになった数・その候補に押したボタンが入っていた数 */
  torn: number; tornHasTruth: number;
  /** 読めなかった（エ）数 */
  missed: number;
  byButton: Record<string, { n: number; decided: number; same: number; torn: number; missed: number }>;
  /** 押したボタン → 読んだボタン（食い違いだけ） */
  confusions: Record<string, number>;
};
export function pressCheckOf(rows: ReadonlyArray<PressCheckRow>, env?: Record<string, string | undefined>): PressCheck {
  const o: PressCheck = { n: 0, decided: 0, same: 0, sameStrict: 0, torn: 0, tornHasTruth: 0, missed: 0, byButton: {}, confusions: {} };
  for (const r of rows) {
    const truth = String(r.aixType ?? "").split("/")[0];
    if (!truth || truth === "unknown") continue;
    const b = (o.byButton[truth] ??= { n: 0, decided: 0, same: 0, torn: 0, missed: 0 });
    o.n++; b.n++;
    const read: { label: NowLabel; button: string | null; alts: string[] } = typeof r.text === "string"
      ? readTypedText(r.text, r.at, env)
      : readTurn({ at: r.at, pressed: null, typed: r.text.map((x) => ({ text: x, at: r.at })) }, env);
    if (read.label === "イ" || read.label === "ウ") {
      o.decided++; b.decided++;
      const got = String(read.button);
      if (sameFamily(got, truth)) { o.same++; b.same++; if (got === truth) o.sameStrict++; }
      else { const k = `${truth}→${got}`; o.confusions[k] = (o.confusions[k] ?? 0) + 1; }
    } else if (read.label === "迷う") {
      o.torn++; b.torn++;
      if (read.alts.some((k) => sameFamily(k.split("/")[0], truth))) o.tornHasTruth++;
    } else { o.missed++; b.missed++; }
  }
  return o;
}
const pc = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "-");
/** 当たりの1行（数だけ） */
export function pressCheckLine(c: PressCheck): string {
  return `押した番での当たり（手打ちとして読む・${c.n}通）: 決まった ${c.decided}（${pc(c.decided, c.n)}）の中でボタンが同じ ${c.same}＝${pc(c.same, c.decided)}（同じボタンだけ ${pc(c.sameStrict, c.decided)}）・迷う ${c.torn}（候補に正解 ${pc(c.tornHasTruth, c.torn)}）・読めない ${c.missed}（${pc(c.missed, c.n)}）`;
}
/**
 * 当たりの門（印を表に書いてよいか・台帳 #1826 の済みの線「印の当たりを押した番で測り 90% 以上」）: 決まった物のボタンが押した物と
 *   ちょうど同じ（同じ中身の組で数えない＝内覧日調整と待ち合わせは別のボタン）が 90% 以上・決まった数が 30 以上
 */
export const PRESS_CHECK_GATE = { minPrecision: 0.9, minDecided: 30 } as const;
export function pressCheckPasses(c: PressCheck): boolean {
  return c.decided >= PRESS_CHECK_GATE.minDecided && c.sameStrict / c.decided >= PRESS_CHECK_GATE.minPrecision;
}

// ─── 数え ─────────────────────────────────────────────────────────────────────────────────

export type NowButtonSummary = {
  version: string;
  turns: number;
  byLabel: Record<NowLabel, number>;
  /** ウ・イ の番のボタン×ピッカー（鍵）ごとの数 */
  uKeys: Record<string, number>;
  iKeys: Record<string, number>;
  /** ウ の番のうち、ピッカーが無かった（ボタンはあった）数 */
  uByPicker: number;
  /** 記録の始まる前の イ（押したのかもしれない） */
  iBeforeRecord: number;
  /** 月ごと（JST の YYYY-MM）の印の数 */
  byMonth: Record<string, Partial<Record<NowLabel, number>>>;
};
export function nowButtonSummaryOf(rows: ReadonlyArray<Pick<TurnRead, "label" | "key" | "existed" | "beforeRecord"> & { at: string }>): NowButtonSummary {
  const s: NowButtonSummary = { version: NOW_BUTTON_VERSION, turns: 0, byLabel: { ア: 0, イ: 0, ウ: 0, エ: 0, 迷う: 0 }, uKeys: {}, iKeys: {}, uByPicker: 0, iBeforeRecord: 0, byMonth: {} };
  for (const r of rows) {
    if (!NOW_LABELS.includes(r.label)) continue;
    s.turns++;
    s.byLabel[r.label]++;
    const m = (jstDayOf(r.at) ?? "????-??").slice(0, 7);
    const bm = (s.byMonth[m] ??= {});
    bm[r.label] = (bm[r.label] ?? 0) + 1;
    if (r.label === "ウ" && r.key) { s.uKeys[r.key] = (s.uKeys[r.key] ?? 0) + 1; if (r.existed?.by === "picker") s.uByPicker++; }
    if (r.label === "イ" && r.key) { s.iKeys[r.key] = (s.iKeys[r.key] ?? 0) + 1; if (r.beforeRecord) s.iBeforeRecord++; }
  }
  return s;
}
/** 朝の1行（数だけ・本文なし） */
export function nowButtonMorningLine(s: NowButtonSummary, check?: PressCheck | null): string {
  const top = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  const hit = check ? `・押した番での当たり ${pc(check.sameStrict, check.decided)}（決まった ${check.decided}・門 ${pressCheckPasses(check) ? "通る" : "通らない"}）` : "";
  return `今のボタンで読むと（${s.version}・竹内さんの番 ${s.turns}）: ア 押した ${s.byLabel.ア}・イ ボタンがあったのに手打ち ${s.byLabel.イ}・ウ ボタンが無かった頃の手打ち ${s.byLabel.ウ}（${top(s.uKeys)}）・エ 返信 ${s.byLabel.エ}・迷う ${s.byLabel.迷う}${hit}`;
}
