/**
 * Simple YOLO - REST API Client
 */

export const api = {
  async getDataset() {
    const res = await fetch('/api/dataset');
    if (!res.ok) throw new Error('Failed to fetch dataset info');
    return res.json();
  },

  async openDataset(path) {
    const res = await fetch('/api/dataset/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Failed to open directory' }));
      throw new Error(err.detail || 'Failed to open directory');
    }
    return res.json();
  },

  async rescanDataset() {
    const res = await fetch('/api/dataset/rescan', { method: 'POST' });
    if (!res.ok) throw new Error('Failed to rescan dataset');
    return res.json();
  },

  async getImages(params = {}) {
    const searchParams = new URLSearchParams();
    if (params.split && params.split !== 'all') searchParams.set('split', params.split);
    if (params.status && params.status !== 'all') searchParams.set('status', params.status);
    if (params.class_id !== undefined && params.class_id !== null && params.class_id >= 0) {
      searchParams.set('class_id', params.class_id);
    }
    if (params.search) searchParams.set('search', params.search);
    if (params.sort_by) searchParams.set('sort_by', params.sort_by);
    if (params.sort_order) searchParams.set('sort_order', params.sort_order);
    if (params.offset !== undefined) searchParams.set('offset', params.offset);
    if (params.limit !== undefined) searchParams.set('limit', params.limit);

    const res = await fetch(`/api/images?${searchParams.toString()}`);
    if (!res.ok) throw new Error('Failed to list images');
    return res.json();
  },

  async getImageDetails(imageId, filterParams = {}) {
    const searchParams = new URLSearchParams();
    if (filterParams.split && filterParams.split !== 'all') searchParams.set('split', filterParams.split);
    if (filterParams.status && filterParams.status !== 'all') searchParams.set('status', filterParams.status);
    if (filterParams.class_id !== undefined && filterParams.class_id !== null && filterParams.class_id >= 0) {
      searchParams.set('class_id', filterParams.class_id);
    }
    if (filterParams.search) searchParams.set('search', filterParams.search);

    const res = await fetch(`/api/image/${imageId}?${searchParams.toString()}`);
    if (!res.ok) throw new Error(`Failed to fetch image ${imageId}`);
    return res.json();
  },

  getImageFileUrl(imageId) {
    return `/api/image-file/${imageId}`;
  },

  getThumbnailUrl(imageId) {
    return `/api/thumbnail/${imageId}`;
  },

  async saveImageAnnotations(imageId, boxes, status = 'approved') {
    const res = await fetch(`/api/image/${imageId}/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boxes, status })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Failed to save annotations' }));
      throw new Error(err.detail || 'Failed to save annotations');
    }
    return res.json();
  },

  async setImageStatus(imageId, status) {
    const res = await fetch(`/api/image/${imageId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (!res.ok) throw new Error('Failed to update status');
    return res.json();
  },

  async updateClasses(classes) {
    const res = await fetch('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classes })
    });
    if (!res.ok) throw new Error('Failed to update classes');
    return res.json();
  },

  async batchAction(action, imageIds = null) {
    const res = await fetch('/api/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, image_ids: imageIds })
    });
    if (!res.ok) throw new Error('Failed to execute batch action');
    return res.json();
  }
};
