// app/lib/linkage-map.ts — 連携の地図（全部の部品の流れを1つの表に・機械が読む元はここだけ・純関数・DB/LLM なし）
//
// 2026-11-15 作業員L（竹内さん 11/15「ちゃんと全部連携できるように。そのためにもそれぞれの土台と統括の精密さがより重要」・KB P0 3041baaa・
//   「地図ちゃんと綺麗に、統括ちゃんと進めれるように」「AIX ツールや LINE 統括の部分との連携も精密に」「従業員への指示の部分も具体的に」）。
//   元の表: conductor-linkage.ts（統括の単位）・conductor-field-links.ts（欄の単位）・delivery-check.ts（書き手まで届いたか）。
//   この地図は流れの単位（お客様の通 → ブレインの読み → 統括 → RAG → 書き手 → 最終チェック → 送った物の記録 → 次の番）で、
//   AIX ツール（条件の読み取り → 候補と🌟 → 送った物 → 反応 → 次の条件）と、LINE ↔ AIX ツールのつなぎ、従業員への指示の流れも同じ細かさで並べる。
//   決まり: 同じ物を別の表やコメントに写さない（人が読む形は formatLinkageMd が作る）。スイッチのコードの既定は手で書かず
//   app/lib/linkage-switch-defaults.ts（scripts/linkage-switch-defaults.ts がソースから読んで作る）を使う。本番の値は brain_switch_versions の最新の行。
//   見張り（毎朝）: linkage-watch-server.runLinkageWatchAndLog を作業員H の朝の1本の cron から呼ぶ（費用0・LLM なし・cron は足さない）。名前は作業員I（統括の判断の表）・H（RAG の選び）・K（物件出し）と揃える（decided・ragPick・toolItem）。
import { APPLY_HOT_WHERE } from "./apply-readiness"; // 2026-12-09 作業員D（#678）: read.apply_readiness の分母を hot の番だけに（APPLY_READINESS_LEVEL_MARK 既定 off）
import { CHAIN_PATTERNS } from "./chain-patterns"; // 2026-12-30 作業員W2（#2108）: 連鎖の行の分母（状態で決まる型）は本物の型の表から作る（写しを持たない）
import { CHAIN_PATTERNS_REPLY } from "./chain-patterns-reply";
import { parseStage, stageText } from "./rollout"; // 2026-12-30 作業員W2（#2108・入れ物の穴）: 段の表の段の字の読み（rollout.stageOf と同じ読み）
import { ENTRY_INDICATORS, ENTRY_ORDER, type EntryStageId, type EntryStep, type EntryStepId } from "./entry-order"; // 2026-12-29 作業員W1（#2064）: 入口の手の配列は entry-order.ts（下の「入口の手の配列」の所で同じ名前で出し直す）

export type LinkFlow = "line" | "aix_tool" | "bridge" | "staff";
export const STAGES = [
  { id: "in", label: "① お客様の通・画像", flow: "line" },
  { id: "read", label: "② ブレインの読み", flow: "line" },
  { id: "conductor", label: "③ 統括", flow: "line" },
  // 2026-11-15 統括役: 作業員I の継ぎ目①〜⑦（番の計画・送った所まで・次の通・AIX のブレイン・送った物の記録・スタッフの画面・途中で変わった時）の行をここに入れる（統括が決める物の名前は combo_order）
  { id: "combo", label: "③ の2 組の段（2通・返信と AIX の組）", flow: "line" },
  { id: "rag", label: "④ RAG（手本・ナレッジ・近い番）", flow: "line" },
  { id: "writer", label: "⑤ 書き手（返信・AIX の1通目と2通目）", flow: "line" },
  { id: "check", label: "⑥ 最終チェック", flow: "line" },
  { id: "sent", label: "⑦ 送った物の記録", flow: "line" },
  { id: "next", label: "⑧ 次の番の材料・物差し・試験", flow: "line" },
  { id: "tool_cond", label: "AIX ツール① お客様の条件の読み取り", flow: "aix_tool" },
  { id: "tool_rank", label: "AIX ツール② 物件の候補と🌟", flow: "aix_tool" },
  { id: "tool_api", label: "AIX ツール③ 拡張が読むサーバーの受け口", flow: "aix_tool" },
  { id: "tool_react", label: "AIX ツール④ お客様の反応 → 次の条件と🌟", flow: "aix_tool" },
  { id: "bridge", label: "つなぎ LINE の統括 ↔ AIX ツール", flow: "bridge" },
  { id: "staff", label: "従業員への指示", flow: "staff" },
] as const;
export type StageId = typeof STAGES[number]["id"];

/** 統括が決める物（作業員I の統括の判断の表と同じ名前で揃える。I の表が main に入ったら I の語彙ファイルに寄せる） */
export const DECIDED_ITEMS = ["focus", "push_strength", "combo_order", "next_send", "writer_roles", "rag_pick"] as const;
export type DecidedItem = typeof DECIDED_ITEMS[number];
export const DECIDED_LABEL: Record<DecidedItem, string> = {
  focus: "重点", push_strength: "一手の強さ（押す・添える・待つ・引く）", combo_order: "返信と AIX の組と順番", next_send: "次に送る物", writer_roles: "書き手に渡す段（文の役目）", rag_pick: "RAG の選び（作業員H）",
};

/** 欄が空でない割合の測り方 */
export type FillSpec =
  | { src: "meta"; path: string }                 // conversations.suggested_aix_meta の道（a.b.c）
  | { src: "digest"; path: string }               // brain_decision_logs.digest の鍵
  | { src: "table"; table: string; col?: string; days: number; where?: Record<string, string> } // 表の直近の行の数（col があればその列が空でない割合）
  | { src: "rag"; name: string }                  // 作業員H の RAG の見張り（空・失敗の割合）につなぐ
  | { src: "none"; why: string };                 // 測れない（理由）

/** 切れていた時にどの穴か（P0 d16cfe1b・fb171011） */
export type GapLayer = "土台" | "連携" | "細かさ";

export type LinkageRow = {
  id: string;
  stage: StageId;
  /** 何をする部品か（日本語1行） */
  name: string;
  /** 作る側（関数・ファイル） */
  producer: string;
  /** 作った物の置き場（meta.xxx / digest.xx / table.col / api:/api/..） */
  key: string;
  /** 読む側（地図の行の id か、部品の名前） */
  readers: string[];
  /** 作る側のスイッチ（全部 on で動く）。[] は常に動く */
  switches: string[];
  /** on とみなす値を決めたスイッチ（例 TURN_READ は log でも動くが meta に入るのは on の時だけ） */
  onWhen?: Record<string, string[]>;
  /** 読む側の親のスイッチ（どれか1つでも off なら読む側が止まっている） */
  readerSwitches: string[];
  fill: FillSpec;
  owner: string;
  /** 切れていた時の穴の種類と次の一手 */
  layer: GapLayer;
  next: string;
  decided?: DecidedItem;
  /** 作業員K の台本の名前（AIX ツールの行） */
  audit?: string;
  /** 2026-11-29 作業員L: 作る側が材料の行を min 以上になるまでわざと読まない部品（数を待つ）。足りない間は on 待ち（parent_off と同じ扱い・つながり % の分母の外） */
  supplyMin?: { table: string; where?: Record<string, string | boolean>; min: number; why: string };
  /** 2026-11-30 作業員L（統括役の頼み）: その係が動く番だけを分母にする（meta の道 path の値が eq の番だけ）。無ければ全部の番で割る（今まで通り）。src=meta の行だけ効く */
  denomWhere?: { path?: string; eq?: string; /** 2026-11-30: 道と値で書けない条件（作る側のコードの条件と同じ式） */ test?: (meta: Record<string, unknown>) => boolean; why: string };
  /** 2026-12-26 作業員W1（#1830 ②）: 作った物を読む側が番の中で共有する待ち（時計）。下の SharedClock・sharedClockProblems */
  clock?: SharedClock;
  /** 2026-12-30 作業員W2（#2108）: 判断の前に網（駅の中の細かい状態の読み）を読む道の網の種類（下の SubNetKind）。無い行は網を読まない。毎朝の1行 substateNetReadLine が数える */
  subNet?: SubNetKind[];
};

// ── 判断の前に網を読む道（2026-12-30 作業員W2・#2108・統括役の決め 12/30 8時台）──────────────────────────
//   統括役「今の read.route_substate は作る側が凍結の APPLY_ROUTE_SUBSTATE（off）だけなので、いつまでも parent_off と出て、本番 on の連鎖の見立てで状態が届いている事実（2/584）が数に出ません。
//   行を分ければ、道ごとに 持つ→届く が material_marks の印で数えられ、本当の姿が出ます」「毎朝の『判断の前に網を読む道の数』の1行…v1 固定・env を読む・LLM の3種類が混ざっていないかも、その行で数えてください」。
//   形（決まり8 ①）: 3本の並びの道がブレインの1回の呼び出しの材料に合流する（順の手でも分かれ道でもない）。道ごとに網が違う＝行ごとに subNet を持つ。
/** 網の種類: v1固定＝matchSubstateOf(…, {})（env を見ない網 v1）・v2固定＝{ ROUTE_SUBSTATE_NET_V2: "on" }（env を見ない網 v2）・
 *  env＝process.env の ROUTE_SUBSTATE_NET_V2 を読む（本番の値で v1 か v2）・llm＝表（conductor_turn_vectors.route_substate）の LLM の札 */
export type SubNetKind = "v1固定" | "v2固定" | "env" | "llm";
export const SUB_NET_KINDS: readonly SubNetKind[] = ["v1固定", "v2固定", "env", "llm"];
const SUB_NET_JA: Record<SubNetKind, string> = { v1固定: "v1 固定", v2固定: "v2 固定", env: "env を読む", llm: "LLM" };
/** 連鎖の型（本物の表 CHAIN_PATTERNS・CHAIN_PATTERNS_REPLY）のうち 駅＋状態 の2つだけで決まる組（駅は node か「分:<分かれ道>」）。
 *   状態のある番の組の鍵は必ず 状態 を含む（chain-patterns.comboKeysOf）＝この組に当たる番は必ず状態入りの見立ての1行になる＝分母にしてよい。
 *   状態＋印（送った AIX の時刻など）の組は印が meta に無く分母を作れない＝ここに入れない（その組ができたら試験が止める） */
export const SUBSTATE_CHAIN_PARTS: ReadonlyArray<{ station: string; sub: string }> = [...CHAIN_PATTERNS, ...CHAIN_PATTERNS_REPLY]
  .filter((p) => p.parts.length === 2 && p.parts[1].startsWith("状態:"))
  .map((p) => ({ station: p.parts[0], sub: p.parts[1].slice("状態:".length) }));
const routeRecOf = (m: Record<string, unknown>): { node?: unknown; branch?: unknown; substate?: unknown } | null => (m.apply_route && typeof m.apply_route === "object" ? (m.apply_route as { node?: unknown; branch?: unknown; substate?: unknown }) : null);
/** 連鎖の行の分母: 記録の apply_route の駅（分かれ道なら「分:<id>」）と状態が SUBSTATE_CHAIN_PARTS のどれか */
export const SUBSTATE_CHAIN_DENOM: NonNullable<LinkageRow["denomWhere"]> = {
  test: (m) => { const ar = routeRecOf(m); if (!ar || typeof ar.substate !== "string" || !ar.substate) return false; const st = typeof ar.branch === "string" && ar.branch ? `分:${ar.branch}` : String(ar.node ?? "other"); return SUBSTATE_CHAIN_PARTS.some((p) => p.station === st && p.sub === ar.substate); },
  why: "連鎖の型のうち駅＋状態だけで決まる組（今は hearing＋予算超え・hearing＋審査の心配）に当たる番だけ（駅と状態は記録の apply_route＝本番の env の網・連鎖は網 v1 固定＝NET_V2 を上げると割合に出る）",
};
/** 事実の1行の分母: 記録の apply_route.substate がある番（この道と同じ env の網） */
export const SUBSTATE_HAS_DENOM: NonNullable<LinkageRow["denomWhere"]> = { test: (m) => nonEmptyAt(m, "apply_route.substate"), why: "今の番に細かい状態がある番だけ（記録の apply_route.substate＝この道と同じ env の網）" };
/** 近い番の行の分母（2026-12-30 作業員W2・#1890 の次の手・統括役の決め 12/30 9時台「NEAR_MAP_KEY の分母を「状態を持つ番」に締める」）:
 *  使う段で近い番の意見が時間内に来て、今の番に網 v2 の細かい状態があった番（持つの印 material_marks.near_map_sub＝near-map-key の NEAR_MAP_SUB_MARK が書く）。
 *  前の分母（近い番の意見が時間内に出た番＝near_opinion）は細かい状態の無い番（駅の重みだけ）も入れていた＝細かい状態の道が届きようのない番を「届いていない」に数えた。
 *  印の名はここに字で持つ（near-map-key を読み込まない＝この表を軽く保つ・同じ名かは linkage-substate-net の試験が見る） */
export const NEAR_SUB_DENOM: NonNullable<LinkageRow["denomWhere"]> = {
  test: (m) => { const mm = m.material_marks; const v = mm && typeof mm === "object" ? (mm as Record<string, unknown>).near_map_sub : undefined; return typeof v === "number" && v > 0; },
  why: "使う段で今の番に網 v2 の細かい状態があった番だけ（持つの印 near_map_sub・列が読めない番も入る・印は1行が替わった番だけ＝つながっていても 100% にならない）",
};

