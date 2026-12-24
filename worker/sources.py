"""De um link, busca ou arquivo até um áudio local com título e artista corretos."""

import json
import re
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlparse

import requests
from rapidfuzz import fuzz
from unidecode import unidecode

UA = {"User-Agent": "solte-a-voz/0.1"}

# Pedaços de título que não fazem parte do nome da música.
JUNK = re.compile(
    r"\b(official|oficial|video ?clipe?|clipe|lyrics?|lyric video|letra|legendado|tradu[cç][aã]o|"
    r"visuali[sz]er|audio|[aá]udio|hd|hq|4k|1080p|720p|remaster(ed|izado)?|full song|music video|"
    r"dvd|m/?v|video|v[ií]deo)\b",
    re.I,
)
# Versões que só servem quando a pessoa pediu por elas.
VARIANTS = re.compile(
    r"\b(ao vivo|live|cover|karaok[eê]|playback|instrumental|remix|slowed|sped up|nightcore|"
    r"8d|ac[uú]stico|acoustic|reaction|tutorial|aula|1 hora|1 hour|loop|mashup)\b",
    re.I,
)


class SourceError(Exception):
    """Erro com mensagem pronta para mostrar na tela."""


def norm(text: str) -> str:
    text = unidecode(text or "").lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", text)).strip()


def get(url: str, **kw) -> requests.Response:
    return requests.get(url, headers=UA, timeout=20, **kw)


# --- Serviços que só informam qual é a música (o áudio deles tem DRM) ---


def spotify(url: str) -> dict:
    if "spotify.link" in url:
        url = get(url).url
    m = re.search(r"/(track|album|playlist|artist|episode)/([A-Za-z0-9]+)", url)
    if not m or m[1] != "track":
        raise SourceError("Esse link do Spotify não é de uma música. Abra a faixa e copie o link dela.")
    page = get(f"https://open.spotify.com/embed/track/{m[2]}").text
    data = re.search(r'id="__NEXT_DATA__"[^>]*>(.*?)</script>', page, re.S)
    try:
        entity = json.loads(data[1])["props"]["pageProps"]["state"]["data"]["entity"]
    except (TypeError, KeyError, ValueError):
        raise SourceError("O Spotify não informou qual é essa música. Tente buscar pelo nome.")
    images = (entity.get("visualIdentity") or {}).get("image") or []
    images = sorted(images, key=lambda i: i.get("maxWidth") or 0)
    return {
        "title": entity["title"],
        "artist": ", ".join(a["name"] for a in entity.get("artists", [])),
        "duration": entity["duration"] / 1000,
        "cover": images[-1]["url"] if images else None,
    }


def deezer(url: str) -> dict:
    if "/track/" not in url:
        url = get(url).url
    m = re.search(r"/track/(\d+)", url)
    track = get(f"https://api.deezer.com/track/{m[1]}").json() if m else {}
    if "title" not in track:
        raise SourceError("Esse link do Deezer não é de uma música. Copie o link da faixa.")
    return from_deezer(track)


def from_deezer(track: dict) -> dict:
    return {
        "title": track["title"],
        "artist": track["artist"]["name"],
        "duration": float(track["duration"]),
        "cover": track.get("album", {}).get("cover_big"),
    }


def apple(url: str) -> dict:
    m = re.search(r"[?&]i=(\d+)", url) or re.search(r"/song/[^/]+/(\d+)", url)
    country = re.search(r"music\.apple\.com/([a-z]{2})/", url)
    results = []
    if m:
        params = {"id": m[1], "country": country[1] if country else "br"}
        results = get("https://itunes.apple.com/lookup", params=params).json().get("results", [])
    if not results:
        raise SourceError("Esse link do Apple Music não é de uma música. Copie o link da faixa.")
    t = results[0]
    return {
        "title": t["trackName"],
        "artist": t["artistName"],
        "duration": t["trackTimeMillis"] / 1000,
        "cover": t.get("artworkUrl100", "").replace("100x100", "600x600") or None,
    }


# --- YouTube e os demais sites, via yt-dlp ---


def ydl(**opts):
    from yt_dlp import YoutubeDL

    base = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "js_runtimes": {"node": {}},
    }
    return YoutubeDL({**base, **opts})


def search(query: str, limit: int = 6) -> list[dict]:
    with ydl(extract_flat=True) as y:
        entries = y.extract_info(f"ytsearch{limit}:{query}", download=False).get("entries") or []
    return [
        {
            "url": f"https://www.youtube.com/watch?v={e['id']}",
            "title": e.get("title") or "",
            "channel": e.get("channel") or e.get("uploader") or "",
            "duration": e.get("duration"),
            "cover": f"https://i.ytimg.com/vi/{e['id']}/mqdefault.jpg",
        }
        for e in entries
        if e.get("duration")
    ]


