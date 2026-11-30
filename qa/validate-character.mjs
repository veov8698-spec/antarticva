import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const { validateBytes } = await import("../agent-work/tools/node/node_modules/gltf-validator/module.mjs");
const input = path.resolve(process.argv[2] || "src/assets/character/explorer_new.glb");
const output = path.resolve(process.argv[3] || "qa/output/gltf-validation.json");
const bytes = new Uint8Array(await readFile(input));
const report = await validateBytes(bytes, {
  uri: path.basename(input),
  maxIssues: 1000,
});
await writeFile(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ input, output, issues: report.issues }, null, 2));
if (report.issues.numErrors > 0) process.exitCode = 1;
