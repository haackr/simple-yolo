# Simple YOLO

A fast, lightweight, keyboard-driven tool to point at any folder with a YOLO dataset, rapidly review labels, adjust/add/delete bounding boxes, track review progress, and manage image queues with zero friction.

![Simple YOLO](https://raw.githubusercontent.com/user/simple-yolo/main/preview.png)

## Features

- ⚡ **Zero Setup & Direct Local Inspection**: Point to any folder containing a YOLO dataset (`images/`, `labels/`, `data.yaml`, or split folders) and start reviewing immediately.
- 🎯 **High-Velocity Keyboard Controls**:
  - `D` or `Space` or `Enter`: **Approve & Next** (saves changes, marks image as approved, jumps to next unreviewed image)
  - `A` or `ArrowLeft`: **Previous Image**
  - `X`: **Discard & Next** (marks bad/blurry sample as discarded, jumps to next unreviewed)
  - `0` - `9`: Quick class assignment & selection
  - `W` / `N`: Draw box mode
  - `Delete` / `Backspace`: Remove selected box
  - `E`: Clear all boxes on current image
  - `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z`: Undo / Redo
  - `F`: Fit to screen / reset zoom
  - `C`: Crosshairs alignment guide
  - `L`: Toggle label visibility
  - `H` or `?`: Keyboard shortcuts cheat-sheet
- 🖼️ **Smooth Hardware-Accelerated Canvas**:
  - Mouse-wheel / trackpad zoom centered on cursor & smooth pan.
  - 8-point bounding box resize handles (corners & edges).
  - Click-drag box creation.
  - Pixel dimensions & class badges.
- 📋 **Dataset Auto-Detection & Class Management**:
  - Automatically parses standard YOLO split layouts (`images/train`, `labels/train`), flat layouts, or unified folders.
  - Reads & updates `data.yaml`, `dataset.yaml`, `classes.txt`, or auto-infers classes.
  - In-app class editor with color assignment.
- 📊 **Review Queue & Progress Tracking**:
  - Automatically records reviewed, approved, and discarded status in `.simple_yolo_meta.json`.
  - Filter queue by: `Unreviewed Only`, `Approved`, `Discarded`, `Split` (`train`/`val`/`test`), or `Class`.
  - Bottom visual filmstrip with status indicators.

## Installation

```bash
pip install -e .
```

Or install dependencies:
```bash
pip install -r requirements.txt
```

## Usage

Start reviewing any dataset:
```bash
simple-yolo /path/to/dataset
```

Or run directly with Python:
```bash
python -m simple_yolo /path/to/dataset
```

Options:
```bash
simple-yolo --help
# Options:
#   dataset_path          Path to dataset directory (defaults to current directory)
#   --port PORT           Port to run server on (default: 8000)
#   --host HOST           Host interface (default: 127.0.0.1)
#   --no-browser          Do not automatically open the browser
```

## Dataset Format

`simple-yolo` supports standard YOLO formats:

1. **Split Structure**:
   ```
   my_dataset/
   ├── data.yaml
   ├── images/
   │   ├── train/ (img1.jpg, img2.png, ...)
   │   └── val/
   └── labels/
       ├── train/ (img1.txt, img2.txt, ...)
       └── val/
   ```

2. **Flat Structure**:
   ```
   my_dataset/
   ├── classes.txt
   ├── images/
   └── labels/
   ```

3. **Unified Single Folder**:
   ```
   my_dataset/
   ├── img1.jpg
   ├── img1.txt
   ├── img2.jpg
   └── img2.txt
   ```

Annotations are saved in standard normalized YOLO format:
```
<class_id> <x_center> <y_center> <width> <height>
```
All coordinates are normalized between `0.0` and `1.0`.

## License
MIT
