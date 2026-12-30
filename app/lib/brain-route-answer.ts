// app/lib/brain-route-answer.ts — ブレインが判断する道ごとに書く答えの欄（#2003 L2 の4段目・純関数・LLM 0・DB 0・import なし）
//
// 2026-12-31 4時台 作業員W1（台帳 #2003 L2・統括役 12/30 21時台の決め＝4段目の書面の OK・KB 5c06b451・3b3bacfb の手5・P0 9eb6aa9c「判断はすべてブレイン基準」）:
//   理解の書面（私の要約・全文は台帳 #2003 の next_step）:
//   ① 形: 手5「当てはめて判断」の出口。2段目の段（地図の文の「／判断する道: ①…⑤」）を見せた番だけ、地図の文の最後に答えの欄 route_fit を頼み、
//      ブレインの答えを形で確かめて meta.route_fit に残す（中は道を1本ずつの繰り返し・出口は手6 返信か AIX か・手7 文に今のまま合流＝一手はブレインのまま）。
//   ② 前提: 頼むのは段が地図の文に残った番だけ（off・段を落とした番・候補の無い番は、プロンプトも meta も今と1字も同じ）。道の番号は段の丸数字の順。
//      駅の id は根拠「判断する道の駅:」（route-map-extras が段を残した番だけ足す）→ interest-leaf が flow_marks.rfc に写す → brainRouteAnswerOf が番号を駅に戻す。
//      頼みを付けるのは brain-core の地図の文の入口（apply-route-map.applyRouteBrainTextIfEnabled）の1つだけ。② の読みの駅（brain-read-first）の地図の行にも
//      段は出るが頼みは付けない＝答えの番号は決まりの駅の地図の行（決定論の位置）の段。
//   ③ 入れ物: 欄 route_fit: { roads: [{ n, fit: yes|no, why: 札 }], to }。札は1道に1つ・6つ（words・facts・timing・mood・numbers・other・迷う時はこの順）。
//      形が違う・本数が違う・番号が候補の外・札が6つの外・to が 0〜本数の外は null。to が当てはまらない道（fit no）を指す番は to を null にして
//      材料の印 brain_route_fit_clash（記録だけ）。digest の rfa（当てはまる本数/見せた本数:向かう道）。書き手には渡さない（BRAIN_FIELD_ROUTE none＝案1）。
//   ④ 言い直し（私の要約）: 道ごとに当てはまるかを訳の札と一緒にブレインに決めさせ、この番で向かう道を1つ書かせる。夜の数えで、向かう道と書き手の誘導先・
//      竹内さんの実際の次の駅（型 T14 で時刻をそろえる）を比べ、5段目で書き手に渡すか（案2）を統括役が決める。
// テスト: app/lib/__tests__/brain-route-answer.test.ts（地図の文の頼みと根拠は app/lib/__tests__/route-map-extras.test.ts）

/** 答えの欄の名前（ブレインの JSON の最上位・meta の欄も同じ名前） */
export const BRAIN_ROUTE_ANSWER_FIELD = "route_fit";
/** 訳の札（1道に1つ・迷う時はこの順で先の物・統括役 12/30 21時台「words → facts → timing → mood → numbers → other」） */
export const BRAIN_ROUTE_FIT_WHY = ["words", "facts", "timing", "mood", "numbers", "other"] as const;
export type BrainRouteFitWhy = (typeof BRAIN_ROUTE_FIT_WHY)[number];
/** 札の意味（頼みの文と夜の数えの見出し）。words はお客様がその道に触れた言葉、mood は言葉に出ない温度感（書き分ける） */
export const BRAIN_ROUTE_FIT_WHY_JA: Readonly<Record<BrainRouteFitWhy, string>> = {
  words: "その道に触れた頼み・問い・断り",
  facts: "会話と記録の事実（送った物件・内覧・見積 等）",
  timing: "時期・期日・間合い",
  mood: "温度感・押し引き・気持ち（迷い・不安を含む）",
  numbers: "地図と木の数",
  other: "どれにも当たらない",
};
/** 根拠の頭（判断する道の駅:<駅 id>,<駅 id>…・段の丸数字の順・段を地図の文に残した番だけ） */
export const BRAIN_ROUTE_FIT_VIAS_EVIDENCE = "判断する道の駅:";
/** to が当てはまらない道を指した番の材料の印（記録だけ） */
export const BRAIN_ROUTE_FIT_CLASH_MARK = "brain_route_fit_clash";
/** 頼みの文の見出し（地図の文の最後の1行の頭） */
export const BRAIN_ROUTE_ASK_HEAD = "【出力に足す欄（判断する道）】";
const CIRCLED = "①②③④⑤⑥⑦⑧⑨";
/** 駅の id の形（地図の駅・終わりの札 end:…） */
const VIA_RE = /^(?:end:)?[a-z_]{1,40}$/;

