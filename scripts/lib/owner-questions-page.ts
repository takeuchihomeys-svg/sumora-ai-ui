// scripts/lib/owner-questions-page.ts — 竹内さんへの確認事項のページに貼る md（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   材料: owner_questions（表の行）と、晩の owner-questions-pending.json（まだ表に入っていない行・dedupe_key で表と重ねない）。
//   形: 番号・オススメ・「○（オススメでよい）／×（ひとこと）」か選択肢の記号で答えられる形。まだの確認を上に（優先の高い順→古い順）、答え済みは下へ。
//   2026-12-28 統括役（#2009）: オススメの無い問いは「なし（竹内さんの考えを聞く問い）」と出し、聞く前の予想（ai_verdict）は決して出さない。
//   個人の情報は出さない（scrubPii を通す・会話の id は頭8字）。貼り付けは統括役。
import { scrubPii } from "./owner-question-intake";

export type PageQuestion = {
  id?: string | null; kind?: string | null; topic?: string | null; question: string; options?: unknown; recommended?: string | null; why?: string | null;
  status?: string | null; answer?: string | null; answered_at?: string | null; priority?: number | null; created_at?: string | null; dedupe_key?: string | null;
};
/** 選択肢の1つを文字に。文字はそのまま・{label, description} の形は「label（description）」。
 *  2026-12-28 統括役（#2005）: 統括役の問いは選択肢を {label, description} で入れていたが、ここが String(x) で読み、
 *  ページの17か所が「[object Object]」になっていた（竹内さんに選択肢が見えないまま聞いていた） */
export function optionText(x: unknown): string {
  if (x == null) return "";
  if (typeof x === "string") return x.trim();
  if (typeof x === "number" || typeof x === "boolean") return String(x);
  if (typeof x === "object") {
    const o = x as { label?: unknown; description?: unknown; text?: unknown };
    const label = String(o.label ?? o.text ?? "").trim();
    const desc = String(o.description ?? "").trim();
    return label ? (desc ? `${label}（${desc}）` : label) : desc;
  }
  return "";
}
const optList = (o: unknown): string[] => (Array.isArray(o) ? o.map(optionText).filter(Boolean) : []);
/** 記号の無い選択肢に A・B… を付ける（「記号でも答えられます」と書くのに記号の無い問いがあった）。どれか1つに記号があれば触らない */
const MARK_RE = /^(?:[A-ZＡ-Ｚ][:：.．）)]|[①-⑳]|[○×])/;
export function lettered(os: readonly string[]): string[] {
  if (os.some((x) => MARK_RE.test(x))) return [...os];
  return os.map((x, i) => `${String.fromCharCode(65 + i)}: ${x}`);
}
/** 決まった○×の2つ（intake の ANSWER_OPTIONS）だけの時は、選択肢として並べない */
const isPlainOx = (os: readonly string[]) => os.length > 0 && os.every((x) => /^[○×]/.test(x));
const day = (s: string | null | undefined) => (s ? s.slice(0, 10) : "");

/** 表の行と晩の行を合わせる（晩の行は表に同じ dedupe_key が無い物だけ・新しい印つき）。obsolete は外す */
export function mergeForPage(table: readonly PageQuestion[], pending: readonly PageQuestion[]): Array<PageQuestion & { fresh?: boolean }> {
  const keys = new Set(table.map((q) => q.dedupe_key).filter((k): k is string => !!k));
  return [...table.filter((q) => q.status !== "obsolete"), ...pending.filter((q) => !q.dedupe_key || !keys.has(q.dedupe_key)).map((q) => ({ ...q, status: "open", fresh: true }))];
}

export function ownerQuestionsPageMd(rows: ReadonlyArray<PageQuestion & { fresh?: boolean }>, o: { today: string; answeredDays?: number } ): string {
  const open = rows.filter((q) => q.status !== "answered").sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2) || String(a.created_at ?? "9999").localeCompare(String(b.created_at ?? "9999"))); // 晩の新しい行（時刻なし）は同じ優先の中で後ろ
  const cutoff = o.answeredDays != null ? new Date(Date.parse(o.today) - o.answeredDays * 86_400_000).toISOString().slice(0, 10) : "";
  const done = rows.filter((q) => q.status === "answered" && (!cutoff || day(q.answered_at) >= cutoff)).sort((a, b) => String(b.answered_at ?? "").localeCompare(String(a.answered_at ?? "")));
  const L: string[] = [
    `# 竹内さんへの確認（${o.today}）`, "",
    "答え方: オススメのある問いは「答え」に **○**（オススメでよい）か **×＋ひとこと**。オススメの無い問い（竹内さんの考えを聞く問い）は選択肢の記号（A・B…）かひとことで。", "",
    `## まだの確認（${open.length}）`, "",
  ];
  let n = 0;
  for (const q of open) {
    n++;
    const os = optList(q.options);
    L.push(`### ${n}. ${q.fresh ? "🆕 " : ""}【${scrubPii(q.topic ?? "その他")}】${scrubPii(q.question)}`);
    // 2026-12-28 統括役（#2009・KB 7349b51e）: 字は「オススメ」（竹内さんの「推奨で」＝オススメでお願い）。予想（ai_verdict）はページに出さない（見せない当たりを測る）
    const rec = String(q.recommended ?? "").trim();
    L.push(`- オススメ: ${rec ? scrubPii(rec) : "なし（竹内さんの考えを聞く問い＝選んでください）"}`);
    if (os.length && !isPlainOx(os)) L.push(`- 選択肢: ${lettered(os).map(scrubPii).join("／")}`);
    if (q.why) L.push(`- なぜ聞くか: ${scrubPii(q.why)}`);
    L.push(rec ? `- 答え: ＿＿（○＝オススメでよい／×＋ひとこと${os.length && !isPlainOx(os) ? "／記号" : ""}）` : `- 答え: ＿＿（${os.length && !isPlainOx(os) ? "記号か" : ""}ひとこと）`);
    L.push(`- 番号の控え: ${q.id ? String(q.id).slice(0, 8) : q.fresh ? "新しい（表にまだ無い）" : "—"}・優先 ${q.priority ?? 2}${q.created_at ? `・${day(q.created_at)}` : ""}`, "");
  }
  if (!open.length) L.push("（まだの確認はありません）", "");
  L.push(`## 答え済み（${done.length}${o.answeredDays != null ? `・直近${o.answeredDays}日` : ""}）`, "");
  for (const q of done) { n++; L.push(`${n}. 【${scrubPii(q.topic ?? "その他")}】${scrubPii(q.question)} → **${scrubPii(q.answer ?? "")}**（${day(q.answered_at)}）`); }
  if (!done.length) L.push("（なし）");
  return L.join("\n");
}
