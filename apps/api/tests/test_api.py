"""End-to-end smoke tests of the whole API surface (auth → catalog → cart → checkout → delivery → admin)."""


def test_health_and_config(client):
    assert client.get("/api/health").json()["ok"] is True
    cfg = client.get("/api/v1/config").json()
    assert cfg["currency"]["aed_to_syp"] > 0 and "sham_cash" in cfg["payments"]["methods"]


def test_register_verify_login(client):
    r = client.post("/api/auth/register", json={"name": "سارة", "email": "sara@test.com", "password": "secret123", "password_confirmation": "secret123"})
    assert r.status_code == 201, r.text
    code = r.json()["otp"]["dev_code"]
    # not verified yet → login must be blocked
    blocked = client.post("/api/auth/login", json={"email": "sara@test.com", "password": "secret123"})
    assert blocked.status_code == 403 and blocked.json()["code"] == "email_not_verified"
    code = blocked.json()["otp"]["dev_code"]  # logging in re-issues the OTP (same as the Laravel app)
    v = client.post("/api/auth/register/verify", json={"email": "sara@test.com", "code": code})
    assert v.status_code == 200 and v.json()["token"]
    # duplicate email → laravel-style 422 body
    d = client.post("/api/auth/register", json={"name": "x", "email": "sara@test.com", "password": "secret123", "password_confirmation": "secret123"})
    assert d.status_code == 422 and "errors" in d.json()


def test_catalog_flow(client):
    home = client.get("/api/v1/home").json()
    assert any(s["products"] for s in home["sections"])
    cat = client.get("/api/v1/catalog", params={"per_page": 8}).json()
    assert cat["meta"]["total"] >= 6 and len(cat["data"]) >= 6
    assert cat["data"][0]["price_syp"] > 0
    fac = client.get("/api/v1/catalog/facets").json()
    assert fac["categories"] and fac["brands"] and fac["colors"]
    sale = client.get("/api/v1/catalog", params={"section": "offers"}).json()
    assert all(p["sale_price"] for p in sale["data"])
    srch = client.get("/api/v1/catalog", params={"q": "بيجامة"}).json()
    assert srch["meta"]["total"] >= 3
    assert client.get("/api/v1/catalog/suggestions", params={"q": "بيج"}).json()["suggestions"]
    assert client.get("/api/v1/catalog", params={"sort": "price_asc", "min_price": 100000}).status_code == 200
    pid = srch["data"][0]["id"]
    p = client.get(f"/api/products/{pid}").json()
    assert p["variants"] and p["color_catalog"] and p["return_policy"]["allow_return"] is True
    assert client.post(f"/api/v1/products/{pid}/view").json()["ok"]
    assert client.get(f"/api/v1/products/{pid}/similar").status_code == 200
    cmp_ = client.get("/api/v1/catalog/compare", params={"ids": f"{pid},1"}).json()
    assert cmp_["rows"]


