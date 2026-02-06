import { listAllBalances } from "./list.js";
import { combine } from "./combine.js";
import { setupTestnet } from "./setup-testnet.js";

const args = process.argv.slice(2);

const command = args.find((a) => a.startsWith("--"));
const force = args.includes("--force");

async function main() {
  switch (command) {
    case "--list":
      await listAllBalances();
      break;

    case "--combine":
      await combine(force);
      break;

    case "--setup-testnet":
      await setupTestnet();
      break;

    default:
      console.log("Stellar Wallet Combiner\n");
      console.log("Usage:");
      console.log("  node src/index.js --list              List all wallet balances");
      console.log("  node src/index.js --combine           Combine wallets (interactive)");
      console.log("  node src/index.js --combine --force   Combine wallets (no prompts)");
      console.log("  node src/index.js --setup-testnet     Create test accounts on testnet");
      console.log("\nOr use npm scripts:");
      console.log("  npm run list");
      console.log("  npm run combine");
      console.log("  npm run combine:force");
      console.log("  npm run setup-testnet");
      break;
  }
}

main().catch((e) => {
  console.error("\nFatal error:", e.message);
  process.exit(1);
});
