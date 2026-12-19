# Style guide

The Agent context explorer is a grey app with one accent colour. Colour is used rarely, and only when it means
something. This keeps the screen calm and makes the few coloured things stand out.

All colours are defined once, in `src/index.css` (the `@theme` block and the accent blocks). Use the Tailwind
classes listed here instead of typing new colour values.

![Swatches](docs/style-swatches.svg)

## 1. Greys for almost everything

| Use | Light | Dark |
|---|---|---|
| Page background | `bg-zinc-50` | `bg-zinc-950` |
| Cards and panels (`.card`) | `bg-white`, `border-black/5` | `bg-zinc-900`, `border-white/10` |
| Main text | `text-zinc-900` | `text-zinc-100` |
| Secondary text | `text-zinc-600` | `text-zinc-400` |
| Muted text, labels (`.label`) | `text-zinc-500` | `text-zinc-500` |
| Borders | `border-zinc-200` | `border-zinc-800` |
| Main dark button (`.btn`) | `bg-zinc-900` | `bg-zinc-100` |

## 2. One accent

The accent is Tailwind's `indigo`. The accent setting (indigo, blue, teal, rose) swaps the indigo shades, so
always write `indigo-*` and the user's choice follows automatically.

Use the accent only for:

- the main call to action on a screen (one per screen);
- links;
- the current selection (selected node ring, selected API call, the "used in this turn" dot, NEW badges);
- the LLM itself in pictures, and the model's response in the inspector.

Don't use the accent for headings, numbers, labels or decoration.

## 3. Part colours: dots and edges only

Each part of an agent, and of an API call, has a colour. They help students match a part on the canvas, the
landing page and the inspector. **Show them only as a small dot (`PartDot`) or a thin left edge**, never as a
background fill, a border all round, or text colour.

| Part | Token | Class | Where it appears |
|---|---|---|---|
| System instructions | `--color-part-system` | `bg-part-system` | inspector, landing page |
| Tools, tool calls and results | `--color-part-tools` | `bg-part-tools` | canvas, inspector, landing page |
| Skills | `--color-part-skills` | `bg-part-skills` | canvas, pictures |
| Memory, conversation history | `--color-part-memory` | `bg-part-memory` | inspector, landing page, pictures |
| Knowledge bases, passages | `--color-part-knowledge` | `bg-part-knowledge` | canvas, inspector, landing page |
| Sub-agents | `--color-part-agents` | `bg-part-agents` | canvas, pictures |
| Hooks | `--color-part-hooks` | `bg-part-hooks` | canvas, pictures |
| MCP servers | `--color-part-mcp` | `bg-part-mcp` | canvas |
| Your message | `--color-part-user` | `bg-part-user` | inspector, landing page |
| Response | accent | `bg-indigo-500` | inspector, landing page |

In code, use `PartDot` and `PART_BG` from `src/shared/parts.tsx`.

## 4. Status colours

| Meaning | Colour |
|---|---|
| Error, blocked, no API key | red (`red-50` to `red-700`) |
| Warning, needs attention | amber |
| Ready, passed | green (`emerald`), as a dot or a short message |

Status colours may fill a small message box. Advice that is not a warning (for example "on a shared computer")
stays grey.

## 5. Type

- Headings and the app title: `font-display` (Outfit), bold.
- Everything else: the system font.
- Code, JSON fields and API field names: `font-mono`, muted grey.
- Labels: the `.label` class (small, bold, upper case, letter-spaced, grey).

## 6. Pictures and icons

- Line icons, 2 px stroke, round caps, in grey (`#52525B` in pictures, `currentColor` in the app).
- The app icon (`public/favicon.svg`, `src/shared/Logo.tsx`): three white bars on a brushed graphite tile
  (zinc-600 to zinc-900), with one accent dot after the short bar. In the app the dot follows the accent setting.
- Illustrations: grey line art on white. Only the LLM is in the accent colour. Parts carry their part colour as
  a small dot. See `public/agent-computer.svg`.

## 7. Dark mode

Every grey has a dark pair (table above). Part colours and the accent work on both backgrounds as they are.
Pictures sit on a white card in both modes.

## Checklist for a new feature

1. Greys first. Could it work with no colour at all?
2. At most one accent element per screen, plus selection.
3. Part colours only as dots or edges.
4. Red, amber and green only for status.
5. Check light mode, dark mode and a phone.
