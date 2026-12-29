// app/lib/read-intake.ts — 案1（台帳 #2064・BRAIN_READ_INTAKE・段で読む・既定 off）: 入口の統括の LLM に ② の読み（今の駅・その訳・今の番の読みの1行）を頼む部品（純関数・DB/LLM なし）
//
// 2026-12-29 作業員W1（統括役 12/29 17:56 の頼みの変更「② の形を3案で比べる…案1（入口の統括の LLM を②の読みに作り替える）と、案3（1回のまま答えの順）も、既定 off のスイッチで作る」・
//   竹内さん 12/29 14時台の決め 2bd2b56a（1案だけ作って試さない）・17時台 KB 5e4aef1e（何通りも試して一番良い形）・16時台 KB P1 253a706b（ブレインの読みが地図や木より先）・8fb3a5e7（地図は指標））。
//   理解の書面（決まり8）:
//   ① 形: 順に行う手の列のまま（⓪ → ① 入口の統括が今の番を読み ② の読み（今の駅・訳・読みの1行）も書く → ③〜⑤ ブレインの1回の呼び出しの最後に、読みの駅で引いた指標 → 一手＝ブレインが決める）。
//      分かれ道は1つ「入口の読みが使えたか」（入口が回らない番・待ちの上限・答えが無い・読みの欄が無い → 今の1回に合流＝off と同じ送る文）。分かれ道は brain-read-first.ts の入れ物の中。
//   ② 前提と例外: 入口は今の入口の統括（conductor-intake-server.runConductorIntake・お客様の番・申込より前だけ回る）。読みの欄の決まりはブレインの回答形式の中にあり入口は持たない・
//      入口は会話の全部を読まない（今の番・直前のこちらの送信・帳面・前の番）＝ブレインの読みの欄は上書きしない（ブレインが今まで通り書く）。入口に頼むのは駅とその訳と読みの1行だけ。
//      時計: 入口の LLM の打ち切りは on の時だけ READ_INTAKE_TIMEOUT_MS（読みの欄の字数の分）・ブレインが待つのは READ_INTAKE_WAIT_MS まで（過ぎたら今の1回＝ブレインの時計は今と同じ）。
//   ③ 入れ物: 入口の作り置きの先頭の文に1段（readIntakeBlock）と書き方の欄（READ_INTAKE_FIELD）を足す＝off は先頭の文が1字も同じ（conductor-intake.intakePrefix の第3引数が無い時）。
//      駅の一覧は地図の正本 ROUTE_NODES から（ここに駅の名前を別に書かない）。ブレインの側の手の順は ENTRY_ORDER（brain-read-first.ts が読む）。
//   ④ 言い直し: 入口の統括がまず今の番を読んで今の駅を決め、その駅で地図・木・ゴールの数を引いて、ブレインに渡し、ブレインが一手を決める（ブレインは1回）。
//   画面からは読まない（switch-stage を読む・CLIENT-REACH）。入口の純関数（conductor-intake.ts）はこのファイルを読まない（入口の答えの read の形は conductor-intake.IntakeRead）
import { ROUTE_NODES } from "./apply-route-map";
import { stagedOn } from "./switch-stage";

type Env = Record<string, string | undefined>;
const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});

export const READ_INTAKE_SWITCH = "BRAIN_READ_INTAKE";
/** 入口の先頭の文の版に足す印（ci-v1 → ci-v1+ri1）・ブレインの記録の行の v */
export const READ_INTAKE_VERSION = "ri1";
/** ブレインが入口の答えを待つ上限（ブレインの呼び出しの時から）。本番 12/27〜29: 入口の答えは材料を組み終えた所より中央 3.6秒遅れ（#2064）・読みの欄の分を足して 8秒 */
export const READ_INTAKE_WAIT_MS = 8_000;
/** 入口の LLM の打ち切り（on の時だけ・今は 8秒）。入口の LLM は本番 平均 4.2〜5.5秒・p90 4.7〜7.1秒（12/27〜29）＋読みの欄の字数の分 */
export const READ_INTAKE_TIMEOUT_MS = 12_000;
/** 入口の答えの字数の上限に足す分（on の時だけ・駅 id＋訳 30字＋読み 60字の JSON） */
export const READ_INTAKE_EXTRA_TOKENS = 250;

/** BRAIN_READ_INTAKE（段で読む・既定 off） */
export function readIntakeOn(env: Env = procEnv()): boolean {
  return stagedOn(READ_INTAKE_SWITCH, env);
}

/** 駅の一覧（id と名前・地図の正本 ROUTE_NODES から） */
export function readStationListText(): string {
  return Object.values(ROUTE_NODES).map((n) => `${n.id}（${n.name}）`).join("／");
}

/** 入口の答えの欄 read の書き方（入口の【書き方】の JSON に足す） */
export const READ_INTAKE_FIELD = `"read": {"read_station": "今の駅（② の読みの駅の一覧の id を1つ・決められなければ null）", "read_station_why": "その駅と読んだ訳（30字以内・会話と帳面の事実で）", "read_note": "今の番の読み（段階・お客様が求めている事・気持ち・温度感・押すか待つか）を60字以内で1行"}`;

/** 入口の作り置きの先頭の文に足す1段（on の時だけ・日時や件数を入れない＝作り置きが崩れない） */
export function readIntakeBlock(): string {
  return [
    "【② 今の番の読み（地図と木より先・欄 read）】場面・やる事とは別に、今の番を読んで欄 read を書く。",
    "- read_station: 申込までの地図の今の駅（どこまで進んだか）を下の一覧の id から1つ。帳面（送った物件・内覧・約束）と今の番の両方で決める。決められなければ null。",
    "- read_station_why: その駅と読んだ訳（30字以内・会話と帳面の事実で）。",
    "- read_note: 今の番の読み（段階・お客様が求めている事・気持ち・温度感・押すか待つか）を60字以内で1行。一手（返信か AIX か）はここで決めない。",
    `② の読みの駅の一覧: ${readStationListText()}`,
  ].join("\n");
}

/** 入口の先頭の文に渡す形（conductor-intake.intakePrefix の第3引数） */
export function readIntakePrefixPart(): { block: string; field: string; v: string } {
  return { block: readIntakeBlock(), field: READ_INTAKE_FIELD, v: READ_INTAKE_VERSION };
}