// ── 番の中で共有する待ち（時計）──────────────────────────────────────────
// 2026-12-26 作業員W1（#1830 ②・統括役「4505・5018 が共有の時計 intakeDoneGet（4430）を最初に呼ぶ形のまま on にされたら止まる、構造の試験を足す。
//   連携の地図にも『最初に呼んだ所で時計が始まる』を入れる」）。
//   入口の統括の答えの待ちは memo の Promise.race（答え｜上限の時計）＝最初に呼んだ所で時計が始まり、後で呼ぶ所は同じ答え（間に合わなければ null）を受け取る。
//   ブレインの呼び出しの前に呼ぶ所（early）が動くと時計が早く始まり、ブレインの後に読む所（late＝記録 ci・fc・相談のきっかけ・書き手の「統括の重点」・最後の点検）から
//   遅い入口の答えが消える（12/26 の調べ: 材料を組み終えた時＝ブレインの呼び出しの直前に入口の答えが出ていた番は digest.itm で 2/1008＝ブレインの前に始まった
//   4秒の中で答えが出るとは限らない）。early のスイッチは全部 off の間だけ安全
//   ＝on にする前に early を自分の待ちにする（共有の待ちを最初に呼ばない形に直してから、ここの early を外す）。
export type SharedClock = {
  /** 待ちの関数の名前（ソースの呼び出しの印 `${fn}(`） */
  fn: string;
  /** 置き場のファイル（試験が読む） */
  file: string;
  /** 待つ上限（ミリ秒） */
  ms: number;
  /** 時計が始まる所。first_call＝最初に呼んだ所（memo の Promise.race） */
  startsAt: "first_call";
  /** ブレインの呼び出しの前に呼ぶ所（marker を含む行）。switches が全部 off の間は呼ばれない */
  early: ReadonlyArray<{ where: string; marker: string; switches: readonly string[] }>;
  /** ブレインの呼び出しの後に読む所（marker を含む行） */
  late: ReadonlyArray<{ where: string; marker: string }>;
  /** ブレインの呼び出しの印（early はこれより前・late は後） */
  brainCallMarker: string;
};
export const INTAKE_SHARED_CLOCK: SharedClock = {
  fn: "intakeDoneGet", file: "app/lib/brain-core.ts", ms: 4_000, startsAt: "first_call",
  early: [
    { where: "入口の重点をブレインの材料に1行（場面の既定・広げた場面・了承の番の読み直し）", marker: "let fr = (await intakeDoneGet())", switches: ["CONDUCTOR_FOCUS_TO_BRAIN", "CONDUCTOR_FOCUS_TO_BRAIN_WIDE", "CONDUCTOR_ACK_KEEP_FOCUS"] },
    { where: "材料の並び（MATERIAL_PRIORITY の on の段）", marker: "mpMode === \"on\" ? await intakeDoneGet()", switches: ["MATERIAL_PRIORITY"] },
  ],
  late: [
    { where: "相談のきっかけ（AIX_DESK_REVIEW_REPLY）", marker: "reviewReplyTriggers((await intakeDoneGet())" },
    { where: "記録 meta.conductor_intake（digest.ci）", marker: "conductor_intake: intakeDoneGet() ?" },
    { where: "記録 meta.conductor_focus（digest.fc・書き手の「統括の重点」・組み立ての訴求）", marker: "conductor_focus: intakeDoneGet() ?" },
  ],
  brainCallMarker: "let response = await callBrain();",
};
/** 地図の md の札（共有の時計のある行だけ） */
export const sharedClockTag = (c: SharedClock | undefined): string => (c ? `〔共有の時計 ${c.fn} ${c.ms / 1000}秒: 最初に呼んだ所で時計が始まる・ブレインの前に呼ぶ所 ${c.early.length}（スイッチが全部 off の間だけ安全）〕` : "");
/**
 * 共有の時計の構造の点検（純関数・ソースの文字だけ見る）。空の配列＝地図とソースが合っていて、ブレインの前に呼ぶ所のスイッチの既定が全部 off。
 * defaultOff: スイッチの名前 → コードの既定が off か（true）・on か shadow（false）・読めない（null）
 */
export function sharedClockProblems(c: SharedClock, src: string, defaultOff: (name: string) => boolean | null): string[] {
  const out: string[] = [];
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const code = (l: string) => !l.trim().startsWith("//");
  const def = lines.findIndex((l) => code(l) && l.includes(`const ${c.fn} = `));
  const msText = new RegExp(`setTimeout\\([^)]*\\)\\s*=>\\s*r\\(null\\),\\s*(${c.ms}|${String(c.ms).replace(/(\d)(?=(\d{3})+$)/g, "$1_")})\\)`);
  if (def < 0) out.push(`${c.fn} の定義が ${c.file} に無い（地図を直す）`);
  else if (!(lines[def].includes("??=") && lines[def].includes("Promise.race"))) out.push(`${c.fn} の待ちが memo の Promise.race でない＝「最初に呼んだ所で時計が始まる」が変わった（地図の startsAt と early を直す）`);
  else if (!msText.test(lines[def])) out.push(`${c.fn} の上限の時計が ${c.ms}ms でない（地図の ms を直す）`);
  const brain = lines.findIndex((l) => code(l) && l.includes(c.brainCallMarker));
  if (brain < 0) out.push(`ブレインの呼び出しの印「${c.brainCallMarker}」が ${c.file} に無い（地図を直す）`);
  const at = (marker: string) => lines.reduce<number[]>((a, l, i) => (code(l) && l.includes(marker) ? [...a, i] : a), []);
  for (const e of c.early) {
    const xs = at(e.marker);
    if (!xs.length) { out.push(`ブレインの前に呼ぶ所「${e.where}」の印がソースに無い（地図を直す）`); continue; }
    if (brain >= 0 && xs.some((i) => i > brain)) out.push(`「${e.where}」がブレインの呼び出しより後にある（地図の early と late を直す）`);
    for (const s of e.switches) {
      const off = defaultOff(s);
      if (off === null) out.push(`「${e.where}」のスイッチ ${s} の既定が読めない`);
      else if (!off) out.push(`「${e.where}」のスイッチ ${s} の既定が off でない＝共有の時計 ${c.fn} をブレインの前に最初に呼ぶ形のまま動く（記録・書き手・最後の点検から遅い入口の答えが消える）。on にする前に自分の待ちにして、地図の early から外す`);
    }
  }
  for (const l of c.late) {
    const xs = at(l.marker);
    if (!xs.length) out.push(`ブレインの後に読む所「${l.where}」の印がソースに無い（地図を直す）`);
    else if (brain >= 0 && xs.some((i) => i < brain)) out.push(`「${l.where}」がブレインの呼び出しより前にある＝時計を早く始める（地図の early に移すか、呼ぶ所を後にする）`);
  }
  const known = [...c.early.map((e) => e.marker), ...c.late.map((l) => l.marker)];
  lines.forEach((l, i) => {
    if (i === def || !code(l) || !l.includes(`${c.fn}(`)) return;
    if (!known.some((m) => l.includes(m))) out.push(`地図に無い ${c.fn} の呼び出し（${c.file} ${i + 1}行目）＝ブレインの前か後かを地図の early／late に書く`);
  });
  return out;
}
/**
 * 2026-12-26 作業員W1（#1830 ㋐・統括役の決め「段上げの道具の断りに4つを足す」）: 段上げの道具（段上げの候補・試験からの自動 on＝
 *   scripts/lib/stage-up-candidates-load.ts の stageUpHold）が上げない名。名前は時計の表の early[].switches からだけ作る（手で写さない＝early に足せば断りも増える）。
 *   断るのは上げる道具だけ（戻す rollout-watch は stageUpHold を通らない）。env を変えるのは統括役だけ＝守りはここで足りる（統括役 12/26）
 */
export function sharedClockStageRefusal(name: string, clocks: ReadonlyArray<SharedClock> = [INTAKE_SHARED_CLOCK]): string | null {
  for (const c of clocks) for (const e of c.early) {
    if (e.switches.includes(name)) return `${name} は共有の時計 ${c.fn}（${c.ms / 1000}秒・最初に呼んだ所で時計が始まる）をブレインの前で呼ぶ所のスイッチ（${e.where}）＝上げると時計がブレインの前で始まり、ブレインの後の記録・書き手の重点も同じ答え（時計に負けた番は空）になる・段上げの道具では上げない（#1830・呼ぶ所を自分の待ちに直して地図の early から外してから）`;
  }
  return null;
}

const M = (path: string): FillSpec => ({ src: "meta", path });
const T = (table: string, days: number, col?: string, where?: Record<string, string>): FillSpec => ({ src: "table", table, days, col, where });
/** 2026-11-28 作業員L: 表の fill を数える時の日付の列（created_at の無い表だけ書く・無ければ created_at）。customer_fact_ledger・image_details は created_at が無く読めていなかった */
export const FILL_TIME_COL: Readonly<Record<string, string>> = { cron_run_logs: "started_at", sent_properties: "sent_at", customer_fact_ledger: "built_at", image_details: "read_at" };
export const fillTimeColOf = (table: string): string => FILL_TIME_COL[table] ?? "created_at";
/** 2026-11-28 作業員L（台帳 #557・朝の1枚の「記録に残らない」rag.*）: RAG の行の fill は rag_call_logs（作業員H の RAG の見張り・本番の env=production・7日）の呼び出しのうち行が返った割合。名前 → rpc */
export const RAG_FILL_RPC: Readonly<Record<string, string>> = { reply_examples: "match_reply_examples", knowledge: "match_reply_knowledge", takeuchi_compose: "match_takeuchi_compose", aix_examples: "match_aix_reply_examples" };
export const RAG_FILL_DAYS = 7;
/** 2026-11-21 作業員L（統括役の決め・K2 の WATCH_REOPEN_ON_NEW_CUSTOMER）: 見張りの行で読み直した印（verdict_detail.reopened）のある行は前の日・先週との比べから外す */
const REOPEN_OUT: Record<string, string> = { "verdict_detail->reopened": "isnull:" };

/** 2026-11-30 作業員L（統括役の頼み・分母の候補をコードで確かめた）: 道の後の状態の狙い（turn_aims_after）は brain-core が route=reply の番だけ作る
 *  （reply_mode=aix かつ action がある番は route=aix＝作らない・AIMS_AFTER_AIX_TOO が on で作った番は印 aims_after_aix が付く）＝分母は作る番だけ */
export const AIMS_TURN_DENOM: NonNullable<LinkageRow["denomWhere"]> = {
  test: (m) => !(m.reply_mode === "aix" && typeof m.action === "string" && m.action.trim() !== "") || Number(((m.material_marks ?? {}) as Record<string, unknown>).aims_after_aix ?? 0) > 0,
  why: "道の後の狙いは返信の道の番だけ作る（AIX の番は AIMS_AFTER_AIX_TOO の印がある時だけ）",
};
/** 2026-12-07 作業員L 2代目（朝の自己改善 12/07「連携が弱い」read.ack_confirm・rag.near_focus が 0/7・統括役の頼み・数え方の直し③）:
 *  了承の1行は了承の番（場面 ack）にしか作らない＝分母は場面 ack の番だけ（他の場面の番まで割ると、作られていないのか番が無いのか分からない） */
