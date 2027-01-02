// scripts/lib/realmiss-candidates.ts — 本物の外れの表で毎晩比べる「作った直し」の候補（純関数・DB なし・LLM なし）
//
// 2026-12-23 W2（統括役の頼み・竹内さんの決め 12/23 KB a42e7458「毎晩 main と『作った直しを全部 on』を表で比べる」・台帳 #1428）:
//   候補＝作ったが本番で on でない物の全部（スイッチの一生 #816 の状態が off か 段階＝yuma・pct）。
//   外すのは3つだけ（どれも理由を1行で出す・黙って外さない）:
//     ① AIX の文: 読むファイルが AIX の文の入口（aix/action・aix-template-generate）の先だけで、ブレインと下書きの先に無い＝表の試験に届かない（AIX の文の試験で測る）
//     ② 竹内さん待ち: 台帳の段が waiting_owner・止まりの欄／次の一手が人の確かめ待ち（stage-up-candidates.isHumanWaitReason と同じ言い方＋「竹内さんの答え待ち」）・竹内さんへの開いた質問に名前が出る
//        （2027-01-02 #2264: 次の一手は今の行だけ＝頭の1行と時刻の一番新しい1行。止まりの欄は「竹内さん」の字か人の確かめの言い方がある時だけ・時刻だけの「待ち:」は待ちにしない。古い一節の待つ言葉は数えない）
//     ③ 試験で悪化して戻した: 名前の出る一番新しいコミットの題が revert で、悪化の印（悪化・落ち・n/m）がある／台帳の試験の結果が「悪化 1 以上」
//   入れるが「測れない」と印を付ける物（朝の段上げに使わない）: 表の試験の道（ブレイン・下書き）に読むファイルが無い・コードの既定の読み方が分からない
//   W2 の判断で外す物（統括役に見せる・--with-provider／--with-tool で入れられる）:
//     宛先の切り替え（ブレインのモデルを替える＝直しではなく、全部 on の結果がモデルの差になる）・試験の道具の設定（EXAM_・LLM_ 等＝exam-bisect の NON_SWITCH_ENV）
//   記録だけ（本番が shadow）は頼みの「off・yuma・pct」の外＝入れない（一覧には出す・--with-shadow で入れる）
//   main の組と全部 on の組の env（groupEnv）:
//     名前は全部 EXAM_STAGE_TABLE_DROP に入れて表の行を外す（試験の会話は表の yuma・pct で必ず on になる＝rollout.stageOn）。
//     main は候補も外した物も全部 =off、全部 on は候補だけ =on（外した物は =off のまま）＝2つの組の違いは候補だけ。
//   半分ずつ（pickHalf）: 候補を名前の順に並べ、a＝前の半分・b＝後ろの半分。"ab" は a の中の後ろの半分。on にしない方は =off を明示する
import { NON_SWITCH_ENV } from "./exam-bisect";
import { stampedLines } from "./stall-detectors"; // 2027-01-02 作業員W1（#2264）: 時刻の印の読みは止まりの見張りと同じ1つ
import { groupDeadChildren, type DeadChild, type Prereq } from "./retired-live"; // 2027-01-02 作業員W1（#2267）: 組の中で効かない子の見分けは1つ

