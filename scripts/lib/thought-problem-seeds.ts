// scripts/lib/thought-problem-seeds.ts — #1624 ④考え⇔試験の問題の種（takeuchi_thought_problems の status='seed'）を竹内さんの決めから作る（純関数・DB なし・LLM なし）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 4d192a1b「試験の部分の質…第2の竹内も連携して」・台帳 #1624 (c)・統括役「直近30日の決めで問題の無い物から・竹内さんの番の多い場面の順」）:
//   1つの決めから境目の種を3つまで（「A→X」の組・「〜には付けない／付ける」の形。どれも無ければ決め全体で1つ）。
//   正解の出どころ（gold_source）は竹内さんの決めの本文（decision_text＝決めの記録）か、竹内さんの送った文（owner_send＝決めの「」の言い回しをそのまま含む竹内さんの送信の記録）だけ。
//   従業員の番は正解にしない（記録の表には竹内さん本人の送信しか入っていない＝ここでは選びようがない）。
//   考え（thought_id）は、決めを根拠に持つ考え（kb_ids）→ 無ければ語の表（THOUGHT_WORDS・私の読み・決定論）で一番当たる考え。当たらない決めは種にせず noThought に数える（＝考えの表の穴の候補）。
//   種を問題にするのは試験の側（W2 の夜の作り直し・problems.json の thoughts 欄はこの表の写し）。ここは種まで
import { ST2_THOUGHT_ID_RE } from "../../app/lib/second-takeuchi-records";

export type SeedDecision = { recordId: number; kbId: string; quote: string; context: string | null; scene: string | null; saidAt: string };
export type SeedThought = { id: string; kind: string; kb_ids: string[] };
export type SeedSend = { recordId: number; quote: string; scene: string | null; saidAt: string };
export type SeedRow = {
  thought_id: string; problem_id: string; side: "yes" | "no" | "guard"; value: string | null; kb_id: string; move: string | null; polarity: "must" | "must_not" | null;
  gold_source: "owner_send" | "decision_text" | "owner_answer"; gold_record_id: number; origin: "new_decision" | "miss_seed" | "backfill" | "manual"; status: "seed"; created_by: string;
};
export const SEED_CREATED_BY = "thought-problem-seeds（#1624）";

/** 考えごとの語（決めの文に出たら当たり・私の読み・正本は考えの表の statement と根拠の決め）。具体的な考え（書き方・順番）を先に見る */
export const THOUGHT_WORDS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["st:nanitozo_by_end_role", ["何卒"]],
  ["st:blank_after_greeting", ["空行", "1行あけ", "一行あけ", "140字"]],
  ["st:greeting_overnight", ["一晩", "翌朝", "お世話になっております"]],
  ["st:returning_opening", ["久しぶり", "お久しぶり"]],
  ["or:estimate_next_by_stage", ["見積書を送った後", "見積の後", "見積書の後"]],
  ["or:invite_after_resolved", ["迷いが解け", "問題が無いと分か", "質問だけの番"]],
  ["or:confirm_before_add_viewing", ["内覧に足", "一緒にご案内", "足したい"]],
  ["ax:stage", ["内覧済", "内覧まだ", "内覧が決ま", "申込の経験", "申込したこと", "申込中", "審査中", "初回", "送付後", "申込から戻"]],
  ["ax:property_state", ["空室", "退去予定", "募集終了", "専任", "申込あり", "他の方の申込", "まだ見られない"]],
  ["ax:certainty", ["資料に", "確かめ", "確認した", "確認の結果", "空きが", "未確認", "分からない時"]],
  ["ax:timing", ["入居まで", "110日", "時期", "時刻", "夜の", "日数", "期限", "〇月まで"]],
  ["ax:temperature", ["気に入", "迷い", "迷って", "検討中", "前向き", "はっきり見たい"]],
  ["ax:volume", ["1件", "複数", "たくさん", "まとめて送", "分けて送"]],
  ["ax:role_size", ["締め", "終える通", "終わり方", "長さ", "一言"]],
  ["ax:ask", ["値引", "理由の問い", "依頼", "頼まれて", "複数の依頼", "後の文で"]],
  ["ax:circumstance", ["他社", "遠方", "比べて"]],
  ["pr:aix_people_only", ["AIX で送", "人だけが知る", "スタッフだけが知る"]],
  ["pr:no_assert_without_basis", ["言い切", "確かめずに", "断定"]],
  ["pr:privacy", ["個人情報", "伏せ"]],
  ["pr:company_fact", ["会社の事実", "仲介手数料", "割引"]],
  ["pr:move_next_step", ["内覧へ誘", "申込へ", "扉", "次の一手", "次の一歩"]],
  ["pr:no_unasked", ["頼まれていない", "聞かれていない", "足さない"]],
  ["pr:no_push", ["急か", "押し付け", "誘わず"]],
];

