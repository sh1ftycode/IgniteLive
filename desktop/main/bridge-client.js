'use strict';
// Talks to Ignite's core over the bridge (loopback, with the secret). Only the main process does this.

const { SseParser } = require('./sse');

class BridgeError extends Error {}

class BridgeClient {
  constructor({ port, token, fetchImpl = fetch }) {
    this.base = `http://127.0.0.1:${port}`;
    this.token = token;
    this.fetch = fetchImpl;
    this.stream = null;
    this.closed = false;
  }

  async request(method, path, body, timeoutMs = 15000) {
    let response;
    try {
      response = await this.fetch(this.base + path, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new BridgeError('Ignite is not responding right now.');
    }
    if (path.startsWith('/image') || path === '/bg-file') return response; // Raw bytes, not JSON.
    let data = null;
    try {
      data = await response.json();
    } catch {
      /* not JSON */
    }
    if (!response.ok) throw new BridgeError((data && data.error) || 'That did not work. Try again.');
    return data;
  }

  get(path) {
    return this.request('GET', path);
  }

  post(path, body) {
    return this.request('POST', path, body);
  }

  /**
   * Follows the event stream until it ends. Resolves when it ends or fails; the caller decides about reconnecting.
   * `onOpen` runs once the server has answered, so the caller can tell "connected" from "trying".
   */
  async follow(onMessage, onOpen) {
    const controller = new AbortController();
    this.stream = controller;
    let response;
    try {
      response = await this.fetch(this.base + '/events', {
        headers: { Authorization: `Bearer ${this.token}` },
        signal: controller.signal,
      });
    } catch {
      return;
    }
    if (!response.ok || !response.body) return;
    onOpen();
    const parser = new SseParser(onMessage);
    const decoder = new TextDecoder();
    try {
      for await (const chunk of response.body) parser.push(decoder.decode(chunk, { stream: true }));
    } catch {
      /* dropped: the caller reconnects */
    } finally {
      this.stream = null;
    }
  }

  close() {
    this.closed = true;
    if (this.stream) this.stream.abort();
  }
}

module.exports = { BridgeClient, BridgeError };
