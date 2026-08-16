/**
 * Simple YOLO - High-Velocity Keyboard Shortcuts Manager
 */

export class ShortcutsManager {
  constructor(actions) {
    this.actions = actions;
    this._bindGlobalKeys();
  }

  _isInputActive() {
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || active.isContentEditable;
  }

  _isAnyModalOpen() {
    return document.querySelector('.modal-overlay.open') !== null;
  }

  _bindGlobalKeys() {
    window.addEventListener('keydown', (e) => {
      // If typing in an input field, only handle Escape or Enter in specific contexts
      if (this._isInputActive()) {
        if (e.key === 'Escape') {
          document.activeElement.blur();
          this.actions.closeAllModals();
        }
        return;
      }

      // If a modal is open, Escape closes it
      if (this._isAnyModalOpen()) {
        if (e.key === 'Escape') {
          this.actions.closeAllModals();
        }
        return;
      }

      const hasCmdOrCtrl = e.metaKey || e.ctrlKey;

      // Undo: Cmd/Ctrl + Z
      if (hasCmdOrCtrl && e.code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        this.actions.undo();
        return;
      }

      // Redo: Cmd/Ctrl + Shift + Z or Cmd/Ctrl + Y
      if ((hasCmdOrCtrl && e.code === 'KeyZ' && e.shiftKey) || (hasCmdOrCtrl && e.code === 'KeyY')) {
        e.preventDefault();
        this.actions.redo();
        return;
      }

      // Save: Cmd/Ctrl + S
      if (hasCmdOrCtrl && e.code === 'KeyS') {
        e.preventDefault();
        this.actions.saveAnnotations();
        return;
      }

      // Single Key Actions (without Cmd/Ctrl)
      if (!hasCmdOrCtrl && !e.altKey) {
        // Approve & Next: Space, KeyD, Enter
        if (e.code === 'Space' || e.code === 'KeyD' || e.code === 'Enter') {
          e.preventDefault();
          this.actions.approveAndNext();
          return;
        }

        // Discard & Next: KeyX
        if (e.code === 'KeyX') {
          e.preventDefault();
          this.actions.discardAndNext();
          return;
        }

        // Previous Image: KeyA, ArrowLeft
        if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
          e.preventDefault();
          this.actions.prevImage();
          return;
        }

        // Next Image: ArrowRight
        if (e.code === 'ArrowRight') {
          e.preventDefault();
          this.actions.nextImage();
          return;
        }

        // Save: KeyS
        if (e.code === 'KeyS') {
          e.preventDefault();
          this.actions.saveAnnotations();
          return;
        }

        // Draw Mode: KeyW or KeyN
        if (e.code === 'KeyW' || e.code === 'KeyN') {
          e.preventDefault();
          this.actions.toggleDrawMode();
          return;
        }

        // Delete selected box: Delete or Backspace
        if (e.code === 'Delete' || e.code === 'Backspace') {
          e.preventDefault();
          this.actions.deleteSelectedBox();
          return;
        }

        // Clear all boxes on image: KeyE
        if (e.code === 'KeyE') {
          e.preventDefault();
          this.actions.clearAllBoxes();
          return;
        }

        // Fit to screen: KeyF
        if (e.code === 'KeyF') {
          e.preventDefault();
          this.actions.fitToScreen();
          return;
        }

        // Toggle Crosshairs: KeyC
        if (e.code === 'KeyC') {
          e.preventDefault();
          this.actions.toggleCrosshairs();
          return;
        }

        // Toggle Labels: KeyL
        if (e.code === 'KeyL') {
          e.preventDefault();
          this.actions.toggleLabels();
          return;
        }

        // Toggle Unreviewed Only Filter: KeyU
        if (e.code === 'KeyU') {
          e.preventDefault();
          this.actions.toggleUnreviewedFilter();
          return;
        }

        // Shortcuts Cheatsheet: KeyH or Question mark
        if (e.code === 'KeyH' || e.key === '?' || (e.shiftKey && e.code === 'Slash')) {
          e.preventDefault();
          this.actions.openModal('modal-shortcuts');
          return;
        }

        // Escape: Deselect box
        if (e.code === 'Escape') {
          e.preventDefault();
          this.actions.deselectBox();
          return;
        }

        // Number Keys 0-9 for Class Selection / Assignment
        const digitMatch = e.code.match(/^(?:Digit|Numpad)([0-9])$/);
        if (digitMatch) {
          const classNum = parseInt(digitMatch[1], 10);
          e.preventDefault();
          this.actions.handleNumberKey(classNum);
          return;
        }
      }
    });
  }
}
