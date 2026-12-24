/** The noun for a count: plural(1, "report") is "report", plural(2, "report") is "reports". */
export function plural(count: number, one: string, many = `${one}s`) {
  return count === 1 ? one : many;
}

/** A count with its noun: "1 report", "1,664 reports". */
export function countOf(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en")} ${plural(count, one, many)}`;
}
