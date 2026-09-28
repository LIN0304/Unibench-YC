import { useCountUp } from "../lib/motion";

/**
 * A number that counts up once when it first scrolls into view, and travels
 * to a new value when it changes. The moving figure is presentation only:
 * assistive technology reads the exact value, never an intermediate count.
 */
export function CountValue({
  value,
  className,
  as: Tag = "div",
  from = 0,
}: {
  value: string | number;
  className?: string;
  as?: "div" | "strong" | "span";
  /** Where the count starts; a display numeral starts at 10, never at "0". */
  from?: number;
}) {
  const target =
    typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  const numeric = Number.isFinite(target);
  const [ref, shown] = useCountUp(numeric ? target : 0, 900, from);
  const label = typeof value === "number" ? value.toLocaleString("en") : value;
  const settled = !numeric || shown === target;
  return (
    <Tag
      className={className}
      data-count={settled ? "settled" : "counting"}
      ref={(node: HTMLElement | null) => {
        ref.current = node;
      }}
    >
      {numeric ? (
        <>
          <span aria-hidden="true">{shown.toLocaleString("en")}</span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        label
      )}
    </Tag>
  );
}
