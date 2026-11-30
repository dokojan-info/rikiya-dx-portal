// 点数計算問題の設定チェック（riichiライブラリに依存しない軽量モジュール）
// 画面側で「この設定では生成できない理由」をその場で表示するために使う。
// 役名はriichiライブラリの正式名（タンヤオ=断么九、チャンタ=混全帯么九、ジュンチャン=純全帯么九）。

export type WaitKind = "tanki" | "nobetan" | "ryanmen" | "shanpon";
export type NakiKind = "chi" | "pon" | "minkan" | "ankan";

export type ScoreRuleInput = {
  yakuFilter: string[];
  yakuFilterMode?: "or" | "and";
  minFu: number;
  maxFu: number;
  minHan: number;
  maxHan: number;
  waitTypes?: WaitKind[];
  scoreNakiTypes?: NakiKind[];
};

export const YAKUMAN = [
  "国士無双", "四暗刻", "大三元", "小四喜", "大四喜", "字一色", "緑一色", "清老頭", "四槓子", "九蓮宝燈",
];

// 門前でしか成立しない役
export const MENZEN_ONLY = ["平和", "一盃口", "二盃口", "七対子", "国士無双", "九蓮宝燈", "四暗刻"];

// その役だけで最低何翻になるか [門前, 鳴きあり]（役満は対象外）
// 小三元は役牌2つ、混老頭は対々和か七対子が必ず付くため、その分を含める
const MIN_HAN: Record<string, [number, number]> = {
  役牌: [1, 1], 一盃口: [1, 1], 二盃口: [3, 3], 三色同順: [2, 1], 三色同刻: [2, 2],
  一気通貫: [2, 1], 対々和: [2, 2], 三暗刻: [2, 2], 三槓子: [2, 2], 小三元: [4, 4],
  断么九: [1, 1], 平和: [1, 1], 七対子: [2, 2], 混一色: [3, 2], 清一色: [6, 5],
  混全帯么九: [2, 1], 純全帯么九: [3, 2], 混老頭: [4, 4],
};

export const YAKU_LABEL: Record<string, string> = {
  断么九: "タンヤオ", 混全帯么九: "チャンタ", 純全帯么九: "ジュンチャン",
};
const label = (y: string) => `「${YAKU_LABEL[y] ?? y}」`;