def match_score(track: dict, video: dict) -> float:
    """Quão provável é que o vídeo seja a mesma gravação da faixa."""
    name = norm(video["title"])
    where = f"{name} {norm(video['channel'])}"
    main_artist = track["artist"].split(",")[0]
    score = fuzz.partial_ratio(norm(track["title"]), name)
    score += fuzz.partial_ratio(norm(main_artist), where)
    score -= min(abs(video["duration"] - track["duration"]) * 4, 160)
    if video["channel"].endswith("- Topic"):
        score += 15  # áudio enviado pela gravadora
    wanted = {v.lower() for v in VARIANTS.findall(track["title"])}
    if {v.lower() for v in VARIANTS.findall(video["title"])} - wanted:
        score -= 60
    return score


def find_on_youtube(track: dict) -> str:
    videos = search(f"{track['artist']} {track['title']}", 10)
    ranked = sorted(videos, key=lambda v: match_score(track, v), reverse=True)
    if not ranked or match_score(track, ranked[0]) < 90:
        raise SourceError(
            f"Não achei o áudio de “{track['title']}” no YouTube. Tente colar outro link ou enviar o arquivo."
        )
    return ranked[0]["url"]


def download(url: str, folder: Path, on_progress) -> tuple[Path, dict]:
    from yt_dlp.utils import DownloadError

    def hook(d):
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        if d["status"] == "downloading" and total:
            on_progress(d["downloaded_bytes"] / total)

    opts = {
        "format": "bestaudio/best",
        "outtmpl": str(folder / "source.%(ext)s"),
        "progress_hooks": [hook],
        "overwrites": True,
    }
    try:
        with ydl(**opts) as y:
            info = y.extract_info(url, download=True)
            if info.get("entries"):
                info = info["entries"][0]
            return Path(info["requested_downloads"][0]["filepath"]), info
    except DownloadError as e:
        raise SourceError(explain(str(e))) from e


def explain(message: str) -> str:
    text = re.sub(r"\x1b\[[0-9;]*m", "", message)
    if "Unsupported URL" in text:
        return "Não sei baixar música desse site. Tente um link do YouTube ou do Spotify."
    if "Private video" in text or "unavailable" in text.lower():
        return "Esse vídeo é privado ou saiu do ar. Tente outro link."
    if "confirm your age" in text or "not a bot" in text:
        return "O YouTube exigiu login para esse vídeo. Tente outro link da mesma música."
    if "DRM" in text:
        return "Esse site protege o áudio. Cole um link do YouTube ou busque pelo nome."
    return "O download falhou: " + text.replace("ERROR: ", "")[:200]


# --- Título e artista ---


def clean_title(text: str) -> str:
    text = re.sub(r"[\(\[][^\)\]]*[\)\]]", lambda m: "" if JUNK.search(m[0]) else m[0], text)
    text = text.split("|")[0]
    return re.sub(r"\s+", " ", text).strip(" -–—_\"'“”")


def guess_names(raw: str, channel: str = "") -> tuple[str, str]:
    """'Artista - Música (Clipe Oficial)' -> ('Música', 'Artista')."""
    text = clean_title(raw)
    parts = re.split(r"\s+[-–—]\s+", text, maxsplit=1)
    if len(parts) == 2:
        artist, title = parts
        # Alguns canais escrevem "Música - Artista".
        if channel and fuzz.ratio(norm(title), norm(channel)) > 80:
            artist, title = title, artist
        return title, artist
    return text, re.sub(r"\s*-\s*Topic$|VEVO$", "", channel).strip()


def confirm_names(title: str, artist: str, duration: float | None) -> dict | None:
    """Confere os nomes no catálogo do Deezer, que também traz a capa."""
    try:
        found = get("https://api.deezer.com/search", params={"q": f"{artist} {title}", "limit": 10}).json()
    except (requests.RequestException, ValueError):
        return None
    ours = norm(f"{artist} {title}")
    best, best_score = None, 0.0
    for position, t in enumerate(found.get("data", [])):
        theirs = norm(f"{t['artist']['name']} {t['title']}")
        score = fuzz.token_set_ratio(ours, theirs) * 0.5 + fuzz.token_sort_ratio(ours, theirs) * 0.5
        if VARIANTS.search(t["title"]) and not VARIANTS.search(title):
            score -= 15
        if duration:
            score -= min(abs(t["duration"] - duration) / 4, 15)
        score -= position  # os primeiros são os mais ouvidos: o disco original antes de coletâneas
        if score > best_score:
            best, best_score = t, score
    return from_deezer(best) if best and best_score >= 72 else None


def probe_duration(path: Path) -> float:
    cmd = ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
           "stream=codec_type:format=duration", "-of", "json", str(path)]
    out = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    data = json.loads(out.stdout or "{}")
    if not data.get("streams"):
        raise SourceError("Esse arquivo não tem áudio que eu consiga ler. Tente MP3, WAV, FLAC, M4A ou OGG.")
    return float(data.get("format", {}).get("duration") or 0)


