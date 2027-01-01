/** Made-up songs, and covers that are drawn for them. */

// Name, artist, album, year, words that describe it, cover, its colors (ground, two shapes, accent).
const ROWS = [
  [
    "Harbor Lights",
    "Marlow Tide",
    "Low Water",
    2016,
    "calm piano evening",
    "moon",
    "#16324a #2c6e8f #f2d8a0 #9ad4f0",
  ],
  [
    "Paper Boats",
    "Ines Vardal",
    "Small Rooms",
    2019,
    "calm piano soft",
    "waves",
    "#f0e2cc #d9714e #2b4a5e #f5b193",
  ],
  [
    "Slow Orbit",
    "Ostrava Nine",
    "Night Shift",
    2021,
    "calm synth evening",
    "rings",
    "#1d1838 #5a4fa8 #f08fa6 #c0b6ff",
  ],
  [
    "Kettle and Rain",
    "Ines Vardal",
    "Small Rooms",
    2019,
    "calm piano acoustic",
    "petals",
    "#dfe6d5 #4f7d5c #e8a94b #a8d8ae",
  ],
  [
    "First Snow, Platform 4",
    "Halden Quartet",
    "Departures",
    2008,
    "calm piano strings",
    "hills",
    "#c9dbe8 #5b86a6 #f7f4ec #a9d0ee",
  ],
  [
    "Velvet Static",
    "Ostrava Nine",
    "Night Shift",
    2021,
    "synth dance night",
    "stripes",
    "#2a0f2e #d43d7a #f6a13c #ff9cc4",
  ],
  [
    "Neon Laundry",
    "Coin Laundry Club",
    "Spin Cycle",
    2023,
    "dance synth happy",
    "blocks",
    "#0f2f3a #19b8a6 #f4d54a #6fe3d3",
  ],
  [
    "Hands Up, Gloria",
    "Coin Laundry Club",
    "Spin Cycle",
    2023,
    "dance happy funk",
    "sun",
    "#f5c33b #e2482d #3a1c4a #ffd977",
  ],
  [
    "Basement Sunrise",
    "DJ Tamsin Roe",
    "Strobe Garden",
    2020,
    "dance night synth",
    "sun",
    "#1a1130 #ff5d5d #ffb35c #ffa08f",
  ],
  [
    "Copper Wire",
    "The Low Ferrets",
    "Amp Hill",
    1994,
    "rock guitar loud",
    "stripes",
    "#23201d #c9622b #ead7b0 #f2a677",
  ],
  [
    "Gravel Saint",
    "The Low Ferrets",
    "Amp Hill",
    1994,
    "rock guitar loud",
    "hills",
    "#35150f #b3361f #f0b25a #ff9f80",
  ],
  [
    "Nineteen Engines",
    "Skarn",
    "Iron Weather",
    1998,
    "rock loud metal",
    "blocks",
    "#15181c #69727d #d23b32 #ff9a92",
  ],
  [
    "Wolves at the Substation",
    "Skarn",
    "Iron Weather",
    1998,
    "metal loud guitar",
    "jelly",
    "#0e1a16 #3d8a6a #e5f0b5 #98e0bd",
  ],
  [
    "Blue Door Blues",
    "Otis Farrow",
    "Third Street",
    1971,
    "blues guitar evening",
    "rings",
    "#0e2240 #2f63b5 #f3c46b #9dc0ff",
  ],
  [
    "Third Street Shuffle",
    "Otis Farrow",
    "Third Street",
    1971,
    "blues funk happy",
    "petals",
    "#3b1b12 #d8873a #f4e3bd #f8c48a",
  ],
  [
    "Midnight Oyster",
    "Lena Quill Trio",
    "Brass and Salt",
    1962,
    "jazz evening calm",
    "moon",
    "#1b1f3a #c75b6d #f6e0b8 #ffb0bb",
  ],
  [
    "Salt on the Snare",
    "Lena Quill Trio",
    "Brass and Salt",
    1962,
    "jazz happy",
    "blocks",
    "#efe3cf #d1492e #26495c #f7a892",
  ],
  [
    "Tin Roof Serenade",
    "June Abernathy",
    "County Line",
    1987,
    "country acoustic happy old",
    "hills",
    "#f4d9a6 #b5651d #4d7358 #f0c084",
  ],
  [
    "Long Way to Ardell",
    "June Abernathy",
    "County Line",
    1987,
    "country acoustic soft old",
    "sun",
    "#8fb7c9 #f4ecd8 #a8502f #bfe2f0",
  ],
  [
    "Moss Hymn",
    "Saint Alder Choir",
    "Evensong",
    2003,
    "choir calm strings",
    "petals",
    "#12261f #6fa37e #e9e2c0 #b4e0bd",
  ],
  [
    "The Glass Parade",
    "Halden Quartet",
    "Departures",
    2008,
    "strings epic",
    "rings",
    "#2d0f1c #a3344f #f2cf9e #ffa9b9",
  ],
  [
    "Jellyfish Weather",
    "Marlow Tide",
    "Low Water",
    2016,
    "synth calm soft",
    "jelly",
    "#0c2238 #3fa7c4 #f4a6c0 #a6e2f2",
  ],
  [
    "Pocket Full of Brass",
    "Big Tuesday",
    "Borrowed Shoes",
    1976,
    "funk happy dance",
    "waves",
    "#4a1942 #ef8a2b #f9e0a2 #ffc27d",
  ],
  [
    "Borrowed Shoes",
    "Big Tuesday",
    "Borrowed Shoes",
    1976,
    "funk soul happy",
    "blocks",
    "#f2b632 #7a2e1f #1f4e4a #ffd987",
  ],
];

