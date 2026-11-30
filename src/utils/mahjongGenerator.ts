import Riichi from 'riichi';
import {
  describeScoreConflict, yakuIssue, MENZEN_ONLY,
  type WaitKind, type NakiKind,
} from './mahjongScoreRules';

// 麻雀問題（何待ち・点数計算）の自動生成
//
// 点数計算問題の流れ:
//   1. 出題したい役から「使える牌」「面子の形」などの条件（Profile）を作る
//   2. 役に必要な面子（三色・一通・役牌の刻子など）を先に置き、残りを条件内でランダムに埋める
//   3. 指定された鳴き・待ちの形を割り当てて14枚のアガリ形にする
//   4. riichiライブラリで点数を計算し、役・符・翻の条件を満たすものだけ採用する
// 条件を満たす手牌を「狙って」作るので、役の組み合わせを指定しても生成に失敗しにくい。
//
// 出題条件（問題文にも明記）: 東場・南家（子）、ドラ・積み棒・リーチなし。
// 役満の複合（2倍役満）はルールで扱いが分かれるため出題しない。

// ===== 定数 =====
const NUM_SUITS = ['m', 'p', 's'] as const;
const ALL_SUITS = ['m', 'p', 's', 'z'] as const;

const ALL_TILES: string[] = [];
ALL_SUITS.forEach((suit) => {
  const max = suit === 'z' ? 7 : 9;
  for (let i = 1; i <= max; i++) ALL_TILES.push(`${i}${suit}`);
});

const DRAGON_TILES = ['5z', '6z', '7z'];
const WIND_TILES = ['1z', '2z', '3z', '4z'];
// 么九牌（1・9の数牌 + 字牌）
const YAOCHUU_TILES = ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z'];
// 緑一色に使える牌（索子の2,3,4,6,8 + 發）
const GREEN_TILES = ['2s', '3s', '4s', '6s', '8s', '6z'];
// 雀頭にすると符が付く牌（東場の場風=東、南家の自風=南、三元牌）。平和の雀頭には使えない
const YAKUHAI_TILES = ['1z', '2z', '5z', '6z', '7z'];

const isHonor = (t: string) => t[1] === 'z';
const isTerminal = (t: string) => !isHonor(t) && (t[0] === '1' || t[0] === '9');
const isYaochu = (t: string) => isHonor(t) || isTerminal(t);

const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
const randInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const shuffle = <T>(arr: readonly T[]): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// ===== 表記ユーティリティ =====

export const parseTilesString = (str: string): string[] => {
  const tiles: string[] = [];
  const regex = /([0-9]+)([mpsz])/ig;
  let match;
  while ((match = regex.exec(str)) !== null) {
    for (const d of match[1]) tiles.push(`${d}${match[2]}`);
  }
  return tiles;
};

const SUIT_ORDER: Record<string, number> = { m: 1, p: 2, s: 3, z: 4 };
const sortTiles = (tiles: string[]) =>
  [...tiles].sort((a, b) => SUIT_ORDER[a[1]] - SUIT_ORDER[b[1]] || parseInt(a[0], 10) - parseInt(b[0], 10));

// ["1m","2m","3p"] -> "12m3p"
export const formatTilesArray = (tiles: string[]): string => {
  let result = '', currentSuit = '', currentNumbers = '';
  sortTiles(tiles).forEach((tile) => {
    if (tile[1] !== currentSuit) {
      if (currentSuit !== '') result += currentNumbers + currentSuit;
      currentSuit = tile[1];
      currentNumbers = tile[0];
    } else {
      currentNumbers += tile[0];
    }
  });
  if (currentSuit !== '') result += currentNumbers + currentSuit;
  return result;
};

// 解答表記用の牌記号
// 萬子: 漢数字 / 筒子: 丸数字 / 索子: 算用数字 / 字牌: 東=T,南=N,發=R,他はそのまま
const MANZU_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const PINZU_CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];
const HONOR_SYMBOLS: Record<string, string> = {
  '1z': 'T', '2z': 'N', '3z': '西', '4z': '北', '5z': '白', '6z': 'R', '7z': '中',
};

// 解答欄用に牌記号表記へ変換する（萬子→筒子→索子→字牌の順、同一種内は昇順）
export const formatAnswerTiles = (tiles: string[]): string =>
  sortTiles(tiles).map((tile) => {
    const num = parseInt(tile[0], 10);
    if (tile[1] === 'm') return MANZU_KANJI[num - 1];
    if (tile[1] === 'p') return PINZU_CIRCLED[num - 1];
    if (tile[1] === 's') return String(num);
    return HONOR_SYMBOLS[tile] ?? tile;
  }).join('');

// ===== オプション型定義 =====

export type WaitOptions = {
  mode: "preset" | "custom";
  presetLevel: 1 | 2 | 3;
  minWaits: number;
  maxWaits: number;
  chinitsu: boolean;
  allow4tiles: boolean;
};

