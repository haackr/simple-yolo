/**
 * Simple YOLO - Main Application Controller (Optimistic Instant Navigation & Preloading)
 */

import { store } from './state.js';
import { api } from './api.js';
import { CanvasController } from './canvas.js';
import { UIController } from './ui.js';
import { ShortcutsManager } from './shortcuts.js';

class App {
  constructor() {
    this.canvasEl = document.getElementById('annotation-canvas');
    this.viewportEl = document.getElementById('canvas-viewport');

    // In-memory caches for 0ms transitions
    this.detailsCache = new Map();     // imageId -> { image, boxes, nav }
    this.preloadedImages = new Map();  // imageId -> HTMLImageElement

    this.actions = {
      openDataset: (path) => this.openDataset(path),
      rescanDataset: () => this.rescanDataset(),
      loadImage: (id) => this.loadImage(id),
      approveAndNext: () => this.approveAndNext(),
      discardAndNext: () => this.discardAndNext(),
      prevImage: () => this.prevImage(),
      nextImage: () => this.nextImage(),
      saveAnnotations: () => this.saveAnnotations(),
      deleteSelectedBox: () => this.deleteSelectedBox(),
      deleteBox: (boxId) => this.deleteBox(boxId),
      clearAllBoxes: () => this.clearAllBoxes(),
      toggleDrawMode: () => this.toggleDrawMode(),
      setActiveClass: (classId) => this.setActiveClass(classId),
      changeBoxClass: (boxId, classId) => this.changeBoxClass(boxId, classId),
      handleNumberKey: (num) => this.handleNumberKey(num),
      deselectBox: () => this.deselectBox(),
      fitToScreen: () => this.canvasController.fitToScreen(),
      zoom100: () => this.canvasController.zoom100(),
      zoomIn: () => this.canvasController.zoomBy(1.25),
      zoomOut: () => this.canvasController.zoomBy(0.8),
      toggleCrosshairs: () => this.toggleCrosshairs(),
      toggleLabels: () => this.toggleLabels(),
      undo: () => this.canvasController.undo(),
      redo: () => this.canvasController.redo(),
      setSplitFilter: (split) => this.setSplitFilter(split),
      setStatusFilter: (status) => this.setStatusFilter(status),
      setSearchQuery: (query) => this.setSearchQuery(query),
      setSortOption: (opt) => this.setSortOption(opt),
      toggleUnreviewedFilter: () => this.toggleUnreviewedFilter(),
      openModal: (id) => this.ui.openModal(id),
      closeModal: (id) => this.ui.closeModal(id),
      closeAllModals: () => this.ui.closeAllModals(),
      saveClasses: (classes) => this.saveClasses(classes),
      runBatchAction: (action) => this.runBatchAction(action)
    };

    this.canvasController = new CanvasController(this.canvasEl, this.viewportEl);
    this.ui = new UIController(this.actions);
    this.shortcuts = new ShortcutsManager(this.actions);

    this._bindStoreReactivity();
  }

  async init() {
    try {
      const data = await api.getDataset();
      if (data.loaded) {
        this._applyDatasetData(data);
        await this.refreshQueue(true);
      } else {
        this.ui.renderHeader();
      }
    } catch (err) {
      console.error('Initialization error:', err);
      this.ui.showToast('Failed to connect to backend', 'error');
    }
  }

  _bindStoreReactivity() {
    store.on('datasetLoaded', () => this.ui.renderHeader());
    store.on('stats', () => this.ui.renderHeader());
    store.on('classes', () => this.ui.renderClassQuickbar());
    store.on('activeClassId', () => this.ui.renderClassQuickbar());
    store.on('currentImage', () => this.ui.renderImageInfo());
    store.on('currentBoxes', () => this.ui.renderImageInfo());
    store.on('selectedBoxId', () => this.ui.renderBoxesList());
    store.on('queueImages', () => this.ui.renderFilmstrip());
    store.on('currentImageId', () => this.ui.renderFilmstrip());
    store.on('zoomLevel', () => this.ui.updateToolbarStates());
    store.on('isDrawingMode', () => this.ui.updateToolbarStates());
    store.on('showCrosshairs', () => this.ui.updateToolbarStates());
    store.on('showLabels', () => this.ui.updateToolbarStates());
  }

  _applyDatasetData(data) {
    const stats = data.stats || {};
    store.update({
      datasetLoaded: true,
      datasetName: data.name,
      datasetPath: data.root_dir,
      stats: stats,
      classes: stats.classes || [],
      activeClassId: (stats.classes && stats.classes.length > 0) ? stats.classes[0].id : 0
    });
  }

