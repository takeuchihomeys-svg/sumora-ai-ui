// app/lib/owner-pointers.ts — 竹内さんの指摘の帳面（表 owner_pointers）の決まり（純関数・DB/LLM なし）
//
// 2026-11-21 竹内さん「この俺の指摘のようなのをちゃんと理解して自己改善していく仕組みを作って。改善が必要なら改善していけるように」
//   「この指摘の部分もちゃんとデータベースを作って強化していく。設計知見と協力して自己改善していける仕組みを作る。それと試験の部分とも連携する仕組みを作る」
//   （統括役の頼み・作業員N・台帳 #472・memory/owner_feedback_types_1121.md）
// 指摘1つを型（kinds）と分野（areas）に分け、その型の点検（scripts/owner-feedback-check.ts）を全分野で回し、見つけた穴を台帳（found_gap）へ・
// 決まりを設計知見へ・外れる番を試験の問題の候補へつなぐ。ここは分け方と状態の進め方だけ（決まった語・LLM なし）。

import { isOwnerDecisionMarked } from "./design-knowledge-priority";

export const POINTER_KINDS = ["no_foundation", "not_delivered", "unread", "link_broken", "not_subdivided", "no_measure", "no_rule", "left_off", "no_grasp", "exam", "process", "outage", "other"] as const;
export type PointerKind = typeof POINTER_KINDS[number];
export const POINTER_KIND_JA: Record<PointerKind, string> = {
  no_foundation: "土台が無い", not_delivered: "材料が届いていない", unread: "読めていない（画像・物件）", link_broken: "連携が切れている", not_subdivided: "細分化が足りない",
  no_measure: "物差しが無い", no_rule: "決まりが無い", left_off: "作ったが off のまま", no_grasp: "把握が無い（状況の土台）",
  exam: "試験（効率・質・費用）", process: "回し方（拾い上げ・割り当て）", outage: "本番の故障（重い・取りこぼし）", other: "その他",
};
export const POINTER_AREAS = ["reply", "aix1", "aix2", "property_pick", "image", "route_map", "foundation", "exam", "promise", "conductor", "search", "other"] as const;
export type PointerArea = typeof POINTER_AREAS[number];
export const POINTER_STATES = ["received", "checked", "fixing", "exam_passed", "on", "ready", "closed"] as const;
export type PointerState = typeof POINTER_STATES[number];

/** 型の語（先に当たった型を主にする＝並びが優先の順）。2026-11-21 の 90行の分けで決めた（memory/owner_feedback_types_1121.md） */
const KIND_RES: Array<[PointerKind, RegExp]> = [
  // 2026-11-21 芯① 土台が無い（竹内さん「足りていない土台を見つける」）: 土台が「無い・足りない・設立」の言い方だけ（「土台を細かく」は細分化）
  ["no_foundation", /土台が(?:無い|ない|足りな|弱い)|足りていない土台|土台(?:を|も)?(?:設立|作る|つくる|入れ)|土台不足/],
  ["unread", /画像|物件名|物件把握|読み取|読めて|よみとれ|把握できる|物件確認した/],
  ["not_delivered", /材料|届いていない|届ける|事実の欄|足りない情報|INFO_FILL|自己申告|資料|会社の事実|こちら側の状態|帳面/],
  ["link_broken", /連携|つなが|つなぎ|受け渡し|届き方|→|渡した欄|LINK|統括と1組|NEXT_SEND|ASK_PROGRESS|2通目の書き手/],
  ["not_subdivided", /細分化|細かく|具体的|土台|地図|段|型に分け|徹底/],
  ["no_measure", /物差し|数え|測|当たり|見張り|点検/],
  ["no_rule", /決まり|竹内さんへの問い|確認事項|分からない事|正解付け/],
  ["left_off", /既定 off|off のまま|付け忘れ/],
  ["no_grasp", /把握|時系列|カレンダー|全体の統括|約束の|状況|いつ言った/],
  ["exam", /試験/],
  ["process", /拾い上げ|割り当て|引き継ぎ|割り振り|進め方|空いた作業員/],
  ["outage", /重い|つながりにく|反映されてい|取りこぼし|停止/],
];
/** 指摘の文（題＋竹内さんの言葉）の型。当たる物を全部・主（先頭）は優先の順。何も当たらなければ other */
export function pointerKindsOf(text: string, o: { builtOff?: boolean } = {}): PointerKind[] {
  const s = String(text ?? "");
  const out = KIND_RES.filter(([, re]) => re.test(s)).map(([k]) => k);
  if (o.builtOff && !out.includes("left_off")) out.push("left_off");
  return out.length ? out : ["other"];
}

