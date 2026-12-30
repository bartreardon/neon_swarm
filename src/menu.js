import { createPanel } from './panel.js';

// A floating list menu with pages. Each page is { title, items: () => [...], footer?: () => string,
// onOpen?, onClose?, onSelect?(index) } and each item is { label, value?, onSelect?, onAdjust?(dir) }.
// Driven by actions (up/down/left/right/select/back) or by a pointer ray hitting the panel (uv).
const W = 1024, H = 900, ROW = 54, TOP = 150, ROWS = 12;

export function createMenu() {
  const panel = createPanel(W, H, 0.8, 0.8 * (H / W));
  panel.mesh.visible = false;
  panel.mesh.renderOrder = 10;
  panel.mesh.material.depthTest = false; // always readable, even with something flying through it
  let stack = [], sel = 0, scroll = 0;
  const page = () => stack[stack.length - 1];
  const items = () => page().items();

  function clampSel() {
    const n = items().length;
    sel = Math.max(0, Math.min(n - 1, sel));
    if (sel < scroll) scroll = sel;
    if (sel >= scroll + ROWS) scroll = sel - ROWS + 1;
    page().onSelect?.(sel);
  }

  function draw() {
    if (!stack.length) return;
    const { ctx: c } = panel;
    const list = items();
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(4, 8, 32, 0.9)';
    c.beginPath();
    c.roundRect(6, 6, W - 12, H - 12, 32);
    c.fill();
    c.strokeStyle = '#3cf0ff';
    c.lineWidth = 4;
    c.stroke();
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.fillStyle = '#ff6af0';
    c.font = 'bold 60px ui-monospace, Menlo, monospace';
    c.fillText(typeof page().title === 'function' ? page().title() : page().title, W / 2, 80);
    c.font = '34px ui-monospace, Menlo, monospace';
    list.slice(scroll, scroll + ROWS).forEach((item, k) => {
      const i = scroll + k, y = TOP + k * ROW + ROW / 2;
      if (i === sel) {
        c.fillStyle = 'rgba(60, 240, 255, 0.18)';
        c.fillRect(30, y - ROW / 2 + 3, W - 60, ROW - 6);
      }
      c.textAlign = 'left';
      c.fillStyle = i === sel ? '#ffffff' : '#9fdfff';
      c.fillText(item.label, 60, y);
      const value = item.onAdjust ? `◀ ${item.value ?? ''} ▶` : item.value ?? '';
      c.textAlign = 'right';
      c.fillStyle = i === sel ? '#9f9' : '#6c9';
      c.fillText(value, W - 60, y);
    });
    if (scroll > 0) { c.textAlign = 'center'; c.fillStyle = '#6c9'; c.fillText('▲', W / 2, TOP - 14); }
    if (scroll + ROWS < list.length) { c.textAlign = 'center'; c.fillStyle = '#6c9'; c.fillText('▼', W / 2, TOP + ROWS * ROW + 14); }
    c.textAlign = 'center';
    c.fillStyle = '#7a9';
    c.font = '24px ui-monospace, Menlo, monospace';
    const footer = page().footer?.() ?? '';
    footer.split('\n').forEach((line, i) => c.fillText(line, W / 2, H - 66 + i * 30, W - 60)); // squeezed to fit if long
    panel.refresh();
  }

  function activate(item, dir) {
    if (!item) return;
    if (dir && item.onAdjust) item.onAdjust(dir);
    else if (!dir) (item.onSelect ?? (() => item.onAdjust?.(1)))();
  }

  const menu = {
    mesh: panel.mesh,
    get open() { return stack.length > 0; },
    show(p) { stack = [p]; sel = 0; scroll = 0; p.onOpen?.(); clampSel(); draw(); panel.mesh.visible = true; },
    hide() { while (stack.length) stack.pop().onClose?.(); panel.mesh.visible = false; },
    push(p) { page().sel = sel; stack.push(p); sel = 0; scroll = 0; p.onOpen?.(); clampSel(); draw(); },
    // returns false at the top page (the caller decides what 'back' means there)
    back() {
      if (stack.length < 2) return false;
      stack.pop().onClose?.();
      sel = page().sel ?? 0;
      clampSel();
      draw();
      return true;
    },
    handle(actions) {
      if (!stack.length) return;
      const a = actions;
      if (a.has('up')) { sel--; clampSel(); }
      if (a.has('down')) { sel++; clampSel(); }
      if (a.has('left')) activate(items()[sel], -1);
      if (a.has('right')) activate(items()[sel], 1);
      if (a.has('start')) activate(items()[sel], 0);
      if (stack.length) draw();
    },
    // a pointer ray hit the panel at uv (0..1, origin bottom-left); click activates what's under it
    point(uv, click) {
      if (!stack.length) return;
      const y = (1 - uv.y) * H, x = uv.x * W;
      const row = Math.floor((y - TOP) / ROW);
      if (row < 0 || row >= ROWS || scroll + row >= items().length) return;
      const before = sel;
      sel = scroll + row;
      clampSel();
      if (!click && sel === before) return; // hovering over the same row: nothing to redraw
      if (click) {
        const item = items()[sel];
        // on an adjustable row, the right-hand arrows adjust: left of centre of the value area is down
        if (item.onAdjust && x > W * 0.6) activate(item, x < W * 0.8 ? -1 : 1);
        else activate(item, 0);
      }
      if (stack.length) draw();
    },
    redraw: draw,
  };
  return menu;
}
