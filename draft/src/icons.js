/** Icons as lines, which get their size and color from Cuttle. */
const PATHS = {
  listen: "M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4",
  artists:
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M19 7v6M16 10h6",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  play: "!M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z",
  pause: "!M7 4h3.5v16H7zM13.5 4H17v16h-3.5z",
  skip: "M5 5l10 7-10 7zM19 5v14",
  again: "M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5",
  up: "M7 11v9H4v-9zM7 11l4-8a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7",
  down: "M17 13V4h3v9zM17 13l-4 8a2.5 2.5 0 0 1-2.5-2.5V15H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 4H17",
  close: "M6 9l6 6 6-6",
  more: "M12 5.5v.01M12 12v.01M12 18.5v.01",
  next: "M4 6h16M4 12h10M4 18h10M18 12v7M15 16l3 3 3-3",
  remove: "M6 6l12 12M18 6L6 18",
  add: "M12 5v14M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5",
  spark: "M12 3l2 6.5 6.5 2.5-6.5 2.5L12 21l-2-6.5L3.5 12 10 9.5z",
};

export const icon = (name, slot) => {
  const filled = PATHS[name].startsWith("!");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const look = filled
    ? { fill: "currentColor", stroke: "none" }
    : {
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      };
  const all = { viewBox: "0 0 24 24", "aria-hidden": "true", ...look, ...(slot && { slot }) };
  for (const [key, value] of Object.entries(all)) svg.setAttribute(key, value);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", PATHS[name].replace("!", ""));
  svg.append(path);
  return svg;
};
