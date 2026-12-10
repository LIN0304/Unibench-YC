import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type {
  CardRole,
  FamilyEdge,
  FamilyNode,
  ModelCard,
} from "../../lib/modelCard.types";
import { RELATION_STROKE, familyLayout } from "../../lib/modelCardLayout";
import type {
  FamilyColumn,
  FamilyLayout,
  FamilyPlacedNode,
  FamilyStroke,
  FamilyTreeItem,
} from "../../lib/modelCardLayout";
import { ModelCardLink } from "./ModelCardLink";
import { useInlineSize } from "./McDateline";
import "./mc-diagrams.css";

const ROLE: Record<CardRole, string> = {
  "current-registry": "Current release",
  "historical-comparator": "Historical comparator",
  "base-checkpoint": "Base checkpoint",
  "registry-only": "Registry only",
};

const STROKE_WORDS: Record<FamilyStroke, string> = {
  solid: "configuration or variant",
  dashed: "checkpoint, snapshot, preview or successor",
  dotted: "pricing reference",
  double: "API lifecycle alias",
};

/** A node column is never narrower than this; below it, the list shows. */
const MIN_COLUMN = 136;
/** A lane taken inside the figure is never narrower than this. */
const MIN_LANE = 184;
/** The gutter between node columns, where the edges run. */
const COLUMN_GAP = 48;
/** The diagram frame's inline padding, each side. */
const FRAME_PAD = 20;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** "20 numeric · Current release": the node's own count, never inherited. */
const nodeFacts = (node: FamilyNode) =>
  `${
    node.numeric
      ? `${node.numeric.toLocaleString("en")} numeric`
      : node.cells
        ? "no numeric results"
        : "no imported results"
  } · ${ROLE[node.role]}`;

function Basis({ edge }: { edge: FamilyEdge }) {
  return (
    <span className="mc-fam-basis" data-basis={edge.basis}>
      {edge.basisLabel}
    </span>
  );
}

/** "harness configuration of DeepSeek V4.1 Flash [Release registry]". */
function Relation({
  edge,
  nameOf,
}: {
  edge: FamilyEdge;
  nameOf: (id: string) => string;
}) {
  return (
    <li className="mc-fam-rel" data-stroke={RELATION_STROKE[edge.relation]}>
      <span className="mc-fam-rel-words">
        {edge.label} {nameOf(edge.to)}
      </span>{" "}
      <Basis edge={edge} />
    </li>
  );
}

/**
 * One identity in the diagram: its name (a link to its own card, unless it
 * is this card), its own count and role. The count and role are part of
 * the box a pointer hits, not of the link's name, which stays
 * "<Name> model card".
 */
