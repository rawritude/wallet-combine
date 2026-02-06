import * as StellarSdk from "@stellar/stellar-sdk";
import readline from "readline";
import { config } from "./config.js";
import { loadSecretKeys } from "./list.js";
import { panic } from "./monitor.js";
import {
  getAccountInfo,
  getNonNativeBalances,
  getNativeBalance,
  accountExists,
  buildAsset,
  createTrustline,
  removeTrustline,
  transferAsset,
  swapAndRemoveTrustline,
  accountMerge,
  createAccount,
  getSwapEstimate,
} from "./stellar.js";

function prompt(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    });
  });
}

function formatBalances(account) {
  const lines = [];
  const xlm = getNativeBalance(account);
  lines.push(`  XLM: ${xlm}`);
  for (const b of getNonNativeBalances(account)) {
    lines.push(
      `  ${b.asset_code}: ${b.balance} (issuer: ${b.asset_issuer.substring(0, 8)}...)`
    );
  }
  return lines.join("\n");
}

export async function combine(force = false) {
  if (!config.destinationAddress) {
    panic("DESTINATION_ADDRESS not set in .env");
  }

  const secrets = loadSecretKeys();
  if (secrets.length === 0) {
    panic("No secret keys found in secrets.txt");
  }

  const destination = config.destinationAddress;
  console.log(`\nCombine ${secrets.length} wallets → ${destination}`);
  console.log(`Network: ${config.network}`);
  console.log(`Mode: ${force ? "force (no prompts)" : "interactive"}\n`);

  // Build keypairs
  const keypairs = secrets.map((s) => StellarSdk.Keypair.fromSecret(s));

  // Check if destination is one of our wallets
  const destKeypairIndex = keypairs.findIndex(
    (kp) => kp.publicKey() === destination
  );

  // Use first wallet as collector (or destination if it's one of ours)
  const collectorIndex = destKeypairIndex >= 0 ? destKeypairIndex : 0;
  const collectorKeypair = keypairs[collectorIndex];
  const collectorPubKey = collectorKeypair.publicKey();
  const collectorIsDestination = collectorPubKey === destination;

  console.log(
    `Collector wallet: ${collectorPubKey.substring(0, 8)}...${collectorIsDestination ? " (= destination)" : ""}\n`
  );

  // Ensure destination exists
  const destExists = await accountExists(destination);
  if (!destExists) {
    console.log("Destination account does not exist. Creating...");
    await createAccount(collectorKeypair, destination, "2");
    console.log();
  }

  // Phase 1: Transfer all non-XLM assets from each source to collector
  console.log("=== Phase 1: Transfer assets to collector ===\n");

  for (let i = 0; i < keypairs.length; i++) {
    const kp = keypairs[i];
    const pubKey = kp.publicKey();

    // Skip the collector itself - we'll handle it later
    if (pubKey === collectorPubKey) continue;

    const account = await getAccountInfo(pubKey);
    if (!account) {
      console.log(`[${i + 1}] ${pubKey} - not found, skipping\n`);
      continue;
    }

    console.log(`[${i + 1}/${keypairs.length}] ${pubKey}`);
    console.log(formatBalances(account));

    const nonNative = getNonNativeBalances(account).filter(
      (b) => parseFloat(b.balance) > 0
    );

    if (!force && (nonNative.length > 0 || parseFloat(getNativeBalance(account)) > 0)) {
      const answer = await prompt("  Proceed with this wallet? [Y/n] ");
      if (answer === "n" || answer === "no") {
        console.log("  Skipped.\n");
        continue;
      }
    }

    // Transfer each non-native asset to collector
    for (const b of nonNative) {
      const asset = buildAsset(b);

      // Ensure collector has trustline
      const collectorAccount = await getAccountInfo(collectorPubKey);
      const hasTrustline = collectorAccount.balances.some(
        (cb) =>
          cb.asset_code === b.asset_code && cb.asset_issuer === b.asset_issuer
      );

      if (!hasTrustline) {
        await createTrustline(collectorKeypair, asset);
      }

      // Transfer full balance
      await transferAsset(kp, collectorPubKey, asset, b.balance);

      // Remove trustline on source
      await removeTrustline(kp, asset);
    }

    // Handle zero-balance trustlines (assets with 0 balance)
    const zeroBalanceTrustlines = getNonNativeBalances(account).filter(
      (b) => parseFloat(b.balance) === 0
    );
    for (const b of zeroBalanceTrustlines) {
      const asset = buildAsset(b);
      await removeTrustline(kp, asset);
    }

    console.log();
  }

  // Phase 2: Swap all non-XLM on collector to XLM
  console.log("=== Phase 2: Swap assets to XLM on collector ===\n");

  const collectorAccount = await getAccountInfo(collectorPubKey);
  const collectorNonNative = getNonNativeBalances(collectorAccount).filter(
    (b) => parseFloat(b.balance) > 0
  );

  if (collectorNonNative.length > 0) {
    console.log(`Collector ${collectorPubKey.substring(0, 8)}... has ${collectorNonNative.length} assets to swap\n`);

    for (const b of collectorNonNative) {
      const asset = buildAsset(b);
      const estimate = await getSwapEstimate(asset, b.balance);

      if (estimate) {
        const rate = (parseFloat(estimate) / parseFloat(b.balance)).toFixed(7);
        console.log(`  ${b.balance} ${b.asset_code} → ~${estimate} XLM (rate: ${rate} XLM/${b.asset_code})`);
      } else {
        console.log(`  ${b.balance} ${b.asset_code} → estimate unavailable (no path found)`);
      }

      const answer = await prompt("  Approve this swap? [Y/n] ");
      if (answer === "n" || answer === "no") {
        console.log("  Skipped swap. Trustline kept.\n");
        continue;
      }

      await swapAndRemoveTrustline(collectorKeypair, asset, b.balance);
      console.log();
    }
  } else {
    console.log("No assets to swap on collector.");
  }

  // Remove any remaining zero-balance trustlines on collector
  const updatedCollector = await getAccountInfo(collectorPubKey);
  const remainingTrustlines = getNonNativeBalances(updatedCollector).filter(
    (b) => parseFloat(b.balance) === 0
  );
  for (const b of remainingTrustlines) {
    await removeTrustline(collectorKeypair, buildAsset(b));
  }

  console.log();

  // Phase 3: Account merge all source wallets into destination
  console.log("=== Phase 3: Merge wallets into destination ===\n");

  for (let i = 0; i < keypairs.length; i++) {
    const kp = keypairs[i];
    const pubKey = kp.publicKey();

    // Skip destination itself - can't merge into yourself
    if (pubKey === destination) continue;

    const account = await getAccountInfo(pubKey);
    if (!account) {
      console.log(`[${i + 1}] ${pubKey} - already merged or not found\n`);
      continue;
    }

    // Verify no remaining trustlines/offers before merging
    const remaining = getNonNativeBalances(account);
    if (remaining.length > 0) {
      panic(
        `Wallet ${pubKey} still has ${remaining.length} trustlines. Cannot merge.`,
        remaining
      );
    }

    await accountMerge(kp, destination);
  }

  // Final balance
  console.log("\n=== Done ===\n");
  const finalDest = await getAccountInfo(destination);
  if (finalDest) {
    console.log(`Destination ${destination}:`);
    console.log(formatBalances(finalDest));
  }
  console.log();
}
