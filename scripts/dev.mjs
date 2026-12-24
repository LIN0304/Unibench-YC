import { spawn } from "node:child_process";
import process from "node:process";

const children = [
  spawn("cargo", ["run", "--quiet", "--release", "-p", "unibench", "--", "serve", "--port", "4318"], { stdio: "inherit" }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "4317", "--strictPort"], { stdio: "inherit" }),
];
let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  const timeout = setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
    process.exit(code);
  }, 1500);
  timeout.unref();
  Promise.all(children.map((child) => child.exitCode !== null ? Promise.resolve() : new Promise((resolve) => child.once("exit", resolve)))).then(() => process.exit(code));
};
for (const child of children) {
  child.on("error", (error) => {
    console.error(error.code === "ENOENT" && error.path === "cargo"
      ? "The local service needs Rust (cargo); npm run dev:ui serves the interface alone."
      : error.message);
    stop(1);
  });
  child.on("exit", (code, signal) => { if (!stopping) stop(signal ? 1 : (code ?? 1)); });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
