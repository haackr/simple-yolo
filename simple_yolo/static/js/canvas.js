/**
 * Simple YOLO - High Performance Interactive Canvas Controller
 */

import { store } from './state.js';

export class CanvasController {
  constructor(canvasElement, viewportElement) {
    this.canvas = canvasElement;
    this.viewport = viewportElement;
    this.ctx = this.canvas.getContext('2d');

    this.image = null;
    this.imageLoaded = false;
    this.imageWidth = 0;
    this.imageHeight = 0;

    // Viewport transform
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.minZoom = 0.05;
    this.maxZoom = 30.0;

    // Interaction states
    this.isPanning = false;
    this.isDraggingBox = false;
    this.isResizingBox = false;
    this.isDrawingBox = false;
    this.isSpacePressed = false;

    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragBoxInitial = null;
    this.activeHandle = null; // 'nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'
    this.drawStartImgPos = null;
    this.tempDrawBox = null;

    this.mouseScreenX = 0;
    this.mouseScreenY = 0;
    this.mouseImgX = 0;
    this.mouseImgY = 0;

    this.hoveredBoxId = null;
    this.hoveredHandle = null;

    // Undo / Redo
    this.history = [];
    this.historyIndex = -1;
    this.maxHistory = 50;

    this.handleSize = 8;

    this._setupCanvas();
    this._bindEvents();
    this._bindStoreEvents();
  }

  _setupCanvas() {
    this.resize();
    window.addEventListener('resize', () => {
      this.resize();
      this.render();
    });
  }

  resize() {
    const rect = this.viewport.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.scale(dpr, dpr);
    this.viewportWidth = rect.width;
    this.viewportHeight = rect.height;
  }

  _bindStoreEvents() {
    store.on('currentBoxes', () => {
      this.render();
    });

    store.on('selectedBoxId', () => {
      this.render();
    });

    store.on('showCrosshairs', () => {
      this.render();
    });

    store.on('showLabels', () => {
      this.render();
    });
  }

  loadImage(imageSource, callback) {
    if (!imageSource) {
      this.imageLoaded = false;
      this.image = null;
      this.render();
      return;
    }

    if (imageSource instanceof HTMLImageElement && imageSource.complete && imageSource.naturalWidth > 0) {
      this.imageLoaded = true;
      this.image = imageSource;
      this.imageWidth = imageSource.naturalWidth || imageSource.width;
      this.imageHeight = imageSource.naturalHeight || imageSource.height;
      this.fitToScreen();
      this.resetHistory();
      this.render();
      if (callback) callback(this.imageWidth, this.imageHeight);
      return;
    }

    this.imageLoaded = false;
    this.image = (imageSource instanceof HTMLImageElement) ? imageSource : new Image();
    this.image.crossOrigin = 'anonymous';

    this.image.onload = () => {
      this.imageLoaded = true;
      this.imageWidth = this.image.naturalWidth || this.image.width;
      this.imageHeight = this.image.naturalHeight || this.image.height;
      this.fitToScreen();
      this.resetHistory();
      this.render();
      if (callback) callback(this.imageWidth, this.imageHeight);
    };

    this.image.onerror = (e) => {
      console.error('Failed to load image:', imageSource, e);
      this.imageLoaded = false;
      this.render();
    };

    if (typeof imageSource === 'string') {
      this.image.src = imageSource;
    }
  }

  fitToScreen() {
    if (!this.imageLoaded || !this.viewportWidth || !this.viewportHeight) return;
    const padding = 32;
    const availW = Math.max(10, this.viewportWidth - padding * 2);
    const availH = Math.max(10, this.viewportHeight - padding * 2);

    const scaleX = availW / this.imageWidth;
    const scaleY = availH / this.imageHeight;
    this.zoom = Math.min(scaleX, scaleY, 1.0); // don't over-zoom small images on fit

    this.panX = (this.viewportWidth - this.imageWidth * this.zoom) / 2;
    this.panY = (this.viewportHeight - this.imageHeight * this.zoom) / 2;

    store.set('zoomLevel', this.zoom);
    this.render();
  }

  zoom100() {
    if (!this.imageLoaded) return;
    this.zoom = 1.0;
    this.panX = (this.viewportWidth - this.imageWidth) / 2;
    this.panY = (this.viewportHeight - this.imageHeight) / 2;
    store.set('zoomLevel', this.zoom);
    this.render();
  }

