/** Whether nothing came back at all, which says nothing about the song that was asked for. */
export const isOffline = (error: unknown): boolean =>
  error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
