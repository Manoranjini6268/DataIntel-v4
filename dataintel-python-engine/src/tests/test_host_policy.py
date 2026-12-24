import http.server
import socket
import threading

import pytest

from src.common.exception.errors import ConnectionFailed, QueryFailed
from src.modules.sources import host_policy, mysql_client
from src.modules.sources.entities import SourceConfig
from src.modules.sources.es_client import EsClient


@pytest.fixture
def public_only(monkeypatch):
    monkeypatch.setenv("ENGINE_ALLOW_PRIVATE_HOSTS", "false")


@pytest.fixture
def web_server():
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            seen.append(self.path)
            self.send_response(302 if self.path == "/redirect" else 200)
            self.send_header("Location", "/elsewhere")
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", seen
    server.shutdown()


@pytest.mark.parametrize(
    "host",
    ["localhost", "127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "::ffff:127.0.0.1",
     "64:ff9b::7f00:1", "100.64.0.1", "2130706433"],
)  # fmt: skip
def test_private_addresses_are_refused(public_only, host):
    with pytest.raises(ConnectionFailed):
        host_policy.address_for(host, 3306)


def test_public_address_is_allowed(public_only):
    assert host_policy.address_for("8.8.8.8", 3306) == "8.8.8.8"


def test_a_name_with_any_private_address_is_refused(public_only, monkeypatch):
    answers = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 3306)) for ip in ("8.8.8.8", "10.0.0.1")]
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: answers)
    with pytest.raises(ConnectionFailed) as err:
        host_policy.address_for("db.example.com", 3306)
    assert err.value.code == "HOST_NOT_ALLOWED"


def test_both_clients_apply_it(public_only, web_server):
    base, seen = web_server
    with pytest.raises(ConnectionFailed) as es:
        EsClient(SourceConfig(type="ELASTICSEARCH", host=base)).request("GET", "/")
    with pytest.raises(ConnectionFailed) as mysql:
        mysql_client.test(SourceConfig(type="MYSQL", host="127.0.0.1", database="x"))
    assert es.value.code == mysql.value.code == "HOST_NOT_ALLOWED"
    assert seen == []


def test_redirects_are_not_followed(monkeypatch, web_server):
    monkeypatch.setenv("ENGINE_ALLOW_PRIVATE_HOSTS", "true")
    base, seen = web_server
    client = EsClient(SourceConfig(type="ELASTICSEARCH", host=base))
    assert client.request("GET", "/") == {}
    with pytest.raises(QueryFailed):
        client.request("GET", "/redirect")
    assert "/elsewhere" not in seen
