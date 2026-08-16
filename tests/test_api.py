import pytest
from fastapi.testclient import TestClient
from simple_yolo.server import app, set_dataset


@pytest.fixture
def client(temp_yolo_split_dataset):
    set_dataset(temp_yolo_split_dataset)
    return TestClient(app)


def test_api_get_dataset(client):
    res = client.get("/api/dataset")
    assert res.status_code == 200
    data = res.json()
    assert data["loaded"] is True
    assert data["stats"]["total_images"] == 5
    assert len(data["stats"]["classes"]) == 3


def test_api_list_images(client):
    res = client.get("/api/images")
    assert res.status_code == 200
    data = res.json()
    assert data["total"] == 5
    assert data["filtered"] == 5
    assert len(data["images"]) == 5

    # Filter by split
    res_train = client.get("/api/images?split=train")
    assert res_train.status_code == 200
    assert res_train.json()["filtered"] == 3

    # Filter by unreviewed
    res_unrev = client.get("/api/images?status=unreviewed")
    assert res_unrev.status_code == 200
    assert res_unrev.json()["filtered"] == 5


def test_api_get_image_detail(client):
    # Get first image id
    images_res = client.get("/api/images")
    first_id = images_res.json()["images"][0]["id"]

    res = client.get(f"/api/image/{first_id}")
    assert res.status_code == 200
    data = res.json()
    assert data["image"]["id"] == first_id
    assert "boxes" in data
    assert "nav" in data
    assert data["nav"]["current_index"] == 0


def test_api_save_annotations(client):
    images_res = client.get("/api/images")
    first_id = images_res.json()["images"][0]["id"]

    boxes_payload = [
        {"class_id": 0, "x_center": 0.5, "y_center": 0.5, "width": 0.2, "height": 0.3}
    ]
    res = client.post(f"/api/image/{first_id}/save", json={"boxes": boxes_payload, "status": "approved"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert data["image"]["status"] == "approved"
    assert data["image"]["box_count"] == 1


def test_api_set_status(client):
    images_res = client.get("/api/images")
    second_id = images_res.json()["images"][1]["id"]

    res = client.post(f"/api/image/{second_id}/status", json={"status": "discarded"})
    assert res.status_code == 200
    data = res.json()
    assert data["image"]["status"] == "discarded"


def test_api_batch_action(client):
    res = client.post("/api/batch", json={"action": "approve_all"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert data["affected"] == 5
    assert data["stats"]["approved_images"] == 5
