import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "fs";
import { server, config } from "./config.js";
import { submitTx } from "./monitor.js";

const NUM_WALLETS = 10;
const ASSET_CODES = ["TEST1", "TEST2", "TEST3"];

async function fundWithFriendbot(publicKey) {
  const url = `${config.friendbotUrl}?addr=${publicKey}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const text = await resp.text();
    // Account may already be funded
    if (text.includes("createAccountAlreadyExist")) {
      console.log(`  Already funded: ${publicKey.substring(0, 8)}...`);
      return;
    }
    throw new Error(`Friendbot failed for ${publicKey}: ${text}`);
  }
  console.log(`  Funded: ${publicKey.substring(0, 8)}...`);
}

export async function setupTestnet() {
  if (config.network !== "testnet") {
    console.error("setup-testnet only works on testnet!");
    process.exit(1);
  }

  console.log("=== Setting up testnet environment ===\n");

  // Create issuer account
  console.log("1. Creating issuer account...");
  const issuerKeypair = StellarSdk.Keypair.random();
  await fundWithFriendbot(issuerKeypair.publicKey());

  // Create destination account
  console.log("\n2. Creating destination account...");
  const destKeypair = StellarSdk.Keypair.random();
  await fundWithFriendbot(destKeypair.publicKey());

  // Create source wallets
  console.log(`\n3. Creating ${NUM_WALLETS} source wallets...`);
  const walletKeypairs = [];
  for (let i = 0; i < NUM_WALLETS; i++) {
    const kp = StellarSdk.Keypair.random();
    await fundWithFriendbot(kp.publicKey());
    walletKeypairs.push(kp);
  }

  // Create assets
  const assets = ASSET_CODES.map(
    (code) => new StellarSdk.Asset(code, issuerKeypair.publicKey())
  );

  // Each wallet: establish trustlines
  console.log("\n4. Establishing trustlines on wallets...");
  for (const kp of walletKeypairs) {
    const account = await server.loadAccount(kp.publicKey());
    const builder = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: config.networkPassphrase,
    });

    for (const asset of assets) {
      builder.addOperation(StellarSdk.Operation.changeTrust({ asset }));
    }

    const tx = builder.setTimeout(120).build();
    tx.sign(kp);
    await submitTx(`Trustlines for ${kp.publicKey().substring(0, 8)}...`, tx);
  }

  // Issuer sends random amounts of each asset to each wallet
  console.log("\n5. Distributing assets to wallets...");
  for (const kp of walletKeypairs) {
    const issuerAccount = await server.loadAccount(issuerKeypair.publicKey());
    const builder = new StellarSdk.TransactionBuilder(issuerAccount, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: config.networkPassphrase,
    });

    for (const asset of assets) {
      const amount = (Math.random() * 100 + 10).toFixed(7);
      builder.addOperation(
        StellarSdk.Operation.payment({
          destination: kp.publicKey(),
          asset,
          amount,
        })
      );
    }

    const tx = builder.setTimeout(120).build();
    tx.sign(issuerKeypair);
    await submitTx(`Send assets → ${kp.publicKey().substring(0, 8)}...`, tx);
  }

  // Issuer creates buy offers on DEX: selling XLM to buy TEST tokens
  // This provides liquidity for wallets to swap TEST→XLM via pathPaymentStrictSend
  console.log("\n6. Creating DEX offers (XLM → asset, so wallets can sell asset for XLM)...");
  for (const asset of assets) {
    const issuerAccount = await server.loadAccount(issuerKeypair.publicKey());
    const builder = new StellarSdk.TransactionBuilder(issuerAccount, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: config.networkPassphrase,
    });

    // Sell XLM to buy asset at 1:1 (spending 1 XLM per 1 asset token)
    // This provides counter-side liquidity so pathPaymentStrictSend can route TEST→XLM
    // Only needed for testnet fake assets - mainnet assets already have real DEX liquidity
    builder.addOperation(
      StellarSdk.Operation.manageBuyOffer({
        selling: StellarSdk.Asset.native(),
        buying: asset,
        buyAmount: "2000",
        price: "1", // pay 1 XLM per 1 asset
      })
    );

    const tx = builder.setTimeout(120).build();
    tx.sign(issuerKeypair);
    await submitTx(`DEX buy offer: XLM→${asset.code}`, tx);
  }

  // Write secrets.txt
  console.log("\n7. Writing secrets.txt...");
  const secretLines = walletKeypairs.map((kp) => kp.secret()).join("\n");
  fs.writeFileSync("secrets.txt", secretLines + "\n");
  console.log(`  Wrote ${walletKeypairs.length} secret keys to secrets.txt`);

  // Write .env
  console.log("\n8. Writing .env...");
  const envContent = `DESTINATION_ADDRESS=${destKeypair.publicKey()}\nNETWORK=testnet\n`;
  fs.writeFileSync(".env", envContent);
  console.log(`  Destination: ${destKeypair.publicKey()}`);

  // Summary
  console.log("\n=== Setup complete ===\n");
  console.log(`Issuer:      ${issuerKeypair.publicKey()}`);
  console.log(`Destination: ${destKeypair.publicKey()}`);
  console.log(`Wallets:     ${walletKeypairs.length}`);
  console.log(`Assets:      ${ASSET_CODES.join(", ")}`);
  console.log(`\nDEX offers created at 1:1 rate (1 asset = 1 XLM)`);
  console.log(`\nRun 'npm run list' to see balances`);
  console.log(`Run 'npm run combine' to combine wallets\n`);

  // Save issuer secret for reference
  console.log(`Issuer secret (for reference): ${issuerKeypair.secret()}`);
  console.log(`Destination secret (for reference): ${destKeypair.secret()}`);
}
