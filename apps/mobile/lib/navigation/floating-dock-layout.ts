export const dockHeight = 54;
export const dockBottom = (bottomInset: number) => Math.max(10, bottomInset);
export const dockClearance = (bottomInset: number) => dockBottom(bottomInset) + dockHeight + 12;