export type ScoreOptions = {
  mode: "preset" | "custom";
  presetLevel: 1 | 2 | 3;
  yakuFilter: string[];
  yakuFilterMode?: "or" | "and";
  minFu: number;
  maxFu: number;
  minHan: number;
  maxHan: number;
  waitTypes?: WaitKind[];
  // 鳴き: none=門前のみ / random=おまかせ（チー・ポン・明槓・暗槓をランダムに0〜3個） / required=scoreNakiTypesを必ず含める
  // 省略時は scoreNakiTypes があれば required、なければ none
  nakiMode?: "none" | "random" | "required";
  scoreNakiTypes?: NakiKind[];
  scoreNakiPatterns?: NakiKind[][]; // required時、試行ごとにこの中から1パターンを選ぶ（プリセット用）
  preferYaochuKan?: boolean; // 槓子を么九牌にする（高符の問題用）
};

export type GeneratedProblem = { tiles: string; suffix: string; answer: string };

// プリセットから内部オプションに変換
export const waitPresetToOptions = (level: 1 | 2 | 3): WaitOptions => {
  switch (level) {
    case 1: return { mode: "preset", presetLevel: 1, minWaits: 1, maxWaits: 3, chinitsu: false, allow4tiles: false };
    case 2: return { mode: "preset", presetLevel: 2, minWaits: 2, maxWaits: 99, chinitsu: false, allow4tiles: true };
    case 3: return { mode: "preset", presetLevel: 3, minWaits: 4, maxWaits: 99, chinitsu: true, allow4tiles: true };
  }
};

export const scorePresetToOptions = (level: 1 | 2 | 3): ScoreOptions => {
  switch (level) {
    // 平和(ロン1翻/ツモ2翻)・七対子(ロン2翻/ツモ3翻)をすべて許容する範囲
    case 1: return { mode: "preset", presetLevel: 1, yakuFilter: ["平和", "七対子"], minFu: 0, maxFu: 999, minHan: 1, maxHan: 3 };
    case 2: return { mode: "preset", presetLevel: 2, yakuFilter: [], minFu: 0, maxFu: 70, minHan: 1, maxHan: 99, nakiMode: "random" };
    // 80符以上は么九牌の槓子なしでは到達困難なため槓子を必須にする。
    // 暗槓・明槓・ポン・チーの組み合わせを毎回変えて、同じ形ばかりにならないようにする
    case 3: return {
      mode: "preset", presetLevel: 3, yakuFilter: [], minFu: 80, maxFu: 999, minHan: 1, maxHan: 2,
      nakiMode: "required", scoreNakiPatterns: LV3_NAKI_PATTERNS.map((p) => [...p]), preferYaochuKan: true,
    };
  }
};

// 点数計算Lv.3（80符以上・2翻以下）の鳴きパターン
const LV3_NAKI_PATTERNS: readonly NakiKind[][] = [
  // （暗槓1つ＋ポン、明槓1つだけ、では2翻以下で80符に届かないため含めない）
  ['ankan'], ['ankan'], ['ankan', 'ankan'], ['ankan', 'minkan'], ['ankan', 'chi'], ['minkan', 'minkan'],
];

// 試行回数と時間の上限（ボタン1回あたり）
const MAX_ATTEMPTS = 20000;
const TIME_BUDGET_MS = 1500;
const withinBudget = (startedAt: number, attempts: number) =>
  attempts < MAX_ATTEMPTS && Date.now() - startedAt < TIME_BUDGET_MS;

// =====================================================================
// 何待ち問題
// =====================================================================

const tileToIndex = (tile: string): number => {
  const num = parseInt(tile[0], 10);
  return num - 1 + SUIT_ORDER[tile[1]] * 9 - 9;
};

const indexToTile = (index: number): string => {
  if (index < 9) return `${index + 1}m`;
  if (index < 18) return `${index - 9 + 1}p`;
  if (index < 27) return `${index - 18 + 1}s`;
  return `${index - 27 + 1}z`;
};

const tilesToCounts = (tiles: string[]): number[] => {
  const counts = new Array(34).fill(0);
  for (const t of tiles) counts[tileToIndex(t)]++;
  return counts;
};

const canDecomposeMentsu = (counts: number[], startIndex: number, mentsuLeft: number): boolean => {
  let i = startIndex;
  while (i < 34 && counts[i] === 0) i++;
  if (mentsuLeft === 0) return i >= 34;
  if (i >= 34) return false;
  if (counts[i] >= 3) {
    counts[i] -= 3;
    const ok = canDecomposeMentsu(counts, i, mentsuLeft - 1);
    counts[i] += 3;
    if (ok) return true;
  }
  if (i < 27 && i % 9 <= 6 && counts[i + 1] >= 1 && counts[i + 2] >= 1) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    const ok = canDecomposeMentsu(counts, i, mentsuLeft - 1);
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
    if (ok) return true;
  }
  return false;
};

// 雀頭1 + 面子N（副露があるときは手牌側の面子が減る）
const isWinningHand = (counts: number[]): boolean => {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total % 3 !== 2) return false;
  for (let i = 0; i < 34; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const ok = canDecomposeMentsu(counts, 0, (total - 2) / 3);
      counts[i] += 2;
      if (ok) return true;
    }
  }
  // 七対子（同じ牌4枚は2対子と数えない）
  return total === 14 && counts.every((c) => c === 0 || c === 2) && counts.filter((c) => c === 2).length === 7;
};

