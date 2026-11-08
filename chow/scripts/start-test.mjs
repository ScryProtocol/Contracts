// The built Worker on the test port: the one tests/local-http.mjs calls (CHOW_PORT, else 5174), so the port is
// decided in one place for both sides. Anything after the script name goes to wrangler (--var NAME:value, …).
import { spawnSync } from "node:child_process";
import { port } from "../tests/local-http.mjs";

const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["start", "--", "--port", port, ...process.argv.slice(2)], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
