/** Whether the browser lets this page reach devices at home. Chrome and Edge ask once per website. */

/** The name that the setting has in the browser, and if it is surely what is in the way. */
export interface Blocked {
  readonly setting: string;
  readonly sure: boolean;
}

const isThisDevice = (host: string): boolean =>
  /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(host);
const isAtHome = (host: string): boolean =>
  /^(10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|169\.254(\.\d+){2}|\[f[cde].*\])$/.test(
    host,
  );

/** After a request to `address` failed: what the listener has to allow, or nothing. */
export async function blockedBy(
  address: string,
  page = location.hostname,
): Promise<Blocked | undefined> {
  // A page from the same network does not have to ask.
  if (isThisDevice(page) || isAtHome(page)) return undefined;
  const { hostname } = new URL(address);
  const here = isThisDevice(hostname);
  const names = [
    here ? ["loopback-network", "Apps on device"] : ["local-network", "Local network"],
    // Before Chrome 145 it was one setting for both.
    ["local-network-access", "Local network access"],
  ] as const;
  for (const [name, setting] of names) {
    try {
      const { state } = await navigator.permissions.query({ name: name as PermissionName });
      if (state === "granted") return undefined;
      // With a name instead of numbers, it is not known if that is at home.
      return { setting, sure: state === "denied" && (here || isAtHome(hostname)) };
    } catch {
      // This browser does not know the name, and maybe the older one.
    }
  }
  return undefined;
}
