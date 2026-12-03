import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Source examples may use loopback, wildcard binds and RFC 5737 documentation addresses.
export function deploymentFindings(text) {
  const findings = [];
  for (const [index, line] of text.split("\n").entries()) {
    const addresses = line.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/gu) || [];
    for (const address of addresses) {
      const octets = address.split(".").map(Number);
      if (octets.some(value => value > 255)) continue;
      const [a, b, c] = octets;
      const example = a === 127 || address === "0.0.0.0" || address === "255.255.255.255"
        || (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100)
        || (a === 203 && b === 0 && c === 113);
      if (!example) findings.push({ line: index + 1, reason: "Deployment IP must come from private configuration" });
    }
    if (/\/home\/(?!USER(?:\/|\b)|<)[a-z_][a-z0-9_-]*\//iu.test(line)) {
      findings.push({ line: index + 1, reason: "Personal home directory must come from deployment configuration" });
    }
  }
  return findings;
}

export function checkPublicConfig(root = process.cwd()) {
  root = resolve(root);
  let files;
  try {
    if (execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() !== root) throw new Error("archive");
    files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  } catch {
    const excluded = new Set([".git", ".local", ".openai", ".next", "node_modules", "out", "dist", "coverage", "test-results", "playwright-report"]);
    const walk = directory => readdirSync(join(root, directory), { withFileTypes: true }).flatMap(entry => {
      if (entry.isSymbolicLink() || excluded.has(entry.name)) return [];
      const name = join(directory, entry.name);
      return entry.isDirectory() ? walk(name) : [name];
    });
    files = walk("");
  }
  const findings = [];
  for (const file of new Set(files)) {
    const path = join(root, file);
    if (!existsSync(path) || !lstatSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    if (bytes.includes(0)) continue;
    for (const finding of deploymentFindings(bytes.toString("utf8"))) findings.push({ file, ...finding });
  }
  for (const finding of findings) console.error(`${finding.file}:${finding.line}: ${finding.reason}`);
  if (findings.length) throw new Error(`Public configuration check found ${findings.length} issue(s)`);
  console.log("Public configuration check passed (deployment addresses and home paths)");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) checkPublicConfig(process.argv[2]);
