// scripts/lib/decisions-reflected.ts — 竹内さんの決めが本番に入っているかを分ける決まった計算（純関数・DB/LLM なし）
//
// 2026-12-06 作業員C（竹内さん 12/06 夜「打ち合わせしたけど反映されていない土台がもっとあるはず。その点も改善して、ひたすら回し、
//   質が上がるよう仕組み化する」・統括役の頼み）。台本は scripts/check-decisions-reflected.ts、毎朝の1枚（self-improve）に数と上位を出す。
//   分け方（1件ずつ・強い証拠から順に）:
//     in          入っている: 名前の出たスイッチのどれかが本番で on（上書き all/pct・本番の env・段階の既定・コードの既定 on）／
//                 台帳の行が on・done／コードが設計知見の id（頭8字）を引いている／applied_to のコードのファイルがある
//     built_off   作ったが止めたまま: 名前の出たスイッチが全部 off／台帳の行が built_off・testing・passed
//     in_ledger   台帳に行はあるが作りかけ（todo・building・blocked・waiting_owner）
//     principle   考え方・運用（札「絶対・最優先」・考え方の言葉だけで、作る物を名指ししていない）＝作る物の数には入れない
//     unsure      指示文・材料の文で入っているかもしれない（決まった計算では確かめられない）＝ --llm で迷う物だけ DeepSeek に聞く
//     not_built   作っていない: 上のどれにも当たらない
export type Decision = {
  key: string; src: "kb" | "memory" | "question"; title: string; text: string; appliedTo?: string | null;
  priority?: number | null; tags?: string[]; createdAt?: string | null; kbId?: string | null;
};
export type SwitchState = "on" | "off" | "absent";
export type LedgerRow = { id: number; title: string; stage: string; switch_name: string | null; kb_ids: string[] | null };
export type Ctx = {
  switchState: (name: string) => SwitchState;
  ledgerOf: (d: Decision, switches: string[]) => LedgerRow[];
  kbIdCitedInCode: (id8: string) => boolean;
  fileExists: (path: string) => boolean;
  /** 決めの「」の言い回しがコード（指示文・材料の文）にあるか */
  phraseInCode?: (phrase: string) => boolean;
};
export type Status = "in" | "built_off" | "in_ledger" | "principle" | "unsure" | "not_built";
export type Verdict = { key: string; status: Status; why: string; switches: string[]; ledger: number[] };

export const STATUS_JA: Record<Status, string> = {
  in: "入っている", built_off: "作ったが止めたまま", in_ledger: "台帳にあるが作りかけ", principle: "考え方・運用", unsure: "迷う（指示文の中かも）", not_built: "作っていない",
};
const SWITCH_TOKEN_RE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
const FILE_RE = /(?:app|scripts|chrome-extension|lib)\/[A-Za-z0-9_\-./\[\]]+\.(?:ts|tsx|js|json)/g;
const ID8_RE = /\b[0-9a-f]{8}\b/g;
const PROMPT_WORDS_RE = /指示文|ブレインの決まり|プロンプト|材料の行|材料に|ルール[①-⑳0-9]|書き手の|下書きの|最終チェック|final-check|brain-core/;
const PRINCIPLE_WORDS_RE = /考え方|方針|大切に|姿勢|心構え|順番で|進め方|回し方|運用|作業員|統括役|試験は|報告は|竹内さんに聞く|記録する/;
/** 環境の名前ではない大文字の語（API の名前・表の名前の一部） */
const NOT_SWITCH = new Set(["LLM_TEST_MODE", "LLM_TEST_FINAL_CLAUDE", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "EXAM_WORTH_GATE", "EXAM_NIGHT_CAP_USD"]);

export function switchesIn(text: string): string[] {
  return [...new Set((String(text ?? "").match(SWITCH_TOKEN_RE) ?? []).filter((x) => !NOT_SWITCH.has(x) && x.length >= 6))];
}
export function filesIn(text: string): string[] {
  return [...new Set(String(text ?? "").match(FILE_RE) ?? [])];
}

