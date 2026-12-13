import { handleDesktopSetup } from "./desktop-setup.mjs";
import { handleDesktopBackups } from "./desktop-backups.mjs";
import { handleDesktopPacks } from "./desktop-packs.mjs";

export async function handleDesktopDomain(context) {
  return (await handleDesktopSetup(context)) ?? (await handleDesktopBackups(context)) ?? (await handleDesktopPacks(context));
}
