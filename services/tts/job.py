"""Narrate a whole EPUB into one audio file per track, resumably.

    python job.py plan  book.epub                  # show how the book would be split
    python job.py run   book.epub jobs/<id>        # generate; safe to re-run after a crash

Progress is written to <job dir>/manifest.json after every track, so whatever
watches the job only has to read that file.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")

import narrate  # noqa: E402  (shares the EPUB reader, text clean-up and chunking)

# One track is at most about 15 minutes of audio, so a crash loses little work
# and each file stays small enough to stream or download quickly.
TRACK_CHARS = 12_000
# Memory held by the Metal backend grows for as long as one process keeps narrating: on the Mac mini
# a process failed with "MPS backend out of memory" after four or five full tracks, every time. So a
# process narrates two tracks and exits with RESTART_CODE; run_job.sh starts the next one, which
# loads the model afresh.
TRACKS_PER_PROCESS = 2
RESTART_CODE = 75
HEADING_WORDS = re.compile(
    r"^(chapter|part|book|prologue|epilogue|introduction|preface|foreword|afterword|interlude|"
    r"acknowledge?ments|about the author|one|two|three|four|five|six|seven|eight|nine|ten)\b",
    re.I,
)
# Sections nobody wants read aloud.
SKIP_TITLES = re.compile(
    r"^(contents|table of contents|copyright|credits|cover|about the publisher|also by|books by|"
    r"international acclaim|praise for|document outline|title page|dedication)\b",
    re.I,
)


def is_heading(text, tagged):
    if len(text) > 60 or re.search(r"[.!?…,;:]$", text):
        return False
    if tagged or HEADING_WORDS.match(text) or SKIP_TITLES.match(text):
        return True
    letters = [c for c in text if c.isalpha()]
    return len(letters) >= 3 and all(c.isupper() for c in letters)


def spoken_title(text):
    """ALL-CAPS headings are read letter by letter by some voices."""
    return text.title() if text.isupper() else text


def clean_heading(text):
    """Drop ornaments around a heading ("✷ PART ONE" -> "PART ONE")."""
    return re.sub(r"^[^A-Za-z0-9]+|[^A-Za-z0-9)]+$", "", text)


def split_stream(lines, loose):
    """Cut a run of (text, is_heading_tag) lines into [(title, [paragraph, ...])] at its headings.

    `loose` also accepts untagged headings (ALL CAPS lines, "Chapter 3"), which a
    PDF-converted book needs because it has no heading tags at all.
    """
    chapters, title, body, pending = [], None, [], []
    for position, (text, tagged) in enumerate(lines):
        heading = clean_heading(text)
        if heading and (is_heading(heading, tagged) if loose else tagged):
            # A PDF repeats the chapter name at the top of every page; that is not a new chapter.
            if title and heading.casefold() in (title.casefold(), title.split(" - ")[-1].casefold()):
                continue
            # Nor is a heading that interrupts a sentence: "...we all iii" / "Introduction" / "need to be...".
            following = lines[position + 1][0] if position + 1 < len(lines) else ""
            if body and narrate.cut_by_page(body[-1]) and following[:1].islower():
                continue
            if body:
                chapters.append((title, body))
                title, body, pending = None, [], []
            pending.append(heading)
            # In a run of headings (a contents page) only the last belongs to what follows,
            # plus the "Part Two" just before it.
            two_level = len(pending) > 1 and re.match(r"^(part|book)\b", pending[-2], re.I)
            title = f"{pending[-2]} - {pending[-1]}" if two_level else pending[-1]
        else:
            body.append(text)
            pending = []
    if body:
        chapters.append((title, body))
    return chapters


# "CHAPTER 3" or "Chapter Three" inside the running text of a scanned book.
NUMBER_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty"
# Case matters for the word "Chapter" (so "the next chapter" in a sentence is not a cut), not for the number.
CHAPTER_MARK = re.compile(rf"\b(?:CHAPTER|Chapter)\s+(\d{{1,3}}\b|[IVXLC]{{1,7}}\b|(?i:{NUMBER_WORDS})\b)")
PARAGRAPH_CHARS = 700


def scanned_layout(sections):
    """Internet Archive's EPUBs made from scans: a file per printed page, each page one block of text."""
    return len(sections) > 20 and sum(1 for section in sections if len(section) <= 2) / len(sections) > 0.8


