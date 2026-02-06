import "dotenv/config";
import * as StellarSdk from "@stellar/stellar-sdk";

const network = (process.env.NETWORK || "testnet").toLowerCase();

const NETWORKS = {
  testnet: {
    horizonUrl: "https://horizon-testnet.stellar.org",
    networkPassphrase: StellarSdk.Networks.TESTNET,
    friendbotUrl: "https://friendbot.stellar.org",
  },
  public: {
    horizonUrl: "https://horizon.stellar.org",
    networkPassphrase: StellarSdk.Networks.PUBLIC,
    friendbotUrl: null,
  },
};

if (!NETWORKS[network]) {
  console.error(`Invalid NETWORK: ${network}. Use "testnet" or "public".`);
  process.exit(1);
}

export const config = {
  ...NETWORKS[network],
  network,
  destinationAddress: process.env.DESTINATION_ADDRESS || null,
};

export const server = new StellarSdk.Horizon.Server(config.horizonUrl);