def read_tags(path: Path) -> dict:
    """Título, artista e letra que já vêm dentro do arquivo."""
    from mutagen import File, MutagenError

    try:
        easy = File(path, easy=True)
        full = File(path)
    except MutagenError:
        return {}
    if full is None:
        return {}
    tags = {}
    for key in ("title", "artist"):
        value = (easy.tags or {}).get(key) if easy is not None else None
        if value:
            tags[key] = str(value[0]).strip()
    lyrics = None
    for key, value in (full.tags or {}).items() if hasattr(full.tags or {}, "items") else []:
        name = key.lower()
        if name.startswith("uslt"):
            lyrics = value.text
        elif name in ("lyrics", "unsyncedlyrics", "syncedlyrics", "\xa9lyr"):
            lyrics = value[0] if isinstance(value, list) else str(value)
        if lyrics and lyrics.strip():
            tags["lyrics"] = lyrics.strip()
            break
    return tags


def resolve(source: dict, folder: Path, on_progress) -> dict:
    """Deixa o áudio em `folder/source.*` e devolve o que se sabe da música."""
    embedded = None
    if source["kind"] == "file":
        path = folder / source["file"]
        duration = probe_duration(path)
        tags = read_tags(path)
        embedded = tags.get("lyrics")
        if tags.get("title"):
            title, artist = tags["title"], tags.get("artist", "")
            known = confirm_names(title, artist, duration) or {}
            meta = {"title": title, "artist": artist or known.get("artist", ""), "cover": known.get("cover")}
        else:
            stem = re.sub(r"^\d+\s*[-._)]\s*", "", Path(source["name"]).stem.replace("_", " "))
            title, artist = guess_names(stem)
            meta = confirm_names(title, artist, duration) or {"title": title, "artist": artist, "cover": None}
    else:
        url = source["url"]
        host = (urlparse(url).hostname or "").removeprefix("www.")
        catalog = None
        if host.endswith("spotify.com") or host == "spotify.link":
            catalog = spotify(url)
        elif host.endswith("deezer.com") or host == "deezer.page.link":
            catalog = deezer(url)
        elif host == "music.apple.com":
            catalog = apple(url)
        path, info = download(find_on_youtube(catalog) if catalog else url, folder, on_progress)
        if catalog:
            meta = catalog
        else:
            channel = info.get("channel") or info.get("uploader") or ""
            title, artist = info.get("track"), info.get("artist")
            if not (title and artist):
                title, artist = guess_names(info.get("title") or "Sem título", channel)
            meta = {"title": title, "artist": artist, "cover": info.get("thumbnail")}
            meta.update(confirm_names(title, artist, info.get("duration")) or {})
        meta["audioUrl"] = info.get("webpage_url")
    meta["file"] = path.name
    meta["embeddedLyrics"] = embedded
    meta["duration"] = probe_duration(path)  # a do catálogo pode ser de outra versão
    save_cover(meta, folder)
    return meta


def save_cover(meta: dict, folder: Path) -> None:
    target = folder / "cover.jpg"
    url = meta.pop("cover", None)
    if url:
        try:
            r = get(url, stream=True)
            if r.ok and r.headers.get("content-type", "").startswith("image/"):
                with target.open("wb") as f:
                    shutil.copyfileobj(r.raw, f)
        except requests.RequestException:
            pass
    meta["hasCover"] = target.exists() and target.stat().st_size > 0


# --- Genius (o embed público deles, feito para outros sites mostrarem a letra) ---


def genius(title: str, artist: str) -> list[dict]:
    from bs4 import BeautifulSoup

    r = get("https://genius.com/api/search/multi", params={"q": f"{title} {artist}"})
    r.raise_for_status()
    songs = [h["result"] for s in r.json()["response"]["sections"] if s["type"] == "song" for h in s["hits"]]
    out = []
    for song in songs[:6]:
        close = fuzz.token_set_ratio(norm(song["title"]), norm(title))
        same_artist = fuzz.token_set_ratio(norm(song["primary_artist"]["name"]), norm(artist)) if artist else 100
        if close < 75 or same_artist < 60 or song.get("instrumental"):
            continue
        js = get(f"https://genius.com/songs/{song['id']}/embed.js").text
        literal = re.search(r"JSON\.parse\('(.*?)'\)\)", js, re.S)
        if not literal:
            continue
        escapes = {"n": "\n", "t": "\t"}
        unescaped = re.sub(r"\\(.)", lambda m: escapes.get(m[1], m[1]), literal[1], flags=re.S)
        html = json.loads(unescaped).replace("\n", " ")
        body = BeautifulSoup(html, "html.parser").select_one(".rg_embed_body")
        if not body:
            continue
        for br in body.find_all("br"):
            br.replace_with("\n")
        text = "\n".join(line.strip() for line in body.get_text().split("\n"))
        if text.strip():
            out.append(
                {
                    "source": "Genius",
                    "url": song["url"],
                    "title": song["title"],
                    "artist": song["primary_artist"]["name"],
                    "text": text.strip(),
                }
            )
            break
    return out
