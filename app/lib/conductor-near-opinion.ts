// app/lib/conductor-near-opinion.ts — 入口の意見: 近い竹内さんの番の多数の一手を、その番の要約と1組でブレインの材料に渡す（純関数・DB/LLM なし）
//
// 2026-11-07 作業員4（弱い所 270・271・統括役の決め）:
//   270: 入口の統括の読みは記録だけで、ブレインの材料に何も渡していなかった。271: 近い番の表（conductor_turn_vectors）を、ブレインの手前で読む所が無かった。
//   KB dc0d77cf（11/06 実測・竹内さんの番 1,030）: 自己申告の自信より「近い竹内さんの番の束（距離0.2以内に5件以上）の過半数の割合」の方が当たりと揃う
//     （0.8以上 83%・0.65〜0.8 72%・0.5〜0.65 57%）。0.8以上は KB 75da346a（20件・8割）の決める側の線に届く。
//   KB P0 575a7cd5 ④: ベクトルは数の重みではなく、竹内さんの近い過去の番で何をしたかを引くために使う。
//   KB e786394e: 割合（読み）だけの材料はブレインを動かさない（11/06 に3回）。竹内さんの一手（返信／AIX【〇〇】）と、その番の要約・竹内さんの実際の文を1組で渡す。
//   決めるのはブレイン。この1行は意見で、この番の材料と食い違えば材料を採る（理由は reason に）。
//   切替: CONDUCTOR_NEAR_OPINION（11/11 から既定 on・=off で止める）。線: 束 0.2・5件以上・過半数の割合 0.8 以上の時だけ（それ未満は何も渡さない）
// テスト: app/lib/__tests__/conductor-near-opinion.test.ts
//
// 2026-12-26 作業員W1（台帳 #1765・統括役の OK「近い番の意見をブレインに届ける」・KB 4c9a9e9a バックデータ最重要・92c024b6 連携・75e7121d 根本）:
//   本番の 30日（digest.nop）: 読み 1,028回のうち 時間切れ 769（状況の文→埋め込み→RPC の途中で 2秒）・黙る 249（うち近い番 5件以上 213＝割合 0.8 に届かない）・出た 10。
//   ① 形: 順に行う手の1つ（入口の意見の読み→材料の1行）の「待ちの枠」と「1行の言い方」を替える。分かれ道・合流は足さない。
//   ② 前提: 入口＝竹内さんの番の表（conductor_turn_vectors・AIX の番 379 のうちピッカーまで分かるのは 72＝物件確認した だけ）。
//      例外は今まで通り: 近い番 5件未満・申込以降・読めない時は何も渡さない（ブレインは今まで通り）。
//   ③ 入れ物: 材料の1行（brain-core の customerStateBlockText）と digest.nop（60字）。1行で上位2つと割合を表せる。brain-core は待ちの秒の1か所だけ（同じ行で関数に）。
//   ④ 言い直し: 黙っていた番と時間切れの番に、近い竹内さんの番の上位2つの一手（返信は種類・AIX はボタン×ピッカー＝#1736 の鍵）と割合を材料として渡す。
//      決めるのはブレイン（決め打ち・多数決にしない＝770c76bb ⑤）。
//   切替（どちらも段で読む・既定 off＝今と1字も同じ）: NEAR_OPINION_WAIT（待ち 2秒→5秒）・NEAR_OPINION_TOP2（「0.8 以上の1つ」→「上位2つの一手と割合」）
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
// 2026-11-11 統括役の OK（作業員4: 表の作り直し 318→1,122 の後・INJECT 6問×2 で道 9/12 対 off 11/18・本質 8/12 対 7/18・悪化0）: 既定 on。止める =off
export const nearOpinionOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.CONDUCTOR_NEAR_OPINION ?? "").trim().toLowerCase() !== "off";

export const NEAR_OPINION_BAND = 0.2;
export const NEAR_OPINION_MIN_N = 5;
export const NEAR_OPINION_MIN_SHARE = 0.8;

