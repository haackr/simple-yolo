"""
Script to create a rich sample YOLO dataset for testing and demonstration.
"""

import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import yaml


def create_sample_dataset(target_dir: str = "sample_dataset"):
    root = Path(target_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)

    images_train = root / "images" / "train"
    images_val = root / "images" / "val"
    labels_train = root / "labels" / "train"
    labels_val = root / "labels" / "val"

    for d in (images_train, images_val, labels_train, labels_val):
        d.mkdir(parents=True, exist_ok=True)

    classes = ["person", "car", "traffic_light", "bicycle", "dog"]
    class_colors = [
        (59, 130, 246),   # Blue
        (16, 185, 129),   # Green
        (245, 158, 11),   # Amber
        (239, 68, 68),    # Red
        (139, 92, 246),   # Purple
    ]

    # Write data.yaml
    data_yaml = {
        "names": classes,
        "nc": len(classes),
        "train": "images/train",
        "val": "images/val"
    }
    with open(root / "data.yaml", "w") as f:
        yaml.dump(data_yaml, f, sort_keys=False)

    # Helper to generate synthetic scene
    def generate_scene(filename, split, objects, bg_color):
        img_w, img_h = 800, 600
        img = Image.new("RGB", (img_w, img_h), color=bg_color)
        draw = ImageDraw.Draw(img)

        # Draw a ground horizon
        draw.rectangle([0, 420, img_w, img_h], fill=(35, 40, 50))
        draw.rectangle([0, 0, img_w, 420], fill=bg_color)

        labels = []
        for obj in objects:
            cid = obj["class_id"]
            box_x, box_y, box_w, box_h = obj["box"]
            color = class_colors[cid % len(class_colors)]

            # Draw visual shape in image
            x1 = int((box_x - box_w / 2) * img_w)
            y1 = int((box_y - box_h / 2) * img_h)
            x2 = int((box_x + box_w / 2) * img_w)
            y2 = int((box_y + box_h / 2) * img_h)

            draw.rectangle([x1, y1, x2, y2], outline=color, width=3, fill=(color[0], color[1], color[2], 100))
            draw.text((x1 + 6, y1 + 6), f"{classes[cid]}", fill=(255, 255, 255))

            labels.append(f"{cid} {box_x:.6f} {box_y:.6f} {box_w:.6f} {box_h:.6f}")

        # Save image
        img_dir = images_train if split == "train" else images_val
        lbl_dir = labels_train if split == "train" else labels_val

        img.save(img_dir / filename)
        with open(lbl_dir / f"{Path(filename).stem}.txt", "w") as f:
            f.write("\n".join(labels) + ("\n" if labels else ""))

    # Generate 8 train images
    generate_scene("street_scene_01.jpg", "train", [
        {"class_id": 0, "box": (0.30, 0.65, 0.12, 0.35)},
        {"class_id": 1, "box": (0.65, 0.70, 0.28, 0.25)}
    ], (18, 22, 30))

    generate_scene("street_scene_02.jpg", "train", [
        {"class_id": 1, "box": (0.25, 0.72, 0.30, 0.22)},
        {"class_id": 1, "box": (0.70, 0.68, 0.25, 0.20)},
        {"class_id": 2, "box": (0.88, 0.30, 0.08, 0.22)}
    ], (25, 28, 38))

    generate_scene("park_walk_03.jpg", "train", [
        {"class_id": 0, "box": (0.45, 0.60, 0.14, 0.40)},
        {"class_id": 4, "box": (0.60, 0.75, 0.12, 0.15)}
    ], (20, 35, 25))

    generate_scene("cycling_path_04.jpg", "train", [
        {"class_id": 0, "box": (0.50, 0.55, 0.15, 0.42)},
        {"class_id": 3, "box": (0.50, 0.70, 0.18, 0.28)}
    ], (30, 25, 35))

    generate_scene("intersection_05.jpg", "train", [
        {"class_id": 1, "box": (0.40, 0.75, 0.35, 0.26)},
        {"class_id": 2, "box": (0.15, 0.32, 0.07, 0.24)},
        {"class_id": 2, "box": (0.82, 0.32, 0.07, 0.24)}
    ], (22, 24, 32))

    generate_scene("pedestrian_06.jpg", "train", [
        {"class_id": 0, "box": (0.28, 0.62, 0.11, 0.38)},
        {"class_id": 0, "box": (0.48, 0.62, 0.11, 0.38)},
        {"class_id": 4, "box": (0.35, 0.78, 0.09, 0.12)}
    ], (16, 20, 28))

    # Empty sample (no bounding boxes - negative sample)
    generate_scene("empty_road_07.jpg", "train", [], (24, 26, 32))

    generate_scene("downtown_night_08.jpg", "train", [
        {"class_id": 1, "box": (0.55, 0.72, 0.32, 0.24)},
        {"class_id": 0, "box": (0.18, 0.64, 0.12, 0.36)}
    ], (12, 14, 20))

    # Generate 4 val images
    generate_scene("val_urban_01.jpg", "val", [
        {"class_id": 1, "box": (0.35, 0.70, 0.28, 0.24)},
        {"class_id": 0, "box": (0.75, 0.65, 0.13, 0.35)}
    ], (20, 24, 30))

    generate_scene("val_suburb_02.jpg", "val", [
        {"class_id": 4, "box": (0.40, 0.76, 0.14, 0.16)},
        {"class_id": 3, "box": (0.70, 0.70, 0.20, 0.25)}
    ], (25, 30, 22))

    generate_scene("val_traffic_03.jpg", "val", [
        {"class_id": 2, "box": (0.50, 0.28, 0.08, 0.22)},
        {"class_id": 1, "box": (0.50, 0.72, 0.30, 0.25)}
    ], (28, 22, 25))

    generate_scene("val_empty_04.jpg", "val", [], (18, 18, 24))

    print(f"✅ Created sample YOLO dataset with 12 images (8 train, 4 val) and 5 classes at '{root}'")


if __name__ == "__main__":
    create_sample_dataset()
