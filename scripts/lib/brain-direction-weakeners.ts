// scripts/lib/brain-direction-weakeners.ts — ブレインの方向にある「手」（内覧・提案・答え・受け入れ・確認の約束…）を、生成の前と後で消す・弱める決まりの台帳＋判定（純関数・DB なし・LLM なし）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 17:13「このようにぶつかっておかしくなっている文がほかにも大量にある可能性高い 調べこんで改善する」・KB 5c6adef9）:
//   元の事例 はたけ 54f412ce（送った例 2894d969・12/10 17:08）: ブレインの方向「1月入居を受け止め→…内覧の段取りをご案内」。
//   往復の型 CR_ANY（after_wait）が方向の先頭に立ち「次の一手を1つだけ・60〜130字」と縛り、ブレインの方向は末尾の「brain方向性（参考）」に下がった
//   （reply-context.ts buildPairDirection・generate-reply/route.ts の effectiveReplyDirection）。生成の素の文から内覧の誘いが消え、スタッフは内覧の誘いを送った。
//   F の台帳 scripts/lib/brain-override-ledger.ts（53行・枝 f-override-ledger d8283afcf）と重ねない:
//     F の P02（方向の型が先・1行）をここで型ごとに割る（W01〜W17）。F に無い「方向を弱める組み立て・字数・1つだけ・語の決まり」（W18〜W32）を足す。
//     本文の出口（F の X01〜X11）と最終チェック（F01〜F04）は F の行のまま（数えでは F の id で出して突き合わせる）。
//   safety＝安全の禁止（日時を出さない・個人情報・事実の誤り）。明朝の「材料に下げる」案から外す。
//   行番号は 12/10 の main（11926f88b）。

export type WLayer = "dir_select" | "prompt_frame" | "prompt_rule" | "manual";
export type WRow = {
  id: string; layer: WLayer; name: string; where: string;
  /** 何を縛るか */
  binds: string;
  /** ブレインの方向とぶつかる形 */
  clash: string;
  /** F の台帳のどの行を割る／足すか（"new"＝F に無い） */
  f: string;
  /** 数えの当て方: dir＝effectiveReplyDirection の頭の印／pair＝往復の型の ruleId／trunc＝方向の160字切り／len＝字数／one＝1つだけ／prompt＝プロンプトの決まり（番ごとには当てられない・語で近似）／none */
  trace: "dir" | "pair" | "trunc" | "len" | "one" | "prompt" | "none";
  /** effectiveReplyDirection の頭に当てる印 */
  sig?: RegExp;
  safety?: true;
  sw?: string;
};

