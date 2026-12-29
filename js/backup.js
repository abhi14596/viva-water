import { daysBetween, isDate } from "./dates.js";
import { AppError, parseCustomer } from "./water.js";

const APP = "viva-water";
const VERSION = 1;
const REMIND_AFTER_DAYS = 7;

export const writeBackup = (customers, savedOn) =>
  JSON.stringify({ app: APP, version: VERSION, savedOn, customers }, null, 1);

export function readBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new AppError("This file is not a backup from this app.", { cause: error });
  }
  if (data?.app !== APP || !Array.isArray(data.customers) || !isDate(data.savedOn)) {
    throw new AppError("This file is not a backup from this app.");
  }
  if (data.version !== VERSION) throw new AppError("This backup is from a different app version.");
  try {
    const customers = data.customers.map(parseCustomer);
    if (new Set(customers.map((c) => c.id)).size !== customers.length) throw new AppError("Repeated customer.");
    return { customers, savedOn: data.savedOn };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    throw new AppError(`This backup is damaged: ${error.message}`, { cause: error });
  }
}

export const needsBackup = (customers, lastBackup, today) =>
  customers.length > 0 && (!lastBackup || daysBetween(lastBackup, today) >= REMIND_AFTER_DAYS);
