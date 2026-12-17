import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const project = fileURLToPath(new URL("..", import.meta.url));
const sources = join(project, "release", "notices");
const noticeRoot = "Third-Party Notices";
const framework = "Frameworks/Electron Framework.framework/Versions/A";
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const sha = (path) => digest(readFileSync(path));
const serialize = (data) => `${JSON.stringify(data, null, 2)}\n`;
const check = (condition, message) => { if (!condition) throw new Error(message); };
const conventionalNotice = /^(?:licen[cs]es?|unlicense|copying|copyrights?|ofl|notices?|third[-_ ]party[-_ ]notices?)(?:$|[_. -])/i;

function regularFiles(directory, skip = () => false) {
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    if (skip(entry.name)) return [];
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return regularFiles(path, skip);
    if (entry.isFile()) return [path];
    throw new Error(`Not a regular notice input: ${path}`);
  });
}

function packageLocations(root) {
  const visits = [];
  function scan(directory) {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory).sort()) {
      const path = join(directory, entry);
      if (entry === ".package-lock.json") continue;
      check(lstatSync(path).isDirectory(), `Unexpected entry in bundled node_modules: ${relative(root, path)}`);
      if ([".bin", ".vite", ".vite-temp"].includes(entry)) {
        check(!regularFiles(path).length, `Unexpected files in bundled build cache: ${relative(root, path)}`);
        continue;
      }
      if (entry.startsWith("@")) scan(path);
      else {
        visits.push(relative(root, path));
        scan(join(path, "node_modules"));
      }
    }
  }
  scan(join(root, "node_modules"));
  return visits.sort();
}

function fileHashes(root) {
  return Object.fromEntries(regularFiles(root).map((path) => [relative(root, path), sha(path)]));
}

function licenseExpression(manifest) {
  return typeof manifest.license === "string" ? manifest.license : manifest.license?.type ?? null;
}

