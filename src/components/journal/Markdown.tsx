import { Fragment } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Block, Inline } from "../../lib/markdown";
import { postForFile } from "../../lib/journal";
import { safeUrl } from "../../lib/catalog";

interface Props {
  blocks: Block[];
  onOpenPost: (slug: string) => void;
}

function renderInline(
  nodes: Inline[],
  onOpenPost: Props["onOpenPost"],
): ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{node.text}</Fragment>;
      case "code":
        return <code key={i}>{node.text}</code>;
      case "strong":
        return (
          <strong key={i}>{renderInline(node.children, onOpenPost)}</strong>
        );
      case "em":
        return <em key={i}>{renderInline(node.children, onOpenPost)}</em>;
      case "link": {
        const external = safeUrl(node.href);
        if (external)
          return (
            <a key={i} href={external} target="_blank" rel="noreferrer">
              {renderInline(node.children, onOpenPost)}
              <ArrowUpRight size={12} aria-hidden="true" className="jr-ext" />
            </a>
          );
        const post =
          node.href.endsWith(".md") || node.href.includes(".md#")
            ? postForFile(node.href)
            : undefined;
        if (post)
          return (
            <a
              key={i}
              href={`?view=journal&post=${post.slug}`}
              onClick={(event) => {
                event.preventDefault();
                onOpenPost(post.slug);
              }}
            >
              {renderInline(node.children, onOpenPost)}
            </a>
          );
        // Repository-only references (scripts, validation logs) stay readable
        // as text rather than becoming broken links.
        return (
          <span key={i} className="jr-ref" title={node.href}>
            {renderInline(node.children, onOpenPost)}
          </span>
        );
      }
    }
  });
}

export function Markdown({ blocks, onOpenPost }: Props) {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.type) {
          case "heading": {
            const Tag = `h${block.level}` as "h2" | "h3" | "h4";
            return (
              <Tag key={i} id={block.id} tabIndex={-1}>
                {renderInline(block.children, onOpenPost)}
              </Tag>
            );
          }
          case "paragraph":
            return <p key={i}>{renderInline(block.children, onOpenPost)}</p>;
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{renderInline(item, onOpenPost)}</li>
                ))}
              </Tag>
            );
          }
          case "code":
            return (
              <figure key={i} className="jr-code">
                {block.lang && <figcaption>{block.lang}</figcaption>}
                <pre tabIndex={0}>
                  <code>{block.text}</code>
                </pre>
              </figure>
            );
          case "table":
            return (
              <div
                key={i}
                className="jr-table"
                tabIndex={0}
                role="region"
                aria-label="Table, scroll horizontally for more columns"
              >
                <table>
                  <thead>
                    <tr>
                      {block.head.map((cell, c) => (
                        <th
                          key={c}
                          style={{ textAlign: block.align[c] || undefined }}
                        >
                          {renderInline(cell, onOpenPost)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td
                            key={c}
                            style={{ textAlign: block.align[c] || undefined }}
                          >
                            {renderInline(cell, onOpenPost)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "rule":
            return <hr key={i} />;
        }
      })}
    </>
  );
}
