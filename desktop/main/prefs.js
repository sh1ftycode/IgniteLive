'use strict';
// The interface's own small preferences (chat keywords, notes, checklist): one JSON file in the app's data folder.
// Ignite's real settings stay in the core; nothing here is synced or sent anywhere.

const fs = require('node:fs');
const path = require('node:path');

class Prefs {
  constructor(file) {
    this.file = file;
    this.data = {};
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) this.data = parsed;
    } catch {
      /* first run, or unreadable: start empty (the old file is left alone until the next save) */
    }
  }

  get(key) {
    return Object.prototype.hasOwnProperty.call(this.data, key) ? this.data[key] : null;
  }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  save() {
    const temp = `${this.file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(this.data));
      fs.renameSync(temp, this.file);
    } catch {
      /* a full disk or a locked file: the preference lasts until the app closes */
    }
  }
}

module.exports = { Prefs };
