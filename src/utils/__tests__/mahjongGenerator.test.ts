import { describe, it, expect } from "vitest";
import Riichi from "riichi";
import {
  generateScoreProblem, generateWaitProblem, scorePresetToOptions, waitPresetToOptions,
  parseTilesString, calculateWaits, formatAnswerTiles,
  type ScoreOptions, type GeneratedProblem,
} from "../mahjongGenerator";
import { describeScoreConflict, YAKUMAN, type NakiKind, type WaitKind } from "../mahjongScoreRules";

// ---------------------------------------------------------------------
// 検証ヘルパー
// ---------------------------------------------------------------------

const NORMAL_YAKU = [
  "役牌", "一盃口", "二盃口", "三色同順", "三色同刻", "一気通貫", "対々和", "三暗刻", "三槓子", "小三元",
  "断么九", "平和", "七対子", "混一色", "清一色", "混全帯么九", "純全帯么九", "混老頭",
];
const ALL_WAITS: WaitKind[] = ["tanki", "nobetan", "ryanmen", "shanpon"];

const custom = (o: Partial<ScoreOptions>): ScoreOptions => ({
  mode: "custom", presetLevel: 1, yakuFilter: [], yakuFilterMode: "or",
  minFu: 0, maxFu: 999, minHan: 1, maxHan: 99, waitTypes: ALL_WAITS, ...o,
});

type ParsedMeld = { type: NakiKind; tiles: string[]; display: string };
type ParsedScore = { closed: string[]; melds: ParsedMeld[]; win: string; isTsumo: boolean };

// 問題の表示文字列（例: "234m55p　5m-46m　0z11z0z" + "3m ロン"）を分解する
const parseScoreProblem = (p: GeneratedProblem): ParsedScore => {
  const [closedPart, ...meldParts] = p.tiles.split("　");
  const [win, how] = p.suffix.split(" ");
  const melds = meldParts.map((display): ParsedMeld => {
    if (display.startsWith("0z") && display.endsWith("0z")) {
      const inner = parseTilesString(display.slice(2, -2));
      expect(inner).toHaveLength(2);
      expect(inner[0]).toBe(inner[1]);
      return { type: "ankan", tiles: [inner[0], inner[0], inner[0], inner[0]], display };
    }
    expect(display.match(/-/g)).toHaveLength(1); // 横向きの牌はちょうど1枚
    const tiles = parseTilesString(display.replace("-", ""));
    const same = tiles.every((t) => t === tiles[0]);
    if (tiles.length === 4) { expect(same).toBe(true); return { type: "minkan", tiles, display }; }
    expect(tiles).toHaveLength(3);
    if (same) return { type: "pon", tiles, display };
    const nums = tiles.map((t) => Number(t[0])).sort((a, b) => a - b);
    expect(new Set(tiles.map((t) => t[1])).size).toBe(1);
    expect(nums[1] - nums[0]).toBe(1);
    expect(nums[2] - nums[1]).toBe(1);
    return { type: "chi", tiles, display };
  });
  return { closed: parseTilesString(closedPart), melds, win, isTsumo: how === "ツモ" };
};

const countTiles = (tiles: string[]) => {
  const c: Record<string, number> = {};
  for (const t of tiles) c[t] = (c[t] ?? 0) + 1;
  return c;
};

// 表示されている手牌だけから点数を計算し直して、解答と一致するか・手牌として正しいかを確かめる
const verifyScoreProblem = (p: GeneratedProblem) => {
  const h = parseScoreProblem(p);
  expect(h.closed.length + 1 + h.melds.length * 3).toBe(14);
  const all = [...h.closed, h.win, ...h.melds.flatMap((m) => m.tiles)];
  for (const [tile, n] of Object.entries(countTiles(all))) expect(n, `${tile} が5枚以上: ${p.tiles}`).toBeLessThanOrEqual(4);

  const closedStr = h.closed.join("");
  const nakiStr = h.melds.map((m) => {
    const s = m.tiles[0][1];
    const nums = m.tiles.map((t) => t[0]).sort().join("");
    return m.type === "ankan" ? `+${nums.slice(0, 2)}${s}` : `+${nums}${s}`;
  }).join("");
  const riichi = new Riichi(closedStr + (h.isTsumo ? h.win : `+${h.win}`) + nakiStr);
  riichi.disableWyakuman();
  const r = riichi.calc();
  expect(r.isAgari, `アガリ形でない: ${p.tiles} ${p.suffix}`).toBe(true);
  expect(r.yakuman, "役満の複合は出題しない").toBeLessThanOrEqual(1);
  const points = h.isTsumo ? `${r.ko[1]}・${r.ko[0]}点` : `${r.ten}点`;
  expect(p.answer.startsWith(points), `${p.tiles} ${p.suffix} → ${p.answer}（再計算: ${points}）`).toBe(true);
  return { parsed: h, result: r };
};

