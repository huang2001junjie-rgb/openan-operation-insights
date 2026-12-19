/**
 * 当前对外展示的版本号（发版时人工更新，见 docs/adr/0015-home-version-display.md）。
 *
 * 首页 Hero 在 OpenAN 字标下方以「版本 26.12」小字展示；文案只保留版本号本身，
 * 因为上方字标已经写了 OpenAN。与 package.json 的 `version` **不联动**。
 */
export const APP_VERSION = '26.12';