def split_pages(sections):
    """Chapters of a book laid out a page per file: the pages joined (sentences run across them),
    cut at each "CHAPTER n", and paragraphs rebuilt at sentence ends. What comes before the first
    chapter (praise, copyright, contents) is left out; so are contents entries, which are tiny."""
    text = re.sub(r"\s+", " ", " ".join(t for section in sections for t, _ in section)).strip()
    marks = list(CHAPTER_MARK.finditer(text))
    pieces = []
    for i, mark in enumerate(marks):
        body = text[mark.end():marks[i + 1].start() if i + 1 < len(marks) else len(text)].strip()
        if len(body) >= 300:
            pieces.append((f"Chapter {mark.group(1).title() if mark.group(1).isalpha() else mark.group(1)}", body))
    if not pieces:  # no chapter marks: the whole text, cut into tracks by plan_tracks
        pieces = [(None, text)]
    chapters = []
    for title, body in pieces:
        paragraphs, current = [], ""
        for sentence in narrate.split_sentences(body):
            if current and len(current) + len(sentence) > PARAGRAPH_CHARS:
                paragraphs.append(current)
                current = ""
            current = f"{current} {sentence}".strip()
        if current:
            paragraphs.append(current)
        chapters.append((title, paragraphs))
    return chapters


def split_chapters(sections):
    """Return [(title, [paragraph, ...])] with front and back matter dropped."""
    sizes = [sum(len(t) for t, _ in section) for section in sections]
    # A few enormous files means a PDF conversion: the files are arbitrary cuts, not chapters.
    flat = len(sections) <= 5 and sum(sizes) / len(sections) > 40_000

    chapters = []
    if scanned_layout(sections):
        chapters = split_pages(sections)
    elif flat:
        lines = [
            (t, h) for section in sections for t, h in section
            # A contents page repeats chapter openings and trails off with "…".
            if not t.endswith("…") and not narrate.PAGE_NUMBER.match(t)
        ]
        chapters = split_stream(lines, loose=True)
    else:
        for number, section in enumerate(sections, 1):
            lines = list(section)
            first = clean_heading(lines[0][0])
            if narrate.PAGE_NUMBER.match(first):  # a bare "7" or "VII" opening a chapter
                lines[0] = (f"Chapter {first}", True)
            elif is_heading(first, lines[0][1]):
                lines[0] = (first, True)
            for title, body in split_stream(lines, loose=False):
                chapters.append((title or f"Part {number}", body))

    headers = narrate.find_headers([t for section in sections for t, _ in section])  # the whole book's
    kept = []
    for title, body in chapters:
        if title and SKIP_TITLES.match(title):
            continue
        body = narrate.tidy(body, headers)
        if not body:
            continue
        if sum(len(p) for p in body) < 200 and kept:  # a stray caption or dedication: keep it with what came before
            kept[-1][1].extend(body)
            continue
        kept.append((title, body))
    return kept


