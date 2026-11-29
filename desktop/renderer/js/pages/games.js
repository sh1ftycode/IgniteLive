import { h } from '../dom.js';
import { label } from '../format.js';
import { chips, choice, colour, dialog, footer, number, text } from '../forms.js';
import { act, badge, button, card, empty, liveView, saveSetting } from '../ui.js';

const BLURB = {
  tug: 'Two sides pull a rope. Gifts pull for a side, or viewers pick a side with a chat command.',
  boss: 'Everyone fights one boss together. Likes, coins and comments all do damage.',
  poll: 'Chat votes on a question with !vote.',
};

export default function games(ctx) {
  const el = h('div', { class: 'page' });
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const all = (s.catalog && s.catalog.games) || {};
    const live = s.game;
    const config = s.settings.games || {};
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Games'),
        h('p', null, 'Short games your viewers play from chat. They show on the Game overlay.'))),
      live ? running(live, all) : null,
      h('div', { class: 'grid cols-3' }, Object.entries(all).map(([kind, title]) => card(title, h('div', { class: 'stack' },
        h('div', { class: 'muted' }, BLURB[kind] || ''),
        summary(kind, config[kind] || {}),
        h('div', { class: 'row' },
          button({ label: 'Start', variant: 'primary', disabled: !!live, onClick: () => act(() => window.ignite.command('start_game', { kind })) }),
          button({ label: 'Settings', onClick: () => openGameSettings(s, kind, title) })))))),
      h('div', { class: 'note' }, 'A game reacts to real chat. To see how one looks without viewers, start it and use the test buttons on the Alerts page.'),
    ];
  });
  return { el, watch: ['game', 'catalog', 'settings'], update: redraw };
}

function running(live, all) {
  const facts = Object.entries(live).filter(([k, v]) => k !== 'kind' && ['string', 'number'].includes(typeof v) && v !== '').slice(0, 8);
  return card('Running now', h('div', { class: 'stack' },
    h('div', { class: 'row between' }, h('div', null, badge('Live', 'err'), ' ', h('b', null, all[live.kind] || label(live.kind || 'game'))),
      button({ label: 'End the game', variant: 'danger', onClick: () => act(() => window.ignite.command('stop_game')) })),
    h('div', { class: 'grid cols-4' }, facts.map(([k, v]) => h('div', { class: 'stat' },
      h('div', { class: 'label' }, label(k)), h('div', { class: 'ellipsis' }, String(v)))))));
}

function summary(kind, c) {
  const lines = {
    tug: () => [`${c.left_name || 'Red'} against ${c.right_name || 'Blue'}`, `First to a lead of ${c.target ?? 1000}`,
      c.seconds ? `${c.seconds} seconds` : 'No timer'],
    boss: () => [`${c.name || 'The Boss'}, ${c.hp ?? 1000} HP`, `${c.coin_damage ?? 10} damage per coin, ${c.like_damage ?? 1} per like`,
      c.seconds ? `${c.seconds} seconds` : 'Until you stop it'],
    poll: () => [c.question || 'What should I do next?', `${(c.options || ['Yes', 'No']).length} options`,
      c.seconds ? `${c.seconds} seconds` : 'No timer'],
  }[kind];
  return h('div', { class: 'muted small stack', style: { gap: '2px' } }, (lines ? lines() : []).map((line) => h('div', null, line)));
}

export function openGameSettings(state, kind, title) {
  const all = state.settings.games || {};
  const draft = structuredClone(all[kind] || {});
  const view = dialog(`${title} settings`, (close) => [
    ...fieldsFor(kind, draft, () => view.redraw()),
    number(draft, 'seconds', 'How long it runs (seconds)', { max: 3600, hint: '0 means no timer: it runs until you stop it.' }),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
      button({ label: 'Save', onClick: async () => { if (await save()) close(); } }),
      button({ label: 'Test', title: 'Shows the game here, with sample chat, so you can see it on the overlay', onClick: async () => {
        if (await save()) await act(() => window.ignite.call('test_game', { kind }));
      } }),
      button({ label: 'Start', variant: 'primary', onClick: async () => {
        if (await save()) { close(); await act(() => window.ignite.command('start_game', { kind })); }
      } })),
  ]);
  async function save() {
    return saveSetting({ games: { ...all, [kind]: draft } });
  }
}

function fieldsFor(kind, d, redraw) {
  if (kind === 'tug') {
    return [
      h('div', { class: 'grid cols-2' }, text(d, 'left_name', 'Left side name', { max: 20 }), colour(d, 'left_color', 'Left colour')),
      h('div', { class: 'grid cols-2' }, text(d, 'right_name', 'Right side name', { max: 20 }), colour(d, 'right_color', 'Right colour')),
      choice(d, 'mode', 'How viewers pull', [['gifts', 'Each side has its own gifts'], ['join', 'Viewers join a side, then any gift pulls']], { onChange: redraw }),
      d.mode !== 'join' ? h('div', { class: 'grid cols-2' }, chips(d, 'left_gifts', 'Gifts for the left'), chips(d, 'right_gifts', 'Gifts for the right')) : null,
      number(d, 'like_value', 'Likes needed for one pull', { max: 1000, hint: '0 means likes do not pull.' }),
      number(d, 'target', 'Lead needed to win', { min: 10 }),
    ];
  }
  if (kind === 'boss') {
    return [
      text(d, 'name', 'Boss name', { max: 30 }),
      h('div', { class: 'row' }, text(d, 'image', 'Picture', { hint: 'A file name in Ignite’s images folder, or leave empty for a plain monster.' }),
        button({ label: 'Images folder', small: true, icon: 'external', onClick: () => act(() => window.ignite.call('open_folder', { which: 'images' })) })),
      h('div', { class: 'grid cols-2' }, number(d, 'hp', 'Health', { min: 10 }), number(d, 'growth', 'Each next boss has this much more health (%)', { max: 1000 })),
      h('div', { class: 'grid cols-3' }, number(d, 'coin_damage', 'Damage per coin', { max: 100000 }),
        number(d, 'like_damage', 'Damage per like', { max: 1000 }), number(d, 'comment_damage', 'Damage per comment', { max: 1000 })),
    ];
  }
  return [text(d, 'question', 'Question', { max: 120 }), chips(d, 'options', 'Options', { hint: 'At least two.', max: 6 })];
}
