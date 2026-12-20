# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError, Principal
from contextgw.guardrails.identity import authenticate


def test_valid_token_maps_groups(cfg, token):
    p = authenticate(f"Bearer {token('dev-assistant', groups=['engineering', 'role:admin'])}", cfg)
    assert replace(p, token=None) == Principal("dev-assistant", None, ("group:engineering", "role:admin"))
    assert p.token


def test_delegated_user_from_act_claim(cfg, token):
    assert authenticate(f"Bearer {token('dev-assistant', act='alice')}", cfg).user == "alice"


@pytest.mark.parametrize("header", [None, "", "Basic abc", "Bearer", "Bearer not-a-jwt"])
def test_malformed_headers_rejected(cfg, header):
    with pytest.raises(ContextgwError) as e:
        authenticate(header, cfg)
    assert e.value.code == "unauthenticated"


@pytest.mark.parametrize("claims", [{"aud": "someone-else"}, {"iss": "https://evil"}, {"ttl": -30}])
def test_wrong_audience_issuer_or_expired_rejected(cfg, token, claims):
    with pytest.raises(ContextgwError) as e:
        authenticate(f"Bearer {token('dev-assistant', **claims)}", cfg)
    assert e.value.code == "unauthenticated"


def test_token_signed_by_unknown_key_rejected(cfg, tmp_path):
    from contextgw.guardrails.identity import mint
    forged = mint(tmp_path / "attacker", "dev-assistant", aud=cfg.audience, iss=cfg.issuer)
    with pytest.raises(ContextgwError):
        authenticate(f"Bearer {forged}", cfg)
