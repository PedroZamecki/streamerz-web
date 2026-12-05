import { handleDesktopBackups } from "./desktop-backups.mjs";
import { handleDesktopPacks } from "./desktop-packs.mjs";

export async function handleDesktopDomain(context) {
  return (await handleDesktopBackups(context)) ?? (await handleDesktopPacks(context));
}
