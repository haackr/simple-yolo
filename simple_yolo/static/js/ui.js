/**
 * Simple YOLO - UI Components & DOM Controller
 */

import { store } from './state.js';
import { api } from './api.js';

export class UIController {
  constructor(actions) {
    this.actions = actions;
    this._bindDOMEvents();
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    else if (type === 'error') icon = '⚠️';

    toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 2500);
  }

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.add('open');
      if (modalId === 'modal-open-folder') {
        const input = document.getElementById('input-dataset-path');
        if (input) {
          input.value = store.get('datasetPath') || '';
          setTimeout(() => input.focus(), 50);
        }
        this.renderRecentDatasets();
      } else if (modalId === 'modal-stats') {
        this.renderStatsModal();
      } else if (modalId === 'modal-classes') {
        this.renderClassesModal();
      }
    }
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('open');
  }

  closeAllModals() {
    document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
  }

  _bindDOMEvents() {
    // Header modal triggers
    document.getElementById('btn-open-folder')?.addEventListener('click', () => this.openModal('modal-open-folder'));
    document.getElementById('btn-empty-open')?.addEventListener('click', () => this.openModal('modal-open-folder'));
    document.getElementById('btn-stats')?.addEventListener('click', () => this.openModal('modal-stats'));
    document.getElementById('btn-shortcuts')?.addEventListener('click', () => this.openModal('modal-shortcuts'));
    document.getElementById('btn-batch')?.addEventListener('click', () => this.openModal('modal-batch'));
    document.getElementById('btn-edit-classes')?.addEventListener('click', () => this.openModal('modal-classes'));

    // Rescan button
    document.getElementById('btn-rescan')?.addEventListener('click', () => this.actions.rescanDataset());

    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const targetId = btn.getAttribute('data-close');
        this.closeModal(targetId);
      });
    });

    // Close modal on background overlay click
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.remove('open');
      });
    });

    // Open dataset path submission
    document.getElementById('btn-submit-open-path')?.addEventListener('click', () => {
      const input = document.getElementById('input-dataset-path');
      if (input && input.value.trim()) {
        this.actions.openDataset(input.value.trim());
      }
    });

    document.getElementById('input-dataset-path')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const input = document.getElementById('input-dataset-path');
        if (input && input.value.trim()) {
          this.actions.openDataset(input.value.trim());
        }
      }
    });

    // Action buttons in sidebar
    document.getElementById('btn-action-approve')?.addEventListener('click', () => this.actions.approveAndNext());
    document.getElementById('btn-action-discard')?.addEventListener('click', () => this.actions.discardAndNext());
    document.getElementById('btn-action-prev')?.addEventListener('click', () => this.actions.prevImage());
    document.getElementById('btn-action-save')?.addEventListener('click', () => this.actions.saveAnnotations());
    document.getElementById('btn-add-box')?.addEventListener('click', () => this.actions.toggleDrawMode());
    document.getElementById('btn-clear-boxes')?.addEventListener('click', () => this.actions.clearAllBoxes());

    // Canvas floating toolbar
    document.getElementById('btn-tool-draw')?.addEventListener('click', () => this.actions.toggleDrawMode());
    document.getElementById('btn-tool-fit')?.addEventListener('click', () => this.actions.fitToScreen());
    document.getElementById('btn-tool-100')?.addEventListener('click', () => this.actions.zoom100());
    document.getElementById('btn-tool-zoomin')?.addEventListener('click', () => this.actions.zoomIn());
    document.getElementById('btn-tool-zoomout')?.addEventListener('click', () => this.actions.zoomOut());
    document.getElementById('btn-tool-crosshair')?.addEventListener('click', () => this.actions.toggleCrosshairs());
    document.getElementById('btn-tool-labels')?.addEventListener('click', () => this.actions.toggleLabels());
    document.getElementById('btn-tool-undo')?.addEventListener('click', () => this.actions.undo());
    document.getElementById('btn-tool-redo')?.addEventListener('click', () => this.actions.redo());

    // Split filter tabs
    document.querySelectorAll('.split-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const split = tab.getAttribute('data-split');
        this.actions.setSplitFilter(split);
      });
    });

    // Status filter pills
    document.querySelectorAll('.filter-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const status = pill.getAttribute('data-status');
        this.actions.setStatusFilter(status);
      });
    });

    // Queue search & sort
    const searchInput = document.getElementById('queue-search-input');
    let searchDebounce = null;
    searchInput?.addEventListener('input', (e) => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        this.actions.setSearchQuery(e.target.value);
      }, 250);
    });

    document.getElementById('queue-sort-select')?.addEventListener('change', (e) => {
      this.actions.setSortOption(e.target.value);
    });

    // Filmstrip toggle collapse
    document.getElementById('btn-toggle-filmstrip')?.addEventListener('click', () => {
      const fs = document.getElementById('app-filmstrip');
      if (fs) fs.classList.toggle('collapsed');
    });

    // Batch operations buttons
    document.querySelectorAll('.batch-op-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-action');
        this.actions.runBatchAction(action);
      });
    });

    // Quick add class button
    document.getElementById('btn-quick-add-class')?.addEventListener('click', () => {
      this.promptAddClass();
    });

    // Classes modal buttons
    document.getElementById('btn-modal-add-class')?.addEventListener('click', () => {
      this.addClassToModalEditor();
    });

    document.getElementById('btn-save-classes')?.addEventListener('click', () => {
      this.saveClassesFromModal();
    });
  }

  // --- Rendering Functions ---

  renderHeader() {
    const loaded = store.get('datasetLoaded');
    const name = store.get('datasetName');
    const path = store.get('datasetPath');
    const stats = store.get('stats') || {};

    const nameLabel = document.getElementById('dataset-name-label');
    if (nameLabel) {
      nameLabel.textContent = loaded ? name : 'No dataset loaded';
      nameLabel.title = path || '';
    }

    // Toggle Empty State Card
    const emptyOverlay = document.getElementById('canvas-empty-state');
    if (emptyOverlay) {
      emptyOverlay.style.display = loaded ? 'none' : 'flex';
    }

    // Split tabs active state
    const currentSplit = store.get('splitFilter');
    document.querySelectorAll('.split-tab').forEach(tab => {
      tab.classList.toggle('active', tab.getAttribute('data-split') === currentSplit);
    });

    // Status filter active state
    const currentStatus = store.get('statusFilter');
    document.querySelectorAll('.filter-pill').forEach(pill => {
      pill.classList.toggle('active', pill.getAttribute('data-status') === currentStatus);
    });

    // Update Progress Bar
    const total = stats.total_images || 0;
    const reviewed = (stats.approved_images || 0) + (stats.discarded_images || 0);
    const approved = stats.approved_images || 0;
    const discarded = stats.discarded_images || 0;

    const approvedPct = total > 0 ? (approved / total) * 100 : 0;
    const discardedPct = total > 0 ? (discarded / total) * 100 : 0;
    const totalPct = total > 0 ? Math.round((reviewed / total) * 100) : 0;

    const appSeg = document.getElementById('progress-bar-approved');
    if (appSeg) appSeg.style.width = `${approvedPct}%`;

    const discSeg = document.getElementById('progress-bar-discarded');
    if (discSeg) discSeg.style.width = `${discardedPct}%`;

    const countsEl = document.getElementById('progress-counts');
    if (countsEl) countsEl.textContent = `${reviewed} / ${total}`;

    const pctEl = document.getElementById('progress-percent');
    if (pctEl) pctEl.textContent = `${totalPct}%`;
  }

  renderClassQuickbar() {
    const classes = store.get('classes') || [];
    const activeClassId = store.get('activeClassId');
    const container = document.getElementById('class-pills-list');
    if (!container) return;

    container.innerHTML = '';
    classes.forEach(c => {
      const pill = document.createElement('button');
      pill.className = `class-pill ${c.id === activeClassId ? 'active' : ''}`;
      pill.title = `Class ID: ${c.id} (Press ${c.id < 10 ? c.id : ''} to select)`;
      pill.innerHTML = `
        <span class="class-pill-dot" style="background-color: ${c.color}"></span>
        <span class="class-pill-num">${c.id}</span>
        <span class="class-pill-name">${c.name}</span>
      `;
      pill.addEventListener('click', () => {
        this.actions.setActiveClass(c.id);
      });
      container.appendChild(pill);
    });

    // Also update sidebar classes summary
    this.renderSidebarClassesList();
  }

  renderSidebarClassesList() {
    const classes = store.get('classes') || [];
    const container = document.getElementById('sidebar-classes-list');
    if (!container) return;

    container.innerHTML = '';
    classes.forEach(c => {
      const row = document.createElement('div');
      row.className = 'sidebar-class-row';
      row.innerHTML = `
        <div class="sidebar-class-left">
          <span class="class-pill-dot" style="background-color: ${c.color}"></span>
          <span style="font-weight:600; color:var(--text-primary);">[${c.id}] ${c.name}</span>
        </div>
        <span class="sidebar-class-count">${c.count || 0} boxes</span>
      `;
      container.appendChild(row);
    });
  }

  renderImageInfo() {
    const img = store.get('currentImage');
    const nav = store.get('currentNav');
    const boxes = store.get('currentBoxes') || [];

    const nameEl = document.getElementById('current-image-name');
    const badgeEl = document.getElementById('current-image-status-badge');
    const dimEl = document.getElementById('current-image-dimensions');
    const splitEl = document.getElementById('current-image-split');
    const labelPathEl = document.getElementById('current-image-labelpath');
    const boxCountBadge = document.getElementById('box-count-badge');
    const filmstripIndex = document.getElementById('filmstrip-index-display');

    if (!img) {
      if (nameEl) nameEl.textContent = '--';
      if (badgeEl) { badgeEl.className = 'status-badge unreviewed'; badgeEl.textContent = 'None'; }
      if (dimEl) dimEl.textContent = '-- x --';
      if (splitEl) splitEl.textContent = '--';
      if (labelPathEl) labelPathEl.textContent = '--';
      if (boxCountBadge) boxCountBadge.textContent = '0';
      if (filmstripIndex) filmstripIndex.textContent = 'Image 0 of 0';
      return;
    }

    if (nameEl) {
      nameEl.textContent = img.filename;
      nameEl.title = img.rel_path;
    }

    if (badgeEl) {
      badgeEl.className = `status-badge ${img.status}`;
      badgeEl.textContent = img.status;
    }

    if (dimEl) dimEl.textContent = `${img.width} × ${img.height} px`;
    if (splitEl) splitEl.textContent = img.split;
    if (labelPathEl) {
      labelPathEl.textContent = img.label_rel_path || '(New .txt will be created)';
      labelPathEl.title = img.label_rel_path || '';
    }

    if (boxCountBadge) boxCountBadge.textContent = boxes.length.toString();

    if (filmstripIndex && nav) {
      const idx = (nav.current_index !== undefined && nav.current_index >= 0) ? nav.current_index + 1 : 0;
      filmstripIndex.textContent = `Image ${idx} of ${nav.total_filtered || 0}`;
    }

    this.renderBoxesList();
  }

  renderBoxesList() {
    const container = document.getElementById('boxes-list');
    const boxes = store.get('currentBoxes') || [];
    const selectedId = store.get('selectedBoxId');
    const classes = store.get('classes') || [];

    if (!container) return;

    if (boxes.length === 0) {
      container.innerHTML = `<div class="empty-boxes-msg">No bounding boxes. Drag on the image or press W to draw.</div>`;
      return;
    }

    container.innerHTML = '';
    boxes.forEach((box, idx) => {
      const classInfo = store.getClassById(box.class_id);
      const isSelected = box.id === selectedId;

      const item = document.createElement('div');
      item.className = `box-item ${isSelected ? 'selected' : ''}`;
      
      const img = store.get('currentImage');
      const wPx = img ? Math.round(box.width * img.width) : Math.round(box.width * 1000);
      const hPx = img ? Math.round(box.height * img.height) : Math.round(box.height * 1000);

      // Create class dropdown options
      const optionsHtml = classes.map(c => 
        `<option value="${c.id}" ${c.id === box.class_id ? 'selected' : ''}>[${c.id}] ${c.name}</option>`
      ).join('');

      item.innerHTML = `
        <div class="box-item-left">
          <span class="class-pill-dot" style="background-color: ${classInfo.color}"></span>
          <select class="box-class-select">
            ${optionsHtml}
          </select>
          <span class="box-dim-text">${wPx}×${hPx}</span>
        </div>
        <button class="btn-delete-box" title="Delete box (Backspace)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
      `;

      // Select box on click
      item.addEventListener('click', (e) => {
        if (e.target.tagName !== 'SELECT' && !e.target.closest('.btn-delete-box')) {
          store.set('selectedBoxId', box.id);
        }
      });

      // Class dropdown change
      const selectEl = item.querySelector('.box-class-select');
      selectEl.addEventListener('change', (e) => {
        this.actions.changeBoxClass(box.id, parseInt(e.target.value, 10));
      });

      // Delete button
      const deleteBtn = item.querySelector('.btn-delete-box');
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.actions.deleteBox(box.id);
      });

      container.appendChild(item);
    });
  }

  renderFilmstrip() {
    const track = document.getElementById('filmstrip-track');
    const images = store.get('queueImages') || [];
    const currentId = store.get('currentImageId');

    if (!track) return;
    track.innerHTML = '';

    images.forEach(img => {
      const card = document.createElement('div');
      card.className = `thumb-card ${img.id === currentId ? 'active' : ''}`;
      card.id = `thumb-${img.id}`;

      let badgeSymbol = '';
      if (img.status === 'approved') badgeSymbol = '✓';
      else if (img.status === 'discarded') badgeSymbol = '✗';
      else badgeSymbol = '•';

      card.innerHTML = `
        <div class="thumb-img-wrap">
          <img src="${api.getThumbnailUrl(img.id)}" loading="lazy" alt="${img.filename}" />
          <div class="thumb-status-badge ${img.status}" title="${img.status}">${badgeSymbol}</div>
        </div>
        <div class="thumb-footer">
          <span class="thumb-name" title="${img.filename}">${img.filename}</span>
          <span class="thumb-box-count" title="${img.box_count} boxes">${img.box_count}b</span>
        </div>
      `;

      card.addEventListener('click', () => {
        this.actions.loadImage(img.id);
      });

      track.appendChild(card);
    });

    // Auto-scroll active card into view
    if (currentId) {
      const activeCard = document.getElementById(`thumb-${currentId}`);
      if (activeCard) {
        activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }

  renderRecentDatasets() {
    const container = document.getElementById('recent-datasets-list');
    if (!container) return;

    api.getDataset().then(data => {
      const recents = data.recent || [];
      if (recents.length === 0) {
        container.innerHTML = `<div class="recent-item empty">No recent datasets</div>`;
        return;
      }
      container.innerHTML = '';
      recents.forEach(path => {
        const item = document.createElement('div');
        item.className = 'recent-item';
        item.textContent = path;
        item.addEventListener('click', () => {
          this.actions.openDataset(path);
        });
        container.appendChild(item);
      });
    }).catch(() => {});
  }

  renderStatsModal() {
    const stats = store.get('stats') || {};
    const overviewGrid = document.getElementById('stats-overview-grid');
    const distContainer = document.getElementById('class-distribution-list');

    if (overviewGrid) {
      overviewGrid.innerHTML = `
        <div class="stat-card">
          <div class="stat-num">${stats.total_images || 0}</div>
          <div class="stat-label">Total Images</div>
        </div>
        <div class="stat-card">
          <div class="stat-num" style="color:var(--accent-green);">${stats.approved_images || 0}</div>
          <div class="stat-label">Approved</div>
        </div>
        <div class="stat-card">
          <div class="stat-num" style="color:var(--accent-red);">${stats.discarded_images || 0}</div>
          <div class="stat-label">Discarded</div>
        </div>
        <div class="stat-card">
          <div class="stat-num" style="color:var(--accent-amber);">${stats.total_boxes || 0}</div>
          <div class="stat-label">Total Boxes</div>
        </div>
      `;
    }

    if (distContainer) {
      const classes = stats.classes || [];
      const totalBoxes = stats.total_boxes || 1;

      distContainer.innerHTML = '';
      classes.forEach(c => {
        const pct = Math.round(((c.count || 0) / totalBoxes) * 100);
        const row = document.createElement('div');
        row.className = 'class-dist-row';
        row.innerHTML = `
          <div class="class-dist-name" title="${c.name}">[${c.id}] ${c.name}</div>
          <div class="class-dist-bar-track">
            <div class="class-dist-bar-fill" style="width:${pct}%; background-color:${c.color}"></div>
          </div>
          <div class="class-dist-count">${c.count || 0} (${pct}%)</div>
        `;
        distContainer.appendChild(row);
      });
    }
  }

  renderClassesModal() {
    const container = document.getElementById('classes-editor-list');
    const classes = store.get('classes') || [];
    if (!container) return;

    container.innerHTML = '';
    classes.forEach(c => {
      this.createClassEditorRow(container, c.id, c.name, c.color);
    });
  }

  createClassEditorRow(container, id, name, color) {
    const row = document.createElement('div');
    row.className = 'class-edit-row';
    row.innerHTML = `
      <span class="class-edit-id">${id}</span>
      <input type="text" class="class-edit-name-input" value="${name}" placeholder="class name" />
      <input type="color" class="class-edit-color-picker" value="${color}" />
    `;
    container.appendChild(row);
  }

  addClassToModalEditor() {
    const container = document.getElementById('classes-editor-list');
    if (!container) return;
    const currentRows = container.querySelectorAll('.class-edit-row');
    const nextId = currentRows.length;
    this.createClassEditorRow(container, nextId, `class_${nextId}`, '#3B82F6');
  }

  saveClassesFromModal() {
    const container = document.getElementById('classes-editor-list');
    if (!container) return;

    const rows = container.querySelectorAll('.class-edit-row');
    const newClasses = [];
    rows.forEach(row => {
      const id = parseInt(row.querySelector('.class-edit-id').textContent, 10);
      const name = row.querySelector('.class-edit-name-input').value.trim();
      const color = row.querySelector('.class-edit-color-picker').value;
      if (name) {
        newClasses.push({ id, name, color });
      }
    });

    this.actions.saveClasses(newClasses);
  }

  promptAddClass() {
    const className = prompt('Enter new class name:');
    if (className && className.trim()) {
      const classes = store.get('classes') || [];
      const nextId = classes.length;
      const updated = [...classes, { id: nextId, name: className.trim(), color: '#10B981' }];
      this.actions.saveClasses(updated);
    }
  }

  updateToolbarStates() {
    const isDrawing = store.get('isDrawingMode');
    const showCrosshair = store.get('showCrosshairs');
    const showLabels = store.get('showLabels');
    const zoomLevel = store.get('zoomLevel') || 1.0;

    document.getElementById('btn-tool-draw')?.classList.toggle('active', isDrawing);
    document.getElementById('btn-tool-crosshair')?.classList.toggle('active', showCrosshair);
    document.getElementById('btn-tool-labels')?.classList.toggle('active', showLabels);

    const zoomEl = document.getElementById('canvas-zoom-level');
    if (zoomEl) zoomEl.textContent = `${Math.round(zoomLevel * 100)}%`;
  }
}
