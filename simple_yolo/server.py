from __future__ import annotations

import os
import json
from pathlib import Path
from typing import List, Optional, Dict, Any
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from simple_yolo.dataset import (
    YoloDataset,
    YoloBox,
    YoloImage,
    DatasetStats,
    ClassInfo,
    get_class_color
)

# Global dataset instance
current_dataset: Optional[YoloDataset] = None

app = FastAPI(title="Simple YOLO", version="0.1.0")

# Enable CORS for development flexibility
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

RECENT_FILE = Path.home() / ".simple_yolo_recent.json"


def get_recent_datasets() -> List[str]:
    """Retrieves list of recently opened datasets."""
    if RECENT_FILE.is_file():
        try:
            with open(RECENT_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list):
                    # Filter existing directories
                    return [p for p in data if Path(p).is_dir()]
        except Exception:
            pass
    return []


def add_recent_dataset(path_str: str):
    """Adds a path to recently opened datasets list."""
    try:
        resolved = str(Path(path_str).resolve())
        recent = get_recent_datasets()
        if resolved in recent:
            recent.remove(resolved)
        recent.insert(0, resolved)
        recent = recent[:10]  # keep top 10
        with open(RECENT_FILE, "w", encoding="utf-8") as f:
            json.dump(recent, f, indent=2)
    except Exception:
        pass


def set_dataset(dataset_path: str | Path) -> YoloDataset:
    """Sets the active dataset."""
    global current_dataset
    dataset = YoloDataset(dataset_path)
    current_dataset = dataset
    add_recent_dataset(str(dataset.root_dir))
    return dataset


class OpenDatasetRequest(BaseModel):
    path: str


class SaveImageRequest(BaseModel):
    boxes: List[YoloBox] = Field(default_factory=list)
    status: Optional[str] = None


class SetStatusRequest(BaseModel):
    status: str


class UpdateClassesRequest(BaseModel):
    classes: List[Dict[str, Any]]


class BatchActionRequest(BaseModel):
    action: str  # "approve_all", "discard_all", "reset_status", "delete_empty"
    image_ids: Optional[List[str]] = None
    filter_split: Optional[str] = None
    filter_status: Optional[str] = None


@app.get("/api/dataset")
def get_dataset_info():
    """Returns current dataset overview, stats, and classes."""
    if not current_dataset:
        return {
            "loaded": False,
            "root_dir": None,
            "recent": get_recent_datasets(),
            "stats": DatasetStats().model_dump()
        }

    stats = current_dataset.get_stats()
    return {
        "loaded": True,
        "root_dir": str(current_dataset.root_dir),
        "name": current_dataset.root_dir.name,
        "classes_file_type": current_dataset.classes_file_type,
        "recent": get_recent_datasets(),
        "stats": stats.model_dump()
    }