def test_cart_checkout_and_delivery(client, customer, admin):
    products = client.get("/api/v1/catalog", params={"q": "كاميسول"}).json()["data"] or client.get("/api/v1/catalog").json()["data"]
    p = client.get(f"/api/products/{products[0]['id']}", headers=customer).json()
    variant = p["variants"][0]
    add = client.post("/api/cart/items", json={"product_id": p["id"], "variant_id": variant["id"], "quantity": 2}, headers=customer)
    assert add.status_code == 201, add.text
    cart = client.get("/api/cart", headers=customer).json()
    assert cart["items"] and cart["items"][0]["quantity"] == 2
    item_id = cart["items"][0]["id"]
    assert client.patch(f"/api/cart/items/{item_id}", json={"quantity": 1}, headers=customer).status_code == 200
    assert client.post(f"/api/cart/items/{item_id}/save-for-later", headers=customer).status_code == 200
    assert client.post(f"/api/cart/items/{item_id}/move-to-cart", headers=customer).status_code == 200

    addr = client.get("/api/addresses", headers=customer).json()[0]
    assert addr["has_coordinates"]
    # sham cash requires a transfer code
    bad = client.post("/api/orders", data={"shipping_address_id": addr["id"], "payment_method": "sham_cash"}, headers=customer)
    assert bad.status_code == 422
    coupon = client.get("/api/v1/coupons/preview", params={"code": "wasla10", "subtotal": 100}).json()
    assert coupon["discount"] == 10
    ok = client.post("/api/orders", data={"shipping_address_id": addr["id"], "payment_method": "sham_cash", "transfer_code": "SC-1234",
                                          "shipping_method": "express", "coupon_code": "WASLA10", "customer_notes": "اتصلي قبل الوصول"}, headers=customer)
    assert ok.status_code == 201, ok.text
    oid = ok.json()["order"]["id"]
    assert ok.json()["order"]["status"] == "pending"

    trk = client.get(f"/api/orders/{oid}/tracking", headers=customer).json()
    assert trk["status_steps"] and trk["can_cancel"] is True and trk["payment"]["needs_receipt"] is False
    assert client.get(f"/api/orders/{oid}/invoice", headers=customer).json()["invoice_number"].startswith("INV-")

    # admin: confirm payment → preparing → shipped → out_for_delivery → OTP → delivered
    assert client.post(f"/api/admin/orders/{oid}/confirm-payment", headers=admin).json()["order"]["status"] == "preparing"
    for status in ("shipped", "out_for_delivery"):
        r = client.patch(f"/api/admin/orders/{oid}/status", json={"status": status}, headers=admin)
        assert r.status_code == 200, r.text
    # invalid transition
    assert client.patch(f"/api/admin/orders/{oid}/status", json={"status": "pending"}, headers=admin).status_code == 422
    otp = client.get(f"/api/admin/orders/{oid}", headers=admin).json()["delivery_otp"]
    assert client.post(f"/api/admin/orders/{oid}/verify-otp", json={"otp": "000000"}, headers=admin).status_code == 422
    done = client.post(f"/api/admin/orders/{oid}/deliver", data={"otp": otp}, headers=admin)
    assert done.status_code == 200 and done.json()["order"]["status"] == "delivered"

    # delivered → reviewable + return eligible
    rv = client.get(f"/api/v1/orders/{oid}/reviewable-items", headers=customer).json()
    assert rv["delivered"] and rv["items"]
    ret = client.get(f"/api/v1/orders/{oid}/return-exchange-items", headers=customer).json()
    assert ret["items"]
    review = client.post("/api/v1/reviews", data={"order_item_id": rv["items"][0]["order_item_id"], "rating": 5, "body": "ممتاز"}, headers=customer)
    assert review.status_code == 201, review.text
    assert client.post("/api/orders/%d/reorder" % oid, headers=customer).json()["added_count"] >= 1


def test_cancel_flow(client, customer):
    addr = client.get("/api/addresses", headers=customer).json()[0]
    p = client.get("/api/v1/catalog").json()["data"][3]
    detail = client.get(f"/api/products/{p['id']}").json()
    client.post("/api/cart/items", json={"product_id": p["id"], "variant_id": detail["variants"][0]["id"], "quantity": 1}, headers=customer)
    o = client.post("/api/orders", data={"shipping_address_id": addr["id"], "payment_method": "store_credit"}, headers=customer)
    assert o.status_code == 201, o.text
    oid = o.json()["order"]["id"]
    assert o.json()["order"]["status"] == "preparing"
    me = client.get("/api/auth/profile", headers=customer).json()
    assert me["store_credit_syp"] < 500000
    c = client.post(f"/api/orders/{oid}/cancel", json={"reason": "غيّرت رأيي"}, headers=customer)
    assert c.status_code == 200 and c.json()["order"]["status"] == "cancelled"


