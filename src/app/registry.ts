import type { Subpage } from "../core/subpage";
import { appDevices } from "../pages/app-devices";
import { automations } from "../pages/automations";
import { distribution } from "../pages/distribution";
import { entityManager } from "../pages/entity-manager";
import { environment } from "../pages/environment";
import { settings } from "../pages/settings";
import { systemHealth } from "../pages/system-health";

function register<T>(page: Subpage<T>): Subpage<unknown> {
  // The shell passes the output of this page's validate only to its own Component.
  return page as Subpage<unknown>;
}

export const subpages: readonly Subpage<unknown>[] = [
  register(environment),
  register(appDevices),
  register(automations),
  register(systemHealth),
  register(entityManager),
  register(distribution),
  register(settings),
];
