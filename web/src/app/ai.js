import { S, TW } from './store.js';

/** 对话式排行程：消息、当前方案与请求状态。切换账号或开始新方案时整体换新。 */
export const aiOff = () => Boolean(S.ai.status && !S.ai.status.configured);

export function resetAi() {
  S.ai = { ...S.ai, result: null, model: null, messages: [], prompt: '', sending: false,
    editing: false, invalid: null, pane: 'chat', request: S.ai.request + 1, scrollTop: 0, atBottom: true };
}

export async function loadAi() {
  const session = TW.session();
  const owner = session ? session.scope + '@' + session.uid : null;
  if (S.ai.owner !== owner) { resetAi(); S.ai.owner = owner; }
  const ai = S.ai;
  try { ai.status = await TW.get('/api/ai/status'); } catch (e) {
    if (e.code === 'session_expired' || e.code === 'session_changed') throw e;
    ai.status = null;
  }
}

/** 发给模型的最近对话：最多 20 条、24 KB，不含失败的要求和报错。 */
export function chatHistory() {
  const history = S.ai.messages.filter((m) => !m.failed && (m.role === 'me' || m.role === 'bot'))
    .slice(-20).map((m) => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text }));
  // encodeURIComponent 的 UTF-8 百分号长度可跨浏览器/Node 计算，不引入依赖。
  const bytes = (value) => encodeURIComponent(JSON.stringify(value).toWellFormed()).replace(/%[0-9A-F]{2}|[^%]/g, 'x').length;
  while (history.length && bytes(history) > 24 * 1024) history.shift();
  return history;
}

function errorMessage(e) {
  switch (e.code) {
    case 'ai_unavailable': return 'AI 服务尚未配置，请联系管理员。';
    case 'ai_upstream_error': return 'AI 服务返回了异常结果，旧方案已保留，请重试。';
    case 'ai_timeout': return 'AI 响应超时，旧方案已保留，可以重试。';
    case 'ai_context_too_large': return '对话或方案过大，请精简后重试。';
    case 'ai_busy': return '上一条方案请求仍在处理中，请稍后重试。';
    case 'invalid_request': return '请检查描述和方案内容，每条要求最多 4000 字。';
    default: return e.message || '请求没有成功，旧方案已保留，请重试。';
  }
}

export async function sendMessage(text) {
  const ai = S.ai;
  if (ai.sending || ai.editing || aiOff()) return;
  const history = chatHistory();
  const id = ++ai.nextId;
  ai.messages = ai.messages.concat({ id, role: 'me', text }).slice(-98);
  const request = ++ai.request;
  ai.sending = true;
  ai.prompt = '';
  // 等待期间可能已退出、换号或开始新方案，迟到的结果直接丢弃。
  const current = () => S.ai === ai && ai.request === request;
  try {
    const response = await TW.post('/api/ai/plan-chat', { message: text, locale: ai.locale, history, itinerary: ai.result });
    if (!current() || !S.user) return;
    ai.result = response.itinerary;
    ai.model = response.model;
    ai.messages.push({ id: ++ai.nextId, role: 'bot', text: response.reply });
  } catch (e) {
    if (!current() || !S.user) return;
    if (['session_expired', 'session_changed', 'account_disabled'].includes(e.code)) return;
    ai.messages.find((m) => m.id === id).failed = true;
    ai.messages.push({ id: ++ai.nextId, role: 'err', text: errorMessage(e), retry: text });
  } finally {
    if (current()) ai.sending = false;
  }
}

/** 返回第一个不合格字段的 id；合格返回 null。 */
export function invalidField(plan) {
  const bad = (text, max) => !String(text || '').trim() || text.length > max;
  if (bad(plan.title, 120)) return 'ar-title';
  if (bad(plan.destination, 120)) return 'ar-destination';
  if (bad(plan.overview, 1000)) return 'ar-overview';
  for (const [di, day] of plan.days.entries()) {
    for (const [ai, a] of day.activities.entries()) {
      const id = 'ar-' + di + '-' + ai + '-';
      if (bad(a.title, 120)) return id + 'title';
      if (a.time !== null && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(a.time)) return id + 'time';
      if (a.note && a.note.length > 300) return id + 'note';
    }
  }
  return null;
}
