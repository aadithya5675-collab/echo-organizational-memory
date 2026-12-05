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
    ai._COOLDOWN.clear()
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


def test_request_body_opts_out_of_storage(adaption):
    calls = adaption(Resp(200, completion()))
    ai.chat("s", "u", SCHEMA)
    assert calls[0]["body"]["store"] is False  # documented optional boolean on /chat/completions


@pytest.mark.parametrize("finish", ["content_filter", "tool_calls", None])
def test_non_stop_finish_reasons_are_rejected(adaption, finish):
    adaption(Resp(200, completion(finish=finish)))
    with pytest.raises(ai.AIError, match="bad_finish"):
        ai.chat("s", "u", SCHEMA)


def test_schema_mismatch_is_rejected_even_after_json_object_fallback(adaption):
    schema = {"type": "object", "required": ["n", "k"], "properties": {
        "n": {"type": "number"}, "k": {"type": "string", "enum": ["a", "b"]}, "l": {"type": "array", "items": {"type": "string"}}}}
    for bad in ('{"n": 1}', '{"n": "1", "k": "a"}', '{"n": 1, "k": "z"}', '{"n": 1, "k": "a", "l": [3]}', '[1]', '{"n": true, "k": "a"}'):
        ai._COOLDOWN.clear()
        adaption(Resp(200, completion(finish="length")), Resp(200, completion(content=bad)))
        with pytest.raises(ai.AIError, match="schema"):
            ai.chat("s", "u", schema)
    adaption(Resp(200, completion(content='{"n": 1.5, "k": "b", "l": ["x"]}')))
    assert ai.chat("s", "u2", schema)[0]["k"] == "b"


def clock(monkeypatch, _=0):
    t = [0.0]
    monkeypatch.setattr(ai, "_now", lambda: t[0])
    return t


def test_total_deadline_stops_retries(adaption, monkeypatch):
    t = clock(monkeypatch, 0)
    monkeypatch.setattr(ai, "DEADLINE_S", 10.0)
    adaption()
    seen = []

    def slow_post(url, json=None, headers=None, timeout=None):
        seen.append(timeout)
        t[0] += 9
        return Resp(503, {})
    monkeypatch.setattr(ai.httpx, "post", slow_post)
    with pytest.raises(ai.AIError, match="timed out"):
        ai.chat("s", "u", SCHEMA)
    assert len(seen) == 1  # remaining 1s < minimum: no second attempt


def test_each_attempt_gets_the_remaining_budget_as_timeout(adaption, monkeypatch):
    t = clock(monkeypatch, 0)
    monkeypatch.setattr(ai, "DEADLINE_S", 30.0)
    seen = []

    def post(url, json=None, headers=None, timeout=None):
        seen.append(timeout)
        t[0] += 12
        return Resp(200, completion(finish="length")) if len(seen) == 1 else Resp(200, completion())
    monkeypatch.setattr(ai.httpx, "post", post)
    ai.chat("s", "u", SCHEMA)
    assert seen == [30.0, 18.0]


def test_truncated_then_failed_still_records_tokens_and_failure(adaption):
    adaption(Resp(200, completion(finish="length")), Resp(200, completion(finish="length")))
    before = dict(ai.USAGE)
    with pytest.raises(ai.AIError):
        ai.chat("s", "u", SCHEMA)
    assert ai.USAGE["prompt_tokens"] - before["prompt_tokens"] == 240
    assert ai.USAGE["completion_tokens"] - before["completion_tokens"] == 18
    assert ai.USAGE["failed"] - before["failed"] == 1 and ai.USAGE["calls"] - before["calls"] == 1


def test_error_text_never_echoes_response_or_prompt_text(adaption):
    secret = "CONFIDENTIAL-CLAUSE-7 payroll"
    adaption(Resp(400, {"error": {"message": f"bad prompt: {secret}", "code": "invalid"}}))
    with pytest.raises(ai.AIError) as e:
        ai.chat("s", secret, SCHEMA)
    assert secret not in str(e.value) and "payroll" not in str(e.value) and "pt_live" not in str(e.value)
    adaption(Resp(200, completion(content=f"not json {secret}")))
    with pytest.raises(ai.AIError) as e:
        ai.chat("s", "other", SCHEMA)
    assert "payroll" not in str(e.value)
    assert "payroll" not in json.dumps(ai.health()) and "pt_live" not in json.dumps(ai.health())


def test_health_reports_last_real_call_and_config_separately(adaption):
    adaption(Resp(200, completion()), Resp(401, {}))
    assert ai.health()["configured"] is True
    ai.chat("s", "h1", SCHEMA)
    h = ai.health()
    assert h["last_call_ok"] is True and h["last_ok_at"] and h["last_error_kind"] is None
    with pytest.raises(ai.AIError):
        ai.chat("s", "h2", SCHEMA)
    h = ai.health()
    assert h["last_call_ok"] is False and h["last_error_kind"] == "HTTP 401" and h["last_error_at"] and h["provider"] == "adaption"


def test_health_makes_no_call(adaption):
    calls = adaption()
    ai.health(), ai.enabled(), ai.info()
    assert calls == []


def test_identical_request_after_non_transient_failure_is_not_resent(adaption):
    calls = adaption(Resp(401, {}), Resp(200, completion()))
    for _ in range(3):
        with pytest.raises(ai.AIError, match="HTTP 401"):
            ai.chat("s", "same", SCHEMA)
    assert len(calls) == 1
    assert ai.chat("s", "different", SCHEMA)[0] == {"ok": "yes"}


def test_transient_failures_are_not_put_on_cooldown(adaption):
    calls = adaption(Resp(503, {}), Resp(503, {}), Resp(200, completion()))
    with pytest.raises(ai.AIError):
        ai.chat("s", "t", SCHEMA)
    assert ai.chat("s", "t", SCHEMA)[0] == {"ok": "yes"} and len(calls) == 3


def test_provider_off_still_raises_with_a_reason(monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "off")
    with pytest.raises(ai.AIError, match="off"):
        ai.chat("s", "u", SCHEMA)
