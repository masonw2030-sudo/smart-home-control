import json
import os
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO, StringIO
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

import smart_home


class LimitedBody(BytesIO):
    def __init__(self, data):
        super().__init__(data)
        self.read_calls = []

    def read(self, size=-1):
        self.read_calls.append(size)
        return super().read(size)


class HomeAssistantClientTests(unittest.TestCase):
    def test_states_only_returns_supported_entities(self):
        response = BytesIO(
            json.dumps(
                [
                    {"entity_id": "light.kitchen", "state": "on"},
                    {"entity_id": "sensor.temperature", "state": "20"},
                    {"state": "invalid"},
                    None,
                    {"entity_id": 2, "state": "invalid"},
                ]
            ).encode()
        )
        opener = Mock()
        opener.open.return_value = response
        with patch("smart_home.build_opener", return_value=opener):
            states = smart_home.HomeAssistantClient(
                "http://ha.local:8123/", "secret", allow_insecure_http=True
            ).states()

        self.assertEqual([item["entity_id"] for item in states], ["light.kitchen"])
        request = opener.open.call_args.args[0]
        self.assertEqual(request.full_url, "http://ha.local:8123/api/states")
        self.assertEqual(request.get_header("Authorization"), "Bearer secret")

    def test_control_posts_entity_to_its_domain_service(self):
        opener = Mock()
        opener.open.return_value = BytesIO(b"[]")
        with patch("smart_home.build_opener", return_value=opener):
            smart_home.HomeAssistantClient(
                "http://ha.local", "secret", allow_insecure_http=True
            ).control("off", "switch.fan")

        request = opener.open.call_args.args[0]
        self.assertEqual(
            request.full_url, "http://ha.local/api/services/switch/turn_off"
        )
        self.assertEqual(json.loads(request.data), {"entity_id": "switch.fan"})

    def test_rejects_unsafe_or_invalid_urls_and_entities(self):
        for url in (
            "ftp://ha.local",
            "http://user:password@ha.local",
            "http://ha.local?token=value",
            "http://ha.local:99999",
            "http://[invalid",
        ):
            with self.subTest(url=url), self.assertRaises(smart_home.HomeAssistantError):
                smart_home.HomeAssistantClient(url, "secret")

        client = smart_home.HomeAssistantClient(
            "http://ha.local", "secret", allow_insecure_http=True
        )
        with self.assertRaises(smart_home.HomeAssistantError):
            client.control("on", "light.kitchen;touch")

    def test_rejects_malformed_tokens_before_building_http_headers(self):
        invalid_tokens = (
            "token\r\ninjected",
            "token\tcontrol",
            "token\x7f",
            "non-ascii-\N{LATIN SMALL LETTER E WITH ACUTE}",
            "token with space",
            None,
            123,
        )
        for token in invalid_tokens:
            with self.subTest(token_type=type(token).__name__), patch(
                "smart_home.build_opener"
            ) as build_opener:
                with self.assertRaises(smart_home.HomeAssistantError) as raised:
                    smart_home.HomeAssistantClient("https://ha.local", token)
                build_opener.assert_not_called()
                self.assertNotIn(str(token), str(raised.exception))

    def test_http_errors_never_read_or_echo_untrusted_response_bodies(self):
        bodies = (
            b"not-json",
            b'{"message": 17}',
            b'{"message": "bad secret-token"}',
            b'{"message": "partial secret-"}',
            b'{"message": "secret-token' + b"x" * 10000 + b'"}',
        )
        for body in bodies:
            with self.subTest(body_length=len(body)):
                error_body = LimitedBody(body)
                response_error = HTTPError(
                    "http://ha.local/api/states", 401, "unauthorized", None, error_body
                )
                with patch("smart_home.build_opener") as build_opener:
                    build_opener.return_value.open.side_effect = response_error
                    client = smart_home.HomeAssistantClient(
                        "http://ha.local", "secret-token", allow_insecure_http=True
                    )
                    with self.assertRaises(smart_home.HomeAssistantError) as raised:
                        client.states()
                self.assertNotIn("secret-token", str(raised.exception))
                self.assertNotIn("partial secret-", str(raised.exception))
                self.assertIn("HTTP 401", str(raised.exception))
                self.assertEqual(error_body.read_calls, [])

    def test_success_response_reads_are_bounded_and_errors_are_generic(self):
        payloads = (
            b'{"access_token":"test-only-token"',
            b" " * (smart_home.MAX_RESPONSE_BYTES + 1) + b"test-only-token",
        )
        for body in payloads:
            with self.subTest(body_length=len(body)):
                response = LimitedBody(body)
                with patch("smart_home.build_opener") as build_opener:
                    build_opener.return_value.open.return_value = response
                    with self.assertRaises(smart_home.HomeAssistantError) as raised:
                        smart_home.HomeAssistantClient(
                            "http://ha.local",
                            "test-only-token",
                            allow_insecure_http=True,
                        ).states()
                self.assertEqual(
                    response.read_calls, [smart_home.MAX_RESPONSE_BYTES + 1]
                )
                self.assertNotIn("test-only-token", str(raised.exception))

    def test_network_errors_do_not_echo_untrusted_reason_text(self):
        with patch("smart_home.build_opener") as build_opener:
            build_opener.return_value.open.side_effect = URLError(
                "server echoed test-only-token"
            )
            with self.assertRaises(smart_home.HomeAssistantError) as raised:
                smart_home.HomeAssistantClient(
                    "https://ha.local", "test-only-token"
                ).states()
        self.assertNotIn("test-only-token", str(raised.exception))
        self.assertIn("Could not reach Home Assistant", str(raised.exception))

    def test_client_timeout_is_finite_and_bounded(self):
        for timeout in (0, -1, float("inf"), float("nan"), 121):
            with self.subTest(timeout=timeout), self.assertRaises(
                smart_home.HomeAssistantError
            ):
                smart_home.HomeAssistantClient("https://ha.local", "token", timeout)

    def test_redirect_does_not_forward_bearer_token(self):
        second_hits = []
        first_auth_headers = []

        class RedirectTargetHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                second_hits.append(self.headers.get("Authorization"))
                self.send_response(200)
                self.end_headers()

            def log_message(self, *_args):
                pass

        target_server = HTTPServer(("127.0.0.1", 0), RedirectTargetHandler)
        target_thread = threading.Thread(target=target_server.serve_forever, daemon=True)
        target_thread.start()
        self.addCleanup(target_server.server_close)
        self.addCleanup(target_thread.join, 2)
        self.addCleanup(target_server.shutdown)

        class HomeAssistantHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                first_auth_headers.append(self.headers.get("Authorization"))
                self.send_response(302)
                self.send_header(
                    "Location", f"http://127.0.0.1:{target_server.server_port}/redirect"
                )
                self.end_headers()

            def log_message(self, *_args):
                pass

        home_server = HTTPServer(("127.0.0.1", 0), HomeAssistantHandler)
        home_thread = threading.Thread(target=home_server.serve_forever, daemon=True)
        home_thread.start()
        self.addCleanup(home_server.server_close)
        self.addCleanup(home_thread.join, 2)
        self.addCleanup(home_server.shutdown)

        client = smart_home.HomeAssistantClient(
            f"http://127.0.0.1:{home_server.server_port}",
            "secret-token",
            allow_insecure_http=True,
        )
        with self.assertRaises(smart_home.HomeAssistantError):
            client.states()

        self.assertEqual(first_auth_headers, ["Bearer secret-token"])
        self.assertEqual(second_hits, [])


