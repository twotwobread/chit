// Insets belong to the rail, not individual pages. Both ends get the same inset,
// even when there is only one page (or an empty cover).
export function albumLayout(viewport: number, gap: number) {
  const inset = viewport * 0.06;
  const width = viewport - inset * 2;
  return { inset, width, stride: width + gap };
}