export const ACK_TURN_DENOM: NonNullable<LinkageRow["denomWhere"]> = { path: "check_order_scene", eq: "ack", why: "了承の1行は場面 ack の番だけ作る（repeat-brain-align の ackFormMaterialLine・前のこちらの約束への了承）" };
/** 近い番の重点（near）は、統括の重点（conductor_focus）を作った番の中でだけ作る＝分母は conductor_focus のある番だけ */
export const FOCUS_RAN_DENOM: NonNullable<LinkageRow["denomWhere"]> = { test: (m) => m.conductor_focus != null && typeof m.conductor_focus === "object", why: "near は統括の重点（CONDUCTOR_FOCUS）が動いた番だけ作る（conductor_focus の無い番は分母に入れない）" };
export const LINKAGE_MAP: readonly LinkageRow[] = [
  // ① お客様の通・画像
  { id: "in.messages", stage: "in", name: "お客様の通を受けて保存する（LINE の受け口）", producer: "app/api/line-webhook", key: "messages", readers: ["read.brain"], switches: [], readerSwitches: [], fill: T("messages", 1), owner: "統括役", layer: "土台", next: "受け口のログを見る" },
  { id: "in.image_link", stage: "in", name: "お客様の画像を送った物件・号室に結び付けてブレインの材料にする", producer: "app/lib/customer-image-link（作業員H）", key: "材料: お客様の画像の結び付け", readers: ["read.brain", "bridge.image_pref"], switches: ["CUSTOMER_IMAGE_LINK"], readerSwitches: [], fill: T("customer_image_records", 7, "link_kind") /* 11/21 L #480: 画像1枚ごとの記録の結び付けの種類（送った物件・号室） */, owner: "作業員H", layer: "連携", next: "11/20 既定 on（k1119-imgroute-a）・結び付けた数を digest に残す" },
  // 2026-11-21 作業員G（竹内さん 11/21「画像の把握の部分を細かく」）: 画像の把握の表 memory/image_understanding_map.md の行を地図にも置く
  { id: "in.image_label", stage: "in", name: "お客様の画像を受け取った時に Vision で読み、種類の見出し（物件の資料・ポータル・広告・写真・見積書・書類・物件以外）を付ける", producer: "line-webhook → image-label.classifyCustomerImage（IMAGE_LABEL_1115）・id-document-guard", key: "messages.text（[画像] 【見出し】＋書き起こし）・messages.image_type", readers: ["in.image_link", "in.own_property", "in.customer_sent_pref", "read.brain"], switches: ["IMAGE_LABEL_1115"], readerSwitches: [], fill: T("customer_image_records", 7, "kind") /* 11/21 L #480: 画像1枚ごとの種類の見出し */, owner: "作業員G", layer: "土台", next: "-" },
  { id: "in.own_property", stage: "in", name: "お客様の画像の物件名・号室を取り出し、こちらが送った物件と照合する（同じ部屋・同じ建物・分からない）", producer: "own-property-server → own-property-match（extractScreenshotProperty・matchOwnProperty）", key: "材料: お客様が送ってきた物件のうち、こちらが送った物件", readers: ["read.brain", "writer.reply", "in.image_link"], switches: [], readerSwitches: [], fill: T("customer_image_records", 7, "ours_property_name") /* 11/21 L #480: こちらが送った物件と照合できた割合 */, owner: "作業員G", layer: "土台", next: "ポータルの見出しの取り出し（in.portal_title）を試験で on" },
  { id: "in.portal_title", stage: "in", name: "ポータルの画面（SUUMO・HOME'S）の見出しから物件名（と号室）を取る・他社の画面は同じ部屋と言い切らない", producer: "own-property-match.portalTitleProperty（OWN_PROPERTY_PORTAL_TITLE）", key: "ScreenshotProperty（via=portal_title）", readers: ["in.own_property", "in.image_link"], switches: ["OWN_PROPERTY_PORTAL_TITLE"], readerSwitches: [], fill: T("customer_image_records", 7, "name_via") /* 11/21 L #480: 物件名を見出しから取った（name_via=portal_title）割合 */, owner: "作業員G", layer: "細かさ", next: "ブレインの組の試験（q096,q174,q179,q325,q326,q330,q359,q419）で悪化0なら既定 on" },
  { id: "in.image_record", stage: "in", name: "お客様の画像1枚ごとの読み（種類・物件・照合・関連・聞いている事）を記録に残す（書き起こし・文・宛名は入れない）", producer: "customer-image-record-server（CUSTOMER_IMAGE_RECORD）← line-webhook の画像の後処理", key: "customer_image_records", readers: ["物件ごとの記録（property-thread・まだつないでいない）", "監査 audit-image-understanding"], switches: ["CUSTOMER_IMAGE_RECORD"], readerSwitches: [], fill: T("customer_image_records", 7), owner: "作業員G", layer: "土台", next: "on にして1週間の行を読む → property-thread の「お客様が送ってきた」へつなぐ（③）" },
  { id: "in.customer_sent_pref", stage: "in", name: "お客様が自分で送ってきた物件（画像・URL）の値を🌟の順位付けの好みの参考へ", producer: "customer-sent-property（CUSTOMER_SENT_PROPERTY）", key: "材料: お客様が自分で送ってきた物件（好みの参考）", readers: ["tool_rank.star"], switches: ["CUSTOMER_SENT_PROPERTY"], readerSwitches: [], fill: T("customer_image_records", 7, "property_name") /* 11/21 L #480: お客様が送ってきた物件の名前が読めた割合（好みの参考の元） */, owner: "作業員G・作業員K", layer: "連携", next: "-" },

  // ② ブレインの読み
  { id: "read.brain", stage: "read", name: "返信か AIX か・依頼ごとの道を決める（本質の帯）", producer: "app/lib/brain-core.ts", key: "meta.turn_contract", readers: ["conductor.focus", "writer.reply", "conductor.aix_desk"], switches: [], readerSwitches: [], fill: M("turn_contract"), owner: "統括役", layer: "土台", next: "TURN_CONTRACT_BRAIN を確かめる" },
  { id: "read.mindset", stage: "read", name: "お客様の状態（12の状態）・不安の向き・迷い・決め手の残り", producer: "brain（mindset・CUSTOMER_MINDSET）", key: "meta.customer_mindset", readers: ["writer.aix_second", "conductor.brief"], switches: ["CUSTOMER_MINDSET"], readerSwitches: [], fill: M("customer_mindset"), owner: "作業員21", layer: "細かさ", next: "12の状態の細分化（設計図 段1）を on にする試験" },
  { id: "read.turn_read", stage: "read", name: "一通の読み（主の要件・従・潜在）", producer: "brain（TURN_READ）", key: "meta.turn_read", readers: ["conductor.compose_plan"], switches: ["TURN_READ"], onWhen: { TURN_READ: ["on"] }, readerSwitches: ["COMPOSE_SENTENCE_PLAN"], fill: M("turn_read"), owner: "作業員14", layer: "細かさ", next: "TURN_READ=on の試験" },
  { id: "read.seven", stage: "read", name: "竹内さんの7つの欄と潜在の4欄", producer: "brain（BRAIN_SEVEN_FIELDS）", key: "meta.seven_read", readers: ["conductor.compose_plan"], switches: ["BRAIN_SEVEN_FIELDS"], readerSwitches: ["COMPOSE_SENTENCE_PLAN"], fill: M("seven_read"), owner: "作業員10", layer: "細かさ", next: "試験で on" },
  { id: "read.latent_five", stage: "read", name: "潜在の5段と下の種類", producer: "brain（LATENT_FIVE・LATENT_SUBKINDS）", key: "meta.latent_five", readers: ["conductor.compose_plan"], switches: ["LATENT_FIVE"], readerSwitches: ["COMPOSE_SENTENCE_PLAN"], fill: M("latent_five"), owner: "作業員J", layer: "細かさ", next: "作業員J の束1の試験" },
  { id: "read.now_later", stage: "read", name: "今の番の出力と後で果たす物を分ける", producer: "brain（BRAIN_NOW_LATER_FIRST）", key: "meta.now_vs_later", readers: ["conductor.brief"], switches: ["BRAIN_NOW_LATER_FIRST"], readerSwitches: [], fill: M("now_vs_later"), owner: "作業員16", layer: "連携", next: "試験で on" },
  { id: "read.ref", stage: "read", name: "お客様の言葉が指す物（どの物件・どの通）を解く", producer: "brain-core（REF_RESOLVE）", key: "meta.ref_resolve", readers: ["read.brain", "staff.ref_needs"], switches: ["REF_RESOLVE"], readerSwitches: [], fill: M("ref_resolve"), owner: "作業員16", layer: "土台", next: "試験で on" },
  { id: "read.uptake", stage: "read", name: "こちらの直前の送信の受け取られ方（刺さった点）", producer: "brain（BRAIN_OUR_SEND_UPTAKE）", key: "meta.our_send_uptake", readers: ["conductor.brief", "bridge.hooked_to_tool"], switches: ["BRAIN_OUR_SEND_UPTAKE"], readerSwitches: [], fill: M("our_send_uptake"), owner: "作業員16", layer: "連携", next: "刺さった点を AIX ツールの🌟へ渡す配線（bridge.hooked_to_tool）" },
  { id: "read.depth", stage: "read", name: "読む深さ（浅い・普通・深い）", producer: "brain-depth（BRAIN_DEPTH_V2）", key: "meta.brain_depth", readers: ["conductor.allocation"], switches: [], readerSwitches: ["CONDUCTOR_ALLOCATION"], fill: M("brain_depth"), owner: "作業員4", layer: "細かさ", next: "BRAIN_DEPTH_V2 の試験" },
  { id: "read.on_hand", stage: "read", name: "手元の材料（スタッフが確かめた結果・送れる候補・見積の金額）", producer: "material-on-hand（MATERIAL_ON_HAND）", key: "meta.material_on_hand", readers: ["conductor.brief", "sent.task_result"], switches: ["MATERIAL_ON_HAND"], readerSwitches: [], fill: M("material_on_hand"), owner: "作業員22", layer: "土台", next: "試験で shadow" },
  { id: "read.facts", stage: "read", name: "事実の帳面（いつ・どこから）と帳面の食い違い", producer: "customer-fact-ledger（FACT_LEDGER_THREE）", key: "材料: 確かな事実の帳面", readers: ["read.brain"], switches: [], readerSwitches: [], fill: T("customer_fact_ledger", 7) /* 2026-11-21 作業員K2: L の表に fill だけ書き足し（統括役の決め (b)）・#479 の「物件ごとの事実の食い違い」の元。前の注（作業員L）: 材料の塊（meta に残らない） */, owner: "作業員1", layer: "土台", next: "FACT_LEDGER_THREE の試験" },
  { id: "read.situation_now", stage: "read", name: "今の状況の記録（送った事・確認した事・前の項目と答えたか・開いている約束・要件・この番で送った所まで・食い違い・id 付き）", producer: "situation-now.buildSituationNow（BRAIN_SITUATION_NOW）＋要件は作業員M の ask-ledger", key: "meta.situation_now", readers: ["next.situation_grasp", "conductor.brief"], switches: ["BRAIN_SITUATION_NOW"], readerSwitches: [], fill: M("situation_now.sent"), owner: "作業員L（要件は作業員M・next_send は作業員I）", layer: "土台", next: "11/18 既定 shadow（記録だけ）・ASK_LEDGER も shadow 以上で要件の欄が入る・書き手と AIX に渡すのは試験の後" },
  { id: "read.timeline", stage: "read", name: "時系列の帳面（お客様の時の言葉を言った日で直した日付・カレンダーの内覧と約束の予定）", producer: "situation-timeline（BRAIN_SITUATION_TIMELINE）", key: "meta.situation_now.timeline", readers: ["read.brain", "next.situation_grasp"], switches: ["BRAIN_SITUATION_TIMELINE"], readerSwitches: [], fill: M("situation_now.timeline"), owner: "作業員L", layer: "土台", next: "11/15 既定 on（16問×3回で悪化0）・次は書き手・AIX・最終チェックが同じ関数を読む" },
  // 2026-11-23 作業員L（統括役の決め・明日の夜の組の前の確かめ）: スイッチに地図の行が無く、試験の「当たる問題だけ積む」（exam-filled）が当たりを選べなかった
  { id: "read.timeline_wide", stage: "read", name: "時系列の帳面の時の言葉を窓の外のお客様の発言40通からも（入居の時期など）", producer: "brain-core（SITUATION_TIMELINE_WIDE・お客様の発言 40通を1回読む）", key: "meta.situation_now.timeline.words", readers: ["read.brain", "conductor.brief"] /* 2026-11-24 作業員A（#674）: BRIEF_READ_EXTRA=on で指示書の extra.time_words */, switches: ["SITUATION_TIMELINE_WIDE"], readerSwitches: [], fill: M("situation_now.timeline.words"), owner: "作業員L", layer: "連携", next: "既定 off。試験の組み直し（exam-situation-now）は窓 20通のまま＝書き手の段では効かない。ブレインの段で off/on" },
  { id: "read.sent_full", stage: "read", name: "送った物件の件数の切れの直し（取得20件→重複除けで18〜19件・新しい順に詳しく・前は短く）", producer: "sent-props-text（SENT_PROPS_FULL）", key: "材料: すでに送付済みの物件", readers: ["read.brain"], switches: ["SENT_PROPS_FULL"], readerSwitches: [], fill: T("sent_properties", 7, "property_name") /* 2026-11-21 作業員K2: fill だけ書き足し・#479 の「物件ごとの事実（何を送ったか）」の元 */, owner: "作業員L", layer: "土台", next: "11/18 既定 count（見出しの件数だけ全部）・on（それより前の行）は試験の版" },
  { id: "read.exchange", stage: "read", name: "前に送った文の中身の照らし合わせ（聞いた・約束・誘い・送った物件・伝えた事実・AIX と、お客様が答えたか）", producer: "exchange-ledger.buildExchangeLedger（our-part-types）", key: "材料: やり取りの照らし合わせの残り", readers: ["read.brain", "conductor.intake"], switches: ["CONDUCTOR_EXCHANGE_LEDGER_BRAIN"], readerSwitches: [], fill: M("situation_now.our_items") /* 11/21 L #481: 照らし合わせの残りは今の状況の記録の our_items に入る */, owner: "作業員4・作業員L", layer: "連携", next: "作ってあるのに off＝situation_now の 済んだ事・未確定の事 に同じ関数で入れる（作業員I の継ぎ目⑤と同じ欄）" },
  { id: "read.overdue_promises", stage: "read", name: "期限を過ぎて果たしていないこちらの約束（種類・約束した日・期限・何日過ぎたか）", producer: "promise-drop-watch-server.overduePromisesFor・conductor-overdue-promises.overduePromisesLine", key: "材料: 期限を過ぎたこちらの約束", readers: ["conductor.intake"], switches: ["CONDUCTOR_OVERDUE_PROMISES"], readerSwitches: [], fill: T("cron_run_logs", 1, "result_json", { cron_name: "promise-drop-watch" }) /* 11/21 L #481: 同じ線の朝の数え（promise-drop-watch）の記録 */, owner: "作業員N・作業員L", layer: "連携", next: "既定 on（作業員G 11/21）。使われたかは判断の記録の digest の op（#659・audit-overdue-use の conductor_use:overdue_promises:*）" },
  // 2026-11-23 作業員L（統括役の頼み・作業員A の統括の受け持ち表「決めに行く」の持つの段）: 申込予測（apply-readiness・決まった計算）が番ごとに作られ、ブレインの入力に入っているか。
  //   数えは見張りの行の materials.brain.blocks.chars.applyReadiness（ブレインの入力に入った字数・0 は控えない）。分母は7日の見張りの番（ブレインの走らない番も入る＝割合は低めに出る）
  { id: "read.apply_readiness", stage: "read", name: "申込予測（申込が近い合図の数・点数・段＝決まった計算）をブレインの入力に", producer: "apply-readiness.detectApplyReadiness・buildApplyReadinessBrainNote（brain-core の番ごと）", key: "材料: 申込の近さ（ブレインの入力の applyReadiness の塊）", readers: ["read.brain"], switches: [], readerSwitches: [], fill: T("line_watch_turns", 7, "materials->brain->blocks->chars->applyReadiness", { ...REOPEN_OUT, ...APPLY_HOT_WHERE } /* 2026-12-10 作業員D（統括役の決め）: 地図は段の表を読めない所（台本・cron）でも数えるので、スイッチを見ずにいつも hot の番だけで割る（APPLY_READINESS_LEVEL_MARK は all で全部の番に段が残る）*/) /* 2026-12-09 作業員D（#678）: 塊は hot の番だけ作る＝全部の番で割ると「空が多い」に見えていた（17%＝32/183）。APPLY_READINESS_LEVEL_MARK の時は hot の番だけで割る */, owner: "作業員L", layer: "連携", next: "書き手の側（generate-reply の applyReadinessNote・申込が近い時だけ）は見張りの行に控えが無い＝届いたかを測る口が無い" },
  { id: "read.estimate_records", stage: "read", name: "送った御見積書の記録（物件・号室・初期費用・前の見積の金額）", producer: "estimate-records-block（BRAIN_ESTIMATE_RECORDS）", key: "材料: 送った御見積書（記録）", readers: ["read.brain"], switches: ["BRAIN_ESTIMATE_RECORDS"], readerSwitches: [], fill: T("estimate_records", 7) /* 2026-11-21 作業員K2: fill だけ書き足し・#479 の「物件ごとの事実の初期費用（前の見積の金額）」の元。前の注: AIX【見積書送る】37回/30日は estimate_sent が立たない */, owner: "作業員L", layer: "連携", next: "試験で悪化0を確かめて on" },
  { id: "read.material_clash", stage: "read", name: "材料どうしの食い違いの見張り（記録だけ）", producer: "material-clash（BRAIN_MATERIAL_CLASH）", key: "meta.material_clash", readers: ["next.measure", "conductor.brief"] /* #674: BRIEF_READ_EXTRA=on で extra.clash */, switches: ["BRAIN_MATERIAL_CLASH"], readerSwitches: [], fill: M("material_clash"), owner: "作業員L", layer: "連携", next: "本番で shadow（プロンプトは変えない）" },
  // 2026-11-24 作業員A（#675 の続き・統括役の決め）: ブレインの入力だけだった材料（32行）を1本の口で統括の指示書に（名前・字数・要点24字・LLM の入力は変えない）
  { id: "read.material_index", stage: "read", name: "材料の目録（その番のブレインの入力に有った材料の名前・字数・要点）", producer: "conductor-material-index.buildMaterialIndex（brain-core・CONDUCTOR_MATERIAL_INDEX）", key: "meta.conductor_brief.extra.materials", readers: ["conductor.brief"], switches: ["CONDUCTOR_MATERIAL_INDEX", "MATERIAL_INDEX_GAP"], readerSwitches: [], fill: M("conductor_brief.extra.materials"), owner: "作業員A", layer: "連携", next: "既定 on（記録だけ）。本番で目録が入った番と判断の記録の書き込みの時間を朝に見る（効き目は統括が目録を判断に使う部品を作ってから）" },
  { id: "read.judge_basis", stage: "read", name: "判断の根拠のメモ（深さ・重点・優先・順番・目的）", producer: "brain（BRAIN_JUDGE_BASIS）", key: "meta.judge_basis_rec", readers: ["next.measure", "conductor.brief"] /* #674: on の時の meta.judge_basis は aim が前から読む・shadow の rec は BRIEF_READ_EXTRA=on で extra.basis */, switches: ["BRAIN_JUDGE_BASIS"], readerSwitches: [], fill: M("judge_basis_rec"), owner: "作業員L", layer: "細かさ", next: "--majority で悪化0を確かめてから shadow（11/15 試験で本質の道 7→4）" },

  { id: "read.route_map", stage: "read", name: "申込までの地図の駅（決定論の位置）", producer: "apply-route-map（APPLY_ROUTE_MAP）", key: "材料: 申込までの地図", readers: ["read.brain"], switches: ["APPLY_ROUTE_MAP"], readerSwitches: [], fill: M("apply_route.node") /* 11/21 L #481: 作業員M の APPLY_ROUTE_RECORD（既定 on）が meta に駅を残す */, owner: "作業員7", layer: "土台", next: "地図の駅を状況の記録の欄に" },
  { id: "read.route_substate", stage: "read", name: "駅の中の細かい状態（送った・反応待ち・刺さらず・候補切れ）", producer: "apply-route-map（APPLY_ROUTE_SUBSTATE）", key: "材料: 駅の中の状態", readers: ["read.brain"], switches: ["APPLY_ROUTE_SUBSTATE"], readerSwitches: [], fill: M("apply_route.substate") /* 11/21 L #481: 同じく駅の中の状態
      2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）: 凍結（11/12）・off のまま・道は下の3行（read.substate_chain・read.substate_fact・read.substate_near）。
      この行の作る側は網を読まない（駅の候補の一覧を出すだけ＝subNet なし）。fill は記録の apply_route.substate（材料に入った印は material_marks.route_substate） */, owner: "作業員7", layer: "細かさ", next: "束5 の試験（設計図 追記2）" },
  // 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「道ごとに行を分ける」）: 判断の前に網を読む道ごとに 持つ（分母）→届く（material_marks の印）。brain-core は直さない（印は今ある物）
  { id: "read.substate_chain", stage: "read", name: "連鎖の見立ての1行に今の番の細かい状態が届く（駅＋状態の型: hearing＋予算超え・hearing＋審査の心配）", producer: "chain-patterns.chainInsightLine（brain-core・CHAIN_INSIGHT_LINE・本番は段の表で all）", key: "材料: 連鎖の見立ての1行（状態:<id>）", readers: ["read.brain"], switches: ["CHAIN_INSIGHT_LINE"], readerSwitches: [], fill: M("material_marks.chain_insight") /* 印は見立ての1行の字数（brain-core）・分母の番は必ず状態入りの1行 */, denomWhere: SUBSTATE_CHAIN_DENOM, subNet: ["v1固定"] /* SUBSTATE_CONTEXT=on の時だけ前提つき（env の網） */, owner: "作業員W2", layer: "連携", next: "網 v2 の off／on の試験の後に網をそろえるか決める（今の番の網 v1 固定・記録の状態は env の網）" },
  { id: "read.substate_fact", stage: "read", name: "駅の中の細かい状態を事実の1行だけ（目的・狙いは書かない・凍結の候補の一覧と同じ番には出さない）", producer: "substate-fact.substateFactLine（brain-core・SUBSTATE_FACT_LINE）", key: "材料: 細かい状態の事実の1行", readers: ["read.brain"], switches: ["SUBSTATE_FACT_LINE"], readerSwitches: [], fill: M("material_marks.substate_fact") /* 印は1行の字数 */, denomWhere: SUBSTATE_HAS_DENOM, subNet: ["env"], owner: "作業員W2", layer: "連携", next: "off のまま（凍結に触れる・統括役の確かめが要る＝段上げの候補にしない・#2108 12/30）" },
  { id: "read.substate_near", stage: "read", name: "入口の意見の近い番を今の番の駅と細かい状態の重みで並べ直す（材料の1行が替わった番だけ印）", producer: "near-map-key.nearOpinionAtTake（brain-core の受け取り・NEAR_MAP_KEY）", key: "材料: 入口の意見の近い番の1行（並べ直し）", readers: ["read.brain"], switches: ["CONDUCTOR_NEAR_OPINION", "NEAR_MAP_KEY"], readerSwitches: [], fill: M("material_marks.near_map_key") /* 印は1行が替わった番だけ 1・分母は持つの印 near_map_sub（#1890 の次の手 12/30） */, denomWhere: NEAR_SUB_DENOM, subNet: ["v2固定", "llm"] /* 今の番は網 v2 固定（12/30 から）・表の行は LLM の札＋網 v2 */, owner: "作業員W2", layer: "連携", next: "試験の off／on（nmk1890s）の後に段で上げる（#1890）" },
  { id: "read.aims_after", stage: "read", name: "道の後に目的・中期を決まった計算で（TURN_AIMS_AFTER・返信の番だけ）", producer: "turn-aims-after.metaWithTurnAimsAfter（generate-reply の中で作る）", key: "書き手の受け渡し（conductor-handoff の decided）", readers: ["conductor.compose_plan"], switches: ["TURN_AIMS_AFTER"], readerSwitches: ["CONDUCTOR_HANDOFF"], fill: M("turn_aims_after") /* 11/21 L: 作業員M の APPLY_ROUTE_RECORD（既定 on）が同じ計算（deriveTurnAimsAfter）で meta に残す */, denomWhere: AIMS_TURN_DENOM, owner: "作業員7", layer: "連携", next: "届いた数を [turn-aims-after] のログから数える（状況の記録に入れる）" },
  { id: "read.topic_state", stage: "read", name: "話題の済み・開き（答えていない問い）", producer: "conductor-topic-state（CONDUCTOR_TOPIC_STATE）", key: "材料: 話題", readers: ["read.brain"], switches: ["CONDUCTOR_TOPIC_STATE"], readerSwitches: [], fill: M("material_marks.topic_state_checked") /* 11/21 L: 材料の1行を足した印（字数・数だけ・既定 on）
      2026-12-25 作業員W2（#992・統括役の決め）: 旧の印 topic_state は「古い所があって1行を足した番」だけ＝本番 7日で 3/43（届いていないのではなく古い所が少ない）。
      確かめが動いた番の印 topic_state_checked（brain-core・1行を足したかに依らない）で道を測る。1行を足した番の数は今まで通り material_marks.topic_state */, denomWhere: { test: (m) => typeof m.closing_strategy === "string" && m.closing_strategy.trim() !== "", why: "話題の確かめは前の全体分析（closing_strategy）がある番だけ動く（brain-core の strategy-freshness）" }, owner: "作業員4", layer: "細かさ", next: "試験で on" },
  { id: "read.fact_ledger3", stage: "read", name: "事実の帳面3つ（一次・まとめ・食い違い）", producer: "customer-fact-ledger（FACT_LEDGER_THREE）", key: "材料: 確かな事実の帳面", readers: ["read.brain"], switches: ["FACT_LEDGER_THREE"], readerSwitches: [], fill: T("customer_fact_ledger", 7) /* 2026-11-21 作業員K2: fill だけ書き足し・#479 の「物件ごとの事実の食い違い」の元 */, owner: "作業員1", layer: "土台", next: "状況の記録の元に" },
  { id: "read.now_fulfillable", stage: "read", name: "今果たせる約束（手元に結果がある約束）", producer: "situation-now（SITUATION_NOW_FULFILLABLE）", key: "材料: 今果たせる約束", readers: ["read.brain"], switches: ["SITUATION_NOW_FULFILLABLE"], readerSwitches: [], fill: M("material_marks.now_fulfillable") /* 11/21 L: 材料の1行を足した印（字数・数だけ・既定 on） */, owner: "作業員1", layer: "連携", next: "約束の完了の結び付けとつなぐ" },
  { id: "read.staff_hand", stage: "read", name: "スタッフの手元（確かめた結果・送れる候補）", producer: "staff-hand（BRAIN_STAFF_HAND）", key: "材料: スタッフの手元", readers: ["read.brain"], switches: ["BRAIN_STAFF_HAND"], readerSwitches: [], fill: T("property_pickups", 7, undefined, { status: "pending" }) /* 2026-11-21 作業員K2: fill だけ書き足し・#479 の「なぜ選んだか（送れる候補）」の元 */, owner: "作業員22", layer: "土台", next: "案A の結果とつなぐ" },
  { id: "read.promise_read", stage: "read", name: "約束の読み（1つにした読み手）", producer: "promise-read（PROMISE_READ_UNIFIED）", key: "材料: 約束", readers: ["read.brain","writer.aix_second"], switches: ["PROMISE_READ_UNIFIED"], readerSwitches: [], fill: M("situation_now.promises_open") /* 11/21 L #481: 約束の読みの元の事実（送った事の約束の行）が今の状況の記録の開いている約束に入る */, owner: "作業員25", layer: "連携", next: "約束の読み手が7つある（line-watch-turn・promise-read・second-message-materials・aix-second-link・customer-fact-ledger・override-demote・promise-queue）＝1つに" },
  { id: "read.ack_confirm", stage: "read", name: "了承の番は約束を果たす AIX の道のまま（ACK_CONFIRM_AIX_PATH）", producer: "repeat-brain-align", key: "材料: 今の番の1行", readers: ["read.brain"], switches: ["ACK_CONFIRM_AIX_PATH"], readerSwitches: [], fill: M("material_marks.ack_confirm") /* 11/21 L: 材料の1行を足した印（字数・数だけ・既定 on） */, denomWhere: ACK_TURN_DENOM, owner: "作業員D", layer: "連携", next: "材料の食い違い（q091）の直し" },
  { id: "read.promise_order", stage: "read", name: "約束を果たす順（promise-queue・PROMISE_FULFIL_ORDER はコードに無い名前）", producer: "promise-queue", key: "材料: 約束の順", readers: ["read.brain"], switches: [], readerSwitches: [], fill: T("aix_action_items", 7, undefined, { resolution_note: "like:rule:promise_queue%" }) /* 11/21 L #481: 約束の並びが立てた次の要対応 */, owner: "作業員7", layer: "細かさ", next: "-" },
  { id: "staff.overdue", stage: "staff", name: "期日を過ぎた約束の知らせ（AIX_OVERDUE_REMIND）", producer: "aix-overdue-remind", key: "通知", readers: ["スタッフ"], switches: ["AIX_OVERDUE_REMIND"], readerSwitches: [], fill: T("cron_run_logs", 7, "result_json->overdue_sent", { cron_name: "staff-todo-list" }) /* 2026-11-21 作業員M（#482）: staff-todo-list の便のうち知らせ直しを送った便の割合（AIX_OVERDUE_REMIND=on の時だけ入る） */, owner: "作業員1", layer: "連携", next: "約束の id と結んだ期日で知らせる" },
  { id: "staff.promise_drop", stage: "staff", name: "約束の取りこぼしの見張り（ピックアップ・確認を約束して期限を過ぎても物件・確認の結果が届いていない会話・1日1回）", producer: "promise-drop-watch（PROMISE_DROP_WATCH・既定は記録だけ）", key: "cron_run_logs.promise-drop-watch（朝 5:25 の数え）・staff-todo-list の promise_drop_sent（送った便）", readers: ["スタッフ"], switches: ["PROMISE_DROP_WATCH"], onWhen: { PROMISE_DROP_WATCH: ["on", "shadow", ""] }, readerSwitches: [], fill: T("cron_run_logs", 2, "result_json", { cron_name: "promise-drop-watch" }) /* 2026-11-21 作業員L（#435）: 朝の数えの記録（記録だけの間も入る）。送ったかは staff-todo-list の result_json の promise_drop_sent */, owner: "作業員L", layer: "連携", next: "竹内さんの OK の後に PROMISE_DROP_WATCH=on（グループに出す）" },
  // ③ 統括
  { id: "conductor.intake", stage: "conductor", name: "入口の統括（表→背景→重点・近い番）", producer: "conductor-intake（CONDUCTOR_INTAKE）", key: "meta.conductor_intake", readers: ["conductor.focus"], switches: ["CONDUCTOR_INTAKE"], readerSwitches: [], fill: M("conductor_intake"), owner: "作業員4", layer: "連携", next: "shadow を本番で", clock: INTAKE_SHARED_CLOCK },
  { id: "conductor.lessons", stage: "conductor", name: "統括の学び（試験と本番の外れの型となぜ）を入口の統括に", producer: "conductor-lessons-server.loadConductorLessons（CONDUCTOR_LESSONS・既定 shadow＝記録だけ）", key: "meta.conductor_lessons（読んだ学びの id・digest の ls）", readers: ["conductor.intake"], switches: ["CONDUCTOR_LESSONS"], readerSwitches: [], fill: M("conductor_lessons.ids"), supplyMin: { table: "conductor_lessons", where: { is_current: true }, min: 10, why: "本番は今の学びが10行未満の間は読まない" }, owner: "作業員L・作業員H", layer: "連携", next: "本番は今の行が10未満の間は読まない・似ている度合い 0.62 未満は読まない（CONDUCTOR_LESSONS_MIN_SIM）。試験は1行から" },
  { id: "conductor.focus", stage: "conductor", name: "重点（この番で一番大切にする事）", producer: "conductor-focus（CONDUCTOR_FOCUS）", key: "meta.conductor_focus", readers: ["conductor.compose_plan", "writer.reply"], switches: ["CONDUCTOR_FOCUS"], readerSwitches: ["COMPOSE_SENTENCE_PLAN"], fill: M("conductor_focus"), owner: "作業員5", layer: "連携", next: "重点が書き手で使われたかの印（decided-use）", decided: "focus" },
  { id: "conductor.near", stage: "conductor", name: "近い竹内さんの番の意見", producer: "conductor-near（CONDUCTOR_NEAR_OPINION）", key: "meta.near_opinion", readers: ["read.brain", "conductor.compose_plan"], switches: ["CONDUCTOR_NEAR_OPINION"], readerSwitches: ["COMPOSE_DECIDED"], fill: M("near_opinion"), owner: "作業員4", layer: "連携", next: "COMPOSE_DECIDED の試験" },
  { id: "conductor.check_order", stage: "conductor", name: "判断の順番の型と場面×状態の優先の行", producer: "check-order-wire（CHECK_ORDER_TABLE）", key: "meta.check_order", readers: ["conductor.allocation", "conductor.brief"], switches: ["CHECK_ORDER_TABLE"], readerSwitches: [], fill: M("check_order"), owner: "作業員16・作業員I", layer: "細かさ", next: "作業員I の統括の判断の表とこの行を1つに" },
  { id: "conductor.allocation", stage: "conductor", name: "番ごとの部品の配分（深さ・費用の上限）", producer: "conductor-allocation（CONDUCTOR_ALLOCATION）", key: "meta.conductor_allocation", readers: ["next.measure"], switches: ["CONDUCTOR_ALLOCATION"], readerSwitches: [], fill: M("conductor_allocation"), owner: "作業員22", layer: "連携", next: "shadow を本番で" },
  { id: "conductor.brief", stage: "conductor", name: "統括の指示書（具体の一覧・疑いの印・確かさ）", producer: "conductor-brief（CONDUCTOR_BRIEF）", key: "meta.conductor_brief", readers: ["writer.reply", "conductor.compose_roles"], switches: ["CONDUCTOR_BRIEF"], readerSwitches: ["COMPOSE_BRIEF_ROLES"], fill: M("conductor_brief"), owner: "作業員22", layer: "連携", next: "shadow を本番で", decided: "push_strength" },
  { id: "conductor.combo", stage: "conductor", name: "何通・どの順・各通の受け持ち（返信と AIX の組）", producer: "conductor-combine（CONDUCTOR_COMBINE）", key: "meta.two_message_plan", readers: ["writer.reply", "writer.aix_second"], switches: ["CONDUCTOR_COMBINE"], readerSwitches: [], fill: M("two_message_plan"), owner: "作業員7", layer: "連携", next: "違う番の planFromMeta を直してから on（aix_second の宿題）", decided: "combo_order" },
  // 2026-11-30 作業員A（統括役の決め: 受け持ち表の 今どこ の「使う」は統括の行に）: 統括の指示書が今どこ（駅と要る情報の埋まり＝info-fill-map）を読んで missing.node に置いた印
  { id: "conductor.brief_now", stage: "conductor", name: "統括の指示書が今どこ（今の駅・要る情報の埋まり）を読んだ印", producer: "conductor-brief（inputs.info → missing.node・keys）", key: "meta.conductor_brief.missing", readers: ["writer.reply", "conductor.compose_roles"], switches: ["CONDUCTOR_BRIEF"], readerSwitches: [], fill: M("conductor_brief.missing.node"), owner: "作業員A", layer: "連携", next: "指示書の missing が書き手の欄に届いているかを delivery_check で見る" },
  { id: "conductor.aims", stage: "conductor", name: "この番の目的・中期の狙い・仕込み", producer: "turn-aims-after（TURN_AIMS_AFTER・既定 on）＝道が決まった後の状態の表の狙い（旧のブレインの欄 BRAIN_TURN_AIMS は凍結・既定 off）", key: "meta.turn_aims_after（文の統括へは conductor-handoff が metaWithTurnAimsAfter で渡す）", readers: ["conductor.compose_plan"], switches: ["TURN_AIMS_AFTER"], readerSwitches: ["CONDUCTOR_HANDOFF"], fill: M("turn_aims_after") /* 2026-11-23 作業員L（統括役の頼み・作業員A の受け持ち表）: 作り手を凍結した BRAIN_TURN_AIMS から既定 on の TURN_AIMS_AFTER に */, denomWhere: AIMS_TURN_DENOM, owner: "作業員7", layer: "連携", next: "全体の統括（お客様ごとの計画）に束ねる" },
  { id: "conductor.our_side", stage: "conductor", name: "こちら側の帳面（開いている約束・送った物件・見積・内覧）を文へ", producer: "conductor-our-side（OUR_SIDE_TO_COMPOSE）", key: "meta.our_side_note", readers: ["conductor.compose_plan"], switches: ["OUR_SIDE_TO_COMPOSE"], readerSwitches: ["COMPOSE_SENTENCE_PLAN"], fill: M("our_side_note"), owner: "作業員4", layer: "連携", next: "試験で on" },
  { id: "conductor.aix_desk", stage: "conductor", name: "AIX の統括（どのボタン×ピッカー・差し戻し）", producer: "aix-commander（AIX_DESK_COMMAND）", key: "meta.aix_desk", readers: ["read.brain", "writer.aix_first"], switches: ["AIX_DESK_COMMAND"], readerSwitches: [], fill: M("aix_desk"), denomWhere: { test: (m) => m.reply_mode === "aix" && typeof m.action === "string" && m.action.trim() !== "", why: "AIX の統括はブレインが AIX と決めた番（replyMode === \"aix\" かつ finalAix あり）だけ動く（brain-core・11/30 統括役: UPTAKE_TO_AIX_DESK の効きが映るように）" }, owner: "作業員1・作業員I", layer: "連携", next: "-" , decided: "next_send" },
  { id: "conductor.compose_plan", stage: "conductor", name: "文の統括の1文ずつの設計図（役目・何を・どうやって）", producer: "compose-sentence-plan（COMPOSE_SENTENCE_PLAN）", key: "書き手の注記: 設計図", readers: ["writer.reply"], switches: ["COMPOSE_SENTENCE_PLAN"], readerSwitches: [], fill: T("line_watch_turns", 7, "materials->reply->compose_plan", REOPEN_OUT) /* 2026-11-21 作業員M（#483）: WATCH_COMPOSE_PLAN（11/21 から既定 on・=off で止める）の控え */, owner: "作業員10", layer: "連携", next: "書き手で使われたかの印", decided: "writer_roles" },
  { id: "conductor.compose_roles", stage: "conductor", name: "指示書の欄を文の役目ごとに書き手へ", producer: "compose-brief-roles（COMPOSE_BRIEF_ROLES）", key: "書き手の注記: 役目ごと", readers: ["writer.reply"], switches: ["COMPOSE_BRIEF_ROLES"], readerSwitches: [], fill: T("line_watch_turns", 7, "materials->reply->compose_plan->note->roles", REOPEN_OUT) /* 2026-11-21 作業員M（#483）: 役目ごとの注記の控え（WATCH_COMPOSE_PLAN・既定 on） */, owner: "作業員22", layer: "連携", next: "CONDUCTOR_BRIEF と一緒に試験", decided: "writer_roles" },
  { id: "conductor.delivery", stage: "conductor", name: "決めた事が書き手まで届いたかの記録", producer: "delivery-check（DELIVERY_CHECK）", key: "meta.delivery_check", readers: ["next.measure"], switches: ["DELIVERY_CHECK"], readerSwitches: [], fill: M("delivery_check"), owner: "作業員22", layer: "連携", next: "shadow を本番で（記録だけ）" },

  // ④ RAG
  { id: "rag.reply_examples", stage: "rag", name: "返信の手本（ai_reply_examples）を場面で引く", producer: "generate-reply の手本の RAG", key: "書き手の材料: 手本", readers: ["writer.reply"], switches: [], readerSwitches: [], fill: { src: "rag", name: "reply_examples" }, owner: "作業員H", layer: "土台", next: "作業員H の RAG の見張りとつなぐ", decided: "rag_pick" },
  { id: "rag.knowledge", stage: "rag", name: "ナレッジ（ai_reply_knowledge）を引く", producer: "generate-reply のナレッジの RAG", key: "書き手の材料: ナレッジ", readers: ["writer.reply", "read.brain"], switches: [], readerSwitches: [], fill: { src: "rag", name: "knowledge" }, owner: "作業員H", layer: "土台", next: "作業員H の RAG の見張りとつなぐ", decided: "rag_pick" },
  { id: "rag.takeuchi", stage: "rag", name: "竹内さんの手本（match_takeuchi_compose）", producer: "takeuchi-compose の RAG", key: "書き手の材料: 竹内さんの手本", readers: ["writer.reply"], switches: ["BRAIN_COMPOSE_BLUEPRINT"] /* 2026-11-28 作業員L（#557）: 引くのは文の指示役（BRAIN_COMPOSE_BLUEPRINT・既定 off）の中だけ＝off の間は呼ばれない */, readerSwitches: [], fill: { src: "rag", name: "takeuchi_compose" }, owner: "作業員H", layer: "土台", next: "作業員H の RAG の見張りとつなぐ", decided: "rag_pick" },
  { id: "rag.winning", stage: "rag", name: "勝ちパターン（winning_patterns）", producer: "brain-core の勝ちパターン", key: "meta.winning_pattern", readers: ["writer.reply", "writer.aix_second"], switches: [], readerSwitches: [], fill: M("winning_pattern"), owner: "作業員H", layer: "土台", next: "-", decided: "rag_pick" },
  { id: "rag.aix_examples", stage: "rag", name: "AIX の手本（AIX の文の手本・カード）", producer: "aix-template-generate の手本", key: "AIX の書き手の材料", readers: ["writer.aix_second"], switches: [], readerSwitches: [], fill: { src: "rag", name: "aix_examples" }, owner: "作業員H", layer: "土台", next: "作業員H の RAG の見張りとつなぐ", decided: "rag_pick" },
  { id: "rag.near_focus", stage: "rag", name: "近い番の重点（conductor_turn_vectors・match_conductor_focus）", producer: "conductor-focus-server", key: "meta.conductor_focus.near", readers: ["conductor.focus"], switches: ["CONDUCTOR_FOCUS"], readerSwitches: [], fill: M("conductor_focus.near"), denomWhere: FOCUS_RAN_DENOM, owner: "作業員5・作業員H", layer: "連携", next: "-", decided: "rag_pick" },

  // ⑤ 書き手
  { id: "writer.reply", stage: "writer", name: "返信の文を書く（本質の帯・設計図・手本）", producer: "app/api/generate-reply", key: "下書き（suggested_reply）", readers: ["check.final"], switches: [], readerSwitches: [], fill: T("line_watch_turns", 7, "draft_first") /* 2026-11-22 作業員M: 番ごとの最初の下書き（見張りの行） */, owner: "作業員9", layer: "土台", next: "決めた事が文で使われたかの印（decided-use）" },
  { id: "writer.situation", stage: "writer", name: "書き手への今の状況（時の言葉の日付・これからの内覧・開いている約束・確かめた結果）", producer: "situation-now.situationWriterNote（SITUATION_WRITER_NOTE）", key: "書き手の注記: 今の状況", readers: ["writer.reply"], switches: ["SITUATION_WRITER_NOTE", "BRAIN_SITUATION_NOW"], readerSwitches: [], fill: T("line_watch_turns", 7, "materials->reply->compose_plan->note->situation") /* 2026-11-22 作業員M: 書き手への注記の控え（WATCH_COMPOSE_PLAN・既定 on／中身は SITUATION_WRITER_NOTE=on の時だけ） */, owner: "作業員L", layer: "連携", next: "11/18 既定 on（下書きまで10問×2回で悪化0）" },
  { id: "writer.timeline_promises", stage: "writer", name: "書き手への今の状況に、時系列の帳面の約束（その日の約束・カレンダーの終日の【必ず】）も", producer: "situation-now.situationWriterNote（SITUATION_WRITER_TIMELINE_PROMISES）", key: "書き手の注記: 今の状況の約束の行（数は meta.situation_now.timeline.promises）", readers: ["writer.reply"], switches: ["SITUATION_WRITER_TIMELINE_PROMISES"], readerSwitches: ["SITUATION_WRITER_NOTE"], fill: M("situation_now.timeline.promises"), owner: "作業員L", layer: "連携", next: "既定 off。試験の組み直しはカレンダーの【必ず】を今の is_done で読む＝後で済みの約束はその番でも済みに見える（効く問題が 319問中6問）" },
  { id: "writer.aix_first", stage: "writer", name: "AIX の1通目（テンプレート・ピッカーの文）", producer: "app/api/aix/action", key: "aix_usage_logs.generated_text", readers: ["sent.aix_usage"], switches: [], readerSwitches: [], fill: T("aix_usage_logs", 7, "generated_text"), owner: "作業員1", layer: "土台", next: "-" },
  { id: "writer.aix_second", stage: "writer", name: "AIX の2通目（✨・材料→訴求の判断→書き手→締め）", producer: "app/api/aix-template-generate", key: "AIX の2通目の文", readers: ["sent.aix_usage"], switches: ["SECOND_MSG_MATERIALS", "AIX_SECOND_APPEAL_JUDGE"], readerSwitches: [], fill: T("aix_generate_log", 7, "generated_text", { "conditions_snapshot->>source": "aix-template-generate" }) /* 2026-11-22 作業員M: 2通目（テンプレートの生成）は aix_generate_log に1行ずつ残っている（9/18 から） */, owner: "作業員25", layer: "連携", next: "2通目に届いていない欄（NOT_YET_TO_AIX_SECOND）を順に" },

  // ⑥ 最終チェック
  { id: "check.final", stage: "check", name: "送る前の確かめ・書き直し（誤った事実・決まりの線だけ）", producer: "app/lib/final-check.ts", key: "最終チェックの記録", readers: ["sent.messages"], switches: [], readerSwitches: [], fill: { src: "none", why: "最終チェックの結果は llm_usage_logs と画面だけ" }, owner: "作業員9", layer: "連携", next: "決めた事を最終チェックが消した印（decided-use の check_dropped）" },

  // ⑦ 送った物の記録
  { id: "sent.messages", stage: "sent", name: "スタッフが送った文（書き手 takeuchi／employee）", producer: "send-line-message", key: "messages.staff_writer", readers: ["next.measure", "read.brain"], switches: [], readerSwitches: [], fill: T("messages", 1, "staff_writer", { sender: "staff" }), owner: "統括役", layer: "土台", next: "-" },
  { id: "sent.aix_usage", stage: "sent", name: "送った AIX（種類・ピッカー・物件名・状態）", producer: "log-aix-usage", key: "aix_usage_logs", readers: ["next.ledger", "tool_react.sent_props"], switches: [], readerSwitches: [], fill: T("aix_usage_logs", 7, "property_names"), owner: "作業員1", layer: "土台", next: "-" },
  { id: "sent.images", stage: "sent", name: "送った物件の画像と物件の結び付け", producer: "send-line-message（画像）", key: "sent_image_properties", readers: ["in.image_link", "tool_react.sent_props"], switches: [], readerSwitches: [], fill: T("sent_image_properties", 7), owner: "作業員H", layer: "土台", next: "-" },
  { id: "sent.image_role", stage: "sent", name: "送る画像のうち見積書に役目（image_details.kind=estimate）を先に付ける", producer: "estimate-image-role（AIX_ESTIMATE_IMAGE_ROLE）", key: "image_details.kind", readers: ["in.image_link", "引用の読み（image-detail-store）"], switches: ["AIX_ESTIMATE_IMAGE_ROLE"], readerSwitches: [], fill: T("image_details", 7, "kind"), owner: "作業員H・作業員G", layer: "土台", next: "60日で役目も物件も無い送った画像 582枚（AIX 491）の中身を分ける" },
  { id: "sent.image_facts", stage: "sent", name: "送った資料の画像の中身の読み（家賃・管理費・敷礼・間取り・面積・駅徒歩・築年・現況）を送った物件の行へ", producer: "sent-image-record → sent_image_properties.facts／sent-props-text（SENT_IMAGE_FACTS_TO_BRAIN）", key: "sent_image_properties.facts → 材料: すでに送付済みの物件", readers: ["read.brain"], switches: ["SENT_IMAGE_FACTS_TO_BRAIN"], readerSwitches: [], fill: T("sent_image_properties", 7, "facts"), owner: "作業員L", layer: "連携", next: "11/21 既定 on（試験 L1120-sipfacts-a/b 悪化0）→ 本番でブレインに届いた番を数える" },
  { id: "sent.image_rooms", stage: "sent", name: "送った資料の画像の部屋ごとの帖数（LDK・洋室）を facts.rooms に残す", producer: "property-image-read（IMAGE_READ_ROOMS）", key: "sent_image_properties.facts.rooms", readers: ["sent.image_facts"], switches: ["IMAGE_READ_ROOMS"], readerSwitches: ["SENT_IMAGE_FACTS_TO_BRAIN"], fill: T("sent_image_properties", 7, "facts->rooms") /* 2026-11-22 L #486: IMAGE_READ_ROOMS が off の間は 0（on にした後の届き方の物差し） */, owner: "作業員L", layer: "細かさ", next: "作業員L の試験" },
  { id: "sent.estimate", stage: "sent", name: "送った御見積書の金額", producer: "fill-estimate", key: "estimate_records", readers: ["read.brain", "read.on_hand"], switches: [], readerSwitches: [], fill: T("estimate_records", 7), owner: "見積書の担当", layer: "土台", next: "-" },
  { id: "sent.task_result", stage: "sent", name: "物件確認の結果をタスクに付ける（案A）", producer: "TASK_RESULT_FROM_AIX（作業員H）", key: "line_tasks.result", readers: ["read.on_hand", "staff.task"], switches: ["TASK_RESULT_FROM_AIX"], readerSwitches: ["MATERIAL_ON_HAND"], fill: T("line_tasks", 14, "result"), owner: "作業員H", layer: "連携", next: "試験で on・結果がブレインの手元の材料に戻るか" },

  // ⑧ 次の番
  { id: "next.ledger", stage: "next", name: "行動台帳（したこと・宣言しただけのこと）を次の番の材料に", producer: "action-ledger", key: "材料: 行動台帳", readers: ["read.brain"], switches: [], readerSwitches: [], fill: { src: "none", why: "材料の塊" }, owner: "作業員4", layer: "土台", next: "-" },
  { id: "next.decision_log", stage: "next", name: "判断の記録（digest）＝毎晩の見張り・試験の問題の元", producer: "brain-core（brain_decision_logs）", key: "brain_decision_logs.digest", readers: ["next.measure"], switches: [], readerSwitches: [], fill: T("brain_decision_logs", 1, "digest"), owner: "統括役", layer: "土台", next: "-" },
  { id: "next.situation_grasp", stage: "next", name: "現状把握の物差し（ブレインが持っていた今 × その番の DB の事実・欄ごと）", producer: "scripts/audit-situation-grasp（試験の答案×問題の台帳の写し×録音の入力）", key: "cron_run_logs（situation-grasp）", readers: ["next.measure"], switches: [], readerSwitches: [], fill: T("cron_run_logs", 8, undefined, { cron_name: "situation-grasp" }), owner: "作業員L", layer: "土台", next: "本番の番にも当てる（材料の有無を digest に残す）" },
  { id: "sent.promise_close", stage: "sent", name: "約束と果たした通の結び付け（どの約束をどの通で果たしたか・detail.closed_by）", producer: "promise-close-link（sent-facts.upsertFacts の後・PROMISE_CLOSE_LINK）", key: "sent_facts.detail.closed_by", readers: ["read.brain", "staff.aix_notice"], switches: ["PROMISE_CLOSE_LINK"], readerSwitches: [], fill: T("sent_facts", 7, "detail->closed_by", { status: "promised" }) /* 2026-11-22 L #486・#567: 約束の行のうち閉じた印（detail.closed_by）がある割合（7日: 102行中 30）。全部の結び方は scripts/audit-promise-close */, owner: "作業員L", layer: "土台", next: "既定 on（記録だけ・11/15）。1週間の見本で確かめてから読む側7つを closed_by に揃える" },
  { id: "next.measure", stage: "next", name: "物差し・試験・弱い所の台帳（判断の根拠・届き・食い違いを数える）", producer: "scripts/judge-basis-score・audit-material-clash・brain-exam", key: "試験の答案・cron_run_logs", readers: [], switches: [], readerSwitches: [], fill: { src: "none", why: "道具" }, owner: "作業員8・作業員I・作業員L", layer: "細かさ", next: "-" },
  // 2026-11-24 作業員L（台帳 #686・竹内さん 11/24 20時「試験の費用も抑えて、質も上げていく仕組みを強化していく」）: 試験の効率の物差しと毎朝の自動の点検
  { id: "next.test_efficiency", stage: "next", name: "試験の効率の物差し（1晩の費用 DeepSeek・OpenAI・Claude・on にできた直し・確かな悪化を見つけた数・直し1本あたりの $・差なしの組の $ の割合・止めた $）と、悪くなった晩の理由（差なし・作り直し・守り・揺れ）と次の削りの案", producer: "scripts/audit-night-cost.ts --write --write-items（scripts/lib/exam-efficiency.ts）", key: "quality_daily（metric=test:efficiency:*）", readers: ["next.measure"], switches: [], readerSwitches: [], fill: T("quality_daily", 7, "value", { metric: "test:efficiency:usd" }), owner: "作業員L", layer: "連携", next: "毎朝 --write で書く・悪くなった晩の案は台帳の行（--write-items）・削りは前の答案になぞって見落とし0を示す" },
  // 2026-12-29 作業員W2（台帳 #2037・統括役の決め3）: 費用の記録と払い（DeepSeek の残高）の差の見張り。要約は exam-cache のファイルで DB に無い＝欄の割合は測らない（届きは scripts/cost-link-plan.ts の cost_watch_to_morning が見る）
  { id: "next.cost_record_watch", stage: "next", name: "費用の記録と払い（DeepSeek の残高）の差の見張り（残高の減り÷記録・試験の回ごとの道具÷記録と上限で早く止まった回・試験の OpenAI の止める線の null・関所の残りの内の止め）", producer: "scripts/cost-record-watch.ts（晩の初めと朝の回・exam-night-jobs の COST_RECORD_WATCH_STEP）", key: "exam-cache/cost-watch/summary.json", readers: ["next.measure", "朝の頁（self-improve の costWatchSummaryLineOf）"], switches: [], readerSwitches: [], fill: { src: "none", why: "要約は exam-cache のファイルで DB に無い" }, owner: "作業員W2", layer: "連携", next: "朝の頁の1行で赤を見る・差が出たら出所を探す（12/29 15:27〜16:27 の記録に無い減り $1.10 は出所不明のまま・次の再発を見張りで待つ）" },
  // 2026-12-29 作業員W2（台帳 #2002 の土台・#2081 (a)・統括役 12/29 22時台「判断書 digest.ar の substate が入る率を、駅ごとに朝の数え（#2081 の (a)）に足してください」）:
  //   判断書の細かい状態はお客様の文の網で付く（駅を見ない）＝入る率と駅か分かれ道と合う率を分けて数える。quality_daily grasp:substate は統括役 12/29 23時台の OK（朝の回の --write・書き始めは束の後）
  { id: "next.grasp_substate", stage: "next", name: "判断書（digest.ar）の細かい状態が入る率と、駅か分かれ道と合う率（駅ごと・書き手ごと・駅の置き場の種類・#2081 (a) の朝の数え・#2002 の土台）", producer: "scripts/grasp-hit-daily.ts（朝の回・exam-night-jobs の GRASP_HIT_MORNING_STEP）", key: "quality_daily（metric=grasp:substate・scope all・employee・takeuchi／申込の後＝地図の外は別の行 grasp:substate:out_of_map・all／葉に無い合うの置き場の数は別の行 grasp:substate:places_not_in_leaves・all・12/30 v4／家が分かれ道の状態の合わない割合は別の行 grasp:substate:home_branch_miss・all・強い分かれ道が先は detail.stronger・12/30 v5）・exam-cache/grasp-hit/summary.json", readers: ["next.measure"], switches: [], readerSwitches: [], fill: T("quality_daily", 7, "value", { metric: "grasp:substate" }), owner: "作業員W2", layer: "土台", next: "書き始めは束が入った後の朝の回から（止まりの見張りは名簿 NIGHT_JOBS に grasp:substate の行が要る＝持ち主に頼む）・12/29 の下見は合う 8.7%（従業員 23/238）＝従業員の番の細かい状態の土台（#2002）の直しは off で作って試験" },
  { id: "next.provider_fit", stage: "next", name: "相手（OpenAI・DeepSeek）の使い方の表の版ごとの物差し（キャッシュの当たり・欄の欠け・長さの比・竹内さんの文との近さ・言ってはいけない事・時間切れと Claude への戻り）", producer: "scripts/audit-provider-fit.ts（app/lib/provider-profile.ts の版）", key: "quality_daily（metric=provider_fit:<版>:<物差し>）", readers: ["next.measure"], switches: [], readerSwitches: [], fill: T("quality_daily", 7, "value", { metric: "provider_fit:rows" }) /* 2026-11-24 作業員L（#670 の子・竹内さん「GPT の性質に合わせるのを徹底する仕組み」） */, owner: "作業員L", layer: "連携", next: "版を上げる時は前の版と同じ問題で比べ、悪化0なら DEFAULT_VERSIONS を替える" },

  // AIX ツール（作業員K）
  { id: "tool_cond.writers", stage: "tool_cond", name: "条件を書く5つの経路（format・p4・brain_bridge・condition_brain・path_c）", producer: "property_condition_history の書き手", key: "property_condition_history", readers: ["tool_cond.arbiter", "tool_rank.judge"], switches: [], readerSwitches: [], fill: T("property_condition_history", 7), owner: "作業員K", layer: "土台", next: "-", audit: "audit-condition-write-arbiter" },
  { id: "tool_cond.arbiter", stage: "tool_cond", name: "自動の書き手どうしの取り合いの関所", producer: "condition-write-arbiter（CONDITION_WRITE_ARBITER）", key: "property_customers の条件", readers: ["tool_rank.judge", "tool_api.customers"], switches: ["CONDITION_WRITE_ARBITER"] /* 2026-11-28 作業員A #857: 関所の記録は番の外で捨てられていた＝夜の audit-condition-write-arbiter --write の quality_daily arbiter:* を fill に（関所は shadow のまま） */, readerSwitches: [], fill: T("quality_daily", 3, undefined, { metric: "arbiter:auto_writes_30d" }), owner: "作業員K", layer: "連携", next: "-", audit: "audit-condition-write-arbiter" },
  { id: "tool_rank.judge", stage: "tool_rank", name: "物件ごとに通す・保留・外すと点（judgeProperty）", producer: "property-brain.judgeProperty", key: "property_pickups.reason_codes", readers: ["tool_rank.star"], switches: [], readerSwitches: [], fill: T("property_pickups", 7, "reason_codes"), owner: "作業員K", layer: "細かさ", next: "-", audit: "audit-prop-brain-score" },
  { id: "tool_rank.star", stage: "tool_rank", name: "🌟（一番オススメ）の並べ方（rankStarCandidates・star-rank-pickup）", producer: "recommend-star-rank.rankStarCandidates", key: "property_pickups の🌟", readers: ["tool_api.pickups", "writer.aix_first"], switches: [], readerSwitches: [], fill: { src: "none", why: "🌟の当たりは audit-prop-brain-score で数える" }, owner: "作業員K", layer: "細かさ", next: "-", audit: "audit-prop-brain-score" },
  { id: "tool_rank.pickup_rank", stage: "tool_rank", name: "ピックアップの説明文に AD を補い🌟を付ける（pickup-rank）", producer: "pickup-rank", key: "property_pickups", readers: ["tool_api.pickups"], switches: [], readerSwitches: [], fill: T("property_pickups", 7), owner: "作業員K", layer: "土台", next: "-", audit: "audit-prop-brain-score" },
  { id: "tool_api.customers", stage: "tool_api", name: "拡張が読むお客様の条件の受け口", producer: "/api/property-customers", key: "api:/api/property-customers", readers: ["拡張（Cursor の担当）"], switches: [], readerSwitches: [], fill: { src: "none", why: "受け口（呼ばれた数は Vercel のログ）" }, owner: "作業員K", layer: "土台", next: "-" },
  { id: "tool_api.learn", stage: "tool_api", name: "拡張が読む人の動きの学び（human-learn-profile）", producer: "/api/human-learn-profile・human-learn-brain", key: "human_learn_profile", readers: ["拡張（Cursor の担当）"], switches: ["HUMAN_LEARN_PROFILE_GUARD"], readerSwitches: [], fill: T("human_learn_profile", 30), owner: "作業員H・作業員K", layer: "土台", next: "-" },
  { id: "tool_api.snapshots", stage: "tool_api", name: "拡張の画面の写し（extension-snapshots）", producer: "/api/extension-snapshots", key: "extension_snapshots", readers: ["next.measure"], switches: [], readerSwitches: [], fill: T("extension_snapshots", 7), owner: "作業員K", layer: "土台", next: "-" },
  { id: "tool_api.pickups", stage: "tool_api", name: "売上サポの候補（property-pickups）を画面と AIX へ", producer: "/api/property-pickups", key: "property_pickups", readers: ["writer.aix_first", "read.brain"], switches: [], readerSwitches: [], fill: T("property_pickups", 7), owner: "作業員K", layer: "土台", next: "-" },
  { id: "tool_react.sent_props", stage: "tool_react", name: "送った物件・🌟の記録（recommendation_snapshots・sent_properties）", producer: "AIX の物件送付", key: "recommendation_snapshots", readers: ["tool_rank.star", "read.brain"], switches: [], readerSwitches: [], fill: T("recommendation_snapshots", 14), owner: "作業員K", layer: "土台", next: "-", audit: "audit-prop-brain-score" },
  { id: "tool_react.customer_sent", stage: "tool_react", name: "お客様が送ってきた物件・好みの画像を条件の欄へ", producer: "customer-image-link・画像の3つの型（H-14）", key: "property_customers の要望の欄", readers: ["tool_rank.judge"], switches: ["CUSTOMER_IMAGE_LINK", "CUSTOMER_IMAGE_TASTE_WANTS"], readerSwitches: [], fill: { src: "none", why: "要望の欄の書き足しは property_condition_history の writer で数える" }, owner: "作業員H・作業員K", layer: "連携", next: "-" },

  // つなぎ LINE ↔ AIX ツール
  { id: "bridge.condition", stage: "bridge", name: "LINE のブレインが読んだ条件の言い直しを AIX ツールの条件へ（brain_bridge）", producer: "brain-core の条件の書き戻し", key: "property_condition_history（writer=brain_bridge）", readers: ["tool_cond.arbiter"], switches: [], readerSwitches: ["CONDITION_WRITE_ARBITER"], fill: T("property_condition_history", 7, undefined, { source_message_id: "like:brain_bridge:%" }), owner: "作業員K", layer: "連携", next: "-", audit: "audit-condition-write-arbiter" },
  { id: "bridge.hooked_to_tool", stage: "bridge", name: "刺さった点・気持ちを AIX ツールの🌟の重みへ", producer: "hook-points（SENT_HOOK_POINTS）← line-webhook-text.resolvePropertyReference", key: "sent_properties.customer_hook_points", readers: ["tool_rank.star"], switches: ["BRAIN_OUR_SEND_UPTAKE"], readerSwitches: [], fill: T("sent_properties", 7, "customer_hook_points", { customer_reaction: "interested" }) /* 2026-11-22 作業員M: 11/21 に K2 が配線（hook-points・SENT_HOOK_POINTS 既定 on・引用の返信の時に送った物件へ刺さった点）。🌟の重み（SENT_HOOK_WEIGHT）は既定 off
      2026-11-29 作業員A（#793・統括役の決め）: 数える元を「引用の返信で物件に結び付き、良い反応の行」（customer_reaction=interested）に絞る＝刺さった点が書かれうる行だけ。
      旧は送った全行（7日 255）が元で、引用の返信の無い送付まで 0 に数えていた。関心（customer_interest_points）は混ぜずに下の bridge.interest_to_tool で数える */, owner: "作業員K・作業員L", layer: "連携", next: "全体の統括（お客様ごとの計画）の「送る物件の方針」から🌟へ渡す" },
  // 2026-11-29 作業員A（#793・統括役の決め）: 引用の問いの関心（費用・内覧・審査・空き・好意・SENT_QUOTE_INTEREST 既定 on・3ab0d0a85＝11/28 22:06 の push から本番）。刺さり（上の行）とは別の欄で数える
  { id: "bridge.interest_to_tool", stage: "bridge", name: "引用の問いの関心（費用・内覧・審査・空き）を送った物件の記録へ（刺さりの候補）", producer: "quote-interest（SENT_QUOTE_INTEREST）← line-webhook-text.resolvePropertyReference", key: "sent_properties.customer_interest_points", readers: ["tool_rank.star"], switches: [], readerSwitches: [], fill: T("sent_properties", 7, "customer_interest_points", { customer_reaction: "interested" }), owner: "作業員A", layer: "連携", next: "記録だけ（🌟の重みには未配線）。数日の埋まりを見てから読む側を決める（#793）" },
  { id: "bridge.image_pref", stage: "bridge", name: "好みの画像の特徴を AIX ツールの要望の欄へ", producer: "H-14（画像の3つの型）", key: "property_customers の要望の欄", readers: ["tool_rank.judge"], switches: ["CUSTOMER_IMAGE_LINK", "CUSTOMER_IMAGE_TASTE_WANTS"], readerSwitches: [], fill: T("property_condition_history", 7, undefined, { source_message_id: "like:image_taste%" }) /* 2026-11-22 作業員M: 書き手 image_taste の条件の書き足し */, owner: "作業員H・作業員K・作業員G", layer: "連携", next: "11/21 作業員G: 書くのは CUSTOMER_IMAGE_TASTE_WANTS（既定 off）。60日で好みの手本の画像の番は0〜少数＝要る範囲は image_understanding_map.md の C6" },
  { id: "bridge.tool_to_brain", stage: "bridge", name: "AIX ツールで送った物と結果を LINE のブレインの次の番の材料へ", producer: "sent_properties・property-told・送った束", key: "材料: 送った束・この発言が指す送った事", readers: ["read.brain"], switches: [], readerSwitches: [], fill: T("sent_properties", 7, "property_name") /* 2026-11-22 作業員M: ブレインが読む送った物件の記録（read.sent_full と同じ元） */, owner: "作業員4・作業員K", layer: "連携", next: "-" },

  // 従業員への指示
  { id: "staff.aix_notice", stage: "staff", name: "AIX要対応の通知（グループへ〇〇さん宛て）", producer: "aix-action-items", key: "aix_action_items", readers: ["スタッフ"], switches: [], readerSwitches: [], fill: T("aix_action_items", 7), owner: "作業員1", layer: "細かさ", next: "指示の欄（何を・どの物件の何を・いつまで・なぜ・終わったら何を記録）を足す" },
  { id: "staff.task", stage: "staff", name: "line_tasks（物件確認・タスクの作り方）", producer: "line-tasks の作り方", key: "line_tasks", readers: ["スタッフ", "sent.task_result"], switches: [], readerSwitches: [], fill: T("line_tasks", 14, "result_note"), owner: "作業員H", layer: "細かさ", next: "同上" },
  { id: "staff.todo_cron", stage: "staff", name: "スタッフのやる事の一覧（staff-todo-list の cron）", producer: "app/api/cron/staff-todo-list", key: "cron_run_logs（staff-todo-list）", readers: ["スタッフ"], switches: [], readerSwitches: [], fill: T("cron_run_logs", 7, undefined, { cron_name: "staff-todo-list" }) /* 2026-11-21 作業員M（#482）: 便ごとに1行書くようにした */, owner: "統括役", layer: "細かさ", next: "同上" },
  { id: "staff.ref_needs", stage: "staff", name: "人に回す段の注記（物件名・号室が要る：ref_needs_name/room）", producer: "CONDUCTOR_STAFF_CHECK", key: "meta.ref_resolve.needs", readers: ["スタッフ"], switches: ["CONDUCTOR_STAFF_CHECK"], readerSwitches: [], fill: M("ref_resolve"), owner: "作業員16", layer: "細かさ", next: "-" },
  { id: "staff.condition_suggest", stage: "staff", name: "AIX ツールの画面の「条件の更新の案」", producer: "property-conditions の案", key: "条件の更新の案", readers: ["スタッフ"], switches: [], readerSwitches: [], fill: T("quality_daily", 7, undefined, { metric: "like:arbiter:%", scope: "all" }) /* 2026-11-21 作業員M（#482）: 条件の書き込みの仲裁で止めた欄を見張りの行に印（画面に出すのは aix_feature_suggestions の案が通ってから）
      2026-11-29 作業員A（#857・統括役の決め）: 旧の元 line_watch_turns.materials.brain.condition_suggest は、開いている見張りの番が無いと捨てられる（condition-write-arbiter-server の noteWatchMaterials）＝全期間 0 行の数え方の穴。
      元を晩の数え（scripts/audit-condition-write-arbiter.ts --write・exam-night-jobs・quality_daily の arbiter:*＝自動の書き込み・戻し・止める数）に替えた＝「来る所が毎晩数えられているか」。画面の口は竹内さんの承認待ち */, owner: "作業員K", layer: "細かさ", next: "-" },
];