const answerYaku = (answer: string) => answer.replace(/^.*?（/, "").replace(/）$/, "");
const fuHan = (answer: string) => {
  const m = answer.match(/（(\d+)符(\d+)翻/);
  return m ? { fu: Number(m[1]), han: Number(m[2]) } : null;
};

const repeat = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);

// ---------------------------------------------------------------------
// 点数計算問題
// ---------------------------------------------------------------------

describe("点数計算: プリセット", () => {
  it.each([1, 2, 3] as const)("Lv.%i は条件を満たす問題を毎回生成できる", (lv) => {
    for (let i = 0; i < 25; i++) {
      const o = scorePresetToOptions(lv);
      const p = generateScoreProblem(o);
      verifyScoreProblem(p);
      const fh = fuHan(p.answer);
      if (fh) {
        expect(fh.fu).toBeGreaterThanOrEqual(o.minFu);
        expect(fh.fu).toBeLessThanOrEqual(o.maxFu);
        expect(fh.han).toBeGreaterThanOrEqual(o.minHan);
        expect(fh.han).toBeLessThanOrEqual(o.maxHan);
      }
    }
  });

  it("Lv.1 は平和か七対子", () => {
    for (const p of repeat(25, () => generateScoreProblem(scorePresetToOptions(1)))) {
      expect(answerYaku(p.answer)).toMatch(/平和|七対子/);
    }
  });

  it("Lv.2 は門前と鳴きの両方が出る", () => {
    const problems = repeat(80, () => generateScoreProblem(scorePresetToOptions(2)));
    expect(problems.some((p) => !p.tiles.includes("　"))).toBe(true);
    expect(problems.some((p) => p.tiles.includes("-"))).toBe(true);
  });

  it("Lv.3 は槓子の数・種類がばらつく", () => {
    const shapes = new Set(repeat(60, () => {
      const h = parseScoreProblem(generateScoreProblem(scorePresetToOptions(3)));
      return h.melds.map((m) => m.type).sort().join("+");
    }));
    expect(shapes.size).toBeGreaterThanOrEqual(3);
  });
});

describe("点数計算: 役を1つ指定", () => {
  it.each([...NORMAL_YAKU, ...YAKUMAN])("%s を含む問題を生成できる", (yaku) => {
    for (let i = 0; i < 12; i++) {
      const p = generateScoreProblem(custom({ yakuFilter: [yaku] }));
      verifyScoreProblem(p);
      expect(answerYaku(p.answer)).toContain(yaku);
      if (YAKUMAN.includes(yaku)) expect(p.answer).toContain("役満");
    }
  });

  it("OR指定はどれか1つを含み、複数の役が出題される", () => {
    const filter = ["三色同順", "一気通貫", "混一色"];
    const seen = new Set<string>();
    for (const p of repeat(40, () => generateScoreProblem(custom({ yakuFilter: filter })))) {
      verifyScoreProblem(p);
      const hit = filter.filter((y) => answerYaku(p.answer).includes(y));
      expect(hit.length).toBeGreaterThan(0);
      hit.forEach((y) => seen.add(y));
    }
    expect(seen.size).toBe(filter.length);
  });
});

describe("点数計算: 役を2つAND指定", () => {
  const pairs: [string, string][] = [];
  for (let i = 0; i < NORMAL_YAKU.length; i++) {
    for (let j = i + 1; j < NORMAL_YAKU.length; j++) pairs.push([NORMAL_YAKU[i], NORMAL_YAKU[j]]);
  }
  const options = (a: string, b: string) => custom({ yakuFilter: [a, b], yakuFilterMode: "and" });
  const compatible = pairs.filter(([a, b]) => describeScoreConflict(options(a, b)) === null);
  const incompatible = pairs.filter(([a, b]) => describeScoreConflict(options(a, b)) !== null);

  it.each(compatible)("%s + %s を同時に含む問題を生成できる", (a, b) => {
    for (let i = 0; i < 4; i++) {
      const p = generateScoreProblem(options(a, b));
      verifyScoreProblem(p);
      expect(answerYaku(p.answer)).toContain(a);
      expect(answerYaku(p.answer)).toContain(b);
    }
  });

  it.each(incompatible)("%s + %s は成立しない理由を示してエラーにする", (a, b) => {
    expect(() => generateScoreProblem(options(a, b))).toThrow(/同時に成立しません|門前限定|面子|指定できません/);
  });
});

