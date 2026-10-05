"""WhatsApp integration: message builder (port of WhatsappMessageBuilder), gateway client and publisher.

The gateway is the same `whatsapp-web.js` microservice used by the Laravel app (apps/whatsapp-gateway).
When it is not configured every message is written to the admin "outbox" so the flow stays testable."""
from __future__ import annotations

import re
import time
import uuid
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import BASE_DIR, settings
from ..models import MailOutbox, Product, WhatsappBroadcastMessage, WhatsappGroup, utcnow
from .currency import CurrencyService
from .sizes import sort_sizes

DEFAULT_TEMPLATE = "🛍️ *{name}*\n{catalog}"
DEFAULT_PHONE = "963958443182"
CONTACT_PHONES = ["963939052948", "963958443182"]
PLACEHOLDER_SIZES = {"os", "one size", "one-size", "onesize", "default", "free size", "free-size", "مقاس واحد", "—", "-"}


def default_group(db: Session) -> WhatsappGroup | None:
    return db.scalar(
        select(WhatsappGroup).where(WhatsappGroup.is_active.is_(True)).order_by(WhatsappGroup.is_default.desc(), WhatsappGroup.id)
    )


def pricing_kind(product: Product) -> str:
    if product.pricing_type in ("accessory", "product"):
        return product.pricing_type
    slug = ((product.category.slug if product.category else "") + " " +
            (product.category.parent.slug if product.category and product.category.parent else "")).lower()
    return "accessory" if "accessor" in slug else "product"


