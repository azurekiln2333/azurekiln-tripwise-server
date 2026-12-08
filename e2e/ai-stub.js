'use strict';

const http = require('node:http');

function itinerary() {
  return {
    destination: '京都', title: '京都三日慢行', overview: '按天探索京都，出发前请确认开放时间。',
    days: [
      { dayIndex: 0, activities: [{ title: '清水寺', time: '09:00', type: 'sightseeing', note: null }] },
      { dayIndex: 1, activities: [{ title: '岚山竹林', time: '10:00', type: 'sightseeing', note: null }] },
      { dayIndex: 2, activities: [{ title: '锦市场', time: '12:00', type: 'food', note: null }] },
    ],
  };
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function startAiStub(port = 17653) {
  let ready = false;
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/ready') return json(res, ready ? 200 : 503, { ready });
      if (req.method === 'GET' && req.url === '/v1/models') return json(res, 200, { data: [{ id: 'e2e-model' }] });
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return json(res, 404, { error: 'not_found' });
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 512 * 1024) return json(res, 413, { error: 'too_large' });
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const content = body.response_format ? JSON.stringify(itinerary()) : '已为你准备旅行建议。';
      return json(res, 200, { choices: [{ message: { role: 'assistant', content } }] });
    } catch (_) { return json(res, 400, { error: 'invalid_request' }); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    base: `http://127.0.0.1:${server.address().port}/v1`,
    markReady() { ready = true; },
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

module.exports = { startAiStub, itinerary };
