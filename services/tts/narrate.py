"""Narrate an EPUB chapter with Chatterbox and report how fast it ran.

    python narrate.py book.epub --list
    python narrate.py book.epub --chapter 3 --max-chars 6000 --out sample
"""
import argparse
import re
import subprocess
import sys
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")

BLOCK_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "blockquote"]
# Chatterbox drifts and hallucinates on long inputs, so text goes in a few sentences at a time.
CHUNK_CHARS = 280
SENTENCE_GAP_S = 0.18
PARAGRAPH_GAP_S = 0.55


def read_sections(epub_path):
    """Return ({title, author}, [[(text, is_heading_tag), ...], ...]) in reading order."""
    import ebooklib
    from bs4 import BeautifulSoup
    from ebooklib import epub

    book = epub.read_epub(str(epub_path), options={"ignore_ncx": True})

    def meta(name):
        values = book.get_metadata("DC", name)
        return values[0][0].strip() if values and values[0][0] else ""

    sections = []
    for idref, _linear in book.spine:
        item = book.get_item_with_id(idref)
        # Internet Archive's EPUBs label their pages text/html, which ebooklib does not count as pages.
        is_page = item is not None and (item.get_type() == ebooklib.ITEM_DOCUMENT or item.media_type == "text/html")
        if not is_page:
            continue
        soup = BeautifulSoup(item.get_content(), "html.parser")
        for junk in soup(["script", "style", "sup", "nav"]):
            junk.decompose()
        paragraphs = []
        for node in soup.find_all(BLOCK_TAGS):
            if node.find(BLOCK_TAGS):  # a wrapper; its children are picked up on their own
                continue
            text = re.sub(r"\s+", " ", node.get_text(" ")).strip()
            if text:
                paragraphs.append((text, node.name in ("h1", "h2", "h3")))
        if paragraphs:
            sections.append(paragraphs)
    return {"title": meta("title"), "author": meta("creator")}, sections


def read_chapters(epub_path):
    """Return [(title, [paragraph, ...])], one entry per file inside the EPUB."""
    _meta, sections = read_sections(epub_path)
    chapters = []
    for paragraphs in sections:
        headings = [text for text, is_heading in paragraphs if is_heading]
        title = headings[0] if headings else paragraphs[0][0][:60]
        chapters.append((title, [text for text, _ in paragraphs]))
    return chapters


PAGE_NUMBER = re.compile(r"^(\d{1,4}|[ivxlcdm]{1,7})$", re.I)


# --- page furniture left behind by PDF conversions ---------------------------------
# A running header set in spaced letters: "P a u l o  C o e l h o".
SPACED_HEADER = re.compile(r"^((?:[A-Za-z] ){4,}[A-Za-z])(?= |$)")
# A page number stuck to the last line of a page: "...but his father had 17", "...we all iii",
# and after a word split across two pages: "...very diffi-14".
STRAY_PAGE_NUMBER = re.compile(r"(?<=[^\d\s])( |-)(\d{1,4}|(?=[ivxlc])(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3}))$")
ENDS_SENTENCE = re.compile(r"[.!?…:][\"”’)\]]*$")


DICTIONARY = Path("/usr/share/dict/words")  # on macOS and most Linux systems
_words = None


def is_word(text):
    """True if `text` is an English word, allowing for common endings (walked, boxes, running)."""
    global _words
    if _words is None:
        _words = set(DICTIONARY.read_text(encoding="utf-8", errors="ignore").lower().split()) if DICTIONARY.exists() else set()
    w = text.lower()
    forms = [w]
    doubled = lambda stem: stem[:-1] if len(stem) > 2 and stem[-1] == stem[-2] else stem  # napped -> nap
    if w.endswith("ies") or w.endswith("ied"):
        forms.append(w[:-3] + "y")
    if w.endswith("es"):
        forms.append(w[:-2])
    if w.endswith("s"):
        forms.append(w[:-1])
    if w.endswith("ed"):
        forms += [w[:-2], w[:-1], doubled(w[:-2])]
    if w.endswith("ing"):
        forms += [w[:-3], w[:-3] + "e", doubled(w[:-3])]
    if w.endswith("ly"):
        forms.append(w[:-2])
    if w.endswith("men"):
        forms.append(w[:-3] + "man")
    return any(len(form) > 2 and form in _words for form in forms)