// 待ち牌（手牌で4枚使い切っている牌は除く）
export const calculateWaits = (tenpaiTiles: string[]): string[] => {
  const counts = tilesToCounts(tenpaiTiles);
  const waits: string[] = [];
  for (let i = 0; i < 34; i++) {
    if (counts[i] >= 4) continue;
    counts[i]++;
    if (isWinningHand(counts)) waits.push(indexToTile(i));
    counts[i]--;
  }
  return waits;
};

const maxSameTile = (tiles: string[]) => Math.max(...tilesToCounts(tiles));

const randomShuntsu = (suit?: string): string[] => {
  const s = suit || pick(NUM_SUITS);
  const start = randInt(1, 7);
  return [`${start}${s}`, `${start + 1}${s}`, `${start + 2}${s}`];
};

const randomMentsu = (pool: readonly string[], suit?: string): string[] => {
  if (Math.random() < 0.6) return randomShuntsu(suit);
  const t = pick(pool);
  return [t, t, t];
};

// 雀頭1 + 面子4 のアガリ形
const buildGenericHand = (suitLimit?: string): string[] => {
  const pool = suitLimit ? ALL_TILES.filter((t) => t[1] === suitLimit) : ALL_TILES;
  const head = pick(pool);
  const tiles = [head, head];
  for (let i = 0; i < 4; i++) tiles.push(...randomMentsu(pool, suitLimit));
  return tiles;
};

// 同じ牌を4枚（刻子3枚 + 順子内1枚）使うアガリ形
const buildForced4Hand = (suitLimit?: string): string[] => {
  const suit = suitLimit || pick(NUM_SUITS);
  const n = randInt(2, 8);
  const forced = `${n}${suit}`;
  const pool = suitLimit ? ALL_TILES.filter((t) => t[1] === suitLimit) : ALL_TILES;
  const head = pick(pool);
  const tiles = [head, head, forced, forced, forced, `${n - 1}${suit}`, forced, `${n + 1}${suit}`];
  for (let i = 0; i < 2; i++) tiles.push(...randomMentsu(pool, suitLimit));
  return tiles.filter((t) => t === forced).length === 4 ? tiles : [];
};

// テンパイ形の1枚を別の牌に入れ替える山登り。待ち数が目標範囲に入ったら返す
const climbToWaitCount = (
  start: string[], suitLimit: string | undefined,
  handOk: (tiles: string[]) => boolean, distance: (waitCount: number) => number,
): string[] | null => {
  const pool = suitLimit ? ALL_TILES.filter((t) => t[1] === suitLimit) : ALL_TILES;
  let hand = start;
  let d = distance(calculateWaits(hand).length);
  for (let step = 0; step < 300; step++) {
    if (d === 0) return hand;
    const next = [...hand];
    next[randInt(0, next.length - 1)] = pick(pool);
    if (!handOk(next)) continue;
    const nd = distance(calculateWaits(next).length);
    if (nd <= d) { hand = next; d = nd; }
  }
  return d === 0 ? hand : null;
};

export const generateWaitProblem = (options: WaitOptions): GeneratedProblem => {
  // Lv.2 は「4面待ち以上（4枚使いあり）」か「清一色の多面待ち」のどちらか
  let opt = { ...options };
  if (options.mode === "preset" && options.presetLevel === 2) {
    opt = Math.random() < 0.5
      ? { ...options, minWaits: 4, maxWaits: 99, chinitsu: false, allow4tiles: true }
      : { ...options, minWaits: 2, maxWaits: 99, chinitsu: true, allow4tiles: false };
  }
  if (opt.minWaits > opt.maxWaits) throw new Error("最小待ち数が最大待ち数を超えています。");

  const maxSame = opt.allow4tiles ? 4 : 3;
  // 4枚使いONなら、問題の13枚の中に同じ牌4枚が含まれていること
  const handOk = (tiles: string[]) => {
    const m = maxSameTile(tiles);
    return m <= maxSame && (!opt.allow4tiles || m === 4);
  };
  const inRange = (n: number) => n >= opt.minWaits && n <= opt.maxWaits;
  const distance = (n: number) => (n === 0 ? Infinity : n < opt.minWaits ? opt.minWaits - n : n > opt.maxWaits ? n - opt.maxWaits : 0);
  const toProblem = (tiles: string[], waits: string[]): GeneratedProblem =>
    ({ tiles: formatTilesArray(tiles), suffix: "", answer: formatAnswerTiles(waits) });

  const startedAt = Date.now();
  for (let attempts = 0; withinBudget(startedAt, attempts); attempts++) {
    const suitLimit = opt.chinitsu ? pick(NUM_SUITS) : undefined;
    // 「4枚使い」ONなら同じ牌を4枚使う形を必ず含める。OFFなら同じ牌は3枚まで
    const winningHand = opt.allow4tiles ? buildForced4Hand(suitLimit) : buildGenericHand(suitLimit);
    if (winningHand.length !== 14 || maxSameTile(winningHand) > maxSame) continue;

    // どの1枚を抜くかはランダムな順で試す（先頭から抜くと単騎待ちばかりに偏るため）
    let start: string[] | null = null;
    for (const i of shuffle(winningHand.map((_, idx) => idx))) {
      const tenpaiHand = winningHand.filter((_, idx) => idx !== i);
      if (!handOk(tenpaiHand)) continue;
      const waits = calculateWaits(tenpaiHand);
      if (inRange(waits.length)) return toProblem(tenpaiHand, waits);
      start ??= tenpaiHand;
    }
    // 多面待ちなど偶然では出にくい条件は、テンパイを保ったまま1枚ずつ入れ替えて待ち数を目標に近づける
    if (start) {
      const found = climbToWaitCount(start, suitLimit, handOk, distance);
      if (found) return toProblem(found, calculateWaits(found));
    }
  }
  throw new Error("条件を満たす問題が見つかりませんでした。待ち数の範囲を広げてお試しください。");
};

