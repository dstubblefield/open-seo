import Papa from "papaparse";

/**
 * One keyword per line. A pasted CSV keeps its first column, and a header
 * named "keyword" is skipped.
 */
export function parseKeywordList(text: string): string[] {
  const seen = new Set<string>();
  const keywords: string[] = [];
  // Line by line, so an unclosed quote can't swallow the lines after it.
  for (const line of text.split(/\r?\n/)) {
    const cell = Papa.parse<string[]>(line, { delimitersToGuess: [",", "\t"] })
      .data[0]?.[0];
    const keyword = (cell ?? "").trim();
    const key = keyword.toLocaleLowerCase();
    if (!keyword || key === "keyword" || key === "keywords" || seen.has(key))
      continue;
    seen.add(key);
    keywords.push(keyword);
  }
  return keywords;
}
