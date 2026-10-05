"""CurrencyService — procurement in AED, customer price = (AED × rate) + Wasla fee (SYP)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..config import settings
from ..models import ExchangeRate


def current_rate_row(db: Session) -> ExchangeRate | None:
    return db.scalar(
        select(ExchangeRate)
        .where(ExchangeRate.from_currency == "AED", ExchangeRate.to_currency == "SYP", ExchangeRate.is_current.is_(True))
        .order_by(ExchangeRate.id.desc())
    )


class CurrencyService:
    def __init__(self, db: Session):
        self.db = db
        self._row = current_rate_row(db)

    @property
    def rate(self) -> float:
        return float(self._row.rate) if self._row else settings.default_aed_to_syp

    @property
    def product_fee_aed(self) -> float:
        return float(self._row.product_fee_aed) if self._row else config.DEFAULT_PRODUCT_FEE_AED

    @property
    def accessory_fee_aed(self) -> float:
        return float(self._row.accessory_fee_aed) if self._row else config.DEFAULT_ACCESSORY_FEE_AED

    def fee_for(self, kind: str = "product") -> float:
        return self.accessory_fee_aed if kind == "accessory" else self.product_fee_aed

    def aed_to_syp(self, aed: float, rate: float | None = None) -> int:
        return int(round(float(aed) * (rate or self.rate)))

    def customer_syp(self, aed: float, kind: str = "product", rate: float | None = None) -> int:
        """Example: 20 AED × 38 + 75 = 835 ل.س"""
        return self.aed_to_syp(aed, rate) + int(round(self.fee_for(kind)))

    @staticmethod
    def format_syp(amount: float) -> str:
        return f"{int(round(amount)):,} ل.س"

    def snapshot(self) -> dict:
        return {
            "aed_to_syp": self.rate,
            "product_fee_aed": self.product_fee_aed,
            "accessory_fee_aed": self.accessory_fee_aed,
        }


def set_current_rate(db: Session, rate: float, notes: str | None, product_fee: float | None,
                     accessory_fee: float | None, user_id: int | None) -> ExchangeRate:
    previous = current_rate_row(db)
    db.query(ExchangeRate).filter(
        ExchangeRate.from_currency == "AED", ExchangeRate.to_currency == "SYP", ExchangeRate.is_current.is_(True)
    ).update({"is_current": False})
    row = ExchangeRate(
        from_currency="AED", to_currency="SYP", rate=rate,
        product_fee_aed=product_fee if product_fee is not None else (previous.product_fee_aed if previous else config.DEFAULT_PRODUCT_FEE_AED),
        accessory_fee_aed=accessory_fee if accessory_fee is not None else (previous.accessory_fee_aed if previous else config.DEFAULT_ACCESSORY_FEE_AED),
        is_current=True, notes=notes, set_by=user_id,
    )
    db.add(row)
    db.commit()
    return row
