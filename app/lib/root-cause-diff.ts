// app/lib/root-cause-diff.ts — スタッフが下書きを直して送った番の「差」を部分に分け、部分ごとに根本の層を決める（純関数・DB なし・LLM なし）
//
// 2026-12-10 作業員F（竹内さん 12/10 17:25「俺の返信と生成されていた文のところの違いは何が原因なのか 深い部分ちゃんと把握できれば改善の質や速度かなり上がると思う
//   原因は言い回しだけではなくて根本的な部分に原因がある」・17:35「かなり優先度あげて・過去30日よりもさかのぼって」・統括役の頼み）
//   はたけ 54f412ce で手でやった「両側の読み」を全部の番に。並べる物: お客様の発言／ブレインの読み（方向・turn_contract・足りない材料 mm）／
//   生成の前の方向（effectiveReplyDirection の先頭）／rawGen／最終の下書き／送った文。
//   差の部分: accept 受け入れ・answer 答え・next 次の一手（確認・お送り・ご連絡の約束）・proposal 提案・viewing 内覧へ進める・fact 事実（数・日付）。
//   層（順に確かめ、言い回しは最後の箱）:
//     final ⑤ 最終チェック・出口の書き換え（rawGen にはあったのに下書きで消えた／rawGen に無いのに足された）
//     material ② 材料が届いていない（送った文の数・日付が、お客様の文・直前のスタッフの文・番の材料のどこにも無い）
//     override ③ 古い決まり・台帳の行の上書き（往復の型が方向の先頭＝生成の前／decision_source の勝った決まり＝ブレイン側の台帳 B 行）
//     read ① ブレインの読み違い（ブレインの方向そのものが送った文の手と違う）
//     gen ④ 生成の段で弱くなった（ブレインの方向にもその手があり、方向も先頭なのに rawGen に無い）
//     wording 言い回し（同じ部分が両方にあり中身が近い・受け入れの言い方）
//   台帳の id は scripts/lib/brain-override-ledger.ts（B・P・X・F・D）。生成の前の往復の型（pregen）は作業員D の W 行が型ごとに数える（F は層の合計だけ）。

export type Part = "accept" | "answer" | "next" | "proposal" | "viewing" | "fact";
export type RootLayer = "judge" | "final" | "material" | "override" | "read" | "gen" | "wording";
/** 2026-12-11 作業員F（D と鍵を揃える・竹内さん KB 207387d6「交渉の結果とかは AIX から送る・管理会社確認したから」）: judge＝返信か AIX かの判断の層 */
export const ROOT_LAYERS: readonly RootLayer[] = ["judge", "read", "material", "override", "gen", "final", "wording"];
export const PART_JA: Record<Part, string> = { accept: "受け入れ", answer: "答え", next: "次の一手", proposal: "提案", viewing: "内覧", fact: "事実" };

export type ExitEdit = { exit: string; removed?: string[]; added?: string[] };
export type RootTurn = {
  customer: string;
  draft: string;
  sent: string;
  rawGen: string | null;
  brainDir: string | null;
  effectiveDir: string | null;
  cell: string | null;
  tcMisses: string[];
  exitEdits: ExitEdit[];
  /** brain_decision_logs.decision_source（勝った決まり） */
  ds: string | null;
  /** 直前のスタッフの文（頭だけでも可）・番の材料の文（数・日付を探す） */
  knownText: string;
  /** ブレインの方向が無い理由（generate-reply の控え brainDirMissing・無ければ brainStrategySource）。read:no_brain_direction:<理由> の鍵に */
  noDirReason?: string | null;
  /** 2026-12-11: その番のブレインの最終の AIX（返信の番は null）とピッカー（suggested_check_pattern）。judge:aix_not_reply の細分に使う */
  brainAix?: string | null;
  brainPicker?: string | null;
};
export type DiffItem = { part: Part; kind: "lost" | "extra" | "changed"; sentText: string; draftText: string };
export type Verdict = DiffItem & { layer: RootLayer; key: string; pregen: boolean; why: string };

