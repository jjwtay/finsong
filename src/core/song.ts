/** What the whole app knows about a song. */
export interface Song {
  readonly id: string;
  readonly name: string;
  readonly artist: string;
  readonly album: string;
  readonly genres: readonly string[];
  readonly year?: number;
  readonly seconds: number;
  /** Where its picture is: the id of the album or song, and the version of the picture. */
  readonly cover?: { readonly item: string; readonly tag: string };
}