// 2026-11-21 作業員G の頼み（統括役の決め）: 物件検索・拡張・統括Pro・物件検索の学習の発言は search に分ける（統括 conductor より先に見る）
const AREA_RES: Array<[PointerArea, RegExp]> = [
  ["search", /拡張|統括Pro|統括 ?pro|物件検索|自動モード|通常モード|リアプロ|itandi|ITANDI|レインズ|録画|プルダウン|photo_learn/i],
  ["aix2", /2通目|二通目/], ["aix1", /AIX/], ["image", /画像|写真/], ["property_pick", /物件選び|物件出し|ピックアップ|オススメ|訴求/],
  ["route_map", /地図|駅/], ["exam", /試験/], ["promise", /約束/], ["conductor", /統括/], ["foundation", /土台/], ["reply", /返信|文の|書き手|下書き/],
];
export function pointerAreasOf(text: string): PointerArea[] {
  const s = String(text ?? "");
  const out = AREA_RES.filter(([, re]) => re.test(s)).map(([a]) => a);
  return out.length ? out : ["other"];
}

/** 状態は前にだけ進む（戻すのは理由つきで人が行う）。closed は最後 */
export function canAdvance(from: PointerState, to: PointerState): boolean {
  return POINTER_STATES.indexOf(to) > POINTER_STATES.indexOf(from);
}

/** 台帳の owner_request の行から指摘の行を作る（過去分の埋め・LLM なし）。引用が無い行は題を言葉の代わりにし、source=work_item で台帳の id を持つ */
export type WorkItemLite = { id: number; title: string; requested_quote: string | null; requested_at: string | null; created_at: string; stage: string; kb_ids?: string[] | null; switch_name?: string | null };
export function pointerFromWorkItem(w: WorkItemLite) {
  const text = `${w.title} ${w.requested_quote ?? ""} ${w.switch_name ?? ""}`;
  const state: PointerState = w.stage === "done" ? "ready" : w.stage === "dropped" ? "closed" : w.stage === "on" ? "on" : w.stage === "passed" ? "exam_passed"
    : ["building", "testing", "built_off"].includes(w.stage) ? "fixing" : "received";
  return {
    said_at: w.requested_at ?? w.created_at,
    quote: (w.requested_quote ?? "").trim() || w.title,
    kinds: pointerKindsOf(text, { builtOff: w.stage === "built_off" }),
    areas: pointerAreasOf(text),
    state,
    work_item_ids: [w.id],
    kb_ids: (w.kb_ids ?? []).map((x) => String(x).slice(0, 8)),
    source: "work_item" as const,
    source_ref: String(w.id),
  };
}

// ── 入口を1つに（2026-12-23 作業員W1・竹内さんの決め 6b99087e・統括役の頼み）──────────────────────────────
//   12/13〜12/23 の竹内さんの指摘は設計知見の【決定】には入ったが帳面に入らず、同じ型の点検に回らなかった（帳面に入る口が work-items --add --origin=owner_request だけ）。
//   設計知見に竹内さんの決定を入れた時（scripts/kb-insert.ts）にも帳面へ1行（source=kb・source_ref=KB の id）。台帳を SQL で直に足した行（イベントの無い owner_request）は
//   朝の掃き（planPointerSweep）が拾う。どちらも「もう帳面にある指摘は重ねない」。

/** 設計知見の行が竹内さんの決定か（帳面の入口）: 題が【決定】【絶対・最優先】で始まる・題が「竹内さんの決定」で始まる・札「竹内さんの決定」
 *   12/24 夜 W1（#1635）: 線は段の推定（design-knowledge-priority.isOwnerDecisionMarked）と同じ1つに（取り込みの入口と段がずれない） */
