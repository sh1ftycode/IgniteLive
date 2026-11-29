import { h, replace } from '../dom.js';
import { duration, number } from '../format.js';
import { act, ask, button, card, empty, liveView, seg } from '../ui.js';
import { confirm } from '../confirm.js';

const METRICS = [
  ['peak_viewers', 'Peak viewers', 'The most people watching at one moment.'],
  ['average_viewers', 'Average viewers', 'The average over the minutes someone was watching.'],
  ['comments', 'Comments', 'Chat messages during the stream.'],
  ['gifts', 'Gifts', 'Gifts received, counted by number.'],
  ['coins', 'Coins', 'The total value of gifts, in TikTok coins.'],
  ['follows', 'New followers', 'People who followed during the stream.'],
  ['likes', 'Likes', 'Likes during the stream.'],
  ['shares', 'Shares', 'Times the stream was shared.'],
];

export default function analytics(ctx) {
  const el = h('div', { class: 'page' });
  const local = { metric: 'peak_viewers', detail: null };
  const detailBox = h('div');

  const openReport = async (started) => {
    replace(detailBox, h('div', { class: 'skeleton', style: { height: '200px' } }));
    const result = await ask('report', { started }, 'That stream could not be opened.');
    local.detail = result && result.ok ? result.data : null;
    replace(detailBox, local.detail ? reportDetail(local.detail, () => { local.detail = null; replace(detailBox); }) : h('div', { class: 'note' }, 'That report could not be opened.'));
    detailBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const redraw = liveView(el, () => {
    const reports = ctx.store.state.reports || [];
    if (!reports.length) {
      return [header(), card(null, empty('No finished streams yet',
        'After you stream with OBS, a summary of each one shows up here. Ignite only shows what it measured: nothing is estimated.'))];
    }
    const ordered = [...reports].reverse(); // Oldest first for the chart.
    const latest = reports[0];
    const metric = METRICS.find((m) => m[0] === local.metric) || METRICS[0];
    const max = Math.max(1, ...ordered.map((r) => r[metric[0]] || 0));
    return [
      header(),
      h('div', { class: 'grid cols-4' }, [['peak_viewers', 'Peak viewers'], ['average_viewers', 'Average viewers'], ['gifts', 'Gifts'], ['follows', 'New followers']]
        .map(([key, text]) => h('div', { class: 'card stat' }, h('div', { class: 'label' }, `${text} · last stream`), h('div', { class: 'value' }, number(latest[key]))))),
      card('Your last streams', h('div', { class: 'stack' },
        seg(METRICS.map(([k, t]) => [k, t]), local.metric, (v) => { local.metric = v; redraw(); }),
        h('div', { class: 'muted small' }, metric[2]),
        h('div', { class: 'bars', role: 'img', 'aria-label': `${metric[1]} for your last ${ordered.length} streams` },
          ordered.map((r) => h('div', { style: { height: `${Math.max(2, ((r[metric[0]] || 0) / max) * 100)}%` },
            title: `${dateOf(r.started)}: ${number(r[metric[0]] || 0)}` }))),
        h('div', { class: 'muted small' }, `Showing up to the last ${ordered.length} streams, oldest on the left.`))),
      card('Stream history', h('div', { class: 'list' }, reports.map((r) => h('div', { class: 'list-row' },
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis' }, r.title || 'Untitled stream'),
          h('div', { class: 'muted small' }, `${dateOf(r.started)} · ${duration(r.duration_min)}`)),
        h('div', { class: 'muted small' }, `${number(r.peak_viewers)} peak · ${number(r.comments)} comments · ${number(r.gifts)} gifts`),
        button({ label: 'Details', small: true, onClick: () => openReport(r.started) }))))),
      detailBox,
      h('div', { class: 'note' }, 'Viewer numbers come from what each platform reports while you are live. When a platform reports nothing, the number is left out rather than shown as zero.'),
    ];
  });
  return { el, watch: ['reports'], update: redraw };
}

