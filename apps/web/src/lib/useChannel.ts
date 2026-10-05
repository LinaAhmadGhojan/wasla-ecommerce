"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getLastChannel } from "./local";

const NEUTRAL = ["/cart", "/checkout", "/profile", "/addresses", "/favorites", "/my-requests", "/orders", "/login", "/register", "/order-confirmation", "/forgot-password", "/reset-password"];

/** store vs express — explicit for catalogue routes, sticky (last visited) for neutral pages like the cart. */
export function useChannel(): "store" | "express" {
  const path = usePathname() || "/";
  const [last, setLast] = useState<"store" | "express">("store");
  useEffect(() => setLast(getLastChannel()), [path]);
  if (path.startsWith("/express")) return "express";
  if (NEUTRAL.some((p) => path.startsWith(p))) return last;
  return "store";
}
