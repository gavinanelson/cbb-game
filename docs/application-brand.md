# Application brand assets

## Identity

Campus Dome combines an orange basketball roof with three ivory columns on
navy. The generator uses the same geometry for SVG and raster output. It
selects the drawing by the dimensions of each exported image.

- **Original (A)** has curved capitals and two steps. It supplies the main
  launcher SVG, the transparent dark and light marks, and all platform icons
  from 128 through 1024 pixels. The light version uses navy columns.
- **Compact (B)** has wider seams, connected columns and a single step. It
  supplies the 16, 24, 32, 48 and 64 pixel exports where supported, plus
  the 64 px PNG at `public/brand/app-mark.png` for the favicon and the
  32 px navigation logo on standard and high-density screens.

The palette is midnight navy `#07111C`, basketball orange `#FF6800` and
warm ivory `#FCEFD3`. The app mark is independent of the team artwork.

This identity was system-generated and has not received an independent artist,
trademark, or brand review.

## Program identity marks

Program marks are separate from the application icon. The fictional starter
pack contains 364 system-generated SVG marks in its declared asset set. The
desktop build validates their pack references, metadata, SHA-256 digests,
aggregate asset hash, SVG safety, accessibility metadata, and foreground/color
contrast before staging them under content-addressed filenames. The renderer
loads only those local packaged URLs and renders a stable monogram if an image
is missing or rejected.

The SVG safety gate is deliberately narrower than a standards-complete SVG
parser. It accepts the generated mark subset and rejects declarations, encoded
numeric markup, inline styling, executable or embedded elements, event
attributes, URL references, and external schemes. Consequently, an otherwise
valid third-party SVG may be rejected by design; passing this gate is a
safe-subset policy result, not proof that arbitrary SVG syntax was fully parsed.

The runtime program projection does not yet carry the pack's stable
`logoAssetId`. The renderer can prove an exact ID/name catalog match and can
recover seeded-world ID shuffles through unique exact display-name lookup, but
that fallback must not be described as stable asset-ID binding. Unmatched and
preview-only identities keep their monogram. These marks are original fictional
assets, but they remain system-generated and have not received independent
artist, trademark, or brand review.

## Reproducible outputs

The canonical generator is
`apps/desktop/scripts/brand-assets.mjs`. It uses only pinned Node built-ins and
implements the vector raster, PNG encoding, ICO container, and ICNS container
directly. It does not require ImageMagick, a browser, a network service, or a
native image dependency.

Run:

```sh
npm run brand:generate
npm run brand:verify
```

Generation produces:

- preserved SVG sources and light/dark variants;
- Linux RGBA PNGs at 16, 24, 32, 48, 64, 128, 256, 512, and 1024 pixels;
- a seven-resolution Windows ICO;
- a seven-resolution modern macOS ICNS;
- the renderer favicon;
- a deterministic hash manifest;
- a 1400×840 visual contact sheet.

Validation fails on altered hashes, missing or ambiguous sizes, bad file magic,
invalid dimensions or CRCs, unstripped PNG chunks, active or external SVG
content, low color occupancy, weak small-icon contrast, or malformed ICO/ICNS
directories. Packaging input verification invokes this validation before
Electron Builder runs.

Program-mark staging and validation are handled separately by
`apps/desktop/scripts/program-marks.mjs`:

```sh
npm run verify:program-marks --workspace @cbb/desktop
npm run build:renderer --workspace @cbb/desktop
npm run verify:package-inputs --workspace @cbb/desktop
```

The renderer build contains exactly 364 content-addressed SVGs whose contents
must hash to their filenames. No source filesystem path or remote URL is
included in the generated renderer catalog.

The Linux package lane also extracts the completed AppImage, verifies all nine
installed hicolor icon sizes byte-for-byte against the manifest, and checks the
desktop entry plus launcher-icon alias. That inspection emits
`application-brand-linux.json` into the configured verification evidence
directory.

## Packaging scope

Electron Builder consumes the platform-specific assets explicitly; it does not
fall back to the Electron logo. Local Linux packaging and inspection provide
Linux evidence only. The ICO and ICNS structures are validated locally, while
Windows and macOS runtime appearance remains a platform-CI/manual-review item.

The visual contact sheet is
`apps/desktop/assets/brand/evidence/contact-sheet.png`.
