// app/lib/aix-check-about.ts — AIX【物件確認した】→「物件について」の選び肢を広げる（純関数・DB/LLM なし・画面とサーバーの両方から使う）
//
// 2026-12-10 竹内さんの指示（01:48・スクショ・AI 提案 1cff5e4f）:
//   「管理会社に確認したと紛らわしいし、わざわざ管理会社に確認したアピールをしない時のためにも、AIX の物件についての部分に入居日についてなどを入れておく。
//    他にも物件のことで資料を読み取っていない場合等もここで答えられるように他のピッカーも入れておく。質はかなり高めるように」
//   → 物件について に 入居日について（新しい about_move_in）・初期費用について・退去予定日について・その他物件の事（ペット・駐車場・保証会社・二人入居…）を足す。
//     入居日以外は【管理会社に確認した】の入力と文の型をそのまま使い、check_via=about の時だけ「管理会社」と言わない形にする。
//     入力欄の既定値は、この会話で読んだ物件の資料（image_read_ledgers の書き写し）から埋める（propertyAboutFacts）。
// 既存の 募集号室について・設備について の動きは変えない。テスト: app/lib/__tests__/aix-check-about.test.ts

/** 物件について の中の選び肢（上の段）。key は check_pattern */
export const ABOUT_MAIN_CHOICES: ReadonlyArray<{ key: string; label: string }> = [
  { key: "room_vacancies", label: "募集号室について" },
  { key: "sent_equipment", label: "設備について" },
  { key: "about_move_in", label: "入居日について" },
  { key: "mgmt_initial_cost", label: "初期費用について" },
  { key: "vacate_date", label: "退去予定日について" },
];
/** その他物件の事（下の段）。【管理会社に確認した】と同じ入力・文の型（check_via=about で管理会社と言わない） */
export const ABOUT_OTHER_CHOICES: ReadonlyArray<{ key: string; label: string }> = [
  { key: "mgmt_pet", label: "ペット" },
  { key: "mgmt_parking", label: "駐車場" },
  { key: "mgmt_guarantor", label: "保証会社" },
  { key: "mgmt_two_person", label: "二人入居" },
  { key: "mgmt_occupant", label: "入居者の条件" },
  { key: "mgmt_lifeline", label: "ライフライン" },
  { key: "mgmt_floor_color", label: "床の色" },
  { key: "mgmt_proxy", label: "代理契約" },
];
/** 物件について から選べる check_pattern の全部（room_vacancies・sent_equipment は前からある物） */
export const ABOUT_PATTERNS: ReadonlySet<string> = new Set([...ABOUT_MAIN_CHOICES, ...ABOUT_OTHER_CHOICES].map((c) => c.key));
/** check_via=about で送る（管理会社の型を使う）物。room_vacancies・sent_equipment は自分の文なので送らない */
export const ABOUT_VIA_PATTERNS: ReadonlySet<string> = new Set([...ABOUT_PATTERNS].filter((k) => k !== "room_vacancies" && k !== "sent_equipment"));
export const aboutLabelOf = (key: string): string | null => [...ABOUT_MAIN_CHOICES, ...ABOUT_OTHER_CHOICES].find((c) => c.key === key)?.label ?? null;

// ─── 文: 「管理会社」と言わない形 ───

/** 型・指示の文から「管理会社に／へ」を外す（確認・交渉の前だけ）。「管理会社に〇〇を確認した結果」は「物件の〇〇を確認した結果」へ */
export function aboutizeText(s: string): string {
  return String(s ?? "")
    .replace(/管理会社に([^。\n]{1,16}?)を確認した結果/g, "物件の$1を確認した結果")
    .replace(/管理会社(?:様)?(?:へ|に)(?:て)?(ご?確認|交渉)/g, "$1")
    .replace(/管理会社と交渉した/g, "交渉した")
    .replace(/管理会社に確認した/g, "確認した");
}
/** 指示に足す1行（物件について から送る時） */
export const ABOUT_VIA_RULE = "・この確認は【物件について】から送る。「管理会社」という言葉は書かない（管理会社に確認した・管理会社へ確認・管理会社からの回答 と書かない）。物件の資料・確認した事実として「〇〇につきまして確認させて頂きました」「〇〇となっております」の形で伝える";

