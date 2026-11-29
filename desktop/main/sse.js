'use strict';
// Reads a Server-Sent Events stream, one JSON message per "data:" event.

class SseParser {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.buffer = '';
  }

  /** Feed the next piece of text; complete events are delivered, a partial one waits for the rest. */
  push(chunk) {
    this.buffer += chunk;
    let end;
    while ((end = this.buffer.search(/\r?\n\r?\n/)) !== -1) {
      const block = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end).replace(/^\r?\n\r?\n/, '');
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue; // A keep-alive comment.
      try {
        this.onMessage(JSON.parse(data));
      } catch {
        // A message that isn't JSON is ignored: nothing useful to do with it.
      }
    }
    if (this.buffer.length > 8 * 1024 * 1024) this.buffer = ''; // Never grow without bound.
  }
}

module.exports = { SseParser };