class WhatsappMessageBuilder:
    def __init__(self, db: Session):
        self.db = db
        self.currency = CurrencyService(db)

    # ── product message ──
    def from_product(self, product: Product, group: WhatsappGroup | None = None) -> str:
        group = group or default_group(self.db)
        template = (group.message_template or "").strip() if group else ""
        template = template or DEFAULT_TEMPLATE
        if "{catalog}" not in template:
            template = DEFAULT_TEMPLATE
        kind = pricing_kind(product)
        price_syp = self.currency.format_syp(self.currency.customer_syp(float(product.price), kind))
        sale_line = ""
        if product.sale_price and float(product.sale_price) < float(product.price):
            sale_line = "🔥 عرض: *" + self.currency.format_syp(self.currency.customer_syp(float(product.sale_price), kind)) + "*"
        sale_price = self.currency.format_syp(self.currency.customer_syp(float(product.sale_price), kind)) if product.sale_price else price_syp
        url = f"{settings.app_url}/product/{product.id}" if settings.whatsapp_include_product_url else ""
        repl = {
            "{name}": product.name,
            "{description}": "",
            "{catalog}": self._catalog_block(product, kind, group),
            "{price}": f"*{price_syp}*",
            "{price_syp}": f"*{price_syp}*",
            "{sale_price}": f"*{sale_price}*",
            "{currency}": "",
            "{url}": url,
            "{image}": "",
            "{store}": product.vendor.store_name if product.vendor else "Wasla",
            "{group_name}": group.name if group else "وصلة",
            "{sale_line}": sale_line,
        }
        message = template
        for k, v in repl.items():
            message = message.replace(k, v)
        message = self._strip_bits(message)
        return re.sub(r"\n{3,}", "\n\n", message).strip()

    def from_broadcast(self, broadcast: WhatsappBroadcastMessage, group: WhatsappGroup | None = None) -> str:
        group = group or default_group(self.db)
        now = datetime.now()
        repl = {
            "{group_name}": group.name if group else "وصلة",
            "{store}": settings.app_name,
            "{date}": now.strftime("%d/%m/%Y"),
            "{time}": now.strftime("%H:%M"),
        }
        message = broadcast.body
        for k, v in repl.items():
            message = message.replace(k, v)
        return re.sub(r"\n{3,}", "\n\n", message).strip()

    def resolve_recipient_phone(self, group: WhatsappGroup | None = None) -> str | None:
        for phone in (DEFAULT_PHONE, group.admin_phone if group else None):
            digits = re.sub(r"\D+", "", str(phone or ""))
            if digits:
                return digits
        return None

    def share_url(self, message: str, group: WhatsappGroup | None = None) -> str | None:
        phone = self.resolve_recipient_phone(group)
        return f"https://wa.me/{phone}?text={quote(message)}" if phone else None

    def starting_syp(self, product: Product) -> int:
        return self._syp_range(product)[0]

    def prices_differ(self, product: Product) -> bool:
        lo, hi = self._syp_range(product)
        return (hi - lo) > 150

    # ── internals ──
    def _variant_syp(self, product: Product, kind: str) -> list[int]:
        out = []
        for v in product.variants:
            aed = float(v.price)
            if v.sale_price and 0 < float(v.sale_price) < aed:
                aed = float(v.sale_price)
            if aed > 0:
                out.append(self.currency.customer_syp(aed, kind))
        return out

    def _syp_range(self, product: Product) -> tuple[int, int]:
        kind = pricing_kind(product)
        prices = self._variant_syp(product, kind)
        if not prices:
            one = self.currency.customer_syp(float(product.price), kind)
            return one, one
        return min(prices), max(prices)

    def _catalog_block(self, product: Product, kind: str, group: WhatsappGroup | None) -> str:
        colors: list[str] = []
        sizes: list[str] = []
        rows: list[dict] = []
        for v in product.variants:
            aed = float(v.price)
            if v.sale_price and 0 < float(v.sale_price) < aed:
                aed = float(v.sale_price)
            if aed <= 0:
                continue
            meta = v.meta or {}
            color = str(meta.get("color_name") or "").strip()
            if color and color not in colors:
                colors.append(color)
            size = str(meta.get("size") or meta.get("size_key") or "").strip() or str(v.option_value or "")
            if size.strip().lower() in PLACEHOLDER_SIZES:
                size = ""
            if size and size not in sizes:
                sizes.append(size)
            rows.append({"color": color, "size": size, "syp": self.currency.customer_syp(aed, kind)})
        sizes = sort_sizes(sizes)
        prices = [r["syp"] for r in rows]
        mn = min(prices) if prices else self.currency.customer_syp(float(product.price), kind)
        mx = max(prices) if prices else mn
        lines: list[str] = []
        if colors:
            lines.append("🎨 الألوان المتاحة: " + "، ".join(colors))
        if sizes:
            lines.append("📏 المقاسات المتوفرة: " + "، ".join(sizes))
        lines.append(self._price_line(mn, mx, rows))
        phones = self._inquiry_phones(group)
        if phones:
            lines.append("📲 للاستفسار عن السعر راسلينا على:")
            lines.extend(self._fmt_phone(p) for p in phones)
        return "\n".join(lines)

    def _price_line(self, mn: int, mx: int, rows: list[dict]) -> str:
        lo = f"*{self.currency.format_syp(mn)}*"
        hi = f"*{self.currency.format_syp(mx)}*"
        if (mx - mn) <= 150:
            return f"💰 {lo}"
        by_color: dict[str, list[int]] = {}
        by_size: dict[str, list[int]] = {}
        for r in rows:
            if r["color"]:
                by_color.setdefault(r["color"], []).append(r["syp"])
            if r["size"]:
                by_size.setdefault(r["size"], []).append(r["syp"])

        def varies_inside(groups: dict[str, list[int]]) -> bool:
            return any(p and (max(p) - min(p)) > 150 for p in groups.values())

        def reps_differ(groups: dict[str, list[int]]) -> bool:
            if len(groups) < 2:
                return False
            reps = [min(p) for p in groups.values()]
            return (max(reps) - min(reps)) > 150

        by_size_v = varies_inside(by_color) or (len(by_color) < 2 and reps_differ(by_size))
        by_color_v = reps_differ(by_color) or varies_inside(by_size)
        if by_color_v and by_size_v:
            phrase = "في ألوان ومقاسات بسعر مختلف عن هاد السعر."
        elif by_color_v:
            phrase = "في ألوان بسعر مختلف عن هاد السعر."
        elif by_size_v:
            phrase = "في مقاسات بسعر مختلف عن هاد السعر."
        else:
            phrase = "في خيارات بسعر مختلف عن هاد السعر."
        return f"💰 {lo} {phrase} {hi}"

    @staticmethod
    def _inquiry_phones(group: WhatsappGroup | None) -> list[str]:
        out: list[str] = []
        for p in [*CONTACT_PHONES, DEFAULT_PHONE, group.admin_phone if group else None]:
            digits = re.sub(r"\D+", "", str(p or ""))
            if digits and digits not in out:
                out.append(digits)
        return out

    @staticmethod
    def _fmt_phone(digits: str) -> str:
        if digits.startswith("963") and len(digits) == 12:
            return f"+963 {digits[3:6]} {digits[6:9]} {digits[9:]}"
        return "+" + digits

    @staticmethod
    def _strip_bits(message: str) -> str:
        message = re.sub(r"https?://\S+", "", message, flags=re.I)
        message = re.sub(r"^(?:🔗|🖼|🖼️)\s*$", "", message, flags=re.M)
        message = re.sub(r"^💰 السعر:\s*$", "", message, flags=re.M)
        return message


