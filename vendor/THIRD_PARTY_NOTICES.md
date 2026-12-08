# Third-party programs and themes

Hugo Studio bundles the following third-party software. All of it is copied
into the application package; the app does not download anything at run time.

## Hugo 0.169.0 (extended)

- Upstream: https://github.com/gohugoio/hugo
- Release: https://github.com/gohugoio/hugo/releases/tag/v0.169.0
- License: Apache-2.0 (see `hugo/LICENSE`)
- Files:
  - `hugo/darwin-arm64/hugo` — macOS arm64, thinned from the official
    `hugo_extended_0.169.0_darwin-universal.pkg`,
    sha256 `d48dfd5adab308f941e83e48c5ba925747cf383395972278942cf526ad27cf38` (pkg)
  - `hugo/linux-amd64/hugo` — official
    `hugo_extended_0.169.0_linux-amd64.tar.gz`,
    sha256 `c41672a0725d307758a132bc94a962e59760eb33f9ba08c991b81f9881d6fa7d`
- Update: change `VERSION` in `scripts/fetch-tools.mjs`, delete the platform
  folders, run `node scripts/fetch-tools.mjs`, then update this file.

## Ananke

- Upstream: https://github.com/gohugo-ananke/ananke
- Commit: `8b9a0e670a3449675b5d9fe5387028689414662c`
- License: MIT (see `themes/ananke/LICENSE.md`)
- Files: `themes/ananke/`

## PaperMod

- Upstream: https://github.com/adityatelange/hugo-PaperMod
- Commit: `118119693d8b5ac211b939775678310973bcb232`
- License: MIT (see `themes/papermod/LICENSE`)
- Files: `themes/papermod/`

## Terminal

- Upstream: https://github.com/panr/hugo-theme-terminal
- Commit: `8ef994c0e0303861b1204d1248541af06c9bfea6`
- License: MIT (see `themes/terminal/LICENSE.md`)
- Files: `themes/terminal/`
