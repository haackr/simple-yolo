from __future__ import annotations

import os
import re
import json
import uuid
import yaml
import hashlib
import threading
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Any
from pydantic import BaseModel, Field
from PIL import Image

IMAGE_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff",
    ".JPG", ".JPEG", ".PNG", ".BMP", ".WEBP", ".TIF", ".TIFF"
}

# High-contrast curated color palette for classes
PRESET_COLORS = [
    "#3B82F6",  # Blue
    "#10B981",  # Emerald
    "#F59E0B",  # Amber
    "#EF4444",  # Red
    "#8B5CF6",  # Purple
    "#EC4899",  # Pink
    "#06B6D4",  # Cyan
    "#84CC16",  # Lime
    "#F97316",  # Orange
    "#6366F1",  # Indigo
    "#14B8A6",  # Teal
    "#D946EF",  # Fuchsia
    "#EAB308",  # Yellow
    "#64748B",  # Slate
    "#A855F7",  # Violet
]


class YoloBox(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex[:8])
    class_id: int
    x_center: float
    y_center: float
    width: float
    height: float
    confidence: Optional[float] = None


class ClassInfo(BaseModel):
    id: int
    name: str
    color: str
    count: int = 0


class YoloImage(BaseModel):
    id: str
    filename: str
    rel_path: str
    abs_path: str
    label_rel_path: Optional[str] = None
    label_abs_path: Optional[str] = None
    split: str = "all"
    width: int = 0
    height: int = 0
    status: str = "unreviewed"  # "unreviewed" | "approved" | "discarded"
    reviewed_at: Optional[str] = None
    box_count: int = 0
    classes_present: List[int] = Field(default_factory=list)
    boxes: Optional[List[YoloBox]] = None


class DatasetStats(BaseModel):
    total_images: int = 0
    reviewed_images: int = 0
    approved_images: int = 0
    discarded_images: int = 0
    unreviewed_images: int = 0
    total_boxes: int = 0
    splits: Dict[str, int] = Field(default_factory=dict)
    classes: List[ClassInfo] = Field(default_factory=list)


def get_class_color(class_id: int) -> str:
    """Returns a deterministic, vibrant hex color for a given class ID."""
    return PRESET_COLORS[class_id % len(PRESET_COLORS)]


