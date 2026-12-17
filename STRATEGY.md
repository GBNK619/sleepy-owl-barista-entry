# Strategy

## Composition

One dominant subject, readable at thumbnail size: a large brown owl fills the
center-left of the frame behind a wooden counter, wearing a teal apron, while a
big red mug anchors the front-right foreground. The eye travels in one loop —
sleepy face, reaching wing, tilted steel pitcher, white milk stream, mug — so
the action reads instantly without any text. The cafe background stays quiet:
an arched morning window, a jar shelf, two hanging lamps, and warm cream walls
that contrast with the owl and the mug instead of competing with them. Small
accents (croissant on a plate, scattered coffee beans, steam curls) sit low in
the frame where they support the scene without stealing focus.

## Why the crooked heart reads

The foam heart is the punchline, so it is oversized relative to the coffee
surface and built from a parametric heart curve with three deliberate flaws: a
roughly twenty-degree tilt, a left lobe scaled much fatter than the right, and
a flattened vertical axis so it sits on the coffee in perspective. White foam
on dark coffee gives maximum contrast, a stray foam blob and two small
sparkles sell the happy accident, and the milk stream lands right beside it so
cause and effect are obvious. The owl sells the joke too: one eye wide open
and glancing at the mug, the other half-closed under a heavy lid, ruffled
crown feathers, and a small yawning beak.

## Determinism

Everything is drawn from fixed coordinates with hand-written pixel helpers
(ellipses, polygons, capsules, curves, rounded rectangles, radial glow) into
an RGBA buffer, then encoded with a self-written PNG writer using a CRC32
table and zlib deflate with filter 0 on every scanline. There is no randomness,
no clock, and no network access, so every run produces the identical
1024x1024 image, and flat editorial color areas keep the file far below the
1 MiB limit.
