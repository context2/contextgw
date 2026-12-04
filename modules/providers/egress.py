# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Egress guard against SSRF: outbound calls never reach link-local or cloud metadata addresses.
CX_EGRESS_BLOCK_PRIVATE=1 also refuses every non-public address, except the CIDRs listed in CX_EGRESS_ALLOW."""

import ipaddress
import os
import socket
import urllib.parse

import httpx

METADATA = {ipaddress.ip_address(a) for a in ("169.254.169.254", "100.100.100.200", "fd00:ec2::254")}


class EgressBlocked(httpx.HTTPError):
    """The address a URL resolves to may not be called."""


def _refused(ip, block_private: bool, allowed: list) -> bool:
    ip = getattr(ip, "ipv4_mapped", None) or ip
    if ip in METADATA or ip.is_link_local or ip.is_multicast or ip.is_unspecified:
        return True
    return block_private and not ip.is_global and not any(ip in net for net in allowed)


def check(url: str) -> None:
    """Raises EgressBlocked when any address of the URL's host is refused; unresolvable hosts fail on connect."""
    name = urllib.parse.urlsplit(url).hostname
    if not name:
        return
    try:
        found = {info[4][0].split("%")[0] for info in socket.getaddrinfo(name, None)}
    except (OSError, UnicodeError):
        return
    block_private = os.environ.get("CX_EGRESS_BLOCK_PRIVATE", "").lower() in ("1", "true", "yes")
    allowed = [ipaddress.ip_network(n.strip()) for n in os.environ.get("CX_EGRESS_ALLOW", "").split(",") if n.strip()]
    if any(_refused(ipaddress.ip_address(a), block_private, allowed) for a in found):
        raise EgressBlocked(f"outbound calls to {name} are not allowed")