export type CandState = "off" | "記録だけ" | "段階" | "on" | "凍結" | "退役" | "戻し口";
export type CandLedger = { id: number; stage: string; title?: string | null; exam_result?: string | null; blocker?: string | null; next_step?: string | null };
/** スイッチの一生（scripts/switch-life.ts --json）の1行のうち使う所 */
export type CandIn = { sw: string; state: CandState; staged: string | null; prod: string | null; code: string | null; ledger: CandLedger | null; cron?: boolean; notExam?: string | null; /** コードの既定を読めない訳（switch-life の codeWhy・#2265） */ codeWhy?: string | null };
/** 集める側（scripts/realmiss-table-run.ts）が作る事実 */
export type CandFacts = {
  /** 名前 → それを読むファイル（env.NAME・"NAME" の形で出るファイル・試験のファイルは除く） */
  readFiles: ReadonlyMap<string, ReadonlyArray<string>>;
  /** 表の試験の道（ブレイン・下書きの入口から辿れるファイル） */
  examFiles: ReadonlySet<string>;
  /** AIX の文の入口から辿れるファイル */
  aixTextFiles: ReadonlySet<string>;
  /** 名前 → 題に名前の出る一番新しいコミット */
  latestCommit: ReadonlyMap<string, { sha: string; subject: string }>;
  /** 名前 → 竹内さんへの開いた質問（id の頭8字・題） */
  ownerAsks: ReadonlyMap<string, string>;
  /** 2026-12-24 W1: 試験の係の設定（exam-queue/config.json の examEnv）で入れる名前＝どの試験でも同じ値で回す試験の道具 */
  examEnvNames?: ReadonlySet<string>;
  /** 2026-12-24 W1: 名前 → 試験の中でしか効かない読み方の場所（読むファイルで名前の近くに LLM_TEST_MODE 等の門がある・testGatedNear） */
  testGated?: ReadonlyMap<string, string>;
  /** 2027-01-02 W1（統括役の決め #2267）: 名前 → 訳。測れない（measured=false）ままなら全部 on の組に入れない名簿（scripts/brain-exam/realmiss-unmeasured-hold.json）。
   *  測れるようになった名前は名簿にあっても候補に戻る（名簿は「測れない間だけ」外す） */
  unmeasuredHold?: ReadonlyMap<string, string>;
};
export type CandClass = "候補" | "AIX の文" | "竹内さん待ち" | "試験で悪化して戻した" | "宛先の切り替え" | "試験の道具" | "記録だけ" | "測れない（組の外）";
export type CandRow = { sw: string; state: CandState; stage: string; cls: CandClass; include: boolean; measured: boolean; why: string; ledgerId: number | null };
/** withTool は 2026-12-24 から効かない（試験の道具は候補にしない決まり・examToolWhy）。型は前の呼び出しのため残す */
export type CandOpts = { withShadow?: boolean; withProvider?: boolean; withTool?: boolean };

/** AIX の文の入口（scripts/exam-aix-text.ts の AIX_ENTRIES と同じ） */
export const AIX_TEXT_ENTRIES = ["app/api/aix/action/route.ts", "app/api/aix-template-generate/route.ts"];
/** 宛先（モデル）の切り替え。直しではない＝全部 on に入れると結果がモデルの差になる */
export const PROVIDER_SWITCH_RE = /(?:^|_)(?:PROVIDER|OPENAI|DEEPSEEK|CLAUDE|SONNET|HAIKU|OPUS|GPT|QWEN|AZURE|GEMINI)(?:_|$)/;
/**
 * 2026-12-24 W1（統括役の頼み・rt-main-1223 の「ブレインが null」m 25/48・a 7/22）: 試験の道具のスイッチは候補にしない（決まり）。
 *   今夜の候補の一覧で SCREENING_STATIC_TEXTS_EXTRA（網に通す前に取り除くこちらの決まった文の足し分）が「候補（off）」に入り、main の組は =off で回った。
 *   screeningStaticExtraOn は試験の中では既定 on・=off を名指しした時だけ off＝main だけ取り除きが消え、こちらの決まりの文（答えの出所・
 *   「お客様が審査…自ら発言した場合のみ可」・パターンK1）が審査の事情の網に当たって brain_fresh／brain_full が止まった（全部 on の組は on＝取り除く）。
 *   比べの組で動かしてよいのは直しだけ。試験の道具は env を触らない（候補にも keepOff にも入れない＝試験の係の値のまま両方の組で同じ）。
 *   道具の見分け: ①EXAM_・LLM_ 等の頭（NON_SWITCH_ENV）②下の名簿 ③試験の係の examEnv で入れる名前 ④読むファイルで名前の近くに試験の門がある（testGatedNear）
 */
