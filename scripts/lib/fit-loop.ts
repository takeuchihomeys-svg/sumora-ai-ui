// scripts/lib/fit-loop.ts — 当てはめの輪（台帳 #1721・P0・KB 52a707ff・f5a47e76・純関数・LLM 0・DB 0・本文は返さない＝決まった札と数だけ）
//
// 2026-12-25 作業員W2（統括役 12/25 10時台・竹内さん「これどこへ向かってるとか、次の一手とかっていうのは、全部竹内の LINE とか見てたら、ちゃんとわかるからさ…
//   何回も当てはめていったら絶対できるようになる…最善の方法、完全に一致できる方法を、それを見つけるまでちゃんとやっていいだけや」）:
//   形（理解の書面 ①）: 番ごとに 流れを渡す→予測（流れの読み・行き先・次の一手の上位3つ・なぜ）→竹内さんの実際の一手とその後の事で数える、を
//   部品を1つずつ足した段（P0 流れだけ → P1 ＋地図の位置 → P2 ＋過去の事例 → P3 ＋AIX の辞書 → P4 ＋手元の材料 → P5 第2の竹内 → P6 本番のブレイン）で
//   同じ番に繰り返す（段は前の段の部品を全部持つ＝足した部品の効きが差で出る）。毎晩同じ番（当てはめる組）で回し、取っておいた組（覚え込みの見張り）は直した後だけ測る。
//   前提（②）: 竹内さん本人の番（端末で書き手が確かな物・申込より前・作り直せる番）。渡すのはその番より前の流れだけ（その番の竹内さんの通そのものは渡さない）。
//     過去の事例はほかのお客様のその番より前の番だけ・行き先の割合はその番の時刻までに窓が閉じた番だけ（#1726 compareRecords と同じ）。申込の書類が出た番は使わない。
//   入れ物（③）: 予測は札と数だけの JSON（文は残さない）。段ごとの差は「番×段」の行で持つ（rows.jsonl）＝段の数が増えても入れ物は同じ。
//   物差し: (a) 次の一手が上位1〜3に入る（道・ボタン・ボタン＋ピッカー・返信の型・意味）(c) 行き先の Brier（turn-outcomes の印・A0 いつも同じ割合／A1 地図の事例と比べる）
//     (d) AIX のボタンとピッカー（ボタンの意味ごと）。(b) 重点・(e) なぜ は正解の作り方が決まるまで「測れない」（統括役 12/25 の答え）＝出すが数えない
//     2026-12-25 W2: (b) の正解＝竹内さんの送信の読み解き（統括役 12/25 10:32）は scripts/lib/fit-focus-gold.ts（--gold-b の時だけ読む・無ければ測れない）
import { AIX_PICKERS, pickerOptionLabel, type PickerDef } from "../../app/lib/aix-pickers";
import { FOCUS_KINDS, FOCUS_LABEL, openPromiseAt, sentAt, stageAt, type Focus, type HistMsg } from "../../app/lib/conductor-focus";
import { aimOfAct } from "./full-record-turns";
import { missTypeCore, type CmpTurn, type EvalRec, type MapLevel, type MissType } from "./rag-map-compare";
import { OUTCOME_LABELS, type OutcomeLabel, type TurnOutcome } from "./turn-outcomes";
// 2026-12-25 作業員W2（統括役 12/25 12時台「地図に版を付けて…版が変わったら表を版ごとに分けて出す」）: 行・晩の表・晩の1行に表の地図の版（mapV）
import { oneMapVersionOf } from "./route-map-version";
import { routeStepAt, routeStepMovesOf } from "../../app/lib/apply-route-map";
import type { FocusStepStats } from "./fit-focus-gold";

export const FIT_LOOP_VERSION = "fit-v1";
export const FIT_SYSTEM_VERSION = "sys-v1";
const H = 3_600_000;

// ─── 段（部品を1つずつ足す・KB 52a707ff ⑥）────────────────────────────────────────
export type FitStep = "P0" | "P1" | "P2" | "P3" | "P4" | "P5" | "P6";
export const FIT_STEPS: ReadonlyArray<{ id: FitStep; name: string; adds: string; ready: boolean }> = [
  { id: "P0", name: "流れだけ", adds: "この番より前の流れ（お客様・竹内さん・従業員の文・押した AIX とピッカー・時刻）", ready: true },
  { id: "P1", name: "＋地図の位置", adds: "駅・分かれ道・場面・お客様の合図・地図が勧める次の AIX（その番の時点の地図）", ready: true },
  { id: "P2", name: "＋過去の事例", adds: "同じ地図の位置のほかのお客様の竹内さんの番（#1726 の A1）の一手の割合とその後の割合", ready: true },
  { id: "P3", name: "＋AIX の辞書", adds: "ボタンごとの主のピッカーの選びの意味と使う時（画面の選択肢・aix-pickers）", ready: true },
  { id: "P4", name: "＋手元の材料", adds: "その時点の進み・送った物・押した AIX の回数・開いている約束・この会話の竹内さんのこれまでの一手・間", ready: true },
  { id: "P5", name: "＋第2の竹内の考え", adds: "第2の竹内の考えの id（W1 #1667・まだ無い）", ready: false },
  { id: "P6", name: "＋本番のブレインの一手", adds: "その番のブレインの判断（line_watch_turns・まだ読まない）", ready: false },
];
const STEP_ORDER: Record<FitStep, number> = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5, P6: 6 };
/** 今夜の1回目の段（統括役 12/25 10時台「1晩目は P0・P1・P2・P4 くらい」） */
export const DEFAULT_NIGHT_STEPS: readonly FitStep[] = ["P0", "P1", "P2", "P4"];
/** 段の名簿を読む（知らない段・まだ作っていない段は断る・並びは段の順に） */
export function parseSteps(raw: string | null | undefined): { steps: FitStep[]; bad: string[] } {
  const xs = String(raw ?? "").split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const bad = xs.filter((x) => !FIT_STEPS.some((s) => s.id === x && s.ready));
  const steps = [...new Set(xs.filter((x) => !bad.includes(x)) as FitStep[])].sort((a, b) => STEP_ORDER[a] - STEP_ORDER[b]);
  return { steps, bad };
}
/** その段の部品（流れの後に付ける塊）＝回す段のうちその段まで（P0 は流れだけ＝塊なし） */
export function blocksOfStep(step: FitStep, runSteps: ReadonlyArray<FitStep>): FitStep[] {
  return runSteps.filter((s) => s !== "P0" && STEP_ORDER[s] <= STEP_ORDER[step]).slice().sort((a, b) => STEP_ORDER[a] - STEP_ORDER[b]);
}

// ─── 組（当てはめる組／取っておいた組・会話で分ける）──────────────────────────────────
/** FNV-1a（32bit）。組の分けを毎晩同じにする */
export function convHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export const HOLD_MOD = 5;
/** 会話の組（5つに1つを取っておく＝直した後だけ測る・覚え込みの見張り） */
export const groupOfConv = (conv: string): "fit" | "hold" => (convHash(`${FIT_LOOP_VERSION}|${conv}`) % HOLD_MOD === 0 ? "hold" : "fit");
export type FitTurnIn = CmpTurn & { stationName?: string | null; branchName?: string | null; mapNext?: string[] | null; handInvite?: string | null; status?: string | null; quietH?: number | null; silentH?: number | null };
export const turnKeyOf = (t: { conv: string; at: string }) => `${t.conv}|${t.at}`;
/** 当てはめに使える番（書き手が端末で確か・申込より前・AIX の種類が分かる・作り直せる） */
export function eligibleForFit(t: FitTurnIn): boolean {
  return t.scope === "in" && t.writerSrc === "device" && !!t.act && t.act !== "aix:unknown" && /^作り直せる/.test(String(t.status ?? ""));
}
export type FitSetEntry = { conv: string; n: number; at: string };
/**
 * 組の番を選ぶ（純関数）: 使える番のうち、比べの行（EvalRec＝過去の事例と行き先の割合がある）がある番だけ。会話を hash の順に並べ、
 * 1会話から perConvMax 番まで（多い会話は間を空けて選ぶ・古い順）を maxTurns まで。同じ会話の番は続けて回す（流れの頭が同じ＝キャッシュに当たる）
 */
