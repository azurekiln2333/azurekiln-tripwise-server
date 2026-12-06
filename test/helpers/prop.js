'use strict';

/**
 * 零依赖属性测试工具：可复现的随机生成 + 失败时缩短反例 + 小范围穷举。
 *
 * - 种子：PROP_SEED 环境变量（默认按属性名派生），失败信息里打印种子与最短反例，可原样重放。
 * - 次数：PROP_RUNS 覆盖每个属性的默认次数（CI 用默认值，本地可加大）。
 * - 生成器是 (rng) => value 的函数；组合子只用这里导出的几个，保持反例可读。
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

const gen = {
  int: (min, max) => (rng) => min + Math.floor(rng() * (max - min + 1)),
  bool: () => (rng) => rng() < 0.5,
  oneOf: (...values) => (rng) => values[Math.floor(rng() * values.length)],
  // 带权选择：[[权重, 生成器或值], ...]
  frequency: (...pairs) => (rng) => {
    const total = pairs.reduce((sum, [weight]) => sum + weight, 0);
    let pick = rng() * total;
    for (const [weight, value] of pairs) {
      pick -= weight;
      if (pick < 0) return typeof value === 'function' ? value(rng) : value;
    }
    const last = pairs[pairs.length - 1][1];
    return typeof last === 'function' ? last(rng) : last;
  },
  array: (item, maxLength = 20, minLength = 0) => (rng) => {
    const length = minLength + Math.floor(rng() * (maxLength - minLength + 1));
    return Array.from({ length }, () => item(rng));
  },
  string: (alphabet = 'abcxyz019-_.@ ', maxLength = 12) => (rng) => {
    const length = Math.floor(rng() * (maxLength + 1));
    let out = '';
    for (let i = 0; i < length; i += 1) out += alphabet[Math.floor(rng() * alphabet.length)];
    return out;
  },
  record: (shape) => (rng) => Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, value(rng)])),
  // 任意 JSON 值（深度受限），用于“任何输入都不崩溃”类属性。
  json: (depth = 3) => (rng) => {
    const scalar = gen.oneOf(null, true, false, 0, -1, 1.5, 2 ** 53, '', 'x', '0', 'null', '__proto__', '<script>');
    if (depth <= 0) return scalar(rng);
    return gen.frequency(
      [4, scalar],
      [1, (r) => gen.array(gen.json(depth - 1), 4)(r)],
      [1, (r) => Object.fromEntries(gen.array(gen.oneOf('a', 'sub', 'exp', 'iss', 'email', 'constructor'), 4)(r).map((key) => [key, gen.json(depth - 1)(r)]))],
    )(rng);
  },
};

// 缩短：对数组反复尝试删掉一段/一个元素，保留仍失败的最短版本。
async function shrinkArray(value, fails) {
  let current = value;
  let improved = true;
  while (improved && current.length) {
    improved = false;
    for (let size = Math.ceil(current.length / 2); size >= 1 && !improved; size = Math.floor(size / 2)) {
      for (let start = 0; start + size <= current.length; start += 1) {
        const candidate = [...current.slice(0, start), ...current.slice(start + size)];
        if (await fails(candidate)) { current = candidate; improved = true; break; }
      }
    }
  }
  return current;
}

/**
 * 运行属性：property(value, rng) 抛错或返回 false 视为失败。
 * 失败时若值是数组则自动缩短，最后抛出含种子与最短反例的错误。
 */
async function check(name, generator, property, { runs = 200, seed } = {}) {
  const total = Number(process.env.PROP_RUNS) || runs;
  const baseSeed = Number(process.env.PROP_SEED) || seed || hashSeed(name);
  for (let run = 0; run < total; run += 1) {
    const runSeed = (baseSeed + run) >>> 0;
    const value = generator(mulberry32(runSeed));
    const failure = await attempt(property, value, runSeed);
    if (!failure) continue;
    let smallest = value;
    if (Array.isArray(value)) smallest = await shrinkArray(value, async (candidate) => Boolean(await attempt(property, candidate, runSeed)));
    const finalFailure = (await attempt(property, smallest, runSeed)) || failure;
    const error = new Error(`property "${name}" failed (PROP_SEED=${runSeed}, run ${run + 1}/${total})\n`
      + `counterexample: ${safeJson(smallest)}\n${finalFailure.message}`);
    error.counterexample = smallest;
    error.cause = finalFailure;
    throw error;
  }
  return total;
}

async function attempt(property, value, runSeed) {
  try {
    const result = await property(structuredClone(value), mulberry32(runSeed ^ 0x9E3779B9));
    return result === false ? new Error('property returned false') : null;
  } catch (error) { return error; }
}

/**
 * 穷举长度 ≤ depth 的所有操作序列（字母表 ops），按长度从短到长对每个序列从零重放 property。
 * 全部通过即“k 步内成立”的有界证明；失败时抛出的 counterexample 是最短反例。返回检查过的序列数。
 */
async function exhaust(name, ops, depth, property) {
  let checked = 0;
  for (let length = 0; length <= depth; length += 1) {
    const indexes = new Array(length).fill(0);
    for (;;) {
      const sequence = indexes.map((index) => ops[index]);
      checked += 1;
      const failure = await attempt(property, sequence, 0);
      if (failure) {
        const error = new Error(`invariant "${name}" violated after ${length} step(s)\n`
          + `counterexample: ${safeJson(sequence)}\n${failure.message}`);
        error.counterexample = sequence;
        throw error;
      }
      let position = length - 1;
      while (position >= 0 && indexes[position] === ops.length - 1) { indexes[position] = 0; position -= 1; }
      if (position < 0) break;
      indexes[position] += 1;
    }
  }
  return checked;
}

function safeJson(value) {
  try { return JSON.stringify(value); } catch (_) { return String(value); }
}

module.exports = { gen, check, exhaust, mulberry32, hashSeed, shrinkArray };
