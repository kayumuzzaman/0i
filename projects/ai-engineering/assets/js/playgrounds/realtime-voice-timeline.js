/**
 * Chapter 26 Playground: Realtime Voice Turn Timeline Simulator
 *
 * Simulates one turn of a turn-based voice pipeline as a waterfall:
 * VAD speech detection -> STT transcription -> streaming LLM tokens -> TTS audio generation.
 * Demonstrates latency metrics (TTFT, TTFA, Turn Latency, RTF) and interruption barge-in handling.
 * Conforms to WCAG 2.2 AA accessibility guidelines.
 */
(function () {
  "use strict";

  const root = document.getElementById("realtime-voice-timeline");
  if (!root) return;

  const btnSimulateTurn = root.querySelector("#btn-simulate-turn");
  const btnSimulateInterruption = root.querySelector("#btn-simulate-interruption");
  const btnReset = root.querySelector("#btn-reset-voice");
  const selectProfile = root.querySelector("#select-voice-profile");
  const statusPanel = root.querySelector("#voice-pipeline-status");
  const waterfallContainer = root.querySelector("#voice-timeline-waterfall");

  if (!btnSimulateTurn || !statusPanel || !waterfallContainer) return;

  const PROFILES = {
    cascade: {
      name: "Cascaded Cloud Pipeline (WebRTC + Whisper + LLM + ElevenLabs)",
      vadMs: 60,
      sttMs: 220,
      ttftMs: 280,
      ttfaMs: 160,
      audioDurationMs: 1330,
      turnLatencyMs: 720,
      synthesisMs: 266,
    },
    turntaking: {
      name: "Turn-Taking S2S (OpenAI Realtime / Gemini Live)",
      vadMs: 30,
      sttMs: 40,
      ttftMs: 100,
      ttfaMs: 70,
      audioDurationMs: 1330,
      turnLatencyMs: 240,
      synthesisMs: 133,
    },
    local: {
      name: "On-Device Local Stack (Silero VAD + Whisper.cpp + Llama 3 + Kokoro)",
      vadMs: 20,
      sttMs: 150,
      ttftMs: 210,
      ttfaMs: 120,
      audioDurationMs: 1330,
      turnLatencyMs: 500,
      synthesisMs: 532,
    },
  };

  // Real-time factor: the time to synthesise the audio over the length of that audio.
  for (const profile of Object.values(PROFILES)) {
    profile.rtf = (profile.synthesisMs / profile.audioDurationMs).toFixed(2);
  }

  function renderInitialState() {
    statusPanel.innerHTML =
      '<div class="status-ready"><span class="status-indicator"></span> Voice Pipeline Ready (Sample Rate: 24,000Hz, 1 channel). Click "Simulate Voice Turn" to run stream.</div>';
    waterfallContainer.innerHTML =
      '<p class="timeline-empty-msg">No active audio session. Press "Simulate Voice Turn" or "Simulate Barge-in Interruption" to inspect pipeline latency waterfall.</p>';
  }

  function renderTurnSimulation() {
    const profileKey = selectProfile ? selectProfile.value : "turntaking";
    const profile = PROFILES[profileKey] || PROFILES.turntaking;

    statusPanel.innerHTML = `
      <div class="voice-status-card">
        <strong>Voice Turn Completed</strong>
        <ul>
          <li><strong>Architecture:</strong> ${profile.name}</li>
          <li><strong>User Input:</strong> "What is my account balance?" (1.8s audio)</li>
          <li><strong>VAD Detection:</strong> User speech detected (RMS: 0.18 &gt; threshold: 0.05) in ${profile.vadMs}ms</li>
          <li><strong>Assistant Output:</strong> "Your current balance is $4,250.00."</li>
          <li><strong>Synthesized Audio:</strong> 32,000 PCM16 samples (duration: ${(profile.audioDurationMs / 1000).toFixed(2)}s)</li>
          <li><strong>Turn Latency:</strong> ${profile.turnLatencyMs}ms (Real-Time Factor: ${profile.rtf})</li>
        </ul>
      </div>
    `;

    waterfallContainer.innerHTML = `
      <div class="waterfall-chart" role="region" aria-label="Audio pipeline latency waterfall chart">
        <div class="waterfall-row">
          <span class="row-label">1. VAD Detection</span>
          <div class="bar-track">
            <div class="bar bar-vad" style="width: 8%; margin-left: 0%;" title="VAD: ${profile.vadMs}ms">
              ${profile.vadMs}ms
            </div>
          </div>
        </div>
        <div class="waterfall-row">
          <span class="row-label">2. STT Transcription</span>
          <div class="bar-track">
            <div class="bar bar-stt" style="width: 18%; margin-left: 8%;" title="STT: ${profile.sttMs}ms">
              ${profile.sttMs}ms
            </div>
          </div>
        </div>
        <div class="waterfall-row">
          <span class="row-label">3. LLM First Token (TTFT)</span>
          <div class="bar-track">
            <div class="bar bar-llm" style="width: 22%; margin-left: 26%;" title="TTFT: ${profile.ttftMs}ms">
              ${profile.ttftMs}ms
            </div>
          </div>
        </div>
        <div class="waterfall-row">
          <span class="row-label">4. TTS Synthesis (TTFA)</span>
          <div class="bar-track">
            <div class="bar bar-tts" style="width: 16%; margin-left: 48%;" title="TTS First Audio: ${profile.ttfaMs}ms">
              ${profile.ttfaMs}ms
            </div>
          </div>
        </div>
        <div class="waterfall-row">
          <span class="row-label">5. Audio Playback Stream</span>
          <div class="bar-track">
            <div class="bar bar-playback" style="width: 36%; margin-left: 64%;" title="Playback: ${profile.audioDurationMs}ms">
              ${profile.audioDurationMs}ms
            </div>
          </div>
        </div>
        <div class="waterfall-summary">
          <span><strong>Total Turn Latency:</strong> ${profile.turnLatencyMs}ms</span>
          <span><strong>RTF:</strong> ${profile.rtf} (${profile.synthesisMs}ms to make ${profile.audioDurationMs}ms of audio; &lt; 1.0 = faster than realtime)</span>
        </div>
      </div>
    `;
  }

  function renderInterruptionSimulation() {
    statusPanel.innerHTML = `
      <div class="voice-status-card alert-interrupted">
        <strong>BARGE-IN INTERRUPTION DETECTED</strong>
        <ul>
          <li><strong>Trigger:</strong> User spoke during assistant audio playback (t = 420ms).</li>
          <li><strong>Energy:</strong> User frame RMS energy = 0.22 &gt; 0.05 threshold.</li>
          <li><strong>Action:</strong> Dispatched immediate <code>AbortController.abort()</code> signal.</li>
          <li><strong>Playback:</strong> Audio queue flushed, assistant playback cancelled after 420ms of 1,330ms synthesized.</li>
          <li><strong>State:</strong> Speech state reset to <em>Listening</em>; new user turn buffered.</li>
        </ul>
      </div>
    `;

    waterfallContainer.innerHTML = `
      <div class="waterfall-chart" role="region" aria-label="Barge-in interruption timeline chart">
        <div class="waterfall-row">
          <span class="row-label">Assistant Playback</span>
          <div class="bar-track">
            <div class="bar bar-playback-partial" style="width: 35%;" title="Playback running until t=420ms">
              Streaming (420ms)
            </div>
            <div class="bar bar-cancelled" style="width: 65%;" title="Playback cancelled upon barge-in">
              CANCELLED (910ms truncated)
            </div>
          </div>
        </div>
        <div class="waterfall-row">
          <span class="row-label">User Barge-In Frame</span>
          <div class="bar-track">
            <div class="bar bar-interrupt-signal" style="width: 25%; margin-left: 35%;" title="User speech detected">
              User Speech Detected (RMS 0.22)
            </div>
          </div>
        </div>
        <div class="waterfall-summary alert-summary">
          <span><strong>Status:</strong> Immediate Playback Cancellation &amp; Buffer Reset</span>
          <span><strong>Latency to silence:</strong> &lt; 25ms</span>
        </div>
      </div>
    `;
  }

  btnSimulateTurn.addEventListener("click", renderTurnSimulation);
  btnSimulateInterruption.addEventListener("click", renderInterruptionSimulation);
  btnReset.addEventListener("click", renderInitialState);

  renderInitialState();
})();