/** Each cover is a few large shapes on a square of 400. */
const COVERS = {
  moon: (a, b) =>
    `<circle cx="250" cy="150" r="92" fill="${b}"/><circle cx="286" cy="128" r="80" fill="${a}" opacity=".55"/><path d="M0 262h400v138H0z" fill="${a}"/><path d="M196 284h110M160 314h180M206 344h90M180 374h140" stroke="${b}" stroke-width="9" stroke-linecap="round"/>`,
  waves: (a, b) =>
    [0, 1, 2, 3]
      .map((n) => {
        const y = 150 + n * 66;
        return `<path d="M-20 ${y}q55-62 110 0t110 0 110 0 110 0V420H-20z" fill="${n % 2 ? b : a}" opacity="${1 - n * 0.08}"/>`;
      })
      .join("") + `<circle cx="96" cy="76" r="38" fill="${b}"/>`,
  rings: (a, b) =>
    [190, 150, 110, 70]
      .map((r, n) => `<circle cx="200" cy="226" r="${r}" fill="${n % 2 ? b : a}"/>`)
      .join("") + `<circle cx="200" cy="226" r="26" fill="${a}"/>`,
  petals: (a, b) =>
    [0, 45, 90, 135, 180, 225, 270, 315]
      .map(
        (turn, n) =>
          `<ellipse cx="200" cy="106" rx="46" ry="92" fill="${n % 2 ? b : a}" transform="rotate(${turn} 200 200)"/>`,
      )
      .join("") + `<circle cx="200" cy="200" r="34" fill="${b}"/>`,
  hills: (a, b) =>
    `<circle cx="292" cy="112" r="54" fill="${b}"/><path d="M0 300L130 118l92 132 62-74 116 130v94H0z" fill="${a}"/><path d="M130 118l44 63-26 22-20-20-28 22-16-24zM284 176l30 34-30 12-22-20z" fill="${b}"/><path d="M0 330q110-54 210-8t190-14v92H0z" fill="${a}" style="filter:brightness(.72)"/>`,
  stripes: (a, b) =>
    [0, 1, 2, 3, 4, 5]
      .map(
        (n) =>
          `<path d="M${n * 68} 400V${300 - ((n * 97) % 220)}h46V400z" fill="${n % 2 ? b : a}"/>`,
      )
      .join("") + `<path d="M0 54h400" stroke="${b}" stroke-width="10"/>`,
  blocks: (a, b) =>
    `<path d="M0 0h200a200 200 0 0 1-200 200zM200 200h200v200A200 200 0 0 1 200 200z" fill="${a}"/><path d="M400 0v200H200A200 200 0 0 1 400 0zM0 400V200h200a200 200 0 0 1-200 200z" fill="${b}"/>`,
  sun: (a, b) =>
    `<circle cx="200" cy="214" r="132" fill="${a}"/><path d="M0 236h400v22H0zM0 282h400v26H0zM0 334h400v66H0z" fill="${b}"/>`,
  jelly: (a, b) =>
    `<path d="M92 196a108 112 0 0 1 216 0q-27 26-54 0-27 26-54 0-27 26-54 0-27 26-54 0z" fill="${a}"/><path d="M128 160a74 70 0 0 1 66-58" stroke="${b}" stroke-width="12" stroke-linecap="round" fill="none"/>` +
    [128, 176, 224, 272]
      .map(
        (x, n) =>
          `<path d="M${x} 218q-26 40 0 78t${n % 2 ? -8 : 8} 84" stroke="${n % 2 ? a : b}" stroke-width="11" stroke-linecap="round" fill="none"/>`,
      )
      .join(""),
};