@app.post("/api/dataset/open")
def open_dataset(req: OpenDatasetRequest):
    """Opens a new dataset folder."""
    target_path = Path(req.path).expanduser().resolve()
    if not target_path.exists():
        raise HTTPException(status_code=404, detail=f"Directory '{req.path}' does not exist.")
    if not target_path.is_dir():
        raise HTTPException(status_code=400, detail=f"Path '{req.path}' is not a directory.")

    try:
        dataset = set_dataset(target_path)
        stats = dataset.get_stats()
        return {
            "success": True,
            "root_dir": str(dataset.root_dir),
            "name": dataset.root_dir.name,
            "stats": stats.model_dump()
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to load dataset: {str(e)}")


@app.post("/api/dataset/rescan")
def rescan_dataset():
    """Rescans the active dataset directory."""
    if not current_dataset:
        raise HTTPException(status_code=400, detail="No dataset loaded.")
    current_dataset.rescan()
    return {
        "success": True,
        "stats": current_dataset.get_stats().model_dump()
    }


@app.get("/api/images")
def list_images(
    split: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    class_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    sort_by: str = Query("index"),  # "index", "name", "box_count", "status"
    sort_order: str = Query("asc"),
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000)
):
    """Lists images with filtering, search, sorting, and pagination."""
    if not current_dataset:
        return {"total": 0, "filtered": 0, "images": []}

    all_images = list(current_dataset.images.values())
    filtered: List[YoloImage] = []

    search_lower = search.lower().strip() if search else None

    for img in all_images:
        # Split filter
        if split and split != "all" and img.split != split:
            continue

        # Status filter
        if status and status != "all":
            if status == "has_boxes" and img.box_count == 0:
                continue
            elif status == "empty" and img.box_count > 0:
                continue
            elif status in ("unreviewed", "approved", "discarded") and img.status != status:
                continue

        # Class filter
        if class_id is not None and class_id >= 0:
            if class_id not in img.classes_present:
                continue

        # Search query
        if search_lower:
            if search_lower not in img.filename.lower() and search_lower not in img.rel_path.lower():
                continue

        filtered.append(img)

    # Sort
    reverse = (sort_order == "desc")
    if sort_by == "name":
        filtered.sort(key=lambda x: x.filename.lower(), reverse=reverse)
    elif sort_by == "box_count":
        filtered.sort(key=lambda x: x.box_count, reverse=reverse)
    elif sort_by == "status":
        filtered.sort(key=lambda x: x.status, reverse=reverse)
    elif sort_by == "index":
        # maintain default natural order
        if reverse:
            filtered.reverse()

    total_filtered = len(filtered)
    page_items = filtered[offset : offset + limit]

    # Convert to summary response
    items = [
        {
            "id": img.id,
            "filename": img.filename,
            "rel_path": img.rel_path,
            "split": img.split,
            "status": img.status,
            "box_count": img.box_count,
            "classes_present": img.classes_present,
            "width": img.width,
            "height": img.height
        }
        for img in page_items
    ]

    return {
        "total": len(all_images),
        "filtered": total_filtered,
        "offset": offset,
        "limit": limit,
        "images": items
    }


@app.get("/api/image/{image_id}")
def get_image_details(
    image_id: str,
    split: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    class_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None)
):
    """Retrieves full image details including boxes, adjacent image IDs in current queue."""
    if not current_dataset:
        raise HTTPException(status_code=400, detail="No dataset loaded.")

    if image_id not in current_dataset.images:
        raise HTTPException(status_code=404, detail=f"Image ID '{image_id}' not found.")

    img = current_dataset.images[image_id]
    boxes = current_dataset.get_image_boxes(image_id)

    # Compute current filtered list to get proper prev/next IDs
    filtered_ids: List[str] = []
    search_lower = search.lower().strip() if search else None

    for candidate in current_dataset.images.values():
        if split and split != "all" and candidate.split != split:
            continue
        if status and status != "all":
            if status == "has_boxes" and candidate.box_count == 0:
                continue
            elif status == "empty" and candidate.box_count > 0:
                continue
            elif status in ("unreviewed", "approved", "discarded") and candidate.status != status:
                continue
        if class_id is not None and class_id >= 0:
            if class_id not in candidate.classes_present:
                continue
        if search_lower:
            if search_lower not in candidate.filename.lower() and search_lower not in candidate.rel_path.lower():
                continue
        filtered_ids.append(candidate.id)

    prev_id = None
    next_id = None
    next_unreviewed_id = None
    current_index = -1

    if image_id in filtered_ids:
        current_index = filtered_ids.index(image_id)
        if current_index > 0:
            prev_id = filtered_ids[current_index - 1]
        if current_index < len(filtered_ids) - 1:
            next_id = filtered_ids[current_index + 1]

        # Find next unreviewed image in queue
        for i in range(current_index + 1, len(filtered_ids)):
            cand_img = current_dataset.images[filtered_ids[i]]
            if cand_img.status == "unreviewed":
                next_unreviewed_id = cand_img.id
                break
        # Wrap around to start if not found after current
        if not next_unreviewed_id:
            for i in range(0, current_index):
                cand_img = current_dataset.images[filtered_ids[i]]
                if cand_img.status == "unreviewed":
                    next_unreviewed_id = cand_img.id
                    break

    return {
        "image": {
            "id": img.id,
            "filename": img.filename,
            "rel_path": img.rel_path,
            "label_rel_path": img.label_rel_path,
            "split": img.split,
            "status": img.status,
            "reviewed_at": img.reviewed_at,
            "width": img.width,
            "height": img.height,
            "box_count": img.box_count,
            "classes_present": img.classes_present
        },
        "boxes": [b.model_dump() for b in boxes],
        "nav": {
            "current_index": current_index,
            "total_filtered": len(filtered_ids),
            "prev_id": prev_id,
            "next_id": next_id,
            "next_unreviewed_id": next_unreviewed_id
        }
    }


