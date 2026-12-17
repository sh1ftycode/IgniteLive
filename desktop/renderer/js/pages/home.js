// Home: the cards you choose, in your order. Going live, the stream key and your channels live here.

import { h } from '../dom.js';
import { dialog } from '../forms.js';
import { button, liveView, toggle } from '../ui.js';
import { moveButton } from '../nav.js';
import { activity, chatCard, checklistCard, metrics, quick, searchBar, tipCard, welcomeCard } from './overview.js';
import { channelsCard, keyCard, obsCard } from './stream.js';
import { chatComposer } from './chat.js';

// Every card Home can show. `wide` cards take the whole row; the others sit two to a row.
export const CARDS = Object.freeze([
  { key: 'golive', name: 'Go Live', wide: true, on: true },
  { key: 'stats', name: 'Viewers, chat, gifts and followers', wide: true, on: true },
  { key: 'channels', name: 'Your channels', on: true },
  { key: 'chat', name: 'Chat', on: true },
  { key: 'key', name: 'TikTok stream key', wide: true, on: true },
  { key: 'obs', name: 'OBS controls', on: false },
  { key: 'checklist', name: 'Before you go live', on: false },
  { key: 'activity', name: 'Recent gifts and follows', on: false },
  { key: 'search', name: 'Search bar', wide: true, on: false },
  { key: 'quick', name: 'Shortcuts', on: false },
  { key: 'tips', name: 'Tips', on: false },
]);

/** Your Home cards, [{ key, on }] in order, made safe: unknown cards are dropped and new ones added with their default. */
export function homeCards(saved) {
  const list = Array.isArray(saved) ? saved : [];
  const out = [];
  for (const item of list) {
    if (item && CARDS.some((c) => c.key === item.key) && !out.some((o) => o.key === item.key)) out.push({ key: item.key, on: item.on === true });
  }
  for (const card of CARDS) if (!out.some((o) => o.key === card.key)) out.push({ key: card.key, on: card.on });
  return out;
}

export default function home(ctx) {
  const el = h('div', { class: 'page overview home' });
  const local = { tip: 0, menu: false, revealed: null, title: null, category: '', cards: homeCards(null) };
  const composer = chatComposer();
  const build = {
    golive: (s) => welcomeCard(ctx, s, local, redraw),
    stats: (s) => metrics(s),
    channels: (s) => channelsCard(s),
    chat: (s) => chatCard(ctx, s, composer),
    key: (s) => keyCard(ctx, s, local, redraw),
    obs: (s) => obsCard(s),
    checklist: (s) => checklistCard(ctx, s),
    activity: (s) => activity(ctx, s),
    search: () => searchBar(ctx),
    quick: () => quick(ctx),
    tips: () => tipCard(ctx, local, redraw),
  };
  const save = (cards) => {
    local.cards = homeCards(cards);
    window.ignite.setPref('home_cards', local.cards);
    redraw();
  };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const shown = local.cards.filter((c) => c.on);
    return [
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
        button({ label: 'Customize Home', icon: 'settings', small: true, variant: 'ghost', onClick: () => customizeHome(local.cards, save) })),
      shown.length
        ? h('div', { class: 'home-grid' }, shown.map((c) => h('div', { class: `home-cell ${CARDS.find((d) => d.key === c.key).wide ? 'wide' : ''}` }, build[c.key](s))))
        : h('div', { class: 'empty' }, h('strong', null, 'Home is empty'), h('div', null, 'Choose what it shows with Customize Home.')),
    ];
  });
  window.ignite.getPref('home_cards').then((saved) => { local.cards = homeCards(saved); redraw(); }, () => {});
  return {
    el,
    watch: ['live', 'obs', 'status', 'platforms', 'settings', 'chat', 'key', 'ignite_account', 'stats', 'activity', 'tiktok_account',
      'streamlabs', 'targets', 'busy', 'categories'],
    update(s) { composer.paint(s); redraw(); },
  };
}

function customizeHome(current, save) {
  let cards = homeCards(current);
  const commit = (next, redraw) => { cards = homeCards(next); save(cards); redraw(); };
  dialog('Customize Home', (close, redraw) => [
    h('div', { class: 'muted small' }, 'Choose the cards Home shows and the order they come in.'),
    h('div', { class: 'list' }, cards.map((c, i) => {
      const card = CARDS.find((d) => d.key === c.key);
      const move = (by) => {
        const next = [...cards];
        next.splice(i, 1);
        next.splice(i + by, 0, c);
        commit(next, redraw);
      };
      return h('div', { class: 'list-row customize-row' },
        toggle(c.on, (on) => commit(cards.map((x) => (x.key === c.key ? { ...x, on } : x)), redraw), `Show ${card.name}`),
        h('div', { class: 'grow' }, card.name),
        moveButton('up', `Move ${card.name} up`, i > 0, () => move(-1)),
        moveButton('down', `Move ${card.name} down`, i < cards.length - 1, () => move(1)));
    })),
    h('div', { class: 'row between' },
      button({ label: 'Reset', variant: 'ghost', onClick: () => commit(null, redraw) }),
      button({ label: 'Done', variant: 'primary', onClick: close })),
  ]);
}
