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
//   2026-12-25 作業員W1（台帳 #1722・統括役「final:unknown_exit（直近30日 18・一番多い）の出口を分ける」）: 次の物差し（opts.ruler="next"・既定は今の物差しのまま）。
//     ① 出口の控えを1文ずつも当てる: 今は消えた文・足された文を全部つないでから比べるので、最終チェックの作り直し（final_check_regen＝下書きを丸ごと書き直す・6文まで）の
//        中の1文は、つないだ文の中で薄まって当たらない（0.5 に届かない）→ 控えのある出口なのに final:unknown_exit に落ちていた。今の物差しで当たらない番だけ 2回目に1文ずつ見る
//        （8字に満たない文は偶然の当たりになるので見ない・消えた文と足された文が同じ中身の組＝言い直しの文は見ない・今の物差しで当たった番の出口は変えない）
//     ② 控えに跡の無い差を rawGen の版の跡で分ける（unknownExitSubOf）: 下書きの元の版＝下書きと一番近い版（2字の組の Dice・同点は後の版）。
//        regen＝元の版が最終チェックの作り直し（最後の版・控えに final_check_regen あり）で、その版で消えた／足された・
//        rewrite＝元の版が書き手の書き直し（flash の確かめ・文の統括の書き直し＝route で draftBody = genR.body・控えに残らない）で、その版で変わった
//          → 出口でなく書き手の差なので層は gen（gen:writer_rewrite・最初に切れたつなぎの ⑦）・
//        after_gen＝元の版のままなのに下書きで変わった（控えの無い後処理: applyLedgerFixToDraft 等）・other_draft＝下書きの半分以上を持つ版が無い（控えと下書きが別の生成）。
//        書き直しを使わなかった番も版は積まれる（consumeGeneration が毎回積む）ので「最後の版＝下書きの元」とは決めない
//        （12/25 15時台に route を読んで直した: 前は最後の版を元とみなし、使わなかった書き直しの版で消えた差を regen と取り違えうる）
//     数が変わるので（鍵の名前・出口へ移る差）既定は今の物差し。夜に今と次を並べて出し（scripts/root-cause-diff.ts）、竹内さんに新旧の数を見せてから --ruler=next にする

export type Part = "accept" | "answer" | "next" | "proposal" | "viewing" | "fact";
export type RootLayer = "judge" | "final" | "material" | "override" | "read" | "gen" | "wording";
/** 2026-12-11 作業員F（D と鍵を揃える・竹内さん KB 207387d6「交渉の結果とかは AIX から送る・管理会社確認したから」）: judge＝返信か AIX かの判断の層
 *  2026-12-24 W2（#1665）: judge には「返信の欄で書く番でない」物も入れる（内覧の待ち合わせ＝AIX の番・申込の後の番＝対象外）。読み違い（read）に数えない */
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
  /** 2026-12-24 W2（#1665）: その番のブレインの判断が無く古い方針（brainStrategyDirection＝last_brain_meta）だけ／前の番と同じ方向の使い回し。
   *  brainDir に古い方針が入っていても「この番の方向が無い」として read:no_brain_direction:<理由> に分ける（読み違い missing_* に混ぜない） */
  brainStale?: boolean;
  /** 2026-12-24 W2（#1665）: 本質の行が無く（turnContract≠brain）お礼の型が方向を丸ごと決めた番＝ブレインの中身が書き手に届かない（「上記以外のアクション…絶対禁止」） */
  brainBlocked?: boolean;
  /** 2026-12-25 W1（#1722）: rawGen の最後の版（作り直し・書き直しの後の素の文。使わなかった書き直しの版のこともある・版が1つなら rawGen と同じ）と版の数 */
  rawGenLast?: string | null;
  rawGenVersions?: number;
  /** 2026-12-25 W1（#1722）: rawGen の全部の版（古い順・使わなかった書き直しの版も入る）。次の物差しで下書きの元の版を選ぶ（無い写しは rawGen と rawGenLast の2つで読む） */
  rawGenAll?: string[];
};
export type DiffItem = { part: Part; kind: "lost" | "extra" | "changed"; sentText: string; draftText: string };
/** 2026-12-25 W1（#1722）: 物差しの版。now＝今の数え（夜の --write の既定）・next＝出口の控えを1文ずつも当て、final:unknown_exit を版の跡で分ける */
export type RootRuler = "now" | "next";
export type LayerOpts = { ruler?: RootRuler };
export const RULER_NEXT_NAME = "2026-12-25-w1-1722";
/** rewrite だけは層が gen に移る（WRITER_REWRITE_KEY）・ほかは final:unknown_exit:<分け> */
export const UNKNOWN_EXIT_SUBS = ["regen", "rewrite", "after_gen", "other_draft"] as const;
export const WRITER_REWRITE_KEY = "gen:writer_rewrite";
export type UnknownExitSub = typeof UNKNOWN_EXIT_SUBS[number];
export type Verdict = DiffItem & { layer: RootLayer; key: string; pregen: boolean; why: string };

