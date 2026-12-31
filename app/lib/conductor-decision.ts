// app/lib/conductor-decision.ts — 統括の判断書 v1（番ごとの管理の1枚・記録だけ・純関数・LLM 0・DB 0・本文・会話 id・名前は入れない）
//
// 2026-12-25 作業員W2（統括役の決め 12/25 (a)・竹内さん 12/25「統括が主として管理する・予測して選ぶ・作戦の表にとらわれすぎない」）:
//   予測で一番重く見るのは「内覧・申込に近づくか」・返事が止まりそうな手は守り（KB dc391a77）／地図は今の場所の把握と次の一手を読む物・とらわれない（KB 2ef10a62）／
//   過去の事例の表は本番の DB に新しい表（KB 9fdd55c2・(b)）。
//   ブレインの読みが済んだ後（brain-core の書く所＝プロンプトと目録の後・呼び出し1行）に、散らばった欄
//   （地図の駅 apply_route・重点 conductor_focus・優先 priorities／priority_step・AIX の統括 aix_desk・ブレインの手 action／alt_actions・気持ちの表の次 feeling_conductor.next・行動台帳）
//   を番ごとに1枚に束ね、meta.conductor_decision に残す。最初の段は記録だけ＝選び直さない（ブレインの手を「選んだ手」とし、候補の何番目かを残す）。
//   7つの欄（理解の書面 ③ の入れ物・統括役の 12/25 の7つ目）:
//     ① at   状況（駅・分かれ道・細かい状態・場面・合図）＝全部の記録の表と同じ関数（turn-situation の turnSceneOf・customerSignalsOf）で作る
//     ② focus 重点と優先（重点の種類・優先の型＝依頼か伝える事×扱い×AIX の鍵・数）
//     ③ cands 候補 2〜4（出所つき: brain／desk／map／feel／pri／alt）。出所の数（合っている数）が多い順・同じ数は出所の重み順・ブレインの手は必ず入れる
//     ④ pred  予測（過去の事例の表 (b) と #1724 の同じ位置の過去の番ができるまで null）
//     ⑤ pick  選んだ手（ブレインの手）・候補の順位・判断の出どころの型・地図の次の手と合うか・AIX の統括の選びと合うか
//     ⑥ hand  渡した物（各部品の欄の名前＝あった物だけ）
//     ⑦ mat   手元の材料の状態（物件が揃った・送った物件の数・見積を頼まれた・押さえたい・開いている約束・確かめの結果の見え方）
//   ⑦ の「結果が手元にある」はブレインからは見えない（確かめの結果はスタッフだけが知る＝P0「人だけが知る情報は AIX」）。
//     見えるのは 今すぐ結果を出せる（印 result_now_ready）・確かめの結果の1行（印 check_result_state）・確かめの約束が開いている の3つだけ＝res に分けて残す（穴は統括役へ）
//   止める: CONDUCTOR_DECISION_RECORD=off（段階で読む・既定 all・記録だけ＝返信と AIX とプロンプトは1バイトも変えない）
//   2026-12-29 作業員W2（台帳 #2055・統括役 12/29 12時台「判断書の地図の声（conductor-decision.ts:95）は、その正本を読むようにする」）:
//     地図の声は地図の正本の一手（apply-route-map の routeStepOfRecord → routeStepMovesOf）で読む。2段の一手（ヒアリング「約束の返信→物件ピックアップした」等）は
//     この番の返信（約束）も地図の手・約束を果たす AIX は by.mapThen（短い形 sg.mt）に残す。記録の一手が正本と違う時（選び直しのスイッチ・古い地図）は今まで通り next_aix だけ
import { stagedOnGlobal } from "./staged-global";
import { customerSignalsOf, holdIntentOf, turnSceneOf } from "./turn-situation";
import { YUMA_CONVERSATION_ID } from "./test-conversations";
import { routeStepMovesOf, routeStepOfRecord } from "./apply-route-map";