describe("点数計算: 鳴きの指定", () => {
  const cases: NakiKind[][] = [
    ["chi"], ["pon"], ["minkan"], ["ankan"],
    ["chi", "pon"], ["chi", "chi"], ["pon", "pon"], ["ankan", "ankan"], ["pon", "minkan"], ["chi", "ankan"],
    ["chi", "pon", "minkan"],
  ];
  it.each(cases.map((c) => [c.join("+"), c] as const))("%s を必ず含む", (_, naki) => {
    for (let i = 0; i < 12; i++) {
      const p = generateScoreProblem(custom({ nakiMode: "required", scoreNakiTypes: naki }));
      const types = parseScoreProblem(p).melds.map((m) => m.type);
      verifyScoreProblem(p);
      for (const n of Array.from(new Set(naki))) {
        expect(types.filter((t) => t === n).length).toBeGreaterThanOrEqual(naki.filter((x) => x === n).length);
      }
    }
  });

  it("役と鳴きを組み合わせられる（混一色+ポン、三色同順+チー、三槓子）", () => {
    for (const o of [
      custom({ yakuFilter: ["混一色"], nakiMode: "required", scoreNakiTypes: ["pon"] }),
      custom({ yakuFilter: ["三色同順"], nakiMode: "required", scoreNakiTypes: ["chi"] }),
      custom({ yakuFilter: ["三槓子"] }),
      custom({ yakuFilter: ["断么九"], nakiMode: "required", scoreNakiTypes: ["ankan"] }),
    ]) {
      for (let i = 0; i < 8; i++) verifyScoreProblem(generateScoreProblem(o));
    }
  });

  it("門前のみ（none）は鳴きを含まない（暗槓は役の都合でのみ出る）", () => {
    for (const p of repeat(40, () => generateScoreProblem(custom({ nakiMode: "none" })))) {
      expect(p.tiles).not.toContain("-");
    }
  });

  it("おまかせ（random）はチー・ポン・明槓・暗槓・門前がすべて出て、横向きの位置もばらつく", () => {
    const types = new Set<string>();
    const ponSide = new Set<number>();
    const chiCalled = new Set<number>();
    let closedOnly = 0;
    for (let i = 0; i < 300; i++) {
      const p = generateScoreProblem(custom({ nakiMode: "random" }));
      const h = verifyScoreProblem(p).parsed;
      if (h.melds.length === 0) closedOnly++;
      for (const m of h.melds) {
        types.add(m.type);
        const flat = m.display.replace(/([0-9]+)([mpsz])/g, (_, d: string, s: string) => d.split("").map((x) => x + s).join(""));
        const side = flat.replace(/[0-9][mpsz]/g, "x").indexOf("-") - 1; // 何枚目が横向きか
        if (m.type === "pon") ponSide.add(side);
        if (m.type === "chi") {
          const nums = m.tiles.map((t) => Number(t[0])).sort();
          chiCalled.add(Number(flat[0]) - nums[0]); // 鳴いた牌が順子の何番目か
        }
      }
    }
    expect(Array.from(types).sort()).toEqual(["ankan", "chi", "minkan", "pon"]);
    expect(closedOnly).toBeGreaterThan(30);
    expect(ponSide.size).toBe(3);
    expect(chiCalled.size).toBe(3);
  });
});

describe("点数計算: 待ちの形", () => {
  it.each(ALL_WAITS)("%s のみ指定でも生成でき、アガリ牌が待ちに含まれる", (w) => {
    for (let i = 0; i < 20; i++) {
      const p = generateScoreProblem(custom({ waitTypes: [w] }));
      const h = verifyScoreProblem(p).parsed;
      const waits = calculateWaitsWithMelds(h);
      expect(waits).toContain(h.win);
      if (w === "ryanmen" || w === "nobetan") expect(waits.length).toBeGreaterThanOrEqual(2);
    }
  });
});

// 副露を除いた手牌で待ちを計算（副露1つにつき面子1つ分を補う）
const calculateWaitsWithMelds = (h: ParsedScore) => {
  // 副露の代わりに、手牌と被らない字牌の刻子を足して13枚の形にする
  const fillers = ["1z", "2z", "3z", "4z", "5z", "6z", "7z"].filter((t) => !h.closed.includes(t) && t !== h.win);
  const hand = [...h.closed];
  h.melds.forEach((_, i) => hand.push(fillers[i], fillers[i], fillers[i]));
  return calculateWaits(hand);
};

