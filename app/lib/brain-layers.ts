// app/lib/brain-layers.ts
// 2層ブレイン（2026-09-13 竹内さんの設計）の単一の定義（純関数・依存なし・単体テストあり）。
//
//   ・今回の発言の層（毎回・軽く）: お客様の意向・質問・懸念・条件変更・迷い・感情・今の物件・推奨 AIX・返信の方向。
//       前回の全体分析（BrainStrategy の JSON）を前提に、今回の発言で変わった点だけを判断する。
//   ・会話全体の戦略の層（たまに・まとめて）: 成約戦略・勝ちパターン・次の手順・お客様のタイプ・繰り返しの懸念・決断の時期・フェーズ・購買シグナルの蓄積。
//       前回の戦略＋それ以降の毎回の分析の要点（digest）＋それ以降のメッセージを整理して作り直す（3回に1回はゼロから）。
//
// 組み合わせ（mergeBrainLayers）はコードで決める（LLM 任せにしない）:
//   今回の発言が優先 … 意向・質問・懸念・条件・迷い・感情・今の物件・推奨 AIX・返信の方向・避ける話題・押し引き（今回の層の全項目）
//   戦略が持つ     … closing_strategy / winning_pattern / next_steps / human_type_label（今回の層は出力しない）
//   新しい情報を優先 … repeated_concern / future_timeline / checkpoint_stage（今回の発言で出たら今回、無ければ戦略）
//   高い方         … purchase_signal_level（戦略の蓄積と今回の発言の強さ。設計知見 ae0b17a2: 蓄積はリセットしない）
//
// 下流（generate-reply の reply-context.ts toBrainMessageLocal / toBrainConversationScope）は「返信生成でどう使うか」の分類で、
// ここは「どちらの層が作るか」の分類。両者が食い違っても下流の挙動は変えない（作り手だけを分ける）。

// 2026-09-23: 戦略の項目にも家賃交渉の守りを通す（純関数同士なので依存なしのまま）
/** 影の届き（#823）の digest（shadow-reach.shadowReachDigest と同じ形・ここは node の入れ物を持つ shadow-reach を import しない） */
function shadowReachDigestOf(r: { parts?: Record<string, unknown>; ms?: number }): string | null {
  const xs = Object.entries(r.parts ?? {}).filter(([, v]) => v !== 0 && v !== "on").map(([k, v]) => `${k}:${v}`);
  return `${xs.join(",") || "-"}|${Math.round(Number(r.ms ?? 0))}ms`.slice(0, 200);
}
import { needDigest, planAheadDigest, threeLayerDigest, type BrainNeed, type PlanAhead, type ThreeLayer } from "./brain-need";
import { conductorMetaDigest, type ConductorMeta } from "./conductor-meta";
import { intakeDigestLine } from "./conductor-intake";
import { allocationMetaDigest } from "./conductor-allocation";
import { checkOrderDigest } from "./check-order-wire";
import { materialPriorityDigest } from "./material-priority";
import { conductorBriefDigest } from "./conductor-brief";
import { feelingDigest, type FeelingDecision } from "./feeling-conductor-table";
import { aixToolDigest, type AixToolOrder } from "./feeling-aix-tool";
import { deliveryDigest } from "./delivery-check";
import { onHandDigest } from "./material-on-hand";
import { stripRentNegotiation, stripRentNegotiationFromList } from "./rent-negotiation-guard";
import { mindsetDigest, type CustomerMindset } from "./customer-mindset";
import { brainRouteAnswerDigestOf } from "./brain-route-answer"; // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目）: digest の rfa（判断する道の答え）

export type BrainStrategy = {
  closing_strategy?: string | null;
  winning_pattern?: string | null;
  next_steps?: string[] | null;
  human_type_label?: string | null;
  repeated_concern?: string | null;
  future_timeline?: string | null;
  checkpoint_stage?: string | null;
  purchase_signal_level?: string | null;
  /** 戦略が見た最新のお客様発言の時刻（古い戦略で新しい戦略を上書きしない単調比較の基準） */
  strategy_msg_ts?: string | null;
  strategy_analyzed_at?: string | null;
  /** 何回目の戦略か（3回に1回はゼロから作り直す＝前回の判断に引きずられない） */
  strategy_count?: number;
  source?: "combined" | "consolidated" | "scratch" | "seed_last_meta";
  /** 2026-10-29 作り直しのきっかけ（shift:〜／msgs:N／hours:N・記録だけ） */
  strategy_reason?: string | null;
};