/**
 * 出口: 物件について から送る時、生成した文に残った「管理会社に／へ（確認・交渉）」を外す（決定論）。
 *   外すのは「管理会社に・へ」の2〜3字だけで、文の中身（結果・金額・日付）は1字も変えない＝誤削除0。
 *   「管理会社」が別の形で残った時（管理会社の名前を聞かれた答え等）は外さず数だけ返す（注意に出す）
 */
export function aboutizeOutput(text: string): { text: string; fixed: number; left: number } {
  let fixed = 0;
  const out = String(text ?? "").replace(/管理会社(?:様)?(?:へ|に)(?:て)?(?=(?:ご)?確認|交渉)/g, () => { fixed++; return ""; });
  const left = (out.match(/管理会社/g) ?? []).length;
  return { text: out, fixed, left };
}

// ─── 入居日について（about_move_in）の入力と型 ───

export type AboutMoveInStatus = "空室" | "居住中" | "退去予定";
export const ABOUT_MOVE_IN_STATUSES: readonly AboutMoveInStatus[] = ["空室", "居住中", "退去予定"];
export type AboutMoveInInput = { propertyName: string; roomNo?: string | null; status: AboutMoveInStatus | null; vacateDate?: string | null; moveInTiming: string; guidance?: "申込" | "内覧" | null };

/** 画面の入力の誤り（無ければ null） */
export function aboutMoveInInputError(i: AboutMoveInInput): string | null {
  if (!i.propertyName.trim()) return "物件名を入力してください";
  if (!i.status) return "現況（空室／居住中／退去予定）を選んでください";
  if (!i.moveInTiming.trim()) return "入居可能時期（例：即入居可・2026年12月下旬・相談）を入力してください";
  return null;
}

/** サーバーに渡すスタッフの入力の文（LLM に渡す材料） */
export function aboutMoveInInfo(i: AboutMoveInInput): string {
  const room = i.roomNo?.trim() ? `${i.roomNo.trim().replace(/号室?$/, "")}号室` : "";
  return [
    `物件名: ${i.propertyName.trim()}${room}`,
    `現況: ${i.status ?? ""}`,
    i.vacateDate?.trim() ? `退去予定日: ${i.vacateDate.trim()}` : "",
    `入居可能時期: ${i.moveInTiming.trim()}`,
    `誘導タイプ: ${i.guidance === "申込" ? "申込誘導" : i.guidance === "内覧" ? "内覧誘導" : "なし"}`,
  ].filter(Boolean).join("\n");
}

/** 入居可能時期の言い方の種類（型の行を決める） */
export function moveInTimingKind(t: string): "now" | "consult" | "date" {
  const s = String(t ?? "").normalize("NFKC");
  if (/即|すぐ|今すぐ|即日/.test(s)) return "now";
  if (/相談|応相談|未定|調整/.test(s)) return "consult";
  return "date";
}

/** 入居日について の文の型（format・rules）。挨拶は他の型と同じく LLM が（時候の挨拶）を置き換える */
export function aboutMoveInTemplate(i: Pick<AboutMoveInInput, "status" | "vacateDate" | "moveInTiming">, guidance: { apply: string; viewing: string }): { label: string; format: string; rules: string } {
  const kind = moveInTimingKind(i.moveInTiming);
  const statusLine = i.status === "空室"
    ? "現在空室となっております！！"
    : i.vacateDate?.trim()
      ? "現在お住まいの方がいらっしゃり[退去予定日]退去予定となっております！！"
      : "現在お住まいの方がいらっしゃるお部屋となっております！！";
  const moveInLine = kind === "now" ? "すぐにご入居頂けます😊！！" : kind === "consult" ? "ご入居日はご相談頂ける形となります！！" : "最短で[入居可能時期]からご入居頂ける予定となります！！";
  return {
    label: "入居日",
    format: `（時候の挨拶）
[物件名][号室]のご入居日につきまして確認させて頂きました！！
${statusLine}
${moveInLine}
[誘導文]`,
    rules: `・[物件名]はスタッフ入力の「物件名」をそのまま使う（号室はスタッフ入力にある時だけ「○○号室」）
・[退去予定日]・[入居可能時期]はスタッフ入力の字のまま使う（日付・時期を作らない・言い換えない）
・誘導タイプ「申込誘導」: [誘導文]＝「${guidance.apply}」／「内覧誘導」: [誘導文]＝「${guidance.viewing}」／「なし」: [誘導文]の行は書かない
・現況が居住中・退去予定の時に「すぐにご入居」「空室」と書かない。空室の時に「退去予定」と書かない
${ABOUT_VIA_RULE}`,
  };
}