// =====================================================================
// 点数計算問題
// =====================================================================

type Meld = {
  kind: 'shuntsu' | 'koutsu';
  tile: string; // 順子は先頭の牌
  naki?: NakiKind;
  concealed?: boolean; // 暗刻であることが必要（三暗刻・四暗刻用）
};

type Hand = { head: string; headFixed: boolean; melds: Meld[] };

// 役から決まる手牌の条件
type Profile = {
  tileOk: (t: string) => boolean;
  needYaochuInEveryBlock: boolean; // チャンタ・ジュンチャン
  allKoutsu: boolean;
  allShuntsu: boolean;
  menzenOnly: boolean;
  headOk: (t: string) => boolean;
  needHonor: boolean; // 混一色（字牌がないと清一色になる）
};

const meldTiles = (m: Meld): string[] => {
  if (m.kind === 'shuntsu') {
    const n = parseInt(m.tile[0], 10), s = m.tile[1];
    return [`${n}${s}`, `${n + 1}${s}`, `${n + 2}${s}`];
  }
  return m.naki === 'minkan' || m.naki === 'ankan' ? [m.tile, m.tile, m.tile, m.tile] : [m.tile, m.tile, m.tile];
};

const buildProfile = (targets: string[]): Profile => {
  const preds: ((t: string) => boolean)[] = [];
  const headPreds: ((t: string) => boolean)[] = [];
  const suit = pick(NUM_SUITS);
  const p = { needYaochuInEveryBlock: false, allKoutsu: false, allShuntsu: false, menzenOnly: false, needHonor: false };

  for (const y of targets) {
    if (MENZEN_ONLY.includes(y)) p.menzenOnly = true;
    switch (y) {
      case "断么九": preds.push((t) => !isYaochu(t)); break;
      case "清一色": preds.push((t) => t[1] === suit); break;
      case "混一色": preds.push((t) => t[1] === suit || isHonor(t)); p.needHonor = true; break;
      case "字一色": preds.push(isHonor); p.allKoutsu = true; break;
      case "緑一色": preds.push((t) => GREEN_TILES.includes(t)); break;
      case "清老頭": preds.push(isTerminal); p.allKoutsu = true; break;
      case "混老頭": preds.push(isYaochu); p.allKoutsu = true; break;
      case "純全帯么九": preds.push((t) => !isHonor(t)); p.needYaochuInEveryBlock = true; break;
      case "混全帯么九": p.needYaochuInEveryBlock = true; break;
      case "平和": p.allShuntsu = true; headPreds.push((t) => !YAKUHAI_TILES.includes(t)); break;
      case "対々和": case "四暗刻": case "四槓子": p.allKoutsu = true; break;
    }
  }
  const tileOk = (t: string) => preds.every((f) => f(t));
  return {
    ...p,
    tileOk,
    headOk: (t) => tileOk(t) && headPreds.every((f) => f(t)) && (!p.needYaochuInEveryBlock || isYaochu(t)),
  };
};

const meldOk = (m: Meld, prof: Profile) => {
  if (m.kind === 'shuntsu' && prof.allKoutsu) return false;
  if (m.kind === 'koutsu' && prof.allShuntsu) return false;
  const tiles = meldTiles(m);
  if (!tiles.every(prof.tileOk)) return false;
  return !prof.needYaochuInEveryBlock || tiles.some(isYaochu);
};

const shuntsuCandidates = (prof: Profile): Meld[] =>
  NUM_SUITS.flatMap((s) => [1, 2, 3, 4, 5, 6, 7].map((n): Meld => ({ kind: 'shuntsu', tile: `${n}${s}` })))
    .filter((m) => meldOk(m, prof));
const koutsuCandidates = (prof: Profile): Meld[] =>
  ALL_TILES.map((t): Meld => ({ kind: 'koutsu', tile: t })).filter((m) => meldOk(m, prof));

class BuildFailed extends Error {}
const fail = (): never => { throw new BuildFailed(); };
const pickOrFail = <T>(arr: readonly T[]): T => (arr.length > 0 ? pick(arr) : fail());