export type BrainRouteRoad = { n: number; via: string; fit: "yes" | "no"; why: BrainRouteFitWhy };
/** meta.route_fit の値（roads は番号の順・to＝この番で向かう道の番号・0＝まだどれにも向かわない・null＝当てはまらない道を指した） */
export type BrainRouteAnswer = { roads: BrainRouteRoad[]; to: number | null };

/** 根拠の1つ（route-map-extras が段を残した番だけ足す・vias は段の丸数字の順） */
export const brainRouteFitViasEvidenceOf = (vias: ReadonlyArray<string>): string => `${BRAIN_ROUTE_FIT_VIAS_EVIDENCE}${vias.join(",")}`;
/** 駅の id の並び（flow_marks.rfc の値・"a,b,c"）。形が違う・空・9本より多い時は [] */
export function brainRouteFitViasListOf(v: unknown): string[] {
  if (typeof v !== "string" || !v) return [];
  const xs = v.split(",");
  return xs.length <= CIRCLED.length && xs.every((x) => VIA_RE.test(x)) ? xs : [];
}
/** 根拠 → flow_marks.rfc の値（根拠が無い・形が違う時は null） */
export function brainRouteFitViasOf(evidence: ReadonlyArray<string> | null | undefined): string | null {
  const e = (evidence ?? []).find((x) => x.startsWith(BRAIN_ROUTE_FIT_VIAS_EVIDENCE));
  const v = e ? e.slice(BRAIN_ROUTE_FIT_VIAS_EVIDENCE.length) : "";
  return brainRouteFitViasListOf(v).length ? v : null;
}

/** 頼みの文（地図の文の最後の1行・n＝見せた道の本数）。札の意味と迷う時の順を書く。数は材料で道を決めるのはブレイン（P0 9eb6aa9c） */
export function brainRouteAnswerFieldOf(n: number): string {
  const k = Math.max(1, Math.min(CIRCLED.length, Math.floor(Number.isFinite(n) ? n : 1)));
  const range = k === 1 ? "①の1本" : `①〜${CIRCLED[k - 1]}の${k}本`;
  const tags = BRAIN_ROUTE_FIT_WHY.map((w) => `${w}＝${BRAIN_ROUTE_FIT_WHY_JA[w]}`).join("／");
  return `${BRAIN_ROUTE_ASK_HEAD}上の地図の行（決定論の位置）の「判断する道」${range}を1本ずつ、今のお客様に当てはまるかを会話と把握から判断し、JSON の最上位に次の欄も足す: ` +
    `"${BRAIN_ROUTE_ANSWER_FIELD}": {"roads": [{"n": 道の番号（①＝1）, "fit": "yes|no", "why": "${BRAIN_ROUTE_FIT_WHY.join("|")}"}（${k}本全部・1本に札1つ）], ` +
    `"to": この番の一手で向かう道の番号（fit が yes の道から1つ・まだどれにも向かわない番は 0）}。札（迷う時は左が先）: ${tags}。数は材料で、どの道で進めるかはあなたが決める。`;
}

/** 地図の位置に頼みの文を付ける（根拠「判断する道の駅:」がある番だけ・無い番は同じ物を返す＝off と1字も同じ）。地図の文の入口だけが呼ぶ */
export function withBrainRouteAsk<L extends { evidence: ReadonlyArray<string>; ask?: string }>(loc: L): L {
  const v = brainRouteFitViasOf(loc.evidence);
  return v ? { ...loc, ask: brainRouteAnswerFieldOf(brainRouteFitViasListOf(v).length) } : loc;
}

