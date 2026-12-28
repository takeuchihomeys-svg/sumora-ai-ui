// scripts/lib/owner-question-intake.ts — 輪の中で「竹内さんの決めが要る」と出た物を owner_questions に貯める形にする（作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   竹内さん 11/30「弱い部分などもみつかったら俺に質問するように貯めればよい」・11/15 の決め「貯めて一気に答える」と同じ・統括役の頼み。
//   元: A の晩の置き場の json（gap-subdivide 等の plan.needsOwner・morning-a-digest と同じ読み plansOf）・gap-unplaced の案の needsOwner・場面の決まりの空き（決め待ち）。
//   形: 推奨つき・番号と ○× か「推奨でよい」で答えられる・同じ問いは重ねない（dedupe_key）・会話は頭8字だけ・個人の情報は入れない。
//   答えが入った行 → 設計知見に入れる下書き（kb-insert の JSON）まで（入れるのは統括役）。
//   2026-12-28 統括役（#2009・竹内さんの決め KB 7349b51e「問いの種類で分ける（オススメ）」）: オススメは問いの種類で付ける・付けない。
//     仕組み・作業の問い（作ってよいか・予定を直すか・台帳を閉じるか）＝オススメを付ける（○×）。
//     お客様への一手（返信か AIX か・どの AIX か）・文の決め・会社の事実・お客様の言葉の読み＝付けない（選択肢に印も残さない）。
//     どちらも聞く前の予想を ai_verdict に書く（parseVerdictText の形・竹内さんには見せない・owner_model:question_hit で当たりを測る）。
//     竹内さんの「推奨で」は「オススメでお願い」の意味＝字を「オススメ」にそろえた。
import { createHash } from "node:crypto";
import { parseVerdictText } from "../../app/lib/second-takeuchi-records";

export type OwnerQuestionRow = {
  kind: "question"; topic: string; question: string; options: string[]; recommended: string | null; why: string | null;
  source_kind: string; source_ref: string; priority: number; dedupe_key: string; status: "open";
  /** 聞く前の予想（「予想: …｜軸: …｜原則: …｜自信: 高|中|低」）。ページには出さない */
  ai_verdict: string | null;
};
/** オススメを付ける問い（仕組み・作業）の○× */
export const ANSWER_OPTIONS = ["○（オススメでよい）", "×（オススメと違う・ひとこと）"] as const;
/** 問いの種類（KB 7349b51e）: system＝仕組み・作業（オススメを付ける）／move＝お客様への一手・text＝文の決め・fact＝会社の事実・reading＝お客様の言葉の読み（付けない） */
export type QuestionKind = "system" | "move" | "text" | "fact" | "reading";
export function recommendFor(kind: QuestionKind): boolean { return kind === "system"; }
/** 選択肢・オススメの印（付けない問いの選択肢に残すと、見せた事になる＝物差しの「おすすめなし」が崩れる） */
export const REC_MARK_RE = /おすすめ|オススメ|推奨/;
/** 予想の1行（parseVerdictText で読める形・欄の中の「｜」は「・」に・空の欄は「なし」） */
export function verdictLine(o: { predicted: string; axis: string; principle: string; confidence: "高" | "中" | "低" }): string {
  const c = (s: string) => String(s ?? "").replace(/[｜|]/g, "・").replace(/\s+/g, " ").trim() || "なし";
  return `予想: ${c(o.predicted)}｜軸: ${c(o.axis)}｜原則: ${c(o.principle)}｜自信: ${o.confidence}`;
}
const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);
/** 個人の情報を落とす（電話・メール・URL・長い数字・会話の id は頭8字に）。本文は元から持たないが念のため */
export function scrubPii(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "（メール）")
    .replace(/https?:\/\/\S+/g, "（URL）")
    .replace(/0\d{1,4}-?\d{1,4}-?\d{3,4}/g, "（電話）")
    .replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "$1")
    .replace(/\s+/g, " ").trim().slice(0, 400);
}
type Group = { value: string; n: number; top: string; share: number };
export type PlanLike = { needsOwner?: boolean; needsData?: boolean; question?: string | null; decidedGroups?: Group[]; axis?: { axis: string; base: number; split: number; groups?: Group[] } | null };
/** gap-subdivide 等の plan（needsOwner）→ 1問。お客様への一手（返信か AIX か）の問い＝オススメを付けない（KB 7349b51e）。
 *  予想は分けた軸の一番多い組の一手（無ければ「今の決まりのまま」）を ai_verdict にだけ書く。選択肢は組の一手（多い順に3つまで）＋その他 */
