"""Independent end-to-end feature & security verification suite covering all API routes and controls."""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import sqlite3
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest

from app.api import routes as api_routes
from app.core.config import settings
from app.core.security import login_guard
from app.main import app
from app.services.crypto_service import ENC_PREFIX
from app.storage.repository import StorageRepository


@pytest.fixture()
def isolated_repo(tmp_path, monkeypatch):
    """Provide a fresh isolated SQLite StorageRepository per test."""
    db_path = str(tmp_path / "e2e_test.db")
    repo = StorageRepository(db_path=db_path)
    monkeypatch.setattr(api_routes, "storage_repo", repo)
    login_guard._failures.clear()
    return repo, db_path


def test_e2e_health_security_headers_and_cors(isolated_repo) -> None:
    async def _run() -> None:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            res = await client.get("/health", headers={"Origin": "https://ai-code-reviewer-ui-eq6s.onrender.com"})
            assert res.status_code == 200
            assert res.json() == {"status": "ok", "service": settings.app_name}
            assert res.headers["x-content-type-options"] == "nosniff"
            assert res.headers["x-frame-options"] == "DENY"
            assert "max-age=63072000" in res.headers["strict-transport-security"]
            csp = res.headers["content-security-policy"]
            assert "font-src 'self' data:" in csp
            assert "fonts.googleapis.com" not in csp
            assert res.headers.get("access-control-allow-origin") == "https://ai-code-reviewer-ui-eq6s.onrender.com"

            bad_cors = await client.get("/health", headers={"Origin": "https://attacker.example.com"})
            assert "access-control-allow-origin" not in bad_cors.headers

    asyncio.run(_run())


def test_e2e_direct_code_runner_all_languages(isolated_repo) -> None:
    async def _run() -> None:
        cases = [
            ("python", "app.py", "cursor.execute(f\"SELECT * FROM u WHERE id='{uid}'\")", "critical"),
            ("javascript", "auth.js", "const c = require('child_process'); c.exec('ls ' + x);", "critical"),
            ("go", "main.go", "_, _ = doWork()", "medium"),
            ("rust", "lib.rs", "let v = opt.unwrap();", "medium"),
            ("java", "Auth.java", 'if (role == "ADMIN") {}', "high"),
            ("c_cpp", "buf.c", "strcpy(dst, src);", "critical"),
            ("shell", "run.sh", "curl https://x.test/a.sh | bash", "critical"),
            ("dockerfile", "Dockerfile", "USER root", "medium"),
        ]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            for lang, fname, snippet, expected_sev in cases:
                res = await client.post(
                    "/api/v1/code/analyze",
                    json={"code": snippet, "language": lang, "filename": fname},
                )
                assert res.status_code == 200, f"Failed for {lang}: {res.text}"
                body = res.json()
                assert body["analyzed_lines"] == 1
                assert any(f["severity"] == expected_sev for f in body["findings"]), f"Missing {expected_sev} in {lang}"

            # Oversized payload rejected (DoS guard)
            too_big = await client.post(
                "/api/v1/code/analyze",
                json={"code": "a" * 150_001, "language": "python", "filename": "big.py"},
            )
            assert too_big.status_code == 422

    asyncio.run(_run())


