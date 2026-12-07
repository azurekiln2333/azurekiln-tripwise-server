'use strict';

// 固定假账号只用于 CI 的独立数据库，不从生产配置读取任何凭据。
module.exports = {
  account: 'e2e-admin@example.test',
  password: 'e2e-only-password',
  nickname: '端到端管理员',
};
