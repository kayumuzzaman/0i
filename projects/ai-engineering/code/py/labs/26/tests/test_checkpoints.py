"""Lab 26 Checkpoint Tests (Python).

Mirrors code/ts/labs/26/tests/checkpoints.test.ts name for name and assertion for assertion.
"""

from __future__ import annotations

from bookrun.target import load

lab_mod = load("voice_pipeline")


def test_checkpoint_1_buffers_audio_and_detects_speech_start() -> None:
    pipeline = lab_mod.RealtimeVoicePipeline(vadThreshold=0.05, sampleRate=24000)

    # Silence frame (low energy)
    silence_frame = [0.01, -0.01, 0.005, -0.005, 0.01]
    res1 = pipeline.processIncomingAudio(silence_frame)
    assert res1["isSpeech"] is False
    assert pipeline.isSpeechActive is False
    assert res1["bufferLength"] == 5

    # Speech frame (energy exceeding 0.05)
    speech_frame = [0.25, -0.2, 0.3, -0.25, 0.18]
    res2 = pipeline.processIncomingAudio(speech_frame)
    assert res2["isSpeech"] is True
    assert pipeline.isSpeechActive is True
    assert res2["bufferLength"] == 10
    assert len(pipeline.audioBuffer) == 10


def test_checkpoint_2_executes_turn_pipeline_and_tracks_latency() -> None:
    pipeline = lab_mod.RealtimeVoicePipeline(vadThreshold=0.05, sampleRate=24000)
    pipeline.processIncomingAudio([0.2, -0.2, 0.25, -0.25])

    turn = pipeline.executeTurn("What is my account balance?")
    assert turn["transcription"] == "What is my account balance?"
    assert len(turn["responseChunks"]) > 0
    assert turn["responseText"] == "".join(turn["responseChunks"])
    assert turn["synthesizedSamples"] == 32000
    assert turn["audioDurationSec"] == 1.33
    assert turn["latencyMs"] == 240
    # The real-time factor is the synthesis time over the audio it made, not the turn latency.
    assert turn["synthesisMs"] == 133
    assert turn["rtf"] == 0.1
    assert len(pipeline.audioBuffer) == 0


def test_checkpoint_3_interruption_handling_aborts_playback() -> None:
    pipeline = lab_mod.RealtimeVoicePipeline(vadThreshold=0.05, sampleRate=24000)

    pipeline.startAssistantStreaming()
    assert pipeline.isAssistantSpeaking is True

    # Background noise (below threshold) should NOT interrupt
    quiet_noise = [0.01, 0.02, -0.01, 0.0]
    quiet_res = pipeline.handleIncomingFrameWithInterruption(quiet_noise)
    assert quiet_res["interrupted"] is False
    assert quiet_res["cancelPlayback"] is False
    assert pipeline.isAssistantSpeaking is True

    # User speaks (above threshold) during assistant playback -> triggers interruption
    user_barge_in = [0.35, -0.4, 0.3, -0.25]
    barge_in_res = pipeline.handleIncomingFrameWithInterruption(user_barge_in)
    assert barge_in_res["interrupted"] is True
    assert barge_in_res["cancelPlayback"] is True
    assert pipeline.isAssistantSpeaking is False
    assert pipeline.playbackCancelled is True
    assert pipeline.wasInterrupted is True
