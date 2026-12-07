'use strict';

/**
 * 显式状态模型检查：广度优先 + 状态去重。
 *
 * 从初始状态出发，对每个可达状态尝试 ops() 给出的全部操作，直到不再出现新状态（不动点）
 * 或达到 maxStates。到达不动点时，结论覆盖“任意步数”的全部可达状态，而不只是 k 步以内；
 * 每个被违反的不变量给出最短的操作序列（广度优先保证）。
 *
 * 操作直接调用真实模块；状态切换用调用方提供的 snapshot()/restore()。key() 把状态映射成
 * 只含与不变量相关字段的字符串，两个 key 相同的状态必须对所有操作表现一致。
 */
async function explore({ snapshot, restore, key, ops, invariants, maxStates = 200000 }) {
  const started = Date.now();
  const rootKey = key();
  const seen = new Map([[rootKey, { parent: null, label: null }]]);
  const queue = [{ snap: snapshot(), id: rootKey }];
  const violations = {};
  let transitions = 0;
  let truncated = false;

  const trace = (id) => {
    const steps = [];
    for (let node = seen.get(id); node && node.parent !== null; node = seen.get(node.parent)) steps.unshift(node.label);
    return steps;
  };
  const checkAll = (id) => {
    for (const [name, check] of Object.entries(invariants)) {
      if (violations[name]) continue;
      const result = check();
      if (result !== true) violations[name] = { steps: trace(id), detail: typeof result === 'string' ? result : '' };
    }
  };

  checkAll(rootKey);
  for (let head = 0; head < queue.length; head += 1) {
    const { snap, id } = queue[head];
    queue[head] = null;
    restore(snap);
    const list = await ops();
    for (const op of list) {
      restore(snap);
      transitions += 1;
      try {
        await op.run();
      } catch (error) {
        const name = `operation does not throw (${op.label})`;
        if (!violations[name]) violations[name] = { steps: [...trace(id), op.label], detail: String(error && error.stack || error) };
        continue;
      }
      const next = key();
      if (seen.has(next)) continue;
      if (seen.size >= maxStates) { truncated = true; continue; }
      seen.set(next, { parent: id, label: op.label });
      checkAll(next);
      queue.push({ snap: snapshot(), id: next });
    }
  }
  return { states: seen.size, transitions, complete: !truncated, violations, ms: Date.now() - started };
}

module.exports = { explore };