// ─── 既定値: 読んだ物件の資料（書き写し）から ───

export type PropertyAboutFacts = {
  status: AboutMoveInStatus | null;
  moveInTiming: string | null;
  vacateDate: string | null;
  pet: { policy: "可" | "不可" | "相談可"; condition: string | null } | null;
  parking: { availability: "あり" | "なし"; vacancy: "空きあり" | "空きなし" | null; fee: string | null } | null;
  guarantor: string | null;
  twoPerson: "可能" | "不可" | null;
  /** 2026-12-10 作業員D（統括役の頼み・材料を足せば入る欄）: ライフラインの指定（資料に「指定業者」「電気・ガスは指定」「プロパンガス＋会社名」がある時だけ「指定あり」）。
   *  contacts は資料の字のまま（会社名＋電話番号があれば電話も）。「指定なし」は資料に書いてある時だけ。都市ガス・公営水道の字だけでは決めない。
   *  「水道局指定業者」（工事の業者）はライフラインの指定ではないので読まない */
  lifeline: { designation: "指定あり" | "指定なし"; contacts: string[] } | null;
};

const EMPTY_VALUE_RE = /^[\s\-－—ー―‐・:：]*$/;
const clip = (s: string, n: number) => Array.from(s.trim()).slice(0, n).join("");
const statusOf = (v: string): AboutMoveInStatus | null => {
  const s = v.normalize("NFKC");
  if (/退去予定|解約予定/.test(s)) return "退去予定";
  if (/居住中|入居中/.test(s)) return "居住中";
  if (/空室|空き|空家|即入/.test(s)) return "空室";
  return null;
};
const timingOf = (v: string): string | null => {
  const s = v.normalize("NFKC").trim();
  if (EMPTY_VALUE_RE.test(s)) return null;
  if (/^即/.test(s) || /即入居/.test(s)) return "即入居可";
  if (/相談/.test(s)) return "相談";
  // 「12/7内装完了予定」「リフォーム完了」等は入居の日ではない（推測しない）
  if (/内装|完了|リフォーム|工事|竣工|クリーニング/.test(s)) return null;
  const m = s.match(/(\d{4}\s*[年/／.]\s*)?\d{1,2}\s*[月/／.]\s*(?:\d{1,2}\s*日?|上旬|中旬|下旬|末(?:日)?|初旬)?(?:頃)?/);
  return m ? m[0].replace(/\s+/g, "") : null;
};

/**
 * 物件の資料の書き写し（image_read_ledgers.ledger.transcript）から、物件について の入力の既定値を読む（読めない欄は null・推測しない）。
 *   room を渡すと、部屋の一覧の行（「号室: 103 / … / 現況: 空き / 備考: 即入居可」）からその部屋の現況・入居時期を先に読む
 */
