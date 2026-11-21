"""Publish the review contract with the static site from the same definition as the local API."""

import json
from pathlib import Path

from backend.advisory import advisory_contract
from scripts.pipeline_io import write_atomic


if __name__ == "__main__":
    destination = Path(__file__).resolve().parents[1] / "public" / "advisory-contract.json"
    document = json.dumps(advisory_contract(), ensure_ascii=False, allow_nan=False, indent=2)
    write_atomic(destination, (document + "\n").encode("utf-8"))