const draw = (cover, [ground, a, b]) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><path d="M0 0h400v400H0z" fill="${ground}"/>${COVERS[cover](a, b)}</svg>`,
  )}`;

export const SONGS = ROWS.map(([name, artist, album, year, words, cover, colors], id) => {
  const palette = colors.split(" ");
  return {
    id,
    name,
    artist,
    album,
    year,
    words: words.split(" "),
    cover: draw(cover, palette),
    accent: palette[3],
    seconds: 168 + ((id * 47) % 130),
  };
});

const song = (name) => SONGS.find((one) => one.name === name);

/** The stations that are there when the draft opens. */
export const STATIONS = [
  {
    id: 1,
    name: "Calm piano, rainy evening",
    from: "theme",
    words: ["calm", "piano", "evening"],
    likes: 34,
    face: song("Harbor Lights"),
  },
  {
    id: 2,
    name: "Like Copper Wire",
    from: "song",
    words: ["rock", "guitar", "loud"],
    likes: 21,
    face: song("Copper Wire"),
  },
  {
    id: 3,
    name: "Kitchen dance party",
    from: "theme",
    words: ["dance", "funk", "happy"],
    likes: 48,
    face: song("Hands Up, Gloria"),
  },
  {
    id: 4,
    name: "Old jazz and blues",
    from: "theme",
    words: ["jazz", "blues"],
    likes: 12,
    face: song("Blue Door Blues"),
  },
  {
    id: 5,
    name: "Like Jellyfish Weather",
    from: "song",
    words: ["synth", "calm", "soft"],
    likes: 9,
    face: song("Jellyfish Weather"),
  },
];

export const IDEAS = [
  "Loud guitars",
  "Happy funk",
  "Synths at night",
  "Soft strings",
  "Old country",
];

const artist = (name, about, like, cover, colors) => ({
  name,
  about,
  like,
  cover: draw(cover, colors.split(" ")),
});
export const ARTISTS = [
  artist(
    "Nora Fennimore",
    "Quiet piano, close to the microphone",
    "Ines Vardal and Marlow Tide",
    "waves",
    "#1c2f2b #7fb8a4 #f1e6c8",
  ),
  artist(
    "The Tollbooth Kings",
    "Loud guitars from a small town",
    "The Low Ferrets",
    "stripes",
    "#2a1512 #d9532c #f3cf8a",
  ),
  artist(
    "Mirador Disco",
    "Bass lines and hand claps",
    "Big Tuesday and Coin Laundry Club",
    "sun",
    "#3a1446 #ff7a59 #ffd36b",
  ),
  artist(
    "Elias Thorne Sextet",
    "Late-night jazz with a muted trumpet",
    "Lena Quill Trio",
    "rings",
    "#101c33 #3c6fa8 #f0bf73",
  ),
];
