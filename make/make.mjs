// Draws every picture in the README out of text characters. No packages needed.
// node make/make.mjs
import { readFileSync, writeFileSync } from "node:fs";

const here = (path) => new URL(path, import.meta.url);
const forms = JSON.parse(readFileSync(here("forms.json"), "utf8"));
const portrait = JSON.parse(readFileSync(here("portrait.json"), "utf8"));
const save = (name, svg) => {
  const text = svg.replace(/\n\s*/g, "\n").replace(/\n+/g, "\n").trim();
  writeFileSync(here(`../assets/${name}.svg`), text);
  console.log(`${name}.svg ${Math.round(text.length / 1024)} KB`);
};

const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono',monospace";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "\u00a0"); // plain spaces collapse in SVG text
const round = (n) => Math.round(n * 10) / 10;
/** The same "random" numbers every run, so remaking a file does not change it. */
const random = (n) => Math.abs(Math.sin(n * 127.1 + 311.7) * 43758.5453) % 1;

/** One line of characters, spread over an exact width so every computer's font lines up. */
function line(cells, x, y, w, extra = "") {
  let from = cells.findIndex(Boolean);
  if (from < 0) return "";
  let to = cells.length;
  while (!cells[to - 1]) to--;
  let out = "";
  let now = "";
  for (let i = from; i < to; i++) {
    const [char, tone] = cells[i] ?? [" ", now];
    if (tone !== now) out += `${now ? "</tspan>" : ""}<tspan class="${tone}">`;
    now = tone;
    out += esc(char);
  }
  return `<text x="${round(x + from * w)}" y="${round(y)}" textLength="${round((to - from) * w)}"${extra}>${out}</tspan></text>`;
}

/** Text whose width is known in advance, whatever the font. */
const words = (s, x, y, size, attrs = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" textLength="${round(s.length * size * 0.58)}" ${attrs}>${esc(s)}</text>`;

const wrap = (s, max) =>
  s.split(" ").reduce((rows, word) => {
    const last = rows.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= max) rows[rows.length - 1] = `${last} ${word}`;
    else rows.push(word);
    return rows;
  }, []);

/* ---------- The 64-block objects ---------- */

const PITCH = 0.5;
forms.tribunal.yaw = 1.2; // side on, so the handle shows
const LETTER = { base: "b", faint: "f", accent: "a", passed: "p", held: "a", blocked: "r", cover: "c" };

/** One view of an object as rows of characters: the top of a block is "#", its sides are lighter. */
function view({ blocks }, yaw, cols, rows, scale, cellW, cellH) {
  const middle = [0, 1, 2].map((k) => {
    const lo = Math.min(...blocks.map((b) => b[k] - b[3] / 2));
    const hi = Math.max(...blocks.map((b) => b[k] + b[3] / 2));
    return (lo + hi) / 2;
  });
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(PITCH), Math.sin(PITCH)];
  const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
  const depth = Array.from({ length: rows }, () => Array(cols).fill(-Infinity));
  const put = (p) => {
    const [x, y, z] = p.map((v, k) => v - middle[k]);
    const far = x * sy + z * cy;
    return [(x * cy - z * sy) * scale, (far * sp - y * cp) * scale, far * cp + y * sp];
  };
  for (const [x, y, z, size, tone] of blocks) {
    const h = (size > 0.9 && size < 1 ? 1.02 : size) / 2; // no gaps: they flicker at this size
    const sides = [
      ["#", [x - h, y + h, z - h], [h * 2, 0, 0], [0, 0, h * 2]],
      ["+", [x - h, y - h, z + Math.sign(cy) * h], [h * 2, 0, 0], [0, h * 2, 0]],
      [":", [x + Math.sign(sy) * h, y - h, z - h], [0, 0, h * 2], [0, h * 2, 0]],
    ];
    for (const [char, corner, u, v] of sides) {
      const o = put(corner);
      const a = put(corner.map((c, k) => c + u[k])).map((c, k) => c - o[k]);
      const b = put(corner.map((c, k) => c + v[k])).map((c, k) => c - o[k]);
      const area = a[0] * b[1] - a[1] * b[0];
      if (Math.abs(area) < 1e-6) continue;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const px = (c + 0.5 - cols / 2) * cellW - o[0];
          const py = (r + 0.5 - rows / 2) * cellH - o[1];
          const s = (px * b[1] - py * b[0]) / area;
          const t = (a[0] * py - a[1] * px) / area;
          if (s < 0 || s > 1 || t < 0 || t > 1) continue;
          const d = o[2] + s * a[2] + t * b[2];
          if (d <= depth[r][c]) continue;
          depth[r][c] = d;
          grid[r][c] = [char, LETTER[tone] + (char === "#" ? "" : char === "+" ? " m" : " d")];
        }
    }
  }
  return grid;
}

