/**
 * Candidate closure pins from the isolated npm lock and official Node 24.21.0.
 * The non-Node graph is identical across targets, including platform resources.
 * Pi 1.0.0 dependency graphs were independently installed for all three targets.
 * Native platform execution and paid qualification remain separately required.
 * Changing any package, helper, extension or bootstrap requires regenerating all
 * three pins. Never accept a digest supplied only by an installed manifest.
 */
export const PI_DISTRIBUTION_CLOSURE_SHA256 = Object.freeze({
  "darwin-arm64": "eb7244e2c8d3e3a55f5390e234e3adfb0dce9f92d717ffc4d4ce77340785493d",
  "darwin-x64": "3b70b79df03b10e3657bd9a0357e0b0640f1c0428581d4254668eae2aba7b056",
  "linux-x64": "0f47d1e9b7862988c1e46a4e8366b622e0edd0587b09a62e6946dca91443870e",
});
