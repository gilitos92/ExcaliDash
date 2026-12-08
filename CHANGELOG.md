# Changelog

Releases of Gil's fork of [ExcaliDash](https://github.com/ZimengXiong/ExcaliDash). Upstream's own releases are on its [releases page](https://github.com/ZimengXiong/ExcaliDash/releases).

- `main` holds released fork versions; `Development` holds work in progress.
- A fork version is `v<upstream version>-ggv.<n>` (the upstream version stays in `VERSION`). Each one is a `Release-<version>` branch from `Development`, merged into `main` through a pull request, tagged on the merge commit and published as a GitHub Release; `main` is then merged back into `Development`.
- New upstream releases are merged by hand into their own branch, then into `Development`. Nothing syncs from upstream automatically.

## [0.7.0-ggv.2] - 2026-12-07

### Changed
- First fork release on `main`, with the same features as `0.7.0-ggv.1`. Until now `main` mirrored upstream and the features lived only on `Development`.

## [0.7.0-ggv.1] - 2026-12-07

Based on upstream 0.7.0. Tagged on `Development` (no GitHub Release), before `main` held fork releases.

### Added
- Export to PDF and PowerPoint from the editor's Export menu: one page or slide per frame, in reading order.
- Presentation mode: frames as full-screen slides (arrow keys, Escape ends it).
- Comments on shapes, stored in the shape's `customData`, so they save, sync, enter version history and export with the drawing.