export function fitSetOf(turns: ReadonlyArray<FitTurnIn>, recKeys: ReadonlySet<string>, o: { group: "fit" | "hold"; maxTurns: number; perConvMax: number }): FitSetEntry[] {
  const by = new Map<string, FitTurnIn[]>();
  for (const t of turns) {
    if (!eligibleForFit(t) || !recKeys.has(turnKeyOf(t)) || groupOfConv(t.conv) !== o.group) continue;
    if (!by.has(t.conv)) by.set(t.conv, []);
    by.get(t.conv)!.push(t);
  }
  const convs = [...by.keys()].sort((a, b) => convHash(`order|${a}`) - convHash(`order|${b}`) || (a < b ? -1 : 1));
  const out: FitSetEntry[] = [];
  for (const c of convs) {
    if (out.length >= o.maxTurns) break;
    const xs = by.get(c)!.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const k = Math.min(o.perConvMax, xs.length, o.maxTurns - out.length);
    const pick = k >= xs.length ? xs : Array.from({ length: k }, (_, i) => xs[k === 1 ? 0 : Math.round((i * (xs.length - 1)) / (k - 1))]);
    for (const t of [...new Set(pick)]) out.push({ conv: t.conv, n: Number(t.n ?? 0), at: t.at });
  }
  return out;
}

// ─── 言葉（答えの札）────────────────────────────────────────────────────────────
/** 返信の型（scripts/lib/guide-measure.closeKindOf と同じ並び＝上から先に当たる物） */
export const REPLY_KINDS = ["invite_apply", "invite_viewing", "invite_estimate", "ask_schedule", "promise", "ask", "wait", "answer"] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
export const REPLY_KIND_NOTE: Readonly<Record<ReplyKind, string>> = {
  invite_apply: "申込に誘う（お申込み頂ければお部屋を押さえられます 等）",
  invite_viewing: "内覧に誘う（ご内覧・ご案内させて頂きます 等）",
  invite_estimate: "御見積書を作る・送ると言う",
  ask_schedule: "日にち・時間を聞く（ご都合のよろしい日・何時頃）",
  promise: "確かめる・探す・送ると約束する（確認させて頂きます・ピックアップ・お調べ・確認でき次第）",
  ask: "条件などを聞く（？で聞く）",
  wait: "待つ・考えてもらう（ご検討・お気軽に・お待ちしております）",
  answer: "聞かれた事に答える・受け止めるだけ",
};
export const STATIONS: ReadonlyArray<[string, string]> = [
  ["inquiry", "問い合わせ"], ["hearing", "条件ヒアリング"], ["pickup", "物件ピックアップ"], ["proposing", "物件の提案（反応待ち）"], ["interested", "気に入った物件あり"],
  ["estimate", "見積"], ["viewing_arrange", "内覧調整"], ["viewing_scheduled", "内覧予定"], ["viewed", "内覧後"], ["apply_prep", "申込準備"],
];
export const TARGETS = ["property", "cost", "viewing", "apply", "conditions", "screening", "move_in", "thanks", "other"] as const;
export const TARGET_NOTE: Readonly<Record<(typeof TARGETS)[number], string>> = { property: "物件", cost: "費用", viewing: "内覧", apply: "申込", conditions: "条件", screening: "審査", move_in: "入居の時期", thanks: "お礼・了承", other: "その他" };
export const INTENTS = ["question", "request", "agree", "hesitate", "decline", "report", "chat"] as const;
export const INTENT_NOTE: Readonly<Record<(typeof INTENTS)[number], string>> = { question: "聞きたい", request: "頼みたい", agree: "了承・前向きな返事", hesitate: "迷い・保留", decline: "断り・見送り", report: "知らせ（自分の事情など）", chat: "あいさつ・雑談" };
export const FEELINGS = ["positive", "neutral", "anxious", "hesitant", "cold"] as const;
export const FEELING_NOTE: Readonly<Record<(typeof FEELINGS)[number], string>> = { positive: "前向き", neutral: "ふつう", anxious: "不安", hesitant: "迷い", cold: "冷めている" };
export const DEST_MAINS = ["viewing", "apply", "stop", "continue"] as const;
export const WHY_TAGS = ["customer_asked", "keep_promise", "staff_only_info", "material_on_hand", "next_step", "close_now", "wait_timing", "relation", "ease_worry", "need_conditions"] as const;
export const WHY_NOTE: Readonly<Record<(typeof WHY_TAGS)[number], string>> = {
  customer_asked: "聞かれた事に答える", keep_promise: "約束を果たす", staff_only_info: "スタッフだけが知る情報を送る（AIX）", material_on_hand: "手元に材料がある",
  next_step: "地図の次の段へ進める", close_now: "今決めに行く", wait_timing: "今は待つ", relation: "関係をつなぐ", ease_worry: "不安を消す", need_conditions: "条件が足りないので聞く",
};
export const SCENE_NOTE: Readonly<Record<string, string>> = { ack: "お礼・了承", conditions: "条件", property_share: "物件の共有", question: "質問", cost: "費用", viewing: "内覧", apply: "申込", considering: "検討中" };
const LEVEL_NOTE: Readonly<Record<MapLevel | "G", string>> = { L3: "駅＋分かれ道＋場面＋合図", L2: "駅＋分かれ道＋場面", L1: "駅＋場面", L0: "駅", G: "全体" };
const LABEL_NOTE: Readonly<Record<OutcomeLabel, string>> = { reply24: "24時間の内にお客様の返事", viewing14: "14日の内に内覧", apply30: "30日の内に申込", stop7: "7日返事なし" };

/** ボタンの主のピッカー（画面の一つ目の選び） */
export const mainPickerOf = (aixType: string): PickerDef | null => AIX_PICKERS[aixType]?.pickers?.[0] ?? null;
export const AIX_KEYS: readonly string[] = Object.keys(AIX_PICKERS);
/** 主のピッカーで答えに使える値（選ぶ物は値・はい/いいえは true/false・数や文字は使わない＝null） */
export function pickerValuesOf(aixType: string): string[] | null {
  const p = mainPickerOf(aixType);
  if (!p) return null;
  if (p.kind === "choice" || p.kind === "multi") return (p.options ?? []).map((o) => o.value);
  if (p.kind === "bool") return ["true", "false"];
  return null;
}
/** 記録の行（aix_usage_logs）から主のピッカーの値（列の物は列・ほかは picker_choices の鍵）。空は null */
export function pickerValueOf(aixType: string, row: Record<string, unknown> | null | undefined): string | null {
  const p = mainPickerOf(aixType);
  if (!p || !row) return null;
  const pc = row.picker_choices && typeof row.picker_choices === "object" ? (row.picker_choices as Record<string, unknown>) : {};
  const v = p.column ? row[p.column] ?? pc[p.key] : row[p.key] ?? pc[p.key];
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v)) return v.length ? v.map(String).join("+") : null;
  const s = String(v).trim();
  return s ? s : null;
}
export const buttonLabelOf = (aixType: string | null | undefined): string => (aixType ? AIX_PICKERS[aixType]?.button ?? aixType : "種類不明");
/** 一手の短い名（塊の中の割合の表示） */
export function actLabelOf(act: string): string {
  if (act.startsWith("aix:")) return `AIX ${buttonLabelOf(act.slice(4))}`;
  const k = act.slice(6) as ReplyKind;
  return `返信 ${REPLY_KIND_NOTE[k] ? REPLY_KIND_NOTE[k].split("（")[0] : k}`;
}