function toMs(started) {
  if (typeof started === 'number') return started < 1e12 ? started * 1000 : started;
  return Date.parse(started);
}

function header() {
  return h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Analytics'),
    h('p', null, 'Summaries of the streams Ignite recorded on this PC.')),
  button({ label: 'Open streams folder', icon: 'external', small: true, onClick: () => act(() => window.ignite.call('open_folder', { which: 'streams' })) }));
}

function dateOf(started) {
  const ms = toMs(started);
  return Number.isFinite(ms) ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Unknown date';
}

function reportDetail(d, onDeleted) {
  const fileStem = `stream-${new Date(toMs(d.started)).toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  return card(d.title || 'That stream', h('div', { class: 'stack' },
    h('div', { class: 'grid cols-4' }, METRICS.map(([key, text]) => h('div', { class: 'stat' },
      h('div', { class: 'label' }, text), h('div', { class: 'value' }, number(d[key]))))),
    h('div', { class: 'muted' }, `${dateOf(d.started)} · ${duration(d.duration_min)}`),
    d.drops && d.drops.length ? section('When viewers left', d.drops.map((drop) => h('div', { class: 'list-row' },
      h('div', { style: { flex: 1 } }, `Minute ${drop.from} to ${drop.to}`,
        drop.song ? h('div', { class: 'muted small' }, `Playing: ${drop.song}`) : null,
        (drop.moments || []).length ? h('div', { class: 'muted small' }, drop.moments.join(' · ')) : null),
      h('span', { class: 'mono' }, `-${number(drop.lost)} of ${number(drop.before)}`)))) : null,
    d.songs && d.songs.length ? section('Songs', d.songs.map(windowRow)) : null,
    d.games && d.games.length ? section('Games', d.games.map(windowRow)) : null,
    d.clips && d.clips.length ? section('Clips saved', d.clips.map((clip) => h('div', { class: 'list-row' },
      h('div', { style: { flex: 1 } }, clip.text || 'Clip'), h('span', { class: 'muted small' }, `minute ${Math.round(clip.t ?? 0)}`),
      clip.path ? button({ label: 'Open', small: true, onClick: () => act(() => window.ignite.call('open_clip', { path: clip.path })) }) : null))) : null,
    h('div', { class: 'row wrap' },
      button({ label: 'Copy as a spreadsheet', icon: 'copy', onClick: () => act(() => window.ignite.copy(d.csv), { ok: 'Copied. Paste it into a spreadsheet.' }) }),
      button({ label: 'Export CSV', icon: 'download', small: true, onClick: () => act(() => window.ignite.saveTextFile(`${fileStem}.csv`, d.csv)) }),
      button({ label: 'Delete report', icon: 'trash', variant: 'danger', small: true, onClick: async () => {
        if (!await confirm('Delete this stream’s report?', 'Clips stay where they are.', 'Delete')) return;
        const done = await act(() => window.ignite.call('delete_report', { started: d.started }), { ok: 'Report deleted.' });
        if (done) onDeleted();
      } }))));
}

function section(title, rows) {
  return h('div', { class: 'stack', style: { gap: '4px' } }, h('h3', null, title), h('div', { class: 'list' }, rows));
}

/** A song or game, with how busy chat was during it compared with the rest of the stream. */
function windowRow(item) {
  const busy = item.engagement;
  return h('div', { class: 'list-row' },
    h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis' }, item.title || 'Unnamed'),
      h('div', { class: 'muted small' }, `${item.minutes} min${item.requested_by ? ` · ${item.requested_by}` : ''}`
        + ` · ${item.comments_per_min ?? 0} messages a minute`)),
    Number.isFinite(busy) ? h('span', { class: `state ${busy >= 1 ? 'ok' : ''}` }, `${busy.toFixed(2)}× the usual`) : null);
}
