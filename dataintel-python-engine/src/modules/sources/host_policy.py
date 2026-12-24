"""Which machines a datasource may point at.

Anyone who can add a datasource chooses a host the engine then connects to. On a public
server that must not reach the engine's own network: the catalog database, internal
services, or a cloud provider's metadata address. So only public addresses are allowed
unless ENGINE_ALLOW_PRIVATE_HOSTS is on.

The check is made on the resolved address and that same address is connected to. Checking
the name and letting the driver resolve it again could give a different answer.
"""

from __future__ import annotations

import http.client
import ipaddress
import socket
import ssl
import urllib.request

from src.common.exception.errors import ConnectionFailed
from src.core.conf import settings


def _is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address):
        # IPv4 inside IPv6 is judged as the IPv4 address it reaches.
        ip = ip.ipv4_mapped or ip.sixtofour or ip
        if ip in ipaddress.ip_network("64:ff9b::/96"):
            ip = ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
    return ip.is_global and not ip.is_multicast


def address_for(host: str, port: int) -> str:
    """The address to connect to for `host`; refuses one that is not public."""
    if settings.allow_private_hosts():
        return host
    try:
        found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError) as err:
        raise ConnectionFailed("UNREACHABLE", f'The host "{host}" could not be found. Check the address.') from err
    addresses = [str(entry[4][0]) for entry in found]
    if not addresses or not all(_is_public(address) for address in addresses):
        raise ConnectionFailed(
            "HOST_NOT_ALLOWED",
            f'"{host}" is a private or local address, which this server does not connect to. '
            "If you run DataIntel yourself, set ENGINE_ALLOW_PRIVATE_HOSTS=true for the engine.",
        )
    return addresses[0]


def _create_connection(address: tuple[str, int], *args, **kwargs) -> socket.socket:
    host, port = address
    return socket.create_connection((address_for(host, port), port), *args, **kwargs)


class _HTTPConnection(http.client.HTTPConnection):
    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._create_connection = _create_connection


class _HTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._create_connection = _create_connection


class _HTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):  # noqa: ANN001, ANN201
        return self.do_open(_HTTPConnection, req)


class _HTTPSHandler(urllib.request.HTTPSHandler):
    def __init__(self, context: ssl.SSLContext | None) -> None:
        super().__init__()
        self._ssl_context = context

    def https_open(self, req):  # noqa: ANN001, ANN201
        return self.do_open(_HTTPSConnection, req, context=self._ssl_context)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Elasticsearch does not redirect, and following one would send the credentials along."""

    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003, ANN201
        return None


def opener(context: ssl.SSLContext | None) -> urllib.request.OpenerDirector:
    """HTTP(S) that connects only where the policy allows, ignoring any system proxy."""
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), _HTTPHandler(), _HTTPSHandler(context), _NoRedirect())