class WhatsappGatewayClient:
    """HTTP client for the whatsapp-web.js microservice; falls back to the outbox when unconfigured."""

    def __init__(self, db: Session):
        self.db = db

    @property
    def enabled(self) -> bool:
        return bool(settings.whatsapp_gateway_url)

    def _headers(self) -> dict:
        return {"X-Gateway-Token": settings.whatsapp_gateway_token or "", "Accept": "application/json"}

    def _url(self, path: str) -> str:
        return (settings.whatsapp_gateway_url or "").rstrip("/") + path

    def status(self) -> dict:
        if not self.enabled:
            return {"ready": False, "qr": None, "error": "gateway_disabled"}
        try:
            r = httpx.get(self._url("/status"), headers=self._headers(), timeout=8)
            j = r.json()
            return {
                "ready": bool(j.get("ready")), "qr": j.get("qr"), "error": j.get("error"),
                "initializing": bool(j.get("initializing")), "authenticated": bool(j.get("authenticated")),
                "loading_percent": j.get("loadingPercent"),
            }
        except Exception as exc:  # noqa: BLE001
            return {"ready": False, "qr": None, "error": str(exc)}

    def list_groups(self) -> list[dict]:
        if not self.enabled:
            return []
        try:
            r = httpx.get(self._url("/groups"), headers=self._headers(), timeout=30)
            return (r.json().get("groups") or []) if r.is_success else []
        except Exception:  # noqa: BLE001
            return []

    def resolve_group_from_invite(self, invite: str) -> dict | None:
        if not self.enabled:
            return None
        try:
            r = httpx.post(self._url("/groups/resolve-invite"), headers=self._headers(), json={"inviteLink": invite}, timeout=45)
            if not r.is_success:
                return None
            chat_id = r.json().get("chatId")
            return {"id": chat_id, "name": r.json().get("name")} if chat_id else None
        except Exception:  # noqa: BLE001
            return None

    def reset_session(self) -> None:
        if not self.enabled:
            raise RuntimeError("WhatsApp gateway is not configured.")
        httpx.post(self._url("/reset"), headers=self._headers(), timeout=15)

    def send(self, message: str, *, phone: str | None = None, group_chat_id: str | None = None,
             image_payload: dict | None = None) -> None:
        recipient = group_chat_id or phone
        if not recipient:
            raise RuntimeError("Recipient phone or group chat id is required.")
        if not self.enabled:
            # No gateway → keep the message in the outbox so admins can still see/copy it.
            self.db.add(MailOutbox(channel="whatsapp", to_address=str(recipient), subject=None, body=message, status="logged"))
            self.db.commit()
            return
        payload: dict = {"message": message}
        if group_chat_id:
            payload.update(target="group", groupChatId=group_chat_id)
        else:
            payload.update(target="phone", phone=re.sub(r"\D+", "", phone or ""))
        img = image_payload or {}
        if img.get("localImage"):
            payload["localImage"] = img["localImage"]
        elif img.get("image") and re.match(r"^https?://", img["image"], re.I):
            payload["image"] = img["image"]
        r = httpx.post(self._url("/send"), headers=self._headers(), json=payload, timeout=90)
        if not r.is_success:
            raise RuntimeError(str(r.json().get("error") if r.headers.get("content-type", "").startswith("application/json") else "send_failed"))