// ─── 流れ（この番より前・伏せた文）────────────────────────────────────────────────
export type FlowWho = "customer" | "takeuchi" | "staff" | "ours";
export type FlowItem = { at: string; who: FlowWho; text: string; aix?: { type: string | null; picker: string | null; key: string } | null };
const WHO_LABEL: Readonly<Record<FlowWho, string>> = { customer: "お客様", takeuchi: "竹内", staff: "従業員", ours: "こちら" };
const WD = ["日", "月", "火", "水", "木", "金", "土"];
/** JST の「月/日(曜) 時:分」（絶対の時刻＝番が進んでも前の行の字が変わらない＝キャッシュの頭が同じ） */
export function jstStamp(ms: number): string {
  const d = new Date(ms + 9 * H);
  const p2 = (x: number) => String(x).padStart(2, "0");
  return `${p2(d.getUTCMonth() + 1)}/${p2(d.getUTCDate())}(${WD[d.getUTCDay()]}) ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}
export const cleanFlowText = (t: string): string => String(t ?? "").replace(/\s*\n+\s*/g, " / ").replace(/[ \t　]+/g, " ").trim();
export const FLOW_LIMITS = { maxLines: 80, maxChars: 7000, perItem: 260 } as const;
/** 1通ずつの行（同じ押しの AIX の続きの通は1行に・空の通は飛ばす） */
export function flowLinesOf(items: ReadonlyArray<FlowItem>, perItem: number = FLOW_LIMITS.perItem): string[] {
  const out: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const stamp = jstStamp(Date.parse(it.at));
    if (it.aix) {
      let k = 1;
      while (i + k < items.length && items[i + k].aix && items[i + k].aix!.key === it.aix.key) k++;
      const pl = it.aix.type && it.aix.picker ? pickerLabelOf(it.aix.type, it.aix.picker) : null;
      out.push(`[${stamp} AIX] ${buttonLabelOf(it.aix.type)}${pl ? `（${pl}）` : ""}${k > 1 ? ` ×${k}通` : ""}`);
      i += k - 1;
      continue;
    }
    const tx = cleanFlowText(it.text);
    if (!tx) continue;
    const cut = [...tx];
    out.push(`[${stamp} ${WHO_LABEL[it.who]}] ${cut.length > perItem ? `${cut.slice(0, perItem).join("")}…` : tx}`);
  }
  return out;
}
/** 主のピッカーの値の画面の名（無ければ値のまま） */
export function pickerLabelOf(aixType: string, value: string): string {
  const p = mainPickerOf(aixType);
  if (!p) return value;
  if (p.kind === "bool") return `${p.label}: ${value === "true" ? "はい" : "いいえ"}`;
  return pickerOptionLabel(aixType, p.key, value) ?? value;
}
/** 流れの文（新しい方から maxLines・maxChars まで・切った数は頭に1行） */
export function flowTextOf(items: ReadonlyArray<FlowItem>, o: { maxLines?: number; maxChars?: number; perItem?: number } = {}): { text: string; shown: number; omitted: number; chars: number } {
  const maxLines = o.maxLines ?? FLOW_LIMITS.maxLines, maxChars = o.maxChars ?? FLOW_LIMITS.maxChars;
  const lines = flowLinesOf(items, o.perItem ?? FLOW_LIMITS.perItem);
  const kept: string[] = [];
  let chars = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (kept.length >= maxLines || chars + lines[i].length + 1 > maxChars) break;
    kept.unshift(lines[i]);
    chars += lines[i].length + 1;
  }
  const omitted = lines.length - kept.length;
  const text = `【流れ（この番より前・古い順・伏せ字）】\n${omitted ? `（これより前に ${omitted}行・略）\n` : ""}${kept.length ? kept.join("\n") : "（まだやり取りなし）"}`;
  return { text, shown: kept.length, omitted, chars: text.length };
}
/** 今の行（番の時刻・お客様の最後の通からの時間・追客の番はこちらの前の通からの時間） */
export function nowLineOf(items: ReadonlyArray<FlowItem>, nowMs: number): string {
  const lastCust = [...items].reverse().find((x) => x.who === "customer");
  const last = items[items.length - 1];
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const parts = [`【今】${jstStamp(nowMs)}`];
  if (lastCust) parts.push(`お客様の最後の通から ${r1((nowMs - Date.parse(lastCust.at)) / H)}時間`);
  else parts.push("お客様の通はまだ無い");
  if (last && last.who !== "customer") parts.push(`こちらの最後の通から ${r1((nowMs - Date.parse(last.at)) / H)}時間（その後お客様の返事なし）`);
  return parts.join("・");
}

// ─── 段の塊（流れの後ろに足す・同じ番の段は前の段の文の続き＝キャッシュの頭が同じ）──────────────
export function mapBlockOf(t: Pick<FitTurnIn, "station" | "stationName" | "branch" | "branchName" | "scene" | "signal" | "mapNext">): string {
  const sig = (t.signal ?? []).filter((s) => s && s !== "その他");
  const nx = (t.mapNext ?? []).filter(Boolean);
  // 2026-12-29 作業員W2（#2055・統括役 12/29 12時台「当てはめの P1 の塊は、その正本を読むようにする」）: 次の一手は地図の正本（apply-route-map の
  //   routeStepAt → routeStepMovesOf・判断書の地図の声と同じ読み）。表の駅・分かれ道・mapNext が正本と同じ2段の一手だけ「先に返信で約束 → 揃ってから AIX」を書く。
  //   ほかの一手（2段でない・正本と違う古い表）は今までの1行のまま＝1字も変わらない
  const mv = routeStepMovesOf(routeStepAt({ node: t.station, branch: t.branch, aix: nx }));
  const aixText = (ks: readonly string[]) => ks.map((x) => `${buttonLabelOf(x)}（${x}）`).join("・");
  const direct = (mv?.now ?? []).filter((m) => m.startsWith("aix:")).map((m) => m.slice(4));
  const nextLine = mv?.two
    ? `地図が勧める次の手（2段・先に返信）: まず返信で約束する（返信の型 promise）→ 物・結果が手元に揃ってから AIX ${aixText(mv.later.map((m) => m.slice(4)))}で約束を果たす${direct.length ? `／この番にそのまま送れる AIX: ${aixText(direct)}` : ""}`
    : `地図が勧める次の AIX: ${nx.length ? aixText(nx) : "なし"}`;
  return [
    "【P1 地図の今の位置（この番の時点の申込までの地図）】",
    `駅: ${t.stationName ?? t.station ?? "不明"}／分かれ道: ${t.branchName ?? t.branch ?? "なし"}／場面: ${t.scene ? SCENE_NOTE[t.scene] ?? t.scene : "不明"}／お客様の合図: ${sig.length ? sig.join("・") : "なし"}`,
    nextLine,
  ].join("\n");
}
export function casesBlockOf(cases: EvalRec["cases"] | null | undefined, predA1: Partial<Record<OutcomeLabel, number>> | null | undefined): string {
  const pc = (x: number) => `${Math.round(x * 100)}%`;
  const c = cases ?? { level: "G" as const, n: 0, top: [] };
  const rates = OUTCOME_LABELS.filter((l) => typeof predA1?.[l] === "number").map((l) => `${LABEL_NOTE[l]} ${pc(predA1![l]!)}`);
  return [
    `【P2 同じ地図の位置の過去の事例（ほかのお客様・この番より前の竹内さんの番 ${c.n}番・揃えた段 ${LEVEL_NOTE[c.level]}）】`,
    `竹内さんの一手: ${c.top.length ? c.top.map((x) => `${actLabelOf(x.act)} ${pc(x.share)}`).join("・") : "事例なし"}`,
    `その後: ${rates.length ? rates.join("・") : "割合を出せる事例が足りない"}`,
  ].join("\n");
}
let dictCache: string | null = null;
/** P3 AIX の辞書（ボタンごとの主のピッカーの選びの意味と使う時・画面の選択肢の正本 aix-pickers から） */
export function dictBlockOf(): string {
  if (dictCache) return dictCache;
  const lines = ["【P3 AIX の辞書（ボタンの主のピッカーの選びの意味と使う時）】"];
  for (const k of AIX_KEYS) {
    const s = AIX_PICKERS[k];
    const p = mainPickerOf(k);
    lines.push(`■ ${k} ${s.button}${p ? `（ピッカー ${p.key}: ${p.label}）` : ""}`);
    if (p?.kind === "bool") lines.push(`  true／false: ${p.label}`);
    for (const o of p?.options ?? []) lines.push(`  ${o.value} ${o.label}: ${cleanFlowText(o.when)}`);
  }
  dictCache = lines.join("\n");
  return dictCache;
}
const PROMISE_KIND: ReadonlyArray<[RegExp, string]> = [[/見積|作成/, "見積の約束"], [/ピックアップ|お送り|探/, "物件を送る・探す約束"], [/確認|お調べ|交渉/, "確かめる約束"], [/ご連絡|調整/, "連絡・調整の約束"]];
/** P4 手元の材料（その時点の会話と AIX の記録から・決まった計算だけ） */
export function materialsBlockOf(items: ReadonlyArray<FlowItem>, hist: ReadonlyArray<HistMsg>, nowMs: number, prevActs: ReadonlyArray<string>): string {
  const pressed = new Map<string, { n: number; lastMs: number; picker: string | null; type: string | null }>();
  const seen = new Set<string>();
  for (const it of items) {
    if (!it.aix || seen.has(it.aix.key)) continue;
    seen.add(it.aix.key);
    const k = it.aix.type ?? "種類不明";
    const v = pressed.get(k) ?? { n: 0, lastMs: 0, picker: null, type: it.aix.type };
    v.n++; v.lastMs = Math.max(v.lastMs, Date.parse(it.at)); v.picker = it.aix.picker ?? v.picker;
    pressed.set(k, v);
  }
  const ago = (ms: number) => { const h = (nowMs - ms) / H; return h < 48 ? `${Math.max(0, Math.round(h))}時間前` : `${Math.round(h / 24)}日前`; };
  const pr = [...pressed.values()].sort((a, b) => b.lastMs - a.lastMs).map((v) => `${buttonLabelOf(v.type)}${v.type && v.picker ? `（最後 ${pickerLabelOf(v.type, v.picker)}）` : ""} ${v.n}回（最後 ${ago(v.lastMs)}）`);
  const op = openPromiseAt(hist);
  const opKind = op ? PROMISE_KIND.find(([re]) => re.test(op))?.[1] ?? "約束" : null;
  const staffN = items.filter((x) => x.who === "staff").length;
  return [
    "【P4 手元の材料（この番の時点・会話と AIX の記録から）】",
    `進み: ${stageAt(hist)}／送った物: ${sentAt(hist, nowMs)}`,
    `押した AIX: ${pr.length ? pr.join("・") : "まだ無い"}`,
    `開いている約束: ${opKind ? `あり（${opKind}）` : "なし"}`,
    `この会話の竹内さんのこれまでの一手（古い順）: ${prevActs.length ? prevActs.slice(-8).map(actLabelOf).join(" → ") : "この番が最初"}／従業員の通 ${staffN}通`,
  ].join("\n");
}
/** 番の段の文（流れ＋今＋その段までの塊・段が進むと前の段の文の続きになる） */
export function userMessageOf(parts: { flow: string; now: string; blocks: Partial<Record<FitStep, string>> }, step: FitStep, runSteps: ReadonlyArray<FitStep>): string {
  const bs = blocksOfStep(step, runSteps).map((s) => parts.blocks[s]).filter((x): x is string => !!x);
  return [parts.flow, parts.now, ...bs].join("\n\n");
}

// ─── 指示文（全部の番・全部の段で同じ＝キャッシュ）────────────────────────────────────
let sysCache: string | null = null;
export function systemPromptOf(): string {
  if (sysCache) return sysCache;
  const btn = AIX_KEYS.map((k) => {
    const p = mainPickerOf(k);
    const vs = pickerValuesOf(k);
    return `- ${k}: ${AIX_PICKERS[k].button}${p && vs ? `／ピッカー ${p.key} = ${p.kind === "bool" ? "true・false" : (p.options ?? []).map((o) => `${o.value}（${o.label}）`).join("・")}` : "／ピッカーなし（picker は null）"}`;
  });
  sysCache = [
    `あなたは大阪の賃貸仲介の店長・竹内さんの「次の一手」を当てる係です（${FIT_SYSTEM_VERSION}）。LINE の会話の流れ（この番より前だけ）を読み、竹内さんがこの番で何をするか・お客様がこの後どこへ向かうかを予測します。`,
    "",
    "【竹内さんの一手の道は2つ】",
    "・reply（返信）: 会話・資料・会社の事実だけで書ける番に、手で文を書いて送る。",
    "・aix（AIX）: スタッフだけが知る情報（管理会社に確認して分かった事・募集状況・交渉の結果・撮影した写真・見積の金額・内覧の日程の確定）や決まった案内を、画面のボタンで送る。ボタンを押す時は主のピッカー（画面の選択肢）を1つ選ぶ。",
    "同じ番に返信と AIX の両方を送る事もある（その時は先に送った方が1つ目の手）。",
    "",
    "【AIX のボタン（鍵: 画面の名前／主のピッカーの値）】",
    ...btn,
    "",
    "【返信の型 kind（上から先に当たる物を1つ）】",
    ...REPLY_KINDS.map((k) => `- ${k}: ${REPLY_KIND_NOTE[k]}`),
    "",
    "【読む事 now】",
    `station（今どこ・申込までの地図の駅）: ${STATIONS.map(([k, v]) => `${k}=${v}`).join("／")}`,
    `target（お客様の今の話の対象）: ${TARGETS.map((k) => `${k}=${TARGET_NOTE[k]}`).join("／")}`,
    `intent（お客様の意図）: ${INTENTS.map((k) => `${k}=${INTENT_NOTE[k]}`).join("／")}`,
    `feeling（お客様の気持ち）: ${FEELINGS.map((k) => `${k}=${FEELING_NOTE[k]}`).join("／")}`,
    "open_promise（こちらがまだ果たしていない約束があるか）: true／false",
    "",
    "【行き先 dest】この番の後の確からしさ（0〜1）: reply24＝24時間の内にお客様が返事をする／viewing14＝14日の内に内覧する／apply30＝30日の内に申込む／stop7＝7日の内にお客様の返事が無い。main＝一番の行き先（viewing／apply／stop／continue）・days＝main までの日数の見込み（分からなければ null）",
    "【次の一手 moves】確からしい順に3つ（同じ手を2回書かない）。path＝reply か aix。aix なら button（上の鍵）と picker（主のピッカーの値・分からなければ null）・reply なら kind（返信の型）。p＝確からしさ（3つの合計は1以下）",
    `【重点 focus】${FOCUS_KINDS.map((k) => `${k}=${FOCUS_LABEL[k]}`).join("／")}`,
    `【なぜ why（札を1〜3つ）】${WHY_TAGS.map((k) => `${k}=${WHY_NOTE[k]}`).join("／")}`,
    "",
    "【流れの見方】[月/日(曜) 時:分 お客様] はお客様・竹内 は竹内さん・従業員 はほかのスタッフ・こちら は書き手の分からないスタッフ・AIX はボタンで送った物（括弧はピッカー）。〔URL〕〔電話〕お客様 などは伏せ字。この番の竹内さんの一手そのものは流れに無い（それを当てる）。【P1】〜【P4】の塊がある時はそれも読む。",
    "",
    "【出力】次の形の JSON を1つだけ。説明の文・お客様の文の写しは書かない（値は上の札と数だけ）。",
    '{"now":{"station":"proposing","target":"cost","intent":"question","feeling":"neutral","open_promise":false},"dest":{"reply24":0.8,"viewing14":0.2,"apply30":0.1,"stop7":0.1,"main":"continue","days":null},"moves":[{"path":"aix","button":"estimate_sheet","picker":"single","kind":null,"p":0.5},{"path":"reply","button":null,"picker":null,"kind":"promise","p":0.3},{"path":"reply","button":null,"picker":null,"kind":"answer","p":0.1}],"focus":"promise_keep","why":["customer_asked","material_on_hand"]}',
  ].join("\n");
  return sysCache;
}

// ─── 答えの読み（札と数だけを残す＝文は残さない）──────────────────────────────────────
export type FitMove = { path: "reply" | "aix"; button: string | null; picker: string | null; kind: ReplyKind | null; p: number | null; act: string };
export type FitAnswer = {
  moves: FitMove[];
  dest: Partial<Record<OutcomeLabel, number>> & { main?: (typeof DEST_MAINS)[number] | null; days?: number | null };
  now: { station: string | null; target: string | null; intent: string | null; feeling: string | null; open_promise: boolean | null };
  focus: Focus | null; why: string[]; errors: string[];
};
const inList = <T extends string>(xs: readonly T[], v: unknown): T | null => (typeof v === "string" && (xs as readonly string[]).includes(v.trim()) ? (v.trim() as T) : null);
const prob = (v: unknown): number | null => { const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : null; };
/** 答えの JSON を読む（コードの囲い・前後の文は外す）。読めなければ null。札に無い値は落として errors に数える */
export function parseFitAnswer(raw: string | null | undefined): FitAnswer | null {
  const s = String(raw ?? "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(s.slice(a, b + 1)) as Record<string, unknown>; } catch { return null; }
  if (!j || typeof j !== "object") return null;
  const errors: string[] = [];
  const moves: FitMove[] = [];
  for (const m of Array.isArray(j.moves) ? (j.moves as unknown[]) : []) {
    if (moves.length >= 3) break;
    const o = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
    const path = inList(["reply", "aix"] as const, o.path);
    if (path === "aix") {
      const button = inList(AIX_KEYS as readonly string[], o.button);
      if (!button) { errors.push("button"); continue; }
      const vs = pickerValuesOf(button);
      const pv = o.picker === null || o.picker === undefined ? null : typeof o.picker === "boolean" ? (o.picker ? "true" : "false") : String(o.picker).trim();
      const picker = pv && vs && vs.includes(pv) ? pv : null;
      if (pv && !picker) errors.push("picker");
      const act = `aix:${button}`;
      if (moves.some((x) => x.act === act && x.picker === picker)) continue;
      moves.push({ path, button, picker, kind: null, p: prob(o.p), act });
    } else if (path === "reply") {
      const kind = inList(REPLY_KINDS, o.kind);
      if (!kind) { errors.push("kind"); continue; }
      const act = `reply:${kind}`;
      if (moves.some((x) => x.act === act)) continue;
      moves.push({ path, button: null, picker: null, kind, p: prob(o.p), act });
    } else errors.push("path");
  }
  const d = (j.dest && typeof j.dest === "object" ? j.dest : {}) as Record<string, unknown>;
  const dest: FitAnswer["dest"] = {};
  for (const l of OUTCOME_LABELS) { const p = prob(d[l]); if (p !== null) dest[l] = p; else errors.push(`dest.${l}`); }
  dest.main = inList(DEST_MAINS, d.main);
  const dd = typeof d.days === "number" ? d.days : typeof d.days === "string" && d.days.trim() ? Number(d.days) : NaN;
  dest.days = Number.isFinite(dd) && dd >= 0 && dd <= 365 ? Math.round(dd) : null;
  const n = (j.now && typeof j.now === "object" ? j.now : {}) as Record<string, unknown>;
  const now: FitAnswer["now"] = {
    station: inList(STATIONS.map(([k]) => k), n.station), target: inList(TARGETS, n.target), intent: inList(INTENTS, n.intent), feeling: inList(FEELINGS, n.feeling),
    open_promise: typeof n.open_promise === "boolean" ? n.open_promise : null,
  };
  const why = (Array.isArray(j.why) ? (j.why as unknown[]) : []).map((x) => inList(WHY_TAGS, x)).filter((x): x is (typeof WHY_TAGS)[number] => !!x).slice(0, 3);
  if (!moves.length) errors.push("moves");
  return { moves, dest, now, focus: inList(FOCUS_KINDS, j.focus), why: [...new Set(why)], errors };
}

// ─── 数える（f5a47e76 (a)(c)(d)）───────────────────────────────────────────────
export const FIT_GRAINS = ["path", "button", "button_picker", "kind", "meaning"] as const;
export type FitGrain = (typeof FIT_GRAINS)[number];
export const FIT_GRAIN_NOTE: Readonly<Record<FitGrain, string>> = { path: "道（返信か AIX）", button: "ボタン", button_picker: "ボタン＋ピッカー", kind: "返信の型と AIX の鍵", meaning: "意味（めがけた所）" };
/** 粒の値。ボタン＋ピッカーは AIX の正解のピッカーが空なら null（数えない） */
export function fitGrainValue(g: FitGrain, act: string, picker: string | null): string | null {
  const isAix = act.startsWith("aix:");
  switch (g) {
    case "path": return isAix ? "aix" : "reply";
    case "button": return isAix ? act : "reply";
    case "button_picker": return isAix ? (picker ? `${act}|${picker}` : null) : "reply";
    case "kind": return act;
    case "meaning": return aimOfAct(act)[0] ?? act;
  }
}
export type FitTruth = { act: string; picker: string | null; aim: string[]; near: { next: string[]; prev: string[] }; y: TurnOutcome; base: { A0: Partial<Record<OutcomeLabel, number>>; A1: Partial<Record<OutcomeLabel, number>> }; station: string | null; scene: string | null };
export type FitScore = { rank: Record<FitGrain, number | null | "na">; miss: MissType | null; brier: Partial<Record<OutcomeLabel, { p: number; y: 0 | 1; a0: number | null; a1: number | null }>>; stationAgree: boolean | null };
export function scoreFit(ans: FitAnswer, truth: FitTruth): FitScore {
  const rank = {} as FitScore["rank"];
  for (const g of FIT_GRAINS) {
    const tv = fitGrainValue(g, truth.act, truth.picker);
    if (tv === null) { rank[g] = "na"; continue; }
    const vs: string[] = [];
    for (const m of ans.moves) { const v = fitGrainValue(g, m.act, m.picker); if (v !== null && !vs.includes(v)) vs.push(v); }
    const i = vs.slice(0, 3).indexOf(tv);
    rank[g] = i >= 0 ? i + 1 : null;
  }
  const brier: FitScore["brier"] = {};
  for (const l of OUTCOME_LABELS) {
    const y = truth.y[l];
    const p = ans.dest[l];
    if (y === null || typeof p !== "number") continue;
    brier[l] = { p, y: y ? 1 : 0, a0: typeof truth.base.A0[l] === "number" ? truth.base.A0[l]! : null, a1: typeof truth.base.A1[l] === "number" ? truth.base.A1[l]! : null };
  }
  return { rank, miss: missTypeCore(ans.moves[0]?.act, truth.act, truth.aim, truth.near), brier, stationAgree: ans.now.station && truth.station ? ans.now.station === truth.station : null };
}

// ─── 行と表 ───────────────────────────────────────────────────────────────────
export type FitUsage = { in: number; cached: number; out: number; reasoning: number };
export type FitRow = {
  v: string; sys: string; night: string; group: "fit" | "hold"; conv: string; n: number; at: string; step: FitStep; blocks: FitStep[]; model: string;
  ok: boolean; err: string | null; ms: number; usage: FitUsage; usd: number;
  ans: FitAnswer | null;
  truth: { act: string; picker: string | null; aim: string[]; scene: string | null; station: string | null };
  score: FitScore | null;
  /** 表の地図の版（scripts/lib/route-map-version・地図の塊と駅の正解はこの版の表から）。欄の無い古い行は null 扱い */
  mapV?: string | null;
  /** 2026-12-29 作業員W2（#2055）: 回した時のコードの一手の返信の手と2段の指紋（route-map-version の currentMapStepVersion・P1 の塊の2段の書き方はこれで決まる）。欄の無い古い行は2段を書く前 */
  mapS?: string | null;
};
const pct1 = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const r4 = (x: number) => Math.round(x * 10000) / 10000;
export type StepStats = {
  n: number; parseFail: number;
  hit: Record<FitGrain, { n: number; at: [number | null, number | null, number | null] }>;
  brier: Partial<Record<OutcomeLabel, { n: number; model: number; a0: number | null; a1: number | null; skillA0: number | null; skillA1: number | null }>>;
  miss: Array<{ type: MissType; n: number; pct: number | null }>;
  byButton: Array<{ meaning: string; n: number; button1: number | null; pickerGivenButton: number | null; pickerN: number }>;
  station0: { n: number; agree: number | null };
  usd: number;
};
export function stepStatsOf(rows: ReadonlyArray<FitRow>): StepStats {
  const ok = rows.filter((r) => r.ok && r.score);
  const hit = {} as StepStats["hit"];
  for (const g of FIT_GRAINS) {
    const xs = ok.filter((r) => r.score!.rank[g] !== "na");
    const at = [1, 2, 3].map((k) => pct1(xs.filter((r) => { const v = r.score!.rank[g]; return typeof v === "number" && v <= k; }).length, xs.length)) as [number | null, number | null, number | null];
    hit[g] = { n: xs.length, at };
  }
  const brier: StepStats["brier"] = {};
  for (const l of OUTCOME_LABELS) {
    const xs = ok.map((r) => r.score!.brier[l]).filter((x): x is NonNullable<typeof x> => !!x);
    if (!xs.length) continue;
    const b = (f: (x: (typeof xs)[number]) => number | null) => { const v = xs.map(f); return v.every((x) => x !== null) ? v.reduce((s, x, i) => s + (x! - xs[i].y) ** 2, 0) / xs.length : null; };
    const m = b((x) => x.p)!, a0 = b((x) => x.a0), a1 = b((x) => x.a1);
    brier[l] = { n: xs.length, model: r4(m), a0: a0 === null ? null : r4(a0), a1: a1 === null ? null : r4(a1), skillA0: a0 ? Math.round((1 - m / a0) * 1000) / 10 : null, skillA1: a1 ? Math.round((1 - m / a1) * 1000) / 10 : null };
  }
  const mc = new Map<MissType, number>();
  for (const r of ok) if (r.score!.miss) mc.set(r.score!.miss, (mc.get(r.score!.miss) ?? 0) + 1);
  const missN = [...mc.values()].reduce((s, x) => s + x, 0);
  const miss = [...mc.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n, pct: pct1(n, missN) }));
  // (d) AIX の番だけ: ボタンの意味ごとに、ボタンが1つ目に当たった割合と、当たった時のピッカーの一致
  const aixRows = ok.filter((r) => r.truth.act.startsWith("aix:"));
  const byM = new Map<string, FitRow[]>();
  for (const r of aixRows) { const k = aimOfAct(r.truth.act)[0] ?? r.truth.act; if (!byM.has(k)) byM.set(k, []); byM.get(k)!.push(r); }
  const byButton = [...byM.entries()].sort((a, b) => b[1].length - a[1].length).map(([meaning, xs]) => {
    const b1 = xs.filter((r) => r.score!.rank.button === 1);
    const pk = b1.filter((r) => r.score!.rank.button_picker !== "na");
    return { meaning, n: xs.length, button1: pct1(b1.length, xs.length), pickerGivenButton: pct1(pk.filter((r) => { const top = r.ans?.moves.find((m) => m.act === r.truth.act); return !!top && top.picker === r.truth.picker; }).length, pk.length), pickerN: pk.length };
  });
  const st = ok.filter((r) => r.score!.stationAgree !== null);
  return {
    n: rows.length, parseFail: rows.filter((r) => !r.ok).length, hit, brier, miss, byButton,
    station0: { n: st.length, agree: pct1(st.filter((r) => r.score!.stationAgree).length, st.length) },
    usd: Math.round(rows.reduce((s, r) => s + (r.usd || 0), 0) * 10000) / 10000,
  };
}
export type FitSummary = {
  v: string; sys: string; night: string; at: string; model: string | null; steps: FitStep[];
  groups: Partial<Record<"fit" | "hold", { turns: number; convs: number; byStep: Partial<Record<FitStep, StepStats>> }>>;
  /** ② 試験のやり方の点検: 段で当たりが変わった番（部品の効きが見える番）・どの段も上位3つに入らなかった番（足りない物がある場面） */
  informative: Array<{ scene: string; turns: number; differ: number; allMiss: number }>;
  calls: number; usd: number; usage: FitUsage;
  /** 表の地図の版（行の mapV を1つに・混ざった晩は mixed:…・欄が無ければ null） */
  mapV: string | null;
  /** (b) 重点（竹内さんの送信の読み解きと比べた段ごとの数・正解の読みが無い晩は欄なし＝測れない） */
  focusB?: Partial<Record<FitStep, FocusStepStats>> | null;
  /** 駅×竹内さんの一手の表（P0→P1・#2107・P0 か P1 を回さない晩は null・欄の無い古い表は undefined） */
  stationTable?: StationTable | null;
};
export function summarizeFit(rows: ReadonlyArray<FitRow>, meta: { night: string; at: string }): FitSummary {
  const steps = [...new Set(rows.map((r) => r.step))].sort((a, b) => STEP_ORDER[a] - STEP_ORDER[b]);
  const groups: FitSummary["groups"] = {};
  for (const g of ["fit", "hold"] as const) {
    const gr = rows.filter((r) => r.group === g);
    if (!gr.length) continue;
    const byStep: Partial<Record<FitStep, StepStats>> = {};
    for (const s of steps) { const xs = gr.filter((r) => r.step === s); if (xs.length) byStep[s] = stepStatsOf(xs); }
    groups[g] = { turns: new Set(gr.map((r) => turnKeyOf(r))).size, convs: new Set(gr.map((r) => r.conv)).size, byStep };
  }
  const byTurn = new Map<string, FitRow[]>();
  for (const r of rows) if (r.group === "fit" && r.ok && r.score) { const k = turnKeyOf(r); if (!byTurn.has(k)) byTurn.set(k, []); byTurn.get(k)!.push(r); }
  const sc = new Map<string, { turns: number; differ: number; allMiss: number }>();
  for (const xs of byTurn.values()) {
    const scene = xs[0].truth.scene ? SCENE_NOTE[xs[0].truth.scene] ?? xs[0].truth.scene : "不明";
    const v = sc.get(scene) ?? { turns: 0, differ: 0, allMiss: 0 };
    v.turns++;
    const h1 = xs.map((r) => r.score!.rank.kind === 1);
    if (h1.some(Boolean) && h1.some((x) => !x)) v.differ++;
    if (xs.every((r) => r.score!.rank.kind === null)) v.allMiss++;
    sc.set(scene, v);
  }
  const usage = rows.reduce((u, r) => ({ in: u.in + (r.usage?.in ?? 0), cached: u.cached + (r.usage?.cached ?? 0), out: u.out + (r.usage?.out ?? 0), reasoning: u.reasoning + (r.usage?.reasoning ?? 0) }), { in: 0, cached: 0, out: 0, reasoning: 0 });
  return {
    v: FIT_LOOP_VERSION, sys: FIT_SYSTEM_VERSION, night: meta.night, at: meta.at, model: rows[0]?.model ?? null, steps, groups,
    informative: [...sc.entries()].sort((a, b) => b[1].turns - a[1].turns).map(([scene, v]) => ({ scene, ...v })),
    calls: rows.length, usd: Math.round(rows.reduce((s, r) => s + (r.usd || 0), 0) * 10000) / 10000, usage,
    mapV: oneMapVersionOf(rows.map((r) => r.mapV)),
    stationTable: stationActTableOf(rows, "P0", "P1"),
  };
}
// ─── 駅×竹内さんの一手の表（台帳 #2107・柱4）────────────────────────────────────────
// 2026-12-30 作業員W2（統括役 12/30 7時台「その後は #2107（fit の駅×一手の表）に進んでください」・理解の書面 SP r2107/shomen-2107-1230.txt）:
//   形（①）: summarizeFit の中で作る＝--run と --summarize の両方の後に必ず出る（係の鎖の手は足さない）。地図の塊（P1）の直しが効いた駅と下げた駅をすぐ分ける。
//   前提（②）: 当てはめる組（fit）で、比べる2つの段（既定 P0→P1＝地図の位置の塊の効き）がどちらも ok の番だけ（scratch の fit-station.cjs と同じ数え）。
//     粒は道・ボタン・返信の型の1つ目。P0 か P1 を回さない晩は null（欠けではない）。正解の駅が無い番は「（駅なし）」。会話の id と文は出さない（数と札だけ）。
//     下げた駅＝○→✕ が ✕→○ より多い粒のある駅（粒ごと・n を付ける＝少ない番の揺れは読む人が見る）・効いた駅＝逆。駅×一手の升でも同じ印を出す（駅では差し引き 0 でも一手で下げた所を見落とさない）。
//   入れ物（③）: FitSummary.stationTable（省いてよい＝古い summary.json はそのまま）・晩の1行の st（小さい形・流れの点検 fit_loop_nightly が欠けを赤にする）・印字の行 stationTableLinesOf。
export const STATION_TABLE_VERSION = "st-v1";
export const STATION_TABLE_GRAINS = ["path", "button", "kind"] as const;
export type StationGrain = (typeof STATION_TABLE_GRAINS)[number];
export const STATION_GRAIN_JA: Readonly<Record<StationGrain, string>> = { path: "道", button: "ボタン", kind: "型" };
export const NO_STATION = "（駅なし）";
/** a・b＝比べる2つの段で1つ目に当たった番の数・up＝✕→○・down＝○→✕・n＝その粒を数えた番 */
export type StationGrainCell = { n: number; a: number; b: number; up: number; down: number };
/** act が null の行はその駅の全部 */
export type StationActCell = { station: string; act: string | null; n: number; grains: Record<StationGrain, StationGrainCell> };
export type StationMove = { station: string; act: string | null; grain: StationGrain; net: number; up: number; down: number; n: number };
export type StationTable = {
  v: string; a: FitStep; b: FitStep;
  /** 組がそろった番（当てはめる組・2つの段がどちらも ok） */
  pairs: number;
  /** 駅ごと（番の多い順） */
  stations: StationActCell[];
  /** 駅×竹内さんの一手（駅の並びの中で一手の番の多い順） */
  cells: StationActCell[];
  /** 下げた駅・効いた駅（駅の並び→粒の順）と、駅×一手の升の同じ印 */
  down: StationMove[]; up: StationMove[]; downCells: StationMove[]; upCells: StationMove[];
};
const stationGrainCells = (): Record<StationGrain, StationGrainCell> => ({ path: { n: 0, a: 0, b: 0, up: 0, down: 0 }, button: { n: 0, a: 0, b: 0, up: 0, down: 0 }, kind: { n: 0, a: 0, b: 0, up: 0, down: 0 } });
function stationMovesOf(cs: ReadonlyArray<StationActCell>): { down: StationMove[]; up: StationMove[] } {
  const down: StationMove[] = [], up: StationMove[] = [];
  for (const c of cs) for (const g of STATION_TABLE_GRAINS) {
    const x = c.grains[g], net = x.up - x.down;
    const m: StationMove = { station: c.station, act: c.act, grain: g, net, up: x.up, down: x.down, n: x.n };
    if (net < 0) down.push(m); else if (net > 0) up.push(m);
  }
  return { down, up };
}
/** 2つの段の駅×竹内さんの一手の表（当てはめる組に a か b の段の行が無い晩・a と b が同じ時は null） */
export function stationActTableOf(rows: ReadonlyArray<FitRow>, a: FitStep = "P0", b: FitStep = "P1"): StationTable | null {
  if (a === b) return null;
  const fit = rows.filter((r) => r.group === "fit" && (r.step === a || r.step === b));
  if (!fit.some((r) => r.step === a) || !fit.some((r) => r.step === b)) return null;
  const okRow = (r: FitRow | undefined): r is FitRow => !!r && r.ok && !!r.score;
  const by = new Map<string, Partial<Record<FitStep, FitRow>>>();
  // 同じ番・同じ段の行が2つある時（晩の続き）は ok の行を先に取る
  for (const r of fit) { const k = turnKeyOf(r); const m = by.get(k) ?? {}; if (!okRow(m[r.step])) m[r.step] = r; by.set(k, m); }
  const st = new Map<string, { all: StationActCell; acts: Map<string, StationActCell> }>();
  let pairs = 0;
  for (const m of by.values()) {
    const x = m[a], y = m[b];
    if (!okRow(x) || !okRow(y)) continue;
    pairs++;
    const station = x.truth.station || NO_STATION, act = x.truth.act || "?";
    const s = st.get(station) ?? { all: { station, act: null, n: 0, grains: stationGrainCells() }, acts: new Map<string, StationActCell>() };
    st.set(station, s);
    const c = s.acts.get(act) ?? { station, act, n: 0, grains: stationGrainCells() };
    s.acts.set(act, c);
    for (const cell of [s.all, c]) {
      cell.n++;
      for (const g of STATION_TABLE_GRAINS) {
        const ra = x.score!.rank[g], rb = y.score!.rank[g];
        if (ra === "na" || rb === "na") continue;
        const ha = ra === 1, hb = rb === 1, gc = cell.grains[g];
        gc.n++; if (ha) gc.a++; if (hb) gc.b++; if (!ha && hb) gc.up++; if (ha && !hb) gc.down++;
      }
    }
  }
  const order = [...st.values()].sort((p, q) => q.all.n - p.all.n || (p.all.station < q.all.station ? -1 : p.all.station > q.all.station ? 1 : 0));
  const stations = order.map((s) => s.all);
  const cells = order.flatMap((s) => [...s.acts.values()].sort((p, q) => q.n - p.n || (String(p.act) < String(q.act) ? -1 : String(p.act) > String(q.act) ? 1 : 0)));
  const sm = stationMovesOf(stations), cm = stationMovesOf(cells);
  return { v: STATION_TABLE_VERSION, a, b, pairs, stations, cells, down: sm.down, up: sm.up, downCells: cm.down, upCells: cm.up };
}
/** 印字の行（数と駅・一手の札だけ・会話の id は出さない）。undefined＝欄の無い古い表・null＝P0 か P1 を回していない晩 */
export function stationTableLinesOf(t: StationTable | null | undefined, o: { maxActs?: number } = {}): string[] {
  if (t === undefined) return ["  ■ 駅×竹内さんの一手の表（#2107）: この表に欄が無い（古い版で作った表＝--summarize で作り直す）"];
  if (t === null) return ["  ■ 駅×竹内さんの一手の表（#2107）: P0 と P1 の両方を回していない晩＝表なし（欠けではない）"];
  const G = STATION_GRAIN_JA;
  const cellText = (c: StationActCell) => STATION_TABLE_GRAINS.map((g) => { const x = c.grains[g]; return `${G[g]} ${x.a}→${x.b}/${x.n}（✕→○ ${x.up}・○→✕ ${x.down}）`; }).join("｜");
  const mv = (xs: ReadonlyArray<StationMove>) => xs.map((m) => `${m.station}${m.act ? `×${m.act}` : ""} の${G[m.grain]}（✕→○ ${m.up}・○→✕ ${m.down}・${m.n}番）`).join("・") || "なし";
  const L = [
    `  ■ 駅×竹内さんの一手（#2107・${t.a}→${t.b}・当てはめる組・組がそろった番 ${t.pairs}・1つ目の当たり）: 下げた駅 ${mv(t.down)}｜効いた駅 ${mv(t.up)}`,
    `     駅×一手の升で下げた所 ${mv(t.downCells)}｜効いた所 ${mv(t.upCells)}`,
  ];
  const maxActs = Math.max(1, o.maxActs ?? 4);
  for (const s of t.stations) {
    L.push(`     ${s.station} ${s.n}番: ${cellText(s)}`);
    const acts = t.cells.filter((c) => c.station === s.station);
    for (const c of acts.slice(0, maxActs)) L.push(`       ${c.act} ${c.n}番: ${cellText(c)}`);
    if (acts.length > maxActs) L.push(`       ほか ${acts.length - maxActs} の一手（${acts.slice(maxActs).reduce((x, c) => x + c.n, 0)}番）`);
  }
  return L;
}

