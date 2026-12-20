// app/lib/brain-cond-object-guard.ts（純関数・他の app/lib を読まない＝reply-context から読める・画面の側でも読める）
// 2026-12-08 作業員L2（統括役の頼み・竹内さん「ブレインは理解できていたのに、文が適当になった」・会話 3bc32fb5 18:40）
//
// ■ 何が起きたか（1通の出所を追った）
//   お客様「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」
//   ブレインの dir は「送った7件の資料で有無を確かめ…」と正しいのに、同じ出力の condition_change_type が equip_add だった
//   （静的プロンプトの説明が「〇〇付きのお部屋がないか」を equip_add に寄せる）。reply-context の ④ がこの値だけで condition_change を足し、
//   PRIORITY で質問より上 → 往復の型 PS_CONDITION_CHANGE（override_wait）→ 書き手の一番上の方向が「新条件で新たにピックアップ宣言」になり、
//   「温水洗浄便座付きのご条件で、桜川駅付近周辺全域から…新たにピックアップしてお送りさせて頂きます」と書いた（エリアはお客様のフォームの語）。
//   最終チェックは MISSED_QUESTION（block）を出したが、作り直しも同じ方向の文の下だったので直らなかった。
//
// ■ 実送信で引いた線（30日・往復が「条件変更＋質問」の番 62・33会話を1行ずつ目で読んだ）
//   本当の条件の変更（「もう少し駅から近い物件ないでしょうか」「粉浜駅付近とかはないですか」「敷礼なしの物件ないでしょうか」等）は問いの形でも
//   スタッフはピックアップの約束を返す（28番）＝「問いの形なら条件の変更でない」は誤り（広い線は誤削除が出る）。
//   ブレインの値だけで条件の変更にされ、スタッフは条件の約束をしなかった番は、お客様が**特定の物・送った範囲を指している**番だった:
//     「ここは募集してますか？」「ここはどうですか？」「ここって12階空いてるんですか？」「ここなら礼金なしですし…」「ここなんですけど…安くなりますか？」
//     物件の画面の画像・URL だけ／「ピックアップされてるとこから〇〇付きの部屋ありますか？」
//   → 線: ブレインの condition_change_type **だけ**が根拠の時、①送った範囲の語（送った物件がある時）②「ここ・こちら・この物件」で始まる指し示し
//      ③画像・URL を持ち込んだ番 のどれかで、かつ探し直しの語（以外・他に・似た・近い・もう少し・広げ・探して）が無ければ、condition_change を足さない。
//      62番に当てて誤って外す本当の条件の変更 0（「この物件以外で近くありますか？」は『以外』で外さない）。
//   これは入口（往復の型を選ぶ所）の網で、本文は書き換えない。スイッチ BRAIN_COND_OBJECT_GUARD（段階で読む・既定 off）。

/** 送った物件の範囲を指す語（お客様の言い方）。sent-scope-equipment-question と同じ物（ここが元） */
export const SENT_SCOPE_RE = new RegExp([
  "(?:ピックアップ|ピック)(?:され|して(?:もら|頂|いただ|くれ)|頂|いただ)[^。！!？?\\n]{0,10}(?:中|とこ|ところ|物件|お?部屋|やつ|もの)",
  "(?:送って|送られ|お送り|おくって)(?:もら|頂|いただ|くれ|き)?[^。！!？?\\n]{0,10}(?:中|とこ|ところ|物件|お?部屋|やつ|もの)",
  "(?:頂いた|いただいた|もらった|くれた)(?:物件|お?部屋|資料)",
  "(?:この|その|あの|上記の|今の|今回の)(?:中|物件の中|お?部屋の中)",
  "(?:候補|ピックアップ|送った物件|送ってくれた物件)の中",
].join("|"));

/** 特定の物を指す出だし（「ここは」「こちらって」「この物件の」） */
const POINT_AT_RE = /(?:^|[\n。！!？?、\s])(?:ここ|こちら|この(?:物件|お部屋|部屋))(?:は|って|の|なら|なんです(?:けど|が)|です(?:けど|が)|も)/;
/** 持ち込み（物件の画面の画像・URL） */
const BROUGHT_RE = /\[画像\]|https?:\/\//;
/** 探し直しの言い方（これがあれば条件の変更として残す）。2026-12-09 YUMA の確かめ:「ピックアップしていただいた中で」は送った物件を指す（過去の受け取り）ので探し直しに数えない */
const RESEARCH_RE = /以外|他(?:に|の|にも)|ほか(?:に|の)|似た|近い|近く|もう少し|広げ|(?:探して|ピックアップして|紹介して)(?!(?:いただい|頂い|もらっ|くれ)(?:た|て(?:い)?る))|探せ|送って(?:ほしい|欲しい|下さい|ください|頂け|いただけ)/;

export type BrainCondObjectReason = "sent_scope" | "point_at" | "brought";

/** ブレインの condition_change_type だけを根拠に条件の変更にしない番か（理由を返す・当たらなければ null） */
export function brainCondPointsAtObject(raw: string | null | undefined, opts: { sentAny: boolean }): BrainCondObjectReason | null {
  const t = String(raw ?? "").normalize("NFKC");
  if (!t.trim()) return null;
  // 画像の読み取り（【物件の画面…】の後ろの文字）は探し直しの語の判定に使わない（広告の文字に「近く」等が入る）
  const own = t.split("\n").filter((l) => !/^\s*(?:\[画像\]|【物件の画面|https?:\/\/)/.test(l)).join("\n");
  if (RESEARCH_RE.test(own)) return null;
  if (opts.sentAny && SENT_SCOPE_RE.test(own)) return "sent_scope";
  if (POINT_AT_RE.test(own)) return "point_at";
  if (BROUGHT_RE.test(t)) return "brought";
  return null;
}

type StagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
/** 段階で読む（画面の側からも読まれる＝switch-stage を読まず、サーバーで置かれる globalThis.__switchStagedOn を使う・reactionPassWideOn と同じ） */
export function brainCondObjectGuardOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  const name = "BRAIN_COND_OBJECT_GUARD";
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
}
