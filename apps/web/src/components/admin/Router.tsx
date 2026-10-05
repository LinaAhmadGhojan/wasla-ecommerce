"use client";

import { Attributes, ExpressOrders, ExpressPricing, Errands, Outbox, Questions, Reviews, SettingsPage, Users } from "./Misc";
import { BatchDetail, Batches, Dashboard, ExchangeRate, OrderDetail, OrdersList, PurchaseRequestDetail, PurchaseRequests, Returns } from "./Sales";
import { ExpressItems, ProductEditor, Products, RESOURCES, ResourcePage } from "./Catalog";

export function AdminRouter({ slug }: { slug: string[] }) {
  const [a, b, c] = slug;
  if (!a) return <Dashboard />;
  switch (a) {
    case "orders": return !b ? <OrdersList /> : b === "local" ? <OrdersList local /> : <OrderDetail id={b} />;
    case "purchase-requests": return b ? <PurchaseRequestDetail id={b} /> : <PurchaseRequests />;
    case "procurement-batches": return b ? <BatchDetail id={b} /> : <Batches />;
    case "exchange-rate": return <ExchangeRate />;
    case "returns": return <Returns />;
    case "products": return b ? <ProductEditor id={b} /> : <Products />;
    case "attributes": return <Attributes />;
    case "reviews": return <Reviews />;
    case "questions": return <Questions />;
    case "users": return <Users />;
    case "errands": return <Errands />;
    case "outbox": return <Outbox />;
    case "settings": return <SettingsPage />;
    case "express":
      if (b === "orders") return <ExpressOrders />;
      if (b === "pricing") return <ExpressPricing />;
      if (b === "items") return <ExpressItems />;
      return RESOURCES[`express/${b}`] ? <ResourcePage name={`express/${b}`} /> : <NotFound />;
    default:
      return RESOURCES[a] && !c ? <ResourcePage name={a} /> : <NotFound />;
  }
}

const NotFound = () => <div className="card card-pad text-center"><div className="text-5xl">🧭</div><p className="mt-2 font-extrabold">الصفحة غير موجودة</p></div>;