/** 決めの題の頭（【決定】等）・終わりの（12/24 竹内さん…）を外し、頭と本文（— の後）に分ける */
export function splitDecisionTitle(text: string): { head: string; body: string } {
  let t = String(text ?? "").replace(/\s+/g, " ").trim().replace(/^【[^】]{1,12}】\s*/, "");
  t = t.replace(/[（(][^（）()]*(?:\d{1,2}\/\d{1,2}|竹内)[^（）()]*[）)]\s*$/, "").trim();
  const m = /^(.*?)\s*[—―]{1,2}\s*(.+)$/.exec(t);
  return m ? { head: m[1].trim(), body: m[2].trim() } : { head: t, body: "" };
}

const NEG_TO_POS: Readonly<Record<string, string>> = { 付けない: "付ける", 書かない: "書く", 入れない: "入れる", しない: "する", 誘わない: "誘う", 聞かない: "聞く", 送らない: "送る" };
export type Boundary = { side: "yes" | "no"; value: string | null; move: string | null; polarity: "must" | "must_not" | null };
/**
 * 決めの境目（3つまで）: ①「A→X」の組（A の時は X）②「A には付けない／は付ける」の形 ③「それ以外は／でない時は X」＝no の側。
 *   どれも無ければ決め全体で1つ（value=null・move=頭）
 */
export function decisionBoundaries(text: string, max = 3): Boundary[] {
  const { head, body } = splitDecisionTitle(text);
  const src = body || head;
  const out: Boundary[] = [];
  const push = (b: Boundary) => { if (out.length < max && !out.some((x) => x.value === b.value && x.move === b.move)) out.push(b); };
  const quoted = /「([^」]{2,40})」/.exec(head)?.[1] ?? null;
  for (const m of src.matchAll(/([^・／、。→]{2,40}?)→([^・／、。→]{1,40})/g)) push({ side: /^(?:それ以外|ほか|他)/.test(m[1].trim()) ? "no" : "yes", value: m[1].trim(), move: m[2].trim(), polarity: "must" });
  for (const m of src.matchAll(/([^・／、。→]{2,40}?)(?:には|では|は)(付けない|書かない|入れない|しない|誘わない|聞かない|送らない)/g)) {
    const pos = NEG_TO_POS[m[2]];
    push({ side: "yes", value: m[1].trim(), move: quoted ? `「${quoted}」を${pos}` : pos, polarity: "must_not" });
  }
  for (const m of src.matchAll(/([^・／、。→]{2,40}?)(?:には|は)(付ける|書く|入れる|誘う|聞く|送る)/g)) push({ side: "yes", value: m[1].trim(), move: quoted ? `「${quoted}」を${m[2]}` : m[2], polarity: "must" });
  if (!out.length) out.push({ side: "yes", value: null, move: head || null, polarity: null });
  return out;
}

/**
 * 決めの考え: 決めを根拠に持つ考え（kb_ids）→ 語の表。具体的な考え（書き方 st:・順番 or:・重点 em:）が1つでも当たればその中で、
 *   無ければ軸・原則の中で一番多く当たる考え（同じ数なら表の先）。表に無い考えは選ばない
 */
export function thoughtOfDecision(d: Pick<SeedDecision, "kbId" | "quote" | "context">, thoughts: ReadonlyArray<SeedThought>): { id: string; how: "evidence" | "words"; hits: string[] } | null {
  const known = new Set(thoughts.map((t) => t.id));
  const byEvidence = thoughts.find((t) => t.kb_ids.includes(d.kbId));
  if (byEvidence) return { id: byEvidence.id, how: "evidence", hits: [] };
  const text = `${d.context ?? ""}\n${d.quote}`;
  const pick = (specific: boolean) => {
    let best: { id: string; hits: string[] } | null = null;
    for (const [id, words] of THOUGHT_WORDS) {
      if (!known.has(id) || /^(?:st|or|em):/.test(id) !== specific) continue;
      const hits = words.filter((w) => text.includes(w));
      if (hits.length && (!best || hits.length > best.hits.length)) best = { id, hits };
    }
    return best;
  };
  const best = pick(true) ?? pick(false);
  return best ? { ...best, how: "words" } : null;
}

