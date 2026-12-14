/** Where each 0 to 100 reading sits on a line chart, `pad` in from every edge so a dot isn't cut off. */
export function linePoints(
  values: number[],
  { width, height, pad }: { width: number; height: number; pad: number },
): { x: number; y: number }[] {
  return values.map((v, i) => ({
    x: values.length > 1 ? pad + (i * (width - 2 * pad)) / (values.length - 1) : width - pad,
    y: pad + (1 - v / 100) * (height - 2 * pad),
  }));
}