/** 地図の全部のスイッチの名前（作る側＋読む側・並べ替えて重なりなし） */
export function mapSwitchNames(rows: ReadonlyArray<LinkageRow> = LINKAGE_MAP): string[] {
  return [...new Set(rows.flatMap((r) => [...r.switches, ...r.readerSwitches]))].sort();
}

// ── 状態の決め方 ──────────────────────────────────────────────
/** from: prod＝本番の env の記録（brain_switch_versions）・default＝コードの既定・unknown＝記録の外（既定で見る）・table＝段の表（rollout_overrides・2026-12-30 #2108） */
export type SwitchState = { name: string; value: string; from: "prod" | "default" | "unknown" | "table"; on: boolean };
/**
 * 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「道ごとに行を分ける」の入れ物の穴）: 段の表（rollout_overrides）の見え方。
 *   見張りは本番の env（brain_switch_versions）とコードの既定しか読まず、段の表で上げたスイッチ（env に無い）をコードの既定（off）と読んでいた
 *   ＝本番で動いている作る側の行が「親が off」（on 待ち）に見えた（12/30 の DB: 地図のスイッチのうち表に行があるのは CHAIN_INSIGHT_LINE all・PROMISE_READ_UNIFIED all・IMAGE_READ_ROOMS off。
 *   read.promise_read が本番 all なのに on 待ちに数えられていた）。staged は名簿 STAGED_SWITCHES の名前（表を読むのは段階で読む名前だけ＝rollout.stageOf と同じ）
 */