export function propertyAboutFacts(transcript: string, room?: string | null): PropertyAboutFacts {
  const lines = String(transcript ?? "").normalize("NFKC").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const f: PropertyAboutFacts = { status: null, moveInTiming: null, vacateDate: null, pet: null, parking: null, guarantor: null, twoPerson: null, lifeline: null };
  const val = (l: string) => l.replace(/^[^:]{1,14}:\s*/, "");
  const roomKey = String(room ?? "").replace(/号室?$/, "").replace(/^0+/, "").trim();
  // 部屋の一覧の行（その部屋）
  if (roomKey) {
    const row = lines.find((l) => new RegExp(`号室:\\s*0*${roomKey}\\s*(?:/|$)`).test(l));
    if (row) {
      // 列は「 / 」で分かれる（値の中の「12/7」の / で切らない）
      const cols = row.split(/\s+\/\s+/);
      const colOf = (re: RegExp) => cols.find((c) => re.test(c))?.replace(/^[^:]{1,8}:\s*/, "") ?? "";
      const st = colOf(/^現況:/);
      const note = colOf(/^(?:入居時期|入居可能日):/) || colOf(/^備考:/);
      f.status = statusOf(st);
      f.moveInTiming = timingOf(note) ?? (f.status === "空室" && /即/.test(st) ? "即入居可" : null);
    }
  }
  for (const l of lines) {
    // 現況/入居時期: 空室 / 相談（1行に2つ）
    const both = l.match(/^現況\s*[/／]\s*入居時期:\s*([^/／]+)[/／]\s*(.+)$/);
    if (both) {
      f.status ??= statusOf(both[1]);
      f.moveInTiming ??= timingOf(both[2]);
      continue;
    }
    if (/^現況:/.test(l)) { f.status ??= statusOf(val(l)); continue; }
    if (/^(?:入居可能時期|入居可能日|入居時期|入居日|入居予定日):/.test(l)) {
      const v = val(l);
      f.moveInTiming ??= timingOf(v);
      // 「1月下旬頃（12月末日退去予定）」
      const vd = v.match(/(\d{1,2}月(?:\d{1,2}日|上旬|中旬|下旬|末日?))\s*退去予定/);
      if (vd) { f.vacateDate ??= vd[1]; f.status ??= "退去予定"; }
      continue;
    }
    if (/^(?:退去予定日|退去予定|解約予定日):/.test(l)) { const v = val(l); if (!EMPTY_VALUE_RE.test(v) && /\d/.test(v)) f.vacateDate ??= clip(v, 16); continue; }
    // ペット
    if (!f.pet && /ペット/.test(l)) {
      const s = l;
      const policy = /ペット(?:飼育)?\s*[:：]?\s*不可|ペット飼育不可|ペット不可/.test(s) ? "不可" as const
        : /ペット(?:飼育)?相談|ペット\s*[:：]?\s*相談/.test(s) ? "相談可" as const
        : /ペット(?:飼育)?(?:可能|可)|ペット\s*[:：]\s*.*可/.test(s) ? "可" as const : null;
      if (policy) {
        // 2026-12-10 作業員L2（本番の資料で確かめ）: 「ペット: 猫1匹のみ可（飼育時は共益費3,000円UP） 犬不可」は括弧の中だけでは
        //   「猫だけ・犬不可」が落ちて「ペット可」と読める＝「ペット:」の行は値をそのまま条件にする（可・不可・相談だけの値は条件なし）
        const colonVal = /^ペット(?:飼育)?:/.test(s) ? val(s).trim() : "";
        const cond = colonVal && !/^(?:可|可能|不可|相談|相談可|要相談)$/.test(colonVal) ? colonVal : (s.match(/[（(]([^）)]{2,40})[）)]/)?.[1] ?? null);
        f.pet = { policy, condition: cond ? clip(cond, 40) : null };
      }
    }
    // 駐車場（「駐車場: 」の行だけ・駐車場代の行は料金）
    if (/^駐車場:/.test(l)) {
      const v = val(l);
      if (!EMPTY_VALUE_RE.test(v)) {
        const none = /^(?:なし|無|無し)\b|^(?:なし|無)$/.test(v.trim()) || /^なし/.test(v.trim());
        const vacancy = /空き\s*(?:なし|無し|無)/.test(v) ? "空きなし" as const : /空き\s*(?:あり|有|\d)/.test(v) ? "空きあり" as const : null;
        const fee = v.match(/([\d,]{3,})\s*円/)?.[1] ?? null;
        f.parking = none ? { availability: "なし", vacancy: null, fee: null } : { availability: "あり", vacancy, fee: fee ? `${fee}円` : null };
      }
      continue;
    }
    if (/^駐車場代:/.test(l) && f.parking?.availability === "あり" && !f.parking.fee) {
      const fee = val(l).match(/([\d,]{3,})\s*円/)?.[1];
      if (fee) f.parking.fee = `${fee}円`;
      continue;
    }
    // 保証会社（会社名が書いてある最初の行）
    if (!f.guarantor && /保証会社/.test(l)) {
      const m = l.match(/(全保連|エポス|アーク|GTN|日本セーフティー|ジェイリース|フォーシーズ|カーサ|Casa|オリコ|ニッポンインシュア|スマートクレジット|日本トラストコーポレーション|西日本賃貸保証サービス|いえらぶパートナーズ|ホームネット|ナップ|JID|日本賃貸保証|あんしん保証|ジャックス|セゾン|アプラス|ライフ|SBI)/);
      if (m) f.guarantor = m[1];
    }
    // ライフライン（指定の業者）
    const ll = lifelineOfLine(l);
    if (ll) {
      if (!f.lifeline) f.lifeline = { designation: ll.designation, contacts: [] };
      else if (ll.designation === "指定あり") f.lifeline.designation = "指定あり";
      for (const c of ll.contacts) if (!f.lifeline.contacts.includes(c) && f.lifeline.contacts.length < 3) f.lifeline.contacts.push(c);
    }
    // 二人入居
    if (!f.twoPerson) {
      if (/(?:二人|2人|２人)入居\s*(?:可能|可|OK)|ルームシェア可/.test(l)) f.twoPerson = "可能";
      else if (/単身者?限定|(?:二人|2人)入居\s*不可/.test(l)) f.twoPerson = "不可";
    }
  }
  return f;
}