/** 晩ごとの1行（runs.jsonl・流れの点検が読む）。
 *  2026-12-30 作業員W2（#1721 (3)）: stop＝台本が止めた訳（上限の手前・夜の窓の終わり・DB が続けて読めない／止めなかった晩は null）・
 *  skip＝飛ばした番の数（訳ごと: db・error・pos・docs・pii・id・table・gold_＊）。--run の晩だけ書く（--summarize の行と前の版の行には無い） */
export type FitRunLine = { at: string; night: string; v: string; sys: string; model: string | null; steps: FitStep[]; turns: number; calls: number; usd: number; parseFail: number; head: Partial<Record<FitStep, { kind1: number | null; kind3: number | null; button1: number | null; bp1: number | null; path1: number | null; focus1?: number | null }>>; mapV?: string | null; st?: FitRunStation | null; stop?: string | null; skip?: Record<string, number> };
/** 晩の1行の駅×一手の表（#2107・小さい形: 下げた駅と効いた駅は「駅|粒」・升は「駅|一手|粒」）。null＝P0 か P1 を回さない晩・欄が無い＝古い版のコードの晩 */
export type FitRunStation = { v: string; a: FitStep; b: FitStep; pairs: number; stations: number; down: string[]; up: string[]; downCells: string[]; upCells: string[] };
export function runStationOf(t: StationTable | null | undefined): FitRunStation | null {
  if (!t) return null;
  const id = (m: StationMove) => (m.act ? `${m.station}|${m.act}|${m.grain}` : `${m.station}|${m.grain}`);
  return { v: t.v, a: t.a, b: t.b, pairs: t.pairs, stations: t.stations.length, down: t.down.map(id), up: t.up.map(id), downCells: t.downCells.map(id), upCells: t.upCells.map(id) };
}
export function runLineOf(s: FitSummary, run?: { stop: string | null; skip: Record<string, number> }): FitRunLine {
  const fit = s.groups.fit;
  const head: FitRunLine["head"] = {};
  for (const st of s.steps) {
    const x = fit?.byStep[st];
    const fb = s.focusB?.[st];
    if (x) head[st] = { kind1: x.hit.kind.at[0], kind3: x.hit.kind.at[2], button1: x.hit.button.at[0], bp1: x.hit.button_picker.at[0], path1: x.hit.path.at[0], ...(fb ? { focus1: fb.lead1 } : {}) };
  }
  const parseFail = Object.values(fit?.byStep ?? {}).reduce((t, x) => t + (x?.parseFail ?? 0), 0);
  return { at: s.at, night: s.night, v: s.v, sys: s.sys, model: s.model, steps: s.steps, turns: fit?.turns ?? 0, calls: s.calls, usd: s.usd, parseFail, head, mapV: s.mapV ?? null, st: runStationOf(s.stationTable),
    ...(run ? { stop: run.stop ?? null, skip: Object.fromEntries(Object.entries(run.skip ?? {}).filter(([, n]) => Number.isFinite(n) && n > 0)) } : {}) };
}

