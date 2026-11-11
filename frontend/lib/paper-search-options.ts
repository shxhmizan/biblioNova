export function yearRangeError(from: string, to: string): string | null {
  for (const year of [from, to]) {
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 2100)) return "Enter a year between 1900 and 2100.";
  }
  if (from && to && Number(from) > Number(to)) return "Start year must be before or equal to end year.";
  return null;
}

export const MIN_SEARCH_RESULTS = 5;
export const MAX_SEARCH_RESULTS = 40_000;
export function resultLimitError(value: number): string | null {
  return Number.isInteger(value) && value >= MIN_SEARCH_RESULTS && value <= MAX_SEARCH_RESULTS ? null : "Enter a whole number from 5 to 40,000.";
}
