"""Adaption hosted inference through the shared chat() boundary — mocked transport, never spends credits."""
import json

import httpx
import pytest

from echo import ai

SCHEMA = {"type": "object", "properties": {"ok": {"type": "string"}}}


class Resp:
    def __init__(self, status, body):
        self.status_code, self._body = status, body
        self.text = json.dumps(body)

    def json(self):
        return self._body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("x", request=httpx.Request("POST", "https://x"), response=httpx.Response(self.status_code))


def completion(content='{"ok": "yes"}', finish="stop", refusal=None):
    return {"choices": [{"finish_reason": finish, "message": {"role": "assistant", "content": content, "refusal": refusal}}],
            "usage": {"prompt_tokens": 120, "completion_tokens": 9}}


@pytest.fixture
def adaption(monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "adaption")
    monkeypatch.setattr(ai, "MODEL", "gemma-4-31b-it")
    monkeypatch.setenv("ADAPTION_API_KEY", "pt_live_test_not_real")
    monkeypatch.setattr(ai.time, "sleep", lambda s: None)
    calls = []

    def install(*responses):
        it = iter(responses)

        def post(url, json=None, headers=None, timeout=None):
            calls.append({"url": url, "body": json, "headers": headers})
            r = next(it)
            if isinstance(r, Exception):
                raise r
            return r
        monkeypatch.setattr(ai.httpx, "post", post)
        return calls
    return install


def test_structured_call_returns_object_and_usage(adaption):
    calls = adaption(Resp(200, completion()))
    before = dict(ai.USAGE)
    obj, meta = ai.chat("sys", "user", SCHEMA, 300)
    assert obj == {"ok": "yes"} and meta["provider"] == "adaption" and meta["model"] == "gemma-4-31b-it"
    assert meta["prompt_tokens"] == 120 and meta["eval_tokens"] == 9
    body = calls[0]["body"]
    assert calls[0]["url"].endswith("/chat/completions") and "tools" not in body
    assert body["response_format"]["type"] == "json_schema" and body["response_format"]["json_schema"]["schema"] == SCHEMA
    assert body["max_completion_tokens"] == 300 and "max_tokens" not in body
    assert ai.USAGE["prompt_tokens"] - before["prompt_tokens"] == 120


@pytest.mark.parametrize("status", [401, 403, 402, 400])
def test_auth_quota_and_bad_requests_fail_at_once_without_retry(adaption, status):
    calls = adaption(Resp(status, {"error": "x"}), Resp(200, completion()))
    with pytest.raises(ai.AIError, match=f"HTTP {status}"):
        ai.chat("s", "u", SCHEMA)
    assert len(calls) == 1


@pytest.mark.parametrize("first", [Resp(429, {}), Resp(503, {}), httpx.ConnectTimeout("t")])
def test_transient_errors_are_retried_once(adaption, first):
    calls = adaption(first, Resp(200, completion()))
    assert ai.chat("s", "u", SCHEMA)[0] == {"ok": "yes"} and len(calls) == 2


def test_second_transient_failure_gives_up(adaption):
    calls = adaption(Resp(429, {}), Resp(429, {}), Resp(200, completion()))
    with pytest.raises(ai.AIError):
        ai.chat("s", "u", SCHEMA)
    assert len(calls) == 2


def test_truncated_schema_reply_is_retried_once_in_json_object_mode(adaption):
    calls = adaption(Resp(200, completion(content='{"ok":' + chr(10) * 3, finish="length")), Resp(200, completion()))
    obj, meta = ai.chat("sys", "u", SCHEMA, 300)
    assert obj == {"ok": "yes"} and meta["json_object_fallback"] is True and meta["prompt_tokens"] == 240
    assert calls[1]["body"]["response_format"] == {"type": "json_object"} and "JSON schema" in calls[1]["body"]["messages"][0]["content"]


def test_truncated_twice_is_an_error(adaption):
    calls = adaption(Resp(200, completion(finish="length")), Resp(200, completion(finish="length")), Resp(200, completion()))
    with pytest.raises(ai.AIError, match="truncated"):
        ai.chat("s", "u", SCHEMA)
    assert len(calls) == 2


@pytest.mark.parametrize("resp,reason", [(completion(refusal="no"), "refused"),
                                         (completion(content="  "), "empty"), (completion(content="not json"), "JSONDecodeError")])
def test_truncated_refused_empty_or_malformed_replies_are_errors(adaption, resp, reason):
    adaption(Resp(200, resp))
    with pytest.raises(ai.AIError, match=reason):
        ai.chat("s", "u", SCHEMA)


def test_missing_key_means_ai_off_with_a_reason(monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "adaption")
    monkeypatch.delenv("ADAPTION_API_KEY", raising=False)
    assert ai.enabled() is False and "ADAPTION_API_KEY" in ai.info()["reason"]
    with pytest.raises(ai.AIError, match="ADAPTION_API_KEY"):
        ai.chat("s", "u", SCHEMA)


def test_error_text_never_contains_the_key(adaption):
    adaption(Resp(401, {"error": "bad key pt_live_test_not_real"}))
    with pytest.raises(ai.AIError) as e:
        ai.chat("s", "u", SCHEMA)
    assert "pt_live" not in str(e.value)