// 流れの点検の行（fit_loop_nightly）の判定は scripts/lib/fit-loop-files.ts（流れの点検がこの台本の部品を全部読み込まないように・型だけをここから読む）

// ─── 費用の見込み（文字数→トークンは日本語でおよそ 1字≒0.9 トークン・答えの出力は考える分を含めて）────────────────────────
export const CHARS_PER_TOKEN = 1.1;
export function estimateRunUsd(o: { turns: number; steps: number; sysChars: number; flowChars: number; blockChars: ReadonlyArray<number>; outTok: number; price: { in: number; read: number; out: number } }): { usd: number; perTurn: number; inTokPerCall: number } {
  const tok = (c: number) => c / CHARS_PER_TOKEN;
  const sys = tok(o.sysChars), flow = tok(o.flowChars);
  let perTurn = 0, prev = 0, inSum = 0;
  for (let k = 0; k < o.steps; k++) {
    const add = k === 0 ? flow : tok(o.blockChars[k - 1] ?? 0);
    const cachedPart = sys + prev; // 指示文は全部の番で同じ＝当たる・前の段の文は同じ番の続き＝当たる
    perTurn += (add * o.price.in + cachedPart * o.price.read + o.outTok * o.price.out) / 1e6;
    prev += add;
    inSum += sys + prev;
  }
  return { usd: Math.round(perTurn * o.turns * 100) / 100, perTurn: Math.round(perTurn * 10000) / 10000, inTokPerCall: Math.round(inSum / Math.max(1, o.steps)) };
}
/** 晩の鍵（JST の日付を12時で切った日＝22時と翌5時は同じ晩・switch-effect-files.nightKeyOfMs と同じ） */
export const fitNightKeyOf = (ms: number): string => new Date(ms + 9 * H - 12 * H).toISOString().slice(0, 10);
/** LLM を呼んでよい時刻か（JST 22時〜翌 8時半・竹内さんの決め「LLM は夜だけ」） */
export function fitNightOk(ms: number): boolean {
  const d = new Date(ms + 9 * H);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return h >= 22 || h < 8 || (h === 8 && m < 30);
}

