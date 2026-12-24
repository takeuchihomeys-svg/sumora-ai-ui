/**
 * 原因を見つけたあと、改善まで閉じる正本（2026-12-23）。
 *   竹内さん「なんで改善までしていないのか」「これちゃんと改善まで細かくできるように土台整えておくこんごも」
 *
 * なぜ足りなかったか:
 *   原因の報告で止められた。依頼文が途中で切れても、全体の依頼は連携して検索できるようにすることだった。
 *   F64・最新ゲート・change-premise は「直したあと」を見るが、「原因だけで止めた」を赤にしない。
 *
 * 形: 順に行う手。原因発見は途中。分かれ道ではない。
 * 出口: ディスク上の直し＋構造の試験＋最新ゲート。反映済みは再読込と自動2客のあと（8c）。
 * 例外: 竹内さんが「原因だけ」と明示した時だけ、原因の報告で止めてよい。
 */

export const IMPROVE_UNTIL_DONE_STAGES = [
  { id: "db", label: "本番DBを読む", doneWhen: "枚数・印・列・件数を見てから原因を言う" },
  { id: "premise", label: "前提と流れ", doneWhen: "change-premise を読み、形・前提・入れ物・言い直しを書く" },
  { id: "layer", label: "症状の層", doneWhen: "押す前〜次客のどれか1つ。層を決めずに別層だけ直さない" },
  { id: "writers", label: "書き手と潰し手", doneWhen: "把握・いま・つぎ・行動を書く経路と潰す経路を全部列挙する" },
  { id: "cause", label: "原因", doneWhen: "届いていない材料／読み違い／渡していない判断、のどれかまで書く。ここで止めない" },
  { id: "fix", label: "直す", doneWhen: "同じ回でコードを直す。原因の報告だけでは未完了" },
  { id: "test", label: "試験", doneWhen: "文言の有無だけでなく、順番・分かれ道・連携（把握・いま・つぎ・行動）を見る" },
  { id: "gate", label: "最新ゲート", doneWhen: "ext-verify-latest-improve が緑。tsc の型エラー 0" },
  { id: "canon", label: "正本へ積む", doneWhen: "bn 1行＋層＋取りこぼし型＋dept。次から仕組みが見る" },
  { id: "reflect", label: "反映の鎖", doneWhen: "ext-release。反映済みは再読込と自動2客の前に言わない" },
] as const;

/** 連携の症状を細かく見る欄。1つでも欠けたら「細かく改善した」と言わない */
export const IMPROVE_LINK_FIELDS = [
  { id: "grasp", label: "把握", ask: "枠が、完了した希望とつぎを持っているか" },
  { id: "now", label: "いま", ask: "いまが、いま検索している希望か" },
  { id: "next", label: "つぎ", ask: "つぎが、第2希望か次のお客さんか" },
  { id: "action", label: "行動", ask: "実際の検索が、把握と同じ判断で動いているか" },
  { id: "individual", label: "個別", ask: "個別の完了でも同じ判断が枠と行動へ渡るか" },
  { id: "bulk", label: "一括", ask: "一括の回を個別と誤認しても、一括の次へ進むか" },
  { id: "chain", label: "鎖", ask: "第1希望完了→第2希望→第2希望完了→次客→その客の第2希望、まで見るか" },
] as const;

/**
 * 連携の欄を、文言ではなく試験の模擬で見る印。
 *   2.8.389 の直しは個別の枠を直したが、試験は背景の文字の有無だけだった。
 *   次の改善でも、この印が試験から消えたら --check が赤にする。
 */
