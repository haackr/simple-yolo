/**
 * Simple YOLO - Central Reactive State Store
 */

class Store {
  constructor() {
    this._listeners = new Map();
    this._state = {
      datasetLoaded: false,
      datasetName: 'No dataset loaded',
      datasetPath: null,
      stats: {
        total_images: 0,
        reviewed_images: 0,
        approved_images: 0,
        discarded_images: 0,
        unreviewed_images: 0,
        total_boxes: 0,
        splits: {},
        classes: []
      },
      classes: [],
      activeClassId: 0,

      // Filters
      splitFilter: 'all',
      statusFilter: 'all',
      classFilter: -1,
      searchQuery: '',
      sortBy: 'index',
      sortOrder: 'asc',

      // Images Queue
      queueImages: [],
      queueTotal: 0,
      currentImageId: null,
      currentImage: null,
      currentNav: null,
      currentBoxes: [],
      selectedBoxId: null,

      // Canvas / Editing flags
      isDrawingMode: false,
      showCrosshairs: true,
      showLabels: true,
      hasUnsavedChanges: false,
      zoomLevel: 1.0
    };
  }

  get(key) {
    return this._state[key];
  }

  getAll() {
    return { ...this._state };
  }

  set(key, value, silent = false) {
    const oldValue = this._state[key];
    this._state[key] = value;
    if (!silent) {
      this.emit(key, value, oldValue);
      this.emit('stateChange', { key, value, oldValue });
    }
  }

  update(partial, silent = false) {
    for (const [key, value] of Object.entries(partial)) {
      this.set(key, value, silent);
    }
  }

  on(event, callback) {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (this._listeners.has(event)) {
      this._listeners.get(event).delete(callback);
    }
  }

  emit(event, ...args) {
    if (this._listeners.has(event)) {
      for (const callback of this._listeners.get(event)) {
        try {
          callback(...args);
        } catch (err) {
          console.error(`Error in event listener for '${event}':`, err);
        }
      }
    }
  }

  getClassById(classId) {
    const found = this._state.classes.find(c => c.id === Number(classId));
    if (found) return found;
    return {
      id: Number(classId),
      name: `class_${classId}`,
      color: '#3B82F6',
      count: 0
    };
  }
}

export const store = new Store();
