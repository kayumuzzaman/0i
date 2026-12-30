export function verifyBoundingBox(
  bbox: [number, number, number, number],
  maxCoord = 1000,
): boolean {
  if (bbox.length !== 4 || !bbox.every((v) => typeof v === "number")) {
    return false;
  }

  const [ymin, xmin, ymax, xmax] = bbox;
  if (ymin < 0 || xmin < 0 || ymax > maxCoord || xmax > maxCoord) {
    return false;
  }

  return ymax > ymin && xmax > xmin;
}
