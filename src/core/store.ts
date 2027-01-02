/** Keeps everything in IndexedDB. Each Jellyfin server has its own, and the login is apart. */

const answer = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });

const finished = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("error", () => reject(transaction.error));
    transaction.addEventListener("abort", () => reject(transaction.error));
  });

export interface Store<Name extends string> {
  get<T>(name: Name, key: string): Promise<T | undefined>;
  all<T>(name: Name): Promise<ReadonlyMap<string, T>>;
  put(name: Name, entries: Iterable<readonly [string, unknown]>): Promise<void>;
  remove(name: Name, keys: Iterable<string>): Promise<void>;
}

export async function openStore<Name extends string>(
  database: string,
  names: readonly Name[],
): Promise<Store<Name>> {
  const request = indexedDB.open(database, 1);
  request.addEventListener("upgradeneeded", () => {
    for (const name of names) request.result.createObjectStore(name);
  });
  const db = await answer(request);
  const change = async (name: Name, work: (store: IDBObjectStore) => void): Promise<void> => {
    const transaction = db.transaction(name, "readwrite");
    work(transaction.objectStore(name));
    await finished(transaction);
  };
  return {
    get: (name, key) => answer(db.transaction(name).objectStore(name).get(key)),
    all: async <T>(name: Name) => {
      const store = db.transaction(name).objectStore(name);
      const [keys, values] = await Promise.all([
        answer(store.getAllKeys()),
        answer(store.getAll()) as Promise<T[]>,
      ]);
      return new Map(keys.map((key, n) => [String(key), values[n] as T]));
    },
    put: (name, entries) =>
      change(name, (store) => {
        for (const [key, value] of entries) store.put(value, key);
      }),
    remove: (name, keys) =>
      change(name, (store) => {
        for (const key of keys) store.delete(key);
      }),
  };
}
