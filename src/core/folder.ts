/** A folder where the app may write by itself, in browsers that can do that. */

type Mode = { readonly mode: "readwrite" };
export interface Folder extends FileSystemDirectoryHandle {
  queryPermission(mode: Mode): Promise<PermissionState>;
  requestPermission(mode: Mode): Promise<PermissionState>;
}
declare global {
  interface Window {
    showDirectoryPicker?(options: {
      readonly id: string;
      readonly mode: "readwrite";
      readonly startIn: "documents";
    }): Promise<Folder>;
  }
}
const WRITE: Mode = { mode: "readwrite" };
const isNamed = (error: unknown, name: string): boolean =>
  error instanceof DOMException && error.name === name;

export const canUseFolders = (): boolean => typeof window.showDirectoryPicker === "function";
/** Only after a click. Nothing when the listener changed their mind. */
export async function chooseFolder(): Promise<Folder | undefined> {
  try {
    return await window.showDirectoryPicker?.({
      id: "finsong",
      mode: "readwrite",
      startIn: "documents",
    });
  } catch (error) {
    if (isNamed(error, "AbortError")) return undefined;
    throw error;
  }
}
export const mayWrite = async (folder: Folder): Promise<boolean> =>
  (await folder.queryPermission(WRITE)) === "granted";
/** Only after a click. */
export const askToWrite = async (folder: Folder): Promise<boolean> =>
  (await folder.requestPermission(WRITE)) === "granted";

export async function readFrom(folder: Folder, name: string): Promise<File | undefined> {
  try {
    return await (await folder.getFileHandle(name)).getFile();
  } catch (error) {
    if (isNamed(error, "NotFoundError")) return undefined;
    throw error;
  }
}
/** The old file stays as it is until the new one is complete. */
export async function writeTo(folder: Folder, name: string, content: Blob): Promise<File> {
  const handle = await folder.getFileHandle(name, { create: true });
  const writer = await handle.createWritable();
  try {
    await writer.write(content);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
  return handle.getFile();
}