export const WEAKENERS: readonly WRow[] = [
  // ── 方向の選び（generate-reply/route.ts:5149-5214 の早い者勝ち・ブレインの方向は16番目＝F の P02 を割る）──
  { id: "W01", layer: "dir_select", name: "checkAnsweredFollowUp（確認結果を AIX で送った後の続きの1通）", where: "generate-reply/route.ts:5151", binds: "次の一手を1文だけ・20〜80字・（募集なしは）内覧・申込に誘わない", clash: "ブレインの内覧・提案・答えの手が1文の枠と「誘わない」で消える", f: "P02", trace: "dir", sig: /^確認結果(?:（募集に出ていない）)?は直前の AIX で送り済み/ },
  { id: "W02", layer: "dir_select", name: "conditionDirection（条件提示の固定の3〜4行）", where: "generate-reply/route.ts:5135-5148,5154", binds: "1行目かしこまりました・2行目の条件の復唱・3行目の宣言・100〜180字の骨格", clash: "同じ発言の質問への答え・ブレインの別の手（内覧・確認）が骨格に入らない", f: "P02", trace: "dir", sig: /^条件提示（エリア=/ },
  { id: "W03", layer: "dir_select", name: "内覧キャンセルの型", where: "generate-reply/route.ts:5155", binds: "別日を軽く開放する1文のみ・50〜100字・物件追加禁止", clash: "ブレインの次の提案（別の物件・条件の聞き直し）が消える", f: "P02", trace: "dir", sig: /^内覧キャンセルの受け止め/ },
  { id: "W04", layer: "dir_select", name: "顧客自身の断り・キャンセルの型", where: "generate-reply/route.ts:5156", binds: "扉の1文＋締めの固定3行・50〜110字", clash: "ブレインが引き続き探す・別の手を決めた番でも扉だけになる", f: "P02", trace: "dir", sig: /^顧客自身の断り/ },
  { id: "W05", layer: "dir_select", name: "否決・募集終了報告への了承の型", where: "generate-reply/route.ts:5157", binds: "開口語はい・サポート継続宣言の固定・50〜110字", clash: "ブレインの次の提案（代わりの物件・条件の相談）が消える", f: "P02", trace: "dir", sig: /^否決・募集終了報告/ },
  { id: "W06", layer: "dir_select", name: "現住居の退去時期の報告の型（G10）", where: "generate-reply/route.ts:5159", binds: "退去時期の復唱＋逆算の入居時期の確認1文", clash: "ブレインの答え・内覧の手が入らない", f: "P02", trace: "dir", sig: /^入居時期情報（お客様ご自身の現住居/ },
  { id: "W07", layer: "dir_select", name: "AIX の方向（費用・電話・保証会社）がブレインより先", where: "generate-reply/route.ts:5166-5169", binds: "AIX_ACTION_REPLY_DIRECTION の固定の方向・WE DO 例・禁止", clash: "ブレインの答え（費用の目安・可否）が AIX の固定文に置き換わる", f: "P02", trace: "dir", sig: /。WE DO例:「/ },
  { id: "W08", layer: "dir_select", name: "往復の型 override_wait（懸念・持込予告・質問・条件変更）", where: "generate-reply/route.ts:5171・reply-context.ts:2405-2420", binds: "型の方向・必須要素・禁止・字数（ブレインの方向は末尾の（参考））", clash: "ブレインの方向が（参考）に下がり、型の禁止（内覧誘導・申込誘導・別物件提案）が勝つ", f: "P02", trace: "pair" },
  { id: "W09", layer: "dir_select", name: "一時離脱の型", where: "generate-reply/route.ts:5172", binds: "30〜60字・はい😊！！一択・何も宣言しない", clash: "ブレインの答え・約束が全部消える", f: "P02", trace: "dir", sig: /^顧客が今は確認できない/ },
  { id: "W10", layer: "dir_select", name: "検討中の型（consideringDirectionFor）", where: "generate-reply/route.ts:5173-5179", binds: "70〜130字・ごゆっくり＋扉の1文", clash: "ブレインの内覧の誘い・答えが扉の1文に縮む", f: "P02", trace: "dir", sig: /^検討中/ },
  { id: "W11", layer: "dir_select", name: "強推し直後の型", where: "generate-reply/route.ts:5180", binds: "はい😊！！一択・感謝1行＋先ほどのお部屋", clash: "ブレインの別の手が消える", f: "P02", trace: "dir", sig: /^強推し直後/ },
  { id: "W12", layer: "dir_select", name: "感謝返しの型（gratitudeActionHint）", where: "generate-reply/route.ts:5181", binds: "次のアクション文を1つだけ（決定論で選ぶ）・40〜130字", clash: "ブレインの手と違う1つが選ばれる・2つ目の手（内覧＋確認）が消える", f: "P02", trace: "dir", sig: /^感謝を1行で受け取り/ },
  { id: "W13", layer: "dir_select", name: "不安対応の型", where: "generate-reply/route.ts:5183", binds: "安心材料を1つだけ・100〜150字", clash: "ブレインの答え・提案の2つ目が消える", f: "P02", trace: "dir", sig: /^不安対応/ },
  { id: "W14", layer: "dir_select", name: "往復の型 after_wait（内覧受諾・検討中・回答受領・了承・確認結果の後 CR_ANY など）", where: "generate-reply/route.ts:5185・reply-context.ts:2418", binds: "型の方向・必須要素・禁止・字数・（CR_ANY 等）次の一手を1つだけ。ブレインの方向は末尾の「brain方向性（参考）」", clash: "はたけ 54f412ce: 1月入居の受け止め＋内覧の段取り→「1つだけ」で確認の約束だけになり内覧が消えた", f: "P02", trace: "pair" },
  { id: "W15", layer: "dir_select", name: "AIX の行動の方向（effectiveAction）がブレインの方向より先", where: "generate-reply/route.ts:5187-5190", binds: "aixReplyDirectionFor の固定の方向・WE DO・禁止", clash: "ブレインの返信の方向（答え・受け入れ）が AIX の決まり文に置き換わる", f: "P02", trace: "dir", sig: /。WE DO例:「/ },
  { id: "W16", layer: "dir_select", name: "前の発言の方針（last_brain_meta）", where: "generate-reply/route.ts:5196-5211", binds: "前のブレインの方向＋注記", clash: "今の番の手でなく前の番の手を書く（鮮度）", f: "P01", trace: "dir", sig: /※(?:この方針は前のお客様の発言|直近の分析結果に基づく会話全体の方針)/ },
  { id: "W17", layer: "dir_select", name: "STATE_FALLBACK_DIRECTION（状態の既定の方向）", where: "generate-reply/route.ts:5213", binds: "状態ごとの固定文", clash: "ブレインの方向が古い・無い番の既定（手を持たない）", f: "P02", trace: "dir" },
  // ── 方向を弱める組み立て（プロンプトの中）── F に無い ─────────────────────
  { id: "W18", layer: "prompt_frame", name: "ブレインの方向の160字切り（brainDirTop.slice(0,160)）", where: "generate-reply/route.ts:5833", binds: "方向の行を160字で切る", clash: "方向の後半に書かれた手（内覧の段取り・最後の提案）がプロンプトに届かない", f: "new", trace: "trunc" },
  { id: "W19", layer: "prompt_frame", name: "buildBrainSpecificNote（型とぶつかれば型を優先・120字切り・提案しない場面では出さない）", where: "brain-specific-note.ts:71-89", binds: "「型とぶつかる場合は型を優先し、この中身は書かない」・120字", clash: "ブレインの中身がぶつかった時に必ず負ける・後半が切れる", f: "new", trace: "prompt", sw: "BRAIN_SPECIFIC(on)" },
  { id: "W20", layer: "prompt_frame", name: "【🔁 往復文脈 — 最上位】の役割・必須要素（欠けたら不合格）・禁止", where: "reply-context.ts:2423-2470", binds: "型の役割を最上位に置く・必須要素を『欠けたら不合格』", clash: "ブレインの方向より上の位置で型の役割・禁止が語られる", f: "new", trace: "pair" },
  { id: "W21", layer: "prompt_frame", name: "replyDirectionWithNoViewing（見てみたい等＝内覧の依頼ではない一文を方向に足す）", where: "reply-direction-keep.ts:40-46", binds: "方向の文に「内覧・申込・押さえる一文を書かない」を足す", clash: "ブレインが内覧に誘う番でも止めの一文が勝つ（TSUNAGI_* が off の時）", f: "new", trace: "prompt", sw: "REPLY_DIRECTION_NO_VIEWING" },
  { id: "W22", layer: "prompt_frame", name: "🎯 返信の方向性「返信全体をこの1点に収束させる」（tcBrain でない番）", where: "generate-reply/route.ts:5850-5852", binds: "型の方向に収束・関係ない話題を足さない", clash: "本質が無い番はブレインの方向が（参考）のまま・2つ目の手が『関係ない話題』扱い", f: "new", trace: "prompt" },
  // ── 型の中の縛り（字数・1つだけ・語）── F に無い ───────────────────────
  { id: "W23", layer: "prompt_rule", name: "往復の型の字数（PairRule.length 例 60〜130字）", where: "reply-context.ts:1473- の各セル length", binds: "字数の上限", clash: "ブレインの手を2つ書くと字数を超える→1つ落とす（スタッフは上限を超えて両方送る）", f: "new", trace: "len" },
  { id: "W24", layer: "prompt_rule", name: "「次の一手を1つだけ」（CR_ANY・PS_POSITIVE・ANY_POSITIVE・感謝返し・確認後の続き・不安対応）", where: "reply-context.ts CR_ANY/PS_POSITIVE/ANY_POSITIVE・route.ts:5151,5181,5183", binds: "手は1つだけ", clash: "ブレインの方向が手を2つ（確認＋内覧）持つ番で片方が消える（54f412ce）", f: "new", trace: "one" },
  { id: "W25", layer: "prompt_rule", name: "往復の型の禁止（mustNot: 内覧誘導・申込誘導・別物件提案・希少性）", where: "reply-context.ts PS_CONCERN/PS_THINKING/VI_THINKING/ES_*/AD_ANY/SW_ANY 等", binds: "その場面で言ってはいけない手", clash: "ブレインが内覧・申込を決めた番でも型の禁止が勝つ", f: "new", trace: "pair" },
  { id: "W26", layer: "prompt_rule", name: "感嘆符・絵文字の数（！！3回以内・絵文字1〜2個）", where: "line-reply-prompts.ts:44-45,322,1363", binds: "記号の数", clash: "手の数が多い番で文を減らす圧（弱い・近似）", f: "new", trace: "prompt" },
  { id: "W27", layer: "prompt_rule", name: "AIX との役割分担・最上位（確認宣言・内覧の日時は AIX 専用）", where: "line-reply-prompts.ts:1301-1320", binds: "返信で書けない手", clash: "ブレインが返信で確認の約束・内覧の誘いを決めた番でも返信から消える（日時を出さない所は安全）", f: "new", trace: "prompt", safety: true },
  { id: "W28", layer: "prompt_rule", name: "PHASE_GUIDE の絶対禁止（確認宣言・追加ヒアリング・空室確認の語）", where: "line-reply-prompts.ts:625,636,697,818,843,860", binds: "場面ごとの禁止の文", clash: "ブレインが確認の約束・聞き返しを決めた番でも絶対禁止が勝つ", f: "new", trace: "prompt" },
  { id: "W29", layer: "prompt_rule", name: "「実例にない対応パターンは作らない」", where: "line-reply-prompts.ts:1380", binds: "手本に無い形の禁止", clash: "ブレインの新しい手（実例の少ない組み合わせ）を書かない", f: "new", trace: "prompt" },
  { id: "W30", layer: "prompt_rule", name: "内覧の日時を聞く形・裸の誘い（VIEWING_DATE_ASK_RE・isBareViewingOffer）", where: "reply-context.ts:1170-1185", binds: "日時を出さない・条件節の無い誘いの禁止", clash: "（安全）日時は AIX 専用。誘いそのものは [Y] 型で書ける", f: "new", trace: "prompt", safety: true },
  // ── 画面で押す書き換え ── F に無い ─────────────────────────────────────
  { id: "W31", layer: "manual", name: "enhance-reply（✨ 書き直し）にブレインの方向を渡していない", where: "app/api/enhance-reply/route.ts（page.tsx:4693）", binds: "手本と文体だけで書き直す", clash: "スタッフが押すとブレインの手（内覧・約束）が書き直しで消えうる", f: "new", trace: "none" },
  { id: "W32", layer: "manual", name: "polish-draft（整える・±20%）", where: "app/api/polish-draft/route.ts:113-119", binds: "事実を変えない・字数±20%", clash: "（弱い）長さの縛りで足りない手を足せない", f: "new", trace: "none" },
];