def share_card(source: Path, price_label: str, product_id: int) -> str | None:
    """Overlay a price bar on the product image (port of WhatsappShareImage)."""
    try:
        from PIL import Image, ImageDraw, ImageFont
    except Exception:  # noqa: BLE001
        return None
    try:
        img = Image.open(source).convert("RGB")
    except Exception:  # noqa: BLE001
        return None
    img.thumbnail((1280, 1280))
    w, h = img.size
    bar_h = max(64, round(h * 0.14))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, h - bar_h, w, h], fill=(15, 90, 107))
    font = None
    for cand in ("C:/Windows/Fonts/tahomabd.ttf", "C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if Path(cand).exists():
            font = ImageFont.truetype(cand, max(28, round(w * 0.062)))
            break
    text = price_label
    try:
        from arabic_reshaper import reshape  # type: ignore
        from bidi.algorithm import get_display  # type: ignore
        text = get_display(reshape(text))
    except Exception:  # noqa: BLE001
        pass
    if font:
        bbox = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text(((w - tw) / 2, h - bar_h + (bar_h - th) / 2 - bbox[1]), text, font=font, fill="white")
    out_dir = Path(settings.upload_dir) / "whatsapp-cards"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{product_id}.jpg"
    img.save(out, "JPEG", quality=88)
    return str(out)


class WhatsappPublisher:
    def __init__(self, db: Session):
        self.db = db
        self.builder = WhatsappMessageBuilder(db)
        self.gateway = WhatsappGatewayClient(db)

    def _image_payload(self, product: Product) -> dict:
        if not product.image:
            return {}
        if product.image.startswith("http"):
            return {"image": product.image}
        web_public = BASE_DIR.parent / "web" / "public" / product.image.lstrip("/")
        stored = Path(settings.upload_dir) / product.image.lstrip("/")
        for cand in (web_public, stored):
            if cand.is_file():
                lo = self.builder.starting_syp(product)
                label = ("من " if self.builder.prices_differ(product) else "") + self.builder.currency.format_syp(lo)
                card = share_card(cand, label, product.id)
                return {"localImage": card or str(cand)}
        return {"image": settings.app_url.rstrip("/") + "/" + product.image.lstrip("/")}

    def send_product(self, product: Product, target: str, group: WhatsappGroup | None = None, include_image: bool = True) -> None:
        group = group or default_group(self.db)
        message = self.builder.from_product(product, group)
        img = self._image_payload(product) if include_image else {}
        if target == "group":
            if not group or not group.whatsapp_chat_id:
                raise RuntimeError("المجموعة غير مربوطة. اربطي Group Chat ID من WhatsApp Templates.")
            self.gateway.send(message, group_chat_id=group.whatsapp_chat_id, image_payload=img)
        else:
            phone = self.builder.resolve_recipient_phone(group)
            if not phone:
                raise RuntimeError("ما في رقم واتساب مضبوط.")
            self.gateway.send(message, phone=phone, image_payload=img)
        product.whatsapp_published_at = utcnow()
        product.whatsapp_published_target = target
        self.db.commit()

    def send_many(self, product_ids: list[int], target: str, group: WhatsappGroup | None = None,
                  include_images: bool = False) -> dict:
        group = group or default_group(self.db)
        products = self.db.scalars(select(Product).where(Product.id.in_(product_ids)).order_by(Product.id)).all()
        sent, failed = 0, []
        for i, p in enumerate(products):
            try:
                if i:
                    time.sleep(0.6)
                self.send_product(p, target, group, include_image=include_images)
                sent += 1
            except Exception as exc:  # noqa: BLE001
                failed.append(f"{p.name}: {exc}")
        return {"sent": sent, "failed": failed}

    def send_broadcast(self, broadcast: WhatsappBroadcastMessage, group: WhatsappGroup | None = None) -> None:
        group = group or default_group(self.db)
        if not group or not group.whatsapp_chat_id:
            raise RuntimeError("المجموعة غير مربوطة. اربطي Group Chat ID أولاً.")
        if self.gateway.enabled and not self.gateway.status().get("ready"):
            raise RuntimeError("واتساب غير متصل. اربطيه من صفحة Connection.")
        self.gateway.send(self.builder.from_broadcast(broadcast, group), group_chat_id=group.whatsapp_chat_id)
        broadcast.last_sent_at = utcnow()
        broadcast.send_count = (broadcast.send_count or 0) + 1
        self.db.commit()