// 役・鳴きの指定から14枚のアガリ形（雀頭＋4面子）を組み立てる
const buildHand = (targets: string[], prof: Profile, naki: NakiKind[], preferYaochuKan = false): Hand => {
  const melds: Meld[] = [];
  let head: string | null = null;
  const add = (m: Meld) => {
    if (melds.length >= 4 || !meldOk(m, prof)) fail();
    melds.push(m);
  };
  const has = (y: string) => targets.includes(y);
  const shuntsuC = shuntsuCandidates(prof);
  const koutsuC = koutsuCandidates(prof);

  // --- 役が要求する面子を先に置く ---
  if (has("二盃口")) {
    const a = pickOrFail(shuntsuC);
    const b = pickOrFail(shuntsuC.filter((m) => m.tile !== a.tile));
    [a, a, b, b].forEach((m) => add({ ...m }));
  }
  if (has("三色同順")) {
    const n = pickOrFail([1, 2, 3, 4, 5, 6, 7].filter((k) => NUM_SUITS.every((s) => meldOk({ kind: 'shuntsu', tile: `${k}${s}` }, prof))));
    NUM_SUITS.forEach((s) => add({ kind: 'shuntsu', tile: `${n}${s}` }));
  }
  if (has("一気通貫")) {
    const s = pickOrFail(NUM_SUITS.filter((x) => [1, 4, 7].every((k) => meldOk({ kind: 'shuntsu', tile: `${k}${x}` }, prof))));
    [1, 4, 7].forEach((k) => add({ kind: 'shuntsu', tile: `${k}${s}` }));
  }
  if (has("一盃口")) {
    // 三色・一通と組み合わせる場合は既存の順子を1つ複製すると面子が足りる
    const existing = melds.filter((m) => m.kind === 'shuntsu');
    if (existing.length > 0 && (melds.length >= 3 || Math.random() < 0.6)) {
      add({ ...pick(existing) });
    } else {
      const m = pickOrFail(shuntsuC);
      add({ ...m }); add({ ...m });
    }
  }
  if (has("三色同刻")) {
    const n = pickOrFail([1, 2, 3, 4, 5, 6, 7, 8, 9].filter((k) => NUM_SUITS.every((s) => meldOk({ kind: 'koutsu', tile: `${k}${s}` }, prof))));
    NUM_SUITS.forEach((s) => add({ kind: 'koutsu', tile: `${n}${s}` }));
  }
  if (has("大三元")) DRAGON_TILES.forEach((t) => add({ kind: 'koutsu', tile: t }));
  if (has("小三元")) {
    const dragons = shuffle(DRAGON_TILES);
    add({ kind: 'koutsu', tile: dragons[0] });
    add({ kind: 'koutsu', tile: dragons[1] });
    head = dragons[2];
  }
  if (has("大四喜")) WIND_TILES.forEach((t) => add({ kind: 'koutsu', tile: t }));
  if (has("小四喜")) {
    const winds = shuffle(WIND_TILES);
    winds.slice(0, 3).forEach((t) => add({ kind: 'koutsu', tile: t }));
    head = winds[3];
  }
  if (has("役牌") && !melds.some((m) => DRAGON_TILES.includes(m.tile))) {
    add({ kind: 'koutsu', tile: pickOrFail(DRAGON_TILES.filter((t) => meldOk({ kind: 'koutsu', tile: t }, prof))) });
  }

  // --- 暗刻・槓子の個数 ---
  const ensureKoutsu = (count: number, mark: (m: Meld) => void, usable: (m: Meld) => boolean, preferYaochu = false) => {
    for (const m of shuffle(melds.filter((x) => x.kind === 'koutsu' && usable(x))).slice(0, count)) {
      mark(m);
      count--;
    }
    for (; count > 0; count--) {
      const free = koutsuC.filter((c) => !melds.some((m) => m.kind === 'koutsu' && m.tile === c.tile));
      const yaochu = free.filter((c) => isYaochu(c.tile));
      const m = { ...pickOrFail(preferYaochu && yaochu.length > 0 ? yaochu : free) };
      add(m);
      mark(m);
    }
  };
  const ankouNeed = has("四暗刻") ? 4 : has("三暗刻") ? 3 : 0;
  ensureKoutsu(ankouNeed, (m) => { m.concealed = true; }, () => true);
  const kanNeed = has("四槓子") ? 4 : has("三槓子") ? 3 : 0;
  ensureKoutsu(kanNeed, (m) => {
    m.naki = m.concealed || prof.menzenOnly || Math.random() < 0.5 ? 'ankan' : 'minkan';
  }, (m) => !m.naki, preferYaochuKan);

  // --- 指定された鳴き ---
  for (const n of naki) {
    if (n === 'chi') {
      if (prof.menzenOnly) fail();
      const c = melds.filter((m) => m.kind === 'shuntsu' && !m.naki);
      if (c.length > 0) pick(c).naki = 'chi';
      else { const m = { ...pickOrFail(shuntsuC), naki: 'chi' as const }; add(m); }
    } else {
      if (n !== 'ankan' && prof.menzenOnly) fail();
      const isKan = n === 'ankan' || n === 'minkan';
      ensureKoutsu(1, (m) => { m.naki = n; }, (m) => !m.naki && (n === 'ankan' || !m.concealed), isKan && preferYaochuKan);
    }
  }

  // --- 残りの面子をランダムに埋める ---
  while (melds.length < 4) {
    const wantShuntsu = prof.allShuntsu || (!prof.allKoutsu && Math.random() < 0.6);
    const primary = wantShuntsu ? shuntsuC : koutsuC;
    const secondary = wantShuntsu ? koutsuC : shuntsuC;
    add({ ...pickOrFail(primary.length > 0 ? primary : secondary) });
  }

  // --- 雀頭 ---
  if (head === null) {
    const heads = ALL_TILES.filter(prof.headOk);
    const hasHonor = melds.some((m) => isHonor(m.tile));
    const honorHeads = heads.filter(isHonor);
    head = prof.needHonor && !hasHonor ? pickOrFail(honorHeads) : pickOrFail(heads);
  }
  const headFixed = has("小三元") || has("小四喜");
  if (!headFixed && !prof.headOk(head)) fail();
  return { head, headFixed, melds };
};