/** 戦略の層が持つ項目（今回の発言の層はこれを出力しない） */
export const STRATEGY_OWNED_FIELDS = ["closing_strategy", "winning_pattern", "next_steps", "human_type_label"] as const;
/** 今回の発言で新しく出たら今回、無ければ戦略 */
export const STRATEGY_FALLBACK_FIELDS = ["repeated_concern", "future_timeline", "checkpoint_stage"] as const;
export const ALL_STRATEGY_FIELDS = [...STRATEGY_OWNED_FIELDS, ...STRATEGY_FALLBACK_FIELDS, "purchase_signal_level"] as const;

const SIGNAL_RANK: Record<string, number> = { none: 0, soft: 1, strong: 2, peak: 3 };
export function maxSignal(a: string | null | undefined, b: string | null | undefined): string | null {
  const ra = a && a in SIGNAL_RANK ? SIGNAL_RANK[a] : -1;
  const rb = b && b in SIGNAL_RANK ? SIGNAL_RANK[b] : -1;
  if (ra < 0 && rb < 0) return null;
  return ra >= rb ? (a as string) : (b as string);
}

const nonEmpty = (v: unknown): boolean =>
  v !== null && v !== undefined && !(typeof v === "string" && v.trim() === "") && !(Array.isArray(v) && v.length === 0);

/** 今回の発言の層の結果に戦略の層を合成して、suggested_aix_meta に保存する形にする */
export function mergeBrainLayers<T extends Record<string, unknown>>(fresh: T, strategy: BrainStrategy | null | undefined): T & { strategy_msg_ts: string | null; strategy_source: string | null } {
  const out: Record<string, unknown> = { ...fresh };
  if (strategy) {
    for (const f of STRATEGY_OWNED_FIELDS) {
      if (nonEmpty(strategy[f])) out[f] = strategy[f];
    }
    for (const f of STRATEGY_FALLBACK_FIELDS) {
      if (!nonEmpty(out[f]) && nonEmpty(strategy[f])) out[f] = strategy[f];
    }
    out.purchase_signal_level = maxSignal(strategy.purchase_signal_level ?? null, (fresh.purchase_signal_level as string | null | undefined) ?? null);
  }
  return { ...(out as T), strategy_msg_ts: strategy?.strategy_msg_ts ?? null, strategy_source: strategy?.source ?? null };
}

/**
 * 戦略の項目から「家賃・賃料の値下げ交渉をこれからする」節を落とす（rent-negotiation-guard と同じ純関数）。
 * consolidateStrategy（普段の整理）と extractStrategy（ゼロから・種まき）の両方がこれを通す（四者同名）
 */
export function sanitizeStrategyFields(s: { closing_strategy?: string | null; winning_pattern?: string | null; next_steps?: string[] | null }, opts: { customerAsked?: boolean } = {}): { closing_strategy: string | null; winning_pattern: string | null; next_steps: string[] | null } {
  const cs = stripRentNegotiation(s.closing_strategy ?? null, opts);
  const wp = stripRentNegotiation(s.winning_pattern ?? null, opts);
  const ns = s.next_steps ? stripRentNegotiationFromList(s.next_steps, opts).items : null;
  return { closing_strategy: cs.text, winning_pattern: wp.text, next_steps: ns && ns.length ? ns : (s.next_steps ? [] : null) };
}

/** 全項目の判断（本分析・ゼロからの分析・前回の判断）から戦略の層を取り出す */
export function extractStrategy(meta: Record<string, unknown> | null | undefined, src: NonNullable<BrainStrategy["source"]>, prevCount: number, nowIso: string): BrainStrategy | null {
  if (!meta) return null;
  const pick = (k: string) => (nonEmpty(meta[k]) ? meta[k] : null);
  // 2026-09-23 反証者の指摘: 戦略の層（closing_strategy / winning_pattern / next_steps）は家賃交渉の守り（rent-negotiation-guard）を通っておらず、
  //   毎ターン fresh 側を上書きする一番長く居座る層だった。同じ純関数を通す（お客様が頼んだ場合は brain-core 側で方向に残るのでここは一律）
  const guardedStrategy = sanitizeStrategyFields({
    closing_strategy: pick("closing_strategy") as string | null,
    winning_pattern: pick("winning_pattern") as string | null,
    next_steps: (Array.isArray(meta.next_steps) ? (meta.next_steps as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 3) : null),
  });
  const s: BrainStrategy = {
    ...guardedStrategy,
    human_type_label: pick("human_type_label") as string | null,
    repeated_concern: pick("repeated_concern") as string | null,
    future_timeline: pick("future_timeline") as string | null,
    checkpoint_stage: pick("checkpoint_stage") as string | null,
    purchase_signal_level: pick("purchase_signal_level") as string | null,
    strategy_msg_ts: (meta.analyzed_msg_ts as string | null | undefined) ?? null,
    strategy_analyzed_at: nowIso,
    strategy_count: prevCount + 1,
    source: src,
  };
  // 戦略らしい中身が1つも無ければ戦略として扱わない（空の戦略で「前提あり」の軽い分析に切り替えない）
  return s.closing_strategy || s.winning_pattern || (s.next_steps && s.next_steps.length) ? s : null;
}

