/** Keeps the login, the index and the judgments in IndexedDB, so that a reload loses nothing. */

const STORES = ["state", "songs", "judged"] as const;
type Store = (typeof STORES)[number];

const answer = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });

let opened: Promise<IDBDatabase> | undefined;
const open = (): Promise<IDBDatabase> => {
  const request = indexedDB.open("finsong-trial", 1);
  request.addEventListener("upgradeneeded", () => {
    for (const name of STORES) request.result.createObjectStore(name);
  });
  return answer(request);
};
const store = async (name: Store, mode: IDBTransactionMode): Promise<IDBObjectStore> =>
  (await (opened ??= open())).transaction(name, mode).objectStore(name);

export const put = async (name: Store, key: string, value: unknown): Promise<void> => {
  await answer((await store(name, "readwrite")).put(value, key));
};
export const get = async <T>(name: Store, key: string): Promise<T | undefined> =>
  answer((await store(name, "readonly")).get(key)) as Promise<T | undefined>;
export const all = async <T>(name: Store): Promise<readonly T[]> =>
  answer((await store(name, "readonly")).getAll()) as Promise<readonly T[]>;
export const clear = async (name: Store): Promise<void> => {
  await answer((await store(name, "readwrite")).clear());
};