export function questionOfPlan(name: string, p: PlanLike, topic = "輪の細分化"): OwnerQuestionRow | null {
  if (!p.needsOwner || p.needsData) return null;
  const groups = [...(p.axis?.groups ?? [])].sort((a, b) => b.n - a.n);
  const g = groups[0];
  const predicted = g ? `「${g.value}」の時は ${g.top}（${Math.round(g.share * 100)}%・${g.n}番）` : "今の決まりのまま（分けても7割に届かない）";
  const moves = [...new Set(groups.map((x) => scrubPii(String(x.top ?? ""))).filter((x) => x && !REC_MARK_RE.test(x)))].slice(0, 3);
  const q = scrubPii(p.question ?? `${name}: 分けても竹内さんの一手が7割で決まらない。どう決めますか`);
  return {
    kind: "question", topic, question: q, options: moves.length ? [...moves, "その他（ひとこと）"] : ["今の決まりのまま", "その他（ひとこと）"], recommended: null,
    why: scrubPii(`${name}・7割で決まらない（軸 ${p.axis?.axis ?? "なし"}）`), source_kind: "gap_subdivide", source_ref: scrubPii(name).slice(0, 120), priority: 2, dedupe_key: `loop:plan:${hash(`${name}|${q}`)}`, status: "open",
    ai_verdict: verdictLine({ predicted: scrubPii(predicted), axis: p.axis?.axis ?? "なし", principle: "分けた組の一番多い一手（7割に届かない）", confidence: "低" }),
  };
}
export type UnplacedLike = { name: string; n: number; top: string; share: number; needsOwner: boolean; why: string; part: string; convs?: string[] };
/** gap-unplaced の案 → 1問（作るかどうか）＝仕組みの問い＝オススメを付ける。needsOwner の物は何をするかが決まっていない＝オススメは「今は作らず番を集める」 */
export function questionOfUnplaced(p: UnplacedLike): OwnerQuestionRow {
  const q = scrubPii(`${p.name}（${p.n}番）を新しい部品 ${p.part} として作りますか`);
  const rec = p.needsOwner ? "今は作らず番を集める（一手が7割で決まらない）" : `作る（一手は ${p.top}・${Math.round(p.share * 100)}%）`;
  return {
    kind: "question", topic: "新しい土台・地図", question: q, options: [...ANSWER_OPTIONS], recommended: rec, why: scrubPii(p.why), source_kind: "gap_unplaced", source_ref: `${p.part}${p.convs?.length ? `・会話 ${p.convs.map((c) => c.slice(0, 8)).join(",")}` : ""}`.slice(0, 160), priority: 2, dedupe_key: `loop:unplaced:${p.part}`, status: "open",
    ai_verdict: verdictLine({ predicted: rec, axis: "作るか（一手が7割で決まるか）", principle: "決まらない物は作らず番を集める", confidence: "中" }),
  };
}
/** 場面の決まりの空き（竹内さんの決め待ち）→ 1問。場面の決まり＝お客様への一手・文の問い＝オススメを付けない。
 *  呼ぶ側の案（o.recommended）は予想として ai_verdict にだけ書く（前の版はページに「推奨」として出し、○×の選択肢を付けていた） */