/** 今回の発言の層に渡す「前回の全体分析」のJSON（時刻などの管理用の項目は除く） */
export function strategyForPrompt(s: BrainStrategy): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of ALL_STRATEGY_FIELDS) if (nonEmpty(s[f])) out[f] = s[f];
  return out;
}

/** 毎回の分析の要点（戦略の分析が「前回の戦略以降に何があったか」を整理する材料・1件100字前後） */
export type FreshDigest = {
  ts: string | null;
  intent?: string | null; q?: string[]; concern?: string | null; cond?: string | null; hes?: string | null;
  emo?: string | null; aix?: string | null; prop?: string | null; sig?: string | null; dir?: string | null; timeline?: string | null; shift?: string | null;
  /** 2026-09-23: 入口で落とした していない約束（家賃交渉）。「何を落としたか」を次の回でも追えるように残す（dir には入れない） */
  drop?: string | null;
  /** 2026-10-08 この番の本質（turn-contract）の要約: 依頼の数・道ごとの数・閉じる番（例 "3:r1p1a1:c"）。見張り・監査で読む */
  tc?: string | null;
  /** 10/09: LLM の最初の AIX（la）と判断の出どころ（ds）＝本質と最終を分けて数える */
  la?: string | null; ds?: string | null;
  /** 2026-11-03: 後ろの決まりの書き換え（"LLMのAIX→最終@出どころ"）と、下げた上書きの数（記録だけ） */
  rw?: string; dm?: number;
  /** 2026-11-27 作業員A（#821「判定ごとにブレインの答えを記録に残す」・記録だけ）: 物件確認した のピッカー（check_pattern）の書き換え（"LLMのピッカー→最終"）。同じなら付けない */
  rp?: string;
  /** 2026-11-27 作業員A（AFTER_DECISION_RECORDS・判断の後の記録）: 入居の期限に向いた一手か（1語）・次に来やすい通の種類の上位2つ（"・"でつなぐ） */
  mif?: string; nl?: string;
  /** 2026-11-27 作業員A（#823）: 影の届き（"印:字数,…|ms"・SHADOW_REACH） */
  shr?: string;
  /** 2026-11-03（brain-need.ts・どれも既定 off）: need（難しさ・自信・足りない材料）／次の数手の計画（goal|先頭の手|変）／材料の食い違い（stage,sent） */
  nd?: string; pa?: string; cf?: string;
  /** 2026-11-03 3段の奥の心配（先頭20字）／一番の要点／流れの合図 */
  tl?: string; mp?: string; fs?: string;
  /** 2026-11-03 この番に呼ぶ役の候補（ad,cp,wr,ck,fe,dp,s2・conductor-handoff.ts） */
  rl?: string;
  /** 2026-11-03 読み直しの回数/上限:最後の理由（brain-recheck.ts・shadow は s が前） */
  rk?: string;
  /** 2026-12-24 作業員W2: AIX の机の差し戻し promise の読み直し（aix-desk-promise-recheck・due:<回さない理由>／ran:reply|other|same|fail・AIX_DESK_PROMISE_RECHECK） */
  dpr?: string;
  /** 2026-11-12 番ごとの部品の配分（"T4/d:judge>fetch>…"・conductor-allocation.ts・CONDUCTOR_ALLOCATION=shadow|on の時だけ） */
  al?: string;
  /** 2026-11-12 判断の順番の型の候補（"T4>T2|property_share"・check-order-wire.ts・CHECK_ORDER_TABLE=shadow|on の時だけ） */
  co?: string;
  /** 2026-11-12 統括の指示書の1行（型|目的|足りない情報|照らし合わせ|事実|疑いの印|確かさ|未の数・conductor-brief.ts・CONDUCTOR_BRIEF=shadow の時だけ） */
  cb?: string;
  /** 2026-11-15 作業員I: 気持ち・状況の表（feeling-conductor-table.feelingDigest・meta.feeling_conductor がある番だけ） */
  fl?: string;
  /** 2026-11-15 作業員I: 次に送る物 → AIX ツールへの指示（feeling-aix-tool.aixToolDigest・? は決まっていない案） */
  fa?: string;
  /** 2026-11-13 決めた事が書き手まで届いた数（欄の届き/値あり|下の欄の届き/値あり・delivery-check.ts・DELIVERY_CHECK=shadow の時だけ） */
  dv?: string;
  /** 2026-11-13 mm が手元にあった数/mm の数（material-on-hand・MATERIAL_ON_HAND=shadow の時だけ） */
  mh?: string;
  /** 2026-11-04 統括メタの短い形（場面|担当|倉庫の数|自信） */
  cm?: string;
  /** 2026-11-04 受け渡しの落ちの確かめ（ax|it|bp|rc|ck・conductor-handoff.handoffChecks） */
  hc?: string;
  /** 2026-11-04 入口の最初の読み（Sonnet の場面|自信|作り置きの読み|DeepSeek と合ったか） */
  ci?: string;
  /** 2026-10-13: LLM が出した current_property（ゲートの前） */
  lp?: string | null;
  /** 2026-10-13: 生の本質の道の数（reconcile の前・llm_raw.tc）。tc は規則の後の値 */
  ltc?: string | null;
  /** 2026-10-15 ブレインの zenryoku_candidate */ zc?: boolean;
  /** 2026-10-15 監査の残り #9: ブレインの書き出し（reply_opener）。下書きの出口（enforceOpener）・竹内さんの実送信と比べて数える */
  op?: string | null;
  /** 2026-10-09 お客様の状態（customer-mindset.mindsetDigest＝状態|不安の向き|迷い|決め手の残り）と決め手の残りの中身（物件・点・解き方・言葉）。メモと試験で読む */
  ms?: string | null;
  mg?: { p: string | null; pt: string; s: string; q: string } | null;
};
export function toFreshDigest(meta: Record<string, unknown>, shift: string | null): FreshDigest {
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const concern = meta.customer_concern as { topic?: unknown; object?: unknown } | null | undefined;
  const d: FreshDigest = {
    ts: (meta.analyzed_msg_ts as string | null | undefined) ?? null,
    intent: str(meta.customer_intent, 20),
    q: Array.isArray(meta.customer_questions) ? (meta.customer_questions as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 2).map((x) => x.slice(0, 40)) : [],
    concern: concern ? str([concern.topic, concern.object].filter(Boolean).join(":"), 40) : null,
    cond: str(meta.condition_change_type, 20),
    hes: str(meta.hesitancy_pattern, 20),
    emo: str(meta.customer_emotion, 10),
    // 2026-09-23 課題③: 初回ガードの行（action=null）は first_contact_pickup（要対応に出した最初の一手）を残す
    aix: str(meta.action, 30) ?? str(meta.first_contact_pickup, 30),
    prop: str(meta.current_property, 40),
    sig: str(meta.purchase_signal_level, 10),
    dir: str(meta.reply_direction, 60),
    timeline: str(meta.future_timeline, 40),
    shift,
    // 2026-09-23 竹内「家賃交渉は基本できないものだからいれない」: 落とした約束は dir と分けて残す。
    //   ここに入れても次の回の方向の材料にはならない（【前回の戦略以降の…要点】は intent/concern/cond/dir を読む）
    drop: str(meta.dropped_direction, 60),
    // 10/09 調査の担当: LLM が選んだ AIX（決定論の規則で変わる前）。最終の aix と比べて「規則が変えた番」を数える
    la: str(meta.aix_llm, 30) ?? str((meta.llm_raw as { action?: unknown } | undefined)?.action, 30),
    ds: str(meta.decision_source, 60) ?? str(meta.decision_source_no_aix, 60),
    // 2026-11-03 作業員2（指揮役: 後ろの決まりの書き換えを記録・既定 on・記録だけ）: LLM の AIX（la）と最終（aix）が違う番は「何から何へ・どの決まりで」を1つの欄に。
    //   下げた上書き（規則は当たったがブレインのまま）の数も残す。毎週の line-watch-miss-causes の「返信か AIX か」の章で a を数える
    ...((() => { const la0 = str(meta.aix_llm, 30) ?? str((meta.llm_raw as { action?: unknown } | undefined)?.action, 30); const fin = str(meta.action, 30); const by = str(meta.decision_source, 40) ?? str(meta.decision_source_no_aix, 40); return la0 !== fin && (la0 || fin) ? { rw: `${la0 ?? "返信"}→${fin ?? "返信"}@${by ?? "-"}` } : {}; })()),
    ...(Array.isArray(meta.demoted_overrides) && (meta.demoted_overrides as unknown[]).length ? { dm: (meta.demoted_overrides as unknown[]).length } : {}),
    ...((() => { const nd = needDigest(meta.need as BrainNeed | null | undefined); return nd ? { nd } : {}; })()),
    ...((() => { const pa = planAheadDigest(meta.plan_ahead as PlanAhead | null | undefined); return pa ? { pa } : {}; })()),
    ...((() => { const tl = threeLayerDigest(meta.three_layer as ThreeLayer | null | undefined); return tl ? { tl } : {}; })()),
    // 2026-11-05 作業員4: 1行の形は conductor-intake.intakeDigestLine（AIX の印・DeepSeek の場面と AIX の印を足した・前の形の読み手はそのまま読める）
    ...((() => { const line = intakeDigestLine(meta.conductor_intake as Parameters<typeof intakeDigestLine>[0]); return line ? { ci: line } : {}; })()),
    ...(str(meta.handoff_check, 40) ? { hc: str(meta.handoff_check, 40)! } : {}),
    ...((() => { const cm = conductorMetaDigest(meta.conductor_meta as ConductorMeta | null | undefined); return cm ? { cm } : {}; })()),
    ...(str(meta.recheck_digest, 40) ? { rk: str(meta.recheck_digest, 40)! } : {}),
    // 2026-11-05 作業員4: 複雑な番だけ深く読み直した番（BRAIN_DEEP_RECHECK・brain-depth.deepRecheckDigest＝理由:最初→最後）
    ...(str(meta.deep_recheck_digest, 60) ? { dr: str(meta.deep_recheck_digest, 60)! } : {}),
    ...(str(meta.desk_promise_recheck, 20) ? { dpr: str(meta.desk_promise_recheck, 20)! } : {}), // 2026-12-24 作業員W2（出た due:／効いた ran:reply|other）
    // 深さの判定（記録・10/29 から brain:depth のログだけだった＝本番の当たりと突き合わせられなかった）
    ...((() => { const d = meta.brain_depth as { depth?: string; reason?: string } | undefined; return d?.depth ? { dp: `${d.depth[0]}:${String(d.reason ?? "").slice(0, 12)}` } : {}; })()),
    ...(str(meta.conductor_roles, 30) ? { rl: str(meta.conductor_roles, 30)! } : {}),
    // 2026-11-05 作業員5: 統括の重点（fc・meta.conductor_focus）・組み立て（tm・CONDUCTOR_COMBINE）・使った順番（or）。どれも無い番は欄なし
    ...((() => { const c = meta.conductor_focus as { focus?: unknown; near?: unknown; focus_sub?: unknown } | null | undefined; const f = str(c?.focus, 14); const sub = str(c?.focus_sub, 12); const tts = Array.isArray((c as { turn_topics?: unknown } | null | undefined)?.turn_topics) ? ((c as { turn_topics: Array<{ role?: string }> }).turn_topics) : null; return f ? { fc: `${f}${sub ? `:${sub}` : ""}${str(c?.near, 24) ? `|${str(c?.near, 24)}` : ""}`, ...(tts?.length ? { tt: `m${tts.filter((x) => x.role !== "sub").length}s${tts.filter((x) => x.role === "sub").length}` } : {}) } : {}; })()),
    // 2026-11-13 作業員5（CONDUCTOR_FOCUS_GUARD）: 条件の繰り返しの範囲の頭文字＋触れない話題の数（例 "c2"＝changed・2つ）
    ...((() => { const c = meta.conductor_focus as { repeat_scope?: unknown; no_touch?: unknown } | null | undefined; const rs = str(c?.repeat_scope, 8); const nt = Array.isArray(c?.no_touch) ? c!.no_touch.length : 0; return rs || nt ? { fg: `${rs ? rs[0] : "-"}${nt}` } : {}; })()),
    ...(str(meta.two_message_plan_digest, 40) ? { tm: str(meta.two_message_plan_digest, 40)! } : {}),
    ...(str(meta.conductor_order, 60) ? { or: str(meta.conductor_order, 60)! } : {}),
    // 2026-11-12 作業員22（KB fd1c7c62）: 番ごとの部品の配分の名前と部品の順（conductor-allocation.allocationMetaDigest・meta.conductor_allocation がある番だけ）
    ...((() => { const al = allocationMetaDigest(meta.conductor_allocation); return al ? { al } : {}; })()),
    // 2026-11-12 作業員22（KB d030d496）: 判断の順番の型の候補（check-order-wire.checkOrderDigest・meta.check_order がある番だけ）
    ...((() => { const co = checkOrderDigest(meta.check_order); return co ? { co } : {}; })()),
    // 2026-11-26 作業員L（台帳 #747 MATERIAL_PRIORITY）: 版|mode|入口が間に合ったか|選んだキー|動かしたキー（毎朝の1枚の物差し①②の材料）
    // 2026-11-26 作業員L（#749）: 入口を始めた秒|材料を組み終えた秒|その時に答えがあったか（記録だけ）
    // 2026-11-26 作業員A（#747 の使った目印）: L の塊（itm・mpr）に cpf・ppf・bpn を足した（欄を増やすと union の型が大きすぎて tsc が落ちる）
    ...(((): Record<string, string> => { const o: Record<string, string> = {}; const t = meta.intake_timing as { start?: number | null; matEnd?: number; ready?: boolean } | undefined; if (t && typeof t.matEnd === "number") o.itm = `${t.start == null ? "-" : (t.start / 1000).toFixed(1)}|${(t.matEnd / 1000).toFixed(1)}|${t.ready ? 1 : 0}`; const mpr = materialPriorityDigest(meta.material_priority as Parameters<typeof materialPriorityDigest>[0]); if (mpr) o.mpr = mpr; const fm = meta.flow_marks as { cpf?: string; ppf?: string; bpn?: string; abd?: string; dct?: string; msm?: string; sxt?: string; mtt?: string; rfs?: string; rft?: string; rfc?: string } | null | undefined; if (fm?.cpf) o.cpf = fm.cpf; if (fm?.ppf) o.ppf = fm.ppf; if (fm?.bpn) o.bpn = fm.bpn; if (fm?.abd) o.abd = fm.abd; if (fm?.dct) o.dct = fm.dct; if (fm?.msm) o.msm = fm.msm; /* 2026-12-28 作業員W1 #1964: 駅の想定の読みの ms|ok（STATION_EXPECT_LINE が on の番だけ） */ if (fm?.sxt) o.sxt = fm.sxt; /* 2026-12-28 作業員W1 #2004 ④: 木の節の読みの ms|ok（MAP_TREE_LINE が on の番だけ・届いたかを番ごとに数える） */ if (fm?.mtt) o.mtt = fm.mtt; /* 2026-12-29 作業員W1（#2064・統括役 12/29 17時台「② の読みの駅を判断の記録に・on の脚だけ」・18時台 3案）: 案|印|② の読みの駅|決まりの駅（brain-read-first.readFirstDigestOf・BRAIN_READ_INTAKE／FIRST／ORDER が on の番だけ・#2077 の元）・rft＝② に足した ms（案1 入口を待った・案2 1回目） */ if (fm?.rfs) o.rfs = fm.rfs; if (fm?.rft) o.rft = fm.rft; /* 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off）: 判断する道の答え（当てはまる本数/見せた本数:向かう道・頼んだ番だけ＝rfc がある番） */ const rfa = brainRouteAnswerDigestOf(meta.route_fit, fm?.rfc); if (rfa) o.rfa = rfa; /* 2026-11-26 作業員L #795 */ const mkk = Object.keys((meta.material_marks as Record<string, number> | null | undefined) ?? {}); if (mkk.length && (process.env.DIGEST_MATERIAL_KEYS ?? "on").trim().toLowerCase() !== "off") o.mtk = mkk.slice(0, 30).join(","); /* 2026-12-01 作業員A（D の見つけ）: 考え方の本で引いたカードの id（記録だけ） */ const obc = meta.owner_book_cards; if (Array.isArray(obc) && obc.length) o.obc = obc.slice(0, 5).map((x) => String(x).slice(0, 8)).join(","); /* mk は材料の自己申告の鍵（brain-decision-ledger）＝別の欄 */ /* 2026-11-26 作業員A（#662 統括の受け持ち表の①持つ・記録だけ・既定 on） */ /* 2026-12-29 作業員W1（#2064 F・統括役 12/29 14時台「記録だけなら #2064 の枝で OK」）: お客様の型（meta.human_type_label＝winning_patterns の RAG の当たりの札・2層の時は戦略の層の値で、当たりが無ければ前の戦略から引き継ぐ）。digest に無かった＝次の番の ⓪ が前の番の型を読めなかった。30字まで・記録だけ */ const htl = typeof meta.human_type_label === "string" ? meta.human_type_label.trim() : ""; if (htl && Array.from(htl).length <= 30) o.ht = htl; return o; })()),
    // 2026-11-12 作業員22: 統括の指示書（conductor-brief.conductorBriefDigest・meta.conductor_brief がある番だけ）
    ...((() => { const cb = conductorBriefDigest(meta.conductor_brief); return cb ? { cb } : {}; })()),
    // 2026-11-15 作業員I: 気持ち・状況の表の当たった行と判断（FEELING_CONDUCTOR_TABLE=shadow|on の時だけ）
    ...((() => { const fl = feelingDigest(meta.feeling_conductor as FeelingDecision | undefined); return fl ? { fl } : {}; })()),
    ...((() => { const fa = Array.isArray(meta.feeling_aix_order) ? aixToolDigest(meta.feeling_aix_order as AixToolOrder[]) : null; return fa ? { fa } : {}; })()),
    // 2026-11-13 作業員22: 決めた事が書き手まで届いた数（delivery-check.deliveryDigest・meta.delivery_check がある番だけ）
    ...((() => { const dv = deliveryDigest(meta.delivery_check); return dv ? { dv } : {}; })()),
    ...((() => { const mh = onHandDigest(meta.material_on_hand); return mh ? { mh } : {}; })()),
    // 2026-11-07 作業員5（弱い所 275）: やる事の一覧（済み/全部）と考える力の配分（CONDUCTOR_TODOS=on の時だけ入る）
    ...((() => { const t = meta.conductor_todos as { td?: unknown; tb?: unknown } | null | undefined; return { ...(str(t?.td, 40) ? { td: str(t?.td, 40)! } : {}), ...(str(t?.tb, 30) ? { tb: str(t?.tb, 30)! } : {}) }; })()),
    // 2026-11-05 作業員5（ea2a9405②）: 途中の新しい通で立て直したか（conductor-replan.replanDigest・CONDUCTOR_REPLAN の時だけ入る）
    ...(str(meta.replan_digest, 30) ? { rp: str(meta.replan_digest, 30)! } : {}),
    ...(str(meta.main_point, 30) ? { mp: str(meta.main_point, 30)! } : {}),
    ...(Array.isArray(meta.flow_signals) && (meta.flow_signals as unknown[]).length ? { fs: (meta.flow_signals as unknown[]).map(String).join(",").slice(0, 40) } : {}),
    ...(Array.isArray(meta.material_conflicts) && (meta.material_conflicts as unknown[]).length ? { cf: (meta.material_conflicts as unknown[]).map(String).join(",").slice(0, 20) } : {}),
    // 2026-10-13 棚卸し B-6: LLM が出した current_property（実在ゲートの前）。prop（最終）と比べてゲートで落ちた番を数える
    lp: str((meta.llm_raw as { cp?: unknown } | undefined)?.cp, 40),
    ltc: str((meta.llm_raw as { tc?: unknown } | undefined)?.tc, 20),
    // 2026-10-15 作る人: ブレインの zenryoku_candidate（true/false・出していない番は欄なし）。出口（alt_actions の全力サポート）と比べて数える
    ...(typeof (meta.llm_raw as { zc?: unknown } | undefined)?.zc === "boolean" ? { zc: (meta.llm_raw as { zc: boolean }).zc } : {}),
    ...(str(meta.reply_opener, 20) ? { op: str(meta.reply_opener, 20) } : {}),
    ms: mindsetDigest((meta.customer_mindset as CustomerMindset | null | undefined) ?? null),
    mg: (() => { const g = (meta.customer_mindset as CustomerMindset | null | undefined)?.decideGap; return g ? { p: g.property, pt: g.point, s: g.solve, q: g.quote } : null; })(),
    tc: (() => {
      const c = meta.turn_contract as { asks?: Array<{ route?: string }>; close_only?: boolean } | null | undefined;
      if (!c || !Array.isArray(c.asks)) return null;
      const n = (r: string) => c.asks!.filter((a) => a?.route === r).length;
      const af = (c as { ack_form?: unknown }).ack_form;
      return `${c.asks.length}:r${n("reply")}p${n("promise")}a${n("aix")}n${n("none")}${c.close_only ? ":c" : ""}${af === "wait_line" ? ":w" : af === "receive_only" ? ":o" : ""}`;
    })(),
  };
  // 2026-11-27 作業員A: ピッカーの書き換え（rp）・影の届き（shr）・判断の後の記録（mif・nl）は、上の1つの式に足すと型が大きくなりすぎる（union type too complex）ので後から足す
  Object.assign(d, ((() => { if (str(meta.action, 30) !== "property_check_result") return {}; const b = str((meta.llm_raw as { cpat?: unknown } | undefined)?.cpat, 30); const f = str(meta.check_pattern, 30); return b !== f && (b || f) ? { rp: `${b ?? "-"}→${f ?? "-"}` } : {}; })()));
  Object.assign(d, ((() => { const r = meta.shadow_reach as { parts?: Record<string, unknown>; ms?: number } | undefined; if (!r) return {}; const d = shadowReachDigestOf(r); return d ? { shr: d } : {}; })()));
  Object.assign(d, ((() => { const ar = meta.after_records as { mif?: unknown; nl?: unknown } | undefined; if (!ar) return {}; const mif = str(ar.mif, 12); const nl = Array.isArray(ar.nl) ? (ar.nl as unknown[]).map(String).join("・").slice(0, 24) : null; return { ...(mif ? { mif } : {}), ...(nl ? { nl } : {}) }; })()));
  return d;
}

