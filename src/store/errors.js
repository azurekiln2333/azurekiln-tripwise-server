'use strict';

/** 存储层错误：都带机器可读的 code，便于 server.js 映射 HTTP 状态。 */

class StoreConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StoreConfigError';
    this.code = 'storage_not_configured';
  }
}

class StoreConnectError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StoreConnectError';
    this.code = 'storage_unavailable';
  }
}

class StoreLockError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StoreLockError';
    this.code = 'storage_locked';
  }
}

class StoreVerifyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StoreVerifyError';
    this.code = 'storage_inconsistent';
  }
}

module.exports = { StoreConfigError, StoreConnectError, StoreLockError, StoreVerifyError };