class YoloDataset:
    """Manages reading, writing, searching, and metadata for a YOLO dataset."""

    def __init__(self, root_dir: str | Path):
        self.root_dir = Path(root_dir).resolve()
        if not self.root_dir.exists():
            raise FileNotFoundError(f"Dataset directory '{self.root_dir}' does not exist.")

        self.meta_file = self.root_dir / ".simple_yolo_meta.json"
        self.cache_dir = self.root_dir / ".simple_yolo_cache"
        self.cache_dir.mkdir(exist_ok=True)

        self.classes: Dict[int, str] = {}
        self.class_colors: Dict[int, str] = {}
        self.class_counts: Dict[int, int] = {}
        self.classes_file_type: Optional[str] = None  # "yaml", "txt", "inferred"
        self.classes_file_path: Optional[Path] = None

        self.images: Dict[str, YoloImage] = {}  # keyed by image id
        self.image_ids_order: List[str] = []
        self.review_meta: Dict[str, Any] = {}

        self._meta_save_timer: Optional[threading.Timer] = None
        self._meta_lock = threading.Lock()

        self.rescan()

    def rescan(self):
        """Scans directory, loads classes, scans images, and applies review metadata."""
        self._load_classes()
        self._load_review_meta()
        self._scan_images()

    def _load_classes(self):
        """Detects and loads dataset classes from data.yaml, dataset.yaml, classes.txt, or obj.names."""
        self.classes = {}
        self.class_colors = {}
        self.class_counts = {}
        self.classes_file_type = None
        self.classes_file_path = None

        # 1. Look for yaml files
        yaml_candidates = [
            self.root_dir / "data.yaml",
            self.root_dir / "dataset.yaml",
            self.root_dir / "data.yml",
            self.root_dir / "dataset.yml",
        ]
        for ypath in yaml_candidates:
            if ypath.is_file():
                try:
                    with open(ypath, "r", encoding="utf-8") as f:
                        data = yaml.safe_load(f)
                    if isinstance(data, dict) and "names" in data:
                        names = data["names"]
                        if isinstance(names, list):
                            self.classes = {i: str(name) for i, name in enumerate(names)}
                        elif isinstance(names, dict):
                            self.classes = {int(k): str(v) for k, v in names.items()}
                        self.classes_file_type = "yaml"
                        self.classes_file_path = ypath
                        break
                except Exception:
                    pass

        # 2. Look for txt files
        if not self.classes:
            txt_candidates = [
                self.root_dir / "classes.txt",
                self.root_dir / "obj.names",
                self.root_dir / "labels.txt",
            ]
            for tpath in txt_candidates:
                if tpath.is_file():
                    try:
                        with open(tpath, "r", encoding="utf-8") as f:
                            lines = [line.strip() for line in f if line.strip()]
                        self.classes = {i: name for i, name in enumerate(lines)}
                        self.classes_file_type = "txt"
                        self.classes_file_path = tpath
                        break
                    except Exception:
                        pass

        # Populate colors
        for cid in self.classes:
            self.class_colors[cid] = get_class_color(cid)
            self.class_counts[cid] = 0

    def _load_review_meta(self):
        """Loads review metadata from .simple_yolo_meta.json."""
        if self.meta_file.is_file():
            try:
                with open(self.meta_file, "r", encoding="utf-8") as f:
                    self.review_meta = json.load(f)
            except Exception:
                self.review_meta = {"version": "1.0", "images": {}, "custom_colors": {}}
        else:
            self.review_meta = {"version": "1.0", "images": {}, "custom_colors": {}}

        # Apply any custom color overrides
        custom_colors = self.review_meta.get("custom_colors", {})
        for cid_str, color in custom_colors.items():
            try:
                self.class_colors[int(cid_str)] = color
            except Exception:
                pass

    def _save_review_meta(self):
        """Atomically saves review metadata to .simple_yolo_meta.json."""
        with self._meta_lock:
            temp_file = self.root_dir / f".simple_yolo_meta.tmp_{uuid.uuid4().hex}"
            try:
                with open(temp_file, "w", encoding="utf-8") as f:
                    json.dump(self.review_meta, f, indent=2)
                os.replace(temp_file, self.meta_file)
            except Exception:
                if temp_file.exists():
                    temp_file.unlink()

    def _scan_images(self):
        """Scans the dataset directory for images and matches them with labels."""
        self.images = {}
        self.image_ids_order = []
        found_class_ids = set()
        self.class_counts = {cid: 0 for cid in self.classes}

        all_image_paths: List[Path] = []
        for root, _, files in os.walk(self.root_dir):
            root_path = Path(root)
            # Skip cache and hidden directories
            if any(part.startswith(".") for part in root_path.relative_to(self.root_dir).parts):
                continue
            for f in sorted(files):
                if Path(f).suffix in IMAGE_EXTENSIONS:
                    all_image_paths.append(root_path / f)

        # Sort paths naturally
        all_image_paths.sort(key=lambda p: str(p.relative_to(self.root_dir)))

        for img_path in all_image_paths:
            rel_path = str(img_path.relative_to(self.root_dir))
            img_id = hashlib.sha1(rel_path.encode("utf-8")).hexdigest()[:12]

            # Determine split
            split = "all"
            rel_parts = img_path.relative_to(self.root_dir).parts
            for part in rel_parts:
                part_lower = part.lower()
                if part_lower in ("train", "val", "validation", "test"):
                    split = "val" if part_lower == "validation" else part_lower
                    break

            # Find matching label file
            label_abs_path, label_rel_path = self._find_label_path(img_path)

            # Fast peek into label file
            box_count, classes_present, file_class_ids, cid_freqs = self._peek_label_file(label_abs_path)
            found_class_ids.update(file_class_ids)

            # Update frequencies
            for cid, count in cid_freqs.items():
                self.class_counts[cid] = self.class_counts.get(cid, 0) + count

            # Metadata status
            meta_entry = self.review_meta.get("images", {}).get(rel_path, {})
            status = meta_entry.get("status", "unreviewed")
            reviewed_at = meta_entry.get("reviewed_at")

            yolo_img = YoloImage(
                id=img_id,
                filename=img_path.name,
                rel_path=rel_path,
                abs_path=str(img_path),
                label_rel_path=label_rel_path,
                label_abs_path=str(label_abs_path) if label_abs_path else None,
                split=split,
                status=status,
                reviewed_at=reviewed_at,
                box_count=box_count,
                classes_present=classes_present,
                boxes=None,  # Loaded lazily on demand
            )

            self.images[img_id] = yolo_img
            self.image_ids_order.append(img_id)

        # If classes were not found in data.yaml / classes.txt, infer from label files
        if not self.classes and found_class_ids:
            self.classes_file_type = "inferred"
            for cid in sorted(found_class_ids):
                self.classes[cid] = f"class_{cid}"
                self.class_colors[cid] = get_class_color(cid)
        elif not self.classes:
            self.classes_file_type = "inferred"
            self.classes[0] = "class_0"
            self.class_colors[0] = get_class_color(0)

        # Ensure all referenced class IDs exist in class map
        for cid in found_class_ids:
            if cid not in self.classes:
                self.classes[cid] = f"class_{cid}"
                self.class_colors[cid] = get_class_color(cid)

    def _find_label_path(self, img_path: Path) -> Tuple[Optional[Path], Optional[str]]:
        """Determines the existing or expected label path for an image."""
        stem = img_path.stem
        rel_img = img_path.relative_to(self.root_dir)
        rel_parts = list(rel_img.parts)

        candidates: List[Path] = []

        # 1. If inside 'images' dir, check corresponding 'labels' dir
        if "images" in rel_parts:
            label_parts = ["labels" if p == "images" else p for p in rel_parts]
            label_parts[-1] = f"{stem}.txt"
            candidates.append(self.root_dir.joinpath(*label_parts))

        # 2. Same folder as image
        candidates.append(img_path.parent / f"{stem}.txt")

        # 3. Direct labels/ folder at root
        candidates.append(self.root_dir / "labels" / f"{stem}.txt")

        # Check existing candidate
        for cand in candidates:
            if cand.is_file():
                return cand, str(cand.relative_to(self.root_dir))

        # If not existing, pick the most appropriate target location
        target = candidates[0] if candidates else (img_path.parent / f"{stem}.txt")
        return target, str(target.relative_to(self.root_dir))

    def _peek_label_file(self, label_path: Optional[Path]) -> Tuple[int, List[int], set, Dict[int, int]]:
        """Fast peek into a label file to get box count and classes without full parse."""
        if not label_path or not label_path.is_file():
            return 0, [], set(), {}

        box_count = 0
        classes_present = []
        classes_set = set()
        freqs: Dict[int, int] = {}

        try:
            with open(label_path, "r", encoding="utf-8") as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) >= 5:
                        try:
                            cid = int(float(parts[0]))
                            box_count += 1
                            freqs[cid] = freqs.get(cid, 0) + 1
                            if cid not in classes_set:
                                classes_set.add(cid)
                                classes_present.append(cid)
                        except ValueError:
                            pass
        except Exception:
            pass

        return box_count, classes_present, classes_set, freqs

    def get_image_boxes(self, img_id: str) -> List[YoloBox]:
        """Loads and parses all bounding boxes for an image."""
        img = self.images.get(img_id)
        if not img:
            raise KeyError(f"Image ID '{img_id}' not found.")

        # Read image dimensions if not already set
        if img.width == 0 or img.height == 0:
            try:
                with Image.open(img.abs_path) as pil_img:
                    img.width, img.height = pil_img.size
            except Exception:
                img.width, img.height = 1000, 1000

        boxes: List[YoloBox] = []
        if img.label_abs_path and Path(img.label_abs_path).is_file():
            try:
                with open(img.label_abs_path, "r", encoding="utf-8") as f:
                    for line in f:
                        parts = line.strip().split()
                        if len(parts) >= 5:
                            try:
                                cid = int(float(parts[0]))
                                xc = max(0.0, min(1.0, float(parts[1])))
                                yc = max(0.0, min(1.0, float(parts[2])))
                                w = max(0.0, min(1.0, float(parts[3])))
                                h = max(0.0, min(1.0, float(parts[4])))
                                conf = float(parts[5]) if len(parts) > 5 else None
                                boxes.append(YoloBox(
                                    class_id=cid,
                                    x_center=xc,
                                    y_center=yc,
                                    width=w,
                                    height=h,
                                    confidence=conf
                                ))
                            except (ValueError, IndexError):
                                continue
            except Exception:
                pass

        img.boxes = boxes
        img.box_count = len(boxes)
        img.classes_present = list(dict.fromkeys(b.class_id for b in boxes))
        return boxes

    def save_image_boxes(
        self,
        img_id: str,
        boxes: List[YoloBox],
        status: Optional[str] = None
    ) -> YoloImage:
        """Saves bounding boxes to the YOLO .txt label file and updates review status."""
        img = self.images.get(img_id)
        if not img:
            raise KeyError(f"Image ID '{img_id}' not found.")

        # Ensure label directory exists
        if not img.label_abs_path:
            img_path = Path(img.abs_path)
            cand, cand_rel = self._find_label_path(img_path)
            img.label_abs_path = str(cand)
            img.label_rel_path = cand_rel

        label_path = Path(img.label_abs_path)
        label_path.parent.mkdir(parents=True, exist_ok=True)

        # Write YOLO label format
        temp_file = label_path.parent / f".tmp_{uuid.uuid4().hex}_{label_path.name}"
        try:
            with open(temp_file, "w", encoding="utf-8") as f:
                for box in boxes:
                    # Clamp coordinates to [0.0, 1.0]
                    xc = max(0.0, min(1.0, float(box.x_center)))
                    yc = max(0.0, min(1.0, float(box.y_center)))
                    w = max(0.0, min(1.0, float(box.width)))
                    h = max(0.0, min(1.0, float(box.height)))

                    if box.confidence is not None:
                        f.write(f"{box.class_id} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f} {box.confidence:.4f}\n")
                    else:
                        f.write(f"{box.class_id} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}\n")
            os.replace(temp_file, label_path)
        except Exception as e:
            if temp_file.exists():
                temp_file.unlink()
            raise IOError(f"Failed to save label file '{label_path}': {e}")

        # Update class counts incrementally
        if img.boxes is not None:
            for old_box in img.boxes:
                if old_box.class_id in self.class_counts:
                    self.class_counts[old_box.class_id] = max(0, self.class_counts[old_box.class_id] - 1)
        for new_box in boxes:
            self.class_counts[new_box.class_id] = self.class_counts.get(new_box.class_id, 0) + 1

        # Update in-memory state
        img.boxes = boxes
        img.box_count = len(boxes)
        img.classes_present = list(dict.fromkeys(b.class_id for b in boxes))

        if status:
            self.set_image_status(img_id, status)

        return img

    def set_image_status(self, img_id: str, status: str) -> YoloImage:
        """Sets review status for an image ('unreviewed', 'approved', 'discarded')."""
        if status not in ("unreviewed", "approved", "discarded"):
            raise ValueError(f"Invalid status '{status}'. Must be 'unreviewed', 'approved', or 'discarded'.")

        img = self.images.get(img_id)
        if not img:
            raise KeyError(f"Image ID '{img_id}' not found.")

        from datetime import datetime, timezone
        now_str = datetime.now(timezone.utc).isoformat()

        img.status = status
        img.reviewed_at = now_str if status != "unreviewed" else None

        if "images" not in self.review_meta:
            self.review_meta["images"] = {}

        self.review_meta["images"][img.rel_path] = {
            "status": status,
            "reviewed_at": img.reviewed_at
        }
        self._save_review_meta()
        return img

    def get_stats(self) -> DatasetStats:
        """Calculates dataset review metrics and class distributions."""
        total = len(self.images)
        reviewed = 0
        approved = 0
        discarded = 0
        unreviewed = 0
        total_boxes = 0
        splits: Dict[str, int] = {}

        for img in self.images.values():
            splits[img.split] = splits.get(img.split, 0) + 1
            total_boxes += img.box_count

            if img.status == "approved":
                approved += 1
                reviewed += 1
            elif img.status == "discarded":
                discarded += 1
                reviewed += 1
            else:
                unreviewed += 1

        classes_list = [
            ClassInfo(
                id=cid,
                name=self.classes.get(cid, f"class_{cid}"),
                color=self.class_colors.get(cid, get_class_color(cid)),
                count=self.class_counts.get(cid, 0)
            )
            for cid in sorted(self.classes.keys())
        ]

        return DatasetStats(
            total_images=total,
            reviewed_images=reviewed,
            approved_images=approved,
            discarded_images=discarded,
            unreviewed_images=unreviewed,
            total_boxes=total_boxes,
            splits=splits,
            classes=classes_list
        )

    def update_classes(self, new_classes: List[Dict[str, Any]]):
        """Updates class names and colors, saving to data.yaml or classes.txt."""
        classes_dict: Dict[int, str] = {}
        colors_dict: Dict[int, str] = {}

        for item in new_classes:
            cid = int(item["id"])
            name = str(item.get("name", f"class_{cid}")).strip()
            color = str(item.get("color", get_class_color(cid)))
            classes_dict[cid] = name
            colors_dict[cid] = color
            if cid not in self.class_counts:
                self.class_counts[cid] = 0

        self.classes = classes_dict
        self.class_colors = colors_dict

        # Save custom colors to meta
        if "custom_colors" not in self.review_meta:
            self.review_meta["custom_colors"] = {}
        for cid, col in self.class_colors.items():
            self.review_meta["custom_colors"][str(cid)] = col
        self._save_review_meta()

        # Save to YAML or classes.txt
        if self.classes_file_type == "yaml" and self.classes_file_path and self.classes_file_path.exists():
            try:
                with open(self.classes_file_path, "r", encoding="utf-8") as f:
                    data = yaml.safe_load(f) or {}
                # Maintain names format
                if isinstance(data.get("names"), list):
                    max_id = max(self.classes.keys()) if self.classes else -1
                    data["names"] = [self.classes.get(i, f"class_{i}") for i in range(max_id + 1)]
                else:
                    data["names"] = {int(k): v for k, v in self.classes.items()}
                data["nc"] = len(self.classes)

                with open(self.classes_file_path, "w", encoding="utf-8") as f:
                    yaml.dump(data, f, sort_keys=False)
            except Exception:
                pass
        elif self.classes_file_type == "txt" and self.classes_file_path and self.classes_file_path.exists():
            try:
                max_id = max(self.classes.keys()) if self.classes else -1
                lines = [self.classes.get(i, f"class_{i}") for i in range(max_id + 1)]
                with open(self.classes_file_path, "w", encoding="utf-8") as f:
                    f.write("\n".join(lines) + "\n")
            except Exception:
                pass
        else:
            # Create a data.yaml by default if none existed
            target_yaml = self.root_dir / "data.yaml"
            try:
                max_id = max(self.classes.keys()) if self.classes else -1
                data = {
                    "names": [self.classes.get(i, f"class_{i}") for i in range(max_id + 1)],
                    "nc": len(self.classes)
                }
                with open(target_yaml, "w", encoding="utf-8") as f:
                    yaml.dump(data, f, sort_keys=False)
                self.classes_file_type = "yaml"
                self.classes_file_path = target_yaml
            except Exception:
                pass

    def get_thumbnail(self, img_id: str, size: Tuple[int, int] = (160, 100)) -> bytes:
        """Generates or retrieves a cached fast thumbnail for an image."""
        import io
        img = self.images.get(img_id)
        if not img:
            raise KeyError(f"Image ID '{img_id}' not found.")

        thumb_file = self.cache_dir / f"thumb_{img_id}_{size[0]}x{size[1]}.jpg"
        if thumb_file.is_file():
            return thumb_file.read_bytes()

        try:
            with Image.open(img.abs_path) as pil_img:
                if pil_img.mode in ("RGBA", "P"):
                    pil_img = pil_img.convert("RGB")
                pil_img.thumbnail(size, Image.Resampling.BILINEAR)
                buf = io.BytesIO()
                pil_img.save(buf, format="JPEG", quality=70, optimize=False)
                thumb_bytes = buf.getvalue()
                try:
                    thumb_file.write_bytes(thumb_bytes)
                except Exception:
                    pass
                return thumb_bytes
        except Exception:
            buf = io.BytesIO()
            placeholder = Image.new("RGB", size, (40, 40, 40))
            placeholder.save(buf, format="JPEG")
            return buf.getvalue()