const norm = (s: string) => String(s ?? "").normalize("NFKC").replace(/[\s！!？?。、,.・「」『』（）()〜~ー…\u{1F000}-\u{1FFFF}☀-➿]/gu, "");
function bigrams(s: string): Set<string> { const t = norm(s); const o = new Set<string>(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o; }
/** a の2字の組がどれだけ b に入っているか（0〜1） */
export function contain(a: string, b: string): number { const A = bigrams(a); if (!A.size) return 0; const B = bigrams(b); let h = 0; for (const x of A) if (B.has(x)) h++; return h / A.size; }
/** a と b の2字の組の重なり（Dice・0〜1・向きなし）＝下書きの元の版を選ぶ（2026-12-25 W1 #1722） */
export function dice(a: string, b: string): number { const A = bigrams(a), B = bigrams(b); if (!A.size || !B.size) return 0; let h = 0; for (const x of A) if (B.has(x)) h++; return (2 * h) / (A.size + B.size); }

/** 文に分ける（挨拶・名前だけ・締めの決まり文句は落とす） */
const GREET_RE = /お世話になっております|お疲れ様です|こんにちは|こんばんは|おはようございます/;
const CLOSE_RE = /よろしくお願い|宜しくお願い|何卒|お気軽に|ご不明(?:な|点)|全力でサポート|お待ちしております$/;
// 2026-12-24 W2（#1665・読み違いの上位3型 35番を1通ずつ読んだ・うち 10番が物差しの誤り）: 気遣い・名乗り・お時間のお礼・締め・「ご確認ください」の一言は
//   中身の部分に数えない（前は どれにも当たらない文＝「答え」の箱に入り、read:missing_answer に数えていた: 36c2fa56 32d9a3d4 fbac92ba 769dd636 5a9d55bf）。
//   お客様にしてほしい事の中身（フォーマット・ご入力・書類・申込）がある文は数える（下の STEP_REQ_RE＝次の一手）
const COURTESY_RE = /お気をつけて|お越し(?:ください|下さい)|お大事に|失礼(?:致|いた)します|お時間(?:頂|いただ)き(?:まして)?ありがとう|担当させて(?:頂|いただ)きます|と申します|ご連絡(?:頂|いただ)き(?:まして)?ありがとう|ご(?:確認|査収)(?:の程|のほど)?(?:ください|下さい|(?:いただ|頂)けますと幸い|よろしく)/;
const STEP_WORD_RE = /フォーマット|ご入力|ご記入|身分証|書類|お申込|お申し込み|申込/;
// お客様にしてほしい次の一手（フォーマットのご入力・書類のお送り）＝次の一手に数える（333c3951: 前は「答え」）
const STEP_REQ_RE = /(?:フォーマット|ご入力|ご記入|身分証)[^。！!？?]*(?:ください|下さい|幸い|お願い|お送り)/;
export function sentences(text: string): string[] {
  return String(text ?? "").normalize("NFKC").split(/(?<=[。！!？?])|\n+/).map((s) => s.trim()).filter((s) => norm(s).length >= 4)
    .filter((s) => !(GREET_RE.test(s) && norm(s).length <= 30));
}

const ACCEPT_RE = /^(?:かしこまりました|承知(?:いたし|致し)?ました|ありがとうございます|有難うございます|ご連絡ありがとう|了解(?:です|いたしました)|左様でございますね|そうなんですね|なるほど|とんでもございません|大丈夫です)/;
// 2026-12-24 W2（#1665）: 「ご案内もさせて」「お部屋のご案内いかが」も内覧（前は「答え」「提案」に入っていた: 016f686b 1fee2317）
const VIEW_RE = /内覧|内見|見学|ご案内(?:させて|いたし|致し|でき|出来|可能|も(?:させて|いたし|致し|でき|出来)|いかが|如何)/;
// 2026-12-24 W2（#1665）: 「お気に召されましたらお申込させて頂きます」「お申し込みもさせて頂きます」も提案（前は「答え」: 88a521bf 1b4245bd）
const PROPOSAL_RE = /いかがでしょう|如何でしょう|おすすめ|オススメ|ご提案|お申込み?(?:いただ|頂|いかが|如何|されて|して)|お申し?込み?も?させて|押さえ|抑え/;
// 2026-12-24 W2（#1665）: 「オススメできるお部屋もピックアップさせて頂きます」は探す約束＝次の一手（前は「オススメ」で提案に入っていた: 9083d7fd a4b7439c f45da0df d2055468 7604ca91）
const NEXT_RE = /確認(?:させて|いたし|致し|して(?:参|まい)|出来次第|でき次第|が取れ)|お送り(?:させて|いたし|致し|しま)|ご連絡(?:させて|いたし|致し|しま)|お探し(?:させて|いたし|致し|しま)|探させて|お調べ|作成(?:させて|いたし|致し)|手配|ピックアップ(?:させて|いたし|致し|出来次第|でき次第)|探し続け(?:させて|いたし|致し|ます)/;
const FACT_RE = /[0-9]+(?:万円|月|日|万|円|帖|畳|㎡|m2|分|年|時|階|号室|ヶ月|か月)|上旬|中旬|下旬|即入居|月末|月初/;
/** 1文の部分（締め・挨拶は null＝数えない） */
export function partOf(s: string): Part | null {
  if (CLOSE_RE.test(s) && norm(s).length <= 40) return null;
  if (VIEW_RE.test(s)) return "viewing";
  if (NEXT_RE.test(s) || STEP_REQ_RE.test(s)) return "next";
  if (PROPOSAL_RE.test(s)) return "proposal";
  if (ACCEPT_RE.test(norm(s)) && norm(s).length <= 30) return "accept";
  if (FACT_RE.test(s)) return "fact";
  // どの部分にも当たらない文のうち、気遣い・名乗り・お時間のお礼・「ご確認ください」の一言は数えない（中身の語がある文は「答え」のまま）
  if (COURTESY_RE.test(s) && !STEP_WORD_RE.test(s) && norm(s).length <= 40) return null;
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
/** 方向の文の打ち消しの節（「内覧・申込の一文は足さない」「審査を急がず」）を外した残り（手の読みに使う） */
export function directionClauses(dir: string | null): string {
  return String(dir ?? "").normalize("NFKC").trim().split(/[。、,]|(?<=[」）])/).filter((c) => !NEG_CLAUSE_RE.test(c)).join("、");
}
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
  const t = directionClauses(all);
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
// 2026-12-24 W2（#1665）: 割引の限界・「〇〇のみとなります」（探した結果）・「との事です」（管理会社の返答）も人だけが知る（b1673651 a3acbc56 b1182d21）
const CHECK_RESULT_RE = /割引の?限界|限界値|のみとなります|との(?:事|こと)です|確認(?:させて(?:頂|いただ)き|いたし|致し|し)ました(?:が|ところ)|募集(?:に出ていない|終了|しておりません|が終了)|お申込みが入|空いて(?:おります|いない)|空室(?:です|でした)|ご案内(?:出来|でき)ない|交渉(?:させて(?:頂|いただ)き|いたし|致し|し)|許可が(?:おり|下り)|との(?:ご返答|ご回答|事|こと)でした|否決|審査(?:が)?(?:通過|承認|通り)|募集に出て(?:きて)?いない|予定が入って/; // 2026-12-10 夜 目読み: 交渉の結果・管理会社の返答・審査の結果・探した結果・スタッフの予定（人だけが知る）を読み違いに数えていた
// 2026-12-24 W2（#1665）: 内覧の待ち合わせ（現地・エントランス）＝AIX の番（出口 AIX_BOUNDARY_MEETING と同じ線・d08a8167 4e9e9081）
const VIEWING_MEETING_RE = /待ち合わせ|現地エントランス|エントランス前/;
const APPLY_WORD_RE = /お申込|お申し込み|押さえ|抑え/;
// 2026-12-24 W2（#1665・project_post_apply_out_of_scope「申込以降は対象外」）: 重説・契約の書類の番（6106975e 5c245a68 79cc0d5a 0738ff7a）。「契約って形でも」（申込の前）は当てない
export const POST_APPLY_RE = /重説|重要事項説明|契約書類|契約書|契約金|鍵の受け渡し/;
// 次の一手の手の語（方向の文・打ち消しの節を外して見る）。2026-12-24 W2（#1665）: ピックアップ・新着・状況確認を足す（769dd636 88a521bf f6530302 b6b47214）。
//   「連絡」は こちらがご連絡する時だけ（「到着の連絡を受け取り」はお客様の連絡＝7604ca91）・「お部屋探しを応援」は手でない（c8f4ee57）
const NEXT_DIR_RE = /お送り|送付|探す|お探し|ご連絡(?:する|します|させて|いたし|致し|を)|連絡する|ピックアップ|新着|状況確認|確認と/;
// 次の一手の話題（送った文の一手とブレインの方向の一手が同じ話か）。2026-12-24 W2（#1665・a4b7439c: ブレインは見積の一手・スタッフは探し続ける一手＝ブレインに無い）
const NEXT_TOPIC_RE: Array<[string, RegExp]> = [
  ["estimate", /見積/],
  ["search", /ピックアップ|新着|新しく出|出次第|出ましたら|出て次第|お探し|探させて|探し続け|探して|オススメ/],
  ["check", /募集状況|空き|空室|確認|お調べ|問い合わせ/],
  ["docs", /資料|書類|フォーマット|ご入力|ご記入|身分証/],
];
const nextTopicsOf = (text: string) => new Set(NEXT_TOPIC_RE.filter(([, re]) => re.test(text)).map(([k]) => k));
/** 生成の前の方向がブレインの方向を含まず、参考の印も無い＝型がブレインの方向を丸ごと置き換えた */
export function typeReplacedBrain(effectiveDir: string | null, brainDir: string | null): boolean {
  const e = String(effectiveDir ?? ""), b = String(brainDir ?? "").trim();
  return !!e && !!b && !e.includes(b.slice(0, 20)) && !/^ブレインの方向/.test(e) && !/brain方向性（参考）|ブレインの方向（参考）/.test(e);
}
type LedgerHit = { id: string; layer: string } | null;
export type LedgerLookup = { ofExit: (exit: string) => LedgerHit; ofDs: (ds: string | null) => LedgerHit };

/** 1文ずつ当てる時の短い文の下限（字・記号と空白を外した数）。「はい」「承知しました」のような短い文は どの差にも偶然に当たる */
export const EXIT_SENT_MIN = 8;
/** 次の物差し ①: 出口の控えの1文ずつが、この差の中身に当たるか（消えた文＝スタッフが書いた部分・足された文＝下書きの部分）。
 *  同じ中身の言い直し（消えた文と足された文が互いに 0.5 以上・物件名を伏せた等）の文は見ない。今の物差しは出口の丸ごとで言い直しを見るが、
 *  作り直し（final_check_regen）は言い直しの文と新しい文が混ざるので、1文ずつの時は組になる文だけを外す */
export function exitHitBySentence(e: ExitEdit, item: DiffItem, t: Pick<RootTurn, "draft" | "sent">): boolean {
  const removed = e.removed ?? [], added = e.added ?? [];
  const long = (s: string) => norm(s).length >= EXIT_SENT_MIN;
  const restated = (s: string, others: string[]) => others.some((o) => contain(o, s) >= 0.5 && contain(s, o) >= 0.5);
  if (item.kind !== "extra" && contain(item.sentText, t.draft) < 0.5 && removed.some((r) => long(r) && contain(r, item.sentText) >= 0.5 && !restated(r, added))) return true;
  if (item.kind !== "lost" && contain(item.draftText, t.sent) < 0.35 && added.some((a) => long(a) && contain(a, item.draftText) >= 0.5 && !restated(a, removed))) return true;
  return false;
}
/** 次の物差し ②: 出口の控えに跡の無い最終の差を、rawGen の版の跡で分ける（決定論）。
 *  元の版＝下書きと一番近い版（Dice・同点は後の版）。書き直しを使わなかった番も版は積まれるので、最後の版を元と決めない
 *  other_draft: 下書きの半分以上を持つ版が無い（どの版とも 0.5 未満）＝控えと下書きが別の生成で、版の比べが当てにならない
 *  regen: 元の版が最後の版で最終チェックの作り直し（控えに final_check_regen）・消えた差はその版に無い／足された差はその版にある（控えの6文の外・短い文）
 *  rewrite: 元の版が後の版だが作り直しではない＝書き手の書き直し（flash の確かめ・文の統括）の版で変わった（layerOf は gen:writer_rewrite）
 *  after_gen: 元の版のままなのに下書きで変わった＝控えの無い後処理（applyLedgerFixToDraft・出口の控えより後の書き換え・画面の側） */
export function unknownExitSubOf(item: DiffItem, t: Pick<RootTurn, "draft" | "rawGen" | "rawGenLast" | "rawGenVersions" | "rawGenAll"> & { exitEdits?: RootTurn["exitEdits"] }): UnknownExitSub {
  const all = (t.rawGenAll ?? []).map((s) => String(s ?? "")).filter((s) => s.trim());
  const first = String(t.rawGen ?? ""), last = String(t.rawGenLast ?? "");
  // 全部の版が無い写しは rawGen（最初）と rawGenLast（最後・版が2つ以上の時だけ）で読む
  const vs = all.length ? all : [first, ...((t.rawGenVersions ?? 1) >= 2 && last.trim() && last !== first ? [last] : [])].filter((s) => s.trim());
  if (!vs.length) return "after_gen";
  if (Math.max(...vs.map((v) => contain(t.draft, v))) < 0.5) return "other_draft";
  let b = 0, best = -1;
  vs.forEach((v, i) => { const d = dice(t.draft, v); if (d >= best) { best = d; b = i; } });
  const base = vs[b];
  const changedThere = b > 0 && (item.kind === "extra" ? contain(item.draftText, base) >= 0.35 : contain(item.sentText, base) < 0.5);
  if (!changedThere) return "after_gen";
  return b === vs.length - 1 && (t.exitEdits ?? []).some((e) => e.exit === "final_check_regen") ? "regen" : "rewrite";
}

/** 1つの差の根本の層（順: final → material → override/read/gen → wording）。opts.ruler="next" は次の物差し（上の ①②・既定は今の物差し） */
export function layerOf(item: DiffItem, t: RootTurn, L: LedgerLookup, opts: LayerOpts = {}): Verdict {
  const v = (layer: RootLayer, key: string, why: string, pregen = false): Verdict => ({ ...item, layer, key, pregen, why });
  // 2026-12-24 W2（#1665）: 申込の後の番（重説・契約の書類）は対象外＝どの層にも数えない（judge:post_apply）
  if (POST_APPLY_RE.test(`${t.customer}\n${t.sent}`)) return v("judge", "judge:post_apply", "申込の後の番（重説・契約の書類）＝対象外");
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
  const next = opts.ruler === "next";
  // 次の物差し ①: つないだ文で当たらなかった差だけ、出口の控えを1文ずつ見る（今の物差しで当たった出口は変えない）
  if (next) for (const e of t.exitEdits ?? []) {
    if (!exitHitBySentence(e, item, t)) continue;
    const hit = L.ofExit(e.exit);
    return v("final", hit?.id ?? `exit:${e.exit}`, `出口 ${e.exit} が${item.kind === "extra" ? "足した" : "消した"}（控えの1文で当たった）`);
  }
  if (t.rawGen) {
    const unk = (why: string) => {
      if (!next) return v("final", "final:unknown_exit", why);
      const sub = unknownExitSubOf(item, t);
      // rewrite は出口でなく書き手の書き直しの版で変わった差＝層は gen（書き手・最初に切れたつなぎの ⑦）
      return sub === "rewrite" ? v("gen", WRITER_REWRITE_KEY, `${why}・書き手の書き直しの版で変わった（控えに残らない書き直し）`) : v("final", `final:unknown_exit:${sub}`, why);
    };
    if (item.kind !== "extra" && contain(item.sentText, t.rawGen) >= 0.5 && contain(item.sentText, t.draft) < 0.5) return unk("rawGen にはあったのに下書きで消えた（出口の控えに無い）");
    if (item.kind === "extra" && contain(item.draftText, t.rawGen) < 0.35) return unk("rawGen に無いのに下書きで足された");
  }
  // 受け入れの言い方は言い回し（中身の差ではない）
  if (item.part === "accept") return v("wording", "wording:-", "受け入れの言い方");
  // ⓪ 判断（2026-12-11 D と揃えた鍵・竹内さん KB 207387d6）: 管理会社・代表に確認／交渉した結果を返信の欄で送った番＝AIX で送る番（材料の層にしない）
  if ((item.part === "fact" || item.part === "answer") && item.kind !== "extra" && AIX_NOT_REPLY_RE.test(t.sent)) {
    const sub = !t.brainAix ? "brain_reply" : !t.brainPicker ? "no_picker" : "staff_typed";
    return v("judge", `judge:aix_not_reply:${sub}`, "管理会社・代表に確認／交渉した結果を返信の欄で送った（AIX で送る番）");
  }
  // 待ち合わせの語が同じ送った文の別の文（締めの「何卒」の文）にある時は、時刻・住所の文も待ち合わせの一部（4e9e9081）
  if ((item.part === "fact" || item.part === "answer") && item.kind !== "extra"
    && (VIEWING_MEETING_RE.test(item.sentText) || (VIEWING_MEETING_RE.test(t.sent) && /[0-9]{1,2}:[0-9]{2}|[0-9]{1,2}時|住所/.test(item.sentText)))) return v("judge", "judge:aix_not_reply:viewing_meeting", "内覧の待ち合わせ（日時・場所）を返信の欄で送った（AIX の番）");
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
    if (item.part === "next") {
      const dc = directionClauses(t.brainDir);
      if (!(bm.mode === "promise" || NEXT_DIR_RE.test(dc))) return false;
      // 送った文の一手の話題が分かる時は、ブレインの方向にも同じ話題がある時だけ「ある」（話題が分からない時は前の通り）
      const st = nextTopicsOf(item.sentText);
      if (!st.size) return true;
      const bt = nextTopicsOf(dc);
      return [...st].some((k) => bt.has(k));
    }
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
    // 2026-12-24 W2（#1665・025747e6）: 申込の一言が両方にある（物件名の有無だけ違う）＝言い方の差
    if (item.part === "proposal" && item.kind === "changed" && APPLY_WORD_RE.test(item.sentText) && APPLY_WORD_RE.test(item.draftText)) return v("wording", "wording:-", "申込の一言は両方にある（言い方の差）");
    if (!t.brainDir) return brainRule ? v("override", brainRule.id, `ブレインの後ろの決まり ${brainRule.id} が手を変えた`) : v("read", `read:no_brain_direction:${t.noDirReason || "unknown"}`, `番の控えにブレインの方向が無い（${t.noDirReason || "理由の記録なし"}）`);
    // 2026-12-24 W2（#1665）: その番の判断が無く古い方針だけ・前の番の方向の使い回し（b163a36e f548b8ca 758091e4 61c0a4b2）＝この番の方向が無い側に分ける
    if (t.brainStale) return brainRule ? v("override", brainRule.id, `ブレインの後ろの決まり ${brainRule.id} が手を変えた`) : v("read", "read:no_brain_direction:stale", "この番のブレインの判断が無い（古い方針・前の番の方向の使い回し）");
    return brainRule ? v("override", brainRule.id, `ブレインの後ろの決まり ${brainRule.id} が手を変えた`) : v("read", `read:missing_${item.part}`, `ブレインの方向に${PART_JA[item.part]}が無い`);
  }
  // 2026-12-24 W2（#1665・333c3951）: 本質の行が無くお礼の型が方向を丸ごと決めた番は、ブレインの手が書き手に届かない＝型の上書き（③）
  if (t.brainBlocked && typeReplacedBrain(t.effectiveDir, t.brainDir)) return v("override", t.cell ? `reply-context:${t.cell}:replaced` : "reply-context:gratitude:replaced", "お礼の型がブレインの方向を丸ごと置き換えた（本質の行なし＝ブレインの手が書き手に届かない）", true);
  if (cellFirst(t.effectiveDir)) return v("override", cellKey, "ブレインの方向にある手を、往復の型が先頭で弱めた", true);
  return v("gen", `gen:dropped_${item.part}`, "ブレインの方向にも方向の先頭にもあるのに生成が書かなかった");
}

/** 1つの番を読む（差を部分に分け、部分ごとに層） */
export function readTurn(t: RootTurn, L: LedgerLookup, items?: DiffItem[], opts: LayerOpts = {}): { verdicts: Verdict[]; staff: Move; brain: Move | null; match: boolean | null } {
  const diffs = items ?? diffParts(t.draft, t.sent);
  const staff = moveOfText(t.sent), brain = moveOfDirection(t.brainDir);
  return { verdicts: diffs.map((d) => layerOf(d, t, L, opts)), staff, brain, match: moveMatch(brain, staff) };
}

/** 型の鍵を quality_daily の metric に入れられる形に（英数字と : _ - だけ） */
export function safeKey(k: string): string { return String(k ?? "").replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 80); }

/** 直った型: 直近7日に0件で、それより前に3件以上 */
export function isFixedKey(recent7: number, older: number): boolean { return recent7 === 0 && older >= 3; }
