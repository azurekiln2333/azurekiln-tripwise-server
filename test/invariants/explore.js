'use strict';

/**
 * 广度优先搜索真实模块。snapshot/restore 必须恢复完整工作集、持久层和脏记录，
 * key 的等价状态必须在所选操作字母表下行为等价。结果仅覆盖所写明的界限。
 * maxDepth 截止不是不动点；complete 只表示到达不动点，boundedComplete 表示预算内穷举完。
 */
async function explore({ snapshot, restore, key, ops, invariants, maxStates = 200000, maxDepth = Infinity }) {
  const started = Date.now();
  const rootKey = await key();
  const seen = new Map([[rootKey, { parent: null, label: null }]]);
  const queue = [{ snap: await snapshot(), id: rootKey, depth: 0 }];
  const violations = {};
  let transitions = 0;
  let truncated = false;
  let depthLimited = false;

  const trace = (id) => {
    const steps = [];
    for (let node = seen.get(id); node && node.parent !== null; node = seen.get(node.parent)) steps.unshift(node.label);
    return steps;
  };
  const checkAll = async (id) => {
    for (const [name, check] of Object.entries(invariants)) {
      if (violations[name]) continue;
      let result;
      try { result = await check(); }
      catch (error) { result = String(error && error.stack || error); }
      if (result !== true) violations[name] = { steps: trace(id), detail: typeof result === 'string' ? result : '' };
    }
  };

  await checkAll(rootKey);
  for (let head = 0; head < queue.length; head += 1) {
    const { snap, id, depth } = queue[head];
    queue[head] = null;
    if (depth >= maxDepth) { depthLimited = true; continue; }
    await restore(snap);
    const list = await ops();
    for (const op of list) {
      await restore(snap);
      transitions += 1;
      try { await op.run(); }
      catch (error) {
        const name = `operation does not throw (${op.label})`;
        if (!violations[name]) violations[name] = { steps: [...trace(id), op.label], detail: String(error && error.stack || error) };
        continue;
      }
      const next = await key();
      if (seen.has(next)) continue;
      if (seen.size >= maxStates) { truncated = true; continue; }
      seen.set(next, { parent: id, label: op.label });
      await checkAll(next);
      queue.push({ snap: await snapshot(), id: next, depth: depth + 1 });
    }
  }
  return {
    states: seen.size, transitions, maxDepth: Number.isFinite(maxDepth) ? maxDepth : null,
    complete: !truncated && !depthLimited, boundedComplete: !truncated, depthLimited, truncated,
    violations, ms: Date.now() - started,
  };
}

module.exports = { explore };