// 同時に成立しない役の組み合わせ（AND指定時のチェック用）
// 面子の数が足りない／使える牌が重ならない／上位役に吸収される、のいずれか
const INCOMPATIBLE: [string, string, string][] = [
  // 字牌の刻子が必要な役 × 字牌を使えない役
  ["役牌", "断么九", "字牌を使えない"], ["役牌", "清一色", "字牌を使えない"], ["役牌", "純全帯么九", "字牌を使えない"],
  ["小三元", "断么九", "字牌を使えない"], ["小三元", "清一色", "字牌を使えない"], ["小三元", "純全帯么九", "字牌を使えない"],
  // 刻子が必要な役 × 順子だけの役
  ["役牌", "平和", "平和は順子のみ"], ["三色同刻", "平和", "平和は順子のみ"], ["対々和", "平和", "平和は順子のみ"],
  ["三暗刻", "平和", "平和は順子のみ"], ["三槓子", "平和", "平和は順子のみ"], ["小三元", "平和", "平和は順子のみ"],
  ["混老頭", "平和", "平和は順子のみ"],
  ["役牌", "二盃口", "4面子すべて順子になる"], ["三色同刻", "二盃口", "4面子すべて順子になる"],
  ["対々和", "二盃口", "4面子すべて順子になる"], ["三暗刻", "二盃口", "4面子すべて順子になる"],
  ["三槓子", "二盃口", "4面子すべて順子になる"], ["小三元", "二盃口", "4面子すべて順子になる"],
  ["混老頭", "二盃口", "4面子すべて順子になる"],
  // 順子と刻子の合計が4面子を超える
  ["一盃口", "三色同刻", "面子が足りない"], ["一盃口", "対々和", "対々和は刻子のみ"], ["一盃口", "三暗刻", "面子が足りない"],
  ["一盃口", "三槓子", "面子が足りない"], ["一盃口", "混老頭", "混老頭は順子を含まない"],
  ["三色同順", "三色同刻", "面子が足りない"], ["三色同順", "一気通貫", "面子が足りない"], ["三色同順", "対々和", "対々和は刻子のみ"],
  ["三色同順", "三暗刻", "面子が足りない"], ["三色同順", "三槓子", "面子が足りない"], ["三色同順", "小三元", "面子が足りない"],
  ["三色同順", "混老頭", "混老頭は順子を含まない"], ["三色同順", "二盃口", "二盃口では3色そろわない"],
  ["三色同刻", "一気通貫", "面子が足りない"], ["三色同刻", "小三元", "面子が足りない"],
  ["一気通貫", "対々和", "対々和は刻子のみ"], ["一気通貫", "三暗刻", "面子が足りない"], ["一気通貫", "三槓子", "面子が足りない"],
  ["一気通貫", "小三元", "面子が足りない"], ["一気通貫", "混老頭", "混老頭は順子を含まない"], ["一気通貫", "二盃口", "二盃口では一気通貫にならない"],
  ["対々和", "混全帯么九", "順子がないと混老頭になる"], ["対々和", "純全帯么九", "順子がないと清老頭になる"],
  // 色・牌の種類が重ならない
  ["三色同順", "混一色", "1色しか使えない"], ["三色同順", "清一色", "1色しか使えない"],
  ["三色同刻", "混一色", "1色しか使えない"], ["三色同刻", "清一色", "1色しか使えない"],
  ["一気通貫", "断么九", "1と9を使う"], ["一気通貫", "混全帯么九", "456が么九牌を含まない"], ["一気通貫", "純全帯么九", "456が么九牌を含まない"],
  ["断么九", "混一色", "字牌を使えない"], ["断么九", "混全帯么九", "么九牌を使えない"], ["断么九", "純全帯么九", "么九牌を使えない"],
  ["断么九", "混老頭", "么九牌を使えない"],
  ["混一色", "清一色", "字牌の有無が逆"], ["混一色", "純全帯么九", "字牌の有無が逆"],
  ["清一色", "混全帯么九", "字牌がないと純全帯么九になる"], ["清一色", "混老頭", "数牌1色の么九牌では面子が足りない"],
  ["混全帯么九", "純全帯么九", "どちらか一方にしかならない"], ["混全帯么九", "混老頭", "混老頭に吸収される"],
  ["純全帯么九", "混老頭", "混老頭は字牌か刻子のみ"],
  ["一盃口", "二盃口", "二盃口に吸収される"],
  ["二盃口", "一気通貫", "二盃口では一気通貫にならない"], ["二盃口", "三色同順", "二盃口では3色そろわない"],
  // 七対子は面子を作らない
  ...["役牌", "一盃口", "二盃口", "三色同順", "三色同刻", "一気通貫", "対々和", "三暗刻", "三槓子", "小三元",
    "平和", "混全帯么九", "純全帯么九"].map((y): [string, string, string] => ["七対子", y, "七対子は面子を作らない"]),
];

const findIncompatible = (a: string, b: string) =>
  INCOMPATIBLE.find(([x, y]) => (x === a && y === b) || (x === b && y === a));

