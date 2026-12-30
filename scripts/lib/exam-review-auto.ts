// 2026-12-30 統括役（台帳 #2079 の【線】「振り返りが出ない試験 0」・竹内さん 12/29「試験のたびの振り返りを作ってよいで」・KB 8c118a18）
//   係が試験の頼みを1本流し終えるたびに、振り返りの追いつき（scripts/exam-review.ts --catch-up=2）を1回流す。
//   読むだけ・LLM 0・DB 0・2日分で5秒ほど（12/30 14時台に測った）。落ちても・時間切れでも係は止めない。
//   止める EXAM_REVIEW_AUTO=off・日数 EXAM_REVIEW_AUTO_DAYS（1〜8・既定 2）
//
// 理解の書面（決まり8）
//   ① 形: 係の繰り返し（頼みを1本ずつ流す）の中の「試験の後」の手。分かれ道ではない（流すのは試験の頼みの後だけ＝exam-near-hook の isExamJob）。
//   ② 前提: 前＝finish が $Q/results/<label>.json を書き、答案（<頼みの cwd>/scripts/brain-exam/results）がそろった後。
//      後＝朝の段上げと見回りが exam-review/<on>.json と _index.json を読む。入口＝試験の頼み（型の確かめと読むだけの頼みは外す）。出口＝1枚と _index.json。
//      例外: 対の片方だけ終わった（追いつきが「流れ中」で飛ばし、相手が終わった後の回で書く）／係が落ちて流せなかった回（次の試験の後の2日の追いつきが拾う）／
//      振り返りが落ちた・時間切れ（係は止めない・係のログに1行だけ）／答案の無い頼み（流す前に止めた・1枚に「答案が無い」と出る）。
//   ③ 入れ物: 係の繰り返しには「試験の後」の手（nearResolveHook の after）が既にある＝同じ所に1つ足せば表せる。
//      数は exam-review の _index.json が持つ（印のファイルは要らない・1枚が答案と係の結果より新しい対は追いつきが飛ばす）。
//   ④ 竹内さんの言葉の言い直し: 「試験のたびに」＝試験が1本終わるたびに、その対の振り返りが出る。費用は増やさない（LLM 0・DB 0）。

type Env = Record<string, string | undefined>;

/** 1回の追いつきの時間の上限（2日分は5秒ほど・8日分でも30秒かからない） */
export const REVIEW_AUTO_TIMEOUT_MS = 3 * 60_000;

/** 試験の後の振り返りを流すか（既定 on・EXAM_REVIEW_AUTO=off で止める） */
export function reviewAutoOn(env: Env): boolean {
  return String(env.EXAM_REVIEW_AUTO ?? "").trim().toLowerCase() !== "off";
}

/** 追いつきの日数（EXAM_REVIEW_AUTO_DAYS・1〜8・既定 2＝晩の組と昼の1本ずつの組の両方が入る） */
export function reviewAutoDays(env: Env): number {
  const raw = String(env.EXAM_REVIEW_AUTO_DAYS ?? "").trim();
  const n = raw === "" ? 2 : Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? Math.min(8, n) : 2;
}

/** npx の後ろに付ける引数（係は shell: true で流すので、空白のある道は引用符で包む・晩の費用0の仕事と同じ形） */
export function reviewAutoArgv(resultsDir: string, days: number): string[] {
  const q = (x: string) => (/\s/.test(x) ? `"${x}"` : x);
  return ["tsx", "scripts/exam-review.ts", `--catch-up=${days}`, q(`--results=${resultsDir}`)];
}

/** 道の中の利用者の名前を伏せる（係のログに個人の名前を残さない） */
const maskUserPath = (s: string) => s.replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/]+/g, "~");

/** 係のログの1行（済んだ時は追いつきの要約の行・落ちた時は終わりの番号と最初の誤りの行） */
export function reviewAutoLineOf(r: { status: number | null; stdout: string; stderr: string; sec: number; error?: string | null }): string {
  const head = "振り返りの1枚（試験の後の追いつき）";
  if (r.status === 0) {
    const sum = r.stdout.split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith("- 振り返りの追いつき"));
    return `${head}: 済み・${r.sec}秒・${sum ? maskUserPath(sum.replace(/^- 振り返りの追いつき/, "")).slice(0, 220) : "要約の行が無い（exam-review.ts の出力を確かめる）"}`;
  }
  const errLine = r.stderr.split(/\r?\n/).map((x) => x.trim()).find((x) => /Error|error|ENOENT|Cannot|not found|ETIMEDOUT/.test(x)) ?? "";
  const err = maskUserPath(String(r.error ?? "") || errLine);
  const why = r.status === null ? "時間切れか止められた" : `終わりの番号 ${r.status}`;
  return `${head}: 落ちた（${why}）・${r.sec}秒${err ? "・" + err.slice(0, 160) : ""}・係は続ける（止める EXAM_REVIEW_AUTO=off）`;
}
