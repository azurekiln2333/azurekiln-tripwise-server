'use strict';

const auth = require('../auth');
const config = require('../config');

const ACTIVITY_TYPES = new Set(['sightseeing', 'transport', 'food', 'hotel', 'shopping', 'free']);
const INVALID_REQUEST = { error: 'invalid_request', error_description: 'Invalid AI request' };
const AI_UNAVAILABLE = { error: 'ai_unavailable', error_description: 'AI generation is not configured' };
const AI_UPSTREAM_ERROR = { error: 'ai_upstream_error', error_description: 'AI provider request failed' };
const AI_TIMEOUT = { error: 'ai_timeout', error_description: 'AI provider request timed out' };

class AiFailure extends Error {
  constructor(status, payload) {
    super(payload.error);
    this.status = status;
    this.payload = payload;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function fail(status, payload) {
  throw new AiFailure(status, payload);
}

function badRequest() {
  fail(400, INVALID_REQUEST);
}

function validatePromptBody(body, field) {
  if (!isPlainObject(body)) badRequest();
  const rawText = body[field];
  const locale = body.locale === undefined ? 'en' : body.locale;
  if (typeof rawText !== 'string' || rawText.length < 1 || rawText.length > 4000) badRequest();
  if (typeof locale !== 'string' || locale.length > 16) badRequest();
  const text = rawText.trim();
  if (!text) badRequest();
  return { text, locale: locale || 'en' };
}

function requireConfigured() {
  if (!config.llm.apiKey || !config.llm.model || !config.llm.baseUrl) {
    fail(503, AI_UNAVAILABLE);
  }
}

function asProviderFailure(error, timedOut) {
  if (error instanceof AiFailure) return error;
  return new AiFailure(timedOut ? 504 : 502, timedOut ? AI_TIMEOUT : AI_UPSTREAM_ERROR);
}

async function requestCompletion(messages, jsonMode) {
  requireConfigured();
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.llm.timeoutMs);

  try {
    let response;
    try {
      response = await fetch(config.llm.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + config.llm.apiKey,
        },
        body: JSON.stringify({
          model: config.llm.model,
          messages,
          ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });
    } catch (error) {
      throw asProviderFailure(error, timedOut);
    }

    if (!response.ok) throw new AiFailure(502, AI_UPSTREAM_ERROR);

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw asProviderFailure(error, timedOut);
    }
    const content = payload && payload.choices && payload.choices[0]
      && payload.choices[0].message && payload.choices[0].message.content;
    if (typeof content !== 'string') throw new AiFailure(502, AI_UPSTREAM_ERROR);
    return content;
  } catch (error) {
    throw asProviderFailure(error, timedOut);
  } finally {
    clearTimeout(timeout);
  }
}

function boundedString(value, min, max) {
  if (typeof value !== 'string') return null;
  if (value.length < min || value.length > max) return null;
  const result = value.trim();
  if (min > 0 && !result) return null;
  return result;
}

function hasExactKeys(value, required, optional = []) {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  return required.every((key) => Object.hasOwn(value, key))
    && keys.every((key) => required.includes(key) || optional.includes(key));
}

function validateItinerary(value) {
  if (!hasExactKeys(value, ['destination', 'title', 'overview', 'days'])) return null;
  const destination = boundedString(value.destination, 1, 120);
  const title = boundedString(value.title, 1, 120);
  const overview = boundedString(value.overview, 1, 1000);
  if (!destination || !title || !overview || !Array.isArray(value.days)
      || value.days.length < 1 || value.days.length > 14) return null;

  let totalActivities = 0;
  const days = [];
  for (let index = 0; index < value.days.length; index += 1) {
    const day = value.days[index];
    if (!hasExactKeys(day, ['dayIndex', 'activities']) || day.dayIndex !== index
        || !Array.isArray(day.activities) || day.activities.length < 1
        || day.activities.length > 8) return null;
    totalActivities += day.activities.length;
    if (totalActivities > 60) return null;

    const activities = [];
    for (const activity of day.activities) {
      if (!hasExactKeys(activity, ['title', 'time', 'type'], ['note'])) return null;
      const activityTitle = boundedString(activity.title, 1, 120);
      if (!activityTitle || !ACTIVITY_TYPES.has(activity.type)) return null;
      if (activity.time !== null && (typeof activity.time !== 'string'
          || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(activity.time))) return null;
      let note = null;
      if (activity.note !== undefined && activity.note !== null) {
        note = boundedString(activity.note, 0, 300);
        if (note === null) return null;
      }
      activities.push({ title: activityTitle, time: activity.time, type: activity.type, note });
    }
    days.push({ dayIndex: index, activities });
  }

  return { destination, title, overview, days };
}

function handler(run) {
  return auth.requireAuth(async (ctx) => {
    try {
      await run(ctx);
    } catch (error) {
      const mapped = asProviderFailure(error, false);
      ctx.json(mapped.status, mapped.payload);
    }
  });
}

function status(ctx) {
  const configured = Boolean(config.llm.apiKey && config.llm.model && config.llm.baseUrl);
  ctx.json(200, { configured, model: configured ? config.llm.model : null });
}

async function chat(ctx) {
  const { text, locale } = validatePromptBody(ctx.body, 'message');
  const content = await requestCompletion([
    { role: 'system', content: 'Reply to the user in locale ' + locale + '. Keep the response useful and concise.' },
    { role: 'user', content: text },
  ], false);
  const reply = boundedString(content, 1, 8000);
  if (!reply) fail(502, AI_UPSTREAM_ERROR);
  ctx.json(200, { reply, model: config.llm.model });
}

async function itinerary(ctx) {
  const { text, locale } = validatePromptBody(ctx.body, 'prompt');
  const content = await requestCompletion([
    {
      role: 'system',
      content: [
        'Create a suggested travel itinerary and write all user-facing text in locale ' + locale + '.',
        'Return only a JSON object with exactly these top-level fields: destination, title, overview, days.',
        'Use 1 to 14 days. Days must have sequential zero-based dayIndex values beginning at 0.',
        'Each day must contain 1 to 8 activities, with at most 60 activities total.',
        'Each activity has title, time, type, and optional note. time is null or strict 24-hour HH:mm.',
        'Use only activity types: sightseeing, transport, food, hotel, shopping, free.',
        'Do not include coordinates, prices, availability, or booking state.',
      ].join(' '),
    },
    { role: 'user', content: text },
  ], true);

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    fail(502, AI_UPSTREAM_ERROR);
  }
  const validated = validateItinerary(parsed);
  if (!validated) fail(502, AI_UPSTREAM_ERROR);
  ctx.json(200, { itinerary: validated, model: config.llm.model });
}

function registerRoutes(router) {
  router.get('/api/ai/status', auth.requireAuth(status));
  router.post('/api/ai/chat', handler(chat));
  router.post('/api/ai/itinerary', handler(itinerary));
}

module.exports = { registerRoutes };
