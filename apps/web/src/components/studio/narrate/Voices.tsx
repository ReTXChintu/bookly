"use client";

import { STUDIO_VOICES, fmtMin, fmtSec, voiceMinutes, type VoiceId } from "@/lib/studio-shared";
import { SIcon } from "../Icons";
import { playInfo, usePlayer } from "../usePlayer";

// Fixed bar heights for each voice's little waveform, so it looks the same every time.
const WAVES = STUDIO_VOICES.map((_, vi) => Array.from({ length: 28 }, (_, k) => Math.round(24 + 76 * Math.abs(Math.sin((k + 1) * (0.62 + vi * 0.21)) * Math.cos(k * 0.29 + vi * 1.3)))));

/** Step 2: the four voices as cards, each with its sample to play and an estimate of how long the book takes. */
export function VoicePicker({ voice, onVoice, chars }: { voice: VoiceId; onVoice: (v: VoiceId) => void; chars?: number }) {
  const player = usePlayer();
  return (
    <div className="sx-vgrid" role="radiogroup" aria-label="Voice">
      {STUDIO_VOICES.map((v, vi) => {
        const key = `voice:${v.id}`;
        const info = playInfo(player, key, v.seconds);
        const lit = (info.pct / 100) * 28;
        const minutes = voiceMinutes(v.id, chars ?? 0);
        const est = chars ? `about ${fmtMin(minutes)} for this book` : v.cps > 50 ? "about 30 min for a novel" : "several hours for a novel";
        const selected = voice === v.id;
        return (
          <div key={v.id} className={`sx-vt ${selected ? "sx-on" : ""} ${info.isPlaying ? "sx-playing" : ""}`} style={{ ["--i" as string]: vi }}>
            <button type="button" id={`voice-${v.id}`} className="sx-vt-main" role="radio" aria-checked={selected} onClick={() => onVoice(v.id)}>
              <span className="sx-vt-name">
                {v.name}
                {v.isDefault ? (
                  <span className="sx-pill sx-b-gold" style={{ fontFamily: "var(--font-manrope)" }}>
                    Default
                  </span>
                ) : null}
              </span>
              <span className="sx-vt-who">{v.who}</span>
              <span className={`sx-vt-est ${v.cps > 50 ? "sx-fast" : ""}`}>
                <SIcon name="clock" strokeWidth={2} />
                {est}
              </span>
            </button>
            <div className="sx-vt-play">
              <button type="button" className="sx-miniplay" aria-label={`${info.isPlaying ? "Pause" : "Play"} ${v.name} sample`} onClick={() => player.toggle(key, `/voices/${v.id}.m4a`)}>
                {info.isPlaying ? <span className="sx-ringer" aria-hidden="true" /> : null}
                <SIcon name={info.isPlaying ? "pause" : "play"} />
              </button>
              <div className={`sx-wave ${info.isPlaying ? "sx-waving" : ""}`} aria-hidden="true">
                {WAVES[vi].map((h, k) => (
                  <span key={k} className={`sx-wb ${k < lit ? "sx-lit" : ""}`} style={{ height: `${h}%`, animationDelay: `${-((k * 97) % 700)}ms` }} />
                ))}
              </div>
              <span className="sx-tnum">{info.isPlaying || info.t > 0 ? fmtSec(info.t) : fmtSec(info.d)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
