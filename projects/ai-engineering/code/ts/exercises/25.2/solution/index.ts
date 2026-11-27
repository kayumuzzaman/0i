export function verifyBoundingBox(
  bbox: [number, number, number, number],
  maxCoord = 1000,
): boolean {
  const [ymin, xmin, ymax, xmax] = bbox;
  if (
    typeof ymin !== "number" ||
    typeof xmin !== "number" ||
    typeof ymax !== "number" ||
    typeof xmax !== "number"
  ) {
    return false;
  }

  if (ymin < 0 || xmin < 0 || ymax > maxCoord || xmax > maxCoord) {
    return false;
  }

  return ymax > ymin && xmax > xmin;
}