// ─── 手（ブレインの方向にある手）の見分け（語の網・NFKC）───────────────────
export type Hand = "viewing" | "estimate" | "pickup" | "check" | "apply" | "phone" | "accept";
const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/[\s　]+/g, "");
/** 方向の中の手（指示の語）: 方向の文は「〜する」「〜へ進める」の形なので語の有無で見る */
const DIR_HAND: Record<Exclude<Hand, "accept">, RegExp> = {
  viewing: /内覧|内見|ご案内(?:する|の段取り|に進|へ)|見学/,
  estimate: /見積/,
  pickup: /ピックアップ|探し|探す|お探し|新着/,
  check: /確認(?:し|する|の約束|して|を約束)|問い合わせ/,
  apply: /申込|申し込み|お申込/,
  phone: /電話/,
};
/** 文（下書き・送った文）の中の手 */
const TEXT_HAND: Record<Exclude<Hand, "accept">, RegExp> = {
  viewing: /内覧|内見|ご案内させて|ご案内いたし|ご案内致し|見学|ご覧頂/,
  estimate: /見積/,
  pickup: /ピックアップ|お探し|探させて|お送りさせて頂きます|新着/,
  check: /確認させて|確認いたし|確認致し|確認出来次第|確認でき次第|問い合わせ/,
  apply: /申込|申し込み/,
  phone: /電話/,
};
/** 方向の「〇〇を受け止め／受け入れ」の〇〇（受け入れ方の手） */
export function acceptObjects(direction: string | null | undefined): string[] {
  const d = N(direction);
  const out: string[] = [];
  for (const m of d.matchAll(/([^、。「」（）]{2,14}?)(?:のご希望|のご要望|の希望)?を(?:受け止め|受け入れ|尊重)/g)) {
    const k = m[1].replace(/^(?:お客様の|お客様が|顧客の)/, "").replace(/のご希望$|のご要望$/, "");
    const core = k.match(/[0-9０-９]{1,2}月|[一-龥ァ-ヶー]{2,}/g)?.[0];
    if (core && core.length >= 2) out.push(core);
  }
  return [...new Set(out)];
}
export function dirHands(direction: string | null | undefined): Hand[] {
  const d = N(direction);
  const hs = (Object.keys(DIR_HAND) as Array<keyof typeof DIR_HAND>).filter((h) => DIR_HAND[h].test(d)) as Hand[];
  if (acceptObjects(direction).length) hs.push("accept");
  return hs;
}
export function textHas(h: Hand, text: string | null | undefined, direction?: string | null): boolean {
  const t = N(text);
  if (h === "accept") { const objs = acceptObjects(direction); return objs.length > 0 && objs.some((o) => t.includes(N(o).replace(/ご/g, "")) || t.includes(N(o))); }
  return TEXT_HAND[h].test(t);
}
/** 方向にある手のうち、下書きに無く、送った文にある物（＝消えた手） */
export function lostHands(direction: string | null | undefined, draft: string, sent: string): Hand[] {
  return dirHands(direction).filter((h) => !textHas(h, draft, direction) && textHas(h, sent, direction));
}
/** 方向の中で手の語が最初に出る位置（160字切りに当たるか） */
export function handPosInDirection(h: Hand, direction: string | null | undefined): number {
  const d = String(direction ?? "");
  if (h === "accept") return d.search(/受け止め|受け入れ|尊重/);
  const re = DIR_HAND[h]; const m = re.exec(d.normalize("NFKC"));
  return m ? m.index : -1;
}

