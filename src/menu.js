import { createPanel } from './panel.js';

// A floating list menu with pages. Each page is { title, items: () => [...], footer?: () => string,
// onOpen?, onClose?, onSelect?(index) } and each item is { label, value?, onSelect?, onAdjust?(dir) }.
// Driven by actions (up/down/left/right/select/back) or by a pointer ray hitting the panel (uv).
// On touch screens the same pages are shown as an HTML list instead (setDom): big rows to tap, and
// ◀ ▶ buttons on adjustable ones. A page with showcase: true leaves room for a 3D model above the list; desktop
// browsers show just those pages this way, with a BACK button (touch screens have their own).
const W = 1024, H = 900, ROW = 54, TOP = 150, ROWS = 12;

const CSS = `
#menu-dom { position: fixed; z-index: 5; display: none; flex-direction: column; box-sizing: border-box;
  top: calc(8px + env(safe-area-inset-top)); bottom: calc(8px + env(safe-area-inset-bottom));
  left: 50%; transform: translateX(-50%); width: min(560px, calc(100vw - 16px));
  padding: 10px 0 8px; background: rgba(4, 8, 32, .92); border: 2px solid #3cf0ff; border-radius: 18px;
  font-family: ui-monospace, Menlo, monospace; color: #9fdfff; -webkit-user-select: none; user-select: none; }
#menu-dom.on { display: flex; }
#menu-dom.split { top: 44%; } /* the 3D model goes in the space above */
#menu-dom h2 { margin: 0 0 6px; padding: 0 64px; text-align: center; color: #ff6af0; font-size: 22px; letter-spacing: 2px; }
#menu-dom .back { position: absolute; top: 8px; left: 10px; display: none; padding: 6px 12px; cursor: pointer; font: bold 14px ui-monospace, Menlo, monospace;
  color: #9fdfff; background: rgba(60, 240, 255, .12); border: 1px solid rgba(60, 240, 255, .5); border-radius: 8px; }
#menu-dom.mouse .back { display: block; }
#menu-dom .list { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; padding: 0 10px; }
#menu-dom .row { display: flex; align-items: center; gap: 6px; min-height: 50px; margin: 4px 0; padding: 0 6px 0 14px;
  border-radius: 10px; background: rgba(60, 240, 255, .06); font-size: 16px; cursor: pointer; }
#menu-dom .row.sel { background: rgba(60, 240, 255, .2); color: #fff; }
#menu-dom .label { flex: 1; padding: 12px 0; }
#menu-dom .value { color: #6c9; text-align: right; }
#menu-dom .adj { width: 46px; height: 42px; font: bold 18px ui-monospace, Menlo, monospace; color: #9f9;
  background: rgba(60, 240, 255, .12); border: 1px solid rgba(60, 240, 255, .5); border-radius: 8px; touch-action: manipulation; }
#menu-dom .foot { margin: 6px 12px 0; color: #7a9; font-size: 13px; text-align: center; white-space: pre-line; }
`;

export function createMenu({ onBack } = {}) {
  const panel = createPanel(W, H, 0.8, 0.8 * (H / W));
  panel.mesh.visible = false;
  panel.mesh.renderOrder = 10;
  panel.mesh.material.depthTest = false; // always readable, even with something flying through it
  let stack = [], sel = 0, scroll = 0;
  const page = () => stack[stack.length - 1];
  const items = () => page().items();

  // --- the HTML version, for touch screens --------------------------------------------------------
  let dom = false, box = null, built = '', shownSel = -1;
  function buildBox() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    box = document.createElement('div');
    box.id = 'menu-dom';
    box.innerHTML = '<button class="back">BACK</button><h2></h2><div class="list"></div><div class="foot"></div>';
    box.querySelector('.back').addEventListener('click', () => onBack?.());
    document.body.append(box);
  }
  function drawDom() {
    if (!box) buildBox();
    const list = items(), listEl = box.querySelector('.list');
    box.classList.toggle('split', !!page().showcase);
    box.querySelector('h2').textContent = typeof page().title === 'function' ? page().title() : page().title;
    box.querySelector('.foot').textContent = page().footer?.() ?? '';
    const key = `${stack.length}:${typeof page().title === 'string' ? page().title : ''}:${list.length}`;
    if (key !== built) { // a different page: new rows (otherwise only the text changes, so a scroll or tap isn't lost)
      built = key;
      listEl.replaceChildren(...list.map((item, i) => {
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = '<span class="label"></span><span class="value"></span>';
        const choose = (dir) => (e) => {
          e.stopPropagation();
          sel = i; clampSel();
          activate(items()[i], dir);
          if (stack.length) draw();
        };
        row.addEventListener('click', choose(0));
        if (item.onAdjust) {
          const btn = (txt, dir) => { const b = document.createElement('button'); b.className = 'adj'; b.textContent = txt; b.addEventListener('click', choose(dir)); return b; };
          row.insertBefore(btn('◀', -1), row.lastChild);
          row.append(btn('▶', 1));
        }
        return row;
      }));
      listEl.scrollTop = 0;
      shownSel = -1;
    }
    [...listEl.children].forEach((row, i) => {
      row.classList.toggle('sel', i === sel);
      row.querySelector('.label').textContent = list[i]?.label ?? '';
      row.querySelector('.value').textContent = list[i]?.value ?? '';
    });
    if (sel !== shownSel) { shownSel = sel; listEl.children[sel]?.scrollIntoView({ block: 'nearest' }); } // keep up with the arrow keys
  }

  function clampSel() {
    const n = items().length;
    sel = Math.max(0, Math.min(n - 1, sel));
    if (sel < scroll) scroll = sel;
    if (sel >= scroll + ROWS) scroll = sel - ROWS + 1;
    scroll = Math.max(0, Math.min(scroll, n - ROWS)); // (coming back from a longer page)
    page().onSelect?.(sel);
  }

  function draw() {
    if (!stack.length) return;
    if (dom) { drawDom(); return; }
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
    get dom() { return dom; },
    get showcase() { return !!page()?.showcase; },
    // the HTML list instead of the 3D panel (never in VR); mouse: with its own BACK button
    setDom(on, mouse = false) {
      if (on === dom) return;
      dom = on;
      built = '';
      if (stack.length) { panel.mesh.visible = !dom; draw(); box?.classList.toggle('on', dom); }
      box?.classList.toggle('mouse', mouse);
    },
    show(p) {
      stack = [p]; sel = 0; scroll = 0; p.onOpen?.(); clampSel(); draw();
      panel.mesh.visible = !dom;
      if (dom) box.classList.add('on');
    },
    hide() { while (stack.length) stack.pop().onClose?.(); panel.mesh.visible = false; box?.classList.remove('on'); built = ''; },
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
