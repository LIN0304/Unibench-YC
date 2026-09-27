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
}: {
  value: string | number;
  className?: string;
  as?: "div" | "strong" | "span";
}) {
  const target =
    typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  const numeric = Number.isFinite(target);
  const [ref, shown] = useCountUp(numeric ? target : 0);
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
