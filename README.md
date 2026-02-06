# Stellar Wallet Combiner

Consolidates multiple Stellar wallets into a single destination address. Swaps all non-XLM assets to XLM via path payments on the Stellar DEX, removes trustlines, and merges accounts.

## How It Works

The tool uses a **collector pattern** to minimize complexity:

```
Source Wallets          Collector (Wallet 1)         Destination
┌──────────┐
│ Wallet 2 │──assets──►┌──────────┐
│ XLM+USDC │           │ Wallet 1 │
└──────────┘           │          │
┌──────────┐           │ Receives │  swap all    ┌─────────────┐
│ Wallet 3 │──assets──►│ all non- │──assets to──►│ Destination │
│ XLM+BTC  │           │ XLM      │  XLM via DEX │             │
└──────────┘           │ assets   │              │ Receives    │
┌──────────┐           │          │  then all    │ all XLM via │
│ Wallet N │──assets──►│          │  wallets     │ account     │
│ XLM+ETH  │           └──────────┘──merge──────►│ merge       │
└──────────┘                                     └─────────────┘
```

### Phase 1: Transfer assets to collector
For each source wallet (sequentially):
- Transfer all non-XLM asset balances to the collector wallet (wallet 1)
- Create trustlines on the collector as needed to receive each asset
- Remove trustlines on the source wallet after each transfer

### Phase 2: Swap to XLM on collector
- For each asset, queries Horizon's strict-send paths to show the **expected XLM amount and rate**
- Prompts for approval before each swap (even with `--force`)
- Swaps using `pathPaymentStrictSend` (routes through the Stellar DEX)
- Removes trustlines on the collector after each swap

### Phase 3: Account merge
- Merge every wallet (including the collector) into the destination
- `accountMerge` sends **all** XLM (including the base reserve) and closes the account

If any transaction fails at any point, the tool logs the error and **stops immediately**. Wallets are processed sequentially so you know exactly where it stopped.

## Setup

```bash
npm install
```

### Configuration

**`.env`** — set your destination and network:
```
DESTINATION_ADDRESS=GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
NETWORK=testnet
```

`NETWORK` can be `testnet` or `public`.

**`secrets.txt`** — one Stellar secret key per line:
```
SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

Both files are gitignored.

## Usage

### List all balances (read-only, no transactions)
```bash
npm run list
```
Shows XLM and all asset balances for every wallet in `secrets.txt`, plus the destination. Prints totals at the end.

### Combine wallets (interactive)
```bash
npm run combine
```
Processes each wallet sequentially. Before each wallet, shows its balances and prompts:
```
[3/10] GABC...
  XLM: 1500.0000000
  USDC: 250.0000000 (issuer: GBBD47IF...)
  Proceed with this wallet? [Y/n]
```
Answer `n` to skip a wallet and move to the next one.

### Combine wallets (skip wallet prompts)
```bash
npm run combine:force
```
Skips the per-wallet approval prompts in Phase 1. **Still prompts for each swap** in Phase 2 with the expected amount:
```
  316.3926198 TEST1 → ~316.3926198 XLM (rate: 1.0000000 XLM/TEST1)
  Approve this swap? [Y/n]
```
Answer `n` to skip a swap (the trustline is kept for that asset).

### Testnet setup (for testing)
```bash
npm run setup-testnet
```
Creates a full test environment:
- 1 issuer account with 3 fake assets (TEST1, TEST2, TEST3)
- 10 source wallets funded via friendbot with random balances of each asset
- DEX liquidity so path payments can route TEST→XLM
- Writes source keys to `secrets.txt` and destination to `.env`

## Error Handling

- Every transaction is verified against Horizon after submission
- On failure: logs the Horizon error codes, prints which wallet failed, and calls `process.exit(1)`
- Sequential processing means wallets before the failure are done, wallets after are untouched
- The destination address is created automatically if it doesn't exist

## File Structure

```
├── .env                  # Destination address + network (gitignored)
├── .env.example          # Template
├── secrets.txt           # Secret keys, one per line (gitignored)
├── package.json
└── src/
    ├── index.js           # CLI entry point
    ├── config.js          # Loads .env, exports network config + Horizon server
    ├── stellar.js         # Core Stellar operations (transfer, swap, merge, trustlines)
    ├── monitor.js         # Transaction submission, verification, logging, panic
    ├── list.js            # Balance listing across all wallets
    ├── combine.js         # Main 3-phase combine orchestration
    └── setup-testnet.js   # Testnet account/asset/DEX setup
```

## Dependencies

- [`@stellar/stellar-sdk`](https://github.com/stellar/js-stellar-sdk) — Official Stellar SDK (Apache-2.0, maintained by Stellar Development Foundation)
- [`dotenv`](https://github.com/motdotla/dotenv) — Environment variable loading

## Important Notes

- **The destination only needs its public key** — account merges are signed by the source wallet, not the destination
- **Account merge closes the source account permanently** — the secret key becomes useless after merge
- **Path payments rely on DEX liquidity** — on mainnet, major assets (USDC, yXLM, etc.) have deep liquidity. Illiquid assets may fail with `op_too_few_offers`
- **Minimum destMin is set to 0.0000001 XLM** — the swap accepts whatever the market gives. For large amounts on mainnet, consider adjusting this in `src/stellar.js` to set a floor
