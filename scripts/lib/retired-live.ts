// scripts/lib/retired-live.ts — 「退役」と読まれているのに、コードが今も読み既定 off・本番も off のスイッチを数えて分ける（純関数・DB なし・LLM なし）
// 2027-01-02 作業員W1（統括役の頼み「env だけで読み、段の名簿に無いので全部 on の晩に入らないスイッチを数える」・#2266 の続き・KB 9e0ef8e5）:
//   #2266 で「SIP_JUDGE は env だけで名簿の外＝全部 on の晩に入らない」と書いたのは半分誤り。全部 on の組（realmiss-candidates.groupEnv）は env で
//   NAME=on にするので、env だけで読む名前も組に入る（01/01 の組: built_off の env だけの 6本のうち 4本は入った・外れた2本は凍結と AIX の文の先が訳）。
//   外れた本当の訳: スイッチの一生（scripts/switch-life.ts）は名前ごとに id の一番大きい台帳の行だけを見る。その行が閉じた（dropped）別件の行だと、
//   コードが今も読み本番も off なのに「退役」と読み、全部 on の組にも「台帳 on・本番 off」の点検（ledger-on-prod）にも入らない（SIP_JUDGE は #648）。
//   さらに、退役の親を前提にする子（exam-env-check.SWITCH_PREREQ）が組に入ると、組は子だけを on にする＝親は off のまま＝子は効かない。
//   ここは数えて分けるだけ（一生の状態・組の決め方・既定は変えない）。直す道は型ごとに retiredLiveFix が返す（決めるのは持ち主と統括役）。
export type RetiredLiveLife = { sw: string; state: string; code: string | null; prod: string | null; staged: string | null; ledger: { id: number; stage: string } | null };
export type OpenRow = { id: number; stage: string; switch_name: string | null; title: string | null; next_step: string | null };
export type Prereq = Readonly<Record<string, { needs: Readonly<Record<string, string>> }>>;
/** 型（上から先に当てる）: 組の子が効かない＞開いた行の題に名前＞開いた行の次の手にだけ名前＞閉じた行だけ */
export type RetiredLiveKind = "組の子が効かない" | "開いた行の題に名前" | "次の手にだけ名前" | "閉じた行だけ";
export const RETIRED_LIVE_KINDS: readonly RetiredLiveKind[] = ["組の子が効かない", "開いた行の題に名前", "次の手にだけ名前", "閉じた行だけ"];
/** 題に名前が出た開いた行の種類: 部品の行（switch_name が空で題に出るスイッチの名前が2つまで）／表の行（3つ以上を並べた行）／別の部品の行（他の switch_name を持つ＝子や後継） */
//   見張りの行＝見張り・点検の口が自動で作る行（題の頭が AUTO_ROW_TITLE_HEADS）＝1つの名前の効きや連携の切れを知らせる行で、部品の行ではない
export type TitleRowKind = "部品の行" | "表の行" | "別の部品の行" | "見張りの行";
/**
 * 見張り・点検の口が自動で作る行の題の頭（名前を付け替えない）。字は scripts/lib/switch-effect.ts の EFFECT_MISS_TITLE_HEAD と
 * scripts/lib/link-map-ledger.ts の OWN_HEAD と同じ（試験が止める）。
 * 2027-01-02 作業員W1（#2267 の3回目）: 7本を移した後の数え直しで ACK_PICKUP_AIX_PATH→#2269（連携の地図の上位の行）が付け替えの候補に、
 *   --pick=open-part で ACK_SOFT_NEXT→#1795（効きの外れの行）が一生の行に読まれた＝題に名前が1つだけの見張りの行を部品の行と取り違えていた
 */
export const AUTO_ROW_TITLE_HEADS: readonly string[] = ["効きの外れ: ", "連携の地図の上位: "];
export type Mention = { title: number[]; next: number[]; /** 題の行のうち部品の行（switch_name の付け替えの候補） */ rename: number[] };
export type RetiredLiveRow = { sw: string; ledgerId: number | null; listed: boolean; kind: RetiredLiveKind; openTitle: number[]; openNext: number[]; rename: number[]; children: string[] };
export type DeadChild = { child: string; parent: string };

const CLOSED = new Set(["dropped", "done"]);
const low = (s: string | null | undefined) => String(s ?? "").trim().toLowerCase();
/** 名前の語の境目（英大文字・数字・_ の続きでない所） */
export const swNameRe = (sw: string) => new RegExp(`(^|[^A-Z0-9_])${sw}([^A-Z0-9_]|$)`);
/** 本番で off（env が on でない・段が空か off）。一生の prod・staged の列をそのまま読む */
export const offInProd = (r: Pick<RetiredLiveLife, "prod" | "staged">): boolean => low(r.prod) !== "on" && (low(r.staged) === "" || low(r.staged) === "off");

