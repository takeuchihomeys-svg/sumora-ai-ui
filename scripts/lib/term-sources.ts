// scripts/lib/term-sources.ts — 同じ言葉で出どころの違う数の名簿と、報告の数に出どころが付いているかの点検（台帳 #2248 ③・純関数・LLM 0・DB 0）
//
// 2027-01-01 作業員W1（統括役の頼み #2248 ③・KB 76e13454）: 01/01 の夜、「作ったまま off」の数が 210 と 222 で報告に並び、出どころが書いていなかった。
//   本番の DB（01/01 23時・読むだけ）で、同じ言葉の数は3つあった:
//     210 ＝ quality_daily core:off_backlog（毎朝 self-improve.ts が書く・朝の時点の台帳 built_off 212行から本番で段上げの途中 pct:N の行を引いた数）
//     223 ＝ 台帳 work_items の stage=built_off の今の行数（時刻で増える・段上げの途中も入る・22時台は 222）
//     378 ＝ quality_daily core:decision_built_off（竹内さんの決め 2,013本のうち、入れる物が作ったまま off の決めの数＝単位が「決め」）
//   時点（朝か今か）・引き算（段上げの途中）・単位（行か決めか）が違う。名前を付けずに並べると、直す先も竹内さんの判断も外れる。
//
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 照らし（報告の文の「言葉＋数」× この名簿）。分かれ道は2つ: 出どころの名が近くに無い数＝no_source／同じ言葉に違う数が2つ以上＝split
//      （どちらも出どころの名を並べて返す）。
//   ② 前提: 入口＝報告の文（作った文・本文は持たない）。言葉は word と aliases の字で見る。数は言葉のすぐ後ろの数（空白・は・が・の数 等だけを挟む・カンマ可・割合は外す）。
//      出どころの名は同じ行の中の tags の字で見る。名簿の def の元は anchor の字でコードに実在することを試験が見る（名簿だけが古くならない）。
//   ③ 入れ物: TERM_SOURCES（言葉ごとの出どころの並び・read＝今の数の読み方）。DB の列は足さない。今の数は scripts/term.ts が read で読む。
//   ④ 言い直し: 同じ言葉で出どころの違う数は、出どころの名を付けて並べる。付いていなければ点検が名前を出す。
//
// 足す時: 同じ言葉で別の数が報告に並んだら、ここに1行（word・aliases・sources の name/def/file/anchor/tags/read）。試験が anchor を確かめる。

export type TermSourceRead =
  | { table: "quality_daily"; metric: string }
  | { table: "work_items"; stage: string };
export type TermSource = {
  /** 出どころの名（報告に書く名） */ name: string;
  /** 何の数か（時点・引き算・単位） */ def: string;
  /** 定義の元のファイルと、その中に実在する字 */ file: string; anchor: string;
  /** 報告の文でこの出どころと見なす字 */ tags: readonly string[];
  /** 今の数の読み方（scripts/term.ts） */ read: TermSourceRead;
};
export type TermSourceEntry = { word: string; aliases: readonly string[]; sources: readonly TermSource[]; note: string };

export const TERM_SOURCES: readonly TermSourceEntry[] = [
  {
    word: "作ったまま off",
    aliases: ["作ったまま off", "作った off", "off 残り", "off のまま", "built_off"],
    note: "時点（朝か今か）・引き算（段上げの途中）・単位（台帳の行か竹内さんの決めか）が違う",
    sources: [
      {
        name: "core:off_backlog", def: "毎朝 self-improve.ts が書く・朝の時点の台帳 built_off の行から本番で段上げの途中（pct:N）の行を引いた数（off 残り）",
        file: "scripts/off-backlog.ts", anchor: "remaining: verdicts.length - counts.rolling",
        tags: ["core:off_backlog", "off_backlog", "off の棚卸し", "off 残り"], read: { table: "quality_daily", metric: "core:off_backlog" },
      },
      {
        name: "台帳 built_off", def: "台帳 work_items の stage=built_off の今の行数（時刻で増える・段上げの途中も入る）",
        file: "scripts/work-items.ts", anchor: "built_off: \"作った（off）\"",
        // 「台帳」だけは tags にしない（「台帳の外の待ち行列…作ったまま off 210」のように別の意味で近くに出る・01/01 の始めの表示の実物）
        tags: ["台帳の作ったまま", "台帳では作ったまま", "台帳 built_off", "台帳の built_off", "（台帳）", "(台帳)", "work_items", "stage=built_off"], read: { table: "work_items", stage: "built_off" },
      },
      {
        name: "core:decision_built_off", def: "毎朝 self-improve.ts が書く・竹内さんの決めのうち、入れる物が作ったまま off の決めの数（単位は決め・台帳の行ではない）",
        file: "scripts/self-improve.ts", anchor: "metric: \"core:decision_built_off\", value: dr.byStatus.built_off",
        tags: ["core:decision_built_off", "decision_built_off", "決めの"], read: { table: "quality_daily", metric: "core:decision_built_off" },
      },
    ],
  },
];

