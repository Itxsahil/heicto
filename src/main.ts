import "./ui/styles.css";
import { App } from "./app/App";

function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app element");

if (!webglAvailable()) {
  root.innerHTML = "";
  const msg = document.createElement("div");
  msg.className = "fatal";
  msg.textContent = "MYTHOS needs WebGL, which this browser or device doesn't offer. Try a recent Chrome, Edge, Firefox or Safari.";
  root.append(msg);
} else {
  try {
    new App(root);
  } catch (err) {
    console.error(err);
    const msg = document.createElement("div");
    msg.className = "fatal";
    msg.textContent = `The game failed to start: ${err instanceof Error ? err.message : String(err)}`;
    root.append(msg);
  }
}