// ─── その番でどの決まりが方向を決めたか（snapshot から）────────────────────
export type Snap = { effectiveReplyDirection?: string | null; brainReplyDirection?: string | null; turnPair?: { ruleId?: string | null; precedence?: string | null } | null };
/** 方向の勝ち手: "brain"（ブレインの方向がそのまま）／W の id（＋往復の型は ruleId） */
export function directionWinner(s: Snap): { id: string; rule: string | null } {
  const eff = String(s.effectiveReplyDirection ?? "");
  const brain = String(s.brainReplyDirection ?? "");
  const rule = s.turnPair?.ruleId ?? null;
  if (!eff) return { id: "none", rule };
  if (brain && N(eff).startsWith(N(brain).slice(0, 24))) return { id: "brain", rule };
  if (/brain方向性（参考）/.test(eff) || /必須要素:.*禁止:/.test(eff)) return { id: s.turnPair?.precedence === "override_wait" ? "W08" : "W14", rule };
  for (const w of WEAKENERS) if (w.trace === "dir" && w.sig && w.sig.test(eff)) return { id: w.id, rule };
  return { id: "W17", rule };
}
/** 字数の上限（"60〜130字"→130・"直前スタッフが締め済みなら20〜60字…"→最後の数） */
export function lengthMax(length: string | null | undefined): number | null {
  const ns = [...String(length ?? "").matchAll(/〜\s*([0-9]{2,3})\s*字/g)].map((m) => Number(m[1]));
  return ns.length ? Math.max(...ns) : null;
}
export const ONE_ONLY_RE = /1つだけ|一つだけ|1文だけ|1つのみ|1文のみ/;