const GENERIC_LIFELINE = /^(?:都市ガス|プロパンガス|LPガス|ガス|電気|電力|オール電化)$/;
/** 1行からライフラインの指定を読む（無ければ null） */
export function lifelineOfLine(line: string): { designation: "指定あり" | "指定なし"; contacts: string[] } | null {
  const l = String(line ?? "").normalize("NFKC");
  if (/水道局指定|指定工事/.test(l)) return null;
  if (/(?:電気|電力|ガス|ライフライン)[^。]{0,8}指定\s*(?:なし|無し|無)/.test(l)) return { designation: "指定なし", contacts: [] };
  const designated = /(?:電気|電力|ガス|ライフライン)[^。]{0,10}指定(?!\s*(?:なし|無))/.test(l) || /一括受電/.test(l)
    || (/プロパン|LPガス/.test(l) && /(?:株式会社|\(株\)|有限会社)/.test(l));
  if (!designated) return null;
  const contacts: string[] = [];
  const phone = l.match(/0\d{1,4}-\d{1,4}-\d{3,4}/)?.[0] ?? null;
  for (const m of l.matchAll(/((?:株式会社|\(株\)|有限会社)\s*[^\s、。:<>()「」]{2,20}|[^\s、。:<>()「」・]{2,12}(?:ガス|エナジー|エネルギー|電力|でんき))/g)) {
    const name = m[1].trim();
    if (GENERIC_LIFELINE.test(name) || /指定|業者|会社$|契約/.test(name)) continue;
    contacts.push(phone ? `${name} ${phone}` : name);
    break;
  }
  return { designation: "指定あり", contacts };
}

/** 入居可能時期の字から【管理会社に確認した】入居可能日の欄（月・上中下旬）へ分ける（分けられない時は null） */
export function splitMonthPeriod(t: string | null): { month: string; period: "上旬" | "中旬" | "下旬" } | null {
  const m = String(t ?? "").normalize("NFKC").replace(/^\s*\d{4}\s*[年/／.]\s*/, "").match(/(\d{1,2})\s*[月/／.]\s*(上旬|中旬|下旬|初旬|末|(\d{1,2}))/);
  if (!m) return null;
  const day = m[3] ? Number(m[3]) : null;
  const period = m[2] === "上旬" || m[2] === "初旬" ? "上旬" : m[2] === "中旬" ? "中旬" : m[2] === "下旬" || m[2] === "末" ? "下旬" : day !== null ? (day <= 10 ? "上旬" : day <= 20 ? "中旬" : "下旬") : null;
  return period ? { month: `${Number(m[1])}月`, period } : null;
}

/** aix/action の body から 入居日について の入力を読む（画面の送る名前と同じ） */
export function aboutMoveInFromBody(b: Record<string, unknown>): AboutMoveInInput {
  const str = (k: string) => (typeof b[k] === "string" ? String(b[k]) : "");
  const st = str("about_move_in_status");
  const g = str("about_move_in_guidance");
  return {
    propertyName: str("about_move_in_prop_name"),
    roomNo: str("about_move_in_room_no") || null,
    status: (ABOUT_MOVE_IN_STATUSES as readonly string[]).includes(st) ? (st as AboutMoveInStatus) : null,
    vacateDate: str("about_move_in_vacate_date") || null,
    moveInTiming: str("about_move_in_timing"),
    guidance: g === "申込" || g === "内覧" ? g : null,
  };
}
