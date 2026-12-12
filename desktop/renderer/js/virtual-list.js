// The chat list. Each row is built once and kept: a new message adds one row, an old one leaves, and the rest are
// left alone, so rows never flash or replay their animation, and long messages take the height they need.
// The store keeps at most CHAT_KEPT lines, and rows off screen skip layout and paint (content-visibility in app.css).

export function atBottom({ scrollTop, viewport, total }, slack = 24) {
  return total - (scrollTop + viewport) <= slack;
}

/**
 * Mounts the list into `container` (which must scroll). `renderRow(item)` returns an element; items are kept by
 * identity, so pass the same objects again (the store's chat lines) and only new ones are drawn.
 * Follows new rows while the reader is at the bottom; once they scroll up, it stays put and `onAway(true)` fires.
 */
export function createVirtualList(container, { renderRow, onAway = () => {} }) {
  const rows = document.createElement('div');
  rows.className = 'rows';
  container.append(rows);
  let items = [];
  let drawn = new Map(); // item -> its row
  let pinned = true;
  let frame = 0;

  function draw() {
    frame = 0;
    const next = new Map();
    for (const item of items) next.set(item, drawn.get(item) || renderRow(item));
    for (const [item, row] of drawn) if (!next.has(item)) row.remove();
    // Rows that stay are never moved (moving one would replay its animation): new ones go in where they belong.
    let cursor = rows.firstChild;
    for (const row of next.values()) {
      if (row === cursor) cursor = cursor.nextSibling;
      else rows.insertBefore(row, cursor);
    }
    drawn = next;
    if (pinned) container.scrollTop = container.scrollHeight;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function onScroll() {
    const nowPinned = atBottom({ scrollTop: container.scrollTop, viewport: container.clientHeight, total: container.scrollHeight });
    if (nowPinned !== pinned) {
      pinned = nowPinned;
      onAway(!pinned);
    }
  }

  container.addEventListener('scroll', onScroll, { passive: true });
  const resize = new ResizeObserver(() => { if (pinned) container.scrollTop = container.scrollHeight; });
  resize.observe(container);

  return {
    setItems(next) {
      items = next;
      schedule();
    },
    /** Draws every row again (when what a row shows changed, like the highlighted words). */
    refresh() {
      for (const row of drawn.values()) row.remove();
      drawn = new Map();
      schedule();
    },
    toBottom() {
      pinned = true;
      onAway(false);
      container.scrollTop = container.scrollHeight;
    },
    destroy() {
      cancelAnimationFrame(frame);
      container.removeEventListener('scroll', onScroll);
      resize.disconnect();
      rows.remove();
    },
  };
}