def mend_hyphens(text):
    """Rejoin words that a line break split in the original print: "com-fortable" -> "comfortable".

    "half-destroyed" and "one-tenth" keep their hyphen: joined they are not words.
    Without a dictionary on this machine nothing changes.
    """
    if not DICTIONARY.exists():
        return text
    def mend(match):
        first, second = match.group(1), match.group(2)
        # Joined it is a word, or neither half is one on its own ("Ra-madan").
        if is_word(first + second) or not (is_word(first) or is_word(second)):
            return first + second
        return match.group(0)

    return re.sub(r"(?<![-\w])([A-Za-z]{2,})-([a-z]{2,})\b(?!-)", mend, text)


def find_headers(paragraphs):
    """Running headers of a book: (spaced-letter ones without their spaces, plain ones as written).

    A plain header is a short line with no closing punctuation that keeps coming back, such as
    the book's title at the top of every other page.
    """
    spaced, plain = {}, {}
    for text in paragraphs:
        match = SPACED_HEADER.match(text)
        if match:
            letters = match.group(1).replace(" ", "")
            spaced[letters] = spaced.get(letters, 0) + 1
        elif len(text) <= 50 and not ENDS_SENTENCE.search(text) and not PAGE_NUMBER.match(text):
            plain[text] = plain.get(text, 0) + 1
    return (
        sorted((h for h, n in spaced.items() if n >= 2), key=len, reverse=True),
        {h for h, n in plain.items() if n >= 3},
    )


def cut_by_page(text):
    """True for a paragraph that stops mid-sentence at a page number: "...we all iii"."""
    match = STRAY_PAGE_NUMBER.search(text)
    return bool(match) and len(text.split()) > 4 and not ENDS_SENTENCE.search(text[:match.start()])


def strip_header(text, spaced):
    """Remove a spaced-letter running header from the start of a paragraph."""
    match = SPACED_HEADER.match(text)
    if not match:
        return text, False
    letters = match.group(1).replace(" ", "")
    # "P a u l o C o e l h o I was..." : the header is followed by a one-letter word. Cut only
    # as far as a header seen elsewhere in the book.
    known = next((h for h in spaced if letters.startswith(h)), letters)
    return text[2 * len(known) - 1:].strip(), True


def tidy(paragraphs, headers=None):
    """Repair text from PDF-converted books: drop page numbers and running headers, and rejoin
    paragraphs (and words) that a page break cut in two. `headers` is find_headers() of the
    whole book; without it they are looked for in `paragraphs` alone."""
    spaced, plain = headers or find_headers(paragraphs)
    plain_folded = {h.casefold() for h in plain}

    def page_number(text):
        """(text without its trailing page number, the separator before it) or None."""
        match = STRAY_PAGE_NUMBER.search(text)
        if not match or not match.group(2) or len(text.split()) <= 4:  # not "Chapter 12"
            return None
        return text[:match.start()], match.group(1)

    # A number after an unfinished sentence is a page number in any book. After a finished one
    # ("...to change benches. 18") it is only treated as one in a book full of page breaks.
    cut = [page_number(t) for t in paragraphs]
    paged = sum(1 for c in cut if c and not ENDS_SENTENCE.search(c[0])) >= 3

    kept = []
    page_break = False  # the last kept paragraph ran into the end of a page
    split_word = False  # ...in the middle of a word
    for text in paragraphs:
        if PAGE_NUMBER.match(text) or not re.search(r"[A-Za-z0-9]", text):  # page numbers, ornaments
            continue
        text, new_page = strip_header(text, spaced)  # a header in front: this text opens a page
        if not text or text.casefold() in plain_folded:
            page_break = True
            continue
        ends_page = False
        for header in plain:
            # A header run together with the text of its page. Matched as written, so that the
            # header "The Alchemist" does not eat the opening of "The alchemist said...".
            # At the top of a page it is followed by the rest of a sentence, or by a new one.
            mid_sentence = page_break and bool(kept) and not ENDS_SENTENCE.search(kept[-1])
            if text.startswith(header + " ") and (mid_sentence or not text[len(header) + 1].islower()):
                text, new_page = text[len(header) + 1:], True
            if text.endswith(" " + header):
                text, ends_page = text[: -len(header) - 1].rstrip(), True
        number = page_number(text)
        if number and (paged or not ENDS_SENTENCE.search(number[0])):
            text, ends_page = number[0], True
        else:
            number = None
        unfinished = bool(kept) and not ENDS_SENTENCE.search(kept[-1])
        # "...wanted to know what the" / "“mysterious force” was; ..." : one sentence in two paragraphs.
        carries_on = re.match(r"[“\"‘(]?[a-z]|\. \. \.|…", text)
        # A paragraph never opens in lower case, so one that does belongs to the paragraph before
        # it, however that one ended: “Where is it?” / asked the wise man.
        if kept and (text[:1].islower() or (unfinished and (carries_on or page_break or new_page))):
            kept[-1] = kept[-1] + ("" if split_word else " ") + text
        else:
            kept.append(text)
        page_break = ends_page
        split_word = bool(number) and number[1] == "-"
    return [mend_hyphens(text) for text in kept]