export const IMPROVE_LINK_PROBES: ReadonlyArray<{
  id: (typeof IMPROVE_LINK_FIELDS)[number]["id"];
  file: "linkTest" | "graspTest" | "chainTest" | "sim";
  need: RegExp;
  why: string;
}> = [
  { id: "grasp", file: "linkTest", need: /doneTier === "第1希望"/, why: "把握が完了した希望を持つ" },
  { id: "now", file: "linkTest", need: /tierLabel === "第2希望"/, why: "いまが第2希望" },
  { id: "next", file: "linkTest", need: /nextIsTier2 === true/, why: "つぎが第2希望" },
  { id: "action", file: "linkTest", need: /c1:r2/, why: "行動が第2希望の入れまで進む" },
  { id: "individual", file: "linkTest", need: /trigger: "single"/, why: "個別の完了を模擬する" },
  { id: "individual", file: "linkTest", need: /個別の第1希望のあと、行動も枠も第2希望/, why: "個別の行動と枠を同じ回で見る" },
  { id: "bulk", file: "linkTest", need: /同じ客に新しい個別の回があっても、一括は第2希望と次の客へ/, why: "一括を個別と誤認しない" },
  { id: "chain", file: "linkTest", need: /c2:r2/, why: "次の客の第2希望まで進む" },
  { id: "chain", file: "chainTest", need: /c2:r2/, why: "鎖の試験が次の客の第2希望を見る" },
  { id: "grasp", file: "graspTest", need: /doneTier/, why: "完了の把握の試験が残っている" },
  { id: "individual", file: "sim", need: /pass: ctx\.pass/, why: "模擬が個別の第2希望の回の印を落とさない" },
  { id: "bulk", file: "sim", need: /_findOpenDoneRun/, why: "模擬が一括の回を先に見る" },
];

export type ImproveUntilDoneInput = {
  dbRead: boolean;
  premiseRead: boolean;
  layer: string;
  writersListed: boolean;
  causeWritten: boolean;
  /** 原因の報告で止めた */
  causeOnlyStop: boolean;
  /** 竹内さんが原因だけ、と明示した */
  ownerAskedCauseOnly: boolean;
  /** 依頼文が途中で切れた */
  requestTruncated: boolean;
  /** その会話の依頼が、直して検索できるようにすることだった */
  sessionAsksImprove: boolean;
  codeChanged: boolean;
  testsRan: boolean;
  testsCheckStructure: boolean;
  linkChecked: Partial<Record<(typeof IMPROVE_LINK_FIELDS)[number]["id"], boolean>>;
  /** 症状が把握・いま・つぎ・第2希望の連携か */
  symptomIsLink: boolean;
  latestGateOk: boolean;
  claimedDiskDone: boolean;
  claimedReflected: boolean;
  runtimeReloadedAndTwoCustomers: boolean;
};

export type ImproveUntilDoneResult = {
  ok: boolean;
  gaps: string[];
  next: string;
};

export function evaluateImproveUntilDone(inp: ImproveUntilDoneInput): ImproveUntilDoneResult {
  const gaps: string[] = [];
  if (!inp.dbRead) gaps.push("本番DBを読む前に原因を決めている");
  if (!inp.premiseRead) gaps.push("前提と流れを読まずに直している／原因で止めている");
  if (!String(inp.layer || "").trim()) gaps.push("症状の層が決まっていない");
  if (!inp.writersListed) gaps.push("書き手と潰し手を列挙していない");
  if (!inp.causeWritten) gaps.push("原因が書かれていない");

  const mustContinue =
    inp.sessionAsksImprove && !inp.ownerAskedCauseOnly;
  if (inp.causeOnlyStop && mustContinue) {
    gaps.push("原因の報告で止めている。改善の依頼なら、同じ回で直す");
  }
  if (inp.requestTruncated && mustContinue && !inp.codeChanged) {
    gaps.push("依頼文が途中で切れても、改善の依頼なら直しまで進める");
  }
  if (mustContinue && !inp.codeChanged) gaps.push("コードを直していない");
  if (inp.codeChanged && !inp.testsRan) gaps.push("直したあと試験を回していない");
  if (inp.testsRan && !inp.testsCheckStructure) gaps.push("試験が文言の有無だけ。構造と連携を見ていない");

  if (inp.symptomIsLink) {
    for (const f of IMPROVE_LINK_FIELDS) {
      if (!inp.linkChecked[f.id]) gaps.push("連携の欄が未確認: " + f.label + "（" + f.ask + "）");
    }
  }

  if (inp.codeChanged && !inp.latestGateOk) gaps.push("最新ゲートが緑でない");
  if (inp.claimedDiskDone && gaps.length) gaps.push("未完了なのにディスク上の改善完了と言っている");
  if (inp.claimedReflected && !inp.runtimeReloadedAndTwoCustomers) {
    gaps.push("再読込と自動2客の前に反映済みと言っている");
  }

  const ok = gaps.length === 0;
  let next = "改善まで閉じた。反映済みは再読込と自動2客のあと";
  if (!ok) {
    if (gaps.some((g) => /原因の報告で止め/.test(g) || /途中で切れ/.test(g) || /コードを直していない/.test(g))) {
      next = "原因のあと、同じ回で直して試験する";
    } else if (gaps.some((g) => /連携の欄/.test(g))) {
      next = "把握・いま・つぎ・行動・個別・一括・鎖を試験で見る";
    } else {
      next = "欠けている段を埋めてから完了と言う";
    }
  }
  return { ok, gaps, next };
}