export function classifyDecision(d: Decision, ctx: Ctx): Verdict {
  const all = `${d.title}\n${d.text}\n${d.appliedTo ?? ""}`;
  const switches = switchesIn(all).filter((s) => ctx.switchState(s) !== "absent");
  const rows = ctx.ledgerOf(d, switches);
  const v = (status: Status, why: string): Verdict => ({ key: d.key, status, why, switches, ledger: rows.map((r) => r.id) });
  const on = switches.filter((s) => ctx.switchState(s) === "on");
  if (on.length) return v("in", `スイッチ on: ${on.slice(0, 3).join("・")}`);
  const done = rows.filter((r) => r.stage === "on" || r.stage === "done");
  if (switches.length) return v("built_off", `スイッチが全部 off: ${switches.slice(0, 3).join("・")}${done.length ? `（台帳 #${done[0].id} は ${done[0].stage}＝台帳とスイッチが食い違う）` : ""}`);
  if (done.length) return v("in", `台帳 #${done[0].id} が ${done[0].stage}`);
  const off = rows.filter((r) => ["built_off", "testing", "passed"].includes(r.stage));
  if (off.length) return v("built_off", `台帳 #${off[0].id} が ${off[0].stage}`);
  const cited = d.kbId ? ctx.kbIdCitedInCode(d.kbId.slice(0, 8)) : false;
  if (cited) return v("in", `コードが設計知見 ${d.kbId!.slice(0, 8)} を引いている`);
  const files = filesIn(all).filter((f) => ctx.fileExists(f));
  if (files.length) return v("in", `applied_to のファイルがある: ${files[0]}`);
  const open = rows.filter((r) => ["todo", "building", "blocked", "waiting_owner"].includes(r.stage));
  if (open.length) return v("in_ledger", `台帳 #${open[0].id} が ${open[0].stage}`);
  if (d.priority === 0 || (d.tags ?? []).includes("絶対・最優先") || (PRINCIPLE_WORDS_RE.test(d.title) && !PROMPT_WORDS_RE.test(all))) return v("principle", "考え方・運用（作る物を名指ししていない）");
  const ph = quotedPhrases(all).find((q) => ctx.phraseInCode?.(q));
  if (ph) return v("in", `言い回しがコードにある: 「${ph.slice(0, 20)}」`);
  if (PROMPT_WORDS_RE.test(all)) return v("unsure", "指示文・材料の文の中かもしれない（決まった計算では確かめられない）");
  return v("not_built", "スイッチ・台帳・コードの引用・ファイルのどれも無い");
}

/** 「」『』の中の言い回し（8〜40字・コードの中を探す手がかり） */
export function quotedPhrases(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(/[「『]([^「」『』\n]{8,40})[」』]/g)) if (!/さん|様/.test(m[1])) out.push(m[1].normalize("NFKC").replace(/[！!。、\s]+$/u, ""));
  return [...new Set(out)];
}

/** 作っていない物の値打ちの順（P0→P1→札「竹内さんの決定」→新しい順） */
export function worthOrder(a: Decision, b: Decision): number {
  const p = (d: Decision) => (d.priority ?? 2);
  const t = (d: Decision) => ((d.tags ?? []).includes("竹内さんの決定") || d.src !== "kb" ? 0 : 1);
  return p(a) - p(b) || t(a) - t(b) || String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""));
}

/** 報告に出す時に名前を伏せる（竹内さん・お客様は残す） */
export function maskNames(s: string): string {
  return String(s ?? "")
    .replace(/([一-龥ァ-ヶーぁ-んA-Za-z𝒮❦]{1,8})(さん|様)/g, (m, n: string) => (/^(竹内|お客|皆|管理会社|オーナー|スタッフ|担当|業者)$/.test(n) || n.endsWith("お客") ? m : "〇〇さん"))
    .replace(/([一-龥ァ-ヶー]{1,6})事例/g, "〇〇事例");
}

/** id8 の集まり（コードの中の 8桁の16進） */
export function id8sIn(code: string): Set<string> {
  return new Set(code.match(ID8_RE) ?? []);
}

/** 既定 on の形（「(env.X ?? "")...!== "off"」・scripts/audit-off-switch-inventory.ts と同じ。あちらは取り込むと動くので写す） */
export function defaultOnInCode(name: string, code: string): boolean {
  return new RegExp(`${name}\\s*\\?\\?\\s*""\\)[^\\n]{0,60}!==\\s*"off"`).test(code);
}

/** 2つの決めの近さ（embedding の cos）。食い違いの候補の線 */
export function cosine(a: number[], b: number[]): number {
  let s = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? s / Math.sqrt(na * nb) : 0;
}
