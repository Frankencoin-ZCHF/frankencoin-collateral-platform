---
{
  "asset_name": "Wrapped Bitcoin",
  "asset_ticker": "WBTC",
  "contract_address": "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599",
  "assessment_date": "2026-08-01",
  "author": "Paolo Di Stefano",
  "links": {
    "etherscan": "https://etherscan.io/token/0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599",
    "coingecko": "https://www.coingecko.com/en/coins/wrapped-bitcoin",
    "website": "https://wbtc.network/",
    "docs": "https://docs.wbtc.network/overview/wbtc-overview",
    "other": "https://docs.wbtc.network/overview/proof-of-reserve-and-transparency-dashboard"
  },
  "risk_scores": {
    "public_information": "Strong",
    "free_float": "Strong",
    "market_risk": "16.68%",
    "tail_risks": {
      "counterparty_risks": [
        {
          "name": "BitGo + Merchant network",
          "probability": "Very Low",
          "severity": "Severe",
          "compensation": "3%"
        }
      ],
      "smart_contract_risks": [
        {
          "name": "Smart Contract Exploit",
          "probability": "Very Low",
          "severity": "Severe",
          "compensation": "0.5%"
        }
      ],
      "governance_risks": [
        {
          "name": "Admin-Control",
          "probability": "Negligible",
          "severity": "n/a",
          "compensation": "0.5%"
        }
      ],
      "legal_risks": [
        {
          "name": "n/a",
          "probability": "n/a",
          "severity": "n/a",
          "compensation": "0%"
        }
      ],
      "liquidity_risks": [
        {
          "name": "Redemption Failure",
          "probability": "Negligible",
          "severity": "n/a",
          "compensation": "0%"
        }
      ],
      "contagion_risks": [
        {
          "name": "Systemic crypto-market contagion",
          "probability": "n/a",
          "severity": "n/a",
          "compensation": "0%"
        }
      ]
    }
  },
  "risk_parameters": {
    "retained_reserve": 0.2,
    "target_interest_rate": 0.005,
    "global_minting_limit": null,
    "liquidation_price": 45000,
    "maturity": null,
    "auction_duration": 24,
    "minimum_collateral": 0.1
  }
}
---

# Synthetic tail-risk alignment fixture

Visual regression only: compensation rows sum to 4%. Not a real assessment.