/** 決断・断り・他決の語（戦略が変わる発言） */
const DECISION_OR_DECLINE_RE = /申し?込|契約|審査|キャンセル|他(?:の|で|社)[^。\n]{0,8}決|決め(?:ます|ました|たい)|ここにします|やめ(?:ます|ておき|とき)|見送|無しで|なしで/;

/** 今回の発言が前回の戦略とずれたか（ずれたら戦略の分析を後ろで起動する） */
export function detectStrategyShift(i: {
  fresh: Record<string, unknown>;
  strategy: BrainStrategy | null | undefined;
  turnText: string;
}): string | null {
  if (nonEmpty(i.fresh.condition_change_type)) return "condition_change";
  if (i.fresh.customer_intent === "decision") return "decision";
  if (DECISION_OR_DECLINE_RE.test(i.turnText)) return "decision_or_decline";
  const fs = i.fresh.checkpoint_stage, ss = i.strategy?.checkpoint_stage;
  if (typeof fs === "string" && fs && typeof ss === "string" && ss && fs !== ss) return "phase_change";
  return null;
}

/**
 * 2026-11-10 作業員8（本番の Claude の二重走りの整理・竹内さん承認）: 戦略の分析を、古くなった番では起動しない。
 *   本番7日: 戦略の分析（整理 brain_strategy／ゼロから brain_full）が3分以内に次の戦略の分析で上書きされた回 35（$2.3）。
 *   多くは「1通目を分析中に2通目が届いた」番＝1通目の分析が古い（stale-snapshot）のに戦略を起動し、2通目を見た分析がもう一度起動する。
 *   この分析が見たお客様の発言（analyzed_msg_ts）より新しいお客様の発言が既にある時は、次の分析（新しい発言を見る）に任せて起動しない。
 *   次の分析は同じ戦略の数（strategy_count）から決めるので、整理かゼロからかの順番は変わらない。
 *   BRAIN_STRATEGY_STALE_DEFER: off（今まで通り・DB を読まない）／shadow（既定・11/10 統括役の了承・見送る番を記録だけ＝起動は今まで通り）／on（見送る）
 */