// 和了牌の位置（＝待ちの形）を決める
type WinChoice = { type: WaitKind; winTile: string; meldIndex: number | null; forceTsumo: boolean };

const chooseWait = (hand: Hand, prof: Profile, waitTypes: WaitKind[]): WinChoice | null => {
  const closed = hand.melds.map((m, i) => ({ m, i })).filter(({ m }) => !m.naki);
  for (const type of shuffle(waitTypes)) {
    if (type === 'tanki') return { type, winTile: hand.head, meldIndex: null, forceTsumo: false };
    if (type === 'shanpon') {
      const c = closed.filter(({ m }) => m.kind === 'koutsu');
      if (c.length === 0) continue;
      const free = c.filter(({ m }) => !m.concealed);
      // 暗刻が必要な刻子でロンすると明刻になるため、その場合はツモにする
      const { m, i } = pick(free.length > 0 ? free : c);
      return { type, winTile: m.tile, meldIndex: i, forceTsumo: !!m.concealed };
    }
    if (type === 'ryanmen') {
      // 順子の端の牌でアガる（中央だとカンチャン、12/89残りだとペンチャンになるため避ける）
      const options: WinChoice[] = [];
      for (const { m, i } of closed.filter(({ m }) => m.kind === 'shuntsu')) {
        const n = parseInt(m.tile[0], 10), s = m.tile[1];
        if (n <= 6) options.push({ type, winTile: `${n}${s}`, meldIndex: i, forceTsumo: false });
        if (n >= 2) options.push({ type, winTile: `${n + 2}${s}`, meldIndex: i, forceTsumo: false });
      }
      if (options.length > 0) return pick(options);
      continue;
    }
    if (type === 'nobetan') {
      // 4連続形（例: 2345で2-5待ち）。順子の隣の牌を雀頭にして、その牌でアガる
      const options: { winTile: string; meldIndex: number }[] = [];
      for (const { m, i } of closed.filter(({ m }) => m.kind === 'shuntsu')) {
        const n = parseInt(m.tile[0], 10), s = m.tile[1];
        for (const k of [n - 1, n + 3]) {
          const t = `${k}${s}`;
          if (k >= 1 && k <= 9 && (hand.headFixed ? t === hand.head : prof.headOk(t))) options.push({ winTile: t, meldIndex: i });
        }
      }
      if (options.length === 0) continue;
      const o = pick(options);
      hand.head = o.winTile;
      return { type, winTile: o.winTile, meldIndex: null, forceTsumo: false };
    }
  }
  return null;
};

type Candidate = { riichiInput: string; tiles: string; suffix: string };

// 鳴いた面子の表示（横向きの牌に「-」を付ける）。誰から鳴いたかで横向きの位置を変える
//   チー: 上家から。鳴いた牌（3枚のどれか）を左端に横向き
//   ポン・明槓: 上家=左端 / 対面=中央 / 下家=右端
const formatCalledMeld = (m: Meld, tiles: string[]): string => {
  const s = m.tile[1];
  let order = tiles;
  let side = 0;
  if (m.naki === 'chi') {
    const called = pick(tiles);
    order = [called, ...tiles.filter((t, i) => i !== tiles.indexOf(called))];
  } else {
    side = pick([0, 1, tiles.length - 1]);
  }
  const before = order.slice(0, side + 1).map((t) => t[0]).join('');
  const after = order.slice(side + 1).map((t) => t[0]).join('');
  return `${before}${s}-${after ? `${after}${s}` : ''}`;
};

