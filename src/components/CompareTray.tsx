import { ArrowRight, GitCompareArrows, X } from "lucide-react";
import { byId } from "../lib/catalog";
import { domainColor } from "./CapabilityMap";

/**
 * Workspaces that never show the tray: the Comparison lab itself, and the
 * instrument views, which have no catalog records to collect.
 */
const hiddenOn = [
  "compare",
  "continuum",
  "live",
  "frontier",
  "dashboard",
  "models",
  "monitor",
  "model",
];

/**
 * The records collected for the Comparison lab, docked at the foot of the
 * catalog workspaces. `view` is App's View union, which is a set of strings.
 */
export function CompareTray(p: {
  compared: string[];
  view: string;
  onRemove: (id: string) => void;
  onClear: () => void;
  onOpen: () => void;
}) {
  if (!p.compared.length || hiddenOn.includes(p.view)) return null;
  return (
    <div className="compare-tray">
      <div className="compare-tray-label">
        <GitCompareArrows size={17} />
        <strong>{p.compared.length} selected</strong>
        <span> / 6</span>
      </div>
      <div className="compare-items">
        {p.compared.map((id) => (
          <div className="compare-item" key={id}>
            <span
              className="legend-dot"
              style={{
                background: domainColor(
                  byId.get(id)!.classification.primaryDomain,
                ),
              }}
            />
            <span>{byId.get(id)?.name}</span>
            <button
              aria-label={`Remove ${byId.get(id)?.name} from comparison`}
              onClick={() => p.onRemove(id)}
            >
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
      <button className="text-button" onClick={p.onClear}>
        Clear
      </button>
      <button className="button primary small" onClick={p.onOpen}>
        Compare selected <ArrowRight size={13} />
      </button>
    </div>
  );
}
