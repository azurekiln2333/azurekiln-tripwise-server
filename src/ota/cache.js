'use strict';

/**
 * 进程内轻量 LRU 缓存（带条目级 TTL）、并发请求合并（single-flight）与按渠道熔断器。
 * 零第三方依赖，用于隔离静态酒店详情与实时参考报价的不同缓存周期。
 */

class LruCache {
  constructor({ maxEntries = 500, defaultTtlMs = 60_000 } = {}) {
    this.maxEntries = Math.max(1, Math.floor(Number(maxEntries) || 500));
    this.defaultTtlMs = Math.max(1, Math.floor(Number(defaultTtlMs) || 60_000));
    this.entries = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      this.misses += 1;
      return null;
    }
    // 刷新 LRU 顺序：删后重插，最新访问的排在 Map 尾部。
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set(key, value, ttlMs = this.defaultTtlMs, now = Date.now()) {
    const ttl = Math.max(1, Math.floor(Number(ttlMs) || this.defaultTtlMs));
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) this.entries.delete(oldestKey);
    }
    this.entries.set(key, { value, expiresAt: now + ttl, cachedAt: now });
  }

  delete(key) {
    return this.entries.delete(key);
  }

  clear() {
    this.entries.clear();
    this.hits = 0;
    this.misses = 0;
  }

  get size() {
    return this.entries.size;
  }

  stats() {
    return { size: this.entries.size, maxEntries: this.maxEntries, hits: this.hits, misses: this.misses };
  }
}

class SingleFlight {
  constructor() {
    this.inflight = new Map();
  }

  run(key, task) {
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const promise = Promise.resolve()
      .then(() => task())
      .finally(() => {
        if (this.inflight.get(key) === promise) {
          this.inflight.delete(key);
        }
      });
    this.inflight.set(key, promise);
    return promise;
  }

  get pendingCount() {
    return this.inflight.size;
  }

  clear() {
    this.inflight.clear();
  }
}

class CircuitBreaker {
  constructor({ failureThreshold = 3, cooldownMs = 30_000 } = {}) {
    this.failureThreshold = Math.max(1, Math.floor(Number(failureThreshold) || 3));
    this.cooldownMs = Math.max(1000, Math.floor(Number(cooldownMs) || 30_000));
    this.failures = 0;
    this.openedUntil = 0;
    this.lastError = null;
  }

  canExecute(now = Date.now()) {
    if (this.openedUntil === 0) return true;
    return now >= this.openedUntil;
  }

  state(now = Date.now()) {
    if (this.openedUntil === 0) return 'closed';
    if (now < this.openedUntil) return 'open';
    return 'half_open';
  }

  recordSuccess() {
    this.failures = 0;
    this.openedUntil = 0;
    this.lastError = null;
  }

  recordFailure(reason = 'upstream_error', now = Date.now()) {
    this.failures += 1;
    this.lastError = String(reason || 'upstream_error');
    if (this.failures >= this.failureThreshold) {
      this.openedUntil = now + this.cooldownMs;
    }
  }

  reset() {
    this.failures = 0;
    this.openedUntil = 0;
    this.lastError = null;
  }
}

module.exports = { LruCache, SingleFlight, CircuitBreaker };