  async openDataset(path) {
    try {
      this.detailsCache.clear();
      this.preloadedImages.clear();
      const res = await api.openDataset(path);
      this._applyDatasetData(res);
      this.ui.closeAllModals();
      this.ui.showToast(`Opened dataset: ${res.name}`, 'success');
      await this.refreshQueue(true);
    } catch (err) {
      this.ui.showToast(err.message, 'error');
    }
  }

  async rescanDataset() {
    try {
      this.detailsCache.clear();
      this.preloadedImages.clear();
      const res = await api.rescanDataset();
      store.set('stats', res.stats);
      store.set('classes', res.stats.classes || []);
      this.ui.showToast('Dataset directory rescanned', 'success');
      await this.refreshQueue(false);
    } catch (err) {
      this.ui.showToast('Failed to rescan directory', 'error');
    }
  }

  async refreshQueue(autoLoadFirst = false) {
    try {
      const params = {
        split: store.get('splitFilter'),
        status: store.get('statusFilter'),
        class_id: store.get('classFilter'),
        search: store.get('searchQuery'),
        sort_by: store.get('sortBy'),
        sort_order: store.get('sortOrder'),
        offset: 0,
        limit: 1000
      };

      const res = await api.getImages(params);
      store.set('queueImages', res.images || []);
      store.set('queueTotal', res.total);

      if (autoLoadFirst && res.images && res.images.length > 0) {
        const unreviewed = res.images.find(img => img.status === 'unreviewed');
        const targetId = unreviewed ? unreviewed.id : res.images[0].id;
        await this.loadImage(targetId);
      } else if (res.images.length === 0) {
        store.set('currentImageId', null);
        store.set('currentImage', null);
        store.set('currentBoxes', []);
        this.canvasController.loadImage('', null);
      }
    } catch (err) {
      console.error('Failed to fetch images queue:', err);
    }
  }

  // Preload an image's details and pixel buffer in background
  preload(imageId) {
    if (!imageId) return;

    // 1. Preload image details
    if (!this.detailsCache.has(imageId)) {
      const filterParams = {
        split: store.get('splitFilter'),
        status: store.get('statusFilter'),
        class_id: store.get('classFilter'),
        search: store.get('searchQuery')
      };
      api.getImageDetails(imageId, filterParams).then(data => {
        this.detailsCache.set(imageId, data);
      }).catch(() => {});
    }

    // 2. Preload image file into browser cache & Image element
    if (!this.preloadedImages.has(imageId)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = api.getImageFileUrl(imageId);
      this.preloadedImages.set(imageId, img);
    }
  }

  // Preload next and previous items around current image
  triggerPreloads(nav) {
    if (!nav) return;
    if (nav.next_unreviewed_id) this.preload(nav.next_unreviewed_id);
    if (nav.next_id) this.preload(nav.next_id);
    if (nav.prev_id) this.preload(nav.prev_id);
  }

  async loadImage(imageId) {
    if (!imageId) return;

    // Auto-save unsaved modifications on current image in background
    if (store.get('hasUnsavedChanges') && store.get('currentImageId')) {
      this.saveAnnotations(false);
    }

    // Instant switch if cached
    if (this.detailsCache.has(imageId)) {
      const data = this.detailsCache.get(imageId);
      this._applyLoadedImageData(imageId, data);
      this.triggerPreloads(data.nav);
      return;
    }

    try {
      const filterParams = {
        split: store.get('splitFilter'),
        status: store.get('statusFilter'),
        class_id: store.get('classFilter'),
        search: store.get('searchQuery')
      };

      const data = await api.getImageDetails(imageId, filterParams);
      this.detailsCache.set(imageId, data);
      this._applyLoadedImageData(imageId, data);
      this.triggerPreloads(data.nav);
    } catch (err) {
      this.ui.showToast(`Error loading image: ${err.message}`, 'error');
    }
  }

  _applyLoadedImageData(imageId, data) {
    store.set('currentImageId', imageId);
    store.set('currentImage', data.image);
    store.set('currentBoxes', data.boxes || []);
    store.set('currentNav', data.nav);
    store.set('selectedBoxId', null);
    store.set('hasUnsavedChanges', false);

    const cachedImgEl = this.preloadedImages.get(imageId);
    const imgSource = (cachedImgEl && cachedImgEl.complete) ? cachedImgEl : api.getImageFileUrl(imageId);

    this.canvasController.loadImage(imgSource, (w, h) => {
      data.image.width = w;
      data.image.height = h;
      this.ui.renderImageInfo();
    });
  }

