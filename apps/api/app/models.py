"""SQLAlchemy models — a 1:1 port of the Laravel schema (60+ tables) with a few additive tables
(settings, mail_outbox, personal_access_tokens, password_reset_tokens)."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.utcnow()


Money = Numeric(12, 2, asdecimal=False)


class Stamped:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# ───────────────────────────── identity ─────────────────────────────
class Role(Base, Stamped):
    __tablename__ = "roles"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(50), unique=True)
    label: Mapped[str] = mapped_column(String(100))


class User(Base, Stamped):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), default=1)
    name: Mapped[str] = mapped_column(String(255))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(50))
    phone_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    password: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    avatar: Mapped[str | None] = mapped_column(String(500))
    locale: Mapped[str] = mapped_column(String(10), default="ar")
    preferred_currency: Mapped[str] = mapped_column(String(10), default="SYP")
    preferred_channel: Mapped[str] = mapped_column(String(20), default="both")
    privacy_settings: Mapped[dict | None] = mapped_column(JSON)
    google_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    apple_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    store_credit_syp: Mapped[int] = mapped_column(Integer, default=0)

    role: Mapped[Role] = relationship(lazy="joined")


class AccessToken(Base, Stamped):
    """Opaque bearer tokens (Sanctum-style): only the sha256 is stored, so tokens can be revoked."""
    __tablename__ = "personal_access_tokens"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100), default="api-token")
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime)


class AuthOtp(Base, Stamped):
    __tablename__ = "auth_otps"
    id: Mapped[int] = mapped_column(primary_key=True)
    channel: Mapped[str] = mapped_column(String(20))
    destination: Mapped[str] = mapped_column(String(255))
    purpose: Mapped[str] = mapped_column(String(40))
    code: Mapped[str] = mapped_column(String(10))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime)
    __table_args__ = (Index("ix_auth_otps_dest_purpose", "destination", "purpose"),)


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"
    email: Mapped[str] = mapped_column(String(255), primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class DeviceToken(Base, Stamped):
    __tablename__ = "device_tokens"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token: Mapped[str] = mapped_column(String(512), unique=True)
    platform: Mapped[str | None] = mapped_column(String(20))
    device_name: Mapped[str | None] = mapped_column(String(255))
    app: Mapped[str] = mapped_column(String(40), default="customer")
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime)


class DeviceSighting(Base, Stamped):
    __tablename__ = "device_sightings"
    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    device_name: Mapped[str | None] = mapped_column(String(255))
    platform: Mapped[str | None] = mapped_column(String(20))
    app: Mapped[str] = mapped_column(String(40), default="customer")
    first_seen_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime)
    __table_args__ = (UniqueConstraint("token_hash", "user_id"),)


class Country(Base, Stamped):
    __tablename__ = "countries"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    code: Mapped[str | None] = mapped_column(String(10))
    iso_code: Mapped[str | None] = mapped_column(String(10))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class City(Base, Stamped):
    __tablename__ = "cities"
    id: Mapped[int] = mapped_column(primary_key=True)
    country_id: Mapped[int | None] = mapped_column(ForeignKey("countries.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Address(Base, Stamped):
    __tablename__ = "addresses"
    LABEL_TYPES = ("home", "work", "other")
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    label: Mapped[str | None] = mapped_column(String(100))
    label_type: Mapped[str] = mapped_column(String(20), default="home")
    recipient_name: Mapped[str] = mapped_column(String(255))
    phone: Mapped[str] = mapped_column(String(50))
    country: Mapped[str] = mapped_column(String(100), default="سوريا")
    city: Mapped[str] = mapped_column(String(100))
    state: Mapped[str | None] = mapped_column(String(100))
    postal_code: Mapped[str] = mapped_column(String(50), default="-")
    street_address: Mapped[str] = mapped_column(Text)
    courier_notes: Mapped[str | None] = mapped_column(Text)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)


# ───────────────────────────── catalog ─────────────────────────────
class Vendor(Base, Stamped):
    """Table `stores` in the original schema (Vendor model)."""
    __tablename__ = "stores"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    store_name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    legal_name: Mapped[str | None] = mapped_column(String(255))
    contact_name: Mapped[str | None] = mapped_column(String(255))
    contact_email: Mapped[str | None] = mapped_column(String(255))
    contact_phone: Mapped[str | None] = mapped_column(String(50))
    description: Mapped[str | None] = mapped_column(Text)
    logo: Mapped[str | None] = mapped_column(String(500))
    banner: Mapped[str | None] = mapped_column(String(500))
    country_id: Mapped[int | None] = mapped_column(Integer)
    city_id: Mapped[int | None] = mapped_column(Integer)
    area: Mapped[str | None] = mapped_column(String(255))
    street_address: Mapped[str | None] = mapped_column(String(255))
    postal_code: Mapped[str | None] = mapped_column(String(50))
    commission_rate: Mapped[float] = mapped_column(Money, default=20.0)
    delivery_fee: Mapped[float] = mapped_column(Money, default=0.0)
    return_policy: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    is_open: Mapped[bool] = mapped_column(Boolean, default=True)

    owner: Mapped[User] = relationship()


class StoreDocument(Base, Stamped):
    __tablename__ = "store_documents"
    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    document_type: Mapped[str] = mapped_column(String(100))
    file_path: Mapped[str] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(20), default="pending")
    issued_at: Mapped[datetime | None] = mapped_column(DateTime)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime)


class StoreWorkingHour(Base, Stamped):
    __tablename__ = "store_working_hours"
    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    day_of_week: Mapped[str] = mapped_column(String(20))
    opens_at: Mapped[str | None] = mapped_column(String(8))
    closes_at: Mapped[str | None] = mapped_column(String(8))
    is_closed: Mapped[bool] = mapped_column(Boolean, default=False)


class StoreStatistic(Base, Stamped):
    __tablename__ = "store_statistics"
    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    total_orders: Mapped[int] = mapped_column(Integer, default=0)
    total_sales: Mapped[float] = mapped_column(Money, default=0)
    products_count: Mapped[int] = mapped_column(Integer, default=0)
    reviews_count: Mapped[int] = mapped_column(Integer, default=0)
    average_rating: Mapped[float] = mapped_column(Float, default=0)
    visitors_last_30d: Mapped[int] = mapped_column(Integer, default=0)


class StoreWallet(Base, Stamped):
    __tablename__ = "store_wallets"
    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    balance: Mapped[float] = mapped_column(Money, default=0)
    pending_balance: Mapped[float] = mapped_column(Money, default=0)
    withdrawn_balance: Mapped[float] = mapped_column(Money, default=0)
    currency: Mapped[str] = mapped_column(String(10), default="AED")
    last_settled_at: Mapped[datetime | None] = mapped_column(DateTime)


class Category(Base, Stamped):
    __tablename__ = "categories"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    icon: Mapped[str | None] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"))
    image: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    parent: Mapped[Category | None] = relationship(remote_side="Category.id", back_populates="children")
    children: Mapped[list[Category]] = relationship(back_populates="parent")


class Brand(Base, Stamped):
    __tablename__ = "brands"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    logo: Mapped[str | None] = mapped_column(String(500))
    banner: Mapped[str | None] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Attribute(Base, Stamped):
    __tablename__ = "attributes"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    type: Mapped[str] = mapped_column(String(30), default="text")
    values: Mapped[list[AttributeValue]] = relationship(back_populates="attribute", cascade="all, delete-orphan")


class AttributeValue(Base, Stamped):
    __tablename__ = "attribute_values"
    id: Mapped[int] = mapped_column(primary_key=True)
    attribute_id: Mapped[int] = mapped_column(ForeignKey("attributes.id", ondelete="CASCADE"))
    value: Mapped[str] = mapped_column(String(255))
    attribute: Mapped[Attribute] = relationship(back_populates="values")
    __table_args__ = (UniqueConstraint("attribute_id", "value"),)


class CategoryAttribute(Base, Stamped):
    __tablename__ = "category_attribute"
    id: Mapped[int] = mapped_column(primary_key=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"))
    attribute_id: Mapped[int] = mapped_column(ForeignKey("attributes.id", ondelete="CASCADE"))
    __table_args__ = (UniqueConstraint("category_id", "attribute_id"),)


class Product(Base, Stamped):
    __tablename__ = "products"
    id: Mapped[int] = mapped_column(primary_key=True)
    vendor_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), index=True)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"), index=True)
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(500))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    keywords: Mapped[str | None] = mapped_column(Text)
    specs: Mapped[Any | None] = mapped_column(JSON)
    size_chart: Mapped[dict | None] = mapped_column(JSON)
    image: Mapped[str | None] = mapped_column(String(500))
    video_url: Mapped[str | None] = mapped_column(String(500))
    source_platform: Mapped[str | None] = mapped_column(String(50))
    source_external_id: Mapped[str | None] = mapped_column(String(100))
    source_url: Mapped[str | None] = mapped_column(Text)
    price: Mapped[float] = mapped_column(Money)
    sale_price: Mapped[float | None] = mapped_column(Money)
    pricing_type: Mapped[str | None] = mapped_column(String(20))
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False)
    is_flash_sale: Mapped[bool] = mapped_column(Boolean, default=False)
    flash_ends_at: Mapped[datetime | None] = mapped_column(DateTime)
    gender: Mapped[str | None] = mapped_column(String(30))
    fast_delivery: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    allow_return: Mapped[bool] = mapped_column(Boolean, default=True)
    allow_exchange: Mapped[bool] = mapped_column(Boolean, default=True)
    return_days: Mapped[int | None] = mapped_column(Integer)
    exchange_days: Mapped[int | None] = mapped_column(Integer)
    whatsapp_published_at: Mapped[datetime | None] = mapped_column(DateTime)
    whatsapp_published_target: Mapped[str | None] = mapped_column(String(20))
    rating: Mapped[float] = mapped_column(Float, default=0)
    total_reviews: Mapped[int] = mapped_column(Integer, default=0)
    view_count: Mapped[int] = mapped_column(Integer, default=0)
    sales_count: Mapped[int] = mapped_column(Integer, default=0)

    vendor: Mapped[Vendor] = relationship()
    category: Mapped[Category | None] = relationship()
    brand: Mapped[Brand | None] = relationship()
    variants: Mapped[list[ProductVariant]] = relationship(
        back_populates="product", cascade="all, delete-orphan", order_by="ProductVariant.id"
    )
    images: Mapped[list[ProductImage]] = relationship(
        back_populates="product", cascade="all, delete-orphan", order_by="ProductImage.sort_order"
    )
    collections: Mapped[list[Collection]] = relationship(secondary="collection_product", back_populates="products")


class ProductVariant(Base, Stamped):
    __tablename__ = "product_variants"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    sku: Mapped[str | None] = mapped_column(String(100), unique=True)
    option_name: Mapped[str | None] = mapped_column(String(255))
    option_value: Mapped[str | None] = mapped_column(String(255))
    price: Mapped[float] = mapped_column(Money)
    sale_price: Mapped[float | None] = mapped_column(Money)
    stock_qty: Mapped[int] = mapped_column(Integer, default=0)
    weight: Mapped[float | None] = mapped_column(Money)
    meta: Mapped[dict | None] = mapped_column("metadata", JSON)
    product: Mapped[Product] = relationship(back_populates="variants")


class ProductVariantAttributeValue(Base, Stamped):
    __tablename__ = "product_variant_attribute_values"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_variant_id: Mapped[int] = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"))
    attribute_value_id: Mapped[int] = mapped_column(ForeignKey("attribute_values.id", ondelete="CASCADE"))
    __table_args__ = (UniqueConstraint("product_variant_id", "attribute_value_id"),)


class ProductImage(Base, Stamped):
    __tablename__ = "product_images"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    color_key: Mapped[str | None] = mapped_column(String(100))
    color_name: Mapped[str | None] = mapped_column(String(255))
    path: Mapped[str] = mapped_column(String(500))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    product: Mapped[Product] = relationship(back_populates="images")


class ProductImageFeature(Base, Stamped):
    __tablename__ = "product_image_features"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    image_path: Mapped[str] = mapped_column(String(500))
    dhash: Mapped[str] = mapped_column(String(16), index=True)
    color_hist: Mapped[list] = mapped_column(JSON)
    __table_args__ = (UniqueConstraint("product_id", "image_path"),)


class Collection(Base, Stamped):
    __tablename__ = "collections"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    image: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    products: Mapped[list[Product]] = relationship(secondary="collection_product", back_populates="collections")


class CollectionProduct(Base, Stamped):
    __tablename__ = "collection_product"
    id: Mapped[int] = mapped_column(primary_key=True)
    collection_id: Mapped[int] = mapped_column(ForeignKey("collections.id", ondelete="CASCADE"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    __table_args__ = (UniqueConstraint("collection_id", "product_id"),)


class SearchQuery(Base, Stamped):
    __tablename__ = "search_queries"
    id: Mapped[int] = mapped_column(primary_key=True)
    query: Mapped[str] = mapped_column(String(190), unique=True)
    hits: Mapped[int] = mapped_column(Integer, default=1)
    last_searched_at: Mapped[datetime | None] = mapped_column(DateTime)


class ProductQuestion(Base, Stamped):
    __tablename__ = "product_questions"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str | None] = mapped_column(Text)
    answered_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True)
    product: Mapped[Product] = relationship()
    user: Mapped[User] = relationship(foreign_keys=[user_id])


class ProductReview(Base, Stamped):
    __tablename__ = "product_reviews"
    FIT_LABELS = {
        "too_small": "ضيق جداً / Too Small",
        "perfect": "مناسب / Perfect",
        "too_large": "واسع جداً / Too Large",
    }
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    order_item_id: Mapped[int] = mapped_column(ForeignKey("order_items.id", ondelete="CASCADE"), unique=True)
    rating: Mapped[int] = mapped_column(Integer)
    body: Mapped[str | None] = mapped_column(Text)
    fit_feedback: Mapped[str | None] = mapped_column(String(20))
    image_path: Mapped[str | None] = mapped_column(String(500))
    video_path: Mapped[str | None] = mapped_column(String(500))
    image_paths: Mapped[list | None] = mapped_column(JSON)
    reward_syp: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="approved")
    user: Mapped[User] = relationship()
    product: Mapped[Product] = relationship()


class Wishlist(Base, Stamped):
    __tablename__ = "wishlists"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    list_id: Mapped[int | None] = mapped_column(ForeignKey("wishlist_lists.id", ondelete="CASCADE"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    product: Mapped[Product] = relationship()
    __table_args__ = (UniqueConstraint("list_id", "product_id"),)


class WishlistList(Base, Stamped):
    __tablename__ = "wishlist_lists"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    slug: Mapped[str | None] = mapped_column(String(80))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class StoreFollow(Base, Stamped):
    __tablename__ = "store_follows"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    vendor_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    vendor: Mapped[Vendor] = relationship()
    __table_args__ = (UniqueConstraint("user_id", "vendor_id"),)


# ───────────────────────────── commerce ─────────────────────────────
class Coupon(Base, Stamped):
    __tablename__ = "coupons"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str | None] = mapped_column(String(255))
    type: Mapped[str] = mapped_column(String(20), default="percent")
    value: Mapped[float] = mapped_column(Money)
    min_subtotal: Mapped[float | None] = mapped_column(Money)
    max_discount: Mapped[float | None] = mapped_column(Money)
    usage_limit: Mapped[int | None] = mapped_column(Integer)
    used_count: Mapped[int] = mapped_column(Integer, default=0)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class CouponRedemption(Base, Stamped):
    __tablename__ = "coupon_redemptions"
    id: Mapped[int] = mapped_column(primary_key=True)
    coupon_id: Mapped[int] = mapped_column(ForeignKey("coupons.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    discount_amount: Mapped[float] = mapped_column(Money, default=0)


class CartItem(Base, Stamped):
    __tablename__ = "cart_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    product_variant_id: Mapped[int | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    saved_for_later: Mapped[bool] = mapped_column(Boolean, default=False)
    price_snapshot: Mapped[float | None] = mapped_column(Money)
    product: Mapped[Product] = relationship()
    variant: Mapped[ProductVariant | None] = relationship()


class Order(Base, Stamped):
    __tablename__ = "orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    driver_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    vendor_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    source_type: Mapped[str] = mapped_column(String(20), default="local")  # local | external | mixed
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)
    subtotal: Mapped[float] = mapped_column(Money, default=0)
    shipping_cost: Mapped[float] = mapped_column(Money, default=0)
    tax_amount: Mapped[float] = mapped_column(Money, default=0)
    discount_amount: Mapped[float] = mapped_column(Money, default=0)
    wallet_amount: Mapped[float] = mapped_column(Float, default=0)
    points_used: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[float] = mapped_column(Money, default=0)
    shipping_address_id: Mapped[int] = mapped_column(ForeignKey("addresses.id"))
    billing_address_id: Mapped[int | None] = mapped_column(Integer)
    tracking_number: Mapped[str | None] = mapped_column(String(50))
    delivery_otp: Mapped[str | None] = mapped_column(String(10))
    delivery_otp_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    delivery_otp_attempts: Mapped[int] = mapped_column(Integer, default=0)
    signature_path: Mapped[str | None] = mapped_column(String(500))
    proof_photo_path: Mapped[str | None] = mapped_column(String(500))
    failure_reason: Mapped[str | None] = mapped_column(String(255))
    delivery_geo: Mapped[dict | None] = mapped_column(JSON)
    shipping_method: Mapped[str | None] = mapped_column(String(40))
    customer_notes: Mapped[str | None] = mapped_column(Text)
    is_gift: Mapped[bool] = mapped_column(Boolean, default=False)
    gift_wrapping: Mapped[bool] = mapped_column(Boolean, default=False)
    gift_message: Mapped[str | None] = mapped_column(Text)
    gift_recipient_name: Mapped[str | None] = mapped_column(String(255))
    gift_recipient_phone: Mapped[str | None] = mapped_column(String(50))
    gift_recipient_address: Mapped[str | None] = mapped_column(Text)
    coupon_id: Mapped[int | None] = mapped_column(ForeignKey("coupons.id", ondelete="SET NULL"))
    coupon_code: Mapped[str | None] = mapped_column(String(60))
    placed_at: Mapped[datetime | None] = mapped_column(DateTime)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime)
    out_for_delivery_at: Mapped[datetime | None] = mapped_column(DateTime)
    failed_at: Mapped[datetime | None] = mapped_column(DateTime)
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime)
    picked_up_at: Mapped[datetime | None] = mapped_column(DateTime)
    canceled_at: Mapped[datetime | None] = mapped_column(DateTime)
    cancellation_reason: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(foreign_keys=[user_id])
    driver: Mapped[User | None] = relationship(foreign_keys=[driver_id])
    vendor: Mapped[Vendor] = relationship()
    items: Mapped[list[OrderItem]] = relationship(back_populates="order", cascade="all, delete-orphan", order_by="OrderItem.id")
    payment: Mapped[Payment | None] = relationship(back_populates="order", uselist=False, cascade="all, delete-orphan")
    shipping_address: Mapped[Address] = relationship(foreign_keys=[shipping_address_id])
    delivery_events: Mapped[list[DeliveryEvent]] = relationship(
        back_populates="order", cascade="all, delete-orphan", order_by="DeliveryEvent.id"
    )
    purchase_requests: Mapped[list[PurchaseRequest]] = relationship(back_populates="order")


class OrderItem(Base, Stamped):
    __tablename__ = "order_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    source_type: Mapped[str] = mapped_column(String(20), default="local")
    platform_id: Mapped[int | None] = mapped_column(ForeignKey("external_platforms.id", ondelete="SET NULL"))
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"))
    product_variant_id: Mapped[int | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    product_name: Mapped[str | None] = mapped_column(String(500))
    external_url: Mapped[str | None] = mapped_column(String(2048))
    purchase_request_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("purchase_request_items.id", ondelete="SET NULL")
    )
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[float] = mapped_column(Money)
    line_total: Mapped[float] = mapped_column(Money)
    meta: Mapped[dict | None] = mapped_column("metadata", JSON)

    order: Mapped[Order] = relationship(back_populates="items")
    product: Mapped[Product | None] = relationship()
    variant: Mapped[ProductVariant | None] = relationship()
    platform: Mapped[ExternalPlatform | None] = relationship()
    review: Mapped[ProductReview | None] = relationship(uselist=False, primaryjoin="OrderItem.id==ProductReview.order_item_id", foreign_keys="ProductReview.order_item_id", viewonly=True)


class Payment(Base, Stamped):
    __tablename__ = "payments"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), unique=True)
    payment_method: Mapped[str] = mapped_column(String(50))
    transaction_id: Mapped[str | None] = mapped_column(String(255))
    amount: Mapped[float] = mapped_column(Money)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    meta: Mapped[dict | None] = mapped_column("metadata", JSON)
    receipt_path: Mapped[str | None] = mapped_column(String(500))
    receipt_uploaded_at: Mapped[datetime | None] = mapped_column(DateTime)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime)
    order: Mapped[Order] = relationship(back_populates="payment")


class DeliveryEvent(Base, Stamped):
    __tablename__ = "delivery_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(255))
    note: Mapped[str | None] = mapped_column(Text)
    meta: Mapped[dict | None] = mapped_column("meta", JSON)
    order: Mapped[Order] = relationship(back_populates="delivery_events")
    actor: Mapped[User | None] = relationship()


class StoreCreditTransaction(Base, Stamped):
    __tablename__ = "store_credit_transactions"
    TYPE_TOP_UP = "manual_top_up"
    TYPE_PAYMENT = "payment_debit"
    TYPE_REFUND = "refund"
    TYPE_ADJUSTMENT = "adjustment"
    TYPE_REVIEW_REWARD = "review_reward"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    amount_syp: Mapped[int] = mapped_column(Integer)
    type: Mapped[str] = mapped_column(String(40))
    related_type: Mapped[str | None] = mapped_column(String(80))
    related_id: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class ReturnExchangeRequest(Base, Stamped):
    __tablename__ = "return_exchange_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    order_item_id: Mapped[int] = mapped_column(ForeignKey("order_items.id", ondelete="CASCADE"))
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"))
    exchange_variant_id: Mapped[int | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    exchange_size_label: Mapped[str | None] = mapped_column(String(120))
    from_size_label: Mapped[str | None] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    track_status: Mapped[str] = mapped_column(String(40), default="requested")
    refund_status: Mapped[str | None] = mapped_column(String(40))
    refund_amount: Mapped[float | None] = mapped_column(Money)
    refund_method: Mapped[str | None] = mapped_column(String(60))
    refund_requested_at: Mapped[datetime | None] = mapped_column(DateTime)
    refund_approved_at: Mapped[datetime | None] = mapped_column(DateTime)
    refund_processing_at: Mapped[datetime | None] = mapped_column(DateTime)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime)
    reason: Mapped[str | None] = mapped_column(String(255))
    notes: Mapped[str | None] = mapped_column(Text)
    images: Mapped[list | None] = mapped_column(JSON)
    pickup_at: Mapped[datetime | None] = mapped_column(DateTime)
    pickup_address: Mapped[str | None] = mapped_column(Text)
    deadline_at: Mapped[datetime | None] = mapped_column(DateTime)
    admin_notes: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship()
    order: Mapped[Order] = relationship()
    order_item: Mapped[OrderItem] = relationship()
    product: Mapped[Product | None] = relationship()


class Notification(Base):
    """Customer in-app notifications (Laravel database notifications)."""
    __tablename__ = "notifications"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    type: Mapped[str] = mapped_column(String(255))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    data: Mapped[dict] = mapped_column(JSON)
    read_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AdminAlert(Base, Stamped):
    __tablename__ = "admin_alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(255))
    body: Mapped[str | None] = mapped_column(Text)
    speak_text: Mapped[str | None] = mapped_column(String(255))
    action_url: Mapped[str | None] = mapped_column(String(500))
    meta: Mapped[dict | None] = mapped_column("meta", JSON)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)


# ─────────────────────── external shopping ("buy from anywhere") ───────────────────────
class ExternalPlatform(Base, Stamped):
    __tablename__ = "external_platforms"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    logo: Mapped[str | None] = mapped_column(String(500))
    website: Mapped[str | None] = mapped_column(String(500))
    type: Mapped[str] = mapped_column(String(30), default="marketplace")
    status: Mapped[str] = mapped_column(String(20), default="active")
    currency: Mapped[str] = mapped_column(String(10), default="USD")
    country: Mapped[str | None] = mapped_column(String(10))
    commission_rate: Mapped[float] = mapped_column(Money, default=0)
    markup_rate: Mapped[float] = mapped_column(Money, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class ExternalProduct(Base, Stamped):
    __tablename__ = "external_products"
    id: Mapped[int] = mapped_column(primary_key=True)
    platform_id: Mapped[int] = mapped_column(ForeignKey("external_platforms.id", ondelete="CASCADE"))
    external_id: Mapped[str | None] = mapped_column(String(255))
    external_url: Mapped[str] = mapped_column(Text)
    name: Mapped[str | None] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    image: Mapped[str | None] = mapped_column(String(1000))
    original_price: Mapped[float | None] = mapped_column(Money)
    currency: Mapped[str | None] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(20), default="pending")
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime)


class ProcurementBatch(Base, Stamped):
    __tablename__ = "procurement_batches"
    STATUSES = ("open", "purchasing", "purchased", "shipped", "closed")
    STATUS_LABELS = {
        "open": "مفتوحة — تجمعي طلبات",
        "purchasing": "قيد الشراء",
        "purchased": "تم الشراء",
        "shipped": "بالشحن",
        "closed": "مغلقة",
    }
    id: Mapped[int] = mapped_column(primary_key=True)
    reference: Mapped[str] = mapped_column(String(40), unique=True)
    title: Mapped[str] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(30), default="open")
    total_aed: Mapped[float | None] = mapped_column(Money)
    external_order_ref: Mapped[str | None] = mapped_column(String(255))
    notes: Mapped[str | None] = mapped_column(Text)
    purchased_at: Mapped[datetime | None] = mapped_column(DateTime)
    purchase_requests: Mapped[list[PurchaseRequest]] = relationship(back_populates="procurement_batch")


class PurchaseRequest(Base, Stamped):
    __tablename__ = "purchase_requests"
    STATUS_LABELS = {
        "pending": "طلب جديد",
        "under_review": "تحت المراجعة",
        "quoted": "عرض سعر",
        "customer_approved": "تمت الموافقة",
        "paid": "مدفوع",
        "purchasing": "قيد الشراء",
        "purchased": "تم الشراء",
        "received": "وصل",
        "cancelled": "ملغي",
        "rejected": "مرفوض",
    }
    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    platform_id: Mapped[int | None] = mapped_column(ForeignKey("external_platforms.id", ondelete="SET NULL"))
    procurement_batch_id: Mapped[int | None] = mapped_column(ForeignKey("procurement_batches.id", ondelete="SET NULL"))
    url: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)
    customer_notes: Mapped[str | None] = mapped_column(Text)
    admin_notes: Mapped[str | None] = mapped_column(Text)
    estimated_price: Mapped[float | None] = mapped_column(Money)
    estimated_price_syp: Mapped[int | None] = mapped_column(Integer)
    final_price: Mapped[float | None] = mapped_column(Money)
    final_price_syp: Mapped[int | None] = mapped_column(Integer)
    exchange_rate: Mapped[float | None] = mapped_column(Float)
    quoted_at: Mapped[datetime | None] = mapped_column(DateTime)
    customer_approved_at: Mapped[datetime | None] = mapped_column(DateTime)

    customer: Mapped[User] = relationship()
    order: Mapped[Order | None] = relationship(back_populates="purchase_requests")
    platform: Mapped[ExternalPlatform | None] = relationship()
    procurement_batch: Mapped[ProcurementBatch | None] = relationship(back_populates="purchase_requests")
    items: Mapped[list[PurchaseRequestItem]] = relationship(
        back_populates="purchase_request", cascade="all, delete-orphan", order_by="PurchaseRequestItem.id"
    )
    payments: Mapped[list[PurchaseRequestPayment]] = relationship(
        back_populates="purchase_request", cascade="all, delete-orphan", order_by="PurchaseRequestPayment.id"
    )


class PurchaseRequestItem(Base, Stamped):
    __tablename__ = "purchase_request_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_request_id: Mapped[int] = mapped_column(ForeignKey("purchase_requests.id", ondelete="CASCADE"))
    external_product_id: Mapped[int | None] = mapped_column(ForeignKey("external_products.id", ondelete="SET NULL"))
    product_name: Mapped[str] = mapped_column(String(500))
    variant_data: Mapped[dict | None] = mapped_column(JSON)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    source_price: Mapped[float | None] = mapped_column(Money)
    service_fee: Mapped[float] = mapped_column(Money, default=0)
    shipping_fee: Mapped[float] = mapped_column(Money, default=0)
    final_price: Mapped[float | None] = mapped_column(Money)
    final_price_syp: Mapped[int | None] = mapped_column(Integer)
    purchase_request: Mapped[PurchaseRequest] = relationship(back_populates="items")


class PurchaseRequestPayment(Base, Stamped):
    __tablename__ = "purchase_request_payments"
    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_request_id: Mapped[int] = mapped_column(ForeignKey("purchase_requests.id", ondelete="CASCADE"))
    amount_syp: Mapped[int] = mapped_column(Integer)
    method: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20), default="submitted")
    receipt_path: Mapped[str | None] = mapped_column(String(500))
    customer_notes: Mapped[str | None] = mapped_column(Text)
    admin_notes: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime)
    confirmed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    purchase_request: Mapped[PurchaseRequest] = relationship(back_populates="payments")


class ExchangeRate(Base, Stamped):
    __tablename__ = "exchange_rates"
    id: Mapped[int] = mapped_column(primary_key=True)
    from_currency: Mapped[str] = mapped_column(String(3), default="AED")
    to_currency: Mapped[str] = mapped_column(String(3), default="SYP")
    rate: Mapped[float] = mapped_column(Money)
    product_fee_aed: Mapped[float] = mapped_column(Money, default=75)
    accessory_fee_aed: Mapped[float] = mapped_column(Money, default=50)
    is_current: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str | None] = mapped_column(Text)
    set_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


# ───────────────────────────── whatsapp ─────────────────────────────
class WhatsappGroup(Base, Stamped):
    __tablename__ = "whatsapp_groups"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    invite_link: Mapped[str | None] = mapped_column(String(500))
    whatsapp_chat_id: Mapped[str | None] = mapped_column(String(80))
    admin_phone: Mapped[str | None] = mapped_column(String(20))
    admin_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    message_template: Mapped[str | None] = mapped_column(Text)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class WhatsappBroadcastMessage(Base, Stamped):
    __tablename__ = "whatsapp_broadcast_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(255))
    category: Mapped[str] = mapped_column(String(40), default="general")
    body: Mapped[str] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sent_at: Mapped[datetime | None] = mapped_column(DateTime)
    send_count: Mapped[int] = mapped_column(Integer, default=0)


# ───────────────────────────── express (طلباتي) ─────────────────────────────
class ExpressCategory(Base, Stamped):
    __tablename__ = "express_categories"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    icon: Mapped[str | None] = mapped_column(String(255))
    image: Mapped[str | None] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class ExpressStore(Base, Stamped):
    __tablename__ = "express_stores"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    express_category_id: Mapped[int | None] = mapped_column(ForeignKey("express_categories.id", ondelete="SET NULL"))
    store_name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    cuisine: Mapped[str | None] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text)
    logo: Mapped[str | None] = mapped_column(String(500))
    banner: Mapped[str | None] = mapped_column(String(500))
    area: Mapped[str | None] = mapped_column(String(255))
    street_address: Mapped[str | None] = mapped_column(String(255))
    delivery_fee_syp: Mapped[int] = mapped_column(Integer, default=0)
    eta_min_minutes: Mapped[int] = mapped_column(Integer, default=20)
    eta_max_minutes: Mapped[int] = mapped_column(Integer, default=35)
    rating: Mapped[float] = mapped_column(Float, default=0)
    total_reviews: Mapped[int] = mapped_column(Integer, default=0)
    commission_rate: Mapped[float] = mapped_column(Money, default=15)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    is_open: Mapped[bool] = mapped_column(Boolean, default=True)
    category: Mapped[ExpressCategory | None] = relationship()

    @property
    def eta_label(self) -> str:
        return f"{self.eta_min_minutes}–{self.eta_max_minutes} د"


class ExpressMenuItem(Base, Stamped):
    __tablename__ = "express_menu_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    express_store_id: Mapped[int] = mapped_column(ForeignKey("express_stores.id", ondelete="CASCADE"), index=True)
    express_category_id: Mapped[int | None] = mapped_column(ForeignKey("express_categories.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(255))
    slug: Mapped[str] = mapped_column(String(255), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    unit_label: Mapped[str | None] = mapped_column(String(50))
    serving_note: Mapped[str | None] = mapped_column(String(500))
    ingredients: Mapped[str | None] = mapped_column(Text)
    image: Mapped[str | None] = mapped_column(String(500))
    price_syp: Mapped[int] = mapped_column(Integer)
    sale_price_syp: Mapped[int | None] = mapped_column(Integer)
    eta_min_minutes: Mapped[int | None] = mapped_column(Integer)
    is_offer: Mapped[bool] = mapped_column(Boolean, default=False)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    rating: Mapped[float] = mapped_column(Float, default=0)
    total_reviews: Mapped[int] = mapped_column(Integer, default=0)

    store: Mapped[ExpressStore] = relationship()
    category: Mapped[ExpressCategory | None] = relationship()
    variants: Mapped[list[ExpressMenuItemVariant]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="ExpressMenuItemVariant.sort_order"
    )
    extras: Mapped[list[ExpressMenuItemExtra]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="ExpressMenuItemExtra.sort_order"
    )

    @property
    def effective_price(self) -> int:
        if self.sale_price_syp and self.sale_price_syp > 0 and self.sale_price_syp < self.price_syp:
            return int(self.sale_price_syp)
        return int(self.price_syp)


class ExpressMenuItemVariant(Base, Stamped):
    __tablename__ = "express_menu_item_variants"
    id: Mapped[int] = mapped_column(primary_key=True)
    express_menu_item_id: Mapped[int] = mapped_column(ForeignKey("express_menu_items.id", ondelete="CASCADE"))
    label: Mapped[str] = mapped_column(String(255))
    unit_label: Mapped[str | None] = mapped_column(String(50))
    price_syp: Mapped[int] = mapped_column(Integer)
    sale_price_syp: Mapped[int | None] = mapped_column(Integer)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    item: Mapped[ExpressMenuItem] = relationship(back_populates="variants")

    @property
    def effective_price(self) -> int:
        if self.sale_price_syp and self.sale_price_syp > 0 and self.sale_price_syp < self.price_syp:
            return int(self.sale_price_syp)
        return int(self.price_syp)


class ExpressMenuItemExtra(Base, Stamped):
    __tablename__ = "express_menu_item_extras"
    id: Mapped[int] = mapped_column(primary_key=True)
    express_menu_item_id: Mapped[int] = mapped_column(ForeignKey("express_menu_items.id", ondelete="CASCADE"))
    group_name: Mapped[str] = mapped_column(String(255))
    label: Mapped[str] = mapped_column(String(255))
    price_delta_syp: Mapped[int] = mapped_column(Integer, default=0)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    item: Mapped[ExpressMenuItem] = relationship(back_populates="extras")


class ExpressReview(Base, Stamped):
    __tablename__ = "express_reviews"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    express_menu_item_id: Mapped[int] = mapped_column(ForeignKey("express_menu_items.id", ondelete="CASCADE"), index=True)
    express_store_id: Mapped[int | None] = mapped_column(ForeignKey("express_stores.id", ondelete="SET NULL"))
    rating: Mapped[int] = mapped_column(Integer)
    body: Mapped[str | None] = mapped_column(Text)
    image_path: Mapped[str | None] = mapped_column(String(500))
    reward_syp: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="approved")
    user: Mapped[User] = relationship()
    __table_args__ = (UniqueConstraint("user_id", "express_menu_item_id"),)


class ExpressQuestion(Base, Stamped):
    __tablename__ = "express_questions"
    id: Mapped[int] = mapped_column(primary_key=True)
    express_menu_item_id: Mapped[int] = mapped_column(ForeignKey("express_menu_items.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str | None] = mapped_column(Text)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True)
    user: Mapped[User] = relationship()
    item: Mapped[ExpressMenuItem] = relationship()


class ExpressStoreFollow(Base, Stamped):
    __tablename__ = "express_store_follows"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    express_store_id: Mapped[int] = mapped_column(ForeignKey("express_stores.id", ondelete="CASCADE"))
    __table_args__ = (UniqueConstraint("user_id", "express_store_id"),)


class ExpressFavorite(Base, Stamped):
    __tablename__ = "express_favorites"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    express_menu_item_id: Mapped[int] = mapped_column(ForeignKey("express_menu_items.id", ondelete="CASCADE"))
    item: Mapped[ExpressMenuItem] = relationship()
    __table_args__ = (UniqueConstraint("user_id", "express_menu_item_id"),)


class ExpressErrandRequest(Base, Stamped):
    __tablename__ = "express_errand_requests"
    STATUSES = ("pending", "accepted", "shopping", "delivered", "cancelled")
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    reference: Mapped[str] = mapped_column(String(32), unique=True)
    service_type: Mapped[str] = mapped_column(String(32), default="local_errand")
    category: Mapped[str] = mapped_column(String(32), default="grocery")
    items: Mapped[list] = mapped_column(JSON, default=list)
    store_preference: Mapped[str] = mapped_column(String(32), default="any")
    store_name: Mapped[str | None] = mapped_column(String(255))
    origin_governorate: Mapped[str | None] = mapped_column(String(80))
    origin_details: Mapped[str | None] = mapped_column(Text)
    destination_governorate: Mapped[str | None] = mapped_column(String(80))
    parcel_description: Mapped[str | None] = mapped_column(Text)
    parcel_size: Mapped[str | None] = mapped_column(String(24))
    delivery_address: Mapped[str] = mapped_column(Text)
    contact_phone: Mapped[str] = mapped_column(String(32))
    customer_note: Mapped[str | None] = mapped_column(Text)
    budget_syp: Mapped[int | None] = mapped_column(Integer)
    quote_total_syp: Mapped[int | None] = mapped_column(Integer)
    quote_breakdown: Mapped[dict | None] = mapped_column(JSON)
    shipping_carrier: Mapped[str | None] = mapped_column(String(32))
    quote_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime)
    urgency: Mapped[str] = mapped_column(String(16), default="normal")
    status: Mapped[str] = mapped_column(String(24), default="pending", index=True)
    user: Mapped[User | None] = relationship()


class ExpressOrder(Base, Stamped):
    """Food / grocery order placed through طلباتي (one order per express store)."""
    __tablename__ = "express_orders"
    STATUSES = ("pending", "preparing", "out_for_delivery", "delivered", "cancelled")
    id: Mapped[int] = mapped_column(primary_key=True)
    reference: Mapped[str] = mapped_column(String(32), unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    express_store_id: Mapped[int | None] = mapped_column(ForeignKey("express_stores.id", ondelete="SET NULL"), index=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", index=True)
    subtotal_syp: Mapped[int] = mapped_column(Integer, default=0)
    delivery_fee_syp: Mapped[int] = mapped_column(Integer, default=0)
    total_syp: Mapped[int] = mapped_column(Integer, default=0)
    payment_method: Mapped[str] = mapped_column(String(32), default="cash_on_delivery")
    delivery_address: Mapped[str] = mapped_column(Text)
    contact_phone: Mapped[str] = mapped_column(String(32))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    customer_note: Mapped[str | None] = mapped_column(Text)
    cancel_reason: Mapped[str | None] = mapped_column(Text)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime)
    user: Mapped[User] = relationship()
    store: Mapped[ExpressStore | None] = relationship()
    items: Mapped[list[ExpressOrderItem]] = relationship(back_populates="order", cascade="all, delete-orphan")


class ExpressOrderItem(Base, Stamped):
    __tablename__ = "express_order_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    express_order_id: Mapped[int] = mapped_column(ForeignKey("express_orders.id", ondelete="CASCADE"), index=True)
    express_menu_item_id: Mapped[int | None] = mapped_column(ForeignKey("express_menu_items.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(255))
    option_label: Mapped[str | None] = mapped_column(String(500))
    image: Mapped[str | None] = mapped_column(String(500))
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    unit_price_syp: Mapped[int] = mapped_column(Integer, default=0)
    order: Mapped[ExpressOrder] = relationship(back_populates="items")


# ───────────────────────────── platform ─────────────────────────────
class Setting(Base):
    """Key/value JSON store (replaces storage/settings/store.json and express pricing json)."""
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class MailOutbox(Base):
    """Every e-mail / OTP / WhatsApp message the platform 'sends' (visible in admin when no gateway is configured)."""
    __tablename__ = "mail_outbox"
    id: Mapped[int] = mapped_column(primary_key=True)
    channel: Mapped[str] = mapped_column(String(20), default="email")  # email | whatsapp | push
    to_address: Mapped[str] = mapped_column(String(255))
    subject: Mapped[str | None] = mapped_column(String(255))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="logged")  # logged | sent | failed
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