/** 入口の意見の読みを待つ ms（#1765）: NEAR_OPINION_WAIT が on なら 5秒・off（既定）は今の 2秒 */
export const NEAR_OPINION_WAIT_OFF_MS = 2_000;
export const NEAR_OPINION_WAIT_ON_MS = 5_000;
export const nearOpinionWaitMs = (env: Env = typeof process !== "undefined" ? process.env : {}): number =>
  stagedOn("NEAR_OPINION_WAIT", env, STAGE_OFF) ? NEAR_OPINION_WAIT_ON_MS : NEAR_OPINION_WAIT_OFF_MS;
/** 1行の言い方を「上位2つの一手と割合」にするか（#1765）: NEAR_OPINION_TOP2・既定 off */
export const nearOpinionTop2On = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("NEAR_OPINION_TOP2", env, STAGE_OFF);

export type NearTurnRow = { key: string; distance: number; route: "aix" | "reply"; aix: string | null; picker?: string | null; situation?: string | null; focus?: string | null };
/** 上位の一手の1つ（#1765）。key は "AIX:ボタン" か "AIX:ボタン/ピッカーの値"（#1736 の鍵）／"返信:種類" */
export type NearTopMove = { key: string; move: "返信" | "AIX"; aix: string | null; picker: string | null; replyFocus: string | null; count: number; share: number; exemplar: NearTurnRow };
/** 上位2つ（#1765）: n＝束の中の数（種類の分からない番も数える）・replyN／aixN＝返信か AIX かの内訳・top＝多い順に2つまで */
export type NearTop2 = { n: number; replyN: number; aixN: number; top: NearTopMove[] };
/** replyFocus: 返信の側の竹内さんの重点の多数（v2 の focus・11/07 統括役の決め「一手の名前を返信の種類まで」）。分からなければ null
 *  top2: NEAR_OPINION_TOP2 の時だけ（move／aix／share／agree／exemplar は1つ目の一手の物） */
export type NearOpinion = { move: "返信" | "AIX"; aix: string | null; share: number; n: number; agree: number; exemplar: NearTurnRow; replyFocus?: string | null; top2?: NearTop2 };

// 2026-11-07 作業員4（試験 nop3-on2: 「返信」とだけ言うと、約束の 2段:pickup がブレインの中で素の返信に寄った＝q362・q367 の本質が ✕）:
//   返信の種類を v2 の重点（conductor-focus.FOCUS_KINDS）で名前にする。約束の文は turn_contract の route=promise と並べて言う
export const REPLY_KIND_LABEL: Record<string, string> = {
  promise_make: "返信（確かめる・探してお送りする約束の文＝2段の約束・turn_contract の route は promise）",
  promise_keep: "返信（約束の結果を伝える文）",
  answer: "返信（聞かれた事に本文で答える）",
  ease: "返信（不安を消す文）",
  close: "返信（内覧・申込へ誘う文）",
  propose: "返信（次の一手・物件や条件を出す文）",
  relation: "返信（受け止めて関係を続ける文）",
};

/** 近い番から多数の一手（返信か AIX か）を1つ。束の中が minN 未満・割合が minShare 未満なら null（意見を出さない）
 *  top2（既定は NEAR_OPINION_TOP2 の段）: 割合の線を使わず上位2つ（nearOpinionTop2）を1つ目の一手の形で返す（minShare は使わない） */