export function strategyStaleDeferMode(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): "off" | "shadow" | "on" {
  const v = (env.BRAIN_STRATEGY_STALE_DEFER ?? "").trim().toLowerCase();
  return v === "on" ? "on" : v === "off" ? "off" : "shadow";
}
/** この分析が見た発言より新しいお客様の発言があるか（読めない時は false＝今まで通り起動する） */
export function strategyRefreshIsStale(i: { analyzedMsgTs: string | null | undefined; latestCustomerTs: string | null | undefined }): boolean {
  const a = i.analyzedMsgTs ? Date.parse(i.analyzedMsgTs) : NaN;
  const l = i.latestCustomerTs ? Date.parse(i.latestCustomerTs) : NaN;
  if (!Number.isFinite(a) || !Number.isFinite(l)) return false;
  return l > a;
}

/**
 * 起動するかの決め（brain-core が戦略の分析を起動する直前に呼ぶ）。off の時は DB を読まない。
 *   返す skip: true の時だけ起動しない（on かつ古い番）。stale は記録用（shadow でも数える）
 */
export async function decideStrategyStaleDefer(i: {
  mode: "off" | "shadow" | "on";
  kind: "none" | "consolidate" | "scratch";
  analyzedMsgTs: string | null | undefined;
  loadLatestCustomerTs: () => Promise<string | null>;
}): Promise<{ skip: boolean; stale: boolean | null }> {
  if (i.mode === "off" || i.kind === "none") return { skip: false, stale: null };
  let latest: string | null = null;
  try { latest = await i.loadLatestCustomerTs(); } catch { return { skip: false, stale: null }; }
  const stale = strategyRefreshIsStale({ analyzedMsgTs: i.analyzedMsgTs, latestCustomerTs: latest });
  return { skip: i.mode === "on" && stale, stale };
}