/** A strip of views, one under the other. Moving the strip past a window turns the object. */
function turning(name, { x, y, cols, rows, scale, frames = 24, sway = 0.4 }) {
  const [cellW, cellH] = [5, 9];
  const height = rows * cellH;
  let strip = "";
  for (let i = 0; i < frames; i++) {
    const yaw = forms[name].yaw - sway * Math.cos((Math.PI * i) / (frames - 1));
    const grid = view(forms[name], yaw, cols, rows, scale, cellW, cellH);
    strip += grid.map((cells, r) => line(cells, 0, i * height + (r + 0.8) * cellH, cellW)).join("");
  }
  const still = Math.floor(frames / 2);
  return {
    css: `.o{font-size:9px;font-weight:700;white-space:pre;animation:turn 3.6s steps(${frames},jump-none) infinite alternate}
      @keyframes turn{from{transform:none}to{transform:translateY(${-(frames - 1) * height}px)}}
      @media (prefers-reduced-motion:reduce){.o{animation:none;transform:translateY(${-still * height}px)}}`,
    svg: `<svg x="${x}" y="${y}" width="${cols * cellW}" height="${height}" overflow="hidden"><g class="o">${strip}</g></svg>`,
  };
}

const tones = (c) => `.b{fill:${c.base}}.f{fill:${c.faint}}.a{fill:${c.accent}}.p{fill:${c.passed}}.r{fill:${c.blocked}}.c{fill:${c.cover}}.m{fill-opacity:.8}.d{fill-opacity:.55}`;

/* ---------- Project cards ---------- */

const cards = [
  {
    name: "twiggy-genie", title: "Twiggy Genie", tag: "LIVE", scale: 27,
    text: "Order food from any AI assistant. A dish that breaks your allergy, diet or budget limit is refused by the server.",
    proof: "0 rule violations in 40 test chats",
    room: { bg: "#ffb27d", text: "#3d0c22", muted: "#6a2531", accent: "#9c0f3a", passed: "#0b5a3c", blocked: "#a30f2d", base: "#a8481c", faint: "#c9662f", cover: "#3d0c22" },
  },
  {
    name: "versioncite", title: "VersionCite", tag: "CODE PUBLIC", scale: 35,
    text: "Ask about technical docs and get an answer from the right release, with its source.",
    proof: "wrong-release pages: 64% to 0%",
    room: { bg: "#2a35c9", text: "#f0f1ff", muted: "#cdd2ff", accent: "#ffcf5c", passed: "#8cf0c0", blocked: "#ffb3b3", base: "#9aa5ff", faint: "#7480f5", cover: "#f0f1ff" },
  },
  {
    name: "tribunal", title: "Tribunal", tag: "CODE PUBLIC", scale: 27,
    text: "AI reviewers look for security flaws in a pull request. Nothing is posted until a person says yes.",
    proof: "46 of 46 planted flaws found",
    room: { bg: "#f7bfce", text: "#3d0c22", muted: "#70283f", accent: "#a80e43", passed: "#0b5a3c", blocked: "#b0122e", base: "#b8446b", faint: "#c9688a", cover: "#3d0c22" },
  },
  {
    name: "revenant", title: "Revenant", tag: "IN PROGRESS", scale: 32,
    text: "Recovers failed payments, in simulation. AI explains, rules decide, people approve large amounts.",
    proof: "20 payment events a second, on a laptop",
    room: { bg: "#0d3d2d", text: "#eaf8de", muted: "#a9cdb2", accent: "#ffb27d", passed: "#a6e86f", blocked: "#ff9c90", base: "#7dbb93", faint: "#4f8f70", cover: "#eaf8de" },
  },
  {
    name: "saans", title: "Saans", tag: "LIVE / TEAM OF 2", scale: 27,
    text: "Finds a cleaner place and hour to be outdoors in India's winter smog, and says how sure it is.",
    proof: "547 stations in the replay hour",
    room: { bg: "#f3dc86", text: "#3d0c22", muted: "#67401f", accent: "#8f2a10", passed: "#0b5a3c", blocked: "#a30f2d", base: "#8f6d10", faint: "#a88420", cover: "#3d0c22" },
  },
  {
    name: "redline", title: "Redline", tag: "LIVE / TEAM OF 2", scale: 27,
    text: "Covers names, cases and diagnoses on your laptop before they reach an AI chat.",
    proof: "95.6 to 99.3% of details removed",
    room: { bg: "#c4201f", text: "#fff3ec", muted: "#ffddd1", accent: "#ffe0a3", passed: "#c9f7c0", blocked: "#ffffff", base: "#ffb0a4", faint: "#f08a7c", cover: "#fff3ec" },
  },
];