function buildIndex(contents, renderer, runtimeDir) {
  const policy = json(join(sources, "sources.json"));
  const lock = json(join(project, "package-lock.json")).packages;
  const resources = join(contents, "Resources");
  const root = join(resources, "app");
  const app = json(join(root, "package.json"));
  check(app.roundbookFlavor === "personal", "Not a personal Roundbook bundle");
  const artifacts = new Map();
  const unresolved = [];
  const add = (bytes, file) => {
    check(bytes.length, `Empty notice: ${file}`);
    const sha256 = digest(bytes);
    const name = `texts/${sha256}-${basename(file)}`;
    artifacts.set(name, bytes);
    return { file: name, sha256 };
  };
  const supplement = (record) => {
    const bytes = readFileSync(join(sources, record.file));
    check(digest(bytes) === record.sha256, `Reviewed notice bytes changed: ${record.file}`);
    return { ...add(bytes, record.file), source: record.source };
  };

  const electron = policy.electron;
  const actualVersion = execFileSync("plutil", ["-extract", "CFBundleVersion", "raw", join(contents, framework, "Resources/Info.plist")], { encoding: "utf8" }).trim();
  check(actualVersion === electron.version && actualVersion === lock["node_modules/electron"].version,
    `No reviewed Electron credits for ${actualVersion}`);
  check(sha(join(contents, framework, "Electron Framework")) === electron.frameworkSha256,
    `Electron framework does not match the reviewed ${actualVersion} arm64 release`);
  const credits = Object.fromEntries(Object.entries(electron.credits).map(([file, hash]) => {
    const bytes = readFileSync(join(runtimeDir, file));
    check(digest(bytes) === hash, `Missing or mismatched Electron ${actualVersion} credit: ${file}`);
    artifacts.set(file, bytes);
    return [file, hash];
  }));

  const packages = new Map();
  function attribute(location, packaged) {
    if (packages.has(location)) return;
    const entry = lock[location];
    const installed = join(project, location);
    const directory = packaged ? join(root, location) : installed;
    const manifest = json(join(directory, "package.json"));
    check(entry?.integrity && entry.resolved && entry.version === manifest.version &&
      (entry.name ?? location.slice(location.lastIndexOf("node_modules/") + "node_modules/".length)) === manifest.name,
    `Package not matched to the lockfile: ${location}`);
    const key = `${manifest.name}@${manifest.version}`;
    const reviewed = policy.packages[key];
    if (reviewed) check(entry.integrity === reviewed.integrity, `Reviewed npm tarball changed: ${key}`);
    const files = regularFiles(directory, (name) => name === "node_modules").sort();
    const direct = files.filter((file) => conventionalNotice.test(basename(file)))
      .map((file) => {
        const member = relative(directory, file);
        const bytes = readFileSync(file);
        check(digest(bytes) === sha(join(installed, member)), `Bundled notice does not match the locked input: ${location}/${member}`);
        return { ...add(bytes, file), source: `${entry.resolved}#package/${member}` };
      });
    const notices = [...direct, ...(reviewed?.notices ?? []).map(supplement)];
    const gaps = reviewed?.unresolved ?? [];
    check(notices.length || gaps.length, `No reviewed notice source for ${location} (${key})`);
    for (const reason of gaps) unresolved.push({ location, component: key, reason });
    const payload = new Map(files.map((file) => [relative(directory, file), sha(file)]));
    const reviewedFiles = reviewed?.reviewedFiles ?? {};
    for (const [file, record] of Object.entries(reviewedFiles)) {
      check(payload.get(file) === record.sha256, `Reviewed asset does not match ${key}: ${file}`);
    }
    const payloadSha256 = digest(serialize([...payload]));
    packages.set(location, { location, name: manifest.name, version: manifest.version, license: licenseExpression(manifest),
      distribution: entry.resolved, integrity: entry.integrity, packaged, payloadSha256, reviewedFiles, notices });
  }
  const locations = packageLocations(root);
  check(locations.length, "No npm package instances in the personal bundle");
  for (const location of locations) attribute(location, true);

  const rendererRoot = join(root, "dist/ui");
  const actualFiles = fileHashes(rendererRoot);
  check(Object.keys(actualFiles).length && Object.keys(actualFiles).length === Object.keys(renderer.files).length &&
    Object.entries(actualFiles).every(([name, hash]) => renderer.files[name] === hash),
  "Packaged renderer files differ from the inventoried renderer build");
  const rendered = new Set();
  function attributeInput(input) {
    const match = /^(.+\/node_modules\/|node_modules\/)(@[^/]+\/[^/]+|[^/]+)\//.exec(input);
    if (match) rendered.add(`${match[1]}${match[2]}`);
    else if (input.startsWith("ui/") || input.startsWith("shared/")) return;
    else if (Object.hasOwn(policy.generatedRendererInputs, input)) {
      for (const location of policy.generatedRendererInputs[input]) rendered.add(location);
    } else throw new Error(`Unmapped renderer input: ${input}`);
  }
  for (const chunk of renderer.inputs) {
    check(Object.hasOwn(actualFiles, chunk.file), `Inventoried renderer output did not ship: ${chunk.file}`);
    for (const input of chunk.sources) attributeInput(input);
  }
  const emitted = new Set(renderer.inputs.map(({ file }) => file));
  for (const file of Object.keys(actualFiles)) {
    check(emitted.has(file) || file.startsWith("fonts/"), `No renderer input recorded for ${file}`);
  }
  const fontSource = "node_modules/@excalidraw/excalidraw";
  const fontDir = join(project, fontSource, "dist/prod/fonts");
  const inputFonts = fileHashes(fontDir);
  const fontGroups = {};
  const assetReview = policy.excalidraw;
  check(lock[fontSource].integrity === assetReview.integrity, "Excalidraw assets do not match the reviewed tarball");
  for (const [name, hash] of Object.entries(actualFiles).filter(([name]) => name.startsWith("fonts/"))) {
    const font = name.slice("fonts/".length);
    const family = font.split("/")[0];
    const review = assetReview.fonts[family];
    check(review && inputFonts[font] === hash, `Unmapped or changed Excalidraw font: ${font}`);
    (fontGroups[family] ??= { files: [], notices: (review.notices ?? []).map(supplement), unresolved: review.unresolved ?? [] }).files.push(name);
  }
  check(Object.keys(inputFonts).length === Object.values(fontGroups).reduce((count, group) => count + group.files.length, 0),
    "Packaged Excalidraw font tree is incomplete");
  for (const [family, group] of Object.entries(fontGroups)) {
    check(group.notices.length || group.unresolved.length, `No reviewed font notice for ${family}`);
    for (const reason of group.unresolved) unresolved.push({ location: `dist/ui/fonts/${family}`, component: family, reason });
  }
  for (const location of [...rendered].sort()) attribute(location, locations.includes(location));
  const attributed = new Set([...packages.values()].map(({ name, version }) => `${name}@${version}`));
  for (const key of Object.keys(policy.packages)) {
    check(attributed.has(key), `Reviewed package no longer ships: ${key}. Recheck its notice policy.`);
  }
  const rendererScripts = Object.keys(actualFiles).filter((file) => file.endsWith(".js"));
  const embeddedByHash = new Map();
  for (const file of rendererScripts) {
    const text = readFileSync(join(rendererRoot, file), "utf8");
    for (const [base64] of text.matchAll(/AGFzbQ[A-Za-z0-9+/=]+/g)) {
      const hash = digest(Buffer.from(base64, "base64"));
      if (!embeddedByHash.has(hash)) embeddedByHash.set(hash, []);
      embeddedByHash.get(hash).push(file);
    }
  }
  const embedded = Object.entries(policy.packages).flatMap(([packageVersion, record]) =>
    (record.embedded ?? []).map(({ component, source, sha256 }) => {
      const files = embeddedByHash.get(sha256);
      check(files?.length, `Expected ${component} wasm was not found in the renderer output`);
      return { packageVersion, component, source, sha256, files: [...new Set(files)] };
    }));
  check(embeddedByHash.size === new Set(embedded.map(({ sha256 }) => sha256)).size,
    "Unmapped embedded wasm in the renderer output");

  artifacts.set("README.txt", Buffer.from([
    "Third-party notices for the Interview Roundbook personal Mac app",
    "",
    `Electron ${electron.version}: LICENSE and LICENSES.chromium.html are from the same official arm64 release.`,
    "See index.json for file-level renderer provenance, npm package instances, copied font groups, and notice paths.",
    "Notice texts are preserved under texts/. Original npm notice files also remain in the app payload.",
    "This index does not grant a license to Interview Roundbook or establish permission to distribute it.",
    unresolved.length ? `Release review is incomplete: see the ${unresolved.length} unresolved entries in index.json.` :
      "Confirm the right to distribute the application before publishing it.",
    "",
  ].join("\n")));
  const index = { schema: 1, appVersion: app.version, sourceRevision: app.roundbookSource?.commit,
    electron: { ...electron, credits }, packages: [...packages.values()],
    renderer: { ...renderer, packages: [...rendered].sort(), fontGroups, embedded }, unresolved };
  artifacts.set("index.json", Buffer.from(serialize(index)));
  return { artifacts, index };
}

