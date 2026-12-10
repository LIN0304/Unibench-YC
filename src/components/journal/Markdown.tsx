import { Fragment } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight, Info } from "lucide-react";
import type { Block, Inline } from "../../lib/markdown";
import { destinationForHref, postBySlug, postForFile } from "../../lib/journal";
import { safeUrl } from "../../lib/catalog";
import { FrameLine } from "../../cosmic";
import { FigureChip, hrefFor, inApp } from "./FigureChip";
import type { OpenDestination } from "./FigureChip";

export interface Navigation {
  onOpenPost: (slug: string) => void;
  onOpen: OpenDestination;
}

function renderLink(
  href: string,
  children: ReactNode,
  key: number,
  nav: Navigation,
) {
  const external = safeUrl(href);
  if (external)
    return (
      <a key={key} href={external} target="_blank" rel="noreferrer">
        {children}
        <ArrowUpRight size={12} aria-hidden="true" className="jr-ext" />
      </a>
    );
  // `journal:slug` opens a generated post; `journal:` opens the index.
  if (href.startsWith("journal:")) {
    const slug = href.slice("journal:".length);
    if (!slug || postBySlug.has(slug))
      return (
        <a
          key={key}
          href={slug ? `?view=journal&post=${slug}` : "?view=journal"}
          onClick={(event) => {
            if (!inApp(event)) return;
            event.preventDefault();
            nav.onOpenPost(slug);
          }}
        >
          {children}
        </a>
      );
  }
  const destination = destinationForHref(href);
  if (destination)
    return (
      <a
        key={key}
        href={hrefFor(destination)}
        className="jr-app-link"
        onClick={(event) => {
          if (!inApp(event)) return;
          event.preventDefault();
          nav.onOpen(destination);
        }}
      >
        {children}
      </a>
    );
  const post =
    href.endsWith(".md") || href.includes(".md#")
      ? postForFile(href)
      : undefined;
  if (post)
    return (
      <a
        key={key}
        href={`?view=journal&post=${post.slug}`}
        onClick={(event) => {
          if (!inApp(event)) return;
          event.preventDefault();
          nav.onOpenPost(post.slug);
        }}
      >
        {children}
      </a>
    );
  // Repository-only references (scripts, validation logs) stay readable
  // as text rather than becoming broken links.
  return (
    <span key={key} className="jr-ref" title={href}>
      {children}
    </span>
  );
}

export function renderInline(nodes: Inline[], nav: Navigation): ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{node.text}</Fragment>;
      case "code":
        return <code key={i}>{node.text}</code>;
      case "strong":
        return <strong key={i}>{renderInline(node.children, nav)}</strong>;
      case "em":
        return <em key={i}>{renderInline(node.children, nav)}</em>;
      case "figure":
        return (
          <FigureChip
            key={i}
            kind={node.kind}
            figureKey={node.key}
            onOpen={nav.onOpen}
          />
        );
      case "link":
        return renderLink(node.href, renderInline(node.children, nav), i, nav);
    }
  });
}

export function Markdown({ blocks, ...nav }: Navigation & { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.type) {
          case "heading": {
            const Tag = `h${block.level}` as "h2" | "h3" | "h4";
            // Section headings are set in display ink, with the scroll-led
            // underline the cosmic chapters carry; smaller heads stay plain
            // mono so the article's outline reads at a glance.
            return block.level === 2 ? (
              <Tag
                key={i}
                id={block.id}
                tabIndex={-1}
                className="cs-display cs-h2"
                data-cs-heading=""
              >
                {renderInline(block.children, nav)}
              </Tag>
            ) : (
              <Tag key={i} id={block.id} tabIndex={-1}>
                {renderInline(block.children, nav)}
              </Tag>
            );
          }
          case "paragraph":
            return <p key={i}>{renderInline(block.children, nav)}</p>;
          case "quote":
            return block.tone === "note" ? (
              <aside key={i} className="jr-note" aria-label="Note">
                <Info size={17} aria-hidden="true" />
                <p>{renderInline(block.children, nav)}</p>
              </aside>
            ) : (
              <blockquote key={i} className="jr-pull">
                <p>{renderInline(block.children, nav)}</p>
              </blockquote>
            );
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{renderInline(item, nav)}</li>
                ))}
              </Tag>
            );
          }
          case "code":
            return (
              <figure key={i} className="jr-code">
                {/* The frame names the language the caption names in words. */}
                <FrameLine
                  className="jr-code-frame"
                  label={block.lang ? `CODE :: ${block.lang}` : "CODE"}
                />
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
                          {renderInline(cell, nav)}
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
                            {renderInline(cell, nav)}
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