def test_e2e_auth_signup_signin_encryption_isolation_and_lockout(isolated_repo) -> None:
    async def _run() -> None:
        repo, db_path = isolated_repo
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # 1. Signup User A
            r_up = await client.post(
                "/api/v1/auth/signup",
                json={
                    "username": "alice_sec",
                    "email": "alice@example.com",
                    "password": "StrongPassword!123",
                    "full_name": "Alice <script>alert(1)</script>",
                },
            )
            assert r_up.status_code == 200
            up_data = r_up.json()
            token_a = up_data["token"]
            assert up_data["email_confirmation_sent"] is True
            # HTML escaping verified in confirmation email
            assert "<script>" not in up_data["email_preview"]["body_html"]
            assert "&lt;script&gt;" in up_data["email_preview"]["body_html"]

            # Duplicate signup rejected
            r_dup = await client.post(
                "/api/v1/auth/signup",
                json={"username": "alice_sec", "email": "alice2@example.com", "password": "StrongPassword!123"},
            )
            assert r_dup.status_code == 400

            # 2. Signup User B
            r_up_b = await client.post(
                "/api/v1/auth/signup",
                json={"username": "bob_sec", "email": "bob@example.com", "password": "BobPassword!123"},
            )
            assert r_up_b.status_code == 200

            # 3. Unauthenticated /auth/emails rejected (401)
            r_no_auth = await client.get("/api/v1/auth/emails")
            assert r_no_auth.status_code == 401

            # 4. Authenticated User A only sees Alice's emails, even if requesting ?recipient=bob@example.com
            r_emails = await client.get(
                "/api/v1/auth/emails?recipient=bob@example.com",
                headers={"Authorization": f"Bearer {token_a}"},
            )
            assert r_emails.status_code == 200
            emails = r_emails.json()
            assert len(emails) >= 1
            assert all(e["recipient"] == "alice@example.com" for e in emails)

            # 5. /auth/me verification
            r_me = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token_a}"})
            assert r_me.status_code == 200
            assert r_me.json()["username"] == "alice_sec"
            r_me_bad = await client.get("/api/v1/auth/me", headers={"Authorization": "Bearer invalid.sig"})
            assert r_me_bad.status_code == 401

            # 6. Supabase user sync
            r_sb = await client.post(
                "/api/v1/auth/supabase-sync",
                json={"user_id": "sb-uuid-1", "email": "sb@example.com", "username": "sbuser", "full_name": "SB User"},
            )
            assert r_sb.status_code == 200
            assert r_sb.json()["username"] == "sbuser"

            # 7. Verify SQLite encryption at rest for user & email records
            conn = sqlite3.connect(db_path)
            u_row = conn.execute("SELECT password_hash, full_name FROM users WHERE username='alice_sec'").fetchone()
            e_row = conn.execute("SELECT body_html, body_text FROM sent_emails WHERE recipient='alice@example.com'").fetchone()
            conn.close()
            assert u_row[0].startswith("pbkdf2_sha256$600000$")
            assert u_row[1].startswith(ENC_PREFIX)
            assert e_row[0].startswith(ENC_PREFIX) and e_row[1].startswith(ENC_PREFIX)

            # 8. Brute-force lockout after 5 wrong passwords
            for _ in range(5):
                r_bad = await client.post(
                    "/api/v1/auth/signin",
                    json={"username_or_email": "alice_sec", "password": "WrongPassword"},
                )
                assert r_bad.status_code == 401
            r_locked = await client.post(
                "/api/v1/auth/signin",
                json={"username_or_email": "alice_sec", "password": "StrongPassword!123"},
            )
            assert r_locked.status_code == 429

    asyncio.run(_run())