// ─── 台帳の足し・状態（audit-brain-direction-loss と self-improve の brain-loss-block が使う・純関数）──────────
export const LEDGER_MIN = 5;
export const LEDGER_TITLE_HEAD = "材料に下げる: ";
/** 台帳に足す候補（件数の線以上・brain/none は除く・直った型は除く） */
export function ledgerCandidates(groups: ReadonlyArray<{ key: string; n: number; examples: string }>, min = LEDGER_MIN, fixed: ReadonlySet<string> = new Set()): Array<{ key: string; n: number; examples: string; title: string; next: string }> {
  return groups.filter((g) => g.n >= min && !/^(?:brain|none)(?::|$)/.test(g.key) && !fixed.has(g.key)).map((g) => {
    const w = WEAKENERS.find((x) => x.id === g.key.split(":")[0]);
    return { ...g, title: `${LEDGER_TITLE_HEAD}${g.key}${w ? `（${w.name.slice(0, 40)}）` : ""}`,
      next: `ブレインの方向の手を消す型（30日 ${g.n}件・例 ${g.examples}）。${w?.safety ? "安全の禁止を含む＝安全の部分は残す。" : ""}型を材料に下げる直し（既定 off）→夜の試験→悪化0で段上げ` };
  });
}
/** 題の頭「材料に下げる: <鍵>」から鍵を取る */
export const keyOfLedgerTitle = (t: string) => (t.startsWith(LEDGER_TITLE_HEAD) ? t.slice(LEDGER_TITLE_HEAD.length).replace(/（.*$/, "").trim() : null);
/** 台帳の段 → 状態（self-improve と同じ言い方） */
export function stateOfStage(stage: string | null | undefined): "未登録" | "材料に下げる案あり" | "試験待ち" | "段上げ済み" | "やめた" {
  if (!stage) return "未登録";
  if (stage === "on" || stage === "done") return "段上げ済み";
  if (stage === "built_off" || stage === "testing" || stage === "passed") return "試験待ち";
  if (stage === "dropped") return "やめた";
  return "材料に下げる案あり";
}