  saveAnnotations(showNotification = true, newStatus = null) {
    const currentId = store.get('currentImageId');
    if (!currentId) return;

    const boxes = store.get('currentBoxes') || [];
    const status = newStatus || (store.get('currentImage')?.status === 'discarded' ? 'discarded' : 'approved');

    store.set('hasUnsavedChanges', false);

    // Update in memory & cache immediately
    if (this.detailsCache.has(currentId)) {
      const cached = this.detailsCache.get(currentId);
      cached.boxes = boxes;
      cached.image.status = status;
      cached.image.box_count = boxes.length;
    }

    // Fire save to server
    api.saveImageAnnotations(currentId, boxes, status).then(res => {
      store.set('stats', res.stats);
      store.set('classes', res.stats.classes || []);

      const queue = store.get('queueImages') || [];
      const item = queue.find(img => img.id === currentId);
      if (item) {
        item.status = res.image.status;
        item.box_count = res.image.box_count;
        item.classes_present = res.image.classes_present;
        store.set('queueImages', [...queue]);
      }

      if (showNotification) {
        this.ui.showToast('Annotations saved', 'success');
      }
    }).catch(err => {
      this.ui.showToast(`Failed to save: ${err.message}`, 'error');
    });
  }

  approveAndNext() {
    const currentId = store.get('currentImageId');
    if (!currentId) return;

    const nav = store.get('currentNav');
    const boxes = store.get('currentBoxes') || [];

    // 1. Optimistic instant local update
    const queue = store.get('queueImages') || [];
    const item = queue.find(img => img.id === currentId);
    if (item) {
      item.status = 'approved';
      item.box_count = boxes.length;
      store.set('queueImages', [...queue]);
    }
    const cur = store.get('currentImage');
    if (cur) {
      cur.status = 'approved';
      cur.box_count = boxes.length;
      store.set('currentImage', { ...cur });
    }

    // 2. Fire backend save asynchronously
    this.saveAnnotations(false, 'approved');

    // 3. Instant advance to next image
    const nextTargetId = nav?.next_unreviewed_id || nav?.next_id;
    if (nextTargetId && nextTargetId !== currentId) {
      this.loadImage(nextTargetId);
    } else {
      this.ui.showToast('🎉 All images reviewed in queue!', 'info');
    }
  }

  discardAndNext() {
    const currentId = store.get('currentImageId');
    if (!currentId) return;

    const nav = store.get('currentNav');

    // 1. Optimistic instant local update
    const queue = store.get('queueImages') || [];
    const item = queue.find(img => img.id === currentId);
    if (item) {
      item.status = 'discarded';
      store.set('queueImages', [...queue]);
    }
    const cur = store.get('currentImage');
    if (cur) {
      cur.status = 'discarded';
      store.set('currentImage', { ...cur });
    }

    // 2. Fire backend update asynchronously
    api.setImageStatus(currentId, 'discarded').then(res => {
      store.set('stats', res.stats);
    }).catch(() => {});

    // 3. Instant advance
    const nextTargetId = nav?.next_unreviewed_id || nav?.next_id;
    if (nextTargetId && nextTargetId !== currentId) {
      this.loadImage(nextTargetId);
    } else {
      this.ui.showToast('🎉 All images reviewed in queue!', 'info');
    }
  }

  prevImage() {
    const nav = store.get('currentNav');
    if (nav?.prev_id) {
      this.loadImage(nav.prev_id);
    } else {
      this.ui.showToast('At the beginning of queue', 'info');
    }
  }

  nextImage() {
    const nav = store.get('currentNav');
    if (nav?.next_id) {
      this.loadImage(nav.next_id);
    } else {
      this.ui.showToast('At the end of queue', 'info');
    }
  }

  setActiveClass(classId) {
    const cid = Number(classId);
    store.set('activeClassId', cid);

    const selectedId = store.get('selectedBoxId');
    if (selectedId) {
      this.changeBoxClass(selectedId, cid);
    }
  }

  handleNumberKey(num) {
    const classes = store.get('classes') || [];
    const found = classes.find(c => c.id === num);
    if (found) {
      this.setActiveClass(num);
      this.ui.showToast(`Active class: [${num}] ${found.name}`, 'info');
    } else {
      this.setActiveClass(num);
    }
  }

