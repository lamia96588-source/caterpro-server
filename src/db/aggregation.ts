/** Small helpers for `$group` stages. */
export const sumIf = (condition: object, value: string | number) => ({
  $sum: { $cond: [condition, value, 0] },
});

export const countIf = (condition: object) => sumIf(condition, 1);
