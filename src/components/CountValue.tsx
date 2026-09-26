import { useCountUp } from "../lib/motion";

/** A number that counts up once when it first scrolls into view. */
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
  return (
    <Tag
      className={className}
      ref={(node: HTMLElement | null) => {
        ref.current = node;
      }}
    >
      {numeric ? shown.toLocaleString("en") : label}
    </Tag>
  );
}
