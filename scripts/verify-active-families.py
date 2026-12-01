"""Independent exact-decimal audit of the captured indexer data; no application imports."""
import json
from datetime import datetime
from decimal import Decimal
from pathlib import Path

fixtures = Path(__file__).resolve().parents[1] / "test/fixtures/active-families"
metadata = json.loads((fixtures / "metadata.json").read_text())
now = datetime.fromisoformat(metadata["fetchedAt"]).timestamp()
positions = json.loads((fixtures / "positions.json").read_text())["list"]
by_address = {p["position"].lower(): p for p in positions}


def live(p):
    return not (p["closed"] or p["denied"] or p.get("archived")) and p["start"] <= now < p["expiration"]


def original(p):
    visited = set()
    while p["position"].lower() not in visited:
        visited.add(p["position"].lower())
        if p["isOriginal"] and p["position"].lower() == p["original"].lower():
            return p
        p = by_address.get(p["original"].lower())
        if p is None:
            return None
    return None


def family_open(root):
    return root["closed"] and not (root["denied"] or root.get("archived")) and root["start"] <= now < root["expiration"]


result = {}
for token in sorted({p["collateral"].lower() for p in positions}):
    members = [p for p in positions if p["collateral"].lower() == token]
    # A closed original keeps its family alive while a clone is open; denied, expired,
    # archived or not-yet-started originals end the family.
    active = [p for p in members if live(p) and (root := original(p)) and root["collateral"].lower() == token and (live(root) or family_open(root))]
    roots = list({original(p)["position"].lower(): original(p) for p in active}.values())
    scale = Decimal(10) ** 18
    limit = sum((Decimal(p["limitForClones"]) / scale for p in roots), Decimal(0))
    gross = sum((Decimal(p["minted"]) / scale for p in active), Decimal(0))
    reserve = sum((Decimal(p["minted"]) / scale * Decimal(p["reserveContribution"]) / 1_000_000 for p in active), Decimal(0))
    result[token] = {"symbol": members[0]["collateralSymbol"], "originals": [p["position"].lower() for p in roots], "activePositions": [p["position"].lower() for p in active], "limit": str(limit), "gross": str(gross), "reserve": str(reserve), "withdrawable": str(gross - reserve), "remaining": str(limit - gross)}
print(json.dumps(result, indent=2))
