"""Project F Acceptance: voice assistant over typed provider seams."""

from __future__ import annotations

import time

import pytest

from bookrun.target import load

service_mod = load("service")


@pytest.mark.anyio
async def test_recorded_audio_turn_through_genuine_provider_seams() -> None:
    providers = service_mod.create_fixture_providers()
    service = service_mod.VoiceAssistantService(
        stt=providers.stt, llm=providers.llm, tts=providers.tts
    )
    first, second = providers.fixtures

    result = await service.process_pipeline_turn(first.clip)
    assert result.transcript == first.transcript
    assert result.reply_text == first.reply
    assert result.audio_duration_seconds > 0
    assert result.synthesized_samples == round(first.tts_duration_seconds * first.clip.sample_rate_hz)
    assert result.mode == "recorded-fixture"
    assert (providers.stt_calls, providers.llm_calls, providers.tts_calls) == (1, 1, 1)

    other = await service.process_pipeline_turn(second.clip)
    assert other.transcript != result.transcript
    assert other.reply_text == second.reply
    assert providers.stt_calls == 2


@pytest.mark.anyio
async def test_fails_closed_without_providers() -> None:
    service = service_mod.VoiceAssistantService()
    with pytest.raises(RuntimeError, match="No STT/LLM/TTS provider configured"):
        await service.process_pipeline_turn(service_mod.AudioClip("c", 16_000, [0.1]))


@pytest.mark.anyio
async def test_mutation_unrecorded_audio_has_no_canned_transcript() -> None:
    providers = service_mod.create_fixture_providers()
    service = service_mod.VoiceAssistantService(
        stt=providers.stt, llm=providers.llm, tts=providers.tts
    )
    with pytest.raises(ValueError, match="no recorded transcript"):
        await service.process_pipeline_turn(service_mod.AudioClip("unknown", 16_000, [9.0, 9.0]))
    assert providers.llm_calls == 0
    assert providers.tts_calls == 0


def test_realtime_interruption_cancels_playback() -> None:
    service = service_mod.VoiceAssistantService()
    service.start_playback()
    assert service.playback_active is True
    assert service.state == "speaking"

    barge_in = service.handle_realtime_event({"type": "user_speech_start"})
    assert barge_in.playback_active is False
    assert barge_in.state == "listening"

    service.start_playback()
    interrupt = service.handle_realtime_event({"type": "interrupt"})
    assert interrupt.playback_active is False
    assert interrupt.state == "interrupted"


def test_voice_tools_with_spoken_summaries() -> None:
    service = service_mod.VoiceAssistantService()
    order = service.execute_voice_tool("check_order_status", {"orderId": "ORD-9821"})
    assert "ORD-9821" in order.result
    assert "shipped" in order.result
    assert "ORD-9821" in order.spoken_summary

    booking = service.execute_voice_tool(
        "book_appointment", {"customer": "Amara", "date": "2026-11-25", "time": "14:00"}
    )
    assert "2026-11-25" in booking.result
    assert "Amara" in booking.spoken_summary


def test_signed_short_lived_tokens() -> None:
    service = service_mod.VoiceAssistantService(secret="server-secret-a")
    now = int(time.time())
    ttl = 60
    session = service.mint_ephemeral_token("browser_client_42", ttl)

    assert session.kind == "signed_ephemeral"
    assert len(session.token.split(".")) == 2
    assert now + ttl - 2 <= session.expires_at <= now + ttl + 2

    valid = service.validate_ephemeral_token(session.token, now)
    assert valid.valid is True
    assert valid.client_id == "browser_client_42"
    assert valid.scope == "realtime"

    expired = service.validate_ephemeral_token(session.token, now + ttl + 5)
    assert expired.valid is False
    assert "expired" in str(expired.error).lower()

    body, signature = session.token.split(".")
    assert service.validate_ephemeral_token(f"{body}.bad{signature[4:]}", now).valid is False
    assert service.validate_ephemeral_token(f"{body}x.{signature}", now).valid is False
    assert service.validate_ephemeral_token("not-a-token", now).valid is False

    other = service_mod.VoiceAssistantService(secret="server-secret-b")
    assert "signature" in str(other.validate_ephemeral_token(session.token, now).error).lower()
