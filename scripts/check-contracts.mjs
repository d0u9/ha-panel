import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const local = fileURLToPath(new URL("../contracts/homedash/", import.meta.url));
const optional = process.argv[2] === "--if-configured";
const upstream = optional
  ? process.env.HOMEDASH_GLANCE_ROOT
  : process.argv[2] || process.env.HOMEDASH_GLANCE_ROOT;
if (optional && !upstream) process.exit(0);
if (!upstream)
  throw new Error("Supply the homedash-glance checkout path or set HOMEDASH_GLANCE_ROOT.");

function read(root, file) {
  const value = readFileSync(join(root, file), "utf8");
  return file.endsWith(".json") ? JSON.parse(value) : value;
}

function files(root, kind) {
  return readdirSync(join(root, kind), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)));
}

const different = [];
const source = join(upstream, "contracts");
for (const kind of readdirSync(local, { withFileTypes: true }).filter((entry) =>
  entry.isDirectory(),
)) {
  const own = files(local, kind.name);
  const other = files(source, kind.name);
  const names = new Set([...own, ...other]);
  for (const name of names) {
    if (
      !own.includes(name) ||
      !other.includes(name) ||
      !isDeepStrictEqual(read(local, name), read(source, name))
    ) {
      different.push(name);
    }
  }
}
if (different.length) throw new Error(`HomeDash contracts differ: ${different.join(", ")}`);