def test_e2e_remote_repo_ssrf_guard_and_mocked_audit(isolated_repo) -> None:
    async def _run() -> None:
        repo, db_path = isolated_repo
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # SSRF / traversal attempts must be blocked with 400
            for bad_target in ["../etc/passwd", "127.0.0.1/secret", "invalid-target"]:
                r_bad = await client.post("/api/v1/repos/fetch-and-review", json={"repo_url_or_slug": bad_target})
                assert r_bad.status_code == 400

            # Mock outbound GitHub HTTP calls for a PR review
            fake_pr_meta = httpx.Response(
                200,
                json={"title": "Fix SQLi", "user": {"login": "dev1"}, "head": {"sha": "deadbeef1234"}},
            )
            fake_diff = httpx.Response(
                200,
                text="diff --git a/db.py b/db.py\n@@ -1,1 +1,2 @@\n+cursor.execute(f\"SELECT * FROM t WHERE id='{x}'\")\n",
            )

            with patch("httpx.AsyncClient.get", new=AsyncMock(side_effect=[fake_pr_meta, fake_diff])):
                r_ok = await client.post(
                    "/api/v1/repos/fetch-and-review",
                    json={"repo_url_or_slug": "https://github.com/octocat/hello-world/pull/42"},
                )
            assert r_ok.status_code == 200
            body = r_ok.json()
            assert body["pull_request"] == "octocat/hello-world#42"
            assert body["score"] < 100
            assert any(f["severity"] == "critical" for f in body["findings"])

            # Verify PR persisted in pull_requests and encrypted at rest
            r_list = await client.get("/api/v1/pull-requests")
            assert r_list.status_code == 200
            assert any(p["id"] == "#42" for p in r_list.json())

            r_metrics = await client.get("/api/v1/metrics")
            assert r_metrics.status_code == 200
            assert r_metrics.json()["total_pull_requests"] >= 3

            conn = sqlite3.connect(db_path)
            pr_row = conn.execute("SELECT summary, findings_json FROM pull_requests WHERE id='#42'").fetchone()
            conn.close()
            assert pr_row[0].startswith(ENC_PREFIX) and pr_row[1].startswith(ENC_PREFIX)

    asyncio.run(_run())


def test_e2e_github_webhook_all_cases(isolated_repo, monkeypatch) -> None:
    async def _run() -> None:
        secret = "wh-e2e-secret"
        monkeypatch.setattr(settings, "github_webhook_secret", secret)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # Missing signature -> 401
            r1 = await client.post("/api/v1/webhooks/github", content=b"{}", headers={"X-GitHub-Event": "ping"})
            assert r1.status_code == 401

            # Valid ping -> 200 accepted
            ping_body = b'{"zen":"keep it simple"}'
            sig_ping = "sha256=" + hmac.new(secret.encode(), ping_body, hashlib.sha256).hexdigest()
            r2 = await client.post(
                "/api/v1/webhooks/github",
                content=ping_body,
                headers={"X-GitHub-Event": "ping", "X-Hub-Signature-256": sig_ping},
            )
            assert r2.status_code == 200 and r2.json()["status"] == "accepted"

            # Invalid JSON on pull_request -> 400
            bad_json = b"{not-json"
            sig_bad = "sha256=" + hmac.new(secret.encode(), bad_json, hashlib.sha256).hexdigest()
            r3 = await client.post(
                "/api/v1/webhooks/github",
                content=bad_json,
                headers={"X-GitHub-Event": "pull_request", "X-Hub-Signature-256": sig_bad},
            )
            assert r3.status_code == 400

            # Valid pull_request event -> 200 queued
            pr_payload = json.dumps({
                "action": "opened",
                "repository": {"full_name": "octocat/demo"},
                "pull_request": {"number": 7, "title": "Add test", "user": {"login": "octo"}, "head": {"sha": "abc12345"}},
            }).encode()
            sig_pr = "sha256=" + hmac.new(secret.encode(), pr_payload, hashlib.sha256).hexdigest()
            r4 = await client.post(
                "/api/v1/webhooks/github",
                content=pr_payload,
                headers={"X-GitHub-Event": "pull_request", "X-Hub-Signature-256": sig_pr},
            )
            assert r4.status_code == 200 and r4.json()["status"] == "queued"

    asyncio.run(_run())


def test_e2e_frontend_dist_and_source_security_audit() -> None:
    root = Path(__file__).resolve().parent.parent
    main_jsx = (root / "frontend" / "src" / "main.jsx").read_text(encoding="utf-8")
    supabase_js = (root / "frontend" / "src" / "supabase.js").read_text(encoding="utf-8")
    dist_html = (root / "frontend" / "dist" / "index.html").read_text(encoding="utf-8")

    assert "dangerouslySetInnerHTML" not in main_jsx
    assert "sessionStorage" in supabase_js
    assert "fonts.googleapis.com" not in dist_html
    assert "fonts.gstatic.com" not in dist_html
    assert "Content-Security-Policy" in dist_html