@app.get("/api/image-file/{image_id}")
async def get_image_file(image_id: str):
    """Streams the raw image file with caching."""
    if not current_dataset or image_id not in current_dataset.images:
        raise HTTPException(status_code=404, detail="Image not found.")

    img = current_dataset.images[image_id]
    path = Path(img.abs_path)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Image file missing on disk.")

    ext = path.suffix.lower()
    media_type = "image/jpeg"
    if ext == ".png":
        media_type = "image/png"
    elif ext == ".webp":
        media_type = "image/webp"
    elif ext in (".tif", ".tiff"):
        media_type = "image/tiff"
    elif ext == ".bmp":
        media_type = "image/bmp"

    return FileResponse(
        path,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=3600"}
    )


@app.get("/api/thumbnail/{image_id}")
async def get_image_thumbnail(image_id: str):
    """Serves a fast thumbnail for filmstrip/gallery with caching."""
    if not current_dataset or image_id not in current_dataset.images:
        raise HTTPException(status_code=404, detail="Image not found.")

    from starlette.concurrency import run_in_threadpool
    try:
        thumb_bytes = await run_in_threadpool(current_dataset.get_thumbnail, image_id)
        return Response(
            content=thumb_bytes,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=86400, immutable"}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/image/{image_id}/save")
def save_image_annotations(image_id: str, req: SaveImageRequest):
    """Saves bounding boxes and updates review status."""
    if not current_dataset or image_id not in current_dataset.images:
        raise HTTPException(status_code=404, detail="Image not found.")

    try:
        updated_img = current_dataset.save_image_boxes(
            img_id=image_id,
            boxes=req.boxes,
            status=req.status or "approved"
        )
        return {
            "success": True,
            "image": {
                "id": updated_img.id,
                "status": updated_img.status,
                "box_count": updated_img.box_count,
                "classes_present": updated_img.classes_present,
            },
            "stats": current_dataset.get_stats().model_dump()
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save annotations: {str(e)}")


@app.post("/api/image/{image_id}/status")
def update_image_status(image_id: str, req: SetStatusRequest):
    """Directly sets review status without modifying labels."""
    if not current_dataset or image_id not in current_dataset.images:
        raise HTTPException(status_code=404, detail="Image not found.")

    try:
        updated_img = current_dataset.set_image_status(image_id, req.status)
        return {
            "success": True,
            "image": {
                "id": updated_img.id,
                "status": updated_img.status,
            },
            "stats": current_dataset.get_stats().model_dump()
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/classes")
def update_classes(req: UpdateClassesRequest):
    """Updates dataset class definitions."""
    if not current_dataset:
        raise HTTPException(status_code=400, detail="No dataset loaded.")

    try:
        current_dataset.update_classes(req.classes)
        return {
            "success": True,
            "stats": current_dataset.get_stats().model_dump()
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update classes: {str(e)}")


@app.post("/api/batch")
def batch_action(req: BatchActionRequest):
    """Performs bulk review operations."""
    if not current_dataset:
        raise HTTPException(status_code=400, detail="No dataset loaded.")

    action = req.action
    target_ids = req.image_ids or list(current_dataset.images.keys())
    affected = 0

    if action == "approve_all":
        for iid in target_ids:
            if iid in current_dataset.images:
                current_dataset.set_image_status(iid, "approved")
                affected += 1
    elif action == "discard_all":
        for iid in target_ids:
            if iid in current_dataset.images:
                current_dataset.set_image_status(iid, "discarded")
                affected += 1
    elif action == "reset_status":
        for iid in target_ids:
            if iid in current_dataset.images:
                current_dataset.set_image_status(iid, "unreviewed")
                affected += 1
    elif action == "discard_empty":
        for iid in target_ids:
            if iid in current_dataset.images and current_dataset.images[iid].box_count == 0:
                current_dataset.set_image_status(iid, "discarded")
                affected += 1
    else:
        raise HTTPException(status_code=400, detail=f"Unknown batch action '{action}'")

    return {
        "success": True,
        "affected": affected,
        "stats": current_dataset.get_stats().model_dump()
    }


# Mount static assets
STATIC_DIR = Path(__file__).parent / "static"
STATIC_DIR.mkdir(exist_ok=True)
app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="static")