/** どの通にもある言い回し（これだけで決めの送信とは言えない＝種の正解の手がかりにしない） */
const COMMON_PHRASES: readonly string[] = ["お世話になっております", "よろしくお願い致します", "よろしくお願いいたします", "何卒よろしくお願い致します", "ありがとうございます"];
/** 決めの「」の言い回しの手がかり（〇〇さんを外し、空白・！で切った5字以上の切れ端のうち、どの通にもある言い回しでない物） */
export function decisionPhrases(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(/「([^」]{4,60})」/g)) {
    for (const seg of m[1].replace(/〇〇(?:さん|様)?/g, " ").split(/[\s　！!？?。、]+/)) {
      const p = seg.trim();
      if (Array.from(p).length >= 5 && !COMMON_PHRASES.some((c) => c.includes(p) || p.includes(c)) && !out.includes(p)) out.push(p);
    }
  }
  return out;
}
/** 竹内さんの送信で、決めの「」の言い回しの手がかりをそのまま含む物（同じ場面・決めの前後30日・近い順に1つ）。決めの場面が無ければ選ばない */
export function sendForDecision(d: SeedDecision, sends: ReadonlyArray<SeedSend>): SeedSend | null {
  const phrases = decisionPhrases(`${d.context ?? ""}\n${d.quote}`);
  if (!phrases.length || !d.scene) return null;
  const t = Date.parse(d.saidAt);
  return sends
    .filter((s) => s.scene === d.scene && Math.abs(Date.parse(s.saidAt) - t) <= 30 * 86_400_000 && phrases.some((p) => s.quote.includes(p)))
    .sort((a, b) => Math.abs(Date.parse(a.saidAt) - t) - Math.abs(Date.parse(b.saidAt) - t))[0] ?? null;
}

/** 試験の問題・spec に出る決めの id（8字・小文字）。文の中の8字の16進を全部拾う（W2 の decisions 欄・正解の注も入る） */
export function decisionIdsInExam(texts: ReadonlyArray<string>): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const m of String(t).matchAll(/(?<![0-9a-f])([0-9a-f]{8})(?![0-9a-f])/gi)) out.add(m[1].toLowerCase());
  return out;
}

/** 場面の順（竹内さんの送信の記録の多い順・同じ数は名前の順） */
export function sceneOrder(sends: ReadonlyArray<Pick<SeedSend, "scene">>): string[] {
  const n = new Map<string, number>();
  for (const s of sends) if (s.scene) n.set(s.scene, (n.get(s.scene) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

export type SeedPlan = { rows: SeedRow[]; decisions: number; withProblems: number; noThought: Array<{ kb8: string; scene: string | null }>; byThought: Record<string, number>; bySource: Record<string, number> };
/**
 * 直近の決め（問題の無い物）から種を作る。決めは場面の順（竹内さんの送信の多い場面から）→ 新しい順。
 *   1つの決め: 境目ごとに decision_text の種（problem_id seed:<kb8>:<n>）・言い回しを含む竹内さんの送信があれば owner_send の種を1つ（seed:<kb8>:s1）
 */
export function planSeeds(o: { decisions: ReadonlyArray<SeedDecision>; thoughts: ReadonlyArray<SeedThought>; sends: ReadonlyArray<SeedSend>; examIds: ReadonlySet<string>; origin?: SeedRow["origin"]; createdBy?: string }): SeedPlan {
  const order = sceneOrder(o.sends);
  const rank = (s: string | null) => { const i = s ? order.indexOf(s) : -1; return i < 0 ? order.length : i; };
  const fresh = o.decisions.filter((d) => !o.examIds.has(d.kbId.slice(0, 8).toLowerCase()));
  const sorted = [...fresh].sort((a, b) => rank(a.scene) - rank(b.scene) || b.saidAt.localeCompare(a.saidAt));
  const rows: SeedRow[] = [], noThought: SeedPlan["noThought"] = [];
  const byThought: Record<string, number> = {}, bySource: Record<string, number> = {};
  const add = (r: SeedRow) => { rows.push(r); byThought[r.thought_id] = (byThought[r.thought_id] ?? 0) + 1; bySource[r.gold_source] = (bySource[r.gold_source] ?? 0) + 1; };
  for (const d of sorted) {
    const th = thoughtOfDecision(d, o.thoughts);
    if (!th || !ST2_THOUGHT_ID_RE.test(th.id)) { noThought.push({ kb8: d.kbId.slice(0, 8), scene: d.scene }); continue; }
    const kb8 = d.kbId.slice(0, 8).toLowerCase();
    const base = { thought_id: th.id, kb_id: d.kbId, origin: o.origin ?? "backfill", status: "seed" as const, created_by: o.createdBy ?? SEED_CREATED_BY };
    decisionBoundaries(`${d.context ?? ""}` || d.quote).forEach((b, i) => add({ ...base, problem_id: `seed:${kb8}:${i + 1}`, side: b.side, value: b.value, move: b.move, polarity: b.polarity, gold_source: "decision_text", gold_record_id: d.recordId }));
    const send = sendForDecision(d, o.sends);
    if (send) add({ ...base, problem_id: `seed:${kb8}:s1`, side: "yes", value: null, move: null, polarity: "must", gold_source: "owner_send", gold_record_id: send.recordId });
  }
  return { rows, decisions: o.decisions.length, withProblems: o.decisions.length - fresh.length, noThought, byThought, bySource };
}
