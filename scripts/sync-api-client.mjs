#!/usr/bin/env node
/* Copies the typed API client from the Waqti monorepo into vendor/api-client.
   Usage:
     node scripts/sync-api-client.mjs [path-to-workforce-management]   copy and record the commit
     node scripts/sync-api-client.mjs --check                          compare with GitHub main (needs gh)
   The client has no dependencies, so the same files run in React Native. */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FILES = ["index.ts", "types.ts"];
const dest = new URL("../vendor/api-client/", import.meta.url).pathname;

if (process.argv[2] === "--check") {
  let diff = 0;
  for (const f of FILES) {
    const remote = execSync(`gh api -H "Accept: application/vnd.github.raw" repos/omarjabloun-hub/workforce-management/contents/packages/api-client/src/${f}`, { encoding: "utf8" });
    if (remote !== readFileSync(join(dest, f), "utf8")) {
      console.log(`${f} differs from workforce-management main`);
      diff++;
    }
  }
  process.exit(diff ? 1 : 0);
}

const repo = process.argv[2] ?? "../workforce-management";
for (const f of FILES) writeFileSync(join(dest, f), readFileSync(join(repo, "packages/api-client/src", f)));
writeFileSync(join(dest, "SOURCE_COMMIT"), execSync("git rev-parse HEAD", { cwd: repo, encoding: "utf8" }));
console.log("vendor/api-client updated");
