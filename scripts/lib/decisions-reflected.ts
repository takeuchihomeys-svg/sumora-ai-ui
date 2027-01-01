// scripts/lib/decisions-reflected.ts — 竹内さんの決めが本番に入っているかを分ける決まった計算（純関数・DB/LLM なし）
//
// 2026-12-06 作業員C（竹内さん 12/06 夜「打ち合わせしたけど反映されていない土台がもっとあるはず。その点も改善して、ひたすら回し、
//   質が上がるよう仕組み化する」・統括役の頼み）。台本は scripts/check-decisions-reflected.ts、毎朝の1枚（self-improve）に数と上位を出す。
//   分け方（1件ずつ・強い証拠から順に）:
//     in          入っている: 名前の出たスイッチのどれかが本番で on（上書き all/pct・本番の env・段階の既定・コードの既定 on）／
//                 台帳の行が on・done／コードが設計知見の id（頭8字）を引いている／applied_to のコードのファイルがある
//     built_off   作ったが止めたまま: 名前の出たスイッチが全部 off／台帳の行が built_off・testing・passed
//     partial     一部だけ: 名前の出たスイッチに all の物が無く、pct:N の物がある（12/11 作業員D・統括役の頼み b: 前は pct も「入っている」に数えた）。
//                 決めの本文が「一部でよい」と言う物は印 partialOk で分ける（12/11 の目読み: pct の決め 20件に 0件・全部 all にする側の決め）
//     in_ledger   台帳に行はあるが作りかけ（todo・building・blocked・waiting_owner）
//     principle   考え方・運用（札「絶対・最優先」・考え方の言葉だけで、作る物を名指ししていない）＝作る物の数には入れない
//     unsure      指示文・材料の文で入っているかもしれない（決まった計算では確かめられない）＝ --llm で迷う物だけ DeepSeek に聞く
//     not_built   作っていない: 上のどれにも当たらない
export type Decision = {
  key: string; src: "kb" | "memory" | "question"; title: string; text: string; appliedTo?: string | null;
  priority?: number | null; tags?: string[]; createdAt?: string | null; kbId?: string | null;
};
export type SwitchState = "on" | "partial" | "off" | "absent";
export type LedgerRow = { id: number; title: string; stage: string; switch_name: string | null; kb_ids: string[] | null };
export type Ctx = {
  switchState: (name: string) => SwitchState;
  ledgerOf: (d: Decision, switches: string[]) => LedgerRow[];
  kbIdCitedInCode: (id8: string) => boolean;
  fileExists: (path: string) => boolean;
  /** 決めの「」の言い回しがコード（指示文・材料の文）にあるか */
  phraseInCode?: (phrase: string) => boolean;
  /** 題の中身の語が1つのコードのファイルにそろうか（そろえば手がかりのファイル名） */
  termsInCode?: (terms: string[]) => string | null;
  /** 題の語が switch-stage.ts の登録の行の説明にそろうスイッチ（決めの本文がスイッチ名を書いていない時の道・12/06 夜 PROMISE_ESTIMATE_KEEP_ALT） */
  switchesByTerms?: (terms: string[]) => string[];
  /** 2026-12-31 統括役（台帳 #1923）: 段の名簿 switch-stage.ts の注記がこの決めの id（頭8字）を引くスイッチ（上書きされた側の id は除く・switchesCitingKbOf） */
  switchesCitingKb?: (id8: string) => string[];
  /** 段の言い方（pct:50 等・一部だけの理由に出す） */
  stageLabel?: (name: string) => string;
  /** 名簿の外（env だけ）のスイッチの分け（classifyEnvSwitch・B＝決めが off 側） */
  envClass?: (name: string) => EnvClass;
};
export type Status = "in" | "partial" | "built_off" | "in_ledger" | "principle" | "unsure" | "not_built";
/** offHint＝スイッチの近くの文が「off／止める…と決め」等（決めの向きが off かも・止めたままの日数の数から外す）／partialOk＝「一部でよい」の決め */
export type Verdict = { key: string; status: Status; why: string; switches: string[]; ledger: number[]; offHint?: boolean; partialOk?: boolean };

