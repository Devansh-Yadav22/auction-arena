"""On-demand Cricsheet dataset downloader with checksum and archive extraction (ODC-BY 1.0)."""

from __future__ import annotations

import hashlib
import urllib.request
import zipfile
from dataclasses import dataclass
from pathlib import Path

CRICSHEET_PEOPLE_CSV_URL = "https://cricsheet.org/register/people.csv"
CRICSHEET_NAMES_CSV_URL = "https://cricsheet.org/register/names.csv"

CRICSHEET_MENS_FORMAT_ZIPS: dict[str, str] = {
    "TEST": "https://cricsheet.org/downloads/tests_male_json.zip",
    "ODI": "https://cricsheet.org/downloads/odis_male_json.zip",
    "T20I": "https://cricsheet.org/downloads/t20s_male_json.zip",
    "IPL": "https://cricsheet.org/downloads/ipl_male_json.zip",
}


@dataclass(frozen=True)
class DownloadReceipt:
    """Recorded download metadata for reproducibility and auditability."""

    url: str
    destination: Path
    sha256: str
    bytes_written: int


def download_file(url: str, destination: Path, timeout_seconds: int = 30) -> DownloadReceipt:
    """Download a file to destination and return its SHA-256 receipt."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "AuctionArenaDataPipeline/0.2 (+https://cricsheet.org/)"},
    )
    digest = hashlib.sha256()
    total_bytes = 0
    with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
        with destination.open("wb") as out:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                out.write(chunk)
                digest.update(chunk)
                total_bytes += len(chunk)

    return DownloadReceipt(
        url=url,
        destination=destination,
        sha256=digest.hexdigest(),
        bytes_written=total_bytes,
    )


def extract_limited_matches(
    zip_path: Path, output_dir: Path, max_files: int | None = None
) -> list[Path]:
    """Safely extract match *.json files from a Cricsheet archive (optional cap for prototypes)."""
    output_dir.mkdir(parents=True, exist_ok=True)
    extracted: list[Path] = []

    with zipfile.ZipFile(zip_path, "r") as zf:
        json_names = sorted(name for name in zf.namelist() if name.endswith(".json"))
        if max_files is not None:
            json_names = json_names[:max_files]

        for member in json_names:
            target = (output_dir / Path(member).name).resolve()
            if not str(target).startswith(str(output_dir.resolve())):
                raise ValueError(f"Unsafe zip member path: {member}")
            target.write_bytes(zf.read(member))
            extracted.append(target)

    return extracted
