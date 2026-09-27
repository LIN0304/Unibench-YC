/**
 * Front matter for journal essays: `key: value` pairs and indented `- item`
 * lists between two `---` lines. Anything else is rejected, so a malformed
 * essay fails its unit test instead of rendering half its metadata.
 */
export interface FrontMatter {
  data: Record<string, string | string[]>;
  body: string;
}

export function splitFrontMatter(source: string): FrontMatter {
  const text = source.replace(/\r\n?/g, "\n");
  if (!text.startsWith("---\n")) return { data: {}, body: text };
  const end = text.indexOf("\n---\n", 3);
  if (end < 0) throw new Error("Front matter is not closed with ---");
  const data: Record<string, string | string[]> = {};
  let list: string[] | null = null;
  for (const line of text.slice(4, end).split("\n")) {
    if (!line.trim()) continue;
    const item = line.match(/^\s+-\s+(.+)$/);
    if (item) {
      if (!list) throw new Error(`List item without a key: ${line}`);
      list.push(item[1].trim());
      continue;
    }
    const pair = line.match(/^([a-z][\w-]*):(?:\s+(.*))?$/i);
    if (!pair) throw new Error(`Invalid front matter line: ${line}`);
    const [, key, value = ""] = pair;
    if (key in data) throw new Error(`Duplicate front matter key: ${key}`);
    if (value.trim()) {
      data[key] = value.trim();
      list = null;
    } else {
      list = [];
      data[key] = list;
    }
  }
  return { data, body: text.slice(end + 5) };
}