// 手牌を問題表示用・riichiライブラリ入力用の文字列にする
const renderHand = (hand: Hand, win: WinChoice, isTsumo: boolean): Candidate | null => {
  const all = [hand.head, hand.head, ...hand.melds.flatMap(meldTiles)];
  if (maxSameTile(all) > 4) return null;

  const closed: string[] = [hand.head, hand.head];
  let nakiInput = '', nakiVisual = '';
  hand.melds.forEach((m) => {
    const tiles = meldTiles(m);
    const s = m.tile[1];
    const nums = tiles.map((t) => t[0]).join('');
    if (!m.naki) { closed.push(...tiles); return; }
    if (m.naki === 'ankan') {
      // riichiライブラリの仕様: 暗槓は「同じ牌2桁」で表す（4桁だと明槓扱い）。表示は両端を伏せ牌にする
      nakiInput += `+${nums.slice(0, 2)}${s}`;
      nakiVisual += `　0z${nums.slice(0, 2)}${s}0z`;
    } else {
      nakiInput += `+${nums}${s}`;
      nakiVisual += `　${formatCalledMeld(m, tiles)}`;
    }
  });
  const winIdx = closed.indexOf(win.winTile);
  if (winIdx === -1) return null;
  closed.splice(winIdx, 1);

  // 両面・ノベタンは本当に2種以上の待ちになっているか（反対側の牌を4枚使い切っていると単騎と同じになる）
  if (win.type === 'ryanmen' || win.type === 'nobetan') {
    const used = tilesToCounts(all);
    used[tileToIndex(win.winTile)]--;
    const waits = calculateWaits(closed).filter((t) => used[tileToIndex(t)] < 4);
    if (waits.length < 2) return null;
  }

  const closedStr = formatTilesArray(closed);
  // riichiライブラリの仕様: アガリ牌を素で連結=ツモ、"+アガリ牌"で区切る=ロン
  const riichiInput = closedStr + (isTsumo ? win.winTile : `+${win.winTile}`) + nakiInput;
  return { riichiInput, tiles: closedStr + nakiVisual, suffix: `${win.winTile} ${isTsumo ? 'ツモ' : 'ロン'}` };
};

// 七対子（使える牌の条件つき）
const buildChiitoi = (prof: Profile): { tiles: string[]; win: string } => {
  const pool = ALL_TILES.filter(prof.tileOk);
  const pairs = shuffle(pool).slice(0, 7);
  if (pairs.length < 7) fail();
  if (prof.needHonor && !pairs.some(isHonor)) fail();
  const win = pick(pairs);
  const tiles = pairs.flatMap((t) => [t, t]);
  tiles.splice(tiles.indexOf(win), 1);
  return { tiles, win };
};

// 国士無双: 半分は十三面待ち、半分は単騎待ち
const buildKokushi = (): { tiles: string[]; win: string } => {
  if (Math.random() < 0.5) return { tiles: [...YAOCHUU_TILES], win: pick(YAOCHUU_TILES) };
  const win = pick(YAOCHUU_TILES);
  const rest = YAOCHUU_TILES.filter((t) => t !== win);
  return { tiles: [...rest, pick(rest)], win };
};

// 九蓮宝燈: 半分は純正形（1112345678999の九面待ち）、半分は1つ欠けた単騎形
const buildChuuren = (): { tiles: string[]; win: string } => {
  const s = pick(NUM_SUITS);
  const base = [1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9];
  if (Math.random() < 0.5) return { tiles: base.map((n) => `${n}${s}`), win: `${randInt(1, 9)}${s}` };
  const missing = randInt(2, 8);
  const present = base.filter((n) => n !== missing);
  return { tiles: [...present, pick([2, 3, 4, 5, 6, 7, 8].filter((n) => n !== missing))].map((n) => `${n}${s}`), win: `${missing}${s}` };
};

const specialCandidate = (tiles: string[], win: string): Candidate => {
  const isTsumo = Math.random() < 0.5;
  const str = formatTilesArray(tiles);
  return { riichiInput: str + (isTsumo ? win : `+${win}`), tiles: str, suffix: `${win} ${isTsumo ? 'ツモ' : 'ロン'}` };
};

const CHIITOI_FRIENDLY = ["断么九", "混一色", "清一色", "混老頭", "字一色"];

// 1回分の候補を作る（条件に合わなければ BuildFailed）
// おまかせ鳴き: 3割強は門前、それ以外はチー・ポン中心に1〜3個
const randomNaki = (menzenOnly: boolean): NakiKind[] => {
  if (Math.random() < 0.35) return [];
  if (menzenOnly) return Math.random() < 0.4 ? ['ankan'] : [];
  const count = pick([1, 1, 1, 2, 2, 3]);
  return Array.from({ length: count }, () => pick(['chi', 'chi', 'chi', 'pon', 'pon', 'pon', 'minkan', 'ankan', 'ankan'] as const));
};

const nakiModeOf = (o: ScoreOptions) =>
  o.nakiMode ?? ((o.scoreNakiTypes?.length ?? 0) > 0 || (o.scoreNakiPatterns?.length ?? 0) > 0 ? "required" : "none");
const requiredNaki = (o: ScoreOptions): NakiKind[] =>
  o.scoreNakiPatterns && o.scoreNakiPatterns.length > 0 ? pick(o.scoreNakiPatterns) : o.scoreNakiTypes ?? [];

