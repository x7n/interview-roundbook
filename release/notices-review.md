# Personal Mac app notice review

`npm run desktop:personal` puts third-party notices in `Contents/Resources/Third-Party Notices` inside the personal
Apple Silicon `.app`. This folder stays with the app when it is put on a disk image or copied out. Open
`LICENSES.chromium.html` for the upstream Chromium credits and `index.json` for the npm, renderer and font inventory.
The fixture build does not use this notice step. The personal package command does not sign, publish or install the app.

From the same clean checkout and renderer build that produced the app, verify the bundle you intend to distribute:

```shell
node scripts/personal-notices.mjs 'out/Interview Roundbook-darwin-arm64/Interview Roundbook.app'
node scripts/personal-notices.mjs 'out/Interview Roundbook-darwin-arm64/Interview Roundbook.app' --for-distribution
```

The first command verifies the bundle's framework, notices and payload against the build and coverage index. The second
also rejects recorded third-party notice gaps. Stop if either check fails. Neither command grants redistribution rights,
proves the absence of unreviewed code in upstream prebuilt binaries, or clears the application for publication.

## Update the evidence when the payload changes

- Use the official Electron ZIP for the exact version, platform and architecture. Verify its published checksum and
  compare the framework and both credit files. Do not substitute npm's Electron wrapper license for the ZIP's credits.
- Audit what Forge actually copied, including nested and optional packages, not just top-level lockfile entries. Use
  the lockfile tarball to locate package notices. Where the tarball omits notice text, use the exact upstream source
  commit and match source or embedded metadata, not a license from a moving branch. `notices/sources.json` records
  these sources, the tarball integrities, and the text hashes. The provenance for the Radix notices was corroborated
  using the source files recorded in the npm distributions' source maps.
- Review the Vite output and its inputs, published prebundles, native binaries, WASM and copied assets separately.
  Excalidraw copies its font tree and includes font subsetting binaries inside JavaScript. The font tree and those
  binaries were matched against the exact upstream release. The license for an outer npm package does not by itself
  cover fonts, embedded binaries, color profiles or data. In particular, do not replace the legacy Liberation Sans
  terms with the OFL for a current Liberation release.
- Keep known release blockers in `unresolved` until evidence closes them. The current records include linked code in
  the Canvas and Excalidraw binaries, the Brotli wrapper and DFA notice text, KaTeX's extra source font, PDFKit's
  converted Adobe metrics and ICC profile, and the conversion or source obligations for two Excalidraw fonts. Preserve
  the payload while these questions are open. A component's presence in an SBOM is not its notice or source offer.

## Application rights

The repository README says that the application code has no license. The question catalog marks its own original
questions CC0-1.0; that declaration does not extend to the application, icon or other data. The commit history, the
tracked icon source and the public repository document provenance, not legal ownership or authority to redistribute.
Before publication, the rights holder must confirm their authority over the code, branding, icon and bundled data,
including any contributions or third-party material, and decide the terms on which the app may be distributed. This
review does not change the application or catalog license.
