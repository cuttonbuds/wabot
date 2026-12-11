"use client";

import { createContext, useContext } from "react";

/** The signed-in tenant's business name, provided by the (user) layout. */
const BusinessNameContext = createContext<string>("");

export const BusinessNameProvider = BusinessNameContext.Provider;

/** The tenant's business name, or "" outside the tenant layout. */
export function useBusinessName(): string {
  return useContext(BusinessNameContext);
}