// ─── 会話の読み（DB）の受け（2026-12-30 作業員W2・#1721 (3)・統括役 12/30 15時台の OK）──────────────────────────────
//   12/29 の晩 fit-p1-2026-12-29-oa-r1 は 120行の所で DB への道が切れ（conversations: TypeError: fetch failed）、会話を読む口が投げて作業の輪ごと落ちた
//   ＝残りの会話を飛ばして続けず、晩の表と晩の1行を書かずに終わりの番号 1。形: 会話ごとの繰り返しの中の分かれ道（読めた→回す／読めない→飛ばして次へ／続けて読めない→止める）
/** 読みが投げた時に待つ時間（ms）と、続けて読めない会話の数の線（ここに届いたら止める） */
export const FIT_DB_RETRY_WAIT_MS = 5000;
export const FIT_DB_STREAK_STOP = 3;
const errText = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));
/** 読みを1回して、投げたら waitMs おいて1回だけ読み直す（2回とも投げたら ok=false と2回目の訳）。sleep は試験で差し替える */
export async function readWithRetry<T>(read: () => Promise<T>, o: { waitMs?: number; sleep?: (ms: number) => Promise<void> } = {}): Promise<{ ok: true; value: T; retried: boolean } | { ok: false; err: string }> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  try { return { ok: true, value: await read(), retried: false }; } catch { /* 下で1回だけ読み直す */ }
  await sleep(o.waitMs ?? FIT_DB_RETRY_WAIT_MS);
  try { return { ok: true, value: await read(), retried: true }; } catch (e) { return { ok: false, err: errText(e) }; }
}
/** 続けて読めない会話の数え（作業の輪の間で1つ）: 読めた会話で 0 に戻る・線に届いた fail() は止める訳を返す（届かない間は null） */
export function dbStreakOf(stopAt = FIT_DB_STREAK_STOP): { ok: () => void; fail: () => string | null; count: () => number } {
  let n = 0;
  return { ok: () => { n = 0; }, fail: () => { n++; return n >= stopAt ? `DB が続けて読めない（${n}会話・線 ${stopAt}）` : null; }, count: () => n };
}