def test_external_shopping(client, customer, admin):
    shein = "https://ar.shein.com/2pcs-Baby-Girl-Floral-Print-Dress-Hat-Set-p-65524961.html"
    prev = client.post("/api/v1/external-products/preview", json={"url": shein}).json()
    assert prev["status"] == "catalog_ready" and prev["product"]["colors"] and prev["quote"]["total_syp"] > 0
    manual = client.post("/api/v1/external-products/preview", json={"url": "https://www.noon.com/uae-en/x/p", "manual_name": "ساعة", "manual_price": 120, "manual_currency": "AED"}).json()
    assert manual["status"] == "manual_confirmed"
    plats = client.get("/api/v1/external-platforms").json()
    assert {p["slug"] for p in plats} >= {"shein", "noon"}
    browse = client.get("/api/v1/browse/shein/products", params={"category": "women"}).json()
    assert browse["products"]
    pid = browse["products"][0]["id"]
    assert client.get(f"/api/v1/browse/shein/products/{pid}").json()["quote"]["total"] > 0
    # purchase request approve → pay with wallet
    prs = client.get("/api/v1/purchase-requests", headers=customer).json()["data"]
    quoted = next(p for p in prs if p["status"] == "quoted")
    assert client.post(f"/api/v1/purchase-requests/{quoted['id']}/approve", headers=customer).json()["data"]["can_pay"] is True
    paid = client.post(f"/api/v1/purchase-requests/{quoted['id']}/payment", data={"method": "sham_cash", "customer_notes": "SC-77"}, headers=customer)
    assert paid.status_code == 200 and paid.json()["data"]["latest_payment"]["status"] == "submitted"
    confirm = client.post(f"/api/admin/purchase-requests/{quoted['id']}/confirm-payment", headers=admin)
    assert confirm.status_code == 200 and confirm.json()["status"] == "paid"
    batch = client.post("/api/admin/procurement-batches", json={"title": "دفعة اختبار"}, headers=admin).json()
    assert client.post(f"/api/admin/procurement-batches/{batch['id']}/add/{quoted['id']}", headers=admin).json()["ok"]


def test_express_and_errands(client, customer):
    ex = client.get("/api/v1/express").json()
    assert ex["stores"] and ex["items"]
    offers = client.get("/api/v1/express", params={"offers_only": "true"}).json()
    assert all(i["offer"] for i in offers["items"])
    store = ex["stores"][0]["id"]
    assert client.get(f"/api/v1/express/stores/{store}").json()["items"]
    item = client.get(f"/api/v1/express/items/{ex['items'][0]['id']}").json()
    assert item["item"]["variants"]
    assert client.get("/api/v1/express/facets").json()["cuisines"]
    q = client.post("/api/v1/express/errands/quote", json={"service_type": "parcel_send", "origin_governorate": "دمشق", "destination_governorate": "حلب",
                                                           "parcel_size": "large", "urgency": "urgent"}).json()
    assert q["total_syp"] > 85000 and any(l["key"] == "urgent" for l in q["lines"])
    body = {"service_type": "local_errand", "category": "pharmacy", "items": [{"name": "بنادول"}], "store_preference": "any",
            "delivery_address": "دمشق — المزة", "contact_phone": "0991234567", "quote_confirmed": True}
    r = client.post("/api/v1/express/errands", json=body, headers=customer)
    assert r.status_code == 201 and r.json()["reference"].startswith("MSH-")
    assert client.get("/api/v1/express/errands/mine", headers=customer).json()["data"]
    # review + favourite + follow
    iid = ex["items"][0]["id"]
    assert client.post(f"/api/v1/express/items/{iid}/favorite", headers=customer).json()["wished"]
    assert client.post(f"/api/v1/express/stores/{store}/follow", headers=customer).json()["following"]
    rev = client.post(f"/api/v1/express/items/{iid}/reviews", data={"rating": 5, "body": "لذيذ"}, headers=customer)
    assert rev.status_code == 201, rev.text
    assert client.post(f"/api/v1/express/items/{iid}/reviews", data={"rating": 4, "body": "x"}, headers=customer).status_code == 422
    mine = client.get("/api/v1/my-orders", params={"scope": "all"}, headers=customer).json()
    assert any(r["type"] == "errand" for r in mine["data"]) and any(r["type"] == "order" for r in mine["data"])


