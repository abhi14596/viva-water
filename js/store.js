// All data lives in this browser's localStorage, under one key.
import { parseCustomer } from "./water.js";

export const STORE_KEY = "viva-water:v1";

/** @returns {{customers: import("./water.js").Customer[], lastBackup: string | null}} */
export function loadState() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw === null) return { customers: [], lastBackup: null };
  const data = JSON.parse(raw);
  return { customers: data.customers.map(parseCustomer), lastBackup: data.lastBackup ?? null };
}

export const rawState = () => localStorage.getItem(STORE_KEY) ?? "";

export const saveState = (state) => localStorage.setItem(STORE_KEY, JSON.stringify(state));
