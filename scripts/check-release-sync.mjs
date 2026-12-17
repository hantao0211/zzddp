import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Read-only check for a production release. Packaging and local previews remain offline.
const cwd = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, {cwd, encoding:"utf8"}).trim();
const commit = git("rev-parse", "--verify", "HEAD");
if (git("status", "--porcelain", "--untracked-files=all")) {
  throw new Error("Uncommitted files in the release checkout. Review them before publishing.");
}
const branch = "refs/heads/main";
const [remote, ref] = git("ls-remote", "--exit-code", "origin", branch).split(/\s+/);
if (ref !== branch || remote !== commit) {
  throw new Error("Release HEAD does not match GitHub main. Reconcile and push before publishing.");
}
console.log("Verified release commit", commit);
