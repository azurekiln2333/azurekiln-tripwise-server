import { lines } from '../format.js';

export const ssoDraft = (sso = {}) => ({
  enabled: sso.enabled === true, providerName: sso.providerName || '', issuer: sso.issuer || '', clientId: sso.clientId || '',
  clearSecret: false, secretSaved: sso.hasClientSecret === true,
  scope: sso.scope || 'openid profile email', autoCreateUsers: sso.autoCreateUsers === true,
  allowedEmailDomains: (sso.allowedEmailDomains || []).join('\n'),
  adminSubjects: (sso.adminSubjects || []).join('\n'), adminEmails: (sso.adminEmails || []).join('\n'),
  callbackUrl: sso.callbackUrl || '', customCallback: Boolean(sso.callbackUrl),
});

/** 返回以输入框 id 为键的错误。 */
export function ssoErrors(draft) {
  const errors = {};
  const issuer = draft.issuer.trim();
  const clientId = draft.clientId.trim();
  if (draft.enabled || issuer || clientId) {
    if (!draft.providerName.trim()) errors['sso-name'] = '请填写显示名称';
    if (!issuer) errors['sso-issuer'] = '请填写 Issuer';
    else if (!/^https?:\/\//.test(issuer)) errors['sso-issuer'] = 'Issuer 需为完整 URL';
    if (!clientId) errors['sso-client-id'] = '请填写 Client ID';
  }
  if (draft.customCallback && !/^https?:\/\//.test(draft.callbackUrl.trim())) errors['sso-callback'] = '回调地址需为完整 URL';
  return errors;
}

export function ssoPayload(draft, secret = '') {
  const body = {
    enabled: draft.enabled, providerName: draft.providerName.trim(), issuer: draft.issuer.trim(), clientId: draft.clientId.trim(),
    scope: draft.scope.trim(), autoCreateUsers: draft.autoCreateUsers,
    allowedEmailDomains: lines(draft.allowedEmailDomains), adminSubjects: lines(draft.adminSubjects), adminEmails: lines(draft.adminEmails),
  };
  if (secret.trim()) body.clientSecret = secret.trim();
  else if (draft.clearSecret) body.clientSecret = null;
  // 取消自定义时显式提交空值，服务端才会清掉已保存的自定义地址。
  if (draft.customCallback && draft.callbackUrl.trim()) body.callbackUrl = draft.callbackUrl.trim();
  else if (!draft.customCallback) body.callbackUrl = '';
  return body;
}

/** 自动生成的地址来自请求头；反向代理没传对外域名时会变成 localhost 或 http，IdP 无法回跳。 */
export function callbackHint(url, custom) {
  if (custom) return '把这个地址填到 IdP 的回调白名单。保存后生效。';
  const value = String(url || '');
  const local = /^http:\/\//i.test(value) || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(value);
  return '把这个地址填到 IdP 的回调白名单。默认按部署地址自动生成。'
    + (local ? '当前地址是 localhost 或 http：请在部署配置里设置 PUBLIC_URL=https://你的域名，或勾选下方的自定义回调地址。' : '');
}
export const testError = (result) => result?.error_description || result?.errorDescription || result?.error || '未知错误';