export function isOwnerDecisionKb(r: { title?: string | null; tags?: ReadonlyArray<string> | null }): boolean {
  return isOwnerDecisionMarked(r);
}

/**
 * 状況（context）の竹内さんの言葉だけ（「竹内（さん）…「…」」の引用。続けて並ぶ「…」「…」も同じ人の言葉として拾う・同じ言葉は1回）。無ければ null。
 *   作業員の読み・数字（状況の残り）は入れない。長い時は max 字で切る（帳面の quote は短く・全部は設計知見に残っている）
 */
export function ownerQuoteOfContext(context: string | null | undefined, max = 300): string | null {
  const s = String(context ?? "");
  const out: string[] = [];
  // 間の字に「竹内」を入れない＝「…を竹内さんに確認。竹内さんの言葉:「…」」は近い方の竹内から読む
  for (const m of s.matchAll(/竹内(?:さん)?((?:(?!竹内)[^「」\n]){0,24})((?:「[^「」]{2,1200}」[、・,\s→]*)+)/g)) {
    // 間の字（括弧の中の「統括役の選ぶ形の質問」等の注は除く）に別の人がいれば、その「…」は別の人の言葉（例: 竹内さんが候補日を出し、お客様が「…」）
    const bridge = m[1].replace(/[（(][^）)]*[）)]/g, "");
    if (/(?:さん|様|さま|お客|客|スタッフ|作業員|統括役が)/.test(bridge)) continue;
    let qs = [...m[2].matchAll(/「([^「」]{2,1200})」/g)].map((q) => q[1].trim());
    // 「竹内さんの答え。問い「Q」→「A」」の Q は作業員の問い（12/12〜12/23 の決定で13行の形）
    if (/問い\s*[:：]?\s*$/.test(bridge)) qs = qs.slice(1);
    for (const x of qs) if (x && !out.includes(x)) out.push(x);
  }
  if (!out.length) return null;
  const j = out.join(" ／ ");
  return j.length > max ? `${j.slice(0, max - 1)}…` : j;
}

export type KbLite = { id: string; title: string; insight?: string | null; context?: string | null; tags?: string[] | null; created_at: string };
/** 設計知見の竹内さんの決定 → 帳面の行（source=kb）。言葉は状況の竹内さんの言葉だけ・無ければ題（quoteSrc=title で分かる） */
export function pointerFromKb(r: KbLite) {
  const q = ownerQuoteOfContext(r.context);
  const tags = r.tags ?? [];
  const text = `${r.title} ${(r.insight ?? "").slice(0, 300)} ${tags.join(" ")}`;
  return {
    row: {
      said_at: r.created_at,
      quote: (q ?? r.title).slice(0, 300),
      kinds: pointerKindsOf(text),
      areas: pointerAreasOf(`${text} ${tags.includes("Chrome拡張") ? "拡張" : ""}`),
      state: "received" as PointerState,
      kb_ids: [r.id.slice(0, 8)],
      source: "kb" as const,
      source_ref: r.id,
    },
    quoteSrc: (q ? "context" : "title") as "context" | "title",
  };
}