export const CONDUCTOR_DECISION_VERSION = "v1" as const;
export type DecisionSrc = "brain" | "desk" | "map" | "feel" | "pri" | "alt";
/** 手の名前: AIX は "aix:<鍵>"・返信は "reply" */
export type DecisionCand = { m: string; from: DecisionSrc[] };
export type ConductorDecision = {
  v: typeof CONDUCTOR_DECISION_VERSION;
  at: { node: string | null; branch: string | null; sub: string | null; scene: string | null; sig: string[] };
  focus: { f: string | null; pri: string[]; n: number; toConfirm: number | null; mismatch: number | null };
  cands: DecisionCand[];
  /** ③ の続き: 出所ごとの勧め（AIX の鍵だけ・地図の [] は返信・null は欄が無い）＝受け持ち表の ② 使う・③ 反映の元（統括役 12/25 (c)）。
   *  mapThen（2026-12-29 #2055）: 地図の一手が2段の時だけ＝約束の返信の後に約束を果たす AIX の鍵（この番の返信も地図の手） */
  by: { desk: string | null; map: string[] | null; mapThen?: string[]; feel: string | null; pri: string[] };
  pred: null;
  pick: { m: string; rank: number | null; src: string | null; map: boolean | null; desk: boolean | null };
  hand: string[];
  mat: { ready: boolean | null; sent: number | null; est_ask: boolean; hold: boolean; open: string[]; res: "ready" | "line" | "open" | null };
  mode: string | null;
  test?: true;
};