export const EXAM_TOOL_SWITCHES: ReadonlyMap<string, string> = new Map([
  ["SCREENING_STATIC_TEXTS_EXTRA", "網に通す前に取り除くこちらの決まった文の足し分・試験の中では既定 on・=off で main だけブレインが null（12/23 rt-main-1223）"],
]);
/** 試験の中でしか効かない読み方の門（読むファイルで名前の近くにある時に道具とみなす） */
export const TEST_GATE_RE = /LLM_TEST_MODE|deepseek-all|examDeepseekAll|readTestRun|readTestMode|isTestModeAllowed|cfg\.testMode/;
/** 名前の近く（前後 win 字）に試験の門があるか（純関数）。名簿（switch-stage.ts）は名前が並ぶだけなので呼ぶ側で外す */
export function testGatedNear(src: string, sw: string, win = 300): boolean {
  const re = new RegExp(`env\\.${sw}\\b|env\\[["'\`]${sw}["'\`]\\]|["'\`]${sw}["'\`]`, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) if (TEST_GATE_RE.test(src.slice(Math.max(0, m.index - win), m.index + sw.length + win))) return true;
  return false;
}
/** 試験の道具の理由（道具でなければ null・純関数） */
export function examToolWhy(sw: string, f?: Pick<CandFacts, "examEnvNames" | "testGated"> | null): string | null {
  if (NON_SWITCH_ENV.test(sw)) return "試験の道具の設定（EXAM_・LLM_ 等＝直しではない）";
  const fixed = EXAM_TOOL_SWITCHES.get(sw);
  if (fixed) return `試験の道具（${fixed}）`;
  if (f?.examEnvNames?.has(sw)) return "試験の道具（試験の係の examEnv で入れる＝どの試験でも同じ値・比べの組で動かさない）";
  const g = f?.testGated?.get(sw);
  if (g) return `試験の道具（試験の中でしか効かない読み方: ${g}）`;
  return null;
}
/** 組に道具が入っていたら止める（純関数・壊れた比べを流さない）。前の晩の候補のファイルを読み直す時も通す */
export function assertNoExamTools(set: Pick<CandSet, "on" | "keepOff">, f?: Pick<CandFacts, "examEnvNames" | "testGated"> | null): void {
  const bad = [...set.on, ...set.keepOff].map((n) => ({ n, why: examToolWhy(n, f) })).filter((x) => x.why);
  if (bad.length) throw new Error(`試験の道具のスイッチが比べの組に入っている（main の組で =off になり試験の土台が壊れる）: ${bad.map((x) => `${x.n}（${x.why}）`).join("・")}`);
}

/** 人の確かめ待ち（isHumanWaitReason の言い方＋竹内さんの答え待ちの言い方） */
const HUMAN_WAIT_RE = /画面で確かめ|画面で確認|YUMA\s*で\s*(?:見て|確かめ|目読み|確認)|見てから\s*on|竹内さんの確認待ち|竹内さんが確かめ|竹内さんに見て|竹内さんの(?:答え|判断|決め)(?:を)?待|竹内さんに(?:聞いて|聞く|確認中)|答え待ち/i;
/** 台帳の試験の結果の悪化（「悪化0」「確かな悪化0」は悪化でない） */
const LEDGER_WORSE_RE = /(?:確かな)?悪化\s*[1-9]|悪化した|悪くなった/;
/** revert の題の悪化の印 */
const REVERT_WORSE_RE = /悪化|悪く|落ち|崩れ|\d+\s*\/\s*\d+/;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
export function stageLabel(i: Pick<CandIn, "state" | "staged">): string {
  return i.state === "段階" ? String(i.staged ?? "段階") : i.state;
}
/** 名前が出る文の正規表現（前後が大文字・数字・_ でない） */
export function nameRe(sw: string): RegExp { return new RegExp(`(^|[^A-Z0-9_])${sw}([^A-Z0-9_]|$)`); }
/** ファイルの中身でその名前を「読んでいる」か（env.NAME・["'`]NAME["'`]）。コメントの中の名前だけは数えない */
export function readsName(src: string, sw: string): boolean {
  return new RegExp(`env\\.${sw}\\b|env\\[["'\`]${sw}["'\`]\\]|["'\`]${sw}["'\`]`).test(src);
}
/**
 * 止まりの欄で竹内さんを待つ印: 「竹内さん」の字（竹内さんの答え・確かめ・問い）。人の確かめの言い方（HUMAN_WAIT_RE）はこれと別に見る。
 * 2027-01-02 作業員W1（#2264 の続き・統括役の決め イ「blocker に『待ち:』→待ち は私の指示の誤り」）: 時刻だけの「待ち: MM/DD HH:MM …」は
 *   試験の時刻を待つ決まった形（柱の見張りの赤を止める印）で、竹内さんの待ちとは限らない＝待ちにしない。
 *   実例: #2003 の「待ち: 01/03 08:00 rt-on-0102 の答案の route_fit の印」で MAP_TREE_ROUTES_LINE が全部 on の組から外れ、待っている答案そのものが測れなくなる所だった
 */