def split_sentences(paragraph):
    parts = re.findall(r".+?(?:[.!?…]+[\"'”’)\]]*(?=\s|$)|$)", paragraph, flags=re.S)
    return [p.strip() for p in parts if p.strip()]


def sentence_spans(text):
    """[(start, end)] of each sentence of `text`, in characters.

    A piece that opens in lower case, or that has no words at all, stays with the one
    before it: “Am I going to find my treasure?” he asked. / the treasure . . . and about omens.
    """
    spans, position = [], 0
    for sentence in split_sentences(text):
        at = text.find(sentence, position)
        at = position if at < 0 else at
        end = at + len(sentence)
        first = re.search(r"[^\W_]", sentence)
        if spans and (first is None or first.group(0).islower()):
            spans[-1] = (spans[-1][0], end)
        else:
            spans.append((at, end))
        position = end
    return spans


def split_long(sentence, limit):
    """Break one over-long sentence at commas, then at spaces."""
    if len(sentence) <= limit:
        return [sentence]
    pieces, current = [], ""
    for part in re.split(r"(?<=[,;:—–])\s+", sentence):
        while len(part) > limit:
            cut = part.rfind(" ", 0, limit)
            cut = cut if cut > 0 else limit
            if current:
                pieces.append(current)
                current = ""
            pieces.append(part[:cut])
            part = part[cut:].strip()
        if current and len(current) + 1 + len(part) > limit:
            pieces.append(current)
            current = part
        else:
            current = f"{current} {part}".strip()
    if current:
        pieces.append(current)
    return pieces


def make_chunks(paragraphs, limit=CHUNK_CHARS):
    """Return [(text, ends_paragraph)], each text at most `limit` characters."""
    chunks = []
    for paragraph in paragraphs:
        current = ""
        for sentence in split_sentences(paragraph):
            for piece in split_long(sentence, limit):
                if current and len(current) + 1 + len(piece) > limit:
                    chunks.append((current, False))
                    current = piece
                else:
                    current = f"{current} {piece}".strip()
        if current:
            chunks.append((current, True))
    return chunks


def pick_device(requested):
    import torch

    if requested != "auto":
        return requested
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


# Kokoro voices, by the name the app uses for them.
KOKORO_VOICES = {"heart": "af_heart", "emma": "bf_emma"}
MODELS = ["heart", "emma", "original", "turbo"]


def chunk_limit(kind):
    """Kokoro reads a whole paragraph in one go and paces it itself; Chatterbox needs short pieces."""
    return 100_000 if kind in KOKORO_VOICES else CHUNK_CHARS


class KokoroNarrator:
    """Kokoro behind the same generate() call as the Chatterbox models."""

    sr = 24_000

    def __init__(self, voice):
        from kokoro import KPipeline

        self.voice = voice
        # The first letter of a voice name is its accent: a = American, b = British.
        self.pipeline = KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M")

    def generate(self, text, **_unused):
        return self.speak(text)[0]

    def speak(self, text):
        """Return (audio, words). words = [[char start, char end, seconds start, seconds end]]:
        where each word sits in `text` and when it is spoken, for the read-along display."""
        import torch

        parts, words, offset, position = [], [], 0.0, 0
        for result in self.pipeline(text, voice=self.voice, speed=1.0):
            audio = torch.as_tensor(result.audio).flatten()
            for token in result.tokens or []:
                if token.start_ts is None or token.end_ts is None or not re.search(r"\w", token.text):
                    continue
                at = text.find(token.text, position)
                if at < 0 or at - position > 40:  # the model rewrote this word (a number, say): no place for it
                    continue
                words.append([at, at + len(token.text), round(offset + token.start_ts, 2), round(offset + token.end_ts, 2)])
                position = at + len(token.text)
            parts.append(audio)
            offset += len(audio) / self.sr
        return (torch.cat(parts) if parts else torch.zeros(0)), words


