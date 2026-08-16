import os
import shutil
import tempfile
import pytest
from pathlib import Path
from PIL import Image, ImageDraw
import yaml


@pytest.fixture
def temp_yolo_split_dataset(tmp_path):
    """Creates a temporary YOLO dataset in split directory format."""
    dataset_dir = tmp_path / "split_dataset"
    dataset_dir.mkdir()

    images_train = dataset_dir / "images" / "train"
    images_val = dataset_dir / "images" / "val"
    labels_train = dataset_dir / "labels" / "train"
    labels_val = dataset_dir / "labels" / "val"

    images_train.mkdir(parents=True)
    images_val.mkdir(parents=True)
    labels_train.mkdir(parents=True)
    labels_val.mkdir(parents=True)

    # Create data.yaml
    data_yaml = {
        "names": ["person", "car", "dog"],
        "nc": 3,
        "train": "images/train",
        "val": "images/val"
    }
    with open(dataset_dir / "data.yaml", "w") as f:
        yaml.dump(data_yaml, f)

    # Create sample train images & labels
    for i in range(3):
        img_path = images_train / f"train_{i:03d}.jpg"
        img = Image.new("RGB", (640, 480), color=(50 + i * 30, 80 + i * 20, 120 + i * 10))
        img.save(img_path)

        lbl_path = labels_train / f"train_{i:03d}.txt"
        # 1 or 2 boxes
        with open(lbl_path, "w") as f:
            f.write(f"0 0.500000 0.500000 0.300000 0.400000\n")
            if i > 0:
                f.write(f"1 0.200000 0.300000 0.150000 0.250000\n")

    # Create sample val images & labels
    for i in range(2):
        img_path = images_val / f"val_{i:03d}.jpg"
        img = Image.new("RGB", (640, 480), color=(120 + i * 20, 50 + i * 30, 80 + i * 10))
        img.save(img_path)

        lbl_path = labels_val / f"val_{i:03d}.txt"
        with open(lbl_path, "w") as f:
            f.write(f"2 0.400000 0.600000 0.200000 0.200000\n")

    return dataset_dir


@pytest.fixture
def temp_yolo_flat_dataset(tmp_path):
    """Creates a temporary flat YOLO dataset with classes.txt."""
    dataset_dir = tmp_path / "flat_dataset"
    dataset_dir.mkdir()

    images_dir = dataset_dir / "images"
    labels_dir = dataset_dir / "labels"
    images_dir.mkdir()
    labels_dir.mkdir()

    # Create classes.txt
    with open(dataset_dir / "classes.txt", "w") as f:
        f.write("cat\nbird\n")

    for i in range(3):
        img_path = images_dir / f"sample_{i:02d}.png"
        img = Image.new("RGB", (400, 300), color=(100, 150, 200))
        img.save(img_path)

        lbl_path = labels_dir / f"sample_{i:02d}.txt"
        with open(lbl_path, "w") as f:
            f.write(f"0 0.350000 0.450000 0.250000 0.350000\n")

    return dataset_dir