// built_off の別の意味: 竹内さんの決めの反映の状態（名前の出たスイッチが全部 off か、台帳の行が built_off・testing・passed）。台帳の段の built_off（scripts/work-items.ts）ではない・2027-01-02 #2252
export const STATUS_JA: Record<Status, string> = {
  in: "入っている", partial: "一部だけ（pct）", built_off: "作ったが止めたまま", in_ledger: "台帳にあるが作りかけ", principle: "考え方・運用", unsure: "迷う（指示文の中かも）", not_built: "作っていない",
};
const SWITCH_TOKEN_RE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
const FILE_RE = /(?:app|scripts|chrome-extension|lib)\/[A-Za-z0-9_\-./\[\]]+\.(?:ts|tsx|js|json)/g;
const ID8_RE = /\b[0-9a-f]{8}\b/g;
const PROMPT_WORDS_RE = /指示文|ブレインの決まり|プロンプト|材料の行|材料に|ルール[①-⑳0-9]|書き手の|下書きの|最終チェック|final-check|brain-core/;
const PRINCIPLE_WORDS_RE = /考え方|方針|大切に|姿勢|心構え|順番で|進め方|回し方|運用|作業員|統括役|試験は|報告は|竹内さんに聞く|記録する/;
/** 「作らない・入れない・取りやめ」の決め（スイッチが off・何も無い＝決めどおり）。12/06 夜の初回で「止めたまま」「作っていない」に混ざった */
const NEGATIVE_DECISION_RE = /(?:作ら|入れ|戻さ|使わ|出さ|足さ)ない(?![^。／]{0,12}(?:時|場合|なら))|取りやめ|紹介していない|対象外のまま/;
/** 作業の回し方の決め（試験・本番への出し方・作業員・優先の順）＝作る物ではない。memory の feedback_* に多い */
const OPS_WORDS_RE = /試験の(?:係|仕組み|無駄|費用|質)|試験は|むだな費用|本番にどんどん|循環させる|優先してすべて|完了させるまで|反映されていない土台|洗い出し|作業員|統括役|push|22時〜翌8時|worktree|作業枠|用意してもらう物|できる限り早く本番/;
/** 試験の正解を決めた答え（spec.json の直し＝コードの on/off ではない） */
const EXAM_ANSWER_RE = /^(?:正解:|試験・見張り:)|試験 q\d{3}/;
/** 環境の名前ではない大文字の語（API の名前・表の名前の一部） */
const NOT_SWITCH = new Set(["LLM_TEST_MODE", "LLM_TEST_FINAL_CLAUDE", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "EXAM_WORTH_GATE", "EXAM_NIGHT_CAP_USD", "EXAM_OPENAI_NIGHT_CAP_USD"]);

export function switchesIn(text: string): string[] {
  return [...new Set((String(text ?? "").match(SWITCH_TOKEN_RE) ?? []).filter((x) => !NOT_SWITCH.has(x) && x.length >= 6))];
}
export function filesIn(text: string): string[] {
  return [...new Set(String(text ?? "").match(FILE_RE) ?? [])];
}