for (const { name, title, tag, text, proof, scale, room } of cards) {
  const object = turning(name, { x: 30, y: 50, cols: 100, rows: 29, scale });
  save(
    `card-${name}`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 500" role="img" aria-label="${title}. ${text} ${proof}.">
    <style>text{font-family:${MONO}}${tones(room)}${object.css}</style>
    <rect width="560" height="500" rx="14" fill="${room.bg}"/>
    ${words(`[ ${tag} ]`, 28, 38, 15, `fill="${room.muted}"`)}
    ${object.svg}
    ${words(title, 28, 350, 36, `font-weight="700" fill="${room.text}"`)}
    ${wrap(text, 50).map((row, i) => words(row, 28, 382 + i * 23, 17, `fill="${room.text}"`)).join("")}
    ${words(`> ${proof}`, 28, 474, 19, `font-weight="700" fill="${room.accent}"`)}
    </svg>`,
  );
}

/* ---------- The header: portrait, name and checks ---------- */

const FACE = { cols: 112, rows: 78 };
const RAMP = ".:=+*##%@";

/** The site paints the portrait from shadow to light in these steps: brightness of the paint, and the light it stands for. */
const PAINT = [[29, 0], [48, 0.2], [75, 0.38], [121, 0.54], [167, 0.7], [198, 0.86], [225, 1]];
function lightOf(v) {
  const i = Math.max(1, PAINT.findIndex(([b]) => v <= b));
  const [[a, from], [b, to]] = v >= 225 ? [PAINT[5], PAINT[6]] : [PAINT[i - 1], PAINT[i]];
  return Math.min(1, Math.max(0, from + ((to - from) * (v - a)) / (b - a)));
}

/** Shrinks the portrait to one character per cell: brighter cells get denser characters. */
function face() {
  const [high, wide] = [portrait.length, portrait[0].length / 2];
  return Array.from({ length: FACE.rows }, (_, r) =>
    Array.from({ length: FACE.cols }, (_, c) => {
      let [sum, weight, all] = [0, 0, 0];
      const [x0, x1, y0, y1] = [(c * wide) / FACE.cols, ((c + 1) * wide) / FACE.cols, (r * high) / FACE.rows, ((r + 1) * high) / FACE.rows];
      for (let y = Math.floor(y0); y < y1; y++)
        for (let x = Math.floor(x0); x < x1; x++) {
          const part = (Math.min(x + 1, x1) - Math.max(x, x0)) * (Math.min(y + 1, y1) - Math.max(y, y0));
          all += part;
          const hex = portrait[y].slice(x * 2, x * 2 + 2);
          if (hex === "--") continue;
          sum += lightOf(parseInt(hex, 16)) * part;
          weight += part;
        }
      if (weight < all * 0.5) return null;
      const light = sum / weight;
      const lifted = light ** 0.72; // thin characters look darker than paint
      return [RAMP[Math.min(8, Math.floor(lifted * 9))], `t${Math.round(light * 10)}`];
    }),
  );
}

const SKIN = ["#6b2442", "#7a1c40", "#8c1f42", "#a5243f", "#c23a3d", "#dd4d3b", "#f26b45", "#ff8a57", "#ffa374", "#ffbb92", "#ffe3cf"];

function drawFace(x, y, w, h) {
  const rows = face();
  const art = (each) => rows.map((cells, r) => line(cells, x, y + (r + 0.8) * h, w, each(r))).join("");
  // Loose characters leave the shoulders, as the cubes do on the site.
  let loose = "";
  for (let i = 0; i < 34; i++) {
    const c = 8 + Math.floor(random(i) * (FACE.cols - 16));
    let r = FACE.rows - 1;
    while (r > 0 && !rows[r][c]) r--;
    if (!rows[r][c]) continue;
    const [char, tone] = rows[r][c];
    loose += `<text class="l ${tone}" x="${round(x + c * w)}" y="${round(y + (r + 0.8) * h)}" style="animation-delay:${round(3 + random(i + 50) * 6)}s">${esc(char)}</text>`;
  }
  return {
    css: `${SKIN.map((c, i) => `.t${i}{fill:${c}}`).join("")}
      .face{font-size:${round(h * 1.1)}px;font-weight:700;white-space:pre}
      .row{animation:show .5s both}
      .glow tspan{fill:#fff6ee}
      .band{animation:scan 7s 3s linear infinite both}
      .l{opacity:0;animation:fall 5s ease-in infinite}
      @keyframes show{from{opacity:0}30%{opacity:1;fill:#fff}to{opacity:1}}
      @keyframes scan{from{transform:translateY(${-h * 4}px)}45%,to{transform:translateY(${round(h * FACE.rows)}px)}}
      @keyframes fall{0%{opacity:0;transform:none}15%{opacity:1}to{opacity:0;transform:translateY(${h * 5}px)}}`,
    svg: `<clipPath id="k"><rect class="band" x="${x}" y="${y}" width="${round(FACE.cols * w)}" height="${round(h * 3)}"/></clipPath>
      <g class="face">${art((r) => ` class="row" style="animation-delay:${round(0.2 + r * 0.025)}s"`)}${loose}
      <g class="glow" clip-path="url(#k)">${art(() => "")}</g></g>`,
  };
}

const LETTERS = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  G: [".####", "#....", "#....", "#..##", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
};

/** A word in big letters. Each letter starts as noise and settles. */
function big(word, x, y, w, h, start) {
  let out = "";
  let at = x;
  [...word].forEach((letter, n) => {
    const rows = LETTERS[letter];
    const make = (char) =>
      rows
        .map((row, r) => line([...row].flatMap((p, c) => (p === "#" ? [0, 1].map((k) => [char(r, c * 2 + k), "n"]) : [null, null])), at, y + (r + 0.8) * h, w))
        .join("");
    const noise = make((r, c) => "?/$%&*=+<>"[Math.floor(random(n * 90 + r * 11 + c + start) * 10)]);
    const delay = round(0.5 + (start + n) * 0.09);
    out += `<g class="noise" style="animation-delay:${delay}s">${noise}</g><g class="big" style="animation-delay:${delay}s,${round(5 + (start + n) * 0.1)}s">${make(() => "#")}</g>`;
    at += (rows[0].length + 1) * 2 * w;
  });
  return out;
}

const CHECKS = [
  ["dish breaks your allergy limit", "REFUSED"],
  ["page from the wrong release", "DROPPED"],
  ["review comment, no human yes", "HELD"],
  ["payment above Rs 10,000", "HELD"],
  ["patient name going to the cloud", "COVERED"],
];

function log(x, y, size, gap) {
  return CHECKS.map(([what, verdict], i) => {
    const left = `> ${what} `.padEnd(36, ".");
    const at = round(2 + i * 0.7);
    return `<g class="say" style="animation-delay:${at}s">${words(left, x, y + i * gap, size, 'fill="#dda9ae"')}</g>
      <g class="say" style="animation-delay:${round(at + 0.45)}s">${words(verdict, round(x + 37 * size * 0.58), y + i * gap, size, 'font-weight="700" fill="#ff7a4a"')}</g>`;
  }).join("");
}

const headerCss = `text{font-family:${MONO}}
  .name{font-weight:700;white-space:pre}.n{fill:#ffe6dc}.noise .n{fill:#ff7a4a}
  .noise{opacity:0;animation:noise .5s both}
  .big{animation:settle .01s both,wave 9s infinite}
  .say{animation:say .25s both}
  .caret{animation:blink 1.1s steps(1) infinite}
  @keyframes noise{from,to{opacity:0}10%,90%{opacity:1}}
  @keyframes settle{from{opacity:0;transform:none}to{opacity:1}}
  @keyframes wave{0%,8%,to{transform:none}4%{transform:translateY(-7px)}}
  @keyframes say{from{opacity:0}to{opacity:1}}
  @keyframes blink{50%{opacity:0}}`;
const still = `@media (prefers-reduced-motion:reduce){*{animation:none!important}.glow,.l,.noise{display:none}}`;
const label = `aria-label="Jithendra Gudidha. I build AI that gets checked before it acts. Beside the name is a portrait made of text characters."`;

function header(name, { width, height, portraitAt, nameAt, cell, lineAt, lineSize, logAt, logSize, logGap }) {
  const f = drawFace(...portraitAt);
  const [nx, ny] = nameAt;
  const [cw, ch] = cell;
  const last = logAt[1] + CHECKS.length * logGap;
  save(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" ${label}>
    <style>${headerCss}.name{font-size:${round(cw * 1.75)}px}${f.css}${still}</style>
    <rect width="${width}" height="${height}" rx="16" fill="#3d0c22"/>
    ${f.svg}
    <g class="name">${big("JITHENDRA", nx, ny, cw, ch, 0)}${big("GUDIDHA", nx, ny + ch * 8.6, cw, ch, 9)}</g>
    ${["I build AI that gets checked", "before it acts."].map((t, i) => words(t, lineAt[0], lineAt[1] + i * lineSize * 1.35, lineSize, 'font-weight="700" fill="#ffe6dc"')).join("")}
    ${log(logAt[0], logAt[1], logSize, logGap)}
    <rect class="caret" x="${logAt[0]}" y="${round(last - logSize * 0.8)}" width="${round(logSize * 0.55)}" height="${logSize}" fill="#ff7a4a"/>
    </svg>`,
  );
}

header("portrait", {
  width: 1200, height: 620, portraitAt: [664, 18, 4.6, 7.5], nameAt: [48, 62], cell: [5.5, 11.5],
  lineAt: [48, 332], lineSize: 30, logAt: [48, 430], logSize: 20, logGap: 31,
});
header("portrait-phone", {
  width: 600, height: 1155, portraitAt: [44, 24, 4.7, 7.7], nameAt: [30, 640], cell: [5.1, 10.5],
  lineAt: [30, 890], lineSize: 29, logAt: [30, 980], logSize: 20, logGap: 30,
});

/* ---------- Contact ---------- */

{
  const room = { accent: "#3d0c22", passed: "#0b4a32", blocked: "#7a0a20", base: "#a83a1c", faint: "#c4502b", cover: "#3d0c22" };
  const object = turning("envelope", { x: 40, y: 16, cols: 92, rows: 29, scale: 36 });
  save(
    "contact",
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 293" role="img" aria-label="Building AI that has to be right? Let's talk. jithendragudidha@gmail.com">
    <style>text{font-family:${MONO}}${tones(room)}${object.css}</style>
    <rect width="1200" height="293" rx="16" fill="#ff7a4a"/>
    ${object.svg}
    ${words("Building AI that has", 530, 104, 48, 'font-weight="700" fill="#2a0616"')}
    ${words("to be right? Let's talk.", 530, 162, 46, 'font-weight="700" fill="#2a0616"')}
    ${words("> jithendragudidha@gmail.com", 530, 226, 34, 'fill="#3d0c22"')}
    </svg>`,
  );
}