export function nearOpinion(rows: ReadonlyArray<NearTurnRow>, o: { band?: number; minN?: number; minShare?: number; top2?: boolean } = {}): NearOpinion | null {
  if (o.top2 ?? nearOpinionTop2On()) return nearOpinionOfTop2(nearOpinionTop2(rows, o));
  const band = o.band ?? NEAR_OPINION_BAND, minN = o.minN ?? NEAR_OPINION_MIN_N, minShare = o.minShare ?? NEAR_OPINION_MIN_SHARE;
  const inside = rows.filter((r) => Number.isFinite(r.distance) && r.distance <= band).sort((a, b) => a.distance - b.distance);
  if (inside.length < minN) return null;
  const aixN = inside.filter((r) => r.route === "aix").length, replyN = inside.length - aixN;
  const move: "返信" | "AIX" = aixN > replyN ? "AIX" : "返信";
  const agree = Math.max(aixN, replyN);
  const share = Math.round((agree / inside.length) * 100) / 100;
  if (share < minShare) return null;
  const same = inside.filter((r) => (move === "AIX" ? r.route === "aix" : r.route === "reply"));
  // AIX の側は、その中で一番多い種類（同数なら近い方）
  let aix: string | null = null;
  if (move === "AIX") {
    const c = new Map<string, number>();
    for (const r of same) c.set(r.aix ?? "aix_unknown", (c.get(r.aix ?? "aix_unknown") ?? 0) + 1);
    aix = [...c.entries()].sort((a, b) => b[1] - a[1] || same.findIndex((r) => (r.aix ?? "aix_unknown") === a[0]) - same.findIndex((r) => (r.aix ?? "aix_unknown") === b[0]))[0][0];
  }
  // 返信の側は、その中で一番多い重点（同数なら近い方・分からない行は数えない）
  let replyFocus: string | null = null;
  if (move === "返信") {
    const known = same.filter((r) => !!r.focus && !!REPLY_KIND_LABEL[r.focus]);
    if (known.length) {
      const c = new Map<string, number>();
      for (const r of known) c.set(r.focus!, (c.get(r.focus!) ?? 0) + 1);
      replyFocus = [...c.entries()].sort((a, b) => b[1] - a[1] || known.findIndex((r) => r.focus === a[0]) - known.findIndex((r) => r.focus === b[0]))[0][0];
    }
  }
  const exemplar = (move === "AIX" ? same.find((r) => (r.aix ?? "aix_unknown") === aix) : (replyFocus ? same.find((r) => r.focus === replyFocus) : same[0])) ?? same[0];
  return { move, aix, share, n: inside.length, agree, exemplar, replyFocus };
}

/** 一手の鍵（#1765・純関数）: AIX はボタン×ピッカー（#1736 の鍵の作り方＝"ボタン" か "ボタン/ピッカーの値"）・返信は種類（重点）。
 *  種類の分からない番（aix_unknown・重点なしの返信）は null＝順位に入れない（束の数 n には数える） */
export function nearMoveKeyOf(r: NearTurnRow): string | null {
  if (r.route === "aix") {
    const a = String(r.aix ?? "").trim();
    if (!a || a === "aix_unknown") return null;
    const p = String(r.picker ?? "").trim();
    return `AIX:${p ? `${a}/${p}` : a}`;
  }
  return r.focus && REPLY_KIND_LABEL[r.focus] ? `返信:${r.focus}` : null;
}

/** 近い番から上位2つの一手と割合（#1765・純関数）。束の中が minN 未満・順位に入る番が無ければ null。
 *  順は数の多い順・同数は近い番が先。割合は束の中の数 n で割る（2つの和が 1 にならなくてよい＝残りは他の一手） */
export function nearOpinionTop2(rows: ReadonlyArray<NearTurnRow>, o: { band?: number; minN?: number } = {}): NearTop2 | null {
  const band = o.band ?? NEAR_OPINION_BAND, minN = o.minN ?? NEAR_OPINION_MIN_N;
  const inside = rows.filter((r) => Number.isFinite(r.distance) && r.distance <= band).sort((a, b) => a.distance - b.distance);
  if (inside.length < minN) return null;
  const aixN = inside.filter((r) => r.route === "aix").length;
  const c = new Map<string, { count: number; first: number; exemplar: NearTurnRow }>();
  inside.forEach((r, i) => {
    const k = nearMoveKeyOf(r);
    if (!k) return;
    const e = c.get(k);
    if (e) e.count++; else c.set(k, { count: 1, first: i, exemplar: r });
  });
  const top: NearTopMove[] = [...c.entries()].sort((a, b) => b[1].count - a[1].count || a[1].first - b[1].first).slice(0, 2).map(([key, e]): NearTopMove => {
    const isAix = key.startsWith("AIX:");
    const body = key.slice(key.indexOf(":") + 1);
    const slash = body.indexOf("/");
    return {
      key, move: isAix ? "AIX" : "返信",
      aix: isAix ? (slash >= 0 ? body.slice(0, slash) : body) : null,
      picker: isAix && slash >= 0 ? body.slice(slash + 1) : null,
      replyFocus: isAix ? null : body,
      count: e.count, share: Math.round((e.count / inside.length) * 100) / 100, exemplar: e.exemplar,
    };
  });
  if (!top.length) return null;
  return { n: inside.length, replyN: inside.length - aixN, aixN, top };
}