  zoomBy(factor, centerScreenX = null, centerScreenY = null) {
    if (!this.imageLoaded) return;
    const cx = centerScreenX !== null ? centerScreenX : this.viewportWidth / 2;
    const cy = centerScreenY !== null ? centerScreenY : this.viewportHeight / 2;

    const imgPos = this.screenToImage(cx, cy);
    const newZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));

    this.zoom = newZoom;
    this.panX = cx - imgPos.x * this.zoom;
    this.panY = cy - imgPos.y * this.zoom;

    store.set('zoomLevel', this.zoom);
    this.render();
  }

  screenToImage(sx, sy) {
    return {
      x: (sx - this.panX) / this.zoom,
      y: (sy - this.panY) / this.zoom
    };
  }

  imageToScreen(ix, iy) {
    return {
      x: ix * this.zoom + this.panX,
      y: iy * this.zoom + this.panY
    };
  }

  boxToImagePixels(box) {
    const w = box.width * this.imageWidth;
    const h = box.height * this.imageHeight;
    const left = (box.x_center * this.imageWidth) - (w / 2);
    const top = (box.y_center * this.imageHeight) - (h / 2);
    return { left, top, width: w, height: h, right: left + w, bottom: top + h };
  }

  boxToScreenPixels(box) {
    const imgPix = this.boxToImagePixels(box);
    const sPos = this.imageToScreen(imgPix.left, imgPix.top);
    return {
      left: sPos.x,
      top: sPos.y,
      width: imgPix.width * this.zoom,
      height: imgPix.height * this.zoom,
      right: sPos.x + imgPix.width * this.zoom,
      bottom: sPos.y + imgPix.height * this.zoom
    };
  }

  getHandles(screenBox) {
    const s = this.handleSize;
    const half = s / 2;
    const { left: l, top: t, right: r, bottom: b } = screenBox;
    const mx = (l + r) / 2;
    const my = (t + b) / 2;

    return {
      nw: { x: l - half, y: t - half, w: s, h: s, cursor: 'nwse-resize' },
      n:  { x: mx - half, y: t - half, w: s, h: s, cursor: 'ns-resize' },
      ne: { x: r - half, y: t - half, w: s, h: s, cursor: 'nesw-resize' },
      e:  { x: r - half, y: my - half, w: s, h: s, cursor: 'ew-resize' },
      se: { x: r - half, y: b - half, w: s, h: s, cursor: 'nwse-resize' },
      s:  { x: mx - half, y: b - half, w: s, h: s, cursor: 'ns-resize' },
      sw: { x: l - half, y: b - half, w: s, h: s, cursor: 'nesw-resize' },
      w:  { x: l - half, y: my - half, w: s, h: s, cursor: 'ew-resize' }
    };
  }

  hitTest(sx, sy) {
    const boxes = store.get('currentBoxes') || [];
    const selectedId = store.get('selectedBoxId');

    // 1. Check handles of selected box first
    if (selectedId) {
      const selectedBox = boxes.find(b => b.id === selectedId);
      if (selectedBox) {
        const screenBox = this.boxToScreenPixels(selectedBox);
        const handles = this.getHandles(screenBox);
        for (const [name, h] of Object.entries(handles)) {
          if (sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h) {
            return { type: 'handle', box: selectedBox, handle: name, cursor: h.cursor };
          }
        }
      }
    }

    // 2. Check boxes in reverse order (top-most box first)
    for (let i = boxes.length - 1; i >= 0; i--) {
      const box = boxes[i];
      const screenBox = this.boxToScreenPixels(box);
      if (sx >= screenBox.left && sx <= screenBox.right && sy >= screenBox.top && sy <= screenBox.bottom) {
        return { type: 'box', box, handle: null, cursor: 'move' };
      }
    }

    return { type: 'none', box: null, handle: null, cursor: store.get('isDrawingMode') ? 'crosshair' : 'default' };
  }

  _bindEvents() {
    const v = this.viewport;

    v.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = v.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const factor = e.deltaY < 0 ? 1.15 : 0.85;
      this.zoomBy(factor, sx, sy);
    }, { passive: false });

    v.addEventListener('mousedown', (e) => {
      if (!this.imageLoaded) return;
      const rect = v.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.dragStartX = sx;
      this.dragStartY = sy;

      // Middle click or Space+Click or Right click => Pan
      if (e.button === 1 || e.button === 2 || this.isSpacePressed) {
        this.isPanning = true;
        v.style.cursor = 'grabbing';
        e.preventDefault();
        return;
      }

      if (e.button !== 0) return; // Only left click for box actions

      const hit = this.hitTest(sx, sy);
      const isDrawMode = store.get('isDrawingMode');

      if (hit.type === 'handle') {
        // Resizing selected box
        this.isResizingBox = true;
        this.activeHandle = hit.handle;
        this.dragBoxInitial = JSON.parse(JSON.stringify(hit.box));
        this.pushHistory();
      } else if (hit.type === 'box' && !isDrawMode) {
        // Selecting and dragging box
        store.set('selectedBoxId', hit.box.id);
        this.isDraggingBox = true;
        this.dragBoxInitial = JSON.parse(JSON.stringify(hit.box));
        this.pushHistory();
      } else {
        // Empty space or draw mode -> start drawing new box
        const imgPos = this.screenToImage(sx, sy);
        if (imgPos.x >= 0 && imgPos.x <= this.imageWidth && imgPos.y >= 0 && imgPos.y <= this.imageHeight) {
          store.set('selectedBoxId', null);
          this.isDrawingBox = true;
          this.drawStartImgPos = imgPos;
          this.tempDrawBox = null;
        } else {
          // Clicked outside image -> pan
          this.isPanning = true;
          v.style.cursor = 'grabbing';
        }
      }
      this.render();
    });

    window.addEventListener('mousemove', (e) => {
      const rect = v.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      this.mouseScreenX = sx;
      this.mouseScreenY = sy;

      if (this.imageLoaded) {
        const imgPos = this.screenToImage(sx, sy);
        this.mouseImgX = Math.round(imgPos.x);
        this.mouseImgY = Math.round(imgPos.y);

        // Update HUD
        const posEl = document.getElementById('canvas-cursor-pos');
        if (posEl) posEl.textContent = `${this.mouseImgX}, ${this.mouseImgY} px`;
      }

      if (this.isPanning) {
        const dx = sx - this.dragStartX;
        const dy = sy - this.dragStartY;
        this.panX += dx;
        this.panY += dy;
        this.dragStartX = sx;
        this.dragStartY = sy;
        this.render();
        return;
      }

      if (this.isDraggingBox && this.dragBoxInitial) {
        const selectedId = store.get('selectedBoxId');
        const boxes = store.get('currentBoxes');
        const box = boxes.find(b => b.id === selectedId);
        if (box) {
          const dxImg = (sx - this.dragStartX) / this.zoom;
          const dyImg = (sy - this.dragStartY) / this.zoom;

          const initPix = this.boxToImagePixels(this.dragBoxInitial);
          let newLeft = initPix.left + dxImg;
          let newTop = initPix.top + dyImg;

          // Clamp within image bounds
          newLeft = Math.max(0, Math.min(this.imageWidth - initPix.width, newLeft));
          newTop = Math.max(0, Math.min(this.imageHeight - initPix.height, newTop));

          box.x_center = (newLeft + initPix.width / 2) / this.imageWidth;
          box.y_center = (newTop + initPix.height / 2) / this.imageHeight;

          store.set('hasUnsavedChanges', true);
          this.render();
        }
        return;
      }

      if (this.isResizingBox && this.dragBoxInitial) {
        const selectedId = store.get('selectedBoxId');
        const boxes = store.get('currentBoxes');
        const box = boxes.find(b => b.id === selectedId);
        if (box) {
          const initPix = this.boxToImagePixels(this.dragBoxInitial);
          const currentImgPos = this.screenToImage(sx, sy);
          const handle = this.activeHandle;

          let l = initPix.left;
          let t = initPix.top;
          let r = initPix.right;
          let b = initPix.bottom;

          const cx = Math.max(0, Math.min(this.imageWidth, currentImgPos.x));
          const cy = Math.max(0, Math.min(this.imageHeight, currentImgPos.y));

          if (handle.includes('w')) l = Math.min(cx, r - 5);
          if (handle.includes('e')) r = Math.max(cx, l + 5);
          if (handle.includes('n')) t = Math.min(cy, b - 5);
          if (handle.includes('s')) b = Math.max(cy, t + 5);

          const newW = r - l;
          const newH = b - t;

          box.x_center = (l + newW / 2) / this.imageWidth;
          box.y_center = (t + newH / 2) / this.imageHeight;
          box.width = newW / this.imageWidth;
          box.height = newH / this.imageHeight;

          store.set('hasUnsavedChanges', true);
          this.render();
        }
        return;
      }

      if (this.isDrawingBox && this.drawStartImgPos) {
        const currentImgPos = this.screenToImage(sx, sy);
        const l = Math.max(0, Math.min(this.imageWidth, Math.min(this.drawStartImgPos.x, currentImgPos.x)));
        const r = Math.max(0, Math.min(this.imageWidth, Math.max(this.drawStartImgPos.x, currentImgPos.x)));
        const t = Math.max(0, Math.min(this.imageHeight, Math.min(this.drawStartImgPos.y, currentImgPos.y)));
        const b = Math.max(0, Math.min(this.imageHeight, Math.max(this.drawStartImgPos.y, currentImgPos.y)));

        const w = r - l;
        const h = b - t;

        this.tempDrawBox = {
          x_center: (l + w / 2) / this.imageWidth,
          y_center: (t + h / 2) / this.imageHeight,
          width: w / this.imageWidth,
          height: h / this.imageHeight,
          class_id: store.get('activeClassId') || 0
        };

        this.render();
        return;
      }

      // Hover cursor management
      if (!this.isSpacePressed && !this.isPanning) {
        const hit = this.hitTest(sx, sy);
        this.hoveredBoxId = hit.box ? hit.box.id : null;
        this.hoveredHandle = hit.handle;
        v.style.cursor = hit.cursor;
      }

      if (store.get('showCrosshairs')) {
        this.render();
      }
    });

    window.addEventListener('mouseup', () => {
      if (this.isPanning) {
        this.isPanning = false;
        v.style.cursor = this.isSpacePressed ? 'grab' : 'default';
      }

      if (this.isDraggingBox || this.isResizingBox) {
        this.isDraggingBox = false;
        this.isResizingBox = false;
        this.activeHandle = null;
        this.dragBoxInitial = null;
        store.emit('boxesChanged', store.get('currentBoxes'));
      }

      if (this.isDrawingBox) {
        this.isDrawingBox = false;
        if (this.tempDrawBox && (this.tempDrawBox.width * this.imageWidth) > 5 && (this.tempDrawBox.height * this.imageHeight) > 5) {
          this.pushHistory();
          const newBox = {
            id: Math.random().toString(36).substring(2, 10),
            class_id: this.tempDrawBox.class_id,
            x_center: Number(this.tempDrawBox.x_center.toFixed(6)),
            y_center: Number(this.tempDrawBox.y_center.toFixed(6)),
            width: Number(this.tempDrawBox.width.toFixed(6)),
            height: Number(this.tempDrawBox.height.toFixed(6))
          };

          const boxes = [...(store.get('currentBoxes') || []), newBox];
          store.set('currentBoxes', boxes);
          store.set('selectedBoxId', newBox.id);
          store.set('hasUnsavedChanges', true);
          store.emit('boxesChanged', boxes);
        }
        this.tempDrawBox = null;
        this.drawStartImgPos = null;
        this.render();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !this.isSpacePressed && !this._isInputElement(e.target)) {
        this.isSpacePressed = true;
        v.style.cursor = 'grab';
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.isSpacePressed = false;
        if (!this.isPanning) v.style.cursor = 'default';
      }
    });

    // Prevent context menu on right click for panning
    v.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _isInputElement(el) {
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  }

  // --- History & Undo/Redo ---
  resetHistory() {
    this.history = [];
    this.historyIndex = -1;
    this.pushHistory();
  }

  pushHistory() {
    const current = JSON.parse(JSON.stringify(store.get('currentBoxes') || []));
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    this.history.push(current);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    this.historyIndex = this.history.length - 1;
  }

  undo() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      const prevBoxes = JSON.parse(JSON.stringify(this.history[this.historyIndex]));
      store.set('currentBoxes', prevBoxes);
      store.set('hasUnsavedChanges', true);
      store.emit('boxesChanged', prevBoxes);
      this.render();
    }
  }

  redo() {
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      const nextBoxes = JSON.parse(JSON.stringify(this.history[this.historyIndex]));
      store.set('currentBoxes', nextBoxes);
      store.set('hasUnsavedChanges', true);
      store.emit('boxesChanged', nextBoxes);
      this.render();
    }
  }

  // --- Rendering Loop ---
  render() {
    const ctx = this.ctx;
    const w = this.viewportWidth;
    const h = this.viewportHeight;

    ctx.clearRect(0, 0, w, h);

    if (!this.imageLoaded || !this.image) {
      return;
    }

    // 1. Draw Image
    const sPos = this.imageToScreen(0, 0);
    const sw = this.imageWidth * this.zoom;
    const sh = this.imageHeight * this.zoom;

    // Use crisp pixel rendering for zoomed in pixels
    ctx.imageSmoothingEnabled = this.zoom < 2.0;
    ctx.drawImage(this.image, sPos.x, sPos.y, sw, sh);

    // Draw Image boundary outline
    ctx.strokeStyle = '#333a4c';
    ctx.lineWidth = 1;
    ctx.strokeRect(sPos.x, sPos.y, sw, sh);

    // 2. Draw Existing Bounding Boxes
    const boxes = store.get('currentBoxes') || [];
    const selectedId = store.get('selectedBoxId');
    const showLabels = store.get('showLabels');

    for (const box of boxes) {
      const isSelected = box.id === selectedId;
      const isHovered = box.id === this.hoveredBoxId;
      const screenBox = this.boxToScreenPixels(box);
      const classInfo = store.getClassById(box.class_id);
      const color = classInfo.color || '#3B82F6';

      // Semi-transparent box fill
      ctx.fillStyle = isSelected ? `${color}33` : (isHovered ? `${color}22` : `${color}14`);
      ctx.fillRect(screenBox.left, screenBox.top, screenBox.width, screenBox.height);

      // Box border
      ctx.strokeStyle = color;
      ctx.lineWidth = isSelected ? 2.5 : 1.8;
      if (isSelected) {
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 4;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.strokeRect(screenBox.left, screenBox.top, screenBox.width, screenBox.height);
      ctx.shadowBlur = 0;

      // Draw 8 Resize Handles on selected box
      if (isSelected) {
        const handles = this.getHandles(screenBox);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        for (const h of Object.values(handles)) {
          ctx.fillRect(h.x, h.y, h.w, h.h);
          ctx.strokeRect(h.x, h.y, h.w, h.h);
        }
      }

      // Draw Class Label Badge
      if (showLabels) {
        const badgeText = `[${box.class_id}] ${classInfo.name}`;
        ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
        const textMetrics = ctx.measureText(badgeText);
        const badgeW = textMetrics.width + 10;
        const badgeH = 18;

        let badgeX = screenBox.left;
        let badgeY = screenBox.top - badgeH;
        if (badgeY < sPos.y) badgeY = screenBox.top; // flip inside if top edge

        ctx.fillStyle = color;
        ctx.fillRect(badgeX, badgeY, badgeW, badgeH);

        ctx.fillStyle = '#ffffff';
        ctx.fillText(badgeText, badgeX + 5, badgeY + 13);
      }
    }

    // 3. Draw In-Progress Drawing Box
    if (this.isDrawingBox && this.tempDrawBox) {
      const screenBox = this.boxToScreenPixels(this.tempDrawBox);
      const classInfo = store.getClassById(this.tempDrawBox.class_id);
      const color = classInfo.color || '#3B82F6';

      ctx.fillStyle = `${color}28`;
      ctx.fillRect(screenBox.left, screenBox.top, screenBox.width, screenBox.height);

      ctx.strokeStyle = color;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.strokeRect(screenBox.left, screenBox.top, screenBox.width, screenBox.height);
      ctx.setLineDash([]);

      // Dimensions tag
      const wPx = Math.round(this.tempDrawBox.width * this.imageWidth);
      const hPx = Math.round(this.tempDrawBox.height * this.imageHeight);
      const dimText = `${wPx} × ${hPx} px`;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(dimText, screenBox.left + 4, screenBox.bottom - 6);
    }

    // 4. Draw Crosshair Alignment Guide
    if (store.get('showCrosshairs') && this.mouseScreenX > 0 && this.mouseScreenY > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);

      // Horizontal line
      ctx.beginPath();
      ctx.moveTo(0, this.mouseScreenY);
      ctx.lineTo(w, this.mouseScreenY);
      ctx.stroke();

      // Vertical line
      ctx.beginPath();
      ctx.moveTo(this.mouseScreenX, 0);
      ctx.lineTo(this.mouseScreenX, h);
      ctx.stroke();

      ctx.setLineDash([]);
    }
  }
}