const norm = (s: string) => String(s ?? "").normalize("NFKC").replace(/[\s！!？?。、,.・「」『』（）()〜~ー…\u{1F000}-\u{1FFFF}☀-➿]/gu, "");
function bigrams(s: string): Set<string> { const t = norm(s); const o = new Set<string>(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o; }
/** a の2字の組がどれだけ b に入っているか（0〜1） */
export function contain(a: string, b: string): number { const A = bigrams(a); if (!A.size) return 0; const B = bigrams(b); let h = 0; for (const x of A) if (B.has(x)) h++; return h / A.size; }

/** 文に分ける（挨拶・名前だけ・締めの決まり文句は落とす） */
const GREET_RE = /お世話になっております|お疲れ様です|こんにちは|こんばんは|おはようございます/;
const CLOSE_RE = /よろしくお願い|宜しくお願い|何卒|お気軽に|ご不明(?:な|点)|全力でサポート|お待ちしております$/;
export function sentences(text: string): string[] {
  return String(text ?? "").normalize("NFKC").split(/(?<=[。！!？?])|\n+/).map((s) => s.trim()).filter((s) => norm(s).length >= 4)
    .filter((s) => !(GREET_RE.test(s) && norm(s).length <= 30));
}

const ACCEPT_RE = /^(?:かしこまりました|承知(?:いたし|致し)?ました|ありがとうございます|有難うございます|ご連絡ありがとう|了解(?:です|いたしました)|左様でございますね|そうなんですね|なるほど|とんでもございません|大丈夫です)/;
const VIEW_RE = /内覧|内見|見学|ご案内(?:させて|いたし|致し|でき|出来|可能)/;
const PROPOSAL_RE = /いかがでしょう|如何でしょう|おすすめ|オススメ|ご提案|お申込み?(?:いただ|頂|いかが|如何|されて|して)|押さえ|抑え/;
const NEXT_RE = /確認(?:させて|いたし|致し|して(?:参|まい)|出来次第|でき次第|が取れ)|お送り(?:させて|いたし|致し|しま)|ご連絡(?:させて|いたし|致し|しま)|お探し(?:させて|いたし|致し|しま)|探させて|お調べ|作成(?:させて|いたし|致し)|手配/;
const FACT_RE = /[0-9]+(?:万円|月|日|万|円|帖|畳|㎡|m2|分|年|時|階|号室|ヶ月|か月)|上旬|中旬|下旬|即入居|月末|月初/;
/** 1文の部分（締め・挨拶は null＝数えない） */
export function partOf(s: string): Part | null {
  if (CLOSE_RE.test(s) && norm(s).length <= 40) return null;
  if (VIEW_RE.test(s)) return "viewing";
  if (NEXT_RE.test(s)) return "next";
  if (PROPOSAL_RE.test(s)) return "proposal";
  if (ACCEPT_RE.test(norm(s)) && norm(s).length <= 30) return "accept";
  if (FACT_RE.test(s)) return "fact";
  return "answer";
}
export function partsOf(text: string): Map<Part, string[]> {
  const m = new Map<Part, string[]>();
  for (const s of sentences(text)) { const p = partOf(s); if (!p) continue; const a = m.get(p) ?? []; a.push(s); m.set(p, a); }
  return m;
}

/** 下書きと送った文の差を部分ごとに（決定論）。同じ部分が両方にあり中身が近い（0.5 以上）時は差にしない */
export function diffParts(draft: string, sent: string): DiffItem[] {
  const D = partsOf(draft), S = partsOf(sent), out: DiffItem[] = [];
  const parts = new Set<Part>([...D.keys(), ...S.keys()]);
  for (const p of parts) {
    const d = (D.get(p) ?? []).join(""), s = (S.get(p) ?? []).join("");
    if (s && !d) {
      // 送った文の部分が下書きの別の部分に中身ごとある（分け方の揺れ）なら差にしない
      if (contain(s, draft) >= 0.6) continue;
      out.push({ part: p, kind: "lost", sentText: s, draftText: "" });
    } else if (d && !s) {
      if (contain(d, sent) >= 0.6) continue;
      out.push({ part: p, kind: "extra", sentText: "", draftText: d });
    } else if (d && s) {
      const c = Math.min(contain(s, d), contain(d, s));
      if (c < 0.5) out.push({ part: p, kind: "changed", sentText: s, draftText: d });
    }
  }
  return out;
}

const NEG_CLAUSE_RE = /足さない|書かない|入れない|しない|せず|不要|控え|急がず|避け|触れない|出さない|言わない|しません/;
/** 方向・文の手（答えたか約束したか・内覧・提案・受け入れ） */
export type Move = { accept: boolean; mode: "answer" | "promise" | "none"; viewing: boolean; proposal: boolean };
export function moveOfText(text: string): Move {
  const P = partsOf(text);
  const promise = (P.get("next") ?? []).some((s) => /確認|お調べ/.test(s));
  const answer = P.has("fact") || P.has("answer");
  return { accept: P.has("accept"), mode: promise ? "promise" : answer ? "answer" : "none", viewing: P.has("viewing"), proposal: P.has("proposal") };
}
/** ブレインの方向（指示の文）の手。方向は「〜を伝える・〜を確認する」の書き方なので語で見る */
export function moveOfDirection(dir: string | null): Move | null {
  const all = String(dir ?? "").normalize("NFKC").trim();
  if (!all) return null;
  // 打ち消しの節（「内覧・申込の一文は足さない」「審査を急がず」）は手に数えない
  const t = all.split(/[。、,]|(?<=[」）])/).filter((c) => !NEG_CLAUSE_RE.test(c)).join("、");
  const promise = /(?:管理会社|オーナー|大家)(?:へ|に)確認|確認(?:する|し|の約束|させて|次第)|問い合わせ/.test(t);
  return {
    accept: /受け止め|お礼|かしこまり|承知|共感/.test(t),
    mode: promise ? "promise" : /答え|伝え|お伝え|回答|説明|案内|ご案内|知らせ/.test(t) ? "answer" : "none",
    viewing: VIEW_RE.test(t) || /内覧|内見/.test(t),
    proposal: /提案|お申込み|申込|押さえ|抑え|勧め|すすめ/.test(t),
  };
}
/** ブレインの読みと送った文の手が合うか（確認の約束にしたか・内覧・提案の3つ。答えと「無し」は方向の書き方で割れるので同じに見る） */
export function moveMatch(brain: Move | null, staff: Move): boolean | null {
  if (!brain) return null;
  return (brain.mode === "promise") === (staff.mode === "promise") && brain.viewing === staff.viewing && brain.proposal === staff.proposal;
}

/** 方向の先頭が往復の型（ブレインは末尾の参考）か */
export function cellFirst(effectiveDir: string | null): boolean {
  const t = String(effectiveDir ?? "");
  return !!t && !/^ブレインの方向/.test(t) && /brain方向性（参考）|ブレインの方向（参考）/.test(t);
}
const FACT_TOKEN_RE = /[0-9]+(?:万円|月|日|万|円|帖|畳|㎡|分|年|時|階|号室|ヶ月|か月)|上旬|中旬|下旬|即入居|月末|月初/g;
/** 送った文の数・日付のうち、知っている文（お客様・直前のスタッフ・番の材料）に無い物 */
export function unknownFacts(sentText: string, known: string): string[] {
  const k = String(known ?? "").normalize("NFKC");
  return [...new Set((String(sentText ?? "").normalize("NFKC").match(FACT_TOKEN_RE) ?? []))].filter((x) => !k.includes(x));
}

/** D の当て方と同じ（line_watch_turns 30日 42番）。スタッフの送った文の全体に当てる */
export const AIX_NOT_REPLY_RE = /(管理会社|代表|オーナー|大家)(様)?(に|へ)?(確認|交渉|問い合わせ|問合せ)|確認(させて頂き|させていただき)ました(ところ|が)/;
const CHECK_RESULT_RE = /確認(?:させて(?:頂|いただ)き|いたし|致し|し)ました(?:が|ところ)|募集(?:に出ていない|終了|しておりません|が終了)|お申込みが入|空いて(?:おります|いない)|空室(?:です|でした)|ご案内(?:出来|でき)ない|交渉(?:させて(?:頂|いただ)き|いたし|致し|し)|許可が(?:おり|下り)|との(?:ご返答|ご回答|事|こと)でした|否決|審査(?:が)?(?:通過|承認|通り)|募集に出て(?:きて)?いない|予定が入って/; // 2026-12-10 夜 目読み: 交渉の結果・管理会社の返答・審査の結果・探した結果・スタッフの予定（人だけが知る）を読み違いに数えていた
type LedgerHit = { id: string; layer: string } | null;
export type LedgerLookup = { ofExit: (exit: string) => LedgerHit; ofDs: (ds: string | null) => LedgerHit };

/** 1つの差の根本の層（順: final → material → override/read/gen → wording） */
export function layerOf(item: DiffItem, t: RootTurn, L: LedgerLookup): Verdict {
  const v = (layer: RootLayer, key: string, why: string, pregen = false): Verdict => ({ ...item, layer, key, pregen, why });
  const txt = item.kind === "extra" ? item.draftText : item.sentText;
  // ⑤ 出口・最終チェック: 出口の控え（exitEdits）に、この部分を消した／足した跡がある
  for (const e of t.exitEdits ?? []) {
    const rem = (e.removed ?? []).join(""), add = (e.added ?? []).join("");
    // 同じ中身の言い直し（物件名を伏せた・語の差し替え）は、その部分の出どころではない
    if (rem && add && contain(add, rem) >= 0.5 && contain(rem, add) >= 0.5) continue;
    if ((item.kind !== "extra" && rem && contain(rem, item.sentText) >= 0.5 && contain(item.sentText, t.draft) < 0.5)
      || (item.kind !== "lost" && add && contain(add, item.draftText) >= 0.5 && contain(item.draftText, t.sent) < 0.35)) {
      const hit = L.ofExit(e.exit);
      return v("final", hit?.id ?? `exit:${e.exit}`, `出口 ${e.exit} が${item.kind === "extra" ? "足した" : "消した"}`);
    }
  }
  if (t.rawGen) {
    if (item.kind !== "extra" && contain(item.sentText, t.rawGen) >= 0.5 && contain(item.sentText, t.draft) < 0.5) return v("final", "final:unknown_exit", "rawGen にはあったのに下書きで消えた（出口の控えに無い）");
    if (item.kind === "extra" && contain(item.draftText, t.rawGen) < 0.35) return v("final", "final:unknown_exit", "rawGen に無いのに下書きで足された");
  }
  // 受け入れの言い方は言い回し（中身の差ではない）
  if (item.part === "accept") return v("wording", "wording:-", "受け入れの言い方");
  // ⓪ 判断（2026-12-11 D と揃えた鍵・竹内さん KB 207387d6）: 管理会社・代表に確認／交渉した結果を返信の欄で送った番＝AIX で送る番（材料の層にしない）
  if ((item.part === "fact" || item.part === "answer") && item.kind !== "extra" && AIX_NOT_REPLY_RE.test(t.sent)) {
    const sub = !t.brainAix ? "brain_reply" : !t.brainPicker ? "no_picker" : "staff_typed";
    return v("judge", `judge:aix_not_reply:${sub}`, "管理会社・代表に確認／交渉した結果を返信の欄で送った（AIX で送る番）");
  }
  // ② 材料: 送った文の数・日付がどこにも無い（スタッフだけが知る事・材料が届いていない）
  if ((item.part === "fact" || item.part === "answer") && item.kind !== "extra" && CHECK_RESULT_RE.test(item.sentText)) return v("material", "material:staff_check_result", "スタッフが確かめた結果（人だけが知る・AIX の番の事もある）");
  if ((item.part === "fact" || item.part === "answer") && item.kind !== "extra") {
    const miss = unknownFacts(item.sentText, `${t.customer}\n${t.knownText}\n${t.brainDir ?? ""}`);
    if (miss.length) return v("material", "material:fact_not_in_material", `送った文の ${miss.slice(0, 3).join("・")} が材料に無い`);
  }
  const bm = moveOfDirection(t.brainDir), sm = moveOfText(t.sent);
  const brainHas = (() => {
    if (!bm) return null;
    if (item.part === "viewing") return bm.viewing;
    if (item.part === "proposal") return bm.proposal;
    if (item.part === "next") return bm.mode === "promise" || /お送り|送付|探す|お探し|連絡/.test(t.brainDir ?? "");
    // 方向が話題に触れているだけ（「1月入居のご希望を受け止め」）では答えたことにしない。答えるか約束するかの手で見る
    if (item.part === "answer" || item.part === "fact") return bm.mode === "answer";
    return null;
  })();
  const brainRule = item.part === "next" || item.part === "proposal" || item.part === "viewing" ? L.ofDs(t.ds) : null;
  const cellKey = t.cell ? `reply-context:${t.cell}` : "reply-context:cell";
  const H4 = t.tcMisses.some((m) => /^H4/.test(m));
  if (item.kind === "extra") {
    // 下書きが書いたがスタッフは書かなかった
    if (brainHas === true) {
      if (item.part === "next" && sm.mode === "answer") return v("read", brainRule ? brainRule.id : "read:promise_vs_answer", "ブレインが確認の約束を決め、スタッフは答えた");
      return brainRule ? v("override", brainRule.id, `ブレインの後ろの決まり ${brainRule.id} の手をスタッフは書かなかった`) : v("read", `read:extra_${item.part}`, "ブレインの方向の手をスタッフは書かなかった");
    }
    if (cellFirst(t.effectiveDir)) return v("override", cellKey, "往復の型が方向の先頭で、ブレインに無い手を書かせた", true);
    if (H4 && item.part === "next") return v("gen", "turn-contract:H4", "本質に無い確認の約束を生成が書いた");
    return v("gen", `gen:extra_${item.part}`, "ブレインの方向に無い手を生成が書いた");
  }
  // lost / changed: スタッフが書いた手が下書きに無い（違う）
  if (brainHas === false || brainHas === null) {
    if (item.part === "answer" && item.kind === "changed") return v("wording", "wording:-", "答えの中身は近い所にある（言い方の差）");
    if (!t.brainDir) return brainRule ? v("override", brainRule.id, `ブレインの後ろの決まり ${brainRule.id} が手を変えた`) : v("read", `read:no_brain_direction:${t.noDirReason || "unknown"}`, `番の控えにブレインの方向が無い（${t.noDirReason || "理由の記録なし"}）`);
    return brainRule ? v("override", brainRule.id, `ブレインの後ろの決まり ${brainRule.id} が手を変えた`) : v("read", `read:missing_${item.part}`, `ブレインの方向に${PART_JA[item.part]}が無い`);
  }
  if (cellFirst(t.effectiveDir)) return v("override", cellKey, "ブレインの方向にある手を、往復の型が先頭で弱めた", true);
  return v("gen", `gen:dropped_${item.part}`, "ブレインの方向にも方向の先頭にもあるのに生成が書かなかった");
}

/** 1つの番を読む（差を部分に分け、部分ごとに層） */
export function readTurn(t: RootTurn, L: LedgerLookup, items?: DiffItem[]): { verdicts: Verdict[]; staff: Move; brain: Move | null; match: boolean | null } {
  const diffs = items ?? diffParts(t.draft, t.sent);
  const staff = moveOfText(t.sent), brain = moveOfDirection(t.brainDir);
  return { verdicts: diffs.map((d) => layerOf(d, t, L)), staff, brain, match: moveMatch(brain, staff) };
}

/** 型の鍵を quality_daily の metric に入れられる形に（英数字と : _ - だけ） */
export function safeKey(k: string): string { return String(k ?? "").replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 80); }

/** 直った型: 直近7日に0件で、それより前に3件以上 */
export function isFixedKey(recent7: number, older: number): boolean { return recent7 === 0 && older >= 3; }