/** 上位2つを1つ目の一手の形に（brain-core の digest・server の手本の文の読みは今の形のまま使う） */
export function nearOpinionOfTop2(t: NearTop2 | null): NearOpinion | null {
  if (!t || !t.top.length) return null;
  const a = t.top[0];
  return { move: a.move, aix: a.aix, share: a.share, n: t.n, agree: a.count, exemplar: a.exemplar, replyFocus: a.replyFocus, top2: t };
}

/** 物件確認した の結果のピッカー（スタッフが確かめてから選ぶ・ブレインは check_pattern を空にする）。aix-catalog.ts の RESULT_PICKERS と同じ（変える時は両方） */
const NEAR_RESULT_PICKERS: ReadonlySet<string> = new Set(["available", "unavailable", "alternative", "exclusive"]);
/** 上位の一手の名前（材料の1行の中の呼び方） */
export function nearTopMoveLabel(m: NearTopMove): string {
  if (m.move === "AIX") {
    const k = m.picker ? `${m.aix}/${m.picker}` : String(m.aix ?? "aix_unknown");
    return `AIX【${k}】${m.aix === "property_check_result" && m.picker && NEAR_RESULT_PICKERS.has(m.picker) ? "（結果のピッカーはスタッフが確かめて選ぶ）" : ""}`;
  }
  return (m.replyFocus && REPLY_KIND_LABEL[m.replyFocus]) || "返信";
}

/** 上位2つの材料の1行（#1765）。takeuchiText は1つ目の一手の一番近い番の、伏せ済みの竹内さんの実際の最初の文（無ければ省く） */
export function nearTop2Line(t: NearTop2 | null, takeuchiText?: string | null): string {
  if (!t || !t.top.length) return "";
  const [a, b] = t.top;
  const pc = (s: number) => Math.round(s * 100);
  const gist = situationGist(a.exemplar.situation);
  const tx = (takeuchiText ?? "").replace(/\s+/g, " ").trim();
  const tt = tx ? `・竹内さんの実際の文「${tx.length > 70 ? tx.slice(0, 70) + "…" : tx}」` : "";
  // 返信か AIX かの道の割合が線（0.8）以上の時だけ、今までの実測（KB dc0d77cf: 約8割）を添える。一手の細かさ（種類・ボタン×ピッカー）の割合には当たりの実測が無いので言わない
  const routeMaj = Math.max(t.replyN, t.aixN), routeShare = routeMaj / t.n;
  const routeNote = routeShare >= NEAR_OPINION_MIN_SHARE ? `返信か AIX かは近い番の ${pc(routeShare)}% が ${t.aixN > t.replyN ? "AIX" : "返信"}（この割合の時、竹内さんと同じ道は約8割当たる＝過去の番で実測）。` : "";
  const second = b ? `・②${nearTopMoveLabel(b)} ${b.count}件（${pc(b.share)}%）` : "（2つ目の一手なし）";
  return `【入口の意見・近い竹内さんの番の上位2つ（12/26）】この番に近い竹内さんの過去の番 ${t.n}件（返信 ${t.replyN}・AIX ${t.aixN}）で、竹内さんの最初の一手の上位2つは ①${nearTopMoveLabel(a)} ${a.count}件（${pc(a.share)}%）${second}。①の一番近い番: お客様「${gist || "（要約なし）"}」→ 竹内さんは ${nearTopMoveLabel(a)}${tt}。${routeNote}これは近い番の数え（材料の1つ）で、決めるのはブレイン（割合の多い方に決め打ちしない）。この番の材料（送った物・約束・確認の結果・今の駅）に合う方を採り、どちらとも食い違う時は材料を採って reason にその理由を書く。`;
}

