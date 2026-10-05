import os
import sys
import tempfile
from pathlib import Path

import pytest

_tmp = tempfile.mkdtemp(prefix="wasla-test-")
os.environ["WASLA_DATABASE_URL"] = f"sqlite:///{Path(_tmp) / 'test.db'}"
os.environ["WASLA_UPLOAD_DIR"] = str(Path(_tmp) / "uploads")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app import seed
    from app.main import app

    seed.run(reset=True)
    with TestClient(app) as c:
        yield c


def _login(client, email: str) -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": "password"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="session")
def customer(client):
    return _login(client, "customer@wasla.test")


@pytest.fixture(scope="session")
def admin(client):
    return _login(client, "admin@wasla.test")