function Node({
  node,
  relations,
  nameOf,
}: {
  node: FamilyPlacedNode;
  relations: FamilyEdge[];
  nameOf: (id: string) => string;
}) {
  const facts = (
    <span className="mc-fnode-facts" aria-hidden="true">
      {nodeFacts(node)}
    </span>
  );
  return (
    <div
      className="mc-fnode"
      data-node={node.id}
      data-current={node.current || undefined}
      data-zero={node.numeric === 0 || undefined}
    >
      {node.current ? (
        <p className="mc-fnode-self" aria-current="page">
          <span className="mc-fnode-name">{node.name}</span>
          {facts}
        </p>
      ) : (
        <ModelCardLink modelId={node.id} className="mc-fnode-link">
          <span className="mc-fnode-name">{node.name}</span>
          {facts}
        </ModelCardLink>
      )}
      {relations.length > 0 && (
        <ul className="mc-fam-rels" aria-hidden="true">
          {relations.map((edge) => (
            <Relation
              key={`${edge.relation}>${edge.to}`}
              edge={edge}
              nameOf={nameOf}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

interface RailLane {
  width: number;
  gap: number;
  /** "beside": the lane right of the figure, up to the card's edge, is
   * free, so the rail column stands in it; "inside": nothing is free there
   * (the sticky rail travels through it, or the figure already spans the
   * card), so the lane's width is kept at the figure's own right edge. */
  place: "beside" | "inside";
}

/** The card width that opens the rail lane, measured as the shell does. */
const RAIL_MIN = 1180;
/** The gap between the flow and the rail lane when no grid states one. */
const LANE_GAP = 24;

/**
 * An element's border box in viewport px as laid out, without any
 * transform on the element itself. The figure is a scroll-reveal target:
 * while it waits it is scaled about its centre, and a transform reaches
 * no ResizeObserver, so a box read from getBoundingClientRect then would
 * stay wrong. Its parent is left alone by the reveal, so the box is
 * measured from the parent's box and the element's layout offsets.
 */
function layoutBox(el: HTMLElement) {
  const parent = el.parentElement;
  if (!parent) return el.getBoundingClientRect();
  const outer = parent.getBoundingClientRect();
  // Offsets count from the nearest positioned ancestor: the parent itself,
  // or the one the parent shares with the element.
  const left =
    el.offsetParent === parent
      ? outer.left + parent.clientLeft + el.offsetLeft
      : outer.left + el.offsetLeft - parent.offsetLeft;
  const top =
    el.offsetParent === parent
      ? outer.top + parent.clientTop + el.offsetTop
      : outer.top + el.offsetTop - parent.offsetTop;
  return {
    left,
    top,
    right: left + el.offsetWidth,
    bottom: top + el.offsetHeight,
    width: el.offsetWidth,
    height: el.offsetHeight,
  };
}

/**
 * The rail lane for this figure, when the card is wide enough to have one
 * (≥1180). It is read from geometry, not from the shell's markup, so the
 * diagram meets the lane wherever the shell puts the family: the lane is
 * the room right of the figure up to the card body's edge, provided
 * nothing stands in it beside the figure's rows. The sticky rail travels
 * through every row of its grid area, so nodes placed where it runs would
 * slide under its words (Law 2); then, as on a card that opens no rail,
 * the lane's width (the card's own --mc-rail-w, read by the probe) is kept
 * at the figure's right edge and the edges still cross the frame's rule.
 */
function railLane(figure: HTMLElement): RailLane | null {
  const probe = figure.querySelector<HTMLElement>(".mc-fam-lane-probe");
  const root = figure.closest<HTMLElement>(".mc");
  if (!probe || !root || probe.offsetWidth <= 0) return null;
  if (root.getBoundingClientRect().width < RAIL_MIN) return null;
  const body = figure.closest<HTMLElement>(".mc-body");
  const own = layoutBox(figure);
  const gap = body
    ? Math.round(parseFloat(getComputedStyle(body).columnGap) || 0)
    : LANE_GAP;
  const edge = (() => {
    if (body) return body.getBoundingClientRect().right;
    const style = getComputedStyle(root);
    return root.getBoundingClientRect().right - parseFloat(style.paddingRight);
  })();
  const room = Math.round(edge - own.right - gap);
  const occupied = [...(body ?? root).children].some((child) => {
    if (!(child instanceof HTMLElement) || child.contains(figure)) return false;
    const box = child.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height > 0 &&
      box.top < own.bottom &&
      box.bottom > own.top &&
      box.right > own.right + 1 &&
      box.left < edge
    );
  });
  if (!occupied && room >= MIN_LANE)
    return { width: room, gap, place: "beside" };
  return { width: Math.round(probe.offsetWidth), gap, place: "inside" };
}

interface EdgePath {
  key: string;
  d: string;
  stroke: FamilyStroke;
}

/** Pitch between edges running side by side through one pass. */
const PASS_LANE = 6;

/**
 * Edges between measured node boxes. Each side of a node spreads the edges
 * it receives over its middle, ordered by where they come from, so parallel
 * relations (a configuration that also takes its partner's rates) run side
 * by side instead of on top of each other. An edge that skips a column runs
 * straight through the pass held open for it there, so it never passes
 * behind a node it does not join.
 */
function edgePaths(root: HTMLElement, layout: FamilyLayout): EdgePath[] {
  const origin = root.getBoundingClientRect();
  // Client rects include the scroll reveal's zoom on the figure, which no
  // ResizeObserver reports: divide it out, so the edges are drawn in the
  // diagram's own untransformed pixels, the space the SVG is laid out in,
  // and stay on their nodes whenever they were measured.
  const kx = root.offsetWidth > 0 ? origin.width / root.offsetWidth || 1 : 1;
  const ky = root.offsetHeight > 0 ? origin.height / root.offsetHeight || 1 : 1;
  const local = (r: DOMRect) => ({
    left: (r.left - origin.left) / kx,
    right: (r.right - origin.left) / kx,
    top: (r.top - origin.top) / ky,
    bottom: (r.bottom - origin.top) / ky,
    mid: (r.top - origin.top + r.height / 2) / ky,
    height: r.height / ky,
  });
  const boxes = new Map<string, ReturnType<typeof local>>();
  for (const el of root.querySelectorAll<HTMLElement>(".mc-fnode"))
    boxes.set(el.dataset.node!, local(el.getBoundingClientRect()));
  const passes = new Map<string, ReturnType<typeof local>>();
  for (const el of root.querySelectorAll<HTMLElement>(".mc-fam-pass"))
    passes.set(el.dataset.pass!, local(el.getBoundingClientRect()));
  const box = (id: string) => boxes.get(id)!;
  const routes = layout.routes
    .map((route, index) => ({ route, index }))
    .filter(
      ({ route }) =>
        boxes.has(route.edge.from) &&
        boxes.has(route.edge.to) &&
        route.via.every((v) => passes.has(`${v.column}:${v.pass}`)),
    );

  // Lanes through each pass, ordered by the height of the ends they join,
  // so edges through one gap do not cross inside it.
  const laneY = new Map<string, number>();
  for (const column of layout.columns)
    column.passes.forEach((pass, p) => {
      const key = `${column.index}:${p}`;
      const gap = passes.get(key);
      if (!gap) return;
      const through = routes
        .filter(({ index }) => pass.routes.includes(index))
        .sort(
          (a, b) =>
            box(a.route.edge.from).mid +
              box(a.route.edge.to).mid -
              box(b.route.edge.from).mid -
              box(b.route.edge.to).mid ||
            a.route.lane - b.route.lane ||
            a.index - b.index,
        );
      through.forEach(({ index }, i) =>
        laneY.set(
          `${index}@${key}`,
          gap.mid + (i - (through.length - 1) / 2) * PASS_LANE,
        ),
      );
    });
  const viaY = (index: number, v: { column: number; pass: number }) =>
    laneY.get(`${index}@${v.column}:${v.pass}`)!;

  type End = {
    key: string;
    node: string;
    side: "left" | "right";
    /** The height of the next point along the edge, for ordering. */
    toward: number;
    lane: number;
  };
  const ends: End[] = [];
  routes.forEach(({ route, index }) => {
    const { from, to } = route.edge;
    const key = `${index}`;
    const first = route.via[0];
    const last = route.via[route.via.length - 1];
    const fromToward = first ? viaY(index, first) : box(to).mid;
    const toToward = last ? viaY(index, last) : box(from).mid;
    const rightward = route.fromColumn < route.toColumn;
    const within = route.kind === "within";
    ends.push({
      key: `${key}a`,
      node: from,
      side: within || !rightward ? "left" : "right",
      toward: fromToward,
      lane: route.lane,
    });
    ends.push({
      key: `${key}b`,
      node: to,
      side: within || rightward ? "left" : "right",
      toward: toToward,
      lane: route.lane,
    });
  });
  const y = new Map<string, number>();
  const groups = new Map<string, End[]>();
  for (const end of ends) {
    const k = `${end.node}|${end.side}`;
    groups.set(k, [...(groups.get(k) ?? []), end]);
  }
  for (const list of groups.values()) {
    list.sort(
      (a, b) =>
        a.toward - b.toward || a.lane - b.lane || a.key.localeCompare(b.key),
    );
    const b = box(list[0].node);
    const span = Math.min(b.height * 0.6, Math.max(0, list.length - 1) * 5);
    list.forEach((end, i) =>
      y.set(
        end.key,
        b.mid +
          (list.length > 1 ? -span / 2 + (span * i) / (list.length - 1) : 0),
      ),
    );
  }
  // A curve that leaves and arrives level, as every edge here does.
  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = (x2 - x1) / 2;
    return ` C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  };
  let within = 0;
  return routes.map(({ route, index }) => {
    const a = box(route.edge.from);
    const b = box(route.edge.to);
    const y1 = y.get(`${index}a`)!;
    const y2 = y.get(`${index}b`)!;
    let d: string;
    if (route.kind === "within") {
      // Same column: a bracket out into the gutter on the left, clear of
      // the frame's rule (a cubic reaches three quarters of its bulge).
      const bulge = 12 + (within++ % 3) * 6;
      const x1 = a.left;
      const x2 = b.left;
      d = `M${x1},${y1} C${x1 - bulge},${y1} ${x2 - bulge},${y2} ${x2},${y2}`;
    } else {
      const rightward = route.fromColumn < route.toColumn;
      let x = rightward ? a.right : a.left;
      let at = y1;
      d = `M${x},${at}`;
      for (const v of route.via) {
        const gap = passes.get(`${v.column}:${v.pass}`)!;
        const lane = viaY(index, v);
        const enter = rightward ? gap.left : gap.right;
        const exit = rightward ? gap.right : gap.left;
        d += `${curve(x, at, enter, lane)} L${exit},${lane}`;
        x = exit;
        at = lane;
      }
      d += curve(x, at, rightward ? b.left : b.right, y2);
    }
    return {
      key: `${route.edge.from}>${route.edge.relation}>${route.edge.to}`,
      d,
      stroke: route.stroke,
    };
  });
}

/** The gap held open at `index` of a column for edges that skip it. */
function Passes({ column, index }: { column: FamilyColumn; index: number }) {
  return (
    <>
      {column.passes.map((pass, p) =>
        pass.index === index ? (
          <div
            key={p}
            className="mc-fam-pass"
            data-pass={`${column.index}:${p}`}
            aria-hidden="true"
            style={{ height: 4 + (pass.routes.length - 1) * PASS_LANE }}
          />
        ) : null,
      )}
    </>
  );
}

/** The indented list: the same family in words, each relation once. */
function Tree({
  item,
  linked,
  nameOf,
}: {
  item: FamilyTreeItem;
  linked: boolean;
  nameOf: (id: string) => string;
}) {
  const { node } = item;
  const name: ReactNode =
    node.current || !linked ? (
      <span className="mc-fam-item-name">{node.name}</span>
    ) : (
      <ModelCardLink modelId={node.id} className="mc-fam-item-link" />
    );
  return (
    <li
      className="mc-fam-item"
      data-current={node.current || undefined}
      data-zero={node.numeric === 0 || undefined}
    >
      <p className="mc-fam-item-line">
        {name}
        {node.current && <span className="mc-fam-item-this"> (this card)</span>}
        <span className="sr-only">: </span>
        <span className="mc-fam-item-facts">{nodeFacts(node)}</span>
      </p>
      {item.edges.length > 0 && (
        <ul className="mc-fam-item-rels">
          {item.edges.map((edge) => (
            <li
              key={`${edge.from}>${edge.relation}>${edge.to}`}
              data-stroke={RELATION_STROKE[edge.relation]}
            >
              {/* Worded from this entry's side: every edge is printed once. */}
              {edge.from === node.id
                ? `${edge.label} ${nameOf(edge.to)}`
                : `${nameOf(edge.from)}: ${edge.label} ${nameOf(edge.to)}`}{" "}
              <Basis edge={edge} />
            </li>
          ))}
        </ul>
      )}
      {item.children.length > 0 && (
        <ul className="mc-fam-tree">
          {item.children.map((child) => (
            <Tree
              key={child.node.id}
              item={child}
              linked={linked}
              nameOf={nameOf}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The family: identities related to this one by typed, recorded relations
 * only (release registry, pricing ledger, API docs, curated lineage).
 * Earlier identities stand to the left, configurations and variants to the
 * right; the current card is amber. Each node shows its own count, because
 * scores never transfer along these lines. Wide cards draw the columns
 * with typed edges; when the card is wide enough for its rail lane (≥1180)
 * the rightmost column (configurations and variants) stands beyond the
 * frame's right rule and its edges cross it (B7): in the lane itself when
 * nothing else stands there beside the figure, otherwise in a lane of the
 * same kind kept at the figure's right edge, clear of the sticky rail.
 * Narrow cards show the indented list, which is always in the DOM for
 * screen readers.
 */
export function McFamily({ card }: { card: ModelCard }) {
  const { nodes, edges, providerIndex } = card.family;
  const layout = useMemo(() => familyLayout(nodes, edges), [nodes, edges]);
  const figureRef = useRef<HTMLElement>(null);
  const diagramRef = useRef<HTMLDivElement>(null);
  const width = useInlineSize(figureRef);
  const [rail, setRail] = useState<RailLane | null>(null);
  const [paths, setPaths] = useState<EdgePath[]>([]);

  const columns = layout.columns.length;
  const need = (count: number) =>
    count * MIN_COLUMN + Math.max(0, count - 1) * COLUMN_GAP;
  const fits = (space: number, count: number) => space >= need(count);
  // The rail column leaves the frame when the lane is open and the other
  // columns still fit; otherwise every column stays inside the frame, and
  // below that the list shows. Beside, the lane is the card's own track.
  // Inside, it is taken from the figure: no wider than the lane token, and
  // no wider than an equal share (MIN_LANE at least), so the frame's
  // columns are never squeezed to widen it.
  const share =
    (width - FRAME_PAD - (columns - 1) * COLUMN_GAP) / Math.max(1, columns);
  const laneWidth = !rail
    ? 0
    : rail.place === "beside"
      ? rail.width
      : Math.floor(
          Math.min(
            rail.width,
            Math.max(MIN_LANE, share),
            width - FRAME_PAD - (columns - 1) * (MIN_COLUMN + COLUMN_GAP),
          ),
        );
  // Beside, the frame's columns share the figure less its left padding and
  // the half of the last column gap that stays inside the frame's rule; the
  // other half is the lane's own gap.
  const railed = Boolean(
    !layout.isolated &&
      width > 0 &&
      rail &&
      layout.railColumn !== null &&
      (rail.place === "beside"
        ? fits(width - FRAME_PAD - (COLUMN_GAP - rail.gap), columns - 1)
        : laneWidth >= MIN_LANE),
  );
  // Where the card opens its rail lane, the family is drawn only with its
  // right column in the lane (B7); if the lane cannot be made, the list
  // shows, never a diagram that silently keeps every column in the frame.
  const breaks = Boolean(rail) && layout.railColumn !== null;
  const drawn =
    !layout.isolated &&
    width > 0 &&
    (breaks ? railed : fits(width - 2 * FRAME_PAD, columns));

  // Whether the rail lane is open, and how wide, is read from the card's
  // own geometry and tokens, so the diagram meets the lane exactly wherever
  // the shell puts it; the edges then follow wherever the nodes landed.
  useLayoutEffect(() => {
    const figure = figureRef.current;
    if (!figure) return;
    const read = () => {
      const next = railLane(figure);
      setRail((previous) =>
        previous?.width === next?.width &&
        previous?.gap === next?.gap &&
        previous?.place === next?.place
          ? previous
          : next,
      );
    };
    read();
    // A reveal's end changes no size, so no ResizeObserver hears of it:
    // read the lane again then, as the figure finally stands.
    figure.addEventListener("animationend", read);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(figure);
    return () => {
      observer?.disconnect();
      figure.removeEventListener("animationend", read);
    };
  }, []);

  useLayoutEffect(() => {
    const root = diagramRef.current;
    const figure = figureRef.current;
    if (!drawn || !root) {
      setPaths([]);
      return;
    }
    const draw = () => setPaths(edgePaths(root, layout));
    draw();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
    observer?.observe(root);
    // The figure's own reveal (and any inside it) ends without a resize.
    figure?.addEventListener("animationend", draw);
    document.fonts?.ready.then(draw).catch(() => undefined);
    return () => {
      observer?.disconnect();
      figure?.removeEventListener("animationend", draw);
    };
  }, [drawn, layout, rail]);

  const nameById = new Map(nodes.map((n) => [n.id, n.name]));
  const nameOf = (id: string) => nameById.get(id) ?? id;
  const current = nodes.find((n) => n.current);
  const inFamily = new Set(nodes.map((n) => n.id));
  const others = providerIndex.filter((entry) => !inFamily.has(entry.id));
  const strokes = [...new Set(layout.routes.map((r) => r.stroke))];
  const grouped = new Set(
    layout.columns.flatMap((col) => col.groups.flatMap((g) => g.ids)),
  );

  return (
    <section
      className="mc-section mc-family-section"
      aria-labelledby="mc-h-family"
    >
      <h2 className="mc-section-head" id="mc-h-family">
        Family
      </h2>
      <figure
        ref={figureRef}
        className="mc-family"
        data-mode={drawn ? "diagram" : "list"}
        data-isolated={layout.isolated || undefined}
        data-rail={railed && rail ? rail.place : undefined}
        style={
          railed && rail
            ? ({
                "--mc-fam-rail-w": `${laneWidth}px`,
                "--mc-fam-rail-gap": `${rail.gap}px`,
              } as CSSProperties)
            : undefined
        }
      >
        {layout.isolated ? (
          <div className="mc-family-alone">
            {current && (
              <Node
                node={{
                  ...current,
                  column: 0,
                  depth: 0,
                  parentId: null,
                  below: false,
                }}
                relations={[]}
                nameOf={nameOf}
              />
            )}
            <p className="mc-family-none">
              No recorded relation. Nothing is inferred from the name.
            </p>
          </div>
        ) : (
          drawn && (
            <div
              ref={diagramRef}
              className="mc-family-diagram"
              style={
                {
                  "--mc-fam-gap": `${COLUMN_GAP}px`,
                  gridTemplateColumns:
                    railed && rail
                      ? `repeat(${columns - 1}, minmax(0, 1fr)) ${laneWidth}px`
                      : `repeat(${columns}, minmax(0, 1fr))`,
                } as CSSProperties
              }
            >
              <svg
                className="mc-fam-edges"
                aria-hidden="true"
                focusable="false"
              >
                {paths.map((path) =>
                  path.stroke === "double" ? (
                    <g
                      key={path.key}
                      className="mc-fam-edge"
                      data-stroke="double"
                    >
                      <path d={path.d} />
                      <path className="mc-fam-edge-core" d={path.d} />
                    </g>
                  ) : (
                    <path
                      key={path.key}
                      className="mc-fam-edge"
                      data-stroke={path.stroke}
                      d={path.d}
                    />
                  ),
                )}
              </svg>
              {layout.columns.map((column) => (
                <div
                  key={column.index}
                  className="mc-fam-col"
                  data-rail={
                    column.index === layout.railColumn ? "" : undefined
                  }
                  data-current={
                    column.index === layout.currentColumn ? "" : undefined
                  }
                >
                  {column.nodes.map((node, index) => {
                    const group = column.groups.find(
                      (g) => g.ids[0] === node.id,
                    );
                    if (grouped.has(node.id) && !group) return null;
                    return (
                      <Fragment key={node.id}>
                        <Passes column={column} index={index} />
                        {group ? (
                          <div className="mc-fam-group">
                            <ul
                              className="mc-fam-rels mc-fam-group-rels"
                              aria-hidden="true"
                            >
                              <li className="mc-fam-group-each">
                                Each of these {group.ids.length}:
                              </li>
                              {group.relations.map((edge) => (
                                <Relation
                                  key={`${edge.relation}>${edge.to}`}
                                  edge={edge}
                                  nameOf={nameOf}
                                />
                              ))}
                            </ul>
                            {group.ids.map((id) => (
                              <Node
                                key={id}
                                node={column.nodes.find((n) => n.id === id)!}
                                relations={[]}
                                nameOf={nameOf}
                              />
                            ))}
                          </div>
                        ) : (
                          <Node
                            node={node}
                            relations={layout.outgoing[node.id] ?? []}
                            nameOf={nameOf}
                          />
                        )}
                      </Fragment>
                    );
                  })}
                  <Passes column={column} index={column.nodes.length} />
                </div>
              ))}
            </div>
          )
        )}
        {!layout.isolated && (
          <ul
            className="mc-fam-tree mc-fam-list"
            aria-label={`${card.identity.name} and ${plural(nodes.length - 1, "related identity", "related identities")}`}
          >
            <Tree item={layout.tree} linked={!drawn} nameOf={nameOf} />
          </ul>
        )}
        {/* Sized by the card's rail-lane token (see railLane). */}
        <span className="mc-fam-lane-probe" aria-hidden="true" />
        <figcaption className="mc-fam-caption">
          <strong className="mc-fam-never">
            Scores never transfer along these lines.
          </strong>{" "}
          {layout.isolated
            ? "No registry, pricing, API or curated relation links this identity to another."
            : "Each identity keeps only its own results; relations are recorded, never inferred from names."}
          {strokes.length > 0 && drawn && (
            <span className="mc-fam-legend" aria-hidden="true">
              {strokes.map((stroke) => (
                <span key={stroke} className="mc-fam-key">
                  <svg
                    width="28"
                    height="8"
                    viewBox="0 0 28 8"
                    focusable="false"
                  >
                    {stroke === "double" ? (
                      <g className="mc-fam-edge" data-stroke="double">
                        <path d="M1,4 H27" />
                        <path className="mc-fam-edge-core" d="M1,4 H27" />
                      </g>
                    ) : (
                      <path
                        className="mc-fam-edge"
                        data-stroke={stroke}
                        d="M1,4 H27"
                      />
                    )}
                  </svg>{" "}
                  {STROKE_WORDS[stroke]}
                </span>
              ))}
            </span>
          )}
        </figcaption>
      </figure>
      {others.length > 0 && (
        <nav
          className="mc-fam-index"
          aria-label={`Other ${card.identity.provider} identities`}
        >
          <p className="mc-fam-index-title">
            Other {card.identity.provider} identities ·{" "}
            <span className="mc-fam-index-note">navigation, not lineage</span>
          </p>
          <ul>
            {others.map((entry) => (
              <li key={entry.id}>
                <ModelCardLink
                  modelId={entry.id}
                  className="mc-fam-index-link"
                />
                <span className="mc-fam-index-count">
                  {" "}
                  · {entry.numeric.toLocaleString("en")} numeric
                </span>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </section>
  );
}