def load_model(kind, device):
    if kind in KOKORO_VOICES:
        return KokoroNarrator(KOKORO_VOICES[kind])
    if kind == "turbo":
        from chatterbox.tts_turbo import ChatterboxTurboTTS

        return ChatterboxTurboTTS.from_pretrained(device=device)
    from chatterbox.tts import ChatterboxTTS

    return ChatterboxTTS.from_pretrained(device=device)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("epub", type=Path)
    ap.add_argument("--list", action="store_true", help="list chapters and exit")
    ap.add_argument("--chapter", type=int, help="chapter number from --list")
    ap.add_argument("--start-at", help="begin at the first full paragraph containing this text")
    ap.add_argument("--max-chars", type=int, default=0, help="stop after about this many characters (0 = whole chapter)")
    ap.add_argument("--model", choices=MODELS, default="heart")
    ap.add_argument("--device", default="auto")
    ap.add_argument("--voice", type=Path, help="reference clip (about 10 s) for the narrator's voice")
    ap.add_argument("--exaggeration", type=float, default=0.5, help="original model: emotion strength")
    ap.add_argument("--cfg", type=float, default=0.5, help="original model: lower is slower and more deliberate")
    ap.add_argument("--out", type=Path, default=Path("sample"), help="output path without extension")
    args = ap.parse_args()

    chapters = read_chapters(args.epub)
    total_chars = sum(len(p) for _, paras in chapters for p in paras)
    if args.list or args.chapter is None:
        for i, (title, paras) in enumerate(chapters, 1):
            print(f"{i:3d}  {sum(len(p) for p in paras):7d} chars  {title[:70]}")
        print(f"\n{len(chapters)} sections, {total_chars:,} characters in the book")
        return

    title, paragraphs = chapters[args.chapter - 1]
    if args.start_at:
        # A table of contents repeats each chapter's opening words and trails off with "…".
        hits = [i for i, p in enumerate(paragraphs) if args.start_at in p and not p.endswith("…")]
        if not hits:
            sys.exit(f"no paragraph in chapter {args.chapter} contains {args.start_at!r}")
        paragraphs = paragraphs[hits[0]:]
    chunks = make_chunks(tidy(paragraphs), chunk_limit(args.model))
    if args.max_chars:
        kept, used = [], 0
        for text, ends in chunks:
            if used >= args.max_chars:
                break
            kept.append((text, ends))
            used += len(text)
        chunks = kept
    chars = sum(len(t) for t, _ in chunks)
    print(f"Chapter {args.chapter}: {title!r}: {len(chunks)} chunks, {chars:,} characters", flush=True)

    import soundfile as sf
    import torch

    device = pick_device(args.device)
    started = time.time()
    model = load_model(args.model, device)
    load_s = time.time() - started
    print(f"Loaded {args.model} model on {device} in {load_s:.0f}s", flush=True)

    gen_kwargs = {}
    if args.voice:
        gen_kwargs["audio_prompt_path"] = str(args.voice)
    if args.model == "original":
        gen_kwargs.update(exaggeration=args.exaggeration, cfg_weight=args.cfg)

    sr = model.sr
    wav_path = args.out.with_suffix(".wav")
    audio_s = 0.0
    started = time.time()
    with sf.SoundFile(str(wav_path), "w", samplerate=sr, channels=1, subtype="PCM_16") as out:
        for i, (text, ends_paragraph) in enumerate(chunks, 1):
            t0 = time.time()
            with torch.inference_mode():
                wav = model.generate(text, **gen_kwargs)
            samples = wav.squeeze().detach().cpu().numpy()
            out.write(samples)
            gap = PARAGRAPH_GAP_S if ends_paragraph else SENTENCE_GAP_S
            out.write([0.0] * int(sr * gap))
            audio_s += len(samples) / sr + gap
            took = time.time() - t0
            print(f"  [{i}/{len(chunks)}] {len(text):3d} chars -> {len(samples) / sr:5.1f}s audio in {took:5.1f}s", flush=True)
    wall_s = time.time() - started

    m4a_path = args.out.with_suffix(".m4a")
    encoded = subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-c:a", "aac", "-b:a", "64k", "-ac", "1", str(m4a_path)]
    )
    if encoded.returncode != 0:
        print("ffmpeg could not encode the m4a; the wav is still there", file=sys.stderr)

    speed = audio_s / wall_s
    book_audio_h = total_chars / chars * audio_s / 3600
    print("\n--- result ---")
    print(f"audio produced      {audio_s / 60:.1f} min")
    print(f"time taken          {wall_s / 60:.1f} min")
    print(f"speed               {speed:.2f}x real time")
    print(f"whole book (est.)   {book_audio_h:.1f} h of audio, {book_audio_h / speed:.1f} h to generate")
    print(f"files               {wav_path}  {m4a_path if encoded.returncode == 0 else ''}")


if __name__ == "__main__":
    main()
