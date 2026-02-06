import * as StellarSdk from "@stellar/stellar-sdk";
import { server, config } from "./config.js";
import { submitTx } from "./monitor.js";

function buildAsset(balance) {
  if (balance.asset_type === "native") return StellarSdk.Asset.native();
  return new StellarSdk.Asset(balance.asset_code, balance.asset_issuer);
}

export { buildAsset };

export async function getAccountInfo(publicKey) {
  try {
    const account = await server.accounts().accountId(publicKey).call();
    return account;
  } catch (e) {
    if (e.response && e.response.status === 404) return null;
    throw e;
  }
}

export async function accountExists(publicKey) {
  return (await getAccountInfo(publicKey)) !== null;
}

export function getNonNativeBalances(account) {
  return account.balances.filter((b) => b.asset_type !== "native");
}

export function getNativeBalance(account) {
  const native = account.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

async function buildAndSubmit(label, keypair, buildOps) {
  const account = await server.loadAccount(keypair.publicKey());
  const builder = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  });

  buildOps(builder);

  const tx = builder.setTimeout(120).build();
  tx.sign(keypair);
  return submitTx(label, tx);
}

export async function createTrustline(keypair, asset) {
  return buildAndSubmit(
    `Add trustline ${asset.code} on ${keypair.publicKey().substring(0, 8)}...`,
    keypair,
    (b) => b.addOperation(StellarSdk.Operation.changeTrust({ asset }))
  );
}

export async function removeTrustline(keypair, asset) {
  return buildAndSubmit(
    `Remove trustline ${asset.code} on ${keypair.publicKey().substring(0, 8)}...`,
    keypair,
    (b) =>
      b.addOperation(StellarSdk.Operation.changeTrust({ asset, limit: "0" }))
  );
}

export async function transferAsset(keypair, destination, asset, amount) {
  return buildAndSubmit(
    `Transfer ${amount} ${asset.code} → ${destination.substring(0, 8)}...`,
    keypair,
    (b) =>
      b.addOperation(
        StellarSdk.Operation.payment({
          destination,
          asset,
          amount,
        })
      )
  );
}

export async function swapToXlm(keypair, asset, amount) {
  const publicKey = keypair.publicKey();
  // Use pathPaymentStrictSend: sell exact amount of asset, receive at least 0.0000001 XLM
  // destMin is set very low - we accept whatever the market gives
  return buildAndSubmit(
    `Swap ${amount} ${asset.code} → XLM on ${publicKey.substring(0, 8)}...`,
    keypair,
    (b) =>
      b.addOperation(
        StellarSdk.Operation.pathPaymentStrictSend({
          sendAsset: asset,
          sendAmount: amount,
          destination: publicKey,
          destAsset: StellarSdk.Asset.native(),
          destMin: "0.0000001",
          path: [],
        })
      )
  );
}

export async function swapAndRemoveTrustline(keypair, asset, amount) {
  const publicKey = keypair.publicKey();
  return buildAndSubmit(
    `Swap ${amount} ${asset.code} → XLM + remove trustline on ${publicKey.substring(0, 8)}...`,
    keypair,
    (b) =>
      b
        .addOperation(
          StellarSdk.Operation.pathPaymentStrictSend({
            sendAsset: asset,
            sendAmount: amount,
            destination: publicKey,
            destAsset: StellarSdk.Asset.native(),
            destMin: "0.0000001",
            path: [],
          })
        )
        .addOperation(StellarSdk.Operation.changeTrust({ asset, limit: "0" }))
  );
}

export async function sendXlm(keypair, destination, amount) {
  return buildAndSubmit(
    `Send ${amount} XLM → ${destination.substring(0, 8)}...`,
    keypair,
    (b) =>
      b.addOperation(
        StellarSdk.Operation.payment({
          destination,
          asset: StellarSdk.Asset.native(),
          amount,
        })
      )
  );
}

export async function accountMerge(keypair, destination) {
  return buildAndSubmit(
    `Merge ${keypair.publicKey().substring(0, 8)}... → ${destination.substring(0, 8)}...`,
    keypair,
    (b) =>
      b.addOperation(
        StellarSdk.Operation.accountMerge({ destination })
      )
  );
}

export async function getSwapEstimate(asset, amount) {
  try {
    const paths = await server
      .strictSendPaths(asset, amount, [StellarSdk.Asset.native()])
      .call();

    if (paths.records.length === 0) return null;

    // Best path = highest destination amount
    const best = paths.records.reduce((a, b) =>
      parseFloat(a.destination_amount) > parseFloat(b.destination_amount) ? a : b
    );
    return best.destination_amount;
  } catch (e) {
    return null;
  }
}

export async function createAccount(keypair, destination, startingBalance) {
  return buildAndSubmit(
    `Create account ${destination.substring(0, 8)}... with ${startingBalance} XLM`,
    keypair,
    (b) =>
      b.addOperation(
        StellarSdk.Operation.createAccount({
          destination,
          startingBalance,
        })
      )
  );
}
