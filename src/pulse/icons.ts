/* Company marks for the ink of a picture: drawn once, in one tone, and kept. */
import { markUrl } from "../components/CompanyMark";

const SIZE = 96;
const kept = new Map<string, HTMLCanvasElement | "none" | null>();
const heard = new Set<() => void>();
/** Told when a mark has arrived and the ink should be drawn again. */
export const onIcons = (tell: () => void) => {
  heard.add(tell);
  return () => void heard.delete(tell);
};
export function iconOf(maker: string) {
  const known = kept.get(maker);
  if (known !== undefined) return known;
  const url = markUrl(maker);
  kept.set(maker, url ? null : "none");
  if (!url || typeof Image === "undefined") return url ? null : "none";
  const image = new Image(SIZE, SIZE);
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const g = canvas.getContext("2d")!;
    g.drawImage(image, 0, 0, SIZE, SIZE);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#faf7f4";
    g.fillRect(0, 0, SIZE, SIZE);
    kept.set(maker, canvas);
    for (const tell of heard) tell();
  };
  image.src = url;
  return null;
}