// ── 例の番（2026-12-23 作業員W1・統括役の決め: 列は作らず check_detail.example_turns に置く・点検が書き直す時もこの鍵は残す）──
//   指摘から同じ型を本番で数えるには「どの番の指摘か」が要る（12/23 の帳面 530行で見張りの番の id があったのは1行だけ）。
//   入口（kb-insert の JSON の "example_turns"・work-items --add --turn=・owner-pointers.ts --example=）で持たせ、文の #5〜6桁（見張りの番の id）からも拾う
/** 文の中の見張りの番の id（#23303 の形・5〜6桁）。台帳の #1444（4桁以下）は拾わない */
export function exampleTurnRefsOf(text: string | null | undefined): number[] {
  const out = new Set<number>();
  for (const m of String(text ?? "").matchAll(/#(\d{5,6})(?!\d)/g)) out.add(Number(m[1]));
  return [...out].sort((a, b) => a - b);
}
/** check_detail に例の番を重ねる（純関数・前の番と他の鍵は残す・重ねない） */
export function withExampleTurns(prev: unknown, turns: ReadonlyArray<number>): Record<string, unknown> {
  const base = prev && typeof prev === "object" && !Array.isArray(prev) ? { ...(prev as Record<string, unknown>) } : {};
  const old = Array.isArray(base.example_turns) ? (base.example_turns as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  const all = [...new Set([...old, ...turns.map(Number).filter((n) => Number.isInteger(n) && n > 0)])].sort((a, b) => a - b);
  if (all.length) base.example_turns = all;
  return base;
}

export type PointerLite = { id: number; source: string | null; source_ref: string | null; kb_ids: string[] | null; work_item_ids: number[] | null; state: string; said_at: string };
/** その決定（KB の id）がもう帳面にあるか: 同じ id を source_ref に持つ行・kb_ids に id8 がある行（11/21 の meeting の埋め・台帳から来た行の kb_ids も見る） */
export function pointerCoversKb(p: Pick<PointerLite, "source_ref" | "kb_ids">, kbId: string): boolean {
  const id8 = kbId.slice(0, 8);
  return p.source_ref === kbId || (p.kb_ids ?? []).some((x) => String(x).slice(0, 8) === id8);
}
/** 台帳の行がもう帳面にあるか: source=work_item の source_ref・work_item_ids のどちらか */
export function pointerCoversWorkItem(p: Pick<PointerLite, "source" | "source_ref" | "work_item_ids">, workItemId: number): boolean {
  return (p.source === "work_item" && p.source_ref === String(workItemId)) || (p.work_item_ids ?? []).includes(workItemId);
}
/**
 * 台帳の owner_request を、同じ決定から先に入った設計知見の口の行（source=kb）につなぐか（新しい行を作らない）。
 *   同じ KB の id（台帳の kb_ids）・閉じていない・言った日が3日の内の時だけ。古い決定を引いた新しい指示は、竹内さんの新しい言葉なので別の行にする
 */
export const LINK_WINDOW_DAYS = 3;
/**
 * 朝の掃き（self-improve）の幅: 既定14日・ただし床（2026-12-12 JST）より前は掃かない。
 *   12/12〜12/23 の決定は 12/23 に埋め直した（121行）。それより前（11/22〜12/11 の決定 323行）を入れるかは統括役の決め＝朝の掃きが黙って足さない
 */
export const POINTER_SWEEP_FLOOR_ISO = "2026-12-11T15:00:00.000Z";
export function pointerSweepSinceIso(nowMs: number, days = 14): string {
  return new Date(Math.max(nowMs - days * 86_400_000, Date.parse(POINTER_SWEEP_FLOOR_ISO))).toISOString();
}
export function kbPointerToLink(w: Pick<WorkItemLite, "kb_ids" | "requested_at" | "created_at">, pointers: ReadonlyArray<PointerLite>): PointerLite | null {
  const kb8 = new Set((w.kb_ids ?? []).map((x) => String(x).slice(0, 8)).filter(Boolean));
  if (!kb8.size) return null;
  const at = Date.parse(w.requested_at ?? w.created_at);
  return pointers.find((p) => p.source === "kb" && p.state !== "closed" && (p.kb_ids ?? []).some((x) => kb8.has(String(x).slice(0, 8)))
    && Number.isFinite(at) && Math.abs(Date.parse(p.said_at) - at) <= LINK_WINDOW_DAYS * 86_400_000) ?? null;
}

/**
 * 帳面の掃き（純関数）: 帳面に入っていない竹内さんの決定（設計知見）と台帳の owner_request を拾う。
 *   設計知見: isOwnerDecisionKb かつ pointerCoversKb の行が無い物 → 足す（source=kb）
 *   台帳: pointerCoversWorkItem の行が無い物 → 同じ決定の kb の行があればつなぐ・無ければ足す（source=work_item）。閉じた（dropped）台帳の行は足さない
 *   同じ回で足す設計知見の行にも台帳をつなぐ（足す前に kb の行の形で並べて見る）
 */
export function planPointerSweep(o: { kbRows: ReadonlyArray<KbLite>; workItems: ReadonlyArray<WorkItemLite>; pointers: ReadonlyArray<PointerLite>; requireQuote?: boolean }) {
  // requireQuote: 状況に竹内さんの言葉がある決定だけ（題だけの決定は根の手がかりが無い・統括役の決め 12/23＝11/22〜12/11 の埋め直し）
  const kbAdd = o.kbRows.filter((r) => isOwnerDecisionKb(r) && !o.pointers.some((p) => pointerCoversKb(p, r.id)) && (!o.requireQuote || ownerQuoteOfContext(r.context) !== null));
  // 足す設計知見の行も「kb の行」として並べ、台帳のつなぎ先にする（id は負の仮の番号）
  const planned: PointerLite[] = kbAdd.map((r, i) => ({ id: -(i + 1), source: "kb", source_ref: r.id, kb_ids: [r.id.slice(0, 8)], work_item_ids: [], state: "received", said_at: r.created_at }));
  const all = [...o.pointers, ...planned];
  const wiLink: Array<{ workItemId: number; pointer: PointerLite }> = [];
  const wiAdd: WorkItemLite[] = [];
  for (const w of o.workItems) {
    if (w.stage === "dropped" || all.some((p) => pointerCoversWorkItem(p, w.id))) continue;
    const p = kbPointerToLink(w, all);
    if (p) wiLink.push({ workItemId: w.id, pointer: p }); else wiAdd.push(w);
  }
  return { kbAdd, wiAdd, wiLink };
}

// ── 型が「その他」だけの指摘の点検（2027-01-02 統括役・流れの点検 owner_pointers_flow の赤「受けたまま3日を超える指摘 115」）────────────
//   型の語（KIND_RES）に当たらない指摘（多くは設計知見の【決定】＝場面の決まり・拡張の動き・選択式の答え）は、owner-feedback-check に型の点検が無く
//   （--all は other を外す・--from は型が空になり使い方を出して終わる）、受けたまま（received）から出られなかった（01/02 の 115本のうち 113本・11/14 から）。
//   その他の型の点検＝「その決めが本番に入ったか」（check-decisions-reflected の分け）と、つないだ台帳の行の段。退役した決めは置き換えた行（superseded_by）をたどる。
//   状態は前にだけ進め、closed にはしない（閉じるのは本番の数で確かめた時だけ）
export type DecisionVerdictLite = { status: string; why?: string | null; ledger?: ReadonlyArray<number> | null };
export type DecisionPointerIn = { id: number; state: PointerState; kinds: ReadonlyArray<string> | null; kb_ids: ReadonlyArray<string> | null; work_item_ids: ReadonlyArray<number | string> | null };
export type DecisionPointerOut = { to: PointerState | null; final: PointerState; gaps: string[]; found: Array<{ kb: string; via: string | null; status: string; why: string }>; ledger: number[]; note: string };
/** check-decisions-reflected の分けの名前（scripts/lib/decisions-reflected.ts STATUS_JA と同じ語・app から scripts は読めないので写しを持つ） */
// built_off の正本は scripts/lib/decisions-reflected.ts（竹内さんの決めの反映の状態の写し。台帳の段の built_off ではない・2027-01-02 統括役 #2252 の名前の辞書）
export const DECISION_STATUS_JA: Record<string, string> = {
  in: "入っている", partial: "一部だけ（pct）", built_off: "作ったが止めたまま", in_ledger: "台帳にあるが作りかけ", principle: "考え方・運用", unsure: "迷う（指示文の中かも）", not_built: "作っていない",
};
/** 台帳の段 → 指摘の状態（pointerFromWorkItem と同じ読み） */
export function pointerStateOfStage(stage: string): PointerState {
  return stage === "done" ? "ready" : stage === "dropped" ? "closed" : stage === "on" ? "on" : stage === "passed" ? "exam_passed"
    : ["building", "testing", "built_off"].includes(stage) ? "fixing" : "received";
}
/** 型が「その他」だけ（型の点検の無い指摘） */
export function isOtherOnlyPointer(p: { kinds: ReadonlyArray<string> | null }): boolean {
  const k = p.kinds ?? [];
  return k.length > 0 && k.every((x) => x === "other");
}
/** 退役した設計知見は置き換えた行をたどる（id8・4段まで・輪は止める） */
export function currentKbId8(id8: string, supersededBy: ReadonlyMap<string, string>): string {
  let cur = String(id8).slice(0, 8);
  const seen = new Set<string>([cur]);
  for (let i = 0; i < 4; i++) {
    const nx = supersededBy.get(cur);
    if (!nx) break;
    const n8 = nx.slice(0, 8);
    if (seen.has(n8)) break;
    seen.add(n8); cur = n8;
  }
  return cur;
}
const stIdx = (s: PointerState) => POINTER_STATES.indexOf(s);
/**
 * その他の型の指摘1本の点検（純関数）。決めの分けも台帳の段も1つも読めない時は null（点検していない＝状態を動かさない）。
 *   決めが「作ったが止めたまま」「一部だけ」→ fixing ／ 「作っていない」「迷う」「台帳にあるが作りかけ」→ checked（穴として残す）／
 *   全部「入っている」「考え方・運用」→ つないだ台帳の行の一番遅い段（done＝ready まで・todo は checked）。決めが無く台帳だけの時も台帳の段（下は checked）
 */
export function decisionPointerCheck(p: DecisionPointerIn, verdictById: ReadonlyMap<string, DecisionVerdictLite>, o: { supersededBy?: ReadonlyMap<string, string>; stageById?: ReadonlyMap<number, string> } = {}): DecisionPointerOut | null {
  if (!isOtherOnlyPointer(p)) return null;
  const sup = o.supersededBy ?? new Map<string, string>();
  const found: DecisionPointerOut["found"] = [];
  const ledger = new Set<number>((p.work_item_ids ?? []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0));
  for (const raw of new Set((p.kb_ids ?? []).map((x) => String(x).slice(0, 8)))) {
    const cur = currentKbId8(raw, sup);
    const v = verdictById.get(cur);
    if (!v) continue;
    if (found.some((f) => f.kb === cur)) continue;
    found.push({ kb: cur, via: cur === raw ? null : raw, status: v.status, why: String(v.why ?? "").slice(0, 120) });
    for (const x of v.ledger ?? []) if (Number.isInteger(x) && x > 0) ledger.add(x);
  }
  const stages = [...ledger].map((id) => o.stageById?.get(id)).filter((s): s is string => typeof s === "string");
  if (!found.length && !stages.length) return null;
  // 台帳の段: 落とした行（dropped）は数えない・全部落とした時は台帳の段を使わない・一番遅い段（ready まで）
  const live = stages.filter((s) => s !== "dropped").map(pointerStateOfStage).map((s) => (s === "closed" ? "ready" : s) as PointerState);
  const ledgerState: PointerState | null = live.length ? live.reduce((a, b) => (stIdx(b) < stIdx(a) ? b : a)) : null;
  const floorChecked = (s: PointerState | null): PointerState => (s && stIdx(s) > stIdx("checked") ? s : "checked");
  const notIn = found.filter((f) => f.status !== "in" && f.status !== "principle");
  const final: PointerState = found.some((f) => f.status === "built_off" || f.status === "partial") ? "fixing"
    : notIn.length ? "checked"
    : floorChecked(ledgerState);
  const gaps = notIn.map((f) => `決め ${f.kb} が${DECISION_STATUS_JA[f.status] ?? f.status}${f.why ? `（${f.why.slice(0, 60)}）` : ""}`);
  // 決めが読めず台帳だけの時は、未着手（todo 等＝received の段）の行を穴に残す（「checked・穴 0」を「済んだ」と読ませない）
  if (!found.length) for (const id of [...ledger].sort((a, b) => a - b)) { const s = o.stageById?.get(id); if (s && s !== "dropped" && pointerStateOfStage(s) === "received") gaps.push(`台帳 #${id} が未着手（${s}）`); }
  const note = [
    found.length ? `決めの反映: ${found.map((f) => `${f.kb}${f.via ? `（${f.via} の置き換え）` : ""}=${DECISION_STATUS_JA[f.status] ?? f.status}`).join("・")}` : "決めの反映: 読めない（台帳だけ）",
    stages.length ? `台帳 ${[...ledger].filter((id) => o.stageById?.has(id)).map((id) => `#${id} ${o.stageById!.get(id)}`).join("・")}` : "",
  ].filter(Boolean).join("／");
  return { to: canAdvance(p.state, final) ? final : null, final, gaps, found, ledger: [...ledger].sort((a, b) => a - b), note };
}
