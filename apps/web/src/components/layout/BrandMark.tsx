export function BrandMark({ size = 34 }: { size?: number }) {
  // 官网 openan.dev Navbar 的 logo-mark：白色底、圆角、内边距 4px（40px 见方时）；按比例缩放
  const padding = Math.max(3, Math.round(size * 0.1));

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-950/10 bg-white shadow-[0_10px_30px_-16px_rgba(26,168,226,0.7)]"
      style={{ width: size, height: size, padding }}
    >
      <img src="/openan-logo.png" alt="" className="h-full w-full object-contain" />
    </span>
  );
}