export type StageTableView = { table: Readonly<Record<string, string>>; staged: ReadonlySet<string> };
export type RowStatus = "connected" | "broken" | "parent_off" | "sparse" | "few" | "unknown";
export const STATUS_LABEL: Record<RowStatus, string> = { connected: "つながっている", broken: "切れている", parent_off: "親が off", sparse: "空が多い", few: "数が少ない", unknown: "測れない" };
export type RowResult = { id: string; status: RowStatus; why: string; fill: number | null; fillN: number | null; offSwitches: string[]; offReaders: string[] };

/** スイッチの値 → on か（off・0・false・なし・空は off） */
export const isOnValue = (v: string) => !["off", "0", "false", "なし", "", "?"].includes(v.trim().toLowerCase());

/**
 * 本番の値（brain_switch_versions の最新の行の K=V）とコードの既定から、スイッチの今の状態を決める。
 * 本番の記録は SWITCH_PREFIXES の頭の名前だけ入る＝記録に無い名前は、頭が記録の範囲ならコードの既定、範囲の外なら unknown（既定で見る）。
 */
export function switchStateOf(name: string, prod: Record<string, string> | null, defaults: Record<string, string>, recordedPrefixes: ReadonlyArray<string>, stage?: StageTableView): SwitchState {
  // 2026-12-30 作業員W2（#2108）: 段階で読む名前に表の行（読める段の字）があれば表が一番強い（rollout.stageOf の順）。all と pct は on（pct は一部の会話だけ動く＝欄の割合は低めに出る）・off と yuma（試しの会話だけ）は off
  const tv = stage && stage.staged.has(name) ? stage.table[name] : undefined;
  const ts = tv != null ? parseStage(tv) : null;
  if (ts) return { name, value: stageText(ts), from: "table", on: ts.kind === "all" || ts.kind === "pct" };
  if (prod && name in prod) return { name, value: prod[name], from: "prod", on: isOnValue(prod[name]) };
  const def = defaults[name] ?? "?";
  const covered = prod != null && recordedPrefixes.some((p) => name.startsWith(p));
  return { name, value: def, from: covered ? "default" : "unknown", on: isOnValue(def) };
}

