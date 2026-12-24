from app.api.health import BACKEND_ROOT
from app.export_openapi import render_contract


def test_committed_openapi_contract_matches_the_code() -> None:
    committed = (BACKEND_ROOT.parent / "shared/contracts/openapi.json").read_text()
    assert committed == render_contract(), "Contract changed: run `make contract`"