export function verifyNoticeFiles(directory, expected) {
  const actual = Object.entries(fileHashes(directory));
  check(actual.length === expected.size && actual.every(([file, hash]) => expected.get(file) === hash),
    "Notices in the personal bundle are missing, extra, or altered");
}

export function personalNotices(bundle, { verify = false, forDistribution = false } = {}) {
  const contents = join(bundle, "Contents");
  const notices = join(contents, "Resources", noticeRoot);
  const renderer = json(join(project, "dist/personal-renderer-inventory.json"));
  const originalRuntime = verify ? notices : join(bundle, "..");
  const { artifacts, index } = buildIndex(contents, { inputs: renderer.inputs, files: renderer.files }, originalRuntime);
  if (!verify) {
    mkdirSync(join(notices, "texts"), { recursive: true });
    for (const [name, bytes] of artifacts) writeFileSync(join(notices, name), bytes, { flag: "wx" });
  }
  const expected = new Map([...artifacts].map(([name, bytes]) => [name, digest(bytes)]));
  verifyNoticeFiles(notices, expected);
  if (forDistribution) check(!index.unresolved.length, `Third-party distribution review is incomplete: ${index.unresolved.length} unresolved entries`);
  return index;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , bundle, option, ...extra] = process.argv;
  check(bundle && !extra.length && (!option || option === "--for-distribution"),
    "Usage: node scripts/personal-notices.mjs <personal-app-bundle> [--for-distribution]");
  const index = personalNotices(bundle, { verify: true, forDistribution: option === "--for-distribution" });
  console.log(`Verified Electron ${index.electron.version}, ${index.packages.filter((entry) => entry.packaged).length} packaged npm instances, ` +
    `${index.renderer.packages.length} renderer npm instances and ${Object.keys(index.renderer.fontGroups).length} copied font families. ` +
    `Unresolved entries: ${index.unresolved.length}.`);
}