def test_wishlist_and_stores(client, customer):
    lists = client.get("/api/v1/wishlist/lists", headers=customer).json()["lists"]
    assert lists
    new = client.post("/api/v1/wishlist/lists", json={"name": "هدايا"}, headers=customer).json()["list"]
    pid = client.get("/api/v1/catalog").json()["data"][5]["id"]
    assert client.post("/api/v1/wishlist", json={"product_id": pid, "list_id": new["id"]}, headers=customer).status_code == 201
    assert pid in client.get("/api/v1/wishlist/ids", headers=customer).json()["product_ids"]
    assert client.post("/api/v1/wishlist/move", json={"product_id": pid, "from_list_id": new["id"], "to_list_id": lists[0]["id"]}, headers=customer).json()["ok"]
    assert client.delete(f"/api/v1/wishlist/lists/{lists[0]['id']}", headers=customer).status_code == 422
    vid = client.get("/api/v1/catalog").json()["data"][0]["vendor"]["id"]
    assert client.post(f"/api/v1/stores/{vid}/follow", headers=customer).json()["following"]
    assert client.get(f"/api/v1/stores/{vid}", params={"tab": "new"}).json()["products"]["data"]
    assert client.get("/api/v1/store-follows/feed", headers=customer).status_code == 200


def test_profile_and_security(client, customer):
    assert client.get("/api/auth/profile").status_code == 401
    assert client.get("/api/admin/dashboard", headers=customer).status_code == 403
    assert client.get("/api/cart").status_code == 401
    upd = client.put("/api/auth/profile", json={"name": "رنا", "email": "customer@wasla.test", "phone": "0991234567"}, headers=customer)
    assert upd.status_code == 200
    bad = client.post("/api/auth/change-password", json={"current_password": "wrong", "password": "newpass12", "password_confirmation": "newpass12"}, headers=customer)
    assert bad.status_code == 422