def plan_tracks(meta, sections):
    """Return [{title, paragraphs}] ready to narrate."""
    tracks = []
    for title, body in split_chapters(sections):
        name = spoken_title(title) if title else "Opening"
        total = sum(len(p) for p in body)
        count = max(1, -(-total // TRACK_CHARS))
        target = total / count  # equal parts, so the last one is not a stub
        parts, current, size = [], [], 0
        for paragraph in body:
            if current and len(parts) < count - 1 and size + len(paragraph) / 2 > target:
                parts.append(current)
                current, size = [], 0
            current.append(paragraph)
            size += len(paragraph)
        parts.append(current)
        for i, paragraphs in enumerate(parts, 1):
            label = name if len(parts) == 1 else f"{name} ({i}/{len(parts)})"
            named = i == 1 and bool(title)
            spoken = [f"{name}."] + paragraphs if named else paragraphs
            # "headings": how many of the first paragraphs are announcements, not the book's text.
            tracks.append({"title": label, "paragraphs": spoken, "headings": 1 if named else 0})
    if tracks and meta.get("title"):
        by = f", by {meta['author']}" if meta.get("author") else ""
        tracks[0]["paragraphs"].insert(0, f"{meta['title']}{by}.")
        tracks[0]["headings"] += 1
    return tracks


def write_manifest(job_dir, manifest):
    manifest["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    tmp = job_dir / "manifest.json.tmp"
    tmp.write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    os.replace(tmp, job_dir / "manifest.json")  # atomic, so a reader never sees half a file


def load_manifest(job_dir):
    path = job_dir / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def paragraph_timing(text, pieces, words):
    """What the read-along display needs for one paragraph.

    pieces: [(char start, char end, seconds start, seconds end)], one per generated piece of audio.
    words:  [[char start, char end, seconds start, seconds end]], empty for a model that gives none.
    Returns {"text", "sentences": [[char start, char end, seconds start, seconds end]], "words"}.
    """
    def moment(char):  # no word times: share a piece's time out along its text
        for a, b, t0, t1 in pieces:
            if a <= char <= b:
                return t0 + (t1 - t0) * (char - a) / max(1, b - a)
        return pieces[-1][3] if pieces else 0.0

    sentences = []
    for a, b in narrate.sentence_spans(text):
        inside = [w for w in words if a <= w[0] < b]
        t0, t1 = (inside[0][2], inside[-1][3]) if inside else (moment(a), moment(b))
        sentences.append([a, b, round(t0, 2), round(t1, 2)])
    return {"text": text, "sentences": sentences, "words": words}


def narrate_track(model, sr, paragraphs, wav_path, gen_kwargs, on_progress, chunk_chars=narrate.CHUNK_CHARS):
    """Write the track's audio to `wav_path`. Returns (seconds, [paragraph_timing, ...])."""
    import soundfile as sf
    import torch

    seconds, done_chars, generated, timing = 0.0, 0, 0, []
    with sf.SoundFile(str(wav_path), "w", samplerate=sr, channels=1, subtype="PCM_16") as out:
        for paragraph in paragraphs:
            pieces, words, position = [], [], 0
            for text, ends_paragraph in narrate.make_chunks([paragraph], chunk_chars):
                at = paragraph.find(text, position)
                at = position if at < 0 else at
                with torch.inference_mode():
                    if hasattr(model, "speak"):
                        wav, spoken = model.speak(text)
                    else:
                        wav, spoken = model.generate(text, **gen_kwargs), []
                samples = wav.squeeze().detach().cpu().numpy()
                length = len(samples) / sr
                words += [[at + a, at + b, round(seconds + t0, 2), round(seconds + t1, 2)] for a, b, t0, t1 in spoken]
                pieces.append((at, at + len(text), seconds, seconds + length))
                gap = narrate.PARAGRAPH_GAP_S if ends_paragraph else narrate.SENTENCE_GAP_S
                out.write(samples)
                out.write([0.0] * int(sr * gap))
                seconds += length + gap
                position = at + len(text)
                done_chars += len(text)
                on_progress(done_chars)
                generated += 1
                if generated % 20 == 0 and torch.backends.mps.is_available():
                    torch.mps.empty_cache()  # MPS memory otherwise creeps up over a long run
            timing.append(paragraph_timing(paragraph, pieces, words))
    return seconds, timing


def run(epub, job_dir, model_kind, voice, exaggeration, cfg):
    job_dir.mkdir(parents=True, exist_ok=True)
    meta, sections = narrate.read_sections(epub)
    tracks = plan_tracks(meta, sections)
    if not tracks:
        sys.exit("no readable text found in this EPUB")

    previous = load_manifest(job_dir) or {}
    same_voice = previous.get("model") == model_kind  # never mix two voices in one book
    done_before = {t["index"]: t for t in previous.get("tracks", []) if t.get("status") == "done" and same_voice}
    manifest = {
        "book": meta,
        "model": model_kind,
        "state": "running",
        "pid": os.getpid(),
        "started_at": previous.get("started_at") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "error": None,
        "tracks": [],
    }
    for index, track in enumerate(tracks, 1):
        chars = sum(len(p) for p in track["paragraphs"])
        entry = {"index": index, "title": track["title"], "chars": chars, "done_chars": 0,
                 "file": f"track-{index:03d}.m4a", "text": f"track-{index:03d}.json",
                 "seconds": None, "status": "pending"}
        old = done_before.get(index)
        # Reuse a finished track only if the plan for it is unchanged and its files are still there.
        if (old and old.get("chars") == chars and (job_dir / entry["file"]).exists()
                and (job_dir / entry["text"]).exists()):
            entry.update(status="done", seconds=old["seconds"], done_chars=chars)
        manifest["tracks"].append(entry)
    write_manifest(job_dir, manifest)

    restart = False
    try:
        device = narrate.pick_device("auto")
        model = narrate.load_model(model_kind, device)
        gen_kwargs = {}
        if voice and model_kind not in narrate.KOKORO_VOICES:
            gen_kwargs["audio_prompt_path"] = str(voice)
        if model_kind == "original":
            gen_kwargs.update(exaggeration=exaggeration, cfg_weight=cfg)

        narrated = 0
        for entry, track in zip(manifest["tracks"], tracks):
            if entry["status"] == "done":
                continue
            if narrated >= TRACKS_PER_PROCESS:
                restart = True
                break
            narrated += 1
            entry["status"] = "running"
            write_manifest(job_dir, manifest)
            wav_path = job_dir / f"track-{entry['index']:03d}.wav"
            last_write = [time.time()]

            def on_progress(done_chars, entry=entry):
                entry["done_chars"] = done_chars
                if time.time() - last_write[0] > 20:
                    write_manifest(job_dir, manifest)
                    last_write[0] = time.time()

            seconds, timing = narrate_track(model, model.sr, track["paragraphs"], wav_path, gen_kwargs,
                                            on_progress, narrate.chunk_limit(model_kind))
            for number, paragraph in enumerate(timing):
                paragraph["heading"] = number < track["headings"]
            # The text of the track with the moment each sentence and word is spoken: the app
            # shows it while the audio plays and highlights what is being read.
            text_tmp = job_dir / f"{entry['text']}.part"
            text_tmp.write_text(
                json.dumps({"version": 1, "title": track["title"], "seconds": round(seconds, 2), "paragraphs": timing},
                           ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            os.replace(text_tmp, job_dir / entry["text"])
            partial = job_dir / f"{entry['file']}.part"
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-c:a", "aac", "-b:a", "64k",
                 "-ac", "1", "-movflags", "+faststart", "-f", "mp4", str(partial)],
                check=True,
            )
            os.replace(partial, job_dir / entry["file"])
            wav_path.unlink()
            entry.update(status="done", seconds=round(seconds, 1), done_chars=entry["chars"])
            write_manifest(job_dir, manifest)
            print(f"[{entry['index']}/{len(tracks)}] {entry['title']}: {seconds / 60:.1f} min", flush=True)

        if not restart:
            manifest["state"] = "done"
        write_manifest(job_dir, manifest)
    except BaseException as error:  # includes Ctrl-C and kill, so the manifest never claims "running" forever
        manifest["state"] = "failed"
        manifest["error"] = f"{type(error).__name__}: {error}"[:500]
        for entry in manifest["tracks"]:
            if entry["status"] == "running":
                entry["status"] = "pending"
        write_manifest(job_dir, manifest)
        raise
    if restart:
        sys.exit(RESTART_CODE)  # run_job.sh starts a fresh process, which picks up at the next track


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    plan = sub.add_parser("plan")
    plan.add_argument("epub", type=Path)
    plan.add_argument("--json", action="store_true")
    runner = sub.add_parser("run")
    runner.add_argument("epub", type=Path)
    runner.add_argument("job_dir", type=Path)
    runner.add_argument("--model", choices=narrate.MODELS, default="heart")
    runner.add_argument("--voice", type=Path)
    runner.add_argument("--exaggeration", type=float, default=0.5)
    runner.add_argument("--cfg", type=float, default=0.5)
    args = ap.parse_args()

    if args.command == "plan":
        meta, sections = narrate.read_sections(args.epub)
        tracks = plan_tracks(meta, sections)
        summary = [{"index": i, "title": t["title"], "chars": sum(len(p) for p in t["paragraphs"])} for i, t in enumerate(tracks, 1)]
        if args.json:
            print(json.dumps({"book": meta, "tracks": summary}))
            return
        print(f"{meta.get('title') or '(no title)'} by {meta.get('author') or '(no author)'}")
        for t in summary:
            print(f"{t['index']:3d}  {t['chars']:6d} chars  {t['title']}")
        print(f"\n{len(summary)} tracks, {sum(t['chars'] for t in summary):,} characters")
        return

    run(args.epub, args.job_dir, args.model, args.voice, args.exaggeration, args.cfg)


if __name__ == "__main__":
    main()
