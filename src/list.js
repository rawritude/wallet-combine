import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "fs";
import { config } from "./config.js";
import { getAccountInfo, getNonNativeBalances, getNativeBalance } from "./stellar.js";

export function loadSecretKeys() {
  if (!fs.existsSync("secrets.txt")) {
    console.error("secrets.txt not found. Create it with one secret key per line.");
    process.exit(1);
  }
  return fs
    .readFileSync("secrets.txt", "utf-8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

export async function listAllBalances() {
  const secrets = loadSecretKeys();
  console.log(`\nNetwork: ${config.network}`);
  console.log(`Wallets: ${secrets.length}`);
  console.log(`Destination: ${config.destinationAddress || "(not set)"}\n`);

  let totalXlm = 0;
  const assetTotals = {};

  for (let i = 0; i < secrets.length; i++) {
    const keypair = StellarSdk.Keypair.fromSecret(secrets[i]);
    const pubKey = keypair.publicKey();
    const account = await getAccountInfo(pubKey);

    console.log(`[${i + 1}/${secrets.length}] ${pubKey}`);

    if (!account) {
      console.log("  Account not found / not funded\n");
      continue;
    }

    const xlm = getNativeBalance(account);
    totalXlm += parseFloat(xlm);
    console.log(`  XLM: ${xlm}`);

    const nonNative = getNonNativeBalances(account);
    for (const b of nonNative) {
      const key = `${b.asset_code}:${b.asset_issuer}`;
      console.log(`  ${b.asset_code}: ${b.balance} (issuer: ${b.asset_issuer.substring(0, 8)}...)`);
      assetTotals[key] = (assetTotals[key] || 0) + parseFloat(b.balance);
    }

    if (nonNative.length === 0) {
      console.log("  (no other assets)");
    }
    console.log();
  }

  // Destination balance
  if (config.destinationAddress) {
    const destAccount = await getAccountInfo(config.destinationAddress);
    console.log(`Destination: ${config.destinationAddress}`);
    if (destAccount) {
      console.log(`  XLM: ${getNativeBalance(destAccount)}`);
      for (const b of getNonNativeBalances(destAccount)) {
        console.log(`  ${b.asset_code}: ${b.balance}`);
      }
    } else {
      console.log("  Account not yet created");
    }
    console.log();
  }

  // Totals
  console.log("--- Totals across all source wallets ---");
  console.log(`  XLM: ${totalXlm.toFixed(7)}`);
  for (const [key, amount] of Object.entries(assetTotals)) {
    const [code] = key.split(":");
    console.log(`  ${code}: ${amount.toFixed(7)}`);
  }
  console.log();
}
