// The cosmic kit (docs/COSMIC.md; SPEC §8 U1): the shared pieces page units
// build their cosmic chrome from. Each component reads only real values
// passed in by its page (T-1..T-7).
export { FrameLine, TraceRow, frameDate } from "./FrameLine";
export { LcdMeter, lcdFill, lcdCells } from "./LcdMeter";
export { PixelNumeral } from "./PixelNumeral";
export { SectionRail } from "./SectionRail";
export { TargetLock } from "./TargetLock";
export { TitleCursor } from "./TitleCursor";
export { Ticker } from "./Ticker";
export { CoverageStrip } from "./CoverageStrip";
export { EmptyPanel, LoadingPanel } from "./EmptyPanel";
export {
  useDecode,
  useScramble,
  DECODE_MS,
  DECODE_TICK_MS,
} from "./useDecode";
export { useLongWordGuard, longestWord } from "./useLongWordGuard";
export { useDitherArrive } from "./useDitherArrive";
export {
  useScrollEngine,
  subscribeScroll,
  kickScroll,
  readScroll,
} from "./motion/scrollEngine";
export type { ScrollSample } from "./motion/scrollEngine";
export { useMotionFrame } from "./motion/useMotionFrame";
export { asciiMeter, meterWords } from "./asciiMeter";
