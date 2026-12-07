"use client";
import { createContext, useContext } from "react";
import type { TripData } from "./trip.ts";

export type TripCtxValue = { data: TripData; reload: () => Promise<void> };
export const TripCtx = createContext<TripCtxValue | null>(null);

export function useTripCtx(): TripCtxValue {
  const c = useContext(TripCtx);
  if (!c) throw new Error("useTripCtx used outside a trip page");
  return c;
}
