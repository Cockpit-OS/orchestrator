import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { materializePublishManifest, prepareBundledPackage } from "./prepare-bundled-package.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { values } = parseArgs({
  options: { output: { type: "string" }, daemons: { type: "string" }, "provider-packs": { type: "string" } },
});
if (!values.output) throw new Error("Specify a new --output package directory");
const output = resolve(values.output);
if (existsSync(output)) throw new Error("Choose a new package output directory");
const daemons = values.daemons && resolve(values.daemons);
const providerPacks = values["provider-packs"] && resolve(values["provider-packs"]);
if (Boolean(daemons) !== Boolean(providerPacks)) {
  throw new Error("Release assembly requires both daemon and provider-pack artifacts");
}
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const hash = (path) => "sha256:" + createHash("sha256").update(readFileSync(path)).digest("hex");
const run = (command, args, cwd = root) =>
  execFileSync(command, args, { cwd, stdio: "inherit" });
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const revision = git("rev-parse", "HEAD");
if (git("status", "--porcelain", "--untracked-files=normal")) {
  throw new Error("Build the runtime from a clean fork checkout");
}

const runner = "@cockpit-orchestrator/orchestrator-runner";
const backend = "@cockpit-orchestrator/server";
const cli = "cockpit-orchestrator";
const catalog = "@cockpit-orchestrator/teams-catalog";
const runnerFolder = "packages/orchestrator-runner";
const runnerDist = join(root, runnerFolder, "dist");
const runnerRelease = join(root, runnerFolder, "scripts/stage-release-runner-binaries.mjs");
const pnpm = (...args) => run("pnpm", args);
const scratch = mkdtempSync(join(realpathSync(tmpdir()), "cockpit-orchestrator-pack-"));
const archives = mkdtempSync(join(dirname(output), ".orchestrator-packages-"));
try {
  const publishPaths = readJson(join(root, "scripts/release-package-manifest.json"));
  const packages = new Map(publishPaths.map(({ dir }) => {
    const manifest = readJson(join(root, dir, "package.json"));
    return [manifest.name, { dir, manifest }];
  }));
  const closure = new Map();
  function include(name) {
    if (closure.has(name)) return;
    const entry = packages.get(name);
    if (!entry) throw new Error(`Missing fork workspace package ${name}`);
    closure.set(name, entry);
    for (const section of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      for (const dependency of Object.keys(entry.manifest[section] ?? {})) {
        if (dependency.startsWith("@cockpit-orchestrator/")) include(dependency);
      }
    }
  }
  for (const name of [cli, backend, catalog]) include(name);

  // tsc leaves deleted and renamed modules in dist. Only clear packages built by this assembly.
  for (const { dir } of closure.values()) {
    rmSync(join(root, dir, "dist"), { recursive: true, force: true });
  }

  // Use a fresh runner dist so a native build can't inherit a multi-platform manifest.
  rmSync(runnerDist, { recursive: true, force: true });
  pnpm("--filter", runner, "run", "build:typescript");
  if (daemons && providerPacks) {
    run(process.execPath, [runnerRelease, "assemble-daemons", daemons, revision, providerPacks]);
  } else {
    pnpm("--filter", runner, "run", "build:binary");
    const target = `${process.platform}-${process.arch}`;
    const releasePath = join(scratch, target);
    const bin = join(runnerDist, "bin");
    run(process.execPath, [runnerRelease, "record", revision, target, join(bin, "orchestrator-runnerd"), releasePath]);
    const path = `${target}/orchestrator-runnerd`;
    mkdirSync(join(bin, target));
    cpSync(join(releasePath, "orchestrator-runnerd"), join(bin, path));
    writeJson(join(bin, "release-manifest.json"), {
      schema: "orchestrator.runner.release-binaries.v1",
      sourceRevision: revision,
      platforms: { [target]: { path, sha256: hash(join(bin, path)) } },
    });
  }
  pnpm("--filter", backend + "^...", "--filter", catalog + "...", "--filter", "!" + runner, "run", "build");
  pnpm("--filter", backend, "run", "build:backend");
  pnpm("--filter", cli, "run", "build");

  const artifacts = [];
  for (const [name, { dir, manifest }] of closure) {
    const stage = mkdtempSync(join(scratch, "package-"));
    const cliManifest = join(stage, "package.json");
    if (name === cli) run(process.execPath, [join(root, "scripts/generate-npm-package-json.mjs"), "--output", cliManifest]);
    const publish = materializePublishManifest(name === cli ? readJson(cliManifest) : manifest);
    for (const section of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      for (const dependency of Object.keys(publish[section] ?? {})) {
        const entry = closure.get(dependency);
        if (entry) publish[section][dependency] = entry.manifest.version;
      }
    }
    delete publish.scripts;
    delete publish.devDependencies;
    const releaseSkills = ["server", "packages/adapters/claude-local", "packages/adapters/codex-local"].includes(dir);
    publish.files = publish.files.filter((file) => file !== "skills" || releaseSkills || existsSync(join(root, dir, file)));
    for (const file of publish.files) {
      const source = releaseSkills && file === "skills" ? join(root, "skills") : join(root, dir, file);
      cpSync(source, join(stage, file), { recursive: true });
    }
    for (const file of ["LICENSE", "PROVENANCE.md"]) cpSync(join(root, file), join(stage, file));
    if (name === cli) cpSync(join(root, dir, "README.md"), join(stage, "README.md"));
    publish.files.push("PROVENANCE.md");
    writeJson(cliManifest, publish);
    const destination = publish.bundleDependencies?.length ? stage + "-bundled" : stage;
    if (destination !== stage) {
      prepareBundledPackage(stage, destination, { sourceRoot: root });
    }
    const result = execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", archives], {
      cwd: destination, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    });
    const [{ filename }] = JSON.parse(result);
    if (filename !== basename(filename)) throw new Error("Unexpected npm archive path");
    artifacts.push({ name, file: filename, sha256: hash(join(archives, filename)) });
  }
  writeJson(join(archives, "manifest.json"), { revision, packages: artifacts });
  renameSync(archives, output);
} finally {
  rmSync(scratch, { recursive: true, force: true });
  rmSync(archives, { recursive: true, force: true });
}
