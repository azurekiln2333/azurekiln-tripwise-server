'use strict';

/**
 * 分批写入：一次 flush 可能包含上万条记录，而数据库对单条语句有硬上限
 * （PostgreSQL 每条语句最多 65535 个绑定参数；MySQL 受 max_allowed_packet 限制）。
 *
 * 所以每条语句最多 `maxRows` 行，且文档文本累计到 `maxBytes` 就另起一条。
 * 两种方言共用同一套切分规则，测试也只需断言“切出来的批次符合这两个上限”。
 */
const MAX_ROWS_PER_STATEMENT = 500;
const MAX_BYTES_PER_STATEMENT = 4 * 1024 * 1024;

/** 把 records 切成若干批：每批行数与字节数都不超过上限（单行超限时独占一批）。 */
function batches(records, { rows = MAX_ROWS_PER_STATEMENT, bytes = MAX_BYTES_PER_STATEMENT, sizeOf } = {}) {
  const out = [];
  let current = [];
  let currentBytes = 0;
  for (const record of records || []) {
    const size = sizeOf ? sizeOf(record) : 0;
    if (current.length && (current.length >= rows || currentBytes + size > bytes)) {
      out.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(record);
    currentBytes += size;
  }
  if (current.length) out.push(current);
  return out;
}

module.exports = { batches, MAX_ROWS_PER_STATEMENT, MAX_BYTES_PER_STATEMENT };