const numOf = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^\d{1,2}$/.test(s)) return Number(s);
  const i = s.length === 1 ? CIRCLED.indexOf(s) : -1;
  return i >= 0 ? i + 1 : null;
};
const WHY_SET: ReadonlySet<string> = new Set<string>(BRAIN_ROUTE_FIT_WHY);

/**
 * 答えの欄を形で確かめる（純関数）。vias＝見せた道の駅（段の順）。道は vias の本数ちょうど・番号は 1〜本数を1回ずつ・fit は yes か no・
 * 札は6つのどれか・to は 0〜本数の整数（番号は数か数の字か丸数字）。どれか1つでも外れたら null。to が fit no の道を指す時は to を null にして clash
 */
export function brainRouteAnswerRead(v: unknown, vias: ReadonlyArray<string>): { answer: BrainRouteAnswer; clash: boolean } | null {
  const n = vias.length;
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as { roads?: unknown; to?: unknown }) : null;
  if (!n || !o || !Array.isArray(o.roads) || o.roads.length !== n) return null;
  const roads: BrainRouteRoad[] = [];
  for (const x of o.roads as unknown[]) {
    const r = x && typeof x === "object" && !Array.isArray(x) ? (x as { n?: unknown; fit?: unknown; why?: unknown }) : null;
    const k = r ? numOf(r.n) : null;
    const fit = r && typeof r.fit === "string" ? r.fit.trim().toLowerCase() : "";
    const why = r && typeof r.why === "string" ? r.why.trim().toLowerCase() : "";
    if (k === null || k < 1 || k > n || roads.some((y) => y.n === k)) return null;
    if ((fit !== "yes" && fit !== "no") || !WHY_SET.has(why)) return null;
    roads.push({ n: k, via: vias[k - 1], fit: fit as "yes" | "no", why: why as BrainRouteFitWhy });
  }
  roads.sort((a, b) => a.n - b.n);
  const to = numOf(o.to);
  if (to === null || to < 0 || to > n) return null;
  const clash = to > 0 && roads[to - 1].fit !== "yes";
  return { answer: { roads, to: clash ? null : to }, clash };
}

/**
 * brain-core の meta の欄の値（今ある meta の式に値を入れるだけの1行から呼ぶ）。頼んでいない番（flow_marks.rfc が無い）は undefined＝meta に何も足さない。
 * 答えの無い番・形が違う答えは null。to が当てはまらない道を指した番は to を null にし、材料の印 brain_route_fit_clash＝1（書くだけ・読まない）
 */
export function brainRouteAnswerOf(parsed: unknown, flow: object | null | undefined, marks: Record<string, number>): BrainRouteAnswer | null | undefined {
  const vias = brainRouteFitViasListOf((flow as { rfc?: unknown } | null | undefined)?.rfc);
  if (!vias.length) return undefined;
  const raw = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>)[BRAIN_ROUTE_ANSWER_FIELD] : undefined;
  const r = brainRouteAnswerRead(raw, vias);
  if (r && r.clash) marks[BRAIN_ROUTE_FIT_CLASH_MARK] = 1;
  return r ? r.answer : null;
}

/**
 * digest の rfa（brain-layers.toFreshDigest）: "<当てはまる本数>/<見せた本数>:<向かう道>"（向かう道 -＝まだ向かわない・!＝当てはまらない道を指した）。
 * 答えが無い・形が違う番は "?/<見せた本数>"。頼んでいない番（rfc が無い）は null＝digest に出さない
 */
export function brainRouteAnswerDigestOf(answer: unknown, rfc: unknown): string | null {
  const n = brainRouteFitViasListOf(rfc).length;
  if (!n) return null;
  const a = answer && typeof answer === "object" && !Array.isArray(answer) ? (answer as { roads?: unknown; to?: unknown }) : null;
  if (!a || !Array.isArray(a.roads) || a.roads.length !== n) return `?/${n}`;
  const yes = (a.roads as Array<{ fit?: unknown } | null>).filter((r) => !!r && r.fit === "yes").length;
  const to = a.to === null ? "!" : a.to === 0 ? "-" : typeof a.to === "number" && Number.isInteger(a.to) ? String(a.to) : "?";
  return `${yes}/${n}:${to}`;
}