  changeBoxClass(boxId, newClassId) {
    const boxes = store.get('currentBoxes') || [];
    const box = boxes.find(b => b.id === boxId);
    if (box) {
      this.canvasController.pushHistory();
      box.class_id = Number(newClassId);
      store.set('currentBoxes', [...boxes]);
      store.set('hasUnsavedChanges', true);
      this.canvasController.render();
      this.ui.renderBoxesList();
    }
  }

  deleteSelectedBox() {
    const selectedId = store.get('selectedBoxId');
    if (selectedId) {
      this.deleteBox(selectedId);
    }
  }

  deleteBox(boxId) {
    const boxes = store.get('currentBoxes') || [];
    this.canvasController.pushHistory();
    const updated = boxes.filter(b => b.id !== boxId);
    store.set('currentBoxes', updated);
    store.set('selectedBoxId', null);
    store.set('hasUnsavedChanges', true);
    this.canvasController.render();
  }

  clearAllBoxes() {
    const boxes = store.get('currentBoxes') || [];
    if (boxes.length === 0) return;
    this.canvasController.pushHistory();
    store.set('currentBoxes', []);
    store.set('selectedBoxId', null);
    store.set('hasUnsavedChanges', true);
    this.canvasController.render();
    this.ui.showToast('Cleared all boxes on current image', 'info');
  }

  toggleDrawMode() {
    const current = store.get('isDrawingMode');
    store.set('isDrawingMode', !current);
    this.ui.showToast(!current ? 'Draw Mode Enabled (Drag on canvas)' : 'Draw Mode Disabled', 'info');
  }

  toggleCrosshairs() {
    const current = store.get('showCrosshairs');
    store.set('showCrosshairs', !current);
  }

  toggleLabels() {
    const current = store.get('showLabels');
    store.set('showLabels', !current);
  }

  deselectBox() {
    store.set('selectedBoxId', null);
    if (store.get('isDrawingMode')) {
      store.set('isDrawingMode', false);
    }
  }

  async setSplitFilter(split) {
    this.detailsCache.clear();
    store.set('splitFilter', split);
    this.ui.renderHeader();
    await this.refreshQueue(true);
  }

  async setStatusFilter(status) {
    this.detailsCache.clear();
    store.set('statusFilter', status);
    this.ui.renderHeader();
    await this.refreshQueue(true);
  }

  async toggleUnreviewedFilter() {
    const cur = store.get('statusFilter');
    const next = cur === 'unreviewed' ? 'all' : 'unreviewed';
    await this.setStatusFilter(next);
    this.ui.showToast(`Filter: ${next === 'unreviewed' ? 'Unreviewed Only' : 'All Images'}`, 'info');
  }

  async setSearchQuery(query) {
    this.detailsCache.clear();
    store.set('searchQuery', query);
    await this.refreshQueue(true);
  }

  async setSortOption(opt) {
    let sortBy = 'index';
    let sortOrder = 'asc';

    if (opt === 'name_asc') { sortBy = 'name'; sortOrder = 'asc'; }
    else if (opt === 'name_desc') { sortBy = 'name'; sortOrder = 'desc'; }
    else if (opt === 'box_count_desc') { sortBy = 'box_count'; sortOrder = 'desc'; }
    else if (opt === 'box_count_asc') { sortBy = 'box_count'; sortOrder = 'asc'; }
    else if (opt === 'status_asc') { sortBy = 'status'; sortOrder = 'asc'; }

    this.detailsCache.clear();
    store.set('sortBy', sortBy);
    store.set('sortOrder', sortOrder);
    await this.refreshQueue(false);
  }

  async saveClasses(newClasses) {
    try {
      const res = await api.updateClasses(newClasses);
      store.set('stats', res.stats);
      store.set('classes', res.stats.classes || []);
      this.ui.closeModal('modal-classes');
      this.ui.showToast('Classes updated', 'success');
      this.canvasController.render();
    } catch (err) {
      this.ui.showToast(`Failed to update classes: ${err.message}`, 'error');
    }
  }

  async runBatchAction(action) {
    try {
      this.detailsCache.clear();
      const res = await api.batchAction(action);
      store.set('stats', res.stats);
      this.ui.closeModal('modal-batch');
      this.ui.showToast(`Batch action completed (${res.affected} images updated)`, 'success');
      await this.refreshQueue(false);
    } catch (err) {
      this.ui.showToast(`Batch action failed: ${err.message}`, 'error');
    }
  }
}

// Instantiate and start app on page load
document.addEventListener('DOMContentLoaded', () => {
  const app = new App();
  app.init();
});