/** 戦略の分析をやり直すか。10件・戦略が変わる発言・しばらく間が空いた時。3回に1回はゼロから */
export const STRATEGY_REFRESH_EVERY_CUSTOMER_MSGS = 10;
export const STRATEGY_REFRESH_AFTER_HOURS = 72;
export const STRATEGY_SCRATCH_EVERY = 3;
export function decideStrategyRefresh(i: {
  strategy: BrainStrategy | null | undefined;
  customerMsgsSinceStrategy: number;
  nowMs: number;
  shift: string | null;
}): { kind: "none" | "consolidate" | "scratch"; reason: string | null } {
  if (!i.strategy) return { kind: "none", reason: null };
  const analyzedMs = i.strategy.strategy_analyzed_at ? Date.parse(i.strategy.strategy_analyzed_at) : NaN;
  const hours = Number.isFinite(analyzedMs) ? (i.nowMs - analyzedMs) / 3_600_000 : Infinity;
  const reason = i.shift ? `shift:${i.shift}`
    : i.customerMsgsSinceStrategy >= STRATEGY_REFRESH_EVERY_CUSTOMER_MSGS ? `msgs:${i.customerMsgsSinceStrategy}`
      : hours >= STRATEGY_REFRESH_AFTER_HOURS && i.customerMsgsSinceStrategy >= 1 ? `hours:${Math.round(hours)}`
        : null;
  if (!reason) return { kind: "none", reason: null };
  const next = (i.strategy.strategy_count ?? 1) + 1;
  return { kind: next % STRATEGY_SCRATCH_EVERY === 0 ? "scratch" : "consolidate", reason };
}