export function classifyDecision(d: Decision, ctx: Ctx, opts: { noRegistry?: boolean } = {}): Verdict {
  const all = `${d.title}\n${d.text}\n${d.appliedTo ?? ""}`;
  // 2026-12-31 統括役（台帳 #1923）: 本文にスイッチ名が無くても、名簿の注記がこの決めの id を引くスイッチは本文のスイッチと同じに扱う。
  //   前は「コードが設計知見の id を引いている」で入っているに数え、名簿の注記（既定 off のスイッチ）も引用に入るので、
  //   作ったまま off の決めが 16本「入っている」に隠れていた（12/31 の夜の数え・例 REPLY_BREAKS_BY_LENGTH ad98546a）。
  //   注記のつなぎは本文の名指しより弱い証拠なので、次の時は使わない（同じ夜に直す前と後で分けが変わった28件を目で読んで足した）:
  //   ① P0・絶対の考え方＝多くのスイッチが拠り所として引くだけ（9eb6aa9c を3本が引き、off なだけで止めたままに落ちた）
  //   ② 作らない・入れないの決め＝注記で引くスイッチが決めを実らせる側か止める側か分からない
  //      （0a30aab7「内覧のお誘いを必ずには入れない」を実らせる APPEAL_POSITIVE_VIEWING_OPTIONAL の off を「決めどおり」と逆に読んだ・05e032a2 も同じ）
  //   ③ 下の「全部 off」の手前: 注記のスイッチが全部 off でも、この決め自身の台帳の行が on（本番に入った）＝別の形で入っている→注記を外して分け直す
  //      （9e0ef8e5 は毎朝の点検 #1435 が on・注記で引く REPLY_MATCH_BURST_ROUTE は off）。
  //      done は入れない（試験の正解の見直しの行もある・c51dda3e は #1750 done でも直しの VIEWING_ADD_SENT_DIRECT が off＝止めたままが正しい）
  const negative = NEGATIVE_DECISION_RE.test(d.title);
  const absolute = d.priority === 0 || (d.tags ?? []).includes("絶対・最優先");
  const regSw = (d.kbId && !opts.noRegistry && !absolute && !negative ? (ctx.switchesCitingKb?.(d.kbId.slice(0, 8)) ?? []) : []).filter((s) => ctx.switchState(s) !== "absent");
  const switches = [...new Set([...switchesIn(all), ...regSw])].filter((s) => ctx.switchState(s) !== "absent");
  const rows = ctx.ledgerOf(d, switches);
  const v = (status: Status, why: string): Verdict => ({ key: d.key, status, why, switches, ledger: rows.map((r) => r.id) });
  const on = switches.filter((s) => ctx.switchState(s) === "on");
  const part = switches.filter((s) => ctx.switchState(s) === "partial");
  const lab = (s: string) => ctx.stageLabel?.(s) ?? "pct";
  if (negative && !on.length && !part.length && switches.length) return v("in", `作らない・入れないの決めでスイッチが off＝決めどおり: ${switches.slice(0, 3).join("・")}`);
  if (negative && (on.length || part.length)) return v("unsure", `作らない・入れないの決めなのにスイッチ on（食い違いかも）: ${[...on, ...part].slice(0, 3).join("・")}`);
  if (on.length) return v("in", `スイッチ on: ${on.slice(0, 3).join("・")}`);
  if (part.length) return { ...v("partial", `一部だけ（${part.slice(0, 3).map((s) => `${s}=${lab(s)}`).join("・")}）`), partialOk: partialOkHint(all) };
  const done = rows.filter((r) => r.stage === "on" || r.stage === "done");
  if (regSw.length && ctx.ledgerOf(d, []).some((r) => r.stage === "on")) return classifyDecision(d, ctx, { noRegistry: true });
  if (switches.length) return { ...v("built_off", `スイッチが全部 off: ${switches.slice(0, 3).join("・")}${done.length ? `（台帳 #${done[0].id} は ${done[0].stage}＝台帳とスイッチが食い違う）` : ""}`), offHint: offSideOf(all, switches, ctx) };
  if (done.length) return v("in", `台帳 #${done[0].id} が ${done[0].stage}`);
  const off = rows.filter((r) => ["built_off", "testing", "passed"].includes(r.stage));
  if (off.length) return v("built_off", `台帳 #${off[0].id} が ${off[0].stage}`);
  const cited = d.kbId ? ctx.kbIdCitedInCode(d.kbId.slice(0, 8)) : false;
  if (cited) return v("in", `コードが設計知見 ${d.kbId!.slice(0, 8)} を引いている`);
  const files = filesIn(all).filter((f) => ctx.fileExists(f));
  if (files.length) return v("in", `applied_to のファイルがある: ${files[0]}`);
  const open = rows.filter((r) => ["todo", "building", "blocked", "waiting_owner"].includes(r.stage));
  if (open.length) return v("in_ledger", `台帳 #${open[0].id} が ${open[0].stage}`);
  if (negative && !switches.length && rows.every((r) => r.stage === "dropped") && /作らない|取りやめ/.test(d.title)) return v("in", "作らない・取りやめの決め（作る物が無い＝決めどおり）");
  if (d.src === "question" && EXAM_ANSWER_RE.test(d.title)) return v("unsure", "試験の正解の決め（spec.json の問題で確かめる）");
  if (OPS_WORDS_RE.test(d.title)) return v("principle", "作業の回し方の決め（試験・出し方・作業員）");
  if (d.priority === 0 || (d.tags ?? []).includes("絶対・最優先") || (PRINCIPLE_WORDS_RE.test(d.title) && !PROMPT_WORDS_RE.test(all))) return v("principle", "考え方・運用（作る物を名指ししていない）");
  const ph = quotedPhrases(all).find((q) => ctx.phraseInCode?.(q));
  if (ph) return v("in", `言い回しがコードにある: 「${ph.slice(0, 20)}」`);
  // 本文にスイッチ名が無い決めは、switch-stage の登録の説明に題の語が3つ以上そろうスイッチでつなぐ（他の証拠が無い時だけ）。
  // 12/06 夜: 先頭でつなぐと会社の事実の 2,980円 等の入っている決めまで止めたままに落ちた → 最後の手前に置く
  const linked = (ctx.switchesByTerms?.(keyTerms(d.title)) ?? []).filter((s) => ctx.switchState(s) !== "absent");
  if (linked.length) {
    const lon = linked.filter((s) => ctx.switchState(s) === "on");
    if (lon.length) return { ...v("in", `登録の説明でつないだスイッチが on: ${lon.slice(0, 3).join("・")}`), switches: linked };
    const lpart = linked.filter((s) => ctx.switchState(s) === "partial");
    if (lpart.length) return { ...v("partial", `登録の説明でつないだスイッチが一部だけ（${lpart.slice(0, 3).map((s) => `${s}=${lab(s)}`).join("・")}）`), switches: linked, partialOk: partialOkHint(all) };
    return { ...v("built_off", `登録の説明でつないだスイッチが off: ${linked.slice(0, 3).join("・")}`), switches: linked };
  }
  const hit = ctx.termsInCode?.(keyTerms(d.title));
  if (hit) return v("unsure", `題の語がコードの1つのファイルにそろう（${hit}）＝地の文で入っているかも`);
  if (PROMPT_WORDS_RE.test(all)) return v("unsure", "指示文・材料の文の中かもしれない（決まった計算では確かめられない）");
  return v("not_built", "スイッチ・台帳・コードの引用・ファイルのどれも無い");
}

/** 決めの日からの日数（JST の日付の差・作った日が分からなければ null） */
export function daysSince(createdAt: string | null | undefined, now: number = Date.now()): number | null {
  const t = Date.parse(String(createdAt ?? ""));
  if (!Number.isFinite(t)) return null;
  const day = (ms: number) => Math.floor((ms + 9 * 3600e3) / 86_400_000);
  return Math.max(0, day(now) - day(t));
}

/**
 * 決めの向きが off かも（★）。2026-12-10 作業員F（scripts/decided-not-reflected.ts から 12/11 作業員D が寄せた）:
 *   「既定 off」「戻す時は 名=off」「まだ off のまま」は**作りの状態**で、決めの向きではない（12/10 朝の★10 を目で読むと全部 on 側の決めだった）。
 *   作りの状態の言い方を先に消し、残りに「off／止める／入れない…と決め」の形がある時だけ★
 */
export const BUILD_STATE_RE = /(?:まだ\s*)?既定\s*(?:は\s*)?off(?:\s*のまま)?|(?:戻す|止める|戻し|止め)(?:時|には|なら|方)?[はに]?\s*[:：]?\s*[A-Z][A-Z0-9_]*\s*=\s*off|[A-Z][A-Z0-9_]*\s*=\s*off\s*で(?:戻す|戻せる|止める|止まる|確かめる)|まだ\s*off\s*のまま|off\s*のまま(?:で)?(?:試験|待ち|作り)/g;
export const OFF_DECISION_RE = /(?:off|止め|やめ|入れない|戻す|戻し|外す|使わない)[^。\n]{0,12}(?:と決め|と決定|決めた|でよい|のまま(?:にする|とする|でよい))/;
/** スイッチの近くの文が「決めの向きが off」を言っているか（作りの状態の言い方は数えない） */
export function offDecisionHint(near: string): boolean {
  return OFF_DECISION_RE.test(String(near ?? "").replace(BUILD_STATE_RE, " "));
}
/** 「一部でよい」の決め（pct のままで決めどおり）。12/11 作業員D の目読み: pct のスイッチを名指す決め 20件に当たる物 0件（全部 all 側の決め） */
export const PARTIAL_OK_RE = /(?:一部|pct\s*:?\s*\d*|半分|一部の会話|段階)[^。\n]{0,16}(?:でよい|で十分|のままでよい|のままにする|に留める|にとどめる)/;
export function partialOkHint(text: string): boolean {
  return PARTIAL_OK_RE.test(String(text ?? "").replace(BUILD_STATE_RE, " "));
}
/** スイッチ名でない大文字の語（環境・鍵・表の名前など・decided-not-reflected から） */
export const NOT_SWITCH_PREFIX_RE = /^(?:NEXT_PUBLIC_|SUPABASE_|DEEPSEEK_API|OPENAI_API|ANTHROPIC_API|CRON_SECRET|LLM_TEST_|EXAM_|VERCEL_|LINE_CHANNEL|GOOGLE_)/;
/** 文に出るスイッチ名（重複なし）と、その近く（同じ文の中・前後60字）に「決めの向きが off」の手がかりがあるか */
export function switchesNear(text: string): Array<{ sw: string; offHint: boolean }> {
  const out = new Map<string, boolean>();
  const t = String(text ?? "");
  for (const m of t.matchAll(SWITCH_TOKEN_RE)) {
    const sw = m[0];
    if (NOT_SWITCH_PREFIX_RE.test(sw)) continue;
    // 同じ文（。と改行で区切る）の中だけ・前後60字まで（隣の文の決めを拾わない）
    const at = m.index ?? 0;
    const lo = Math.max(at - 60, t.lastIndexOf("。", at) + 1, t.lastIndexOf("\n", at) + 1);
    const ends = [t.indexOf("。", at + sw.length), t.indexOf("\n", at + sw.length)].filter((x) => x >= 0);
    const near = t.slice(lo, Math.min(at + sw.length + 60, ...(ends.length ? ends : [t.length])));
    out.set(sw, (out.get(sw) ?? false) || offDecisionHint(near));
  }
  return [...out].map(([sw, offHint]) => ({ sw, offHint }));
}
/** 止めたままの決めが「決めが off 側」か: 近くの文の★、または名簿の外のスイッチが全部 B（既定 off・戻す注記あり） */
function offSideOf(all: string, switches: string[], ctx: Ctx): boolean {
  const hints = new Map(switchesNear(all).map((x) => [x.sw, x.offHint]));
  if (switches.some((s) => hints.get(s))) return true;
  return !!ctx.envClass && switches.length > 0 && switches.every((s) => ctx.envClass!(s) === "B");
}

/**
 * 名簿の外（env だけで読む）スイッチの分け（2026-12-10 作業員F・12/11 作業員D が寄せた）。本番の env に名前が無い時、コードの既定で分ける:
 *   A＝既定 on（!== "off"・flagOn 等）＝決めは届いている／B＝既定 off だがコードの注記が「戻す: 名=on」＝決めが off 側（止める決め）／
 *   C＝既定 off で戻す注記も無い＝決めが届いていない候補／V＝数や語の値（既定の値で動く）／?＝読み方が分からない（目で読む）
 */
export type EnvClass = "A" | "B" | "C" | "V" | "?";
export function classifyEnvSwitch(name: string, codeLines: ReadonlyArray<string>): EnvClass {
  const readRe = new RegExp(`env\\.${name}\\b|env\\[["']${name}["']\\]`);
  const reads = codeLines.filter((l) => readRe.test(l));
  const revertRe = new RegExp(`戻す[^。]{0,40}${name}=on`);
  const revert = codeLines.some((l) => revertRe.test(l));
  const offDefault = reads.some((l) => /[!=]==\s*"on"|isOnSwitch\(/.test(l));
  const onDefault = reads.some((l) => /!==\s*"off"|===\s*"off"|flagOn\(/.test(l));
  if (offDefault && !onDefault) return revert ? "B" : "C";
  if (onDefault && !offDefault) return "A";
  if (reads.some((l) => /Number\(|parseInt|parseFloat|===\s*"[a-z]+"/.test(l))) return "V";
  return "?";
}

const DECIDED_RE = /竹内さん.{0,12}(?:決め|決定|承認)/;
/** 決めの行か（題の札・または竹内さんの決め／決定／承認の言葉）・decided-not-reflected から寄せた */
export function isDecisionRow(r: { title: string | null; insight?: string | null; context?: string | null }): boolean {
  const t = String(r.title ?? "");
  return t.startsWith("【決定】") || t.startsWith("【絶対・最優先】") || DECIDED_RE.test(`${t}\n${r.insight ?? ""}\n${r.context ?? ""}`);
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

/**
 * 2027-01-02 統括役（流れの点検「台帳の行の無い決め 135本」の本番の数え）: コードの中で環境のスイッチとして読まれているか。
 *   前は `env.X` か `"X"` の字がコードのどこかにあればスイッチにしていて、定数の名前を文字で渡すだけの所
 *   （KEEP_STEP・RULE_STEP＝readRegexVar(files.searchAudit, "KEEP_STEP")・点検の段の名前）まで「作ったまま off のスイッチ」に数え、
 *   決め 10本がスイッチの無い「止めたまま」に落ちていた（01/02 の数え: 台帳の行の無い止めたまま 137本のうち KEEP_STEP 6・KEEP_STEP+RULE_STEP 2・RULE_STEP 2）。
 *   読む形: env.X・env["X"]・段の読み（stagedOn・stagedOnGlobal・stageOn・stageOnNow・prodStageOf・switchStateOf の1つ目の文字）。
 *   段の名簿・段の表・本番の env の写しにある名前は呼ぶ側が先に on/off を決める（ここは名簿の外の名前だけを見る）
 */
export function readAsEnvSwitch(name: string, code: string): boolean {
  if (!/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(name)) return false;
  // 鍵・宛先の名前は env で読まれてもスイッチでない（01/02 の数えで SCREENING_ADMIN_SUPABASE_SERVICE_ROLE_KEY の決め 2本が止めたままに落ちていた）
  if (/_(?:KEY|SECRET|TOKEN|URL|PASSWORD|API_KEY)$/.test(name)) return false;
  if (code.includes(`env.${name}`) || code.includes(`env["${name}"]`) || code.includes(`env['${name}']`)) return true;
  return new RegExp(`\\b(?:stagedOn|stagedOnGlobal|stageOn|stageOnNow|prodStageOf|switchStateOf)\\(\\s*["'\`]${name}["'\`]`).test(code);
}

/** 既定 on の形（「(env.X ?? "")...!== "off"」・scripts/audit-off-switch-inventory.ts と同じ。あちらは取り込むと動くので写す） */
export function defaultOnInCode(name: string, code: string): boolean {
  return new RegExp(`${name}\\s*\\?\\?\\s*""\\)[^\\n]{0,60}!==\\s*"off"`).test(code)
    // 12/07 作業員C: 「v === "off" ? "off" : "on"」で既定 on の形（CHECK_ORDER_TABLE・CONDUCTOR_ALLOCATION を off と取り違えた）
    || new RegExp(`${name}\\s*\\?\\?\\s*""\\)[\\s\\S]{0,300}?===\\s*"off"\\s*\\?\\s*"off"\\s*:\\s*"on"`).test(code);
}

/** 2つの決めの近さ（embedding の cos）。食い違いの候補の線 */
export function cosine(a: number[], b: number[]): number {
  let s = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? s / Math.sqrt(na * nb) : 0;
}

/** 決めの題の中身の語（漢字・カタカナの2字以上・ありふれた語を外す）。12/06 夜の初回で「作っていない」の上位が
 *  実は指示文に地の文で入っていた（引越し業者・火災保険・2,980円・費用の不満…）→ 同じファイルに語がそろえば「迷う」に回す */
const STOP_TERMS = new Set(["決定", "竹内", "物件", "返信", "場合", "お客", "確認", "会話", "部屋", "正解", "試験", "決め", "今回", "番号", "対応", "必要", "場面", "最優先", "絶対", "重要", "時間", "以上", "以下", "全部", "一番", "強化", "改善", "ブレイン", "スタッフ", "お客様", "仕組", "連携", "判断", "状況", "大切", "部分"]);
export function keyTerms(title: string): string[] {
  const t = String(title ?? "").normalize("NFKC").replace(/^.*?(?:決定|決め)[^:：]{0,20}[:：]\s*/u, "").replace(/【決定】/g, "");
  const out: string[] = [];
  for (const m of t.matchAll(/[一-龥ァ-ヶー]{2,}|\d{1,3}(?:,\d{3})+円?/gu)) {
    const w = m[0];
    if (STOP_TERMS.has(w) || [...STOP_TERMS].some((s) => s.length >= 2 && w === s)) continue;
    out.push(w);
  }
  return [...new Set(out)].slice(0, 8);
}
/** 1つのコードのファイルに中身の語がそろうか（3つ以上・語が少ない時は全部） */
export function termsCoOccur(terms: string[], files: string[]): string | null {
  if (terms.length < 2) return null;
  const need = Math.min(3, terms.length);
  for (const f of files) {
    let n = 0;
    for (const w of terms) if (f.includes(w)) n++;
    if (n >= need) return f.slice(0, 160).split("\n")[0].trim() || "(ファイル)";
  }
  return null;
}

/** switch-stage.ts の登録の行（name と行末の説明）から、題の語が3つ以上（語が少なければ全部・2つ以上）そろうスイッチ */
export function switchesByComment(terms: string[], entries: Array<{ name: string; comment: string }>): string[] {
  if (terms.length < 2) return [];
  const need = Math.min(3, terms.length);
  return entries.filter((e) => terms.filter((w) => e.comment.includes(w)).length >= need).map((e) => e.name);
}
/** switch-stage.ts の本文から登録の行を読む（{ name: "X", ... }, // 説明） */
/** 2026-12-31 統括役（台帳 #1923）: 「<id> を上書き」等、注記の id のすぐ後ろが上書き・退役の言葉なら、その id はそのスイッチが入れる決めでない（上書きされる側） */
export const KB_SUPERSEDED_AFTER_RE = /^[^0-9a-f（）]{0,6}(?:を上書き|の上書き|を退役|を改め|を置き換)/;
/** 名簿の注記がその決めの id（頭8字）を引くスイッチ（純関数・名簿の並び）。前後が16進の字なら別の id の一部なので外す */
export function switchesCitingKbOf(entries: ReadonlyArray<{ name: string; comment: string }>, id8: string): string[] {
  const id = String(id8 ?? "").slice(0, 8).toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(id)) return [];
  const out: string[] = [];
  for (const e of entries) {
    const c = String(e.comment ?? "").toLowerCase();
    for (let i = c.indexOf(id); i >= 0; i = c.indexOf(id, i + 1)) {
      const after = c.slice(i + 8);
      if ((i > 0 && /[0-9a-f]/.test(c[i - 1])) || /^[0-9a-f]/.test(after) || KB_SUPERSEDED_AFTER_RE.test(after)) continue;
      if (!out.includes(e.name)) out.push(e.name);
      break;
    }
  }
  return out;
}
export function switchStageEntries(src: string): Array<{ name: string; comment: string }> {
  const out: Array<{ name: string; comment: string }> = [];
  for (const line of String(src ?? "").split(/\r?\n/)) { const m = line.match(/name:\s*"([A-Z0-9_]+)".*?\/\/\s*(.+)$/); if (m) out.push({ name: m[1], comment: m[2].normalize("NFKC") }); }
  return out;
}
