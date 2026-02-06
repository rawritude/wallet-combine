import { server } from "./config.js";

export function logTx(label, result) {
  const hash = result.hash;
  const ledger = result.ledger;
  const success = result.successful;
  console.log(
    `  [${success ? "OK" : "FAIL"}] ${label} | tx: ${hash} | ledger: ${ledger}`
  );
}

export async function verifyTransaction(hash) {
  const maxAttempts = 10;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const tx = await server.transactions().transaction(hash).call();
      if (tx.successful) {
        return tx;
      }
      throw new Error(
        `Transaction ${hash} found but not successful: ${JSON.stringify(tx.result_xdr)}`
      );
    } catch (e) {
      if (e.response && e.response.status === 404) {
        await sleep(2000);
        continue;
      }
      throw e;
    }
  }
  throw new Error(`Transaction ${hash} not found after ${maxAttempts} attempts`);
}

export async function submitTx(label, transaction) {
  try {
    const result = await server.submitTransaction(transaction);
    logTx(label, result);
    if (!result.successful) {
      panic(`Transaction failed: ${label}`, result);
    }
    return result;
  } catch (e) {
    const extras = e.response?.data?.extras;
    if (extras) {
      console.error(`\n  PANIC: ${label}`);
      console.error(`  Result codes:`, JSON.stringify(extras.result_codes));
      console.error(`  Envelope XDR:`, extras.envelope_xdr?.substring(0, 80) + "...");
    }
    panic(`Transaction submission failed: ${label}`, e);
  }
}

export function panic(message, details) {
  console.error(`\n!!! PANIC: ${message}`);
  if (details) {
    console.error(
      `  Details:`,
      details instanceof Error ? details.message : JSON.stringify(details, null, 2)
    );
  }
  console.error(`  Stopping immediately. No further wallets will be processed.\n`);
  process.exit(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
