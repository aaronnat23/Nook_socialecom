import copy
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Product
from app.seed import SHOPS, model_samples, seed
from test_stage import product_body

P = "/api/v1"


def room(**extra):
    return {
        "v": 1,
        "name": "Pumpkin season",
        "template": "autumn",
        "shape": "rectangle",
        "w": 3.6,
        "d": 4.2,
        "h": 2.6,
        "mood": "golden",
        "style": {
            "wall": "#ecd0a8",
            "wall2": "#e3b98a",
            "wallKind": "panel",
            "floor": "#a8703f",
            "floorKind": "planks",
            "trim": "#f4e6cd",
            "frame": "#8a5a35",
        },
        "openings": [{"wall": "w", "u": 0, "sill": 0.9, "w": 1.3, "h": 1.3, "arch": False}],
        "items": [
            item("a", "nightstand"),
            {**item("b", "candle"), "mount": "surface", "y": 0.52, "parent": "a", "product": {"slug": "x"}, "on": True},
        ],
        **extra,
    }


def item(id, kind):
    return {
        "id": id,
        "kind": kind,
        "mount": "floor",
        "x": 0.5,
        "y": 0,
        "z": -1,
        "rot": 1.57,
        "size": [0.45, 0.52, 0.38],
        "colors": ["#a8744a"],
    }


def test_room_is_private_saved_and_guarded_against_stale_copies(client, user, other):
    url = P + "/me/room"
    assert client.get(url).status_code == 401
    assert client.put(url, json={"document": room()}).status_code == 401
    assert client.get(url, headers=user["headers"]).json() == {"document": None, "revision": 0, "updatedAt": None}

    first = client.put(url, headers=user["headers"], json={"document": room(), "baseRevision": 0})
    assert first.status_code == 200, first.text
    assert first.json()["revision"] == 1
    assert first.json()["document"]["items"][1]["parent"] == "a"
    second = client.put(url, headers=user["headers"], json={"document": room(name="Mine"), "baseRevision": 1})
    assert second.json()["revision"] == 2
    # an older copy, or a second "first" save, never overwrites newer work
    for stale in [0, 1]:
        r = client.put(url, headers=user["headers"], json={"document": room(name="Old"), "baseRevision": stale})
        assert r.status_code == 409
    assert client.get(url, headers=user["headers"]).json()["document"]["name"] == "Mine"
    assert client.get(url, headers=other["headers"]).json()["document"] is None


def test_room_rejects_impossible_documents(client, user):
    def edited(change):
        doc = copy.deepcopy(room())
        change(doc)
        return doc

    bad = [
        room(w=1.2),
        room(d=40),
        room(h=9),
        room(shape="square"),
        room(mood="disco"),
        room(script="<script>"),
        room(items=[item("a", "chair")] * 2),
        room(items=[item(f"i{n}", "chair") for n in range(91)]),
        edited(lambda d: d["items"][1].update(parent="nobody")),
        edited(lambda d: d["items"][0].update(parent="b")),
        edited(lambda d: d["items"][0].update(mount="wall")),
        edited(lambda d: d["items"][0].update(size=[0, 1, 1])),
        edited(lambda d: d["items"][0].update(colors=["red"])),
        edited(lambda d: d["items"][0].update(kind="../../x")),
    ]
    for doc in bad:
        r = client.put(P + "/me/room", headers=user["headers"], json={"document": doc, "baseRevision": 0})
        assert r.status_code == 422, doc


def test_sellers_can_give_a_product_its_real_size(client, user):
    url = f"{P}/shops/{user['user']['shop']['id']}/products"
    model = {"kind": "vase", "w": 14, "h": 31.5, "d": 14, "color": "#CDB8FF", "variants": {"STG-1": {"h": 40}}}
    ok = client.post(url, headers=user["headers"], json=product_body(model=model, status="published"))
    assert ok.status_code == 201, ok.text
    assert ok.json()["model"]["h"] == 31.5 and ok.json()["model"]["variants"] == {"STG-1": {"h": 40}}
    slug = ok.json()["slug"]
    found = client.get(P + "/products", params={"slugs": f"{slug},gone,{slug}"}).json()["items"]
    assert [p["slug"] for p in found] == [slug]
    for bad in [
        {**model, "h": 0},
        {**model, "w": 5000},
        {**model, "kind": "a b"},
        {**model, "color": "red"},
        {**model, "variants": {"NOPE": {"h": 4}}},
    ]:
        assert client.post(url, headers=user["headers"], json=product_body(model=bad)).status_code == 422
    assert client.get(P + "/products", params={"slugs": ",".join(f"s{n}" for n in range(91))}).status_code == 422


def test_drafts_never_show_up_in_a_room(client, user):
    url = f"{P}/shops/{user['user']['shop']['id']}/products"
    slug = client.post(url, headers=user["headers"], json=product_body()).json()["slug"]
    assert client.get(P + "/products", params={"slugs": slug}).json()["items"] == []


def test_every_sample_product_has_a_true_size(client):
    seed()
    with SessionLocal() as db:
        products = list(db.scalars(select(Product)))
        assert len(products) == len(SHOPS) * 3
        assert all(p.model and p.model["w"] > 0 for p in products)
        plates = next(p for p in products if p.image == "seed_product_14")
        assert plates.model is not None
        assert plates.model["w"] == 20 and plates.model["variants"]["CLAY-COL-3-2"]["w"] == 26
        # a seller's own measurements are kept, missing ones are filled in
        plates.model = {**plates.model, "w": 21}
        products[0].model = None
        db.commit()
        assert model_samples(db) == 1
        db.refresh(plates)
        assert plates.model["w"] == 21