class CommandLineTests(unittest.TestCase):
    @patch.dict("os.environ", {"HA_URL": "http://ha.local", "HA_TOKEN": "secret"})
    def test_list_domain_filters_real_response(self):
        opener = Mock()
        opener.open.return_value = BytesIO(
            json.dumps(
                [
                    {"entity_id": "light.kitchen", "state": "on"},
                    {"entity_id": "switch.fan", "state": "off"},
                ]
            ).encode()
        )
        output = StringIO()
        with patch("smart_home.build_opener", return_value=opener), redirect_stdout(
            output
        ):
            result = smart_home.main(
                ["list", "--domain", "light", "--allow-insecure-http"]
            )

        self.assertEqual(result, 0)
        self.assertEqual(output.getvalue(), "light.kitchen: on\n")

    @patch.dict("os.environ", {"HA_URL": "http://ha.local", "HA_TOKEN": "secret"})
    def test_service_error_does_not_print_token(self):
        response_error = HTTPError(
            "http://ha.local/api/services/light/turn_on",
            401,
            "unauthorized",
            None,
            BytesIO(b'{"message":"secret was rejected"}'),
        )
        stderr = StringIO()
        with patch("smart_home.build_opener") as build_opener, redirect_stderr(stderr):
            build_opener.return_value.open.side_effect = response_error
            result = smart_home.main(
                ["on", "light.kitchen", "--allow-insecure-http"]
            )

        self.assertEqual(result, 1)
        self.assertNotIn("secret", stderr.getvalue())

    @patch.dict(os.environ, {"HA_URL": "http://ha.local", "HA_TOKEN": "secret-token"})
    def test_http_is_refused_without_opt_in_or_request(self):
        stderr = StringIO()
        with patch("smart_home.build_opener") as build_opener, redirect_stderr(stderr):
            result = smart_home.main(["list"])

        self.assertEqual(result, 1)
        build_opener.assert_not_called()
        self.assertIn("--allow-insecure-http", stderr.getvalue())
        self.assertNotIn("secret-token", stderr.getvalue())

    def test_http_library_client_requires_explicit_opt_in(self):
        with patch("smart_home.build_opener") as build_opener:
            with self.assertRaises(smart_home.HomeAssistantError):
                smart_home.HomeAssistantClient("http://ha.local", "token")
        build_opener.assert_not_called()

    @patch.dict(os.environ, {"HA_URL": "https://ha.local", "HA_TOKEN": "token\r\ninjected"})
    def test_malformed_environment_token_fails_without_traceback_or_echo(self):
        stderr = StringIO()
        with patch("smart_home.build_opener") as build_opener, redirect_stderr(stderr):
            result = smart_home.main(["list"])

        self.assertEqual(result, 1)
        build_opener.assert_not_called()
        self.assertNotIn("token", stderr.getvalue())
        self.assertNotIn("Traceback", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
