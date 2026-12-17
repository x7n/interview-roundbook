import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { releaseIdentity } = createRequire(import.meta.url)("./release-identity.cjs") as { releaseIdentity: (metadata: { version: string; roundbookSource?: { commit: string } }) => string };
const metadata = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string; roundbookSource?: { commit: string } };
export const RELEASE = releaseIdentity(metadata);