describe("点数計算: 条件チェック", () => {
  it.each([
    [{ yakuFilter: ["清一色"], maxHan: 3 }, /最低6翻/],
    [{ yakuFilter: ["小三元"], maxHan: 3 }, /最低4翻/],
    [{ yakuFilter: ["平和"], nakiMode: "required", scoreNakiTypes: ["chi"] }, /門前限定/],
    [{ yakuFilter: ["七対子"], waitTypes: ["ryanmen"] }, /単騎/],
    [{ yakuFilter: ["平和"], waitTypes: ["tanki", "shanpon"] }, /両面/],
    [{ yakuFilter: ["平和"], minFu: 40 }, /20符/],
    [{ minFu: 50, maxFu: 30 }, /符の範囲/],
    [{ yakuFilter: ["国士無双", "大三元"], yakuFilterMode: "and" }, /役満は他の役/],
  ] as [Partial<ScoreOptions>, RegExp][])("%o は理由を示してエラー", (o, msg) => {
    expect(() => generateScoreProblem(custom(o))).toThrow(msg);
  });

  it("OR指定なら成立する役が1つでもあれば生成する（清一色 or 平和、上限3翻）", () => {
    const p = generateScoreProblem(custom({ yakuFilter: ["清一色", "平和"], maxHan: 3 }));
    expect(answerYaku(p.answer)).toContain("平和");
  });

  it("おまかせ鳴きは門前限定の役と組み合わせても失敗しない", () => {
    for (let i = 0; i < 10; i++) verifyScoreProblem(generateScoreProblem(custom({ yakuFilter: ["平和"], nakiMode: "random" })));
  });
});

// ---------------------------------------------------------------------
// 何待ち問題
// ---------------------------------------------------------------------

const verifyWaitProblem = (p: GeneratedProblem, o: { minWaits: number; maxWaits: number; chinitsu?: boolean; allow4tiles?: boolean }) => {
  const tiles = parseTilesString(p.tiles);
  expect(tiles).toHaveLength(13);
  const waits = calculateWaits(tiles);
  expect(p.answer).toBe(formatAnswerTiles(waits));
  expect(waits.length).toBeGreaterThanOrEqual(o.minWaits);
  expect(waits.length).toBeLessThanOrEqual(o.maxWaits);
  const max = Math.max(...Object.values(countTiles(tiles)));
  if (o.allow4tiles === false) expect(max).toBeLessThanOrEqual(3);
  if (o.chinitsu) expect(new Set(tiles.map((t) => t[1])).size).toBe(1);
};

describe("何待ち問題", () => {
  it.each([1, 2, 3] as const)("プリセット Lv.%i", (lv) => {
    for (let i = 0; i < 30; i++) {
      const o = waitPresetToOptions(lv);
      const p = generateWaitProblem(o);
      verifyWaitProblem(p, lv === 2 ? { minWaits: 2, maxWaits: 99 } : o);
    }
  });

  const customCases = [];
  for (let n = 1; n <= 9; n++) customCases.push({ minWaits: n, maxWaits: n, chinitsu: n >= 6, allow4tiles: false });
  customCases.push({ minWaits: 1, maxWaits: 99, chinitsu: false, allow4tiles: true });
  customCases.push({ minWaits: 5, maxWaits: 99, chinitsu: true, allow4tiles: true });

  it.each(customCases)("カスタム %o", (c) => {
    for (let i = 0; i < 10; i++) {
      const p = generateWaitProblem({ mode: "custom", presetLevel: 1, ...c });
      verifyWaitProblem(p, c);
      if (c.allow4tiles) expect(Math.max(...Object.values(countTiles(parseTilesString(p.tiles))))).toBe(4);
    }
  });

  it("待ちの形が単騎ばかりに偏らない", () => {
    const counts = repeat(100, () => calculateWaits(parseTilesString(generateWaitProblem(waitPresetToOptions(1)).tiles)).length);
    expect(counts.filter((n) => n >= 2).length).toBeGreaterThan(20);
  });

  it("最小が最大を超える設定はエラー", () => {
    expect(() => generateWaitProblem({ mode: "custom", presetLevel: 1, minWaits: 5, maxWaits: 3, chinitsu: false, allow4tiles: false })).toThrow();
  });
});