// その役が今の設定（鳴き・待ち・符・翻）で単独で成立しうるか。成立しないなら理由を返す
export const yakuIssue = (y: string, o: ScoreRuleInput): string | null => {
  const naki = o.scoreNakiTypes ?? [];
  const isOpen = naki.some((n) => n !== "ankan");
  const waits = o.waitTypes && o.waitTypes.length > 0 ? o.waitTypes : null;

  if (isOpen && MENZEN_ONLY.includes(y)) return `${label(y)}は門前限定なので、チー・ポン・明槓と同時に指定できません。`;
  if ((y === "七対子" || y === "国士無双" || y === "九蓮宝燈") && naki.length > 0)
    return `${label(y)}は鳴き（暗槓を含む）と同時に指定できません。`;
  if (y === "七対子" && waits && !waits.includes("tanki")) return "七対子は単騎待ちなので、待ちの形に「単騎」を含めてください。";
  if (y === "平和" && waits && !waits.includes("ryanmen")) return "平和は両面待ちなので、待ちの形に「両面」を含めてください。";
  if (y === "七対子" && (25 < o.minFu || 25 > o.maxFu)) return "七対子は常に25符なので、符の範囲に25符を含めてください。";
  if (y === "平和" && o.minFu > 30) return "平和は20符（ツモ）か30符（ロン）なので、符の下限を30符以下にしてください。";
  const min = MIN_HAN[y];
  if (min) {
    const need = min[isOpen ? 1 : 0];
    if (need > o.maxHan) return `${label(y)}は最低${need}翻になるため、翻数の上限（${o.maxHan}翻）を超えます。`;
  }
  return null;
};

// OR指定で、一部の役だけが設定上出題されない場合の注意書き
export const describeScoreWarnings = (o: ScoreRuleInput): string[] => {
  if ((o.yakuFilterMode ?? "or") !== "or" || o.yakuFilter.length < 2) return [];
  const issues = o.yakuFilter.map((y) => yakuIssue(y, o)).filter((r): r is string => r !== null);
  return issues.length === o.yakuFilter.length ? [] : issues.map((r) => `${r}（この役は出題されません）`);
};

// 生成できない設定なら理由を返す（null なら生成を試せる）
export const describeScoreConflict = (o: ScoreRuleInput): string | null => {
  if (o.minFu > o.maxFu) return "符の範囲の下限が上限を超えています。";
  if (o.minHan > o.maxHan) return "翻数の範囲の下限が上限を超えています。";

  const yaku = o.yakuFilter;
  const mode = o.yakuFilterMode ?? "or";
  const isOpen = (o.scoreNakiTypes ?? []).some((n) => n !== "ankan");
  const reasonFor = (y: string) => yakuIssue(y, o);

  if (yaku.length === 0) return null;

  if (mode === "or") {
    const reasons = yaku.map(reasonFor);
    if (reasons.every((r) => r !== null)) return reasons[0];
    return null;
  }

  for (const y of yaku) {
    const r = reasonFor(y);
    if (r) return r;
  }
  for (let i = 0; i < yaku.length; i++) {
    for (let j = i + 1; j < yaku.length; j++) {
      const hit = findIncompatible(yaku[i], yaku[j]);
      if (hit) return `${label(yaku[i])}と${label(yaku[j])}は同時に成立しません（${hit[2]}）。`;
    }
  }
  const yakumanCount = yaku.filter((y) => YAKUMAN.includes(y)).length;
  if (yakumanCount > 0 && yaku.length > 1) {
    return "役満は他の役と組み合わせて指定できません（役満の複合は出題しません）。";
  }
  // AND指定の合計翻数（小三元に含まれる役牌、混老頭に含まれる対々和/七対子は二重に数えない）
  const absorbed = (y: string) =>
    (y === "役牌" && yaku.includes("小三元")) || ((y === "対々和" || y === "七対子") && yaku.includes("混老頭"));
  const totalMin = yaku.reduce((s, y) => s + (absorbed(y) ? 0 : MIN_HAN[y]?.[isOpen ? 1 : 0] ?? 0), 0);
  if (yakumanCount === 0 && totalMin > o.maxHan && yaku.length > 1) {
    return `指定した役をすべて含めると最低${totalMin}翻程度になり、翻数の上限（${o.maxHan}翻）を超えます。`;
  }
  return null;
};
