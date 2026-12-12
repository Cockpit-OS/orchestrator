/**
 * Candidate closure pins from the isolated npm lock and official Node 24.21.0.
 * The non-Node graph is identical across targets, including platform resources.
 * Pi 1.0.0 dependency graphs were independently installed for all three targets.
 * Native platform execution and paid qualification remain separately required.
 * Changing any package, helper, extension or bootstrap requires regenerating all
 * three pins. Never accept a digest supplied only by an installed manifest.
 */
export const PI_DISTRIBUTION_CLOSURE_SHA256 = Object.freeze({
  "darwin-arm64": "f542beb141ae2b3c06d3eba3f673be6e0c6e6f2ed4928b7e229dcdf1cdd3899e",
  "darwin-x64": "6a0d7aaa373e52b6a1dfa5af95bac8f11ce366f229222a603ae6ad7caf8bcd64",
  "linux-x64": "2e2dfc290aef052f7a604f291d99db6a97c9f01a7d31c7f40f0966fa1168e066",
});