export function questionOfSceneRule(o: { foundation: string; scene: string; field: string; recommended?: string | null }): OwnerQuestionRow {
  const q = `土台 ${o.foundation} の場面「${o.scene}」の「${o.field}」の決まりが空いています。どう決めますか`;
  const pred = String(o.recommended ?? "").trim();
  return {
    kind: "question", topic: "場面の決まり", question: q, options: ["決まりを書く（ひとこと）", "今は決めない（番を集める）"], recommended: null, why: "土台×場面の表で決まりが0の欄", source_kind: "scene_rule_gap", source_ref: `${o.foundation}:${o.scene}:${o.field}`, priority: 2, dedupe_key: `loop:scene:${o.foundation}:${o.scene}:${o.field}`, status: "open",
    ai_verdict: pred ? verdictLine({ predicted: scrubPii(pred), axis: `場面「${o.scene}」の決まり`, principle: `土台 ${o.foundation}`, confidence: "低" }) : null,
  };
}
/** 重ねない: 同じ dedupe_key（今回の中と、もう表にある物）は1つだけ */
export function dedupeQuestions(rows: readonly OwnerQuestionRow[], existing: ReadonlySet<string>): OwnerQuestionRow[] {
  const seen = new Set(existing); const out: OwnerQuestionRow[] = [];
  for (const r of rows) { if (seen.has(r.dedupe_key)) continue; seen.add(r.dedupe_key); out.push(r); }
  return out;
}
/** 2026-12-28 統括役（台帳 #2005 (4)・細分化の点検3つを毎晩の鎖に入れた）: 同じ穴（source_ref が同じ）を前に聞いたか。
 *  細分化の問いの文には番の数が入る＝数が変わると dedupe_key が変わり、同じ穴が毎晩「新しい問い」に見える（dedupe_key だけでは重ねないが防げない）。
 *  開いている・答えがある穴は重ねない（same）。閉じた（obsolete）だけの穴も自動では聞き直さない＝聞き直しの候補（reask・前と今の番の数）として控えに出し、統括役が決める。
 *  訳: 12/28 朝に統括役が閉じた11問は、訳が「古い数」「第2の竹内に答えあり」「新しい問いに束ねた」と分かれる。12/27 の晩の数で回すと8問が同じ穴のまま needsOwner に戻る
 *  （第2の竹内に答えのある組・束ねた先が開いている組も）＝自動で聞き直すと、答えのある物や重なる問いがページに戻る。純関数 */
export type PriorQuestion = { source_ref: string | null; status: string | null; question?: string | null };
/** 問いの文の番の数（gap-subdivide の「（訳・N番）」の最初の N）。無ければ null */
export function turnCountIn(q: string | null | undefined): number | null { const m = /(\d+)番/.exec(String(q ?? "")); return m ? Number(m[1]) : null; }
export function sameGapSplit(rows: readonly OwnerQuestionRow[], prior: readonly PriorQuestion[]): { ask: OwnerQuestionRow[]; same: Array<{ source_ref: string; status: string[] }>; reask: Array<{ source_ref: string; before: number | null; now: number | null }> } {
  const by = new Map<string, PriorQuestion[]>();
  for (const p of prior) if (p.source_ref) by.set(p.source_ref, [...(by.get(p.source_ref) ?? []), p]);
  const ask: OwnerQuestionRow[] = [], same: Array<{ source_ref: string; status: string[] }> = [], reask: Array<{ source_ref: string; before: number | null; now: number | null }> = [];
  for (const r of rows) {
    const ps = by.get(r.source_ref) ?? [];
    if (!ps.length) { ask.push(r); continue; }
    const st = ps.map((p) => String(p.status ?? ""));
    if (st.some((s) => s === "open" || s === "answered")) { same.push({ source_ref: r.source_ref, status: st }); continue; }
    const before = ps.map((p) => turnCountIn(p.question)).filter((n): n is number => n != null);
    reask.push({ source_ref: r.source_ref, before: before.length ? Math.max(...before) : null, now: turnCountIn(r.question) });
  }
  return { ask, same, reask };
}
/** 置き場の晩の日と、今の晩からの古さ（晩の数）。名は night-a-<YYYY-MM-DD>（毎晩の鎖）か night-a-<MMDD>（12/01 の手の回し・年は今の晩より先にならない年）。
 *  読めない名は null（古さは分からない＝点検は赤にしない）。晩の鍵は exam-night-jobs の nightKeyOf と同じ（JST の日付を12時で切る）。純関数 */
