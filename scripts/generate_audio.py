import asyncio
import hashlib
import json
import os
import re
import sys

import edge_tts

VOICE = "de-DE-KatjaNeural"
OUT_DIR = os.path.join("public", "audio")
TEXTS_PATH = os.path.join("scripts", "texts.json")
MANIFEST_PATH = os.path.join(OUT_DIR, "manifest.json")
CONCURRENCY = 8
MAX_RETRIES = 3


def map_boundary_to_text(source: str, cursor: int, token: str):
    token = token or ""
    if token:
        idx = source.find(token, cursor)
        if idx != -1:
            return idx, len(token)
        idx = source.lower().find(token.lower(), cursor)
        if idx != -1:
            return idx, len(token)

    match = re.search(r"\S+", source[cursor:])
    if match:
        return cursor + match.start(), len(match.group(0))

    return min(cursor, max(0, len(source) - 1)), max(1, len(token))


async def generate_one(sem: asyncio.Semaphore, text: str):
    file_hash = hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]
    mp3_path = os.path.join(OUT_DIR, f"{file_hash}.mp3")

    last_err = None
    for attempt in range(MAX_RETRIES):
        try:
            async with sem:
                communicate = edge_tts.Communicate(
                    text,
                    VOICE,
                    boundary="WordBoundary",
                )
                audio_bytes = bytearray()
                word_events = []
                cursor = 0

                async for chunk in communicate.stream():
                    ctype = chunk.get("type")
                    if ctype == "audio":
                        audio_bytes.extend(chunk["data"])
                    elif ctype == "WordBoundary":
                        offset_ms = round(chunk["offset"] / 10000)
                        duration_ms = round(chunk.get("duration", 0) / 10000)
                        end_ms = offset_ms + max(1, duration_ms)
                        token_text = chunk.get("text", "")
                        char_idx, char_len = map_boundary_to_text(
                            text, cursor, token_text
                        )
                        cursor = char_idx + char_len
                        word_events.append([offset_ms, end_ms, char_idx, char_len])

                if not audio_bytes:
                    raise RuntimeError(f"Empty audio stream for: {text}")

                tmp_path = mp3_path + ".tmp"
                with open(tmp_path, "wb") as f:
                    f.write(audio_bytes)
                os.replace(tmp_path, mp3_path)

                return text, {"f": file_hash, "w": word_events}
        except Exception as exc:
            last_err = exc
            if attempt + 1 < MAX_RETRIES:
                await asyncio.sleep(1.0 * (attempt + 1))

    raise RuntimeError(f"Failed to generate '{text}': {last_err}")


async def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(TEXTS_PATH, "r", encoding="utf-8") as f:
        texts = json.load(f)

    manifest = {}
    if os.path.exists(MANIFEST_PATH):
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            manifest = json.load(f)

    todo = []
    for text in texts:
        file_hash = hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]
        mp3_path = os.path.join(OUT_DIR, f"{file_hash}.mp3")
        if (
            text in manifest
            and manifest[text].get("f") == file_hash
            and os.path.exists(mp3_path)
            and os.path.getsize(mp3_path) > 0
        ):
            continue
        todo.append(text)

    print(f"Total texts: {len(texts)}, already cached: {len(texts) - len(todo)}, to generate: {len(todo)}")
    if not todo:
        return

    sem = asyncio.Semaphore(CONCURRENCY)
    tasks = [asyncio.create_task(generate_one(sem, t)) for t in todo]
    done_count = 0
    failures = []

    for coro in asyncio.as_completed(tasks):
        try:
            text, entry = await coro
            manifest[text] = entry
            done_count += 1
            if done_count % 50 == 0 or done_count == len(todo):
                print(f"Generated {done_count}/{len(todo)}...", flush=True)
                with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
                    json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))
        except Exception as exc:
            failures.append(str(exc))
            print(f"ERROR: {exc}", file=sys.stderr, flush=True)

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))

    if failures:
        print(f"Finished with {len(failures)} failures.", file=sys.stderr)
        sys.exit(1)

    print("All audio files and manifest generated successfully.")


if __name__ == "__main__":
    asyncio.run(main())