export function renderImproveUntilDoneGuide(): string {
  const lines: string[] = [];
  lines.push("■ ⑧ 原因のあと、改善まで閉じる（2026-12-23）");
  lines.push("  原因の報告は途中。竹内さんが「原因だけ」と言わない限り、同じ回で直して試験する。");
  lines.push("  依頼文が途中で切れても、会話の依頼が改善なら直しまで進める。");
  lines.push("");
  lines.push("  【順】");
  for (const s of IMPROVE_UNTIL_DONE_STAGES) {
    lines.push("    ・" + s.label + ": " + s.doneWhen);
  }
  lines.push("");
  lines.push("  【連携は細かく】");
  for (const f of IMPROVE_LINK_FIELDS) {
    lines.push("    ・" + f.label + ": " + f.ask);
  }
  lines.push("  試験: tests/chrome-extension/bulk-tier-link-v28389.test.js が、個別・一括の誤認・次の客の第2希望まで模擬する。");
  lines.push("  欄の名前だけ出して模擬が無い時は、improve-until-done --check が赤にする。");
  lines.push("");
  lines.push("  道具: npx tsx --env-file=.env.local scripts/improve-until-done.ts");
  lines.push("  正本: app/lib/improve-until-done.ts");
  return lines.join("\n");
}

/** 配線が欠けていないか（試験・change-premise --check） */
export function checkImproveUntilDoneWiring(files: {
  canon: string;
  script: string;
  premise: string;
  rules: string;
  claude: string;
  best: string;
  deep: string;
}): string[] {
  const gaps: string[] = [];
  if (!/evaluateImproveUntilDone/.test(files.canon) || !/IMPROVE_LINK_FIELDS/.test(files.canon) || !/checkImproveLinkCoverage/.test(files.canon)) {
    gaps.push("正本 improve-until-done.ts が欠けている");
  }
  if (!/evaluateImproveUntilDone/.test(files.script) || !/checkImproveLinkCoverage/.test(files.script)) {
    gaps.push("scripts/improve-until-done.ts が正本を見ていない");
  }
  if (!/improve-until-done/.test(files.premise) || !/renderImproveUntilDoneGuide/.test(files.premise)) {
    gaps.push("change-premise が改善まで閉じる段を出していない");
  }
  if (!/原因の報告で止めない|改善まで閉じる/.test(files.rules)) gaps.push("Cursor ルールに改善まで閉じるが無い");
  if (!/8d/.test(files.claude) || !/原因の報告で止めない/.test(files.claude)) {
    gaps.push("CLAUDE.md に 8d（原因の報告で止めない）が無い");
  }
  if (!/improve-until-done/.test(files.best)) gaps.push("improve-best が改善まで閉じる関所を見ていない");
  if (!/原因の報告で止め/.test(files.deep)) gaps.push("取りこぼし型に「原因の報告で止めた」が無い");
  return gaps;
}

/** 連携の欄が、試験の模擬まで届いているか */
export function checkImproveLinkCoverage(files: {
  linkTest: string;
  graspTest: string;
  chainTest: string;
  sim: string;
}): string[] {
  const gaps: string[] = [];
  for (const p of IMPROVE_LINK_PROBES) {
    const src = files[p.file] || "";
    if (!p.need.test(src)) gaps.push("連携の欄が試験に無い: " + p.id + "（" + p.why + "）");
  }
  if (!/async function _publishHandoffNextGrasp/.test(files.linkTest)) {
    gaps.push("連携の試験が、把握の受け渡しを偽物でないことまで見ていない");
  }
  return gaps;
}
