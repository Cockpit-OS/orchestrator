import test from 'node:test';
import { verifyControllerRuntime } from '../../packages/orchestrator-runner/scripts/controlled-evals/verify-runtime.mjs';

test('the uploaded controller preserves every inventoried runtime file', {
  skip: !process.env.ORCHESTRATOR_CONTROLLER_TRANSPORT_DIRECTORY,
}, async () => {
  await verifyControllerRuntime({
    directory: process.env.ORCHESTRATOR_CONTROLLER_TRANSPORT_DIRECTORY,
    sourceRevision: process.env.GITHUB_SHA,
    receiptSha256: process.env.ORCHESTRATOR_CONTROLLER_RECEIPT_SHA256,
  });
});
