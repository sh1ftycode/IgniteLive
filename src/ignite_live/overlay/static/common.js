// Shared by every overlay page: connection to Ignite, theme switching, the streamer's own
// texts and style, small DOM helpers. All text is set with textContent, never innerHTML.
"use strict";
const ST = (() => {
  const params = new URLSearchParams(location.search);
  const token = params.get("token") || "";
  const pinnedTheme = params.get("theme"); // &theme=… pins this overlay to one theme
  const demo = params.get("demo") === "1"; // &demo=1: sample songs and chat, for previews without going live
  // &size=0.5..3: every overlay's text bigger or smaller than its theme's (themes.css, --size).
  const size = parseFloat(params.get("size") || "");
  if (size > 0) document.documentElement.style.setProperty("--size", String(Math.max(0.5, Math.min(3, size))));
  // &style=pill or &style=neon: the look of the overlay (themes.css). &bar=slim or &bar=large: its size.
  if (params.get("style") === "pill" || params.get("style") === "neon") document.documentElement.dataset.style = params.get("style");
  if (params.get("bar") === "slim" || params.get("bar") === "large") document.documentElement.dataset.bar = params.get("bar");
  const handlers = {};
  let socket = null;
  // Hosted on an Ignite server, a page falls back to Ignite on this PC when the server doesn't answer or the PC
  // isn't connected to it, and goes back once it is. The server writes {socket, files, token} in hosted pages.
  const local = window.IGNITE_LOCAL || null;
  let mode = "server"; // "server": next to the page; "local": Ignite on this PC (hosted pages only).
  let probe = null;
  let texts = {};
  let customCss = null;

  function applyTheme(theme) {
    document.documentElement.dataset.theme = pinnedTheme || theme || "minimal";
  }

  // The look and size chosen in Ignite, for hosted pages (Ignite's own server also writes them into the page).
  // A &style= or &bar= in the link keeps that overlay's own. An older Ignite sends no look: the page keeps its.
  const pinnedStyle = params.get("style") === "pill" || params.get("style") === "neon";
  const pinnedBar = params.get("bar") === "slim" || params.get("bar") === "large";
  function applyLook(look) {
    if (!look) return;
    const data = document.documentElement.dataset;
    if (!pinnedStyle) {
      if (look.style === "pill" || look.style === "neon") data.style = look.style;
      else delete data.style;
    }
    if (!pinnedBar) {
      if (look.bar === "slim" || look.bar === "large") data.bar = look.bar;
      else delete data.bar;
    }
  }

  // Preferences → Appearance: accent colours, font, and custom CSS on top of the theme.
  // Inline custom properties on <html> win over every theme's own values.
  function applyStyle(style) {
    style = style || {};
    const root = document.documentElement.style;
    const set = (name, value) => (value ? root.setProperty(name, value) : root.removeProperty(name));
    set("--accent", style.accent);
    set("--accent-2", style.accent2);
    const font = style.font ? `"${style.font}", system-ui, sans-serif` : "";
    set("--font", font);
    set("--title-font", font);
    if (!customCss) {
      customCss = document.createElement("style");
      document.head.append(customCss);
    }
    customCss.textContent = style.css || "";
  }

  // Message templates from Preferences → Messages: "{name}" placeholders, filled as plain text.
  function fill(template, values) {
    return String(template).replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all));
  }

  function t(key, fallback, values) {
    return fill(key in texts ? texts[key] : fallback, { command: texts.command || "!sr song - artist", ...(values || {}) });
  }

  // Like t(), but returns nodes with each filled placeholder in <b>.
  function tBold(key, fallback, values) {
    values = { command: texts.command || "!sr song - artist", ...(values || {}) };
    const template = String(key in texts ? texts[key] : fallback);
    const nodes = [];
    let last = 0;
    template.replace(/\{(\w+)\}/g, (all, name, at) => {
      nodes.push(template.slice(last, at));
      nodes.push(name in values ? el("b", null, String(values[name])) : all);
      last = at + all.length;
      return all;
    });
    nodes.push(template.slice(last));
    return nodes.filter((node) => node !== "");
  }

  function on(type, fn) {
    (handlers[type] = handlers[type] || []).push(fn);
  }

  function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  const page = location.pathname.split("/").pop(); // Lets the app's checklist see which overlays are open.

  function address(where) {
    const host = new URLSearchParams(location.search).get("host") === "app"; // Ignite's own player window.
    const query = `&page=${encodeURIComponent(page)}` + (demo ? "&preview=1" : "") + (host ? "&host=app" : "");
    if (where === "local") return `${local.socket}?token=${encodeURIComponent(local.token)}${query}`;
    // Next to the page: /overlay/chat → /overlay/ws on the PC, /w/<key>/chat → /w/<key>/ws on an Ignite server.
    const folder = location.pathname.slice(0, location.pathname.lastIndexOf("/") + 1);
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    return `${scheme}://${location.host}${folder}ws?token=${encodeURIComponent(token)}${query}`;
  }

  // Sounds and pictures: next to the page, or from Ignite on this PC while using it.
  function file(path) {
    const base = mode === "local" ? local.files : "";
    return `${base}${path}?token=${encodeURIComponent(mode === "local" ? local.token : token)}`;
  }

  function useLocal() {
    if (!local || mode === "local") return;
    mode = "local";
    connect();
    clearInterval(probe);
    probe = setInterval(tryServer, 30000);
  }

  // While on this PC: is the server answering again, with this PC connected to it? Then go back to it.
  function tryServer() {
    const test = new WebSocket(address("server"));
    const give_up = setTimeout(() => test.close(), 5000);
    test.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type !== "device") return;
      clearTimeout(give_up);
      test.close();
      if (message.online && mode === "local") {
        clearInterval(probe);
        mode = "server";
        connect();
      }
    };
  }

  function connect() {
    if (socket) {
      const old = socket;
      socket = null; // Its onclose is no longer ours.
      old.close();
    }
    const where = mode;
    const ws = new WebSocket(address(where));
    socket = ws;
    let answered = false;
    const not_answering = setTimeout(() => { if (!answered) ws.close(); }, 5000);
    ws.onclose = () => {
      clearTimeout(not_answering);
      if (socket !== ws) return;
      socket = null;
      if (where === "server" && local) useLocal(); // The server stopped answering.
      else if (where === "local") { mode = "server"; setTimeout(connect, 2000); } // Ignite closed here: the server.
      else setTimeout(connect, 2000);
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      answered = true;
      let message = JSON.parse(event.data);
      if (message.type === "device") { // From the server: whether this streamer's Ignite is connected to it.
        if (!message.online && where === "server" && local) useLocal();
        return;
      }
      if (demo && message.type === "state") message = { ...message, queue: DEMO_QUEUE };
      if (demo && ["chat", "progress", "levels", "goals", "leaderboards", "leader", "game", "game_over", "reply"].includes(message.type)) return; // Only sample data in a preview.
      if (message.type === "state") {
        applyTheme(message.theme);
        applyLook(message.look);
        applyStyle(message.style);
        texts = message.texts || {};
      }
      (handlers[message.type] || []).forEach((fn) => fn(message));
    };
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function clock(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function avatar(name, url) {
    const box = el("div", "avatar", url ? null : (name || "?").slice(0, 1).toUpperCase());
    if (url) {
      const img = el("img");
      img.referrerPolicy = "no-referrer";
      img.src = url; // The app only forwards the platforms' own https image URLs.
      img.onerror = () => { box.textContent = (name || "?").slice(0, 1).toUpperCase(); };
      box.append(img);
    }
    return box;
  }

  // Preview mode: a fake queue, progress, and a loop of chat, gifts and follows.
  const DEMO_QUEUE = {
    current: { id: 1, video_id: "demo", title: "Blinding Lights", channel: "The Weeknd", requested_by: "Ember",
               duration_s: 200, image: "" },
    upcoming: [
      { id: 2, video_id: "demo2", title: "Levitating", channel: "Dua Lipa", requested_by: "NightOwl", duration_s: 203 },
      { id: 3, video_id: "demo3", title: "As It Was", channel: "Harry Styles", requested_by: "Bo", duration_s: 167 },
      { id: 4, video_id: "demo4", title: "Heat Waves", channel: "Glass Animals", requested_by: "Rin", duration_s: 238 },
    ],
  };
  const DEMO_CHAT = [
    { kind: "comment", name: "NightOwl", text: "this song is fire", platform: "tiktok", platform_name: "TikTok", badges: [] },
    { kind: "comment", name: "Bo", text: "!sr Levitating - Dua Lipa", platform: "twitch", platform_name: "Twitch", badges: ["SUB"] },
    { kind: "gift", name: "Rin", gift: "Rose", count: 5, diamonds: 5, platform: "tiktok", platform_name: "TikTok", badges: [] },
    { kind: "comment", name: "ModMan", text: "welcome in everyone!", platform: "youtube", platform_name: "YouTube", badges: ["MOD"] },
    { kind: "gift", name: "Kai", gift: "Super Chat", count: 1, amount: "$5.00", message: "play my song next", platform: "youtube",
      platform_name: "YouTube", badges: [] },
    { kind: "follow", name: "NewFriend", platform: "tiktok", platform_name: "TikTok", badges: [] },
  ];
  const DEMO_GOALS = [
    { id: "demo-likes", name: "Like goal", label: "6,420 / 10,000 likes", current: 6420, target: 10000, percent: 64.2, done: false },
    { id: "demo-gift", name: "Rose goal", label: "37 / 50 Rose", current: 37, target: 50, percent: 74, done: false },
  ];
  function dispatch(message) {
    (handlers[message.type] || []).forEach((fn) => fn(message));
  }
  function startDemo() {
    let position = 64, line = 0;
    setInterval(() => {
      position = (position + 0.5) % 200;
      dispatch({ type: "progress", item_id: 1, position, duration: 200, playing: true });
    }, 500);
    const next = () => { dispatch({ type: "chat", ...DEMO_CHAT[line % DEMO_CHAT.length] }); line += 1; };
    let likes = 6420;
    setInterval(() => {
      likes = likes >= 10000 ? 6420 : likes + 180;
      const goals = DEMO_GOALS.map((g) => ({ ...g }));
      Object.assign(goals[0], { current: likes, label: `${likes.toLocaleString()} / 10,000 likes`,
                                percent: Math.min(100, likes / 100), done: likes >= 10000 });
      dispatch({ type: "goals", goals });
    }, 1200);
    dispatch({ type: "goals", goals: DEMO_GOALS });
    const names = ["NightOwl", "Rin", "Bo", "Kai", "Luna"];
    const boards = {};
    for (const [kind, unit] of [["gifters", "coins"], ["likers", "likes"], ["chatters", "messages"], ["points", "points"]]) {
      for (const period of ["stream", "alltime"]) {
        boards[`${kind}:${period}`] = { title: `Top ${kind}`, unit,
          rows: names.map((name, i) => ({ name, platform: "tiktok", value: (5 - i) * 1200 })) };
      }
    }
    dispatch({ type: "leaderboards", boards });
    const top = names.slice(0, 3).map((name, i) => ({ name, value: (3 - i) * 400 }));
    const games = [
      { kind: "tug", left: { name: "Red", color: "#e5484d", score: 1450, how: "Rose" },
        right: { name: "Blue", color: "#3fa7f5", score: 980, how: "TikTok" }, position: -0.47, remaining: 94, top },
      { kind: "boss", name: "The Boss", image: "", level: 2, hp: 820, max_hp: 1500, defeated: 1,
        last_hit: "Rin −120", remaining: null, top },
      { kind: "poll", question: "What should I play next?", how: "Type 1–3 or !vote 1", total: 37, remaining: 41,
        options: [{ label: "Minecraft", votes: 19, percent: 51.4 }, { label: "Fortnite", votes: 12, percent: 32.4 },
                  { label: "Just chatting", votes: 6, percent: 16.2 }] },
    ];
    let shown = 0;
    dispatch({ type: "game", game: games[0] });
    setInterval(() => { shown = (shown + 1) % games.length; dispatch({ type: "game", game: games[shown] }); }, 6000);
    setInterval(() => Object.keys(boards).forEach((board) => dispatch({ type: "leader", board, name: "NightOwl", value: 6000 })), 9000);
    for (let i = 0; i < 3; i += 1) next();
    setInterval(next, 2500);
    // Without the app running, still show something.
    setTimeout(() => { if (!socket || socket.readyState !== WebSocket.OPEN) dispatch({ type: "state", queue: DEMO_QUEUE, volume: 0 }); }, 1500);
  }

  applyTheme(pinnedTheme);
  window.addEventListener("load", connect);
  if (demo) window.addEventListener("load", startDemo);
  // A small platform badge (Twitch, YouTube…). &platforms=all also tags TikTok, &platforms=0 hides them.
  function platformBadge(m) {
    const mode = params.get("platforms");
    if (!m.platform || mode === "0" || (m.platform === "tiktok" && mode !== "all")) return null;
    return el("span", `badge platform platform-${m.platform}`, m.platform_name || m.platform);
  }

  // The music's sound for the visualizers: `count` levels from 0 to 1 (low notes first) and a beat from 0 to 1.
  // Ignite sends what its player sounds like about 30 times a second (on this PC). Without it (hosted overlays, or
  // while Ignite cannot hear its player) the levels are made up: moving while a song plays, settling when it stops.
  function music(count) {
    const out = new Float32Array(count);
    const seeds = Array.from({ length: count }, (_, i) => [Math.random() * 6.28, 0.6 + Math.random() * 1.4, i / count]);
    let heard = null, heardAt = -1e9, heardBeat = 0, hasSong = false, playing = null, progressAt = -1e9, energy = 0;
    on("levels", (m) => { heard = m.bins; heardAt = performance.now(); heardBeat = m.beat || 0; });
    on("state", (s) => { hasSong = !!(s.queue && s.queue.current); });
    on("progress", (p) => { playing = p.playing; progressAt = performance.now(); });
    return function sample(now) {
      if (now - heardAt < 1200) {
        const n = heard.length;
        for (let i = 0; i < count; i++) {
          const at = (i / Math.max(1, count - 1)) * (n - 1), lo = Math.floor(at), hi = Math.min(n - 1, lo + 1);
          const raw = (heard[lo] + (heard[hi] - heard[lo]) * (at - lo)) / 255;
          const v = Math.min(1, raw * (0.8 + 0.55 * (i / count))); // Treble is quieter: lift it a little.
          out[i] += (v - out[i]) * (v > out[i] ? 0.55 : 0.2); // Quick to rise, slower to fall.
        }
        return { levels: out, beat: heardBeat, heard: true };
      }
      const active = hasSong && (now - progressAt < 2500 ? playing : true);
      energy += ((active ? 1 : 0) - energy) * 0.05;
      const t = now / 1000;
      const beat = energy * Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 0.95)), 6); // About 114 beats a minute.
      for (let i = 0; i < count; i++) {
        const [phase, rate, pos] = seeds[i];
        const wave = 0.5 + 0.5 * Math.sin(t * 3.1 * rate + phase) * Math.sin(t * 1.7 + pos * 9);
        const target = energy * (1 - pos * 0.55) * (0.25 + 0.5 * wave + 0.35 * beat * (pos < 0.35 ? 1 : 0.4));
        out[i] += (target - out[i]) * 0.22;
      }
      return { levels: out, beat, heard: false };
    };
  }

  return { on, send, el, clock, avatar, params, t, tBold, platformBadge, demo, file, music, get mode() { return mode; } };
})();