const buildCandidate = (targets: string[], options: ScoreOptions): Candidate => {
  const nakiMode = nakiModeOf(options);
  const naki = nakiMode === "required" ? requiredNaki(options)
    : nakiMode === "random" ? randomNaki(targets.some((y) => MENZEN_ONLY.includes(y))) : [];
  const waitTypes: WaitKind[] = options.waitTypes && options.waitTypes.length > 0
    ? options.waitTypes : ["tanki", "ryanmen", "shanpon", "nobetan"];

  if (targets.includes("国士無双")) { const k = buildKokushi(); return specialCandidate(k.tiles, k.win); }
  if (targets.includes("九蓮宝燈")) { const c = buildChuuren(); return specialCandidate(c.tiles, c.win); }

  const prof = buildProfile(targets);
  const chiitoiOk = (nakiMode !== "required" || naki.length === 0) && waitTypes.includes("tanki") && targets.every((y) => CHIITOI_FRIENDLY.includes(y));
  const useChiitoi = targets.includes("七対子")
    || (chiitoiOk && targets.length > 0 && Math.random() < (targets.includes("混老頭") ? 0.4 : 0.2));
  if (useChiitoi) { const c = buildChiitoi(prof); return specialCandidate(c.tiles, c.win); }

  const hand = buildHand(targets, prof, naki, options.preferYaochuKan);
  const allowed = targets.includes("平和") ? waitTypes.filter((w) => w === 'ryanmen') : waitTypes;
  const win = chooseWait(hand, prof, allowed) ?? fail();

  // 対々和系は全部暗刻だと四暗刻（役満）になりやすいので、四暗刻狙いでなければ1つポンにする
  if (prof.allKoutsu && !prof.menzenOnly && !targets.includes("四暗刻") && !hand.melds.some((m) => m.naki && m.naki !== 'ankan')
    && Math.random() < 0.7) {
    const c = hand.melds.filter((m, i) => !m.naki && !m.concealed && i !== win.meldIndex);
    if (c.length > 0) pick(c).naki = 'pon';
  }

  const isTsumo = win.forceTsumo || Math.random() < 0.5;
  return renderHand(hand, win, isTsumo) ?? fail();
};

type RiichiResult = {
  error?: boolean; isAgari?: boolean; ten: number; han: number; fu: number; yakuman: number;
  yaku: Record<string, string>; name: string; ko: number[];
};

const yakuMatches = (yakuNames: string[], filter: string[], mode: "or" | "and") => {
  const hit = (y: string) => yakuNames.some((name) => name.includes(y));
  return mode === "or" ? filter.some(hit) : filter.every(hit);
};

// 申告形式の点数（子のロン: 3900 / 子のツモ: 1000・2000）
const formatPoints = (r: RiichiResult, isTsumo: boolean) =>
  isTsumo ? `${r.ko[1]}・${r.ko[0]}` : `${r.ten}`;

export const generateScoreProblem = (options: ScoreOptions): GeneratedProblem => {
  const ruleInput = { ...options, scoreNakiTypes: nakiModeOf(options) === "required" ? options.scoreNakiTypes : [] };
  const conflict = describeScoreConflict(ruleInput);
  if (conflict) throw new Error(conflict);

  const mode = options.yakuFilterMode ?? "or";
  const filter = options.yakuFilter;
  // ORのときは、今の設定で成立しうる役だけを狙う
  const orTargets = filter.filter((y) => yakuIssue(y, ruleInput) === null);
  const startedAt = Date.now();

  for (let attempts = 0; withinBudget(startedAt, attempts); attempts++) {
    // ORなら毎回どれか1つの役を狙う。ANDなら全部
    const targets = filter.length === 0 ? [] : mode === "or" ? [pick(orTargets)] : filter;
    let cand: Candidate;
    try {
      cand = buildCandidate(targets, options);
    } catch (e) {
      if (e instanceof BuildFailed) continue;
      throw e;
    }

    const riichi = new Riichi(cand.riichiInput);
    riichi.disableWyakuman(); // 純正九蓮宝燈・国士十三面・四暗刻単騎なども役満（1倍）として扱う
    const r = riichi.calc() as RiichiResult;
    if (r.error || !r.isAgari || !r.ten) continue;
    const yakuNames = Object.keys(r.yaku ?? {});
    if (yakuNames.length === 0) continue;
    const isYakuman = r.yakuman > 0;
    if (r.yakuman > 1) continue; // 役満の複合は出題しない

    // 役満は符・翻の範囲の対象外
    if (!isYakuman && (r.fu < options.minFu || r.fu > options.maxFu)) continue;
    if (!isYakuman && (r.han < options.minHan || r.han > options.maxHan)) continue;
    if (filter.length > 0 && !yakuMatches(yakuNames, filter, mode)) continue;
    // 役を指定していないときに役満が出ると難易度が跳ねるので避ける
    if (filter.length === 0 && isYakuman) continue;

    const isTsumo = cand.suffix.endsWith('ツモ');
    const answer = isYakuman
      ? `${formatPoints(r, isTsumo)}点（役満　${yakuNames.join(', ')}）`
      : `${formatPoints(r, isTsumo)}点（${r.fu}符${r.han}翻${r.name ? `・${r.name}` : ''}　${yakuNames.join(', ')}）`;
    return { tiles: cand.tiles, suffix: cand.suffix, answer };
  }

  throw new Error("条件を満たす問題が見つかりませんでした。条件（役・符・翻・鳴き）を緩めてお試しください。");
};
