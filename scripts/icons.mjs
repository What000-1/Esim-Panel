// Small local stroke icons. Keep the existing class names for dynamic buttons.
const paths = {
  "arrow-down-a-z": "M6 4v16m-4-4 4 4 4-4m2-6 3-7h1l3 7m-6-2h5m-6 6h7l-7 7h7",
  "arrow-right": "M4 12h16m-7-7 7 7-7 7",
  bell: "M5 10a7 7 0 0 1 14 0c0 3 1 5 2 6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1q2-2 2-6m4 10q3 3 6 0",
  "bell-slash": "M3 3l18 18M6 7q-1 2-1 4t-2 6h14m-7 3q2 2 4 0M10 4q8-2 9 6l1 4",
  "box-archive": "M3 4h18v4H3zM5 8v12h14V8m-9 5h4",
  calendar:
    "M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3M8 3v4m8-4v4M3 10h18m-14 4h2m4 0h3m-9 3h2",
  check: "M4 12.5 9.5 18 20 6",
  "chevron-down": "M5 9l7 7 7-7",
  "circle-check":
    "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM7.5 12l3 3 6-6",
  "circle-exclamation":
    "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 7v6m0 3v.4",
  "circle-plus":
    "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 8v8m-4-4h8",
  clock: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6.5V12l4 2.5",
  "clock-rotate-left": "M3 5v5h5m-5 0a9 9 0 1 1 1 7M12 7v5l3 2",
  cloud:
    "M7 18.5h11a4.5 4.5 0 0 0 0-9 6.5 6.5 0 0 0-12.5.8A4.2 4.2 0 0 0 7 18.5Z",
  "cloud-arrow-up":
    "M6 18a4 4 0 0 1 0-8 6.3 6.3 0 0 1 12-1 4.5 4.5 0 0 1 0 9M12 21V11m-4 4 4-4 4 4",
  coins:
    "M16 9a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM9 19a7 7 0 0 0 10-10M9 6v6m-2-4h4m-4 2h4",
  "comment-dots":
    "M8 4h8a6 6 0 0 1 6 6v2a6 6 0 0 1-6 6h-6l-5 3v-4q-3-2-3-5v-2a6 6 0 0 1 6-6ZM8 11h.2m3.7 0h.2m3.7 0h.2",
  copy: "M10 8h8q3 0 3 3v7q0 3-3 3h-8q-3 0-3-3v-7q0-3 3-3ZM3 15V6q0-3 3-3h9",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  "file-export": "M12 16V3m-5 5 5-5 5 5M4 13v6q0 2 2 2h12q2 0 2-2v-6",
  globe:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z",
  "hourglass-half":
    "M5 3h14M5 21h14M6 3c0 7 4 7 6 9-2 2-6 2-6 9m12-18c0 7-4 7-6 9 2 2 6 2 6 9",
  infinity:
    "M12 12c-3-4-4-5-6-5a5 5 0 0 0 0 10c4 0 8-10 12-10a5 5 0 0 1 0 10c-2 0-3-1-6-5",
  "list-check": "M3 6l2 2 3-4m-5 8 2 2 3-4m-5 8 2 2 3-4M12 6h9m-9 6h9m-9 6h9",
  lock: "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM7 10V7a5 5 0 1 1 10 0v3m-5 4v3",
  "magnifying-glass":
    "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5",
  moon: "M20.9 14.3A9.2 9.2 0 0 1 9.7 3.1a9.1 9.1 0 1 0 11.2 11.2Z",
  "paper-plane": "M2 10.5 21.5 3 17 21l-7-6-4-1.5Z M10 15l6-6",
  pen: "m4 15 12-12q1-1 2 0l3 3q1 1 0 2L9 20l-6 1ZM14 5l5 5",
  phone: "M4 3h4l2 5-2 3q2 4 5 5l3-2 5 2v4q0 1-2 1C11 21 3 13 3 5q0-2 1-2Z",
  plus: "M12 4v16M4 12h16",
  receipt: "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6m-6 4h6",
  "right-from-bracket": "M10 4H5q-2 0-2 2v12q0 2 2 2h5m-1-8h12m-5-5 5 5-5 5",
  rotate:
    "M4 10a8.6 8.6 0 0 1 15-3l1.5 2M21 4v5h-5M20 14a8.6 8.6 0 0 1-15 3l-1.5-2M3 20v-5h5",
  "rotate-left": "M3 4v6h6m-6 0q1-6 8-6a8 8 0 1 1-6 13",
  "rotate-right": "M21 4v6h-6m6 0q-1-6-8-6a8 8 0 1 0 6 13",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 12l2.5 2.5 5-5",
  "sim-card": "M4 9l6-6h8q2 0 2 2v14q0 2-2 2H6q-2 0-2-2ZM8 11h8v6H8Zm4 0v6",
  sliders:
    "M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0m6 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  spinner: "M12 3a9 9 0 1 1-9 9",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5",
  "trash-can":
    "M3 6h18M9 6V3h6v3m-10 0 1 13q0 2 2 2h8q2 0 2-2l1-13M10 10v7m4-7v7",
  "triangle-exclamation":
    "M10.3 4a2 2 0 0 1 3.4 0L22 18q1 2-1.8 2H3.8Q1 20 2 18ZM12 9v4m0 3v.2",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21q0-7 8-7t8 7",
  wrench: "M21 5a6 6 0 0 1-7.5 8l-8 8q-3 0-3-3l8-8A6 6 0 0 1 18 3l-4 4 3 2Z",
  xmark: "M6 6l12 12M6 18 18 6",
};
const aliases = {
  "arrows-rotate": "rotate",
  "circle-notch": "spinner",
  "file-import": "download",
  "pen-to-square": "pen",
  telegram: "paper-plane",
};

export function iconStyles() {
  const rules = Object.entries(paths).map(([name, path]) => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      path +
      '"/></svg>';
    return (
      ".fa-" +
      name +
      '{--icon:url("data:image/svg+xml,' +
      encodeURIComponent(svg) +
      '")}'
    );
  });
  for (const [alias, name] of Object.entries(aliases)) {
    const index = Object.keys(paths).indexOf(name);
    rules[index] = ".fa-" + alias + "," + rules[index];
  }
  return rules.join("\n");
}