/** 上位2つの digest の1語（#1765・digest.nop は 60字で切られる＝割合は %・返信は R・AIX は A）。例 "T2/A:property_check_result/available=38;R:promise_make=25" */
export const nearTop2Digest = (t: NearTop2 | null) => (t && t.top.length ? `T2/${t.top.map((m) => `${m.move === "AIX" ? "A" : "R"}:${m.key.slice(m.key.indexOf(":") + 1)}=${Math.round(m.share * 100)}`).join(";")}` : "-");

/** 竹内さんの返信の文が約束の形か（11/07 統括役の決め (a)・竹内さんの120日の数えと同じ形: 探してお送り／確認させて頂きます・確認出来次第／作成しお送り）。純関数 */
export function isPromiseText(t: string): boolean {
  return /(ピックアップ|お探し)(して|させて|致し|し)?[^。！!\n]{0,30}お送り|確認(させて|致し|いたし)(頂き|ます)|確認(出来|でき)次第|作成し[^。！!\n]{0,10}お送り/.test(t);
}

/** 状況の文（turnSituationText の形）から、お客様の発言の部分だけを短く（伏せ済みの文だけを渡す） */
export function situationGist(situation: string | null | undefined, max = 60): string {
  if (!situation) return "";
  const cust = /お客様:\s*([\s\S]*)$/.exec(situation)?.[1] ?? "";
  const scene = /場面:\s*(.+)/.exec(situation)?.[1]?.trim() ?? "";
  const c = cust.replace(/\s+/g, " ").trim();
  return `${scene ? `［${scene}］` : ""}${c.length > max ? c.slice(0, max) + "…" : c}`;
}

/** ブレインの材料の1行（意見が無ければ ""）。takeuchiText は伏せ済みの竹内さんの実際の最初の文（無ければ省く） */
export function nearOpinionLine(op: NearOpinion | null, takeuchiText?: string | null): string {
  if (!op) return "";
  if (op.top2) return nearTop2Line(op.top2, takeuchiText); // #1765 NEAR_OPINION_TOP2 の時だけ（top2 は nearOpinionOfTop2 が付ける）
  const moveLabel = op.move === "AIX" ? `AIX【${op.aix ?? "aix_unknown"}】` : (op.replyFocus && REPLY_KIND_LABEL[op.replyFocus]) || "返信";
  const gist = situationGist(op.exemplar.situation);
  const t = (takeuchiText ?? "").replace(/\s+/g, " ").trim();
  const tt = t ? `・竹内さんの実際の文「${t.length > 70 ? t.slice(0, 70) + "…" : t}」` : "";
  return `【入口の意見・近い竹内さんの番（11/07）】この番に近い竹内さんの過去の番 ${op.n}件のうち ${op.agree}件（${Math.round(op.share * 100)}%）で、竹内さんの最初の一手は ${moveLabel}。一番近い番: お客様「${gist || "（要約なし）"}」→ 竹内さんは ${moveLabel}${tt}。この割合の時、竹内さんと同じ一手は約8割当たる（過去の番で実測）。この番の材料（送った物・約束・確認の結果）と食い違わなければ同じ一手を採り、食い違う時は材料を採って reason にその理由を書く。`;
}

/** 読む側の1行の一手の名前（#1793）: ブレインの1行と同じ呼び方（AIX【ボタン（/ピッカー）】・返信は種類）から、ブレイン向けの添え書き（結果のピッカーの注意）を外した物 */
const readMoveLabelOf = (m: { move: "返信" | "AIX"; aix: string | null; picker?: string | null; replyFocus?: string | null }): string =>
  m.move === "AIX" ? `AIX【${m.aix ? `${m.aix}${m.picker ? `/${m.picker}` : ""}` : "aix_unknown"}】` : (m.replyFocus && REPLY_KIND_LABEL[m.replyFocus]) || "返信";