def test_admin_surface(client, admin):
    dash = client.get("/api/admin/dashboard", headers=admin).json()
    assert dash["counts"]["products"] >= 6 and dash["orders_by_day"]
    for path in ("/api/admin/users", "/api/admin/products", "/api/admin/orders", "/api/admin/orders/local", "/api/admin/purchase-requests",
                 "/api/admin/categories", "/api/admin/brands", "/api/admin/vendors", "/api/admin/attributes", "/api/admin/external-platforms",
                 "/api/admin/express-categories", "/api/admin/express-stores", "/api/admin/express-items", "/api/admin/express-pricing",
                 "/api/admin/exchange-rate", "/api/admin/settings", "/api/admin/coupons", "/api/admin/whatsapp-groups", "/api/admin/whatsapp-messages",
                 "/api/admin/procurement-batches", "/api/admin/returns", "/api/admin/reviews", "/api/admin/questions", "/api/admin/errands",
                 "/api/admin/outbox", "/api/admin/notifications/poll", "/api/admin/drivers", "/api/admin/roles", "/api/admin/collections"):
        r = client.get(path, headers=admin)
        assert r.status_code == 200, (path, r.text[:200])
    # category CRUD
    c = client.post("/api/admin/categories", json={"name": "تصنيف تجريبي"}, headers=admin).json()
    assert c["slug"]
    assert client.put(f"/api/admin/categories/{c['id']}", json={"name": "تصنيف معدّل"}, headers=admin).json()["name"] == "تصنيف معدّل"
    assert client.delete(f"/api/admin/categories/{c['id']}", headers=admin).json()["ok"]
    # product create → colour+SKU upsert
    vendor = client.get("/api/admin/vendors", headers=admin).json()["data"][0]["id"]
    p = client.post("/api/admin/products", json={"vendor_id": vendor, "name": "منتج اختبار", "price": 12.5, "is_active": True,
                                                 "specs": [{"label": "المادة", "value": "قطن"}]}, headers=admin)
    assert p.status_code == 201, p.text
    pid = p.json()["id"]
    import json as _j
    col = client.post(f"/api/admin/products/{pid}/colors", data={"name": "أزرق", "hex": "#0000ff",
                      "sizes": _j.dumps([{"size_name": "M", "price": 15, "stock_qty": 5}, {"size_name": "L", "price": 16, "stock_qty": 3}])}, headers=admin)
    assert col.status_code == 200, col.text
    assert len(col.json()["color"]["sizes"]) == 2
    assert client.get(f"/api/admin/products/{pid}/whatsapp", headers=admin).json()["message"]
    assert client.delete(f"/api/admin/products/{pid}/colors", params={"key": col.json()["color"]["key"]}, headers=admin).json()["ok"]
    assert client.delete(f"/api/admin/products/{pid}", headers=admin).json()["ok"]
    # exchange rate + settings + express pricing
    assert client.put("/api/admin/exchange-rate", json={"rate": 4100, "product_fee_aed": 80, "accessory_fee_aed": 50}, headers=admin).json()["ok"]
    assert client.get("/api/v1/currency").json()["aed_to_syp"] == 4100
    assert client.put("/api/admin/settings", json={"store_name": "وصلة", "home_section_limit": 6}, headers=admin).json()["ok"]
    assert client.put("/api/admin/express-pricing", json={"local_base_fee": 21000}, headers=admin).json()["local_errand"]["base_fee_syp"] == 21000
    # user credit
    cid = next(u["id"] for u in client.get("/api/admin/users", headers=admin).json()["data"] if u["email"] == "customer2@wasla.test")
    assert client.post(f"/api/admin/users/{cid}/add-credit", json={"amount_syp": 25000}, headers=admin).json()["store_credit_syp"] == 25000
    assert client.delete(f"/api/admin/users/{cid}", headers=admin).status_code == 422
    # procurement batch
    b = client.post("/api/admin/procurement-batches", json={"title": "دفعة الأسبوع"}, headers=admin).json()
    assert b["reference"].startswith("BATCH-")
    # express item with options
    store = client.get("/api/admin/express-stores", headers=admin).json()["data"][0]["id"]
    it = client.post("/api/admin/express-items", json={"express_store_id": store, "name": "طبق جديد", "price_syp": 20000,
                                                       "variants": [{"label": "عادي", "price_syp": 20000, "is_default": True}],
                                                       "extras": [{"group_name": "إضافات", "label": "جبنة", "price_delta_syp": 3000}]}, headers=admin)
    assert it.status_code == 201 and it.json()["variants"] and it.json()["extras"]


def test_express_order_flow(client, customer):
    item = client.get("/api/v1/express/items/1").json()["item"]
    extra = item["extra_groups"][1]["choices"][0]
    body = {"items": [{"item_id": 1, "variant_id": item["variants"][0]["id"], "extra_ids": [extra["id"]], "quantity": 2}],
            "delivery_address": "دمشق — المزة", "contact_phone": "0999999999"}
    assert client.post("/api/v1/express/orders", json=body).status_code == 401
    r = client.post("/api/v1/express/orders", json=body, headers=customer)
    assert r.status_code == 201, r.text
    o = r.json()["orders"][0]
    unit = item["variants"][0]["priceNum"] + extra["price_delta"]
    assert o["subtotal_syp"] == unit * 2 and o["total_syp"] == o["subtotal_syp"] + o["delivery_fee_syp"]
    mine = client.get("/api/v1/my-orders", headers=customer).json()
    assert any(x["type"] == "express" and x["id"] == o["id"] for x in mine["data"])
    c = client.post(f"/api/v1/express/orders/{o['id']}/cancel", json={"reason": "غيرت رأيي"}, headers=customer)
    assert c.status_code == 200 and c.json()["order"]["status"] == "cancelled"