const SRC_WEIGHT: Record<DecisionSrc, number> = { brain: 6, desk: 5, map: 4, feel: 3, pri: 2, alt: 1 };
/** 渡した物（各部品の欄・あった物だけ名前を残す）。並びは渡す先の順（AIX の統括→書き手の受け渡し→2通の組→やること→気持ちの表→確かめの順→届きの確かめ） */
export const HAND_FIELDS = ["aix_desk", "conductor_brief", "two_message_plan", "conductor_todos", "feeling_conductor", "check_order", "delivery_check", "send_combo", "next_send_link", "conductor_allocation"] as const;
const MAX_CANDS = 4;
/** 見積を頼む形（「見積ください」「初期費用いくら」等）。お礼（「見積ありがとう」）は当てない。ブレインの優先に依頼×見積書の AIX がある番も頼まれた番に数える */
const EST_ASK_RE = /見積(?:もり|り)?[^。！!？?\n]{0,10}(?:ください|下さい|お願い|頂け|いただけ|欲しい|ほしい|出して|もらえ|送って)|初期費用[^。！!？?\n]{0,10}(?:いくら|教えて|知りたい|分かり|わかり|出して)/;
const s =(x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
/** AIX の鍵。AIX の統括の選び（aix_desk の pick・cands）は「鍵/形」（例 viewing_invite/通常・estimate_sheet/single＝本番 14日で pick 8/8 がこの形）＝「/」の前を鍵にする。
 *  ほかの欄（action・地図の next_aix・気持ちの表の次・優先・alt_actions）は本番 14日で「/」なし（12/25 W2 の軽い読み） */
const aixKey = (x: unknown): string | null => { const k = s(x)?.split("/")[0].trim(); return k && /^[a-z0-9_:-]{2,60}$/i.test(k) ? k : null; };
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** ブレインの手（AIX と決めた番は "aix:<鍵>"・それ以外は "reply"） */
export function brainMoveOf(meta: Record<string, unknown>): string {
  const k = aixKey(meta.action);
  return meta.reply_mode === "aix" && k ? `aix:${k}` : "reply";
}

/** 1枚を作る（純関数・投げない＝壊れた欄は無い物として読む）。ctx.turnText はお客様の未返信の束の文（合図と場面と押さえたいの読みだけに使い、残さない） */
export function conductorDecisionOf(meta: Record<string, unknown> | null | undefined, ctx: { turnText?: string | null; atMs?: number | null; conversationId?: string | null } = {}): ConductorDecision | null {
  try {
    if (!meta || typeof meta !== "object") return null;
    const text = String(ctx.turnText ?? "");
    const atMs = typeof ctx.atMs === "number" && Number.isFinite(ctx.atMs) ? ctx.atMs : Date.now();
    // ① 状況
    const ar = obj(meta.apply_route);
    const at = {
      node: s(ar?.node), branch: s(ar?.branch), sub: s(ar?.substate),
      scene: text.trim() ? turnSceneOf(text) : null,
      sig: text.trim() ? customerSignalsOf(text, { atMs, silentH: null }).filter((x) => x !== "その他") : [],
    };
    // ② 重点と優先
    const pris = arr(meta.priorities).map(obj).filter((p): p is Record<string, unknown> => !!p);
    const ps = obj(meta.priority_step);
    const focus = {
      f: s(obj(meta.conductor_focus)?.focus)?.slice(0, 30) ?? null,
      pri: pris.slice(0, 3).map((p) => [s(p.kind) ?? "-", s(p.handling) ?? "-", aixKey(p.aix) ?? "-"].join(":")),
      n: pris.length,
      toConfirm: typeof ps?.toConfirm === "number" ? ps.toConfirm : null,
      mismatch: typeof ps?.mismatch === "number" ? ps.mismatch : null,
    };
    // ③ 候補（出所つき）
    const pick = brainMoveOf(meta);
    const found = new Map<string, Set<DecisionSrc>>();
    const order: string[] = [];
    const add = (m: string | null, src: DecisionSrc) => { if (!m) return; if (!found.has(m)) { found.set(m, new Set()); order.push(m); } found.get(m)!.add(src); };
    add(pick, "brain");
    const desk = obj(meta.aix_desk);
    const deskPick = aixKey(desk?.pick);
    if (deskPick) add(`aix:${deskPick}`, "desk");
    for (const c of arr(desk?.cands)) { const k = aixKey(c); if (k) add(`aix:${k}`, "desk"); }
    const mapNext = arr(ar?.next_aix).map(aixKey).filter((k): k is string => !!k);
    const mapStep = ar ? routeStepMovesOf(routeStepOfRecord(ar)) : null;
    const mapMoves = mapStep ? [...mapStep.now, ...mapStep.later] : ar ? (mapNext.length ? mapNext.map((k) => `aix:${k}`) : ["reply"]) : [];
    const mapThen = mapStep?.two ? mapStep.later.map((m) => m.slice(4)) : [];
    for (const m of mapMoves) add(m, "map");
    const fn = obj(obj(meta.feeling_conductor)?.next);
    { const k = aixKey(fn?.aix); if (k) add(`aix:${k}`, "feel"); }
    for (const p of pris) { const k = aixKey(p.aix); if (k) add(`aix:${k}`, "pri"); }
    for (const a of arr(meta.alt_actions)) { const k = aixKey(a); if (k) add(`aix:${k}`, "alt"); }
    const weightOf = (m: string) => Math.max(...[...(found.get(m) ?? [])].map((x) => SRC_WEIGHT[x]));
    const ranked = [...order].sort((a, b) => (found.get(b)!.size - found.get(a)!.size) || (weightOf(b) - weightOf(a)) || (order.indexOf(a) - order.indexOf(b)));
    let top = ranked.slice(0, MAX_CANDS);
    if (!top.includes(pick)) top = [...top.slice(0, MAX_CANDS - 1), pick];
    const cands: DecisionCand[] = top.map((m) => ({ m, from: [...found.get(m)!].sort((a, b) => SRC_WEIGHT[b] - SRC_WEIGHT[a]) }));
    const rank = top.indexOf(pick) + 1 || null;
    const by: ConductorDecision["by"] = { desk: deskPick, map: ar ? mapNext.slice(0, 3) : null, ...(mapThen.length ? { mapThen } : {}), feel: aixKey(fn?.aix), pri: [...new Set(pris.map((p) => aixKey(p.aix)).filter((k): k is string => !!k))].slice(0, 3) };
    // ⑤ 選んだ手
    const pickRec = {
      m: pick, rank,
      src: s(meta.decision_source)?.split(":")[0]?.slice(0, 20) ?? null,
      map: ar ? mapMoves.includes(pick) : null,
      desk: deskPick ? pick === `aix:${deskPick}` : null,
    };
    // ⑥ 渡した物
    const hand = HAND_FIELDS.filter((k) => meta[k] != null && meta[k] !== false && meta[k] !== "");
    // ⑦ 手元の材料の状態
    const facts = obj(obj(meta.action_ledger)?.facts);
    const marks = obj(meta.material_marks) ?? {};
    const open = [
      facts?.confirmationPromisedUnfulfilled === true || meta.pending_check === true ? "check" : null,
      facts?.pickupPromisedUnfulfilled === true || meta.pending_pickup === true ? "pickup" : null,
      facts?.estimatePromisedUnfulfilled === true ? "estimate" : null,
    ].filter((x): x is string => !!x);
    const mat = {
      ready: typeof meta.pickup_ready === "boolean" ? meta.pickup_ready : null,
      sent: typeof facts?.propertiesSentCount === "number" ? facts.propertiesSentCount : null,
      est_ask: EST_ASK_RE.test(text.normalize("NFKC")) || pris.some((p) => p.kind === "asked" && aixKey(p.aix) === "estimate_sheet"),
      hold: text.trim() ? holdIntentOf(text) : false,
      open,
      res: (Number(marks.result_now_ready) > 0 ? "ready" : Number(marks.check_result_state) > 0 ? "line" : open.includes("check") ? "open" : null) as ConductorDecision["mat"]["res"],
    };
    const out: ConductorDecision = { v: CONDUCTOR_DECISION_VERSION, at, focus, cands, by, pred: null, pick: pickRec, hand, mat, mode: s(meta.source)?.slice(0, 24) ?? null };
    if (ctx.conversationId && ctx.conversationId === YUMA_CONVERSATION_ID) out.test = true;
    return out;
  } catch {
    return null;
  }
}

export const conductorDecisionRecordOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOnGlobal("CONDUCTOR_DECISION_RECORD", env, { kind: "all" });

/** brain-core の書く所の呼び出し1行（meta に conductor_decision を足すだけ・off／作れない時は何もしない・投げない）。返り値は足したか */
export function recordConductorDecision(meta: Record<string, unknown> | null | undefined, ctx: { turnText?: string | null; atMs?: number | null; conversationId?: string | null } = {}, env?: Record<string, string | undefined>): boolean {
  try {
    if (!meta || !conductorDecisionRecordOn(env)) return false;
    const d = conductorDecisionOf(meta, ctx);
    if (!d) return false;
    meta.conductor_decision = d;
    return true;
  } catch {
    return false;
  }
}

/** 判断の記録（brain_decision_logs.digest）の短い形 cdv（毎朝の数えが読む・本文なし） */
export function conductorDecisionDigest(d: unknown): Record<string, unknown> | null {
  const x = obj(d);
  if (!x || x.v !== CONDUCTOR_DECISION_VERSION) return null;
  const pick = obj(x.pick);
  const at = obj(x.at);
  const mat = obj(x.mat);
  return {
    v: x.v,
    p: s(pick?.m),
    r: typeof pick?.rank === "number" ? pick.rank : null,
    c: arr(x.cands).map((c) => s(obj(c)?.m)).filter(Boolean).slice(0, MAX_CANDS),
    mp: typeof pick?.map === "boolean" ? (pick.map ? 1 : 0) : null,
    dk: typeof pick?.desk === "boolean" ? (pick.desk ? 1 : 0) : null,
    n: s(at?.node), b: s(at?.branch), sc: s(at?.scene),
    o: arr(mat?.open).filter((v): v is string => typeof v === "string"),
    ...((sg) => (sg ? { sg } : {}))(suggestDigest(obj(x.by))),
    ...(x.test === true ? { t: 1 } : {}),
  };
}

/** 出所ごとの勧めの短い形（d＝AIX の統括の選び・m＝地図の次（"" は返信）・f＝気持ちの表の次・p＝優先の AIX・複数は + でつなぐ）。
 *  受け持ち表（app/lib/conductor-ownership.ts）の判断書の行が、最終の AIX（digest.aix）と比べて ② 使う・③ 反映を数える元。
 *  mt（2026-12-29 #2055）＝地図の一手が2段の時だけ・約束を果たす AIX（ある番はこの番の返信も地図の手＝decisionMapHitOf・受け持ち表の decision_map も同じ読み） */
function suggestDigest(by: Record<string, unknown> | null): Record<string, string> | null {
  if (!by) return null;
  const keys = (v: unknown) => arr(v).filter((k): k is string => typeof k === "string" && !!k);
  const sg: Record<string, string> = {};
  const d = s(by.desk); if (d) sg.d = d;
  if (Array.isArray(by.map)) sg.m = keys(by.map).join("+");
  if (Array.isArray(by.map) && keys(by.mapThen).length) sg.mt = keys(by.mapThen).join("+");
  const f = s(by.feel); if (f) sg.f = f;
  const p = keys(by.pri); if (p.length) sg.p = p.join("+");
  return Object.keys(sg).length ? sg : null;
}
/** 2026-12-29 W2（#2055）: 短い形の地図の勧め（sg.m・sg.mt）が実際の手（"reply"／"aix:<鍵>"）と合うか（勧めの無い番は null）。
 *  返信は m が空（返信の駅）か mt がある（2段の一手＝この番は約束の返信）時に合う・AIX は m の鍵のどれか（判断書の pick.map と同じ読み） */
export function decisionMapHitOf(sg: Record<string, unknown> | null | undefined, actual: string): boolean | null {
  const m = sg?.m;
  if (typeof m !== "string") return null;
  if (actual === "reply") return m === "" || (typeof sg?.mt === "string" && sg.mt !== "");
  return m.split("+").filter(Boolean).some((k) => `aix:${k}` === actual);
}

export type DecisionDigestRow = { cdv?: unknown };
/** 2026-12-25 W2（#1720 ③ 手の一致）: 見張りの判定の後に quality_daily へ書く2本（app/lib/conductor-decision-hand.ts・scope は all／takeuchi／employee）。
 *  名前だけここに置く（毎朝の1行が読む・conductor-decision-hand は watch-first-move を読むので、こちらからは import しない） */
export const HAND_METRIC_CANDS = "conductor_decision:hand_cands";
export const HAND_METRIC_PICK = "conductor_decision:hand_pick";
export type YardRow = { day: string; metric: string; value: number | string | null; n: number | null; scope?: string | null };
/** 毎朝の1行（判断書の記録の数・ブレインの手が地図の次の手／AIX の統括と合う割合・物差し＝竹内さんの手と地図の位置の不一致 route:station_misread_move と今どこの読み違い route:station_misread）。
 *  物差しは統括役 12/25「判断書でもこの数を毎日見て、減るかを物差しにしてください」（12/25 の朝 35.4%・n127＝遅れ 14.2・別の道 15・先 6.3・読み違い 6.1%・n33）
 *  2026-12-25 W2（#1720 ③）: 手の一致（スタッフの最初の一手が判断書の候補に入るか・選んだ手と合うか）を竹内さんの番と全体で足した。重点と予測は v1 では測れない */
export function conductorDecisionMorningLine(rows: ReadonlyArray<DecisionDigestRow>, total: number, yard: ReadonlyArray<YardRow>): string {
  const ds = rows.map((r) => conductorDecisionDigestRead(r.cdv)).filter((x): x is NonNullable<ReturnType<typeof conductorDecisionDigestRead>> => !!x && !x.t);
  const pct = (k: number, n: number) => (n ? `${Math.round((k / n) * 1000) / 10}%` : "—");
  const mapN = ds.filter((d) => d.mp != null);
  const deskN = ds.filter((d) => d.dk != null);
  const byDay = (metric: string) => yard.filter((y) => y.metric === metric).sort((a, b) => (a.day < b.day ? 1 : -1));
  const yv = (metric: string) => { const r = byDay(metric); const v = (i: number) => (r[i] && r[i].value != null ? Number(r[i].value) : null); return { now: v(0), prev: v(1), n: r[0]?.n ?? null }; };
  const mv = yv("route:station_misread_move");
  const f = (x: number | null) => (x == null ? "—" : `${x}%`);
  const sub = ["behind", "other_path", "ahead"].map((k) => `${({ behind: "遅れ", other_path: "別の道", ahead: "先" } as Record<string, string>)[k]} ${f(yv(`route:station_misread_move:${k}`).now)}`).join("・");
  const mr = yv("route:station_misread");
  // 手の一致: 一番新しい日の行（候補に入る・選んだ手と合うは同じ日に一緒に書く）
  const handDay = yard.filter((y) => y.metric === HAND_METRIC_CANDS).map((y) => y.day).sort().pop() ?? null;
  const hv = (metric: string, scope: string) => { const r = yard.find((y) => y.metric === metric && y.day === handDay && (y.scope ?? "all") === scope); return { v: r && r.value != null ? Number(r.value) : null, n: r?.n ?? null }; };
  const hand = (scope: string) => ({ c: hv(HAND_METRIC_CANDS, scope), p: hv(HAND_METRIC_PICK, scope) });
  const tk = hand("takeuchi"), al = hand("all");
  const gap = al.c.v != null && al.p.v != null ? Math.round((al.c.v - al.p.v) * 10) / 10 : null;
  const handText = handDay
    ? `手の一致（スタッフの最初の一手・${handDay}）: 竹内さん 候補に入る ${f(tk.c.v)}・選んだ手と合う ${f(tk.p.v)}（n${tk.c.n ?? 0}）／全体 ${f(al.c.v)}・${f(al.p.v)}（n${al.c.n ?? 0}・候補にあったのに選ばない ${f(gap)}）・重点と予測は v1 では測れない`
    : "手の一致: まだ（見張りの判定の後に初回）";
  return `- 統括の判断書（記録だけ・v1・3日）: 記録 ${ds.length}/${total} 番｜ブレインの手が地図の次の手と合う ${pct(mapN.filter((d) => d.mp === 1).length, mapN.length)}（${mapN.length}）・AIX の統括の選びと合う ${pct(deskN.filter((d) => d.dk === 1).length, deskN.length)}（${deskN.length}）｜物差し: 竹内さんの手と地図の位置の不一致 ${f(mv.now)}（n${mv.n ?? "—"}・前の日 ${f(mv.prev)}・${sub}）・今どこの読み違い ${f(mr.now)}（n${mr.n ?? "—"}）｜${handText}`;
}
function conductorDecisionDigestRead(x: unknown): { mp: number | null; dk: number | null; t?: number } | null {
  const o = obj(x);
  if (!o || o.v !== CONDUCTOR_DECISION_VERSION) return null;
  return { mp: typeof o.mp === "number" ? o.mp : null, dk: typeof o.dk === "number" ? o.dk : null, ...(o.t === 1 ? { t: 1 } : {}) };
}