/**
 * 2026-12-26 作業員W1（台帳 #1793）: 読む側（文の統括の設計図・届いたかの確かめ・nearParts）に渡す1行（意見が無ければ ""）。ブレインの材料の1行（nearOpinionLine）と同じ op から作る。
 *   入れない物: 一番近い番のお客様の言葉（他の方の会話）・竹内さんの実際の文・ブレインへの指示（meta は会話の行に残り、書き手が他の方の言葉を写さない）。一番近い番は場面の名前だけ。
 *   形は上位2つ（NEAR_OPINION_TOP2）でも同じ「N件のうち M件（P%）で、竹内さんの最初の一手は X。」（decided-subfields.nearParts が型・一手・なぜを読める）。
 *   置くのは conductor-near-opinion-server（trace.read）→ brain-core の meta.near_opinion_line（near-opinion-line.nearOpinionLineForMeta）
 */
export function nearOpinionReadLine(op: NearOpinion | null): string {
  if (!op) return "";
  const pc = (s: number) => Math.round(s * 100);
  const [a, b] = op.top2?.top ?? [];
  const label = readMoveLabelOf(a ?? { move: op.move, aix: op.aix, replyFocus: op.replyFocus ?? null });
  const second = b ? `2つ目は ${readMoveLabelOf(b)} ${b.count}件（${pc(b.share)}%）。` : "";
  const scene0 = (/場面:\s*(.+)/.exec(op.exemplar?.situation ?? "")?.[1] ?? "").trim().slice(0, 24);
  const scene = scene0 === "不明" ? "" : scene0; // 状況の文の「場面: 不明」は名前にならない
  return `近い竹内さんの番 ${op.n}件のうち ${op.agree}件（${pc(op.share)}%）で、竹内さんの最初の一手は ${label}。${second}${scene ? `一番近い番: ［${scene}］` : ""}`;
}

/** digest の1語（例 "AIX:property_send:6:0.83" / "返信:5:1"）。意見なしは "-"。上位2つ（#1765）は "T2/…"（nearTop2Digest・読むのは下の nearOpinionMovesOfDigest） */
export const nearOpinionDigest = (op: NearOpinion | null) => (op?.top2 ? nearTop2Digest(op.top2) : op ? `${op.move === "AIX" ? `AIX:${op.aix}` : `返信${op.replyFocus ? `/${op.replyFocus}` : ""}`}:${op.n}:${op.share}` : "-");

/** digest.nop から読んだ意見の一手（返信か AIX か）と割合（0〜1・読めない時 null） */
export type NearDigestMove = { move: "AIX" | "返信"; share: number | null };
/**
 * 2026-12-26 作業員W1（#1765・段を上げる前の読み手）: digest.nop（brain-core が `${nearOpinionDigest}|${inBand}` を書き、記録は頭60字）から意見の一手を上から読む。
 *   旧の形 "返信/promise_make:40:0.98|40"・"AIX:property_send:6:0.83" は1つ、上位2つの形 "T2/A:x/y=38;R:promise_make=25|40" は2つまで（60字で切れた2つ目も種類は読む）。
 *   意見なし "-|12"・"timeout"・空は []。朝の見張り audit-near-opinion-daily がこの関数で読む（書く形と読む形を同じ部品に置く）
 */
export function nearOpinionMovesOfDigest(nop: string | null | undefined): NearDigestMove[] {
  const raw = String(nop ?? "");
  const s = raw.split("|")[0].trim();
  if (!s || s === "timeout" || s.startsWith("-")) return [];
  if (s.startsWith("T2/")) {
    // 「|件数」まで残っていない＝60字で一手の途中が切れた（最後の一手の割合の数字は切れているかもしれない＝読まない）
    const cut = raw.length >= 60 && !raw.includes("|");
    const parts = s.slice(3).split(";");
    return parts.flatMap((p, i): NearDigestMove[] => {
      const move = p.startsWith("A:") ? "AIX" : p.startsWith("R:") ? "返信" : null;
      if (!move) return [];
      const m = cut && i === parts.length - 1 ? null : /=(\d{1,3})$/.exec(p);
      return [{ move, share: m ? Number(m[1]) / 100 : null }];
    }).slice(0, 2);
  }
  const move = s.startsWith("AIX") ? "AIX" : s.startsWith("返信") ? "返信" : null;
  if (!move) return [];
  const m = /:(\d+(?:\.\d+)?)$/.exec(s);
  return [{ move, share: m ? Number(m[1]) : null }];
}
