"""Write a short sample of one voice, narrated the way a book is, for the Narration page.

    python voice_sample.py heart heart.m4a

Run it in the voice's own environment (.venv-kokoro for heart and emma, .venv for Chatterbox).
The passage is from Pride and Prejudice, which is in the public domain.
"""
import subprocess
import sys
from pathlib import Path

import job
import narrate

PASSAGE = [
    "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",
    "\u201cMy dear Mr. Bennet,\u201d said his lady to him one day, \u201chave you heard that Netherfield Park is let at last?\u201d",
    "Mr. Bennet replied that he had not.",
]


def main():
    kind, out = sys.argv[1], Path(sys.argv[2])
    if kind not in narrate.MODELS:
        sys.exit(f"unknown voice {kind}; one of {', '.join(narrate.MODELS)}")
    model = narrate.load_model(kind, narrate.pick_device("auto"))
    # The same settings a job uses when no voice file is given.
    gen_kwargs = {"exaggeration": 0.5, "cfg_weight": 0.5} if kind == "original" else {}
    wav = out.with_suffix(".wav")
    seconds, _timing = job.narrate_track(model, model.sr, PASSAGE, wav, gen_kwargs, lambda _done: None, narrate.chunk_limit(kind))
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "aac", "-b:a", "64k",
         "-ac", "1", "-movflags", "+faststart", "-f", "mp4", str(out)],
        check=True,
    )
    wav.unlink()
    print(f"{kind}: {seconds:.1f} s -> {out}")


if __name__ == "__main__":
    main()