const BLOCKER_OWNER_RE = /竹内さん/;
/** 台帳の next_step の頭の【線】の1行（work-items --line が入れる・close-line.parseLine の読む所） */
const LINE_MARK_RE = /^【線】/;
/** next_step を行に分ける（stall-detectors.stampedLines と同じく「\\n」の2字でくっついた時刻付きの行も分ける）。空の行は捨てる */
const ledgerLinesOf = (s: string | null | undefined): string[] => String(s ?? "").split(/\r?\n|\\n(?=\s*[\[【]\d{1,2}\/\d{1,2}\s)/).map((x) => x.trim()).filter(Boolean);
/**
 * 2027-01-02 作業員W1（#2264・統括役の決め ア「台帳の next_step の最新の1行（【線】の行は除いて、頭の進みの1行）・blocker・段 waiting_owner の3つに絞る。
 *   古い一節の『答えを待つ』は竹内さん待ちに数えない」）: 竹内さん待ちに読む next_step の「今の行」（純関数）。
 *   頭の1行（【線】の行は除く）に時刻の印（[MM/DD HH:MM 誰]・【MM/DD H時 誰】）がある → 時刻の一番新しい1行だけ（並びは新しい順とは限らない
 *   ＝#104・#1964 は 07:36→11:02→03:14。頭が古いと分かる時は頭を読まない）。頭に印が無い → 頭の1行と時刻の一番新しい1行の両方（頭の古さが
 *   分からない＝01/01 の台帳 221行のうち 174行は頭に印が無い・--next や手で書いた「12/13 main。竹内さんの答え待ち…」の形）。時刻の印が同じなら前の行。
 *   なぜ: 01/01 の候補で「竹内さん待ち」13本のうち7本（#440・#598・#1516・#1664・#1927・#1943・#2003）は、待つ言葉が済んだ古い行だけにあった
 *   （例: #1943 は 12/30 の「統括役の答え待ち」＝答えは出て 01/02 に進みがある）。全文を読むと一度書いた待ちが消えず、全部 on の組から外れ続ける。
 */
export function ledgerNowLinesOf(nextStep: string | null | undefined, nowMs: number = Date.now()): string[] {
  const body = ledgerLinesOf(nextStep).filter((l) => !LINE_MARK_RE.test(l));
  if (!body.length) return [];
  let best: { atMs: number; text: string } | null = null;
  for (const s of stampedLines(body.join("\n"), nowMs)) if (!best || s.atMs > best.atMs) best = s;
  if (!best) return [body[0]];
  const newest = best.text.trim();
  if (stampedLines(body[0], nowMs).length) return [newest];
  return newest === body[0] ? [body[0]] : [body[0], newest];
}
const around = (t: string, m: RegExpMatchArray) => clip(t.slice(Math.max(0, (m.index ?? 0) - 12), (m.index ?? 0) + 24), 40);
/** 竹内さん待ちの理由（無ければ null）。見るのは4つだけ: 段 waiting_owner・止まりの欄（「竹内さん」の字か人の確かめの言い方・時刻だけの「待ち:」は数えない）・次の一手の今の行（ledgerNowLinesOf）・竹内さんへの開いた質問 */
export function humanWaitWhy(i: CandIn, ownerAsk: string | undefined, nowMs: number = Date.now()): string | null {
  const l = i.ledger;
  if (l?.stage === "waiting_owner") return `台帳 #${l.id} が答え待ち（waiting_owner）`;
  const b = String(l?.blocker ?? "");
  const mb = b.match(HUMAN_WAIT_RE) ?? b.match(BLOCKER_OWNER_RE);
  if (mb) return `台帳 #${l!.id} の止まり「${around(b, mb)}」`;
  for (const t of ledgerNowLinesOf(l?.next_step, nowMs)) {
    const m = t.match(HUMAN_WAIT_RE);
    if (m) return `台帳 #${l!.id} の次の一手の今の行「${around(t, m)}」`;
  }
  if (ownerAsk) return `竹内さんへの開いた質問 ${ownerAsk}`;
  return null;
}
/** 試験で悪化して戻した理由（無ければ null） */
export function examRevertWhy(i: CandIn, latest: { sha: string; subject: string } | undefined): string | null {
  if (latest && /^revert/i.test(latest.subject.trim()) && REVERT_WORSE_RE.test(latest.subject)) return `${latest.sha.slice(0, 9)} ${clip(latest.subject, 70)}`;
  const er = String(i.ledger?.exam_result ?? "");
  if (LEDGER_WORSE_RE.test(er) && !["passed", "on", "done"].includes(String(i.ledger?.stage ?? ""))) return `台帳 #${i.ledger!.id} の試験の結果「${clip(er, 50)}」`;
  return null;
}

/** 1行を分ける（純関数）。対象外（on・凍結・退役・戻し口）は null */
export function classifyCandidate(i: CandIn, f: CandFacts, o: CandOpts = {}): CandRow | null {
  if (i.state !== "off" && i.state !== "段階" && i.state !== "記録だけ") return null;
  const base = { sw: i.sw, state: i.state, stage: stageLabel(i), ledgerId: i.ledger?.id ?? null };
  // 2026-12-24 W1: 試験の道具は一番先に外す（後ろの「竹内さん待ち」等で keepOff に入ると両方の組で =off になり土台が壊れる）。--with-tool でも入れない（決まり）
  const tool = examToolWhy(i.sw, f);
  if (tool) return { ...base, cls: "試験の道具", include: false, measured: false, why: tool };
  const files = f.readFiles.get(i.sw) ?? [];
  const inExam = files.some((x) => f.examFiles.has(x));
  const inAix = files.some((x) => f.aixTextFiles.has(x));
  // 段階（表の yuma・pct）の物は rollout の段で読む＝NAME=on/off が効く（コードの既定の字が読めなくても）
  const valueKnown = i.code === "off" || i.code === "staged" || i.code === "on" || (i.state === "段階" && /^(?:yuma|pct:\d+)$/.test(String(i.staged ?? "")));
  const measured = inExam && valueKnown && !i.cron;
  const measuredWhy = measured ? "" : !files.length ? "・測れない（読むファイルが見つからない）" : !inExam ? "・測れない（表の試験の道に読むファイルが無い）" : !valueKnown ? `・測れない（コードの既定の読み方が分からない＝on が効くか不明${i.codeWhy ? `・${i.codeWhy}` : ""}）` : "・測れない（cron の物）";
  // 外す3つ（頼み）
  if (files.length && !inExam && inAix) return { ...base, cls: "AIX の文", include: false, measured: false, why: `読むのが AIX の文の先だけ（${clip(files.filter((x) => f.aixTextFiles.has(x)).slice(0, 2).join("・"), 80)}）＝表の試験に届かない` };
  const hw = humanWaitWhy(i, f.ownerAsks.get(i.sw));
  if (hw) return { ...base, cls: "竹内さん待ち", include: false, measured, why: hw };
  const rv = examRevertWhy(i, f.latestCommit.get(i.sw));
  if (rv) return { ...base, cls: "試験で悪化して戻した", include: false, measured, why: rv };
  // W2 の判断（見せる・旗で入れられる）
  if (PROVIDER_SWITCH_RE.test(i.sw)) return { ...base, cls: "宛先の切り替え", include: !!o.withProvider, measured, why: "モデル・宛先の切り替え（直しではない・入れると全部 on の結果がモデルの差になる）" };
  if (i.state === "記録だけ") return { ...base, cls: "記録だけ", include: !!o.withShadow, measured, why: "本番は記録だけ（shadow）＝頼みの off・yuma・pct の外" };
  // 2027-01-02 作業員W1（統括役の決め #2267「測れない5本は #2265 の codeWhy と同じく『測れない』の訳を付け、組の外に置く」）: 退役の行から開いた行へ名前を移して
  //   候補に戻った名前のうち、測れない物は名簿の訳＋測れない訳（codeWhy を含む）で外す（keepOff＝両方の組で本番と同じ off）。前から組に入っている測れない候補は触らない
  const uh = !measured ? f.unmeasuredHold?.get(i.sw) : undefined;
  if (uh) return { ...base, cls: "測れない（組の外）", include: false, measured: false, why: `${uh}${measuredWhy}` };
  return { ...base, cls: "候補", include: true, measured, why: `${base.stage}${i.ledger ? `・台帳 #${i.ledger.id}（${i.ledger.stage}）` : ""}${measuredWhy}` };
}

/** 段の表（rollout_overrides）の1行 */
export type OverrideRow = { switch_name: string; stage: string };
const tableStageOf = (s: string): "yuma" | "pct" | null => { const v = String(s ?? "").trim().toLowerCase(); return v === "yuma" ? "yuma" : /^pct:\d+$/.test(v) ? "pct" : null; };
/**
 * 段の表の yuma・pct の行を候補の入力に重ねる（純関数）。
 * 2026-12-23 統括役「全部 on の組に段の表の yuma／pct の物が入っているかを確かめる」: スイッチの一生は、コードの既定が on の物を表に pct があっても on と数え、
 *   コードが段で読まない名前には表の段を重ねない＝表の yuma・pct の名前が候補から抜ける。本番は表の段で動いている（rollout.stageOf は表が先）＝段階として入れる。
 *   名前が一生に無い時はコードの既定を "staged"（表で読む物）として足す
 */
export function withTableStages(ins: ReadonlyArray<CandIn>, ovr: ReadonlyArray<OverrideRow>): CandIn[] {
  const out = new Map(ins.map((i) => [i.sw, i]));
  for (const o of ovr) {
    if (!tableStageOf(o.stage)) continue;
    const prev = out.get(o.switch_name);
    const staged = String(o.stage).trim().toLowerCase();
    out.set(o.switch_name, prev ? { ...prev, state: "段階", staged } : { sw: o.switch_name, state: "段階", staged, prod: null, code: "staged", ledger: null });
  }
  return [...out.values()];
}

export type CandSet = { rows: CandRow[]; on: string[]; keepOff: string[] };
/**
 * 段の表の yuma・pct の名前の確かめ（純関数）: 全部 on に入った物・外した物（理由）・DROP に無い物（＝main で表の段のまま on になる・積む前に止める）
 * DROP は groupEnv と同じく on と keepOff の和（main と全部 on は同じ一覧から作る）
 */
export function tableStageCheck(ovr: ReadonlyArray<OverrideRow>, set: CandSet): { yuma: string[]; pct: string[]; inOn: string[]; excluded: Array<{ sw: string; cls: string; why: string }>; missingFromDrop: string[] } {
  const yuma = ovr.filter((o) => tableStageOf(o.stage) === "yuma").map((o) => o.switch_name).sort();
  const pct = ovr.filter((o) => tableStageOf(o.stage) === "pct").map((o) => o.switch_name).sort();
  const on = new Set(set.on), drop = new Set([...set.on, ...set.keepOff]);
  const byName = new Map(set.rows.map((r) => [r.sw, r]));
  const staged = [...yuma, ...pct].sort();
  return {
    yuma, pct,
    inOn: staged.filter((n) => on.has(n)),
    excluded: staged.filter((n) => !on.has(n)).map((n) => ({ sw: n, cls: byName.get(n)?.cls ?? "一覧に無い", why: byName.get(n)?.why ?? "候補の一覧に無い" })),
    missingFromDrop: staged.filter((n) => !drop.has(n)),
  };
}
/** DROP の指紋（main と全部 on の組の控えで同じ一覧から作ったかを見比べる・FNV-1a 32bit） */
export function dropFingerprint(names: ReadonlyArray<string>): string {
  let h = 0x811c9dc5;
  for (const ch of [...names].sort().join(",")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
/** 全部を分ける（純関数）。on＝全部 on の組で on にする名前・keepOff＝どちらの組でも =off にする名前（外した物・決まった順） */
export function candidatesOf(ins: ReadonlyArray<CandIn>, f: CandFacts, o: CandOpts = {}): CandSet {
  const rows = ins.map((i) => classifyCandidate(i, f, o)).filter((x): x is CandRow => !!x).sort((a, b) => (a.sw < b.sw ? -1 : a.sw > b.sw ? 1 : 0));
  const on = rows.filter((r) => r.include).map((r) => r.sw);
  // 試験の道具（EXAM_・LLM_）は env で off にしない（試験の係の設定を壊さない）。記録だけ（本番 shadow）も触らない（main を本番のままにする）
  // 2026-12-30 統括役（#2079 の物差しの誤り）: 記録だけは分け方（cls）でなく本番の段（state）で見る。分け方は「AIX の文」「竹内さん待ち」が先に当たるので、
  //   本番で shadow の CONDUCTOR_FOCUS（竹内さん待ち）と APPEAL_RECORD（AIX の文）が keepOff に入り、12/28・12/29 の晩は両方の組で =off だった
  //   （main が本番と違う・統括の重点が深い読み直しの材料から消える・全部 on の CONDUCTOR_FOCUS_TO_BRAIN_WIDE=on が効かない・答案に conductor_focus が 0）
  const keepOff = rows.filter((r) => !r.include && r.cls !== "試験の道具" && r.state !== "記録だけ").map((r) => r.sw);
  return { rows, on, keepOff };
}

/** 名前の形（大文字・数字・_）。--also-on の打ち間違いを止める */
export const SWITCH_NAME_RE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
/**
 * 統括役が全部 on の組に足す名前（--also-on・純関数）。
 *   2026-12-23 W2（統括役の頼み・W1 の根の洗い出し）: スイッチの一生（#816）に無い上書きの口（override-demote の BRAIN_DEMOTE_TURN_GUARDS 等・
 *   段の表にも無くコードの既定で読む物）は候補の集めに乗らない。統括役が決めた名前だけをここで候補に足す（黙って足さない・理由を行に残す）。
 *   外した物（keepOff）にあれば候補に移す。DROP の名前（on＋keepOff）は2つの組で同じ引数なら同じ＝指紋がそろう
 */
/**
 * 2027-01-02 作業員W1（統括役の決め #2267）: 全部 on の組に入った子で、前提の親（exam-env-check.SWITCH_PREREQ）が組にも本番の on にも無い物に
 *   「測れない（親 X が off）」の印だけを付ける（純関数）。組の中身（on・keepOff・include）は変えない＝measured と why だけ。
 *   効き目の数えで「効きなし」と取り違えないため（TSUNAGI_VIEWING_LINE←TSUNAGI_ONE_PLACE・BRAIN_DEEP_RECHECK_MULTI_ASK←BRAIN_DEEP_RECHECK は親が退役）
 */
export const PARENT_OFF_WHY = (parents: ReadonlyArray<string>) => `・測れない（親 ${parents.join("・")} が off）`;
export function withParentOffMarks(set: CandSet, prereq: Prereq, parentOn: (name: string) => boolean): CandSet & { parentOff: DeadChild[] } {
  const dead = groupDeadChildren(new Set(set.on), parentOn, prereq);
  if (!dead.length) return { ...set, parentOff: [] };
  const byChild = new Map<string, string[]>();
  for (const d of dead) byChild.set(d.child, [...(byChild.get(d.child) ?? []), d.parent]);
  const rows = set.rows.map((r) => (r.include && byChild.has(r.sw) ? { ...r, measured: false, why: `${r.why}${PARENT_OFF_WHY(byChild.get(r.sw)!)}` } : r));
  return { rows, on: set.on, keepOff: set.keepOff, parentOff: dead };
}

export function withAlsoOn(set: CandSet, names: ReadonlyArray<string>, why: string): CandSet {
  const add = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const bad = add.filter((n) => !SWITCH_NAME_RE.test(n));
  if (bad.length) throw new Error(`--also-on の名前の形が違う: ${bad.join(",")}`);
  const tools = add.filter((n) => examToolWhy(n));
  if (tools.length) throw new Error(`--also-on に試験の道具のスイッチは入れない: ${tools.join(",")}`);
  if (!add.length) return set;
  const rows = new Map(set.rows.map((r) => [r.sw, r]));
  for (const n of add) {
    const r = rows.get(n);
    rows.set(n, r
      ? (r.include ? r : { ...r, cls: "候補", include: true, why: `${why}（前は ${r.cls}: ${r.why}）` })
      : { sw: n, state: "off", stage: "off", cls: "候補", include: true, measured: false, why: `${why}（スイッチの一生と段の表に無い名前）`, ledgerId: null });
  }
  const all = [...rows.values()].sort((a, b) => (a.sw < b.sw ? -1 : a.sw > b.sw ? 1 : 0));
  const addSet = new Set(add);
  return { rows: all, on: [...new Set([...set.on, ...add])].sort(), keepOff: set.keepOff.filter((n) => !addSet.has(n)) };
}

/** 半分ずつ（純関数）: path の字ごとに a＝前の半分・b＝後ろの半分を残す。on＝残った名前・off＝残らなかった名前 */
export function pickHalf(names: ReadonlyArray<string>, path: string): { on: string[]; off: string[] } {
  if (!/^[ab]*$/.test(path)) throw new Error(`--half は a と b だけ（${path}）`);
  const all = [...names].sort();
  let cur = all;
  for (const ch of path) { const mid = Math.ceil(cur.length / 2); cur = ch === "a" ? cur.slice(0, mid) : cur.slice(mid); }
  const keep = new Set(cur);
  return { on: cur, off: all.filter((n) => !keep.has(n)) };
}

/**
 * 2027-01-02 統括役（#2253・1本だけ on の組）: 半分分けを1本まで深く降ろす道（純関数）。pickHalf(names, halfPathOf(names, sw)).on は [sw] だけ。名簿に無ければ null・1本だけの名簿は ""
 */
export function halfPathOf(names: ReadonlyArray<string>, sw: string): string | null {
  let cur = [...names].sort();
  if (!cur.includes(sw)) return null;
  let path = "";
  while (cur.length > 1) { const mid = Math.ceil(cur.length / 2); const a = cur.slice(0, mid); if (a.includes(sw)) { path += "a"; cur = a; } else { path += "b"; cur = cur.slice(mid); } }
  return path;
}

/** 組の env（純関数）。main＝全部 =off・on＝候補（half があればその半分）だけ =on。名前は全部 EXAM_STAGE_TABLE_DROP に */
export function groupEnv(o: { group: "main" | "on"; set: Pick<CandSet, "on" | "keepOff">; half?: string }): { env: Record<string, string>; on: string[]; off: string[] } {
  const names = [...new Set([...o.set.on, ...o.set.keepOff])].sort();
  const onNames = o.group === "main" ? [] : o.half ? pickHalf(o.set.on, o.half).on : [...o.set.on].sort();
  const onSet = new Set(onNames);
  const env: Record<string, string> = { EXAM_STAGE_TABLE_DROP: names.join(",") };
  for (const n of names) env[n] = onSet.has(n) ? "on" : "off";
  return { env, on: onNames, off: names.filter((n) => !onSet.has(n)) };
}
/** 子に渡す env で、名前ごとの <NAME>_STAGE を組の値に揃える（on→all・off→off）。_STAGE は NAME=on/off より先に読まれる（rollout.stageOf）。
 *  消すだけでは足りない: 子の brain-exam は --env-file=.env.local で読み直し、node は env に無い鍵だけをファイルから足す＝消した _STAGE が戻る。
 *  入れておけば親の値が勝つ（空の値は parseStage で「無い」になり、Windows では空の変数が渡らないことがあるので使わない）。前と違う値を上書きした鍵を返す */
export function pinStageEnv(env: Record<string, string | undefined>, on: ReadonlyArray<string>, off: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  const pin = (n: string, v: "all" | "off") => { const k = `${n}_STAGE`; if (env[k] !== undefined && String(env[k]).trim().toLowerCase() !== v) out.push(k); env[k] = v; };
  for (const n of on) pin(n, "all");
  for (const n of off) pin(n, "off");
  return out;
}

/** 一覧の数（純関数） */
export function candTally(rows: ReadonlyArray<CandRow>): Record<string, number> {
  const t: Record<string, number> = {};
  for (const r of rows) { const k = r.include ? (r.measured ? "入れる（測れる）" : "入れる（測れない）") : `外す: ${r.cls}`; t[k] = (t[k] ?? 0) + 1; }
  return t;
}