export const SPARSE_BELOW = 0.3;
/**
 * 2026-12-25 作業員W2（台帳 #992・統括役の決め 12/25）: meta の行の分母（その係が動く番）がこれ未満の時、空・空が多いを「切れている」と言わない＝「数が少ない」（測れないの1つ）。
 *   本番の判断の記録は 3日で 24件ほど＝場面の限られた行（了承の番・AIX の番）は分母が 1〜5 になり、1番の空で「切れている」に揺れていた。
 *   空でない番があり空の割合が線より上の行は、分母が少なくても「つながっている」のまま（届いた番があれば道はある）
 */
export const LINKAGE_MIN_DENOM = 6;
/** 1行の状態（fills は行の id → {rate, n}・rate は 0〜1） */
export function rowStatus(row: LinkageRow, sw: (name: string) => SwitchState, fills: Record<string, { rate: number | null; n: number } | undefined>, supplies: Record<string, number | undefined> = {}): RowResult {
  // 2026-12-30 作業員W2（#2108）: 段の表から来た値（all・pct:N）は onWhen の値の字（on・shadow 等）で読まない＝表の段の on/off のまま
  const onOf = (s: string) => { const st = sw(s); const want = row.onWhen?.[s]; return want && st.from !== "table" ? want.includes(st.value.trim().toLowerCase()) : st.on; };
  const offSwitches = row.switches.filter((s) => !onOf(s));
  const offReaders = row.readerSwitches.filter((s) => !sw(s).on);
  const f = fills[row.id];
  const fill = f?.rate ?? null, fillN = f?.n ?? null;
  const base = { id: row.id, fill, fillN, offSwitches, offReaders };
  if (offSwitches.length) return { ...base, status: "parent_off", why: `作る側のスイッチが off: ${offSwitches.join("・")}` };
  // 2026-11-29 作業員L（朝の1枚の「届いていない conductor.lessons 0/10」・統括の学びは今の行が10未満の間は本番で読まない作り＝数を待つ）
  const sup = row.supplyMin ? supplies[row.id] : undefined;
  if (row.supplyMin && sup != null && sup < row.supplyMin.min) return { ...base, status: "parent_off", why: `材料の行が ${sup}/${row.supplyMin.min}（${row.supplyMin.why}・数を待つ）` };
  if (row.producer.startsWith("（無い）")) return { ...base, status: "broken", why: "作る側（配線）が無い" };
  if (offReaders.length) return { ...base, status: "broken", why: `作る側は動いているが読む側が off: ${offReaders.join("・")}` };
  if (!row.readers.length && row.stage !== "next") return { ...base, status: "broken", why: "読む側が無い" };
  // 2026-11-28 作業員L（#557）: RAG は rag_call_logs の呼び出しの数（n）と行が返った割合（rate）で測る。rpc の表に無い名前・読めない時だけ測れない
  if (row.fill.src === "rag" && !RAG_FILL_RPC[row.fill.name]) return { ...base, status: "unknown", why: `RAG の名前 ${row.fill.name} の rpc が表（RAG_FILL_RPC）に無い` };
  if (row.fill.src === "rag" && (fill == null || fillN == null)) return { ...base, status: "unknown", why: "RAG の呼び出しの記録（rag_call_logs）を読めなかった" };
  if (row.fill.src === "rag" && fillN === 0) return { ...base, status: "broken", why: `作る側は on なのに ${RAG_FILL_DAYS}日の本番で RAG（${RAG_FILL_RPC[row.fill.name]}）の呼び出しが0回` };
  if (row.fill.src === "rag") return { ...base, status: fill === 0 ? "broken" : (fill ?? 0) < SPARSE_BELOW ? "sparse" : "connected", why: `RAG（${RAG_FILL_RPC[row.fill.name]}）の呼び出しのうち行が返った割合 ${Math.round((fill ?? 0) * 100)}%（${fillN} 回・${RAG_FILL_DAYS}日）` };
  if (row.fill.src === "none") return { ...base, status: "unknown", why: row.fill.why };
  if (fill == null || fillN == null) return { ...base, status: "unknown", why: "本番の記録を読めなかった" };
  // 2026-12-25 作業員W2（#992）: meta の行で分母が少ない（場面で絞った行は 0 番も・絞りの無い行は 1 番以上）時は、空でも切れと言わない
  if (row.fill.src === "meta" && fillN < LINKAGE_MIN_DENOM && (fillN > 0 || !!row.denomWhere) && fill < SPARSE_BELOW)
    return { ...base, status: "few", why: `分母が ${fillN} 番（${LINKAGE_MIN_DENOM} 番未満）で数が少ない＝${fillN ? `空でない ${Math.round(fill * 100)}%` : "その場面の番が無い"}でも切れとは言えない${row.denomWhere ? `（分母: ${row.denomWhere.why.slice(0, 40)}）` : ""}` };
  if (fillN === 0) return { ...base, status: "broken", why: "本番の直近の記録に1行も無い" };
  if (fill === 0) return { ...base, status: "broken", why: `作る側は on なのに本番の記録で欄が全部空（0/${fillN}）` };
  if (fill < SPARSE_BELOW) return { ...base, status: "sparse", why: `欄が空でない割合 ${Math.round(fill * 100)}%（${fillN} 行）` };
  return { ...base, status: "connected", why: `欄が空でない割合 ${Math.round(fill * 100)}%（${fillN} 行）` };
}