// ─── 遡りの印・書き手の分け（純関数）────────────────────────────────────────
// 2026-12-25 作業員W1（台帳 #1719）: 台本（scripts/audit-brain-direction-loss.ts）の中にあった型と印の足しをここへ移した（台本は読み込むと main が走る＝試験から読めない）
/** 消えた手の1件（台本の lossOfRow の出力） */
export type LossItem = { exId: string; conv: string; at: string; hand: Hand; stage: "gen" | "exit" | "unknown"; keys: string[]; winner: string; rule: string | null; exit: string | null };
export const ex3 = (xs: ReadonlyArray<LossItem>) => [...new Map(xs.map((x) => [x.conv, x])).values()].slice(0, 3).map((x) => `${x.conv}/${x.exId}`).join("・");
export type Cursor = { oldest: string; newest: string; done: boolean; windows: number; totals: Record<string, number>; examples: Record<string, string> };
/** 読んだ窓の数を印に足す（totals は足し算・examples は無い鍵だけ埋める） */
export function addToCursor(c: Cursor, groups: ReadonlyArray<[string, ReadonlyArray<LossItem>]>, win: { oldest?: string; newest?: string; done?: boolean }): Cursor {
  const totals = { ...c.totals }; const examples = { ...c.examples };
  for (const [k, xs] of groups) { totals[k] = (totals[k] ?? 0) + xs.length; if (!examples[k] && xs.length) examples[k] = ex3(xs); }
  return { oldest: win.oldest ?? c.oldest, newest: win.newest ?? c.newest, done: win.done ?? c.done, windows: c.windows + 1, totals, examples };
}
/** 遡りの印の次: 読み切れなかった窓（failed）は印を動かさない（前へ＝newest・後ろへ＝oldest と done）。
 *  12/10 の形は窓の読みが途中で落ちても読めた所までを足して印を進め、後ろの窓が1頁目で落ちると「方向あり 0＝ここで終わり」で done になり、遡りが二度と進まなかった */
export function nextCursorOf(prev: Cursor, fwd: { groups: ReadonlyArray<[string, ReadonlyArray<LossItem>]>; failed: boolean }, back: { groups: ReadonlyArray<[string, ReadonlyArray<LossItem>]>; failed: boolean; withDir: number; olderIso: string } | null, nowIso: string): Cursor {
  let c = fwd.failed ? prev : addToCursor(prev, fwd.groups, { newest: nowIso });
  if (back && !prev.done && !back.failed) c = addToCursor(c, back.groups, { oldest: back.olderIso, done: back.withDir === 0 });
  return c;
}
/** 書き手ごとの数（竹内さん本人の番＝お手本・KB 76c249e0）: 方向のある送った例（seen）・消えた手（hands）・手が消えた送った例（turns）・うち生成で消えた例（genTurns）。書き手の分からない例は unknown に数える */
export type WriterLoss = { seen: number; hands: number; turns: number; genTurns: number };
export function writerSplitOf(dirRows: ReadonlyArray<{ exId: string }>, items: ReadonlyArray<LossItem>, writerOf: ReadonlyMap<string, "takeuchi" | "employee">): { takeuchi: WriterLoss; employee: WriterLoss; unknown: number } {
  const z = (): WriterLoss => ({ seen: 0, hands: 0, turns: 0, genTurns: 0 });
  const out = { takeuchi: z(), employee: z(), unknown: 0 };
  for (const r of dirRows) { const w = writerOf.get(r.exId); if (w) out[w].seen++; else out.unknown++; }
  const byEx = new Map<string, LossItem[]>();
  for (const x of items) byEx.set(x.exId, [...(byEx.get(x.exId) ?? []), x]);
  for (const [ex, xs] of byEx) {
    const w = writerOf.get(ex); if (!w) continue;
    out[w].hands += xs.length; out[w].turns++;
    if (xs.some((x) => x.stage === "gen")) out[w].genTurns++;
  }
  return out;
}