/** 退役なのに生きている名前: 一生が「退役」・コードが今も読む（reads＝env か段で読む名前）・コードの既定が on でない・本番で off */
export function retiredLiveOf(life: ReadonlyArray<RetiredLiveLife>, reads: ReadonlySet<string>): RetiredLiveLife[] {
  return life.filter((r) => r.state === "退役" && reads.has(r.sw) && low(r.code) !== "on" && offInProd(r));
}
const SWITCH_TOKEN_RE = /(?:^|[^A-Z0-9_])([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?=[^A-Z0-9_]|$)/g;
/** 題に名前が出た開いた行の種類（純関数） */
export function titleRowKind(w: Pick<OpenRow, "switch_name" | "title">): TitleRowKind {
  if ((w.switch_name ?? "").trim()) return "別の部品の行";
  if (AUTO_ROW_TITLE_HEADS.some((h) => String(w.title ?? "").startsWith(h))) return "見張りの行";
  return new Set([...(w.title ?? "").matchAll(SWITCH_TOKEN_RE)].map((m) => m[1])).size >= 3 ? "表の行" : "部品の行";
}

/** 開いた台帳の行（閉じた行・その名前を switch_name に持つ行は除く）が題か次の手で名前を挙げている所 */
export function openMentionsOf(names: ReadonlyArray<string>, open: ReadonlyArray<OpenRow>): Map<string, Mention> {
  const out = new Map<string, Mention>();
  const asc = (xs: number[]) => xs.sort((a, b) => a - b);
  for (const sw of names) {
    const re = swNameRe(sw); const m: Mention = { title: [], next: [], rename: [] };
    for (const w of open) {
      if (CLOSED.has(w.stage) || (w.switch_name ?? "") === sw) continue;
      if (re.test(w.title ?? "")) { m.title.push(w.id); if (titleRowKind(w) === "部品の行") m.rename.push(w.id); } else if (re.test(w.next_step ?? "")) m.next.push(w.id);
    }
    if (m.title.length || m.next.length) out.set(sw, { title: asc(m.title), next: asc(m.next), rename: asc(m.rename) });
  }
  return out;
}

/** 全部 on の組に入った子で、前提の親（needs が on）が組にも parentOn（本番の on・コードの既定 on）にも無い物＝組の中で効かない子 */
export function groupDeadChildren(groupOn: ReadonlySet<string>, parentOn: (name: string) => boolean, prereq: Prereq): DeadChild[] {
  const out: DeadChild[] = [];
  for (const [child, v] of Object.entries(prereq)) {
    if (!groupOn.has(child)) continue;
    for (const [parent, need] of Object.entries(v.needs)) if (low(need) === "on" && !groupOn.has(parent) && !parentOn(parent)) out.push({ child, parent });
  }
  return out.sort((a, b) => (a.parent + a.child).localeCompare(b.parent + b.child));
}

/** 型に分ける（listed＝段の名簿 STAGED_SWITCHES にある名前） */
export function classifyRetiredLive(rows: ReadonlyArray<RetiredLiveLife>, mentions: ReadonlyMap<string, Mention>, dead: ReadonlyArray<DeadChild>, listed: ReadonlySet<string>): RetiredLiveRow[] {
  return rows.map((r) => {
    const m = mentions.get(r.sw) ?? { title: [], next: [], rename: [] };
    const children = dead.filter((d) => d.parent === r.sw).map((d) => d.child);
    const kind: RetiredLiveKind = children.length ? "組の子が効かない" : m.title.length ? "開いた行の題に名前" : m.next.length ? "次の手にだけ名前" : "閉じた行だけ";
    return { sw: r.sw, ledgerId: r.ledger?.id ?? null, listed: listed.has(r.sw), kind, openTitle: m.title, openNext: m.next, rename: m.rename, children };
  }).sort((a, b) => RETIRED_LIVE_KINDS.indexOf(a.kind) - RETIRED_LIVE_KINDS.indexOf(b.kind) || a.sw.localeCompare(b.sw));
}

/** 型ごとの直す道（既定は変えない・決めるのは持ち主と統括役） */
export function retiredLiveFix(kind: RetiredLiveKind): string {
  switch (kind) {
    case "組の子が効かない": return "子の行に「親が退役で効かない」と書き、子を退役するか、親を生かす（親の行を開き直して全部 on の組に入れる）かを持ち主が決める";
    case "開いた行の題に名前": return "部品の行（rename）なら switch_name を付ける（work-items.ts --name-switch）＝一生が off と読み組に入る。表の行・別の部品の行は付け替えない（持ち主に1行で確かめる）";
    case "次の手にだけ名前": return "触れただけの事が多い＝付け替えない。行の持ち主に、まだ使うかを1行で確かめる";
    case "閉じた行だけ": return "コードの読みの片付けの候補（消さない・コードに【退役】の注を足す）。使うなら部品の行を作り直す";
  }
}

/** 朝の1行（数と型の内訳と、組の中で効かない子） */
export function retiredLiveLine(rows: ReadonlyArray<RetiredLiveRow>, dead: ReadonlyArray<DeadChild>): string {
  const n = (k: RetiredLiveKind) => rows.filter((r) => r.kind === k).length;
  const parts = RETIRED_LIVE_KINDS.map((k) => `${k} ${n(k)}`).join("・");
  const d = dead.length ? `・組の中で効かない子 ${dead.length}（${dead.map((x) => `${x.child}←${x.parent}`).join("・")}）` : "・組の中で効かない子 0";
  return `退役と読むのに生きているスイッチ ${rows.length}（${parts}・段の名簿にある ${rows.filter((r) => r.listed).length}・付け替えの候補 ${rows.filter((r) => r.rename.length).length}）${d}`;
}
