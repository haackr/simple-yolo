import pytest
from pathlib import Path
from simple_yolo.dataset import YoloDataset, YoloBox


def test_split_dataset_discovery(temp_yolo_split_dataset):
    dataset = YoloDataset(temp_yolo_split_dataset)
    assert len(dataset.images) == 5
    assert len(dataset.classes) == 3
    assert dataset.classes[0] == "person"
    assert dataset.classes[1] == "car"
    assert dataset.classes[2] == "dog"

    stats = dataset.get_stats()
    assert stats.total_images == 5
    assert stats.unreviewed_images == 5
    assert stats.reviewed_images == 0
    assert stats.splits.get("train") == 3
    assert stats.splits.get("val") == 2


def test_flat_dataset_discovery(temp_yolo_flat_dataset):
    dataset = YoloDataset(temp_yolo_flat_dataset)
    assert len(dataset.images) == 3
    assert len(dataset.classes) == 2
    assert dataset.classes[0] == "cat"
    assert dataset.classes[1] == "bird"


def test_read_and_save_boxes(temp_yolo_split_dataset):
    dataset = YoloDataset(temp_yolo_split_dataset)
    img_id = dataset.image_ids_order[0]

    boxes = dataset.get_image_boxes(img_id)
    assert len(boxes) >= 1
    assert boxes[0].class_id == 0

    # Modify boxes and save
    new_boxes = [
        YoloBox(class_id=1, x_center=0.25, y_center=0.25, width=0.2, height=0.3),
        YoloBox(class_id=2, x_center=0.75, y_center=0.75, width=0.4, height=0.4)
    ]
    updated_img = dataset.save_image_boxes(img_id, new_boxes, status="approved")
    assert updated_img.status == "approved"
    assert updated_img.box_count == 2

    # Re-read from disk to verify persistence
    reloaded_boxes = dataset.get_image_boxes(img_id)
    assert len(reloaded_boxes) == 2
    assert reloaded_boxes[0].class_id == 1
    assert abs(reloaded_boxes[0].x_center - 0.25) < 1e-4
    assert reloaded_boxes[1].class_id == 2


def test_review_status_persistence(temp_yolo_split_dataset):
    dataset = YoloDataset(temp_yolo_split_dataset)
    img_id = dataset.image_ids_order[0]

    dataset.set_image_status(img_id, "approved")
    assert dataset.images[img_id].status == "approved"

    # Instantiate a new dataset instance to ensure .simple_yolo_meta.json persists
    dataset2 = YoloDataset(temp_yolo_split_dataset)
    assert dataset2.images[img_id].status == "approved"

    stats = dataset2.get_stats()
    assert stats.approved_images == 1
    assert stats.reviewed_images == 1
    assert stats.unreviewed_images == 4


def test_update_classes(temp_yolo_split_dataset):
    dataset = YoloDataset(temp_yolo_split_dataset)
    new_classes = [
        {"id": 0, "name": "human", "color": "#10B981"},
        {"id": 1, "name": "vehicle", "color": "#3B82F6"},
        {"id": 2, "name": "animal", "color": "#EF4444"},
        {"id": 3, "name": "bicycle", "color": "#F59E0B"}
    ]
    dataset.update_classes(new_classes)
    assert len(dataset.classes) == 4
    assert dataset.classes[0] == "human"
    assert dataset.classes[3] == "bicycle"

    # Reload from disk
    dataset2 = YoloDataset(temp_yolo_split_dataset)
    assert dataset2.classes[0] == "human"
    assert dataset2.classes[3] == "bicycle"


def test_thumbnail_generation(temp_yolo_split_dataset):
    dataset = YoloDataset(temp_yolo_split_dataset)
    img_id = dataset.image_ids_order[0]
    thumb = dataset.get_thumbnail(img_id)
    assert isinstance(thumb, bytes)
    assert len(thumb) > 0