export type SourceMention = { word: string; line: number; value: number; source: string | null; /** 行の中の数の位置 */ pos: number };
export type SourceWarnKind = "no_source" | "split";
export type SourceWarn = { kind: SourceWarnKind; word: string; text: string };

const NUM_AFTER = 16;
const NEAR = 40;
/** 数の位置に一番近い出どころの名（40字以内・間に別の数を挟む名は見ない）。近くに無く、行に書かれた出どころが1つだけならそれ・無ければ null */
export function nearestSourceOf(ln: string, numAt: number, numEnd: number, sources: readonly TermSource[]): string | null {
  let best: { name: string; d: number } | null = null;
  const inLine = new Set<string>();
  for (const s of sources) for (const t of s.tags) {
    for (let p = ln.indexOf(t); p >= 0; p = ln.indexOf(t, p + 1)) {
      const between = p + t.length <= numAt ? ln.slice(p + t.length, numAt) : p >= numEnd ? ln.slice(numEnd, p) : "";
      if (/\d/.test(between.replace(/\d+日|\d+時/g, ""))) continue;
      inLine.add(s.name);
      // 数の後ろの名は括弧の中（210（core:off_backlog））なら近さそのまま・ほかは前の名より遠い扱い（+5）
      const d = p + t.length <= numAt ? numAt - (p + t.length) : p >= numEnd ? p - numEnd + (/^\s*[（(]/.test(between) ? 0 : 5) : 0;
      if (!best || d < best.d) best = { name: s.name, d };
    }
  }
  if (best && best.d <= NEAR) return best.name;
  return inLine.size === 1 ? [...inLine][0] : null;
}
/** 報告の文から「言葉＋数」を拾い、同じ行の出どころの名を付ける */
export function sourceMentionsOf(text: string, table: readonly TermSourceEntry[] = TERM_SOURCES): SourceMention[] {
  const out: SourceMention[] = [];
  const lines = text.split(/\r?\n/);
  for (const e of table) {
    const words = [...new Set([e.word, ...e.aliases])].sort((a, b) => b.length - a.length);
    lines.forEach((ln, i) => {
      const taken: Array<[number, number]> = [];
      for (const w of words) {
        for (let at = ln.indexOf(w); at >= 0; at = ln.indexOf(w, at + 1)) {
          if (taken.some(([s, t]) => at >= s && at < t)) continue;
          taken.push([at, at + w.length]);
          const after = ln.slice(at + w.length, at + w.length + NUM_AFTER);
          // 数は言葉のすぐ後ろだけ（空白・：・＝・は・が・も・の数（は・も）・で・（・約 を挟むのは可）。「作ったまま off・試験の断り・連携の4つ」の 4 は拾わない
          const m = /^[\s：:＝=]*(?:の数[はも]?|は|が|も|で)?[\s：:＝=（(約]*(\d[\d,]*)(?![\d.]*%)/.exec(after);
          if (!m) continue;
          m.index = m[0].length - m[1].length;
          const value = Number(m[1].replace(/,/g, ""));
          // 出どころ: 数に一番近い tags（数から 40字以内）。行に出どころが1つだけ書いてあればそれ
          const numAt = at + w.length + m.index;
          out.push({ word: e.word, line: i + 1, value, source: nearestSourceOf(ln, numAt, numAt + m[1].length, e.sources), pos: numAt });
        }
      }
    });
  }
  return out.sort((a, b) => a.line - b.line || a.pos - b.pos);
}

/** 出どころの一覧の1行（名＝何の数か） */
export function sourcesLineOf(e: TermSourceEntry): string {
  return e.sources.map((s) => `${s.name}＝${s.def}`).join("／");
}

/** 点検: 出どころの名が無い数（no_source）・同じ言葉で違う数（split）に名前を出す */
export function sourceWarnsOf(text: string, table: readonly TermSourceEntry[] = TERM_SOURCES): SourceWarn[] {
  const ms = sourceMentionsOf(text, table);
  const warns: SourceWarn[] = [];
  for (const e of table) {
    const mine = ms.filter((m) => m.word === e.word);
    if (!mine.length) continue;
    for (const m of mine.filter((x) => !x.source)) {
      warns.push({ kind: "no_source", word: e.word, text: `「${e.word}」の ${m.value}（${m.line}行目）に出どころが無い。出どころは ${e.sources.length}つ: ${sourcesLineOf(e)}` });
    }
    const values = [...new Set(mine.map((m) => m.value))];
    if (values.length >= 2) {
      const by = values.map((v) => { const s = [...new Set(mine.filter((m) => m.value === v).map((m) => m.source ?? "出どころ無し"))]; return `${v}＝${s.join("・")}`; });
      warns.push({ kind: "split", word: e.word, text: `「${e.word}」の数が ${values.join("・")} と並ぶ: ${by.join("／")}（${e.note}）` });
    }
  }
  return warns;
}

/** 名前か言葉から名簿の行を引く（word・aliases・出どころの名） */
export function termSourceEntryOf(name: string, table: readonly TermSourceEntry[] = TERM_SOURCES): TermSourceEntry | null {
  const n = name.trim();
  return table.find((e) => e.word === n || e.aliases.includes(n) || e.sources.some((s) => s.name === n)) ?? null;
}
