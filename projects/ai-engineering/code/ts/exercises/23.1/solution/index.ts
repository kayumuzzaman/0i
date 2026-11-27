export interface A11yElement {
  id: string;
  role: string;
  name: string;
}

export function findAccessibleElement(
  tree: A11yElement[],
  role: string,
  accessibleName: string,
): A11yElement | undefined {
  const targetName = accessibleName.toLowerCase();
  return tree.find(
    (el) => el.role === role && el.name.toLowerCase().includes(targetName),
  );
}
