import json
import os
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import BytesIO
from io import StringIO
from unittest.mock import Mock, patch

import check_connection


class CheckConnectionTests(unittest.TestCase):
    def test_validates_urls_without_credentials_or_query_parameters(self):
        self.assertEqual(
            check_connection.validate_url("http://homeassistant.local:8123/"),
            "http://homeassistant.local:8123",
        )
        for url in (
            "ftp://homeassistant.local",
            "http://user:password@homeassistant.local",
            "http://homeassistant.local?access_token=secret",
            "http://homeassistant.local:99999",
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                check_connection.validate_url(url)

    def test_reads_states_without_calling_services(self):
        states = [{"entity_id": "light.kitchen", "state": "on"}]
        opener = Mock()
        opener.open.return_value = BytesIO(json.dumps(states).encode())
        with patch("check_connection.build_opener", return_value=opener):
            result = check_connection.read_states(
                "http://homeassistant.local:8123", "test-token",
                allow_insecure_http=True,
            )

        request = opener.open.call_args.args[0]
        self.assertEqual(request.full_url, "http://homeassistant.local:8123/api/states")
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-token")
        self.assertEqual(result, states)

    def test_limits_response_size(self):
        oversized = b" " * (check_connection.MAX_BYTES + 1)
        opener = Mock()
        opener.open.return_value = BytesIO(oversized)
        with patch("check_connection.build_opener", return_value=opener):
            with self.assertRaisesRegex(ValueError, "too large"):
                check_connection.read_states(
                    "http://homeassistant.local", "test-token",
                    allow_insecure_http=True,
                )

    def test_library_http_requires_explicit_opt_in(self):
        with patch("check_connection.build_opener") as build_opener:
            with self.assertRaisesRegex(ValueError, "explicit opt-in"):
                check_connection.read_states(
                    "http://homeassistant.local", "test-token"
                )
        build_opener.assert_not_called()

    def test_library_timeout_is_finite_and_bounded(self):
        for timeout in (0, -1, float("inf"), float("nan"), 121):
            with self.subTest(timeout=timeout), patch(
                "check_connection.build_opener"
            ) as build_opener:
                with self.assertRaises(ValueError):
                    check_connection.read_states(
                        "https://homeassistant.local", "token", timeout=timeout
                    )
                build_opener.assert_not_called()

    def test_redirect_handler_refuses_redirects(self):
        handler = check_connection.NoRedirect()
        self.assertIsNone(
            handler.redirect_request(None, None, 302, "Found", {}, "http://elsewhere")
        )

    @patch.dict(os.environ, {"HA_URL": "http://homeassistant.local", "HA_TOKEN": "secret-token"})
    def test_http_is_refused_without_opt_in_or_request(self):
        stderr = StringIO()
        with patch("check_connection.build_opener") as build_opener, redirect_stderr(
            stderr
        ):
            result = check_connection.main([])

        self.assertEqual(result, 2)
        build_opener.assert_not_called()
        self.assertIn("--allow-insecure-http", stderr.getvalue())
        self.assertNotIn("secret-token", stderr.getvalue())

    @patch.dict(os.environ, {"HA_URL": "https://homeassistant.local", "HA_TOKEN": "secret"})
    def test_https_needs_no_insecure_opt_in(self):
        opener = Mock()
        opener.open.return_value = BytesIO(
            json.dumps([{"entity_id": "light.kitchen"}]).encode()
        )
        stdout = StringIO()
        stderr = StringIO()
        with patch("check_connection.build_opener", return_value=opener), redirect_stdout(
            stdout
        ), redirect_stderr(stderr):
            result = check_connection.main([])

        self.assertEqual(result, 0)
        self.assertIn("1 light and 0 switches", stdout.getvalue())
        self.assertNotIn("unencrypted", stderr.getvalue())
        self.assertEqual(opener.open.call_args.args[0].get_method(), "GET")

    @patch.dict(os.environ, {"HA_URL": "http://homeassistant.local", "HA_TOKEN": "test-only-token"})
    def test_http_opt_in_warns_and_remains_read_only(self):
        opener = Mock()
        opener.open.return_value = BytesIO(
            json.dumps([{"entity_id": "switch.fan"}]).encode()
        )
        stdout = StringIO()
        stderr = StringIO()
        with patch("check_connection.build_opener", return_value=opener), redirect_stdout(
            stdout
        ), redirect_stderr(stderr):
            result = check_connection.main(["--allow-insecure-http"])

        self.assertEqual(result, 0)
        self.assertIn("unencrypted", stderr.getvalue())
        self.assertIn("0 lights and 1 switch", stdout.getvalue())
        request = opener.open.call_args.args[0]
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.full_url, "http://homeassistant.local/api/states")


if __name__ == "__main__":
    unittest.main()