export function nightDirAgeOf(dirName: string, nowMs: number): { day: string | null; staleNights: number | null } {
  const night = new Date(nowMs + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
  const base = dirName.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? "";
  const full = /^night-a-(\d{4}-\d{2}-\d{2})$/.exec(base), short = /^night-a-(\d{2})(\d{2})$/.exec(base);
  let day: string | null = full ? full[1] : null;
  if (!day && short) { const y = Number(night.slice(0, 4)); const md = `${short[1]}-${short[2]}`; day = `${`${y}-${md}` > night ? y - 1 : y}-${md}`; }
  if (!day || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return { day: null, staleNights: null };
  return { day, staleNights: Math.round((Date.parse(`${night}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000) };
}
/** 答えが入った行 → kb-insert の JSON の下書き（入れるのは統括役）。「オススメでよい」「推奨で」はオススメを決めとして書く。
 *  2026-12-28 統括役（#2009・KB 7349b51e）: オススメの無い問いに「推奨で」と返った時は、統括役の予想（ai_verdict）で決めて記録し、任せたと分かるように書く
 *  （当たりの数には入れない＝owner_verdict「任せた」は統括役が付ける）。予想が読めなければ答えのまま */
export function kbDraftOfAnswer(q: { id: string; topic: string; question: string; recommended: string | null; answer: string; answered_at: string | null; source_kind: string | null; source_ref: string | null; ai_verdict?: string | null }): Record<string, unknown> {
  const a = q.answer.trim();
  const hasRec = !!String(q.recommended ?? "").trim();
  const ok = /^(○|推奨|オススメ|おすすめ|はい|yes|ok)/i.test(a);
  // オススメの無い問いの「はい…」は選択肢そのものの答え（例「はい、返信で良い」）＝任せたと読むのは 推奨・オススメ・○ で始まる時だけ
  const delegated = !hasRec && /^(○|推奨|オススメ|おすすめ)/.test(a);
  const pred = parseVerdictText(q.ai_verdict)?.predicted ?? null;
  const decided = ok && hasRec ? String(q.recommended) : delegated && pred ? `${pred}（竹内さんは任せた＝統括役の予想で決めた）` : a;
  const day = (q.answered_at ?? "").slice(0, 10);
  return {
    title: `竹内さんの決め（${q.topic}）: ${q.question.slice(0, 40)}`,
    category: "ai_design",
    insight: `竹内さんの決め（${day}）: ${q.question} → ${decided}`,
    rationale: `輪の中で竹内さんの決めが要ると出た問い（${q.source_kind ?? "-"}・${q.source_ref ?? "-"}）に竹内さんが答えた（owner_questions ${q.id.slice(0, 8)}）`,
    context: `${day} owner_questions の答え（貯めて一気に答える・11/15 と 11/30 の決め）`,
    applied_to: q.source_ref ?? "",
    tags: ["owner_questions", q.topic],
    priority: 1,
  };
}

/** 2026-11-30 作業員L（統括役の頼み）: 場面の決まりの空き（quality_daily の found:<土台>:<場面>:scene_rules が 0 の欄）→ 問い。
 *  数で形を決める台本がある土台（sceneRulePlanOf の cmd あり）はまだ聞かない（先に数える）。台本が無い土台＝形を決めるのが竹内さんの番だけ問いにする */
export function sceneRuleQuestionsOf(leaves: ReadonlyArray<{ metric: string; value: number | null }>, countable: ReadonlySet<string>): { questions: OwnerQuestionRow[]; counting: number } {
  const qs: OwnerQuestionRow[] = []; let counting = 0;
  for (const l of leaves) {
    const m = l.metric.match(/^found:([^:]+):([^:]+):scene_rules$/);
    if (!m || Number(l.value ?? 1) !== 0) continue;
    if (countable.has(m[1])) { counting++; continue; }
    qs.push(questionOfSceneRule({ foundation: m[1], scene: m[2], field: "場面の決まり" }));
  }
  return { questions: qs, counting };
}

/** 2026-12-25 作業員W1（#1700 の続き・統括役 12/25 04:50「同じ型の数（scripts/owner-question-intake.ts）は、#1709 の後に小さく直せるなら直してください」）:
 *  貯め口の終わりの1行と終わりの番号。書けなかった・読めなかったを「書いた」「新しい」と言わない
 *  （#1700: 週の振り返りの問いが owner_questions の制約で入らず、回の記録は ok のまま7週＝書けなかった事が見えなかった型）。
 *  前は「・書いた」を書く前に出し、書けなくても console.warn だけで終わりの番号 0・表の読みの失敗は「表にもうある 0」に見えた。純関数 */
export function intakeOutcomeOf(o: { write: boolean; fresh: number; writeError: string | null; readErrors: ReadonlyArray<string> }): { line: string; failed: boolean } {
  const read = o.readErrors.length ? `・⚠ 読めない ${o.readErrors.length}（${o.readErrors.slice(0, 2).join("・").slice(0, 160)}）` : "";
  if (!o.write) return { line: `記録だけ（表に書かない）${read}`, failed: o.readErrors.length > 0 };
  if (o.writeError) return { line: `⚠ 書けなかった ${o.fresh}（${o.writeError.slice(0, 160)}）${read}`, failed: true };
  return { line: `書いた ${o.fresh}${read}`, failed: o.readErrors.length > 0 };
}