/** 道（a.b.c）で値を取り、空でないか */
export function nonEmptyAt(obj: unknown, path: string): boolean {
  let v: unknown = obj;
  for (const k of path.split(".")) { if (!v || typeof v !== "object") return false; v = (v as Record<string, unknown>)[k]; }
  if (v == null) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return true;
}
/** meta の道（a.b.c）の値を文字にして返す（無い・物は null）。分母の絞り（denomWhere）に使う */
export function metaValueAt(obj: unknown, path: string): string | null {
  let v: unknown = obj;
  for (const k of path.split(".")) { if (!v || typeof v !== "object") return null; v = (v as Record<string, unknown>)[k]; }
  return typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : null;
}
/** meta の並び → 行ごとの空でない割合（src=meta の行だけ・denomWhere のある行はその係が動く番だけで割る） */
export function metaFills(metas: ReadonlyArray<unknown>, rows: ReadonlyArray<LinkageRow> = LINKAGE_MAP): Record<string, { rate: number; n: number }> {
  const out: Record<string, { rate: number; n: number }> = {};
  for (const r of rows) {
    if (r.fill.src !== "meta") continue;
    const path = r.fill.path;
    const dw = r.denomWhere;
    const base = dw ? metas.filter((m) => (dw.test ? dw.test((m ?? {}) as Record<string, unknown>) : true) && (dw.path ? metaValueAt(m, dw.path) === dw.eq : true)) : metas;
    const n = base.length, hit = base.filter((m) => nonEmptyAt(m, path)).length;
    out[r.id] = { rate: n ? hit / n : 0, n };
  }
  return out;
}

