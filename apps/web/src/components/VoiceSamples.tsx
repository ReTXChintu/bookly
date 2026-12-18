import { VOICES, type TtsModel } from "@/lib/audio";

/** What each voice is like, as heard in its sample. */
const NOTES: Record<TtsModel, string> = {
  heart: "Warm and clear. The default. About half an hour to narrate a book.",
  emma: "Calmer, with a British accent. Just as fast as Heart.",
  original: "Acts out the dialogue more, but a whole book takes several hours.",
  turbo: "Sometimes misreads a word. A whole book takes several hours.",
};

/**
 * Each voice reading the same opening lines of Pride and Prejudice, about 15 seconds,
 * narrated exactly as a book would be (made with services/tts/voice_sample.py).
 */
export function VoiceSamples() {
  return (
    <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
      {VOICES.map((voice) => {
        const [name, kind] = voice.label.split(" (");
        return (
          <li key={voice.id} className="flex flex-col gap-2 rounded-[14px] border border-border bg-background px-3.5 py-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">
                {name}
                {kind ? <span className="font-normal text-muted"> · {kind.replace(/\)$/, "")}</span> : null}
              </span>
              <span className="text-[13px] leading-snug text-muted">{NOTES[voice.id]}</span>
            </div>
            <audio controls preload="none" src={`/voices/${voice.id}.m4a`} aria-label={`Sample of ${name}`} className="h-10 w-full" />
          </li>
        );
      })}
    </ul>
  );
}