/**
 * 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）: 毎朝の「判断の前に網を読む道の数」の1行（純関数）。
 *   本番 on＝見張りの行の状態が親が off でない（作る側のスイッチが本番で on）。混ざり＝本番 on の道の網の種類が2つ以上
 *   （同じ番の材料に別々の網の状態が入りうる・v1 固定・v2 固定・env を読む・LLM）。結果の無い行は「測れない」に数える
 */
export function substateNetReadLine(results: ReadonlyArray<Pick<RowResult, "id" | "status">>, rows: ReadonlyArray<LinkageRow> = LINKAGE_MAP): string {
  const net = rows.filter((r) => (r.subNet ?? []).length > 0);
  const st = new Map(results.map((x) => [x.id, x.status]));
  const on = net.filter((r) => { const s = st.get(r.id); return s != null && s !== "parent_off"; });
  const unk = net.filter((r) => !st.has(r.id));
  const kinds = (rs: ReadonlyArray<LinkageRow>) => SUB_NET_KINDS.filter((k) => rs.some((r) => (r.subNet ?? []).includes(k)));
  const onKinds = kinds(on);
  const per = SUB_NET_KINDS.map((k) => `${SUB_NET_JA[k]} ${net.filter((r) => (r.subNet ?? []).includes(k)).length}`).join("・");
  return `- 判断の前に網を読む道 ${net.length}（本番 on ${on.length}: ${on.map((r) => r.id).join("・") || "なし"}${unk.length ? `・測れない ${unk.length}` : ""}）: 網の種類 ${per}｜本番 on の道の網: ${onKinds.map((k) => SUB_NET_JA[k]).join("・") || "なし"}＝混ざり ${onKinds.length > 1 ? "あり" : "なし"}`;
}

// ── 人が読む形 ──────────────────────────────────────────────
export type WatchReport = { at: string; results: RowResult[]; prevBroken: number | null; switches: Record<string, SwitchState> };
const stageLabel = (s: StageId) => STAGES.find((x) => x.id === s)?.label ?? s;
const isCut = (s: RowStatus) => s === "broken" || s === "parent_off" || s === "sparse";

/** 毎朝の拾い上げの1行（切れている行の数・先週から増えた／減った） */
export function summaryLine(rep: Pick<WatchReport, "results" | "prevBroken">): string {
  const by = (s: RowStatus) => rep.results.filter((r) => r.status === s).length;
  const cut = by("broken");
  const diff = rep.prevBroken == null ? "先週の記録なし" : `先週 ${rep.prevBroken} → ${cut}（${cut - rep.prevBroken >= 0 ? "+" : ""}${cut - rep.prevBroken}）`;
  return `連携の地図: 切れている ${cut}行・親が off ${by("parent_off")}行・空が多い ${by("sparse")}行・つながっている ${by("connected")}行・数が少ない ${by("few")}行・測れない ${by("unknown")}行（全 ${rep.results.length}）｜${diff}`;
}

/** 人が読む md（切れている行を一番上に・段ごとに行を並べる） */
export function formatLinkageMd(rep: WatchReport, rows: ReadonlyArray<LinkageRow> = LINKAGE_MAP): string {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const res = new Map(rep.results.map((r) => [r.id, r]));
  const on = (r: LinkageRow) => { const all = [...r.switches]; if (!all.length) return "常に動く"; return all.map((s) => { const st = rep.switches[s]; return st ? `${s}=${st.value}${st.from === "prod" ? "（本番）" : st.from === "table" ? "（段の表）" : st.from === "default" ? "（既定）" : "（本番の記録の外・既定）"}` : s; }).join("・"); };
  const pct = (x: RowResult | undefined) => (x && x.fill != null ? `${Math.round(x.fill * 100)}%（${x.fillN}行）` : "-");
  const out: string[] = [`# 連携の地図（${rep.at}）`, "", summaryLine(rep), ""];
  const cuts = rep.results.filter((r) => isCut(r.status)).sort((a, b) => ["broken", "parent_off", "sparse"].indexOf(a.status) - ["broken", "parent_off", "sparse"].indexOf(b.status));
  out.push("## 切れている行（直す順）", "", "| 状態 | 段 | 部品 | 穴 | なぜ | 次の一手 | 持ち主 |", "|---|---|---|---|---|---|---|");
  for (const x of cuts) { const r = byId.get(x.id)!; out.push(`| ${STATUS_LABEL[x.status]} | ${stageLabel(r.stage)} | ${r.name} | ${r.layer} | ${x.why} | ${r.next} | ${r.owner} |`); }
  for (const st of STAGES) {
    const rs = rows.filter((r) => r.stage === st.id);
    if (!rs.length) continue;
    out.push("", `## ${st.label}`, "", "| 部品 | 作る側 → 読む側 | 本番で on か | 欄が空でない割合 | 状態 | 持ち主 |", "|---|---|---|---|---|---|");
    for (const r of rs) {
      const x = res.get(r.id);
      const readers = r.readers.map((id) => byId.get(id)?.name.slice(0, 18) ?? id).join("・") || "（無し）";
      out.push(`| ${r.name}${r.decided ? `〔統括: ${DECIDED_LABEL[r.decided]}〕` : ""}${r.audit ? `〔台本 ${r.audit}〕` : ""}${sharedClockTag(r.clock)} | ${r.producer}（${r.key}）→ ${readers} | ${on(r)} | ${pct(x)} | ${x ? STATUS_LABEL[x.status] : "-"} | ${r.owner} |`);
    }
  }
  return out.join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// 入口の手の配列（ENTRY_ORDER）とその型は app/lib/entry-order.ts（2026-12-29 作業員W1・台帳 #2064・統括役 12/29 17時台の頼み: ブレインの道の部品が
//   連携の地図の全部に届かないよう配列だけを分けた）。今の読み手（試験・scripts/lib/flow-placement.ts・棚卸し scripts/audit-flow-canon.ts）のため、ここから同じ名前で出し直す。
//   配列の決まり・形・竹内さんの言葉の出どころは entry-order.ts の頭（写しを作らない）。点検（entryOrderProblems）と md（formatEntryOrderMd）は LINKAGE_MAP・STAGES を読むのでここ。
export { ENTRY_INDICATORS, ENTRY_ORDER } from "./entry-order";
export type { EntryIndicator, EntryStageId, EntryStep, EntryStepId } from "./entry-order";
/** 型の確かめ: 入口の手の段（EntryStageId）は全部 STAGES の id（entry-order.ts は連携の地図を読まない＝確かめはこちら側・STAGES に無い段を足すと tsc が止める） */
type StageIdOf<T extends StageId> = T;
export type EntryStageInStages = StageIdOf<EntryStageId>;

/** 配列の自己点検（悪い配列を止める・試験と点検が使う）: 先頭は ⓪・最後は ⑦ 書き戻し・⓪ より後は全部 ⓪ を読む・前の手だけを読む・⓪ は前の番の ⑦ だけを読む（輪）・⓪ に例外・同じ手の重なり無し */
export function entryOrderProblems(steps: ReadonlyArray<EntryStep>, rowIds: ReadonlySet<string> = new Set(LINKAGE_MAP.map((r) => r.id))): string[] {
  if (!steps.length) return ["配列が空"];
  const out: string[] = [];
  const ids = steps.map((s) => s.id);
  if (new Set(ids).size !== ids.length) out.push("同じ手が2回ある");
  const head = steps[0], last = steps[steps.length - 1];
  if (head.id !== "aixmeta_rag") out.push(`先頭が ⓪ AIX-META の RAG でない（${head.id}）`);
  if (last.id !== "aixmeta_writeback") out.push(`最後が ⑦ 書き戻しでない（${last.id}）`);
  if (!head.reads.includes(last.id)) out.push("⓪ が前の番の ⑦ を読まない（輪が閉じていない）");
  if (!head.fallback) out.push("⓪ に例外（最初の番・引けない・時間切れ）が無い");
  const stageIds = new Set<string>(STAGES.map((s) => s.id));
  steps.forEach((s, i) => {
    if (!stageIds.has(s.stage)) out.push(`${s.no} の段 ${s.stage} が STAGES に無い`);
    if (i > 0 && !s.reads.includes(head.id)) out.push(`${s.no} ${s.label} が ⓪ の答えを読まない`);
    for (const r of s.reads) {
      const j = ids.indexOf(r);
      if (j < 0) out.push(`${s.no} が読む ${r} が配列に無い`);
      else if (i === 0 && r !== last.id) out.push(`⓪ が今の番の手 ${r} を読む（⓪ が読めるのは前の番の ⑦ だけ）`);
      else if (i > 0 && j >= i) out.push(`${s.no} が後ろの手 ${r} を読む（前の手だけを読む）`);
    }
    for (const row of s.rows) if (!rowIds.has(row)) out.push(`${s.no} の連携の地図の行 ${row} が LINKAGE_MAP に無い`);
    if (!s.files.length) out.push(`${s.no} に今の本番の所（ファイル）が無い`);
    if (s.indicator && !ENTRY_INDICATORS.includes(s.id)) out.push(`${s.no} は指標の手でないのに指標の欄がある`);
  });
  // 2026-12-29 16時台 統括役（竹内さん「AIX-METAとブレインの方が地図やツリーよりもさき…そこからまたブレインにわたす」・253a706b）
  const br = ids.indexOf("brain_read");
  if (br < 0) out.push("ブレインの読みの手が無い（AIX-META とブレインの読みが地図・木より先・253a706b）");
  for (const ind of ENTRY_INDICATORS) {
    const j = ids.indexOf(ind);
    if (j < 0) { out.push(`指標の手 ${ind} が無い`); continue; }
    const s = steps[j];
    if (br >= 0 && j < br) out.push(`${s.no} ${s.label} がブレインの読みより前にある（地図と木はブレインの読みの後）`);
    if (!s.reads.includes("brain_read")) out.push(`${s.no} ${s.label} がブレインの読みを読まない（地図と木はブレインの読みを鍵に引く）`);
    const x = s.indicator;
    if (!x || !x.serves.trim() || !x.ruler.trim() || !x.gate.trim()) out.push(`${s.no} ${s.label} に指標の欄（出す数・当たりの物差し・渡さない門）が無い`);
  }
  const act = steps.find((s) => s.id === "act");
  if (!act) out.push("一手の手が無い");
  else if (!["brain_read", ...ENTRY_INDICATORS].every((r) => act.reads.includes(r as EntryStepId))) out.push("一手がブレインの読みと地図・木・ゴールの数を読まない（ブレインに戻す）");
  return out;
}

/** 人が読む md（配列の順・読む手・今の本番・届いていない所） */
export function formatEntryOrderMd(steps: ReadonlyArray<EntryStep> = ENTRY_ORDER): string {
  const by = new Map(steps.map((s) => [s.id, s]));
  const last = steps[steps.length - 1];
  const out = ["## 入口の手の配列（ENTRY_ORDER・竹内さん 12/29「これちゃんとした配列にして」「AIX-METAとブレインの方が地図やツリーよりもさき」・253a706b）", "", "| 手 | 何をする | 読む手 | 鍵・置き場 | 今の本番 | 届いていない所 |", "|---|---|---|---|---|---|"];
  for (const s of steps) out.push(`| ${s.no} | ${s.label} | ${s.reads.map((r) => (r === "aixmeta_writeback" && s.id === "aixmeta_rag" ? `前の番の ${last?.no ?? "書き戻し"}` : by.get(r)?.no ?? r)).join("・")} | ${s.key} | ${s.files.join("・")} | ${s.gap ?? "届いている"} |`);
  const inds = steps.filter((s) => s.indicator);
  if (inds.length) {
    out.push("", "### 指標の手（数だけを出す・どの一手もブレインが決める・8fb3a5e7）", "", "| 指標 | 出す数 | 当たりの物差し | 渡さない門 |", "|---|---|---|---|");
    for (const s of inds) out.push(`| ${s.no} ${s.label} | ${s.indicator!.serves} | ${s.indicator!.ruler} | ${s.indicator!.gate} |`);
  }
  out.push("", `届いていない手 ${steps.filter((s) => s.gap).length}/${steps.length}（形の案は夜の試験の対で選ぶ・2bd2b56a）`);
  return out.join("\n");
}
